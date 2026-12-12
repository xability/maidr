import type { ExtremaTarget } from '@type/extrema';
import type { MaidrLayer, PiePoint } from '@type/grammar';
import type { Movable } from '@type/movable';
import type { ChartObject, ChartObjectList, ObjectMeasure, ObjectSortOption } from '@type/objectList';
import type {
  AudioState,
  BrailleState,
  DescriptionState,
  TextState,
  TraceEmptyState,
  TraceState,
} from '@type/state';
import type { Dimension, NearestPoint } from './abstract';
import { PieDirection } from '@type/grammar';
import { defaultFormat, percentText } from '@util/format';
import { t } from '@util/i18n';
import { MathUtil } from '@util/math';
import {
  chartOrderSort,
  counter,
  measureSort,
  measureVaries,
  nameSort,
  occurrenceKeys,
  offerFilters,
} from '@util/objectList';
import { selectorString } from '@util/selectors';
import { Svg } from '@util/svg';
import { AbstractTrace } from './abstract';
import { isMeasured, toBarValue } from './bar';
import { extremumAt } from './extremaTarget';
import { MovableGrid } from './movable';

/** The object list's one measure, a slice's share of the circle, by id. */
const SHARE_MEASURE = 'share';

/** The object list's filter for the slices with no value, by id. */
const NO_DATA = 'no-data';

/**
 * Label the percentage rides under in text and in the data table.
 *
 * @returns The label in the active language
 */
function percentageLabel(): string {
  return t('model.asidePercentage');
}

/**
 * How a gap is named wherever a slice has no measurement to report.
 *
 * @returns The word for a value that is not there
 */
function missingText(): string {
  return t('common.missing');
}

/**
 * Formats one slice's share of the whole.
 *
 * A gap has no share to report, so it reads the way its value does. A total of
 * zero has no share to divide by either: `0 / 0` is `NaN`, and "NaN percent" is
 * the one thing this must never announce. It reports an exact zero rather than
 * the one-decimal form used for real ratios, because nothing was rounded to
 * get there.
 *
 * The share is of the circle **as drawn**, so it divides by the sum of the
 * absolute values rather than the signed total. That is the span a producer
 * lays a pie out over: ggplot2 gives `c(60, -40, 30)` a range of 130, which is
 * `60 + 40 + 30`, and draws the wedges at 46.2%, 30.8% and 23.1% of the
 * circle. Dividing by the signed total (50) would announce shares no slice
 * occupies and that sum to 260%.
 *
 * With no negatives the two bases are the same number, so every existing pie
 * reports exactly what it reported before.
 *
 * @param value - The slice's value, `NaN` when it is a gap
 * @param basis - The sum of the absolute values of every measured slice
 * @returns The percentage as display text, e.g. `33.3%`
 */
function toPercentage(value: number, basis: number): string {
  if (!isMeasured(value)) {
    return missingText();
  }
  if (basis === 0) {
    return percentText(0, 0);
  }
  return percentText((Math.abs(value) / basis) * 100, 1);
}

/**
 * One slice's share of the whole, as the number the object list sorts by.
 *
 * The fraction {@link toPercentage} writes out, of the circle as drawn: a
 * negative slice occupies its magnitude of the dial, and a pie of zeroes has
 * every slice at an exact nothing rather than at `0 / 0`.
 *
 * @param value - The slice's value, `NaN` when it is a gap
 * @param basis - The sum of the absolute values of every measured slice
 * @returns The share, from 0 to 1, or `NaN` for a gap
 */
function toShare(value: number, basis: number): number {
  if (!isMeasured(value)) {
    return Number.NaN;
  }
  return basis === 0 ? 0 : Math.abs(value) / basis;
}

/**
 * Normalizes a layer's start angle to `[0, 360)` degrees clockwise from
 * 12 o'clock.
 *
 * A producer may write `-90` for 9 o'clock or `450` for 3; both are the same
 * point on the dial, and a missing or unusable value is the top.
 *
 * @param startAngle - The layer's `startAngle`, as declared
 * @returns The same point on the dial, in `[0, 360)`
 */
function toStartAngle(startAngle: number | undefined): number {
  if (startAngle === undefined || !Number.isFinite(startAngle)) {
    return 0;
  }
  return ((startAngle % 360) + 360) % 360;
}

