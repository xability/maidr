import type { MaidrLayer, ScatterPoint } from '@type/grammar';
import { TraceType } from '@type/grammar';
import { ownTypeLabel } from '@util/chartTypeLabel';

/** One axis's range, and the width of the cells it is cut into. */
export interface GridAxis {
  readonly min: number;
  readonly max: number;
  /** The width of a cell: in value, or on a log axis in powers of ten. */
  readonly step: number;
  /** Whether the axis is logarithmic, and so cut evenly in powers of ten. */
  readonly log?: boolean;
}

/** The values one cell covers along an axis. */
export interface GridRange {
  min: number;
  max: number;
}

/** The axes a scatter layer's grid is cut from. */
export interface ScatterGrid {
  readonly x: GridAxis;
  readonly y: GridAxis;
}

/** How many cells an axis is cut into when the chart does not say. */
const DEFAULT_DIVISION = 5;

/**
 * The most bins one axis may be cut into.
 *
 * A positive but tiny step is the same hang as a zero step, only slower: it
 * asks for billions of finite bins. No reader navigates a grid that fine, so
 * a step that asks for more than this does not describe a grid.
 */
const MAX_GRID_BINS = 10_000;

/**
 * The most cells a grid may hold across both axes. Two axes that each pass
 * {@link MAX_GRID_BINS} multiply, and it is the product that is allocated.
 */
const MAX_GRID_CELLS = 100_000;

/** How many cells an axis is cut into; a step a hair off still counts whole. */
export function gridCount(axis: GridAxis): number {
  return Math.round(gridSpan(axis) / axis.step);
}

/** Where a value is along an axis: itself, or its power of ten on a log one. */
export function gridPosition(axis: GridAxis, value: number): number {
  return axis.log ? Math.log10(value) : value;
}

/** How long an axis is, in the units of its step. */
export function gridSpan(axis: GridAxis): number {
  return gridPosition(axis, axis.max) - gridPosition(axis, axis.min);
}

/** The value in the middle of a cell, as the axis is drawn. */
export function gridMiddle(axis: GridAxis, { min, max }: GridRange): number {
  const middle = (gridPosition(axis, min) + gridPosition(axis, max)) / 2;
  return axis.log ? 10 ** middle : middle;
}

/** The significant digits past which an edge is only floating-point noise. */
const EXACT_DIGITS = 14;

/** The fewest significant digits an edge on a log axis is given. */
const LOG_EDGE_DIGITS = 3;

/**
 * Cuts an axis into cells.
 *
 * The axis's own number of cells keeps its step, so they end on the ticks the
 * chart draws; any other cuts the range evenly.
 *
 * Inner edges are rounded to 14 significant digits, which clears the
 * floating-point noise of the arithmetic (0.1 * 3) without moving an edge.
 * Rounding to a fixed number of decimals collapsed the bins of an axis whose
 * whole range is a few thousandths. A log axis's edges are powers that end
 * nowhere (3.98107...), so they take the fewest digits, three or more, that
 * keep them apart: the cell is cut where it is announced. The outer edges are
 * the axis's own, so a point drawn at its end is never cut off.
 *
 * @param axis - The axis
 * @param count - How many cells to cut it into
 * @returns The cells' ranges, lowest first
 */
export function gridBins(axis: GridAxis, count: number): GridRange[] {
  const step = count === gridCount(axis) ? axis.step : gridSpan(axis) / count;
  const start = gridPosition(axis, axis.min);
  const edgesTo = (digits: number): number[] => Array.from({ length: count + 1 }, (_, i) => {
    if (i === 0) {
      return axis.min;
    }
    if (i === count) {
      return axis.max;
    }
    const edge = start + i * step;
    return Number((axis.log ? 10 ** edge : edge).toPrecision(digits));
  });

  let digits = axis.log ? LOG_EDGE_DIGITS : EXACT_DIGITS;
  let edges = edgesTo(digits);
  while (digits < EXACT_DIGITS && edges.some((edge, i) => i > 0 && edge <= edges[i - 1])) {
    edges = edgesTo(++digits);
  }
  return edges.slice(1).map((max, i) => ({ min: edges[i], max }));
}

