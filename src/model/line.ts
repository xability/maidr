import type { ExtremaTarget } from '@type/extrema';
import type { LinePoint, MaidrLayer } from '@type/grammar';
import type { MovableDirection, Node } from '@type/movable';
import type { XValue } from '@type/navigation';
import type { ChartObjectList } from '@type/objectList';
import type {
  AudioState,
  BrailleState,
  DescriptionState,
  TextState,
  TraceEmptyState,
  TraceState,
} from '@type/state';
import type { ListedMeasure } from '@util/objectList';
import type { ShapeOutline } from '@util/svg';
import type { TurningPoint } from '@util/turningPoints';
import type { Dimension, NearestPoint, RotorFilterUnit } from './abstract';
import { TraceType } from '@type/grammar';
import { Constant } from '@util/constant';
import { defaultFormat, defaultLabelFormat, FormatUtil } from '@util/format';
import { t } from '@util/i18n';
import { MathUtil } from '@util/math';
import { buildObjectList, counter, objectDetail, VALUE_MEASURE } from '@util/objectList';
import { warnSelectors } from '@util/selectors';
import { Svg } from '@util/svg';
import { findTurningPoints } from '@util/turningPoints';
import { watchViewport } from '@util/viewport';
import { AbstractTrace, MAX_DESCRIPTION_TABLE_ROWS, named } from './abstract';
import { isMeasured, missingText, toBarValue } from './bar';
import { extremumAt } from './extremaTarget';
import { MovableGraph } from './movable';

/** The rotor unit's key, which the trace recognises a move request by. */
const TURN_ROTOR_KEY = 'turns';

/**
 * Rotor unit that jumps between the peaks and troughs of the current line.
 *
 * Built per call rather than held as a constant, because its words are
 * translated and the trace outlives a language change.
 *
 * @returns The unit, named in the active language
 */
function turnRotorUnit(): RotorFilterUnit {
  return {
    key: TURN_ROTOR_KEY,
    label: t('model.rotorUnitTurns'),
    noun: t('model.rotorNounTurns'),
  };
}

/** The fewest points a line needs before jumping between its turns is quicker. */
const TURNING_POINTS = 20;

/** How many turning points the description lists before it counts the rest. */
const NAMED_TURNS = 5;

/**
 * What the description calls a series column when the chart is a line.
 *
 * A function rather than a constant because the word is translated, and
 * because {@link LineTrace.seriesColumnHeader} has to tell "the noun a
 * subclass chose" apart from "the noun nobody chose" -- both sides of that
 * comparison come from this one key, so they cannot drift.
 *
 * @returns The default series column heading
 */
function defaultSeriesColumn(): string {
  return t('model.seriesColumnLine');
}

/**
 * Read the uncertainty band a sample carries, when it carries one.
 *
 * Spread into the text state rather than assigned, so a point with no bounds
 * produces no `interval` key at all — the text service branches on the field
 * being present, and an `{}` would announce an empty clause.
 *
 * Only finite bounds count. A producer that fills the columns with `NaN` for
 * the samples outside its fit is describing a curve with no band there, and
 * announcing "interval NaN to NaN" would be worse than saying nothing.
 *
 * @param point - The sample under the cursor
 * @returns A spreadable `{ interval }`, or nothing
 */
function intervalOf(point: LinePoint): { interval?: { min?: number; max?: number } } {
  const min = Number.isFinite(point.yMin) ? point.yMin : undefined;
  const max = Number.isFinite(point.yMax) ? point.yMax : undefined;
  if (min === undefined && max === undefined) {
    return {};
  }
  return { interval: { min, max } };
}

/**
 * Whether a sequence never goes backwards.
 *
 * A `NaN` anywhere answers false, since neither comparison against one holds
 * — which is the conservative answer for the caller, whose shortcut is only
 * sound on a sequence it can order.
 *
 * @param values - The sequence to check
 * @returns True when each value is at least the one before it
 */
function ascends(values: readonly number[]): boolean {
  return values.every((value, i) => i === 0 || values[i - 1] <= value);
}

/**
 * Represents a line trace plot with support for single and multi-line navigation
 */
export class LineTrace extends AbstractTrace {
  protected get values(): number[][] {
    return this.lineValues;
  }

  protected readonly supportsExtrema = true;
  protected readonly rotorSupport = true;
  protected readonly movable;

  protected readonly points: LinePoint[][];
  protected readonly lineValues: number[][];
  /**
   * One entry per point, or -- where a series is drawn as several elements
   * with no way to tell which is which -- the whole set behind every point of
   * it, outlined together. {@link ContourTrace} is the case: a level with
   * islands has one `<path>` per island and no dependable order among them
   * (xability/maidr#1142).
   */
  protected readonly highlightValues: (SVGElement[] | SVGElement)[][] | null;

  /**
   * The rendered `<path>`, `<polyline>` or `<polygon>` of each series, when the highlight
   * markers were synthesised from one.
   *
   * {@link mapViaPathParsing} builds a circle per data point and throws the
   * element it read them out of away, so the trace's own highlight list holds
   * the vertices of the line and nothing of the line itself. Anything drawing
   * the trace from those markers therefore draws a scatter of dots where the
   * chart drew a continuous line -- which on a tactile display is not a
   * cosmetic difference: the segments between vertices are most of the
   * geometry, and without them a zoomed-in view whose window falls between two
   * points has nothing in it at all.
   *
   * Empty when the markers are the chart's own dot elements
   * ({@link mapViaDomElements}), where the connecting line is a separate
   * element this trace never resolved and so cannot offer.
   */
  protected readonly lineElements: SVGElement[] = [];
  protected highlightCenters:
    | { x: number; y: number; row: number; col: number; element: SVGElement }[]
    | null;

  /**
   * Each series' own lowest and highest measured value, which `[` and `]`
   * jump to within the series the cursor is on.
   */
  protected readonly min: number[];
  protected readonly max: number[];

  /** Each line's turning points, found on the first call that needs them. */
  private turns: readonly (readonly TurningPoint[])[] | null = null;

  /** The rotor unit in use, or null when it is none of this trace's. */
  private rotorUnit: string | null = null;

  /** The lowest and highest measured value of the whole layer; see {@link valueRange}. */
  private readonly layerRange: { readonly min: number; readonly max: number };

  // Cache for intersection results, keyed by row index
  // Invalidated when active row changes
  private intersectionCache: Map<number, Array<{
    pointIndex: number;
    segmentIndex: number;
    x: number;
    y: number;
    intersectingLines: number[];
    intersectionKind: 'point' | 'slope';
  }>> = new Map();

  // Single-entry memo for findIntersections(), keyed by the active (row, col).
  // moveOnce and the audio/text/state getters each request the intersections
  // for the same position several times per notifyStateUpdate; caching the
  // last position keeps the O(lines x points) exact-match scan to once per
  // move. The trace is rebuilt on live-data updates, so instance-level caching
  // stays correct across appends.
  private currentIntersectionsCache: { key: string; value: AudioState[] } | null = null;

  // Per series, the first column holding each x value, built on first use.
  //
  // Vertical navigation, its bounds check and intersection detection all ask
  // "which column of series r sits at this x?" -- several times per keypress
  // and once per series -- and each answer was a findIndex over the whole
  // series, so one Up arrow cost O(lines x points) several times over.
  //
  // Nothing invalidates it: `points` is assigned once in the constructor and
  // never mutated afterwards, and a live-data update replaces the whole trace
  // -- the same reason currentIntersectionsCache above is safe.
  //
  // `unique` records whether the map answers for every point of the series. A
  // series that visits one x twice -- a closed contour is the case that
  // exists -- keeps the exact scan where a later column can carry that x with
  // a different y. A NaN x is left out of the map rather than marking the
  // series: `===` never matched it, and a Map key would (SameValueZero), so
  // omitting it keeps that point unreachable exactly as before.
  private seriesXIndex: {
    firstColumn: Map<number | string, number>;
    unique: boolean;
  }[] | null = null;

  // highlightCenters holds viewport coordinates from getBoundingClientRect(),
  // which shift when the page scrolls or the window resizes. Rather than
  // recompute every rect on each pointermove, mark the cache stale on
  // scroll/resize and rebuild it lazily on the next hover (findNearestPoint).
  // It starts stale for the same reason: measuring at construction is a
  // forced layout per trace that a keyboard reader never asks for.
  private highlightCentersDirty = true;

  private readonly stopViewportWatch = watchViewport((): void => {
    this.highlightCentersDirty = true;
  });

  public constructor(layer: MaidrLayer) {
    super(layer);

    this.points = layer.data as LinePoint[][];

    // `toBarValue` rather than `Number`, for the reason its own docstring
    // gives: `Number(null)` is `0`, which makes a gap indistinguishable from a
    // point genuinely measured at zero. It would sound like a real low
    // reading, be reachable as the row's minimum, and pull the range every
    // other point's pitch is scaled against. `NaN` keeps it absent, which is
    // what the audio and text services already read as missing (#925).
    //
    // Imported from `bar.ts` because that is where the convention lives and
    // where it is documented; `PieTrace`, `FunnelTrace`, `DivergingTrace` and
    // `SegmentedTrace` all reach for it the same way.
    this.lineValues = this.points.map(row =>
      row.map(point => toBarValue(point.y)),
    );
    // Gaps are filtered out of the range rather than filtered in: `Math.min`
    // of anything containing `NaN` is `NaN`, which would leave every point in
    // the row with a non-finite range to be scaled against and silence the
    // whole series rather than the one gap.
    this.min = this.lineValues.map(row => MathUtil.safeMin(row.filter(isMeasured)));
    this.max = this.lineValues.map(row => MathUtil.safeMax(row.filter(isMeasured)));
    this.layerRange = {
      min: MathUtil.safeMin(this.min),
      max: MathUtil.safeMax(this.max),
    };

    // `layer.selectors` is `string | string[] | ...` per the schema. When a
    // single-line binder (e.g. the D3 smooth/line binders) emits a bare
    // string, wrap it in an array so the per-line length check inside
    // `mapToSvgElements` (`selectors.length !== this.lineValues.length`)
    // compares array length to line count, not character count.
    const normalizedSelectors: string[] | undefined = typeof layer.selectors === 'string'
      ? [layer.selectors]
      : (layer.selectors as string[] | undefined);
    this.highlightValues = this.mapToSvgElements(normalizedSelectors);

    // A series listed from its right end is read from its left end, so that
    // Right moves toward the larger x, as the series is drawn. It is turned
    // round after its marks are found: they pair with the points in the
    // order the producer listed them, and turn round with them.
    const turned = this.points.map(series => this.listedRightToLeft(series));
    if (turned.some(Boolean)) {
      const turn = <T>(rows: T[][]): T[][] =>
        rows.map((row, r) => (turned[r] ? [...row].reverse() : row));
      this.points = turn(this.points);
      this.lineValues = turn(this.lineValues);
      this.highlightValues = this.highlightValues === null ? null : turn(this.highlightValues);
    }

    // Left for the first hover to measure. `highlightCentersDirty` starts
    // true, so findNearestPoint builds them the same way it does after a
    // scroll.
    this.highlightCenters = null;
    this.movable = new MovableGraph(this.buildGraph());
  }

  /**
   * Whether a series is listed from its right end to its left, and so is read
   * turned round.
   *
   * False for a line: its points are walked in the order they are listed,
   * which on a category axis is the order they are drawn in. A layer type
   * whose producers may list a series either way round answers for it.
   *
   * Called from the constructor, before a subclass's own fields are set, so
   * an override reads only the series it is given.
   *
   * @param _series - The series' points, as listed
   * @returns True when the series is to be read in the reverse of its listed order
   */
  protected listedRightToLeft(_series: readonly LinePoint[]): boolean {
    return false;
  }

  /**
   * Resolves the z label: honor the user-provided spec label, otherwise fall
   * back to the LineTrace-specific default ("Group") rather than the generic
   * "Level" inherited from `AbstractTrace`.
   *
   * Reads the layer rather than `this.z`, so it needs `named` for itself:
   * the blank-label fallback `AbstractTrace` applies to `this.z` does not
   * reach a label resolved here.
   */
  private get groupLabel(): string {
    return named(this.layer.axes?.z?.label, this.groupFallbackLabel);
  }

  /**
   * What this chart calls one of its series, when the layer names no z axis.
   *
   * Overridable for the reason {@link LineTrace.seriesLabels} is: a subclass
   * navigates the same grid but draws something else, and this label is
   * announced literally beside the series' own name. A chart that named its
   * own noun everywhere else and then said "Group is Honda Civic" -- or
   * "Group is Ash" -- would use two words for one referent in a single
   * sentence.
   *
   * @returns The fallback label
   */
  protected get groupFallbackLabel(): string {
    return t('model.nounGroup');
  }

  /**
   * Name a line carries in the spec, or `undefined` when the data authors
   * none. Consumers that have nothing meaningful to say without a real name
   * (e.g. the position announcement) can then stay silent about groups.
   *
   * Protected for the same reason {@link LineTrace.groupNameAt} is: a subclass
   * that names its series from its own data -- a contour from its level --
   * still has to answer for a series the layer named and nothing else did, and
   * calling `groupNameAt` for that would recurse.
   */
  protected authoredGroupNameAt(row: number): string | undefined {
    const authored = this.points[row]?.[0]?.z;
    if (authored === undefined || authored === null || authored === '') {
      return undefined;
    }
    // A numeric name is rounded, because for a contour the series name *is* a
    // number -- the level the curve traces -- and `String` gave it in full
    // while the announcement of the same curve, which goes through a
    // formatter, gave two decimals. One dialog, two numbers, one curve. A
    // whole number is untouched -- not even grouped in thousands -- so an
    // integer id still reads as itself.
    return typeof authored === 'number' ? defaultLabelFormat(authored) : String(authored);
  }

  /**
   * The groups the samples of a single series name, in the order it meets
   * them.
   *
   * A series is ordinarily named once, by its first sample, which is what
   * {@link LineTrace.authoredGroupNameAt} reads. One series can also run
   * through several groups -- a user journey's one line of tasks, each in its
   * own section -- and `text` announces each sample's. Naming such a series
   * after its first sample's group would tell the reader the whole line is
   * in it.
   *
   * @returns The distinct names, in order
   */
  private sampleGroupNames(): string[] {
    const names = new Set<string>();
    for (const { z } of this.points[0] ?? []) {
      if (z !== undefined && z !== null && z !== '') {
        names.add(typeof z === 'number' ? defaultLabelFormat(z) : String(z));
      }
    }
    return [...names];
  }

