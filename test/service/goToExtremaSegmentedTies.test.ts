import type { Context } from '@model/context';
import type { ExtremaTarget } from '@type/extrema';
import type { MaidrLayer, SegmentedPoint } from '@type/grammar';
import { describe, expect, test } from '@jest/globals';
import { TraceFactory } from '@model/factory';
import { GoToExtremaService } from '@service/goToExtrema';
import { Orientation, TraceType } from '@type/grammar';

/**
 * `[` and `]` on a stacked, dodged or 100% stacked bar walk every bar of the
 * series that holds the extreme, as they do on a plain bar and a heatmap.
 *
 * The segmented trace listed one target for the maximum and one for the
 * minimum, at the first bar holding each. A series with two bars of the
 * highest value was sent to the first and told nothing of the second, and a
 * further press stayed where it was.
 */

/**
 * The real service over a stub context. `goToExtremeValue` reads only the
 * active plot and its state.
 * @param active - The trace the cursor is in
 * @returns The service
 */
function serviceFor(active: unknown): GoToExtremaService {
  const context = {
    get active() {
      return active;
    },
    get state() {
      return (active as { state?: unknown })?.state ?? { type: 'trace', empty: true };
    },
  } as unknown as Context;

  return new GoToExtremaService(context, { toggleFocus: (): void => {} } as never);
}

/**
 * The targets `[`, `]` and the Go To dialog are offered.
 * @param trace - The trace
 * @returns Its extrema targets
 */
function targetsOf(trace: ReturnType<typeof TraceFactory.create>): ExtremaTarget[] {
  return trace.getExtremaTargets?.() ?? [];
}

/** Below: highest (9) in A and C, lowest (2) in B and D. Above: no ties. */
const SERIES: SegmentedPoint[][] = [
  [
    { x: 'A', y: 9, z: 'Below' },
    { x: 'B', y: 2, z: 'Below' },
    { x: 'C', y: 9, z: 'Below' },
    { x: 'D', y: 2, z: 'Below' },
  ],
  [
    { x: 'A', y: 1, z: 'Above' },
    { x: 'B', y: 4, z: 'Above' },
    { x: 'C', y: 3, z: 'Above' },
    { x: 'D', y: 6, z: 'Above' },
  ],
];

/**
 * A segmented layer over {@link SERIES}.
 * @param type - Which segmented type
 * @param orientation - Which way it is drawn
 * @returns The layer
 */
function layer(type: TraceType, orientation: Orientation = Orientation.VERTICAL): MaidrLayer {
  const data = orientation === Orientation.VERTICAL
    ? SERIES
    : SERIES.map(row => row.map(({ x, y, z }) => ({ x: y, y: x, z })));
  return {
    id: 'segments',
    type,
    orientation,
    axes: { x: { label: 'Site' }, y: { label: 'Count' }, z: { label: 'Depth' } },
    data,
  } as MaidrLayer;
}

describe.each([
  ['a stacked bar', TraceType.STACKED],
  ['a dodged bar', TraceType.DODGED],
  ['a 100% stacked bar', TraceType.NORMALIZED],
])('%s whose series holds its extreme at two bars', (_name, type) => {
  test('lists a target for each of them, in category order', () => {
    const trace = TraceFactory.create(layer(type));
    trace.moveToIndex(0, 1);

    const targets = targetsOf(trace);

    expect(targets.filter(target => target.type === 'max').map(target => target.xValue)).toEqual(['A', 'C']);
    expect(targets.filter(target => target.type === 'min').map(target => target.xValue)).toEqual(['B', 'D']);
    expect(targets.map(target => target.label)).toEqual([
      'Max Depth: \'Below\' at A',
      'Max Depth: \'Below\' at C',
      'Min Depth: \'Below\' at B',
      'Min Depth: \'Below\' at D',
    ]);
  });

  test('walks them on each press of ], counts them, and wraps', () => {
    const trace = TraceFactory.create(layer(type));
    trace.moveToIndex(0, 1);
    const service = serviceFor(trace);

    expect(service.goToExtremeValue('max')).toEqual({ position: 1, total: 2 });
    expect([trace.row, trace.col]).toEqual([0, 0]);

    expect(service.goToExtremeValue('max')).toEqual({ position: 2, total: 2 });
    expect([trace.row, trace.col]).toEqual([0, 2]);

    expect(service.goToExtremeValue('max')).toEqual({ position: 1, total: 2 });
    expect([trace.row, trace.col]).toEqual([0, 0]);
  });

  test('walks the lowest with [, from the first when the cursor is on neither', () => {
    const trace = TraceFactory.create(layer(type));
    trace.moveToIndex(0, 2);
    const service = serviceFor(trace);

    expect(service.goToExtremeValue('min')).toEqual({ position: 1, total: 2 });
    expect([trace.row, trace.col]).toEqual([0, 1]);

    expect(service.goToExtremeValue('min')).toEqual({ position: 2, total: 2 });
    expect([trace.row, trace.col]).toEqual([0, 3]);
  });

  test('offers one target each on a series without ties, and stays in the series', () => {
    const trace = TraceFactory.create(layer(type));
    trace.moveToIndex(1, 0);
    const service = serviceFor(trace);

    expect(targetsOf(trace).map(target => [target.type, target.xValue])).toEqual([['max', 'D'], ['min', 'A']]);
    expect(service.goToExtremeValue('max')).toEqual({ position: 1, total: 1 });
    expect([trace.row, trace.col]).toEqual([1, 3]);
  });

  test('walks them on a chart drawn on its side', () => {
    const trace = TraceFactory.create(layer(type, Orientation.HORIZONTAL));
    trace.moveToIndex(0, 1);
    const service = serviceFor(trace);

    expect(service.goToExtremeValue('max')).toEqual({ position: 1, total: 2 });
    expect(service.goToExtremeValue('max')).toEqual({ position: 2, total: 2 });
    expect([trace.row, trace.col]).toEqual([0, 2]);
    expect(targetsOf(trace).filter(target => target.type === 'max').map(target => target.xValue))
      .toEqual(['A', 'C']);
  });
});

