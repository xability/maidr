import type { Disposable } from '@type/disposable';
import type { Event } from '@type/event';
import type { NavigationTarget } from '@type/grammar';
import type { MovableDirection } from '@type/movable';
import type { GridDivision } from '@type/navigation';
import type { LayerSummary, PlotState, PointerGuidanceState, SubplotSummary } from '@type/state';
import type { MessageKey } from '@util/i18n';
import type { Figure, Subplot, Trace } from './plot';
import type { ScatterFilterState } from './scatterGroups';
import { Emitter, Scope } from '@type/event';
import { canInspectPoints, isGridNavigable, isPointCloudAddressable } from '@type/navigation';
import { Constant } from '@util/constant';
import { t } from '@util/i18n';
import { groupCountKey } from '@util/instruction';
import { formatPlotType } from '@util/orientation';
import { plotTypeLabel } from '@util/plotTypeLabel';
import { withScatterGroupHint } from '@util/scatterGroup';
import { Stack } from '@util/stack';
import { DEFAULT_CAPTION, DEFAULT_FIGURE_AXIS, DEFAULT_SUBTITLE, isAuthoredTitle as isAuthoredTitleValue } from './plot';

/**
 * What each level of the figure is called, for the message that says a level
 * has nothing to report.
 */
const LEVEL_NOUN: Record<PlotState['type'], MessageKey> = {
  figure: 'model.levelFigure',
  subplot: 'model.levelSubplot',
  trace: 'model.levelTrace',
};

type Plot = Figure | Subplot | Trace;

/**
 * Snapshot of the navigation state, captured before a live data update or
 * before the controller is disposed on focus-out, and used to restore the
 * reader's position on the rebuilt model.
 */
export interface NavigationSnapshot {
  depth: number;
  figureRow: number;
  figureCol: number;
  figureEntry: boolean;
  subplotRow: number;
  subplotCol: number;
  subplotEntry: boolean;
  traceRow: number;
  traceCol: number;
  traceEntry: boolean;
  /** What the active trace's `cursorKey` returned, if it has one. */
  traceCursorKey: string | null;
  /** Per-row subplot counts plus the active subplot's layer count. */
  shape: string;
}

/**
 * Options for {@link Context.replaceFigure}.
 */
export interface ReplaceFigureOptions {
  /**
   * Number of columns the active trace's data shifted left due to a
   * sliding-window trim, so the cursor can stay on the same data point.
   */
  activeColShift?: number;
  /**
   * Number of rows inserted before the active trace's cursor by an append,
   * so the cursor can stay on the same data point.
   */
  activeRowShift?: number;
}

export class Context implements Disposable {
  public readonly id: string;
  public readonly selectorList: string[] = [];

  private readonly plotContext: Stack<Plot>;
  private readonly scopeContext: Stack<Scope>;
  private readonly scopeChanged: Emitter<Scope>;

  /**
   * Fires whenever the keyboard scope this context is in changes.
   *
   * The scope stack here is the authority on which scope is active;
   * `KeybindingService` applies it to the hotkeys-js scope that decides which
   * bindings fire -- one scope for the page, held by the chart the reader
   * entered last. Announcing the change and applying it are two jobs, and
   * only the first belongs to the model — so this notifies, and `Controller`
   * hands the new scope to the service.
   */
  public readonly onScopeChange: Event<Scope>;
  // Mutable: replaced in place on live data updates (see replaceFigure).
  private figure: Figure;
  private _instructionContext: Plot;
  private isRotorActive: boolean;
  /** Whether scatter plots start in grid navigation; the reader's last choice. */
  private gridStart = true;
  /** The scope the open grid cell was entered from, for leaving it again. */
  private gridCellReturnScope: Scope = Scope.TRACE;

  public constructor(figure: Figure) {
    this.figure = figure;
    this.id = figure.id;

    this.plotContext = new Stack<Plot>();
    this.scopeContext = new Stack<Scope>();
    this.scopeChanged = new Emitter<Scope>();
    this.onScopeChange = this.scopeChanged.event;

    this.isRotorActive = false;

    this._instructionContext = this.initializePlotContext(figure);
    this.startScattersInGrid();
  }

  /**
   * The plot element whose state drives the initial instruction text.
   */
  public get instructionContext(): Plot {
    return this._instructionContext;
  }

  /**
   * Whether navigation for this figure starts at figure level (multiple
   * subplots) rather than subplot/trace level. Single source of truth for
   * the level discrimination used at construction, instruction resolution,
   * and depth-1 stack restoration.
   */
  private isFigureLevel(figure: Figure): boolean {
    if (figure.size !== 1) {
      return true;
    }
    // A lone subplot authored with an empty `layers` array has no trace to
    // descend into -- which is exactly what makes `Subplot.state` report the
    // empty variant. Keep such a figure at figure level so the stack never
    // exposes a bare Subplot and the figure still describes itself instead of
    // reaching for a trace that is not there.
    //
    // Asked of the subplot rather than of `figure.state.subplot`, which is
    // the same answer reached by building the focused trace's whole
    // announcement. This runs on every live-data update, which the controller
    // requires to stay cheap enough for streaming.
    return figure.activeSubplot.activeTrace === null;
  }

