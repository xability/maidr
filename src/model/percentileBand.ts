import type { ExtremaTarget } from '@type/extrema';
import type { LinePoint, MaidrLayer, PercentileBandPoint } from '@type/grammar';
import type { ChartObjectList } from '@type/objectList';
import type { DescriptionState, TextState, TraceState } from '@type/state';
import { defaultLabelFormat, FormatUtil, numberText } from '@util/format';
import { t } from '@util/i18n';
import { Svg } from '@util/svg';
import { MAX_DESCRIPTION_TABLE_ROWS } from './abstract';
import { isMeasured, toBarValue } from './bar';
import { percentileLabel } from './boxen';
import { LineTrace } from './line';

/**
 * How close two levels have to be to count as one. Producers write the same
 * quantile as `0.1587` in one point and `0.15870000000000001` in the next
 * when they compute it, and those are one row, not two.
 */
const LEVEL_TOLERANCE = 1e-9;

/** The level a band surrounds. */
const MEDIAN_LEVEL = 0.5;

/**
 * The share of the distribution one standard deviation either side of a
 * normal median holds. A fan drawn in sigmas -- TensorBoard's, `fan_chart`'s
 * -- draws this band darkest, and it is the one its reader asks about first,
 * so a band this wide is the one announced beside the median.
 */
const REFERENCE_COVERAGE = 0.6827;

/**
 * How far a band's share may sit from {@link REFERENCE_COVERAGE} and still
 * count as the one-sigma band: a band labelled 68% (0.16 to 0.84) is one,
 * an 80% band is not. Without such a band -- ggdist's 50%, 80% and 95%, a
 * single interval -- the median is read with the innermost band, the one
 * drawn around it and the first a reader reaches stepping up or down.
 */
const REFERENCE_TOLERANCE = 0.01;

/** A value formatter, as an axis format resolves to one. */
type FormatFunction = (value: number | string) => string;

/**
 * One nested band: the rows of its lower and upper bound, which sit at the
 * same distance from the ends of the sorted levels.
 */
interface Band {
  lower: number;
  upper: number;
}

/**
 * Where one quantile is drawn at each x: on a band's edge, or on a line.
 */
interface DrawnHeights {
  /** The band or line the quantile is drawn on. */
  element: SVGElement;
  /** The x of each point, in the element's own units. */
  xs: number[];
  /** The quantile's height at each point there, or null where nothing is drawn. */
  ys: (number | null)[];
}

/**
 * Where a band's two edges are drawn at each x.
 */
interface BandEdges {
  /** The band's element. */
  element: SVGElement;
  /** The x of each point, in the element's own units. */
  xs: number[];
  /** The lower edge's height at each point, or null where the band is not drawn. */
  lower: (number | null)[];
  /** The upper edge's height at each point, or null where the band is not drawn. */
  upper: (number | null)[];
}

/**
 * The layer's quantile levels: every level any point declares, from 0 to 1,
 * sorted and with near-equal ones merged.
 *
 * @param points - The band's points
 * @returns The levels, lowest first
 */
function levelsOf(points: readonly PercentileBandPoint[]): number[] {
  const all = points
    .flatMap(point => (Array.isArray(point?.quantiles) ? point.quantiles : []))
    .map(quantile => quantile?.level)
    .filter((level): level is number =>
      typeof level === 'number' && Number.isFinite(level) && level >= 0 && level <= 1)
    .sort((a, b) => a - b);

  const levels: number[] = [];
  for (const level of all) {
    if (levels.length === 0 || level - levels[levels.length - 1] > LEVEL_TOLERANCE) {
      levels.push(level);
    }
  }
  return levels;
}

/**
 * The value a point declares at one level, or `null` when it declares none
 * or declares a gap.
 *
 * @param point - The point
 * @param level - The level to read
 * @returns The value, or `null`
 */
