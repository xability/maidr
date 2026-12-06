/**
 * A spec converted without a compiled view reads only the rows its filters
 * keep (#1863).
 *
 * Without a view the rows are the spec's inline values, and no transform
 * runs on them. A filter that removed rows was not applied, so the reader
 * heard points the chart does not draw: over a filter `datum.w > 1`, "c is
 * x, w is 1" with the outline on y's bar. A filter written as a predicate on
 * a field, or as Altair's `datum.f === value`, is now applied. One written
 * as any other expression cannot be without Vega's expression parser, which
 * the bundle does not have, so its layer is not read and the console says so.
 */
import type { VegaLiteSpec } from '@adapters/vegalite/types';
import type { BarPoint, Maidr, MaidrLayer } from '@type/grammar';
import { vegaLiteToMaidr } from '@adapters/vegalite/converters';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { makeView } from './fixtures/testView';

const ROWS = [{ c: 'x', w: 1 }, { c: 'y', w: 4 }, { c: 'z', w: 6 }, { c: 'n', w: null }];
const C = { field: 'c', type: 'nominal' };
const W = { field: 'w', type: 'quantitative' };
const BARS = { mark: 'bar', encoding: { x: C, y: W } };

/**
 * A bar chart of the rows under the given filters, converted without a view.
 * @param filters - Each filter
 * @returns The chart
 */
function filtered(...filters: unknown[]): Maidr {
  return vegaLiteToMaidr({ data: { values: ROWS }, transform: filters.map(filter => ({ filter })), ...BARS } as unknown as VegaLiteSpec);
}

/**
 * Every layer of a chart.
 * @param maidr - The chart
 * @returns The layers
 */
function layersOf(maidr: Maidr): MaidrLayer[] {
  return maidr.subplots.flat().flatMap(subplot => subplot.layers);
}

/**
 * The categories each layer reads.
 * @param maidr - The chart
 * @returns Each layer's `x` values
 */
function categoriesOf(maidr: Maidr): string[][] {
  return layersOf(maidr).map(layer => (layer.data as BarPoint[]).map(point => String(point.x)));
}

