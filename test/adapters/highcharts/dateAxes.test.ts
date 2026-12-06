import type { HighchartsChart, HighchartsPoint } from '@adapters/highcharts/types';
import type { BarPoint, CandlestickPoint, LinePoint, MaidrLayer, ScatterPoint } from '@type/grammar';
import { highchartsToMaidr } from '@adapters/highcharts/adapter';
import { describe, expect, it } from '@jest/globals';
import { Orientation, TraceType } from '@type/grammar';
import { FormatUtil } from '@util/format';
import { fakeAxis, fakeChart, fakeGraphic, fakeSeries } from './helpers';

/**
 * A series on a `datetime` axis was announced by the milliseconds Highcharts
 * keeps each position as: "When is 1,705,276,800,000, Count is 3", on a chart
 * whose ticks say "Jan 15". Read in Chromium against Highcharts 13.1.1 and
 * 11.4.8, in America/Chicago and Asia/Seoul, for a line, a scatter, a column
 * and a bar.
 *
 * The dates below are built from local date fields, so each test states what
 * a reader in the zone the suite runs in is told. CI runs it west and east of
 * Greenwich.
 */

const HOUR = 36e5;

/** The settings Highcharts 12 and later resolve for a chart drawn in the browser's zone. */
const LOCAL: HighchartsChart['time'] = { timezone: undefined };

/**
 * A one-series chart on a datetime x axis.
 *
 * @param type - The series type
 * @param stamps - Each point's position, in milliseconds since 1970
 * @param time - The chart's time settings, when it has any
 * @returns The chart's only layer
 */
function dated(type: string, stamps: number[], time?: HighchartsChart['time']): MaidrLayer {
  const chart = fakeChart({
    type,
    renderToId: `dated-${type}`,
    time,
    series: [fakeSeries({
      index: 0,
      type,
      name: 'Readings',
      xAxis: fakeAxis({ isDatetimeAxis: true, options: { type: 'datetime', title: { text: 'When' } } }),
      yAxis: fakeAxis({ options: { title: { text: 'Count' } } }),
      // Highcharts 13 fills `category` with the position on an axis that has
      // no categories; Highcharts 11 leaves it out.
      data: stamps.map((x, i) => ({ x, y: i + 1, category: x } as unknown as Partial<HighchartsPoint>)),
    })],
  });
  return highchartsToMaidr(chart).subplots[0][0].layers[0];
}

/**
 * What MAIDR announces for a position on one of a layer's axes.
 *
 * @param layer - The layer
 * @param axis - The axis the position is on
 * @param position - The position as the layer's data holds it
 * @returns The text
 */
function written(layer: MaidrLayer, axis: 'x' | 'y', position: unknown): string {
  return String(FormatUtil.resolveFormat(layer.axes?.[axis]?.format)(position as number));
}

const days = [0, 1, 2].map(i => new Date(2024, 0, 15 + i).getTime());
const hours = [0, 1, 2].map(i => new Date(2024, 0, 15, 9 + i).getTime());
const utcDays = [0, 1, 2].map(i => Date.UTC(2024, 0, 15 + i));
const utcHours = [0, 1, 2].map(i => Date.UTC(2024, 0, 15, 9 + i));

