import type { Disposable } from '@type/disposable';
import type { ExtremaTarget } from '@type/extrema';
import type { Maidr, MaidrLayer, MaidrSubplot } from '@type/grammar';
import type { Movable, MovableDirection } from '@type/movable';
import type { XValue } from '@type/navigation';
import type { ChartObjectList } from '@type/objectList';
import type { Observable } from '@type/observable';
import type {
  FigureState,
  LayerSummary,
  LayerSwitchTraceState,
  PanelHighlightState,
  PlotState,
  PointerGuidanceState,
  SubplotState,
  SubplotSummary,
  TraceState,
} from '@type/state';
import type { ScatterGroups } from '@util/scatterGroup';
import type { SubplotLayout } from '@util/subplotLayout';
import type { Dimension } from './abstract';
import type { ScatterExclusion, ScatterFilterState } from './scatterGroups';
import { TraceType } from '@type/grammar';
import { isGridNavigable } from '@type/navigation';
import { chartTypeLabel } from '@util/chartTypeLabel';
import { chartWithText } from '@util/producerText';
import { sameLegend, scatterGroups } from '@util/scatterGroup';
import { Svg } from '@util/svg';
import { AbstractPlot, DEFAULT_SUBPLOT_TITLE } from './abstract';
import { TraceFactory } from './factory';
import { MovableGrid } from './movable';
import { ScatterTrace } from './scatter';
import { categoryViews, filteredCloud, isFilterable, wholeCloud } from './scatterGroups';

/**
 * What a figure that names no title is called.
 *
 * Left in English, as {@link DEFAULT_SUBPLOT_TITLE} is and for the same
 * reason: {@link isAuthoredTitle} recognises it, so it is a sentinel and not
 * only a word. "MAIDR" is a proper noun in any case.
 */
export const DEFAULT_FIGURE_TITLE = 'MAIDR Plot';
/**
 * What a figure that authors no subtitle reports. A sentinel the description
 * dialog blanks and the announcement commands test for, so it stays English
 * and is translated where it is spoken.
 */
export const DEFAULT_SUBTITLE = 'unavailable';
/** What a figure that authors no caption reports. See {@link DEFAULT_SUBTITLE}. */
export const DEFAULT_CAPTION = 'unavailable';
/**
 * Sentinel for a figure-wide axis label that the JSON did not author. Empty
 * (rather than 'X'/'Y' like a layer axis) so callers can tell "no figure-level
 * label" apart from an authored one and fall back to the focused subplot.
 */
export const DEFAULT_FIGURE_AXIS = '';

/**
 * Whether a title came from the MAIDR JSON rather than a model placeholder
 * default the Figure / Trace models substitute when the JSON omits `title`.
 * Blank / whitespace-only titles also count as unauthored, since announcing a
 * bare label like "Title is " is not useful.
 *
 * Single source of truth for the placeholder-rejection rule, shared by
 * {@link Context.isAuthoredTitle}, {@link TextService}, and the subplot cue
 * builders so the rule cannot drift across copies.
 *
 * Known limitation: a title authored as the exact placeholder string
 * (e.g. "MAIDR Plot" or "unavailable") is filtered out; the sentinel defaults
 * are deliberately uncommon strings to minimize collision risk.
 * @param title - The title string to check.
 * @returns True when the title was authored in the JSON.
 */
export function isAuthoredTitle(title: string): boolean {
  return (
    title.trim() !== ''
    && title !== DEFAULT_FIGURE_TITLE
    && title !== DEFAULT_SUBPLOT_TITLE
  );
}

/**
 * The authored title of the figure lobby's focused subplot, or '' when the
 * subplot has no authored title. The subplot's title is stored on its active
 * trace; placeholder defaults are rejected via {@link isAuthoredTitle}. The
 * `!state.subplot` guard is defensive so a malformed figure state cannot crash
 * callers. Shared by the lobby navigation text (TextService) and the exit cue
 * (subplotCue) so the traversal is defined once.
 * @param state - A figure lobby state (e.g. context.state at/after the lobby).
 * @returns The authored focused-subplot title, or ''.
 */
export function focusedSubplotTitle(state: PlotState): string {
  if (
    state.type !== 'figure'
    || state.empty
    || !state.subplot
    || state.subplot.empty
    || state.subplot.trace.empty
  ) {
    return '';
  }
  const title = state.subplot.trace.title;
  return isAuthoredTitle(title) ? title : '';
}

/**
 * Whether a subplot cell arrived with a `layers` array we can iterate.
 *
 * `layers` is required in `MaidrSubplot`, but that is a claim about
 * TypeScript callers and the schema arrives at runtime as JSON -- from
 * py-maidr, from r-maidr, from a hand-authored `maidr` attribute. Any of
 * them can emit a cell the type says is impossible.
 *
 * Checked with `Array.isArray` rather than for truthiness, because the
 * shapes that break are not only the falsy ones: `{ layers: {} }` passes
 * `?? []` untouched and then throws `layers.map is not a function`, which
 * is the same failure as a missing key wearing a different hat.
 *
 * One predicate for both callers below, so the two cannot drift apart.
 */
function hasLayerArray(subplot: MaidrSubplot | undefined): subplot is MaidrSubplot {
  return Array.isArray(subplot?.layers);
}

/**
 * Represents a figure containing one or more subplots
 */
export class Figure extends AbstractPlot<FigureState> implements Movable, Observable<FigureState>, Disposable {
  protected get dimension(): Dimension {
    return {
      rows: this.subplots.length,
      cols: this.subplots[this.row].length,
    };
  }

  /** @see Trace.level */
  public get level(): 'figure' {
    return 'figure';
  }

  public readonly id: string;
  protected movable: Movable;

  /*
   * The figure's own labels and panel count, fixed by the constructor.
   *
   * Public because `Figure.state` is an expensive way to read a constant: it
   * builds the focused subplot's whole state -- and through it the active
   * trace's audio, braille, text and highlight -- to carry six values that
   * were decided before any of that existed. `Context` exposes them to the
   * description and label commands, which read several in a row.
   */
  public readonly title: string;
  public readonly subtitle: string;
  public readonly caption: string;
  public readonly xLabel: string;
  public readonly yLabel: string;

  public readonly subplots: Subplot[][];
  public readonly size: number;

  /**
   * Maps each data (row, col) to its 1-based visual position (top-left = 1).
   * Populated by {@link applyLayout}; defaults to data-array order.
   */
  private visualOrderMap: Map<string, number>;

  /**
   * Whether pressing Up arrow should decrease the data row index
   * (true when data row 0 is visually at the top).
   * Set by {@link applyLayout}; defaults to `false`.
   */
  private invertVertical: boolean;

