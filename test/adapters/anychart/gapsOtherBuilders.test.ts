/**
 * A row with no value on a stacked area, diverging bar, marimekko or scatter
 * chart is not a reading of zero (#1912).
 *
 * Measured on AnyChart 8.13.0 in Chromium, with the second row `b` written as
 * `null`, absent, `NaN`, `'x'` or `true`:
 *
 * - a stacked area (`stackMode('value')` or `'percent'`) breaks the band at `b`
 *   and draws no marker there; the band above is stacked on what is left;
 * - a diverging bar chart draws no bar for `b` on that side;
 * - a marimekko draws no tile for `b`, and neither for a category a series
 *   has no row for;
 * - a scatter draws no point for the row, nor for a row whose `x` is `null`,
 *   `NaN` or `'x'`.
 *
 * The adapter read every one of these as 0: "Y is 0, 0.0% of it" on the
 * stacked area, "X is 0" on the diverging bar, "Y is 0" on the marimekko, and
 * a point "X is 2, Y is 0" on the scatter. Stacked area, diverging bar and
 * mosaic layers read `null` or `NaN` as missing, so the gap is written; a
 * scatter point has no gap to announce, so the row is left out.
 */

import type { AnyChartInstance, AnyChartIterator, AnyChartSeries } from '@adapters/anychart/types';
import type { LinePoint, MaidrLayer, MosaicPoint, ScatterPoint, SegmentedPoint } from '@type/grammar';
import { anyChartToMaidr } from '@adapters/anychart/converters';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { TraceType } from '@type/grammar';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>');
Object.assign(globalThis, {
  document: dom.window.document,
  window: dom.window,
  HTMLElement: dom.window.HTMLElement,
  SVGElement: dom.window.SVGElement,
  Node: dom.window.Node,
});

afterEach(() => {
  jest.restoreAllMocks();
});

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

function series(
  seriesType: string,
  name: string,
  rows: Array<Record<string, unknown>>,
  xScaleType?: string,
): AnyChartSeries {
  return {
    id: () => 0,
    name: () => name,
    seriesType: () => seriesType,
    getIterator: () => iterator(rows),
    getPoint: () => ({ get: () => undefined, getIndex: () => 0, exists: () => false }),
    getStat: () => undefined,
    ...(xScaleType ? { xScale: () => ({ getType: () => xScaleType }) } : {}),
  } as unknown as AnyChartSeries;
}

function chart(
  chartType: string,
  all: AnyChartSeries[],
  stackMode?: string,
): AnyChartInstance {
  return {
    title: () => 'T',
    container: () => '',
    getType: () => chartType,
    getSeriesCount: () => all.length,
    getSeriesAt: (i: number) => all[i] ?? null,
    ...(stackMode
      ? { yScale: () => ({ stackMode: () => stackMode, stackDirection: () => 'direct', inverted: () => false }) }
      : {}),
  } as unknown as AnyChartInstance;
}

/** The rows as the chart is written, `b` with the given value. */
function rowsWith(missing: unknown): Array<Record<string, unknown>> {
  return [
    { x: 'a', value: 1 },
    { x: 'b', value: missing },
    { x: 'c', value: 3 },
    { x: 'd', value: 2.5 },
  ];
}

const OTHER = [
  { x: 'a', value: 2 },
  { x: 'b', value: 2 },
  { x: 'c', value: 1 },
  { x: 'd', value: 1.5 },
];

function onlyLayer(one: AnyChartInstance, options?: { diverging: boolean }): MaidrLayer {
  const layers = anyChartToMaidr(one, options)!.subplots[0][0].layers;
  expect(layers).toHaveLength(1);
  return layers[0];
}

const GAPS: unknown[] = [null, undefined, Number.NaN, 'x', true];

