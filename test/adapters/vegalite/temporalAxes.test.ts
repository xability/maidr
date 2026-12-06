/**
 * A temporal channel is announced in dates.
 *
 * Vega-Lite carries a temporal field as epoch milliseconds, and the adapter
 * handed them over as they are: every point of a time series was announced as
 * a number ("When is 1,705,276,800,000"). An aggregate grouped by a time unit
 * (`x: yearmonth(date), y: mean(price)`) lost its position altogether, since
 * its rows carry the unit's column and not the field.
 */
import type { VegaLiteSpec } from '@adapters/vegalite/types';
import type { HeatmapData, MaidrLayer } from '@type/grammar';
import { vegaLiteToMaidr } from '@adapters/vegalite/converters';
import { describe, expect, it } from '@jest/globals';
import { FormatUtil } from '@util/format';
import { makeView } from './fixtures/testView';

/** Midnight on 15, 16 and 17 January, and nine to eleven on the 15th, the reader's own. */
const DAYS = [15, 16, 17].map(day => new Date(2024, 0, day).getTime());
const HOURS = [9, 10, 11].map(hour => new Date(2024, 0, 15, hour).getTime());

function layerOf(spec: Record<string, unknown>): MaidrLayer {
  return vegaLiteToMaidr(spec as VegaLiteSpec).subplots[0][0].layers[0];
}

/** A chart of one mark over rows of `t` and `v`. */
function chart(mark: string, times: unknown[], x: Record<string, unknown> = {}, y: Record<string, unknown> = {}): MaidrLayer {
  return layerOf({
    data: { values: times.map((t, i) => ({ t, v: i + 1 })) },
    mark,
    encoding: {
      x: { field: 't', type: 'temporal', title: 'When', ...x },
      y: { field: 'v', type: 'quantitative', title: 'Count', ...y },
    },
  });
}

/** What the reader hears for each position a layer holds on its x axis. */
function read(layer: MaidrLayer): string[] {
  const points = (layer.data as unknown[]).flat() as { x: string | number }[];
  return points.map(point => point.x).map(FormatUtil.resolveFormat(layer.axes?.x?.format));
}

