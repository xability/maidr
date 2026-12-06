/**
 * Where a d3 violin's outline is drawn at each of its KDE samples.
 *
 * `ViolinKdeTrace` outlines a sample only at the `svg_x`/`svg_y` it is sent
 * (`docs/VIOLIN_PLOT_SPEC.md`), and places the markers beside the violin's
 * path, in the path's own user units. The d3 binder sent none, so the
 * density layer announced every sample and outlined none.
 *
 * The coordinates are read off the path as drawn, not from the chart's
 * scales, which the binder is not given. `d3.area()` over n samples writes
 * one subpath of 2n vertices: the samples along one edge in order, then back
 * along the other edge, closed. With a curve that passes through its points
 * -- linear (the default), Catmull-Rom, monotone, natural -- each vertex is
 * where a sample is drawn. A curve that does not (basis, step) writes another
 * number of vertices, and any other path does not pair up edge to edge; both
 * are declined.
 */

import { Orientation } from '../../../type/grammar';

/** A point in the path's own user units. */
export interface OutlinePoint {
  readonly x: number;
  readonly y: number;
}

/**
 * How far apart, in user units, a sample's two edges may lie along the value
 * axis and still be one sample: d3 writes three decimals.
 */
const VALUE_TOLERANCE = 0.01;

/** Numbers each command d3-path writes takes; any other command is declined. */
const ARGUMENTS: Record<string, number> = { M: 2, L: 2, C: 6, Z: 0 };

/**
 * The endpoints of a path's commands, or null when it is not one subpath of
 * the absolute `M`, `L`, `C` and `Z` commands d3-path writes.
 *
 * @param d - The path's `d` attribute
 * @returns Its vertices in drawing order
 */
function endpoints(d: string): OutlinePoint[] | null {
  // A command is any letter but `e`, which is a number's exponent.
  const commands = d.trim().match(/[a-df-z][^a-df-z]*/gi) ?? [];
  const vertices: OutlinePoint[] = [];
  for (const [at, command] of commands.entries()) {
    const letter = command[0];
    const count = ARGUMENTS[letter];
    if (count === undefined || (letter === 'M') !== (at === 0)) {
      return null;
    }
    if (letter === 'Z') {
      if (at !== commands.length - 1) {
        return null;
      }
      continue;
    }
    const numbers = (command.slice(1).match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [])
      .map(Number);
    if (numbers.length !== count || numbers.some(n => !Number.isFinite(n))) {
      return null;
    }
    vertices.push({ x: numbers[count - 2], y: numbers[count - 1] });
  }
  return vertices;
}

/**
 * The two edges of a violin at each of its samples, in sample order, or null
 * when the path cannot be read so.
 *
 * Each pair is ordered by the coordinate across the value axis, smaller
 * first: left then right on a vertical violin, top then bottom on a
 * horizontal one.
 *
 * @param element - The violin's `<path>`
 * @param samples - How many KDE samples the violin's datum holds
 * @param orientation - Which way the violin stands; its value axis is y when
 *   vertical and x when horizontal
 * @returns One pair of points per sample, or null
 */
export function violinEdges(
  element: Element,
  samples: number,
  orientation: Orientation,
): [OutlinePoint, OutlinePoint][] | null {
  // The markers go beside the path, under its parent; a transform on the path
  // itself would not apply to them.
  if (samples === 0 || element.hasAttribute('transform')) {
    return null;
  }
  const vertices = endpoints(element.getAttribute('d') ?? '');
  if (vertices === null || vertices.length !== 2 * samples) {
    return null;
  }

  const value: keyof OutlinePoint = orientation === Orientation.HORIZONTAL ? 'x' : 'y';
  const across: keyof OutlinePoint = value === 'y' ? 'x' : 'y';
  const pairs: [OutlinePoint, OutlinePoint][] = [];
  for (let sample = 0; sample < samples; sample++) {
    const one = vertices[sample];
    const other = vertices[2 * samples - 1 - sample];
    if (Math.abs(one[value] - other[value]) > VALUE_TOLERANCE) {
      return null;
    }
    pairs.push(one[across] <= other[across] ? [one, other] : [other, one]);
  }
  return pairs;
}
