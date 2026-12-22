/**
 * @jest-environment jsdom
 */

/**
 * A scatter or bubble chart with a series per category is one `point` layer:
 * each point names its series in `zGroup`, the layer lists the series in
 * legend order, and MAIDR makes the combined view and the view per category
 * from that. The layer has one selector, so its points are listed in the
 * order that selector matches their markers.
 */

import type { MaidrLayer, ScatterPoint } from '@type/grammar';
import type { FakeChart } from './helpers';
import { apexchartsToMaidr } from '@adapters/apexcharts';
import { afterAll, afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { TraceType } from '@type/grammar';
import { drawMarkers, fakeChart, matches } from './helpers';

const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

beforeEach(() => {
  warn.mockClear();
});

afterEach(() => {
  document.body.innerHTML = '';
});

afterAll(() => {
  warn.mockRestore();
});

function layersOf(chart: FakeChart, options = {}): MaidrLayer[] {
  return apexchartsToMaidr(chart, options).subplots[0][0].layers;
}

/** The `d` of each marker a layer's selector matches, in match order. */
function marksOf(layer: MaidrLayer): (string | null)[] {
  return matches(layer.selectors as string).map(mark => mark.getAttribute('d'));
}

describe('a scatter with a series per category', () => {
  it('should become one layer naming each point\'s series, in legend order', () => {
    const chart = fakeChart({
      type: 'scatter',
      series: [
        { name: 'Bay', values: [2, 3], x: [1, 2] },
        { name: 'Cape', values: [1, null], x: [4, 5] },
        { name: 'Inlet', values: [7], x: [6] },
      ],
      isXNumeric: true,
    });

    const layers = layersOf(chart);

    expect(layers).toHaveLength(1);
    expect(layers[0].type).toBe(TraceType.SCATTER);
    expect(layers[0].name).toBeUndefined();
    expect(layers[0].scatterGroups).toEqual({ levels: ['Bay', 'Cape', 'Inlet'] });
    expect(layers[0].data).toEqual([
      { x: 1, y: 2, zGroup: 'Bay' },
      { x: 2, y: 3, zGroup: 'Bay' },
      { x: 4, y: 1, zGroup: 'Cape' },
      { x: 6, y: 7, zGroup: 'Inlet' },
    ]);
    // No size was measured, so no third axis is named.
    expect(layers[0].axes?.z).toBeUndefined();
  });

  it('should list the points in the order its one selector matches their markers', () => {
    // The second series' group is drawn first, as ApexCharts draws a combo
    // chart's renderers out of series order.
    const chart = fakeChart({
      type: 'scatter',
      series: [
        { name: 'Bay', values: [2, 3], x: [1, 2] },
        { name: 'Cape', values: [5, 6], x: [4, 5] },
      ],
      isXNumeric: true,
      draw: (dom) => {
        drawMarkers(dom.series(1, 'apexcharts-scatter-series'), [5, 6], true);
        drawMarkers(dom.series(0, 'apexcharts-scatter-series'), [2, 3]);
      },
    });

    const [layer] = layersOf(chart);
    const data = layer.data as ScatterPoint[];

    expect(data.map(point => point.zGroup)).toEqual(['Cape', 'Cape', 'Bay', 'Bay']);
    // The legend's order is still series order, whatever was drawn first.
    expect(layer.scatterGroups?.levels).toEqual(['Bay', 'Cape']);
    // `drawMarkers` writes each marker's value into its `d`.
    expect(marksOf(layer)).toEqual(data.map((point, n) => `M ${n % 2} ${point.y}`));
  });

  it('should leave out a series hidden through the legend', () => {
    const chart = fakeChart({
      type: 'scatter',
      series: [
        { name: 'Bay', values: [2], x: [1] },
        { name: 'Cape', values: [], x: [] },
        { name: 'Inlet', values: [7], x: [6] },
      ],
      isXNumeric: true,
      globals: { collapsedSeriesIndices: [1] },
    });

    const [layer] = layersOf(chart);

    expect(layer.scatterGroups?.levels).toEqual(['Bay', 'Inlet']);
    expect((layer.data as ScatterPoint[]).map(point => point.zGroup)).toEqual(['Bay', 'Inlet']);
  });
});

describe('a bubble chart', () => {
  it('should carry each bubble\'s size as z, named by the tooltip\'s title', () => {
    const chart = fakeChart({
      type: 'bubble',
      series: [
        { name: 'Bay', values: [2, 3], x: [1, 2] },
        { name: 'Cape', values: [5], x: [4] },
      ],
      isXNumeric: true,
      globals: { seriesZ: [[50, null], [7]] },
      config: { tooltip: { z: { title: 'Population: ' } } },
    });

    const [layer] = layersOf(chart);

    expect(layer.axes?.z).toEqual({ label: 'Population' });
    // A bubble with no size keeps its place and carries no third quantity.
    expect(layer.data).toEqual([
      { x: 1, y: 2, z: 50, zGroup: 'Bay' },
      { x: 2, y: 3, zGroup: 'Bay' },
      { x: 4, y: 5, z: 7, zGroup: 'Cape' },
    ]);
  });

  it('should let the caller name the size', () => {
    const chart = fakeChart({
      type: 'bubble',
      series: [{ name: 'Bay', values: [2], x: [1] }],
      isXNumeric: true,
      globals: { seriesZ: [[50]] },
      config: { tooltip: { z: { title: 'Size: ' } } },
    });

    expect(layersOf(chart)[0].axes?.z).toEqual({ label: 'Size' });
    expect(layersOf(chart, { axes: { z: 'Population (millions)' } })[0].axes?.z)
      .toEqual({ label: 'Population (millions)' });
  });

  it('should keep a single series as it was, with its size', () => {
    const chart = fakeChart({
      type: 'bubble',
      series: [{ name: 'Countries', values: [2, 3], x: [1, 2] }],
      isXNumeric: true,
      globals: { seriesZ: [[50, 5]] },
    });

    const layers = layersOf(chart);

    expect(layers).toHaveLength(1);
    expect(layers[0].name).toBe('Countries');
    expect(layers[0].scatterGroups).toBeUndefined();
    expect(layers[0].data).toEqual([{ x: 1, y: 2, z: 50 }, { x: 2, y: 3, z: 5 }]);
  });
});

describe('series that cannot be read as one layer', () => {
  it('should stay a layer each when two share a name', () => {
    const chart = fakeChart({
      type: 'scatter',
      series: [{ name: 'Bay', values: [2], x: [1] }, { name: 'Bay', values: [5], x: [4] }],
      isXNumeric: true,
    });

    const layers = layersOf(chart);

    expect(layers.map(layer => layer.name)).toEqual(['Bay', 'Bay']);
    expect(layers.map(layer => layer.scatterGroups)).toEqual([undefined, undefined]);
    expect(layers[1].data).toEqual([{ x: 4, y: 5 }]);
  });

  it('should stay a layer each on y axes of their own', () => {
    const chart = fakeChart({
      type: 'scatter',
      series: [{ name: 'Bay', values: [2], x: [1] }, { name: 'Cape', values: [5], x: [4] }],
      isXNumeric: true,
      globals: { seriesYAxisReverseMap: [0, 1] },
      config: { yaxis: [{ title: { text: 'Depth' } }, { title: { text: 'Salinity' } }] },
    });

    const layers = layersOf(chart);

    expect(layers.map(layer => [layer.name, layer.axes?.y])).toEqual([
      ['Bay', { label: 'Depth' }],
      ['Cape', { label: 'Salinity' }],
    ]);
  });

  it('should stay a layer each for a scatter beside bubbles', () => {
    const chart = fakeChart({
      type: 'bubble',
      series: [
        { name: 'Bay', values: [2], x: [1] },
        { name: 'Cape', type: 'scatter', values: [5], x: [4] },
      ],
      isXNumeric: true,
      globals: { seriesZ: [[50], []] },
    });

    expect(layersOf(chart).map(layer => layer.name)).toEqual(['Bay', 'Cape']);
  });

  it('should stay a layer each when the markers drawn are not the points read', () => {
    // Two markers for one point: paired in order across the series, every
    // later point would be outlined on its neighbour's marker.
    const chart = fakeChart({
      type: 'scatter',
      series: [{ name: 'Bay', values: [2], x: [1] }, { name: 'Cape', values: [5], x: [4] }],
      isXNumeric: true,
      draw: (dom) => {
        const group = dom.series(0, 'apexcharts-scatter-series');
        drawMarkers(group, [2]);
        drawMarkers(group, [2]);
        drawMarkers(dom.series(1, 'apexcharts-scatter-series'), [5]);
      },
    });

    const layers = layersOf(chart);

    expect(layers.map(layer => layer.name)).toEqual(['Bay', 'Cape']);
    expect(layers.map(layer => layer.scatterGroups)).toEqual([undefined, undefined]);
  });
});

describe('a scatter on a logarithmic y axis', () => {
  it('declares it', () => {
    const [layer] = layersOf(fakeChart({
      type: 'scatter',
      series: [{ name: 'Bay', values: [2, 3000], x: [1, 2] }],
      isXNumeric: true,
      config: { yaxis: [{ title: {}, logarithmic: true }] },
    }));

    expect(layer.axes?.y?.scale).toBe('log');
    expect(layer.axes?.x?.scale).toBeUndefined();
  });
});