describe('vega-lite temporal channels', () => {
  it.each(['line', 'point', 'area', 'bar'])('announces a %s chart\'s instants as dates', (mark) => {
    const layer = chart(mark, DAYS);

    expect(layer.axes?.x).toEqual({ label: 'When', format: { type: 'date' } });
    expect(read(layer)).toEqual(['1/15/2024', '1/16/2024', '1/17/2024']);
    expect(layer.axes?.y?.format).toBeUndefined();
  });

  it('tells instants hours apart by their time of day', () => {
    expect(read(chart('line', HOURS))).toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM', '1/15/2024, 11:00 AM']);
  });

  it('reads a utc scale in UTC', () => {
    const utc = [15, 16].map(day => Date.UTC(2024, 0, day));
    const layer = chart('line', utc, { scale: { type: 'utc' } });

    expect(layer.axes?.x?.format).toEqual({ type: 'date', dateOptions: { timeZone: 'UTC' } });
    expect(read(layer)).toEqual(['1/15/2024', '1/16/2024']);
  });

  it('writes the fields a time unit keeps', () => {
    const months = [0, 1, 2].map(month => new Date(2024, month, 10).getTime());

    expect(read(chart('bar', months, { timeUnit: 'yearmonth' }))).toEqual(['Jan 2024', 'Feb 2024', 'Mar 2024']);
    expect(read(chart('bar', months, { timeUnit: 'month', type: 'ordinal' }))).toEqual(['January', 'February', 'March']);
    expect(read(chart('bar', HOURS, { timeUnit: 'hours' }))).toEqual(['9 AM', '10 AM', '11 AM']);
    expect(read(chart('line', months, { timeUnit: 'yearmonthdate' }))).toEqual(['Jan 10, 2024', 'Feb 10, 2024', 'Mar 10, 2024']);
  });

  it('reads a utc time unit in UTC, as a string or as an object', () => {
    const noon = [Date.UTC(2024, 0, 31, 23)];
    const named = chart('bar', noon, { timeUnit: 'utcyearmonthdate' });
    const object = chart('bar', noon, { timeUnit: { unit: 'yearmonthdate', utc: true } });

    expect(read(named)).toEqual(['Jan 31, 2024']);
    expect(read(object)).toEqual(['Jan 31, 2024']);
  });

  it('falls back to the whole date for a unit with no field of its own', () => {
    const layer = chart('bar', DAYS, { timeUnit: 'yearquarter' });

    expect(layer.axes?.x?.format).toEqual({ type: 'date' });
    expect(read(layer)).toEqual(['1/15/2024', '1/16/2024', '1/17/2024']);
  });

  it('finds an aggregate\'s position in its time unit\'s column', () => {
    // The rows of `x: yearmonth(t), y: mean(v)` as Vega compiles them: the
    // unit's column, a `Date`, and no `t`.
    const rows = [0, 1, 2].map(month => ({ yearmonth_t: new Date(2024, month, 1), mean_v: month + 1 }));
    const aggregated = (mark: string): MaidrLayer => layerOf({
      data: { values: rows },
      mark,
      encoding: {
        x: { field: 't', type: 'temporal', timeUnit: 'yearmonth', title: 'When' },
        y: { field: 'v', type: 'quantitative', aggregate: 'mean', title: 'Count' },
      },
    });

    // A bar was announced with no position and a line with every point at 0.
    expect(read(aggregated('bar'))).toEqual(['Jan 2024', 'Feb 2024', 'Mar 2024']);
    expect(read(aggregated('line'))).toEqual(['Jan 2024', 'Feb 2024', 'Mar 2024']);
  });

  it('reads a heatmap\'s dated columns', () => {
    const layer = layerOf({
      data: { values: DAYS.map((t, i) => ({ t, g: 'a', v: i })) },
      mark: 'rect',
      encoding: {
        x: { field: 't', type: 'ordinal', timeUnit: 'yearmonthdate' },
        y: { field: 'g', type: 'nominal' },
        color: { field: 'v', type: 'quantitative' },
      },
    });
    const columns = (layer.data as HeatmapData).x;

    expect(columns.map(FormatUtil.resolveFormat(layer.axes?.x?.format))).toEqual(['Jan 15, 2024', 'Jan 16, 2024', 'Jan 17, 2024']);
  });

  it.each(['bar', 'line'])('reads the ISO dates of a %s chart converted on its own as Vega parses them', (mark) => {
    // No compiled view: the rows are the spec's own, dates still as text. It
    // read "When is 2024-01-15" where the embedded chart read "1/15/2024".
    const layer = chart(mark, ['2024-01-15T09:00:00', '2024-01-15T10:00', '2024-01-15T11:00:00.000']);

    expect(layer.axes?.x?.format?.type).toBe('date');
    expect(read(layer)).toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM', '1/15/2024, 11:00 AM']);
  });

  it('reads a date written without a time as midnight UTC, as Vega does', () => {
    // West of Greenwich Vega draws it on the evening before, and the embedded
    // chart reads it there; so does this one.
    const layer = chart('bar', ['2024-01-15', '2024-01-16', '2024-01-17']);

    expect((layer.data as { x: number }[]).map(point => point.x)).toEqual([15, 16, 17].map(day => Date.UTC(2024, 0, day)));
    expect(read(layer)).toEqual([15, 16, 17].map(day => new Date(Date.UTC(2024, 0, day)).toLocaleDateString('en-US')));
  });

  it('reads a time with a zone at its instant', () => {
    const layer = chart('point', ['2024-01-15T09:00:00Z', '2024-01-15T10:00:00+09:00']);

    expect((layer.data as { x: number }[]).map(point => point.x)).toEqual([Date.UTC(2024, 0, 15, 9), Date.UTC(2024, 0, 15, 1)]);
  });

  it('reads a gantt converted on its own from its two ISO ends', () => {
    const layer = layerOf({
      data: { values: [{ task: 'Design', from: '2024-01-01T00:00:00', to: '2024-01-05T00:00:00' }] },
      mark: 'bar',
      encoding: {
        y: { field: 'task', type: 'ordinal', title: 'Task' },
        x: { field: 'from', type: 'temporal', title: 'Date' },
        x2: { field: 'to' },
      },
    });
    const data = layer.data as { unit?: string; points: { start: number; end: number }[][] };

    expect(layer.axes?.x).toEqual({ label: 'Date', format: { type: 'date' } });
    expect(data.points[0][0]).toMatchObject({ start: new Date(2024, 0, 1).getTime(), end: new Date(2024, 0, 5).getTime() });
    expect(data.unit).toBe('ms');
  });

  it('leaves dates the spec parses its own way as they are written', () => {
    const parsed = (parse: unknown): MaidrLayer => layerOf({
      data: { values: [{ t: '2024-01-15', v: 1 }, { t: '2024-01-16', v: 2 }], format: { parse } },
      mark: 'bar',
      encoding: { x: { field: 't', type: 'temporal', title: 'When' }, y: { field: 'v', type: 'quantitative' } },
    });
    const written = (layer: MaidrLayer): unknown[] => (layer.data as { x: unknown }[]).map(point => point.x);

    // A pattern of its own, or no parsing at all.
    expect(written(parsed({ t: 'date:\'%Y-%d-%m\'' }))).toEqual(['2024-01-15', '2024-01-16']);
    expect(written(parsed(null))).toEqual(['2024-01-15', '2024-01-16']);
    expect(parsed(null).axes?.x).toEqual({ label: 'When' });
    // A plain `date` parse is Vega's own, and parses as it does.
    expect(written(parsed({ t: 'date' }))).toEqual([Date.UTC(2024, 0, 15), Date.UTC(2024, 0, 16)]);
  });

  it('leaves a temporal channel holding any text that is not an ISO date as it was', () => {
    const layer = chart('bar', ['2024-01-15', 'Jan 16, 2024']);
    const unreal = chart('bar', ['2024-01-15', '2024-13-45']);

    expect(layer.axes?.x).toEqual({ label: 'When' });
    expect((layer.data as { x: string }[]).map(point => point.x)).toEqual(['2024-01-15', 'Jan 16, 2024']);
    expect((unreal.data as { x: string }[]).map(point => point.x)).toEqual(['2024-01-15', '2024-13-45']);
  });

  it.each([
    ['a layer', { layer: [{ mark: 'bar', encoding: { x: { field: 't', type: 'temporal' }, y: { field: 'v', type: 'quantitative' } } }] }],
    ['a facet\'s panel', { facet: { column: { field: 'p' } }, spec: { mark: 'bar', encoding: { x: { field: 't', type: 'temporal' }, y: { field: 'v', type: 'quantitative' } } } }],
  ])('keeps the parse its parent\'s data declares for %s', (_where, composite) => {
    const values = [{ t: '2024-01-15', v: 1, p: 'A' }, { t: '2024-01-16', v: 2, p: 'B' }];
    const written = (format: Record<string, unknown>): unknown[] => vegaLiteToMaidr({ data: { values, ...format }, ...composite } as unknown as VegaLiteSpec)
      .subplots
      .flat()
      .flatMap(subplot => subplot.layers)
      .flatMap(layer => (layer.data as { x: unknown }[]).map(point => point.x));

    expect(written({ format: { parse: null } })).toEqual(['2024-01-15', '2024-01-16']);
    expect(written({})).toEqual([Date.UTC(2024, 0, 15), Date.UTC(2024, 0, 16)]);
  });

  it.each(['bar', 'line'])('reads a year written as text on a %s chart as it is written', (mark) => {
    // All digits, as an instant carried as a category is: read as one, 2024
    // was two seconds past the start of 1970.
    const layer = chart(mark, ['2024', '2025']);

    expect(layer.axes?.x).toEqual({ label: 'When' });
    expect((layer.data as unknown[]).flat().map(point => (point as { x: string }).x)).toEqual(['2024', '2025']);
  });

  it('names a ridgeline\'s ridges by their dates and leaves the density a number', () => {
    const months = [0, 3, 6].map(month => new Date(2012, month, 1));
    const ridges = (row: Record<string, unknown>): MaidrLayer => vegaLiteToMaidr({
      mark: 'area',
      transform: [{ density: 'temp', groupby: ['month'], extent: [0, 30], steps: 2 }],
      encoding: {
        x: { field: 'value', type: 'quantitative', title: 'Temperature' },
        y: { field: 'density', type: 'quantitative' },
        row: { field: 'month', title: 'Month', ...row },
      },
    } as unknown as VegaLiteSpec, makeView({
      data_0: months.flatMap(month => [0, 15, 30].map((value, i) => ({ month, value, density: i / 10 }))),
      cell: months.map(month => ({ datum: { month, count: 3 } })),
    })).subplots[0][0].layers[0];
    const names = (layer: MaidrLayer): string[] => (layer.data as { x: string }[][]).map(ridge => ridge[0].x);

    const dated = ridges({ type: 'temporal' });
    const monthly = ridges({ type: 'ordinal', timeUnit: 'month' });

    // Listed bottom first. A date format on `y` would be read over the density.
    expect(names(dated)).toEqual(['7/1/2012', '4/1/2012', '1/1/2012']);
    expect(names(monthly)).toEqual(['July', 'April', 'January']);
    expect(dated.axes).toEqual({ x: { label: 'Temperature' }, y: { label: 'Month' }, z: { label: 'Month' } });
  });

  it.each([
    ['along x', 'y', 'x', 'x2'],
    ['up y', 'x', 'y', 'y2'],
  ])('reads a gantt drawn %s from its two ends, in dates and lengths of time', (_drawn, lane, start, end) => {
    const tasks = [['Design', 1, 5], ['1', 4, 12]] as const;
    const layer = layerOf({
      data: { values: tasks.map(([task, from, to]) => ({ task, from: new Date(2024, 0, from).getTime(), to: new Date(2024, 0, to).getTime() })) },
      mark: 'bar',
      encoding: {
        [lane]: { field: 'task', type: 'ordinal', title: 'Task' },
        [start]: { field: 'from', type: 'temporal', title: 'Date' },
        [end]: { field: 'to' },
      },
    });
    const data = layer.data as { unit?: string; points: { x: string; start: number; end: number }[][] };

    // A lane's name is under `x` either way: "1" is not an instant, and
    // "Design" does not take the format off the times.
    expect(layer.axes?.[start as 'x' | 'y']).toEqual({ label: 'Date', format: { type: 'date' } });
    expect(layer.axes?.[lane as 'x' | 'y']).toEqual({ label: 'Task' });
    expect(data.points.map(([point]) => point.x)).toEqual(['Design', '1']);
    expect(data.points.map(([point]) => point.start).map(FormatUtil.resolveFormat({ type: 'date' }))).toEqual(['1/1/2024', '1/4/2024']);
    expect(data.unit).toBe('ms');
  });

  it('leaves a quantitative or nominal channel with no format', () => {
    const layer = chart('point', [1, 2, 3], { type: 'quantitative' });

    expect(layer.axes?.x?.format).toBeUndefined();
  });
});
