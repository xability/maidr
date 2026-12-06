/**
 * @jest-environment jsdom
 *
 * A Recharts boxen with a segment of no height.
 *
 * The boxes were named by their place among each segment `<Bar>`'s
 * rectangles. Where two of a distribution's ladder positions share a value,
 * the segment between them has no height, and Recharts 3 draws no element
 * for it, so every later distribution's box in that segment sits one place
 * earlier. Named by place, one distribution took the next one's box and the
 * next was one box short. Each box is now named in its own segment, and the
 * boxes that cannot be found by their place are left out, with a warning.
 *
 * The chart is drawn by real Recharts. `<Maidr>` is stood in for so the
 * layer `<MaidrRecharts>` hands it can be read.
 */

import type { RechartsAdapterConfig } from '@adapters/recharts/types';
import type { BoxenBoxesSelector, Maidr as MaidrData, MaidrLayer } from '@type/grammar';
import type { ReactElement, ReactNode } from 'react';
import { MaidrRecharts } from '@adapters/recharts/MaidrRecharts';
import { afterEach, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { Bar, ComposedChart, Scatter, XAxis, YAxis } from 'recharts';

const seen: MaidrData[] = [];

jest.mock('../../../src/maidr-component', () => ({
  Maidr: ({ data, children }: { data: MaidrData; children: ReactNode }): ReactNode => {
    seen.push(data);
    return children;
  },
}));

beforeAll(() => {
  // Recharts reaches for ResizeObserver, which jsdom lacks.
  if (!('ResizeObserver' in globalThis)) {
    Object.defineProperty(globalThis, 'ResizeObserver', {
      configurable: true,
      value: class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    });
  }
});

afterEach(() => {
  cleanup();
  seen.length = 0;
  jest.restoreAllMocks();
});

interface Row {
  region: string;
  median: number;
  levels: { p: number; lo: number; hi: number }[];
  slow?: number[];
}

/** A row's positions from the deepest lower quantile up, as they stack. */
function positionsOf(row: Row): number[] {
  const outward = [...row.levels].sort((a, b) => a.p - b.p);
  return [...outward.map(l => l.lo), row.median, ...[...outward].reverse().map(l => l.hi)];
}

/**
 * Draws the boxen as stacked segments over a transparent base, every
 * segment carrying `box`, and any outliers as a `<Scatter>` carrying
 * `outlier`.
 *
 * @param rows - The distributions
 * @param config - What else `<MaidrRecharts>` is given
 * @returns The chart's container, the layer MAIDR was handed, and the warnings
 */
function draw(rows: Row[], config: Partial<RechartsAdapterConfig> = {}): { chart: HTMLElement; layer: MaidrLayer; warnings: string[] } {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const segments = positionsOf(rows[0]).length - 1;
  const drawn = rows.map((row) => {
    const positions = positionsOf(row);
    const bar: Record<string, number | string> = { region: row.region, base: positions[0] };
    for (let i = 0; i < segments; i++) {
      bar[`seg${i}`] = positions[i + 1] - positions[i];
    }
    return bar;
  });
  const outliers = rows.flatMap(row => (row.slow ?? []).map(value => ({ region: row.region, value })));
  const chart = createElement(
    ComposedChart,
    { width: 300, height: 400, data: drawn },
    createElement(XAxis, { dataKey: 'region', allowDuplicatedCategory: false }),
    createElement(YAxis, { domain: [0, 500] }),
    createElement(Bar, { dataKey: 'base', stackId: 'l', fill: 'transparent', isAnimationActive: false }),
    ...Array.from({ length: segments }, (_, i) =>
      createElement(Bar, { key: i, dataKey: `seg${i}`, stackId: 'l', className: 'box', isAnimationActive: false })),
    createElement(Scatter, { data: outliers, dataKey: 'value', className: 'outlier', isAnimationActive: false }),
  );
  const { container } = render(createElement(MaidrRecharts, {
    id: 'boxen',
    data: rows as unknown as Record<string, unknown>[],
    chartType: 'boxen',
    xKey: 'region',
    boxenConfig: { boxClassName: 'box', upperOutliersKey: 'slow' },
    ...config,
    children: chart as ReactElement,
  }));
  // The selectors are scoped to the article `<Maidr>` would draw, which is
  // stood in for here.
  container.id = 'maidr-article-boxen';
  const warnings = warn.mock.calls.map(call => String(call[0])).filter(text => text.includes('boxen'));
  return { chart: container, layer: seen[seen.length - 1].subplots[0][0].layers[0], warnings };
}

/**
 * Where each named box of each row is: its segment and its column, or null
 * for a box not named. A cell naming anything but one rectangle fails.
 */
function placesNamed(chart: HTMLElement, rows: (string | null)[][]): ([number, number] | null)[][] {
  const segments = [...chart.querySelectorAll('g.box')];
  return rows.map(row => row.map((cell) => {
    if (cell === null) {
      return null;
    }
    const matches = [...chart.querySelectorAll(cell)];
    expect(matches).toHaveLength(1);
    const segment = segments.findIndex(group => group.contains(matches[0]));
    const column = Math.round(Number(matches[0].getAttribute('x')) + Number(matches[0].getAttribute('width')) / 2);
    return [segment, column];
  }));
}

/** Each column's centre, from the lower segment, which draws a box in every one here. */
function columns(chart: HTMLElement): number[] {
  return [...chart.querySelectorAll('g.box')[0].querySelectorAll('.recharts-rectangle')]
    .map(box => Math.round(Number(box.getAttribute('x')) + Number(box.getAttribute('width')) / 2));
}

const A: Row = { region: 'A', median: 100, levels: [{ p: 0.25, lo: 80, hi: 140 }] };
const C: Row = { region: 'C', median: 150, levels: [{ p: 0.25, lo: 130, hi: 185 }] };

describe('a Recharts boxen with a segment of no height', () => {
  it('is drawn with no element for that segment', () => {
    // Why the boxes cannot all be named by place: B's lower quartile is its
    // median, and the lower segment draws two rectangles, A's and C's.
    const { chart } = draw([A, { region: 'B', median: 200, levels: [{ p: 0.25, lo: 200, hi: 260 }] }, C]);
    const segments = [...chart.querySelectorAll('g.box')];

    expect(segments.map(group => group.querySelectorAll('.recharts-bar-rectangle').length)).toEqual([2, 3]);
  });

  it('names every box in its own segment and column, leaving out those after the gap', () => {
    const { chart, layer, warnings } = draw([A, { region: 'B', median: 200, levels: [{ p: 0.25, lo: 200, hi: 260 }] }, C]);
    // The upper segment draws a box in every column.
    const x = [...chart.querySelectorAll('g.box')[1].querySelectorAll('.recharts-rectangle')]
      .map(box => Math.round(Number(box.getAttribute('x')) + Number(box.getAttribute('width')) / 2));

    // B's lower box was C's, and C's row was one box short.
    expect(placesNamed(chart, layer.selectors as (string | null)[][])).toEqual([
      [[0, x[0]], [1, x[0]]],
      [null, [1, x[1]]],
      [null, [1, x[2]]],
    ]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('"B" has two ladder positions of one value');
  });

  it('reads a median tied with the inner upper rung', () => {
    const { chart, layer, warnings } = draw([
      A,
      { region: 'B', median: 200, levels: [{ p: 0.25, lo: 170, hi: 200 }] },
      C,
    ]);
    const x = columns(chart);

    expect(placesNamed(chart, layer.selectors as (string | null)[][])).toEqual([
      [[0, x[0]], [1, x[0]]],
      [[0, x[1]], null],
      [[0, x[2]], null],
    ]);
    expect(warnings[0]).toContain('"B"');
  });

  it('leaves out only the segments with a gap in a ladder of several rungs', () => {
    const deep = (region: string, median: number, lows: number[], highs: number[]): Row => ({
      region,
      median,
      levels: [0.25, 0.125, 0.0625].map((p, i) => ({ p, lo: lows[i], hi: highs[i] })),
    });
    // B's two outermost lower rungs share 110: segment 0. D's median is its
    // 75th percentile: segment 3.
    const rows = [
      deep('A', 180, [150, 130, 110], [240, 310, 420]),
      deep('B', 210, [175, 110, 110], [260, 330, 450]),
      deep('C', 150, [130, 115, 95], [185, 240, 330]),
      deep('D', 160, [140, 120, 100], [160, 250, 340]),
    ];
    const { chart, layer, warnings } = draw(rows);
    const named = placesNamed(chart, layer.selectors as (string | null)[][]);

    expect(named.map(row => row.map(cell => cell === null ? null : cell[0]))).toEqual([
      [0, 1, 2, 3, 4, 5],
      [null, 1, 2, 3, 4, 5],
      [null, 1, 2, 3, 4, 5],
      [null, 1, 2, null, 4, 5],
    ]);
    // Every named box is in its own distribution's column.
    const x = [...chart.querySelectorAll('g.box')[1].querySelectorAll('.recharts-rectangle')]
      .map(box => Math.round(Number(box.getAttribute('x')) + Number(box.getAttribute('width')) / 2));
    for (const [row, cells] of named.entries()) {
      for (const cell of cells) {
        if (cell !== null) {
          expect(cell[1]).toBe(x[row]);
        }
      }
    }
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('"B", "D" have two ladder positions of one value');
  });

  it('keeps the outliers\' points beside the boxes it names', () => {
    const { chart, layer } = draw(
      [{ ...A, slow: [470] }, { region: 'B', median: 200, levels: [{ p: 0.25, lo: 200, hi: 260 }], slow: [480, 490] }, C],
      { boxenConfig: { boxClassName: 'box', upperOutliersKey: 'slow', outlierClassName: 'outlier' } },
    );
    const selectors = layer.selectors as BoxenBoxesSelector[];
    const symbols = [...chart.querySelectorAll('.outlier .recharts-symbols')];

    expect(selectors.map(row => (row.outliers ?? []).flatMap(one => [...chart.querySelectorAll(one)])))
      .toEqual([symbols.slice(0, 1), symbols.slice(1, 3), []]);
    expect(selectors.map(row => row.boxes.map(cell => cell === null))).toEqual([
      [false, false],
      [true, false],
      [true, false],
    ]);
  });

  it('names nothing where a distribution would be left with no box', () => {
    // B's three positions share one value, so neither of its boxes has height.
    const { layer, warnings } = draw([A, { region: 'B', median: 200, levels: [{ p: 0.25, lo: 200, hi: 200 }] }, C]);

    expect(layer.selectors).toBeUndefined();
    expect(warnings[0]).toContain('The boxes are not outlined.');
  });

  it('keeps a selectorOverride, and says nothing', () => {
    const { layer, warnings } = draw(
      [A, { region: 'B', median: 200, levels: [{ p: 0.25, lo: 200, hi: 260 }] }, C],
      { selectorOverride: '.box .recharts-rectangle' },
    );

    expect(layer.selectors).toBe('.box .recharts-rectangle');
    expect(warnings).toEqual([]);
  });

  it('names each distribution\'s boxes as before where every segment has height', () => {
    const { layer, warnings } = draw([A, { region: 'B', median: 200, levels: [{ p: 0.25, lo: 170, hi: 260 }] }, C]);

    expect(layer.selectors).toEqual([1, 2, 3].map(n =>
      [`#maidr-article-boxen .box .recharts-bar-rectangle:nth-child(${n}) .recharts-rectangle`]));
    expect(warnings).toEqual([]);
  });
});