/**
 * The grid a scatter layer is read by: the axes' own `min`, `max` and
 * `tickStep` when both describe one, else, for a plain scatter plot, five by
 * five cells over the range of its points.
 *
 * An axis declared logarithmic is always cut five ways, evenly as it is
 * drawn: a step in value says nothing there, and cells even in value would
 * put most of the points in the first.
 *
 * Most charts say nothing of their ticks -- every adapter but Plotly's, and
 * a py-maidr or r-maidr chart whose ticks are uneven -- and the points are
 * enough to cut. An axis of names has no range to cut, only positions the
 * names were drawn at, so it is given no grid of its own.
 *
 * @param layer - The scatter layer
 * @returns The grid's axes, or null when the layer has none
 */
export function scatterGrid(layer: MaidrLayer): ScatterGrid | null {
  const x = isLog(layer, 'x') ? null : authoredAxis(layer, 'x');
  const y = isLog(layer, 'y') ? null : authoredAxis(layer, 'y');
  if (x && y && gridCount(x) * gridCount(y) <= MAX_GRID_CELLS) {
    return { x, y };
  }
  if (layer.type !== TraceType.SCATTER || hasNamedAxis(layer)) {
    return null;
  }
  // Beside a logarithmic axis, a linear one keeps the cells it declares.
  const cutX = (isLog(layer, 'y') ? x : null) ?? pointsAxis(layer, 'x');
  const cutY = (isLog(layer, 'x') ? y : null) ?? pointsAxis(layer, 'y');
  return cutX && cutY && gridCount(cutX) * gridCount(cutY) <= MAX_GRID_CELLS
    ? { x: cutX, y: cutY }
    : null;
}

/**
 * Whether a reader starts on the layer in grid navigation: a plain scatter
 * plot with a grid. Not one with an axis of names, which a cell would read as
 * the numbers they were drawn at, nor a diagram that is drawn as points but
 * announces a type of its own, as a quadrant chart or a Wardley map does: its
 * few points are named, and a cell reads where a point is, not its name.
 *
 * @param layer - Any layer
 * @returns True when its grid is where the reader starts
 */
export function startsInGrid(layer: MaidrLayer): boolean {
  return layer.type === TraceType.SCATTER && ownTypeLabel(layer) === undefined
    && !hasNamedAxis(layer) && scatterGrid(layer) !== null;
}

function isLog(layer: MaidrLayer, key: 'x' | 'y'): boolean {
  return layer.axes?.[key]?.scale === 'log';
}

function hasNamedAxis(layer: MaidrLayer): boolean {
  return (layer.data as ScatterPoint[]).some(point => point.xLabel != null || point.yLabel != null);
}

/**
 * The axis as the chart describes it, when it describes cells. A zero or
 * negative step, an inverted range, or a step wider than twice the range
 * does not.
 */
function authoredAxis(layer: MaidrLayer, key: 'x' | 'y'): GridAxis | null {
  const { min, max, tickStep: step } = layer.axes?.[key] ?? {};
  if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(step)) {
    return null;
  }
  const axis = { min: min!, max: max!, step: step! };
  const isGrid = axis.step > 0 && axis.max > axis.min
    && gridCount(axis) >= 1 && (axis.max - axis.min) / axis.step <= MAX_GRID_BINS;
  return isGrid ? axis : null;
}

/**
 * The range along an axis of the points that have both values, cut evenly;
 * null when it is a single value. A point with a value a logarithmic axis
 * cannot draw, zero or less, is not counted.
 */
function pointsAxis(layer: MaidrLayer, key: 'x' | 'y'): GridAxis | null {
  const log = isLog(layer, key);
  const drawn = (value: number, along: 'x' | 'y'): boolean =>
    Number.isFinite(value) && (value > 0 || !isLog(layer, along));
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const point of layer.data as ScatterPoint[]) {
    const value = point[key];
    if (drawn(point.x, 'x') && drawn(point.y, 'y')) {
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  }
  const range = { min, max, step: 1, ...(log ? { log } : {}) };
  const step = gridSpan(range) / DEFAULT_DIVISION;
  return Number.isFinite(step) && step > 0 ? { ...range, step } : null;
}
