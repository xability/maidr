/**
 * Which element each bubble of an AnyChart bubble series is outlined on (#1925).
 *
 * Measured on AnyChart 8.0.0, 8.13.0 and 9.0.0 (Chromium, a 600 x 400 chart):
 * a bubble series draws one `<circle>` per bubble, with its own `cx`, `cy` and
 * `r`, into a layer of its own and in data order, whatever the order of the
 * rows' x values or sizes. At the default bubble sizes the circles were 30 to
 * 128 px across. Markers, legend icons and everything else on a Cartesian
 * chart are `<path>`s. A bubble series' markers are off by default; turned on,
 * they are drawn one per bubble at its centre, in a layer of their own at the
 * markers' z-index (30.000012 for a series at 30).
 *
 * The scatter stamper's geometric filter kept only shapes up to 30 px across,
 * so it found none or one of a series' bubbles and warned "Expected 5 scatter
 * marker shapes … found 1". A bubble layer it found nothing in was no group,
 * so every later series took the group after its own: a second bubble series
 * was stamped on the legend icons, and a line on nothing.
 *
 * jsdom implements no `getBBox`, so each shape is given the box the measured
 * chart gave it.
 */

import type {
  AnyChartInstance,
  AnyChartIterator,
  AnyChartMarkers,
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
const LINE_ATTR = 'data-maidr-anychart-line-point';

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

/** A marker setting that answers `enabled` and `zIndex` as AnyChart does. */
function markersOf(enabled: boolean, zIndex: number | null): () => AnyChartMarkers {
  const markers = {
    enabled: (value?: boolean) => (value === undefined ? enabled : markers),
    zIndex: () => zIndex,
  } as unknown as AnyChartMarkers;
  return () => markers;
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
const path = (cx: number, cy: number, size: number): Shape => ({ tag: 'path', cx, cy, size });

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

/** The rows of the measured chart, and the circles AnyChart drew for them. */
const BUBBLE_ROWS: Row[] = [
  { x: 1, value: 10, size: 5 },
  { x: 2, value: 20, size: 15 },
  { x: 3, value: 15, size: 2 },
  { x: 4, value: 25, size: 30 },
  { x: 5, value: 5, size: 10 },
];
const BUBBLE_CIRCLES = [
  circle(128.3, 258.7, 39),
  circle(218.7, 160.3, 70.6),
  circle(309, 209.5, 29.5),
  circle(399.3, 111.2, 118),
  circle(489.7, 307.8, 54.8),
];
/** A legend's icon and its hit area, each series' item in a layer of its own. */
const LEGEND_ITEM = [path(7.5, 7.5, 15), path(14, 7.5, 15)];

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

const warnings = (): string[] => jest.mocked(console.warn).mock.calls.map(call => String(call[0]));

describe('bindAnyChart (bubble series)', () => {
  it('stamps every bubble, whatever its size, with its own row', () => {
    const { container, shapes } = createRenderedChart('one', [BUBBLE_CIRCLES, LEGEND_ITEM]);
    const chart = createChart(
      [createSeries('bubble', BUBBLE_ROWS, 'B', { zIndex: () => 30 })],
      container,
    );

    bindAnyChart(chart);

    expect(stamps(shapes[0], POINT_ATTR)).toEqual(['0-0', '0-1', '0-2', '0-3', '0-4']);
    expect(stamps(shapes[1], POINT_ATTR)).toEqual([null, null]);
    expect(warnings().filter(w => w.includes('scatter marker'))).toEqual([]);

    cleanUp(container);
  });

  it('pairs the bubbles with the rows in the order they are drawn, not by x', () => {
    // Rows out of x order and out of size order: AnyChart draws the circles
    // in row order, and `ScatterTrace` pairs the n-th mark with the n-th
    // point. Sorted by x, the circle of x = 1 would have been the first mark,
    // and outlined for the row of x = 3.
    const rows: Row[] = [
      { x: 3, value: 15, size: 2 },
      { x: 4, value: 25, size: 30 },
      { x: 1, value: 10, size: 5 },
      { x: 5, value: 5, size: 10 },
      { x: 2, value: 20, size: 15 },
    ];
    const circles = [
      circle(309, 197, 32),
      circle(399.3, 90.3, 128),
      circle(128.3, 250.3, 42.3),
      circle(489.7, 303.7, 59.4),
      circle(218.7, 143.7, 76.6),
    ];
    const { container, shapes } = createRenderedChart('shuffled', [circles]);
    const chart = createChart([createSeries('bubble', rows, 'B', { zIndex: () => 30 })], container);

    bindAnyChart(chart);

    expect(stamps(shapes[0], POINT_ATTR)).toEqual(['0-0', '0-1', '0-2', '0-3', '0-4']);
    // A circle is placed by its own `cx` / `cy`, which are left as drawn.
    expect(shapes[0].map(el => el.getAttribute('cx'))).toEqual(['309', '399.3', '128.3', '489.7', '218.7']);
    const layer = anyChartToMaidr(chart)!.subplots[0][0].layers[0];
    expect(layer.data).toEqual(rows.map(({ x, value, size }) => ({ x, y: value, z: size })));
    expect(layer.selectors).toBe(`[${POINT_ATTR}^="0-"]`);

    cleanUp(container);
  });

  it('gives a second bubble series its own circles, and the legend icons none', () => {
    // Measured on 8.13.0: the second series found no circle of its own and
    // was stamped on the first legend item's icon and hit area.
    const { container, shapes } = createRenderedChart('two', [
      BUBBLE_CIRCLES,
      [circle(146.4, 278.3, 32.7), circle(336.1, 140.7, 51.6), circle(435.5, 239, 86.4)],
      LEGEND_ITEM,
      LEGEND_ITEM,
    ]);
    const chart = createChart(
      [
        createSeries('bubble', BUBBLE_ROWS, 'B', { zIndex: () => 30 }),
        createSeries('bubble', [
          { x: 1.2, value: 8, size: 3 },
          { x: 3.3, value: 22, size: 9 },
          { x: 4.4, value: 12, size: 20 },
        ], 'C', { zIndex: () => 30.00001 }),
      ],
      container,
    );

    bindAnyChart(chart);

    expect(stamps(shapes[0], POINT_ATTR)).toEqual(['0-0', '0-1', '0-2', '0-3', '0-4']);
    expect(stamps(shapes[1], POINT_ATTR)).toEqual(['1-0', '1-1', '1-2']);
    expect(stamps([...shapes[2], ...shapes[3]], POINT_ATTR)).toEqual([null, null, null, null]);

    cleanUp(container);
  });

  it('leaves a marker series beside the bubbles its own points', () => {
    const { container, shapes } = createRenderedChart('with-marker', [
      BUBBLE_CIRCLES,
      [path(173.5, 239, 10), path(263.8, 180, 10), path(354.2, 268.5, 10)],
      LEGEND_ITEM,
    ]);
    const chart = createChart(
      [
        createSeries('bubble', BUBBLE_ROWS, 'B', { zIndex: () => 30 }),
        createSeries('marker', [
          { x: 1.5, value: 12 },
          { x: 2.5, value: 18 },
          { x: 3.5, value: 9 },
        ], 'M', { zIndex: () => 30.00001 }),
      ],
      container,
    );

    bindAnyChart(chart);

    expect(stamps(shapes[0], POINT_ATTR)).toEqual(['0-0', '0-1', '0-2', '0-3', '0-4']);
    expect(stamps(shapes[1], POINT_ATTR)).toEqual(['1-0', '1-1', '1-2']);

    cleanUp(container);
  });

  it('leaves a line beside the bubbles its own markers', () => {
    // With every bubble wider than 30 px, the bubbles' layer was no group:
    // the bubble series took the line's markers and the line the legend's.
    const circles = BUBBLE_CIRCLES.map(({ cx, cy, size }) => circle(cx, cy, Math.max(size, 32)));
    const lineMarkers = [
      path(128.3, 240.4, 8),
      path(218.7, 181.6, 8),
      path(309, 269.8, 8),
      path(399.3, 220.8, 8),
      path(489.7, 250.2, 8),
    ];
    const { container, shapes } = createRenderedChart('with-line', [circles, lineMarkers, LEGEND_ITEM]);
    const chart = createChart(
      [
        createSeries('bubble', BUBBLE_ROWS, 'B', { zIndex: () => 30 }),
        createSeries('line', BUBBLE_ROWS.map(({ x }, i) => ({ x, value: 10 + i })), 'L', {
          zIndex: () => 31.00001,
          markers: markersOf(true, 31.000022),
        }),
      ],
      container,
    );

    bindAnyChart(chart);

    expect(stamps(shapes[0], POINT_ATTR)).toEqual(['0-0', '0-1', '0-2', '0-3', '0-4']);
    expect(stamps(shapes[0], LINE_ATTR)).toEqual([null, null, null, null, null]);
    expect(stamps(shapes[1], LINE_ATTR)).toEqual(['1-0', '1-1', '1-2', '1-3', '1-4']);
    expect(stamps(shapes[2], LINE_ATTR)).toEqual([null, null]);

    cleanUp(container);
  });

  it('passes over the markers a bubble series draws over its bubbles', () => {
    // Measured on 8.13.0 with `markers(true)` on the bubbles and a line
    // beside them: the bubbles' markers are a layer at 30.000012, below the
    // line's at 31.000022. Left out of the layer order, that layer was the
    // line's, and the line was stamped on the bubbles' centres.
    const bubbleMarkers = BUBBLE_CIRCLES.map(({ cx, cy }) => path(cx, cy, 8));
    const lineMarkers = [
      path(128.3, 229, 8),
      path(218.7, 165, 8),
      path(309, 261, 8),
      path(399.3, 208, 8),
      path(489.7, 240, 8),
    ];
    const { container, shapes } = createRenderedChart('bubble-markers', [
      BUBBLE_CIRCLES,
      bubbleMarkers,
      lineMarkers,
    ]);
    const chart = createChart(
      [
        createSeries('bubble', BUBBLE_ROWS, 'B', {
          zIndex: () => 30,
          markers: markersOf(true, 30.000012),
        }),
        createSeries('line', BUBBLE_ROWS.map(({ x }, i) => ({ x, value: 10 + i })), 'L', {
          zIndex: () => 31.00001,
          markers: markersOf(true, 31.000022),
        }),
      ],
      container,
    );

    bindAnyChart(chart);

    expect(stamps(shapes[0], POINT_ATTR)).toEqual(['0-0', '0-1', '0-2', '0-3', '0-4']);
    expect(stamps(shapes[1], POINT_ATTR)).toEqual([null, null, null, null, null]);
    expect(stamps(shapes[1], LINE_ATTR)).toEqual([null, null, null, null, null]);
    expect(stamps(shapes[2], LINE_ATTR)).toEqual(['1-0', '1-1', '1-2', '1-3', '1-4']);

    cleanUp(container);
  });

  it('stamps no bubble of a series whose circles do not match the rows it keeps', () => {
    // A row whose size draws no bubble is left out of the layer and of the
    // count (#1926, see bubbleUndrawnRows.test.ts). Should the circles still
    // not match the rows, pairing them in order would outline each later row
    // on the next row's bubble, so the series is not stamped. Here one circle
    // of three is missing for no reason the adapter reads.
    const rows: Row[] = [
      { x: 1, value: 10, size: 5 },
      { x: 4, value: 25, size: 0 },
      { x: 5, value: 5, size: 10 },
    ];
    const { container, shapes } = createRenderedChart('unmatched', [
      [circle(128.3, 250.3, 80), circle(489.7, 303.7, 128)],
    ]);
    const chart = createChart([createSeries('bubble', rows, 'B', { zIndex: () => 30 })], container);

    bindAnyChart(chart);

    expect(stamps(shapes[0], POINT_ATTR)).toEqual([null, null]);
    expect(warnings()).toContainEqual(expect.stringContaining(
      'Highlighting is disabled for bubble series 0: it draws 2 bubbles for 3 rows',
    ));

    cleanUp(container);
  });
});

describe('bindAnyChart (circles on a chart without bubbles)', () => {
  it('keeps the size limit, so a marker series is stamped as before', () => {
    // Only a chart with a bubble series keeps a circle of any size.
    const { container, shapes } = createRenderedChart('no-bubbles', [
      [path(173.5, 239, 10), path(263.8, 180, 10), path(354.2, 268.5, 10)],
      [circle(300, 200, 60)],
    ]);
    const chart = createChart(
      [createSeries('marker', [
        { x: 1.5, value: 12 },
        { x: 2.5, value: 18 },
        { x: 3.5, value: 9 },
      ], 'M', { zIndex: () => 30 })],
      container,
    );

    bindAnyChart(chart);

    expect(stamps(shapes[0], POINT_ATTR)).toEqual(['0-0', '0-1', '0-2']);
    expect(stamps(shapes[1], POINT_ATTR)).toEqual([null]);

    cleanUp(container);
  });
});
