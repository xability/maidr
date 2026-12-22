/**
 * AnyChart → MAIDR adapter converters.
 *
 * Extracts data from an AnyChart chart instance and produces a {@link Maidr}
 * JSON object that the core MAIDR library can consume. This allows AnyChart
 * visualizations to be made accessible via audio sonification, text
 * descriptions, braille output, and keyboard navigation.
 *
 * @example
 * ```ts
 * import { bindAnyChart } from 'maidr/anychart';
 *
 * const chart = anychart.bar([4, 2, 7, 1]);
 * chart.container('container').draw();
 *
 * bindAnyChart(chart);
 * ```
 *
 * @packageDocumentation
 */

import type { PercentileBandDeclaration, PrCurveDeclaration } from '@type/declaration';
import type {
  BarPoint,
  BoxPoint,
  BoxSelector,
  CandlestickPoint,
  CandlestickTrend,
  ChoroplethPoint,
  DirectedGraphPoint,
  DumbbellData,
  DumbbellPoint,
  FlowPoint,
  GanttData,
  GanttPoint,
  HeatmapData,
  LinePoint,
  Maidr,
  MaidrLayer,
  MaidrSubplot,
  MosaicPoint,
  PercentileBandPoint,
  PercentileBandQuantile,
  PiePoint,
  PrCurvePoint,
  ScatterPoint,
  SegmentedPoint,
  TreemapPoint,
  WaterfallKind,
  WaterfallPoint,
  WordCloudPoint,
} from '@type/grammar';
import type {
  AnyChartAxisTitle,
  AnyChartBinderOptions,
  AnyChartDataView,
  AnyChartGraphData,
  AnyChartGridInput,
  AnyChartInstance,
  AnyChartIterator,
  AnyChartsBinderOptions,
  AnyChartScale,
  AnyChartSeries,
  AnyChartTitle,
  AnyChartTree,
  AnyChartTreeItem,
} from './types';
import { withHeatmapClusters } from '@adapters/shared/heatmapClusters';
import { withLogScale } from '@adapters/shared/logScale';
import { isAngle, pieGeometry } from '@adapters/shared/pieGeometry';
import { nextId } from '@adapters/shared/selectorUtil';
import { readTimesOfDay, timeOfDayOptions } from '@adapters/shared/timeOfDay';
import { readDeclarationSlot, resolveFieldRef, warnUnresolvedRef, warnWrongConstruct } from '@adapters/shared/traceDeclaration';
import { Orientation, TraceType } from '@type/grammar';
import { legendText } from '@util/scatterGroup';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * AnyChart series types that are visually different from their MAIDR
 * representation. A runtime warning is emitted for these so developers are
 * aware of the semantic difference their screen-reader users will experience.
 *
 * `step-area` is the only one left: MAIDR has an {@link TraceType.AREA} trace
 * but no stepped variant of it, so a staircase with a fill has to give up one
 * of the two. It keeps the staircase, because that is what its values do.
 */
const FILL_LOSING_TYPES = new Set(['step-area']);

/**
 * The subset of {@link TraceType}s the AnyChart adapter can produce from a
 * chart SERIES. AnyChart exposes no histogram/smooth series types, and the
 * stacked area variants are a property of the chart's y scale rather than of
 * a series (see {@link resolveAreaVariant}), so {@link mapSeriesType} only
 * ever yields these. Narrowing here lets {@link buildLayer}'s switch be
 * provably exhaustive at compile time.
 */
type AnyChartTraceType
  = | TraceType.BAR
    | TraceType.DOT
    | TraceType.LOLLIPOP
    | TraceType.LINE
    | TraceType.AREA
    | TraceType.SCATTER
    | TraceType.STEP
    | TraceType.BOX
    | TraceType.DUMBBELL
    | TraceType.HEATMAP
    | TraceType.CANDLESTICK
    | TraceType.CHOROPLETH
    | TraceType.PIE;

/**
 * Map AnyChart series type strings to MAIDR TraceType values.
 *
 * AnyChart uses lowercase type names such as "bar", "line", "column", etc.
 * Multi-word types are normalised to kebab-case before lookup.
 * This mapping covers the chart types that MAIDR currently supports.
 *
 * @remarks
 * - `"bar"` (horizontal) and `"column"` (vertical) both map to
 *   {@link TraceType.BAR}. MAIDR does not currently distinguish
 *   bar orientation at the trace-type level.
 * - `area` and `spline-area` map to {@link TraceType.AREA}, which is read as
 *   the filled band it is drawn as. Whether that band is stacked is a
 *   chart-level question the series cannot answer — {@link resolveAreaVariant}
 *   asks the y scale and promotes the layer.
 * - `step-area` is the one area type that still loses its fill: MAIDR has no
 *   stepped area trace, and a staircase is better described as a staircase
 *   than as a smoothly interpolated band. A runtime warning is emitted so
 *   developers are aware.
 * - The step-drawn types (`step-line`, `step-area`) map to
 *   {@link TraceType.STEP} so they are announced and navigated as the
 *   piecewise-constant series they are, rather than as interpolated lines.
 * - `stick` is AnyChart's lollipop: a stroke from the baseline to the value,
 *   usually with a marker on its end. It carries the same `x` / `value` pair a
 *   bar does and is read as {@link TraceType.LOLLIPOP} — one category, one
 *   magnitude, announced as the chart the author drew.
 * - `range-column` and `range-bar` carry `low` / `high` rather than `value`,
 *   which is the pair {@link TraceType.DUMBBELL} is for. AnyChart draws them
 *   as floating bars rather than as two dots joined by a segment, so the mark
 *   differs; what a reader navigates does not.
 * - `marker` maps to {@link TraceType.SCATTER} here, but a marker series on an
 *   ordinal x scale is a Cleveland dot plot rather than a point cloud. That is
 *   a question about the chart's scale rather than about the series, so
 *   {@link resolveMarkerVariant} asks it and promotes the layer.
 * - `choropleth` is the map module's shaded-region series. It names itself, so
 *   nothing chart-level is required to recognise one — deliberately, because
 *   {@link readChartType} answers `''` on a build with no `getType()` and on a
 *   chart that has not been drawn, and gating on it would drop working maps.
 * - `"pie"` covers doughnuts too: AnyChart draws one with `chart.innerRadius()`
 *   on an ordinary pie, so both report the same type and read identically.
 *   A pie chart has no series API of its own, so this branch only fires for
 *   builds that expose one — {@link buildSubplot} routes the chart-level pie
 *   before ever asking for a series.
 */
export function mapSeriesType(anyChartType: string): AnyChartTraceType | null {
  const normalized = anyChartType.toLowerCase().replace(/[_\s]/g, '-');
  const mapping: Record<string, AnyChartTraceType> = {
    // Both horizontal bar and vertical column map to BAR.
    // MAIDR does not currently distinguish bar orientation at the trace level.
    'bar': TraceType.BAR,
    'column': TraceType.BAR,
    'line': TraceType.LINE,
    'spline': TraceType.LINE,
    // Step-drawn series are piecewise constant, not interpolated.
    'step-line': TraceType.STEP,
    'area': TraceType.AREA,
    'spline-area': TraceType.AREA,
    // The one area type with no MAIDR equivalent: it keeps its staircase and
    // loses its fill.
    'step-area': TraceType.STEP,
    'scatter': TraceType.SCATTER,
    'marker': TraceType.SCATTER,
    'bubble': TraceType.SCATTER,
    // A stroke from the baseline to the value, with a marker on its end.
    'stick': TraceType.LOLLIPOP,
    // The range series that carry a `low` / `high` pair per category.
    // `hilo` is the third, and it is here despite drawing no mark this
    // adapter can name -- see {@link UNSTAMPABLE_SERIES_TYPES}.
    'range-column': TraceType.DUMBBELL,
    'range-bar': TraceType.DUMBBELL,
    'hilo': TraceType.DUMBBELL,
    'box': TraceType.BOX,
    'heatmap': TraceType.HEATMAP,
    'heat': TraceType.HEATMAP,
    'candlestick': TraceType.CANDLESTICK,
    'ohlc': TraceType.CANDLESTICK,
    // A map's regions, shaded by value. The one map series that carries a
    // magnitude — `marker`, `bubble` and `connector` draw over a map rather
    // than colouring it — and its own name is the whole detection.
    'choropleth': TraceType.CHOROPLETH,
    'pie': TraceType.PIE,
  };

  const traceType = mapping[normalized] ?? null;

  // Warn when a series loses its fill. Checked on the source type, not the
  // mapped one, so `step-area` (a STEP trace) is what this reports on.
  if (traceType !== null && FILL_LOSING_TYPES.has(normalized)) {
    console.warn(
      `[maidr/anychart] AnyChart "${anyChartType}" series mapped to ${traceType} trace. `
      + 'The filled-area visual will be represented as an unfilled series for accessibility.',
    );
  }

  return traceType;
}

/**
 * The title's text, when the chart draws the title.
 *
 * AnyChart's default theme gives every title placeholder text and leaves it
 * disabled: an untitled chart answers `text()` with "Chart Title" ("Pie Chart"
 * on a pie), and an untitled axis with "X-Axis" or "Y-Axis", none of which the
 * chart shows. `enabled()` is what says whether a title is drawn — it turns
 * true when the title is set as a string or an object, and stays false when
 * only `title().text()` is set — so a title that is not drawn is not read.
 *
 * @param title - A chart's or an axis' title object
 * @returns Its text, or `undefined` when the chart does not draw it
 */
function drawnTitleText(
  title: AnyChartTitle | AnyChartAxisTitle | null | undefined,
): string | undefined {
  if (!title || title.enabled?.() === false)
    return undefined;
  return title.text?.() ?? undefined;
}

/** Safely extract the title text from an AnyChart chart. */
function extractTitle(chart: AnyChartInstance): string | undefined {
  try {
    const title = chart.title();
    if (typeof title === 'string')
      return title;
    return drawnTitleText(title);
  } catch {
    return undefined;
  }
}

/** Safely extract the axis title text from an AnyChart Cartesian chart. */
function extractAxisTitle(
  chart: AnyChartInstance,
  axis: 'x' | 'y',
): string | undefined {
  try {
    const axisAccessor = axis === 'x' ? chart.xAxis : chart.yAxis;
    if (!axisAccessor)
      return undefined;
    const axisObj = axisAccessor.call(chart, 0);
    return drawnTitleText(axisObj?.title());
  } catch {
    return undefined;
  }
}

/**
 * The chart's own type name, lower-cased, or `''` when it names none.
 *
 * `getType()` is absent on some builds and throws on a chart that has not been
 * drawn, and every caller wants the same answer in both cases: a string that
 * matches nothing.
 */
function readChartType(chart: AnyChartInstance): string {
  try {
    return chart.getType?.().toLowerCase() ?? '';
  } catch {
    return '';
  }
}

/**
 * The chart-level data view, on a chart that has one.
 *
 * `chart.data()` answers with a data view on every single-dataset chart type
 * and with an {@link AnyChartTree} on a gantt, and the two share no method:
 * asking a tree for an iterator throws. Which one arrived is therefore
 * decided by the object rather than by the chart type, so a gantt reaching a
 * reader written for a data view is a no-op instead of an exception.
 *
 * @param chart - The chart to ask
 * @returns Its data view, or `undefined` when it has none
 */
function resolveChartDataView(
  chart: AnyChartInstance,
): AnyChartDataView | undefined {
  let data: AnyChartDataView | AnyChartTree | AnyChartGraphData | undefined;
  try {
    data = chart.data?.();
  } catch {
    return undefined;
  }
  if (data && 'getIterator' in data && typeof data.getIterator === 'function')
    return data;
  return undefined;
}

/** Resolve the DOM element that holds the AnyChart SVG rendering. */
export function resolveContainerElement(
  chart: AnyChartInstance,
): HTMLElement | null {
  try {
    const container = chart.container();
    if (!container)
      return null;

    // container() may return a string (element id), an HTMLElement, or a
    // Stage wrapper with its own `.container()` / `.domElement()`.
    if (typeof container === 'string') {
      return document.getElementById(container);
    }
    if (container instanceof HTMLElement) {
      return container;
    }

    // Stage-like object. Prefer `stage.container()` (the user's parent DIV)
    // over `stage.domElement()` (the stage's SVG element). The DIV is the
    // correct host to search for the rendered SVG inside.
    const stage = container as { container?: () => HTMLElement | null; domElement?: () => HTMLElement | null };
    if (typeof stage.container === 'function') {
      const inner = stage.container();
      if (inner instanceof HTMLElement)
        return inner;
    }
    if (typeof stage.domElement === 'function') {
      return stage.domElement();
    }
  } catch {
    // fall through
  }
  return null;
}

/**
 * Resolve a data iterator for an AnyChart series.
 *
 * AnyChart 8.x exposes `getIterator()` on `series.data()` (the data view /
 * mapping). Some series classes also expose `getIterator()` directly. This
 * helper tries the direct method first and falls back to the data view so the
 * adapter works with both shapes.
 */
function resolveIterator(series: AnyChartSeries): AnyChartIterator | undefined {
  if (typeof series.getIterator === 'function') {
    try {
      return series.getIterator();
    } catch {
      // Fall through to data() path.
    }
  }
  if (typeof series.data === 'function') {
    try {
      const view = series.data();
      if (view && typeof view.getIterator === 'function')
        return view.getIterator();
    } catch {
      // No iterator available.
    }
  }
  return undefined;
}

/**
 * Extract raw data rows from an AnyChart series using its iterator.
 *
 * Returns an array of field maps. The concrete field names depend on the
 * AnyChart series type – most Cartesian series expose `"x"` and `"value"`.
 * Box series expose `"lowest"`, `"q1"`, `"median"`, `"q3"`, `"highest"`.
 * Candlestick/OHLC series expose `"open"`, `"high"`, `"low"`, `"close"`.
 */
export function extractRawRows(
  series: AnyChartSeries,
): Array<Record<string, unknown>> {
  const iterator: AnyChartIterator | undefined = resolveIterator(series);
  const rows = iterator ? readRows(iterator) : [];
  if (readsDatedPositions(series))
    rows.forEach(readInstantX);
  return rows;
}

/**
 * The series types whose layers are read in dates on a date-time scale (see
 * `withDateTimeAxis` and `withDateNames`). Any other series on one keeps the
 * `x` AnyChart handed back.
 */
const DATED_SERIES_TYPES: ReadonlySet<string> = new Set([
  'line',
  'spline',
  'step-line',
  'area',
  'spline-area',
  'step-area',
  'column',
  'bar',
  'marker',
  'scatter',
  'bubble',
  'range-column',
  'range-bar',
  'box',
  'candlestick',
  'ohlc',
]);

/**
 * Whether a series' positions are read as instants: it is drawn against a
 * date-time scale, and its layer is announced in dates.
 *
 * @param series - The series
 * @returns True when each row's `x` is to be read as an instant
 */
function readsDatedPositions(series: AnyChartSeries): boolean {
  let type: string;
  try {
    type = String(series.seriesType()).toLowerCase().replace(/[_\s]/g, '-');
  } catch {
    return false;
  }
  return DATED_SERIES_TYPES.has(type) && isDateTimeScale(series);
}

/**
 * Whether a chart's or a series' x scale counts time:
 * `anychart.scales.dateTime()`.
 *
 * @param owner - The chart or the series, asked for its scale as a method
 * @param owner.xScale - Its x scale accessor, when it has one
 * @returns True for a date-time scale
 */
function isDateTimeScale(owner: { xScale?: () => AnyChartScale | null }): boolean {
  try {
    return owner.xScale?.()?.getType?.() === 'date-time';
  } catch {
    return false;
  }
}

/**
 * A row's `x` on a date-time scale, as the milliseconds since 1970 the chart
 * draws it at.
 *
 * AnyChart takes the position as a number, a `Date` or a date string, and
 * draws all three at the same instant. AnyChart 9 hands the instant back from
 * the iterator; 8.13 hands back what the page wrote, so a `Date` was announced
 * as its `toString()`, a string as written, and a scatter, which reads its x
 * as a number, put every point at 0. A string is parsed by the page's own
 * `anychart.format.parseDateTime`, which follows the page's
 * `inputDateTimeFormat`, and by `Date.parse` where there is none.
 *
 * @param row - One row, changed in place
 */
function readInstantX(row: Record<string, unknown>): void {
  const value = row.x;
  let instant = typeof value === 'string' && !Number.isFinite(Number(value))
    ? parseWithAnyChart(value)
    : Number.NaN;
  if (!Number.isFinite(instant))
    instant = toTimestamp(value);
  if (Number.isFinite(instant))
    row.x = instant;
}

/**
 * A date string read as the page's AnyChart reads it.
 *
 * @param value - The string
 * @returns The instant, or `NaN` when AnyChart cannot be asked or reads none
 */
function parseWithAnyChart(value: string): number {
  try {
    const parsed = (globalThis as {
      anychart?: { format?: { parseDateTime?: (value: string) => unknown } };
    }).anychart?.format?.parseDateTime?.(value);
    return toTimestamp(parsed);
  } catch {
    return Number.NaN;
  }
}

/**
 * The name a series is labelled by, when it has one.
 *
 * Only the stacked-area path needs it: its bands live in one layer and a
 * reader moving between them has nothing else to tell them apart. An unnamed
 * series returns `undefined` rather than an invented label, which leaves
 * `LineTrace`'s own `l1` / `l2` fallback in charge — the one place that
 * decision is already made.
 *
 * @param series - The series to name
 * @returns Its name, or `undefined` when it has none
 */
function readSeriesName(series: AnyChartSeries): string | undefined {
  try {
    const name = series.name();
    return name ? String(name) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Which area variant this chart's area series belong to.
 *
 * Stacking lives on the y SCALE, not on a series: AnyChart reports an area
 * series as `'area'` whether the chart sums the bands or draws them over one
 * another, so {@link mapSeriesType} cannot tell the difference and every area
 * series on one chart shares whatever answer this gives.
 *
 * @param chart - The chart to inspect
 * @returns The trace type its area series should be read as
 */
function resolveAreaVariant(
  chart: AnyChartInstance,
): TraceType.AREA | TraceType.STACKED_AREA | TraceType.NORMALIZED_AREA {
  let stackMode: string | undefined;
  try {
    const mode = chart.yScale?.()?.stackMode?.();
    stackMode = mode === undefined || mode === null ? undefined : String(mode);
  } catch {
    // A chart type with no stackable y scale is simply not stacked.
    stackMode = undefined;
  }

  if (stackMode === 'percent')
    return TraceType.NORMALIZED_AREA;
  if (stackMode === 'value')
    return TraceType.STACKED_AREA;
  return TraceType.AREA;
}

/**
 * Whether the chart's categories are named rather than measured.
 *
 * AnyChart gives a Cartesian chart an ordinal x scale and a scatter chart a
 * linear one, which is the whole difference between a dot plot and a point
 * cloud — the series is a `marker` either way. Anything other than `'ordinal'`
 * (and a chart with no x scale at all) answers no, so a chart that cannot be
 * asked keeps the reading it has today.
 *
 * @param chart - The chart to inspect
 * @returns True when its x scale is ordinal
 */
function hasOrdinalXScale(chart: AnyChartInstance): boolean {
  try {
    return chart.xScale?.()?.getType?.() === 'ordinal';
  } catch {
    return false;
  }
}

/**
 * Whether the chart draws a series' categories in the opposite order to the
 * one its rows are listed in.
 *
 * `chart.xScale().inverted(...)` reverses which end the categories start at,
 * while AnyChart goes on rendering the marks in data order -- so when the two
 * disagree, a layer emitted as written is announced as the mirror image of the
 * chart (#1021).
 *
 * `inverted()` alone does not answer it, because AnyChart's defaults differ by
 * chart type and **both agree with data order**. Measured on 8.13.0, reading
 * a freshly constructed chart before touching anything:
 *
 *   anychart.bar    (horizontal)  inverted() === true
 *   anychart.column (vertical)    inverted() === false
 *
 * A horizontal bar runs its categories down the page, and inverting is what
 * puts the first one at the top; a vertical column runs them across, and not
 * inverting is what puts the first one at the left. So the reading is
 * backwards exactly when `inverted()` disagrees with the **chart's** own
 * direction -- and an ordinary chart of either kind is left alone.
 *
 * The chart's, not the series': only a bar or column series names the
 * arrangement, and a line, area or step overlaid on `anychart.bar()` reports
 * `'line'` / `'area'` / `'step-line'` while being drawn down the page like
 * everything else in that chart. Reading the direction off such a series gets
 * it backwards both ways -- reversing the default bar chart, which draws in
 * listed order, and leaving the un-inverted one, which does not.
 * {@link drawsHorizontally} is the same question {@link HORIZONTAL_CHART_TYPES}
 * answers for the orientation key.
 *
 * The **x** scale specifically: inverting the value scale was measured to move
 * no category, only which end the bars hang from, so asking "is either scale
 * inverted" would reorder a chart that did not move.
 *
 * Defensive in the same shape as {@link hasOrdinalXScale} -- a chart that
 * cannot be asked keeps the reading it has today.
 *
 * @param chart - The chart the series belongs to
 * @returns True when the drawn order is the reverse of the listed order
 */
/**
 * The readings that turn round when the category scale is inverted.
 *
 * A bar names each mark with its own stamped attribute, so #1021 permutes the
 * selector list. A line, a step and a band are named by one prefix covering
 * every marker of the series, so there is nothing to permute -- those declare
 * `domMapping.pointOrder` and `LineTrace` reverses what it resolved (#1035).
 *
 * A stacked area is built from every series at once by
 * {@link buildStackedAreaLayer} and does not pass through here. A dot, a
 * lollipop and a scatter are left where #1021 left them.
 */
const REVERSIBLE_ON_INVERSION = new Set<AnyChartTraceType>([
  TraceType.BAR,
  TraceType.LINE,
  TraceType.AREA,
  TraceType.STEP,
]);

/**
 * The chart types AnyChart draws with its categories running down the page.
 *
 * AnyChart names the two arrangements as separate chart types rather than as
 * an option on one: `anychart.bar()` is the sideways chart and
 * `anychart.column()` the upright one, and every series inside them follows --
 * a `marker` in a bar chart is a Cleveland dot plot, a `stick` is a sideways
 * lollipop, a `range-bar` a sideways dumbbell. So the question is the chart's
 * rather than the series', which is why {@link drawsCategoriesReversed} asks
 * this too rather than reading the name of the series it is converting.
 *
 * `barmekko` is deliberately absent: AnyChart's bar mekko is a column chart
 * whose widths vary, drawn upright -- measured, `getType()` answers
 * `'barmekko'` for a chart with its categories across the page.
 */
const HORIZONTAL_CHART_TYPES = new Set(['bar', 'bar-3d']);

/**
 * Whether the chart draws its categories down the page rather than across it.
 *
 * @param chart - The chart to ask
 * @returns True for `anychart.bar()` and its 3D twin
 */
function drawsHorizontally(chart: AnyChartInstance): boolean {
  return HORIZONTAL_CHART_TYPES.has(readChartType(chart));
}

function drawsCategoriesReversed(chart: AnyChartInstance): boolean {
  try {
    const inverted = chart.xScale?.()?.inverted?.() === true;
    return inverted !== drawsHorizontally(chart);
  } catch {
    return false;
  }
}

/**
 * Which point-drawn variant this chart's `marker` series belong to.
 *
 * A marker series against named categories is a Cleveland dot plot: one
 * magnitude per category, read exactly as a bar chart is. Against a measured x
 * axis the same series is a scatter, and its `x` is half the datum.
 *
 * The distinction matters beyond the announcement. {@link buildScatterLayer}
 * forces both coordinates numeric, so a dot plot read as a scatter has every
 * one of its category labels coerced to `0` — a chart whose x axis is a single
 * repeated value.
 *
 * `bubble` is deliberately left alone: its rows carry a size as well, and
 * reading one as a dot plot would drop it.
 *
 * @param chart - The chart the series belongs to
 * @param seriesType - The series' own AnyChart type
 * @returns The trace type to read it as, or `null` when it is not a marker
 * series
 */
function resolveMarkerVariant(
  chart: AnyChartInstance,
  seriesType: string,
): TraceType.SCATTER | TraceType.DOT | null {
  if (seriesType !== 'marker')
    return null;
  return hasOrdinalXScale(chart) ? TraceType.DOT : TraceType.SCATTER;
}

/**
 * Walk an AnyChart iterator and collect every field the adapter reads.
 *
 * Shared by {@link extractRawRows} (series-backed charts) and the chart-level
 * pie path, whose data lives on `chart.data()` rather than on a series — the
 * rows carry the same `x` / `value` fields either way.
 */
function readRows(iterator: AnyChartIterator): Array<Record<string, unknown>> {
  const rows: Array<Record<string, unknown>> = [];
  iterator.reset();
  while (iterator.advance()) {
    const row: Record<string, unknown> = { _index: iterator.getIndex() };
    for (const field of [
      'x',
      'name',
      'value',
      'y',
      // Box fields
      'lowest',
      'q1',
      'median',
      'q3',
      'highest',
      // Candlestick/OHLC fields. `high` / `low` also carry the pair a
      // range-column / range-bar series draws its floating bar between.
      'open',
      'high',
      'low',
      'close',
      'volume',
      // Heatmap cell value
      'heat',
      // The geo feature a map row is matched to. Carries the id the geodata
      // declared (`'US.CA'`), never the region's name.
      'id',
      // Sankey flow: both ends and how much runs between them
      'from',
      'to',
      'weight',
      // Waterfall: the step that restates the running total rather than
      // changing it
      'isTotal',
      // Bubble: what its circle is sized by
      'size',
      // Grouping
      'fill',
      'group',
    ]) {
      const v = iterator.get(field);
      if (v !== undefined && v !== null)
        row[field] = v;
    }
    rows.push(row);
  }
  return rows;
}

/**
 * Attribute name stamped onto each bar's SVG element by
 * {@link stampBarAttributes}. The value encodes `<seriesIndex>-<pointIndex>`
 * so per-series selectors can be derived deterministically.
 */
const BAR_ATTR = 'data-maidr-anychart-bar';

/**
 * Attribute name stamped onto each line-point marker's SVG element by
 * {@link stampLineAttributes}. The value encodes `<seriesIndex>-<pointIndex>`
 * so per-series selectors can be derived deterministically.
 */
const LINE_ATTR = 'data-maidr-anychart-line-point';

/**
 * AnyChart series types that render as a connected line and therefore need
 * markers enabled for per-point highlighting. Area variants are included
 * because an area is a stroked polyline with a fill beneath it — the fill is
 * not navigable, so its points still need markers — and the step variants
 * because a staircase is one too. {@link resolveSelector} gives AREA and STEP
 * the same attribute selector as LINE for exactly that reason.
 *
 * `stick` is here for the same reason and gains the most from it: AnyChart
 * groups it with the line series in its own theme, and a stick is a tall thin
 * stroke that {@link collectLineMarkerCandidates}' aspect-ratio filter rejects
 * outright — so the marker on its end is the only element a lollipop has to
 * highlight. Enabling markers is also what makes it look like the lollipop it
 * is read as.
 */
const LINE_LIKE_SERIES_TYPES = new Set([
  'line',
  'spline',
  'step-line',
  'area',
  'step-area',
  'spline-area',
  'stick',
]);

/**
 * The AnyChart series drawn as one floating bar per category, from a `low` to
 * a `high` — the pair {@link TraceType.DUMBBELL} reads.
 *
 * `hilo` is absent, and only from *this* set: it carries the same two fields
 * and is read as the same trace, but there is no filled mark to stamp — see
 * {@link UNSTAMPABLE_SERIES_TYPES} for what that costs and why it is worth it.
 */
const RANGE_SERIES_TYPES = new Set(['range-column', 'range-bar']);

/**
 * Series this adapter can read but cannot name a single mark of.
 *
 * A layer built from one is emitted with **no selectors at all** rather than
 * with a stamped-attribute selector that matches nothing. Withholding is the
 * honest form and the one the gantt already uses when its lanes cannot be
 * paired: a selector that resolves to nothing and a selector that resolves to
 * the wrong thing are indistinguishable from inside the model, so the adapter
 * says nothing rather than something it cannot stand behind.
 *
 * `hilo` is the case. AnyChart draws it as one bare stroke per category
 * (`fill="none"`), with no marker on either end — measured, and the reason a
 * `stick` series *can* be highlighted is that it draws a marker the stamper
 * finds, not its stroke. The only shapes left to tell a hilo's marks from the
 * grid lines and axis strokes are stroked paths too.
 *
 * Reading it anyway is a deliberate reversal of the earlier call to skip these
 * series entirely, and the project's own first principle is the argument:
 * "a change that works visually but drops an announcement, a braille update,
 * or a keyboard path is broken."* Skipping the series drops all three to avoid
 * a missing outline. Reading it costs the outline alone, and the outline is
 * the half MAIDR's readers are least likely to be using (#1051).
 */
const UNSTAMPABLE_SERIES_TYPES = new Set(['hilo']);

/**
 * The bar series a diverging chart is drawn from.
 *
 * Both orientations, because which one AnyChart calls a `bar` is a fact about
 * the axis rather than about the chart: a tornado chart is drawn with
 * `anychart.bar()` and a population pyramid sometimes with `anychart.column()`.
 */
const DIVERGING_SERIES_TYPES = new Set(['bar', 'column']);

/** The one series type a waterfall chart draws its bridge from. */
const WATERFALL_SERIES_TYPES = new Set(['waterfall']);

/** The one series type a marimekko draws its tiles from. */
const MOSAIC_SERIES_TYPES = new Set(['mekko']);

/**
 * The map series that shades its regions by value. Its siblings — `marker`,
 * `bubble`, `connector` — draw *over* a map rather than colouring it, and are
 * distinct type strings, so nothing plainer wears this name.
 */
const CHOROPLETH_SERIES_TYPES = new Set(['choropleth']);

/**
 * The chart types AnyChart's two gantt constructors report. A project chart
 * gives every task its own `actualStart` / `actualEnd`; a resource chart gives
 * each row a `periods` array and can therefore hold several intervals in one
 * lane. Both are read as one schedule.
 */
const GANTT_CHART_TYPES = new Set(['gantt-project', 'gantt-resource']);

/**
 * The series types a radar or polar chart draws that this adapter can read.
 *
 * Everything here carries one `value` per category, which is what
 * {@link buildLineLayer} reads. A polar `rangeColumn` is deliberately absent:
 * its rows carry `low` / `high` and no `value`, so reading it as a radar would
 * announce a magnitude of zero for every spoke.
 */
const RADIAL_SERIES_TYPES = new Set([
  'line',
  'spline',
  'area',
  'spline-area',
  'marker',
  'column',
  'polygon',
  'polyline',
]);

/**
 * The radial series types drawn as a wedge out from the centre rather than as
 * an outline around it — the mark that makes a polar chart a polar AREA chart.
 */
const WEDGE_SERIES_TYPES = new Set(['column', 'area', 'polygon']);

/**
 * The polar series types drawn as one stroke through their points, with no
 * marker unless the caller turns markers on. See {@link stampPolarOutline}.
 */
const POLAR_OUTLINE_SERIES_TYPES = new Set(['polygon', 'polyline']);

/**
 * Attribute name stamped onto every box-plot element (IQR rect, median line,
 * each whisker segment) by {@link stampBoxAttributes}. The value encodes
 * `<seriesIndex>-<boxIndex>` so per-box, per-series selectors can be
 * derived deterministically. Paired with {@link BOX_PART_ATTR} below.
 */
const BOX_ATTR = 'data-maidr-anychart-box';

/**
 * Attribute name stamped alongside {@link BOX_ATTR} to identify which
 * visual part of a box a given element represents. Values match the
 * {@link BoxSelector} field names that MAIDR's `BoxTrace` consumes:
 *   - `'iq'`  — filled IQR body (Q1-Q3 range); Q1 and Q3 are derived from
 *               its top/bottom edges via `Svg.buildLineElements`.
 *   - `'q2'`  — median stroke (horizontal line inside the IQR).
 *   - `'min'` — lower whisker (vertical stroke below the IQR).
 *   - `'max'` — upper whisker (vertical stroke above the IQR).
 */
const BOX_PART_ATTR = 'data-maidr-anychart-box-part';

/**
 * Attribute name stamped onto each scatter / point / bubble marker's SVG
 * element by {@link stampScatterAttributes}. The value encodes
 * `<seriesIndex>-<pointIndex>` so per-series selectors can be derived
 * deterministically.
 */
const POINT_ATTR = 'data-maidr-anychart-point';

/**
 * Attribute name stamped onto each heatmap cell's SVG element by
 * {@link stampHeatmapAttributes}. Heatmaps are single-series, so the value
 * encodes `<rowIndex>-<colIndex>` (row-major) for direct lookup.
 */
const HEATMAP_ATTR = 'data-maidr-anychart-heatmap-cell';

/**
 * Attribute name stamped onto each candlestick path element by
 * {@link stampCandlestickAttributes}. Value encodes
 * `<seriesIndex>-<pointIndex>`. AnyChart renders each candle (wick + body)
 * as ONE <path>, so a single attribute on the path lets the model
 * highlight the whole candle across all OHLC segments.
 */
const CANDLESTICK_ATTR = 'data-maidr-anychart-candlestick-cell';

/**
 * Attribute name stamped onto each pie wedge's SVG element by
 * {@link stampPieAttributes}. A pie chart holds a single dataset, but the
 * value still encodes `<seriesIndex>-<sliceIndex>` so it shares the selector
 * shape of every other trace family (the chart-level path stamps series `0`).
 */
const PIE_ATTR = 'data-maidr-anychart-pie-slice';

/**
 * Attribute name stamped onto each funnel (or pyramid) segment's SVG element
 * by {@link stampFunnelAttributes}. Like a pie, a funnel holds a single
 * dataset, so the value encodes `<seriesIndex>-<stageIndex>` with the series
 * always `0` — keeping the selector shape uniform across trace families.
 */
const FUNNEL_ATTR = 'data-maidr-anychart-funnel-stage';

/**
 * Attribute name stamped onto each tag-cloud term's `<text>` element by
 * {@link stampWordCloudAttributes}. The value encodes `<seriesIndex>-<termIndex>`
 * with the series always `0`, and the term index is the term's position in the
 * chart's DATA — not in the SVG, which a cloud packs in an unrelated order.
 */
const WORD_CLOUD_ATTR = 'data-maidr-anychart-word';

/**
 * Attribute name stamped onto each sankey ribbon's `<path>` element by
 * {@link stampSankeyAttributes}. A sankey holds a single dataset, so the value
 * encodes `<seriesIndex>-<flowIndex>` with the series always `0` — keeping the
 * selector shape uniform across trace families. The flow index is the flow's
 * position in the chart's DATA.
 */
const SANKEY_ATTR = 'data-maidr-anychart-flow';

/**
 * Attribute name stamped onto each waterfall bar's SVG element by
 * {@link stampWaterfallAttributes}. A waterfall reads as one sequence of steps
 * however many series drew it (see {@link buildWaterfallLayer}), so the value
 * encodes `<seriesIndex>-<stepIndex>` with the series always `0`.
 */
const WATERFALL_ATTR = 'data-maidr-anychart-waterfall-step';

/**
 * Attribute name stamped onto each marimekko tile's SVG element by
 * {@link stampMosaicAttributes}. The value encodes
 * `<seriesIndex>-<categoryIndex>`.
 */
const MOSAIC_ATTR = 'data-maidr-anychart-tile';

/**
 * Attribute name stamped onto each radar / polar mark's SVG element by
 * {@link stampRadarAttributes}. The value encodes `<seriesIndex>-<spokeIndex>`,
 * where the spoke index is the point's position in the series' DATA.
 */
const RADAR_ATTR = 'data-maidr-anychart-spoke';

/**
 * Attribute name stamped onto each floating bar of a range series by
 * {@link stampDumbbellAttributes}. The value encodes
 * `<seriesIndex>-<pairIndex>`. One element carries a whole pair: AnyChart
 * draws the two ends as one bar, which is also how `DumbbellTrace` resolves
 * them — both ends of a row highlight the same element.
 */
const DUMBBELL_ATTR = 'data-maidr-anychart-pair';

/**
 * Attribute name stamped onto each shaded region of a map by
 * {@link stampChoroplethAttributes}. The value encodes
 * `<seriesIndex>-<regionIndex>`, where the region index is the row's position
 * in the SERIES' data — a map draws every feature of its geodata, in the
 * geodata's order, so document order is not data order here.
 */
const CHOROPLETH_ATTR = 'data-maidr-anychart-region';

/**
 * Attribute name stamped onto each task bar of a gantt chart by
 * {@link stampGanttAttributes}. The value encodes `<laneIndex>-<intervalIndex>`
 * — a gantt has no series API, so the first half names the lane instead.
 */
const GANTT_ATTR = 'data-maidr-anychart-task-bar';

/**
 * Attribute name stamped onto each sunburst arc's SVG element by
 * {@link stampSunburstAttributes}. The value encodes the node's position in
 * the hierarchy's depth-first order, which is the order the arcs are drawn in
 * and therefore the order the layer's data arrives in (#1170).
 */
const SUNBURST_ATTR = 'data-maidr-anychart-sunburst-node';

/**
 * Attribute name stamped onto each circle of an AnyChart circle packing by
 * {@link stampPackAttributes}. The value encodes the node's position in the
 * order the packing draws in -- depth first, siblings largest first (#1170).
 */
const PACK_ATTR = 'data-maidr-anychart-pack-node';

/**
 * How far a circle's radius may sit from the one its magnitude implies before
 * the pairing is refused, as a fraction of the radius.
 *
 * A packing sizes a circle by the square root of its magnitude, so the ratio
 * `r / sqrt(value)` is one constant across a parent's children. Measured
 * across four tree shapes it held to better than one part in ten thousand;
 * this leaves room for the serializer's rounding and nothing else.
 */
const PACK_RADIUS_TOLERANCE = 0.01;

/**
 * Attribute name stamped onto each panel's own `<svg>` root by
 * {@link bindAnyCharts}. Its value is the panel token
 * (`<figureId>-<row>-<col>`), which uniquely identifies one chart's SVG
 * within the page. Every layer selector emitted for a multi-panel figure is
 * prefixed with `[data-maidr-anychart-panel="<token>"] ` so a selector can
 * never leak into another panel, which shares the chart MAIDR resolves the
 * figure's selectors in, nor into another figure on the page.
 */
const PANEL_ATTR = 'data-maidr-anychart-panel';

/**
 * Marks each half of a whisker path the box stamper split in two (see
 * {@link splitTwoSegmentPath}), naming the path it was split from.
 */
const SPLIT_FROM_ATTR = 'data-maidr-anychart-split-from';

/**
 * Identifies one panel (subplot cell) of a multi-panel AnyChart figure.
 * `undefined` everywhere a panel context is accepted means "single-panel
 * mode" — selectors and stamped attribute values then keep their original,
 * un-prefixed shape so existing single-chart behavior is unchanged.
 */
interface PanelContext {
  /** Page-unique token: `<sanitized figureId>-<row>-<col>`. */
  token: string;
  /** Subplot grid row (row-major, visual reading order). */
  row: number;
  /** Subplot grid column. */
  col: number;
}

/**
 * Descendant-combinator prefix scoping a selector to one panel's SVG.
 * Empty string in single-panel mode.
 */
function panelScope(panel: PanelContext | undefined): string {
  return panel ? `[${PANEL_ATTR}="${panel.token}"] ` : '';
}

/**
 * Prefix baked into every stamped attribute VALUE for a panel (e.g.
 * `data-maidr-anychart-bar="<token>:0-3"`). Scoping the values themselves —
 * not just the selectors — also fixes cross-figure collisions between two
 * independently bound charts whose bare `<series>-<point>` values would
 * otherwise be identical. Empty string in single-panel mode.
 */
function panelStampPrefix(panel: PanelContext | undefined): string {
  return panel ? `${panel.token}:` : '';
}

/**
 * Sanitize a figure id for embedding in attribute values / CSS attribute
 * selectors (quotes and other CSS-hostile characters become underscores).
 */
function sanitizePanelToken(value: string): string {
  return value.replace(/[^\w-]/g, '_');
}

/**
 * Resolve the CSS selector for a specific series index.
 *
 * AnyChart's internal SVG structure does not use stable, predictable class
 * names — layer groups carry only randomised `id` and `data-ac-wrapper-id`
 * attributes. When the caller does not supply selectors, we therefore rely
 * on per-element attributes that the adapter stamps during render:
 * - BAR: {@link stampBarAttributes} writes `data-maidr-anychart-bar`.
 * - LINE and STEP: {@link stampLineAttributes} writes
 *   `data-maidr-anychart-line-point` using a class-free geometric DOM walk
 *   (markers must be enabled, which {@link enableLineMarkersIfNeeded}
 *   ensures by mutating the series and forcing a redraw). Step series are
 *   stamped by the same pass — they are in {@link LINE_LIKE_SERIES_TYPES} —
 *   so they share the LINE selector rather than having one of their own.
 * - BOX: handled inside {@link buildBoxLayer} — it constructs a
 *   `BoxSelector[]` referring to the per-part attributes
 *   ({@link BOX_ATTR} + {@link BOX_PART_ATTR}) stamped by
 *   {@link stampBoxAttributes}. `resolveSelector` returns `undefined` for
 *   BOX so that the layer-builder owns selector construction.
 * Callers can override either behaviour by passing an explicit `selectors`
 * entry.
 */
/**
 * One selector per bar, naming the marks in the order the payload lists them.
 *
 * The default bar selector is a prefix match over the stamped attribute, which
 * resolves in document order -- and AnyChart renders its marks in data order
 * whichever way the scale runs. A layer read from the far end therefore cannot
 * use it: point 0 would outline the bar at the opposite end. The per-point
 * stamp {@link stampBarAttributes} already writes is enough to name them one
 * by one, so nothing extra has to be stamped (#1021).
 *
 * @param seriesIndex - Index of the series within its chart
 * @param pointCount  - How many bars the series drew
 * @param panel       - The panel context, in multi-panel mode
 * @returns One selector per point, in the payload's order
 */
function barSelectorsInDrawnOrder(
  seriesIndex: number,
  pointCount: number,
  panel?: PanelContext,
): string[] {
  const scope = panelScope(panel);
  const stamp = panelStampPrefix(panel);
  return Array.from(
    { length: pointCount },
    (_, i) => `${scope}[${BAR_ATTR}="${stamp}${seriesIndex}-${pointCount - 1 - i}"]`,
  );
}

function resolveSelector(
  seriesIndex: number,
  traceType: AnyChartTraceType,
  options?: AnyChartBinderOptions,
  panel?: PanelContext,
): string | string[] | undefined {
  const userSelectors = options?.selectors;
  if (userSelectors && userSelectors.length > 0) {
    // If the array has exactly one element and it is a string, apply it to
    // all series as a shared selector.
    if (userSelectors.length === 1 && typeof userSelectors[0] === 'string')
      return userSelectors[0];
    // Per-series: look up by index.
    return userSelectors[seriesIndex] ?? undefined;
  }

  // No explicit selector → use the per-series stamped attribute selector.
  // BAR uses `data-maidr-anychart-bar`; LINE uses
  // `data-maidr-anychart-line-point` (requires markers enabled on the series,
  // which {@link enableLineMarkersIfNeeded} handles).
  // In multi-panel mode both the selector (descendant of the panel's SVG)
  // and the attribute value (token prefix) are scoped to the panel.
  const scope = panelScope(panel);
  const stamp = panelStampPrefix(panel);
  // Exhaustive over AnyChartTraceType, mirroring buildLayer, so adding a
  // member to that union is a compile error here rather than a silent
  // `undefined` — which is a missing selector, which is a chart that
  // announces correctly but never highlights.
  switch (traceType) {
    case TraceType.BAR:
      return `${scope}[${BAR_ATTR}^="${stamp}${seriesIndex}-"]`;
    // AREA shares the line's markers, and so its selector: an area series is
    // a stroked polyline with a fill under it, and the fill is not navigable.
    // A lollipop's stick is rejected by the marker filter for being long and
    // thin, so the marker on its end is what it highlights — the line's
    // element again.
    case TraceType.LINE:
    case TraceType.STEP:
    case TraceType.AREA:
    case TraceType.LOLLIPOP:
      return `${scope}[${LINE_ATTR}^="${stamp}${seriesIndex}-"]`;
    // A dot plot IS a marker series, drawn by the same code and stamped by the
    // same pass — only the scale under it differs.
    case TraceType.SCATTER:
    case TraceType.DOT:
      return `${scope}[${POINT_ATTR}^="${stamp}${seriesIndex}-"]`;
    case TraceType.DUMBBELL:
      return `${scope}[${DUMBBELL_ATTR}^="${stamp}${seriesIndex}-"]`;
    case TraceType.PIE:
      return `${scope}[${PIE_ATTR}^="${stamp}${seriesIndex}-"]`;
    // Heatmaps are single-series (no series-index prefix); the chart-level
    // builder constructs the selector itself, so this branch only matters as
    // a defensive default when the heatmap path is bypassed.
    case TraceType.HEATMAP:
      return `${scope}[${HEATMAP_ATTR}]`;
    // All three own their selector construction in their layer builder — see
    // the BOX note above; candlestick likewise emits a CandlestickSelector,
    // and a choropleth needs one exact-match entry per region in DATA order,
    // which a prefix selector (resolved in document order) cannot express.
    case TraceType.BOX:
    case TraceType.CANDLESTICK:
    case TraceType.CHOROPLETH:
      return undefined;
  }
}

/**
 * MAIDR's own copies of the marks it outlines. While the reader is in a
 * chart, MAIDR's core copies each mark a layer's selectors match, hides the
 * copy, marks it `data-maidr-owned` and inserts it straight after the mark.
 * A copy carries the mark's stamp and stands where the mark stood, so a
 * stamper that counts the chart's shapes again, after a redraw, must pass it
 * over (see {@link restampOnRedraw}).
 */
const MAIDR_COPY_SELECTOR = '[data-maidr-owned]';

/**
 * The shapes under `root` that match `selector`, without MAIDR's own copies
 * of them (see {@link MAIDR_COPY_SELECTOR}). Every stamper finds its shapes
 * through this or passes over the copies itself, so stamping a chart again
 * while the reader is in it counts what AnyChart drew and nothing else.
 *
 * @param root - Where to look
 * @param selector - Which shapes
 * @returns The shapes, in document order
 */
function queryMarks<T extends Element = SVGElement>(root: ParentNode, selector: string): T[] {
  return Array.from(root.querySelectorAll<T>(selector))
    .filter(element => element.closest(MAIDR_COPY_SELECTOR) === null);
}

/**
 * Collect bar-shape candidate elements from a single root, applying the
 * shared "looks like a bar" filter (non-defs, non-clip, not one of MAIDR's
 * own copies, non-zero bbox, and bbox area below a fraction of the chart SVG
 * to exclude plot-area backgrounds and frame rectangles).
 */
function collectShapeCandidatesFromRoot(
  root: ParentNode,
  svgArea: number,
  maxAreaFraction: number,
): SVGElement[] {
  const out: SVGElement[] = [];
  const shapes = root.querySelectorAll<SVGElement>('rect, path');
  for (const el of Array.from(shapes)) {
    // Skip clip-path / definition shapes, MAIDR's own copies, and any
    // descendant of them.
    if (el.closest(`defs, clipPath, ${MAIDR_COPY_SELECTOR}`))
      continue;
    let bbox: DOMRect | null = null;
    try {
      bbox = (el as unknown as SVGGraphicsElement).getBBox?.() ?? null;
    } catch {
      bbox = null;
    }
    if (!bbox || bbox.width <= 0 || bbox.height <= 0)
      continue;
    // Reject the plot-area background and chart frame: any shape that
    // occupies more than `maxAreaFraction` of the chart SVG is almost
    // certainly not an individual data bar.
    if (svgArea > 0 && bbox.width * bbox.height > svgArea * maxAreaFraction)
      continue;
    out.push(el);
  }
  return out;
}

/**
 * Stamp a stable `data-maidr-anychart-bar` attribute on every bar element
 * rendered by an AnyChart cartesian bar/column series.
 *
 * AnyChart's GraphicsJS renderer does not expose stable CSS classes for
 * individual data points, and AnyChart's public Point API has no
 * `getDomElement()` method. The only reliable cross-version path is to
 * query the rendered SVG for the candidate shapes and stamp them
 * ourselves so MAIDR's highlight layer can find them with a deterministic
 * selector.
 *
 * Filtering layers (in order of preference):
 * 1. Prefer shapes inside series-class groups (`g[class*="series"]`) —
 *    these reliably exclude the plot-area background rectangle that lives
 *    in its own background group.
 * 2. Filter out clip-path / definition shapes.
 * 3. Filter out shapes with zero bounding boxes (invisible markers).
 * 4. Filter out shapes whose bounding box exceeds 40 % of the chart SVG
 *    area — this rejects the plot background and chart frame that
 *    otherwise look identical to bars at the DOM level.
 *
 * In document order the surviving candidates are assigned to each series'
 * points: the first N go to series 0, the next M to series 1, etc. A series
 * hidden with `enabled(false)` draws no bars and takes none. The stamp is
 * idempotent: elements already carrying the attribute are left untouched.
 */
function stampBarAttributes(
  chart: AnyChartInstance,
  svg: SVGElement,
  stampPrefix = '',
): void {
  const seriesCount = chart.getSeriesCount();
  if (seriesCount === 0)
    return;

  // Establish the chart SVG area as a reference for the "too large to be a
  // bar" filter. `getBoundingClientRect()` is used because `getBBox()` on
  // the outer <svg> includes only painted descendants, which is
  // approximately what we want — but getBoundingClientRect is safer across
  // browsers when the SVG has no viewBox set.
  const svgRect = svg.getBoundingClientRect();
  const svgArea = svgRect.width * svgRect.height;
  const MAX_AREA_FRACTION = 0.4;

  // Layer 1: prefer shapes that live inside a series-class group. AnyChart
  // renders the plot-area background outside any series group, so this
  // scoping alone excludes the most common false positive.
  let candidates: SVGElement[] = [];
  const seriesGroups = svg.querySelectorAll<SVGElement>('g[class*="series"]');
  if (seriesGroups.length > 0) {
    for (const g of Array.from(seriesGroups))
      candidates.push(...collectShapeCandidatesFromRoot(g, svgArea, MAX_AREA_FRACTION));
  }

  // Layer 2 (fallback): if no series groups matched or yielded nothing,
  // scan the whole SVG. The area filter still excludes the background.
  if (candidates.length === 0)
    candidates = collectShapeCandidatesFromRoot(svg, svgArea, MAX_AREA_FRACTION);

  // Walk series and stamp the next N candidates per series, in document
  // order. AnyChart renders bar/column series in data order, so document
  // order matches data index.
  let cursor = 0;
  for (let s = 0; s < seriesCount; s++) {
    const series = chart.getSeriesAt(s);
    if (!series)
      continue;
    let seriesType = '';
    try {
      seriesType = series.seriesType();
    } catch {
      // Ignore; defaults to empty string and the type check below skips it.
    }
    // Only stamp for bar/column series; leave other shapes for future work.
    if (seriesType !== 'bar' && seriesType !== 'column')
      continue;
    // A hidden series draws no bars. Counted, it took the bars of the series
    // after it, which then took none, so its highlight outlined the next
    // series' bars and that series' outlined nothing.
    if (series.enabled?.() === false)
      continue;

    // A gap draws no bar, so the bars are paired with the rows that draw one,
    // and each carries its own row's index.
    const rows = extractRawRows(series);
    const drawn = drawnRowIndices(rows);
    const passedOver = zeroRowsBesideGaps(rows, drawn);
    const pointCount = drawn.length;
    if (pointCount === 0)
      continue;

    // If our filter yielded the wrong count, emit one diagnostic warning
    // and degrade gracefully: only stamp the first min(pointCount,
    // remaining) so we never mis-label a non-bar shape.
    const remaining = candidates.length - cursor;
    if (remaining < pointCount) {
      console.warn(
        `[maidr/anychart] Expected ${pointCount} bar shapes for series ${s} `
        + `but only ${remaining} candidate(s) remain after filtering. `
        + 'Highlighting may be incomplete; pass an explicit `selectors` '
        + 'entry to override.',
      );
    }

    const stampCount = Math.min(pointCount, remaining);
    for (let p = 0; p < stampCount; p++) {
      const el = candidates[cursor++];
      if (passedOver.has(drawn[p]))
        continue;
      if (!el.hasAttribute(BAR_ATTR))
        el.setAttribute(BAR_ATTR, `${stampPrefix}${s}-${drawn[p]}`);
    }
  }
}

/**
 * Enable markers on every line-like series whose markers are currently
 * disabled.
 *
 * AnyChart line / area series render only the connecting path by default —
 * no per-point DOM elements exist. MAIDR's highlight layer requires one
 * element per point, so we transparently flip `series.markers().enabled(true)`
 * for these series. AnyChart re-renders the chart on the next tick.
 *
 * @returns `true` if any series had its markers enabled (i.e. the existing
 *   SVG is now stale and the caller must wait for AnyChart's next
 *   `stagerendered` event before stamping).
 */
function enableLineMarkersIfNeeded(chart: AnyChartInstance): boolean {
  // Heatmaps (and any other single-dataset chart types) do not implement
  // `getSeriesCount()` / `getSeriesAt()`. Calling those methods on a heatmap
  // throws `TypeError: getSeriesCount is not a function`. Detect via
  // `getType()` and exit early — heatmaps never need line markers anyway.
  let chartType: string | undefined;
  try {
    chartType = chart.getType?.();
  } catch {
    chartType = undefined;
  }
  // Production AnyChart builds return `'heat-map'` from getType(); dev builds
  // may return `'heatmap'` / `'heat'`. Match by substring (as
  // stampHeatmapAttributes does) so all three route correctly.
  if (chartType?.includes('heat'))
    return false;
  // A pie is the other single-dataset chart type, and its wedges are already
  // one element per slice — there is nothing to enable and no series API to
  // ask. A funnel / pyramid and a tag cloud are in the same position.
  if (chartType?.includes('pie'))
    return false;
  // A sankey is one too: its ribbons are already one element per flow, and
  // asking it for a series count throws. A gantt is the same shape again —
  // its data is a task tree rather than a series list.
  //
  // A map is deliberately *not* in this list: it does expose the series API,
  // so it falls through to the loop below, which no-ops because
  // `'choropleth'` is not in `LINE_LIKE_SERIES_TYPES`. No early return is
  // needed for it.
  if (
    isFunnelChart(chart)
    || isWordCloudChart(chart)
    || isSankeyChart(chart)
    || isSunburstChart(chart)
    || isCirclePackingChart(chart)
    || isGanttChart(chart)
  ) {
    return false;
  }

  const seriesCount = chart.getSeriesCount();
  let mutated = false;

  for (let s = 0; s < seriesCount; s++) {
    const series = chart.getSeriesAt(s);
    if (!series)
      continue;
    let seriesType = '';
    try {
      seriesType = series.seriesType();
    } catch {
      // Skip series whose type cannot be determined.
      continue;
    }
    if (!LINE_LIKE_SERIES_TYPES.has(seriesType))
      continue;

    // Some AnyChart series types do not expose `markers()` even though they
    // render as a line (very old builds). Warn the user so they can enable
    // markers manually in their chart configuration.
    if (typeof series.markers !== 'function') {
      console.warn(
        `[maidr/anychart] Series ${s} ("${seriesType}") does not expose `
        + '`markers()`. Per-point highlighting requires marker rendering; '
        + 'please enable markers manually if highlighting is needed.',
      );
      continue;
    }

    try {
      const markers = series.markers();
      const isEnabled = markers.enabled();
      if (!isEnabled) {
        markers.enabled(true);
        mutated = true;
      }
    } catch (err) {
      console.warn(
        `[maidr/anychart] Could not enable markers on series ${s}:`,
        err,
      );
    }
  }

  return mutated;
}

/**
 * Collect line-marker candidate elements from the entire chart SVG using a
 * class-free geometric filter.
 *
 * AnyChart 8.x renders its SVG with NO stable CSS classes on layer groups —
 * only `id="ac_layer_..."` / `id="ac_path_..."` and `data-ac-wrapper-id`
 * attributes, which are randomly assigned per render. Consequently we cannot
 * scope a "marker layer" query by class; instead we identify markers by
 * their distinctive geometric signature:
 *
 * - small (bbox area < 5 % of chart SVG AND each dimension ≤ 30 px),
 * - visible (computed fill / stroke not both `none`, opacity > 0),
 * - roughly square (aspect ratio < 5 — excludes ticks and short line
 *   segments which are very thin),
 * - not part of `<defs>` / `<clipPath>` (decorative or template shapes),
 * - not one of MAIDR's own copies (see {@link MAIDR_COPY_SELECTOR}),
 * - not a bar {@link stampBarAttributes} has already stamped, which runs
 *   first: a short bar is as small as a marker,
 * - non-zero bbox (degenerate spacer paths such as `d="M 0,0"` are
 *   eliminated by the visibility check as well as by this guard).
 *
 * On a chart with a bubble series, a `<circle>` is kept whatever its size.
 * AnyChart draws each bubble as a `<circle>` sized by the row's `size`, and
 * draws markers, legend icons and the rest of a Cartesian chart as `<path>`s
 * (measured on AnyChart 8.0.0, 8.13.0 and 9.0.0). At the default bubble
 * sizes on a 600 x 400 chart the bubbles were 30 to 128 px across, so the
 * size limits kept only the smallest, or none. A bubble layer with no
 * candidates is no group at all, and every later series took the group
 * after its own: a second bubble series was stamped on the legend icons.
 *
 * Returned candidates carry the bbox-center x so callers can sort them
 * left-to-right (which matches data-point order for line charts).
 *
 * @param svg - The chart's SVG
 * @param svgArea - Its area, in px²
 * @param keepBubbles - Whether the chart draws a bubble series (see
 *   {@link PointLayerOwner.bubbles})
 */
function collectLineMarkerCandidates(
  svg: SVGElement,
  svgArea: number,
  keepBubbles = false,
): Array<{ el: SVGElement; x: number }> {
  // Markers are point-sized; these thresholds are deliberately generous
  // upper bounds so that custom marker symbols (square, diamond, star) all
  // survive while line strokes, plot backgrounds, axis frames, and legend
  // chips are excluded.
  const MAX_AREA_FRACTION = 0.05;
  const MAX_MARKER_DIMENSION = 30;
  const MAX_ASPECT_RATIO = 5;

  const out: Array<{ el: SVGElement; x: number }> = [];
  const shapes = svg.querySelectorAll<SVGElement>(
    'circle, ellipse, path, rect, polygon',
  );

  for (const el of Array.from(shapes)) {
    if (el.closest(`defs, clipPath, ${MAIDR_COPY_SELECTOR}`))
      continue;
    // A bar the bar stamper has already claimed is a column's, however small.
    // Measured on AnyChart 8.13, a column series' bars 30 px wide and 7 to 10
    // px tall pass every test below, and on a chart combining it with a line
    // the line was stamped on the bars and its own markers on nothing.
    if (el.hasAttribute(BAR_ATTR))
      continue;

    let bbox: DOMRect | null = null;
    try {
      bbox = (el as unknown as SVGGraphicsElement).getBBox?.() ?? null;
    } catch {
      bbox = null;
    }
    if (!bbox || bbox.width <= 0 || bbox.height <= 0)
      continue;

    const bubble = keepBubbles && el.tagName.toLowerCase() === 'circle';
    if (!bubble && svgArea > 0 && bbox.width * bbox.height > svgArea * MAX_AREA_FRACTION)
      continue;
    if (!bubble && (bbox.width > MAX_MARKER_DIMENSION || bbox.height > MAX_MARKER_DIMENSION))
      continue;

    const widthOverHeight = bbox.width / bbox.height;
    const heightOverWidth = bbox.height / bbox.width;
    if (widthOverHeight > MAX_ASPECT_RATIO || heightOverWidth > MAX_ASPECT_RATIO)
      continue;

    // Read fill / stroke / opacity from SVG presentation ATTRIBUTES rather
    // than `getComputedStyle()`. Chromium does not reliably propagate SVG
    // presentation attributes (e.g. `fill="#64b5f6"`, `stroke="#64b5f6"`)
    // into computed style — the computed `fill` / `stroke` often come back
    // as empty strings, causing this visibility filter to reject every
    // marker AnyChart renders (which uses attribute-based colours, not
    // CSS). This is the same root cause that broke boxplot highlighting in
    // Phase 9. Direct attribute access matches what AnyChart actually
    // emits.
    const fillAttr = el.getAttribute('fill') || 'none';
    const strokeAttr = el.getAttribute('stroke') || 'none';
    const opacityAttr = Number.parseFloat(el.getAttribute('opacity') || '1');
    if ((fillAttr === 'none' && strokeAttr === 'none') || opacityAttr === 0)
      continue;

    out.push({ el, x: bbox.x + bbox.width / 2 });
  }

  return out;
}

/**
 * Stamp a stable `data-maidr-anychart-line-point="<series>-<index>"`
 * attribute on every marker element rendered by an AnyChart line / area
 * series so MAIDR's highlight overlay can locate each data point.
 *
 * Why a geometric DOM walk and not a class-based query?
 *   AnyChart 8.x exposes NO CSS classes on its layer groups (only
 *   randomised `id` and `data-ac-wrapper-id` attributes) and provides no
 *   public per-point marker DOM accessor on the JS API. Geometric
 *   filtering is therefore the only stable way to identify marker shapes,
 *   matching the strategy already proven by {@link stampBarAttributes}.
 *
 * Strategy:
 *   1. For each line-like series, determine the expected `pointCount`.
 *   2. Run {@link collectLineMarkerCandidates} once over the SVG and group the
 *      candidates by the `ac_layer_` they sit in: AnyChart draws each series'
 *      markers into a layer of its own, and lays those layers out in z-index
 *      order. Within a layer the markers are sorted left-to-right (matching
 *      data-point order).
 *   3. Pair the groups with the series that draw them, in the order AnyChart
 *      draws their layers (see {@link pointLayerOwners}), and stamp the groups
 *      of the line-like series. A scatter-like series' group is left to
 *      {@link stampScatterAttributes}. A series that draws no point-sized
 *      marks — the bars of a combined chart, one that cannot name its type,
 *      one that draws no markers (see {@link drawsMarkers}) — takes none.
 *
 * Splitting one left-to-right list into runs of `pointCount` instead gave a
 * series whatever markers came first along x, whichever series drew them: on
 * a stacked area of three bands the first band took the three markers above
 * its first year and one above the next, so "Desktop, 2021" outlined Mobile's
 * 2019 marker.
 *
 * The stamp is idempotent — re-running on a chart that has already been
 * stamped is a no-op.
 */
function stampLineAttributes(
  chart: AnyChartInstance,
  svg: SVGElement,
  stampPrefix = '',
): void {
  const owners = pointLayerOwners(chart);
  if (!owners.some(owner => owner.family === 'line'))
    return;

  const svgRect = svg.getBoundingClientRect();
  const svgArea = svgRect.width * svgRect.height;

  // One group of candidates per layer, in the order the layers are drawn,
  // each sorted left to right. A bubble series' circles are a group too, so
  // that the groups stay paired with the owners.
  const keepBubbles = owners.some(owner => owner.bubbles);
  const groups = groupByLayer(collectLineMarkerCandidates(svg, svgArea, keepBubbles))
    .map(group => group.sort((a, b) => a.x - b.x));

  for (const [layer, { index: s, family, drawn, passedOver }] of owners.entries()) {
    if (family !== 'line')
      continue;

    const markers = groups[layer] ?? [];
    if (markers.length !== drawn.length) {
      console.warn(
        `[maidr/anychart] Expected ${drawn.length} line-marker shapes for `
        + `series ${s} but found ${markers.length}. `
        + 'Highlighting may be incomplete; ensure markers are enabled on the '
        + 'series or pass an explicit `selectors` entry to override.',
      );
    }

    markers.slice(0, drawn.length).forEach(({ el }, i) => {
      if (passedOver.has(drawn[i]))
        return;
      if (!el.hasAttribute(LINE_ATTR))
        el.setAttribute(LINE_ATTR, `${stampPrefix}${s}-${drawn[i]}`);
    });
  }
}

/**
 * Whether a series draws markers for {@link stampLineAttributes} to find.
 *
 * A series hidden with `enabled(false)` draws nothing, and one whose markers
 * stayed off after {@link enableLineMarkersIfNeeded} draws no markers, so
 * neither has a layer of its own. Handed the next layer, a hidden series
 * outlined the next series' markers, and every series after it took the layer
 * of the one after it. A series that cannot say is taken to draw them.
 *
 * @param series - A line-like series
 * @returns False when the series says it draws no markers
 */
function drawsMarkers(series: AnyChartSeries): boolean {
  try {
    return series.enabled?.() !== false && series.markers?.().enabled() !== false;
  } catch {
    return true;
  }
}

/**
 * Split shapes into one group per `ac_layer_` they sit in, keeping the order
 * the layers are drawn in. A shape outside every layer joins the group of the
 * others like it, so an SVG with no layer structure is one group.
 *
 * @param candidates - Shapes in document order
 * @returns The groups, in the document order of each one's first shape
 */
function groupByLayer<T extends { el: SVGElement }>(candidates: T[]): T[][] {
  const groups = new Map<Element | null, T[]>();
  for (const candidate of candidates) {
    const layer = candidate.el.closest('g[id^="ac_layer_"]');
    const group = groups.get(layer);
    if (group)
      group.push(candidate);
    else
      groups.set(layer, [candidate]);
  }
  return Array.from(groups.values());
}

/**
 * AnyChart series types that render as point clouds (scatter / bubble /
 * marker). These map to {@link TraceType.SCATTER} and require per-point
 * highlight attributes to be stamped.
 */
const SCATTER_LIKE_SERIES_TYPES = new Set([
  'marker',
  'scatter',
  'bubble',
]);

/**
 * A series that draws a layer of point-sized marks: a line's markers, or a
 * scatter series' points.
 */
interface PointLayerOwner {
  /** The series' index on the chart, which its stamps carry. */
  index: number;
  /**
   * Which stamper stamps its marks. `'none'` is a layer no stamper stamps:
   * the markers a bubble series draws over its bubbles (see
   * {@link drawsBubbleMarkers}).
   */
  family: 'line' | 'scatter' | 'none';
  /**
   * Whether the marks are a bubble series' bubbles: `<circle>`s of any size,
   * drawn in data order (see {@link collectLineMarkerCandidates}).
   */
  bubbles: boolean;
  /**
   * The index of each row it draws a mark for (see {@link drawnRowIndices}):
   * its marks are paired with these rows.
   */
  drawn: number[];
  /** The rows among them whose marks are left unstamped. */
  passedOver: Set<number>;
}

/**
 * Whether a series' layer is read by `BarTrace`: a dot plot (a marker series
 * against named categories, see {@link resolveMarkerVariant}) or a lollipop
 * (a `stick` series).
 *
 * @param chart - The chart the series belongs to
 * @param series - A series that draws point-sized marks
 * @returns True for a dot plot or a lollipop
 */
function readsAsBars(chart: AnyChartInstance, series: AnyChartSeries): boolean {
  let seriesType = '';
  try {
    seriesType = series.seriesType();
  } catch {
    return false;
  }
  return mapSeriesType(seriesType) === TraceType.LOLLIPOP
    || resolveMarkerVariant(chart, seriesType) === TraceType.DOT;
}

/**
 * The series that each draw a layer of point-sized marks, in the order
 * AnyChart draws those layers: line-like series that draw markers (see
 * {@link drawsMarkers}) and scatter-like series that are drawn.
 *
 * The line and scatter stampers share this one list, because AnyChart writes
 * the layers in z-index order rather than series order. Measured on AnyChart
 * 8.13: a marker or area series is drawn at z-index 30 and a line or stick at
 * 31, plus 0.00001 for each series added before it, and a line-like series
 * draws its markers 0.000012 above itself. So beside a line or an area, a
 * marker series' points came first whichever series was added first. Each
 * stamper counted only its own series, in series order, so the line or area
 * took the marker series' points, and a marker series raised above a line
 * with `zIndex()` took the line's markers. A series that reports no z-index
 * keeps its place in series order.
 *
 * @param chart - A Cartesian chart
 * @returns The owners, one per layer, in the order the layers are drawn
 */
function pointLayerOwners(chart: AnyChartInstance): PointLayerOwner[] {
  const owners: Array<PointLayerOwner & { zIndex: number }> = [];
  const seriesCount = chart.getSeriesCount();
  for (let s = 0; s < seriesCount; s++) {
    const series = chart.getSeriesAt(s);
    if (!series)
      continue;
    const family = pointLayerFamily(series);
    if (!family)
      continue;
    // A row with no value draws no mark, so a series of nothing but gaps
    // draws no layer of marks to pair it with. A scatter layer also leaves
    // out a row whose x is not a number, which draws no point either.
    const rows = extractRawRows(series);
    const bars = readsAsBars(chart, series);
    const drawn = family === 'scatter' && !bars
      ? scatterRowIndices(series, rows)
      : drawnRowIndices(rows);
    if (drawn.length === 0)
      continue;
    const passedOver = bars ? zeroRowsBesideGaps(rows, drawn) : new Set<number>();
    const bubbles = family === 'scatter' && isBubbleSeries(series);
    owners.push({ index: s, family, bubbles, drawn, passedOver, zIndex: pointLayerZIndex(series, family) });
    // Its markers are a layer of their own, one marker on each bubble, at the
    // markers' own z-index, as a line's are (measured on AnyChart 8.13.0:
    // 30.000012 for a bubble series at 30). Left out of the list, that layer
    // was paired with the next series above it: a line beside the bubbles
    // was stamped on the bubbles' markers instead of its own.
    if (bubbles && drawsBubbleMarkers(series))
      owners.push({ index: s, family: 'none', bubbles: false, drawn, passedOver, zIndex: pointLayerZIndex(series, 'line') });
  }
  // `sort` is stable, so layers at the same z-index stay in series order.
  return owners.sort((a, b) => a.zIndex - b.zIndex);
}

/**
 * Whether a series is a bubble series.
 *
 * @param series - A scatter-like series
 * @returns True for a `bubble` series
 */
function isBubbleSeries(series: AnyChartSeries): boolean {
  try {
    return series.seriesType() === 'bubble';
  } catch {
    return false;
  }
}

/**
 * Whether a bubble series draws markers over its bubbles. Its markers are off
 * unless the chart turns them on: measured on AnyChart 8.0.0, 8.13.0 and
 * 9.0.0, `markers().enabled()` is `false` by default, and after
 * `markers(true)` it is `true` and one marker is drawn at each bubble's
 * centre.
 *
 * @param series - A bubble series
 * @returns True when its markers are on
 */
function drawsBubbleMarkers(series: AnyChartSeries): boolean {
  try {
    return series.markers?.().enabled() === true;
  } catch {
    return false;
  }
}

/**
 * Which stamper a series' point-sized marks belong to, if it draws any.
 *
 * @param series - Any series of a Cartesian chart
 * @returns `'line'` for a line-like series that draws markers, `'scatter'`
 *   for a scatter-like series that is drawn, and `null` otherwise
 */
function pointLayerFamily(series: AnyChartSeries): 'line' | 'scatter' | null {
  let seriesType = '';
  try {
    seriesType = series.seriesType();
  } catch {
    return null;
  }
  if (LINE_LIKE_SERIES_TYPES.has(seriesType))
    return drawsMarkers(series) ? 'line' : null;
  // A hidden series draws no points. Its `markers()` say nothing here:
  // measured on AnyChart 8.13, a marker series reports its markers as
  // disabled while it draws every point.
  if (SCATTER_LIKE_SERIES_TYPES.has(seriesType))
    return series.enabled?.() === false ? null : 'scatter';
  return null;
}

/**
 * The z-index a series' point-sized marks are drawn at: a line-like series'
 * markers at their own, a scatter-like series' points at the series'. Either
 * is 0 when the series reports none.
 *
 * @param series - A series {@link pointLayerFamily} places in `family`, or a
 *   bubble series, passed as `'line'` for the z-index of its markers
 * @param family - Which marks the series draws
 * @returns The z-index of the layer holding the marks
 */
function pointLayerZIndex(series: AnyChartSeries, family: 'line' | 'scatter'): number {
  try {
    const markersZIndex = family === 'line' ? series.markers?.().zIndex?.() : undefined;
    const zIndex = markersZIndex ?? series.zIndex?.();
    return typeof zIndex === 'number' && Number.isFinite(zIndex) ? zIndex : 0;
  } catch {
    return 0;
  }
}

/**
 * Stamp `data-maidr-anychart-point="<series>-<index>"` on every scatter /
 * marker / bubble point so MAIDR's highlight service can locate each data
 * point via attribute selector.
 *
 * Strategy mirrors {@link stampLineAttributes}: AnyChart does not expose
 * per-point DOM accessors, so we use {@link collectLineMarkerCandidates} to
 * geometrically filter point-sized shapes. Scatter points are visually
 * identical to line markers (small, roughly square), so the same filter
 * applies, and AnyChart draws each series' points into a layer of its own, so
 * the candidates are grouped by layer and paired with the series that draw
 * them, lines included (see {@link pointLayerOwners}). A hidden series takes
 * none.
 *
 * Within a group the sort order is x-center primary, y-center secondary,
 * matching `ScatterTrace.groupSvgElements`'s X→Y grouping expectation.
 * Splitting one sorted list into runs of `pointCount` instead gave a series
 * whatever points came first along x, whichever series drew them: of two
 * series measured at the same x values, the first took both series' points at
 * the first half of the x values.
 *
 * A bubble series' group is not sorted. Its circles are kept in the order
 * they are drawn, which is data order (measured on AnyChart 8.0.0, 8.13.0 and
 * 9.0.0 with rows out of x order and out of size order), and each is stamped
 * with its row's index. `ScatterTrace` pairs the n-th mark its selector
 * matches with the n-th point, and the layer's points are in data order.
 *
 * Idempotent — re-running on a chart that has already been stamped is a
 * no-op.
 */
function stampScatterAttributes(
  chart: AnyChartInstance,
  svg: SVGElement,
  stampPrefix = '',
): void {
  const owners = pointLayerOwners(chart);
  if (!owners.some(owner => owner.family === 'scatter'))
    return;

  const svgRect = svg.getBoundingClientRect();
  const svgArea = svgRect.width * svgRect.height;

  // Reuse the line-marker geometric filter; scatter points have the same
  // shape profile (small + roughly square). We attach a y-center to each
  // candidate so the sort can disambiguate points sharing an x-center.
  const keepBubbles = owners.some(owner => owner.bubbles);
  const rawCandidates = collectLineMarkerCandidates(svg, svgArea, keepBubbles);
  const candidates = rawCandidates.map((c) => {
    let bbox: DOMRect | null = null;
    try {
      bbox = (c.el as unknown as SVGGraphicsElement).getBBox?.() ?? null;
    } catch {
      bbox = null;
    }
    const y = bbox ? bbox.y + bbox.height / 2 : 0;
    return { el: c.el, x: c.x, y };
  });
  // One group of candidates per layer, in the order the layers are drawn.
  const groups = groupByLayer(candidates);

  for (const [layer, { index: s, family, bubbles, drawn, passedOver }] of owners.entries()) {
    if (family !== 'scatter')
      continue;

    const group = groups[layer] ?? [];
    const points = bubbles ? group : group.sort((a, b) => (a.x - b.x) || (a.y - b.y));
    // The rows counted are the ones the layer keeps, which leaves out a row
    // whose size draws no bubble (see {@link drawsBubble}). Should the
    // circles still not match them, pairing them in order would outline
    // each later row on the next row's bubble, so the series is not stamped.
    if (bubbles && points.length !== drawn.length) {
      console.warn(
        `[maidr/anychart] Highlighting is disabled for bubble series ${s}: `
        + `it draws ${points.length} bubbles for ${drawn.length} rows.`,
      );
      continue;
    }
    if (points.length !== drawn.length) {
      console.warn(
        `[maidr/anychart] Expected ${drawn.length} scatter marker shapes for `
        + `series ${s} but found ${points.length}. `
        + 'Highlighting may be incomplete; pass an explicit `selectors` entry '
        + 'to override.',
      );
    }

    for (const [i, c] of points.slice(0, drawn.length).entries()) {
      // Only a dot plot passes marks over, and its points sorted by x are in
      // data order.
      if (passedOver.has(drawn[i]))
        continue;
      if (c.el.hasAttribute(POINT_ATTR))
        continue;
      // The points are sorted by position, which is not data order on a
      // scatter, so the index is the point's place in that order rather
      // than its row's. Bubbles are in data order and carry their row's.
      c.el.setAttribute(POINT_ATTR, `${stampPrefix}${s}-${bubbles ? drawn[i] : i}`);
      // A bubble is a `<circle>`, whose own `cx` / `cy` place it.
      if (bubbles)
        continue;
      // Stamp the bbox-center as `cx` / `cy` so MAIDR's
      // `ScatterTrace.groupSvgElements` can extract coordinates from these
      // <path> elements directly. AnyChart scatter markers render as
      // two-arc circle paths (e.g. `d="M cx cy A 5 5 0 0 1 ..."`) with NO
      // `cx` / `cy` / `x` / `y` / `transform` attributes — without those
      // attributes, every element returns NaN coordinates and grouping
      // silently collapses to empty highlight buckets. `cx` / `cy` on
      // <path> is inert for SVG rendering (the `d` attribute alone
      // controls the shape), so this is purely additive metadata.
      c.el.setAttribute('cx', String(c.x));
      c.el.setAttribute('cy', String(c.y));
    }
  }
}

// ---------------------------------------------------------------------------
// Box attribute stamping (class-free geometric classification)
// ---------------------------------------------------------------------------

/**
 * Geometric thresholds used by {@link stampBoxAttributes} and its helpers.
 * Calibrated against AnyChart 8.x's GraphicsJS renderer; tighter values
 * risk missing valid candidates, looser values risk picking up axis lines
 * or chart-frame decorations.
 */
const BOX_MAX_AREA_FRACTION = 0.4; // exclude plot background / frame
const BOX_MIN_AREA_FRACTION = 0.001; // exclude axis ticks / 1-px decorations
// Aspect ratio threshold (longer dimension / shorter). 1.5 is permissive
// enough to admit thick-stroked medians on small/narrow boxes while still
// rejecting nearly-square shapes.
const BOX_ASPECT_THRESHOLD = 1.5;
// ± px slack when aligning whiskers / median to IQR center. 15 px tolerates
// sub-pixel rounding and slight horizontal offsets in dodged layouts;
// still tight enough to exclude axis lines, which sit at the chart edges.
const BOX_CENTER_TOLERANCE_PX = 15;

/**
 * One IQR-body candidate after the geometric filter pass.
 */
interface IqCandidate {
  el: SVGElement;
  bbox: DOMRect;
  cx: number;
  cy: number;
}

/**
 * Collect every shape that looks like the filled IQR body of a box plot:
 * a visible filled `<rect>` or `<path>` whose bbox occupies a small-to-
 * moderate fraction of the chart SVG. Sized to exclude both the plot-area
 * background (too big) and axis/tick decorations (too small).
 */
function collectIqCandidates(
  svg: SVGElement,
  svgArea: number,
): IqCandidate[] {
  const out: IqCandidate[] = [];
  for (const el of queryMarks(svg, 'rect, path')) {
    if (el.closest('defs, clipPath'))
      continue;
    let bbox: DOMRect | null = null;
    try {
      bbox = (el as unknown as SVGGraphicsElement).getBBox?.() ?? null;
    } catch {
      bbox = null;
    }
    if (!bbox || bbox.width <= 0 || bbox.height <= 0)
      continue;
    if (svgArea > 0) {
      const fraction = (bbox.width * bbox.height) / svgArea;
      if (fraction > BOX_MAX_AREA_FRACTION || fraction < BOX_MIN_AREA_FRACTION)
        continue;
    }
    let style: CSSStyleDeclaration | null = null;
    try {
      style = window.getComputedStyle(el);
    } catch {
      style = null;
    }
    if (style) {
      const fill = style.fill || 'none';
      const fillOpacity = Number.parseFloat(style.fillOpacity || '1');
      if (fill === 'none' || fill === 'transparent' || fillOpacity < 0.01)
        continue;
    }
    out.push({
      el,
      bbox,
      cx: bbox.x + bbox.width / 2,
      cy: bbox.y + bbox.height / 2,
    });
  }
  return out;
}

/**
 * Inspect an SVG element and report whether it could be a stroke-only line
 * segment whose bbox passes the basic geometric checks (non-defs, non-zero,
 * not already stamped, stroke visible, fill effectively absent).
 *
 * "Fill effectively absent" mirrors {@link collectIqCandidates}'s visibility
 * test: a path is treated as stroke-only when `fill === 'none'`, `fill ===
 * 'transparent'`, or `fill-opacity < 0.01`. AnyChart frequently emits
 * `fill="black" fill-opacity="0"` on its stroke-only paths, so checking
 * the resolved color alone would incorrectly reject every median /
 * whisker stroke.
 */
function strokeBBoxOf(el: SVGElement): DOMRect | null {
  if (el.closest('defs, clipPath'))
    return null;
  if (el.hasAttribute(BOX_ATTR))
    return null;

  // Use SVG presentation attributes directly. getComputedStyle() does not
  // reliably reflect attribute-based stroke/fill across browsers (Chromium
  // often returns "" / "none" for stroke="#xxx" set as an attribute). This
  // was the silent killer in earlier phases: every stroke-only median and
  // whisker path was being rejected here before any geometric check ran.
  const strokeAttr = el.getAttribute('stroke');
  if (!strokeAttr || strokeAttr === 'none')
    return null;
  const fillAttr = el.getAttribute('fill') || 'none';
  const fillOpacity = Number.parseFloat(
    el.getAttribute('fill-opacity') || '1',
  );
  const fillVisible
    = fillAttr !== 'none' && fillAttr !== 'transparent' && fillOpacity >= 0.01;
  if (fillVisible)
    return null;

  let bbox: DOMRect | null = null;
  try {
    bbox = (el as unknown as SVGGraphicsElement).getBBox?.() ?? null;
  } catch {
    bbox = null;
  }
  if (!bbox)
    return null;

  // Inflate by stroke-width. Pure-horizontal paths (e.g. medians) have
  // geometric height=0 and pure-vertical paths (e.g. whisker stems) have
  // geometric width=0; without inflation, those would be rejected by the
  // "width<=0 || height<=0" guard even though they paint a visible stroke.
  const strokeWidth = Number.parseFloat(
    el.getAttribute('stroke-width') || '1',
  );
  const pad = Math.max(strokeWidth / 2, 0.5);
  const inflatedWidth = bbox.width + pad * 2;
  const inflatedHeight = bbox.height + pad * 2;
  if (inflatedWidth <= 0 || inflatedHeight <= 0)
    return null;

  return new DOMRect(
    bbox.x - pad,
    bbox.y - pad,
    inflatedWidth,
    inflatedHeight,
  );
}

/**
 * Find the median stroke for a given IQR box: a horizontal-ish stroke-only
 * shape whose center sits inside the IQR bbox and whose x-center aligns
 * with the IQR x-center (within tolerance).
 */
function findMedianElement(
  svg: SVGElement,
  iq: IqCandidate,
): SVGElement | null {
  for (const el of queryMarks(svg, 'path, line')) {
    // Skip elements already claimed by a previous box. Without this guard
    // the scan can re-return a median that was already stamped (because
    // x-center/y-band overlap between boxes is possible).
    if (el.hasAttribute(BOX_ATTR))
      continue;
    // AnyChart groups each box-plot box's primitives under the same parent
    // `<g data-ac-wrapper-id="…">`. Reject candidates that don't share a
    // parent group with the IQR — this keeps axis baselines, gridlines, and
    // neighbouring boxes' medians out of consideration even when their
    // bbox center happens to align with this box's cx.
    if (el.parentElement && iq.el.parentElement
      && el.parentElement !== iq.el.parentElement) {
      continue;
    }
    const bbox = strokeBBoxOf(el);
    if (!bbox)
      continue;
    // Reject degenerate caps and tiny decorations: a typical median is
    // (IQR-width × stroke-width) ≈ 60-100 px². 20px² is well below that
    // but excludes zero-area path siblings.
    if (bbox.width * bbox.height < 20)
      continue;
    // Horizontal aspect.
    if (bbox.width < bbox.height * BOX_ASPECT_THRESHOLD)
      continue;
    const cx = bbox.x + bbox.width / 2;
    if (Math.abs(cx - iq.cx) > BOX_CENTER_TOLERANCE_PX)
      continue;
    const cy = bbox.y + bbox.height / 2;
    if (cy < iq.bbox.y || cy > iq.bbox.y + iq.bbox.height)
      continue;
    // Spatial overlap check: median's x-range must overlap the IQR's
    // x-range. Center+tolerance alone can admit a same-y-level horizontal
    // stroke that's horizontally offset (e.g. a neighbouring box's median
    // when the boxes are dodged tightly).
    const medianLeft = bbox.x;
    const medianRight = bbox.x + bbox.width;
    const iqLeft = iq.bbox.x;
    const iqRight = iq.bbox.x + iq.bbox.width;
    if (medianRight <= iqLeft || medianLeft >= iqRight)
      continue;
    return el;
  }
  return null;
}

/**
 * Split a `<path>` whose `d` contains two `M` commands into two new
 * sibling paths, one per `M…L…` subpath. Used when AnyChart emits both
 * whiskers as a single path element. Copies stroke styling and the
 * `data-ac-wrapper-id` attribute so the clones look identical, then hides
 * the original. The new paths are returned in document order (first M,
 * then second M).
 *
 * Returns `[path]` unchanged if the path contains fewer than two `M`
 * commands or the split cannot be performed safely.
 */
function splitTwoSegmentPath(path: SVGElement): SVGElement[] {
  const d = path.getAttribute('d') ?? '';
  // AnyChart typically emits uppercase commands, but use the case-
  // insensitive flag so a lowercase `m` does not break detection.
  const moveMatches = d.match(/m/gi) ?? [];
  if (moveMatches.length < 2)
    return [path];

  // Split before each M, drop the leading empty element if present.
  const segments = d.split(/(?=m)/gi).map(s => s.trim()).filter(Boolean);
  if (segments.length < 2)
    return [path];

  const NS = 'http://www.w3.org/2000/svg';
  const parent = path.parentNode;
  if (!parent)
    return [path];

  const clones: SVGElement[] = [];
  for (const seg of segments) {
    const clone = document.createElementNS(NS, 'path') as SVGElement;
    clone.setAttribute('d', seg);
    const stroke = path.getAttribute('stroke');
    if (stroke !== null)
      clone.setAttribute('stroke', stroke);
    const strokeWidth = path.getAttribute('stroke-width');
    if (strokeWidth !== null)
      clone.setAttribute('stroke-width', strokeWidth);
    const strokeLinecap = path.getAttribute('stroke-linecap');
    if (strokeLinecap !== null)
      clone.setAttribute('stroke-linecap', strokeLinecap);
    clone.setAttribute('fill', 'none');
    const wrapperId = path.getAttribute('data-ac-wrapper-id');
    if (wrapperId !== null)
      clone.setAttribute('data-ac-wrapper-id', wrapperId);
    // Mark provenance so the split is identifiable in DevTools.
    clone.setAttribute(SPLIT_FROM_ATTR, path.id || '');
    parent.insertBefore(clone, path);
    clones.push(clone);
  }

  // Hide the original (rather than removing it) to avoid any AnyChart
  // bookkeeping that might rely on the node still being present.
  path.setAttribute('visibility', 'hidden');
  return clones;
}

/**
 * How far a whisker stem's inner end may sit from the box edge it starts at.
 * AnyChart draws the two from the same coordinate, so this covers rounding.
 */
const WHISKER_EDGE_TOLERANCE_PX = 1;

/**
 * Whether one subpath of a whisker path is a stem rather than a cap.
 *
 * A stem runs out from the box's top or bottom edge, so one of its ends sits
 * on that edge; a cap sits at the far end, drawn flat across the stem or, at
 * AnyChart's default whisker width of zero, as a single point. Position is
 * what tells them apart, not length: a stem is only as long as the gap between
 * the quartile and the extreme, and a set whose minimum is two units below its
 * first quartile draws one about a pixel long.
 *
 * @param segment - The subpath's geometric box
 * @param iq - The box it belongs to
 * @returns True for a vertical stroke with an end on the box's top or bottom
 */
function isWhiskerStem(segment: DOMRect, iq: IqCandidate): boolean {
  if (segment.height <= 0 || segment.width > WHISKER_EDGE_TOLERANCE_PX)
    return false;
  const touches = (end: number, edge: number): boolean =>
    Math.abs(end - edge) <= WHISKER_EDGE_TOLERANCE_PX;
  return touches(segment.y + segment.height, iq.bbox.y)
    || touches(segment.y, iq.bbox.y + iq.bbox.height);
}

/**
 * Resolve the whisker DOM for a given IQR box and return the two split
 * segments labeled by orientation relative to the box center.
 *
 * AnyChart frequently renders both whiskers as one `<path>` whose `d`
 * attribute contains two `M…L…` subpaths (lower + upper). We detect and
 * split such paths via {@link splitTwoSegmentPath}; if the path already
 * contains a single subpath we use it directly.
 *
 * Returns `[]` if no candidate stroke aligns with the IQR x-center.
 */
function findWhiskerElements(
  svg: SVGElement,
  iq: IqCandidate,
): Array<{ el: SVGElement; isUpper: boolean }> {
  const out: Array<{ el: SVGElement; isUpper: boolean }> = [];
  for (const el of queryMarks(svg, 'path, line')) {
    // Skip elements already stamped by a previous box (IQR bodies, prior
    // whisker/median scans, or split clones). Without this guard, a box's
    // whisker scan can match siblings owned by an earlier box and prevent
    // legitimate per-box matches.
    if (el.hasAttribute(BOX_ATTR))
      continue;

    const bbox = strokeBBoxOf(el);
    if (!bbox)
      continue;
    // X-center must align with IQR center; this is the strongest filter
    // because whiskers are vertical and pass through the box center.
    const cx = bbox.x + bbox.width / 2;
    if (Math.abs(cx - iq.cx) > BOX_CENTER_TOLERANCE_PX)
      continue;
    // AnyChart groups each box-plot box's primitives under the same parent
    // `<g data-ac-wrapper-id="…">`. Reject candidates that don't share a
    // parent group with the IQR — this keeps axis baselines and grid lines
    // from leaking through when their bbox center happens to align with a
    // box's cx (most likely the centermost box).
    if (el.parentElement && iq.el.parentElement
      && el.parentElement !== iq.el.parentElement) {
      continue;
    }
    // Reject degenerate caps: AnyChart emits zero-length path siblings like
    // `d="M x y L x y M x y L x y"` for whisker caps. Their bbox height is
    // effectively zero (only stroke-width). Real whisker stems are tens of
    // pixels tall, so a 2px minimum is generous.
    if (bbox.height < 2)
      continue;
    // Either a single vertical stroke or a two-segment path covering both.
    // For a path, attempt to split before applying the aspect filter so a
    // single-element pair becomes two individually classifiable segments.
    if (el.tagName.toLowerCase() === 'path') {
      const splits = splitTwoSegmentPath(el);
      if (splits.length >= 2) {
        for (const seg of splits) {
          let segBox: DOMRect | null = null;
          try {
            segBox = (seg as unknown as SVGGraphicsElement).getBBox?.() ?? null;
          } catch {
            segBox = null;
          }
          if (!segBox || !isWhiskerStem(segBox, iq))
            continue;
          const segCy = segBox.y + segBox.height / 2;
          out.push({ el: seg, isUpper: segCy < iq.cy });
        }
        // Once we've successfully consumed a multi-segment path for THIS
        // box (verified by the x-center filter above), stop scanning so we
        // don't pick up another box's whisker that happens to align.
        if (out.length >= 2)
          return out;
        continue;
      }
    }

    // Single-segment path or <line>: require vertical aspect.
    if (bbox.height < Math.max(bbox.width, 1) * BOX_ASPECT_THRESHOLD)
      continue;
    const cy = bbox.y + bbox.height / 2;
    out.push({ el, isUpper: cy < iq.cy });
    if (out.length >= 2)
      return out;
  }

  return out;
}

/**
 * Stamp `data-maidr-anychart-box="<series>-<box>"` and
 * `data-maidr-anychart-box-part="iq|q2|min|max"` attributes onto every
 * IQR / median / whisker element of every box-plot series in the chart.
 *
 * Why a geometric DOM walk and not a class-based query?
 *   AnyChart 8.x uses NO CSS classes — only randomised `id` and
 *   `data-ac-wrapper-id` attributes. There is also no public per-point
 *   DOM accessor on the JS API. Geometric filtering is therefore the
 *   only stable way to identify the IQR body, median stroke, and whisker
 *   segments, matching the strategy already proven by
 *   {@link stampBarAttributes} and {@link stampLineAttributes}.
 *
 * Strategy:
 *   1. For each `box` series, collect all visible filled rect/path shapes
 *      whose bbox sits between {@link BOX_MIN_AREA_FRACTION} and
 *      {@link BOX_MAX_AREA_FRACTION} of the SVG area. Sort left-to-right
 *      to match the iterator's data order.
 *   2. For each box `b` (`0…points.length-1`):
 *      a. Stamp the IQR element with `BOX_ATTR="s-b"` + `BOX_PART_ATTR="iq"`.
 *         Q1 and Q3 are NOT stamped — MAIDR derives them from the IQ
 *         element's top/bottom edges via `Svg.buildLineElements`.
 *      b. Find the median stroke (horizontal stroke-only shape whose
 *         center sits inside the IQ bbox) and stamp `"q2"`.
 *      c. Find the whisker pair. If AnyChart renders them as one path
 *         containing two `M…L…` subpaths, split in place into two
 *         sibling paths via {@link splitTwoSegmentPath}. Classify each
 *         as `"max"` (above IQR center) or `"min"` (below).
 *
 * All stamps are idempotent: re-running on an already-stamped chart is a
 * no-op. Outlier sections are NOT handled because AnyChart's iterator API
 * does not expose outlier arrays.
 */
function stampBoxAttributes(
  chart: AnyChartInstance,
  svg: SVGElement,
  stampPrefix = '',
): void {
  const seriesCount = chart.getSeriesCount();
  if (seriesCount === 0)
    return;

  const svgRect = svg.getBoundingClientRect();
  const svgArea = svgRect.width * svgRect.height;

  // Collect IQR candidates once; partition per-series below.
  const allIqCandidates = collectIqCandidates(svg, svgArea);
  allIqCandidates.sort((a, b) => a.cx - b.cx);

  let multiSeriesWarned = false;
  let consumedIqIndex = 0;

  for (let s = 0; s < seriesCount; s++) {
    const series = chart.getSeriesAt(s);
    if (!series)
      continue;
    let seriesType = '';
    try {
      seriesType = series.seriesType();
    } catch {
      continue;
    }
    if (seriesType !== 'box' || !isDrawnSeries(series))
      continue;

    const rows = extractRawRows(series);
    const boxCount = rows.length;
    if (boxCount === 0)
      continue;

    if (seriesCount > 1 && !multiSeriesWarned) {
      console.warn(
        '[maidr/anychart] Multi-series box highlighting uses an offset-'
        + 'based partition of IQR candidates and may misattribute boxes '
        + 'across series with overlapping geometry. For precise highlighting, '
        + 'pass an explicit `selectors` entry to bindAnyChart().',
      );
      multiSeriesWarned = true;
    }

    const start = consumedIqIndex;
    const end = Math.min(start + boxCount, allIqCandidates.length);
    consumedIqIndex = end;

    if (end - start < boxCount) {
      console.warn(
        `[maidr/anychart] Expected ${boxCount} IQR shapes for box series `
        + `${s} but found ${Math.max(0, end - start)}. Highlighting may be `
        + 'incomplete; pass an explicit `selectors` entry to override.',
      );
    }

    for (let b = 0; b < end - start; b++) {
      const iq = allIqCandidates[start + b];
      if (!iq.el.hasAttribute(BOX_ATTR)) {
        iq.el.setAttribute(BOX_ATTR, `${stampPrefix}${s}-${b}`);
        iq.el.setAttribute(BOX_PART_ATTR, 'iq');
      }

      const median = findMedianElement(svg, iq);
      if (median && !median.hasAttribute(BOX_ATTR)) {
        median.setAttribute(BOX_ATTR, `${stampPrefix}${s}-${b}`);
        median.setAttribute(BOX_PART_ATTR, 'q2');
      } else if (!median) {
        // A box whose median stroke was not found highlights without its
        // middle line, so this is a real shortfall rather than a trace: the
        // bbox is what says whether the scan missed an element or AnyChart
        // drew none (which it can, when the median colour matches the fill).
        console.warn(
          `[maidr/anychart] Box ${s}-${b}: no median found. IQR bbox:`,
          iq.bbox,
        );
      }

      const whiskers = findWhiskerElements(svg, iq);
      if (whiskers.length !== 2) {
        // A box has exactly two stems, a min and a max. Any other count means
        // one of them will not highlight.
        console.warn(
          `[maidr/anychart] Box ${s}-${b}: expected 2 whiskers, found `
          + `${whiskers.length}. IQR cx=${iq.cx.toFixed(1)}, `
          + `cy=${iq.cy.toFixed(1)}`,
        );
      }
      for (const { el, isUpper } of whiskers) {
        if (el.hasAttribute(BOX_ATTR))
          continue;
        el.setAttribute(BOX_ATTR, `${stampPrefix}${s}-${b}`);
        el.setAttribute(BOX_PART_ATTR, isUpper ? 'max' : 'min');
      }
    }
  }
}

function asNumber(v: unknown, fallback = 0): number {
  if (typeof v === 'number')
    return v;
  const n = Number(v);
  return Number.isNaN(n) ? fallback : n;
}

/**
 * A row's magnitude, or `null` where it has none.
 *
 * Measured on AnyChart 8.13.0, on a column chart and on an ordinal polar
 * chart, for the value of one row of four:
 *
 *   value                     drawn                     read as
 *   `null`, absent, `NaN`     nothing                   gap
 *   `'x'` (not a number)      nothing                   gap
 *   `true`, `false`           nothing                   gap
 *   `''`, `'  '`              a mark of height 0        0
 *   `Infinity`                nothing: `draw()` throws  gap
 *   `-Infinity`               every mark off the plot   gap
 *
 * {@link asNumber} answered `0` for the first rows of the table (and `1` for
 * `true`), so a gap was announced as a reading, reachable as the minimum and
 * sonified as one (#1905). A blank string is drawn as a zero and read as one,
 * as `Number` reads it. An infinite value is no position on the value axis,
 * and the bound JSON writes it as `null` in any case. `null` is how
 * `LinePoint.y` spells a gap, and the bar family reads `null` and `NaN` alike
 * as one (`toBarValue`).
 *
 * @param row - One row, as {@link readRows} collects it
 * @returns The value as a finite number, or `null` for a gap
 */
function readMagnitude(row: Record<string, unknown>): number | null {
  const raw = row.value ?? row.y;
  if (raw === undefined || raw === null || typeof raw === 'boolean')
    return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/**
 * The indices of the rows AnyChart draws a mark for, in data order: every
 * row but a gap (see {@link readMagnitude}).
 *
 * The stampers pair marks with rows by position, so they pair them with these
 * rows. Paired with every row, a column chart whose `b` was `null` had `c`'s
 * column stamped as `b`'s, `d`'s as `c`'s and an axis tick as `d`'s, and the
 * radar stamper found one mark fewer than rows and stamped nothing (#1911).
 *
 * @param rows - A series' rows, as {@link readRows} collects them
 * @returns The index of each row that draws a mark
 */
function drawnRowIndices(rows: Array<Record<string, unknown>>): number[] {
  return rows.flatMap((row, index) => (readMagnitude(row) === null ? [] : [index]));
}

/**
 * The drawn rows whose marks are left unstamped on a layer `BarTrace` reads
 * (a bar, dot or lollipop layer): the rows of 0, in a series with a gap.
 *
 * Handed fewer marks than rows, `BarTrace` gives each mark to the next row
 * that is neither a gap nor 0, since some renderers draw no bar for 0.
 * AnyChart does draw one, 1 px high (measured on 8.0.0, 8.13.0 and 9.0.0),
 * and a marker for 0 like any other. Stamped, that mark was outlined for the
 * next row, and every later mark for the row after its own. With no gap the
 * counts agree, `BarTrace` pairs the marks one to one, and nothing is left out.
 *
 * @param rows - A series' rows
 * @param drawn - The rows among them that draw a mark (see
 *   {@link drawnRowIndices})
 * @returns The rows whose marks are passed over
 */
function zeroRowsBesideGaps(
  rows: Array<Record<string, unknown>>,
  drawn: number[],
): Set<number> {
  if (drawn.length === rows.length)
    return new Set();
  return new Set(drawn.filter(index => readMagnitude(rows[index]) === 0));
}

function asString(v: unknown, fallback = ''): string {
  return v != null ? String(v) : fallback;
}

// ---------------------------------------------------------------------------
// Heatmap attribute stamping
// ---------------------------------------------------------------------------

/**
 * Locate the SVG `<g>` layer containing heatmap cells using AnyChart's
 * stable auto-id conventions.
 *
 * AnyChart's GraphicsJS renderer assigns deterministic IDs to every
 * element: shape elements get `id="ac_rect_<chartId>_<n>"` (regardless of
 * whether they render as `<rect>` or `<path>`), and each visual layer is
 * wrapped in `<g id="ac_layer_<chartId>_<n>">`. Heatmap cells all share a
 * single cell layer, while plot backgrounds, axes, legends, and the
 * AnyChart watermark live in separate layers.
 *
 * We scan every `ac_layer_*` group and pick the one with the most direct
 * descendants matching `ac_rect_*`. This sidesteps bbox-based heuristics
 * (which broke when cell sizes varied sub-pixel) and eliminates leakage
 * from non-cell elements like the plot-area background.
 *
 * Returns the parent SVG itself if no AnyChart layer structure is found,
 * so the caller falls back to whole-SVG querying.
 */
function findHeatmapCellLayer(svg: SVGElement): Element {
  const layers = svg.querySelectorAll<SVGGElement>('g[id^="ac_layer_"]');
  let bestLayer: Element | null = null;
  let bestCount = 0;
  for (const layer of Array.from(layers)) {
    // AnyChart applies `clip-path` to series-data layers; chart-level
    // furniture (axes, grid, background) is unclipped. Restricting to
    // clipped layers is harmless for heatmaps (the `ac_rect_*` prefix is
    // already specific) and keeps the layer-selection rule consistent with
    // candlestick / future trace types.
    if (!layer.hasAttribute('clip-path'))
      continue;
    const cells = queryMarks(layer, 'path[id^="ac_rect_"], rect[id^="ac_rect_"]');
    if (cells.length > bestCount) {
      bestCount = cells.length;
      bestLayer = layer;
    }
  }
  return bestLayer ?? svg;
}

/**
 * Stamp `data-maidr-anychart-heatmap-cell="<row>-<col>"` on every heatmap
 * cell's SVG element.
 *
 * Cells are identified via AnyChart's stable auto-id conventions:
 * `ac_layer_*` groups scoped to the layer with the most `ac_rect_*` shapes
 * (see {@link findHeatmapCellLayer}). AnyChart draws one shape per data row,
 * in the order the rows were written, so the nth shape carries the nth row's
 * own `(x, y)` pair — which is what names it, rather than its position among
 * its siblings. Counting off `row = i / cols` instead was right only for a
 * grid that is both dense and written row-major: a heat map written
 * `for x: for y:` had every cell's coordinates transposed, and a sparse one
 * had every cell after the hole shifted a slot early.
 *
 * Only runs for charts whose `getType()` returns a string containing
 * `'heat'`; on other chart types this is a no-op.
 */
function stampHeatmapAttributes(
  chart: AnyChartInstance,
  svg: SVGElement,
  stampPrefix = '',
): void {
  let chartType: string | undefined;
  try {
    chartType = chart.getType?.();
  } catch {
    chartType = undefined;
  }
  // AnyChart's heatmap `getType()` returns `"heat-map"` in production builds
  // (with a hyphen), while older / minified builds have been observed
  // returning `"heatmap"` or `"heat"`. Use a substring match so the adapter
  // tolerates all current and future variants without an explicit allowlist.
  // No other AnyChart chart type name contains "heat", so false positives
  // are not a concern.
  if (!chartType || !chartType.includes('heat')) {
    return;
  }

  const dataView = resolveChartDataView(chart);
  if (!dataView)
    return;
  let iterator: AnyChartIterator | null = null;
  try {
    iterator = dataView.getIterator();
  } catch {
    iterator = null;
  }
  if (!iterator)
    return;

  // Each row's own (x, y) pair, in the order the rows were written — which is
  // the order AnyChart draws them in. The coordinates belong to the row, not
  // to the shape's position among its siblings.
  const cells = readHeatmapCells(iterator);
  if (cells.length === 0)
    return;

  // Locate the heatmap cell layer via AnyChart's stable id conventions,
  // then collect shape elements directly from that layer. This is the
  // AnyChart-native equivalent of asking "give me only the cells",
  // sidestepping bbox heuristics (which broke when cell sizes varied
  // sub-pixel) and eliminating cross-layer leakage from plot backgrounds,
  // axes, legend swatches, and the AnyChart watermark.
  const cellLayer = findHeatmapCellLayer(svg);
  const shapes = queryMarks(cellLayer, 'path[id^="ac_rect_"], rect[id^="ac_rect_"]');

  const cellCandidates: SVGElement[] = [];
  for (const el of Array.from(shapes)) {
    // Idempotency — skip cells stamped on a prior bind.
    if (el.hasAttribute(HEATMAP_ATTR))
      continue;
    // Exclude AnyChart's hover/selection indicator overlay. When a cell is
    // hovered, AnyChart renders an extra <path> with `fill="#333"` and
    // `fill-opacity="0.85"` on top of the data cell. Data cells never set
    // `fill-opacity`, so a value below 1 unambiguously identifies the
    // overlay.
    const fillOpacityAttr = el.getAttribute('fill-opacity');
    if (fillOpacityAttr !== null && Number.parseFloat(fillOpacityAttr) < 1)
      continue;
    // Defensive: skip explicitly transparent fills.
    const fillAttr = el.getAttribute('fill');
    if (fillAttr === 'none' || fillAttr === 'transparent')
      continue;
    cellCandidates.push(el);
  }

  // Layer + id-prefix scoping should yield exactly one candidate per drawn
  // row. Any mismatch indicates either an unexpected AnyChart DOM layout
  // (perhaps a future version that changes the auto-id convention) or a chart
  // that hasn't fully rendered yet. We continue best-effort by stamping as
  // many cells as we have candidates for.
  const stampCount = Math.min(cellCandidates.length, cells.length);
  for (let i = 0; i < stampCount; i++) {
    const el = cellCandidates[i];
    if (!el.hasAttribute(HEATMAP_ATTR))
      el.setAttribute(HEATMAP_ATTR, `${stampPrefix}${cells[i].row}-${cells[i].col}`);
  }
}

/**
 * One entry per row the chart carries: the pair it names, and the grid
 * coordinates that pair resolves to.
 *
 * `row` indexes the y labels in the order they first appear and `col` the x
 * labels, which is exactly how {@link buildHeatmapLayerFromChart} fills its
 * `points` rectangle — so a cell's stamp and its place in the payload are the
 * same two numbers, whatever order the rows were written in and whether or not
 * they fill the grid.
 *
 * @param iterator - The chart's data iterator
 * @returns One `{ row, col }` per data row, in the order they are drawn
 */
function readHeatmapCells(
  iterator: AnyChartIterator,
): Array<{ row: number; col: number }> {
  const xLabels: string[] = [];
  const yLabels: string[] = [];
  const xIndex = new Map<string, number>();
  const yIndex = new Map<string, number>();
  const cells: Array<{ row: number; col: number }> = [];

  iterator.reset();
  while (iterator.advance()) {
    const x = asString(iterator.get('x'));
    const y = asString(iterator.get('y') ?? iterator.get('name'));
    if (!xIndex.has(x)) {
      xIndex.set(x, xLabels.length);
      xLabels.push(x);
    }
    if (!yIndex.has(y)) {
      yIndex.set(y, yLabels.length);
      yLabels.push(y);
    }
    cells.push({ row: yIndex.get(y) ?? 0, col: xIndex.get(x) ?? 0 });
  }

  return cells;
}

// ---------------------------------------------------------------------------
// Candlestick attribute stamping
// ---------------------------------------------------------------------------

/**
 * Locate the SVG `<g>` layer containing candlestick paths using AnyChart's
 * stable auto-id conventions.
 *
 * AnyChart renders each candlestick (wick + body combined) as a single
 * `<path id="ac_path_<chartId>_<n>">` inside a layer wrapped in
 * `<g id="ac_layer_<chartId>_<n>">`. Other chart types (line, area) also
 * use `ac_path_*`, but they live in different layers, so picking the
 * layer with the most `ac_path_*` descendants reliably isolates the
 * candlestick layer for single-series candlestick charts and the
 * candlestick portion of mixed charts.
 *
 * Returns the parent SVG itself when the SVG has no AnyChart layer structure
 * at all, so the caller falls back to whole-SVG querying. When layers *are*
 * present but none of them is clipped, this returns `null` instead: the candles
 * are then not where this function knows how to look, and widening the search
 * to the whole SVG would stamp whatever `ac_path_*` elements it met first — a
 * legend marker, a decorative frame — as the leading candles. Reporting nothing
 * found costs the highlight; guessing would label decoration as data.
 */
function findCandlestickPathLayer(svg: SVGElement): Element | null {
  const layers = svg.querySelectorAll<SVGGElement>('g[id^="ac_layer_"]');
  let bestLayer: Element | null = null;
  let bestCount = 0;
  for (const layer of Array.from(layers)) {
    // AnyChart applies `clip-path` to series-data layers so rendering is
    // bounded to the plot area. Chart-level layers (axes, grid, background)
    // are unclipped because they draw outside the plot area too (axis
    // labels, ticks, title space). Using clip-path presence avoids picking
    // the axes/background layer, whose `ac_path_*` children (background
    // rect + tick + gridline paths) can outnumber the actual candles.
    if (!layer.hasAttribute('clip-path'))
      continue;
    const paths = queryMarks(layer, 'path[id^="ac_path_"]');
    if (paths.length > bestCount) {
      bestCount = paths.length;
      bestLayer = layer;
    }
  }
  if (bestLayer)
    return bestLayer;
  return layers.length > 0 ? null : svg;
}

/**
 * Stamp `data-maidr-anychart-candlestick-cell="<seriesIndex>-<pointIndex>"`
 * on every AnyChart candlestick `<path>` element.
 *
 * Only runs if at least one series has `seriesType() === 'candlestick'`.
 * Candle paths are identified via AnyChart's stable `id^="ac_path_"`
 * convention within the layer returned by
 * {@link findCandlestickPathLayer}. DOM order within the layer matches
 * the data iterator order (chronological left-to-right), so we stamp
 * sequentially.
 *
 * For multi-series candlestick charts, paths are partitioned by series
 * offset (series 0 takes the first N₀ paths, series 1 the next N₁, etc.).
 * If a multi-series chart highlights incorrectly, the consumer can
 * override per-series selectors via the `selectors` option.
 *
 * On non-candlestick charts this is a no-op.
 */
function stampCandlestickAttributes(
  chart: AnyChartInstance,
  svg: SVGElement,
  stampPrefix = '',
): void {
  const seriesCount = chart.getSeriesCount?.() ?? 0;
  if (seriesCount === 0)
    return;

  const candlestickSeriesIndices: number[] = [];
  for (let s = 0; s < seriesCount; s++) {
    const series = chart.getSeriesAt(s);
    if (!series)
      continue;
    try {
      if (series.seriesType() === 'candlestick' && isDrawnSeries(series))
        candlestickSeriesIndices.push(s);
    } catch {
      // ignore series that don't expose seriesType()
    }
  }
  if (candlestickSeriesIndices.length === 0)
    return;

  const candleLayer = findCandlestickPathLayer(svg);
  if (!candleLayer) {
    console.warn(
      '[maidr/anychart] Found no candlestick paths to highlight: this chart\'s '
      + 'SVG has AnyChart layers but none of them is clipped to the plot area. '
      + 'Highlighting is disabled for this chart; pass an explicit '
      + '`selectors` entry to override.',
    );
    return;
  }
  const paths = queryMarks(candleLayer, 'path[id^="ac_path_"]');

  const pathCandidates: SVGElement[] = [];
  for (const path of Array.from(paths)) {
    // Idempotency — skip paths stamped on a prior bind.
    if (path.hasAttribute(CANDLESTICK_ATTR))
      continue;
    // Defensive — skip paths with no visible stroke or fill.
    const fill = path.getAttribute('fill');
    const stroke = path.getAttribute('stroke');
    const fillBlank = fill === null || fill === 'none' || fill === 'transparent';
    const strokeBlank = stroke === null || stroke === 'none' || stroke === 'transparent';
    if (fillBlank && strokeBlank)
      continue;
    // Skip hover/selection overlays (AnyChart renders semi-transparent
    // indicator paths inside the series layer; same pattern as heatmap).
    const fillOpacityAttr = path.getAttribute('fill-opacity');
    if (fillOpacityAttr !== null && Number.parseFloat(fillOpacityAttr) < 1)
      continue;
    // Skip degenerate sentinel paths (e.g., clip-path boundary "M 0,0").
    // Real candle paths always combine wick + body, so the `d` attribute
    // contains multiple drawing commands. Single-command paths are not
    // candles.
    const d = path.getAttribute('d');
    if (!d)
      continue;
    const commandCount = (d.match(/[MLHVCSQTAZ]/gi) ?? []).length;
    if (commandCount <= 1)
      continue;
    pathCandidates.push(path);
  }

  // Partition the path candidates by series offset. Assumes AnyChart
  // renders candlestick series in series-index order within the layer
  // (verified for single-series charts; multi-series may require
  // disambiguation if reported).
  let cursor = 0;
  for (const s of candlestickSeriesIndices) {
    const series = chart.getSeriesAt(s);
    if (!series)
      continue;
    const rows = extractRawRows(series);
    for (let i = 0; i < rows.length && cursor < pathCandidates.length; i++, cursor++) {
      pathCandidates[cursor].setAttribute(CANDLESTICK_ATTR, `${stampPrefix}${s}-${i}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Pie attribute stamping
// ---------------------------------------------------------------------------

/**
 * Whether a chart is a pie.
 *
 * `getType()` reports `'pie'` for both a pie and a doughnut (AnyChart draws
 * the latter by giving an ordinary pie an inner radius), and no other chart
 * type name contains the substring — so the same tolerant match the heatmap
 * path uses is safe here too.
 */
function isPieChart(chart: AnyChartInstance): boolean {
  try {
    return chart.getType?.().includes('pie') ?? false;
  } catch {
    return false;
  }
}

/**
 * Whether a pie is drawn in 3D.
 *
 * `anychart.pie3d()` reports `'pie-3d'`, and so does a pie given
 * `mode3d(true)`: AnyChart 8.0.0 to 9.0.0 answer `getType()` from that
 * option. See {@link pie3dTopFaces} for what such a pie draws.
 */
function isPie3dChart(chart: AnyChartInstance): boolean {
  try {
    return chart.getType?.().includes('3d') ?? false;
  } catch {
    return false;
  }
}

/**
 * Whether a chart is a heat map.
 *
 * The same substring match {@link stampHeatmapAttributes} and the heat map
 * route in {@link buildSubplot} use: production builds report `'heat-map'`,
 * and older builds have been seen reporting `'heatmap'` or `'heat'`.
 */
function isHeatmapChart(chart: AnyChartInstance): boolean {
  try {
    return chart.getType?.().includes('heat') ?? false;
  } catch {
    return false;
  }
}

/**
 * Whether a chart is a funnel or a pyramid.
 *
 * AnyChart draws both from one class — `anychart.funnel()` and
 * `anychart.pyramid()` differ only in which way the stages taper — and
 * `getType()` reports the constructor's own name back. Both are read as a
 * funnel: the stages are ordered and each one is a share of the one before it,
 * whichever end the wide one is at.
 */
function isFunnelChart(chart: AnyChartInstance): boolean {
  try {
    const type = chart.getType?.() ?? '';
    return type.includes('funnel') || type.includes('pyramid');
  } catch {
    return false;
  }
}

/**
 * Whether a chart is a tag cloud.
 *
 * `anychart.tagCloud()` reports `'tag-cloud'`, and no other AnyChart chart
 * type name contains the substring, so the same tolerant match the heatmap and
 * pie paths use is safe here too.
 */
function isWordCloudChart(chart: AnyChartInstance): boolean {
  try {
    return chart.getType?.().includes('tag-cloud') ?? false;
  } catch {
    return false;
  }
}

/**
 * Whether a chart is a sankey diagram.
 *
 * `anychart.sankey()` reports `'sankey'`, and no other AnyChart chart type name
 * contains the substring, so the same tolerant match the heatmap, pie and tag
 * cloud paths use is safe here too.
 */
function isSankeyChart(chart: AnyChartInstance): boolean {
  try {
    return chart.getType?.().includes('sankey') ?? false;
  } catch {
    return false;
  }
}

/**
 * Whether a chart is a graph (`anychart.graph()`), which reports `'graph'`.
 *
 * @param chart - The chart to ask
 * @returns True for a graph chart
 */
function isGraphChart(chart: AnyChartInstance): boolean {
  try {
    return chart.getType?.() === 'graph';
  } catch {
    return false;
  }
}

/**
 * Whether a graph chart's edges draw arrows.
 *
 * Measured on AnyChart 8.14.1: with `chart.edges().arrows({ enabled: true })`
 * every edge draws one arrowhead, and its tip points at the edge's `to` node
 * wherever along the edge `position` puts it -- at `'0%'`, `'50%'` and
 * `'100%'` alike -- so an arrowed edge runs from `from` to `to` without
 * exception.
 *
 * @param chart - The graph chart
 * @returns True when its edges are arrowed
 */
function graphEdgesArrowed(chart: AnyChartInstance): boolean {
  try {
    return chart.edges?.()?.arrows?.()?.enabled?.() === true;
  } catch {
    return false;
  }
}

/**
 * The rows of one of a graph chart's data sets, reading the given fields.
 *
 * @param set - The node or edge data set
 * @param fields - The fields to read off each row
 * @returns The rows, or none when the set cannot be iterated
 */
function readGraphRows(
  set: AnyChartGraphData['nodes'],
  fields: readonly string[],
): Array<Record<string, unknown>> {
  try {
    const iterator = set?.mapAs?.().getIterator() ?? set?.getIterator?.();
    if (!iterator)
      return [];
    const rows: Array<Record<string, unknown>> = [];
    iterator.reset();
    while (iterator.advance()) {
      rows.push(Object.fromEntries(fields.map(field => [field, iterator.get(field)])));
    }
    return rows;
  } catch {
    return [];
  }
}

/**
 * Reads an arrowed graph chart as a directed graph: every node in data
 * order, keyed by its `id`, its `inputs` the `from` ends of the edges arriving
 * at it.
 *
 * Without arrows the same chart is an undirected network, a reading this
 * does not make. No selectors are emitted: AnyChart draws nodes, edges and
 * arrowheads as unlabelled paths, and pairing them with the declared nodes
 * has not been measured.
 *
 * @param chart - The graph chart
 * @returns The layer, or null when the chart carries no nodes
 */
function buildDirectedGraphLayerFromChart(chart: AnyChartInstance): MaidrLayer | null {
  let data: AnyChartGraphData | undefined;
  try {
    data = chart.data?.() as AnyChartGraphData | undefined;
  } catch {
    return null;
  }
  const isId = (value: unknown): value is string | number =>
    (typeof value === 'string' && value !== '') || (typeof value === 'number' && Number.isFinite(value));
  const nodes = readGraphRows(data?.nodes, ['id', 'name']).filter(row => isId(row.id));
  const edges = readGraphRows(data?.edges, ['from', 'to']).filter(row => isId(row.from) && isId(row.to));
  if (nodes.length === 0)
    return null;

  const points: DirectedGraphPoint[] = nodes.map((node) => {
    const id = node.id as string | number;
    const inputs = edges.filter(edge => edge.to === id).map(edge => edge.from as string | number);
    return {
      id,
      ...(isId(node.name) && node.name !== id ? { label: node.name } : {}),
      ...(inputs.length > 0 ? { inputs } : {}),
    };
  });
  return {
    id: '0',
    type: TraceType.DIRECTED_GRAPH,
    title: extractTitle(chart),
    // A graph is bound to no axis; the one dimension it has is its nodes, as
    // the Chart.js reading of the same chart names it.
    axes: { x: { label: 'Node' } },
    data: points,
  };
}

/**
 * Whether a chart is a sunburst.
 *
 * `anychart.sunburst()` reports `'sunburst'`, and no other AnyChart chart type
 * name contains the substring, so the same tolerant match the heatmap, pie,
 * tag cloud and sankey paths use is safe here too.
 *
 * `anychart.treeMap()` and `anychart.circlePacking()` are deliberately NOT
 * matched. All three draw the same hierarchy from the same tree, and what
 * separates them is what they draw it with. A sunburst gives one arc per node
 * in the tree's own depth-first order, so every node can be pointed at. A
 * circle packing gives one circle per node but orders them by magnitude, and
 * labels only its root, so nothing on the chart says which circle is which
 * node. A treemap draws an aggregate: `maxDepth` defaults to 1, so an interior
 * node stands in for its whole subtree and the nodes beneath it have no
 * element at all. Reading either of those would put the highlight on a node
 * the reader was not being told about (#1170).
 */
function isSunburstChart(chart: AnyChartInstance): boolean {
  try {
    return chart.getType?.().includes('sunburst') ?? false;
  } catch {
    return false;
  }
}

/**
 * Whether a chart is a circle packing.
 *
 * Not by name: `anychart.circlePacking()` is the one chart here that reports
 * no `getType()` at all, and `toJson()` throws on it too, so the name every
 * other detection asks for does not exist (#1170). What it does have is
 * `labelsMode()` -- its own label placement, and the only public method the
 * other two hierarchy charts lack.
 *
 * Corroborated structurally, as the gantt's name is: a packing has no series
 * API and its `data()` hands back a tree. Requiring the type name to be
 * absent as well keeps an undrawn treemap out, since {@link readChartType}
 * answers `''` on a chart that has not been drawn.
 */
function isCirclePackingChart(chart: AnyChartInstance): boolean {
  if (typeof chart.labelsMode !== 'function')
    return false;
  if (readChartType(chart) !== '')
    return false;
  return readChartTree(chart) !== null;
}

/**
 * Whether a chart draws a map.
 *
 * Asked only by the paths that need a CHART-level answer — which stampers to
 * run, and whether the line stamper should keep away. The reading itself is
 * decided by the SERIES, whose `'choropleth'` type names itself: a chart whose
 * `getType()` is unavailable (an undrawn chart, a build without it) still has
 * its series, and a map recognised only by its chart type would be dropped
 * exactly when {@link readChartType} answers `''`.
 *
 * `'heat-map'` contains `'map'`, so the chart-type half is an exact match
 * rather than the tolerant one the pie and heatmap paths use.
 */
function isMapChart(chart: AnyChartInstance): boolean {
  if (readChartType(chart) === 'map')
    return true;
  return collectSeriesOfType(chart, CHOROPLETH_SERIES_TYPES).length > 0;
}

/**
 * Whether a chart is a gantt.
 *
 * `anychart.ganttProject()` and `anychart.ganttResource()` are two distinct
 * constructors reporting their own names back, and neither shares anything
 * with the rest of the adapter: a gantt has no series API at all, and its
 * `data()` hands back a task tree rather than a data view. The type name is
 * therefore corroborated structurally by {@link readChartTree} before anything
 * is read — a chart naming itself a gantt with no tree behind it is bound as
 * nothing rather than as an empty schedule.
 *
 * `anychart.timeline()` is deliberately NOT matched. It is a third
 * constructor with a series API and its own `range` / `moment` series, whose
 * moments are instants rather than intervals; reading one here would announce
 * a schedule whose every zero-length row the chart drew as a point.
 */
function isGanttChart(chart: AnyChartInstance): boolean {
  return GANTT_CHART_TYPES.has(readChartType(chart));
}

/**
 * Whether a chart is a marimekko.
 *
 * `anychart.mekko()`, `anychart.mosaic()` and `anychart.barmekko()` report
 * their own constructor's name back, and all three draw the same thing: a
 * stacked column per category whose WIDTH is that category's share of the whole
 * table. Only the paddings and the default scale differ.
 */
function isMosaicChart(chart: AnyChartInstance): boolean {
  const type = readChartType(chart);
  return type.includes('mekko') || type.includes('mosaic');
}

/**
 * Whether a chart arranges its categories around a circle.
 *
 * This is the one question the series API cannot answer. A radar's and a
 * polar's series report `seriesType()` as plain `'line'`, `'area'`, `'marker'`
 * or `'column'` — exactly what a Cartesian chart's do — so {@link mapSeriesType}
 * reads a radar as a line chart and says so out loud. Only `getType()` knows
 * the spokes are there.
 */
function isRadialChart(chart: AnyChartInstance): boolean {
  const type = readChartType(chart);
  return type === 'radar' || type === 'polar';
}

/**
 * How one series of a radial chart is read.
 *
 * A radar joins its values into a closed outline and a polar area draws each
 * as a wedge, which is the whole difference between the two trace types —
 * `RadarTrace` serves both and reads the identical points. The mark is what
 * decides: a polar chart's `column` (and `area`) series are drawn as wedges
 * out from the centre, while its lines and markers trace the same outline a
 * radar does. A radar chart has no wedges at all.
 *
 * @param chart - The chart the series belongs to
 * @param seriesType - The series' own AnyChart type
 * @returns The trace type to read it as, or `null` when the series is one this
 * adapter cannot read (a polar `rangeColumn`, say, whose rows carry no `value`)
 */
function resolveRadialType(
  chart: AnyChartInstance,
  seriesType: string,
): TraceType.RADAR | TraceType.POLAR_AREA | null {
  if (!RADIAL_SERIES_TYPES.has(seriesType))
    return null;
  if (readChartType(chart) === 'polar' && WEDGE_SERIES_TYPES.has(seriesType))
    return TraceType.POLAR_AREA;
  return TraceType.RADAR;
}

/**
 * The type a radial series' x scale reports, asking the series first and the
 * chart second, or `undefined` when neither can be asked.
 *
 * @param chart - The radial chart
 * @param series - One of its series
 * @returns The scale's type, such as `'ordinal'` or `'linear'`
 */
function readRadialXScaleType(
  chart: AnyChartInstance,
  series: AnyChartSeries,
): string | undefined {
  for (const owner of [series, chart] as Array<{ xScale?: () => AnyChartScale | null }>) {
    try {
      const type = owner.xScale?.()?.getType?.();
      if (typeof type === 'string')
        return type;
    } catch {
      // Ask the next owner.
    }
  }
  return undefined;
}

/**
 * A radial series' rows, split into those AnyChart places on the circle and
 * those it draws nothing for.
 *
 * On an ordinal x scale every row has a spoke. On any other scale -- a polar
 * chart's default is linear -- AnyChart places a row by its `x` as a number.
 * Measured on AnyChart 8.13.0, with `anychart.polar()` left at its linear
 * scale: string x values (`'a'`, `'b'`, ...) draw no wedge, marker or line for
 * any series type, numeric strings (`'90'`) are drawn, and on a date-time scale
 * an x that is not a date is not drawn either. A row with no `x` is placed by
 * its index. Date strings on a date-time scale have already been read as
 * instants by {@link extractRawRows}, so they arrive here as numbers.
 *
 * A scale that cannot be asked counts as ordinal, so a chart that cannot be
 * asked keeps the reading it has today.
 *
 * @param chart - The radial chart
 * @param series - One of its series
 * @returns The placed rows, the number not placed, the scale's type, and the
 * first x not placed
 */
function readPlacedRadialRows(
  chart: AnyChartInstance,
  series: AnyChartSeries,
): {
  placed: Array<Record<string, unknown>>;
  unplaced: number;
  scaleType: string | undefined;
  example: unknown;
} {
  const rows = extractRawRows(series);
  const scaleType = readRadialXScaleType(chart, series);
  if (scaleType === undefined || scaleType === 'ordinal')
    return { placed: rows, unplaced: 0, scaleType, example: undefined };
  const placed = rows.filter(isPlacedOnMeasuredScale);
  const example = rows.find(row => !isPlacedOnMeasuredScale(row))?.x;
  return { placed, unplaced: rows.length - placed.length, scaleType, example };
}

/**
 * Whether a row's `x` is one a measured (non-ordinal) scale can place.
 *
 * @param row - One row of a radial series
 * @returns False for an `x` that does not read as a number
 */
function isPlacedOnMeasuredScale(row: Record<string, unknown>): boolean {
  const x = row.x;
  // A `null` x never gets here as one: `readRows` drops it, and the row is
  // placed by its index. Otherwise `Number`, as AnyChart reads it: measured on
  // 8.13.0, a row whose x is `null`, `true`, `false`, `''` or `' '` is drawn,
  // and one whose x is `'a'` is not.
  if (x === undefined)
    return true;
  return Number.isFinite(Number(x));
}

/**
 * The radial series {@link warnUnplacedRadialRows} has already warned about.
 * A bound chart is read again each time AnyChart redraws it, and the cause has
 * not changed.
 */
const warnedUnplacedSeries = new WeakSet<AnyChartSeries>();

/**
 * Say that AnyChart drew no mark for some or all of a radial series' rows
 * because their x values are not numbers on a measured x scale. Said once per
 * series.
 *
 * @param chart - The radial chart
 * @param series - The series
 * @param seriesIndex - The series' index in the chart
 * @param rows - What {@link readPlacedRadialRows} found
 * @param rows.placed - The rows AnyChart places
 * @param rows.unplaced - How many rows it draws nothing for
 * @param rows.scaleType - The x scale's type
 * @param rows.example - The first x it draws nothing for
 */
function warnUnplacedRadialRows(
  chart: AnyChartInstance,
  series: AnyChartSeries,
  seriesIndex: number,
  rows: { placed: unknown[]; unplaced: number; scaleType: string | undefined; example: unknown },
): void {
  if (warnedUnplacedSeries.has(series))
    return;
  warnedUnplacedSeries.add(series);
  const chartType = readChartType(chart) || 'radial';
  const what = rows.placed.length === 0
    ? `none of its ${rows.unplaced} points. Skipping the series`
    : `nothing for ${rows.unplaced} of its ${rows.unplaced + rows.placed.length} `
      + 'points. Skipping those points';
  console.warn(
    `[maidr/anychart] Series ${seriesIndex} of this ${chartType} chart has x `
    + `values that are not numbers (such as ${JSON.stringify(rows.example)}) on a `
    + `${rows.scaleType} x scale, so AnyChart draws ${what}. Set an ordinal x `
    + 'scale (`chart.xScale(\'ordinal\')`) to draw them.',
  );
}

/**
 * Read a single-dataset chart's rows from its chart-level data view.
 *
 * A pie, a funnel and a tag cloud are all single-dataset charts: like the
 * heatmap they expose no `getSeriesCount()` / `getSeriesAt()`, and their rows
 * live on `chart.data()`. Which field carries the label differs — a pie and a
 * tag cloud map `x`, a funnel maps `name` — and {@link readRows} collects
 * both, so one reader serves all three.
 */
function readChartRows(chart: AnyChartInstance): Array<Record<string, unknown>> {
  const dataView = resolveChartDataView(chart);
  if (!dataView)
    return [];
  try {
    return readRows(dataView.getIterator());
  } catch {
    return [];
  }
}

/**
 * Whether a data row is one AnyChart actually draws a mark for.
 *
 * A row with no numeric value has no angle, no height and no font size, so no
 * wedge, segment or word is rendered for it. Every single-dataset builder
 * drops such a row and its stamper counts rows through the same predicate —
 * counting the raw rows there instead would make the expected mark count
 * disagree with the emitted point count the moment a chart carries a null,
 * turning a correct chart into a warning and an unexpectedly drawn empty mark
 * into a silent off-by-one.
 */
function isDrawnDatum(row: Record<string, unknown>): boolean {
  return Number.isFinite(Number(row.value ?? row.y));
}

/**
 * Whether a path's `d` attribute contains an elliptical-arc command.
 *
 * A wedge is the only thing an AnyChart pie draws with an arc: the label
 * connector lines, the legend swatches and the chart frame are all straight
 * `M`/`L` paths. (A single 100 % slice is drawn as a full circle, which
 * `acgraph` also emits as two arcs, so it is matched as well.) Numbers in a
 * path can carry an `e` exponent but never an `a`, so a bare letter test is
 * unambiguous.
 */
function hasArcCommand(path: SVGElement): boolean {
  const d = path.getAttribute('d');
  return d !== null && /a/i.test(d);
}

/**
 * Locate the SVG `<g>` layer holding the arc-drawn marks — a pie's wedges, or
 * the circular markers and sectors of a radar / polar chart.
 *
 * Same idea as {@link findCandlestickPathLayer} — pick the `ac_layer_*` group
 * with the most matching shapes — but without its `clip-path` requirement:
 * AnyChart clips series data to the plot area of a Cartesian chart, and a pie
 * has no plot area to clip to, so requiring the attribute would reject the
 * wedge layer outright. Combining the layer scoping with the arc test below
 * keeps circular legend markers (which live in their own, smaller layer) out.
 *
 * Returns the parent SVG itself when the SVG has no AnyChart layer structure
 * at all, so the caller falls back to whole-SVG querying. When layers *are*
 * present but none of them holds an arc-drawn path, this returns `null`
 * instead: the wedges are then not where this function knows how to look, and
 * widening the search to the whole SVG would stamp whatever arc-shaped path it
 * met first — a legend marker, a rounded frame — onto slice index 0. Reporting
 * nothing found costs the highlight; guessing would point it at the wrong
 * shape.
 */
function findArcMarkLayer(svg: SVGElement): Element | null {
  const layers = svg.querySelectorAll<SVGGElement>('g[id^="ac_layer_"]');
  let bestLayer: Element | null = null;
  let bestCount = 0;
  for (const layer of Array.from(layers)) {
    const wedges = queryMarks(layer, 'path[id^="ac_path_"]').filter(hasArcCommand);
    if (wedges.length > bestCount) {
      bestCount = wedges.length;
      bestLayer = layer;
    }
  }
  if (bestLayer)
    return bestLayer;
  return layers.length > 0 ? null : svg;
}

/**
 * A path drawn with absolute `M`, `L`, `C` and `A` commands -- all `acgraph`
 * writes for a pie's faces -- taken apart for {@link pie3dTopFaces}.
 *
 * `ys` holds every point's y; `fixed` holds every other number in order:
 * each point's x and each arc's radii, rotation and flags. Two paths whose
 * `signature` and `fixed` agree and whose `ys` differ by one constant are the
 * same shape moved straight up or down. `arcs` lists each arc's radii and
 * sweep flag.
 */
interface PathShape {
  signature: string;
  fixed: number[];
  ys: number[];
  arcs: Array<{ rx: number; ry: number; sweep: number }>;
}

/** How far apart two coordinates of a pie face may be and still be equal. */
const FACE_TOLERANCE = 0.01;

/**
 * Take a path's `d` apart into a {@link PathShape}.
 *
 * @param path - A path element
 * @returns Its shape, or `null` when it holds any command but an absolute
 *   `M`, `L`, `C`, `A` or `Z`
 */
function readPathShape(path: SVGElement): PathShape | null {
  const tokens = path.getAttribute('d')?.match(/[a-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi);
  if (!tokens)
    return null;
  const commands: Array<{ letter: string; values: number[] }> = [];
  for (const token of tokens) {
    if (/^[a-z]$/i.test(token))
      commands.push({ letter: token, values: [] });
    else if (commands.length > 0)
      commands[commands.length - 1].values.push(Number(token));
    else
      return null;
  }
  const shape: PathShape = { signature: '', fixed: [], ys: [], arcs: [] };
  for (const { letter, values } of commands) {
    shape.signature += `${letter}${values.length},`;
    if (letter === 'Z' || letter === 'z')
      continue;
    // An arc carries seven numbers, its endpoint last; a move, a line or a
    // cubic curve carries x, y pairs.
    const stride = letter === 'A' ? 7 : 2;
    if (!'MLCA'.includes(letter) || values.length === 0 || values.length % stride !== 0)
      return null;
    for (let i = 0; i < values.length; i += stride) {
      shape.fixed.push(...values.slice(i, i + stride - 1));
      shape.ys.push(values[i + stride - 1]);
      if (letter === 'A')
        shape.arcs.push({ rx: values[i], ry: values[i + 1], sweep: values[i + 4] });
    }
  }
  return shape;
}

/**
 * Whether `lower` is `upper` moved straight down.
 */
function isLoweredCopy(lower: PathShape, upper: PathShape): boolean {
  if (lower.signature !== upper.signature)
    return false;
  if (lower.fixed.some((value, i) => Math.abs(value - upper.fixed[i]) > FACE_TOLERANCE))
    return false;
  const drop = lower.ys[0] - upper.ys[0];
  return drop > FACE_TOLERANCE
    && lower.ys.every((y, i) => Math.abs(y - upper.ys[i] - drop) <= FACE_TOLERANCE);
}

/**
 * Whether a 3D pie face is one of its curved sides.
 *
 * AnyChart draws a curved side as an arc along the top rim, a line down, the
 * same arc back along the bottom rim and a line up: two arcs with the same
 * radii and opposite sweep flags. A top or bottom face sweeps its outer arcs
 * one way and, on a doughnut, its inner arcs the other way, but those have
 * the smaller inner radii.
 */
function isPie3dSide(shape: PathShape): boolean {
  return shape.arcs.some(arc => shape.arcs.some(other =>
    arc.sweep !== other.sweep
    && Math.abs(arc.rx - other.rx) <= FACE_TOLERANCE
    && Math.abs(arc.ry - other.ry) <= FACE_TOLERANCE));
}

/**
 * The top face of each slice of a 3D pie, in data order.
 *
 * Measured on AnyChart 8.13.0 (8.14.1 and 9.0.0 drew the same):
 * `anychart.pie3d()` draws every slice as several filled faces in one layer
 * -- top, bottom, two flat sides, and the curved sides that face the reader
 * or sit behind -- so a two-slice pie offers eight filled arc paths where a
 * flat pie offers two. 8.0.0 draws no bottoms and no back sides, and offers
 * four. AnyChart paints the faces back to front: it sorts them by a depth
 * weight, the tops share the heaviest, and the sort keeps faces of equal
 * weight in the order they were added, which is slice by slice in data
 * order. So the tops come out in data order, with nothing between them but
 * curved sides that face the reader.
 *
 * Two tests pick the tops out of the filled arc paths:
 *
 * - a curved side is dropped by its arcs (see {@link isPie3dSide});
 * - a bottom face is its slice's top face moved straight down by the pie's
 *   thickness, so a face with such a twin above it is dropped.
 *
 * (A flat side is drawn with straight lines only, so it never gets here.)
 * What is left is one top face per slice drawn, in document order, which is
 * the order the layer's prefix selector resolves in.
 *
 * @param faces - The filled arc paths of the pie, in document order
 * @returns The top faces among them, in document order
 */
function pie3dTopFaces(faces: SVGElement[]): SVGElement[] {
  const flat = faces
    .map(face => ({ face, shape: readPathShape(face) }))
    .filter(({ shape }) => shape === null || !isPie3dSide(shape));
  return flat
    .filter(({ shape }) => shape === null || !flat.some(({ shape: other }) =>
      other !== null && isLoweredCopy(shape, other)))
    .map(({ face }) => face);
}

/**
 * Stamp `data-maidr-anychart-pie-slice="0-<sliceIndex>"` on every wedge of an
 * AnyChart pie (or doughnut) chart.
 *
 * A pie is a single-dataset chart — it has no series API — so the series part
 * of the stamp is always `0`, keeping the selector shape uniform across trace
 * families. DOM order within the wedge layer is the order AnyChart consumed
 * the data in, which is the order {@link buildPieLayer} emits its slices in,
 * so wedge k is slice k.
 *
 * That mapping only holds while the wedge candidates and the emitted slices
 * are the same set, so any disagreement between the two counts is reported:
 * it means one of the DOM assumptions above no longer describes what AnyChart
 * drew, and every stamp from that point on may name the wrong slice.
 *
 * On any other chart type this is a no-op.
 */
/**
 * Stamps the highlight attributes this chart's own kind needs.
 *
 * Every stamper used to be tried on every chart, each in its own `try`. That
 * is harmless for an XY chart — a bar stamper finds no line series and
 * returns — but a pie carries no series API at all: `getSeriesCount` is not a
 * function on one, so the bar and line stampers each threw and warned before
 * the pie stamper did the real work. Two console warnings on every correctly
 * rendered pie, which is noise in exactly the place someone debugging a
 * genuine stamping failure would look.
 *
 * Asking what the chart is costs one call and makes the warnings mean
 * something again: past this point, a warning is a stamper failing at a job
 * that was actually its own.
 *
 * @param chart - The AnyChart instance being bound
 * @param svg - The rendered SVG to stamp
 * @param stampPrefix - Panel token prefix, empty for a single chart
 */
/**
 * The stampers that belong to one chart, named for the warning they may emit.
 *
 * Every single-dataset chart type gets exactly one — it draws one family of
 * marks and has no series API for the XY stampers to ask about. Everything
 * else is a Cartesian chart, which may carry several series families at once
 * and therefore runs the whole XY set.
 *
 * @param chart - The AnyChart instance being bound
 * @returns The stampers to run, each with the name used when it fails
 */
function resolveStampers(
  chart: AnyChartInstance,
): [string, typeof stampPieAttributes][] {
  if (isPieChart(chart))
    return [['pie', stampPieAttributes]];
  // A heat map has no series API either, so the bar, line, scatter and box
  // stampers each threw on one and logged a warning before its cells were
  // stamped.
  if (isHeatmapChart(chart))
    return [['heatmap', stampHeatmapAttributes]];
  if (isFunnelChart(chart))
    return [['funnel', stampFunnelAttributes]];
  if (isWordCloudChart(chart))
    return [['word cloud', stampWordCloudAttributes]];
  if (isSankeyChart(chart))
    return [['sankey', stampSankeyAttributes]];
  if (isSunburstChart(chart))
    return [['sunburst', stampSunburstAttributes]];
  if (isCirclePackingChart(chart))
    return [['circle packing', stampPackAttributes]];
  // A map does have a series API, and its regions are a mark family no XY
  // stamper writes — so a map running the XY set would be stamped by nothing
  // at all. Running the region stamper ALONE is the second half of that: a
  // map carrying a `marker` or `bubble` overlay would otherwise have the
  // scatter stamper loose on it, and its geometric filter cannot tell an
  // overlaid point from the small islands and legend swatches a map is full
  // of. The overlay loses its highlight, which is what the pie and radar
  // branches above already choose over a placed guess.
  if (isMapChart(chart))
    return [['choropleth', stampChoroplethAttributes]];
  // A gantt has no series API at all, and its bars are the one mark family
  // here that no cartesian stamper draws.
  if (isGanttChart(chart))
    return [['gantt', stampGanttAttributes]];
  // A radial chart does have a series API, but none of the XY stampers may run
  // on one: its series report themselves as lines and markers, and the line
  // stamper pairs those with marks by their left-to-right order — which on a
  // circle is not data order. See {@link stampRadarAttributes}.
  if (isRadialChart(chart))
    return [['radar', stampRadarAttributes]];
  return [
    ['bar', stampBarAttributes],
    ['line', stampLineAttributes],
    ['scatter', stampScatterAttributes],
    ['box', stampBoxAttributes],
    ['candlestick', stampCandlestickAttributes],
    ['waterfall', stampWaterfallAttributes],
    ['marimekko', stampMosaicAttributes],
    ['dumbbell', stampDumbbellAttributes],
  ];
}

function stampChartAttributes(
  chart: AnyChartInstance,
  svg: SVGElement,
  stampPrefix = '',
): void {
  for (const [kind, stamp] of resolveStampers(chart)) {
    try {
      stamp(chart, svg, stampPrefix);
    } catch (err) {
      console.warn(`[maidr/anychart] Failed to stamp ${kind} attributes:`, err);
    }
  }
}

/** The charts that already stamp again on every draw. */
const restampedCharts = new WeakSet<AnyChartInstance>();

/**
 * Stamp a chart again, from scratch, whenever AnyChart draws it again.
 *
 * The adapter stamps a chart when it is bound, and AnyChart draws it again
 * when a legend item is clicked, its container resizes or its data changes.
 * Measured on AnyChart 8.13, a redraw keeps the shapes it drew before, stamps
 * and all, and moves them where the new drawing puts them; a series hidden
 * when the chart was bound is drawn with new shapes when it is shown. So each
 * draw takes the stamps off (see {@link clearStamps}) and runs every stamper
 * for the chart again, as binding did, and the stamps say what the drawing
 * now holds rather than what it held when the chart was bound. MAIDR reads
 * them when it next builds the chart: at once, through `afterRestamp`, or
 * when the reader next enters the chart.
 *
 * @param chart - The bound chart
 * @param svg - Its SVG
 * @param stampPrefix - The panel prefix, on a multi-panel figure
 * @param afterRestamp - What to do once the chart is stamped again
 */
function restampOnRedraw(
  chart: AnyChartInstance,
  svg: SVGElement,
  stampPrefix = '',
  afterRestamp?: () => void,
): void {
  if (typeof chart.listen !== 'function' || restampedCharts.has(chart))
    return;
  restampedCharts.add(chart);
  chart.listen('chartdraw', () => {
    // AnyChart also draws a chart while its SVG has no size: while MAIDR moves
    // it into its own figure, say. With no shape to measure, every stamper
    // warned for every series of every example. A later draw with a size
    // stamps the chart.
    if (!hasSize(svg))
      return;
    clearStamps(svg);
    stampChartAttributes(chart, svg, stampPrefix);
    afterRestamp?.();
  });
}

/** Every attribute a stamper writes on a mark. */
const MARK_STAMP_ATTRS = [
  BAR_ATTR,
  LINE_ATTR,
  BOX_ATTR,
  BOX_PART_ATTR,
  POINT_ATTR,
  HEATMAP_ATTR,
  CANDLESTICK_ATTR,
  PIE_ATTR,
  FUNNEL_ATTR,
  WORD_CLOUD_ATTR,
  SANKEY_ATTR,
  WATERFALL_ATTR,
  MOSAIC_ATTR,
  RADAR_ATTR,
  DUMBBELL_ATTR,
  CHOROPLETH_ATTR,
  GANTT_ATTR,
  SUNBURST_ATTR,
  PACK_ATTR,
] as const;

/** Every element carrying one of {@link MARK_STAMP_ATTRS}. */
const STAMPED_SELECTOR = MARK_STAMP_ATTRS.map(attribute => `[${attribute}]`).join(', ');

/**
 * Take a chart's stamps off, so that {@link stampChartAttributes} stamps it
 * as AnyChart now draws it.
 *
 * Each shape's stamps are removed, and each whisker the box stamper split in
 * two (see {@link splitTwoSegmentPath}) is joined again: its halves are taken
 * out and the path AnyChart drew is shown.
 *
 * MAIDR's own copies of the marks lose their stamps too, and are otherwise
 * left as they are, for MAIDR to remove. MAIDR holds each copy it made
 * itself, not by its stamp, and a copy still stamped when MAIDR takes in the
 * redrawn chart -- the outline of the mark the reader is on -- matches the
 * layer's selector as one mark more than the layer has points, so the layer
 * lost its highlight.
 *
 * @param svg - A chart's SVG
 */
function clearStamps(svg: SVGElement): void {
  for (const half of queryMarks(svg, `[${SPLIT_FROM_ATTR}]`)) {
    const id = half.getAttribute(SPLIT_FROM_ATTR);
    const whole = id
      ? Array.from(half.parentElement?.children ?? []).find(sibling => sibling.id === id)
      : undefined;
    if (whole?.getAttribute('visibility') === 'hidden')
      whole.removeAttribute('visibility');
    half.remove();
  }
  for (const element of Array.from(svg.querySelectorAll(STAMPED_SELECTOR))) {
    for (const attribute of MARK_STAMP_ATTRS)
      element.removeAttribute(attribute);
  }
}

/**
 * What hands MAIDR a chart's data again, as AnyChart now draws it, after
 * each redraw.
 *
 * Through `window.maidrLive.setData`, the core's in-place update, as the
 * ApexCharts adapter hands over each redraw: MAIDR rebuilds its layers from
 * the new data and the stamps the redraw left, and a chart bound with
 * `live: true` does that while the reader is in it. A series hidden with a
 * click on its legend item is then no longer read, and the outline follows
 * marks the redraw moved. Nothing is read or handed over until MAIDR is
 * mounted on the chart: the data it is mounted with is the chart's own.
 *
 * A redraw that reads as the data MAIDR already holds is handed over only
 * while the reader is in the chart, where it has moved the marks the outline
 * follows. MAIDR puts a reader who comes back to a chart where they left it,
 * unless its data was replaced while they were away, so handing over a
 * redraw that changed nothing -- one for a resize -- would cost them their
 * place.
 *
 * @param bound - The data the chart was bound with
 * @param read - Reads the chart's data, as it is now drawn
 * @returns What to call after each redraw, with the chart's SVG
 */
function followRedraws(bound: Maidr, read: () => Maidr | null): (svg: SVGElement) => void {
  let held = JSON.stringify(bound);
  return (svg) => {
    const figure = svg.ownerDocument.getElementById(`maidr-figure-${bound.id}`);
    if (!figure?.contains(svg))
      return;
    const live = (globalThis as { maidrLive?: { setData?: (data: Maidr) => boolean } }).maidrLive;
    if (typeof live?.setData !== 'function')
      return;
    const drawn = read();
    if (!drawn)
      return;
    const maidr: Maidr = { ...drawn, live: true };
    const json = JSON.stringify(maidr);
    if (json === held && !figure.contains(svg.ownerDocument.activeElement))
      return;
    held = json;
    live.setData(maidr);
  };
}

/**
 * Whether an SVG is laid out on the page, so the shapes in it can be measured.
 *
 * @param svg - A chart's SVG
 * @returns True when it is in the page and has a width and a height
 */
function hasSize(svg: SVGElement): boolean {
  const rect = svg.getBoundingClientRect();
  return svg.isConnected && rect.width > 0 && rect.height > 0;
}

function stampPieAttributes(
  chart: AnyChartInstance,
  svg: SVGElement,
  stampPrefix = '',
): void {
  if (!isPieChart(chart))
    return;

  // A slice with no value or of 0 draws no wedge, so the wedges are paired
  // with the slices that draw one, and each carries its own slice's index.
  const drawn = readChartRows(chart).flatMap((row, index) => (drawsPieWedge(row) ? [index] : []));
  const sliceCount = drawn.length;
  if (sliceCount === 0)
    return;

  const wedgeLayer = findArcMarkLayer(svg);
  if (!wedgeLayer) {
    console.warn(
      '[maidr/anychart] Found no pie wedges to highlight: this chart\'s SVG '
      + 'has AnyChart layers but none of them holds an arc-drawn path. '
      + 'Highlighting is disabled for this chart; pass an explicit '
      + '`selectors` entry to override.',
    );
    return;
  }

  let faces: SVGElement[] = [];
  for (const path of queryMarks(wedgeLayer, 'path[id^="ac_path_"]')) {
    if (path.closest('defs, clipPath'))
      continue;
    if (!hasArcCommand(path))
      continue;
    // Skip AnyChart's hover / selection indicator, which it draws as an extra
    // semi-transparent wedge on top of the data wedge. Data wedges never set
    // `fill-opacity`, so any value below 1 is the overlay.
    const fillOpacityAttr = path.getAttribute('fill-opacity');
    if (fillOpacityAttr !== null && Number.parseFloat(fillOpacityAttr) < 1)
      continue;
    // Skip the wedge outlines. AnyChart draws every slice twice — once filled
    // in the slice's colour, once with `fill="none"` for the stroke — so a
    // four-slice pie offers eight arc paths. Both halves sit in the same
    // layer and both carry an arc command, and only the fill is the datum.
    //
    // Taking the first N in DOM order happens to pick the fills, because
    // AnyChart emits them first. That is an ordering accident, not a
    // guarantee: were it ever to emit outlines first, every highlight would
    // land on an invisible path while the announcement carried on naming the
    // right slice — the silent mislabel this whole lookup exists to avoid.
    if (path.getAttribute('fill') === 'none')
      continue;
    faces.push(path);
  }

  // A 3D pie draws each slice from several filled faces; only its top face
  // is the slice a reader sees.
  if (isPie3dChart(chart))
    faces = pie3dTopFaces(faces);

  // Idempotency — skip wedges stamped on a prior bind. This comes after the
  // 3D filter, which needs every face, stamped or not, to tell a top face
  // from the bottom face under it.
  const candidates = faces.filter(path => !path.hasAttribute(PIE_ATTR));

  if (candidates.length !== sliceCount) {
    console.warn(
      `[maidr/anychart] Expected ${sliceCount} pie wedges but found `
      + `${candidates.length} after filtering. Highlighting may be incomplete `
      + 'or land on the wrong slice; pass an explicit `selectors` entry to '
      + 'override.',
    );
  }

  const stampCount = Math.min(sliceCount, candidates.length);
  for (let i = 0; i < stampCount; i++) {
    candidates[i].setAttribute(PIE_ATTR, `${stampPrefix}0-${drawn[i]}`);
  }
}

/**
 * The value a pie row is read with: its number, or `NaN`, the gap, where
 * AnyChart reads it as having none.
 *
 * That is a row with no numeric value (see {@link isDrawnDatum}), and also a
 * negative one. Measured on AnyChart 8.0.0, 8.13.0 and 9.0.0, `[1, -2, 3, 2]`
 * (and `'-2'`, on a 2D and a 3D pie) draws three wedges labelled 16.7%, 50%
 * and 33.3%: no wedge and no label for -2, `getStat('sum')` 6, and the point
 * reporting no `percentValue`, exactly as for `null`. The legend still lists
 * it. Read as -2, `PieTrace` counted it into the whole and announced 12.5%,
 * 25%, 37.5% and 25%, shares the chart does not draw, and found three wedges
 * for four slices and outlined none (#1934).
 *
 * @param row - A pie row, as {@link readChartRows} collects it
 * @returns The slice's value, or `NaN`
 */
function readPieValue(row: Record<string, unknown>): number {
  if (!isDrawnDatum(row))
    return Number.NaN;
  const value = asNumber(row.value ?? row.y);
  return value < 0 ? Number.NaN : value;
}

/**
 * Whether AnyChart draws a wedge for a pie row: one whose value is a number
 * above 0 (see {@link readPieValue}).
 *
 * Measured on AnyChart 8.0.0, 8.13.0 and 9.0.0, `[1, 0, 3, 2]` draws three
 * wedges, as `[1, null, 3, 2]` and `[1, -2, 3, 2]` do.
 *
 * @param row - A pie row, as {@link readChartRows} collects it
 * @returns True when the row draws a wedge
 */
function drawsPieWedge(row: Record<string, unknown>): boolean {
  return readPieValue(row) > 0;
}

/** The pies {@link warnNegativePieSlices} has already warned about. */
const warnedNegativePies = new WeakSet<AnyChartInstance>();

/**
 * Say that a pie's negative slices are drawn as nothing and read as missing.
 * Said once per chart: a bound chart is read again each time AnyChart redraws
 * it, and the cause has not changed.
 *
 * @param rows - The pie's rows
 * @param chart - The pie, when there is one to remember
 */
function warnNegativePieSlices(
  rows: Array<Record<string, unknown>>,
  chart: AnyChartInstance | undefined,
): void {
  const negative = rows.filter(row => isDrawnDatum(row) && asNumber(row.value ?? row.y) < 0).length;
  if (negative === 0 || (chart !== undefined && warnedNegativePies.has(chart)))
    return;
  if (chart !== undefined)
    warnedNegativePies.add(chart);
  console.warn(
    `[maidr/anychart] ${negative} of the ${rows.length} slices of this pie `
    + `${negative === 1 ? 'has' : 'have'} a negative value. AnyChart draws no wedge for one `
    + 'and leaves it out of the percentages, so it is announced as missing.',
  );
}

// ---------------------------------------------------------------------------
// Funnel attribute stamping
// ---------------------------------------------------------------------------

/**
 * The opacity below which a shape paints nothing a reader can see.
 *
 * AnyChart draws some shapes only to catch the pointer, at an opacity next to
 * zero: a tag cloud writes every word a second time at an `opacity` of one
 * millionth, and a gantt fills the handles between its columns at a
 * `fill-opacity` of one hundred thousandth. Nothing it means to be seen is that
 * faint. A mark may still be partly transparent — AnyChart's own theme fills a
 * range column, a marimekko tile and a tag cloud's words at 0.85, and hovering
 * a waterfall bar, a range column or a tile redraws that same shape at 0.65
 * rather than laying another over it — so being partly transparent says
 * nothing about whether a shape is data.
 */
const MIN_VISIBLE_OPACITY = 0.01;

/**
 * Whether an element's own `opacity` or `fill-opacity` leaves it all but
 * invisible: one of the pointer-catching shapes {@link MIN_VISIBLE_OPACITY}
 * describes rather than a mark.
 *
 * @param element - The shape or text to test
 * @returns True when either attribute is below {@link MIN_VISIBLE_OPACITY}
 */
function isNearlyInvisible(element: Element): boolean {
  return ['opacity', 'fill-opacity'].some((name) => {
    const value = element.getAttribute(name);
    return value !== null && Number.parseFloat(value) < MIN_VISIBLE_OPACITY;
  });
}

/**
 * Whether a path is a filled data mark rather than one of the shapes AnyChart
 * draws with or around one.
 *
 * Two kinds of decoy carry the same `ac_path_` id as a data mark: the
 * stroke-only twin AnyChart draws for every mark (`fill="none"`), and the
 * near-invisible shapes it draws to catch the pointer. A partly transparent
 * fill is still a mark: see {@link MIN_VISIBLE_OPACITY}.
 */
function isFilledDataPath(path: SVGElement): boolean {
  if (path.closest('defs, clipPath'))
    return false;
  const fill = path.getAttribute('fill');
  if (fill === null || fill === 'none' || fill === 'transparent')
    return false;
  return !isNearlyInvisible(path);
}

/**
 * The `ac_path_` paths a layer holds itself rather than through a layer nested
 * inside it.
 *
 * AnyChart nests its layers: the whole chart is drawn inside one root layer,
 * and each legend item inside the legend's. Counted with their descendants,
 * the root layer always holds the most paths of any kind, so every lookup that
 * scores layers by a count scores them by these.
 *
 * @param layer - The `ac_layer_*` group, or the SVG itself when it has none
 * @returns Its own `ac_path_*` paths, in document order
 */
function ownLayerPaths(layer: Element): SVGElement[] {
  return queryMarks(layer, 'path[id^="ac_path_"]')
    .filter(path => path.closest('g[id^="ac_layer_"], svg') === layer);
}

/**
 * The filled data paths a layer holds itself (see {@link ownLayerPaths}).
 * Counted with their descendants, the root layer — background, marks and
 * legend icons together — always held the most filled paths.
 *
 * @param layer - The `ac_layer_*` group, or the SVG itself when it has none
 * @returns Its own filled `ac_path_*` paths, in document order
 */
function ownFilledDataPaths(layer: Element): SVGElement[] {
  return ownLayerPaths(layer).filter(isFilledDataPath);
}

/**
 * Locate the SVG `<g>` layer holding the straight-sided filled marks — a
 * funnel's (or pyramid's) segments, or a waterfall's bars.
 *
 * Same shape as {@link findArcMarkLayer}: pick the `ac_layer_*` group holding
 * the most data-looking paths, with no `clip-path` requirement because a
 * funnel has no plot area to clip to. What it cannot borrow is the arc test —
 * a funnel segment is a straight-sided trapezoid, indistinguishable at the
 * `d`-attribute level from the square icon in a legend item, and a funnel's
 * legend is on by default.
 *
 * Density is what separates them instead. AnyChart gives each legend ITEM its
 * own layer holding that item's one icon, so a legend contributes as many
 * one-path layers as there are stages and never a layer of N — the same
 * property the pie lookup notes when it says legend markers "live in their
 * own, smaller layer". A layer is scored by the paths it holds itself (see
 * {@link ownFilledDataPaths}): scored with its descendants, the chart's root
 * layer won, and the chart's white background was stamped as the first stage.
 *
 * Returns the parent SVG itself when the SVG has no AnyChart layer structure
 * at all, so the caller falls back to whole-SVG querying. When layers *are*
 * present but none of them holds a filled path, this returns `null` instead:
 * the segments are then not where this function knows how to look, and
 * widening the search would stamp whatever filled path it met first — a legend
 * icon, a background panel — onto stage index 0.
 */
function findFilledMarkLayer(svg: SVGElement): Element | null {
  const layers = svg.querySelectorAll<SVGGElement>('g[id^="ac_layer_"]');
  let bestLayer: Element | null = null;
  let bestCount = 0;
  for (const layer of Array.from(layers)) {
    const segments = ownFilledDataPaths(layer);
    if (segments.length > bestCount) {
      bestCount = segments.length;
      bestLayer = layer;
    }
  }
  if (bestLayer)
    return bestLayer;
  return layers.length > 0 ? null : svg;
}

/**
 * Stamp `data-maidr-anychart-funnel-stage="0-<stageIndex>"` on every segment of
 * an AnyChart funnel or pyramid chart.
 *
 * A funnel is a single-dataset chart — it has no series API — so the series
 * part of the stamp is always `0`, keeping the selector shape uniform across
 * trace families. DOM order within the segment layer is the order AnyChart
 * consumed the data in, which is the order {@link buildFunnelLayer} emits its
 * stages in, so segment k is stage k.
 *
 * That mapping only holds while the segment candidates and the emitted stages
 * are the same set, so nothing is stamped unless the two counts agree: a
 * disagreement means one of the DOM assumptions above no longer describes what
 * AnyChart drew, and stamping the first N anyway put each stage's highlight on
 * the segment above it.
 *
 * On any other chart type this is a no-op.
 */
function stampFunnelAttributes(
  chart: AnyChartInstance,
  svg: SVGElement,
  stampPrefix = '',
): void {
  if (!isFunnelChart(chart))
    return;

  const stageCount = readChartRows(chart).filter(isDrawnDatum).length;
  if (stageCount === 0)
    return;

  const segmentLayer = findFilledMarkLayer(svg);
  if (!segmentLayer) {
    console.warn(
      '[maidr/anychart] Found no funnel segments to highlight: this chart\'s '
      + 'SVG has AnyChart layers but none of them holds a filled path. '
      + 'Highlighting is disabled for this chart; pass an explicit '
      + '`selectors` entry to override.',
    );
    return;
  }

  const candidates = ownFilledDataPaths(segmentLayer).filter(path =>
    // Idempotency — skip segments stamped on a prior bind.
    !path.hasAttribute(FUNNEL_ATTR));

  if (candidates.length !== stageCount) {
    console.warn(
      `[maidr/anychart] Expected ${stageCount} funnel segments but found `
      + `${candidates.length} after filtering. Highlighting is disabled for `
      + 'this chart; pass an explicit `selectors` entry to override.',
    );
    return;
  }

  candidates.forEach((segment, i) => {
    segment.setAttribute(FUNNEL_ATTR, `${stampPrefix}0-${i}`);
  });
}

// ---------------------------------------------------------------------------
// Word cloud attribute stamping
// ---------------------------------------------------------------------------

/**
 * Stamp `data-maidr-anychart-word="0-<termIndex>"` on every term of an
 * AnyChart tag cloud, where the index is the term's position in the chart's
 * DATA.
 *
 * Every other stamper in this file pairs a datum with a shape by counting DOM
 * order, because AnyChart draws its marks in the order it consumed the rows. A
 * cloud is the one family where that is false by construction: the layout
 * spirals words outwards from the heaviest, so the packing order the SVG is
 * written in has no relation to the data order — and a cloud whose terms were
 * paired by position would announce one word while highlighting another.
 *
 * A word carries its own identity instead. Each term is drawn as one visible
 * `<text>` element holding that term, so the pairing is a text match and needs
 * no ordering assumption at all. The match ignores case the way AnyChart does
 * (see {@link foldCloudWord}): measured on AnyChart 8.13, a cloud draws every
 * word in lower case, "Screen Reader" as "screen reader", and matched exactly,
 * a term written with a capital found no word.
 *
 * Two terms that differ only in case are drawn alike, so their text cannot
 * tell them apart. Measured on AnyChart 8.13, a cloud is laid out heaviest
 * word first, with ties in data order, and the visible words are written in
 * that order, so the terms drawn alike take their words in that same order.
 * Before, each of them matched two words, and the whole cloud was left
 * without a highlight. The order is checked against the page rather than
 * trusted: AnyChart sizes a word by its weight, so a heavier term's word has
 * to be drawn larger and terms of one weight at one size (see
 * {@link sizedByWeight}). Where they are not, a version of AnyChart that
 * writes the words in another order would have each term outlined on the
 * other's word, so the cloud is left without a highlight, as before, and the
 * console says why.
 *
 * AnyChart writes every word a second time, in a layer of its own at an
 * `opacity` of one millionth, to catch the pointer; that copy is passed over
 * (see {@link MIN_VISIBLE_OPACITY}), or every term would match two elements.
 * Terms that do not match as many visible words as there are of them cannot
 * be placed, and since `WordCloudTrace` drops the highlight for a partial
 * resolution anyway, nothing is stamped in that case — a half-stamped cloud
 * would cost the same highlight while looking, in the DOM, like it had worked.
 *
 * On any other chart type this is a no-op.
 */
function stampWordCloudAttributes(
  chart: AnyChartInstance,
  svg: SVGElement,
  stampPrefix = '',
): void {
  if (!isWordCloudChart(chart))
    return;

  const rows = readChartRows(chart).filter(isDrawnDatum);
  const terms = rows.map(row => asString(row.x ?? row.name ?? row._index));
  if (terms.length === 0)
    return;

  // Index the rendered glyphs by their text so each term is looked up rather
  // than counted off. `<text>` elements outside the cloud — a colour range's
  // tick labels, the chart title — simply never match a term, and MAIDR's
  // own copies are passed over (see {@link queryMarks}). Each list is in
  // document order, the order AnyChart wrote the words in.
  const byText = groupBy(
    queryMarks(svg, 'text')
      .filter(text => !text.hasAttribute(WORD_CLOUD_ATTR) && !isNearlyInvisible(text)),
    text => foldCloudWord(text.textContent ?? ''),
  );
  // The terms drawn as each word, in data order.
  const termsByText = groupBy(terms.map((_, i) => i), i => foldCloudWord(terms[i]));

  const glyphs: SVGElement[] = [];
  for (const [word, indices] of termsByText) {
    const drawn = byText.get(word) ?? [];
    const named = listTerms(indices.map(i => terms[i]));
    if (drawn.length !== indices.length) {
      const expected = indices.length === 1
        ? 'exactly one rendered word for the term'
        : `${indices.length} rendered words for the terms`;
      console.warn(
        `[maidr/anychart] Expected ${expected} ${named} but found ${drawn.length}. `
        + 'Highlighting is disabled for this chart; pass an explicit `selectors` entry to override.',
      );
      return;
    }
    // Heaviest first, ties in data order: the order AnyChart drew them in.
    const ordered = [...indices].sort((a, b) => (cloudWeight(rows[b]) - cloudWeight(rows[a])) || (a - b));
    if (indices.length > 1 && !sizedByWeight(ordered.map(i => cloudWeight(rows[i])), drawn.map(drawnWordSize))) {
      console.warn(
        `[maidr/anychart] The terms ${named} are drawn alike, at sizes that do not follow their weights, `
        + 'so which word is which is unknown. Highlighting is disabled for this chart; '
        + 'pass an explicit `selectors` entry to override.',
      );
      return;
    }
    ordered.forEach((termIndex, k) => {
      glyphs[termIndex] = drawn[k];
    });
  }

  glyphs.forEach((glyph, i) => {
    glyph.setAttribute(WORD_CLOUD_ATTR, `${stampPrefix}0-${i}`);
  });
}

/**
 * A tag cloud word as AnyChart draws it, for matching a term to its word.
 *
 * AnyChart lowercases each word with `String.prototype.toLowerCase()` before
 * it draws it, and so does this. That mapping is the same whatever the page's
 * language, unlike `toLocaleLowerCase()`: "İstanbul" becomes "i̇stanbul", an
 * "i" followed by a combining dot above, on a Turkish page as on any other. A
 * collator that ignored case would also equate words AnyChart draws apart,
 * such as "résumé" and "resume" at its base strength, or answer differently
 * from page to page.
 *
 * @param word - A term, or the text of a drawn word
 * @returns The word in the case AnyChart draws it in
 */
function foldCloudWord(word: string): string {
  return word.trim().toLowerCase();
}

/**
 * The weight a tag cloud lays a row out by, read as {@link isDrawnDatum}
 * reads it, so every row drawn has one.
 *
 * @param row - A row of the cloud's data
 * @returns The row's value
 */
function cloudWeight(row: Record<string, unknown>): number {
  return Number(row.value ?? row.y);
}

/**
 * The size a tag cloud word is drawn at, in pixels.
 *
 * AnyChart writes it as a bare number in the `font-size` attribute. Any other
 * value there, one in `em` say, is read from the computed style instead,
 * which gives it in pixels.
 *
 * @param text - A drawn word
 * @returns Its font size, or NaN when it says none
 */
function drawnWordSize(text: SVGElement): number {
  const written = /^\s*(\d+(?:\.\d+)?)(?:px)?\s*$/.exec(text.getAttribute('font-size') ?? '');
  if (written)
    return Number(written[1]);
  return Number.parseFloat((text.ownerDocument.defaultView ?? window).getComputedStyle(text).fontSize);
}

/**
 * Whether words, paired in order with terms drawn alike, are sized the way
 * those terms are weighted: each word smaller than the one before it where
 * its term weighs less, and the same size where it weighs the same.
 *
 * @param weights - The terms' weights, heaviest first
 * @param sizes - The sizes of the words paired with them, in the same order
 * @returns False where a size does not follow its weight, or is unknown
 */
function sizedByWeight(weights: readonly number[], sizes: readonly number[]): boolean {
  return weights.every((weight, k) => {
    if (!Number.isFinite(sizes[k]))
      return false;
    if (k === 0)
      return true;
    return weight < weights[k - 1] ? sizes[k] < sizes[k - 1] : sizes[k] === sizes[k - 1];
  });
}

/**
 * Terms named for a warning: each in quotes, the last joined with "and".
 *
 * @param terms - The terms
 * @returns The list
 */
function listTerms(terms: readonly string[]): string {
  const quoted = terms.map(term => `"${term}"`);
  return quoted.length < 2
    ? quoted.join('')
    : `${quoted.slice(0, -1).join(', ')} and ${quoted[quoted.length - 1]}`;
}

/**
 * Group items by a key, keeping each group, and the groups, in the order the
 * items come in.
 *
 * @param items - The items
 * @param keyOf - Each item's key
 * @returns The groups, by key
 */
function groupBy<T>(items: T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group)
      group.push(item);
    else
      groups.set(key, [item]);
  }
  return groups;
}

// ---------------------------------------------------------------------------
// Sankey attribute stamping
// ---------------------------------------------------------------------------

/**
 * Whether a data row is one AnyChart draws a ribbon for.
 *
 * The chart applies exactly this filter before it builds its graph: a flow
 * needs both of its ends named and a positive weight, and anything else is
 * dropped without a mark. Applying the same test here is what keeps the emitted
 * flows and the drawn ribbons the same set — the stamper pairs them by
 * position, so a row that one side keeps and the other drops would slide every
 * later ribbon's highlight onto its neighbour.
 *
 * A row with a null `to` is AnyChart's "dropoff": the chart draws it as a
 * ribbon leaving the node and going nowhere. It is not a flow — it names no
 * target — so it is dropped, and the count check in
 * {@link stampSankeyAttributes} turns the resulting disagreement into a warning
 * rather than a mispaired highlight.
 */
function isDrawnFlow(row: Record<string, unknown>): boolean {
  const from = asString(row.from);
  const to = asString(row.to);
  const weight = Number(row.weight);
  return from.length > 0 && to.length > 0 && Number.isFinite(weight) && weight > 0;
}

/**
 * Whether a path is drawn with a curve command.
 *
 * A sankey ribbon is the only thing the chart draws with one: the nodes are
 * axis-aligned rectangles and every label connector is a straight `M`/`L` path.
 * This is the funnel's density lookup needing a shape test the way the pie's
 * needed {@link hasArcCommand}, and for the same reason — a ribbon's own layer
 * also holds the node rectangles, which are neither data the reader navigates
 * nor distinguishable by id.
 *
 * Numbers inside a path can carry an `e` exponent but never a curve letter, so
 * a bare letter test is unambiguous.
 */
function isCurvedPath(path: SVGElement): boolean {
  if (path.closest('defs, clipPath'))
    return false;
  const d = path.getAttribute('d');
  return d !== null && /[csqt]/i.test(d);
}

/**
 * Locate the SVG `<g>` layer holding a sankey's ribbons.
 *
 * Same density lookup as {@link findFilledMarkLayer}, with the curve test in
 * place of the funnel's fill test: a ribbon's layer also holds the node
 * rectangles, which are filled too, so only its shape tells a ribbon apart (see
 * {@link isCurvedPath}). A layer is scored by the curves it holds itself (see
 * {@link ownLayerPaths}). Scored with its descendants, the chart's root layer
 * always won, so the candidates were every curve on the chart: one drawn
 * outside the ribbons' layer counted as one more ribbon, and the count check
 * withdrew the highlight.
 *
 * Returns the parent SVG itself when the SVG has no AnyChart layer structure at
 * all, so the caller falls back to whole-SVG querying, and `null` when layers
 * are present but none of them holds a curved path — the ribbons are then not
 * where this function knows how to look, and widening the search would stamp
 * whatever curve it met first onto flow index 0.
 */
function findSankeyRibbonLayer(svg: SVGElement): Element | null {
  const layers = svg.querySelectorAll<SVGGElement>('g[id^="ac_layer_"]');
  let bestLayer: Element | null = null;
  let bestCount = 0;
  for (const layer of Array.from(layers)) {
    const ribbons = ownLayerPaths(layer).filter(isCurvedPath);
    if (ribbons.length > bestCount) {
      bestCount = ribbons.length;
      bestLayer = layer;
    }
  }
  if (bestLayer)
    return bestLayer;
  return layers.length > 0 ? null : svg;
}

/**
 * Stamp `data-maidr-anychart-flow="0-<flowIndex>"` on every ribbon of an
 * AnyChart sankey diagram.
 *
 * A sankey is a single-dataset chart — it has no series API — so the series
 * part of the stamp is always `0`. DOM order within the ribbon layer is the
 * order AnyChart consumed the rows in (it keys its flows by row index and walks
 * them in ascending order), which is the order {@link buildSankeyLayer} emits
 * them in, so ribbon k is flow k.
 *
 * Nothing is stamped unless the two counts agree exactly. `FlowTrace` resolves
 * one element per DECLARED flow and drops the highlight for the whole chart
 * unless every one of them resolves, so a partial stamp buys no highlight and
 * costs a DOM that looks as though it had worked. A disagreement means a shape
 * this function does not know about shares the layer — a dropoff ribbon, most
 * likely — and every stamp past it would name the wrong flow.
 *
 * On any other chart type this is a no-op.
 */
function stampSankeyAttributes(
  chart: AnyChartInstance,
  svg: SVGElement,
  stampPrefix = '',
): void {
  if (!isSankeyChart(chart))
    return;

  const flowCount = readChartRows(chart).filter(isDrawnFlow).length;
  if (flowCount === 0)
    return;

  const ribbonLayer = findSankeyRibbonLayer(svg);
  if (!ribbonLayer) {
    console.warn(
      '[maidr/anychart] Found no sankey ribbons to highlight: this chart\'s '
      + 'SVG has AnyChart layers but none of them holds a curved path. '
      + 'Highlighting is disabled for this chart; pass an explicit '
      + '`selectors` entry to override.',
    );
    return;
  }

  const candidates = ownLayerPaths(ribbonLayer).filter(path =>
    // Idempotency — skip ribbons stamped on a prior bind.
    !path.hasAttribute(SANKEY_ATTR) && isCurvedPath(path));

  if (candidates.length !== flowCount) {
    console.warn(
      `[maidr/anychart] Expected ${flowCount} sankey ribbons but found `
      + `${candidates.length} after filtering. Highlighting is disabled for `
      + 'this chart; pass an explicit `selectors` entry to override.',
    );
    return;
  }

  candidates.forEach((ribbon, i) => {
    ribbon.setAttribute(SANKEY_ATTR, `${stampPrefix}0-${i}`);
  });
}

// ---------------------------------------------------------------------------
// Waterfall attribute stamping
// ---------------------------------------------------------------------------

/**
 * Stamp `data-maidr-anychart-waterfall-step="0-<stepIndex>"` on every bar of an
 * AnyChart waterfall chart.
 *
 * A waterfall reads as ONE sequence of steps however many series drew it — see
 * {@link buildWaterfallLayer} — so the series part of the stamp is always `0`
 * and the step index is the category's position along the x axis. DOM order
 * within the bar layer is the order AnyChart consumed the rows in, so bar k is
 * step k.
 *
 * Nothing is stamped unless the two counts agree exactly. `WaterfallTrace`
 * requires one element per step and drops the highlight otherwise, so a partial
 * stamp buys nothing; and a multi-series waterfall draws one bar per series per
 * category, which is exactly the disagreement this reports — the steps are
 * still announced correctly, they simply have no single bar to point at.
 *
 * On a chart with no waterfall series this is a no-op.
 */
function stampWaterfallAttributes(
  chart: AnyChartInstance,
  svg: SVGElement,
  stampPrefix = '',
): void {
  const entries = collectWaterfallSeries(chart);
  if (entries.length === 0)
    return;

  const stepCount = aggregateWaterfallRows(entries).length;
  if (stepCount === 0)
    return;

  // The funnel's lookup, unchanged: a waterfall bar is a straight-sided filled
  // path too, and what separates it from the chart furniture is that the
  // furniture is not filled — grid lines and the connector strokes a waterfall
  // draws between its steps all carry `fill="none"`.
  const barLayer = findFilledMarkLayer(svg);
  if (!barLayer) {
    console.warn(
      '[maidr/anychart] Found no waterfall bars to highlight: this chart\'s '
      + 'SVG has AnyChart layers but none of them holds a filled path. '
      + 'Highlighting is disabled for this chart; pass an explicit '
      + '`selectors` entry to override.',
    );
    return;
  }

  const candidates = ownFilledDataPaths(barLayer).filter(path =>
    // Idempotency — skip bars stamped on a prior bind.
    !path.hasAttribute(WATERFALL_ATTR));

  if (candidates.length !== stepCount) {
    console.warn(
      `[maidr/anychart] Expected ${stepCount} waterfall bars but found `
      + `${candidates.length} after filtering. Highlighting is disabled for `
      + 'this chart; pass an explicit `selectors` entry to override.',
    );
    return;
  }

  candidates.forEach((bar, i) => {
    bar.setAttribute(WATERFALL_ATTR, `${stampPrefix}0-${i}`);
  });
}

// ---------------------------------------------------------------------------
// Mosaic attribute stamping
// ---------------------------------------------------------------------------

/**
 * Every filled data path in the SVG, in document order.
 *
 * The single-layer lookups cannot serve a marimekko: its tiles are spread over
 * one layer per series, and the reading needs all of them at once. The chart's
 * own background is among what this collects — AnyChart draws it as a filled
 * `ac_path_` the size of the chart, in a layer of its own — so every caller
 * narrows the set again: to the plot area ({@link collectPlotAreaDataPaths}), to
 * the one layer holding the expected count (the sunburst and the gantt), or to
 * the drawn bounds of each region (the choropleth).
 */
function collectFilledDataPaths(svg: SVGElement): SVGElement[] {
  // Scoped to the layers when there are any, and to the whole SVG when the
  // rendering has no AnyChart layer structure at all — the same fallback every
  // single-layer lookup here ends with.
  const scoped = queryMarks(svg, 'g[id^="ac_layer_"] path[id^="ac_path_"]');
  const paths = scoped.length > 0
    ? scoped
    : queryMarks(svg, 'path[id^="ac_path_"]');
  return paths.filter(isFilledDataPath);
}

/**
 * Every filled data path drawn into a layer clipped to the plot area, in
 * document order.
 *
 * A Cartesian series' marks are the only filled paths there: AnyChart clips
 * each series' layer to the plot area, and draws the chart's background, title
 * and legend into layers it leaves unclipped — the property
 * {@link findCandlestickPathLayer} picks a candle layer by. Without it the
 * background was one more tile or range bar than the chart drew, and the count
 * check took the highlight off the whole chart.
 *
 * @param svg - The chart's rendered `<svg>` root
 * @returns The filled paths whose own layer carries a `clip-path`
 */
function collectPlotAreaDataPaths(svg: SVGElement): SVGElement[] {
  return collectFilledDataPaths(svg).filter(path =>
    path.closest('g[id^="ac_layer_"]')?.hasAttribute('clip-path') ?? false);
}

/**
 * Stamp `data-maidr-anychart-tile="<seriesIndex>-<categoryIndex>"` on every
 * tile of an AnyChart marimekko.
 *
 * `SegmentedTrace` — which `MosaicTrace` extends — resolves ONE selector and
 * pairs the matched elements with the table by document order, so the values
 * stamped here are for reading in a debugger; what has to be right is which
 * elements carry the attribute and in what order they sit. Series-major is the
 * order AnyChart renders in, each series drawing its categories left to right
 * into a layer of its own, and it is the same assumption
 * {@link stampBarAttributes} makes for a multi-series bar chart.
 *
 * A cell with no positive value is skipped, because AnyChart draws no tile for
 * one — it is the same accommodation `SegmentedTrace` makes when it finds fewer
 * elements than cells, and pairing them the same way here keeps the two in
 * step.
 *
 * On any other chart type this is a no-op.
 */
function stampMosaicAttributes(
  chart: AnyChartInstance,
  svg: SVGElement,
  stampPrefix = '',
): void {
  if (!isMosaicChart(chart))
    return;

  const entries = collectMosaicSeries(chart);
  if (entries.length === 0)
    return;

  const table = readMosaicTable(entries);
  const drawn: Array<{ series: number; category: number }> = [];
  table.values.forEach((row, s) => {
    row.forEach((value, c) => {
      if (Number.isFinite(value) && value > 0)
        drawn.push({ series: s, category: c });
    });
  });
  if (drawn.length === 0)
    return;

  const candidates = collectPlotAreaDataPaths(svg).filter(
    // Idempotency — skip tiles stamped on a prior bind.
    path => !path.hasAttribute(MOSAIC_ATTR),
  );

  if (candidates.length !== drawn.length) {
    console.warn(
      `[maidr/anychart] Expected ${drawn.length} marimekko tiles but found `
      + `${candidates.length} after filtering. Highlighting is disabled for `
      + 'this chart; pass an explicit `selectors` entry to override.',
    );
    return;
  }

  candidates.forEach((tile, i) => {
    const { series, category } = drawn[i];
    tile.setAttribute(MOSAIC_ATTR, `${stampPrefix}${series}-${category}`);
  });
}

// ---------------------------------------------------------------------------
// Radar / polar attribute stamping
// ---------------------------------------------------------------------------

/**
 * Whether a radial series draws one wedge per spoke: a `column` series of a
 * polar chart. A radar has no column series.
 *
 * @param chart - The radial chart the series belongs to
 * @param series - Its one series
 * @returns True for a polar column, false otherwise or when the series cannot
 * name its type
 */
function drawsPolarWedges(chart: AnyChartInstance, series: AnyChartSeries): boolean {
  if (readChartType(chart) !== 'polar')
    return false;
  try {
    return series.seriesType() === 'column';
  } catch {
    return false;
  }
}

/** A radial series that draws at least one mark (see {@link readDrawnRadialSeries}). */
interface DrawnRadialSeries {
  series: AnyChartSeries;
  /** The series' index in the chart. */
  seriesIndex: number;
  /** How many rows its layer reads: the rows its x scale places. */
  spokeCount: number;
  /**
   * The index, among those rows, of each one that draws a mark: every row but
   * a gap (see {@link drawnRowIndices}).
   */
  drawnSpokes: number[];
}

/**
 * Whether a radial series draws one stroke through its points: a `polygon` or
 * `polyline` series of a polar chart. Neither draws a marker unless the
 * caller turns markers on.
 *
 * @param chart - The radial chart the series belongs to
 * @param series - Its one series
 * @returns True for a polar polygon or polyline, false otherwise or when the
 * series cannot name its type
 */
function drawsPolarOutline(chart: AnyChartInstance, series: AnyChartSeries): boolean {
  if (readChartType(chart) !== 'polar')
    return false;
  try {
    return POLAR_OUTLINE_SERIES_TYPES.has(series.seriesType());
  } catch {
    return false;
  }
}

/**
 * Whether the chart draws any filled arc-drawn mark: the markers a radar, a
 * polar line or a polar polygon with `markers(true)` draws. Marks a previous
 * bind stamped count too, so a second bind takes the same branch as the first.
 *
 * @param svg - The chart's SVG
 * @returns True when {@link findArcMarkLayer}'s layer holds a filled arc
 */
function drawsArcMarks(svg: SVGElement): boolean {
  const markLayer = findArcMarkLayer(svg);
  return markLayer !== null
    && queryMarks(markLayer, 'path[id^="ac_path_"]').some(path =>
      hasArcCommand(path) && isFilledDataPath(path));
}

/**
 * The vertices of a path drawn as one straight run, `M x y L x y x y ...`, or
 * `null` for any other path: one with a curve or arc, a second moveto, or a
 * closing `Z`.
 *
 * @param d - The path's `d` attribute
 * @returns The vertices in drawing order, or `null`
 */
function straightRunVertices(d: string): Array<{ x: number; y: number }> | null {
  // Every command letter but `e`, which only ever appears as an exponent.
  const commands = d.match(/[a-df-z]/gi) ?? [];
  if (commands.length !== 2 || commands[0] !== 'M' || commands[1] !== 'L')
    return null;
  const numbers = (d.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
  if (numbers.length < 4 || numbers.length % 2 !== 0 || !numbers.every(Number.isFinite))
    return null;
  const vertices: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < numbers.length; i += 2)
    vertices.push({ x: numbers[i], y: numbers[i + 1] });
  return vertices;
}

/**
 * Stamp `data-maidr-anychart-spoke="<prefix><seriesIndex>-outline"` on the
 * stroke of a polar `polygon` or `polyline` drawn without markers, the one
 * series a radial chart draws.
 *
 * Measured on AnyChart 8.0.0, 8.13.0 and 9.0.0: such a series draws no
 * element per point. A polyline draws one stroke; a polygon draws the same
 * stroke and a fill beside it. The stroke is one `ac_path_*` path with
 * `fill="none"`, `M v0 L v1 ... v(n-1) v0`: a vertex per row in data order
 * (also with the rows given out of angular order on a linear x scale), closed
 * back to the first vertex. Nothing is drawn per point to stamp, so the stroke
 * itself is stamped; the layer's selector then resolves to one element for
 * several points, and MAIDR places its own marker on each vertex of it, as it
 * does for any line drawn as one path.
 *
 * The stroke is the one path in the SVG that is unfilled, stroked, one
 * straight run, and has exactly a vertex per row plus the closing one, which
 * equals the first. The axis line is a straight run of two vertices that do
 * not meet, the grid rings are arcs, and the legend icons are filled. A null
 * row breaks the stroke: 8.13.0 drew rows `[1, null, 3, 2.5]` as
 * `M c L d a`, three vertices starting after the gap, so pairing them with the
 * rows would put each outline on another spoke. The vertex count then differs
 * and nothing is stamped, with a warning.
 *
 * @param svg - The chart's SVG
 * @param spokeCount - The series' row count
 * @param stampPrefix - Panel token prefix, empty for a single chart
 * @param seriesIndex - The series' index in the chart
 * @param hasGap - Whether a row of the series has no value to draw
 */
function stampPolarOutline(
  svg: SVGElement,
  spokeCount: number,
  stampPrefix: string,
  seriesIndex: number,
  hasGap: boolean,
): void {
  const strokes = queryMarks(svg, 'path[id^="ac_path_"]').filter((path) => {
    if (path.closest('defs, clipPath'))
      return false;
    const fill = path.getAttribute('fill');
    const stroke = path.getAttribute('stroke');
    if ((fill !== null && fill !== 'none') || stroke === null || stroke === 'none')
      return false;
    const vertices = straightRunVertices(path.getAttribute('d') ?? '');
    if (vertices === null || vertices.length !== spokeCount + 1)
      return false;
    const first = vertices[0];
    const last = vertices[vertices.length - 1];
    // AnyChart writes the closing vertex as the first one's exact digits; 0.01 px
    // only absorbs rounding, far below the distance between two spokes' vertices.
    return Math.abs(first.x - last.x) < 0.01 && Math.abs(first.y - last.y) < 0.01;
  });

  if (strokes.length !== 1) {
    // Only a gap the series' own rows show is named as the cause.
    const cause = strokes.length > 1
      ? `found ${strokes.length}, and cannot tell which is this series'`
      : hasGap
        ? 'found none: a row with no value breaks the outline there'
        : 'found none';
    console.warn(
      `[maidr/anychart] Expected one closed polar outline through ${spokeCount} `
      + `points but ${cause}. Highlighting is disabled for this chart; enable `
      + 'markers on the series or pass an explicit `selectors` entry to override.',
    );
    return;
  }

  strokes[0].setAttribute(RADAR_ATTR, `${stampPrefix}${seriesIndex}-outline`);
}

/**
 * The series of a radial chart that draw at least one mark, with their index
 * in the chart, the rows their layer reads (see {@link readPlacedRadialRows})
 * and which of those draw a mark. A series whose rows its scale cannot place,
 * or whose every row is a gap, draws nothing.
 *
 * @param chart - The radial chart
 * @returns The drawn series, in chart order
 */
function readDrawnRadialSeries(chart: AnyChartInstance): DrawnRadialSeries[] {
  const drawn: DrawnRadialSeries[] = [];
  const count = chart.getSeriesCount();
  for (let i = 0; i < count; i++) {
    const series = chart.getSeriesAt(i);
    if (!series)
      continue;
    const { placed } = readPlacedRadialRows(chart, series);
    const drawnSpokes = drawnRowIndices(placed);
    if (drawnSpokes.length > 0)
      drawn.push({ series, seriesIndex: i, spokeCount: placed.length, drawnSpokes });
  }
  return drawn;
}

/**
 * Locate the SVG `<g>` layer holding a polar column's wedges.
 *
 * Measured on AnyChart 8.0.0, 8.13.0 and 9.0.0: each wedge is one filled
 * `ac_path_*` path drawn as a cubic curve (`C`) along its outer edge and a
 * line back to the centre, all of them in one layer of their own. Nothing
 * else on a polar chart is a filled curve: the grid rings are arcs with
 * `fill="none"`, and markers, where a series has them, are arcs too. A layer
 * is scored by the paths it holds itself (see {@link ownLayerPaths}), so the
 * chart's root layer does not win by holding everything.
 *
 * Returns the parent SVG itself when the SVG has no AnyChart layer structure at
 * all, and `null` when layers are present but none holds a filled curve.
 *
 * @param svg - The chart's SVG
 * @returns The wedge layer, the SVG, or `null`
 */
function findPolarWedgeLayer(svg: SVGElement): Element | null {
  const layers = svg.querySelectorAll<SVGGElement>('g[id^="ac_layer_"]');
  let bestLayer: Element | null = null;
  let bestCount = 0;
  for (const layer of Array.from(layers)) {
    const wedges = ownFilledDataPaths(layer).filter(isCurvedPath);
    if (wedges.length > bestCount) {
      bestCount = wedges.length;
      bestLayer = layer;
    }
  }
  if (bestLayer)
    return bestLayer;
  return layers.length > 0 ? null : svg;
}

/**
 * Stamp `data-maidr-anychart-spoke="<seriesIndex>-<spokeIndex>"` on every
 * wedge of a polar column chart that draws one series.
 *
 * Within the wedge layer DOM order is data order (measured with the rows given
 * out of angular order as well). A row with no value draws no wedge, so the
 * wedges are paired with the rows that draw one, and wedge k is stamped with
 * its own row's index. Nothing is stamped unless the counts agree.
 *
 * @param svg - The chart's SVG
 * @param drawnSpokes - The index of each row that draws a wedge (see
 *   {@link readDrawnRadialSeries})
 * @param stampPrefix - Panel token prefix, empty for a single chart
 * @param seriesIndex - The series' index in the chart
 */
function stampPolarWedges(
  svg: SVGElement,
  drawnSpokes: number[],
  stampPrefix: string,
  seriesIndex = 0,
): void {
  const wedgeLayer = findPolarWedgeLayer(svg);
  if (!wedgeLayer) {
    console.warn(
      '[maidr/anychart] Found no polar column wedges to highlight: this '
      + 'chart\'s SVG has AnyChart layers but none of them holds a filled '
      + 'curved path. Highlighting is disabled for this chart; pass an '
      + 'explicit `selectors` entry to override.',
    );
    return;
  }

  // Every wedge is (re)stamped, so a second bind of the same chart finds the
  // wedges a first bind stamped and stamps them again in the same order.
  const candidates = ownFilledDataPaths(wedgeLayer).filter(isCurvedPath);

  if (candidates.length !== drawnSpokes.length) {
    console.warn(
      `[maidr/anychart] Expected ${drawnSpokes.length} polar column wedges but found `
      + `${candidates.length} after filtering. Highlighting is disabled for `
      + 'this chart; pass an explicit `selectors` entry to override.',
    );
    return;
  }

  candidates.forEach((wedge, i) => {
    wedge.setAttribute(RADAR_ATTR, `${stampPrefix}${seriesIndex}-${drawnSpokes[i]}`);
  });
}

/**
 * A drawn `column` series of a polar chart with more than one series.
 */
interface PolarColumnOwner {
  /** The series' index on the chart, which its stamps carry. */
  index: number;
  /**
   * The index of each of its rows that draws a wedge: every row but a gap
   * (see {@link readDrawnRadialSeries}).
   */
  drawnSpokes: number[];
}

/**
 * The drawn series of a polar chart, in the order AnyChart writes their wedge
 * layers, when every one of them is a `column` series; `null` otherwise.
 *
 * Measured on AnyChart 8.0.0, 8.13.0 and 9.0.0: each column series draws its
 * wedges into a layer of its own, and the layers are written in z-index
 * order. A series' z-index is 30 plus 0.00001 for each series added before it,
 * so by default that is series order; a series raised with `zIndex()` moves
 * its layer accordingly. A series hidden with `enabled(false)` draws no layer,
 * and is left out here as the layer builder leaves it out; so is a series
 * with no value to draw. A series whose x values its scale cannot place is
 * already out of `drawn` (#1904), and a row it cannot place is out of its
 * count.
 *
 * @param chart - A radial chart that draws more than one series
 * @param drawn - Its series that draw a mark (see {@link readDrawnRadialSeries})
 * @returns The owners of the wedge layers, in drawn order, or `null`
 */
function polarColumnOwners(
  chart: AnyChartInstance,
  drawn: DrawnRadialSeries[],
): PolarColumnOwner[] | null {
  if (readChartType(chart) !== 'polar')
    return null;
  const owners: Array<PolarColumnOwner & { zIndex: number }> = [];
  for (const { series, seriesIndex, drawnSpokes } of drawn) {
    if (!isDrawnSeries(series))
      continue;
    if (!drawsPolarWedges(chart, series))
      return null;
    // A series with no value to draw draws no wedge layer (measured with
    // every row null), so it owns none.
    if (!readPlacedRadialRows(chart, series).placed.some(isDrawnDatum))
      continue;
    let zIndex = 0;
    try {
      const reported = series.zIndex?.();
      if (typeof reported === 'number' && Number.isFinite(reported))
        zIndex = reported;
    } catch {
      // A series that reports no z-index keeps its place in series order.
    }
    owners.push({ index: seriesIndex, drawnSpokes, zIndex });
  }
  if (owners.length === 0)
    return null;
  // `sort` is stable, so layers at the same z-index stay in series order.
  return owners.sort((a, b) => a.zIndex - b.zIndex)
    .map(({ index, drawnSpokes }) => ({ index, drawnSpokes }));
}

/**
 * Stamp `data-maidr-anychart-spoke="<seriesIndex>-<spokeIndex>"` on every
 * wedge of a polar chart whose series are all `column` series.
 *
 * The wedge layers are the `ac_layer_*` groups holding filled curved paths
 * themselves (see {@link findPolarWedgeLayer}), in document order, and layer k
 * belongs to owner k of {@link polarColumnOwners}. Within a layer, the wedges
 * are paired with the rows that draw one, as for a single series (see
 * {@link stampPolarWedges}). Nothing is stamped unless there is a layer per
 * owner. A series whose wedge count differs from the count of its rows that
 * draw one is left unstamped, with a warning; the layers are paired by
 * count, not by wedge, so the other series keep theirs.
 *
 * Every wedge is (re)stamped, so a second bind stamps the same wedges again.
 *
 * @param svg - The chart's SVG
 * @param owners - The drawn column series, in the order their layers are drawn
 * @param stampPrefix - Panel token prefix, empty for a single chart
 */
function stampPolarColumnSeries(
  svg: SVGElement,
  owners: PolarColumnOwner[],
  stampPrefix: string,
): void {
  const layers = Array.from(svg.querySelectorAll<SVGGElement>('g[id^="ac_layer_"]'))
    .map(layer => ownFilledDataPaths(layer).filter(isCurvedPath))
    .filter(wedges => wedges.length > 0);

  if (layers.length !== owners.length) {
    console.warn(
      `[maidr/anychart] Expected ${owners.length} layers of polar column wedges `
      + `but found ${layers.length}. Highlighting is disabled for this chart; `
      + 'pass an explicit `selectors` entry to override.',
    );
    return;
  }

  owners.forEach(({ index, drawnSpokes }, k) => {
    const wedges = layers[k];
    if (wedges.length !== drawnSpokes.length) {
      console.warn(
        `[maidr/anychart] Expected ${drawnSpokes.length} polar column wedges for series `
        + `${index} but found ${wedges.length}. Highlighting is disabled for `
        + 'that series; pass an explicit `selectors` entry to override.',
      );
      return;
    }
    wedges.forEach((wedge, j) => {
      wedge.setAttribute(RADAR_ATTR, `${stampPrefix}${index}-${drawnSpokes[j]}`);
    });
  });
}

/**
 * Stamp `data-maidr-anychart-spoke="<seriesIndex>-<spokeIndex>"` on every
 * mark of a radar or polar chart.
 *
 * The line stamper cannot do this job, and that is the whole reason this one
 * exists: it sorts its candidates left to right, because on a Cartesian chart
 * that is data order. On a circle it is not — spoke 0 sits at 12 o'clock, in
 * the MIDDLE of the x range — so the line stamper would pair every spoke with
 * somebody else's mark while the announcement carried on naming the right one.
 *
 * The marks are found by shape instead of by position. AnyChart draws the first
 * series' markers as circles (its marker palette starts there), and those are
 * the only filled arc-drawn paths on the chart: the radar's web is a polygon,
 * its spokes are straight, and its grid rings carry `fill="none"`. Within the
 * layer that holds them, DOM order is data order. A row with no value draws
 * no marker, so the marks are paired with the rows that draw one, and mark k
 * is stamped with its own row's index.
 *
 * A polar column is the exception: it draws no marker, and its wedges are
 * drawn with cubic curves, not arcs, so the arc test finds none of them. Its
 * wedges are found by {@link findPolarWedgeLayer} instead. A polar `polygon` or
 * `polyline` without markers draws nothing per point, only one stroke through
 * them; {@link stampPolarOutline} stamps that stroke.
 *
 * Only a chart that draws one series is stamped; a series whose x values its
 * scale cannot place, or whose every row has no value, draws nothing and does
 * not count. A second series draws
 * its markers as diamonds (the palette's next entry) in a layer of its own,
 * so there is no shape test that finds both and no ordering that spans them — and a highlight
 * that silently covered one series while the reader navigated the other is the
 * failure this whole lookup exists to avoid. The exception is a polar chart
 * whose series are all columns: every wedge has the same shape whatever its
 * series, and the layers holding them are drawn in an order the series report
 * (see {@link stampPolarColumnSeries}).
 *
 * On any other chart type this is a no-op.
 */
function stampRadarAttributes(
  chart: AnyChartInstance,
  svg: SVGElement,
  stampPrefix = '',
): void {
  if (!isRadialChart(chart))
    return;

  // Only the series that draw something count, through the same split the
  // layers are built from: a series whose x values its scale cannot place
  // draws no mark and is not read, which its layer has already said (#1904).
  const drawn = readDrawnRadialSeries(chart);
  if (drawn.length === 0)
    return;
  if (drawn.length > 1) {
    // Columns are the exception: their wedges are found by shape whatever
    // the series, and each series draws a layer of its own.
    const columns = polarColumnOwners(chart, drawn);
    if (columns) {
      stampPolarColumnSeries(svg, columns, stampPrefix);
      return;
    }
    console.warn(
      '[maidr/anychart] Highlighting is disabled for this radar / polar chart: '
      + `it draws ${drawn.length} series, whose marks AnyChart renders with a `
      + 'different symbol each and in layers of their own. Pass an explicit '
      + '`selectors` entry to override.',
    );
    return;
  }

  const { series, seriesIndex, spokeCount, drawnSpokes } = drawn[0];

  if (drawsPolarWedges(chart, series)) {
    // A row with no value draws no wedge. Its layer says so
    // (`domMapping.emptyPoints`, see {@link buildLineLayer}), and `RadarTrace`
    // pairs the wedges with the rows that draw one (#1916).
    stampPolarWedges(svg, drawnSpokes, stampPrefix, seriesIndex);
    return;
  }

  // A polygon or polyline with markers turned on is stamped by its markers,
  // below, as before. Without them its stroke is stamped, whatever its index:
  // the stroke has no marker shape to differ by.
  if (drawsPolarOutline(chart, series) && !drawsArcMarks(svg)) {
    const hasGap = readPlacedRadialRows(chart, series).placed.some(row => !isDrawnDatum(row));
    stampPolarOutline(svg, spokeCount, stampPrefix, seriesIndex, hasGap);
    return;
  }

  // AnyChart picks a series' marker by its index, drawn or not: measured on
  // 8.13.0, a line or marker series 1 drawn after a series 0 that drew
  // nothing has diamonds, which the arc lookup below cannot find.
  if (seriesIndex !== 0) {
    console.warn(
      '[maidr/anychart] Highlighting is disabled for this radar / polar chart: '
      + `the one series it draws is series ${seriesIndex}, whose markers `
      + 'AnyChart draws as a shape other than a circle. Pass an explicit '
      + '`selectors` entry to override.',
    );
    return;
  }

  // The pie's lookup, unchanged: the layer holding the most arc-drawn paths.
  // The arcs are the series' markers, on a radar and on a polar line, area or
  // marker series alike, and the legend's one-icon layers cannot outnumber
  // them.
  const markLayer = findArcMarkLayer(svg);
  if (!markLayer) {
    console.warn(
      '[maidr/anychart] Found no radar marks to highlight: this chart\'s SVG '
      + 'has AnyChart layers but none of them holds an arc-drawn path. '
      + 'Highlighting is disabled for this chart; enable markers on the series '
      + 'or pass an explicit `selectors` entry to override.',
    );
    return;
  }

  // Every mark is (re)stamped, so a second bind of the same chart finds the
  // marks a first bind stamped and stamps them again in the same order, as
  // the polar column's wedges are. Skipping them found none and warned that
  // highlighting was disabled while the first bind's stamps still worked.
  const candidates = queryMarks(markLayer, 'path[id^="ac_path_"]').filter(path =>
    hasArcCommand(path) && isFilledDataPath(path));

  // A row with no value draws no marker, so the marks are paired with the
  // rows that draw one.
  if (candidates.length !== drawnSpokes.length) {
    console.warn(
      `[maidr/anychart] Expected ${drawnSpokes.length} radar marks but found `
      + `${candidates.length} after filtering. Highlighting is disabled for `
      + 'this chart; pass an explicit `selectors` entry to override.',
    );
    return;
  }

  candidates.forEach((mark, i) => {
    mark.setAttribute(RADAR_ATTR, `${stampPrefix}${seriesIndex}-${drawnSpokes[i]}`);
  });
}

// ---------------------------------------------------------------------------
// Dumbbell attribute stamping
// ---------------------------------------------------------------------------

/**
 * Whether AnyChart draws a series: not when it was hidden with
 * `enabled(false)` or by a click on its legend item. A series that cannot
 * say is taken to be drawn.
 *
 * @param series - Any series
 * @returns False for a hidden series
 */
function isDrawnSeries(series: AnyChartSeries): boolean {
  try {
    return series.enabled?.() !== false;
  } catch {
    return true;
  }
}

/**
 * The chart's series of one AnyChart type, with their chart-wide indices.
 *
 * The same walk {@link collectWaterfallSeries} and {@link collectMosaicSeries}
 * make, over a set of type names rather than one — a diverging chart is drawn
 * from `bar` OR `column` series, and a chart may carry several range series.
 *
 * @param chart - The chart to inspect
 * @param types - The AnyChart series types to keep
 * @returns The matching series, in chart order
 */
function collectSeriesOfType(
  chart: AnyChartInstance,
  types: ReadonlySet<string>,
): Array<{ series: AnyChartSeries; index: number }> {
  const entries: Array<{ series: AnyChartSeries; index: number }> = [];
  let seriesCount = 0;
  try {
    seriesCount = chart.getSeriesCount();
  } catch {
    return entries;
  }

  for (let i = 0; i < seriesCount; i++) {
    const series = chart.getSeriesAt(i);
    if (!series)
      continue;
    try {
      if (types.has(series.seriesType()))
        entries.push({ series, index: i });
    } catch {
      // A series that cannot name its type is not one this reads.
    }
  }
  return entries;
}

/**
 * Whether a data row is one AnyChart draws a floating bar for.
 *
 * A row missing either end has no bar to draw, so it is dropped — and the
 * stamper counts rows through this same predicate for the reason
 * {@link isDrawnDatum} explains: counting raw rows instead would turn a chart
 * carrying one null into a warning and lose the highlight for all of it.
 */
function isDrawnPair(row: Record<string, unknown>): boolean {
  return Number.isFinite(Number(row.low)) && Number.isFinite(Number(row.high));
}

/**
 * Stamp `data-maidr-anychart-pair="<seriesIndex>-<pairIndex>"` on every
 * floating bar of an AnyChart range-column / range-bar series.
 *
 * AnyChart draws each pair as ONE filled path spanning its two ends, which is
 * also how `DumbbellTrace` resolves them: it asks for one element per row and
 * highlights the same one from both ends, because that is what the chart drew.
 *
 * The marimekko's lookup rather than the funnel's: a chart may carry several
 * range series, each rendering into a layer of its own, so the reading needs
 * every filled path at once and pairs them with the rows series-major — the
 * order AnyChart renders in, and the same assumption {@link stampBarAttributes}
 * makes for a multi-series bar chart.
 *
 * Nothing is stamped unless the counts agree exactly. `DumbbellTrace` drops the
 * highlight for the whole layer on any shortfall, so a partial stamp buys
 * nothing and leaves a DOM that looks like it worked — and the disagreement is
 * exactly what a chart mixing a range series with other filled marks produces,
 * where the extra paths this collects belong to another series entirely.
 *
 * On a chart with no range series this is a no-op.
 */
function stampDumbbellAttributes(
  chart: AnyChartInstance,
  svg: SVGElement,
  stampPrefix = '',
): void {
  const entries = collectSeriesOfType(chart, RANGE_SERIES_TYPES)
    .filter(({ series }) => isDrawnSeries(series));
  if (entries.length === 0)
    return;

  const drawn: Array<{ series: number; pair: number }> = [];
  entries.forEach(({ series, index }) => {
    extractRawRows(series)
      .filter(isDrawnPair)
      .forEach((_, pair) => drawn.push({ series: index, pair }));
  });
  if (drawn.length === 0)
    return;

  const candidates = collectPlotAreaDataPaths(svg).filter(
    // Idempotency — skip bars stamped on a prior bind.
    path => !path.hasAttribute(DUMBBELL_ATTR),
  );

  if (candidates.length !== drawn.length) {
    console.warn(
      `[maidr/anychart] Expected ${drawn.length} range bars but found `
      + `${candidates.length} after filtering. Highlighting is disabled for `
      + 'this chart; pass an explicit `selectors` entry to override.',
    );
    return;
  }

  candidates.forEach((bar, i) => {
    const { series, pair } = drawn[i];
    bar.setAttribute(DUMBBELL_ATTR, `${stampPrefix}${series}-${pair}`);
  });
}

// ---------------------------------------------------------------------------
// Choropleth region naming and attribute stamping
// ---------------------------------------------------------------------------

/** Whether a value is a plain object whose properties can be read by name. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The geo features of whatever geodata a map was bound to.
 *
 * AnyChart accepts both of the formats its own map files ship in, and they
 * nest their features differently: GeoJSON puts them in a flat `features`
 * array, TopoJSON in one `geometries` array per entry of `objects`. Both carry
 * the same per-feature `properties`, which is the only thing read here.
 *
 * @param geoData - Whatever `chart.geoData()` answered with
 * @returns Its features, or nothing when the shape is neither
 */
function collectGeoFeatures(geoData: unknown): Array<Record<string, unknown>> {
  if (!isRecord(geoData))
    return [];

  if (Array.isArray(geoData.features))
    return geoData.features.filter(isRecord);

  const features: Array<Record<string, unknown>> = [];
  if (isRecord(geoData.objects)) {
    for (const object of Object.values(geoData.objects)) {
      if (isRecord(object) && Array.isArray(object.geometries))
        features.push(...object.geometries.filter(isRecord));
    }
  }
  return features;
}

/**
 * What each region of a map's geodata is called, keyed by the id its rows are
 * matched on.
 *
 * A choropleth's rows carry an id and a value and nothing else — `'US.CA'`,
 * `42` — because the name belongs to the geodata rather than to the data. A
 * map read without this announces every region by a code, which is a reading
 * a listener cannot follow.
 *
 * @param chart - The map to read
 * @returns Region names by feature id, empty when the geodata says none
 */
function readRegionNames(chart: AnyChartInstance): Map<string, string> {
  const names = new Map<string, string>();

  let geoData: unknown;
  try {
    geoData = chart.geoData?.();
  } catch {
    return names;
  }

  // Which property the rows' `id` is matched against. AnyChart defaults to
  // `'id'` and a chart that renames it renames it for the lookup here too.
  let idField = 'id';
  try {
    idField = chart.geoIdField?.() || 'id';
  } catch {
    idField = 'id';
  }

  for (const feature of collectGeoFeatures(geoData)) {
    const properties = isRecord(feature.properties) ? feature.properties : {};
    const id = properties[idField] ?? feature.id ?? properties.id;
    const name = properties.name;
    if (id !== undefined && typeof name === 'string' && name.length > 0)
      names.set(String(id), name);
  }
  return names;
}

/**
 * The name the bound geo feature gives one region, when the build exposes it.
 *
 * The direct route, and the one that needs no id matching: a map series' point
 * hands back the properties of the feature it was drawn onto. Older builds do
 * not offer it, and the caller then falls back to the geodata lookup.
 *
 * @param series - The choropleth series
 * @param index - The row's own index within the series
 * @returns The feature's name, or `undefined`
 */
function readFeatureName(
  series: AnyChartSeries,
  index: number,
): string | undefined {
  try {
    const properties = series.getPoint(index)?.getFeatureProp?.();
    const name = isRecord(properties) ? properties.name : undefined;
    return typeof name === 'string' && name.length > 0 ? name : undefined;
  } catch {
    return undefined;
  }
}

/**
 * What one region of a choropleth is announced as.
 *
 * In falling order of how much the chart itself says: the bound feature's own
 * name, the same name looked up in the geodata by id, whatever the row called
 * itself, and finally the bare id. The last is a poor name but a true one —
 * every alternative would be a region the map does not contain.
 *
 * @param series - The choropleth series the row belongs to
 * @param row - The row
 * @param names - Region names by feature id, from {@link readRegionNames}
 * @returns The region's name
 */
function regionNameOf(
  series: AnyChartSeries,
  row: Record<string, unknown>,
  names: Map<string, string>,
): string {
  const fromFeature = readFeatureName(series, asNumber(row._index, -1));
  if (fromFeature)
    return fromFeature;

  const id = row.id === undefined ? undefined : String(row.id);
  const fromGeoData = id === undefined ? undefined : names.get(id);
  if (fromGeoData)
    return fromGeoData;

  const own = asString(row.name ?? row.x);
  if (own.length > 0)
    return own;

  return id ?? asString(row._index);
}

/** A rectangle in the coordinates the stage draws its shapes in. */
interface RegionBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * How far apart two measurements of one drawn shape may be and still be the
 * same shape: a region's own box against the bounds AnyChart reports for its
 * feature, or one gantt bar's left edge against another's.
 *
 * A region's two readings are the same rectangle read twice — the chart
 * computed the bounds and then drew the path from them — so the tolerance
 * covers rounding rather than disagreement, and staying tight is what keeps
 * two adjacent regions from both answering to one set of bounds.
 */
const DRAWN_BOX_TOLERANCE_PX = 1.5;

/**
 * The bounds AnyChart reports for the feature one row was matched to.
 *
 * @param series - The choropleth series
 * @param index - The row's own index within the series
 * @returns The feature's drawn box, or `undefined` when the build has none
 */
function readFeatureBox(
  series: AnyChartSeries,
  index: number,
): RegionBox | undefined {
  let bounds: unknown;
  try {
    bounds = series.getPoint(index)?.getFeatureBounds?.();
  } catch {
    return undefined;
  }
  if (!isRecord(bounds))
    return undefined;

  const box = {
    left: Number(bounds.left),
    top: Number(bounds.top),
    width: Number(bounds.width),
    height: Number(bounds.height),
  };
  const finite = Object.values(box).every(Number.isFinite);
  return finite && box.width > 0 && box.height > 0 ? box : undefined;
}

/** The box a rendered shape occupies, when it can be measured. */
function readDrawnBox(element: SVGElement): RegionBox | undefined {
  let bbox: DOMRect | null = null;
  try {
    bbox = (element as unknown as SVGGraphicsElement).getBBox?.() ?? null;
  } catch {
    bbox = null;
  }
  if (!bbox || bbox.width <= 0 || bbox.height <= 0)
    return undefined;
  return { left: bbox.x, top: bbox.y, width: bbox.width, height: bbox.height };
}

/** Whether two boxes are the same rectangle read twice. */
function boxesMatch(a: RegionBox, b: RegionBox): boolean {
  return Math.abs(a.left - b.left) <= DRAWN_BOX_TOLERANCE_PX
    && Math.abs(a.top - b.top) <= DRAWN_BOX_TOLERANCE_PX
    && Math.abs(a.width - b.width) <= DRAWN_BOX_TOLERANCE_PX
    && Math.abs(a.height - b.height) <= DRAWN_BOX_TOLERANCE_PX;
}

/**
 * Stamp `data-maidr-anychart-region="<seriesIndex>-<regionIndex>"` on the path
 * a map drew for each region the data names.
 *
 * Every other stamper in this file pairs a datum with a shape by counting DOM
 * order, and a map is the family where that cannot work: AnyChart paints every
 * feature of the bound geodata — all fifty states for a table naming three —
 * in the geodata's order rather than the data's, and the paths carry no id. A
 * count would put California's highlight on Alabama's shape.
 *
 * Each region is therefore *located* instead. AnyChart reports the drawn
 * bounds of the feature a row was matched to, and the path it drew from them
 * has exactly that box, so a region is the shape whose own box is the one the
 * chart said it would be. A region matching no shape, or more than one, is a
 * region this cannot place: nothing is stamped for the whole chart then, for
 * the reason {@link stampWordCloudAttributes} gives — a half-stamped map costs
 * the same highlight while looking, in the DOM, like it worked.
 *
 * On a chart with no choropleth series this is a no-op.
 */
function stampChoroplethAttributes(
  chart: AnyChartInstance,
  svg: SVGElement,
  stampPrefix = '',
): void {
  const entries = collectSeriesOfType(chart, CHOROPLETH_SERIES_TYPES);
  if (entries.length === 0)
    return;

  const regions: Array<{ series: number; region: number; box: RegionBox }> = [];
  for (const { series, index } of entries) {
    const rows = extractRawRows(series).filter(isDrawnDatum);
    for (const [region, row] of rows.entries()) {
      const box = readFeatureBox(series, asNumber(row._index, -1));
      if (!box) {
        console.warn(
          '[maidr/anychart] Highlighting is disabled for this map: AnyChart '
          + `reports no drawn bounds for the region at index ${region} of `
          + `series ${index}, and the regions of a map cannot be paired with `
          + 'its paths by position. Pass an explicit `selectors` entry to '
          + 'override.',
        );
        return;
      }
      regions.push({ series: index, region, box });
    }
  }
  if (regions.length === 0)
    return;

  const candidates = collectFilledDataPaths(svg).filter(
    // Idempotency — skip regions stamped on a prior bind.
    path => !path.hasAttribute(CHOROPLETH_ATTR),
  );

  const matched: SVGElement[] = [];
  const taken = new Set<SVGElement>();
  for (const { box } of regions) {
    const hits = candidates.filter((path) => {
      const drawn = readDrawnBox(path);
      return drawn !== undefined && boxesMatch(drawn, box);
    });
    if (hits.length !== 1 || taken.has(hits[0])) {
      console.warn(
        `[maidr/anychart] Expected exactly one drawn shape at the bounds `
        + `AnyChart reports for a region but found ${hits.length}. `
        + 'Highlighting is disabled for this map; pass an explicit '
        + '`selectors` entry to override.',
      );
      return;
    }
    taken.add(hits[0]);
    matched.push(hits[0]);
  }

  matched.forEach((path, i) => {
    const { series, region } = regions[i];
    path.setAttribute(CHOROPLETH_ATTR, `${stampPrefix}${series}-${region}`);
  });
}

// ---------------------------------------------------------------------------
// Gantt task tree, axis scale and attribute stamping
// ---------------------------------------------------------------------------

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;

/**
 * The zone AnyChart formats dates in, as `anychart.format.outputTimezone()`
 * holds it: minutes behind UTC, counted as `Date.prototype.getTimezoneOffset()`
 * counts them. Measured on AnyChart 8.13, `outputTimezone(-180)` shows UTC
 * midnight as 03:00 and `outputTimezone(300)` as 19:00 the day before.
 *
 * @returns The offset, or 0 (UTC, AnyChart's default) when the page's
 *   `anychart` global sets none or cannot be read
 */
function readOutputTimezoneOffset(): number {
  try {
    const offset = (globalThis as {
      anychart?: { format?: { outputTimezone?: () => unknown } };
    }).anychart?.format?.outputTimezone?.();
    return typeof offset === 'number' && Number.isFinite(offset) ? offset : 0;
  } catch {
    return 0;
  }
}

/**
 * The widest span a schedule may cover and still be read in hours. Two days —
 * past that an hour is too fine to compare tasks by, and below it a day is too
 * coarse to distinguish them at all.
 */
const GANTT_HOURLY_MAX_SPAN = 2 * MS_PER_DAY;

/** One interval of a schedule, before the axis unit has been decided. */
interface GanttSpan {
  /** When it begins, in milliseconds since the epoch. */
  start: number;
  /** When it ends. Equal to {@link GanttSpan.start} for a milestone. */
  end: number;
  /** What the interval is called, when the lane does not already name it. */
  label?: string;
}

/** One row of a schedule: a task or a resource, and the work booked on it. */
interface GanttLane {
  name: string;
  spans: GanttSpan[];
}

/** How a schedule's milliseconds are turned into the axis a reader hears. */
interface GanttScale {
  /** Milliseconds per axis unit. */
  perUnit: number;
  /** What one unit is called. */
  unit: string;
}

/**
 * The tree behind a chart whose data is a hierarchy rather than a table.
 *
 * A gantt's schedule and a sunburst's rings are the two: `chart.data()`
 * answers with an `anychart.data.Tree` on both and with a flat data view on
 * every other chart-level type, and the two share no method. So this is also
 * the structural half of each detection — a chart naming itself a gantt or a
 * sunburst with no tree behind it has not been given its data, and binding it
 * would announce a schedule with no work in it, or a hierarchy with no nodes.
 *
 * @param chart - The chart to ask
 * @returns Its tree, or `null` when it has none
 */
function readChartTree(chart: AnyChartInstance): AnyChartTree | null {
  let data: AnyChartDataView | AnyChartTree | AnyChartGraphData | undefined;
  try {
    data = chart.data?.();
  } catch {
    return null;
  }
  if (
    data
    && 'numChildren' in data
    && typeof data.numChildren === 'function'
    && typeof data.getChildAt === 'function'
  ) {
    return data;
  }
  return null;
}

/**
 * One date off a task, as milliseconds since the epoch.
 *
 * A gantt's axis is a date-time scale whatever the author wrote against it:
 * AnyChart accepts a `Date`, an ISO string and a bare timestamp for the same
 * field and draws all three at the same instant, so all three are read as one
 * here.
 *
 * @param value - Whatever the tree item held
 * @returns The instant, or `NaN` when the value names none
 */
function toTimestamp(value: unknown): number {
  if (value instanceof Date)
    return value.getTime();
  if (typeof value === 'number')
    return Number.isFinite(value) ? value : Number.NaN;
  if (typeof value === 'string') {
    const asNumeric = Number(value);
    return Number.isFinite(asNumeric) ? asNumeric : Date.parse(value);
  }
  return Number.NaN;
}

/**
 * One of a task's own dates, falling back to the one the chart worked out.
 *
 * A parent task states no dates: AnyChart derives them from its children and
 * keeps the answer in the item's meta as `autoStart` / `autoEnd`. Reading only
 * the authored field would leave every summary row of a project chart empty.
 *
 * @param item - The tree item to read
 * @param field - The authored field name
 * @param derived - The meta key AnyChart computes it into
 * @returns The instant, or `NaN` when neither is set
 */
function readTaskDate(
  item: AnyChartTreeItem,
  field: string,
  derived: string,
): number {
  let own: unknown;
  try {
    own = item.get(field);
  } catch {
    own = undefined;
  }
  const authored = toTimestamp(own);
  if (Number.isFinite(authored))
    return authored;

  try {
    return toTimestamp(item.meta?.(derived));
  } catch {
    return Number.NaN;
  }
}

/**
 * The intervals booked on one row of a schedule.
 *
 * A resource chart puts several on a row — that is what its `periods` array
 * is for, and it is the case {@link GanttData}'s nested shape exists to carry.
 * A project chart puts at most one there. A task with a start and no end is a
 * milestone: AnyChart draws it as a diamond at an instant, so it is emitted as
 * the zero-length interval it is rather than dropped.
 *
 * @param item - The tree item to read
 * @returns Its intervals, in the order the row holds them
 */
function readTaskSpans(item: AnyChartTreeItem): GanttSpan[] {
  let periods: unknown;
  try {
    periods = item.get('periods');
  } catch {
    periods = undefined;
  }

  if (Array.isArray(periods)) {
    const spans: GanttSpan[] = [];
    for (const period of periods) {
      if (!isRecord(period))
        continue;
      const start = toTimestamp(period.start);
      if (!Number.isFinite(start))
        continue;
      const end = toTimestamp(period.end);
      const label = asString(period.name ?? period.id);
      spans.push({
        start,
        end: Number.isFinite(end) ? end : start,
        ...(label ? { label } : {}),
      });
    }
    return spans;
  }

  const start = readTaskDate(item, 'actualStart', 'autoStart');
  if (!Number.isFinite(start))
    return [];
  const end = readTaskDate(item, 'actualEnd', 'autoEnd');
  return [{ start, end: Number.isFinite(end) ? end : start }];
}

/**
 * Flatten a gantt's task tree into one lane per row, in draw order.
 *
 * Depth-first, parents before their children, which is the order the chart
 * stacks its rows in. A parent is a lane of its own rather than a heading: it
 * carries the span AnyChart derived for it, and a reader arrowing down the
 * lanes meets it exactly where the chart draws it.
 *
 * @param tree - The chart's task tree
 * @returns Its lanes, in row order
 */
function collectGanttLanes(tree: AnyChartTree): GanttLane[] {
  const lanes: GanttLane[] = [];

  const visit = (item: AnyChartTreeItem): void => {
    const name = asString(item.get('name') ?? item.get('id'))
      || `Lane ${lanes.length + 1}`;
    lanes.push({ name, spans: readTaskSpans(item) });

    let children = 0;
    try {
      children = item.numChildren?.() ?? 0;
    } catch {
      children = 0;
    }
    for (let i = 0; i < children; i++) {
      const child = item.getChildAt?.(i);
      if (child)
        visit(child);
    }
  };

  let rows = 0;
  try {
    rows = tree.numChildren();
  } catch {
    return lanes;
  }
  for (let i = 0; i < rows; i++) {
    const child = tree.getChildAt(i);
    if (child)
      visit(child);
  }
  return lanes;
}

/**
 * What one unit of a schedule's axis is, and how many milliseconds it holds.
 *
 * The length of an interval is the fact a gantt exists to carry, and MAIDR
 * announces it as a bare number with {@link GanttData.unit} after it. Left in
 * milliseconds every task in a project would be announced as an unreadable
 * nine-digit figure, so the axis is restated in the unit its own span calls
 * for. The unit is READ rather than guessed: AnyChart's gantt timeline is a
 * date-time scale, so what the tree holds is instants, and saying so is not
 * an inference about the data.
 *
 * @param lanes - The schedule's lanes
 * @returns The unit its axis reads in
 */
function resolveGanttScale(lanes: GanttLane[]): GanttScale {
  const instants = lanes.flatMap(lane =>
    lane.spans.flatMap(span => [span.start, span.end]));
  const span = instants.length > 0
    ? Math.max(...instants) - Math.min(...instants)
    : 0;
  return span <= GANTT_HOURLY_MAX_SPAN
    ? { perUnit: MS_PER_HOUR, unit: 'hours' }
    : { perUnit: MS_PER_DAY, unit: 'days' };
}

/**
 * Stamp `data-maidr-anychart-task-bar="<laneIndex>-<intervalIndex>"` on every
 * bar of a gantt chart.
 *
 * A gantt renders as a split widget — a data grid on the left, a timeline on
 * the right — sharing one SVG, and its bars have no counterpart among the
 * cartesian mark families: no series drew them, so no series-scoped lookup
 * finds them. What is left is the count, and a gantt offers more filled shapes
 * than any other chart here: the row stripes behind both halves, the header,
 * the progress fill inside a bar that has one.
 *
 * So the schedule's own interval count is what picks them out. When the whole
 * SVG holds exactly that many filled paths they are the bars; otherwise the
 * search narrows to the LAYER holding exactly that many, since AnyChart draws
 * each family into a layer of its own — once the progress fills, which share
 * the bars' layer, are set aside (see {@link withoutProgressFills}). Two layers
 * answering to the same count — the stripes behind a one-interval-per-row
 * project chart are exactly that — are separated by the one property a
 * schedule has and a background does not: its bars begin and end in different
 * places. Anything still ambiguous is left unstamped and said out loud,
 * because a bar highlighted for the wrong task is worse than none at all.
 *
 * On any other chart type this is a no-op.
 */
/**
 * Stamp `data-maidr-anychart-pack-node="<index>"` on every circle of an
 * AnyChart circle packing.
 *
 * The circles are paired with the nodes by position, in the order
 * {@link collectPackLayout} puts them -- and then that pairing is CHECKED
 * against the drawing rather than trusted. A packing sizes a circle by the
 * square root of its magnitude, so within one parent's children the ratio
 * `r / sqrt(total)` is a single constant; if the pairing is right that holds,
 * and if the layout ever ordered its siblings differently it would not.
 *
 * That is the difference between this and reading the order off the library's
 * documentation: a change in AnyChart's packing would make the chart fall
 * back to no highlight rather than silently outline the wrong circle.
 *
 * On any other chart type this is a no-op.
 *
 * @param chart       - The chart being bound
 * @param svg         - Its rendered `<svg>` root
 * @param stampPrefix - Panel token prefix, in multi-panel mode
 */
function stampPackAttributes(
  chart: AnyChartInstance,
  svg: SVGElement,
  stampPrefix = '',
): void {
  if (!isCirclePackingChart(chart))
    return;

  const tree = readChartTree(chart);
  if (!tree)
    return;

  const layout = collectPackLayout(tree);
  if (!layout)
    return;

  const circles = queryMarks(svg, 'circle')
    .filter(circle => Number.isFinite(readCircleRadius(circle)));

  if (circles.length !== layout.nodes.length || !packRadiiAgree(layout, circles)) {
    console.warn(
      `[maidr/anychart] Could not match this circle packing's `
      + `${layout.nodes.length} nodes to the ${circles.length} circles its SVG `
      + 'holds. Highlighting is disabled for this chart; pass an explicit '
      + '`selectors` entry to override.',
    );
    return;
  }

  circles.forEach((circle, i) => {
    circle.setAttribute(PACK_ATTR, `${stampPrefix}${i}`);
  });
}

/**
 * One circle's radius, as the drawing states it.
 *
 * @param circle - The `<circle>` to measure
 * @returns Its radius, or `NaN` where it carries none
 */
function readCircleRadius(circle: SVGElement): number {
  const raw = circle.getAttribute('r');
  if (raw === null)
    return Number.NaN;
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) && value > 0 ? value : Number.NaN;
}

/**
 * Whether the circles are sized the way the paired nodes' magnitudes say.
 *
 * Asked per parent, because a packing rescales each nesting level to fit
 * inside its own circle: `r / sqrt(total)` is constant among one parent's
 * children and differs between parents. A parent with a single child states
 * nothing -- one ratio is always constant with itself -- so those pass, and
 * what they would have caught is caught by the parent above.
 *
 * @param layout  - The hierarchy in the order the circles were paired with
 * @param circles - The drawn circles, in document order
 * @returns Whether every sibling group agrees with its circles
 */
function packRadiiAgree(layout: PackLayout, circles: SVGElement[]): boolean {
  const groups = new Map<number, number[]>();
  layout.parents.forEach((parent, index) => {
    const group = groups.get(parent);
    if (group)
      group.push(index);
    else
      groups.set(parent, [index]);
  });

  for (const group of groups.values()) {
    let expected: number | null = null;
    for (const index of group) {
      // Always positive: {@link collectPackLayout} drops a subtree with no
      // magnitude, because the packing draws no circle for one.
      const total = layout.totals[index];
      const ratio = readCircleRadius(circles[index]) / Math.sqrt(total);
      if (!Number.isFinite(ratio))
        return false;
      if (expected === null) {
        expected = ratio;
        continue;
      }
      if (Math.abs(ratio - expected) > expected * PACK_RADIUS_TOLERANCE)
        return false;
    }
  }

  return true;
}

/**
 * Stamp `data-maidr-anychart-sunburst-node="<index>"` on every arc of an
 * AnyChart sunburst.
 *
 * The arcs sit in one layer group, one per node, in the hierarchy's depth-first
 * order -- so pairing them off with {@link collectHierarchyNodes}'s output by
 * position is the drawing's own order rather than an assumption about it.
 *
 * The chart's backdrop is a filled path too, and it sits in a layer of its
 * own, which is what {@link resolveHierarchyArcs} uses to tell the two apart:
 * the arcs are the group holding exactly as many shapes as the tree has nodes.
 * A chart where no group matches -- or where more than one does, so that which
 * group is the arcs is not something the SVG says -- is left unstamped and
 * says so, rather than outlining whatever happened to be in the right place.
 *
 * On any other chart type this is a no-op.
 *
 * @param chart       - The chart being bound
 * @param svg         - Its rendered `<svg>` root
 * @param stampPrefix - Panel token prefix, in multi-panel mode
 */
function stampSunburstAttributes(
  chart: AnyChartInstance,
  svg: SVGElement,
  stampPrefix = '',
): void {
  if (!isSunburstChart(chart))
    return;

  const tree = readChartTree(chart);
  if (!tree)
    return;

  const nodes = collectHierarchyNodes(tree);
  if (nodes.length === 0)
    return;

  // Not filtered for arcs stamped on a prior bind, the way the gantt bars
  // are: a second bind resolves the same group and writes the same values,
  // and `setAttribute` with the value already there changes nothing. Skipping
  // them would instead leave one shape to resolve against five nodes, and the
  // rebind would warn that it could not find arcs it had already stamped.
  const candidates = collectFilledDataPaths(svg);

  const arcs = resolveHierarchyArcs(candidates, nodes.length);
  if (!arcs) {
    console.warn(
      `[maidr/anychart] Could not tell this sunburst's ${nodes.length} arcs `
      + `apart from the ${candidates.length} filled shapes its SVG holds. `
      + 'Highlighting is disabled for this chart; pass an explicit '
      + '`selectors` entry to override.',
    );
    return;
  }

  arcs.forEach((arc, i) => {
    arc.setAttribute(SUNBURST_ATTR, `${stampPrefix}${i}`);
  });
}

/**
 * Pick a hierarchy's arcs out of a chart's filled shapes.
 *
 * @param candidates - Every filled path the SVG holds
 * @param expected   - How many nodes the hierarchy has
 * @returns The arcs, in document order, or `null` when they cannot be told
 * apart from the rest of the chart
 */
function resolveHierarchyArcs(
  candidates: SVGElement[],
  expected: number,
): SVGElement[] | null {
  if (candidates.length === expected)
    return candidates;

  const byLayer = new Map<Element, SVGElement[]>();
  for (const candidate of candidates) {
    const layer = candidate.closest('g[id^="ac_layer_"]');
    if (!layer)
      continue;
    const group = byLayer.get(layer);
    if (group)
      group.push(candidate);
    else
      byLayer.set(layer, [candidate]);
  }

  const matching = Array.from(byLayer.values()).filter(
    group => group.length === expected,
  );
  return matching.length === 1 ? matching[0] : null;
}

function stampGanttAttributes(
  chart: AnyChartInstance,
  svg: SVGElement,
  stampPrefix = '',
): void {
  if (!isGanttChart(chart))
    return;

  const tree = readChartTree(chart);
  if (!tree)
    return;

  const drawn: Array<{ lane: number; interval: number }> = [];
  collectGanttLanes(tree).forEach((lane, index) => {
    lane.spans.forEach((_, interval) => drawn.push({ lane: index, interval }));
  });
  if (drawn.length === 0)
    return;

  const candidates = collectFilledDataPaths(svg).filter(
    // Idempotency — skip bars stamped on a prior bind.
    path => !path.hasAttribute(GANTT_ATTR),
  );

  const bars = resolveGanttBars(candidates, drawn.length);
  if (!bars) {
    console.warn(
      `[maidr/anychart] Could not tell this gantt's ${drawn.length} task bars `
      + `apart from the ${candidates.length} filled shapes its SVG holds. `
      + 'Highlighting is disabled for this chart; pass an explicit '
      + '`selectors` entry to override.',
    );
    return;
  }

  bars.forEach((bar, i) => {
    const { lane, interval } = drawn[i];
    bar.setAttribute(GANTT_ATTR, `${stampPrefix}${lane}-${interval}`);
  });
}

/**
 * Pick the schedule's task bars out of a gantt's filled shapes.
 *
 * @param candidates - Every filled path the SVG holds
 * @param expected - How many intervals the schedule emitted
 * @returns The bars, in document order, or `null` when they cannot be told
 * apart from the rest of the chart
 */
function resolveGanttBars(
  candidates: SVGElement[],
  expected: number,
): SVGElement[] | null {
  if (candidates.length === expected)
    return candidates;

  const byLayer = new Map<Element, SVGElement[]>();
  for (const candidate of candidates) {
    const layer = candidate.closest('g[id^="ac_layer_"]');
    if (!layer)
      continue;
    const group = byLayer.get(layer);
    if (group)
      group.push(candidate);
    else
      byLayer.set(layer, [candidate]);
  }

  // Only a layer holding more shapes than there are intervals can be the bars
  // with their progress fills; one holding as many or fewer is taken as it is.
  const matching = Array.from(
    byLayer.values(),
    group => (group.length > expected ? withoutProgressFills(group) : group),
  ).filter(group => group.length === expected);
  if (matching.length === 1)
    return matching[0];
  if (matching.length === 0)
    return null;

  // Several layers hold the right number of shapes. A schedule's bars start
  // and end in different places; a column of row backgrounds is one rectangle
  // repeated down the chart, and that is the difference.
  const varied = matching.filter(hasVaryingSpans);
  return varied.length === 1 ? varied[0] : null;
}

/**
 * A layer's shapes, leaving out the progress fills drawn over its bars.
 *
 * AnyChart draws a task's progress as a second filled bar over the task's own,
 * from the task's start, into the same layer and after every bar of it.
 * Measured on AnyChart 8.13, a progress of 0% is a bar of no width at the
 * task's start, 50% covers half the task bar and 100% all of it, so a fill
 * starts where an earlier shape of its layer starts and lies within it. Counted
 * as bars, the fills put a schedule with a summary row and a milestone at eight
 * shapes for five intervals, and the whole chart lost its highlight.
 *
 * A shape inside another that does not start where it does, such as a short
 * booking drawn over a long one in a resource's row, is kept, and so is a shape
 * that cannot be measured, since nothing says it is a fill.
 *
 * @param group - One layer's filled shapes, in document order
 * @returns The same shapes without the fills
 */
function withoutProgressFills(group: SVGElement[]): SVGElement[] {
  const boxes = group.map(readShapeBox);
  return group.filter((_, j) => {
    const inner = boxes[j];
    return inner === undefined || !boxes.slice(0, j).some(
      outer => outer !== undefined && isProgressFillOf(inner, outer),
    );
  });
}

/**
 * The box a rendered shape occupies, including one of no width or height —
 * the progress fill of a task with no progress is one.
 */
function readShapeBox(element: SVGElement): RegionBox | undefined {
  let bbox: DOMRect | null = null;
  try {
    bbox = (element as unknown as SVGGraphicsElement).getBBox?.() ?? null;
  } catch {
    bbox = null;
  }
  if (!bbox)
    return undefined;
  const { x, y, width, height } = bbox;
  if (![x, y, width, height].every(Number.isFinite) || width < 0 || height < 0)
    return undefined;
  return { left: x, top: y, width, height };
}

/**
 * Whether one box is drawn as another's progress: from the same left edge and
 * within it, give or take rounding.
 */
function isProgressFillOf(inner: RegionBox, outer: RegionBox): boolean {
  const slack = DRAWN_BOX_TOLERANCE_PX;
  return Math.abs(inner.left - outer.left) <= slack
    && inner.top >= outer.top - slack
    && inner.left + inner.width <= outer.left + outer.width + slack
    && inner.top + inner.height <= outer.top + outer.height + slack;
}

/**
 * Whether a group of shapes sits at more than one position and width.
 *
 * A shape that cannot be measured answers no rather than yes: this separates
 * a schedule from a backdrop, and a group it cannot see is a group it cannot
 * vouch for.
 *
 * @param group - The shapes to measure
 * @returns True when they do not all share one left edge and one width
 */
function hasVaryingSpans(group: SVGElement[]): boolean {
  const boxes: RegionBox[] = [];
  for (const shape of group) {
    const box = readDrawnBox(shape);
    if (!box)
      return false;
    boxes.push(box);
  }
  const [first] = boxes;
  if (!first)
    return false;
  return boxes.some(
    box => Math.abs(box.left - first.left) > DRAWN_BOX_TOLERANCE_PX
      || Math.abs(box.width - first.width) > DRAWN_BOX_TOLERANCE_PX,
  );
}

// ---------------------------------------------------------------------------
// Layer builders – one per MAIDR trace type
// ---------------------------------------------------------------------------

function buildBarLayer(
  series: AnyChartSeries,
  seriesIndex: number,
  selectors: string | string[] | undefined,
  invertedCategories = false,
  panel?: PanelContext,
  horizontal = false,
): MaidrLayer {
  const rows = extractRawRows(series);
  // The bar family carries its magnitude on `x` when the layer is horizontal,
  // which is the half of `MaidrLayer.orientation`'s contract that is not
  // cosmetic: declaring the key over AnyChart's own arrangement would hand
  // `BarTrace` a category name where it expects a number, and every bar would
  // go silent (#950 warns about exactly that payload).
  const data: BarPoint[] = rows.map((r) => {
    const category = asString(r.x ?? r.name ?? r._index);
    // `NaN` rather than `null` for a gap: `BarPoint` declares a number, and
    // `BarTrace` reads either as missing. The JSON the chart is bound with
    // writes it as `null`.
    const magnitude = readMagnitude(r) ?? Number.NaN;
    return horizontal
      ? { x: magnitude, y: category }
      : { x: category, y: magnitude };
  });
  const orientation = horizontal ? { orientation: Orientation.HORIZONTAL } : {};

  // An inverted scale draws the categories from the far end while the marks
  // stay in data order, so both the reading and the selectors turn round
  // together -- reversing one alone announces a bar and outlines another
  // (#1021, and #988 / #1000 before it).
  if (invertedCategories && data.length > 0) {
    // One selector per bar, and `BarTrace` outlines none of them when one of
    // them names no element -- as a gap's does, since it draws no bar.
    if (rows.some(row => readMagnitude(row) === null)) {
      console.warn(
        `[maidr/anychart] Highlighting is disabled for series ${seriesIndex}: `
        + 'its category axis is inverted and a row with no value draws no bar, '
        + 'so the bars cannot be named in the order they are drawn.',
      );
    }
    data.reverse();
    return {
      id: String(seriesIndex),
      type: TraceType.BAR,
      ...orientation,
      selectors: barSelectorsInDrawnOrder(seriesIndex, data.length, panel),
      data,
    };
  }

  return {
    id: String(seriesIndex),
    type: TraceType.BAR,
    ...orientation,
    ...(selectors ? { selectors } : {}),
    data,
  };
}

/**
 * Build a DOT or LOLLIPOP layer from an AnyChart `marker` / `stick` series.
 *
 * The points are a bar's, unchanged: `BarTrace` serves all three, because a
 * reader navigates one category and one magnitude whichever mark the chart
 * draws — a bar, a point, or a point on a stem. What the type buys is an
 * announcement that names the chart the author drew.
 *
 * @param series - The AnyChart series to convert
 * @param seriesIndex - Index of the series within its chart, used as the layer id
 * @param variant - {@link TraceType.DOT} or {@link TraceType.LOLLIPOP}
 * @param selectors - CSS selectors for highlighting, when resolvable
 * @returns The MAIDR dot / lollipop layer
 */
function buildDotLayer(
  series: AnyChartSeries,
  seriesIndex: number,
  variant: TraceType.DOT | TraceType.LOLLIPOP,
  selectors: string | string[] | undefined,
  horizontal = false,
): MaidrLayer {
  return {
    ...buildBarLayer(series, seriesIndex, selectors, false, undefined, horizontal),
    type: variant,
  };
}

/**
 * Build a DUMBBELL layer from an AnyChart `range-column` / `range-bar` series.
 *
 * The two ends are named `Low` and `High` — AnyChart's own names for the two
 * fields the row carries. `DumbbellTrace` announces the end the cursor is on,
 * and its own fallback is "start" / "end", which on a range series says less
 * than the chart already knows. Nothing better is available: AnyChart draws
 * one bar from the smaller value to the larger and never records what the pair
 * is a comparison OF, so a chart of life expectancy in 1990 against 2020
 * cannot name its years here. `options.axes` cannot supply them either; a
 * caller who has the names post-processes the emitted layer.
 *
 * A row missing either end is dropped: AnyChart draws no bar for one, and
 * keeping it would slide every later row's highlight onto its neighbour.
 *
 * @param series - The AnyChart series to convert
 * @param seriesIndex - Index of the series within its chart, used as the layer id
 * @param selectors - CSS selectors for highlighting, when resolvable
 * @returns The MAIDR dumbbell layer
 */
function buildDumbbellLayer(
  series: AnyChartSeries,
  seriesIndex: number,
  selectors: string | string[] | undefined,
  horizontal = false,
): MaidrLayer {
  const points: DumbbellPoint[] = extractRawRows(series)
    .filter(isDrawnPair)
    .map(r => ({
      x: r.x !== undefined ? (typeof r.x === 'number' ? r.x : String(r.x)) : asNumber(r._index),
      start: asNumber(r.low),
      end: asNumber(r.high),
    }));
  const data: DumbbellData = { points, startLabel: 'Low', endLabel: 'High' };
  return {
    id: String(seriesIndex),
    type: TraceType.DUMBBELL,
    // A range series keeps its `x` and its two ends whichever way it is drawn
    // -- `DumbbellData` has no pair to exchange. What the key changes is which
    // axis names the subject and where each end is panned to.
    ...(horizontal ? { orientation: Orientation.HORIZONTAL } : {}),
    ...(selectors ? { selectors } : {}),
    data,
  };
}

function buildLineLayer(
  series: AnyChartSeries,
  seriesIndex: number,
  selectors: string | string[] | undefined,
  invertedCategories = false,
  rows: Array<Record<string, unknown>> = extractRawRows(series),
): MaidrLayer {
  const written: LinePoint[] = rows.map(r => ({
    x: r.x !== undefined ? (typeof r.x === 'number' ? r.x : String(r.x)) : asNumber(r._index),
    y: readMagnitude(r),
  }));
  // An inverted scale draws the series from its far end while AnyChart goes on
  // stamping its markers in data order, so the written order announces the
  // chart as its own mirror image (#1035). A line has no per-point selector to
  // permute the way a bar does -- one prefix names every marker of the series
  // -- so the layer declares the direction and `LineTrace` reverses the
  // elements it resolved (#1007).
  const points = invertedCategories ? [...written].reverse() : written;
  const data: LinePoint[][] = [points];
  // A row with no value draws no marker, nor a polar column's wedge, so the
  // marks the stampers name are those of the other rows (#1916). Said only
  // where there is such a row, so every other layer is emitted as before.
  const domMapping: NonNullable<MaidrLayer['domMapping']> = {
    ...(invertedCategories ? { pointOrder: 'reverse' as const } : {}),
    ...(points.some(point => point.y === null) ? { emptyPoints: 'omitted' as const } : {}),
  };
  return {
    id: String(seriesIndex),
    type: TraceType.LINE,
    ...(selectors ? { selectors } : {}),
    ...(Object.keys(domMapping).length > 0 ? { domMapping } : {}),
    data,
  };
}

/**
 * Build a step layer from an AnyChart `step-line` / `step-area` series.
 *
 * The point shape is identical to a line series — AnyChart varies only how the
 * segments are drawn. `stepDirection` is deliberately not emitted: AnyChart
 * exposes it as a per-series setting that the raw series rows do not carry, so
 * claiming a direction here would be a guess.
 * @param series - The AnyChart series to convert
 * @param seriesIndex - Index of the series within its chart, used as the layer id
 * @param selectors - CSS selectors for highlighting, when resolvable
 * @returns The MAIDR step layer
 */
function buildStepLayer(
  series: AnyChartSeries,
  seriesIndex: number,
  selectors: string | string[] | undefined,
  invertedCategories = false,
): MaidrLayer {
  return {
    ...buildLineLayer(series, seriesIndex, selectors, invertedCategories),
    type: TraceType.STEP,
  };
}

/**
 * Build an AREA layer from an AnyChart `area` / `spline-area` series.
 *
 * `AreaTrace` extends `LineTrace` and reads the same `LinePoint[][]`, so the
 * points are the line's unchanged — what the type buys is an announcement that
 * says "area chart" rather than "line chart". The stacked variants are not
 * built here: they are a property of the chart's y scale rather than of any
 * one series, and stacking is only meaningful across the whole set of them.
 * See {@link buildStackedAreaLayer}.
 *
 * @param series - The AnyChart series to convert
 * @param seriesIndex - Index of the series within its chart, used as the layer id
 * @param selectors - CSS selectors for highlighting, when resolvable
 * @returns The MAIDR area layer
 */
function buildAreaLayer(
  series: AnyChartSeries,
  seriesIndex: number,
  selectors: string | string[] | undefined,
  invertedCategories = false,
): MaidrLayer {
  return {
    ...buildLineLayer(series, seriesIndex, selectors, invertedCategories),
    type: TraceType.AREA,
  };
}

/**
 * Build ONE stacked-area layer from every area series on a stacked chart.
 *
 * The other builders emit a layer per series, which is right while the series
 * are read independently. A stacked area is not: the band a reader is on is
 * its own series' value, but the edge they see is the running total of every
 * series at that x, and `AreaTrace` computes that total from the series it was
 * handed. Emitting one layer per series would hand it a single band and let it
 * report a total equal to that band and a share of 100% — a number the chart
 * never drew, announced with the same confidence as a correct one.
 *
 * Each series' OWN value is emitted, never the running edge. `AreaTrace` sums
 * the layer itself precisely because charting libraries disagree about which
 * of the two their `y` is, and the accumulation belongs in one place.
 *
 * The bands are listed from the bottom of the stack up, which is how a
 * stacked area is read: Up moves to the band drawn above. AnyChart draws its
 * first series on top unless the y scale stacks in reverse or is inverted
 * ({@link stacksFirstSeriesOnTop}), so the series are then listed last first,
 * each band's selector moving with it.
 *
 * @param entries - The chart's area series, with their chart-wide indices
 * @param variant - {@link TraceType.STACKED_AREA} or {@link TraceType.NORMALIZED_AREA}
 * @param firstOnTop - Whether the chart draws the first series at the top
 * @param options - Binder options, consulted for selector overrides
 * @param panel - The owning panel, in multi-panel mode
 * @returns The single MAIDR layer holding every band
 */
function buildStackedAreaLayer(
  entries: Array<{ series: AnyChartSeries; index: number }>,
  variant: TraceType.STACKED_AREA | TraceType.NORMALIZED_AREA,
  firstOnTop: boolean,
  options?: AnyChartBinderOptions,
  panel?: PanelContext,
): MaidrLayer {
  const bands = firstOnTop ? [...entries].reverse() : entries;
  const data: LinePoint[][] = bands.map(({ series }) => {
    const name = readSeriesName(series);
    // A row with no value is a gap: AnyChart breaks the band there and stacks
    // the bands above it on what is left (measured on 8.13.0). `AreaTrace`
    // leaves a gap out of the column total and announces it as missing.
    return extractRawRows(series).map(r => ({
      x: r.x !== undefined ? (typeof r.x === 'number' ? r.x : String(r.x)) : asNumber(r._index),
      y: readMagnitude(r),
      ...(name ? { z: name } : {}),
    }));
  });

  // One selector per band, in band order: `LineTrace.mapToSvgElements` matches
  // the array against its line count, so a shortfall would drop the highlight
  // for the whole layer rather than for the one band that could not be
  // resolved. Emit the array only when every band resolved to a plain string.
  const resolved = bands.map(({ index }) =>
    resolveSelector(index, TraceType.AREA, options, panel));
  const selectors = resolved.filter((one): one is string => typeof one === 'string');

  return {
    id: String(entries[0].index),
    type: variant,
    ...(selectors.length === entries.length ? { selectors } : {}),
    data,
  };
}

/**
 * A scatter row's position, or `null` where AnyChart draws no point for it.
 *
 * Measured on AnyChart 8.13.0 on `anychart.scatter()`: a row whose value is
 * `null`, absent, `NaN`, `true` or a string that is not a number draws no
 * marker ({@link readMagnitude} has the full table), and neither does one
 * whose `x` is `null`, `NaN`, `true` or a string that is not a number. A
 * boolean `x` is not read as a number for that reason. A row written with no
 * `x` at all is drawn at its index, and the iterator hands that index back as
 * its `x`, so an `x` missing from the row read here is one the iterator
 * answered `null` for. {@link asNumber} read each of these as 0, or `true` as
 * 1, so the reader was told of a point the chart does not show (#1912).
 *
 * On an ordinal x scale a bubble's `x` is a category name that is drawn, so
 * `x` is checked only on another scale, or when the scale cannot be asked.
 * Date strings on a date-time scale are already instants
 * ({@link extractRawRows}).
 *
 * A bubble series also draws nothing for a row whose size draws no bubble
 * (see {@link drawsBubble}).
 *
 * @param row - One row, as {@link extractRawRows} collects it
 * @param ordinalX - Whether the series is drawn against an ordinal x scale
 * @param bubble - For a bubble series, which sizes it draws; `null` otherwise
 * @returns The point, or `null` for a row with no marker
 */
function readScatterPoint(
  row: Record<string, unknown>,
  ordinalX: boolean,
  bubble: BubbleSizes | null = null,
): ScatterPoint | null {
  const y = readMagnitude(row);
  if (y === null)
    return null;
  if (bubble && !drawsBubble(row, bubble))
    return null;
  const z = bubble ? readBubbleSize(row) : undefined;
  const size = z === undefined ? {} : { z };
  if (ordinalX)
    return { x: asNumber(row.x), y, ...size };
  const x = row.x === undefined || typeof row.x === 'boolean' ? Number.NaN : Number(row.x);
  return Number.isFinite(x) ? { x, y, ...size } : null;
}

/**
 * What AnyChart itself calls a bubble's third quantity: the field is `size`,
 * and the default tooltip of a bubble series prints it as `Size`. A bubble
 * series has no axis to title for it, so this is the name the chart gives the
 * measurement unless the caller's `axes.z` gives another.
 */
const BUBBLE_SIZE_AXIS = 'Size';

/**
 * The measurement a bubble was sized from, as the third quantity of its
 * point: the row's own `size`, never the radius it was drawn at.
 *
 * {@link drawsBubble} says which sizes draw a bubble at all, and that is a
 * wider set than the sizes that are a measurement: AnyChart draws a bubble
 * for an empty string and for `Infinity`, and neither is a number a reader
 * can be told. Those bubbles keep their place and carry no third quantity.
 *
 * @param row - One row of a bubble series
 * @returns The size, or `undefined` when the row measures none
 */
function readBubbleSize(row: Record<string, unknown>): number | undefined {
  const raw = row.size;
  if (typeof raw !== 'number' && (typeof raw !== 'string' || raw.trim() === ''))
    return undefined;
  const size = Number(raw);
  return Number.isFinite(size) ? size : undefined;
}

/** Which sizes a bubble series draws a bubble for. */
interface BubbleSizes {
  /** Whether it draws one for a negative size (`displayNegative(true)`). */
  displayNegative: boolean;
}

/**
 * Which sizes a series draws a bubble for, or `null` when it is not a bubble
 * series. A series that cannot say draws none for a negative size, as
 * AnyChart's default does.
 *
 * @param series - A scatter-like series
 * @returns Its bubble sizes, or `null`
 */
function readBubbleSizes(series: AnyChartSeries): BubbleSizes | null {
  if (!isBubbleSeries(series))
    return null;
  try {
    return { displayNegative: series.displayNegative?.() === true };
  } catch {
    return { displayNegative: false };
  }
}

/**
 * Whether AnyChart draws a bubble for a row's size.
 *
 * Measured on AnyChart 8.0.0, 8.13.0 and 9.0.0, for the size of one bubble of
 * three, with `displayNegative` off and on:
 *
 *   size                                       drawn
 *   `null`, absent, `NaN`                      nothing
 *   `true`, `false`, `'abc'`                   nothing
 *   `0`, `-0`, `''`, `' '`, `'10'`, `'0x10'`   a bubble
 *   `Infinity`, `'Infinity'`                   a bubble
 *   `-5`, `'-5'`, `-Infinity`                  a bubble only with `displayNegative(true)`
 *
 * That is `Number`'s reading of the size: a bubble for any number but `NaN`,
 * and for a negative one only when the series displays negative sizes.
 *
 * @param row - One row of a bubble series
 * @param bubble - Which sizes the series draws
 * @returns True when the row draws a bubble
 */
function drawsBubble(row: Record<string, unknown>, bubble: BubbleSizes): boolean {
  const raw = row.size;
  if (raw === undefined || raw === null || typeof raw === 'boolean')
    return false;
  const size = Number(raw);
  if (Number.isNaN(size))
    return false;
  return size >= 0 || bubble.displayNegative;
}

/**
 * Whether a series is drawn against an ordinal x scale. A series that cannot
 * be asked is read on a measured scale.
 *
 * @param series - A scatter-like series
 * @returns True for an ordinal x scale
 */
function drawsOrdinalX(series: AnyChartSeries): boolean {
  try {
    return series.xScale?.()?.getType?.() === 'ordinal';
  } catch {
    return false;
  }
}

/**
 * The indices of the rows a scatter layer keeps: the rows AnyChart draws a
 * point for (see {@link readScatterPoint}), which {@link buildScatterLayer}
 * reads and {@link stampScatterAttributes} pairs with the markers.
 *
 * A row whose `x` is not a number draws no point either, and neither does a
 * bubble row whose size draws no bubble. Counted by its value alone, as
 * {@link drawnRowIndices} counts, such a row made the stamper expect one
 * marker more than the chart drew, and warn.
 *
 * @param series - A scatter-like series that is not a dot plot
 * @param rows - Its rows
 * @returns The index of each row that draws a point
 */
function scatterRowIndices(series: AnyChartSeries, rows: Array<Record<string, unknown>>): number[] {
  const ordinalX = drawsOrdinalX(series);
  const bubble = readBubbleSizes(series);
  return rows.flatMap((row, index) => (readScatterPoint(row, ordinalX, bubble) === null ? [] : [index]));
}

/**
 * A scatter layer's axes, with each one AnyChart draws on a `log` scale
 * declared so.
 *
 * @param series - A scatter-like series
 * @param axes - The layer's axes so far
 * @returns The axes
 */
function withLogAxes(series: AnyChartSeries, axes: MaidrLayer['axes']): Pick<MaidrLayer, 'axes'> {
  const isLog = (key: 'xScale' | 'yScale'): boolean => {
    try {
      return series[key]?.()?.getType?.() === 'log';
    } catch {
      return false;
    }
  };
  const drawn = withLogScale(axes, { x: isLog('xScale'), y: isLog('yScale') });
  return drawn ? { axes: drawn } : {};
}

function buildScatterLayer(
  series: AnyChartSeries,
  seriesIndex: number,
  selectors: string | string[] | undefined,
): MaidrLayer {
  const data = readScatterPoints(series, seriesIndex);
  return {
    id: String(seriesIndex),
    type: TraceType.SCATTER,
    ...(selectors ? { selectors } : {}),
    ...withLogAxes(series, bubbleSizeAxis(data).axes),
    data,
  };
}

/**
 * The `axes` of a scatter layer whose points carry a size: a `z` named as
 * AnyChart names it. The two drawn axes are attached with every other
 * layer's, and merged onto this.
 *
 * @param data - The layer's points
 * @returns The `axes` key, or nothing when no point measures a size
 */
function bubbleSizeAxis(data: ScatterPoint[]): Pick<MaidrLayer, 'axes'> {
  return data.some(point => typeof point.z === 'number')
    ? { axes: { z: { label: BUBBLE_SIZE_AXIS } } }
    : {};
}

/**
 * The points of a scatter-like series, one per marker or bubble AnyChart
 * draws, in row order.
 *
 * @param series - A scatter-like series that is not a dot plot
 * @param seriesIndex - Its index on the chart, for the warning
 * @returns The points
 */
function readScatterPoints(series: AnyChartSeries, seriesIndex: number): ScatterPoint[] {
  const rows = extractRawRows(series);
  const ordinalX = drawsOrdinalX(series);
  const bubble = readBubbleSizes(series);
  // A scatter point has no gap to announce: it is a position, and a row with
  // no position is not on the chart. So the row is left out rather than read
  // at 0, and the console says how many were. So is a bubble row whose size
  // draws no bubble: read, it was announced as a point the chart does not
  // show (#1926).
  const read = rows.map(r => readScatterPoint(r, ordinalX, bubble));
  const data = read.filter((point): point is ScatterPoint => point !== null);
  if (data.length < rows.length) {
    console.warn(
      bubble
        ? `[maidr/anychart] AnyChart draws no bubble for ${rows.length - data.length} of the `
        + `${rows.length} rows of series ${seriesIndex}, whose value, x or size is missing, `
        + 'not a number, or a size that is negative. Leaving those rows out.'
        : `[maidr/anychart] AnyChart draws no point for ${rows.length - data.length} of the `
          + `${rows.length} rows of series ${seriesIndex}, whose value or x is missing or not `
          + 'a number. Leaving those rows out.',
    );
  }
  return data;
}

/**
 * The scatter-like series of a chart that are one cloud coloured by series,
 * or none when they are not to be read together.
 *
 * The usual scatter with a legend is one set of observations split into a
 * series per category, and MAIDR reads that as one `point` layer whose points
 * name their category: the reader gets the whole cloud first and then a view
 * of each category, each with a sound of its own. A layer per series never
 * let the whole be heard at all.
 *
 * The series are read together only where that is certainly what was drawn:
 *
 * - all bubbles or none, so sizes are not set beside points that have none;
 * - against the same x scale and the same y scale, since one layer has one
 *   pair of scales to pitch against and one pair of axis titles;
 * - each under a name of its own, because the name is all that tells two
 *   categories apart: two series of one name, or a name that is only a
 *   colour, keeps them a layer each.
 *
 * A chart whose caller named the marks themselves keeps a layer per series
 * as well: their selectors are listed per series, and nothing says which
 * order one selector over all of them would match in.
 *
 * @param chart - A Cartesian chart that is not radial
 * @param skip - Series read some other way: a diverging side, a fan's band
 * @returns The series, in series order, or an empty list
 */
function collectScatterCloud(
  chart: AnyChartInstance,
  skip: (index: number) => boolean,
): Array<{ series: AnyChartSeries; index: number }> {
  const members: Array<{ series: AnyChartSeries; index: number }> = [];
  const kinds = new Set<boolean>();
  const scales = new Set<unknown>();
  const names = new Set<string | undefined>();
  const seriesCount = chart.getSeriesCount();
  for (let index = 0; index < seriesCount; index++) {
    const series = chart.getSeriesAt(index);
    if (!series || skip(index) || !isDrawnSeries(series))
      continue;
    let seriesType = '';
    try {
      seriesType = series.seriesType();
    } catch {
      continue;
    }
    // A marker series on an ordinal scale is a dot plot, with no cloud.
    if ((resolveMarkerVariant(chart, seriesType) ?? mapSeriesType(seriesType)) !== TraceType.SCATTER)
      continue;
    // A series of nothing but gaps draws no point and names no category.
    if (scatterRowIndices(series, extractRawRows(series)).length === 0)
      continue;
    members.push({ series, index });
    kinds.add(seriesType === 'bubble');
    names.add(legendText(readSeriesName(series)));
    try {
      scales.add(series.xScale?.() ?? null);
      scales.add(series.yScale?.() ?? null);
    } catch {
      return [];
    }
  }
  // One x scale and one y scale between them all is two scales, or one where
  // the series cannot be asked.
  const together = members.length > 1
    && kinds.size === 1
    && scales.size <= 2
    && names.size === members.length
    && !names.has(undefined);
  return together ? members : [];
}

/**
 * Build the one layer of a scatter cloud (see {@link collectScatterCloud}).
 *
 * Each point carries its series' name as `zGroup`, the legend's text and
 * never the colour it stands for, beside the bubble's size in `z` where it
 * has one. `scatterGroups.levels` lists the names in series order, which is
 * the order of the legend.
 *
 * The points are listed in the order the marks are drawn, because the layer
 * has one selector and `ScatterTrace` pairs the n-th element it matches with
 * the n-th point. AnyChart draws each series' points into a layer of its own
 * and writes the layers in z-index order ({@link pointLayerOwners}), which is
 * series order unless the chart raised one of them; the selector lists each
 * series' stamp and matches in document order, so the series are read in
 * that same drawn order, each in row order as {@link stampScatterAttributes}
 * pairs it. A series the stamper could not pair leaves the selector short of
 * the points, and `ScatterTrace` then pairs none of them by position in the
 * list.
 *
 * @param chart - The chart, for the order its point layers are drawn in
 * @param members - The series to read as one layer, in series order
 * @param panel - The panel, in multi-panel mode
 * @returns The layer
 */
function buildScatterCloudLayer(
  chart: AnyChartInstance,
  members: Array<{ series: AnyChartSeries; index: number }>,
  panel?: PanelContext,
): MaidrLayer {
  const drawnOrder = pointLayerOwners(chart)
    .filter(owner => owner.family === 'scatter')
    .map(owner => owner.index);
  const place = (index: number): number => {
    const at = drawnOrder.indexOf(index);
    return at === -1 ? drawnOrder.length : at;
  };
  // `sort` is stable, so series the owners do not list keep series order.
  const drawn = [...members].sort((a, b) => place(a.index) - place(b.index));

  const scope = panelScope(panel);
  const stamp = panelStampPrefix(panel);
  const data: ScatterPoint[] = drawn.flatMap(({ series, index }) => {
    const zGroup = readSeriesName(series) as string;
    return readScatterPoints(series, index).map(point => ({ ...point, zGroup }));
  });
  const label = readLegendTitle(chart);

  return {
    id: members.map(({ index }) => String(index)).join('-'),
    type: TraceType.SCATTER,
    selectors: drawn.map(({ index }) => `${scope}[${POINT_ATTR}^="${stamp}${index}-"]`).join(', '),
    ...withLogAxes(members[0].series, bubbleSizeAxis(data).axes),
    scatterGroups: {
      ...(label ? { label } : {}),
      levels: members.map(({ series }) => readSeriesName(series) as string),
    },
    data,
  };
}

/**
 * A layer with its size axis named as the caller asked, when they did.
 *
 * `options.axes.z` is what the page calls a bubble's size — "Population
 * (millions)" — where AnyChart only has `Size` for it. It names nothing on a
 * layer whose points carry no size.
 *
 * @param layer - A layer as its builder made it
 * @param options - The binder options
 * @returns The layer, its `axes.z` relabelled where both exist
 */
function withSizeAxis(layer: MaidrLayer, options?: AnyChartBinderOptions): MaidrLayer {
  const label = options?.axes?.z;
  if (!label || layer.type !== TraceType.SCATTER || layer.axes?.z === undefined)
    return layer;
  return { ...layer, axes: { ...layer.axes, z: { label } } };
}

/**
 * The title drawn over the chart's legend, which is what the chart calls the
 * thing its series are categories of. AnyChart keeps a title on every legend
 * and draws it only when it is enabled, so one that is off names nothing.
 *
 * @param chart - The chart
 * @returns The title, or `undefined` when the legend shows none
 */
function readLegendTitle(chart: AnyChartInstance): string | undefined {
  try {
    const legend = chart.legend?.();
    const title = legend?.title?.();
    if (legend?.enabled?.() !== true || title?.enabled?.() !== true)
      return undefined;
    return legendText(title.text?.());
  } catch {
    return undefined;
  }
}

/**
 * Build a BOX layer from an AnyChart box series.
 *
 * @remarks
 * AnyChart exposes quartile data (lowest, q1, median, q3, highest) through
 * its iterator, but does not provide direct access to outlier arrays via the
 * standard data iterator API.  As a result, `lowerOutliers` and
 * `upperOutliers` are always empty.  If your chart contains outliers and you
 * need them in the accessible representation, supply them manually by
 * post-processing the {@link Maidr} object returned from
 * {@link anyChartToMaidr}.
 */
function buildBoxLayer(
  series: AnyChartSeries,
  seriesIndex: number,
  selectors: string | string[] | undefined,
  panel?: PanelContext,
): MaidrLayer {
  const rows = extractRawRows(series);
  const data: BoxPoint[] = rows.map(r => ({
    z: asString(r.x ?? r.name ?? r._index),
    // Outlier arrays are not available through AnyChart's iterator API.
    lowerOutliers: [],
    min: asNumber(r.lowest),
    q1: asNumber(r.q1),
    q2: asNumber(r.median),
    q3: asNumber(r.q3),
    max: asNumber(r.highest),
    upperOutliers: [],
  }));

  // When the caller did not supply selectors, build a `BoxSelector[]` whose
  // entries reference the per-box, per-part attributes that
  // {@link stampBoxAttributes} writes on the rendered SVG. MAIDR's
  // `BoxTrace.mapToSvgElements` bails to `null` (no highlight) unless
  // `selectors.length === points.length`, so we always emit exactly one
  // entry per box. `q1` and `q3` are intentionally omitted — MAIDR derives
  // them from the `iq` element's top/bottom edges via
  // `Svg.buildLineElements`. Outlier arrays are empty
  // because AnyChart's iterator API does not expose outliers.
  const scope = panelScope(panel);
  const stamp = panelStampPrefix(panel);
  const stampedBoxSelectors: BoxSelector[] = data.map((_, b) => {
    const base = `${scope}[${BOX_ATTR}="${stamp}${seriesIndex}-${b}"]`;
    return {
      lowerOutliers: [],
      min: `${base}[${BOX_PART_ATTR}="min"]`,
      iq: `${base}[${BOX_PART_ATTR}="iq"]`,
      q2: `${base}[${BOX_PART_ATTR}="q2"]`,
      max: `${base}[${BOX_PART_ATTR}="max"]`,
      upperOutliers: [],
    };
  });

  return {
    id: String(seriesIndex),
    type: TraceType.BOX,
    selectors: selectors ?? stampedBoxSelectors,
    data,
  };
}

function buildHeatmapLayer(
  series: AnyChartSeries,
  seriesIndex: number,
  selectors: string | string[] | undefined,
): MaidrLayer {
  const rows = extractRawRows(series);

  // Collect unique x and y labels in insertion order.
  const xLabels: string[] = [];
  const yLabels: string[] = [];
  const xSet = new Set<string>();
  const ySet = new Set<string>();

  for (const r of rows) {
    const xVal = asString(r.x);
    const yVal = asString(r.y ?? r.name);
    if (!xSet.has(xVal)) {
      xLabels.push(xVal);
      xSet.add(xVal);
    }
    if (!ySet.has(yVal)) {
      yLabels.push(yVal);
      ySet.add(yVal);
    }
  }

  // Build the 2D points matrix (y rows × x columns).
  // Absent rather than zero: the labels come from the rows, so a cell no row
  // names is a hole in the rectangle, and a hole filled with a zero is a
  // reading the chart never drew (#1191).
  const points: (number | null)[][] = Array.from(
    { length: yLabels.length },
    () => Array.from<number | null>({ length: xLabels.length }).fill(null),
  );
  for (const r of rows) {
    const xi = xLabels.indexOf(asString(r.x));
    const yi = yLabels.indexOf(asString(r.y ?? r.name));
    if (xi >= 0 && yi >= 0)
      points[yi][xi] = asNumber(r.heat ?? r.value ?? r.fill);
  }

  const data: HeatmapData = { x: xLabels, y: yLabels, points };
  return {
    id: String(seriesIndex),
    type: TraceType.HEATMAP,
    ...(selectors ? { selectors } : {}),
    data,
  };
}

/**
 * Which end a heat map's first row and first column are drawn at.
 *
 * Measured on AnyChart 8.13.0: `anychart.heatMap()` builds its y scale
 * `inverted`, which draws the first row at the top, and its x scale not,
 * which draws the first column at the left -- the order the payload runs in.
 * `chart.yScale().inverted(false)` draws the first row at the bottom, and
 * `chart.xScale().inverted(true)` the first column at the right. Read as the
 * defaults, the first put the reader on the top row with ArrowUp moving down
 * the page, and the second made ArrowRight move left.
 *
 * A chart that cannot be asked keeps the defaults, which is the reading it
 * had before.
 *
 * @param chart - The heat map chart
 * @returns Whether the first row is at the top, and the first column at the left
 */
function heatmapScaleDirections(chart: AnyChartInstance): { topFirst: boolean; leftFirst: boolean } {
  const inverted = (scale: (() => AnyChartScale | null) | undefined): boolean | undefined => {
    try {
      const value = scale?.call(chart)?.inverted?.();
      return typeof value === 'boolean' ? value : undefined;
    } catch {
      return undefined;
    }
  };
  return {
    topFirst: inverted(chart.yScale) !== false,
    leftFirst: inverted(chart.xScale) !== true,
  };
}

/**
 * Build a heatmap layer from a chart instance directly (no series).
 *
 * AnyChart's heatMap() chart type is a single-dataset chart that does NOT
 * expose `getSeriesCount()` / `getSeriesAt()`. Its data is accessed via the
 * top-level `chart.data().getIterator()` walk where each row carries
 * `{ x, y, heat }`.
 *
 * This function builds the same `HeatmapData { x, y, points }` shape that
 * {@link buildHeatmapLayer} produces, but sources its rows from the chart's
 * own iterator rather than from a series.
 *
 * The returned layer's `selectors` field defaults to the stamped attribute
 * selector ({@link HEATMAP_ATTR}); pass an explicit override via the
 * `selectors` arg to opt out.
 */
function buildHeatmapLayerFromChart(
  chart: AnyChartInstance,
  selectors: string | string[] | undefined,
  panel?: PanelContext,
): MaidrLayer | null {
  const dataView = resolveChartDataView(chart);
  if (!dataView)
    return null;
  let iterator: AnyChartIterator | null = null;
  try {
    iterator = dataView.getIterator();
  } catch {
    iterator = null;
  }
  if (!iterator)
    return null;

  const xLabels: string[] = [];
  const yLabels: string[] = [];
  const xSet = new Set<string>();
  const ySet = new Set<string>();
  const rows: Array<{ x: string; y: string; v: number }> = [];

  iterator.reset();
  while (iterator.advance()) {
    const xRaw = iterator.get('x');
    const yRaw = iterator.get('y') ?? iterator.get('name');
    const heatRaw = iterator.get('heat') ?? iterator.get('value') ?? iterator.get('fill');
    const x = asString(xRaw);
    const y = asString(yRaw);
    const v = asNumber(heatRaw);
    if (!xSet.has(x)) {
      xLabels.push(x);
      xSet.add(x);
    }
    if (!ySet.has(y)) {
      yLabels.push(y);
      ySet.add(y);
    }
    rows.push({ x, y, v });
  }

  if (xLabels.length === 0 || yLabels.length === 0)
    return null;

  // Where each label is drawn: a row counted from the top, a column from the
  // left. The labels are in the order the rows first name them, which is the
  // scales' own order, and the scales say which end that order starts at.
  const { topFirst, leftFirst } = heatmapScaleDirections(chart);
  const rowCount = yLabels.length;
  const columnCount = xLabels.length;
  const topRow = (yi: number): number => (topFirst ? yi : rowCount - 1 - yi);
  const leftColumn = (xi: number): number => (leftFirst ? xi : columnCount - 1 - xi);

  // Absent rather than zero, for the reason the series-level builder above
  // gives: the labels come from the rows, so a cell no row names is a hole in
  // the rectangle rather than a reading of zero (#1191).
  const points: (number | null)[][] = Array.from(
    { length: rowCount },
    () => Array.from<number | null>({ length: columnCount }).fill(null),
  );
  for (const r of rows) {
    const xi = xLabels.indexOf(r.x);
    const yi = yLabels.indexOf(r.y);
    if (xi >= 0 && yi >= 0)
      points[topRow(yi)][leftColumn(xi)] = r.v;
  }

  // One selector per drawn cell, named by the coordinates
  // `stampHeatmapAttributes` stamped it with — not one prefix resolved in
  // document order. A prefix pairs elements with cells by position, so a heat
  // map whose rows do not fill the grid resolves fewer elements than the
  // rectangle has cells and `Heatmap.mapToSvgElements` withdraws the mapping
  // whole, costing every drawn cell its highlight too.
  //
  // Written bottom-first, because `Heatmap` reverses the payload's rows so
  // that row 0 is the foot of the grid — the direction navigation counts in.
  // `null` marks a cell no row named, which the model keeps as a hole rather
  // than failing the grid over.
  const scope = panelScope(panel);
  const prefix = panelStampPrefix(panel);
  //
  // The stamp keeps the label indices it was written with; only the place it
  // goes in the grid follows the drawing.
  const grid: (string | null)[][] = Array.from(
    { length: rowCount },
    () => Array.from<string | null>({ length: columnCount }).fill(null),
  );
  for (const r of rows) {
    const xi = xLabels.indexOf(r.x);
    const yi = yLabels.indexOf(r.y);
    if (xi >= 0 && yi >= 0)
      grid[rowCount - 1 - topRow(yi)][leftColumn(xi)] = `${scope}[${HEATMAP_ATTR}="${prefix}${yi}-${xi}"]`;
  }

  const data: HeatmapData = {
    x: leftFirst ? xLabels : [...xLabels].reverse(),
    y: topFirst ? yLabels : [...yLabels].reverse(),
    points,
  };
  return {
    id: '0',
    type: TraceType.HEATMAP,
    selectors: selectors ?? grid,
    data,
    // Only read when a caller passed their own single selector, which
    // `Heatmap.mapToSvgElements` still resolves by position: AnyChart draws
    // its cells row-major, and the model's <rect> branch would otherwise
    // group them column-major and transpose the whole grid. The adapter's own
    // selectors are the per-cell grid above, which names each cell rather than
    // counting to it, so this says nothing about them.
    domMapping: { order: 'row' },
  };
}

function buildCandlestickLayer(
  series: AnyChartSeries,
  seriesIndex: number,
  selectors: string | string[] | undefined,
  panel?: PanelContext,
): MaidrLayer {
  const rows = extractRawRows(series);
  const data: CandlestickPoint[] = rows.map((r) => {
    const open = asNumber(r.open);
    const close = asNumber(r.close);
    const high = asNumber(r.high);
    const low = asNumber(r.low);

    let trend: CandlestickTrend = 'Neutral';
    if (close > open)
      trend = 'Bull';
    else if (close < open)
      trend = 'Bear';

    const midpoint = (high + low) / 2;
    // Only a row that records a volume carries one. Read as zero, a missing
    // volume filled the description's table with a Volume column of zeros on
    // a chart that draws none; left out, core lists no Volume column at all.
    const volume = finiteOrNull(r.volume);
    return {
      value: asString(r.x ?? r.name ?? r._index),
      open,
      high,
      low,
      close,
      ...(volume === null ? {} : { volume }),
      trend,
      volatility: midpoint > 0 ? (high - low) / midpoint : 0,
    };
  });
  // Default selector targets the attribute stamped by
  // {@link stampCandlestickAttributes}, scoped to this series index. The
  // candlestick model duplicates the matched element across all OHLC
  // segments, so a single attribute per candle is sufficient.
  const defaultSelector
    = `${panelScope(panel)}[${CANDLESTICK_ATTR}^="${panelStampPrefix(panel)}${seriesIndex}-"]`;
  return {
    id: String(seriesIndex),
    type: TraceType.CANDLESTICK,
    selectors: selectors ?? defaultSelector,
    data,
  };
}

/**
 * Build a PIE layer from already-read slice rows.
 *
 * A slice with no numeric value is carried through as a gap and announced as
 * missing, as the legend AnyChart draws still lists it. AnyChart draws no
 * wedge for it, nor for a slice of 0 (measured on 8.0.0, 8.13.0 and 9.0.0:
 * three wedges for `[1, null, 3, 2]` and for `[1, 0, 3, 2]`), so a layer
 * holding either says so with `domMapping.emptyPoints`, and `PieTrace` pairs
 * the wedges {@link stampPieAttributes} names with the other slices. Without
 * it, a gap was dropped from the layer and a 0 left the pie with no highlight
 * at all (#1916). The percentage each slice represents is deliberately not
 * emitted — MAIDR's pie trace derives it from the values, so there is exactly
 * one source of truth for it.
 *
 * A negative slice is read as AnyChart reads it, as a slice with no value
 * (see {@link readPieValue}), and the console says so once per chart.
 *
 * @param rows - The chart's (or series') raw data rows, in slice order
 * @param seriesIndex - Index used as the layer id and in the default selector
 * @param selectors - Caller-supplied selector override, when there is one
 * @param panel - The owning panel, in multi-panel mode
 * @returns The MAIDR pie layer
 */
function buildPieLayer(
  rows: Array<Record<string, unknown>>,
  seriesIndex: number,
  selectors: string | string[] | undefined,
  panel?: PanelContext,
  chart?: AnyChartInstance,
): MaidrLayer {
  // `NaN` is how a gap travels in a `PiePoint`, whose `y` is a number.
  const data: PiePoint[] = rows.map(r => ({
    x: asString(r.x ?? r.name ?? r._index),
    y: readPieValue(r),
  }));
  const hasEmptySlice = rows.some(r => !drawsPieWedge(r));
  warnNegativePieSlices(rows, chart);

  // Default selector targets the attribute stamped by
  // {@link stampPieAttributes}, which writes one per wedge in slice order.
  const defaultSelector
    = `${panelScope(panel)}[${PIE_ATTR}^="${panelStampPrefix(panel)}${seriesIndex}-"]`;
  // AnyChart sweeps clockwise from `startAngle()`, degrees clockwise from
  // 12 o'clock -- the grammar's own convention -- so only a rotated pie
  // declares one. Read as a getter, and only when the chart has one.
  const start = chart?.startAngle?.();
  return {
    id: String(seriesIndex),
    type: TraceType.PIE,
    selectors: selectors ?? defaultSelector,
    data,
    ...pieGeometry(isAngle(start) ? start : 0, true),
    ...(hasEmptySlice ? { domMapping: { emptyPoints: 'omitted' as const } } : {}),
  };
}

/**
 * Build a CHOROPLETH layer from an AnyChart map's shaded-region series.
 *
 * Each row is a region and its value. The name comes from the geodata rather
 * than from the row — see {@link regionNameOf} — and a row with no numeric
 * value is dropped, because AnyChart shades no region for one and keeping it
 * would slide every later region's highlight onto its neighbour.
 *
 * **`lon` and `lat` are deliberately omitted.** The grammar's centroids are
 * degrees east and north (`ChoroplethPoint.lon` / `.lat`), and what AnyChart
 * has are its features' `middle-x` / `middle-y` — normalised coordinates in
 * the map's own projection, which are not degrees and cannot be turned into
 * them without inverting a projection the chart does not name. Passing them
 * through would tell a reader that one region lies north of another when the
 * map says nothing of the kind. Without them `ChoroplethTrace` reads the
 * regions as a list in declared order: a poorer reading, and the one the data
 * supports. `neighbors` is not derivable from AnyChart at all and stays
 * absent too.
 *
 * The selectors are emitted as an ARRAY, one exact-match entry per region in
 * DATA order, for the reason {@link stampChoroplethAttributes} explains: a map
 * paints every feature of its geodata in the geodata's order, so a prefix
 * selector — which resolves in document order — would hand the trace its
 * regions shuffled.
 *
 * @param chart - The map the series belongs to, for its geodata
 * @param series - The choropleth series
 * @param seriesIndex - Index used as the layer id and in the default selectors
 * @param selectors - Caller-supplied selector override, when there is one
 * @param panel - The owning panel, in multi-panel mode
 * @returns The MAIDR choropleth layer
 */
function buildChoroplethLayer(
  chart: AnyChartInstance,
  series: AnyChartSeries,
  seriesIndex: number,
  selectors: string | string[] | undefined,
  panel?: PanelContext,
): MaidrLayer {
  const names = readRegionNames(chart);
  const data: ChoroplethPoint[] = extractRawRows(series)
    .filter(isDrawnDatum)
    .map(row => ({
      x: regionNameOf(series, row, names),
      y: asNumber(row.value ?? row.y),
    }));

  const scope = panelScope(panel);
  const stamp = panelStampPrefix(panel);
  const defaultSelectors = data.map(
    (_, i) => `${scope}[${CHOROPLETH_ATTR}="${stamp}${seriesIndex}-${i}"]`,
  );
  return {
    id: String(seriesIndex),
    type: TraceType.CHOROPLETH,
    selectors: selectors ?? defaultSelectors,
    data,
  };
}

/**
 * Build a FUNNEL layer from an AnyChart funnel's (or pyramid's) stage rows.
 *
 * Only the count is emitted. `FunnelTrace` derives each stage's share of the
 * population and its retention from the previous stage itself, and those are
 * the numbers a funnel is read for — computing them here would put the same
 * arithmetic in every adapter and give a reader two sources for one figure.
 *
 * The layer lies on its side, as AnyChart draws it: the stages are stacked
 * one above another, as a horizontal layer's categories are, so Up and Down
 * move between them. Declared upright, Left and Right walked them, across a
 * drawing that runs up and down the page. The count is the point's `x`, where
 * a horizontal layer keeps its magnitude, though AnyChart draws it as the
 * segment's height rather than its width. Which end the first stage is drawn
 * at is measured from the stamped segments, so the layer needs no
 * `firstCategory`.
 *
 * A pyramid is emitted the same way, in draw order. Its widest stage is at the
 * bottom rather than the top, but the rows still arrive in the order AnyChart
 * consumed them, which is the order the stages follow one another in.
 *
 * @param rows - The chart's raw data rows, in stage order
 * @param selectors - Caller-supplied selector override, when there is one
 * @param panel - The owning panel, in multi-panel mode
 * @returns The MAIDR funnel layer
 */
function buildFunnelLayer(
  rows: Array<Record<string, unknown>>,
  selectors: string | string[] | undefined,
  panel?: PanelContext,
): MaidrLayer {
  const data: BarPoint[] = rows
    .filter(isDrawnDatum)
    .map(r => ({
      x: asNumber(r.value ?? r.y),
      // A funnel's default data mapping is `name` / `value`, unlike the pie's
      // `x` / `value`, so `name` is preferred here and `x` is the fallback.
      y: asString(r.name ?? r.x ?? r._index),
    }));

  // Default selector targets the attribute stamped by
  // {@link stampFunnelAttributes}, which writes one per segment in stage order.
  const defaultSelector
    = `${panelScope(panel)}[${FUNNEL_ATTR}^="${panelStampPrefix(panel)}0-"]`;
  return {
    id: '0',
    type: TraceType.FUNNEL,
    orientation: Orientation.HORIZONTAL,
    selectors: selectors ?? defaultSelector,
    data,
  };
}

/**
 * Build a WORD_CLOUD layer from an AnyChart tag cloud's term rows.
 *
 * The selectors are emitted as an ARRAY, one per term in data order, where
 * every other single-dataset builder here emits one prefix selector for the
 * whole set. That is not a stylistic choice: a prefix selector resolves in
 * document order, and a cloud's document order is its packing spiral, which
 * has nothing to do with the order the terms were declared in.
 * `WordCloudTrace` sorts the terms by weight and then indexes the resolved
 * elements by each term's position in the DECLARED data, so the array has to
 * arrive in that order or every highlight lands on someone else's word.
 *
 * @param rows - The chart's raw data rows, in declaration order
 * @param selectors - Caller-supplied selector override, when there is one
 * @param panel - The owning panel, in multi-panel mode
 * @returns The MAIDR word cloud layer
 */
function buildWordCloudLayer(
  rows: Array<Record<string, unknown>>,
  selectors: string | string[] | undefined,
  panel?: PanelContext,
): MaidrLayer {
  const data: WordCloudPoint[] = rows
    .filter(isDrawnDatum)
    .map(r => ({
      x: asString(r.x ?? r.name ?? r._index),
      y: asNumber(r.value ?? r.y),
    }));

  const scope = panelScope(panel);
  const stamp = panelStampPrefix(panel);
  const defaultSelectors = data.map(
    (_, i) => `${scope}[${WORD_CLOUD_ATTR}="${stamp}0-${i}"]`,
  );
  return {
    id: '0',
    type: TraceType.WORD_CLOUD,
    selectors: selectors ?? defaultSelectors,
    data,
  };
}

/**
 * Build a SANKEY layer from a sankey chart's flow rows.
 *
 * Only the edges are emitted. `FlowTrace` derives the nodes, their columns and
 * every total from the flows themselves — a flow names both of its ends, so a
 * node list here would be a second source of truth for something the rows
 * already say.
 *
 * The selectors are emitted as an ARRAY, one exact-match entry per flow in data
 * order, rather than as one prefix selector for the set. `FlowTrace` indexes
 * the resolved elements by each flow's DECLARED position — a node highlights
 * every ribbon that touches it, and the ribbons it touches are named by index —
 * so the order the elements arrive in is load-bearing, and an array pins it to
 * the stamp rather than to whatever order the document happens to hold.
 *
 * @param rows - The chart's raw data rows, in flow order
 * @param selectors - Caller-supplied selector override, when there is one
 * @param panel - The owning panel, in multi-panel mode
 * @returns The MAIDR sankey layer
 */
/**
 * A hierarchy's nodes, depth first, one per drawn arc.
 *
 * Depth-first pre-order is not a convention chosen here: it is the order
 * AnyChart draws a sunburst's arcs in. Measured on a deliberately unbalanced
 * tree (`R -> A -> A1 -> A1a` beside a shallow `R -> B`), so that pre-order
 * and breadth-first disagree, the arcs came back at radii 33, 66, 99, 132, 66
 * -- `R, A, A1, A1a, B`, which is the first and not the second. `sort('asc')`
 * and `sort('desc')` reorder the rings around the circle and leave the drawing
 * order alone: all three variants produced identical path lists (#1170).
 *
 * A node's own `value` is kept and an interior node's is left off, which is
 * what {@link TreemapPoint} asks for -- AnyChart derives an interior total for
 * the layout, and a reader is better served by the chart's own silence there
 * than by a sum restated as if the author had written it.
 *
 * @param tree - The chart's data tree
 * @returns One point per node, in the order the arcs are drawn
 */
function collectHierarchyNodes(tree: AnyChartTree): TreemapPoint[] {
  const nodes: TreemapPoint[] = [];

  const visit = (item: AnyChartTreeItem, path: (string | number)[]): void => {
    const name = asString(item.get('name'));
    // The value the author declared, not one coerced from its absence.
    // `asNumber` answers 0 for an interior node, which has none, and a node
    // announced as 0 states a magnitude the chart does not -- while a leaf
    // genuinely written as 0 has to keep it. Only the raw field separates the
    // two, so it is asked first.
    const declared = item.get('value');
    const magnitude = declared === null || declared === undefined || declared === ''
      ? Number.NaN
      : asNumber(declared, Number.NaN);
    nodes.push({
      x: name,
      ...(Number.isFinite(magnitude) ? { y: magnitude } : {}),
      path: [...path],
    });
    const count = item.numChildren?.() ?? 0;
    for (let i = 0; i < count; i++) {
      const child = item.getChildAt?.(i);
      if (child)
        visit(child, [...path, name]);
    }
  };

  const roots = tree.numChildren();
  for (let i = 0; i < roots; i++) {
    const root = tree.getChildAt(i);
    if (root)
      visit(root, []);
  }

  return nodes;
}

/** One hierarchy laid out the way a circle packing draws it. */
interface PackLayout {
  /** The nodes, depth first with each parent's children largest first. */
  nodes: TreemapPoint[];
  /** Each node's magnitude, its own or its subtree's. */
  totals: number[];
  /** Each node's parent, as an index into {@link nodes}; `-1` for a root. */
  parents: number[];
}

/**
 * A node's magnitude, its own where it declared one and its subtree's where
 * it did not.
 *
 * The packing sizes every circle, interior ones included, so an interior node
 * has a size on the chart whatever the data said. That derived figure is what
 * orders the siblings and what the radius check is asked about; it is never
 * emitted as the node's value, which stays absent exactly as it is written.
 *
 * @param item - The tree item to total
 * @returns Its magnitude, or 0 where neither it nor its subtree declares one
 */
function packTotal(item: AnyChartTreeItem): number {
  const declared = item.get('value');
  const own = declared === null || declared === undefined || declared === ''
    ? Number.NaN
    : asNumber(declared, Number.NaN);
  if (Number.isFinite(own))
    return own;
  let sum = 0;
  const count = item.numChildren?.() ?? 0;
  for (let i = 0; i < count; i++) {
    const child = item.getChildAt?.(i);
    if (child)
      sum += packTotal(child);
  }
  return sum;
}

/**
 * A hierarchy in the order a circle packing draws it, or `null` where that
 * order is not determined.
 *
 * The packing does not draw the tree in the author's order: it sorts each
 * parent's children by magnitude, largest first, and walks depth first.
 * Measured across four tree shapes -- a deep chain beside a shallow sibling,
 * an ascending declared order, two multi-child subtrees, and a pair of tied
 * siblings -- the circles came back in exactly that order every time, with
 * `r / sqrt(magnitude)` constant within each parent to four significant
 * figures (#1170).
 *
 * **Tied siblings are refused.** Two children of one parent with the same
 * magnitude are drawn as two circles of the same size, and nothing on the
 * chart says which is which -- a packing labels only its root. Ordering them
 * by anything would be a coin toss, and losing it announces one node's name
 * while outlining another's circle. The chart is left unread instead.
 *
 * @param tree - The chart's data tree
 * @returns The layout, or `null` where a parent has children of equal size
 */
function collectPackLayout(tree: AnyChartTree): PackLayout | null {
  const nodes: TreemapPoint[] = [];
  const totals: number[] = [];
  const parents: number[] = [];
  let tied = false;

  const childrenOf = (item: AnyChartTreeItem): AnyChartTreeItem[] => {
    const out: AnyChartTreeItem[] = [];
    const count = item.numChildren?.() ?? 0;
    for (let i = 0; i < count; i++) {
      const child = item.getChildAt?.(i);
      if (child)
        out.push(child);
    }
    return out;
  };

  const largestFirst = (items: AnyChartTreeItem[]): AnyChartTreeItem[] => {
    // A subtree with no magnitude anywhere in it is dropped, because the
    // packing draws no circle for one. Measured: a four-node tree whose
    // second branch declared no value came back as two circles, the root and
    // the one branch that had a size. Keeping those nodes would announce a
    // part of the chart the reader is not being shown, and it is also why
    // they never reach the tie test -- every one of them totals zero.
    const sized = items
      .map(item => ({ item, total: packTotal(item) }))
      .filter(entry => entry.total > 0);
    const ordered = [...sized].sort((a, b) => b.total - a.total);
    for (let i = 1; i < ordered.length; i++) {
      if (ordered[i].total === ordered[i - 1].total)
        tied = true;
    }
    return ordered.map(entry => entry.item);
  };

  const visit = (
    item: AnyChartTreeItem,
    path: (string | number)[],
    parent: number,
  ): void => {
    const name = asString(item.get('name'));
    const declared = item.get('value');
    const magnitude = declared === null || declared === undefined || declared === ''
      ? Number.NaN
      : asNumber(declared, Number.NaN);
    const index = nodes.length;
    nodes.push({
      x: name,
      ...(Number.isFinite(magnitude) ? { y: magnitude } : {}),
      path: [...path],
    });
    totals.push(packTotal(item));
    parents.push(parent);
    for (const child of largestFirst(childrenOf(item)))
      visit(child, [...path, name], index);
  };

  const roots: AnyChartTreeItem[] = [];
  const rootCount = tree.numChildren();
  for (let i = 0; i < rootCount; i++) {
    const root = tree.getChildAt(i);
    if (root)
      roots.push(root);
  }
  for (const root of largestFirst(roots))
    visit(root, [], -1);

  return tied || nodes.length === 0 ? null : { nodes, totals, parents };
}

/**
 * Build a PACK layer from a hierarchy's nodes.
 *
 * `pack` rather than `treemap`: the same hierarchy, drawn as nested circles
 * sized by magnitude, which is what the reader is told is on the page.
 *
 * The selectors are one per node, in the order the packing draws them, so a
 * hierarchy can be navigated circle by circle.
 *
 * @param layout    - The hierarchy in the order the circles are drawn
 * @param selectors - Caller-supplied selector override, when there is one
 * @param panel     - The owning panel, in multi-panel mode
 * @returns The MAIDR pack layer
 */
function buildPackLayer(
  layout: PackLayout,
  selectors: string | string[] | undefined,
  panel?: PanelContext,
): MaidrLayer {
  const scope = panelScope(panel);
  const stamp = panelStampPrefix(panel);
  const defaultSelectors = layout.nodes.map(
    (_, i) => `${scope}[${PACK_ATTR}="${stamp}${i}"]`,
  );
  return {
    id: '0',
    type: TraceType.PACK,
    selectors: selectors ?? defaultSelectors,
    data: layout.nodes,
  };
}

/**
 * Build a SUNBURST layer from a hierarchy's nodes.
 *
 * The selectors are one per node rather than one for the layer, in the same
 * depth-first order: a hierarchy is navigated node by node, and a single
 * selector would outline every ring at once.
 *
 * @param nodes     - The hierarchy's nodes, in draw order
 * @param selectors - Caller-supplied selector override, when there is one
 * @param panel     - The owning panel, in multi-panel mode
 * @returns The MAIDR sunburst layer
 */
function buildSunburstLayer(
  nodes: TreemapPoint[],
  selectors: string | string[] | undefined,
  panel?: PanelContext,
): MaidrLayer {
  const scope = panelScope(panel);
  const stamp = panelStampPrefix(panel);
  const defaultSelectors = nodes.map(
    (_, i) => `${scope}[${SUNBURST_ATTR}="${stamp}${i}"]`,
  );
  return {
    id: '0',
    type: TraceType.SUNBURST,
    selectors: selectors ?? defaultSelectors,
    data: nodes,
  };
}

function buildSankeyLayer(
  rows: Array<Record<string, unknown>>,
  selectors: string | string[] | undefined,
  panel?: PanelContext,
  chart?: AnyChartInstance,
): MaidrLayer {
  const data: FlowPoint[] = rows
    .filter(isDrawnFlow)
    .map(r => ({
      source: asString(r.from),
      target: asString(r.to),
      value: asNumber(r.weight),
    }));

  const scope = panelScope(panel);
  const stamp = panelStampPrefix(panel);
  const defaultSelectors = data.map(
    (_, i) => `${scope}[${SANKEY_ATTR}="${stamp}0-${i}"]`,
  );
  const columns = chart ? readDrawnSankeyColumns(chart, data) : undefined;
  return {
    id: '0',
    type: TraceType.SANKEY,
    selectors: selectors ?? defaultSelectors,
    ...(columns ? { flowOptions: { columns } } : {}),
    data,
  };
}

/**
 * The columns a drawn sankey put its nodes in, left to right, each naming its
 * nodes top to bottom.
 *
 * AnyChart lays a sankey out as d3-sankey's `justify` alignment does: every
 * node nothing leaves is drawn in the last column, and each column is reordered
 * over 32 passes that shorten the ribbons. Neither follows from the data
 * alone, and MAIDR's own reading of the flows — a node one column past its
 * furthest feeder — put the example's Losses, fed only by Coal, in the middle
 * column beside Electricity and Heat, where AnyChart draws it in the last. So
 * the columns are read off the drawing: each node's label is drawn centred on
 * the node and names it, so the labels' centres place the nodes. What they
 * give is then checked against the flows (see {@link columnsFitFlows}).
 *
 * @param chart - The sankey, drawn
 * @param flows - Its flows, which between them name every node
 * @returns The columns, or `undefined` when some node's label is not found
 *   exactly once — the chart is not drawn yet, its labels are off or
 *   reformatted, or another text on the chart reads the same — or when the
 *   columns the labels give cannot be the chart's, and MAIDR derives the
 *   columns itself
 */
function readDrawnSankeyColumns(
  chart: AnyChartInstance,
  flows: FlowPoint[],
): string[][] | undefined {
  const svg = resolveContainerElement(chart)?.querySelector('svg');
  if (!svg)
    return undefined;

  const names = new Set(flows.flatMap(flow => [String(flow.source), String(flow.target)]));
  const nodes: Array<{ name: string; x: number; y: number }> = [];
  for (const text of queryMarks(svg, 'text')) {
    const name = (text.textContent ?? '').trim();
    if (!names.has(name))
      continue;
    const box = readDrawnBox(text);
    if (!box || nodes.some(node => node.name === name))
      return undefined;
    nodes.push({ name, x: box.left + box.width / 2, y: box.top + box.height / 2 });
  }
  if (nodes.length !== names.size)
    return undefined;

  nodes.sort((a, b) => a.x - b.x);
  const columns: Array<typeof nodes> = [];
  for (const node of nodes) {
    const column = columns[columns.length - 1];
    if (column && Math.abs(node.x - column[0].x) <= DRAWN_BOX_TOLERANCE_PX)
      column.push(node);
    else
      columns.push([node]);
  }
  const drawn = columns.map(column => column.sort((a, b) => a.y - b.y).map(node => node.name));
  return columnsFitFlows(drawn, flows) ? drawn : undefined;
}

/**
 * Whether columns read off a sankey's labels can be the ones it drew.
 *
 * A sankey draws each node at least one column past every node feeding it and
 * leaves no column empty between the first and the last, so every flow runs
 * from one column to a later one, and there are as many columns as the longest
 * chain of flows has nodes. Labels moved off the middle of their nodes, which
 * split a column by the widths of its labels, or measured in a transformed
 * group, give columns that fail one of the two.
 *
 * @param columns - The columns, left to right
 * @param flows - The flows between their nodes
 * @returns True when the columns agree with the flows
 */
function columnsFitFlows(columns: string[][], flows: FlowPoint[]): boolean {
  const columnOf = new Map<string, number>();
  columns.forEach((column, c) => column.forEach(name => columnOf.set(name, c)));
  const runsRight = flows.every(flow =>
    (columnOf.get(String(flow.source)) ?? Number.POSITIVE_INFINITY)
    < (columnOf.get(String(flow.target)) ?? Number.NEGATIVE_INFINITY));
  if (!runsRight)
    return false;

  // Every flow runs right, so a node's feeders all sit in earlier columns and
  // the longest chain to it is known by the time it is reached.
  const chain = new Map<string, number>();
  for (const name of columns.flat()) {
    const fed = flows
      .filter(flow => String(flow.target) === name)
      .map(flow => chain.get(String(flow.source)) ?? 0);
    chain.set(name, 1 + Math.max(0, ...fed));
  }
  return columns.length === Math.max(...chain.values());
}

/**
 * Build a GANTT layer from a gantt chart's task tree.
 *
 * The lanes are NESTED, one array per row of the chart, which is what lets an
 * empty one survive: a task with no dates — a heading, a row whose work has
 * not been scheduled — is a real statement about a plan, and a flat list
 * grouped by lane cannot make it. Every lane is named in `lanes` in the same
 * order for the same reason, since an empty lane holds no interval to carry
 * its own name in `x`.
 *
 * The ends are restated in whole days (or hours, on a schedule short enough to
 * need them) rather than left as the milliseconds the tree holds, and the unit
 * is named alongside them — see {@link resolveGanttScale}. The x axis carries
 * a formatter that turns a position back into a date, so a reader is told when
 * a task runs as well as how long it takes.
 *
 * The selectors are emitted as an ARRAY, one exact-match entry per interval in
 * lane order: `GanttTrace` slices the resolved elements lane by lane, so the
 * order they arrive in is the reading, and it withdraws the highlight entirely
 * unless the count matches exactly.
 *
 * @param lanes - The schedule's rows, in draw order
 * @param selectors - Caller-supplied selector override, when there is one
 * @param panel - The owning panel, in multi-panel mode
 * @returns The MAIDR gantt layer
 */
function buildGanttLayer(
  lanes: GanttLane[],
  selectors: string | string[] | undefined,
  panel?: PanelContext,
): MaidrLayer {
  const scale = resolveGanttScale(lanes);
  const points: GanttPoint[][] = lanes.map(lane =>
    lane.spans.map(span => ({
      x: lane.name,
      start: span.start / scale.perUnit,
      end: span.end / scale.perUnit,
      ...(span.label && span.label !== lane.name ? { label: span.label } : {}),
    })));

  const data: GanttData = {
    points,
    lanes: lanes.map(lane => lane.name),
    unit: scale.unit,
    // The rows are drawn from the top, in this order. Said outright for the
    // schedule whose bars cannot be told apart, which then has no highlight
    // to measure the order from.
    firstLane: 'top',
  };

  const scope = panelScope(panel);
  const stamp = panelStampPrefix(panel);
  const defaultSelectors: string[] = [];
  points.forEach((lane, index) => {
    lane.forEach((_, interval) => {
      defaultSelectors.push(
        `${scope}[${GANTT_ATTR}="${stamp}${index}-${interval}"]`,
      );
    });
  });

  const offsetMs = readOutputTimezoneOffset() * MS_PER_MINUTE;
  return {
    id: '0',
    type: TraceType.GANTT,
    // A schedule runs its bars left to right, which puts the dates on x and
    // the lanes on y — the opposite of the trace's own default.
    orientation: Orientation.HORIZONTAL,
    selectors: selectors ?? defaultSelectors,
    // The positions stay readable as dates even though the lengths are now
    // counted in units: without this an end announces as the unit count it
    // is, which says how far along the axis a task sits and not when it runs.
    // Formatted in the zone AnyChart draws its timeline in: UTC, shifted by
    // `anychart.format.outputTimezone()` when the page sets one (see
    // {@link readOutputTimezoneOffset}). Formatted in the reader's own zone, a
    // schedule of UTC midnights was announced a day early everywhere west of
    // Greenwich.
    axes: {
      x: {
        format: {
          function: `return new Date(value * ${scale.perUnit}${
            offsetMs === 0 ? '' : ` ${offsetMs < 0 ? '+' : '-'} ${Math.abs(offsetMs)}`
          }).${
            scale.perUnit === MS_PER_HOUR
              ? 'toLocaleString'
              : 'toLocaleDateString'
          }(undefined, { timeZone: 'UTC' })`,
        },
      },
    },
    data,
  };
}

/** One step of a waterfall, before its running total has been worked out. */
interface WaterfallStep {
  /** The category the step is drawn at. */
  x: string;
  /** Whatever the chart's data mode says this row's `value` means. */
  value: number;
  /** Whether the step restates the running total rather than changing it. */
  isTotal: boolean;
}

/**
 * The chart's waterfall series, with their chart-wide indices.
 *
 * Returns nothing for a chart with no series API at all, which is how every
 * single-dataset chart type answers: the stampers run over whatever chart they
 * are given, and asking a pie for its series count throws.
 *
 * @param chart - The chart to inspect
 * @returns Its waterfall series, in chart order
 */
function collectWaterfallSeries(
  chart: AnyChartInstance,
): Array<{ series: AnyChartSeries; index: number }> {
  return collectSeriesOfType(chart, WATERFALL_SERIES_TYPES)
    .filter(({ series }) => isDrawnSeries(series));
}

/**
 * Reduce a waterfall chart's series to one step per category.
 *
 * A waterfall carrying several series stacks them within each category, and the
 * bridge it draws still runs one step per category: the contribution at a step
 * is everything the series add there together, and the total it arrives at is
 * the same number whichever series contributed it. Summing is therefore what
 * the chart itself does, not an approximation of it — and `WaterfallTrace` has
 * no series dimension to spend the breakdown on anyway.
 *
 * Rows with no numeric value are dropped: AnyChart draws no bar for one, and
 * folding it in as a zero would announce a step the chart never made.
 *
 * @param entries - The chart's waterfall series
 * @returns One step per category, in first-appearance order
 */
function aggregateWaterfallRows(
  entries: Array<{ series: AnyChartSeries; index: number }>,
): WaterfallStep[] {
  const steps: WaterfallStep[] = [];
  const byCategory = new Map<string, WaterfallStep>();

  for (const { series } of entries) {
    for (const row of extractRawRows(series)) {
      const value = Number(row.value ?? row.y);
      if (!Number.isFinite(value))
        continue;
      const x = asString(row.x ?? row.name ?? row._index);
      const existing = byCategory.get(x);
      if (existing) {
        existing.value += value;
        existing.isTotal = existing.isTotal || Boolean(row.isTotal);
      } else {
        const step: WaterfallStep = { x, value, isTotal: Boolean(row.isTotal) };
        byCategory.set(x, step);
        steps.push(step);
      }
    }
  }
  return steps;
}

/**
 * Build ONE waterfall layer from every waterfall series on a chart.
 *
 * The running total is accumulated here because `WaterfallPoint` fixes `start`
 * and `end` as absolute positions on the value axis, while AnyChart's default
 * `dataMode` of `'diff'` hands out contributions. In `'absolute'` mode it hands
 * out the totals instead and the contribution is the difference — the same two
 * readings every waterfall producer disagrees about, resolved once here rather
 * than left for the trace to guess at.
 *
 * The first step is read as a total whether or not its row says so, which is
 * what AnyChart does too: there is nothing to carry into the first bar, so it
 * sits on the baseline and states the value it opens at.
 *
 * @param entries - The chart's waterfall series, with their chart-wide indices
 * @param chart - The chart they belong to, consulted for its data mode
 * @param selectors - Caller-supplied selector override, when there is one
 * @param panel - The owning panel, in multi-panel mode
 * @returns The single MAIDR layer holding every step
 */
function buildWaterfallLayer(
  entries: Array<{ series: AnyChartSeries; index: number }>,
  chart: AnyChartInstance,
  selectors: string | string[] | undefined,
  panel?: PanelContext,
): MaidrLayer {
  let dataMode: string | undefined;
  let totalsAreAbsolute = false;
  try {
    dataMode = chart.dataMode?.();
    totalsAreAbsolute = chart.drawTotalsAsAbsolute?.() ?? false;
  } catch {
    // A chart that does not answer is on AnyChart's own defaults.
    dataMode = undefined;
  }
  const readsAbsolute = dataMode === 'absolute';

  let running = 0;
  const data: WaterfallPoint[] = aggregateWaterfallRows(entries).map((step, i) => {
    const isTotal = i === 0 || step.isTotal;
    // `drawTotalsAsAbsolute` makes a marked total state its OWN value and leave
    // the running total where it was — the chart draws a bar of that height and
    // carries on from where it left off, so a reading that accumulated it would
    // announce a total the chart never reached.
    const restates = isTotal && totalsAreAbsolute && i > 0;
    const end = restates || readsAbsolute ? step.value : running + step.value;
    // A total sits on the baseline rather than floating, so its bar spans the
    // whole running total and its `delta` is that total — which is what
    // `end - start` gives once `start` is zero.
    const start = isTotal ? 0 : running;
    if (!restates)
      running = end;
    return {
      x: step.x,
      start,
      end,
      delta: end - start,
      kind: (isTotal ? 'total' : end - start < 0 ? 'decrease' : 'increase') as WaterfallKind,
    };
  });

  const defaultSelector
    = `${panelScope(panel)}[${WATERFALL_ATTR}^="${panelStampPrefix(panel)}0-"]`;
  return {
    id: String(entries[0].index),
    type: TraceType.WATERFALL,
    selectors: selectors ?? defaultSelector,
    data,
  };
}

/** A marimekko's two-way table, read off its series. */
interface MosaicTable {
  /** The categories, in first-appearance order — one column each. */
  categories: string[];
  /** What each series is called, when it is called anything. */
  names: Array<string | undefined>;
  /** The values, indexed `[series][category]`, `NaN` for a gap. */
  values: number[][];
}

/**
 * The chart's marimekko series, with their chart-wide indices.
 *
 * @param chart - The chart to inspect
 * @returns Its `mekko` series, in chart order
 */
function collectMosaicSeries(
  chart: AnyChartInstance,
): Array<{ series: AnyChartSeries; index: number }> {
  return collectSeriesOfType(chart, MOSAIC_SERIES_TYPES)
    .filter(({ series }) => isDrawnSeries(series));
}

/**
 * Read a marimekko's series into the rectangular table it was drawn from.
 *
 * `SegmentedTrace` navigates a grid, so every series needs a value at every
 * category even where its own rows have none. A category a series does not
 * carry, and a row {@link readMagnitude} reads as a gap (`null`, absent,
 * `NaN`, `true` or a string that is not a number), becomes `NaN`. Measured on AnyChart 8.13.0, a
 * marimekko draws no tile for either, and the column is as wide as the other
 * series' values make it. Read as 0, the reader heard "0" for a tile the chart
 * does not have. The column totals leave a gap out, and the segmented trace
 * pairs tiles with cells passing over a gap as it passes over a zero
 * (`isDomOmittable`), so the highlight is paired as before.
 *
 * @param entries - The chart's marimekko series
 * @returns The table, indexed `[series][category]`
 */
function readMosaicTable(
  entries: Array<{ series: AnyChartSeries; index: number }>,
): MosaicTable {
  const categories: string[] = [];
  const seen = new Set<string>();
  const rows = entries.map(({ series }) => {
    const byCategory = new Map<string, number>();
    for (const row of extractRawRows(series)) {
      const x = asString(row.x ?? row.name ?? row._index);
      if (!seen.has(x)) {
        seen.add(x);
        categories.push(x);
      }
      byCategory.set(x, readMagnitude(row) ?? Number.NaN);
    }
    return byCategory;
  });

  return {
    categories,
    names: entries.map(({ series }) => readSeriesName(series)),
    values: rows.map(byCategory =>
      categories.map(category => byCategory.get(category) ?? Number.NaN)),
  };
}

/**
 * Whether a marimekko or a stacked area chart draws its first series at the
 * top of each stack.
 *
 * Measured on AnyChart 8.13: `mekko()`, `mosaic()` and `barmekko()` all do,
 * and so does a stacked `area()` (on the stacked area example Desktop,
 * declared first, is the top band), and an inverted y scale or
 * `yScale().stackDirection('reverse')` each puts the first series at the
 * bottom instead.
 *
 * @param chart - The marimekko or the stacked area chart
 * @returns True when the first series is drawn at the top of a stack
 */
function stacksFirstSeriesOnTop(chart: AnyChartInstance): boolean {
  let inverted = false;
  let reversed = false;
  try {
    const scale = chart.yScale?.();
    inverted = scale?.inverted?.() === true;
    reversed = scale?.stackDirection?.() === 'reverse';
  } catch {
    // A chart that does not answer is on AnyChart's own defaults.
  }
  return inverted === reversed;
}

/**
 * Build ONE mosaic layer from every marimekko series on a chart.
 *
 * A marimekko is a stacked bar chart whose bar WIDTHS also carry data, and the
 * width is the one number the rows do not hold: AnyChart derives it from the
 * table, drawing each column at its share of every observation. So it is
 * computed the same way here — the column's total over the grand total — and
 * carried on every cell of the column, which is where the grammar puts it.
 *
 * A reader given only the segment heights has half the table: the conditional
 * proportions without the group sizes they were computed from, so a category of
 * six and one of six hundred read identically.
 *
 * `count` is deliberately not emitted. A marimekko is usually drawn from a
 * contingency table, but AnyChart takes any measure at all, and declaring one
 * would put "Count 42.5" in the announcement for a chart of revenue.
 *
 * The rows run from the bottom of a column up. `MosaicTrace` reads row 0 as
 * the bottom tile and Up as the next row, while AnyChart stacks a marimekko's
 * series from the top down unless its y scale says otherwise (see
 * {@link stacksFirstSeriesOnTop}). Emitted in series order, Up moved down the
 * drawing and the reader started on the top tile. A layer given the caller's
 * own selector keeps series order, which is the order that selector's tiles
 * are paired with the rows in.
 *
 * @param entries - The chart's marimekko series, with their chart-wide indices
 * @param chart - The chart they belong to, consulted for its y scale
 * @param selectors - Caller-supplied selector override, when there is one
 * @param panel - The owning panel, in multi-panel mode
 * @returns The single MAIDR layer holding the whole table
 */
function buildMosaicLayer(
  entries: Array<{ series: AnyChartSeries; index: number }>,
  chart: AnyChartInstance,
  selectors: string | string[] | undefined,
  panel?: PanelContext,
): MaidrLayer {
  const table = readMosaicTable(entries);
  const columnTotals = table.categories.map((_, c) =>
    table.values.reduce((total, row) => total + (Number.isFinite(row[c]) ? row[c] : 0), 0));
  const grandTotal = columnTotals.reduce((total, column) => total + column, 0);

  const rowOf = (s: number): MosaicPoint[] =>
    table.values[s].map((value, c) => ({
      x: table.categories[c],
      y: value,
      z: table.names[s] ?? `Series ${s + 1}`,
      // A grand total of zero has no shares to report, and 0/0 would announce
      // every column as NaN% of the chart.
      ...(grandTotal > 0 ? { width: columnTotals[c] / grandTotal } : {}),
    }));
  const seriesOrder = table.values.map((_, s) => s);

  if (selectors !== undefined) {
    // A caller's selector is resolved in document order and paired with the
    // rows one row after another, and AnyChart draws the tiles a series at a
    // time, first series first. So the rows stay in series order here: turned
    // round, the bottom row would be paired with the top series' tiles.
    return {
      id: String(entries[0].index),
      type: TraceType.MOSAIC,
      selectors,
      data: seriesOrder.map(rowOf),
      domMapping: { order: 'row' },
    };
  }

  // The series in the order their tiles sit up a column.
  const bottomUp = stacksFirstSeriesOnTop(chart) ? seriesOrder.reverse() : seriesOrder;
  const data = bottomUp.map(rowOf);

  // One selector per cell, naming the tile `stampMosaicAttributes` stamped
  // with that cell's series and category: the tiles sit in the DOM top series
  // first, the opposite of the rows, so they are named rather than counted
  // off. A cell with no positive value has no tile.
  const scope = panelScope(panel);
  const stamp = panelStampPrefix(panel);
  const grid = bottomUp.map(s =>
    table.values[s].map((value, c) => (Number.isFinite(value) && value > 0
      ? `${scope}[${MOSAIC_ATTR}="${stamp}${s}-${c}"]`
      : null)));
  return {
    id: String(entries[0].index),
    type: TraceType.MOSAIC,
    selectors: grid,
    data,
  };
}

/**
 * The chart's bar series, when the caller has declared it a diverging chart.
 *
 * Declared rather than detected. AnyChart has no diverging chart type: the
 * idiom is a stacked `anychart.bar()` whose two series straddle zero, which is
 * indistinguishable from a stacked bar chart that happens to contain negative
 * values. A diverging trace replaces the sign in every announcement with the
 * name of a side, so a wrong guess would not merely rename the chart — it
 * would remove the one clue a reader has that the reading is wrong.
 *
 * Two sides are required, because that is what the reading is: the balance
 * MAIDR announces is a difference between exactly two. A chart with fewer
 * keeps its ordinary bar layers and says why.
 *
 * @param chart - The chart to inspect
 * @param options - Binder options, consulted for the opt-in
 * @returns Its bar series, in chart order, or nothing when the chart is not
 * the two-sided one this reading assumes
 */
function collectDivergingSeries(
  chart: AnyChartInstance,
  options?: AnyChartBinderOptions,
): Array<{ series: AnyChartSeries; index: number }> {
  if (options?.diverging !== true)
    return [];

  const entries = collectSeriesOfType(chart, DIVERGING_SERIES_TYPES)
    .filter(({ series }) => isDrawnSeries(series));
  if (entries.length >= 2)
    return entries;

  console.warn(
    `[maidr/anychart] \`diverging\` was requested but this chart draws ${entries.length} `
    + 'bar series, and a diverging chart is two sides read against each other. '
    + 'Reading it as an ordinary bar chart instead.',
  );
  return [];
}

/**
 * Build ONE diverging layer from the bar series that straddle zero.
 *
 * A layer per series would lose the whole reading: `DivergingTrace` extends
 * the segmented bar, so the sides are its rows and the categories its columns,
 * and the balance between them — which side is ahead at each category, and by
 * how much — is computed down a column of that grid. Split across layers there
 * is no column to compute it from.
 *
 * The values are emitted SIGNED, exactly as the chart draws them. That is the
 * one thing this trace type needs that a stacked bar does not: the pitch takes
 * the magnitude and the announcement names the side, so a cohort of two
 * million on the left sounds bigger than one of ten thousand on the right
 * rather than lower.
 *
 * Each point carries its series' name in `z`, which is what the announcement
 * calls the side. An unnamed series carries the empty string, leaving
 * `DivergingTrace`'s own "left" / "right" fallback in charge — the one place
 * that decision is already made.
 *
 * @param entries - The chart's bar series, with their chart-wide indices
 * @param selectors - Caller-supplied selector override, when there is one
 * @param panel - The owning panel, in multi-panel mode
 * @returns The single MAIDR layer holding both sides
 */
function buildDivergingLayer(
  entries: Array<{ series: AnyChartSeries; index: number }>,
  selectors: string | string[] | undefined,
  panel?: PanelContext,
  horizontal = false,
): MaidrLayer {
  // A tornado chart is the ordinary way to draw one of these -- categories
  // down the page, the two sides growing left and right -- and a diverging
  // bar is in the bar family, so the exchange `buildBarLayer` makes applies
  // here too rather than only the announcement.
  const data: SegmentedPoint[][] = entries.map(({ series }) => {
    const name = readSeriesName(series) ?? '';
    return extractRawRows(series).map((r) => {
      const category = asString(r.x ?? r.name ?? r._index);
      // AnyChart draws no bar for a row with no value. `NaN` is the gap
      // `buildBarLayer` writes: `DivergingTrace` reads it as missing and
      // leaves it out of the balance.
      const magnitude = readMagnitude(r) ?? Number.NaN;
      return horizontal
        ? { x: magnitude, y: category, z: name }
        : { x: category, y: magnitude, z: name };
    });
  });

  const defaultSelector = `${panelScope(panel)}[${BAR_ATTR}]`;
  return {
    id: String(entries[0].index),
    type: TraceType.DIVERGING,
    ...(horizontal ? { orientation: Orientation.HORIZONTAL } : {}),
    selectors: selectors ?? defaultSelector,
    data,
    // `stampBarAttributes` walks the bars series-major, which is the order
    // AnyChart renders them in, and the sides are declared left first — the
    // order a producer naturally writes them and the one `DivergingTrace`
    // already defaults to. Both are said out loud here rather than relied on:
    // the failure is silent and visual-only, since audio, text and braille
    // never go through the element mapping.
    domMapping: { order: 'row', groupDirection: 'forward' },
  };
}

/**
 * Build a RADAR or POLAR_AREA layer from one series of a radial chart.
 *
 * The points are a line's, unchanged: `RadarTrace` extends `LineTrace` and
 * reads the same `LinePoint[][]`, computing the spoke angles itself from the
 * series it is handed. What the type buys is an announcement that says "radar"
 * rather than "line chart" — and, because the spokes are evenly spaced around a
 * circle, panning that goes out and back rather than sweeping left to right.
 *
 * @param series - The AnyChart series to convert
 * @param seriesIndex - Index of the series within its chart, used as the layer id
 * @param variant - {@link TraceType.RADAR} or {@link TraceType.POLAR_AREA}
 * @param selectors - The layer's selectors, already resolved by the caller
 * @param rows - The rows AnyChart places on the circle (see
 * {@link readPlacedRadialRows})
 * @returns The MAIDR radial layer
 */
function buildRadarLayer(
  series: AnyChartSeries,
  seriesIndex: number,
  variant: TraceType.RADAR | TraceType.POLAR_AREA,
  selectors: string | string[] | undefined,
  rows: Array<Record<string, unknown>>,
): MaidrLayer {
  return {
    ...buildLineLayer(series, seriesIndex, selectors, false, rows),
    type: variant,
  };
}

/**
 * The default highlight selector for one series of a radial chart: the
 * attribute {@link stampRadarAttributes} writes, one per mark in spoke order.
 *
 * Built here rather than inside {@link buildRadarLayer} because a caller who
 * passed an explicit `selectors` array may deliberately have left this series
 * out, and a builder that filled the gap with its own default would highlight a
 * series the caller asked it not to.
 *
 * @param seriesIndex - Index of the series within its chart
 * @param panel - The owning panel, in multi-panel mode
 * @returns The attribute selector for that series' marks
 */
function radarSelector(seriesIndex: number, panel?: PanelContext): string {
  return `${panelScope(panel)}[${RADAR_ATTR}^="${panelStampPrefix(panel)}${seriesIndex}-"]`;
}

// ---------------------------------------------------------------------------
// Layer builder dispatch
// ---------------------------------------------------------------------------

/**
 * Dispatch to the per-type layer builder. The `traceType` union is limited
 * to what {@link mapSeriesType} can return, so the switch is exhaustive and
 * needs no `default` — adding a new AnyChart trace type is a compile error
 * until a matching case is added here.
 */
function buildLayer(
  chart: AnyChartInstance,
  series: AnyChartSeries,
  seriesIndex: number,
  traceType: AnyChartTraceType,
  selectors: string | string[] | undefined,
  panel?: PanelContext,
  invertedCategories = false,
  horizontal = false,
): MaidrLayer {
  switch (traceType) {
    case TraceType.BAR:
      return buildBarLayer(series, seriesIndex, selectors, invertedCategories, panel, horizontal);
    case TraceType.DOT:
    case TraceType.LOLLIPOP:
      return buildDotLayer(series, seriesIndex, traceType, selectors, horizontal);
    case TraceType.DUMBBELL:
      return buildDumbbellLayer(series, seriesIndex, selectors, horizontal);
    case TraceType.LINE:
      return buildLineLayer(series, seriesIndex, selectors, invertedCategories);
    case TraceType.AREA:
      return buildAreaLayer(series, seriesIndex, selectors, invertedCategories);
    case TraceType.STEP:
      return buildStepLayer(series, seriesIndex, selectors, invertedCategories);
    case TraceType.SCATTER:
      return buildScatterLayer(series, seriesIndex, selectors);
    case TraceType.BOX:
      return buildBoxLayer(series, seriesIndex, selectors, panel);
    case TraceType.HEATMAP:
      return buildHeatmapLayer(series, seriesIndex, selectors);
    case TraceType.CANDLESTICK:
      return buildCandlestickLayer(series, seriesIndex, selectors, panel);
    // The one builder that needs the chart as well as the series: a region's
    // name lives in the geodata the CHART was bound to, never in the row.
    case TraceType.CHOROPLETH:
      return buildChoroplethLayer(chart, series, seriesIndex, selectors, panel);
    case TraceType.PIE:
      return buildPieLayer(extractRawRows(series), seriesIndex, selectors, panel, chart);
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * What a pie's two dimensions are called when the chart names neither. A pie
 * is bound to no axis, so there is no axis title to extract — these name what
 * each dimension actually holds rather than leaving the slices unlabelled.
 */
const PIE_AXIS_FALLBACKS = { x: 'Label', y: 'Value' };

/**
 * What a funnel's two dimensions are called when the chart names neither. Like
 * a pie, a funnel is bound to no axis, so there is no axis title to extract.
 * It lies on its side, so the count is its `x` and the stage its `y`.
 */
const FUNNEL_AXIS_FALLBACKS = { x: 'Count', y: 'Stage' };

/**
 * What a tag cloud's two dimensions are called when the chart names neither.
 * A cloud draws its magnitude as a font size rather than against a scale, so
 * it has no axis to borrow a title from either.
 */
const WORD_CLOUD_AXIS_FALLBACKS = { x: 'Term', y: 'Weight' };

/**
 * What a sankey's two dimensions are called when the chart names neither. A
 * sankey is bound to no axis either: its horizontal position is the stage a
 * node was sorted into and its vertical extent is the throughput, and neither
 * is drawn against a scale a title could hang on.
 */
const SANKEY_AXIS_FALLBACKS = { x: 'Node', y: 'Flow' };

/**
 * What a sunburst's two dimensions are called when the chart names neither. A
 * sunburst is bound to no axis: its rings are a hierarchy rather than
 * positions on a scale, and AnyChart's sunburst has no `xAxis()` / `yAxis()`
 * to borrow a title from.
 */
const SUNBURST_AXIS_FALLBACKS = { x: 'Node', y: 'Value' };

/**
 * What a circle packing's two dimensions are called when the chart names
 * neither. Like the sunburst it is bound to no axis: its circles are a
 * hierarchy rather than positions on a scale.
 */
const PACK_AXIS_FALLBACKS = { x: 'Node', y: 'Value' };

/**
 * What a choropleth's two dimensions are called when the chart names neither.
 * A map is bound to no axis: its regions are places rather than positions on a
 * scale, and AnyChart's map chart has no `xAxis()` / `yAxis()` to borrow a
 * title from.
 */
const CHOROPLETH_AXIS_FALLBACKS = { x: 'Region', y: 'Value' };

/**
 * What a gantt's two dimensions are called when the chart names neither. A
 * gantt draws its own timeline header rather than an `xAxis()` / `yAxis()`
 * pair, so there is no axis title to extract; a resource chart's rows are
 * named separately, because what they hold is who is booked rather than what
 * is to be done.
 */
const GANTT_PROJECT_AXIS_FALLBACKS = { x: 'Date', y: 'Task' };
const GANTT_RESOURCE_AXIS_FALLBACKS = { x: 'Date', y: 'Resource' };

/**
 * The fallbacks for the trace types a SERIES can produce that are bound to no
 * axis. Looked up by trace type so the series loop states the rule once
 * instead of asking about each of them in turn.
 */
const AXIS_FALLBACKS_BY_TYPE: Partial<
  Record<AnyChartTraceType, { x: string; y: string }>
> = {
  [TraceType.PIE]: PIE_AXIS_FALLBACKS,
  [TraceType.CHOROPLETH]: CHOROPLETH_AXIS_FALLBACKS,
};

/**
 * The first AnyChart major version the adapter reads and highlights.
 *
 * Measured on 7.14.4 against 8.0.0, 8.13.0 and 9.0.0. AnyChart 7 writes no
 * `ac_layer_*` / `ac_rect_*` / `ac_path_*` ids on its SVG elements, which is
 * how the heat map, pie, candlestick, funnel, radar, waterfall and marimekko
 * stampers find their marks, so on 7.14.4 those charts are read and navigated
 * but nothing is outlined. It also names chart and series types in camel case
 * (`heatMap`, `tagCloud`, `rangeColumn`) where 8.0 onwards uses hyphens, so a
 * range series and a tag cloud are not read. Bar, line,
 * scatter, box, area and stick charts read and highlight there as on 8.x.
 * 8.0.0 matched 8.13.0 and 9.0.0 on every one of those charts.
 */
const MIN_ANYCHART_MAJOR = 8;

/** Whether {@link warnIfAnyChartTooOld} has already warned on this page. */
let warnedAnyChartTooOld = false;

/**
 * Warn once per page when the page's AnyChart is older than
 * {@link MIN_ANYCHART_MAJOR}.
 *
 * The version is read from the `anychart` global's `VERSION`
 * (`'7.14.4.1448'`), which every release measured carries. A page with no
 * such global, as one importing AnyChart's ES modules may be, is not warned:
 * those builds are 8.x or later. Nothing else changes on an old version: the
 * charts it does read correctly keep working.
 */
function warnIfAnyChartTooOld(): void {
  if (warnedAnyChartTooOld)
    return;
  let version: unknown;
  try {
    version = (globalThis as { anychart?: { VERSION?: unknown } }).anychart?.VERSION;
  } catch {
    return;
  }
  if (typeof version !== 'string')
    return;
  const major = Number.parseInt(version, 10);
  if (!Number.isFinite(major) || major >= MIN_ANYCHART_MAJOR)
    return;
  warnedAnyChartTooOld = true;
  console.warn(
    `[maidr/anychart] AnyChart ${version} is older than ${MIN_ANYCHART_MAJOR}.0, `
    + 'the first version this adapter supports. On AnyChart 7 heat maps, pies, '
    + 'candlesticks, funnels, radars, waterfalls and marimekkos are read but not '
    + 'highlighted, and range series and tag clouds are not read. Load AnyChart '
    + `${MIN_ANYCHART_MAJOR}.0 or later.`,
  );
}

/**
 * Build one {@link MaidrSubplot} from a single AnyChart chart instance.
 *
 * This is the per-chart body shared by {@link anyChartToMaidr} (single
 * panel, `panel === undefined`) and {@link anyChartsToMaidr} (one call per
 * grid cell). Axis titles are extracted per chart, with `options.axes`
 * acting as an override. In panel mode:
 *
 * - every default selector is scoped to the panel's SVG via
 *   {@link PANEL_ATTR} and the token-prefixed stamp values,
 * - layer ids are prefixed `<row>_<col>_` so they stay unique across the
 *   whole figure,
 * - the chart's own title is placed on the FIRST layer, which is what the
 *   core uses as the panel's display name in subplot summaries,
 * - `subplot.selector` points at the panel's SVG root so the core can
 *   resolve the panel container.
 *
 * @returns The subplot, or `null` when the chart has no convertible series.
 */
function buildSubplot(
  chart: AnyChartInstance,
  panel: PanelContext | undefined,
  options?: AnyChartBinderOptions,
): MaidrSubplot | null {
  warnIfAnyChartTooOld();
  const xAxisLabel = options?.axes?.x ?? extractAxisTitle(chart, 'x');
  const yAxisLabel = options?.axes?.y ?? extractAxisTitle(chart, 'y');
  const horizontal = drawsHorizontally(chart);

  /**
   * `fallbacks` name the two dimensions of a trace that is bound to no axis
   * (a pie), where the chart-level extraction has nothing to attach.
   */
  const attachAxes = (
    layer: MaidrLayer,
    fallbacks?: { x: string; y: string },
  ): void => {
    // A sideways layer names its axes the other way round. AnyChart calls the
    // category axis `xAxis()` on a bar chart as much as on a column chart --
    // it is the same axis object, drawn down the page instead of across it --
    // while MAIDR's `axes.x` names whichever axis the point's `x` is on, and
    // that is the magnitude here. Keyed on the layer's own orientation as
    // well as the chart's, so a line drawn inside a bar chart keeps naming
    // its category `x`: `LineTrace` has no orientation and its points were
    // not exchanged. A gantt declares `horz` on a chart type of its own,
    // which is not one of these, so its `Date` / `Task` pair is left alone.
    // A funnel is bound to no axis and lies on its side whatever the chart
    // type, so its own orientation decides.
    const swap = layer.orientation === Orientation.HORIZONTAL
      && (horizontal || layer.type === TraceType.FUNNEL);
    const x = (swap ? yAxisLabel : xAxisLabel) ?? fallbacks?.x;
    const y = (swap ? xAxisLabel : yAxisLabel) ?? fallbacks?.y;
    if (!x && !y)
      return;
    // Merged onto whatever the builder already put there, rather than
    // replacing it: a gantt's x axis arrives carrying the formatter that turns
    // its positions back into dates, and that is not a label's to discard.
    const axes = { ...layer.axes };
    if (x)
      axes.x = { ...axes.x, label: x };
    if (y)
      axes.y = { ...axes.y, label: y };
    layer.axes = axes;
  };

  const finalize = (built: MaidrLayer[]): MaidrSubplot => {
    const dated = isDateTimeScale(chart)
      ? built.map(layer => withDateTimeAxis(layer))
      : built;
    const layers = dated.map(layer => layer.type === TraceType.HEATMAP
      ? { ...layer, data: withHeatmapClusters(layer.data as HeatmapData, options) }
      : layer);
    if (panel) {
      for (const layer of layers) {
        // Layer ids must be unique across the WHOLE figure, not just within
        // one panel; prefix with the grid position (vegalite convention).
        layer.id = `${panel.row}_${panel.col}_${layer.id}`;
      }
      // The first layer's title is the panel's display name in the core's
      // subplot summaries (there is no subplot-level title field).
      const panelTitle = extractTitle(chart);
      if (layers.length > 0 && panelTitle && !layers[0].title)
        layers[0].title = panelTitle;
      return {
        layers,
        selector: `svg[${PANEL_ATTR}="${panel.token}"]`,
      };
    }
    return { layers };
  };

  // Heatmap is a single-dataset chart and does NOT expose
  // getSeriesCount()/getSeriesAt(). Detect it first and route to the
  // chart-level builder before touching the series API (which would throw
  // `e.getSeriesCount is not a function`).
  let chartType: string | undefined;
  try {
    chartType = chart.getType?.();
  } catch {
    chartType = undefined;
  }
  // Production AnyChart builds return `'heat-map'` from getType(); dev builds
  // may return `'heatmap'` / `'heat'`. Match by substring (as
  // stampHeatmapAttributes does) so all three route to the heatmap builder
  // rather than falling through to the series API (which heatmaps do not
  // implement).
  if (chartType?.includes('heat')) {
    const userHeatmapSelector = (options?.selectors?.[0] ?? undefined) as
      | string
      | string[]
      | undefined;
    const layer = buildHeatmapLayerFromChart(chart, userHeatmapSelector, panel);
    if (!layer)
      return null;
    attachAxes(layer);
    return finalize([layer]);
  }

  // A pie is the other single-dataset chart type: it exposes no series API
  // either, and reaching the `getSeriesCount()` fallback below would hand its
  // slices to the heatmap builder, which would emit a one-row heatmap. Route
  // it here, before the series API is touched.
  if (isPieChart(chart)) {
    const rows = readChartRows(chart);
    if (rows.length === 0)
      return null;
    const userPieSelector = (options?.selectors?.[0] ?? undefined) as
      | string
      | string[]
      | undefined;
    const layer = buildPieLayer(rows, 0, userPieSelector, panel, chart);
    attachAxes(layer, PIE_AXIS_FALLBACKS);
    return finalize([layer]);
  }

  // A funnel / pyramid and a tag cloud are single-dataset charts too, and
  // reaching the `getSeriesCount()` fallback below would hand their rows to
  // the heatmap builder — whose rows have an `x` and a `value` but no `y`, so
  // it would collapse them into a one-row heatmap and bind it without a word.
  // Route them here, before the series API is touched.
  const chartLevelSelector = (options?.selectors?.[0] ?? undefined) as
    | string
    | string[]
    | undefined;

  if (isFunnelChart(chart)) {
    const rows = readChartRows(chart);
    if (rows.length === 0)
      return null;
    const layer = buildFunnelLayer(rows, chartLevelSelector, panel);
    attachAxes(layer, FUNNEL_AXIS_FALLBACKS);
    return finalize([layer]);
  }

  if (isWordCloudChart(chart)) {
    const rows = readChartRows(chart);
    if (rows.length === 0)
      return null;
    const layer = buildWordCloudLayer(rows, chartLevelSelector, panel);
    attachAxes(layer, WORD_CLOUD_AXIS_FALLBACKS);
    return finalize([layer]);
  }

  // A sankey is a single-dataset chart as well: its flows live on
  // `chart.data()` and it exposes no series API, so the `getSeriesCount()`
  // fallback below would hand its `from` / `to` / `weight` rows to the heatmap
  // builder and bind a one-row heatmap without a word.
  // A graph whose edges draw arrows is a directed graph, read off the
  // chart's own node and edge data sets.
  if (isGraphChart(chart) && graphEdgesArrowed(chart)) {
    const layer = buildDirectedGraphLayerFromChart(chart);
    return layer ? finalize([layer]) : null;
  }

  if (isSankeyChart(chart)) {
    // Filtered here as well as in the builder so a chart whose every row is a
    // dropoff — or whose data has not loaded — is reported as unconvertible
    // rather than bound as a graph with no edges.
    const rows = readChartRows(chart).filter(isDrawnFlow);
    if (rows.length === 0)
      return null;
    const layer = buildSankeyLayer(rows, chartLevelSelector, panel, chart);
    attachAxes(layer, SANKEY_AXIS_FALLBACKS);
    return finalize([layer]);
  }

  // A sunburst is a tree chart like the gantt below rather than a table
  // chart: it exposes no series API either, so the `getSeriesCount()` fallback
  // would find nothing to read and bind the chart as an image (#1170).
  if (isSunburstChart(chart)) {
    const tree = readChartTree(chart);
    if (!tree)
      return null;
    const nodes = collectHierarchyNodes(tree);
    if (nodes.length === 0)
      return null;
    const layer = buildSunburstLayer(nodes, chartLevelSelector, panel);
    attachAxes(layer, SUNBURST_AXIS_FALLBACKS);
    return finalize([layer]);
  }

  // A circle packing is the third tree chart, and the one that names itself
  // least: no `getType()`, no series API, and a `data()` that hands back a
  // tree (#1170).
  if (isCirclePackingChart(chart)) {
    const tree = readChartTree(chart);
    if (!tree)
      return null;
    // `null` where a parent has two children of equal size: the packing draws
    // them as two circles of the same radius and labels only its root, so
    // which is which is not something the chart says. Announcing one node's
    // name over another's circle is worse than announcing nothing.
    const layout = collectPackLayout(tree);
    if (!layout)
      return null;
    const layer = buildPackLayer(layout, chartLevelSelector, panel);
    attachAxes(layer, PACK_AXIS_FALLBACKS);
    return finalize([layer]);
  }

  // A gantt is the last of the chart-level types, and the one furthest from
  // the rest: it has no series API to reach the loop below with, and its data
  // is a task tree rather than a data view — so the `getSeriesCount()`
  // fallback would route its schedule to the heatmap builder, which would find
  // no iterator and bind nothing at all.
  if (isGanttChart(chart)) {
    const tree = readChartTree(chart);
    if (!tree)
      return null;
    const lanes = collectGanttLanes(tree);
    // A plan whose every row is undated is not a schedule to read: the lanes
    // exist but nothing is booked in any of them, and a trace of empty lanes
    // announces a chart the reader cannot navigate anywhere within.
    if (lanes.every(lane => lane.spans.length === 0))
      return null;
    const layer = buildGanttLayer(lanes, chartLevelSelector, panel);
    attachAxes(
      layer,
      readChartType(chart) === 'gantt-resource'
        ? GANTT_RESOURCE_AXIS_FALLBACKS
        : GANTT_PROJECT_AXIS_FALLBACKS,
    );
    return finalize([layer]);
  }

  // A chart with no series API that none of the checks above recognised. Only
  // a heat map, named in another casing than the check at the top matches,
  // goes to the heat-map builder from here. Everything else used to go there
  // too: measured on AnyChart 8.0.0, 8.13.0 and 9.0.0, a venn diagram, a
  // circular and a linear gauge, a bullet and a sparkline each bound as a
  // heat map of one row, as AnyChart 7.14.4's tag cloud (`tagCloud`) did.
  let seriesCount = 0;
  try {
    seriesCount = chart.getSeriesCount();
  } catch {
    if (!chartType?.toLowerCase().includes('heat')) {
      warnUnsupportedChartType(chartType);
      return null;
    }
    const userHeatmapSelector = (options?.selectors?.[0] ?? undefined) as
      | string
      | string[]
      | undefined;
    const layer = buildHeatmapLayerFromChart(chart, userHeatmapSelector, panel);
    if (!layer)
      return null;
    attachAxes(layer);
    return finalize([layer]);
  }
  if (seriesCount === 0)
    return null;

  const layers: MaidrLayer[] = [];

  // Stacking is a property of the chart's y scale, so it is read once here
  // rather than per series. On a stacked chart the area series are collected
  // instead of emitted, because their bands only mean anything together —
  // see {@link buildStackedAreaLayer}.
  const areaVariant = resolveAreaVariant(chart);
  const stackedVariant = areaVariant === TraceType.AREA ? null : areaVariant;
  const stackedAreas: Array<{ series: AnyChartSeries; index: number }> = [];

  // Whether the categories are arranged around a circle. Like stacking this is
  // a chart-level fact the series cannot report — a radar's series call
  // themselves lines — so it is read once here and applied to each of them.
  const isRadial = isRadialChart(chart);
  const hasSelectorOverrides = (options?.selectors?.length ?? 0) > 0;

  // A waterfall's series are collected rather than emitted, for the reason the
  // stacked areas are: the chart draws ONE bridge, and each series is a
  // contribution to a step of it. See {@link buildWaterfallLayer}.
  const waterfalls: Array<{ series: AnyChartSeries; index: number }> = [];

  // A marimekko's series are collected for the same reason again: each one is a
  // level of every column, and the column widths — the second magnitude the
  // chart exists to show — only exist across the whole set.
  const mosaics: Array<{ series: AnyChartSeries; index: number }> = [];

  // A diverging chart's two sides are collected as well, because the balance
  // between them is read down a column of one grid. Unlike everything else
  // here this is declared rather than detected — see
  // {@link collectDivergingSeries} — so the set is resolved up front and the
  // loop skips whatever is in it.
  const divergings = collectDivergingSeries(chart, options);
  const divergingIndices = new Set(divergings.map(({ index }) => index));

  // A declared fan chart takes its band series with it wherever they sit, so
  // the fans are settled before any series is read.
  const fans = planAnyChartFans(chart, seriesCount);
  const fanBands = new Set([...fans.values()].flatMap(fan => fan.bands.map(band => band.index)));

  // A scatter with a series per category is one cloud, so its series are
  // settled up front as well and read as one layer where the first of them
  // stands (see {@link collectScatterCloud}).
  const cloud = isRadial || hasSelectorOverrides
    ? []
    : collectScatterCloud(chart, i => divergingIndices.has(i) || fanBands.has(i) || fans.has(i));
  const cloudIndices = new Set(cloud.map(({ index }) => index));

  for (let i = 0; i < seriesCount; i++) {
    const series = chart.getSeriesAt(i);
    if (!series)
      continue;

    // A series hidden with `enabled(false)`, or by a click on its legend
    // item, is not drawn, so it is not read either.
    if (!isDrawnSeries(series))
      continue;

    if (divergingIndices.has(i) || fanBands.has(i))
      continue;

    if (cloudIndices.has(i)) {
      if (cloud[0].index === i) {
        const layer = withSizeAxis(buildScatterCloudLayer(chart, cloud, panel), options);
        attachAxes(layer);
        layers.push(layer);
      }
      continue;
    }

    const fan = fans.get(i);
    if (fan) {
      const layer = buildFanLayer(series, i, fan);
      attachAxes(layer);
      layers.push(layer);
      continue;
    }

    // Guarded like every other `seriesType()` call in this file: the adapter
    // does not trust it, and unwrapped here the throw leaves `buildSubplot`,
    // `anyChartToMaidr` and `bindAnyChart` in turn, landing in the caller's
    // own page script — the chart is not bound, and nothing written after the
    // bind call runs either.
    let anyChartType = '';
    try {
      anyChartType = series.seriesType();
    } catch {
      console.warn(
        `[maidr/anychart] Series ${i} could not name its type. Skipping it.`,
      );
      continue;
    }

    if (anyChartType === 'waterfall') {
      waterfalls.push({ series, index: i });
      continue;
    }

    if (anyChartType === 'mekko') {
      mosaics.push({ series, index: i });
      continue;
    }

    // A radial chart's series are read as spokes whatever they call
    // themselves. `mapSeriesType` would answer LINE for the same series and
    // announce a radar as a line chart — a mis-description rather than a gap,
    // since every announcement it produces is fluent and wrong.
    if (isRadial) {
      const radialType = resolveRadialType(chart, anyChartType);
      if (radialType) {
        // A row AnyChart draws nothing for is not read: on a linear x scale
        // with string x values that is every row, and the layer would read
        // out a chart that shows no data (#1904).
        const radialRows = readPlacedRadialRows(chart, series);
        if (radialRows.unplaced > 0)
          warnUnplacedRadialRows(chart, series, i, radialRows);
        if (radialRows.placed.length === 0 && radialRows.unplaced > 0)
          continue;
        // With overrides present `resolveSelector` answers from them and never
        // reaches its own LINE fallback, which is what the trace type passed
        // here would otherwise select — and the line attribute is one the radar
        // stamper never writes.
        const radialSelectors = hasSelectorOverrides
          ? resolveSelector(i, TraceType.LINE, options, panel)
          : radarSelector(i, panel);
        const layer = buildRadarLayer(series, i, radialType, radialSelectors, radialRows.placed);
        attachAxes(layer);
        layers.push(layer);
        continue;
      }
    }

    // Whether a marker series is a dot plot or a point cloud is a question
    // about the chart's x scale, not about the series — the same shape as the
    // radial check above — so it is asked before the table, which can only
    // answer one of the two.
    const traceType = resolveMarkerVariant(chart, anyChartType)
      ?? mapSeriesType(anyChartType);
    if (!traceType) {
      console.warn(
        `[maidr/anychart] Unsupported AnyChart series type "${anyChartType}". Skipping series ${i}.`,
      );
      continue;
    }

    if (traceType === TraceType.AREA && stackedVariant !== null) {
      stackedAreas.push({ series, index: i });
      continue;
    }

    // Withheld for a series with no nameable mark, unless the caller named the
    // marks themselves -- they can see shapes this adapter cannot.
    const selectors = UNSTAMPABLE_SERIES_TYPES.has(anyChartType) && !hasSelectorOverrides
      ? undefined
      : resolveSelector(i, traceType, options, panel);
    // Only when the adapter owns the selectors: a caller who named the marks
    // themselves is describing their own chart, and replacing their list with
    // one built from the stamped attributes would discard what they said.
    // The bar family permutes its selectors; the line family declares its
    // point order instead, because one prefix names every marker of a series
    // and there is nothing to permute (#1035).
    const invertedCategories = REVERSIBLE_ON_INVERSION.has(traceType)
      && !hasSelectorOverrides
      && drawsCategoriesReversed(chart);
    const layer = withSizeAxis(buildLayer(
      chart,
      series,
      i,
      traceType,
      selectors,
      panel,
      invertedCategories,
      horizontal,
    ), options);

    // Attach axis labels.
    attachAxes(layer, AXIS_FALLBACKS_BY_TYPE[traceType]);

    // A line the series declared a precision-recall curve keeps its points
    // and its marks; only what is announced changes.
    const declared = (traceType === TraceType.LINE || traceType === TraceType.STEP)
      ? readSeriesDeclaration(series, i)
      : null;
    layers.push(declared?.type === TraceType.PR_CURVE
      ? asPrCurveLayer(layer, series, i, declared)
      : layer);
  }

  if (stackedVariant !== null && stackedAreas.length > 0) {
    const layer = buildStackedAreaLayer(
      stackedAreas,
      stackedVariant,
      stacksFirstSeriesOnTop(chart),
      options,
      panel,
    );
    attachAxes(layer);
    layers.push(layer);
  }

  if (waterfalls.length > 0) {
    const waterfallSelector = hasSelectorOverrides
      ? resolveSelector(waterfalls[0].index, TraceType.BAR, options, panel)
      : undefined;
    const layer = buildWaterfallLayer(waterfalls, chart, waterfallSelector, panel);
    // A bridge with no step is not a chart to bind: every row was missing.
    if ((layer.data as WaterfallPoint[]).length > 0) {
      attachAxes(layer);
      layers.push(layer);
    }
  }

  if (mosaics.length > 0) {
    const mosaicSelector = hasSelectorOverrides
      ? resolveSelector(mosaics[0].index, TraceType.BAR, options, panel)
      : undefined;
    const layer = buildMosaicLayer(mosaics, chart, mosaicSelector, panel);
    // A table with no column is not a chart to bind.
    if ((layer.data as MosaicPoint[][])[0]?.length > 0) {
      attachAxes(layer);
      layers.push(layer);
    }
  }

  if (divergings.length > 0) {
    const divergingSelector = hasSelectorOverrides
      ? resolveSelector(divergings[0].index, TraceType.BAR, options, panel)
      : undefined;
    const layer = buildDivergingLayer(divergings, divergingSelector, panel, horizontal);
    // A side with no category is not a chart to bind.
    if ((layer.data as SegmentedPoint[][])[0]?.length > 0) {
      attachAxes(layer);
      layers.push(layer);
    }
  }

  if (layers.length === 0)
    return null;

  return finalize(layers);
}

/**
 * Say that a chart is not read because the adapter does not know its type.
 *
 * @param chartType - What the chart's `getType()` returned, if anything
 */
function warnUnsupportedChartType(chartType: string | undefined): void {
  const named = chartType === undefined
    ? 'that does not name its type'
    : `type "${chartType}"`;
  console.warn(
    `[maidr/anychart] Unsupported AnyChart chart ${named}: it has no series `
    + 'and is not one of the single-dataset charts this adapter reads. '
    + 'The chart is not bound.',
  );
}

// ---------------------------------------------------------------------------
// Declared readings: series.meta('maidr')
// ---------------------------------------------------------------------------

/** How the shared declaration reader names this adapter in its warnings. */
const DECLARATION_ADAPTER = 'AnyChart';

/** The AnyChart series types a fan chart's bands are drawn with. */
const RANGE_AREA_SERIES_TYPES = new Set(['range-area', 'range-spline-area', 'range-step-area']);

/** The AnyChart series types a precision-recall curve or a fan's median is drawn with. */
const CURVE_SERIES_TYPES = new Set(['line', 'spline', 'step-line']);

/** How a warning names a series. */
function seriesRefOf(series: AnyChartSeries, index: number): string {
  let id: unknown;
  try {
    id = series.id();
  } catch {
    id = undefined;
  }
  return typeof id === 'string' && id !== '' ? `series "${id}"` : `series ${index}`;
}

/**
 * The co-located declaration a series carries in AnyChart's own metadata
 * slot, `series.meta('maidr', { ... })`, when it is one this adapter reads.
 *
 * Measured on AnyChart 8.14.1: `meta` keeps the object it was given and hands
 * it back unchanged. Only the two readings an AnyChart series draws with an
 * ordinary line are declarable -- a precision-recall curve and a fan chart's
 * median -- and any other type is reported as undrawn by the shared reader.
 *
 * @param series - The series
 * @param index - Its index, for a warning
 * @returns The declaration, or null
 */
function readSeriesDeclaration(
  series: AnyChartSeries,
  index: number,
): PrCurveDeclaration | PercentileBandDeclaration | null {
  let raw: unknown;
  try {
    raw = series.meta?.('maidr');
  } catch {
    return null;
  }
  if (raw === undefined || raw === null)
    return null;
  return readDeclarationSlot(
    { maidr: raw },
    { adapter: DECLARATION_ADAPTER, seriesRef: seriesRefOf(series, index), binding: series },
    [TraceType.PR_CURVE, TraceType.PERCENTILE_BAND],
  );
}

/** The type a series reports, or `''` when it will not say. */
function seriesTypeOf(series: AnyChartSeries): string {
  try {
    return series.seriesType();
  } catch {
    return '';
  }
}

/** A finite number, from a number or a numeric string. */
function finiteOrNull(value: unknown): number | null {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) ? number : null;
}

/**
 * Every row of a series, reading the given fields.
 *
 * @param series - The series
 * @param fields - The fields to read
 * @returns The rows
 */
function readSeriesFields(series: AnyChartSeries, fields: readonly string[]): Array<Record<string, unknown>> {
  const iterator = resolveIterator(series);
  if (!iterator)
    return [];
  const rows: Array<Record<string, unknown>> = [];
  iterator.reset();
  while (iterator.advance())
    rows.push(Object.fromEntries(fields.map(field => [field, iterator.get(field)])));
  return rows;
}

/** A declared fan chart: its median's series index and its bands, outermost first. */
interface AnyChartFan {
  declaration: PercentileBandDeclaration;
  bands: { index: number; series: AnyChartSeries; lower: number; upper: number }[];
}

/**
 * Every fan chart the chart's series declare, keyed by the median's index.
 *
 * AnyChart draws a band as a `rangeArea` (or its spline and step forms),
 * whose rows carry a `low` and a `high`, and says nothing about which
 * quantiles they are. The median's block names each band's series by its
 * `id()`; one naming no range series, or one another fan already reads, is
 * reported and left out.
 *
 * @param chart - The chart
 * @param count - How many series it has
 * @returns The fans
 */
function planAnyChartFans(chart: AnyChartInstance, count: number): Map<number, AnyChartFan> {
  const fans = new Map<number, AnyChartFan>();
  const used = new Set<number>();
  const all = Array.from({ length: count }, (_, i) => chart.getSeriesAt(i));
  all.forEach((series, index) => {
    if (!series)
      return;
    const declaration = readSeriesDeclaration(series, index);
    if (declaration?.type !== TraceType.PERCENTILE_BAND)
      return;
    const ref = seriesRefOf(series, index);
    if (!CURVE_SERIES_TYPES.has(seriesTypeOf(series))) {
      warnWrongConstruct(
        { adapter: DECLARATION_ADAPTER, seriesRef: ref, binding: series },
        declaration.type,
        'a line, spline or step-line series drawing the median',
        seriesTypeOf(series),
      );
      return;
    }
    used.add(index);
    const bands = [...declaration.bands]
      .sort((a, b) => a.lower - b.lower)
      .flatMap((band) => {
        const at = all.findIndex((one, i) => {
          if (!one || i === index)
            return false;
          try {
            return String(one.id()) === band.series;
          } catch {
            return false;
          }
        });
        const target = at >= 0 ? all[at] : null;
        if (!target || used.has(at) || !RANGE_AREA_SERIES_TYPES.has(seriesTypeOf(target))) {
          console.warn(
            `[MAIDR ${DECLARATION_ADAPTER}] maidr declaration for "percentile_band" on ${ref} names `
            + `series "${band.series}" as a band, which is not a range area series no other band reads; `
            + 'emitting the layer without it.',
          );
          return [];
        }
        used.add(at);
        return [{ index: at, series: target, lower: band.lower, upper: band.upper }];
      });
    fans.set(index, { declaration, bands });
  });
  return fans;
}

/**
 * One declared fan chart as a `percentile_band` layer: a point per row of the
 * median, carrying it at level 0.5 and each band's `low` and `high` at its
 * levels, matched by `x`; a position a band draws nothing at is a gap.
 * No selectors: a range area's fill has not been measured against the
 * declared bands.
 *
 * @param median - The median series
 * @param index - Its index
 * @param fan - Its bands
 * @returns The layer
 */
function buildFanLayer(median: AnyChartSeries, index: number, fan: AnyChartFan): MaidrLayer {
  const edges = fan.bands.map((band) => {
    const at = new Map<string, { low: number | null; high: number | null }>();
    for (const row of readSeriesFields(band.series, ['x', 'low', 'high']))
      at.set(String(row.x), { low: finiteOrNull(row.low), high: finiteOrNull(row.high) });
    return at;
  });
  const data: PercentileBandPoint[] = [];
  for (const row of readSeriesFields(median, ['x', 'value'])) {
    const value = finiteOrNull(row.value);
    if (value === null || row.x === undefined || row.x === null)
      continue;
    const quantiles: PercentileBandQuantile[] = [{ level: 0.5, value }];
    fan.bands.forEach((band, n) => {
      const edge = edges[n].get(String(row.x));
      quantiles.push(
        { level: band.lower, value: edge?.low ?? null },
        { level: band.upper, value: edge?.high ?? null },
      );
    });
    data.push({ x: row.x as string | number, quantiles });
  }
  // The median series' name says which layer this is; it is not the chart's
  // title, which a layer `title` would be read as in place of the figure's.
  const name = fan.declaration.name ?? readSeriesName(median);
  return {
    id: String(index),
    type: TraceType.PERCENTILE_BAND,
    ...(fan.declaration.title !== undefined ? { title: fan.declaration.title } : {}),
    ...(name !== undefined ? { name } : {}),
    data,
  };
}

/**
 * Re-reads a line layer a series declared a precision-recall curve as one:
 * the same points and selectors, the recall made a number, each point's
 * threshold read off its row by `x`, and the block's prevalence and average
 * precision on the first point.
 *
 * A curve whose x is not a number on every point names no recall, and stays
 * the line it is, with a warning.
 *
 * @param layer - The line layer built for the series
 * @param series - The series
 * @param index - Its index
 * @param declaration - Its block
 * @returns The curve, or the line unchanged
 */
function asPrCurveLayer(
  layer: MaidrLayer,
  series: AnyChartSeries,
  index: number,
  declaration: PrCurveDeclaration,
): MaidrLayer {
  const rows = layer.data as LinePoint[][];
  const ref = seriesRefOf(series, index);
  if (!Array.isArray(rows) || !rows.every(row => row.every(point => finiteOrNull(point.x) !== null))) {
    console.warn(
      `[MAIDR ${DECLARATION_ADAPTER}] maidr declaration for "pr_curve" on ${ref} needs a number `
      + 'for the recall at every point; reading it as the undeclared chart.',
    );
    return layer;
  }
  const field = typeof declaration.threshold === 'string' ? declaration.threshold : 'threshold';
  const thresholds = new Map<string, number>();
  for (const row of readSeriesFields(series, ['x', field, 'thresholds', 'cutoff'])) {
    const threshold = finiteOrNull(resolveFieldRef(row, declaration.threshold, 'threshold'));
    if (threshold !== null)
      thresholds.set(String(row.x), threshold);
  }
  if (declaration.threshold !== undefined && thresholds.size === 0)
    warnUnresolvedRef({ adapter: DECLARATION_ADAPTER, seriesRef: ref, binding: series }, declaration.threshold, 'threshold');

  const curves: PrCurvePoint[][] = rows.map(row => row.map((point) => {
    const threshold = thresholds.get(String(point.x));
    return { ...point, x: finiteOrNull(point.x) as number, ...(threshold === undefined ? {} : { threshold }) };
  }));
  const first = curves[0]?.[0];
  if (first) {
    curves[0][0] = {
      ...first,
      ...(declaration.prevalence === undefined ? {} : { prevalence: declaration.prevalence }),
      ...(declaration.ap === undefined ? {} : { ap: declaration.ap }),
    };
  }
  const { stepDirection: _drawn, ...rest } = layer;
  return {
    ...rest,
    type: TraceType.PR_CURVE,
    ...(declaration.title !== undefined ? { title: declaration.title } : {}),
    ...(declaration.name !== undefined ? { name: declaration.name } : {}),
    data: curves,
  };
}

/**
 * Convert an AnyChart chart instance into a MAIDR data object.
 *
 * This function inspects the chart's series and metadata after it has been
 * drawn, then constructs a {@link Maidr} JSON structure that can be passed
 * to the `<Maidr>` React component or used with `bindAnyChart()`.
 *
 * @param chart - A drawn AnyChart chart instance.
 * @param options - Optional overrides for id, title, axes, and selectors.
 * @returns The MAIDR data object, or `null` if no convertible series found.
 */
export function anyChartToMaidr(
  chart: AnyChartInstance,
  options?: AnyChartBinderOptions,
): Maidr | null {
  // Resolve chart metadata.
  const container = resolveContainerElement(chart);
  const id = options?.id ?? container?.id ?? 'anychart-maidr';
  const title = options?.title ?? extractTitle(chart);

  const subplot = buildSubplot(chart, undefined, options);
  if (!subplot)
    return null;

  return {
    id,
    ...(title ? { title } : {}),
    // A date-time axis names the time of day where two of a layer's points
    // are less than a day apart.
    subplots: readTimesOfDay([[subplot]]),
  };
}

/** Elements that have already been bound via {@link bindAnyChart}. */
const boundElements = new WeakSet<Element>();

/**
 * The {@link Maidr} object each group host was bound with, so repeat
 * {@link bindAnyCharts} calls can honor their documented contract and return
 * the CURRENTLY BOUND object. Without this cache a re-bind without an
 * explicit `options.id` would return a freshly built Maidr whose generated
 * id — and therefore every panel-token selector — references attributes
 * that were never stamped into the DOM (stamping only runs on first bind).
 */
const boundGroupData = new WeakMap<Element, Maidr>();

/**
 * Bind an AnyChart chart to MAIDR for accessible interaction.
 *
 * This is the primary high-level API. It extracts data from a drawn
 * AnyChart chart, generates the MAIDR schema, injects it as a
 * `maidr-data` attribute on the chart's container element, and
 * dispatches a `maidr:bindchart` event so the MAIDR runtime picks it up.
 *
 * The MAIDR runtime (`maidr.js`) must be loaded on the page. It
 * listens for `maidr:bindchart` events and initialises accessibility
 * features for the target element.
 *
 * Calling this function multiple times on the same chart is safe: if the
 * container has already been bound, the existing {@link Maidr} data is
 * returned without re-dispatching the initialisation event.
 *
 * The chart is bound with `live: true` and followed from then on: each time
 * AnyChart draws it again, it is stamped again and MAIDR is handed its data
 * again (see {@link restampOnRedraw} and {@link followRedraws}).
 *
 * @param chart - A drawn AnyChart chart instance.
 * @param options - Optional overrides.
 * @returns The generated {@link Maidr} object, or `null` on failure.
 *
 * @example
 * ```ts
 * const chart = anychart.bar([4, 2, 7, 1]);
 * chart.container('container').draw();
 * bindAnyChart(chart);
 * ```
 */
export function bindAnyChart(
  chart: AnyChartInstance,
  options?: AnyChartBinderOptions,
): Maidr | null {
  const container = resolveContainerElement(chart);
  if (!container) {
    console.warn(
      '[maidr/anychart] Could not find the chart container element. '
      + 'Make sure the chart has been drawn before calling bindAnyChart().',
    );
    return null;
  }

  const converted = anyChartToMaidr(chart, {
    ...options,
    id: options?.id ?? container.id ?? 'anychart-maidr',
  });

  if (!converted) {
    console.warn('[maidr/anychart] Could not extract data from AnyChart chart.');
    return null;
  }
  // Bound live, so that MAIDR applies the chart's data again while the reader
  // is in it, each time AnyChart draws the chart again (see
  // {@link followRedraws}). Live data also offers monitor mode (M),
  // which has nothing to announce here: a redraw replaces the data rather
  // than appending to it.
  const maidr: Maidr = { ...converted, live: true };

  // Enable markers on line-like series so per-point highlight attributes
  // have DOM elements to attach to. If any series was mutated, force a
  // synchronous re-draw so the new marker DOM exists by the time
  // `whenChartRendered` finds the SVG below. This is safer than waiting for
  // a second `stagerendered` event, which AnyChart may or may not fire
  // depending on the render mode in use.
  // Belt-and-suspenders: even though `enableLineMarkersIfNeeded` now exits
  // early for heatmaps, an unexpected chart type that lacks `getSeriesCount`
  // should never crash the entire bind flow. Treat any failure as
  // "no markers mutated" and continue.
  let markersMutated = false;
  try {
    markersMutated = enableLineMarkersIfNeeded(chart);
  } catch (err) {
    console.warn(
      '[maidr/anychart] enableLineMarkersIfNeeded failed; continuing without marker mutation:',
      err,
    );
  }
  if (markersMutated) {
    try {
      (chart as unknown as { draw?: () => void }).draw?.();
    } catch (err) {
      console.warn(
        '[maidr/anychart] Failed to force re-draw after enabling markers:',
        err,
      );
    }
  }

  // Wrap the SVG in a host `<div>` carrying explicit pixel dimensions captured
  // from the original container, so the SVG keeps its size once MAIDR
  // re-parents it into the focusable
  // `<div tabIndex=0 role="img" style="width: fit-content">` wrapper.
  // (The wrapper is purely about sizing — `maidr:bindchart` accepts any
  // `Element`, so an `<svg>` target would bind fine on its own.)
  //
  // The bindchart dispatch below is unconditional: line-marker stamping is
  // best-effort, but the chart must always become focusable so audio /
  // text / braille modalities work even when highlight cannot.
  whenChartRendered(chart, container, (svg) => {
    stampChartAttributes(chart, svg);
    const handOver = followRedraws(maidr, () => anyChartToMaidr(chart, { ...options, id: maidr.id }));
    restampOnRedraw(chart, svg, '', () => handOver(svg));

    const host = ensureHostWrapper(svg, container);
    if (boundElements.has(host))
      return;
    boundElements.add(host);
    host.setAttribute('maidr-data', JSON.stringify(maidr));

    host.dispatchEvent(
      new CustomEvent('maidr:bindchart', { bubbles: true, detail: maidr }),
    );
  });

  return maidr;
}

// ---------------------------------------------------------------------------
// Multi-panel public API
// ---------------------------------------------------------------------------

/**
 * Distance (in CSS pixels) two containers' tops may differ while still being
 * clustered into the same visual row by `layout: 'auto'`.
 */
const AUTO_ROW_TOLERANCE_PX = 10;

/** One chart entry with its on-page position, used by the auto layout. */
interface AutoLayoutEntry {
  chart: AnyChartInstance;
  top: number;
  left: number;
}

/**
 * Derive a 2D grid from each chart container's on-page position: cluster
 * containers into rows by bounding-rect top (within
 * {@link AUTO_ROW_TOLERANCE_PX}), then sort each row left-to-right. The
 * result is in visual reading order (top-left panel first), which is the
 * order the MAIDR core expects.
 */
function autoLayoutGrid(charts: AnyChartInstance[]): AnyChartInstance[][] | null {
  const entries: AutoLayoutEntry[] = [];
  for (const chart of charts) {
    const container = resolveContainerElement(chart);
    if (!container) {
      console.warn(
        '[maidr/anychart] layout: "auto" requires every chart to have a '
        + 'resolvable, attached container. Draw all charts before binding, '
        + 'or pass an explicit 2D grid / { rows, columns } layout.',
      );
      return null;
    }
    const rect = container.getBoundingClientRect();
    entries.push({ chart, top: rect.top, left: rect.left });
  }

  entries.sort((a, b) => (a.top - b.top) || (a.left - b.left));

  const rows: Array<{ top: number; entries: AutoLayoutEntry[] }> = [];
  for (const entry of entries) {
    const current = rows[rows.length - 1];
    if (current && Math.abs(entry.top - current.top) <= AUTO_ROW_TOLERANCE_PX)
      current.entries.push(entry);
    else
      rows.push({ top: entry.top, entries: [entry] });
  }

  return rows.map(row =>
    row.entries.sort((a, b) => a.left - b.left).map(e => e.chart),
  );
}

/**
 * Normalize the {@link AnyChartGridInput} into a validated 2D grid.
 *
 * - An explicit 2D array is used as-is (row-major, visual reading order);
 *   empty rows and missing entries are rejected because they crash the MAIDR
 *   core's Figure model.
 * - A flat array is chunked row-major according to `layout`, arranged by
 *   container position (`'auto'`), or kept as a single row when no layout is
 *   given.
 *
 * @returns The grid, or `null` (with a console warning) on invalid input.
 */
function normalizeChartGrid(
  charts: AnyChartGridInput,
  layout: AnyChartsBinderOptions['layout'],
): AnyChartInstance[][] | null {
  if (!Array.isArray(charts) || charts.length === 0) {
    console.warn(
      '[maidr/anychart] Expected a non-empty array of AnyChart instances.',
    );
    return null;
  }

  const mixed = charts as Array<AnyChartInstance | AnyChartInstance[]>;
  const rowCount = mixed.filter(entry => Array.isArray(entry)).length;

  // Explicit 2D grid → subplots 1:1.
  if (rowCount > 0) {
    if (rowCount !== mixed.length) {
      console.warn(
        '[maidr/anychart] Chart grid mixes rows (arrays) and bare chart '
        + 'instances. Pass either a flat array or a full 2D array.',
      );
      return null;
    }
    const grid = charts as AnyChartInstance[][];
    for (const row of grid) {
      if (row.length === 0) {
        console.warn(
          '[maidr/anychart] Chart grid contains an empty row. Empty rows '
          + 'are not allowed (the MAIDR figure model cannot represent them).',
        );
        return null;
      }
      if (row.some(chart => !chart)) {
        console.warn('[maidr/anychart] Chart grid contains a missing chart entry.');
        return null;
      }
    }
    return grid;
  }

  const flat = charts as AnyChartInstance[];
  if (flat.some(chart => !chart)) {
    console.warn('[maidr/anychart] Chart array contains a missing chart entry.');
    return null;
  }

  if (layout === 'auto')
    return autoLayoutGrid(flat);

  const total = flat.length;
  const columns
    = layout?.columns
      ?? (layout?.rows ? Math.ceil(total / layout.rows) : total);
  if (!Number.isInteger(columns) || columns < 1) {
    console.warn(
      '[maidr/anychart] Invalid layout: `columns` (or `ceil(total / rows)`) '
      + 'must be a positive integer.',
    );
    return null;
  }

  const grid: AnyChartInstance[][] = [];
  for (let i = 0; i < total; i += columns)
    grid.push(flat.slice(i, i + columns));
  return grid;
}

/**
 * The layer types whose positions along the x scale are read off it: in `x`,
 * or in `y` on a layer drawn sideways.
 */
const DATED_LAYER_TYPES: ReadonlySet<string> = new Set<string>([
  TraceType.LINE,
  TraceType.STEP,
  TraceType.AREA,
  TraceType.STACKED_AREA,
  TraceType.NORMALIZED_AREA,
  TraceType.SCATTER,
  TraceType.BAR,
  TraceType.STACKED,
  TraceType.DODGED,
  TraceType.NORMALIZED,
]);

/**
 * A layer drawn against a date-time x scale, with its positions carried as
 * milliseconds since 1970 and announced as dates, in the zone AnyChart draws
 * its ticks in.
 *
 * The rows already hold instants ({@link readInstantX}). A bar keeps its
 * category as text, so its positions are made numbers again here. A layer
 * none of whose positions is an instant is left as it was.
 *
 * @param layer - The layer as it was built
 * @returns The layer, read in dates
 */
function withDateTimeAxis(layer: MaidrLayer): MaidrLayer {
  const timeZone = drawnTimeZone();
  if (timeZone === undefined)
    return layer;
  if (!DATED_LAYER_TYPES.has(layer.type))
    return withDateNames(layer, timeZone);
  const key = layer.orientation === Orientation.HORIZONTAL ? 'y' : 'x';

  let read = 0;
  const unread: unknown[] = [];
  const instant = (point: unknown): unknown => {
    if (point === null || typeof point !== 'object' || Array.isArray(point))
      return point;
    const value = (point as Record<string, unknown>)[key];
    const time = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
    if (typeof time !== 'number' || !Number.isFinite(time)) {
      unread.push(value);
      return point;
    }
    read++;
    return { ...point, [key]: time };
  };
  const data = (layer.data as unknown[]).map(entry =>
    Array.isArray(entry) ? entry.map(instant) : instant(entry));
  if (read === 0)
    return layer;
  // A position that names no instant is still announced, as written: the
  // date format hands back what it cannot read as a date.
  if (unread.length > 0) {
    console.warn(
      `[maidr/anychart] ${unread.length} position(s) on the date-time scale name no date `
      + `and are announced as written:`,
      unread.slice(0, 3),
    );
  }

  return {
    ...layer,
    data,
    axes: { ...layer.axes, [key]: { ...layer.axes?.[key], format: { type: 'date', dateOptions: { timeZone } } } },
  } as MaidrLayer;
}

/**
 * A box, candle or range layer drawn against a date-time x scale, with each
 * position written as the date it is drawn at.
 *
 * These layers name a position in text (a box's `z`, a candle's `value`) or
 * hand it to no date format, so the date is written here, in the zone AnyChart
 * draws its ticks in and with the time of day where two positions are less
 * than a day apart, as the date format writes it on the other layers. Read as
 * it was kept, a position was a bare number on AnyChart 9 and a `Date`'s
 * `toString()` on 8.13, the evening before west of Greenwich.
 *
 * @param layer - The layer as it was built
 * @param timeZone - The zone the chart draws its dates in
 * @returns The layer, its positions named as dates; any other layer as it was
 */
function withDateNames(layer: MaidrLayer, timeZone: string): MaidrLayer {
  let points: Array<Record<string, unknown>>;
  let key: string;
  switch (layer.type) {
    case TraceType.BOX:
      points = layer.data as unknown as Array<Record<string, unknown>>;
      key = 'z';
      break;
    case TraceType.CANDLESTICK:
      points = layer.data as unknown as Array<Record<string, unknown>>;
      key = 'value';
      break;
    case TraceType.DUMBBELL:
      points = (layer.data as unknown as { points: Array<Record<string, unknown>> }).points;
      key = 'x';
      break;
    default:
      return layer;
  }

  const instantOf = (value: unknown): number => {
    const time = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
    return typeof time === 'number' && Number.isFinite(time) ? time : Number.NaN;
  };
  const times = points.map(point => instantOf(point[key])).filter(Number.isFinite);
  if (times.length === 0)
    return layer;
  const clock = new Intl.DateTimeFormat('en-US', { ...timeOfDayOptions(times), timeZone });
  const named = points.map((point) => {
    const time = instantOf(point[key]);
    return Number.isFinite(time) ? { ...point, [key]: clock.format(new Date(time)) } : point;
  });

  const data = layer.type === TraceType.DUMBBELL
    ? { ...(layer.data as object), points: named }
    : named;
  return { ...layer, data } as MaidrLayer;
}

/**
 * The zone AnyChart draws its dates in, named for `Intl`: UTC, or the fixed
 * offset `anychart.format.outputTimezone()` sets. A whole number of hours has
 * a name (`Etc/GMT+5` is five hours behind UTC); any other offset is named as
 * one (`+05:30`), which older browsers cannot read.
 *
 * @returns The zone, or undefined when this browser cannot name it
 */
function drawnTimeZone(): string | undefined {
  const offset = readOutputTimezoneOffset();
  const minutes = Math.abs(offset);
  const zone = offset === 0
    ? 'UTC'
    : minutes % 60 === 0
      ? `Etc/GMT${offset > 0 ? '+' : '-'}${minutes / 60}`
      : `${offset > 0 ? '-' : '+'}${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  try {
    // eslint-disable-next-line no-new
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return zone;
  } catch {
    return undefined;
  }
}

/** One panel's chart + token, produced by {@link buildMaidrFromGrid}. */
interface PanelBinding {
  chart: AnyChartInstance;
  token: string;
}

/**
 * Build a multi-panel {@link Maidr} figure from a validated chart grid.
 *
 * Panels whose chart yields no convertible series are dropped (with a
 * warning) rather than emitted as empty subplots, because a subplot with
 * `layers: []` crashes the MAIDR core. Rows that end up empty are dropped
 * entirely. Panel tokens are always derived from the ORIGINAL grid position
 * so selector emission and DOM stamping stay in agreement even when panels
 * are dropped.
 */
function buildMaidrFromGrid(
  grid: AnyChartInstance[][],
  options?: AnyChartsBinderOptions,
): { maidr: Maidr | null; panels: PanelBinding[] } {
  const id = options?.id ?? nextId('anychart-maidr');
  const tokenBase = sanitizePanelToken(id);
  const subplotOptions: AnyChartBinderOptions | undefined
    = options
      ? {
          ...(options.axes ? { axes: options.axes } : {}),
          xClusters: options.xClusters,
          yClusters: options.yClusters,
        }
      : undefined;

  const panels: PanelBinding[] = [];
  const subplots: MaidrSubplot[][] = [];

  grid.forEach((row, r) => {
    const subplotRow: MaidrSubplot[] = [];
    row.forEach((chart, c) => {
      const token = `${tokenBase}-${r}-${c}`;
      const subplot = buildSubplot(chart, { token, row: r, col: c }, subplotOptions);
      if (!subplot) {
        console.warn(
          `[maidr/anychart] Panel (${r}, ${c}) has no convertible series; `
          + 'dropping it from the figure.',
        );
        return;
      }
      panels.push({ chart, token });
      subplotRow.push(subplot);
    });
    if (subplotRow.length > 0)
      subplots.push(subplotRow);
  });

  if (subplots.length === 0) {
    console.warn('[maidr/anychart] No chart in the grid produced convertible data.');
    return { maidr: null, panels: [] };
  }

  const maidr: Maidr = {
    id,
    ...(options?.title ? { title: options.title } : {}),
    subplots: readTimesOfDay(subplots),
  };
  return { maidr, panels };
}

/**
 * Convert a group of AnyChart chart instances into ONE multi-panel MAIDR
 * figure (a 2D subplot grid navigable with arrow keys + Enter).
 *
 * AnyChart has no native facet/small-multiples concept — the idiom is one
 * chart instance per container — so the grouping here is explicit:
 *
 * - `charts` as a 2D array maps 1:1 onto the subplot grid, row-major in
 *   visual reading order (top-left panel first).
 * - `charts` as a flat array is arranged according to `options.layout`
 *   (`{ rows?, columns? }` chunked row-major, `'auto'` derived from the
 *   containers' on-page positions, or a single row when omitted).
 *
 * Each panel's display name is its own chart title; `options.title` names
 * the whole figure and `options.axes` overrides every panel's axis labels.
 *
 * Prefer {@link bindAnyCharts}, which also stamps the per-panel highlight
 * attributes this function's selectors refer to. Use this directly only for
 * inspection or custom mounting flows. Pass a stable `options.id` if you
 * need deterministic output across calls (the default id is generated).
 *
 * @param charts - Drawn AnyChart instances, each in its own container.
 * @param options - Figure-level overrides and flat-array layout.
 * @returns The MAIDR data object, or `null` if nothing was convertible.
 */
export function anyChartsToMaidr(
  charts: AnyChartGridInput,
  options?: AnyChartsBinderOptions,
): Maidr | null {
  const grid = normalizeChartGrid(charts, options?.layout);
  if (!grid)
    return null;
  return buildMaidrFromGrid(grid, options).maidr;
}

/**
 * Stamp one panel's SVG with the panel token and all per-point highlight
 * attributes (token-prefixed so they are unique page-wide). Each stamp
 * family is best-effort: a failure in one must not block the others or the
 * bind itself.
 */
function stampPanelAttributes(
  chart: AnyChartInstance,
  svg: SVGElement,
  token: string,
  afterRestamp?: () => void,
): void {
  if (!svg.hasAttribute(PANEL_ATTR))
    svg.setAttribute(PANEL_ATTR, token);

  const prefix = `${token}:`;
  stampChartAttributes(chart, svg, prefix);
  restampOnRedraw(chart, svg, prefix, afterRestamp);
}

/**
 * Bind a group of AnyChart charts to MAIDR as ONE multi-panel figure.
 *
 * This is the multi-panel counterpart of {@link bindAnyChart}. It accepts
 * the same chart-grid input as {@link anyChartsToMaidr}, then:
 *
 * 1. builds the combined {@link Maidr} object (one subplot per chart),
 * 2. stamps `data-maidr-anychart-panel="<token>"` on each chart's own
 *    `<svg>` and token-prefixed highlight attributes on its marks, so every
 *    selector resolves ONLY inside its own panel,
 * 3. wraps the panels' common ancestor in a transparent host `<div>`, sets
 *    the combined `maidr-data` attribute on it, and dispatches a single
 *    `maidr:bindchart` event once every panel's SVG has rendered.
 *
 * Requirements: every chart must be drawn into its OWN container element
 * (the standard AnyChart idiom), and all panel containers should live under
 * a common wrapper element — the host wraps that wrapper (or groups
 * same-parent siblings) so MAIDR mounts once for the whole figure.
 * Shared-Stage dashboards (multiple charts on one Stage/container) are not
 * supported.
 *
 * Calling this again for the same group is safe: the existing binding is
 * reused and the current {@link Maidr} object is returned.
 *
 * @param charts - Drawn AnyChart instances, each in its own container.
 * @param options - Figure-level overrides and flat-array layout.
 * @returns The generated {@link Maidr} object, or `null` on failure.
 *
 * @example
 * ```ts
 * const q1 = anychart.column([['A', 4], ['B', 2]]);
 * q1.title('Q1'); q1.container('panel-1').draw();
 * const q2 = anychart.column([['A', 6], ['B', 3]]);
 * q2.title('Q2'); q2.container('panel-2').draw();
 *
 * bindAnyCharts([[q1, q2]], { id: 'sales', title: 'Sales by Quarter' });
 * ```
 */
export function bindAnyCharts(
  charts: AnyChartGridInput,
  options?: AnyChartsBinderOptions,
): Maidr | null {
  const grid = normalizeChartGrid(charts, options?.layout);
  if (!grid)
    return null;

  // Every panel needs its own resolvable container before anything else.
  const flatCharts = grid.flat();
  const containers: HTMLElement[] = [];
  for (const chart of flatCharts) {
    const container = resolveContainerElement(chart);
    if (!container) {
      console.warn(
        '[maidr/anychart] Could not find a container element for one of the '
        + 'charts. Make sure every chart has been drawn before calling '
        + 'bindAnyCharts().',
      );
      return null;
    }
    containers.push(container);
  }
  if (new Set(containers).size !== containers.length) {
    console.warn(
      '[maidr/anychart] bindAnyCharts requires each chart to live in its own '
      + 'container element. Shared-Stage dashboards (multiple charts drawn '
      + 'on one Stage) are not supported.',
    );
    return null;
  }

  const { maidr: converted, panels } = buildMaidrFromGrid(grid, options);
  if (!converted) {
    console.warn('[maidr/anychart] Could not extract data from the AnyChart charts.');
    return null;
  }
  // Bound live, as {@link bindAnyChart} binds a chart.
  const maidr: Maidr = { ...converted, live: true };

  // Enable line markers per chart (same best-effort flow as bindAnyChart).
  for (const chart of flatCharts) {
    let markersMutated = false;
    try {
      markersMutated = enableLineMarkersIfNeeded(chart);
    } catch (err) {
      console.warn(
        '[maidr/anychart] enableLineMarkersIfNeeded failed; continuing without marker mutation:',
        err,
      );
    }
    if (markersMutated) {
      try {
        (chart as unknown as { draw?: () => void }).draw?.();
      } catch (err) {
        console.warn(
          '[maidr/anychart] Failed to force re-draw after enabling markers:',
          err,
        );
      }
    }
  }

  const host = ensureGroupHostWrapper(containers);
  if (!host)
    return null;
  if (boundElements.has(host)) {
    // Reuse path: return the Maidr the host was actually bound with. The
    // freshly built `maidr` above may carry a newly generated id whose
    // panel-token selectors were never stamped into the DOM.
    return boundGroupData.get(host) ?? maidr;
  }

  const containerByChart = new Map<AnyChartInstance, HTMLElement>(
    flatCharts.map((chart, i) => [chart, containers[i]]),
  );

  // Stamp each panel as its SVG becomes available; bind the whole figure
  // once the LAST panel is stamped so `maidr-data` never references
  // attributes that do not exist yet.
  let pending = panels.length;
  const finalize = (): void => {
    pending -= 1;
    if (pending > 0)
      return;
    if (boundElements.has(host))
      return;
    boundElements.add(host);
    boundGroupData.set(host, maidr);
    host.setAttribute('maidr-data', JSON.stringify(maidr));
    host.dispatchEvent(
      new CustomEvent('maidr:bindchart', { bubbles: true, detail: maidr }),
    );
  };

  // One for the figure, whichever of its panels AnyChart draws again.
  const handOver = followRedraws(maidr, () => buildMaidrFromGrid(grid, { ...options, id: maidr.id }).maidr);
  for (const { chart, token } of panels) {
    const container = containerByChart.get(chart);
    if (!container) {
      // Defensive: cannot happen (panels ⊆ flatCharts), but never stall the bind.
      finalize();
      continue;
    }
    whenChartRendered(chart, container, (svg) => {
      stampPanelAttributes(chart, svg, token, () => handOver(svg));
      finalize();
    });
  }

  return maidr;
}

/**
 * Find the deepest element containing every given element.
 */
function lowestCommonAncestor(elements: HTMLElement[]): HTMLElement | null {
  for (
    let candidate: HTMLElement | null = elements[0];
    candidate;
    candidate = candidate.parentElement
  ) {
    const current = candidate;
    if (elements.every(el => current.contains(el)))
      return current;
  }
  return null;
}

/** Compare two nodes by document order (for stable panel ordering). */
function documentOrder(a: Node, b: Node): number {
  const pos = a.compareDocumentPosition(b);
  if (pos & Node.DOCUMENT_POSITION_FOLLOWING)
    return -1;
  if (pos & Node.DOCUMENT_POSITION_PRECEDING)
    return 1;
  return 0;
}

/**
 * Ensure ALL panel containers of a multi-panel figure live inside one
 * transparent host `<div>` and return that host.
 *
 * Mirrors {@link ensureHostWrapper} but over a group: the combined
 * `maidr-data` attribute must sit on a single wrapper element containing
 * every panel container, because MAIDR mounts one React root per bound
 * element.
 *
 * Strategy:
 * - If an existing host already contains every panel, reuse it.
 * - If all containers are CONTIGUOUS siblings (same parent, nothing
 *   interleaved between them), insert a `display: contents` host before the
 *   first container (in document order) and move the containers into it —
 *   `display: contents` keeps them participating in the parent's flex/grid
 *   layout exactly as before, and contiguity guarantees the move cannot
 *   reorder any other page content (captions, headings, ...).
 * - Otherwise wrap the containers' lowest common ancestor (for
 *   non-contiguous same-parent panels that is the shared parent itself,
 *   wrapped in place), unless that ancestor is `<body>` / `<html>` (which
 *   cannot be reparented) — in that case the bind fails with guidance to
 *   add a wrapper element.
 *
 * The host carries the union bounding box of all panels via the
 * `data-maidr-host-width` / `-height` attributes consumed by
 * `SizedDomNodeAdapter`, keeping MAIDR's focusable wrapper non-zero-sized.
 */
function ensureGroupHostWrapper(containers: HTMLElement[]): HTMLElement | null {
  const existing = containers[0].parentElement?.closest<HTMLElement>(
    '[data-maidr-anychart-host]',
  );
  if (existing && containers.every(c => existing.contains(c)))
    return existing;

  // Union bounding box of all panels for the sized-host data attributes.
  let left = Number.POSITIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const container of containers) {
    const rect = container.getBoundingClientRect();
    left = Math.min(left, rect.left);
    top = Math.min(top, rect.top);
    right = Math.max(right, rect.right);
    bottom = Math.max(bottom, rect.bottom);
  }
  const width = right - left > 0 ? right - left : 600;
  const height = bottom - top > 0 ? bottom - top : 400;

  const host = document.createElement('div');
  host.setAttribute('data-maidr-anychart-host', '');
  host.style.display = 'contents';
  host.dataset.maidrHostWidth = String(width);
  host.dataset.maidrHostHeight = String(height);

  const firstParent = containers[0].parentElement;
  const sameParent
    = firstParent !== null
      && containers.every(c => c.parentElement === firstParent);
  if (sameParent) {
    const ordered = [...containers].sort(documentOrder);
    // Move the containers into the host ONLY when they are contiguous
    // siblings. Pulling non-adjacent panels together would drag them past
    // interleaved content (captions, headings, ...), visibly reordering the
    // page — in that case fall through to the LCA path below, which wraps
    // the shared parent in place and never changes internal order.
    const contiguous = ordered.every(
      (container, i) =>
        i === ordered.length - 1
        || container.nextElementSibling === ordered[i + 1],
    );
    if (contiguous) {
      firstParent.insertBefore(host, ordered[0]);
      for (const container of ordered)
        host.appendChild(container);
      return host;
    }
  }

  const lca = lowestCommonAncestor(containers);
  if (
    !lca
    || lca === document.body
    || lca === document.documentElement
    || !lca.parentNode
  ) {
    console.warn(
      '[maidr/anychart] bindAnyCharts could not find a wrappable common '
      + 'ancestor for the panel containers. Place all panel containers '
      + 'inside one wrapper element and try again.',
    );
    return null;
  }
  lca.parentNode.insertBefore(host, lca);
  host.appendChild(lca);
  return host;
}

/**
 * Ensure the user's chart container is wrapped in a transparent host `<div>`
 * and return that host.
 *
 * The host wraps the user's `container` (not just the SVG inside it) so that
 * MAIDR's `<article>` ends up as a sibling of the chart's bounded box at the
 * page level — not nested inside it. This is critical: many AnyChart usages
 * set the container to a fixed `height: 400px`, and if the MAIDR React tree
 * lives inside that 400px box, the text bar below the chart renders past the
 * container's bottom edge and is visually obscured. Wrapping from the
 * outside places the text bar in normal page flow below the chart, mirroring
 * the Chart.js adapter's sibling-insertion pattern.
 *
 * The host itself uses `display: contents` so it has no layout effect on
 * the original page. Sizing for MAIDR's focusable wrapper is delegated to
 * `SizedDomNodeAdapter` via the `data-maidr-host-width` /
 * `data-maidr-host-height` data attributes stamped here from the original
 * container's measured dimensions. That adapter renders an explicitly sized
 * `<div>` as a direct React child of the focusable wrapper, keeping
 * `width: fit-content` non-zero — and therefore focusable — even though the
 * AnyChart SVG has no intrinsic HTML `width` / `height` attributes.
 */
function ensureHostWrapper(
  svg: SVGElement,
  container: HTMLElement,
): HTMLElement {
  // If we've already wrapped this chart, return the existing host.
  const existing = container.parentElement?.closest<HTMLElement>(
    '[data-maidr-anychart-host]',
  );
  if (existing)
    return existing;

  // Capture the container's pixel dimensions before it is reparented, then
  // hand them to MAIDR via data attributes that `SizedDomNodeAdapter` in
  // `src/index.tsx` reads when it adopts this host into the React tree.
  const rect = container.getBoundingClientRect();
  const width = rect.width > 0 ? rect.width : (container.clientWidth || 600);
  const height = rect.height > 0 ? rect.height : (container.clientHeight || 400);

  const host = document.createElement('div');
  host.setAttribute('data-maidr-anychart-host', '');
  host.style.display = 'contents';
  host.dataset.maidrHostWidth = String(width);
  host.dataset.maidrHostHeight = String(height);

  // Wrap the entire user-supplied container with the host. After this:
  //   <body>
  //     <div data-maidr-anychart-host style="display:contents">
  //       <div id="container"> <svg/> </div>
  //     </div>
  //   </body>
  // `initMaidr` will then replace this host with the React root, so MAIDR's
  // <article> sits at the page level, NOT inside the 400px-tall #container.
  const parent = container.parentNode;
  if (parent) {
    parent.insertBefore(host, container);
    host.appendChild(container);
  } else {
    // Fallback (defensive): fall back to wrapping just the SVG if the
    // container is somehow detached. The text bar may overflow in this
    // edge case, but focus and navigation will still work.
    svg.parentNode!.insertBefore(host, svg);
    host.appendChild(svg);
  }

  // Mark the SVG so we can find it from the host (no-op for runtime
  // behavior, useful for diagnostics and tests).
  if (!svg.hasAttribute('data-maidr-anychart-svg')) {
    svg.setAttribute('data-maidr-anychart-svg', '');
  }

  return host;
}

/**
 * Invoke `callback` with the rendered chart SVG once it is in the DOM.
 *
 * Resolution order:
 * 1. If the SVG is already a descendant of `container`, fire synchronously.
 * 2. Otherwise, if AnyChart's Stage exposes `listenOnce('stagerendered', …)`,
 *    register the listener and use `stage.domElement()` when it fires.
 *    `stagerendered` is the official AnyChart event guaranteed to fire after
 *    the SVG is attached to the DOM, in both sync and async render modes.
 * 3. As a last-resort safety net (very old stage shapes), use a scoped
 *    `MutationObserver` on the container with a 5 s timeout.
 */
function whenChartRendered(
  chart: AnyChartInstance,
  container: HTMLElement,
  callback: (svg: SVGElement) => void,
): void {
  const existing = container.querySelector('svg');
  if (existing) {
    callback(existing);
    return;
  }

  // Try AnyChart's official Stage event.
  try {
    const stage = chart.container() as unknown as {
      listenOnce?: (event: string, handler: () => void) => void;
      domElement?: () => HTMLElement | null;
    };
    if (typeof stage?.listenOnce === 'function') {
      stage.listenOnce('stagerendered', () => {
        const svg
          = (typeof stage.domElement === 'function' ? stage.domElement() : null)
            ?? container.querySelector('svg');
        if (svg instanceof SVGElement) {
          callback(svg);
        } else {
          console.warn(
            '[maidr/anychart] `stagerendered` fired but no SVG was found.',
          );
        }
      });
      return;
    }
  } catch {
    // Fall through to MutationObserver.
  }

  // Fallback: observe DOM mutations on the container.
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const observer = new MutationObserver(() => {
    const svg = container.querySelector('svg');
    if (svg) {
      observer.disconnect();
      if (timeoutId !== undefined)
        clearTimeout(timeoutId);
      callback(svg);
    }
  });
  observer.observe(container, { childList: true, subtree: true });

  timeoutId = setTimeout(() => {
    observer.disconnect();
    console.warn(
      '[maidr/anychart] Timed out waiting for the chart SVG to render. '
      + 'Make sure `chart.draw()` is called before `bindAnyChart()`.',
    );
  }, 5000);
}
