/**
 * Which way an edge's arrows point, read from how it was drawn.
 *
 * An edge's title says how the source wrote it, `a->b`, not how it is drawn:
 * `dir=back` draws the arrow at `a`, `dir=both` one at each end and
 * `dir=none` none. Authors reach for these all the time -- `dir=back` is how
 * a node is placed above the one that leads to it -- and the arrow is what a
 * sighted reader follows.
 *
 * Graphviz draws an edge as one path from its tail to its head, or one per
 * colour of a colour list, followed by the shapes of its arrowheads.
 */

import type { Point } from './geometry';
import { distanceBetween, distanceTo, pointsOf, shapeBounds } from './geometry';

/** One end of a drawn edge. */
export interface EdgeEnd {
  /** Where the edge stops, arrowhead included. */
  tip: Point;
  /** Whether an arrowhead of any shape is drawn there. */
  marked: boolean;
  /**
   * Whether that shape points: a triangle or a vee, and not a crow's foot, a
   * dot, a diamond, a box or a tee, which say something about the end and
   * nothing about direction.
   */
  pointing: boolean;
}

/** Both ends of a drawn edge. */
export interface EdgeEnds {
  tail: EdgeEnd;
  head: EdgeEnd;
}

/**
 * How near its line's end an arrowhead starts, in points. Graphviz stops the
 * line where the arrowhead begins, or a pen's width into it.
 */
const TOUCHING = 3;

/** A corner of a shape, against the line it is drawn on the end of. */
interface Placed {
  corner: Point;
  /** How far beyond the line's end it is, the way the line runs. */
  along: number;
  /** How far to either side. */
  off: number;
}

/**
 * Places a shape's corners against the end of a line.
 *
 * @param shape - The shape
 * @param at - Where the line ends
 * @param before - A point it passes on the way there
 * @returns The corners
 */
function place(shape: Element, at: Point, before: Point): Placed[] {
  const run = distanceBetween(before, at) || 1;
  const [ux, uy] = [(at[0] - before[0]) / run, (at[1] - before[1]) / run];
  return pointsOf(shape).map((corner) => {
    const [dx, dy] = [corner[0] - at[0], corner[1] - at[1]];
    return { corner, along: dx * ux + dy * uy, off: Math.abs(dx * uy - dy * ux) };
  });
}

/**
 * Whether a shape narrows to a tip the way its line runs.
 *
 * A triangle and a vee are widest where they start and narrow at the far
 * side. A diamond is widest halfway, and a crow's foot, a box, a tee and an
 * inverted triangle at the far side.
 *
 * @param corners - The shape's corners
 * @returns Whether it points
 */
function points(corners: Placed[]): boolean {
  const alongs = corners.map(({ along }) => along);
  const [near, far] = [Math.min(...alongs), Math.max(...alongs)];
  const split = near + 0.4 * (far - near);
  const widest = (part: Placed[]): number => Math.max(0, ...part.map(({ off }) => off));
  return widest(corners.filter(({ along }) => along >= split)) < 0.6 * widest(corners.filter(({ along }) => along < split));
}

/**
 * Reads one end of an edge.
 *
 * @param line - The line's points, from this end
 * @param shapes - The shapes drawn nearer this end than the other
 * @returns The end
 */
function endAt(line: Point[], shapes: Element[]): EdgeEnd {
  const [at] = line;
  // The controls of a straight run may sit on its end.
  const before = line.find(point => distanceBetween(at, point) > 0.5) ?? line.at(-1)!;
  const end: EdgeEnd = { tip: at, marked: false, pointing: false };
  let reach = 0;
  for (const shape of shapes) {
    const box = shapeBounds(shape);
    if (box === null || distanceTo(box, at) > TOUCHING) {
      continue;
    }
    const corners = place(shape, at, before);
    end.marked = true;
    end.pointing ||= shape.localName === 'polygon' && points(corners);
    for (const { corner, along } of corners) {
      if (along > reach) {
        reach = along;
        end.tip = corner;
      }
    }
  }
  return end;
}

/**
 * Reads the two ends of a drawn edge.
 *
 * @param edge - The edge's group
 * @returns Its ends, or null when it is drawn as no line -- `style=tapered`
 *   draws a wedge, narrowing from its tail to its head
 */
export function edgeEnds(edge: Element): EdgeEnds | null {
  const shapes = [...edge.querySelectorAll('path, polygon, polyline, ellipse')];
  const lineCount = shapes.findIndex(shape => shape.localName !== 'path');
  const lines = shapes.slice(0, lineCount < 0 ? shapes.length : lineCount).map(pointsOf).filter(line => line.length > 0);
  if (lines.length === 0) {
    return null;
  }
  const outgoing = lines[0];
  const arriving = [...lines.at(-1)!].reverse();
  const [start] = outgoing;
  const [stop] = arriving;
  const heads = shapes.slice(lines.length);
  const atStart = (shape: Element): boolean => {
    const box = shapeBounds(shape);
    if (box === null) {
      return false;
    }
    const [toStart, toStop] = [distanceTo(box, start), distanceTo(box, stop)];
    if (toStart > TOUCHING || toStop > TOUCHING) {
      return toStart < toStop;
    }
    // An arrowhead longer than its line touches both ends: it is drawn at
    // the one it points to, or else reaches farthest beyond.
    const [back, forward] = [place(shape, start, stop), place(shape, stop, start)];
    const beyond = (corners: Placed[]): number => Math.max(...corners.map(({ along }) => along));
    return points(back) !== points(forward) ? points(back) : beyond(back) > beyond(forward);
  };
  return {
    tail: endAt(outgoing, heads.filter(atStart)),
    head: endAt(arriving, heads.filter(shape => !atStart(shape))),
  };
}