  /**
   * Builds the plot context stack for a fresh figure, pushing the initial
   * scope, and returns the element to use as the instruction context.
   *
   * @param figure - The figure to initialize the stack from
   * @returns The instruction context element
   */
  private initializePlotContext(figure: Figure): Plot {
    // Read the trace only when the figure is not already figure level: a
    // figure-level check must not touch the subplot (an empty figure state has
    // no subplot to read).
    const trace = this.isFigureLevel(figure) ? null : figure.activeSubplot.activeTrace;

    // Set the context to figure level. A null trace lands here too: that is
    // what isFigureLevel() already decides for a subplot with no layers, and
    // repeating it narrows the trace to non-null below.
    if (!trace) {
      this.plotContext.push(figure);
      this.scopeContext.push(Scope.SUBPLOT);
      return figure;
    }

    // Set the context to subplot level. `getSize()` rather than
    // `subplot.state.size`: the trace above is non-null, so the state cannot
    // be the empty variant, and the size is the only field wanted.
    this.scopeContext.push(Scope.TRACE);
    const subplot = figure.activeSubplot;
    if (subplot.getSize() !== 1) {
      this.plotContext.push(subplot);
      this.plotContext.push(trace);
      return subplot;
    }

    // Set the context to trace level (single-layer plot)
    this.plotContext.push(trace);
    return trace;
  }

  /**
   * Replaces the underlying figure with a rebuilt model (live data update),
   * preserving the user's navigation position when the figure shape allows.
   *
   * The old figure is disposed *before* `createFigure` runs so that stale
   * highlight clones are removed from the DOM before the new model queries
   * its SVG selectors.
   *
   * Positions are restored silently (no observer notifications) so a data
   * update never announces or sonifies by itself; monitor mode handles
   * user-facing feedback separately.
   *
   * @param createFigure - Factory that builds the replacement figure
   * @param options - Optional position adjustments (e.g. sliding-window shift)
   * @returns The newly created figure
   */
  public replaceFigure(
    createFigure: () => Figure,
    options: ReplaceFigureOptions = {},
  ): Figure {
    const snapshot = this.captureNavigation();
    const divisions = this.captureGridDivisions();
    this.figure.dispose();

    const figure = createFigure();
    this.figure = figure;
    this.restoreGridDivisions(divisions);
    this.startScattersInGrid();
    this.plotContext.clear();

    if (snapshot !== null && snapshot.shape === this.describeShape(figure)) {
      this.restoreNavigation(figure, snapshot, options);
      this._instructionContext = this.resolveInstructionContext(figure);
      // The point list belongs to the old trace. Leaving its keymap on
      // the replacement would trap the reader: even Escape needs the list.
      if (this.scope === Scope.GRID_CELL) {
        this.toggleScope(this.gridCellReturnScope);
      }
    } else {
      // Shape changed (or old model was unreadable): rebuild from scratch,
      // exactly like construction, and realign the keyboard scope.
      this.scopeContext.clear();
      this._instructionContext = this.initializePlotContext(figure);
      this.scopeChanged.fire(this.scope);
    }

    return figure;
  }

  /**
   * Captures the current navigation positions from the active figure.
   *
   * @returns The snapshot, or null when the old model cannot be read
   */
  public captureNavigation(): NavigationSnapshot | null {
    try {
      const figure = this.figure;
      const subplot = figure.activeSubplot;
      const trace = subplot.activeTrace;
      return {
        depth: this.plotContext.size(),
        figureRow: figure.row,
        figureCol: figure.col,
        figureEntry: figure.isInitialEntry,
        subplotRow: subplot.row,
        subplotCol: subplot.col,
        subplotEntry: subplot.isInitialEntry,
        // A layerless subplot has no trace cursor to capture; the figure and
        // subplot positions are still worth preserving across the update.
        traceRow: trace?.row ?? 0,
        traceCol: trace?.col ?? 0,
        traceEntry: trace?.isInitialEntry ?? true,
        traceCursorKey: trace?.cursorKey?.() ?? null,
        shape: this.describeShape(figure),
      };
    } catch {
      return null;
    }
  }

  /**
   * The grid size the reader chose on each layer, in the figure's order.
   * @returns One entry per layer, null where they are on the chart's own
   */
  public captureGridDivisions(): (GridDivision | null)[] {
    return this.traces().map(trace => isGridNavigable(trace) ? trace.getChosenGrid() : null);
  }

  /**
   * Puts back the grid sizes a reader chose, on a figure rebuilt under them.
   * @param divisions - What {@link captureGridDivisions} returned; ignored
   *   when the figure now has a different number of layers
   */
  public restoreGridDivisions(divisions: readonly (GridDivision | null)[]): void {
    const traces = this.traces();
    if (traces.length !== divisions.length) {
      return;
    }
    traces.forEach((trace, i) => {
      const division = divisions[i];
      if (division !== null && isGridNavigable(trace)) {
        trace.setGridDivision(division);
      }
    });
  }

  /** Whether scatter plots start in grid navigation. */
  public get startsInGrid(): boolean {
    return this.gridStart;
  }

  /**
   * Sets whether scatter plots start in grid navigation. The reader's choice
   * on one layer holds for the others: leaving the grid for rows and columns
   * and then stepping to a category should not put them back in it.
   *
   * @param start - True for the grid, false for rows and columns
   */
  public setStartsInGrid(start: boolean): void {
    this.gridStart = start;
    this.startScattersInGrid();
  }

  /** Puts every layer but the one the reader is on in its starting mode. */
  private startScattersInGrid(): void {
    const active = this.plotContext.peek();
    for (const trace of this.traces()) {
      if (trace !== active || trace.isInitialEntry) {
        this.startInGrid(trace);
      }
    }
  }

  /**
   * Puts a scatter plot in the mode readers start it in; no other trace has
   * one but its own.
   *
   * @param trace - The trace, the active one when left out
   */
  public startInGrid(trace: Plot = this.active): void {
    if (isGridNavigable(trace) && trace.startsInGrid() && trace.isGridModeActive() !== this.gridStart) {
      trace.setGridMode(this.gridStart);
    }
  }

