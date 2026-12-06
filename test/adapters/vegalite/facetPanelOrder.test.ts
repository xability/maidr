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

describe('a vega-lite facet over values that are not text', () => {
  /**
   * A drawn column facet over `field`, its cells bound to the given values.
   * @param field - The facet field
   * @param values - The cells' values, in drawn order
   * @param rows - The rows each cell's points are drawn from
   * @returns The chart's SVG
   */
  function drawn(field: string, values: unknown[], rows: Array<Record<string, unknown>>): SVGSVGElement {
    document.body.innerHTML = '';
    const svg = document.createElementNS(SVG_NS, 'svg');
    const cells = svg.appendChild(document.createElementNS(SVG_NS, 'g'));
    cells.setAttribute('class', 'mark-group role-scope cell');
    for (const value of values) {
      const item = cells.appendChild(document.createElementNS(SVG_NS, 'g'));
      (item as unknown as { __data__: unknown }).__data__ = { datum: { [field]: value } };
      const marks = item.appendChild(document.createElementNS(SVG_NS, 'g'));
      marks.setAttribute('class', 'mark-symbol role-mark child_marks');
      for (const row of rows.filter(one => String(one[field]) === String(value)))
        marks.appendChild(document.createElementNS(SVG_NS, 'path')).setAttribute('aria-label', `a: ${row.a}`);
    }
    document.body.appendChild(svg);
    return svg as SVGSVGElement;
  }

  it('pairs a panel over a date with the cell drawn for that date', () => {
    // As Vega binds a field whose inline values are Date objects: the same
    // objects in the rows and in the cells. Listed March first, drawn January first.
    const [jan, mar] = [new Date(2024, 0, 10), new Date(2024, 2, 5)];
    const rows = [{ a: 0, b: 1, d: mar }, { a: 1, b: 1, d: jan }];
    const spec = { ...SPEC, data: { values: rows }, facet: { column: { field: 'd', type: 'ordinal' } } } as unknown as VegaLiteSpec;
    const maidr = vegaLiteToMaidr(spec, makeView({ source_0: rows, column_domain: [{ d: mar }, { d: jan }] }));

    stampFacetCells(drawn('d', [jan, mar], rows), maidr);

    expect(read(maidr).map(([, x, outlined]) => [x, outlined])).toEqual([[0, 'a: 0'], [1, 'a: 1']]);
  });

  it('pairs a panel named by a date\'s text with the cell drawn for its instant', () => {
    // The rows as written, the cells as Vega parses them: timestamps.
    const rows = [{ a: 0, b: 1, d: '2024-03-05' }, { a: 1, b: 1, d: '2024-01-10' }];
    const spec = { ...SPEC, data: { values: rows }, facet: { column: { field: 'd', type: 'temporal' } } } as unknown as VegaLiteSpec;
    const maidr = vegaLiteToMaidr(spec, makeView({ source_0: rows, column_domain: [{ d: '2024-03-05' }, { d: '2024-01-10' }] }));
    const svg = drawn('d', ['2024-01-10', '2024-03-05'], rows);
    for (const item of Array.from(svg.querySelectorAll('g.cell > g'))) {
      const datum = (item as unknown as { __data__: { datum: { d: string } } }).__data__.datum;
      (item as unknown as { __data__: unknown }).__data__ = { datum: { d: Date.parse(datum.d) } };
    }

    stampFacetCells(svg, maidr);

    expect(read(maidr).map(([, x, outlined]) => [x, outlined])).toEqual([[0, 'a: 0'], [1, 'a: 1']]);
  });

  it('pairs a panel over a missing value with the cell drawn for it', () => {
    const rows = [{ a: 0, b: 1, g: 'x' }, { a: 1, b: 1, g: null }];
    const spec = { ...SPEC, data: { values: rows } } as VegaLiteSpec;
    const maidr = vegaLiteToMaidr(spec, makeView({ source_0: rows, column_domain: [{ g: 'x' }, { g: null }] }));

    stampFacetCells(drawn('g', [null, 'x'], rows), maidr);

    expect(read(maidr).map(([title, , outlined]) => [title, outlined])).toEqual([['g: x', 'a: 0'], ['g: null', 'a: 1']]);
  });
});

describe('a vega-lite row-by-column facet with an empty pair', () => {
  // Rows y/q, x/q and x/p, named in that order; Vega draws a cell for every
  // pair, x/p, x/q, y/p (empty) and y/q, the empty one with no marks.
  const ROWS_RC = [{ a: 1, b: 1, r: 'y', c: 'q' }, { a: 2, b: 2, r: 'x', c: 'q' }, { a: 3, b: 1, r: 'x', c: 'p' }];
  const SPEC_RC = {
    data: { values: ROWS_RC },
    facet: { row: { field: 'r' }, column: { field: 'c' } },
    spec: SPEC.spec,
  } as unknown as VegaLiteSpec;
  const DRAWN: Array<[string, string]> = [['x', 'p'], ['x', 'q'], ['y', 'p'], ['y', 'q']];

  /**
   * The drawn cells, the empty pair with no marks.
   * @returns The chart's SVG
   */
  function drawnGrid(): SVGSVGElement {
    document.body.innerHTML = '';
    const svg = document.createElementNS(SVG_NS, 'svg');
    const cells = svg.appendChild(document.createElementNS(SVG_NS, 'g'));
    cells.setAttribute('class', 'mark-group role-scope cell');
    for (const [r, c] of DRAWN) {
      const item = cells.appendChild(document.createElementNS(SVG_NS, 'g'));
      (item as unknown as { __data__: unknown }).__data__ = { datum: { r, c } };
      const points = ROWS_RC.filter(row => row.r === r && row.c === c);
      if (points.length === 0)
        continue;
      const marks = item.appendChild(document.createElementNS(SVG_NS, 'g'));
      marks.setAttribute('class', 'mark-symbol role-mark child_marks');
      for (const row of points)
        marks.appendChild(document.createElementNS(SVG_NS, 'path')).setAttribute('aria-label', `a: ${row.a}`);
    }
    document.body.appendChild(svg);
    return svg as SVGSVGElement;
  }

  it('lists the panels as drawn, each value of a field once, and outlines each on its own points', () => {
    const maidr = vegaLiteToMaidr(SPEC_RC, makeView({
      source_0: ROWS_RC,
      row_domain: [{ r: 'y' }, { r: 'x' }],
      column_domain: [{ c: 'q' }, { c: 'p' }],
      cell: DRAWN.map(([r, c]) => ({ datum: { r, c } })),
    }));
    stampFacetCells(drawnGrid(), maidr);

    // Before: "r: y, c: q" first, outlined on x/p's point.
    expect(maidr.subplots.map(row => row.length)).toEqual([2, 1]);
    expect(read(maidr)).toEqual([
      ['r: x, c: p', 3, 'a: 3'],
      ['r: x, c: q', 2, 'a: 2'],
      ['r: y, c: q', 1, 'a: 1'],
    ]);
  });
});
