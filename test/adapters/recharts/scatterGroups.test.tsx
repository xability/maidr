/**
 * @jest-environment jsdom
 *
 * A Recharts scatter of several series read as one cloud, and a bubble
 * chart's size read as a third value.
 *
 * A scatter of several `yKeys` was one layer per series with no highlight at
 * all: nothing on a Recharts symbol says which `<Scatter>` drew it. Read as
 * one layer, the points are listed series by series in the order the
 * `<Scatter>`s are declared, each naming its series, and the one selector
 * that names every symbol of the chart names the n-th point's as its n-th
 * match. MAIDR then offers the whole cloud and a view per series itself.
 *
 * The drawn order is a fact about the DOM Recharts renders, so real charts
 * are drawn for it. `<Maidr>` is stood in for so the data `<MaidrRecharts>`
 * hands it can be read; the stand-in draws the article MAIDR wraps a chart
 * in, which every selector is scoped to.
 */

import type { MaidrRechartsProps, RechartsAdapterConfig } from '@adapters/recharts/types';
import type { Maidr as MaidrData, MaidrLayer, ScatterPoint } from '@type/grammar';
import type { ReactElement, ReactNode } from 'react';
import { zAxisFor } from '@adapters/recharts/childProps';
import { convertRechartsToMaidr } from '@adapters/recharts/converters';
import { MaidrRecharts } from '@adapters/recharts/MaidrRecharts';
import { afterEach, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { cleanup, render } from '@testing-library/react';
import { TraceType } from '@type/grammar';
import { createElement, Fragment } from 'react';
import { ComposedChart, Scatter, ScatterChart, XAxis, YAxis, ZAxis } from 'recharts';

const seen: MaidrData[] = [];

jest.mock('../../../src/maidr-component', () => ({
  Maidr: ({ data, children }: { data: MaidrData; children: ReactNode }): ReactNode => {
    seen.push(data);
    const react = jest.requireActual<typeof import('react')>('react');
    return react.createElement('article', { id: `maidr-article-${data.id}` }, children);
  },
}));

class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

beforeAll(() => {
  // Recharts 3 observes its wrapper for size changes, which jsdom cannot do;
  // the charts below are given their size outright.
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverStub;
});

afterEach(() => {
  cleanup();
  seen.length = 0;
});

/** One row per station: two teams' readings at the same depth. */
const WIDE = [
  { depth: 1, bay: 16, cape: 12 },
  { depth: 3, bay: 14, cape: 15 },
  { depth: 2, bay: 11, cape: 13 },
];

/** One row per reading, a team's rows together. */
const LONG = [
  { depth: 1, temp: 16, team: 'Bay', mass: 4 },
  { depth: 3, temp: 14, team: 'Bay', mass: 9 },
  { depth: 2, temp: 13, team: 'Cape', mass: null },
  { depth: 4, temp: 12, team: 'Cape', mass: 2 },
];

function layersOf(overrides: Partial<RechartsAdapterConfig>): MaidrLayer[] {
  return convertRechartsToMaidr({
    id: 'c',
    chartType: 'scatter',
    xKey: 'depth',
    yKeys: ['bay', 'cape'],
    data: WIDE,
    ...overrides,
  } as RechartsAdapterConfig).subplots[0][0].layers;
}

/** Draws a chart through `<MaidrRecharts>` and returns the layers it built. */
function mount(props: Omit<MaidrRechartsProps, 'children'>, chart: ReactElement): MaidrLayer[] {
  render(createElement(MaidrRecharts, { ...props, children: chart }));
  const data = seen.at(-1);
  if (data === undefined)
    throw new Error('MaidrRecharts handed <Maidr> no data');
  return data.subplots[0][0].layers;
}

/** Where Recharts drew a symbol: the translation it places the path by. */
function centre(symbol: Element): [number, number] {
  const moved = /translate\(\s*(-?[\d.]+)[\s,]+(-?[\d.]+)/.exec(symbol.getAttribute('transform') ?? '');
  return [Number(moved?.[1]), Number(moved?.[2])];
}

/** Each value's place among the others, smallest first. */
function rank(values: number[]): number[] {
  return values.map(value => [...values].sort((a, b) => a - b).indexOf(value));
}

describe('a recharts scatter whose rows are clustered', () => {
  it('gives each point the cluster under clusterKey, and none where a row has none', () => {
    const data = LONG.map((row, k) => ({ ...row, km: [1, 'B', null, ' '][k] }));

    const [layer] = layersOf({ data, yKeys: ['temp'], scatterConfig: { groupKey: 'team', clusterKey: 'km' } });

    expect(layer.data).toStrictEqual([
      { x: 1, y: 16, zGroup: 'Bay', cluster: 1 },
      { x: 3, y: 14, zGroup: 'Bay', cluster: 'B' },
      { x: 2, y: 13, zGroup: 'Cape' },
      { x: 4, y: 12, zGroup: 'Cape' },
    ]);
  });

  it('carries the cluster into every series of a joined cloud, and reads none unasked', () => {
    const data = WIDE.map(row => ({ ...row, cluster: 'A' }));

    const [named] = layersOf({ data, scatterConfig: { clusterKey: 'cluster' } });
    const [unnamed] = layersOf({ data });

    expect((named.data as ScatterPoint[]).map(point => point.cluster)).toEqual(Array.from({ length: 6 }, () => 'A'));
    expect((unnamed.data as ScatterPoint[]).some(point => 'cluster' in point)).toBe(false);
  });
});

describe('a recharts scatter of several series', () => {
  it('is one layer whose points name their series, series by series', () => {
    const layers = layersOf({});

    expect(layers).toHaveLength(1);
    expect(layers[0].type).toBe(TraceType.SCATTER);
    // Unnamed, so the core names the whole cloud and each series' view itself.
    expect(layers[0].name).toBeUndefined();
    expect(layers[0].scatterGroups).toEqual({ levels: ['bay', 'cape'] });
    expect(layers[0].data).toEqual([
      { x: 1, y: 16, zGroup: 'bay' },
      { x: 3, y: 14, zGroup: 'bay' },
      { x: 2, y: 11, zGroup: 'bay' },
      { x: 1, y: 12, zGroup: 'cape' },
      { x: 3, y: 15, zGroup: 'cape' },
      { x: 2, y: 13, zGroup: 'cape' },
    ]);
  });

  it('names the series by fillKeys, and the legend by groupLabel', () => {
    const [layer] = layersOf({ fillKeys: ['Bay crew', 'Cape crew'], scatterConfig: { groupLabel: 'Team' } });

    expect(layer.scatterGroups).toEqual({ label: 'Team', levels: ['Bay crew', 'Cape crew'] });
    expect((layer.data as ScatterPoint[]).map(point => point.zGroup))
      .toEqual(['Bay crew', 'Bay crew', 'Bay crew', 'Cape crew', 'Cape crew', 'Cape crew']);
  });

  it('names every symbol of the chart with one selector', () => {
    const [layer] = layersOf({});

    expect(layer.selectors).toBe('#maidr-article-c .recharts-scatter-symbol .recharts-symbols');
  });

  it('is read and not outlined where a series has no value for a row', () => {
    const [layer, ...rest] = layersOf({ data: [...WIDE, { depth: 4, bay: 9, cape: null }] });

    expect(rest).toHaveLength(0);
    expect(layer.scatterGroups).toEqual({ levels: ['bay', 'cape'] });
    expect(layer.data).toHaveLength(8);
    expect(layer.selectors).toBeUndefined();
  });

  it('keeps a layer per series where two series share a name', () => {
    const layers = layersOf({ fillKeys: ['Team', 'Team'] });

    expect(layers.map(layer => layer.name)).toEqual(['Team', 'Team']);
    expect(layers.map(layer => layer.scatterGroups)).toEqual([undefined, undefined]);
    expect(layers[1].data).toEqual([{ x: 1, y: 12 }, { x: 3, y: 15 }, { x: 2, y: 13 }]);
  });

  it('keeps a composed chart\'s scatter layers one layer each', () => {
    const layers = layersOf({
      chartType: undefined,
      yKeys: undefined,
      layers: [
        { yKey: 'bay', chartType: 'scatter', name: 'Bay' },
        { yKey: 'cape', chartType: 'line', name: 'Cape' },
        { yKey: 'cape', chartType: 'scatter', name: 'Cape points' },
      ],
    });

    expect(layers.map(layer => layer.type)).toEqual([TraceType.SCATTER, TraceType.LINE, TraceType.SCATTER]);
    expect(layers.map(layer => layer.name)).toEqual(['Bay', 'Cape', 'Cape points']);
    expect(layers[0].scatterGroups).toBeUndefined();
    expect(layers[0].data).toEqual([{ x: 1, y: 16 }, { x: 3, y: 14 }, { x: 2, y: 11 }]);
  });

  it('joins the series of each panel of a grid on their own', () => {
    const { subplots } = convertRechartsToMaidr({
      id: 'c',
      xKey: 'depth',
      data: WIDE,
      subplots: [
        { chartType: 'scatter', yKeys: ['bay', 'cape'] },
        { chartType: 'scatter', yKeys: ['bay'] },
      ],
    });

    expect(subplots[0][0].layers).toHaveLength(1);
    expect(subplots[0][0].layers[0].scatterGroups).toEqual({ levels: ['bay', 'cape'] });
    expect(subplots[0][0].layers[0].selectors).toContain('.maidr-panel-0-0');
    expect(subplots[0][1].layers[0].scatterGroups).toBeUndefined();
  });

  it('matches the symbols Recharts draws in the order of the points', () => {
    const [layer] = mount(
      { id: 'drawn', chartType: 'scatter', xKey: 'depth', yKeys: ['bay', 'cape'], data: WIDE },
      createElement(
        ComposedChart,
        { width: 400, height: 300, data: WIDE },
        createElement(XAxis, { dataKey: 'depth', type: 'number' }),
        createElement(YAxis, { type: 'number' }),
        createElement(Scatter, { dataKey: 'bay', isAnimationActive: false }),
        createElement(Scatter, { dataKey: 'cape', isAnimationActive: false }),
      ),
    );

    const points = layer.data as ScatterPoint[];
    const symbols = [...document.querySelectorAll(layer.selectors as string)];
    expect(symbols).toHaveLength(points.length);
    // The n-th symbol is drawn where the n-th point is: further right for a
    // larger x, further up the page for a larger y.
    expect(rank(symbols.map(symbol => centre(symbol)[0]))).toEqual(rank(points.map(point => point.x)));
    expect(rank(symbols.map(symbol => centre(symbol)[1]))).toEqual(rank(points.map(point => -point.y)));
  });

  it('is read and not outlined where the <Scatter>s are declared in another order than yKeys', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const [layer] = mount(
      { id: 'swapped', chartType: 'scatter', xKey: 'depth', yKeys: ['bay', 'cape'], data: WIDE },
      createElement(
        ComposedChart,
        { width: 400, height: 300, data: WIDE },
        createElement(XAxis, { dataKey: 'depth', type: 'number' }),
        createElement(YAxis, { type: 'number' }),
        createElement(Scatter, { dataKey: 'cape', isAnimationActive: false }),
        createElement(Scatter, { dataKey: 'bay', isAnimationActive: false }),
      ),
    );

    // The n-th symbol would be the other series' point, so none is named.
    expect(layer.selectors).toBeUndefined();
    expect((layer.data as ScatterPoint[]).map(point => point.zGroup)).toEqual(['bay', 'bay', 'bay', 'cape', 'cape', 'cape']);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('yKeys'));
    warn.mockRestore();
  });
});

