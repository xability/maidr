/**
 * Binding a radar or polar chart with markers a second time stamps the same
 * markers again.
 *
 * The fixture is what AnyChart 8.13.0 drew for
 * `anychart.radar().line([['a', 1], ['b', 2], ['c', 3], ['d', 2.5]])` once
 * bound (a polar line, marker, area or polyline series with markers draws the
 * same kind of circle). The radar stamper skipped markers that already carried its stamp,
 * so a second bind found 0 of 4, warned "Expected 4 radar marks but found 0"
 * and that highlighting was disabled, while the first bind's stamps went on
 * working. Measured in Chromium on 8.13.0 for a radar line and polar line,
 * marker, area and polyline-with-markers series.
 */

import type { AnyChartInstance, AnyChartIterator, AnyChartSeries } from '@adapters/anychart/types';
import { anyChartToMaidr, bindAnyChart } from '@adapters/anychart/converters';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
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
const SPOKE_ATTR = 'data-maidr-anychart-spoke';

/**
 * The four markers 8.13.0 drew, in data order, once binding had turned the
 * line's markers on.
 */
const MARKERS = [
  'M 299.50014509160155 184.83333333413276 A 4 4 0 0 1 291.50014509160155 184.83333333413276 A 4 4 0 0 1 299.50014509160155 184.83333333413276',
  'M 378 198 A 4 4 0 0 1 370 198 A 4 4 0 0 1 378 198',
  'M 298.49946799746084 342.83333333235623 A 4 4 0 0 1 290.49946799746084 342.83333333235623 A 4 4 0 0 1 298.49946799746084 342.83333333235623',
  'M 187.0833333363534 197.9991778142577 A 4 4 0 0 1 179.0833333363534 197.9991778142577 A 4 4 0 0 1 187.0833333363534 197.9991778142577',
];

const ROWS = [
  { x: 'a', value: 1 },
  { x: 'b', value: 2 },
  { x: 'c', value: 3 },
  { x: 'd', value: 2.5 },
];

function element(tag: string, attributes: Record<string, string>, parent: Element): SVGElement {
  const el = document.createElementNS(SVG_NS, tag) as unknown as SVGElement;
  for (const [name, value] of Object.entries(attributes))
    el.setAttribute(name, value);
  parent.appendChild(el);
  return el;
}

function iterator(rows: Array<Record<string, unknown>>): AnyChartIterator {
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

/**
 * A drawn radar as 8.13.0 laid it out: the root layer and chart group, the
 * background, the grid rings (arcs, unfilled), the series' line, and its
 * markers in a layer of their own.
 */
function renderRadar(id: string): { container: HTMLElement; markers: SVGElement[] } {
  const container = document.createElement('div');
  container.id = id;
  const svg = document.createElementNS(SVG_NS, 'svg');
  container.appendChild(svg);
  document.body.appendChild(container);

  const root = element('g', { id: 'ac_layer_1' }, svg);
  const chartGroup = element('g', { id: 'ac_chart_5' }, root);
  const background = element('g', { id: 'ac_layer_8' }, chartGroup);
  element('path', {
    id: 'ac_path_7',
    fill: '#ffffff',
    stroke: 'none',
    d: 'M 0 0 L 600 0 600 400 0 400 Z',
  }, background);
  for (const [i, r] of [53, 106, 159].entries()) {
    element('path', {
      id: `ac_path_ring_${i}`,
      fill: 'none',
      stroke: '#CECECE',
      d: `M ${295 + r} 198 A ${r} ${r} 0 0 1 ${295 - r} 198 A ${r} ${r} 0 0 1 ${295 + r} 198 Z`,
    }, chartGroup);
  }
  const lineLayer = element('g', { id: 'ac_layer_1a' }, chartGroup);
  element('path', {
    id: 'ac_path_19',
    fill: 'none',
    stroke: '#64b5f6',
    d: 'M 295.50014509160155 184.83333333413276 L 374 198 294.49946799746084 342.83333333235623 183.0833333363534 197.9991778142577 295.50014509160155 184.83333333413276',
  }, lineLayer);
  const markerLayer = element('g', { id: 'ac_layer_1f' }, chartGroup);
  const markers = MARKERS.map((d, i) => element('path', {
    id: `ac_path_m${i}`,
    fill: '#64b5f6',
    stroke: '#467fac',
    d,
  }, markerLayer));

  return { container, markers };
}

function series(seriesType: string): AnyChartSeries {
  return {
    id: () => 0,
    name: () => seriesType,
    seriesType: () => seriesType,
    getIterator: () => iterator(ROWS),
    getPoint: () => ({ get: () => undefined, getIndex: () => 0, exists: () => false }),
    getStat: () => undefined,
    markers: () => ({ enabled: () => true }),
  } as unknown as AnyChartSeries;
}

function radialChart(
  type: 'radar' | 'polar',
  seriesType: string,
  container: HTMLElement,
): AnyChartInstance {
  const all = [series(seriesType)];
  return {
    title: () => 'Wind',
    container: () => container,
    getType: () => type,
    xScale: () => ({ getType: () => 'ordinal' }),
    getSeriesCount: () => all.length,
    getSeriesAt: (i: number) => all[i] ?? null,
  } as unknown as AnyChartInstance;
}

function cleanUp(container: HTMLElement): void {
  (container.closest('[data-maidr-anychart-host]') ?? container).remove();
}

let warn: ReturnType<typeof jest.spyOn>;
beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('bindAnyChart (radar markers bound twice)', () => {
  it.each<['radar' | 'polar', string]>([
    ['radar', 'line'],
    ['polar', 'line'],
    ['polar', 'marker'],
  ])('stamps the same %s %s markers again, without a warning', (type, seriesType) => {
    const { container, markers } = renderRadar(`radar-twice-${type}-${seriesType}`);
    const chart = radialChart(type, seriesType, container);

    bindAnyChart(chart);
    bindAnyChart(chart);

    expect(markers.map(m => m.getAttribute(SPOKE_ATTR))).toEqual(['0-0', '0-1', '0-2', '0-3']);
    const selectors = anyChartToMaidr(chart)!.subplots[0][0].layers[0].selectors as string;
    expect(Array.from(container.querySelectorAll(selectors))).toEqual(markers);
    expect(warn).not.toHaveBeenCalled();
    cleanUp(container);
  });

  it('stamps no grid ring or line on either bind', () => {
    const { container } = renderRadar('radar-twice-grid');
    const chart = radialChart('radar', 'line', container);

    bindAnyChart(chart);
    bindAnyChart(chart);

    expect(container.querySelectorAll(`[${SPOKE_ATTR}]`)).toHaveLength(4);
    for (const id of ['ac_path_7', 'ac_path_ring_0', 'ac_path_ring_1', 'ac_path_ring_2', 'ac_path_19'])
      expect(container.querySelector(`#${id}`)?.hasAttribute(SPOKE_ATTR)).toBe(false);
    cleanUp(container);
  });
});
