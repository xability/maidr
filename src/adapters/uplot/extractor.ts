/**
 * Reads a live uPlot instance into the MAIDR schema.
 *
 * uPlot keeps its data columnar -- `u.data` is `[xs, ys1, ys2, ...]` in the
 * default aligned mode -- and draws every series through an opaque `paths`
 * function, so what a series *is* (line, bars, points) is not written down
 * anywhere on it. What is written down is the path cache uPlot leaves on the
 * series after drawing it, and its builders leave distinguishable ones; see
 * {@link inferSeriesKind}.
 *
 * Series are read into layers of one subplot:
 * - line series (linear, stepped, spline, filled) that share a y scale become
 *   one `line` layer with a row per series, so the reader moves between them
 *   with the up and down arrows as they would in any multi-line chart;
 * - each bar series becomes a `bar` layer;
 * - each points-only series becomes a `scatter` layer, as does every series of
 *   a faceted (`mode: 2`) chart, whose data is a cloud rather than a row.
 */

import type {
  AxisConfig,
  AxisFormat,
  BarPoint,
  LinePoint,
  Maidr,
  MaidrLayer,
  PercentileBandPoint,
  PercentileBandQuantile,
  PrCurvePoint,
  ScatterPoint,
  SegmentedPoint,
} from '../../type/grammar';
import type {
  MaidrUPlotOptions,
  UPlotInstance,
  UPlotSeries,
  UPlotSeriesKind,
  UPlotSeriesMaidrOptions,
} from './types';
import { Orientation, TraceType } from '../../type/grammar';
import { legendText, MAX_SCATTER_VIEWS } from '../../util/scatterGroup';
import { withLogScale } from '../shared/logScale';
import { validateDeclaration } from '../shared/traceDeclaration';

/**
 * Where each MAIDR layer's marks came from, so a navigation position can be
 * turned back into a uPlot series and data index.
 */
export interface UPlotLayerSource {
  /** What the layer draws; `stacked` is a stack of bar series. */
  kind: UPlotSeriesKind | 'stacked';
  /**
   * `u.series` index of each MAIDR row: one row, except for a line or area
   * layer (a row per series) and a stack (a row per series, bottom first).
   */
  seriesIdxs: number[];
  /**
   * A stack only: for each row, the series it is stacked on (the lower series
   * of its band), or `null` for the bottom of the stack.
   */
  bases?: (number | null)[];
  /**
   * `sourceIdxs[row][col]` is the index into the series' data columns that
   * the MAIDR point at `(row, col)` was read from. For a scatter layer there
   * is one row, indexed by the layer's `data` index.
   */
  sourceIdxs: number[][];
  /**
   * A scatter layer holding several series only: the `u.series` index each
   * point of the layer's `data` was read from. `sourceIdxs[0]` gives the
   * point's index into that series' columns, as it does for one series.
   */
  pointSeries?: number[];
  /** The scale the x values are drawn against. */
  xScale: string;
  /** The scale the y values are drawn against. */
  yScale: string;
}

/** The result of reading a uPlot instance. */
export interface UPlotExtraction {
  /** The figure, without an `onNavigate` callback. */
  maidr: Maidr;
  /** Layer id -> where its marks came from. */
  sources: Map<string, UPlotLayerSource>;
}

/** Path cache flags uPlot's own builders leave; see {@link inferSeriesKind}. */
const BARS_FLAGS = 0;
const POINTS_FLAGS = 3;

/** Timestamps below this read as seconds, above it as milliseconds. */
const SECONDS_CEILING = 1e11;

/**
 * The smallest step that still counts as a day. A day drawn at local midnight
 * is 23 hours long where daylight saving time starts, so a daily series that
 * crosses one has a step an hour short of 24.
 */
const DAY_STEP_MS = 23 * 3_600_000;
const MINUTE_MS = 60_000;

/**
 * Reads a uPlot instance into a MAIDR figure.
 *
 * @param u - The uPlot instance, after it has drawn (`ready`)
 * @param id - The MAIDR chart id
 * @param options - Adapter options
 * @returns The figure and each layer's source series. A chart with no data
 *   yet -- a dashboard that fills on its first poll -- reads as a subplot with
 *   no layers, which MAIDR announces as empty until data arrives.
 */
export function extractUPlotData(
  u: UPlotInstance,
  id: string,
  options: MaidrUPlotOptions = {},
): UPlotExtraction {
  const faceted = (u.mode ?? 1) === 2;
  const built = mergeScatterSeries(u, faceted ? readFaceted(u, options) : readAligned(u, options), options);

  const title = options.title ?? readTitle(u);
  const maidr: Maidr = {
    id,
    ...(title ? { title } : {}),
    ...(options.subtitle ? { subtitle: options.subtitle } : {}),
    ...(options.caption ? { caption: options.caption } : {}),
    ...(options.live === false ? {} : { live: true }),
    subplots: [[{ layers: built.layers }]],
  };
  return { maidr, sources: built.sources };
}

interface BuiltLayers {
  layers: MaidrLayer[];
  sources: Map<string, UPlotLayerSource>;
}

