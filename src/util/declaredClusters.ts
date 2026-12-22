import type { MaidrLayer, ScatterPoint } from '@type/grammar';
import type { TextState } from '@type/state';
import { t } from '@util/i18n';
import { scatterGroup, scatterGroups } from './scatterGroup';

/** What a cluster is called, in the languages charts are often labelled in. */
const CLUSTER = '(?:cl[uú]ster(?:es|s)?|클러스터|군집|クラスター?|聚类|क्लस्टर)';

/** Where the word starts: these scripts join it to the one before. */
const START = '(?:^|[^\\p{L}]|(?=[군클ク聚]))';

/**
 * A legend title that says its values are clusters: `cluster`, `cluster_id`,
 * `k-means cluster`, `factor(km$cluster)`. Not one that measures clusters,
 * such as `cluster size`.
 */
const CLUSTER_TITLE = new RegExp(
  `${START}${CLUSTER}(?:[\\s_.-]*(?:ids?|labels?|no\\.?|numbers?|names?|assignments?|번호|番号))?[\\s)\\]]*$`,
  'iu',
);

/** A value that is a cluster by its own name: `Cluster 2`, `cluster_a`. */
const CLUSTER_NAME = new RegExp(`^${CLUSTER}[\\s_.#-]*[\\p{L}\\p{N}]{1,3}$`, 'iu');

/** What clustering methods call the points they put in no cluster. */
const NO_CLUSTER = /^(?:-1(?:\.0+)?|noise|outliers?|unassigned|unclustered|no cluster|노이즈|잡음|이상치|ノイズ|外れ値|噪声)$/i;

/** More numbers than this are a measurement, not the numbers of clusters. */
const MAX_NUMBERED = 50;

/**
 * The clusters the chart itself puts its points in, in place of those maidr
 * would find: an analyst's clusters often touch or overlap, and only the
 * chart knows them.
 *
 * A point's own `cluster` says so outright. Failing that, a legend does whose
 * title or values are called clusters, which is how charts coloured by a
 * clustering come from every library.
 *
 * @param layer - A scatter layer
 * @returns The points of each cluster by its name, without those in none; or
 *   null when the chart says nothing of clusters
 */
export function declaredClusters(layer: MaidrLayer): ReadonlyMap<string, readonly number[]> | null {
  const data = layer.data as ScatterPoint[];
  if (data.some(point => clusterName(point.cluster) !== undefined)) {
    return byName(data.map(point => clusterName(point.cluster)));
  }

  const groups = scatterGroups(layer, false);
  if (groups) {
    const levels = [...new Set(data.map(scatterGroup))].filter(level => level !== undefined);
    const named = levels.filter(level => !NO_CLUSTER.test(level));
    return CLUSTER_TITLE.test(groups.label ?? '')
      || (named.length > 0 && named.every(level => CLUSTER_NAME.test(level)))
      ? byName(data.map(scatterGroup))
      : null;
  }

  const numbers = new Set(data.map(point => point.z).filter(z => Number.isFinite(z)));
  return CLUSTER_TITLE.test(layer.axes?.z?.label ?? '')
    && numbers.size > 0 && numbers.size <= MAX_NUMBERED && [...numbers].every(Number.isInteger)
    ? byName(data.map(point => clusterName(point.z)))
    : null;
}

function clusterName(value: unknown): string | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? String(value)
    : typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function byName(names: readonly (string | undefined)[]): Map<string, number[]> {
  const clusters = new Map<string, number[]>();
  for (const [index, name] of names.entries()) {
    if (name === undefined || NO_CLUSTER.test(name)) {
      continue;
    }
    const members = clusters.get(name);
    if (members) {
      members.push(index);
    } else {
      clusters.set(name, [index]);
    }
  }
  return clusters;
}

/**
 * What a declared cluster is called in speech: its own name, or the word
 * cluster before a name that says nothing alone, such as `2` or `B`.
 *
 * @param name - The name the chart gives it
 * @returns The words
 */
export function clusterTitle(name: string): string {
  return /^(?:[\d.]+|[\p{L}\p{N}]{1,2})$/u.test(name) ? t('model.clusterNamed', { name }) : name;
}

/**
 * Which cluster the reader is on: its name, where the chart gives one, and
 * its place among them from left to right.
 *
 * @param cluster - The cluster
 * @returns The words
 */
export function clusterPosition(cluster: NonNullable<TextState['cluster']>): string {
  const { name, index, total } = cluster;
  return name === undefined
    ? t('text.clusterPosition', { index, total })
    : `${name}, ${t('text.indexOfSize', { index, size: total })}`;
}
