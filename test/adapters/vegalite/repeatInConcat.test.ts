/**
 * A Vega-Lite `repeat` that is a child of a concat is read cell by cell.
 *
 * Each child of a concat was converted as a chart of its own, and a repeat
 * has no mark to read, so the whole chart fell back to the empty figure with
 * the warning "Concat spec contains a child with an unsupported mark type",
 * and nothing was bound: a bar chart beside a repeat of two scatters could
 * not be entered at all. Vega-Lite turns the repeat into a concat of its
 * cells, named for their fields as at the top level (`child__column_b_marks`
 * inside `concat_1_group`), so its panels take the child's place in the grid
 * as a nested concat's do.
 */
import type { VegaLiteSpec, VegaView } from '@adapters/vegalite/types';
import type { Maidr } from '@type/grammar';
import { vegaLiteToMaidr } from '@adapters/vegalite/converters';
import { afterAll, beforeEach, describe, expect, it, jest } from '@jest/globals';

const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

afterAll(() => {
  warn.mockRestore();
});

const ROWS = [
  { a: 'Mon', b: 3, c: 30 },
  { a: 'Tue', b: 5, c: 20 },
  { a: 'Wed', b: 4, c: 25 },
];

const DAY = { field: 'a', type: 'ordinal' };

/** A bar chart titled 'Sales'. */
const SALES = {
  title: 'Sales',
  data: { values: ROWS },
  mark: 'bar',
  encoding: { x: DAY, y: { field: 'b', type: 'quantitative' } },
};

/** A repeat of one scatter per column, `b` then `c`. */
const REPEAT = {
  data: { values: ROWS },
  repeat: { column: ['b', 'c'] },
  spec: {
    mark: 'point',
    encoding: { x: DAY, y: { field: { repeat: 'column' }, type: 'quantitative' } },
  },
};

/**
 * Every panel's name, row by row.
 * @param maidr - The converted chart
 * @returns The names
 */
function panels(maidr: Maidr): Array<Array<string | undefined>> {
  return maidr.subplots.map(row => row.map(subplot => subplot.layers[0]?.title));
}

/**
 * Convert a spec.
 * @param spec - The spec
 * @param view - The compiled view, when bound
 * @returns The chart
 */
function convert(spec: unknown, view?: VegaView): Maidr {
  return vegaLiteToMaidr(spec as VegaLiteSpec, view);
}

