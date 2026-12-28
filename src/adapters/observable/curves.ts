/**
 * Finds the samples behind a curve that does not simply run through them.
 *
 * Plot writes a curve as cubic Béziers. Most curves end each one on a sample,
 * so the samples are the path's vertices. A B-spline (`basis` and its open and
 * closed forms) only runs *near* its samples, yet it is computed from them by
 * a fixed rule that can be undone: the segment between samples `a` and `b` has
 * its control points at `(2a + b) / 3` and `(a + 2b) / 3`, so `a = 2c1 - c2`
 * and `b = 2c2 - c1`. Each sample comes back twice, from the segments on
 * either side of it, and a path whose two answers differ is no B-spline and is
 * refused.
 *
 * `bundle` draws the same shape after pulling every sample towards a straight
 * line, by a strength the path does not record, so it cannot be told from
 * `basis` and is read as one.
 */

/** A point in pixels. */
interface Point {
  x: number;
  y: number;
}

/** One drawing command of a path that moves, draws a line or draws a cubic. */
interface PathCommand {
  /** `M`, `L` or `C`. */
  type: string;
  /** Where the command ends. */
  end: Point;
  /** A cubic's control points. */
  controls?: [Point, Point];
}

/** Samples read back from a curve. */
interface CurveSamples {
  samples: Point[];
  /** How far a sample may be off, in quanta of the path's coordinates. */
  spread: number;
}

/** How far the two readings of one sample may be apart, in quanta. */
const AGREEMENT = 8;

/**
 * Splits path data into its commands.
 *
 * @param d - The path data, in the absolute commands Plot writes.
 * @returns The commands, in drawing order.
 */
export function pathCommands(d: string): PathCommand[] {
  return (d.match(/[MLC][^MLCZ]*/g) ?? []).flatMap((command) => {
    const numbers = (command.slice(1).match(/-?\d*\.?\d+(?:e[+-]?\d+)?/gi) ?? []).map(Number);
    const points: Point[] = [];
    for (let index = 0; index + 1 < numbers.length; index += 2)
      points.push({ x: numbers[index], y: numbers[index + 1] });
    const end = points[points.length - 1];
    if (!end)
      return [];
    return [{
      type: command[0],
      end,
      ...(command[0] === 'C' && points.length === 3 ? { controls: [points[0], points[1]] } : {}),
    }];
  });
}

/**
 * Reads the samples of a curve whose vertices are not its samples.
 *
 * @param commands   - The commands of one unbroken stretch, or of one edge of
 *                     an area.
 * @param expected   - How many samples it was drawn from, when Plot says.
 * @param pixelError - Half the quantum the coordinates were written at.
 * @returns The samples, or `null` when the curve is none of those known.
 */
export function curveSamples(
  commands: readonly PathCommand[],
  expected: number | null,
  pixelError: number,
): CurveSamples | null {
  const cubics = commands.filter(command => command.controls);
  if (cubics.length === 0)
    return null;

  const spline = splineSamples(commands, cubics, expected, pixelError);
  if (spline)
    return spline;
  if (expected === null || cubics.length !== commands.length - 1)
    return null;

  const vertices = commands.map(command => command.end);
  // `cardinal-closed` and `catmull-rom-closed` start on the second sample and
  // come back to it.
  const [first, last] = [vertices[0], vertices[vertices.length - 1]];
  if (vertices.length === expected + 1 && first.x === last.x && first.y === last.y)
    return { samples: [vertices[expected - 1], ...vertices.slice(0, expected - 1)], spread: 1 };
  // `cardinal-open` and `catmull-rom-open` leave the first and last sample
  // undrawn; what is read is what is drawn.
  return vertices.length === expected - 2 ? { samples: vertices, spread: 1 } : null;
}

/** Reads a B-spline's samples; see {@link curveSamples}. */
function splineSamples(
  commands: readonly PathCommand[],
  cubics: readonly PathCommand[],
  expected: number | null,
  pixelError: number,
): CurveSamples | null {
  const tolerance = pixelError * AGREEMENT;
  const agree = (a: Point, b: Point): boolean =>
    Math.abs(a.x - b.x) <= tolerance && Math.abs(a.y - b.y) <= tolerance;
  const middle = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

  /** The samples each cubic runs between. */
  const spans = cubics.flatMap(({ controls }) => controls
    ? [{
        from: { x: 2 * controls[0].x - controls[1].x, y: 2 * controls[0].y - controls[1].y },
        to: { x: 2 * controls[1].x - controls[0].x, y: 2 * controls[1].y - controls[0].y },
      }]
    : []);
  if (spans.some((span, index) => index > 0 && !agree(spans[index - 1].to, span.from)))
    return null;
  const inner = [
    ...spans.map((span, index) => index === 0 ? span.from : middle(spans[index - 1].to, span.from)),
    spans[spans.length - 1].to,
  ];
  // A B-spline crosses from one cubic to the next at a fixed blend of the three
  // samples around the crossing.
  const blends = cubics.slice(0, -1).every((cubic, index) => {
    const [a, b, c] = inner.slice(index, index + 3);
    return agree(cubic.end, { x: (a.x + 4 * b.x + c.x) / 6, y: (a.y + 4 * b.y + c.y) / 6 });
  });
  if (!blends)
    return null;

  // `basis` runs straight from its first sample into the spline and straight
  // out of it to its last, and both are drawn exactly.
  const [start, end] = [commands[0].end, commands[commands.length - 1].end];
  if (cubics.length === commands.length - 3 && commands[1].type === 'L' && commands[commands.length - 1].type === 'L') {
    if (!agree(start, inner[0]) || !agree(end, inner[inner.length - 1]))
      return null;
    return expected === null || inner.length === expected
      ? { samples: [start, ...inner.slice(1, -1), end], spread: 3 }
      : null;
  }
  if (expected === null || cubics.length !== commands.length - 1)
    return null;

  // `basis-closed` starts between the second and third sample and comes round
  // to it, so the first sample is the last but one it reaches.
  if (cubics.length === expected && agree(inner[0], inner[expected]))
    return { samples: [inner[expected - 1], ...inner.slice(0, expected - 1)], spread: 3 };

  // `basis-open` leaves the first and last sample out, but where it starts and
  // stops is a blend that holds them.
  if (cubics.length === expected - 3) {
    const beyond = (at: Point, near: Point, next: Point): Point =>
      ({ x: 6 * at.x - 4 * near.x - next.x, y: 6 * at.y - 4 * near.y - next.y });
    const last = inner.length - 1;
    return {
      samples: [beyond(start, inner[0], inner[1]), ...inner, beyond(end, inner[last], inner[last - 1])],
      spread: 21,
    };
  }
  return null;
}
