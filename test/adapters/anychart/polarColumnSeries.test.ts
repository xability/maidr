/**
 * A polar chart with two or more column series carries the spoke attributes
 * each series' layer selects.
 *
 * The fixture is the SVG AnyChart 8.13.0 drew for
 * `anychart.polar().xScale('ordinal')` with `column([['a', 1], ['b', 2],
 * ['c', 3], ['d', 2.5]])` and `column([['a', 2], ['b', 1], ['c', 1.5],
 * ['d', 3]])` (8.0.0, 8.14.1 and 9.0.0 drew the same paths). Each series
 * draws its wedges into a layer of its own, and the layers are written in
 * z-index order: 30 for the first series and 30.00001 for the second. The
 * radar stamper stamped nothing on a chart with more than one series, so
 * neither layer's selector resolved an element.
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

/** The first series' wedges, in the order 8.13.0 drew them. */
const FIRST = [
  'M 296.1764558161236 183.04620610972893 C 303.3297005708877 183.45491810229223 309.5444633945647 189.66921848974394 309.9537064529718 196.82243330619883 L 295 198 C 295 198 295 198 295 198 Z',
  'M 384.722841120722 205.05774618597653 C 382.26767088790876 247.97982539324153 344.9907793439648 285.2660216914372 302.057416615531 287.7228670446661 L 295 198 C 295 198 295 198 295 198 Z',
  'M 282.0601944467342 362.4918278585403 C 203.3697336309773 357.99039243982156 135.01195604077182 289.6491756480006 130.50802955976755 210.93799291581553 L 295 198 C 295 198 295 198 295 198 Z',
  'M 167.89271520196345 188.00059245400905 C 171.36708047402885 127.19467442728289 224.19122980524182 74.37178068727701 284.9902162144953 70.89353191687118 L 295 198 C 295 198 295 198 295 198 Z',
];

/** The second series' wedges, in the order 8.13.0 drew them. */
const SECOND = [
  'M 302.0587348967416 108.27723665837348 C 344.97820342532555 110.72950861375314 382.2667803673882 148.01531093846367 384.72223871783075 190.934599837193 L 295 198 C 295 198 295 198 295 198 Z',
  'M 309.95380685345367 199.17629103099608 C 309.5446118146513 206.32997089887354 303.33179655732755 212.5443369485729 296.1762361025885 212.953811174111 L 295 198 C 295 198 295 198 295 198 Z',
  'M 290.8827891421427 250.338308864081 C 265.84491524622007 248.90603395812505 244.0947132857001 227.16110134254552 242.66164576901696 202.11663410957766 L 295 198 C 295 198 295 198 295 198 Z',
  'M 130.50821967312916 185.05959023459994 C 135.00445708403743 106.36957867060131 203.3651209244305 38.01053971294678 282.0461621599351 33.50927659830387 L 295 198 C 295 198 295 198 295 198 Z',
];

const FIRST_ROWS = [
  { x: 'a', value: 1 },
  { x: 'b', value: 2 },
  { x: 'c', value: 3 },
  { x: 'd', value: 2.5 },
];

const SECOND_ROWS = [
  { x: 'a', value: 2 },
  { x: 'b', value: 1 },
  { x: 'c', value: 1.5 },
  { x: 'd', value: 3 },
];

/** A marker 8.13.0 drew on a polar line series. */
const MARKER = 'M 309.6067380777041 187.3935346438608 A 4 4 0 0 1 301.6067380777041 187.3935346438608 A 4 4 0 0 1 309.6067380777041 187.3935346438608 Z';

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
 * A drawn polar chart as 8.13.0 laid it out: the root layer and chart group,
 * the background, the grid rings (arcs, unfilled), one label layer per spoke,
 * then one layer per entry of `layers`, in the order given, holding that
 * entry's wedges.
 *
 * @returns The container, and each layer's wedges in the order given
 */
function renderPolar(
  id: string,
  layers: Array<{ fill: string; wedges: string[] }>,
): { container: HTMLElement; drawn: SVGElement[][] } {
  const container = document.createElement('div');
  container.id = id;
  const svg = document.createElementNS(SVG_NS, 'svg');
  container.appendChild(svg);
  document.body.appendChild(container);

  const root = element('g', { id: 'ac_layer_1' }, svg);
  const chartGroup = element('g', { id: 'ac_chart_6' }, root);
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
  const labels = element('g', { id: 'ac_layer_13' }, chartGroup);
  for (let i = 0; i < 4; i++)
    element('g', { id: `ac_layer_label_${i}` }, labels);

  const drawn = layers.map(({ fill, wedges }, k) => {
    const layer = element('g', { id: `ac_layer_s${k}` }, chartGroup);
    return wedges.map((d, j) => element('path', {
      id: `ac_path_s${k}w${j}`,
      fill,
      stroke: fill,
      d,
    }, layer));
  });

  return { container, drawn };
}

