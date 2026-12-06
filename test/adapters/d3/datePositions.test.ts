/**
 * @jest-environment jsdom
 */

/**
 * Positions that are `Date`s are announced as the dates a time scale draws.
 *
 * A time series is handed to D3 as `Date`s, and an accessor hands the binder
 * the same `Date`. The binders passed it on, and the `maidr-data` attribute's
 * JSON turned it into its ISO form in UTC: a point drawn at "Jan 15" was
 * announced "2024-01-15T06:00:00.000Z" in Chicago and
 * "2024-01-14T15:00:00.000Z" in Seoul. A heatmap announced the `Date`'s
 * `toString()`.
 *
 * The dates are built from local fields, so the suite reads the same in any
 * zone it is run in; the one chart drawn in UTC names UTC in its format.
 */

import type { D3BinderResult } from '@adapters/d3/types';
import type { AxisFormat, HeatmapData, Maidr, MaidrLayer } from '@type/grammar';
import { bindD3Area } from '@adapters/d3/binders/area';
import { bindD3Bar } from '@adapters/d3/binders/bar';
import { bindD3Candlestick } from '@adapters/d3/binders/candlestick';
import { bindD3Heatmap } from '@adapters/d3/binders/heatmap';
import { bindD3Histogram } from '@adapters/d3/binders/histogram';
import { bindD3Line } from '@adapters/d3/binders/line';
import { bindD3Scatter } from '@adapters/d3/binders/scatter';
import { bindD3Segmented } from '@adapters/d3/binders/segmented';
import { bindD3Smooth } from '@adapters/d3/binders/smooth';
import { bindD3Subplots } from '@adapters/d3/binders/subplots';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { Orientation, TraceType } from '@type/grammar';
import { FormatUtil } from '@util/format';

const SVG_NS = 'http://www.w3.org/2000/svg';

const globals = globalThis as unknown as Record<string, unknown>;
globals.SVGRectElement = globals.SVGElement;
globals.SVGPathElement = class SVGPathElementStub {};
globals.SVGImageElement = class SVGImageElementStub {};

/** Midnight on 15, 16 and 17 January, and nine to eleven on the 15th, the reader's own. */
const DAYS = [15, 16, 17].map(day => new Date(2024, 0, day));
const HOURS = [9, 10, 11].map(hour => new Date(2024, 0, 15, hour));
/** The same three days at midnight UTC, as `d3.utcParse` gives them. */
const UTC_DAYS = [15, 16, 17].map(day => new Date(Date.UTC(2024, 0, day)));

const DAYS_READ = ['1/15/2024', '1/16/2024', '1/17/2024'];
const HOURS_READ = ['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM', '1/15/2024, 11:00 AM'];

const instants = (dates: Date[]): number[] => dates.map(date => date.getTime());

afterEach(() => {
  document.body.innerHTML = '';
});

/**
 * An SVG holding one mark per datum, each bound the way
 * `selectAll(tag).data(...).join(tag)` leaves it.
 */
function svgOf(tag: string, className: string, data: unknown[], parent?: Element): SVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.id = 'chart';
  const host = parent ?? svg;
  for (const datum of data) {
    const mark = document.createElementNS(SVG_NS, tag);
    mark.setAttribute('class', className);
    (mark as unknown as { __data__: unknown }).__data__ = datum;
    host.appendChild(mark);
  }
  if (parent === undefined) {
    document.body.appendChild(svg);
  }
  return svg;
}

/** The layer as the page carries it: read back from the `maidr-data` attribute. */
function carried(svg: Element): MaidrLayer {
  const maidr = JSON.parse(svg.getAttribute('maidr-data') ?? 'null') as Maidr;
  return maidr.subplots[0][0].layers[0];
}

/** Every value a layer's points hold under a key. */
function held(layer: MaidrLayer, key: string): (string | number)[] {
  const points = (layer.data as unknown[]).flat() as Record<string, string | number>[];
  return points.map(point => point[key]);
}

/** What the reader hears for values on one axis of a layer. */
function read(layer: MaidrLayer, axis: 'x' | 'y', values: (string | number)[]): string[] {
  return values.map(FormatUtil.resolveFormat(layer.axes?.[axis]?.format));
}