function valueAt(point: PercentileBandPoint | undefined, level: number): number | null {
  const quantiles = Array.isArray(point?.quantiles) ? point.quantiles : [];
  const quantile = quantiles.find(q => typeof q?.level === 'number' && Math.abs(q.level - level) <= LEVEL_TOLERANCE);
  const value = toBarValue(quantile?.value);
  return isMeasured(value) ? value : null;
}

/**
 * The band's points, read defensively: a payload that is not a list of
 * points is an empty band rather than a throw that takes the figure down.
 *
 * @param layer - The layer as the producer declared it
 * @returns Its points
 */
function pointsOf(layer: MaidrLayer): PercentileBandPoint[] {
  return Array.isArray(layer.data) ? layer.data as PercentileBandPoint[] : [];
}

/**
 * The band as a multi-line layer: one series per quantile level, lowest
 * first, each sampled at every x of the band.
 *
 * Every row has one entry per x, so a column is the same x in every row and
 * an up or down move never has to search for it; a quantile a point leaves
 * out is a gap at that x rather than a shorter row.
 *
 * @param layer - The layer as the producer declared it
 * @returns The same layer carrying one line per quantile
 */
function asQuantileLines(layer: MaidrLayer): MaidrLayer {
  const points = pointsOf(layer);
  const lines: LinePoint[][] = levelsOf(points).map(level =>
    points.map(point => ({ x: point?.x, y: valueAt(point, level) })));
  return { ...layer, data: lines };
}

/**
 * A quantile level as a reader knows it: minimum, median and maximum by
 * name, and every other level as its percentile.
 *
 * @param level - The level, from 0 to 1
 * @returns Its name
 */
function levelName(level: number): string {
  if (level === 0) {
    return t('model.statMinimum');
  }
  if (level === 1) {
    return t('model.statMaximum');
  }
  if (Math.abs(level - MEDIAN_LEVEL) <= LEVEL_TOLERANCE) {
    return t('model.statMedian');
  }
  return percentileLabel(level);
}

/**
 * A share of the distribution as a whole percentage, which is how a band is
 * named -- "middle 68%" -- unless rounding would claim none or all of it.
 *
 * @param share - The share, from 0 to 1
 * @returns The percentage, without its sign
 */
function sharePercent(share: number): string {
  const percent = share * 100;
  const whole = Math.round(percent);
  return whole === 0 || whole === 100 ? numberText(Number(percent.toFixed(1))) : String(whole);
}

/**
 * The band or line each quantile marker stands for. Kept outside the trace,
 * because the markers are made while the parent's constructor runs, before
 * the trace's own fields exist.
 */
const MARKED_BY = new WeakMap<SVGElement, SVGElement>();

/**
 * Trace implementation for a percentile band, or fan chart: the
 * distribution of a quantity at each x, drawn as nested shaded bands around
 * its median.
 *
 * Structurally a multi-line layer -- one series per quantile, lowest first --
 * so navigation along x, braille and highlighting transfer from
 * {@link LineTrace}. What is different is that **the series are not
 * independent: they bound nested bands.** Read as nine lines, every quantile
 * was pitched against its own range, so the minimum and the median sounded
 * alike; a reader stepping between them heard nine unrelated series; and the
 * thing the chart is drawn to show -- how wide the distribution is, and where
 * it widens -- was never said.
 *
 * - **The reader starts on the median**, the tone the chart is read by, and
 *   up and down walk to the next quantile above or below at the same x.
 * - **Every quantile is pitched against the whole band's range**, so moving
 *   out from the median to a bound is heard as moving out, and the braille
 *   rows are encoded against the same range.
 * - **Every point says the median and the band around it** ("Middle 68% is
 *   -0.31 to 0.35"): the band the cursor's bound belongs to, or, on the
 *   median, the one-sigma band when the fan has one, and otherwise the
 *   innermost band.
 * - **The description says where the spread widens and narrows most**, and
 *   where it is widest and narrowest, which is what a fan chart is drawn for.
 */
export class PercentileBandTrace extends LineTrace {
  private readonly bandPoints: PercentileBandPoint[];

