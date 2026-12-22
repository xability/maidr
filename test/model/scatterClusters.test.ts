/**
 * @jest-environment jsdom
 */
import type { ScatterTrace } from '@model/scatter';
import type { NotificationService } from '@service/notification';
import type { MaidrLayer, ScatterPoint } from '@type/grammar';
import type { NonEmptyTraceState } from '@type/state';
import { describe, expect, it, jest } from '@jest/globals';
import { Context } from '@model/context';
import { Figure } from '@model/plot';
import { RotorNavigationService } from '@service/rotor';
import { TextService } from '@service/text';
import { TraceType } from '@type/grammar';

/** A tight block of 5 by 4 points, `x` and `y` its lower left corner. */
function block(x: number, y: number, zGroup?: string): ScatterPoint[] {
  return Array.from({ length: 20 }, (_, i) => ({ x: x + i % 5, y: y + Math.floor(i / 5), ...(zGroup ? { zGroup } : {}) }));
}

/** Left to right: at the bottom, at the top, and in the middle. */
const DATA = [...block(0, 0), ...block(40, 90), ...block(90, 45), { x: 5, y: 60 }];

function layer(over: Partial<MaidrLayer> = {}): MaidrLayer {
  return {
    id: 'cloud',
    type: TraceType.SCATTER,
    axes: { x: { label: 'X' }, y: { label: 'Y' } },
    data: DATA,
    ...over,
  } as MaidrLayer;
}

interface Opened {
  context: Context;
  rotor: RotorNavigationService;
  trace: ScatterTrace;
  notify: jest.Mock;
  /** Turns the rotor to a mode, passing those between. */
  turnTo: (key: string) => string;
  state: () => NonEmptyTraceState;
  /** Which cluster the reader is on, counted from 1. */
  at: () => number | undefined;
}

function open(over?: Partial<MaidrLayer>): Opened {
  const context = new Context(new Figure({ id: 'f', subplots: [[{ layers: [layer(over)] }]] }));
  const notify = jest.fn();
  const rotor = new RotorNavigationService(
    context,
    { isOff: () => false, isTerse: () => false } as unknown as TextService,
    { notify } as unknown as NotificationService,
  );
  const trace = context.active as ScatterTrace;
  const state = (): NonEmptyTraceState => {
    const now = trace.state;
    if (now.empty) {
      throw new Error('expected a state');
    }
    return now;
  };
  return {
    context,
    rotor,
    trace,
    notify,
    turnTo: (key) => {
      let label = '';
      do {
        label = rotor.moveToNextRotorUnit();
      } while (rotor.getModeKey() !== key);
      return label;
    },
    state,
    at: () => state().text.cluster?.index,
  };
}

const CLUSTERS = 'filter:clusters';

