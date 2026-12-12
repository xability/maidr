/**
 * A row with no value is a gap, not a reading of zero.
 *
 * Measured on AnyChart 8.13.0 in Chromium, `[['a', 1], ['b', null], ['c', 3],
 * ['d', 2.5]]`: a polar column draws three wedges and a column chart three
 * columns, a line, radar or marker series three markers. AnyChart draws
 * nothing for `b`. The adapter wrote `{ x: 'b', y: 0 }`, and the reader heard
 * "Y is 0" -- a real low reading that is not on the chart (#1905). A value of
 * `NaN` or a string that is not a number (`'x'`) draws nothing either; `NaN`
 * was already read as missing, `'x'` as 0.
 *
 * `LinePoint.y` spells a gap `null`, and `BarTrace` reads `null` and `NaN`
 * alike as missing (`toBarValue`). After the fix, measured with the built
 * bundles: "T is missing" on the polar column and the radar, "Y is missing"
 * on the column chart and the line, "X is missing" on the bar chart.
 */

import type { AnyChartInstance, AnyChartIterator, AnyChartSeries } from '@adapters/anychart/types';
import type { BarPoint, LinePoint, MaidrLayer } from '@type/grammar';
import { anyChartToMaidr } from '@adapters/anychart/converters';
import { describe, expect, it } from '@jest/globals';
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

/** The rows as the chart is written, `b` with the given value. */
function rowsWith(missing: unknown): Array<Record<string, unknown>> {
  return [
    { x: 'a', value: 1 },
    { x: 'b', value: missing },
    { x: 'c', value: 3 },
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
  } as unknown as AnyChartSeries;
}

function chart(chartType: string, one: AnyChartSeries): AnyChartInstance {
  return {
    title: () => 'T',
    container: () => '',
    getType: () => chartType,
    getSeriesCount: () => 1,
    getSeriesAt: (i: number) => (i === 0 ? one : null),
    xScale: () => ({ getType: () => 'ordinal', inverted: () => false }),
  } as unknown as AnyChartInstance;
}

function layerFor(chartType: string, seriesType: string, missing: unknown = null): MaidrLayer {
  return anyChartToMaidr(chart(chartType, series(seriesType, rowsWith(missing))))!.subplots[0][0].layers[0];
}

describe('anyChartToMaidr (a row with no value)', () => {
  it.each([
    ['polar', 'column', TraceType.POLAR_AREA],
    ['polar', 'line', TraceType.RADAR],
    ['radar', 'line', TraceType.RADAR],
    ['line', 'line', TraceType.LINE],
    ['area', 'area', TraceType.AREA],
  ])('reads a %s chart\'s %s row with a null value as a gap', (chartType, seriesType, traceType) => {
    const layer = layerFor(chartType, seriesType);

    expect(layer.type).toBe(traceType);
    expect(layer.data as LinePoint[][]).toEqual([[
      { x: 'a', y: 1 },
      { x: 'b', y: null },
      { x: 'c', y: 3 },
      { x: 'd', y: 2.5 },
    ]]);
  });

  it.each([undefined, Number.NaN, 'x'])(
    'reads a polar column row whose value is %p as a gap',
    (missing) => {
      const data = layerFor('polar', 'column', missing).data as LinePoint[][];

      expect(data[0][1]).toEqual({ x: 'b', y: null });
    },
  );

  it.each([
    ['column', 'column', TraceType.BAR],
    ['column', 'marker', TraceType.DOT],
  ])('reads a %s chart\'s %s row with a null value as a gap', (chartType, seriesType, traceType) => {
    const layer = layerFor(chartType, seriesType);

    expect(layer.type).toBe(traceType);
    const data = layer.data as BarPoint[];
    expect(data.map(point => point.x)).toEqual(['a', 'b', 'c', 'd']);
    expect(data.map(point => point.y)).toEqual([1, Number.NaN, 3, 2.5]);
    // The payload the chart is bound with carries the gap as `null`.
    expect(JSON.parse(JSON.stringify(data))[1]).toEqual({ x: 'b', y: null });
  });

  it('puts a bar chart\'s gap on its magnitude axis', () => {
    const data = layerFor('bar', 'bar').data as BarPoint[];

    const gap = data.find(point => point.y === 'b');
    expect(gap?.x).toBeNaN();
    expect(data.filter(point => Number.isNaN(point.x))).toHaveLength(1);
  });

  it('reads a column whose value is a string that is not a number as a gap', () => {
    const data = layerFor('column', 'column', 'x').data as BarPoint[];

    expect(data[1].y).toBeNaN();
  });

  it('keeps reading zero, negative and numeric-string values', () => {
    const rows = [{ x: 'a', value: 0 }, { x: 'b', value: -2 }, { x: 'c', value: '4.5' }];
    const one = chart('polar', series('column', rows));
    const column = chart('column', series('column', rows));

    expect(anyChartToMaidr(one)!.subplots[0][0].layers[0].data).toEqual([[
      { x: 'a', y: 0 },
      { x: 'b', y: -2 },
      { x: 'c', y: 4.5 },
    ]]);
    expect(anyChartToMaidr(column)!.subplots[0][0].layers[0].data).toEqual([
      { x: 'a', y: 0 },
      { x: 'b', y: -2 },
      { x: 'c', y: 4.5 },
    ]);
  });
});
