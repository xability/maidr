/**
 * Positions that are `Date`s, read as the dates a time scale draws.
 *
 * A time series is handed to D3 as `Date`s (`d3.timeParse`, `d3.scaleTime`),
 * and an accessor hands the binder the same `Date`. The binders passed it on
 * as it was. Written to the `maidr-data` attribute it became JSON, which is
 * its ISO form in UTC, so a point drawn at "Jan 15" was announced
 * "2024-01-15T06:00:00.000Z" in Chicago and "2024-01-14T15:00:00.000Z" in
 * Seoul; a heatmap, which names its cells in text, announced the `Date`'s
 * `toString()`.
 *
 * A binder cannot see the scale a chart was drawn on, only what the accessors
 * return. So where every position a layer holds on an axis is a `Date`, the
 * points carry the instants and the axis a date format, which reads them in
 * the reader's own time zone. That is where `d3.scaleTime` draws them. A chart
 * drawn on `d3.scaleUtc` says so itself, with a format naming
 * `timeZone: 'UTC'`, which is kept.
 */

import type { AxisConfig, MaidrLayer } from '../../type/grammar';
import { TraceType } from '../../type/grammar';

type PositionAxis = 'x' | 'y';

/** The keys a point holds its positions on each axis under. */
const POSITION_KEYS: Record<PositionAxis, readonly string[]> = {
  x: ['x', 'xMin', 'xMax'],
  y: ['y', 'yMin', 'yMax'],
};

/**
 * A candle holds its place on the time axis under `value`, which the grammar
 * types as text: a candle's `Date` is carried as its ISO instant, which a date
 * format reads as it reads epoch milliseconds.
 */
const CANDLESTICK_KEYS: Record<PositionAxis, readonly string[]> = {
  x: ['value'],
  y: [],
};

/**
 * The keys a layer's points hold one axis's positions under.
 *
 * A heatmap names its cells in lists of labels, which its binder reads
 * itself, and a gantt binder has already coerced its ends.
 *
 * @param layer - The layer
 * @param axis - Which axis
 * @returns The keys, none when the layer keeps no positions to read here
 */
function keysOf(layer: MaidrLayer, axis: PositionAxis): readonly string[] {
  switch (layer.type) {
    case TraceType.HEATMAP:
    case TraceType.GANTT:
      return [];
    case TraceType.CANDLESTICK:
      return CANDLESTICK_KEYS[axis];
    default:
      return POSITION_KEYS[axis];
  }
}

/**
 * Whether a value is a `Date` that names an instant.
 *
 * @param value - Whatever an accessor returned
 * @returns `true` for a `Date` other than an invalid one
 */
export function isInstant(value: unknown): value is Date {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

/**
 * An axis whose positions are instants, with a format that reads them as
 * dates.
 *
 * A date format the chart declared is kept, with its `timeZone` and the
 * fields it names, and so is a `function`. Any other format is one for
 * numbers -- usually the binder-wide `format` meant for the value axis -- and
 * would read an instant as "1,705,298,400,000", so it gives way.
 *
 * @param axis - The axis as the chart declared it, if it declared one
 * @returns The axis, reading dates
 */
export function asDateAxis(axis: AxisConfig | undefined): AxisConfig {
  const format = axis?.format;
  if (axis !== undefined && (format?.type === 'date' || format?.function !== undefined)) {
    return axis;
  }
  return { ...axis, format: { type: 'date' } };
}

/**
 * Gathers every point in a layer's data that holds a value under a key,
 * however deeply the points are nested in arrays.
 *
 * @param data - The layer's data, or any part of it
 * @param key - The key
 * @param found - Where the points are gathered
 */
function collectHolders(data: unknown, key: string, found: Record<string, unknown>[]): void {
  if (Array.isArray(data)) {
    data.forEach(item => collectHolders(item, key, found));
    return;
  }
  if (data === null || typeof data !== 'object' || data instanceof Date) {
    return;
  }
  const holder = data as Record<string, unknown>;
  if (key in holder) {
    found.push(holder);
  }
}

/**
 * A layer's data with every `Date` under a key as its instant, in new
 * objects: what was passed in is left as it was.
 *
 * @param data - The layer's data, or any part of it
 * @param key - The key
 * @param asText - Whether to write each instant as its ISO text rather than
 *   as epoch milliseconds
 * @returns The same shape, with the instants
 */
function withInstantsUnder(data: unknown, key: string, asText: boolean): unknown {
  if (Array.isArray(data)) {
    return data.map(item => withInstantsUnder(item, key, asText));
  }
  if (data === null || typeof data !== 'object' || data instanceof Date) {
    return data;
  }
  const holder = data as Record<string, unknown>;
  const value = holder[key];
  if (!isInstant(value)) {
    return holder;
  }
  return { ...holder, [key]: asText ? value.toISOString() : value.getTime() };
}

/**
 * A layer, with each axis whose positions are all `Date`s carried as epoch
 * milliseconds (a candle's as its ISO instant) and announced as dates.
 *
 * An axis that mixes `Date`s with anything else is left as it was built: a
 * date format would misread the rest.
 *
 * @param layer - The layer as its binder built it
 * @returns The same layer when it holds no axis of `Date`s, else a copy
 */
export function readDatePositions(layer: MaidrLayer): MaidrLayer {
  let { axes, data } = layer;
  for (const axis of ['x', 'y'] as const) {
    let dated = false;
    for (const key of keysOf(layer, axis)) {
      const holders: Record<string, unknown>[] = [];
      collectHolders(data, key, holders);
      if (holders.length === 0 || !holders.every(holder => isInstant(holder[key]))) {
        continue;
      }
      data = withInstantsUnder(data, key, layer.type === TraceType.CANDLESTICK) as MaidrLayer['data'];
      dated = true;
    }
    if (dated) {
      axes = { ...axes, [axis]: asDateAxis(axes?.[axis]) };
    }
  }
  return data === layer.data ? layer : { ...layer, axes, data };
}