  /** The level of each row, lowest first. */
  private readonly levels: number[];

  /** The row a reader enters on: the median, or the level nearest it. */
  private readonly medianRow: number;

  /** The nested bands, outermost first. */
  private readonly bands: Band[];

  /**
   * The band announced beside the median and measured in the description:
   * the one-sigma band when one is within {@link REFERENCE_TOLERANCE} of
   * {@link REFERENCE_COVERAGE}, otherwise the innermost band, or null when
   * there is no band.
   */
  private readonly referenceBand: Band | null;

  /**
   * Creates a new percentile band trace.
   *
   * @param layer - The MAIDR layer carrying one {@link PercentileBandPoint} per x
   */
  public constructor(layer: MaidrLayer) {
    super(asQuantileLines(layer));

    this.bandPoints = pointsOf(layer);
    this.levels = levelsOf(this.bandPoints);

    let medianRow = -1;
    for (const [row, level] of this.levels.entries()) {
      if (medianRow === -1
        || Math.abs(level - MEDIAN_LEVEL) < Math.abs(this.levels[medianRow] - MEDIAN_LEVEL) - LEVEL_TOLERANCE) {
        medianRow = row;
      }
    }
    this.medianRow = medianRow;

    const count = this.levels.length;
    this.bands = Array.from({ length: Math.floor(count / 2) }, (_band, k) => ({
      lower: k,
      upper: count - 1 - k,
    }));

    let reference: Band | null = null;
    for (const band of this.bands) {
      const distance = Math.abs(this.coverage(band) - REFERENCE_COVERAGE);
      // `<=` so a tie takes the inner band, which comes later.
      if (distance <= REFERENCE_TOLERANCE
        && (reference === null || distance <= Math.abs(this.coverage(reference) - REFERENCE_COVERAGE))) {
        reference = band;
      }
    }
    // Bands run outermost first, so the innermost is the last.
    this.referenceBand = reference ?? this.bands.at(-1) ?? null;
  }

  public override dispose(): void {
    this.bandPoints.length = 0;
    this.levels.length = 0;
    this.bands.length = 0;
    super.dispose();
  }

  /**
   * The share of the distribution a band holds.
   *
   * @param band - The band
   * @returns Its upper level less its lower one
   */
  private coverage(band: Band): number {
    return this.levels[band.upper] - this.levels[band.lower];
  }

  /**
   * What a band is called: "middle 68%" for one symmetric about the median,
   * "full range" for the minimum to the maximum, and its two levels by name
   * otherwise.
   *
   * @param band - The band
   * @returns Its name
   */
  private bandName(band: Band): string {
    const lower = this.levels[band.lower];
    const upper = this.levels[band.upper];
    if (lower === 0 && upper === 1) {
      return t('model.bandFullRange');
    }
    if (Math.abs(lower + upper - 1) <= 1e-6) {
      return t('model.bandMiddle', { percent: sharePercent(upper - lower) });
    }
    return t('model.bandBetween', { lower: levelName(lower), upper: levelName(upper) });
  }

  /**
   * The band a row bounds, or null for the median, which bounds none.
   *
   * @param row - The quantile row
   * @returns The band
   */
  private bandOf(row: number): Band | null {
    return this.bands.find(band => band.lower === row || band.upper === row) ?? null;
  }

  /**
   * The formatter for the value axis, so the median and the bands read as
   * the cross value beside them does.
   *
   * @returns The y axis formatter
   */
  private get formatValue(): FormatFunction {
    return FormatUtil.wrapFormat(FormatUtil.resolveFormat(this.layer.axes?.y?.format));
  }

  /**
   * The formatter for x, for the positions the description names.
   *
   * @returns The x axis formatter, or the label format when the axis has none
   */
  private get formatX(): FormatFunction {
    const format = this.layer.axes?.x?.format;
    return format === undefined
      ? defaultLabelFormat
      : FormatUtil.wrapFormat(FormatUtil.resolveFormat(format));
  }

