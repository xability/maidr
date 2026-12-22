import type { VictoryLayerInfo } from '@adapters/victory/types';
import type { AbstractTrace } from '@model/abstract';
import type { BarPoint, CandlestickPoint, MaidrLayer, ScatterPoint, SegmentedPoint } from '@type/grammar';
import type { ReactNode } from 'react';
import {
  arrangeByDrawnPosition,
  computeSubplotGrid,
  extractVictoryLayers,
  extractVictorySubplots,
  toMaidrLayer,
} from '@adapters/victory/converters';
import { describe, expect, it, jest } from '@jest/globals';
import { TraceFactory } from '@model/factory';
import { PieDirection, TraceType } from '@type/grammar';
import { createElement } from 'react';

// ---------------------------------------------------------------------------
// Victory component stubs
//
// The extraction only reads `displayName` (must start with 'Victory') and the
// element props, so lightweight stubs avoid pulling the real Victory renderer
// into unit tests.
// ---------------------------------------------------------------------------

interface VictoryStub {
  (props: Record<string, unknown>): null;
  displayName: string;
}

function stub(displayName: string): VictoryStub {
  const component = (): null => null;
  component.displayName = displayName;
  return component as VictoryStub;
}

const VictoryChart = stub('VictoryChart');
const VictoryAxis = stub('VictoryAxis');
const VictoryArea = stub('VictoryArea');
const VictoryBar = stub('VictoryBar');
const VictoryCandlestick = stub('VictoryCandlestick');
const VictoryErrorBar = stub('VictoryErrorBar');
const VictoryLine = stub('VictoryLine');
const VictoryScatter = stub('VictoryScatter');
const VictoryStack = stub('VictoryStack');
const VictoryGroup = stub('VictoryGroup');
const VictoryPie = stub('VictoryPie');
const VictoryPolarAxis = stub('VictoryPolarAxis');

const barData = [
  { x: 'A', y: 1 },
  { x: 'B', y: 2 },
];
const lineData = [
  { x: 1, y: 10 },
  { x: 2, y: 20 },
];
const scatterData = [
  { x: 1, y: 2 },
  { x: 3, y: 4 },
];
const pieData = [
  { x: 'Apples', y: 30 },
  { x: 'Bananas', y: 50 },
  { x: 'Cherries', y: 20 },
];

function chart(props: Record<string, unknown>, ...children: ReactNode[]): ReactNode {
  return createElement(VictoryChart, props, ...children);
}

describe('extractVictoryLayers (single-panel, legacy)', () => {
  it('flattens a single chart into monotonic layer ids', () => {
    const children = chart(
      {},
      createElement(VictoryAxis, { label: 'Category' }),
      createElement(VictoryAxis, { dependentAxis: true, label: 'Value' }),
      createElement(VictoryBar, { data: barData }),
      createElement(VictoryLine, { data: lineData }),
    );

    const layers = extractVictoryLayers(children);

    expect(layers).toHaveLength(2);
    expect(layers[0].id).toBe('0');
    expect(layers[0].victoryType).toBe('VictoryBar');
    expect(layers[0].xAxisLabel).toBe('Category');
    expect(layers[0].yAxisLabel).toBe('Value');
    expect(layers[1].id).toBe('1');
    expect(layers[1].victoryType).toBe('VictoryLine');
  });

  it('keeps monotonic ids across multiple top-level charts (flat public API)', () => {
    const children = [
      chart({ key: 'a' }, createElement(VictoryBar, { data: barData })),
      chart({ key: 'b' }, createElement(VictoryLine, { data: lineData })),
      chart({ key: 'c' }, createElement(VictoryScatter, { data: scatterData })),
    ];

    const layers = extractVictoryLayers(children);

    expect(layers.map(l => l.id)).toEqual(['0', '1', '2']);
    expect(layers.map(l => l.victoryType)).toEqual(['VictoryBar', 'VictoryLine', 'VictoryScatter']);
  });

  it('extracts standalone data components outside any chart', () => {
    const children = [
      createElement(VictoryScatter, { key: 's1', data: scatterData }),
      createElement(VictoryBar, { key: 'b1', data: barData }),
    ];

    const layers = extractVictoryLayers(children);

    expect(layers.map(l => l.id)).toEqual(['0', '1']);
    expect(layers.map(l => l.victoryType)).toEqual(['VictoryScatter', 'VictoryBar']);
  });
});

describe('extractVictorySubplots', () => {
  it('returns one legacy subplot for a single chart (ids unchanged)', () => {
    const children = chart(
      { title: 'Ignored in single-panel mode' },
      createElement(VictoryBar, { data: barData }),
      createElement(VictoryLine, { data: lineData }),
    );

    const subplots = extractVictorySubplots(children);

    expect(subplots).toHaveLength(1);
    expect(subplots[0].title).toBeUndefined();
    expect(subplots[0].layers.map(l => l.id)).toEqual(['0', '1']);
  });

  it('returns one legacy subplot for standalone-only content', () => {
    const children = [
      createElement(VictoryScatter, { key: 's1', data: scatterData }),
      createElement(VictoryScatter, { key: 's2', data: scatterData }),
    ];

    const subplots = extractVictorySubplots(children);

    expect(subplots).toHaveLength(1);
    expect(subplots[0].layers.map(l => l.id)).toEqual(['0', '1']);
  });

  it('flattens one chart plus standalone siblings into a single legacy subplot', () => {
    const children = [
      chart({ key: 'c' }, createElement(VictoryBar, { data: barData })),
      createElement(VictoryScatter, { key: 's', data: scatterData }),
    ];

    const subplots = extractVictorySubplots(children);

    expect(subplots).toHaveLength(1);
    expect(subplots[0].layers.map(l => l.id)).toEqual(['0', '1']);
  });

  it('creates one subplot per chart with panel-scoped ids and per-chart axes', () => {
    const children = [
      chart(
        { key: 'a', title: 'Panel A' },
        createElement(VictoryAxis, { label: 'Quarter' }),
        createElement(VictoryAxis, { dependentAxis: true, label: 'Revenue' }),
        createElement(VictoryBar, { data: barData }),
        createElement(VictoryLine, { data: lineData }),
      ),
      chart(
        { key: 'b', title: 'Panel B' },
        createElement(VictoryAxis, { label: 'Month' }),
        createElement(VictoryLine, { data: lineData }),
      ),
    ];

    const subplots = extractVictorySubplots(children);

    expect(subplots).toHaveLength(2);
    expect(subplots[0].title).toBe('Panel A');
    expect(subplots[0].layers.map(l => l.id)).toEqual(['0_0', '0_1']);
    expect(subplots[0].layers[0].xAxisLabel).toBe('Quarter');
    expect(subplots[0].layers[0].yAxisLabel).toBe('Revenue');
    expect(subplots[1].title).toBe('Panel B');
    expect(subplots[1].layers.map(l => l.id)).toEqual(['1_0']);
    expect(subplots[1].layers[0].xAxisLabel).toBe('Month');
    expect(subplots[1].layers[0].yAxisLabel).toBeUndefined();
    expect(subplots.map(s => s.svgIndex)).toEqual([0, 1]);
  });

  it('keeps empty-chart entries so panel indices stay svg-aligned', () => {
    const children = [
      chart({ key: 'a' }, createElement(VictoryBar, { data: barData })),
      chart({ key: 'b' }), // no supported data components
      chart({ key: 'c' }, createElement(VictoryLine, { data: lineData })),
    ];

    const subplots = extractVictorySubplots(children);

    expect(subplots).toHaveLength(3);
    expect(subplots[0].layers.map(l => l.id)).toEqual(['0_0']);
    expect(subplots[1].layers).toHaveLength(0);
    expect(subplots[2].layers.map(l => l.id)).toEqual(['2_0']);
  });

  it('handles VictoryStack inside a panel', () => {
    const children = [
      chart({ key: 'a' }, createElement(VictoryBar, { data: barData })),
      chart(
        { key: 'b' },
        createElement(
          VictoryStack,
          {},
          createElement(VictoryBar, { name: 'S1', data: barData }),
          createElement(VictoryBar, { name: 'S2', data: barData }),
        ),
      ),
    ];

    const subplots = extractVictorySubplots(children);

    expect(subplots[1].layers).toHaveLength(1);
    expect(subplots[1].layers[0].id).toBe('1_0');
    expect(subplots[1].layers[0].victoryType).toBe('VictoryStack');
    expect(subplots[1].layers[0].legend).toEqual(['S1', 'S2']);
  });

  it('ignores standalone data siblings in multi-panel mode with a warning', () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const children = [
        chart({ key: 'a' }, createElement(VictoryBar, { data: barData })),
        createElement(VictoryScatter, { key: 's', data: scatterData }),
        chart({ key: 'b' }, createElement(VictoryLine, { data: lineData })),
      ];

      const subplots = extractVictorySubplots(children);

      expect(subplots).toHaveLength(2);
      expect(subplots.flatMap(s => s.layers.map(l => l.victoryType)))
        .toEqual(['VictoryBar', 'VictoryLine']);
      // The standalone sibling still renders its own svg, so the second
      // chart's svg is the third one in the container.
      expect(subplots.map(s => s.svgIndex)).toEqual([0, 2]);
      expect(warnSpy).toHaveBeenCalledTimes(1);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('advances the svg ordinal for every Victory component but not plain elements', () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const VictoryLegend = stub('VictoryLegend');
      const children = [
        createElement('div', { key: 'd' }), // renders no Victory svg
        createElement(VictoryLegend, { key: 'l' }), // renders its own svg, no data
        chart({ key: 'a' }, createElement(VictoryBar, { data: barData })),
        chart({ key: 'b' }, createElement(VictoryLine, { data: lineData })),
      ];

      const subplots = extractVictorySubplots(children);

      expect(subplots.map(s => s.svgIndex)).toEqual([1, 2]);
      // A legend carries no data layers, so no standalone-data warning fires.
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });
});

