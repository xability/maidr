/**
 * A date written without a time is drawn, west of Greenwich, on the day
 * before, and the console says so (#1751).
 *
 * Vega-Lite reads `"2024-01-15"` as midnight UTC and draws it in the reader's
 * zone: in Denver the tick, and the announcement, say "1/14/2024". The reading
 * follows the drawing and is not changed; the author is told once per chart,
 * with the two ways to keep the day. East of Greenwich (CI's Asia/Kolkata)
 * midnight UTC falls on the day written, and in UTC there is no shift, so
 * nothing is said there. Each case states what is expected in the zone the
 * suite runs in.
 */
import type { VegaLiteSpec } from '@adapters/vegalite/types';
import type { MaidrLayer } from '@type/grammar';
import { vegaLiteToMaidr } from '@adapters/vegalite/converters';
import { afterAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { FormatUtil } from '@util/format';
import { makeView } from './fixtures/testView';

const WRITTEN = ['2024-01-15', '2024-01-16', '2024-01-17'];

/** Whether midnight UTC on 15 January falls on another day in the zone the suite runs in. */
const DRAWN_EARLY = new Date(Date.UTC(2024, 0, 15)).getDate() !== 15;

// The converter warns on purpose; each case reads what it said.
const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
beforeEach(() => {
  warn.mockClear();
});
afterAll(() => warn.mockRestore());

/** The warnings about dates drawn on the day before. */
function dateWarnings(): string[] {
  return warn.mock.calls.map(call => String(call[0])).filter(text => text.includes('midnight UTC'));
}

/** A spec of one mark over rows of `t` and `v`. */
function spec(times: unknown[], x: Record<string, unknown> = {}, mark = 'line'): VegaLiteSpec {
  return {
    data: { values: times.map((t, i) => ({ t, v: i + 1 })) },
    mark,
    encoding: {
      x: { field: 't', type: 'temporal', title: 'When', ...x },
      y: { field: 'v', type: 'quantitative', title: 'Count' },
    },
  } as VegaLiteSpec;
}

/** What the reader hears for each position a layer holds on its x axis. */
function read(layer: MaidrLayer): string[] {
  const points = (layer.data as unknown[]).flat() as { x: string | number }[];
  return points.map(point => point.x).map(FormatUtil.resolveFormat(layer.axes?.x?.format));
}

describe('vega-lite dates drawn on the day before the one written', () => {
  it('says so once for a chart of dates without a time, and reads them as drawn', () => {
    const layer = vegaLiteToMaidr(spec(WRITTEN)).subplots[0][0].layers[0];

    expect(read(layer)).toEqual(DRAWN_EARLY
      ? ['1/14/2024', '1/15/2024', '1/16/2024']
      : ['1/15/2024', '1/16/2024', '1/17/2024']);
    expect(dateWarnings()).toHaveLength(DRAWN_EARLY ? 1 : 0);
    if (DRAWN_EARLY) {
      const [text] = dateWarnings();
      expect(text).toContain('"t"');
      expect(text).toContain('all fall at exactly midnight UTC');
      expect(text).toContain('2024-01-15 in "t" is drawn, and announced, as 1/14/2024');
      expect(text).toContain('"2024-01-15T00:00:00"');
      expect(text).toContain('scale: { type: \'utc\' }');
    }
  });

  it('says so once for a field that two layers of a chart read', () => {
    vegaLiteToMaidr({
      data: { values: WRITTEN.map((t, i) => ({ t, v: i + 1 })) },
      encoding: {
        x: { field: 't', type: 'temporal' },
        y: { field: 'v', type: 'quantitative' },
      },
      layer: [{ mark: 'line' }, { mark: 'point' }],
    } as VegaLiteSpec);

    expect(dateWarnings()).toHaveLength(DRAWN_EARLY ? 1 : 0);
    if (DRAWN_EARLY)
      expect(dateWarnings()[0]).toContain('The dates of "t" all fall');
  });

  it('says so for instants given at midnight UTC, as a written zone or as milliseconds', () => {
    vegaLiteToMaidr(spec(WRITTEN.map(day => `${day}T00:00:00Z`)));
    vegaLiteToMaidr(spec(WRITTEN.map(day => Date.parse(day))));

    expect(dateWarnings()).toHaveLength(DRAWN_EARLY ? 2 : 0);
  });

  it('says so once for a chart read again after a redraw, and again for another chart', () => {
    const chart = spec(WRITTEN);
    vegaLiteToMaidr(chart);
    vegaLiteToMaidr(chart);
    vegaLiteToMaidr(spec(WRITTEN));

    expect(dateWarnings()).toHaveLength(DRAWN_EARLY ? 2 : 0);
  });

  it('says so for a chart\'s instants read from its view, and for the field of an aggregate', () => {
    const instants = WRITTEN.map(day => Date.parse(day));
    const drawn = vegaLiteToMaidr(spec(WRITTEN), makeView({
      data_0: instants.map((t, i) => ({ t, v: i + 1 })),
    }));
    // The rows of `x: yearmonthdate(t), y: sum(v)` keep only the unit's
    // column, which Vega truncates in the reader's zone.
    const aggregated = {
      data: { values: WRITTEN.map((d, i) => ({ d, v: i + 1 })) },
      mark: 'bar',
      encoding: {
        x: { field: 'd', type: 'ordinal', timeUnit: 'yearmonthdate', title: 'When' },
        y: { field: 'v', type: 'quantitative', aggregate: 'sum' },
      },
    } as VegaLiteSpec;
    const view = makeView({
      data_0: instants.map((t, i) => {
        const local = new Date(t);
        return { yearmonthdate_d: new Date(local.getFullYear(), local.getMonth(), local.getDate()), sum_v: i + 1 };
      }),
    });
    const units = vegaLiteToMaidr(aggregated, view).subplots[0][0].layers[0];

    expect(drawn.subplots[0][0].layers[0].axes?.x?.format).toEqual({ type: 'date' });
    expect(read(units)[0]).toBe(DRAWN_EARLY ? 'Jan 14, 2024' : 'Jan 15, 2024');
    expect(dateWarnings()).toHaveLength(DRAWN_EARLY ? 2 : 0);
    if (DRAWN_EARLY)
      expect(dateWarnings()[1]).toContain('"d"');
  });

  it('says so for a gantt whose ends are dates without a time', () => {
    vegaLiteToMaidr({
      data: { values: [{ task: 'Design', start: '2024-01-01', end: '2024-01-05' }] },
      mark: 'bar',
      encoding: {
        y: { field: 'task', type: 'ordinal' },
        x: { field: 'start', type: 'temporal' },
        x2: { field: 'end' },
      },
    } as VegaLiteSpec);

    expect(dateWarnings()).toHaveLength(DRAWN_EARLY ? 1 : 0);
    if (DRAWN_EARLY)
      expect(dateWarnings()[0]).toContain('"start", "end"');
  });

  it.each([
    ['a utc scale', spec(WRITTEN, { scale: { type: 'utc' } })],
    ['a utc time unit', spec(WRITTEN, { timeUnit: 'utcyearmonthdate', type: 'ordinal' }, 'bar')],
    ['a time unit with utc: true', spec(WRITTEN, { timeUnit: { unit: 'yearmonthdate', utc: true }, type: 'ordinal' }, 'bar')],
    ['dates with a time', spec(WRITTEN.map(day => `${day}T00:00:00`))],
    ['one date with a time', spec([...WRITTEN.slice(0, 2), '2024-01-17T09:00:00Z'])],
    ['a quantitative channel', spec(WRITTEN.map(day => Date.parse(day)), { type: 'quantitative' })],
  ])('says nothing for %s', (_case, chart) => {
    vegaLiteToMaidr(chart);

    expect(dateWarnings()).toEqual([]);
  });
});
