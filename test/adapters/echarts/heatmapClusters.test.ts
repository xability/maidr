/**
 * @jest-environment jsdom
 */

/** The clusters the ECharts adapter's options give a heatmap. */
import type { EChartsAdapterOptions } from '@adapters/echarts/converters';
import type { EChartsInstance } from '@adapters/echarts/types';
import type { HeatmapData } from '@type/grammar';
import { createMaidrFromEChart } from '@adapters/echarts/converters';
import { describe, expect, it } from '@jest/globals';

const CELLS = [[0, 0, 1], [1, 0, 2], [0, 1, 3], [1, 1, 4]];

function dataFor(options?: EChartsAdapterOptions): HeatmapData {
  const axes: Record<string, Record<string, unknown>> = {
    xAxis: { type: 'category', data: ['c1', 'c2'] },
    yAxis: { type: 'category', data: ['a', 'b'] },
  };
  const chart: EChartsInstance = {
    getModel: () => ({
      eachSeries: callback => callback({
        subType: 'heatmap',
        name: 'series 0',
        getData: () => ({
          dimensions: ['x', 'y', 'value'],
          count: () => CELLS.length,
          getName: () => '',
          get: (dimension, index) => CELLS[index][['x', 'y', 'value'].indexOf(dimension)],
        }),
        get: () => undefined,
      }, 0),
      eachComponent: ({ mainType }, callback) => {
        const axis = axes[mainType];
        if (axis) {
          callback({ get: key => axis[key] }, 0);
        }
      },
    }),
  };
  const maidr = createMaidrFromEChart(chart, document.createElement('div'), options);
  return maidr.subplots[0][0].layers[0].data as HeatmapData;
}

describe('clusters of an ECharts heatmap', () => {
  it('should carry clusters given by label and as a list', () => {
    const data = dataFor({ xClusters: { c1: 'Control', c2: 'Treated' }, yClusters: ['Top', null] });

    expect(data.xClusters).toEqual({ c1: 'Control', c2: 'Treated' });
    expect(data.y).toEqual(['b', 'a']);
    expect(data.yClusters).toEqual(['Top', null]);
  });

  it('should leave the payload alone without any', () => {
    expect(dataFor()).toEqual({ x: ['c1', 'c2'], y: ['b', 'a'], points: [[3, 4], [1, 2]] });
  });
});
