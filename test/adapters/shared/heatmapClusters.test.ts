import type { HeatmapData } from '@type/grammar';
import { withHeatmapClusters } from '@adapters/shared/heatmapClusters';
import { validateDeclaration } from '@adapters/shared/traceDeclaration';
import { describe, expect, jest, test } from '@jest/globals';

const DATA: HeatmapData = { x: ['a', 'b'], y: ['p'], points: [[1, 2]] };

describe('withHeatmapClusters', () => {
  test('leaves a heatmap with none declared as it was', () => {
    expect(withHeatmapClusters(DATA, undefined)).toEqual(DATA);
    expect(withHeatmapClusters(DATA, null)).toEqual(DATA);
    expect(withHeatmapClusters(DATA, {})).toEqual(DATA);
  });

  test('keeps the clusters native to the chart where the author declared none', () => {
    const native = { ...DATA, xClusters: ['A', 'B'] };
    expect(withHeatmapClusters(native, { yClusters: { p: 'P' } }))
      .toEqual({ ...native, yClusters: { p: 'P' } });
  });
});

describe('a heat declaration', () => {
  const context = { adapter: 'Test', seriesRef: 'series "s"' };

  test('is read with its clusters', () => {
    const block = { type: 'heat', xClusters: { a: 'A' }, yClusters: ['P'] };
    expect(validateDeclaration(block, context)).toEqual(block);
  });

  test('drops clusters that are neither a list nor an object, and says so', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(validateDeclaration({ type: 'heat', xClusters: 3 }, context)).toEqual({ type: 'heat' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('xClusters'));
    warn.mockRestore();
  });
});
