/**
 * Marks drawn over a surface: shaded regions, dots on a map, and contours.
 */

import type { ContourPoint, MaidrLayer } from '@type/grammar';
import { observablePlotToMaidr } from '@adapters/observable/converters';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { TraceType } from '@type/grammar';
import { mountFixture } from './helpers';

const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

afterEach(() => {
  warn.mockClear();
});

function layersOf(element: Element): MaidrLayer[] {
  return observablePlotToMaidr(element)?.subplots[0][0].layers ?? [];
}

describe('a geo mark shaded by a number', () => {
  it('is read as a choropleth, each region at its middle', () => {
    const layers = layersOf(mountFixture('regions').element);

    expect(layers.map(layer => layer.type)).toEqual([TraceType.CHOROPLETH]);
    expect(layers[0].data).toEqual([
      { x: 'aa', y: 1, lon: 5, lat: 5 },
      { x: 'bb', y: 4, lon: 15, lat: 5 },
      { x: 'cc', y: 7, lon: 25, lat: 5 },
    ]);
  });

  it('takes the value a tooltip repeats off the name', () => {
    const { element } = mountFixture('regions');
    const [first, second] = element.querySelectorAll('title');
    first.textContent = 'Ohio: 1';
    second.textContent = 'New York\n4 people';

    expect((layersOf(element)[0].data as { x: string }[]).map(({ x }) => x)).toEqual(['Ohio', 'New York', 'cc']);
  });

  it('names a region without a title by where it is', () => {
    const { element } = mountFixture('regions');
    element.querySelectorAll('title').forEach(title => title.remove());

    expect((layersOf(element)[0].data as { x: string }[]).map(({ x }) => x))
      .toEqual(['Region at 5.0°N, 5.0°E', 'Region at 5.0°N, 15.0°E', 'Region at 5.0°N, 25.0°E']);
  });
});

describe('dots on a map', () => {
  it('are read at the longitude and latitude they were given', () => {
    const [layer] = layersOf(mountFixture('mappedDots').element);

    expect(layer.type).toBe(TraceType.SCATTER);
    expect(layer.axes).toEqual({ x: { label: 'Longitude' }, y: { label: 'Latitude' } });
    expect(layer.data).toEqual([{ x: 5, y: 2 }, { x: 25, y: 8 }]);
  });
});

describe('filled contours', () => {
  it('are read as curves that each hold their level', () => {
    // The field is x + y, so every point says whether its level is right.
    const [layer] = layersOf(mountFixture('filledContour').element);
    const curves = layer.data as ContourPoint[][];

    expect(layer.type).toBe(TraceType.CONTOUR);
    expect(curves.map(([{ level }]) => level)).toEqual([2, 4, 6, 8]);
    for (const { x, y, level } of curves.flat())
      expect(Math.abs(Number(x) + Number(y) - Number(level))).toBeLessThanOrEqual(0.3);
  });

  it('say where each point is drawn, as a curve is only part of its path', () => {
    const { element, document } = mountFixture('filledContour');
    const [layer] = layersOf(element);
    const [[first]] = layer.data as ContourPoint[][];
    const selectors = layer.selectors as string[];

    expect(selectors).toHaveLength(4);
    expect(document.querySelector(selectors[0])?.getAttribute('d')).toContain(`${first.svg_x},${first.svg_y}`);
  });
});

describe('a map whose projection Plot does not give', () => {
  // Before 0.6.17, the version Quarto carries.
  it('places its dots by how far across and up the map they are', () => {
    const { element } = mountFixture('mappedDots');
    const scale = (element as Element & { scale: (name: string) => unknown }).scale;
    Object.defineProperty(element, 'scale', {
      value: (name: string) => name === 'projection' ? undefined : scale(name),
    });
    const [layer] = layersOf(element);

    expect(layer.type).toBe(TraceType.SCATTER);
    expect(layer.axes).toMatchObject({ x: { label: 'Across the map (%)' }, y: { label: 'Up the map (%)' } });
    for (const { x, y } of layer.data as { x: number; y: number }[]) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(100);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(100);
    }
  });
});

describe('a density drawn in one colour', () => {
  it('numbers its levels from the lowest', () => {
    const [layer] = layersOf(mountFixture('densityLines').element);

    expect(layer.type).toBe(TraceType.CONTOUR);
    expect(layer.axes?.z).toEqual({ label: 'Level' });
    const levels = [...new Set((layer.data as ContourPoint[][]).map(([point]) => point.level))];
    expect(levels).toEqual(levels.map((_, index) => index + 1));
    expect(levels.length).toBeGreaterThan(1);
  });
});
