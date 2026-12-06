/**
 * A chart on `anychart.scales.dateTime()` was announced by the numbers AnyChart
 * keeps each position as: "When is 1,705,276,800,000, Count is 3", under a
 * tick that says "15 Jan". AnyChart 8.13 hands back what the page wrote, so a
 * `Date` was announced as its `toString()` and a scatter of date strings put
 * every point at 0. Read in Chromium against AnyChart 8.13.0 and 9.0.0, in
 * America/Chicago and Asia/Seoul, for a line, a scatter, a column and a bar.
 *
 * AnyChart draws its dates in UTC unless the page sets
 * `anychart.format.outputTimezone()`, so the default cases are built in UTC
 * and the zone-setting cases from local date fields.
 */

import type { AnyChartInstance, AnyChartIterator, AnyChartSeries } from '@adapters/anychart/types';
import type { BarPoint, BoxPoint, CandlestickPoint, DumbbellData, LinePoint, MaidrLayer, ScatterPoint } from '@type/grammar';
import { anyChartToMaidr, extractRawRows } from '@adapters/anychart/converters';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { Orientation, TraceType } from '@type/grammar';
import { FormatUtil } from '@util/format';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>');
Object.assign(globalThis, {
  document: dom.window.document,
  window: dom.window,
  HTMLElement: dom.window.HTMLElement,
  SVGElement: dom.window.SVGElement,
  Node: dom.window.Node,
});

afterEach(() => {
  delete (globalThis as { anychart?: unknown }).anychart;
});

/**
 * An iterator over the series' rows.
 *
 * @param rows - The rows to hand out
 * @returns The iterator
 */
function createIterator(rows: Array<Record<string, unknown>>): AnyChartIterator {
  let index = -1;
  return {
    advance: () => ++index < rows.length,
    get: (field: string) => rows[index]?.[field],
    getIndex: () => index,
    getRowsCount: () => rows.length,
    reset: () => {
      index = -1;
    },
  };
}

/**
 * A drawn chart of one series over the given positions.
 *
 * @param chartType - What `getType()` answers: `line`, `scatter`, `column`, `bar`
 * @param seriesType - What the series answers
 * @param xs - Each row's `x`, as the page wrote it (or as AnyChart 9 hands it back)
 * @param scaleType - The x scale's kind
 * @returns The chart's only layer
 */
function layerOf(chartType: string, seriesType: string, xs: unknown[], scaleType = 'date-time'): MaidrLayer {
  return layerOfRows(chartType, seriesType, xs.map((x, i) => ({ x, value: i + 3 })), scaleType);
}

/**
 * A drawn chart of one series of the given rows.
 *
 * @param chartType - What `getType()` answers
 * @param seriesType - What the series answers
 * @param rows - The series' rows
 * @param scaleType - The x scale's kind
 * @returns The chart's only layer
 */
function layerOfRows(chartType: string, seriesType: string, rows: Array<Record<string, unknown>>, scaleType = 'date-time'): MaidrLayer {
  const scale = { getType: () => scaleType, inverted: () => chartType === 'bar' };
  // AnyChart's accessors are methods, which fail when called off their object.
  function xScale(this: { scale?: unknown } | undefined): unknown {
    if (this?.scale === undefined)
      throw new TypeError('xScale called without its chart');
    return this.scale;
  }
  const series = {
    id: () => 0,
    name: () => 'Readings',
    seriesType: () => seriesType,
    getIterator: () => createIterator(rows),
    getPoint: () => ({ get: () => undefined, getIndex: () => 0, exists: () => false }),
    getStat: () => undefined,
    scale,
    xScale,
  } as AnyChartSeries;
  const chart = {
    title: () => 'Readings',
    container: () => '',
    getType: () => chartType,
    getSeriesCount: () => 1,
    getSeriesAt: (i: number) => (i === 0 ? series : null),
    scale,
    xScale,
    xAxis: () => ({ title: () => ({ text: () => 'When' }) }),
    yAxis: () => ({ title: () => ({ text: () => 'Count' }) }),
  } as unknown as AnyChartInstance;
  const maidr = anyChartToMaidr(chart);
  if (!maidr)
    throw new Error('the chart was not converted');
  return maidr.subplots[0][0].layers[0];
}

/**
 * What MAIDR announces for a position on one of a layer's axes.
 *
 * @param layer - The layer
 * @param axis - The axis
 * @param position - The position as the layer's data holds it
 * @returns The text
 */
function written(layer: MaidrLayer, axis: 'x' | 'y', position: unknown): string {
  return String(FormatUtil.resolveFormat(layer.axes?.[axis]?.format)(position as number));
}

const utcDays = [0, 1, 2].map(i => Date.UTC(2024, 0, 15 + i));
const utcHours = [0, 1, 2].map(i => Date.UTC(2024, 0, 15, 9 + i));

