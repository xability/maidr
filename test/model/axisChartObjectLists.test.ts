import type { AbstractTrace } from '@model/abstract';
import type { MaidrLayer } from '@type/grammar';
import type { GridNavigable, PointNavigable } from '@type/navigation';
import type { ChartObjectList } from '@type/objectList';
import type { Observer } from '@type/observable';
import type { NonEmptyTraceState, TraceState } from '@type/state';
import { describe, expect, test } from '@jest/globals';
import { TraceFactory } from '@model/factory';
import { Figure } from '@model/plot';
import { TraceType } from '@type/grammar';
import { arrangeObjects } from '@util/objectList';

/**
 * What each chart drawn along axes puts in its object list, beyond the
 * contract `objectListContract.test.ts` holds every list to: what is ranked,
 * what is left out, and where choosing something lands.
 */

function build(layer: unknown): AbstractTrace {
  return TraceFactory.create(layer as MaidrLayer) as AbstractTrace;
}

function listOf(trace: AbstractTrace): ChartObjectList {
  const list = trace.getObjectList();
  if (list === null) {
    throw new Error('the trace offers no object list');
  }
  return list;
}

/** The names a sort puts the list in, under a filter. */
function names(list: ChartObjectList, sortId: string, filterId: string | null = null): string[] {
  const sort = list.sorts.find(one => one.id === sortId);
  if (sort === undefined) {
    throw new Error(`no sort ${sortId}: ${list.sorts.map(one => one.id).join(', ')}`);
  }
  return arrangeObjects(list.objects, sort.order, filterId).map(object => object.label);
}

function keyOf(list: ChartObjectList, label: string): string {
  const object = list.objects.find(one => one.label === label);
  if (object === undefined) {
    throw new Error(`no object ${label}`);
  }
  return object.key;
}

describe('the object list of bars', () => {
  test('should rank bars by value and gather those with none', () => {
    const list = listOf(build({ id: 'b', type: TraceType.BAR, data: [{ x: 'A', y: 2 }, { x: 'B', y: null }, { x: 'C', y: 9 }] }));

    expect(names(list, 'value-descending')).toEqual(['C', 'A', 'B']);
    expect(names(list, 'chart', 'no-data')).toEqual(['B']);
  });

  test('should name bars in the format of their axis', () => {
    const list = listOf(build({
      id: 'b',
      type: TraceType.BAR,
      axes: { x: { label: 'Share', format: { type: 'percent', decimals: 0 } } },
      data: [{ x: 0.1, y: 2 }, { x: 0.2, y: 3 }],
    }));

    expect(list.objects.map(object => object.label)).toEqual(['10%', '20%']);
  });

  test('should leave the sum row out of a stacked chart and narrow to the category the reader is on', () => {
    const trace = build({
      id: 's',
      type: TraceType.STACKED,
      data: [
        [{ x: 'Q1', y: 1, z: 'low' }, { x: 'Q2', y: 5, z: 'low' }],
        [{ x: 'Q1', y: 4, z: 'high' }, { x: 'Q2', y: 3, z: 'high' }],
      ],
    });
    expect(listOf(trace).filters.map(filter => filter.id)).toEqual(['series:0', 'series:1']);

    trace.moveToIndex(0, 1);

    const list = listOf(trace);
    expect(names(list, 'value-descending')).toEqual(['Q2, low', 'Q1, high', 'Q2, high', 'Q1, low']);
    expect(names(list, 'chart', 'category')).toEqual(['Q2, low', 'Q2, high']);
  });

  test('should rank diverging bars by length, not by which side they are on', () => {
    const list = listOf(build({
      id: 'd',
      type: TraceType.DIVERGING,
      data: [[{ x: 'a', y: -9, z: 'Men' }], [{ x: 'a', y: 4, z: 'Women' }]],
    }));

    expect(names(list, 'value-descending')).toEqual(['a, Men', 'a, Women']);
    expect(list.objects[0].value?.value).toBe(9);
  });

  test('should offer the worst drop of a funnel, leaving its first stage out of that order', () => {
    const list = listOf(build({ id: 'f', type: TraceType.FUNNEL, data: [{ x: 'Visit', y: 100 }, { x: 'Cart', y: 20 }, { x: 'Pay', y: 19 }] }));

    expect(names(list, 'retained-ascending')).toEqual(['Cart', 'Pay', 'Visit']);
  });

  test('should offer none on a stacked histogram, whose categories are bins', () => {
    const bin = (y: number, z: string): object[] => [
      { x: 1, y, z, xMin: 0, xMax: 2 },
      { x: 3, y, z, xMin: 2, xMax: 4 },
    ];

    expect(build({ id: 'h', type: TraceType.STACKED, data: [bin(1, 'a'), bin(2, 'b')] }).getObjectList()).toBeNull();
  });
});

