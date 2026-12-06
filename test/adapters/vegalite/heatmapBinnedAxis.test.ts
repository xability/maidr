/**
 * A heatmap with a binned axis names each bin (#1749).
 *
 * Vega-Lite compiles `y: { field: 'temp', bin: true }` to two columns,
 * `bin_maxbins_10_temp` and `bin_maxbins_10_temp_end`, and an aggregated row
 * carries no `temp`. The heatmap read the axis by its field, so every bin was
 * the one empty label: the gallery's two-dimensional histogram read "Temp bin
 * is , Days is 3" and had one row.
 *
 * The rows below are what Vega aggregates for weather by a binned
 * temperature, coloured by the count of days. The bins are drawn on a linear
 * scale, which the stub view answers as Vega does: a function from a value
 * to the pixel it is drawn at, with the extent of the bins as its domain.
 */
import type { VegaLiteSpec, VegaView } from '@adapters/vegalite/types';
import type { HeatmapData } from '@type/grammar';
import { vegaLiteToMaidr } from '@adapters/vegalite/converters';
import { describe, expect, it } from '@jest/globals';

/** Days by weather and a binned temperature, as Vega aggregates them. */
const ROWS = [
  { w: 'sun', bin_maxbins_10_temp: 4, bin_maxbins_10_temp_end: 6, __count: 2 },
  { w: 'rain', bin_maxbins_10_temp: 4, bin_maxbins_10_temp_end: 6, __count: 1 },
  { w: 'sun', bin_maxbins_10_temp: 8, bin_maxbins_10_temp_end: 10, __count: 5 },
  { w: 'rain', bin_maxbins_10_temp: 6, bin_maxbins_10_temp_end: 8, __count: 3 },
];

/** A positional channel binned over `temp`. */
const BINNED = { field: 'temp', bin: true, type: 'quantitative' };
const WEATHER = { field: 'w', type: 'nominal' };

/**
 * A linear scale as Vega compiles it: callable, with a domain.
 * @param domain - The extent it maps
 * @param range - The pixels the extent is drawn across, in the domain's order
 * @returns The scale
 */
function linear(domain: [number, number], range: [number, number]): unknown {
  const scale = (value: number): number =>
    range[0] + (value - domain[0]) / (domain[1] - domain[0]) * (range[1] - range[0]);
  return Object.assign(scale, { domain: () => domain });
}

/**
 * A compiled view answering for the named scales and throwing otherwise.
 * @param scales - The scales by name
 * @returns The stub view
 */
function viewWith(scales: Record<string, unknown>): VegaView {
  return {
    scale: (name: string) => {
      if (!(name in scales))
        throw new Error(`Unrecognized scale or projection: ${name}`);
      return scales[name];
    },
  } as unknown as VegaView;
}

/**
 * The grid a heatmap spec converts to.
 * @param rows - The aggregated rows
 * @param x - The x channel
 * @param y - The y channel
 * @param view - The compiled view, when there is one
 * @returns The emitted data
 */
function gridOf(
  rows: Record<string, unknown>[],
  x: Record<string, unknown>,
  y: Record<string, unknown>,
  view?: VegaView,
): HeatmapData {
  const spec = {
    data: { values: rows },
    mark: 'rect',
    encoding: { x, y, color: { aggregate: 'count', type: 'quantitative' } },
  } as unknown as VegaLiteSpec;
  return vegaLiteToMaidr(spec, view).subplots[0][0].layers[0].data as HeatmapData;
}

describe('a vega-lite heatmap with a binned axis', () => {
  it('names each bin on y and draws the highest bin at the top', () => {
    const view = viewWith({
      x: { domain: () => ['rain', 'sun'] },
      y: linear([4, 10], [300, 0]),
    });

    const grid = gridOf(ROWS, WEATHER, BINNED, view);

    // Before: y was [''], one row holding the last count read.
    expect(grid).toEqual({
      x: ['rain', 'sun'],
      y: ['8 through 10', '6 through 8', '4 through 6'],
      points: [[null, 5], [3, null], [1, 2]],
    });
  });

  it('runs a reversed y scale lowest bin first', () => {
    const view = viewWith({
      x: { domain: () => ['rain', 'sun'] },
      y: linear([4, 10], [0, 300]),
    });

    const grid = gridOf(ROWS, WEATHER, BINNED, view);

    expect(grid.y).toEqual(['4 through 6', '6 through 8', '8 through 10']);
    expect(grid.points).toEqual([[1, 2], [3, null], [null, 5]]);
  });

  it('puts the bins in Vega-Lite\'s default order when there is no scale to read', () => {
    const grid = gridOf(ROWS, WEATHER, BINNED);

    expect(grid.y).toEqual(['8 through 10', '6 through 8', '4 through 6']);
  });

  it('names each bin on x, left to right', () => {
    const view = viewWith({
      x: linear([4, 10], [0, 400]),
      y: { domain: () => ['rain', 'sun'] },
    });

    const grid = gridOf(ROWS, BINNED, WEATHER, view);

    expect(grid).toEqual({
      x: ['4 through 6', '6 through 8', '8 through 10'],
      y: ['rain', 'sun'],
      points: [[1, 3, null], [2, null, 5]],
    });
  });

  it('names the bins of both axes of a two-dimensional histogram', () => {
    const rows = [
      { bin_maxbins_10_temp: 4, bin_maxbins_10_temp_end: 6, bin_maxbins_6_d: 0, bin_maxbins_6_d_end: 5, __count: 2 },
      { bin_maxbins_10_temp: 6, bin_maxbins_10_temp_end: 8, bin_maxbins_6_d: 5, bin_maxbins_6_d_end: 10, __count: 4 },
    ];
    const view = viewWith({
      x: linear([4, 8], [0, 400]),
      y: linear([0, 10], [300, 0]),
    });

    const grid = gridOf(rows, BINNED, { field: 'd', bin: { maxbins: 6 }, type: 'quantitative' }, view);

    expect(grid).toEqual({
      x: ['4 through 6', '6 through 8'],
      y: ['5 through 10', '0 through 5'],
      points: [[null, 4], [2, null]],
    });
  });

  it('leaves a row whose bin edges are null off the grid', () => {
    const rows = [...ROWS, { w: 'sun', bin_maxbins_10_temp: null, bin_maxbins_10_temp_end: null, __count: 9 }];

    const grid = gridOf(rows, WEATHER, BINNED);

    // Not a bin "0 through 0" holding the nine.
    expect(grid.y).toEqual(['8 through 10', '6 through 8', '4 through 6']);
    expect(grid.points.flat()).not.toContain(9);
  });

  it('writes a bin edge without the noise of binary fractions', () => {
    const rows = [{ w: 'sun', bin_step_0_1_v: 0.30000000000000004, bin_step_0_1_v_end: 0.4, __count: 1 }];

    const grid = gridOf(rows, WEATHER, { field: 'v', bin: { step: 0.1 }, type: 'quantitative' });

    expect(grid.y).toEqual(['0.3 through 0.4']);
  });
});