  /**
   * Creates a new Figure instance from MAIDR data.
   *
   * After construction, call {@link applyLayout} with the result of
   * `resolveSubplotLayout()` to set visual ordering and axes references.
   * @param chart - The MAIDR data containing figure information and subplots
   */
  public constructor(chart: Maidr) {
    super();

    // Text fields a producer wrote as something other than text are read as
    // absent, before anything below calls a string method on them.
    const maidr = chartWithText(chart);
    this.id = maidr.id;

    this.title = maidr.title ?? DEFAULT_FIGURE_TITLE;
    this.subtitle = maidr.subtitle ?? DEFAULT_SUBTITLE;
    this.caption = maidr.caption ?? DEFAULT_CAPTION;
    this.xLabel = maidr.axes?.x?.label ?? DEFAULT_FIGURE_AXIS;
    this.yLabel = maidr.axes?.y?.label ?? DEFAULT_FIGURE_AXIS;

    const subplots = maidr.subplots as MaidrSubplot[][];
    // Built one at a time so a subplot that throws does not strand what the
    // subplots before it inserted into the chart: a figure that never
    // finishes constructing is never disposed.
    const built: Subplot[][] = [];
    try {
      subplots.forEach((row, r) => {
        const cells: Subplot[] = [];
        built.push(cells);
        row.forEach((subplot, c) => {
          // Reporting the position is the only signal a producer author ever
          // gets, and reading the cell as empty in silence would trade a loud
          // failure for an invisible one.
          if (!hasLayerArray(subplot)) {
            console.warn(
              `[Figure] Subplot [${r}][${c}] has no \`layers\` array; reading `
              + `it as an empty subplot. The producer of this schema should `
              + `emit \`{ id, layers: [] }\` for positions no chart occupies.`,
            );
          }
          cells.push(new Subplot(subplot));
        });
      });
    } catch (error) {
      built.forEach(row => row.forEach(subplot => subplot.dispose()));
      throw error;
    }
    this.subplots = built;
    this.size = this.subplots.reduce((sum, row) => sum + row.length, 0);

    // Defaults until applyLayout() is called.
    this.visualOrderMap = new Map<string, number>();
    this.invertVertical = false;
    this.movable = new MovableGrid<Subplot>(this.subplots);
  }

  /**
   * Applies pre-computed visual layout data to this figure and its subplots.
   *
   * Must be called once after construction (and before the figure is used)
   * with the result of `resolveSubplotLayout()`.
   *
   * @param layout - The pre-computed layout from the utility function.
   */
  public applyLayout(layout: SubplotLayout): void {
    this.visualOrderMap = layout.visualOrderMap;
    this.invertVertical = layout.invertVertical;

    // Propagate axes and panel element references to each subplot.
    for (let r = 0; r < this.subplots.length; r++) {
      for (let c = 0; c < this.subplots[r].length; c++) {
        const axesEl = layout.axesElements.get(`${r},${c}`) ?? null;
        this.subplots[r][c].setAxesElement(axesEl);
        this.subplots[r][c].setPanelElement(layout.panelElements.get(`${r},${c}`) ?? null);
      }
    }

    // Re-create movable starting at the visually top-left subplot.
    this.movable = new MovableGrid<Subplot>(this.subplots, { row: layout.topLeftRow });
  }

  /**
   * Overrides navigation to conditionally invert vertical direction.
   * When data row 0 is at the visual top, we invert UPWARD/DOWNWARD so that
   * pressing Up arrow moves toward lower row indices (visual top).
   */
  public override moveOnce(direction: MovableDirection): boolean {
    return super.moveOnce(this.adjustDirection(direction));
  }

  /**
   * Overrides extreme navigation with the same directional adjustment.
   */
  public override moveToExtreme(direction: MovableDirection): boolean {
    return super.moveToExtreme(this.adjustDirection(direction));
  }

  /**
   * Overrides movability checks with the same directional adjustment, so the
   * check-then-move idiom (`if (isMovable(d)) moveOnce(d)`) stays consistent
   * with moveOnce/moveToExtreme on inverted layouts.
   */
  public override isMovable(target: [number, number] | MovableDirection): boolean {
    return super.isMovable(Array.isArray(target) ? target : this.adjustDirection(target));
  }

  /**
   * Adjusts the navigation direction based on the data-to-visual mapping.
   * Inverts UPWARD/DOWNWARD when the data array is ordered top-to-bottom
   * (since MovableGrid maps UPWARD to row+1, but we need it to go to a lower row).
   */
  private adjustDirection(direction: MovableDirection): MovableDirection {
    if (!this.invertVertical) {
      return direction;
    }
    switch (direction) {
      case 'UPWARD':
        return 'DOWNWARD';
      case 'DOWNWARD':
        return 'UPWARD';
      default:
        return direction;
    }
  }

  /**
   * Cleans up all subplots and releases resources
   */
  public override dispose(): void {
    this.subplots.forEach(row => row.forEach(subplot => subplot.dispose()));
    this.subplots.length = 0;
    super.dispose();
  }

  /**
   * Gets the 2D array of subplots
   * @returns The subplots array
   */
  protected get values(): Subplot[][] {
    return this.subplots;
  }

  /** What the reader has left out of each scatter in the figure. */
  public get scatterExclusions(): ScatterExclusion[] {
    return this.subplots.flatMap((row, subplotRow) => row.flatMap((subplot, subplotCol) =>
      subplot.scatterExclusions.map(exclusion => ({ subplotRow, subplotCol, ...exclusion }))));
  }

  /**
   * Leaves out what a reader had left out of the figure this one replaces.
   * Before their position is restored, which counts the layers it leaves.
   */
  public restoreScatterExclusions(exclusions: readonly ScatterExclusion[]): void {
    for (const { subplotRow, subplotCol, layerId, excluded } of exclusions) {
      this.subplots[subplotRow]?.[subplotCol]?.restoreScatterExclusion(layerId, excluded);
    }
  }

  /**
   * Gets the currently active subplot based on row and column position
   * @returns The active subplot
   */
  public get activeSubplot(): Subplot {
    return this.subplots[this.row][this.col];
  }

  /**
   * Gets the current state of the figure including active subplot
   * @returns The complete figure state
   */
  public get state(): FigureState {
    // Use the visual order map to determine the correct display index.
    // This is data-ordering-agnostic: always shows top-left as "Subplot 1".
    const key = `${this.row},${this.col}`;
    const currentIndex = this.visualOrderMap.get(key);
    if (currentIndex === undefined) {
      console.warn(`[Figure] Visual order map missing key "${key}". Was applyLayout() called?`);
    }

    const activeSubplot = this.activeSubplot;

    return {
      empty: false,
      type: 'figure',
      title: this.title,
      subtitle: this.subtitle,
      caption: this.caption,
      xAxis: this.xLabel,
      yAxis: this.yLabel,
      size: this.size,
      index: currentIndex ?? 1,
      subplot: activeSubplot.getStateWithFigurePosition(this.row, this.col),
      traceTypes: activeSubplot.traceTypes,
      highlight: this.highlight,
    };
  }

  /**
   * The panel the lobby is on, for its outline: whatever
   * {@link resolveSubplotLayout} found to draw it round, for every producer
   * that draws or names one, rather than only the matplotlib axes groups
   * this used to wait for.
   */
  protected get highlight(): PanelHighlightState {
    const panel = this.activeSubplot.panelElement;
    if (panel !== null) {
      return {
        empty: false,
        elements: panel,
      };
    }

    return {
      empty: true,
      type: 'trace',
      audio: {
        y: this.row,
        x: this.col,
        rows: this.subplots.length,
        cols: this.subplots[this.row].length,
      },
    };
  }

