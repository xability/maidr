/**
 * Marks drawn from one value to another, and the marks beside them they belong
 * with: error bars, bands, gantt bars, waterfalls, candlesticks, slopes.
 */

import type { GanttData, MaidrLayer, WaterfallPoint } from '@type/grammar';
import { observablePlotToMaidr } from '@adapters/observable/converters';
import { describe, expect, it } from '@jest/globals';
import { TraceType } from '@type/grammar';
import { mountFixture } from './helpers';

function layersOf(key: string): MaidrLayer[] {
  return observablePlotToMaidr(mountFixture(key).element)?.subplots[0][0].layers ?? [];
}

function typesOf(key: string): TraceType[] {
  return layersOf(key).map(layer => layer.type);
}

describe('an interval and the value inside it', () => {
  it('reads a rule over each bar as that bar\'s error bar', () => {
    const [bar, errors] = layersOf('barErrors');

    expect(bar.type).toBe(TraceType.BAR);
    expect(errors.type).toBe(TraceType.ERROR_BAR);
    expect(errors.data).toEqual([
      { x: 'Mon', y: 120, yMin: 108, yMax: 132 },
      { x: 'Tue', y: 240, yMin: 216, yMax: 264 },
      { x: 'Wed', y: 180, yMin: 162, yMax: 198 },
    ]);
    expect(errors.selectors).toHaveLength(3);
  });

  it('gives a line the band drawn around it', () => {
    const layers = layersOf('bandAndLine');

    expect(layers.map(layer => layer.type)).toEqual([TraceType.LINE]);
    expect((layers[0].data as unknown[][])[0].slice(0, 2)).toEqual([
      { x: Date.UTC(2024, 0, 1), y: 10, yMin: 8, yMax: 13 },
      { x: Date.UTC(2024, 1, 1), y: 15, yMin: 13, yMax: 18 },
    ]);
  });
});

describe('bars that stand on no baseline', () => {
  it('are a gantt when each spans its own dates', () => {
    const [layer] = layersOf('dateGantt');

    expect(layer.type).toBe(TraceType.GANTT);
    expect(layer.data as GanttData).toEqual({
      unit: 'milliseconds',
      lanes: ['A', 'B'],
      points: [
        [{ x: 'A', start: Date.UTC(2024, 0, 1), end: Date.UTC(2024, 1, 1) }],
        [{ x: 'B', start: Date.UTC(2024, 1, 1), end: Date.UTC(2024, 3, 1) }],
      ],
    });
  });

  it('are a waterfall when each starts where the last one ended', () => {
    const [layer] = layersOf('chainedBars');

    expect(layer.type).toBe(TraceType.WATERFALL);
    expect((layer.data as WaterfallPoint[]).map(({ x, delta, end, kind }) => [x, delta, end, kind])).toEqual([
      ['A', 4, 4, 'increase'],
      ['B', 4, 8, 'increase'],
      ['C', -3, 5, 'decrease'],
      ['Net', 5, 5, 'total'],
    ]);
  });
});

describe('a thin rule and a thick one at each date', () => {
  it('are read as candlesticks', () => {
    const [layer, ...others] = layersOf('candles');

    expect(others).toEqual([]);
    expect(layer.type).toBe(TraceType.CANDLESTICK);
    expect((layer.data as unknown[]).slice(0, 2)).toEqual([
      { value: '2024-01-02', open: 10, high: 17, low: 6, close: 14, trend: 'Bull', volatility: 11 },
      { value: '2024-01-03', open: 11, high: 18, low: 7, close: 10, trend: 'Bear', volatility: 11 },
    ]);
  });
});

describe('marks along or without an axis of their own', () => {
  it('reads an area that runs up the page', () => {
    const [layer] = layersOf('verticalArea');

    expect(layer.type).toBe(TraceType.AREA);
    expect(layer.orientation).toBe('horz');
    expect((layer.data as { y: number }[][])[0].map(({ y }) => y)).toEqual([10, 15, 13, 11, 16, 14]);
  });

  it('reads links that share both their x as the lines of a slope chart', () => {
    const [layer] = layersOf('slopes');

    expect(layer.type).toBe(TraceType.LINE);
    expect(layer.data).toEqual([[{ x: 0, y: 1 }, { x: 1, y: 4 }], [{ x: 0, y: 3 }, { x: 1, y: 8 }]]);
  });

  it('names lines of one colour by the text at their ends', () => {
    const subplot = observablePlotToMaidr(mountFixture('lineEndLabels').element)?.subplots[0][0];

    expect(subplot?.layers.map(layer => layer.type)).toEqual([TraceType.LINE]);
    expect(subplot?.legend).toEqual(['North', 'South']);
  });

  it('reads the box of a chart that has no category', () => {
    expect(typesOf('loneBox')).toEqual([TraceType.BOX]);
    expect(layersOf('loneBox')[0].data).toEqual([
      { z: 'All', lowerOutliers: [], min: 1, q1: 2.75, q2: 4.5, q3: 6.25, max: 7, upperOutliers: [30] },
    ]);
  });
});
