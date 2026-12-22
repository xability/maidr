import type {
  BarPoint,
  HeatmapData,
  LinePoint,
  Maidr,
  MaidrLayer,
  MaidrSubplot,
  ScatterPoint,
  SegmentedPoint,
  TreemapPoint,
} from '@type/grammar';
import type { HeatmapClusterOptions } from '../shared/heatmapClusters';
import type { PercentileBandOption, PercentileBandPlan, ResolvedBandEdges } from '../shared/percentileBandOption';
import type { AxisCategories } from './grid';
import type { ChartBox } from './selectors';
import type {
  EChartsComponentModel,
  EChartsInstance,
  EChartsList,
  EChartsModel,
  EChartsSeriesModel,
} from './types';
import { Orientation, TraceType } from '@type/grammar';
import { legendText, MAX_SCATTER_VIEWS } from '@util/scatterGroup';
import { withHeatmapClusters } from '../shared/heatmapClusters';
import { withLogScale } from '../shared/logScale';
import {
  percentileBandPoints,
  readPercentileBandOptions,
  warnUnreadBand,
  warnUnreadMedian,
} from '../shared/percentileBandOption';
import { nextId } from '../shared/selectorUtil';
import { drawCanvasMarks, inPaintOrder } from './canvas';
import { dimensionOf } from './dimension';
import {
  boxplotLayer,
  candlestickLayer,
  categoriesOf,
  drawnBoxCount,
  drawnCandleCount,
  drawnGridCount,
  GRID_VALUE,
  heatmapLayer,
} from './grid';
import {
  HIERARCHY,
  hierarchyLayer,
  hierarchyNodes,
  OUTLINED_HIERARCHY,
} from './hierarchy';
import {
  drawnBandCount,
  instant,
  PARALLEL,
  parallelLayer,
  THEME_RIVER,
  themeRiverLayer,
} from './multiAxis';
import { drawnGraphMarks, NETWORK, networkLayer, withNodeSelectors } from './network';
import { drawnOutlineCount, RADAR, radarLayer } from './radar';
import { isMarkPaint, markLegends, markPerDatum, markPerSeries } from './selectors';
import { drawnValueCount, SINGLE_VALUE, singleValueLayers } from './single';
import { drawnStepCount, isRangeWaterfall, paintedClear, placeholderWaterfall, restatesTotals, waterfallLayer } from './waterfall';

/** The adapter's name in the `[MAIDR <Adapter>]` warning prefix. */
const ADAPTER = 'ECharts';

/**
 * Options accepted by {@link createMaidrFromEChart}.
 */
export interface EChartsAdapterOptions extends HeatmapClusterOptions {
  /** The figure's id. Defaults to the container's, then to a generated one. */
  id?: string;
  /** The figure's title. Defaults to the chart's own `title.text`. */
  title?: string;
  /**
   * Fan charts drawn on the chart, each read as one `percentile_band` layer.
   *
   * ECharts has no range series: a band is a `line` with `areaStyle` stacked
   * on an invisible `line` holding its lower edge, so the filled area runs
   * between the two. Nothing on either says which quantiles those edges are,
   * so they are stated here: `median` names the median's `line` and each
   * band's `series` the filled series of its stack, both by the series'
   * `name` (or `id`), with the band's two levels as fractions. The band's
   * edges are read from the stack ECharts computed -- the bottom it rests on
   * and the top it reaches -- so they are the values the chart draws.
   *
   * @example
   * percentileBands: [{
   *   median: 'Median',
   *   bands: [{ series: '90% interval', lower: 0.05, upper: 0.95 }],
   * }]
   */
  percentileBands?: PercentileBandOption[];
}

/**
 * The series types that live on a grid.
 *
 * Not the whole of what the adapter reads -- see `READ` below, which is this
 * set together with the single-valued ones. The two are kept apart because
 * they are read by different code: one has axes and positions, the other
 * names and magnitudes.
 */
const CARTESIAN: ReadonlySet<string> = new Set([
  'bar',
  'line',
  'scatter',
  'pictorialBar',
  // Read only when it draws a range on the value axis -- a waterfall; see
  // `waterfall.ts`. Any other shape is left unread.
  'custom',
]);

/**
 * Series that share a name, named instead by the id their author gave each.
 *
 * Superset names a forecast's four series -- the lower and upper bounds, the
 * trend and the observations -- all `SUM(amount)`, and tells them apart only
 * by id: `SUM(amount)__yhat_lower`, `SUM(amount)__yhat_upper`,
 * `SUM(amount)__yhat` and `SUM(amount)` (#1304). Announced by name, a reader
 * moving between them heard the same series four times. Filled by
 * {@link distinguishSharedNames} for the chart being read.
 */
const SHARED_NAMES = new WeakMap<EChartsSeriesModel, string>();

/**
 * Names each series that shares its name with another by its id, when every
 * one of them has an id of its author's and no two ids are the same.
 *
 * @param series - Every series the chart reads
 */
function distinguishSharedNames(series: EChartsSeriesModel[]): void {
  const byName = new Map<string, EChartsSeriesModel[]>();
  for (const seriesModel of series) {
    // Decided afresh on every reading: a chart merged with a new option keeps
    // its series objects, and names that were shared may no longer be.
    SHARED_NAMES.delete(seriesModel);
    const name = text(seriesModel.get('name'));
    if (name) {
      byName.set(name, [...(byName.get(name) ?? []), seriesModel]);
    }
  }
  for (const group of byName.values()) {
    const ids = group.map(seriesModel => text(seriesModel.get('id')));
    const distinct = new Set(ids).size === ids.length
      && ids.every(id => id && !id.includes('\0'));
    if (group.length > 1 && distinct) {
      group.forEach((seriesModel, index) => SHARED_NAMES.set(seriesModel, ids[index]));
    }
  }
}

/** The column names ECharts gives a series written inline. */
const ECHARTS_COLUMNS: ReadonlySet<string> = new Set(['', 'x', 'y', 'value']);

/**
 * The series types read as a bar.
 *
 * `pictorialBar` swaps the rectangle for a repeated symbol and changes
 * nothing else. Measured on echarts 6.1.0, its model reports the same
 * `['x', 'y']` a plain bar does, `getName(i)` gives the same category, and it
 * paints one filled mark per datum in data order -- confirmed by giving each
 * datum its own `itemStyle.color` and reading the fills in document order.
 * So it takes the bar reading whole, highlighting included, and the only
 * thing this set exists for is to say so once rather than in two filters.
 */
const BAR: ReadonlySet<string> = new Set(['bar', 'pictorialBar']);

/**
 * Everything the adapter reads.
 *
 * Every series type this adapter has measured now has a reading, so nothing
 * is refused for want of one. A type outside this set is still refused **by
 * name** rather than mapped onto whichever trace is closest -- an ECharts
 * extension such as `wordCloud` registers its own, and core gains types
 * between releases.
 *
 * Two of the readings carry no outline, for reasons measured off the drawing
 * rather than assumed; `grid.ts`'s footer records both.
 *
 * Exported because `EChartsSeriesType` is the public statement of this set
 * and the two have to agree. They drifted once already: tier 2b added
 * `heatmap` and `candlestick` here and left the union naming six types, so
 * the published type refused a series the adapter reads.
 * `test/adapters/echarts/cartesian.test.ts` now fails if they disagree in
 * either direction.
 */
export const READ: ReadonlySet<string> = new Set([
  ...CARTESIAN,
  ...SINGLE_VALUE,
  ...GRID_VALUE,
  ...HIERARCHY,
  ...NETWORK,
  ...THEME_RIVER,
  ...PARALLEL,
  ...RADAR,
]);