  /**
   * A band's width at one x, or `NaN` where either bound is a gap.
   *
   * @param band - The band
   * @param col - The x position
   * @returns The upper bound less the lower one
   */
  private widthAt(band: Band, col: number): number {
    const lower = this.lineValues[band.lower]?.[col];
    const upper = this.lineValues[band.upper]?.[col];
    return isMeasured(lower) && isMeasured(upper) ? upper - lower : Number.NaN;
  }

  /**
   * A band at one x as it is announced: its two bounds.
   *
   * @param band - The band
   * @param col - The x position
   * @returns The aside
   */
  private bandAside(band: Band, col: number): { label: string; value: string } {
    const format = this.formatValue;
    return {
      label: this.bandName(band),
      value: t('model.spanRange', {
        min: format(this.lineValues[band.lower][col]),
        max: format(this.lineValues[band.upper][col]),
      }),
    };
  }

  /**
   * Starts on the median, the tone the band is read by, rather than on the
   * lowest quantile.
   */
  protected override enterTrace(): void {
    super.enterTrace();
    if (this.row !== -1 && this.medianRow !== -1) {
      this.row = this.medianRow;
    }
  }

  /**
   * The next quantile up or down at the cursor's own x.
   *
   * Quantiles are ordered by level, so the row above is the bound above; a
   * line looks for the nearest series by value, which on a band whose bounds
   * meet -- every quantile of a constant distribution is one value -- would
   * skip or stall. A gap is stepped over, since it bounds nothing.
   *
   * @param direction - UPWARD for the next quantile above, DOWNWARD for the next below
   * @returns The row and column to move to, or null at the outermost bound
   */
  protected override findVerticalTarget(
    direction: 'UPWARD' | 'DOWNWARD',
  ): { row: number; col: number } | null {
    if (this.lineValues[this.row]?.[this.col] === undefined) {
      return null;
    }
    const step = direction === 'UPWARD' ? 1 : -1;
    for (let row = this.row + step; row >= 0 && row < this.lineValues.length; row += step) {
      if (isMeasured(this.lineValues[row][this.col])) {
        return { row, col: this.col };
      }
    }
    return null;
  }

  /**
   * The x, the quantile the cursor is on and its value, then the median and
   * the band around the cursor as asides.
   *
   * On a bound, the band is the one it bounds, so a reader walking the 15.9th
   * percentile hears the middle 68% it is the bottom of. On the median it is
   * the one-sigma band when the fan has one, which is what a fan drawn in
   * sigmas is read for first, and otherwise the innermost band.
   */
  protected override get text(): TextState {
    const row = this.row;
    const col = this.col;
    const format = this.formatValue;
    const asides: { label: string; value: string }[] = [];

    if (row !== this.medianRow && this.medianRow !== -1) {
      asides.push({
        label: levelName(this.levels[this.medianRow]),
        value: format(this.lineValues[this.medianRow][col]),
      });
    }
    const band = row === this.medianRow ? this.referenceBand : this.bandOf(row);
    if (band !== null) {
      asides.push(this.bandAside(band, col));
    }

    return {
      main: { label: this.xAxis, value: this.bandPoints[col]?.x ?? '' },
      cross: { label: this.yAxis, value: this.lineValues[row]?.[col] ?? Number.NaN },
      section: levelName(this.levels[row]),
      ...(asides.length > 0 ? { asides } : {}),
    };
  }

  protected override authoredGroupNameAt(row: number): string | undefined {
    // Read from the layer's own levels rather than a name stamped on each
    // point at construction, so the name follows the reader's language when
    // it changes. Before this class's fields are assigned there is no level.
    const level = this.levels?.[row];
    return level === undefined ? undefined : levelName(level);
  }

  protected override get groupFallbackLabel(): string {
    return t('model.nounQuantile');
  }