  /**
   * Human-readable name of a single line: the authored name when the spec
   * provides one, otherwise a positional fallback ("Line 2").
   *
   * Protected rather than private because a subclass naming a series in its
   * own description -- which competitor led, which observation is an outlier
   * -- has to name it the way every other announcement does, and reaching for
   * `points[row][0].z` directly would skip the fallback and report
   * `undefined` for an unnamed series.
   *
   * The fallback takes its noun from {@link LineTrace.seriesLabels} rather
   * than hardcoding the line's. A radar that renamed its series in the dialog
   * still listed "Line 1, Line 2" under `Series names`, and put `Line 1` in a
   * column headed `Series` -- naming a chart type the reader is not on, and
   * offering an index where a name was promised.
   */
  protected groupNameAt(row: number): string {
    return this.authoredGroupNameAt(row)
      ?? t('model.fallbackNumbered', { noun: this.seriesLabels.column, index: row + 1 });
  }

  /**
   * Label and name of the line the cursor sits on. Resolved from the row
   * rather than from `text.z`, which carries the intersection summary as well
   * when several lines meet at the current point.
   */
  private get currentGroup(): { label: string; value: string } | undefined {
    const value = this.authoredGroupNameAt(this.row);
    return value === undefined ? undefined : { label: this.groupLabel, value };
  }

  /**
   * Gets the line series with human-readable labels. Used by the candlestick
   * delta feature to list reference-line candidates (e.g., moving averages).
   * @returns One entry per series with its label and points
   */
  public getSeries(): { label: string; points: readonly LinePoint[] }[] {
    return this.points.map((line, index) => ({
      label: String(
        line[0]?.z
        ?? (this.points.length > 1
          ? t('model.fallbackNumbered', { noun: defaultSeriesColumn(), index: index + 1 })
          : this.title),
      ),
      points: line,
    }));
  }

  /**
   * What this chart calls its series and its samples, in the description.
   *
   * A subclass navigates the same grid but draws something else, and the
   * description dialog renders these labels literally -- so a radar inheriting
   * "Number of lines" tells a reader they are on a chart they are not, which
   * is the same problem the spoken plot type is overridden to avoid.
   *
   * Defaulted to the line's own wording, so nothing changes for the chart this
   * class is named after.
   *
   * @returns The four labels the description uses
   */
  protected get seriesLabels(): {
    count: string;
    perSeries: string;
    names: string;
    column: string;
  } {
    return {
      count: t('model.statNumberOfLines'),
      perSeries: t('model.statPointsPerLine'),
      names: t('model.statLineNames'),
      column: defaultSeriesColumn(),
    };
  }

  /**
   * What the description's series column is headed.
   *
   * The z axis when the layer named one: that is what every announcement
   * calls the series -- "Species is setosa" -- and what the dialog's own
   * `Axes` block prints three lines above, so a column headed `Line` puts
   * three words for one referent in one dialog.
   *
   * A subclass that renamed the column is describing what its own cells hold
   * -- a contour's level, a radar's series -- rather than falling back, so its
   * noun stands over the axis label.
   *
   * Read off `this.layer` rather than `this.z`, for the reason
   * {@link LineTrace.groupLabel} gives.
   *
   * @returns The header for the series column
   */
  private get seriesColumnHeader(): string {
    const { column } = this.seriesLabels;
    return column === defaultSeriesColumn()
      ? named(this.layer.axes?.z?.label, column)
      : column;
  }

  /**
   * Where the chart runs from and to, or null when the layer has no samples
   * to measure.
   *
   * Over every series, not one of them. The label is a claim about the chart,
   * and a layer whose later series run past the first -- a hue level that
   * starts late, a contour whose curves each cover their own patch, the ragged
   * stack {@link AreaTrace.computeColumnTotals} is keyed by x to survive --
   * had a single series' extent reported as the whole chart's: a figure drawn
   * from 2000 to 2020 was announced as covering 2000 to 2002. `HexbinTrace`
   * spans its whole layer for the stat of the same name.
   *
   * A numeric axis reports its extent, so a series emitted back to front still
   * reads low to high and a one-sample chart reads as the `constant` span
   * {@link MathUtil.spanned} gives it. A categorical axis has no order but the
   * one it is drawn in, so it reports the ends of that order: the distinct x
   * values as navigation meets them, series by series.
   *
   * @returns The extent as display text, or null when there is nothing to say
   */
  private xExtent(): string | null {
    // Walked rather than flattened, and the categorical pass is only paid for
    // by a categorical layer: the volume this class caps its table for -- a
    // curve sampled several thousand times per series -- should not cost a
    // copy of every x on each press of `d`.
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    let numeric = true;
    let any = false;
    for (const line of this.points) {
      for (const { x } of line) {
        any = true;
        if (typeof x === 'number' && Number.isFinite(x)) {
          min = Math.min(min, x);
          max = Math.max(max, x);
        } else {
          numeric = false;
        }
      }
    }

    if (!any) {
      return null;
    }
    if (numeric) {
      // Through the axis's own format where the layer declares one, as the
      // table and the announcements read the same x: a date axis read
      // "18,628 to 18,717", matplotlib's day numbers, over a table of dates.
      return MathUtil.spannedOrMissing(min, max, this.authoredFormat('x') ?? defaultFormat);
    }

    // A `Set` keeps first-insertion order and re-adding an x does not move it,
    // so this is the order the categories are drawn in with the repeats a
    // second series contributes removed. Composed here, so it is rounded here:
    // the description service rounds a bare number and passes a string
    // through untouched. Rounded but not grouped in thousands: an axis that
    // mixes names and numbers uses its numbers as names, and `20240115`
    // names a day where `20,240,115` counts something.
    const drawn = new Set<string>();
    for (const line of this.points) {
      for (const { x } of line) {
        drawn.add(defaultLabelFormat(x));
      }
    }
    const order = [...drawn];
    const first = order[0];
    const last = order[order.length - 1];
    return first === last ? first : t('model.spanRange', { min: first, max: last });
  }

  /**
   * Gets the description state for the line trace.
   * @returns The description state containing chart metadata and data table
   */
  public get description(): DescriptionState {
    const isMultiline = this.points.length > 1;
    const labels = this.seriesLabels;
    // A single series whose samples name more than one group, which the
    // summary and the table both describe sample by sample.
    const sampleGroups = isMultiline ? [] : this.sampleGroupNames();
    const groupedBySample = sampleGroups.length > 1;

    // Over the populated series only, and stated as a span when they disagree.
    // The label is a claim about every line, and a ragged layer -- a hue level
    // missing a category, a series that starts late -- had the widest one's
    // length reported for all of them, so a reader walking the short one hit
    // its end early with nothing in the dialog to explain why. An absent
    // series is left out rather than counted as a line of no points.
    const lengths = this.points.map(line => line.length).filter(length => length > 0);
    const narrowest = MathUtil.safeMin(lengths);
    const widest = MathUtil.safeMax(lengths);
    const stats: DescriptionState['stats'] = [
      { label: labels.count, value: this.points.length },
      {
        label: labels.perSeries,
        value: lengths.length === 0
          ? 0
          : narrowest === widest
            ? widest
            : t('model.spanRange', { min: narrowest, max: widest }),
      },
    ];

    if (isMultiline) {
      // How big the chart is, which a span of per-series lengths no longer
      // gives and a reader cannot recover from one.
      stats.push({
        label: t('model.statTotalPoints'),
        value: this.points.reduce((total, line) => total + line.length, 0),
      });
    }

    const extent = this.xExtent();
    if (extent !== null) {
      // What the chart covers. A line is usually a series over time, and the
      // period is the first question a reader brings to one -- answerable
      // until now only by walking to both ends of it.
      stats.push({ label: t('model.statAxisRange', { axis: this.xAxis }), value: extent });
    }

    // A layer of nothing but gaps has no range at all, and `safeMin`/`safeMax`
    // answer an empty set with the infinities -- which the dialog drops
    // silently, so the two stats vanished with nothing said in their place.
    // `missing` is the word the announcements already use, and the shape
    // `AbstractBarPlot.rangeStats` reports it in.
    //
    // Read through the y axis's own format where the layer declares one, as
    // the table and the announcements are; a bare number otherwise, which the
    // description service rounds.
    const chartMin = MathUtil.safeMin(this.min);
    const chartMax = MathUtil.safeMax(this.max);
    const formatY = this.authoredFormat('y');
    const reading = (value: number): string | number => (formatY === null ? value : formatY(value));
    stats.push(
      { label: t('model.statMinValue'), value: isMeasured(chartMin) ? reading(chartMin) : missingText() },
      { label: t('model.statMaxValue'), value: isMeasured(chartMax) ? reading(chartMax) : missingText() },
    );

    const [onlyTurns] = this.turningPoints;
    if (!isMultiline && onlyTurns !== undefined && onlyTurns.length > 0) {
      // The shape of the line, which is what an eye takes from it first and
      // the two numbers above say nothing of. With several lines there is a
      // shape each, so there it is left to the rotor.
      const shown = onlyTurns.slice(0, NAMED_TURNS).map(({ index, kind }) =>
        t(kind === 'peak' ? 'model.turnPeakAt' : 'model.turnTroughAt', {
          value: this.yText(this.lineValues[0][index]),
          x: this.xText(0, index),
        })).join('; ');
      const more = onlyTurns.length - NAMED_TURNS;
      stats.push({
        label: t('model.rotorUnitTurns'),
        value: more > 0
          ? t('model.networkIsolatedListMore', { count: onlyTurns.length, shown, more })
          : t('model.networkIsolatedList', { count: onlyTurns.length, shown }),
      });
    }

    // How much of the chart has no reading. A gap is not a zero (#925), and
    // the blank cell the table prints for one is otherwise the only place the
    // dialog says so -- indistinguishable, on its own, from a rendering fault.
    // Silent on a complete chart, the way the interval stats below are.
    const unmeasured = this.lineValues.reduce(
      (total, line) => total + line.filter(value => !isMeasured(value)).length,
      0,
    );
    if (unmeasured > 0) {
      stats.push({ label: t('model.statMissingValues'), value: unmeasured });
    }

    if (isMultiline) {
      const lineNames = this.points
        .map((_line, i) => this.groupNameAt(i))
        .join(', ');
      stats.push({ label: labels.names, value: lineNames });
    } else if (groupedBySample) {
      // Every group the line runs through, under the label each sample is
      // announced with, rather than the first of them as the line's name.
      stats.push({ label: this.groupLabel, value: sampleGroups.join(', ') });
    } else {
      const only = this.authoredGroupNameAt(0);
      if (only !== undefined) {
        // One series still carries the name `text` announces on every move,
        // and the dialog is where a reader goes to find out what it is. Under
        // the singular label the announcement uses rather than the plural one
        // a list of names takes.
        stats.push({ label: this.groupLabel, value: only });
      }
    }

    // How wide the uncertainty gets, when the chart draws any. That is what
    // the per-sample statistics above cannot show: `Min value` and `Max value`
    // describe the fitted curve, not the band around it, so a reader opening
    // the description of a regression chart would otherwise learn nothing
    // about how well determined it is.
    //
    // Read through `intervalOf`, the guard the announcement already uses, so
    // the two surfaces cannot disagree about which samples have a band.
    // `Number(null)` is `0`, and a producer spells "no band here" as a null
    // pair because NaN is not JSON -- so an unbanded curve reported a
    // narrowest interval of 0, and a half-null pair a width measured against a
    // baseline of zero. Both bounds are required because a one-sided interval
    // has no width.
    const widths = this.points.flat().flatMap((point) => {
      const { interval } = intervalOf(point);
      return interval?.min !== undefined && interval.max !== undefined
        ? [interval.max - interval.min]
        : [];
    });
    if (widths.length > 0) {
      stats.push(
        { label: t('model.statNarrowestInterval'), value: MathUtil.safeMin(widths) },
        { label: t('model.statWidestInterval'), value: MathUtil.safeMax(widths) },
      );
    }

    // The name the announcements use, not the code that drives the pitch: an
    // ordinal y travels as both (see `text`), and the table is read beside
    // what navigation just said -- a column of integers under a cursor saying
    // "Awake" has no key anywhere in the dialog. A gap still prints as an
    // empty cell rather than as a number it does not have; `TextService` names
    // it "missing" when spoken.
    const cellOf = (point: LinePoint): string | number =>
      point.label === undefined || point.label === '' ? (point.y ?? '') : point.label;

    let headers: string[];
    // The sample's x, its reading on y, and -- when there is more than one
    // series -- the series column, which is the z axis whether or not a
    // subclass renamed the noun over it. Built in the same branch as the
    // headers so the two cannot come apart.
    let columnAxes: DescriptionState['dataTable']['columnAxes'];
    let allRows: (string | number)[][];

    if (isMultiline) {
      headers = [this.xAxis, this.yAxis, this.seriesColumnHeader];
      columnAxes = ['x', 'y', 'z'];
      allRows = this.points.flatMap((line, i) => {
        const lineName = this.groupNameAt(i);
        return line.map(p => [p.x, cellOf(p), lineName]);
      });
    } else if (groupedBySample) {
      // The group column a multiline table has, filled from each sample, so
      // the table says what the announcement did at every step.
      headers = [this.xAxis, this.yAxis, this.seriesColumnHeader];
      columnAxes = ['x', 'y', 'z'];
      allRows = (this.points[0] ?? []).map(p => [p.x, cellOf(p), p.z ?? '']);
    } else {
      headers = [this.xAxis, this.yAxis];
      columnAxes = ['x', 'y'];
      allRows = (this.points[0] ?? []).map(p => [p.x, cellOf(p)]);
    }

    const rows = allRows.slice(0, MAX_DESCRIPTION_TABLE_ROWS);
    if (allRows.length > rows.length) {
      // Said rather than silently done, the way `ScatterTrace` says it: a
      // table holding a thousand rows of a curve's several thousand, with
      // nothing to admit the cut, is worse than no table.
      stats.push({
        label: t('model.statTableRows'),
        value: t('model.statTableRowsFirstOf', { shown: rows.length, total: allRows.length }),
      });
    }

    return {
      chartType: this.getChartTypeLabel(),
      title: this.title,
      axes: this.getDescriptionAxes(),
      stats,
      dataTable: { headers, columnAxes, rows },
    };
  }

