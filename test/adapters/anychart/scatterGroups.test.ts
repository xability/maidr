/**
 * A scatter with a series per category is one `point` layer.
 *
 * Measured on AnyChart 9.0.0 (Chromium, a 600 x 400 `anychart.scatter()`):
 * series added with `chart.marker()` or `chart.bubble()` answer the same
 * object from `xScale()` and from `yScale()`, are named `Series 0`, `Series 1`
 * … unless the chart names them, and each draws its points into a layer of
 * its own, the layers in z-index order and the points in row order. The
 * legend's title is off by default and reads `Title text`; a bubble series'
 * default tooltip prints its third field as `Size`.
 *
 * So each point carries its series' name as `zGroup`, the layer lists the
 * names in legend order, and the points are listed in the order the marks are
 * drawn: one selector over every series' stamps matches in document order,
 * and `ScatterTrace` pairs the n-th element with the n-th point.
 *
 * jsdom implements no `getBBox`, so each shape is given a box of its own.
 */

import type {
  AnyChartBinderOptions,
  AnyChartInstance,
  AnyChartIterator,
  AnyChartScale,
  AnyChartSeries,
} from '@adapters/anychart/types';
import type { MaidrLayer, ScatterPoint } from '@type/grammar';
import { anyChartToMaidr, bindAnyChart } from '@adapters/anychart/converters';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { TraceType } from '@type/grammar';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>');
Object.assign(globalThis, {
  document: dom.window.document,
  window: dom.window,
  HTMLElement: dom.window.HTMLElement,
  SVGElement: dom.window.SVGElement,
  Node: dom.window.Node,
  CustomEvent: dom.window.CustomEvent,
  MutationObserver: dom.window.MutationObserver,
});

const SVG_NS = 'http://www.w3.org/2000/svg';
const POINT_ATTR = 'data-maidr-anychart-point';

type Row = Record<string, unknown>;

/** The chart's own scales, which every series answers unless given another. */
const X_SCALE = { getType: () => 'linear', inverted: () => false } as unknown as AnyChartScale;
const Y_SCALE = { getType: () => 'linear', inverted: () => false } as unknown as AnyChartScale;

function createIterator(rows: Row[]): AnyChartIterator {
  let index = -1;
  return {
    advance: () => ++index < rows.length,
    get: (field: string) => rows[index]?.[field],
    getIndex: () => index,
    getRowsCount: () => rows.length,
    reset: () => {
      index = -1;
    },
  };
}

function createSeries(
  seriesType: string,
  name: string,
  rows: Row[],
  overrides: Partial<AnyChartSeries> = {},
): AnyChartSeries {
  return {
    id: () => 0,
    name: () => name,
    seriesType: () => seriesType,
    getIterator: () => createIterator(rows),
    getPoint: () => ({ get: () => undefined, getIndex: () => 0, exists: () => false }),
    getStat: () => undefined,
    xScale: () => X_SCALE,
    yScale: () => Y_SCALE,
    ...overrides,
  } as AnyChartSeries;
}

function createChart(
  series: AnyChartSeries[],
  container?: HTMLElement,
  legendTitle?: { enabled: boolean; text: string },
): AnyChartInstance {
  return {
    title: () => 'Surveys',
    container: () => container ?? null,
    getType: () => 'scatter',
    getSeriesCount: () => series.length,
    getSeriesAt: (i: number) => series[i] ?? null,
    xScale: () => X_SCALE,
    yScale: () => Y_SCALE,
    ...(legendTitle
      ? {
          legend: () => ({
            enabled: () => true,
            title: () => ({ enabled: () => legendTitle.enabled, text: () => legendTitle.text }),
          }),
        }
      : {}),
  } as unknown as AnyChartInstance;
}

/**
 * A rendered chart of one `ac_layer_` per entry of `layers`, in the order
 * given, each holding one marker per entry, in the order given. A marker is
 * tagged with the name it is given, so a test can say which one is which.
 */
function createRenderedChart(id: string, layers: string[][]): HTMLElement {
  const container = document.createElement('div');
  container.id = id;
  const svg = document.createElementNS(SVG_NS, 'svg');
  container.appendChild(svg);
  document.body.appendChild(container);

  let drawn = 0;
  layers.forEach((names, l) => {
    const layer = document.createElementNS(SVG_NS, 'g');
    layer.id = `ac_layer_${id}_${l}`;
    svg.appendChild(layer);
    for (const name of names) {
      const el = document.createElementNS(SVG_NS, 'path');
      const cx = 100 + drawn * 40;
      drawn += 1;
      el.setAttribute('fill', '#64b5f6');
      el.setAttribute('d', `M ${cx - 5} 95 L ${cx + 5} 105`);
      el.setAttribute('data-mark', name);
      Object.defineProperty(el, 'getBBox', {
        value: () => ({ x: cx - 5, y: 95, width: 10, height: 10 }),
      });
      layer.appendChild(el);
    }
  });
  return container;
}

