/**
 * A polar `polygon` or `polyline` series without markers carries the spoke
 * attribute on its stroke.
 *
 * The fixture is the SVG AnyChart 8.13.0 drew for
 * `anychart.polar().xScale('ordinal').polygon([['a', 1], ['b', 2], ['c', 3],
 * ['d', 2.5]])` (8.0.0 and 9.0.0 drew the same paths, and `polyline` the same
 * stroke without the fill). Nothing is drawn per point: the series is one
 * filled path and one stroke, `M v0 L v1 v2 v3 v0`, so the radar stamper,
 * which looks for filled arc-drawn markers, stamped nothing and the layer's
 * selector resolved no element.
 */

import type { AnyChartInstance, AnyChartIterator, AnyChartSeries } from '@adapters/anychart/types';
import { anyChartToMaidr, bindAnyChart, bindAnyCharts } from '@adapters/anychart/converters';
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

/** The polygon's fill, from the centre round the four vertices and back. */
const FILL = 'M 295.5 199 L 305.6067380777041 187.3935346438608 358.63949342601126 261.6397271873526 178.32673826230194 314.67197605032067 204.84471330726717 107.84305749776591 305.6067380777041 187.3935346438608 295.5 199 Z';

/** The stroke: a vertex per row in data order, closed back to the first. */
const STROKE = 'M 305.6067380777041 187.3935346438608 L 358.63949342601126 261.6397271873526 178.32673826230194 314.67197605032067 204.84471330726717 107.84305749776591 305.6067380777041 187.3935346438608';

/**
 * The stroke 8.13.0 drew for rows `[1, null, 3, 2.5]`: three vertices,
 * starting after the gap, at c.
 */
const STROKE_WITH_GAP = 'M 294.4994477948328 348.3333333323191 L 194.3972134187278 139.9158044169721 306.83577255150834 191.1668260751874';

/** The stroke 8.13.0 drew for one row, `[['a', 2]]`. */
const STROKE_ONE_ROW = 'M 294.4996987971815 279.9999999994468 L 294.4996987971815 279.9999999994468';

/** The markers 8.13.0 drew when the polygon had `markers(true)`. */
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

interface Drawn {
  container: HTMLElement;
  stroke: SVGElement;
  fill: SVGElement | null;
  markers: SVGElement[];
  grid: SVGElement[];
}

/**
 * A drawn polar chart as 8.13.0 laid it out: the root layer and chart group,
 * the background, the unfilled sector and ring paths, the grid spokes and the
 * y axis line drawn straight into the chart group, one label layer per spoke,
 * the series layer (the polygon's fill, then its stroke), and with `markers`
 * the marker layer after it.
 */
function renderPolar(
  id: string,
  options: { polygon?: boolean; stroke?: string; markers?: boolean } = {},
): Drawn {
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
  element('path', {
    id: 'ac_path_9',
    fill: 'none',
    stroke: 'none',
    d: 'M 475 198 A 180 180 0 0 0 295 18 L 295 198 Z',
  }, chartGroup);
  const grid = [
    element('path', {
      id: 'ac_path_g',
      fill: 'none',
      stroke: '#CECECE',
      d: 'M 295.5 18 L 295.5 198 M 475 197.5 L 295 197.5 M 294.5 378 L 294.5 198 M 115 198.5 L 295 198.5',
    }, chartGroup),
    element('path', {
      id: 'ac_path_n',
      fill: 'none',
      stroke: '#CECECE',
      d: 'M 355 198 A 60 60 0 0 1 235 198 A 60 60 0 0 1 355 197.99999999999997',
    }, chartGroup),
  ];
  const labels = element('g', { id: 'ac_layer_13' }, chartGroup);
  for (let i = 0; i < 4; i++)
    element('g', { id: `ac_layer_label_${i}` }, labels);

  const seriesLayer = element('g', { id: 'ac_layer_1j' }, chartGroup);
  const fill = options.polygon === false
    ? null
    : element('path', { id: 'ac_path_1i', fill: '#64b5f6', stroke: 'none', d: FILL }, seriesLayer);
  const stroke = element('path', {
    id: 'ac_path_1h',
    fill: 'none',
    stroke: '#64b5f6',
    d: options.stroke ?? STROKE,
  }, seriesLayer);

  const markers: SVGElement[] = [];
  const markerLayer = element('g', { id: 'ac_layer_1p' }, chartGroup);
  if (options.markers) {
    for (const [i, d] of MARKERS.entries()) {
      markers.push(element('path', {
        id: `ac_path_m${i}`,
        fill: '#64b5f6',
        stroke: '#467fac',
        d,
      }, markerLayer));
    }
  }

  // The y axis line, a straight run of two vertices that do not meet.
  grid.push(element('path', {
    id: 'ac_path_15',
    fill: 'none',
    stroke: '#CECECE',
    d: 'M 295.5 198 L 295.5 18',
  }, chartGroup));

  return { container, stroke, fill, markers, grid };
}