  /**
   * The grid cell the reader is in, counted from 1, or null when they are not
   * in grid navigation.
   */
  public get gridCell(): { row: number; col: number } | null {
    const trace = this.active;
    return isGridNavigable(trace) && trace.isGridModeActive() ? trace.getGridPosition() : null;
  }

  /**
   * Puts the reader back in the grid cell they were in on a rebuilt chart, or
   * back out of the grid when they were not in it.
   *
   * @param cell - What {@link gridCell} was
   */
  public restoreGridCell(cell: { row: number; col: number } | null): void {
    const trace = this.active;
    if (!isGridNavigable(trace)) {
      return;
    }
    if (cell === null) {
      trace.setGridMode(false);
    } else if (trace.isGridModeActive()) {
      trace.setGridPosition(cell);
    }
  }

  /** Every layer of the figure, in order. */
  private traces(): Trace[] {
    return this.figure.subplots.flat().flatMap(subplot => subplot.traces.flat());
  }

  /**
   * Puts a freshly built context back where a previous one was -- the reader
   * who left the chart and came back to it.
   *
   * Unlike a live data update, the figure here is new and nothing has been
   * built on top of it yet, so the keyboard scope is realigned with the level
   * the reader lands on. Restored silently, like a data update: announcing
   * the position is the caller's choice.
   *
   * @param snapshot - What {@link captureNavigation} returned on the old context
   * @returns False, leaving the context as constructed, when the figure's
   *   shape no longer matches the snapshot
   */
  public resumeNavigation(snapshot: NavigationSnapshot): boolean {
    if (snapshot.shape !== this.describeShape(this.figure)) {
      return false;
    }
    this.plotContext.clear();
    this.restoreNavigation(this.figure, snapshot, {});
    this.scopeContext.clear();
    this.scopeContext.push(this.activeLevel === 'trace' ? Scope.TRACE : Scope.SUBPLOT);
    this.scopeChanged.fire(this.scope);
    return true;
  }

  /**
   * Describes the structural shape of a figure (subplot grid and layer
   * counts) for compatibility checks between old and new models.
   *
   * @param figure - The figure to describe
   * @returns A comparable shape signature
   */
  private describeShape(figure: Figure): string {
    // Include trace types so a same-count replacement with different layer
    // types (e.g. bar -> line) resets navigation instead of restoring a
    // position onto an incompatible data structure.
    //
    // Group/series counts within a layer are deliberately NOT included:
    // appendData can add a new series (groupIndex === count), and that must
    // preserve the user's position. Restored indices are clamped into the
    // new bounds, so a differing series count can never land out of range.
    return figure.subplots
      .map(row => row.map(subplot => subplot.traceTypes.join('+')).join(','))
      .join(';');
  }

  /**
   * Restores navigation positions onto the new figure and rebuilds the plot
   * context stack at the same depth the user was at.
   */
  private restoreNavigation(
    figure: Figure,
    snapshot: NavigationSnapshot,
    options: ReplaceFigureOptions,
  ): void {
    const clamp = (value: number, max: number): number =>
      Math.max(0, Math.min(value, max));

    figure.isInitialEntry = snapshot.figureEntry;
    figure.row = clamp(snapshot.figureRow, figure.subplots.length - 1);
    figure.col = clamp(snapshot.figureCol, figure.subplots[figure.row].length - 1);

    const subplot = figure.activeSubplot;
    subplot.isInitialEntry = snapshot.subplotEntry;
    subplot.row = clamp(snapshot.subplotRow, subplot.traces.length - 1);
    subplot.col = clamp(snapshot.subplotCol, (subplot.traces[subplot.row]?.length ?? 0) - 1);

    const trace = subplot.activeTrace;
    if (!trace) {
      // The rebuilt model's active subplot has no layers, so there is no trace
      // to restore onto and no depth below the lobby to restore to. Park at
      // figure level, which is where such a figure initializes anyway.
      this.plotContext.push(figure);
      return;
    }

    if (!snapshot.traceEntry) {
      trace.isInitialEntry = false;
      this.restoreTracePosition(trace, snapshot, options);
      if (isGridNavigable(trace) && trace.isGridModeActive()) {
        // Into the cell of the point just restored.
        trace.setGridMode(true);
      }
    }

    // Rebuild the stack at the depth the user was navigating.
    switch (snapshot.depth) {
      case 3:
        this.plotContext.push(figure);
        this.plotContext.push(subplot);
        this.plotContext.push(trace);
        break;
      case 2:
        this.plotContext.push(subplot);
        this.plotContext.push(trace);
        break;
      default:
        // Depth 1 is ambiguous: a multi-subplot figure starts at figure
        // level, a single-subplot single-layer chart at trace level.
        this.plotContext.push(this.isFigureLevel(figure) ? figure : trace);
        break;
    }
  }

  /**
   * Restores the trace-level cursor, applying the sliding-window shift and
   * clamping into the new data bounds without notifying observers.
   */
  private restoreTracePosition(
    trace: Trace,
    snapshot: NavigationSnapshot,
    options: ReplaceFigureOptions,
  ): void {
    let row = Math.max(0, snapshot.traceRow + (options.activeRowShift ?? 0));
    let col = Math.max(0, snapshot.traceCol - (options.activeColShift ?? 0));

    // Clamp the row first (column 0 always exists for a non-empty row).
    while (row > 0 && !trace.isMovable([row, 0])) {
      row -= 1;
    }
    trace.row = row;

    // With the row in place, clamp the column against that row's length.
    while (col > 0 && !trace.isMovable([row, col])) {
      col -= 1;
    }
    trace.col = col;
    trace.restoreCursor?.(snapshot.traceCursorKey);
  }

