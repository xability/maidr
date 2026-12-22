import type { Disposable } from '@type/disposable';
import type { ExtremaTarget } from '@type/extrema';
import type { FormatFunction, MaidrLayer } from '@type/grammar';
import type { Movable, MovableDirection } from '@type/movable';
import type { XValue } from '@type/navigation';
import type { ChartObject, ChartObjectList } from '@type/objectList';
import type { Observable, Observer } from '@type/observable';
import type {
  AudioState,
  AutoplayState,
  AxisType,
  BrailleState,
  ChartGuide,
  DescriptionState,
  HighlightState,
  PointerGuidanceState,
  TextState,
  TraceEmptyState,
  TraceState,
} from '@type/state';
import type { Trace } from './plot';
import { Orientation, TraceType } from '@type/grammar';
import { chartTypeLabel, ownTypeGuide, ownTypeLabel } from '@util/chartTypeLabel';
import { markOfPlacedCopy } from '@util/copyPlacement';
import { defaultLabelFormat, FormatUtil } from '@util/format';
import { t } from '@util/i18n';
import {
  extractXValueFromPoints,
  extractXValueFromValues,
  moveToXValueInPoints,
  moveToXValueInValues,
} from '@util/navigation';
import { resolveOrientation } from '@util/orientation';
import { plotTypeLabel } from '@util/plotTypeLabel';
import { Svg } from '@util/svg';

/**
 * What a layer that names no title is called.
 *
 * Left in English deliberately: this is a *sentinel* as much as a word. The
 * description dialog blanks a title equal to it
 * ({@link Description.isDisplayable}), `Figure.isAuthoredTitle` filters it, and
 * `GaugeTrace` and `CandlestickDeltaTrace` compare against it — so translating
 * what the model stores would make an unauthored title display as though the
 * producer had authored one. The announcement is translated where it is
 * spoken, not here.
 */
export const DEFAULT_SUBPLOT_TITLE = 'unavailable';

/**
 * Names an axis, falling back when the layer did not really name it.
 *
 * A producer with no label to give writes one of two spellings of "none", and
 * `??` catches only one: `undefined` takes the fallback, but an empty string
 * is a value and passes straight through. Both spellings mean the same thing
 * here, and a blank name announces worse than a generic one — "X is Apples"
 * at least says which axis is being read, where " is Apples" is a sentence
 * with its noun missing. Whitespace counts as blank for the same reason.
 *
 * Exported because `LineTrace` resolves its own z label against a
 * trace-specific fallback rather than reading `this.z`.
 *
 * @param label - The label the layer carried, if any
 * @param fallback - The generic name to use when it carried none
 * @returns The label to announce
 */
export function named(label: string | undefined, fallback: string): string {
  return label?.trim() ? label : fallback;
}

/**
 * A plain-language introduction to a chart type: what it is, what it is for,
 * and what it looks like.
 *
 * A free function for the same reason {@link chartTypeLabel} is one: the type
 * is all it needs. The keys are built from the {@link TraceType} value,
 * so a type added without a guide fails the type check here rather than
 * rendering an empty section.
 *
 * @param type - The layer's trace type
 * @returns The guide's three parts in the active locale
 */
export function chartGuide(type: TraceType): ChartGuide {
  return {
    definition: t(`guide.${type}.definition`),
    purpose: t(`guide.${type}.purpose`),
    appearance: t(`guide.${type}.appearance`),
  };
}

/**
 * How far down the page a highlight cell is drawn: the middle of its first
 * mark's box, in screen pixels.
 *
 * @param cell - A highlight cell: one mark, or the marks of one point
 * @returns The middle's y, or undefined for a cell with no mark, or a mark
 *   with no box -- not laid out yet, or drawn as nothing
 */
function verticalCentre(cell: SVGElement[] | SVGElement | null | undefined): number | undefined {
  const mark = Array.isArray(cell) ? cell[0] : cell;
  if (!mark) {
    return undefined;
  }
  const box = mark.getBoundingClientRect();
  // The box of an element that is not laid out: one detached from the page,
  // one under `display: none`, or any element in jsdom. A mark drawn at the
  // very top with no size gives it too, and is read as nothing, which costs
  // only the measurement of that one row.
  if (box.top === 0 && box.width === 0 && box.height === 0) {
    return undefined;
  }
  return box.top + box.height / 2;
}

/**
 * How many rows a description's data table carries.
 *
 * The dialog paints a hundred at a time, and every row past that is re-rounded
 * by `DescriptionService` on each press of `d` and then held in the Redux
 * store. The traces this bites are the ones written for volume -- a Manhattan
 * plot of a few hundred thousand points, a contour field sampled two thousand
 * times per curve -- where an uncapped table is a full pass over the layer for
 * a table nobody reads to the end.
 *
 * Shared so the traces that cap cannot come to disagree about where the line
 * is. A trace that caps must say so, as a `Table rows` stat: the dialog prints
 * the row count it is given, and a count claiming the whole layer over a table
 * holding a fraction of it is worse than no table.
 */
export const MAX_DESCRIPTION_TABLE_ROWS = 1000;

export interface Dimension {
  rows: number;
  cols: number;
}

/**
 * Display metadata for the rotor's two compare modes. `label` is the rotor
 * unit name announced when cycling modes; `noun` is the phrase used in
 * "No {noun} found ..." boundary messages.
 */
export interface CompareModeInfo {
  lower: { label: string; noun: string };
  higher: { label: string; noun: string };
}

/**
 * Display metadata for a trace-specific rotor "filter" unit — a navigation
 * mode that walks only the points matching some predicate (e.g. only bullish
 * candlesticks). Unlike the two built-in compare units (lower/higher value),
 * a trace can expose any number of filter units.
 *
 * - `key`: stable identifier the trace uses to recognise the unit when the
 *   rotor asks it to move (see {@link AbstractTrace.moveToRotorFilter}).
 * - `label`: the rotor unit name announced when cycling with Alt+Shift+Up/Down.
 * - `noun`: the phrase used in "No {noun} found ..." boundary messages.
 * - `vertical`: given by a unit that also answers Up and Down, as what to say
 *   when there is nothing further that way. Without it the rotor announces the
 *   two keys as unavailable and never sends them to the trace.
 */
export interface RotorFilterUnit {
  key: string;
  label: string;
  noun: string;
  vertical?: { up: string; down: string };
}

export interface NearestPoint {
  element: SVGElement;
  row: number;
  col: number;
  centerX: number;
  centerY: number;
}

export abstract class AbstractPlot<State> implements Movable, Observable<State>, Disposable {
  protected readonly observers: Observer<State>[];
  protected isWarning: boolean;

  /**
   * True while {@link AbstractTrace.getStateAt} computes state at a
   * temporarily moved cursor. Enforces (structurally, not just by
   * documentation) that state getters never notify observers.
   */
  protected isComputingStateAt: boolean;

  /**
   * True while a move is being made for something other than the reader.
   * See {@link runSilently}.
   */
  private isSilent: boolean;

  protected constructor() {
    this.observers = new Array<Observer<State>>();
    this.isWarning = false;
    this.isComputingStateAt = false;
    this.isSilent = false;
  }

  /**
   * Runs `action` with this element's observers muted.
   *
   * A cursor move normally *is* the announcement -- `moveToIndex` notifies, and
   * everything downstream of it speaks, brailles and highlights. That is wrong
   * for a move the reader did not make and is not waiting to hear: the
   * description dialog's layer tabs relocate the reader in the chart while the
   * modal is open, and the trace's announcement would land in the same live
   * region the dialog is using, so one of the two is dropped. The caller
   * announces afterwards, once, when the reader is back on the chart.
   *
   * Nesting is safe and the flag is restored on every path, including a throw,
   * because a flag left raised would silence the chart for good.
   *
   * @param action - The moves to make in silence
   */
  public runSilently(action: () => void): void {
    const wasSilent = this.isSilent;
    this.isSilent = true;
    try {
      action();
    } finally {
      this.isSilent = wasSilent;
    }
  }
  protected abstract get dimension(): Dimension;

  public dispose(): void {
    this.observers.length = 0;
  }