describe('computeSubplotGrid', () => {
  const panels = ['a', 'b', 'c', 'd', 'e'];

  it('defaults to a single row in panel order', () => {
    expect(computeSubplotGrid(panels)).toEqual([['a', 'b', 'c', 'd', 'e']]);
  });

  it('chunks row-major by columns', () => {
    expect(computeSubplotGrid(['a', 'b', 'c', 'd'], { columns: 2 }))
      .toEqual([['a', 'b'], ['c', 'd']]);
  });

  it('allows a ragged last row and never emits empty rows', () => {
    expect(computeSubplotGrid(panels, { columns: 2 }))
      .toEqual([['a', 'b'], ['c', 'd'], ['e']]);
  });

  it('derives columns from rows when columns is omitted', () => {
    expect(computeSubplotGrid(panels, { rows: 2 }))
      .toEqual([['a', 'b', 'c'], ['d', 'e']]);
  });

  it('prefers columns over rows when both are given', () => {
    expect(computeSubplotGrid(['a', 'b', 'c', 'd'], { rows: 4, columns: 4 }))
      .toEqual([['a', 'b', 'c', 'd']]);
  });

  it('ignores non-positive layout values', () => {
    expect(computeSubplotGrid(['a', 'b'], { rows: 0, columns: -1 }))
      .toEqual([['a', 'b']]);
  });

  it('returns an empty grid for no panels', () => {
    expect(computeSubplotGrid([], { columns: 2 })).toEqual([]);
  });
});

describe('arrangeByDrawnPosition', () => {
  it('keeps children order for panels drawn at the same place', () => {
    const box = { top: 40, left: 10, height: 200 };

    expect(arrangeByDrawnPosition(['a', 'b', 'c'], [box, box, box])).toEqual([['a', 'b', 'c']]);
  });

  it('puts a shorter panel in the row of a taller one when their tops lie within half the shorter height', () => {
    const tall = { top: 0, left: 0, height: 400 };
    const short = { top: 49, left: 420, height: 100 };

    expect(arrangeByDrawnPosition(['tall', 'short'], [tall, short])).toEqual([['tall', 'short']]);
  });

  it('starts a new row for a panel whose top lies further down than half the shorter height', () => {
    const tall = { top: 0, left: 0, height: 400 };
    const short = { top: 51, left: 420, height: 100 };

    expect(arrangeByDrawnPosition(['tall', 'short'], [tall, short])).toEqual([['tall'], ['short']]);
  });

  it('measures each panel against the first of its row, so staggered panels do not drift into one row', () => {
    const first = { top: 0, left: 0, height: 100 };
    const second = { top: 40, left: 220, height: 100 };
    const third = { top: 80, left: 440, height: 100 };

    expect(arrangeByDrawnPosition(['first', 'second', 'third'], [first, second, third]))
      .toEqual([['first', 'second'], ['third']]);
  });

  it('arranges nothing when a panel was not laid out', () => {
    const drawn = { top: 0, left: 0, height: 200 };

    expect(arrangeByDrawnPosition(['a', 'b'], [drawn, null])).toBeNull();
    expect(arrangeByDrawnPosition(['a', 'b'], [drawn, { top: 0, left: 0, height: 0 }])).toBeNull();
  });
});

