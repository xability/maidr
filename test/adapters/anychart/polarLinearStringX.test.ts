/**
 * A radial series whose x values are strings on a measured x scale.
 *
 * `anychart.polar()` gives a chart a linear x scale. Measured on AnyChart
 * 8.13.0 in Chromium: with string x values (`'a'`, `'b'`, ...) it draws no
 * wedge, marker or line for a `column`, `line`, `area` or `marker` series;
 * numeric strings (`'90'`) are drawn; on a date-time scale an x that is not a
 * date is not drawn; and with one string among numbers it draws the other
 * rows, three wedges for four rows. The adapter read every row anyway, so a
 * chart that shows no data was announced point by point (#1904).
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

/**
 * The three wedges AnyChart 8.13.0 drew for
 * `anychart.polar().column([[0, 1], ['b', 2], [180, 3], [270, 2.5]])`, in
 * DOM order: the rows at 0, 180 and 270.
 */
const MIXED_WEDGES = [
  'M 285.2242985497627 203.89770410371614 C 285.6 200 288 197 292 196.6 L 295 198 C 295 198 295 198 295 198 Z',
  'M 336.07819379034504 337.4097396131284 C 300 345 260 340 230 320 L 295 198 C 295 198 295 198 295 198 Z',
  'M 192.29166666943826 210.99924045698245 C 190 180 200 150 220 130 L 295 198 C 295 198 295 198 295 198 Z',
];

const STRING_ROWS = [
  { x: 'a', value: 1 },
  { x: 'b', value: 2 },
  { x: 'c', value: 3 },
  { x: 'd', value: 2.5 },
];

const NUMBER_ROWS = [
  { x: 0, value: 1 },
  { x: 90, value: 2 },
  { x: 180, value: 3 },
  { x: 270, value: 2.5 },
];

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

function scale(type: string): () => { getType: () => string } {
  return () => ({ getType: () => type });
}

function series(
  seriesType: string,
  rows: Array<Record<string, unknown>>,
  scaleType = 'linear',
): AnyChartSeries {
  return {
    id: () => 0,
    name: () => seriesType,
    seriesType: () => seriesType,
    xScale: scale(scaleType),
    getIterator: () => iterator(rows),
    getPoint: () => ({ get: () => undefined, getIndex: () => 0, exists: () => false }),
    getStat: () => undefined,
    markers: () => ({ enabled: () => true }),
  } as unknown as AnyChartSeries;
}

function polarChart(
  all: AnyChartSeries[],
  scaleType = 'linear',
  container?: HTMLElement,
): AnyChartInstance {
  return {
    title: () => 'Wind',
    container: () => container ?? '',
    getType: () => 'polar',
    xScale: scale(scaleType),
    getSeriesCount: () => all.length,
    getSeriesAt: (i: number) => all[i] ?? null,
  } as unknown as AnyChartInstance;
}

function element(tag: string, attributes: Record<string, string>, parent: Element): SVGElement {
  const el = document.createElementNS(SVG_NS, tag) as unknown as SVGElement;
  for (const [name, value] of Object.entries(attributes))
    el.setAttribute(name, value);
  parent.appendChild(el);
  return el;
}

/** A drawn polar chart holding the given wedges, laid out as 8.13.0 does. */
function renderPolar(id: string, wedgePaths: string[]): { container: HTMLElement; wedges: SVGElement[] } {
  const container = document.createElement('div');
  container.id = id;
  const svg = document.createElementNS(SVG_NS, 'svg');
  container.appendChild(svg);
  document.body.appendChild(container);
  const root = element('g', { id: 'ac_layer_1' }, svg);
  const chartGroup = element('g', { id: 'ac_chart_5' }, root);
  element('path', { id: 'ac_path_7', fill: '#ffffff', stroke: 'none', d: 'M 0 0 L 600 0 600 400 0 400 Z' }, chartGroup);
  const wedgeLayer = element('g', { id: 'ac_layer_1l' }, chartGroup);
  const wedges = wedgePaths.map((d, i) => element('path', {
    id: `ac_path_w${i}`,
    fill: '#64b5f6',
    stroke: '#64b5f6',
    d,
  }, wedgeLayer));
  return { container, wedges };
}

let warn: ReturnType<typeof jest.spyOn>;
beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

function warnings(): string {
  return warn.mock.calls.flat().join('\n');
}