  /**
   * Builds at-a-glance summaries of every subplot in the figure, ordered by
   * visual position (top-left first). Returns an empty array for single-panel
   * figures since there is nothing extra to surface.
   */
  public getSubplotSummaries(): SubplotSummary[] {
    if (this.size <= 1) {
      return [];
    }

    const summaries: SubplotSummary[] = [];
    for (let r = 0; r < this.subplots.length; r++) {
      for (let c = 0; c < this.subplots[r].length; c++) {
        const subplot = this.subplots[r][c];
        const key = `${r},${c}`;
        const visualIndex = this.visualOrderMap.get(key) ?? summaries.length + 1;
        summaries.push({
          index: visualIndex,
          title: subplot.primaryTitle,
          // Labelled here rather than in the view: the dialog used to print
          // the raw enum values this array holds, so a scatter panel read
          // "1. point" and a normalized bar panel "3. stacked_normalized_bar".
          // `Subplot.traceTypes` stays raw -- `FigureState.traceTypes` and the
          // adapter tests are about the wire values, not about display.
          traceTypes: subplot.traceTypes.map(type => chartTypeLabel(type as TraceType)),
          isActive: r === this.row && c === this.col,
        });
      }
    }
    summaries.sort((a, b) => a.index - b.index);
    return summaries;
  }

  protected get outOfBoundsState(): FigureState {
    return {
      empty: true,
      type: 'figure',
    };
  }
}

/**
 * A scatter whose categories the reader can choose among, with every trace
 * built for it. The ones left out stay here while they are off the layers.
 */
interface ScatterCloud {
  layer: MaidrLayer;
  groups: ScatterGroups;
  sourceIndex: number;
  /** Every point. The filtered cloud borrows its marks. */
  whole: ScatterTrace;
  views: { category: string; trace: Trace; sourceIndex: number }[];
  excluded: ReadonlySet<string>;
  /** Stands in for the whole cloud while something is left out. */
  filtered: Trace | null;
}

export class Subplot extends AbstractPlot<SubplotState> implements Movable, Observable<SubplotState>, Disposable {
  protected get dimension(): Dimension {
    return {
      rows: this.values.length,
      // Optional index: a subplot authored with an empty `layers` array has
      // no rows at all, so there is no row length to read.
      cols: this.values[this.row]?.length ?? 0,
    };
  }

  /** @see Trace.level */
  public get level(): 'subplot' {
    return 'subplot';
  }

  protected readonly movable: Movable;

  public readonly traces: Trace[][];
  private readonly scatterClouds: ScatterCloud[] = [];
  /** The producer's layer index for each keyboard layer, including category views. */
  private readonly sourceLayerIndices: number[] = [];
  /**
   * Title of the subplot's first layer, used as the subplot title in
   * description summaries. Empty string when no layer title was provided.
   */
  public readonly primaryTitle: string;

  /**
   * The element the subplot's own `selector` names, as the chart drew it.
   *
   * Not a hidden copy beside it, as this was. Nothing outlines the copy, and
   * a copy of a panel drawn as an `<svg>` of its own, as Victory draws one,
   * kept the room the panel takes up: every panel was followed by a blank of
   * its own height, and the figure grew to three times its size on focus.
   */
  private readonly highlightValue: Element | null;
  private readonly isViolinPlot: boolean;
  /**
   * Every selector the first layer names, whatever their shape, for finding
   * where the subplot is drawn and the panel that holds its marks.
   */
  private readonly layerMarkSelectors: readonly string[];

  /**
   * The pre-resolved parent `<g id="axes_*">` SVG element for this subplot.
   * Set by {@link Figure.applyLayout} after construction; `null` until then.
   */
  private _axesElement: SVGElement | null = null;

  /**
   * The element the subplot's outline is drawn round in the lobby. Set by
   * {@link Figure.applyLayout} after construction; `null` until then, and
   * when no panel is known.
   */
  private _panelElement: Element | null = null;

  /**
   * Creates a new Subplot instance from MAIDR subplot data
   * @param subplot - The MAIDR subplot data containing layers
   */
  public constructor(subplot: MaidrSubplot) {
    super();

    // Tolerated rather than trusted: `Figure` maps every cell through this
    // eagerly, so throwing here aborts the whole figure -- every well-formed
    // subplot with it -- and leaves a chart that draws but cannot be driven.
    // An empty subplot is already a supported state (`isFigureLevel`,
    // `MovableGrid`, `getActiveTrace` all handle one), so degrading to it
    // costs the rest of the figure nothing. `Figure` warns about the cell.
    const layers = hasLayerArray(subplot) ? subplot.layers : [];
    this.primaryTitle = layers[0]?.title ?? '';

    // Every selector the first layer names, whatever its shape, for finding
    // where the subplot is drawn.
    this.layerMarkSelectors = [...new Set(Subplot.selectorsIn(layers[0]?.selectors))];

    // Violin detection: explicit layer types (VIOLIN_KDE / VIOLIN_BOX)
    const layerTypes = layers.map(layer => layer.type);
    this.isViolinPlot
      = layerTypes.includes(TraceType.VIOLIN_KDE)
        || layerTypes.includes(TraceType.VIOLIN_BOX);

    // Page Up and Down and the description tabs walk the same rows. Keep a
    // scatter's category views beside the whole cloud, before the next layer.
    // Built one at a time so a layer the factory rejects does not strand
    // what the layers before it inserted: every trace clones its highlight
    // elements into the chart as it is constructed, and a subplot that never
    // finishes constructing is never disposed.
    const traces: Trace[][] = [];
    let aggregate: { trace: ScatterTrace; legend: ScatterGroups; cloud?: ScatterCloud } | undefined;
    try {
      for (const [index, layer] of layers.entries()) {
        const groups = scatterGroups(layer);
        // Some producers supply their own All and category layers. Match
        // only a contiguous run with an explicit shared legend. These layers
        // own their marks and indices, and share only the sound scales.
        const authored = layer.scatterGroups?.views === false && groups !== undefined && groups.declared.length > 0;
        if (!(authored && aggregate && sameLegend(groups, aggregate.legend))) {
          aggregate = undefined;
        }
        const trace = groups
          ? TraceFactory.create(wholeCloud(layer, groups), {
              levels: aggregate?.legend.levels ?? groups.levels,
              label: groups.label,
              scaleSource: aggregate?.trace,
            })
          : TraceFactory.create(layer);
        traces.push([trace]);
        this.sourceLayerIndices.push(index);
        if (groups && trace instanceof ScatterTrace) {
          if (aggregate?.cloud) {
            // An authored sibling holds one category (see `sameLegend`).
            const [category] = groups.members.keys();
            aggregate.cloud.views.push({ category, trace, sourceIndex: index });
          }
          const cloud: ScatterCloud | undefined = isFilterable(groups)
            ? { layer, groups, sourceIndex: index, whole: trace, views: [], excluded: new Set(), filtered: null }
            : undefined;
          if (cloud) {
            this.scatterClouds.push(cloud);
          }
          if (authored && groups.members.size > 1) {
            aggregate = { trace, legend: groups, cloud };
          }
          for (const subset of categoryViews(layer, groups, trace)) {
            const view = TraceFactory.create(subset.layer, subset.view);
            traces.push([view]);
            this.sourceLayerIndices.push(index);
            cloud?.views.push({ category: subset.category, trace: view, sourceIndex: index });
          }
        }
      }
    } catch (error) {
      traces.forEach(row => row.forEach(trace => trace.dispose()));
      throw error;
    }
    this.traces = traces;

    this.highlightValue = Subplot.findOwnElement(subplot?.selector);
    this.movable = new MovableGrid<Trace>(this.traces);
  }