describe('toMaidrLayer', () => {
  it('reads a line of precision against recall as a precision-recall curve', () => {
    const info: VictoryLayerInfo = {
      id: '0_0',
      victoryType: 'VictoryLine',
      data: { kind: 'line', points: [[{ x: 0, y: 1 }, { x: 0.5, y: 0.8 }, { x: 1, y: 0.4 }]] },
      xAxisLabel: 'Recall',
      yAxisLabel: 'Precision',
      dataCount: 3,
    };

    const curve = toMaidrLayer(info, '#mv path');
    const line = toMaidrLayer({ ...info, xAxisLabel: 'Recall at k' }, '#mv path');

    expect(curve.type).toBe(TraceType.PR_CURVE);
    expect(curve.data).toEqual(info.data.points);
    expect(line.type).toBe(TraceType.LINE);
  });

  it('converts a bar layer preserving its id and axes', () => {
    const info: VictoryLayerInfo = {
      id: '1_0',
      victoryType: 'VictoryBar',
      data: { kind: 'bar', points: barData as BarPoint[] },
      xAxisLabel: 'X',
      yAxisLabel: 'Y',
      dataCount: 2,
    };

    const layer = toMaidrLayer(info, '#mv [data-maidr-victory-1-0]');

    expect(layer.id).toBe('1_0');
    expect(layer.type).toBe(TraceType.BAR);
    expect(layer.selectors).toBe('#mv [data-maidr-victory-1-0]');
    expect(layer.axes?.x).toEqual({ label: 'X' });
  });

  it.each([
    ['step', 'mid'],
    ['stepBefore', 'vh'],
    ['stepAfter', 'hv'],
  ])('converts an interpolation %s line into a step layer jumping %s', (interpolation, direction) => {
    const [info] = extractVictoryLayers(
      chart({}, createElement(VictoryLine, { data: lineData, interpolation })),
    );

    const layer = toMaidrLayer(info, '#mv path');

    expect(layer.type).toBe(TraceType.STEP);
    expect(layer.stepDirection).toBe(direction);
    expect(layer.data).toEqual([[{ x: 1, y: 10 }, { x: 2, y: 20 }]]);
  });

  it.each([undefined, 'linear', 'monotoneX'])(
    'keeps an interpolated line a line (%s)',
    (interpolation) => {
      const [info] = extractVictoryLayers(
        chart({}, createElement(VictoryLine, { data: lineData, interpolation })),
      );

      const layer = toMaidrLayer(info, '#mv path');

      expect(layer.type).toBe(TraceType.LINE);
      expect(layer.stepDirection).toBeUndefined();
    },
  );

  it('keeps a line a line when interpolation is a custom curve function', () => {
    const [info] = extractVictoryLayers(
      chart({}, createElement(VictoryLine, { data: lineData, interpolation: () => null })),
    );

    expect(toMaidrLayer(info, '#mv path').type).toBe(TraceType.LINE);
  });

  it('converts a pie layer to a flat PiePoint[] with named axes', () => {
    const [info] = extractVictoryLayers(
      createElement(VictoryPie, { data: pieData }),
    );

    const layer = toMaidrLayer(info, '#mv [data-maidr-victory-0]');

    expect(layer.type).toBe(TraceType.PIE);
    expect(layer.selectors).toBe('#mv [data-maidr-victory-0]');
    // A standalone VictoryPie has no VictoryAxis, so the adapter names what the
    // two positions mean rather than leaving the core to announce "X"/"Y".
    expect(layer.axes?.x).toEqual({ label: 'Category' });
    expect(layer.axes?.y).toEqual({ label: 'Value' });
    // Flat, never nested, and with no producer-authored percentage.
    expect(layer.data).toEqual([
      { x: 'Apples', y: 30 },
      { x: 'Bananas', y: 50 },
      { x: 'Cherries', y: 20 },
    ]);
    expect(layer.orientation).toBeUndefined();
  });

  it('declares nothing for the default dial and converts a rotated one', () => {
    // Victory measures clockwise from 12 o'clock, sweeping 0 to 360, which
    // is the grammar's own convention; an `endAngle` below the start turns
    // the sweep round.
    const [plain] = extractVictoryLayers(createElement(VictoryPie, { data: pieData }));
    const [rotated] = extractVictoryLayers(
      createElement(VictoryPie, { data: pieData, startAngle: 90, endAngle: 450 }),
    );
    const [backwards] = extractVictoryLayers(
      createElement(VictoryPie, { data: pieData, startAngle: 0, endAngle: -360 }),
    );

    expect(toMaidrLayer(plain).startAngle).toBeUndefined();
    expect(toMaidrLayer(plain).direction).toBeUndefined();
    expect(toMaidrLayer(rotated).startAngle).toBe(90);
    expect(toMaidrLayer(rotated).direction).toBeUndefined();
    expect(toMaidrLayer(backwards).startAngle).toBeUndefined();
    expect(toMaidrLayer(backwards).direction).toBe(PieDirection.COUNTERCLOCKWISE);
  });

  it('prefers an enclosing chart axis label over the pie fallback', () => {
    const [info] = extractVictoryLayers(
      chart(
        {},
        createElement(VictoryAxis, { label: 'Fruit' }),
        createElement(VictoryPie, { data: pieData }),
      ),
    );

    const layer = toMaidrLayer(info);

    expect(layer.axes?.x).toEqual({ label: 'Fruit' });
    expect(layer.axes?.y).toEqual({ label: 'Value' });
  });

  it('coerces a pie slice magnitude to a number', () => {
    const [info] = extractVictoryLayers(
      createElement(VictoryPie, { data: [{ x: 'Apples', y: '30' }] }),
    );

    expect(toMaidrLayer(info).data).toEqual([{ x: 'Apples', y: 30 }]);
  });

  it('reads pie accessors declared as prop keys', () => {
    const [info] = extractVictoryLayers(
      createElement(VictoryPie, {
        data: [{ fruit: 'Apples', units: 30 }],
        x: 'fruit',
        y: 'units',
      }),
    );

    expect(toMaidrLayer(info).data).toEqual([{ x: 'Apples', y: 30 }]);
  });

  it('converts a segmented layer to stacked type', () => {
    const points: SegmentedPoint[][] = [[{ x: 'A', y: 1, z: 'S1' }]];
    const info: VictoryLayerInfo = {
      id: '0_0',
      victoryType: 'VictoryStack',
      data: { kind: 'segmented', points },
      dataCount: 1,
      legend: ['S1'],
    };

    const layer = toMaidrLayer(info);

    expect(layer.type).toBe(TraceType.STACKED);
    expect(layer.selectors).toBeUndefined();
  });
});

describe('area', () => {
  it('converts a VictoryArea to an area layer of line points', () => {
    const [info] = extractVictoryLayers(
      chart({}, createElement(VictoryArea, { data: lineData })),
    );

    const layer = toMaidrLayer(info, '#mv [data-maidr-victory-0]');

    expect(info.victoryType).toBe('VictoryArea');
    expect(layer.type).toBe(TraceType.AREA);
    expect(layer.data).toEqual([[{ x: 1, y: 10 }, { x: 2, y: 20 }]]);
    // A line-shaped trace counts its selectors against its series, so a single
    // series has to arrive as a one-entry array rather than as a bare string.
    expect(layer.selectors).toEqual(['#mv [data-maidr-victory-0]']);
  });

  it('reads area accessors declared as prop keys', () => {
    const [info] = extractVictoryLayers(
      createElement(VictoryArea, {
        data: [{ year: 2020, sales: '5' }],
        x: 'year',
        y: 'sales',
      }),
    );

    expect(toMaidrLayer(info).data).toEqual([[{ x: 2020, y: 5 }]]);
  });

  it('ignores interpolation, which names the curve rather than the chart', () => {
    const [info] = extractVictoryLayers(
      chart({}, createElement(VictoryArea, { data: lineData, interpolation: 'stepAfter' })),
    );

    const layer = toMaidrLayer(info);

    expect(layer.type).toBe(TraceType.AREA);
    expect(layer.stepDirection).toBeUndefined();
  });
});

describe('stacked area', () => {
  const bands = [
    { name: 'Solar', data: [{ x: 2020, y: 1 }, { x: 2021, y: 2 }] },
    { name: 'Wind', data: [{ x: 2020, y: 3 }, { x: 2021, y: 4 }] },
  ];

  function areaStack(children: { name: string; data: unknown[] }[]): ReactNode {
    return chart(
      {},
      createElement(
        VictoryStack,
        {},
        ...children.map(({ name, data }) => createElement(VictoryArea, { key: name, name, data })),
      ),
    );
  }

  it('converts a stack of areas to bands carrying their own values', () => {
    const [info] = extractVictoryLayers(areaStack(bands));

    const layer = toMaidrLayer(info, ['#mv [band-0]', '#mv [band-1]']);

    expect(info.victoryType).toBe('VictoryStack');
    expect(info.legend).toEqual(['Solar', 'Wind']);
    expect(layer.type).toBe(TraceType.STACKED_AREA);
    // Each band keeps its own magnitude: the running total is the trace's to
    // compute, and pre-accumulating here would double it.
    expect(layer.data).toEqual([
      [{ x: 2020, y: 1, z: 'Solar' }, { x: 2021, y: 2, z: 'Solar' }],
      [{ x: 2020, y: 3, z: 'Wind' }, { x: 2021, y: 4, z: 'Wind' }],
    ]);
    expect(layer.selectors).toEqual(['#mv [band-0]', '#mv [band-1]']);
  });

  it('names unnamed bands by position', () => {
    const [info] = extractVictoryLayers(
      chart(
        {},
        createElement(
          VictoryStack,
          {},
          createElement(VictoryArea, { key: 'a', data: bands[0].data }),
          createElement(VictoryArea, { key: 'b', data: bands[1].data }),
        ),
      ),
    );

    expect(info.legend).toEqual(['Series 1', 'Series 2']);
  });

  it('keeps a stack of bars a stacked bar', () => {
    const [info] = extractVictoryLayers(
      chart(
        {},
        createElement(
          VictoryStack,
          {},
          createElement(VictoryBar, { name: 'S1', data: barData }),
          createElement(VictoryBar, { name: 'S2', data: barData }),
        ),
      ),
    );

    expect(toMaidrLayer(info).type).toBe(TraceType.STACKED);
  });

  it('reads a stack whose every column sums to 100 as normalized', () => {
    const [info] = extractVictoryLayers(areaStack([
      { name: 'A', data: [{ x: 2020, y: 60 }, { x: 2021, y: 30 }] },
      { name: 'B', data: [{ x: 2020, y: 40 }, { x: 2021, y: 70 }] },
    ]));

    expect(toMaidrLayer(info).type).toBe(TraceType.NORMALIZED_AREA);
  });

  it('reads a stack whose every column sums to 1 as normalized', () => {
    const [info] = extractVictoryLayers(areaStack([
      { name: 'A', data: [{ x: 2020, y: 0.25 }, { x: 2021, y: 0.5 }] },
      { name: 'B', data: [{ x: 2020, y: 0.75 }, { x: 2021, y: 0.5 }] },
    ]));

    expect(toMaidrLayer(info).type).toBe(TraceType.NORMALIZED_AREA);
  });

  it('leaves a stack whose columns differ unnormalized', () => {
    const [info] = extractVictoryLayers(areaStack([
      { name: 'A', data: [{ x: 2020, y: 60 }, { x: 2021, y: 30 }] },
      { name: 'B', data: [{ x: 2020, y: 40 }, { x: 2021, y: 50 }] },
    ]));

    expect(toMaidrLayer(info).type).toBe(TraceType.STACKED_AREA);
  });

  it('does not call a single column normalized on one total alone', () => {
    const [info] = extractVictoryLayers(areaStack([
      { name: 'A', data: [{ x: 2020, y: 60 }] },
      { name: 'B', data: [{ x: 2020, y: 40 }] },
    ]));

    expect(toMaidrLayer(info).type).toBe(TraceType.STACKED_AREA);
  });
});