describe('cluster navigation on a scatter plot', () => {
  it('says how many clusters there are as the rotor turns to them', () => {
    expect(open().turnTo(CLUSTERS)).toBe('3 clusters');
  });

  it('is not offered where the points do not fall into clusters', () => {
    const { rotor } = open({ data: block(0, 0) });
    expect(rotor.getModeLabels().labels.join()).not.toContain('cluster');
  });

  it.each([
    ['a volcano plot', { type: TraceType.VOLCANO }],
    ['an axis of names', { data: DATA.map(point => ({ ...point, xLabel: `at ${point.x}` })) }],
  ])('is not offered on %s', (_, over) => {
    expect(open(over as Partial<MaidrLayer>).rotor.getModeLabels().labels.join()).not.toContain('cluster');
  });

  it('finds clusters as a logarithmic axis draws them', () => {
    // Three even clumps along powers of ten; in value the first two are one
    // speck at the left end. A point at zero is not drawn at all.
    const data = [0, 40, 80].flatMap(corner =>
      block(corner, corner).map(point => ({ x: 10 ** (point.x / 10), y: point.y })));
    data.push({ x: 0, y: 50 });
    const x = { label: 'X', scale: 'log' } as const;
    const { trace, turnTo, rotor, state } = open({ data, axes: { x, y: { label: 'Y' } } });
    expect(turnTo(CLUSTERS)).toBe('3 clusters');
    rotor.moveRight();
    rotor.moveRight();
    expect(state().text.cluster?.where).toBe('middle');
    expect(trace.highlightedPointIndices).toHaveLength(20);
    expect(open({ data }).rotor.getModeLabels().labels.join()).not.toContain('3 clusters');
  });

  it('reads the cluster the reader is in first, then walks left to right', () => {
    const { rotor, turnTo, at, notify } = open();
    turnTo(CLUSTERS);
    rotor.moveRight();
    expect(at()).toBe(1);
    rotor.moveRight();
    expect(at()).toBe(2);
    rotor.moveRight();
    expect(at()).toBe(3);
    expect(rotor.moveRight()).toContain('No cluster');
    expect(notify).toHaveBeenCalledTimes(1);
    expect(at()).toBe(3);
  });

  it('walks every cluster by height with up and down', () => {
    const { rotor, turnTo, at } = open();
    turnTo(CLUSTERS);
    rotor.moveUp();
    expect(at()).toBe(1);
    rotor.moveUp();
    expect(at()).toBe(3);
    rotor.moveUp();
    expect(at()).toBe(2);
    expect(rotor.moveUp()).toContain('No cluster');
    rotor.moveDown();
    expect(at()).toBe(3);
  });

  it('gives the cluster to every modality', () => {
    const { rotor, turnTo, state, trace } = open();
    turnTo(CLUSTERS);
    rotor.moveRight();
    rotor.moveRight();
    const { text, audio, braille } = state();
    expect(text.cluster).toEqual({ index: 2, total: 3, size: 20, where: 'upper middle', hint: false });
    expect(text.range).toEqual({ min: 40, max: 44 });
    expect(text.crossRange).toEqual({ min: 90, max: 93 });
    expect(audio.freq.raw).toHaveLength(20);
    expect(audio.panX).toHaveLength(20);
    expect(trace.highlightedPointIndices).toHaveLength(20);
    expect([...trace.highlightedPointIndices].every(index => index >= 20 && index < 40)).toBe(true);
    if (braille.empty) {
      throw new Error('expected braille');
    }
    // Only this cluster's points, in the top row of the grid.
    const values = braille.values as number[][];
    expect(values.flat().reduce((sum, count) => sum + count, 0)).toBe(20);
    expect(values[4].reduce((sum, count) => sum + count, 0)).toBe(20);
    expect(braille).toMatchObject({ row: 4, col: 2 });
  });

  it('opens a cluster point by point and comes back to it', () => {
    const { rotor, turnTo, context, state, at } = open();
    turnTo(CLUSTERS);
    rotor.moveRight();
    rotor.moveRight();
    expect(context.enterGridCell()).toBe(true);
    expect(state().text).toMatchObject({ main: { value: 40 }, cross: { value: 90 }, pointInGroup: { index: 1, size: 20 } });
    context.moveCellPointRight();
    expect(state().text).toMatchObject({ main: { value: 40 }, cross: { value: 91 }, pointInGroup: { index: 2, size: 20 } });
    expect(state().audio.freq.raw).toBe(91);
    context.exitGridCell();
    expect(at()).toBe(2);
  });

  it('leaves the reader in the cluster when the rotor turns on', () => {
    const { rotor, turnTo, state } = open();
    turnTo(CLUSTERS);
    rotor.moveRight();
    rotor.moveRight();
    turnTo('grid');
    expect(state().text.gridPosition).toEqual({ row: 5, col: 3 });
    turnTo(CLUSTERS);
    rotor.moveRight();
    turnTo('point');
    expect(state().text.main.value).toBeGreaterThanOrEqual(40);
    expect(state().text.main.value).toBeLessThanOrEqual(44);
  });

  it('leaves the reader where they were when the rotor only passes the clusters', () => {
    const { rotor, turnTo, state } = open();
    rotor.moveRight();
    // Up to the cell of the point in no cluster.
    rotor.moveUp();
    rotor.moveUp();
    rotor.moveUp();
    const before = state().text.gridPosition;
    turnTo(CLUSTERS);
    turnTo('grid');
    expect(state().text.gridPosition).toEqual(before);
  });

  it('starts from the cluster nearest a point in none', () => {
    const { rotor, turnTo, trace, at } = open();
    turnTo('point');
    // Down to the stray point, above the first cluster but nearer the second.
    while (trace.highlightedPointIndices[0] !== 60) {
      expect(trace.movePointDown()).toBe(true);
    }
    turnTo(CLUSTERS);
    rotor.moveRight();
    expect(at()).toBe(2);
  });

  it('measures the nearest cluster of one group on the plot\'s own scale', () => {
    // On the group's own range the first cluster is nearer to the stray
    // point; on the plot, which the other group makes ten times as tall, the
    // second is.
    const data = [...block(0, 0, 'A'), ...block(100, 90, 'A'), { x: 60, y: 0, zGroup: 'A' }, { x: 50, y: 1000, zGroup: 'B' }];
    const { context, turnTo, rotor } = open({ data });
    context.stepTrace('UPWARD');
    const group = context.active as ScatterTrace;
    turnTo('point');
    while (group.highlightedPointIndices[0] !== 40) {
      expect(group.movePointRight()).toBe(true);
    }
    turnTo(CLUSTERS);
    rotor.moveRight();
    const state = group.state as NonEmptyTraceState;
    expect(state.text.cluster?.index).toBe(2);
  });

  it('goes to the first and last cluster, and plays through them', () => {
    const { turnTo, trace, at } = open();
    turnTo(CLUSTERS);
    trace.moveToExtreme('FORWARD');
    expect(at()).toBe(3);
    trace.moveToExtreme('UPWARD');
    expect(at()).toBe(2);
    trace.moveToExtreme('BACKWARD');
    expect(at()).toBe(1);
    expect(trace.isMovable('BACKWARD')).toBe(false);
    let steps = 0;
    while (trace.isMovable('FORWARD')) {
      trace.moveOnce('FORWARD');
      steps++;
    }
    expect(steps).toBe(2);
    expect(trace.moveOnce('FORWARD')).toBe(false);
  });

  it('goes to the cluster in the braille cell the reader routes to', () => {
    const { turnTo, trace, at } = open();
    turnTo(CLUSTERS);
    expect(trace.moveToIndex(4, 2)).toBe(true);
    expect(at()).toBe(2);
    expect(trace.moveToIndex(0, 4)).toBe(false);
    expect(at()).toBe(2);
  });

  it('has no highest point to jump to, and says why', () => {
    const { turnTo, trace } = open();
    turnTo(CLUSTERS);
    expect(trace.getExtremaTargets()).toEqual([]);
    expect(trace.noExtremaReason()).toContain('between clusters');
  });

  it('sounds a large cluster in no more notes than can be told apart', () => {
    const data = [0, 100].flatMap(corner => Array.from({ length: 400 }, (_, i) => ({ x: corner + i % 20, y: corner + Math.floor(i / 20), zGroup: 'A' })));
    const { turnTo, rotor, state, trace } = open({ data });
    turnTo(CLUSTERS);
    rotor.moveRight();
    const { audio } = state();
    expect(audio.freq.raw).toHaveLength(100);
    expect(audio.scatterTimbre).toHaveLength(100);
    expect(trace.highlightedPointIndices).toHaveLength(400);
  });

  it.each([
    [100, 100],
    [101, 100],
  ])('sounds %i points in %i notes, from the leftmost on', (size, notes) => {
    const data = [0, 100].flatMap(corner => Array.from({ length: size }, (_, i) => ({ x: corner + i % 10, y: corner + Math.floor(i / 10) })));
    const { turnTo, rotor, state } = open({ data });
    turnTo(CLUSTERS);
    rotor.moveRight();
    const { raw } = state().audio.freq;
    expect(raw).toHaveLength(notes);
    // The ten points at the lowest x come first, from the bottom up.
    expect((raw as number[]).slice(0, 3)).toEqual([0, 1, 2]);
  });
});

