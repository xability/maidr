import type { AxisFormat, MaidrLayer, MaidrSubplot } from '@type/grammar';
import { readTimesOfDay, timeOfDayOptions } from '@adapters/shared/timeOfDay';
import { describe, expect, it } from '@jest/globals';
import { Orientation, TraceType } from '@type/grammar';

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

  it('reads a histogram from its bin edges, not from the midpoint between them', () => {
    // A bin is announced by its edges. A daily bin's midpoint is noon, and
    // counting it made a histogram of days read as one of half days.
    const bins = (width: number): MaidrLayer => ({
      id: '0',
      type: TraceType.HISTOGRAM,
      axes: { x: { label: 'Time', format: DATE }, y: { label: 'Count' } },
      data: [0, 1].map(bin => ({
        x: MIDNIGHT + (bin + 0.5) * width,
        y: 3,
        xMin: MIDNIGHT + bin * width,
        xMax: MIDNIGHT + (bin + 1) * width,
        yMin: 0,
        yMax: 3,
      })),
    });

    expect(formatOf(bins(DAY))).toBe(DATE);
    expect(formatOf(bins(2 * HOUR))?.dateOptions).toMatchObject({ hour: 'numeric' });
  });

  it('reads a sideways histogram\'s bins on y', () => {
    const layer: MaidrLayer = {
      id: '0',
      type: TraceType.HISTOGRAM,
      orientation: Orientation.HORIZONTAL,
      axes: { x: { label: 'Count' }, y: { label: 'Time', format: DATE } },
      data: [{ x: 3, y: MIDNIGHT + HOUR, xMin: 0, xMax: 3, yMin: MIDNIGHT, yMax: MIDNIGHT + 2 * HOUR }],
    };

    expect(formatOf(layer, 'y')?.dateOptions).toMatchObject({ hour: 'numeric' });
  });

  it('reads a box\'s statistics and outliers on its value axis', () => {
    // Quartiles a few hours apart on one day were all announced as that day.
    const box = (orientation?: Orientation): MaidrLayer => ({
      id: '0',
      type: TraceType.BOX,
      ...(orientation ? { orientation } : {}),
      axes: { x: { label: 'Seen', format: DATE }, y: { label: 'Seen', format: DATE } },
      data: [{
        z: 'A',
        lowerOutliers: [],
        min: MIDNIGHT + 8 * HOUR,
        q1: MIDNIGHT + 9 * HOUR,
        q2: MIDNIGHT + 10 * HOUR,
        q3: MIDNIGHT + 12 * HOUR,
        max: MIDNIGHT + 15 * HOUR,
        upperOutliers: [MIDNIGHT + 15 * HOUR + 30_000],
      }],
    });

    expect(formatOf(box(), 'y')?.dateOptions).toMatchObject({ hour: 'numeric', second: '2-digit' });
    expect(formatOf(box(), 'x')).toBe(DATE);
    expect(formatOf(box(Orientation.HORIZONTAL), 'x')?.dateOptions).toMatchObject({ hour: 'numeric' });
    expect(formatOf(box(Orientation.HORIZONTAL), 'y')).toBe(DATE);
  });

  it('reads a candle\'s place in time from its value', () => {
    // Hourly candles were all announced as their day.
    const candles = (times: (number | string)[]): MaidrLayer => ({
      id: '0',
      type: TraceType.CANDLESTICK,
      axes: { x: { label: 'Time', format: DATE }, y: { label: 'Price', format: DATE } },
      data: times.map(value => ({ value, open: 1, high: 2, low: 0, close: 1, volume: 0, trend: 'Bull' as const })),
    } as unknown as MaidrLayer);

    expect(formatOf(candles([MIDNIGHT + 9 * HOUR, MIDNIGHT + 10 * HOUR]))?.dateOptions).toMatchObject({ hour: 'numeric' });
    expect(formatOf(candles([new Date(MIDNIGHT + 9 * HOUR).toISOString(), new Date(MIDNIGHT + 10 * HOUR).toISOString()]))?.dateOptions)
      .toMatchObject({ hour: 'numeric' });
    expect(formatOf(candles([MIDNIGHT, MIDNIGHT + DAY]))).toBe(DATE);
    expect(formatOf(candles([MIDNIGHT + 9 * HOUR, MIDNIGHT + 10 * HOUR]), 'y')).toBe(DATE);
  });

  it('reads instants written as date strings, as the format itself does', () => {
    // Chart.js names a point by its label when it has one, and a time
    // scale's labels are often ISO strings.
    const layer: MaidrLayer = {
      id: '0',
      type: TraceType.LINE,
      axes: { x: { label: 'Time', format: DATE }, y: { label: 'Load' } },
      data: [[{ x: '2024-01-15T09:00:00Z', y: 1 }, { x: '2024-01-15T10:00:00Z', y: 2 }]],
    };
    const named: MaidrLayer = { ...layer, data: [[{ x: 'Monday', y: 1 }, { x: 'Tuesday', y: 2 }]] };
    const days: MaidrLayer = { ...layer, data: [[{ x: '2024-01-15', y: 1 }, { x: '2024-01-16', y: 2 }]] };

    expect(formatOf(layer)?.dateOptions).toMatchObject({ hour: 'numeric' });
    expect(formatOf(named)).toBe(DATE);
    expect(formatOf(days)).toBe(DATE);
  });

  it('hands back a subplot none of whose layers changed', () => {
    const subplots = figure(lineOver([MIDNIGHT, MIDNIGHT + DAY]));

    expect(readTimesOfDay(subplots)[0][0]).toBe(subplots[0][0]);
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
