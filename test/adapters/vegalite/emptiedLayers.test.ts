/**
 * A layer that a filter leaves nothing to draw is not read from its data,
 * outside a facet as in one.
 *
 * A lollipop drawn over bars only for the bar a reader selects is a `rule`
 * and a `point` layer behind a filter on the selection: until something is
 * selected, both are drawn with no item. Outside a facet, marks drawn with no
 * item gave no rows, and the layers were read from their data, which the
 * filter had not touched: the chart was announced as bars and a lollipop of
 * every row, a lollipop the page does not draw, with nothing outlined on it.
 * A facet's panel already left such a layer out.
 *
 * Where no layer draws anything, the layers are kept, empty, rather than
 * left out: a chart of no layers is not bound, and one drawn on the page
 * that cannot be focused tells a reader less than one that says it has no
 * data.
 *
 * The views below imitate what vega-lite 6.5.0 compiles: the marks of each
 * layer are in the scenegraph, the filtered ones with no item, and the
 * guessed `data_0` holds every row.
 */
import type { VegaLiteSpec, VegaView } from '@adapters/vegalite/types';
import type { Maidr } from '@type/grammar';
import { vegaLiteToMaidr } from '@adapters/vegalite/converters';
import { describe, expect, it } from '@jest/globals';

const ROWS = [
  { a: 'Mon', b: 3, c: 30 },
  { a: 'Tue', b: 5, c: 20 },
  { a: 'Wed', b: 4, c: 25 },
];

const DAY = { field: 'a', type: 'ordinal' };
const PICKED = [{ filter: { param: 'pick', empty: false } }];
const NO_ROWS = [{ filter: 'datum.b > 100' }];

/** Bars of `b`, and a lollipop of `c` drawn for the picked bar alone. */
const LAYERS = [
  { mark: 'bar', params: [{ name: 'pick', select: { type: 'point', fields: ['a'] } }] },
  { transform: PICKED, mark: 'rule', encoding: { y: { field: 'c', type: 'quantitative' }, y2: { datum: 0 } } },
  { transform: PICKED, mark: { type: 'point', filled: true }, encoding: { y: { field: 'c', type: 'quantitative' } } },
];

/**
 * A drawn mark, one item per row.
 * @param marktype - What it draws
 * @param name - Its name
 * @param rows - The rows its items are drawn from
 * @returns The mark
 */
function mark(marktype: string, name: string, rows: Array<Record<string, unknown>>): Record<string, unknown> {
  return { marktype, name, items: rows.map(datum => ({ datum })) };
}

/**
 * A compiled view whose bars are drawn and whose lollipop is not.
 * @param prefix - What the layers' names begin with: `''` at the top level, `concat_0_` in a concat
 * @param picked - The rows the lollipop is drawn for
 * @param bars - The rows the bars are drawn for
 * @returns The view
 */
function view(prefix: string, picked: Array<Record<string, unknown>> = [], bars = ROWS): VegaView {
  const marks = [
    mark('rect', `${prefix}layer_0_marks`, bars),
    mark('rule', `${prefix}layer_1_marks`, picked),
    mark('symbol', `${prefix}layer_2_marks`, picked),
  ];
  const datasets: Record<string, unknown[]> = {
    data_0: ROWS,
    ...Object.fromEntries(marks.map(drawn => [drawn.name, drawn.items])),
  };
  const root = { marktype: 'group', name: 'root', items: [{ items: [{ marktype: 'group', name: `${prefix}group`, items: [{ items: marks }] }] }] };
  return {
    data: (name: string) => {
      if (!datasets[name])
        throw new Error(`no dataset ${name}`);
      return datasets[name];
    },
    container: () => null,
    runAsync: async (): Promise<unknown> => undefined,
    scale: () => undefined,
    scenegraph: () => ({ root }),
  } as unknown as VegaView;
}

/**
 * A compiled view of a single bar mark drawn with no item, whose guessed
 * `data_0` holds every row.
 * @param name - The mark's name
 * @returns The view
 */
function single(name: string): VegaView {
  const drawn = mark('rect', name, []);
  const datasets: Record<string, unknown[]> = { data_0: ROWS, source_0: ROWS, [name]: [] };
  return {
    data: (dataset: string) => {
      if (!datasets[dataset])
        throw new Error(`no dataset ${dataset}`);
      return datasets[dataset];
    },
    container: () => null,
    runAsync: async (): Promise<unknown> => undefined,
    scale: () => undefined,
    scenegraph: () => ({ root: { marktype: 'group', name: 'root', items: [{ items: [drawn] }] } }),
  } as unknown as VegaView;
}

/**
 * The type and data of each of the first panel's layers.
 * @param maidr - The converted chart
 * @returns Each layer's type and data
 */
function layersOf(maidr: Maidr): Array<[string, unknown]> {
  return maidr.subplots[0][0].layers.map(layer => [layer.type, layer.data]);
}

