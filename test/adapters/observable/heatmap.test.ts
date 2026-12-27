/**
 * Grids of coloured rects: `cell`, `cellX`, and a `rect` binned on both axes.
 *
 * The value of each is only in its colour, so these are the tests of reading a
 * number back out of one, and of refusing to where the colour does not hold it.
 */

import type { PlotScale } from '@adapters/observable/types';
import type { HeatmapData, MaidrLayer } from '@type/grammar';
import type { MountedFixture } from './helpers';
import { colorReader } from '@adapters/observable/color';
import { observablePlotToMaidr } from '@adapters/observable/converters';
import { describe, expect, it } from '@jest/globals';
import { TraceType } from '@type/grammar';
import { mountFixture } from './helpers';

const VALUES = [[10, 15, 20], [13, 18.4, null]];

function read(key: string): MountedFixture & { layers: MaidrLayer[] } {
  const mounted = mountFixture(key);
  return { ...mounted, layers: observablePlotToMaidr(mounted.element)?.subplots[0][0].layers ?? [] };
}

describe('a cell mark shaded by a number', () => {
  it('is read as a heatmap, with a cell nothing was drawn at missing', () => {
    const { layers } = read('cellGrid');

    expect(layers.map(layer => layer.type)).toEqual([TraceType.HEATMAP]);
    expect(layers[0].data).toEqual({ x: ['Q1', 'Q2', 'Q3'], y: ['A', 'B'], points: VALUES });
  });

  it('points at each cell, bottom row first', () => {
    const { document, layers } = read('cellGrid');
    const fills = (layers[0].selectors as (string | null)[][]).map(row =>
      row.map(selector => selector === null ? null : document.querySelector(selector)?.getAttribute('y')));

    expect(fills).toEqual([['99', '99', null], ['28', '28', '28']]);
  });

  it('names the only row of a chart that has no axis for it', () => {
    expect(read('cellRow').layers[0].data)
      .toEqual({ x: ['0', '1', '2', '3', '4'], y: ['All'], points: [[0, 1, 4, 9, 16]] });
  });

  it('takes text on the cells as their values and not as a second layer', () => {
    const { layers } = read('cellNumbers');

    expect(layers.map(layer => layer.type)).toEqual([TraceType.HEATMAP]);
    expect((layers[0].data as HeatmapData).points).toEqual(VALUES);
  });

  it('is not read when its colours stand for categories or for classes', () => {
    expect(read('cellCategories').layers).toEqual([]);
    expect(read('cellThresholds').layers).toEqual([]);
  });

  it('is read from classes of colour when each title states the value', () => {
    expect((read('cellThresholdTitles').layers[0].data as HeatmapData).points).toEqual(VALUES);
  });
});

describe('a rect binned on both axes', () => {
  it('is read as a heatmap over its bins', () => {
    // Every row of this one starts at zero, as the bars of a histogram lying on
    // its side do, and it was read as one: seven bars of the same length.
    const { layers } = read('binnedRects');

    expect(layers.map(layer => layer.type)).toEqual([TraceType.HEATMAP]);
    const data = layers[0].data as HeatmapData;
    expect(data.xEdges).toEqual([0, 5, 10, 15, 20]);
    expect(data.points).toEqual([
      [1, 1, 1, 1],
      [null, null, null, null],
      [1, null, 2, null],
      [2, null, null, null],
    ]);
  });
});

describe('reading a number from a colour', () => {
  const grey = (type: string, domain: number[], at: (value: number) => number): PlotScale => ({
    type,
    domain,
    apply: (value: unknown) => {
      const level = Math.round(255 * at(Number(value)));
      return `rgb(${level}, ${level}, ${level})`;
    },
  });
  const linear = grey('linear', [0, 1000], value => value / 1000);

  it('gives the roundest number drawn in that colour', () => {
    // One of 256 greys covers about four units of a domain of a thousand.
    expect(colorReader(linear)?.(String(linear.apply?.(500)))).toBe(500);
    expect(colorReader(linear)?.(String(linear.apply?.(501.7)))).toBeCloseTo(501.7, -1);
  });

  it('gives the ends of the domain exactly', () => {
    const uneven = grey('linear', [3.17, 96.2], value => (value - 3.17) / 93.03);

    expect(colorReader(uneven)?.('rgb(0, 0, 0)')).toBe(3.17);
    expect(colorReader(uneven)?.('#ffffff')).toBe(96.2);
  });

  it('prefers a number the mark writes, when the colour agrees with it', () => {
    const color = String(linear.apply?.(501.7));

    expect(colorReader(linear)?.(color, 'Ohio: 501.7')).toBe(501.7);
    expect(colorReader(linear)?.(color, 'Ohio, since 1803')).not.toBe(1803);
  });

  it('refuses a colour that stands for too much of the scale', () => {
    const steps = grey('linear', [0, 100], value => Math.round(value / 20) / 5);
    const cyclical = grey('linear', [0, 100], value => Math.abs(value - 50) / 50);

    expect(colorReader(steps)?.(String(steps.apply?.(40)))).toBeNull();
    expect(colorReader(cyclical)?.(String(cyclical.apply?.(30)))).toBeNull();
  });

  it('refuses a colour the scale does not draw', () => {
    expect(colorReader(linear)?.('rgb(255, 0, 0)')).toBeNull();
  });
});