/**
 * The series types that take over the whole chart rather than sit on a grid.
 *
 * A pie, a funnel and a gauge carry one magnitude per named thing; a
 * treemap, sunburst or tree carries a hierarchy; a sankey or graph carries
 * a graph; a themeRiver sits on a `singleAxis`, a parallel on one
 * `parallelAxis` per variable, and a radar on a `radar` component. What they
 * share is that the chart is theirs alone -- none of them sits on the x/y
 * grid.
 */
const OWNS_CHART: ReadonlySet<string> = new Set([
  ...SINGLE_VALUE,
  ...HIERARCHY,
  ...NETWORK,
  ...THEME_RIVER,
  ...PARALLEL,
  ...RADAR,
]);

/**
 * Converts a rendered ECharts instance into a MAIDR figure.
 *
 * Read from the chart's **model** rather than from its geometry:
 * `getModel()` resolves every default the author did not write, so the
 * values, the series names, the axis names and the stacking are all
 * available without measuring a pixel. The drawing is consulted only to
 * locate marks -- see `selectors.ts` for why that is the harder half.
 *
 * @param chart     - The instance returned by `echarts.init`
 * @param container - The element it was rendered into
 * @param options   - Overrides for the figure's id and title
 * @returns The MAIDR figure
 * @throws When no series the adapter reads is present
 */
export function createMaidrFromEChart(
  chart: EChartsInstance,
  container: HTMLElement,
  options: EChartsAdapterOptions = {},
): Maidr {
  if (!container.id) {
    container.id = nextId('maidr-echarts');
  }

  const model = chart.getModel();
  const series: EChartsSeriesModel[] = [];
  model.eachSeries(seriesModel => series.push(seriesModel));

  // A custom series draws whatever its author's code draws, and only one
  // shape of it has a reading; any other is as unread as an unknown type.
  const readable = series.filter(seriesModel => READ.has(seriesModel.subType)
    && (seriesModel.subType !== 'custom' || isRangeWaterfall(seriesModel)));
  if (readable.length === 0) {
    const seen = series.map(seriesModel => seriesModel.subType).join(', ') || 'none';
    throw new Error(
      `Unsupported ECharts series type(s): ${seen}. `
      + `Supported types: ${[...READ].join(', ')}.`,
    );
  }

  // A canvas has no elements to point at, so its marks are drawn from the
  // model into an overlay first; see `canvas.ts`. An SVG chart is untouched.
  drawCanvasMarks(container, readable, categories(model));

  // Set aside before anything is counted: a legend's icons are painted like
  // the marks they stand for (#1315).
  markLegends(container, legendBoxes(chart, model));

  const owning = readable.filter(seriesModel => OWNS_CHART.has(seriesModel.subType));
  const read = owning.length > 0
    // A pie, a funnel, a gauge, a hierarchy and a graph each own the whole
    // chart -- none of them sits on a grid -- so a figure holding one holds
    // nothing else this adapter would stamp, and the two stamping passes
    // never meet. A chart that declares both families anyway is read as the
    // owning half and says so, rather than dropping the other in silence.
    ? readOwning(owning, readable, container, model)
    : buildLayers(
        readable,
        axisNames(model, readable),
        categories(model),
        container,
        readPercentileBandOptions(options.percentileBands, ADAPTER),
      );
  const layers = read.map(layer => layer.type === TraceType.HEATMAP
    ? { ...layer, data: withHeatmapClusters(layer.data as HeatmapData, options) }
    : layer);
  const title = options.title ?? componentText(model, 'title', 'text');
  const subplot: MaidrSubplot = { layers };

  return {
    id: options.id ?? container.id,
    ...(title ? { title } : {}),
    subplots: [[subplot]],
  };
}

/**
 * Where each legend on the chart was drawn, in the chart's pixels.
 *
 * Read from the legend's view, since its model keeps no layout: the view's
 * group holds everything the legend drew -- icons, labels, the pager of a
 * scrolling legend -- and its bounding rect, carried through the group's
 * transform, is the box they sit in. A legend that is hidden draws nothing and
 * has no box; an instance without the view accessor yields none at all, and
 * the chart is counted as it was before.
 *
 * @param chart - The rendered instance
 * @param model - Its model
 * @returns One box per drawn legend
 */
function legendBoxes(chart: EChartsInstance, model: EChartsModel): ChartBox[] {
  if (typeof chart.getViewOfComponentModel !== 'function') {
    return [];
  }

  const boxes: ChartBox[] = [];
  model.eachComponent({ mainType: 'legend' }, (legend) => {
    const group = chart.getViewOfComponentModel?.(legend)?.group;
    if (!group) {
      return;
    }
    const rect = group.getBoundingRect();
    if (!(rect.width > 0 && rect.height > 0)) {
      return;
    }

    const [a, b, c, d, e, f] = group.getComputedTransform?.()
      ?? [1, 0, 0, 1, group.x ?? 0, group.y ?? 0];
    const corners = [
      [rect.x, rect.y],
      [rect.x + rect.width, rect.y],
      [rect.x, rect.y + rect.height],
      [rect.x + rect.width, rect.y + rect.height],
    ].map(([x, y]) => [a * x + c * y + e, b * x + d * y + f]);
    const xs = corners.map(([x]) => x);
    const ys = corners.map(([, y]) => y);
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    boxes.push({
      x: left,
      y: top,
      width: Math.max(...xs) - left,
      height: Math.max(...ys) - top,
    });
  });
  return boxes;
}

/**
 * The layers of a chart whose series own it outright.
 *
 * @param owning    - The series that own the chart
 * @param readable  - Every series the adapter reads, including those
 * @param container - The element the chart was rendered into
 * @param model     - The chart's model, for the axes a themeRiver or a
 *                    parallel is drawn against
 * @returns One or more layers per series
 */
function readOwning(
  owning: EChartsSeriesModel[],
  readable: EChartsSeriesModel[],
  container: HTMLElement,
  model: EChartsModel,
): MaidrLayer[] {
  if (owning.length !== readable.length) {
    const dropped = readable
      .filter(seriesModel => !OWNS_CHART.has(seriesModel.subType))
      .map(seriesModel => seriesModel.subType)
      .join(', ');
    console.warn(
      `[MAIDR] ECharts chart mixes whole-chart and gridded series. `
      + `Reading the whole-chart ones; ignoring: ${dropped}.`,
    );
  }

  // Found in one pass for every series, the way the gridded path does it.
  // `markPerDatum` counts every filled mark in the SVG, so asking it once per
  // series compares one series' count against the whole chart's marks: a
  // nested pie -- two pie series, an inner ring and an outer one -- has both
  // counts disagree and both rings lose their outline. It also unstamps
  // before the count, so a later series with nothing to count would strip the
  // stamps an earlier series' selectors already name.
  // A hierarchy is walked once and its nodes serve both the count and the
  // layer: the walk allocates a point per node, copies the ancestor path at
  // each one and reads every node's and every child's value, so a sunburst of
  // a few thousand nodes paid all of that twice for a number the first walk
  // already had.
  const nodes = owning.map(seriesModel =>
    HIERARCHY.has(seriesModel.subType) ? hierarchyNodes(seriesModel) : undefined);
  // A graph is read before it is counted: only a directed one names its
  // nodes, and so only a directed one has marks this pass can pair.
  const graphs = owning.map(seriesModel =>
    NETWORK.has(seriesModel.subType) ? networkLayer(seriesModel) : undefined);
  const counts = owning.map((seriesModel, index) =>
    graphs[index]?.type === TraceType.DIRECTED_GRAPH
      ? drawnGraphMarks(seriesModel)
      : ownedMarkCount(seriesModel, nodes[index]));
  const marks = markPerDatum(container, counts);
  const eachMarkOf = (index: number): string[] | undefined =>
    counts[index] > 0 ? marks?.points[index] : undefined;
  const wholeSeriesOf = (index: number): string | undefined =>
    counts[index] > 0 ? marks?.series[index] : undefined;

  return owning.flatMap((seriesModel, index) => {
    if (SINGLE_VALUE.has(seriesModel.subType)) {
      return singleValueLayers(seriesModel, eachMarkOf(index), wholeSeriesOf(index));
    }
    if (NETWORK.has(seriesModel.subType)) {
      const layer = graphs[index];
      return layer ? [withNodeSelectors(layer, eachMarkOf(index))] : [];
    }
    if (THEME_RIVER.has(seriesModel.subType)) {
      const layer = themeRiverLayer(seriesModel, model, eachMarkOf(index));
      return layer ? [layer] : [];
    }
    if (PARALLEL.has(seriesModel.subType)) {
      const layer = parallelLayer(seriesModel, model);
      return layer ? [layer] : [];
    }
    if (RADAR.has(seriesModel.subType)) {
      const outlines = markPerSeries(container, drawnOutlineCount(seriesModel));
      const layer = radarLayer(seriesModel, model, outlines);
      return layer ? [layer] : [];
    }
    const layer = hierarchyLayer(seriesModel, nodes[index] ?? [], eachMarkOf(index));
    return layer ? [layer] : [];
  });
}

