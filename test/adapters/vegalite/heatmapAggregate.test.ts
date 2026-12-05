/**
 * A heatmap whose colour is an aggregate reads its cells.
 *
 * Vega-Lite compiles `color: mean(temp)` to a column `mean_temp` and a
 * count to `__count`, and the aggregated rows carry no `temp`. The heatmap
 * read the colour by its field, so every cell of a grid of means, and of the
 * gallery's two-dimensional histograms, was announced as missing.
 */
import type { VegaLiteSpec } from '@adapters/vegalite/types';
import type { HeatmapData, MaidrLayer } from '@type/grammar';
import { vegaLiteToMaidr } from '@adapters/vegalite/converters';
import { describe, expect, it } from '@jest/globals';

/** The rows of a two by two grid as Vega aggregates them. */
const CELLS = ['a', 'b'].flatMap((x, col) => ['p', 'q'].map((y, row) => ({
  x,
  y,
  mean_temp: 10 * row + col,
  __count: 1 + 2 * row + col,
})));

function layerOf(color: Record<string, unknown>): MaidrLayer {
  const spec = {
    data: { values: CELLS },
    mark: 'rect',
    encoding: { x: { field: 'x', type: 'nominal' }, y: { field: 'y', type: 'nominal' }, color },
  };
  return vegaLiteToMaidr(spec as unknown as VegaLiteSpec).subplots[0][0].layers[0];
}

function gridOf(color: Record<string, unknown>): (number | null)[][] {
  return (layerOf(color).data as HeatmapData).points;
}

describe('vega-lite heatmap of an aggregate', () => {
  it('reads a mean from the column it is compiled to', () => {
    const grid = gridOf({ field: 'temp', type: 'quantitative', aggregate: 'mean' });

    expect(grid).toEqual([[0, 1], [10, 11]]);
  });

  it('reads a count', () => {
    const grid = gridOf({ type: 'quantitative', aggregate: 'count' });

    expect(grid).toEqual([[1, 2], [3, 4]]);
  });

  it('names a count as its legend does', () => {
    const titled = layerOf({ type: 'quantitative', aggregate: 'count', title: 'Days' });
    const untitled = layerOf({ type: 'quantitative', aggregate: 'count' });

    // "Level", the core's placeholder, before.
    expect(titled.axes?.z).toEqual({ label: 'Days' });
    expect(untitled.axes?.z).toEqual({ label: 'Count of Records' });
  });

  it('leaves a cell missing when a plain field is, or another aggregate\'s column', () => {
    const plain = gridOf({ field: 'temp', type: 'quantitative' });
    const median = gridOf({ field: 'temp', type: 'quantitative', aggregate: 'median' });

    // Not the count: nothing says the colour is one.
    expect(plain).toEqual([[null, null], [null, null]]);
    expect(median).toEqual([[null, null], [null, null]]);
  });
});
