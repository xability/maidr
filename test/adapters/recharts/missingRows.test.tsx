/**
 * @jest-environment jsdom
 *
 * A missing row in `data` is read around, and outlined only where Recharts
 * draws the rows where they say (#1754).
 *
 * Every builder read a field off every row, so one `null` in `data` made the
 * conversion throw and the chart was not read at all. Recharts draws no mark
 * for a missing row, but on a category axis it places each row by its index
 * among all the rows, so the rows after a missing one are drawn one category
 * on: in Chromium, `[a=1, null, b=2, undefined, c=3]` draws 1 at a, 2 at c
 * and 3 nowhere. On a number axis it places them by value, and a `<Pie>`
 * leaves missing rows out.
 *
 * `<Maidr>` is stood in for so the data `<MaidrRecharts>` hands it can be
 * read; the chart itself is drawn.
 */

import type { MaidrRechartsProps, RechartsAdapterConfig } from '@adapters/recharts/types';
import type { Maidr as MaidrData, MaidrLayer } from '@type/grammar';
import type { ReactNode } from 'react';
import { numberAxisFor } from '@adapters/recharts/childProps';
import { convertRechartsToMaidr, missingRowWarning } from '@adapters/recharts/converters';
import { MaidrRecharts } from '@adapters/recharts/MaidrRecharts';
import { useRechartsAdapter } from '@adapters/recharts/useRechartsAdapter';
import { afterAll, afterEach, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { cleanup, render, renderHook } from '@testing-library/react';
import { createElement } from 'react';
import { Line, LineChart, Scatter, ScatterChart, XAxis, YAxis } from 'recharts';

const seen: MaidrData[] = [];

jest.mock('../../../src/maidr-component', () => ({
  Maidr: ({ data, children }: { data: MaidrData; children: ReactNode }): ReactNode => {
    seen.push(data);
    return children;
  },
}));

class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

// The adapter says on purpose that it outlines nothing.
const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

beforeAll(() => {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverStub;
});

afterEach(() => {
  cleanup();
  seen.length = 0;
  warn.mockClear();
});

afterAll(() => {
  warn.mockRestore();
});

/** Three rows with a missing one after the first and after the second. */
const NAMED = [{ t: 'a', v: 1 }, null, { t: 'b', v: 2 }, undefined, { t: 'c', v: 3 }] as unknown as Record<string, unknown>[];
const NUMBERED = [{ t: 1, v: 1 }, null, { t: 2, v: 2 }, undefined, { t: 3, v: 3 }] as unknown as Record<string, unknown>[];
/** Three rows and a missing one after them all. */
const TRAILING = [{ t: 'a', v: 1 }, { t: 'b', v: 2 }, { t: 'c', v: 3 }, null] as unknown as Record<string, unknown>[];

function config(overrides: Partial<RechartsAdapterConfig>): RechartsAdapterConfig {
  return { id: 'c', xKey: 't', yKeys: ['v'], data: NAMED, ...overrides } as RechartsAdapterConfig;
}

function layersOf(overrides: Partial<RechartsAdapterConfig>): MaidrLayer[] {
  return convertRechartsToMaidr(config(overrides)).subplots[0][0].layers;
}

/** The points a layer reads, flattened, as `x=y`. */
function read(layer: MaidrLayer): string[] {
  return ((layer.data as unknown[]).flat() as { x: unknown; y: unknown }[]).map(point => `${point.x}=${point.y}`);
}

describe('recharts data with a missing row', () => {
  it.each(['bar', 'stacked_bar', 'line', 'step', 'area', 'dot', 'lollipop', 'pie', 'radar'] as const)(
    'reads a %s chart from the rows it has',
    (chartType) => {
      const [layer] = layersOf({ chartType });

      expect(read(layer)).toEqual(['a=1', 'b=2', 'c=3']);
    },
  );

  it('reads a funnel and a scatter from the rows they have', () => {
    const [funnel] = layersOf({ chartType: 'funnel' });
    const [scatter] = layersOf({ chartType: 'scatter', data: NUMBERED });

    // A funnel holds its stage's value in x.
    expect(read(funnel)).toEqual(['1=a', '2=b', '3=c']);
    expect(read(scatter)).toEqual(['1=1', '2=2', '3=3']);
  });

  it('does not outline a category axis whose rows after a missing one are drawn a category on', () => {
    const [bar] = layersOf({ chartType: 'bar' });
    const [line] = layersOf({ chartType: 'line' });
    const [scatter] = layersOf({ chartType: 'scatter' });

    expect(bar.selectors).toBeUndefined();
    expect(line.selectors).toBeUndefined();
    expect(scatter.selectors).toBeUndefined();
  });

  it('outlines a line, an area and a scatter on a number axis, where they are drawn by value', () => {
    const line = layersOf({ chartType: 'line', data: NUMBERED, numberAxis: true })[0];
    const area = layersOf({ chartType: 'area', data: NUMBERED, numberAxis: true })[0];
    const scatter = layersOf({ chartType: 'scatter', data: NUMBERED, numberAxis: true })[0];

    expect(line.selectors).toEqual([expect.stringContaining('.recharts-line-dot')]);
    expect(area.selectors).toEqual([expect.stringContaining('.recharts-area-dot')]);
    // The empty symbol Recharts draws for a missing row has no `.recharts-symbols` in it.
    expect(scatter.selectors).toContain('.recharts-scatter-symbol .recharts-symbols');
  });

  it('does not outline a bar on a number axis, which still draws by index', () => {
    const [bar] = layersOf({ chartType: 'bar', numberAxis: true });

    expect(bar.selectors).toBeUndefined();
  });

  it('outlines a pie, which leaves the missing rows out itself', () => {
    const [pie] = layersOf({ chartType: 'pie' });

    expect(pie.selectors).toBeDefined();
  });

  it('outlines a category axis whose missing rows all come last', () => {
    const [bar] = layersOf({ chartType: 'bar', data: TRAILING });
    const [line] = layersOf({ chartType: 'line', data: TRAILING });

    expect(bar.selectors).toBeDefined();
    expect(line.selectors).toBeDefined();
  });

  it('does not outline a radar, which draws a dot for a missing row even at the end', () => {
    const [radar] = layersOf({ chartType: 'radar', data: TRAILING });

    expect(radar.selectors).toBeUndefined();
  });

  it('decides each layer of a composed chart by its own type', () => {
    const [bar, line] = layersOf({
      data: NUMBERED,
      numberAxis: true,
      yKeys: undefined,
      layers: [{ yKey: 'v', chartType: 'bar' }, { yKey: 'v', chartType: 'line' }],
    });

    expect(bar.selectors).toBeUndefined();
    expect(line.selectors).toBeDefined();
  });

  it('names each category by the entry of categoryNames for its own row', () => {
    const [line] = layersOf({ chartType: 'line', categoryNames: ['A', null, 'B', null, 'C'] });

    expect(read(line)).toEqual(['A=1', 'B=2', 'C=3']);
  });

  it('reads a panel of a grid from the rows it has', () => {
    const maidr = convertRechartsToMaidr({
      id: 'grid',
      xKey: 't',
      yKeys: ['v'],
      subplots: [{ chartType: 'bar', data: NAMED }, { chartType: 'bar', data: TRAILING }],
    });

    expect(maidr.subplots[0].map(panel => read(panel.layers[0]))).toEqual([['a=1', 'b=2', 'c=3'], ['a=1', 'b=2', 'c=3']]);
    expect(maidr.subplots[0].map(panel => panel.layers[0].selectors === undefined)).toEqual([true, false]);
  });

  it('reads a ridgeline from the rows it has', () => {
    const data = [{ g: 'x', at: 0, d: 0.1 }, null, { g: 'x', at: 1, d: 0.2 }] as unknown as Record<string, unknown>[];
    const make = (): MaidrLayer[] => layersOf({
      chartType: 'ridgeline',
      data,
      yKeys: undefined,
      ridgelineConfig: { groupKey: 'g', valueKey: 'at', densityKey: 'd' },
    });

    expect(make).not.toThrow();
  });
});

describe('missingRowWarning', () => {
  it('says that Recharts draws the values after a missing row at the wrong category', () => {
    const said = missingRowWarning(config({ chartType: 'bar' }));

    expect(said).toContain('Recharts draws the values after a missing row at the wrong category');
    expect(said).toContain('Removing the missing rows from data');
  });

  it('says nothing where every layer is outlined', () => {
    expect(missingRowWarning(config({ chartType: 'line', data: NUMBERED, numberAxis: true }))).toBeUndefined();
    expect(missingRowWarning(config({ chartType: 'bar', data: TRAILING }))).toBeUndefined();
    expect(missingRowWarning(config({ chartType: 'bar', data: [{ t: 'a', v: 1 }] }))).toBeUndefined();
  });

  it('is said once by the hook', () => {
    const { rerender } = renderHook(() => useRechartsAdapter(config({ chartType: 'bar' })));
    rerender();

    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('numberAxisFor', () => {
  it('reads the type of the axis the categories are on', () => {
    const numbered = createElement(XAxis, { dataKey: 't', type: 'number' });
    const named = createElement(XAxis, { dataKey: 't' });
    const sideways = createElement(YAxis, { dataKey: 't' });
    const sidewaysNamed = createElement(YAxis, { dataKey: 't', type: 'category' });

    expect(numberAxisFor(numbered, false)).toBe(true);
    expect(numberAxisFor(named, false)).toBe(false);
    expect(numberAxisFor(sideways, true)).toBe(true);
    expect(numberAxisFor(sidewaysNamed, true)).toBe(false);
    expect(numberAxisFor(null, false)).toBe(false);
  });
});

describe('<MaidrRecharts> with a missing row', () => {
  function chart(type: 'number' | 'category'): ReturnType<typeof createElement> {
    return createElement(MaidrRecharts, {
      id: 'm',
      data: NUMBERED,
      chartType: 'line',
      xKey: 't',
      yKeys: ['v'],
      children: createElement(
        LineChart,
        { width: 400, height: 200, data: NUMBERED },
        createElement(XAxis, { dataKey: 't', type }),
        createElement(YAxis),
        createElement(Line, { dataKey: 'v', dot: true, isAnimationActive: false }),
      ),
    } as MaidrRechartsProps);
  }

  it('outlines a line drawn on a number axis and says nothing', () => {
    render(chart('number'));

    expect(seen.at(-1)?.subplots[0][0].layers[0].selectors).toBeDefined();
    expect(warn).not.toHaveBeenCalled();
  });

  it('does not outline a line drawn on a category axis, and says why once', () => {
    render(chart('category'));

    expect(seen.at(-1)?.subplots[0][0].layers[0].selectors).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('Chart "m"');
  });

  // Recharts 3.8.1 gives an `<XAxis>` without `type` the type 'category' in a
  // `<ScatterChart>` too (`implicitXAxis`; `ScatterChart` sets no axis
  // default). In Chromium, `<XAxis dataKey="x" />` over x = 1, 2, 5 spaces
  // them evenly, and with a missing row after the first it draws 2 at 5's
  // place and 5 nowhere, so the scatter is not outlined.
  function scatter(axis: Record<string, unknown>): ReturnType<typeof createElement> {
    return createElement(MaidrRecharts, {
      id: 's',
      data: NUMBERED,
      chartType: 'scatter',
      xKey: 't',
      yKeys: ['v'],
      children: createElement(
        ScatterChart,
        { width: 400, height: 200 },
        createElement(XAxis, { dataKey: 't', ...axis }),
        createElement(YAxis, { dataKey: 'v' }),
        createElement(Scatter, { data: NUMBERED, isAnimationActive: false }),
      ),
    } as MaidrRechartsProps);
  }

  it('does not outline a scatter whose <XAxis> gives no type, which Recharts draws by index', () => {
    render(scatter({}));

    expect(seen.at(-1)?.subplots[0][0].layers[0].selectors).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('outlines a scatter whose <XAxis> says type="number", and says nothing', () => {
    render(scatter({ type: 'number' }));

    expect(seen.at(-1)?.subplots[0][0].layers[0].selectors).toBeDefined();
    expect(warn).not.toHaveBeenCalled();
  });
});
