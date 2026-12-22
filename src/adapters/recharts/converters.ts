/**
 * Data converters for transforming Recharts data format into MAIDR's schema.
 *
 * Recharts uses a flat array of objects where each object represents one
 * data point with named fields:
 *   [{ name: 'Q1', revenue: 100, cost: 50 }, ...]
 *
 * MAIDR uses typed data structures per chart type:
 *   BarPoint[]          = [{ x, y }, ...]
 *   LinePoint[][]       = [[{ x, y, fill? }, ...], ...]
 *   ScatterPoint[]      = [{ x, y }, ...]
 *   SegmentedPoint[][]  = [[{ x, y, fill }, ...], ...]  (stacked/dodged/normalized)
 *   HistogramPoint[]    = [{ x, y, xMin, xMax, yMin, yMax }, ...]
 *   PiePoint[]          = [{ x, y }, ...]                (flat, one per slice)
 *   ErrorBarPoint[]     = [{ x, y, yMin?, yMax? }, ...]  (bounds are ABSOLUTE)
 *   ForestPoint[]       = [{ x, y, yMin?, yMax?, weight?, pooled? }, ...]
 *   VolcanoPoint[]      = [{ x, y, label?, group? }, ...]
 *   SurvivalPoint[][]   = [[{ x, y, censored?, yMin?, yMax? }, ...], ...]
 *   FlowPoint[]         = [{ source, target, value }, ...]
 *   WaterfallPoint[]    = [{ x, start, end, delta, kind }, ...]  (ABSOLUTE totals)
 *   TreemapPoint[]      = [{ x, y?, path? }, ...]        (depth-first pre-order)
 *   GaugePoint          = { value, min, max, ... }       (a single OBJECT)
 *   GanttData           = { points: [[{ x, start, end }]], lanes?, unit? }
 *   DumbbellData        = { points: [{ x, start, end }], startLabel?, endLabel? }
 *   HexbinPoint[][]     = [[{ x, y, count }, ...], ...]  (a staggered LATTICE)
 *   ViolinKdePoint[][]  = [[{ x, y, density }, ...], ...] (one curve per group)
 *   BoxenPoint[]        = [{ z, median, levels, ... }, ...]
 */

import type {
  BarPoint,
  BoxenBoxesSelector,
  BoxenPoint,
  DumbbellData,
  DumbbellPoint,
  ErrorBarPoint,
  EstimatedPoint,
  FlowPoint,
  ForestPoint,
  GanttData,
  GanttPoint,
  GaugePoint,
  HexbinPoint,
  HistogramPoint,
  LetterValueLevel,
  LinePoint,
  Maidr,
  MaidrLayer,
  MaidrSubplot,
  PercentileBandPoint,
  PiePoint,
  PrCurvePoint,
  ScatterPoint,
  SegmentedPoint,
  StepDirection,
  SurvivalPoint,
  TreemapPoint,
  ViolinKdePoint,
  VolcanoPoint,
  WaterfallKind,
  WaterfallPoint,
} from '@type/grammar';
import type { RechartsAdapterConfig, RechartsChartType, RechartsLayerConfig, RechartsRidgelineArea, RechartsSubplotConfig, RidgelineCurveConfig, ScatterSeriesConfig } from './types';
import { withLogScale } from '@adapters/shared/logScale';
import { toCategoryShares } from '@adapters/shared/normalize';
import { clockFromCounterclockwiseOf3, pieGeometry } from '@adapters/shared/pieGeometry';
import { clusterOf } from '@adapters/shared/scatterCluster';
import { cssEscape } from '@adapters/shared/selectorUtil';
import { readTimesOfDay } from '@adapters/shared/timeOfDay';
import { resolveFieldRef, validateDeclaration } from '@adapters/shared/traceDeclaration';
import { Orientation, TraceType } from '@type/grammar';
import { boxenBoxSelectors, boxenOutlierSelectors, boxenSegmentBoxSelectors, getPanelClassSelector, getRechartsSelector, reversedBarSelectors, ridgeSelectors, seriesDotSelectors } from './selectors';

/**
 * What a layer carries when its marks run opposite to its payload.
 *
 * Declared here rather than beside its helpers because two builders read it
 * before those are reached, and a `const` is not hoisted the way a function
 * declaration is.
 */
const REVERSED_POINTS = { domMapping: { pointOrder: 'reverse' as const } };

/**
 * Converts a Recharts adapter config into MAIDR's root data structure.
 *
 * @param config - Recharts adapter configuration
 * @returns MaidrData ready to pass to the `<Maidr>` component
 */
export function convertRechartsToMaidr(config: RechartsAdapterConfig): Maidr {
  if (config.subplots) {
    return buildSubplotMaidr(config);
  }

  const layers = buildLayers(config);

  const subplot: MaidrSubplot = {
    layers,
  };

  return {
    id: config.id,
    title: config.title,
    subtitle: config.subtitle,
    caption: config.caption,
    // Instants less than a day apart are told apart by their time of day.
    subplots: readTimesOfDay([[subplot]]),
  };
}

/**
 * Normalizes the `subplots` config into a 2D panel grid in row-major
 * visual reading order.
 *
 * A flat array is chunked into rows of `columns` panels (a single row when
 * `columns` is omitted). A 2D array is validated and returned as-is —
 * ragged rows are allowed, empty rows and empty grids are not (the core
 * navigation model cannot represent them).
 */
export function normalizeRechartsSubplotGrid(
  subplots: RechartsSubplotConfig[] | RechartsSubplotConfig[][],
  columns?: number,
): RechartsSubplotConfig[][] {
  if (subplots.length === 0) {
    throw new Error('RechartsAdapter: subplots must contain at least one panel');
  }

  if (Array.isArray(subplots[0])) {
    const grid = subplots as RechartsSubplotConfig[][];
    for (const [rowIndex, row] of grid.entries()) {
      if (!Array.isArray(row) || row.length === 0) {
        throw new Error(`RechartsAdapter: subplots row ${rowIndex} must be a non-empty array of panels`);
      }
    }
    return grid;
  }

  const flat = subplots as RechartsSubplotConfig[];
  const cols = columns ?? flat.length;
  if (!Number.isInteger(cols) || cols < 1) {
    throw new Error('RechartsAdapter: columns must be a positive integer');
  }

  const grid: RechartsSubplotConfig[][] = [];
  for (let i = 0; i < flat.length; i += cols) {
    grid.push(flat.slice(i, i + cols));
  }
  return grid;
}

/**
 * Builds a multi-panel (subplot mode) MAIDR figure: one MaidrSubplot per
 * panel, arranged in the same grid shape as the config.
 */
function buildSubplotMaidr(config: RechartsAdapterConfig): Maidr {
  if (config.chartType || config.layers) {
    throw new Error('RechartsAdapter: subplots is mutually exclusive with top-level chartType/layers');
  }

  const grid = normalizeRechartsSubplotGrid(config.subplots ?? [], config.columns);
  // The panels' own children arrive in one flat row-major list, so a panel's
  // axis verdict is found by counting past the rows above it rather than by
  // its grid position (#1017).
  let flatIndex = 0;
  const subplots = grid.map((row, rowIndex) =>
    row.map((panel, colIndex) => buildPanelSubplot(config, panel, rowIndex, colIndex, flatIndex++)),
  );

  return {
    id: config.id,
    title: config.title,
    subtitle: config.subtitle,
    caption: config.caption,
    subplots: readTimesOfDay(subplots),
  };
}

/**
 * Builds one MaidrSubplot for a panel at grid position (row, col).
 *
 * Panel fields are merged over the top-level defaults, then the regular
 * layer builders run with a panel scope so every generated selector matches
 * only this panel's marks. Layer ids are prefixed with the grid position to
 * stay unique across the whole figure, and the panel title (when provided)
 * lands on the FIRST layer — the core uses it as the panel's display name
 * in subplot summaries.
 */
function buildPanelSubplot(
  config: RechartsAdapterConfig,
  panel: RechartsSubplotConfig,
  row: number,
  col: number,
  flatIndex: number,
): MaidrSubplot {
  if (!panel.chartType && !panel.layers) {
    throw new Error(
      `RechartsAdapter: subplot panel [${row}][${col}] must define chartType + yKeys (simple mode) or layers (composed mode)`,
    );
  }

  const merged: RechartsAdapterConfig = {
    id: config.id,
    data: panel.data ?? config.data,
    chartType: panel.chartType,
    xKey: panel.xKey ?? config.xKey,
    yKeys: panel.yKeys ?? config.yKeys,
    layers: panel.layers,
    xLabel: panel.xLabel ?? config.xLabel,
    yLabel: panel.yLabel ?? config.yLabel,
    orientation: panel.orientation ?? config.orientation,
    stepDirection: panel.stepDirection ?? config.stepDirection,
    // Declared, never read off the panels' axes (see `MaidrRecharts`), so a
    // grid of bump charts says it once for all of them.
    firstPlace: config.firstPlace,
    // Declared for the grid, as `firstPlace` is: the panels' axes are not read.
    timeAxis: config.timeAxis,
    // Declared for the grid, as `timeAxis` is.
    numberAxis: config.numberAxis,
    // Each panel's own axis, not the grid's: a panel draws its own chart, so
    // one verdict for all of them would read the first panel's axis onto every
    // other (#1017).
    categoryAxisReversed: config.categoryAxisReversedPerPanel?.[flatIndex],
    fillKeys: panel.fillKeys ?? config.fillKeys,
    binConfig: panel.binConfig ?? config.binConfig,
    // The per-type configs name FIELDS and declare CUTOFFS, both of which the
    // panels of a facet grid share by construction — every panel plots the
    // same columns of a split data set — so they have no per-panel override.
    flowConfig: config.flowConfig,
    volcanoConfig: config.volcanoConfig,
    errorConfig: config.errorConfig,
    forestConfig: config.forestConfig,
    survivalConfig: config.survivalConfig,
    prCurveConfig: config.prCurveConfig,
    percentileBandConfig: config.percentileBandConfig,
    waterfallConfig: config.waterfallConfig,
    ganttConfig: config.ganttConfig,
    gaugeConfig: config.gaugeConfig,
    parallelConfig: config.parallelConfig,
    ridgelineConfig: config.ridgelineConfig,
    hexbinConfig: config.hexbinConfig,
    boxenConfig: config.boxenConfig,
    scatterConfig: config.scatterConfig,
    selectorOverride: panel.selectorOverride,
  };

  const panelScope = panel.panelSelector ?? getPanelClassSelector(row, col);
  const layers = buildLayers(merged, panelScope).map((layer, layerIndex) => {
    // The first layer's title doubles as the panel display name: the panel's
    // own title, else its first series' name.
    const panelTitle = layerIndex === 0 ? panel.title ?? layer.name : undefined;
    return {
      ...layer,
      // Layer ids must be unique across the WHOLE figure, not per subplot.
      id: `${row}_${col}_${layer.id}`,
      ...(panelTitle !== undefined ? { title: panelTitle } : {}),
    };
  });

  return {
    layers,
    selector: `#maidr-article-${cssEscape(config.id)} ${panelScope} svg.recharts-surface`,
  };
}

/**
 * Builds MAIDR layers from the adapter config.
 * Handles both simple mode (chartType + yKeys) and composed mode (layers).
 *
 * @param config - Adapter (or merged per-panel) configuration
 * @param panelScope - Optional selector scoping generated selectors to one
 *                     panel's container (subplot mode only)
 */
function buildLayers(config: RechartsAdapterConfig, panelScope?: string): MaidrLayer[] {
  const present = withoutMissingRows(config);
  const { rows, dated } = withInstants(present.data, present.xKey);
  const read = rows === present.data ? present : { ...present, data: rows };
  const built = read.layers
    ? buildComposedLayers(read, panelScope)
    : buildSimpleLayers(read, panelScope);
  // A layer Recharts draws out of place is read from its rows, not outlined.
  const layers = built.map((layer, index) =>
    outlinesRows(read.layers?.[index]?.chartType ?? config.chartType, config) ? layer : unoutlined(layer));
  if (dated || config.timeAxis === true)
    return layers.map(withDateAxis);
  const names = categoryNameMap(rows, config.xKey, present.categoryNames);
  return names === undefined ? layers : layers.map(layer => withCategoryNames(layer, names));
}

/** Whether a row of `data` is missing: `null` or `undefined`. */
function isMissing(row: unknown): boolean {
  return row === null || row === undefined;
}

/**
 * The config with its missing rows left out of `data`, and the entries of
 * `categoryNames` that name them with them, so the rest still pair by index.
 *
 * Recharts draws no mark for a missing row, and the builders read a field
 * off every row, so one missing row made the whole conversion throw (#1754).
 *
 * @param config - The chart's (or one panel's) config
 * @returns The same config when no row is missing, else a copy without them
 */
function withoutMissingRows(config: RechartsAdapterConfig): RechartsAdapterConfig {
  const { data, categoryNames } = config;
  if (!data || !data.some(isMissing))
    return config;
  const kept = (_: unknown, index: number): boolean => !isMissing(data[index]);
  return {
    ...config,
    data: data.filter(row => !isMissing(row)),
    ...(categoryNames === undefined ? {} : { categoryNames: categoryNames.filter(kept) }),
  };
}

/**
 * The chart types Recharts places by their values along a number axis, so
 * that a missing row moves no other row: measured for a line, an area, a
 * stacked area and a scatter (an empty symbol stands for the missing row,
 * which the selector does not name). A step is a `<Line>`.
 */
const PLACED_BY_VALUE: ReadonlySet<RechartsChartType> = new Set<RechartsChartType>(['line', 'step', 'area', 'stacked_area', 'scatter']);

/**
 * The chart types Recharts places by row index, among all the rows, missing
 * ones included: on a category axis, or as a funnel's stages. The rows after
 * a missing one are drawn one category on (or not at all), so only missing
 * rows at the end leave the marks where the rows say.
 */
const PLACED_BY_INDEX: ReadonlySet<RechartsChartType> = new Set<RechartsChartType>([
  'bar',
  'stacked_bar',
  'dodged_bar',
  'normalized_bar',
  'line',
  'step',
  'area',
  'stacked_area',
  'scatter',
  'funnel',
]);

/**
 * Whether a layer's marks are where its rows say, so its selectors can
 * outline them, with the missing rows of `data` left out.
 *
 * A `<Pie>` leaves out the missing rows itself. Any other chart type not
 * measured with a missing row, a radar among them (it draws a dot at the
 * centre for one), is not outlined: a wrong outline is worse than none.
 *
 * @param chartType - The layer's chart type
 * @param config - The chart's (or one panel's) config, with its rows as given
 * @returns True when the layer keeps its selectors
 */
function outlinesRows(chartType: RechartsChartType | undefined, config: RechartsAdapterConfig): boolean {
  const data = config.data ?? [];
  const first = data.findIndex(isMissing);
  if (first === -1 || chartType === 'pie')
    return true;
  if (chartType === undefined)
    return false;
  if (config.numberAxis === true && PLACED_BY_VALUE.has(chartType))
    return true;
  return PLACED_BY_INDEX.has(chartType) && !data.slice(first + 1).some(row => !isMissing(row));
}

/**
 * A layer with no selectors: read aloud, and outlining nothing.
 *
 * @param layer - The layer as it was built
 * @returns The same layer without its selectors
 */
function unoutlined(layer: MaidrLayer): MaidrLayer {
  const { selectors, ...rest } = layer;
  return rest;
}

/**
 * What the console says of a chart one of whose layers is not outlined
 * because `data` has a missing row: that Recharts draws the rows after it
 * at the wrong category, and that leaving the missing rows out of `data`
 * puts both the drawing and the reading right.
 *
 * @param config - The chart's config
 * @returns The warning, or `undefined` when every layer is outlined
 */
export function missingRowWarning(config: RechartsAdapterConfig): string | undefined {
  const panels: RechartsAdapterConfig[] = config.subplots
    ? normalizeRechartsSubplotGrid(config.subplots, config.columns).flat().map(panel => ({
        ...config,
        data: panel.data ?? config.data,
        chartType: panel.chartType,
        layers: panel.layers,
      }))
    : [config];
  const unread = panels.some(panel => (panel.layers?.map(layer => layer.chartType) ?? [panel.chartType])
    .some(chartType => !outlinesRows(chartType, panel)));
  if (!unread)
    return undefined;
  return `[maidr/recharts] Chart "${config.id}": data has a missing row (null or undefined). Recharts draws `
    + 'the values after a missing row at the wrong category, so the chart is read from the rows it has and its '
    + 'marks are not outlined. Removing the missing rows from data puts both the drawing and the reading right.';
}

