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

  it('leaves a temporal channel whose values are not instants as it was', () => {
    // No compiled view: the rows are the spec's own, dates still as text.
    const layer = chart('bar', ['2024-01-15', '2024-01-16']);

    expect(layer.axes?.x).toEqual({ label: 'When' });
    expect((layer.data as { x: string }[]).map(point => point.x)).toEqual(['2024-01-15', '2024-01-16']);
  });

  it('leaves a quantitative or nominal channel with no format', () => {
    const layer = chart('point', [1, 2, 3], { type: 'quantitative' });

    expect(layer.axes?.x?.format).toBeUndefined();
  });
});