function series(seriesType: string, rows: Array<Record<string, unknown>>): AnyChartSeries {
  return {
    id: () => 0,
    name: () => seriesType,
    seriesType: () => seriesType,
    getIterator: () => iterator(rows),
    getPoint: () => ({ get: () => undefined, getIndex: () => 0, exists: () => false }),
    getStat: () => undefined,
    markers: () => ({ enabled: () => false }),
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

function stamped(container: HTMLElement): Array<string | null> {
  return Array.from(container.querySelectorAll(`[${SPOKE_ATTR}]`))
    .map(el => `${el.id}=${el.getAttribute(SPOKE_ATTR)}`);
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

describe('bindAnyChart (polar polygon and polyline)', () => {
  it.each([
    ['polygon', true],
    ['polyline', false],
  ])('stamps the stroke of a polar %s, and nothing else', (seriesType, polygon) => {
    const { container, stroke } = renderPolar(`polar-${seriesType}`, { polygon });
    const chart = polarChart([series(seriesType, ROWS)], container);

    bindAnyChart(chart);

    expect(stamped(container)).toEqual(['ac_path_1h=0-outline']);
    expect(stroke.getAttribute(SPOKE_ATTR)).toBe('0-outline');
    // The layer's selector resolves to the stroke alone, whose vertices
    // MAIDR marks one per point.
    const selectors = anyChartToMaidr(chart)!.subplots[0][0].layers[0].selectors as string;
    expect(Array.from(container.querySelectorAll(selectors))).toEqual([stroke]);
    expect(warn).not.toHaveBeenCalled();
    cleanUp(container);
  });

  it('stamps the same stroke again, without a warning, when bound twice', () => {
    const { container } = renderPolar('polar-polygon-twice');
    const chart = polarChart([series('polygon', ROWS)], container);

    bindAnyChart(chart);
    bindAnyChart(chart);

    expect(stamped(container)).toEqual(['ac_path_1h=0-outline']);
    expect(warn).not.toHaveBeenCalled();
    cleanUp(container);
  });

  it('stamps nothing and names the gap when a row with no value breaks the stroke', () => {
    const { container } = renderPolar('polar-polygon-gap', { stroke: STROKE_WITH_GAP });
    const rows = [ROWS[0], { x: 'b', value: null }, ROWS[2], ROWS[3]];
    const chart = polarChart([series('polygon', rows)], container);

    bindAnyChart(chart);

    expect(stamped(container)).toEqual([]);
    expect(warn.mock.calls.flat().join(' ')).toContain(
      'Expected one closed polar outline through 4 points but found none: a row '
      + 'with no value breaks the outline there.',
    );
    cleanUp(container);
  });

  it('stamps nothing, and blames no row, when no stroke fits rows that all have values', () => {
    const { container } = renderPolar('polar-polygon-none', { stroke: STROKE_WITH_GAP });
    const chart = polarChart([series('polygon', ROWS)], container);

    bindAnyChart(chart);

    expect(stamped(container)).toEqual([]);
    const warned = warn.mock.calls.flat().join(' ');
    expect(warned).toContain('Expected one closed polar outline through 4 points but found none.');
    expect(warned).not.toContain('no value');
    cleanUp(container);
  });

  it('stamps nothing, and says so, when two strokes fit', () => {
    const { container } = renderPolar('polar-polygon-two');
    const twin = element('g', { id: 'ac_layer_twin' }, container.querySelector('#ac_chart_6') as Element);
    element('path', { id: 'ac_path_twin', fill: 'none', stroke: '#1976d2', d: STROKE }, twin);
    const chart = polarChart([series('polygon', ROWS)], container);

    bindAnyChart(chart);

    expect(stamped(container)).toEqual([]);
    const warned = warn.mock.calls.flat().join(' ');
    expect(warned).toContain('found 2, and cannot tell which is this series\'');
    expect(warned).not.toContain('no value');
    cleanUp(container);
  });

  it('stamps the stroke of the one drawn series with its own index', () => {
    // On a linear x scale, AnyChart 8.13.0 drew nothing for a series 0 whose x
    // values were strings, and drew series 1's polygon as on its own.
    const { container } = renderPolar('polar-polygon-second');
    const chart = polarChart([
      series('column', ROWS),
      series('polygon', ROWS.map(({ value }, i) => ({ x: i * 90, value }))),
    ], container, 'linear');

    bindAnyChart(chart);

    expect(stamped(container)).toEqual(['ac_path_1h=1-outline']);
    const layers = anyChartToMaidr(chart)!.subplots[0][0].layers;
    expect(layers).toHaveLength(1);
    expect(container.querySelectorAll(layers[0].selectors as string)).toHaveLength(1);
    cleanUp(container);
  });

  it('prefixes the stamp with the panel token when bound as one of several panels', () => {
    const left = renderPolar('polar-panel-left');
    const right = renderPolar('polar-panel-right', { polygon: false });
    const leftChart = polarChart([series('polygon', ROWS)], left.container);
    const rightChart = polarChart([series('polyline', ROWS)], right.container);

    const maidr = bindAnyCharts([[leftChart, rightChart]], { id: 'fig' });

    expect(left.stroke.getAttribute(SPOKE_ATTR)).toBe('fig-0-0:0-outline');
    expect(right.stroke.getAttribute(SPOKE_ATTR)).toBe('fig-0-1:0-outline');
    // Each panel's selector resolves to its own stroke alone.
    const [leftLayer, rightLayer] = maidr!.subplots[0].map(subplot => subplot.layers[0]);
    expect(Array.from(document.querySelectorAll(leftLayer.selectors as string))).toEqual([left.stroke]);
    expect(Array.from(document.querySelectorAll(rightLayer.selectors as string))).toEqual([right.stroke]);
    cleanUp(left.container);
    cleanUp(right.container);
  });

  it('stamps the stroke of one row, not the axis line beside it', () => {
    const { container } = renderPolar('polar-polyline-one', {
      polygon: false,
      stroke: STROKE_ONE_ROW,
    });
    const chart = polarChart([series('polyline', [{ x: 'a', value: 2 }])], container);

    bindAnyChart(chart);

    expect(stamped(container)).toEqual(['ac_path_1h=0-outline']);
    expect(warn).not.toHaveBeenCalled();
    cleanUp(container);
  });

  it('keeps stamping the markers when the polygon has them', () => {
    const { container, stroke, markers } = renderPolar('polar-polygon-markers', { markers: true });
    const chart = polarChart([series('polygon', ROWS)], container);

    bindAnyChart(chart);

    expect(markers.map(m => m.getAttribute(SPOKE_ATTR))).toEqual(['0-0', '0-1', '0-2', '0-3']);
    expect(stroke.hasAttribute(SPOKE_ATTR)).toBe(false);
    expect(warn).not.toHaveBeenCalled();
    cleanUp(container);
  });

  it('leaves the payload as it was', () => {
    const chart = polarChart([series('polygon', ROWS)]);

    const layer = anyChartToMaidr(chart)!.subplots[0][0].layers[0];

    expect(layer.type).toBe(TraceType.POLAR_AREA);
    expect(layer.selectors).toBe(`[${SPOKE_ATTR}^="0-"]`);
  });
});
