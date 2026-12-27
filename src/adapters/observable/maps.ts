/**
 * Reads the marks that draw areas of one value: `geo` regions shaded by a
 * colour scale, and the levels of a `contour` or `density`.
 */

import type { ChoroplethPoint, ContourPoint } from '@type/grammar';
import type { ConversionContext, ConvertedMark } from './context';
import type { MarkFacet } from './introspect';
import type { PlotProjection } from './types';
import { TraceType } from '@type/grammar';
import { colorReader, numbersIn } from './color';
import { axisConfig } from './context';
import { markName, pathValue, readPathData, strokeOrFill } from './geometry';
import { cleanNumber, isContinuous, toNumber } from './scales';
import { stampSeries } from './selectors';

/** The least distance, in pixels, between two points kept on a contour. */
const CONTOUR_STEP = 8;

/** A place in degrees. */
export interface LonLat {
  lon: number;
  lat: number;
}

/**
 * The place on the globe a pixel was projected from.
 *
 * @param projection - The plot's projection.
 * @param x          - Horizontal pixel.
 * @param y          - Vertical pixel.
 * @returns The place, or `null` when the projection cannot be undone, as in
 *          Plot before 0.6.17, or draws something other than the globe.
 */
export function placeAt(projection: PlotProjection | undefined, x: number, y: number): LonLat | null {
  const place = projection?.invert?.([x, y]);
  if (!Array.isArray(place))
    return null;
  const [lon, lat] = place.map(Number);
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180.001 || Math.abs(lat) > 90.001)
    return null;
  // A millionth of a degree is a tenth of a metre, and far above the error of
  // undoing the projection.
  return { lon: cleanNumber(Number(lon.toFixed(6)), 360), lat: cleanNumber(Number(lat.toFixed(6)), 360) };
}

/**
 * Reads shaded regions as a choropleth.
 *
 * A region's value is its colour and its name is its `<title>`, the only place
 * Plot writes one. A map without titles says nowhere which region is which, so
 * it is not read, and the console says what would let it be.
 *
 * @param facet   - The mark's regions within one facet.
 * @param context - The conversion context.
 * @returns The layer, or `null` when the regions carry no values or no names.
 */
export function convertGeo(facet: MarkFacet, context: ConversionContext): ConvertedMark | null {
  const read = colorReader(context.scales.color);
  if (!read)
    return null;

  const points: ChoroplethPoint[] = [];
  const drawn: Element[][] = [];
  let unnamed = 0;
  for (const region of facet.elements) {
    const title = markName(region);
    // Only a colour of its own: a base map's is on the group around it.
    const value = read(region.getAttribute('fill') ?? region.getAttribute('stroke'), title);
    if (value === null)
      continue;
    if (title === null) {
      unnamed++;
      continue;
    }
    const middle = regionCentre(region);
    const place = middle && placeAt(context.scales.projection, middle.x, middle.y);
    points.push({
      x: regionName(title, value),
      y: value,
      // A centroid of rounded pixels; the rest of its digits say nothing.
      ...(place ? { lon: Number(place.lon.toFixed(4)), lat: Number(place.lat.toFixed(4)) } : {}),
    });
    drawn.push([region]);
  }
  if (unnamed > 0) {
    console.warn(
      `[maidr] Observable Plot: ${unnamed} shaded region${unnamed === 1 ? '' : 's'} of a geo mark `
      + `ha${unnamed === 1 ? 's' : 've'} no name and cannot be announced. Give the mark a \`title\` channel holding each region's name.`,
    );
  }
  if (points.length === 0)
    return null;

  const token = `L${context.layerCount++}`;
  return {
    legend: [],
    layer: {
      id: token,
      type: TraceType.CHOROPLETH,
      selectors: stampSeries(drawn, context.containerId, token),
      axes: regionAxes(context),
      data: points,
    },
  };
}

/** A choropleth's value is on its y axis, named by the colour legend. */
function regionAxes(context: ConversionContext): ReturnType<typeof axisConfig> {
  const { x, y, z } = context.axes;
  const value = y ?? z ?? context.colorLabel;
  return { x: { label: x ?? 'Region' }, ...(value ? { y: { label: value } } : {}) };
}

/**
 * A region's name, without the value a tooltip usually writes after it.
 *
 * @param title - The region's `<title>`, such as `Ohio\n4.2%` or `Ohio: 4.2`.
 * @param value - The region's value.
 * @returns The name.
 */
function regionName(title: string, value: number): string {
  const [name = title] = title.split('\n').map(line => line.trim()).filter(line => line !== '');
  // The last word, when it is the value and a name is left in front of it.
  const words = name.split(/\s+/);
  const last = words.length > 1 ? words[words.length - 1] : '';
  if (!/^\(?[-\u2212]?[\d.,]+%?\)?$/.test(last) || !numbersIn(last).includes(value))
    return name;
  return words.slice(0, -1).join(' ').replace(/[\s:,\u2013\u2014-]$/, '').trim();
}

/**
 * The middle of a region's largest piece.
 *
 * @param region - The region's `<path>`.
 * @returns Its centroid in pixels, or `null` when it encloses nothing.
 */
