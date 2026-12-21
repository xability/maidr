/**
 * A bubble row whose size draws no bubble is left out of the layer (#1926).
 *
 * Measured on AnyChart 8.0.0, 8.13.0 and 9.0.0 (Chromium), for the size of one
 * bubble of three, with `displayNegative` off and on: `null`, absent, `NaN`,
 * `true`, `false` and `'abc'` draw no circle; `0`, `-0`, `''`, `' '`, `'10'`,
 * `'0x10'`, `Infinity` and `'Infinity'` draw one; `-5`, `'-5'` and
 * `-Infinity` draw one only with `displayNegative(true)`. The iterator hands
 * each size back as written, `NaN` and the infinities included.
 *
 * Such a row was read as a point, so the reader was told of a bubble the
 * chart does not show, and since #1925 the series' circles no longer matched
 * its rows and none of them was highlighted. It is now left out as #1919
 * leaves out a scatter row with no position, with one console warning per
 * series giving the count, and the stamper counts the rows the layer keeps.
 */

import type {
  AnyChartInstance,
  AnyChartIterator,
  AnyChartSeries,
} from '@adapters/anychart/types';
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
const POINT_ATTR = 'data-maidr-anychart-point';

type Row = Record<string, unknown>;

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

/**
 * A drawn series on a linear x scale. A bubble series is at z-index 30 plus
 * 0.00001 per series added before it, a line at 31 plus the same, as AnyChart
 * 8.13.0 sets them.
 */
function createSeries(
  seriesType: string,
  rows: Row[],
  name: string,
  overrides: Partial<AnyChartSeries> = {},
): AnyChartSeries {
  return {
    id: () => 0,
    name: () => name,
    seriesType: () => seriesType,
    getIterator: () => createIterator(rows),
    getPoint: () => ({ get: () => undefined, getIndex: () => 0, exists: () => false }),
    getStat: () => undefined,
    xScale: () => ({ getType: () => 'linear' }),
    ...overrides,
  } as AnyChartSeries;
}

function createChart(series: AnyChartSeries[], container: HTMLElement): AnyChartInstance {
  return {
    title: () => 'Bubbles',
    container: () => container,
    getType: () => '',
    getSeriesCount: () => series.length,
    getSeriesAt: (i: number) => series[i] ?? null,
    xScale: () => ({ getType: () => 'linear', inverted: () => false }),
    yScale: () => ({ inverted: () => false }),
  } as unknown as AnyChartInstance;
}

/** One shape as the measured chart drew it: a circle or a path, and its box. */
interface Shape {
  tag: 'circle' | 'path';
  cx: number;
  cy: number;
  /** Width and height of its box. */
  size: number;
}

const circle = (cx: number, cy: number, size: number): Shape => ({ tag: 'circle', cx, cy, size });

/**
 * A rendered chart of one `ac_layer_` per entry of `layers`, in the order
 * given, each holding its shapes in the order given.
 */
function createRenderedChart(
  id: string,
  layers: Shape[][],
): { container: HTMLElement; shapes: SVGElement[][] } {
  const container = document.createElement('div');
  container.id = id;
  const svg = document.createElementNS(SVG_NS, 'svg');
  container.appendChild(svg);
  document.body.appendChild(container);

  const shapes = layers.map((layerShapes, l) => {
    const layer = document.createElementNS(SVG_NS, 'g');
    layer.id = `ac_layer_${id}_${l}`;
    svg.appendChild(layer);
    return layerShapes.map(({ tag, cx, cy, size }) => {
      const el = document.createElementNS(SVG_NS, tag);
      el.setAttribute('fill', '#64b5f6');
      if (tag === 'circle') {
        el.setAttribute('cx', String(cx));
        el.setAttribute('cy', String(cy));
        el.setAttribute('r', String(size / 2));
        el.setAttribute('fill-opacity', '0.7');
      } else {
        el.setAttribute('d', `M ${cx - size / 2} ${cy - size / 2} L ${cx + size / 2} ${cy + size / 2}`);
      }
      Object.defineProperty(el, 'getBBox', {
        value: () => ({ x: cx - size / 2, y: cy - size / 2, width: size, height: size }),
      });
      layer.appendChild(el);
      return el as unknown as SVGElement;
    });
  });

  return { container, shapes };
}

function stamps(elements: SVGElement[], attribute: string): (string | null)[] {
  return elements.map(el => el.getAttribute(attribute));
}

function cleanUp(container: HTMLElement): void {
  (container.closest('[data-maidr-anychart-host]') ?? container).remove();
}

let warn: jest.SpiedFunction<typeof console.warn>;
beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

function bubbleWarnings(): string[] {
  return warn.mock.calls.map(call => String(call[0])).filter(w => w.includes('draws no bubble'));
}

/** Marks a size left out of the row. */
const ABSENT = Symbol('absent');

/** The layer read from a bubble series of three rows, the middle one's size given. */
function readMiddle(size: unknown, displayNegative: boolean): Array<{ x: number; y: number }> {
  const middle: Row = { x: 2, value: 5 };
  if (size !== ABSENT)
    middle.size = size;
  const series = createSeries('bubble', [
    { x: 1, value: 3, size: 4 },
    middle,
    { x: 3, value: 4, size: 8 },
  ], 'B', { displayNegative: () => displayNegative });
  const chart = createChart([series], document.createElement('div'));
  return anyChartToMaidr(chart)!.subplots[0][0].layers[0].data as Array<{ x: number; y: number }>;
}

