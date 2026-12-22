/**
 * A scatter or bubble chart with a series per category is one `point` layer:
 * each point names its series in `zGroup`, the layer lists the series in
 * legend order, and MAIDR makes the combined view and the view per category
 * from that. The layer has one selector, resolved in document order, so its
 * points are listed in the order the markers are drawn -- and series whose
 * markers are drawn in some other order stay a layer each.
 */

import type { HighchartsChart, HighchartsPoint, HighchartsSeries } from '@adapters/highcharts/types';
import type { MaidrLayer, ScatterPoint } from '@type/grammar';
import { highchartsToMaidr } from '@adapters/highcharts/adapter';
import { afterEach, describe, expect, it } from '@jest/globals';
import { TraceType } from '@type/grammar';
import { JSDOM } from 'jsdom';
import { fakeAxis, fakeChart, fakeSeries } from './helpers';

/** A document for the drawn markers; the suite runs in the `node` environment. */
const document = new JSDOM('<!doctype html><body></body>').window.document;

const SVG_NS = 'http://www.w3.org/2000/svg';

const X_AXIS = fakeAxis({ options: { title: { text: 'Station' } } });
const Y_AXIS = fakeAxis({ options: { title: { text: 'Temperature' } } });

interface Cloud {
  name?: string;
  type?: string;
  data: Partial<HighchartsPoint>[];
  yAxis?: HighchartsSeries['yAxis'];
}

/** A chart of scatter-like series on one pair of axes unless a series says otherwise. */
function chartOf(clouds: Cloud[], type = 'scatter'): HighchartsChart {
  return fakeChart({
    type,
    series: clouds.map((cloud, index) => fakeSeries({
      index,
      type: cloud.type ?? type,
      name: cloud.name,
      xAxis: X_AXIS,
      yAxis: cloud.yAxis ?? Y_AXIS,
      data: cloud.data,
    })),
  });
}

function layersOf(chart: HighchartsChart): MaidrLayer[] {
  return highchartsToMaidr(chart)?.subplots[0][0].layers ?? [];
}

/**
 * Draws each series' markers into a group of its own inside the chart's
 * container, as Highcharts does, the groups in the order given.
 *
 * @param chart - The chart
 * @param order - The series indices, in the order their groups are drawn
 */
function draw(chart: HighchartsChart, order: number[]): void {
  const svg = document.createElementNS(SVG_NS, 'svg');
  const seriesGroup = document.createElementNS(SVG_NS, 'g');
  seriesGroup.setAttribute('class', 'highcharts-series-group');
  svg.appendChild(seriesGroup);
  for (const index of order) {
    const group = document.createElementNS(SVG_NS, 'g');
    group.setAttribute('class', `highcharts-markers highcharts-series-${index}`);
    seriesGroup.appendChild(group);
    chart.series[index].data.forEach((point, at) => {
      const mark = document.createElementNS(SVG_NS, 'path');
      mark.setAttribute('class', 'highcharts-point');
      mark.setAttribute('data-mark', `${index}:${at}`);
      group.appendChild(mark);
      point.graphic = { element: mark as unknown as SVGElement };
    });
  }
  // The fake chart's container belongs to another document.
  const container = document.createElement('div');
  container.id = chart.renderTo.id;
  container.appendChild(svg);
  document.body.appendChild(container);
}

afterEach(() => {
  document.body.innerHTML = '';
});

const BAY: Cloud = { name: 'Bay', data: [{ x: 1, y: 16 }, { x: 2, y: 14 }] };
const CAPE: Cloud = { name: 'Cape', data: [{ x: 1, y: 15 }, { x: 3, y: null }, { x: 4, y: 11 }] };
const INLET: Cloud = { name: 'Inlet', data: [{ x: 2, y: 9 }] };

describe('a highcharts scatter with a series per category', () => {
  it('becomes one layer naming each point\'s series, in legend order', () => {
    const layers = layersOf(chartOf([BAY, CAPE, INLET]));

    expect(layers).toHaveLength(1);
    expect(layers[0].type).toBe(TraceType.SCATTER);
    expect(layers[0].id).toBe('0-1-2');
    // No one series names the whole cloud.
    expect(layers[0].name).toBeUndefined();
    expect(layers[0].scatterGroups).toEqual({ levels: ['Bay', 'Cape', 'Inlet'] });
    // A point with no y draws no marker and is no point of its series.
    expect(layers[0].data).toEqual([
      { x: 1, y: 16, zGroup: 'Bay' },
      { x: 2, y: 14, zGroup: 'Bay' },
      { x: 1, y: 15, zGroup: 'Cape' },
      { x: 4, y: 11, zGroup: 'Cape' },
      { x: 2, y: 9, zGroup: 'Inlet' },
    ]);
    expect(layers[0].axes).toEqual({ x: { label: 'Station' }, y: { label: 'Temperature' } });
  });

  it('names the categories by the legend\'s title when it has one', () => {
    const chart = chartOf([BAY, INLET]);
    chart.options.legend = { title: { text: 'Team' } };

    expect(layersOf(chart)[0].scatterGroups).toEqual({ label: 'Team', levels: ['Bay', 'Inlet'] });
  });

  it('pairs the n-th point with the n-th marker its selector matches', () => {
    const chart = chartOf([BAY, INLET]);
    draw(chart, [0, 1]);

    const [layer] = layersOf(chart);
    const marks = [...document.querySelectorAll(layer.selectors as string)];

    expect(marks.map(mark => mark.getAttribute('data-mark'))).toEqual(['0:0', '0:1', '1:0']);
    expect((layer.data as ScatterPoint[]).map(point => [point.zGroup, point.x])).toEqual([
      ['Bay', 1],
      ['Bay', 2],
      ['Inlet', 2],
    ]);
  });

  it('carries a bubble\'s size as z beside its category, and names it', () => {
    const layers = layersOf(chartOf([
      { name: 'Bay', data: [{ x: 1, y: 16, z: 40 }, { x: 2, y: 14 }] },
      { name: 'Cape', data: [{ x: 1, y: 15, z: 7 }] },
    ], 'bubble'));

    expect(layers).toHaveLength(1);
    expect(layers[0].axes?.z).toEqual({ label: 'Size' });
    // A bubble with no size keeps its place and carries no third quantity.
    expect(layers[0].data).toEqual([
      { x: 1, y: 16, z: 40, zGroup: 'Bay' },
      { x: 2, y: 14, zGroup: 'Bay' },
      { x: 1, y: 15, z: 7, zGroup: 'Cape' },
    ]);
  });
});