describe('an anychart series on a date-time scale', () => {
  it('reads a line over several days as the UTC days AnyChart draws', () => {
    const layer = layerOf('line', 'line', utcDays);
    const points = (layer.data as LinePoint[][])[0];

    expect(layer.type).toBe(TraceType.LINE);
    expect(points.map(point => point.x)).toEqual(utcDays);
    expect(layer.axes?.x).toEqual({ label: 'When', format: { type: 'date', dateOptions: { timeZone: 'UTC' } } });
    expect(points.map(point => written(layer, 'x', point.x))).toEqual(['1/15/2024', '1/16/2024', '1/17/2024']);
  });

  it('reads the time of day for points within one day', () => {
    const layer = layerOf('line', 'line', utcHours);
    const points = (layer.data as LinePoint[][])[0];

    expect(points.map(point => written(layer, 'x', point.x)))
      .toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM', '1/15/2024, 11:00 AM']);
  });

  it('reads the positions AnyChart 8.13 hands back as the page wrote them', () => {
    // A Date, a date string, a numeric string and a number, which AnyChart
    // draws at the same kind of instant.
    const layer = layerOf('line', 'line', [
      new Date(utcHours[0]),
      '2024-01-15T10:00:00Z',
      String(utcHours[2]),
    ]);

    expect((layer.data as LinePoint[][])[0].map(point => point.x)).toEqual(utcHours);
  });

  it('reads a scatter of date strings at their instants, not at 0', () => {
    const layer = layerOf('scatter', 'marker', ['2024-01-15T09:00:00Z', '2024-01-15T10:00:00Z', '2024-01-15T11:00:00Z']);
    const points = layer.data as ScatterPoint[];

    expect(layer.type).toBe(TraceType.SCATTER);
    expect(points.map(point => point.x)).toEqual(utcHours);
    expect(points.map(point => written(layer, 'x', point.x)))
      .toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM', '1/15/2024, 11:00 AM']);
  });

  it('reads a column chart\'s dates as numbers on its category axis', () => {
    const layer = layerOf('column', 'column', utcDays);
    const points = layer.data as BarPoint[];

    expect(layer.type).toBe(TraceType.BAR);
    expect(points.map(point => point.x)).toEqual(utcDays);
    expect(points.map(point => written(layer, 'x', point.x))).toEqual(['1/15/2024', '1/16/2024', '1/17/2024']);
    expect(layer.axes?.y).toEqual({ label: 'Count' });
  });

  it('reads a bar chart\'s dates on the axis they are drawn down', () => {
    const layer = layerOf('bar', 'bar', utcHours);
    const points = layer.data as BarPoint[];

    expect(layer.orientation).toBe(Orientation.HORIZONTAL);
    expect(layer.axes?.x).toEqual({ label: 'Count' });
    expect(layer.axes?.y?.label).toBe('When');
    expect(points.map(point => written(layer, 'y', point.y)).sort())
      .toEqual(['1/15/2024, 10:00 AM', '1/15/2024, 11:00 AM', '1/15/2024, 9:00 AM']);
  });

  it('reads the dates it can and announces a position that names none as written', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const layer = layerOf('line', 'line', [utcDays[0], 'not a date', utcDays[2]]);
      const points = (layer.data as LinePoint[][])[0];

      expect(points.map(point => point.x)).toEqual([utcDays[0], 'not a date', utcDays[2]]);
      expect(points.map(point => written(layer, 'x', point.x))).toEqual(['1/15/2024', 'not a date', '1/17/2024']);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('name no date'), ['not a date']);
    } finally {
      warn.mockRestore();
    }
  });

  it('names a box, a candle and a range by the date each is drawn at', () => {
    // Positions as AnyChart 8.13 hands them back: `Date`s.
    const at = utcDays.map(day => new Date(day));
    const box = layerOfRows('box', 'box', at.map((x, i) => ({ x, lowest: 1, q1: 2, median: 3 + i, q3: 6, highest: 8 })));
    const candles = layerOfRows('candlestick', 'candlestick', at.map((x, i) => ({ x, open: 10 + i, high: 14 + i, low: 9 + i, close: 12 + i })));
    const range = layerOfRows('column', 'range-column', at.map((x, i) => ({ x, low: i + 1, high: i + 4 })));

    expect(box.type).toBe(TraceType.BOX);
    expect((box.data as BoxPoint[]).map(point => point.z)).toEqual(['1/15/2024', '1/16/2024', '1/17/2024']);
    expect(candles.type).toBe(TraceType.CANDLESTICK);
    expect((candles.data as CandlestickPoint[]).map(point => point.value)).toEqual(['1/15/2024', '1/16/2024', '1/17/2024']);
    expect(range.type).toBe(TraceType.DUMBBELL);
    expect((range.data as DumbbellData).points.map(point => point.x)).toEqual(['1/15/2024', '1/16/2024', '1/17/2024']);
  });

  it('names a candle\'s time of day when the candles are less than a day apart', () => {
    const candles = layerOfRows('candlestick', 'candlestick', utcHours.map(x => ({ x, open: 10, high: 14, low: 9, close: 12 })));

    expect((candles.data as CandlestickPoint[]).map(point => point.value))
      .toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM', '1/15/2024, 11:00 AM']);
  });

  it('leaves the positions of a series it reads in no dates as AnyChart gave them', () => {
    const rows = [{ x: '2024-01-15T00:00:00Z', value: 4 }];
    const scale = { getType: () => 'date-time' };
    const series = (seriesType: string): AnyChartSeries => ({
      id: () => 0,
      name: () => seriesType,
      seriesType: () => seriesType,
      getIterator: () => createIterator(rows),
      getPoint: () => ({ get: () => undefined, getIndex: () => 0, exists: () => false }),
      getStat: () => undefined,
      xScale: () => scale,
    } as AnyChartSeries);

    expect(extractRawRows(series('stick'))[0].x).toBe('2024-01-15T00:00:00Z');
    expect(extractRawRows(series('line'))[0].x).toBe(utcDays[0]);
  });

  it('leaves a chart on an ordinal scale as it was', () => {
    const layer = layerOf('column', 'column', ['2024-01-15', '2024-01-16'], 'ordinal');

    expect((layer.data as BarPoint[]).map(point => point.x)).toEqual(['2024-01-15', '2024-01-16']);
    expect(layer.axes?.x).toEqual({ label: 'When' });
  });
});

