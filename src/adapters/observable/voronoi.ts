/**
 * Reads the marks Plot computes from the neighbourhoods of points: the cells
 * of `voronoi`, the outline of `hull`, and the links of `delaunayLink` and
 * `delaunayMesh`.
 */

import type { LinePoint, ScatterPoint } from '@type/grammar';
import type { ConversionContext, ConvertedMark } from './context';
import type { MarkFacet } from './introspect';
import { TraceType } from '@type/grammar';
import { axisConfig } from './context';
import { isPath, markName, pathValue, readPathData } from './geometry';
import { isMap, mapPlace, placeAxes } from './maps';
import { isContinuous, toNumber, valueAtColor } from './scales';
import { stampSeries } from './selectors';

/** How far apart two readings of one place may be, in pixels. */
const SAME_PLACE = 0.01;

/** How far off a cell's point may be before it is not taken for found. */
const SETTLED = 0.05;

/** A point in pixels. */
interface Point {
  x: number;
  y: number;
}

/** A border two cells share: they are each other's mirror image across it. */
interface Border {
  cells: [number, number];
  /** A point on the border, and the unit vector along it. */
  at: Point;
  along: Point;
}

/**
 * Finds the point each cell of a Voronoi diagram was drawn around.
 *
 * Plot draws the cells and not the points. A border lies halfway between the
 * points on either side of it, so each border says two things about its two
 * points, and with more borders than points the points follow. They are solved
 * for by least squares, from two different starts: where the borders leave
 * room for more than one answer the two disagree, and nothing is returned.
 *
 * @param cells - The outline of each cell, in pixels.
 * @returns The points, or `null` when the cells do not determine them.
 */
export function cellSites(cells: readonly (readonly Point[])[]): Point[] | null {
  const borders = sharedBorders(cells);
  if (borders.length < cells.length)
    return null;
  const middles = cells.map((cell): Point => ({
    x: cell.reduce((sum, vertex) => sum + vertex.x, 0) / cell.length,
    y: cell.reduce((sum, vertex) => sum + vertex.y, 0) / cell.length,
  }));
  const sites = solve(borders, middles);
  const again = solve(borders, middles.map((middle, index) => ({
    x: middle.x + 40 * Math.sin(index + 1),
    y: middle.y + 40 * Math.cos(3 * index + 1),
  })));
  const settled = sites.every((site, index) =>
    Math.hypot(site.x - again[index].x, site.y - again[index].y) <= SETTLED && isInside(site, cells[index]));
  // A hundred-millionth of a pixel is what the solving leaves over.
  return settled ? sites.map(({ x, y }) => ({ x: Number(x.toFixed(6)), y: Number(y.toFixed(6)) })) : null;
}

/** The borders cells share, found by the edge each has in common. */
function sharedBorders(cells: readonly (readonly Point[])[]): Border[] {
  const seen = new Map<string, number>();
  const borders: Border[] = [];
  const key = ({ x, y }: Point): string => `${Math.round(x / SAME_PLACE)},${Math.round(y / SAME_PLACE)}`;
  for (const [index, cell] of cells.entries()) {
    for (const [corner, from] of cell.entries()) {
      const to = cell[(corner + 1) % cell.length];
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      if (length < 10 * SAME_PLACE)
        continue;
      const name = [key(from), key(to)].sort().join(' ');
      const other = seen.get(name);
      if (other === undefined) {
        seen.set(name, index);
      } else if (other !== index) {
        borders.push({
          cells: [other, index],
          at: from,
          along: { x: (to.x - from.x) / length, y: (to.y - from.y) / length },
        });
      }
    }
  }
  return borders;
}

/** Solves for the points by conjugate gradients on the borders' equations. */
function solve(borders: readonly Border[], start: readonly Point[]): Point[] {
  const size = start.length * 2;
  // Along the border two points are level; across it they are as far on one
  // side as on the other.
  const apply = (values: Float64Array): Float64Array => {
    const out = new Float64Array(borders.length * 2);
    for (const [index, { cells: [a, b], along }] of borders.entries()) {
      const [dx, dy] = [values[2 * a] - values[2 * b], values[2 * a + 1] - values[2 * b + 1]];
      const [sx, sy] = [values[2 * a] + values[2 * b], values[2 * a + 1] + values[2 * b + 1]];
      out[2 * index] = dx * along.x + dy * along.y;
      out[2 * index + 1] = sx * -along.y + sy * along.x;
    }
    return out;
  };
  const transpose = (rows: Float64Array): Float64Array => {
    const out = new Float64Array(size);
    for (const [index, { cells: [a, b], along }] of borders.entries()) {
      const [level, across] = [rows[2 * index], rows[2 * index + 1]];
      out[2 * a] += level * along.x - across * along.y;
      out[2 * a + 1] += level * along.y + across * along.x;
      out[2 * b] += -level * along.x - across * along.y;
      out[2 * b + 1] += -level * along.y + across * along.x;
    }
    return out;
  };
  const dot = (a: Float64Array, b: Float64Array): number => a.reduce((sum, value, index) => sum + value * b[index], 0);

  const values = Float64Array.from(start.flatMap(({ x, y }) => [x, y]));
  const wanted = Float64Array.from(borders.flatMap(({ at, along }) => [0, 2 * (at.x * -along.y + at.y * along.x)]));
  const residual = apply(values).map((value, index) => wanted[index] - value);
  let gradient = transpose(residual);
  let direction = gradient.slice();
  let slope = dot(gradient, gradient);
  for (let step = 0; step < 20 * size && slope > 1e-16; step++) {
    const moved = apply(direction);
    const stride = slope / dot(moved, moved);
    for (let index = 0; index < size; index++)
      values[index] += stride * direction[index];
    for (let index = 0; index < residual.length; index++)
      residual[index] -= stride * moved[index];
    gradient = transpose(residual);
    const next = dot(gradient, gradient);
    direction = gradient.map((value, index) => value + next / slope * direction[index]);
    slope = next;
  }
  return start.map((_, index) => ({ x: values[2 * index], y: values[2 * index + 1] }));
}

