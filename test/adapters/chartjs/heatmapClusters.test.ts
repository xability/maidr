/** The clusters a Chart.js matrix dataset declares for its rows and columns. */
import type { ChartJsChart } from '@adapters/chartjs/types';
import type { HeatmapData, MaidrLayer } from '@type/grammar';
import { extractChartData } from '@adapters/chartjs/extractor';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { TraceType } from '@type/grammar';

const CELLS = [
  { x: 'c1', y: 'a', v: 1 },
  { x: 'c2', y: 'a', v: 2 },
  { x: 'c1', y: 'b', v: 3 },
  { x: 'c2', y: 'b', v: 4 },
];

function layerFor(datasets: object[], type = 'matrix'): MaidrLayer {
  const chart = {
    canvas: { id: 'chart' },
    config: { type },
    data: { labels: ['c1', 'c2'], datasets },
    options: { scales: { x: { type: 'category' }, y: { type: 'category', reverse: true } } },
  } as unknown as ChartJsChart;
  return extractChartData(chart).maidr.subplots[0][0].layers[0] as MaidrLayer;
}

let warn: jest.SpiedFunction<typeof console.warn>;

beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  warn.mockRestore();
});

describe('declared clusters of a Chart.js matrix chart', () => {
  it('should carry clusters declared by label, with the title and name', () => {
    const xClusters = { c1: 'Control', c2: 'Treated' };

    const layer = layerFor([{ data: CELLS, maidr: { type: 'heat', xClusters, title: 'Genes', name: 'Expression' } }]);

    expect((layer.data as HeatmapData).xClusters).toEqual(xClusters);
    expect(layer).toMatchObject({ type: TraceType.HEATMAP, title: 'Genes', name: 'Expression' });
    expect(warn).not.toHaveBeenCalled();
  });

  it('should carry clusters declared as a list as they were written', () => {
    const data = layerFor([{ data: CELLS, maidr: { type: 'heat', yClusters: ['Top', null] } }]).data as HeatmapData;

    expect(data.y).toEqual(['b', 'a']);
    expect(data.yClusters).toEqual(['Top', null]);
  });

  it('should leave the payload alone without any', () => {
    const layer = layerFor([{ data: CELLS }]);

    expect(layer.data).toEqual({ x: ['c1', 'c2'], y: ['b', 'a'], points: [[3, 4], [1, 2]] });
    expect(layer).not.toHaveProperty('title');
    expect(layer).not.toHaveProperty('name');
  });

  it('should use the first declaration when several datasets carry one, and say so', () => {
    const data = layerFor([
      { data: CELLS.slice(0, 2), maidr: { type: 'heat', xClusters: ['A', 'B'] } },
      { data: CELLS.slice(2), maidr: { type: 'heat', xClusters: ['C', 'D'] } },
    ]).data as HeatmapData;

    expect(data.xClusters).toEqual(['A', 'B']);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('only the first declaration is used'));
  });

  it('should report the declaration on a dataset that draws no matrix', () => {
    const layer = layerFor([{ data: [1, 2], maidr: { type: 'heat', xClusters: ['A', 'B'] } }], 'bar');

    expect(layer.type).toBe(TraceType.BAR);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('needs a matrix dataset'));
  });
});