describe('the object list of series', () => {
  const lines = {
    id: 'l',
    type: TraceType.LINE,
    data: [
      [{ x: 1, y: 1, z: 'North' }, { x: 2, y: 5, z: 'North' }, { x: 3, y: 6, z: 'North' }],
      [{ x: 1, y: 9, z: 'South' }, { x: 3, y: 2, z: 'South' }],
      [{ x: 1, y: 4, z: 'East' }, { x: 2, y: 7, z: 'East' }, { x: 3, y: 5, z: 'East' }],
    ],
  };

  test('should rank series at the x the reader is on, and keep it when one is chosen', () => {
    const trace = build(lines);
    trace.moveToIndex(0, 1);
    const list = listOf(trace);

    expect(names(list, 'value-descending')).toEqual(['East', 'North', 'South']);
    expect(trace.moveToObject(keyOf(list, 'East'))).toBe(true);
    expect([trace.row, trace.col]).toEqual([2, 1]);
    expect(trace.getCurrentXValue()).toBe(2);
  });

  test('should land on the nearest x of a series that lacks the reader\'s own, without giving its value as theirs', () => {
    const trace = build(lines);
    trace.moveToIndex(0, 2);
    trace.moveToIndex(0, 1);
    const south = listOf(trace).objects.find(object => object.label === 'South');

    expect(south?.value).toBeUndefined();
    expect(south?.col).toBe(0);
  });

  test('should rank series by how far they moved', () => {
    expect(names(listOf(build(lines)), 'change-descending')).toEqual(['North', 'East', 'South']);
  });

  test('should leave out the numbers under levels a chart draws by name', () => {
    const step = (z: string, ys: number[]): object[] => ys.map((y, x) => ({ x, y, z, label: ['Low', 'Mid', 'High'][y - 1] }));
    const list = listOf(build({ id: 'l', type: TraceType.LINE, data: [step('a', [1, 3]), step('b', [2, 2])] }));

    expect(list.measures.map(measure => measure.id)).toEqual(['value']);
    expect(list.objects[1].detail).toMatch(/: Mid$/);
  });

  test('should enter a survival arm on the step it is at, with the estimate it holds there', () => {
    const trace = build({
      id: 'k',
      type: TraceType.SURVIVAL,
      data: [
        [{ x: 0, y: 1, z: 'a' }, { x: 9, y: 0.4, z: 'a' }, { x: 12, y: 0.3, z: 'a' }],
        [{ x: 0, y: 1, z: 'b' }, { x: 2, y: 0.5, z: 'b' }, { x: 10, y: 0.1, z: 'b' }],
      ],
    });
    trace.moveToIndex(0, 1);
    expect(listOf(trace).objects[1]).toMatchObject({ col: 1, value: { value: 0.5 } });

    // Past the end of an arm's follow-up it has no estimate to give.
    trace.moveToIndex(0, 2);
    expect(listOf(trace).objects[1].col).toBe(2);
    expect(listOf(trace).objects[1].value).toBeUndefined();
  });

  test('should count places gained upward on a bump chart', () => {
    const list = listOf(build({
      id: 'b',
      type: TraceType.BUMP,
      data: [
        [{ x: 1, y: 1, z: 'Ash' }, { x: 2, y: 2, z: 'Ash' }],
        [{ x: 1, y: 2, z: 'Birch' }, { x: 2, y: 1, z: 'Birch' }],
      ],
    }));

    expect(names(list, 'places-gained-descending')).toEqual(['Birch', 'Ash']);
  });

  test('should offer only the reader\'s own axis on parallel coordinates', () => {
    const trace = build({
      id: 'p',
      type: TraceType.PARALLEL,
      data: [
        [{ x: 'mpg', y: 30, z: 'Civic' }, { x: 'hp', y: 65, z: 'Civic' }],
        [{ x: 'mpg', y: 14, z: 'Truck' }, { x: 'hp', y: 230, z: 'Truck' }],
      ],
    });
    trace.moveToIndex(0, 1);

    expect(listOf(trace).measures).toHaveLength(1);
    expect(names(listOf(trace), 'value-descending')).toEqual(['Truck', 'Civic']);
  });

  test('should list the spokes of a radar of one series', () => {
    const list = listOf(build({ id: 'r', type: TraceType.RADAR, data: [[{ x: 'N', y: 2 }, { x: 'E', y: 7 }, { x: 'S', y: 4 }]] }));

    expect(names(list, 'value-descending')).toEqual(['E', 'S', 'N']);
  });
});

