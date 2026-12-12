/**
 * @jest-environment jsdom
 *
 * A category is named by what its axis prints.
 *
 * A Recharts category axis prints each tick through its `tickFormatter`, so
 * a bar chart of timestamps under `<XAxis dataKey="at" tickFormatter={day} />`
 * shows "Jan 5" where the row holds 1,767,592,800,000. The adapter read the
 * row, and announced "Day is 1,767,592,800,000". `<MaidrRecharts>` now calls
 * the formatter on each row and hands the converter what it printed
 * (`categoryNames`), which the hook takes as an option.
 *
 * `<Maidr>` is stood in for so the data `<MaidrRecharts>` hands it can be
 * read; the chart itself is drawn.
 */

import type { MaidrRechartsProps, RechartsAdapterConfig } from '@adapters/recharts/types';
import type { Maidr as MaidrData, MaidrLayer } from '@type/grammar';
import type { ReactElement, ReactNode } from 'react';
import { categoryNamesFor, tickFormatterFor } from '@adapters/recharts/childProps';
import { convertRechartsToMaidr } from '@adapters/recharts/converters';
import { MaidrRecharts } from '@adapters/recharts/MaidrRecharts';
import { useRechartsAdapter } from '@adapters/recharts/useRechartsAdapter';
import { afterAll, afterEach, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, render, renderHook, waitFor } from '@testing-library/react';
import { Orientation } from '@type/grammar';
import { createElement, Fragment } from 'react';
import { Bar, BarChart, Line, LineChart, ResponsiveContainer, XAxis, YAxis } from 'recharts';

const seen: MaidrData[] = [];

// In the article `<Maidr>` draws, where the drawn ticks are counted.
jest.mock('../../../src/maidr-component', () => ({
  Maidr: ({ data, children }: { data: MaidrData; children: ReactNode }): ReactNode => {
    seen.push(data);
    return createElement('article', { id: `maidr-article-${data.id}` }, children);
  },
}));

class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

// The chart reports a formatter that throws on purpose.
const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
// Watched, not silenced: React says here when a state update escaped act().
const error = jest.spyOn(console, 'error');

beforeAll(() => {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverStub;
});

afterEach(() => {
  cleanup();
  seen.length = 0;
  warn.mockClear();
  const escaped = error.mock.calls.map(call => String(call[0])).filter(said => said.includes('not wrapped in act'));
  error.mockClear();
  // The drawn ticks are counted after Recharts draws them; a count that lands
  // outside act() is one the test did not wait for.
  expect(escaped).toEqual([]);
});

afterAll(() => {
  warn.mockRestore();
  error.mockRestore();
});

/**
 * Lets the chart count the ticks Recharts drew, inside act(): the count is
 * taken in the animation frame after the axis changes, and the state it sets
 * would otherwise land after the test, outside act().
 */
async function settle(): Promise<void> {
  await act(async () => {
    // The mutation callback queues its frame first; this one runs after it.
    await Promise.resolve();
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
  });
}

/** Midnight on 5, 6 and 7 January 2026, the reader's own. */
const DAYS = [5, 6, 7].map(day => new Date(2026, 0, day).getTime());
const VISITS = DAYS.map((at, index) => ({ at, visits: [12, 18, 9][index] }));
const Y_KEYS = ['visits'];