  /**
   * Resolves the instruction context element for a figure, mirroring the
   * choice made at construction time.
   */
  private resolveInstructionContext(figure: Figure): Plot {
    const trace = this.isFigureLevel(figure) ? null : figure.activeSubplot.activeTrace;
    if (!trace) {
      return figure;
    }
    const subplot = figure.activeSubplot;
    if (subplot.getSize() !== 1) {
      return subplot;
    }
    return trace;
  }

  public dispose(): void {
    this.plotContext.clear();
    this.scopeContext.clear();
    this.scopeChanged.dispose();
  }

  public get active(): Plot {
    return this.plotContext.peek()!;
  }

  public get state(): PlotState {
    return this.active.state;
  }

  /**
   * Which level of the figure the cursor is on.
   *
   * The same answer `state.type` gives, without the state: reading it there
   * builds the active trace's whole audio/braille/text/highlight snapshot --
   * and for a figure-level cursor, recurses through the subplot to do it --
   * so a caller that only wants to know where it is paid for the announcement
   * as well. `AutoplayService` asks once per tick, which at the fastest rate
   * is a hundred times a second.
   *
   * Exact rather than a shortcut: an element's state carries the same `type`
   * whether it is populated, empty or out of bounds.
   * @returns The active element's level
   */
  public get activeLevel(): PlotState['type'] {
    return this.active.level;
  }

  /**
   * Enable or disable rotor navigation for the current context.
   *
   * @param enable - true to enable rotor mode, false to disable
   */
  public setRotorEnabled(enable: boolean): void {
    this.isRotorActive = enable;
    // TODO: emit event / notify observers if needed
  }

  /**
   * Return whether rotor navigation is currently enabled.
   *
   * @returns boolean
   */
  public isRotorEnabled(): boolean {
    // A scatter plot starts in the grid without the rotor being turned.
    return this.isRotorActive || this.gridCell !== null;
  }

  /**
   * Returns whether this figure has multiple subplots (facets/multi-panel).
   *
   * Read from the figure rather than from `figure.state`, for the reason
   * given on {@link Context.figureTitle}.
   */
  public get isMultiPanel(): boolean {
    return this.figure.size > 1;
  }

  /**
   * Returns the figure-level title (the top-level plot title). Use
   * {@link isAuthoredTitle} to distinguish an authored title from the
   * model's default substitutions.
   *
   * This and the five accessors below read the figure's own fields rather
   * than `figure.state`. The values are identical -- `Figure.state` copies
   * them out of the same constants -- but reading them there builds the
   * focused subplot's state, and through it the active trace's audio,
   * braille, text and highlight. `DescriptionService` reads five of these in
   * a row, which was five whole announcements assembled and discarded.
   *
   * There is no empty case to fall back for: `Figure.state` always reports
   * `empty: false`, and the empty shape belongs to `outOfBoundsState`, which
   * `Context` never reads. `test/model/contextFigureMetadata.test.ts` pins
   * that, so an empty variant added later turns this red rather than silently
   * returning a real label where the old code returned a sentinel.
   */
  public get figureTitle(): string {
    return this.figure.title;
  }

  /**
   * Returns true when the given title came from the MAIDR JSON, i.e. it is
   * not a placeholder default substituted by the Figure or Trace models
   * when the JSON omits `title`. Encapsulates the model's internal default
   * constants so callers (commands, services) can avoid importing them.
   *
   * Delegates to the shared {@link isAuthoredTitle} predicate in `plot.ts`
   * (imported here as `isAuthoredTitleValue`), the single source of truth for
   * the placeholder-rejection rule.
   * @param {string} title - The title string to check.
   */
  public isAuthoredTitle(title: string): boolean {
    return isAuthoredTitleValue(title);
  }

  /**
   * Returns true when the given subtitle came from the MAIDR JSON, i.e. it
   * is not the placeholder default the Figure model substitutes when the
   * JSON omits `subtitle`. Same empty-string and collision caveats apply
   * as {@link isAuthoredTitle}.
   *
   * Currently DEFAULT_SUBTITLE and DEFAULT_CAPTION are both 'unavailable',
   * so this method is functionally identical to {@link isAuthoredCaption};
   * they are kept separate so the two can diverge independently without
   * touching callers.
   * @param {string} subtitle - The subtitle string to check.
   */
  public isAuthoredSubtitle(subtitle: string): boolean {
    return subtitle.trim() !== '' && subtitle !== DEFAULT_SUBTITLE;
  }

  /**
   * Returns true when the given caption came from the MAIDR JSON, i.e. it
   * is not the placeholder default the Figure model substitutes when the
   * JSON omits `caption`. Same empty-string and collision caveats apply
   * as {@link isAuthoredTitle}; same independence rationale applies as
   * {@link isAuthoredSubtitle}.
   * @param {string} caption - The caption string to check.
   */
  public isAuthoredCaption(caption: string): boolean {
    return caption.trim() !== '' && caption !== DEFAULT_CAPTION;
  }

  /**
   * Returns at-a-glance summaries for every subplot in the figure, in visual
   * (top-left first) order. Empty for single-panel figures.
   */
  public getSubplotSummaries(): SubplotSummary[] {
    return this.figure.getSubplotSummaries();
  }

  /**
   * Returns the figure-level subtitle. Use {@link isAuthoredSubtitle} to
   * distinguish an authored subtitle from the model's default substitution.
   * See {@link figureTitle} for why this reads the figure, not its state.
   */
  public get figureSubtitle(): string {
    return this.figure.subtitle;
  }

  /**
   * Returns the figure-level caption. Use {@link isAuthoredCaption} to
   * distinguish an authored caption from the model's default substitution.
   * See {@link figureTitle} for why this reads the figure, not its state.
   */
  public get figureCaption(): string {
    return this.figure.caption;
  }