function layersOf(chart: AnyChartInstance, options?: AnyChartBinderOptions): MaidrLayer[] {
  return anyChartToMaidr(chart, options)?.subplots[0][0].layers ?? [];
}

const BAY: Row[] = [{ x: 1, value: 16 }, { x: 3, value: 12 }, { x: 2, value: 14 }];
const CAPE: Row[] = [{ x: 1, value: 15 }, { x: 4, value: null }, { x: 5, value: 11 }];

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('an anychart scatter with a series per category', () => {
  it('becomes one layer naming each point\'s series, in legend order', () => {
    const chart = createChart([
      createSeries('marker', 'Bay', BAY, { zIndex: () => 30 }),
      createSeries('marker', 'Cape', CAPE, { zIndex: () => 30.00001 }),
    ]);

    const layers = layersOf(chart);

    expect(layers).toHaveLength(1);
    expect(layers[0].type).toBe(TraceType.SCATTER);
    expect(layers[0].id).toBe('0-1');
    expect(layers[0].scatterGroups).toEqual({ levels: ['Bay', 'Cape'] });
    // Row order within a series, and a row with no value is no point.
    expect(layers[0].data).toEqual([
      { x: 1, y: 16, zGroup: 'Bay' },
      { x: 3, y: 12, zGroup: 'Bay' },
      { x: 2, y: 14, zGroup: 'Bay' },
      { x: 1, y: 15, zGroup: 'Cape' },
      { x: 5, y: 11, zGroup: 'Cape' },
    ]);
    expect(layers[0].selectors).toBe(`[${POINT_ATTR}^="0-"], [${POINT_ATTR}^="1-"]`);
    expect(layers[0].axes?.z).toBeUndefined();
  });

  it('pairs the n-th point with the n-th mark its selector matches', () => {
    const container = createRenderedChart('paired', [
      ['Bay 1', 'Bay 3', 'Bay 2'],
      ['Cape 1', 'Cape 5'],
    ]);
    const chart = createChart([
      createSeries('marker', 'Bay', BAY, { zIndex: () => 30 }),
      createSeries('marker', 'Cape', CAPE, { zIndex: () => 30.00001 }),
    ], container);

    bindAnyChart(chart);
    const [layer] = layersOf(chart);
    const marks = [...document.querySelectorAll(layer.selectors as string)];

    expect(marks.map(mark => mark.getAttribute('data-mark')))
      .toEqual((layer.data as ScatterPoint[]).map(point => `${point.zGroup} ${point.x}`));
  });

  it('lists a series raised above the others where its marks are drawn', () => {
    // `zIndex(40)` on the first series: AnyChart writes its layer last, so
    // one selector over both series matches its marks last.
    const container = createRenderedChart('raised', [
      ['Cape 1', 'Cape 5'],
      ['Bay 1', 'Bay 3', 'Bay 2'],
    ]);
    const chart = createChart([
      createSeries('marker', 'Bay', BAY, { zIndex: () => 40 }),
      createSeries('marker', 'Cape', CAPE, { zIndex: () => 30.00001 }),
    ], container);

    bindAnyChart(chart);
    const [layer] = layersOf(chart);
    const marks = [...document.querySelectorAll(layer.selectors as string)];

    expect((layer.data as ScatterPoint[]).map(point => point.zGroup))
      .toEqual(['Cape', 'Cape', 'Bay', 'Bay', 'Bay']);
    expect(marks.map(mark => mark.getAttribute('data-mark')))
      .toEqual((layer.data as ScatterPoint[]).map(point => `${point.zGroup} ${point.x}`));
    // The legend is still in series order.
    expect(layer.scatterGroups?.levels).toEqual(['Bay', 'Cape']);
  });

  it('names the categories by the legend\'s title only when it is drawn', () => {
    const series = (): AnyChartSeries[] => [
      createSeries('marker', 'Bay', BAY),
      createSeries('marker', 'Cape', CAPE),
    ];

    const shown = layersOf(createChart(series(), undefined, { enabled: true, text: 'Team' }));
    // AnyChart keeps `Title text` on a legend whose title is off.
    const hidden = layersOf(createChart(series(), undefined, { enabled: false, text: 'Title text' }));

    expect(shown[0].scatterGroups).toEqual({ label: 'Team', levels: ['Bay', 'Cape'] });
    expect(hidden[0].scatterGroups).toEqual({ levels: ['Bay', 'Cape'] });
  });
});