describe('a highcharts series on a datetime axis', () => {
  it('reads a line over several days as dates, in the browser\'s zone when the chart draws there', () => {
    const layer = dated('line', days, LOCAL);
    const points = (layer.data as LinePoint[][])[0];

    expect(layer.type).toBe(TraceType.LINE);
    expect(points.map(point => point.x)).toEqual(days);
    expect(layer.axes?.x).toEqual({ label: 'When', format: { type: 'date' } });
    expect(points.map(point => written(layer, 'x', point.x))).toEqual(['1/15/2024', '1/16/2024', '1/17/2024']);
  });

  it('reads the time of day for points within one day', () => {
    const layer = dated('line', hours, LOCAL);
    const points = (layer.data as LinePoint[][])[0];

    expect(points.map(point => written(layer, 'x', point.x)))
      .toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM', '1/15/2024, 11:00 AM']);
  });

  it('reads a chart that sets no time zone in UTC, where Highcharts draws it', () => {
    // Read in the reader's own zone, each of these midnights was the day
    // before anywhere west of Greenwich.
    const layer = dated('line', utcDays);
    const points = (layer.data as LinePoint[][])[0];

    expect(layer.axes?.x?.format).toEqual({ type: 'date', dateOptions: { timeZone: 'UTC' } });
    expect(points.map(point => written(layer, 'x', point.x))).toEqual(['1/15/2024', '1/16/2024', '1/17/2024']);
  });

  it('reads the hours of a chart drawn in UTC as UTC hours', () => {
    const layer = dated('line', utcHours);
    const points = (layer.data as LinePoint[][])[0];

    expect(points.map(point => written(layer, 'x', point.x)))
      .toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM', '1/15/2024, 11:00 AM']);
  });

  it('reads a scatter\'s positions as dates', () => {
    const layer = dated('scatter', hours, LOCAL);
    const points = layer.data as ScatterPoint[];

    expect(layer.type).toBe(TraceType.SCATTER);
    expect(points.map(point => point.x)).toEqual(hours);
    expect(points.map(point => written(layer, 'x', point.x)))
      .toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM', '1/15/2024, 11:00 AM']);
    // The value axis counts no time and is read as it was.
    expect(layer.axes?.y).toEqual({ label: 'Count' });
  });

  it('reads a column chart\'s dates on its category axis', () => {
    const layer = dated('column', days, LOCAL);
    const points = layer.data as BarPoint[];

    expect(layer.type).toBe(TraceType.BAR);
    expect(points.map(point => written(layer, 'x', point.x))).toEqual(['1/15/2024', '1/16/2024', '1/17/2024']);
    expect(layer.axes?.y).toEqual({ label: 'Count' });
  });

  it('reads a sideways bar chart\'s dates on the axis its dates are drawn down', () => {
    const layer = dated('bar', hours, LOCAL);
    const points = layer.data as BarPoint[];

    expect(layer.orientation).toBe(Orientation.HORIZONTAL);
    // A horizontal bar carries its category on `y`, and `axes.y` names it.
    expect(layer.axes?.x).toEqual({ label: 'Count' });
    expect(layer.axes?.y?.label).toBe('When');
    expect(points.map(point => written(layer, 'y', point.y)))
      .toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM', '1/15/2024, 11:00 AM']);
  });

  it('carries a position given as a Date as the instant it stands for', () => {
    // A point given as `{ x: new Date(...) }` keeps the `Date` on its `x` and
    // its `category` (measured on Highcharts 11.4.8 and 13.1.1).
    const asDates = (type: string): MaidrLayer => highchartsToMaidr(fakeChart({
      type,
      renderToId: `dated-objects-${type}`,
      time: LOCAL,
      series: [fakeSeries({
        index: 0,
        type,
        xAxis: fakeAxis({ isDatetimeAxis: true, options: { type: 'datetime', title: { text: 'When' } } }),
        data: days.map((x, i) => ({ x: new Date(x), y: i + 1, category: new Date(x) } as unknown as Partial<HighchartsPoint>)),
      })],
    })).subplots[0][0].layers[0];

    const line = asDates('line');
    expect((line.data as LinePoint[][])[0].map(point => point.x)).toEqual(days);
    const scatter = asDates('scatter');
    expect((scatter.data as ScatterPoint[]).map(point => point.x)).toEqual(days);
    expect((scatter.data as ScatterPoint[]).map(point => written(scatter, 'x', point.x)))
      .toEqual(['1/15/2024', '1/16/2024', '1/17/2024']);
  });

  it('leaves an axis that counts no time as it was', () => {
    const chart = fakeChart({
      type: 'line',
      series: [fakeSeries({
        index: 0,
        type: 'line',
        xAxis: fakeAxis({ options: { title: { text: 'Dose' } } }),
        data: [{ x: 1, y: 2 }, { x: 2, y: 3 }],
      })],
    });
    const layer = highchartsToMaidr(chart).subplots[0][0].layers[0];

    expect(layer.axes?.x).toEqual({ label: 'Dose' });
  });
});

