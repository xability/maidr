/**
 * @jest-environment jsdom
 *
 * A Recharts boxen's outliers, named by the `<Scatter>` that draws them.
 *
 * The ladder is drawn as stacked `<Bar>`s and the outliers as a `<Scatter>`,
 * so no element holds a distribution. The adapter listed each one's boxes
 * and had no way to name its outliers' points, and every outlier outlined
 * the middle box of its ladder. With `boxenConfig.outlierClassName`, each
 * distribution names its own run of the `<Scatter>`'s points.
 *
 * The chart is drawn by real Recharts. `<Maidr>` is stood in for so the
 * layer `<MaidrRecharts>` hands it can be read.
 */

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
});

/** Three distributions with one rung each; B has no median, and is not read. */
const DISTRIBUTIONS = [
  { region: 'A', median: 100, levels: [{ p: 0.25, lo: 80, hi: 140 }], fast: [20], slow: [470, 490] },
  { region: 'B', levels: [{ p: 0.25, lo: 400, hi: 440 }], slow: [480] },
  { region: 'C', median: 150, levels: [{ p: 0.25, lo: 130, hi: 185 }], fast: [60, 40] },
];

/**
 * The stacked segments: a transparent base, then the two boxes. B is drawn
 * split at the middle of its rung, so that each segment draws a box in every
 * column.
 */
const DRAWN = DISTRIBUTIONS.map((row) => {
  const [{ lo, hi }] = row.levels;
  const middle = row.median ?? (lo + hi) / 2;
  return { region: row.region, base: lo, low: middle - lo, high: hi - middle };
});

/** One point per outlier, each row's together, in the order of the data. */
const OUTLIERS = DISTRIBUTIONS.flatMap(row =>
  [...(row.fast ?? []), ...row.slow ?? []].map(value => ({ region: row.region, value })));

/**
 * Draws the boxen, the outliers as a `<Scatter>` carrying `outlier`.
 * @param outlierClassName - What `boxenConfig.outlierClassName` says, if anything
 * @returns The chart's container and the layer MAIDR was handed
 */
function draw(outlierClassName?: string): { chart: HTMLElement; layer: MaidrLayer } {
  const chart = createElement(
    ComposedChart,
    { width: 300, height: 400, data: DRAWN },
    createElement(XAxis, { dataKey: 'region', allowDuplicatedCategory: false }),
    createElement(YAxis, { domain: [0, 500] }),
    createElement(Bar, { dataKey: 'base', stackId: 'l', fill: 'transparent', isAnimationActive: false }),
    createElement(Bar, { dataKey: 'low', stackId: 'l', className: 'box', isAnimationActive: false }),
    createElement(Bar, { dataKey: 'high', stackId: 'l', className: 'box', isAnimationActive: false }),
    createElement(Scatter, { data: OUTLIERS, dataKey: 'value', className: 'outlier', isAnimationActive: false }),
  );
  const { container } = render(createElement(MaidrRecharts, {
    id: 'boxen',
    data: DISTRIBUTIONS,
    chartType: 'boxen',
    xKey: 'region',
    boxenConfig: { lowerOutliersKey: 'fast', upperOutliersKey: 'slow', boxClassName: 'box', outlierClassName },
    children: chart as ReactElement,
  }));
  container.id = 'maidr-article-boxen';
  return { chart: container, layer: seen[seen.length - 1].subplots[0][0].layers[0] };
}

/**
 * Where Recharts drew a scatter symbol, from the translation it draws it at.
 * @param symbol - A `path.recharts-symbols`
 * @returns Its centre
 */
function centreOf(symbol: Element): [number, number] {
  const [x, y] = (symbol.getAttribute('transform') ?? '').match(/-?[\d.]+/g)?.map(Number) ?? [];
  return [x, y];
}

describe('a Recharts boxen\'s outliers', () => {
  it('name each distribution\'s run of the scatter\'s points, beside its boxes', () => {
    const { chart, layer } = draw('outlier');
    const selectors = layer.selectors as BoxenBoxesSelector[];
    const symbols = [...chart.querySelectorAll('.outlier .recharts-symbols')];

    // A, then C: B is not read, and its point is passed over.
    expect(symbols).toHaveLength(6);
    expect(selectors).toHaveLength(2);
    const named = selectors.map(selector => (selector.outliers ?? []).flatMap(one => [...chart.querySelectorAll(one)]));
    expect(named).toEqual([symbols.slice(0, 3), symbols.slice(4, 6)]);
    // Each run is drawn in its own distribution's column, where its boxes are.
    for (const [row, marks] of named.entries()) {
      const boxes = (selectors[row].boxes as string[]).flatMap(one => [...chart.querySelectorAll(one)]);
      expect(boxes).toHaveLength(2);
      const column = Number(boxes[0].getAttribute('x')) + Number(boxes[0].getAttribute('width')) / 2;
      for (const mark of marks) {
        // Recharts rounds a rectangle's `x` to the pixel.
        expect(centreOf(mark)[0]).toBeCloseTo(column, 0);
      }
    }
  });

  it('are named as the boxes alone without outlierClassName', () => {
    const { layer } = draw();

    expect(layer.selectors).toEqual([
      ['#maidr-article-boxen .box .recharts-bar-rectangle:nth-child(1) .recharts-rectangle'],
      ['#maidr-article-boxen .box .recharts-bar-rectangle:nth-child(3) .recharts-rectangle'],
    ]);
  });
});
