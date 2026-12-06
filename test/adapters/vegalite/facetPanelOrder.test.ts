/**
 * @jest-environment jsdom
 */

/**
 * A facet's panels are listed in the order Vega draws their cells, and each
 * is paired with the cell drawn for its facet values (#1852).
 *
 * The panels were listed in the order of the facet's domain dataset
 * (`column_domain`, `row_domain`, `facet_domain`), which holds the values in
 * the order the rows first name them, whatever the facet's sort: Vega sorts
 * the cells as it lays them out. `stampFacetCells` then paired the panels
 * with the cells by place, so rows naming 10 before 9 had subplot 1 read as
 * "g: 10", with 10's points, and outlined on panel 9's.
 *
 * The datasets below are as vega-lite 6.5.0 compiles a column facet over
 * `g` and vega runs it: the domain in first-named order, the `cell` group's
 * items in drawn order.
 */
import type { VegaLiteSpec } from '@adapters/vegalite/types';
import type { Maidr, ScatterPoint } from '@type/grammar';
import { vegaLiteToMaidr } from '@adapters/vegalite/converters';
import { stampFacetCells } from '@adapters/vegalite/facets';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { makeView } from './fixtures/testView';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Two points a panel, the panels named 10, 9, 100 in that order. */
const ROWS = [10, 9, 100].flatMap((g, i) => [{ a: i, b: 1, g }, { a: i + 5, b: 2, g }]);
const SPEC = {
  data: { values: ROWS },
  facet: { column: { field: 'g', type: 'ordinal' } },
  spec: { mark: 'point', encoding: { x: { field: 'a', type: 'quantitative' }, y: { field: 'b', type: 'quantitative' } } },
} as unknown as VegaLiteSpec;

/**
 * The compiled view: the domain in first-named order, the cells drawn
 * ascending.
 * @param drawn - The facet values of the cells, in drawn order
 * @returns The view
 */
function view(drawn: number[]): ReturnType<typeof makeView> {
  return makeView({
    source_0: ROWS,
    column_domain: [{ g: 10, count: 2 }, { g: 9, count: 2 }, { g: 100, count: 2 }],
    cell: drawn.map(g => ({ datum: { g, count: 2 } })),
  });
}

/**
 * A drawn facet: one cell item per value, each with its points, bound to its
 * row as Vega's SVG renderer binds it.
 * @param drawn - The facet values of the cells, in drawn order
 * @param bound - Whether the cells carry their rows
 * @returns The chart's SVG
 */
function chart(drawn: number[], bound = true): SVGSVGElement {
  document.body.innerHTML = '';
  const svg = document.createElementNS(SVG_NS, 'svg');
  const cells = document.createElementNS(SVG_NS, 'g');
  cells.setAttribute('class', 'mark-group role-scope cell');
  for (const g of drawn) {
    const item = document.createElementNS(SVG_NS, 'g');
    if (bound)
      (item as unknown as { __data__: unknown }).__data__ = { datum: { g, count: 2 } };
    item.appendChild(document.createElementNS(SVG_NS, 'path')).setAttribute('class', 'background');
    const marks = item.appendChild(document.createElementNS(SVG_NS, 'g'));
    marks.setAttribute('class', 'mark-symbol role-mark child_marks');
    for (const row of ROWS.filter(one => one.g === g)) {
      const point = marks.appendChild(document.createElementNS(SVG_NS, 'path'));
      point.setAttribute('aria-label', `a: ${row.a}`);
    }
    cells.appendChild(item);
  }
  svg.appendChild(cells);
  document.body.appendChild(svg);
  return svg as SVGSVGElement;
}

/**
 * Each panel's name, its first point, and the first element its selector
 * outlines.
 * @param maidr - The chart
 * @returns One line per panel
 */