  protected override get seriesLabels(): {
    count: string;
    perSeries: string;
    names: string;
    column: string;
  } {
    return {
      count: t('model.statNumberOfQuantiles'),
      perSeries: t('model.statPointsAlongBand'),
      names: t('model.statQuantileLevels'),
      column: t('model.nounQuantile'),
    };
  }

  public override get description(): DescriptionState {
    const base = super.description;
    const formatValue = this.formatValue;
    const formatX = this.formatX;
    const xAt = (col: number): string => formatX(this.bandPoints[col]?.x ?? '');
    const valueAt = (value: number, col: number): string =>
      t('model.bandValueAt', { value: formatValue(value), at: xAt(col) });

    // The line's total counts every quantile at every x, which is the size
    // of nothing a reader navigates; its table cap is replaced below with
    // the one this table needs.
    const stats = base.stats.filter(
      stat => stat.label !== t('model.statTotalPoints')
        && stat.label !== t('model.statTableRows'),
    );

    const median = this.lineValues[this.medianRow] ?? [];
    const lowest = this.extremeColumn(median, (a, b) => a < b);
    const highest = this.extremeColumn(median, (a, b) => a > b);
    if (lowest !== -1 && highest !== -1) {
      // Where the middle of the distribution runs low and high. Named as the
      // median when it is one, and by its percentile when the levels have no
      // 0.5 and the reader entered on the nearest.
      const level = this.levels[this.medianRow];
      const isMedian = Math.abs(level - MEDIAN_LEVEL) <= LEVEL_TOLERANCE;
      const quantile = levelName(level);
      stats.push(
        {
          label: isMedian ? t('model.statLowestMedian') : t('model.statLowestQuantile', { quantile }),
          value: valueAt(median[lowest], lowest),
        },
        {
          label: isMedian ? t('model.statHighestMedian') : t('model.statHighestQuantile', { quantile }),
          value: valueAt(median[highest], highest),
        },
      );
    }

    const band = this.referenceBand;
    if (band !== null) {
      stats.push(...this.spreadStats(band, valueAt, xAt));
    }

    // One row per x, one column per quantile: the band as it is drawn, where
    // the line's table would list every quantile of every x on its own row.
    const headers = [this.xAxis, ...this.levels.map(level => levelName(level))];
    const columnAxes: DescriptionState['dataTable']['columnAxes'] = ['x', ...this.levels.map(() => 'y' as const)];
    const allRows = this.bandPoints.map((point, col) => [
      point?.x ?? '',
      ...this.lineValues.map(line => (isMeasured(line[col]) ? line[col] : '')),
    ]);
    const rows = allRows.slice(0, MAX_DESCRIPTION_TABLE_ROWS);
    if (allRows.length > rows.length) {
      stats.push({
        label: t('model.statTableRows'),
        value: t('model.statTableRowsFirstOf', { shown: rows.length, total: allRows.length }),
      });
    }

    return { ...base, stats, dataTable: { headers, columnAxes, rows } };
  }

