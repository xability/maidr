import type { Trace } from '@model/plot';
import type { NotificationService } from '@service/notification';
import type { AxisFormat, HeatmapData, Maidr, MaidrLayer, SegmentedPoint } from '@type/grammar';
import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { Heatmap } from '@model/heatmap';
import { SegmentedTrace } from '@model/segmented';
import { FormatterService } from '@service/formatter';
import { TextService } from '@service/text';
import { Orientation, TraceType } from '@type/grammar';
import { Constant } from '@util/constant';
import { setLocale } from '@util/i18n';
import '../../src/locale/all';

/**
 * A stacked histogram's bars and a 2D histogram's columns and rows, worded
 * by MAIDR from their numeric edges as a histogram's bins are: with the
 * translated `text.rangeThrough` and the axis's own format. Before, a
 * producer had to write each range as a label, in English (xability/py-maidr#1040).
 *
 * Driven through a real `FormatterService` and `TextService`.
 */

/**
 * A one-layer chart.
 *
 * @param layer - The layer
 * @returns The chart
 */
function chartOf(layer: MaidrLayer): Maidr {
  return { id: 'chart', subplots: [[{ layers: [layer] }]] };
}

/**
 * What the text service says at each place, in verbose or terse mode.
 *
 * @param layer - The layer
 * @param trace - Its trace
 * @param places - `[row, col]` of each place to read
 * @param terse - Whether to read in terse mode
 * @returns One announcement per place
 */
function read(layer: MaidrLayer, trace: Trace, places: [number, number][], terse = false): string[] {
  const text = new TextService({ notify: jest.fn() } as unknown as NotificationService, new FormatterService(chartOf(layer)));
  if (terse) {
    text.toggle();
  }
  return places.map(([row, col]) => {
    trace.moveToIndex(row, col);
    return text.format(trace.state);
  });
}

/** Two series over two bins, as py-maidr's stacked plotly histogram has them. */
function stacked(
  edges: boolean,
  format?: AxisFormat,
  orientation = Orientation.VERTICAL,
  bins: [number, number][] = [[-2, -1], [-1, 0.5]],
): MaidrLayer {
  const sideways = orientation === Orientation.HORIZONTAL;
  const row = (z: string, counts: number[]): SegmentedPoint[] => bins.map(([low, high], index) => {
    // A label of the producer's own, so a reading of it tells from a reading of the edges.
    const label = `bin ${index + 1}`;
    const point: SegmentedPoint = sideways
      ? { x: counts[index], y: label, z }
      : { x: label, y: counts[index], z };
    if (edges) {
      Object.assign(point, sideways ? { yMin: low, yMax: high } : { xMin: low, xMax: high });
    }
    return point;
  });
  const binned = { label: 'Score', ...(format ? { format } : {}) };
  return {
    id: 'stacked',
    type: TraceType.STACKED,
    orientation,
    axes: sideways ? { x: { label: 'Count' }, y: binned } : { x: binned, y: { label: 'Count' } },
    data: [row('ann', [3, 5]), row('bob', [1, 2])],
  } as MaidrLayer;
}

/** A 2D histogram of two columns and two rows. */
function heatmap(data: Partial<HeatmapData>, format?: { x?: AxisFormat; y?: AxisFormat }): MaidrLayer {
  return {
    id: 'heat',
    type: TraceType.HEATMAP,
    axes: {
      x: { label: 'When', ...(format?.x ? { format: format.x } : {}) },
      y: { label: 'Score', ...(format?.y ? { format: format.y } : {}) },
      z: { label: 'Count' },
    },
    data: {
      x: ['a', 'b'],
      y: ['top', 'bottom'],
      points: [[1, 2], [3, 4]],
      ...data,
    },
  } as MaidrLayer;
}

let warn: ReturnType<typeof jest.spyOn>;

beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  setLocale('en');
  warn.mockRestore();
});