/**
 * Where each slice sits on the dial, in radians clockwise from 12 o'clock.
 *
 * The angle a slice occupies is its share of the circle, so the midpoint of
 * slice *i* is the start angle plus everything before it plus half of itself.
 * The slices are taken in walking order, which the trace has already made
 * clockwise (see {@link PieTrace}), so the sweep from the start is clockwise
 * whichever way the producer drew the pie.
 *
 * The start is the layer's {@link MaidrLayer.startAngle}, 12 o'clock when it
 * declares none. That default is a convention rather than a fact about any
 * producer: ggplot2's `coord_polar`, amCharts, AnyChart, Chart.js and plotly
 * do start at the top, but matplotlib and base R's `pie()` start at 3
 * o'clock, and each of those says so through the grammar (#780).
 *
 * A gap occupies no angle, having contributed nothing to the basis. It still
 * gets a midpoint — wherever the sweep has reached — so panning it is
 * meaningful rather than `NaN`.
 *
 * @param values - Every slice's value in walking order, `NaN` for a gap
 * @param basis - The sum of the absolute values of the measured slices
 * @param startDegrees - Where the first slice begins, degrees clockwise from 12
 * @returns One angle per slice, in the same order
 */
function toMidAngles(values: readonly number[], basis: number, startDegrees: number): number[] {
  const start = (startDegrees / 360) * 2 * Math.PI;
  if (basis === 0) {
    // Nothing is drawn, so every slice sits at the start and pans from there.
    return values.map(() => start);
  }
  let swept = 0;
  return values.map((value) => {
    const share = isMeasured(value) ? Math.abs(value) / basis : 0;
    const mid = swept + share / 2;
    swept += share;
    return start + mid * 2 * Math.PI;
  });
}

/**
 * Whether a screen-space point falls inside an element's filled geometry.
 *
 * `isPointInFill` works in the element's own user space, so the point has to be
 * pushed back through the screen transform first. Both that transform and the
 * method itself are absent on a non-geometry element (a producer whose selector
 * resolves to the `<g>` wrapping each wedge) and in non-rendering environments;
 * there the slice simply cannot be hit-tested, which costs pointer guidance and
 * nothing else.
 *
 * @param element - The candidate wedge
 * @param x - Screen-space x position of the pointer
 * @param y - Screen-space y position of the pointer
 * @returns True when the pointer is inside the wedge
 */
function containsScreenPoint(element: SVGElement, x: number, y: number): boolean {
  const geometry = element as SVGGeometryElement;
  if (
    typeof geometry.isPointInFill !== 'function'
    || typeof geometry.getScreenCTM !== 'function'
  ) {
    return false;
  }

  const screenToUser = geometry.getScreenCTM()?.inverse();
  if (!screenToUser) {
    return false;
  }

  return geometry.isPointInFill(new DOMPoint(x, y).matrixTransform(screenToUser));
}

/**
 * A pie chart: N slices stepped through one at a time, left and right.
 *
 * They are one row to navigate and a circle to listen to — the pan follows
 * each slice around the dial rather than along the row, so a sweep goes out
 * and comes back.
 *
 * **Right moves clockwise.** The row is walked in the order the slices sit
 * round the dial the way a clock hand goes, from the layer's `startAngle`.
 * A producer whose library drew the slices the other way round declares
 * `direction: 'counterclockwise'`, and the row is then `data` reversed: the
 * slice drawn last is the first one clockwise from the start. The highlight
 * elements are reversed with it, so element k is still slice k of the walk,
 * and the description's table lists the slices in walking order. Nothing
 * about the payload changes; only which slice is "next".
 *
 * Extends {@link AbstractTrace} directly rather than `AbstractBarPlot`, which
 * bakes an orientation into its bar values, audio panning, text axes and
 * description. A pie has no orientation — its slices are arranged around a
 * circle, not along an axis — so every one of those derived values would have
 * to be undone again here.
 *
 * The slices are wrapped in a single row so {@link MovableGrid} navigates
 * them: with one row, up and down are out of bounds by its own bounds checks,
 * which is exactly the navigation a pie wants.
 */
export class PieTrace extends AbstractTrace {
  protected readonly movable: Movable;

  protected readonly points: PiePoint[][];
  protected readonly highlightValues: SVGElement[][] | null;

