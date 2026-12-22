import type { ExtremaTarget } from '@type/extrema';
import type { ErrorBarPoint, MaidrLayer } from '@type/grammar';
import type { Movable } from '@type/movable';
import type { XValue } from '@type/navigation';
import type { ChartObjectList, ObjectFilterOption } from '@type/objectList';
import type { AudioState, AxisType, BrailleState, DescriptionState, TextState } from '@type/state';
import type { MessageKey } from '@util/i18n';
import type { ListedItem, ListedMeasure } from '@util/objectList';
import type { Dimension, NearestPoint } from './abstract';
import { Orientation } from '@type/grammar';
import { t } from '@util/i18n';
import { MathUtil } from '@util/math';
import { buildObjectList, counter, sharedFilter, valueMeasure } from '@util/objectList';
import { Svg } from '@util/svg';
import { AbstractTrace, named } from './abstract';
import { missingText } from './bar';
import { extremumAt } from './extremaTarget';
import { MovableGrid } from './movable';

/**
 * The three magnitudes an interval chart draws at one sample, bottom to top.
 *
 * Ordered rather than alphabetical: moving up the grid moves up the value
 * axis, so the cursor's direction matches the chart's.
 */
const SECTIONS = ['lower', 'value', 'upper'] as const;

type Section = (typeof SECTIONS)[number];

/**
 * How each section is announced.
 *
 * Lower case deliberately: the text service announces a section ahead of the
 * axis label when the state carries a section and no `z`, which an error bar
 * does, and that branch lower-cases the section first. Capitalising these
 * would therefore be silently undone in verbose mode and kept in terse mode,
 * so the same bound would read two different ways.
 */
const SECTION_LABEL: Record<Section, MessageKey> = {
  lower: 'model.errorBarSectionLower',
  value: 'model.errorBarSectionValue',
  upper: 'model.errorBarSectionUpper',
};

/**
 * Reads one section's magnitude off a point.
 *
 * @param point - The point to read
 * @param section - Which of the three magnitudes to take
 * @returns The magnitude, or NaN when the chart draws no such bound here
 */
function magnitudeOf(point: ErrorBarPoint, section: Section): number {
  switch (section) {
    case 'lower':
      return point.yMin ?? Number.NaN;
    case 'upper':
      return point.yMax ?? Number.NaN;
    default:
      return point.y ?? Number.NaN;
  }
}

/**
 * The width of one sample's interval, or `NaN` when the chart drew none there.
 *
 * Read through {@link magnitudeOf} rather than `Number(point.yMax)`, which
 * answers `0` for a `null` bound -- and JSON carries `null` wherever
 * TypeScript says optional. Such a point gets no bound row, no braille cell
 * and no pitch, so a width measured from it is a number derived from a bound
 * the chart never drew. `NaN` minus anything is `NaN`, which the callers
 * already discard alongside a wholly absent bound.
 *
 * @param point - The sample to measure
 * @returns The width, or NaN when either bound is absent
 */
export function intervalWidth(point: ErrorBarPoint): number {
  return magnitudeOf(point, 'upper') - magnitudeOf(point, 'lower');
}

/**
 * Whether a magnitude is one the chart actually drew.
 *
 * A missing bound travels as `NaN`, and `NaN` spreads: letting one into a
 * range would hand the whole trace a `NaN` pitch scale.
 *
 * @param value - A magnitude read off a point
 * @returns True when the value is real
 */
function isMeasured(value: number): boolean {
  return Number.isFinite(value);
}

/**
 * How far apart, in the chart's own units, two coordinates of one whip may
 * be and still be the same place.
 */
const SAME_PLACE = 0.5;

/** Which coordinate a line runs along. */
type Axis = 'x' | 'y';

/** A `<line>` and its two ends, in the coordinates it was drawn in. */
interface Segment {
  readonly element: SVGElement;
  readonly x: readonly [number, number];
  readonly y: readonly [number, number];
}

/**
 * Reads a `<line>`'s two ends off its attributes.
 *
 * An absent coordinate is 0, as it is to the renderer. A coordinate in other
 * units does not read as a number, and the element is then not taken for a
 * line of a whip.
 *
 * @param element - A child of the element a layer names for one sample
 * @returns The line, or null when the element is not one with numeric ends
 */
function segmentOf(element: Element): Segment | null {
  if (element.tagName.toLowerCase() !== 'line') {
    return null;
  }
  const read = (name: string): number => Number(element.getAttribute(name) ?? 0);
  const x: [number, number] = [read('x1'), read('x2')];
  const y: [number, number] = [read('y1'), read('y2')];
  return [...x, ...y].every(Number.isFinite) ? { element: element as SVGElement, x, y } : null;
}

/**
 * How long a line runs along one axis.
 *
 * @param segment - The line
 * @param axis - The axis
 * @returns Its extent along that axis
 */
function extentAlong(segment: Segment, axis: Axis): number {
  const [start, end] = segment[axis];
  return Math.abs(end - start);
}

/** One cap of a whip, and where it is drawn along the value axis. */
interface DrawnCap {
  readonly element: SVGElement;
  /** How far along the value axis it is drawn: up the page, or to the right. */
  readonly at: number;
}

/** A whip's two caps, by where they are drawn along the value axis. */
interface DrawnCaps {
  /** The cap lower down a vertical whisker, or further left along a horizontal one. */
  readonly near: DrawnCap;
  /** The cap at the other end. */
  readonly far: DrawnCap;
}