  /**
   * Where a band is widest and narrowest, and where it widens and narrows
   * most from one x to the next -- the questions a fan chart is drawn to
   * answer, and the ones a reader walking it one point at a time cannot.
   *
   * A change is measured only between neighbouring x that both have the
   * band, so a gap does not read as the band collapsing. Ties take the
   * earlier x. A band that never widens -- or never narrows -- says nothing
   * about it rather than naming a change of zero.
   *
   * Widths and their changes are differences of the band's values and carry
   * their float noise, so they are compared with a tolerance of a billionth
   * of the largest value the band reaches. Compared exactly, a band 2.8
   * wider every week "widened most" at whichever step had the largest error
   * (2.8000000000000114 against 2.799999999999997), and a band of constant
   * width widened most "by 2.22e-16".
   *
   * @param band - The band to measure
   * @param valueAt - Formats a value at an x
   * @param xAt - Formats an x
   * @returns The stats
   */
  private spreadStats(
    band: Band,
    valueAt: (value: number, col: number) => string,
    xAt: (col: number) => string,
  ): DescriptionState['stats'] {
    const name = this.bandName(band);
    const widths = this.bandPoints.map((_point, col) => this.widthAt(band, col));
    const stats: DescriptionState['stats'] = [];

    const { min, max } = this.valueRange;
    const tolerance = Math.max(Math.abs(min), Math.abs(max)) * 1e-9;
    const widest = this.extremeColumn(widths, (a, b) => a > b + tolerance);
    const narrowest = this.extremeColumn(widths, (a, b) => a < b - tolerance);
    if (widest === -1 || narrowest === -1) {
      return stats;
    }
    stats.push(
      { label: t('model.statBandWidest', { band: name }), value: valueAt(widths[widest], widest) },
      { label: t('model.statBandNarrowest', { band: name }), value: valueAt(widths[narrowest], narrowest) },
    );

    let widens: { col: number; change: number } | null = null;
    let narrows: { col: number; change: number } | null = null;
    for (let col = 0; col + 1 < widths.length; col++) {
      const change = widths[col + 1] - widths[col];
      if (!isMeasured(change)) {
        continue;
      }
      if (change > tolerance && (widens === null || change > widens.change + tolerance)) {
        widens = { col, change };
      }
      if (change < -tolerance && (narrows === null || change < narrows.change - tolerance)) {
        narrows = { col, change };
      }
    }

    const formatValue = this.formatValue;
    const changeText = (found: { col: number; change: number }): string => t('model.bandChange', {
      from: xAt(found.col),
      to: xAt(found.col + 1),
      change: formatValue(Math.abs(found.change)),
    });
    if (widens !== null) {
      stats.push({ label: t('model.statBandWidensMost', { band: name }), value: changeText(widens) });
    }
    if (narrows !== null) {
      stats.push({ label: t('model.statBandNarrowsMost', { band: name }), value: changeText(narrows) });
    }
    return stats;
  }

  /**
   * The first column whose measured value beats every other by a comparison.
   *
   * @param values - The values, `NaN` for a gap
   * @param beats - True when the first value should replace the second
   * @returns The column, or -1 when nothing is measured
   */
  private extremeColumn(values: readonly number[], beats: (a: number, b: number) => boolean): number {
    let best = -1;
    for (const [col, value] of values.entries()) {
      if (isMeasured(value) && (best === -1 || beats(value, values[best]))) {
        best = col;
      }
    }
    return best;
  }

  public override get state(): TraceState {
    const base = super.state;
    if (base.empty) {
      return base;
    }
    // The line calls itself "multiline", which tells a reader nothing about
    // nested bands.
    return { ...base, plotType: this.spokenPlotType(t('model.plotTypePercentileBandSpoken')) };
  }

  /**
   * The highest and lowest point of the quantile the cursor is on.
   *
   * The line adds the points where its series cross, and a band's quantiles
   * never cross: where two meet, the distribution has no spread between
   * them, which is not a crossing a reader should be sent to.
   *
   * @returns The targets
   */
  public override getExtremaTargets(): ExtremaTarget[] {
    return super.getExtremaTargets().filter(target => target.type !== 'intersection');
  }

  public override supportsIntersectionMode(): boolean {
    return false;
  }

  /**
   * Whether the layer names one element per band rather than one per
   * quantile: as many selectors as there are bands, and optionally one more
   * for the median's line when the levels have a middle one.
   *
   * The two counts never coincide -- a band has two quantiles -- so the
   * shape is read from the count alone. Read off the layer rather than a
   * field, because it is first asked from the parent's constructor.
   *
   * @param selectors - The layer's selectors
   * @returns True for one selector per band
   */
  private namesBands(selectors?: string[]): boolean {
    const rows = this.lineValues.length;
    const bands = Math.floor(rows / 2);
    return selectors !== undefined
      && bands > 0
      && selectors.length !== rows
      && (selectors.length === bands || (rows % 2 === 1 && selectors.length === bands + 1));
  }