  public notifyRotorBounds(): void {
    this.isWarning = true;
    try {
      this.notifyStateUpdate();
    } finally {
      // Restore on every path, as `getStateAt` does: `CommandExecutor` swallows
      // a throw from an observer, and a flag left raised turns every later
      // `state` read into the warning variant.
      this.isWarning = false;
    }
  }

  public get isInitialEntry(): boolean {
    return this.movable.isInitialEntry;
  }

  public set isInitialEntry(value: boolean) {
    this.movable.isInitialEntry = value;
  }

  public get row(): number {
    return this.movable.row;
  }

  public get col(): number {
    return this.movable.col;
  }

  public set row(value: number) {
    this.movable.row = value;
  }

  public set col(value: number) {
    this.movable.col = value;
  }

  /**
   * Gets safe row and column indices to prevent accessing undefined values
   * @returns Object with safe row and column indices
   */
  protected getSafeIndices(): { row: number; col: number } {
    // One read, not two: `dimension` is a getter, and several traces compute
    // it with a scan over every row. Nothing between the two comparisons can
    // change the answer.
    const { rows, cols } = this.dimension;
    const safeRow = this.row >= 0 && this.row < rows ? this.row : 0;
    const safeCol = this.col >= 0 && this.col < cols ? this.col : 0;
    return { row: safeRow, col: safeCol };
  }

  /**
   * Registers an observer to receive state updates.
   * @param observer - The observer to add
   */
  public addObserver(observer: Observer<State>): void {
    this.observers.push(observer);
  }

  /**
   * Removes an observer from receiving state updates.
   * @param observer - The observer to remove
   */
  public removeObserver(observer: Observer<State>): void {
    const index = this.observers.indexOf(observer);
    if (index !== -1) {
      this.observers.splice(index, 1);
    }
  }

  /**
   * Notifies all registered observers with the current state.
   */
  public notifyStateUpdate(): void {
    if (this.isComputingStateAt) {
      throw new Error(
        'notifyStateUpdate() fired during getStateAt(): state getters must stay side-effect free',
      );
    }
    if (this.isSilent) {
      return;
    }
    const currentState = this.state;
    this.observers.forEach(observer => observer.update(currentState));
  }

  /**
   * Notifies observers that an out-of-bounds condition occurred.
   */
  public notifyOutOfBounds(): void {
    if (this.isSilent) {
      return;
    }
    const outOfBoundsState = this.outOfBoundsState;
    this.observers.forEach(observer => observer.update(outOfBoundsState));
  }

  public moveOnce(direction: MovableDirection): boolean {
    const isMoved = this.movable.moveOnce(direction);
    if (isMoved) {
      this.notifyStateUpdate();
    } else {
      this.notifyOutOfBounds();
    }
    return isMoved;
  }

  public moveToExtreme(direction: MovableDirection): boolean {
    const isMoved = this.movable.moveToExtreme(direction);
    if (isMoved) {
      this.notifyStateUpdate();
    } else {
      this.notifyOutOfBounds();
    }
    return isMoved;
  }

  public moveToIndex(row: number, col: number): boolean {
    const isMoved = this.movable.moveToIndex(row, col);
    if (isMoved) {
      this.notifyStateUpdate();
    } else {
      this.notifyOutOfBounds();
    }
    return isMoved;
  }

  public isMovable(target: [number, number] | MovableDirection): boolean {
    return this.movable.isMovable(target);
  }

  public abstract get state(): State;

  protected abstract get outOfBoundsState(): State;

  protected abstract get movable(): Movable;

  public notifyObserversWithState(state: State): void {
    for (const observer of this.observers) {
      observer.update(state);
    }
  }

  /**
   * The rotor's LOWER and HIGHER VALUE search. The base is a no-op that
   * reports the boundary: a trace that can compare overrides it, and
   * {@link supportsCompareMode} offers the two modes exactly where it does.
   */
  public moveToNextCompareValue(
    _direction: 'left' | 'right' | 'up' | 'down',
    _type: 'lower' | 'higher',
  ): boolean {
    // no-op
    this.notifyRotorBounds();
    return false;
  }

  /**
   *
   * @param a Utility function to compare point values for rotor functionality
   * @param b
   * @param type
   * @returns boolean value
   */
  public compare(a: number, b: number, type: 'lower' | 'higher'): boolean {
    if (type === 'lower') {
      return a < b;
    }
    if (type === 'higher') {
      return a > b;
    }
    return false;
  }

  /**
   * Rotor compare search along one row of numeric values.
   *
   * Steps from the current column in the given direction and moves to the
   * first value that satisfies the comparison; reports the rotor boundary
   * when nothing further qualifies. For the traces whose values are a plain
   * numeric grid indexed [row][col]; a trace with a richer layout (the bar's
   * orientation-normalised rows, the candlestick's segments) keeps its own.
   *
   * @param rowValues - The values of the row being searched
   * @param direction - Which way to search
   * @param type - Whether a lower or a higher value is sought
   * @returns True when a matching value was found and moved to
   */
  protected compareSearchAlongRow(
    rowValues: readonly number[],
    direction: 'left' | 'right',
    type: 'lower' | 'higher',
  ): boolean {
    // Establish the entry position on the first move so the compare jump
    // highlights and a subsequent ordinary keypress isn't swallowed by the
    // initial-entry branch of moveOnce.
    if (this.isInitialEntry) {
      this.isInitialEntry = false;
    }

    const current = this.col;
    const step = direction === 'right' ? 1 : -1;
    for (let i = current + step; i >= 0 && i < rowValues.length; i += step) {
      if (this.compare(rowValues[i], rowValues[current], type)) {
        this.col = i;
        this.notifyStateUpdate();
        return true;
      }
    }
    this.notifyRotorBounds();
    return false;
  }

  /**
   * Override left, right, upward and downward navigation functionality in rotor
   */
  /**
   * Moves up in rotor mode, optionally filtering by lower or higher values.
   * @param _mode - Optional mode for filtering (lower or higher)
   * @throws Error always - subclasses must override this method
   */
  public moveUpRotor(_mode?: 'lower' | 'higher'): boolean {
    throw new Error('Move up function is not defined for this trace');
  }

  /**
   * Moves down in rotor mode, optionally filtering by lower or higher values.
   * @param _mode - Optional mode for filtering (lower or higher)
   * @throws Error always - subclasses must override this method
   */
  public moveDownRotor(_mode?: 'lower' | 'higher'): boolean {
    throw new Error('Move down function is not defined for this trace');
  }

  /**
   * Moves left in rotor mode, optionally filtering by lower or higher values.
   * @param _mode - Optional mode for filtering (lower or higher)
   * @throws Error always - subclasses must override this method
   */
  public moveLeftRotor(_mode?: 'lower' | 'higher'): boolean {
    throw new Error('Move left function is not defined for this trace');
  }

  /**
   * Moves right in rotor mode, optionally filtering by lower or higher values.
   * @param _mode - Optional mode for filtering (lower or higher)
   * @throws Error always - subclasses must override this method
   */
  public moveRightRotor(_mode?: 'lower' | 'higher'): boolean {
    throw new Error('Move right function is not defined for this trace');
  }

  /**
   * Whether the rotor offers its lower and higher value modes on this trace.
   *
   * Exactly when the trace overrides {@link moveToNextCompareValue}. The base
   * search is a no-op that reports a boundary, so offering the modes without
   * one told a reader "No lower value found" with a lower value beside them,
   * or said nothing at all; tying the offer to the search keeps the two from
   * drifting apart again. A subclass can still override this to withhold the
   * modes (scatter, whose arrows walk points rather than values), and a trace
   * that compares only through the rotor's arrow methods must override it to
   * offer them.
   */
  public supportsCompareMode(): boolean {
    return this.moveToNextCompareValue !== AbstractTrace.prototype.moveToNextCompareValue;
  }

  /**
   * Returns the display name for the default data navigation mode.
   * Override to provide a trace-specific name (e.g., "ROW AND COLUMN NAVIGATION" for scatter).
   */
  public dataModeName(): string {
    return t('rotor.dataMode');
  }