/**
 * The caps of a whip drawn as cap, whisker and cap, by where each is drawn.
 *
 * Recharts draws every `<ErrorBar>` sample as a group of exactly three lines:
 * the whisker along the value axis and a short cap across it at each end. The
 * whisker is the one line the other two cross, so it says which way the value
 * axis runs. Which bound each cap marks turns on which way the axis grows,
 * which one whip does not show; {@link capsInBoundOrder} reads that off all
 * of them.
 *
 * Copies MAIDR made of the lines are not the chart's and are passed over.
 * Anything else -- a whip drawn as one path, a group of other marks, three
 * lines that do not meet that way, or a whip or line with a `transform` of
 * its own, whose coordinates are then not the chart's -- answers null, and
 * the sample is outlined whole.
 *
 * @param group - The element the layer names for one sample
 * @returns The two caps, or null when the element is not that triple
 */
function capsOf(group: SVGElement): DrawnCaps | null {
  const children = [...group.children].filter(child => !Svg.isOwned(child));
  if (children.length !== 3 || [group, ...children].some(element => element.hasAttribute('transform'))) {
    return null;
  }
  const segments = children.map(segmentOf).filter((line): line is Segment => line !== null);
  if (segments.length !== children.length) {
    return null;
  }
  const along: Axis = segments.filter(line => extentAlong(line, 'x') <= SAME_PLACE).length === 1 ? 'y' : 'x';
  const across: Axis = along === 'y' ? 'x' : 'y';

  const whiskers = segments.filter(line => extentAlong(line, along) > SAME_PLACE && extentAlong(line, across) <= SAME_PLACE);
  const caps = segments.filter(line => extentAlong(line, across) > SAME_PLACE && extentAlong(line, along) <= SAME_PLACE);
  if (whiskers.length !== 1 || caps.length !== 2) {
    return null;
  }

  // Each cap crosses the whisker, at one of its two ends, and not the end
  // the other cap is at.
  const whisker = whiskers[0];
  const crossesAt = whisker[across][0];
  const endOf = (cap: Segment): number => {
    const [from, to] = cap[across];
    const crosses = Math.min(from, to) - SAME_PLACE <= crossesAt && crossesAt <= Math.max(from, to) + SAME_PLACE;
    return crosses ? whisker[along].findIndex(end => Math.abs(cap[along][0] - end) <= SAME_PLACE) : -1;
  };
  const [first, second] = caps;
  const firstEnd = endOf(first);
  const secondEnd = endOf(second);
  if (firstEnd === -1 || secondEnd === -1 || firstEnd === secondEnd) {
    return null;
  }

  // Up a vertical whisker is towards a smaller y; along a horizontal one,
  // towards a larger x.
  const drawn = (cap: Segment): DrawnCap => ({ element: cap.element, at: along === 'y' ? -cap.y[0] : cap.x[0] });
  const [one, other] = [drawn(first), drawn(second)];
  return one.at < other.at ? { near: one, far: other } : { near: other, far: one };
}

/**
 * Whether the caps can be read as the bounds they mark: the near cap the
 * lower bound's, as on a value axis growing up or to the right.
 *
 * One whip shows where its two caps are drawn, not which bound each marks.
 * The whips share the value axis, so across all of them the bounds, sorted by
 * value, have to be drawn in order along it. Reading every near cap as the
 * lower bound's puts them in order on an axis growing up or to the right, and
 * out of order on one drawn reversed (`<YAxis reversed>`, or a forest's
 * `<XAxis reversed>`), where it would outline the upper bound's cap while the
 * lower bound is announced. Whips that each lie within the next fit both
 * readings, as does a chart of one, and say nothing about the axis.
 *
 * @param caps - Each sample's caps, or null where it has none
 * @param points - The samples, in the same order
 * @returns True when the caps are drawn in the bounds' order, and not also in
 *   the reverse order
 */
function capsInBoundOrder(caps: readonly (DrawnCaps | null)[], points: readonly ErrorBarPoint[]): boolean {
  const inOrder = (direction: 1 | -1): boolean => {
    const ends = caps.flatMap((drawn, index) => {
      if (drawn === null) {
        return [];
      }
      const [lower, upper] = direction === 1 ? [drawn.near, drawn.far] : [drawn.far, drawn.near];
      return [
        { value: magnitudeOf(points[index], 'lower'), at: direction * lower.at },
        { value: magnitudeOf(points[index], 'upper'), at: direction * upper.at },
      ];
    }).sort((one, other) => one.value - other.value);
    // No bound is drawn short of a smaller one. Bounds of one value are drawn
    // at one place, so the tolerance lets them come in either order.
    let reached = Number.NEGATIVE_INFINITY;
    return ends.every(({ at }) => {
      const ordered = at >= reached - SAME_PLACE;
      reached = Math.max(reached, at);
      return ordered;
    });
  };
  return inOrder(1) && !inOrder(-1);
}

/**
 * Strips binary floating-point noise from a subtracted magnitude.
 *
 * The interval width is derived, not authored: `4.6 - 3.8` is
 * `0.30000000000000071` in IEEE 754, and announcing that to a screen reader
 * spells out sixteen digits of an artifact the chart does not contain.
 *
 * Twelve significant figures rather than a fixed number of decimals, because
 * the decimals a chart needs depend on its scale — rounding to two would
 * report an interval of 0.003 as zero, which is worse than the noise.
 *
 * @param value - A magnitude obtained by subtraction
 * @returns The same magnitude without the trailing artifact
 */
function withoutFloatNoise(value: number): number {
  return Number(value.toPrecision(12));
}

