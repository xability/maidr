/**
 * @jest-environment jsdom
 *
 * A Recharts boxen with a segment of no height.
 *
 * The boxes are named by their place among each segment `<Bar>`'s
 * rectangles. Where two of a distribution's ladder positions share a value,
 * the segment between them has no height, and Recharts 3 draws no element
 * for it, so every later distribution's boxes in that segment sit one place
 * earlier. Named by place, one distribution took the next one's box and the
 * next was one box short. The boxen is now read without an outline, with a
 * warning, rather than outline another distribution's box.
 *
 * The chart is drawn by real Recharts. `<Maidr>` is stood in for so the
 * layer `<MaidrRecharts>` hands it can be read.
 */

import type { Maidr as MaidrData, MaidrLayer } from '@type/grammar';
import type { ReactElement, ReactNode } from 'react';
import { MaidrRecharts } from '@adapters/recharts/MaidrRecharts';
import { afterEach, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { Bar, BarChart, XAxis, YAxis } from 'recharts';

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

/**
 * Three distributions with one rung each. B's lower quartile is its median,
 * so its lower segment has no height when `flat` is set.
 *
 * @param flat - Whether B has a segment of no height
 * @returns The rows MAIDR reads
 */
function distributions(flat: boolean): Record<string, unknown>[] {
  return [
    { region: 'A', median: 100, levels: [{ p: 0.25, lo: 80, hi: 140 }] },
    { region: 'B', median: 200, levels: [{ p: 0.25, lo: flat ? 200 : 170, hi: 260 }] },
    { region: 'C', median: 150, levels: [{ p: 0.25, lo: 130, hi: 185 }] },
  ];
}

/**
 * Draws the boxen as stacked segments over a transparent base, every
 * segment carrying `box`.
 *
 * @param flat - Whether B has a segment of no height
 * @returns The chart's container and the layer MAIDR was handed
 */
function draw(flat: boolean): { chart: HTMLElement; layer: MaidrLayer } {
  const rows = distributions(flat);
  const drawn = rows.map((row) => {
    const [{ lo, hi }] = row.levels as { lo: number; hi: number }[];
    const median = row.median as number;
    return { region: row.region, base: lo, low: median - lo, high: hi - median };
  });
  const chart = createElement(
    BarChart,
    { width: 300, height: 400, data: drawn },
    createElement(XAxis, { dataKey: 'region' }),
    createElement(YAxis, { domain: [0, 500] }),
    createElement(Bar, { dataKey: 'base', stackId: 'l', fill: 'transparent', isAnimationActive: false }),
    createElement(Bar, { dataKey: 'low', stackId: 'l', className: 'box', isAnimationActive: false }),
    createElement(Bar, { dataKey: 'high', stackId: 'l', className: 'box', isAnimationActive: false }),
  );
  const { container } = render(createElement(MaidrRecharts, {
    id: 'boxen',
    data: rows,
    chartType: 'boxen',
    xKey: 'region',
    boxenConfig: { boxClassName: 'box' },
    children: chart as ReactElement,
  }));
  // The selectors are scoped to the article `<Maidr>` would draw, which is
  // stood in for here.
  container.id = 'maidr-article-boxen';
  return { chart: container, layer: seen[seen.length - 1].subplots[0][0].layers[0] };
}

describe('a Recharts boxen with a segment of no height', () => {
  it('is drawn with no element for that segment', () => {
    // Why the boxes cannot be named by place: the lower segment draws two
    // rectangles, A's and C's, and C's is second.
    const { chart } = draw(true);
    const segments = [...chart.querySelectorAll('g.box')];

    expect(segments).toHaveLength(2);
    expect(segments[0].querySelectorAll('.recharts-bar-rectangle')).toHaveLength(2);
    expect(segments[1].querySelectorAll('.recharts-bar-rectangle')).toHaveLength(3);
  });

  it('names no box rather than another distribution\'s, and says why', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { layer } = draw(true);

    // B's lower box was named as C's, and C's row was one box short.
    expect(layer.selectors).toBeUndefined();
    expect(warn.mock.calls.map(call => String(call[0])).filter(text => text.includes('boxen'))).toEqual([
      expect.stringContaining('"B"'),
    ]);
  });

  it('names each distribution\'s boxes where every segment has height', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { chart, layer } = draw(false);
    const rows = layer.selectors as string[][];

    expect(rows.map(row => row.flatMap(one => [...chart.querySelectorAll(one)]).length)).toEqual([2, 2, 2]);
    expect(warn.mock.calls.filter(call => String(call[0]).includes('boxen'))).toEqual([]);
  });
});
