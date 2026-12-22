import type { HeatmapClusters, HeatmapData } from '../../type/grammar';

/** The clusters an author gave a heatmap's columns and rows. */
export interface HeatmapClusterOptions {
  /**
   * The cluster of each column: an object from column label to cluster name,
   * or a list of names in the order the columns are drawn, left to right.
   */
  xClusters?: HeatmapClusters;
  /**
   * The cluster of each row: an object from row label to cluster name, or a
   * list of names in the order the rows are drawn, top to bottom.
   */
  yClusters?: HeatmapClusters;
}

/**
 * Adds the author's clusters to a heatmap's data.
 *
 * Passed through as written: `Heatmap` matches them to the labels and warns
 * about any that do not fit, so every adapter reads them the same way.
 *
 * @param data - The heatmap as the adapter read it off the chart
 * @param clusters - What the author declared, if anything
 * @returns The data, unchanged when nothing was declared
 */
export function withHeatmapClusters(
  data: HeatmapData,
  clusters: HeatmapClusterOptions | null | undefined,
): HeatmapData {
  const { xClusters, yClusters } = clusters ?? {};
  return {
    ...data,
    ...(xClusters ? { xClusters } : {}),
    ...(yClusters ? { yClusters } : {}),
  };
}
