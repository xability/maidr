/**
 * What every mark conversion of the Observable Plot adapter shares.
 */

import type { PercentileBandPlan } from '@adapters/shared/percentileBandOption';
import type { AxisFormat, MaidrLayer } from '@type/grammar';
import type { Shades } from './color';
import type { PlotScale, PlotScales } from './types';

/**
 * Everything a mark conversion needs that is not the mark itself.
 */
export interface ConversionContext {
  /** The plot's scales, after any tick-derived fallback. */
  scales: PlotScales;
  /** Id stamped on the plot's `<svg>`, which scopes every selector. */
  containerId: string;
  /** Axis labels, resolved from options or the rendered axis. */
  axes: { x?: string; y?: string; z?: string };
  /** Caller-supplied trace-type overrides, keyed by Plot's mark label. */
  markTypes: Record<string, string>;
  /** Which axes carry dates, and so need a date format on the announcement. */
  temporal: { x: boolean; y: boolean };
  /**
   * Which axes the chart draws but no scale could be read for.
   *
   * A chart with a single axis has no scale for the other, and so has one
   * whose other axis could not be fitted. Only the first is one-dimensional.
   */
  unread: { x: boolean; y: boolean };
  /** Running count of emitted layers, used to make selector tokens unique. */
  layerCount: number;
  /**
   * What each drawn point *is*, keyed by the element that draws it.
   *
   * Filled by {@link labelOverlays} from a `text` mark that turned out to be
   * another mark's labels rather than a series of its own. A mark that names
   * its own points -- a tree's dots carry the node path in a `<title>` --
   * needs no entry here; {@link markName} finds those on the element.
   */
  pointNames: Map<Element, string>;
  /** What the colour scale encodes, as its legend names it. */
  colorLabel?: string;
  /** The fan charts the caller declared, validated. */
  fans: PercentileBandPlan[];
}

/** What the only category of a chart without a category axis is called. */
export const LONE_CATEGORY = 'All';

/** A converted mark: its layer, and any series names it contributed. */
export interface ConvertedMark {
  layer: MaidrLayer;
  legend: string[];
  /**
   * What the layer is on its own, before the marks around it are looked at.
   *
   * `interval` draws only the bounds of something, whose estimate another mark
   * may hold. `position` draws only where something is, the way a reference
   * line also does, so it is data only where no other mark is.
   */
  role?: 'interval' | 'position';
}

/**
 * The format a temporal axis is announced in: a date, in the zone the scale
 * draws its ticks in.
 *
 * A `utc` scale, which Plot gives dates unless told otherwise, draws them in
 * UTC, and a `time` scale in the reader's own zone. Read in the reader's zone,
 * a `utc` axis's midnight was the day before anywhere west of Greenwich: a
 * point the axis draws on Jan 15 was announced as Jan 14 in Chicago.
 *
 * @param scale - The temporal scale.
 * @returns The format.
 */
export function dateFormat(scale: PlotScale | undefined): AxisFormat {
  return scale?.type === 'utc'
    ? { type: 'date', dateOptions: { timeZone: 'UTC' } }
    : { type: 'date' };
}

/**
 * Builds a layer's axis configuration from the resolved labels.
 *
 * A temporal axis also carries a `date` format, from {@link dateFormat}. Its
 * values travel as epoch milliseconds — a trace's point types are numeric
 * because the value has to drive sonification and the min/max range — and the
 * format is what turns them back into dates when they are announced.
 *
 * @param context - The conversion context.
 * @param depth   - What the chart calls the layer's third dimension, when it
 *                  has one. The caller's own name for it comes first.
 * @returns The axes object, or `undefined` when nothing is known about them.
 */
export function axisConfig(context: ConversionContext, depth?: string): MaidrLayer['axes'] {
  const { x, y } = context.axes;
  const z = context.axes.z ?? depth;
  const xAxis = x || context.temporal.x
    ? { ...(x ? { label: x } : {}), ...(context.temporal.x ? { format: dateFormat(context.scales.x) } : {}) }
    : undefined;
  const yAxis = y || context.temporal.y
    ? { ...(y ? { label: y } : {}), ...(context.temporal.y ? { format: dateFormat(context.scales.y) } : {}) }
    : undefined;
  if (!xAxis && !yAxis && !z)
    return undefined;
  return {
    ...(xAxis ? { x: xAxis } : {}),
    ...(yAxis ? { y: yAxis } : {}),
    ...(z ? { z: { label: z } } : {}),
  };
}

/**
 * The axes of a layer whose value is a colour: {@link axisConfig}, with the
 * colours' own name and the format that names their classes.
 *
 * @param context - The conversion context.
 * @param shades  - What was read from the colours.
 * @returns The axes object, or `undefined` when nothing is known about them.
 */
export function shadeAxes(context: ConversionContext, shades: Pick<Shades, 'format'>): MaidrLayer['axes'] {
  const axes = axisConfig(context, context.colorLabel);
  return shades.format ? { ...axes, z: { ...axes?.z, format: shades.format } } : axes;
}
