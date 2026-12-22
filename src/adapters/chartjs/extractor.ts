/**
 * Extracts data from Chart.js chart instances and converts it to the MAIDR
 * JSON schema format.
 *
 * Supported chart types (those with a genuine MAIDR trace-type equivalent):
 * - Native: bar (plain/stacked/dodged/diverging), floating bar (gantt,
 *   waterfall, dumbbell), line (plain, stepped, area, stacked and normalized
 *   area, bump, dot, survival), scatter, bubble, pie, doughnut, gauge, radar,
 *   polarArea
 * - Plugin: boxplot, violin, candlestick/ohlc, matrix (heatmap), treemap,
 *   sankey, wordCloud, funnel, choropleth, bubbleMap, tree, dendrogram,
 *   forceDirectedGraph, and the cartesian error-bar controllers
 *   (barWithErrorBars, lineWithErrorBars, scatterWithErrorBars)
 *
 * A type with no MAIDR trace behind it is rejected with an explicit error
 * rather than silently mapped to a bar chart. The three plugins #1108 named
 * are all read now that `TraceType.TREEMAP`, `SANKEY` and `WORD_CLOUD` carry
 * the navigation they need.
 */

import type { FieldRef, MaidrTraceDeclaration, ManhattanDeclaration, PercentileBandDeclaration, PrCurveDeclaration, ScatterDeclaration, VolcanoDeclaration } from '../../type/declaration';
import type {
  AxisFormat,
  BarPoint,
  BoxPoint,
  CandlestickPoint,
  ChoroplethPoint,
  DirectedGraphPoint,
  DumbbellData,
  DumbbellPoint,
  ErrorBarPoint,
  FlowPoint,
  GanttData,
  GanttPoint,
  GaugeBand,
  GaugePoint,
  LinePoint,
  Maidr,
  MaidrLayer,
  MaidrSubplot,
  NavigateCallback,
  NetworkPoint,
  PercentileBandPoint,
  PercentileBandQuantile,
  PiePoint,
  PrCurvePoint,
  ScatterPoint,
  SegmentedPoint,
  StepDirection,
  SurvivalPoint,
  ThresholdOptions,
  TreemapPoint,
  VennPoint,
  ViolinKdePoint,
  VolcanoPoint,
  WaterfallKind,
  WaterfallPoint,
  WordCloudPoint,
} from '../../type/grammar';
import type { DeclarationContext } from '../shared/traceDeclaration';
import type { ChartJsChart, ChartJsDataset, ChartJsDataValue, ChartJsGeoValue, ChartJsGraphValue, ChartJsParsedValue, ChartJsPointValue, ChartJsRangeBound, ChartJsSankeyValue, ChartJsTreemapValue, MaidrPluginOptions } from './types';
import { Orientation, TraceType } from '../../type/grammar';
import { legendText, MAX_SCATTER_VIEWS } from '../../util/scatterGroup';
import { withHeatmapClusters } from '../shared/heatmapClusters';
import { withLogScale } from '../shared/logScale';
import { clusterOf } from '../shared/scatterCluster';
import { readTimesOfDay } from '../shared/timeOfDay';
import { resolveFieldRef, validateDeclaration, warnUnresolvedRef } from '../shared/traceDeclaration';
import { isJoinedSets } from '../shared/venn';

// ---------------------------------------------------------------------------
// Monotonic ID counter for guaranteed unique IDs
// ---------------------------------------------------------------------------

let nextId = 0;

/**
 * Result of extracting a Chart.js chart, pairing the MAIDR schema with the
 * bookkeeping the plugin needs to route navigation back into the chart.
 */
export interface ChartJsExtraction {
  /** The MAIDR data object, ready to be passed to `<Maidr data={...}>`. */
  maidr: Maidr;
  /**
   * Figure-unique layer id → original Chart.js dataset indices backing that
   * layer, in MAIDR row order. For axis-stacked panels each subplot only sees
   * a partition of `chart.data.datasets`, so MAIDR row indices no longer equal
   * Chart.js dataset indices — this map restores that correspondence.
   */
  layerDatasetIndices: Map<string, number[]>;
}

/**
 * Extracts a complete {@link Maidr} data object from a Chart.js chart instance.
 *
 * @param chart - The Chart.js chart instance to extract data from
 * @param pluginOptions - Optional per-chart plugin options
 * @param onNavigate - Optional callback invoked on data-point navigation
 * @returns A MAIDR data object ready to be passed to `<Maidr data={...}>`
 */
export function extractMaidrData(
  chart: ChartJsChart,
  pluginOptions?: MaidrPluginOptions,
  onNavigate?: NavigateCallback,
): Maidr {
  return extractChartData(chart, pluginOptions, onNavigate).maidr;
}

/**
 * Extracts MAIDR data plus the layer→dataset routing map from a Chart.js
 * chart instance.
 *
 * Charts using Chart.js axis stacking (2+ scales of the same axis kind laid
 * out in separate bands via the scale `stack` option) become multi-subplot
 * figures: one MAIDR subplot per stacked panel, arranged as N rows × 1 column
 * for y-stacks (rows bottom-first, matching the grammar's matplotlib row
 * convention so Up/Down arrows track the on-canvas direction) and 1 row × N
 * columns for x-stacks (left-to-right). All other charts — including classic
 * dual-axis overlays — remain a single subplot.
 */
export function extractChartData(
  chart: ChartJsChart,
  pluginOptions?: MaidrPluginOptions,
  onNavigate?: NavigateCallback,
): ChartJsExtraction {
  const chartType = chart.config.type;
  const title = pluginOptions?.title ?? getChartTitle(chart);
  const titled = title !== undefined ? { title } : {};

  const layout = detectStackedPanels(chart);
  const paneled = layout === null
    ? null
    : extractPanelSubplots(chart, chartType, layout, pluginOptions);

  if (paneled !== null) {
    return {
      maidr: {
        id: `maidr-chartjs-${chart.canvas.id || 'chart'}-${nextId++}`,
        ...titled,
        subplots: readTimesOfDay(paneled.subplots),
        ...(onNavigate ? { onNavigate } : {}),
      },
      layerDatasetIndices: paneled.layerDatasetIndices,
    };
  }

  const localDatasets: LocalDatasetIndices = new Map();
  const layers = extractLayers(chart, chartType, pluginOptions, localDatasets);

  return {
    maidr: {
      id: `maidr-chartjs-${chart.canvas.id || 'chart'}-${nextId++}`,
      ...titled,
      subplots: readTimesOfDay([[{ layers }]]),
      ...(onNavigate ? { onNavigate } : {}),
    },
    layerDatasetIndices: singleSubplotDatasetIndices(chart, layers, localDatasets),
  };
}

// ---------------------------------------------------------------------------
// Axis-stacked panel detection & extraction
// ---------------------------------------------------------------------------

type AxisKind = 'x' | 'y';

/** One stacked panel: the scale it hangs off plus its dataset partition. */
interface PanelPartition {
  scaleId: string;
  datasets: ChartJsDataset[];
  /** Original indices of `datasets` within `chart.data.datasets`. */
  datasetIndices: number[];
}

interface StackedPanelLayout {
  axisKind: AxisKind;
  panels: PanelPartition[];
}

/** Which axis a scale belongs to: explicit option, runtime, or id prefix. */
function scaleAxisKind(chart: ChartJsChart, scaleId: string): AxisKind | null {
  const declared = chart.options.scales?.[scaleId]?.axis;
  if (declared === 'x' || declared === 'y')
    return declared;
  const runtime = chart.scales?.[scaleId]?.axis;
  if (runtime === 'x' || runtime === 'y')
    return runtime;
  const prefix = scaleId.charAt(0);
  return prefix === 'x' || prefix === 'y' ? prefix : null;
}

/** The static edge positions Chart.js lays scales out against. */
const STATIC_SCALE_POSITIONS = ['left', 'right', 'top', 'bottom'] as const;
type StaticScalePosition = (typeof STATIC_SCALE_POSITIONS)[number];

function isStaticScalePosition(value: unknown): value is StaticScalePosition {
  return STATIC_SCALE_POSITIONS.includes(value as StaticScalePosition);
}

/**
 * Where a scale is placed: the declared static position, the laid-out runtime
 * position, or the Chart.js default for the axis kind.
 */
function scalePosition(
  chart: ChartJsChart,
  scaleId: string,
  axisKind: AxisKind,
): StaticScalePosition {
  const declared = chart.options.scales?.[scaleId]?.position;
  if (isStaticScalePosition(declared))
    return declared;
  const runtime = chart.scales?.[scaleId]?.position;
  if (isStaticScalePosition(runtime))
    return runtime;
  return axisKind === 'y' ? 'left' : 'bottom';
}

/**
 * Whether the given same-kind scales are laid out as stacked (non-overlapping)
 * bands: either 2+ of them share the same axis-stacking group, or the runtime
 * geometry shows disjoint bands along the axis direction.
 *
 * Chart.js only bands scales that share BOTH the same `stack` name AND the
 * same position (core layouts key stacks by `position + stack`); scales with
 * different stack names, or the same name on opposite edges, each occupy the
 * full chart area as a classic dual-axis overlay.
 */
function isStackedScaleLayout(
  chart: ChartJsChart,
  scaleIds: string[],
  axisKind: AxisKind,
): boolean {
  const scales = chart.options.scales ?? {};
  const stackGroupSizes = new Map<string, number>();
  for (const id of scaleIds) {
    const stack = scales[id]?.stack;
    if (typeof stack !== 'string' || stack === '')
      continue;
    const key = `${scalePosition(chart, id, axisKind)}|${stack}`;
    const size = (stackGroupSizes.get(key) ?? 0) + 1;
    if (size >= 2)
      return true;
    stackGroupSizes.set(key, size);
  }
  return hasDisjointBands(chart, scaleIds, axisKind);
}

/** True when every scale occupies its own band (no pixel-range overlap). */
function hasDisjointBands(
  chart: ChartJsChart,
  scaleIds: string[],
  axisKind: AxisKind,
): boolean {
  const runtime = chart.scales;
  if (!runtime)
    return false;

  const bands: [number, number][] = [];
  for (const id of scaleIds) {
    const scale = runtime[id];
    if (!scale)
      return false;
    bands.push(axisKind === 'y' ? [scale.top, scale.bottom] : [scale.left, scale.right]);
  }

  bands.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < bands.length; i++) {
    // 1px tolerance for adjacent bands sharing a boundary pixel.
    if (bands[i][0] < bands[i - 1][1] - 1)
      return false;
  }
  return true;
}

/**
 * Detect Chart.js axis-stacked panels: 2+ scales of the same axis kind laid
 * out in separate bands, with datasets partitioned among them. Returns `null`
 * for everything else (single-scale charts, dual-axis overlays, stacks that
 * all datasets ignore), which keeps those charts a single subplot.
 */
function detectStackedPanels(chart: ChartJsChart): StackedPanelLayout | null {
  const scales = chart.options.scales;
  if (!scales)
    return null;

  const scaleIdsInDeclarationOrder = Object.keys(scales);

  for (const axisKind of ['y', 'x'] as const) {
    const kindIds = scaleIdsInDeclarationOrder
      .filter(id => scaleAxisKind(chart, id) === axisKind);
    if (kindIds.length < 2)
      continue;
    if (!isStackedScaleLayout(chart, kindIds, axisKind))
      continue;

    const panels = partitionDatasets(chart, kindIds, axisKind);
    if (panels.length < 2)
      continue;

    return { axisKind, panels: orderPanelsByGeometry(chart, panels, axisKind) };
  }

  return null;
}

/** Group datasets by the scale id they are plotted against. */
function partitionDatasets(
  chart: ChartJsChart,
  kindIds: string[],
  axisKind: AxisKind,
): PanelPartition[] {
  const byScale = new Map<string, PanelPartition>();

  chart.data.datasets.forEach((dataset, index) => {
    const explicitId = axisKind === 'y' ? dataset.yAxisID : dataset.xAxisID;
    // Chart.js resolves a missing/unknown axis id to the FIRST declared
    // same-kind scale (mergeScaleConfig `firstIDs` / `getFirstScaleId`), not
    // to the literal 'y'/'x' — mirror that so no phantom panel is invented.
    const scaleId = explicitId !== undefined && kindIds.includes(explicitId)
      ? explicitId
      : kindIds[0];
    let panel = byScale.get(scaleId);
    if (!panel) {
      panel = { scaleId, datasets: [], datasetIndices: [] };
      byScale.set(scaleId, panel);
    }
    panel.datasets.push(dataset);
    panel.datasetIndices.push(index);
  });

  return [...byScale.values()];
}

/**
 * Order panels to match MAIDR grid-row semantics. Chart.js draws to a
 * `<canvas>`, so the core layout pass has no DOM geometry to measure and uses
 * raw data order with the grammar's native matplotlib convention: grid row 0
 * is the BOTTOM row and Up Arrow moves to row+1. y-stack panels are therefore
 * ordered bottom-first (descending runtime `top`) so vertical arrow keys move
 * the way the panels look on canvas; x-stack panels read left-to-right
 * (ascending runtime `left`). Without runtime layout, scale declaration order
 * stands in for top-to-bottom / left-to-right on-canvas order.
 */
function orderPanelsByGeometry(
  chart: ChartJsChart,
  panels: PanelPartition[],
  axisKind: AxisKind,
): PanelPartition[] {
  const declarationOrder = Object.keys(chart.options.scales ?? {});
  return [...panels].sort((a, b) => {
    const runtimeA = chart.scales?.[a.scaleId];
    const runtimeB = chart.scales?.[b.scaleId];
    if (runtimeA && runtimeB) {
      return axisKind === 'y'
        ? runtimeB.top - runtimeA.top
        : runtimeA.left - runtimeB.left;
    }
    const declared = declarationOrder.indexOf(a.scaleId) - declarationOrder.indexOf(b.scaleId);
    return axisKind === 'y' ? -declared : declared;
  });
}

/**
 * A read-only view of the chart restricted to one panel: only the panel's
 * datasets, and with the panel's own scale substituted as the default value
 * scale so the existing per-type extractors (which read `scales.x`/`scales.y`)
 * pick up the panel's axis label and stacked flag unchanged.
 *
 * `data.datasets` is a subset, so every extractor handed this view counts its
 * datasets from zero. The per-dataset lookups have to be translated back onto
 * the real chart, or the panel reads whichever dataset happens to sit at that
 * position in the whole figure -- for the second panel that is the first
 * panel's parse, announced under the second panel's name.
 */
function createPanelView(
  chart: ChartJsChart,
  panel: PanelPartition,
  axisKind: AxisKind,
): ChartJsChart {
  const scales = chart.options.scales ?? {};
  const panelScale = scales[panel.scaleId];
  // The `?? local` mirrors `layerDatasets`: an index outside the partition
  // cannot happen while extractors walk only the datasets they were handed,
  // and falling back beats throwing away the whole accessibility layer.
  const globalIndex = (local: number): number => panel.datasetIndices[local] ?? local;

  return {
    canvas: chart.canvas,
    config: chart.config,
    data: { labels: chart.data.labels, datasets: panel.datasets },
    options: {
      ...chart.options,
      scales: panelScale ? { ...scales, [axisKind]: panelScale } : scales,
    },
    scales: chart.scales,
    getDatasetMeta: local => chart.getDatasetMeta(globalIndex(local)),
    ...(chart.isDatasetVisible
      ? { isDatasetVisible: (local: number) => chart.isDatasetVisible?.(globalIndex(local)) !== false }
      : {}),
    setActiveElements: elements => chart.setActiveElements(elements),
    tooltip: chart.tooltip,
    update: mode => chart.update(mode),
  };
}

/**
 * Build one MAIDR subplot per stacked panel by running the existing per-type
 * layer extraction on each dataset partition. Layer ids are rewritten to
 * `{panelIndex}_{localId}` so they stay unique across the whole figure, and
 * the first layer's title carries the panel display name. Returns `null`
 * when fewer than two panels yield layers, so callers fall back to the
 * single-subplot path.
 */
function extractPanelSubplots(
  chart: ChartJsChart,
  chartType: string,
  layout: StackedPanelLayout,
  pluginOptions?: MaidrPluginOptions,
): { subplots: MaidrSubplot[][]; layerDatasetIndices: Map<string, number[]> } | null {
  const panelSubplots: MaidrSubplot[] = [];
  const layerDatasetIndices = new Map<string, number[]>();

  for (const panel of layout.panels) {
    const view = createPanelView(chart, panel, layout.axisKind);
    const localDatasets: LocalDatasetIndices = new Map();
    const layers = extractLayers(view, chartType, pluginOptions, localDatasets);
    // Never emit a subplot with no layers — it crashes the core Figure model.
    if (layers.length === 0)
      continue;

    const panelIndex = panelSubplots.length;
    for (const layer of layers) {
      const localId = layer.id;
      layer.id = `${panelIndex}_${localId}`;
      layerDatasetIndices.set(layer.id, layerDatasets(layer, localId, panel, localDatasets));
    }

    // The first layer's title is the panel's display name in subplot
    // summaries: prefer the panel scale's own title, then whatever the
    // extractor set, then the first dataset label.
    const scaleTitle = chart.options.scales?.[panel.scaleId]?.title?.text;
    const panelTitle = scaleTitle ?? layers[0].title ?? panel.datasets[0]?.label;
    if (panelTitle !== undefined)
      layers[0].title = panelTitle;

    panelSubplots.push({ layers });
  }

  if (panelSubplots.length < 2)
    return null;

  // y-stacks become N rows × 1 col with rows BOTTOM-FIRST (see
  // orderPanelsByGeometry): row 0 is the bottom panel, so the core's
  // Up Arrow (row+1) moves visually up. The core numbers the panels from
  // the top all the same ("Subplot 1" = top panel). x-stacks become
  // 1 row × N cols in left-to-right reading order.
  const subplots = layout.axisKind === 'y'
    ? panelSubplots.map(subplot => [subplot])
    : [panelSubplots];

  return { subplots, layerDatasetIndices };
}

/** Original chart dataset indices backing one panel layer, in MAIDR row order. */
function layerDatasets(
  layer: MaidrLayer,
  localId: string,
  panel: PanelPartition,
  localDatasets: LocalDatasetIndices,
): number[] {
  // A layer backed by only some of the panel's datasets says which, in panel
  // positions; translate those into indices within the whole chart.
  //
  // The `?? 0` is unreachable while the invariant holds: an extractor fills
  // `localDatasets` by walking the very datasets it was handed — this panel's
  // partition — so every position it declares indexes `datasetIndices`. It is
  // a fallback rather than a throw because a stray index would misroute one
  // highlight, and taking the chart's whole accessibility layer down over that
  // is the worse failure.
  const declared = localDatasets.get(localId);
  if (declared) {
    return declared.map(local => panel.datasetIndices[local] ?? 0);
  }

  if (layer.type === TraceType.SCATTER) {
    // A scatter layer that did not say which datasets back it is one dataset,
    // with local id = partition position.
    const localIndex = Number.parseInt(localId, 10) || 0;
    return [panel.datasetIndices[localIndex] ?? panel.datasetIndices[0] ?? 0];
  }
  return panel.datasetIndices;
}

/**
 * Layer→dataset map for the single-subplot path, mirroring the historical
 * conventions: scatter layer ids are the dataset index, every other layer is
 * backed by all datasets in order (MAIDR row = Chart.js dataset index).
 */
function singleSubplotDatasetIndices(
  chart: ChartJsChart,
  layers: MaidrLayer[],
  localDatasets: LocalDatasetIndices,
): Map<string, number[]> {
  const allIndices = chart.data.datasets.map((_, index) => index);
  const map = new Map<string, number[]>();
  for (const layer of layers) {
    const declared = localDatasets.get(layer.id);
    map.set(
      layer.id,
      declared ?? (layer.type === TraceType.SCATTER
        ? [Number.parseInt(layer.id, 10) || 0]
        : allIndices),
    );
  }
  return map;
}

// ---------------------------------------------------------------------------
// Title & axis helpers
// ---------------------------------------------------------------------------

/**
 * The chart's title: `plugins.title`'s text, or `undefined` for a chart that
 * has none.
 *
 * An untitled chart is left without a title, as every other adapter leaves
 * one, so MAIDR says there is none ("No title available"). A placeholder
 * such as "Chart" would be read as the chart's title: "Title is Chart".
 *
 * @param chart - The chart
 * @returns The title's text, its lines joined by spaces
 */
function getChartTitle(chart: ChartJsChart): string | undefined {
  const titlePlugin = chart.options.plugins?.title as
    | { text?: string | string[] }
    | undefined;
  if (!titlePlugin?.text)
    return undefined;
  return Array.isArray(titlePlugin.text) ? titlePlugin.text.join(' ') : titlePlugin.text;
}

function getAxisLabel(
  chart: ChartJsChart,
  axisId: string,
  pluginOptions?: MaidrPluginOptions,
): string {
  const override = axisId === 'x' ? pluginOptions?.axes?.x : pluginOptions?.axes?.y;
  if (override)
    return override;

  const scale = chart.options.scales?.[axisId];
  if (scale?.title?.text)
    return scale.title.text;

  return axisId.toUpperCase();
}

/**
 * A dataset's label as the name of its layer, or `undefined` when it has none.
 *
 * Chart.js draws a label given as a number, a year say, as its digits, so it
 * names the layer by them; anything else that is not text names nothing. The
 * name has to be a string: MAIDR trims a layer's name as it reads the layer,
 * and a number there would stop the chart from loading.
 *
 * @param dataset - The dataset
 * @returns The label's text
 */
function datasetName(dataset: ChartJsDataset | undefined): string | undefined {
  const label: unknown = dataset?.label;
  if (typeof label === 'number')
    return String(label);
  return typeof label === 'string' && label.trim() !== '' ? label : undefined;
}

// ---------------------------------------------------------------------------
// Data value helpers
// ---------------------------------------------------------------------------

/**
 * Extract a finite numeric value from a heterogeneous Chart.js dataset entry.
 *
 * Chart.js uses `null` (and `NaN`, via the `spanGaps` feature) as the
 * documented missing-data marker. Rather than fabricate a `0` (which would be
 * announced and sonified as real data) or pass `NaN` through (which poisons the
 * model's min/max and silences audio for the whole trace), gaps are reported as
 * `null` so callers can skip them and keep the accessible channels truthful.
 *
 * @param value - A raw Chart.js dataset value.
 * @returns The finite number, or `null` when the entry is a gap/non-numeric.
 */
export function toFiniteNumber(value: ChartJsDataValue): number | null {
  if (typeof value === 'number')
    return Number.isFinite(value) ? value : null;
  if (value != null && typeof value === 'object') {
    if ('y' in value && typeof value.y === 'number')
      return Number.isFinite(value.y) ? value.y : null;
    if ('v' in value && typeof value.v === 'number')
      return Number.isFinite(value.v) ? value.v : null;
  }
  return null;
}

/**
 * The numeric position of one end of a floating bar.
 *
 * A `Date` is how Chart.js's own range-bar recipes write a bound on a time
 * scale, and its epoch value is exactly what the scale plots it at, so the two
 * forms are the same number to everything downstream.
 *
 * @param bound - One entry of a `[start, end]` tuple
 * @returns The position, or `null` when the entry carries no usable one
 */
