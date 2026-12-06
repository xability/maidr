/**
 * An `errorband` is read from the rows its band is drawn from, with the
 * bounds Vega computed, and is given no selector (#1820).
 *
 * An `errorband` is a composite mark, a layer of its parts: its band is drawn
 * a level down, `child_layer_1_layer_0_marks` in a facet's panel, from rows
 * Vega aggregated into `center_`, `lower_` and `upper_` columns. In a panel
 * the layer was read from the panel's share of its raw rows instead, as the
 * means with no interval for `extent: 'ci'`, and its selector named
 * `child_layer_1_marks`, which matches nothing. The band is one `<path>` for
 * every point, and `ErrorBarTrace` outlines one element per point, so a
 * selector naming it would be refused as well.
 *
 * The marks are those vega-lite 6.5.0 draws for these specs.
 */
import type { VegaLiteSpec, VegaView } from '@adapters/vegalite/types';
import type { ErrorBarPoint, MaidrLayer } from '@type/grammar';
import { vegaLiteToMaidr } from '@adapters/vegalite/converters';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { TraceType } from '@type/grammar';
import { makeView } from './fixtures/testView';

const ROWS = [1, 2, 3].flatMap(t => [
  ...[2 + t, 4 + t, 6 + t].map(v => ({ g: 'North', t, v })),
  ...[10 + t, 14 + t, 18 + t].map(v => ({ g: 'South', t, v })),
]);
const T = { field: 't', type: 'quantitative' };
const V = { field: 'v', type: 'quantitative' };
const LINE = { mark: 'line', encoding: { x: T, y: { ...V, aggregate: 'mean' } } };
const BAND = { mark: { type: 'errorband', extent: 'ci' }, encoding: { x: T, y: V } };

/** The rows Vega aggregates North's band into: the bounds it draws. */
const NORTH_BAND = [
  { t: 1, center_v: 5, lower_v: 3, upper_v: 7 },
  { t: 2, center_v: 6, lower_v: 4, upper_v: 8 },
  { t: 3, center_v: 7, lower_v: 5, upper_v: 9 },
];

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
 * The means a panel's line is drawn from.
 * @param panel - The panel
 * @returns The rows
 */
function means(panel: string): Array<Record<string, unknown>> {
  const base = panel === 'North' ? 4 : 14;
  return [1, 2, 3].map(t => ({ t, mean_v: base + t }));
}

/**
 * A compiled facet whose band is drawn in North alone, as a filter on the
 * band layer leaves it.
 * @returns The view
 */
function facet(): VegaView {
  const drawn = (panel: string, band: Array<Record<string, unknown>>): unknown[] => [
    mark('line', 'child_layer_0_marks', means(panel)),
    mark('area', 'child_layer_1_layer_0_marks', band),
  ];
  const cell = (panel: string, marks: unknown[]): Record<string, unknown> => ({ datum: { g: panel, count: 9 }, items: marks });
  const root = { marktype: 'group', name: 'root', items: [{ items: [{ marktype: 'group', name: 'cell', items: [cell('North', drawn('North', NORTH_BAND)), cell('South', drawn('South', []))] }] }] };
  return Object.assign(makeView({ source_0: ROWS }), { scenegraph: () => ({ root }) });
}

describe('a vega-lite errorband', () => {
  let warn: jest.SpiedFunction<typeof console.warn>;
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    warn.mockRestore();
  });

  /**
   * North's band layer, converted.
   * @returns The layer
   */
  function northBand(): MaidrLayer {
    const spec = {
      data: { values: ROWS },
      facet: { column: { field: 'g', type: 'nominal' } },
      spec: { layer: [LINE, { ...BAND, transform: [{ filter: 'datum.g === "North"' }] }] },
    };
    const [north] = vegaLiteToMaidr(spec as unknown as VegaLiteSpec, facet()).subplots[0];
    expect(north.layers.map(layer => layer.type)).toEqual([TraceType.LINE, TraceType.ERROR_BAR]);
    return north.layers[1];
  }

  it('reads a facet panel\'s band with the bounds it is drawn at', () => {
    // Before: [{x:'1',y:5},{x:'2',y:6},{x:'3',y:7}], the means alone.
    expect(northBand().data as ErrorBarPoint[]).toEqual([
      { x: '1', y: 5, yMin: 3, yMax: 7 },
      { x: '2', y: 6, yMin: 4, yMax: 8 },
      { x: '3', y: 7, yMin: 5, yMax: 9 },
    ]);
  });

  it('gives the band no selector and says once that it is not outlined', () => {
    // Before: `g.mark-area.role-mark.child_layer_1_marks path` in the panel,
    // which matches nothing: the band is drawn a level down.
    expect(northBand().selectors).toBeUndefined();
    const said = warn.mock.calls.map(call => String(call[0])).filter(text => text.includes('errorband'));
    expect(said).toHaveLength(1);
    expect(said[0]).toContain('"0_1"');
  });

  it('reads a band outside a facet from the rows it is drawn from', () => {
    // The band's own mark dataset, `layer_1_layer_0_marks`, ahead of the raw
    // rows the guessed `data_1` holds.
    const view = makeView({
      source_0: ROWS,
      data_1: ROWS,
      layer_1_layer_0_marks: NORTH_BAND.map(datum => ({ datum })),
    });
    const spec = { data: { values: ROWS }, layer: [LINE, BAND] };

    const band = vegaLiteToMaidr(spec as unknown as VegaLiteSpec, view).subplots[0][0].layers[1];

    expect(band.type).toBe(TraceType.ERROR_BAR);
    expect((band.data as ErrorBarPoint[]).map(point => [point.yMin, point.yMax])).toEqual([[3, 7], [4, 8], [5, 9]]);
    // Before: `g.mark-area.role-mark.layer_1_marks path`, which matches nothing.
    expect(band.selectors).toBeUndefined();
  });
});
