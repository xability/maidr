/**
 * Reads the marks that draw areas of one value: `geo` regions shaded by a
 * colour scale, and the levels of a `contour` or `density`.
 */

import type { ChoroplethPoint, ContourPoint } from '@type/grammar';
import type { Shades } from './color';
import type { ConversionContext, ConvertedMark } from './context';
import type { MarkFacet } from './introspect';
import type { PlotProjection, PlotScales } from './types';
import { TraceType } from '@type/grammar';
import { colorReader, numbersIn, readShades } from './color';
import { axisConfig } from './context';
import { markName, pathValue, readPathData, strokeOrFill } from './geometry';
import { cleanNumber, isContinuous, toNumber, valueAtColor } from './scales';
import { stampSeries } from './selectors';

/** The least distance, in pixels, between two points kept on a contour. */
const CONTOUR_STEP = 8;

/** A place in degrees. */
export interface LonLat {
  lon: number;
  lat: number;
}

/** Whether a plot is drawn through a projection and so has no x or y scale. */
export function isMap(scales: PlotScales): boolean {
  return !scales.x && !scales.y && scales.projection !== undefined;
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

/** Whether a projection's pixels can be turned back into places on the globe. */
function hasPlaces(projection: PlotProjection | undefined): boolean {
  const { width = 640, height = 400 } = projection?.size ?? {};
  return placeAt(projection, width / 2, height / 2) !== null;
}

/**
 * Where a pixel is on a map: its longitude and latitude, or how far across and
 * up the map it is, in percent, where the projection cannot be undone.
 *
 * Plot before 0.6.17, the version Quarto carries, does not give its projection
 * away, and one of a plan rather than of the globe has no longitudes.
 *
 * @param projection - The plot's projection.
 * @param x          - Horizontal pixel.
 * @param y          - Vertical pixel.
 * @returns The two coordinates, or `null` for a pixel off the globe.
 */
export function mapPlace(projection: PlotProjection | undefined, x: number, y: number): { x: number; y: number } | null {
  const place = placeAt(projection, x, y);
  if (place)
    return { x: place.lon, y: place.lat };
  if (!projection?.size || hasPlaces(projection))
    return null;
  const { width, height } = projection.size;
  return { x: Number((100 * x / width).toFixed(1)), y: Number((100 * (1 - y / height)).toFixed(1)) };
}

/** The context with a map's two axes named, since Plot draws neither. */
export function placeAxes(context: ConversionContext): ConversionContext {
  return isMap(context.scales)
    ? {
        ...context,
        axes: {
          ...(hasPlaces(context.scales.projection)
            ? { x: 'Longitude', y: 'Latitude' }
            : { x: 'Across the map (%)', y: 'Up the map (%)' }),
          ...definedOnly(context.axes),
        },
      }
    : context;
}

/** An object without its undefined entries, so that it overrides only with values. */
export function definedOnly<T extends object>(object: T): Partial<T> {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined)) as Partial<T>;
}

/**
 * Reads shaded regions as a choropleth.
 *
 * A region's value is its colour and its name is its `<title>`, the only place
 * Plot writes one. A region without one is named by where it is.
 *
 * @param facet   - The mark's regions within one facet.
 * @param context - The conversion context.
 * @returns The layer, or `null` when the regions carry no values.
 */
export function convertGeo(facet: MarkFacet, context: ConversionContext): ConvertedMark | null {
  // Only a colour of its own: a base map's is on the group around it.
  const shades = readShades(context.scales.color, facet.elements.map(region => ({
    color: region.getAttribute('fill') ?? region.getAttribute('stroke'),
    written: markName(region),
  })));
  if (!shades)
    return null;

  const points: ChoroplethPoint[] = [];
  const drawn: Element[][] = [];
  for (const [index, region] of facet.elements.entries()) {
    const value = shades.values[index];
    if (value === null)
      continue;
    const title = context.pointNames.get(region) ?? markName(region);
    const middle = regionCentre(region);
    const place = middle && placeAt(context.scales.projection, middle.x, middle.y);
    points.push({
      x: title === null ? placeName(place, points.length + 1) : regionName(title, value),
      y: value,
      // A centroid of rounded pixels; the rest of its digits say nothing.
      ...(place ? { lon: Number(place.lon.toFixed(4)), lat: Number(place.lat.toFixed(4)) } : {}),
    });
    drawn.push([region]);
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
      axes: regionAxes(context, shades),
      data: points,
    },
  };
}

/**
 * What a region without a name is called: where its middle is, or its number
 * where the projection cannot be undone.
 *
 * @param place  - The region's middle.
 * @param number - Its number in drawing order.
 * @returns The name, such as `Region at 39.5°N, 116.9°W`.
 */
function placeName(place: LonLat | null, number: number): string {
  if (!place)
    return `Region ${number}`;
  const lat = `${Math.abs(place.lat).toFixed(1)}°${place.lat < 0 ? 'S' : 'N'}`;
  const lon = `${Math.abs(place.lon).toFixed(1)}°${place.lon < 0 ? 'W' : 'E'}`;
  return `Region at ${lat}, ${lon}`;
}

