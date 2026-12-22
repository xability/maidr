import type { HeatmapClusters } from '@type/grammar';

/** A run of neighbouring rows or columns that belong to one cluster. */
export interface ClusterRun {
  /** What the cluster is called. */
  name: string;
  /** The first row or column of the run. */
  start: number;
  /** The last row or column of the run, itself included. */
  end: number;
}

/**
 * One cluster name as the producer wrote it, or `null` for none.
 *
 * A number is a name too: `cutree()` and scikit-learn's `labels_` number
 * their clusters.
 *
 * @param value - The entry to read
 * @returns The name, or null when the entry names no cluster
 */
function clusterName(value: unknown): string | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : null;
  }
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

/**
 * Reads which cluster each row or column of a heatmap belongs to.
 *
 * @param clusters - The producer's `xClusters` or `yClusters`: a list in the
 *   order of the labels, or an object from label to cluster name
 * @param labels - The labels of the axis, in the payload's order
 * @param field - The field's name, for the warning
 * @returns One name or `null` per label, or `undefined` where the producer
 *   gave no clusters, or gave some that do not fit the labels
 */
export function heatmapClusters(
  clusters: HeatmapClusters | null | undefined,
  labels: readonly unknown[],
  field: string,
): (string | null)[] | undefined {
  if (clusters === undefined || clusters === null) {
    return undefined;
  }

  if (typeof clusters !== 'object') {
    console.warn(`[Heatmap] ${field} ignored: expected a list of names, or an object from label to name.`);
    return undefined;
  }

  if (Array.isArray(clusters)) {
    if (clusters.length !== labels.length) {
      console.warn(`[Heatmap] ${field} ignored: expected ${labels.length} names, one per label, and got ${clusters.length}.`);
      return undefined;
    }
    const named = clusters.map(clusterName);
    return named.some(name => name !== null) ? named : undefined;
  }

  const byLabel = clusters as Readonly<Record<string, unknown>>;
  const named = labels.map((label) => {
    const key = String(label);
    return Object.hasOwn(byLabel, key) ? clusterName(byLabel[key]) : null;
  });
  if (named.every(name => name === null)) {
    if (Object.keys(byLabel).length > 0) {
      console.warn(`[Heatmap] ${field} ignored: none of its keys is a label of that axis.`);
    }
    return undefined;
  }
  return named;
}

/**
 * The clusters of one axis, each a run of neighbours with one name.
 *
 * Runs rather than names, because a cluster is what is drawn side by side: a
 * name given to rows in two places marks two blocks, and each is a place to
 * go.
 *
 * @param clusters - One name or `null` per row or column
 * @returns The runs, in the same order; the rows or columns of no cluster
 *   are in none
 */
export function clusterRuns(clusters: readonly (string | null)[]): ClusterRun[] {
  const runs: ClusterRun[] = [];
  clusters.forEach((name, index) => {
    if (name === null) {
      return;
    }
    const last = runs.at(-1);
    if (last !== undefined && last.name === name && last.end === index - 1) {
      last.end = index;
    } else {
      runs.push({ name, start: index, end: index });
    }
  });
  return runs;
}
