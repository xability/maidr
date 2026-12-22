import type { PlanePoint } from '@util/pointClusters';
import { describe, expect, it } from '@jest/globals';
import { pointClusters } from '@util/pointClusters';

/** The same sequence of numbers from 0 up to 1 every run. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

/** Clouds of a shape, each scaled to fill the plot as a chart's axes do. */
function clouds(count: number, size: number, shape: (random: () => number, bell: () => number, index: number) => [number, number]): PlanePoint[][] {
  const random = seeded(7);
  const bell = (): number => Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
  return Array.from({ length: count }, () => {
    const points = Array.from({ length: size }, (_, index) => shape(random, bell, index));
    const scale = (axis: 0 | 1): ((value: number) => number) => {
      const values = points.map(point => point[axis]);
      const min = Math.min(...values);
      const range = Math.max(...values) - min;
      return value => (value - min) / range;
    };
    const [x, y] = [scale(0), scale(1)];
    return points.map(point => ({ x: x(point[0]), y: y(point[1]) }));
  });
}

function shareSplit(found: PlanePoint[][]): number {
  return found.filter(points => pointClusters(points).length > 0).length / found.length;
}

/** Bell-shaped clumps `apart` standard deviations from one another in a row. */
function clumps(count: number, apart: number) {
  return (_: () => number, bell: () => number, index: number): [number, number] =>
    [(index % count) * apart + bell(), (index % count % 2) * apart + bell()];
}

describe('pointClusters', () => {
  it.each([
    ['evenly spread', (random: () => number) => [random(), random()], 0.02],
    ['bell-shaped', (_: () => number, bell: () => number) => [bell(), bell()], 0.02],
    ['skewed', (_: () => number, bell: () => number) => [Math.exp(bell()), Math.exp(bell())], 0.04],
    ['correlated', (_: () => number, bell: () => number) => {
      const x = bell();
      return [x, 0.9 * x + 0.3 * bell()];
    }, 0.04],
    ['on a curve', (_: () => number, bell: () => number) => {
      const x = bell();
      return [x, x * x + 0.3 * bell()];
    }, 0.06],
    ['rounded to a few values', (random: () => number) => [Math.round(random() * 6), Math.round(random() * 6)], 0],
    ['in columns', (random: () => number) => [Math.floor(random() * 3), random()], 0],
  ] as [string, Parameters<typeof clouds>[2], number][])('rarely splits a cloud that is %s', (_, shape, most) => {
    for (const size of [30, 60, 150]) {
      expect(shareSplit(clouds(100, size, shape))).toBeLessThanOrEqual(most);
    }
  });

  it('rarely splits points along a straight line, where gaps come by chance', () => {
    const line = (random: () => number, bell: () => number): [number, number] => {
      const x = random();
      return [x, x + 0.02 * bell()];
    };
    expect(shareSplit(clouds(100, 60, line))).toBeLessThanOrEqual(0.25);
    expect(shareSplit(clouds(100, 200, line))).toBeLessThanOrEqual(0.1);
  });

  it.each([2, 3, 4])('finds %i clumps with space between them', (count) => {
    for (const points of clouds(20, count * 50, clumps(count, 9))) {
      const found = pointClusters(points);
      expect(found).toHaveLength(count);
      for (const members of found) {
        expect(new Set(members.map(member => member % count)).size).toBe(1);
      }
    }
  });

  it('leaves a stray point out of every cluster', () => {
    const [points] = clouds(1, 101, (_, bell, index) =>
      index === 100 ? [5, 12] : [(index % 2) * 10 + bell(), bell()]);
    const found = pointClusters(points);
    expect(found).toHaveLength(2);
    expect(found.flat()).not.toContain(100);
  });

  it('gives nearly every point of a large cloud its cluster', () => {
    const [points] = clouds(1, 20_000, clumps(3, 12));
    const found = pointClusters(points);
    expect(found).toHaveLength(3);
    expect(found.flat().length).toBeGreaterThan(19_000);
    expect(new Set(found.flat()).size).toBe(found.flat().length);
  });

  it.each([0, 1, 15])('finds none among %i points', (size) => {
    expect(pointClusters(Array.from({ length: size }, (_, index) => ({ x: index % 2, y: 0 })))).toEqual([]);
  });

  it('finds none where every point is in one place', () => {
    expect(pointClusters(Array.from({ length: 40 }, () => ({ x: 0, y: 0 })))).toEqual([]);
  });
});