/**
 * Normalises either accepted data shape into one series per group.
 *
 * `error_bar` took a flat `ErrorBarPoint[]` before groups existed, and still
 * does — a single-series chart is the common case and must not be made to
 * wrap itself in an array to keep working. A flat payload becomes the one
 * group it is.
 *
 * An empty payload becomes one empty group rather than no groups, so a layer
 * with no data keeps the single-row grid it had, instead of a grid with no
 * rows for the cursor to be on.
 *
 * @param data - The layer's data, grouped or not
 * @returns One entry per group
 */
function toGroups(
  data: ErrorBarPoint[] | ErrorBarPoint[][],
): ErrorBarPoint[][] {
  if (!Array.isArray(data) || data.length === 0) {
    return [[]];
  }
  return Array.isArray(data[0])
    ? (data as ErrorBarPoint[][])
    : [data as ErrorBarPoint[]];
}

/** A sample of the object list, with the point it stands for. */
interface ListedSample extends ListedItem {
  readonly point: ErrorBarPoint;
}

/** What a chart drawn with intervals adds to its object list; see {@link ErrorBarTrace.listing}. */
export interface IntervalListing {
  readonly count: (count: number) => string;
  readonly measures: readonly ListedMeasure<ListedSample>[];
  readonly filters: readonly ObjectFilterOption[];
  readonly groupsOf: (point: ErrorBarPoint) => string[];
}

/**
 * Trace implementation for charts that draw an estimate together with the
 * interval around it — error bars, confidence intervals, point ranges.
 *
 * Uncertainty is not decoration in a statistical graphic; it is frequently
 * the finding. Whether two group means differ is answered by whether their
 * intervals overlap, and until this trace existed that was the one thing a
 * MAIDR reader could not hear: the estimate was announced and the interval
 * was dropped, so the comparison the chart was drawn to support could not be
 * made at all.
 *
 * Navigation follows {@link Candlestick}: the sections are the grid's rows
 * and the samples its columns, so moving up and down at one x walks the
 * bound, the estimate and the other bound, while left and right walk the
 * samples. That is what lets a reader trace one interval rather than
 * reconstructing it from three separate passes over the chart.
 *
 * Which sections exist is decided by the data. A layer whose points carry no
 * `yMin` gets no lower row at all rather than a row of silence — an empty
 * lane the cursor can enter and hear nothing in reads as a broken chart, not
 * as an absent bound.
 */
export class ErrorBarTrace extends AbstractTrace {
  protected readonly supportsExtrema = true;
  protected readonly movable: Movable;

  /**
   * Protected so a subclass can read a point's own fields. The forest plot
   * needs each study's weight and whether it is the pooled row, neither of
   * which is a section magnitude.
   */
  protected readonly points: ErrorBarPoint[];
  /**
   * The samples, split by group.
   *
   * One entry for an ungrouped chart, in which case it holds exactly
   * {@link ErrorBarTrace.points}. `points` stays the flattened list so a
   * subclass reading its own fields, and the selector count, both go on
   * meaning what they meant before groups existed (#942).
   */
  private readonly groups: ErrorBarPoint[][];
  private readonly sections: readonly Section[];

  /** Whether any sample carries an estimate, as opposed to bounds alone. */
  private readonly hasEstimate: boolean;
  private readonly sectionValues: number[][];
  private readonly orientation: Orientation;

  private readonly min: number;
  private readonly max: number;
  private readonly perRowMin: number[];
  private readonly perRowMax: number[];

  /**
   * Row the estimate lives on — the entry row, and the pointer's target.
   *
   * A band carries no estimate, so there is no such row and this falls back
   * to `lower`: the bottom of the interval, which is where entering from
   * below and stepping up starts. Anything that means "the estimate
   * specifically" has to ask {@link ErrorBarTrace.hasEstimate} first, since
   * this answers `0` either way.
   */
  private readonly valueRow: number;

  protected readonly highlightValues: SVGElement[][] | null;

  /**
   * Creates a new error bar trace.
   *
   * @param layer - The MAIDR layer carrying the interval data
   */
  public constructor(layer: MaidrLayer) {
    super(layer);

    this.groups = toGroups(layer.data as ErrorBarPoint[] | ErrorBarPoint[][]);
    this.points = this.groups.flat();
    this.orientation = layer.orientation ?? Orientation.VERTICAL;
    // Every section earns its row by having been drawn, the estimate no
    // differently from the bounds. A band with two bounds and nothing between
    // them -- Highcharts' `arearange`, `geom_ribbon`, `fill_between` without
    // a centre line -- then walks `lower` then `upper` and is pitched by its
    // own bounds, which are positions the chart actually drew. The estimate
    // used to be kept unconditionally, so such a band got a `value` row of
    // `NaN`: a third of every interval announcing nothing, and a pointer
    // entering on it (#1047).
    this.sections = SECTIONS.filter(section =>
      this.points.some(point => isMeasured(magnitudeOf(point, section))),
    );

    // Rows run group-major: each group's sections are contiguous and in
    // bottom-to-top order, then the next group's. That ordering is what makes
    // the chart's own question answerable by ear -- pressing up at one
    // category walks this group's lower, value and upper and then the next
    // group's, so a reader hears directly whether one interval clears the
    // other. Interleaving by section instead (every group's lower, then every
    // group's value) would put the two ends of one interval three moves apart
    // and answer nothing.
    //
    // Crossing from a group's upper bound to the next group's lower bound is
    // a step down in value, which the shared pitch scale renders honestly as
    // a drop. The announcement names the group on every move, so the drop is
    // heard as arriving somewhere else rather than as the data falling.
    this.sectionValues = this.groups.flatMap(group =>
      this.sections.map(section =>
        group.map(point => magnitudeOf(point, section)),
      ),
    );

    const measured = this.sectionValues.flat().filter(isMeasured);
    const { min, max } = MathUtil.minMax(measured);
    this.min = min;
    this.max = max;
    this.perRowMin = this.sectionValues.map(row =>
      MathUtil.safeMin(row.filter(isMeasured)),
    );
    this.perRowMax = this.sectionValues.map(row =>
      MathUtil.safeMax(row.filter(isMeasured)),
    );

    this.hasEstimate = this.sections.includes('value');
    this.valueRow = Math.max(0, this.sections.indexOf('value'));
    this.highlightValues = this.mapToSvgElements(layer.selectors);
    // Enter on the estimate, not on whichever section happens to be last.
    // A reader arriving at a sample is asking what the value is; landing them
    // on the upper bound answers a question they have not asked yet, and does
    // it with a number that looks like the value until they move.
    this.movable = new MovableGrid<number>(this.sectionValues, {
      row: this.valueRow,
    });
  }