/** Whether a value is a `Date` that names an instant. */
function isInstant(value: unknown): value is Date {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

/**
 * The rows with every `Date` as its instant, and whether `xKey` holds one in
 * every row.
 *
 * A time series may give its times as `Date` objects, which Recharts places
 * on a time scale as it places numbers. The builders read a position as a
 * number or a name, so a line read every such point at 0, a scatter folded
 * them into one point, and a bar announced each `Date`'s `toString()`.
 *
 * @param data - The rows the chart is drawn from
 * @param xKey - The key the positions are under
 * @returns The rows to read, and whether the positions are all dates
 */
function withInstants(
  data: RechartsAdapterConfig['data'],
  xKey: string | undefined,
): { rows: RechartsAdapterConfig['data']; dated: boolean } {
  if (!data || !data.some(row => Object.values(row ?? {}).some(isInstant)))
    return { rows: data, dated: false };
  // Recharts draws around a row that is missing, so one is handed on as it
  // came and has no say in whether the positions are dates.
  const rows = data.map(row => row == null
    ? row
    : Object.fromEntries(
        Object.entries(row).map(([key, value]) => [key, isInstant(value) ? value.getTime() : value]),
      ));
  const dated = xKey !== undefined && data.every(row => row == null || isInstant(row[xKey]));
  return { rows, dated };
}

/** The layers that place `xKey` along their `x`. */
const PLACED_ALONG_X: ReadonlySet<TraceType> = new Set([
  TraceType.LINE,
  TraceType.STEP,
  TraceType.AREA,
  TraceType.STACKED_AREA,
  TraceType.NORMALIZED_AREA,
  TraceType.SCATTER,
]);

/** The layers that stand `xKey` on their category axis, which may be either. */
const PLACED_ON_CATEGORY_AXIS: ReadonlySet<TraceType> = new Set([
  TraceType.BAR,
  TraceType.STACKED,
  TraceType.DODGED,
  TraceType.NORMALIZED,
]);

/**
 * The key a layer's points hold `xKey`'s value under, for the layers that
 * place it along an axis.
 *
 * @param layer - The layer as it was built
 * @returns `'x'`, `'y'` for bars drawn on their side, or `undefined` for a
 *   layer of another type
 */
function positionKeyOf(layer: MaidrLayer): 'x' | 'y' | undefined {
  if (PLACED_ALONG_X.has(layer.type))
    return 'x';
  if (PLACED_ON_CATEGORY_AXIS.has(layer.type))
    return layer.orientation === Orientation.HORIZONTAL ? 'y' : 'x';
  return undefined;
}

/**
 * A layer whose positions are instants, with a date format on the axis that
 * carries them. They are announced as dates in the reader's own time zone,
 * which is where a time scale draws them.
 *
 * A layer of another type, one whose axis already has a format, and one whose
 * positions are not all numbers are left as they were.
 *
 * @param layer - The layer as it was built
 * @returns The same layer, its time axis formatted
 */
function withDateAxis(layer: MaidrLayer): MaidrLayer {
  const key = positionKeyOf(layer);
  if (key === undefined || layer.axes?.[key]?.format !== undefined)
    return layer;
  const positions: unknown[] = [];
  collectUnder(layer.data, key, positions);
  if (positions.length === 0 || !positions.every(value => typeof value === 'number' && Number.isFinite(value)))
    return layer;
  return { ...layer, axes: { ...layer.axes, [key]: { ...layer.axes?.[key], format: { type: 'date' } } } };
}

/**
 * Gathers every value a layer's data holds under a key, however deeply the
 * points are nested.
 *
 * @param data - The layer's data, or any part of it
 * @param key - The key
 * @param found - Where the values are gathered
 */
function collectUnder(data: unknown, key: string, found: unknown[]): void {
  if (Array.isArray(data)) {
    data.forEach(item => collectUnder(item, key, found));
    return;
  }
  if (data === null || typeof data !== 'object')
    return;
  if (key in data)
    found.push((data as Record<string, unknown>)[key]);
}

/** Whether a value is text a category can be announced by: a string with text in it, or a finite number. */
function isCategoryName(value: unknown): value is string | number {
  return typeof value === 'string' ? value.trim() !== '' : typeof value === 'number' && Number.isFinite(value);
}

/**
 * What the category axis prints for each value `xKey` holds, from the names
 * the config gives row by row.
 *
 * Keyed by the value rather than by the row because the builders reorder
 * and regroup the rows: a reversed axis turns them round, and a stacked bar
 * holds each once per series. A value two rows share takes the first row's
 * name, which is the same for both unless the formatter reads the row's
 * place.
 *
 * @param rows - The rows the layers were built from
 * @param xKey - The key the categories are under
 * @param names - One name per row, or `null` for a row with none
 * @returns The names by value, or `undefined` when no row has one
 */
function categoryNameMap(
  rows: RechartsAdapterConfig['data'],
  xKey: string | undefined,
  names: RechartsAdapterConfig['categoryNames'],
): Map<string | number, string | number> | undefined {
  if (!rows || xKey === undefined || !Array.isArray(names))
    return undefined;
  const found = new Map<string | number, string | number>();
  rows.forEach((row, index) => {
    const value: unknown = row?.[xKey];
    const name: unknown = names[index];
    if ((typeof value === 'string' || typeof value === 'number') && isCategoryName(name) && !found.has(value))
      found.set(value, name);
  });
  return found.size === 0 ? undefined : found;
}

/**
 * A layer whose categories are named as the axis prints them.
 *
 * The layers that take a date format take names, less the scatter, whose
 * positions have to stay numbers. A layer of another type is left as it was.
 *
 * @param layer - The layer as it was built
 * @param names - What the axis prints for each value, from {@link categoryNameMap}
 * @returns The same layer, each position that has a name replaced by it
 */
function withCategoryNames(layer: MaidrLayer, names: ReadonlyMap<string | number, string | number>): MaidrLayer {
  const key = layer.type === TraceType.SCATTER ? undefined : positionKeyOf(layer);
  if (key === undefined)
    return layer;
  return { ...layer, data: namedUnder(layer.data, key, names) } as MaidrLayer;
}

/**
 * A layer's data with every value under a key replaced by its name, however
 * deeply the points are nested.
 *
 * @param data - The layer's data, or any part of it
 * @param key - The key the positions are under
 * @param names - What the axis prints for each value
 * @returns A copy, the points that have a name carrying it
 */
function namedUnder(data: unknown, key: string, names: ReadonlyMap<string | number, string | number>): unknown {
  if (Array.isArray(data))
    return data.map(item => namedUnder(item, key, names));
  if (data === null || typeof data !== 'object' || !(key in data))
    return data;
  const name = names.get((data as Record<string, string | number>)[key]);
  return name === undefined ? data : { ...data, [key]: name };
}

/**
 * Whether a chart type's builder raises when it finds none of its fields.
 *
 * The four that do are the ones whose whole payload is named by their own
 * sub-config rather than by `xKey`/`yKeys`, so a mismatch there leaves them
 * with nothing at all rather than with a column of `NaN`.
 *
 * @param chartType - The declared chart type
 * @returns Whether an empty row set has to be turned away before the builder
 * mistakes it for a config that does not match the data
 */
function refusesUnreadableRows(chartType: RechartsChartType): boolean {
  return chartType === 'gauge'
    || chartType === 'ridgeline'
    || chartType === 'hexbin'
    || chartType === 'boxen';
}

/**
 * Builds layers for simple mode (single chart type, one or more yKeys).
 */
function buildSimpleLayers(config: RechartsAdapterConfig, panelScope?: string): MaidrLayer[] {
  const { data, chartType, xKey, yKeys, xLabel, yLabel, orientation, fillKeys, selectorOverride } = config;

  if (!chartType) {
    throw new Error(
      'RechartsAdapter: either provide chartType + yKeys (simple mode) or layers (composed mode)',
    );
  }
  if (!data) {
    throw new Error('RechartsAdapter: data is required (top-level or per subplot panel)');
  }

  // Four builders refuse rows they can find none of their fields in — a gauge
  // with no measure, a ridgeline with no density, a hexbin with no centres, a
  // boxen with no median. That diagnostic is about a config that does not
  // match the data, and it stays. Empty data is a different thing: the
  // ordinary React fetch pattern renders once with `[]` before the rows
  // arrive, and a filter that matches nothing goes back to it.
  //
  // `MaidrRecharts` converts inside `useMemo`, i.e. during render, so throwing
  // there unwinds the consumer's tree to its nearest error boundary — the
  // accessibility wrapper destroying the chart it was added to make readable.
  // Emitting no layer is the core's own spelling for not ready:
  // `useMaidrController.createController` returns null for a subplot with none
  // and builds the figure when the rows land. `chartType: 'bar'` has always
  // taken empty data without complaint, which is why the crash was confined to
  // these four and easy to ship without noticing.
  if (data.length === 0 && refusesUnreadableRows(chartType)) {
    return [];
  }

  // Four types whose payload is a grid grouped by something that is not a
  // series: the observations of a parallel plot, the groups of a ridgeline,
  // the rows of a hex lattice, the ladders of a boxen. None of them declares
  // `yKeys` — every field they read is named by their own config — so they are
  // dispatched before the check for it.
  switch (chartType) {
    case 'parallel':
      return [buildParallelLayer(data, chartType, xLabel, yLabel, config.parallelConfig, selectorOverride, config.id, panelScope)];
    case 'ridgeline':
      return [buildRidgelineLayer(data, chartType, xLabel, yLabel, config.ridgelineConfig, selectorOverride, config.id, panelScope)];
    case 'hexbin':
      return [buildHexbinLayer(data, chartType, xKey, yKeys?.[0], xLabel, yLabel, config.hexbinConfig, selectorOverride, config.id, panelScope)];
    case 'boxen':
      return [buildBoxenLayer(data, chartType, xKey, xLabel, yLabel, orientation, config.boxenConfig, selectorOverride, config.id, panelScope)];
    default:
      break;
  }

  if (!yKeys || yKeys.length === 0) {
    throw new Error(
      'RechartsAdapter: either provide chartType + yKeys (simple mode) or layers (composed mode)',
    );
  }

  const hasMultipleSeries = yKeys.length > 1;

  // Stacked/dodged/normalized bars with multiple series:
  // produce a single layer with SegmentedPoint[][] data.
  // With a single yKey, fall back to regular BAR.
  if (isSegmentedBarType(chartType) && hasMultipleSeries) {
    return [buildSegmentedBarLayer(data, xKey, yKeys, chartType, xLabel, yLabel, orientation, fillKeys, selectorOverride, config.id, panelScope)];
  }

  // Histogram: produce HistogramPoint[] data
  if (chartType === 'histogram') {
    return [buildHistogramLayer(data, xKey, yKeys[0], chartType, xLabel, yLabel, orientation, config.binConfig, selectorOverride, config.id, panelScope)];
  }

  // Survival: one layer of SurvivalPoint[][] whether the figure draws one arm
  // or several. The censoring marks and the confidence band ride on the
  // points, and the plain line builders have nowhere to put them.
  if (chartType === 'survival') {
    return [buildSurvivalLayer(data, xKey, yKeys, chartType, xLabel, yLabel, fillKeys, config.survivalConfig, selectorOverride, config.id, panelScope, config.dotSeries)];
  }

  // A precision-recall figure is one layer of curves, read against each
  // other, with each curve's threshold and baseline riding on its points.
  if (chartType === 'pr_curve') {
    const hasMultipleCurves = yKeys.length > 1;
    const selector = selectorOverride
      ?? getRechartsSelector(chartType, hasMultipleCurves ? 0 : undefined, config.id, panelScope);
    return [{
      id: '0',
      type: TraceType.PR_CURVE,
      selectors: selector
        ? yKeys.map(() => selector)
        : seriesDotSelectors(chartType, yKeys, config.dotSeries, config.id, panelScope),
      axes: { x: { label: xLabel }, y: { label: yLabel } },
      data: yKeys.map((yKey, curve) => convertToPrCurveRow(
        data,
        xKey,
        yKey,
        config.prCurveConfig,
        curve,
        hasMultipleCurves ? (fillKeys?.[curve] ?? yKey) : undefined,
      )),
    }];
  }

  // A fan chart is one layer: the median the single yKey names, and the
  // bands its config names around it.
  if (chartType === 'percentile_band') {
    return [{
      id: '0',
      type: TraceType.PERCENTILE_BAND,
      axes: { x: { label: xLabel }, y: { label: yLabel } },
      data: convertToPercentileBandPoints(data, xKey, yKeys[0], config.percentileBandConfig),
    }];
  }

  // A gauge, a gantt and a dumbbell each carry ONE payload for the whole
  // layer — an object, or a grid grouped by something other than a series —
  // so none of them fits the yKeys.map() loop below, which builds one layer
  // per series out of one array each.
  if (chartType === 'gauge') {
    return [buildGaugeLayer(data, xKey, yKeys[0], chartType, xLabel, yLabel, config.gaugeConfig, selectorOverride, config.id, panelScope)];
  }
  if (chartType === 'gantt') {
    return [buildGanttLayer(data, xKey, yKeys, chartType, xLabel, yLabel, orientation, config.ganttConfig, selectorOverride, config.id, panelScope)];
  }
  if (chartType === 'dumbbell') {
    return [buildDumbbellLayer(data, xKey, yKeys, chartType, xLabel, yLabel, orientation, fillKeys, selectorOverride, config.id, panelScope)];
  }

  // Line with multiple series: single layer with 2D LinePoint[][] data
  if (isLineType(chartType) && hasMultipleSeries) {
    const layer = buildMultiSeriesLineLayer(
      data,
      xKey,
      yKeys,
      chartType,
      xLabel,
      yLabel,
      selectorOverride,
      reversesLinePoints(config, chartType, selectorOverride),
      config.dotSeries,
      config.id,
      panelScope,
    );
    // The loop below spreads a type's options onto each layer it builds; this
    // layer is built apart from it, so they are added here: a bump chart's
    // first place, and the convention a staircase's risers are drawn with,
    // which `StepTrace` and `AreaTrace` read for one series or several.
    return [{ ...layer, ...layerOptions(chartType, config) }];
  }

  const maidrType = toLayerTraceType(chartType, hasMultipleSeries);

  // Simple single-series or multiple separate layers
  const perSeries = yKeys.map((yKey, index) => {
    const seriesIndex = hasMultipleSeries ? index : undefined;
    const selector = selectorOverride ?? getRechartsSelector(chartType, seriesIndex, config.id, panelScope);
    const layerData = convertData(chartType, data, xKey, yKey, config);

    // See the composed-layer builder below: a horizontal bar layer is emitted
    // the way the core reads it, not the way the config was written (#958).
    const resolvedOrientation = layerOrientation(chartType, orientation);
    const horizontal = resolvedOrientation === Orientation.HORIZONTAL
      && swapsUnderHorizontal(chartType);
    const oriented = horizontal ? swapBarFamilyPoints(layerData) : layerData;

    // A reversed category axis draws the bars from the far end while Recharts
    // renders them in data order, so the payload and the selectors turn round
    // together -- reversing one alone announces a bar and outlines another
    // (#1017, and #988 / #1000 before it).
    const turned = reversedBarSelectorsFor(config, maidrType, selector, selectorOverride, oriented.length);
    // A line has no per-point selector to permute, so it says so instead and
    // the trace pairs the two halves back up.
    const turnedLine = reversesLinePoints(config, chartType, selectorOverride);

    return {
      id: String(index),
      type: maidrType,
      // A series' name tells the layers apart on a layer switch. It is not
      // the layer's `title`, which MAIDR reads as the chart's.
      name: hasMultipleSeries ? (fillKeys?.[index] ?? yKey) : undefined,
      ...layerOptions(chartType, config),
      // LineTrace expects selectors as string[] (one per series), not a single string
      selectors: turned ?? (isLineType(chartType) ? (selector ? [selector] : undefined) : selector),
      orientation: resolvedOrientation,
      axes: barAxes(
        xLabel,
        yLabel,
        resolvedOrientation === Orientation.HORIZONTAL && swapsLabelsUnderHorizontal(chartType),
      ),
      ...(turnedLine ? REVERSED_POINTS : {}),
      data: turned
        ? [...oriented].reverse()
        : (turnedLine ? reversedLineSeries(oriented as LinePoint[][]) : oriented),
      ...(chartType === 'scatter'
        ? scatterExtras(layerData as ScatterPoint[], barAxes(xLabel, yLabel, false), config.scatterConfig)
        : {}),
    } as MaidrLayer;
  });
  // A scatter of several series is one cloud whose points name their series.
  return chartType === 'scatter'
    ? joinScatterSeries(perSeries, yKeys.map((yKey, index) => fillKeys?.[index] ?? yKey), config, panelScope)
    : perSeries;
}

/**
 * Builds a single segmented bar layer (stacked/dodged/normalized) with SegmentedPoint[][] data.
 *
 * SegmentedPoint[][] layout (matches SegmentedTrace expectation):
 *   outer array = groups / series (one per yKey/fill)
 *   inner array = categories (x values)
 */
function buildSegmentedBarLayer(
  data: Record<string, unknown>[],
  xKey: string,
  yKeys: string[],
  chartType: RechartsChartType,
  xLabel?: string,
  yLabel?: string,
  orientation?: Orientation,
  fillKeys?: string[],
  selectorOverride?: string,
  chartId?: string,
  panelScope?: string,
): MaidrLayer {
  // SegmentedTrace expects [group/segment][category]:
  //   outer array = series (one per yKey/fill)
  //   inner array = categories (one per data item / x-value)
  const resolved = orientation ?? Orientation.VERTICAL;
  const horizontal = resolved === Orientation.HORIZONTAL;
  const traceType = toTraceType(chartType);

  const raw = yKeys.map(yKey => data.map(item => toNumber(item[yKey])));
  const magnitudes = traceType === TraceType.NORMALIZED
    ? toCategoryShares(raw)
    : raw;

  const segmentedData: SegmentedPoint[][] = yKeys.map((yKey, i) => {
    return data.map((item, row) => {
      const category = item[xKey] as string | number;
      const magnitude = magnitudes[i][row];
      const z = fillKeys?.[i] ?? yKey;
      return horizontal
        ? { x: magnitude, y: category, z }
        : { x: category, y: magnitude, z };
    });
  });

  const selector = selectorOverride ?? getRechartsSelector(chartType, undefined, chartId, panelScope);

  return {
    id: '0',
    type: traceType,
    selectors: selector,
    orientation: resolved,
    axes: {
      ...barAxes(xLabel, yLabel, horizontal),
      z: { label: 'Series' },
    },
    data: segmentedData,
  };
}

/**
 * Where a bin sits when no `binConfig` names its edges.
 *
 * A numeric label places the bin, so it is read as a zero-width bin there —
 * which is what the D3 binder does with the same pre-aggregated
 * `[{ x, count }]` shape. A label such as `'0-10'` places nothing, and the
 * alternative to refusing it is announcing a bin range the chart never drew:
 * defaulting the edges to `0` made `MathUtil.spanned(0, 0)` report the whole
 * histogram's bin range as "constant 0", and every row of the data table as
 * Bin Min 0 / Bin Max 0.
 *
 * @param x - The bin's label, as the `xKey` field held it
 * @returns The edge to use for both ends of the bin
 * @throws When the label is not a number the bin can be placed at
 */
function binEdgeFor(x: string | number): number {
  const at = Number(x);
  if (Number.isFinite(at)) {
    return at;
  }
  throw new Error(
    `RechartsAdapter: the histogram bin labelled "${String(x)}" states no bin `
    + `range — its label is not a number the bin could be placed at, and no `
    + `\`binConfig\` names the fields holding its edges. Pass \`binConfig: `
    + `{ xMinKey, xMaxKey }\`; without it every bin range the reader hears `
    + `would be invented.`,
  );
}

/**
 * Converts data to `HistogramPoint[]`, reading the bin edges the config names.
 *
 * @param data - The rows as the chart was given them
 * @param xKey - The field holding the bin's label
 * @param yKey - The field holding the bin's count
 * @param binConfig - The fields holding the bin's own edges
 * @returns One point per bin
 * @throws When no `binConfig` is given and a bin's label does not place it
 */
function convertToHistogramPoints(
  data: Record<string, unknown>[],
  xKey: string,
  yKey: string,
  binConfig?: RechartsAdapterConfig['binConfig'],
): HistogramPoint[] {
  return data.map((item) => {
    const x = item[xKey] as string | number;
    const y = toNumber(item[yKey]);
    const xMin = binConfig ? toNumber(item[binConfig.xMinKey]) : binEdgeFor(x);
    const xMax = binConfig ? toNumber(item[binConfig.xMaxKey]) : binEdgeFor(x);
    const yMin = binConfig?.yMinKey ? toNumber(item[binConfig.yMinKey]) : 0;
    const yMax = binConfig?.yMaxKey ? toNumber(item[binConfig.yMaxKey]) : y;

    return { x, y, xMin, xMax, yMin, yMax };
  });
}

/**
 * Builds a histogram layer with HistogramPoint[] data.
 */
function buildHistogramLayer(
  data: Record<string, unknown>[],
  xKey: string,
  yKey: string,
  chartType: RechartsChartType,
  xLabel?: string,
  yLabel?: string,
  orientation?: Orientation,
  binConfig?: RechartsAdapterConfig['binConfig'],
  selectorOverride?: string,
  chartId?: string,
  panelScope?: string,
): MaidrLayer {
  const histData = convertToHistogramPoints(data, xKey, yKey, binConfig);

  const selector = selectorOverride ?? getRechartsSelector(chartType, undefined, chartId, panelScope);
  const resolved = orientation ?? Orientation.VERTICAL;
  const horizontal = resolved === Orientation.HORIZONTAL;

  return {
    id: '0',
    type: TraceType.HISTOGRAM,
    selectors: selector,
    orientation: resolved,
    // Bin edges travel in `xMin`/`xMax`, so they are exchanged along with the
    // pair — see `swapBarFamilyPoints` for why halving the swap is worse than
    // not swapping at all.
    axes: barAxes(xLabel, yLabel, horizontal),
    data: horizontal ? swapBarFamilyPoints(histData) : histData,
  };
}

/**
 * Builds a single line layer with multi-series 2D data.
 *
 * X-axis values are preserved as-is (string or number) to avoid
 * coercing category labels like 'Jan' to 0.
 */
function buildMultiSeriesLineLayer(
  data: Record<string, unknown>[],
  xKey: string,
  yKeys: string[],
  chartType: RechartsChartType,
  xLabel?: string,
  yLabel?: string,
  selectorOverride?: string,
  reversed = false,
  dotSeries?: (string | null)[],
  chartId?: string,
  panelScope?: string,
): MaidrLayer {
  const written: LinePoint[][] = yKeys.map(yKey =>
    data.map(item => ({
      x: toLineX(item[xKey]),
      y: toNumber(item[yKey]),
      z: yKey,
    })),
  );
  // Every series of one chart shares its axis, so they turn round together.
  const lineData = reversed ? reversedLineSeries(written) : written;

  // One class selector matches every series' dots at once, so each series'
  // dots are named by their place among the series that draw dots. A
  // selectorOverride is the consumer's own, and is used as given.
  const selectors = selectorOverride
    ? yKeys.map(() => selectorOverride)
    : seriesDotSelectors(chartType, yKeys, dotSeries, chartId, panelScope);

  return {
    id: '0',
    type: toTraceType(chartType),
    selectors,
    axes: {
      x: { label: xLabel },
      y: { label: yLabel },
    },
    // The dots of a reversed axis come out in data order, so the trace pairs
    // them with the turned payload from the far end.
    ...(reversed ? REVERSED_POINTS : {}),
    data: lineData,
  };
}

/**
 * Builds a single survival layer with one SurvivalPoint[] row per arm.
 *
 * `stepDirection` is emitted because Recharts draws these curves with
 * `<Line type="stepAfter">` — survival holds until an event drops it, which
 * is exactly the `hv` convention — and a reader told which way the curve
 * jumps knows whether the value they hear covers the interval before the time
 * or after it.
 */
function buildSurvivalLayer(
  data: Record<string, unknown>[],
  xKey: string,
  yKeys: string[],
  chartType: RechartsChartType,
  xLabel?: string,
  yLabel?: string,
  fillKeys?: string[],
  survivalConfig?: RechartsAdapterConfig['survivalConfig'],
  selectorOverride?: string,
  chartId?: string,
  panelScope?: string,
  dotSeries?: (string | null)[],
): MaidrLayer {
  const hasMultipleArms = yKeys.length > 1;
  const survivalData: SurvivalPoint[][] = yKeys.map((yKey, arm) =>
    convertToSurvivalRow(
      data,
      xKey,
      yKey,
      survivalConfig,
      arm,
      // A single-arm curve has nothing to be distinguished from, so it goes
      // unnamed the way a single-series line does.
      hasMultipleArms ? (fillKeys?.[arm] ?? yKey) : undefined,
    ),
  );

  // One class selector matches every arm's dots at once, so several arms are
  // named by their places among the series that draw dots, as the other line
  // families are, unless the consumer named them with their own classes.
  const selector = selectorOverride
    ?? getRechartsSelector(chartType, hasMultipleArms ? 0 : undefined, chartId, panelScope);

  return {
    id: '0',
    type: TraceType.SURVIVAL,
    // A SurvivalTrace is a LineTrace: one selector per arm, never a bare string.
    selectors: selector
      ? yKeys.map(() => selector)
      : seriesDotSelectors(chartType, yKeys, dotSeries, chartId, panelScope),
    stepDirection: survivalConfig?.stepDirection ?? 'hv',
    axes: {
      x: { label: xLabel },
      y: { label: yLabel },
    },
    data: survivalData,
  };
}

/**
 * Builds a single gauge layer whose data is one {@link GaugePoint} object.
 *
 * The value is the only part of the reading the chart holds. The range is the
 * `<PolarAngleAxis domain>`, and the target and the bands are drawn as arcs
 * and markers that carry no value at all, so all of them arrive through
 * `gaugeConfig` — which is therefore required rather than optional.
 */
function buildGaugeLayer(
  data: Record<string, unknown>[],
  xKey: string,
  yKey: string,
  chartType: RechartsChartType,
  xLabel?: string,
  yLabel?: string,
  gaugeConfig?: RechartsAdapterConfig['gaugeConfig'],
  selectorOverride?: string,
  chartId?: string,
  panelScope?: string,
): MaidrLayer {
  if (!gaugeConfig) {
    throw new Error('RechartsAdapter: gaugeConfig with min and max is required when chartType is "gauge"');
  }
  const row = data[0];
  if (!row) {
    throw new Error('RechartsAdapter: a gauge needs one data row holding its measure');
  }

  const { min, max, target, bands, label } = gaugeConfig;
  const point: GaugePoint = { value: toNumber(row[yKey]), min, max };
  // A gauge names its measure the way every other type names a category: out
  // of `xKey`, unless the config says otherwise.
  const name = label ?? toText(row[xKey]);
  if (name !== undefined) {
    point.label = name;
  }
  if (target !== undefined) {
    point.target = target;
  }
  if (bands !== undefined) {
    point.bands = bands;
  }

  return {
    id: '0',
    type: TraceType.GAUGE,
    selectors: selectorOverride ?? getRechartsSelector(chartType, undefined, chartId, panelScope),
    axes: {
      x: { label: xLabel },
      y: { label: yLabel },
    },
    data: point,
  };
}

/**
 * Builds a single gantt layer whose data is one {@link GanttData} object.
 *
 * One data row is one interval, and the payload is nested BY LANE so that a
 * lane with nothing booked still exists — which is why the lane list comes
 * from the config rather than from the rows, since an empty lane appears in
 * no row.
 */
function buildGanttLayer(
  data: Record<string, unknown>[],
  xKey: string,
  yKeys: string[],
  chartType: RechartsChartType,
  xLabel?: string,
  yLabel?: string,
  orientation?: Orientation,
  ganttConfig?: RechartsAdapterConfig['ganttConfig'],
  selectorOverride?: string,
  chartId?: string,
  panelScope?: string,
): MaidrLayer {
  if (yKeys.length < 2) {
    throw new Error('RechartsAdapter: chartType "gantt" needs two yKeys — the interval\'s start and its end');
  }

  const lanes = ganttConfig?.lanes ? [...ganttConfig.lanes] : [];
  const grouped: GanttPoint[][] = lanes.map(() => []);
  // The order the rows land in, so the selectors can be checked against the
  // order the marks are drawn in.
  const drawnOrder: number[] = [];

  for (const item of data) {
    const lane = (item[xKey] ?? '') as string | number;
    let laneIndex = lanes.indexOf(lane);
    if (laneIndex === -1) {
      // A lane a row names but the config omits. Appended rather than dropped:
      // losing an interval is worse than a lane list in an unexpected order.
      laneIndex = lanes.push(lane) - 1;
      grouped.push([]);
    }

    const point: GanttPoint = {
      x: lane,
      start: toNumber(item[yKeys[0]]),
      end: toNumber(item[yKeys[1]]),
    };
    const label = ganttConfig?.labelKey === undefined
      ? undefined
      : toText(item[ganttConfig.labelKey]);
    if (label !== undefined) {
      point.label = label;
    }
    grouped[laneIndex].push(point);
    drawnOrder.push(laneIndex);
  }

  const payload: GanttData = { points: grouped };
  if (lanes.length > 0) {
    payload.lanes = lanes;
  }
  if (ganttConfig?.unit !== undefined) {
    payload.unit = ganttConfig.unit;
  }

  // `GanttTrace` walks its selectors lane by lane, while Recharts draws one
  // rectangle per row in row order. The two agree only when the rows are
  // already grouped by lane, so a chart that interleaves them gets no
  // highlighting rather than a highlight on somebody else's task.
  const groupedInOrder = drawnOrder.every((lane, i) => i === 0 || lane >= drawnOrder[i - 1]);
  const selector = selectorOverride ?? getRechartsSelector(chartType, undefined, chartId, panelScope);
  const resolved = layerOrientation(chartType, orientation);

  return {
    id: '0',
    type: TraceType.GANTT,
    selectors: groupedInOrder ? selector : undefined,
    orientation: resolved,
    axes: barAxes(xLabel, yLabel, resolved === Orientation.HORIZONTAL),
    data: payload,
  };
}

/**
 * Builds a single dumbbell layer whose data is one {@link DumbbellData}
 * object.
 *
 * The two `yKeys` are the two ends, in the order the chart compares them, and
 * `fillKeys` names them — those names are the content of the comparison, and
 * the chart writes them down only in its legend.
 */
function buildDumbbellLayer(
  data: Record<string, unknown>[],
  xKey: string,
  yKeys: string[],
  chartType: RechartsChartType,
  xLabel?: string,
  yLabel?: string,
  orientation?: Orientation,
  fillKeys?: string[],
  selectorOverride?: string,
  chartId?: string,
  panelScope?: string,
): MaidrLayer {
  if (yKeys.length < 2) {
    throw new Error('RechartsAdapter: chartType "dumbbell" needs two yKeys — the starting end and the finishing one');
  }

  const points: DumbbellPoint[] = data.map(item => ({
    x: item[xKey] as string | number,
    start: toNumber(item[yKeys[0]]),
    end: toNumber(item[yKeys[1]]),
  }));

  const payload: DumbbellData = { points };
  if (fillKeys?.[0] !== undefined) {
    payload.startLabel = fillKeys[0];
  }
  if (fillKeys?.[1] !== undefined) {
    payload.endLabel = fillKeys[1];
  }
  const resolved = layerOrientation(chartType, orientation);

  return {
    id: '0',
    type: TraceType.DUMBBELL,
    selectors: selectorOverride ?? getRechartsSelector(chartType, undefined, chartId, panelScope),
    orientation: resolved,
    axes: barAxes(xLabel, yLabel, resolved === Orientation.HORIZONTAL),
    data: payload,
  };
}

/**
 * Builds a single parallel coordinates layer, one row per observation.
 *
 * The payload is the transpose of what the chart is drawn from. A Recharts
 * `<Line>` binds to one `yAxisId`, so a polyline crossing axes of different
 * units has to be drawn from values min-max normalised onto a shared scale,
 * over rows keyed by axis — while a MAIDR layer is one row per observation and
 * one column per axis. `ParallelTrace` derives each column's own extent and pitches a
 * value against its OWN axis, so it must never see those normalised numbers —
 * every axis would run 0 to 1 and the crossings the chart exists to show would
 * be gone. Hence `dimensions`, which names the RAW fields on the observation.
 */
function buildParallelLayer(
  data: Record<string, unknown>[],
  chartType: RechartsChartType,
  xLabel?: string,
  yLabel?: string,
  parallelConfig?: RechartsAdapterConfig['parallelConfig'],
  selectorOverride?: string,
  chartId?: string,
  panelScope?: string,
): MaidrLayer {
  const dimensions = parallelConfig?.dimensions;
  if (!dimensions || dimensions.length === 0) {
    throw new Error(
      'RechartsAdapter: parallelConfig with dimensions is required when chartType is "parallel" — the axes, in the order they are drawn, naming the RAW fields rather than the normalised ones the chart plots',
    );
  }

  const axes = dimensions.map(dimension => (
    typeof dimension === 'string'
      ? { label: dimension, key: dimension }
      : { label: dimension.label ?? dimension.key, key: dimension.key }
  ));

  const observations: LinePoint[][] = data.map((item) => {
    const name = toText(resolveFieldRef(item, parallelConfig?.labelKey, 'label'));
    return axes.map(({ label, key }) => {
      const point: LinePoint = { x: label, y: toNumber(item[key]) };
      if (name !== undefined) {
        point.z = name;
      }
      return point;
    });
  });

  const selector = selectorOverride ?? getRechartsSelector(chartType, undefined, chartId, panelScope);

  // One selector per observation, all of them the same: Recharts draws one
  // `<Line>` path per observation, and `ParallelTrace` inherits `LineTrace`'s
  // resolution — which pairs the list with the rows one for one, then parses
  // each path's vertices into a mark per value.
  //
  // Withheld when the chart holds exactly as many observations as it has axes.
  // `LineTrace` tries whole ELEMENTS before parsing, accepting a match whose
  // count equals the row's own length, and with one path per observation those
  // two counts coincide only then — every value of every observation would
  // light some other observation's whole polyline.
  const alignable = data.length > 0 && data.length !== axes.length;

  return {
    id: '0',
    type: TraceType.PARALLEL,
    selectors: selector !== undefined && alignable ? data.map(() => selector) : undefined,
    axes: {
      x: { label: xLabel },
      y: { label: yLabel },
    },
    data: observations,
  };
}

/** What a ridgeline's densities are called, since no axis of the chart draws them. */
const RIDGELINE_DENSITY_AXIS = 'Density';

/**
 * One row of a ridgeline's `data` read as a sample of its group's curve, or
 * `undefined` for a row that is not one.
 *
 * A sample needs both a place on the value axis and a height there. One
 * without either is not a sample of anything, and filling in a zero would put
 * a trough in the curve where the data said nothing.
 */
function ridgelineSampleOf(
  item: Record<string, unknown>,
  ridgelineConfig: RidgelineCurveConfig,
): { group: string; value: number; density: number } | undefined {
  const group = toText(item[ridgelineConfig.groupKey]);
  const value = toOptionalNumber(resolveFieldRef(item, ridgelineConfig.valueKey, 'value'));
  const density = toOptionalNumber(resolveFieldRef(item, ridgelineConfig.densityKey, 'density'));
  if (group === undefined || value === undefined || density === undefined) {
    return undefined;
  }
  return { group, value, density };
}

/**
 * Where each group's `<Area>` is among the chart's, read off the `<Area>`s:
 * the one named after the group, or else the one whose `dataKey` is the group.
 *
 * Answers only when every group finds exactly one `<Area>` the same way, so
 * an `<Area>` named twice, or a group none names, leaves the pairing to the
 * order the `<Area>`s are declared in.
 *
 * @param groups - The groups the layer lists a ridge for
 * @param areas - The chart's `<Area>`s, in declaration order
 * @returns Each group's `<Area>`'s place, from 0, or `undefined`
 */
function ridgelineAreaPlaces(
  groups: readonly string[],
  areas: readonly RechartsRidgelineArea[] | undefined,
): Map<string, number> | undefined {
  if (areas === undefined || groups.length === 0) {
    return undefined;
  }
  for (const by of ['name', 'dataKey'] as const) {
    const names = areas.map(area => area[by]);
    const places = new Map<string, number>();
    for (const group of groups) {
      const place = names.indexOf(group);
      if (place === -1 || names.includes(group, place + 1)) {
        break;
      }
      places.set(group, place);
    }
    if (places.size === groups.length) {
      return places;
    }
  }
  return undefined;
}

/**
 * What the console says when a ridgeline's ridges cannot each be highlighted
 * on their own `<Area>`, or `undefined` when they can.
 *
 * Without an `<Area>` that names its group, each ridge is highlighted on the
 * `<Area>` declared at its group's first appearance in `data`: another
 * ridge's band, with nothing to show it, when they are declared in another
 * order. Said instead of left silent. A `selectorOverride` names the bands
 * itself, so nothing is said for one.
 *
 * Read for a chart that is one ridgeline, as {@link MaidrRecharts} and
 * {@link useRechartsAdapter} build it; never throws, so a config the
 * conversion refuses is left for the conversion to say so.
 *
 * @param config - The chart's config, with the `<Area>`s read off it if any
 * @returns The warning, or `undefined`
 */
export function ridgelineAreaWarning(
  config: Pick<RechartsAdapterConfig, 'id' | 'chartType' | 'data' | 'ridgelineConfig' | 'selectorOverride' | 'subplots' | 'layers'>,
): string | undefined {
  const { id, chartType, data, ridgelineConfig, selectorOverride, subplots, layers } = config;
  if (chartType !== 'ridgeline' || subplots !== undefined || layers !== undefined
    || ridgelineConfig?.groupKey === undefined || selectorOverride !== undefined || !Array.isArray(data)) {
    return undefined;
  }
  const groups = [...new Set(data.flatMap(item => (isMissing(item) ? undefined : ridgelineSampleOf(item, ridgelineConfig))?.group ?? []))];
  const { areas } = ridgelineConfig;
  if (groups.length === 0 || ridgelineAreaPlaces(groups, areas) !== undefined) {
    return undefined;
  }
  const consequence = 'so each ridge is highlighted on the <Area> declared at its group\'s first appearance in data, '
    + 'which is another ridge\'s band if the <Area>s are declared in another order.';
  if (areas === undefined) {
    return `[maidr/recharts] Ridgeline "${id}" has no ridgelineConfig.areas, ${consequence} `
      + `Pass ridgelineConfig.areas, each <Area>'s name in the order they are declared (areas: [{ name: '${groups[0]}' }, ...]), `
      + 'and each ridge is highlighted on its own.';
  }
  const found = areas.length === groups.length
    ? 'names no <Area> after each of its groups'
    : `declares ${areas.length} <Area>s for its ${groups.length} groups`;
  return `[maidr/recharts] Ridgeline "${id}" ${found}, ${consequence} `
    + `Name each <Area> after its group, as <Area name="${groups[0]}">, and each ridge is highlighted on its own.`;
}

/**
 * Builds a single ridgeline layer, one curve per group.
 *
 * Recharts has no ridgeline primitive: the chart is overlapping `<Area>`s with
 * a per-group vertical offset baked into the plotted values. That offset is
 * presentation — it exists so the curves do not overlap illegibly — so the
 * payload carries each curve on its own terms and `densityKey` names the
 * density BEFORE it was added. Read off the drawn y instead, every group's
 * loudness would be a function of where it was stacked and the lowest ridge
 * would be the loudest thing on the chart.
 *
 * `RidgelineTrace` reads its first curve as the lowest ridge and steps Up to
 * the next one listed, while a ridgeline drawn as the recipe draws it puts its
 * first group on top: listed in first-appearance order, Up moved down the page
 * and Down up it. So where `plottedKey` places every group, the curves are
 * listed bottom first, by the offset each is drawn at -- its drawn height less
 * its density, a larger one drawn lower on a reversed axis
 * (`plottedAxisReversed`). Otherwise, and whenever a `selectorOverride` names
 * the bands, the groups come out in first-appearance order.
 *
 * Each ridge is highlighted on its own `<Area>`'s band: the one `areas` names
 * after its group, wherever it is declared. Where `areas` names none, it is
 * the `<Area>` declared at the group's first appearance in `data`, which is
 * right only when they are declared in that order ({@link ridgelineAreaWarning}
 * says so).
 */
function buildRidgelineLayer(
  data: Record<string, unknown>[],
  chartType: RechartsChartType,
  xLabel?: string,
  yLabel?: string,
  ridgelineConfig?: RechartsAdapterConfig['ridgelineConfig'],
  selectorOverride?: string,
  chartId?: string,
  panelScope?: string,
): MaidrLayer {
  const groupKey = ridgelineConfig?.groupKey;
  if (groupKey === undefined) {
    throw new Error('RechartsAdapter: ridgelineConfig with a groupKey is required when chartType is "ridgeline"');
  }

  const curveConfig: RidgelineCurveConfig = { ...ridgelineConfig, groupKey };
  const { valueKey, densityKey, plottedKey, plottedAxisReversed, areas } = curveConfig;
  const curves = new Map<string, ViolinKdePoint[]>();
  // How far up the page each group's ridge is drawn, read off the first of
  // its samples to carry a drawn height.
  const offsets = new Map<string, number>();
  // Each group's place in the order the groups first appear, whether or not
  // any of its rows is a sample: that is the order the `<Area>`s are declared
  // in, one for each group the chart draws, so it is where its band is.
  const bands = new Map<string, number>();

  for (const item of data) {
    const appears = toText(item[groupKey]);
    if (appears !== undefined && !bands.has(appears)) {
      bands.set(appears, bands.size);
    }
    const sample = ridgelineSampleOf(item, curveConfig);
    if (sample === undefined) {
      continue;
    }
    const { group, value, density } = sample;

    const plotted = plottedKey === undefined ? undefined : toOptionalNumber(item[plottedKey]);
    if (plotted !== undefined && !offsets.has(group)) {
      offsets.set(group, plotted - density);
    }

    const point: ViolinKdePoint = { x: group, y: value, density };
    const curve = curves.get(group);
    if (curve === undefined) {
      curves.set(group, [point]);
    } else {
      curve.push(point);
    }
  }

  if (curves.size === 0) {
    throw new Error(
      `RechartsAdapter: no ridgeline row carried both a value and a density (looked for "${valueKey ?? 'value'}" and "${densityKey ?? 'density'}"). `
      + 'The density is the kernel-density value BEFORE the group\'s ridge offset was added, and the drawn y is not a substitute for it',
    );
  }

  const declared = [...curves.keys()];
  const placed = selectorOverride === undefined && declared.every(group => offsets.has(group));
  // Stable, so ridges drawn at one offset keep the order they appear in. On a
  // reversed axis a larger offset is drawn lower, so the bottom ridge is the
  // one offset most.
  const upward = plottedAxisReversed === true ? -1 : 1;
  const listed = placed
    ? [...declared].sort((a, b) => upward * ((offsets.get(a) ?? 0) - (offsets.get(b) ?? 0)))
    : declared;
  // Where each ridge's band is: its own `<Area>`'s place where `areas` names
  // it; failing that its group's first appearance, wanted only once the
  // ridges are listed in another order -- in first-appearance order the one
  // class selector resolves the bands in that order already.
  const places = selectorOverride === undefined
    ? (ridgelineAreaPlaces(declared, areas) ?? (placed ? bands : undefined))
    : undefined;

  return {
    id: '0',
    type: TraceType.RIDGELINE,
    // One element per group, which is what the chart draws: `RidgelineTrace`
    // resolves the selectors to a flat list, requires exactly one entry per
    // ridge, and then lights that ridge's whole curve from any of its samples.
    selectors: selectorOverride ?? (places === undefined
      ? getRechartsSelector(chartType, undefined, chartId, panelScope)
      : ridgeSelectors(listed.map(group => places.get(group) ?? 0), chartId, panelScope)),
    axes: {
      x: { label: xLabel },
      y: { label: yLabel },
      z: { label: RIDGELINE_DENSITY_AXIS },
    },
    data: listed.map(group => curves.get(group) ?? []),
  };
}

/** What a hexbin's counts are called, since the fill is what carries them. */
const HEXBIN_COUNT_AXIS = 'Count';

/**
 * How many significant digits a bin's y centre is compared on when grouping
 * the bins into lattice rows.
 *
 * Every bin of a hex row is placed by the same arithmetic on the same row
 * number, so their centres normally come out identical — but a lattice
 * computed through a scale can differ in the last digit or two of a `double`.
 * Twelve digits is far beyond any real lattice's spacing and well inside that
 * noise. Lifted from the d3 binder so the two adapters group alike.
 */
const HEXBIN_ROW_PRECISION = 12;

/** One bin, with the row key and the input position it was read at. */
interface HexbinBin {
  key: string;
  order: number;
  index: number;
  point: HexbinPoint;
}

/**
 * Builds a single hexbin layer whose data is a staggered LATTICE.
 *
 * Recharts places the marks and nothing else — the binning happens before the
 * chart is drawn — so `data` is one row per OCCUPIED bin and the lattice those
 * bins form is assembled here: rows grouped by their y centre, ordered from
 * the lowest upward, each row ordered left to right. `HexbinTrace` steps its
 * row index up for an upward move and treats a column index as a position
 * within its row, so neither order is optional.
 *
 * The centres stay in DATA units. Passing screen coordinates through would
 * announce every bin's position in pixels.
 */
function buildHexbinLayer(
  data: Record<string, unknown>[],
  chartType: RechartsChartType,
  xKey: string,
  yKey?: string,
  xLabel?: string,
  yLabel?: string,
  hexbinConfig?: RechartsAdapterConfig['hexbinConfig'],
  selectorOverride?: string,
  chartId?: string,
  panelScope?: string,
): MaidrLayer {
  const { xKey: binXKey, yKey: binYKey, countKey, rowKey } = hexbinConfig ?? {};

  const bins: HexbinBin[] = [];
  data.forEach((item, index) => {
    // The hexbin's own chain, so a bin spelling its centre `x0`/`cx` — as a
    // d3-hexbin bin does — is read rather than dropped for want of a centre.
    // The type is passed on all three reads, `count` included: it has no
    // hexbin-specific chain today, so this resolves exactly as before, and
    // adding one later reaches every field rather than two of the three.
    const x = toOptionalNumber(resolveFieldRef(item, binXKey ?? xKey, 'x', TraceType.HEXBIN));
    const y = toOptionalNumber(resolveFieldRef(item, binYKey ?? yKey, 'y', TraceType.HEXBIN));
    const count = toOptionalNumber(resolveFieldRef(item, countKey, 'count', TraceType.HEXBIN));
    // A bin is its centre and its count. Missing any of the three, there is
    // nothing to announce and nowhere to announce it from.
    if (x === undefined || y === undefined || count === undefined) {
      return;
    }

    const declared = rowKey === undefined ? undefined : item[rowKey];
    const order = declared === undefined ? y : toOptionalNumber(declared);

    bins.push({
      key: declared === undefined ? y.toPrecision(HEXBIN_ROW_PRECISION) : String(declared),
      // A row named by something that is not a number keeps its first-seen
      // position rather than sorting to the front as a NaN would.
      order: order ?? Number.POSITIVE_INFINITY,
      index,
      point: { x, y, count },
    });
  });

  if (bins.length === 0) {
    throw new Error(
      `RechartsAdapter: no hexbin row carried a centre and a count (looked for "${binXKey ?? xKey}", "${binYKey ?? yKey ?? 'y'}" and "${countKey ?? 'count'}"). `
      + 'The centres are the bins\' positions in DATA units, which is what the reader is given instead of a column index',
    );
  }

  const rows = groupIntoHexbinRows(bins);
  const drawnOrder = rows.flat().map(bin => bin.index);

  // `HexbinTrace` slices its selector's matches row by row down the lattice,
  // while a `<Scatter>` draws one symbol per row of `data` in the order the
  // rows arrive. The two agree only when the rows already arrive in lattice
  // order, so a chart whose bins are listed some other way gets no
  // highlighting rather than a highlight on a bin half a field away — which on
  // a stagger is not even a neighbour in the direction a reader would guess.
  const inLatticeOrder = drawnOrder.every((index, i) => i === 0 || index > drawnOrder[i - 1]);
  const selector = selectorOverride ?? getRechartsSelector(chartType, undefined, chartId, panelScope);

  return {
    id: '0',
    type: TraceType.HEXBIN,
    selectors: inLatticeOrder ? selector : undefined,
    axes: {
      x: { label: xLabel },
      y: { label: yLabel },
      z: { label: HEXBIN_COUNT_AXIS },
    },
    data: rows.map(row => row.map(bin => bin.point)),
  };
}

/**
 * Assembles the lattice: bins grouped into rows, rows ordered from the lowest
 * upward, each row ordered left to right.
 *
 * @param bins - Every bin, with the row key and ordinal it was read with
 * @returns The lattice, rows outermost
 */
function groupIntoHexbinRows(bins: HexbinBin[]): HexbinBin[][] {
  const rows = new Map<string, HexbinBin[]>();
  const order = new Map<string, number>();

  for (const bin of bins) {
    const row = rows.get(bin.key);
    if (row === undefined) {
      rows.set(bin.key, [bin]);
      order.set(bin.key, bin.order);
    } else {
      row.push(bin);
    }
  }

  return Array.from(rows.entries())
    .sort(([a], [b]) => (order.get(a) ?? 0) - (order.get(b) ?? 0))
    .map(([, row]) => [...row].sort((a, b) => Number(a.point.x) - Number(b.point.x)));
}

/**
 * Builds a single boxen layer, one letter-value ladder per distribution.
 *
 * Recharts has no box primitive at all, so the rungs are faked as stacked
 * `<Bar>`s over a transparent base — and neither the ladder nor the median is
 * anything that construction holds: both are computed from the raw sample
 * before it is drawn. So both are read from the rows, and a rung whose three
 * numbers are not all finite is dropped rather than announced as a quantile
 * the data never computed.
 *
 * A distribution's boxes are one rectangle in each segment `<Bar>`, and no
 * element holds them. Where every segment carries `boxClassName`, each
 * distribution's row of the selector grid names its rectangles, so each stop
 * outlines its own box (see `boxenBoxSelectors`); the row is the
 * distribution's place in the data, which is its place in the chart's.
 * Where a segment has no height, the boxes that cannot be found by their
 * place are left out, with a warning (see `nameableBoxes`).
 * Otherwise no selector is generated, and a chart that wants a highlight
 * passes one as `selectorOverride`.
 */
function buildBoxenLayer(
  data: Record<string, unknown>[],
  chartType: RechartsChartType,
  xKey: string,
  xLabel?: string,
  yLabel?: string,
  orientation?: Orientation,
  boxenConfig?: RechartsAdapterConfig['boxenConfig'],
  selectorOverride?: string,
  chartId?: string,
  panelScope?: string,
): MaidrLayer {
  const { xKey: categoryKey, medianKey, levelsKey, lowerOutliersKey, upperOutliersKey, boxClassName, outlierClassName } = boxenConfig ?? {};

  const points: BoxenPoint[] = [];
  // Where each distribution kept is drawn among the chart's bars.
  const places: number[] = [];
  for (const [place, item] of data.entries()) {
    const median = toOptionalNumber(resolveFieldRef(item, medianKey, 'median'));
    // The median is the middle of the ladder and a navigable position in its
    // own right. A distribution without one has no centre to walk out from.
    if (median === undefined) {
      continue;
    }
    places.push(place);

    const point: BoxenPoint = {
      z: toText(item[categoryKey ?? xKey]) ?? '',
      median,
      levels: toLetterValueLevels(resolveFieldRef(item, levelsKey, 'levels')),
    };
    const lower = toNumberList(lowerOutliersKey === undefined ? undefined : item[lowerOutliersKey]);
    if (lower !== undefined) {
      point.lowerOutliers = lower;
    }
    const upper = toNumberList(upperOutliersKey === undefined ? undefined : item[upperOutliersKey]);
    if (upper !== undefined) {
      point.upperOutliers = upper;
    }
    points.push(point);
  }

  if (points.length === 0) {
    throw new Error(
      `RechartsAdapter: no boxen row carried a median (looked for "${medianKey ?? 'median'}"). `
      + 'A letter-value plot is computed from the raw sample before it is drawn, and the ladder and the median both arrive through the data rather than from the chart',
    );
  }

  const resolved = orientation ?? Orientation.VERTICAL;

  return {
    id: '0',
    type: TraceType.BOXEN,
    selectors: selectorOverride
      ?? (boxClassName === undefined
        ? getRechartsSelector(chartType, undefined, chartId, panelScope)
        : boxenSelectors(boxClassName, outlierClassName, data, points, places, [lowerOutliersKey, upperOutliersKey], chartId, panelScope)),
    orientation: resolved,
    axes: barAxes(xLabel, yLabel, resolved === Orientation.HORIZONTAL),
    data: points,
  };
}

/**
 * A distribution's ladder positions, from the deepest lower quantile up
 * through the median to the deepest upper one: the edges of its boxes, in
 * the order the segments stack them.
 *
 * @param point - One distribution
 * @returns Its positions, lowest first
 */
function ladderPositions(point: BoxenPoint): number[] {
  const outward = [...point.levels].sort((a, b) => a.p - b.p);
  return [
    ...outward.map(level => level.lo),
    point.median,
    ...[...outward].reverse().map(level => level.hi),
  ];
}

/**
 * Which of a boxen's boxes can be named by their place among each segment's
 * rectangles: one row per distribution, one entry per segment.
 *
 * Where two neighbouring positions of a ladder share a value, the segment
 * between them has no height. Recharts 3 draws no element for it, and
 * Recharts 2 an empty one, so the rectangles after it in that segment sit
 * one place earlier in the one and not in the other. Named by place, a
 * distribution took the next one's box there. So the segment of no height
 * is not named, and neither is any later distribution's box in the same
 * segment; every other box is at its place in both. A distribution left a
 * box short is outlined by one of its own boxes at every stop.
 *
 * @param points - The distributions kept
 * @returns The rows, or null when the segments cannot be told apart: the
 *   ladders are of different depths, or a distribution has no box left
 */
function nameableBoxes(points: BoxenPoint[]): boolean[][] | null {
  const ladders = points.map(ladderPositions);
  const segments = ladders[0].length - 1;
  if (ladders.some(ladder => ladder.length - 1 !== segments)) {
    return null;
  }
  const flatBefore = Array.from({ length: segments }, () => false);
  const rows = ladders.map(ladder => Array.from({ length: segments }, (_, segment) => {
    const flat = ladder[segment + 1] === ladder[segment];
    const named = !flat && !flatBefore[segment];
    flatBefore[segment] ||= flat;
    return named;
  }));
  return rows.some(row => !row.includes(true)) ? null : rows;
}

/**
 * A boxen's selectors where its segments carry `boxClassName`: each
 * distribution's boxes, a row of the grid each, or, where a `<Scatter>`
 * carrying `outlierClassName` draws the outliers, each distribution's boxes
 * beside its outliers' points.
 *
 * The points are counted row by row as the builder reads the outliers, so
 * a row's run of them starts past every point the rows before it list.
 *
 * Where a segment has no height, each box is named in its own segment and
 * those that cannot be found by place are left out ({@link nameableBoxes}),
 * with a warning. Where nothing can be named, the boxen has no selector.
 *
 * @param boxClassName - The class name every segment `<Bar>` carries
 * @param outlierClassName - The class name the outliers' `<Scatter>` carries, if any
 * @param data - The chart's rows
 * @param points - The distributions kept
 * @param places - Each distribution's place in them
 * @param outlierKeys - The keys of the lower and the upper outliers
 * @param chartId - When set, scopes the selectors to the chart's article
 * @param panelScope - When set, additionally scopes them to one panel
 * @returns The grid, or one {@link BoxenBoxesSelector} per distribution
 */
function boxenSelectors(
  boxClassName: string,
  outlierClassName: string | undefined,
  data: Record<string, unknown>[],
  points: BoxenPoint[],
  places: number[],
  outlierKeys: (string | undefined)[],
  chartId?: string,
  panelScope?: string,
): (string | null)[][] | BoxenBoxesSelector[] | undefined {
  const flat = points.filter(point => ladderPositions(point).some((value, index, all) => index > 0 && value === all[index - 1]));
  let boxes: (string | null)[][] = boxenBoxSelectors(boxClassName, places, chartId, panelScope);
  if (flat.length > 0) {
    const named = nameableBoxes(points);
    const names = flat.map(point => `"${point.z}"`).join(', ');
    console.warn(
      `[MAIDR Recharts] boxen: ${names} ${flat.length === 1 ? 'has' : 'have'} two ladder positions of one value, `
      + `so a segment has no height and Recharts may draw no rectangle for it. ${
        named === null
          ? 'The boxes are not outlined.'
          : 'Those distributions, and any after them in that segment, are outlined by one of their boxes at every position.'}`,
    );
    if (named === null) {
      return undefined;
    }
    boxes = boxenSegmentBoxSelectors(boxClassName, places, named, chartId, panelScope);
  }
  if (outlierClassName === undefined) {
    return boxes;
  }
  const counts = data.map(item => outlierKeys
    .map(key => (key === undefined ? undefined : toNumberList(item[key]))?.length ?? 0)
    .reduce((sum, count) => sum + count, 0));
  const outliers = boxenOutlierSelectors(outlierClassName, counts, places, chartId, panelScope);
  return boxes.map((row, index) => ({ boxes: row, outliers: outliers[index] }));
}

/**
 * Reads a distribution's ladder, keeping the rungs that are fully numeric.
 *
 * `p` is the TAIL probability, exactly as {@link LetterValueLevel} defines it:
 * 0.25 is the rung spanning the middle half. The order is left alone, since
 * `BoxenTrace` walks the ladder outward from the median whichever way round it
 * arrives.
 *
 * @param value - Whatever the levels key resolved to
 * @returns The rungs the payload carries
 */
function toLetterValueLevels(value: unknown): LetterValueLevel[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const levels: LetterValueLevel[] = [];
  for (const entry of value) {
    if (entry === null || typeof entry !== 'object') {
      continue;
    }
    // A rung is a row of its own, so it is read through the same resolver the
    // top-level fields are: `lo` also answers to `lower`, `low`, `min` or
    // `y0`, exactly as it does in the d3 boxen binder. Reading only the
    // literal three dropped every ladder written any other way, which left a
    // boxen with a median and nothing to walk out to.
    const p = toOptionalNumber(resolveFieldRef(entry, undefined, 'p', TraceType.BOXEN));
    const lo = toOptionalNumber(resolveFieldRef(entry, undefined, 'lo', TraceType.BOXEN));
    const hi = toOptionalNumber(resolveFieldRef(entry, undefined, 'hi', TraceType.BOXEN));
    // A rung is a labelled pair of positions on the distribution. One missing
    // any of its three numbers would be announced as a percentile the sample
    // was never asked for.
    if (p === undefined || lo === undefined || hi === undefined) {
      continue;
    }
    levels.push({ p, lo, hi });
  }
  return levels;
}

/**
 * Reads a list of numbers — a boxen's outliers — or nothing.
 *
 * @param value - Whatever the outlier key resolved to
 * @returns The finite numbers in it, or undefined when there are none
 */
function toNumberList(value: unknown): number[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const numbers = value
    .map(toOptionalNumber)
    .filter((entry): entry is number => entry !== undefined);
  return numbers.length > 0 ? numbers : undefined;
}

/**
 * Builds layers for composed mode (mixed chart types via layers config).
 */
/**
 * The selectors a bar layer takes when its category axis is drawn from the far
 * end, or `null` when the layer should be left exactly as it is.
 *
 * Shared by the simple and composed builders rather than written twice: they
 * emit the same `bar` reading from the same selector, and a rule that lived in
 * one of them would be a rule the other quietly did not have (#1017).
 *
 * Declines, leaving the layer as it was, when:
 * - the axis is not reversed, or the reading is not one mark per category;
 * - the caller supplied the selector, since rebuilding it positionally would
 *   discard what they said and reversing the payload under it would point
 *   their selector at the wrong bars;
 * - the selector is not one {@link reversedBarSelectors} can count, which is
 *   how a multi-series composed layer (whose selector is `undefined`) falls
 *   through.
 *
 * Answers the selectors rather than the payload too, so each caller reverses
 * its own array and keeps its own point type -- the layer builders hand this a
 * union of every payload shape, and narrowing that here would say the rule
 * applies only to the first member of it.
 *
 * @param config - The chart or panel config being read
 * @param maidrType - What the layer is announced as
 * @param selector - The selector resolved for it, if any
 * @param selectorOverride - The caller's own selector, if they gave one
 * @param pointCount - How many marks the layer drew
 * @returns One selector per mark in drawn order, or `null` to change nothing
 */
function reversedBarSelectorsFor(
  config: RechartsAdapterConfig,
  maidrType: TraceType,
  selector: string | undefined,
  selectorOverride: string | undefined,
  pointCount: number,
): string[] | null {
  if (config.categoryAxisReversed !== true
    || maidrType !== TraceType.BAR
    || selectorOverride !== undefined
    || typeof selector !== 'string'
    || pointCount === 0) {
    return null;
  }
  return reversedBarSelectors(selector, pointCount);
}

/**
 * Whether a line-family layer's points run opposite to the order it drew them.
 *
 * A reversed category axis draws the series from its far end while Recharts
 * goes on rendering its dots in data order, so the written order announces
 * the chart as its own mirror image -- every value right, the shape
 * backwards, and with it the stereo pan, the braille line and the direction
 * autoplay sweeps (#1017 measured it; #1031 is the line half).
 *
 * A line has no per-point selector to permute the way a bar does: one class
 * names every dot of the series. `domMapping.pointOrder` is how the layer
 * says its marks run the other way, and `LineTrace` reverses the elements it
 * resolved to pair the two halves back up (#1007).
 *
 * `radar` and `polar_area` are line-shaped payloads drawn around a circle,
 * with no Cartesian category axis to reverse, so they are left out. A
 * caller's own `selectorOverride` is left out too: its resolution order is
 * not this adapter's to promise, and declaring `reverse` over it could
 * invert a pairing that was right.
 *
 * @param config - The chart or panel config being read
 * @param chartType - What the caller declared
 * @param selectorOverride - The caller's own selector, if they gave one
 * @returns True when both halves should be turned round
 */
function reversesLinePoints(
  config: RechartsAdapterConfig,
  chartType: RechartsChartType,
  selectorOverride: string | undefined,
): boolean {
  if (config.categoryAxisReversed !== true || selectorOverride !== undefined) {
    return false;
  }
  return chartType === 'line'
    || chartType === 'step'
    || chartType === 'area'
    || isStackedAreaType(chartType)
    || chartType === 'bump';
}

/**
 * Turn each series of a line-family payload round, leaving the series order.
 *
 * @param data - The layer's `LinePoint[][]`
 * @returns The same series, each read from its far end
 */
function reversedLineSeries(data: LinePoint[][]): LinePoint[][] {
  return data.map(series => [...series].reverse());
}

function buildComposedLayers(config: RechartsAdapterConfig, panelScope?: string): MaidrLayer[] {
  const { data, xKey, xLabel, yLabel, orientation, layers, selectorOverride } = config;

  if (!layers || layers.length === 0) {
    throw new Error('RechartsAdapter: layers array must not be empty in composed mode');
  }
  if (!data) {
    throw new Error('RechartsAdapter: data is required (top-level or per subplot panel)');
  }

  // Count how many layers use each chart type to decide multi-series indexing.
  // Only pass seriesIndex when a chart type appears more than once — a single
  // occurrence is unambiguous and CSS selectors work fine.
  const typeTotals = new Map<RechartsChartType, number>();
  for (const l of layers) {
    typeTotals.set(l.chartType, (typeTotals.get(l.chartType) ?? 0) + 1);
  }
  const typeCounters = new Map<RechartsChartType, number>();

  return layers.map((layerConfig: RechartsLayerConfig, index: number) => {
    const { yKey, chartType, name } = layerConfig;
    const currentIndex = typeCounters.get(chartType) ?? 0;
    typeCounters.set(chartType, currentIndex + 1);

    // Only use seriesIndex when there are multiple layers of the same chart type
    const seriesIndex = (typeTotals.get(chartType) ?? 0) > 1 ? currentIndex : undefined;

    // A composed layer is one series, so the single-series rule applies to it
    // exactly as it does to a simple-mode layer: a stacked/dodged/normalized/
    // diverging bar has nothing to stack against and falls back to BAR, and a
    // stacked area to AREA. Left as declared, `SegmentedTrace` is handed a flat
    // `BarPoint[]` and throws on `row.map` while the figure is activating.
    const maidrType = toLayerTraceType(chartType, false);
    const selector = selectorOverride ?? getRechartsSelector(chartType, seriesIndex, config.id, panelScope);
    const layerData = convertData(chartType, data, xKey, yKey, config);

    // A horizontal bar layer is emitted the way the core reads it — magnitude
    // in `x`, category in `y` — rather than the way the config was written.
    // Declaring the key over the config's arrangement leaves `BarTrace` a
    // category name to pitch and silences the layer (#958).
    const resolvedOrientation = layerOrientation(chartType, orientation);
    const horizontal = resolvedOrientation === Orientation.HORIZONTAL
      && swapsUnderHorizontal(chartType);
    const oriented = horizontal ? swapBarFamilyPoints(layerData) : layerData;

    // A composed chart's `bar` layer is the same reading as a simple one's and
    // turns round on the same terms. A layer sharing its chart type with
    // another has no selector of its own, and falls through untouched.
    const turned = reversedBarSelectorsFor(config, maidrType, selector, selectorOverride, oriented.length);
    const turnedLine = reversesLinePoints(config, chartType, selectorOverride);

    return {
      id: String(index),
      type: maidrType,
      name,
      ...layerOptions(chartType, config, layerConfig.stepDirection),
      // LineTrace expects selectors as string[] (one per series), not a single string
      selectors: turned ?? (isLineType(chartType) ? (selector ? [selector] : undefined) : selector),
      orientation: resolvedOrientation,
      axes: barAxes(
        xLabel,
        yLabel,
        resolvedOrientation === Orientation.HORIZONTAL && swapsLabelsUnderHorizontal(chartType),
      ),
      ...(turnedLine ? REVERSED_POINTS : {}),
      data: turned
        ? [...oriented].reverse()
        : (turnedLine ? reversedLineSeries(oriented as LinePoint[][]) : oriented),
      // A composed chart's scatter layers stay one layer each: they are drawn
      // among bars and lines, and each is named by its own `name`.
      ...(chartType === 'scatter'
        ? scatterExtras(layerData as ScatterPoint[], barAxes(xLabel, yLabel, false), config.scatterConfig)
        : {}),
    } as MaidrLayer;
  });
}

/**
 * Converts Recharts data for a single series into the appropriate MAIDR format.
 *
 * `config` is read only by the types whose payload carries more than a
 * coordinate pair — the flow's node names, the volcano's labels, the
 * interval's bounds — each of which names its fields in its own sub-config.
 */
function convertData(
  chartType: RechartsChartType,
  data: Record<string, unknown>[],
  xKey: string,
  yKey: string,
  config: RechartsAdapterConfig,
): BarPoint[] | ErrorBarPoint[] | FlowPoint[] | ForestPoint[] | HistogramPoint[] | LinePoint[][] | PercentileBandPoint[] | PiePoint[] | PrCurvePoint[][] | ScatterPoint[] | SurvivalPoint[][] | TreemapPoint[] | VolcanoPoint[] | WaterfallPoint[] {
  switch (chartType) {
    // A dot plot and a lollipop carry a bar's data — one category, one
    // magnitude — and differ only in the mark drawn for it. So does a funnel:
    // the retention and the share it is read for are ratios MAIDR derives
    // from the counts, never numbers the adapter hands it.
    case 'bar':
    case 'dot':
    case 'lollipop':
    case 'funnel':
      return convertToBarPoints(data, xKey, yKey);
    // The area, radar and bump families are all read as a line is: one value
    // per sample. What the stacking, the circle and the rank change is how
    // the model announces them, not what the adapter has to emit. A polar area
    // is a radar whose spokes are drawn as wedges, so it lands here too.
    case 'line':
    case 'step':
    case 'area':
    case 'stacked_area':
    case 'normalized_area':
    case 'radar':
    case 'polar_area':
    case 'bump':
      return convertToLinePoints(data, xKey, yKey);
    // A composed chart carries one curve per layer, so it reads the first
    // entry of each per-arm key array.
    case 'survival':
      return [convertToSurvivalRow(data, xKey, yKey, config.survivalConfig, 0)];
    case 'pr_curve':
      return [convertToPrCurveRow(data, xKey, yKey, config.prCurveConfig, 0)];
    case 'percentile_band':
      return convertToPercentileBandPoints(data, xKey, yKey, config.percentileBandConfig);
    case 'scatter':
      return convertToScatterPoints(data, xKey, yKey, config.scatterConfig);
    // Both are scatters read through a threshold, and differ only in what the
    // x axis means — effect size against genomic position.
    case 'volcano':
    case 'manhattan':
      return convertToVolcanoPoints(data, xKey, yKey, config.volcanoConfig);
    case 'error_bar':
      return convertToErrorBarPoints(data, xKey, yKey, config.errorConfig);
    case 'forest':
      return convertToForestPoints(data, xKey, yKey, config.errorConfig, config.forestConfig);
    // Both are the same weighted graph: a `<Sankey>` of links between nodes.
    // Whether the node set repeats at each stage is what tells the two apart,
    // and that is a fact about the data rather than about the payload.
    case 'alluvial':
    case 'sankey':
      return convertToFlowPoints(data, xKey, yKey, config.flowConfig);
    case 'waterfall':
      return convertToWaterfallPoints(data, xKey, yKey, config.waterfallConfig);
    // A treemap, a sunburst and an icicle are the same hierarchy, and differ
    // only in whether it is drawn as nested area, as rings or as bands. A
    // treemap's branch is drawn under its leaves, so the treemap declares the
    // leaves alone; see `convertToTreemapPoints`. A `selectorOverride` names
    // one element per node, as it always has, so every node is declared then.
    case 'treemap':
      return convertToTreemapPoints(data, xKey, yKey, config.selectorOverride !== undefined);
    case 'sunburst':
    case 'icicle':
      return convertToTreemapPoints(data, xKey, yKey);
    case 'pie':
      return convertToPiePoints(data, xKey, yKey);
    // Whole-chart types: their payload describes the figure rather than a
    // series, so there is nothing for them to be a layer OF. Only composed
    // mode reaches this — simple mode routes each to its own builder.
    //
    // The four grid types are here for the same reason: a parallel plot's rows
    // are its observations, a ridgeline's its groups, a hexbin's its lattice
    // rows and a boxen's its ladders — none of them a series of the chart
    // around it.
    case 'gauge':
    case 'gantt':
    case 'dumbbell':
    case 'parallel':
    case 'ridgeline':
    case 'hexbin':
    case 'boxen':
      throw new Error(`RechartsAdapter: chartType "${chartType}" describes a whole chart and cannot be a layer of a composed one`);
    // A histogram layer is a bar layer whose bins carry their own edges, and
    // `HistogramPoint` is what `Histogram` reads them out of. Emitted as plain
    // bar points its every bin announces an undefined range.
    case 'histogram':
      return convertToHistogramPoints(data, xKey, yKey, config.binConfig);
    // One layer of a composed chart is one series, so a bar family that reads
    // a grid has only a flat payload to read. It keeps it, and
    // `toLayerTraceType` announces it as the plain bar it is.
    case 'stacked_bar':
    case 'dodged_bar':
    case 'normalized_bar':
    case 'diverging_bar':
      return convertToBarPoints(data, xKey, yKey);
  }
}

/**
 * Converts data to BarPoint[] format.
 */
function convertToBarPoints(
  data: Record<string, unknown>[],
  xKey: string,
  yKey: string,
): BarPoint[] {
  return data.map(item => ({
    x: item[xKey] as string | number,
    y: toNumber(item[yKey]),
  }));
}

/**
 * Converts data to LinePoint[][] format (single series as 2D array).
 *
 * X-axis values are preserved as their original type (string or number).
 * This avoids coercing category labels (e.g. 'Jan', 'Feb') to 0.
 */
function convertToLinePoints(
  data: Record<string, unknown>[],
  xKey: string,
  yKey: string,
): LinePoint[][] {
  return [
    data.map(item => ({
      x: toLineX(item[xKey]),
      y: toNumber(item[yKey]),
    })),
  ];
}

/**
 * Converts data to PiePoint[] format — a flat array, one entry per slice.
 *
 * `xKey` is the Recharts `<Pie nameKey>` (the slice label) and `yKey` its
 * `dataKey` (the magnitude). `PiePoint.y` is strictly numeric, unlike
 * `BarPoint.y`, because it is also the numerator of the slice's percentage.
 */
function convertToPiePoints(
  data: Record<string, unknown>[],
  xKey: string,
  yKey: string,
): PiePoint[] {
  return data.map(item => ({
    x: item[xKey] as string | number,
    y: toNumber(item[yKey]),
  }));
}

/**
 * Converts data to ScatterPoint[] format.
 */
function convertToScatterPoints(
  data: Record<string, unknown>[],
  xKey: string,
  yKey: string,
  scatterConfig?: ScatterSeriesConfig,
): ScatterPoint[] {
  const { zKey, groupKey, clusterKey } = scatterConfig ?? {};
  return data.map((item) => {
    // A measurement that is missing or not a number leaves the key out: the
    // point is still read, without a third value. Zero would be a reading.
    const z = zKey === undefined ? undefined : item[zKey];
    const group = groupKey === undefined ? undefined : toText(item[groupKey]);
    return {
      x: toNumber(item[xKey]),
      y: toNumber(item[yKey]),
      ...(typeof z === 'number' && Number.isFinite(z) ? { z } : {}),
      ...(group === undefined || group.trim() === '' ? {} : { zGroup: group }),
      ...(clusterKey === undefined ? {} : clusterOf(item[clusterKey])),
    };
  });
}

/**
 * What a scatter layer carries beyond its points: the name of the third
 * quantity they measure, and the legend its groups are listed in.
 *
 * Both are emitted only where a point has one. `zKey` naming a field no row
 * holds a number under draws nothing to announce, and neither does a
 * `groupKey` no row answers.
 *
 * @param points - The layer's points, as {@link convertToScatterPoints} gave them
 * @param axes - The layer's x and y axes
 * @param scatterConfig - The chart's scatter config, if any
 * @param levels - The groups in legend order, when the caller knows it;
 *                 otherwise the order the rows first name them in
 * @returns `axes` with the z axis added and a logarithmic one declared, and `scatterGroups`, each when it applies
 */
function scatterExtras(
  points: ScatterPoint[],
  axes: MaidrLayer['axes'],
  scatterConfig: ScatterSeriesConfig | undefined,
  levels?: string[],
): Pick<MaidrLayer, 'axes' | 'scatterGroups'> {
  const zLabel = scatterConfig?.zLabel ?? scatterConfig?.zKey;
  const measured = zLabel !== undefined && points.some(point => point.z !== undefined);
  const named = levels ?? [...new Set(points.flatMap(point => (point.zGroup === undefined ? [] : [point.zGroup])))];
  return {
    axes: withLogScale(
      measured ? { ...axes, z: { label: zLabel } } : axes,
      { x: scatterConfig?.xScale === 'log', y: scatterConfig?.yScale === 'log' },
    ),
    ...(named.length > 0
      ? {
          scatterGroups: {
            ...(scatterConfig?.groupLabel ? { label: scatterConfig.groupLabel } : {}),
            levels: named,
          },
        }
      : {}),
  };
}

/**
 * Whether a value is one a `<Scatter>` draws a symbol at: a finite number,
 * or a string that reads as one.
 */
function isPlotted(value: unknown): boolean {
  return (typeof value === 'number' && Number.isFinite(value))
    || (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)));
}

