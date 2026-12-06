/**
 * A line drawn with points in a repeated cell is outlined when its view
 * declares a name.
 *
 * Vega-Lite draws the line of `mark: {type: 'line', point: true}` one level
 * down, as the first layer of the line and its points, and in a repeated cell
 * that layer's name has the cell's name put before it twice. A repeated spec
 * named `cell` draws its line in the cell `cell_child__column_b` as
 * `cell_child__column_b_cell_child__column_b_cell_marks` (vega-lite 6.5.0),
 * where the line was looked for under `cell_child__column_b_marks` alone: it
 * was announced and nothing was outlined.
 */
import type { VegaLiteSpec } from '@adapters/vegalite/types';
import type { Maidr } from '@type/grammar';
import { vegaLiteToMaidr } from '@adapters/vegalite/converters';
import { describe, expect, it } from '@jest/globals';

const ROWS = [
  { a: 'Mon', b: 3, c: 30 },
  { a: 'Tue', b: 5, c: 20 },
  { a: 'Wed', b: 4, c: 25 },
];

const DAY = { field: 'a', type: 'ordinal' };
const REPEATED = { field: { repeat: 'column' }, type: 'quantitative' };

/**
 * The selectors of each cell's first layer, as one string each.
 * @param maidr - The converted chart
 * @returns The selectors
 */
function selectors(maidr: Maidr): string[] {
  return maidr.subplots[0].map(subplot => String(subplot.layers[0].selectors));
}

/**
 * Convert a spec.
 * @param spec - The spec
 * @returns The chart
 */
function convert(spec: unknown): Maidr {
  return vegaLiteToMaidr(spec as VegaLiteSpec);
}

describe('a pointed line in a repeated cell', () => {
  it('is outlined where a named repeated spec draws its line', () => {
    const maidr = convert({
      data: { values: ROWS },
      repeat: { column: ['b', 'c'] },
      spec: { name: 'cell', mark: { type: 'line', point: true }, encoding: { x: DAY, y: REPEATED } },
    });

    const [b, c] = selectors(maidr);
    expect(b).toContain('g.mark-line.role-mark.cell_child__column_b_cell_child__column_b_cell_marks');
    expect(c).toContain('g.mark-line.role-mark.cell_child__column_c_cell_child__column_c_cell_marks');
  });

  it('is outlined in a wrapped repeat', () => {
    const maidr = convert({
      data: { values: ROWS },
      repeat: ['b', 'c'],
      columns: 2,
      spec: { name: 'foo', mark: { type: 'line', point: true }, encoding: { x: DAY, y: { field: { repeat: 'repeat' }, type: 'quantitative' } } },
    });

    expect(selectors(maidr)[0]).toContain('g.mark-line.role-mark.foo_child__b_foo_child__b_foo_marks');
  });

  it('is outlined where a named layer of a repeated cell draws its line', () => {
    const maidr = convert({
      data: { values: ROWS },
      repeat: { column: ['b', 'c'] },
      spec: {
        layer: [
          { name: 'trend', mark: { type: 'line', point: true }, encoding: { x: DAY, y: REPEATED } },
          { mark: 'bar', encoding: { x: DAY, y: REPEATED } },
        ],
      },
    });

    const [b] = selectors(maidr);
    expect(b).toContain('g.mark-line.role-mark.child__column_b_child__column_b_trend_marks');
  });

  it('is outlined in a repeat inside a concat', () => {
    const maidr = convert({
      data: { values: ROWS },
      hconcat: [
        { mark: 'bar', encoding: { x: DAY, y: { field: 'b', type: 'quantitative' } } },
        { repeat: { column: ['b', 'c'] }, spec: { name: 'cell', mark: { type: 'line', point: true }, encoding: { x: DAY, y: REPEATED } } },
      ],
    });

    expect(selectors(maidr)[1]).toContain('g.mark-line.role-mark.cell_child__column_b_cell_child__column_b_cell_marks');
  });

  it('is still looked for under the name a plain named line is drawn with', () => {
    const maidr = convert({
      data: { values: ROWS },
      repeat: { column: ['b', 'c'] },
      spec: { name: 'cell', mark: 'line', encoding: { x: DAY, y: REPEATED } },
    });

    expect(selectors(maidr)[0]).toContain('g.mark-line.role-mark.cell_child__column_b_marks');
  });
});