  public override dispose(): void {
    this.stopViewportWatch();

    this.points.length = 0;

    this.min.length = 0;
    this.max.length = 0;

    super.dispose();
  }

  /**
   * Wires the graph the extremes and the cell bounds are read from.
   *
   * Four of a node's eight links are wired: `top` and `bottom` (the highest
   * and lowest series at that column) and `start` and `end` (the two ends of
   * the series). `up`, `down`, `left` and `right` are the links
   * {@link MovableGraph.moveOnce} steps along, and this family never asks it
   * to — `LineTrace` overrides `moveOnce` and `isMovable` for every
   * direction, moving between series by comparing the y values at the
   * cursor's own x ({@link findLineByXAndYDirection}) and along a series by
   * the column index, and no subclass delegates back. Wiring them meant
   * ordering every column of the chart and allocating four coordinates per
   * point to answer nothing: on a few series over ten thousand samples, ten
   * thousand sorts at construction and again on every live-data append,
   * before the reader hears the first point. A subclass that does want
   * `MovableGraph`'s stepping has to wire them here first.
   *
   * @returns The graph, addressed as the points are
   */
  private buildGraph(): (Node | null)[][] {
    const rowCount = this.points.length;
    if (rowCount === 0) {
      return new Array<Array<Node | null>>();
    }

    const maxCols = Math.max(0, ...this.points.map(row => row.length));
    const graph: (Node | null)[][] = this.points.map(row =>
      row.map(() => ({ up: null, down: null, left: null, right: null, top: null, bottom: null, start: null, end: null })),
    );

    for (let c = 0; c < maxCols; c++) {
      // Gaps take no part in the ranking: there is no magnitude to rank them
      // by, and one reported as the column's top or bottom would send a
      // reader to a point that is not there. The highest and the lowest in
      // the order Up and Down walk ({@link LineTrace.liesBelow}), so that
      // Control + Up and Down land where those stop.
      let highest: { row: number; y: number } | null = null;
      let lowest: { row: number; y: number } | null = null;
      for (let r = 0; r < rowCount; r++) {
        const y = this.lineValues[r][c];
        if (y === undefined || !isMeasured(y)) {
          continue;
        }
        const here = { row: r, y };
        if (highest === null || this.liesBelow(highest, here)) {
          highest = here;
        }
        if (lowest === null || this.liesBelow(here, lowest)) {
          lowest = here;
        }
      }
      if (highest === null || lowest === null) {
        continue;
      }

      const bottom = { row: lowest.row, col: c };
      const top = { row: highest.row, col: c };
      for (let r = 0; r < rowCount; r++) {
        const y = this.points[r][c]?.y;
        const node = graph[r][c];
        if (y === undefined || y === null || !node) {
          continue;
        }

        node.bottom = bottom;
        node.top = top;
      }
    }

    for (let r = 0; r < rowCount; r++) {
      const start = this.points[r].length > 0 ? { row: r, col: 0 } : null;
      const end = this.points[r].length > 0
        ? { row: r, col: this.points[r].length - 1 }
        : null;

      for (let c = 0; c < this.points[r].length; c++) {
        const node = graph[r][c];
        if (!node) {
          continue;
        }

        node.start = start;
        node.end = end;
      }
    }

    return graph;
  }

  /**
   * Where a cell sits in the stereo field.
   *
   * Split out because three places need it and they must agree: the tone for
   * the cursor's own point, the tones of every series a chord sounds at an
   * intersection, and the boundary tone of a move refused there. A subclass
   * that hears its columns somewhere other than a straight left-to-right sweep
   * -- a radar's spokes go out and back around a circle -- overrides this one
   * method and all three follow, rather than one of them keeping the line's
   * sweep and contradicting the others.
   *
   * @param row - The series index
   * @param col - The column index
   * @returns The panning for that cell
   */
  protected panningFor(row: number, col: number): AudioState['panning'] {
    return {
      x: col,
      y: row,
      rows: this.lineValues.length,
      cols: this.lineValues[row].length,
    };
  }

  /**
   * The range every series is pitched and brailled against: the lowest and
   * the highest measured value of the whole layer.
   *
   * One range for the layer, as a bar layer has one, because the series of a
   * line chart are drawn against one value axis. Pitched each against its own
   * range, every line's own lowest point played the bottom note and its own
   * highest the top one, so a smaller value on one line could sound higher
   * than a larger value on another, and unequal values on two lines played
   * the same note.
   *
   * The tone at the cursor, the chord at a point several series share and
   * the braille all read it, so a subclass heard on another register
   * overrides this one getter and all three follow. A bump chart, whose
   * register runs the other way round, keeps its braille the right way up
   * with an override of its own.
   *
   * @returns The lowest and highest value of the register
   */
  protected get valueRange(): { readonly min: number; readonly max: number } {
    return this.layerRange;
  }

  protected get audio(): AudioState {
    const { min, max } = this.valueRange;
    return {
      freq: {
        min,
        max,
        raw: this.lineValues[this.row][this.col],
      },
      panning: this.panningFor(this.row, this.col),
      group: this.row,
      // A line's value is a place on the value axis (see
      // `valuesArePositions`). A point that names its level is an ordinal
      // code (see `text`), so a code of 0 is the lowest level, pitched as one.
      ...(this.valuesArePositions ? { positional: true } : {}),
      ...(this.points[this.row]?.[this.col]?.label ? { ordinal: true } : {}),
    };
  }

  /**
   * Whether a value is where the series is drawn on the value axis, rather
   * than a magnitude measured out from a baseline.
   *
   * True of a line: a 0 between negative and positive values is a place on
   * the axis, and is pitched there. A filled mark -- an area's band, a polar
   * area's wedge -- is a magnitude, as a bar is, and its 0 is no band and no
   * wedge, which the null tone marks; those traces answer false.
   *
   * @returns True when the layer's values are positions
   */
  protected get valuesArePositions(): boolean {
    return true;
  }

  /**
   * The boundary tone sounds where the point the reader stopped at sounds.
   *
   * The base pans it by column index, which is this family's own sweep, and
   * so was right only where {@link panningFor} is not overridden. A radar's
   * point pans by its spoke's angle and its boundary chimed by the spoke's
   * index: the 3 o'clock spoke, heard on the right, chimed left of centre,
   * and the 9 o'clock spoke hard right. A ROC or precision-recall curve's
   * point pans by its rate and a parallel coordinates' by its axis, and their
   * boundaries chimed by index as well.
   *
   * @returns The empty trace state, panned to the cursor's point
   */
  protected override get outOfBoundsState(): TraceEmptyState {
    if (this.points[this.row]?.[this.col] === undefined) {
      // No point at the cursor -- an empty series, or a layer with none --
      // has no place of its own to pan to.
      return super.outOfBoundsState;
    }
    return {
      empty: true,
      type: 'trace',
      traceType: this.type,
      audio: this.panningFor(this.row, this.col),
    };
  }

  protected get braille(): BrailleState {
    // Every row against the range the pitch uses, so the same cell height is
    // the same value on every series and a line drawn above another reads
    // higher. Each row against its own range wrote lines of one shape as the
    // same cells, whatever their values.
    const { min, max } = this.valueRange;
    return {
      empty: false,
      id: this.id,
      values: this.lineValues,
      min: this.lineValues.map(() => min),
      max: this.lineValues.map(() => max),
      row: this.row,
      col: this.col,
    };
  }

  protected get text(): TextState {
    const point = this.points[this.row][this.col];

    // Check for intersections at current point
    const intersections = this.findIntersections();
    let zData:
      | { z: { label: string; value: string } }
      | Record<string, never> = {};

    const zLabel = this.groupLabel;

    if (intersections.length > 1) {
      // The line the cursor is on, and then every line that meets it here,
      // that one first. Named the way every other announcement names a
      // series, so an unnamed line is "Line 2" here as well rather than an
      // abbreviation the reader has never been given.
      //
      // The list alone used to stand in for the line's name, led by the line
      // the cursor came from. After Up or Down inside a tie that was the line
      // just left, so the reader was never told which line they were now on:
      // three trees meeting at one point read "intersection at (3, 1, 5)" on
      // Tree 1 and "intersection at (1, 3, 5)" on Tree 5.
      const here = this.groupNameAt(this.row);
      const others = intersections
        .map(intersection => intersection.group)
        .filter((row): row is number => row !== undefined && row !== this.row)
        .map(row => this.groupNameAt(row));
      zData = {
        z: {
          label: zLabel,
          value: t('model.nameWithValue', {
            name: here,
            value: t('model.intersectionAtLines', { lines: [here, ...others].join(', ') }),
          }),
        },
      };
    } else {
      // Single line or no intersection - use normal z data
      zData = point.z ? { z: { label: zLabel, value: point.z } } : {};
    }

    // An ordinal y travels as a numeric level plus the level's name: `y` has
    // to stay numeric because it drives sonification, braille and the range,
    // so the human-readable name rides alongside as `label`. Announce the name
    // when there is one, and the number otherwise — which is the right reading
    // for the continuous y that most line charts have.
    // `lineValues`, not `point.y`: identical for every measured point, and
    // `NaN` for a gap, which `TextService.formatSingleValue` already announces
    // as "missing". Reading `point.y` here would hand it a `null` instead —
    // which it also names correctly, but only because the text layer is
    // tolerant, and the two would then disagree with what audio and braille
    // were given.
    const label = point.label;
    const value = this.lineValues[this.row][this.col];
    const crossValue = label === undefined || label === '' ? value : label;

    return {
      main: { label: this.xAxis, value: this.points[this.row][this.col].x },
      cross: { label: this.yAxis, value: crossValue },
      ...zData,
      ...intervalOf(point),
      ...this.turnAsides(),
    };
  }

  /**
   * Each line's turning points: none for a line short enough to walk, and none
   * where they would mean nothing.
   *
   * Only a line or a fitted curve has them. The other charts built on this
   * trace are a rate or a rank, or run round a loop, or have a unit of their
   * own for where they change. Nor does a line through named levels, whose
   * numbers are only codes.
   */
  private get turningPoints(): readonly (readonly TurningPoint[])[] {
    const { type } = this.layer;
    const shaped = type === TraceType.LINE || type === TraceType.SMOOTH;
    this.turns ??= this.lineValues.map((line, row) =>
      shaped && line.length >= TURNING_POINTS && this.points[row].every(point => !point.label)
        ? findTurningPoints(line)
        : []);
    return this.turns;
  }

  /**
   * What the Turning points unit says of the point it landed on: which way the
   * line turns there, and how far it has moved since it last did, or since it
   * began.
   *
   * @returns The aside, or nothing on another unit or between turns
   */
  private turnAsides(): Pick<TextState, 'asides'> {
    if (this.rotorUnit !== TURN_ROTOR_KEY) {
      return {};
    }
    const turns = this.turningPoints[this.row] ?? [];
    const at = turns.findIndex(turn => turn.index === this.col);
    if (at === -1) {
      return {};
    }
    const values = this.lineValues[this.row];
    const since = turns[at - 1]?.index ?? values.findIndex(isMeasured);
    const peak = turns[at].kind === 'peak';
    const x = this.xText(this.row, since);
    // A date or a producer's own function writes a reading, not a difference:
    // thirty days between two dates would be said as a day in January 1970.
    const format = FormatUtil.axisFormat(this.layer, 'y');
    const value = format?.function !== undefined || format?.type === 'date'
      ? t(peak ? 'model.turnPeakFrom' : 'model.turnTroughFrom', {
          value: this.yText(values[since]),
          x,
        })
      : t(peak ? 'model.turnPeak' : 'model.turnTrough', {
          change: this.yText(Number(Math.abs(values[this.col] - values[since]).toPrecision(12))),
          x,
        });
    return { asides: [{ label: t('model.asideTurn'), value }] };
  }

  /** A y reading, as the axis writes one. */
  private yText(value: number): string {
    return (this.authoredFormat('y') ?? defaultFormat)(value);
  }

  /** The x of a point, as the axis writes it. */
  private xText(row: number, col: number): string {
    return (this.authoredFormat('x') ?? defaultLabelFormat)(this.points[row][col].x);
  }

  /**
   * Offers the turning points where any line has some.
   *
   * @returns The unit alongside whatever else is offered
   */
  public override getRotorFilterUnits(): readonly RotorFilterUnit[] {
    const inherited = super.getRotorFilterUnits();
    return this.turningPoints.some(turns => turns.length > 0)
      ? [...inherited, turnRotorUnit()]
      : inherited;
  }

  /**
   * Remembers which unit the rotor is on, since a turning point is announced
   * as one only while the reader is looking for them.
   *
   * @param key - The active unit's key, or null
   */
  public override setRotorFilterUnit(key: string | null): void {
    this.rotorUnit = key;
  }

  public override moveToRotorFilter(
    key: string,
    direction: 'left' | 'right' | 'up' | 'down',
  ): boolean {
    if (key !== TURN_ROTOR_KEY) {
      return super.moveToRotorFilter(key, direction);
    }
    if (this.isInitialEntry) {
      this.enterTrace();
    }

    const turns = this.turningPoints[this.row] ?? [];
    const target = direction === 'right'
      ? turns.find(turn => turn.index > this.col)
      : direction === 'left' ? [...turns].reverse().find(turn => turn.index < this.col) : undefined;
    if (target === undefined) {
      this.notifyRotorBounds();
      return false;
    }
    this.col = target.index;
    this.updateVisualPointPosition();
    this.notifyStateUpdate();
    return true;
  }

  protected get dimension(): Dimension {
    return {
      rows: this.lineValues.length,
      cols: this.lineValues[this.row]?.length ?? 0,
    };
  }

  /**
   * Establishes the cursor on the first move into the trace.
   *
   * `MovableGraph.handleInitialEntry` tries `(0, 0)` and otherwise parks the
   * cursor at `(-1, -1)`. A ragged layer whose *first* series is empty -- a
   * hue level with no data in the range, emitted before the ones that have
   * some -- has points to land on all the same, so the cursor is moved to the
   * first series that has any rather than left off the data.
   */
  protected enterTrace(): void {
    this.movable.handleInitialEntry();
    if (this.row !== -1) {
      return;
    }
    const populated = this.points.findIndex(line => line.length > 0);
    if (populated !== -1) {
      this.row = populated;
      this.col = 0;
    }
  }