/** A choropleth's value is on its y axis, named by the colour legend. */
function regionAxes(context: ConversionContext, shades: Shades): ReturnType<typeof axisConfig> {
  const { x, y, z } = context.axes;
  const value = y ?? z ?? context.colorLabel;
  return {
    x: { label: x ?? 'Region' },
    ...(value || shades.format
      ? { y: { ...(value ? { label: value } : {}), ...(shades.format ? { format: shades.format } : {}) } }
      : {}),
  };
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
 * reaches it, and the level is the path's colour, or its place among the paths
 * where they all have one colour. Where a ring meets the edge
 * of the plot it follows the edge back, which is where the picture ends and
 * not where the field has that value, so only the part inside is read.
 *
 * @param facet   - The mark's paths within one facet.
 * @param context - The conversion context.
 * @returns The layer, or `null` when the axes cannot be inverted or no level is
 *          drawn inside the plot.
 */
export function convertContour(facet: MarkFacet, context: ConversionContext): ConvertedMark | ConvertedMark[] | null {
  const { scales } = context;
  if (!isMap(scales) && (!isContinuous(scales.x) || !isContinuous(scales.y)))
    return null;
  const read = colorReader(scales.color);
  // A level nothing reaches is a path without a shape.
  const paths = facet.elements.filter(path => path.getAttribute('d'));
  const levels = paths.map(path => read?.(strokeOrFill(path), markName(path)) ?? null);
  if (!levels.includes(null))
    return contourLayer(paths, levels, context, context.colorLabel);

  // The levels are drawn in one colour, or in one for each group. They are
  // drawn in order, from the lowest, so each is known by its place.
  const groups = new Map<string | null, Element[]>();
  for (const path of paths) {
    const group = isContinuous(scales.color)
      ? null
      : valueAtColor(scales.color, path.getAttribute('stroke') ?? path.getAttribute('fill'));
    const name = group === null ? null : String(group);
    groups.set(name, [...groups.get(name) ?? [], path]);
  }
  return [...groups].flatMap(([name, own]) => {
    const converted = contourLayer(own, null, context, 'Level');
    if (!converted)
      return [];
    return [name === null ? converted : { ...converted, layer: { ...converted.layer, name } }];
  });
}

/**
 * Builds the layer of a set of levels.
 *
 * @param paths   - A path per level.
 * @param levels  - The level of each, or `null` to number those drawn.
 * @param context - The conversion context.
 * @param label   - What a level is called.
 * @returns The layer, or `null` when no level is drawn inside the plot.
 */
function contourLayer(
  paths: readonly Element[],
  levels: readonly (number | null)[] | null,
  context: ConversionContext,
  label: string | undefined,
): ConvertedMark | null {
  const { scales } = context;
  // A map has no range of its own; its levels are traced to the edges of it.
  const vertices = isMap(scales) ? paths.flatMap(path => readPathData(path.getAttribute('d') ?? '')?.vertices ?? []) : [];
  const frame = isMap(scales)
    ? { x: extent(vertices.map(vertex => vertex.x)), y: extent(vertices.map(vertex => vertex.y)) }
    : { x: extent(scales.x?.range), y: extent(scales.y?.range) };
  const data: ContourPoint[][] = [];
  const drawn: Element[][] = [];
  for (const [index, path] of paths.entries()) {
    const level = levels ? levels[index] ?? undefined : new Set(drawn.flat()).size + 1;
    for (const ring of (path.getAttribute('d') ?? '').split(/(?=M)/)) {
      const outline = readPathData(ring);
      if (!outline)
        continue;
      for (const curve of insideFrame(outline.vertices, frame)) {
        const points: ContourPoint[] = [];
        for (const vertex of thinned(curve)) {
          const place = isMap(scales) ? mapPlace(scales.projection, vertex.x, vertex.y) : null;
          const x = place ? Number(place.x.toFixed(2)) : pathValue(scales.x, vertex.x, outline.pixelError);
          const y = place ? Number(place.y.toFixed(2)) : toNumber(pathValue(scales.y, vertex.y, outline.pixelError));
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
  const kept = [...new Set(drawn.flat())];
  const selectors = stampSeries(kept.map(path => [path]), context.containerId, token);
  return {
    legend: [],
    layer: {
      id: token,
      type: TraceType.CONTOUR,
      selectors: drawn.map(([path]) => selectors[kept.indexOf(path)]),
      axes: axisConfig(placeAxes(context), label),
      data,
    },
  };
}

/** The least and the greatest of a list of pixels. */
function extent(pixels: readonly unknown[] | undefined): [number, number] {
  let [low, high] = [Infinity, -Infinity];
  for (const pixel of (pixels ?? []).map(Number)) {
    low = Math.min(low, pixel);
    high = Math.max(high, pixel);
  }
  return [low, high];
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