function rows(dates: unknown[]): { date: unknown; value: number }[] {
  return dates.map((date, i) => ({ date, value: i + 1 }));
}

function lineOver(dates: unknown[], x?: { label: string; format?: AxisFormat }, format?: AxisFormat): MaidrLayer {
  const svg = svgOf('path', 'line', [rows(dates)]);
  bindD3Line(svg, {
    selector: 'path.line',
    axes: { x: x ?? 'When', y: 'Value' },
    x: 'date',
    y: 'value',
    ...(format ? { format } : {}),
  });
  return carried(svg);
}

describe('d3 binders over positions that are Dates', () => {
  it('announces a line over days as the days a time scale draws', () => {
    const layer = lineOver(DAYS);

    expect(held(layer, 'x')).toEqual(instants(DAYS));
    expect(layer.axes?.x).toEqual({ label: 'When', format: { type: 'date' } });
    expect(read(layer, 'x', held(layer, 'x'))).toEqual(DAYS_READ);
    expect(layer.axes?.y).toEqual({ label: 'Value' });
  });

  it('announces the time of day on a line over the hours of one day', () => {
    const layer = lineOver(HOURS);

    expect(read(layer, 'x', held(layer, 'x'))).toEqual(HOURS_READ);
  });

  it('hands the same layer to a caller that applies the data itself', () => {
    const svg = svgOf('path', 'line', [rows(HOURS)]);

    const result: D3BinderResult = bindD3Line(svg, { selector: 'path.line', x: 'date', y: 'value', autoApply: false });

    expect(svg.hasAttribute('maidr-data')).toBe(false);
    expect(result.layer).toBe(result.maidr.subplots[0][0].layers[0]);
    expect(held(result.layer, 'x')).toEqual(instants(HOURS));
    expect(read(result.layer, 'x', held(result.layer, 'x'))).toEqual(HOURS_READ);
  });

  it('announces a bar chart over days and over hours', () => {
    const days = svgOf('rect', 'bar', rows(DAYS));
    bindD3Bar(days, { selector: 'rect.bar', x: 'date', y: 'value' });
    const hours = svgOf('rect', 'bar', rows(HOURS));
    bindD3Bar(hours, { selector: 'rect.bar', x: 'date', y: 'value' });

    expect(read(carried(days), 'x', held(carried(days), 'x'))).toEqual(DAYS_READ);
    expect(read(carried(hours), 'x', held(carried(hours), 'x'))).toEqual(HOURS_READ);
  });

  it('announces the dates down the page of a horizontal bar chart', () => {
    const svg = svgOf('rect', 'bar', rows(DAYS));
    bindD3Bar(svg, { selector: 'rect.bar', orientation: Orientation.HORIZONTAL, x: 'value', y: 'date' });
    const layer = carried(svg);

    expect(read(layer, 'y', held(layer, 'y'))).toEqual(DAYS_READ);
    expect(layer.axes?.x).toBeUndefined();
  });

  it('announces a scatter plot over hours', () => {
    const svg = svgOf('circle', 'dot', rows(HOURS));
    bindD3Scatter(svg, { selector: 'circle.dot', axes: { x: 'When', y: 'Value' }, x: 'date', y: 'value' });
    const layer = carried(svg);

    expect(layer.type).toBe(TraceType.SCATTER);
    expect(held(layer, 'x')).toEqual(instants(HOURS));
    expect(read(layer, 'x', held(layer, 'x'))).toEqual(HOURS_READ);
    expect(layer.axes?.y).toEqual({ label: 'Value' });
  });

  it('announces an area chart over days', () => {
    const svg = svgOf('path', 'area', [rows(DAYS)]);
    bindD3Area(svg, { selector: 'path.area', x: 'date', y: 'value' });
    const layer = carried(svg);

    expect(read(layer, 'x', held(layer, 'x'))).toEqual(DAYS_READ);
  });

  it('announces stacked bars over days', () => {
    const svg = svgOf('rect', 'seg', ['a', 'b'].flatMap(fill => DAYS.map((x, i) => ({ x, y: i + 1, fill }))));
    bindD3Segmented(svg, { selector: 'rect.seg', type: TraceType.STACKED, x: 'x', y: 'y', fill: 'fill' });
    const layer = carried(svg);

    expect(read(layer, 'x', held(layer, 'x'))).toEqual([...DAYS_READ, ...DAYS_READ]);
  });

  it('announces a candlestick chart over days and over hours', () => {
    const candles = (dates: Date[]): MaidrLayer => {
      const svg = svgOf('rect', 'candle', dates.map(date => ({ date, open: 1, high: 3, low: 0, close: 2 })));
      bindD3Candlestick(svg, { selector: 'rect.candle', value: 'date', open: 'open', high: 'high', low: 'low', close: 'close' });
      return carried(svg);
    };
    const days = candles(DAYS);
    const hours = candles(HOURS);

    // The grammar types a candle's value as text, so it is the ISO instant.
    expect(held(days, 'value')).toEqual(DAYS.map(day => day.toISOString()));
    expect(read(days, 'x', held(days, 'value'))).toEqual(DAYS_READ);
    expect(read(hours, 'x', held(hours, 'value'))).toEqual(HOURS_READ);
    expect(days.axes?.y).toBeUndefined();
  });

  it('announces the edges of a histogram binned over hours', () => {
    const bins = HOURS.slice(0, 2).map((x0, i) => Object.assign([1, 2], { x0, x1: HOURS[i + 1] }));
    const svg = svgOf('rect', 'bin', bins);
    bindD3Histogram(svg, { selector: 'rect.bin', x: 'x0', y: bin => (bin as unknown[]).length });
    const layer = carried(svg);

    expect(held(layer, 'xMin')).toEqual(instants(HOURS.slice(0, 2)));
    expect(read(layer, 'x', held(layer, 'xMin'))).toEqual(HOURS_READ.slice(0, 2));
    expect(read(layer, 'x', held(layer, 'xMax'))).toEqual(HOURS_READ.slice(1));
  });

  it('leaves out a zero-width bin whose Date edges are equal', () => {
    const edge = (date: Date): Date => new Date(date.getTime());
    const bins = [
      Object.assign([1, 2], { x0: edge(HOURS[0]), x1: edge(HOURS[1]) }),
      Object.assign([3], { x0: edge(HOURS[1]), x1: edge(HOURS[1]) }),
    ];
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const svg = svgOf('rect', 'bin', bins);
    bindD3Histogram(svg, { selector: 'rect.bin', x: 'x0', y: bin => (bin as unknown[]).length });
    const layer = carried(svg);

    expect(held(layer, 'xMin')).toEqual([HOURS[0].getTime()]);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('announces a smooth curve over days', () => {
    const svg = svgOf('circle', 'smooth', DAYS.map((x, i) => ({ x, y: i + 1, svg_x: i * 10, svg_y: 50 })));
    bindD3Smooth(svg, { selector: 'circle.smooth', x: 'x', y: 'y', svgX: 'svg_x', svgY: 'svg_y' });
    const layer = carried(svg);

    expect(held(layer, 'x')).toEqual(instants(DAYS));
    expect(read(layer, 'x', held(layer, 'x'))).toEqual(DAYS_READ);
  });

  it('announces the time of day in a panel of a multi-panel figure', () => {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.id = 'chart';
    const panel = document.createElementNS(SVG_NS, 'g');
    panel.setAttribute('class', 'trend');
    svg.appendChild(panel);
    svgOf('path', 'line', [rows(HOURS)], panel);
    document.body.appendChild(svg);

    const result = bindD3Subplots(svg, {
      subplots: [[{ chartType: 'line', root: 'g.trend', config: { selector: 'path.line', x: 'date', y: 'value' } }]],
    });

    const layer = carried(svg);
    expect(read(layer, 'x', held(layer, 'x'))).toEqual(HOURS_READ);
    expect(result.layers[0]).toBe(result.maidr.subplots[0][0].layers[0]);
  });
});

describe('d3 binders and the format a chart declares', () => {
  it('reads a chart drawn on a utc scale in UTC when its format says so', () => {
    const layer = lineOver(UTC_DAYS, { label: 'When', format: { type: 'date', dateOptions: { timeZone: 'UTC' } } });

    expect(layer.axes?.x?.format).toEqual({ type: 'date', dateOptions: { timeZone: 'UTC' } });
    expect(read(layer, 'x', held(layer, 'x'))).toEqual(DAYS_READ);
  });

  it('keeps the fields a declared date format names', () => {
    const format: AxisFormat = { type: 'date', dateOptions: { month: 'short', day: 'numeric' } };

    const layer = lineOver(HOURS, { label: 'When', format });

    expect(layer.axes?.x?.format).toEqual(format);
    expect(read(layer, 'x', held(layer, 'x'))).toEqual(['Jan 15', 'Jan 15', 'Jan 15']);
  });

  it('keeps a format the chart wrote as a function', () => {
    const format: AxisFormat = { function: 'return new Date(value).getFullYear() + "!"' };

    const layer = lineOver(DAYS, { label: 'When', format });

    expect(layer.axes?.x?.format).toEqual(format);
  });

  it('does not read a date through the number format meant for the values', () => {
    const layer = lineOver(DAYS, undefined, { type: 'fixed', decimals: 1 });

    expect(read(layer, 'x', held(layer, 'x'))).toEqual(DAYS_READ);
    expect(layer.axes?.y?.format).toEqual({ type: 'fixed', decimals: 1 });
  });

  it('adds the time of day to epoch milliseconds declared as dates', () => {
    const layer = lineOver(instants(HOURS), { label: 'When', format: { type: 'date' } });

    expect(read(layer, 'x', held(layer, 'x'))).toEqual(HOURS_READ);
  });

  it('leaves epoch milliseconds the chart does not declare as dates alone', () => {
    const layer = lineOver(instants(DAYS));

    expect(held(layer, 'x')).toEqual(instants(DAYS));
    expect(layer.axes?.x).toEqual({ label: 'When' });
  });

  it('leaves date strings as they are written', () => {
    const layer = lineOver(['2024-01-15', '2024-01-16', '2024-01-17']);

    expect(held(layer, 'x')).toEqual(['2024-01-15', '2024-01-16', '2024-01-17']);
    expect(layer.axes?.x).toEqual({ label: 'When' });
  });

  it('gives an axis that mixes Dates with other values no date format', () => {
    const layer = lineOver([DAYS[0], 'later']);

    expect(layer.axes?.x).toEqual({ label: 'When' });
  });
});

describe('d3 heatmap over cells that are Dates', () => {
  const lanes = ['north', 'south'];

  function heatmapOver(dates: (Date | number)[], xOrder?: Date[], x: string | { label: string; format: AxisFormat } = 'When'): MaidrLayer {
    const cells = lanes.flatMap((lane, r) => dates.map((date, c) => ({ date, lane, value: r * 10 + c })));
    const svg = svgOf('rect', 'cell', cells);
    bindD3Heatmap(svg, {
      selector: 'rect.cell',
      axes: { x, y: 'Lane', fill: 'Value' },
      x: 'date',
      y: 'lane',
      value: 'value',
      ...(xOrder ? { xOrder } : {}),
    });
    return carried(svg);
  }

  it('announces its columns as the days they are drawn at', () => {
    const layer = heatmapOver(DAYS);
    const data = layer.data as HeatmapData;

    expect(data.x).toEqual(DAYS.map(day => day.toISOString()));
    expect(layer.axes?.x).toEqual({ label: 'When', format: { type: 'date' } });
    expect(read(layer, 'x', data.x)).toEqual(DAYS_READ);
    expect(data.y).toEqual(lanes);
    expect(layer.axes?.y).toEqual({ label: 'Lane' });
  });

  it('announces the time of day on columns an hour apart', () => {
    const layer = heatmapOver(HOURS);

    expect(read(layer, 'x', (layer.data as HeatmapData).x)).toEqual(HOURS_READ);
  });

  it('announces epoch milliseconds the chart declares as dates', () => {
    const layer = heatmapOver(instants(HOURS), undefined, { label: 'When', format: { type: 'date' } });

    expect(read(layer, 'x', (layer.data as HeatmapData).x)).toEqual(HOURS_READ);
  });

  it('takes a column order given as the band scale\'s domain of Dates', () => {
    const reversed = [...DAYS].reverse();

    const layer = heatmapOver(DAYS, reversed.map(day => new Date(day.getTime())));
    const data = layer.data as HeatmapData;

    expect(read(layer, 'x', data.x)).toEqual([...DAYS_READ].reverse());
    expect(data.points).toEqual([[2, 1, 0], [12, 11, 10]]);
  });
});