  /** Slice magnitudes, in the same single-row shape as {@link points}. */
  private readonly sliceValues: number[][];
  private readonly min: number;
  private readonly max: number;
  private readonly total: number;
  private readonly shareBasis: number;
  private readonly hasNegative: boolean;
  /** Where the first slice of the walk begins, degrees clockwise from 12. */
  private readonly startAngle: number;
  /** Whether the walk runs through `data` backwards; see the class note. */
  private readonly walksReversed: boolean;
  /** Each slice's angular midpoint, radians clockwise from 12 o'clock. */
  private readonly midAngles: number[];

  protected readonly supportsExtrema = true;

  /**
   * Constructs a new PieTrace instance.
   * @param layer - The MAIDR layer configuration
   */
  public constructor(layer: MaidrLayer) {
    super(layer);

    this.startAngle = toStartAngle(layer.startAngle);
    this.walksReversed = layer.direction === PieDirection.COUNTERCLOCKWISE;

    // The walk is clockwise from the start, whichever way the pie was drawn.
    // A counterclockwise ring runs from the start back round to it, so its
    // last-drawn slice is the first one clockwise from the same point: the
    // reversed row starts where the drawn one did and goes the other way.
    const drawn = layer.data as PiePoint[];
    this.points = [this.walksReversed ? [...drawn].reverse() : drawn];

    // `toBarValue` and not a pie-specific reader: a negative slice keeps its
    // sign, and once it does the two are the same function. It used to be read
    // as a gap, on the grounds that a negative is not meaningful in a pie --
    // but the producer that emits one draws it. `geom_col` + `coord_polar` is
    // a stacked bar bent into a circle, where a value below the baseline is
    // ordinary, and it lays `c(60, -40, 30)` out as three wedges. Calling the
    // middle one missing left a screen-reader user hearing two slices where a
    // sighted reader sees three, with no figure in common (#771).
    const values = this.points[0].map(point => toBarValue(point.y));
    this.sliceValues = [values];

    // A gap is not a measurement, so it must take part in neither the range
    // every slice's pitch is scaled against nor the total the percentages are
    // shares of — a missing slice that silently counted as zero would still
    // shrink every other slice's reported share.
    const measured = values.filter(isMeasured);
    this.min = MathUtil.safeMin(measured);
    this.max = MathUtil.safeMax(measured);
    this.total = measured.reduce((sum, value) => sum + value, 0);
    // What the circle is divided into, which is not the total once a slice is
    // negative: the wedge for -40 occupies 40 of the circle, not -40 of it.
    this.shareBasis = measured.reduce((sum, value) => sum + Math.abs(value), 0);
    this.hasNegative = measured.some(value => value < 0);

    // Derived once here, not per state read: the state getters are called on
    // every navigation step (and again by getStateAt for monitor mode), and
    // they must stay cheap and side-effect free. The percentages are written
    // when read instead (see percentageAt), in the language of the reading.
    this.midAngles = toMidAngles(values, this.shareBasis, this.startAngle);

    // Through `selectorString`, so the list r-maidr 0.5.0's first builds put
    // the pie's one selector in is read as that selector rather than as
    // nothing.
    this.highlightValues = this.mapToSvgElements(selectorString(layer));
    this.movable = new MovableGrid<PiePoint>(this.points);
  }

  /**
   * A slice's share of the whole as display text, written in the language
   * MAIDR speaks when it is read: `12.5%` in English, `12,5%` in German.
   *
   * @param col - The slice
   * @returns The share, or the missing-value word for a slice the pie does
   *   not have
   */
  private percentageAt(col: number): string {
    return toPercentage(this.sliceValues[0]?.[col] ?? Number.NaN, this.shareBasis);
  }

  /**
   * Cleans up pie resources.
   *
   * {@link sliceValues} is deliberately left alone: {@link dimension} reads it,
   * and a disposed trace can still be asked for an out-of-bounds state.
   */
  public override dispose(): void {
    this.points.length = 0;

    super.dispose();
  }

  /**
   * The trace state, with where the dial starts alongside it.
   *
   * The position announcement places a slice on the dial from the slice
   * magnitudes it already reads out of the braille row; the one thing it
   * cannot derive from those is where the first slice begins.
   */
  public override get state(): TraceState {
    const state = super.state;
    if (state.empty) {
      return state;
    }
    return { ...state, startAngle: this.startAngle };
  }