/**
 * How many per-datum filled marks a whole-chart series drew.
 *
 * Zero says the series has no mark this pass can pair, and every reading that
 * answers zero says so for a measured reason: a gauge draws a track and a
 * progress arc for its one datum, an undirected graph's marks are nodes while
 * its trace walks links (a directed graph is counted by `drawnGraphMarks`
 * before this is asked), a parallel draws no filled per-datum mark at all, and among the hierarchies only a sunburst's marks
 * can be paired -- see `hierarchy.ts` -- so a treemap's leaf-only painting is
 * never mistaken for a count that merely came out wrong.
 *
 * @param seriesModel - The series to ask
 * @param nodes       - Its walked nodes, when it carries a hierarchy
 * @returns The number of marks the drawing should hold for it
 */
function ownedMarkCount(
  seriesModel: EChartsSeriesModel,
  nodes: TreemapPoint[] | undefined,
): number {
  if (SINGLE_VALUE.has(seriesModel.subType)) {
    return drawnValueCount(seriesModel);
  }
  if (THEME_RIVER.has(seriesModel.subType)) {
    return drawnBandCount(seriesModel);
  }
  if (OUTLINED_HIERARCHY.has(seriesModel.subType)) {
    return nodes?.length ?? 0;
  }
  return 0;
}

/**
 * Which way the chart is drawn, and what each axis is called.
 *
 * ECharts has no "horizontal" option: a bar chart is turned on its side by
 * making the **y** axis the categorical one, which is how the model reports
 * it and the only thing that says so. Measured on a horizontal bar, the
 * series' own values come back `[magnitude, categoryIndex]` -- already in
 * axis terms -- so the orientation decides which of the pair is the reading
 * rather than requiring the payload to be turned over afterwards.
 */
interface Axes {
  x: string;
  y: string;
  horizontal: boolean;
  /**
   * Whether the axis the points are positioned along is `type: 'time'`,
   * whose positions ECharts hands over as epoch milliseconds -- see
   * {@link positionOf}.
   */
  dated: boolean;
  /**
   * Whether a time is announced in UTC, which ECharts' `useUTC` decides for
   * the whole chart -- see {@link instant}.
   */
  utc: boolean;
  /** Which of the two axes is `type: 'log'`. */
  log: { x: boolean; y: boolean };
  /** Whether the x axis names categories rather than measuring anything. */
  categoricalX: boolean;
}

function axisNames(model: EChartsModel, series: EChartsSeriesModel[]): Axes {
  const x = firstComponent(model, 'xAxis');
  const y = firstComponent(model, 'yAxis');

  const xType = text(x?.get('type'));
  const yType = text(y?.get('type'));
  // A time axis is a position axis too. Superset turns a time-series bar on
  // its side by exchanging its axes, which leaves `yAxis: {type: 'time'}`
  // against `xAxis: {type: 'value'}` -- measured on Superset 6.1.0, where the
  // bars were read upright with their dates as the magnitude's partner and
  // announced as "1704067200000" (#1304). Only for bars: a line drawn down a
  // time axis on y was read correctly as it was, x against its own name, and
  // turning it would pair each axis's name with the other axis's values.
  const sidewaysTime = yType === 'time'
    && xType !== 'time'
    && xType !== 'category'
    && series.every(seriesModel => BAR.has(seriesModel.subType));
  const horizontal = yType === 'category' || sidewaysTime;

  return {
    x: text(x?.get('name')),
    y: text(y?.get('name')),
    horizontal,
    dated: (horizontal ? yType : xType) === 'time',
    // ECharts' own default is local time; a model that cannot say is read in
    // UTC, which is what both Superset and Metabase ask for.
    utc: model.get ? model.get('useUTC') === true : true,
    log: { x: xType === 'log', y: yType === 'log' },
    categoricalX: xType === 'category',
  };
}

function firstComponent(
  model: EChartsModel,
  mainType: string,
): EChartsComponentModel | undefined {
  let first: EChartsComponentModel | undefined;
  model.eachComponent({ mainType }, (component, index) => {
    if (index === 0) {
      first = component;
    }
  });
  return first;
}