/** Whether a point is inside an outline or on it, as at a corner of the plot. */
function isInside(point: Point, outline: readonly Point[]): boolean {
  let inside = false;
  for (const [index, a] of outline.entries()) {
    const b = outline[(index + 1) % outline.length];
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const share = Math.min(1, Math.max(0, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    if (Math.hypot(point.x - a.x - share * dx, point.y - a.y - share * dy) <= SETTLED)
      return true;
    if ((a.y > point.y) !== (b.y > point.y) && point.x < dx * (point.y - a.y) / dy + a.x)
      inside = !inside;
  }
  return inside;
}

/**
 * The point each cell of a `voronoi` mark was drawn around.
 *
 * @param facet - The mark's cells within one facet.
 * @param spots - Where the chart's other marks stand, which are the points
 *                themselves where a dot or a label is drawn for each cell.
 * @returns Each cell's point, or `null` when they cannot be told.
 */
export function voronoiCentres(facet: MarkFacet, spots: readonly Point[]): Map<Element, Point> | null {
  const cells = facet.elements.filter(isPath)
    .map(element => ({ element, outline: outlineOf(element) }))
    .filter(({ outline }) => outline.length > 2);
  if (cells.length === 0)
    return null;
  const standing = cells.map(({ outline }) => spots.filter(spot => isInside(spot, outline)));
  const sites = standing.every(inside => inside.length === 1)
    ? standing.map(([spot]) => spot)
    : cellSites(cells.map(({ outline }) => outline));
  return sites && new Map(cells.map(({ element }, index) => [element, sites[index]]));
}

/** An outline's vertices, without the first repeated at the end. */
function outlineOf(element: Element): Point[] {
  const vertices = readPathData(element.getAttribute('d') ?? '')?.vertices ?? [];
  const [first, last] = [vertices[0], vertices[vertices.length - 1]];
  return vertices.length > 1 && first.x === last.x && first.y === last.y ? vertices.slice(0, -1) : vertices;
}

/**
 * Reads a `hull` mark: the outline around the outermost points of a cloud or
 * of each of its groups, as a line from one of them to the next.
 *
 * @param facet   - The mark's outlines within one facet.
 * @param context - The conversion context.
 * @returns The layer, or `null` when the axes cannot be inverted.
 */
export function convertHull(facet: MarkFacet, context: ConversionContext): ConvertedMark | null {
  const { scales } = context;
  if (!isMap(scales) && (!isContinuous(scales.x) || !isContinuous(scales.y)))
    return null;
  const series: LinePoint[][] = [];
  const drawn: Element[][] = [];
  const legend: string[] = [];
  for (const element of facet.elements.filter(isPath)) {
    const outline = outlineOf(element);
    const color = [element.getAttribute('fill'), element.getAttribute('stroke')].find(own => own && own !== 'none');
    const name = markName(element) ?? (isContinuous(scales.color) ? null : valueAtColor(scales.color, color ?? null));
    const points = outline.flatMap((vertex): LinePoint[] => {
      const place = placed(vertex, context);
      return place ? [{ ...place, ...(name === null ? {} : { z: String(name) }) }] : [];
    });
    if (points.length < 2)
      continue;
    series.push(points);
    drawn.push([element]);
    if (name !== null && !legend.includes(String(name)))
      legend.push(String(name));
  }
  if (series.length === 0)
    return null;
  const token = `L${context.layerCount++}`;
  return {
    legend,
    layer: {
      id: token,
      type: TraceType.LINE,
      name: legend.length === 1 ? `Outline of ${legend[0]}` : 'Outline of the points',
      selectors: stampSeries(drawn, context.containerId, token),
      axes: axisConfig(placeAxes(context)),
      data: series,
    },
  };
}

/** The values a vertex of a path stands for. */
function placed(vertex: Point, { scales }: ConversionContext): Pick<ScatterPoint, 'x' | 'y'> | null {
  if (isMap(scales)) {
    const place = mapPlace(scales.projection, vertex.x, vertex.y);
    return place && { x: Number(place.x.toFixed(2)), y: Number(place.y.toFixed(2)) };
  }
  const x = toNumber(pathValue(scales.x, vertex.x, 0.0005));
  const y = toNumber(pathValue(scales.y, vertex.y, 0.0005));
  return x === null || y === null ? null : { x, y };
}

/**
 * The segments of a `delaunay mesh`, which draws every link in one path.
 *
 * @param facet - The mark's path within one facet.
 * @returns The ends of each link, once each.
 */
export function meshLinks(facet: MarkFacet): { element: Element; from: Point; to: Point; pixelError: number }[] {
  return facet.elements.filter(isPath).flatMap((element) => {
    const seen = new Set<string>();
    return (element.getAttribute('d') ?? '').split(/(?=M)/).flatMap((piece) => {
      const read = readPathData(piece);
      const vertices = [...read?.vertices ?? []];
      if (/z\s*$/i.test(piece) && vertices.length > 2)
        vertices.push(vertices[0]);
      return vertices.slice(1).flatMap((to, index) => {
        const from = vertices[index];
        const name = [`${from.x},${from.y}`, `${to.x},${to.y}`].sort().join(' ');
        if (seen.has(name))
          return [];
        seen.add(name);
        return [{ element, from, to, pixelError: read?.pixelError ?? 0 }];
      });
    });
  });
}