describe('anyChartToMaidr (stacked area with a row with no value)', () => {
  it.each([
    ['value', TraceType.STACKED_AREA],
    ['percent', TraceType.NORMALIZED_AREA],
  ])('writes a gap on a %s-stacked chart', (stackMode, traceType) => {
    // AnyChart draws the first series on top, so the bands are listed from
    // the last series up: A, then B.
    const layer = onlyLayer(chart('area', [
      series('area', 'B', OTHER),
      series('area', 'A', rowsWith(null)),
    ], stackMode));

    expect(layer.type).toBe(traceType);
    expect(layer.data as LinePoint[][]).toEqual([
      [
        { x: 'a', y: 1, z: 'A' },
        { x: 'b', y: null, z: 'A' },
        { x: 'c', y: 3, z: 'A' },
        { x: 'd', y: 2.5, z: 'A' },
      ],
      OTHER.map(({ x, value }) => ({ x, y: value, z: 'B' })),
    ]);
  });

  it.each(GAPS)('reads a value of %p as a gap', (missing) => {
    const layer = onlyLayer(chart('area', [
      series('area', 'B', OTHER),
      series('area', 'A', rowsWith(missing)),
    ], 'value'));

    expect((layer.data as LinePoint[][])[0][1]).toEqual({ x: 'b', y: null, z: 'A' });
  });

  it('keeps reading zero, negative and numeric-string values', () => {
    const rows = [{ x: 'a', value: 0 }, { x: 'b', value: -2 }, { x: 'c', value: '4.5' }];
    const layer = onlyLayer(chart('area', [
      series('area', 'B', rows),
      series('area', 'A', rows),
    ], 'value'));

    expect((layer.data as LinePoint[][])[0].map(point => point.y)).toEqual([0, -2, 4.5]);
  });
});

describe('anyChartToMaidr (diverging bar with a row with no value)', () => {
  it.each(GAPS)('writes a value of %p as a gap on the side\'s magnitude axis', (missing) => {
    const left = rowsWith(missing).map(row => ({
      ...row,
      value: typeof row.value === 'number' && row.x !== 'b' ? -row.value : row.value,
    }));
    const layer = onlyLayer(chart('bar', [
      series('bar', 'Left', left),
      series('bar', 'Right', OTHER),
    ], 'value'), { diverging: true });

    expect(layer.type).toBe(TraceType.DIVERGING);
    // `anychart.bar()` lies on its side, so the magnitude is `x`.
    const [leftSide, rightSide] = layer.data as SegmentedPoint[][];
    expect(leftSide.map(point => point.y)).toEqual(['a', 'b', 'c', 'd']);
    expect(leftSide.map(point => point.x)).toEqual([-1, Number.NaN, -3, -2.5]);
    expect(rightSide.map(point => point.x)).toEqual([2, 2, 1, 1.5]);
    // The payload the chart is bound with carries the gap as `null`.
    expect(JSON.parse(JSON.stringify(leftSide))[1]).toEqual({ x: null, y: 'b', z: 'Left' });
  });

  it('keeps reading zero and numeric-string values', () => {
    const layer = onlyLayer(chart('bar', [
      series('bar', 'Left', [{ x: 'a', value: 0 }, { x: 'b', value: '-4' }]),
      series('bar', 'Right', [{ x: 'a', value: 1 }, { x: 'b', value: 2 }]),
    ], 'value'), { diverging: true });

    expect((layer.data as SegmentedPoint[][])[0].map(point => point.x)).toEqual([0, -4]);
  });
});