describe('a vega-lite spec with a filter converted without a view', () => {
  let warn: jest.SpiedFunction<typeof console.warn>;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    warn.mockRestore();
  });

  /**
   * The warnings about filters not applied.
   * @returns Their text
   */
  function said(): string[] {
    return warn.mock.calls.map(call => String(call[0])).filter(text => text.includes('whose filter is an expression'));
  }

  it('applies a predicate on a field', () => {
    // Before: x, y, z and n, where the chart draws y and z.
    expect(categoriesOf(filtered({ field: 'w', gt: 1 }))).toEqual([['y', 'z']]);
    expect(said()).toEqual([]);
  });

  it.each([
    ['equal', { field: 'c', equal: 'y' }, ['y']],
    ['oneOf', { field: 'c', oneOf: ['x', 'z'] }, ['x', 'z']],
    // Vega-Lite compiles `lt` to `datum.w < 4`, which keeps a null as 0.
    ['lt', { field: 'w', lt: 4 }, ['x', 'n']],
    ['lte', { field: 'w', lte: 4 }, ['x', 'y', 'n']],
    ['gte', { field: 'w', gte: 4 }, ['y', 'z']],
    ['range, both ends kept', { field: 'w', range: [1, 4] }, ['x', 'y']],
    ['range, open above', { field: 'w', range: [4, null] }, ['y', 'z']],
    ['valid', { field: 'w', valid: true }, ['x', 'y', 'z']],
    ['not', { not: { field: 'c', equal: 'y' } }, ['x', 'z', 'n']],
    ['and', { and: [{ field: 'w', gt: 1 }, { field: 'w', lt: 6 }] }, ['y']],
    ['or', { or: [{ field: 'c', equal: 'x' }, { field: 'c', equal: 'z' }] }, ['x', 'z']],
    ['Altair\'s equality expression', '(datum.c === \'z\')', ['z']],
    ['an inequality expression', 'datum.c !== \'x\'', ['y', 'z', 'n']],
    ['an equality with an exponent', 'datum.w === 4E0', ['y']],
  ])('applies %s as Vega-Lite does', (_kind, filter, kept) => {
    expect(categoriesOf(filtered(filter))).toEqual([kept]);
  });

  it('reads valid as Vega-Lite compiles it, isValid and isFinite', () => {
    const values = [{ c: 'e', w: '' }, { c: 'n', w: null }, { c: 's', w: 'text' }, { c: 'i', w: Infinity }, { c: 'u' }, { c: 'k', w: 2 }];
    const maidr = vegaLiteToMaidr({ data: { values }, transform: [{ filter: { field: 'w', valid: true } }], ...BARS } as unknown as VegaLiteSpec);

    expect(categoriesOf(maidr)).toEqual([['e', 'k']]);
  });

  it('takes a range written high end first, as inrange does', () => {
    expect(categoriesOf(filtered({ field: 'w', range: [4, 1] }))).toEqual([['x', 'y']]);
  });

  it('compares loosely where the expression does', () => {
    expect(categoriesOf(filtered('datum.w == \'4\''))).toEqual([['y']]);
  });

  it('does not apply an expression Vega would not read, written in capitals', () => {
    expect(categoriesOf(filtered('DATUM.c === \'y\''))).toEqual([[]]);
    expect(said()).toHaveLength(1);
  });

  it('applies every filter in turn', () => {
    expect(categoriesOf(filtered({ field: 'w', valid: true }, { field: 'c', oneOf: ['x', 'y'] }))).toEqual([['x', 'y']]);
  });

  it('does not read a layer under a filter it cannot apply, and says so once', () => {
    const maidr = filtered('datum.w > 1');

    // Before: x, y, z and n.
    expect(categoriesOf(maidr)).toEqual([[]]);
    expect(layersOf(maidr)[0].selectors).toBeUndefined();
    expect(said()).toHaveLength(1);
  });

  it.each([
    ['a field a transform writes', { data: { values: ROWS }, transform: [{ calculate: 'datum.w * 2', as: 'w2' }, { filter: { field: 'w2', gt: 3 } }], ...BARS }],
    ['a date, which Vega parses before it filters', { data: { values: [{ d: '2024-01-01', w: 1 }] }, transform: [{ filter: { field: 'd', equal: '2024-01-01' } }], mark: 'point', encoding: { x: { field: 'd', type: 'temporal' }, y: W } }],
    ['a selection', { data: { values: ROWS }, params: [{ name: 'pick', select: 'point' }], transform: [{ filter: { param: 'pick' } }], ...BARS }],
  ])('does not apply a filter on %s', (_kind, spec) => {
    const maidr = vegaLiteToMaidr(spec as unknown as VegaLiteSpec);

    expect(categoriesOf(maidr)).toEqual([[]]);
    expect(said()).toHaveLength(1);
  });

  it('leaves out a layer its filter leaves no row, beside one that has rows', () => {
    const maidr = vegaLiteToMaidr({
      data: { values: ROWS },
      layer: [BARS, { ...BARS, mark: 'point', transform: [{ filter: { field: 'w', gt: 100 } }] }],
    } as unknown as VegaLiteSpec);

    expect(categoriesOf(maidr)).toEqual([['x', 'y', 'z', 'n']]);
    expect(said()).toEqual([]);
  });

  it('leaves the filtering to the view when there is one', () => {
    const view = makeView({ data_0: [{ c: 'y', w: 4 }] });

    const maidr = vegaLiteToMaidr({ data: { values: ROWS }, transform: [{ filter: 'datum.w > 3 && datum.c !== "z"' }], ...BARS } as unknown as VegaLiteSpec, view);

    expect(categoriesOf(maidr)).toEqual([['y']]);
    expect(said()).toEqual([]);
  });
});

describe('a vega-lite facet whose filter removes every row of a value, converted without a view', () => {
  it('draws no panel for that value', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const maidr = vegaLiteToMaidr({
        data: { values: [{ c: 'x', w: 1, g: 'A' }, { c: 'y', w: 4, g: 'B' }, { c: 'z', w: 6, g: 'B' }] },
        transform: [{ filter: { field: 'w', gt: 1 } }],
        facet: { column: { field: 'g' } },
        spec: BARS,
      } as unknown as VegaLiteSpec);

      // Vega draws B alone; before, A was a panel too.
      expect(maidr.subplots.flat().map(panel => panel.layers[0].title)).toEqual(['g: B']);
      expect(categoriesOf(maidr)).toEqual([['y', 'z']]);
    } finally {
      warn.mockRestore();
    }
  });

  it('keeps every panel when the facet\'s filter cannot be applied', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const maidr = vegaLiteToMaidr({
        data: { values: [{ c: 'x', w: 1, g: 'A' }, { c: 'y', w: 4, g: 'B' }] },
        transform: [{ filter: 'datum.w > 1' }],
        facet: { column: { field: 'g' } },
        spec: BARS,
      } as unknown as VegaLiteSpec);

      // Both panels, neither read, and the console says why.
      expect(maidr.subplots.flat()).toHaveLength(2);
      expect(categoriesOf(maidr)).toEqual([[], []]);
      expect(warn.mock.calls.some(([message]) => String(message).includes('whose filter is an expression'))).toBe(true);
    } finally {
      warn.mockRestore();
    }
  });
});
