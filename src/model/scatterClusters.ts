import type { MessageKey } from '@util/i18n';
import type { PlanePoint } from '@util/pointClusters';
import type { GridAxis } from './scatterGrid';
import { MathUtil } from '@util/math';
import { pointClusters } from '@util/pointClusters';
import { gridPosition, gridSpan } from './scatterGrid';

/** One clump of points a sighted reader would see. */
export interface ScatterCluster {
  /** What the chart calls it, when it is one the chart declares. */
  readonly name?: string;
  /** Its points, as indices into the layer's `data`, by x and then y. */
  readonly indices: readonly number[];
  /** The point nearest its middle, which stands for it elsewhere. */
  readonly center: number;
  /** The key of the words for where on the plot its middle is. */
  readonly where: MessageKey;
  readonly xRange: { min: number; max: number };
  readonly yRange: { min: number; max: number };
}

/** The clusters of a cloud, in the two orders the arrows walk. */
export interface ScatterClusters {
  /** Every cluster, left to right: the order they are numbered in. */
  readonly list: readonly ScatterCluster[];
  /** Positions in `list`, from the lowest cluster to the highest. */
  readonly upward: readonly number[];
  /** Position in `list` by point index, without the points in no cluster. */
  readonly ofPoint: ReadonlyMap<number, number>;
}

/** What a plot without clusters has. */
export const NO_CLUSTERS: ScatterClusters = { list: [], upward: [], ofPoint: new Map() };

/** Where a cluster is: the lowest third of the plot first, left to right. */
const WHERE = [
  ['model.clusterLowerLeft', 'model.clusterLowerMiddle', 'model.clusterLowerRight'],
  ['model.clusterMiddleLeft', 'model.clusterMiddle', 'model.clusterMiddleRight'],
  ['model.clusterUpperLeft', 'model.clusterUpperMiddle', 'model.clusterUpperRight'],
] as const satisfies readonly (readonly MessageKey[])[];

/** The range of the plot along both axes, and how each is drawn. */
export interface PlotAxes {
  readonly x: GridAxis;
  readonly y: GridAxis;
}

/**
 * Where a point is drawn, from 0 to 1 across the range of each axis; not
 * finite where a logarithmic axis cannot draw it.
 *
 * @param point - The point
 * @param axes - The plot's axes
 * @returns Its place
 */
export function placeOnPlot(point: PlanePoint, axes: PlotAxes): PlanePoint {
  const along = (axis: GridAxis, value: number): number =>
    (gridPosition(axis, value) - gridPosition(axis, axis.min)) / gridSpan(axis);
  return { x: along(axes.x, point.x), y: along(axes.y, point.y) };
}

/**
 * The clusters a scatter plot's points fall into.
 *
 * @param points - The layer's points
 * @param axes - The plot's axes; the clusters are those seen on them
 * @param declared - The clusters the chart declares, to be taken as they are
 * @returns The clusters, none when the points do not fall into two or more
 */
export function scatterClusters(
  points: readonly PlanePoint[],
  axes: PlotAxes,
  declared: ReadonlyMap<string, readonly number[]> | null = null,
): ScatterClusters {
  if (!(gridSpan(axes.x) > 0) || !(gridSpan(axes.y) > 0)) {
    return NO_CLUSTERS;
  }
  const places = points.map(point => placeOnPlot(point, axes));
  const drawn = [...points.keys()].filter(index =>
    Number.isFinite(places[index].x) && Number.isFinite(places[index].y));
  const placed = drawn.map(index => places[index]);
  const clumps: { name?: string; members: readonly number[] }[] = declared
    ? declaredClumps(declared, drawn)
    : pointClusters(placed).map(members => ({ members }));
  if (clumps.length < 2) {
    return NO_CLUSTERS;
  }

  const found = clumps.map(({ name, members }) => {
    const mean = (axis: 'x' | 'y'): number =>
      members.reduce((sum, member) => sum + placed[member][axis], 0) / members.length;
    const middle = { x: mean('x'), y: mean('y') };
    const fromMiddle = (member: number): number =>
      Math.hypot(placed[member].x - middle.x, placed[member].y - middle.y);
    const indices = members.map(member => drawn[member])
      .sort((a, b) => points[a].x - points[b].x || points[a].y - points[b].y);
    const ys = indices.map(index => points[index].y);
    return {
      middle,
      cluster: {
        ...(name === undefined ? {} : { name }),
        indices,
        center: drawn[members.reduce((best, member) => (fromMiddle(member) < fromMiddle(best) ? member : best))],
        where: WHERE[third(middle.y)][third(middle.x)],
        xRange: { min: points[indices[0]].x, max: points[indices[indices.length - 1]].x },
        yRange: { min: MathUtil.safeMin(ys), max: MathUtil.safeMax(ys) },
      },
    };
  }).sort((a, b) => a.middle.x - b.middle.x || a.middle.y - b.middle.y);

  return {
    list: found.map(({ cluster }) => cluster),
    upward: [...found.keys()].sort((a, b) => found[a].middle.y - found[b].middle.y || a - b),
    ofPoint: new Map(found.flatMap(({ cluster }, at) => cluster.indices.map((index): [number, number] => [index, at]))),
  };
}

/** Declared clusters as positions in `drawn`, without the points not drawn. */
function declaredClumps(
  declared: ReadonlyMap<string, readonly number[]>,
  drawn: readonly number[],
): { name: string; members: readonly number[] }[] {
  const position = new Map(drawn.map((index, at) => [index, at]));
  return [...declared]
    .map(([name, indices]) => ({
      name,
      members: indices.map(index => position.get(index)).filter(at => at !== undefined),
    }))
    .filter(({ members }) => members.length > 0);
}

/** Which third of an axis a place between 0 and 1 is in. */
function third(place: number): 0 | 1 | 2 {
  return place < 1 / 3 ? 0 : place <= 2 / 3 ? 1 : 2;
}