function toRangeBound(bound: ChartJsRangeBound): number | null {
  const value = bound instanceof Date ? bound.valueOf() : bound;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Whether a dataset entry is a floating bar — a `[start, end]` pair rather
 * than a magnitude measured from the baseline.
 *
 * This is the shape Chart.js gantt lanes, range bars and waterfall steps are
 * all written in, and the one {@link toFiniteNumber} cannot read: an array is
 * an object with neither a `y` nor a `v`, so before this guard existed such a
 * chart extracted as a bar layer holding no points at all.
 *
 * @param v - A raw Chart.js dataset value
 * @returns True when the entry is a usable `[start, end]` pair
 */
export function isRangeValue(v: ChartJsDataValue): v is [ChartJsRangeBound, ChartJsRangeBound] {
  return Array.isArray(v)
    && v.length === 2
    && toRangeBound(v[0]) !== null
    && toRangeBound(v[1]) !== null;
}

/**
 * The two ends of a floating bar, as positions on the value axis.
 *
 * @param value - An entry {@link isRangeValue} has accepted
 * @returns Its start and end
 */
function rangeBounds(value: [ChartJsRangeBound, ChartJsRangeBound]): [number, number] {
  // Both bounds are known good: nothing reaches here without `isRangeValue`.
  return [toRangeBound(value[0]) ?? 0, toRangeBound(value[1]) ?? 0];
}

export function isPointValue(v: ChartJsDataValue): v is ChartJsPointValue {
  return v != null && typeof v === 'object' && 'x' in v && 'y' in v && !('o' in v) && !('v' in v) && !('median' in v);
}

function isCandlestickValue(v: ChartJsDataValue): v is { x: number | string | Date; o: number; h: number; l: number; c: number } {
  return v != null && typeof v === 'object' && 'o' in v && 'h' in v && 'l' in v && 'c' in v;
}

/**
 * Format a candlestick x-axis value for human/screen-reader consumption.
 * The Chart.js financial plugin requires a time scale, so `x` is typically
 * epoch milliseconds (e.g. from Luxon). A bare `String(...)` would surface
 * "1704088800000" rather than a readable date. Detect epoch-ms values and
 * format as a `YYYY-MM-DD` date; otherwise pass through.
 *
 * The date is the one in the reader's own time zone, because that is the zone
 * Chart.js's date adapters draw a time scale in unless they are told another.
 * `toISOString()` gave the UTC date instead: a candle built at local midnight,
 * as Luxon's `fromISO` builds one, was announced a day early east of UTC.
 *
 * Only a chart whose candles are not all instants comes here; where every one
 * is, the candles carry their instants and the axis a date format instead.
 *
 * @param value - The candle's x
 * @param timeZone - The zone the scale's date adapter is told, when it is told one
 * @returns The date, or the value as text when it is not an instant
 */
function formatCandlestickValue(value: unknown, timeZone?: string): string {
  if (isCandleInstant(value)) {
    const date = new Date(value.valueOf());
    if (timeZone !== undefined) {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
        .formatToParts(date);
      const part = (type: string): string => parts.find(p => p.type === type)?.value ?? '';
      return `${part('year')}-${part('month')}-${part('day')}`;
    }
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
  }
  return String(value);
}

export function isMatrixValue(v: ChartJsDataValue): v is { x: string | number; y: string | number; v: number } {
  return v != null && typeof v === 'object' && 'v' in v;
}

// ---------------------------------------------------------------------------
// The co-located `maidr` declaration
// ---------------------------------------------------------------------------

/** How this adapter names itself in a declaration warning. */
const ADAPTER = 'Chart.js';

/**
 * Every dataset's validated `maidr` block, in chart order, `null` where the
 * dataset carries none this adapter can read.
 *
 * Read once per extraction, before any layer is built, so a block with a typo
 * in it is reported once rather than once per reader that consults it.
 */
type DatasetDeclarations = readonly (MaidrTraceDeclaration | null)[];

/**
 * Which Chart.js constructs can back each declared trace type.
 *
 * A declaration says what a drawing means; it cannot make a pie chart into a
 * survival curve. A type absent from this table is one the Chart.js adapter
 * has no reading for at all — the union covers every library, and a hexbin or
 * a choropleth has no Chart.js construct behind it here.
 */
const DECLARED_TYPE_CONSTRUCTS: Partial<Record<TraceType, readonly string[]>> = {
  [TraceType.SURVIVAL]: ['line'],
  [TraceType.PR_CURVE]: ['line'],
  [TraceType.PERCENTILE_BAND]: ['line'],
  [TraceType.SCATTER]: ['scatter', 'bubble'],
  [TraceType.VOLCANO]: ['scatter', 'bubble'],
  [TraceType.MANHATTAN]: ['scatter', 'bubble'],
  [TraceType.HEATMAP]: ['matrix'],
};

/**
 * Emits one adapter-prefixed warning.
 *
 * @param message - The sentence following the prefix
 */
function warn(message: string): void {
  console.warn(`[MAIDR ${ADAPTER}] ${message}`);
}

/**
 * How a warning names a dataset, so its author can find it.
 *
 * @param dataset - The dataset being read
 * @param index - Its position in `chart.data.datasets`
 * @returns A locating phrase — a label where the dataset has one
 */
function datasetRef(dataset: ChartJsDataset, index: number): string {
  return dataset.label ? `dataset "${dataset.label}"` : `dataset ${index}`;
}

/** Who is reading a dataset's declaration, and what they are reading it off. */
function declarationContext(dataset: ChartJsDataset, index: number): DeclarationContext {
  return { adapter: ADAPTER, seriesRef: datasetRef(dataset, index) };
}

/**
 * Whether the dataset carries a `maidr` block at all, readable or not.
 *
 * Distinct from having a usable declaration: a block this adapter rejected is
 * still the author saying something about this dataset, which is what keeps it
 * out of a neighbour's merged layer.
 *
 * @param dataset - The dataset being read
 * @returns True when a block was written on it
 */
function carriesDeclaration(dataset: ChartJsDataset): boolean {
  return dataset.maidr !== undefined && dataset.maidr !== null;
}

/**
 * Reads every dataset's co-located `maidr` block.
 *
 * Two failures are settled here so no layer builder has to: a block the shared
 * validator rejects, and a block declaring a type this adapter cannot back
 * with the construct it was written on. Both degrade to `null` — the chart is
 * read exactly as it would have been with no block at all — and both say so.
 *
 * @param chart - The chart being read
 * @param chartType - What Chart.js is drawing the chart as
 * @returns One entry per dataset, in chart order
 */
function readDeclarations(chart: ChartJsChart, chartType: string): DatasetDeclarations {
  return chart.data.datasets.map((dataset, index) => {
    const declaration = validateDeclaration(
      dataset.maidr,
      declarationContext(dataset, index),
    );
    if (declaration === null)
      return null;

    const constructs = DECLARED_TYPE_CONSTRUCTS[declaration.type];
    const drawn = drawnKind(dataset, chartType);
    if (constructs === undefined) {
      warn(
        `maidr declaration for "${declaration.type}" on ${datasetRef(dataset, index)} `
        + `names a trace the Chart.js adapter has no reading for; `
        + `reading it as the undeclared chart.`,
      );
      return null;
    }
    if (!constructs.includes(drawn)) {
      warn(
        `maidr declaration for "${declaration.type}" on ${datasetRef(dataset, index)} `
        + `needs a ${constructs.join(' or ')} dataset and this one is drawn as "${drawn}"; `
        + `reading it as the undeclared chart.`,
      );
      return null;
    }
    return declaration;
  });
}

/**
 * What Chart.js draws a dataset with: its own `type`, or the chart's.
 *
 * @param dataset - The dataset being read
 * @param chartType - What Chart.js is drawing the chart as
 * @returns The resolved Chart.js type string
 */
function drawnKind(dataset: ChartJsDataset, chartType: string): string {
  return dataset.type ?? chartType;
}

/**
 * What the page's author declared the chart to be, if anything.
 *
 * The escape hatch for the figures Chart.js draws as a recipe: it wins over
 * every heuristic below, and for the three readings no heuristic can reach —
 * a survival curve, a dumbbell, a gauge — it is the only way in.
 *
 * A co-located block on a dataset outranks the chart-wide
 * {@link MaidrPluginOptions.traceType}, which stays the shorthand for a figure
 * drawn as a single dataset. Where the two disagree the block wins and both
 * are named, because a chart carrying two answers is an edit half-finished.
 *
 * Only one whole-chart reading can win, so where several datasets declare
 * differing types the first in chart order wins and every type found is
 * named. Several datasets declaring the same type is the ordinary case —
 * a survival curve's arms each say what they are — and passes silently.
 *
 * @param declarations - Every dataset's validated block, in chart order
 * @param pluginOptions - Optional per-chart plugin options
 * @returns The declared trace type, or `undefined` when the page does not say
 */
function declaredType(
  declarations: DatasetDeclarations,
  pluginOptions?: MaidrPluginOptions,
): TraceType | undefined {
  const declaredTypes = [...new Set(
    declarations
      .filter((one): one is MaidrTraceDeclaration => one !== null)
      .map(one => one.type),
  )];
  const declared = declaredTypes[0];
  const chartWide = pluginOptions?.traceType;
  if (declared === undefined)
    return chartWide;
  // Several datasets may carry a block — a survival curve's arms each declare
  // themselves — but only one whole-chart reading can win, so blocks that
  // disagree are an edit half-finished in the same way a block disagreeing
  // with the chart-wide option is, and are named the same way.
  if (declaredTypes.length > 1) {
    warn(
      `maidr declarations on this chart read it as `
      + `${declaredTypes.map(one => `"${one}"`).join(' and ')}; a chart has one `
      + `whole-chart reading, so the first ("${declared}") wins.`,
    );
  }
  if (chartWide !== undefined && chartWide !== declared) {
    warn(
      `a maidr declaration reads this chart as "${declared}" and `
      + `plugins.maidr.traceType reads it as "${chartWide}"; the declaration wins.`,
    );
  }
  return declared;
}

function isStacked(chart: ChartJsChart): boolean {
  const scales = chart.options.scales;
  if (!scales)
    return false;
  return scales.x?.stacked === true || scales.y?.stacked === true;
}

// ---------------------------------------------------------------------------
// Layer extraction dispatcher
// ---------------------------------------------------------------------------

/**
 * Positions within the datasets an extractor was given — the whole chart, or
 * one panel's partition of it — backing each layer id it emitted, in MAIDR row
 * order. Only filled in where a layer is backed by some of those datasets
 * rather than all of them; callers fall back to the per-type default.
 */
type LocalDatasetIndices = Map<string, number[]>;

function extractLayers(
  chart: ChartJsChart,
  chartType: string,
  pluginOptions?: MaidrPluginOptions,
  datasetIndices?: LocalDatasetIndices,
): MaidrLayer[] {
  const declarations = readDeclarations(chart, chartType);

  switch (chartType) {
    case 'bar':
      return extractBarLayers(chart, declarations, pluginOptions);
    case 'line':
      return extractLineLayers(chart, declarations, pluginOptions, datasetIndices);
    case 'scatter':
    case 'bubble':
      return extractScatterLayers(chart, declarations, pluginOptions, datasetIndices);
    case 'pie':
    case 'doughnut':
      return extractPieLayers(chart, declarations, pluginOptions, datasetIndices);
    // A radar joins its values into a closed outline and a polar area draws
    // them as wedges; a reader navigates the same spokes either way, which is
    // why `RadarTrace` serves both and the payload is identical.
    case 'radar':
      return extractRadarLayers(chart, TraceType.RADAR, pluginOptions);
    case 'polarArea':
      return extractRadarLayers(chart, TraceType.POLAR_AREA, pluginOptions);
    // The three cartesian controllers of `chartjs-chart-error-bars`. All
    // three parse the same way -- an estimate plus bounds on whichever axis
    // carries the measurement -- so one reading serves them, and the mark
    // each draws around the interval changes nothing a reader is told.
    //
    // `polarAreaWithErrorBars`, the plugin's fourth, is deliberately absent.
    // It draws wedges with radial whiskers, and `RadarTrace` reads a spoke as
    // `{x: angle, y: radius}` with nowhere to put a bound -- so reading it as
    // a polar area would announce the estimate and drop the uncertainty the
    // chart was drawn for. It keeps the explicit refusal below (#1176).
    case 'barWithErrorBars':
    case 'lineWithErrorBars':
    case 'scatterWithErrorBars':
      return extractErrorBarLayers(chart, pluginOptions, datasetIndices);
    case 'boxplot':
      return extractBoxplotLayers(chart, pluginOptions);
    // The boxplot plugin registers both, and a violin is the same summary with
    // a density curve around it -- which the plugin has already computed.
    case 'violin':
      return extractViolinLayers(chart, pluginOptions);
    case 'candlestick':
    case 'ohlc':
      return extractCandlestickLayers(chart, pluginOptions);
    case 'matrix':
      return extractHeatmapLayers(chart, declarations, pluginOptions);
    case 'treemap':
      return extractTreemapLayers(chart, pluginOptions);
    case 'sankey':
      return extractSankeyLayers(chart);
    case 'wordCloud':
      return extractWordCloudLayers(chart);
    // Both `chartjs-chart-venn` controllers: each data point declares the
    // sets it is the region of and the region's size.
    case 'venn':
    case 'euler':
      return extractVennLayers(chart);
    case 'funnel':
      return extractFunnelLayers(chart, pluginOptions, datasetIndices);
    // Both `chartjs-chart-geo` controllers, read as the same trace. A map is
    // a set of named places each carrying one value, whichever mark is drawn
    // at them, and `ChoroplethTrace` walks that set geographically -- which
    // is the reading a bubble map wants too, and the one a marker-mode Google
    // Charts GeoChart already gets.
    case 'choropleth':
    case 'bubbleMap':
      return extractGeoLayers(chart, chartType, pluginOptions, datasetIndices);
    // All three `chartjs-chart-graph` controllers, over the same flat node
    // list. `tree` and `dendrogram` are one hierarchy drawn two ways;
    // `forceDirectedGraph` may carry an edge list that closes a cycle, which
    // is a graph rather than a hierarchy.
    case 'tree':
    case 'dendrogram':
    case 'forceDirectedGraph':
      return extractGraphLayers(chart, chartType, pluginOptions, datasetIndices);
    // Both `chartjs-chart-pcp` controllers. They differ only in the axis
    // element each draws, and the values they carry are the same either way,
    // so one reading serves them -- see `extractParallelLayers` for what a
    // logarithmic axis does and does not change about that.
    case 'pcp':
    case 'logarithmicPcp':
      return extractParallelLayers(chart, pluginOptions);
    default:
      throw new Error(
        `MAIDR Chart.js adapter: unsupported chart type "${chartType}". `
        + 'Supported types: bar, line, scatter, bubble, pie, doughnut, radar, '
        + 'polarArea, boxplot, violin, candlestick, ohlc, matrix, treemap, sankey, '
        + 'wordCloud, funnel, choropleth, bubbleMap, tree, dendrogram, '
        + 'forceDirectedGraph, pcp, logarithmicPcp, barWithErrorBars, '
        + 'lineWithErrorBars, scatterWithErrorBars.',
      );
  }
}

// ---------------------------------------------------------------------------
// Parallel coordinates extraction (chartjs-chart-pcp)
// ---------------------------------------------------------------------------

const PARALLEL_VARIABLE_AXIS = 'Variable';
const PARALLEL_VALUE_AXIS = 'Value';

/** Which chart positions a parallel coordinates payload's rows and columns are. */
export interface ParallelGrid {
  /** The dataset drawing each emitted column, which is each drawn axis. */
  axes: number[];
  /** The dataset position of each emitted row, which is each observation that read. */
  observations: number[];
}

/**
 * The chart positions a parallel coordinates layer is emitted from.
 *
 * Exported because the highlight half has to walk them the same way: a pcp
 * chart's payload is the transpose of its datasets, so its row is an
 * observation and its column an axis -- and a table built by a different walk
 * names a different mark from the one the payload announces (#1024). Sharing
 * this is what keeps the two paired, as `drawnErrorBarIndices` does for the
 * interval charts.
 *
 * @param chart - The Chart.js chart
 * @returns The datasets drawn as axes, and the observations that read
 */
export function parallelGrid(chart: ChartJsChart): ParallelGrid {
  // A hidden dataset is skipped: Chart.js lays out no axis for it, so it is
  // not a column of the drawn chart.
  const axes = chart.data.datasets
    .map((_, index) => index)
    .filter(index => chart.isDatasetVisible?.(index) !== false);

  // How far the widest axis reaches, which is how many observations the
  // chart draws. There is one emptiness check for this reading and it is
  // the caller's: a chart with no datasets, one whose datasets are all
  // hidden, and one whose datasets carry no values all arrive at no rows
  // here, and each is declined by finding none.
  const width = axes.reduce(
    (widest, index) => Math.max(widest, chart.data.datasets[index].data.length),
    0,
  );

  const observations: number[] = [];
  for (let row = 0; row < width; row++) {
    if (axes.some(index => toFiniteNumber(chart.data.datasets[index].data[row]) !== null))
      observations.push(row);
  }

  return { axes, observations };
}

/**
 * Reads a `chartjs-chart-pcp` chart as the parallel coordinates it draws.
 *
 * **The layout is the transpose of the obvious one.** Measured, one dataset
 * is one axis -- `dataset.label` names it, and the plugin gives each its own
 * `LinearAxis` element -- while one entry of `data.labels` is one
 * observation. `ParallelTrace` wants the opposite, a row per observation and
 * a column per axis, so this transposes rather than walking.
 *
 * `PCPScale.getLabels()` is the plugin saying the same thing: it returns the
 * datasets' labels, so its category scale is the list of axis names.
 *
 * **The parse is not read, and here it is actively wrong rather than merely
 * unnecessary.** `_parsed.x` is that category scale parsing an *observation*
 * name against a label list holding the *axis* names, so it never matches and
 * falls back to the index -- capped at the dataset count. Four observations
 * over three axes parse to `x: 0, 1, 2, null`. Only the raw rows say which
 * observation a value belongs to.
 *
 * A hidden dataset is skipped: Chart.js lays out no axis for it, so it is not
 * a column of the drawn chart. A gap is emitted as a positioned point with no
 * reading rather than dropped, which holds the column open -- a point dropped
 * from the middle of an observation used to slide every later value onto the
 * axis before it (#1182).
 *
 * `logarithmicPcp` reads identically. The plugin changes where a value is
 * drawn on its axis, not what the value is, and `ParallelTrace` places a
 * value linearly within its own axis either way -- so a reader is told the
 * right number and hears it at a position the drawing would put slightly
 * elsewhere. Announcing the drawn position instead would mean sonifying a log
 * of the data rather than the data.
 *
 * @param chart - The Chart.js instance
 * @param pluginOptions - The caller's `maidr` plugin options, for axis names
 * @returns One layer, or none when nothing was drawn
 */
function extractParallelLayers(
  chart: ChartJsChart,
  pluginOptions?: MaidrPluginOptions,
): MaidrLayer[] {
  const { axes, observations } = parallelGrid(chart);
  const labels = chart.data.labels ?? [];
  const data: LinePoint[][] = observations.map((row) => {
    const name = labels[row];
    return axes.map(index => ({
      x: parallelAxisName(chart, chart.data.datasets[index], index),
      // `null` rather than omitted: the axis is drawn and the cursor reaches
      // it, so the observation has a position there and no reading.
      y: toFiniteNumber(chart.data.datasets[index].data[row]),
      ...(name === undefined ? {} : { z: String(name) }),
    }));
  });

  if (data.length === 0)
    return [];

  return [{
    id: '0',
    type: TraceType.PARALLEL,
    axes: {
      x: { label: pluginOptions?.axes?.x ? pluginOptions.axes.x : PARALLEL_VARIABLE_AXIS },
      y: { label: pluginOptions?.axes?.y ? pluginOptions.axes.y : PARALLEL_VALUE_AXIS },
    },
    data,
  }];
}

/**
 * What one axis of a parallel coordinates chart is called.
 *
 * The dataset's label, which is what the plugin itself uses everywhere: it
 * becomes the axis element's `id`, it is what `PCPScale.getLabels()` returns
 * for the tick under each axis, and it is what the tooltip names. A displayed
 * axis title takes precedence, being the more descriptive name an author went
 * out of their way to set.
 *
 * @param chart - The Chart.js instance
 * @param dataset - The dataset drawn as this axis
 * @param index - Its position, for the last-resort name
 * @returns The axis name
 */
function parallelAxisName(
  chart: ChartJsChart,
  dataset: ChartJsDataset,
  index: number,
): string {
  const scale = chart.getDatasetMeta(index)?.vScale;
  const title = scale?.options?.title;
  if (title?.display && typeof title.text === 'string' && title.text)
    return title.text;
  return dataset.label ? dataset.label : `Axis ${index + 1}`;
}

// ---------------------------------------------------------------------------
// Bar chart extraction (plain, stacked, dodged)
// ---------------------------------------------------------------------------

function extractBarLayers(
  chart: ChartJsChart,
  declarations: DatasetDeclarations,
  pluginOptions?: MaidrPluginOptions,
): MaidrLayer[] {
  const data = chart.data;

  if (data.datasets.length === 0)
    return [];

  // Floating bars carry two positions rather than a magnitude, so they are
  // neither a bar nor a segmented bar — checked before either.
  if (data.datasets.some(dataset => dataset.data.some(isRangeValue)))
    return [extractFloatingBarLayer(chart, declarations, pluginOptions)];

  if (data.datasets.length > 1) {
    const traceType = isStacked(chart)
      ? (isDivergingSplit(data.datasets) ? TraceType.DIVERGING : TraceType.STACKED)
      : TraceType.DODGED;
    return extractSegmentedBarLayers(chart, pluginOptions, traceType);
  }

  return [singleDatasetToBarLayer(data.datasets[0], data.labels ?? [], chart, pluginOptions)];
}

/**
 * Reads a `chartjs-chart-funnel` chart as the stages it draws.
 *
 * A funnel is a bar chart the trace reads differently: `FunnelTrace` extends
 * `BarTrace` and pitches the **retention** between adjacent stages rather
 * than the count, announcing the counts alongside. So the payload is a bar's,
 * `{x: stage, y: magnitude}`, and this borrows the bar family's own walk --
 * which is also what keeps a gap and a reversed axis behaving the same way
 * here as everywhere else.
 *
 * Measured against a running chart -- `chart.js@4` with
 * `chartjs-chart-funnel@4`, driven headlessly through Chart.js's own
 * BasicPlatform:
 *
 *   - the stages are `data.labels` and the magnitudes are `dataset.data`,
 *     written as plain numbers or as `{x, y}`; both are what `toFiniteNumber`
 *     already reads.
 *
 *   - `indexAxis: 'y'` draws the funnel on its side, and the raw data is
 *     unchanged -- only the parse moves the magnitude to `x`. `funnel` is in
 *     the bar family the grammar's `orientation` table names, so the same
 *     exchange applies, and `singleDatasetToBarLayer` already makes it.
 *
 *   - a `null` stage parses to `y: null` and is skipped rather than announced
 *     as a zero the chart does not draw.
 *
 * **One layer per dataset.** Two datasets are two funnels rather than one
 * segmented chart: a funnel is one population shrinking across ordered
 * stages, so a second series is a second population and not a second segment
 * of the first. That is also the reading the amCharts adapter gives its own
 * funnel series.
 *
 * @param chart - The Chart.js chart
 * @param pluginOptions - The MAIDR plugin options, for the axis labels
 * @param datasetIndices - Collects which dataset backs each emitted layer
 * @returns One layer per dataset
 */
function extractFunnelLayers(
  chart: ChartJsChart,
  pluginOptions?: MaidrPluginOptions,
  datasetIndices?: LocalDatasetIndices,
): MaidrLayer[] {
  const labels = chart.data.labels ?? [];
  return chart.data.datasets.map((dataset, index) => {
    // Recorded rather than left to the per-type default, which is "every
    // dataset, in order": with two funnels that hands both layers the same
    // first dataset, so the second one outlines the first funnel's stages.
    datasetIndices?.set(String(index), [index]);
    return singleDatasetToBarLayer(
      dataset,
      labels,
      chart,
      pluginOptions,
      index,
      TraceType.FUNNEL,
    );
  });
}

/**
 * Whether stacked datasets are drawn back to back around a shared baseline —
 * a population pyramid, or a Likert scale split around its neutral point.
 *
 * Chart.js states nothing about this: the recipe is an ordinary stacked bar
 * chart with one side's values negated, so the sign split *is* the signal.
 * The test is deliberately strict — every dataset must sit wholly on one side,
 * and both sides must be occupied — because a stacked chart that merely
 * happens to contain a negative series is not two sides of anything, and
 * announcing it as one would name a left and a right that the chart does not
 * have.
 *
 * @param datasets - The chart's datasets
 * @returns True when the datasets partition into a negative and a positive side
 */
function isDivergingSplit(datasets: ChartJsDataset[]): boolean {
  let negativeSides = 0;
  let positiveSides = 0;

  for (const dataset of datasets) {
    let hasNegative = false;
    let hasPositive = false;
    for (const value of dataset.data) {
      const num = toFiniteNumber(value);
      // Zero belongs to neither side: a category a series does not reach is
      // written as 0 on both wings of a pyramid.
      if (num === null || num === 0)
        continue;
      if (num < 0)
        hasNegative = true;
      else
        hasPositive = true;
    }
    // A series that crosses the baseline is a series of signed values, not a
    // side of a diverging chart.
    if (hasNegative && hasPositive)
      return false;
    if (hasNegative)
      negativeSides++;
    if (hasPositive)
      positiveSides++;
  }

  return negativeSides > 0 && positiveSides > 0;
}

/**
 * The positions in a chart's data, in the order its categories are drawn.
 *
 * A category axis with `reverse: true` is drawn from the far end -- the
 * last-listed category leftmost on a vertical chart, topmost on a horizontal
 * one -- while `chart.data.labels` and every dataset stay in the order they
 * were written. Nothing in the bar family re-sorts what it is handed:
 * `BarTrace` and `SegmentedTrace` announce `layer.data` as it arrives, unlike
 * `ScatterTrace`, which sorts by ascending x and so cannot be steered from an
 * adapter at all (#1007). Emitting the written order therefore reads a
 * reversed chart backwards (#1015).
 *
 * Exported because the highlight half has to walk the categories the same way.
 * Chart.js paints to canvas and none of these layers carry `selectors`, which
 * looked at first like an absence of the both-halves-must-move hazard of #988
 * or #1000 -- but the plugin outlines by *index*, through the table
 * `computeTargetMaps` builds, and a table built in the written order names a
 * different bar from the one a reversed payload announces (#1024). Sharing
 * this walk is what keeps the two from drifting apart again.
 *
 * @param chart - The chart being read
 * @param count - How many category positions it has
 * @returns `0..count-1`, turned round when the category axis is reversed
 */
export function drawnCategoryPositions(chart: ChartJsChart, count: number): number[] {
  const positions = Array.from({ length: count }, (_, i) => i);
  return chart.options.scales?.[categoryAxis(chart)]?.reverse === true
    ? positions.reverse()
    : positions;
}

/**
 * The keys a category layer drawn on its side carries: its orientation, and
 * where its first category is drawn. A category axis on the left is drawn
 * from the top, and every such layer here lists its categories in the order
 * they are drawn ({@link drawnCategoryPositions}), so the first is the
 * topmost whether or not the axis is reversed. MAIDR cannot measure a canvas
 * to find that out, and without `firstCategory` took the first to be at the
 * bottom: Up walked down the chart.
 *
 * @param isHorizontal - Whether the chart is drawn with `indexAxis: 'y'`
 * @returns The keys, or none for an upright chart
 */
function sidewaysCategories(isHorizontal: boolean): Pick<MaidrLayer, 'orientation' | 'firstCategory'> {
  return isHorizontal ? { orientation: Orientation.HORIZONTAL, firstCategory: 'top' } : {};
}

/**
 * Builds a one-value-per-category layer from a single dataset.
 *
 * Serves the mark variants that differ only in what is drawn at the category:
 * a bar, and the point a dot plot draws instead. `BarTrace` reads both, so the
 * type is a parameter rather than a second copy of this.
 */
function singleDatasetToBarLayer(
  dataset: { label?: string; data: ChartJsDataValue[] },
  labels: (string | number)[],
  chart: ChartJsChart,
  pluginOptions?: MaidrPluginOptions,
  id: number = 0,
  traceType: TraceType = TraceType.BAR,
): MaidrLayer {
  // Horizontal bars (`indexAxis: 'y'`) carry the value on X and the category on
  // Y, matching how `AbstractBarPlot` reads `barValues` for HORIZONTAL. Gap
  // markers (`null` / `NaN`) are skipped so they are never announced or
  // sonified as fabricated zeros.
  const isHorizontal = chart.options.indexAxis === 'y';
  const points: BarPoint[] = [];
  for (const i of drawnCategoryPositions(chart, dataset.data.length)) {
    const num = toFiniteNumber(dataset.data[i]);
    if (num === null)
      continue;
    points.push(isHorizontal
      ? { x: num, y: labels[i] ?? i }
      : { x: labels[i] ?? i, y: num });
  }

  return {
    id: String(id),
    type: traceType,
    // The dataset's label names the layer, as it does every layer below; a
    // layer switch announces it. It is never the layer's `title`, which
    // MAIDR reads as the chart's: that is `plugins.title`'s text.
    name: datasetName(dataset),
    ...sidewaysCategories(isHorizontal),
    axes: {
      x: { label: getAxisLabel(chart, 'x', pluginOptions) },
      y: { label: getAxisLabel(chart, 'y', pluginOptions) },
    },
    data: points,
  };
}

function extractSegmentedBarLayers(
  chart: ChartJsChart,
  pluginOptions: MaidrPluginOptions | undefined,
  traceType: TraceType,
): MaidrLayer[] {
  const data = chart.data;
  const labels = data.labels ?? [];
  const numCategories = Math.max(0, labels.length, ...data.datasets.map(ds => ds.data.length));

  // MAIDR's `SegmentedTrace` indexes its 2-D data as `points[row][col]` where
  // `row` is the group (z) and `col` is the category (x). Iterate by dataset
  // (group) first, then categories within each group, to match that shape.
  // Horizontal bars (`indexAxis: 'y'`) swap value/category between X and Y.
  const isHorizontal = chart.options.indexAxis === 'y';
  const drawn = drawnCategoryPositions(chart, numCategories);
  const points: SegmentedPoint[][] = [];
  for (const dataset of data.datasets) {
    const groupPoints: SegmentedPoint[] = [];
    for (const j of drawn) {
      // The grid must stay rectangular (the model's stacked-summary row sums
      // across equal-length groups), so gaps collapse to 0 — a missing segment
      // contributes nothing — while still guarding against NaN poisoning.
      const num = toFiniteNumber(dataset.data[j]) ?? 0;
      groupPoints.push(isHorizontal
        ? { x: num, y: labels[j] ?? j, z: dataset.label ?? '' }
        : { x: labels[j] ?? j, y: num, z: dataset.label ?? '' });
    }
    points.push(groupPoints);
  }

  return [
    {
      id: '0',
      type: traceType,
      ...sidewaysCategories(isHorizontal),
      axes: {
        x: { label: getAxisLabel(chart, 'x', pluginOptions) },
        y: { label: getAxisLabel(chart, 'y', pluginOptions) },
        z: { label: 'Group' },
      },
      data: points,
    },
  ];
}

// ---------------------------------------------------------------------------
// Floating bar extraction (gantt / waterfall)
// ---------------------------------------------------------------------------

/**
 * Which of a floating bar chart's two readings it is.
 *
 * Chart.js draws a gantt chart, a range bar chart and a waterfall with the
 * same `[start, end]` datum and says nothing to tell them apart, so the shape
 * of the numbers has to. A waterfall is a chain: each step begins where the
 * previous one ended, which is the whole point of the figure and something no
 * schedule does by construction. Everything else is a set of intervals, which
 * is a gantt.
 *
 * Only tested on the default vertical index axis, and only for a single
 * series. A horizontal chart is a schedule drawn the ordinary way round, and a
 * waterfall has one running total rather than several.
 *
 * @param chart - The chart the datasets belong to
 * @returns True when the steps chain into a running total
 */
function isWaterfallSequence(chart: ChartJsChart): boolean {
  if (chart.options.indexAxis === 'y' || chart.data.datasets.length !== 1)
    return false;

  const steps = chart.data.datasets[0].data.filter(isRangeValue).map(rangeBounds);
  if (steps.length < 2)
    return false;

  // The opening, closing and subtotal bars sit on the baseline instead of
  // floating, so they restate the total rather than continuing the chain and
  // are skipped rather than counted as a break in it.
  let links = 0;
  for (let i = 1; i < steps.length; i++) {
    const [start] = steps[i];
    if (start === 0)
      continue;
    if (start !== steps[i - 1][1])
      return false;
    links++;
  }
  return links > 0;
}

function extractFloatingBarLayer(
  chart: ChartJsChart,
  declarations: DatasetDeclarations,
  pluginOptions?: MaidrPluginOptions,
): MaidrLayer {
  // A dumbbell has no heuristic of its own on purpose. One interval per
  // category on a horizontal axis is the same figure a one-lane-per-task gantt
  // draws, down to the datum, so any test that read one as a dumbbell would
  // read every schedule as one too. The author says which, or it stays a gantt.
  switch (declaredType(declarations, pluginOptions)) {
    case TraceType.DUMBBELL:
      return extractDumbbellLayer(chart, pluginOptions);
    case TraceType.WATERFALL:
      return extractWaterfallLayer(chart, pluginOptions);
    case TraceType.GANTT:
      return extractGanttLayer(chart, pluginOptions);
    default:
      return isWaterfallSequence(chart)
        ? extractWaterfallLayer(chart, pluginOptions)
        : extractGanttLayer(chart, pluginOptions);
  }
}

/**
 * Extracts a declared dumbbell chart: one paired comparison per category.
 *
 * Chart.js draws it as a floating bar — the connector between the two dots is
 * the bar itself — so the two ends arrive as the `[start, end]` pair every
 * other floating bar uses. What it does not carry is what the ends *are*: the
 * datum has no room for them and the chart has no legend for a single dataset,
 * which is why they come from the plugin options and default to nothing rather
 * than being guessed from the axis.
 *
 * @param chart - The chart to read
 * @param pluginOptions - Optional per-chart plugin options
 * @returns A single dumbbell layer
 */
function extractDumbbellLayer(
  chart: ChartJsChart,
  pluginOptions?: MaidrPluginOptions,
): MaidrLayer {
  const labels = chart.data.labels ?? [];
  const dataset = chart.data.datasets[0];
  // Rows with nothing to compare are skipped rather than kept as a gap: unlike
  // a gantt lane, an empty dumbbell row has no pair and so no comparison to
  // announce, and the trace's grid is a plain rows x ends rectangle.
  const points: DumbbellPoint[] = [];
  for (const i of drawnCategoryPositions(chart, dataset.data.length)) {
    const value = dataset.data[i];
    if (!isRangeValue(value))
      continue;
    const [start, end] = rangeBounds(value);
    points.push({ x: labels[i] ?? i, start, end });
  }

  const data: DumbbellData = {
    points,
    ...(pluginOptions?.startLabel ? { startLabel: pluginOptions.startLabel } : {}),
    ...(pluginOptions?.endLabel ? { endLabel: pluginOptions.endLabel } : {}),
  };

  // A dumbbell is normally drawn with its categories running down the page,
  // which is Chart.js's `indexAxis: 'y'` — the same reading a gantt gives it.
  const isHorizontal = chart.options.indexAxis === 'y';

  return {
    id: '0',
    type: TraceType.DUMBBELL,
    name: datasetName(dataset),
    ...sidewaysCategories(isHorizontal),
    axes: {
      x: { label: getAxisLabel(chart, 'x', pluginOptions) },
      y: { label: getAxisLabel(chart, 'y', pluginOptions) },
    },
    data,
  };
}

/**
 * What a step does to the running total.
 *
 * A bar drawn from the baseline is the opening, the closing or a subtotal: it
 * restates the total rather than contributing to it, and a reader told a
 * subtotal "rose by 950" would be hearing a contribution the chart never made.
 *
 * @param start - The step's running total before
 * @param end - Its running total after
 * @returns Which kind of step it is
 */
function waterfallKind(start: number, end: number): WaterfallKind {
  if (start === 0)
    return 'total';
  return end < start ? 'decrease' : 'increase';
}

function extractWaterfallLayer(
  chart: ChartJsChart,
  pluginOptions?: MaidrPluginOptions,
): MaidrLayer {
  const labels = chart.data.labels ?? [];
  const points: WaterfallPoint[] = [];

  // The steps are read in the order they are drawn, so a reversed axis is
  // announced the way it is laid out. `isWaterfallSequence` has already run on
  // the written order, where the chaining that identifies a waterfall lives,
  // and each step's own start, end and kind are properties of the step rather
  // than of its neighbours -- so nothing here depends on the order it is
  // walked in.
  for (const i of drawnCategoryPositions(chart, chart.data.datasets[0].data.length)) {
    const value = chart.data.datasets[0].data[i];
    if (!isRangeValue(value))
      continue;
    const [start, end] = rangeBounds(value);
    points.push({
      x: labels[i] ?? i,
      start,
      end,
      delta: end - start,
      kind: waterfallKind(start, end),
    });
  }

  return {
    id: '0',
    type: TraceType.WATERFALL,
    name: datasetName(chart.data.datasets[0]),
    axes: {
      x: { label: getAxisLabel(chart, 'x', pluginOptions) },
      y: { label: getAxisLabel(chart, 'y', pluginOptions) },
    },
    data: points,
  };
}

/**
 * What a unit of the interval axis measures.
 *
 * Only the page's author knows: a linear axis is bare numbers, and a time axis
 * is parsed to epoch milliseconds however `time.unit` chooses to *display* it,
 * so reading `time.unit` here would announce "5 days" for an interval of five
 * milliseconds. A time scale therefore names the unit its numbers are actually
 * in, and everything else names nothing rather than guessing.
 *
 * @param chart - The chart being read
 * @param valueAxis - Which scale the intervals are plotted along
 * @param pluginOptions - Optional per-chart plugin options
 * @returns The unit, or `undefined` when the chart does not say
 */
function ganttUnit(
  chart: ChartJsChart,
  valueAxis: AxisKind,
  pluginOptions?: MaidrPluginOptions,
): string | undefined {
  if (pluginOptions?.unit)
    return pluginOptions.unit;
  return isTimeScale(chart, valueAxis) ? 'milliseconds' : undefined;
}

/** Whether a scale plots instants rather than plain numbers. */
function isTimeScale(chart: ChartJsChart, axisId: string): boolean {
  const type = chart.options.scales?.[axisId]?.type;
  return type === 'time' || type === 'timeseries';
}

/** The names Luxon gives the reader's own zone. */
const READERS_ZONE = new Set(['local', 'system', 'default']);

/**
 * The time zone a time scale is drawn in, when its date adapter is told one:
 * `adapters.date.zone`, which is the Luxon adapter's option. The other
 * adapters draw in the reader's own zone and ignore the option, so a chart
 * that sets it for one of them is read in a zone it is not drawn in; the
 * chart's options do not say which adapter is loaded.
 *
 * @param chart - The chart
 * @param axisId - The time scale
 * @returns A zone a date can be written in, or `undefined` for the reader's
 */
function timeScaleZone(chart: ChartJsChart, axisId: string): string | undefined {
  const option = chart.options.scales?.[axisId]?.adapters?.date?.zone;
  // Luxon takes a name or one of its own `Zone` objects, which carry theirs.
  const name = typeof option === 'object' && option !== null ? (option as { name?: unknown }).name : option;
  if (typeof name !== 'string' || READERS_ZONE.has(name.toLowerCase())) {
    return undefined;
  }
  // Luxon writes a fixed offset as "UTC+3" or "UTC-5:30"; `Intl` as "+03:00".
  const offset = /^utc([+-])(\d{1,2})(?::(\d{2}))?$/i.exec(name);
  const zone = offset ? `${offset[1]}${offset[2].padStart(2, '0')}:${offset[3] ?? '00'}` : name;
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions().timeZone;
  } catch {
    warn(
      `the time scale "${axisId}" is drawn in the zone "${name}", which this browser cannot write a date in; `
      + 'its dates are announced in the reader\'s own zone.',
    );
    return undefined;
  }
}

