/**
 * The clusters of a Highcharts heatmap: declared on the series, or read off
 * an axis nested by the grouped-categories plugin.
 *
 * Measured with highcharts-grouped-categories 1.3.4 on Highcharts 13.1.1, in
 * Chromium: a heatmap draws the groups along both axes, and `axis.categories`
 * holds one `{ name, parent }` object per inner category, in index order.
 */
import type { HeatmapData, MaidrLayer } from '@type/grammar';
import { highchartsToMaidr } from '@adapters/highcharts/adapter';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { TraceType } from '@type/grammar';
import { fakeAxis, fakeChart, fakeSeries } from './helpers';

const X = ['c0', 'c1', 'c2'];
const Y = ['A', 'B'];

/** Categories as the plugin leaves them: `[label, group]` pairs. */
function grouped(pairs: [string, string | null][]): object[] {
  return pairs.map(([name, group]) => (group === null ? { name } : { name, parent: { name: group } }));
}

interface Config {
  type?: string;
  maidr?: unknown;
  x?: unknown[];
  y?: unknown[];
  inverted?: boolean;
  xReversed?: boolean;
  yReversed?: boolean;
}

function layerFor({ type = 'heatmap', maidr, x = X, y = Y, inverted, xReversed, yReversed }: Config): MaidrLayer {
  const xAxis = fakeAxis({ categories: x, reversed: xReversed } as never);
  const yAxis = fakeAxis({ categories: y, reversed: yReversed } as never);
  const data = Y.flatMap((_, row) => X.map((__, column) => (
    { x: column, y: row, options: { value: 10 * row + column } })));
  const series = fakeSeries({
    index: 0,
    type,
    name: 'H',
    options: maidr === undefined ? {} : { custom: { maidr } },
    xAxis,
    yAxis,
    data,
  } as never);
  const chart = fakeChart({ type, inverted, series: [series], xAxis: [xAxis], yAxis: [yAxis] } as never);
  return highchartsToMaidr(chart).subplots[0][0].layers[0] as MaidrLayer;
}

const NESTED_X = grouped([['c0', 'Control'], ['c1', 'Control'], ['c2', 'Treated']]);
const NESTED_Y = grouped([['A', 'G1'], ['B', null]]);

let warn: jest.SpiedFunction<typeof console.warn>;

beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  warn.mockRestore();
});

describe('declared clusters of a Highcharts heatmap', () => {
  it('should carry clusters declared by label, with the title and name', () => {
    const xClusters = { c0: 'Control', c1: 'Control', c2: 'Treated' };

    const layer = layerFor({ maidr: { type: 'heat', xClusters, title: 'Genes', name: 'Expression' } });

    expect((layer.data as HeatmapData).xClusters).toEqual(xClusters);
    expect(layer).toMatchObject({ type: TraceType.HEATMAP, title: 'Genes', name: 'Expression' });
    expect(warn).not.toHaveBeenCalled();
  });

  it('should carry clusters declared as a list as they were written', () => {
    const data = layerFor({ maidr: { type: 'heat', yClusters: ['Top', null] } }).data as HeatmapData;

    expect(data.y).toEqual(['B', 'A']);
    expect(data.yClusters).toEqual(['Top', null]);
    expect(data).not.toHaveProperty('xClusters');
  });

  it('should leave the payload alone without any', () => {
    const layer = layerFor({});

    expect(layer.data).toEqual({ x: X, y: ['B', 'A'], points: [[10, 11, 12], [0, 1, 2]] });
    expect(layer.name).toBe('H');
    expect(layer).not.toHaveProperty('title');
  });

  it('should report the declaration on a series that draws no heatmap', () => {
    const layer = layerFor({ type: 'column', maidr: { type: 'heat', xClusters: { c0: 'Control' } } });

    expect(layer.type).not.toBe(TraceType.HEATMAP);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('maidr declaration for "heat"'));
  });
});

describe('a Highcharts heatmap on nested categories', () => {
  it('should read the groups as clusters and the inner categories as labels', () => {
    const data = layerFor({ x: NESTED_X, y: NESTED_Y }).data as HeatmapData;

    expect(data.x).toEqual(X);
    expect(data.xClusters).toEqual(['Control', 'Control', 'Treated']);
    // `A` is the bottom row, and the rows are listed from the top.
    expect(data.y).toEqual(['B', 'A']);
    expect(data.yClusters).toEqual([null, 'G1']);
  });

  it('should follow reversed axes', () => {
    const data = layerFor({ x: NESTED_X, y: NESTED_Y, xReversed: true, yReversed: true }).data as HeatmapData;

    expect(data.xClusters).toEqual(['Treated', 'Control', 'Control']);
    expect(data.yClusters).toEqual(['G1', null]);
  });

  it('should give the drawn columns the y axis groups on an inverted chart', () => {
    const data = layerFor({ x: NESTED_X, y: NESTED_Y, inverted: true, xReversed: true }).data as HeatmapData;

    expect(data.x).toEqual(Y);
    expect(data.xClusters).toEqual(['G1', null]);
    expect(data.yClusters).toEqual(['Control', 'Control', 'Treated']);
  });

  it('should prefer what the author declared, axis by axis', () => {
    const xClusters = { c0: 'Mine' };

    const data = layerFor({ x: NESTED_X, y: NESTED_Y, maidr: { type: 'heat', xClusters } }).data as HeatmapData;

    expect(data.xClusters).toEqual(xClusters);
    expect(data.yClusters).toEqual([null, 'G1']);
  });

  it('should name a group nested in another with it', () => {
    const outer = { name: '2024' };
    const x = X.map(name => ({ name, parent: { name: 'Q1', parent: outer } }));

    expect((layerFor({ x }).data as HeatmapData).xClusters).toEqual(['2024, Q1', '2024, Q1', '2024, Q1']);
  });

  it('should read plain categories the plugin wrapped as plain labels', () => {
    const data = layerFor({ x: grouped(X.map(name => [name, null])) }).data as HeatmapData;

    expect(data.x).toEqual(X);
    expect(data).not.toHaveProperty('xClusters');
  });
});
