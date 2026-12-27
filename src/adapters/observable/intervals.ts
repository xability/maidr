/**
 * Reads the marks that draw from one value to another: error bars, bands,
 * gantt bars, waterfalls and candlesticks.
 */

import type {
  CandlestickPoint,
  ErrorBarPoint,
  GanttData,
  GanttPoint,
  LinePoint,
  MaidrLayer,
  WaterfallPoint,
} from '@type/grammar';
import type { ConversionContext, ConvertedMark } from './context';
import type { MarkFacet } from './introspect';
import type { MarkDatum, PlotScale } from './types';
import { Orientation, TraceType } from '@type/grammar';
import { axisConfig } from './context';
import { attributeNumber } from './geometry';
import { splitFacets } from './introspect';
import { asKey, isContinuous, isDiscrete, isTemporal, toNumber, valueAtPixel } from './scales';
import { stampLayer, stampSeries } from './selectors';

/** How far apart, in pixels, two marks that meet may be drawn. */
const TOUCHING = 1.5;

/** The most pixels an inset leaves between two segments of a stack. */
const WIDEST_GAP = 4;

/** An interval in a lane, in data units, and the element that draws it. */
export interface LaneInterval {
  lane: string | number;
  start: number;
  end: number;
  element: Element;
}

/**
 * Builds a gantt from intervals.
 *
 * Nested by lane, in the scale's order rather than the drawing's, so a lane
 * holding nothing is an empty row rather than a row that is not there. That is
 * a real statement about a schedule, and the one row a flat list cannot make.
 *
 * @param intervals   - The intervals, in drawn order.
 * @param laneScale   - The scale the lanes stand on.
 * @param orientation - `horz` when the intervals run along x.
 * @param context     - The conversion context.
 * @returns The layer, or `null` when no interval falls in a lane.
 */
export function buildGantt(
  intervals: readonly LaneInterval[],
  laneScale: PlotScale | undefined,
  orientation: Orientation,
  context: ConversionContext,
): ConvertedMark | null {
  const lanes = laneScale?.domain?.map(asKey) ?? [];
  const rows: GanttPoint[][] = lanes.map(() => []);
  const elements: Element[][] = lanes.map(() => []);
  for (const { lane, start, end, element } of intervals) {
    const row = lanes.indexOf(lane);
    if (row < 0)
      continue;
    rows[row].push({ x: lane, start, end });
    elements[row].push(element);
  }
  if (rows.every(row => row.length === 0))
    return null;

  const token = `L${context.layerCount++}`;
  const along = orientation === Orientation.HORIZONTAL ? context.scales.x : context.scales.y;
  const data: GanttData = { points: rows, lanes, ...(isTemporal(along) ? { unit: 'milliseconds' } : {}) };
  return {
    legend: [],
    layer: {
      id: token,
      type: TraceType.GANTT,
      orientation,
      selectors: stampSeries(elements, context.containerId, token),
      axes: axisConfig(context),
      data,
    },
  };
}

/**
 * Reads bars that stand on no baseline.
 *
 * Bars that each start where the one before ended, the first of them at zero,
 * are a waterfall. Any others are intervals, one or more to a lane. A chain
 * that only ever rises is read as intervals too: it is drawn exactly as tasks
 * that follow one another are, and its two ends say all there is to say.
 *
 * @param data        - The bars, as read.
 * @param orientation - Which axis carries the magnitude.
 * @param context     - The conversion context.
 * @returns The layer, or `null` when the bars cannot be placed.
 */
export function convertFloatingBars(
  data: readonly MarkDatum[],
  orientation: Orientation,
  context: ConversionContext,
): ConvertedMark | null {
  const vertical = orientation === Orientation.VERTICAL;
  const laneScale = vertical ? context.scales.x : context.scales.y;
  const steps = vertical && !isTemporal(context.scales.y) ? readWaterfall(data, laneScale) : null;
  if (steps) {
    const token = `L${context.layerCount++}`;
    return {
      legend: [],
      layer: {
        id: token,
        type: TraceType.WATERFALL,
        selectors: stampSeries(steps.map(({ element }) => [element]), context.containerId, token),
        axes: axisConfig(context),
        data: steps.map(({ point }) => point),
      },
    };
  }

  return buildGantt(
    data.map(({ x, yMin, yMax, element }) => ({ lane: x, start: yMin ?? 0, end: yMax ?? 0, element })),
    laneScale,
    orientation,
    context,
  );
}