  /**
   * Resolves the layer's selectors to one element per sample, and each
   * section of a sample to the part of it that section is drawn as.
   *
   * A layer names one element per sample, the whip. Where that element is a
   * group of a cap, the whisker and the other cap -- as Recharts draws every
   * `<ErrorBar>` -- each bound is outlined as its own cap ({@link capsOf}),
   * so the outline moves with the announcement from one end of the interval
   * to the other. Every bound used to outline the whole whip, and so did the
   * estimate, which still does: the whisker is where it is read off. Any
   * other element is outlined whole on every section, since there is no
   * part of it that is drawn for one bound alone.
   *
   * The caps are read as the bounds' only where, across the samples, they
   * are drawn in the bounds' order on an axis growing up or to the right
   * ({@link capsInBoundOrder}). On a reversed axis, or where the samples
   * cannot tell, every sample is outlined whole, as it was before: an
   * outline on the other bound's cap would contradict the announcement.
   *
   * @param selectors - The layer's selectors, when it has any
   * @returns Elements shaped sections x samples, or null when unresolvable
   */
  private mapToSvgElements(
    selectors?: MaidrLayer['selectors'],
  ): SVGElement[][] | null {
    if (typeof selectors !== 'string' && !Array.isArray(selectors)) {
      return null;
    }

    // Resolved live first and cloned only once the count fits. A clone is
    // inserted beside its original the moment it is made, so declining after
    // cloning left every copy in the chart for `dispose()` never to reach --
    // and the next resolution matched the copies too.
    const live = typeof selectors === 'string'
      ? Svg.selectAllElements(selectors, false)
      : (selectors as string[]).flatMap(one => Svg.selectAllElements(one, false));

    if (live.length !== this.points.length) {
      return null;
    }
    const flat = live.map(element => Svg.cloneHidden(element));
    // Found on the chart's own group, whose children the copy above did not
    // change: it went in beside the group, not inside it. Caps are read only
    // for a sample whose lower bound is below its upper. A zero-width
    // interval draws both caps at one place, so neither can be told for the
    // lower bound's rather than the upper's; a missing or inverted bound
    // gives the caps no order to be read in.
    const found = live.map((element, index) => {
      const point = this.points[index];
      return magnitudeOf(point, 'lower') < magnitudeOf(point, 'upper') ? capsOf(element) : null;
    });
    const readable = capsInBoundOrder(found, this.points);
    const caps = found.map(drawn => readable && drawn !== null
      ? { lower: Svg.cloneHidden(drawn.near.element), upper: Svg.cloneHidden(drawn.far.element) }
      : null);
    // One whip per point, and the flat list runs in the same group-major
    // order the rows do -- so each group's rows take that group's slice.
    // Handing every row the whole list would light a second group's whips
    // while the cursor was in the first.
    let taken = 0;
    return this.groups.flatMap((group) => {
      const whips = flat.slice(taken, taken + group.length);
      const ends = caps.slice(taken, taken + group.length);
      taken += group.length;
      return this.sections.map((section) => {
        if (section === 'value') {
          return whips;
        }
        const bound: 'lower' | 'upper' = section;
        return whips.map((whip, index) => ends[index]?.[bound] ?? whip);
      });
    });
  }

  protected get values(): number[][] {
    return this.sectionValues;
  }

  /**
   * The category under the cursor, within the current group. `points` is a
   * flat list, which the inherited reading -- built for one list per row --
   * cannot index, and a trace that answers no x is offered rotor compare
   * modes that then do nothing and cannot keep the reader's category across
   * a layer switch.
   *
   * @returns The current category's x
   */
  public override getCurrentXValue(): XValue | null {
    return this.groups[this.groupOf(this.row)]?.[this.col]?.x ?? null;
  }

  public override moveToXValue(xValue: XValue): boolean {
    const group = this.groups[this.groupOf(this.row)] ?? [];
    const index = group.findIndex(point => point.x === xValue);
    return index !== -1 && this.moveToIndex(this.row, index);
  }

  /**
   * Whether the current group has exactly this category, the one
   * {@link moveToXValue} searches.
   *
   * @param xValue - The X a layer switch would carry
   * @returns True when the group has a category at `xValue`
   */
  public override hasXValue(xValue: XValue): boolean {
    return (this.groups[this.groupOf(this.row)] ?? []).some(point => point.x === xValue);
  }

  public override moveToNextCompareValue(
    direction: 'left' | 'right',
    type: 'lower' | 'higher',
  ): boolean {
    return this.compareSearchAlongRow(this.sectionValues[this.row] ?? [], direction, type);
  }

