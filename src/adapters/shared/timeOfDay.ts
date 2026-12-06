/**
 * The time of day on a date axis whose points need it to be told apart.
 *
 * An adapter that carries a time axis as epoch milliseconds declares
 * `format: { type: 'date' }` on it, which writes the day and nothing else. On
 * a chart of hourly readings every point of a day was then announced with the
 * same x. The adapter settles the format before it has read the points, so
 * the time of day is added afterwards, from the points each layer ended up
 * with.
 */

import type { AxisConfig, MaidrLayer, MaidrSubplot } from '../../type/grammar';
import { Orientation, TraceType } from '../../type/grammar';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/**
 * The smallest step that still counts as a day. A day drawn at local midnight
 * is 23 hours long where daylight saving time starts, and a daily chart that
 * crosses one must not read as an hourly one.
 */
const DAY_STEP_MS = 23 * HOUR_MS;

/** A gantt keeps its instants in each interval's two ends, on either axis. */
const GANTT_KEYS: readonly string[] = ['start', 'end'];

/** A box keeps its value axis's instants in its statistics and outliers. */
const BOX_KEYS: readonly string[] = ['lowerOutliers', 'min', 'q1', 'q2', 'q3', 'max', 'upperOutliers'];

/**
 * The keys a layer's data holds one axis's announced values under.
 *
 * @param layer - The layer
 * @param axis - Which axis
 * @returns The keys, none when the layer keeps no instants on that axis
 */
function keysOf(layer: MaidrLayer, axis: 'x' | 'y'): readonly string[] {
  switch (layer.type) {
    case TraceType.GANTT:
      return GANTT_KEYS;
    // A bin is announced by its two edges. Its `x` is the midpoint between
    // them, which is noon on a daily bin and would make the chart an hourly one.
    case TraceType.HISTOGRAM:
      return [`${axis}Min`, `${axis}Max`];
    case TraceType.BOX:
      return (layer.orientation === Orientation.HORIZONTAL ? 'x' : 'y') === axis ? BOX_KEYS : [];
    // A candle's place on the time axis is its `value`.
    case TraceType.CANDLESTICK:
      return axis === 'x' ? ['value'] : [];
    default:
      return [axis];
  }
}

/**
 * An axis value as the instant a `date` format reads it as: a number is epoch
 * milliseconds, and a string is parsed as the format parses it.
 *
 * @param value - The value
 * @returns The instant, or `null` when the value is not one
 */
function instantOf(value: unknown): number | null {
  const time = typeof value === 'string' ? Date.parse(value) : value;
  return typeof time === 'number' && Number.isFinite(time) ? time : null;
}

/**
 * Collects the instants a layer's data holds under the given keys, however
 * deeply the points are nested.
 *
 * @param data - The layer's data, or any part of it
 * @param keys - The keys to read
 * @param found - Where the instants are gathered
 */
function collect(data: unknown, keys: readonly string[], found: Set<number>): void {
  if (Array.isArray(data)) {
    for (const item of data) {
      collect(item, keys, found);
    }
    return;
  }
  if (data === null || typeof data !== 'object') {
    return;
  }
  for (const [key, value] of Object.entries(data)) {
    if (!keys.includes(key)) {
      collect(value, keys, found);
      continue;
    }
    for (const entry of Array.isArray(value) ? value : [value]) {
      const time = instantOf(entry);
      if (time !== null) {
        found.add(time);
      }
    }
  }
}

/**
 * The date fields that tell an axis's instants apart, or `undefined` when the
 * day already does: the hour and minute where two instants are less than a
 * day apart, the second where they are less than a minute apart, and the
 * millisecond where they are less than a second apart.
 *
 * The closest pair decides for the whole axis, on purpose: one format reads
 * every point of the axis, and it has to tell that pair apart.
 *
 * @param times - The instants on the axis, in epoch milliseconds
 * @returns The fields to add to the axis's `dateOptions`
 */
export function timeOfDayOptions(times: Iterable<number>): Intl.DateTimeFormatOptions | undefined {
  const sorted = [...new Set(times)].sort((a, b) => a - b);
  let step = Number.POSITIVE_INFINITY;
  for (let i = 1; i < sorted.length; i++) {
    step = Math.min(step, sorted[i] - sorted[i - 1]);
  }
  if (step >= DAY_STEP_MS) {
    return undefined;
  }
  return {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    ...(step < MINUTE_MS ? { second: '2-digit' } : {}),
    ...(step < 1000 ? { fractionalSecondDigits: 3 } : {}),
  };
}

/**
 * One axis, with the time of day added to a bare `date` format when the
 * layer's instants on it are less than a day apart.
 *
 * A format that already names its fields is the chart's own choice and is
 * left alone, as is one whose `dateOptions` carry a `dateStyle` or a
 * `timeStyle`, which `Intl` does not let be mixed with single fields.
 *
 * @param axis - The axis as the adapter built it
 * @param layer - The layer it belongs to
 * @param key - Which axis it is
 * @returns The axis to use
 */
function withTimeOfDay(axis: AxisConfig | undefined, layer: MaidrLayer, key: 'x' | 'y'): AxisConfig | undefined {
  const format = axis?.format;
  if (axis === undefined || format === undefined || format.type !== 'date') {
    return axis;
  }
  const authored = format.dateOptions ?? {};
  if (Object.keys(authored).some(field => field !== 'timeZone')) {
    return axis;
  }

  const times = new Set<number>();
  collect(layer.data, keysOf(layer, key), times);
  const fields = timeOfDayOptions(times);
  if (fields === undefined) {
    return axis;
  }
  return { ...axis, format: { ...format, dateOptions: { ...fields, ...authored } } };
}

/**
 * A figure's subplots, with the time of day read on every date axis whose
 * points are less than a day apart.
 *
 * @param subplots - The subplots as the adapter built them
 * @returns The same subplots, with those axes' formats naming the time of day
 */
export function readTimesOfDay(subplots: MaidrSubplot[][]): MaidrSubplot[][] {
  return subplots.map(row => row.map((subplot) => {
    const layers = subplot.layers.map((layer) => {
      const x = withTimeOfDay(layer.axes?.x, layer, 'x');
      const y = withTimeOfDay(layer.axes?.y, layer, 'y');
      if (x === layer.axes?.x && y === layer.axes?.y) {
        return layer;
      }
      return { ...layer, axes: { ...layer.axes, ...(x ? { x } : {}), ...(y ? { y } : {}) } };
    });
    // A subplot none of whose layers changed is handed back as it came.
    return layers.every((layer, index) => layer === subplot.layers[index]) ? subplot : { ...subplot, layers };
  }));
}