/**
 * Follows a chain of bars from zero.
 *
 * A drawn bar says where its two ends are and not which it started from. The
 * chain does: a step starts at the end the one before it left off at.
 *
 * @param data  - The bars, one per category.
 * @param scale - The categorical scale.
 * @returns The steps in axis order, or `null` when they are not a waterfall.
 */
function readWaterfall(
  data: readonly MarkDatum[],
  scale: PlotScale | undefined,
): { point: WaterfallPoint; element: Element }[] | null {
  const order = scale?.domain?.map(asKey) ?? [];
  const bars = [...data].sort((a, b) => order.indexOf(a.x) - order.indexOf(b.x));
  if (bars.length < 3 || new Set(bars.map(bar => bar.x)).size < bars.length)
    return null;

  const extent = Math.max(...bars.map(bar => bar.yMax ?? 0)) - Math.min(...bars.map(bar => bar.yMin ?? 0));
  const same = (a: number, b: number): boolean => Math.abs(a - b) <= extent * 1e-6;
  const steps: { point: WaterfallPoint; element: Element }[] = [];
  let total = 0;
  let turns = false;
  for (const [index, { x, yMin = 0, yMax = 0, element }] of bars.entries()) {
    // A bar from zero up to where the chain stands restates the total. The
    // first bar is drawn that way too, and is the total the chain opens with.
    const restates = index > 0 && ((same(yMin, 0) && same(yMax, total)) || (same(yMax, 0) && same(yMin, total)));
    if (restates) {
      steps.push({ point: { x, start: 0, end: total, delta: total, kind: 'total' }, element });
      turns = true;
      continue;
    }
    const end = same(yMin, total) ? yMax : same(yMax, total) ? yMin : null;
    if (end === null)
      return null;
    const delta = Number((end - total).toPrecision(12));
    turns ||= delta < 0;
    steps.push({ point: { x, start: total, end, delta, kind: delta < 0 ? 'decrease' : 'increase' }, element });
    total = end;
  }
  return turns ? steps : null;
}

/**
 * Whether a lane's bars leave gaps or overlap, as intervals do and the
 * segments of a stack do not.
 *
 * @param data     - The mark's bars, as read.
 * @param baseline - Zero on the value axis in pixels, or `null` when the axis
 *                   does not reach it.
 * @param vertical - Whether the bars run up the page.
 * @returns True when some lane holds bars that are not a stack.
 */
export function holdsSeparateBars(
  data: readonly MarkDatum[],
  baseline: number | null,
  vertical: boolean,
): boolean {
  const lanes = new Map<string | number, [number, number][]>();
  for (const { x, element } of data) {
    const start = attributeNumber(element, vertical ? 'y' : 'x') ?? 0;
    const length = attributeNumber(element, vertical ? 'height' : 'width') ?? 0;
    // A flat bar is a zero in a stack, and meets whatever is around it.
    if (length > 0)
      lanes.set(x, [...(lanes.get(x) ?? []), [start, start + length]]);
  }
  const grounded = ([start, end]: [number, number]): boolean => baseline !== null
    && (Math.abs(start - baseline) <= TOUCHING || Math.abs(end - baseline) <= TOUCHING);
  return [...lanes.values()].some((bars) => {
    const sorted = [...bars].sort((a, b) => a[0] - b[0]);
    // Bars drawn over one another from the baseline are values, not intervals.
    return sorted.slice(1).some((bar, index) => {
      const gap = bar[0] - sorted[index][1];
      return (gap > WIDEST_GAP || gap < -TOUCHING) && !(grounded(bar) && grounded(sorted[index]));
    });
  });
}

/**
 * Builds a layer of intervals along a continuous axis, whose estimates are not
 * drawn by the mark itself.
 *
 * @param series      - Each group's samples, with the element that draws each.
 * @param orientation - `horz` when the intervals run along x.
 * @param context     - The conversion context.
 * @returns The layer.
 */
