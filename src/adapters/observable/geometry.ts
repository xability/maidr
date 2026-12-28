/**
 * Reads what an Observable Plot mark was drawn at: its place, its colour, its
 * name, and the samples a path passes through.
 */

import type { StepDirection } from '@type/grammar';
import type { PlotScale } from './types';
import { curveSamples, pathCommands } from './curves';
import { cleanToGeometry, dataError, isTemporal, snapTime, valueAtPixel } from './scales';

/** Reads a numeric attribute, or `null` when it is absent or not a number. */
export function attributeNumber(element: Element, name: string): number | null {
  const raw = element.getAttribute(name);
  if (raw === null)
    return null;
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

/** The colour a mark was drawn in, whichever channel carries it. */
export function strokeOrFill(element: Element): string | null {
  return element.getAttribute('fill')
    ?? element.getAttribute('stroke')
    ?? element.parentElement?.getAttribute('fill')
    ?? element.parentElement?.getAttribute('stroke')
    ?? null;
}

/**
 * The `translate(x, y)` a mark was placed by, when it carries one.
 *
 * @param element - The mark.
 * @returns Its centre in pixels, or `null` when it is not translated.
 */
export function translateOf(element: Element): { x: number; y: number } | null {
  const written = element.getAttribute('transform') ?? '';
  const match = /translate\(\s*(-?[\d.]+)[\s,]+(-?[\d.]+)\s*\)/.exec(written);
  if (!match)
    return null;
  const x = Number.parseFloat(match[1]);
  const y = Number.parseFloat(match[2]);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

/** A parsed line or area path: where it goes, and how precisely it says so. */
export interface ParsedPath {
  /**
   * Which way a staircase's risers go, when the path drew one.
   *
   * Absent on an ordinary curve, whose samples are simply its vertices.
   */
  stepDirection?: StepDirection;
  /** The path's vertices, in drawing order. */
  vertices: { x: number; y: number }[];
  /**
   * An area band's lower edge, aligned with {@link vertices}.
   *
   * Absent for a line, which has no band.
   */
  lower?: { x: number; y: number }[];
  /** Half the pixel quantum the coordinates were rounded to. */
  pixelError: number;
  /** Where samples are missing: after which vertex, and how many. */
  gaps: { after: number; count: number }[];
}

/** The datum indices Plot binds to a path, `-1` for each missing sample. */
export function datumIndices(element: Element): number[] | null {
  const data = (element as Element & { __data__?: unknown }).__data__;
  return Array.isArray(data) ? data : null;
}

/**
 * Reads where a path goes, and how precisely it says so.
 *
 * Just the geometry: no comparison against the datum indices bound to the
 * element, because what those mean depends on the mark. On a line they are its
 * samples, so a mismatch says the curve does not pass through them. On a
 * regression fit they are the *observations the fit was computed from*, and
 * the path is the fitted line through them — two vertices for any number of
 * observations — so the same comparison would refuse every fit ever drawn.
 *
 * @param element - The `<path>`.
 * @returns Its vertices, their rounding quantum, and how many subpaths it was
 *          drawn in, or `null` when it has no vertices.
 */
export function readPathGeometry(
  element: Element,
): { vertices: { x: number; y: number }[]; pixelError: number; subpaths: number } | null {
  return readPathData(element.getAttribute('d') ?? '');
}

/**
 * Reads where path data goes, and how precisely it says so.
 *
 * @param d - The path data.
 * @returns As {@link readPathGeometry}.
 */
export function readPathData(
  d: string,
): { vertices: { x: number; y: number }[]; pixelError: number; subpaths: number } | null {
  const vertices: { x: number; y: number }[] = [];
  let decimals = 0;
  // Each drawing command ends at a coordinate pair; for M and L that pair is
  // the whole command, and for C it is the last of three.
  const commands = d.match(/[MLC][^MLCZ]*/gi) ?? [];
  // Every `M` starts a subpath, and a mark drawn in more than one was broken
  // somewhere. Counted here rather than at the caller so it comes from the
  // same tokenisation as the vertices it describes.
  let subpaths = 0;
  for (const command of commands) {
    if (command[0].toUpperCase() === 'M')
      subpaths++;
    const written = command.slice(1).match(/-?\d*\.?\d+(?:e[+-]?\d+)?/gi) ?? [];
    const numbers = written.map(Number.parseFloat);
    if (numbers.length < 2)
      continue;
    for (const text of written)
      decimals = Math.max(decimals, (text.split('.')[1] ?? '').length);
    const x = numbers[numbers.length - 2];
    const y = numbers[numbers.length - 1];
    if (Number.isFinite(x) && Number.isFinite(y))
      vertices.push({ x, y });
  }
  if (vertices.length === 0)
    return null;

  // Half the smallest step the coordinates were written at: the most the
  // serializer can have moved a point when it rounded it.
  return { vertices, pixelError: 0.5 * 10 ** -decimals, subpaths };
}

/**
 * Parses the vertices of a line or area path.
 *
 * Plot draws a line through a curve, and only an interpolating curve passes
 * through its data points. `curveBasis` and friends draw a smoothed path whose
 * command endpoints are not the data, and {@link curveSamples} works the data
 * back out of it. Plot binds the datum indices to the path element, which gives
 * the count the parse has to match: when nothing matches it, the mark is
 * skipped rather than announced wrongly.
 *
 * An area path is a closed loop — the series, then the baseline back — so only
 * its first half is data.
 *
 * @param element   - The `<path>`.
 * @param isArea    - Whether the path closes back along a baseline.
 * @param onItsSide - Whether the series runs up the page, as `areaX` draws it.
 *                    The vertices come back with x and y swapped.
 * @returns The vertices, or `null` when they are not the data points.
 */
export function parsePathVertices(
  element: Element,
  isArea: boolean,
  onItsSide = false,
): ParsedPath | null {
  const d = element.getAttribute('d') ?? '';
  const samples = datumIndices(element);
  if (samples === null)
    return parseRun(d, null, isArea, onItsSide);

  // Each stretch between missing samples is a subpath of its own, holding that
  // stretch's samples and nothing else. Read whole, the pieces' opening moves
  // and corners are taken for samples, and can match the count by coincidence
  // (#1079); read one by one, each is a line without a gap.
  const runs: number[] = [];
  const gaps: { after: number; count: number }[] = [];
  let missing = 0;
  let drawn = 0;
  for (const sample of samples) {
    if (sample === -1) {
      missing++;
      continue;
    }
    if (drawn === 0 || missing > 0) {
      if (drawn > 0)
        gaps.push({ after: drawn - 1, count: missing });
      runs.push(0);
    }
    missing = 0;
    runs[runs.length - 1]++;
    drawn++;
  }

  const pieces = d.split(/(?=M)/i).filter(piece => piece.trim() !== '');
  if (runs.length !== pieces.length)
    return null;
  const parsed: ParsedPath[] = [];
  for (const [index, piece] of pieces.entries()) {
    const run = parseRun(piece, runs[index], isArea, onItsSide);
    if (run === null)
      return null;
    parsed.push(run);
  }
  if (parsed.length === 0)
    return null;
  // A run of one sample has no corner to say which way it steps.
  const stepDirection = parsed.find(run => run.stepDirection !== undefined)?.stepDirection;
  if (stepDirection !== undefined
    && parsed.some((run, index) => run.stepDirection !== stepDirection && runs[index] > 1)) {
    return null;
  }
  return {
    vertices: parsed.flatMap(run => run.vertices),
    ...(isArea ? { lower: parsed.flatMap(run => run.lower ?? []) } : {}),
    pixelError: Math.max(...parsed.map(run => run.pixelError)),
    ...(stepDirection === undefined ? {} : { stepDirection }),
    gaps,
  };
}

/**
 * Parses one unbroken stretch of a line or area.
 *
 * @param d         - The path data of the stretch.
 * @param expected  - How many samples it was drawn from, when Plot says.
 * @param isArea    - Whether the path closes back along a baseline.
 * @param onItsSide - Whether the series runs up the page.
 * @returns The vertices, or `null` when they are not the data points.
 */
function parseRun(d: string, expected: number | null, isArea: boolean, onItsSide: boolean): ParsedPath | null {
  const drawn = readPathData(d);
  if (drawn === null)
    return null;
  const { pixelError, subpaths } = drawn;
  const vertices = onItsSide ? drawn.vertices.map(({ x, y }) => ({ x: y, y: x })) : drawn.vertices;
  // Several pieces with nothing to say which samples each holds.
  if (subpaths > 1)
    return null;

  // A curve that does not run through its samples gives them back by rule. Each
  // edge of an area is such a curve of its own, the second drawn backwards.
  const commands = pathCommands(d);
  const edges = isArea
    ? [commands.slice(0, commands.length / 2), commands.slice(commands.length / 2)]
    : [commands];
  const curves = isArea && commands.length % 2 !== 0
    ? []
    : edges.map(edge => curveSamples(edge, expected, pixelError));
  const [curve, floor] = curves;
  if (curve && (!isArea || floor)) {
    const turned = (points: { x: number; y: number }[]): { x: number; y: number }[] =>
      onItsSide ? points.map(({ x, y }) => ({ x: y, y: x })) : points;
    return {
      vertices: turned(curve.samples),
      ...(floor ? { lower: turned(floor.samples).reverse() } : {}),
      pixelError: pixelError * curve.spread,
      gaps: [],
    };
  }

  if (isArea) {
    // The loop is the series followed by the baseline back, so an even vertex
    // count halves cleanly. A repeated final vertex (Plot emits one when the
    // baseline starts where the series ended) makes it odd; drop it first.
    const usable = vertices.length % 2 === 0 ? vertices : vertices.slice(0, -1);
    const half = usable.slice(0, usable.length / 2);
    // The other half is that same baseline, walked back, so reversing it lines
    // it up with the top edge vertex for vertex. It is not decoration: on a
    // stacked area the "baseline" is the series below, and the band between the
    // two edges is the only place this series' own value appears.
    const lower = usable.slice(usable.length / 2).reverse();
    if (expected === null || half.length === expected)
      return { vertices: half, lower, pixelError, gaps: [] };

    // A stepped band draws its baseline as a staircase too, so the two halves
    // stay the same length and the same sample indices cut both.
    const stair = readStaircase(half, expected, pixelError);
    return stair === null
      ? null
      : {
          vertices: stair.vertices,
          lower: stair.indices.map(index => lower[index]),
          pixelError,
          stepDirection: stair.direction,
          gaps: [],
        };
  }

  if (expected === null || vertices.length === expected)
    return { vertices, pixelError, gaps: [] };

  const stair = readStaircase(vertices, expected, pixelError);
  return stair === null
    ? null
    : { vertices: stair.vertices, pixelError, stepDirection: stair.direction, gaps: [] };
}

/** A staircase read back out of a drawn path. */
interface Staircase {
  /** The samples, with a centred curve's interior x substituted back. */
  vertices: { x: number; y: number }[];
  /** Which drawn vertices those are, so an area's baseline cuts to match. */
  indices: number[];
  /** The convention the corners describe. */
  direction: StepDirection;
}

/**
 * Reads a staircase back out of the vertices a step curve drew.
 *
 * A step curve is the one non-matching vertex count that is still worth
 * reading. `curveBasis` and friends draw through control points that are not
 * the data at all, but a staircase passes through every sample and adds a
 * corner between each pair — and where the corner sits says which convention
 * drew it, so nothing has to be declared or guessed.
 *
 * Measured against `@observablehq/plot@0.6.17`, samples at x pixels 40/330/620
 * and y pixels 370/20/195:
 *
 * ```
 * step-after   M40,370 L330,370 L330,20 L620,20 L620,195     2n-1, corners at the next sample
 * step-before  M40,370 L40,20  L330,20 L330,195 L620,195     2n-1, corners at the current one
 * step         M40,370 L185,370 L185,20 L475,20 L475,195 L620,195   2n, corners at the midpoints
 * ```
 *
 * In all three the samples' `y` sit at the even indices. The `x` do too for
 * the first two; for the centred curve the interior samples are **not on the
 * path** — only the midpoints between them are — so they come back by forward
 * substitution from the first, and the last sample, which *is* drawn, checks
 * the result rather than being trusted.
 *
 * Every corner is verified rather than assumed. A path that merely happens to
 * carry `2n - 1` vertices is refused, because reading it as a staircase would
 * announce transitions the chart never drew.
 *
 * @param drawn      - The path's vertices, in drawing order.
 * @param expected   - How many samples the bound datum indices say there are.
 * @param pixelError - The most the serializer can have moved a coordinate.
 * @returns The samples and the convention, or `null` when this is no staircase.
 */
function readStaircase(
  drawn: { x: number; y: number }[],
  expected: number,
  pixelError: number,
): Staircase | null {
  const indices = Array.from({ length: expected }, (_, k) => 2 * k);
  const at = (k: number): { x: number; y: number } => drawn[2 * k];

  if (drawn.length === 2 * expected - 1) {
    // `hv` holds the level and turns at the next sample, so the corner takes
    // its y from the sample behind it and its x from the one ahead. `vh` is
    // the same corner reflected. Both put the samples on the even indices.
    const corners = (direction: StepDirection): boolean =>
      indices.slice(0, -1).every((_, k) => {
        const corner = drawn[2 * k + 1];
        return direction === 'hv'
          ? corner.y === at(k).y && corner.x === at(k + 1).x
          : corner.x === at(k).x && corner.y === at(k + 1).y;
      });

    for (const direction of ['hv', 'vh'] as const) {
      if (corners(direction))
        return { vertices: indices.map((_, k) => at(k)), indices, direction };
    }
    return null;
  }

  if (drawn.length === 2 * expected)
    return readCentredStaircase(drawn, expected, pixelError, indices);

  return null;
}

/**
 * The centred case, where the risers land midway between the samples.
 *
 * `m[k]` is the midpoint of samples `k` and `k + 1`, so `x[k+1] = 2·m[k] − x[k]`
 * walks the samples out from the first. The error does not compound: a wrong
 * `x[k]` reaches `x[k+1]` negated rather than amplified, so it alternates
 * around the serializer's own quantum instead of growing. Measured over 50
 * samples at deliberately uneven spacing, the largest departure from the true
 * pixel was 0.002 — twice the quantum the coordinates were written at.
 *
 * @param drawn      - The path's vertices, in drawing order.
 * @param expected   - How many samples there are.
 * @param pixelError - The most the serializer can have moved a coordinate.
 * @param indices    - The even indices, which is where the samples' y sit.
 * @returns The samples, or `null` when the corners are not midpoints.
 */
function readCentredStaircase(
  drawn: { x: number; y: number }[],
  expected: number,
  pixelError: number,
  indices: number[],
): Staircase | null {
  for (let k = 1; k < expected; k++) {
    const riser = drawn[2 * k - 1];
    // The riser is vertical — both its ends share the midpoint's x — and it
    // rises from the level the sample behind it holds.
    if (riser.x !== drawn[2 * k].x || riser.y !== drawn[2 * k - 2].y)
      return null;
  }
  // The last drawn vertex is the final sample, held at its own level.
  if (drawn[2 * expected - 1].y !== drawn[2 * expected - 2].y)
    return null;

  const xs = [drawn[0].x];
  for (let k = 1; k < expected; k++)
    xs.push(2 * drawn[2 * k - 1].x - xs[k - 1]);

  // The last sample is drawn, so the substitution can be checked instead of
  // trusted. A path that is not a staircase misses by whole pixels; the
  // tolerance is only for the rounding each substitution carried along.
  const drift = Math.abs(xs[expected - 1] - drawn[2 * expected - 1].x);
  if (drift > 2 * pixelError * expected)
    return null;

  return {
    vertices: xs.map((x, k) => ({ x, y: drawn[2 * k].y })),
    indices,
    direction: 'mid',
  };
}

/**
 * Inverts a path coordinate, rounded to the precision the path can carry.
 *
 * @param scale      - The scale that positioned the path.
 * @param pixel      - The coordinate read out of the `d` attribute.
 * @param pixelError - Half the quantum the coordinate was written at.
 * @returns The value, or `null` when the scale cannot invert it.
 */
export function pathValue(
  scale: PlotScale | undefined,
  pixel: number,
  pixelError: number,
): string | number | null {
  const value = valueAtPixel(scale, pixel);
  if (typeof value !== 'number')
    return value;
  // Four quanta rather than one: a centred step's samples are worked out from
  // the midpoints between them, and carry up to that much.
  if (isTemporal(scale))
    return snapTime(value, dataError(scale, pixelError * 4), scale?.type === 'utc').time;
  return cleanToGeometry(value, scale, pixelError);
}

/**
 * What a mark says the point it drew *is*.
 *
 * Two places carry it, and the `<title>` wins where both do. `Plot.tree`
 * draws `<circle><title>/a/b</title></circle>` for the node and a `text`
 * showing only `b`, so the title is the unambiguous one -- and reading
 * `textContent` off that text element would give `"b/a/b"`, since a
 * `<title>` child's text is part of its parent's `textContent`. Own text
 * nodes only, therefore, when there is no title.
 *
 * @param element - The element the mark drew.
 * @returns The name, or null when the mark drew no name.
 */
export function markName(element: Element): string | null {
  const title = element.querySelector('title')?.textContent?.trim();
  if (title)
    return title;

  const own = Array.from(element.childNodes)
    .filter(node => node.nodeType === 3 /* Node.TEXT_NODE */)
    .map(node => node.textContent ?? '')
    .join('')
    .trim();
  return own === '' ? null : own;
}

/**
 * The centre of a dot, however Plot drew it.
 *
 * The default circle symbol becomes a `<circle>` with `cx` / `cy`; every other
 * symbol becomes a `<path>` translated into place.
 *
 * @param element - The dot's element.
 * @returns The centre in pixels, or `null`.
 */
export function dotCentre(element: Element): { x: number; y: number } | null {
  const cx = attributeNumber(element, 'cx');
  const cy = attributeNumber(element, 'cy');
  if (cx !== null && cy !== null)
    return { x: cx, y: cy };

  const transform = element.getAttribute('transform');
  const match = transform && /translate\(\s*(-?[\d.]+)(?:\s|\s*,)\s*(-?[\d.]+)\s*\)/.exec(transform);
  if (!match)
    return null;
  const x = Number.parseFloat(match[1]);
  const y = Number.parseFloat(match[2]);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

/**
 * The centre of a tick, which Plot draws as a `<line>` rather than a symbol.
 *
 * One end of the stroke carries the value and the other spans the band, so the
 * pair that agrees is the measured coordinate and the pair that does not is the
 * category's extent. Measured on a rendered strip plot: a `tickX` comes out
 * `x1=40 x2=40 y1=23 y2=44`, a `tickY` `x1=68 x2=316 y1=370 y2=370`.
 *
 * The midpoint answers both: a pair that agrees is its own midpoint, and a pair
 * that spans a band has the band's centre between them. Either end of the
 * spanning pair would in fact invert to the same category — a tick is drawn
 * exactly across its own band, so its ends are inside it — so the centre is
 * chosen for being the band's representative point rather than to guard
 * against anything.
 *
 * @param element - The tick's element.
 * @returns The centre in pixels, or `null`.
 */
export function tickCentre(element: Element): { x: number; y: number } | null {
  const x1 = attributeNumber(element, 'x1');
  const x2 = attributeNumber(element, 'x2');
  const y1 = attributeNumber(element, 'y1');
  const y2 = attributeNumber(element, 'y2');
  if (x1 === null || x2 === null || y1 === null || y2 === null)
    return null;

  return { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
}

/** Whether an element is a `<path>`. */
export function isPath(element: Element): boolean {
  return element.tagName.toLowerCase() === 'path';
}

/**
 * The first and last vertex of a path's first subpath, and their precision.
 *
 * @param d     - The `d` attribute.
 * @param bends - Whether the path may turn on the way, as a link along a great
 *                circle of a map does.
 * @returns The two ends and their quantum, or `null` when there are not two.
 */
export function firstSubpathEnds(
  d: string,
  bends = false,
): { from: { x: number; y: number }; to: { x: number; y: number }; pixelError: number } | null {
  const vertices: { x: number; y: number }[] = [];
  let decimals = 0;
  const commands = d.match(/[MLCA][^MLCAZ]*/gi) ?? [];
  for (const [index, command] of commands.entries()) {
    // A second `M` opens the next subpath, which for an arrow is its head.
    if (index > 0 && command[0].toUpperCase() === 'M')
      break;
    const written = command.slice(1).match(/-?\d*\.?\d+(?:e[+-]?\d+)?/gi) ?? [];
    const numbers = written.map(Number.parseFloat);
    if (numbers.length < 2)
      continue;
    for (const text of written)
      decimals = Math.max(decimals, (text.split('.')[1] ?? '').length);
    const x = numbers[numbers.length - 2];
    const y = numbers[numbers.length - 1];
    if (Number.isFinite(x) && Number.isFinite(y))
      vertices.push({ x, y });
  }
  // Exactly two. A link has two endpoints and a `curve` joins them with a
  // single command — `bump-x` writes one `C`, whose control points are not
  // separate vertices — so a first subpath carrying more than two is not a
  // link, and guessing which of them were the ends would be inventing a span.
  if (vertices.length !== 2 && !(bends && vertices.length > 2))
    return null;

  return {
    from: vertices[0],
    to: vertices[vertices.length - 1],
    // Half the smallest step the coordinates were written at, as
    // {@link readPathGeometry} computes it for the same reason.
    pixelError: 0.5 * 10 ** -decimals,
  };
}

/** The middle of an `<image>`, which Plot places by its corner. */
export function imageCentre(element: Element): { x: number; y: number } | null {
  const [x, y, width, height] = ['x', 'y', 'width', 'height'].map(name => attributeNumber(element, name));
  return x === null || y === null || width === null || height === null
    ? null
    : { x: x + width / 2, y: y + height / 2 };
}