describe('anyChartToMaidr (marimekko with a row with no value)', () => {
  it.each(GAPS)('writes a value of %p as a gap and keeps the column\'s width', (missing) => {
    const layer = onlyLayer(chart('mekko', [
      series('mekko', 'B', OTHER),
      series('mekko', 'A', rowsWith(missing)),
    ]));

    expect(layer.type).toBe(TraceType.MOSAIC);
    // AnyChart stacks the first series on top, so A is the bottom row.
    const [bottom, top] = layer.data as MosaicPoint[][];
    expect(bottom.map(cell => cell.y)).toEqual([1, Number.NaN, 3, 2.5]);
    expect(top.map(cell => cell.y)).toEqual([2, 2, 1, 1.5]);
    // Column b is as wide as B's 2 makes it, out of 13: the gap adds nothing.
    expect(bottom[1].width).toBeCloseTo(2 / 13);
    // No tile is drawn for the gap, so its cell names none.
    expect((layer.selectors as Array<Array<string | null>>)[0][1]).toBeNull();
  });

  it('reads a category a series has no row for as a gap, not 0', () => {
    const layer = onlyLayer(chart('mekko', [
      series('mekko', 'B', OTHER),
      series('mekko', 'A', [{ x: 'a', value: 1 }, { x: 'c', value: 3 }, { x: 'd', value: 2.5 }]),
    ]));

    const [bottom] = layer.data as MosaicPoint[][];
    expect(bottom.map(cell => cell.x)).toEqual(['a', 'b', 'c', 'd']);
    expect(bottom.map(cell => cell.y)).toEqual([1, Number.NaN, 3, 2.5]);
  });
});

describe('anyChartToMaidr (scatter with a row with no position)', () => {
  const points = (missing: unknown, field: 'x' | 'value'): Array<Record<string, unknown>> => [
    { x: 1, value: 1 },
    field === 'x' ? { x: missing, value: 2 } : { x: 2, value: missing },
    { x: 3, value: 3 },
    { x: 4, value: 2.5 },
  ];
  const kept: ScatterPoint[] = [{ x: 1, y: 1 }, { x: 3, y: 3 }, { x: 4, y: 2.5 }];

  it.each(GAPS)('leaves out a row whose value is %p, and says so once', (missing) => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const layer = onlyLayer(chart('scatter', [series('marker', 'P', points(missing, 'value'))]));

    expect(layer.type).toBe(TraceType.SCATTER);
    expect(layer.data).toEqual(kept);
    const said = warn.mock.calls.map(call => String(call[0])).filter(text => text.includes('draws no point'));
    expect(said).toEqual([
      '[maidr/anychart] AnyChart draws no point for 1 of the 4 rows of series 0, whose value or x '
      + 'is missing or not a number. Leaving those rows out.',
    ]);
  });

  // `undefined` here is an `x` the iterator answered `null` for: one written
  // with no `x` at all is handed back as its index.
  it.each(GAPS)('leaves out a row whose x is %p on a measured x scale', (missing) => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});

    const layer = onlyLayer(chart('scatter', [series('marker', 'P', points(missing, 'x'), 'linear')]));

    expect(layer.data).toEqual(kept);
  });

  it('counts every row it leaves out in one warning', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

    onlyLayer(chart('scatter', [series('marker', 'P', [
      { x: 1, value: null },
      { x: 'x', value: 2 },
      { x: 3, value: 3 },
    ])]));

    const said = warn.mock.calls.map(call => String(call[0])).filter(text => text.includes('draws no point'));
    expect(said).toHaveLength(1);
    expect(said[0]).toContain('for 2 of the 3 rows of series 0');
  });

  it('keeps zero, negative and numeric-string positions, and says nothing', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const layer = onlyLayer(chart('scatter', [series('marker', 'P', [
      { x: 0, value: 0 },
      { x: '-1', value: -2 },
      { x: 2, value: '4.5' },
    ])]));

    expect(layer.data).toEqual([{ x: 0, y: 0 }, { x: -1, y: -2 }, { x: 2, y: 4.5 }]);
    expect(warn.mock.calls.filter(call => String(call[0]).includes('draws no point'))).toHaveLength(0);
  });

  it('keeps a bubble\'s category x on an ordinal scale, read as before', () => {
    // Each row carries a size: a bubble row with none draws no bubble and is
    // left out (#1926, see bubbleUndrawnRows.test.ts).
    const layer = onlyLayer(chart('column', [series('bubble', 'P', [
      { x: 'a', value: 1, size: 3 },
      { x: 'b', value: 2, size: 5 },
    ], 'ordinal')]));

    expect(layer.data).toEqual([{ x: 0, y: 1, z: 3 }, { x: 0, y: 2, z: 5 }]);
  });
});