export function buildIntervalLayer(
  series: readonly { point: ErrorBarPoint; element: Element }[][],
  orientation: Orientation,
  context: ConversionContext,
): ConvertedMark {
  const token = `L${context.layerCount++}`;
  // A band is one element for all of its samples, and is named once for each.
  const elements = [...new Set(series.flat().map(sample => sample.element))];
  const selectors = stampSeries(elements.map(element => [element]), context.containerId, token);
  const data = series.map(samples => samples.map(sample => sample.point));
  return {
    role: 'interval',
    legend: [],
    layer: {
      id: token,
      type: TraceType.ERROR_BAR,
      orientation,
      selectors: series.flat().map(sample => selectors[elements.indexOf(sample.element)]),
      axes: axisConfig(context),
      data: data.length === 1 ? data[0] : data,
    },
  };
}

/**
 * Reads lines along one continuous axis that each run between two values of
 * the other.
 *
 * @param facet   - The mark's lines within one facet.
 * @param context - The conversion context.
 * @returns The layer, or `null` when every line shares an end, which is then
 *          the frame or a baseline and not a value.
 */
export function convertRuleIntervals(facet: MarkFacet, context: ConversionContext): ConvertedMark | null {
  const lines = facet.elements.map(element => ({
    element,
    x1: attributeNumber(element, 'x1'),
    x2: attributeNumber(element, 'x2'),
    y1: attributeNumber(element, 'y1'),
    y2: attributeNumber(element, 'y2'),
  }));
  const vertical = lines.every(line => line.x1 === line.x2);
  if (!vertical && !lines.every(line => line.y1 === line.y2))
    return null;
  const [position, value] = vertical ? [context.scales.x, context.scales.y] : [context.scales.y, context.scales.x];
  if (!isContinuous(position) || !isContinuous(value))
    return null;

  const spans = lines.map(line => vertical
    ? { element: line.element, at: line.x1, from: line.y1, to: line.y2 }
    : { element: line.element, at: line.y1, from: line.x1, to: line.x2 });
  if (spans.length < 2 || spans.every(span => span.from === spans[0].from) || spans.every(span => span.to === spans[0].to))
    return null;

  const samples: { point: ErrorBarPoint; element: Element }[] = [];
  for (const { element, at, from, to } of spans) {
    if (at === null || from === null || to === null)
      return null;
    const x = toNumber(valueAtPixel(position, at));
    const start = toNumber(valueAtPixel(value, from));
    const end = toNumber(valueAtPixel(value, to));
    if (x === null || start === null || end === null)
      return null;
    samples.push({ point: { x, yMin: Math.min(start, end), yMax: Math.max(start, end) }, element });
  }
  samples.sort((a, b) => Number(a.point.x) - Number(b.point.x));
  return buildIntervalLayer([samples], vertical ? Orientation.VERTICAL : Orientation.HORIZONTAL, context);
}

/** A value drawn at a place on the axis, and where its layer keeps it. */
interface Estimate {
  at: string | number;
  value: number;
  /** The line it is a point of, when a line draws it. */
  point?: LinePoint;
}

/**
 * Puts intervals together with the estimates other marks draw inside them.
 *
 * Plot draws an error bar as a rule beside a bar or a dot, and a confidence
 * band as an area beside a line, with nothing in the drawing to say they
 * belong together but where they are. An interval is given the estimate that
 * stands inside it, when every interval of the mark holds exactly one. A line
 * is given its band, since a line's points have room for one.
 *
 * @param marks - The marks of one facet, in drawn order.
 * @returns The marks, with the intervals settled.
 */