  /**
   * Returns the figure-wide X axis label (shared across all subplots). Use
   * {@link isAuthoredAxisLabel} to distinguish an authored figure-level label
   * from the absent default.
   * See {@link figureTitle} for why this reads the figure, not its state.
   */
  public get figureXAxis(): string {
    return this.figure.xLabel;
  }

  /**
   * Returns the figure-wide Y axis label (shared across all subplots). Use
   * {@link isAuthoredAxisLabel} to distinguish an authored figure-level label
   * from the absent default.
   * See {@link figureTitle} for why this reads the figure, not its state.
   */
  public get figureYAxis(): string {
    return this.figure.yLabel;
  }

  /**
   * Returns true when the given axis label came from the MAIDR JSON's
   * figure-level `axes`, i.e. it is not the empty absent-default. Unlike layer
   * axes (which default to 'X'/'Y'), a figure-wide label is only meaningful
   * when explicitly authored, so an empty value means "fall back to the focused
   * subplot".
   * @param {string} label - The figure-level axis label to check.
   */
  public isAuthoredAxisLabel(label: string): boolean {
    return label.trim() !== '' && label !== DEFAULT_FIGURE_AXIS;
  }

  public toggleScope(scope: Scope): void {
    this.scopeContext.clear();
    this.scopeContext.push(scope);

    this.scopeChanged.fire(scope);
  }

  public get scope(): Scope {
    const currentScope = this.scopeContext.peek()!;
    return currentScope;
  }

  public isMovable(direction: MovableDirection): boolean {
    return this.active.isMovable(direction);
  }

  public moveOnce(direction: MovableDirection): void {
    this.active.moveOnce(direction);
  }

  public moveToExtreme(direction: MovableDirection): void {
    this.active.moveToExtreme(direction);
  }

  /**
   * What a jump to the left or right extreme is refused with on the active
   * trace, when the trace has a reason the edge signal would misstate.
   *
   * @param direction - Which way the jump goes
   * @returns What to tell the reader, or null at the figure and subplot
   *   levels and wherever the jump is made as usual
   */
  public extremeRefusal(direction: 'FORWARD' | 'BACKWARD'): string | null {
    const active = this.active;
    return active.level === 'trace' ? active.extremeRefusal?.(direction) ?? null : null;
  }

  /**
   * Why the active trace has no extremum for `[`, `]` and `G` to go to,
   * where that is by design.
   *
   * @param extreme - The extreme a bracket key asks for; left out for `G`
   * @returns The reason, or null at the figure and subplot levels and
   *   wherever the trace gives none
   */
  public noExtremaReason(extreme?: 'min' | 'max'): string | null {
    const active = this.active;
    return active.level === 'trace' ? active.noExtremaReason?.(extreme) ?? null : null;
  }

  public moveToIndex(row: number, col: number): void {
    this.active.moveToIndex(row, col);
  }

  /**
   * Enters the active element where the first arrow key would, when the
   * reader has not entered it yet, announcing it through the observers --
   * text, audio, braille and highlight together.
   *
   * Every element's first `moveOnce` enters rather than steps, whatever the
   * direction, and each trace keeps its own entry rules there (a scatter's
   * mode, a line's first populated series, a graph's parked cursor), so this
   * reuses it rather than restating them. A subplot is never entered on its
   * own: its first move would step a layer.
   *
   * @returns True when the element had not been entered (it has been now, or
   *   its emptiness announced); false when there is a current point already
   */
  public enterIfInitialEntry(): boolean {
    if (!this.active.isInitialEntry || this.active.level === 'subplot') {
      return false;
    }
    this.active.moveOnce('FORWARD');
    return true;
  }

  /**
   * Whether {@link navigateTo} would move to a target, without moving.
   *
   * Answers only for the target itself -- the layer exists and the cell or
   * point is on it. A caller that has modes to leave before the move (the
   * controller closes the delta layer and resets the rotor) asks this first,
   * so a target that will be refused leaves those modes exactly as they were.
   *
   * @param target - The layer and the cell or data point to land on
   * @returns True when the target names a position the figure has
   */
  public canNavigateTo(target: NavigationTarget): boolean {
    return this.resolveTarget(target) !== null;
  }