  /**
   * Returns the rotor's compare-mode labels and boundary-message nouns.
   * Override to rename the two compare units for a trace-specific semantic
   * (e.g., the candlestick delta layer uses "above line" / "below line").
   */
  public compareModeInfo(): CompareModeInfo {
    return {
      lower: { label: t('rotor.lowerValueMode'), noun: t('model.rotorNounLowerValue') },
      higher: { label: t('rotor.higherValueMode'), noun: t('model.rotorNounHigherValue') },
    };
  }

  /**
   * Moves the active point to the (x, y) pointer location and returns
   * directional guidance toward the nearest data geometry.
   *
   * Combines navigation and guidance into a single call so traces compute
   * `findNearestPoint` only once per pointer event. Default returns null
   * for non-trace contexts.
   *
   * @param _x - Screen-space x position of the pointer/finger
   * @param _y - Screen-space y position of the pointer/finger
   * @returns Guidance state, or null when unavailable
   */
  public moveToPointAndGetPointerGuidance(
    _x: number,
    _y: number,
  ): PointerGuidanceState | null {
    return null;
  }
}

export abstract class AbstractTrace extends AbstractPlot<TraceState> implements Trace {
  protected readonly id: string;
  protected readonly type: TraceType;
  protected readonly title: string;
  /** What this layer is, when the producer named it. See `MaidrLayer.name`. */
  protected readonly name: string | undefined;

  protected readonly layer: MaidrLayer;

  protected constructor(layer: MaidrLayer) {
    super();
    this.layer = layer;
    this.id = layer.id;
    this.type = layer.type;
    this.title = layer.title ?? DEFAULT_SUBPLOT_TITLE;
    // Undefined rather than defaulted: the announcement falls back to naming
    // the trace type, which is the better answer for a figure whose layers
    // differ in kind, and a default here would replace it with a placeholder.
    this.name = layer.name?.trim() || undefined;
    // Resolved here rather than when asked for, while the selectors are still
    // matched inside this chart rather than against the whole page.
    this.contextElements = [...new Set([layer.contextSelectors ?? []].flat().flatMap(selector => Svg.selectAllElements<SVGElement>(selector, false)))];
  }

  /** The elements the layer names in `contextSelectors`. */
  private contextElements: SVGElement[];

  /**
   * What the chart draws around the marks and a tactile picture of it needs.
   *
   * @returns The elements, none of which is a point of the trace
   */
  public getContextElements(): SVGElement[] {
    return this.contextElements;
  }

  /**
   * What {@link firstCategoryOnTop} last read from the drawing, or `null`
   * before it has read anything.
   */
  private measuredTopFirst: boolean | null = null;

  /**
   * Whether this trace's grid lists its categories as columns while the
   * chart draws them one above another: a horizontal bar, dot, lollipop,
   * funnel, dumbbell or forest chart. Its arrow keys are then turned to follow
   * the drawing ({@link keyDirection}), as a horizontal box plot's already
   * were: Up and Down move between the categories, and Left and Right along
   * one, between the series, ends or sections drawn across it.
   *
   * @returns False here; true on the traces of that shape drawn on their side
   */
  protected get categoriesRunDown(): boolean {
    return false;
  }

  /**
   * Moves the way the key points on the drawing. See {@link categoriesRunDown}.
   *
   * @param direction - The key's direction
   * @returns Whether the cursor moved
   */
  public override moveOnce(direction: MovableDirection): boolean {
    return super.moveOnce(this.keyDirection(direction));
  }

  /**
   * Control and an arrow, by the same rule as {@link moveOnce}: on a chart
   * drawn on its side, Control + Up and Down go to the top and the bottom
   * category, and Control + Left and Right to the first and the last series.
   *
   * @param direction - The key's direction
   * @returns Whether the cursor moved
   */
  public override moveToExtreme(direction: MovableDirection): boolean {
    return super.moveToExtreme(this.keyDirection(direction));
  }

  /**
   * Movability by the same rule, so check-then-move (autoplay's idiom) agrees
   * with the move it checks.
   *
   * @param target - A direction, or a cell
   * @returns Whether the move is possible
   */
  public override isMovable(target: [number, number] | MovableDirection): boolean {
    return super.isMovable(Array.isArray(target) ? target : this.keyDirection(target));
  }

  /**
   * The rotor's lower and higher value search, Up: on a chart drawn on its
   * side, along the categories toward the one drawn above, as Up moves.
   * Elsewhere the rotor reads Up as Right.
   *
   * @param mode - Whether a lower or a higher value is sought
   * @returns Whether the cursor moved
   */
  public override moveUpRotor(mode?: 'lower' | 'higher'): boolean {
    if (!this.categoriesRunDown || mode === undefined) {
      return super.moveUpRotor(mode);
    }
    return this.moveToNextCompareValue(this.firstCategoryOnTop() ? 'left' : 'right', mode);
  }

  /**
   * The rotor's search, Down: toward the category drawn below. See
   * {@link moveUpRotor}.
   *
   * @param mode - Whether a lower or a higher value is sought
   * @returns Whether the cursor moved
   */
  public override moveDownRotor(mode?: 'lower' | 'higher'): boolean {
    if (!this.categoriesRunDown || mode === undefined) {
      return super.moveDownRotor(mode);
    }
    return this.moveToNextCompareValue(this.firstCategoryOnTop() ? 'right' : 'left', mode);
  }

  /**
   * The rotor, Left: on a chart drawn on its side, the plain move along the
   * category, as a horizontal box plot's rotor moves along its box. The
   * search runs along the categories, which Up and Down walk there.
   *
   * @param mode - Whether a lower or a higher value is sought
   * @returns Whether the cursor moved. False at the end of the category -- on
   *   a chart of one series, always -- so the rotor says there is nothing
   *   further that way; it reported true, and the rotor said nothing.
   */
  public override moveLeftRotor(mode?: 'lower' | 'higher'): boolean {
    if (!this.categoriesRunDown) {
      return super.moveLeftRotor(mode);
    }
    return this.moveOnce('BACKWARD');
  }

  /**
   * The rotor, Right. See {@link moveLeftRotor}.
   *
   * @param mode - Whether a lower or a higher value is sought
   * @returns Whether the cursor moved, false at the end of the category
   */
  public override moveRightRotor(mode?: 'lower' | 'higher'): boolean {
    if (!this.categoriesRunDown) {
      return super.moveRightRotor(mode);
    }
    return this.moveOnce('FORWARD');
  }

  /**
   * The direction to move the grid for a key, which is the key's own except
   * on a trace whose categories run down the page. There the grid's columns
   * are drawn one above another and its rows across them, so Up and Down step
   * the columns, toward the category drawn above or below, and Right and
   * Left step the rows. On a horizontal bar chart Right and Left moved down
   * and up the page between the bars, and Up and Down said there was no more
   * data: the other way round from a horizontal box plot or violin.
   *
   * @param direction - The key's direction
   * @returns The direction to move the grid in
   */
  protected keyDirection(direction: MovableDirection): MovableDirection {
    if (!this.categoriesRunDown) {
      return direction;
    }
    // `MovableDirection` is these four and no more, so the switch is
    // exhaustive: a fifth member would leave a path returning nothing, which
    // the declared return type fails the build on.
    switch (direction) {
      case 'UPWARD':
        return this.firstCategoryOnTop() ? 'BACKWARD' : 'FORWARD';
      case 'DOWNWARD':
        return this.firstCategoryOnTop() ? 'FORWARD' : 'BACKWARD';
      case 'FORWARD':
        return 'UPWARD';
      case 'BACKWARD':
        return 'DOWNWARD';
    }
  }