describe('the object list of groups and intervals', () => {
  test('should keep the section the reader is on when a box is chosen', () => {
    const trace = build({
      id: 'x',
      type: TraceType.BOX,
      data: [
        { z: 'a', lowerOutliers: [], min: 1, q1: 2, q2: 3, q3: 4, max: 5, upperOutliers: [8, 9] },
        { z: 'b', lowerOutliers: [], min: 1, q1: 3, q2: 6, q3: 8, max: 9, upperOutliers: [] },
      ],
    });
    trace.moveToIndex(5, 0);
    const list = listOf(trace);

    expect(names(list, 'interquartile-range-descending')).toEqual(['b', 'a']);
    expect(names(list, 'outliers-descending')).toEqual(['a', 'b']);
    trace.moveToObject(keyOf(list, 'b'));
    expect([trace.row, trace.col]).toEqual([5, 1]);
  });

  test('should tell apart the groups of an error bar chart and the verdicts of a forest plot', () => {
    const bars = listOf(build({
      id: 'e',
      type: TraceType.ERROR_BAR,
      data: [
        [{ x: 'Thu', y: 1, yMin: 0, yMax: 4, z: 'Lunch' }],
        [{ x: 'Thu', y: 3, yMin: 2, yMax: 4, z: 'Dinner' }],
      ],
    }));
    const forest = listOf(build({
      id: 'f',
      type: TraceType.FOREST,
      forestOptions: { nullValue: 1 },
      data: [
        { x: 'Ada', y: 0.6, yMin: 0.4, yMax: 0.9, weight: 0.2 },
        { x: 'Bo', y: 1.1, yMin: 0.8, yMax: 1.4, weight: 0.8 },
        { x: 'All', y: 0.9, yMin: 0.7, yMax: 1.2, pooled: true },
      ],
    }));

    expect(names(bars, 'width-descending')).toEqual(['Thu, Lunch', 'Thu, Dinner']);
    expect(names(bars, 'chart', 'group:1')).toEqual(['Thu, Dinner']);
    expect(names(forest, 'weight-descending')).toEqual(['Bo', 'Ada', 'All']);
    expect(names(forest, 'chart', 'clear-of-null')).toEqual(['Ada']);
    expect(names(forest, 'chart', 'pooled')).toEqual(['All']);
  });

  test('should sort the totals of a waterfall after what contributed', () => {
    const list = listOf(build({
      id: 'w',
      type: TraceType.WATERFALL,
      data: [
        { x: 'Open', start: 0, end: 10, delta: 10, kind: 'total' },
        { x: 'Sales', start: 10, end: 14, delta: 4, kind: 'increase' },
        { x: 'Costs', start: 14, end: 8, delta: -6, kind: 'decrease' },
      ],
    }));

    expect(names(list, 'contribution-descending')).toEqual(['Sales', 'Costs', 'Open']);
  });

  test('should narrow a schedule to what overlaps the interval the reader is on', () => {
    const trace = build({
      id: 'g',
      type: TraceType.GANTT,
      data: { points: [[{ x: 'Dev', start: 0, end: 4, label: 'api' }, { x: 'Dev', start: 4, end: 5, label: 'ui' }], [{ x: 'QA', start: 3, end: 6 }]] },
    });
    trace.moveToIndex(0, 0);
    const list = listOf(trace);

    expect(names(list, 'chart', 'beside')).toEqual(['QA']);
    expect(names(list, 'length-descending')).toEqual(['Dev, api', 'QA', 'Dev, ui']);
  });

  test('should mark a message as current from a lifeline too', () => {
    const trace = build({
      id: 'q',
      type: TraceType.SEQUENCE,
      data: { participants: [{ id: 'A' }, { id: 'B' }, { id: 'C' }], messages: [{ from: 'A', to: 'B', text: 'hi' }, { from: 'B', to: 'C', text: 'yo' }] },
    });
    trace.moveToIndex(3, 0);
    const list = listOf(trace);

    expect(list.objects.filter(object => trace.isAtObject(object)).map(object => object.label)).toEqual(['yo']);
    expect(names(list, 'chart', 'lane:0')).toEqual(['hi']);
  });
});