  public override dispose(): void {
    this.allTraces.forEach(trace => trace.dispose());
    this.traces.length = 0;
    this.scatterClouds.length = 0;
    super.dispose();
  }

  /**
   * The type of each layer offered to the reader. Read from the lightweight
   * traceType accessor rather than trace.state, which would compute full
   * audio/braille/text/highlight state per trace.
   */
  public get traceTypes(): string[] {
    return this.traces.flat().map(trace => trace.traceType);
  }

  /** A keyboard reader can switch between a whole scatter and its groups. */
  public get hasScatterGroups(): boolean {
    return this.scatterClouds.some(cloud => Subplot.cloudRows(cloud).length > 1);
  }

  /**
   * Every trace built for the subplot, those the reader's choice of
   * categories has taken off the layers included. For what concerns the
   * chart as drawn, or has to be ready for when they come back.
   */
  public get allTraces(): Trace[] {
    const traces = new Set(this.traces.flat());
    for (const { whole, views } of this.scatterClouds) {
      traces.add(whole);
      views.forEach(view => traces.add(view.trace));
    }
    return [...traces];
  }

  /**
   * The layers a cloud offers with its current choice of categories: the
   * points kept together, then each kept category. One category alone is
   * the whole of what is kept, and gets no second layer saying so.
   */
  private static cloudRows(cloud: ScatterCloud): { trace: Trace; sourceIndex: number }[] {
    const { whole, filtered, excluded, groups, views, sourceIndex } = cloud;
    const combined = { trace: filtered ?? whole, sourceIndex };
    return groups.members.size - excluded.size === 1
      ? [combined]
      : [combined, ...views.filter(view => !excluded.has(view.category))];
  }

  /** The cloud the active layer belongs to, if the reader can filter it. */
  private get activeCloud(): ScatterCloud | null {
    const active = this.activeTrace;
    return this.scatterClouds.find(cloud => Subplot.cloudRows(cloud).some(row => row.trace === active)) ?? null;
  }

  /** The categories to choose from on the active layer, or null without any. */
  public get scatterFilter(): ScatterFilterState | null {
    const cloud = this.activeCloud;
    if (cloud === null) {
      return null;
    }
    const { groups, excluded } = cloud;
    return {
      label: groups.label,
      levels: groups.levels
        .filter(name => groups.members.has(name))
        .map(name => ({ name, included: !excluded.has(name) })),
    };
  }

  /**
   * Leaves categories out of the scatter the reader is on, and puts them on
   * the points that are kept, at the place nearest to where they were.
   * Announces nothing.
   *
   * @param excluded - The categories to leave out; none brings back them all
   * @param onCreate - Called with a trace built for the choice, to observe it
   * @returns The trace the reader is on now, or null when the active layer has
   *   no categories to choose from or none of them would be left
   */
  public filterScatter(excluded: readonly string[], onCreate: (trace: Trace) => void): Trace | null {
    const cloud = this.activeCloud;
    const from = this.activeTrace;
    if (cloud === null || from === null) {
      return null;
    }
    const xValue = from.getCurrentXValue();
    const replaced = cloud.filtered;
    if (!this.excludeFrom(cloud, excluded)) {
      return null;
    }
    const to = cloud.filtered ?? cloud.whole;
    if (cloud.filtered) {
      onCreate(cloud.filtered);
    }
    this.isInitialEntry = false;
    this.row = this.traces.findIndex(([trace]) => trace === to);
    this.col = 0;
    if (to !== from) {
      to.runSilently(() => Subplot.carryPosition(from, to, xValue));
    }
    // After the carry, which may read the position from it.
    replaced?.dispose();
    return to;
  }

  /** What the reader has left out of each scatter here, to put back later. */
  public get scatterExclusions(): { layerId: string; excluded: string[] }[] {
    return this.scatterClouds
      .filter(cloud => cloud.excluded.size > 0)
      .map(cloud => ({ layerId: cloud.whole.getId(), excluded: [...cloud.excluded] }));
  }

  /**
   * Leaves out again what a reader had left out of a scatter before its model
   * was rebuilt. Moves nothing: the caller restores the reader's position.
   *
   * @param layerId - The scatter's layer
   * @param excluded - The categories to leave out
   */
  public restoreScatterExclusion(layerId: string, excluded: readonly string[]): void {
    const cloud = this.scatterClouds.find(({ whole }) => whole.getId() === layerId);
    if (cloud) {
      this.excludeFrom(cloud, excluded);
    }
  }

  /**
   * Rebuilds a cloud's layers without some of its categories. The caller
   * disposes the filtered trace this replaces.
   *
   * @returns False, changing nothing, when no category would be left
   */
  private excludeFrom(cloud: ScatterCloud, excluded: readonly string[]): boolean {
    const { layer, groups, whole } = cloud;
    const left = new Set(excluded.filter(category => groups.members.has(category)));
    if (left.size === groups.members.size) {
      return false;
    }
    const before = Subplot.cloudRows(cloud);
    const start = this.traces.findIndex(([trace]) => trace === before[0].trace);
    if (left.size > 0) {
      const kept = filteredCloud(layer, groups, left, whole);
      cloud.filtered = TraceFactory.create(kept.layer, kept.view);
    } else {
      cloud.filtered = null;
    }
    cloud.excluded = left;
    const after = Subplot.cloudRows(cloud);
    // In place: the cursor walks this very array.
    this.traces.splice(start, before.length, ...after.map(row => [row.trace]));
    this.sourceLayerIndices.splice(start, before.length, ...after.map(row => row.sourceIndex));
    return true;
  }

  public getRow(): number {
    return this.row;
  }

  /**
   * Gets the number of traces in the subplot
   * @returns The size (number of traces)
   */
  public getSize(): number {
    return this.traces.length;
  }

  /**
   * Gets the 2D array of traces
   * @returns The traces array
   */
  protected get values(): Trace[][] {
    return this.traces;
  }

  /**
   * Gets the currently active trace based on row and column position.
   *
   * Nullable because a subplot is allowed to have no layers at all: producers
   * legitimately emit `layers: []` for an unoccupied grid cell in a
   * non-rectangular layout, or for a panel whose geom MAIDR does not support
   * yet. Callers must treat `null` as "this panel has nothing to describe"
   * rather than assume a trace is always there — before this was nullable, an
   * empty `layers` array threw here during figure construction and left the
   * whole figure inert.
   * @returns The active trace, or `null` when the subplot has no layers.
   */
  public get activeTrace(): Trace | null {
    return this.traces[this.row]?.[this.col] ?? null;
  }

  /**
   * Index within the layers offered to the reader, including scatter views.
   */
  public get activeLayerIndex(): number {
    return this.row;
  }

  /** The original layer to which a live update or canvas highlight refers. */
  public get activeSourceLayerIndex(): number {
    return this.sourceLayerIndices[this.row] ?? this.row;
  }

