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

describe('a vega-lite heatmap with a binned axis that skips a bin', () => {
  // No value falls between 8 and 10, so Vega aggregates no row for that bin
  // and draws its band empty (#1814).
  const GAP = [
    { w: 'sun', bin_step_2_temp: 6, bin_step_2_temp_end: 8, __count: 2 },
    { w: 'rain', bin_step_2_temp: 6, bin_step_2_temp_end: 8, __count: 1 },
    { w: 'sun', bin_step_2_temp: 10, bin_step_2_temp_end: 12, __count: 1 },
    { w: 'rain', bin_step_2_temp: 10, bin_step_2_temp_end: 12, __count: 3 },
  ];
  const STEP_2 = { field: 'temp', bin: { step: 2 }, type: 'quantitative' };

  it('keeps the empty bin on the axis, with no value in it', () => {
    const view = viewWith({
      x: { domain: () => ['rain', 'sun'] },
      y: linear([6, 12], [300, 0]),
    });

    const grid = gridOf(GAP, WEATHER, STEP_2, view);

    // Before: y was ['10 through 12', '6 through 8'].
    expect(grid).toEqual({
      x: ['rain', 'sun'],
      y: ['10 through 12', '8 through 10', '6 through 8'],
      points: [[3, 1], [null, null], [1, 2]],
    });
  });

  it('keeps every empty bin of a wider gap, and on x', () => {
    const rows = [
      { w: 'sun', bin_step_2_temp: 0, bin_step_2_temp_end: 2, __count: 2 },
      { w: 'sun', bin_step_2_temp: 6, bin_step_2_temp_end: 8, __count: 4 },
    ];

    const grid = gridOf(rows, STEP_2, WEATHER);

    expect(grid.x).toEqual(['0 through 2', '2 through 4', '4 through 6', '6 through 8']);
    expect(grid.points).toEqual([[2, null, null, 4]]);
  });

  it('writes an added bin\'s edges without the noise of binary fractions', () => {
    const rows = [
      { w: 'sun', bin_step_0_1_v: 0.1, bin_step_0_1_v_end: 0.2, __count: 1 },
      { w: 'sun', bin_step_0_1_v: 0.4, bin_step_0_1_v_end: 0.5, __count: 1 },
    ];

    const grid = gridOf(rows, WEATHER, { field: 'v', bin: { step: 0.1 }, type: 'quantitative' });

    expect(grid.y).toEqual(['0.4 through 0.5', '0.3 through 0.4', '0.2 through 0.3', '0.1 through 0.2']);
  });

  it('adds nothing when the bins do not share one width', () => {
    const rows = [
      { w: 'sun', bin_x_v: 0, bin_x_v_end: 2, __count: 1 },
      { w: 'sun', bin_x_v: 5, bin_x_v_end: 10, __count: 1 },
    ];

    const grid = gridOf(rows, WEATHER, { field: 'v', bin: true, type: 'quantitative' });

    expect(grid.y).toEqual(['5 through 10', '0 through 2']);
  });
});
