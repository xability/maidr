import type { ScatterPoint } from '../../type/grammar';

/**
 * The cluster a scatter point was put in, read from a value of the author's.
 *
 * @param value - What the chart holds for the point's cluster, if anything
 * @returns The point's `cluster`, to spread into it: empty unless the value is
 *   a finite number or a string that is not blank
 */
export function clusterOf(value: unknown): Pick<ScatterPoint, 'cluster'> {
  return Number.isFinite(value) || (typeof value === 'string' && value.trim() !== '')
    ? { cluster: value as string | number }
    : {};
}
