/**
 * A row AnyChart draws no mark for takes no mark (#1911).
 *
 * The stampers pair marks with rows by position. Measured on AnyChart 8.13.0
 * in Chromium, with `[['a', 1], ['b', null], ['c', 3], ['d', 2.5]]`:
 *
 * - a column chart draws three columns. They were stamped `0-0`, `0-1` and
 *   `0-2`, and the axis line under them `0-3`, so `b` was outlined on `c`'s
 *   column, `c` on `d`'s and `d` on the axis line. A second column series
 *   lost its first column to the first series and its last row to the axis.
 * - a radar, and a polar line or marker series, draws three markers, and the
 *   stamper, expecting four, stamped none.
 *
 * Each stamper now pairs the marks with the rows that draw one, and each mark
 * carries its own row's index. Measured with the built bundles: `BarTrace`
 * outlines `a`, `c` and `d` on their own columns and nothing for `b`; a
 * radar's outline sits on each row's own marker, moved by the marker's
 * radius, as a Cartesian line's already did.
 *
 * A column chart with an inverted category axis, whose bars are named one by
 * one, still outlines nothing for a chart with a gap, and says so.
 *
 * A line-family layer with a gap -- a line, area, step, radar, polar line or
 * marker series, or a polar column -- says that its gap draws no mark
 * (`domMapping.emptyPoints`), so the trace pairs the marks with the rows that
 * draw one, on their own marks (#1916). A polar column with a gap was not
 * stamped at all before that: without the hint, `RadarTrace` put its outlines
 * on circles at the chart's centre.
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
const BAR_ATTR = 'data-maidr-anychart-bar';
const LINE_ATTR = 'data-maidr-anychart-line-point';
const POINT_ATTR = 'data-maidr-anychart-point';
const SPOKE_ATTR = 'data-maidr-anychart-spoke';

/** The rows of the measured chart, with `b` and `c` as given. */
function rowsOf(b: unknown, c: unknown = 3): Array<Record<string, unknown>> {
  return [
    { x: 'a', value: 1 },
    { x: 'b', value: b },
    { x: 'c', value: c },
    { x: 'd', value: 2.5 },
  ];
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

function chart(
  type: string,
  all: AnyChartSeries[],
  container: HTMLElement,
  inverted = false,
  xScaleType = 'ordinal',
): AnyChartInstance {
  return {
    title: () => 'T',
    container: () => container,
    getType: () => type,
    getSeriesCount: () => all.length,
    getSeriesAt: (i: number) => all[i] ?? null,
    xScale: () => ({ getType: () => xScaleType, inverted: () => inverted }),
    yScale: () => ({ inverted: () => false }),
  } as unknown as AnyChartInstance;
}

function host(id: string): { container: HTMLElement; svg: SVGElement } {
  const container = document.createElement('div');
  container.id = id;
  const svg = document.createElementNS(SVG_NS, 'svg') as unknown as SVGElement;
  container.appendChild(svg);
  document.body.appendChild(container);
  return { container, svg };
}

/**
 * A shape with the box the geometric filters read: jsdom implements no
 * `getBBox`.
 */
function shape(
  tag: string,
  parent: Element,
  box: { x: number; y: number; width: number; height: number },
  attributes: Record<string, string> = {},
): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes))
    el.setAttribute(name, value);
  Object.defineProperty(el, 'getBBox', { value: () => box });
  parent.appendChild(el);
  return el as unknown as SVGElement;
}

/**
 * A column chart as 8.13.0 drew it: one column per entry of `heights`, a
 * `null` entry drawing none and a 0 drawing one 1 px high, in data order, and
 * after them the axis line, 539 x 6 -- small enough to pass as a bar.
 */
function renderColumns(
  id: string,
  heights: Array<Array<number | null>>,
): { container: HTMLElement; columns: Array<Array<SVGElement | null>>; axis: SVGElement } {
  const { container, svg } = host(id);
  const layer = document.createElementNS(SVG_NS, 'g');
  layer.id = 'ac_layer_1';
  svg.appendChild(layer);
  const columns = heights.map((one, s) => one.map((height, row) => (height === null
    ? null
    : shape('path', layer, { x: 70 + row * 135 + s * 40, y: 356 - height, width: 40, height }, {
        id: `ac_path_${s}_${row}`,
        fill: '#64b5f6',
      }))));
  const axis = shape('path', svg, { x: 41, y: 358, width: 539, height: 6 }, {
    id: 'ac_path_axis',
    stroke: '#000000',
  });
  return { container, columns, axis };
}