  public override moveOnce(direction: MovableDirection): boolean {
    if (this.isInitialEntry) {
      this.enterTrace();
      this.notifyStateUpdate();
      return true;
    }

    // The direction as given, not through `isMovable`: a subclass that turns
    // its keys to follow the drawing turns them on the way in, in both
    // methods, and checked through `isMovable` they were turned twice.
    if (!this.isMovableAlong(direction)) {
      this.notifyOutOfBounds();
      return false;
    }

    // Enhanced navigation for UPWARD/DOWNWARD - consider y values at current x position
    if (direction === 'UPWARD' || direction === 'DOWNWARD') {
      const target = this.findVerticalTarget(direction);
      if (target === null) {
        // No series in that direction at this x - hit boundary
        this.notifyOutOfBounds();
        return false;
      }

      this.row = target.row;
      this.col = target.col;

      // Check for intersections and emit appropriate state
      const intersections = this.findIntersections();
      if (intersections.length > 1) {
        const baseState = super.state;
        const stateWithIntersections = {
          ...baseState,
          intersections,
        } as TraceState;
        for (const observer of this.observers) {
          observer.update(stateWithIntersections);
        }
      } else {
        this.notifyStateUpdate();
      }
      return true;
    }

    // Default navigation for FORWARD/BACKWARD only
    switch (direction) {
      case 'FORWARD':
        this.col += 1;
        break;
      case 'BACKWARD':
        this.col -= 1;
        break;
    }

    // Check for intersections and emit appropriate state
    const intersections = this.findIntersections();
    if (intersections.length > 1) {
      const baseState = super.state;
      const stateWithIntersections = {
        ...baseState,
        intersections,
      } as TraceState;
      for (const observer of this.observers) {
        observer.update(stateWithIntersections);
      }
    } else {
      this.notifyStateUpdate();
    }
    return true;
  }

  /**
   * Whether two series meet where their values are equal.
   *
   * True of lines, which are drawn at their own values: two lines with one
   * value at an x share that point of the drawing, and two whose values pass
   * each other cross. A subclass whose series are drawn somewhere other than
   * at their values -- a stacked area's band sits on the bands below it --
   * answers false, and then no point is announced or sounded as an
   * intersection, and neither the extrema list nor the rotor offers one.
   *
   * @returns True when series meet where their values do
   */
  protected get seriesCanMeet(): boolean {
    return true;
  }

  /**
   * Helper function to find all lines that intersect at the current (x, y) position
   * @returns Array of AudioState for all intersecting lines
   */
  private findIntersections(): AudioState[] {
    // A crossing requires at least two lines; single-line charts can never
    // produce one, so skip the O(points) scan entirely.
    if (this.points.length < 2 || !this.seriesCanMeet) {
      return [];
    }

    // Reuse the last result while the cursor stays on the same point — the
    // exact-match scan is deterministic for a fixed (row, col) and immutable
    // data, so the value cannot change between the repeated calls per move.
    const key = `${this.row},${this.col}`;
    if (this.currentIntersectionsCache && this.currentIntersectionsCache.key === key) {
      return this.currentIntersectionsCache.value;
    }

    const currentX = this.points[this.row][this.col].x;
    const currentY = this.points[this.row][this.col].y;
    const intersections: AudioState[] = [];

    // A gap shares nothing with any other line. Without this, `null === null`
    // matches every other line that also has no reading at this x, and two
    // absences are announced and sonified as a crossing the chart never drew.
    if (!isMeasured(toBarValue(currentY))) {
      this.currentIntersectionsCache = { key, value: intersections };
      return intersections;
    }

    // Every tone of the chord on the register the cursor's own tone is heard
    // on. Each series' own range made the shared value a different note per
    // series, and the chord was then played at the note of whichever series
    // came first.
    const { min, max } = this.valueRange;
    for (let r = 0; r < this.points.length; r++) {
      const c = this.findColumnByPoint(r, currentX, currentY);
      if (c !== -1) {
        intersections.push(
          {
            freq: {
              min,
              max,
              raw: toBarValue(currentY),
            },
            // The cursor's own cell, not series `r`'s -- an intersection is
            // one point that several series share, so every tone in the chord
            // has to arrive from the same place. `group: r` is what tells them
            // apart.
            panning: this.panningFor(this.row, this.col),
            group: r,
          },
        );
      }
    }

    this.currentIntersectionsCache = { key, value: intersections };
    return intersections;
  }

  public override isMovable(target: [number, number] | MovableDirection): boolean {
    if (Array.isArray(target)) {
      const [row, col] = target;
      return (
        row >= 0
        && row < this.values.length
        && col >= 0
        && col < this.values[row].length // Fixed: use target row instead of current row
      );
    }

    return this.isMovableAlong(target);
  }

  /**
   * Whether the cursor can move one step in a direction of the grid: along
   * the series, or to the series above or below at this x.
   *
   * @param direction - The direction to move the grid in
   * @returns True when the move is possible
   */
  private isMovableAlong(direction: MovableDirection): boolean {
    switch (direction) {
      case 'UPWARD':
      case 'DOWNWARD':
        return this.findVerticalTarget(direction) !== null;
      case 'FORWARD':
        return this.col < (this.values[this.row]?.length ?? 0) - 1;
      case 'BACKWARD':
        return this.col > 0;
    }
  }

  /**
   * Where an up or down move from the cursor lands.
   *
   * The series whose y at the cursor's own x is the nearest one in that
   * direction, at the column carrying that x. Nothing at the cursor -- an
   * empty series, or an entry that found no series at all -- has no x to
   * match, so there is nowhere to go. A subclass whose series are not
   * sampled at shared x values (a ROC curve, sampled at its own thresholds)
   * overrides this to answer the same question by interpolation; `moveOnce`
   * and `isMovable` ask only this.
   *
   * @param direction - UPWARD for the nearest series above, DOWNWARD for the nearest below
   * @returns The row and column to move to, or null when no series lies that way
   */
  protected findVerticalTarget(
    direction: 'UPWARD' | 'DOWNWARD',
  ): { row: number; col: number } | null {
    const current = this.points[this.row]?.[this.col];
    if (current === undefined) {
      return null;
    }
    const row = this.findLineByXAndYDirection(direction);
    if (row === null) {
      return null;
    }
    const col = this.findColumnByXValue(row, current.x);
    return col === -1 ? null : { row, col };
  }

  /**
   * Finds a line with the same X value but Y value in the desired direction
   * Uses strict equality (===) for X value matching; the Y values are
   * compared as {@link LineTrace.nearestInColumn} compares them.
   * @param direction The direction to search (UPWARD for higher Y values, DOWNWARD for lower Y values)
   * @returns The row index of the target line, or null if no suitable line is found
   */
  private findLineByXAndYDirection(
    direction: 'UPWARD' | 'DOWNWARD',
  ): number | null {
    const current = this.points[this.row]?.[this.col];
    const cursorY = this.lineValues[this.row]?.[this.col];
    // Neither end of the comparison can be a gap. "The nearest line above
    // this one" is a question about two magnitudes, and a sample with no
    // reading is not above or below anything.
    if (current === undefined || cursorY === undefined || !isMeasured(cursorY)) {
      return null;
    }

    const candidates: { row: number; y: number }[] = [];
    for (let row = 0; row < this.points.length; row++) {
      if (row === this.row) {
        continue;
      }
      // Only a line with a point at exactly this x is a neighbour.
      const col = this.findColumnByXValue(row, current.x);
      const y = col === -1 ? Number.NaN : this.lineValues[row][col];
      if (isMeasured(y)) {
        candidates.push({ row, y });
      }
    }

    return this.nearestInColumn(direction, cursorY, candidates)?.row ?? null;
  }

  /**
   * Whether series stacked level with each other put the later one above.
   *
   * True of a line, whose column reads a tie as the last of the joint
   * highest and the first of the joint lowest. A subclass that stacks a tie
   * the other way round answers false. Read while the graph is built in the
   * constructor, so an override returns a constant.
   *
   * @returns True when the later of two level series is the higher one
   */
  protected get laterSeriesAbove(): boolean {
    return true;
  }

  /**
   * Whether one series lies below another in a column: its value is lower,
   * or the two are level and the series order stacks it below
   * ({@link LineTrace.laterSeriesAbove}).
   *
   * The one order Up and Down walk and Control + Up and Down jump to the
   * ends of. Level series are stacked rather than refused: refusing a tie
   * made a point two series share a dead end for Up and Down, although
   * another series sits at that very cell.
   *
   * Values the same but for float noise are level
   * (`MathUtil.nearlyEqualRelative`). Values computed two ways carry that
   * noise, and compared exactly a tie the chart draws as one point became an
   * order of its own: 0.1 + 0.2 stood above 0.3. The margin is a billionth
   * of the values' own size, so small values keep their order however small
   * they are: a series at 1e-12 lies below one at 5e-11, and a KDE's tail of
   * 9.4e-28 above a curve that is 0 there.
   *
   * Being level is not transitive: a can be level with b, and b with c,
   * while a lies below c. Values that close read the same, so at worst the
   * order the series are scanned in decides which of them is the top or the
   * nearest.
   *
   * @param a - One series, by row and its value in the column
   * @param a.row - Its row
   * @param a.y - Its value
   * @param b - The other
   * @param b.row - Its row
   * @param b.y - Its value
   * @returns True when `a` is below `b`
   */
  protected liesBelow(a: { row: number; y: number }, b: { row: number; y: number }): boolean {
    if (!MathUtil.nearlyEqualRelative(a.y, b.y)) {
      return a.y < b.y;
    }
    return this.laterSeriesAbove ? a.row < b.row : a.row > b.row;
  }

  /**
   * Of the other series in the cursor's column, the nearest above or below
   * the cursor in the order {@link LineTrace.liesBelow} reads.
   *
   * The values are compared with each other, never through their distance to
   * the cursor: a difference rounds to the nearest double, and two candidates
   * whose distances rounded alike were taken as tied and one of them was
   * passed over. At -6.57 on the Altair KDE example the distances from 0.012
   * to 9.4e-28 and to 0 are one double, so Down from 0.012 took the later
   * curve, at 0, as the nearer and never reached the one at 9.4e-28. A
   * candidate level with the cursor is placed at the cursor's own value, so
   * the series order alone decides between the series of a tie and the tie
   * is walked one series at a time.
   *
   * @param direction - UPWARD for the nearest series above, DOWNWARD for the nearest below
   * @param cursorY - The value at the cursor
   * @param candidates - The other series, each with its value in this column
   * @returns The nearest candidate that way, or null when there is none
   */
  protected nearestInColumn<T extends { row: number; y: number }>(
    direction: 'UPWARD' | 'DOWNWARD',
    cursorY: number,
    candidates: readonly T[],
  ): T | null {
    const cursor = { row: this.row, y: cursorY };
    let best: { candidate: T; at: { row: number; y: number } } | null = null;
    for (const candidate of candidates) {
      const level = MathUtil.nearlyEqualRelative(candidate.y, cursorY);
      const at = { row: candidate.row, y: level ? cursorY : candidate.y };
      const liesThatWay = direction === 'UPWARD'
        ? this.liesBelow(cursor, at)
        : this.liesBelow(at, cursor);
      if (!liesThatWay) {
        continue;
      }
      const nearer = best === null
        || (direction === 'UPWARD' ? this.liesBelow(at, best.at) : this.liesBelow(best.at, at));
      if (nearer) {
        best = { candidate, at };
      }
    }
    return best?.candidate ?? null;
  }

  /**
   * Finds the column index for a given X value in a specific line
   * Uses strict equality (===) for X value matching. Protected so a subclass
   * that chooses the series differently (a radar, by series order) still finds
   * that series' column the same way.
   * @param row The line index
   * @param xValue The X value to find
   * @returns The column index, or -1 if not found
   */
  protected findColumnByXValue(row: number, xValue: number | string): number {
    return this.xIndex[row]?.firstColumn.get(xValue) ?? -1;
  }

  /**
   * The per-series x index, built on the first lookup.
   *
   * See {@link seriesXIndex} for why the result never has to be invalidated.
   * @returns One entry per series, in series order
   */
  private get xIndex(): {
    firstColumn: Map<number | string, number>;
    unique: boolean;
  }[] {
    this.seriesXIndex ??= this.points.map((line) => {
      const firstColumn = new Map<number | string, number>();
      let unique = true;
      for (let col = 0; col < line.length; col++) {
        const { x } = line[col];
        if (typeof x === 'number' && Number.isNaN(x)) {
          continue;
        }
        if (firstColumn.has(x)) {
          unique = false;
        } else {
          firstColumn.set(x, col);
        }
      }
      return { firstColumn, unique };
    });
    return this.seriesXIndex;
  }

  /**
   * Finds the column of a series holding exactly this (x, y) pair.
   *
   * The index names the first column carrying `xValue`, which is the only
   * candidate while the series visits each x once. A series that repeats one
   * -- a closed contour -- can carry the same x again with a different y, so
   * that case keeps the scan.
   * @param row The line index
   * @param xValue The X value to match
   * @param yValue The Y value to match
   * @returns The column index, or -1 if the series has no such point
   */
  private findColumnByPoint(
    row: number,
    xValue: number | string,
    yValue: number | null,
  ): number {
    const index = this.xIndex[row];
    if (index === undefined) {
      return -1;
    }
    if (!index.unique) {
      return this.points[row].findIndex(
        point => point.x === xValue && point.y === yValue,
      );
    }

    const col = index.firstColumn.get(xValue);
    if (col === undefined || this.points[row][col].y !== yValue) {
      return -1;
    }
    return col;
  }

  protected mapToSvgElements(
    selectors?: string[],
  ): (SVGElement[] | SVGElement)[][] | null {
    if (!selectors || selectors.length !== this.lineValues.length) {
      return null;
    }

    // Try element-based approach first (e.g. Recharts individual dot circles).
    // If the selector matches multiple DOM elements whose count equals the
    // expected data points, use them directly — no path parsing needed.
    const elementBased = this.mapViaDomElements(selectors);
    // Fall back to path-based approach: parse coordinates from a single
    // <path>, <polyline> or <polygon> element per series and create
    // synthetic circles.
    const mapped = elementBased ?? this.mapViaPathParsing(selectors);

    return this.drawsPointsReversed && mapped !== null
      ? mapped.map(row => [...row].reverse())
      : mapped;
  }