function componentText(model: EChartsModel, mainType: string, key: string): string {
  return text(firstComponent(model, mainType)?.get(key));
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/**
 * One layer per reading, in the order the series were declared.
 *
 * Bar series are gathered rather than emitted one by one: two of them are a
 * dodged* chart and two sharing a `stack` are a *stacked* one, and both are
 * a single layer whose points carry their series name. Scatter series that
 * differ in name alone are gathered too ({@link scatterCloud}). Lines stay
 * one layer each, which is what they are.
 */
function buildLayers(
  series: EChartsSeriesModel[],
  axes: Axes,
  grid: AxisCategories,
  container: HTMLElement,
  plans: PercentileBandPlan[] = [],
): MaidrLayer[] {
  // A series that draws nothing visible is counted -- it draws a mark, however
  // faint -- but not read; see `drawsNothingVisible`.
  const read = series.filter(seriesModel => !drawsNothingVisible(seriesModel));
  distinguishSharedNames(read);
  // A bar that only restates a waterfall's totals is part of the waterfall.
  const waterfalls = read.filter(isRangeWaterfall);
  const bars = read.filter(seriesModel => BAR.has(seriesModel.subType)
    && !restatesTotals(seriesModel, waterfalls, axes.horizontal));
  const others = read.filter(seriesModel => !BAR.has(seriesModel.subType));

  // Every per-datum mark of the chart is painted alike and only its position
  // tells it apart, so they are located once for all of them, in the order
  // the series were declared. A heat cell and a candle body join that pool:
  // both are one filled mark per datum, which is the only thing the count
  // check asks of a series.
  // A boxplot is excluded alongside a line: it paints one path per box, but
  // that path is box AND whiskers together, which no selector shape wants --
  // counting it would spend a slot and shift every later series' marks.
  // A line declared with `areaStyle` is the exception among lines: it fills
  // the band under its curve in the series colour, which is a mark by every
  // test `isFilledMark` applies. Excluded, the band is found among the
  // candidates with nothing to account for it, and the mismatch drops the
  // highlighting of every other series on the chart along with its own.
  // In the order their marks are painted, which is what hands each series
  // its own; see `inPaintOrder`.
  const marked = inPaintOrder(series.filter(seriesModel =>
    seriesModel.subType !== 'line' || fillsBand(seriesModel)));
  const perDatum = markPerDatum(
    container,
    marked.map(seriesModel => drawnMarks(seriesModel, axes, grid)),
  );
  // A bar names each of its marks; a scatter names its series in one string.
  // Not a preference: `ScatterTrace` reads `layer.selectors as string` and
  // `Svg.selectAllElements` guards on `typeof query === 'string'`, so an
  // array there matches nothing and the layer loses its highlighting without
  // saying so -- the failure `Svg.isUsableSelector` was written for (#990).
  const eachMarkOf = (seriesModel: EChartsSeriesModel): string[] | undefined =>
    perDatum?.points[marked.indexOf(seriesModel)];
  const wholeSeriesOf = (seriesModel: EChartsSeriesModel): string | undefined =>
    perDatum?.series[marked.indexOf(seriesModel)];

  const layers: MaidrLayer[] = [];
  // A stack lifted by a transparent placeholder is a waterfall, drawn the way
  // ECharts documents one and Superset draws one; see `waterfall.ts`.
  const stepped = bars.length > 1 && oneStack(bars)
    ? placeholderWaterfall(bars, axes.horizontal, axes.utc, eachMarkOf)
    : undefined;
  const waterfall = stepped
    ? waterfallLayer(stepped.points, '', axes, stepped.selectors)
    : undefined;
  if (waterfall) {
    layers.push(waterfall);
  } else if (bars.length > 0) {
    layers.push(barLayer(bars, axes, eachMarkOf));
  }

  const lines = inPaintOrder(series.filter(seriesModel => seriesModel.subType === 'line'));
  const polylines = markPerSeries(container, lines.length);
  const fans = planFans(plans, read, series, axes);
  const absorbed = new Set(fans.flatMap(fan => fan.absorbed));
  // Scatter series that are one cloud split by a legend are one layer, put
  // where the first of them was declared; see `scatterCloud`.
  const cloud = scatterCloud(
    others.filter(seriesModel => seriesModel.subType === 'scatter'
      && !absorbed.has(seriesModel) && !fans.some(fan => fan.median === seriesModel)),
    axes,
    marked,
    wholeSeriesOf,
  );
  for (const seriesModel of others) {
    const fan = fans.find(one => one.median === seriesModel);
    if (fan) {
      layers.push(fanLayer(fan, axes, polylines?.[lines.indexOf(seriesModel)], eachMarkOf));
      continue;
    }
    if (absorbed.has(seriesModel)) {
      continue;
    }
    if (cloud?.members.includes(seriesModel)) {
      if (cloud.members[0] === seriesModel) {
        layers.push(cloud.layer);
      }
      continue;
    }
    const layer = otherLayer(
      seriesModel,
      axes,
      grid,
      polylines?.[lines.indexOf(seriesModel)],
      eachMarkOf(seriesModel),
      wholeSeriesOf(seriesModel),
    );
    if (layer) {
      layers.push(layer);
    }
  }

  return layers;
}

/**
 * The layer for one non-bar series.
 *
 * @param seriesModel  - The series to read
 * @param axes         - The chart's orientation and axis names
 * @param grid         - The category names of both axes
 * @param polyline     - Its stroked line, when it drew one
 * @param eachMark     - One selector per mark, when they were found
 * @param wholeSeries  - One selector naming the whole series
 * @returns The layer, or `undefined` when the series has no reading
 */
function otherLayer(
  seriesModel: EChartsSeriesModel,
  axes: Axes,
  grid: AxisCategories,
  polyline: string | undefined,
  eachMark: string[] | undefined,
  wholeSeries: string | undefined,
): MaidrLayer | undefined {
  switch (seriesModel.subType) {
    case 'line':
      return lineLayer(seriesModel, axes, polyline);
    case 'heatmap':
      return heatmapLayer(seriesModel, grid, axes, eachMark);
    case 'candlestick':
      return candlestickLayer(seriesModel, axes, eachMark);
    case 'boxplot':
      // Read without an outline; `grid.ts` records what was measured. A
      // category **y** axis is the whole of what says a chart is drawn
      // sideways in ECharts -- the same question `axisNames` already asks for
      // the bar family, and a distribution turned that way is read the same
      // way round a bar is.
      return boxplotLayer(seriesModel, axes, axes.horizontal);
    case 'custom':
      return isRangeWaterfall(seriesModel)
        ? waterfallLayer(seriesModel, authoredName(seriesModel), axes, eachMark)
        : undefined;
    default:
      return scatterLayer(seriesModel, axes, wholeSeries);
  }
}

/**
 * The category names both axes were drawn with.
 *
 * @param model - The chart's model
 * @returns The labels of each axis, empty where the axis carries numbers
 */
function categories(model: EChartsModel): AxisCategories {
  const xAxis = firstComponent(model, 'xAxis');
  const yAxis = firstComponent(model, 'yAxis');
  return {
    x: categoriesOf(xAxis),
    y: categoriesOf(yAxis),
    xInverse: xAxis?.get('inverse') === true,
    yInverse: yAxis?.get('inverse') === true,
  };
}

/**
 * How many marks a series drew, asked the way its own layer asks it.
 *
 * @param seriesModel - The series to read
 * @param axes        - The chart's orientation
 * @param grid        - The category names of both axes
 * @returns The number of marks the drawing should hold for this series
 */
function drawnMarks(
  seriesModel: EChartsSeriesModel,
  axes: Axes,
  grid: AxisCategories,
): number {
  switch (seriesModel.subType) {
    case 'custom':
      // A custom series draws whatever its author's code draws, so only a
      // waterfall's bars -- one per step -- are known to be there.
      return isRangeWaterfall(seriesModel) ? drawnStepCount(seriesModel) : 0;
    case 'boxplot':
      // One path per box, whiskers and all -- which no selector shape wants,
      // so it is counted and never named. ECharts paints it white by default,
      // which the mark filter sets aside as furniture; Metabase paints it in
      // the series colour, and uncounted, its boxes put a chart's other marks
      // one place off each (#1304).
      return isMarkPaint(seriesStyle(seriesModel)) ? drawnBoxCount(seriesModel, axes.horizontal) : 0;
    case 'heatmap':
      return drawnGridCount(seriesModel, grid);
    case 'candlestick':
      return drawnCandleCount(seriesModel);
    case 'line':
      // One band for the whole series rather than one mark per sample, and
      // only when the series fills one -- the same count `markPerSeries`
      // asks of the stroked curve above it.
      return fillsBand(seriesModel) ? 1 : 0;
    default:
      return drawnCount(seriesModel, axes.horizontal);
  }
}

/**
 * Whether a series draws nothing a reader could see.
 *
 * Both tools add series that are not data of their own, measured:
 *
 * - Metabase draws a stacked bar's totals and a waterfall's labels as series
 *   declared `silent: true` with `symbolSize: 0` -- a bar holding `5e-324`
 *   stacked on the real ones, and a scatter;
 * - Superset draws a forecast's lower bound as a line with
 *   `lineStyle.opacity: 0` and no band, and a stream graph's `baseline` as a
 *   line whose band is `opacity: 0` too.
 *
 * Read, they were announced as segments of a stack, points of a chart, and
 * the first series a reader landed on -- an invisible one (#1304). They still
 * draw a mark each, so they are counted with the others and only left
 * unread. A Superset area hides its line too, but keeps its band.
 *
 * @param seriesModel - The series to test
 * @returns True when it neither answers the mouse nor shows anything
 */
function drawsNothingVisible(seriesModel: EChartsSeriesModel): boolean {
  if (seriesModel.get('silent') === true && seriesModel.get('symbolSize') === 0) {
    return true;
  }
  if (seriesModel.subType !== 'line') {
    return false;
  }
  const area = seriesModel.get('areaStyle');
  return opacityOf(seriesModel.get('lineStyle')) === 0
    && (!area || opacityOf(area) === 0);
}

/**
 * The opacity a style option sets, when it sets one.
 *
 * @param style - A `lineStyle`, `areaStyle` or `itemStyle` option
 * @returns The opacity, or `undefined`
 */
function opacityOf(style: unknown): number | undefined {
  const opacity = typeof style === 'object' && style !== null
    ? (style as { opacity?: unknown }).opacity
    : undefined;
  return typeof opacity === 'number' ? opacity : undefined;
}

/**
 * The fill ECharts resolved for a whole series, or the empty string.
 *
 * @param seriesModel - The series
 * @returns Its fill
 */
function seriesStyle(seriesModel: EChartsSeriesModel): string {
  const style = seriesModel.getData().getVisual?.('style');
  const fill = typeof style === 'object' && style !== null ? (style as { fill?: unknown }).fill : undefined;
  return typeof fill === 'string' ? fill : '';
}

/**
 * Whether a line series fills the band under its curve.
 *
 * `areaStyle` is what fills it, so it is what makes the chart an area chart
 * rather than a line one -- read off the resolved option so an author cannot
 * mislabel one as the other. The band is also a filled mark, which is why
 * the count asks the same question the reading does.
 *
 * @param seriesModel - The series to read
 * @returns True when the series paints a band
 */
function fillsBand(seriesModel: EChartsSeriesModel): boolean {
  return Boolean(seriesModel.get('areaStyle'));
}

/**
 * How many marks a series actually drew.
 *
 * A datum with no value draws nothing -- measured, a three-category bar with
 * one `null` puts **two** rects on the page -- so counting the data list
 * would make every count check fail on a chart with a gap, and drop the
 * highlighting with it (#1002).
 *
 * Asked through {@link drewMark} rather than inline, so that the count and
 * the layer that reads the same series agree on which data drew. They did
 * not: this counted a scatter datum whose magnitude was a number, while
 * `scatterLayer` emits a point only when **both** coordinates are, so a
 * series with one such datum would stamp a mark no point stood for.
 */
function drawnCount(seriesModel: EChartsSeriesModel, horizontal: boolean): number {
  const data = seriesModel.getData();
  let drawn = 0;
  for (let index = 0; index < data.count(); index++) {
    if (drewMark(seriesModel.subType, data, index, horizontal)) {
      drawn += 1;
    }
  }
  return drawn;
}

/**
 * Whether one datum put a mark on the page, asked the way its layer asks it.
 *
 * @param subType    - The series type, which decides the question
 * @param data       - The series' data list
 * @param index      - Which datum to ask about
 * @param horizontal - Whether the chart's category axis is `y`
 * @returns True when the datum drew
 */
function drewMark(
  subType: string,
  data: EChartsList,
  index: number,
  horizontal: boolean,
): boolean {
  if (subType === 'scatter') {
    return placed(data, index) !== undefined;
  }
  // A bar painted clear -- a waterfall's placeholder lifting the next one --
  // draws nothing the mark filter counts.
  return measured(magnitudeOf(data, index, horizontal)) && !paintedClear(data, index);
}

/**
 * A scatter point's coordinates, when it has both.
 *
 * @param data  - The series' data list
 * @param index - Which datum to read
 * @returns The pair, or `undefined` when either coordinate is not a number
 */
function placed(
  data: EChartsList,
  index: number,
): { x: number; y: number } | undefined {
  const x = data.get(dimensionOf(data, 'x', 0), index);
  const y = data.get(dimensionOf(data, 'y', 1), index);
  // Finite, not merely numbers: ECharts stores a datum written `null` as
  // `NaN`, and Superset writes a forecast's observations that way for every
  // period still to come -- six points drawn nowhere were read as points and
  // counted as marks, and the chart lost its highlighting (#1304).
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) {
    return undefined;
  }
  return { x, y };
}

