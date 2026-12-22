/** The clusters an amCharts heatmap series declares for its rows and columns. */
import type { AmXYSeries } from '@adapters/amcharts/types';
import type { HeatmapData, MaidrLayer } from '@type/grammar';
import { fromXYChart } from '@adapters/amcharts/adapter';
import { groupSeries } from '@adapters/amcharts/navmap';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { TraceType } from '@type/grammar';
import { fakeChart, fakeContainerEl, fakeSeries } from './helpers';

const CELLS = [
  { categoryX: 'c1', categoryY: 'a', value: 1 },
  { categoryX: 'c2', categoryY: 'a', value: 2 },
  { categoryX: 'c1', categoryY: 'b', value: 3 },
  { categoryX: 'c2', categoryY: 'b', value: 4 },
];

function heatSeries(maidr?: unknown): AmXYSeries {
  return fakeSeries({
    className: 'ColumnSeries',
    name: 'Cells',
    userData: maidr === undefined ? undefined : { maidr },
    settings: { categoryXField: 'x', categoryYField: 'y' },
    data: CELLS,
  });
}

function layerFor(series: AmXYSeries): MaidrLayer {
  const { layers } = fromXYChart(fakeChart({ series: [series] }), fakeContainerEl('chartdiv')).subplots[0][0];
  expect(layers).toHaveLength(1);
  return layers[0];
}

let warn: jest.SpiedFunction<typeof console.warn>;

beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  warn.mockRestore();
});

describe('declared clusters of an amCharts heatmap', () => {
  it('should carry clusters declared by label, with the title and name', () => {
    const xClusters = { c1: 'Control', c2: 'Treated' };

    const layer = layerFor(heatSeries({ type: 'heat', xClusters, title: 'Genes', name: 'Expression' }));

    expect((layer.data as HeatmapData).xClusters).toEqual(xClusters);
    expect(layer).toMatchObject({ type: TraceType.HEATMAP, title: 'Genes', name: 'Expression' });
    expect(warn).not.toHaveBeenCalled();
  });

  it('should carry clusters declared as a list as they were written', () => {
    const data = layerFor(heatSeries({ type: 'heat', yClusters: ['Top', null] })).data as HeatmapData;

    expect(data.y).toEqual(['b', 'a']);
    expect(data.yClusters).toEqual(['Top', null]);
  });

  it('should leave the payload alone without any', () => {
    const layer = layerFor(heatSeries());

    expect(layer.data).toEqual({ x: ['c1', 'c2'], y: ['b', 'a'], points: [[3, 4], [1, 2]] });
    expect(layer).not.toHaveProperty('title');
    expect(layer).not.toHaveProperty('name');
  });

  it('should keep a declaring heatmap where its highlight is looked up', () => {
    const series = heatSeries({ type: 'heat', xClusters: ['A', 'B'] });

    expect(groupSeries(fakeChart({ series: [series] })).heatmapSeries).toEqual([series]);
  });

  it('should report the declaration on a series that is no heatmap', () => {
    const layer = layerFor(fakeSeries({
      className: 'ColumnSeries',
      name: 'Bars',
      userData: { maidr: { type: 'heat', xClusters: ['A', 'B'] } },
      settings: { categoryXField: 'x' },
      data: [{ categoryX: 'c1', valueY: 1 }, { categoryX: 'c2', valueY: 2 }],
    }));

    expect(layer.type).toBe(TraceType.BAR);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('declares "heat"'));
  });
});