  /**
   * A horizontal forest plot or error bar chart draws its samples down the
   * page, so Up and Down move between them and Left and Right along each
   * interval, from its lower bound through the estimate to its upper bound.
   * See {@link AbstractTrace.categoriesRunDown}.
   *
   * @returns True for a horizontal layer
   */
  protected override get categoriesRunDown(): boolean {
    return this.orientation === Orientation.HORIZONTAL;
  }

  protected get dimension(): Dimension {
    // Orientation-independent, matching `Candlestick.dimension`: the sections
    // are the rows and the samples the columns in BOTH orientations, so rows
    // must always be the section count -- times the group count, since each
    // group contributes its own sections. On a chart drawn on its side the
    // keys turn instead (`categoriesRunDown`).
    // `AutoplayState` is keyed by direction, so conditioning this on
    // orientation mis-paces autoplay and mis-clamps the `isMovable` bounds.
    //
    // Columns come from the current row rather than from the whole point
    // count, which is the same rule `LineTrace.dimension` follows: with
    // groups the flattened total is groups times samples, and using it would
    // let the cursor walk off the end of every row.
    return {
      rows: this.sectionValues.length,
      cols: this.sectionValues[this.row]?.length ?? 0,
    };
  }

  protected get audio(): AudioState {
    const isHorizontal = this.orientation === Orientation.HORIZONTAL;
    // The grid's two counts: a row per section (of every group), and a column
    // per sample of the current row's group -- the count `dimension` gives.
    const sections = this.sectionValues.length;
    const samples = this.sectionValues[this.row]?.length ?? 0;
    return {
      freq: {
        // One scale across every section, not per row: the bounds and the
        // estimate are the same quantity on the same axis, so a bound has to
        // sound higher than the estimate it sits above. Per-row scaling would
        // put them at the same pitch and erase the interval by ear.
        min: this.min,
        max: this.max,
        raw: this.sectionValues[this.row][this.col],
      },
      panning: {
        // The grid stays sections-by-samples whichever way the chart is
        // drawn, so panning has to swap here instead: stereo position tracks
        // where a point sits on screen, and on a horizontal chart the samples
        // run down the page and the sections across it. The counts swap with
        // the indices. Swapping the indices alone read a section against the
        // number of samples, so on a forest of five studies the lower bound,
        // the estimate and the upper bound sounded hard left, half left and
        // centre, and nothing to the right.
        x: isHorizontal ? this.row : this.col,
        y: isHorizontal ? this.col : this.row,
        rows: isHorizontal ? samples : sections,
        cols: isHorizontal ? sections : samples,
      },
    };
  }

  protected get braille(): BrailleState {
    return {
      empty: false,
      id: this.id,
      values: this.sectionValues,
      min: this.perRowMin,
      max: this.perRowMax,
      row: this.row,
      col: this.col,
    };
  }

  /** Which group a grid row belongs to. */
  private groupOf(row: number): number {
    return Math.floor(row / this.sections.length);
  }

  /** Which of the three magnitudes a grid row reads. */
  private sectionOf(row: number): Section {
    return this.sections[row % this.sections.length];
  }

  /**
   * The row carrying one group's estimates.
   *
   * {@link ErrorBarTrace.valueRow} is this for the first group and wrong for
   * every other, since rows are group-major. Anything resolving to "the
   * estimate row" on a grouped chart has to ask which group first, or it
   * lands on the first group's reading of a target that named another's.
   */
  private valueRowOf(group: number): number {
    return group * this.sections.length + this.valueRow;
  }

  /** Human-readable name of a group, for a label that has to distinguish one. */
  private groupNameAt(group: number): string | undefined {
    if (this.groups.length < 2) {
      return undefined;
    }
    const authored = this.groups[group]?.[0]?.z;
    return authored === undefined || authored === null || authored === ''
      ? t('model.fallbackNumbered', { noun: t('model.nounGroup'), index: group + 1 })
      : String(authored);
  }

  /**
   * Label and name of the group the cursor is in, or `undefined`.
   *
   * Undefined on a chart that draws one group, and on one whose producer
   * named no groups: a single unnamed series has nothing to disambiguate, and
   * announcing "Group is Error bar 1" on every move would be noise in place
   * of a reading. The same rule {@link LineTrace} applies to its series.
   */
  private get currentGroup(): { label: string; value: string } | undefined {
    if (this.groups.length < 2) {
      return undefined;
    }
    const authored = this.groups[this.groupOf(this.row)]?.[0]?.z;
    if (authored === undefined || authored === null || authored === '') {
      return undefined;
    }
    return {
      label: named(this.layer.axes?.z?.label, t('model.nounGroup')),
      value: String(authored),
    };
  }