describe('clusters the chart declares', () => {
  /** Two groups on one spot, which nothing about their places tells apart. */
  function overlapping(first: Partial<ScatterPoint>, second: Partial<ScatterPoint>): ScatterPoint[] {
    return [...block(0, 0).map(p => ({ ...p, ...first })), ...block(2, 1).map(p => ({ ...p, ...second }))];
  }

  function read(over: Partial<MaidrLayer>): { label: string; text: NonNullable<NonEmptyTraceState['text']['cluster']>; asides: unknown } | null {
    const { rotor, turnTo, state } = open(over);
    if (!rotor.getModeLabels().labels.join().includes('cluster')) {
      return null;
    }
    const label = turnTo(CLUSTERS);
    rotor.moveRight();
    const { cluster, asides } = state().text;
    return cluster ? { label, text: cluster, asides } : null;
  }

  it('reads those a legend calls clusters, though they overlap', () => {
    const data = overlapping({ zGroup: '0' }, { zGroup: '1' });
    expect(read({ data, scatterGroups: { label: 'Species' } })).toBeNull();
    expect(read({ data, scatterGroups: { label: 'factor(km$cluster)' } })).toMatchObject({
      label: '2 clusters',
      text: { name: 'Cluster 0', index: 1, total: 2, size: 20 },
      asides: undefined,
    });
  });

  it('reads those whose own names say cluster, leaving out the noise', () => {
    const data = [...overlapping({ zGroup: 'Cluster 2' }, { zGroup: 'Cluster 1' }), { x: 50, y: 50, zGroup: 'Noise' }];
    expect(read({ data })).toMatchObject({ label: '2 clusters', text: { name: 'Cluster 2', index: 1 } });
    expect(open({ data }).trace.description.stats).toContainEqual({ label: 'Points in no cluster', value: 1 });
  });

  it('reads the numbers of a colour scale called clusters, but not a measurement', () => {
    const axes = (label: string): MaidrLayer['axes'] => ({ x: { label: 'X' }, y: { label: 'Y' }, z: { label } });
    const data = overlapping({ z: 0 }, { z: 1 });
    data.push({ x: 50, y: 50, z: -1 });
    expect(read({ data, axes: axes('cluster') })?.label).toBe('2 clusters');
    expect(read({ data, axes: axes('cluster size') })).toBeNull();
    expect(read({ data: data.map(p => ({ ...p, z: Number(p.z) + 0.5 })), axes: axes('cluster') })).toBeNull();
  });

  it('takes the clusters of the points over the legend, and says which groups each holds', () => {
    const data = overlapping({ cluster: 'Big spenders' }, { cluster: 'Savers' })
      .map((point, i) => ({ ...point, zGroup: i % 2 ? 'Women' : 'Men' }));
    expect(read({ data, scatterGroups: { label: 'Gender' } })).toMatchObject({
      text: { name: 'Big spenders', index: 1, total: 2 },
      asides: [{ label: 'Gender', value: 'Men (10), Women (10)' }],
    });
  });

  it('does not look for clusters inside one the chart declares', () => {
    const { context } = open({
      data: [...block(0, 0, 'A'), ...block(90, 90, 'A'), ...block(45, 45, 'B')],
      scatterGroups: { label: 'cluster' },
    });
    context.stepTrace('UPWARD');
    expect((context.active as ScatterTrace).getRotorFilterUnits()).toEqual([]);
  });

  it('says the name and then its place from the left', () => {
    const { rotor, turnTo, state } = open({ data: overlapping({ cluster: 7 }, { cluster: 'Savers' }) });
    turnTo(CLUSTERS);
    const text = new TextService({ notify: jest.fn() } as unknown as NotificationService);
    rotor.moveRight();
    expect(text.format(state())).toContain('Cluster 7, 1 of 2, ');
    rotor.moveRight();
    expect(text.format(state())).toContain('Savers, 2 of 2, ');
  });
});