describe('the zone an anychart chart draws its dates in', () => {
  /**
   * Sets the page's `anychart.format` as a test needs it.
   *
   * @param format - The functions to stand in
   */
  function pageFormat(format: Record<string, unknown>): void {
    Object.assign(globalThis, { anychart: { format } });
  }

  it('reads the offset outputTimezone() sets, at that offset\'s clock', () => {
    // 300 minutes behind UTC: 09:00 UTC is drawn at 04:00.
    pageFormat({ outputTimezone: () => 300 });
    const layer = layerOf('line', 'line', utcHours);

    expect(layer.axes?.x?.format?.dateOptions?.timeZone).toBe('Etc/GMT+5');
    expect(written(layer, 'x', utcHours[0])).toBe('1/15/2024, 4:00 AM');
  });

  it.each<[number, string, string]>([
    // 540 minutes ahead of UTC: 09:00 UTC is drawn at 18:00.
    [-540, 'Etc/GMT-9', '1/15/2024, 6:00 PM'],
    // 330 minutes ahead, which no Etc zone names: 09:00 UTC is drawn at 14:30.
    [-330, '+05:30', '1/15/2024, 2:30 PM'],
    // 210 minutes behind: 09:00 UTC is drawn at 05:30.
    [210, '-03:30', '1/15/2024, 5:30 AM'],
  ])('names an outputTimezone(%i) zone as %s', (offset, zone, first) => {
    pageFormat({ outputTimezone: () => offset });
    const layer = layerOf('line', 'line', utcHours);

    expect(layer.axes?.x?.format?.dateOptions?.timeZone).toBe(zone);
    expect(written(layer, 'x', utcHours[0])).toBe(first);
  });

  it('reads a chart set to the reader\'s own offset as the reader\'s own days and hours', () => {
    const days = [0, 1, 2].map(i => new Date(2024, 0, 15 + i).getTime());
    const hours = [0, 1, 2].map(i => new Date(2024, 0, 15, 9 + i).getTime());
    pageFormat({ outputTimezone: () => new Date(2024, 0, 15).getTimezoneOffset() });

    const daily = layerOf('line', 'line', days);
    const hourly = layerOf('scatter', 'marker', hours);

    expect((daily.data as LinePoint[][])[0].map(point => written(daily, 'x', point.x)))
      .toEqual(['1/15/2024', '1/16/2024', '1/17/2024']);
    expect((hourly.data as ScatterPoint[]).map(point => written(hourly, 'x', point.x)))
      .toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM', '1/15/2024, 11:00 AM']);
  });

  it('parses a date string as the page\'s AnyChart does', () => {
    // A page that set `inputDateTimeFormat('dd/MM/yyyy')`: AnyChart's parser
    // follows it, where `Date.parse` would read no date at all.
    pageFormat({
      parseDateTime: (value: string) => {
        const [day, month, year] = value.split('/').map(Number);
        return new Date(Date.UTC(year, month - 1, day));
      },
    });
    const layer = layerOf('line', 'line', ['15/01/2024', '16/01/2024', '17/01/2024']);

    expect((layer.data as LinePoint[][])[0].map(point => point.x)).toEqual(utcDays);
  });
});
