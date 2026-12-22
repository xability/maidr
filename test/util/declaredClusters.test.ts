import type { MaidrLayer } from '@type/grammar';
import { describe, expect, it } from '@jest/globals';
import { TraceType } from '@type/grammar';
import { clusterTitle, declaredClusters } from '@util/declaredClusters';

function named(label: string, levels: string[] = ['a', 'b']): MaidrLayer {
  return {
    id: 'cloud',
    type: TraceType.SCATTER,
    axes: {},
    scatterGroups: { label },
    data: levels.map((zGroup, x) => ({ x, y: x, zGroup })),
  };
}

describe('declaredClusters', () => {
  it.each([
    'cluster',
    'Clusters',
    'cluster_id',
    'Cluster ID',
    'cluster.label',
    'k-means cluster',
    'kmeans_cluster',
    'factor(km$cluster)',
    'as.factor(fit$cluster)',
    'Clúster',
    '군집',
    '고객군집',
    '클러스터 번호',
    'クラスタ',
    '聚类',
  ])('takes a legend titled %s for clusters', (label) => {
    expect([...declaredClusters(named(label))!.keys()]).toEqual(['a', 'b']);
  });

  it.each(['species', 'cluster size', 'clustering coefficient', 'distance to cluster centre', 'blockbuster', ''])(
    'does not take one titled "%s"',
    (label) => {
      expect(declaredClusters(named(label))).toBeNull();
    },
  );

  it('needs every value to be called a cluster where the title does not say', () => {
    expect(declaredClusters(named('', ['Cluster 1', 'cluster_B', 'Noise']))?.size).toBe(2);
    expect(declaredClusters(named('', ['Cluster 1', 'Control']))).toBeNull();
    expect(declaredClusters(named('', ['Noise', '-1']))).toBeNull();
  });

  it('puts the word cluster before a name that says nothing alone', () => {
    expect(['2', 'B', 'Cluster 2', 'Savers'].map(clusterTitle)).toEqual(['Cluster 2', 'Cluster B', 'Cluster 2', 'Savers']);
  });
});