describe('anyChartToMaidr (radial x values a measured scale cannot place)', () => {
  it.each(['column', 'line', 'area', 'marker'])(
    'reads no layer for a %s series of strings on a linear x scale, and says why',
    (seriesType) => {
      const chart = polarChart([series(seriesType, STRING_ROWS)]);

      expect(anyChartToMaidr(chart)).toBeNull();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warnings()).toContain('Series 0 of this polar chart has x values that are not numbers');
      expect(warnings()).toContain('such as "a"');
      expect(warnings()).toContain('on a linear x scale');
      expect(warnings()).toContain('chart.xScale(\'ordinal\')');
    },
  );

  it('reads no layer for strings that are not dates on a date-time x scale', () => {
    const chart = polarChart([series('column', STRING_ROWS, 'date-time')], 'date-time');

    expect(anyChartToMaidr(chart)).toBeNull();
    expect(warnings()).toContain('on a date-time x scale');
  });

  it('keeps the other series of the chart', () => {
    const chart = polarChart([series('column', STRING_ROWS), series('line', NUMBER_ROWS)]);

    const layers = anyChartToMaidr(chart)!.subplots[0][0].layers;

    expect(layers.map(layer => [layer.id, layer.type])).toEqual([['1', TraceType.RADAR]]);
    expect(layers[0].data as LinePoint[][]).toEqual([[
      { x: 0, y: 1 },
      { x: 90, y: 2 },
      { x: 180, y: 3 },
      { x: 270, y: 2.5 },
    ]]);
    expect(warnings()).toContain('Series 0 of this polar chart');
  });

  it('reads only the rows AnyChart draws when one x is a string', () => {
    const rows = [{ x: 0, value: 1 }, { x: 'b', value: 2 }, { x: 180, value: 3 }, { x: 270, value: 2.5 }];
    const chart = polarChart([series('column', rows)]);

    const layer = anyChartToMaidr(chart)!.subplots[0][0].layers[0];

    expect(layer.data as LinePoint[][]).toEqual([[
      { x: 0, y: 1 },
      { x: 180, y: 3 },
      { x: 270, y: 2.5 },
    ]]);
    expect(warnings()).toContain('AnyChart draws nothing for 1 of its 4 points');
  });

  it('reads a row whose x is null, a boolean or blank, which AnyChart draws', () => {
    // Measured on 8.13.0: each of these drew its wedge on a linear scale. A
    // null x is dropped by the row reader and placed by its index.
    const rows = [
      { x: null, value: 1 },
      { x: true, value: 2 },
      { x: false, value: 3 },
      { x: '', value: 4 },
      { x: ' ', value: 5 },
    ];

    const data = anyChartToMaidr(polarChart([series('column', rows)]))!
      .subplots[0][0]
      .layers[0]
      .data as LinePoint[][];

    expect(data[0].map(point => point.y)).toEqual([1, 2, 3, 4, 5]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('says so once, however often the chart is read again', () => {
    const chart = polarChart([series('column', STRING_ROWS), series('line', NUMBER_ROWS)]);

    anyChartToMaidr(chart);
    anyChartToMaidr(chart);

    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('keeps reading numeric strings, rows with no x, and every ordinal row', () => {
    const numericStrings = [{ x: '0', value: 1 }, { x: '90', value: 2 }];
    const noX = [{ value: 1 }, { value: 2 }];

    for (const chart of [
      polarChart([series('column', numericStrings)]),
      polarChart([series('column', noX)]),
      polarChart([series('column', STRING_ROWS, 'ordinal')], 'ordinal'),
    ]) {
      const data = anyChartToMaidr(chart)!.subplots[0][0].layers[0].data as LinePoint[][];
      expect(data[0].length).toBeGreaterThan(0);
    }
    expect(anyChartToMaidr(polarChart([series('column', STRING_ROWS, 'ordinal')], 'ordinal'))!
      .subplots[0][0].layers[0].data).toEqual([[
      { x: 'a', y: 1 },
      { x: 'b', y: 2 },
      { x: 'c', y: 3 },
      { x: 'd', y: 2.5 },
    ]]);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('bindAnyChart (radial x values a measured scale cannot place)', () => {
  it('binds nothing and gives no highlight warning for a series AnyChart drew nothing for', () => {
    const { container } = renderPolar('polar-linear-strings', []);
    const chart = polarChart([series('column', STRING_ROWS)], 'linear', container);

    expect(bindAnyChart(chart)).toBeNull();
    expect(warnings()).toContain('chart.xScale(\'ordinal\')');
    expect(warnings()).not.toContain('polar column wedges');
    container.remove();
  });

  it('stamps the wedges of the one series drawn when series 0 draws none', () => {
    const { container, wedges } = renderPolar('polar-linear-second', [...MIXED_WEDGES, MIXED_WEDGES[0]]);
    const chart = polarChart([series('column', STRING_ROWS), series('column', NUMBER_ROWS)], 'linear', container);

    bindAnyChart(chart);

    expect(wedges.map(wedge => wedge.getAttribute(SPOKE_ATTR))).toEqual(['1-0', '1-1', '1-2', '1-3']);
    const selectors = anyChartToMaidr(chart)!.subplots[0][0].layers[0].selectors as string;
    expect(container.querySelectorAll(selectors)).toHaveLength(4);
    expect(warnings()).not.toContain('Highlighting is disabled');
    (container.closest('[data-maidr-anychart-host]') ?? container).remove();
  });

  it('says why a later series drawn alone is not outlined', () => {
    // Measured on 8.13.0: series 1 of a polar chart draws diamond markers
    // even when series 0 drew nothing, and the radar lookup finds circles.
    const { container } = renderPolar('polar-linear-second-line', []);
    const chart = polarChart([series('column', STRING_ROWS), series('line', NUMBER_ROWS)], 'linear', container);

    bindAnyChart(chart);

    expect(warnings()).toContain('the one series it draws is series 1');
    (container.closest('[data-maidr-anychart-host]') ?? container).remove();
  });

  it('stamps the drawn wedges with the spokes of the rows it reads', () => {
    const rows = [{ x: 0, value: 1 }, { x: 'b', value: 2 }, { x: 180, value: 3 }, { x: 270, value: 2.5 }];
    const { container, wedges } = renderPolar('polar-linear-mixed', MIXED_WEDGES);
    const chart = polarChart([series('column', rows)], 'linear', container);

    bindAnyChart(chart);

    expect(wedges.map(wedge => wedge.getAttribute(SPOKE_ATTR))).toEqual(['0-0', '0-1', '0-2']);
    expect(warnings()).not.toContain('polar column wedges');
    (container.closest('[data-maidr-anychart-host]') ?? container).remove();
  });
});