function read(maidr: Maidr): Array<[string | undefined, number | undefined, string | null | undefined]> {
  return maidr.subplots.flat().map((panel) => {
    const layer = panel.layers[0];
    const selector = layer.selectors as string | undefined;
    return [
      layer.title,
      (layer.data as ScatterPoint[])[0]?.x as number | undefined,
      selector === undefined ? undefined : document.querySelector(selector)?.getAttribute('aria-label') ?? null,
    ];
  });
}

describe('a vega-lite facet whose rows name its panels out of drawn order', () => {
  let warn: jest.SpiedFunction<typeof console.warn>;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    warn.mockRestore();
  });

  it('lists the panels in the order their cells are drawn', () => {
    const maidr = vegaLiteToMaidr(SPEC, view([9, 10, 100]));

    // Before: "g: 10", "g: 9", "g: 100".
    expect(maidr.subplots.flat().map(panel => panel.layers[0].title)).toEqual(['g: 9', 'g: 10', 'g: 100']);
  });

  it('outlines each panel on its own points', () => {
    const maidr = vegaLiteToMaidr(SPEC, view([9, 10, 100]));
    stampFacetCells(chart([9, 10, 100]), maidr);

    expect(read(maidr)).toEqual([
      ['g: 9', 1, 'a: 1'],
      ['g: 10', 0, 'a: 0'],
      ['g: 100', 2, 'a: 2'],
    ]);
  });

  it('pairs each panel with its cell by value when the panels are listed in another order', () => {
    // The panels as the domain lists them, 10, 9, 100: no `cell` dataset to
    // order them by. The cells are drawn 9, 10, 100.
    const maidr = vegaLiteToMaidr(SPEC, makeView({ source_0: ROWS, column_domain: [{ g: 10 }, { g: 9 }, { g: 100 }] }));
    stampFacetCells(chart([9, 10, 100]), maidr);

    // Before: 'g: 10' outlined 'a: 1', panel 9's point, and 'g: 9' panel 10's.
    expect(read(maidr)).toEqual([
      ['g: 10', 0, 'a: 0'],
      ['g: 9', 1, 'a: 1'],
      ['g: 100', 2, 'a: 2'],
    ]);
  });

  it('gives a panel no drawn cell holds no selector, and says so once', () => {
    const maidr = vegaLiteToMaidr(SPEC, view([9, 10, 100]));
    const svg = chart([9, 10]);

    stampFacetCells(svg, maidr);
    stampFacetCells(svg, maidr);

    expect(read(maidr)).toEqual([
      ['g: 9', 1, 'a: 1'],
      ['g: 10', 0, 'a: 0'],
      ['g: 100', 2, undefined],
    ]);
    expect(maidr.subplots[0][2].selector).toBeUndefined();
    const said = warn.mock.calls.map(call => String(call[0])).filter(text => text.includes('No drawn facet cell'));
    expect(said).toHaveLength(1);
    expect(said[0]).toContain('"g: 100"');
  });

  it('pairs the cells by place when they carry no rows', () => {
    const maidr = vegaLiteToMaidr(SPEC, view([9, 10, 100]));
    stampFacetCells(chart([9, 10, 100], false), maidr);

    expect(read(maidr).map(([, , outlined]) => outlined)).toEqual(['a: 1', 'a: 0', 'a: 2']);
  });
});

describe('a vega-lite facet whose cells carry no column of its panels\' field', () => {
  it('pairs the cells by place, as a facet over a time unit is drawn', () => {
    // A facet over `month(date)` draws its cells for `month_date`.
    const maidr = vegaLiteToMaidr(SPEC, view([9, 10, 100]));
    const svg = chart([9, 10, 100]);
    for (const item of Array.from(svg.querySelectorAll('g.cell > g')))
      (item as unknown as { __data__: unknown }).__data__ = { datum: { month_g: 0 } };

    stampFacetCells(svg, maidr);

    expect(read(maidr).map(([, , outlined]) => outlined)).toEqual(['a: 1', 'a: 0', 'a: 2']);
  });
});