describe('error bar', () => {
  it('converts a symmetric errorY delta into absolute bounds', () => {
    const [info] = extractVictoryLayers(
      chart({}, createElement(VictoryErrorBar, {
        data: [{ x: 1, y: 10, errorY: 2 }, { x: 2, y: 20, errorY: 0.5 }],
      })),
    );

    const layer = toMaidrLayer(info, '#mv [data-maidr-victory-0]');

    expect(info.victoryType).toBe('VictoryErrorBar');
    expect(layer.type).toBe(TraceType.ERROR_BAR);
    expect(layer.data).toEqual([
      { x: 1, y: 10, yMin: 8, yMax: 12 },
      { x: 2, y: 20, yMin: 19.5, yMax: 20.5 },
    ]);
    expect(layer.selectors).toBe('#mv [data-maidr-victory-0]');
  });

  it('reads an asymmetric [plus, minus] error', () => {
    const [info] = extractVictoryLayers(
      createElement(VictoryErrorBar, { data: [{ x: 1, y: 10, errorY: [3, 1] }] }),
    );

    expect(toMaidrLayer(info).data).toEqual([{ x: 1, y: 10, yMin: 9, yMax: 13 }]);
  });

  it('leaves a one-sided interval one-sided rather than mirroring it', () => {
    const [info] = extractVictoryLayers(
      createElement(VictoryErrorBar, { data: [{ x: 1, y: 10, errorY: [3, 0] }] }),
    );

    // Victory draws no whisker for a zero error, so neither does MAIDR: the
    // trace drops the lower row instead of announcing a bound at the estimate.
    expect(toMaidrLayer(info).data).toEqual([{ x: 1, y: 10, yMax: 13 }]);
  });

  it('keeps a sample whose own error is missing', () => {
    const [info] = extractVictoryLayers(
      createElement(VictoryErrorBar, {
        data: [{ x: 1, y: 10, errorY: 2 }, { x: 2, y: 20 }],
      }),
    );

    expect(toMaidrLayer(info).data).toEqual([
      { x: 1, y: 10, yMin: 8, yMax: 12 },
      { x: 2, y: 20 },
    ]);
  });

  it('reads an errorY accessor declared as a prop key', () => {
    const [info] = extractVictoryLayers(
      createElement(VictoryErrorBar, {
        data: [{ x: 1, y: 10, sd: 2 }],
        errorY: 'sd',
      }),
    );

    expect(toMaidrLayer(info).data).toEqual([{ x: 1, y: 10, yMin: 8, yMax: 12 }]);
  });

  it('drops a layer that draws no interval at all', () => {
    const layers = extractVictoryLayers(
      createElement(VictoryErrorBar, { data: [{ x: 1, y: 10 }, { x: 2, y: 20 }] }),
    );

    expect(layers).toHaveLength(0);
  });
});

describe('candlestick', () => {
  // The example page's first two days: Victory draws an open, a close, a high
  // and a low for each, and nothing about what was traded.
  const days = [
    { x: 'Mon', open: 100, close: 110, high: 115, low: 98 },
    { x: 'Tue', open: 110, close: 105, high: 112, low: 102 },
  ];

  function layerOf(data: Record<string, unknown>[]): MaidrLayer {
    const [info] = extractVictoryLayers(chart({}, createElement(VictoryCandlestick, { data })));
    return toMaidrLayer(info);
  }

  it('leaves the volume out of a candle that records none', () => {
    const layer = layerOf(days);

    expect((layer.data as CandlestickPoint[]).map(candle => 'volume' in candle)).toEqual([false, false]);
  });

  it('gives the description of such a chart no Volume column', () => {
    const trace = TraceFactory.create(layerOf(days)) as AbstractTrace;

    expect(trace.description.dataTable.headers).not.toContain('Volume');
  });

  it('keeps a volume the candle declares, a zero included', () => {
    const layer = layerOf([{ ...days[0], volume: 1200 }, { ...days[1], volume: 0 }]);

    expect((layer.data as CandlestickPoint[]).map(candle => candle.volume)).toEqual([1200, 0]);
  });

  it('leaves out a volume that is not a number', () => {
    const layer = layerOf([{ ...days[0], volume: 'abc' }, { ...days[1], volume: '900' }]);

    const candles = layer.data as CandlestickPoint[];
    expect('volume' in candles[0]).toBe(false);
    expect(candles[1].volume).toBe(900);
  });

  it.each([
    ['a blank string', ''],
    ['true', true],
    ['false', false],
  ])('leaves out a volume of %s, which spells no number', (_given, volume) => {
    // `Number()` reads these as 0, 1 and 0.
    const layer = layerOf([{ ...days[0], volume }, days[1]]);

    expect('volume' in (layer.data as CandlestickPoint[])[0]).toBe(false);
  });

  it('keeps the volume on the candles that declare one and leaves it off the rest', () => {
    const layer = layerOf([{ ...days[0], volume: 1200 }, days[1]]);

    expect((layer.data as CandlestickPoint[]).map(candle => candle.volume)).toEqual([1200, undefined]);
  });
});

describe('waterfall', () => {
  const steps = [
    { x: 'Open', y: 100, y0: 0 },
    { x: 'Sales', y: 160, y0: 100 },
    { x: 'Costs', y: 130, y0: 160 },
    { x: 'Close', y: 130, y0: 0 },
  ];

  it('converts chaining floating bars into waterfall steps', () => {
    const [info] = extractVictoryLayers(
      chart({}, createElement(VictoryBar, { data: steps })),
    );

    const layer = toMaidrLayer(info, '#mv [data-maidr-victory-0]');

    expect(layer.type).toBe(TraceType.WATERFALL);
    expect(layer.data).toEqual([
      { x: 'Open', start: 0, end: 100, delta: 100, kind: 'total' },
      { x: 'Sales', start: 100, end: 160, delta: 60, kind: 'increase' },
      { x: 'Costs', start: 160, end: 130, delta: -30, kind: 'decrease' },
      { x: 'Close', start: 0, end: 130, delta: 130, kind: 'total' },
    ]);
    // Bars are one <path> per datum either way, so the discrete tagging path
    // is reused unchanged.
    expect(layer.selectors).toBe('#mv [data-maidr-victory-0]');
  });

  it('keeps an ordinary bar chart a bar chart', () => {
    const [info] = extractVictoryLayers(
      chart({}, createElement(VictoryBar, { data: barData })),
    );

    expect(toMaidrLayer(info).type).toBe(TraceType.BAR);
  });

  it('reads a chain the caller accumulated in floating point', () => {
    // A chart that knows its deltas and its running totals derives each bar's
    // foot as `end - delta`, which misses the previous bar's end by a ULP or
    // so. Requiring the two to be bit-identical would demote a real waterfall
    // to a bar chart over a difference no reader could perceive.
    const deltas = [0.1, 0.2, 0.3];
    let total = 0;
    const running = deltas.map((delta, i) => {
      total += delta;
      return { x: `Step ${i}`, y: total, y0: total - delta };
    });
    // The premise of the test: the chain does not survive an exact comparison.
    expect(running[1].y0).not.toBe(running[0].y);

    const [info] = extractVictoryLayers(
      chart({}, createElement(VictoryBar, { data: running })),
    );

    expect(toMaidrLayer(info).type).toBe(TraceType.WATERFALL);
  });

  it('keeps unchained floating bars a bar chart', () => {
    // A range bar and a gantt row float the same way a waterfall step does;
    // without the chain there is nothing to tell them apart, so the adapter
    // does not guess.
    const [info] = extractVictoryLayers(
      chart({}, createElement(VictoryBar, {
        data: [{ x: 'A', y: 5, y0: 1 }, { x: 'B', y: 9, y0: 6 }],
      })),
    );

    expect(toMaidrLayer(info).type).toBe(TraceType.BAR);
  });

  it('reads a y0 accessor declared as a prop key', () => {
    const [info] = extractVictoryLayers(
      createElement(VictoryBar, {
        data: [{ x: 'A', end: 10, begin: 0 }, { x: 'B', end: 4, begin: 10 }],
        y: 'end',
        y0: 'begin',
      }),
    );

    expect(toMaidrLayer(info).data).toEqual([
      { x: 'A', start: 0, end: 10, delta: 10, kind: 'total' },
      { x: 'B', start: 10, end: 4, delta: -6, kind: 'decrease' },
    ]);
  });
});