/**
 * Joins the layers of a scatter chart of several series into one cloud: every
 * series' points, each carrying its series' name as its group, so the reader
 * gets the whole chart first and a view per series after it.
 *
 * Recharts draws each `<Scatter>` as a group of its own, the groups in the
 * order the elements are declared and each one's symbols in row order. The
 * points are listed the same way, series by series in the order of `yKeys`,
 * so the selector that names every symbol of the chart names the n-th
 * point's as its n-th match. That holds only where every series draws every
 * row, so a chart with a value missing under any series is read and not
 * outlined, as every scatter of several series was before they were joined.
 *
 * Two series under one name would be read as one group, so such a chart
 * keeps its layers.
 *
 * @param layers - One layer per series, in the order of `yKeys`
 * @param names - Each series' legend name
 * @param config - The chart's (or one panel's) config
 * @param panelScope - The panel's scope, in subplot mode
 * @returns The one layer, or `layers` unchanged where they cannot be joined
 */
function joinScatterSeries(
  layers: MaidrLayer[],
  names: string[],
  config: RechartsAdapterConfig,
  panelScope: string | undefined,
): MaidrLayer[] {
  if (layers.length < 2 || new Set(names).size !== names.length || names.some(name => name.trim() === ''))
    return layers;
  const { data = [], yKeys = [], selectorOverride, scatterConfig } = config;
  const points = layers.flatMap((layer, series) =>
    (layer.data as ScatterPoint[]).map(point => ({ ...point, zGroup: names[series] })));
  const everyRowDrawn = data.every(row => yKeys.every(yKey => isPlotted(row?.[yKey])));
  // The `<Scatter>`s the chart declares, where `<MaidrRecharts>` could read
  // them: declared in another order than `yKeys`, the n-th symbol is another
  // series' point, and the outline would sit on a point the reader was not
  // told about. Such a chart is read and not outlined, and says why.
  const declared = config.dotSeries;
  const declaredInOrder = declared === undefined || declared.includes(null)
    || (declared.length === yKeys.length && declared.every((key, series) => key === yKeys[series]));
  if (!declaredInOrder && selectorOverride === undefined) {
    console.warn(
      `[maidr/recharts] The <Scatter> elements are declared as ${JSON.stringify(declared)} and yKeys is `
      + `${JSON.stringify(yKeys)}, so the points are read without an outline. List yKeys in the order the `
      + `<Scatter> elements are declared.`,
    );
  }
  const selector = everyRowDrawn && (declaredInOrder || selectorOverride !== undefined)
    ? selectorOverride ?? getRechartsSelector('scatter', undefined, config.id, panelScope)
    : undefined;
  const { name: _name, selectors: _selectors, scatterGroups: _groups, ...first } = layers[0];
  return [{
    ...first,
    ...(selector ? { selectors: selector } : {}),
    ...scatterExtras(points, first.axes, scatterConfig, names),
    data: points,
  }];
}

