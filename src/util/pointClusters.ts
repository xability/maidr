import { MathUtil } from '@util/math';

/** Where a point is, in units of the plot's own width and height. */
export interface PlanePoint {
  readonly x: number;
  readonly y: number;
}

/** The fewest points a cloud needs before it is looked at for clusters. */
const MIN_POINTS = 16;

/** The fewest points that are a cluster rather than a few stray points. */
const MIN_CLUSTER = 5;

/** The least share of the cloud that is a cluster. */
const MIN_SHARE = 0.05;

/**
 * How many times wider than the spacing inside a cluster the gap around it
 * has to be, which is where the points are a quarter as dense or less: twice
 * where they fill an area, and five times where they lie along a line, on
 * which wide gaps come by chance. Clouds with no clusters in them -- even,
 * bell-shaped, skewed, along a line -- are then rarely split, as
 * `test/util/pointClusters.test.ts` checks.
 */
const GAP_RATIO = { area: 2, line: 5 };

/**
 * The most points clusters are looked for among. Every pair is compared, on
 * a key press, so a larger cloud is read from this many of its points, drawn
 * at random, and the rest join the clusters those are in.
 */
const MAX_SAMPLE = 2000;

/** A clump of points while the cloud is being joined up. */
interface Clump {
  /** The points in it, as positions in the sample. */
  members: number[];
  /** The clusters found in it so far; none until it is big enough to be one. */
  clusters: number[][];
  /**
   * The gap its one cluster stands apart across, and how many points that was
   * read from: read again only once the cluster has grown by a tenth.
   */
  apart: { gap: number; count: number };
}

/** How far a point is from its neighbours. */
interface Spacing {
  /** The distance to the k-th nearest. */
  readonly full: number;
  /** The distance to the one half as many away. */
  readonly half: number;
}

/**
 * The clusters a cloud of points falls into, as a sighted reader sees them:
 * dense patches with emptier space between.
 *
 * Points are joined nearest first, each distance widened to at least how far
 * apart the points around its ends are, so a thin trail of points does not
 * bridge two patches (the mutual reachability distance of HDBSCAN). Two
 * patches that meet are two clusters when the gap between them is
 * enough times the usual spacing within each ({@link GAP_RATIO}), and one
 * otherwise.
 *
 * @param points - The points, with both axes scaled to the plot
 * @returns The clusters, as positions in `points`, in no particular order;
 *   none when the cloud does not fall into two or more
 */
export function pointClusters(points: readonly PlanePoint[]): number[][] {
  if (points.length < MIN_POINTS) {
    return [];
  }
  const sample = sampleOf(points.length);
  const at = sample.map(index => points[index]);
  const spacing = spacings(at);
  const clusters = joinUp(at, spacing);
  if (clusters.length < 2) {
    return [];
  }
  const seeds = clusters.map(members => members.map(member => at[member]));
  // The thin edge of a dense cluster is spaced wider than its middle, and is
  // still the cluster to the eye.
  const reach = clusters.map((members, index) =>
    Math.max(gapAround(members.map(member => spacing[member])), breadth(seeds[index])));
  return gather(points, seeds, reach);
}

/**
 * How much further away twice as many neighbours are: twice as far along a
 * line, and about one and a half times as far across an area.
 */
const LINE_GROWTH = 2;
const AREA_GROWTH = 1.5;

/**
 * How wide a gap has to be to set a cluster apart.
 *
 * @param spacing - The spacing at each of the cluster's points
 * @returns The width, in units of the plot
 */
function gapAround(spacing: readonly Spacing[]): number {
  const usual = median(spacing.map(({ full }) => full));
  const growth = usual / median(spacing.map(({ half }) => half));
  const { area, line } = GAP_RATIO;
  const alongLine = MathUtil.clamp((growth - AREA_GROWTH) / (LINE_GROWTH - AREA_GROWTH), 0, 1);
  return usual * (area + (line - area) * alongLine);
}

/**
 * How wide a cluster is across its narrow side: one standard deviation, so a
 * long thin cluster is thin.
 */
function breadth(points: readonly PlanePoint[]): number {
  const mean = (of: (point: PlanePoint) => number): number =>
    points.reduce((sum, point) => sum + of(point), 0) / points.length;
  const x = mean(point => point.x);
  const y = mean(point => point.y);
  const xx = mean(point => (point.x - x) ** 2);
  const yy = mean(point => (point.y - y) ** 2);
  const xy = mean(point => (point.x - x) * (point.y - y));
  // The smaller eigenvalue of the covariance.
  return Math.sqrt(Math.max(0, (xx + yy) / 2 - Math.hypot((xx - yy) / 2, xy)));
}

function median(values: number[]): number {
  return values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
}

/**
 * Which points to look for clusters among: all of them, or a random draw that
 * is the same every time, so a chart always reads the same.
 */
function sampleOf(count: number): number[] {
  const order = Array.from({ length: count }, (_, index) => index);
  if (count <= MAX_SAMPLE) {
    return order;
  }
  let state = 1;
  for (let drawn = 0; drawn < MAX_SAMPLE; drawn++) {
    state = (state * 48271) % 2147483647;
    const other = drawn + state % (count - drawn);
    [order[drawn], order[other]] = [order[other], order[drawn]];
  }
  return order.slice(0, MAX_SAMPLE);
}

/**
 * How far apart the points around each point are: the distance to its k-th
 * nearest. Never less than one step of the values along the axes, or rounded
 * data, piled up on a few positions, would be a cluster at every one.
 */