/**
 * The format a time scale's instants are announced in: a date, in the zone
 * the scale draws them in. Read in the reader's own zone, a chart drawn in
 * UTC announced each midnight as the day before anywhere west of Greenwich.
 *
 * @param chart - The chart
 * @param axisId - The time scale
 * @returns The format
 */
function timeScaleFormat(chart: ChartJsChart, axisId: string): AxisFormat {
  const timeZone = timeScaleZone(chart, axisId);
  return timeZone === undefined ? { type: 'date' } : { type: 'date', dateOptions: { timeZone } };
}

function extractGanttLayer(
  chart: ChartJsChart,
  pluginOptions?: MaidrPluginOptions,
): MaidrLayer {
  const datasets = chart.data.datasets;
  const labels = chart.data.labels ?? [];
  // A gantt drawn the ordinary way runs its bars left to right, which is
  // Chart.js's `indexAxis: 'y'`: the lanes are the category axis and the
  // intervals run along x.
  const isHorizontal = chart.options.indexAxis === 'y';
  const valueAxis: AxisKind = isHorizontal ? 'x' : 'y';

  const laneCount = Math.max(0, labels.length, ...datasets.map(ds => ds.data.length));
  // One lane per category, holding whatever every dataset booked there. A
  // second dataset is a second interval in the same lane — a resource booked
  // twice, a phase that pauses and resumes — so it is named rather than left
  // to be told apart by position.
  const namesIntervals = datasets.length > 1;
  // One order for both: `lanes` names the lanes `points` holds, position for
  // position, so a reversed axis has to turn the two of them over together or
  // every lane would be announced under its neighbour's name.
  const drawn = drawnCategoryPositions(chart, laneCount);
  const points: GanttPoint[][] = [];
  for (const lane of drawn) {
    const intervals: GanttPoint[] = [];
    for (const dataset of datasets) {
      const value = dataset.data[lane];
      if (!isRangeValue(value))
        continue;
      const [start, end] = rangeBounds(value);
      intervals.push({
        x: labels[lane] ?? lane,
        start,
        end,
        ...(namesIntervals && dataset.label ? { label: dataset.label } : {}),
      });
    }
    points.push(intervals);
  }

  const unit = ganttUnit(chart, valueAxis, pluginOptions);
  const data: GanttData = {
    points,
    // Carried for the lanes that hold nothing: an empty lane is a real
    // statement about a schedule and has no interval to name itself with.
    lanes: drawn.map(lane => labels[lane] ?? lane),
    ...(unit ? { unit } : {}),
    // A category y axis is drawn from the top, and `drawn` lists the topmost
    // lane first whether or not it is reversed. MAIDR cannot measure a
    // canvas, so without this Up walked down the schedule.
    ...(isHorizontal ? { firstLane: 'top' as const } : {}),
  };

  // Epoch milliseconds are what a time scale parses its bounds to, and
  // announcing one raw says nothing a reader can place, so the interval axis
  // carries a date format that renders both ends of the span.
  const intervalAxis = {
    label: getAxisLabel(chart, valueAxis, pluginOptions),
    ...(isTimeScale(chart, valueAxis) ? { format: timeScaleFormat(chart, valueAxis) } : {}),
  };
  const laneAxis = { label: getAxisLabel(chart, isHorizontal ? 'y' : 'x', pluginOptions) };

  return {
    id: '0',
    type: TraceType.GANTT,
    ...(isHorizontal ? { orientation: Orientation.HORIZONTAL } : {}),
    axes: isHorizontal
      ? { x: intervalAxis, y: laneAxis }
      : { x: laneAxis, y: intervalAxis },
    data,
  };
}

// ---------------------------------------------------------------------------
// Line chart extraction
// ---------------------------------------------------------------------------

/**
 * Where each Chart.js `stepped` value puts the riser, in {@link StepDirection}
 * terms, read off `_steppedLineTo`: `'after'` draws the riser at the previous
 * x and then runs flat at the new level (`vh`), while `'before'` runs flat at
 * the old level up to the next x and rises there (`hv`).
 */
const STEP_DIRECTION_BY_OPTION: Partial<Record<string, StepDirection>> = {
  before: 'hv',
  after: 'vh',
  middle: 'mid',
};

/**
 * The step convention a line dataset draws, or `undefined` when it draws an
 * ordinary interpolated line. A dataset's own `stepped` wins over the chart's
 * `elements.line` default, which is how Chart.js resolves it.
 */
function stepDirectionOf(
  dataset: ChartJsDataset,
  chart: ChartJsChart,
): StepDirection | undefined {
  const stepped = dataset.stepped ?? chart.options.elements?.line?.stepped;
  if (stepped === undefined || stepped === false) {
    return undefined;
  }
  // Chart.js documents the bare `true` as its 'before' default.
  return stepped === true ? 'hv' : STEP_DIRECTION_BY_OPTION[stepped];
}

/**
 * Whether a line dataset is filled, making it an area band rather than a line.
 *
 * A dataset's own `fill` wins over the chart's `elements.line` default, which
 * is how Chart.js resolves it — the same precedence `stepDirectionOf` uses.
 *
 * Only `false` and an absent setting mean "no fill". Everything else names a
 * boundary and draws a band, and the awkward case is `fill: 0` — a legitimate
 * instruction to fill to dataset 0, and falsy. Testing for truthiness here
 * would read that chart as a plain line.
 *
 * @param dataset - The dataset to classify
 * @param chart - The chart it belongs to, for its element defaults
 * @returns True when the dataset draws a filled band
 */
function isFilledLine(dataset: ChartJsDataset, chart: ChartJsChart): boolean {
  const fill = dataset.fill ?? chart.options.elements?.line?.fill;
  if (fill === undefined || fill === false) {
    return false;
  }
  // The object form comes two ways: `{ target }` names a boundary, and
  // `{ value }` fills to a constant on the value axis with no target at all.
  // Reading only `target` would take the second for a plain line.
  if (typeof fill === 'object') {
    return (fill.target !== undefined && fill.target !== false)
      || fill.value !== undefined;
  }
  return true;
}

/** One layer's worth of line datasets, keyed by what makes them one layer. */
interface LineGroup {
  /** The step convention, or '' for an interpolated line. */
  direction: StepDirection | '';
  /** Whether the datasets are filled to a boundary. */
  filled: boolean;
  /** Indices of the datasets, in chart order. */
  indices: number[];
}

/**
 * The trace type a group of line datasets reads as.
 *
 * A filled band that also stacks is announced as a stacked area even when it
 * is stepped: losing the staircase costs a nuance, while losing the stacking
 * makes the announced number ambiguous — the band's height and the stack's top
 * edge are different magnitudes and nothing would say which was heard. An
 * unstacked stepped band keeps STEP, because nothing accumulates and the
 * staircase is then the more specific reading.
 *
 * The two readings that live below this one — a normalized band and a bump
 * chart — are settled by the values rather than by the options, because
 * Chart.js has no way to declare either.
 *
 * @param group - The group to classify
 * @param chart - The chart it belongs to, for its scales and datasets
 * @param stacked - Whether the chart's scales stack
 * @returns The trace type for the group's layer
 */
function lineGroupType(
  group: LineGroup,
  chart: ChartJsChart,
  stacked: boolean,
): TraceType {
  if (group.filled) {
    if (stacked) {
      return isNormalizedGroup(group, chart.data.datasets)
        ? TraceType.NORMALIZED_AREA
        : TraceType.STACKED_AREA;
    }
    return group.direction === '' ? TraceType.AREA : TraceType.STEP;
  }
  if (group.direction !== '') {
    return TraceType.STEP;
  }
  return isBumpGroup(group, chart) ? TraceType.BUMP : TraceType.LINE;
}