describe('an anychart bubble chart', () => {
  const sized: Row[] = [{ x: 1, value: 16, size: 40 }, { x: 2, value: 14, size: '' }];

  it('carries each bubble\'s size as z beside its category, named Size', () => {
    const chart = createChart([
      createSeries('bubble', 'Bay', sized),
      createSeries('bubble', 'Cape', [{ x: 3, value: 9, size: '7' }]),
    ]);

    const [layer] = layersOf(chart);

    expect(layer.axes?.z).toEqual({ label: 'Size' });
    // An empty size draws a bubble and measures nothing.
    expect(layer.data).toEqual([
      { x: 1, y: 16, z: 40, zGroup: 'Bay' },
      { x: 2, y: 14, zGroup: 'Bay' },
      { x: 3, y: 9, z: 7, zGroup: 'Cape' },
    ]);
  });

  it('lets the caller name the size', () => {
    const chart = createChart([createSeries('bubble', 'Bay', sized)]);

    const [layer] = layersOf(chart, { axes: { z: 'Population (millions)' } });

    expect(layer.axes?.z).toEqual({ label: 'Population (millions)' });
  });

  it('reads a single series as it was, with its size and no category', () => {
    const [layer] = layersOf(createChart([createSeries('bubble', 'Bay', sized)]));

    expect(layer.id).toBe('0');
    expect(layer.scatterGroups).toBeUndefined();
    expect(layer.data).toEqual([{ x: 1, y: 16, z: 40 }, { x: 2, y: 14 }]);
    expect(layer.selectors).toBe(`[${POINT_ATTR}^="0-"]`);
  });
});

describe('anychart series that stay a layer each', () => {
  const ids = (layers: MaidrLayer[]): string[] => layers.map(layer => layer.id);

  it('on y scales of their own', () => {
    const own = { getType: () => 'linear' } as unknown as AnyChartScale;
    const layers = layersOf(createChart([
      createSeries('marker', 'Bay', BAY),
      createSeries('marker', 'Cape', CAPE, { yScale: () => own }),
    ]));

    expect(ids(layers)).toEqual(['0', '1']);
    expect(layers.every(layer => layer.scatterGroups === undefined)).toBe(true);
    expect(layers[1].data).toEqual([{ x: 1, y: 15 }, { x: 5, y: 11 }]);
  });

  it('when two share a name', () => {
    const layers = layersOf(createChart([
      createSeries('marker', 'Team', BAY),
      createSeries('marker', 'Team', CAPE),
    ]));

    expect(ids(layers)).toEqual(['0', '1']);
  });

  it('when markers sit beside bubbles', () => {
    const layers = layersOf(createChart([
      createSeries('bubble', 'Bay', [{ x: 1, value: 16, size: 40 }]),
      createSeries('marker', 'Cape', CAPE),
    ]));

    expect(ids(layers)).toEqual(['0', '1']);
    expect(layers[0].axes?.z).toEqual({ label: 'Size' });
    expect(layers[1].axes?.z).toBeUndefined();
  });

  it('when the caller names the marks of each series', () => {
    const layers = layersOf(
      createChart([createSeries('marker', 'Bay', BAY), createSeries('marker', 'Cape', CAPE)]),
      { selectors: ['#bay circle', '#cape circle'] },
    );

    expect(layers.map(layer => layer.selectors)).toEqual(['#bay circle', '#cape circle']);
    expect(layers.every(layer => layer.scatterGroups === undefined)).toBe(true);
  });

  it('and a hidden series leaves the one beside it a plain scatter', () => {
    const layers = layersOf(createChart([
      createSeries('marker', 'Bay', BAY),
      createSeries('marker', 'Cape', CAPE, { enabled: () => false }),
    ]));

    expect(ids(layers)).toEqual(['0']);
    expect(layers[0].scatterGroups).toBeUndefined();
    expect((layers[0].data as ScatterPoint[]).every(point => point.zGroup === undefined)).toBe(true);
  });
});

describe('an anychart scatter on a log scale', () => {
  it('declares the axis logarithmic, one series or several', () => {
    const log = { yScale: () => ({ ...Y_SCALE, getType: () => 'log' }) as unknown as AnyChartScale };
    const [one] = layersOf(createChart([createSeries('marker', 'Bay', BAY, log)]));
    const [several] = layersOf(createChart([
      createSeries('marker', 'Bay', BAY, log),
      createSeries('marker', 'Cape', CAPE, log),
    ]));

    for (const layer of [one, several]) {
      expect(layer.axes?.y?.scale).toBe('log');
      expect(layer.axes?.x?.scale).toBeUndefined();
    }
  });
});
