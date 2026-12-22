import { describe, expect, test } from '@jest/globals';
import { findTurningPoints } from '@util/turningPoints';

/**
 * Pads a shape with a long climb, so a few turns are not a large share of it.
 * @param values - The shape, starting at zero
 * @returns The climb and then the shape
 */
function after(values: number[]): number[] {
  return [...Array.from({ length: 40 }, (_, i) => -100 + i * 2.5), ...values];
}

describe('findTurningPoints', () => {
  test('finds nothing in an empty, flat, unmeasured or one-way series', () => {
    expect(findTurningPoints([])).toEqual([]);
    expect(findTurningPoints([3, 3, 3])).toEqual([]);
    expect(findTurningPoints([Number.NaN, Number.NaN])).toEqual([]);
    expect(findTurningPoints(after([]))).toEqual([]);
  });

  test('takes the first point of a flat top and passes over gaps', () => {
    expect(findTurningPoints(after([10, 50, 50, Number.NaN, 0]))).toEqual([{ index: 41, kind: 'peak' }]);
  });

  test('does not call a small rise before a long fall a peak', () => {
    const fall = Array.from({ length: 30 }, (_, i) => 101 - i * 3);
    expect(findTurningPoints([100, 101, ...fall])).toEqual([]);
  });

  test('finds a dip that comes round every week', () => {
    const weekly = Array.from({ length: 70 }, (_, i) => (i % 7 === 6 ? 10 : 50));
    expect(findTurningPoints(weekly).filter(turn => turn.kind === 'trough').map(turn => turn.index))
      .toEqual([6, 13, 20, 27, 34, 41, 48, 55, 62]);
  });

  test('keeps few enough turns on a noisy series to be worth stepping through', () => {
    // A slow wave under a wiggle a third its size.
    const noisy = Array.from({ length: 200 }, (_, i) =>
      Math.sin(i / 25) * 10 + (i % 2 === 0 ? 3 : -3));
    const turns = findTurningPoints(noisy);
    expect(turns.length).toBeGreaterThan(0);
    expect(turns.length).toBeLessThanOrEqual(200 / 3);
  });
});