/** The totals a normalized chart's bands are shares of: percent, or unity. */
const NORMALIZED_TOTALS = [100, 1] as const;

/**
 * How far a column's total may sit from the whole and still read as one.
 *
 * Relative, and loose enough to admit shares rounded for display: percentages
 * rounded to whole numbers routinely sum to 99.8 or 100.2, and a chart is not
 * less normalized for having been rounded.
 */
const NORMALIZED_TOLERANCE = 0.005;

/**
 * Whether a stacked band group is normalized — every category a share of one
 * common total.
 *
 * Chart.js has no `stack: 'normalize'` mode of its own: the recipe is an
 * ordinary stacked area whose values were turned into percentages before they
 * were handed over, so the values are the only evidence there is. Two or more
 * bands whose columns all sum to the same whole is that evidence.
 *
 * The honest limit: a normalized chart whose totals were rounded unevenly
 * enough to drift past the tolerance reads as a plain stacked area, which
 * announces the same numbers and only misses the "share of" framing.
 *
 * @param group - The band group to classify
 * @param datasets - The chart's datasets, indexed by the group
 * @returns True when every category totals the same whole
 */
function isNormalizedGroup(group: LineGroup, datasets: ChartJsDataset[]): boolean {
  const bands = group.indices.map(dsIdx => datasets[dsIdx]?.data ?? []);
  // One band is not a share of anything, and a single category totals its own
  // value whatever that is — neither says the chart is normalized.
  if (bands.length < 2)
    return false;
  const categories = Math.max(...bands.map(band => band.length));
  if (categories < 2)
    return false;

  const columnTotals: number[] = [];
  for (let i = 0; i < categories; i++) {
    let total = 0;
    for (const band of bands)
      total += toFiniteNumber(band[i]) ?? 0;
    columnTotals.push(total);
  }

  return NORMALIZED_TOTALS.some(whole =>
    columnTotals.every(total => Math.abs(total - whole) <= whole * NORMALIZED_TOLERANCE),
  );
}

/**
 * Whether a plain line group is a bump chart — rank over time, one line per
 * competitor.
 *
 * Chart.js's bump recipe is a line chart with `scales.y.reverse` so rank 1
 * sits at the top, and a reversed axis alone is nowhere near enough to go on:
 * plenty of charts reverse an axis without their values being ranks. What
 * makes the reading safe is that at every period the values across the series
 * are a permutation of 1..N — the defining property of a ranking, and one no
 * ordinary value series satisfies by accident.
 *
 * @param group - The line group to classify
 * @param chart - The chart it belongs to, for its scales and datasets
 * @returns True when the group's values rank its series at every period
 */
function isBumpGroup(group: LineGroup, chart: ChartJsChart): boolean {
  if (chart.options.scales?.y?.reverse !== true)
    return false;

  const series = group.indices.map(dsIdx => chart.data.datasets[dsIdx]?.data ?? []);
  // A single competitor has no table to climb, and one period has no movement.
  if (series.length < 2)
    return false;
  const periods = Math.max(...series.map(one => one.length));
  if (periods < 2)
    return false;

  for (let i = 0; i < periods; i++) {
    const held = new Set<number>();
    for (const one of series) {
      const rank = toFiniteNumber(one[i]);
      if (rank === null || !Number.isInteger(rank) || rank < 1 || rank > series.length)
        return false;
      if (held.has(rank))
        return false;
      held.add(rank);
    }
  }
  return true;
}

/** Which scale a chart's categories run along, rather than its values. */
function categoryAxis(chart: ChartJsChart): AxisKind {
  return chart.options.indexAxis === 'y' ? 'y' : 'x';
}

/** Whether a scale plots named categories rather than a continuum. */
function isCategoryScale(chart: ChartJsChart, axisId: string): boolean {
  const type = chart.options.scales?.[axisId]?.type;
  // A line chart's category axis is what Chart.js gives it when the config
  // names no type, which is how nearly every one of them is written.
  return type === undefined || type === 'category';
}

/**
 * Whether a line chart is a dot plot — the markers drawn without the line
 * that would join them.
 *
 * Chart.js says this outright, which makes it one of the few recipes that
 * needs no value heuristic: `showLine: false` is its own way of drawing a
 * Cleveland dot plot, and a dataset's setting wins over the chart's default
 * exactly as {@link stepDirectionOf} resolves `stepped`.
 *
 * The category axis has to be a category axis. Points with the line switched
 * off along a continuum is a scatter plot drawn by the line controller, and it
 * has two measured coordinates rather than a value per named category.
 *
 * @param chart - The chart to classify
 * @param declared - What the page declared the chart to be, if anything
 * @returns True when the chart draws one value per category as a point
 */
function isDotPlot(chart: ChartJsChart, declared: TraceType | undefined): boolean {
  if (declared === TraceType.DOT)
    return true;
  if (!isCategoryScale(chart, categoryAxis(chart)))
    return false;
  return chart.data.datasets.every(
    dataset => (dataset.showLine ?? chart.options.showLine) === false,
  );
}

/**
 * Extracts a dot plot as one layer per dataset.
 *
 * The payload is a bar layer's — a value per category, read by `BarTrace` —
 * because that is what the chart holds; the dot is the mark it is drawn with.
 * One layer per series rather than one layer of rows, so a two-series dot plot
 * keeps each series' own range and its own highlight routing, the way
 * {@link extractPieLayers} keeps a doughnut's rings apart.
 *
 * @param chart - The chart to read
 * @param pluginOptions - Optional per-chart plugin options
 * @param datasetIndices - Collects which dataset backs each emitted layer
 * @returns One layer per dataset
 */
function extractDotLayers(
  chart: ChartJsChart,
  pluginOptions?: MaidrPluginOptions,
  datasetIndices?: LocalDatasetIndices,
): MaidrLayer[] {
  const labels = chart.data.labels ?? [];
  return chart.data.datasets.map((dataset, dsIdx) => {
    // Each layer is backed by exactly one dataset, so say which: the caller's
    // per-type default (all datasets, in order) would route every series'
    // highlight to the first one.
    datasetIndices?.set(String(dsIdx), [dsIdx]);
    return singleDatasetToBarLayer(
      dataset,
      labels,
      chart,
      pluginOptions,
      dsIdx,
      TraceType.DOT,
    );
  });
}

/**
 * The time a survival point sits at.
 *
 * A Kaplan-Meier curve is plotted against elapsed time rather than against a
 * row of named categories, so its points are normally written as `{x, y}`
 * objects with no `labels` array to index — the one place in this adapter a
 * line point's own `x` has to be preferred over the category label.
 *
 * @param value - The raw dataset entry
 * @param labels - The chart's category labels, when it has any
 * @param i - The entry's position in the dataset
 * @returns The point's position along the time axis
 */
function survivalTime(
  value: ChartJsDataValue,
  labels: (string | number)[],
  i: number,
): number | string {
  return isPointValue(value) ? value.x : labels[i] ?? i;
}

/** A bound of a confidence band, when the point carries a usable one. */
function bandBound(bound: number | undefined): number | undefined {
  return typeof bound === 'number' && Number.isFinite(bound) ? bound : undefined;
}

/**
 * Extracts a declared Kaplan-Meier curve as one layer, an arm per row.
 *
 * Nothing in a Chart.js config distinguishes a survival curve from any other
 * staircase — it is a `stepped: 'after'` line — so this is only reached by
 * declaration. What makes the declaration worth honouring is the rest of the
 * figure: censoring marks and confidence bands are the two things a survival
 * plot carries that a step chart does not, and Chart.js ignores unknown
 * properties on a datum, so a page rides them on the points themselves as
 * `{x, y, censored, yMin, yMax}` and they arrive here intact.
 *
 * @param chart - The chart to read
 * @param pluginOptions - Optional per-chart plugin options
 * @returns A single survival layer holding every arm
 */
function extractSurvivalLayer(
  chart: ChartJsChart,
  pluginOptions?: MaidrPluginOptions,
): MaidrLayer {
  const labels = chart.data.labels ?? [];

  const arms: SurvivalPoint[][] = chart.data.datasets.map((dataset, dsIdx) => {
    const curve: SurvivalPoint[] = [];
    dataset.data.forEach((value, i) => {
      const y = toFiniteNumber(value);
      if (y === null)
        return;
      // The censoring mark and the band ride on the point itself, which is the
      // only place a Chart.js datum leaves for a fact the config cannot state.
      const marks = isPointValue(value) ? value : undefined;
      const yMin = bandBound(marks?.yMin);
      const yMax = bandBound(marks?.yMax);
      curve.push({
        x: survivalTime(value, labels, i),
        y,
        z: dataset.label ?? `Arm ${dsIdx + 1}`,
        ...(marks?.censored === true ? { censored: true } : {}),
        ...(yMin !== undefined ? { yMin } : {}),
        ...(yMax !== undefined ? { yMax } : {}),
      });
    });
    return curve;
  });

  // Every arm of one figure shares a convention, so the first dataset that
  // states one states it for the layer; a curve drawn without `stepped` at all
  // is still a step function and defaults to the 'after' KM curves are drawn as.
  const direction = chart.data.datasets
    .map(dataset => stepDirectionOf(dataset, chart))
    .find(one => one !== undefined) ?? 'vh';

  return {
    id: '0',
    type: TraceType.SURVIVAL,
    stepDirection: direction,
    axes: {
      x: { label: getAxisLabel(chart, 'x', pluginOptions) },
      y: { label: getAxisLabel(chart, 'y', pluginOptions) },
    },
    data: arms,
  };
}

/**
 * The recall a precision-recall datum was drawn at, when it is a number.
 *
 * The datum's own `x` on a linear scale, which is how a curve is drawn, and
 * the label at its position on a category one -- the same preference
 * {@link survivalTime} makes. A label that is not a number names no recall.
 *
 * @param value - The datum
 * @param labels - The chart's category labels
 * @param i - The datum's position in its dataset
 * @returns The recall, or `null` when the datum names none
 */
function prRecall(
  value: ChartJsDataValue,
  labels: (string | number)[],
  i: number,
): number | null {
  const raw = isPointValue(value) ? value.x : labels[i];
  const recall = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
  return typeof recall === 'number' && Number.isFinite(recall) ? recall : null;
}

/** One datum a declared precision-recall curve reads, and where it sits. */
interface PrCurveRead {
  /** The datum's position in its dataset, which is its Chart.js element index. */
  index: number;
  /** The recall. */
  x: number;
  /** The precision. */
  y: number;
}

/**
 * The data of a dataset that a declared precision-recall curve reads, in the
 * order it reads them: every datum carrying both a recall and a precision.
 *
 * Exported because the highlight half walks the same list, as
 * {@link drawnErrorBarIndices} is: the curve's `col` is a position in this
 * list, and a table built by a different walk would outline a different point
 * from the one announced (#1024).
 *
 * @param chart - The Chart.js chart
 * @param datasetIndex - Which dataset to walk
 * @returns Its read data, in written order
 */
export function drawnPrCurveReads(chart: ChartJsChart, datasetIndex: number): PrCurveRead[] {
  const labels = chart.data.labels ?? [];
  const data = chart.data.datasets[datasetIndex]?.data ?? [];
  const reads: PrCurveRead[] = [];
  data.forEach((value, index) => {
    const y = toFiniteNumber(value);
    const x = prRecall(value, labels, index);
    if (x !== null && y !== null)
      reads.push({ index, x, y });
  });
  return reads;
}

/**
 * Extracts a declared precision-recall figure as one layer, a curve per row.
 *
 * A precision-recall curve is drawn as an ordinary line, with recall along x
 * and precision up y, so nothing in a Chart.js config says it is one; this is
 * reached only by declaration -- a dataset's `maidr` block, or
 * `plugins.maidr.traceType`. Every line dataset is one curve of the figure,
 * gathered into one layer the way a survival curve's arms are, because the
 * curves are read against each other.
 *
 * The threshold rides on the datum, as a survival curve's censoring does,
 * under the name the dataset's own block gives it. `prevalence` and `ap`
 * come off that block too and describe that dataset's curve alone: a curve
 * whose dataset declares none says no baseline rather than borrowing a
 * neighbour's, which may have been scored on different data.
 *
 * @param chart - The chart to read
 * @param declarations - Every dataset's validated block, in chart order
 * @param pluginOptions - Optional per-chart plugin options
 * @returns A single precision-recall layer holding every curve
 */
function extractPrCurveLayer(
  chart: ChartJsChart,
  declarations: DatasetDeclarations,
  pluginOptions?: MaidrPluginOptions,
): MaidrLayer {
  const blocks = declarations.map(one =>
    one?.type === TraceType.PR_CURVE ? one : undefined);

  const curves: PrCurvePoint[][] = chart.data.datasets.map((dataset, dsIdx) => {
    const block: PrCurveDeclaration | undefined = blocks[dsIdx];
    const z = dataset.label ?? `Curve ${dsIdx + 1}`;
    let resolved = false;
    const curve = drawnPrCurveReads(chart, dsIdx).map(({ index, x, y }): PrCurvePoint => {
      const threshold = resolveFieldRef<unknown>(dataset.data[index], block?.threshold, 'threshold');
      resolved ||= threshold !== undefined;
      return {
        x,
        y,
        z,
        ...(typeof threshold === 'number' && Number.isFinite(threshold) ? { threshold } : {}),
      };
    });

    if (block?.threshold !== undefined && curve.length > 0 && !resolved)
      warnUnresolvedRef(declarationContext(dataset, dsIdx), block.threshold, 'threshold');
    if (curve.length > 0 && block !== undefined) {
      curve[0] = {
        ...curve[0],
        ...(block.prevalence !== undefined ? { prevalence: block.prevalence } : {}),
        ...(block.ap !== undefined ? { ap: block.ap } : {}),
      };
    }
    return curve;
  });

  // Only one whole-chart reading can win, so the first block in chart order
  // names the layer, as it decides the type.
  const first = blocks.find(one => one !== undefined);
  return {
    id: '0',
    type: TraceType.PR_CURVE,
    ...(first?.title !== undefined ? { title: first.title } : {}),
    ...(first?.name !== undefined ? { name: first.name } : {}),
    axes: {
      x: { label: getAxisLabel(chart, 'x', pluginOptions) },
      y: { label: getAxisLabel(chart, 'y', pluginOptions) },
    },
    data: curves,
  };
}

/** One band of a declared fan chart, resolved to the two datasets drawing its edges. */
interface ChartJsBand {
  lower: number;
  upper: number;
  /** The dataset drawing the low edge. */
  lowerDs: number;
  /** The dataset drawing the high edge. */
  upperDs: number;
}

/** A declared fan chart: the median's dataset and its bands, outermost first. */
interface PercentileBandPlan {
  median: number;
  bands: ChartJsBand[];
}

/**
 * The dataset a line dataset's `fill` reaches, when it reaches one.
 *
 * Decoded as Chart.js 4.4.7's filler decodes it (`parseFillOption`,
 * `_decodeFill`, `decodeTargetIndex`): the `target` of the object form or the
 * option itself, an integer absolute and a signed one relative, and nothing
 * for `true`, `'origin'`, `'start'`, `'end'`, `'stack'`, `'shape'` or a
 * `{ value }` -- a fill to a constant or to the axis bounds no band.
 *
 * @param chart - The chart being read
 * @param dsIdx - The dataset whose fill to decode
 * @returns The target dataset's index, or null
 */
function fillTargetIndex(chart: ChartJsChart, dsIdx: number): number | null {
  const option = chart.data.datasets[dsIdx]?.fill ?? chart.options.elements?.line?.fill;
  const fill = typeof option === 'object' && option !== null ? option.target : option;
  if (typeof fill !== 'number' && typeof fill !== 'string')
    return null;
  const parsed = typeof fill === 'number' ? fill : Number.parseFloat(fill);
  if (!Number.isInteger(parsed))
    return null;
  const relative = typeof fill === 'string' && (fill.startsWith('-') || fill.startsWith('+'));
  const target = relative ? dsIdx + parsed : parsed;
  const count = chart.data.datasets.length;
  return target === dsIdx || target < 0 || target >= count ? null : target;
}

/**
 * Which way round a band's two edge datasets sit: `1` when the first is the
 * high edge at every position both draw, `-1` when it is the low one, and
 * `0` when they cross or share nothing, which no band does.
 *
 * @param chart - The chart being read
 * @param a - One edge's dataset
 * @param b - The other's
 * @returns The ordering
 */
function edgeOrder(chart: ChartJsChart, a: number, b: number): 1 | -1 | 0 {
  const [rowsA, rowsB] = percentileBandIndices(chart, [a, b]);
  let above = 0;
  let below = 0;
  rowsA.forEach((indexA, col) => {
    const indexB = rowsB[col];
    if (indexA < 0 || indexB < 0)
      return;
    const va = toFiniteNumber(chart.data.datasets[a].data[indexA]);
    const vb = toFiniteNumber(chart.data.datasets[b].data[indexB]);
    if (va === null || vb === null)
      return;
    if (va > vb)
      above += 1;
    else if (va < vb)
      below += 1;
  });
  if (above > 0 && below === 0)
    return 1;
  if (below > 0 && above === 0)
    return -1;
  return 0;
}

/**
 * Every fan chart the line datasets declare, with each band resolved to the
 * two datasets that draw its edges.
 *
 * Chart.js has no range series: a band is one line dataset filled to another
 * through its `fill` option. So a band entry names, by `label`, the dataset
 * that fills, and the dataset it fills to is the other edge -- which of the
 * two is the high one is read from their values, and a pair that crosses is
 * no band. An entry naming no dataset, a dataset filling to none, or a pair
 * already used is reported and left out; the fan keeps the bands it can read.
 *
 * @param chart - The chart being read
 * @param declarations - Every dataset's validated block
 * @returns One plan per declaring dataset
 */
function planPercentileBands(
  chart: ChartJsChart,
  declarations: DatasetDeclarations,
): PercentileBandPlan[] {
  const datasets = chart.data.datasets;
  const used = new Set<number>();
  const declaring = declarations
    .map((one, median) => ({ one, median }))
    .filter((entry): entry is { one: PercentileBandDeclaration; median: number } =>
      entry.one?.type === TraceType.PERCENTILE_BAND);
  declaring.forEach(({ median }) => used.add(median));

  return declaring.map(({ one, median }) => {
    const where = datasetRef(datasets[median], median);
    const refuse = (series: string, why: string): undefined => {
      warn(
        `maidr declaration for "percentile_band" on ${where} names dataset "${series}" `
        + `as a band, ${why}; emitting the layer without it.`,
      );
      return undefined;
    };
    const bands = [...one.bands]
      .sort((a, b) => a.lower - b.lower)
      .map((band): ChartJsBand | undefined => {
        const named = datasets.findIndex((dataset, i) => i !== median && dataset.label === band.series);
        if (named < 0)
          return refuse(band.series, 'which this chart does not have');
        const target = fillTargetIndex(chart, named);
        if (target === null)
          return refuse(band.series, 'which fills to no other dataset; a band is one line filled to another');
        if (used.has(named) || used.has(target))
          return refuse(band.series, 'whose edges another band or median already reads');
        const order = edgeOrder(chart, named, target);
        if (order === 0)
          return refuse(band.series, 'whose two edges cross, which no band\'s do');
        used.add(named);
        used.add(target);
        return order === 1
          ? { lower: band.lower, upper: band.upper, lowerDs: target, upperDs: named }
          : { lower: band.lower, upper: band.upper, lowerDs: named, upperDs: target };
      })
      .filter((band): band is ChartJsBand => band !== undefined);
    return { median, bands };
  });
}

/**
 * A fan chart's datasets in the order `PercentileBandTrace` reads its rows:
 * the quantiles lowest first, so every band's low edge from the outermost
 * in, then the median, then every high edge from the innermost out.
 *
 * @param plan - The fan chart
 * @returns The dataset behind each row
 */
function percentileBandRows(plan: PercentileBandPlan): number[] {
  return [
    ...plan.bands.map(band => band.lowerDs),
    plan.median,
    ...[...plan.bands].reverse().map(band => band.upperDs),
  ];
}

/**
 * For each row of a fan chart, the element index drawing it at each of the
 * median's positions, or `-1` where that row's dataset draws nothing there.
 *
 * The columns are the median's finite data, in the order the category axis is
 * drawn. A row reached by the same position on a category axis, and by the
 * same `x` where the data are `{x, y}` points -- which a band authored along a
 * linear or time scale routinely starts later or ends earlier than its median.
 *
 * Exported because the highlight table walks the same list the extractor
 * reads, as {@link drawnPrCurveReads} is: a table built by a different walk
 * would outline a different point from the one announced (#1024).
 *
 * @param chart - The chart being read
 * @param rows - The dataset behind each row; the median is the middle one
 * @returns One index per row per column
 */
export function percentileBandIndices(chart: ChartJsChart, rows: readonly number[]): number[][] {
  const datasets = chart.data.datasets;
  const median = rows[Math.floor(rows.length / 2)];
  const medianData = datasets[median]?.data ?? [];
  const columns = drawnCategoryPositions(chart, medianData.length)
    .filter(i => toFiniteNumber(medianData[i]) !== null);

  return rows.map((dsIdx) => {
    const data = datasets[dsIdx]?.data ?? [];
    const byX = new Map<unknown, number>();
    data.forEach((value, i) => {
      if (isPointValue(value) && !byX.has(value.x))
        byX.set(value.x, i);
    });
    return columns.map((i) => {
      const at = medianData[i];
      const index = isPointValue(at) ? (byX.get(at.x) ?? -1) : i;
      return index >= 0 && index < data.length && toFiniteNumber(data[index]) !== null ? index : -1;
    });
  });
}

/**
 * Extracts one declared fan chart as a `percentile_band` layer: a point per
 * position of the median, carrying the median at level 0.5 and each band's
 * edges at the levels the block gave them; an edge that draws nothing at a
 * position is a gap there.
 *
 * Chart.js draws into a canvas, so the layer has no selectors: the plugin
 * outlines the quantile the reader is on as the point its own dataset draws
 * at that position, through the table {@link percentileBandIndices} builds.
 *
 * @param chart - The chart being read
 * @param plan - The fan chart
 * @param declarations - Every dataset's block, for the title and name
 * @param id - The layer's id
 * @param pluginOptions - Optional per-chart plugin options
 * @returns The layer
 */
function extractPercentileBandLayer(
  chart: ChartJsChart,
  plan: PercentileBandPlan,
  declarations: DatasetDeclarations,
  id: string,
  pluginOptions?: MaidrPluginOptions,
): MaidrLayer {
  const datasets = chart.data.datasets;
  const labels = chart.data.labels ?? [];
  const rows = percentileBandRows(plan);
  const table = percentileBandIndices(chart, rows);
  const levels = [
    ...plan.bands.map(band => band.lower),
    0.5,
    ...[...plan.bands].reverse().map(band => band.upper),
  ];
  const medianRow = table[plan.bands.length];
  const medianData = datasets[plan.median].data;

  const data: PercentileBandPoint[] = medianRow.map((i, col) => {
    const at = medianData[i];
    const quantiles: PercentileBandQuantile[] = rows.map((dsIdx, row) => {
      const index = table[row][col];
      return {
        level: levels[row],
        value: index < 0 ? null : toFiniteNumber(datasets[dsIdx].data[index]),
      };
    });
    return { x: labels[i] ?? (isPointValue(at) ? at.x : i), quantiles };
  });

  const block = declarations[plan.median];
  const name = block?.name ?? datasetName(datasets[plan.median]);
  return {
    id,
    type: TraceType.PERCENTILE_BAND,
    ...(block?.title !== undefined ? { title: block.title } : {}),
    ...(name !== undefined ? { name } : {}),
    axes: {
      x: { label: getAxisLabel(chart, 'x', pluginOptions) },
      y: { label: getAxisLabel(chart, 'y', pluginOptions) },
    },
    data,
  };
}