function measured(value: number | null): value is number {
  return value !== null && Number.isFinite(value);
}

/** The dimension a cartesian series' reading lives on. */
function magnitudeOf(
  data: EChartsList,
  index: number,
  horizontal: boolean,
): number | null {
  const dimension = horizontal
    ? dimensionOf(data, 'x', 0)
    : dimensionOf(data, 'y', 1);
  const value = data.get(dimension, index);

  return typeof value === 'number' ? value : null;
}

/**
 * What a point sits at.
 *
 * `getName` answers on a category axis and returns the empty string on a
 * value axis, so an empty name is "this axis carries numbers" rather than
 * "this point is unnamed" -- and the position is then the coordinate itself.
 *
 * @param data  - The series' data list
 * @param index - Which datum
 * @param axes  - The chart's axes, for which coordinate is the position and
 *                whether it is a time
 * @returns The category, the date, or the coordinate
 */
function positionOf(
  data: EChartsList,
  index: number,
  axes: Axes,
): string | number {
  const name = data.getName(index);
  if (name) {
    return name;
  }

  // No category name, so the position is a coordinate: x on an upright
  // chart, and y on one turned sideways, which without a category axis only
  // a time axis on y does -- see `axisNames`.
  const value = axes.horizontal
    ? data.get(dimensionOf(data, 'y', 1), index)
    : data.get(dimensionOf(data, 'x', 0), index);
  if (typeof value !== 'number') {
    return index;
  }

  // A time axis positions a point at epoch milliseconds, which announced raw
  // is "1577836800000". Superset draws every time series on one, and so does
  // Metabase for a date column (#1304) -- the reading a theme river's time
  // axis already gets.
  return axes.dated ? instant(value, true, axes.utc) : value;
}

/**
 * The series' name, when the author wrote one.
 *
 * `seriesModel.name` is always resolved -- ECharts invents one for a series
 * declared without a name -- so emitting it would name a layer after an
 * internal counter. The **option** is the thing that says whether an author
 * wrote anything: measured, `get('name')` is `undefined` on the same series
 * whose `.name` had already become an invented string.
 *
 * A series with no name but an `id` the author gave it is named by that.
 * Metabase names none of its series -- its legend is its own HTML -- and
 * identifies each by an id that carries what the legend says, such as
 * `43:CNT:Widget` for the Widget segment of a stacked bar; without it every
 * segment was announced as "Series 1", "Series 2", … and a reader could not
 * tell which was which (#1304). The id ECharts invents for a series given
 * none begins with a NUL character (`'\0series\0…'`), so it is never taken
 * for the author's.
 */
function authoredName(seriesModel: EChartsSeriesModel): string {
  const shared = SHARED_NAMES.get(seriesModel);
  if (shared) {
    return shared;
  }
  const name = text(seriesModel.get('name'));
  if (name) {
    return name;
  }
  const id = text(seriesModel.get('id'));
  if (id && !id.includes('\0')) {
    return id;
  }
  // Neither: a series fed from a dataset is still named by the column it
  // draws. Metabase adds a trend line as exactly that -- no name, no id, and
  // its values in a column called `57:count_trend` -- and unnamed, it was read
  // as a second, anonymous series of data. A column ECharts named itself
  // (`y`, `value`, or one with a NUL in it) names nothing.
  const column = seriesModel.getData().mapDimension?.('y') ?? '';
  return column.includes('\0') || ECHARTS_COLUMNS.has(column) ? '' : column;
}

/**
 * The axis titles a layer is announced with.
 *
 * An axis the chart gave no title is announced as "X" or "Y", and Superset
 * gives none by default: every time series read "X is 2024-01-01, Y is
 * 989.44" (#1304). A layer that is one series measures one thing, and its
 * name says what -- `SUM(amount)` -- so an untitled value axis takes it.
 * Only the value axis: the position axis is the same for every series on the
 * chart, and a name would describe none of its positions.
 *
 * @param axes     - The chart's axes
 * @param measures - What the layer's one series measures, when it is one
 * @returns The layer's axis titles
 */
