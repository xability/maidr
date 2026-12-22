import type { NetworkTrace } from '@model/network';
import type { NetworkPoint } from '@type/grammar';
import type { NonEmptyTraceState, TextAside } from '@type/state';
import { describe, expect, jest, test } from '@jest/globals';
import { TraceFactory } from '@model/factory';
import { RotorNavigationService } from '@service/rotor';
import { TraceType } from '@type/grammar';

type Direction = 'left' | 'right' | 'up' | 'down';

/**
 * Links every pair of the given names.
 * @param names - The names
 * @returns One link per pair
 */
function clique(...names: string[]): NetworkPoint[] {
  return names.flatMap((source, at) =>
    names.slice(at + 1).map(target => ({ source, target })));
}

/**
 * One connected group in three clumps -- A's of five, B's of four, C's of
 * three -- held together by A1, which links to both of the others.
 */
const CLUMPS: NetworkPoint[] = [
  ...clique('A1', 'A2', 'A3', 'A4', 'A5'),
  ...clique('B1', 'B2', 'B3', 'B4'),
  ...clique('C1', 'C2', 'C3'),
  { source: 'A1', target: 'B1' },
  { source: 'A1', target: 'C1' },
];

/**
 * A trace that has been entered.
 * @param data - Its links
 * @returns The trace, on its first node
 */
function network(data: NetworkPoint[] = CLUMPS): NetworkTrace {
  const trace = TraceFactory.create({
    id: 'clusters',
    type: TraceType.NETWORK,
    title: 'Clumps',
    data,
  }) as NetworkTrace;
  trace.moveOnce('FORWARD');
  return trace;
}

/**
 * The trace's text state.
 * @param trace - The trace
 * @returns The text
 */
function textOf(trace: NetworkTrace): NonEmptyTraceState['text'] {
  const state = trace.state;
  if (state.empty) {
    throw new Error('Expected a non-empty trace state');
  }
  return state.text;
}

/**
 * Presses arrows on a rotor unit and reports the node after each.
 * @param trace - The trace
 * @param key - The unit
 * @param directions - The arrows
 * @returns The node each landed on, or null where it was refused
 */
function press(trace: NetworkTrace, key: string, ...directions: Direction[]): (string | null)[] {
  trace.setRotorFilterUnit(key);
  return directions.map(direction =>
    (trace.moveToRotorFilter(key, direction) ? String(textOf(trace).main.value) : null));
}

/**
 * One aside of the current announcement.
 * @param trace - The trace
 * @param label - Its label
 * @returns The aside, or undefined
 */
function aside(trace: NetworkTrace, label: string): TextAside | undefined {
  return textOf(trace).asides?.find(one => one.label === label);
}

/**
 * The rotor units a chart offers.
 * @param data - Its links
 * @returns Their keys
 */
function units(data: NetworkPoint[]): string[] {
  return network(data).getRotorFilterUnits().map(unit => unit.key);
}

