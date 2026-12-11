/**
 * A missing row is skipped, the way Recharts draws around one.
 *
 * `data` sometimes holds `null` or `undefined` where a row would be (a hole
 * left by a filter, or a time series that skips a sample). `withInstants`
 * hands that row on so it does not decide whether the positions are dates.
 * The readers index `item[xKey]`. On a missing row that throws
 * `TypeError: Cannot read properties of null`, and the chart is not read
 * at all (#1754).
 */
import type { RechartsAdapterConfig } from '@adapters/recharts/types';
import type { MaidrLayer } from '@type/grammar';
import { convertRechartsToMaidr } from '@adapters/recharts/converters';
import { describe, expect, it } from '@jest/globals';

const HOLE = [{ t: 1, v: 1 }, null, { t: 2, v: 2 }, undefined, { t: 3, v: 3 }];

function layerOf(config: Partial<RechartsAdapterConfig>): MaidrLayer {
  const maidr = convertRechartsToMaidr({
    id: 'c',
    xKey: 't',
    yKeys: ['v'],
    ...config,
  } as RechartsAdapterConfig);
  return maidr.subplots[0][0].layers[0];
}

describe('a missing recharts row', () => {
  it.each(['line', 'bar', 'scatter'] as const)('is left out of a %s chart', (chartType) => {
    const layer = layerOf({
      chartType,
      data: HOLE as unknown as RechartsAdapterConfig['data'],
    });
    const points = (layer.data as { x: number; y: number }[][] | { x: number; y: number }[]).flat();

    expect(points).toEqual([
      { x: 1, y: 1 },
      { x: 2, y: 2 },
      { x: 3, y: 3 },
    ]);
  });

  it('is left out of each series of a multi-series line', () => {
    const layer = layerOf({
      chartType: 'line',
      yKeys: ['v', 'w'],
      data: [
        { t: 1, v: 1, w: 10 },
        null,
        { t: 2, v: 2, w: 20 },
      ] as unknown as RechartsAdapterConfig['data'],
    });

    expect(layer.data).toEqual([
      [{ x: 1, y: 1, z: 'v' }, { x: 2, y: 2, z: 'v' }],
      [{ x: 1, y: 10, z: 'w' }, { x: 2, y: 20, z: 'w' }],
    ]);
  });

  it('is left out of a composed line', () => {
    const layer = layerOf({
      layers: [{ chartType: 'line', yKey: 'v' }],
      data: HOLE as unknown as RechartsAdapterConfig['data'],
    });
    const points = (layer.data as { x: number; y: number }[][]).flat();

    expect(points).toEqual([
      { x: 1, y: 1 },
      { x: 2, y: 2 },
      { x: 3, y: 3 },
    ]);
  });

  it('still reads the dates on either side of the hole', () => {
    const first = new Date(2024, 0, 15);
    const second = new Date(2024, 0, 17);
    const layer = layerOf({
      chartType: 'line',
      data: [
        { t: first, v: 1 },
        null,
        { t: second, v: 2 },
      ] as unknown as RechartsAdapterConfig['data'],
    });
    const points = (layer.data as { x: number; y: number }[][])[0];

    expect(points).toEqual([
      { x: first.getTime(), y: 1 },
      { x: second.getTime(), y: 2 },
    ]);
    expect(layer.axes?.x?.format).toEqual({ type: 'date' });
  });
});
