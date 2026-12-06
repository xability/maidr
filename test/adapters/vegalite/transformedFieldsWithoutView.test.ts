/**
 * A layer that reads a field a transform makes is left out of a spec
 * converted without a compiled view, with one warning, rather than read as
 * zeros (#1854).
 *
 * Without a view the rows are the spec's inline values, on which no
 * transform has run. A field a `calculate`, `window` or `joinaggregate`
 * makes is in none of them, and read as a number it was 0: a bar of
 * `datum.w * 2` read "Double w is 0" over bars drawn at 2 and 8.
 */
import type { VegaLiteSpec } from '@adapters/vegalite/types';
import type { BarPoint, MaidrLayer } from '@type/grammar';
import { vegaLiteToMaidr } from '@adapters/vegalite/converters';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { makeView } from './fixtures/testView';

const ROWS = [{ c: 'x', w: 1 }, { c: 'y', w: 4 }];
const C = { field: 'c', type: 'nominal' };
const DOUBLED = { calculate: 'datum.w * 2', as: 'w2' };
const BAR_W2 = { mark: 'bar', encoding: { x: C, y: { field: 'w2', type: 'quantitative' } } };
const BAR_W = { mark: 'bar', encoding: { x: C, y: { field: 'w', type: 'quantitative' } } };

/**
 * Every layer of a spec converted without a view.
 * @param spec - The spec
 * @returns The layers, panel by panel
 */
function layersOf(spec: Record<string, unknown>): MaidrLayer[] {
  return vegaLiteToMaidr(spec as unknown as VegaLiteSpec).subplots.flat().flatMap(subplot => subplot.layers);
}

describe('a vega-lite spec converted without a view that reads a transformed field', () => {
  let warn: jest.SpiedFunction<typeof console.warn>;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    warn.mockRestore();
  });

  /**
   * The warnings that name transformed fields.
   * @returns Their text
   */
  function said(): string[] {
    return warn.mock.calls.map(call => String(call[0])).filter(text => text.includes('which a transform makes'));
  }

  it('leaves out a bar of a calculated field rather than read it as zeros', () => {
    const layers = layersOf({ data: { values: ROWS }, transform: [DOUBLED], ...BAR_W2 });

    // Before: one bar layer reading y 0 and 0.
    expect(layers).toEqual([]);
    expect(said()).toHaveLength(1);
    expect(said()[0]).toContain('"w2"');
  });

  it('keeps the layers of a layered spec that read the rows as they are', () => {
    const layers = layersOf({ data: { values: ROWS }, transform: [DOUBLED], layer: [BAR_W, BAR_W2] });

    expect(layers.map(layer => (layer.data as BarPoint[]).map(point => point.y))).toEqual([[1, 4]]);
    expect(said()).toHaveLength(1);
  });

  it('reads a concat with a child that computes its field as an empty figure, not as zeros', () => {
    const layers = layersOf({ data: { values: ROWS }, hconcat: [BAR_W, { transform: [DOUBLED], ...BAR_W2 }] });

    // A concat with a child it cannot read is read as an empty figure, as
    // one with a child of an unsupported mark is.
    expect(layers).toEqual([]);
    expect(said()).toHaveLength(1);
  });

  it('leaves out a field a window makes, as a running total', () => {
    const layers = layersOf({
      data: { values: ROWS },
      transform: [{ window: [{ op: 'sum', field: 'w', as: 'total' }] }],
      mark: 'bar',
      encoding: { x: C, y: { field: 'total', type: 'quantitative' } },
    });

    expect(layers).toEqual([]);
    expect(said()[0]).toContain('"total"');
  });

  it('reads a spec whose calculated field no channel reads', () => {
    const layers = layersOf({ data: { values: ROWS }, transform: [DOUBLED], ...BAR_W, encoding: { ...BAR_W.encoding, tooltip: { field: 'w2' } } });

    expect((layers[0].data as BarPoint[]).map(point => point.y)).toEqual([1, 4]);
    expect(said()).toEqual([]);
  });

  it('reads a calculated field from the view when there is one', () => {
    const view = makeView({ data_0: ROWS.map(row => ({ ...row, w2: row.w * 2 })) });

    const [layer] = vegaLiteToMaidr({ data: { values: ROWS }, transform: [DOUBLED], ...BAR_W2 } as unknown as VegaLiteSpec, view).subplots[0][0].layers;

    expect((layer.data as BarPoint[]).map(point => point.y)).toEqual([2, 8]);
    expect(said()).toEqual([]);
  });
});