  /**
   * Moves the cursor to a position a host chose, wherever in the figure it is.
   *
   * The arrow keys move one step from where the reader stands; this lands them
   * on a mark somebody else pointed at -- a Tableau mark a sighted colleague
   * clicked, a canvas hit-test -- which may be in another subplot or another
   * layer of the one they are in. The plot stack is re-built to put that
   * layer on top exactly as {@link enterSubplot} and {@link selectTrace} would
   * have, but silently, so the reader hears one announcement: the mark they
   * landed on, through the trace's usual observer chain, with text, braille,
   * audio and highlight catching up together.
   *
   * Nothing moves unless the whole target resolves first: an unknown layer, a
   * point the trace cannot place, or a cell off its grid leaves the stack and
   * the cursor exactly as they were, and the caller is told so. A virtual
   * layer on top of the stack (the candlestick delta) is refused the same way
   * rather than popped from under the service that put it there.
   *
   * @param target - The layer and the cell or data point to land on
   * @returns True when the cursor moved there
   */
  public navigateTo(target: NavigationTarget): boolean {
    const located = this.locateLayer(target.layerId);
    if (located === null || this.resolveTarget(target) === null) {
      return false;
    }
    // The host names a point, and a grid would announce its cell. The target
    // is resolved again after, as leaving the grid can move the cursor's axis.
    if (isGridNavigable(located.trace) && located.trace.isGridModeActive()) {
      located.trace.setGridMode(false);
    }
    const resolved = this.resolveTarget(target);
    if (resolved === null) {
      return false;
    }
    const { subplotRow, subplotCol, layerIndex, subplot, trace, cell } = resolved;

    const active = this.plotContext.peek();
    if (active !== undefined && active.level === 'trace' && !this.isOnRealLayer()) {
      return false;
    }

    const figure = this.figure;
    if (figure.activeSubplot !== subplot || this.active.level === 'figure') {
      // Another panel, or the lobby of this one. The layer is selected within
      // its subplot first -- the one step that can still refuse -- so that a
      // refusal leaves the figure's cursor and the stack untouched; then the
      // stack is rebuilt the way `enterSubplot` builds it, figure at the
      // bottom, with the figure's own cursor moved without a word so the
      // lobby is never announced on the way through.
      if (layerIndex !== subplot.activeLayerIndex && subplot.selectLayer(layerIndex) === null) {
        return false;
      }
      figure.runSilently(() => figure.moveToIndex(subplotRow, subplotCol));
      this.plotContext.clear();
      this.plotContext.push(figure);
      this.plotContext.push(subplot);
      this.plotContext.push(trace);
      this.toggleScope(Scope.TRACE);
    } else if (layerIndex !== subplot.activeLayerIndex) {
      if (subplot.selectLayer(layerIndex) === null) {
        return false;
      }
      this.plotContext.pop();
      this.plotContext.push(trace);
    }

    return trace.moveToIndex(cell.row, cell.col);
  }

  /**
   * Resolves a target to the layer it names and the cell to land on.
   *
   * @param target - The layer and the cell or data point
   * @returns Where the layer sits and which cell to move to, or null when the
   *   layer is unknown, the point cannot be placed, or the cell is off the grid
   */
  private resolveTarget(target: NavigationTarget): {
    subplotRow: number;
    subplotCol: number;
    layerIndex: number;
    subplot: Subplot;
    trace: Trace;
    cell: { row: number; col: number };
  } | null {
    const located = this.locateLayer(target.layerId);
    if (located === null) {
      return null;
    }
    const { trace } = located;
    const cell = 'pointIndex' in target
      ? (isPointCloudAddressable(trace) ? trace.positionOfDataIndex(target.pointIndex) : null)
      : { row: target.row, col: target.col };
    // `positionOfDataIndex` already answers null for a point the trace does
    // not have. Its row is the point's slot in its column, which the
    // restore-cursor check in `isMovable` (row 0 in column mode) would
    // wrongly refuse, so only a row/col target goes through that check.
    if (cell === null || (!('pointIndex' in target) && !trace.isMovable([cell.row, cell.col]))) {
      return null;
    }
    return { ...located, cell };
  }

  /**
   * Finds a layer by its id across every subplot of the figure.
   *
   * @param layerId - The layer's id, as the grammar and `NavigateCallback` spell it
   * @returns Where the layer sits, or null when no subplot has it
   */
  private locateLayer(layerId: string): {
    subplotRow: number;
    subplotCol: number;
    layerIndex: number;
    subplot: Subplot;
    trace: Trace;
  } | null {
    const rows = this.figure.subplots;
    for (let subplotRow = 0; subplotRow < rows.length; subplotRow++) {
      for (let subplotCol = 0; subplotCol < rows[subplotRow].length; subplotCol++) {
        const subplot = rows[subplotRow][subplotCol];
        for (let layerIndex = 0; layerIndex < subplot.traces.length; layerIndex++) {
          const trace = subplot.traces[layerIndex][0];
          if (trace !== undefined && trace.getId() === layerId) {
            return { subplotRow, subplotCol, layerIndex, subplot, trace };
          }
        }
      }
    }
    return null;
  }

  /**
   * Re-announces the active element where it already stands.
   *
   * Every other entry point here moves first and notifies as a consequence, so
   * a caller that wants the current position sounded without a move has
   * nothing to call. Autoplay is that caller: it starts by scheduling a move,
   * so the point the user started from was never part of the pass and a
   * left-to-right playthrough was missing its first point (#615).
   *
   * Delegating rather than reaching for `active` at the call site keeps the
   * plot stack private, which is the same reason `moveOnce` and `isMovable`
   * are here.
   */
  public notifyStateUpdate(): void {
    this.active.notifyStateUpdate();
  }

  /**
   * Moves to the nearest point at (x, y) and returns directional guidance
   * toward the nearest data geometry in a single call.
   *
   * @param x - Screen-space x position
   * @param y - Screen-space y position
   * @returns Guidance state, or null when unavailable for current scope
   */
  public moveToPointAndGetPointerGuidance(x: number, y: number): PointerGuidanceState | null {
    return this.active.moveToPointAndGetPointerGuidance(x, y);
  }

  /**
   * Replaces the active trace at the top of the plot context with another
   * trace, leaving the rest of the stack (and its depth) untouched. Used by
   * the candlestick delta feature to activate its virtual layer and to
   * restore the real layer on exit.
   *
   * @param trace - The trace to make active
   * @returns The trace that was active before the swap, or null when the
   *   current context is not at trace level (nothing is swapped then)
   */
  public swapActiveTrace(trace: Trace): Trace | null {
    const current = this.plotContext.peek();
    if (!current || current.level !== 'trace') {
      return null;
    }
    this.plotContext.pop();
    this.plotContext.push(trace);
    return current as Trace;
  }

  /**
   * Returns the traces of the subplot the user is currently in, flattened in
   * layer order. Used to discover sibling layers (e.g., reference lines for
   * the candlestick delta feature).
   */
  public getActiveSubplotTraces(): Trace[] {
    return this.figure.activeSubplot.traces.flat();
  }