  /**
   * Whether the first category is drawn above the last.
   *
   * Producers list a horizontal chart's categories both ways: matplotlib,
   * ggplot2, base R and Plotly draw the first at the bottom, and Highcharts,
   * ApexCharts, Vega-Lite, seaborn and most hand-drawn charts at the top. So
   * it is measured, as a Gantt chart measures its lanes, from the marks the
   * highlight holds: in the first row that has two, the first category's mark
   * is above the last one's, or below it. Measured on every vertical key,
   * an autoplay step included, rather than once. That is two boxes a key,
   * however many categories the chart has: the two marks are found from the
   * ends of the row, and the read forces at most the layout the highlight's
   * move would cause before the next paint. An answer kept from the first key
   * was kept from a chart not yet laid out, or one since re-rendered the
   * other way round, and a cache would have to be cleared on every redraw and
   * resize to avoid that.
   *
   * Where nothing can be measured now, the last measurement holds, so a
   * chart hidden for a moment does not turn the keys round under the reader.
   * Where nothing has ever been measured -- a chart drawn to a canvas, one
   * with no highlight, one not laid out yet, or one category -- the layer's
   * {@link MaidrLayer.firstCategory} says where the first is drawn. Without
   * it, the first is taken to be at the bottom, as row 0 of a grid is, and Up
   * moves to the next.
   *
   * @returns True when the first category is drawn at the top
   */
  protected firstCategoryOnTop(): boolean {
    for (const row of this.highlightValues ?? []) {
      let start = 0;
      let end = row.length - 1;
      while (start < end && !row[start]) {
        start++;
      }
      while (end > start && !row[end]) {
        end--;
      }
      if (start >= end) {
        continue;
      }
      const first = verticalCentre(row[start]);
      const last = verticalCentre(row[end]);
      if (first === undefined || last === undefined || first === last) {
        continue;
      }
      this.measuredTopFirst = first < last;
      return this.measuredTopFirst;
    }
    return this.measuredTopFirst ?? (this.layer.firstCategory === 'top');
  }

  /**
   * The x axis's name, falling back to a generic one the layer authored none.
   *
   * A getter rather than a field set in the constructor: the fallback is a
   * translated word, and a trace outlives a language change — a name resolved
   * once at construction would keep the language the chart was built in.
   */
  protected get xAxis(): string {
    return named(this.layer.axes?.x?.label, t('model.defaultXAxis'));
  }

  /** The y axis's name, or a generic one. See {@link xAxis}. */
  protected get yAxis(): string {
    return named(this.layer.axes?.y?.label, t('model.defaultYAxis'));
  }

  /**
   * The x axis label the layer authored, or empty when it authored none or a
   * blank one -- only what the layer authored, as the figure's own labels
   * are. The label commands read it from the state, and the generic 'X' the
   * point text falls back to is not a label: "Y label is Y" on a chart with no
   * y axis sounded like one, where "not available" is the truth.
   */
  private get authoredXAxis(): string {
    return this.layer.axes?.x?.label?.trim() ? this.xAxis : '';
  }

  /** The y axis label the layer authored, or empty. See {@link authoredXAxis}. */
  public get authoredYAxis(): string {
    return this.layer.axes?.y?.label?.trim() ? this.yAxis : '';
  }

  /** The z axis's name, or a generic one. See {@link xAxis}. */
  protected get z(): string {
    return named(this.layer.axes?.z?.label, t('model.defaultZAxis'));
  }

  /**
   * The format the layer's author declared for an axis, or null when they
   * declared none.
   *
   * For a number the description states rather than tabulates. The table
   * reads each column through the axis's declared format, and so does every
   * announcement, but a stat printed the raw number: a margin drawn as a
   * percentage was "Min value: 0.12" over a table and a cursor saying 12%.
   * Null rather than the default format when nothing was declared, so a chart
   * nobody formatted reads as it did, which is the rule the table follows.
   *
   * Taken from {@link FormatUtil.axisFormat}, as the announcements and the
   * table take theirs, so a histogram's bin edges read with the same decimals
   * in all three.
   *
   * @param axis - The axis whose format to read
   * @returns The format, or null when the layer declared none
   */
  protected authoredFormat(axis: AxisType): FormatFunction | null {
    const format = FormatUtil.axisFormat(this.layer, axis);
    return format === undefined
      ? null
      : FormatUtil.wrapFormat(FormatUtil.resolveFormat(format));
  }

  /**
   * Cleans up trace resources including values and highlighted SVG elements.
   *
   * Only removes elements MAIDR created (hidden clones, synthetic markers);
   * traces that highlight the chart's original live elements in place (e.g.
   * heatmap cells, line dots) merely drop their references so the visible
   * chart geometry survives focusout and live-data rebuilds.
   */
  public override dispose(): void {
    if (this.highlightValues) {
      this.highlightValues.forEach(row =>
        row.forEach((el) => {
          const elements = Array.isArray(el) ? el : el ? [el] : [];
          elements.forEach((element) => {
            if (Svg.isOwned(element)) {
              element.remove();
            }
          });
        }),
      );
      this.highlightValues.length = 0;
    }

    super.dispose();
  }

  /**
   * Whether the cursor has no point to report.
   *
   * Read from {@link dimension} rather than from any one trace's data,
   * because that is the one shape every trace already answers in. It is also
   * evaluated *at the cursor* — `LineTrace` returns the current series'
   * length as `cols` — so this covers a ragged layer, where one series has
   * points and another has none, and not only a layer that is empty
   * throughout.
   *
   * @returns True when there is nothing at `(row, col)` to describe
   */
  protected get isEmptyAtCursor(): boolean {
    const { rows, cols } = this.dimension;
    return rows <= 0 || cols <= 0;
  }

  /**
   * Gets the current state of the trace including audio, braille, text, and highlight information.
   * @returns The current TraceState
   */
  public get state(): TraceState {
    if (this.isWarning) {
      // Read once, as `getSafeIndices` does: `dimension` scans every row on
      // several trace types.
      const { rows, cols } = this.dimension;
      return {
        empty: true,
        type: 'trace',
        traceType: this.type,
        audio: { y: this.row, x: this.col, rows, cols },
        warning: true,
      };
    }
    // Answer "nothing here" rather than describing a point that does not
    // exist. Every populated branch below reaches `points[row][col]` through
    // one accessor or another -- `LineTrace.text` reads `point.z`,
    // `BarTrace`'s reads `point.x` -- and none of them guards the point
    // itself, so an empty series threw a TypeError. That throw leaves trace
    // construction, propagates out of `new Figure(...)`, and takes the whole
    // render with it, so one malformed layer silences a figure that is
    // otherwise fine (#905).
    //
    // Guarded here rather than in each accessor because this is the single
    // funnel they are all reached through, and because a producer can always
    // emit an empty series -- the core cannot assume otherwise.
    //
    // The layer still says what it is, so a switch onto it can name it, and
    // what it labels, so the label keys can read its title and axes.
    if (this.isEmptyAtCursor) {
      return {
        ...this.outOfBoundsState,
        plotType: this.spokenPlotType(plotTypeLabel(this.type)),
        name: this.name,
        title: this.title,
        xAxis: this.authoredXAxis,
        yAxis: this.authoredYAxis,
      };
    }
    return {
      empty: false,
      type: 'trace',
      layerId: this.id,
      traceType: this.type,
      // Default to the trace type for plot types that do not name themselves.
      plotType: this.spokenPlotType(plotTypeLabel(this.type)),
      title: this.title,
      name: this.name,
      xAxis: this.authoredXAxis,
      yAxis: this.authoredYAxis,
      z: this.z,
      hasMultiPoints: this.hasMultiPoints,
      audio: this.audio,
      braille: this.braille,
      text: this.text,
      autoplay: this.autoplay,
      highlight: this.highlight,
      // The effective orientation, not the declared one: a trace type that has
      // an orientation is navigated as vertical when the JSON omits it, and
      // the announcement has to say so rather than stay silent.
      orientation: resolveOrientation(this.type, this.layer.orientation),
      // Only where it holds, so the position announcement can name a category
      // drawn as a row as a row.
      ...(this.categoriesRunDown ? { categoriesRunDown: true as const } : {}),
    };
  }