function extractLineLayers(
  chart: ChartJsChart,
  declarations: DatasetDeclarations,
  pluginOptions?: MaidrPluginOptions,
  datasetIndices?: LocalDatasetIndices,
): MaidrLayer[] {
  const data = chart.data;
  const labels = data.labels ?? [];

  // A chart with no datasets still emits its (empty) line layer, as callers
  // downstream expect one layer per line chart.
  if (data.datasets.length === 0) {
    return [{
      id: '0',
      type: TraceType.LINE,
      axes: {
        x: { label: getAxisLabel(chart, 'x', pluginOptions) },
        y: { label: getAxisLabel(chart, 'y', pluginOptions) },
      },
      data: [],
    }];
  }

  // Both readings replace the layer rather than refine one, so they are
  // settled before the datasets are bucketed by mark: a dot plot has no line
  // to be stepped or filled, and a survival curve is one figure whose arms
  // belong together whatever each dataset declares.
  const declared = declaredType(declarations, pluginOptions);
  if (declared === TraceType.SURVIVAL)
    return [extractSurvivalLayer(chart, pluginOptions)];
  if (declared === TraceType.PR_CURVE)
    return [extractPrCurveLayer(chart, declarations, pluginOptions)];

  // A fan chart takes the median and its bands' edges out of the chart and
  // leaves every other dataset to the ordinary reading: a forecast's fan is
  // routinely drawn beside the history it continues.
  const layers: MaidrLayer[] = [];
  const absorbed = new Set<number>();
  if (declared === TraceType.PERCENTILE_BAND) {
    const plans = planPercentileBands(chart, declarations);
    if (plans.length === 0) {
      warn(
        'plugins.maidr.traceType "percentile_band" names no bands; a fan chart is declared '
        + 'with a maidr block on its median dataset, which names each band. Reading the chart '
        + 'as the undeclared one.',
      );
    }
    for (const plan of plans) {
      const rows = percentileBandRows(plan);
      rows.forEach(dsIdx => absorbed.add(dsIdx));
      const id = String(layers.length);
      datasetIndices?.set(id, rows);
      layers.push(extractPercentileBandLayer(chart, plan, declarations, id, pluginOptions));
    }
  }

  if (absorbed.size === 0 && isDotPlot(chart, declared))
    return extractDotLayers(chart, pluginOptions, datasetIndices);

  // Read in the order the categories are *drawn*, which a reversed axis turns
  // round (#1029): the written order announces the chart as its own mirror
  // image -- every value right, the shape backwards, and with it the stereo
  // pan, the braille line and the direction autoplay sweeps.
  //
  // Skip gap markers (`null` / `NaN`) so they are never sonified as a 0 tone;
  // the plugin re-derives the original Chart.js indices for highlight
  // alignment, from this same walk so the two cannot disagree (#1024).
  //
  // A line plotted along a linear or time x scale is authored as `{x, y}`
  // objects and carries no `labels` array, so there is nothing at `labels[i]`
  // and the array position is not the reading -- the datum's own coordinate
  // is. Same preference `survivalTime` makes, for the same reason. The
  // categorical case is unaffected: a label, where there is one, still names
  // the position.
  const continuousX = categoryAxis(chart) === 'x' && !isCategoryScale(chart, 'x');
  // A time scale parses its coordinates to epoch milliseconds, and one
  // announced raw says nothing a reader can place -- so the axis names the
  // rendering, as a Gantt's interval axis does.
  const timeFormat = continuousX && isTimeScale(chart, 'x') ? timeScaleFormat(chart, 'x') : undefined;
  // A date adapter told a zone reads a date written without one in that
  // zone ("2024-01-15T09:00" is nine in the morning there), and the date
  // format would read the same text in the reader's. So on such a scale a
  // point is named by the instant Chart.js parsed it to, which is where it
  // is drawn.
  const zoned = timeFormat?.dateOptions?.timeZone !== undefined;
  const linePoints = (dataset: ChartJsDataset, dsIdx: number): LinePoint[] => {
    const points: LinePoint[] = [];
    const parsed = zoned ? chart.getDatasetMeta(dsIdx)?._parsed ?? [] : [];
    for (const i of drawnCategoryPositions(chart, dataset.data.length)) {
      const value = dataset.data[i];
      const num = toFiniteNumber(value);
      if (num === null)
        continue;
      const instant = parsed[i]?.x;
      points.push({
        x: typeof instant === 'number' && Number.isFinite(instant)
          ? instant
          : labels[i] ?? (continuousX && isPointValue(value) ? value.x : i),
        y: num,
        z: dataset.label ?? `Line ${dsIdx + 1}`,
      });
    }
    return points;
  };

  // A stepped dataset is piecewise constant rather than interpolated, so it
  // belongs to a step layer instead — one per convention, since a layer
  // announces a single `stepDirection` for all of its series. Datasets keep
  // their chart order within whichever layer they land in.
  //
  // A filled dataset splits the same way and for the same reason: a band and a
  // line are different trace types, so they cannot share a layer.
  const groups = new Map<string, LineGroup>();
  for (let dsIdx = 0; dsIdx < data.datasets.length; dsIdx++) {
    if (absorbed.has(dsIdx))
      continue;
    const direction = stepDirectionOf(data.datasets[dsIdx], chart) ?? '';
    const filled = isFilledLine(data.datasets[dsIdx], chart);
    const key = `${direction}|${filled}`;
    const bucket = groups.get(key);
    if (bucket) {
      bucket.indices.push(dsIdx);
    } else {
      groups.set(key, { direction, filled, indices: [dsIdx] });
    }
  }

  const axes = {
    x: {
      label: getAxisLabel(chart, 'x', pluginOptions),
      ...(timeFormat ? { format: timeFormat } : {}),
    },
    y: { label: getAxisLabel(chart, 'y', pluginOptions) },
  };

  const stacked = isStacked(chart);
  // Plain lines first, so a mixed chart keeps the line layer where it was;
  // then bands, then the stepped variants of each. Ranking rather than sorting
  // on the composite key keeps that order readable and stable.
  const rank = (group: LineGroup): number =>
    Number(group.direction !== '') * 2 + Number(group.filled);
  const ordered = [...groups.values()].sort((a, b) => rank(a) - rank(b));
  for (const group of ordered) {
    const id = String(layers.length);
    datasetIndices?.set(id, group.indices);
    const type = lineGroupType(group, chart, stacked);
    layers.push({
      id,
      type,
      axes,
      // Only a layer actually read as a staircase announces a convention. A
      // stacked band that happens to be stepped is read as an area, and
      // declaring a direction on it would describe navigation it does not have.
      ...(type === TraceType.STEP ? { stepDirection: group.direction as StepDirection } : {}),
      // A reversed y axis draws first place at the top, and the bump reading
      // requires one today. MAIDR cannot measure a canvas, so where first
      // place is drawn is said, from the same axis; unsaid, Up moved to the
      // next larger rank, down the drawing.
      ...(type === TraceType.BUMP
        ? { firstPlace: chart.options.scales?.y?.reverse === true ? 'top' as const : 'bottom' as const }
        : {}),
      data: group.indices.map(dsIdx => linePoints(data.datasets[dsIdx], dsIdx)),
    });
  }

  return layers;
}

// ---------------------------------------------------------------------------
// Radar / polar area chart extraction
// ---------------------------------------------------------------------------

/**
 * Axis labels for a radar or polar area layer.
 *
 * Neither has an x or a y scale — they are drawn against a single radial `r`
 * scale — so {@link getAxisLabel} would fall through to its `'X'`/`'Y'`
 * default and announce an axis the chart does not have. Name what the two
 * positions mean instead, the way {@link getPieAxes} does: `x` is what the
 * spokes are, `y` is what their magnitudes measure, which is the one of the
 * two Chart.js can actually title.
 *
 * @param chart - The chart being read
 * @param pluginOptions - Optional per-chart plugin options
 * @returns The layer's axes
 */
function getRadarAxes(
  chart: ChartJsChart,
  pluginOptions?: MaidrPluginOptions,
): MaidrLayer['axes'] {
  const radialTitle = chart.options.scales?.r?.title?.text;
  return {
    x: { label: pluginOptions?.axes?.x ?? 'Category' },
    y: { label: pluginOptions?.axes?.y ?? radialTitle ?? 'Value' },
  };
}

/**
 * Extracts a radar or polar area chart as one multi-series layer.
 *
 * The payload is a line layer's — a row per dataset, a column per spoke —
 * because that is what a reader navigates either way; what the circle adds is
 * carried by `RadarTrace` in the panning rather than in the data. The line
 * extractor is deliberately not reused for it: a radar dataset is very
 * commonly `fill: true`, which would bucket it as an area band, and a radar
 * has no stacking or step convention for those buckets to mean anything.
 *
 * @param chart - The chart to read
 * @param traceType - Which of the two marks the chart draws
 * @param pluginOptions - Optional per-chart plugin options
 * @returns A single layer holding every series
 */
function extractRadarLayers(
  chart: ChartJsChart,
  traceType: TraceType,
  pluginOptions?: MaidrPluginOptions,
): MaidrLayer[] {
  const labels = chart.data.labels ?? [];

  // Gap markers (`null` / `NaN`) are skipped, as they are on a line, so a
  // missing spoke is never sonified as a fabricated zero.
  const points: LinePoint[][] = chart.data.datasets.map((dataset, dsIdx) => {
    const spokes: LinePoint[] = [];
    dataset.data.forEach((value, i) => {
      const num = toFiniteNumber(value);
      if (num === null)
        return;
      spokes.push({
        x: labels[i] ?? i,
        y: num,
        z: dataset.label ?? `Series ${dsIdx + 1}`,
      });
    });
    return spokes;
  });

  return [
    {
      id: '0',
      type: traceType,
      axes: getRadarAxes(chart, pluginOptions),
      data: points,
    },
  ];
}

// ---------------------------------------------------------------------------
// Scatter / Bubble chart extraction
// ---------------------------------------------------------------------------

/**
 * What a bubble's radius is called when the page does not say.
 *
 * Chart.js has no scale for `r`, so unlike x and y there is no axis title to
 * read it off. "Size" describes what the reader is being told rather than
 * naming the variable, which only the page's author knows -- they can supply
 * it through the plugin's `axes.z`.
 */
const DEFAULT_BUBBLE_SIZE_LABEL = 'Size';

/**
 * A declaration this adapter reads a cloud of points from.
 *
 * All three are drawn as a Chart.js scatter and navigated identically; what a
 * volcano and a Manhattan add is an identity per point and the threshold the
 * figure is read through.
 */
type PointDeclaration = ScatterDeclaration | VolcanoDeclaration | ManhattanDeclaration;

/** A declaration whose points carry an identity the grammar has room for. */
type NamedPointDeclaration = VolcanoDeclaration | ManhattanDeclaration;

/**
 * Whether a validated block declares one of the point-cloud readings.
 *
 * @param declaration - A dataset's validated block, or `null`
 * @returns True when the block is a point-cloud declaration
 */
function isPointDeclaration(
  declaration: MaidrTraceDeclaration | null,
): declaration is PointDeclaration {
  return declaration !== null
    && (declaration.type === TraceType.SCATTER
      || declaration.type === TraceType.VOLCANO
      || declaration.type === TraceType.MANHATTAN);
}

/**
 * The declaration whose points carry a label and a group, when this one does.
 *
 * `ScatterPoint` has no identity field, so a declared `point` layer reads
 * exactly as an undeclared one and nothing is read off its data rows.
 *
 * @param declaration - The layer's declaration, when it has one
 * @returns The declaration, or `undefined` when it names no identity
 */
function namedPoints(
  declaration: PointDeclaration | null,
): NamedPointDeclaration | undefined {
  return declaration !== null && declaration.type !== TraceType.SCATTER
    ? declaration
    : undefined;
}

/**
 * Whether a declaration absorbs the sibling datasets drawn after it.
 *
 * A Manhattan is one cloud split across a dataset per chromosome — 22 layers
 * a reader must switch between is not a reading of that figure — so it
 * absorbs by default. A volcano's siblings are usually up-regulated,
 * down-regulated and unchanged, which are three things a reader wants told
 * apart, so it does not.
 *
 * @param declaration - The declaration starting the layer
 * @returns True when following undeclared siblings join this layer
 */
function mergesSiblings(declaration: PointDeclaration): boolean {
  return declaration.merge ?? declaration.type === TraceType.MANHATTAN;
}

/**
 * The chart-wide reading, in the form a layer is built from.
 *
 * `plugins.maidr.traceType` predates the co-located block and stays the
 * shorthand for a figure drawn as a single dataset; it is the third step of
 * the precedence order, below a block on the dataset itself. It carries no
 * field names and no cutoffs, so what it buys is the trace type and whatever
 * identity the default name chain finds on the data — a real reading, and a
 * smaller one than a block gives.
 *
 * @param pluginOptions - Optional per-chart plugin options
 * @returns The chart-wide declaration, or `null` when the page names no point cloud
 */
function chartWidePointDeclaration(
  pluginOptions?: MaidrPluginOptions,
): PointDeclaration | null {
  switch (pluginOptions?.traceType) {
    case TraceType.VOLCANO:
      return { type: TraceType.VOLCANO };
    case TraceType.MANHATTAN:
      return { type: TraceType.MANHATTAN };
    default:
      return null;
  }
}

/** One emitted point layer: which datasets back it, and what they declare. */
interface PointGroup {
  /** The dataset the layer is identified and named by. */
  index: number;
  /** Every dataset backing the layer, in chart order. */
  indices: number[];
  declaration: PointDeclaration | null;
  /**
   * The legend the layer's points are told apart by: one name per entry of
   * `indices`, in chart order. Present only on a series cloud.
   */
  series?: SeriesLegend;
}

/** The legend of a scatter whose datasets are its categories. */
interface SeriesLegend {
  /** Each backing dataset's legend entry, in the order the legend lists them. */
  levels: string[];
  /** What the legend is called, where the chart draws a title over it. */
  label?: string;
}

/**
 * The title Chart.js draws over its legend, when it draws one.
 *
 * `plugins.legend.title.text` is ignored by Chart.js unless `display` is
 * set, so a text left in a config with the title switched off names nothing
 * the chart shows.
 *
 * @param chart - The chart being read
 * @returns The legend's title
 */
function legendTitle(chart: ChartJsChart): string | undefined {
  const legend = chart.options.plugins?.legend as
    { title?: { display?: unknown; text?: unknown } } | undefined;
  return legend?.title?.display === true ? legendText(legend.title.text) : undefined;
}

/**
 * The one layer a scatter's datasets make together, when they are one cloud
 * split by a legend.
 *
 * "Colour = series" is the usual Chart.js scatter: the datasets share both
 * axes and differ in name alone. Read as a layer each, the reader never
 * hears the whole cloud. As one layer whose points carry their dataset's
 * name, MAIDR offers the whole cloud and a view per series, and the
 * highlight still reaches every mark, since a point layer already names the
 * `(dataset, element)` behind each of its points.
 *
 * Anything that makes the datasets more than a legend keeps them apart, as
 * before:
 *
 * - a `maidr` block on any dataset, or a chart-wide volcano or Manhattan:
 *   the author has said how the datasets are to be read;
 * - datasets drawn differently, or against different scales: their points
 *   do not share a coordinate space, and one layer has one pair of axes;
 * - a hidden dataset: its points are not on the canvas, and a combined view
 *   would both announce them and have nothing to outline;
 * - a dataset with no label, one that is a colour, or two with the same
 *   label: the legend does not tell those points apart, and a name made up
 *   here would be read as the chart's own;
 * - more series than MAIDR makes views for, which would leave the combined
 *   view and take away the per-series layers.
 *
 * @param chart - The chart being read
 * @param chartWide - The chart-wide reading, for datasets carrying no block
 * @returns The group, or `null` when the datasets stay a layer each
 */
function seriesCloud(
  chart: ChartJsChart,
  chartWide: PointDeclaration | null,
): PointGroup | null {
  const datasets = chart.data.datasets;
  if (chartWide !== null || datasets.length < 2 || datasets.length > MAX_SCATTER_VIEWS)
    return null;

  const chartType = chart.config.type;
  const first = datasets[0];
  const levels: string[] = [];
  for (const [index, dataset] of datasets.entries()) {
    const name = legendText(datasetName(dataset));
    if (
      name === undefined
      || levels.includes(name)
      || carriesDeclaration(dataset)
      || dataset.hidden === true
      || chart.isDatasetVisible?.(index) === false
      || drawnKind(dataset, chartType) !== drawnKind(first, chartType)
      || (dataset.xAxisID ?? 'x') !== (first.xAxisID ?? 'x')
      || (dataset.yAxisID ?? 'y') !== (first.yAxisID ?? 'y')
    ) {
      return null;
    }
    levels.push(name);
  }

  const label = legendTitle(chart);
  return {
    index: 0,
    indices: datasets.map((_, index) => index),
    declaration: null,
    series: { levels, ...(label !== undefined ? { label } : {}) },
  };
}

/**
 * Which datasets become one layer.
 *
 * Datasets that are one cloud split by a legend are one layer
 * ({@link seriesCloud}). Otherwise the convention is one layer per dataset,
 * which keeps apart series that do not share a reading. A declaration
 * that merges overrides it for its own run: every *following* dataset drawn
 * the same way that carries no declaration of its own joins the declaring
 * layer, up to the next dataset that declares something.
 *
 * @param chart - The chart being read
 * @param declarations - Every dataset's validated block, in chart order
 * @param chartWide - The chart-wide reading, for datasets carrying no block
 * @returns One group per emitted layer, in chart order
 */
function groupPointDatasets(
  chart: ChartJsChart,
  declarations: DatasetDeclarations,
  chartWide: PointDeclaration | null,
): PointGroup[] {
  const cloud = seriesCloud(chart, chartWide);
  if (cloud !== null)
    return [cloud];

  const chartType = chart.config.type;
  const groups: PointGroup[] = [];
  let absorbing: PointGroup | null = null;

  for (let index = 0; index < chart.data.datasets.length; index++) {
    const dataset = chart.data.datasets[index];
    const declaration = declarations[index] ?? null;

    // A dataset carrying a block of its own is never absorbed, even where the
    // block turned out to be one this adapter cannot read: the author was
    // saying this dataset is not simply more of the cloud before it, and they
    // have already been told why the block did not take.
    if (
      !carriesDeclaration(dataset)
      && absorbing !== null
      && drawnKind(dataset, chartType)
      === drawnKind(chart.data.datasets[absorbing.index], chartType)
    ) {
      absorbing.indices.push(index);
      continue;
    }

    const group: PointGroup = {
      index,
      indices: [index],
      declaration: isPointDeclaration(declaration) ? declaration : chartWide,
    };
    groups.push(group);
    absorbing = group.declaration !== null && mergesSiblings(group.declaration)
      ? group
      : null;
  }

  return groups;
}

/**
 * The cutoffs a volcano or Manhattan layer is read through.
 *
 * Nothing here is inferred. A Chart.js scatter states no line, and a guessed
 * one would sort every point in the figure onto the wrong side of it,
 * silently; a Manhattan's x-axis dividers are chromosome boundaries rather
 * than an effect-size cutoff. A layer that declares neither is emitted with no
 * option block at all and reports no findings, which is the reading its data
 * supports.
 *
 * @param declaration - The layer's declaration
 * @returns The declared cutoffs, or `undefined` when none were declared
 */
function thresholdOptionsOf(declaration: NamedPointDeclaration): ThresholdOptions | undefined {
  const options: ThresholdOptions = {
    ...(declaration.significance !== undefined
      ? { significance: declaration.significance }
      : {}),
    ...(declaration.significanceDirection !== undefined
      ? { significanceDirection: declaration.significanceDirection }
      : {}),
    ...(declaration.effect !== undefined ? { effect: declaration.effect } : {}),
  };
  return Object.keys(options).length > 0 ? options : undefined;
}

/**
 * One point's identity or region, in the form the grammar carries it.
 *
 * `VolcanoPoint.label` and `.group` are strings, and a chromosome is very
 * often authored as the number 7. Anything else — an object, a boolean, an
 * empty string — is left out rather than stringified into an announcement.
 *
 * @param row - The datum the chart bound to the mark
 * @param ref - The field the author named, or `undefined` to default
 * @param canonical - The grammar field being filled
 * @returns The text, or `undefined` when nothing usable resolved
 */
function pointText(
  row: unknown,
  ref: FieldRef | undefined,
  canonical: string,
): string | undefined {
  const value = resolveFieldRef<unknown>(row, ref, canonical);
  if (typeof value === 'string' && value !== '')
    return value;
  if (typeof value === 'number' && Number.isFinite(value))
    return String(value);
  return undefined;
}

/**
 * Where a point sits on a time scale, in epoch milliseconds.
 *
 * Chart.js has already parsed the coordinate, whatever it was written as: a
 * number, a `Date`, or a string its date adapter reads, in the scale's zone
 * when it is told one. Where there is no parse to read, a `Date` or a string
 * the browser can read is its instant, and anything else is left as it is.
 *
 * @param parsed - What Chart.js parsed the coordinate to
 * @param written - The coordinate as the dataset holds it
 * @returns The instant
 */
function instantOf(parsed: number | undefined, written: unknown): number {
  if (typeof parsed === 'number' && Number.isFinite(parsed)) {
    return parsed;
  }
  const instant = written instanceof Date
    ? written.valueOf()
    : typeof written === 'string' ? Date.parse(written) : Number.NaN;
  return Number.isFinite(instant) ? instant : written as number;
}

function extractScatterLayers(
  chart: ChartJsChart,
  declarations: DatasetDeclarations,
  pluginOptions?: MaidrPluginOptions,
  datasetIndices?: LocalDatasetIndices,
): MaidrLayer[] {
  const chartWide = chartWidePointDeclaration(pluginOptions);
  // A time scale plots instants, and one announced as the number it is drawn
  // at ("When is 1,705,330,800,000") says nothing a reader can place. Such an
  // axis is read as a date, as a line's is.
  const timeFormats = {
    x: isTimeScale(chart, 'x') ? timeScaleFormat(chart, 'x') : undefined,
    y: isTimeScale(chart, 'y') ? timeScaleFormat(chart, 'y') : undefined,
  };
  const timed = { x: timeFormats.x !== undefined, y: timeFormats.y !== undefined };
  return groupPointDatasets(chart, declarations, chartWide).map((group) => {
    const declaration = group.declaration;
    const named = namedPoints(declaration);
    const series = group.series;
    const points = group.indices.flatMap((index, position) => {
      const read = datasetToScatterPoints(
        chart.data.datasets[index],
        named,
        timed.x || timed.y ? { ...timed, parsed: chart.getDatasetMeta(index)?._parsed ?? [] } : undefined,
      );
      // The dataset a point came from is its category. It is added to each
      // point in place, so the layer's data stays the datasets' points in
      // chart order, which is the order the highlight replays them in.
      return series === undefined
        ? read
        : read.map(point => ({ ...point, zGroup: series.levels[position] }));
    });
    reportPointGaps(chart, group, points);

    const id = String(group.index);
    // Each layer says which datasets back it. The caller's per-type default
    // reads a scatter layer's id as its lone dataset index, which a merged
    // Manhattan — one layer over 22 datasets — is not.
    datasetIndices?.set(id, group.indices);

    const thresholds = named !== undefined ? thresholdOptionsOf(named) : undefined;
    // A merged layer's declaring dataset names one chromosome of a cloud, not
    // the cloud, so only a layer that really is one series takes its label.
    const name = declaration?.name
      ?? (group.indices.length === 1 ? datasetName(chart.data.datasets[group.index]) : undefined);

    return {
      id,
      type: declaration?.type ?? TraceType.SCATTER,
      ...(declaration?.title !== undefined ? { title: declaration.title } : {}),
      ...(name !== undefined ? { name } : {}),
      axes: withLogScale({
        x: { label: getAxisLabel(chart, 'x', pluginOptions), ...(timeFormats.x ? { format: timeFormats.x } : {}) },
        y: { label: getAxisLabel(chart, 'y', pluginOptions), ...(timeFormats.y ? { format: timeFormats.y } : {}) },
        // Only when a radius was actually carried. This serves plain scatter
        // too, and a `z` axis on a chart with no third variable would announce
        // a label for something that is not there.
        ...(points.some(point => point.z !== undefined) && {
          z: { label: pluginOptions?.axes?.z ?? DEFAULT_BUBBLE_SIZE_LABEL },
        }),
      }, {
        x: chart.options.scales?.x?.type === 'logarithmic',
        y: chart.options.scales?.y?.type === 'logarithmic',
      }),
      ...(thresholds !== undefined ? { thresholdOptions: thresholds } : {}),
      ...(series !== undefined ? { scatterGroups: series } : {}),
      data: points,
    };
  });
}