export function settleIntervals(marks: readonly ConvertedMark[]): ConvertedMark[] {
  const estimates = marks.filter(mark => mark.role === undefined).flatMap(estimateSeries);
  const bands = new Map<Estimate[], { mark: ConvertedMark; pairs: [ErrorBarPoint, Estimate][] }[]>();
  const settled = new Map<ConvertedMark, ConvertedMark>();

  for (const mark of marks) {
    if (mark.role !== 'interval')
      continue;
    const groups = intervalGroups(mark.layer);
    const orientation = mark.layer.orientation ?? Orientation.VERTICAL;
    const matched = groups.map((group) => {
      for (const candidate of estimates) {
        if (candidate.orientation !== orientation && candidate.orientation !== null)
          continue;
        const values = candidate.orientation === null && orientation === Orientation.HORIZONTAL
          ? candidate.values.map(({ at, value }) => ({ at: value, value: Number(at) }))
          : candidate.values;
        const pairs = pairIntervals(group, values);
        if (pairs)
          return { candidate, pairs };
      }
      return null;
    });
    if (groups.length === 0 || matched.includes(null))
      continue;

    const found = matched.filter(match => match !== null);
    if (found.every(({ pairs }) => pairs.every(([, estimate]) => estimate.point !== undefined))
      && new Set(mark.layer.selectors as string[]).size === groups.length) {
      for (const { candidate, pairs } of found)
        bands.set(candidate.values, [...(bands.get(candidate.values) ?? []), { mark, pairs }]);
      continue;
    }
    settled.set(mark, withEstimates(mark, found.flatMap(({ pairs }) => pairs)));
  }

  // One band to a line is the line's interval. Several are a fan, which no
  // point has room for, and each stays a layer of its own.
  const absorbed = new Set<ConvertedMark>();
  const crowded = new Set([...bands.values()].filter(on => on.length > 1).flat().map(({ mark }) => mark));
  for (const { mark, pairs } of [...bands.values()].flat()) {
    if (crowded.has(mark))
      continue;
    for (const [interval, { point }] of pairs)
      Object.assign(point!, { yMin: interval.yMin, yMax: interval.yMax });
    absorbed.add(mark);
  }

  const rest = marks.filter(mark => !absorbed.has(mark)).map(mark => settled.get(mark) ?? mark);
  // Lines across the whole plot are observations only when nothing else is
  // drawn; beside other marks they are the lines a reader measures against.
  return rest.some(mark => mark.role !== 'position')
    ? rest.filter(mark => mark.role !== 'position')
    : rest;
}

/** The interval layer with each interval's estimate filled in. */
function withEstimates(mark: ConvertedMark, pairs: [ErrorBarPoint, Estimate][]): ConvertedMark {
  const { layer } = mark;
  const known = new Map(pairs.map(([interval, estimate]) => [interval, estimate.value]));
  const fill = (point: ErrorBarPoint): ErrorBarPoint => {
    const { x, ...rest } = point;
    return { x, y: known.get(point), ...rest };
  };
  if (layer.type === TraceType.ERROR_BAR) {
    const data = layer.data as ErrorBarPoint[] | ErrorBarPoint[][];
    const filled = Array.isArray(data[0])
      ? (data as ErrorBarPoint[][]).map(group => group.map(fill))
      : (data as ErrorBarPoint[]).map(fill);
    return { ...mark, layer: { ...layer, data: filled } };
  }
  return {
    ...mark,
    layer: {
      ...layer,
      type: TraceType.ERROR_BAR,
      // A gantt names a lane's elements together; here each lane is one.
      selectors: (layer.selectors as string[]).filter((_, lane) => (layer.data as GanttData).points[lane].length > 0),
      data: pairs.map(([interval]) => fill(interval)),
    },
  };
}

/** The intervals of a layer, by group, or none when a lane holds several. */
function intervalGroups(layer: MaidrLayer): ErrorBarPoint[][] {
  if (layer.type === TraceType.ERROR_BAR) {
    const data = layer.data as ErrorBarPoint[] | ErrorBarPoint[][];
    return Array.isArray(data[0]) ? data as ErrorBarPoint[][] : [data as ErrorBarPoint[]];
  }
  const { points } = layer.data as GanttData;
  if (points.some(lane => lane.length > 1))
    return [];
  return [points.flat().map(({ x, start, end }) => ({ x, yMin: Math.min(start, end), yMax: Math.max(start, end) }))];
}

/**
 * The values a mark draws, in the series that each could be the estimates of
 * one set of intervals.
 *
 * @param mark - A converted mark.
 * @returns Its series; a scatter's points run along neither axis and so carry
 *          no orientation.
 */
