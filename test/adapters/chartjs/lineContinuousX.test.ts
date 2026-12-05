/**
 * A line chart drawn against a linear or time x scale is authored as `{x, y}`
 * objects with no `data.labels`, so there is no label to name a point's
 * position with -- and the position is not the array index either. It is the
 * datum's own coordinate, which is what the reader is looking at.
 *
 * `survivalTime` already makes that choice for the survival branch; the
 * general line/area/step path had to make it too.
 */
import type { ChartJsChart, ChartJsDataset, ChartJsOptions } from '@adapters/chartjs/types';
import type { LinePoint, MaidrLayer } from '@type/grammar';
import { extractChartData } from '@adapters/chartjs/extractor';
import { describe, expect, it } from '@jest/globals';
import { FormatUtil } from '@util/format';

/** A line chart as Chart.js leaves it after `update()`. */
function lineChart(
  datasets: Partial<ChartJsDataset>[],
  options: ChartJsOptions = {},
  labels?: (string | number)[],
): ChartJsChart {
  return {
    canvas: {} as HTMLCanvasElement,
    data: {
      ...(labels ? { labels } : {}),
      datasets: datasets as ChartJsDataset[],
    },
    options,
    config: { type: 'line' },
    getDatasetMeta: () => ({ data: [], type: 'line' }),
    setActiveElements: () => {},
  } as unknown as ChartJsChart;
}

/** The chart's layers. */
function layersOf(chart: ChartJsChart): MaidrLayer[] {
  return extractChartData(chart).maidr.subplots[0][0].layers;
}