// ---------------------------------------------------------------------------
// Aligned mode: [xs, ys1, ys2, ...]
// ---------------------------------------------------------------------------

function readAligned(u: UPlotInstance, options: MaidrUPlotOptions): BuiltLayers {
  const data = u.data as ReadonlyArray<ArrayLike<number | null | undefined> | undefined>;
  const xs = data[0];
  const layers: MaidrLayer[] = [];
  const sources = new Map<string, UPlotLayerSource>();
  if (!xs || xs.length === 0) {
    return { layers, sources };
  }

  const xScale = u.series[0]?.scale ?? 'x';
  const toX = xReader(u, xScale, Array.from(xs, v => toFinite(v)), options);
  const horizontal = u.scales[xScale]?.ori === 1;
  // Where a sideways chart draws its first sample, which the overlay draws
  // no mark MAIDR could measure for: a vertical scale runs up the page,
  // smallest value lowest, unless `dir: -1` turns it round. Said, or Up and
  // Down would walk a reversed chart the wrong way.
  const firstCategory = u.scales[xScale]?.dir === -1 ? 'top' as const : 'bottom' as const;
  const bases = options.stacked === true ? stackBases(u) : new Map<number, number>();
  const stacked = new Set<number>([...bases.keys(), ...bases.values()]);

  /**
   * Series `i`'s reading at `k`: its own share when it is stacked, measured
   * from the nearest series beneath it that has a reading there -- a gap one
   * level down leaves the segment standing on the one below that.
   */
  const valueAt = (i: number, k: number): number | null => {
    const y = toFinite(data[i]?.[k]);
    if (y === null) {
      return y;
    }
    let steps = 0;
    for (let base = bases.get(i); base !== undefined && steps <= bases.size; base = bases.get(base), steps++) {
      const under = toFinite(data[base]?.[k]);
      if (under !== null) {
        return y - under;
      }
    }
    return y;
  };

  /**
   * The bottom of the stack series `i` belongs to. Bands that loop back on
   * themselves have no bottom; their lowest-numbered series stands for it, so
   * every series of the loop lands in the one layer.
   */
  const rootOf = (i: number): number => {
    const seen = [i];
    for (let base = bases.get(i); base !== undefined; base = bases.get(base)) {
      if (seen.includes(base)) {
        return Math.min(...seen);
      }
      seen.push(base);
    }
    return seen[seen.length - 1];
  };
  /** The first stack on each y scale keeps the plain id; later ones name their bottom series. */
  const stackIds = new Map<number, string>();
  const stackIdOf = (i: number, yScale: string): string => {
    const root = rootOf(i);
    let id = stackIds.get(root);
    if (id === undefined) {
      const taken = [...stackIds.values()].includes(`stacked-${yScale}`);
      id = taken ? `stacked-${yScale}-${root}` : `stacked-${yScale}`;
      stackIds.set(root, id);
    }
    return id;
  };

  // Line and area series, and stacked bars, are gathered per y scale and
  // emitted where the first of them sat, so layer order follows series order.
  const groups = new Map<string, { layer: MaidrLayer; source: UPlotLayerSource }>();

  // A fan chart's median takes its bands' edge series with it, wherever in
  // the series order they sit, so they are settled before any series is read.
  const fans = planFans(u, options);
  const fanEdges = new Set([...fans.values()].flatMap(fan => fan.rows));

  for (let i = 1; i < u.series.length; i++) {
    const series = u.series[i];
    const ys = data[i];
    const kind = resolveKind(u, i, options);
    if (!series || !ys || kind === null || (fanEdges.has(i) && !fans.has(i))) {
      continue;
    }
    const yScale = series.scale ?? 'y';
    const name = seriesName(series, i);

    const fan = fans.get(i);
    if (fan) {
      const idxs: number[] = [];
      const points: PercentileBandPoint[] = [];
      for (let k = 0; k < xs.length; k++) {
        const x = toX.value(k);
        if (x === null) {
          continue;
        }
        const quantiles: PercentileBandQuantile[] = fan.rows.map((row, r) => ({
          level: fan.levels[r],
          value: toFinite(data[row]?.[k]),
        }));
        points.push({ x, quantiles });
        idxs.push(k);
      }
      const layerId = `percentile_band-${i}`;
      layers.push({
        id: layerId,
        type: TraceType.PERCENTILE_BAND,
        ...layerName(series),
        axes: layerAxes(u, toX.axis, yScale, series, options),
        data: points,
      });
      // A row per quantile, lowest first, each its own series: the overlay
      // marks the quantile the reader is on where that series draws it.
      sources.set(layerId, {
        kind: 'line',
        seriesIdxs: [...fan.rows],
        sourceIdxs: fan.rows.map(() => idxs),
        xScale,
        yScale,
      });
      continue;
    }

    if (kind === 'line' || kind === 'area' || kind === 'pr_curve') {
      const layerId = `${kind}-${yScale}`;
      let group = groups.get(layerId);
      if (!group) {
        group = {
          layer: {
            id: layerId,
            type: kind === 'area' ? TraceType.AREA : kind === 'pr_curve' ? TraceType.PR_CURVE : TraceType.LINE,
            axes: layerAxes(u, toX.axis, yScale, series, options),
            data: [] as LinePoint[][],
          },
          source: { kind, seriesIdxs: [], sourceIdxs: [], xScale, yScale },
        };
        groups.set(layerId, group);
        layers.push(group.layer);
        sources.set(layerId, group.source);
      } else {
        // A second series on the scale: the axis names the scale, not either
        // series, unless the author labelled the axis.
        group.layer.axes = layerAxes(u, toX.axis, yScale, null, options);
      }
      const row: LinePoint[] = [];
      const idxs: number[] = [];
      for (let k = 0; k < xs.length; k++) {
        const x = toX.value(k);
        if (x === null) {
          continue;
        }
        row.push({ x, y: valueAt(i, k), z: name });
        idxs.push(k);
      }
      if (kind === 'pr_curve' && row.length > 0) {
        row[0] = { ...row[0], ...curveBaseline(seriesOptions(series, i, options), name) };
      }
      (group.layer.data as LinePoint[][]).push(row);
      group.source.seriesIdxs.push(i);
      group.source.sourceIdxs.push(idxs);
      continue;
    }

    if (kind === 'bar' && stacked.has(i)) {
      // One layer per stack: two stacks on one scale each have their own
      // segments and their own total.
      const layerId = stackIdOf(i, yScale);
      let group = groups.get(layerId);
      if (!group) {
        const axes = layerAxes(u, toX.axis, yScale, null, options);
        group = {
          layer: {
            id: layerId,
            type: TraceType.STACKED,
            ...(horizontal ? { orientation: Orientation.HORIZONTAL, firstCategory } : {}),
            axes: horizontal ? { x: axes.y, y: axes.x } : axes,
            data: [] as SegmentedPoint[][],
          },
          source: { kind: 'stacked', seriesIdxs: [], sourceIdxs: [], bases: [], xScale, yScale },
        };
        groups.set(layerId, group);
        layers.push(group.layer);
        sources.set(layerId, group.source);
      }
      // A stack is a grid: every segment row has every category, a missing
      // reading counting as nothing, so the rows and the total line up.
      const row: SegmentedPoint[] = [];
      const idxs: number[] = [];
      for (let k = 0; k < xs.length; k++) {
        const x = toX.value(k);
        if (x === null) {
          continue;
        }
        const y = valueAt(i, k) ?? 0;
        row.push(horizontal ? { x: y, y: x, z: name } : { x, y, z: name });
        idxs.push(k);
      }
      (group.layer.data as SegmentedPoint[][]).push(row);
      group.source.seriesIdxs.push(i);
      group.source.sourceIdxs.push(idxs);
      group.source.bases?.push(bases.get(i) ?? null);
      continue;
    }

    const points: (BarPoint | ScatterPoint)[] = [];
    const idxs: number[] = [];
    for (let k = 0; k < xs.length; k++) {
      const x = toX.value(k);
      const y = valueAt(i, k);
      if (x === null || y === null) {
        continue;
      }
      if (kind === 'bar') {
        points.push(horizontal ? { x: y, y: x } : { x, y });
      } else {
        points.push({ x, y });
      }
      idxs.push(k);
    }
    // A series with no readings in the window -- a host that stopped
    // reporting -- has nothing to navigate; its layer returns with its data.
    if (points.length === 0) {
      continue;
    }
    const layerId = `${kind}-${i}`;
    const axes = layerAxes(u, toX.axis, yScale, series, options);
    layers.push({
      id: layerId,
      type: kind === 'bar' ? TraceType.BAR : TraceType.SCATTER,
      ...layerName(series),
      ...(kind === 'bar' && horizontal ? { orientation: Orientation.HORIZONTAL, firstCategory } : {}),
      axes: kind === 'scatter' ? withLogScale(axes, logScales(u, xScale, yScale)) : horizontal ? { x: axes.y, y: axes.x } : axes,
      data: points as BarPoint[] | ScatterPoint[],
    });
    sources.set(layerId, { kind, seriesIdxs: [i], sourceIdxs: [idxs], xScale, yScale });
  }

  for (const group of groups.values()) {
    if (group.source.kind === 'stacked') {
      orderStack(group.layer, group.source, bases);
    }
  }
  return { layers, sources };
}