  /** Whether this layer shows only a selection of the original observations. */
  public get isScatterSelection(): boolean {
    const trace = this.activeTrace;
    return trace instanceof ScatterTrace && trace.isSelection;
  }

  /**
   * Override moveOnce to avoid "initial entry" no-op behavior for layer navigation.
   *
   * For multi-layer subplots, the MovableGrid is used to step between layers
   * (traces). We don't want the first PageUp/PageDown to be eaten by
   * handleInitialEntry; instead, it should actually switch layers.
   */
  public override moveOnce(direction: MovableDirection): boolean {
    // For multi-layer subplots, clear initial-entry state on first move so the
    // first PageUp/PageDown actually switches layers.
    if (this.traces.length > 1 && this.isInitialEntry) {
      this.isInitialEntry = false;
    }
    return super.moveOnce(direction);
  }

  /**
   * Steps the active layer without notifying observers.
   *
   * A layer switch is announced from the newly positioned trace (see
   * {@link switchLayer}). A subplot notification at this point would describe
   * the new trace at whatever column it was left on, before X-preservation has
   * moved it. Like {@link moveOnce}, the first step on a multi-layer subplot is
   * a real step rather than the initial-entry no-op.
   *
   * @param direction - The direction to step in
   * @returns True when the active layer changed
   */
  public stepLayer(direction: MovableDirection): boolean {
    if (this.traces.length > 1 && this.isInitialEntry) {
      this.isInitialEntry = false;
    }
    return this.movable.moveOnce(direction);
  }

  /**
   * Switches to the adjacent layer, carrying the reader's position across and
   * announcing the result once.
   *
   * The whole layer switch, as opposed to {@link stepLayer}'s bare cursor
   * step: it preserves X (and Y where both traces support it), reports the
   * boundary when there is no adjacent layer, and notifies from the trace once
   * it is positioned. `Context.stepTrace` is the caller, and swaps the trace at
   * the top of its stack for whatever comes back.
   *
   * @param direction - The direction to switch in
   * @returns The newly active trace (the same one at a boundary), or null when
   *   the subplot has no layer to read
   */
  public switchLayer(direction: MovableDirection): Trace | null {
    const currentTrace = this.activeTrace;
    if (!currentTrace) {
      return null;
    }

    // At the edge of the layers there is one boundary to report: the trace's
    // tone and the subplot's "no additional layer", once each -- the audio
    // service sounds the trace's state only, the subplot's is words. Checked
    // before moving, because `moveOnce` would notify the subplot's boundary
    // itself and the pair below would then repeat it.
    if (!this.isMovable(direction)) {
      currentTrace.notifyOutOfBounds();
      this.notifyOutOfBounds();
      return currentTrace;
    }

    // Switch to next/previous trace. Stepped silently: a subplot notification
    // here would describe the new trace at the column it was left on, before
    // X-preservation has positioned it. The switch is announced from the
    // positioned trace below.
    const currentXValue = currentTrace.getCurrentXValue();
    this.stepLayer(direction);
    const newTrace = this.activeTrace;

    if (!newTrace) {
      return null;
    }

    // Carried silently too, as `selectLayer` carries it: the move positions
    // the new trace's cursor, and a cursor move announces itself, so every
    // observer heard the point once as a move and again as the switch -- the
    // tone twice, a few milliseconds apart. A carry that misses is not a
    // boundary either: the switch landed.
    newTrace.runSilently(() => {
      Subplot.carryPosition(currentTrace, newTrace, currentXValue);
    });

    // Notify after positioning is complete
    this.notifyLayerSwitch(newTrace);
    return newTrace;
  }

  /**
   * Makes the layer at `index` the active one, carrying the reader's position
   * across the same way a PageUp/PageDown step does -- and announcing nothing.
   *
   * The silence is the point: this is the jump the chart description's layer
   * tabs make while the modal is open, and the trace's own announcement there
   * would talk over the dialog. The caller decides when the reader is told;
   * {@link switchLayer} is still the announcing path for the keyboard.
   *
   * @param index - Zero-based layer index within the subplot
   * @returns The newly active trace, the current one when `index` already is
   *   the active layer, or null when the subplot has no layer to read or the
   *   index is out of range.
   */
  public selectLayer(index: number): Trace | null {
    const currentTrace = this.activeTrace;
    if (!currentTrace) {
      return null;
    }
    if (index === this.row) {
      return currentTrace;
    }

    // Read before the move, as `switchLayer` does: the value belongs to the
    // layer being left.
    const currentXValue = currentTrace.getCurrentXValue();
    // `moveToIndex` bounds-checks against the grid and clears initial entry,
    // so an out-of-range tab index leaves the active layer untouched.
    if (!this.movable.moveToIndex(index, 0)) {
      return null;
    }

    const newTrace = this.activeTrace;
    if (!newTrace) {
      return null;
    }

    // Muted: carrying the position moves the incoming trace's cursor, and a
    // cursor move normally announces itself. Here the reader is reading a
    // modal, so that announcement would land in the live region the dialog is
    // using. The caller speaks the switch once, on the way out.
    newTrace.runSilently(() => {
      Subplot.carryPosition(currentTrace, newTrace, currentXValue);
    });
    return newTrace;
  }

  /**
   * Carries the reader's position from the layer being left onto the layer
   * being entered: both X and Y where the two traces can express both, and X
   * alone otherwise.
   *
   * A number is carried only between layers read along one axis (see
   * {@link sharesPlaceAxis}). It is a place on the axis it was read on, and
   * the nearest x of a layer drawn along another is a different measurement
   * that happens to be close: a bell curve over the measurements it was
   * fitted to took 2.48 cm of sepal length to observation 2, and observation
   * 3 back to 3.06 cm. The layer entered keeps its own place then -- where
   * the reader last was on it, or where a switch would enter it first -- as
   * it does when an x cannot be found on it. A name is the same thing on any
   * layer, and is carried whatever the axes.
   *
   * Shared by {@link switchLayer} and {@link selectLayer} so a keyboard step
   * and a description-dialog jump land the cursor in the same place. Static
   * because it is a function of the two traces, not of the subplot.
   *
   * @param from - The trace being left
   * @param to - The trace being entered
   * @param xValue - `from`'s x value, read before the move
   */
  private static carryPosition(from: Trace, to: Trace, xValue: XValue | null): void {
    const fromXValue = Subplot.carriedXValue(from, to, xValue);
    if (typeof fromXValue !== 'number' || Subplot.sharesPlaceAxis(from, to)) {
      Subplot.moveToCarried(from, to, fromXValue);
    } else if (to.isInitialEntry) {
      // Nothing to carry, onto a layer never visited: it is entered where a
      // switch carrying its own first x would enter it, which is where its
      // place is read from -- a box plot at its first box's lower whisker,
      // not at outliers it may not have.
      const own = to.getCurrentXValue();
      if (own !== null) {
        to.moveToXValue(own);
      }
    }

    // One cell of the grid is one place on every view of a scatter plot, which
    // the point carried above may not be in.
    if (isGridNavigable(to)) {
      to.takeGridCell(from);
    }

    // A layer the position could not be carried into, and never visited, is
    // entered where the switch announces it. Left in initial entry it showed
    // no highlight, and the first arrow re-announced the same point instead of
    // moving. Not where (0, 0) holds nothing to enter, as on a graph whose
    // first depth is empty.
    if (to.isInitialEntry && to.isMovable([to.row, to.col])) {
      to.isInitialEntry = false;
    }
  }