/**
 * Converts data to VolcanoPoint[] format — a scatter plus what the point is.
 *
 * On a Manhattan plot `xKey` names the position the chart PLOTS, usually a
 * cumulative genomic offset running across every chromosome, with the
 * chromosome declared as `groupKey`. The core walks the points left to right
 * by `x`, pairs each with its mark in that order and pans it by it, so a
 * per-chromosome position, which starts again at every chromosome, walked the
 * reader back and forth across the genome with the outline on other points.
 */
function convertToVolcanoPoints(
  data: Record<string, unknown>[],
  xKey: string,
  yKey: string,
  volcanoConfig?: RechartsAdapterConfig['volcanoConfig'],
): VolcanoPoint[] {
  const { labelKey, groupKey } = volcanoConfig ?? {};

  return data.map((item) => {
    const point: VolcanoPoint = {
      x: toNumber(item[xKey]),
      y: toNumber(item[yKey]),
    };
    const label = labelKey === undefined ? undefined : toText(item[labelKey]);
    if (label !== undefined) {
      point.label = label;
    }
    const group = groupKey === undefined ? undefined : toText(item[groupKey]);
    if (group !== undefined) {
      point.group = group;
    }
    return point;
  });
}

/**
 * Converts data to ErrorBarPoint[] format.
 */