/**
 * Puts a stack's rows bottom first, as MAIDR walks a stack -- Up moves to the
 * segment above. Series order is not stacking order: a chart may list its
 * series top first and band each onto the one after it.
 */
function orderStack(layer: MaidrLayer, source: UPlotLayerSource, bases: ReadonlyMap<number, number>): void {
  const depth = (i: number): number => {
    let d = 0;
    for (let at = bases.get(i); at !== undefined && d <= bases.size; at = bases.get(at)) {
      d++;
    }
    return d;
  };
  const order = source.seriesIdxs
    .map((seriesIdx, row) => ({ row, depth: depth(seriesIdx), seriesIdx }))
    .sort((a, b) => a.depth - b.depth || a.seriesIdx - b.seriesIdx)
    .map(entry => entry.row);
  const rows = layer.data as SegmentedPoint[][];
  layer.data = order.map(row => rows[row]);
  source.seriesIdxs = order.map(row => source.seriesIdxs[row]);
  source.sourceIdxs = order.map(row => source.sourceIdxs[row]);
  const bottoms = source.bases ?? [];
  source.bases = order.map(row => bottoms[row] ?? null);
}

// ---------------------------------------------------------------------------
// Faceted mode: [null, [xs, ys], [xs, ys], ...]
// ---------------------------------------------------------------------------