  /**
   * Whether two layers are read along one axis, as far as the labels they
   * authored for it tell (see {@link Trace.placeAxisLabel}): the same label,
   * or none on one of them, which says nothing and leaves the switch carrying
   * the x as it always has. Labels that differ only in letter case or spacing
   * are the same name to a listener, and the same label; a different word or
   * unit is not.
   *
   * @param from - The trace being left
   * @param to - The trace being entered
   * @returns False when both label that axis, differently
   */
  private static sharesPlaceAxis(from: Trace, to: Trace): boolean {
    const spoken = (label: string): string => label.replace(/\s+/g, ' ').toLowerCase();
    return from.placeAxisLabel === '' || to.placeAxisLabel === ''
      || spoken(from.placeAxisLabel) === spoken(to.placeAxisLabel);
  }

  /**
   * Moves the layer being entered to the position carried from the layer
   * being left; see {@link carryPosition}.
   *
   * @param from - The trace being left
   * @param to - The trace being entered
   * @param fromXValue - The X to carry, as {@link carriedXValue} chose it
   */
  private static moveToCarried(from: Trace, to: Trace, fromXValue: XValue | null): void {
    let positioned = false;

    // Two sectioned traces (the sub-groups of a box plot): keep the mark and
    // the part of it the reader is on.
    if (
      typeof from.getCurrentSection === 'function'
      && typeof to.moveToXValueAndSection === 'function'
    ) {
      const section = from.getCurrentSection();
      if (section !== null && fromXValue !== null) {
        positioned = to.moveToXValueAndSection(fromXValue, section);
      }
    }

    // Attempt Y-preservation: if both traces support Y values, preserve both X and Y
    if (
      !positioned
      && typeof from.getCurrentYValue === 'function'
      && typeof to.moveToXAndYValue === 'function'
    ) {
      const fromYValue = from.getCurrentYValue();
      if (fromYValue !== null && fromXValue !== null) {
        positioned = to.moveToXAndYValue(fromXValue, fromYValue);
      }
    }

    // Default: preserve X value when changing layers
    if (!positioned) {
      to.moveToXValue(fromXValue);
    }
  }

  /**
   * The X to carry from the layer being left: its own, or the second X it
   * offers (`getAlternateXValue`) when the layer entered holds that exactly
   * and either reads its own position the same two ways or does not hold
   * the first.
   *
   * A horizontal bar's X is its magnitude, which points or a line drawn at
   * the bar ends hold, and its alternate its category, which a line through
   * the levels of a horizontal dot plot or the bar's error bars hold. Either
   * partner is common, and a switch carrying one value to the other shape
   * found no match and put the reader on the first mark. Two horizontal bar
   * layers are matched by category: their magnitudes measure different
   * things, and one can equal another's by chance.
   *
   * @param from - The trace being left
   * @param to - The trace being entered
   * @param xValue - `from`'s x value, read before the move
   * @returns The X to carry
   */
  private static carriedXValue(from: Trace, to: Trace, xValue: XValue | null): XValue | null {
    const alternate = from.getAlternateXValue?.() ?? null;
    if (alternate === null || typeof to.hasXValue !== 'function' || !to.hasXValue(alternate)) {
      return Subplot.asWrittenOn(from, to, xValue);
    }
    const readsTwoWays = (to.getAlternateXValue?.() ?? null) !== null;
    return readsTwoWays || xValue === null || !to.hasXValue(xValue) ? alternate : xValue;
  }

  /**
   * The X to carry where one layer holds a place as text and the other as a
   * number its axis formats: the number as its reading, where the layer
   * entered holds that text, and the text as the number whose reading it is.
   *
   * r-maidr writes a line's time as text ("2026-01-01 03:00:00") and a
   * scatter's as the axis's seconds with a format that writes them the same
   * way. Carried as it was, neither found the other: from the scatter at
   * 03:00 a switch landed on the line at midnight, and from the line at
   * 03:00 on the scatter's first point (#1717). An X the layer entered holds
   * as it is, or one neither layer's format writes, is carried as before.
   *
   * @param from - The trace being left
   * @param to - The trace being entered
   * @param xValue - `from`'s x value, read before the move
   * @returns The X to carry
   */
  private static asWrittenOn(from: Trace, to: Trace, xValue: XValue | null): XValue | null {
    if (xValue === null || typeof to.hasXValue !== 'function' || to.hasXValue(xValue)) {
      return xValue;
    }
    if (typeof xValue === 'number') {
      const reading = from.xReading?.(xValue) ?? null;
      return reading !== null && to.hasXValue(reading) ? reading : xValue;
    }
    return to.xValueReadAs?.(xValue) ?? xValue;
  }

  /**
   * At-a-glance summaries of every layer in this subplot, in layer order.
   *
   * Built for the chart description's layer tabs, which need to name the
   * layers a reader can switch to before they switch to one. Returns an empty
   * array for a single-layer subplot: there is no choice to offer, and the
   * dialog omits the tab strip entirely.
   *
   * The type label is the same {@link AbstractTrace.chartTypeLabel} the
   * description's own "Chart Type" line uses, so a tab and the panel it opens
   * name the chart the same way.
   */
  public getLayerSummaries(): LayerSummary[] {
    const traces = this.traces.flat();
    if (traces.length <= 1) {
      return [];
    }
    return traces.map((trace, index) => ({
      index,
      label: trace.layerLabel,
      isActive: index === this.row,
    }));
  }

  /**
   * Announces the active layer as a layer switch, for a switch that was made
   * in silence and is being spoken later.
   *
   * {@link selectLayer} is the silent move -- the description dialog's layer
   * tabs -- and this is how its caller tells the reader where they ended up,
   * once, on the way out of the dialog. Nothing else differs: it is the same
   * "Layer 2 of 3" announcement, over the same observer chain, that a
   * PageUp/PageDown step makes for itself.
   */
  public announceActiveLayer(): void {
    const trace = this.activeTrace;
    if (!trace) {
      return;
    }
    this.notifyLayerSwitch(trace);
  }

  /**
   * Announces the trace a layer switch landed on, tagged as a switch so the
   * announcement names which layer of how many the reader is now on.
   *
   * A layer with nothing to read is announced by the subplot instead, whose
   * state is the layer of how many with no point in it. The trace's own empty
   * state is the one a step off the edge of the data sends, and every
   * observer took it for that: the boundary chord, "No more data to display"
   * for a switch that had happened, and the highlight of the layer just left
   * still drawn.
   *
   * @param trace - The newly active trace
   */
  private notifyLayerSwitch(trace: Trace): void {
    // Read once: the getter rebuilds the whole announcement on every access.
    const current = trace.state;
    if (!current.empty) {
      const index = this.getRow() + 1;
      const size = this.getSize();
      const state: LayerSwitchTraceState = {
        ...current,
        isLayerSwitch: true,
        index,
        size,
      };
      trace.notifyObserversWithState(state);
    } else {
      this.notifyStateUpdate();
    }
  }

