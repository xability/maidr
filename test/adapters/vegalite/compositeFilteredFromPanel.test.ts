/**
 * A composite mark that a filter keeps out of a facet's panel is left out of
 * that panel.
 *
 * An `errorband`, a `boxplot` or an `errorbar` is drawn as its parts, a level
 * or more down (`child_layer_1_layer_0_marks`), so no mark of the layer's own
 * name is drawn, and its rows in a panel were its dataset's narrowed to the
 * panel's values. Vega-Lite splits the rows into panels before the layer's
 * filter runs: a band filtered to panel A draws its parts in panel B with no
 * item, while its dataset holds B's rows. B was announced with a band, or a
 * box, of its rows that the page does not draw, and nothing was outlined.
 *
 * The marks are those vega-lite 6.5.0 draws for these specs.
 */
import type { VegaLiteSpec, VegaView } from '@adapters/vegalite/types';
import type { MaidrSubplot } from '@type/grammar';
import { vegaLiteToMaidr } from '@adapters/vegalite/converters';
import { describe, expect, it } from '@jest/globals';
import { makeView } from './fixtures/testView';

const ROWS = [
  { panel: 'A', t: 1, v: 3 },
  { panel: 'A', t: 1, v: 5 },
  { panel: 'A', t: 2, v: 4 },
  { panel: 'A', t: 2, v: 8 },
  { panel: 'B', t: 1, v: 13 },
  { panel: 'B', t: 1, v: 15 },
  { panel: 'B', t: 2, v: 14 },
  { panel: 'B', t: 2, v: 18 },
];
const T = { field: 't', type: 'ordinal' };
const V = { field: 'v', type: 'quantitative' };
const ONLY_A = [{ filter: 'datum.panel === \'A\'' }];
const MEANS = { mark: 'point', encoding: { x: T, y: { ...V, aggregate: 'mean' } } };

/**
 * A drawn mark, one item per row.
 * @param marktype - What it draws
 * @param name - Its name
 * @param rows - Its items' rows
 * @returns The mark
 */
function mark(marktype: string, name: string, rows: Array<Record<string, unknown>>): Record<string, unknown> {
  return { marktype, name, items: rows.map(datum => ({ datum })) };
}

/**
 * The averaged rows a panel's points are drawn from.
 * @param panel - The panel
 * @returns The rows
 */
function means(panel: string): Array<Record<string, unknown>> {
  const base = panel === 'A' ? 0 : 10;
  return [{ t: 1, mean_v: base + 4 }, { t: 2, mean_v: base + 6 }];
}

/**
 * A compiled facet whose second layer draws its parts in panel A alone.
 * @param parts - The names of the composite's parts, with what each draws
 * @returns The view
 */
function facet(parts: Array<[marktype: string, name: string]>): VegaView {
  const drawn = (panel: string, rows: Array<Record<string, unknown>>): unknown[] => [
    mark('symbol', 'child_layer_0_marks', means(panel)),
    ...parts.map(([marktype, name]) => mark(marktype, name, rows)),
  ];
  const partRows = [{ t: 1, lower_v: 3, upper_v: 5 }, { t: 2, lower_v: 4, upper_v: 8 }];
  const cell = (panel: string, marks: unknown[]): Record<string, unknown> => ({ datum: { panel, count: 4 }, items: marks });
  const root = { marktype: 'group', name: 'root', items: [{ items: [{ marktype: 'group', name: 'cell', items: [cell('A', drawn('A', partRows)), cell('B', drawn('B', []))] }] }] };
  return Object.assign(makeView({ source_0: ROWS }), { scenegraph: () => ({ root }) });
}

/**
 * Convert a faceted spec of the rows.
 * @param composite - The second layer
 * @param view - The compiled view
 * @returns The panels
 */
function panels(composite: unknown, view: VegaView): MaidrSubplot[] {
  const spec = { data: { values: ROWS }, facet: { column: { field: 'panel' } }, spec: { layer: [MEANS, composite] } };
  return vegaLiteToMaidr(spec as unknown as VegaLiteSpec, view).subplots[0];
}

/**
 * The types of a panel's layers.
 * @param panel - The panel
 * @returns The types
 */
function types(panel: MaidrSubplot): string[] {
  return panel.layers.map(layer => layer.type);
}

describe('a composite mark a filter keeps out of a facet panel', () => {
  it('leaves an error band out of the panel it draws nothing in', () => {
    const view = facet([['area', 'child_layer_1_layer_0_marks'], ['line', 'child_layer_1_layer_1_marks'], ['line', 'child_layer_1_layer_2_marks']]);

    const [a, b] = panels({ transform: ONLY_A, mark: { type: 'errorband', extent: 'ci', borders: true }, encoding: { x: T, y: V } }, view);

    // Before: B read a second layer of its own rows.
    expect(types(a)).toHaveLength(2);
    expect(types(b)).toEqual(['dot']);
    expect(b.layers[0].data).toEqual([{ x: '1', y: 14 }, { x: '2', y: 16 }]);
  });

  it('leaves a box plot out of the panel it draws nothing in', () => {
    const view = facet([
      ['rule', 'child_layer_1_layer_0_layer_0_marks'],
      ['rule', 'child_layer_1_layer_0_layer_1_marks'],
      ['rect', 'child_layer_1_layer_1_layer_0_marks'],
      ['rect', 'child_layer_1_layer_1_layer_1_marks'],
    ]);

    const [a, b] = panels({ transform: ONLY_A, mark: 'boxplot', encoding: { x: T, y: V } }, view);

    // Before: B read a box of its own rows, 13 to 18.
    expect(types(a)).toEqual(['dot', 'box']);
    expect(types(b)).toEqual(['dot']);
  });

  it('keeps a composite mark in every panel it draws in', () => {
    const view = facet([['area', 'child_layer_1_layer_0_marks']]);

    const [a] = panels({ mark: { type: 'errorband', extent: 'ci' }, encoding: { x: T, y: V } }, view);

    expect(types(a)).toHaveLength(2);
  });
});