/** What the example's axis prints: "Jan 5". */
function day(at: unknown): string {
  return new Date(at as number).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

const NAMES = ['Jan 5', 'Jan 6', 'Jan 7'];

/**
 * A bar chart of the visits, its category axis as given.
 * @param axis - The `<XAxis>` props
 * @returns The chart
 */
function barChart(axis: Record<string, unknown>): ReactElement {
  return createElement(
    BarChart,
    { width: 400, height: 300, data: VISITS },
    createElement(XAxis, axis),
    createElement(YAxis, null),
    createElement(Bar, { dataKey: 'visits', isAnimationActive: false }),
  );
}

/**
 * The first layer `<MaidrRecharts>` hands MAIDR.
 * @param props - The wrapper's props, over a bar chart of the visits
 * @param child - The chart
 * @returns The layer
 */
async function layerOf(props: Partial<MaidrRechartsProps>, child: ReactElement): Promise<MaidrLayer> {
  render(createElement(MaidrRecharts, {
    id: 'visits',
    data: VISITS,
    chartType: 'bar',
    xKey: 'at',
    yKeys: Y_KEYS,
    ...props,
    children: child,
  } as MaidrRechartsProps));
  await settle();
  return seen[seen.length - 1].subplots[0][0].layers[0];
}

/** The first layer the converter builds for a config over the visits. */
function converted(config: Partial<RechartsAdapterConfig>): MaidrLayer {
  return convertRechartsToMaidr({ id: 'c', data: VISITS, xKey: 'at', yKeys: Y_KEYS, ...config } as RechartsAdapterConfig)
    .subplots[0][0]
    .layers[0];
}

describe('a category named by its axis\'s tickFormatter', () => {
  it('names each bar by what the axis prints', async () => {
    const layer = await layerOf({}, barChart({ dataKey: 'at', tickFormatter: day }));

    expect(layer.data).toEqual([
      { x: 'Jan 5', y: 12 },
      { x: 'Jan 6', y: 18 },
      { x: 'Jan 7', y: 9 },
    ]);
  });

  it('names each point of a line drawn on a category axis', async () => {
    const chart = createElement(
      LineChart,
      { width: 400, height: 300, data: VISITS },
      createElement(XAxis, { dataKey: 'at', tickFormatter: day }),
      createElement(Line, { dataKey: 'visits', isAnimationActive: false }),
    );

    const layer = await layerOf({ chartType: 'line' }, chart);

    expect((layer.data as { x: unknown }[][])[0].map(point => point.x)).toEqual(NAMES);
  });

  it('names the categories of bars drawn on their side off the <YAxis>', async () => {
    const chart = createElement(
      BarChart,
      { width: 400, height: 300, data: VISITS, layout: 'vertical' },
      createElement(XAxis, { type: 'number', tickFormatter: () => 'not this one' }),
      createElement(YAxis, { dataKey: 'at', type: 'category', tickFormatter: day }),
      createElement(Bar, { dataKey: 'visits', isAnimationActive: false }),
    );

    const layer = await layerOf({ orientation: Orientation.HORIZONTAL }, chart);

    expect(layer.data).toEqual([
      { x: 12, y: 'Jan 5' },
      { x: 18, y: 'Jan 6' },
      { x: 9, y: 'Jan 7' },
    ]);
  });

  it('hands the formatter the row\'s value and its place', async () => {
    const formatter = (value: unknown, index: number): string => `${value}#${index}`;

    // Every tick drawn, so each is numbered by its row's place.
    const layer = await layerOf({}, barChart({ dataKey: 'at', interval: 0, tickFormatter: formatter }));

    expect((layer.data as { x: unknown }[]).map(point => point.x)).toEqual(DAYS.map((at, index) => `${at}#${index}`));
  });

  it('keeps the value of a row the formatter throws on, and says so once', async () => {
    const formatter = (value: unknown): string => {
      if (value === DAYS[1])
        throw new Error('no such day');
      return day(value);
    };

    // Hidden, so that Recharts does not draw the ticks: it would call the
    // formatter too, and throw.
    const layer = await layerOf({}, barChart({ dataKey: 'at', hide: true, tickFormatter: formatter }));

    expect((layer.data as { x: unknown }[]).map(point => point.x)).toEqual(['Jan 5', DAYS[1], 'Jan 7']);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('tickFormatter threw on 1 of 3 rows (no such day)');
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['an empty string', ''],
    ['spaces', '   '],
    ['an object', { label: 'Jan 5' }],
    ['a React element', createElement('tspan', null, 'Jan 5')],
    ['not a number', Number.NaN],
    ['true', true],
  ])('keeps the value of a row the formatter returns %s for', async (_, returned) => {
    const layer = await layerOf({}, barChart({ dataKey: 'at', tickFormatter: () => returned }));

    expect((layer.data as { x: unknown }[]).map(point => point.x)).toEqual(DAYS);
    expect(warn).not.toHaveBeenCalled();
  });

  it('names a category by a number the formatter returns', async () => {
    const layer = await layerOf({}, barChart({ dataKey: 'at', tickFormatter: (value: number) => new Date(value).getDate() }));

    expect((layer.data as { x: unknown }[]).map(point => point.x)).toEqual([5, 6, 7]);
  });

  it('leaves a chart without a formatter as it was', async () => {
    const layer = await layerOf({}, barChart({ dataKey: 'at' }));

    expect((layer.data as { x: unknown }[]).map(point => point.x)).toEqual(DAYS);
  });

  it('does not name positions that are announced as dates', async () => {
    // Hidden, so that Recharts does not call the formatter to draw the ticks.
    const formatter = jest.fn(day);
    const onTimeScale = await layerOf({}, barChart({ dataKey: 'at', scale: 'time', hide: true, tickFormatter: formatter }));
    const told = await layerOf({ timeAxis: true }, barChart({ dataKey: 'at', hide: true, tickFormatter: formatter }));
    const dates = VISITS.map(row => ({ ...row, at: new Date(row.at) }));
    const ofDates = await layerOf({ data: dates }, barChart({ dataKey: 'at', hide: true, tickFormatter: formatter }));

    for (const layer of [onTimeScale, told, ofDates]) {
      expect((layer.data as { x: unknown }[]).map(point => point.x)).toEqual(DAYS);
      expect(layer.axes?.x?.format).toEqual({ type: 'date' });
    }
    // Where the axis says it is one of dates, the formatter is not called.
    expect(formatter).not.toHaveBeenCalled();
  });

  it('takes names given as a prop over the axis\'s formatter', async () => {
    const layer = await layerOf(
      { categoryNames: ['Mon', 'Tue', 'Wed'] },
      barChart({ dataKey: 'at', tickFormatter: day }),
    );

    expect((layer.data as { x: unknown }[]).map(point => point.x)).toEqual(['Mon', 'Tue', 'Wed']);
  });

  it('reads no panel\'s axis in a grid', async () => {
    render(createElement(MaidrRecharts, {
      id: 'grid',
      data: VISITS,
      xKey: 'at',
      yKeys: Y_KEYS,
      subplots: [[{ chartType: 'bar' }]],
      children: barChart({ dataKey: 'at', tickFormatter: day }),
    } as MaidrRechartsProps));
    await settle();

    const layer = seen[seen.length - 1].subplots[0][0].layers[0];
    expect((layer.data as { x: unknown }[]).map(point => point.x)).toEqual(DAYS);
  });
});

describe('tickFormatterFor', () => {
  it('reads the formatter off a category axis that carries the key', () => {
    expect(tickFormatterFor(barChart({ dataKey: 'at', tickFormatter: day }), false, 'at')).toBe(day);
    expect(tickFormatterFor(barChart({ dataKey: 'at', type: 'category', tickFormatter: day }), false, 'at')).toBe(day);
  });

  it('reads an axis nested inside a container or a fragment', () => {
    const nested = createElement(ResponsiveContainer, {
      width: 400,
      height: 300,
      children: createElement(Fragment, null, barChart({ dataKey: 'at', tickFormatter: day })),
    });

    expect(tickFormatterFor(nested, false, 'at')).toBe(day);
  });

  it('answers nothing for a number axis, whose formatter prints the ticks it chooses', () => {
    expect(tickFormatterFor(barChart({ dataKey: 'at', type: 'number', tickFormatter: day }), false, 'at')).toBeUndefined();
    // A `<YAxis>` is a number axis unless it says otherwise.
    const sideways = createElement(
      BarChart,
      { width: 400, height: 300, data: VISITS, layout: 'vertical' },
      createElement(YAxis, { dataKey: 'at', tickFormatter: day }),
    );
    expect(tickFormatterFor(sideways, true, 'at')).toBeUndefined();
  });

  it('answers nothing for an axis that carries another key, or none', () => {
    expect(tickFormatterFor(barChart({ dataKey: 'label', tickFormatter: day }), false, 'at')).toBeUndefined();
    expect(tickFormatterFor(barChart({ tickFormatter: day }), false, 'at')).toBeUndefined();
    expect(tickFormatterFor(barChart({ dataKey: (row: { at: number }) => row.at, tickFormatter: day }), false, 'at')).toBeUndefined();
  });

  it('answers nothing without a formatter that is a function', () => {
    expect(tickFormatterFor(barChart({ dataKey: 'at' }), false, 'at')).toBeUndefined();
    expect(tickFormatterFor(barChart({ dataKey: 'at', tickFormatter: 'short' }), false, 'at')).toBeUndefined();
  });
});

describe('categoryNamesFor', () => {
  it('answers one name per row, and none for a missing row', () => {
    const rows = [VISITS[0], null, VISITS[2]];

    expect(categoryNamesFor(rows, 'at', day)).toEqual({ names: ['Jan 5', null, 'Jan 7'], failed: 0, byPlace: false, unnamed: 0 });
  });

  it('hands the formatter each tick\'s place among the rows that are not missing, as Recharts does (#1917)', () => {
    // In Chromium, Recharts 3.8.1 calls it with a:0, b:1, c:2 and prints Q1, Q2, Q3.
    const rows = [{ t: 'a' }, null, { t: 'b' }, undefined, { t: 'c' }];
    const quarter = (_: unknown, index: number): string => `Q${index + 1}`;

    expect(categoryNamesFor(rows, 't', quarter, 0)).toEqual({ names: ['Q1', null, 'Q2', null, 'Q3'], failed: 0, byPlace: true, unnamed: 0 });
  });

  it('reads each category after a missing row by the tick the axis prints for it (#1917)', async () => {
    const rows = [{ t: 'a', v: 1 }, null, { t: 'b', v: 2 }, undefined, { t: 'c', v: 3 }] as unknown as Record<string, unknown>[];
    const quarter = (_: unknown, index: number): string => `Q${index + 1}`;

    render(createElement(MaidrRecharts, {
      id: 'quarters',
      data: rows,
      chartType: 'line',
      xKey: 't',
      yKeys: ['v'],
      children: createElement(
        LineChart,
        { width: 400, height: 200, data: rows },
        createElement(XAxis, { dataKey: 't', interval: 0, tickFormatter: quarter }),
        createElement(YAxis),
        createElement(Line, { dataKey: 'v', dot: true, isAnimationActive: false }),
      ),
    } as MaidrRechartsProps));
    await settle();

    const points = (seen.at(-1)?.subplots[0][0].layers[0].data as { x: unknown }[][])[0];
    expect(points.map(point => point.x)).toEqual(['Q1', 'Q2', 'Q3']);
  });

  // In Chromium, Recharts 3.8.1 draws 40 categories k0…k39 in 400 px under the
  // default interval as 11 ticks, k0, k3, k6, k10, …, and calls
  // `(value, index) => \`Q${index + 1}\`` with k0:0, k3:1, k6:2, …; under
  // `interval={2}` it draws k0, k3, k6, … as Q1, Q2, Q3, … (#1921).
  const MANY = Array.from({ length: 40 }, (_, index) => ({ t: `k${index}` }));
  const quarterOf = (_: unknown, index: number): string => `Q${index + 1}`;

  it('names only the rows whose tick a whole-number interval draws, by their place among the drawn ticks (#1921)', () => {
    const named = categoryNamesFor(MANY, 't', quarterOf, 2);

    expect(named?.names.slice(0, 7)).toEqual(['Q1', null, null, 'Q2', null, null, 'Q3']);
    expect(named?.names[39]).toBe('Q14');
    expect(named?.unnamed).toBe(26);
  });

  it('names no row by a formatter that reads its index where the drawn ticks depend on their width (#1921)', () => {
    const named = categoryNamesFor(MANY, 't', quarterOf, 'preserveEnd');
    const unset = categoryNamesFor(MANY, 't', quarterOf);

    expect(named?.names.every(name => name === null)).toBe(true);
    expect(named?.unnamed).toBe(40);
    expect(unset?.unnamed).toBe(40);
  });

  it('names every row where the axis drew as many ticks as there are rows, and none where it drew fewer (#1921)', () => {
    expect(categoryNamesFor(MANY, 't', quarterOf, 'preserveEnd', 40)?.names[39]).toBe('Q40');
    expect(categoryNamesFor(MANY, 't', quarterOf, 'preserveEnd', 11)?.unnamed).toBe(40);
  });

  it('reads a formatter that throws at one of two places as reading its index (#1921)', () => {
    const named = categoryNamesFor(MANY, 't', (value: unknown, index: number) => {
      if (index === 1)
        throw new Error('no second tick');
      return String(value);
    });

    expect(named?.unnamed).toBe(40);
  });

  it.each([1.5, -1, Number.NaN])('takes an interval of %s as one whose drawn ticks are not known (#1921)', (interval) => {
    expect(categoryNamesFor(MANY, 't', quarterOf, interval)?.unnamed).toBe(40);
  });

  it('names every row by a formatter that does not read its index, whichever ticks are drawn (#1921)', () => {
    const upper = (value: unknown): string => String(value).toUpperCase();

    const named = categoryNamesFor(MANY, 't', upper);

    expect(named?.names.slice(0, 4)).toEqual(['K0', 'K1', 'K2', 'K3']);
    expect(named?.unnamed).toBe(0);
  });

  it('answers nothing without data, a key or a formatter', () => {
    expect(categoryNamesFor(undefined, 'at', day)).toBeUndefined();
    expect(categoryNamesFor(VISITS, undefined, day)).toBeUndefined();
    expect(categoryNamesFor(VISITS, 'at', undefined)).toBeUndefined();
  });
});

describe('categoryNames', () => {
  it('names the categories of the layers that stand the key on an axis', () => {
    const rows = VISITS.map(row => ({ ...row, returning: row.visits / 3 }));

    const stacked = converted({ chartType: 'stacked_bar', data: rows, yKeys: ['visits', 'returning'], categoryNames: NAMES });
    const area = converted({ chartType: 'area', categoryNames: NAMES });

    expect((stacked.data as { x: unknown }[][]).map(series => series.map(point => point.x))).toEqual([NAMES, NAMES]);
    expect((area.data as { x: unknown }[][])[0].map(point => point.x)).toEqual(NAMES);
  });

  it('names every layer of a composed chart that has categories', () => {
    const maidr = convertRechartsToMaidr({
      id: 'c',
      data: VISITS,
      xKey: 'at',
      layers: [{ yKey: 'visits', chartType: 'bar' }, { yKey: 'visits', chartType: 'line' }],
      categoryNames: NAMES,
    });
    const [bars, line] = maidr.subplots[0][0].layers;

    expect((bars.data as { x: unknown }[]).map(point => point.x)).toEqual(NAMES);
    expect((line.data as { x: unknown }[][])[0].map(point => point.x)).toEqual(NAMES);
  });

  it('follows the bars round on a reversed axis', () => {
    const layer = converted({ chartType: 'bar', categoryAxisReversed: true, categoryNames: NAMES });

    expect(layer.data).toEqual([
      { x: 'Jan 7', y: 9 },
      { x: 'Jan 6', y: 18 },
      { x: 'Jan 5', y: 12 },
    ]);
  });

  it('leaves a scatter\'s positions as numbers', () => {
    const layer = converted({ chartType: 'scatter', categoryNames: NAMES });

    expect((layer.data as { x: unknown }[]).map(point => point.x)).toEqual(DAYS);
  });

  it('keeps the value of a row whose entry is not a name', () => {
    const layer = converted({ chartType: 'bar', categoryNames: ['Jan 5', null, ''] });

    expect((layer.data as { x: unknown }[]).map(point => point.x)).toEqual(['Jan 5', DAYS[1], DAYS[2]]);
  });

  it('is not read where the positions are announced as dates', () => {
    const layer = converted({ chartType: 'bar', timeAxis: true, categoryNames: NAMES });

    expect((layer.data as { x: unknown }[]).map(point => point.x)).toEqual(DAYS);
    expect(layer.axes?.x?.format).toEqual({ type: 'date' });
  });

  it('is not read in subplot mode', () => {
    const maidr = convertRechartsToMaidr({
      id: 'grid',
      data: VISITS,
      xKey: 'at',
      yKeys: Y_KEYS,
      subplots: [[{ chartType: 'bar' }]],
      categoryNames: NAMES,
    });

    expect((maidr.subplots[0][0].layers[0].data as { x: unknown }[]).map(point => point.x)).toEqual(DAYS);
  });

  it('reaches the converter through the hook, which calls no formatter', () => {
    const { result } = renderHook(() => useRechartsAdapter({
      id: 'h',
      data: VISITS,
      chartType: 'bar',
      xKey: 'at',
      yKeys: Y_KEYS,
      categoryNames: VISITS.map(row => day(row.at)),
    }));

    const layer = result.current.subplots[0][0].layers[0];
    expect((layer.data as { x: unknown }[]).map(point => point.x)).toEqual(NAMES);
  });

  it('keeps the hook\'s result across renders that write the same names inline', () => {
    const { result, rerender } = renderHook(() => useRechartsAdapter({
      id: 'h',
      data: VISITS,
      chartType: 'bar',
      xKey: 'at',
      yKeys: Y_KEYS,
      categoryNames: VISITS.map(row => day(row.at)),
    }));
    const first = result.current;

    rerender();

    expect(result.current).toBe(first);
  });
});

describe('the conversion memo under a tickFormatter', () => {
  it('holds when the parent renders again with a new formatter that prints the same', async () => {
    const chart = (): ReactElement => createElement(MaidrRecharts, {
      id: 'visits',
      data: VISITS,
      chartType: 'bar' as const,
      xKey: 'at',
      yKeys: Y_KEYS,
      // A new function every render, as an inline arrow is.
      children: barChart({ dataKey: 'at', tickFormatter: (value: unknown) => day(value) }),
    });
    const { rerender } = render(chart());
    await settle();

    rerender(chart());
    await settle();

    expect(seen[seen.length - 1]).toBe(seen[0]);
  });

  it('picks up a formatter that prints something else', async () => {
    const chart = (formatter: (value: unknown) => string): ReactElement => createElement(MaidrRecharts, {
      id: 'visits',
      data: VISITS,
      chartType: 'bar' as const,
      xKey: 'at',
      yKeys: Y_KEYS,
      children: barChart({ dataKey: 'at', tickFormatter: formatter }),
    });
    const { rerender } = render(chart(day));
    await settle();

    rerender(chart(value => `Day ${new Date(value as number).getDate()}`));
    await settle();

    const names = (seen[seen.length - 1].subplots[0][0].layers[0].data as { x: unknown }[]).map(point => point.x);
    expect(names).toEqual(['Day 5', 'Day 6', 'Day 7']);
  });
});

describe('a formatter that reads its index on an axis Recharts thins (#1921)', () => {
  const MANY = Array.from({ length: 40 }, (_, index) => ({ t: `k${index}`, v: index + 1 }));
  const quarter = (_: unknown, index: number): string => `Q${index + 1}`;

  async function xs(axis: Record<string, unknown>): Promise<unknown[]> {
    render(createElement(MaidrRecharts, {
      id: 'thinned',
      data: MANY,
      chartType: 'bar',
      xKey: 't',
      yKeys: ['v'],
      children: createElement(
        BarChart,
        { width: 400, height: 200, data: MANY },
        createElement(XAxis, { dataKey: 't', tickFormatter: quarter, ...axis }),
        createElement(YAxis, null),
        createElement(Bar, { dataKey: 'v', isAnimationActive: false }),
      ),
    } as MaidrRechartsProps));
    await settle();
    return (seen[seen.length - 1].subplots[0][0].layers[0].data as { x: unknown }[]).map(point => point.x);
  }

  it('reads each drawn tick by its label and every other category by its value under interval={2}', async () => {
    const read = await xs({ interval: 2 });

    expect(read.slice(0, 7)).toEqual(['Q1', 'k1', 'k2', 'Q2', 'k4', 'k5', 'Q3']);
    // Said once the drawn ticks are counted.
    await waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    expect(warn.mock.calls[0][0]).toContain('26 of 40 categories are read by their values');
  });

  it('reads every category by its value where the default interval leaves ticks out, and says so once', async () => {
    // jsdom measures no text, so a gap between the ticks is what thins them.
    const read = await xs({ minTickGap: 40 });

    expect(read.slice(0, 4)).toEqual(['k0', 'k1', 'k2', 'k3']);
    await waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    expect(warn.mock.calls[0][0]).toContain('Set interval={0}');
  });

  it('reads every category by its label where the default interval draws every tick, and says nothing', async () => {
    const few = MANY.slice(0, 5);

    render(createElement(MaidrRecharts, {
      id: 'few',
      data: few,
      chartType: 'bar',
      xKey: 't',
      yKeys: ['v'],
      children: createElement(
        BarChart,
        { width: 400, height: 200, data: few },
        createElement(XAxis, { dataKey: 't', tickFormatter: quarter }),
        createElement(YAxis, null),
        createElement(Bar, { dataKey: 'v', isAnimationActive: false }),
      ),
    } as MaidrRechartsProps));
    await settle();
    // Named once Recharts has drawn its ticks and they are counted.
    const read = (): unknown[] => (seen[seen.length - 1].subplots[0][0].layers[0].data as { x: unknown }[]).map(point => point.x);

    await waitFor(() => expect(read()).toEqual(['Q1', 'Q2', 'Q3', 'Q4', 'Q5']));
    expect(warn).not.toHaveBeenCalled();
  });

  it('hands MAIDR a live reading, so a redraw reaches a reader in the chart in place (#1929)', async () => {
    await xs({ interval: 0 });
    const byPlace = seen[seen.length - 1];
    cleanup();
    await layerOf({}, barChart({ dataKey: 'at', tickFormatter: day }));
    const byValue = seen[seen.length - 1];

    expect(byPlace.live).toBe(true);
    expect(byValue.live).toBeUndefined();
  });

  it('counts a whole-number interval from the first row on a reversed axis', async () => {
    // In Chromium, `reversed` with `interval={2}` draws k0, k3, k6, … as Q1,
    // Q2, Q3, …, from the right.
    const read = await xs({ interval: 2, reversed: true });

    expect(read.slice(-7)).toEqual(['Q3', 'k5', 'k4', 'Q2', 'k2', 'k1', 'Q1']);
  });

  it('reads every category by its label under interval={0}, and says nothing', async () => {
    const read = await xs({ interval: 0 });

    expect(read.slice(0, 4)).toEqual(['Q1', 'Q2', 'Q3', 'Q4']);
    expect(warn).not.toHaveBeenCalled();
  });
});