function axisConfig(axes: Axes, measures = ''): MaidrLayer['axes'] {
  const x = axes.x || (axes.horizontal ? measures : '');
  const y = axes.y || (axes.horizontal ? '' : measures);
  return {
    x: { label: x || undefined },
    y: { label: y || undefined },
  };
}

function barLayer(
  bars: EChartsSeriesModel[],
  axes: Axes,
  selectorFor: (seriesModel: EChartsSeriesModel) => string[] | undefined,
): MaidrLayer {
  const orientation = axes.horizontal ? Orientation.HORIZONTAL : Orientation.VERTICAL;
  const selectors = bars.map(selectorFor);
  const named = selectors.every((list): list is string[] => list !== undefined)
    ? selectors
    : undefined;

  // One bar series is a plain bar chart; several are segmented, and `stack`
  // is the one thing that says which kind.
  if (bars.length === 1) {
    const data = bars[0].getData();
    const points: BarPoint[] = [];
    for (let index = 0; index < data.count(); index++) {
      const value = magnitudeOf(data, index, axes.horizontal);
      if (!measured(value)) {
        continue;
      }
      const position = positionOf(data, index, axes);
      points.push(
        axes.horizontal ? { x: value, y: position } : { x: position, y: value },
      );
    }

    const name = authoredName(bars[0]);

    return {
      id: nextId('layer'),
      type: TraceType.BAR,
      orientation,
      ...(name ? { name } : {}),
      // One row, flattened: `AbstractBarPlot`'s array branch takes a list of
      // marks and declines a nested one outright.
      ...(named ? { selectors: named[0] } : {}),
      axes: axisConfig(axes, name),
      data: points,
    };
  }

  const stacked = oneStack(bars);
  // A gap keeps its column rather than being dropped from the row.
  // `SegmentedTrace` pairs the series by column index -- its summary row reads
  // `barValues.map(row => row[i])` and takes the category off `points[0][i]`
  // -- so a row one short puts every later category against another series'
  // value, announces a total no bar on the page adds up to, and drops the last
  // category from the summary altogether.
  //
  // The magnitude is `NaN` and never `0`: a zero sounds like a real low
  // reading, can be reached as the row's minimum and pulls the range every
  // other bar's pitch is scaled against, which is what `isMeasured` keeps a
  // gap out of (#1002).
  const rows = bars.map((seriesModel, order) => {
    const list = seriesModel.getData();
    const fill = authoredName(seriesModel) || `Series ${order + 1}`;
    const points: SegmentedPoint[] = [];
    const drew: boolean[] = [];
    for (let index = 0; index < list.count(); index++) {
      const value = magnitudeOf(list, index, axes.horizontal);
      const magnitude = measured(value) ? value : Number.NaN;
      const position = positionOf(list, index, axes);
      points.push(
        axes.horizontal
          ? { x: magnitude, y: position, z: fill }
          : { x: position, y: magnitude, z: fill },
      );
      drew.push(measured(value));
    }
    return { points, drew };
  });

  return {
    id: nextId('layer'),
    type: stacked ? TraceType.STACKED : TraceType.DODGED,
    orientation,
    // A row per series, not one flat list. `SegmentedTrace` routes an array
    // to `mapGridToSvgElements`, which wants a row per series and declines a
    // flat one -- for the reason it gives itself, that a flat list says which
    // bars there are but not which cell each one is in. A cell the chart drew
    // nothing at names no element, which the grid says with a `null` and the
    // trace stands in for -- and which is why the row has to be as long as the
    // series rather than as long as the marks.
    ...(named
      ? { selectors: named.map((marks, order) => paired(marks, rows[order].drew)) }
      : {}),
    axes: axisConfig(axes),
    data: rows.map(row => row.points),
  };
}

/**
 * Whether every bar series is stacked, and stacked on the same pile.
 *
 * ECharts stacks the series that share a `stack` name and draws the rest
 * beside them, so a chart is only a stacked bar chart when they all name the
 * same one. Two names is grouped stacks -- `'a', 'a', 'b', 'b'` is two stacks
 * side by side, which ECharts draws routinely -- and a stacked series next to
 * a plain one is a mixed chart. Calling either a stack tells the reader the
 * bars sit on top of one another when they do not.
 *
 * @param bars - The chart's bar series
 * @returns True when they are all in one stack
 */
function oneStack(bars: EChartsSeriesModel[]): boolean {
  const first = text(bars[0]?.get('stack'));
  if (!first) {
    return false;
  }
  return bars.every(seriesModel => text(seriesModel.get('stack')) === first);
}

/**
 * One selector per cell of a series, `null` where it drew no mark.
 *
 * @param marks - The selectors of the marks the series drew, in order
 * @param drew  - Whether each cell of the series drew one
 * @returns One entry per cell
 */
function paired(marks: string[], drew: boolean[]): (string | null)[] {
  let mark = 0;
  return drew.map(drawn => (drawn ? marks[mark++] ?? null : null));
}

/**
 * Whether a line draws a precision-recall curve: recall along x, precision
 * up y, every point a fraction of one.
 *
 * ECharts has no such series -- a curve redrawn in ECharts is a `line` over
 * two value axes -- so the axes are the only thing that says so, as they are
 * in the Vega-Lite reading of the same chart: the x axis named exactly
 * `recall` and the y axis `precision`, case aside, on a value axis that is
 * neither categorical nor dated, and every point a number from 0 to 1 on both.
 * Anything less keeps the line reading, which is never wrong about a line.
 *
 * @param points - The line's points
 * @param axes - The chart's axis names and kinds
 * @returns True for a precision-recall curve
 */
function drawsPrCurve(points: LinePoint[], axes: Axes): boolean {
  const named = (label: string | undefined, rate: string): boolean =>
    typeof label === 'string' && label.trim().toLowerCase() === rate;
  if (axes.horizontal || axes.categoricalX || axes.dated
    || !named(axes.x, 'recall') || !named(axes.y, 'precision')) {
    return false;
  }
  const isRate = (value: unknown): boolean =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
  return points.length > 0 && points.every(point => isRate(point.x) && isRate(point.y));
}

/** One declared fan chart, resolved to the series that draw it. */
interface Fan {
  plan: PercentileBandPlan;
  /** The median's line. */
  median: EChartsSeriesModel;
  /** The bands that could be read, outermost first. */
  bands: { lower: number; upper: number; series: EChartsSeriesModel }[];
  /** Every series the layer stands for, which become no layer of their own. */
  absorbed: EChartsSeriesModel[];
}

/**
 * Whether a series is the one an option names: by its `name`, or its `id`.
 *
 * @param seriesModel - The series
 * @param name - The name the author wrote
 * @returns True when the series answers to it
 */
function answersTo(seriesModel: EChartsSeriesModel, name: string): boolean {
  return text(seriesModel.get('name')) === name || text(seriesModel.get('id')) === name;
}

/**
 * The series a stacked series rests on, when ECharts stacked it on one.
 *
 * @param seriesModel - The series
 * @returns The series below it, or undefined
 */
function stackedOn(seriesModel: EChartsSeriesModel): EChartsSeriesModel | undefined {
  const below = seriesModel.getData().getCalculationInfo?.('stackedOnSeries');
  return typeof below === 'object' && below !== null ? below as EChartsSeriesModel : undefined;
}