  protected get audio(): AudioState {
    // Pitch maps the raw magnitude, not the percentage. The two are a monotone
    // rescale of each other, so the pitch ordering is identical either way, and
    // the raw value keeps audio agreeing with braille and the reported stats.
    //
    // The pan follows the slice around the dial rather than its index. Panning
    // by index is what a bar chart does -- hard left to hard right, a straight
    // line -- and it made a pie sound like one. `AudioService` reads the pan as
    // `interpolate(x, 0, cols - 1, -1, 1)`, so `cols: 2` makes the mapping
    // `2x - 1` and `x = (sin θ + 1) / 2` lands the pan on `sin θ` exactly:
    // 12 o'clock centre, 3 o'clock hard right, 6 o'clock centre again, 9
    // o'clock hard left. Sweeping the slices now goes out and comes back,
    // which is what distinguishes a circle from a row.
    return {
      freq: {
        min: this.min,
        max: this.max,
        raw: this.sliceValues[this.row][this.col],
      },
      panning: this.panningAt(this.midAngles[this.col]),
    };
  }

  /**
   * The boundary tone sounds where the slice the reader stopped at sounds:
   * Up and Down, which a single row refuses, Left before the first slice,
   * Right past the last, and a layer switch on a figure with one layer.
   *
   * The base pans it by the slice's index across the row, the mapping the
   * slice's own tone rejects: the first slice of a pie starting at 12 o'clock
   * sits right of centre and chimed hard left, and the last, left of centre,
   * chimed hard right.
   *
   * @returns The empty trace state, panned to the cursor's slice
   */
  protected override get outOfBoundsState(): TraceEmptyState {
    const angle = this.midAngles[this.col];
    if (angle === undefined) {
      // A pie with no slices has no angle to pan to.
      return super.outOfBoundsState;
    }
    return {
      empty: true,
      type: 'trace',
      traceType: this.type,
      audio: this.panningAt(angle),
    };
  }

  /**
   * Where a slice sits in the stereo field, from its midpoint on the dial.
   *
   * @param angle - The slice's mid-angle, radians clockwise from 12 o'clock
   * @returns The panning, `sin θ` expressed through `x` and `cols: 2`
   */
  private panningAt(angle: number): AudioState['panning'] {
    const pan = Math.sin(angle);
    return {
      x: (pan + 1) / 2,
      y: 0,
      rows: 1,
      cols: 2,
    };
  }

  protected get braille(): BrailleState {
    // The bar encoding, over a single row: each cell's height is the slice's
    // magnitude within the range of the pie's slices.
    return {
      empty: false,
      id: this.id,
      values: this.sliceValues,
      min: [this.min],
      max: [this.max],
      row: this.row,
      col: this.col,
    };
  }

  protected get text(): TextState {
    const point = this.points[this.row][this.col];

    // The percentage rides the optional z slot, which the text service renders
    // as ", Percentage is 33.3%" after the label and the value.
    return {
      main: { label: this.xAxis, value: point.x },
      cross: { label: this.yAxis, value: this.sliceValues[this.row][this.col] },
      z: { label: percentageLabel(), value: this.percentageAt(this.col) },
      mainAxis: 'x',
      crossAxis: 'y',
    };
  }