  /**
   * The state pushed to observers when navigation leaves the data.
   *
   * Declared as `TraceEmptyState` rather than the whole `TraceState` union
   * because that is what every implementation actually returns — the accessor
   * exists so {@link AbstractPlot.notifyOutOfBounds} has an empty state to
   * push. Narrowing it here is what lets the braille and highlight callers
   * hand the value straight on: those states accept the empty trace shape but
   * not a populated one, so a wider declaration would force each of them to
   * cast, and a cast is exactly what stops the compiler from noticing if an
   * override ever starts returning a populated state.
   * @returns The empty trace state, positioned for out-of-bounds audio panning.
   */
  protected get outOfBoundsState(): TraceEmptyState {
    // Read once, as `getSafeIndices` does: `dimension` scans every row on
    // several trace types.
    const { rows, cols } = this.dimension;
    return {
      empty: true,
      type: 'trace',
      traceType: this.type,
      audio: { y: this.row, x: this.col, rows, cols },
    };
  }

  protected get highlight(): HighlightState {
    if (this.highlightValues === null || this.isInitialEntry) {
      return this.outOfBoundsState;
    }

    // A grid position the chart drew no element at reports the same nothing
    // an out-of-bounds cursor does, rather than an undefined element the
    // highlight service would then try to outline.
    const elements = this.highlightValues[this.row]?.[this.col];
    if (!elements) {
      return this.outOfBoundsState;
    }

    return { empty: false, elements };
  }

  /**
   * Get all highlight SVG elements for this trace
   * Used by HighlightService for high contrast mode
   * @returns Array of all SVG elements, or empty array if none
   */
  public getAllHighlightElements(): SVGElement[] {
    if (this.highlightValues === null) {
      return [];
    }

    const elements: SVGElement[] = [];
    for (const row of this.highlightValues) {
      for (const cell of row) {
        if (Array.isArray(cell)) {
          elements.push(...cell);
        } else if (cell) {
          elements.push(cell);
        }
      }
    }
    return elements;
  }

  /**
   * The chart's own element a marker this trace drew stands for, where the
   * trace marks a point with a dot of its own rather than with a copy of the
   * mark. None by default.
   *
   * @param _marker - A marker in this trace's highlight values
   * @returns The element the marker stands for, or null
   */
  protected originalMarkedBy(_marker: SVGElement): SVGElement | null {
    return null;
  }

  /**
   * Get all original (visible) SVG elements for this trace.
   * These are the actual rendered elements, not the hidden clones used for highlighting.
   * Used by HighlightService for high contrast mode color changes.
   * @returns Array of all original SVG elements, or empty array if none
   */
  public getAllOriginalElements(): SVGElement[] {
    if (this.highlightValues === null) {
      return [];
    }

    const elements: SVGElement[] = [];
    for (const row of this.highlightValues) {
      for (const cell of row) {
        const cellElements = Array.isArray(cell) ? cell : cell ? [cell] : [];
        for (const element of cellElements) {
          // Live chart geometry held for in-place highlighting -- a heatmap
          // cell, a box part, a bar addressed by its own selector -- IS the
          // original. Its previous sibling is the neighbouring mark, and
          // reading that shifts the whole list by one: the last mark goes
          // missing and whatever precedes the first is styled as data.
          // Ownership is the signal `dispose()` already uses to tell a
          // MAIDR-made clone from the chart's own element.
          if (!Svg.isOwned(element)) {
            elements.push(element);
            continue;
          }

          // A dot MAIDR drew to mark a point on a mark is no copy of it, so
          // the sibling pairing below finds nothing for it; the trace that
          // drew it knows the mark it stands for.
          const marked = this.originalMarkedBy(element);
          if (marked !== null) {
            elements.push(marked);
            continue;
          }

          // A clone its chart's adapter placed away from its mark, after the
          // chart's own groups, is paired through the record kept when it was
          // placed: its previous sibling is whatever was placed before it.
          const placed = markOfPlacedCopy(element);
          if (placed !== null) {
            elements.push(placed as SVGElement);
            continue;
          }

          // The original element is the previous sibling of the hidden clone
          const original = element.previousElementSibling as SVGElement | null;

          // Verify this is actually the paired original element:
          // - Must exist
          // - Must be the same element type (e.g., both are <path>)
          // - Must NOT be hidden (the clone is hidden, original is visible)
          if (
            original
            && original.tagName === element.tagName
            && original.getAttribute('visibility') !== 'hidden'
          ) {
            elements.push(original);
          }
        }
      }
    }
    return elements;
  }

  protected getAudioGroupIndex(): { groupIndex?: number } {
    // Default implementation checks if there are multiple groups/lines
    // Uses this.values.length > 1 as the condition and this.row as the groupIndex
    // Subclasses can override this method if they need different logic
    if (this.values && this.values.length > 1) {
      return { groupIndex: this.row };
    }
    return {};
  }

  protected get autoplay(): AutoplayState {
    // One read for all four limits. `dimension` is a getter -- GanttTrace,
    // HexbinTrace, RidgelineTrace and BoxenTrace each reduce over every row to
    // compute it, and ScatterTrace re-runs its mode branching -- and this runs
    // inside every state computation, so asking four times was three full row
    // scans per keypress for an answer that cannot change between them.
    const { rows, cols } = this.dimension;
    return {
      UPWARD: rows,
      DOWNWARD: rows,
      FORWARD: cols,
      BACKWARD: cols,
    };
  }

  /**
   * Computes the trace state at an arbitrary position without moving the
   * user's cursor or notifying observers. Used by monitor mode to sonify
   * and announce a newly appended point while the user stays put.
   *
   * The state getters read `this.row`/`this.col` internally, so the cursor
   * is moved temporarily and always restored in a finally block — this
   * method is the single owner of that pattern.
   *
   * Re-entrancy hazard: this is only safe because the entire call chain is
   * synchronous (no await points), so timers (e.g. autoplay ticks) cannot
   * interleave before the finally-restore, and state getters never notify
   * observers. If a getter ever becomes async or triggers notifications,
   * callers could observe the temporary cursor.
   *
   * @param row - The row of the position to compute state for
   * @param col - The column of the position to compute state for
   * @returns The trace state at the requested position
   */
  public getStateAt(row: number, col: number): TraceState {
    const previous = {
      row: this.row,
      col: this.col,
      isInitialEntry: this.isInitialEntry,
    };
    this.isComputingStateAt = true;
    try {
      this.isInitialEntry = false;
      this.row = row;
      this.col = col;
      return this.state;
    } finally {
      this.isComputingStateAt = false;
      this.row = previous.row;
      this.col = previous.col;
      this.isInitialEntry = previous.isInitialEntry;
    }
  }

  public resetToInitialEntry(): void {
    this.isInitialEntry = true;
    this.row = 0;
    this.col = 0;
  }

  protected get hasMultiPoints(): boolean {
    return false;
  }

  protected abstract get audio(): AudioState;

  protected abstract get braille(): BrailleState;

  protected abstract get text(): TextState;

  public abstract get description(): DescriptionState;

  /**
   * Returns a human-readable label for this trace's chart type
   * (e.g., 'Bar Chart', 'Scatter Plot') for display in the description modal.
   * Falls back to the raw layer type if no mapping is registered.
   */
  protected getChartTypeLabel(): string {
    return ownTypeLabel(this.layer) ?? chartTypeLabel(this.layer.type);
  }

  /**
   * What the entry instruction calls this chart: the name the layer gives
   * its own chart type ({@link MaidrLayer.diagramType} or
   * {@link MaidrLayer.typeLabel}), or the trace's word.
   *
   * A trace that names itself -- a line "single line" or "multiline", a
   * radar "polar area" -- passes its word through here, so a layer that
   * names its chart type is called by that name whichever trace reads it,
   * and the instruction a reader hears once in the chart says what the one
   * built from the layer before it said.
   *
   * @param own - The trace's word for its type
   * @returns The word the instruction uses
   */
  protected spokenPlotType(own: string): string {
    return ownTypeLabel(this.layer) ?? own;
  }

  /**
   * How this layer names itself in the description dialog's layer tabs.
   *
   * The producer's `name` when there is one, and the chart-type label
   * otherwise — the same fallback order `TextService.layerIdentity` uses for
   * the spoken layer-switch announcement, so a tab and the announcement single
   * out the same layer by the same name. The two differ only in register: the
   * announcement says "point plot" where the dialog says "Scatter Plot",
   * because that written form is what the dialog's own Chart Type line has
   * always shown and a tab sitting above it should agree with it.
   */
  public get layerLabel(): string {
    return this.name ?? this.getChartTypeLabel();
  }