function spacings(points: readonly PlanePoint[]): Spacing[] {
  const step = Math.hypot(usualStep(points.map(p => p.x)), usualStep(points.map(p => p.y)));
  const k = 2 * Math.max(2, Math.round(Math.log(points.length) / 2));
  return points.map((from) => {
    const nearest = Array.from({ length: k }, () => Number.POSITIVE_INFINITY);
    for (const to of points) {
      const distance = to === from ? Number.POSITIVE_INFINITY : (to.x - from.x) ** 2 + (to.y - from.y) ** 2;
      if (distance < nearest[k - 1]) {
        let place = k - 1;
        for (; place > 0 && nearest[place - 1] > distance; place--) {
          nearest[place] = nearest[place - 1];
        }
        nearest[place] = distance;
      }
    }
    return {
      full: Math.max(step, Math.sqrt(nearest[k - 1])),
      half: Math.max(step, Math.sqrt(nearest[k / 2 - 1])),
    };
  });
}

/** The usual step between neighbouring values on an axis. */
function usualStep(values: number[]): number {
  const distinct = [...new Set(values)].sort((a, b) => a - b);
  return distinct.length < 2 ? 0 : median(distinct.slice(1).map((value, index) => value - distinct[index]));
}

/** The shortest links that join every point, shortest first. */
function shortestLinks(
  points: readonly PlanePoint[],
  spacing: readonly Spacing[],
): { a: number; b: number; length: number }[] {
  const nearest = points.map(() => ({ from: 0, length: Number.POSITIVE_INFINITY }));
  const waiting = [...points.keys()].slice(1);
  const links = [];
  for (let last = 0; waiting.length > 0;) {
    let place = 0;
    for (let at = 0; at < waiting.length; at++) {
      const one = waiting[at];
      const apart = Math.sqrt((points[one].x - points[last].x) ** 2 + (points[one].y - points[last].y) ** 2);
      const length = Math.max(apart, spacing[one].full, spacing[last].full);
      if (length < nearest[one].length) {
        nearest[one] = { from: last, length };
      }
      if (nearest[one].length < nearest[waiting[place]].length) {
        place = at;
      }
    }
    const next = waiting[place];
    links.push({ a: nearest[next].from, b: next, length: nearest[next].length });
    waiting[place] = waiting[waiting.length - 1];
    waiting.pop();
    last = next;
  }
  return links.sort((a, b) => a.length - b.length);
}

/** Joins the points nearest first, and keeps the clumps that met across a gap. */
function joinUp(points: readonly PlanePoint[], spacing: readonly Spacing[]): number[][] {
  const size = Math.max(MIN_CLUSTER, Math.ceil(points.length * MIN_SHARE));
  const clumpOf: Clump[] = points.map((_, index) => ({ members: [index], clusters: [], apart: { gap: 0, count: 0 } }));
  const standsApart = (clump: Clump, gap: number): boolean => {
    if (clump.clusters.length !== 1) {
      return clump.clusters.length > 1;
    }
    const [cluster] = clump.clusters;
    if (cluster.length > clump.apart.count * 1.1) {
      clump.apart = { gap: gapAround(cluster.map(member => spacing[member])), count: cluster.length };
    }
    return gap >= clump.apart.gap;
  };

  for (const { a, b, length } of shortestLinks(points, spacing)) {
    const [large, small] = clumpOf[a].members.length >= clumpOf[b].members.length
      ? [clumpOf[a], clumpOf[b]]
      : [clumpOf[b], clumpOf[a]];
    if (small.clusters.length === 0) {
      // Loose points: more of the clump, unless they only met it across a gap.
      const single = large.clusters.length === 1 && !standsApart(large, length);
      if (single) {
        large.clusters[0].push(...small.members);
      }
    } else if (standsApart(large, length) && standsApart(small, length)) {
      large.clusters.push(...small.clusters);
    } else if (large.clusters.length === 1 && small.clusters.length === 1) {
      large.clusters[0].push(...small.clusters[0]);
    } else if (large.clusters.length === 1) {
      large.clusters = small.clusters;
    }
    large.members.push(...small.members);
    for (const member of small.members) {
      clumpOf[member] = large;
    }
    if (large.clusters.length === 0 && large.members.length >= size) {
      large.clusters.push([...large.members]);
    }
  }
  return clumpOf[0].clusters;
}

/**
 * Every point within a cluster's reach of one of its seeds, given to the
 * cluster it is nearest to. A point in reach of none is in no cluster.
 */
function gather(
  points: readonly PlanePoint[],
  seeds: readonly (readonly PlanePoint[])[],
  reach: readonly number[],
): number[][] {
  // Seeds are looked up by square, so that a point is compared only with
  // those around it.
  const side = Math.max(...reach, Number.EPSILON);
  const across = Math.ceil(1 / side) + 3;
  const squareOf = ({ x, y }: PlanePoint): number => Math.floor(x / side) + Math.floor(y / side) * across;
  const squares = new Map<number, { at: PlanePoint; cluster: number }[]>();
  seeds.forEach((members, cluster) => {
    for (const at of members) {
      const key = squareOf(at);
      const square = squares.get(key);
      if (square) {
        square.push({ at, cluster });
      } else {
        squares.set(key, [{ at, cluster }]);
      }
    }
  });

  const within = reach.map(distance => distance ** 2);
  const clusters: number[][] = seeds.map(() => []);
  points.forEach((point, index) => {
    let nearest = Number.POSITIVE_INFINITY;
    let own = -1;
    const home = squareOf(point);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const { at, cluster } of squares.get(home + dx + dy * across) ?? []) {
          const apart = (at.x - point.x) ** 2 + (at.y - point.y) ** 2;
          if (apart < nearest && apart <= within[cluster]) {
            nearest = apart;
            own = cluster;
          }
        }
      }
    }
    if (own !== -1) {
      clusters[own].push(index);
    }
  });
  return clusters;
}