function readFaceted(u: UPlotInstance, options: MaidrUPlotOptions): BuiltLayers {
  const data = u.data as ReadonlyArray<ReadonlyArray<ArrayLike<number | null | undefined>> | null | undefined>;
  const layers: MaidrLayer[] = [];
  const sources = new Map<string, UPlotLayerSource>();

  for (let i = 1; i < u.series.length; i++) {
    const series = u.series[i];
    const columns = data[i];
    if (!series || !columns || isExcluded(series, i, options)) {
      continue;
    }
    const xs = columns[0];
    const ys = columns[1];
    if (!xs || !ys) {
      continue;
    }
    const xScale = series.facets?.[0]?.scale ?? 'x';
    const yScale = series.facets?.[1]?.scale ?? 'y';
    const toX = xReader(u, xScale, Array.from(xs, v => toFinite(v)), options);

    const points: ScatterPoint[] = [];
    const idxs: number[] = [];
    for (let k = 0; k < xs.length; k++) {
      const x = toX.value(k);
      const y = toFinite(ys[k]);
      if (x === null || y === null) {
        continue;
      }
      points.push({ x, y });
      idxs.push(k);
    }
    if (points.length === 0) {
      continue;
    }
    const layerId = `scatter-${i}`;
    layers.push({
      id: layerId,
      type: TraceType.SCATTER,
      ...layerName(series),
      axes: withLogScale(layerAxes(u, toX.axis, yScale, series, options, xScale), logScales(u, xScale, yScale)),
      data: points,
    });
    sources.set(layerId, { kind: 'scatter', seriesIdxs: [i], sourceIdxs: [idxs], xScale, yScale });
  }

  return { layers, sources };
}

// ---------------------------------------------------------------------------
// Scatter series as one cloud
// ---------------------------------------------------------------------------

/** The id of the layer that holds every scatter series of a chart. */
const SCATTER_CLOUD_ID = 'scatter';

/**
 * Folds a chart's scatter series into one layer whose points name their
 * series, when the series are one cloud split by a legend.
 *
 * Read as a layer each, the reader never hears the whole cloud. As one layer
 * with the series name in each point's `zGroup`, MAIDR offers the whole cloud
 * and a view per series. Lines, areas and bars on the same chart keep their
 * own layers; the cloud takes the place of the first scatter series.
 *
 * The points are ordered by their index in the data, then by series, not
 * series after series. `u.setData` with points added at the end then adds
 * them at the end of the layer too, and a window slid along drops them from
 * its front, which is what lets `./live` stream the update rather than
 * replace the data silently.
 *
 * The series stay a layer each, as before, when they are more than a legend:
 *
 * - series on different scales, whose points share no coordinate space, or
 *   read with different x axis formats;
 * - a series hidden from the legend, whose points are not on the canvas;
 * - a series with no label of its own, or two with the same label: the
 *   legend does not tell those points apart;
 * - more series than MAIDR makes views for.
 *
 * @param u - The instance
 * @param built - The layers as read, one per scatter series
 * @param options - Adapter options
 * @returns The layers with the scatter series folded, or `built` unchanged
 */
function mergeScatterSeries(u: UPlotInstance, built: BuiltLayers, options: MaidrUPlotOptions): BuiltLayers {
  const clouds = built.layers.filter(layer => built.sources.get(layer.id)?.kind === 'scatter');
  if (clouds.length < 2 || clouds.length > MAX_SCATTER_VIEWS) {
    return built;
  }
  const first = built.sources.get(clouds[0].id);
  const levels: string[] = [];
  for (const layer of clouds) {
    const source = built.sources.get(layer.id);
    const name = legendText(layer.name);
    if (
      !first || !source || name === undefined || levels.includes(name)
      || source.xScale !== first.xScale || source.yScale !== first.yScale
      || u.series[source.seriesIdxs[0]]?.show === false
      || JSON.stringify(layer.axes?.x) !== JSON.stringify(clouds[0].axes?.x)
    ) {
      return built;
    }
    levels.push(name);
  }
  if (!first) {
    return built;
  }

  const entries: { k: number; level: number; seriesIdx: number; point: ScatterPoint }[] = [];
  clouds.forEach((layer, level) => {
    const source = built.sources.get(layer.id);
    (layer.data as ScatterPoint[]).forEach((point, index) => {
      entries.push({
        k: source?.sourceIdxs[0]?.[index] ?? index,
        level,
        seriesIdx: source?.seriesIdxs[0] ?? 0,
        point: { ...point, zGroup: levels[level] },
      });
    });
  });
  entries.sort((a, b) => a.k - b.k || a.level - b.level);

  const cloud: MaidrLayer = {
    id: SCATTER_CLOUD_ID,
    type: TraceType.SCATTER,
    // The axis names the scale, not any one series, unless the author
    // labelled the axis.
    axes: withLogScale(layerAxes(u, clouds[0].axes?.x ?? {}, first.yScale, null, options), logScales(u, first.xScale, first.yScale)),
    // uPlot's legend has no title, so the legend is named by MAIDR.
    scatterGroups: { levels },
    data: entries.map(entry => entry.point),
  };
  const sources = new Map<string, UPlotLayerSource>();
  const layers: MaidrLayer[] = [];
  for (const layer of built.layers) {
    const source = built.sources.get(layer.id);
    if (!clouds.includes(layer)) {
      layers.push(layer);
      if (source) {
        sources.set(layer.id, source);
      }
    } else if (layer === clouds[0]) {
      layers.push(cloud);
      sources.set(cloud.id, {
        kind: 'scatter',
        seriesIdxs: clouds.map(member => built.sources.get(member.id)?.seriesIdxs[0] ?? 0),
        sourceIdxs: [entries.map(entry => entry.k)],
        pointSeries: entries.map(entry => entry.seriesIdx),
        xScale: first.xScale,
        yScale: first.yScale,
      });
    }
  }
  return { layers, sources };
}