describe('the object list of cells and points', () => {
  test('should narrow a heatmap to the reader\'s own column and row', () => {
    const trace = build({ id: 'h', type: TraceType.HEATMAP, data: { x: ['a', 'b'], y: ['top', 'low'], points: [[1, 2], [3, 4]] } });
    trace.moveToIndex(0, 1);
    const list = listOf(trace);

    expect(names(list, 'value-descending')[0]).toBe('b, low');
    expect(names(list, 'chart', 'column')).toEqual(['b, low', 'b, top']);
    expect(names(list, 'chart', 'row')).toEqual(['a, low', 'b, low']);
  });

  test('should name a binned heatmap\'s cells by their ranges, as the cursor does', () => {
    const list = listOf(build({
      id: 'h',
      type: TraceType.HEATMAP,
      data: { x: ['1', '3'], y: ['10'], points: [[1, 2]], xEdges: [0, 2, 4], yEdges: [0, 15] },
    }));

    expect(list.objects.map(object => object.label)).toEqual(['0 through 2, 0 through 15', '2 through 4, 0 through 15']);
  });

  const cloud = {
    id: 's',
    type: TraceType.SCATTER,
    data: [
      { x: 1, y: 1, label: 'one' },
      { x: 1, y: 3, label: 'two' },
      { x: 2, y: 3, label: 'three' },
      { x: 4, y: 9 },
      { x: 1, y: 5, label: 'five' },
    ],
  };

  function landing(trace: AbstractTrace, label: string): NonEmptyTraceState {
    const seen: TraceState[] = [];
    trace.addObserver({ update: (state: TraceState) => void seen.push(state) } as Observer<TraceState>);
    trace.moveToObject(keyOf(listOf(trace), label));
    expect(seen).toHaveLength(1);
    return seen[0] as NonEmptyTraceState;
  }

  test('should list only the points a scatter names, and name the one it lands on', () => {
    expect(listOf(build(cloud)).objects.map(object => object.label).sort()).toEqual(['five', 'one', 'three', 'two']);

    for (const label of ['one', 'two', 'three', 'five']) {
      expect(landing(build(cloud), label).text.asides?.map(aside => aside.value)).toContain(label);
    }
  });

  test('should not go on naming the chosen point once the reader has landed', () => {
    const trace = build(cloud);
    landing(trace, 'two');

    expect((trace.state as NonEmptyTraceState).text.asides).toBeUndefined();
  });

  test('should land on the point itself in point navigation', () => {
    const trace = build(cloud);
    (trace as unknown as PointNavigable).setPointMode(true);

    expect(landing(trace, 'two').text.main.value).toBe(1);
    expect(listOf(trace).objects.filter(object => trace.isAtObject(object)).map(object => object.label)).toEqual(['two']);
  });

  test('should land on the cell that holds the point in grid navigation, naming the point', () => {
    const trace = build({
      ...cloud,
      axes: { x: { label: 'X', min: 0, max: 4, tickStep: 2 }, y: { label: 'Y', min: 0, max: 10, tickStep: 5 } },
    });
    (trace as unknown as GridNavigable).setGridMode(true);

    const { text } = landing(trace, 'five');

    expect(text.gridPosition).toBeDefined();
    expect(text.asides?.map(aside => aside.value)).toEqual(['five']);
  });

  test('should go on from the chosen point when the reader turns to point navigation', () => {
    const trace = build(cloud);
    landing(trace, 'two');
    (trace as unknown as PointNavigable).setPointMode(true);

    expect(listOf(trace).objects.filter(object => trace.isAtObject(object)).map(object => object.label)).toEqual(['two']);
  });

  test('should mark the chosen point, not its neighbours, in the view of one category', () => {
    const data = ['b1', 'a1', 'b2', 'a2', 'b3'].map((label, i) => ({ x: i, y: i, label, zGroup: label[0] }));
    const layer = { id: 'z', type: TraceType.SCATTER, data } as MaidrLayer;
    const [, view] = new Figure({ id: 'f', subplots: [[{ layers: [layer] }]] }).subplots[0][0].traces.flat() as AbstractTrace[];
    expect(listOf(view).objects.map(object => object.label).sort()).toEqual(['b1', 'b2', 'b3']);
    landing(view, 'b2');
    // A plain arrow away and back, so the mark comes from the cursor.
    view.moveOnce('FORWARD');
    view.moveOnce('BACKWARD');

    expect(listOf(view).objects.filter(object => view.isAtObject(object)).map(object => object.label)).toEqual(['b2']);
  });

  test('should keep the keys of points sharing a name when their values change', () => {
    const at = (y: number): (number | string)[] => listOf(build({
      id: 's',
      type: TraceType.SCATTER,
      data: [{ x: 1, y, label: 'P' }, { x: 2, y: 5, label: 'P' }],
    })).objects.map(object => `${object.col}${object.key}`).sort();

    expect(at(1)).toEqual(at(9));
  });

  test('should tell an unnamed finding from the others in its column by its value', () => {
    const trace = build({
      id: 'v',
      type: TraceType.VOLCANO,
      thresholdOptions: { significance: 1, effect: 1 },
      data: [{ x: 2, y: 5 }, { x: 2, y: 3, label: 'M' }, { x: 4, y: 5, label: 'K' }],
    });

    expect(landing(trace, '2, 5').text.asides?.map(aside => aside.value)).toContain('5');
  });

  test('should list a volcano\'s findings even where they carry no name', () => {
    const list = listOf(build({
      id: 'v',
      type: TraceType.VOLCANO,
      thresholdOptions: { significance: 2, effect: 1 },
      data: [{ x: -4, y: 5 }, { x: 0.1, y: 1 }, { x: 0.2, y: 1, label: 'quiet' }, { x: 3, y: 4, label: 'MYC' }],
    }));

    expect(list.objects).toHaveLength(3);
    expect(names(list, 'chart', 'cleared')).toEqual(['-4, 5', 'MYC']);
    expect(names(list, 'from-zero-descending')[0]).toBe('-4, 5');
  });
});
