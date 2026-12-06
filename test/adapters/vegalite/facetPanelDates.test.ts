/**
 * A facet over a date or a time unit names each panel by its date, as the
 * header writes it, not by the epoch milliseconds Vega carries it as (#1855).
 *
 * Measured on vega-lite 6.5.0: a facet over `month(date)` drew its headers
 * "Jan", "Feb", "Mar" and its panels were read "date: 1704844800000"; one
 * over a temporal `date` drew "Jan 09, 2024" (in America/Chicago) over a
 * panel read "date: 1709596800000".
 */
import type { VegaLiteSpec } from '@adapters/vegalite/types';
import { vegaLiteToMaidr } from '@adapters/vegalite/converters';
import { afterAll, describe, expect, it, jest } from '@jest/globals';

// Faceted specs converted without a view say they are not outlined.
const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
afterAll(() => warn.mockRestore());

/** 10 January, 7 February and 5 March 2024, at midnight UTC, as Vega carries them. */
const INSTANTS = [Date.UTC(2024, 0, 10), Date.UTC(2024, 1, 7), Date.UTC(2024, 2, 5)];

/**
 * The panels' names of a column facet over `date`.
 * @param column - The facet channel
 * @param values - The rows' values of `date`
 * @returns The names, in order
 */
function panelNames(column: Record<string, unknown>, values: unknown[] = INSTANTS): string[] {
  const spec = {
    data: { values: values.map((date, a) => ({ a, b: 1, date })) },
    facet: { column: { field: 'date', ...column } },
    spec: { mark: 'point', encoding: { x: { field: 'a', type: 'quantitative' }, y: { field: 'b', type: 'quantitative' } } },
  } as unknown as VegaLiteSpec;
  return vegaLiteToMaidr(spec).subplots.flat().map(panel => panel.layers[0].title ?? '');
}

describe('a vega-lite facet over dates', () => {
  it('names a panel by the fields its time unit keeps', () => {
    // Before: "date: 1704844800000" and so on.
    expect(panelNames({ timeUnit: 'utcmonth', type: 'ordinal' })).toEqual(['date: January', 'date: February', 'date: March']);
  });

  it('names a panel over a date by its day, as the header writes it', () => {
    expect(panelNames({ timeUnit: 'utcyearmonthdate', type: 'ordinal' })[0]).toMatch(/^date: Jan 10, 2024$/);
  });

  it('writes a date with no time unit as a day in the zone the header is drawn in', () => {
    const day = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: '2-digit' });

    expect(panelNames({ type: 'temporal' })).toEqual(INSTANTS.map(instant => `date: ${day.format(instant)}`));
  });

  it('reads a year written as text as that year, not as milliseconds after 1970', () => {
    // As a spec converted without a view carries it: the text it wrote.
    // Before: "date: 1970" under a `utcyear` unit.
    expect(panelNames({ timeUnit: 'utcyear', type: 'ordinal' }, ['2025', '2024'])).toEqual(['date: 2024', 'date: 2025']);

    const day = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: '2-digit' });
    expect(panelNames({ type: 'temporal' }, ['2024'])).toEqual([`date: ${day.format(Date.UTC(2024, 0, 1))}`]);
  });

  it('reads a date carried as a number as an instant', () => {
    expect(panelNames({ timeUnit: 'utcyear', type: 'ordinal' }, [Date.UTC(2024, 5, 1)])).toEqual(['date: 2024']);
  });

  it('writes a value it cannot read as an instant as it is', () => {
    expect(panelNames({ type: 'temporal' }, ['later', 'sooner'])).toEqual(['date: later', 'date: sooner']);
  });

  it('leaves a facet over numbers that are not dates as it was', () => {
    expect(panelNames({ type: 'ordinal' }, [9, 10])).toEqual(['date: 9', 'date: 10']);
  });
});