// ---------------------------------------------------------------------------
// Precision-recall curves and fan charts
// ---------------------------------------------------------------------------

/** How this adapter prefixes a warning. */
const WARN_PREFIX = '[MAIDR uPlot]';

/**
 * The prevalence and average precision a `pr_curve` series declares, kept
 * only where each is a fraction of one: a percentage would put the chance
 * baseline far above the chart, so it is refused rather than rescaled.
 *
 * @param own - The series' maidr options
 * @param name - The series' name, for the warning
 * @returns The fields to put on the curve's first point
 */
function curveBaseline(own: UPlotSeriesMaidrOptions | false, name: string): Partial<PrCurvePoint> {
  const baseline: Partial<PrCurvePoint> = {};
  if (own === false) {
    return baseline;
  }
  for (const field of ['prevalence', 'ap'] as const) {
    const value = own[field];
    if (value === undefined) {
      continue;
    }
    if (typeof value === 'number' && value >= 0 && value <= 1) {
      baseline[field] = value;
    } else {
      console.warn(`${WARN_PREFIX} ${field} ${String(value)} on series "${name}" is not a number from 0 to 1; ignored.`);
    }
  }
  return baseline;
}

/** A fan chart: the series behind each quantile row, lowest level first, and those levels. */
interface Fan {
  rows: number[];
  levels: number[];
}

/**
 * Every fan chart the series declare, keyed by the median's series index.
 *
 * Each declared band names one of the chart's own `bands` by index, whose
 * `series` pair is `[upper, lower]` -- the series uPlot fills between. The
 * levels go through the shared declaration validator, so they are refused in
 * the words the co-located block is. A band index naming nothing, a pair that
 * is not two other series, or a series another fan already reads, is
 * reported and left out.
 *
 * @param u - The chart
 * @param options - The adapter options
 * @returns The fans
 */
function planFans(u: UPlotInstance, options: MaidrUPlotOptions): Map<number, Fan> {
  const fans = new Map<number, Fan>();
  const used = new Set<number>();
  for (let i = 1; i < u.series.length; i++) {
    const series = u.series[i];
    const own = series ? seriesOptions(series, i, options) : false;
    if (own === false || own.bands === undefined || own.exclude === true) {
      continue;
    }
    const name = series ? seriesName(series, i) : String(i);
    const declared = validateDeclaration(
      {
        type: TraceType.PERCENTILE_BAND,
        bands: own.bands.map(band => ({ series: `band ${band.band}`, lower: band.lower, upper: band.upper })),
      },
      { adapter: 'uPlot', seriesRef: `series "${name}"` },
      [TraceType.PERCENTILE_BAND],
    );
    if (declared === null) {
      continue;
    }
    used.add(i);
    const resolved = [...own.bands]
      .sort((a, b) => a.lower - b.lower)
      .flatMap((band) => {
        const [upper, lower] = u.bands?.[band.band]?.series ?? [];
        const valid = [upper, lower].every(idx =>
          Number.isInteger(idx) && idx > 0 && idx < u.series.length && idx !== i && !used.has(idx));
        if (!valid || upper === lower) {
          console.warn(
            `${WARN_PREFIX} series "${name}" names band ${band.band} as a percentile band, `
            + 'which is not a pair of two other series no other band reads; the layer is emitted without it.',
          );
          return [];
        }
        used.add(upper);
        used.add(lower);
        return [{ upper, lower, levels: band }];
      });
    fans.set(i, {
      rows: [
        ...resolved.map(band => band.lower),
        i,
        ...[...resolved].reverse().map(band => band.upper),
      ],
      levels: [
        ...resolved.map(band => band.levels.lower),
        0.5,
        ...[...resolved].reverse().map(band => band.levels.upper),
      ],
    });
  }
  return fans;
}