/**
 * Resolves each declared fan chart to its series.
 *
 * The median has to be a drawn `line`; each band a `line` with `areaStyle`
 * stacked on another series, since that stack is what draws the area between
 * two edges. A band naming nothing, drawing no area, resting on nothing, or
 * already read by another fan is reported and left out; a fan whose median
 * cannot be read is reported and its series are read as they were.
 *
 * @param plans - The validated options
 * @param read - The series the chart reads
 * @param all - Every series, the invisible ones included
 * @param axes - The chart's axes
 * @returns The fans that can be read
 */
function planFans(
  plans: PercentileBandPlan[],
  read: EChartsSeriesModel[],
  all: EChartsSeriesModel[],
  axes: Axes,
): Fan[] {
  const used = new Set<EChartsSeriesModel>();
  const fans: Fan[] = [];
  for (const plan of plans) {
    const median = read.find(seriesModel => answersTo(seriesModel, plan.median));
    if (!median || median.subType !== 'line' || fillsBand(median)) {
      warnUnreadMedian(ADAPTER, plan, median ? 'is not drawn as a line without an area' : 'this chart does not draw');
      continue;
    }
    if (axes.horizontal) {
      warnUnreadMedian(ADAPTER, plan, 'is drawn on a chart turned on its side, which this reading does not cover');
      continue;
    }
    if (used.has(median)) {
      warnUnreadMedian(ADAPTER, plan, 'another fan chart already reads');
      continue;
    }
    used.add(median);
    const absorbed = [median];
    const bands: Fan['bands'] = [];
    for (const band of plan.bands) {
      const found = all.find(seriesModel => seriesModel !== median && answersTo(seriesModel, band.series));
      const base = found && stackedOn(found);
      if (!found) {
        warnUnreadBand(ADAPTER, plan, band.series, 'this chart does not draw');
      } else if (found.subType !== 'line' || !fillsBand(found)) {
        warnUnreadBand(ADAPTER, plan, band.series, 'is not a line drawn with areaStyle');
      } else if (!base) {
        warnUnreadBand(ADAPTER, plan, band.series, 'is stacked on no other series, so its area runs down to the axis rather than between two edges');
      } else if (used.has(found)) {
        warnUnreadBand(ADAPTER, plan, band.series, 'another band or median already reads');
      } else {
        used.add(found);
        absorbed.push(found);
        // The series the band rests on draws its lower edge, and is the band
        // rather than a line of its own -- as is anything under it.
        for (let below: EChartsSeriesModel | undefined = base; below; below = stackedOn(below)) {
          if (!used.has(below)) {
            used.add(below);
            absorbed.push(below);
          }
        }
        bands.push({ lower: band.lower, upper: band.upper, series: found });
      }
    }
    fans.push({ plan, median, bands, absorbed });
  }
  return fans;
}

/**
 * One band's edges by position: the bottom of the stacked area and its top,
 * as ECharts computed them for drawing.
 *
 * A position where either edge is not a finite number -- a gap in the data,
 * or a sign the default `stackStrategy: 'samesign'` would not stack -- draws
 * no band between two edges, and is a gap.
 *
 * @param seriesModel - The band's filled series
 * @param axes - The chart's axes
 * @returns Each position's two edges
 */
function bandEdges(
  seriesModel: EChartsSeriesModel,
  axes: Axes,
): Map<string | number, readonly [number | null, number | null]> {
  const data = seriesModel.getData();
  const top = data.getCalculationInfo?.('stackResultDimension');
  const bottom = data.getCalculationInfo?.('stackedOverDimension');
  const edges = new Map<string | number, readonly [number | null, number | null]>();
  if (typeof top !== 'string' || typeof bottom !== 'string') {
    return edges;
  }
  for (let index = 0; index < data.count(); index++) {
    const low = data.get(bottom, index);
    const high = data.get(top, index);
    const usable = typeof low === 'number' && Number.isFinite(low)
      && typeof high === 'number' && Number.isFinite(high);
    edges.set(positionOf(data, index, axes), usable ? [low, high] : [null, null]);
  }
  return edges;
}

/**
 * A declared fan chart as one `percentile_band` layer.
 *
 * Highlighted as the trace outlines a fan: one selector per band, outermost
 * first -- the band's stamped area -- then the median's line. Emitted only
 * when every one of them was found.
 *
 * @param fan - The fan chart
 * @param axes - The chart's axes
 * @param polyline - The median's stroked line, when it was found
 * @param eachMarkOf - Each series' stamped marks
 * @returns The layer
 */
function fanLayer(
  fan: Fan,
  axes: Axes,
  polyline: string | undefined,
  eachMarkOf: (seriesModel: EChartsSeriesModel) => string[] | undefined,
): MaidrLayer {
  const data = fan.median.getData();
  const medians: { x: string | number; value: number | null }[] = [];
  for (let index = 0; index < data.count(); index++) {
    const value = magnitudeOf(data, index, axes.horizontal);
    medians.push({ x: positionOf(data, index, axes), value: measured(value) ? value : null });
  }
  const bands: ResolvedBandEdges[] = fan.bands.map((band) => {
    const edges = bandEdges(band.series, axes);
    return { lower: band.lower, upper: band.upper, edgesAt: position => edges.get(medians[position].x) };
  });

  const areas = fan.bands.map(band => eachMarkOf(band.series));
  const selectors = polyline && areas.every(marks => marks?.length === 1)
    ? [...areas.map(marks => (marks as string[])[0]), polyline]
    : undefined;
  // The median series' name says which layer this is, as a line's own name
  // does; it is not the chart's title, which a layer `title` would be read as.
  const name = fan.plan.name ?? authoredName(fan.median);

  return {
    id: nextId('layer'),
    type: TraceType.PERCENTILE_BAND,
    ...(fan.plan.title ? { title: fan.plan.title } : {}),
    ...(name ? { name } : {}),
    ...(selectors ? { selectors } : {}),
    axes: axisConfig(axes),
    data: percentileBandPoints(medians, bands),
  };
}

function lineLayer(
  seriesModel: EChartsSeriesModel,
  axes: Axes,
  selector: string | undefined,
): MaidrLayer {
  const data = seriesModel.getData();
  const points: LinePoint[] = [];
  for (let index = 0; index < data.count(); index++) {
    const value = magnitudeOf(data, index, axes.horizontal);
    points.push({
      x: positionOf(data, index, axes),
      // Positioned but not measured, which `LinePoint` can say and
      // `BarPoint` cannot: the gap keeps the samples either side of it in
      // their places instead of closing over it, and it is not a zero (#925).
      y: measured(value) ? value : null,
    });
  }

  const area = fillsBand(seriesModel);
  const step = seriesModel.get('step');
  const name = authoredName(seriesModel);
  const prCurve = !area && drawsPrCurve(points, axes);

  return {
    id: nextId('layer'),
    type: area ? TraceType.AREA : prCurve ? TraceType.PR_CURVE : TraceType.LINE,
    ...(name ? { name } : {}),
    ...(selector ? { selectors: selector } : {}),
    // A staircase holds its value across the interval and then jumps, which
    // the trace reads from `stepDirection` -- ECharts spells the same choices
    // `'start'`, `'middle'` and `'end'`.
    ...(typeof step === 'string' && !prCurve ? { stepDirection: stepDirectionOf(step) } : {}),
    axes: axisConfig(axes, name),
    data: [points],
  };
}

/**
 * What a scatter point's x is called, when the axis says more than a number.
 *
 * `ScatterPoint.x` stays numeric, because the trace does arithmetic on it,
 * and a category axis hands over the category's **index** while a time axis
 * hands over epoch milliseconds. Neither is what a reader should hear --
 * Superset's time-series scatter was announced as "X is 1704067200000"
 * (#1304) -- so the name or the date is carried as the label beside it.
 *
 * @param data  - The series' data list
 * @param index - Which datum
 * @param axes  - The chart's axes
 * @returns The category or the date, or `undefined` on a value axis
 */