/**
 * Reports what a declared point layer asked for and did not get.
 *
 * Two silences are worth breaking. A field name the author wrote that no row
 * carries is a typo, and the layer would otherwise arrive quietly missing the
 * identity the chart is read for. A volcano or Manhattan with no significance
 * cutoff is a real chart and is emitted, but it reports no findings — which is
 * the one thing an author declaring the type was after.
 *
 * @param chart - The chart being read
 * @param group - The datasets backing the layer, and what they declare
 * @param points - The points the layer emitted
 */
function reportPointGaps(
  chart: ChartJsChart,
  group: PointGroup,
  points: ScatterPoint[],
): void {
  const declaration = namedPoints(group.declaration);
  if (declaration === undefined)
    return;

  const context = declarationContext(chart.data.datasets[group.index], group.index);
  const carried = points as VolcanoPoint[];
  if (points.length > 0) {
    if (declaration.label !== undefined && !carried.some(point => point.label !== undefined))
      warnUnresolvedRef(context, declaration.label, 'label');
    if (declaration.group !== undefined && !carried.some(point => point.group !== undefined))
      warnUnresolvedRef(context, declaration.group, 'group');
  }
  if (declaration.significance === undefined) {
    warn(
      `maidr declaration for "${declaration.type}" on ${context.seriesRef} `
      + `declares no significance; the layer is emitted without a threshold and `
      + `reports no findings.`,
    );
  }
}

/**
 * Turn a dataset's points into scatter points, keeping a bubble's radius and
 * whatever identity a declaration names.
 *
 * A Chart.js bubble datum is `{x, y, r}`, and `r` is a whole encoded variable
 * -- population, market cap, sample size -- which is usually the reason the
 * chart is a bubble chart at all. It rides as `z`, which `ScatterTrace`
 * already understands: it drives the point-mode announcement and the z range,
 * so carrying it here is all that was missing (#813).
 *
 * A plain scatter has no `r` and gets no `z`, which is what keeps `hasZ`
 * false and leaves its announcements unchanged.
 *
 * On a volcano or a Manhattan the coordinates are the *least* of the payload:
 * a reader told "x is 2.3, y is 14.1" has been given the two numbers the axes
 * already describe and withheld which gene that is. Chart.js passes properties
 * it does not know through untouched, so the gene name rides on the datum the
 * same way a survival curve's censoring mark does, and the declaration says
 * which property it is. Neither field is fabricated when nothing resolves.
 * A plain scatter's point says which cluster it is in the same way, as its own
 * `cluster`.
 *
 * @param dataset - The dataset to read
 * @param declaration - The layer's declaration, when its points carry an identity
 * @param time - Which axes are time scales, and what Chart.js parsed the dataset to
 * @param time.x - Whether the x axis is a time scale
 * @param time.y - Whether the y axis is a time scale
 * @param time.parsed - What Chart.js parsed each entry of the dataset to
 * @returns The dataset's points, gaps and non-point entries dropped
 */
function datasetToScatterPoints(
  dataset: ChartJsDataset,
  declaration?: NamedPointDeclaration,
  time?: { x: boolean; y: boolean; parsed: readonly ChartJsParsedValue[] },
): ScatterPoint[] {
  const points: ScatterPoint[] = [];
  for (const [index, point] of dataset.data.entries()) {
    if (!isPointValue(point))
      continue;

    const x = time?.x ? instantOf(time.parsed[index]?.x, point.x) : point.x;
    const y = time?.y ? instantOf(time.parsed[index]?.y, point.y) : point.y;
    const position: ScatterPoint = typeof point.r === 'number'
      ? { x, y, z: point.r }
      : { x, y };
    if (declaration === undefined) {
      points.push({ ...position, ...clusterOf(point.cluster) });
      continue;
    }

    const label = pointText(point, declaration.label, 'label');
    const group = pointText(point, declaration.group, 'group');
    points.push({
      ...position,
      ...(label !== undefined ? { label } : {}),
      ...(group !== undefined ? { group } : {}),
    } satisfies VolcanoPoint);
  }
  return points;
}

// ---------------------------------------------------------------------------
// Pie / doughnut chart extraction
// ---------------------------------------------------------------------------

/**
 * Axis labels for a pie layer.
 *
 * A pie has no Chart.js scales, so {@link getAxisLabel} would fall through to
 * its `'X'`/`'Y'` default and announce "X is Apples, Y is 30" — naming neither
 * position. Name what the two mean on a pie instead: `x` is what the slice
 * labels are, `y` is what their magnitudes measure. An explicit plugin `axes`
 * override still wins.
 */
function getPieAxes(pluginOptions?: MaidrPluginOptions): MaidrLayer['axes'] {
  return {
    x: { label: pluginOptions?.axes?.x ?? 'Category' },
    y: { label: pluginOptions?.axes?.y ?? 'Value' },
  };
}

/**
 * Whether a part-circle doughnut is a gauge rather than a part-circle pie.
 *
 * Chart.js has no gauge controller: the recipe is a doughnut swept through
 * less than the full circle, with the measure as its first value and the rest
 * of the dial as its second — the remainder is drawn only to leave the arc
 * unfilled. Two values in one part-circle ring is that recipe, and it is the
 * most a config can say.
 *
 * The honest limit: a half-pie of exactly two slices is drawn identically and
 * would be read as a dial. That is what {@link MaidrPluginOptions.traceType}
 * is for in both directions — declaring `gauge` reads a dial the heuristic
 * misses, declaring `pie` keeps two slices two slices.
 *
 * @param chart - The chart to classify
 * @param declared - What the page declared the chart to be, if anything
 * @returns True when the chart draws one measure against a dial
 */
function isGaugeDial(chart: ChartJsChart, declared: TraceType | undefined): boolean {
  if (declared === TraceType.GAUGE)
    return true;
  if (declared !== undefined)
    return false;

  const circumference = chart.options.circumference;
  if (typeof circumference !== 'number' || circumference >= 360)
    return false;

  const datasets = chart.data.datasets;
  if (datasets.length !== 1 || datasets[0].data.length !== 2)
    return false;
  return datasets[0].data.every(value => toFiniteNumber(value) !== null);
}

/**
 * Axis labels for a gauge layer.
 *
 * `GaugeTrace` announces the measure's name against `axes.x` and its value
 * against `axes.y`, and a dial has no Chart.js scales to read either off, so
 * name what the two positions mean the way {@link getPieAxes} does.
 */
function getGaugeAxes(pluginOptions?: MaidrPluginOptions): MaidrLayer['axes'] {
  return {
    x: { label: pluginOptions?.axes?.x ?? 'Measure' },
    y: { label: pluginOptions?.axes?.y ?? 'Value' },
  };
}

/**
 * The page's gauge bands, copied out of Chart.js's option resolver.
 *
 * Chart.js hands a plugin its options through Proxies, and every object in an
 * array-valued option comes back as a Proxy of its own rather than as the
 * object the page wrote. MAIDR copies its data with `structuredClone` when it
 * starts, which cannot copy a Proxy, so a band passed on as it came stopped
 * the gauge from starting at all. Reading the two fields out gives plain
 * objects. They are the fields {@link GaugeBand} declares, and `satisfies`
 * holds the copy to them: a field added to `GaugeBand` fails to compile here
 * until it is copied too, rather than being dropped.
 *
 * @param bands - The bands from `options.plugins.maidr`
 * @returns The same bands as plain objects
 */
function copyGaugeBands(bands: readonly GaugeBand[]): GaugeBand[] {
  return bands.map(({ to, label }) => ({ to, label }) satisfies Required<GaugeBand>);
}

/**
 * Extracts a doughnut gauge as its single measure.
 *
 * The payload is one object rather than an array, because the chart draws one
 * measure: the second value is the unfilled remainder of the dial, not a
 * second reading, so it is spent on `max` instead of being announced as a
 * slice of its own.
 *
 * @param chart - The chart to read
 * @param pluginOptions - Optional per-chart plugin options
 * @returns A single gauge layer
 */
function extractGaugeLayer(
  chart: ChartJsChart,
  pluginOptions?: MaidrPluginOptions,
): MaidrLayer {
  const dataset = chart.data.datasets[0];
  const label = chart.data.labels?.[0] ?? dataset.label;
  const value = toFiniteNumber(dataset.data[0]) ?? 0;
  // The dial is however far round the ring goes: the measure plus everything
  // drawn empty after it. Summing rather than reading the second value keeps a
  // ring that splits its remainder across several arcs on one honest total.
  const max = dataset.data.reduce<number>(
    (total, entry) => total + (toFiniteNumber(entry) ?? 0),
    0,
  );

  const point: GaugePoint = {
    value,
    // A doughnut sweeps from nothing, so the dial starts at zero: an arc's
    // length is its share of the ring and there is no other origin to read.
    min: 0,
    max,
    ...(label !== undefined ? { label: String(label) } : {}),
    ...(pluginOptions?.target !== undefined ? { target: pluginOptions.target } : {}),
    ...(pluginOptions?.bands ? { bands: copyGaugeBands(pluginOptions.bands) } : {}),
  };

  return {
    id: '0',
    type: TraceType.GAUGE,
    name: datasetName(dataset),
    axes: getGaugeAxes(pluginOptions),
    data: point,
  };
}

/**
 * Extracts one pie layer per dataset.
 *
 * Chart.js draws a second dataset as a concentric ring rather than as more
 * slices of the same circle, so each dataset is its own pie with its own total
 * and its own percentages. One layer each keeps those totals honest and lets
 * Page Up / Page Down move between the rings. A doughnut differs from a pie
 * only by its cutout, so both arrive here.
 */
function extractPieLayers(
  chart: ChartJsChart,
  declarations: DatasetDeclarations,
  pluginOptions?: MaidrPluginOptions,
  datasetIndices?: LocalDatasetIndices,
): MaidrLayer[] {
  // A dial is the same ring drawn part way round, so it is settled here rather
  // than in the dispatcher — the chart type is `doughnut` either way.
  const declared = declaredType(declarations, pluginOptions);
  if (chart.data.datasets.length > 0 && isGaugeDial(chart, declared))
    return [extractGaugeLayer(chart, pluginOptions)];

  const labels = chart.data.labels ?? [];
  const axes = getPieAxes(pluginOptions);

  // Chart.js sweeps clockwise from `rotation` degrees past the top, which is
  // the grammar's own convention, so the value carries over as it is. The
  // default is the top, which is also the grammar's, so nothing is declared
  // for it.
  const rotation = chart.options.rotation;
  const startAngle = typeof rotation === 'number' && Number.isFinite(rotation) && rotation !== 0
    ? rotation
    : undefined;

  return chart.data.datasets.map((dataset, dsIdx) => {
    // Gap markers (`null` / `NaN`) are skipped rather than collapsed to 0: a
    // fabricated zero would be announced and sonified as a measured slice, and
    // would pin the bottom of the range every other slice is pitched against.
    const points: PiePoint[] = [];
    dataset.data.forEach((value, i) => {
      const num = toFiniteNumber(value);
      if (num === null)
        return;
      points.push({ x: labels[i] ?? i, y: num });
    });

    // Each layer is backed by exactly one dataset, so say which: the caller's
    // per-type default (all datasets, in order) would route every ring's
    // highlight to the first one.
    const id = String(dsIdx);
    datasetIndices?.set(id, [dsIdx]);

    return {
      id,
      type: TraceType.PIE,
      name: datasetName(dataset),
      axes,
      data: points,
      ...(startAngle !== undefined && { startAngle }),
    };
  });
}

// ---------------------------------------------------------------------------
// Error bar chart extraction (chartjs-chart-error-bars plugin)
// ---------------------------------------------------------------------------

/**
 * One end of an interval, as a single number.
 *
 * The plugin draws nested intervals -- a 95% inside a 99%, say -- from an
 * array bound, and `ErrorBarPoint.yMin` is one number. Measured, the parse
 * keeps the array *and* adds a scalar `yMinMin`/`yMaxMax`, which is the
 * outermost pair:
 *
 *     {y: 10, yMin: [8, 7], yMax: [13, 14], yMinMin: 7, yMaxMax: 14}
 *
 * The outermost is what is announced, because it is the interval the drawn
 * whiskers reach. The inner ones are dropped, and that is a real loss rather
 * than a rounding: a reader is told the widest interval and not that there
 * were others.
 *
 * @param bound - The parsed bound, scalar or nested
 * @param outermost - The parse's own `yMinMin`/`yMaxMax` for that bound
 * @returns The bound to announce, or undefined when the datum has none
 */
function errorBarBound(
  bound: number | number[] | null | undefined,
  outermost: number | undefined,
): number | undefined {
  // `null` is a datum written as a plain number, which draws no whiskers;
  // an object datum with no bounds omits the key. Both are "no interval",
  // and neither is the same as an interval of width zero.
  if (bound == null)
    return undefined;
  if (Array.isArray(bound))
    return outermost;
  return Number.isFinite(bound) ? bound : undefined;
}

/**
 * The positions one error-bar dataset drew, in the order they are drawn.
 *
 * Exported because the highlight half has to walk them the same way: the
 * plugin outlines by index through the table `computeTargetMaps` builds, and
 * a table built by a different walk names a different mark from the one the
 * payload announces (#1024). Sharing this is what keeps the two paired.
 *
 * @param chart - The Chart.js chart
 * @param datasetIndex - Which dataset to walk
 * @returns Its drawn positions, skipping any datum with no estimate
 */
export function drawnErrorBarIndices(
  chart: ChartJsChart,
  datasetIndex: number,
): number[] {
  const isHorizontal = chart.options.indexAxis === 'y';
  const parsed = chart.getDatasetMeta(datasetIndex)?._parsed ?? [];
  const drawn: number[] = [];
  for (const i of drawnCategoryPositions(chart, parsed.length)) {
    const estimate = isHorizontal ? parsed[i]?.x : parsed[i]?.y;
    if (typeof estimate === 'number' && Number.isFinite(estimate))
      drawn.push(i);
  }
  return drawn;
}

/**
 * Reads the cartesian error-bar controllers as the intervals they draw.
 *
 * `barWithErrorBars`, `lineWithErrorBars` and `scatterWithErrorBars` differ
 * only in the mark drawn at the estimate, which is not something a reader is
 * told -- all three announce an estimate and the interval around it, which is
 * `TraceType.ERROR_BAR` exactly.
 *
 * ## Why the parse and not `dataset.data`
 *
 * Both are available; the controller leaves `dataset.data` verbatim. Only the
 * parse resolves the horizontal case. Measured on `indexAxis: 'y'`, the datum
 * `{x: 10, xMin: 8, xMax: 13}` parses to `{y: 0, x: 10, xMin: 8, xMax: 13}` --
 * the bounds and the value on X, the category on Y. Reading the raw rows would
 * mean working out which axis is which a second time, and the parse has
 * already done it.
 *
 * ## One layer per dataset when there are several
 *
 * A dodged interval chart puts two estimates at every category, and #942 added
 * `ErrorBarPoint.z` precisely so they arrive distinguishable. So several
 * datasets emit the grouped shape, one series each, every point naming its
 * dataset; a single dataset emits the flat one and needs no name for its one
 * group.
 *
 * ## What is not handled, because the plugin gets there first
 *
 * A `null` entry is not a gap to skip: the controller throws laying the chart
 * out ("Cannot read properties of null") before MAIDR ever sees it. Measured,
 * the same shape the sankey rows have.
 *
 * @param chart - The Chart.js chart
 * @param pluginOptions - The MAIDR plugin options, for the axis labels
 * @param datasetIndices - Collects which datasets back the emitted layer
 * @returns One error-bar layer
 */
function extractErrorBarLayers(
  chart: ChartJsChart,
  pluginOptions?: MaidrPluginOptions,
  datasetIndices?: LocalDatasetIndices,
): MaidrLayer[] {
  // `indexAxis: 'y'` is Chart.js's own name for the horizontal reading, and
  // it is what decides which axis carries the measurement -- so it is read
  // from there rather than inferred from which bounds the parse happens to
  // hold.
  const isHorizontal = chart.options.indexAxis === 'y';
  const labels = chart.data.labels ?? [];
  const series: ErrorBarPoint[][] = [];
  // Which dataset each emitted series came from. A dataset that drew nothing
  // contributes no row, and recording the survivors is what keeps MAIDR row
  // `n` pointing at the dataset that actually drew it -- the default is
  // "every dataset, in order", which a skipped one puts out by one.
  const backing: number[] = [];
  const grouped = chart.data.datasets.length > 1;

  for (let d = 0; d < chart.data.datasets.length; d++) {
    const dataset = chart.data.datasets[d];
    const parsed = chart.getDatasetMeta(d)?._parsed ?? [];
    const points: ErrorBarPoint[] = [];

    // The categories in drawn order, so a reversed axis reads the way it is
    // drawn rather than the way it was written (#1024).
    for (const i of drawnErrorBarIndices(chart, d)) {
      const value = parsed[i];
      // `drawnErrorBarIndices` has already accepted the estimate; this is
      // the narrowing rather than a second test of it.
      const estimate = (isHorizontal ? value?.x : value?.y) as number;

      const min = isHorizontal
        ? errorBarBound(value.xMin, value.xMinMin)
        : errorBarBound(value.yMin, value.yMinMin);
      const max = isHorizontal
        ? errorBarBound(value.xMax, value.xMaxMax)
        : errorBarBound(value.yMax, value.yMaxMax);

      // A scatter names no categories, so its position is the number the
      // other axis parsed to; a bar or line names them, and the label is
      // what the reader is shown.
      const position = labels[i] ?? (isHorizontal ? value.y : value.x) ?? i;

      points.push({
        x: position,
        y: estimate,
        ...(min !== undefined ? { yMin: min } : {}),
        ...(max !== undefined ? { yMax: max } : {}),
        ...(grouped && dataset.label !== undefined ? { z: dataset.label } : {}),
      });
    }

    if (points.length > 0) {
      series.push(points);
      backing.push(d);
    }
  }
  datasetIndices?.set('0', backing);

  return [
    {
      id: '0',
      type: TraceType.ERROR_BAR,
      ...(chart.data.datasets.length === 1 && chart.data.datasets[0]?.label !== undefined
        ? { name: datasetName(chart.data.datasets[0]) }
        : {}),
      // Named categories are drawn from the top, as every sideways layer's
      // are. A scatter's positions are numbers on a value axis, where the
      // first one written can be drawn anywhere, so nothing is said.
      ...(labels.length > 0
        ? sidewaysCategories(isHorizontal)
        : isHorizontal ? { orientation: Orientation.HORIZONTAL } : {}),
      axes: {
        x: { label: getAxisLabel(chart, 'x', pluginOptions) },
        y: { label: getAxisLabel(chart, 'y', pluginOptions) },
      },
      data: grouped ? series : (series[0] ?? []),
    },
  ];
}

// ---------------------------------------------------------------------------
// Boxplot chart extraction (chartjs-chart-boxplot plugin)
// ---------------------------------------------------------------------------

/** One mark of a distribution chart, and the parse it was read from. */
export interface DistributionCell {
  /** The dataset that drew it. */
  datasetIndex: number;
  /** Its position within that dataset, which is its Chart.js element index. */
  index: number;
  /** The plugin's parse of it. */
  value: ChartJsParsedValue;
}

/** Every dataset of a chart, in order. */
function allDatasetIndices(chart: ChartJsChart): number[] {
  return chart.data.datasets.map((_, index) => index);
}

/**
 * The marks a distribution chart drew, dataset by dataset.
 *
 * Exported because the highlight half has to walk them the same way: a box
 * plot's MAIDR row is the box, and only a walk of the same parses in the same
 * order says which dataset and which element that box is (#1024).
 *
 * @param chart - The Chart.js chart
 * @param datasetIndices - The datasets backing the layer, in its row order
 * @param drawn - Which parses count as a mark
 * @returns One cell per mark
 */
function drawnDistributionCells(
  chart: ChartJsChart,
  datasetIndices: number[],
  drawn: (value: ChartJsParsedValue) => boolean,
): DistributionCell[] {
  const cells: DistributionCell[] = [];
  for (const datasetIndex of datasetIndices) {
    const parsed = chart.getDatasetMeta(datasetIndex)?._parsed ?? [];
    parsed.forEach((value, index) => {
      if (value && drawn(value))
        cells.push({ datasetIndex, index, value });
    });
  }
  return cells;
}

/** The boxes a box plot or violin drew, one per five-number summary. */
export function drawnBoxCells(
  chart: ChartJsChart,
  datasetIndices: number[],
): DistributionCell[] {
  return drawnDistributionCells(chart, datasetIndices, value => value.median !== undefined);
}

/** The violins whose parse carries a density curve, which is what the kde layer holds. */
export function drawnViolinCurveCells(
  chart: ChartJsChart,
  datasetIndices: number[],
): DistributionCell[] {
  return drawnDistributionCells(
    chart,
    datasetIndices,
    value => (value.coords?.length ?? 0) > 0,
  );
}

/**
 * The five-number summaries a distribution chart drew, one per box.
 *
 * Read from `getDatasetMeta(d)._parsed` rather than from `dataset.data`,
 * because the two forms the boxplot plugin accepts only agree there. Its
 * documented primary form is a raw array of samples per box, which carries no
 * summary at all -- the plugin computes one -- so reading the author's array
 * skipped every point and emitted an empty layer (#1049).
 *
 * `min` and `max` come from the **whiskers**, not from the parse's `min`/`max`:
 * those are the data extremes, and on a sample with an outlier they run past
 * the ends the chart actually draws. The plugin has already separated the
 * outliers, so they are taken as given rather than re-derived -- filtering them
 * against the data extremes, as this used to, can never match anything and
 * dropped every outlier silently.
 *
 * @param chart - The Chart.js chart
 * @returns One box per parsed value, across every dataset
 */
function extractBoxSummaries(chart: ChartJsChart): BoxPoint[] {
  const labels = chart.data.labels ?? [];
  const boxes: BoxPoint[] = [];

  for (const { datasetIndex, index: i, value } of drawnBoxCells(chart, allDatasetIndices(chart))) {
    const dataset = chart.data.datasets[datasetIndex];
    const outliers = value.outliers ?? [];
    const min = value.whiskerMin ?? value.min ?? 0;
    const max = value.whiskerMax ?? value.max ?? 0;

    boxes.push({
      z: String(labels[i] ?? dataset.label ?? `Box ${i + 1}`),
      lowerOutliers: outliers.filter(v => v < min),
      min,
      q1: value.q1 ?? 0,
      // `drawnBoxCells` has already accepted the summary; this is the
      // narrowing rather than a second test of it.
      q2: value.median as number,
      q3: value.q3 ?? 0,
      max,
      upperOutliers: outliers.filter(v => v > max),
      ...(value.mean !== undefined ? { mean: value.mean } : {}),
    });
  }

  return boxes;
}