// ---------------------------------------------------------------------------
// Stacking
// ---------------------------------------------------------------------------

/**
 * The series each stacked series sits on: upper -> lower, from the chart's
 * bands. A series with no band beneath it is the bottom of its stack (or not
 * stacked at all) and has no entry.
 */
function stackBases(u: UPlotInstance): Map<number, number> {
  const bases = new Map<number, number>();
  for (const band of u.bands ?? []) {
    const [upper, lower] = band.series ?? [];
    if (
      Number.isInteger(upper) && Number.isInteger(lower)
      && upper > 0 && lower > 0 && upper !== lower
      && upper < u.series.length && lower < u.series.length
      && !bases.has(upper)
    ) {
      bases.set(upper, lower);
    }
  }
  return bases;
}

// ---------------------------------------------------------------------------
// Series kind
// ---------------------------------------------------------------------------

/**
 * The per-series options for series `i`: the adapter option wins over a
 * `maidr` key on the series itself.
 */
function seriesOptions(series: UPlotSeries, i: number, options: MaidrUPlotOptions): UPlotSeriesMaidrOptions | false {
  const fromOptions = options.series?.[i];
  if (fromOptions) {
    return fromOptions;
  }
  if (series.maidr === false) {
    return false;
  }
  return typeof series.maidr === 'object' && series.maidr !== null ? series.maidr : {};
}

function isExcluded(series: UPlotSeries, i: number, options: MaidrUPlotOptions): boolean {
  const own = seriesOptions(series, i, options);
  return own === false || own.exclude === true;
}

/**
 * What series `i` of an aligned chart is read as, or `null` to leave it out.
 */
function resolveKind(u: UPlotInstance, i: number, options: MaidrUPlotOptions): UPlotSeriesKind | null {
  const series = u.series[i];
  if (!series) {
    return null;
  }
  const own = seriesOptions(series, i, options);
  if (own === false || own.exclude === true) {
    return null;
  }
  const kind = own.kind ?? inferSeriesKind(u, series);
  if (kind === 'line' && own.kind === undefined && options.areas === true && isFilled(u, series, i)) {
    return 'area';
  }
  return kind;
}

/** Whether a series is drawn with a fill below it. */
function isFilled(u: UPlotInstance, series: UPlotSeries, i: number): boolean {
  if (typeof series.fill !== 'function') {
    return series.fill !== null && series.fill !== undefined;
  }
  try {
    return (series.fill as (u: UPlotInstance, seriesIdx: number) => unknown)(u, i) != null;
  } catch {
    // A fill that needs a drawing context uPlot has not handed us still fills.
    return true;
  }
}

/**
 * The kind each series was last seen drawing. uPlot clears every path cache
 * in `setData` and rebuilds it only for the series it shows, so without this
 * a bar series hidden from the legend would be re-read as a line on the next
 * update, and its layer would change type under the reader.
 */
const seenKinds = new WeakMap<UPlotSeries, UPlotSeriesKind>();

/**
 * Infers what a series draws from the path cache uPlot left on it.
 *
 * uPlot's builders each return a path object whose `flags` say how a band
 * fill is clipped against it, and they differ in exactly the way needed:
 * `uPlot.paths.bars` leaves `0`, `uPlot.paths.points` leaves `3`, and the
 * linear, stepped and spline builders leave `1`. A series whose `paths`
 * returns nothing -- the documented way to draw points only -- leaves `null`.
 *
 * The cache exists only once the series has been drawn, so a series that is
 * hidden, or a chart that has not drawn yet, reads as a line: the default a
 * uPlot series is drawn as.
 *
 * @param u - The instance
 * @param series - One of its y series
 * @returns The inferred kind
 */
export function inferSeriesKind(u: UPlotInstance, series: UPlotSeries): UPlotSeriesKind {
  const drawn = u.status === 1 && series.show !== false;
  const cache = series._paths;
  if (!drawn || cache === undefined) {
    // Hidden from the legend, or not drawn since the last `setData` cleared
    // the cache: what it was last seen drawing still stands.
    return seenKinds.get(series) ?? 'line';
  }
  let kind: UPlotSeriesKind = 'line';
  if (cache === null || cache.flags === POINTS_FLAGS) {
    kind = 'scatter';
  } else if (cache.flags === BARS_FLAGS) {
    kind = 'bar';
  }
  seenKinds.set(series, kind);
  return kind;
}

// ---------------------------------------------------------------------------
// X values
// ---------------------------------------------------------------------------

interface XReader {
  /** The MAIDR x value of data index `k`, or `null` where it has none. */
  value: (k: number) => number | null;
  /** The x axis config, with a date format on a time scale. */
  axis: AxisConfig;
}

/**
 * Reads x values, converting timestamps to milliseconds on a time scale so
 * MAIDR's date formatter can announce them.
 */
