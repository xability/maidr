import type { AbstractTrace } from '@model/abstract';
import type { MaidrLayer } from '@type/grammar';
import type { NonEmptyTraceState } from '@type/state';
import { describe, expect, test } from '@jest/globals';
import { TraceFactory } from '@model/factory';
import { Orientation, TraceType } from '@type/grammar';

type Direction = 'left' | 'right' | 'up' | 'down';

/**
 * Builds a trace and enters it.
 * @param layer - What sets the layer apart
 * @returns The trace, on its first item
 */
function entered(layer: Pick<MaidrLayer, 'type' | 'data'> & Partial<MaidrLayer>): AbstractTrace {
  const trace = TraceFactory.create({ id: 'walk', title: 'Walk', ...layer }) as AbstractTrace;
  trace.moveOnce('FORWARD');
  return trace;
}

/**
 * The trace's text state.
 * @param trace - The trace
 * @returns The text
 */
function textOf(trace: AbstractTrace): NonEmptyTraceState['text'] {
  const state = trace.state;
  if (state.empty) {
    throw new Error('Expected a non-empty trace state');
  }
  return state.text;
}

/**
 * What a named aside says at the cursor.
 * @param trace - The trace
 * @param label - The aside's label
 * @returns Its value, or undefined when it is not said
 */
function aside(trace: AbstractTrace, label: string): string | undefined {
  return textOf(trace).asides?.find(one => one.label === label)?.value;
}

/**
 * Presses rotor keys and reports where each one left the reader.
 * @param trace - The trace
 * @param key - The rotor unit
 * @param presses - The keys
 * @returns The item under the cursor after each press, or null when refused
 */
function walk(trace: AbstractTrace, key: string, ...presses: Direction[]): unknown[] {
  return presses.map(press =>
    trace.moveToRotorFilter(key, press) ? textOf(trace).main.value : null);
}

/**
 * The rotor units a trace offers.
 * @param trace - The trace
 * @returns Their keys
 */
function units(trace: AbstractTrace): string[] {
  return trace.getRotorFilterUnits().map(unit => unit.key);
}

describe('following the edges of a directed graph and coming back', () => {
  const steps = (): AbstractTrace => entered({
    type: TraceType.DIRECTED_GRAPH,
    data: [
      { id: 'a', label: 'Start', inputs: [] },
      { id: 'b', label: 'Check', inputs: ['a'] },
      { id: 'c', label: 'Pack', inputs: ['b'] },
      { id: 'd', label: 'Refund', inputs: ['b'] },
      { id: 'e', label: 'End', inputs: ['c', 'd'] },
    ],
  });

  test('each Down is undone by one Up', () => {
    const trace = steps();
    expect(walk(trace, 'outputs', 'right', 'down', 'right', 'down')).toEqual(['Check', 'Pack', 'Refund', 'End']);
    expect(walk(trace, 'outputs', 'up', 'up', 'up', 'up')).toEqual(['Refund', 'Check', 'Start', null]);
  });

  test('each step says which edge it is and whose', () => {
    const trace = steps();
    expect(aside(trace, 'Output')).toBeUndefined();
    walk(trace, 'outputs', 'right', 'down', 'right');
    expect(aside(trace, 'Output')).toBe('2 of 2 from Check');
    expect(aside(trace, 'Order')).toBeUndefined();
  });

  test('looking at a node\'s inputs on the way keeps the way back', () => {
    const trace = steps();
    walk(trace, 'outputs', 'right', 'down', 'down');
    expect(textOf(trace).main.value).toBe('End');
    trace.setRotorFilterUnit('inputs');
    expect(walk(trace, 'inputs', 'left')).toEqual(['Refund']);
    expect(aside(trace, 'Input')).toBe('2 of 2 into End');
    expect(walk(trace, 'inputs', 'up', 'up', 'up')).toEqual(['End', 'Pack', 'Check']);
  });

  test('an arrow or another unit forgets the way back', () => {
    const trace = steps();
    walk(trace, 'outputs', 'right', 'down');
    trace.setRotorFilterUnit(null);
    expect(walk(trace, 'outputs', 'up')).toEqual([null]);
    walk(trace, 'outputs', 'right');
    trace.moveOnce('BACKWARD');
    expect(walk(trace, 'outputs', 'up')).toEqual([null]);
  });

  test('a loop back is followed when it is the only way on', () => {
    const trace = entered({
      type: TraceType.DIRECTED_GRAPH,
      data: [
        { id: 'a', label: 'Try', inputs: ['b'] },
        { id: 'b', label: 'Wait', inputs: ['a'] },
      ],
    });
    const start = textOf(trace).main.value;
    expect(walk(trace, 'outputs', 'right', 'down')[1]).toBe(start);
  });

  test('a line drawn once and declared each way does not lead back', () => {
    const trace = entered({
      type: TraceType.DIRECTED_GRAPH,
      data: [
        { id: 'a', inputs: ['b'], inputEdges: ['line'] },
        { id: 'b', inputs: ['a'], inputEdges: ['line'] },
      ],
    });
    expect(walk(trace, 'outputs', 'right', 'down')[1]).toBeNull();
  });

  test('Down on the other unit does not go back over the edge just followed', () => {
    const trace = steps();
    walk(trace, 'outputs', 'right');
    trace.setRotorFilterUnit('inputs');
    expect(walk(trace, 'inputs', 'down', 'up')).toEqual([null, 'Start']);
  });
});