function extractBoxplotLayers(
  chart: ChartJsChart,
  pluginOptions?: MaidrPluginOptions,
): MaidrLayer[] {
  return [
    {
      id: '0',
      type: TraceType.BOX,
      ...distributionOrientation(chart),
      axes: {
        x: { label: getAxisLabel(chart, 'x', pluginOptions) },
        y: { label: getAxisLabel(chart, 'y', pluginOptions) },
      },
      data: extractBoxSummaries(chart),
    },
  ];
}

/**
 * Which way round a box or violin is drawn.
 *
 * `indexAxis: 'y'` is Chart.js's own name for the horizontal reading, the same
 * flag the bar family reads, and the boxplot plugin honours it for both of the
 * controllers it registers. Unlike a bar, neither payload moves: a `BoxPoint`
 * has no `x` or `y` to exchange and a `ViolinKdePoint` names its violin the
 * same way in both. What the key changes is which axis label names the group
 * and which names the measurement -- `BoxTrace` and `ViolinTrace` read that
 * off `orientation` themselves -- and, for a box, which way the arrow keys
 * walk: along one distribution's sections, or across the distributions.
 *
 * @param chart - The Chart.js chart
 * @returns The orientation key when the chart is drawn sideways, or nothing
 */
function distributionOrientation(chart: ChartJsChart): { orientation?: Orientation } {
  return chart.options.indexAxis === 'y'
    ? { orientation: Orientation.HORIZONTAL }
    : {};
}

/**
 * Reads a violin chart as the two layers a violin is: the quartiles it draws a
 * box for, and the density curve around them.
 *
 * The same pair the plotly adapter emits, and for the same reason -- one
 * announces the summary and the other the shape, and neither answers the
 * other's question. The plugin computes both: the summary is the boxplot's,
 * and `coords` is 101 samples of `{ v, estimate }` along the measured axis,
 * which is the `ViolinKdePoint` shape exactly.
 *
 * A violin whose parse carries no curve emits the box alone rather than an
 * empty second layer, which is what an empty `coords` would announce.
 *
 * @param chart - The Chart.js chart
 * @param pluginOptions - The MAIDR plugin options, for the axis labels
 * @returns The box layer, and the curve layer when there is a curve
 */
function extractViolinLayers(
  chart: ChartJsChart,
  pluginOptions?: MaidrPluginOptions,
): MaidrLayer[] {
  const axes = {
    x: { label: getAxisLabel(chart, 'x', pluginOptions) },
    y: { label: getAxisLabel(chart, 'y', pluginOptions) },
  };
  const orientation = distributionOrientation(chart);
  const boxes = extractBoxSummaries(chart);
  const layers: MaidrLayer[] = [
    { id: '0', type: TraceType.VIOLIN_BOX, ...orientation, axes, data: boxes },
  ];

  const labels = chart.data.labels ?? [];
  const curves: ViolinKdePoint[][] = [];
  for (const { datasetIndex, index: i, value } of drawnViolinCurveCells(chart, allDatasetIndices(chart))) {
    const dataset = chart.data.datasets[datasetIndex];
    const label = String(labels[i] ?? dataset.label ?? `Violin ${i + 1}`);
    // `drawnViolinCurveCells` has already accepted the curve.
    curves.push((value.coords ?? []).map(coord => ({
      x: label,
      y: coord.v,
      density: coord.estimate,
    })));
  }

  if (curves.length > 0) {
    // Both layers or neither: they are one chart, and a reader who pages from
    // the summary to the curve would otherwise be told the violin turned.
    layers.push({ id: '1', type: TraceType.VIOLIN_KDE, ...orientation, axes, data: curves });
  }

  return layers;
}

// ---------------------------------------------------------------------------
// Candlestick / OHLC chart extraction (chartjs-chart-financial plugin)
// ---------------------------------------------------------------------------

/**
 * Whether a candle's `x` is an instant the financial plugin's time scale draws
 * at: epoch milliseconds, or a `Date`. The plugin does not parse `x`, and the
 * scale places a `Date` at the instant it holds; a string it does not draw.
 *
 * @param value - The candle's x
 * @returns `true` for epoch milliseconds or a valid `Date`
 */
function isCandleInstant(value: unknown): value is number | Date {
  if (value instanceof Date) {
    return Number.isFinite(value.valueOf());
  }
  return typeof value === 'number' && Number.isFinite(value) && value > 1e11;
}

function extractCandlestickLayers(
  chart: ChartJsChart,
  pluginOptions?: MaidrPluginOptions,
): MaidrLayer[] {
  const candlestickData: CandlestickPoint[] = [];
  const timeZone = timeScaleZone(chart, 'x');
  const candles = chart.data.datasets.flatMap(dataset => dataset.data.filter(isCandlestickValue));
  // Where every candle sits at an instant, each carries it as ISO text and the
  // axis reads it as a date, in the zone the scale draws in. Written here as
  // the day alone, an hourly chart read every candle of a day as
  // "2024-01-15"; the date format lets `readTimesOfDay` add the time of day
  // where candles are less than a day apart, as it does for the other
  // adapters.
  const instants = candles.length > 0 && candles.every(candle => isCandleInstant(candle.x));

  for (const point of candles) {
    candlestickData.push({
      value: instants ? new Date(point.x.valueOf()).toISOString() : formatCandlestickValue(point.x, timeZone),
      open: point.o,
      high: point.h,
      low: point.l,
      close: point.c,
      // No `volume`: the financial plugin draws none. A 0 here was
      // tabulated as a Volume column of zeros, read as measured volume;
      // left out, the description has no Volume column at all.
      trend: point.c > point.o ? 'Bull' : point.c < point.o ? 'Bear' : 'Neutral',
      volatility: point.h - point.l,
    });
  }

  return [
    {
      id: '0',
      type: TraceType.CANDLESTICK,
      axes: {
        x: {
          label: getAxisLabel(chart, 'x', pluginOptions),
          ...(instants ? { format: timeScaleFormat(chart, 'x') } : {}),
        },
        y: { label: getAxisLabel(chart, 'y', pluginOptions) },
      },
      data: candlestickData,
    },
  ];
}

// ---------------------------------------------------------------------------
// Heatmap / Matrix chart extraction (chartjs-chart-matrix plugin)
// ---------------------------------------------------------------------------

/** The Chart.js scales that place a position by its numeric value. */
const NUMERIC_SCALES: ReadonlySet<string> = new Set(['linear', 'logarithmic', 'time', 'timeseries']);

/**
 * The order an axis actually draws its categories in.
 *
 * `HeatmapData` lists both axes the way they are drawn — top-first for rows,
 * left-first for columns — so neither can be taken from the order the points
 * happened to be listed in. The matrix controller defaults its y scale to
 * `reverse`, so the rows usually need turning over (#974); a declared domain
 * reorders either axis outright, and `reverse` flips it (#1010).
 *
 * `reverse` means the same thing on both axes here, so one transformation
 * serves both — unlike Highcharts, where the two need opposite polarity
 * because its index numbering starts at a different end on each (#1008).
 *
 * Read off `chart.options` rather than the laid-out `chart.scales`, which
 * looks like the more authoritative source and is not: a matrix chart that
 * lets Chart.js infer its category domain gets a scale whose runtime
 * `getLabels()` is contaminated with the other axis' values — measured as
 * `['c1', 'first', 'c2', 'second', 'third']`. The options copy stays clean,
 * being either what the author declared or absent, and the fallback to the
 * listed order is right precisely when it is absent, since an inferred domain
 * is* the order the points were listed in.
 *
 * A **numeric** scale is another matter, and it is the matrix controller's
 * own default: `x` linear, `y` linear with `reverse: true`. A number is drawn
 * where its value puts it, not where it was listed, and a vertical number
 * scale runs upward -- so `reverse` there puts the smallest value at the
 * top, the opposite of what it does to a category scale. Measured on
 * Chart.js 4.6.2 with `chartjs-chart-matrix` 2.1.1, a grid of rows `1, 2, 3`
 * on the default scales drew row 1 at the top; read as a category axis, the
 * reader started there and ArrowUp moved down the page. So a numeric scale
 * whose positions are all numbers is ordered by value.
 *
 * @param scale   - The resolved scale for this axis, if the chart has one
 * @param axis    - Which axis it is: a number scale runs up on `y`
 * @param listed  - The categories in the order the points named them
 * @param present - Which of them the data actually filled
 * @returns The categories in drawn order
 */
function drawnCategoryOrder(
  scale: { type?: string; labels?: unknown[]; reverse?: boolean } | undefined,
  axis: 'x' | 'y',
  listed: string[],
  present: Set<string>,
): string[] {
  const byValue = NUMERIC_SCALES.has(scale?.type ?? '') ? numericOrder(listed) : null;
  if (byValue) {
    // Ascending runs left to right on x and bottom to top on y; `reverse`
    // turns either round. The payload runs left-first and top-first.
    const ascendingFirst = (axis === 'x') !== (scale?.reverse === true);
    return ascendingFirst ? byValue : byValue.reverse();
  }

  const declared = (scale?.labels ?? listed).map(String);
  const drawn = scale?.reverse === true ? [...declared].reverse() : declared;

  // Only categories the data filled, so a scale naming more than the chart
  // draws cannot introduce an empty band. If that leaves a different count
  // the scale and the data disagree about what exists, and the listed order
  // is the safer answer.
  const filled = drawn.filter(label => present.has(label));
  return filled.length === listed.length ? filled : listed;
}

/**
 * Labels sorted by the numbers they spell, smallest first.
 *
 * @param labels - The positions, as the points named them
 * @returns The sorted labels, or null when one of them is not a number
 */
function numericOrder(labels: string[]): string[] | null {
  const values = labels.map(label => (label.trim() === '' ? Number.NaN : Number(label)));
  if (!values.every(Number.isFinite))
    return null;
  return labels
    .map((label, index) => ({ label, value: values[index] }))
    .sort((a, b) => a.value - b.value)
    .map(entry => entry.label);
}

/**
 * Whether a dataset value is one of the treemap plugin's drawn rectangles.
 *
 * `v` alone is the test that matters: it is the only field every form
 * produces. A flat tree of numbers yields `{v, s, _data}` and nothing else,
 * so requiring `g` or `l` would silently drop the simplest chart the plugin
 * draws.
 *
 * @param value - A dataset value
 * @returns True when it is a treemap rectangle
 */
function isTreemapValue(value: ChartJsDataValue): value is ChartJsTreemapValue {
  return typeof value === 'object'
    && value !== null
    && typeof (value as ChartJsTreemapValue).v === 'number';
}

/**
 * The source row one drawn node was built from, when it has one.
 *
 * A grouped node's `_data.children` are the rows that fell under it, and every
 * one of them carries the whole grouping — so the first is enough to read any
 * ancestor's name off. The node's own `_data` is not: measured, a node at
 * `A.x.p` carries `c: 'p'` and neither `a` nor `b`.
 *
 * @param value - A drawn rectangle
 * @returns The first source row under it, or null
 */
function treemapSourceRow(value: ChartJsTreemapValue): Record<string, unknown> | null {
  const data = value._data;
  if (typeof data !== 'object' || data === null)
    return null;
  const children = (data as { children?: unknown }).children;
  if (!Array.isArray(children) || children.length === 0)
    return null;
  const first = children[0];
  return typeof first === 'object' && first !== null
    ? first as Record<string, unknown>
    : null;
}

/**
 * A node's ancestors, root first and excluding itself.
 *
 * Built from `dataset.groups` and the node's depth rather than from the
 * plugin's own dot-joined `_data.path`, which reads `"Europe.France"` and
 * cannot be split back when a group's name contains a dot. The fields are
 * declared, the depth is declared, and the row carries both — so nothing is
 * parsed out of a string.
 *
 * @param value - A drawn rectangle
 * @param groups - The dataset's grouping fields, outermost first
 * @returns The ancestor names, or an empty array for a top-level node
 */
function treemapPath(
  value: ChartJsTreemapValue,
  groups: readonly string[],
): (string | number)[] {
  const depth = typeof value.l === 'number' ? value.l : 0;
  if (depth <= 0 || groups.length === 0)
    return [];

  const row = treemapSourceRow(value);
  if (!row)
    return [];

  const path: (string | number)[] = [];
  for (const field of groups.slice(0, depth)) {
    const name = row[field];
    // A row missing one of its own grouping fields would silently shorten the
    // path and re-parent the node under its grandparent. Give up on the whole
    // ancestry instead, which leaves the node top-level and visibly wrong
    // rather than plausibly misplaced.
    if (typeof name !== 'string' && typeof name !== 'number')
      return [];
    path.push(name);
  }
  return path;
}

/**
 * Read a `chartjs-chart-treemap` dataset as the hierarchy it draws.
 *
 * Every field the trace needs is stated by the plugin rather than inferred
 * from the rectangles: `g` names the node, `v` is its magnitude, `l` is its
 * depth, and `dataset.groups` with the node's own source row give the
 * ancestry. The pixel geometry (`x`, `y`, `w`, `h`) is never read — a
 * treemap's areas are a rendering of the values, and reading them back would
 * recover the values less exactly than the values themselves.
 *
 * **An interior node's `y` is omitted only when it really is the sum.**
 * `TreemapPoint` documents that as the ordinary case and says a declared value
 * that disagrees must be kept, because a parent may carry mass no child
 * accounts for. The sum is therefore computed from the drawn children rather
 * than assumed, so a plugin version that ever stops aggregating is announced
 * truthfully instead of silently.
 *
 * **A flat tree has no names.** `tree: [6, 3, 1]` draws three rectangles the
 * plugin labels with nothing but their own values, and `data.labels` is
 * ignored by the controller — measured. The position among its siblings is the
 * only identity such a node has, so that is what it is called: 1, 2, 3, which
 * is what a reader would say about a rectangle that has no name.
 *
 * @param chart - The Chart.js chart instance
 * @param pluginOptions - Optional per-chart plugin options
 * @returns A single treemap layer, or none when the dataset drew nothing
 */
function extractTreemapLayers(
  chart: ChartJsChart,
  pluginOptions?: MaidrPluginOptions,
): MaidrLayer[] {
  const dataset = chart.data.datasets[0];
  if (!dataset)
    return [];

  const drawn = dataset.data.filter(isTreemapValue);
  if (drawn.length === 0)
    return [];

  const groups = Array.isArray(dataset.groups) ? dataset.groups : [];

  // Keyed by depth then by the joined ancestry, so a parent can ask what its
  // own children add up to without a second pass per node.
  const childSums = new Map<string, number>();
  for (const value of drawn) {
    const depth = typeof value.l === 'number' ? value.l : 0;
    if (depth === 0)
      continue;
    const key = JSON.stringify(treemapPath(value, groups));
    childSums.set(key, (childSums.get(key) ?? 0) + value.v);
  }

  const points: TreemapPoint[] = drawn.map((value, index) => {
    const path = treemapPath(value, groups);
    const name = typeof value.g === 'string' && value.g !== ''
      ? value.g
      : index + 1;

    const point: TreemapPoint = { x: name };
    if (path.length > 0)
      point.path = path;

    const ownKey = JSON.stringify([...path, name]);
    const sum = childSums.get(ownKey);
    // `undefined` means nothing was drawn beneath it, so its value is its own
    // and belongs on the point. A sum that matches is the omittable case.
    if (sum === undefined || sum !== value.v)
      point.y = value.v;

    return point;
  });

  return [
    {
      id: '0',
      type: TraceType.TREEMAP,
      name: datasetName(dataset),
      // A treemap has no scales, so `getAxisLabel`'s fallback would announce
      // the two dimensions of a hierarchy as "X" and "Y". The dataset says
      // what they actually are -- the fields it groups by name the nodes, and
      // `key` names what they are sized by -- which is the same reading the
      // Google Charts treemap gives, off its name and size columns. A plugin
      // override still wins over both.
      axes: {
        x: { label: pluginOptions?.axes?.x ?? (groups.length > 0 ? groups.join(' / ') : undefined) },
        y: { label: pluginOptions?.axes?.y ?? dataset.key },
      },
      data: points,
    },
  ];
}

/**
 * Whether a dataset value is one of the sankey plugin's flows.
 *
 * All three fields, because all three are load-bearing: a flow with no ends
 * names nothing, and one with no magnitude is not a case that reaches here —
 * the plugin throws laying it out — so a row missing any of them is not a
 * sankey row at all.
 *
 * @param value - A dataset value
 * @returns True when it is a flow
 */
function isSankeyFlow(value: ChartJsDataValue): value is ChartJsSankeyValue {
  if (typeof value !== 'object' || value === null)
    return false;
  const flow = value as ChartJsSankeyValue;
  return (typeof flow.from === 'string' || typeof flow.from === 'number')
    && (typeof flow.to === 'string' || typeof flow.to === 'number')
    && typeof flow.flow === 'number'
    && Number.isFinite(flow.flow);
}

/**
 * Read a `chartjs-chart-sankey` dataset as the weighted graph it draws.
 *
 * Almost a rename: the plugin leaves `dataset.data` exactly as the caller
 * wrote it — measured, the `{from, to, flow}` rows come back verbatim after
 * `chart.update()` — and `FlowPoint` is `{source, target, value}`. The
 * controller's own derived node map is deliberately not read: `FlowPoint`
 * documents that the nodes come from the edges, and MAIDR derives its own
 * from the same rows, so reading the plugin's would be a second source of
 * truth for something the data already says. Node order is first appearance,
 * which the emitted edge order gives for free.
 *
 * **Cycles need no handling.** Measured, `a → b` and `b → a` in one dataset
 * draw two flows over two nodes without complaint, so a cycle is just two
 * edges and nothing here has to break one.
 *
 * `dataset.labels` maps a node key to a display name. It is applied, because
 * the key is an identifier and the label is what the chart puts on screen —
 * announcing `'a'` where the chart says `'Apple'` describes a different chart.
 *
 * @param chart - The Chart.js chart instance
 * @returns A single sankey layer, or none when the dataset drew nothing
 */
function extractSankeyLayers(chart: ChartJsChart): MaidrLayer[] {
  const dataset = chart.data.datasets[0];
  if (!dataset)
    return [];

  const flows = dataset.data.filter(isSankeyFlow);
  if (flows.length === 0)
    return [];

  const labels = dataset.labels;
  const named = (key: string | number): string | number => {
    const label = labels?.[String(key)];
    return typeof label === 'string' && label !== '' ? label : key;
  };

  const data: FlowPoint[] = flows.map(flow => ({
    source: named(flow.from),
    target: named(flow.to),
    value: flow.flow,
  }));

  // No `axes`: a sankey has no scales, and naming two it does not have is
  // what the treemap branch above avoids for the same reason. `FlowTrace`
  // labels its own throughput.
  return [
    {
      id: '0',
      type: TraceType.SANKEY,
      name: datasetName(dataset),
      data,
    },
  ];
}

/**
 * Read a `chartjs-chart-venn` dataset as the regions it draws.
 *
 * The plugin's `extractSets` hands the controller one point per region,
 * `{ sets, value }`, with the region's name in `data.labels`. The regions are
 * painted on a canvas, so there is nothing to outline.
 *
 * @param chart - The chart
 * @returns One `venn` layer, or none when no point declares its sets
 */
function extractVennLayers(chart: ChartJsChart): MaidrLayer[] {
  const dataset = chart.data.datasets[0];
  if (!dataset)
    return [];

  const labels = chart.data.labels ?? [];
  const data: VennPoint[] = [];
  (dataset.data as unknown[]).forEach((point, index) => {
    if (point === null || typeof point !== 'object')
      return;
    const { sets, value } = point as { sets?: unknown; value?: unknown };
    if (!Array.isArray(sets) || sets.length === 0)
      return;
    const size = typeof value === 'number' && Number.isFinite(value) ? value : null;
    const label = labels[index];
    const names = sets.map(String);
    data.push({
      sets: names,
      ...(size === null ? {} : { size }),
      // The plugin labels a region with its sets joined by `∩`, which says
      // nothing the sets do not; only a name of the author's own is kept,
      // even one that mentions the sets.
      ...(typeof label === 'string' && names.length > 1 && !isJoinedSets(label, names)
        ? { label }
        : {}),
    });
  });

  if (data.length === 0)
    return [];
  return [{ id: '0', type: TraceType.VENN, name: datasetName(dataset), data }];
}

/**
 * Read a `chartjs-chart-wordcloud` dataset as the terms it draws.
 *
 * The plugin puts the words in `data.labels` and their weights in
 * `dataset.data` -- the ordinary Chart.js split, kept untouched through
 * `chart.update()`, so this is the same reading a bar chart gets. Measured on
 * `chartjs-chart-wordcloud@4` under jsdom (the controller measures text and so
 * needs a real DOM, unlike the treemap and sankey ones): three terms in,
 * `labels` back verbatim, `data` back verbatim, and `meta.data[i].text` equal
 * to `labels[i]`.
 *
 * The drawn geometry is never read. A word cloud encodes its weight as glyph
 * size, and recovering it from `scale` would be inverting a rendering when the
 * number is sitting in the dataset -- the same reason the treemap's rectangles
 * go unread.
 *
 * A word with no weight is dropped rather than announced as zero: `y` is what
 * a reader compares terms by, and inventing one makes a term look like the
 * least common rather than like a term the chart has no count for.
 *
 * @param chart - The Chart.js chart instance
 * @returns A single word-cloud layer, or none when the dataset drew nothing
 */
function extractWordCloudLayers(chart: ChartJsChart): MaidrLayer[] {
  const dataset = chart.data.datasets[0];
  if (!dataset)
    return [];

  const labels = chart.data.labels ?? [];
  const data: WordCloudPoint[] = [];
  dataset.data.forEach((weight, index) => {
    const word = labels[index];
    const value = toFiniteNumber(weight);
    if (typeof word !== 'string' || word === '' || value === null)
      return;
    data.push({ x: word, y: value });
  });

  if (data.length === 0)
    return [];

  // No `axes`: a word cloud has no scales, and `WordCloudTrace` names its own
  // term and weight. Same reasoning as the treemap and sankey branches.
  return [
    {
      id: '0',
      type: TraceType.WORD_CLOUD,
      name: datasetName(dataset),
      data,
    },
  ];
}

// ---------------------------------------------------------------------------
// Graph extraction (tree, dendrogram, forceDirectedGraph)
// ---------------------------------------------------------------------------

/** What a graph's two dimensions are called when the chart names neither. */
const GRAPH_NODE_AXIS = 'Node';
const GRAPH_LINK_AXIS = 'Links';