  /**
   * Whether the chart draws this layer's points in the opposite order from the
   * one the payload lists them in.
   *
   * Both mappers above hand back one element per point in the order the
   * library* drew them: a path's vertices come out in path order, and a
   * series' markers sit in the DOM in the order they were added. Neither
   * notices that a reversed axis put the first-listed point at the far end of
   * the chart. An adapter that has reversed its payload to read the chart the
   * way it is drawn says so with `domMapping.pointOrder`, and the two lists
   * are paired back up here (#1007).
   *
   * Reversing the resolved elements rather than the payload keeps this to the
   * highlight: the announcement, the pan and the braille all follow
   * `layer.data`, which the adapter has already put in drawn order.
   */
  private get drawsPointsReversed(): boolean {
    return this.layer.domMapping?.pointOrder === 'reverse';
  }

  /**
   * The elements whose geometry is the line itself, for renderers that need
   * the drawn shape rather than the points on it.
   *
   * See {@link lineElements} for why the highlight markers are not that shape.
   * Empty when this trace's markers are the chart's own, in which case the
   * caller should fall back to them.
   */
  public getGeometryElements(): SVGElement[] {
    return [...this.lineElements];
  }

  /**
   * Element-based SVG mapping: select all matching elements per selector
   * and use them directly for highlighting (like BarTrace does).
   * Works when the charting library renders individual dot/circle elements.
   */
  private mapViaDomElements(selectors: string[]): (SVGElement[] | SVGElement)[][] | null {
    const svgElements: (SVGElement[] | SVGElement)[][] = [];
    let allFailed = true;

    for (let r = 0; r < selectors.length; r++) {
      // Pass shouldClone=false so we DON'T mutate the DOM by inserting a
      // hidden clone after every match. Inserting a clone shifts
      // :nth-child(N) indices for subsequent iterations: a multi-series
      // line chart with sibling <path> elements in the same <g> ends up
      // with iteration r=1 matching the clone of path0 (instead of path1)
      // and r=2 matching the clone of clone of path0, etc. The downstream
      // mapViaPathParsing then reads series 0's `d` for every series, so
      // all highlights collapse onto series 0 even though navigation
      // announcement (which uses lineValues, not the DOM) is correct.
      // Highlighting always re-clones via Svg.createHighlightElement, so
      // we don't need the pre-cloned hidden elements.
      //
      // Only elements drawn where they stand are marks. matplotlib writes a
      // marked line's marker shape into a `<defs>` inside the line's own
      // group, so py-maidr's `g[id='maidr-…'] path` matches the stroke and
      // that template: on a line of two points the two matches were taken
      // for the points' marks, and the second point outlined the template,
      // which draws nothing. Path parsing below already leaves it out.
      const elements = LineTrace.drawnMatches(selectors[r]);
      const cells = elements.length === this.lineValues[r].length
        ? elements
        : this.alignWithMeasuredPoints(elements, r);
      if (elements.length === 0 || cells === null) {
        svgElements.push([]);
        continue;
      }
      allFailed = false;
      svgElements.push(cells);
      this.offerStrokeBeside(elements);
    }

    return allFailed ? null : svgElements;
  }

  /**
   * Pairs a series' marks with its points that have a value, when the layer
   * says a point with no value draws no mark (`domMapping.emptyPoints`).
   *
   * AnyChart draws three markers for `[1, null, 3, 2.5]`. Without the hint
   * the count differs from the points', so the series falls back to path
   * parsing, which reads the markers' outlines as vertices and draws its own
   * circles a marker's radius away from them -- or, for a polar column's
   * wedges, at the chart's centre. With it, each mark goes to the next point
   * in drawn order that has a value, and a gap gets an empty cell, as
   * {@link markersAlongPieces} gives one: moving onto it outlines nothing.
   * An empty cell rather than a placeholder element, because a placeholder
   * has a centre (the page's origin) that hovering would find.
   *
   * Only an exact count is paired; any other is left to path parsing, as it
   * is without the hint. Cells are built in drawn order, as the marks are;
   * {@link mapToSvgElements} puts a reversed series back in data order.
   *
   * @param elements - The series' marks, in drawn order
   * @param row - Index of the series
   * @returns One cell per point in drawn order, or null when the marks
   *   cannot be paired
   */
  private alignWithMeasuredPoints(
    elements: SVGElement[],
    row: number,
  ): (SVGElement[] | SVGElement)[] | null {
    if (this.layer.domMapping?.emptyPoints !== 'omitted') {
      return null;
    }

    const values = this.lineValues[row];
    const count = values.length;
    const measured = Array.from({ length: count }, (_, drawn) =>
      isMeasured(values[this.drawsPointsReversed ? count - 1 - drawn : drawn]));
    if (elements.length !== measured.filter(Boolean).length) {
      return null;
    }

    let next = 0;
    return measured.map(hasValue => (hasValue ? elements[next++] : []));
  }

  /**
   * Records the stroke the chart drew through a series' own markers, when
   * there is one to find.
   *
   * A chart that renders a dot per point usually draws the line through them
   * as well, in the same group -- a radar's polygon, a Recharts line's path --
   * and that line is the series' shape where the dots are only its vertices.
   * The selector named the dots, so the line is the one sibling of theirs that
   * draws a stroke. It is offered as geometry so a renderer that wants the
   * shape has it; nothing else about the trace reads it.
   *
   * Nothing is offered when the answer is unclear: markers spread over several
   * groups, a group with two strokes in it (a line and its area), a stroke
   * that does not reach the markers. A wrong shape on the display is worse
   * than none.
   *
   * @param markers - The chart's own elements for one series
   */
  protected offerStrokeBeside(markers: readonly SVGElement[]): void {
    const stroke = LineTrace.strokeBeside(markers);
    if (stroke !== null) {
      this.lineElements.push(stroke);
    }
  }

  /**
   * The one stroke drawn alongside a series' markers, or null.
   * @param markers - The chart's own elements for one series
   */
  private static strokeBeside(markers: readonly SVGElement[]): SVGElement | null {
    const parent = markers[0]?.parentElement ?? null;
    if (parent === null || markers.some(marker => marker.parentElement !== parent)) {
      return null;
    }

    const isStroke = (element: Element | null): element is SVGElement => {
      if (element === null) {
        return false;
      }
      const tag = element.tagName.toLowerCase();
      return (tag === 'path' || tag === 'polyline' || tag === 'polygon')
        && !markers.includes(element as SVGElement)
        && !Svg.isOwned(element as SVGElement);
    };

    // In the markers' own group first. Failing that, the group's immediate
    // neighbours: a chart that keeps the dots in a group of their own draws
    // the stroke right beside that group, and a radar's polygon sits before
    // the group of its vertices. Only the neighbours -- further out is the
    // whole chart, where every other series' stroke is a candidate too.
    let strokes = Array.from(parent.children).filter(isStroke);
    if (strokes.length === 0) {
      strokes = [parent.previousElementSibling, parent.nextElementSibling].filter(isStroke);
    }

    // The stroke has to run through the markers. A spine or a gridline that
    // happens to share the group is a stroke too, and it lies along an edge
    // the markers never reach; and of the two polygons either side of a
    // radar series' dots, only its own spans every one of them.
    const slack = 4;
    const reaching = strokes.filter((stroke) => {
      const box = stroke.getBoundingClientRect();
      return markers.every((marker) => {
        const mark = marker.getBoundingClientRect();
        const cx = mark.left + mark.width / 2;
        const cy = mark.top + mark.height / 2;
        return cx >= box.left - slack && cx <= box.right + slack
          && cy >= box.top - slack && cy <= box.bottom + slack;
      });
    });
    return reaching.length === 1 ? reaching[0] : null;
  }

  /**
   * Path-based SVG mapping: find a single <path>, <polyline> or <polygon> per
   * selector, parse data point coordinates from its attributes, and create
   * synthetic circle elements for highlighting.
   *
   * Supports M/L commands (linear paths) and C commands (cubic bezier curves).
   * A polygon is read exactly as a polyline is: both list their vertices in
   * `points`, and closing the shape adds none. gridSVG, which R renders
   * through, writes every filled band -- `geom_area()`, `geom_ribbon()`,
   * `cdplot()` -- and every `geom_polygon()` as a `<polygon>`, and a series
   * that fell through both branches had no vertices, so no markers and no
   * highlight, while it went on announcing every point (#1273).
   */
  private mapViaPathParsing(selectors: string[]): (SVGElement[] | SVGElement)[][] | null {
    const svgElements: (SVGElement[] | SVGElement)[][] = [];
    let allFailed = true;

    // Which series name each selector, in order. Most producers give every
    // series a selector of its own, resolving to one element (py-maidr's
    // `g[id='maidr-<uuid>'] path`). Two name one selector for several:
    //   - Vega-Lite, for a line mark with a colour encoding, names one
    //     selector for every series, and it matches a path per series, one in
    //     each of N sibling groups;
    //   - py-maidr names a contour level's path for each island of the level,
    //     because matplotlib draws a level as one path with a subpath per
    //     island.
    // So the k-th series naming a shared selector reads the selector's k-th
    // subpath when it resolves to one element with a subpath for each of the
    // series, and its k-th match otherwise. Deciding this for the layer as a
    // whole, as it once was, sent every series of a contour with one island
    // level to the matches of the first series' selector, and every series
    // but the first had no highlight.
    const namedBy = new Map<string, number[]>();
    selectors.forEach((selector, r) => {
      namedBy.set(selector, [...(namedBy.get(selector) ?? []), r]);
    });
    // How many of the series naming each shared selector found no element.
    const unplaced = new Map<string, number>();

    for (let r = 0; r < selectors.length; r++) {
      const sharing = namedBy.get(selectors[r]) ?? [r];
      let lineElement: SVGElement | null;
      let runs: ShapeOutline[];
      // Whether the series is drawn by the whole of the element, rather than
      // by one subpath of it.
      let whole = true;
      if (sharing.length > 1) {
        ({ lineElement, runs, whole } = this.sharedElement(selectors[r], sharing.indexOf(r), sharing.length));
        if (lineElement === null) {
          unplaced.set(selectors[r], (unplaced.get(selectors[r]) ?? 0) + 1);
        }
      } else {
        // A unique selector may match several elements, in which case the
        // series is drawn in pieces: gridSVG splits a line broken by an
        // interior NA into sibling polylines (`...1a`, `...1b`), and a base R
        // selector of the form `#grob polyline` matches every polyline in the
        // grob. Reading the first piece alone stretched the whole series
        // along it.
        //
        // Only elements that draw count as pieces. matplotlib writes a line's
        // marker shape into a `<defs>` inside the line's own group, so
        // py-maidr's `g[id='maidr-…'] path` matches the stroke and that
        // template both, and joining them put every marker after the first on
        // the template's vertices round the origin. A hidden copy MAIDR
        // inserted is not a piece either.
        const matches = Svg.selectAllElements(selectors[r], false);
        const pieces = matches.filter(LineTrace.drawsPiece);
        if (pieces.length > 1) {
          this.lineElements.push(...pieces);
          const markers = this.markersAlongPieces(pieces, r);
          if (markers.length > 0) {
            allFailed = false;
          }
          svgElements.push(markers);
          continue;
        }
        lineElement = pieces[0] ?? matches[0] ?? null;
        runs = lineElement === null ? [] : this.readRuns(lineElement);
      }
      if (!lineElement) {
        svgElements.push([]);
        continue;
      }

      if (!this.lineElements.includes(lineElement)) {
        this.lineElements.push(lineElement);
      }

      const coordinates: LinePoint[] = runs.flatMap(run => run.vertices.map(({ x, y }) => ({ x, y })));

      // A series with gaps drawn as ONE path whose subpaths skip them -- MUI
      // X Charts draws `[5, null, 10]` as `M65,255Z M380,20Z` -- has a vertex
      // per reading, not per point. Placing every point by its x along those
      // vertices put the markers after a gap one sample off, and on a
      // category axis, where x is not a number, all at the first vertex.
      // When the counts say so, the vertices are the readings in order, which
      // is how a series drawn in several pieces is already read.
      const measured = this.points[r].filter(point => isMeasured(toBarValue(point.y))).length;
      if (whole && measured < this.points[r].length && coordinates.length === measured) {
        const markers = this.markersAlongPieces([lineElement], r);
        if (markers.length > 0) {
          allFailed = false;
        }
        svgElements.push(markers);
        continue;
      }

      this.reconcilePathCoordinates(coordinates, r, runs);

      // Where every marker of this series goes, worked out before any of
      // them is drawn: the whole series is created and inserted in one go,
      // and a series that turns out to be unusable never touches the
      // document at all.
      const centres: { cx: number | string; cy: number }[] = [];
      let lineFailed = false;
      for (const coordinate of coordinates) {
        // `toBarValue` so a gap reaches the same branch a NaN already did:
        // there is no y to put a marker at. A series carrying one therefore
        // gets no synthesized highlight at all, which is the existing
        // behaviour for an unusable coordinate rather than a new limitation --
        // and only affects charts whose highlight maidr draws itself.
        const markerY = toBarValue(coordinate.y);
        if (Number.isNaN(Number(coordinate.x)) || !Number.isFinite(markerY)) {
          lineFailed = true;
          break;
        }
        centres.push({ cx: coordinate.x, cy: markerY });
      }
      if (lineFailed) {
        svgElements.push([]);
        continue;
      }
      const linePointElements = Svg.createCircleElements(centres, lineElement);
      if (linePointElements.length > 0) {
        allFailed = false;
      }
      svgElements.push(linePointElements);
    }

    // The series that found nothing announce every point and outline none,
    // which nobody listening would notice. The layer's other series still
    // highlight, so the warning that a layer resolved to nothing at all
    // does not fire.
    if (unplaced.size > 0) {
      const which = [...unplaced]
        .map(([selector, count]) =>
          `${count} of the ${namedBy.get(selector)?.length ?? count} series naming "${selector}"`)
        .join('; ');
      warnSelectors(
        this.layer,
        `Could not place ${which}: a selector several series name has to match an element for `
        + 'each of them, or a single element with a subpath for each, and those series have no '
        + 'highlight.',
      );
    }

    if (allFailed) {
      return null;
    }
    return svgElements;
  }

  /**
   * The live elements a series' selector matches that are drawn where they
   * stand; see {@link drawsPiece}.
   * @param selector - The series' selector
   * @returns The matches, in document order, without templates or copies
   */
  protected static drawnMatches(selector: string): SVGElement[] {
    return Svg.selectAllElements(selector, false).filter(LineTrace.drawsPiece);
  }