  protected get text(): TextState {
    const point = this.groups[this.groupOf(this.row)]?.[this.col];
    const section = this.sectionOf(this.row);
    const isHorizontal = this.orientation === Orientation.HORIZONTAL;
    const group = this.currentGroup;

    if (point === undefined) {
      return {
        main: { label: isHorizontal ? this.yAxis : this.xAxis, value: '' },
        cross: { label: isHorizontal ? this.xAxis : this.yAxis, value: '' },
        section: t(SECTION_LABEL[section]),
        mainAxis: isHorizontal ? 'y' : 'x',
        crossAxis: isHorizontal ? 'x' : 'y',
      };
    }

    return {
      main: { label: isHorizontal ? this.yAxis : this.xAxis, value: point.x },
      cross: {
        label: isHorizontal ? this.xAxis : this.yAxis,
        value: this.sectionValues[this.row][this.col],
      },
      // The same field the box plot and the candlestick use to say which of a
      // point's several magnitudes is being read. Without it "3.8" and "4.6"
      // at one x are indistinguishable from two samples.
      section: t(SECTION_LABEL[section]),
      // Which real axis each value came from, so the formatter service picks
      // the right per-axis format. It defaults to x/y when absent, which is
      // silently wrong for a horizontal layer whose two axes format
      // differently — a currency estimate would be announced as a bare
      // number, and the category as currency.
      mainAxis: isHorizontal ? 'y' : 'x',
      crossAxis: isHorizontal ? 'x' : 'y',
      // Which group this estimate belongs to, on a chart that draws more than
      // one. Without it the two intervals at one category are two readings of
      // the same name, and a reader has only emission order to tell them
      // apart -- which nothing states (#942).
      ...(group !== undefined && { z: group }),
    };
  }

  public get description(): DescriptionState {
    const widths = this.points
      .map(intervalWidth)
      .filter(isMeasured)
      .map(withoutFloatNoise);

    const stats: DescriptionState['stats'] = [
      { label: t('model.statNumberOfPoints'), value: this.points.length },
      // `minMax` answers Infinity and -Infinity for a layer with nothing
      // measured -- a `data: []` layer, or one whose points carry no
      // magnitude at all -- and the dialog speaks those as words rather than
      // blanking them: "Min value is infinity" about a chart that drew
      // nothing. `missing` is what the rest of the library says here.
      { label: t('model.statMinValue'), value: isMeasured(this.min) ? this.min : missingText() },
      { label: t('model.statMaxValue'), value: isMeasured(this.max) ? this.max : missingText() },
    ];

    // Reported only where the chart draws a bound as well. The pair above
    // spans those too, which is the extent the chart was drawn over, so the
    // estimates alone are a different number -- and the one this trace calls
    // "value" on every move, so a reader who has been navigating hears
    // `Max value` as "the largest estimate", which on any asymmetric chart it
    // is not. It is also what the extrema rank over, so this is the range a
    // jump to the maximum lands inside. On a chart of bare estimates the two
    // readings are the same numbers, and the third line only repeats them.
    if (this.hasEstimate && this.sections.length > 1) {
      const estimates = this.groups
        .flatMap((_group, index) => this.sectionValues[this.valueRowOf(index)])
        .filter(isMeasured);
      stats.push({
        label: t('model.statEstimateRange'),
        value: MathUtil.spannedOrMissing(
          MathUtil.safeMin(estimates),
          MathUtil.safeMax(estimates),
        ),
      });
    }

    if (widths.length > 0) {
      // The width of the interval is what a reader is judging when they ask
      // whether two estimates differ, and it is not recoverable from the
      // per-section ranges above: those describe the bounds across the whole
      // chart, not the spread at any one sample.
      stats.push(
        { label: t('model.statNarrowestInterval'), value: MathUtil.safeMin(widths) },
        { label: t('model.statWidestInterval'), value: MathUtil.safeMax(widths) },
      );
    }

    // A grouped chart repeats every category once per group, so without a
    // column naming the group the table has two rows headed "a" that differ
    // only in their numbers -- the same loss the announcement would have,
    // written down. Added only when there is more than one group, so an
    // ungrouped chart's table keeps the columns it had.
    const grouped = this.groups.length > 1;
    const groupLabel = named(this.layer.axes?.z?.label, t('model.nounGroup'));
    const groupNames = this.groups.map(
      (_group, index) => this.groupNameAt(index)
        ?? t('model.fallbackNumbered', { noun: t('model.nounGroup'), index: index + 1 }),
    );

    if (grouped) {
      stats.splice(
        1,
        0,
        { label: t('model.statNumberOfGroups'), value: this.groups.length },
        // `Number of points` is the flattened total across the groups, so the
        // count alone leaves a reader knowing there are two series and six
        // samples and nothing about which series -- while the announcement
        // names one on every move. The same pair {@link LineTrace} reports.
        { label: t('model.statGroupNames'), value: groupNames.join(', ') },
      );
    }

    // The columns follow `sections` for the same reason everything else does:
    // a bound no sample carries gets no braille row, no pitch and no section
    // to navigate into, and a column of empty cells headed `Lower` reads as
    // data the export lost rather than a bound the chart never drew. A band
    // would otherwise render an empty estimate column, and a bare-estimate
    // chart two empty bound columns.
    const shows = (section: Section): boolean => this.sections.includes(section);
    // Named for the axes the announcement names, and following the same
    // orientation it does. `text` reads the category as `yAxis` on a
    // horizontal chart, so heading its column with `xAxis` there swapped the
    // two outright: the categories tabulated under the value axis's name and
    // the estimates under the category axis's, in the one surface a reader
    // opens to check what they heard.
    const isHorizontal = this.orientation === Orientation.HORIZONTAL;
    const categoryLabel = isHorizontal ? this.yAxis : this.xAxis;
    const valueLabel = isHorizontal ? this.xAxis : this.yAxis;
    const headers = [
      ...(grouped ? [groupLabel] : []),
      categoryLabel,
      ...(shows('value') ? [valueLabel] : []),
      ...(shows('lower') ? [t('model.tableLower')] : []),
      ...(shows('upper') ? [t('model.tableUpper')] : []),
    ];
    // Built from the same conditions the headers are, so the two cannot come
    // apart: the group column is the z the legend is read off, the category
    // column sits on whichever axis the announcement calls the main one, and
    // the estimate and both bounds are readings on the other.
    const groupAxis: AxisType = 'z';
    const categoryAxis: AxisType = isHorizontal ? 'y' : 'x';
    const valueAxis: AxisType = isHorizontal ? 'x' : 'y';
    const columnAxes: DescriptionState['dataTable']['columnAxes'] = [
      ...(grouped ? [groupAxis] : []),
      categoryAxis,
      ...(shows('value') ? [valueAxis] : []),
      ...(shows('lower') ? [valueAxis] : []),
      ...(shows('upper') ? [valueAxis] : []),
    ];
    const rows: (string | number)[][] = this.groups.flatMap((group, index) =>
      group.map((point) => {
        const cells: (string | number)[] = [
          point.x,
          ...(shows('value') ? [point.y ?? ''] : []),
          ...(shows('lower') ? [point.yMin ?? ''] : []),
          ...(shows('upper') ? [point.yMax ?? ''] : []),
        ];
        // Through `groupNameAt`, which is what the extrema labels ask and
        // which substitutes a name for a blank `z` as well as a missing one.
        // Read off the point instead, an authored empty string passed through
        // and left the row's own header -- the cell every other cell in the
        // row is announced against -- with nothing in it.
        return grouped ? [groupNames[index], ...cells] : cells;
      }),
    );

    return {
      chartType: this.getChartTypeLabel(),
      title: this.title,
      axes: this.getDescriptionAxes(),
      stats,
      dataTable: { headers, columnAxes, rows },
    };
  }

