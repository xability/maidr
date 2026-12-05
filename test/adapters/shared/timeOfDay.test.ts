import type { AxisFormat, MaidrLayer, MaidrSubplot } from '@type/grammar';
import { readTimesOfDay, timeOfDayOptions } from '@adapters/shared/timeOfDay';
import { describe, expect, it } from '@jest/globals';
import { TraceType } from '@type/grammar';

/**
 * A date axis reads the time of day when its points need it to be told apart.
 *
 * An adapter that carries a time axis as epoch milliseconds declares a bare
 * `date` format, which writes the day and nothing else: on a chart of hourly
 * readings every point of a day was announced with the same x.
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Local midnight, so the cases read the same in every zone the tests run in. */
const MIDNIGHT = new Date(2024, 0, 15).getTime();
const DATE: AxisFormat = { type: 'date' };

/**
 * A figure of one layer.
 *
 * @param layer - The layer
 * @returns Its subplots
 */
function figure(layer: MaidrLayer): MaidrSubplot[][] {
  return [[{ layers: [layer] }]];
}

/**
 * The x axis format of a figure's first layer once the pass has run.
 *
 * @param layer - The layer as an adapter built it
 * @param axis - Which axis to read
 * @returns The format
 */
function formatOf(layer: MaidrLayer, axis: 'x' | 'y' = 'x'): AxisFormat | undefined {
  return readTimesOfDay(figure(layer))[0][0].layers[0].axes?.[axis]?.format;
}

/**
 * A line layer over the given instants, on a bare date axis.
 *
 * @param times - The instants
 * @param format - The x axis format
 * @returns The layer
 */
function lineOver(times: number[], format: AxisFormat = DATE): MaidrLayer {
  return {
    id: '0',
    type: TraceType.LINE,
    axes: { x: { label: 'Time', format }, y: { label: 'Load' } },
    data: [times.map((x, index) => ({ x, y: index }))],
  };
}

describe('the fields that tell instants apart', () => {
  it('adds nothing when the instants are a day or more apart', () => {
    expect(timeOfDayOptions([MIDNIGHT, MIDNIGHT + DAY, MIDNIGHT + 3 * DAY])).toBeUndefined();
    expect(timeOfDayOptions([MIDNIGHT])).toBeUndefined();
    expect(timeOfDayOptions([])).toBeUndefined();
  });

  it('counts the 23-hour day at the start of daylight saving time as a day', () => {
    expect(timeOfDayOptions([MIDNIGHT, MIDNIGHT + 23 * HOUR])).toBeUndefined();
  });

  it('adds the hour and minute to instants less than a day apart', () => {
    expect(timeOfDayOptions([MIDNIGHT, MIDNIGHT + HOUR])).toEqual({
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  });

  it('adds the second, and then the millisecond, to closer ones', () => {
    expect(timeOfDayOptions([MIDNIGHT, MIDNIGHT + 30_000])).toMatchObject({ second: '2-digit' });
    expect(timeOfDayOptions([MIDNIGHT, MIDNIGHT + 250])).toMatchObject({ second: '2-digit', fractionalSecondDigits: 3 });
  });

  it('measures the step between neighbours whatever order the instants arrive in', () => {
    expect(timeOfDayOptions([MIDNIGHT + 2 * DAY, MIDNIGHT, MIDNIGHT + DAY, MIDNIGHT])).toBeUndefined();
    expect(timeOfDayOptions([MIDNIGHT + 2 * DAY, MIDNIGHT, MIDNIGHT + HOUR])).toMatchObject({ hour: 'numeric' });
  });
});

describe('a date axis whose points are less than a day apart', () => {
  it('reads the time of day', () => {
    const format = formatOf(lineOver([MIDNIGHT + 9 * HOUR, MIDNIGHT + 10 * HOUR]));

    expect(format).toEqual({
      type: 'date',
      dateOptions: { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' },
    });
  });

  it('keeps the zone the adapter named', () => {
    const utc: AxisFormat = { type: 'date', dateOptions: { timeZone: 'UTC' } };

    const format = formatOf(lineOver([MIDNIGHT, MIDNIGHT + HOUR], utc));

    expect(format?.dateOptions).toMatchObject({ timeZone: 'UTC', hour: 'numeric' });
  });

  it('leaves a daily axis as the adapter built it', () => {
    const layer = lineOver([MIDNIGHT, MIDNIGHT + DAY]);

    expect(readTimesOfDay(figure(layer))[0][0].layers[0]).toBe(layer);
  });

  it('leaves a format that names its own fields alone', () => {
    const authored: AxisFormat = { type: 'date', dateOptions: { month: 'short', day: 'numeric' } };
    const styled: AxisFormat = { type: 'date', dateOptions: { dateStyle: 'medium' } };

    expect(formatOf(lineOver([MIDNIGHT, MIDNIGHT + HOUR], authored))).toBe(authored);
    expect(formatOf(lineOver([MIDNIGHT, MIDNIGHT + HOUR], styled))).toBe(styled);
  });

  it('leaves an axis that is not a date axis alone', () => {
    const number: AxisFormat = { type: 'number' };

    expect(formatOf(lineOver([1, 2, 3], number))).toBe(number);
    expect(formatOf({ ...lineOver([1, 2, 3]), axes: { x: { label: 'X' } } })).toBeUndefined();
  });

  it('reads each axis from its own values', () => {
    // Daily on x, hourly on y.
    const layer: MaidrLayer = {
      id: '0',
      type: TraceType.SCATTER,
      axes: { x: { label: 'Day', format: DATE }, y: { label: 'Seen', format: DATE } },
      data: [
        { x: MIDNIGHT, y: MIDNIGHT + 9 * HOUR },
        { x: MIDNIGHT + DAY, y: MIDNIGHT + 10 * HOUR },
      ],
    };

    expect(formatOf(layer, 'x')).toBe(DATE);
    expect(formatOf(layer, 'y')?.dateOptions).toMatchObject({ hour: 'numeric' });
  });

  it('reads a histogram\'s bin edges', () => {
    const layer: MaidrLayer = {
      id: '0',
      type: TraceType.HISTOGRAM,
      axes: { x: { label: 'Time', format: DATE }, y: { label: 'Count' } },
      data: [
        { x: MIDNIGHT + HOUR, y: 3, xMin: MIDNIGHT, xMax: MIDNIGHT + 2 * HOUR, yMin: 0, yMax: 3 },
      ],
    };

    expect(formatOf(layer)?.dateOptions).toMatchObject({ hour: 'numeric' });
  });

  it('reads a gantt\'s interval ends, on whichever axis carries them', () => {
    // A meeting from nine to noon was announced as running from Jan 15 to Jan 15.
    const layer: MaidrLayer = {
      id: '0',
      type: TraceType.GANTT,
      axes: { x: { label: 'Room' }, y: { label: 'Time', format: DATE } },
      data: { points: [[{ x: 'A', start: MIDNIGHT + 9 * HOUR, end: MIDNIGHT + 12 * HOUR }]] },
    };

    expect(formatOf(layer, 'y')?.dateOptions).toMatchObject({ hour: 'numeric', minute: '2-digit' });
    expect(formatOf(layer, 'x')).toBeUndefined();
  });
});
