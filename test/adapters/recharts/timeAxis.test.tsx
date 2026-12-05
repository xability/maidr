/**
 * A time series is announced in dates.
 *
 * Recharts plots a time series from instants: epoch milliseconds on
 * `<XAxis scale="time" />`, or `Date` objects, with a `tickFormatter` to
 * print them. The adapter read `xKey` as a number or a name, so a chart of
 * timestamps was announced as "When is 1,705,298,400,000", a line over `Date`
 * objects read every point at 0, a scatter folded them into one point, and a
 * bar announced each `Date`'s `toString()`.
 */
import type { RechartsAdapterConfig } from '@adapters/recharts/types';
import type { MaidrLayer } from '@type/grammar';
import { timeAxisFor } from '@adapters/recharts/childProps';
import { convertRechartsToMaidr } from '@adapters/recharts/converters';
import { describe, expect, it } from '@jest/globals';
import { Orientation } from '@type/grammar';
import { FormatUtil } from '@util/format';
import { createElement, Fragment } from 'react';
import { BarChart, LineChart, ResponsiveContainer, XAxis, YAxis } from 'recharts';

/** Midnight on 15, 16 and 17 January, and nine to eleven on the 15th, the reader's own. */
const DAYS = [15, 16, 17].map(day => new Date(2024, 0, day));
const HOURS = [9, 10, 11].map(hour => new Date(2024, 0, 15, hour));

function rows(times: unknown[]): Record<string, unknown>[] {
  return times.map((t, i) => ({ t, v: i + 1 }));
}

function layerOf(config: Partial<RechartsAdapterConfig>): MaidrLayer {
  const maidr = convertRechartsToMaidr({ id: 'c', xKey: 't', yKeys: ['v'], ...config } as RechartsAdapterConfig);
  return maidr.subplots[0][0].layers[0];
}

/** What the reader hears for each position a layer holds on an axis. */
function read(layer: MaidrLayer, key: 'x' | 'y' = 'x'): string[] {
  const points = (layer.data as unknown[]).flat() as Record<string, string | number>[];
  return points.map(point => point[key]).map(FormatUtil.resolveFormat(layer.axes?.[key]?.format));
}

describe('recharts time series', () => {
  it.each(['line', 'scatter', 'bar', 'area'] as const)('reads a %s chart\'s Date objects as dates', (chartType) => {
    const layer = layerOf({ chartType, data: rows(DAYS) });

    expect(read(layer)).toEqual(['1/15/2024', '1/16/2024', '1/17/2024']);
  });

  it('tells Date objects hours apart by their time of day', () => {
    const layer = layerOf({ chartType: 'line', data: rows(HOURS) });

    expect(read(layer)).toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM', '1/15/2024, 11:00 AM']);
  });

  it('reads timestamps as dates on a chart that says its axis is a time scale', () => {
    const stamps = rows(HOURS.map(hour => hour.getTime()));
    const told = layerOf({ chartType: 'scatter', data: stamps, timeAxis: true });
    const untold = layerOf({ chartType: 'scatter', data: stamps });

    expect(read(told)).toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM', '1/15/2024, 11:00 AM']);
    // Without it a number is a number.
    expect(untold.axes?.x?.format).toBeUndefined();
  });

  it('puts the format on the axis a sideways bar chart stands its dates on', () => {
    const layer = layerOf({ chartType: 'bar', data: rows(DAYS), orientation: Orientation.HORIZONTAL });

    expect(read(layer, 'y')).toEqual(['1/15/2024', '1/16/2024', '1/17/2024']);
    expect(layer.axes?.x?.format).toBeUndefined();
  });

  it('reads every panel of a grid the same way', () => {
    const maidr = convertRechartsToMaidr({
      id: 'grid',
      xKey: 't',
      data: rows(DAYS),
      subplots: [[{ chartType: 'line', yKeys: ['v'] }, { chartType: 'bar', yKeys: ['v'] }]],
    });

    expect(maidr.subplots[0].map(panel => read(panel.layers[0])))
      .toEqual([['1/15/2024', '1/16/2024', '1/17/2024'], ['1/15/2024', '1/16/2024', '1/17/2024']]);
  });

  it('reads a Date in another column as its instant without calling the axis one of dates', () => {
    const layer = layerOf({ chartType: 'line', data: [{ t: 'Mon', v: DAYS[0] }, { t: 'Tue', v: DAYS[1] }] });
    const points = (layer.data as { x: string; y: number }[][])[0];

    expect(points.map(point => point.y)).toEqual([DAYS[0].getTime(), DAYS[1].getTime()]);
    expect(layer.axes?.x?.format).toBeUndefined();
  });

  it('leaves names and numbers as they were', () => {
    const names = layerOf({ chartType: 'line', data: rows(['Jan', 'Feb']) });
    const mixed = layerOf({ chartType: 'bar', data: rows([DAYS[0], 'later']) });

    expect(names.axes?.x?.format).toBeUndefined();
    expect(mixed.axes?.x?.format).toBeUndefined();
  });
});

describe('timeAxisFor', () => {
  it('reads a time scale off the axis that carries the positions', () => {
    const upright = createElement(
      LineChart,
      { width: 400, height: 300, data: [] },
      createElement(XAxis, { dataKey: 't', type: 'number', scale: 'time' }),
      createElement(YAxis, null),
    );
    const sideways = createElement(
      BarChart,
      { width: 400, height: 300, data: [], layout: 'vertical' },
      createElement(XAxis, { type: 'number' }),
      createElement(YAxis, { dataKey: 't', type: 'number', scale: 'time' }),
    );

    expect(timeAxisFor(upright, false)).toBe(true);
    expect(timeAxisFor(sideways, true)).toBe(true);
    expect(timeAxisFor(sideways, false)).toBe(false);
  });

  it('reads an axis nested inside a container or a fragment', () => {
    const nested = createElement(ResponsiveContainer, {
      width: 400,
      height: 300,
      children: createElement(Fragment, null, createElement(
        LineChart,
        { width: 400, height: 300, data: [] },
        createElement(XAxis, { dataKey: 't', scale: 'time' }),
      )),
    });

    expect(timeAxisFor(nested, false)).toBe(true);
  });

  it('answers no for another scale, a utc one among them, or for none', () => {
    const band = createElement(LineChart, { width: 400, height: 300, data: [] }, createElement(XAxis, { dataKey: 't', scale: 'band' }));
    const plain = createElement(LineChart, { width: 400, height: 300, data: [] }, createElement(XAxis, { dataKey: 't' }));

    const utc = createElement(LineChart, { width: 400, height: 300, data: [] }, createElement(XAxis, { dataKey: 't', scale: 'utc' }));

    expect(timeAxisFor(band, false)).toBe(false);
    expect(timeAxisFor(utc, false)).toBe(false);
    expect(timeAxisFor(plain, false)).toBe(false);
  });
});
