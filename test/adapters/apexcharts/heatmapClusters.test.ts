/**
 * @jest-environment jsdom
 */

/**
 * The clusters of an ApexCharts heat map: given in the options, or read off
 * the groups drawn under a category axis.
 *
 * Measured on ApexCharts 7.6.0 in Chromium: `xaxis.group.groups` of two and
 * one columns over a three-column heat map draws the first title centred
 * between columns one and two and the second under column three.
 */
import type { ApexChartsAdapterOptions } from '@adapters/apexcharts/types';
import type { HeatmapData } from '@type/grammar';
import { apexchartsToMaidr } from '@adapters/apexcharts/adapter';
import { afterEach, describe, expect, it } from '@jest/globals';
import { fakeChart } from './helpers';

const GROUPS = [{ title: 'Control', cols: 2 }, { title: 'Treated', cols: 1 }];

function dataFor(options?: ApexChartsAdapterOptions, xaxis: Record<string, unknown> = {}): HeatmapData {
  const chart = fakeChart({
    type: 'heatmap',
    series: [{ name: 'R1', values: [1, 2, 3] }, { name: 'R2', values: [4, 5, 6] }],
    labels: ['a', 'b', 'c'],
    config: { xaxis: { type: 'category', title: {}, ...xaxis } },
  });
  return apexchartsToMaidr(chart, options).subplots[0][0].layers[0].data as HeatmapData;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('clusters of an ApexCharts heat map', () => {
  it('should carry clusters given by label and as a list', () => {
    const data = dataFor({ xClusters: { a: 'Control' }, yClusters: ['Top', null] });

    expect(data.xClusters).toEqual({ a: 'Control' });
    expect(data.y).toEqual(['R2', 'R1']);
    expect(data.yClusters).toEqual(['Top', null]);
  });

  it('should leave the payload alone without any', () => {
    expect(dataFor()).toEqual({ x: ['a', 'b', 'c'], y: ['R2', 'R1'], points: [[4, 5, 6], [1, 2, 3]] });
    // ApexCharts fills the option in with an empty list.
    expect(dataFor({}, { group: { groups: [] } })).not.toHaveProperty('xClusters');
  });

  it('should read the groups drawn under the columns', () => {
    expect(dataFor({}, { group: { groups: GROUPS } }).xClusters).toEqual(['Control', 'Control', 'Treated']);
  });

  it('should give a column past the last group no cluster', () => {
    expect(dataFor({}, { group: { groups: GROUPS.slice(0, 1) } }).xClusters).toEqual(['Control', 'Control', null]);
  });

  it('should not read groups ApexCharts does not draw, off a category axis', () => {
    expect(dataFor({}, { type: 'numeric', group: { groups: GROUPS } })).not.toHaveProperty('xClusters');
  });

  it('should prefer what the author gave', () => {
    const xClusters = { a: 'Mine' };

    expect(dataFor({ xClusters }, { group: { groups: GROUPS } }).xClusters).toEqual(xClusters);
  });
});
