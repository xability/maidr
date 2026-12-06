import type { SegmentedPoint } from '@type/grammar';

/**
 * The bin ranges a producer may give a segmented bar or a heatmap, so that
 * MAIDR words them itself, as it words a histogram's bins: with the
 * translated `text.rangeThrough` and the axis's own format. Without them a
 * producer had to write each range as text, in one language.
 *
 * Both fields are optional, and a layer without them reads as before.
 */

/** A bin's two edges, the lower first. */
export interface BinRange {
  min: number;
  max: number;
}

/**
 * The bin a segmented bar point covers on its binned axis.
 *
 * @param point - The point
 * @param sideways - Whether the bars lie along the x axis, so that the bins
 *   are on y
 * @returns The bin, or `undefined` unless the point carries both edges on
 *   that axis as finite numbers
 */
export function segmentedBin(point: SegmentedPoint, sideways: boolean): BinRange | undefined {
  const low = sideways ? point.yMin : point.xMin;
  const high = sideways ? point.yMax : point.xMax;
  if (typeof low !== 'number' || typeof high !== 'number'
    || !Number.isFinite(low) || !Number.isFinite(high)) {
    return undefined;
  }
  return { min: Math.min(low, high), max: Math.max(low, high) };
}

/**
 * The bin each label of a heatmap's columns or rows covers.
 *
 * @param edges - The edges as the producer gave them, one more than the
 *   labels: label `i` lies between `edges[i]` and `edges[i + 1]`, in either
 *   order
 * @param labels - How many labels the edges bound
 * @returns One bin per label, or `undefined` when there are no edges, or
 *   they are not `labels + 1` finite numbers
 */
export function heatmapBins(edges: unknown, labels: number): BinRange[] | undefined {
  if (!Array.isArray(edges) || edges.length !== labels + 1
    || !edges.every(edge => typeof edge === 'number' && Number.isFinite(edge))) {
    return undefined;
  }
  const numbers = edges as number[];
  return numbers.slice(1).map((high, index) => ({
    min: Math.min(numbers[index], high),
    max: Math.max(numbers[index], high),
  }));
}