  /** @see Trace.chartTypeLabel */
  public get chartTypeLabel(): string {
    return this.getChartTypeLabel();
  }

  /** @see Trace.placeAxisLabel */
  public get placeAxisLabel(): string {
    const sideways = resolveOrientation(this.type, this.layer.orientation) === Orientation.HORIZONTAL;
    return this.layer.axes?.[sideways ? 'y' : 'x']?.label?.trim() ?? '';
  }

  /**
   * A plain-language introduction to this layer's chart type, for the
   * description dialog. See {@link chartGuide}.
   *
   * A layer that names its own chart type never gets the trace type's: that
   * guide explains the type the chart is read as, which is not what the chart
   * is, and a gantt's tasks, dates and project plans said of a packet's bit
   * fields are false. It gets the guide to the diagram it names
   * ({@link MaidrLayer.diagramType}), or the one it gives to its own chart
   * ({@link MaidrLayer.typeGuide}), or none.
   */
  public get guide(): ChartGuide | undefined {
    return ownTypeLabel(this.layer) === undefined ? chartGuide(this.type) : ownTypeGuide(this.layer);
  }

  /**
   * Which way this chart is drawn, or undefined for a type that has no
   * orientation to speak of.
   *
   * Entering the chart already announces it -- "This is a maidr plot of type:
   * horizontal bar" -- but the description dialog said only "Chart Type: Bar
   * Chart", and for the box, violin and boxen families the orientation also
   * silently reverses the order of the rows in the table underneath, because
   * their constructors reverse the groups when the chart is horizontal. A
   * reader comparing the table with what they walked had no way to know why
   * the two disagreed.
   *
   * Exposed here, and read once by the description service, rather than pushed
   * as a stat by each of the thirty-odd traces that has one. Named apart from
   * the bar and distribution families' own `orientation` fields, which hold the
   * declared* value and default it to vertical for every type -- including the
   * ones that have no orientation at all.
   *
   * @returns `horizontal` or `vertical`, or undefined when the type has no
   * orientation to report.
   */
  public get orientationLabel(): string | undefined {
    const orientation = resolveOrientation(this.type, this.layer.orientation);
    if (orientation === undefined) {
      return undefined;
    }
    // The word, not the wire value: the enum's members are `vert` and `horz`,
    // and "Orientation: vert" is the payload's abbreviation read out loud. The
    // entry announcement has always spelled it -- "a maidr plot of type:
    // horizontal bar" -- and the dialog should not be the one surface that
    // does not.
    return orientation === Orientation.HORIZONTAL
      ? t('model.orientationHorizontal')
      : t('model.orientationVertical');
  }

  /**
   * Builds the axes object for the description state, carrying only the axes
   * the layer actually authored a label for. Subclasses should call this
   * instead of constructing the axes object inline so charts without a real
   * z dimension don't surface the placeholder default.
   *
   * Every axis is gated, not just z. `xAxis` and `yAxis` fall back to the
   * literal `'X'` and `'Y'` when the JSON authors no label -- legal, and
   * common in adapter-generated specs -- and the dialog rendered that as
   * "X: X", a line that says nothing twice. The figure-level branch of the
   * description already showed only authored labels
   * ({@link DescriptionService.getFigureAxes}), so gating here is what makes
   * the two levels of the same dialog follow one rule.
   *
   * Blankness is tested with `trim()`, the same rule {@link named} applies
   * when it decides whether to substitute the fallback in the first place. A
   * whitespace-only z label is truthy but blank, so the untrimmed guard used
   * to pass it through and then print the `'Level'` placeholder the guard
   * existed to keep out.
   */
  protected getDescriptionAxes(): DescriptionState['axes'] {
    return {
      ...(this.layer.axes?.x?.label?.trim() && { x: this.xAxis }),
      ...(this.layer.axes?.y?.label?.trim() && { y: this.yAxis }),
      ...(this.layer.axes?.z?.label?.trim() && { z: this.z }),
    };
  }

  protected abstract override get dimension(): Dimension;

  /**
   * `highlightValues[row][col]`, or `null` for the whole trace when it
   * highlights nothing.
   *
   * A single cell may also be `null`, meaning the chart drew no element
   * there. That is a narrower claim than the trace-wide `null`: the rest of
   * the grid still highlights, and only this position falls back to the
   * out-of-bounds state. A Google Charts calendar is the case it exists for
   * -- its first and last columns are ragged, so a handful of grid positions
   * have no rect at all while every other day does (#1174).
   */
  protected abstract get highlightValues():
    | (SVGElement[] | SVGElement | null)[][]
    | null;

  /**
   * Get available extrema targets for the current navigation context
   * @returns Array of extrema targets that can be navigated to
   * Default implementation returns empty array (no extrema support)
   */
  public getExtremaTargets(): ExtremaTarget[] {
    return []; // Default: no extrema support
  }

  /**
   * How far the layer's measured values spread: its largest less its
   * smallest, or 0 with fewer than two. The scale at which `[`, `]` and the
   * Go To dialog read two values as one extreme
   * (`MathUtil.nearlyEqualInRange`).
   *
   * Read from {@link values}, the numbers the layer is sounded and brailled
   * from; a trace whose extrema rank something else says so by overriding it.
   *
   * @returns The span, never negative
   */
  public get valueSpan(): number {
    let min = Infinity;
    let max = -Infinity;
    for (const row of this.values) {
      for (const cell of row) {
        for (const value of Array.isArray(cell) ? cell : [cell]) {
          if (typeof value === 'number' && Number.isFinite(value)) {
            min = Math.min(min, value);
            max = Math.max(max, value);
          }
        }
      }
    }
    return max > min ? max - min : 0;
  }

  /**
   * Base implementation for navigateToExtrema
   * Subclasses must override to provide actual implementation
   * @param _target The extrema target to navigate to
   */
  public navigateToExtrema(_target: ExtremaTarget): void {
    if (this.supportsExtrema) {
      throw new Error('Extrema navigation not implemented by this plot type');
    }
    // No-op if extrema navigation is not supported
  }

  /**
   * Whether the cursor stands on an extremum target, for a trace whose
   * cursor its row and column do not hold: a scatter plot in point
   * navigation keeps a point's index instead. Null leaves the answer to the
   * row and column, which is how every other trace's cursor is read.
   *
   * @param _target - A target from {@link getExtremaTargets}
   * @returns True or false where the trace keeps its cursor elsewhere, and
   *   otherwise null
   */
  public isAtExtremum(_target: ExtremaTarget): boolean | null {
    return null;
  }

  /**
   * Common post-navigation cleanup that should be called by subclasses
   * after they update their internal state
   */
  protected finalizeNavigation(): void {
    // Ensure we're not in initial entry state after navigation
    if (this.isInitialEntry) {
      this.isInitialEntry = false;
    }

    // Update visual positioning
    this.updateVisualPointPosition();

    // Notify observers of state change
    this.notifyStateUpdate();
  }

  /**
   * Returns true if this trace supports intersection navigation mode.
   * Opt-in per trace type: override to return true (possibly conditionally,
   * e.g. based on data shape) for trace types that expose point intersections
   * between series. Intersection navigation is a trace-level capability — it
   * has no meaning at the figure or subplot level, which is why it lives on
   * AbstractTrace rather than AbstractPlot.
   */
  public supportsIntersectionMode(): boolean {
    return false;
  }

  /**
   * Returns true if this trace supports point-by-point navigation mode.
   * Opt-in per trace type: override to return true for traces that expose
   * individual data points navigable in reading order (left/right) and
   * column-major order (up/down). Currently only ScatterTrace.
   */
  public supportsPointMode(): boolean {
    return false;
  }

  /**
   * Move to the next point intersection (right arrow in intersection rotor mode).
   * Default is a no-op returning false; subclasses that advertise
   * {@link supportsIntersectionMode} must override to provide real behavior.
   */
  public moveToNextIntersection(): boolean {
    return false;
  }

  /**
   * Move to the previous point intersection (left arrow in intersection rotor mode).
   * Default is a no-op returning false; subclasses that advertise
   * {@link supportsIntersectionMode} must override to provide real behavior.
   */
  public moveToPrevIntersection(): boolean {
    return false;
  }

