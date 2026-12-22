/**
 * A scatter or bubble chart on a time scale is read in dates.
 *
 * A time scale plots instants, and the adapter handed each point's x over as
 * the number it is drawn at with no format on the axis, so a reader heard
 * "When is 1,705,330,800,000". A line on the same scale has carried a date
 * format since #1723; a scatter now does too, on either axis.
 */
import type { ChartJsChart, ChartJsDataset, ChartJsOptions, ChartJsParsedValue } from '@adapters/chartjs/types';
import type { MaidrLayer, ScatterPoint } from '@type/grammar';
import { extractChartData } from '@adapters/chartjs/extractor';
import { describe, expect, it } from '@jest/globals';
import { FormatUtil } from '@util/format';

/** A scatter chart as Chart.js leaves it after `update()`. */
function scatterChart(
  data: unknown[],
  options: ChartJsOptions,
  parsed?: ChartJsParsedValue[],
  type = 'scatter',
): ChartJsChart {
  return {
    canvas: {} as HTMLCanvasElement,
    data: { datasets: [{ label: 'Events', data }] as unknown as ChartJsDataset[] },
    options,
    config: { type },
    getDatasetMeta: () => ({ data: [], type, ...(parsed ? { _parsed: parsed } : {}) }),
    setActiveElements: () => {},
  } as unknown as ChartJsChart;
}

/** The chart's one layer. */
function layerOf(chart: ChartJsChart): MaidrLayer {
  return extractChartData(chart).maidr.subplots[0][0].layers[0];
}

/** Nine in the morning and two in the afternoon on 15 January, the reader's own. */
const NINE = new Date(2024, 0, 15, 9).getTime();
const TWO = new Date(2024, 0, 15, 14).getTime();

const timeX: ChartJsOptions = { scales: { x: { type: 'time' } } };

describe('chart.js scatter charts on a time scale', () => {
  it('announces an x on a time scale as a date, with the time of day', () => {
    const layer = layerOf(scatterChart([{ x: NINE, y: 3 }, { x: TWO, y: 5 }], timeX));
    const read = FormatUtil.resolveFormat(layer.axes?.x?.format);

    expect((layer.data as ScatterPoint[]).map(point => read(point.x)))
      .toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 2:00 PM']);
    expect(layer.axes?.y?.format).toBeUndefined();
  });

  it('reads points days apart as dates alone', () => {
    const days = [new Date(2024, 0, 15).getTime(), new Date(2024, 0, 17).getTime()];
    const layer = layerOf(scatterChart(days.map((x, y) => ({ x, y })), timeX));

    expect(layer.axes?.x?.format).toEqual({ type: 'date' });
    expect(days.map(FormatUtil.resolveFormat(layer.axes?.x?.format))).toEqual(['1/15/2024', '1/17/2024']);
  });

  it('names a point written as a string or a Date by its instant', () => {
    // Chart.js has parsed both; a number among strings sorted out of place
    // and a string was announced as written.
    const written = [{ x: '2024-01-15T09:00:00', y: 3 }, { x: new Date(TWO), y: 5 }];

    const parsed = layerOf(scatterChart(written, timeX, [{ x: NINE, y: 3 }, { x: TWO, y: 5 }]));
    const unparsed = layerOf(scatterChart(written, timeX));

    expect((parsed.data as ScatterPoint[]).map(point => point.x)).toEqual([NINE, TWO]);
    expect((unparsed.data as ScatterPoint[]).map(point => point.x)).toEqual([NINE, TWO]);
  });

  it('reads the scale in the zone its date adapter is told', () => {
    // Luxon reads "09:00" as nine in UTC and draws it there.
    const nineUtc = Date.UTC(2024, 0, 15, 9);
    const layer = layerOf(scatterChart(
      [{ x: '2024-01-15T09:00:00', y: 3 }, { x: '2024-01-15T10:00:00', y: 5 }],
      { scales: { x: { type: 'time', adapters: { date: { zone: 'UTC' } } } } },
      [{ x: nineUtc, y: 3 }, { x: nineUtc + 3_600_000, y: 5 }],
    ));
    const read = FormatUtil.resolveFormat(layer.axes?.x?.format);

    expect((layer.data as ScatterPoint[]).map(point => read(point.x)))
      .toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM']);
  });

  it('reads a time scale on y the same way', () => {
    const layer = layerOf(scatterChart(
      [{ x: 1, y: NINE }, { x: 2, y: TWO }],
      { scales: { y: { type: 'time' } } },
    ));
    const read = FormatUtil.resolveFormat(layer.axes?.y?.format);

    expect((layer.data as ScatterPoint[]).map(point => read(point.y)))
      .toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 2:00 PM']);
    expect(layer.axes?.x?.format).toBeUndefined();
  });

  it('keeps a bubble\'s radius beside its instant', () => {
    const layer = layerOf(scatterChart([{ x: NINE, y: 3, r: 8 }], timeX, undefined, 'bubble'));

    expect(layer.data).toEqual([{ x: NINE, y: 3, z: 8 }]);
    expect(layer.axes?.x?.format?.type).toBe('date');
  });

  it('leaves a scatter on a linear scale as it was', () => {
    const layer = layerOf(scatterChart([{ x: 1, y: 3 }, { x: 2, y: 5 }], { scales: { x: { type: 'linear' } } }));

    expect(layer.data).toEqual([{ x: 1, y: 3 }, { x: 2, y: 5 }]);
    expect(layer.axes?.x?.format).toBeUndefined();
  });
});

describe('chart.js scatter charts on a logarithmic scale', () => {
  it('declares the axis logarithmic', () => {
    const layer = layerOf(scatterChart([{ x: 1, y: 3 }, { x: 1000, y: 5 }], { scales: { x: { type: 'logarithmic' } } }));

    expect(layer.axes?.x?.scale).toBe('log');
    expect(layer.axes?.y?.scale).toBeUndefined();
  });
});