describe('polar area', () => {
  const wedges = [{ x: 'N', y: 3 }, { x: 'E', y: 5 }, { x: 'S', y: 2 }];

  it('reads a polar VictoryBar inside a polar chart as a polar area', () => {
    const [info] = extractVictoryLayers(
      chart({ polar: true }, createElement(VictoryBar, { data: wedges })),
    );

    const layer = toMaidrLayer(info, '#mv [data-maidr-victory-0]');

    expect(layer.type).toBe(TraceType.POLAR_AREA);
    expect(layer.data).toEqual([[{ x: 'N', y: 3 }, { x: 'E', y: 5 }, { x: 'S', y: 2 }]]);
    expect(layer.selectors).toEqual(['#mv [data-maidr-victory-0]']);
  });

  it('reads a polar prop on a bar with no chart around it', () => {
    // Nothing outside has spoken, so the bar's own prop is all there is.
    const [info] = extractVictoryLayers(
      createElement(VictoryBar, { data: wedges, polar: true }),
    );

    expect(toMaidrLayer(info).type).toBe(TraceType.POLAR_AREA);
  });

  it('keeps a polar chart polar even when the bar says otherwise', () => {
    // The outermost declaration wins: `VictoryChart` clones each child with
    // its own resolved `polar`, so the inner prop is overwritten rather than
    // preferred. This case asserted the opposite until #954 — the reading it
    // pinned was a plain bar chart for something Victory draws as a coxcomb.
    const [info] = extractVictoryLayers(
      chart({ polar: true }, createElement(VictoryBar, { data: wedges, polar: false })),
    );

    expect(toMaidrLayer(info).type).toBe(TraceType.POLAR_AREA);
  });

  it('lets a chart suppress a bar that asks to be polar', () => {
    // `polar={false}` on the chart is a declaration, not an absence, which is
    // why the flag travels as `boolean | undefined`.
    const [info] = extractVictoryLayers(
      chart({ polar: false }, createElement(VictoryBar, { data: wedges, polar: true })),
    );

    expect(toMaidrLayer(info).type).toBe(TraceType.BAR);
  });

  it('leaves a bar inside a plain chart alone', () => {
    const [info] = extractVictoryLayers(
      chart({}, createElement(VictoryBar, { data: wedges })),
    );

    expect(toMaidrLayer(info).type).toBe(TraceType.BAR);
  });

  // Victory measures a polar chart's angles counterclockwise from 3 o'clock
  // and centres each wedge on its share of the turn, the first on
  // `startAngle`; the grammar's start is clockwise from 12.
  it.each([
    { what: 'its default, counterclockwise from 3 o\'clock', angles: {}, dial: { startAngle: 90, direction: PieDirection.COUNTERCLOCKWISE } },
    { what: 'counterclockwise from 12 o\'clock', angles: { startAngle: 90, endAngle: 450 }, dial: { direction: PieDirection.COUNTERCLOCKWISE } },
    { what: 'clockwise from 12 o\'clock', angles: { startAngle: 90, endAngle: -270 }, dial: {} },
    { what: 'part of a turn, which no start and direction describe', angles: { startAngle: 0, endAngle: 180 }, dial: {} },
  ])('declares where a polar area\'s wedges are drawn: $what', ({ angles, dial }) => {
    const [info] = extractVictoryLayers(
      chart({ polar: true, ...angles }, createElement(VictoryBar, { data: wedges })),
    );

    const { startAngle, direction } = toMaidrLayer(info);

    expect({ startAngle, direction }).toEqual({ startAngle: undefined, direction: undefined, ...dial });
  });

  it('takes a chart\'s angles over its bar\'s, and a bar\'s own with no chart around it', () => {
    // Measured: Victory draws a chart's bars at the chart's angles, its
    // defaults included, and a bar outside a chart at its own.
    const [inChart] = extractVictoryLayers(
      chart({ polar: true }, createElement(VictoryBar, { data: wedges, startAngle: 90, endAngle: 450 })),
    );
    const [alone] = extractVictoryLayers(
      createElement(VictoryBar, { data: wedges, polar: true, startAngle: 90, endAngle: 450 }),
    );

    expect(toMaidrLayer(inChart).startAngle).toBe(90);
    expect(toMaidrLayer(alone).startAngle).toBeUndefined();
    expect(toMaidrLayer(alone).direction).toBe(PieDirection.COUNTERCLOCKWISE);
  });

  it('names a wedge and its value rather than X and Y', () => {
    // A polar chart is drawn against `VictoryPolarAxis`, not `VictoryAxis`,
    // so there was no label to read, and the core's fallback announced
    // "X is N, Y is 3", as it would on a pie.
    const [info] = extractVictoryLayers(chart(
      { polar: true },
      createElement(VictoryPolarAxis, { key: 'axis' }),
      createElement(VictoryBar, { key: 'bar', data: wedges }),
    ));

    expect(toMaidrLayer(info).axes).toEqual({ x: { label: 'Category' }, y: { label: 'Value' } });
  });

  it('names the value after the radial axis, the one polar axis victory labels', () => {
    // Victory draws the label of a dependent polar axis and never that of the
    // angular one, so only the first is a name the chart shows.
    const [info] = extractVictoryLayers(chart(
      { polar: true },
      createElement(VictoryPolarAxis, { key: 'angle', label: 'Direction' }),
      createElement(VictoryPolarAxis, { key: 'radius', dependentAxis: true, label: 'Hours' }),
      createElement(VictoryBar, { key: 'bar', data: wedges }),
    ));

    expect(toMaidrLayer(info).axes).toEqual({ x: { label: 'Category' }, y: { label: 'Hours' } });
  });

  it('names the values of any polar layer after the radial axis', () => {
    // The label is the chart's, drawn on the axis every polar mark is
    // measured along, so a polar line takes it as a coxcomb does.
    const [info] = extractVictoryLayers(chart(
      { polar: true },
      createElement(VictoryPolarAxis, { key: 'radius', dependentAxis: true, label: 'Hours' }),
      createElement(VictoryLine, { key: 'line', data: lineData }),
    ));

    const layer = toMaidrLayer(info);

    expect(layer.type).toBe(TraceType.LINE);
    expect(layer.axes?.y).toEqual({ label: 'Hours' });
  });

  it('carries the chart polar flag into each panel of a multi-panel figure', () => {
    const subplots = extractVictorySubplots([
      chart({ key: 'a', polar: true }, createElement(VictoryBar, { data: wedges })),
      chart({ key: 'b' }, createElement(VictoryBar, { data: barData })),
    ]);

    expect(toMaidrLayer(subplots[0].layers[0]).type).toBe(TraceType.POLAR_AREA);
    expect(toMaidrLayer(subplots[1].layers[0]).type).toBe(TraceType.BAR);
  });
});