describe('the clusters of a scatter plot in words', () => {
  it('lists them first in the description, with the points in none', () => {
    const { stats } = open().trace.description;
    expect(stats[0]).toEqual({
      label: 'Clusters',
      value: '1 lower left, 20 points; 2 upper middle, 20 points; 3 middle right, 20 points',
    });
    expect(stats[1]).toEqual({ label: 'Points in no cluster', value: 1 });
  });

  it('says nothing of clusters where there are none', () => {
    const labels = open({ data: block(0, 0) }).trace.description.stats.map(stat => stat.label);
    expect(labels.join()).not.toContain('luster');
  });

  it('names the group a cluster is made of', () => {
    const data = [...block(0, 0, 'A'), ...block(90, 90, 'B').map((point, i) => (i < 5 ? { ...point, zGroup: 'C' } : point))];
    const { turnTo, rotor, state } = open({ data, axes: { x: { label: 'X' }, y: { label: 'Y' }, z: { label: 'Kind' } } });
    turnTo(CLUSTERS);
    rotor.moveRight();
    expect(state().text.asides).toEqual([{ label: 'Kind', value: 'A' }]);
    rotor.moveRight();
    expect(state().text.asides).toEqual([{ label: 'Kind', value: 'mostly B (15 of 20)' }]);
  });

  it('lists the groups of a cluster none of them fills', () => {
    const kinds = ['B', 'B', 'C', 'C', 'C', 'D', 'E', 'F', 'B', 'B'];
    const data = [...block(0, 0, 'A'), ...block(90, 90).map((point, i) => ({ ...point, zGroup: kinds[i % 10] }))];
    const { turnTo, rotor, state } = open({ data });
    turnTo(CLUSTERS);
    rotor.moveRight();
    rotor.moveRight();
    expect(state().text.asides).toEqual([{ label: 'Group', value: 'B (8), C (6), D (2), and 2 more' }]);
  });

  it('reads the place and size, adding the ranges and the key in verbose mode', () => {
    const { turnTo, rotor, state } = open();
    turnTo(CLUSTERS);
    rotor.moveRight();
    const text = new TextService({ notify: jest.fn() } as unknown as NotificationService);
    text.toggle();
    const said: string[] = [];
    for (let mode = 0; mode < 3; mode++) {
      said.push(text.format(state()));
      text.toggle();
    }
    expect(said).toContain('Cluster 1 of 3, lower left, 20 points');
    expect(said.join('\n')).toContain('Cluster 1 of 3, lower left, 20 points, X is 0 through 4, Y is 0 through 3. Press');
    rotor.moveRight();
    expect(state().text.cluster?.hint).toBe(false);
  });
});