  /**
   * Whether a matched element is drawn where it stands: not a template inside
   * `<defs>` (or a clip path, marker, symbol, pattern or mask, which are only
   * drawn by reference), and not a copy MAIDR inserted.
   * @param element - An element a series' selector matched
   * @returns True when it can be a piece of the series' stroke
   */
  private static drawsPiece(element: SVGElement): boolean {
    return !Svg.isOwned(element)
      && element.closest('defs, clipPath, marker, symbol, pattern, mask') === null;
  }

  /**
   * The element a series reads when several series name its selector, and
   * the vertices it reads from it.
   *
   * @param selector - The selector the series share
   * @param rank - Which of them this series is, in the layer's order
   * @param count - How many series name the selector
   * @returns The element, the runs of vertices this series reads from it, and
   *   whether those are all of its vertices; no element when there is none for
   *   it
   */
  private sharedElement(
    selector: string,
    rank: number,
    count: number,
  ): { lineElement: SVGElement | null; runs: ShapeOutline[]; whole: boolean } {
    const matches = Svg.selectAllElements(selector, false);
    if (matches.length === 1) {
      // A subpath of a single vertex draws nothing, and py-maidr emits no
      // series for one.
      const subpaths = this.readRuns(matches[0]).filter(run => run.vertices.length > 1);
      if (subpaths.length === count) {
        return { lineElement: matches[0], runs: [subpaths[rank]], whole: false };
      }
    }
    const lineElement = matches[rank] ?? null;
    return {
      lineElement,
      runs: lineElement === null ? [] : this.readRuns(lineElement),
      whole: true,
    };
  }

  /**
   * The vertices an element draws, subpath by subpath: a `<path>`'s, or a
   * `<polyline>`'s or `<polygon>`'s `points` as one run, which a polygon
   * closes. Empty for anything else.
   * @param element - The element a series' selector resolved to
   * @returns Its runs of vertices
   */
  private readRuns(element: Element): ShapeOutline[] {
    if (element instanceof SVGPathElement) {
      return Svg.pathSubpaths(element.getAttribute(Constant.D) || Constant.EMPTY);
    }
    const vertices = this.readVertices(element).map(({ x, y }) => ({ x: Number(x), y: Number(y) }));
    return vertices.length === 0
      ? []
      : [{ vertices, closed: element.tagName.toLowerCase() === 'polygon' }];
  }

  /**
   * The vertices an element draws, in drawing order: a `<path>`'s command
   * endpoints, or a `<polyline>`/`<polygon>`'s `points`. Empty for anything
   * else.
   * @param element - The element a series' selector resolved to
   * @returns Its vertices
   */
  private readVertices(element: Element): LinePoint[] {
    const coordinates: LinePoint[] = [];
    if (element instanceof SVGPathElement) {
      const pathD = element.getAttribute(Constant.D) || Constant.EMPTY;
      coordinates.push(...Svg.pathVertices(pathD));
    } else if (LineTrace.listsPoints(element)) {
      const pointsAttr
        = element.getAttribute(Constant.POINTS) || Constant.EMPTY;
      const strCoords = pointsAttr.split(/\s+/).filter(Boolean);
      for (const coordinate of strCoords) {
        const [x, y] = coordinate.split(Constant.COMMA);
        coordinates.push({
          x: Number.parseFloat(x),
          y: Number.parseFloat(y),
        });
      }
    }
    return coordinates;
  }

  /**
   * Markers for a series drawn as several elements, one cell per data point.
   *
   * The pieces' vertices are joined in document order, which is the order the
   * producer drew them in, and matched to the series' real readings -- a
   * point with no y is where the line breaks, and is drawn by no vertex. Where
   * there is a vertex per reading they pair up in order; otherwise (a piece
   * the renderer simplified) each reading is placed by its x along the joined
   * vertices, which puts it on the piece whose x range holds it. A point with
   * no y gets no marker, an empty cell, so moving onto it outlines nothing.
   *
   * @param pieces - The elements the series' selector matched, in document order
   * @param row - Index of the series
   * @returns One cell per data point, in drawn order, or empty when the
   * pieces cannot be placed
   */
  private markersAlongPieces(
    pieces: readonly SVGElement[],
    row: number,
  ): (SVGElement[] | SVGElement)[] {
    const edge = pieces.flatMap(piece => this.readVertices(piece));
    const points = this.points[row];
    const count = points.length;
    // Cells are built in drawn order, as the single-element path builds them;
    // `mapToSvgElements` puts a reversed series back in data order.
    const dataIndex = (drawn: number): number =>
      this.drawsPointsReversed ? count - 1 - drawn : drawn;
    const readings = Array.from({ length: count }, (_, drawn) => drawn)
      .filter(drawn => isMeasured(toBarValue(points[dataIndex(drawn)].y)));
    if (readings.length === 0 || edge.length === 0) {
      return [];
    }

    let placed: LinePoint[];
    if (edge.length === readings.length) {
      placed = edge;
    } else if (edge.length >= 2) {
      placed = this.interpolateAlongEdge(
        edge,
        row,
        Number(edge[0].x),
        Number(edge[edge.length - 1].x),
        0,
        readings.map(dataIndex),
      );
    } else {
      return [];
    }
    if (placed.some(v => !Number.isFinite(Number(v.x)) || !Number.isFinite(Number(v.y)))) {
      return [];
    }

    const circles = Svg.createCircleElements(
      placed.map(v => ({ cx: v.x, cy: Number(v.y) })),
      pieces[0],
    );
    const cells: (SVGElement[] | SVGElement)[] = Array.from({ length: count }, () => []);
    readings.forEach((drawn, k) => {
      cells[drawn] = circles[k];
    });
    return cells;
  }

  /**
   * Reconciles the vertices parsed out of a rendered `<path>` with the number
   * of data points in a series, mutating `coordinates` in place so it ends up
   * one entry per data point in data order.
   *
   * SVG renderers (e.g. Plotly) may simplify a path by dropping collinear
   * vertices, leaving fewer coordinates than data points; those are recovered
   * by interpolating along the surviving segments. Extra vertices are dropped
   * from the end, which is right for a straight polyline whose vertices are
   * its data points — subclasses whose rendered geometry has vertices that are
   * not data points (see {@link StepTrace}) override this.
   * @param coordinates - Vertices parsed from the path, mutated in place
   * @param row - Index of the series these coordinates belong to
   * @param _runs - The same vertices, subpath by subpath, for a subclass that
   * needs to know where the path breaks and closes (see `ContourTrace`)
   */
  protected reconcilePathCoordinates(
    coordinates: LinePoint[],
    row: number,
    _runs?: readonly ShapeOutline[],
  ): void {
    const expected = this.lineValues[row].length;
    if (coordinates.length === expected) {
      return;
    }

    if (coordinates.length >= 2 && coordinates.length < expected) {
      const full = this.interpolateAlongEdge(
        coordinates,
        row,
        Number(coordinates[0].x),
        Number(coordinates[coordinates.length - 1].x),
      );
      coordinates.length = 0;
      coordinates.push(...full);
    } else if (coordinates.length < expected) {
      while (coordinates.length < expected) {
        coordinates.push({ x: Number.NaN, y: Number.NaN });
      }
    } else {
      coordinates.length = expected;
    }
  }

  /**
   * One vertex per data point, placed along an edge by x.
   *
   * Each point's x is mapped linearly from the series' x range onto
   * `[xMin, xMax]`, and its y is read off the edge there: at a vertex within
   * `snapWithin` of that x, the vertex itself; otherwise interpolated along
   * the segment that spans it. This is how a simplified path gets its dropped
   * points back, and how a band drawn with more vertices than it has samples
   * finds the samples among them (see `AreaTrace`).
   *
   * @param edge - Vertices in drawing order
   * @param row - Index of the series the edge belongs to
   * @param xMin - The SVG x the series' first x maps onto
   * @param xMax - The SVG x the series' last x maps onto
   * @param snapWithin - How close in x a vertex has to be to a point to stand
   * in for it exactly; 0 always interpolates
   * @param only - The indices of the points to place, in the order to place
   * them; every point when omitted. The first and last of them map onto
   * `xMin` and `xMax`.
   * @returns One vertex per data point placed, in the order placed
   */
  protected interpolateAlongEdge(
    edge: readonly LinePoint[],
    row: number,
    xMin: number,
    xMax: number,
    snapWithin = 0,
    only?: readonly number[],
  ): LinePoint[] {
    const expected = only === undefined ? this.lineValues[row].length : only.length;
    const dataPoints = only === undefined
      ? this.points[row]
      : only.map(i => this.points[row][i]);
    // A category is placed by its position on the axis (see numericX):
    // `Number('Q2')` is NaN, which put every point of a path drawn with fewer
    // vertices than points -- Plotly drops the middle of a straight run -- at
    // its first vertex.
    const dataXMin = this.numericX(dataPoints[0].x);
    const dataXMax = this.numericX(dataPoints[dataPoints.length - 1].x);
    const dataXRange = dataXMax - dataXMin;

    const svgXs = Array.from({ length: expected }, (_, i) => {
      const dataX = this.numericX(dataPoints[i].x);
      return dataXRange > 0
        ? xMin + ((dataX - dataXMin) / dataXRange) * (xMax - xMin)
        : xMin;
    });
    // Where both the edge and the points ascend in x, the segment holding
    // a point can never lie before the segment holding the point before
    // it, so each search carries on from where the last one stopped rather
    // than starting at the first vertex again -- one pass over the
    // vertices for the whole series instead of one per point. That is the
    // ordinary case: a series is listed in x order and a path is drawn
    // left to right, and this is reached whenever the renderer simplified
    // the path, which Plotly and matplotlib both do by default on a dense
    // line. Where either sequence doubles back the shortcut would settle on
    // the wrong segment, so the cursor stays at zero and the search is the
    // exhaustive one it was.
    const ascending = ascends(svgXs)
      && edge.every((vertex, j) =>
        j === 0 || Number(edge[j - 1].x) <= Number(vertex.x));

    const full: LinePoint[] = [];
    let from = 0;
    for (let i = 0; i < expected; i++) {
      const svgX = svgXs[i];

      const vertex = snapWithin > 0
        ? edge.find(candidate => Math.abs(Number(candidate.x) - svgX) <= snapWithin)
        : undefined;
      if (vertex !== undefined) {
        full.push({ x: Number(vertex.x), y: Number(vertex.y) });
        continue;
      }

      // Find y by interpolating along the simplified path segments
      let svgY = Number(edge[0].y);
      for (let j = from; j < edge.length - 1; j++) {
        const cjx = Number(edge[j].x);
        const cj1x = Number(edge[j + 1].x);
        if (svgX >= cjx - 0.01 && svgX <= cj1x + 0.01) {
          const segLen = cj1x - cjx;
          const t = segLen > 0 ? (svgX - cjx) / segLen : 0;
          svgY = Number(edge[j].y) + t * (Number(edge[j + 1].y) - Number(edge[j].y));
          if (ascending) {
            from = j;
          }
          break;
        }
      }
      full.push({ x: svgX, y: svgY });
    }
    return full;
  }

  /**
   * Whether an element carries its vertices in a `points` attribute.
   *
   * `<polyline>` and `<polygon>` both do, in the same `x,y x,y` form; the
   * only difference between them is the closing segment, which adds no
   * vertex. Decided by tag rather than by `instanceof`: jsdom defines neither
   * interface, and a check that throws on the element it is asked about
   * answers nothing.
   *
   * @param element - The element a series' selector resolved to
   * @returns True for a polyline or a polygon
   */
  private static listsPoints(element: Element): boolean {
    const tag = element.tagName.toLowerCase();
    return tag === 'polyline' || tag === 'polygon';
  }

  public override get state(): TraceState {
    const baseState = super.state;
    if (baseState.empty)
      return baseState;

    const isMultiline = this.points.length > 1;
    const group = isMultiline ? this.currentGroup : undefined;
    // Add the plotType field for non-empty states
    const stateWithPlotType = {
      ...baseState,
      plotType: this.spokenPlotType(t(isMultiline ? 'model.plotTypeMultiline' : 'model.plotTypeSingleLine')),
      ...(isMultiline && { groupCount: this.points.length }),
      ...(group && { group }),
    };

    // Check for intersection at current (x, y)
    const intersections = this.findIntersections();
    if (intersections.length > 1) {
      return { ...stateWithPlotType, intersections };
    }
    return stateWithPlotType;
  }

  protected mapSvgElementsToCenters():
    | { x: number; y: number; row: number; col: number; element: SVGElement }[]
    | null {
    const svgElements: (SVGElement | SVGElement[])[][] | null = this.highlightValues;

    if (!svgElements) {
      return null;
    }

    const centers: {
      x: number;
      y: number;
      row: number;
      col: number;
      element: SVGElement;
    }[] = [];
    for (let row = 0; row < svgElements.length; row++) {
      for (let col = 0; col < svgElements[row].length; col++) {
        const element = svgElements[row][col];
        const targetElement = Array.isArray(element) ? element[0] : element;
        if (targetElement) {
          const bbox = targetElement.getBoundingClientRect();
          centers.push({
            x: bbox.x + bbox.width / 2,
            y: bbox.y + bbox.height / 2,
            row,
            col,
            element: targetElement,
          });
        }
      }
    }

    return centers;
  }

  public findNearestPoint(
    x: number,
    y: number,
  ): NearestPoint | null {
    // Rebuild stale centers lazily: scroll/resize invalidated the cached
    // viewport coordinates (see stopViewportWatch).
    if (this.highlightCentersDirty) {
      this.highlightCenters = this.mapSvgElementsToCenters();
      this.highlightCentersDirty = false;
    }

    // loop through highlightCenters to find nearest point
    if (!this.highlightCenters) {
      return null;
    }

    let nearestDistance = Infinity;
    let nearestIndex = -1;

    for (let i = 0; i < this.highlightCenters.length; i++) {
      const center = this.highlightCenters[i];
      const distance = Math.hypot(center.x - x, center.y - y);
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearestIndex = i;
      }
    }

    if (nearestIndex === -1) {
      return null;
    }