describe('dot plot', () => {
  const dotData = [
    { x: 'Denmark', y: 7.6 },
    { x: 'Finland', y: 7.8 },
    { x: 'Iceland', y: 7.5 },
  ];

  it('reads a scatter over categories as a dot plot of bar points', () => {
    const [info] = extractVictoryLayers(
      chart({}, createElement(VictoryScatter, { data: dotData })),
    );

    const layer = toMaidrLayer(info, '#mv [data-maidr-victory-0]');

    expect(info.victoryType).toBe('VictoryScatter');
    expect(layer.type).toBe(TraceType.DOT);
    // Read as a bivariate scatter every one of these x values coerces to NaN,
    // which is what the category branch exists to prevent.
    expect(layer.data).toEqual(dotData);
    expect(layer.selectors).toBe('#mv [data-maidr-victory-0]');
  });

  it('keeps a numeric scatter a scatter', () => {
    const [info] = extractVictoryLayers(
      chart({}, createElement(VictoryScatter, { data: scatterData })),
    );

    const layer = toMaidrLayer(info);

    expect(layer.type).toBe(TraceType.SCATTER);
    expect(layer.data).toEqual([{ x: 1, y: 2 }, { x: 3, y: 4 }]);
  });

  it('keeps a scatter whose x values are only partly categorical a scatter', () => {
    const [info] = extractVictoryLayers(
      chart({}, createElement(VictoryScatter, { data: [{ x: 'A', y: 1 }, { x: 2, y: 3 }] })),
    );

    expect(toMaidrLayer(info).type).toBe(TraceType.SCATTER);
  });

  it('treats a numeric-looking string as the category Victory draws it as', () => {
    const [info] = extractVictoryLayers(
      createElement(VictoryScatter, { data: [{ x: '2023', y: 4 }, { x: '2024', y: 6 }] }),
    );

    const layer = toMaidrLayer(info);

    expect(layer.type).toBe(TraceType.DOT);
    expect(layer.data).toEqual([{ x: '2023', y: 4 }, { x: '2024', y: 6 }]);
  });

  it('reads dot accessors declared as prop keys', () => {
    const [info] = extractVictoryLayers(
      createElement(VictoryScatter, {
        data: [{ country: 'Denmark', score: 7.6 }],
        x: 'country',
        y: 'score',
      }),
    );

    const layer = toMaidrLayer(info);

    expect(layer.type).toBe(TraceType.DOT);
    expect(layer.data).toEqual([{ x: 'Denmark', y: 7.6 }]);
  });
});

describe('several scatters in one chart', () => {
  const VictoryLegend = stub('VictoryLegend');
  const bay = [{ x: 1, y: 2 }, { x: 3, y: 4 }];
  const cape = [{ x: 2, y: 1 }];
  const layersOf = (...children: ReactNode[]): MaidrLayer[] =>
    extractVictoryLayers(chart({}, ...children)).map(info => toMaidrLayer(info));

  it('reads scatters drawn one after another as one layer whose points name their series', () => {
    const infos = extractVictoryLayers(chart(
      {},
      createElement(VictoryScatter, { key: 'a', name: 'Bay', data: bay }),
      createElement(VictoryScatter, { key: 'b', name: 'Cape', data: cape }),
    ));
    const [layer] = infos.map(info => toMaidrLayer(info));

    expect(infos).toHaveLength(1);
    // The tagger takes this many marks, in the order the points are listed.
    expect(infos[0].dataCount).toBe(3);
    expect(layer.type).toBe(TraceType.SCATTER);
    expect(layer.name).toBeUndefined();
    expect(layer.scatterGroups).toEqual({ levels: ['Bay', 'Cape'] });
    expect(layer.data).toEqual([
      { x: 1, y: 2, zGroup: 'Bay' },
      { x: 3, y: 4, zGroup: 'Bay' },
      { x: 2, y: 1, zGroup: 'Cape' },
    ]);
  });

  it('names an unnamed series by its place, as a stack does', () => {
    const [layer] = layersOf(
      createElement(VictoryScatter, { key: 'a', name: 'Bay', data: bay }),
      createElement(VictoryScatter, { key: 'b', data: cape }),
    );

    expect(layer.scatterGroups).toEqual({ levels: ['Bay', 'Series 2'] });
  });

  it('takes the names and the title of a legend that lists exactly the scatters', () => {
    const [layer, ...rest] = layersOf(
      createElement(VictoryLegend, { key: 'l', title: 'Team', data: [{ name: 'Bay crew' }, { name: 'Cape crew' }] }),
      createElement(VictoryScatter, { key: 'a', name: 'bay', data: bay }),
      createElement(VictoryScatter, { key: 'b', name: 'cape', data: cape }),
    );

    expect(rest).toHaveLength(0);
    expect(layer.scatterGroups).toEqual({ label: 'Team', levels: ['Bay crew', 'Cape crew'] });
    expect((layer.data as ScatterPoint[]).map(point => point.zGroup)).toEqual(['Bay crew', 'Bay crew', 'Cape crew']);
  });

  it('leaves a legend that lists something else out of it', () => {
    const [layer] = layersOf(
      createElement(VictoryLegend, { key: 'l', title: 'Team', data: [{ name: 'Only one' }] }),
      createElement(VictoryScatter, { key: 'a', name: 'Bay', data: bay }),
      createElement(VictoryScatter, { key: 'b', name: 'Cape', data: cape }),
    );

    expect(layer.scatterGroups).toEqual({ levels: ['Bay', 'Cape'] });
  });

  it('joins the scatters a VictoryGroup wraps', () => {
    const layers = layersOf(createElement(
      VictoryGroup,
      null,
      createElement(VictoryScatter, { key: 'a', name: 'Bay', data: bay }),
      createElement(VictoryScatter, { key: 'b', name: 'Cape', data: cape }),
    ));

    expect(layers).toHaveLength(1);
    expect(layers[0].scatterGroups).toEqual({ levels: ['Bay', 'Cape'] });
  });

  it('leaves a single scatter a plain layer', () => {
    const [layer] = layersOf(createElement(VictoryScatter, { name: 'Bay', data: bay }));

    expect(layer.scatterGroups).toBeUndefined();
    expect(layer.data).toEqual(bay);
  });

  it('keeps scatters with another layer drawn between them apart', () => {
    const layers = layersOf(
      createElement(VictoryScatter, { key: 'a', name: 'Bay', data: bay }),
      createElement(VictoryLine, { key: 'l', data: lineData }),
      createElement(VictoryScatter, { key: 'b', name: 'Cape', data: cape }),
    );

    expect(layers.map(layer => layer.type)).toEqual([TraceType.SCATTER, TraceType.LINE, TraceType.SCATTER]);
    expect(layers.map(layer => layer.id)).toEqual(['0', '1', '2']);
    expect(layers[0].scatterGroups).toBeUndefined();
    expect(layers[2].data).toEqual(cape);
  });

  it('keeps two scatters under one name apart', () => {
    const layers = layersOf(
      createElement(VictoryScatter, { key: 'a', name: 'Bay', data: bay }),
      createElement(VictoryScatter, { key: 'b', name: 'Bay', data: cape }),
    );

    expect(layers).toHaveLength(2);
    expect(layers.map(layer => layer.scatterGroups)).toEqual([undefined, undefined]);
  });

  it('keeps a scatter of dates apart from one of numbers', () => {
    const layers = layersOf(
      createElement(VictoryScatter, { key: 'a', name: 'Bay', data: [{ x: new Date(2024, 0, 1), y: 1 }] }),
      createElement(VictoryScatter, { key: 'b', name: 'Cape', data: cape }),
    );

    expect(layers).toHaveLength(2);
    expect(layers[0].axes?.x?.format).toEqual({ type: 'date' });
    expect(layers[1].axes?.x?.format).toBeUndefined();
  });

  it('joins the scatters of each panel on their own', () => {
    const panel = (key: string): ReactNode => chart(
      { key },
      createElement(VictoryScatter, { key: 'a', name: 'Bay', data: bay }),
      createElement(VictoryScatter, { key: 'b', name: 'Cape', data: cape }),
    );

    const subplots = extractVictorySubplots([panel('p'), panel('q')]);

    expect(subplots.map(subplot => subplot.layers.map(layer => layer.id))).toEqual([['0_0'], ['1_0']]);
    expect(subplots.map(subplot => subplot.layers[0].dataCount)).toEqual([3, 3]);
  });
});