  public get state(): SubplotState {
    const trace = this.activeTrace;
    // A subplot with no layers has no trace state to report. Fall through to
    // the empty variant the state union already defines, so `Context` and the
    // observing services take their existing "nothing to describe" branches
    // instead of walking into a trace that does not exist.
    if (trace === null) {
      return this.outOfBoundsState;
    }

    return {
      empty: false,
      type: 'subplot',
      size: this.traces.length,
      index: this.row + 1,
      trace: trace.state,
      highlight: this.highlight,
    };
  }

  protected get outOfBoundsState(): SubplotState {
    return {
      empty: true,
      type: 'subplot',
    };
  }

  private get highlight(): PanelHighlightState {
    if (this._panelElement === null) {
      return {
        empty: true,
        type: 'trace',
        audio: {
          y: this.row,
          x: this.col,
          rows: this.values.length,
          cols: this.values[this.row]?.length ?? 0,
        },
      };
    }

    return {
      empty: false,
      elements: this._panelElement,
    };
  }

  /**
   * Gets the subplot state with figure position context
   * @param _figureRow - The row position in the figure
   * @param _figureCol - The column position in the figure
   * @returns The subplot state
   */
  public getStateWithFigurePosition(
    _figureRow: number,
    _figureCol: number,
  ): SubplotState {
    return this.state;
  }

  /**
   * Returns the element the subplot's own `selector` names.
   * Used by the layout utility to locate the parent axes group and the panel.
   * @returns The element, or `null` if the subplot has no selector or it
   *   matches nothing.
   */
  public getHighlightElement(): Element | null {
    return this.highlightValue;
  }

  /**
   * Returns every selector the first layer names, whatever their shape.
   * Used by the layout utility to find where the subplot is drawn when
   * `getHighlightElement()` is `null`, to find the panel that holds the
   * subplot's marks, and to keep another subplot's panel from taking it in.
   * @returns The selectors, in the order the layer gives them; none when it
   *   names none.
   */
  public getLayerMarkSelectors(): readonly string[] {
    return this.layerMarkSelectors;
  }

  /**
   * Returns the pre-resolved parent `<g id="axes_*">` element for this subplot.
   * This is set externally via {@link setAxesElement} during layout resolution
   * and does not perform any DOM queries.
   * @returns The axes SVGElement, or `null` if not resolved.
   */
  public get axesElement(): SVGElement | null {
    return this._axesElement;
  }

  /**
   * Sets the pre-resolved axes element for this subplot.
   * Called by {@link Figure.applyLayout} during initialization.
   * @param element - The axes SVGElement to store.
   */
  public setAxesElement(element: SVGElement | null): void {
    this._axesElement = element;
  }

  /**
   * The element the subplot's outline is drawn round in the lobby, resolved
   * by the layout; `null` when none is known.
   */
  public get panelElement(): Element | null {
    return this._panelElement;
  }

  /**
   * Sets the element the subplot's outline is drawn round.
   * Called by {@link Figure.applyLayout} during initialization.
   * @param element - The panel, or its background, or null.
   */
  public setPanelElement(element: Element | null): void {
    this._panelElement = element;
  }

  /**
   * The element a subplot's own selector names, as drawn.
   * @param selector - The subplot's `selector`, when it has one
   * @returns The element, or null
   */
  private static findOwnElement(selector?: string): Element | null {
    return typeof selector === 'string' && selector.trim() !== ''
      ? Svg.queryAll<Element>(selector)[0] ?? null
      : null;
  }

  /**
   * Every selector a layer's `selectors` holds: a string, a list or a grid of
   * them, or the parts of a box or a candlestick.
   *
   * The lobby found a subplot's panel only from a string, so a subplot whose
   * first layer was a box, a candlestick or a heat map's grid had none, and
   * the panel of the one beside it grew over it: on r-maidr's patchwork of a
   * box plot over a bar chart, or its pheatmap with a row tree alone, the
   * outline went round the whole figure.
   *
   * @param value - A layer's `selectors`
   * @returns Its selectors, in order
   */
  private static selectorsIn(value: unknown): string[] {
    if (typeof value === 'string') {
      return value.trim() === '' ? [] : [value];
    }
    if (Array.isArray(value)) {
      return value.flatMap(item => Subplot.selectorsIn(item));
    }
    if (value !== null && typeof value === 'object') {
      return Object.values(value).flatMap(item => Subplot.selectorsIn(item));
    }
    return [];
  }
}

/**
 * Interface representing a trace with navigation and observation capabilities
 */
export interface Trace extends Movable, Observable<TraceState>, Disposable {
  /**
   * Gets the unique identifier for the trace
   * @returns The trace ID
   */
  getId: () => string;

  /**
   * The trace's chart type, exposed without computing the full state.
   */
  readonly traceType: TraceType;

  /**
   * How the layer names itself in the chart description's layer tabs — the
   * producer's `name` when there is one, and the chart-type label otherwise.
   * Exposed here for the same reason {@link Trace.traceType} is: the tab strip
   * names every layer of a subplot, including the ones the reader has not
   * visited, and building each one's full state to read a label would compute
   * an audio, braille, text and highlight snapshot per layer per keypress.
   */
  readonly layerLabel: string;

  /**
   * What the chart calls this layer's chart type, in the active locale: the
   * name the layer gives its own type ({@link MaidrLayer.diagramType} or
   * {@link MaidrLayer.typeLabel}), or the chart-type name (`Bar Chart`). The
   * same name the chart's own name and description dialog read, so a dialog
   * about the layer says what the rest of the chart says rather than the
   * trace type's wire value (`stacked_bar`).
   */
  readonly chartTypeLabel: string;

  /**
   * The label of the axis a layer switch reads this layer's place along --
   * the place {@link Trace.getCurrentXValue} gives -- trimmed: the x axis's,
   * or the y axis's for a layer drawn on its side, whose categories run up
   * the side (a horizontal box plot, error bar or dumbbell); '' when the
   * layer authored none, or is found along both of its axes, as a horizontal
   * bar is. Exposed for the same reason {@link Trace.traceType} is: a layer
   * switch asks it of the layer it leaves and the one it enters, to tell
   * whether a number read on one is a place on the other.
   */
  readonly placeAxisLabel: string;

  /** The authored y-axis label, empty when the layer declares none. */
  readonly authoredYAxis: string;

  /**
   * Which level of the figure this element is, for the same reason
   * {@link Trace.traceType} exists: `state.type` answers it too, but only
   * after building the whole audio/braille/text/highlight snapshot.
   */
  readonly level: 'trace';

  /**
   * Runs the given moves with this trace's observers muted, so a relocation
   * the reader did not ask for does not announce itself. See
   * `AbstractPlot.runSilently`.
   */
  runSilently: (action: () => void) => void;

  /**
   * Gets the current X value from the trace
   * @returns The current X value or null if not available
   */
  getCurrentXValue: () => any;

  /**
   * Moves the trace to the position that matches the given X value
   * @param xValue - The X value to move to
   * @returns True if the position was found and set, false otherwise
   */
  moveToXValue: (xValue: any) => boolean;

  /**
   * A second X the reader's position reads as, which a layer switch may carry
   * instead of {@link Trace.getCurrentXValue}; `Subplot.carriedXValue` says
   * when. Optional; a horizontal bar offers its category here, its magnitude
   * being its X.
   * @returns The other X, or null when the position reads one way
   */
  getAlternateXValue?: () => XValue | null;

