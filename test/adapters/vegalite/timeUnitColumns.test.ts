/**
 * A channel with a time unit is read from the unit's column.
 *
 * Vega-Lite writes `month(date)` to a column of its own, `month_date`, and
 * draws the mark there. The readers looked the channel up by its field, the
 * date as it was given: a box plot by month had a box for every date, and
 * two channels on one field (`x: month(date)`, `color: year(date)`) were
 * read as one.
 */
import type { VegaLiteSpec } from '@adapters/vegalite/types';
import type { BoxPoint, HeatmapData, MaidrLayer } from '@type/grammar';
import { vegaLiteToMaidr } from '@adapters/vegalite/converters';
import { describe, expect, it } from '@jest/globals';
import { FormatUtil } from '@util/format';

/** Six days of two years: the 2nd and the 20th of January, February and March. */
const DATES = [2012, 2013].flatMap(year => [0, 1, 2].flatMap(month => [2, 20].map(day => new Date(year, month, day, 12))));

/** The rows of a chart that draws every date, as Vega compiles them: the date, and each unit's column. */
const DRAWN = DATES.map((date, i) => ({
  date: date.getTime(),
  month_date: new Date(2012, date.getMonth(), 1),
  year_date: new Date(date.getFullYear(), 0, 1),
  monthdate_date: new Date(2012, date.getMonth(), date.getDate()),
  temp: i,
}));

function layersOf(spec: Record<string, unknown>): MaidrLayer[] {
  return vegaLiteToMaidr(spec as VegaLiteSpec).subplots[0][0].layers;
}

/** What the reader hears for each position a layer holds on its x axis. */
function read(layer: MaidrLayer): string[] {
  const points = (layer.data as unknown[]).flat() as { x: string | number }[];
  return points.map(point => point.x).map(FormatUtil.resolveFormat(layer.axes?.x?.format));
}

describe('vega-lite time unit columns', () => {
  it('draws one box for each month, named as the month', () => {
    const [layer] = layersOf({
      data: { values: DRAWN },
      mark: 'boxplot',
      encoding: {
        x: { field: 'date', timeUnit: 'month', type: 'ordinal', title: 'Month' },
        y: { field: 'temp', type: 'quantitative' },
      },
    });

    // A box for every date, each named by its digits, before.
    expect((layer.data as BoxPoint[]).map(box => box.z)).toEqual(['January', 'February', 'March']);
    expect(layer.axes?.x).toEqual({ label: 'Month' });
  });

  it('tells two channels on one field apart by their units', () => {
    // `x: month(date), y: mean(temp), color: year(date)`: a line for each year.
    const rows = [2012, 2013].flatMap(year => [0, 1, 2].map(month => ({
      month_date: new Date(2012, month, 1),
      year_date: new Date(year, 0, 1),
      mean_temp: year - 2000 + month,
    })));
    const [layer] = layersOf({
      data: { values: rows },
      mark: 'line',
      encoding: {
        x: { field: 'date', timeUnit: 'month', type: 'temporal' },
        y: { field: 'temp', type: 'quantitative', aggregate: 'mean' },
        color: { field: 'date', timeUnit: 'year', type: 'nominal', title: 'Year' },
      },
    });
    const lines = layer.data as { x: number; y: number; z: string }[][];

    expect(lines.map(line => line[0].z)).toEqual(['2012', '2013']);
    expect(lines.map(line => line.map(point => point.y))).toEqual([[12, 13, 14], [13, 14, 15]]);
    expect(read(layer)).toEqual(['January', 'February', 'March', 'January', 'February', 'March']);
    // The labels are still the field's, not the column's.
    expect(layer.axes?.x?.label).toBe('date');
    expect(layer.axes?.z?.label).toBe('Year');
  });

  it('reads a grid of two units of one field', () => {
    const [layer] = layersOf({
      data: { values: DRAWN.map(row => ({ ...row, date_date: new Date(2012, 0, new Date(row.date).getDate()) })) },
      mark: 'rect',
      encoding: {
        x: { field: 'date', timeUnit: 'date', type: 'ordinal' },
        y: { field: 'date', timeUnit: 'month', type: 'ordinal' },
        color: { field: 'temp', type: 'quantitative' },
      },
    });
    const grid = layer.data as HeatmapData;

    expect(grid.x.map(FormatUtil.resolveFormat(layer.axes?.x?.format))).toEqual(['2', '20']);
    expect(grid.y.map(FormatUtil.resolveFormat(layer.axes?.y?.format))).toEqual(['January', 'February', 'March']);
  });

  it('places a point where its unit draws it, not at the date it was given', () => {
    const [layer] = layersOf({
      data: { values: DRAWN },
      mark: 'point',
      encoding: {
        x: { field: 'date', timeUnit: 'monthdate', type: 'temporal' },
        y: { field: 'temp', type: 'quantitative' },
      },
    });
    const points = layer.data as { x: number }[];

    // The same day of two years is one place on the axis.
    expect(points[0].x).toBe(new Date(2012, 0, 2).getTime());
    expect(points[6].x).toBe(points[0].x);
  });

  it('reads the field where the rows have no column for the unit', () => {
    const [layer] = layersOf({
      data: { values: DRAWN.map(({ date, temp }) => ({ date, temp })) },
      mark: 'point',
      encoding: {
        x: { field: 'date', timeUnit: 'yearmonthdate', type: 'temporal' },
        y: { field: 'temp', type: 'quantitative' },
      },
    });

    expect((layer.data as { x: number }[])[0].x).toBe(DATES[0].getTime());
  });
});