/**
 * The types of the first panel's layers.
 * @param maidr - The converted chart
 * @returns The types
 */
function types(maidr: Maidr): string[] {
  return maidr.subplots[0][0].layers.map(layer => layer.type);
}

describe('layers a filter leaves nothing to draw', () => {
  const spec = { data: { values: ROWS }, encoding: { x: DAY, y: { field: 'b', type: 'quantitative' } }, layer: LAYERS };

  it('are not read at the top level', () => {
    const maidr = vegaLiteToMaidr(spec as VegaLiteSpec, view(''));

    // Before: ['bar', 'lollipop'], the lollipop of every row's `c`.
    expect(types(maidr)).toEqual(['bar']);
    expect(maidr.subplots[0][0].layers[0].data).toEqual([{ x: 'Mon', y: 3 }, { x: 'Tue', y: 5 }, { x: 'Wed', y: 4 }]);
  });

  it('are not read in a concat child', () => {
    const { data, ...child } = spec;
    const maidr = vegaLiteToMaidr({ data, hconcat: [child] } as VegaLiteSpec, view('concat_0_'));

    expect(types(maidr)).toEqual(['bar']);
  });

  it('leave a chart of one such layer bound, its layer empty', () => {
    const one = { data: { values: ROWS }, layer: [{ transform: NO_ROWS, mark: 'bar', encoding: { x: DAY, y: { field: 'b', type: 'quantitative' } } }] };

    const maidr = vegaLiteToMaidr(one as VegaLiteSpec, single('layer_0_marks'));

    // Before: a bar layer of every row, which the page does not draw. A
    // chart of no layers is not bound, so the layer is kept, empty: the
    // chart can still be focused and says it has no data.
    expect(layersOf(maidr)).toEqual([['bar', []]]);
  });

  it('leave a chart all of whose layers draw nothing bound, each layer empty', () => {
    // Before: bars of every row and a lollipop of every row. The rule is
    // read as no layer, as it is when it draws something.
    expect(layersOf(vegaLiteToMaidr(spec as VegaLiteSpec, view('', [], [])))).toEqual([['bar', []], ['dot', []]]);
  });

  it('leave a single view whose filter keeps every row out bound, empty', () => {
    const unit = { data: { values: ROWS }, transform: NO_ROWS, mark: 'bar', encoding: { x: DAY, y: { field: 'b', type: 'quantitative' } } };

    // Before: a bar layer of every row.
    expect(layersOf(vegaLiteToMaidr(unit as VegaLiteSpec, single('marks')))).toEqual([['bar', []]]);
  });

  it('leave a pointed line read where its path is drawn', () => {
    // A line with points is drawn as its path, `layer_0_marks`, and its
    // points; no mark is named `marks`.
    const line = { data: { values: ROWS }, mark: { type: 'line', point: true }, encoding: { x: DAY, y: { field: 'b', type: 'quantitative' } } };
    const root = { marktype: 'group', name: 'root', items: [{ items: [mark('line', 'layer_0_marks', ROWS), mark('symbol', 'layer_1_marks', ROWS)] }] };
    const drawnView = { ...single('unused'), data: () => {
      throw new Error('no dataset');
    }, scenegraph: () => ({ root }) } as unknown as VegaView;

    const [[chart]] = vegaLiteToMaidr(line as VegaLiteSpec, drawnView).subplots;

    expect(chart.layers.map(layer => layer.type)).toEqual(['line']);
    expect((chart.layers[0].data as Array<Array<{ y: number }>>)[0].map(point => point.y)).toEqual([3, 5, 4]);
  });

  it('are read from their data in a view not yet run, which draws no mark', () => {
    const notRun = { ...single('unused'), data: () => {
      throw new Error('no dataset');
    }, scenegraph: () => ({ root: { marktype: 'group', name: 'root', items: [] } }) } as unknown as VegaView;
    const unit = { data: { values: ROWS }, mark: 'bar', encoding: { x: DAY, y: { field: 'b', type: 'quantitative' } } };

    expect(layersOf(vegaLiteToMaidr(unit as VegaLiteSpec, notRun))).toEqual([['bar', [{ x: 'Mon', y: 3 }, { x: 'Tue', y: 5 }, { x: 'Wed', y: 4 }]]]);
    expect(types(vegaLiteToMaidr(spec as VegaLiteSpec, notRun))).toEqual(['bar', 'lollipop']);
  });

  it('are read once they draw something', () => {
    const maidr = vegaLiteToMaidr(spec as VegaLiteSpec, view('', [ROWS[1]]));

    expect(types(maidr)).toEqual(['bar', 'lollipop']);
    expect(maidr.subplots[0][0].layers[1].data).toEqual([{ x: 'Tue', y: 20 }]);
  });

  it('are read from their data without a view', () => {
    const maidr = vegaLiteToMaidr(spec as VegaLiteSpec);

    expect(types(maidr)).toEqual(['bar', 'lollipop']);
  });
});
