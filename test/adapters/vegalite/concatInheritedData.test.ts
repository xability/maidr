/**
 * The children of a concatenated spec read the data they inherit when the
 * spec is converted without a compiled view (#1830).
 *
 * A concat child with no `data` of its own draws its parent's, as a layer
 * does. With a view its rows are read from the view. Without one they are
 * read from the child's own inline values, and a child that inherits its
 * data has none, so `vegaLiteToMaidr(spec)` read every subplot as empty:
 * `data: []` for a bar, `data: [[]]` for a line.
 */
import type { VegaLiteSpec } from '@adapters/vegalite/types';
import type { MaidrLayer } from '@type/grammar';
import { vegaLiteToMaidr } from '@adapters/vegalite/converters';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

const ROWS = [
  { c: 'a', v: 3, w: 1 },
  { c: 'b', v: 5, w: 4 },
  { c: 'c', v: 2, w: 6 },
];
const C = { field: 'c', type: 'nominal' };
const V = { field: 'v', type: 'quantitative' };
const W = { field: 'w', type: 'quantitative' };
const BARS = { mark: 'bar', encoding: { x: C, y: V } };
const LINE = { mark: 'line', encoding: { x: C, y: W } };
const POINTS = { mark: 'point', encoding: { x: V, y: W } };

/**
 * Every layer of a spec converted without a view, panel by panel.
 * @param spec - The spec
 * @returns The layers, row by row of panels
 */
function layersOf(spec: Record<string, unknown>): MaidrLayer[] {
  return vegaLiteToMaidr(spec as unknown as VegaLiteSpec).subplots.flat().flatMap(subplot => subplot.layers);
}

describe('a vega-lite concat converted without a view', () => {
  let warn: jest.SpiedFunction<typeof console.warn>;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    warn.mockRestore();
  });

  it('reads each child of an hconcat from the data it inherits', () => {
    const [bars, line, points] = layersOf({ data: { values: ROWS }, hconcat: [BARS, LINE, POINTS] });

    // Before: [], [[]] and [].
    expect(bars.data).toEqual([{ x: 'a', y: 3 }, { x: 'b', y: 5 }, { x: 'c', y: 2 }]);
    expect(line.data).toEqual([[{ x: 'a', y: 1 }, { x: 'b', y: 4 }, { x: 'c', y: 6 }]]);
    expect(points.data).toEqual([{ x: 3, y: 1 }, { x: 5, y: 4 }, { x: 2, y: 6 }]);
  });

  it('says nothing of rows it could not resolve', () => {
    layersOf({ data: { values: ROWS }, vconcat: [BARS, LINE] });

    expect(warn.mock.calls.map(call => String(call[0])).filter(text => text.includes('Could not resolve'))).toEqual([]);
  });

  it('reads a wrapped concat, a nested concat and a layered child from the data above them', () => {
    const layers = layersOf({
      data: { values: ROWS },
      concat: [{ hconcat: [BARS] }, { layer: [BARS, { ...LINE, encoding: { x: C, y: V } }] }],
      columns: 2,
    });

    expect(layers.map(layer => (layer.data as unknown[]).flat().length)).toEqual([3, 3, 3]);
  });

  it('keeps a child\'s own data before the data it would inherit', () => {
    const own = [{ c: 'x', v: 9, w: 9 }];

    const [bars, line] = layersOf({ data: { values: ROWS }, hconcat: [{ ...BARS, data: { values: own } }, LINE] });

    expect(bars.data).toEqual([{ x: 'x', y: 9 }]);
    expect((line.data as unknown[][])[0]).toHaveLength(3);
  });

  it('reads a nested concat\'s children from the data its own parent gives it', () => {
    const own = [{ c: 'x', v: 9, w: 9 }];

    const [inner, outer] = layersOf({ data: { values: ROWS }, vconcat: [{ data: { values: own }, hconcat: [BARS] }, BARS] });

    expect(inner.data).toEqual([{ x: 'x', y: 9 }]);
    expect(outer.data).toHaveLength(3);
  });
});
