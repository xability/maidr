/** A place where a series stops rising and falls, or the reverse. */
export interface TurningPoint {
  /** Its index in the series. */
  readonly index: number;
  readonly kind: 'peak' | 'trough';
}

/**
 * The least a series has to move, as a share of its own range, for the place
 * it turned to count. Smaller wiggles are passed over.
 */
const SMALLEST_SWING = 0.1;

/**
 * The most turning points kept, as a share of the series' length. A noisy
 * series turns every few points even at {@link SMALLEST_SWING}, and stepping
 * through those would be no shorter than walking it, so there the swing asked
 * for is doubled until what is left is worth stepping through.
 */
const LARGEST_SHARE = 1 / 3;

/**
 * The peaks and troughs that shape a series, ignoring its small wiggles.
 *
 * A turn counts once the series has moved away from it, on both sides, by
 * {@link SMALLEST_SWING} of its range. The two ends are not turns. A flat top
 * is its first point, and a gap is passed over.
 *
 * @param values - The series, with NaN where nothing was measured
 * @returns The turning points in order, peaks and troughs alternating
 */
export function findTurningPoints(values: readonly number[]): TurningPoint[] {
  const measured = values.flatMap((value, index) =>
    Number.isFinite(value) ? [{ value, index }] : []);
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const { value } of measured) {
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  if (!(max > min)) {
    return [];
  }

  for (let share = SMALLEST_SWING; share <= 1; share *= 2) {
    const turns = turnsOver(measured, share * (max - min));
    if (turns.length <= measured.length * LARGEST_SHARE) {
      return turns;
    }
  }
  return [];
}

/**
 * The turns with a swing of at least `swing` on both sides.
 *
 * @param points - The measured points
 * @param swing - How far the series has to move away from a turn
 * @returns The turns in order
 */
function turnsOver(
  points: readonly { value: number; index: number }[],
  swing: number,
): TurningPoint[] {
  const turns: TurningPoint[] = [];
  let heading: 'up' | 'down' | null = null;
  let highest = points[0];
  let lowest = points[0];
  for (const point of points) {
    if (point.value > highest.value) {
      highest = point;
    }
    if (point.value < lowest.value) {
      lowest = point;
    }
    if (heading !== 'down' && highest.value - point.value >= swing) {
      // Falling from the very start is a heading, not a peak.
      if (heading === 'up') {
        turns.push({ index: highest.index, kind: 'peak' });
      }
      heading = 'down';
      lowest = point;
    } else if (heading !== 'up' && point.value - lowest.value >= swing) {
      if (heading === 'down') {
        turns.push({ index: lowest.index, kind: 'trough' });
      }
      heading = 'up';
      highest = point;
    }
  }
  return turns;
}