describe('a scatter whose data names clusters', () => {
  it('keeps the cluster a datum names, and none where it names none', () => {
    const data = [{ x: 1, y: 2, cluster: 1 }, { x: 3, y: 4, cluster: 'B' }, { x: 5, y: 6, cluster: '' }];

    const [info] = extractVictoryLayers(chart({}, createElement(VictoryScatter, { data })));

    expect(toMaidrLayer(info).data).toStrictEqual([{ x: 1, y: 2, cluster: 1 }, { x: 3, y: 4, cluster: 'B' }, { x: 5, y: 6 }]);
  });
});

describe('bubble chart', () => {
  const sized = [{ x: 1, y: 2, amount: 10 }, { x: 3, y: 4 }, { x: 5, y: 6, amount: 'n/a' }, { x: 7, y: 8, amount: 40 }];

  it('reads the field the bubbles are sized by as a numeric z, named by the field', () => {
    const [info] = extractVictoryLayers(chart({}, createElement(VictoryScatter, { data: sized, bubbleProperty: 'amount' })));

    const layer = toMaidrLayer(info);

    // A missing or non-numeric measurement leaves the key out.
    expect(layer.data).toEqual([{ x: 1, y: 2, z: 10 }, { x: 3, y: 4 }, { x: 5, y: 6 }, { x: 7, y: 8, z: 40 }]);
    expect(layer.axes?.z).toEqual({ label: 'amount' });
  });

  it('reads no z from a fixed size, a size function, or a field no datum holds', () => {
    for (const props of [{ size: 7 }, { size: () => 7 }, { bubbleProperty: 'mass' }]) {
      const [info] = extractVictoryLayers(chart({}, createElement(VictoryScatter, { data: sized, ...props })));

      const layer = toMaidrLayer(info);

      expect(layer.data).toEqual(sized.map(({ x, y }) => ({ x, y })));
      expect(layer.axes?.z).toBeUndefined();
    }
  });

  it('carries both the series and the size of bubbles sized by one field', () => {
    const [layer, ...rest] = extractVictoryLayers(chart(
      {},
      createElement(VictoryScatter, { key: 'a', name: 'Bay', bubbleProperty: 'amount', data: [{ x: 1, y: 2, amount: 10 }] }),
      createElement(VictoryScatter, { key: 'b', name: 'Cape', bubbleProperty: 'amount', data: [{ x: 2, y: 1, amount: 20 }] }),
    )).map(info => toMaidrLayer(info));

    expect(rest).toHaveLength(0);
    expect(layer.data).toEqual([{ x: 1, y: 2, z: 10, zGroup: 'Bay' }, { x: 2, y: 1, z: 20, zGroup: 'Cape' }]);
    expect(layer.axes?.z).toEqual({ label: 'amount' });
  });

  it('keeps a sized scatter apart from one that is not', () => {
    const layers = extractVictoryLayers(chart(
      {},
      createElement(VictoryScatter, { key: 'a', name: 'Bay', bubbleProperty: 'amount', data: [{ x: 1, y: 2, amount: 10 }] }),
      createElement(VictoryScatter, { key: 'b', name: 'Cape', data: [{ x: 2, y: 1 }] }),
    )).map(info => toMaidrLayer(info));

    expect(layers.map(layer => layer.data)).toEqual([[{ x: 1, y: 2, z: 10 }], [{ x: 2, y: 1 }]]);
    expect(layers.map(layer => layer.axes?.z)).toEqual([{ label: 'amount' }, undefined]);
  });
});

describe('diverging bar', () => {
  const men = [{ x: '0-14', y: -1200 }, { x: '15-29', y: -1150 }];
  const women = [{ x: '0-14', y: 1140 }, { x: '15-29', y: 1100 }];

  function barStack(children: { name: string; data: unknown[] }[]): ReactNode {
    return chart(
      {},
      createElement(
        VictoryStack,
        {},
        ...children.map(({ name, data }) => createElement(VictoryBar, { key: name, name, data })),
      ),
    );
  }

  it('reads two oppositely signed bar series as a diverging chart', () => {
    const [info] = extractVictoryLayers(barStack([
      { name: 'Men', data: men },
      { name: 'Women', data: women },
    ]));

    const layer = toMaidrLayer(info, '#mv [data-maidr-victory-0]');

    expect(info.victoryType).toBe('VictoryStack');
    expect(layer.type).toBe(TraceType.DIVERGING);
    expect(layer.selectors).toBe('#mv [data-maidr-victory-0]');
  });

  it('keeps the values signed as the chart draws them', () => {
    const [info] = extractVictoryLayers(barStack([
      { name: 'Men', data: men },
      { name: 'Women', data: women },
    ]));

    // The sign is the side a bar points to, and the trace reads it as one.
    expect(toMaidrLayer(info).data).toEqual([
      [{ x: '0-14', y: 1140, z: 'Women' }, { x: '15-29', y: 1100, z: 'Women' }],
      [{ x: '0-14', y: -1200, z: 'Men' }, { x: '15-29', y: -1150, z: 'Men' }],
    ]);
  });

  it('lists the sides in the order VictoryStack paints them', () => {
    const [info] = extractVictoryLayers(barStack([
      { name: 'Men', data: men },
      { name: 'Women', data: women },
    ]));

    // `VictoryStack` reverses its children, and the highlight resolves one
    // flat selector in document order, so the last-declared side is the first
    // one the payload lists.
    expect(info.legend).toEqual(['Women', 'Men']);
  });

  it('reads the sign of a value Victory was handed as a string', () => {
    const [info] = extractVictoryLayers(barStack([
      { name: 'Men', data: [{ x: '0-14', y: '-1200' }] },
      { name: 'Women', data: [{ x: '0-14', y: '1140' }] },
    ]));

    expect(toMaidrLayer(info).type).toBe(TraceType.DIVERGING);
  });

  it('keeps a stack whose series both grow upwards a stacked bar', () => {
    const [info] = extractVictoryLayers(barStack([
      { name: 'S1', data: barData },
      { name: 'S2', data: barData },
    ]));

    expect(toMaidrLayer(info).type).toBe(TraceType.STACKED);
  });

  it('keeps a three-series stack a stacked bar', () => {
    const [info] = extractVictoryLayers(barStack([
      { name: 'Men', data: men },
      { name: 'Women', data: women },
      { name: 'Unstated', data: [{ x: '0-14', y: 10 }, { x: '15-29', y: 12 }] },
    ]));

    expect(toMaidrLayer(info).type).toBe(TraceType.STACKED);
  });

  it('does not call a side that never leaves the baseline a side', () => {
    const [info] = extractVictoryLayers(barStack([
      { name: 'Men', data: men },
      { name: 'Women', data: [{ x: '0-14', y: 0 }, { x: '15-29', y: 0 }] },
    ]));

    expect(toMaidrLayer(info).type).toBe(TraceType.STACKED);
  });

  it('keeps a stack whose values are not numbers a stacked bar', () => {
    const [info] = extractVictoryLayers(barStack([
      { name: 'Men', data: men },
      { name: 'Women', data: [{ x: '0-14', y: 'high' }, { x: '15-29', y: 'low' }] },
    ]));

    expect(toMaidrLayer(info).type).toBe(TraceType.STACKED);
  });
});

