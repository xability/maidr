/**
 * A layer that reads a field a transform makes is not read from a spec
 * converted without a compiled view, and the console says so once (#1854).
 *
 * Without a view the rows are the spec's inline values, on which no
 * transform has run. A field a `calculate`, `window` or `joinaggregate`
 * makes is in none of them, or holds what it held before the transform
 * wrote it, and read as a number it was 0: a bar of `datum.w * 2` read
 * "Double w is 0" over bars drawn at 2 and 8.
 *
 * Such a layer is left out where another layer of the chart is read. Where
 * none is, it is kept with no points, as a chart whose filter leaves it
 * nothing is, so that the reader hears "No more data to display" rather
 * than nothing.
 */
import type { VegaLiteSpec } from '@adapters/vegalite/types';
import type { BarPoint, Maidr, MaidrLayer } from '@type/grammar';
import { vegaLiteToMaidr } from '@adapters/vegalite/converters';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { TraceType } from '@type/grammar';
import { makeView } from './fixtures/testView';

const ROWS = [{ c: 'x', w: 1 }, { c: 'y', w: 4 }];
const C = { field: 'c', type: 'nominal' };
const W = { field: 'w', type: 'quantitative' };
const DOUBLED = { calculate: 'datum.w * 2', as: 'w2' };
const BAR_W2 = { mark: 'bar', encoding: { x: C, y: { field: 'w2', type: 'quantitative' } } };
const BAR_W = { mark: 'bar', encoding: { x: C, y: W } };

/**
 * A spec converted without a view.
 * @param spec - The spec
 * @returns The chart
 */
function convert(spec: Record<string, unknown>): Maidr {
  return vegaLiteToMaidr(spec as unknown as VegaLiteSpec);
}

/**
 * Every layer of a chart, panel by panel.
 * @param maidr - The chart
 * @returns The layers
 */
function layersOf(maidr: Maidr): MaidrLayer[] {
  return maidr.subplots.flat().flatMap(subplot => subplot.layers);
}

/**
 * The values each layer reads.
 * @param maidr - The chart
 * @returns Each layer's `y` values
 */
function valuesOf(maidr: Maidr): number[][] {
  return layersOf(maidr).map(layer => (layer.data as BarPoint[]).map(point => point.y as number));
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

  it('reads a bar of a calculated field with no points rather than as zeros', () => {
    const maidr = convert({ data: { values: ROWS }, transform: [DOUBLED], ...BAR_W2 });

    // Before: y 0 and 0.
    expect(valuesOf(maidr)).toEqual([[]]);
    expect(layersOf(maidr)[0].selectors).toBeUndefined();
    expect(said()).toHaveLength(1);
    expect(said()[0]).toContain('"w2"');
  });

  it('does not read a field a transform overwrites as it was before', () => {
    const maidr = convert({ data: { values: ROWS }, transform: [{ calculate: 'datum.w * 2', as: 'w' }], ...BAR_W });

    // Before: 1 and 4, where the bars are drawn at 2 and 8.
    expect(valuesOf(maidr)).toEqual([[]]);
    expect(said()[0]).toContain('"w"');
  });

  it('leaves the layer out beside one that reads the rows as they are', () => {
    const maidr = convert({ data: { values: ROWS }, transform: [DOUBLED], layer: [BAR_W, BAR_W2] });

    expect(valuesOf(maidr)).toEqual([[1, 4]]);
    expect(said()).toHaveLength(1);
  });

  it('keeps a concat\'s other child, and the child that computes its field with no points', () => {
    const maidr = convert({ data: { values: ROWS }, hconcat: [BAR_W, { transform: [DOUBLED], ...BAR_W2 }] });

    // Before: [1, 4] and [0, 0].
    expect(valuesOf(maidr)).toEqual([[1, 4], []]);
    expect(said()).toHaveLength(1);
  });

  it('does not read a field a window makes, as a running total', () => {
    const maidr = convert({
      data: { values: ROWS },
      transform: [{ window: [{ op: 'sum', field: 'w', as: 'total' }] }],
      mark: 'bar',
      encoding: { x: C, y: { field: 'total', type: 'quantitative' } },
    });

    expect(valuesOf(maidr)).toEqual([[]]);
    expect(said()[0]).toContain('"total"');
  });

  it('does not read a field a joinaggregate makes', () => {
    const maidr = convert({
      data: { values: ROWS },
      transform: [{ joinaggregate: [{ op: 'sum', field: 'w', as: 'all' }] }, { calculate: 'datum.w / datum.all', as: 'share' }],
      layer: [BAR_W, { mark: 'point', encoding: { x: C, y: { field: 'all', type: 'quantitative' } } }],
    });

    expect(valuesOf(maidr)).toEqual([[1, 4]]);
    expect(said()[0]).toContain('"all"');
  });

  it('reads a lollipop whose stems and dots read a calculated field as neither', () => {
    // A rule and a point over the same category and value are read as one
    // lollipop; over a calculated value they are read layer by layer, and
    // both are left out beside the bars.
    const lollipop = [
      { mark: 'rule', encoding: { x: C, y: { field: 'w2', type: 'quantitative' } } },
      { mark: 'point', encoding: { x: C, y: { field: 'w2', type: 'quantitative' } } },
    ];
    const maidr = convert({ data: { values: ROWS }, transform: [DOUBLED], layer: [BAR_W, ...lollipop] });

    // Before: a lollipop reading 0 and 0.
    expect(layersOf(maidr).map(layer => layer.type)).toEqual([TraceType.BAR]);
    expect(valuesOf(maidr)).toEqual([[1, 4]]);
  });

  it('reads a spec whose calculated field no channel reads', () => {
    const maidr = convert({ data: { values: ROWS }, transform: [DOUBLED], ...BAR_W, encoding: { ...BAR_W.encoding, tooltip: { field: 'w2' } } });

    expect(valuesOf(maidr)).toEqual([[1, 4]]);
    expect(said()).toEqual([]);
  });

  it('reads a calculated field from the view when there is one', () => {
    const view = makeView({ data_0: ROWS.map(row => ({ ...row, w2: row.w * 2 })) });

    const maidr = vegaLiteToMaidr({ data: { values: ROWS }, transform: [DOUBLED], ...BAR_W2 } as unknown as VegaLiteSpec, view);

    expect(valuesOf(maidr)).toEqual([[2, 8]]);
    expect(said()).toEqual([]);
  });

  it('does not carry the fields of a conversion that threw into the next', () => {
    expect(() => convert({ data: { values: ROWS }, transform: [DOUBLED], layer: [BAR_W2, { mark: 'bar', encoding: { x: C, y: W }, get usermeta(): never {
      throw new Error('unreadable');
    } }] })).toThrow('unreadable');

    convert({ data: { values: ROWS }, ...BAR_W });

    expect(said()).toEqual([]);
  });
});
