import type { MaidrLayer } from '@type/grammar';

/**
 * A scatter's axes, with each one the chart draws on a logarithmic scale
 * declared so. The core cuts such a layer's grid evenly along the axis as it
 * is drawn, where cells even in value would hold most of the points in one.
 *
 * @param axes - The layer's axes
 * @param log - Which of the two drawn axes is logarithmic
 * @param log.x - Whether the x axis is
 * @param log.y - Whether the y axis is
 * @returns The axes, unchanged when neither is logarithmic
 */
export function withLogScale(
  axes: MaidrLayer['axes'],
  log: { x: boolean; y: boolean },
): MaidrLayer['axes'] {
  if (!log.x && !log.y)
    return axes;
  return {
    ...axes,
    ...(log.x ? { x: { ...axes?.x, scale: 'log' } } : {}),
    ...(log.y ? { y: { ...axes?.y, scale: 'log' } } : {}),
  };
}
