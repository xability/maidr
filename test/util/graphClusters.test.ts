import { describe, expect, test } from '@jest/globals';
import { findClusters, isBeyondChance } from '@util/graphClusters';

/**
 * An undirected adjacency list from edge pairs, listing each edge from both ends.
 * @param n - How many nodes
 * @param edges - The edges, as index pairs
 * @returns Each node's neighbours
 */
function undirected(n: number, edges: [number, number][]): number[][] {
  const adjacency: number[][] = Array.from({ length: n }, () => []);
  for (const [a, b] of edges) {
    adjacency[a].push(b);
    adjacency[b].push(a);
  }
  return adjacency;
}

/** Two all-linked squares, 0-3 and 4-7, joined by one link. */
const TWO_SQUARES: [number, number][] = [
  [0, 1],
  [0, 2],
  [0, 3],
  [1, 2],
  [1, 3],
  [2, 3],
  [4, 5],
  [4, 6],
  [4, 7],
  [5, 6],
  [5, 7],
  [6, 7],
  [3, 4],
];

describe('findClusters', () => {
  test('should part two squares joined by one link', () => {
    const { clusterOf, modularity } = findClusters(undirected(8, TWO_SQUARES));

    expect(clusterOf).toEqual([0, 0, 0, 0, 1, 1, 1, 1]);
    // 12 of 13 links inside, each half holding half of every degree.
    expect(modularity).toBeCloseTo(12 / 13 - 0.5);
  });

  test('should merge clusters over more than one level', () => {
    // A ring of 24 settles into short arcs first, and those then merge.
    const ring = undirected(24, Array.from({ length: 24 }, (_, i): [number, number] => [i, (i + 1) % 24]));

    const { clusterOf, modularity } = findClusters(ring);
    const sizes = new Map<number, number>();
    clusterOf.forEach(one => sizes.set(one, (sizes.get(one) ?? 0) + 1));
    const count = sizes.size;

    expect(Math.min(...sizes.values())).toBeGreaterThan(2);
    // What the merged levels report is the partition's own modularity.
    const inside = clusterOf.filter((one, i) => one === clusterOf[(i + 1) % 24]).length;
    const expected = inside / 24 - [...sizes.values()].reduce((sum, size) => sum + (size / 24) ** 2, 0);
    expect(count).toBeGreaterThan(1);
    expect(modularity).toBeCloseTo(expected);
  });

  test('should find no clusters where every node is linked to every other', () => {
    const complete = undirected(6, [0, 1, 2, 3, 4, 5].flatMap(a =>
      [0, 1, 2, 3, 4, 5].filter(b => b > a).map((b): [number, number] => [a, b])));

    const { clusterOf, modularity } = findClusters(complete);

    expect(new Set(clusterOf).size).toBe(1);
    expect(modularity).toBeCloseTo(0);
  });

  test('should follow the weights where links alone say nothing', () => {
    const nodes = [0, 1, 2, 3, 4, 5];
    const adjacency = nodes.map(a => nodes.filter(b => b !== a));
    const weights = adjacency.map((own, a) => own.map(b => ((a < 3) === (b < 3) ? 10 : 1)));

    expect(findClusters(adjacency, weights).clusterOf).toEqual([0, 0, 0, 1, 1, 1]);
  });

  test('should leave unlinked nodes alone', () => {
    expect(findClusters([[], []])).toEqual({ clusterOf: [0, 1], modularity: 0 });
  });
});

describe('isBeyondChance', () => {
  test('should turn down graphs linked at random', () => {
    let state = 7;
    const random = (): number => {
      state = (state * 16807) % 2147483647;
      return state / 2147483647;
    };
    let accepted = 0;
    for (let graph = 0; graph < 100; graph++) {
      const pairs = new Map<number, [number, number]>();
      while (pairs.size < 60) {
        const a = Math.floor(random() * 30);
        const b = Math.floor(random() * 30);
        if (a < b) {
          pairs.set(a * 30 + b, [a, b]);
        }
      }
      const adjacency = undirected(30, [...pairs.values()]);
      accepted += isBeyondChance(adjacency, undefined, findClusters(adjacency).modularity) ? 1 : 0;
    }

    expect(accepted).toBeLessThanOrEqual(5);
  });

  test('should accept two squares joined by one link', () => {
    const adjacency = undirected(8, TWO_SQUARES);

    expect(isBeyondChance(adjacency, undefined, findClusters(adjacency).modularity)).toBe(true);
  });
});
