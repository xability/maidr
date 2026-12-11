/**
 * A polar column chart's wedges carry the spoke attributes its layer selects.
 *
 * The fixture is the SVG AnyChart 8.13.0 drew for
 * `anychart.polar().xScale('ordinal').column([['a', 1], ['b', 2], ['c', 3],
 * ['d', 2.5]])` (8.0.0 and 9.0.0 drew the same paths): each wedge is one filled
 * path in a layer of its own, its outer edge a cubic curve, not an arc. The
 * radar stamper looked for arc-drawn paths only, so it stamped nothing on any
 * of the three versions, and the layer's selector resolved no element.
 */

import type { AnyChartInstance, AnyChartIterator, AnyChartSeries } from '@adapters/anychart/types';
import type { LinePoint } from '@type/grammar';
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
const SPOKE_ATTR = 'data-maidr-anychart-spoke';

/** The four wedges' `d`, in the order AnyChart 8.13.0 drew them. */
const WEDGES = [
  'M 296.1764558161236 183.04620610972893 C 303.3297005708877 183.45491810229223 309.5444633945647 189.66921848974394 309.9537064529718 196.82243330619883 L 295 198 C 295 198 295 198 295 198 Z',
  'M 384.722841120722 205.05774618597653 C 382.26767088790876 247.97982539324153 344.9907793439648 285.2660216914372 302.057416615531 287.7228670446661 L 295 198 C 295 198 295 198 295 198 Z',
  'M 282.0601944467342 362.4918278585403 C 203.3697336309773 357.99039243982156 135.01195604077182 289.6491756480006 130.50802955976755 210.93799291581553 L 295 198 C 295 198 295 198 295 198 Z',
  'M 167.89271520196345 188.00059245400905 C 171.36708047402885 127.19467442728289 224.19122980524182 74.37178068727701 284.9902162144953 70.89353191687118 L 295 198 C 295 198 295 198 295 198 Z',
];