function xLabelOf(data: EChartsList, index: number, axes: Axes): string | undefined {
  // Sideways, the category or the time is on y, and a name is y's.
  if (axes.horizontal) {
    return undefined;
  }
  // Only a category axis's name: on a value axis `getName` is the point's
  // own name (`{ name: 'Japan', value: [1, 2] }`), which is not what its x
  // is called, and an x label there would take the x value out of the reading.
  if (axes.categoricalX) {
    return data.getName(index) || undefined;
  }
  if (!axes.dated) {
    return undefined;
  }
  const at = instant(data.get(dimensionOf(data, 'x', 0), index), true, axes.utc);
  return typeof at === 'string' ? at : undefined;
}

/**
 * ECharts' step spelling, in the grammar's own terms.
 *
 * `'start'` jumps at the sample and holds to the next, which is a vertical
 * riser then a horizontal hold; `'end'` holds first and jumps at the next
 * sample. `'middle'` splits the difference and has no spelling of its own
 * here -- it is read as the hold-then-jump it more nearly is.
 */
function stepDirectionOf(step: string): 'vh' | 'hv' {
  return step === 'start' ? 'vh' : 'hv';
}

/**
 * The column a scatter's symbols are sized or coloured by, when it has one.
 *
 * A `symbolSize` or a `visualMap` reading a third column shows up as an extra
 * dimension, measured -- `['x', 'y', 'value']`. That is the point's
 * magnitude, which `ScatterPoint.z` carries and `zIntensityFor()` makes
 * audible (#826). Only when it is the **one** column the coordinates leave
 * over: a series fed from a dataset carries every column of it (see
 * `dimension.ts`), and with two left over there is nothing to say which one
 * sized the symbols.
 *
 * @param data - The series' data list
 * @returns The column, or `undefined`
 */
function sizedColumn(data: EChartsList): string | undefined {
  const x = dimensionOf(data, 'x', 0);
  const y = dimensionOf(data, 'y', 1);
  const spare = data.dimensions.filter(dimension => dimension !== x && dimension !== y);
  return spare.length === 1 ? spare[0] : undefined;
}

/**
 * What the sized column is called, when its author named it.
 *
 * A dataset's column carries the name its author gave it -- `population` --
 * which is what the magnitude is. A column ECharts named itself (`value`, or
 * one with a NUL in it) says nothing, and the magnitude is then announced
 * without a name rather than under one made up here.
 *
 * @param column - The sized column, when the series has one
 * @returns Its name, or `undefined`
 */
function sizedName(column: string | undefined): string | undefined {
  return column === undefined || column.includes('\0') || ECHARTS_COLUMNS.has(column)
    ? undefined
    : column;
}

/**
 * The one layer several scatter series make together, when they are one
 * cloud split by a legend.
 *
 * "Colour = series" is the usual ECharts scatter: the series share the grid
 * and differ in name alone. Read as a layer each, the reader never hears the
 * whole cloud. As one layer whose points carry their series' name in
 * `zGroup`, MAIDR offers the whole cloud and a view per series.
 *
 * The points are listed in the order the series' marks are **painted**, not
 * the order the series were declared in: the layer has one selector, and the
 * n-th mark it matches has to be the n-th point. The legend keeps the
 * declared order, which is the order ECharts lists it in.
 *
 * The series stay a layer each, as before, when they are more than a legend:
 *
 * - a series with no name of its author's, a name that is a colour, or the
 *   name of another series: the legend does not tell those points apart;
 * - series on different axes, whose points share no coordinate space;
 * - series sized by differently named columns, which one `z` axis cannot
 *   name;
 * - more series than MAIDR makes views for.
 *
 * A series switched off in the legend is not in the model's series at all,
 * so the cloud holds the ones that are drawn.
 *
 * @param scatters    - The chart's scatter series, in declaration order
 * @param axes        - The chart's orientation and axis names
 * @param marked      - Every series that draws a mark per datum, in paint order
 * @param wholeSeries - The selector naming all of one series' marks
 * @returns The layer and the series it stands for, or `undefined`
 */
function scatterCloud(
  scatters: EChartsSeriesModel[],
  axes: Axes,
  marked: EChartsSeriesModel[],
  wholeSeries: (seriesModel: EChartsSeriesModel) => string | undefined,
): { layer: MaidrLayer; members: EChartsSeriesModel[] } | undefined {
  if (scatters.length < 2 || scatters.length > MAX_SCATTER_VIEWS) {
    return undefined;
  }
  const axisOf = (seriesModel: EChartsSeriesModel, key: string): unknown => seriesModel.get(key) ?? 0;
  const sized = sizedName(sizedColumn(scatters[0].getData()));
  const levels: string[] = [];
  for (const seriesModel of scatters) {
    const name = legendText(authoredName(seriesModel));
    if (
      name === undefined || levels.includes(name)
      || axisOf(seriesModel, 'xAxisIndex') !== axisOf(scatters[0], 'xAxisIndex')
      || axisOf(seriesModel, 'yAxisIndex') !== axisOf(scatters[0], 'yAxisIndex')
      || sizedName(sizedColumn(seriesModel.getData())) !== sized
    ) {
      return undefined;
    }
    levels.push(name);
  }

  const painted = [...scatters].sort((a, b) => marked.indexOf(a) - marked.indexOf(b));
  const parts = painted.map(seriesModel => scatterLayer(seriesModel, axes, wholeSeries(seriesModel)));
  const selectors = parts.map(part => part.selectors);
  const points = parts.flatMap((part, index) => {
    const zGroup = levels[scatters.indexOf(painted[index])];
    return (part.data as ScatterPoint[]).map(point => ({ ...point, zGroup }));
  });

  return {
    members: scatters,
    layer: {
      id: nextId('layer'),
      type: TraceType.SCATTER,
      // The marks are stamped in paint order, so the series' selectors, taken
      // together, match them in the order the points are listed. Without a
      // selector for every series there is no outline, as for one series.
      ...(selectors.every((one): one is string => typeof one === 'string')
        ? { selectors: selectors.join(', ') }
        : {}),
      // The value axis is every series', so no one series names it.
      axes: withLogScale({ ...axisConfig(axes), ...(parts[0].axes?.z ? { z: parts[0].axes.z } : {}) }, axes.log),
      // An ECharts legend has no title, so the legend is named by MAIDR.
      scatterGroups: { levels },
      data: points,
    },
  };
}

function scatterLayer(
  seriesModel: EChartsSeriesModel,
  axes: Axes,
  selectors: string | undefined,
): MaidrLayer {
  const data = seriesModel.getData();
  const sized = sizedColumn(data);

  const points: ScatterPoint[] = [];
  for (let index = 0; index < data.count(); index++) {
    const at = placed(data, index);
    if (!at) {
      continue;
    }
    const size = sized === undefined ? undefined : data.get(sized, index);
    const label = xLabelOf(data, index, axes);
    points.push({
      ...at,
      ...(typeof size === 'number' && Number.isFinite(size) ? { z: size } : {}),
      ...(label ? { xLabel: label } : {}),
    });
  }

  const name = authoredName(seriesModel);
  // Named only when a magnitude was carried: a `z` axis on a chart with no
  // third variable would announce a label for something that is not there.
  const magnitude = points.some(point => point.z !== undefined) ? sizedName(sized) : undefined;

  return {
    id: nextId('layer'),
    type: TraceType.SCATTER,
    ...(name ? { name } : {}),
    ...(selectors ? { selectors } : {}),
    axes: withLogScale({ ...axisConfig(axes, name), ...(magnitude ? { z: { label: magnitude } } : {}) }, axes.log),
    data: points,
  };
}