describe('a recharts scatter of one series', () => {
  it('is a plain layer, with no group on its points', () => {
    const [layer, ...rest] = layersOf({ yKeys: ['bay'] });

    expect(rest).toHaveLength(0);
    expect(layer.scatterGroups).toBeUndefined();
    expect(layer.axes?.z).toBeUndefined();
    expect(layer.data).toEqual([{ x: 1, y: 16 }, { x: 3, y: 14 }, { x: 2, y: 11 }]);
    expect(layer.selectors).toBe('#maidr-article-c .recharts-scatter-symbol .recharts-symbols');
  });
});

describe('a recharts scatter drawn as one <Scatter> per group', () => {
  const grouped = { data: LONG, yKeys: ['temp'], yLabel: 'Temperature' };

  it('reads groupKey as each point\'s group, the groups in the order the rows name them', () => {
    const [layer, ...rest] = layersOf({ ...grouped, scatterConfig: { groupKey: 'team', groupLabel: 'Team' } });

    expect(rest).toHaveLength(0);
    expect(layer.scatterGroups).toEqual({ label: 'Team', levels: ['Bay', 'Cape'] });
    expect(layer.data).toEqual([
      { x: 1, y: 16, zGroup: 'Bay' },
      { x: 3, y: 14, zGroup: 'Bay' },
      { x: 2, y: 13, zGroup: 'Cape' },
      { x: 4, y: 12, zGroup: 'Cape' },
    ]);
  });

  it('leaves a row that names no group without one', () => {
    const [layer] = layersOf({
      ...grouped,
      data: [...LONG, { depth: 5, temp: 10, team: '' }, { depth: 6, temp: 9 }],
      scatterConfig: { groupKey: 'team' },
    });

    expect((layer.data as ScatterPoint[]).slice(4)).toEqual([{ x: 5, y: 10 }, { x: 6, y: 9 }]);
    expect(layer.scatterGroups).toEqual({ levels: ['Bay', 'Cape'] });
  });

  it('matches the symbols of every <Scatter> in the order of the rows', () => {
    const rows = LONG.map(({ depth, temp, team }) => ({ depth, temp, team }));
    const [layer] = mount(
      { id: 'grouped', chartType: 'scatter', xKey: 'depth', yKeys: ['temp'], data: rows, scatterConfig: { groupKey: 'team' } },
      createElement(
        ScatterChart,
        { width: 400, height: 300 },
        createElement(XAxis, { dataKey: 'depth', type: 'number' }),
        createElement(YAxis, { dataKey: 'temp', type: 'number' }),
        createElement(Scatter, { name: 'Bay', data: rows.filter(row => row.team === 'Bay'), isAnimationActive: false }),
        createElement(Scatter, { name: 'Cape', data: rows.filter(row => row.team === 'Cape'), isAnimationActive: false }),
      ),
    );

    const points = layer.data as ScatterPoint[];
    const symbols = [...document.querySelectorAll(layer.selectors as string)];
    expect(symbols).toHaveLength(4);
    expect(rank(symbols.map(symbol => centre(symbol)[0]))).toEqual(rank(points.map(point => point.x)));
    expect(rank(symbols.map(symbol => centre(symbol)[1]))).toEqual(rank(points.map(point => -point.y)));
  });
});

