/**
 * A heatmap on an inverted Highcharts chart, whose x axis runs down the page.
 *
 * Measured on Highcharts 13.1.1 with the heatmap module, in Chromium, a grid
 * of x categories `c0, c1` and y categories `A, B, C` with `chart.inverted`:
 * `c0` is drawn at the top -- an inverted chart reverses its x axis by
 * default -- and `A` at the left. Read as an upright grid, the reader started
 * at `c1, A`, ArrowUp moved right to `c1, B` and ArrowRight moved up to
 * `c0, B`: the rows were the columns.
 */
import type { HeatmapData, MaidrLayer } from '@type/grammar';
import { highchartsToMaidr } from '@adapters/highcharts/adapter';
import { describe, expect, it } from '@jest/globals';
import { fakeAxis, fakeChart, fakeGraphic, fakeSeries } from './helpers';

const X = ['c0', 'c1'];
const Y = ['A', 'B', 'C'];

/**
 * The layer an inverted two-by-three heatmap converts to, and its cells.
 * @param xReversed - Whether Highcharts draws the x axis reversed, as it does
 *   by default on an inverted chart
 * @param yReversed - Whether it draws the y axis reversed
 * @returns The emitted layer and each cell's element, by `10 * y + x`
 */
function invertedLayer(xReversed: boolean, yReversed = false): { layer: MaidrLayer; cells: Map<number, SVGElement> } {
  const xAxis = fakeAxis({ categories: X, reversed: xReversed, options: { title: { text: 'Col' } } } as never);
  const yAxis = fakeAxis({ categories: Y, reversed: yReversed, options: { title: { text: 'Row' } } } as never);
  const cells = new Map<number, SVGElement>();
  const data = Y.flatMap((_, y) => X.map((__, x) => {
    const graphic = fakeGraphic();
    cells.set(10 * y + x, graphic.element);
    return { x, y, options: { value: 10 * y + x }, graphic };
  }));
  const series = fakeSeries({ index: 0, type: 'heatmap', name: 'H', xAxis, yAxis, data } as never);
  const chart = fakeChart({ type: 'heatmap', inverted: true, series: [series], xAxis: [xAxis], yAxis: [yAxis] });
  return { layer: highchartsToMaidr(chart).subplots[0][0].layers[0] as MaidrLayer, cells };
}

describe('a heatmap on an inverted Highcharts chart', () => {
  it('reads the x axis as the rows, top first, and the y axis as the columns', () => {
    const data = invertedLayer(true).layer.data as HeatmapData;

    // `c0` at the top, `A` at the left: row `c0` holds the cells with x = 0.
    expect(data).toEqual({
      x: ['A', 'B', 'C'],
      y: ['c0', 'c1'],
      points: [[0, 10, 20], [1, 11, 21]],
    });
  });

  it('turns the rows over when the x axis is set upright', () => {
    const data = invertedLayer(false).layer.data as HeatmapData;

    expect(data.y).toEqual(['c1', 'c0']);
    expect(data.points[0]).toEqual([1, 11, 21]);
  });

  it('turns the columns round when the y axis is reversed', () => {
    const data = invertedLayer(true, true).layer.data as HeatmapData;

    expect(data.x).toEqual(['C', 'B', 'A']);
    expect(data.points[0]).toEqual([20, 10, 0]);
  });

  it('names the axes after the ones drawn across and down the page', () => {
    const { layer } = invertedLayer(true);

    expect(layer.axes?.x).toEqual({ label: 'Row' });
    expect(layer.axes?.y).toEqual({ label: 'Col' });
  });

  it('points each selector at the cell the payload puts there', () => {
    // The selector grid runs bottom row first. Its first cell is the bottom
    // left one: `c1`, `A`, which holds 1.
    const { layer, cells } = invertedLayer(true);
    const grid = layer.selectors as string[][];
    const stamps = (selector: string): string => /row="(\d+)"\]\[data-maidr-col="(\d+)"/.exec(selector)?.slice(1).join(',') ?? '';
    const stampOf = (value: number): string => {
      const element = cells.get(value);
      return `${element?.getAttribute('data-maidr-row')},${element?.getAttribute('data-maidr-col')}`;
    };

    expect(stamps(grid[0][0])).toBe(stampOf(1));
    expect(stamps(grid[0][2])).toBe(stampOf(21));
    expect(stamps(grid[1][0])).toBe(stampOf(0));
  });
});