describe('a vega-lite repeat inside a concat', () => {
  beforeEach(() => {
    warn.mockClear();
  });

  it('reads a chart beside a repeat as the chart and then each cell', () => {
    const maidr = convert({ hconcat: [SALES, REPEAT] });

    // Before the fix: the empty figure, and the warning.
    expect(panels(maidr)).toEqual([['Sales', 'b', 'c']]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('reads each cell\'s own column', () => {
    const maidr = convert({ hconcat: [SALES, REPEAT] });

    const [, b, c] = maidr.subplots[0];
    expect(b.layers[0].data).toEqual([{ x: 'Mon', y: 3 }, { x: 'Tue', y: 5 }, { x: 'Wed', y: 4 }]);
    expect(c.layers[0].data).toEqual([{ x: 'Mon', y: 30 }, { x: 'Tue', y: 20 }, { x: 'Wed', y: 25 }]);
    expect(c.layers[0].axes).toMatchObject({ y: { label: 'c' } });
  });

  it('names a cell\'s marks and group for its fields, as at the top level', () => {
    const maidr = convert({ hconcat: [SALES, REPEAT] });

    const [sales, b, c] = maidr.subplots[0];
    expect(sales.selector).toBe('g.mark-group.role-scope.concat_0_group > g > path.background');
    expect(b.selector).toBe('g.mark-group.role-scope.child__column_b_group > g > path.background');
    expect(c.selector).toBe('g.mark-group.role-scope.child__column_c_group > g > path.background');
    expect(String(c.layers[0].selectors)).toContain('g.mark-symbol.role-mark.child__column_c_marks');
  });

  it('gives no two panels\' layers the same id', () => {
    const maidr = convert({ hconcat: [SALES, REPEAT, SALES] });

    expect(maidr.subplots.flat().map(subplot => subplot.layers[0].id)).toEqual(['0_0', '1_0_0', '1_1_0', '2_0']);
  });

  it('reads a grid of cells under a chart in its rows', () => {
    const grid = {
      data: { values: ROWS },
      repeat: { row: ['b', 'c'], column: ['c', 'b'] },
      spec: {
        mark: 'point',
        encoding: {
          x: { field: { repeat: 'column' }, type: 'quantitative' },
          y: { field: { repeat: 'row' }, type: 'quantitative' },
        },
      },
    };

    const maidr = convert({ vconcat: [SALES, grid] });

    expect(panels(maidr)).toEqual([['Sales'], ['b vs c', 'b vs b'], ['c vs c', 'c vs b']]);
  });

  it('reads a column of cells beside a chart along the top row first', () => {
    const column = { ...REPEAT, repeat: ['b', 'c'], columns: 1, spec: { ...REPEAT.spec, encoding: { x: DAY, y: { field: { repeat: 'repeat' }, type: 'quantitative' } } } };

    const maidr = convert({ hconcat: [column, SALES] });

    expect(panels(maidr)).toEqual([['b', 'Sales'], ['c']]);
  });

  it('reads a repeat in a concat nested in a concat', () => {
    const maidr = convert({ vconcat: [{ hconcat: [SALES, REPEAT] }, SALES] });

    expect(panels(maidr)).toEqual([['Sales', 'b', 'c'], ['Sales']]);
    expect(maidr.subplots.flat().map(subplot => subplot.layers[0].id)).toEqual(['0_0_0', '0_1_0_0', '0_1_1_0', '1_0']);
  });

  it('runs the concat\'s transforms before the repeat\'s and the cell\'s', () => {
    // A window on the concat ranks the rows; a line over a rank is a bump
    // chart only where the ranking is seen.
    const ranked = {
      // The ranks are written in, as the window computes them: without a
      // view a layer reading a field no row holds is left out (#1854).
      data: { values: [{ t: 1, team: 'x', v: 3, rank: 2 }, { t: 1, team: 'y', v: 5, rank: 1 }, { t: 2, team: 'x', v: 6, rank: 1 }, { t: 2, team: 'y', v: 4, rank: 2 }] },
      repeat: { column: ['rank'] },
      spec: {
        mark: 'line',
        encoding: {
          x: { field: 't', type: 'ordinal' },
          y: { field: { repeat: 'column' }, type: 'ordinal' },
          color: { field: 'team', type: 'nominal' },
        },
      },
    };

    const maidr = convert({
      transform: [{ window: [{ op: 'rank', as: 'rank' }], sort: [{ field: 'v', order: 'descending' }], groupby: ['t'] }],
      hconcat: [ranked],
    });

    expect(maidr.subplots[0][0].layers[0].type).toBe('bump');
  });

  it('numbers the datasets of the charts after a repeat on from its cells', () => {
    // Vega numbers `data_<k>` in sequence across the compiled spec, so two
    // cells before a chart leave the chart the third.
    const datasets: Record<string, Array<Record<string, unknown>>> = {
      data_0: [{ a: 'Mon', b: 1, c: 10 }],
      data_1: [{ a: 'Mon', b: 2, c: 20 }],
      data_2: [{ a: 'Mon', b: 7, c: 70 }],
    };
    const view = {
      data: (name: string) => {
        if (!datasets[name])
          throw new Error(`no dataset ${name}`);
        return datasets[name];
      },
      container: () => null,
      runAsync: async (): Promise<unknown> => view,
      scale: () => undefined,
    } as unknown as VegaView;

    const maidr = convert({ hconcat: [REPEAT, SALES] }, view);

    const values = maidr.subplots.flat().map(subplot => (subplot.layers[0].data as Array<{ y: number }>).map(point => point.y));
    expect(values).toEqual([[1], [20], [7]]);
  });

  it('still falls back to the empty figure when a cell has no mark to read', () => {
    const maidr = convert({ hconcat: [SALES, { ...REPEAT, spec: { ...REPEAT.spec, mark: 'image' } }] });

    expect(maidr.subplots).toEqual([[{ layers: [] }]]);
    expect(warn).toHaveBeenCalledWith('[maidr/vegalite] Concat spec contains a child with an unsupported mark type.');
  });
});

describe('a vega-lite repeat at the top level', () => {
  it('is read as before', () => {
    const maidr = convert(REPEAT);

    expect(panels(maidr)).toEqual([['b', 'c']]);
    expect(maidr.subplots[0].map(subplot => subplot.layers[0].id)).toEqual(['0_0', '1_0']);
    expect(maidr.subplots[0][1].selector).toBe('g.mark-group.role-scope.child__column_c_group > g > path.background');
  });
});
