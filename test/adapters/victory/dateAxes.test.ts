/**
 * An axis of `Date`s is announced as dates.
 *
 * A time series is handed to Victory as `Date`s, which it draws in the
 * reader's own time zone. A line or bar announced each one as its
 * `toString()` ("Mon Jan 15 2024 09:00:00 GMT-0600 (Central Standard Time)")
 * and a scatter as the number it is drawn at ("1,705,330,800,000").
 */
import type { MaidrLayer } from '@type/grammar';
import type { ReactNode } from 'react';
import { extractVictoryLayers, toMaidrLayer } from '@adapters/victory/converters';
import { describe, expect, it } from '@jest/globals';
import { Orientation } from '@type/grammar';
import { FormatUtil } from '@util/format';
import { createElement } from 'react';

interface VictoryStub {
  (props: Record<string, unknown>): null;
  displayName: string;
}

/** The extraction reads only `displayName` and the props. */
function stub(displayName: string): VictoryStub {
  const component = (): null => null;
  component.displayName = displayName;
  return component as VictoryStub;
}

const VictoryChart = stub('VictoryChart');
const VictoryBar = stub('VictoryBar');
const VictoryLine = stub('VictoryLine');
const VictoryScatter = stub('VictoryScatter');

/** Midnight on 15, 16 and 17 January, and nine to eleven on the 15th, the reader's own. */
const DAYS = [15, 16, 17].map(day => new Date(2024, 0, day));
const HOURS = [9, 10, 11].map(hour => new Date(2024, 0, 15, hour));

function series(xs: unknown[]): { x: unknown; y: number }[] {
  return xs.map((x, i) => ({ x, y: i + 1 }));
}

/** The one layer of a chart holding one mark. */
function layerOf(mark: ReactNode, chartProps: Record<string, unknown> = {}): MaidrLayer {
  const [info] = extractVictoryLayers(createElement(VictoryChart, chartProps, mark));
  return toMaidrLayer(info);
}

/** What the reader hears for each position a layer holds on an axis. */
function read(layer: MaidrLayer, key: 'x' | 'y'): string[] {
  const points = (layer.data as unknown[]).flat() as Record<string, string | number>[];
  return points.map(point => point[key]).map(FormatUtil.resolveFormat(layer.axes?.[key]?.format));
}

describe('victory charts over dates', () => {
  it('announces a line\'s dates as the days it is drawn on', () => {
    const layer = layerOf(createElement(VictoryLine, { data: series(DAYS) }));

    expect(layer.axes?.x?.format).toEqual({ type: 'date' });
    expect(read(layer, 'x')).toEqual(['1/15/2024', '1/16/2024', '1/17/2024']);
    expect(layer.axes?.y?.format).toBeUndefined();
  });

  it('announces a scatter\'s dates as dates, not as the numbers they are drawn at', () => {
    const layer = layerOf(createElement(VictoryScatter, { data: series(DAYS) }));

    expect((layer.data as { x: number }[]).map(point => point.x)).toEqual(DAYS.map(day => day.getTime()));
    expect(read(layer, 'x')).toEqual(['1/15/2024', '1/16/2024', '1/17/2024']);
  });

  it('reads a bar chart\'s dated categories on whichever axis holds them', () => {
    const upright = layerOf(createElement(VictoryBar, { data: series(DAYS) }));
    const sideways = layerOf(createElement(VictoryBar, { data: series(DAYS), horizontal: true }));

    expect(read(upright, 'x')).toEqual(['1/15/2024', '1/16/2024', '1/17/2024']);
    expect(sideways.orientation).toBe(Orientation.HORIZONTAL);
    expect(read(sideways, 'y')).toEqual(['1/15/2024', '1/16/2024', '1/17/2024']);
    expect(sideways.axes?.x?.format).toBeUndefined();
  });

  it('carries the instants, so hours of one day can be told apart', () => {
    const layer = layerOf(createElement(VictoryLine, { data: series(HOURS) }));
    const xs = (layer.data as { x: number }[][])[0].map(point => point.x);

    expect(xs).toEqual(HOURS.map(hour => hour.getTime()));
  });

  it('reads the same component twice the same way', () => {
    // The points it was handed are left as they were, so a second reading
    // still finds dates.
    const [info] = extractVictoryLayers(createElement(VictoryChart, {}, createElement(VictoryLine, { data: series(DAYS) })));

    const first = toMaidrLayer(info);
    const second = toMaidrLayer(info);

    expect(read(second, 'x')).toEqual(read(first, 'x'));
    expect(second.axes?.x?.format).toEqual({ type: 'date' });
  });

  it('leaves numbers, names and a mix with dates as they were', () => {
    const numbers = layerOf(createElement(VictoryLine, { data: series([1, 2, 3]) }));
    const mixed = layerOf(createElement(VictoryLine, { data: series([DAYS[0], 'later']) }));
    const scatter = layerOf(createElement(VictoryScatter, { data: series([1, 2, 3]) }));

    expect(numbers.axes?.x?.format).toBeUndefined();
    expect(mixed.axes?.x?.format).toBeUndefined();
    expect(scatter.axes?.x?.format).toBeUndefined();
  });
});

describe('a Victory scatter on a log scale', () => {
  const scales = (scale: unknown, of: 'chart' | 'mark'): (string | undefined)[] => {
    const own = of === 'mark' ? { scale } : {};
    const layer = layerOf(createElement(VictoryScatter, { data: series([1, 10, 100]), ...own }), of === 'chart' ? { scale } : {});
    return [layer.axes?.x?.scale, layer.axes?.y?.scale];
  };

  it('declares the axes the chart or the mark puts on one', () => {
    expect(scales({ x: 'log', y: 'linear' }, 'chart')).toEqual(['log', undefined]);
    expect(scales({ y: 'log' }, 'mark')).toEqual([undefined, 'log']);
    expect(scales('log', 'chart')).toEqual(['log', 'log']);
    expect(scales('linear', 'chart')).toEqual([undefined, undefined]);
  });

  it('knows a d3 log scale by its base', () => {
    const log = Object.assign(() => 0, { base: () => 10 });

    expect(scales({ x: log, y: () => 0 }, 'chart')).toEqual(['log', undefined]);
  });
});