  /**
   * The elements to outline for each quantile at each x.
   *
   * One selector per quantile -- each bound drawn as its own line -- is the
   * line's shape, and a marker walks along the bound with the cursor. One
   * selector per band, outermost first, is how a fan chart is usually drawn:
   * a filled polygon per band. A marker walks along that too, on the edge of
   * the band for a bound, and on the median's line, which an extra selector
   * after the bands names. With no such line, the median's marker is placed
   * inside the innermost band, where its value falls between the band's two
   * edges. Outlining the whole band or line at every x, as this did, left
   * the highlight where it was on every step along x.
   *
   * Where a band's geometry cannot be read -- a selector matching several
   * pieces, or something other than a path, a polyline, a polygon or a
   * `<use>` of one -- its quantiles outline the whole of it, as before. A
   * band selector that matches nothing leaves that band's quantiles without
   * an outline and every other band with one.
   *
   * @param selectors - The layer's selectors
   * @returns The elements to outline, point by point
   */
  protected override mapToSvgElements(
    selectors?: string[],
  ): (SVGElement[] | SVGElement)[][] | null {
    if (selectors === undefined || !this.namesBands(selectors)) {
      return super.mapToSvgElements(selectors);
    }

    // Without cloning, as the contour resolves its levels: a hidden copy
    // beside each match shifts the positional selectors of every band after
    // it (#1004).
    const resolved = selectors.map(selector => Svg.selectAllElements<SVGElement>(selector, false));
    if (resolved.every(elements => elements.length === 0)) {
      return null;
    }

    const rows = this.lineValues.length;
    const bands = Math.floor(rows / 2);
    const median = resolved[bands] ?? [];
    const cells: (SVGElement[] | SVGElement)[][] = this.lineValues.map((values, row) => {
      const isMiddle = rows % 2 === 1 && row === bands;
      const elements = isMiddle
        ? (median.length > 0 ? median : resolved[bands - 1])
        : resolved[Math.min(row, rows - 1 - row)];
      return elements.length === 0 ? [] : values.map(() => elements);
    });

    const edges = resolved.slice(0, bands).map(elements => this.bandEdges(elements));
    edges.forEach((band, outer) => {
      if (band !== null) {
        cells[outer] = this.markersAt(band.element, band.xs, band.lower, outer);
        cells[rows - 1 - outer] = this.markersAt(band.element, band.xs, band.upper, rows - 1 - outer);
      }
    });
    if (rows % 2 === 1) {
      const middle = median.length > 0 ? this.lineHeights(median) : this.heightsInside(edges[bands - 1], bands - 1);
      if (middle !== null) {
        cells[bands] = this.markersAt(middle.element, middle.xs, middle.ys, bands);
      }
    }
    return cells;
  }

  /**
   * Where a band's two edges are drawn at each x: the highest crossing of
   * its outline there is the upper bound, and the lowest the lower one.
   *
   * @param elements - What the band's selector matched
   * @returns The band's element, the x of each point, and each bound's
   *   height there, or null when the band is not one readable shape
   */
  private bandEdges(elements: SVGElement[]): BandEdges | null {
    const outline = elements.length === 1 ? Svg.outlineOf(elements[0]) : null;
    if (outline === null || outline.vertices.length < 3) {
      return null;
    }
    const [element] = elements;
    const xs = Svg.columnsAlong(outline, this.points[0]?.map(point => point.x) ?? []);
    if (xs.length !== this.lineValues[0]?.length) {
      return null;
    }
    const ends = xs.map(x => Svg.topAndBottom(element, Svg.crossingsAt(outline, x)));
    return {
      element,
      xs,
      lower: ends.map(end => end?.bottom ?? null),
      upper: ends.map(end => end?.top ?? null),
    };
  }