  /**
   * Notifies the trace that the rotor is entering or leaving INTERSECTION_MODE.
   * Default is a no-op; line-style traces don't need to track mode state
   * because their state output is unchanged by the rotor mode. Traces whose
   * audio/text output differs in intersection mode (e.g. ScatterTrace, which
   * normally plays the whole x-column as a chord and must instead focus a
   * single point) override this to flip an internal flag.
   * @param _enabled True when entering intersection mode, false when leaving.
   */
  public setIntersectionMode(_enabled: boolean): void {
    // Default no-op
  }

  /**
   * Trace-specific rotor filter units appended to the rotor cycle after the
   * built-in data/compare/grid/intersection modes. Each unit restricts
   * navigation to points matching a predicate (e.g. only bullish candles).
   * Default: none. Override to opt in (e.g. {@link Candlestick} exposes
   * bullish/bearish/neutral units). The returned list is treated as
   * read-only by the rotor service.
   */
  public getRotorFilterUnits(): readonly RotorFilterUnit[] {
    return [];
  }

  /**
   * Notifies the trace which of its {@link getRotorFilterUnits} the rotor is
   * on, or null when it is on none of them. Default is a no-op: a unit
   * usually changes only where Left and Right go, which
   * {@link moveToRotorFilter} answers. A trace whose unit also changes what
   * Control with them should reach -- a tree's Level, where Left and Right
   * walk the whole level -- overrides this, because the jump is not routed
   * through the rotor.
   * @param _key - The {@link RotorFilterUnit.key} of the active unit, or null
   */
  public setRotorFilterUnit(_key: string | null): void {
    // Default no-op
  }

  /**
   * Moves within an active rotor filter unit along the filtered axis.
   *
   * Called by {@link RotorNavigationService} when the current rotor mode is
   * one of this trace's {@link getRotorFilterUnits}. Most units navigate a
   * single axis, so `up`/`down` are dispatched only for a unit that declares
   * {@link RotorFilterUnit.vertical}; for any other the service announces them
   * as unavailable without calling the model (matching intersection mode).
   * Implementations should move to the nearest point
   * matching the unit identified by `key` and notify observers, returning
   * true; when no such point exists they should call {@link notifyRotorBounds}
   * and return false.
   *
   * Default is a no-op that reports bounds, so a trace advertising a filter
   * unit but forgetting to implement movement fails safe (announces "no
   * point found") rather than moving unexpectedly.
   * @param _key - The {@link RotorFilterUnit.key} of the active unit
   * @param _direction - The direction to search
   * @returns True if the cursor moved, false otherwise
   */
  public moveToRotorFilter(
    _key: string,
    _direction: 'left' | 'right' | 'up' | 'down',
  ): boolean {
    this.notifyRotorBounds();
    return false;
  }

  /**
   * Every object the `o` list offers on this chart, or null where there is
   * none to offer.
   *
   * A chart whose objects have names to look up or numbers to rank -- the
   * nodes of a network, the categories of a bar chart, the series of a line
   * chart -- overrides this and builds the list from its own structure, most
   * through `buildObjectList`, with the sorts and filters that make sense for
   * it. Null where a list would only repeat a numeric axis the arrows already
   * walk in order: the bins of a histogram, the points of a single line.
   *
   * List only, as the rotor units are, with no flag beside it: a flag that
   * said yes over an empty list would open a dialog with nothing to choose.
   * Labels are built on each call, because the trace outlives a change of
   * language; anything expensive to compute is kept by the trace that
   * computes it.
   * @returns The list, or null
   */
  public getObjectList(): ChartObjectList | null {
    return null;
  }

  /**
   * Moves to the object the list knows by this key, announcing it through
   * the usual observer chain.
   *
   * Looks the key up in a list built now rather than trusting a cell the
   * dialog was handed when it opened, so a chart whose data changed under the
   * dialog moves the reader to the object they chose or nowhere at all.
   * @param key - The key the object list gave the object
   * @returns True when the cursor moved, false when no object has the key or
   * its cell cannot be reached
   */
  public moveToObject(key: string): boolean {
    const object = this.getObjectList()?.objects.find(candidate => candidate.key === key);
    if (object === undefined || !this.isMovable([object.row, object.col])) {
      return false;
    }
    return this.moveToIndex(object.row, object.col);
  }

  /**
   * Whether the cursor is on an object of the list, which marks it as the
   * reader's own place when the list opens.
   *
   * A trace whose cursor is not a plain row and column -- a scatter's column
   * of points, a sequence diagram's lifeline -- overrides this.
   * @param object - An object of {@link getObjectList}
   * @returns True when the cursor is on it
   */
  public isAtObject(object: ChartObject): boolean {
    return object.row === this.row && object.col === this.col;
  }

  /**
   * Names a place on an axis as the announcement does: in the format the
   * layer declares for that axis, where it declares one.
   *
   * Returns a function because a declared format is compiled when it is
   * resolved, which a list of thousands of objects should do once.
   * @param axis - The axis
   * @returns A function giving each value its name
   */
  protected axisNamer(axis: AxisType): (value: string | number | undefined) => string {
    const format = this.authoredFormat(axis);
    return (value) => {
      if (value === undefined || value === null || value === '') {
        return '';
      }
      if (format !== null) {
        return format(value);
      }
      return typeof value === 'number' ? defaultLabelFormat(value) : String(value);
    };
  }

  /**
   * Default implementation for updating visual point position
   * Subclasses can override if they need custom positioning logic
   */
  protected updateVisualPointPosition(): void {
    // Default implementation - subclasses should override if needed
  }

  /**
   * Checks if this plot supports extrema navigation.
   * @returns True if extrema navigation is supported
   */
  public supportsExtremaNavigation(): boolean {
    return this.supportsExtrema;
  }

  /**
   * Why this layer has no extremum for `[`, `]` and `G` to go to, where that
   * is by design: what the layer lacks, as a phrase in the reader's language,
   * which the refusal says after it says there is nothing to go to. Null
   * where the layer has extrema, or has none only because of its data.
   *
   * Asked with the extreme a bracket key wants, a layer that has one of the
   * two by design and not the other can say why for the one it lacks, as a
   * ROC curve does for `[`. `G`, which lists both, asks without one.
   *
   * @param _extreme - The extreme `[` (`'min'`) or `]` (`'max'`) asked for,
   *   or nothing for the layer as a whole
   * @returns The reason, or null
   */
  public noExtremaReason(_extreme?: 'min' | 'max'): string | null {
    return null;
  }

  protected abstract get values(): (Element | number | number[])[][];

  /**
   * Abstract property that subclasses must implement to indicate extrema support
   */
  protected abstract readonly supportsExtrema: boolean;

  /**
   * Base implementation for getting current X value
   * Subclasses can override if they have different data structures
   */
  public getCurrentXValue(): XValue | null {
    // Handle traces with points array (BarTrace, LineTrace)
    if (this.hasPointsArray()) {
      const points = this.getPointsArray();
      if (this.isValidPointsArray(points)) {
        return extractXValueFromPoints(
          points,
          this.row,
          this.col,
        );
      }
    }

    // Handle traces with values array (generic fallback)
    if (this.hasValuesArray()) {
      const values = this.values;
      if (this.isValidValuesArray(values)) {
        return extractXValueFromValues(
          values as any,
          this.row,
          this.col,
        );
      }
    }

    return null;
  }

  /**
   * Moves to a specific X value in the trace.
   * @param xValue - The X value to navigate to
   * @returns True if the move was successful, false otherwise
   */
  public moveToXValue(xValue: XValue): boolean {
    // Handle traces with points array (BarTrace, LineTrace)
    if (this.hasPointsArray()) {
      const points = this.getPointsArray();
      if (this.isValidPointsArray(points)) {
        return moveToXValueInPoints(
          points,
          xValue,
          this.moveToIndex.bind(this),
          this.row,
        );
      }
    }

    // Handle traces with values array (generic fallback)
    if (this.hasValuesArray()) {
      const values = this.values;
      if (this.isValidValuesArray(values)) {
        return moveToXValueInValues(
          values as any,
          xValue,
          this.moveToIndex.bind(this),
        );
      }
    }

    return false;
  }