describe('the zone a highcharts chart draws its dates in', () => {
  /** 09:00 in Berlin on 15 January 2024, which is 08:00 UTC. */
  const berlinMorning = [0, 1, 2].map(i => Date.UTC(2024, 0, 15, 8 + i));

  it.each<[string, HighchartsChart['time'], string | undefined]>([
    ['Highcharts 12 and later: a named zone', { timezone: 'Europe/Berlin' }, 'Europe/Berlin'],
    ['Highcharts 12 and later: UTC', { timezone: 'UTC' }, 'UTC'],
    ['Highcharts 12 and later: the browser\'s zone', { timezone: undefined }, undefined],
    ['Highcharts 11: the default', { useUTC: true, options: {} }, 'UTC'],
    ['Highcharts 11: useUTC off, by the chart or by the old global option', { useUTC: false, options: {} }, undefined],
    ['Highcharts 11: a named zone', { useUTC: true, options: { timezone: 'Europe/Berlin' } }, 'Europe/Berlin'],
    ['Highcharts 11: a fixed offset behind UTC', { useUTC: true, timezoneOffset: 300, options: {} }, 'Etc/GMT+5'],
    ['Highcharts 11: a fixed offset ahead of UTC', { useUTC: true, timezoneOffset: -540, options: {} }, 'Etc/GMT-9'],
    ['Highcharts 11: an offset that is no whole hour', { useUTC: true, timezoneOffset: -330, options: {} }, 'UTC'],
  ])('%s', (_, time, timeZone) => {
    const layer = dated('line', berlinMorning, time);

    expect(layer.axes?.x?.format?.dateOptions?.timeZone).toBe(timeZone);
  });

  it('reads a chart drawn in a named zone at that zone\'s clock', () => {
    const layer = dated('scatter', berlinMorning, { timezone: 'Europe/Berlin' });
    const points = layer.data as ScatterPoint[];

    expect(points.map(point => written(layer, 'x', point.x)))
      .toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM', '1/15/2024, 11:00 AM']);
  });

  it('reads a fixed offset as Highcharts 11 draws it', () => {
    // Five hours behind UTC: 08:00 UTC is drawn at 03:00.
    const layer = dated('line', berlinMorning, { useUTC: true, timezoneOffset: 300, options: {} });
    const points = (layer.data as LinePoint[][])[0];

    expect(written(layer, 'x', points[0].x)).toBe('1/15/2024, 3:00 AM');
  });
});

describe('a highcharts candlestick on a datetime axis', () => {
  /**
   * A price chart of one candle per stamp.
   *
   * @param stamps - Each candle's position
   * @param time - The chart's time settings
   * @returns The candlestick layer
   */
  function candles(stamps: number[], time?: HighchartsChart['time']): MaidrLayer {
    const chart = fakeChart({
      renderToId: 'dated-candles',
      time,
      series: [fakeSeries({
        index: 0,
        type: 'candlestick',
        name: 'Price',
        xAxis: fakeAxis({ isDatetimeAxis: true, options: { type: 'datetime', title: { text: 'Day' } } }),
        data: stamps.map(x => ({ x, category: x, open: 10, high: 14, low: 9, close: 12, graphic: fakeGraphic() })) as never,
      })],
    });
    return highchartsToMaidr(chart).subplots[0][0].layers[0];
  }

  it('names each candle by the day the axis draws it at', () => {
    const layer = candles(days, LOCAL);

    expect((layer.data as CandlestickPoint[]).map(candle => candle.value))
      .toEqual(['Jan 15, 2024', 'Jan 16, 2024', 'Jan 17, 2024']);
    // The dates are text already; a date format would read them again.
    expect(layer.axes?.x).toEqual({ label: 'Day' });
  });

  it('names the day in UTC on a chart that sets no time zone', () => {
    const layer = candles(utcDays);

    expect((layer.data as CandlestickPoint[]).map(candle => candle.value))
      .toEqual(['Jan 15, 2024', 'Jan 16, 2024', 'Jan 17, 2024']);
  });

  it('names the time of day for candles within one day', () => {
    const layer = candles([hours[0], hours[0] + HOUR], LOCAL);

    expect((layer.data as CandlestickPoint[]).map(candle => candle.value))
      .toEqual(['Jan 15, 2024, 09:00 AM', 'Jan 15, 2024, 10:00 AM']);
  });
});