describe('following the flows of a sankey and coming back', () => {
  const energy = (): AbstractTrace => entered({
    type: TraceType.SANKEY,
    data: [
      { source: 'Coal', target: 'Power', value: 50 },
      { source: 'Coal', target: 'Steel', value: 20 },
      { source: 'Gas', target: 'Power', value: 10 },
      { source: 'Power', target: 'Homes', value: 40 },
      { source: 'Power', target: 'Losses', value: 20 },
    ],
  });

  test('goes on along the flows of the node reached, and back one at a time', () => {
    const trace = energy();
    expect(walk(trace, 'outgoing', 'right', 'down', 'right')).toEqual(['Power', 'Homes', 'Losses']);
    expect(aside(trace, 'Outgoing flow')).toBe('2 of 2');
    expect(walk(trace, 'outgoing', 'up')).toEqual(['Power']);
    // Back on the step that first reached it, with the flow it took.
    expect(aside(trace, 'Outgoing flow')).toBe('1 of 2');
    expect(aside(trace, 'Along')).toContain('Coal');
    expect(walk(trace, 'outgoing', 'right', 'up')).toEqual(['Steel', 'Coal']);
    expect(aside(trace, 'Along')).toBeUndefined();
  });

  test('carrying on past the last flow can be undone', () => {
    const trace = entered({
      type: TraceType.SANKEY,
      data: [
        { source: 'A', target: 'B', value: 5 },
        { source: 'B', target: 'C', value: 3 },
        { source: 'B', target: 'D', value: 2 },
      ],
    });
    expect(walk(trace, 'outgoing', 'right', 'right', 'up', 'up')).toEqual(['B', 'C', 'B', 'A']);
  });
});

describe('crossing borders on a map and coming back', () => {
  const map = (): AbstractTrace => entered({
    type: TraceType.CHOROPLETH,
    data: [
      { x: 'West', y: 1, neighbors: ['Mid'] },
      { x: 'Mid', y: 2, neighbors: ['West', 'East', 'North'] },
      { x: 'East', y: 3, neighbors: ['Mid', 'Isle'] },
      { x: 'North', y: 4, neighbors: ['Mid'] },
      { x: 'Isle', y: 5, neighbors: ['East'] },
    ],
  });

  test('Down goes outwards, never straight back over the border just crossed', () => {
    const trace = map();
    expect(walk(trace, 'neighbours', 'right', 'down', 'down', 'down')).toEqual(['Mid', 'East', 'Isle', null]);
    expect(aside(trace, 'Border')).toBe('2 of 2 from East');
    expect(walk(trace, 'neighbours', 'up', 'up', 'up')).toEqual(['East', 'Mid', 'West']);
  });
});