  /**
   * Gets the description state for the pie trace.
   * @returns The description state containing chart metadata and data table
   */
  public get description(): DescriptionState {
    // A pie of nothing but gaps has no range and nothing to add up, and
    // safeMin/safeMax answer an empty set with ±Infinity. Report all three the
    // way every other modality reports an absent value, rather than announcing
    // an infinity or a total of zero that was never measured.
    const hasMeasured = isMeasured(this.min);
    const stats: DescriptionState['stats'] = [
      { label: t('model.statNumberOfSlices'), value: this.points[0].length },
      { label: t('model.statMinValue'), value: hasMeasured ? this.min : missingText() },
      { label: t('model.statMaxValue'), value: hasMeasured ? this.max : missingText() },
      { label: t('model.statTotal'), value: hasMeasured ? this.total : missingText() },
    ];

    if (hasMeasured) {
      // Which slice is biggest is the question a pie is drawn to answer at a
      // glance, and `Max value: 50` says a slice measures 50 without saying
      // which one. [ and ] jump to them, but only a reader who asks; the
      // summary names them to everyone who opens it, rather than leaving a
      // reader to walk all N slices holding a running maximum in their head.
      const measured = this.sliceValues[0]
        .map((value, col) => ({ col, value }))
        .filter(entry => isMeasured(entry.value));
      const largest = measured.reduce((a, b) => (b.value > a.value ? b : a));
      const smallest = measured.reduce((a, b) => (b.value < a.value ? b : a));

      stats.push({ label: t('model.statLargestSlice'), value: this.sliceSummary(largest.col) });
      // One measured slice, or a pie whose slices are all equal, has a single
      // extreme; naming the same slice twice would report a spread it has not
      // got.
      if (smallest.col !== largest.col) {
        stats.push({ label: t('model.statSmallestSlice'), value: this.sliceSummary(smallest.col) });
      }
    }

    // A gap is one of the slices the chart draws but none of the arithmetic
    // above it: `[30, null, 20]` reported three slices and a total of 50, two
    // facts a reader could not reconcile without walking the table. It also
    // rebases every percentage, the share basis excluding what was never
    // measured, so 30 reads as 60% of a pie the reader believes has three
    // slices.
    const gaps = this.sliceValues[0].filter(value => !isMeasured(value)).length;
    if (gaps > 0) {
      stats.push({ label: t('model.statSlicesWithNoValue'), value: gaps });
    }

    // Said here rather than on every move, and here rather than in the cue for
    // entering a subplot: a single-panel pie is never entered from a lobby, so
    // a caveat placed there would be heard only in multi-panel figures. This
    // is the one summary every layout can reach, on `d`.
    if (this.hasNegative) {
      stats.push({
        label: t('model.statNote'),
        value: t('model.pieNegativeNote', { basis: defaultFormat(this.shareBasis) }),
      });
    }

    const headers = [this.xAxis, this.yAxis, percentageLabel()];
    // A gap is spelled out rather than left as the NaN the dialog would blank:
    // a blank cell and a cell nobody filled in read the same way to a screen
    // reader walking the table, and the percentage column has to say something
    // in any case.
    const rows: (string | number)[][] = this.points[0].map((point, col) => [
      point.x,
      isMeasured(this.sliceValues[0][col]) ? this.sliceValues[0][col] : missingText(),
      this.percentageAt(col),
    ]);

    // The label column sits on x and the magnitude on y, the two axes the
    // announcement already speaks a slice through. The share is divided out of
    // the basis here, so the layer declared no axis for it -- and a pie that
    // formats its magnitudes as currency must not print "$33.3%" over one.
    const columnAxes: DescriptionState['dataTable']['columnAxes'] = ['x', 'y', undefined];

    return {
      chartType: this.getChartTypeLabel(),
      title: this.title,
      axes: this.getDescriptionAxes(),
      stats,
      dataTable: { headers, columnAxes, rows },
    };
  }

  /**
   * How one slice reads when the summary names it.
   *
   * Label, magnitude and share together, the way every named extreme in this
   * family is formatted -- a share being the thing a pie is read for, and the
   * one number a reader cannot recover from the magnitude alone without the
   * basis in front of them.
   *
   * @param col - Which slice
   * @returns The slice as display text, e.g. `Bananas, 50 (50.0%)`
   */
  private sliceSummary(col: number): string {
    const value = this.sliceValues[0][col];
    return t('model.pieSliceSummary', {
      name: this.points[0][col].x,
      value: defaultFormat(value),
      share: this.percentageAt(col),
    });
  }