describe('anyChartToMaidr (bubble sizes)', () => {
  const every = [1, 2, 3];
  const withoutMiddle = [1, 3];
  // [size, kept with displayNegative off, kept with it on], as measured.
  const table: Array<[string, unknown, boolean, boolean]> = [
    ['null', null, false, false],
    ['absent', ABSENT, false, false],
    ['NaN', Number.NaN, false, false],
    ['true', true, false, false],
    ['false', false, false, false],
    ['\'abc\'', 'abc', false, false],
    ['0', 0, true, true],
    ['-0', -0, true, true],
    ['\'\'', '', true, true],
    ['\' \'', ' ', true, true],
    ['\'10\'', '10', true, true],
    ['\'0x10\'', '0x10', true, true],
    ['Infinity', Number.POSITIVE_INFINITY, true, true],
    ['\'Infinity\'', 'Infinity', true, true],
    ['-5', -5, false, true],
    ['\'-5\'', '-5', false, true],
    ['-Infinity', Number.NEGATIVE_INFINITY, false, true],
  ];

  it.each(table)('reads a size of %s as AnyChart draws it', (_, size, keptOff, keptOn) => {
    const off = readMiddle(size, false).map(point => point.x);
    const on = readMiddle(size, true).map(point => point.x);

    expect(off).toEqual(keptOff ? every : withoutMiddle);
    expect(on).toEqual(keptOn ? every : withoutMiddle);
  });

  it('says once per series how many rows it left out', () => {
    const chart = createChart([
      createSeries('bubble', [
        { x: 1, value: 3, size: 4 },
        { x: 2, value: 5, size: null },
        { x: 3, value: 4, size: -1 },
      ], 'B'),
      createSeries('bubble', [
        { x: 1, value: 3 },
        { x: 2, value: 5, size: 2 },
      ], 'C'),
    ], document.createElement('div'));

    anyChartToMaidr(chart);

    expect(bubbleWarnings()).toEqual([
      expect.stringContaining('draws no bubble for 2 of the 3 rows of series 0'),
      expect.stringContaining('draws no bubble for 1 of the 2 rows of series 1'),
    ]);
  });

  it('reads a bubble on an ordinal x scale by its size too', () => {
    const series = createSeries('bubble', [
      { x: 'Ada', value: 3, size: 4 },
      { x: 'Bea', value: 5, size: 'abc' },
    ], 'B', { xScale: () => ({ getType: () => 'ordinal' }) as never });
    const chart = createChart([series], document.createElement('div'));

    const layer = anyChartToMaidr(chart)!.subplots[0][0].layers[0];

    expect((layer.data as unknown[]).length).toBe(1);
  });

  it('reads a marker series as before, whatever its rows carry as a size', () => {
    const chart = createChart([createSeries('marker', [
      { x: 1, value: 3, size: null },
      { x: 2, value: 5, size: -1 },
    ], 'M')], document.createElement('div'));

    const layer = anyChartToMaidr(chart)!.subplots[0][0].layers[0];

    expect(layer.data).toEqual([{ x: 1, y: 3 }, { x: 2, y: 5 }]);
    expect(bubbleWarnings()).toEqual([]);
  });
});

describe('bindAnyChart (bubble rows that draw no bubble)', () => {
  /** The measured chart: sizes 5, -15, absent, 0 and 10; three circles drawn. */
  const rows: Row[] = [
    { x: 1, value: 10, size: 5 },
    { x: 2, value: 20, size: -15 },
    { x: 3, value: 15 },
    { x: 4, value: 25, size: 0 },
    { x: 5, value: 5, size: 10 },
  ];

  it('highlights the other bubbles on their own circles', () => {
    // On 2197063 the layer read five points for three circles, so the
    // series was not stamped and nothing was highlighted.
    const { container, shapes } = createRenderedChart('undrawn', [
      [circle(128.3, 250.3, 80), circle(399.3, 90.3, 32), circle(489.7, 303.7, 128)],
    ]);
    const chart = createChart([createSeries('bubble', rows, 'B', { zIndex: () => 30 })], container);

    bindAnyChart(chart);

    expect(stamps(shapes[0], POINT_ATTR)).toEqual(['0-0', '0-3', '0-4']);
    expect(anyChartToMaidr(chart)!.subplots[0][0].layers[0].data)
      .toEqual([{ x: 1, y: 10, z: 5 }, { x: 4, y: 25, z: 0 }, { x: 5, y: 5, z: 10 }]);
    expect(warn.mock.calls.map(call => String(call[0])))
      .not
      .toContainEqual(expect.stringContaining('Highlighting is disabled'));

    cleanUp(container);
  });

  it('keeps a negative size where the series displays it', () => {
    const { container, shapes } = createRenderedChart('negative', [[
      circle(128.3, 250.3, 64),
      circle(218.7, 143.7, 128),
      circle(399.3, 90.3, 32),
      circle(489.7, 303.7, 96),
    ]]);
    const chart = createChart([createSeries('bubble', rows, 'B', {
      zIndex: () => 30,
      displayNegative: () => true,
    })], container);

    bindAnyChart(chart);

    expect(stamps(shapes[0], POINT_ATTR)).toEqual(['0-0', '0-1', '0-3', '0-4']);
    expect(anyChartToMaidr(chart)!.subplots[0][0].layers[0].data)
      .toEqual([
        { x: 1, y: 10, z: 5 },
        { x: 2, y: 20, z: -15 },
        { x: 4, y: 25, z: 0 },
        { x: 5, y: 5, z: 10 },
      ]);

    cleanUp(container);
  });
});