  /**
   * Whether a mark of this trace sits at exactly this X, as
   * {@link moveToXValue} finds one before it falls back to the nearest.
   *
   * A layer switch asks this to choose between the two X values a position
   * can offer (see `Trace.getAlternateXValue`). Reads the `x` of each point;
   * a trace that keeps its X some other way answers false unless it says
   * otherwise, and the switch then carries what it always carried.
   *
   * @param xValue - The X a layer switch would carry
   * @returns True when some point's `x` is exactly `xValue`
   */
  public hasXValue(xValue: XValue): boolean {
    if (!this.hasPointsArray()) {
      return false;
    }
    const points = this.getPointsArray();
    if (!this.isValidPointsArray(points)) {
      return false;
    }
    const isAt = (point: unknown): boolean =>
      typeof point === 'object' && point !== null && (point as { x?: unknown }).x === xValue;
    return points.some(row => (Array.isArray(row) ? row.some(isAt) : isAt(row)));
  }

  /**
   * How this layer's x axis writes an x: through the format the layer
   * declares for it, or null where it declares none.
   *
   * A layer switch carries a number this way to a layer that holds the same
   * place as text (see `Subplot.carriedXValue`).
   *
   * @param xValue - An x of this layer's
   * @returns Its reading, or null
   */
  public xReading(xValue: XValue): string | null {
    const format = this.authoredFormat('x');
    return format === null ? null : format(xValue);
  }

  /**
   * The x of this layer's that its axis writes as `reading`: the first in
   * the order the points are held, or null where the layer declares no x
   * format or none of its x reads that way.
   *
   * A layer switch carries text this way to a layer that holds the same
   * place as a number its axis formats (see `Subplot.carriedXValue`).
   *
   * @param reading - The text another layer holds the place as
   * @returns The x, or null
   */
  public xValueReadAs(reading: string): XValue | null {
    const format = this.authoredFormat('x');
    if (format === null || !this.hasPointsArray()) {
      return null;
    }
    const points = this.getPointsArray();
    if (!this.isValidPointsArray(points)) {
      return null;
    }
    for (const row of points) {
      for (const point of Array.isArray(row) ? row : [row]) {
        const x = typeof point === 'object' && point !== null ? (point as { x?: unknown }).x : undefined;
        if ((typeof x === 'number' || typeof x === 'string') && format(x) === reading) {
          return x;
        }
      }
    }
    return null;
  }

  /**
   * Type guard to check if trace has points array.
   * @returns True if points array exists
   */
  private hasPointsArray(): boolean {
    return 'points' in this && this.points !== undefined;
  }

  /**
   * Type guard to check if trace has values array.
   * @returns True if values array exists
   */
  private hasValuesArray(): boolean {
    return 'values' in this && this.values !== undefined;
  }

  /**
   * Safely gets the points array with proper typing.
   * @returns The points array
   */
  private getPointsArray(): any[] {
    return (this as any).points;
  }

  /**
   * Validates points array structure.
   * @param points - The points array to validate
   * @returns True if valid, false otherwise
   */
  private isValidPointsArray(points: any[]): boolean {
    return Array.isArray(points) && points.length > 0;
  }

  /**
   * Validates values array structure.
   * @param values - The values array to validate
   * @returns True if valid, false otherwise
   */
  private isValidValuesArray(values: any[][]): boolean {
    return Array.isArray(values) && values.length > 0;
  }

  /**
   * Gets the unique identifier for this trace.
   * @returns The trace ID
   */
  public getId(): string {
    return this.id;
  }

  /**
   * The trace's chart type. Lightweight alternative to reading
   * `state.traceType`, which eagerly computes the full audio/braille/text/
   * highlight state just to expose this one string.
   */
  public get traceType(): TraceType {
    return this.type;
  }

  /** @see Trace.level */
  public get level(): 'trace' {
    return 'trace';
  }

  protected abstract findNearestPoint(
    x: number,
    y: number,
  ): NearestPoint | null;

  /**
   * Moves the active point to the pointer location and returns directional
   * guidance toward the nearest data geometry in a single call.
   *
   * Combining both operations avoids running `findNearestPoint` twice per
   * `pointermove` event — important on dense plots where the scan is the
   * hot path.
   *
   * @param x - Screen-space x position of the pointer/finger
   * @param y - Screen-space y position of the pointer/finger
   * @returns Guidance state relative to nearest point, or null when unavailable
   */
  public override moveToPointAndGetPointerGuidance(
    x: number,
    y: number,
  ): PointerGuidanceState | null {
    const nearest = this.findNearestPoint(x, y);
    if (!nearest) {
      return null;
    }

    const onCurve = this.isPointInBounds(x, y, nearest);
    this.moveToNearest(x, y, nearest, onCurve);

    if (onCurve) {
      return { onCurve: true };
    }

    // Fields describe where the curve center sits relative to the cursor.
    // Screen-space: y grows downward, so a smaller y is higher on screen —
    // `y < centerY` puts the curve center below the cursor. The vertical
    // tie-break collapses to 'above'; at single-pixel precision the user
    // can't perceive the difference, and forcing strict inequality avoids
    // a third "centered" state that pitch mapping would need to handle.
    // Horizontally we DO distinguish ties: heatmap centers are computed
    // pixel integers users can hit exactly, and panning left at the moment
    // the cursor crosses centerX would be a misleading directional cue.
    return {
      onCurve: false,
      distancePx: Math.hypot(nearest.centerX - x, nearest.centerY - y),
      curveVertical: y < nearest.centerY ? 'below' : 'above',
      curveHorizontal: x === nearest.centerX
        ? 'center'
        : x < nearest.centerX ? 'right' : 'left',
    };
  }

  /**
   * Moves the trace to the nearest point when the pointer is within its
   * bounds and the trace is not already focused on that point.
   *
   * `onCurve` is intentionally non-optional: the caller has already paid
   * the cost of {@link isPointInBounds} to assemble guidance state, and
   * forcing subclasses to accept the value makes the contract explicit so a
   * future override cannot silently recompute (or worse, ignore) it.
   *
   * Subclasses override this to customise hover-driven navigation:
   * - Box / ViolinBox no-op the move while still surfacing guidance.
   * - Scatter switches into column navigation mode before delegating.
   */
  protected moveToNearest(
    _x: number,
    _y: number,
    nearest: NearestPoint,
    onCurve: boolean,
  ): void {
    if (!onCurve) {
      return;
    }
    // A fresh trace parks its cursor on (0, 0) with nothing announced and the
    // highlight withheld, so pointing at that first mark is an entry rather
    // than a repeat: it has to move, notify and clear the entry flag exactly
    // as the first arrow key does.
    if (!this.isInitialEntry && this.row === nearest.row && this.col === nearest.col) {
      return;
    }
    this.moveToIndex(nearest.row, nearest.col);
  }

  /**
   * Checks if the specified coordinates are within bounds of the element.
   * @param x - The x-coordinate
   * @param y - The y-coordinate
   * @param element - Object containing the SVG element and its position
   * @param element.element - The SVG element to check bounds against
   * @param element.row - The row position of the element
   * @param element.col - The column position of the element
   * @returns True if the point is in bounds, false otherwise
   */
  public isPointInBounds(
    x: number,
    y: number,
    {
      element,
      row: _row,
      col: _col,
    }: NearestPoint,
  ): boolean {
    // check if x y is within r distance of the bounding box of the element
    const bbox = element.getBoundingClientRect();
    let r: number = 12;
    // if plot type is heatmap bar stacked or histogram, use 0
    if (
      this.type === TraceType.HEATMAP
      || this.type === TraceType.BAR
      || this.type === TraceType.STACKED
      || this.type === TraceType.HISTOGRAM
    ) {
      r = 0;
    }
    const isInbounds
      = x >= bbox.x - r
        && x <= bbox.x + bbox.width + r
        && y >= bbox.y - r
        && y <= bbox.y + bbox.height + r;
    return isInbounds;
  }
}
