/**
 * Reads the `raster` mark: a field drawn as one image, a pixel per sample.
 */

import type { AxisFormat, HeatmapData } from '@type/grammar';
import type { ColorReader } from './color';
import type { ConversionContext, ConvertedMark } from './context';
import type { MarkFacet } from './introspect';
import type { Pixels } from './png';
import type { PlotScales } from './types';
import { TraceType } from '@type/grammar';
import { colorClasses, colorReader, roundestBetween } from './color';
import { shadeAxes } from './context';
import { attributeNumber, pathValue } from './geometry';
import { definedOnly, isMap, placeAt, placeAxes } from './maps';
import { readPng } from './png';
import { cleanNumber, isContinuous, isTemporal, scaleSpan, toNumber } from './scales';
import { stampLayer } from './selectors';

/**
 * The most cells a reader is given along each side.
 *
 * A raster has a sample for every pixel of the plot unless told otherwise,
 * which is hundreds of steps from one side to the other. A finer image is read
 * as the average of each block of its pixels.
 */
const MOST_COLUMNS = 50;
const MOST_ROWS = 30;

/** The share of drawn pixels that must stand for a value. */
const LEAST_READ = 0.9;

/** Where along a column or a row its longitude or latitude is compared. */
const ACROSS = [0.1, 0.5, 0.8];

/** Where an image is drawn, in pixels of the plot. */
interface Placement {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Whether its first column is drawn last, and its first row lowest. */
  mirrored: boolean;
  upsideDown: boolean;
}

/** One side of the grid, in drawn order. */
interface Side {
  labels: string[];
  edges?: number[];
}

/**
 * Reads a raster as a heatmap.
 *
 * @param facet   - The mark's image within one facet.
 * @param context - The conversion context.
 * @returns The layer, or `null` when the image or its colours cannot be read.
 */
export function convertRaster(facet: MarkFacet, context: ConversionContext): ConvertedMark | null {
  const { scales, unread } = context;
  const image = facet.elements.find(element => element.tagName.toLowerCase() === 'image');
  const place = image && placementOf(image);
  const pixels = image && readPng(image.getAttribute('href') ?? image.getAttribute('xlink:href'));
  if (!image || !place || !pixels || (!isMap(scales) && (unread.x || unread.y)))
    return null;

  const [columns, rows] = [blocksOf(pixels.width, MOST_COLUMNS), blocksOf(pixels.height, MOST_ROWS)];
  const grid = readGrid(pixels, place, columns, rows, scales);
  if (!grid)
    return null;
  const along = (share: number): { x: number; y: number } => ({
    x: place.x + share * place.width,
    y: place.y + share * place.height,
  });
  const sides = isMap(scales)
    ? mapSides(columns.map(cut => along(cut / pixels.width).x), rows.map(cut => along(cut / pixels.height).y), scales)
    : {
        x: valueSide(columns.map(cut => along(cut / pixels.width).x), scales.x, place.width / pixels.width),
        y: valueSide(rows.map(cut => along(cut / pixels.height).y), scales.y, place.height / pixels.height),
        labels: undefined,
      };
  if (!sides.x || !sides.y)
    return null;

  const token = `L${context.layerCount++}`;
  const data: HeatmapData = {
    x: sides.x.labels,
    y: sides.y.labels,
    points: grid.points,
    ...(sides.x.edges ? { xEdges: sides.x.edges } : {}),
    ...(sides.y.edges ? { yEdges: sides.y.edges } : {}),
  };
  const named = sides.labels ? { ...context, axes: { ...sides.labels, ...definedOnly(context.axes) } } : placeAxes(context);
  return {
    legend: [],
    layer: {
      id: token,
      type: TraceType.HEATMAP,
      axes: shadeAxes(named, grid),
      selectors: stampLayer([image], context.containerId, token),
      data,
    },
  };
}

/** Where Plot placed an image: `translate(x1,y1) scale(±1,±1)` and its size. */
function placementOf(image: Element): Placement | null {
  const [width, height] = [attributeNumber(image, 'width'), attributeNumber(image, 'height')];
  const numbers = (image.getAttribute('transform') ?? '').match(/-?\d*\.?\d+(?:e[+-]?\d+)?/gi)?.map(Number) ?? [];
  if (!width || !height || numbers.length !== 4)
    return null;
  const [x, y, across, down] = numbers;
  return {
    x: across < 0 ? x - width : x,
    y: down < 0 ? y - height : y,
    width,
    height,
    mirrored: across < 0,
    upsideDown: down < 0,
  };
}

/** Where the blocks of a side are cut, in pixels of the image. */
function blocksOf(size: number, most: number): number[] {
  const count = Math.min(size, most);
  return Array.from({ length: count + 1 }, (_, index) => Math.round(index * size / count));
}