describe('chart.js line charts on a continuous x scale', () => {
  it('announces the datum\'s own x rather than its array position', () => {
    const chart = lineChart(
      [{ label: 'S', data: [{ x: 2020, y: 5 }, { x: 2021, y: 7 }] }],
      { scales: { x: { type: 'linear' } } },
    );

    const points = layersOf(chart)[0].data as LinePoint[][];

    expect(points[0].map(point => point.x)).toEqual([2020, 2021]);
  });

  it('keeps naming a category chart\'s points by their label', () => {
    const chart = lineChart(
      [{ label: 'S', data: [5, 7] }],
      { scales: { x: {} } },
      ['Jan', 'Feb'],
    );

    const points = layersOf(chart)[0].data as LinePoint[][];

    expect(points[0].map(point => point.x)).toEqual(['Jan', 'Feb']);
  });

  it('carries a date format when the continuous x scale plots instants', () => {
    const chart = lineChart(
      [{ label: 'S', data: [{ x: 1704067200000, y: 5 }, { x: 1704153600000, y: 7 }] }],
      { scales: { x: { type: 'time' } } },
    );

    const layer = layersOf(chart)[0];

    expect((layer.data as LinePoint[][])[0].map(point => point.x))
      .toEqual([1704067200000, 1704153600000]);
    expect(layer.axes?.x?.format).toEqual({ type: 'date' });
  });

  it('reads the time of day when the instants are less than a day apart', () => {
    // A bare date format writes the day alone, so every reading of one day
    // was announced with the same x.
    const nine = new Date(2024, 0, 15, 9).getTime();
    const chart = lineChart(
      [{ label: 'S', data: [{ x: nine, y: 5 }, { x: nine + 3_600_000, y: 7 }] }],
      { scales: { x: { type: 'time' } } },
    );

    const format = layersOf(chart)[0].axes?.x?.format;

    expect(format?.dateOptions).toMatchObject({ day: 'numeric', hour: 'numeric', minute: '2-digit' });
    expect([nine, nine + 3_600_000].map(FormatUtil.resolveFormat(format)))
      .toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM']);
  });

  it('reads the time of day off labels written as date strings', () => {
    // A label, where there is one, names the point, and a time scale's
    // labels are often ISO strings. The date format parses them.
    const chart = lineChart(
      [{ label: 'S', data: [5, 7] }],
      { scales: { x: { type: 'time' } } },
      ['2024-01-15T09:00:00', '2024-01-15T10:00:00'],
    );

    const format = layersOf(chart)[0].axes?.x?.format;

    expect(['2024-01-15T09:00:00', '2024-01-15T10:00:00'].map(FormatUtil.resolveFormat(format)))
      .toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM']);
  });

  describe('a time scale whose date adapter is told a zone', () => {
    /** Midnights UTC, which Luxon's adapter draws as Jan 15 and 16 in UTC. */
    const midnights = [Date.UTC(2024, 0, 15), Date.UTC(2024, 0, 16)];

    function formatIn(zone: unknown): ReturnType<typeof layersOf>[number]['axes'] {
      const chart = lineChart(
        [{ label: 'S', data: midnights.map((x, i) => ({ x, y: i })) }],
        { scales: { x: { type: 'time', adapters: { date: { zone } } } } },
      );
      return layersOf(chart)[0].axes;
    }

    it('announces the dates in that zone', () => {
      // Read in the reader's own zone, each midnight UTC was the day before
      // anywhere west of Greenwich.
      const format = formatIn('UTC')?.x?.format;

      expect(format).toEqual({ type: 'date', dateOptions: { timeZone: 'UTC' } });
      expect(midnights.map(FormatUtil.resolveFormat(format))).toEqual(['1/15/2024', '1/16/2024']);
    });

    it('reads a named zone, a Luxon Zone object and a fixed offset', () => {
      expect(formatIn('Asia/Seoul')?.x?.format?.dateOptions).toEqual({ timeZone: 'Asia/Seoul' });
      expect(formatIn({ name: 'Europe/Berlin' })?.x?.format?.dateOptions).toEqual({ timeZone: 'Europe/Berlin' });
      expect(formatIn('UTC+3')?.x?.format?.dateOptions).toEqual({ timeZone: '+03:00' });
      expect(formatIn('utc-5:30')?.x?.format?.dateOptions).toEqual({ timeZone: '-05:30' });
      expect(formatIn({ name: 'UTC+3' })?.x?.format?.dateOptions).toEqual({ timeZone: '+03:00' });
    });

    it('names no zone for the reader\'s own, or for none', () => {
      expect(formatIn('local')?.x?.format).toEqual({ type: 'date' });
      expect(formatIn('system')?.x?.format).toEqual({ type: 'date' });
      expect(formatIn(undefined)?.x?.format).toEqual({ type: 'date' });
    });

    it('warns about a zone a date cannot be written in', () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

      expect(formatIn('Mars/Olympus')?.x?.format).toEqual({ type: 'date' });
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('Mars/Olympus'));
      warn.mockRestore();
    });

    it('keeps the zone when the time of day is read too', () => {
      const chart = lineChart(
        [{ label: 'S', data: [{ x: midnights[0], y: 1 }, { x: midnights[0] + 3_600_000, y: 2 }] }],
        { scales: { x: { type: 'time', adapters: { date: { zone: 'UTC' } } } } },
      );

      const format = layersOf(chart)[0].axes?.x?.format;

      expect([midnights[0], midnights[0] + 3_600_000].map(FormatUtil.resolveFormat(format)))
        .toEqual(['1/15/2024, 12:00 AM', '1/15/2024, 1:00 AM']);
    });

    /** Hourly readings whose labels name no zone, as Chart.js parsed them in UTC. */
    function hourly(zone: string | undefined): MaidrLayer {
      const labels = ['2024-01-15T09:00:00', '2024-01-15T10:00:00'];
      const chart = lineChart(
        [{ label: 'S', data: [1, 2] }],
        { scales: { x: { type: 'time', ...(zone ? { adapters: { date: { zone } } } : {}) } } },
        labels,
      );
      const parsed = [{ x: Date.UTC(2024, 0, 15, 9), y: 1 }, { x: Date.UTC(2024, 0, 15, 10), y: 2 }];
      chart.getDatasetMeta = () => ({ data: [], type: 'line', _parsed: parsed });
      return layersOf(chart)[0];
    }

    it('names a point by the instant the adapter parsed its label to', () => {
      // Luxon reads "2024-01-15T09:00:00" as nine in the morning in the zone
      // it is told, and draws it there. Read as the reader's own nine and
      // then written in UTC, it was announced as 4:00 PM in Denver.
      const layer = hourly('UTC');
      const read = FormatUtil.resolveFormat(layer.axes?.x?.format);

      expect((layer.data as LinePoint[][])[0].map(point => read(point.x)))
        .toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM']);
    });

    it('names the point after a gap by its own instant', () => {
      // Chart.js parses every entry, a gap included, so the instants are
      // indexed as the data is. A gap must not hand its date to the next point.
      const nine = Date.UTC(2024, 0, 15, 9);
      const chart = lineChart(
        [{ label: 'S', data: [null, 1, 2] }],
        { scales: { x: { type: 'time', adapters: { date: { zone: 'UTC' } } } } },
        ['2024-01-15T09:00:00', '2024-01-15T10:00:00', '2024-01-15T11:00:00'],
      );
      const parsed = [0, 1, 2].map(i => ({ x: nine + i * 3_600_000, y: i === 0 ? Number.NaN : i }));
      chart.getDatasetMeta = () => ({ data: [], type: 'line', _parsed: parsed });

      const points = (layersOf(chart)[0].data as LinePoint[][])[0];

      expect(points.map(point => point.x)).toEqual([nine + 3_600_000, nine + 7_200_000]);
    });

    it('keeps naming a point by its label on a scale told no zone', () => {
      const layer = hourly(undefined);
      const read = FormatUtil.resolveFormat(layer.axes?.x?.format);

      expect((layer.data as LinePoint[][])[0].map(point => point.x))
        .toEqual(['2024-01-15T09:00:00', '2024-01-15T10:00:00']);
      expect((layer.data as LinePoint[][])[0].map(point => read(point.x)))
        .toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM']);
    });
  });

  it('reads a stepped series on a linear scale the same way', () => {
    const chart = lineChart(
      [{ label: 'S', data: [{ x: 10, y: 1 }, { x: 20, y: 2 }], stepped: 'after' }],
      { scales: { x: { type: 'linear' } } },
    );

    const points = layersOf(chart)[0].data as LinePoint[][];

    expect(points[0].map(point => point.x)).toEqual([10, 20]);
  });

  it('leaves a horizontal line chart naming its categories', () => {
    // `indexAxis: 'y'` puts the categories on y, so a point's `x` is the
    // measurement, not a position to announce.
    const chart = lineChart(
      [{ label: 'S', data: [5, 7] }],
      { indexAxis: 'y', scales: { x: { type: 'linear' } } },
      ['Jan', 'Feb'],
    );

    const points = layersOf(chart)[0].data as LinePoint[][];

    expect(points[0].map(point => point.x)).toEqual(['Jan', 'Feb']);
  });
});