  /**
   * At-a-glance summaries of the layers of the subplot the reader is in, for
   * the chart description's layer tabs. Empty at figure level and for a
   * single-layer subplot -- in both cases there is no layer choice to offer.
   */
  public getLayerSummaries(): LayerSummary[] {
    if (!this.isOnRealLayer()) {
      return [];
    }
    return this.figure.activeSubplot.getLayerSummaries();
  }

  /**
   * Whether the element on top of the stack is one of the active subplot's own
   * layers.
   *
   * False at figure level, and false while a *virtual* layer is on top --
   * today the candlestick delta layer, which `swapActiveTrace` puts there
   * without it being one of the subplot's traces. Both answers matter to the
   * description's layer tabs: a strip listing the real layers while the reader
   * is on the delta layer offers a switch that would pop the delta trace off
   * the stack behind `CandlestickDeltaService`'s back, leaving it to swap its
   * anchor back in later and silently undo the reader's choice.
   */
  private isOnRealLayer(): boolean {
    const active = this.plotContext.peek();
    return active !== undefined
      && active.level === 'trace'
      && this.figure.activeSubplot.activeTrace === active;
  }

  /**
   * Makes the layer at `index` the active one without announcing the move.
   *
   * The description dialog's layer tabs are the caller: the reader picks a
   * layer while the modal is open, so the switch has to land in the model --
   * that is what makes Escape return them to *that* layer -- while staying
   * silent, because the trace's own announcement would talk over the dialog.
   * {@link notifyActiveTrace} is how the caller speaks it later.
   *
   * A no-op at figure level and when the index is already active or out of
   * range; the boundary tone {@link stepTrace} plays has no place here, where
   * the reader chose a specific layer from a list rather than stepped off the
   * end of one.
   *
   * @param index - Zero-based layer index within the active subplot
   * @returns True when the active layer changed
   */
  public selectTrace(index: number): boolean {
    if (!this.isOnRealLayer()) {
      return false;
    }
    const current = this.plotContext.peek();

    const subplot = this.figure.activeSubplot;
    if (index === subplot.activeLayerIndex) {
      return false;
    }

    const trace = subplot.selectLayer(index);
    if (!trace || trace === current) {
      return false;
    }

    this.plotContext.pop();
    this.plotContext.push(trace);
    return true;
  }

  /**
   * Announces the active layer as a layer switch -- "Layer 2 of 3: ..." --
   * through the trace's usual observer chain, so text, braille, audio and
   * highlight all catch up at once.
   *
   * Paired with {@link selectTrace}, which deliberately moves in silence: the
   * description dialog switches the layer as the reader browses the tabs and
   * calls this once, on close, so the reader is told which layer they have
   * landed back on rather than hearing every tab they passed through.
   */
  public notifyActiveTrace(): void {
    if (this.active.level !== 'trace') {
      return;
    }
    this.figure.activeSubplot.announceActiveLayer();
  }

  /**
   * The categories of the scatter the reader is on, for them to choose from.
   * Null at figure level and on any layer without at least two.
   */
  public getScatterFilter(): ScatterFilterState | null {
    return this.isOnRealLayer() ? this.figure.activeSubplot.scatterFilter : null;
  }

  /**
   * Leaves categories out of the scatter the reader is on, silently: like
   * {@link selectTrace}, paired with {@link notifyActiveTrace}.
   *
   * @param excluded - The categories to leave out; none brings back them all
   * @param onCreate - Called with a trace built for the choice, to observe it
   * @returns True when the reader is on the points that are kept
   */
  public filterScatter(excluded: readonly string[], onCreate: (trace: Trace) => void): boolean {
    if (!this.isOnRealLayer()) {
      return false;
    }
    const subplot = this.figure.activeSubplot;
    const inGrid = this.gridCell !== null;
    const trace = subplot.filterScatter(excluded, (created) => {
      // Before the reader's place is carried to it.
      this.startInGrid(created);
      onCreate(created);
    });
    if (trace === null) {
      return false;
    }
    this.plotContext.pop();
    // A chart left with one layer has no subplot under it when it is entered
    // again, and needs one for the layers this may have brought back.
    if (subplot.getSize() > 1 && this.plotContext.peek() !== subplot) {
      this.plotContext.push(subplot);
    }
    this.plotContext.push(trace);
    // A reader who turned to the grid stays in it: braille shows nothing else.
    if (inGrid && this.gridCell === null && isGridNavigable(trace)) {
      trace.setGridMode(true);
    }
    this._instructionContext = this.resolveInstructionContext(this.figure);
    return true;
  }

  public stepTrace(direction: MovableDirection): void {
    if (this.plotContext.size() > 1) {
      const previousTrace = this.active as Trace;
      this.plotContext.pop(); // Remove current Trace.
      const activeSubplot = this.active as Subplot;

      const newTrace = activeSubplot.switchLayer(direction);

      if (newTrace) {
        this.plotContext.push(newTrace);
      } else if (previousTrace) {
        // Restore previous trace on failure to avoid corrupting the stack
        this.plotContext.push(previousTrace);
      }
    } else {
      // The trace's boundary tone and the subplot's "no additional layer",
      // as `Subplot.switchLayer` reports a layer edge: the audio service
      // sounds the trace's state only, the subplot's is words.
      const onlySubplot = this.figure.subplots[0][0];
      const activeTrace = this.active as Trace;
      activeTrace.notifyOutOfBounds();
      onlySubplot.notifyOutOfBounds();
    }
  }