    return {
      element: this.highlightCenters[nearestIndex].element,
      row: this.highlightCenters[nearestIndex].row,
      col: this.highlightCenters[nearestIndex].col,
      centerX: this.highlightCenters[nearestIndex].x,
      centerY: this.highlightCenters[nearestIndex].y,
    };
  }

  /**
   * Check if two line segments intersect and return the intersection point
   * Uses parametric line intersection formula
   * @param p1 Start point of first segment
   * @param p1.x X coordinate of start point of first segment
   * @param p1.y Y coordinate of start point of first segment
   * @param p2 End point of first segment
   * @param p2.x X coordinate of end point of first segment
   * @param p2.y Y coordinate of end point of first segment
   * @param p3 Start point of second segment
   * @param p3.x X coordinate of start point of second segment
   * @param p3.y Y coordinate of start point of second segment
   * @param p4 End point of second segment
   * @param p4.x X coordinate of end point of second segment
   * @param p4.y Y coordinate of end point of second segment
   * @returns Intersection point {x, y} if segments intersect, null otherwise
   */
  private getSegmentIntersection(
    p1: { x: number; y: number },
    p2: { x: number; y: number },
    p3: { x: number; y: number },
    p4: { x: number; y: number },
  ): { x: number; y: number } | null {
    const x1 = p1.x;
    const y1 = p1.y;
    const x2 = p2.x;
    const y2 = p2.y;
    const x3 = p3.x;
    const y3 = p3.y;
    const x4 = p4.x;
    const y4 = p4.y;

    const denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);

    // Lines are parallel (no intersection or infinite intersections)
    if (Math.abs(denom) < 1e-10) {
      return null;
    }

    const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom;
    const u = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / denom;

    // Check if intersection is within both segments (t and u must be in [0, 1])
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
      const intersectX = x1 + t * (x2 - x1);
      const intersectY = y1 + t * (y2 - y1);
      return { x: intersectX, y: intersectY };
    }

    return null;
  }

  /** Tolerance for comparing intersection coordinates (for deduplication) */
  private static readonly INTERSECTION_EPSILON = 1e-6;

  /**
   * Lazily-built mapping from non-numeric x values (e.g. the date strings of
   * a candlestick moving-average layer) to ordinal positions on a shared x
   * domain. Lines may start/end at different offsets (a long-window moving
   * average starts later than a short-window one), so per-line column indices
   * are not comparable across lines; instead each line's x sequence is merged
   * into one ordered domain, preserving relative order. Built once per
   * instance — trace data is immutable (live-data updates rebuild the trace).
   *
   * Complexity: near-linear when lines are consistent subsequences of one
   * shared domain (the moving-average case — indexOf hits at the merge cursor
   * and splice appends). Lines that disagree on relative order degrade toward
   * O(points × domain) in the worst case; acceptable for a one-time build.
   */
  private xOrdinalMap: Map<string, number> | null = null;

  private getXOrdinalMap(): Map<string, number> {
    if (this.xOrdinalMap) {
      return this.xOrdinalMap;
    }

    const domain: string[] = [];
    const seen = new Set<string>();
    for (const line of this.points) {
      let insertAt = 0;
      for (const point of line) {
        const key = String(point.x);
        if (seen.has(key)) {
          // Already placed. If it sits at/after the merge cursor, advance
          // past it; if it sits before the cursor the lines disagree on
          // order — keep the earlier position.
          const existing = domain.indexOf(key, insertAt);
          if (existing !== -1) {
            insertAt = existing + 1;
          }
        } else {
          seen.add(key);
          domain.splice(insertAt, 0, key);
          insertAt += 1;
        }
      }
    }

    this.xOrdinalMap = new Map(domain.map((key, index) => [key, index]));
    return this.xOrdinalMap;
  }

  /**
   * Numeric x coordinate for intersection geometry, and for placing a point
   * along a path drawn with fewer vertices than points
   * ({@link interpolateAlongEdge}). Numeric (or numeric
   * string) x values pass through unchanged; categorical values (e.g.
   * '2019-11-05') resolve to their ordinal position on the shared x domain so
   * segment-intersection math works on date/category axes too — Number()
   * alone yields NaN for them, which used to make every intersection check
   * fail. Mixing numeric and categorical x values across lines is
   * unsupported, matching the exact-match detection in findIntersections.
   * @param x The point's raw x value
   * @returns A finite coordinate, or NaN for an unknown value
   */
  private numericX(x: number | string): number {
    const numeric = Number(x);
    if (Number.isFinite(numeric)) {
      return numeric;
    }
    return this.getXOrdinalMap().get(String(x)) ?? Number.NaN;
  }

  /**
   * Find all points where the current line intersects with other lines
   * Uses line segment intersection algorithm to find crossings between data points
   * Results are cached per row and invalidated when the active row changes
   * @returns Array of intersection info containing nearest point index and intersecting line indices
   */
  private findAllIntersectionsForCurrentLine(): Array<{
    pointIndex: number;
    segmentIndex: number;
    x: number;
    y: number;
    intersectingLines: number[];
    intersectionKind: 'point' | 'slope';
  }> {
    const currentGroup = this.row;

    // Return cached results if available
    if (this.intersectionCache.has(currentGroup)) {
      return this.intersectionCache.get(currentGroup)!;
    }

    if (currentGroup < 0 || currentGroup >= this.points.length) {
      return [];
    }

    // Only check for intersections if there are multiple lines
    if (this.points.length <= 1 || !this.seriesCanMeet) {
      return [];
    }

    const currentLinePoints = this.points[currentGroup];
    if (currentLinePoints.length < 2) {
      return [];
    }

    // Collect all raw intersections first
    const rawIntersections: Array<{
      pointIndex: number;
      segmentIndex: number;
      x: number;
      y: number;
      otherLine: number;
    }> = [];

    // Numeric coordinates for segment math; categorical x values resolve to
    // ordinal positions on the shared domain (see numericX). `toBarValue`
    // for y, as the constructor uses: `Number(null)` is 0, which puts a
    // vertex on the x axis where the chart draws a gap, and every line
    // passing between that phantom vertex and the gap's neighbours would
    // then be reported as crossing this one.
    const numericLines = this.points.map(line =>
      line.map(point => ({ x: this.numericX(point.x), y: toBarValue(point.y) })),
    );
    const currentLine = numericLines[currentGroup];

    // A line sorted by ascending x lets the scan below skip segment pairs
    // whose x-ranges cannot overlap. NaN-safe: a NaN coordinate fails the
    // comparison and marks the line unsorted, forcing the exhaustive scan.
    const isSortedByX = (line: { x: number }[]): boolean => {
      for (let i = 0; i < line.length - 1; i++) {
        if (!(line[i + 1].x >= line[i].x)) {
          return false;
        }
      }
      return true;
    };
    const currentSorted = isSortedByX(currentLine);

    const checkSegmentPair = (
      segIndex: number,
      otherLine: number,
      otherSegIndex: number,
    ): void => {
      const seg1Start = currentLine[segIndex];
      const seg1End = currentLine[segIndex + 1];
      const seg2Start = numericLines[otherLine][otherSegIndex];
      const seg2End = numericLines[otherLine][otherSegIndex + 1];

      // A segment with a gap at either end is not drawn, so nothing can
      // cross it. The arithmetic below would reject a NaN endpoint anyway,
      // but only because every comparison against NaN is false; skip it
      // deliberately rather than by that accident.
      if (
        !Number.isFinite(seg1Start.y) || !Number.isFinite(seg1End.y)
        || !Number.isFinite(seg2Start.y) || !Number.isFinite(seg2End.y)
      ) {
        return;
      }

      const intersection = this.getSegmentIntersection(seg1Start, seg1End, seg2Start, seg2End);
      if (!intersection) {
        return;
      }

      // Find the nearest point on the current line to navigate to
      // Use Euclidean distance for accuracy with nearly vertical segments
      const distToStart = Math.hypot(intersection.x - seg1Start.x, intersection.y - seg1Start.y);
      const distToEnd = Math.hypot(intersection.x - seg1End.x, intersection.y - seg1End.y);
      const nearestPointIndex = distToStart <= distToEnd ? segIndex : segIndex + 1;

      rawIntersections.push({
        pointIndex: nearestPointIndex,
        segmentIndex: segIndex,
        x: intersection.x,
        y: intersection.y,
        otherLine,
      });
    };

    for (let otherLine = 0; otherLine < this.points.length; otherLine++) {
      if (otherLine === currentGroup) {
        continue;
      }

      const otherPoints = numericLines[otherLine];
      if (otherPoints.length < 2) {
        continue;
      }

      if (currentSorted && isSortedByX(otherPoints)) {
        // Both lines sorted by x: sweep with a forward-only cursor so each
        // current segment is only tested against other segments whose
        // x-range overlaps — O(n + matches) instead of O(n²), which matters
        // for daily financial series with thousands of points.
        let cursor = 0;
        for (let segIndex = 0; segIndex < currentLine.length - 1; segIndex++) {
          const segXMin = currentLine[segIndex].x;
          const segXMax = currentLine[segIndex + 1].x;
          while (cursor < otherPoints.length - 1 && otherPoints[cursor + 1].x < segXMin) {
            cursor++;
          }
          for (let k = cursor; k < otherPoints.length - 1 && otherPoints[k].x <= segXMax; k++) {
            checkSegmentPair(segIndex, otherLine, k);
          }
        }
      } else {
        // Fallback exhaustive scan for unsorted (or NaN-containing) lines.
        for (let segIndex = 0; segIndex < currentLine.length - 1; segIndex++) {
          for (let otherSegIndex = 0; otherSegIndex < otherPoints.length - 1; otherSegIndex++) {
            checkSegmentPair(segIndex, otherLine, otherSegIndex);
          }
        }
      }
    }

    // Group intersections using tolerance-based deduplication
    const groupedIntersections: Array<{
      pointIndex: number;
      segmentIndex: number;
      x: number;
      y: number;
      intersectingLines: Set<number>;
    }> = [];

    for (const raw of rawIntersections) {
      // Find existing group within tolerance
      const existingGroup = groupedIntersections.find(
        g => Math.abs(g.x - raw.x) < LineTrace.INTERSECTION_EPSILON
          && Math.abs(g.y - raw.y) < LineTrace.INTERSECTION_EPSILON,
      );

      if (existingGroup) {
        existingGroup.intersectingLines.add(raw.otherLine);
      } else {
        const intersectingLines = new Set<number>();
        intersectingLines.add(raw.otherLine);
        groupedIntersections.push({
          pointIndex: raw.pointIndex,
          segmentIndex: raw.segmentIndex,
          x: raw.x,
          y: raw.y,
          intersectingLines,
        });
      }
    }

    // Convert to final format and sort by x coordinate
    // Note: intersectingLines excludes currentGroup (only other lines)
    const result = groupedIntersections
      .map(entry => ({
        pointIndex: entry.pointIndex,
        segmentIndex: entry.segmentIndex,
        x: entry.x,
        y: entry.y,
        intersectingLines: Array.from(entry.intersectingLines).sort((a, b) => a - b),
        // Classify once during target generation so UI can announce the right
        // type. The precomputed numeric lines are passed through so
        // classification doesn't re-coerce every point per intersection —
        // Number() on categorical x strings is expensive at daily-series scale.
        intersectionKind: this.classifyIntersectionKind(
          numericLines,
          currentGroup,
          Array.from(entry.intersectingLines),
          entry.x,
          entry.y,
        ),
      }))
      .sort((a, b) => a.x - b.x);

    // Cache the result
    this.intersectionCache.set(currentGroup, result);

    return result;
  }

  /**
   * Get a formatted label for intersecting lines
   * Note: intersectingLines should only contain OTHER lines (not the current line)
   * since the user is already on the current line.
   * Names come from {@link LineTrace.groupNameAt}, as every other
   * announcement's do: the authored name, else the layer's own noun
   * (e.g. "Line 2", "Curve 2").
   * @param intersectingLines Array of line indices that intersect (excluding current line)
   * @returns Formatted string of line names (e.g., "Line A, Line B")
   */
  private getIntersectionLabel(intersectingLines: number[]): string {
    return intersectingLines.map(lineIndex => this.groupNameAt(lineIndex)).join(', ');
  }

  /**
   * Check whether a line contains a sampled point at the given coordinate.
   * Operates on the precomputed numeric coordinates (see numericX) so the
   * comparison is consistent with the segment math on categorical x axes and
   * avoids re-coercing raw values on every call.
   * @param numericLines Precomputed numeric coordinates for all lines
   * @param lineIndex The line index to inspect
   * @param x X coordinate
   * @param y Y coordinate
   * @returns True if the coordinate exists in the line's sampled points
   */
  private hasPointAtCoordinate(
    numericLines: { x: number; y: number }[][],
    lineIndex: number,
    x: number,
    y: number,
  ): boolean {
    if (lineIndex < 0 || lineIndex >= numericLines.length) {
      return false;
    }

    return numericLines[lineIndex].some(point =>
      Math.abs(point.x - x) < LineTrace.INTERSECTION_EPSILON
      && Math.abs(point.y - y) < LineTrace.INTERSECTION_EPSILON,
    );
  }

  /**
   * Classify an intersection as either point-based (sampled in SVG data) or
   * slope-based (created by segment crossing between sampled points).
   * @param numericLines Precomputed numeric coordinates for all lines
   * @param currentLine The current active line index
   * @param intersectingLines Other lines participating in this intersection
   * @param x Intersection x coordinate
   * @param y Intersection y coordinate
   * @returns Intersection kind
   */
  private classifyIntersectionKind(
    numericLines: { x: number; y: number }[][],
    currentLine: number,
    intersectingLines: number[],
    x: number,
    y: number,
  ): 'point' | 'slope' {
    // Point intersection requires both lines to contain the sampled coordinate.
    const currentHasPoint = this.hasPointAtCoordinate(numericLines, currentLine, x, y);
    if (!currentHasPoint) {
      return 'slope';
    }

    const otherHasPoint = intersectingLines.some(lineIndex =>
      this.hasPointAtCoordinate(numericLines, lineIndex, x, y),
    );

    return otherHasPoint ? 'point' : 'slope';
  }

  /**
   * Get extrema targets for the current line plot
   * Returns min, max values, and intersection points within the current group
   * @returns Array of extrema targets for navigation
   */
  public override getExtremaTargets(): ExtremaTarget[] {
    const targets: ExtremaTarget[] = [];
    const currentGroup = this.row;
    if (currentGroup < 0 || currentGroup >= this.lineValues.length) {
      return targets;
    }

    const groupValues = this.lineValues[currentGroup];
    if (!groupValues || groupValues.length === 0) {
      return targets;
    }
    // Use pre-computed min/max values instead of recalculating
    const groupMin = this.min[currentGroup];
    const groupMax = this.max[currentGroup];
    // Find indices of min/max values: every point within a billionth of the
    // layer's range of one, so a KDE's 9.4e-28 is the same minimum as its 0.
    const span = this.valueSpan;
    const maxIndices: number[] = [];
    const minIndices: number[] = [];
    for (let index = 0; index < groupValues.length; index++) {
      const value = groupValues[index];
      if (MathUtil.nearlyEqualInRange(value, groupMax, span)) {
        maxIndices.push(index);
      }
      if (MathUtil.nearlyEqualInRange(value, groupMin, span)) {
        minIndices.push(index);
      }
    }

    // Add max targets
    for (const maxIndex of maxIndices) {
      targets.push({
        ...extremumAt(t('model.extremaMaxPoint'), this.getPointLabel(maxIndex)),
        value: groupMax,
        pointIndex: maxIndex,
        segment: 'line',
        type: 'max',
        navigationType: 'point',
        xValue: this.points[this.row]?.[maxIndex]?.x,
      });
    }

    // Add min target
    for (const minIndex of minIndices) {
      targets.push({
        ...extremumAt(t('model.extremaMinPoint'), this.getPointLabel(minIndex)),
        value: groupMin,
        pointIndex: minIndex,
        segment: 'line',
        type: 'min',
        navigationType: 'point',
        xValue: this.points[this.row]?.[minIndex]?.x,
      });
    }

    // Add intersection targets for multiline plots
    const intersections = this.findAllIntersectionsForCurrentLine();
    for (const intersection of intersections) {
      // intersectingLines only contains OTHER lines (not current line)
      const otherLineNames = this.getIntersectionLabel(intersection.intersectingLines);
      const coordsDisplay = this.intersectionCoords(intersection);
      const intersectionLabel = t(
        intersection.intersectionKind === 'point'
          ? 'model.intersectionPoint'
          : 'model.intersectionSlope',
      );

      targets.push({
        label: t('model.extremaIntersectionAt', {
          kind: intersectionLabel,
          coords: coordsDisplay,
        }),
        value: intersection.y,
        pointIndex: intersection.pointIndex,
        segment: 'intersection',
        type: 'intersection',
        intersectionKind: intersection.intersectionKind,
        navigationType: 'point',
        intersectingLines: intersection.intersectingLines,
        display: {
          coords: coordsDisplay,
          otherLines: otherLineNames,
        },
      });
    }

    return targets;
  }

  /**
   * Where a crossing is, as the Go To dialog says it.
   *
   * On a categorical x axis `x` is an ordinal position (see
   * {@link numericX}), which means nothing to a reader, so a crossing on a
   * sampled point is named by that category, and one strictly between two is
   * said to lie between them. It used to be named by the nearer category
   * alone, which told a reader the lines crossed on a spoke or category they
   * cross beside. A numeric x is the position itself. Both numbers are rounded
   * as the announcement rounds them, not to two fixed decimals.
   *
   * @param intersection - The crossing, with the segment of this line it lies on
   * @param intersection.pointIndex - The sampled point nearest the crossing
   * @param intersection.segmentIndex - The segment of this line it lies on
   * @param intersection.x - Its position along x
   * @param intersection.y - Its value
   * @returns The coordinates, in the reader's language
   */
  private intersectionCoords(intersection: {
    pointIndex: number;
    segmentIndex: number;
    x: number;
    y: number;
  }): string {
    const line = this.points[this.row] ?? [];
    const y = defaultFormat(intersection.y);
    const nearestX = line[intersection.pointIndex]?.x;
    if (nearestX === undefined || Number.isFinite(Number(nearestX))) {
      return t('model.intersectionCoords', { x: defaultFormat(intersection.x), y });
    }

    const from = line[intersection.segmentIndex];
    const to = line[intersection.segmentIndex + 1];
    const between = from !== undefined && to !== undefined
      && Math.abs(intersection.x - this.numericX(from.x)) >= LineTrace.INTERSECTION_EPSILON
      && Math.abs(intersection.x - this.numericX(to.x)) >= LineTrace.INTERSECTION_EPSILON;
    return between
      ? this.crossingBetween(String(from.x), String(to.x), y)
      : t('model.intersectionCoords', { x: String(nearestX), y });
  }

  /**
   * Where a crossing strictly between two categories is, as the Go To dialog
   * says it: the two categories and the value at the crossing.
   *
   * @param from - The category before the crossing
   * @param to - The category after it
   * @param y - The value at the crossing, formatted
   * @returns The coordinates, in the reader's language
   */
  protected crossingBetween(from: string, to: string, y: string): string {
    return t('model.intersectionCoordsBetween', { from, to, y });
  }

  /**
   * Navigate to a specific extrema target
   * @param target The extrema target to navigate to
   */
  public override navigateToExtrema(target: ExtremaTarget): void {
    // Update the current point index (column)
    this.col = target.pointIndex;

    // Use common finalization method
    this.finalizeNavigation();
  }

  /**
   * Get a clean label for a specific point
   * @param pointIndex The index of the point
   * @returns A clean label for the point
   */
  private getPointLabel(pointIndex: number): string {
    if (this.points[this.row] && this.points[this.row][pointIndex]) {
      const point = this.points[this.row][pointIndex];
      return `${point.x}`;
    }
    return t('model.fallbackPoint', { index: pointIndex });
  }

  /**
   * Update the visual position of the current point
   * This method should be called when navigation changes
   */
  protected override updateVisualPointPosition(): void {
    // Ensure we're within bounds
    const { row: safeRow, col: safeCol } = this.getSafeIndices();
    this.row = safeRow;
    this.col = safeCol;
  }

  /**
   * Get available X values for navigation
   * @returns Array of X values
   */
  public getAvailableXValues(): XValue[] {
    return (this.points[this.row] ?? []).map(val => val.x);
  }

  /**
   * Move the line plot to the position that matches the given X value
   * @param xValue The X value to move to
   * @returns true if the position was found and set, false otherwise
   */
  public override moveToXValue(xValue: XValue): boolean {
    // Handle initial entry properly
    if (this.isInitialEntry) {
      this.enterTrace();
    }
    return super.moveToXValue(xValue);
  }

  public override moveToNextCompareValue(direction: string, type: 'lower' | 'higher'): boolean {
    // Establish the entry position on the first move so the compare jump
    // highlights and a subsequent ordinary keypress isn't swallowed by the
    // initial-entry branch of moveOnce (mirrors Candlestick). The flag alone
    // is cleared: the graph's entry handler would re-seat the cursor on the
    // first point, discarding the position the search starts from -- unless
    // that position is an empty first series, which has nothing to search;
    // then enter the way moveOnce does, on the first populated series.
    if (this.isInitialEntry) {
      if ((this.points[this.row]?.length ?? 0) === 0
        && this.points.some(line => line.length > 0)) {
        this.enterTrace();
      } else {
        this.isInitialEntry = false;
      }
    }

    const currentGroup = this.row;
    if (currentGroup < 0 || currentGroup >= this.lineValues.length) {
      return false;
    }

    const groupValues = this.lineValues[currentGroup];
    if (!groupValues || groupValues.length === 0) {
      return false;
    }

    const currentIndex = this.col;
    const step = direction === 'right' ? 1 : -1;
    let i = currentIndex + step;

    while (i >= 0 && i < groupValues.length) {
      if (this.compare(groupValues[i], groupValues[currentIndex], type)) {
        this.col = i;
        this.updateVisualPointPosition();
        this.notifyStateUpdate();
        return true;
      }
      i += step;
    }
    this.notifyRotorBounds();
    return false;
  }

  public override moveUpRotor(_mode?: 'lower' | 'higher'): boolean {
    this.moveOnce('UPWARD');
    return true;
  }

  public override moveDownRotor(_mode?: 'lower' | 'higher'): boolean {
    this.moveOnce('DOWNWARD');
    return true;
  }

  /**
   * Intersection navigation mode is available only when the plot has
   * multiple lines. `points` is a 2-D array whose outer dimension is the line
   * index, so `length > 1` means at least two lines exist — a prerequisite for
   * any crossing between sampled series to be possible — and only where
   * series meet at their values at all ({@link seriesCanMeet}).
   */
  public override supportsIntersectionMode(): boolean {
    return this.points.length > 1 && this.seriesCanMeet;
  }

  /**
   * Collect point-type intersections for the current line, sorted by
   * pointIndex (column), with duplicate pointIndexes removed so that
   * navigation advances one data point at a time.
   *
   * Sort rationale: {@link findAllIntersectionsForCurrentLine} sorts its
   * results by continuous x-coordinate, which can differ from `pointIndex`
   * order when an intersection falls between sampled points (the "nearest
   * point" mapping is non-monotonic in those cases). Rotor navigation moves
   * by column, so we sort explicitly by pointIndex here.
   *
   * Performance note: the underlying {@link findAllIntersectionsForCurrentLine}
   * caches results per active row, so repeated calls while the cursor stays on
   * the same line are O(n) over the cached intersection list (typically small).
   */
  private getPointIntersectionIndices(): number[] {
    const intersections = this.findAllIntersectionsForCurrentLine();
    const seen = new Set<number>();
    for (const intersection of intersections) {
      if (intersection.intersectionKind === 'point') {
        seen.add(intersection.pointIndex);
      }
    }
    return [...seen].sort((a, b) => a - b);
  }

  public override moveToNextIntersection(): boolean {
    const indices = this.getPointIntersectionIndices();
    const target = indices.find(index => index > this.col);
    if (target === undefined) {
      return false;
    }
    this.col = target;
    this.finalizeNavigation();
    return true;
  }

  public override moveToPrevIntersection(): boolean {
    const indices = this.getPointIntersectionIndices();
    // Walk the sorted indices backwards to find the largest value < col.
    // A reverse loop avoids both Array.prototype.findLast (ES2023) and the
    // array allocation that [...indices].reverse() would introduce.
    let target: number | undefined;
    for (let i = indices.length - 1; i >= 0; i--) {
      if (indices[i] < this.col) {
        target = indices[i];
        break;
      }
    }
    if (target === undefined) {
      return false;
    }
    this.col = target;
    this.finalizeNavigation();
    return true;
  }

  /**
   * Every series, as the `o` list offers them on a chart of two or more.
   *
   * Each is entered at the x the reader is on, or the nearest it has, so
   * choosing a series compares it with the one they left. Its value there is
   * what the list ranks first; {@link LineTrace.listedMeasures} adds what
   * describes the series as a whole.
   *
   * @returns The list, or null for fewer than two series
   */
  public override getObjectList(): ChartObjectList | null {
    if (this.points.length < 2) {
      return null;
    }
    const here = this.points[this.row]?.[this.col]?.x;
    const label = here === undefined
      ? this.yAxis
      : t('model.objectMeasureAt', { measure: this.yAxis, place: this.axisNamer('x')(here) });

    return buildObjectList({
      count: counter('model.objectSeriesOne', 'model.objectSeriesMany'),
      items: this.points.flatMap((line, row) => {
        if (line.length === 0) {
          return [];
        }
        const { col, holds } = row === this.row
          ? { col: this.col, holds: true }
          : this.placeIn(row, here);
        // A level drawn by name is announced by its name, not its number.
        const level = holds ? line[col].label : undefined;
        const named = level !== undefined && level !== '';
        return [{
          label: this.groupNameAt(row),
          row,
          col,
          ...(!holds || named
            ? {}
            : { value: { label, value: this.lineValues[row][col], axis: 'y' as const } }),
          ...(named ? { detail: objectDetail(label, level) } : {}),
          here: holds ? this.lineValues[row][col] : Number.NaN,
        }];
      }),
      measures: [
        { id: VALUE_MEASURE, label, spoken: true, directions: this.listedDirections, of: item => item.here },
        // Levels are announced by name, and the number under one means nothing
        // to a reader who has only heard the name.
        ...(this.points.some(line => line.some(point => Boolean(point.label))) ? [] : this.listedMeasures()),
      ],
    });
  }

  /**
   * Where a series is entered from the x the reader is on: its sample there,
   * or the nearest it has.
   *
   * @param row - The series
   * @param x - The x the reader is on
   * @returns The column, and whether the series has a value at that x
   */
  protected placeIn(row: number, x: number | string | undefined): { col: number; holds: boolean } {
    const exact = x === undefined ? -1 : this.findColumnByXValue(row, x);
    return exact === -1
      ? { col: LineTrace.nearestColumn(this.points[row], x), holds: false }
      : { col: exact, holds: true };
  }

  /**
   * Which way the value at the reader's x is ranked first.
   *
   * @returns Both ways, the highest first unless a subclass counts down
   */
  protected get listedDirections(): readonly ('ascending' | 'descending')[] {
    return ['descending', 'ascending'];
  }

  /**
   * The numbers a series can be ranked by as a whole: its highest and lowest
   * values, and how far it moved from its first to its last.
   *
   * A subclass whose series are read some other way -- a curve by the area
   * under it, a competitor by the places it gained -- answers with that.
   *
   * @returns The measures
   */
  protected listedMeasures(): ListedMeasure[] {
    return [
      { id: 'highest', label: t('model.statHighest'), axis: 'y', directions: ['descending'], of: ({ row }) => this.max[row] },
      { id: 'lowest', label: t('model.statLowest'), axis: 'y', directions: ['ascending'], of: ({ row }) => this.min[row] },
      { id: 'change', label: t('model.tableChange'), axis: 'y', of: ({ row }) => this.changeOver(row) },
    ];
  }

  /**
   * How far a series moved from its first measured value to its last.
   *
   * @param row - The series
   * @returns The change, or NaN when it measured nothing
   */
  protected changeOver(row: number): number {
    const measured = (this.lineValues[row] ?? []).filter(isMeasured);
    return measured.length === 0 ? Number.NaN : measured[measured.length - 1] - measured[0];
  }

  /**
   * The column of a series nearest a place it has no sample at.
   *
   * @param line - The series
   * @param x - The place
   * @returns The column, or the first when the place is not a number
   */
  private static nearestColumn(line: readonly LinePoint[], x: number | string | undefined): number {
    if (typeof x !== 'number') {
      return 0;
    }
    let best = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let col = 0; col < line.length; col++) {
      const distance = Math.abs(Number(line[col].x) - x);
      if (distance < bestDistance) {
        best = col;
        bestDistance = distance;
      }
    }
    return best;
  }
}