  /**
   * Where the median's line is drawn at each x.
   *
   * @param elements - What the median's selector matched
   * @returns The line's element, the x of each point and the line's height
   *   there, or null when the line is not one readable shape
   */
  private lineHeights(elements: SVGElement[]): DrawnHeights | null {
    const outline = elements.length === 1 ? Svg.outlineOf(elements[0]) : null;
    if (outline === null || outline.vertices.length < 2) {
      return null;
    }
    const xs = Svg.columnsAlong(outline, this.points[0]?.map(point => point.x) ?? []);
    if (xs.length !== this.lineValues[0]?.length) {
      return null;
    }
    // Where a line runs straight up at an x, as a step does, the point is
    // where the line arrives there last.
    const ys = xs.map(x => Svg.crossingsAt(outline, x).at(-1) ?? null);
    return { element: elements[0], xs, ys };
  }

  /**
   * Where the median falls inside the innermost band at each x, when the
   * chart names no line for it: as far from the band's lower edge, in
   * proportion, as its value is from the lower bound's.
   *
   * @param band - The innermost band's edges
   * @param outer - The row of the band's lower bound
   * @returns The band's element, the x of each point and the median's height
   *   there, or null without the band
   */
  private heightsInside(band: BandEdges | null | undefined, outer: number): DrawnHeights | null {
    if (band === null || band === undefined) {
      return null;
    }
    const rows = this.lineValues.length;
    const middle = Math.floor(rows / 2);
    const ys = band.xs.map((_x, col) => {
      const low = this.lineValues[outer][col];
      const high = this.lineValues[rows - 1 - outer][col];
      const value = this.lineValues[middle][col];
      const bottom = band.lower[col];
      const top = band.upper[col];
      if (bottom === null || top === null || !isMeasured(low) || !isMeasured(high) || !isMeasured(value)) {
        return null;
      }
      return high === low ? bottom : bottom + ((value - low) / (high - low)) * (top - bottom);
    });
    return { element: band.element, xs: band.xs, ys };
  }

  /**
   * A marker at each point of one quantile, beside the element it is drawn
   * on; none at a point with no reading, or where the drawing has no height.
   *
   * @param element - The band or line the markers stand on
   * @param xs - The x of each point, in the element's units
   * @param ys - The height of each point there
   * @param row - The quantile
   * @returns One cell per point
   */
  private markersAt(
    element: SVGElement,
    xs: readonly number[],
    ys: readonly (number | null)[],
    row: number,
  ): SVGElement[][] {
    const placed = xs.flatMap((x, col) => {
      const y = ys[col];
      return y === null || !isMeasured(this.lineValues[row][col]) ? [] : [{ col, cx: x, cy: y }];
    });
    const circles = Svg.createCircleElements(placed, element);
    circles.forEach(circle => MARKED_BY.set(circle, element));
    const cells: SVGElement[][] = xs.map(() => []);
    placed.forEach((place, at) => {
      cells[place.col] = [circles[at]];
    });
    return cells;
  }

  /**
   * The band or line a marker of a quantile stands for, so that high
   * contrast paints it as a mark: the markers are no copies of it, and the
   * pairing of a copy with the element before it finds none.
   *
   * @param marker - A marker in this trace's highlight values
   * @returns The band or line, or null for anything else
   */
  protected override originalMarkedBy(marker: SVGElement): SVGElement | null {
    return MARKED_BY.get(marker) ?? null;
  }

  /**
   * No hover target when the layer names one element per band, as before
   * its quantiles were marked point by point: where a band's geometry cannot
   * be read, every x of a quantile still outlines the same polygon, whose
   * centre says nothing about which x the pointer is over.
   *
   * @returns The centres, or null for one element per band
   */
  protected override mapSvgElementsToCenters(): ReturnType<LineTrace['mapSvgElementsToCenters']> {
    const selectors = typeof this.layer.selectors === 'string'
      ? [this.layer.selectors]
      : this.layer.selectors as string[] | undefined;
    return this.namesBands(selectors) ? null : super.mapSvgElementsToCenters();
  }

  /**
   * No list: the bands are nested percentiles of one distribution, which Up
   * and Down already walk in order.
   *
   * @returns Null
   */
  public override getObjectList(): ChartObjectList | null {
    return null;
  }
}
