import type { AmAxis, AmXYSeries } from '@adapters/amcharts/types';
import type { BarPoint, CandlestickPoint, LinePoint, MaidrLayer } from '@type/grammar';
import { fromAmCharts } from '@adapters/amcharts/adapter';
import { describe, expect, it } from '@jest/globals';
import { Orientation, TraceType } from '@type/grammar';
import { FormatUtil } from '@util/format';
import { fakeChart, fakeRoot, fakeSeries, fakeTimeAxis, fakeValueAxis } from './helpers';

/**
 * A series on an amCharts 5 `DateAxis` was announced by the milliseconds the
 * axis keeps each position as: "When is 1,705,298,400,000, Count is 3", under
 * a tick that says "Jan 15". Columns over a `DateAxis` were not bound at all
 * ("no supported series with data"), and a candle was named by its UTC day
 * with no time of day. Read in Chromium against amCharts 5.25.0, in
 * America/Chicago and Asia/Seoul.
 *
 * A root that names no zone draws in the reader's own, so those cases are
 * built from local date fields; the root's `utc` and `timezone` cases name
 * their zone.
 */

const days = [0, 1, 2].map(i => new Date(2024, 0, 15 + i).getTime());
const hours = [0, 1, 2].map(i => new Date(2024, 0, 15, 9 + i).getTime());
/** 09:00 in Berlin on 15 January 2024, which is 08:00 UTC. */
const berlinMorning = [0, 1, 2].map(i => Date.UTC(2024, 0, 15, 8 + i));

/**
 * The only layer of a chart of one series.
 *
 * @param series - The series
 * @returns The layer
 */
function layerOf(series: AmXYSeries): MaidrLayer {
  return fromAmCharts(fakeRoot([fakeChart({ series: [series], xLabel: 'When', yLabel: 'Count' })]))
    .subplots[0][0]
    .layers[0];
}

/**
 * A series drawn over a date axis on x, with its positions on `valueX`.
 *
 * @param className - The amCharts series class
 * @param stamps - Each position, in milliseconds since 1970
 * @param axis - The date axis
 * @returns The series
 */
function dated(className: string, stamps: number[], axis: AmAxis = fakeTimeAxis('day')): AmXYSeries {
  return fakeSeries({
    className,
    name: 'Readings',
    settings: { xAxis: axis, yAxis: fakeValueAxis(false), valueXField: 'date', valueYField: 'value' },
    data: stamps.map((valueX, i) => ({ valueX, valueY: i + 3 })),
  });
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

describe('an amcharts series on a date axis', () => {
  it('reads a line over several days as dates', () => {
    const layer = layerOf(dated('LineSeries', days));
    const points = (layer.data as LinePoint[][])[0];

    expect(layer.type).toBe(TraceType.LINE);
    expect(points.map(point => point.x)).toEqual(days);
    expect(layer.axes?.x).toEqual({ label: 'When', format: { type: 'date' } });
    expect(points.map(point => written(layer, 'x', point.x))).toEqual(['1/15/2024', '1/16/2024', '1/17/2024']);
  });

  it('reads the time of day for points within one day', () => {
    const layer = layerOf(dated('LineSeries', hours, fakeTimeAxis('hour')));
    const points = (layer.data as LinePoint[][])[0];

    expect(points.map(point => written(layer, 'x', point.x)))
      .toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM', '1/15/2024, 11:00 AM']);
  });

  it('binds columns over a date axis, read as dates', () => {
    const layer = layerOf(dated('ColumnSeries', days));
    const points = layer.data as BarPoint[];

    expect(layer.type).toBe(TraceType.BAR);
    expect(points.map(point => point.x)).toEqual(days);
    expect(points.map(point => point.y)).toEqual([3, 4, 5]);
    expect(points.map(point => written(layer, 'x', point.x))).toEqual(['1/15/2024', '1/16/2024', '1/17/2024']);
  });

  it('binds sideways columns over a date axis on y', () => {
    const series = fakeSeries({
      className: 'ColumnSeries',
      name: 'Readings',
      settings: { xAxis: fakeValueAxis(false), yAxis: fakeTimeAxis('hour'), valueXField: 'value', valueYField: 'date' },
      data: hours.map((valueY, i) => ({ valueY, valueX: i + 3 })),
    });
    const layer = layerOf(series);
    const points = layer.data as BarPoint[];

    expect(layer.orientation).toBe(Orientation.HORIZONTAL);
    expect(points.map(point => point.y)).toEqual(hours);
    expect(layer.axes?.x?.format).toBeUndefined();
    expect(points.map(point => written(layer, 'y', point.y)))
      .toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM', '1/15/2024, 11:00 AM']);
  });

  it('leaves a value axis as it was', () => {
    const layer = layerOf(dated('LineSeries', [1, 2, 3], fakeValueAxis(false)));

    expect(layer.axes?.x).toEqual({ label: 'When' });
  });
});

describe('the zone an amcharts root draws its dates in', () => {
  it('reads a root set to utc in UTC', () => {
    const utcDays = [0, 1, 2].map(i => Date.UTC(2024, 0, 15 + i));
    const layer = layerOf(dated('LineSeries', utcDays, fakeTimeAxis('day', { utc: true } as AmAxis['root'])));

    expect(layer.axes?.x?.format).toEqual({ type: 'date', dateOptions: { timeZone: 'UTC' } });
    expect(written(layer, 'x', utcDays[0])).toBe('1/15/2024');
  });

  it('reads a root with a timezone at that zone\'s clock', () => {
    const axis = fakeTimeAxis('hour', { timezone: { name: 'Europe/Berlin' } } as AmAxis['root']);
    const layer = layerOf(dated('LineSeries', berlinMorning, axis));
    const points = (layer.data as LinePoint[][])[0];

    expect(points.map(point => written(layer, 'x', point.x)))
      .toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM', '1/15/2024, 11:00 AM']);
  });
});

describe('an amcharts candlestick on a date axis', () => {
  /**
   * The candles of a price series over the given stamps.
   *
   * @param stamps - Each candle's position
   * @param axis - The date axis
   * @returns The candles
   */
  function candles(stamps: number[], axis: AmAxis): CandlestickPoint[] {
    const series = fakeSeries({
      className: 'CandlestickSeries',
      name: 'Price',
      settings: {
        xAxis: axis,
        valueXField: 'date',
        valueYField: 'close',
        openValueYField: 'open',
        highValueYField: 'high',
        lowValueYField: 'low',
      },
      data: stamps.map(valueX => ({ valueX, valueY: 12, openValueY: 10, highValueY: 14, lowValueY: 9 })),
    });
    return layerOf(series).data as CandlestickPoint[];
  }

  it('names each candle by the day the axis draws it at', () => {
    expect(candles(days, fakeTimeAxis('day')).map(candle => candle.value))
      .toEqual(['2024-01-15', '2024-01-16', '2024-01-17']);
  });

  it('names the time of day for candles within one day', () => {
    expect(candles(hours, fakeTimeAxis('hour')).map(candle => candle.value))
      .toEqual(['2024-01-15 09:00', '2024-01-15 10:00', '2024-01-15 11:00']);
  });

  it('names the day in the root\'s zone', () => {
    const axis = fakeTimeAxis('hour', { timezone: { name: 'Europe/Berlin' } } as AmAxis['root']);

    expect(candles(berlinMorning, axis).map(candle => candle.value))
      .toEqual(['2024-01-15 09:00', '2024-01-15 10:00', '2024-01-15 11:00']);
  });
});