describe('a highcharts scatter that stays as it was', () => {
  it('reads a single series as one named layer with no category', () => {
    const layers = layersOf(chartOf([BAY]));

    expect(layers).toHaveLength(1);
    expect(layers[0].name).toBe('Bay');
    expect(layers[0].scatterGroups).toBeUndefined();
    expect(layers[0].data).toEqual([{ x: 1, y: 16 }, { x: 2, y: 14 }]);
    expect(layers[0].axes?.z).toBeUndefined();
  });

  it('names a single bubble series\' size', () => {
    const [layer] = layersOf(chartOf([{ name: 'Bay', data: [{ x: 1, y: 16, z: 40 }] }], 'bubble'));

    expect(layer.axes?.z).toEqual({ label: 'Size' });
    expect(layer.data).toEqual([{ x: 1, y: 16, z: 40 }]);
  });

  it('keeps a layer per series on y axes of their own', () => {
    const depth = fakeAxis({ options: { title: { text: 'Depth' } } });

    const layers = layersOf(chartOf([BAY, { ...INLET, yAxis: depth }]));

    expect(layers.map(layer => [layer.name, layer.axes?.y])).toEqual([
      ['Bay', { label: 'Temperature' }],
      ['Inlet', { label: 'Depth' }],
    ]);
    expect(layers.every(layer => layer.scatterGroups === undefined)).toBe(true);
  });

  it('keeps a layer per series when two share a name', () => {
    const layers = layersOf(chartOf([BAY, { ...INLET, name: 'Bay' }]));

    expect(layers.map(layer => layer.name)).toEqual(['Bay', 'Bay']);
    expect(layers[1].data).toEqual([{ x: 2, y: 9 }]);
  });

  it('keeps a scatter beside bubbles a layer of its own', () => {
    const layers = layersOf(chartOf([
      { name: 'Bay', type: 'bubble', data: [{ x: 1, y: 16, z: 40 }] },
      { ...INLET, type: 'scatter' },
    ], 'bubble'));

    expect(layers.map(layer => layer.name)).toEqual(['Bay', 'Inlet']);
  });

  it('keeps a layer per series when the markers are drawn in another order', () => {
    // A series raised with `zIndex` is drawn after the one added after it, so
    // one selector over both would match its markers last.
    const chart = chartOf([BAY, INLET]);
    draw(chart, [1, 0]);

    const layers = layersOf(chart);

    expect(layers.map(layer => layer.name)).toEqual(['Bay', 'Inlet']);
    expect(layers.every(layer => layer.scatterGroups === undefined)).toBe(true);
    // Each still pairs with its own group's markers.
    expect([...document.querySelectorAll(layers[1].selectors as string)]
      .map(mark => mark.getAttribute('data-mark'))).toEqual(['1:0']);
  });

  it('merges the series that share axes and leaves the other alone', () => {
    const depth = fakeAxis({ options: { title: { text: 'Depth' } } });

    const layers = layersOf(chartOf([BAY, { ...CAPE, yAxis: depth }, INLET]));

    expect(layers.map(layer => [layer.id, layer.scatterGroups?.levels])).toEqual([
      ['0-2', ['Bay', 'Inlet']],
      ['1', undefined],
    ]);
  });
});

describe('a scatter on a logarithmic axis', () => {
  it('declares it, one series or several', () => {
    const log = fakeAxis({ options: { type: 'logarithmic' } });
    const data = [{ x: 1, y: 10 }, { x: 2, y: 1000 }];
    const [one] = layersOf(chartOf([{ name: 'Bay', data, yAxis: log }]));
    const [several] = layersOf(chartOf([{ name: 'Bay', data, yAxis: log }, { name: 'Cape', data, yAxis: log }]));

    for (const layer of [one, several]) {
      expect(layer.axes?.y?.scale).toBe('log');
      expect(layer.axes?.x?.scale).toBeUndefined();
    }
  });
});

describe('a highcharts scatter whose points name clusters', () => {
  it('keeps the name or number on a point\'s options, beside its series', () => {
    const [layer] = layersOf(chartOf([
      { name: 'Bay', data: [{ x: 1, y: 2, options: { cluster: 1 } }, { x: 3, y: 4, options: {} }] },
      { name: 'Cape', data: [{ x: 5, y: 6, options: { cluster: 'B' } }, { x: 7, y: 8, options: { cluster: { enabled: true } } }] },
    ]));

    expect(layer.data).toStrictEqual([
      { x: 1, y: 2, cluster: 1, zGroup: 'Bay' },
      { x: 3, y: 4, zGroup: 'Bay' },
      { x: 5, y: 6, cluster: 'B', zGroup: 'Cape' },
      { x: 7, y: 8, zGroup: 'Cape' },
    ]);
  });
});