function convertToErrorBarPoints(
  data: Record<string, unknown>[],
  xKey: string,
  yKey: string,
  errorConfig?: RechartsAdapterConfig['errorConfig'],
): ErrorBarPoint[] {
  return data.map(item => toErrorBarPoint(item, xKey, yKey, errorConfig));
}

/**
 * Converts data to ForestPoint[] format — an interval per study, plus the two
 * things that make the figure a forest plot rather than a row of intervals.
 *
 * Row order is the drawn order, so the pooled summary is wherever the chart
 * puts it: flagged by `pooledKey`, or named by `pooledIndex` for data that
 * carries no flag column.
 */
function convertToForestPoints(
  data: Record<string, unknown>[],
  xKey: string,
  yKey: string,
  errorConfig?: RechartsAdapterConfig['errorConfig'],
  forestConfig?: RechartsAdapterConfig['forestConfig'],
): ForestPoint[] {
  const { weightKey, pooledKey, pooledIndex } = forestConfig ?? {};

  return data.map((item, index) => {
    const point: ForestPoint = toErrorBarPoint(item, xKey, yKey, errorConfig);
    const weight = weightKey === undefined ? undefined : toOptionalNumber(item[weightKey]);
    if (weight !== undefined) {
      point.weight = weight;
    }
    if ((pooledKey !== undefined && Boolean(item[pooledKey])) || index === pooledIndex) {
      point.pooled = true;
    }
    return point;
  });
}