describe('a stacked histogram whose points carry their bins', () => {
  test('names each bar by its bin, in the reader\'s language', () => {
    const layer = stacked(true);

    expect(read(layer, new SegmentedTrace(layer), [[0, 0], [1, 1]])).toEqual([
      'Score is -2 through -1, Count is 3, Series is ann',
      'Score is -1 through 0.5, Count is 2, Series is bob',
    ]);
    setLocale('de');
    expect(read(layer, new SegmentedTrace(layer), [[0, 0]])).toEqual([
      'Score ist -2 bis -1, Count ist 3, Reihe ist ann',
    ]);
  });

  test('names the sum of a bin by the same bin', () => {
    const layer = stacked(true);

    expect(read(layer, new SegmentedTrace(layer), [[2, 1]])[0]).toMatch(/^Score is -1 through 0\.5, /);
  });

  test('reads the bin in terse mode with the translated word, not a dash', () => {
    const layer = stacked(true);

    expect(read(layer, new SegmentedTrace(layer), [[0, 0]], true)[0]).toMatch(/^-2 through -1, 3/);
    setLocale('de');
    expect(read(layer, new SegmentedTrace(layer), [[0, 0]], true)[0]).toMatch(/^-2 bis -1, 3/);
  });

  test('reads the edges in the binned axis\'s format, with the decimals that part them', () => {
    // Bins a quarter wide, read with no decimals, were "0 through 0".
    const layer = stacked(true, { type: 'fixed', decimals: 0 }, Orientation.VERTICAL, [[0, 0.25], [0.25, 0.5]]);

    expect(read(layer, new SegmentedTrace(layer), [[0, 0], [0, 1]]).map(text => text.split(', ')[0])).toEqual([
      'Score is 0.0 through 0.3',
      'Score is 0.3 through 0.5',
    ]);
  });

  test('takes the bins on y when the bars lie sideways', () => {
    const layer = stacked(true, undefined, Orientation.HORIZONTAL);

    expect(read(layer, new SegmentedTrace(layer), [[0, 1]])[0]).toMatch(/^Score is -1 through 0\.5, /);
  });

  test('reads the label as before where the points carry no bins', () => {
    const layer = stacked(false);

    expect(read(layer, new SegmentedTrace(layer), [[0, 0]])[0]).toBe('Score is bin 1, Count is 3, Series is ann');
  });
});