/** The stamp each element carries, `null` where there is no element. */
function stamps(elements: Array<SVGElement | null>, attribute: string): Array<string | null> {
  return elements.map(el => el?.getAttribute(attribute) ?? null);
}

/** The three markers 8.13.0 drew for a radar line with `b` missing. */
const RADAR_MARKERS = [
  'M 299.500133153685 198.91666666740034 A 4 4 0 0 1 291.500133153685 198.91666666740034 A 4 4 0 0 1 299.500133153685 198.91666666740034',
  'M 298.49951176982165 343.91666666577 A 4 4 0 0 1 290.49951176982165 343.91666666577 A 4 4 0 0 1 298.49951176982165 343.91666666577',
  'M 196.29166666943826 210.99924546245168 A 4 4 0 0 1 188.29166666943826 210.99924546245168 A 4 4 0 0 1 196.29166666943826 210.99924546245168',
];

/** The three wedges a polar column draws with `b` missing (from #1900's fixture). */
const POLAR_WEDGES = [
  'M 296.1764558161236 183.04620610972893 C 303.3297005708877 183.45491810229223 309.5444633945647 189.66921848974394 309.9537064529718 196.82243330619883 L 295 198 C 295 198 295 198 295 198 Z',
  'M 282.0601944467342 362.4918278585403 C 203.3697336309773 357.99039243982156 135.01195604077182 289.6491756480006 130.50802955976755 210.93799291581553 L 295 198 C 295 198 295 198 295 198 Z',
  'M 167.89271520196345 188.00059245400905 C 171.36708047402885 127.19467442728289 224.19122980524182 74.37178068727701 284.9902162144953 70.89353191687118 L 295 198 C 295 198 295 198 295 198 Z',
];

/** A radial chart's marks, each a filled path in one layer of their own. */
function renderRadial(id: string, paths: string[]): { container: HTMLElement; marks: SVGElement[] } {
  const { container, svg } = host(id);
  const root = document.createElementNS(SVG_NS, 'g');
  root.id = 'ac_layer_1';
  svg.appendChild(root);
  const layer = document.createElementNS(SVG_NS, 'g');
  layer.id = 'ac_layer_2';
  root.appendChild(layer);
  const marks = paths.map((d, i) => shape('path', layer, { x: 0, y: 0, width: 8, height: 8 }, {
    id: `ac_path_m${i}`,
    fill: '#64b5f6',
    d,
  }));
  return { container, marks };
}

/**
 * A Cartesian chart's markers, 8 x 8, at the given x positions: `null` draws
 * none. They sit in one layer, as one series' markers do.
 */
function renderMarkers(id: string, xs: Array<number | null>): { container: HTMLElement; markers: Array<SVGElement | null> } {
  const { container, svg } = host(id);
  const layer = document.createElementNS(SVG_NS, 'g');
  layer.id = 'ac_layer_1';
  svg.appendChild(layer);
  const markers = xs.map((x, i) => (x === null
    ? null
    : shape('path', layer, { x, y: 100, width: 8, height: 8 }, { id: `ac_path_m${i}`, fill: '#64b5f6' })));
  return { container, markers };
}

function cleanUp(container: HTMLElement): void {
  (container.closest('[data-maidr-anychart-host]') ?? container).remove();
}