function xReader(
  u: UPlotInstance,
  xScale: string,
  xs: readonly (number | null)[],
  options: MaidrUPlotOptions,
): XReader {
  const time = u.scales[xScale]?.time === true && (u.mode ?? 1) !== 2;
  const label = options.xLabel ?? axisLabel(u, xScale) ?? authoredLabel(u.series[0]?.label, time) ?? (time ? 'Time' : 'X');
  if (!time) {
    return { value: k => xs[k] ?? null, axis: { label } };
  }
  const scale = options.msPerUnit ?? msPerUnit(xs);
  const ms = xs.map(v => (v === null ? null : v * scale));
  const zone = drawnTimeZone(options.timeZone) ?? (drawsInUtc(u, xs, scale) ? 'UTC' : undefined);
  return {
    value: k => ms[k] ?? null,
    axis: { label, format: timeFormat(ms, zone) },
  };
}

/**
 * uPlot's time scale defaults to seconds (`ms: 1e-3` in its options) and the
 * instance does not keep the setting, so the unit is read off the values: a
 * timestamp in seconds stays below 1e11 until the year 5138, while one in
 * milliseconds passes it in 1973.
 */
function msPerUnit(xs: readonly (number | null)[]): number {
  let largest = 0;
  for (const v of xs) {
    if (v !== null && Math.abs(v) > largest) {
      largest = Math.abs(v);
    }
  }
  return largest >= SECONDS_CEILING ? 1 : 1000;
}

/**
 * The time zone the page says its chart is drawn in, when it names one a
 * date can be written in. A name `Intl` does not know would throw each time a
 * point was announced, so it is dropped here, with a warning.
 *
 * @param timeZone - The `timeZone` option
 * @returns The zone, or `undefined` for the reader's own
 */
function drawnTimeZone(timeZone: string | undefined): string | undefined {
  if (timeZone === undefined) {
    return undefined;
  }
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone }).resolvedOptions().timeZone;
  } catch {
    console.warn(
      `${WARN_PREFIX} timeZone "${timeZone}" is not a time zone this browser knows; `
      + 'the time axis is announced in the reader\'s own zone.',
    );
    return undefined;
  }
}

/**
 * A date and time as uPlot's default legend template writes one:
 * `2026-01-12 9:05am` (`{YYYY}-{MM}-{DD} {h}:{mm}{aa}`, checked against uPlot
 * 1.6.32). A release that changes the template stops matching, and the axis
 * is then read in the reader's zone, as it was before the zone was looked for.
 */
const LEGEND_TIME = /^(\d{4})-(\d{2})-(\d{2}) (\d{1,2}):(\d{2})(am|pm)$/;

/** What uPlot's own legend formatters write when no point is under the cursor. */
const LEGEND_BLANK = '--';

/** How many x values are compared to decide whether a chart is drawn in UTC. */
const ZONE_SAMPLES = 8;

/**
 * Up to `count` of the given indices, evenly spread and always with the first
 * and the last, which are the two a change of daylight saving time is most
 * likely to set apart from the rest.
 */
function spread(indices: readonly number[], count: number): number[] {
  if (indices.length <= count) {
    return [...indices];
  }
  return Array.from({ length: count }, (_, i) => indices[Math.round(i * (indices.length - 1) / (count - 1))]);
}

/**
 * Whether the chart draws its time axis in UTC, as one whose options set
 * `tzDate: ts => uPlot.tzDate(new Date(ts * 1e3), 'Etc/UTC')` does.
 *
 * uPlot does not keep `tzDate`, but the x series' `value` writes a timestamp
 * through it for the legend. Only an x whose UTC wall clock is not the
 * reader's own can tell the two apart, so those are the ones compared: where
 * the legend writes the UTC wall clock for each of them, the chart is drawn
 * in UTC. Any other zone needs the `timeZone` option, and is warned about
 * when the legend shows one: a wall clock says how far a zone is from UTC,
 * not which zone it is.
 *
 * A `value` function the page wrote is not read, since it does not have to go
 * through `tzDate`. uPlot's own (its default, or one it builds from a
 * template string) is known by what it writes for no point at all.
 *
 * @param u - The chart
 * @param xs - The x values, in the chart's own unit
 * @param scale - Milliseconds per x unit
 * @returns Whether the legend writes the x values in UTC
 */
function drawsInUtc(u: UPlotInstance, xs: readonly (number | null)[], scale: number): boolean {
  const write = u.series[0]?.value;
  if (typeof write !== 'function') {
    return false;
  }
  const present: number[] = [];
  const apart: number[] = [];
  xs.forEach((x, k) => {
    if (x === null) {
      return;
    }
    present.push(k);
    if (new Date(x * scale).getTimezoneOffset() !== 0) {
      apart.push(k);
    }
  });
  if (present.length === 0) {
    return false;
  }
  try {
    if (write(u, xs[present[0]], 0, null) !== LEGEND_BLANK) {
      return false;
    }
    // Where the reader is on UTC's own clock there is nothing to tell apart,
    // but a legend that writes some third zone's still shows.
    for (const k of spread(apart.length > 0 ? apart : present, ZONE_SAMPLES)) {
      const x = xs[k] as number;
      const written: unknown = write(u, x, 0, k);
      const match = typeof written === 'string' ? LEGEND_TIME.exec(written) : null;
      if (match === null) {
        return false;
      }
      const [year, month, day, hour, minute] = match.slice(1, 6).map(Number);
      const clock = [year, month, day, (hour % 12) + (match[6] === 'pm' ? 12 : 0), minute];
      const at = new Date(x * scale);
      const utc = [at.getUTCFullYear(), at.getUTCMonth() + 1, at.getUTCDate(), at.getUTCHours(), at.getUTCMinutes()];
      if (clock.every((part, i) => part === utc[i])) {
        continue;
      }
      const local = [at.getFullYear(), at.getMonth() + 1, at.getDate(), at.getHours(), at.getMinutes()];
      if (clock.some((part, i) => part !== local[i])) {
        console.warn(
          `${WARN_PREFIX} the time axis is drawn in a time zone that is neither UTC nor the reader's own; `
          + 'pass that zone as the adapter\'s timeZone option so that dates are announced as they are drawn.',
        );
      }
      return false;
    }
  } catch {
    return false;
  }
  return apart.length > 0;
}