describe('a 2D histogram that gives its edges', () => {
  test('names the column and the row by their bins, in the reader\'s language', () => {
    // Rows top first, so the top row is 10 to 20.
    const layer = heatmap({ xEdges: [0, 5, 10], yEdges: [20, 10, 0] });

    // The trace's rows run bottom first.
    expect(read(layer, new Heatmap(layer), [[0, 0], [1, 1]])).toEqual([
      'When is 0 through 5, Score is 0 through 10, Count is 3',
      'When is 5 through 10, Score is 10 through 20, Count is 2',
    ]);
    setLocale('de');
    expect(read(layer, new Heatmap(layer), [[0, 0]])).toEqual([
      'When ist 0 bis 5, Score ist 0 bis 10, Count ist 3',
    ]);
  });

  test('reads both bins in terse mode with the translated word', () => {
    const layer = heatmap({ xEdges: [0, 5, 10], yEdges: [0, -5, -10] });

    expect(read(layer, new Heatmap(layer), [[0, 0]], true)).toEqual([
      `0 through 5, -10 through -5${Constant.COMMA_SPACE}3`,
    ]);
    setLocale('de');
    expect(read(layer, new Heatmap(layer), [[0, 0]], true)).toEqual(['0 bis 5, -10 bis -5, 3']);
  });

  test('takes edges on one axis only', () => {
    const layer = heatmap({ yEdges: [2, 1, 0] });

    expect(read(layer, new Heatmap(layer), [[1, 0]])).toEqual(['When is a, Score is 1 through 2, Count is 1']);
  });

  test('reads the labels, with a warning, where the edges do not fit', () => {
    const layer = heatmap({ xEdges: [0, 5] as number[], yEdges: [0, Number.NaN, 2] });

    expect(read(layer, new Heatmap(layer), [[0, 0]])).toEqual(['When is a, Score is bottom, Count is 3']);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[0][0])).toContain('xEdges');
  });

  test('reads the labels as before where it gives no edges', () => {
    const layer = heatmap({});

    expect(read(layer, new Heatmap(layer), [[0, 0]])).toEqual(['When is a, Score is bottom, Count is 3']);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('bins of dates', () => {
  const HOUR = 3_600_000;
  /** 1 January 2024, 08:00 and 10:00 in UTC. */
  const EIGHT = Date.UTC(2024, 0, 1, 8);
  const TEN = EIGHT + 2 * HOUR;
  const TWELVE = TEN + 2 * HOUR;

  test('read in the time zone the axis names, whatever the reader\'s', () => {
    const format: AxisFormat = { type: 'date', dateOptions: { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' } };
    const bars = stacked(false, format);
    (bars.data as SegmentedPoint[][]).forEach(series => series.forEach((point, index) => {
      Object.assign(point, { xMin: [EIGHT, TEN][index], xMax: [TEN, TWELVE][index] });
    }));
    const grid = heatmap({ xEdges: [EIGHT, TEN, TWELVE] }, { x: format });

    expect(read(bars, new SegmentedTrace(bars), [[0, 1]])[0]).toMatch(/^Score is 10:00\sAM through 12:00\sPM, /);
    expect(read(grid, new Heatmap(grid), [[0, 0]])[0]).toMatch(/^When is 8:00\sAM through 10:00\sAM, /);
    setLocale('de');
    // In German, as a date format that names no locale reads (#1875).
    expect(read(grid, new Heatmap(grid), [[0, 0]], true)[0]).toMatch(/^8:00 bis 10:00, /);
  });

  test('read in the reader\'s own zone where the axis names none', () => {
    // Built from local fields, so it reads 8:00 to 10:00 in every zone.
    const eight = new Date(2024, 0, 1, 8).getTime();
    const format: AxisFormat = { type: 'date', dateOptions: { hour: 'numeric', minute: '2-digit' } };
    const grid = heatmap({ xEdges: [eight, eight + 2 * HOUR, eight + 4 * HOUR] }, { x: format });

    expect(read(grid, new Heatmap(grid), [[0, 1]])[0]).toMatch(/^When is 10:00\sAM through 12:00\sPM, /);
  });
});

describe('the description\'s data table', () => {
  test('names each stacked bar by its bin, in the reader\'s language', () => {
    const layer = stacked(true);

    const english = new SegmentedTrace(layer).description.dataTable;
    setLocale('de');
    const german = new SegmentedTrace(layer).description.dataTable;

    expect(english.headers).toEqual(['Score', 'Count', 'Series']);
    expect(english.columnAxes).toEqual([undefined, 'y', 'z']);
    expect(english.rows[0]).toEqual(['-2 through -1', 3, 'ann']);
    // The sum row, which takes the first series' bin.
    expect(english.rows[english.rows.length - 1]).toEqual(['-1 through 0.5', 7, 'Sum']);
    expect(german.rows[0]).toEqual(['-2 bis -1', 3, 'ann']);
  });

  test('reads a stacked bar\'s bin edges in the binned axis\'s format', () => {
    const layer = stacked(true, { type: 'fixed', decimals: 1 });

    expect(new SegmentedTrace(layer).description.dataTable.rows[1][0]).toBe('-1.0 through 0.5');
  });

  test('keeps a stacked bar\'s columns as before where the points carry no bins', () => {
    const layer = stacked(false);

    expect(new SegmentedTrace(layer).description.dataTable.headers).toEqual(['Score', 'Count', 'Series']);
  });

  test('heads a 2D histogram\'s columns and rows by their bins, in the reader\'s language', () => {
    const layer = heatmap({ xEdges: [0, 5, 10], yEdges: [20, 10, 0] });

    const english = new Heatmap(layer).description;
    setLocale('de');
    const german = new Heatmap(layer).description;

    expect(english.dataTable.headers).toEqual(['Score', '0 through 5', '5 through 10']);
    expect(english.dataTable.rows.map(row => row[0])).toEqual(['10 through 20', '0 through 10']);
    expect(english.dataTable.columnAxes?.[0]).toBeUndefined();
    expect(english.stats).toContainEqual(expect.objectContaining({ value: expect.stringContaining('0 through 5') }));
    expect(german.dataTable.headers).toEqual(['Score', '0 bis 5', '5 bis 10']);
    expect(german.dataTable.rows.map(row => row[0])).toEqual(['10 bis 20', '0 bis 10']);
  });
});