/**
 * Converts one row into an estimate with its interval.
 *
 * The bounds are ABSOLUTE positions on the value axis, while Recharts'
 * `<ErrorBar dataKey>` points at an OFFSET from the estimate, so an offset is
 * resolved against `y` here — `y - lower`, `y + upper`, the same arithmetic
 * `ErrorBar.js` does to place the whiskers. Absolute keys win when both are
 * declared: they need no arithmetic and cannot be misread as offsets.
 *
 * The bounds are independently optional. A one-sided interval is a real
 * chart, and dropping the point for want of its other half would lose the
 * estimate too, so a missing bound is left off rather than defaulted to `y`.
 */
function toErrorBarPoint(
  item: Record<string, unknown>,
  xKey: string,
  yKey: string,
  errorConfig?: RechartsAdapterConfig['errorConfig'],
): EstimatedPoint {
  // `EstimatedPoint` rather than `ErrorBarPoint`: `toNumber` always answers
  // with one, and saying so is what lets a forest row be built from this
  // without an assertion (#1047).
  const y = toNumber(item[yKey]);
  const point: EstimatedPoint = { x: item[xKey] as string | number, y };

  const { errorKey, yMinKey, yMaxKey } = errorConfig ?? {};
  const error = errorKey === undefined ? undefined : item[errorKey];
  // A [lower, upper] pair is an asymmetric interval; a bare number is a
  // symmetric one applied to both sides. Recharts reads the field the same way.
  const [lower, upper] = Array.isArray(error)
    ? [toOptionalNumber(error[0]), toOptionalNumber(error[1])]
    : [toOptionalNumber(error), toOptionalNumber(error)];

  const yMin = yMinKey === undefined
    ? (lower === undefined ? undefined : y - lower)
    : toOptionalNumber(item[yMinKey]);
  const yMax = yMaxKey === undefined
    ? (upper === undefined ? undefined : y + upper)
    : toOptionalNumber(item[yMaxKey]);

  if (yMin !== undefined) {
    point.yMin = yMin;
  }
  if (yMax !== undefined) {
    point.yMax = yMax;
  }
  return point;
}

/**
 * Converts data to one arm of a survival curve.
 *
 * @param data - The Recharts data array
 * @param xKey - Key holding the time
 * @param yKey - Key holding this arm's survival probability
 * @param survivalConfig - Per-arm censoring and confidence band keys
 * @param arm - Which arm this is; indexes the per-arm key arrays
 * @param seriesName - Arm display name, when the figure draws more than one
 * @returns One arm's points, in the order the curve is walked
 */
