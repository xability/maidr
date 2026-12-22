import type { Context } from '@model/context';
import type { NotificationService } from '@service/notification';
import type { TextService } from '@service/text';
import type { HeatmapData, MaidrLayer } from '@type/grammar';
import type { TextState, TraceState } from '@type/state';
import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { Heatmap } from '@model/heatmap';
import { RotorNavigationService } from '@service/rotor';
import { TraceType } from '@type/grammar';
import { clusterRuns, heatmapClusters } from '@util/clusters';

/**
 * A 4 by 5 grid, top row first: rows r1 to r4, columns c1 to c5. Its rows
 * fall in clusters A (r1, r2) and B (r3, r4), its columns in 1 (c1, c2),
 * none (c3) and 2 (c4, c5).
 */
const CLUSTERED: Partial<HeatmapData> = {
  xClusters: ['1', '1', null, '2', '2'],
  yClusters: ['A', 'A', 'B', 'B'],
};

function heatmap(extra: Partial<HeatmapData> = {}): Heatmap {
  const layer: MaidrLayer = {
    id: 'clustered',
    type: TraceType.HEATMAP,
    axes: { x: { label: 'Sample' }, y: { label: 'Gene' }, z: { label: 'Level' } },
    data: {
      x: ['c1', 'c2', 'c3', 'c4', 'c5'],
      y: ['r1', 'r2', 'r3', 'r4'],
      points: [0, 1, 2, 3].map(r => [0, 1, 2, 3, 4].map(c => r * 5 + c)),
      ...extra,
    },
  };
  return new Heatmap(layer);
}

function textOf(trace: Heatmap): TextState {
  const state = trace.state as TraceState;
  if (state.empty) {
    throw new Error('the trace has no state');
  }
  return state.text;
}

/** The cell the cursor is on, as `column,row`. */
function cellOf(trace: Heatmap): string {
  const { main, cross } = textOf(trace);
  return `${String(main.value)},${String(cross?.value)}`;
}

function stat(trace: Heatmap, label: string): unknown {
  return trace.description.stats.find(entry => entry.label === label)?.value;
}

let warn: jest.SpiedFunction<typeof console.warn>;
beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  warn.mockRestore();
});

describe('heatmapClusters', () => {
  test('reads a list in the order of the labels', () => {
    expect(heatmapClusters(['A', 2, null, ' '], ['a', 'b', 'c', 'd'], 'xClusters'))
      .toEqual(['A', '2', null, null]);
  });

  test('reads an object by label, whatever its order', () => {
    expect(heatmapClusters({ c: 'B', a: 'A' }, ['a', 'b', 'c'], 'xClusters'))
      .toEqual(['A', null, 'B']);
  });

  test('finds a numeric label by its text', () => {
    expect(heatmapClusters({ 1: 'A', 2.5: 'B' }, [2.5, 1], 'yClusters')).toEqual(['B', 'A']);
  });

  test('takes no name from the object prototype', () => {
    expect(heatmapClusters({ a: 'A' }, ['a', 'constructor'], 'xClusters')).toEqual(['A', null]);
  });

  test.each<[string, any]>([
    ['a list of another length', ['A']],
    ['an object naming no label', { z: 'A' }],
    ['a string', 'AB'],
  ])('ignores %s with a warning', (_case, clusters) => {
    expect(heatmapClusters(clusters, ['a', 'b'], 'xClusters')).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('xClusters ignored'));
  });

  test('keeps a name given in two places as two runs', () => {
    expect(clusterRuns(['A', 'A', 'B', null, 'A'])).toEqual([
      { name: 'A', start: 0, end: 1 },
      { name: 'B', start: 2, end: 2 },
      { name: 'A', start: 4, end: 4 },
    ]);
  });
});

describe('a clustered heatmap', () => {
  test('names the cluster of the column and of the row at each cell', () => {
    const trace = heatmap(CLUSTERED);
    // Model row 0 is the bottom row, r4.
    trace.moveToIndex(0, 0);
    expect(textOf(trace).asides).toEqual([
      { label: 'Column cluster', value: '1', terse: 'column 1' },
      { label: 'Row cluster', value: 'B', terse: 'row B' },
    ]);
    trace.moveToIndex(3, 2);
    expect(textOf(trace).asides).toEqual([
      { label: 'Row cluster', value: 'A', terse: 'row A' },
    ]);
  });

  test('lists its clusters with their sizes, rows top first', () => {
    const trace = heatmap(CLUSTERED);
    expect(stat(trace, 'Row clusters')).toBe('A (2), B (2)');
    expect(stat(trace, 'Column clusters')).toBe('1 (2), 2 (2)');
  });

  test('says nothing new without clusters', () => {
    const trace = heatmap();
    trace.moveToIndex(0, 0);
    expect(textOf(trace)).not.toHaveProperty('asides');
    expect(stat(trace, 'Row clusters')).toBeUndefined();
    expect(trace.getRotorFilterUnits()).toEqual([]);
  });

  test('offers no cluster navigation where one cluster covers the side', () => {
    expect(heatmap({ yClusters: ['A', 'A', 'A', 'A'] }).getRotorFilterUnits()).toEqual([]);
  });

  test('leaves the producer\'s lists as they were', () => {
    const yClusters = ['A', 'A', 'B', 'B'];
    heatmap({ yClusters }).dispose();
    expect(yClusters).toEqual(['A', 'A', 'B', 'B']);
  });
});

describe('cluster navigation', () => {
  function rotorOn(trace: Heatmap): { rotor: RotorNavigationService; notify: jest.Mock } {
    const notify = jest.fn();
    const rotor = new RotorNavigationService(
      { active: trace, setRotorEnabled: jest.fn() } as unknown as Context,
      { isOff: () => false, isTerse: () => true } as unknown as TextService,
      { notify } as unknown as NotificationService,
    );
    while (rotor.getModeKey() !== 'filter:clusters') {
      rotor.moveToNextRotorUnit();
    }
    return { rotor, notify };
  }

  test('jumps to the first column of the next and of the previous cluster', () => {
    const trace = heatmap(CLUSTERED);
    trace.moveToIndex(0, 1);
    const { rotor, notify } = rotorOn(trace);
    expect(rotor.moveRight()).toBeNull();
    expect(cellOf(trace)).toBe('c4,r4');
    expect(rotor.moveRight()).toBe('No cluster found on the right');
    expect(notify).toHaveBeenCalledTimes(1);
    expect(rotor.moveLeft()).toBeNull();
    expect(cellOf(trace)).toBe('c1,r4');
  });

  test('jumps either way from a column in no cluster', () => {
    const trace = heatmap(CLUSTERED);
    trace.moveToIndex(0, 2);
    const { rotor } = rotorOn(trace);
    expect(rotor.moveRight()).toBeNull();
    expect(cellOf(trace)).toBe('c4,r4');
    trace.moveToIndex(0, 2);
    expect(rotor.moveLeft()).toBeNull();
    expect(cellOf(trace)).toBe('c1,r4');
  });

  test('jumps to the top row of the cluster above and below', () => {
    const trace = heatmap(CLUSTERED);
    trace.moveToIndex(0, 0);
    const { rotor } = rotorOn(trace);
    expect(rotor.moveUp()).toBeNull();
    expect(cellOf(trace)).toBe('c1,r1');
    expect(rotor.moveUp()).toBe('No cluster found above');
    expect(rotor.moveDown()).toBeNull();
    expect(cellOf(trace)).toBe('c1,r3');
    expect(rotor.moveDown()).toBe('No cluster found below');
  });
});
