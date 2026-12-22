import type { MaidrLayer, ScatterPoint } from '@type/grammar';
import { TraceType } from '@type/grammar';
import { ownTypeLabel } from '@util/chartTypeLabel';

/** One axis's range, and the width of the cells it is cut into. */
export interface GridAxis {
  readonly min: number;
  readonly max: number;
  readonly step: number;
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
export function gridCount({ min, max, step }: GridAxis): number {
  return Math.round((max - min) / step);
}

/**
 * The grid a scatter layer is read by: the axes' own `min`, `max` and
 * `tickStep` when both describe one, else, for a plain scatter plot, five by
 * five cells over the range of its points.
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
  const x = authoredAxis(layer, 'x');
  const y = authoredAxis(layer, 'y');
  if (x && y && gridCount(x) * gridCount(y) <= MAX_GRID_CELLS) {
    return { x, y };
  }
  if (layer.type !== TraceType.SCATTER || hasNamedAxis(layer)) {
    return null;
  }
  const fromX = pointsAxis(layer, 'x');
  const fromY = pointsAxis(layer, 'y');
  return fromX && fromY ? { x: fromX, y: fromY } : null;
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
 * null when it is a single value.
 */
function pointsAxis(layer: MaidrLayer, key: 'x' | 'y'): GridAxis | null {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const point of layer.data as ScatterPoint[]) {
    const value = point[key];
    if (Number.isFinite(point.x) && Number.isFinite(point.y)) {
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  }
  const step = (max - min) / DEFAULT_DIVISION;
  return Number.isFinite(step) && step > 0 ? { min, max, step } : null;
}