  /**
   * Descends from the multi-panel lobby into the focused subplot, pushing the
   * Subplot and its active Trace together so the stack never exposes a bare
   * Subplot.
   *
   * @returns True when the subplot was entered; false when the active element
   *   is not the figure, or the focused subplot has no layers to enter — the
   *   caller then stays in the lobby and announces that the panel is empty.
   */
  public enterSubplot(): boolean {
    if (this.active.level !== 'figure') {
      return false;
    }

    const activeFigure = this.active as Figure;
    const subplot = activeFigure.activeSubplot;
    const trace = subplot.activeTrace;
    if (!trace) {
      // A subplot authored with an empty `layers` array has nothing to enter.
      // Refusing keeps the user in the lobby with every other panel reachable,
      // rather than pushing a Subplot with no Trace under it.
      return false;
    }

    // The reader is on this subplot now, so the lobby's cursor has been
    // entered: when Escape brings them back, the next arrow key steps from
    // here instead of entering the lobby and naming the same subplot again.
    activeFigure.isInitialEntry = false;
    this.plotContext.push(subplot);
    trace.resetToInitialEntry();
    this.plotContext.push(trace);
    this.toggleScope(Scope.TRACE);
    return true;
  }

  public exitSubplot(): void {
    if (this.plotContext.size() > 2) {
      this.plotContext.pop(); // Remove current Trace.
      this.plotContext.pop(); // Remove current Subplot.
      this.active.notifyStateUpdate();
      this.toggleScope(Scope.SUBPLOT);
    }
  }

  /**
   * Opens a scatter row, column or grid cell for individual point navigation.
   *
   * The scope it is entered from -- the chart's, or braille's when the reader
   * reads the grid from the braille field -- is kept for
   * {@link exitGridCell} to return to.
   * @returns true if successfully entered cell mode, false if no points in cell
   */
  public enterGridCell(): boolean {
    const activeTrace = this.active;
    if (canInspectPoints(activeTrace)) {
      const from = this.scope;
      if (activeTrace.enterGridCell()) {
        this.gridCellReturnScope = from;
        this.toggleScope(Scope.GRID_CELL);
        return true;
      }
    }
    return false;
  }

  /**
   * Exits grid cell mode and returns to grid navigation, in the scope the cell
   * was entered from: back in braille mode for a reader who opened it there,
   * whose braille field is still showing and still has the focus.
   */
  public exitGridCell(): void {
    const activeTrace = this.active;
    if (isGridNavigable(activeTrace) && activeTrace.isInCellMode()) {
      activeTrace.exitGridCell();
      this.toggleScope(this.gridCellReturnScope);
    }
  }

  /**
   * Moves to the previous point within the current grid cell.
   */
  public moveCellPointLeft(): void {
    const activeTrace = this.active;
    if (isGridNavigable(activeTrace) && activeTrace.isInCellMode()) {
      activeTrace.moveCellPointLeft();
    }
  }

  /**
   * Moves to the next point within the current grid cell.
   */
  public moveCellPointRight(): void {
    const activeTrace = this.active;
    if (isGridNavigable(activeTrace) && activeTrace.isInCellMode()) {
      activeTrace.moveCellPointRight();
    }
  }

  public getInstruction(includeClickPrompt: boolean): string {
    const state = this.instructionContext.state;
    if (state.empty) {
      return t('model.instructionNoInfo', { type: t(LEVEL_NOUN[state.type]) });
    }

    const clickPrompt = includeClickPrompt
      ? t('model.instructionClickPrompt')
      : Constant.EMPTY;
    switch (state.type) {
      case 'figure':
        // A figure whose panels all have no layers -- a diagram with nothing
        // drawn in it yet -- has no subplot that can be entered and no points
        // to move through, so neither instruction would be true (#1429).
        if (this.figure.subplots.flat().every(subplot => subplot.traces.flat().length === 0)) {
          return t('model.instructionEmptyFigure', { clickPrompt });
        }
        return withScatterGroupHint(
          t('model.instructionFigure', { size: state.size, clickPrompt }),
          this.figure.subplots.some(row => row.some(panel => panel.hasScatterGroups)),
        );

      case 'subplot': {
        const subplotTraceOrientation = !state.trace.empty ? state.trace.orientation : undefined;
        // The layer's plot type as it announces itself, as the one-layer
        // instruction below names it: a Mermaid layer read as a tree is
        // called by its diagram ("Cynefin Framework"), not "tree".
        const subplotPlotType = formatPlotType(
          state.trace.empty ? plotTypeLabel(state.trace.traceType) : state.trace.plotType,
          subplotTraceOrientation,
        );
        return withScatterGroupHint(t('model.instructionSubplot', {
          size: state.size,
          index: state.index,
          plotType: subplotPlotType,
          clickPrompt,
        }), this.figure.activeSubplot.hasScatterGroups);
      }

      case 'trace': {
        // Handle edge case: if the trace calls itself multiline but has only
        // one group, treat it as a single line. Compared against the rendering
        // of the same key the trace announced itself with, so the two agree in
        // every language.
        let effectivePlotType = state.plotType;

        if (state.plotType === t('model.plotTypeMultiline') && state.groupCount === 1) {
          effectivePlotType = t('model.plotTypeSingleLine');
        }

        // Gated on the group count itself rather than on the plot type naming
        // itself 'multiline', so a trace that reports groups under its own
        // name — a multi-series step chart calls itself 'step' — still says
        // how many it has. Unchanged for line charts: LineTrace only sets
        // groupCount when there is more than one series. A contour's groups
        // are its levels, and it says so.
        const groupCountText
          = state.groupCount && state.groupCount > 1
            ? t(groupCountKey(state.traceType), { count: state.groupCount })
            : '';

        const displayType = formatPlotType(effectivePlotType, state.orientation);

        return t('model.instructionTrace', {
          displayType,
          groupCount: groupCountText,
          clickPrompt,
        });
      }
    }
  }
}