describe('segments of one size computed two ways', () => {
  test('are both the largest, as two such bars are', () => {
    // 100 / 3 and 1 / 3 * 100 differ in the last bit.
    const trace = TraceFactory.create({
      id: 'shares',
      type: TraceType.STACKED,
      axes: { x: { label: 'Party' }, y: { label: 'Share' }, z: { label: 'Year' } },
      data: [
        [{ x: 'A', y: 100 / 3, z: '2020' }, { x: 'B', y: (1 / 3) * 100, z: '2020' }, { x: 'C', y: 10, z: '2020' }],
        [{ x: 'A', y: 5, z: '2024' }, { x: 'B', y: 6, z: '2024' }, { x: 'C', y: 7, z: '2024' }],
      ],
    } as MaidrLayer);
    trace.moveToIndex(0, 2);
    const service = serviceFor(trace);

    expect(service.goToExtremeValue('max')).toEqual({ position: 1, total: 2 });
    expect(service.goToExtremeValue('max')).toEqual({ position: 2, total: 2 });
    expect(trace.col).toBe(1);
  });
});

describe('the Sum row of a stacked bar', () => {
  test('walks the categories whose totals tie', () => {
    // The totals are 12, 6, 12 and 8: A and C tie.
    const tiedTotals: SegmentedPoint[][] = [
      SERIES[0],
      [
        { x: 'A', y: 3, z: 'Above' },
        { x: 'B', y: 4, z: 'Above' },
        { x: 'C', y: 3, z: 'Above' },
        { x: 'D', y: 6, z: 'Above' },
      ],
    ];
    const trace = TraceFactory.create({ ...layer(TraceType.STACKED), data: tiedTotals } as MaidrLayer);
    // The last row is the Sum row the trace appends.
    trace.moveToIndex(2, 1);
    const service = serviceFor(trace);

    expect(service.goToExtremeValue('max')).toEqual({ position: 1, total: 2 });
    expect([trace.row, trace.col]).toEqual([2, 0]);
    expect(service.goToExtremeValue('max')).toEqual({ position: 2, total: 2 });
    expect([trace.row, trace.col]).toEqual([2, 2]);
  });
});

describe('a population pyramid whose side holds its longest bar twice', () => {
  test('walks both, ranked by length', () => {
    const trace = TraceFactory.create({
      id: 'pyramid',
      type: TraceType.DIVERGING,
      axes: { x: { label: 'Age band' }, y: { label: 'People' }, z: { label: 'Sex' } },
      data: [
        [{ x: '0-24', y: -12, z: 'Men' }, { x: '25-44', y: -9, z: 'Men' }, { x: '45-64', y: -12, z: 'Men' }],
        [{ x: '0-24', y: 11, z: 'Women' }, { x: '25-44', y: 9, z: 'Women' }, { x: '45-64', y: 7, z: 'Women' }],
      ],
    } as MaidrLayer);
    trace.moveToIndex(0, 1);
    const service = serviceFor(trace);

    expect(service.goToExtremeValue('max')).toEqual({ position: 1, total: 2 });
    expect(trace.col).toBe(0);
    expect(service.goToExtremeValue('max')).toEqual({ position: 2, total: 2 });
    expect(trace.col).toBe(2);
  });
});
