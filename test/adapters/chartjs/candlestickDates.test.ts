/**
 * A candlestick is read at the day and time the chart draws it at.
 *
 * Chart.js's date adapters draw a time scale in the reader's own time zone,
 * unless the Luxon adapter is told another, and a page that builds its candles
 * with Luxon's `DateTime.fromISO` puts each one at that zone's midnight, or at
 * the hour it names. The extractor wrote each candle as its day alone, so a
 * chart of one candle per hour read every candle of a day as "2024-01-15" and
 * the description covered "2024-01-15 to 2024-01-15".
 *
 * The candles now carry their instants and the time axis a date format, which
 * the reader's browser writes in the zone the scale draws in, with the time of
 * day where candles are less than a day apart. The candles here are built from
 * local fields, so the readings are the same in any zone the suite runs in;
 * the charts told a zone are built in that zone.
 */
import type { ChartJsChart } from '@adapters/chartjs/types';
import type { AbstractTrace } from '@model/abstract';
import type { CandlestickPoint, MaidrLayer } from '@type/grammar';
import { extractChartData } from '@adapters/chartjs/extractor';
import { describe, expect, it } from '@jest/globals';
import { TraceFactory } from '@model/factory';
import { FormatUtil } from '@util/format';

/**
 * A candlestick chart on a time scale, one candle per `x`.
 *
 * @param xs - Each candle's `x`: epoch milliseconds, a `Date`, or what else a page gives
 * @param zone - The zone the scale's date adapter is told, when it is told one
 * @returns A chart shaped the way the extractor expects
 */
function candlestickChart(xs: (number | string | Date)[], zone?: string): ChartJsChart {
  return {
    canvas: { id: 'test-chart' } as unknown as HTMLCanvasElement,
    data: {
      datasets: [{
        label: 'Stock Price',
        data: xs.map(x => ({ x, o: 100, h: 110, l: 95, c: 105 })),
      }],
    },
    options: { scales: { x: { type: 'time', ...(zone ? { adapters: { date: { zone } } } : {}) } } },
    config: { type: 'candlestick' },
    getDatasetMeta: () => ({ data: [], type: 'candlestick' }),
    setActiveElements: () => {},
    update: () => {},
  };
}

/** The candlestick layer the extractor builds. */
function layerOf(chart: ChartJsChart): MaidrLayer {
  return extractChartData(chart).maidr.subplots[0][0].layers[0];
}

/** What the reader hears for each candle's place on the time axis, in order. */
function readings(chart: ChartJsChart): string[] {
  const layer = layerOf(chart);
  const format = FormatUtil.resolveFormat(layer.axes?.x?.format);
  return (layer.data as CandlestickPoint[]).map(candle => format(candle.value));
}

/** The description's "Period covered". */
function periodCovered(chart: ChartJsChart): unknown {
  const trace = TraceFactory.create(layerOf(chart)) as AbstractTrace;
  return trace.description.stats.find(stat => stat.label === 'Period covered')?.value;
}

const local = (day: number, hour = 0): number => new Date(2024, 0, day, hour).getTime();

describe('chart.js candlestick dates', () => {
  it('reads each candle on the day the reader sees it drawn', () => {
    // Midnight on 15 and 16 January where the reader is: what
    // `DateTime.fromISO('2024-01-15')` gives a page there.
    const chart = candlestickChart([local(15), local(16)]);

    expect(layerOf(chart).axes?.x?.format).toEqual({ type: 'date' });
    expect(readings(chart)).toEqual(['1/15/2024', '1/16/2024']);
  });

  it('reads the time of day of candles an hour apart', () => {
    // Every candle was read "2024-01-15".
    const chart = candlestickChart([local(15, 9), local(15, 10), local(15, 11)]);

    expect(readings(chart)).toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM', '1/15/2024, 11:00 AM']);
  });

  it('covers the period from the first candle\'s hour to the last one\'s', () => {
    // Was "2024-01-15 to 2024-01-15".
    const chart = candlestickChart([local(15, 9), local(15, 10), local(15, 13)]);

    expect(periodCovered(chart)).toBe('1/15/2024, 9:00 AM to 1/15/2024, 1:00 PM');
  });

  it('reads each candle on the day a chart told a zone draws it', () => {
    // UTC midnight on 1 and 2 January, on a scale whose Luxon adapter is told
    // UTC, which draws them on 1 and 2 January wherever the reader is.
    const chart = candlestickChart([Date.UTC(2024, 0, 1), Date.UTC(2024, 0, 2)], 'UTC');

    expect(layerOf(chart).axes?.x?.format).toEqual({ type: 'date', dateOptions: { timeZone: 'UTC' } });
    expect(readings(chart)).toEqual(['1/1/2024', '1/2/2024']);
  });

  it('reads the hour a chart told a zone draws a candle at', () => {
    const chart = candlestickChart([Date.UTC(2024, 0, 15, 9), Date.UTC(2024, 0, 15, 10)], 'UTC');

    expect(readings(chart)).toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM']);
  });

  it('reads candles whose x is a Date at the day and hour they are drawn', () => {
    // The financial plugin does not parse `x`, and its time scale draws a
    // `Date` at its instant. Each one was read as its `toString()` text:
    // "Mon Jan 15 2024 09:00:00 GMT-0600 (Central Standard Time)".
    const chart = candlestickChart([new Date(local(15, 9)), new Date(local(15, 10))]);

    expect(readings(chart)).toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM']);
  });

  it('reads a Date candle among candles that are not instants as its day', () => {
    const chart = candlestickChart([new Date(local(15, 9)), 'Tue']);

    expect((layerOf(chart).data as CandlestickPoint[]).map(candle => candle.value)).toEqual(['2024-01-15', 'Tue']);
  });

  it('leaves candles that are not all instants as they were written', () => {
    const chart = candlestickChart(['Mon', 'Tue']);

    expect(layerOf(chart).axes?.x?.format).toBeUndefined();
    expect((layerOf(chart).data as CandlestickPoint[]).map(candle => candle.value)).toEqual(['Mon', 'Tue']);
  });
});