function estimateSeries(mark: ConvertedMark): { values: Estimate[]; orientation: Orientation | null }[] {
  const { layer } = mark;
  switch (layer.type) {
    case TraceType.LINE:
    case TraceType.STEP:
      return (layer.data as LinePoint[][]).map(line => ({
        orientation: Orientation.VERTICAL,
        values: line.flatMap(point => typeof point.y === 'number' ? [{ at: point.x, value: point.y, point }] : []),
      }));
    case TraceType.BAR:
    case TraceType.DOT: {
      const flat = layer.orientation === Orientation.HORIZONTAL;
      return [{
        orientation: layer.orientation ?? Orientation.VERTICAL,
        values: (layer.data as { x: string | number; y: string | number }[])
          .map(({ x, y }) => flat ? { at: y, value: Number(x) } : { at: x, value: Number(y) }),
      }];
    }
    case TraceType.SCATTER:
      return [{
        orientation: null,
        values: (layer.data as { x: number; y: number }[]).map(({ x, y }) => ({ at: x, value: y })),
      }];
    default:
      return [];
  }
}

/**
 * Pairs every interval with the one value drawn at its place and inside it.
 *
 * @param intervals - The intervals.
 * @param values    - The values another mark draws.
 * @returns The pairs, or `null` when an interval has none or more than one.
 */
function pairIntervals(
  intervals: readonly ErrorBarPoint[],
  values: readonly Estimate[],
): [ErrorBarPoint, Estimate][] | null {
  // Coordinates out of a path were rounded once, so neither side is exact.
  const slack = (numbers: number[]): number => (Math.max(...numbers) - Math.min(...numbers)) * 1e-4;
  const places = intervals.map(({ x }) => x).filter(x => typeof x === 'number');
  const nearby = places.length > 1 ? slack(places) / intervals.length : 0;
  const inside = slack(intervals.flatMap(({ yMin = 0, yMax = 0 }) => [yMin, yMax]));

  const pairs: [ErrorBarPoint, Estimate][] = [];
  for (const interval of intervals) {
    const here = values.filter(({ at }) => typeof at === 'number' && typeof interval.x === 'number'
      ? Math.abs(at - interval.x) <= nearby
      : at === interval.x);
    const [estimate] = here;
    if (here.length !== 1 || estimate.value < (interval.yMin ?? 0) - inside || estimate.value > (interval.yMax ?? 0) + inside)
      return null;
    pairs.push([interval, estimate]);
  }
  return pairs;
}

/** The two rule marks of one candlestick chart, as indices into the groups. */
export interface CandleComposite {
  wick: number;
  body: number;
}

/** A line of a candlestick, in pixels. */
interface CandleLine {
  element: Element;
  at: number;
  from: number;
  to: number;
}

/** The lines of a rule mark that run up the page. */
function candleLines(facet: MarkFacet): CandleLine[] | null {
  const lines: CandleLine[] = [];
  for (const element of facet.elements) {
    const at = attributeNumber(element, 'x1');
    const from = attributeNumber(element, 'y1');
    const to = attributeNumber(element, 'y2');
    if (at === null || from === null || to === null || at !== attributeNumber(element, 'x2'))
      return null;
    lines.push({ element, at, from, to });
  }
  return lines;
}

/** Pairs each body with the wick it is drawn on. */
function pairCandles(wicks: readonly CandleLine[], bodies: readonly CandleLine[]): [CandleLine, CandleLine][] | null {
  if (bodies.length < 2 || bodies.length !== wicks.length)
    return null;
  const pairs: [CandleLine, CandleLine][] = [];
  for (const body of bodies) {
    const on = wicks.filter(wick => Math.abs(wick.at - body.at) < 0.5);
    const [wick] = on;
    if (on.length !== 1
      || Math.min(body.from, body.to) < Math.min(wick.from, wick.to) - 0.01
      || Math.max(body.from, body.to) > Math.max(wick.from, wick.to) + 0.01) {
      return null;
    }
    pairs.push([wick, body]);
  }
  return pairs;
}