/** Reads the value of each block of pixels, top row first. */
function readGrid(
  pixels: Pixels,
  place: Placement,
  columns: readonly number[],
  rows: readonly number[],
  scales: PlotScales,
): { points: (number | null)[][]; format?: AxisFormat } | null {
  const { width, height, rgba } = pixels;
  const numbers = colorReader(scales.color);
  const classes = colorClasses(scales.color);
  const read = classes?.read ?? numbers;
  if (!read)
    return null;
  const known = new Map<number, ReturnType<ColorReader>>();
  let [drawn, understood] = [0, 0];
  const valueAt = (column: number, row: number): number | null => {
    const at = 4 * ((place.upsideDown ? height - 1 - row : row) * width + (place.mirrored ? width - 1 - column : column));
    // A pixel nothing is drawn in is a place without a value.
    if (rgba[at + 3] === 0)
      return null;
    drawn++;
    const key = (rgba[at] << 16) | (rgba[at + 1] << 8) | rgba[at + 2];
    let value = known.get(key);
    if (value === undefined) {
      value = read(`rgb(${rgba[at]}, ${rgba[at + 1]}, ${rgba[at + 2]})`);
      known.set(key, value);
    }
    if (value !== null)
      understood++;
    return value;
  };

  const span = scaleSpan(scales.color);
  const points = rows.slice(0, -1).map((top, row) => columns.slice(0, -1).map((left, column) => {
    const values: number[] = [];
    for (let y = top; y < rows[row + 1]; y++) {
      for (let x = left; x < columns[column + 1]; x++) {
        const value = valueAt(x, y);
        if (value !== null)
          values.push(value);
      }
    }
    if (values.length <= 1)
      return values[0] ?? null;
    if (classes)
      return commonest(values);
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    // No finer than the colours it is the average of.
    return roundestBetween(mean - span / 1000, mean + span / 1000, span);
  }));
  // Colours that are not the scale's are a picture and not a field.
  return drawn > 0 && understood / drawn >= LEAST_READ
    ? { points, ...(classes ? { format: classes.format } : {}) }
    : null;
}

/** The value most of a block has. */
function commonest(values: readonly number[]): number {
  const counts = new Map<number, number>();
  for (const value of values)
    counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].reduce((best, entry) => (entry[1] > best[1] ? entry : best))[0];
}

/** One side of the grid, read off its scale. */
function valueSide(cuts: readonly number[], scale: PlotScales['x'], pixel: number): Side | null {
  if (!isContinuous(scale))
    return null;
  // Where a block ends is no finer than the pixels it is made of, unless the
  // grid is the data's own, whose lines are exact.
  const error = pixel > 2 ? 0.0005 : pixel / 2;
  const edges = cuts.map(cut => toNumber(pathValue(scale, cut, error)));
  if (!edges.every((edge): edge is number => edge !== null))
    return null;
  return { labels: lowFirst(edges, edge => isTemporal(scale) ? new Date(edge).toISOString() : String(edge)), edges };
}

/** Each cell written as its two edges, the lower one first. */
function lowFirst(edges: readonly number[], write: (edge: number) => string): string[] {
  return edges.slice(0, -1).map((edge, index) =>
    [edge, edges[index + 1]].sort((a, b) => a - b).map(write).join(' - '));
}

/**
 * The two sides of a raster on a map.
 *
 * A column is a longitude and a row a latitude only where the projection keeps
 * meridians and parallels straight. Elsewhere a cell is placed by how far
 * across and up the map it is.
 */
function mapSides(
  columns: readonly number[],
  rows: readonly number[],
  scales: PlotScales,
): { x: Side; y: Side; labels?: { x: string; y: string } } {
  const [top, bottom] = [rows[0], rows[rows.length - 1]];
  const [left, right] = [columns[0], columns[columns.length - 1]];
  // A hair inside the image, whose very edge can fall off the globe.
  const inside = (from: number, to: number, share: number): number => from + (to - from) * (0.001 + 0.998 * share);
  const lons = columns.map((cut) => {
    const x = inside(left, right, (cut - left) / (right - left));
    return ACROSS.map(share => placeAt(scales.projection, x, inside(top, bottom, share))?.lon);
  });
  const lats = rows.map((cut) => {
    const y = inside(top, bottom, (cut - top) / (bottom - top));
    return ACROSS.map(share => placeAt(scales.projection, inside(left, right, share), y)?.lat);
  });
  const straight = [...lons, ...lats].every(([one, ...others]) =>
    one !== undefined && others.every(other => other !== undefined && Math.abs(one - other) < 0.01));
  const side = (edges: number[], unit = ''): Side => ({
    labels: lowFirst(edges, edge => `${edge}${unit}`),
    ...(unit === '' ? { edges } : {}),
  });
  if (straight) {
    return {
      x: side(lons.map(([lon]) => Number((lon ?? 0).toFixed(1)))),
      y: side(lats.map(([lat]) => Number((lat ?? 0).toFixed(1)))),
    };
  }
  const percent = (share: number): number => cleanNumber(Math.round(share * 100), 100);
  return {
    x: side(columns.map(cut => percent((cut - left) / (right - left))), '%'),
    y: side(rows.map(cut => percent((bottom - cut) / (bottom - top))), '%'),
    labels: { x: 'Across the map', y: 'Up the map' },
  };
}