describe('walking a network cluster by cluster', () => {
  test('up goes from clump to clump, on the hub of each', () => {
    expect(press(network(), 'clusters', 'up', 'up', 'up')).toEqual(['B1', 'C1', null]);
  });

  test('left and right stay inside the clump', () => {
    const trace = network();

    expect(press(trace, 'clusters', 'up', 'right', 'right', 'right', 'right'))
      .toEqual(['B1', 'B2', 'B3', 'B4', null]);
    expect(press(trace, 'clusters', 'left')).toEqual(['B3']);
  });

  test('coming back to a clump returns to the node the reader left', () => {
    expect(press(network(), 'clusters', 'right', 'up', 'down')).toEqual(['A2', 'B1', 'A2']);
  });

  test('and does so whatever took them out of it', () => {
    const trace = network();
    press(trace, 'clusters', 'right', 'right');
    trace.moveToExtreme('UPWARD');

    expect(press(trace, 'clusters', 'down', 'down')).toEqual(['B1', 'A3']);
  });

  test('leaving the Links unit ends its walk', () => {
    const trace = network();
    press(trace, 'links', 'right');
    trace.setRotorFilterUnit('clusters');

    expect(aside(trace, 'Link')).toBeUndefined();
  });

  test('each move says which clump it is in and where it leads, not every name', () => {
    const trace = network();
    trace.setRotorFilterUnit('clusters');

    expect(textOf(trace).asides).toEqual([
      expect.objectContaining({ label: 'Cluster', value: '1 of 3 around A1, 5 nodes' }),
      expect.objectContaining({ label: 'Linked clusters', value: 'B1, C1' }),
    ]);

    // Off the unit, the announcement is the one it always was.
    trace.setRotorFilterUnit(null);
    expect(textOf(trace).asides).toEqual([
      expect.objectContaining({ label: 'Linked to', value: 'A2, A3, A4 and 3 more' }),
    ]);
  });

  test('control with an arrow goes to the ends of the clump, and then refuses', () => {
    const trace = network();
    press(trace, 'clusters', 'up');

    expect(trace.moveToExtreme('FORWARD')).toBe(true);
    expect(textOf(trace).main.value).toBe('B4');
    expect(trace.moveToExtreme('FORWARD')).toBe(false);
    expect(trace.moveToExtreme('UPWARD')).toBe(true);
    expect(textOf(trace).main.value).toBe('C1');
  });

  test('a node linked to nobody is in no clump, and down leads back to the last', () => {
    const trace = network([...CLUMPS, { source: 'Ida', target: 'Ida' }]);
    trace.moveOnce('UPWARD');

    expect(textOf(trace).main.value).toBe('Ida');
    expect(press(trace, 'clusters', 'right', 'up', 'down')).toEqual([null, null, 'C1']);
  });

  test('clumps are walked across separate groups', () => {
    const trace = network([...CLUMPS, ...clique('Tim', 'Vint')]);

    expect(press(trace, 'clusters', 'up', 'up', 'up')).toEqual(['B1', 'C1', 'Tim']);
  });
});

