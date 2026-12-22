/** The clusters the AnyChart adapter's options give a heat map. */
import type { AnyChartInstance } from '@adapters/anychart/types';
import type { HeatmapData } from '@type/grammar';
import { anyChartsToMaidr, anyChartToMaidr } from '@adapters/anychart/converters';
import { describe, expect, it } from '@jest/globals';

const ROWS: Record<string, unknown>[] = [
  { x: 'c1', y: 'a', heat: 1 },
  { x: 'c2', y: 'a', heat: 2 },
  { x: 'c1', y: 'b', heat: 3 },
  { x: 'c2', y: 'b', heat: 4 },
];

function heatMap(): AnyChartInstance {
  let cursor = -1;
  return {
    title: () => 'Heat',
    container: () => '',
    getType: () => 'heat-map',
    data: () => ({
      getIterator: () => ({
        reset: () => {
          cursor = -1;
        },
        advance: () => {
          cursor += 1;
          return cursor < ROWS.length;
        },
        get: (key: string) => ROWS[cursor][key],
      }),
    }),
  } as unknown as AnyChartInstance;
}

const CLUSTERS = { xClusters: { c1: 'Control', c2: 'Treated' }, yClusters: ['Top', null] };

describe('clusters of an AnyChart heat map', () => {
  it('should carry clusters given by label and as a list', () => {
    const data = anyChartToMaidr(heatMap(), CLUSTERS)?.subplots[0][0].layers[0].data as HeatmapData;

    expect(data).toMatchObject({ y: ['a', 'b'], ...CLUSTERS });
  });

  it('should leave the payload alone without any', () => {
    const data = anyChartToMaidr(heatMap())?.subplots[0][0].layers[0].data;

    expect(data).toEqual({ x: ['c1', 'c2'], y: ['a', 'b'], points: [[1, 2], [3, 4]] });
  });

  it('should give every heat map of a figure its clusters', () => {
    const maidr = anyChartsToMaidr([[heatMap(), heatMap()]], CLUSTERS);

    expect(maidr?.subplots[0].map(subplot => subplot.layers[0].data)).toEqual([
      expect.objectContaining(CLUSTERS),
      expect.objectContaining(CLUSTERS),
    ]);
  });
});