function convertToSurvivalRow(
  data: Record<string, unknown>[],
  xKey: string,
  yKey: string,
  survivalConfig?: RechartsAdapterConfig['survivalConfig'],
  arm: number = 0,
  seriesName?: string,
): SurvivalPoint[] {
  const censoredKey = survivalConfig?.censoredKeys?.[arm];
  const yMinKey = survivalConfig?.yMinKeys?.[arm];
  const yMaxKey = survivalConfig?.yMaxKeys?.[arm];

  return data.map((item) => {
    const point: SurvivalPoint = {
      x: toLineX(item[xKey]),
      y: toNumber(item[yKey]),
    };
    if (seriesName !== undefined) {
      point.z = seriesName;
    }
    // Only a censored time is marked. An uncensored one says nothing, and a
    // `censored: false` on every ordinary point is a claim the data never made.
    if (censoredKey !== undefined && Boolean(item[censoredKey])) {
      point.censored = true;
    }
    const yMin = yMinKey === undefined ? undefined : toOptionalNumber(item[yMinKey]);
    if (yMin !== undefined) {
      point.yMin = yMin;
    }
    const yMax = yMaxKey === undefined ? undefined : toOptionalNumber(item[yMaxKey]);
    if (yMax !== undefined) {
      point.yMax = yMax;
    }
    return point;
  });
}

/**
 * A rate a precision-recall config declared, when it is one: a fraction from
 * 0 to 1. A percentage is refused rather than rescaled, as the co-located
 * declaration refuses one, because a baseline thirty times above the chart
 * is worse than none.
 *
 * @param value - What the config gave
 * @param field - The config field, for the warning
 * @param curve - Which curve it describes
 * @returns The rate, or undefined
 */
function declaredRate(value: number | undefined, field: string, curve: number): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value === 'number' && value >= 0 && value <= 1) {
    return value;
  }
  console.warn(
    `[MAIDR Recharts] prCurveConfig.${field}[${curve}] is ${String(value)}; `
    + 'expected a number from 0 to 1; ignored.',
  );
  return undefined;
}

/**
 * Converts data to one precision-recall curve.
 *
 * Recall is the x key and precision the y key. The threshold rides on each
 * point from the curve's own key, and the prevalence and average precision on
 * its first point, where the grammar reads them -- for this curve only.
 *
 * @param data - The Recharts data array
 * @param xKey - Key holding the recall
 * @param yKey - Key holding this curve's precision
 * @param prCurveConfig - Per-curve threshold keys and baselines
 * @param curve - Which curve this is; indexes the per-curve arrays
 * @param seriesName - Curve display name, when the figure draws more than one
 * @returns The curve's points; a row without both rates is skipped
 */
function convertToPrCurveRow(
  data: Record<string, unknown>[],
  xKey: string,
  yKey: string,
  prCurveConfig?: RechartsAdapterConfig['prCurveConfig'],
  curve: number = 0,
  seriesName?: string,
): PrCurvePoint[] {
  const thresholdKey = prCurveConfig?.thresholdKeys?.[curve];
  const points: PrCurvePoint[] = [];
  for (const item of data) {
    const x = toOptionalNumber(item[xKey]);
    const y = toOptionalNumber(item[yKey]);
    if (x === undefined || y === undefined) {
      continue;
    }
    const threshold = thresholdKey === undefined ? undefined : toOptionalNumber(item[thresholdKey]);
    points.push({
      x,
      y,
      ...(seriesName !== undefined ? { z: seriesName } : {}),
      ...(threshold !== undefined ? { threshold } : {}),
    });
  }
  const prevalence = declaredRate(prCurveConfig?.prevalence?.[curve], 'prevalence', curve);
  const ap = declaredRate(prCurveConfig?.ap?.[curve], 'ap', curve);
  if (points.length > 0) {
    points[0] = {
      ...points[0],
      ...(prevalence !== undefined ? { prevalence } : {}),
      ...(ap !== undefined ? { ap } : {}),
    };
  }
  return points;
}

/**
 * Converts data to a fan chart: one point per row, carrying the median at
 * level 0.5 and each band's `[low, high]` pair at the levels its config gives.
 *
 * The bands are checked by the shared declaration validator -- fractions,
 * each straddling the median, nesting -- so the config is held to exactly
 * what the co-located `maidr` block is, and says so in the same words. A
 * config that fails reads as the median alone, a truthful smaller reading. A
 * row whose band value is not a two-number pair is a gap in that band.
 *
 * @param data - The Recharts data array
 * @param xKey - Key holding the position
 * @param yKey - Key holding the median
 * @param config - The bands
 * @returns The band's points
 */
function convertToPercentileBandPoints(
  data: Record<string, unknown>[],
  xKey: string,
  yKey: string,
  config?: RechartsAdapterConfig['percentileBandConfig'],
): PercentileBandPoint[] {
  const declared = validateDeclaration(
    config && {
      type: TraceType.PERCENTILE_BAND,
      bands: config.bands.map(band => ({ series: band.dataKey, lower: band.lower, upper: band.upper })),
    },
    { adapter: 'Recharts', seriesRef: 'percentileBandConfig' },
    [TraceType.PERCENTILE_BAND],
  );
  if (config === undefined) {
    console.warn(
      '[MAIDR Recharts] chartType "percentile_band" needs percentileBandConfig naming its bands; '
      + 'reading the median alone.',
    );
  }
  const bands = declared?.bands ?? [];

  return data.flatMap((item) => {
    const median = toOptionalNumber(item[yKey]);
    if (median === undefined) {
      return [];
    }
    const quantiles = [{ level: 0.5, value: median as number | null }];
    for (const band of bands) {
      const pair = item[band.series];
      const [low, high] = Array.isArray(pair) && pair.length === 2
        ? [toOptionalNumber(pair[0]), toOptionalNumber(pair[1])]
        : [undefined, undefined];
      quantiles.push(
        { level: band.lower, value: low ?? null },
        { level: band.upper, value: high ?? null },
      );
    }
    return [{ x: toLineX(item[xKey]), quantiles }];
  });
}

/**
 * Converts data to WaterfallPoint[] format — one step per row, carrying both
 * the contribution it made and the running total it produced.
 *
 * `yKey` names the CONTRIBUTION, which is the number a waterfall's data
 * actually holds; the totals a reader needs are accumulated here, because
 * `WaterfallPoint.start`/`end` are absolute positions on the value axis and
 * a bar that floats has neither of them written down.
 *
 * A step that RESTATES the total rather than changing it — an opening
 * balance, a subtotal, a closing balance — sits on the baseline, so it runs
 * from zero to the total it declares, and the running total continues from
 * there. Such a row need carry no value of its own: a "Closing" row with no
 * number restates what the steps came to, which is the whole point of drawing
 * it.
 */
function convertToWaterfallPoints(
  data: Record<string, unknown>[],
  xKey: string,
  yKey: string,
  waterfallConfig?: RechartsAdapterConfig['waterfallConfig'],
): WaterfallPoint[] {
  const { totalKey, totalIndices, kindKey } = waterfallConfig ?? {};

  let running = 0;
  return data.map((item, index) => {
    const declared = toOptionalNumber(item[yKey]);
    const kindText = kindKey === undefined ? undefined : toText(item[kindKey]);
    const restates = kindText === 'total'
      || (kindKey === undefined
        && ((totalKey !== undefined && Boolean(item[totalKey]))
          || totalIndices?.includes(index) === true));

    const start = restates ? 0 : running;
    const end = restates ? (declared ?? running) : running + (declared ?? 0);
    running = end;

    const delta = end - start;
    let kind: WaterfallKind = delta < 0 ? 'decrease' : 'increase';
    if (restates) {
      kind = 'total';
    } else if (kindText === 'increase' || kindText === 'decrease') {
      kind = kindText;
    }

    return { x: item[xKey] as string | number, start, end, delta, kind };
  });
}

/**
 * Converts nested Recharts hierarchy data to TreemapPoint[] format.
 *
 * `data` here is not the adapter's usual flat rows: `<Treemap>` and
 * `<SunburstChart>` both take a tree of `{ [nameKey], children }` objects, so
 * the tree is flattened depth-first in PRE-ORDER — the order both components
 * draw their nodes in, and therefore the order the highlight selectors resolve
 * in.
 *
 * A node with children gets no `y`. Recharts computes an interior node's value
 * as the sum of its children and ignores any value declared on it
 * (`computeNode` in `Treemap.js`), so passing a declared one through would
 * announce a magnitude the chart did not draw — and MAIDR keeps a declared
 * value in preference to the sum precisely because it trusts the producer.
 *
 * A treemap declares its leaves alone. `<Treemap>` draws a branch's own
 * rectangle first and its children over it, edge to edge, so a branch is seen
 * only as the block of its leaves, and the outline of the branch's rectangle
 * was drawn underneath them, where nobody could see it -- on the top level,
 * where the reader enters. A branch left undeclared is derived from its
 * leaves' paths, with the same name, place among its siblings and total, and
 * is outlined through the leaves drawn over it (`TreemapTrace.highlight`). A
 * sunburst's ring and an icicle's band are drawn where they can be seen, so
 * those declare every node.
 *
 * @param data - The top-level nodes, as the chart itself is given them
 * @param xKey - Key holding a node's name (the `<Treemap nameKey>`)
 * @param yKey - Key holding a leaf's magnitude (the `<Treemap dataKey>`)
 * @param branches - Whether the nodes with children are declared too
 * @returns The nodes, depth-first pre-order, each with its ancestors named
 */
function convertToTreemapPoints(
  data: Record<string, unknown>[],
  xKey: string,
  yKey: string,
  branches = true,
): TreemapPoint[] {
  const points: TreemapPoint[] = [];

  /**
   * Emits one level of the tree, then each node's own children.
   *
   * @param nodes - The siblings at this level
   * @param path - Their ancestors, root first
   */
  function walk(nodes: Record<string, unknown>[], path: (string | number)[]): void {
    for (const node of nodes) {
      const name = (node[xKey] ?? '') as string | number;
      const children = Array.isArray(node.children)
        ? node.children as Record<string, unknown>[]
        : [];

      const point: TreemapPoint = { x: name };
      if (path.length > 0) {
        point.path = [...path];
      }
      const value = children.length > 0 ? undefined : toOptionalNumber(node[yKey]);
      if (value !== undefined) {
        point.y = value;
      }
      if (branches || children.length === 0) {
        points.push(point);
      }

      walk(children, [...path, name]);
    }
  }

  walk(data, []);
  return points;
}

/**
 * Converts data to FlowPoint[] format — one weighted flow per link.
 *
 * The `data` array is the `links` half of what Recharts' `<Sankey>` is given,
 * so `xKey` names the source field and `yKey` the magnitude. Recharts
 * addresses nodes by their index in the `nodes` array, and an index is not
 * something to announce — "flow from 3 to 7" names neither end — so the
 * indices are resolved back to node names whenever `flowConfig.nodes` is
 * declared. Links that already carry names pass through untouched.
 */
function convertToFlowPoints(
  data: Record<string, unknown>[],
  xKey: string,
  yKey: string,
  flowConfig?: RechartsAdapterConfig['flowConfig'],
): FlowPoint[] {
  if (!flowConfig) {
    throw new Error('RechartsAdapter: flowConfig with a targetKey is required when chartType is "alluvial" or "sankey"');
  }

  const { targetKey, nodes, nodeNameKey } = flowConfig;
  return data.map(item => ({
    source: resolveFlowNode(item[xKey], nodes, nodeNameKey),
    target: resolveFlowNode(item[targetKey], nodes, nodeNameKey),
    value: toNumber(item[yKey]),
  }));
}

/**
 * Resolves one end of a flow to the node it names.
 *
 * A numeric end is a position in the `nodes` array, exactly as Recharts reads
 * it. Anything else — a name the links carry themselves — is already the
 * answer, and an index with no node list behind it stays a number rather than
 * becoming a made-up label.
 */
function resolveFlowNode(
  value: unknown,
  nodes?: Record<string, unknown>[],
  nodeNameKey: string = 'name',
): string | number {
  if (typeof value === 'number' && nodes) {
    const name = toText(nodes[value]?.[nodeNameKey]);
    if (name !== undefined) {
      return name;
    }
  }
  if (typeof value === 'number' || typeof value === 'string') {
    return value;
  }
  return String(value);
}

/**
 * Returns true if the chart type produces bar-like visuals that benefit from orientation.
 */
function isBarType(chartType: RechartsChartType): boolean {
  return chartType === 'bar'
    || chartType === 'stacked_bar'
    || chartType === 'dodged_bar'
    || chartType === 'normalized_bar'
    || chartType === 'diverging_bar'
    || chartType === 'dot'
    || chartType === 'lollipop'
    || chartType === 'histogram'
    || chartType === 'gantt'
    || chartType === 'dumbbell';
}

/**
 * A bar-family payload written the way a horizontal layer is read.
 *
 * Only the flat bar payloads reach here — the caller has already established
 * the type is one {@link swapsUnderHorizontal} names, and the segmented
 * builder swaps its own `SegmentedPoint[][]` as it assembles them.
 *
 * A histogram's bin span travels as `xMin`/`xMax`, so those move too:
 * exchanging `x` and `y` alone would leave each bin announcing a value from
 * one axis and a width from the other, which reads as a plausible bar and is
 * not one.
 *
 * @param points - The points as the config's keys produced them
 * @returns The same points with magnitude and category exchanged
 */
function swapBarFamilyPoints<T>(points: T): T {
  if (!Array.isArray(points)) {
    return points;
  }
  return points.map((point: BarPoint | HistogramPoint) => {
    const swapped: BarPoint = { ...point, x: point.y, y: point.x };
    if ('xMin' in point) {
      const bin = point;
      return {
        ...swapped,
        xMin: bin.yMin,
        xMax: bin.yMax,
        yMin: bin.xMin,
        yMax: bin.xMax,
      };
    }
    return swapped;
  }) as T;
}

/**
 * The `axes` block for a layer that may be read horizontally.
 *
 * @param xLabel     - The label the config gave the category axis
 * @param yLabel     - The label the config gave the value axis
 * @param horizontal - Whether the layer is read with its categories down the
 *                     drawn y axis; see {@link swapsLabelsUnderHorizontal}
 * @returns The two axis labels, each under the axis it is drawn on
 */
function barAxes(
  xLabel: string | undefined,
  yLabel: string | undefined,
  horizontal: boolean,
): MaidrLayer['axes'] {
  // `BarTrace.text` announces each value under the label of the axis it sits
  // on, so the labels travel with the payload rather than staying put: an age
  // band left under `xLabel: 'People'` is announced as a count of people.
  return horizontal
    ? { x: { label: yLabel }, y: { label: xLabel } }
    : { x: { label: xLabel }, y: { label: yLabel } };
}

/**
 * Whether a `horz` layer of this type is read with its magnitude in `x`.
 *
 * The bar family swaps its pair under `horz` — see
 * {@link MaidrLayer.orientation}. A gantt and a dumbbell are in `isBarType`
 * above because they are drawn as bars, but each carries its own span fields
 * (`start`/`end`) and reads `orientation` as which way navigation and panning
 * run; neither has a magnitude in `x` to move.
 *
 * A funnel is listed because {@link layerOrientation} makes every funnel
 * horizontal: its count is a width, so it goes in `x` and the stage in `y`.
 *
 * Getting this wrong is not a mislabelling the reader can work around. The
 * magnitude field ends up holding a category name, `toBarValue` answers
 * `NaN`, and `NaN` is how a deliberate gap travels — so every bar of the
 * layer goes silent while the chart still loads, navigates and highlights
 * (#958).
 *
 * @param chartType - The declared Recharts chart type
 * @returns Whether the layer's points must be swapped when horizontal
 */
function swapsUnderHorizontal(chartType: RechartsChartType): boolean {
  return chartType === 'bar'
    || chartType === 'stacked_bar'
    || chartType === 'dodged_bar'
    || chartType === 'normalized_bar'
    || chartType === 'diverging_bar'
    || chartType === 'dot'
    || chartType === 'lollipop'
    || chartType === 'histogram'
    || chartType === 'funnel';
}

/**
 * Whether a `horz` layer of this type has its two axis labels exchanged.
 *
 * `xLabel` names the axis the config's `xKey` is on -- the categories -- and
 * `yLabel` the values, whichever way round the chart is drawn. The core reads
 * `axes.x` and `axes.y` as the axes drawn across and up the page, so a layer
 * read horizontally, its categories down the y axis, names them the other way
 * round from the config.
 *
 * Every type {@link swapsUnderHorizontal} names, whose points move with the
 * labels, and the oriented types whose points stay as written: a gantt's
 * lanes, a dumbbell's pairs, an error bar's and a forest's samples and a
 * boxen's distributions are read from `x` in either orientation, and each of
 * their traces announces them under `axes.y` on a horizontal layer. Left in
 * the config's order, a horizontal gantt announced every task under the name
 * of its time axis ("Day is Discovery, Task is 0 through 6"), and a forest
 * every study under the name of its odds ratio.
 *
 * A line, a scatter and the other types `src/util/orientation.ts` gives no
 * orientation ignore the key, and keep their labels where the config put them.
 *
 * @param chartType - The declared Recharts chart type
 * @returns Whether the layer's axis labels change places when horizontal
 */