/**
 * Reads a `chartjs-chart-graph` chart as the hierarchy or the graph it draws.
 *
 * All three controllers take the **same** flat node list — measured on
 * `chartjs-chart-graph@4`, driven headlessly through Chart.js's own
 * `BasicPlatform` — and differ in the layout they lay it out with. What
 * separates the readings is not the layout but what the node list is allowed
 * to be:
 *
 *   - **`tree` and `dendrogram` are one reading.** Each node names its parent
 *     by index, so the data is a hierarchy by construction, and the two
 *     controllers are one class with a `mode` option. The grammar already
 *     says a hierarchy drawn as boxes joined by links is a
 *     {@link TraceType.TREE} whatever the layout puts where — the same rule
 *     that makes an icicle and a sunburst one reading — and a dendrogram *is*
 *     a tree, drawn with its leaves levelled. Naming it apart would name a
 *     layout, not a chart.
 *
 *   - **`forceDirectedGraph` is a graph.** Its author may declare `edges`
 *     instead of parents, and measured, the plugin accepts an edge list that
 *     closes a cycle — five links over five nodes, drawn without complaint.
 *     A cycle is not a hierarchy, so reading it as a tree would announce
 *     ancestry that is not there. {@link TraceType.NETWORK} is the grammar's
 *     own word for it: "nodes joined by undirected links, laid out by a force
 *     solver or similar".
 *
 *   - **unless every link carries an arrowhead.** The plugin's `edgeLine`
 *     element draws one at the link's `target` end when its `directed` option
 *     is set, and only there -- measured on `chartjs-chart-graph@4.3.5`, the
 *     option resolves per edge onto `meta.edges[i].options`, from the
 *     dataset's `directed`, `options.elements.edgeLine.directed`, an array or
 *     a scriptable function alike; an `edgeLine: { directed }` on the dataset
 *     is not read by the plugin and resolves to `false`. A graph whose every
 *     link is drawn with a visible arrowhead is a
 *     {@link TraceType.DIRECTED_GRAPH}; one where any link has none keeps
 *     the network reading, since half a graph's links directed is not a
 *     directed graph.
 *
 * **The links come from the metadata** rather than from `dataset.edges`,
 * because that is the one place both spellings arrive resolved: measured, a
 * `forceDirectedGraph` with no declared edges has them derived from `parent`
 * and filled in there just the same. The ends are elements, paired back to
 * node positions by identity.
 *
 * **The hierarchy comes from `parent`** rather than from those same links,
 * because a link is a pair and a path needs a direction: nothing in an edge
 * says which end is the parent. `parent` says it outright, and the two tree
 * controllers require it.
 *
 * @param chart - The Chart.js chart
 * @param chartType - Which of the three controllers drew it
 * @param pluginOptions - The MAIDR plugin options, for the axis labels
 * @param datasetIndices - Collects which dataset backs each emitted layer
 * @returns One layer per dataset that drew a node
 */
function extractGraphLayers(
  chart: ChartJsChart,
  chartType: string,
  pluginOptions?: MaidrPluginOptions,
  datasetIndices?: LocalDatasetIndices,
): MaidrLayer[] {
  const labels = chart.data.labels ?? [];
  const layers: MaidrLayer[] = [];

  chart.data.datasets.forEach((dataset, index) => {
    const rows = dataset.data;
    if (rows.length === 0)
      return;
    const names = rows.map((row, i) => graphNodeName(labels[i], i));
    const directed = chartType === 'forceDirectedGraph'
      ? directedGraphNodes(chart, index, names)
      : undefined;
    const data = directed
      ?? (chartType === 'forceDirectedGraph'
        ? graphLinks(chart, index, names)
        : treeNodes(rows, names));
    if (data.length === 0)
      return;

    // Recorded rather than left to the per-type default, which is "every
    // dataset, in order": two graphs would otherwise both address the first.
    datasetIndices?.set(String(index), [index]);
    layers.push({
      id: String(index),
      type: directed
        ? TraceType.DIRECTED_GRAPH
        : chartType === 'forceDirectedGraph' ? TraceType.NETWORK : TraceType.TREE,
      name: datasetName(dataset),
      axes: directed
        ? { x: { label: pluginOptions?.axes?.x ? pluginOptions.axes.x : GRAPH_NODE_AXIS } }
        : chartType === 'forceDirectedGraph'
          ? {
              x: { label: pluginOptions?.axes?.x ? pluginOptions.axes.x : GRAPH_NODE_AXIS },
              y: { label: pluginOptions?.axes?.y ? pluginOptions.axes.y : GRAPH_LINK_AXIS },
            }
          : { x: { label: pluginOptions?.axes?.x ? pluginOptions.axes.x : GRAPH_NODE_AXIS } },
      data,
    });
  });

  return layers;
}

/**
 * What one node is called.
 *
 * `chart.data.labels` and nothing else. A graph node carries no name of its
 * own that the plugin reads — measured, `IGraphDataPoint` declares `parent`
 * alone — so a name written anywhere on the row is the author's private
 * convention rather than something the chart is drawn from, and every one of
 * the plugin's own examples puts the names in `labels`.
 *
 * The position is the last resort, matching what the bar family does with a
 * category the chart never labelled: a node with no name is still a node, and
 * a tree's path is built out of these.
 *
 * @param label - The chart's label for this node, if it has one
 * @param index - Its position in the dataset
 * @returns The name to announce
 */
function graphNodeName(label: string | number | undefined, index: number): string | number {
  if (typeof label === 'number' || (typeof label === 'string' && label !== ''))
    return label;
  return index;
}

/**
 * The hierarchy a tree or dendrogram dataset declares, as nodes carrying
 * their ancestors.
 *
 * The grammar takes a **path** rather than a parent pointer, so each node's
 * chain is walked up to the root and reversed. No magnitude is emitted:
 * `chartjs-chart-graph` sizes nothing by value, and
 * {@link TreemapPoint.y} is optional precisely for the hierarchy that has no
 * size — a reporting line, a taxonomy.
 *
 * **A cycle stops the walk.** `parent` is an index and nothing stops it
 * naming a descendant, or a node naming itself; stopping at the first node
 * already seen keeps the walk finite and leaves the partial path, which still
 * places the node under the ancestors that are real. The same answer the
 * Google Charts org-chart reading gives a malformed table.
 *
 * Measured, such a chart is already broken before this runs: the plugin's own
 * `getTreeRoot` throws on a node list with no root. But it throws from the
 * layout, which runs on an animation frame rather than inside `update()`, so
 * extraction can still be asked about the chart afterwards -- and without the
 * guard this would not return at all, which is a worse failure than a partial
 * path.
 *
 * @param rows - The dataset's node list
 * @param names - What each node is called, in the same order
 * @returns One node per row, in the order they were declared
 */
function treeNodes(rows: ChartJsDataValue[], names: (string | number)[]): TreemapPoint[] {
  return rows.map((_, index) => {
    const path: (string | number)[] = [];
    const seen = new Set<number>([index]);
    let at = parentOf(rows[index]);

    while (at !== undefined && !seen.has(at) && names[at] !== undefined) {
      path.unshift(names[at]);
      seen.add(at);
      at = parentOf(rows[at]);
    }

    return { x: names[index], ...(path.length > 0 ? { path } : {}) };
  });
}

/**
 * Which node a row names as its parent, when it names one.
 *
 * Only that the field is a **number**, and that much is load-bearing: the walk
 * looks a parent up as `names[at]`, and JavaScript would coerce a string index
 * happily, so `parent: '0'` would place a node under the root. Measured, the
 * plugin does no such thing -- it throws outright, so a string is not a parent
 * and a chart carrying one is not a chart.
 *
 * Nothing else is asked here. Whether a number *places* anything is settled
 * once, by that same lookup, which already covers every way an index can fail
 * to name a node: past the end, negative, fractional. Repeating those as shape
 * tests would be two spellings of one rule, and the pair would only drift.
 *
 * @param row - The dataset row
 * @returns Its parent's position, or `undefined` for a root
 */
function parentOf(row: ChartJsDataValue): number | undefined {
  const parent = (row as ChartJsGraphValue | null)?.parent;
  return typeof parent === 'number' ? parent : undefined;
}

/**
 * The links a force-directed graph drew, both ends by name.
 *
 * Read off the metadata because that is where both spellings meet: an author
 * who declared `edges` and one who left the plugin to derive them from
 * `parent` produce the same list there, with each end resolved to the element
 * drawing that node. Pairing those elements back to positions by identity is
 * what turns them into names.
 *
 * A link whose end this cannot place is dropped rather than half-announced.
 *
 * @param chart - The Chart.js chart
 * @param datasetIndex - Which dataset to read
 * @param names - What each node is called, in dataset order
 * @returns One entry per drawn link
 */
function graphLinks(
  chart: ChartJsChart,
  datasetIndex: number,
  names: (string | number)[],
): NetworkPoint[] {
  const meta = chart.getDatasetMeta(datasetIndex);
  const position = new Map(meta?.data?.map((element, index) => [element, index]) ?? []);
  const links: NetworkPoint[] = [];

  for (const edge of meta?.edges ?? []) {
    const source = position.get(edge.source);
    const target = position.get(edge.target);
    if (source === undefined || target === undefined)
      continue;
    links.push({ source: names[source], target: names[target] });
  }

  return links;
}

/**
 * A force-directed graph's nodes, when every link it drew carries an
 * arrowhead -- see {@link extractGraphLayers}.
 *
 * Every node is declared, in dataset order, isolated ones included: a
 * directed graph declares its nodes rather than deriving them from links. A
 * node is keyed by its position, since two nodes may share a label, and
 * announced by its name. Its `inputs` are the sources of the links whose
 * arrowhead points at it, in link order.
 *
 * @param chart - The Chart.js chart
 * @param datasetIndex - The dataset to read
 * @param names - Each node's name, by position
 * @returns The nodes, or `undefined` when the graph is not directed
 */
function directedGraphNodes(
  chart: ChartJsChart,
  datasetIndex: number,
  names: (string | number)[],
): DirectedGraphPoint[] | undefined {
  const meta = chart.getDatasetMeta(datasetIndex);
  const edges = meta?.edges ?? [];
  if (edges.length === 0)
    return undefined;

  const position = new Map(meta.data.map((element, index) => [element, index]));
  const inputs = names.map((): number[] => []);
  for (const edge of edges) {
    const size = edge.options?.arrowHeadSize;
    // A zero-sized head is drawn as nothing, so it says nothing either.
    if (edge.options?.directed !== true || (typeof size === 'number' && size <= 0))
      return undefined;
    const source = position.get(edge.source);
    const target = position.get(edge.target);
    if (source === undefined || target === undefined)
      return undefined;
    inputs[target].push(source);
  }

  return names.map((name, index) => ({
    id: index,
    label: name,
    ...(inputs[index].length > 0 ? { inputs: inputs[index] } : {}),
  }));
}

// ---------------------------------------------------------------------------
// Geo extraction (choropleth, bubbleMap)
// ---------------------------------------------------------------------------

/**
 * The value scale a `chartjs-chart-geo` controller shades or sizes by.
 *
 * Neither controller has an `x` or a `y` scale: measured, a running geo chart
 * carries `projection` plus one legend scale, and it is that scale's title
 * that names what the map is *of*. `getAxisLabel` would answer "Y" for it.
 */
const GEO_VALUE_SCALE: Readonly<Record<string, string>> = {
  choropleth: 'color',
  bubbleMap: 'size',
};

/**
 * Reads a `chartjs-chart-geo` chart as the map of named places it draws.
 *
 * Both controllers emit {@link TraceType.CHOROPLETH}: a map is a set of named
 * places each carrying one value, and what is drawn at a place -- a shaded
 * region or a sized bubble -- changes the picture rather than the reading.
 * `ChoroplethTrace` walks that set geographically, which is what a bubble map
 * wants too, and it is the reading a marker-mode Google Charts GeoChart
 * already gets.
 *
 * Measured against a running chart -- `chart.js@4` with
 * `chartjs-chart-geo@4`, driven headlessly through Chart.js's own
 * `BasicPlatform`:
 *
 *   - **the value is on `_parsed[i].r`** for both, because both hand it to a
 *     legend scale (`color` / `size`) whose axis is `r`. Read from there
 *     rather than from `dataset.data` because the field's name is the
 *     scale's `property` option -- `'value'` by default, but an author may
 *     point it at `rate` -- and the parse has already applied it. A `null`
 *     value parses to `r: null`.
 *
 *   - **the places are named by `chart.data.labels`.** Not a convention read
 *     off the examples: the plugin's own tooltip callback is exactly
 *     `chart.data.labels[dataIndex]` for both controllers, so this announces
 *     what a sighted reader is shown on hover.
 *
 *   - **the centroids are asymmetric, and that is a fact about the plugin.**
 *     A bubble map parses `longitude ?? x` and `latitude ?? y` straight onto
 *     `_parsed[i].x`/`.y`, so it always carries the caller's degrees. A
 *     choropleth carries none: its `GeoFeature.x`/`.y` and `getCenterPoint()`
 *     are *pixels* on the canvas, and the only geographic thing on the row is
 *     the raw GeoJSON. The one exception is a row that declares
 *     `center: {longitude, latitude}` -- the field the plugin itself reads to
 *     place a label -- which is a real centroid in degrees.
 *
 *     Inverting a projected centroid back through the projection was the
 *     other option and is not taken: it would answer in degrees but they
 *     would be the degrees of the *drawn* centre, which is not the region's
 *     centroid on a projection that distorts, and the grammar asks for a
 *     centroid rather than a plausible pair. A layer with none is read as a
 *     region list in declared order, which the schema calls the poorer
 *     reading and the one the data supports.
 *
 * **One layer per dataset**, each addressing its own. A geo chart with two
 * datasets draws two maps of the same regions -- two years of the same
 * measure -- rather than one map of twice as many places.
 *
 * @param chart - The Chart.js chart
 * @param chartType - Which of the two controllers drew it
 * @param pluginOptions - The MAIDR plugin options, for the axis labels
 * @param datasetIndices - Collects which dataset backs each emitted layer
 * @returns One layer per dataset that drew a value
 */
function extractGeoLayers(
  chart: ChartJsChart,
  chartType: string,
  pluginOptions?: MaidrPluginOptions,
  datasetIndices?: LocalDatasetIndices,
): MaidrLayer[] {
  const labels = chart.data.labels ?? [];
  const layers: MaidrLayer[] = [];

  chart.data.datasets.forEach((dataset, index) => {
    const data: ChoroplethPoint[] = drawnGeoRows(chart, index).map(row => ({
      x: geoRegionName(labels[row.index], dataset.data[row.index], row.index),
      y: row.value,
      ...geoCentroid(chartType, dataset.data[row.index], row.parsed),
    }));

    if (data.length === 0)
      return;

    // Recorded rather than left to the per-type default, which is "every
    // dataset, in order": with two maps that hands both layers the first
    // dataset, so the second map would outline the first one's regions.
    datasetIndices?.set(String(index), [index]);
    layers.push({
      id: String(index),
      type: TraceType.CHOROPLETH,
      name: datasetName(dataset),
      axes: {
        x: { label: pluginOptions?.axes?.x ? pluginOptions.axes.x : 'Region' },
        y: { label: geoValueLabel(chart, chartType, pluginOptions) },
      },
      data,
    });
  });

  return layers;
}

/**
 * What one place on a map is called.
 *
 * `chart.data.labels` first, because that is what the plugin's own tooltip
 * announces. A choropleth that declares none still names its regions inside
 * the GeoJSON it shades, under whichever of the property names the shared
 * chain covers -- `name`, `NAME`, `admin` and the rest -- which is the same
 * chain a declared choropleth resolves its `region` field through.
 *
 * The position is the last resort, matching what the bar family does with a
 * category the chart never labelled. It is a poor name, but the grammar makes
 * `x` required and a place with no name is still a place on the map.
 *
 * @param label - The chart's label for this row, if it has one
 * @param row - The dataset row, for a choropleth's GeoJSON feature
 * @param index - Its position in the dataset
 * @returns The name to announce
 */
function geoRegionName(
  label: string | number | undefined,
  row: ChartJsDataValue,
  index: number,
): string | number {
  if (typeof label === 'number' || (typeof label === 'string' && label !== ''))
    return label;

  const properties = (row as ChartJsGeoValue | null)?.feature?.properties;
  const named = resolveFieldRef<unknown>(
    properties,
    undefined,
    'region',
    TraceType.CHOROPLETH,
  );
  if (typeof named === 'string' && named !== '')
    return named;
  if (typeof named === 'number' && Number.isFinite(named))
    return named;

  return index;
}

/**
 * Where on the globe a place sits, when the chart says.
 *
 * A bubble map always says: its parse puts the caller's `longitude`/`latitude`
 * (or the `x`/`y` spelling of the same pair) straight onto the parsed datum,
 * in degrees. A choropleth says only when the row declares a `center`, which
 * is the field the plugin reads to place a label and the one geographic
 * position it carries -- the drawn element's coordinates being pixels.
 *
 * Both halves are emitted only complete: a point with one of the pair is a
 * point the model cannot place, and `ChoroplethTrace` bands a map only when
 * every* region has both.
 *
 * @param chartType - Which controller drew the chart
 * @param row - The dataset row
 * @param parsed - What Chart.js parsed it into
 * @returns `{lon, lat}`, or nothing when the chart carries no centroid
 */
function geoCentroid(
  chartType: string,
  row: ChartJsDataValue,
  parsed: ChartJsParsedValue | undefined,
): { lon: number; lat: number } | Record<string, never> {
  const pair = chartType === 'bubbleMap'
    ? { lon: parsed?.x, lat: parsed?.y }
    : {
        lon: (row as ChartJsGeoValue | null)?.center?.longitude,
        lat: (row as ChartJsGeoValue | null)?.center?.latitude,
      };

  if (typeof pair.lon !== 'number' || !Number.isFinite(pair.lon))
    return {};
  if (typeof pair.lat !== 'number' || !Number.isFinite(pair.lat))
    return {};
  return { lon: pair.lon, lat: pair.lat };
}

/**
 * What the map is a map of.
 *
 * The legend scale's title, which is the only place a geo chart writes it:
 * there is no `x` or `y` scale to carry one, so `getAxisLabel` would answer
 * "Y". An untitled scale is **materialised** by `chart.update()` as an empty
 * string rather than left absent -- measured on a running chart -- so the
 * test is for a title with something in it, the way `getAxisLabel` tests its
 * own.
 *
 * @param chart - The Chart.js chart
 * @param chartType - Which controller drew it
 * @param pluginOptions - The MAIDR plugin options, whose override wins
 * @returns The value's name
 */
function geoValueLabel(
  chart: ChartJsChart,
  chartType: string,
  pluginOptions?: MaidrPluginOptions,
): string {
  const override = pluginOptions?.axes?.y;
  if (override)
    return override;

  const scale = chart.options.scales?.[GEO_VALUE_SCALE[chartType] ?? ''];
  return scale?.title?.text ? scale.title.text : 'Value';
}

/** One place a geo dataset drew a value at. */
export interface DrawnGeoRow {
  /** Its position in the dataset, which is also its element index. */
  index: number;
  /** The value the map shades or sizes it by. */
  value: number;
  /** What Chart.js parsed it into, which is where a bubble's degrees are. */
  parsed: ChartJsParsedValue;
}

/**
 * The places one geo dataset drew a value at, in dataset order.
 *
 * A region whose value is `null` is skipped. It is still on the map -- the
 * colour scale paints it with `options.missing` rather than a shade -- but
 * the grammar's `y` is a number, and emitting one would announce and sonify a
 * value the map declines to show. The same rule the bar family follows for a
 * gap.
 *
 * Answers with the value and the parsed datum rather than the position alone,
 * so the payload half needs no second reading of the same metadata -- and so
 * the value arrives already narrowed, rather than as a cast asserting what
 * this function has just tested.
 *
 * Exported because the highlight half has to walk these the same way: the
 * plugin outlines by index through the table `computeTargetMaps` builds, and
 * a table built by a different walk names a different mark from the one the
 * payload announces (#1024). Sharing this is what keeps the two paired.
 *
 * Dataset order rather than a drawn order: a map has no category axis to
 * reverse, so the projection draws the regions where the geometry puts them
 * and `dataset.data` is the only order there is.
 *
 * @param chart - The Chart.js chart
 * @param datasetIndex - Which dataset to walk
 * @returns One entry per place drawn, skipping any row with no value
 */
export function drawnGeoRows(chart: ChartJsChart, datasetIndex: number): DrawnGeoRow[] {
  const parsed = chart.getDatasetMeta(datasetIndex)?._parsed ?? [];
  const drawn: DrawnGeoRow[] = [];
  parsed.forEach((datum, index) => {
    const value = datum?.r;
    if (typeof value === 'number' && Number.isFinite(value))
      drawn.push({ index, value, parsed: datum });
  });
  return drawn;
}

/**
 * Extracts a matrix chart as one heatmap layer.
 *
 * Every dataset's cells go into the one grid, so the grid has one declaration:
 * the first dataset's that carries one. A later one is reported.
 *
 * @param chart - The matrix chart
 * @param declarations - Every dataset's validated block, in chart order
 * @param pluginOptions - Optional per-chart plugin options
 * @returns The heatmap layer
 */
function extractHeatmapLayers(
  chart: ChartJsChart,
  declarations: DatasetDeclarations,
  pluginOptions?: MaidrPluginOptions,
): MaidrLayer[] {
  const xLabels: string[] = [];
  const yLabels: string[] = [];
  const xSet = new Set<string>();
  const ySet = new Set<string>();
  const valueMap = new Map<string, number>();

  for (const dataset of chart.data.datasets) {
    for (const point of dataset.data) {
      if (isMatrixValue(point)) {
        const x = String(point.x);
        const y = String(point.y);
        if (!xSet.has(x)) {
          xSet.add(x);
          xLabels.push(x);
        }
        if (!ySet.has(y)) {
          ySet.add(y);
          yLabels.push(y);
        }
        valueMap.set(`${x}\0${y}`, point.v);
      }
    }
  }

  // Both axes get the same question, because the answer matters for both:
  // which order the chart actually draws its categories in is the scale's
  // business, not the data's. The loop above collected them as they were
  // listed, which need not be the axis order at all — measured, a matrix
  // chart whose points are listed `c2, c0, c1` draws them `c0, c1, c2` once
  // the scale declares that domain, and `c2, c1, c0` under `reverse` (#1010).
  //
  // The columns were left out when the rows were fixed (#974), which is the
  // argument for asking once here rather than at each axis.
  const finalX = drawnCategoryOrder(chart.options.scales?.x, 'x', xLabels, xSet);
  const finalY = drawnCategoryOrder(chart.options.scales?.y, 'y', yLabels, ySet);

  const points: number[][] = finalY.map(y =>
    finalX.map(x => valueMap.get(`${x}\0${y}`) ?? 0),
  );

  const blocks = declarations.filter(one => one?.type === TraceType.HEATMAP);
  if (blocks.length > 1) {
    warn(
      'several datasets of this matrix chart declare "heat"; its datasets are read as one '
      + 'heatmap, so only the first declaration is used.',
    );
  }
  const declared = blocks[0];
  const heatmapData = withHeatmapClusters({ x: finalX, y: finalY, points }, declared);
  const valueLabel = heatmapValueLabel(chart, pluginOptions);

  return [
    {
      id: '0',
      type: TraceType.HEATMAP,
      ...(declared?.title !== undefined ? { title: declared.title } : {}),
      ...(declared?.name !== undefined ? { name: declared.name } : {}),
      axes: {
        x: { label: getAxisLabel(chart, 'x', pluginOptions) },
        y: { label: getAxisLabel(chart, 'y', pluginOptions) },
        ...(valueLabel !== undefined ? { z: { label: valueLabel } } : {}),
      },
      data: heatmapData,
    },
  ];
}

/**
 * What a heatmap's cells measure, when the page names it.
 *
 * A matrix chart has no scale for the cell value `v`, so there is no axis
 * title to read it from. The page can name it with the plugin's `axes.z`;
 * failing that, the dataset's label is what the matrix plugin's tooltip calls
 * the value. It names every cell only when every dataset carries it: datasets
 * labelled differently name different things, and an unlabelled one does not
 * say what its cells measure. Without a name nothing is emitted and MAIDR says
 * "Level".
 *
 * @param chart - The matrix chart
 * @param pluginOptions - Optional per-chart plugin options
 * @returns The name, or `undefined` when the page gives none
 */
function heatmapValueLabel(
  chart: ChartJsChart,
  pluginOptions?: MaidrPluginOptions,
): string | undefined {
  if (pluginOptions?.axes?.z)
    return pluginOptions.axes.z;

  const labels = chart.data.datasets.map(dataset => dataset.label?.trim() ?? '');
  const [first] = labels;
  return first && labels.every(label => label === first) ? first : undefined;
}