describe('dodged bar', () => {
  const s1 = [{ x: 'A', y: 1 }, { x: 'B', y: 2 }];
  const s2 = [{ x: 'A', y: 3 }, { x: 'B', y: 4 }];

  function group(props: Record<string, unknown>, ...children: ReactNode[]): ReactNode {
    return chart({}, createElement(VictoryGroup, props, ...children));
  }

  it('reads a group of bars as a dodged bar chart', () => {
    const [info] = extractVictoryLayers(group(
      {},
      createElement(VictoryBar, { key: 'a', name: 'S1', data: s1 }),
      createElement(VictoryBar, { key: 'b', name: 'S2', data: s2 }),
    ));

    expect(info.victoryType).toBe('VictoryGroup');
    expect(info.legend).toEqual(['S1', 'S2']);
    expect(info.dataCount).toBe(4);

    const layer = toMaidrLayer(info, '#mv [data-maidr-victory-0]');
    expect(layer.type).toBe(TraceType.DODGED);
    expect(layer.selectors).toBe('#mv [data-maidr-victory-0]');
    // Side by side rather than on one another: nothing accumulates, so every
    // value is the one the author wrote.
    expect(layer.data).toEqual([
      [{ x: 'A', y: 1, z: 'S1' }, { x: 'B', y: 2, z: 'S1' }],
      [{ x: 'A', y: 3, z: 'S2' }, { x: 'B', y: 4, z: 'S2' }],
    ]);
  });

  it('keeps two oppositely signed groups a dodged chart', () => {
    // Diverging is a *stack* signed against itself. Two grouped bars growing
    // opposite ways are side by side either way, so nothing is folded.
    const [info] = extractVictoryLayers(group(
      {},
      createElement(VictoryBar, { key: 'm', name: 'Men', data: [{ x: '0-14', y: -1200 }, { x: '15-29', y: -1150 }] }),
      createElement(VictoryBar, { key: 'w', name: 'Women', data: [{ x: '0-14', y: 1140 }, { x: '15-29', y: 1100 }] }),
    ));

    expect(toMaidrLayer(info).type).toBe(TraceType.DODGED);
    expect(info.legend).toEqual(['Men', 'Women']);
  });

  it('emits the horizontal orientation a group declares', () => {
    const [info] = extractVictoryLayers(group(
      { horizontal: true },
      createElement(VictoryBar, { key: 'a', name: 'S1', data: s1 }),
      createElement(VictoryBar, { key: 'b', name: 'S2', data: s2 }),
    ));

    const layer = toMaidrLayer(info);
    expect(layer.orientation).toBe('horz');
    // `x` carries the magnitude and `y` the category, the arrangement the core
    // reads a horizontal bar in.
    expect(layer.data).toEqual([
      [{ x: 1, y: 'A', z: 'S1' }, { x: 2, y: 'B', z: 'S1' }],
      [{ x: 3, y: 'A', z: 'S2' }, { x: 4, y: 'B', z: 'S2' }],
    ]);
  });

  it('inherits the horizontal a chart around the group declares', () => {
    const [info] = extractVictoryLayers(chart(
      { horizontal: true },
      createElement(
        VictoryGroup,
        {},
        createElement(VictoryBar, { key: 'a', name: 'S1', data: s1 }),
        createElement(VictoryBar, { key: 'b', name: 'S2', data: s2 }),
      ),
    ));

    expect(toMaidrLayer(info).orientation).toBe('horz');
  });

  it('reads a polar group of bars as the rings it draws', () => {
    // A coxcomb's wedges are read one ring at a time, and only the polar-area
    // tagging leaves the polar axis out of the selector.
    const layers = extractVictoryLayers(chart(
      { polar: true },
      createElement(
        VictoryGroup,
        {},
        createElement(VictoryBar, { key: 'a', name: 'S1', data: s1 }),
        createElement(VictoryBar, { key: 'b', name: 'S2', data: s2 }),
      ),
    ));

    expect(layers.map(l => toMaidrLayer(l).type))
      .toEqual([TraceType.POLAR_AREA, TraceType.POLAR_AREA]);
  });

  it('reads a group that declares polar itself as polar', () => {
    const layers = extractVictoryLayers(chart(
      {},
      createElement(
        VictoryGroup,
        { polar: true },
        createElement(VictoryBar, { key: 'a', name: 'S1', data: s1 }),
      ),
    ));

    expect(layers.map(l => toMaidrLayer(l).type)).toEqual([TraceType.POLAR_AREA]);
  });

  it('lets a group override the polar a child asks for', () => {
    // A group clones its children with its own resolved `polar`, so the
    // outermost declaration wins here as it does on a chart (#954): the bar
    // draws as a rectangle, not a wedge, however it asks.
    const layers = extractVictoryLayers(chart(
      {},
      createElement(
        VictoryGroup,
        {},
        createElement(VictoryBar, { key: 'a', polar: true, data: barData }),
        createElement(VictoryLine, { key: 'b', data: lineData }),
      ),
    ));

    expect(layers.map(l => toMaidrLayer(l).type)).toEqual([TraceType.BAR, TraceType.LINE]);
  });

  it('reads a group of lines as the lines it draws', () => {
    // A group of anything but bars is Victory offsetting and colouring its
    // children without changing what they mean. Before #1057 the walk stopped
    // at the group and these were lost entirely.
    const layers = extractVictoryLayers(group(
      {},
      createElement(VictoryLine, { key: 'a', data: lineData }),
      createElement(VictoryLine, { key: 'b', data: lineData }),
    ));

    expect(layers.map(l => l.victoryType)).toEqual(['VictoryLine', 'VictoryLine']);
    expect(layers.map(l => l.id)).toEqual(['0', '1']);
  });

  it('reads a group of areas as separate areas, not a stack', () => {
    // A stack accumulates its bands; a group paints them over one another, so
    // each is the area it is.
    const layers = extractVictoryLayers(group(
      {},
      createElement(VictoryArea, { key: 'a', data: lineData }),
      createElement(VictoryArea, { key: 'b', data: lineData }),
    ));

    expect(layers.map(l => toMaidrLayer(l).type)).toEqual([TraceType.AREA, TraceType.AREA]);
  });

  it('keeps both halves of a group mixing a bar with a line', () => {
    // Merging would read the bars and drop the line, since only bar children
    // reach the segmented payload.
    const layers = extractVictoryLayers(group(
      {},
      createElement(VictoryBar, { key: 'a', name: 'S1', data: s1 }),
      createElement(VictoryLine, { key: 'b', data: lineData }),
    ));

    expect(layers.map(l => l.victoryType)).toEqual(['VictoryBar', 'VictoryLine']);
  });

  it('does not swallow a stack nested inside a group', () => {
    const layers = extractVictoryLayers(group(
      {},
      createElement(VictoryBar, { key: 'a', name: 'S1', data: s1 }),
      createElement(
        VictoryStack,
        { key: 'b' },
        createElement(VictoryBar, { key: 'x', name: 'X', data: s1 }),
        createElement(VictoryBar, { key: 'y', name: 'Y', data: s2 }),
      ),
    ));

    expect(layers.map(l => l.victoryType)).toEqual(['VictoryBar', 'VictoryStack']);
  });

  it('numbers a descended group\'s layers after its siblings', () => {
    const layers = extractVictoryLayers(chart(
      {},
      createElement(VictoryBar, { key: 'first', data: barData }),
      createElement(
        VictoryGroup,
        { key: 'g' },
        createElement(VictoryLine, { key: 'a', data: lineData }),
        createElement(VictoryLine, { key: 'b', data: lineData }),
      ),
      createElement(VictoryScatter, { key: 'last', data: scatterData }),
    ));

    expect(layers.map(l => l.id)).toEqual(['0', '1', '2', '3']);
    expect(layers.map(l => l.victoryType))
      .toEqual(['VictoryBar', 'VictoryLine', 'VictoryLine', 'VictoryScatter']);
  });

  it('ignores a label the group draws no series for', () => {
    const VictoryLabel = stub('VictoryLabel');
    const [info] = extractVictoryLayers(group(
      {},
      createElement(VictoryLabel, { key: 'l', text: 'note' }),
      createElement(VictoryBar, { key: 'a', name: 'S1', data: s1 }),
      createElement(VictoryBar, { key: 'b', name: 'S2', data: s2 }),
    ));

    expect(toMaidrLayer(info).type).toBe(TraceType.DODGED);
  });

  it('handles a group inside a panel', () => {
    const children = [
      chart({ key: 'a' }, createElement(VictoryBar, { data: barData })),
      chart(
        { key: 'b' },
        createElement(
          VictoryGroup,
          {},
          createElement(VictoryBar, { key: 'a', name: 'S1', data: s1 }),
          createElement(VictoryBar, { key: 'b', name: 'S2', data: s2 }),
        ),
      ),
    ];

    const subplots = extractVictorySubplots(children);

    expect(subplots[1].layers).toHaveLength(1);
    expect(subplots[1].layers[0].id).toBe('1_0');
    expect(subplots[1].layers[0].victoryType).toBe('VictoryGroup');
  });
});