  /**
   * Every slice of the pie, as the `o` list offers them.
   *
   * Clockwise from the start, the order the arrows walk -- on a pie drawn the
   * other way round as well, whose walk is already turned to run clockwise.
   * The list adds the comparison a pie is drawn for, its slices largest share
   * first, which a reader walking the dial has to assemble by holding every
   * slice in mind; and the alphabet, for finding one slice by name. A slice
   * with no value is still listed, since the chart names it, and gathered
   * under "No data".
   *
   * @returns The list, or null when the pie has no slices
   */
  public override getObjectList(): ChartObjectList | null {
    // Read through `points[0]`, which `dispose` empties, so a disposed pie
    // lists nothing rather than throwing.
    const slices = this.points[0];
    if (slices === undefined || slices.length === 0) {
      return null;
    }

    // Counted in the order the slices were authored, which a counterclockwise
    // pie walks backwards: two slices of one name keep their keys whichever
    // way the producer declares the pie runs.
    const keyOf = occurrenceKeys();
    const last = slices.length - 1;
    const keys: string[] = [];
    for (let source = 0; source <= last; source++) {
      const col = this.walksReversed ? last - source : source;
      keys[col] = keyOf(String(slices[col].x));
    }

    const objects = slices.map((point, col): ChartObject => {
      const value = this.sliceValues[0][col];
      const measured = isMeasured(value);
      return {
        key: keys[col],
        label: String(point.x),
        ...(measured ? { value: { label: this.yAxis, value, axis: 'y' } } : {}),
        detail: t('dialogs.objectDetail', {
          label: percentageLabel(),
          value: this.percentageAt(col),
        }),
        row: 0,
        col,
        measures: { [SHARE_MEASURE]: toShare(value, this.shareBasis) },
        groups: measured ? [] : [NO_DATA],
      };
    });

    const share: ObjectMeasure = { id: SHARE_MEASURE, label: percentageLabel(), spoken: true };
    const sorts: ObjectSortOption[] = [chartOrderSort(t('model.objectOrderClockwise'))];
    if (measureVaries(objects, SHARE_MEASURE)) {
      sorts.push(measureSort(share, 'descending'), measureSort(share, 'ascending'));
    }
    sorts.push(nameSort());

    return {
      title: t('model.objectsSlices'),
      count: counter('model.objectSlicesOne', 'model.objectSlicesMany'),
      objects,
      measures: [share],
      sorts,
      filters: offerFilters(objects, [{ id: NO_DATA, label: t('model.objectFilterNoData') }]),
    };
  }

  protected get dimension(): Dimension {
    return {
      rows: 1,
      cols: this.sliceValues[this.row]?.length ?? 0,
    };
  }

  protected get values(): number[][] {
    return this.sliceValues;
  }

  /**
   * Resolves the layer's selector to one SVG element per slice.
   *
   * The contract is exactly N elements in drawn order, so data index k and
   * element k are the same slice. A different count means the selector is
   * addressing something other than the wedges, and index-aligning it anyway
   * would highlight the wrong slice — better to report no highlight for this
   * layer than a confidently wrong one. The one exception is a layer that says
   * its empty slices draw no wedge; see {@link alignWithDrawnSlices}.
   *
   * The elements are turned round with the data when the walk is reversed,
   * so element k of the row is slice k of the walk either way.
   *
   * @param selector - The layer's CSS selector, when it declares one
   * @returns The single row of wedge elements, or null when unresolvable
   */
  private mapToSvgElements(selector?: string): SVGElement[][] | null {
    if (!selector) {
      return null;
    }

    const wedges = Svg.selectAllElements(selector);
    const drawn = wedges.length === this.points[0].length
      ? wedges
      : this.alignWithDrawnSlices(wedges);
    if (drawn === null) {
      // Discard the just-inserted hidden clones so they don't leak into the
      // DOM (dispose only removes elements reachable via highlightValues).
      wedges.forEach(wedge => wedge.remove());
      return null;
    }

    return [this.walksReversed ? drawn.reverse() : drawn];
  }

  /**
   * Pairs the wedges with the slices that draw one, when the layer says a
   * slice of 0 or with no value draws none (`domMapping.emptyPoints`).
   *
   * AnyChart draws three wedges for `[1, 0, 3, 2]`. Each wedge goes to the
   * next slice in drawn order that sweeps an angle, and every other slice
   * gets an invisible placeholder, as `BarTrace` gives a bar of 0 one: moving
   * onto it outlines nothing rather than a neighbour. Only an exact count is
   * paired; any other is unreadable, as it is without the hint.
   *
   * Paired against `layer.data`, the order the slices are drawn in, before
   * the caller turns the row round for a counterclockwise walk.
   *
   * @param wedges - The elements the selector matched, in drawn order
   * @returns One element per slice in drawn order, or null when the wedges
   *   cannot be paired
   */
  private alignWithDrawnSlices(wedges: SVGElement[]): SVGElement[] | null {
    if (this.layer.domMapping?.emptyPoints !== 'omitted') {
      return null;
    }

    const sweeps = (this.layer.data as PiePoint[]).map((point) => {
      const value = toBarValue(point.y);
      return isMeasured(value) && value !== 0;
    });
    if (wedges.length !== sweeps.filter(Boolean).length) {
      return null;
    }

    let next = 0;
    return sweeps.map(sweep => (sweep ? wedges[next++] : Svg.createEmptyElement()));
  }