describe('clusters are offered only where there are some', () => {
  test('on a chart that has them', () => {
    expect(units(CLUMPS)).toEqual(['links', 'clusters']);
  });

  test('not where the groups are all there is', () => {
    expect(units([...clique('a', 'b', 'c', 'd', 'e'), ...clique('p', 'q', 'r', 's', 't')]))
      .toEqual(['links']);
  });

  test('not on a chart linked all to all, nor on a star', () => {
    const star = ['b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].map(target => ({ source: 'a', target }));

    expect(units(clique('a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'))).toEqual(['links']);
    expect(units(star)).toEqual(['links']);
  });

  test('not where only chance or a lack of links parts it', () => {
    const names = Array.from({ length: 40 }, (_, at) => `n${at}`);
    const link = (a: number, b: number): NetworkPoint => ({ source: names[a], target: names[b] });
    const path = (n: number): NetworkPoint[] => names.slice(1, n).map((_, at) => link(at, at + 1));

    for (const n of [8, 12, 20, 40]) {
      expect(units(path(n))).toEqual(['links']);
      expect(units([...path(n), link(n - 1, 0)])).toEqual(['links']);
      // A binary tree: each node hangs from the one at half its number.
      expect(units(names.slice(1, n).map((_, at) => link(at + 1, at >> 1)))).toEqual(['links']);
    }
  });

  test('a node whose links weigh nothing is no clump of its own', () => {
    const trace = network([
      ...clique('A1', 'A2', 'A3', 'A4', 'A5').map(one => ({ ...one, weight: 1 })),
      ...clique('B1', 'B2', 'B3', 'B4', 'B5').map(one => ({ ...one, weight: 1 })),
      { source: 'A1', target: 'B1', weight: 1 },
      { source: 'A1', target: 'Z', weight: 0 },
    ]);

    expect(trace.description.stats.find(one => one.label === 'Clusters')?.value).toBe(2);
  });

  test('not on a chart short enough to walk', () => {
    expect(units([...clique('a', 'b', 'c'), ...clique('x', 'y', 'z'), { source: 'a', target: 'x' }]))
      .toEqual(['links']);
  });

  test('by weight, where every link has one', () => {
    const all = clique('a1', 'a2', 'a3', 'a4', 'b1', 'b2', 'b3', 'b4');
    const weighed = all.map(link =>
      ({ ...link, weight: String(link.source)[0] === String(link.target)[0] ? 9 : 1 }));

    expect(units(weighed)).toEqual(['links', 'clusters']);
    // One link of unknown weight, and the links are counted instead.
    expect(units([{ ...weighed[0], weight: undefined }, ...weighed.slice(1)])).toEqual(['links']);
  });

  test('not where a weight is negative', () => {
    const signed = CLUMPS.map((link, at) => ({ ...link, weight: at === 0 ? -1 : 1 }));

    expect(units(signed)).toEqual(['links']);
  });
});

describe('the overview names the clusters', () => {
  test('largest first, whichever group each is in', () => {
    const big = clique(...Array.from({ length: 7 }, (_, at) => `Z${at}`));
    const sizes = network([...CLUMPS, ...big]).description.stats.find(one => one.label === 'Cluster sizes, by leading node')?.value;

    expect(sizes).toBe('Z0 7, A1 5, B1 4, C1 3');
  });

  test('in the description, with the nodes that join them', () => {
    const { stats } = network().description;
    const stat = (label: string): unknown => stats.find(one => one.label === label)?.value;

    expect(stat('Clusters')).toBe(3);
    expect(stat('Cluster sizes, by leading node')).toBe('A1 5, B1 4, C1 3');
    expect(stat('Links to most other clusters')).toBe('A1 2, B1 1, C1 1');
  });

  test('and in the object list, as filters', () => {
    const list = network().getObjectList();

    expect(list?.filters.map(one => one.label)).toEqual(expect.arrayContaining([
      'Cluster around A1',
      'Cluster around B1',
      'Cluster around C1',
    ]));
    expect(list?.objects.filter(one => one.groups.includes('cluster-3')).map(one => one.label))
      .toEqual(['C1', 'C2', 'C3']);
  });
});

describe('following links and coming back', () => {
  test('down goes on from the node reached, and up retraces every step', () => {
    const trace = network();

    // A1's fifth link is to B1; on from B1 skips A1, just come from.
    expect(press(trace, 'links', 'left', 'left', 'down', 'right', 'up', 'up', 'up'))
      .toEqual(['C1', 'B1', 'B2', 'B3', 'B1', 'A1', null]);
  });

  test('back on an earlier walk, left and right carry on with it', () => {
    const trace = network();

    expect(press(trace, 'links', 'right', 'right', 'down', 'up', 'right'))
      .toEqual(['A2', 'A3', 'A2', 'A3', 'A4']);
    expect(aside(trace, 'Link')?.value).toBe('3 of 6 from A1');
  });

  test('down starts a walk where there is none, and up ends it there', () => {
    expect(press(network(), 'links', 'down', 'up', 'up')).toEqual(['A2', 'A1', null]);
  });

  test('a leaf leads nowhere further', () => {
    const chain = [{ source: 'a', target: 'b' }, { source: 'a', target: 'c' }];

    expect(press(network(chain), 'links', 'right', 'down')).toEqual(['b', null]);
  });

  test('an arrow off the walk forgets the way back', () => {
    const trace = network();
    press(trace, 'links', 'right', 'down');
    trace.moveOnce('FORWARD');

    expect(press(trace, 'links', 'up')).toEqual([null]);
  });

  test('each step says which link it is, and leaves the group unsaid', () => {
    const trace = network([...CLUMPS, ...clique('Tim', 'Vint')]);
    expect(aside(trace, 'Group')).toBeDefined();
    press(trace, 'links', 'right');

    expect(aside(trace, 'Link')).toEqual({
      label: 'Link',
      value: '1 of 6 from A1',
      terse: 'link 1 of 6 from A1',
    });
    expect(aside(trace, 'Group')).toBeUndefined();
  });
});

describe('the rotor sends up and down to a unit that answers them', () => {
  test('and says in the unit\'s own words when there is nowhere to go', () => {
    const trace = network();
    const notify = jest.fn();
    const rotor = new RotorNavigationService(
      { active: trace, setRotorEnabled: () => {} } as never,
      { isOff: () => false, isTerse: () => false } as never,
      { notify } as never,
    );
    while (rotor.getMode() !== 'Clusters') {
      rotor.moveToNextRotorUnit();
    }

    expect(rotor.moveUp()).toBeNull();
    expect(textOf(trace).main.value).toBe('B1');
    expect(rotor.moveDown()).toBeNull();
    expect(rotor.moveDown()).toBe('No previous cluster');
    expect(notify).toHaveBeenLastCalledWith('No previous cluster');
  });
});