function series(
  seriesType: string,
  rows: Array<Record<string, unknown>>,
  zIndex: number,
  enabled = true,
): AnyChartSeries {
  return {
    id: () => 0,
    name: () => seriesType,
    seriesType: () => seriesType,
    getIterator: () => iterator(rows),
    getPoint: () => ({ get: () => undefined, getIndex: () => 0, exists: () => false }),
    getStat: () => undefined,
    markers: () => ({ enabled: () => false }),
    zIndex: () => zIndex,
    enabled: () => enabled,
  } as unknown as AnyChartSeries;
}

function polarChart(
  all: AnyChartSeries[],
  container?: HTMLElement,
  xScaleType = 'ordinal',
): AnyChartInstance {
  return {
    title: () => 'Wind',
    container: () => container ?? '',
    getType: () => 'polar',
    xScale: () => ({ getType: () => xScaleType }),
    getSeriesCount: () => all.length,
    getSeriesAt: (i: number) => all[i] ?? null,
  } as unknown as AnyChartInstance;
}

function spokes(elements: SVGElement[]): Array<string | null> {
  return elements.map(el => el.getAttribute(SPOKE_ATTR));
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

describe('bindAnyChart (polar chart with several column series)', () => {
  it('stamps each series\' wedges with its own index, in data order', () => {
    const { container, drawn } = renderPolar('polar-columns', [
      { fill: '#64b5f6', wedges: FIRST },
      { fill: '#1976d2', wedges: SECOND },
    ]);
    const chart = polarChart([
      series('column', FIRST_ROWS, 30),
      series('column', SECOND_ROWS, 30.00001),
    ], container);

    bindAnyChart(chart);

    expect(spokes(drawn[0])).toEqual(['0-0', '0-1', '0-2', '0-3']);
    expect(spokes(drawn[1])).toEqual(['1-0', '1-1', '1-2', '1-3']);
    // Each layer's selector resolves to that series' four wedges.
    const layers = anyChartToMaidr(chart)!.subplots[0][0].layers;
    expect(Array.from(container.querySelectorAll(layers[0].selectors as string))).toEqual(drawn[0]);
    expect(Array.from(container.querySelectorAll(layers[1].selectors as string))).toEqual(drawn[1]);
    expect(warn).not.toHaveBeenCalled();
    cleanUp(container);
  });

  it('pairs the layers with the series in z-index order', () => {
    // 8.13.0 wrote the second series' layer first once the first series was
    // raised with `zIndex(40)`.
    const { container, drawn } = renderPolar('polar-columns-raised', [
      { fill: '#1976d2', wedges: SECOND },
      { fill: '#64b5f6', wedges: FIRST },
    ]);
    const chart = polarChart([
      series('column', FIRST_ROWS, 40),
      series('column', SECOND_ROWS, 30.00001),
    ], container);

    bindAnyChart(chart);

    expect(spokes(drawn[0])).toEqual(['1-0', '1-1', '1-2', '1-3']);
    expect(spokes(drawn[1])).toEqual(['0-0', '0-1', '0-2', '0-3']);
    cleanUp(container);
  });

  it('stamps the same wedges again, without a warning, when bound twice', () => {
    const { container, drawn } = renderPolar('polar-columns-twice', [
      { fill: '#64b5f6', wedges: FIRST },
      { fill: '#1976d2', wedges: SECOND },
    ]);
    const chart = polarChart([
      series('column', FIRST_ROWS, 30),
      series('column', SECOND_ROWS, 30.00001),
    ], container);

    bindAnyChart(chart);
    bindAnyChart(chart);

    expect(spokes(drawn[0])).toEqual(['0-0', '0-1', '0-2', '0-3']);
    expect(spokes(drawn[1])).toEqual(['1-0', '1-1', '1-2', '1-3']);
    expect(warn).not.toHaveBeenCalled();
    cleanUp(container);
  });

  it('leaves a hidden series out of the pairing', () => {
    // A series hidden with `enabled(false)` draws no layer.
    const { container, drawn } = renderPolar('polar-columns-hidden', [
      { fill: '#64b5f6', wedges: FIRST },
      { fill: '#ef6c00', wedges: SECOND },
    ]);
    const chart = polarChart([
      series('column', FIRST_ROWS, 30),
      series('column', FIRST_ROWS, 30.00001, false),
      series('column', SECOND_ROWS, 30.00002),
    ], container);

    bindAnyChart(chart);

    expect(spokes(drawn[0])).toEqual(['0-0', '0-1', '0-2', '0-3']);
    expect(spokes(drawn[1])).toEqual(['2-0', '2-1', '2-2', '2-3']);
    expect(warn).not.toHaveBeenCalled();
    cleanUp(container);
  });

  it('pairs the wedges of a series with a gap with its rows that draw one', () => {
    // 8.13.0 drew three wedges for the first series when its row b was null,
    // still in a layer of its own before the second series'. They were left
    // unstamped; the layer now says its gap draws no wedge, and `RadarTrace`
    // pairs the three with a, c and d (#1916).
    const { container, drawn } = renderPolar('polar-columns-null', [
      { fill: '#64b5f6', wedges: [FIRST[0], FIRST[2], FIRST[3]] },
      { fill: '#1976d2', wedges: SECOND },
    ]);
    const chart = polarChart([
      series('column', [FIRST_ROWS[0], { x: 'b', value: null }, ...FIRST_ROWS.slice(2)], 30),
      series('column', SECOND_ROWS, 30.00001),
    ], container);

    bindAnyChart(chart);

    expect(spokes(drawn[0])).toEqual(['0-0', '0-2', '0-3']);
    expect(spokes(drawn[1])).toEqual(['1-0', '1-1', '1-2', '1-3']);
    expect(warn).not.toHaveBeenCalled();
    const [gapped, whole] = anyChartToMaidr(chart)!.subplots[0][0].layers;
    expect(gapped.domMapping).toEqual({ emptyPoints: 'omitted' });
    expect(whole.domMapping).toBeUndefined();
    cleanUp(container);
  });

  it('leaves out a series with no value to draw', () => {
    // 8.13.0 drew no wedge layer at all for a series whose every row was null.
    const { container, drawn } = renderPolar('polar-columns-empty', [
      { fill: '#1976d2', wedges: SECOND },
    ]);
    const chart = polarChart([
      series('column', FIRST_ROWS.map(({ x }) => ({ x, value: null })), 30),
      series('column', SECOND_ROWS, 30.00001),
    ], container);

    bindAnyChart(chart);

    expect(spokes(drawn[0])).toEqual(['1-0', '1-1', '1-2', '1-3']);
    expect(warn).not.toHaveBeenCalled();
    cleanUp(container);
  });

  it('stamps nothing and says why when the layers and series do not pair up', () => {
    const { container, drawn } = renderPolar('polar-columns-missing', [
      { fill: '#1976d2', wedges: SECOND },
    ]);
    const chart = polarChart([
      series('column', FIRST_ROWS, 30),
      series('column', SECOND_ROWS, 30.00001),
    ], container);

    bindAnyChart(chart);

    expect(spokes(drawn[0])).toEqual([null, null, null, null]);
    expect(warn.mock.calls.flat().join(' '))
      .toContain('Expected 2 layers of polar column wedges but found 1');
    cleanUp(container);
  });

  it('leaves out a series its linear x scale draws nothing for', () => {
    // On a linear x scale, AnyChart 8.13.0 drew nothing for a line series 0
    // whose x values were strings, and drew the two column series after it.
    const { container, drawn } = renderPolar('polar-columns-linear', [
      { fill: '#1976d2', wedges: FIRST },
      { fill: '#ef6c00', wedges: SECOND },
    ]);
    const numeric = (rows: typeof FIRST_ROWS): Array<Record<string, unknown>> =>
      rows.map(({ value }, i) => ({ x: i * 90, value }));
    const chart = polarChart([
      series('line', FIRST_ROWS, 31),
      series('column', numeric(FIRST_ROWS), 30.00001),
      series('column', numeric(SECOND_ROWS), 30.00002),
    ], container, 'linear');

    bindAnyChart(chart);

    expect(spokes(drawn[0])).toEqual(['1-0', '1-1', '1-2', '1-3']);
    expect(spokes(drawn[1])).toEqual(['2-0', '2-1', '2-2', '2-3']);
    expect(warn.mock.calls.flat().join(' ')).not.toContain('Highlighting is disabled');
    cleanUp(container);
  });

  it('keeps a chart mixing columns with another series unstamped', () => {
    const { container, drawn } = renderPolar('polar-columns-line', [
      { fill: '#64b5f6', wedges: FIRST },
    ]);
    const markerLayer = element('g', { id: 'ac_layer_m' }, container.querySelector('#ac_chart_6')!);
    const marker = element('path', { id: 'ac_path_m0', fill: '#1976d2', d: MARKER }, markerLayer);
    const chart = polarChart([
      series('column', FIRST_ROWS, 30),
      series('line', SECOND_ROWS, 31.00001),
    ], container);

    bindAnyChart(chart);

    expect(spokes(drawn[0])).toEqual([null, null, null, null]);
    expect(marker.hasAttribute(SPOKE_ATTR)).toBe(false);
    expect(warn.mock.calls.flat().join(' '))
      .toContain('Highlighting is disabled for this radar / polar chart: it draws 2 series');
    cleanUp(container);
  });
});
