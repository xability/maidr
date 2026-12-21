/**
 * A faceted spec converted without a compiled view is given no selectors,
 * and the console says so once (#1831).
 *
 * Each panel's selectors are scoped to `g[data-maidr-cell="..."]`, which
 * `stampFacetCells` writes on the drawn chart when `embed()` or
 * `bindVegaLite()` binds it. `vegaLiteToMaidr(spec)` on its own has no such
 * pass, so the selectors matched nothing: the panels were read and never
 * outlined, and MAIDR warned for every layer. Naming a cell by its place
 * instead needs the order Vega draws the panels in, which the spec alone
 * does not give: Vega draws `B` before `a` and follows a facet's `sort`.
 */
import type { VegaLiteSpec } from '@adapters/vegalite/types';
import { vegaLiteToMaidr } from '@adapters/vegalite/converters';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { makeView } from './fixtures/testView';

const ROWS = [
  { a: 1, b: 2, g: 'L', k: 'p' },
  { a: 2, b: 3, g: 'L', k: 'q' },
  { a: 3, b: 1, g: 'R', k: 'p' },
  { a: 4, b: 5, g: 'R', k: 'q' },
  { a: 5, b: 4, g: 'L', k: 'p' },
];
const A = { field: 'a', type: 'quantitative' };
const B = { field: 'b', type: 'quantitative' };

/**
 * A scatter faceted by `g`.
 * @param encoding - Channels beside the positions
 * @returns The spec
 */
function scatter(encoding: Record<string, unknown> = {}): VegaLiteSpec {
  return {
    data: { values: ROWS },
    facet: { column: { field: 'g', type: 'nominal' } },
    spec: { mark: 'point', encoding: { x: A, y: B, ...encoding } },
  } as unknown as VegaLiteSpec;
}

describe('a vega-lite facet converted without a view', () => {
  let warn: jest.SpiedFunction<typeof console.warn>;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    warn.mockRestore();
  });

  /**
   * What the console was told.
   * @returns The first argument of every warning
   */
  function said(): string[] {
    return warn.mock.calls.map(call => String(call[0]));
  }

  it('gives a scatter\'s panels no selector and says so once', () => {
    const maidr = vegaLiteToMaidr(scatter());

    // Before: `g[data-maidr-cell="vl-chart-0-0"] g.mark-symbol...`, matching
    // nothing on the drawn chart.
    const panels = maidr.subplots.flat();
    expect(panels).toHaveLength(2);
    expect(panels.map(panel => panel.selector)).toEqual([undefined, undefined]);
    expect(panels.flatMap(panel => panel.layers).map(layer => layer.selectors)).toEqual([undefined, undefined]);
    expect(said().filter(text => text.includes('faceted spec'))).toHaveLength(1);
  });

  it('still reads each panel\'s points', () => {
    const maidr = vegaLiteToMaidr(scatter());

    expect(maidr.subplots.flat().map(panel => (panel.layers[0].data as unknown[]).length)).toEqual([3, 2]);
  });

  it('gives a grouped scatter no selector and no warning of its own', () => {
    const maidr = vegaLiteToMaidr(scatter({ color: { field: 'k', type: 'nominal' } }));

    const layers = maidr.subplots.flat().flatMap(panel => panel.layers);
    expect(layers.map(layer => layer.scatterGroups?.levels)).toEqual([['p', 'q'], ['p', 'q']]);
    expect(layers.map(layer => layer.selectors)).toEqual([undefined, undefined]);
    expect(said().filter(text => text.includes('faceted spec'))).toHaveLength(1);
    expect(said().filter(text => text.includes('grouped scatter'))).toEqual([]);
  });

  it('keeps the panels\' selectors with a view, whose chart is stamped', () => {
    const maidr = vegaLiteToMaidr(scatter(), makeView({ source_0: ROWS }));

    expect(maidr.subplots[0][1].layers[0].selectors).toContain('g[data-maidr-cell="vl-chart-0-1"]');
    expect(said().filter(text => text.includes('faceted spec'))).toEqual([]);
  });
});