  /**
   * Which sections one group's extrema are ranked over.
   *
   * The estimate alone when there is one: the estimates are what a reader
   * compares across samples, so they are what "go to the extreme" means on a
   * chart that has them, and ranking the bounds alongside would mix that with
   * "which interval reaches furthest" -- a different question, and one a
   * reader could not tell they had jumped to.
   *
   * A band has no estimate, and pinning to the fallback row would rank its
   * lower bounds alone: `getExtremaTargets` then called the highest *lower*
   * bound the maximum, sending a reader to a number the trace's own stats
   * contradict, since {@link ErrorBarTrace.max} already spans both bounds.
   * So the bounds are ranked together there, and the reader is sent to the
   * highest and lowest positions the chart actually drew.
   *
   * @param group - Which group to rank
   * @returns The grid rows to rank, and the section each one reads
   */
  private extremaRowsOf(group: number): { row: number; section: Section }[] {
    if (this.hasEstimate) {
      return [{ row: this.valueRowOf(group), section: 'value' }];
    }
    return this.sections.map((section, offset) => ({
      row: group * this.sections.length + offset,
      section,
    }));
  }

  /**
   * Offers the highest and lowest reading as extrema targets.
   *
   * What counts as a reading is {@link ErrorBarTrace.extremaRowsOf}'s
   * decision: the estimates on a chart that has them, the bounds together on
   * a band that does not.
   *
   * Each target lands on the row it was found in, so a reader arriving there
   * hears that reading and can step up or down through the rest of its
   * interval — the same motion the trace exists for.
   *
   * @returns The maximum and minimum reading, when any sample carries one
   */
  public override getExtremaTargets(): ExtremaTarget[] {
    // Across every group, not just the first. A chart whose largest estimate
    // sits in a later group would otherwise offer the first group's largest
    // under the name "max", sending a reader somewhere the maximum is not --
    // and saying nothing about it.
    const measured = this.groups.flatMap((group, groupIndex) =>
      this.extremaRowsOf(groupIndex).flatMap(({ row, section }) =>
        this.sectionValues[row]
          .map((value, index) => ({ value, index, groupIndex, section }))
          .filter(({ value }) => isMeasured(value)),
      ),
    );

    if (measured.length === 0) {
      return [];
    }

    const highest = measured.reduce((a, b) => (b.value > a.value ? b : a));
    const lowest = measured.reduce((a, b) => (b.value < a.value ? b : a));

    const targets: ExtremaTarget[] = [
      this.extremaTarget(highest, 'max'),
    ];

    // One sample, or a chart where every reading is equal, has a single
    // extreme. Naming the same reading as both would report a spread the
    // chart does not have. Compared on all three coordinates: two groups can
    // share a column index without being the same reading, and on a band one
    // sample's two bounds share both index and group while being the two ends
    // of the spread this is reporting.
    if (
      lowest.index !== highest.index
      || lowest.groupIndex !== highest.groupIndex
      || lowest.section !== highest.section
    ) {
      targets.push(this.extremaTarget(lowest, 'min'));
    }

    return targets;
  }

  /**
   * Builds one extrema target from a located reading.
   *
   * The group's name joins the label on a grouped chart, because the groups
   * share their category names: "Max value at c" alone does not say which
   * series it means, and the menu offering it is read without the chart in
   * view.
   *
   * The section names itself too. On a chart with estimates that is the word
   * "value" and the label is what it always was; on a band it is "upper
   * bound" or "lower bound", which is the difference between "Max upper bound
   * at feb" and a menu entry claiming a band has a value.
   *
   * @param found - Where the reading was located
   * @param found.value - The reading itself
   * @param found.index - Its column within its group
   * @param found.groupIndex - Which group it belongs to
   * @param found.section - Which section of the interval it is
   * @param type - Whether it is the maximum or the minimum
   * @returns The target a reader can navigate to
   */
  private extremaTarget(
    found: {
      value: number;
      index: number;
      groupIndex: number;
      section: Section;
    },
    type: 'max' | 'min',
  ): ExtremaTarget {
    const point = this.groups[found.groupIndex][found.index];
    const group = this.groupNameAt(found.groupIndex);
    const where = group === undefined
      ? `${point.x}`
      : t('model.errorBarWhere', { x: point.x, group });
    const what = t(SECTION_LABEL[found.section]);

    return {
      ...extremumAt(
        t(type === 'max' ? 'model.extremaMaxSection' : 'model.extremaMinSection', { section: what }),
        where,
      ),
      value: found.value,
      pointIndex: found.index,
      groupIndex: found.groupIndex,
      segment: found.section,
      type,
      navigationType: 'point',
      xValue: point.x,
    };
  }