/**
 * Finds the rule marks that draw candlesticks.
 *
 * Plot has no candlestick mark. Its own example draws two rules at each date,
 * a thin one from the low to the high and a thick one from the open to the
 * close. A line keeps the order its ends were given in, so the thick ones run
 * up on some days and down on others, which is what sets them apart from the
 * quartiles of a range chart, always drawn from the lower to the upper.
 *
 * @param groups  - The plot's mark groups, in draw order.
 * @param claimed - The groups already read as part of something else.
 * @returns The marks of each candlestick chart.
 */
export function candleComposites(
  groups: readonly { label: string; group: Element }[],
  claimed: ReadonlySet<number>,
): CandleComposite[] {
  const rules = groups.flatMap(({ label }, index) => label === 'rule' && !claimed.has(index) ? [index] : []);
  const found: CandleComposite[] = [];
  const taken = new Set<number>();
  for (const wick of rules) {
    for (const body of rules) {
      if (wick === body || taken.has(wick) || taken.has(body))
        continue;
      const wicks = splitFacets(groups[wick].group);
      const bodies = splitFacets(groups[body].group);
      if (wicks.length !== bodies.length)
        continue;
      const pairs = wicks.map((facet, index) =>
        pairCandles(candleLines(facet) ?? [], candleLines(bodies[index]) ?? []));
      const lines = pairs.flat().filter(pair => pair !== null).map(([, line]) => line);
      if (pairs.includes(null) || !lines.some(line => line.from < line.to) || !lines.some(line => line.from > line.to))
        continue;
      // Drawn from the low to the high or the other way, but always alike.
      const ends = pairs.flat().filter(pair => pair !== null).map(([line]) => Math.sign(line.to - line.from));
      if (new Set(ends).size !== 1)
        continue;
      taken.add(wick).add(body);
      found.push({ wick, body });
    }
  }
  return found;
}

/**
 * Reads the two marks of a candlestick chart as one layer per facet.
 *
 * @param composite - The marks, from {@link candleComposites}.
 * @param groups    - The plot's mark groups.
 * @param context   - The conversion context.
 * @returns One layer per facet that could be read.
 */
export function convertCandles(
  composite: CandleComposite,
  groups: readonly { label: string; group: Element }[],
  context: ConversionContext,
): { facet: MarkFacet; converted: ConvertedMark }[] {
  const { x, y } = context.scales;
  if (!isContinuous(y) || !(isContinuous(x) || isDiscrete(x)))
    return [];
  const bodies = splitFacets(groups[composite.body].group);
  return splitFacets(groups[composite.wick].group).flatMap((facet, index) => {
    const pairs = pairCandles(candleLines(facet) ?? [], candleLines(bodies[index]) ?? []) ?? [];
    const candles = pairs.sort(([a], [b]) => a.at - b.at).flatMap(([wick, body]) => {
      const at = valueAtPixel(x, wick.at);
      const [open, close, one, other] = [body.from, body.to, wick.from, wick.to]
        .map(pixel => toNumber(valueAtPixel(y, pixel)));
      if (at === null || open === null || close === null || one === null || other === null)
        return [];
      const [low, high] = [Math.min(one, other), Math.max(one, other)];
      const point: CandlestickPoint = {
        value: isTemporal(x) ? String(asKey(new Date(at))) : String(at),
        open,
        high,
        low,
        close,
        trend: close > open ? 'Bull' : close < open ? 'Bear' : 'Neutral',
        volatility: Number((high - low).toPrecision(12)),
      };
      return [{ point, wick: wick.element, body: body.element }];
    });
    if (candles.length === 0)
      return [];

    const token = `L${context.layerCount++}`;
    const stamp = (part: 'wick' | 'body'): string[] => candles.map((candle, candleIndex) =>
      stampLayer([candle[part]], context.containerId, `${token}-${part}-${candleIndex}`));
    return [{
      facet,
      converted: {
        legend: [],
        layer: {
          id: token,
          type: TraceType.CANDLESTICK,
          selectors: { body: stamp('body'), wick: stamp('wick') },
          axes: axisConfig(context),
          data: candles.map(({ point }) => point),
        },
      },
    }];
  });
}
