/**
 * A layered spec whose encoding carries `row` or `column` is read as the one
 * chart Vega-Lite draws.
 *
 * Vega-Lite facets a unit spec by its `row` or `column` channel and nothing
 * else: a layered spec with one is drawn as a single chart holding every row,
 * its layers named `layer_<i>_marks`, with no warning (vega-lite 6.5.0). It was
 * read as a facet, a panel per value whose layers were looked for under the
 * facet's `child_layer_<i>_marks`, which are not drawn: the reader stepped
 * through panels the page does not have and nothing was outlined.
 */
import type { VegaLiteSpec } from '@adapters/vegalite/types';
import type { Maidr } from '@type/grammar';
import { vegaLiteToMaidr } from '@adapters/vegalite/converters';
import { describeFacet } from '@adapters/vegalite/facets';
import { describe, expect, it } from '@jest/globals';

const ROWS = [
  { a: 'Mon', b: 3, g: 'North' },
  { a: 'Tue', b: 5, g: 'North' },
  { a: 'Mon', b: 7, g: 'South' },
  { a: 'Tue', b: 6, g: 'South' },
];

const ENCODING = {
  x: { field: 'a', type: 'ordinal' },
  y: { field: 'b', type: 'quantitative' },
};

/**
 * Convert a spec.
 * @param spec - The spec
 * @returns The chart
 */
function convert(spec: unknown): Maidr {
  return vegaLiteToMaidr(spec as VegaLiteSpec);
}

describe('a layered spec with a row or column channel', () => {
  it('is read as one chart of its layers, under the names they are drawn with', () => {
    const spec = {
      data: { values: ROWS },
      encoding: { ...ENCODING, row: { field: 'g', type: 'nominal' } },
      layer: [{ mark: 'bar' }, { mark: 'point' }],
    };

    const maidr = convert(spec);

    expect(maidr.subplots).toHaveLength(1);
    expect(maidr.subplots[0]).toHaveLength(1);
    const [bars, points] = maidr.subplots[0][0].layers;
    expect(bars.data).toHaveLength(4);
    expect(String(bars.selectors)).toBe('g.mark-rect.role-mark.layer_0_marks path');
    expect(String(points.selectors)).toBe('g.mark-symbol.role-mark.layer_1_marks path');
    expect(describeFacet(spec as VegaLiteSpec)).toBeNull();
  });

  it('is read as one chart with a column channel', () => {
    const maidr = convert({
      data: { values: ROWS },
      encoding: { ...ENCODING, column: { field: 'g', type: 'nominal' } },
      layer: [{ mark: 'bar' }],
    });

    expect(maidr.subplots).toEqual([[expect.objectContaining({ layers: [expect.objectContaining({ type: 'bar' })] })]]);
  });

  it('leaves a single view with a column channel a facet', () => {
    const maidr = convert({ data: { values: ROWS }, mark: 'bar', encoding: { ...ENCODING, column: { field: 'g', type: 'nominal' } } });

    expect(maidr.subplots[0].map(subplot => subplot.layers[0].title)).toEqual(['g: North', 'g: South']);
  });
});