function regionCentre(region: Element): { x: number; y: number } | null {
  let best: { x: number; y: number; area: number } | null = null;
  for (const piece of (region.getAttribute('d') ?? '').split(/(?=M)/)) {
    const vertices = readPathData(piece)?.vertices ?? [];
    let [area, x, y] = [0, 0, 0];
    for (const [index, from] of vertices.entries()) {
      const to = vertices[(index + 1) % vertices.length];
      const cross = from.x * to.y - to.x * from.y;
      area += cross;
      x += (from.x + to.x) * cross;
      y += (from.y + to.y) * cross;
    }
    if (area !== 0 && (best === null || Math.abs(area) > best.area))
      best = { x: x / (3 * area), y: y / (3 * area), area: Math.abs(area) };
  }
  return best;
}

/**
 * Reads the levels of a contour or density mark.
 *
 * Plot draws one path per level, holding a ring for each place the field
 * reaches it, and the level is the path's colour. Where a ring meets the edge
 * of the plot it follows the edge back, which is where the picture ends and
 * not where the field has that value, so only the part inside is read.
 *
 * @param facet   - The mark's paths within one facet.
 * @param context - The conversion context.
 * @returns The layer, or `null` when the levels are not in the colours, as for
 *          a density drawn in one stroke, or the axes cannot be inverted.
 */
export function convertContour(facet: MarkFacet, context: ConversionContext): ConvertedMark | null {
  const { scales } = context;
  const read = colorReader(scales.color);
  if (!read || !isContinuous(scales.x) || !isContinuous(scales.y))
    return null;
  const frame = { x: scaleEnds(scales.x?.range), y: scaleEnds(scales.y?.range) };

  const data: ContourPoint[][] = [];
  const drawn: Element[][] = [];
  for (const path of facet.elements) {
    const level = read(strokeOrFill(path), markName(path));
    if (level === null)
      return null;
    for (const ring of (path.getAttribute('d') ?? '').split(/(?=M)/)) {
      const outline = readPathData(ring);
      if (!outline)
        continue;
      for (const curve of insideFrame(outline.vertices, frame)) {
        const points: ContourPoint[] = [];
        for (const vertex of thinned(curve)) {
          const x = pathValue(scales.x, vertex.x, outline.pixelError);
          const y = toNumber(pathValue(scales.y, vertex.y, outline.pixelError));
          if (x !== null && y !== null)
            points.push({ x, y, level, svg_x: vertex.x, svg_y: vertex.y });
        }
        if (points.length > 1) {
          data.push(points);
          drawn.push([path]);
        }
      }
    }
  }
  if (data.length === 0)
    return null;

  const token = `L${context.layerCount++}`;
  // A level's curves share its path, so they share its selector too.
  const paths = [...new Set(drawn.flat())];
  const selectors = stampSeries(paths.map(path => [path]), context.containerId, token);
  return {
    legend: [],
    layer: {
      id: token,
      type: TraceType.CONTOUR,
      selectors: drawn.map(([path]) => selectors[paths.indexOf(path)]),
      axes: axisConfig(context, context.colorLabel),
      data,
    },
  };
}

/** The two ends of a scale's range, in pixels. */
function scaleEnds(range: unknown[] | undefined): [number, number] {
  const ends = (range ?? []).map(Number);
  return [Math.min(...ends), Math.max(...ends)];
}

/** A vertex of a drawn path. */
interface Vertex {
  x: number;
  y: number;
}

/**
 * Cuts a ring where it runs along the edge of the plot.
 *
 * @param ring  - The ring's vertices.
 * @param frame - The extent of the plot in pixels.
 * @param frame.x - Its horizontal ends.
 * @param frame.y - Its vertical ends.
 * @returns The curves inside the frame; the ring itself, closed, when it never
 *          meets the edge.
 */
function insideFrame(ring: Vertex[], frame: { x: [number, number]; y: [number, number] }): Vertex[][] {
  // The outermost sample sits within a grid step of the edge rather than on it.
  const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1.5;
  const sides = (vertex: Vertex): boolean[] => [
    near(vertex.x, frame.x[0]),
    near(vertex.x, frame.x[1]),
    near(vertex.y, frame.y[0]),
    near(vertex.y, frame.y[1]),
  ];
  const alongEdge = (from: Vertex, to: Vertex): boolean => {
    const [a, b] = [sides(from), sides(to)];
    // Two neighbours on two sides cut across the corner between them: one cell
    // of the grid the levels were traced on, and so no curve of its own.
    return a.some((on, side) => on && b[side]) || (a.includes(true) && b.includes(true));
  };

  const cuts = ring.map((vertex, index) => alongEdge(vertex, ring[(index + 1) % ring.length]));
  const first = cuts.indexOf(true);
  if (first === -1)
    return [[...ring, ring[0]]];

  const curves: Vertex[][] = [];
  let current: Vertex[] = [];
  for (let step = 1; step <= ring.length; step++) {
    const index = (first + step) % ring.length;
    current.push(ring[index]);
    if (cuts[index]) {
      curves.push(current);
      current = [];
    }
  }
  return curves.filter(curve => curve.length > 1);
}

/** Drops the vertices of a curve that are closer than a reader can use. */
function thinned(curve: Vertex[]): Vertex[] {
  const kept: Vertex[] = [];
  for (const [index, vertex] of curve.entries()) {
    const last = kept[kept.length - 1];
    if (!last || index === curve.length - 1 || Math.hypot(vertex.x - last.x, vertex.y - last.y) >= CONTOUR_STEP)
      kept.push(vertex);
  }
  return kept;
}
