/**
 * Reads the marks that draw a grid of colours: `cell`, and a `rect` binned on
 * both axes.
 */

import type { HeatmapData } from '@type/grammar';
import type { ConversionContext, ConvertedMark } from './context';
import type { MarkFacet } from './introspect';
import type { PlotScale } from './types';
import { TraceType } from '@type/grammar';
import { colorReader } from './color';
import { axisConfig, LONE_CATEGORY } from './context';
import { attributeNumber, markName, strokeOrFill } from './geometry';
import { asKey, bandIntervals, insetFreeIntervals, isContinuous, isDiscrete, isTemporal } from './scales';
import { stampLayer } from './selectors';

/** One rect of the grid, as drawn. */
interface DrawnCell {
  element: Element;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One axis of the grid: its lines in drawn order, and which each cell is on. */
interface GridAxis {
  labels: string[];
  /** Bounds of each line, for a binned axis. */
  edges?: number[];
  /** Each cell's line, in the order the cells were given. */
  at: number[];
}

/**
 * Reads a grid of coloured rects as a heatmap.
 *
 * The rows and columns come from the axes and the value from the colour, which
 * {@link colorReader} turns back into a number. A cell the chart drew nothing
 * at is `null`, which is announced as missing rather than as zero.
 *
 * @param facet   - The mark's rects within one facet.
 * @param context - The conversion context.
 * @returns The layer, or `null` when the colours are not numbers or the rects
 *          are not a grid.
 */
export function convertHeatmap(facet: MarkFacet, context: ConversionContext): ConvertedMark | null {
  const { scales, unread } = context;
  const read = colorReader(scales.color);
  if (!read || unread.x || unread.y)
    return null;

  const cells: DrawnCell[] = [];
  const values: (number | null)[] = [];
  for (const element of facet.elements) {
    const x = attributeNumber(element, 'x');
    const y = attributeNumber(element, 'y');
    const width = attributeNumber(element, 'width');
    const height = attributeNumber(element, 'height');
    if (x === null || y === null || width === null || height === null)
      return null;
    cells.push({ element, x, y, width, height });
    values.push(read(strokeOrFill(element), context.pointNames.get(element) ?? markName(element)));
  }
  // A colour nothing can be read from is a gap only where the rest are read.
  if (values.every(value => value === null))
    return null;

  const columns = gridAxis(scales.x, cells.map(cell => [cell.x, cell.x + cell.width]));
  const rows = gridAxis(scales.y, cells.map(cell => [cell.y, cell.y + cell.height]));
  if (!columns || !rows)
    return null;

  const points: (number | null)[][] = rows.labels.map(() => columns.labels.map(() => null));
  const drawn: (Element | null)[][] = rows.labels.map(() => columns.labels.map(() => null));
  for (const [index, cell] of cells.entries()) {
    const [row, column] = [rows.at[index], columns.at[index]];
    // Two cells in one place are layers of colour, and only the top one shows.
    if (drawn[row][column] !== null)
      return null;
    points[row][column] = values[index];
    drawn[row][column] = cell.element;
  }

  const token = `L${context.layerCount++}`;
  const data: HeatmapData = {
    x: columns.labels,
    y: rows.labels,
    points,
    ...(columns.edges ? { xEdges: columns.edges } : {}),
    ...(rows.edges ? { yEdges: rows.edges } : {}),
  };
  return {
    legend: [],
    layer: {
      id: token,
      type: TraceType.HEATMAP,
      axes: axisConfig(context, context.colorLabel),
      // Bottom row first, the reverse of `points`.
      selectors: drawn.map((row, r) => row.map((element, c) =>
        element === null ? null : stampLayer([element], context.containerId, `${token}-${r}-${c}`))).reverse(),
      data,
    },
  };
}

/**
 * Lays one axis of the grid out.
 *
 * @param scale   - The axis' scale, absent when the grid has a single line.
 * @param extents - Each cell's extent along the axis in pixels.
 * @returns The axis in drawn order, or `null` when the cells do not line up.
 */
function gridAxis(
  scale: PlotScale | undefined,
  extents: readonly (readonly [number, number])[],
): GridAxis | null {
  if (!scale) {
    // `cellX` and `cellY` draw one row or one column of cells.
    return new Set(extents.map(([start]) => start)).size === 1
      ? { labels: [LONE_CATEGORY], at: extents.map(() => 0) }
      : null;
  }

  if (isDiscrete(scale)) {
    const lines = [...bandIntervals(scale)].sort((a, b) => a.center - b.center);
    const at = extents.map(([start, end]) => {
      const middle = (start + end) / 2;
      return lines.findIndex(line =>
        middle >= Math.min(line.start, line.end) && middle <= Math.max(line.start, line.end));
    });
    return at.includes(-1) ? null : { labels: lines.map(line => String(line.value)), at };
  }

  if (!isContinuous(scale))
    return null;
  const bounds = insetFreeIntervals(scale, extents);
  if (!bounds)
    return null;

  // Every bin between the first and the last is a line of the grid, including
  // one nothing fell in, which is not drawn.
  const edges = [...new Set(bounds.flat())].sort((a, b) => a - b);
  const starts = bounds.map(([low]) => edges.indexOf(low));
  if (bounds.some(([, high], index) => edges.indexOf(high) !== starts[index] + 1))
    return null;
  // In drawn order: a y axis runs up the page, and either may be reversed.
  const range = scale.range as number[] | undefined;
  const domain = scale.domain.map(Number);
  const descends = range !== undefined
    && (range[range.length - 1] < range[0]) !== (domain[domain.length - 1] < domain[0]);
  const last = edges.length - 2;
  const written = edges.map(edge => String(isTemporal(scale) ? asKey(new Date(edge)) : edge));
  const labels = written.slice(0, -1).map((low, index) => `${low} - ${written[index + 1]}`);
  return {
    labels: descends ? labels.reverse() : labels,
    edges: descends ? [...edges].reverse() : edges,
    at: descends ? starts.map(start => last - start) : starts,
  };
}