/**
 * A date format fine enough to tell neighbouring points apart: a day-level
 * series announces dates, a minute-level one times of day, a finer one seconds.
 *
 * @param ms - The x values, in milliseconds
 * @param timeZone - The zone the chart draws them in, when the page names one
 * @returns The format
 */
function timeFormat(ms: readonly (number | null)[], timeZone?: string): AxisFormat {
  const zone = timeZone === undefined ? {} : { timeZone };
  let step = Number.POSITIVE_INFINITY;
  let previous: number | null = null;
  for (const v of ms) {
    if (v === null) {
      continue;
    }
    if (previous !== null && v !== previous) {
      step = Math.min(step, Math.abs(v - previous));
    }
    previous = v;
  }
  if (step >= DAY_STEP_MS) {
    return { type: 'date', dateOptions: { year: 'numeric', month: 'short', day: 'numeric', ...zone } };
  }
  if (step >= MINUTE_MS) {
    return { type: 'date', dateOptions: { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', ...zone } };
  }
  return { type: 'date', dateOptions: { hour: 'numeric', minute: '2-digit', second: '2-digit', ...zone } };
}

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

function layerAxes(
  u: UPlotInstance,
  x: AxisConfig,
  yScale: string,
  series: UPlotSeries | null,
  options: MaidrUPlotOptions,
  xScale?: string,
): { x: AxisConfig; y: AxisConfig } {
  const xAxis = xScale === undefined ? x : { ...x, label: options.xLabel ?? axisLabel(u, xScale) ?? x.label };
  const yLabel = options.yLabel
    ?? axisLabel(u, yScale)
    ?? (series ? authoredLabel(series.label, false) : undefined)
    ?? 'Value';
  return { x: xAxis, y: { label: yLabel } };
}

/** Which of two scales uPlot draws logarithmically, its `distr: 3`. */
function logScales(u: UPlotInstance, xScale: string, yScale: string): { x: boolean; y: boolean } {
  return { x: u.scales[xScale]?.distr === 3, y: u.scales[yScale]?.distr === 3 };
}

/** The label of the first axis drawn against `scale`, when it has one. */
function axisLabel(u: UPlotInstance, scale: string): string | undefined {
  for (const axis of u.axes) {
    if (axis.scale === scale) {
      const label = stringLabel(axis.label);
      if (label) {
        return label;
      }
    }
  }
  return undefined;
}

/**
 * What a series is called in its points' `z`: its label, or "Series 2" for
 * the second series when it has none, so two unlabelled series stay tellable
 * apart within one layer.
 */
function seriesName(series: UPlotSeries, i: number): string {
  return authoredLabel(series.label, false) ?? `Series ${i}`;
}

/**
 * The `name` of a layer of the series' own, spread into the layer: its label,
 * or nothing when it has none.
 *
 * Never a layer's `title`: MAIDR reads that as the chart's title, which the
 * chart's own `.u-title` or the `title` option gives. And never the "Series 2"
 * {@link seriesName} falls back to: uPlot draws "Value" for an unlabelled
 * series, not that, so a layer named by it would be announced by a name the
 * chart never shows. Left unnamed, the layer is announced by its plot type.
 *
 * @param series - The series
 * @returns `{ name }`, or an empty object
 */
function layerName(series: UPlotSeries): { name?: string } {
  const label = authoredLabel(series.label, false);
  return label === undefined ? {} : { name: label };
}

/**
 * A series label the author wrote. uPlot fills an unlabelled series in with
 * 'Value' ('Time' for the x series of a time scale), so taken at face value
 * every unlabelled series and axis would be announced by the same word and a
 * reader moving between two lines could not tell them apart.
 */
function authoredLabel(label: unknown, time: boolean): string | undefined {
  const text = stringLabel(label);
  return text === 'Value' || (time && text === 'Time') ? undefined : text;
}

function stringLabel(label: unknown): string | undefined {
  if (typeof label !== 'string') {
    return undefined;
  }
  const trimmed = label.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/** uPlot writes its `title` option into a `.u-title` div and keeps it nowhere else. */
function readTitle(u: UPlotInstance): string | undefined {
  const text = u.root.querySelector('.u-title')?.textContent ?? '';
  const trimmed = text.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function toFinite(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