let warn: ReturnType<typeof jest.spyOn>;
beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  // The bar and marker filters measure each shape against the chart's area.
  jest.spyOn(dom.window.SVGElement.prototype, 'getBoundingClientRect').mockReturnValue(
    { x: 0, y: 0, width: 600, height: 400, top: 0, left: 0, right: 600, bottom: 400, toJSON: () => ({}) } as DOMRect,
  );
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('bindAnyChart (rows that draw no mark)', () => {
  it('stamps a column chart\'s columns with their own rows, and not the axis', () => {
    for (const missing of [null, undefined, Number.NaN, 'x', true, false]) {
      const { container, columns, axis } = renderColumns('columns', [[91, null, 274, 228]]);

      bindAnyChart(chart('column', [series('column', rowsOf(missing))], container));

      expect(stamps(columns[0], BAR_ATTR)).toEqual(['0-0', null, '0-2', '0-3']);
      expect(axis.hasAttribute(BAR_ATTR)).toBe(false);
      expect(warn).not.toHaveBeenCalled();
      cleanUp(container);
    }
  });

  it('leaves the next series its own columns', () => {
    const { container, columns, axis } = renderColumns('two-series', [
      [91, null, 274, 228],
      [182, 182, 182, 182],
    ]);
    // AnyChart draws one series' columns, then the next's.
    const layer = columns[0][0]!.parentElement!;
    for (const column of columns[1])
      layer.appendChild(column!);

    bindAnyChart(chart('column', [
      series('column', rowsOf(null)),
      series('column', rowsOf(2, 2).map(row => ({ ...row, value: 2 }))),
    ], container));

    expect(stamps(columns[0], BAR_ATTR)).toEqual(['0-0', null, '0-2', '0-3']);
    expect(stamps(columns[1], BAR_ATTR)).toEqual(['1-0', '1-1', '1-2', '1-3']);
    expect(axis.hasAttribute(BAR_ATTR)).toBe(false);
    cleanUp(container);
  });

  it('passes over the 1 px column of a 0 in a series with a gap', () => {
    // `BarTrace`, handed three columns for four rows, gives a column to `a`
    // and the next one to `d`, skipping `b` and the 0 alike. Stamped, `c`'s
    // 1 px column was outlined for `d`.
    const { container, columns } = renderColumns('zero-and-gap', [[133, null, 1, 266]]);

    bindAnyChart(chart('column', [series('column', rowsOf(null, 0))], container));

    expect(stamps(columns[0], BAR_ATTR)).toEqual(['0-0', null, null, '0-3']);
    cleanUp(container);
  });

  it('stamps the 1 px column of a 0 in a series without a gap', () => {
    const { container, columns } = renderColumns('zero', [[91, 1, 274, 228]]);

    bindAnyChart(chart('column', [series('column', rowsOf(0))], container));

    expect(stamps(columns[0], BAR_ATTR)).toEqual(['0-0', '0-1', '0-2', '0-3']);
    cleanUp(container);
  });

  it('says why an inverted column chart with a gap is not outlined', () => {
    const { container, columns } = renderColumns('inverted', [[91, null, 274, 228]]);

    bindAnyChart(chart('column', [series('column', rowsOf(null))], container, true));

    expect(stamps(columns[0], BAR_ATTR)).toEqual(['0-0', null, '0-2', '0-3']);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('its category axis is inverted'));
    cleanUp(container);
  });

  it('stamps a radar\'s markers with their own rows', () => {
    for (const [type, kind] of [['radar', 'line'], ['radar', 'marker'], ['polar', 'line'], ['polar', 'marker']]) {
      const { container, marks } = renderRadial(`${type}-${kind}`, RADAR_MARKERS);

      bindAnyChart(chart(type, [series(kind, rowsOf(null))], container));

      expect(marks.map(mark => mark.getAttribute(SPOKE_ATTR))).toEqual(['0-0', '0-2', '0-3']);
      expect(warn).not.toHaveBeenCalled();
      cleanUp(container);
    }
  });

  it('pairs a polar chart\'s markers with the rows its linear scale places and that have a value', () => {
    // Measured on 8.13.0, `anychart.polar().marker([[0, 1], ['b', 2], [180,
    // null], [270, 2.5]])`: the linear x scale places no `'b'`, so the layer
    // reads three rows (#1909), and `180` draws no marker, so two markers are
    // drawn, for the first and third of those rows.
    const { container, marks } = renderRadial('polar-linear', [RADAR_MARKERS[0], RADAR_MARKERS[2]]);
    const rows = [
      { x: 0, value: 1 },
      { x: 'b', value: 2 },
      { x: 180, value: null },
      { x: 270, value: 2.5 },
    ];

    bindAnyChart(chart('polar', [series('marker', rows)], container, false, 'linear'));

    expect(marks.map(mark => mark.getAttribute(SPOKE_ATTR))).toEqual(['0-0', '0-2']);
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('radar marks'));
    cleanUp(container);
  });

  it('counts a radial series whose every row has no value as drawing nothing', () => {
    // Its layer is still read, but it draws no mark, so the chart draws one
    // series and that series' markers are stamped.
    const { container, marks } = renderRadial('radar-empty-second', RADAR_MARKERS);

    bindAnyChart(chart('radar', [
      series('line', rowsOf(null)),
      series('line', rowsOf(null).map(row => ({ ...row, value: null }))),
    ], container));

    expect(marks.map(mark => mark.getAttribute(SPOKE_ATTR))).toEqual(['0-0', '0-2', '0-3']);
    expect(warn).not.toHaveBeenCalled();
    cleanUp(container);
  });

  it('stamps a polar column\'s wedges with their own rows', () => {
    const { container, marks } = renderRadial('polar-column', POLAR_WEDGES);

    bindAnyChart(chart('polar', [series('column', rowsOf(null))], container));

    expect(marks.map(mark => mark.getAttribute(SPOKE_ATTR))).toEqual(['0-0', '0-2', '0-3']);
    expect(warn).not.toHaveBeenCalled();
    cleanUp(container);
  });

  it('says on a line-family layer with a gap that the gap draws no mark', () => {
    const cases: Array<[string, string, boolean]> = [
      ['line', 'line', false],
      ['area', 'area', false],
      ['line', 'step-line', false],
      ['radar', 'line', false],
      ['polar', 'marker', false],
      ['polar', 'column', false],
      ['line', 'line', true],
    ];
    for (const [type, kind, inverted] of cases) {
      const { container } = host(`${type}-${kind}`);
      const layer = anyChartToMaidr(chart(type, [series(kind, rowsOf(null))], container, inverted))!
        .subplots[0][0]
        .layers[0];
      cleanUp(container);

      expect(layer.domMapping).toEqual(inverted
        ? { pointOrder: 'reverse', emptyPoints: 'omitted' }
        : { emptyPoints: 'omitted' });
    }
  });

  it('emits a line-family layer without a gap as before', () => {
    for (const [type, kind, inverted] of [['line', 'line', false], ['radar', 'line', false], ['polar', 'column', false], ['line', 'line', true]] as const) {
      const { container } = host(`${type}-${kind}-whole`);
      const layer = anyChartToMaidr(chart(type, [series(kind, rowsOf(2))], container, inverted))!
        .subplots[0][0]
        .layers[0];
      cleanUp(container);

      expect(layer.domMapping).toEqual(inverted ? { pointOrder: 'reverse' } : undefined);
    }
  });

  it('stamps a line\'s markers with their own rows', () => {
    const { container, markers } = renderMarkers('line', [104, null, 374, 509]);

    bindAnyChart(chart('line', [series('line', rowsOf(null))], container));

    expect(stamps(markers, LINE_ATTR)).toEqual(['0-0', null, '0-2', '0-3']);
    expect(warn).not.toHaveBeenCalled();
    cleanUp(container);
  });

  it('counts on a scatter the rows its layer keeps', () => {
    // Measured on 8.13.0, `anychart.scatter().marker([[1, 1], ['b', 2],
    // [3, null], [4, 2.5], [5, 4]])` draws three points: none for the x that
    // is not a number, none for the missing value. The layer keeps those
    // three rows (#1919); counted by value alone, the stamper expected four
    // markers and warned, though all three were stamped.
    const rows = [
      { x: 1, value: 1 },
      { x: 'b', value: 2 },
      { x: 3, value: null },
      { x: 4, value: 2.5 },
      { x: 5, value: 4 },
    ];
    for (const kind of ['marker', 'scatter']) {
      const { container, markers } = renderMarkers(`scatter-${kind}`, [126, null, null, 395, 485]);

      bindAnyChart(chart('scatter', [series(kind, rows)], container, false, 'linear'));

      expect(stamps(markers, POINT_ATTR)).toEqual(['0-0', null, null, '0-1', '0-2']);
      expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('scatter marker shapes'));
      cleanUp(container);
    }
  });

  it('passes over the marker of a 0 on a dot plot or lollipop with a gap', () => {
    // A dot plot and a lollipop are read by `BarTrace`, which skips the 0 as
    // it skips the gap; a marker for 0 is drawn like any other.
    for (const [kind, attribute] of [['marker', POINT_ATTR], ['stick', LINE_ATTR]]) {
      const { container, markers } = renderMarkers(kind, [104, null, 374, 509]);

      bindAnyChart(chart('line', [series(kind, rowsOf(null, 0))], container));

      const drawn = stamps(markers, attribute);
      expect(drawn[0]).not.toBeNull();
      expect(drawn.slice(1, 3)).toEqual([null, null]);
      expect(drawn[3]).not.toBeNull();
      expect(warn).not.toHaveBeenCalled();
      cleanUp(container);
    }
  });
});