describe('the tasks that overlap one another', () => {
  const plan = (points: [string, number, number][][]): AbstractTrace => entered({
    type: TraceType.GANTT,
    orientation: Orientation.HORIZONTAL,
    data: {
      unit: 'days',
      points: points.map(lane => lane.map(([x, start, end]) => ({ x, start, end }))),
    },
  });

  test('are stepped through in order of start, with how long they share', () => {
    const trace = plan([[['Design', 0, 10]], [['Test', 8, 20]], [['Build', 4, 12]], [['Ship', 20, 22]]]);
    expect(units(trace)).toContain('overlaps');
    expect(walk(trace, 'overlaps', 'right')).toEqual(['Build']);
    expect(aside(trace, 'Overlap')).toBe('1 of 2 with Design, 6 days shared');
    expect(walk(trace, 'overlaps', 'right', 'right')).toEqual(['Test', null]);
    expect(aside(trace, 'Overlap')).toBe('2 of 2 with Design, 2 days shared');
    expect(walk(trace, 'overlaps', 'down', 'up', 'up')).toEqual(['Build', 'Test', 'Design']);
  });

  test('are not offered where each task only follows the last', () => {
    expect(units(plan([[['A', 0, 5]], [['B', 5, 9]]]))).not.toContain('overlaps');
  });

  test('do not include a handover computed with float noise', () => {
    expect(units(plan([[['A', 0, 0.1 + 0.2]], [['B', 0.3, 1]]]))).not.toContain('overlaps');
  });

  test('include a milestone, which shares no time', () => {
    const trace = plan([[['Design', 0, 10]], [['Review', 0, 0]], [['Sign-off', 10, 10]]]);
    expect(units(trace)).toContain('overlaps');
    expect(walk(trace, 'overlaps', 'right', 'right')).toEqual(['Review', null]);
    expect(aside(trace, 'Overlap')).toBe('1 of 1 with Design');
  });

  test('leave out a task whose end cannot be read', () => {
    expect(units(plan([[['A', 0, Number.NaN]], [['B', 1, 9]]]))).not.toContain('overlaps');
  });
});

describe('the turning points of a line', () => {
  // Up to 10, down to 2, up to 12, down to 5, with a small wiggle on the way.
  const shape = [0, 2, 4, 6, 5.8, 8, 10, 8, 6, 4, 2, 4, 6, 8, 10, 12, 11, 10, 9, 8, 7, 6, 5];
  const line = (values: number[], layer: Partial<MaidrLayer> = {}): AbstractTrace => entered({
    type: TraceType.LINE,
    data: [values.map((y, x) => ({ x: x + 2000, y }))],
    ...layer,
  });

  test('are jumped between, saying which way and how far', () => {
    const trace = line(shape);
    trace.setRotorFilterUnit('turns');
    expect(walk(trace, 'turns', 'right')).toEqual([2006]);
    expect(aside(trace, 'Turning point')).toBe('peak, up 10 since 2000');
    expect(walk(trace, 'turns', 'right')).toEqual([2010]);
    expect(aside(trace, 'Turning point')).toBe('trough, down 8 since 2006');
    expect(walk(trace, 'turns', 'right', 'right', 'left')).toEqual([2015, null, 2010]);
  });

  test('name the reading left behind where the axis cannot write a difference', () => {
    const trace = line(shape, { axes: { y: { label: 'Kelvin', format: { function: 'return (value - 273) + " C"' } } } });
    trace.setRotorFilterUnit('turns');
    walk(trace, 'turns', 'right');
    expect(aside(trace, 'Turning point')).toBe('peak, up from -273 C at 2000');
  });

  test('are named only while the reader is looking for them', () => {
    const trace = line(shape);
    trace.moveToIndex(0, 6);
    expect(textOf(trace).asides).toBeUndefined();
  });

  test('are listed in the description of a chart with one line', () => {
    const stat = line(shape).description.stats.find(one => one.label === 'Turning points');
    expect(stat?.value).toBe('3: peak 10 at 2006; trough 2 at 2010; peak 12 at 2015');
  });

  test('are not offered on a short line, a straight one, or named levels', () => {
    expect(units(line(shape.slice(0, 19)))).not.toContain('turns');
    expect(units(line(Array.from({ length: 30 }, (_, i) => i)))).not.toContain('turns');
    expect(units(line([], {
      data: [shape.map((y, x) => ({ x, y, label: `Level ${y}` }))],
    }))).not.toContain('turns');
  });
});
