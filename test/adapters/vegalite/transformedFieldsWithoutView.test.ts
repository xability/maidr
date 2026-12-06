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
    return warn.mock.calls.map(call => String(call[0])).filter(text => text.includes('need a transform to run'));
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

/**
 * A layer's points, whatever shape its data takes.
 * @param layer - The layer
 * @returns Its points
 */
function pointsOf(layer: MaidrLayer): unknown[] {
  const data = layer.data as unknown;
  return Array.isArray(data) ? data.flat(2) : [((data as { points?: unknown[] }).points ?? [])].flat(3);
}

describe('a vega-lite spec converted without a view under a transform that reshapes its rows', () => {
  let warn: jest.SpiedFunction<typeof console.warn>;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    warn.mockRestore();
  });

  const BY_GROUP = [{ c: 'x', a: 1, b: 3, g: 'p' }, { c: 'y', a: 4, b: 5, g: 'q' }, { c: 'z', a: 6, b: 2, g: 'p' }];

  // Measured on vega-lite 6.5.0 before this change, converted without a
  // view, against what the drawn chart holds.
  it.each([
    // Three bars of 0 for the two sums drawn, 7 and 4.
    ['aggregate', { transform: [{ aggregate: [{ op: 'sum', field: 'a', as: 'tot' }], groupby: ['g'] }], mark: 'bar', encoding: { x: { field: 'g', type: 'nominal' }, y: { field: 'tot', type: 'quantitative' } } }],
    // Three bars named "" of 0, for two drawn, a and b.
    ['fold', { transform: [{ fold: ['a', 'b'] }], mark: 'bar', encoding: { x: { field: 'key', type: 'nominal' }, y: { field: 'value', type: 'quantitative', aggregate: 'sum' } } }],
    // The raw points, for the fitted line drawn.
    ['regression', { transform: [{ regression: 'b', on: 'a' }], mark: 'line', encoding: { x: { field: 'a', type: 'quantitative' }, y: { field: 'b', type: 'quantitative' } } }],
    // 0 everywhere, for the estimate drawn.
    ['density', { transform: [{ density: 'a' }], mark: 'area', encoding: { x: { field: 'value', type: 'quantitative' }, y: { field: 'density', type: 'quantitative' } } }],
    // 0, 0, 0 for the 1 and 6 drawn.
    ['pivot', { transform: [{ pivot: 'g', value: 'a', groupby: ['c'] }], mark: 'bar', encoding: { x: C, y: { field: 'p', type: 'quantitative' } } }],
    // All three bars, for the two a sample of 2 draws.
    ['sample', { transform: [{ sample: 2 }], mark: 'bar', encoding: { x: C, y: { field: 'a', type: 'quantitative' } } }],
    // One point a line, for the two drawn with the imputed 0.
    ['impute', { transform: [{ impute: 'a', key: 'c', groupby: ['g'], value: 0 }], mark: 'line', encoding: { x: C, y: { field: 'a', type: 'quantitative' }, color: { field: 'g', type: 'nominal' } } }],
  ])('does not read a layer drawn after a %s', (kind, spec) => {
    const maidr = vegaLiteToMaidr({ data: { values: BY_GROUP }, ...spec } as unknown as VegaLiteSpec);

    expect(layersOf(maidr).flatMap(pointsOf)).toEqual([]);
    expect(warn.mock.calls.filter(([message]) => String(message).includes(`a "${kind}"`))).toHaveLength(1);
  });

  it('reads a sample that keeps every row, as it is drawn', () => {
    const maidr = vegaLiteToMaidr({ data: { values: BY_GROUP }, transform: [{ sample: 10 }], mark: 'bar', encoding: { x: C, y: { field: 'a', type: 'quantitative' } } } as unknown as VegaLiteSpec);

    expect(valuesOf(maidr)).toEqual([[1, 4, 6]]);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    // 0, 0, 0 for the 7, 8, 9 drawn.
    ['lookup', { transform: [{ lookup: 'c', from: { data: { values: [{ c: 'x', w: 7 }] }, key: 'c', fields: ['w'] } }], mark: 'bar', encoding: { x: C, y: { field: 'w', type: 'quantitative' } } }, '"w"'],
    // Every span 0 to 0, for 0 to 1, 1 to 5, 5 to 11.
    ['stack', { transform: [{ stack: 'a', groupby: [], as: ['lo', 'hi'] }], mark: 'bar', encoding: { x: C, y: { field: 'lo', type: 'quantitative' }, y2: { field: 'hi' } } }, '"lo", "hi"'],
    // 0, 0, 0 for the bins drawn.
    ['bin', { transform: [{ bin: true, field: 'a', as: 'ab' }], mark: 'bar', encoding: { x: C, y: { field: 'ab', type: 'quantitative' } } }, '"ab"'],
    // 0 and 0 for the months drawn.
    ['timeUnit', { transform: [{ timeUnit: 'month', field: 'a', as: 'm' }], mark: 'point', encoding: { x: C, y: { field: 'm', type: 'temporal' } } }, '"m"'],
  ])('does not read a field a %s writes', (_kind, spec, named) => {
    const maidr = vegaLiteToMaidr({ data: { values: BY_GROUP }, ...spec } as unknown as VegaLiteSpec);

    expect(layersOf(maidr).flatMap(pointsOf)).toEqual([]);
    expect(warn.mock.calls.some(([message]) => String(message).includes(named))).toBe(true);
  });
});
