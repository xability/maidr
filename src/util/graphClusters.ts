/**
 * Clusters: the parts of a graph whose nodes are linked to one another more
 * than to the rest of it.
 *
 * A sighted reader sees them at once, as clumps, because a force layout pulls
 * linked nodes together. Nothing in the data declares them, so they are found
 * here by the Louvain method: every node starts alone, moves to whichever
 * neighbouring cluster raises the modularity most, and the clusters found are
 * then merged into single nodes and the pass repeated until nothing moves.
 *
 * Nodes are visited in index order rather than the usual random one, so one
 * graph always gives one answer: a reader who comes back to a chart must find
 * the clusters where they left them.
 */

/** Passes over the nodes before a level is taken as settled. */
const MAX_PASSES = 50;

/** The least gain that counts as one, so rounding cannot move a node forever. */
const MIN_GAIN = 1e-10;

/** A partition of a graph's nodes. */
export interface Clustering {
  /** Which cluster each node is in, numbered from 0 with none empty. */
  readonly clusterOf: readonly number[];
  /**
   * How much more linked the clusters are inside than links placed at random
   * would make them: 0 for no structure, and rarely over 0.7.
   */
  readonly modularity: number;
}

/** A graph between levels, whose merged nodes can carry links to themselves. */
interface Level {
  /** Each node's neighbours, itself excluded, with the weight between them. */
  readonly links: readonly ReadonlyMap<number, number>[];
  /** The total weight of every node's links, inner links counted twice. */
  readonly degree: readonly number[];
}

/**
 * Finds the clusters of an undirected graph.
 *
 * @param adjacency - Each node's neighbours, every link listed from both ends,
 *   with no node its own neighbour
 * @param weights - The weight of each of those links, in the same shape and
 *   not negative. Left out, every link counts the same
 * @returns The clusters, and how distinct they are
 */
export function findClusters(
  adjacency: readonly (readonly number[])[],
  weights?: readonly (readonly number[])[],
): Clustering {
  const links = adjacency.map((neighbours, node) =>
    new Map(neighbours.map((other, at) => [other, weights?.[node][at] ?? 1])));
  const degree = links.map(own => [...own.values()].reduce((sum, weight) => sum + weight, 0));
  const total = degree.reduce((sum, one) => sum + one, 0);
  let clusterOf = adjacency.map((_, node) => node);
  if (total <= 0) {
    return { clusterOf, modularity: 0 };
  }

  let level: Level = { links, degree };
  for (;;) {
    const { moved, partOf, count } = settle(level, total);
    if (!moved) {
      break;
    }
    clusterOf = clusterOf.map(part => partOf[part]);
    level = merge(level, partOf, count);
  }

  // What is left after the last merge: each node is a cluster, and whatever
  // of its degree does not leave it is the weight inside.
  const modularity = level.degree.reduce((sum, own, node) => {
    const leaving = [...level.links[node].values()].reduce((out, weight) => out + weight, 0);
    return sum + (own - leaving) / total - (own / total) ** 2;
  }, 0);
  return { clusterOf, modularity };
}

/**
 * Moves each node to its best neighbouring cluster until none gains by moving.
 *
 * @param level - The graph
 * @param total - Twice the weight of every link
 * @returns Whether any node moved, and the clusters, numbered from 0
 */
function settle(
  level: Level,
  total: number,
): { moved: boolean; partOf: number[]; count: number } {
  const { links, degree } = level;
  const part = links.map((_, node) => node);
  const partDegree = [...degree];
  let moved = false;

  for (let pass = 0; pass < MAX_PASSES; pass++) {
    let changed = false;
    for (let node = 0; node < links.length; node++) {
      const home = part[node];
      const toward = new Map<number, number>([[home, 0]]);
      for (const [other, weight] of links[node]) {
        toward.set(part[other], (toward.get(part[other]) ?? 0) + weight);
      }

      partDegree[home] -= degree[node];
      const gainOf = (one: number): number =>
        (toward.get(one) ?? 0) - (degree[node] * partDegree[one]) / total;
      let best = home;
      let bestGain = gainOf(home);
      for (const one of toward.keys()) {
        const gain = gainOf(one);
        if (gain > bestGain + MIN_GAIN * total) {
          best = one;
          bestGain = gain;
        }
      }
      partDegree[best] += degree[node];
      if (best !== home) {
        part[node] = best;
        changed = true;
        moved = true;
      }
    }
    if (!changed) {
      break;
    }
  }

  const numbers = new Map<number, number>();
  const partOf = part.map((one) => {
    const number = numbers.get(one) ?? numbers.size;
    numbers.set(one, number);
    return number;
  });
  return { moved, partOf, count: numbers.size };
}

/**
 * Turns each cluster into one node.
 *
 * @param level - The graph
 * @param partOf - Which cluster each of its nodes is in
 * @param count - How many clusters there are
 * @returns The smaller graph
 */
function merge(level: Level, partOf: readonly number[], count: number): Level {
  const links = Array.from({ length: count }, () => new Map<number, number>());
  const degree = Array.from({ length: count }, () => 0);
  level.links.forEach((own, node) => {
    const from = partOf[node];
    degree[from] += level.degree[node];
    for (const [other, weight] of own) {
      const to = partOf[other];
      if (to !== from) {
        links[from].set(to, (links[from].get(to) ?? 0) + weight);
      }
    }
  });
  return { links, degree };
}