  /**
   * Finds the slice under the specified coordinates.
   *
   * Hit-tests the wedge geometry itself rather than its bounding box, which is
   * what the bar and box traces can get away with: a wedge's box covers a whole
   * quadrant of the circle and overlaps its neighbours', so a box test would
   * routinely report a slice the pointer is nowhere near.
   *
   * @param x - The x-coordinate
   * @param y - The y-coordinate
   * @returns The slice under the pointer, or null when it is between slices
   */
  protected findNearestPoint(x: number, y: number): NearestPoint | null {
    if (!this.highlightValues) {
      return null;
    }

    const wedges = this.highlightValues[0];
    for (let col = 0; col < wedges.length; col++) {
      const wedge = wedges[col];
      if (!containsScreenPoint(wedge, x, y)) {
        continue;
      }

      const box = wedge.getBoundingClientRect();
      return {
        element: wedge,
        row: 0,
        col,
        centerX: box.x + box.width / 2,
        centerY: box.y + box.height / 2,
      };
    }

    return null;
  }

  /**
   * The largest and smallest slices, for `[`, `]` and the Go To dialog.
   *
   * Every slice holding the extreme, in walk order, so a tie is walked
   * clockwise. Compared by signed value, the rule the pitch and the
   * description's Largest and Smallest slice follow; a gap equals neither
   * extreme and is never offered. The smallest is kept when it is also the
   * largest -- a one-slice or all-equal pie -- so `[` still lands rather than
   * saying the pie has no minimum.
   *
   * @returns The slices holding the largest and smallest values, or none for
   *   a pie of nothing but gaps
   */
  public override getExtremaTargets(): ExtremaTarget[] {
    const row = this.points[0];
    const values = this.sliceValues[0];
    if (row === undefined || !isMeasured(this.min)) {
      return [];
    }

    const targets: ExtremaTarget[] = [];
    const collect = (value: number, type: 'max' | 'min', name: string): void => {
      values.forEach((sliceValue, col) => {
        if (sliceValue !== value || row[col] === undefined) {
          return;
        }
        targets.push({
          ...extremumAt(name, row[col].x),
          value,
          pointIndex: col,
          segment: 'slice',
          type,
          navigationType: 'point',
          xValue: row[col].x,
        });
      });
    };
    collect(this.max, 'max', t('model.extremaLargestSlice'));
    collect(this.min, 'min', t('model.extremaSmallestSlice'));
    return targets;
  }

  /**
   * Moves the cursor to a chosen extrema target.
   *
   * @param target - The slice to go to
   */
  public override navigateToExtrema(target: ExtremaTarget): void {
    this.row = 0;
    this.col = target.pointIndex;
    this.finalizeNavigation();
  }

  /**
   * Moves to the next slice that matches the comparison criteria in rotor mode.
   *
   * A gap loses every comparison — `NaN < x` and `NaN > x` are both false — so
   * an unmeasured slice is stepped over rather than being offered as the next
   * larger or smaller one.
   *
   * @param direction - The direction to move (left or right)
   * @param type - The comparison type (lower or higher)
   * @returns True if a matching slice was found, false otherwise
   */
  public override moveToNextCompareValue(
    direction: 'left' | 'right',
    type: 'lower' | 'higher',
  ): boolean {
    // Establish the entry position on the first move so the compare jump
    // highlights and a subsequent ordinary keypress isn't swallowed by the
    // initial-entry branch of moveOnce (mirrors Candlestick).
    if (this.isInitialEntry) {
      this.isInitialEntry = false;
    }

    const values = this.sliceValues[this.row];
    const current = this.col;
    const step = direction === 'right' ? 1 : -1;

    for (let i = current + step; i >= 0 && i < values.length; i += step) {
      if (this.compare(values[i], values[current], type)) {
        this.col = i;
        this.notifyStateUpdate();
        return true;
      }
    }

    this.notifyRotorBounds();
    return false;
  }
}