describe('a recharts bubble chart', () => {
  it('reads zKey as a numeric z, named by zLabel, leaving a missing measurement out', () => {
    const [layer] = layersOf({
      data: LONG,
      yKeys: ['temp'],
      scatterConfig: { zKey: 'mass', zLabel: 'Mass (g)' },
    });

    expect(layer.data).toEqual([
      { x: 1, y: 16, z: 4 },
      { x: 3, y: 14, z: 9 },
      { x: 2, y: 13 },
      { x: 4, y: 12, z: 2 },
    ]);
    expect(layer.axes?.z).toEqual({ label: 'Mass (g)' });
    expect(layer.scatterGroups).toBeUndefined();
  });

  it('names the measurement by its key when it has no label', () => {
    const [layer] = layersOf({ data: LONG, yKeys: ['temp'], scatterConfig: { zKey: 'mass' } });

    expect(layer.axes?.z).toEqual({ label: 'mass' });
  });

  it('announces no third axis for a key no row holds a number under', () => {
    const [layer] = layersOf({ data: LONG, yKeys: ['temp'], scatterConfig: { zKey: 'team', zLabel: 'Team' } });

    expect(layer.axes?.z).toBeUndefined();
    expect((layer.data as ScatterPoint[]).every(point => point.z === undefined)).toBe(true);
  });

  it('carries both the group and the size of a grouped bubble chart', () => {
    const [layer] = layersOf({
      data: LONG,
      yKeys: ['temp'],
      scatterConfig: { zKey: 'mass', groupKey: 'team' },
    });

    expect((layer.data as ScatterPoint[])[0]).toEqual({ x: 1, y: 16, z: 4, zGroup: 'Bay' });
    expect(layer.axes?.z).toEqual({ label: 'mass' });
    expect(layer.scatterGroups).toEqual({ levels: ['Bay', 'Cape'] });
  });

  it('reads the key and the name off a <ZAxis> whose range sizes the symbols', () => {
    const sized = createElement(Fragment, null, createElement(ZAxis, { dataKey: 'mass', range: [40, 400], name: 'Mass' }));
    const unnamed = createElement(ZAxis, { dataKey: 'mass', range: [40, 400] });

    expect(zAxisFor(sized)).toEqual({ zKey: 'mass', zLabel: 'Mass' });
    expect(zAxisFor(unnamed)).toEqual({ zKey: 'mass' });
  });

  it('reads nothing off a <ZAxis> that draws every symbol the same size', () => {
    // Recharts' own default range is [64, 64].
    expect(zAxisFor(createElement(ZAxis, { dataKey: 'mass' }))).toBeUndefined();
    expect(zAxisFor(createElement(ZAxis, { dataKey: 'mass', range: [64, 64] }))).toBeUndefined();
    expect(zAxisFor(createElement(ZAxis, { range: [40, 400] }))).toBeUndefined();
    expect(zAxisFor(createElement(XAxis, { dataKey: 'mass' }))).toBeUndefined();
  });

  it('takes the <ZAxis> of the chart it wraps, but not over a key the config names', () => {
    const rows = LONG.filter(row => row.mass !== null);
    const chart = createElement(
      ScatterChart,
      { width: 400, height: 300 },
      createElement(XAxis, { dataKey: 'depth', type: 'number' }),
      createElement(YAxis, { dataKey: 'temp', type: 'number' }),
      createElement(ZAxis, { dataKey: 'mass', range: [40, 400], name: 'Mass' }),
      createElement(Scatter, { data: rows, isAnimationActive: false }),
    );
    const props = { chartType: 'scatter' as const, xKey: 'depth', yKeys: ['temp'], data: rows };

    const [read] = mount({ id: 'read', ...props }, chart);
    const [told] = mount({ id: 'told', ...props, scatterConfig: { zKey: 'depth', zLabel: 'Depth again' } }, chart);

    expect((read.data as ScatterPoint[]).map(point => point.z)).toEqual([4, 9, 2]);
    expect(read.axes?.z).toEqual({ label: 'Mass' });
    expect(told.axes?.z).toEqual({ label: 'Depth again' });
    // Recharts sized the symbols by that same key: one symbol per point.
    expect(document.querySelectorAll(read.selectors as string)).toHaveLength(3);
  });
});

describe('a recharts scatter on a log scale', () => {
  it('declares the axis the config says is logarithmic', () => {
    const [layer] = layersOf({ scatterConfig: { xScale: 'log', yScale: 'linear' } });

    expect(layer.axes?.x?.scale).toBe('log');
    expect(layer.axes?.y?.scale).toBeUndefined();
  });
});