/** The markers 8.13.0 drew when the column series had `markers(true)`. */
const MARKERS = [
  'M 309.6067380777041 187.3935346438608 A 4 4 0 0 1 301.6067380777041 187.3935346438608 A 4 4 0 0 1 309.6067380777041 187.3935346438608 Z',
  'M 362.63949342601126 261.6397271873526 A 4 4 0 0 1 354.63949342601126 261.6397271873526 A 4 4 0 0 1 362.63949342601126 261.6397271873526 Z',
  'M 182.32673826230194 314.67197605032067 A 4 4 0 0 1 174.32673826230194 314.67197605032067 A 4 4 0 0 1 182.32673826230194 314.67197605032067 Z',
  'M 208.84471330726717 107.84305749776591 A 4 4 0 0 1 200.84471330726717 107.84305749776591 A 4 4 0 0 1 208.84471330726717 107.84305749776591 Z',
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
 * A drawn polar chart as 8.13.0 laid it out: the root layer and chart group,
 * the background, the grid rings (arcs, unfilled) drawn straight into the
 * chart group, one label layer per spoke, and the wedge layer. With `markers`
 * the marker layer follows it.
 */
function renderPolar(
  id: string,
  options: { wedges?: string[]; markers?: boolean } = {},
): { container: HTMLElement; wedges: SVGElement[]; markers: SVGElement[] } {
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
  const labels = element('g', { id: 'ac_layer_13' }, chartGroup);
  for (let i = 0; i < 4; i++)
    element('g', { id: `ac_layer_label_${i}` }, labels);

  const wedgeLayer = element('g', { id: 'ac_layer_1l' }, chartGroup);
  const wedges = (options.wedges ?? WEDGES).map((d, i) => element('path', {
    'id': `ac_path_w${i}`,
    'fill': '#64b5f6',
    'fill-opacity': '0.85',
    'stroke': '#64b5f6',
    'stroke-width': '1.5',
    d,
  }, wedgeLayer));

  const markers: SVGElement[] = [];
  if (options.markers) {
    const markerLayer = element('g', { id: 'ac_layer_1r' }, chartGroup);
    for (const [i, d] of MARKERS.entries())
      markers.push(element('path', { id: `ac_path_m${i}`, fill: '#64b5f6', d }, markerLayer));
  }

  return { container, wedges, markers };
}

function series(seriesType: string, rows: Array<Record<string, unknown>>): AnyChartSeries {
  return {
    id: () => 0,
    name: () => seriesType,
    seriesType: () => seriesType,
    getIterator: () => iterator(rows),
    getPoint: () => ({ get: () => undefined, getIndex: () => 0, exists: () => false }),
    getStat: () => undefined,
    markers: () => ({ enabled: () => true }),
  } as unknown as AnyChartSeries;
}

function radialChart(
  type: 'polar' | 'radar',
  all: AnyChartSeries[],
  container?: HTMLElement,
): AnyChartInstance {
  return {
    title: () => 'Wind',
    container: () => container ?? '',
    getType: () => type,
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

describe('bindAnyChart (polar column wedges)', () => {
  it('stamps each wedge with its spoke, in data order', () => {
    const { container, wedges } = renderPolar('polar-column');
    const chart = radialChart('polar', [series('column', ROWS)], container);

    bindAnyChart(chart);

    expect(spokes(wedges)).toEqual(['0-0', '0-1', '0-2', '0-3']);
    // The layer's selector now resolves one element per point.
    const selectors = anyChartToMaidr(chart)!.subplots[0][0].layers[0].selectors as string;
    expect(container.querySelectorAll(selectors)).toHaveLength(4);
    expect(warn).not.toHaveBeenCalled();
    cleanUp(container);
  });

  it('stamps the same wedges again, without a warning, when bound twice', () => {
    const { container, wedges } = renderPolar('polar-column-twice');
    const chart = radialChart('polar', [series('column', ROWS)], container);

    bindAnyChart(chart);
    bindAnyChart(chart);

    expect(spokes(wedges)).toEqual(['0-0', '0-1', '0-2', '0-3']);
    expect(warn).not.toHaveBeenCalled();
    cleanUp(container);
  });

  it('does not stamp the grid rings or the background', () => {
    const { container } = renderPolar('polar-column-grid');
    const chart = radialChart('polar', [series('column', ROWS)], container);

    bindAnyChart(chart);

    for (const id of ['ac_path_7', 'ac_path_ring_0', 'ac_path_ring_1', 'ac_path_ring_2'])
      expect(container.querySelector(`#${id}`)?.hasAttribute(SPOKE_ATTR)).toBe(false);
    cleanUp(container);
  });

  it('outlines the wedge, not the marker, when the column series has markers', () => {
    const { container, wedges, markers } = renderPolar('polar-column-markers', { markers: true });
    const chart = radialChart('polar', [series('column', ROWS)], container);

    bindAnyChart(chart);

    expect(spokes(wedges)).toEqual(['0-0', '0-1', '0-2', '0-3']);
    expect(spokes(markers)).toEqual([null, null, null, null]);
    cleanUp(container);
  });

  it('stamps nothing and says why when a row draws no wedge', () => {
    // 8.13.0 drew three wedges for four rows when one value was null. Paired
    // by position, spokes c and d would outline their neighbours' wedges.
    const { container, wedges } = renderPolar('polar-column-null', { wedges: WEDGES.slice(0, 3) });
    const chart = radialChart('polar', [series('column', ROWS)], container);

    bindAnyChart(chart);

    expect(spokes(wedges)).toEqual([null, null, null]);
    expect(warn.mock.calls.flat().join(' '))
      .toContain('Expected 4 polar column wedges but found 3');
    cleanUp(container);
  });

  it('keeps stamping the markers of a polar line series', () => {
    const { container, wedges, markers } = renderPolar('polar-line', { wedges: [], markers: true });
    const chart = radialChart('polar', [series('line', ROWS)], container);

    bindAnyChart(chart);

    expect(wedges).toHaveLength(0);
    expect(spokes(markers)).toEqual(['0-0', '0-1', '0-2', '0-3']);
    expect(warn).not.toHaveBeenCalled();
    cleanUp(container);
  });

  it('leaves the payload as it was apart from the stamped marks', () => {
    const chart = radialChart('polar', [series('column', ROWS)]);

    const layer = anyChartToMaidr(chart)!.subplots[0][0].layers[0];

    expect(layer.type).toBe(TraceType.POLAR_AREA);
    expect(layer.selectors).toBe(`[${SPOKE_ATTR}^="0-"]`);
    expect(layer.data as LinePoint[][]).toEqual([[
      { x: 'a', y: 1 },
      { x: 'b', y: 2 },
      { x: 'c', y: 3 },
      { x: 'd', y: 2.5 },
    ]]);
  });
});