  /**
   * Moves the cursor to a chosen extrema target, on the row it was found on.
   *
   * @param target - The extrema target to navigate to
   */
  public override navigateToExtrema(target: ExtremaTarget): void {
    // The target's own group, not the first: landing on the first group's
    // estimate row would announce a different series' value at the category
    // the target named, which reads as the extreme without being it.
    //
    // And its own section, not the estimate's: a band's maximum is an upper
    // bound, and sending the reader to the fallback row would announce that
    // sample's lower bound under the name "max".
    const offset = this.sections.indexOf(target.segment as Section);
    const section = offset === -1 ? this.valueRow : offset;
    this.row = (target.groupIndex ?? 0) * this.sections.length + section;
    this.col = target.pointIndex;
    this.finalizeNavigation();
  }

  /**
   * Finds the sample whose drawn element is nearest a pointer position.
   *
   * Resolves to the estimate's row rather than to whichever bound happens to
   * be closest: a pointer lands on the whip as a whole, and the estimate is
   * the magnitude a reader arriving there is asking for.
   *
   * @param x - Viewport x of the pointer
   * @param y - Viewport y of the pointer
   * @returns The nearest sample, or null when nothing is resolvable
   */
  protected findNearestPoint(x: number, y: number): NearestPoint | null {
    if (!this.highlightValues) {
      return null;
    }

    let nearest: NearestPoint | null = null;
    let nearestDistance = Number.POSITIVE_INFINITY;

    // Every group's whips, not only the first's. A pointer landing on a
    // second group's whip would otherwise be matched against the first
    // group's elements and resolve to a sample the reader did not click --
    // at the same category, so the announcement looks right.
    for (let groupIndex = 0; groupIndex < this.groups.length; groupIndex++) {
      const elements = this.highlightValues[this.valueRowOf(groupIndex)];
      if (!elements || elements.length === 0) {
        continue;
      }

      for (let col = 0; col < elements.length; col++) {
        const box = elements[col].getBoundingClientRect();
        const centerX = box.left + box.width / 2;
        const centerY = box.top + box.height / 2;
        const distance = (centerX - x) ** 2 + (centerY - y) ** 2;
        if (distance < nearestDistance) {
          nearestDistance = distance;
          nearest = {
            element: elements[col],
            row: this.valueRowOf(groupIndex),
            col,
            centerX,
            centerY,
          };
        }
      }
    }

    return nearest;
  }

  /**
   * Every sample, as the `o` list offers them: by its estimate, or by how
   * wide its interval is. Choosing one keeps the bound or the estimate the
   * reader is on.
   *
   * @returns The list, or null for fewer than two samples
   */
  public override getObjectList(): ChartObjectList | null {
    const count = this.sections.length;
    if (count === 0) {
      return null;
    }
    const isHorizontal = this.orientation === Orientation.HORIZONTAL;
    const nameOf = this.axisNamer(isHorizontal ? 'y' : 'x');
    const axis = isHorizontal ? 'x' as const : 'y' as const;
    const valueOf = this.axisNamer(axis);
    const label = isHorizontal ? this.xAxis : this.yAxis;
    const section = this.isInitialEntry ? this.valueRow : this.row % count;
    const listing = this.listing();
    const groupLabel = named(this.layer.axes?.z?.label, t('model.nounGroup'));

    return buildObjectList({
      count: listing.count,
      items: this.groups.flatMap((group, at) => {
        const groupName = this.groupNameAt(at);
        return group.map((point, col) => {
          const low = magnitudeOf(point, 'lower');
          const high = magnitudeOf(point, 'upper');
          const name = nameOf(point.x);
          return {
            label: groupName === undefined ? name : t('model.ganttLabelled', { name, label: groupName }),
            row: at * count + section,
            col,
            ...(this.hasEstimate ? { value: { label, value: magnitudeOf(point, 'value'), axis } } : {}),
            ...(isMeasured(low) && isMeasured(high)
              ? { detail: t('model.spanRange', { min: valueOf(low), max: valueOf(high) }) }
              : {}),
            groups: [`group:${at}`, ...listing.groupsOf(point)],
            point,
          };
        });
      }),
      measures: [
        valueMeasure(label),
        { id: 'width', label: t('model.objectMeasureIntervalWidth'), axis, of: ({ point }) => intervalWidth(point) },
        ...listing.measures,
      ],
      filters: [
        ...listing.filters,
        ...this.groups.map((_, at) => sharedFilter(`group:${at}`, groupLabel, this.groupNameAt(at) ?? '')),
      ],
    });
  }

  /**
   * What a chart drawn with intervals adds to the list of its samples.
   *
   * @returns Its word for them, its further orders, and its filters with the
   *   ones a sample belongs to
   */
  protected listing(): IntervalListing {
    return {
      count: counter('model.objectIntervalsOne', 'model.objectIntervalsMany'),
      measures: [],
      filters: [],
      groupsOf: () => [],
    };
  }
}