function swapsLabelsUnderHorizontal(chartType: RechartsChartType): boolean {
  return swapsUnderHorizontal(chartType)
    || chartType === 'gantt'
    || chartType === 'dumbbell'
    || chartType === 'error_bar'
    || chartType === 'forest'
    || chartType === 'boxen';
}

/**
 * Returns the orientation to emit for a layer of the given chart type.
 *
 * Bar-like layers default to vertical. A pie, a radar and a polar area are
 * never oriented — their marks sit around a circle rather than along an axis —
 * so a config-level `orientation` (meaningful for the other layers of a
 * composed chart) must not leak onto one. Neither is a flow diagram, whose
 * marks run between nodes, a hierarchy, a gauge, or a waterfall, whose steps
 * march one way only. An icicle is a hierarchy however it happens to be drawn:
 * the bars are the layout it was given, not an axis a reader walks.
 *
 * A funnel is always horizontal. Recharts draws a `<Funnel>` one row per
 * stage, down the page, each trapezoid as wide as its count, and has no other
 * layout -- so the count runs across, which is what `HORIZONTAL` says, and a
 * config's `orientation` is not read. Left undeclared, the layer was described
 * as a vertical funnel with its counts on the y axis.
 *
 * A gantt is the one type that defaults the other way. Its bars run left to
 * right, which puts the axis on x and the lanes on y — the `<BarChart
 * layout="vertical">` recipe, and what `GanttTrace` calls horizontal.
 */
function layerOrientation(
  chartType: RechartsChartType,
  orientation?: Orientation,
): Orientation | undefined {
  switch (chartType) {
    case 'funnel':
      return Orientation.HORIZONTAL;
    case 'pie':
    case 'radar':
    case 'polar_area':
    case 'alluvial':
    case 'sankey':
    case 'gauge':
    case 'waterfall':
    case 'treemap':
    case 'sunburst':
    case 'icicle':
      return undefined;
    case 'gantt':
      return orientation ?? Orientation.HORIZONTAL;
    default:
      return orientation ?? (isBarType(chartType) ? Orientation.VERTICAL : undefined);
  }
}

/**
 * Returns true if the chart type maps to a segmented bar MAIDR type.
 *
 * A diverging bar belongs here even though its two sides sit either side of a
 * baseline rather than on top of one another: `DivergingTrace` is a
 * `SegmentedTrace`, so it reads the same `SegmentedPoint[][]` payload, one row
 * per side in the order the sides are DECLARED.
 */
function isSegmentedBarType(chartType: RechartsChartType): boolean {
  return chartType === 'stacked_bar'
    || chartType === 'dodged_bar'
    || chartType === 'normalized_bar'
    || chartType === 'diverging_bar';
}

/**
 * Returns true if the chart type maps to a stacked area MAIDR type.
 */
function isStackedAreaType(chartType: RechartsChartType): boolean {
  return chartType === 'stacked_area'
    || chartType === 'normalized_area';
}

/**
 * Returns true if the chart type maps to a line-like MAIDR type.
 *
 * The whole area family, radar, polar area, bump and survival belong here:
 * every one of them is a `LineTrace` subclass in the model, so each expects
 * `LinePoint[][]` data and `selectors` as a `string[]` rather than a bare
 * string.
 */
function isLineType(chartType: RechartsChartType): boolean {
  return chartType === 'line'
    || chartType === 'step'
    || chartType === 'area'
    || isStackedAreaType(chartType)
    || chartType === 'radar'
    || chartType === 'polar_area'
    || chartType === 'bump'
    || chartType === 'survival'
    || chartType === 'pr_curve';
}

/**
 * Returns the display options a layer of `chartType` carries beyond its data.
 *
 * Every one of these is author knowledge rather than Recharts state: a
 * `<Scatter>` does not know which of its points are significant, and a
 * `<ReferenceLine x={1}>` does not say that 1 is what "no effect" means. So
 * each arrives through the adapter config, and is emitted only when declared —
 * MAIDR substitutes no default for any of them, and a guessed cutoff sorts
 * every point on the figure onto the wrong side silently.
 */
function layerOptions(
  chartType: RechartsChartType,
  config: RechartsAdapterConfig,
  layerStepDirection?: StepDirection,
): Partial<MaidrLayer> {
  switch (chartType) {
    case 'volcano':
    case 'manhattan': {
      const { significance, significanceDirection, effect } = config.volcanoConfig ?? {};
      if (significance === undefined && significanceDirection === undefined && effect === undefined) {
        return {};
      }
      return { thresholdOptions: { significance, significanceDirection, effect } };
    }
    case 'forest': {
      const nullValue = config.forestConfig?.nullValue;
      return nullValue === undefined ? {} : { forestOptions: { nullValue } };
    }
    case 'survival':
      // Only reachable from composed mode; buildSurvivalLayer sets its own.
      return { stepDirection: config.survivalConfig?.stepDirection ?? 'hv' };
    // Read off the chart's `<YAxis reversed>` by `MaidrRecharts`, so Up and
    // Down move to the place drawn above and below even where the core has no
    // highlight to measure the drawing by.
    case 'bump':
      return config.firstPlace === undefined ? {} : { firstPlace: config.firstPlace };
    // Recharts measures a pie's angles counterclockwise from 3 o'clock and
    // sweeps from `startAngle` (0) to `endAngle` (360), so a `<Pie>` left at
    // its defaults runs counterclockwise from the right -- and MAIDR walks a
    // pie clockwise. The layer says where the ring begins in the grammar's
    // terms and which way it goes, and the trace turns the walk round.
    // `endAngle` below `startAngle` is the clockwise recipe (`90` to `-270`).
    case 'pie': {
      const start = config.pieAngles?.startAngle ?? 0;
      const end = config.pieAngles?.endAngle ?? 360;
      return pieGeometry(clockFromCounterclockwiseOf3(start), end < start);
    }
    // A coxcomb is a `<Pie>` too, laid out on the same terms, but a polar
    // area's `startAngle` is where its first spoke points -- the middle of
    // its first wedge -- and the `<Pie>` names that wedge's edge. The wedges
    // are equal, so the middle is half of one wedge's share of the sweep on,
    // a sweep Recharts caps at a full turn.
    case 'polar_area': {
      const start = config.pieAngles?.startAngle ?? 0;
      const end = config.pieAngles?.endAngle ?? 360;
      const sweep = Math.sign(end - start) * Math.min(Math.abs(end - start), 360);
      const wedges = Math.max(config.data?.length ?? 0, 1);
      return pieGeometry(clockFromCounterclockwiseOf3(start + sweep / (2 * wedges)), end < start);
    }
    // A step and an area both carry the convention their riser is drawn with —
    // an area because `AreaTrace` reads `stepDirection` to reconcile the extra
    // vertices a staircase has, a step because `StepTrace` announces it. No
    // default, because a config naming no direction and having no `<Line>` to
    // read one off has not said which way its risers go, and an undeclared
    // direction is the one case `StepTrace` is written to expect. Every curve
    // Recharts draws does have a name — `hv`, `vh` or `mid` — so a default
    // here would be substituting one of them for silence.
    case 'step':
    case 'area':
    case 'stacked_area':
    case 'normalized_area': {
      // A composed chart is where one curve is a staircase and another is not,
      // so the layer's own answer wins over the chart-wide one.
      const direction = layerStepDirection ?? config.stepDirection;
      return direction === undefined ? {} : { stepDirection: direction };
    }
    // Both are a `<Sankey>`, which places its nodes in columns by its own
    // rule, one MAIDR cannot derive from the flows alone.
    case 'alluvial':
    case 'sankey': {
      const columns = sankeyColumns(config);
      return columns === undefined ? {} : { flowOptions: { columns } };
    }
    default:
      return {};
  }
}

/**
 * Whether a link's end names a node by its place in the node list.
 *
 * @param value - The link's source or target
 * @param count - How many nodes the list holds
 * @returns True for an index into the list
 */
function isNodeIndex(value: unknown, count: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < count;
}

/**
 * The columns `<Sankey>` draws a flow's nodes in, left to right.
 *
 * Recharts places a node one column past the furthest node feeding it, as
 * MAIDR does when a layer declares no columns, but under its default
 * `align="justify"` it draws every node nothing flows out of in the last
 * column (`getNodesTree` in Recharts' `Sankey`). Left to derive them, MAIDR
 * read such a node beside the nodes one step from its source, so Left,
 * Right, Up and Down and the stage filters ran against the drawing. The
 * columns are worked out as Recharts works them out, from the links and the
 * node list it is given, and declared (`flowOptions.columns`).
 *
 * Each column lists its nodes in the order of `nodes`, the order `<Sankey
 * sort={false}>` draws them in, top to bottom. Under its default `sort` the
 * layout reorders a column to shorten the ribbons, which nothing knows
 * before it is drawn.
 *
 * Read only with the node list Recharts draws from (`flowConfig.nodes`) and
 * links naming its nodes by their place in it, as `<Sankey>` reads them.
 * Without them, or for a graph that cycles, which `<Sankey>` cannot lay out,
 * no columns are declared and MAIDR derives them. A node no link names is
 * left out, since MAIDR knows a flow's nodes only from its links.
 *
 * @param config - The adapter config, with the links as `data`
 * @returns Node names per column, or `undefined`
 */
function sankeyColumns(config: RechartsAdapterConfig): (string | number)[][] | undefined {
  const { data, xKey, flowConfig } = config;
  const nodes = flowConfig?.nodes;
  if (!data || !flowConfig || !nodes || nodes.length === 0) {
    return undefined;
  }

  const targets: number[][] = nodes.map(() => []);
  const feeding = nodes.map(() => 0);
  const linked = new Set<number>();
  for (const link of data) {
    const source = link[xKey];
    const target = link[flowConfig.targetKey];
    if (!isNodeIndex(source, nodes.length) || !isNodeIndex(target, nodes.length)) {
      return undefined;
    }
    targets[source].push(target);
    feeding[target]++;
    linked.add(source).add(target);
  }

  // A node's depth is its longest distance from a node nothing feeds, taken
  // in topological order; a node left unreached sits on a cycle.
  const depth = nodes.map(() => 0);
  const ready = nodes.map((_, index) => index).filter(index => feeding[index] === 0);
  for (let head = 0; head < ready.length; head++) {
    const at = ready[head];
    for (const target of targets[at]) {
      depth[target] = Math.max(depth[target], depth[at] + 1);
      feeding[target]--;
      if (feeding[target] === 0) {
        ready.push(target);
      }
    }
  }
  if (ready.length < nodes.length) {
    return undefined;
  }

  const deepest = Math.max(...depth);
  if (deepest >= 1 && (flowConfig.align ?? 'justify') === 'justify') {
    targets.forEach((out, index) => {
      if (out.length === 0) {
        depth[index] = deepest;
      }
    });
  }

  const columns: (string | number)[][] = Array.from({ length: deepest + 1 }, () => []);
  nodes.forEach((_, index) => {
    if (linked.has(index)) {
      columns[depth[index]].push(resolveFlowNode(index, nodes, flowConfig.nodeNameKey));
    }
  });
  // A column left empty, every node of it drawn further right, is a gap in
  // the drawing rather than a column to read.
  return columns.filter(column => column.length > 0);
}

/**
 * Returns the MAIDR trace type for a simple-mode layer of `chartType`.
 *
 * A stacked type declared over a single yKey is not stacked at all — there is
 * no second series to stack it against — so it falls back to its unstacked
 * base: BAR for the bar family, AREA for the area family. Left as declared,
 * a stacked bar would be handed a one-row `SegmentedPoint[][]`, and a stacked
 * area would announce a running total equal to its own value and a 100% share
 * at every single point.
 *
 * The same holds for a diverging bar, which has no side to diverge from when
 * only one is declared — and whose balance row would then report every
 * category's own value as the gap between the two sides.
 */
function toLayerTraceType(chartType: RechartsChartType, hasMultipleSeries: boolean): TraceType {
  if (!hasMultipleSeries) {
    if (isSegmentedBarType(chartType)) {
      return TraceType.BAR;
    }
    if (isStackedAreaType(chartType)) {
      return TraceType.AREA;
    }
  }
  return toTraceType(chartType);
}

/**
 * Maps Recharts chart types to MAIDR TraceType enum values.
 */
function toTraceType(chartType: RechartsChartType): TraceType {
  switch (chartType) {
    case 'bar':
      return TraceType.BAR;
    case 'stacked_bar':
      return TraceType.STACKED;
    case 'dodged_bar':
      return TraceType.DODGED;
    case 'normalized_bar':
      return TraceType.NORMALIZED;
    case 'diverging_bar':
      return TraceType.DIVERGING;
    case 'waterfall':
      return TraceType.WATERFALL;
    case 'dumbbell':
      return TraceType.DUMBBELL;
    case 'gantt':
      return TraceType.GANTT;
    case 'gauge':
      return TraceType.GAUGE;
    case 'treemap':
      return TraceType.TREEMAP;
    case 'sunburst':
      return TraceType.SUNBURST;
    case 'icicle':
      return TraceType.ICICLE;
    case 'dot':
      return TraceType.DOT;
    case 'lollipop':
      return TraceType.LOLLIPOP;
    case 'funnel':
      return TraceType.FUNNEL;
    case 'histogram':
      return TraceType.HISTOGRAM;
    case 'line':
      return TraceType.LINE;
    case 'step':
      return TraceType.STEP;
    case 'area':
      return TraceType.AREA;
    case 'stacked_area':
      return TraceType.STACKED_AREA;
    case 'normalized_area':
      return TraceType.NORMALIZED_AREA;
    case 'radar':
      return TraceType.RADAR;
    case 'polar_area':
      return TraceType.POLAR_AREA;
    case 'bump':
      return TraceType.BUMP;
    case 'survival':
      return TraceType.SURVIVAL;
    case 'pr_curve':
      return TraceType.PR_CURVE;
    case 'percentile_band':
      return TraceType.PERCENTILE_BAND;
    case 'scatter':
      return TraceType.SCATTER;
    case 'volcano':
      return TraceType.VOLCANO;
    case 'manhattan':
      return TraceType.MANHATTAN;
    case 'error_bar':
      return TraceType.ERROR_BAR;
    case 'forest':
      return TraceType.FOREST;
    case 'pie':
      return TraceType.PIE;
    case 'alluvial':
      return TraceType.ALLUVIAL;
    case 'sankey':
      return TraceType.SANKEY;
    // `TraceType.PARALLEL` is the string `'parallel_coordinates'`, the way
    // `'scatter'` here is `TraceType.SCATTER === 'point'`: the adapter keeps
    // its own house spelling and maps.
    case 'parallel':
      return TraceType.PARALLEL;
    case 'ridgeline':
      return TraceType.RIDGELINE;
    case 'hexbin':
      return TraceType.HEXBIN;
    case 'boxen':
      return TraceType.BOXEN;
  }
}

/**
 * Converts an x-axis value for LinePoint.
 *
 * LinePoint.x accepts `number | string`, so we preserve the original type.
 * Numbers pass through; strings are kept as-is (avoiding coercion of
 * category labels like 'Jan' to 0).
 */
function toLineX(value: unknown): number | string {
  if (typeof value === 'number')
    return value;
  if (typeof value === 'string')
    return value;
  return 0;
}

/**
 * Converts a value to a number, or to nothing.
 *
 * Unlike {@link toNumber} an absent value stays absent rather than becoming
 * 0, because every caller here feeds an OPTIONAL field: a missing bound, a
 * missing weight. Substituting 0 would draw an interval the chart never had
 * and give a study a weight of none.
 */
function toOptionalNumber(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const num = Number(value);
    return Number.isNaN(num) ? undefined : num;
  }
  return undefined;
}

/**
 * Converts a value to display text, or to nothing.
 *
 * Only strings and numbers become text: a label is something the author wrote
 * down, and `[object Object]` announced as a gene name is worse than silence.
 */
function toText(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return value === '' ? undefined : value;
  }
  if (typeof value === 'number') {
    return String(value);
  }
  return undefined;
}

/**
 * Safely converts a value to a number.
 * Returns 0 for null, undefined, or non-numeric values.
 */
function toNumber(value: unknown): number {
  if (typeof value === 'number')
    return value;
  if (typeof value === 'string') {
    const num = Number(value);
    return Number.isNaN(num) ? 0 : num;
  }
  return 0;
}