  /**
   * Whether a mark sits at exactly this X, as {@link Trace.moveToXValue}
   * finds one before it falls back to the nearest. Optional; asked only to
   * choose between the two X values of {@link Trace.getAlternateXValue}.
   * @param xValue The X a layer switch would carry
   * @returns True when the trace holds `xValue` exactly
   */
  hasXValue?: (xValue: XValue) => boolean;

  /**
   * How the trace's x axis writes an x, through the format its layer
   * declares, or null where it declares none. Optional; asked when a switch
   * carries a number to a layer that holds the place as text.
   * @param xValue An x of this trace's
   * @returns Its reading, or null
   */
  xReading?: (xValue: XValue) => string | null;

  /**
   * The x of the trace's that its axis writes as `reading`, or null.
   * Optional; asked when a switch carries text to a layer that holds the
   * place as a number its axis formats.
   * @param reading The text another layer holds the place as
   * @returns The x, or null
   */
  xValueReadAs?: (reading: string) => XValue | null;

  /**
   * Get the current Y value from the trace.
   * Optional method implemented by traces that support Y value preservation during layer switching.
   * @returns The current Y value or null if not available
   */
  getCurrentYValue?: () => number | null;

  /**
   * Move to a specific X value and find the closest position with the given Y value.
   * Optional method implemented by traces that support preserving both X and Y values during layer switching.
   * @param xValue The X value to move to
   * @param yValue The Y value to find the closest matching position for
   * @returns true if the move was successful, false otherwise
   */
  moveToXAndYValue?: (xValue: any, yValue: number) => boolean;

  /**
   * The section of a sectioned mark the cursor stands on -- a box plot's
   * "25%" or "Maximum". Optional; implemented by traces whose position is a
   * mark and a part of it, so a layer switch between two of them keeps both.
   * @returns The section, or null when there is none
   */
  getCurrentSection?: () => string | null;

  /**
   * Moves to the mark a layer switch carried over, standing on the given
   * section of it. Optional; see {@link Trace.getCurrentSection}.
   * @param xValue The X value to move to
   * @param section The section to stand on
   * @returns true if the move was successful, false otherwise
   */
  moveToXValueAndSection?: (xValue: any, section: string) => boolean;

  /**
   * Notify observers that the trace is out of bounds
   */
  notifyOutOfBounds: () => void;

  /**
   * Resets the trace to initial entry state
   */
  resetToInitialEntry: () => void;

  /**
   * The part of the cursor a trace keeps beside `row`/`col` that should
   * survive a live data update -- a candlestick's segment. `Context`
   * captures it before the update and hands it to {@link restoreCursor}.
   * The key is opaque: it means something only to the same kind of trace
   * that returned it. Optional; pairs with `restoreCursor`.
   * @returns The key, or null when there is none
   */
  cursorKey?: () => string | null;

  /**
   * Re-derives the navigation state a trace keeps beside `row`/`col` from
   * them. `Context` calls it after restoring `row`/`col` onto a trace that a
   * live data update rebuilt; a trace that navigates by `row`/`col` alone
   * does not implement it.
   * @param key - What {@link cursorKey} returned on the trace before the update
   */
  restoreCursor?: (key?: string | null) => void;

  /**
   * Computes the trace state at an arbitrary position without moving the
   * cursor or notifying observers (used by monitor mode).
   * @param row - The row of the position to compute state for
   * @param col - The column of the position to compute state for
   * @returns The trace state at the requested position
   */
  getStateAt: (row: number, col: number) => TraceState;

  /**
   * Notifies all observers with a specific state
   * @param state - The trace state to send to observers
   */
  notifyObserversWithState: (state: TraceState) => void;

  /**
   * Get all highlight SVG elements for this trace
   * Used by HighlightService for high contrast mode
   * @returns Array of all SVG elements, or empty array if none
   */
  getAllHighlightElements: () => SVGElement[];
  getAllOriginalElements: () => SVGElement[];

  /**
   * The elements whose geometry is the trace as the chart drew it, when that
   * differs from the highlight elements.
   *
   * Optional, and empty rather than absent when a trace has nothing extra to
   * offer, so a caller can fall back to the highlight elements in one check.
   * Implemented by traces whose highlight markers stand in for a shape rather
   * than being it -- a line whose per-point circles maidr synthesised from the
   * rendered `<path>`, where the path is the geometry and the circles are only
   * the vertices on it.
   *
   * @returns The drawn elements, or an empty array when there are none
   */
  getGeometryElements?: () => SVGElement[];

  /**
   * What the chart draws around the trace's marks that a renderer of the
   * whole picture needs with them -- a graph's arrows, a sequence diagram's
   * lifelines -- and that is no point of the trace.
   *
   * @returns The elements the layer names in `contextSelectors`
   */
  getContextElements?: () => SVGElement[];

  /** Optional extent that keeps empty categorical lanes in the tactile viewport. */
  getTactileLaneBounds?: () => { axis: 'x' | 'y'; min: number; max: number } | null;

  /**
   * Moves to the nearest point at (x, y) and returns directional guidance
   * toward the nearest data geometry in a single call. Combining the two
   * operations avoids running `findNearestPoint` twice per pointer event.
   *
   * For ViolinKdeTrace, coordinates map to (violin index, y-value within
   * KDE curve); for ViolinBoxTrace, to (section index, violin index) for
   * vertical orientation, or the inverse for horizontal.
   *
   * @param x - Screen-space x position in viewport pixels
   * @param y - Screen-space y position in viewport pixels
   * @returns Guidance state, or null when unavailable for this plot level
   */
  moveToPointAndGetPointerGuidance: (x: number, y: number) => PointerGuidanceState | null;

  /**
   * Gets extrema targets for navigation.
   * Optional method implemented by traces that support extrema navigation.
   * @returns Array of extrema targets
   */
  getExtremaTargets?: () => ExtremaTarget[];

  /**
   * Navigate to a specific extrema target.
   * Optional method implemented by traces that support extrema navigation.
   * @param target - The extrema target to navigate to
   */
  navigateToExtrema?: (target: ExtremaTarget) => void;

  /**
   * What a jump to the left or right extreme is refused with, when the trace
   * has a reason the edge signal would misstate: on a flow whose largest
   * flows go round in a cycle, there is no end to jump to, and the next
   * arrow still moves. Optional, and null where the jump is made as usual.
   * @param direction - Which way the jump goes
   * @returns What to tell the reader, or null
   */
  extremeRefusal?: (direction: 'FORWARD' | 'BACKWARD') => string | null;

  /**
   * Why the trace has no extremum for `[`, `]` and `G` to go to, where that
   * is by design. Optional, and null where it has extrema or lacks them only
   * because of its data.
   * @param extreme - The extreme a bracket key asks for; left out for `G`
   * @returns The reason, as a phrase, or null
   */
  noExtremaReason?: (extreme?: 'min' | 'max') => string | null;

  /**
   * Every object the `o` list offers, or null on a chart walked along axes.
   * @returns The list, or null
   */
  getObjectList?: () => ChartObjectList | null;

  /**
   * Moves to the object the list knows by this key.
   * @param key - The object's key
   * @returns True when the cursor moved
   */
  moveToObject?: (key: string) => boolean;
}
