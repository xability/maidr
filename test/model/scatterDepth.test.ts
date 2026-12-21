import type { MaidrLayer, ScatterPoint } from '@type/grammar';
import { afterEach, expect, it } from '@jest/globals';
import { ScatterTrace } from '@model/scatter';
import { TraceType } from '@type/grammar';

const traces: ScatterTrace[] = [];

function create(data: ScatterPoint[], groups?: MaidrLayer['scatterGroups']): ScatterTrace {
  const layer: MaidrLayer = {
    type: TraceType.SCATTER,
    id: 'points',
    data,
    axes: {
      x: { label: 'X', min: 0, max: 10, tickStep: 5 },
      y: { label: 'Y', min: 0, max: 10, tickStep: 5 },
      z: { label: 'Depth' },
    },
    scatterGroups: groups,
  };
  const trace = new ScatterTrace(layer);
  traces.push(trace);
  trace.moveOnce('FORWARD');
  return trace;
}

afterEach(() => {
  traces.splice(0).forEach(trace => trace.dispose());
});

it('resolves depth and category in the same point order as speech, grid and table', () => {
  const trace = create([
    { x: 1, y: 3, z: 10, zGroup: 'Inlet', label: 'High' },
    { x: 1, y: 2, z: -10, zGroup: 'Bay', label: 'Low' },
    { x: 2, y: 2, z: 0, zGroup: 'Inlet', label: 'Middle' },
  ], { label: 'Team', levels: ['Bay', 'Inlet'] });
  expect(trace.state).toMatchObject({
    audio: { scatterDepth: true, scatterTimbre: [0, 1], zIntensity: [0, 1] },
    text: { asides: [{ label: 'Team', value: 'Bay, Inlet' }] },
  });
  expect(trace.description.dataTable).toMatchObject({
    headers: ['X', 'Y', 'Depth', 'Team', 'Name'],
    rows: [[1, 2, -10, 'Bay', 'Low'], [1, 3, 10, 'Inlet', 'High'], [2, 2, 0, 'Inlet', 'Middle']],
  });
  trace.moveToExtreme('DOWNWARD');
  expect(trace.state).toMatchObject({ audio: { panX: [0, 1], scatterTimbre: [0, 1], zIntensity: [0, 0.5] } });
  trace.setGridMode(true);
  expect(trace.state).toMatchObject({ audio: { scatterTimbre: [1, 0, 1], zIntensity: [1, 0, 0.5], panX: [0, 0, 1] } });
  expect(trace.enterGridCell()).toBe(true);
  expect(trace.state).toMatchObject({ audio: { scatterTimbre: 0, zIntensity: 0 } });
  trace.moveCellPointRight();
  expect(trace.state).toMatchObject({
    audio: { scatterTimbre: 1, zIntensity: 1 },
    text: { asides: [{ value: 'High' }, { label: 'Team', value: 'Inlet' }] },
  });
});

it('keeps string z categorical in point and intersection mode, including identical points', () => {
  const trace = create([{ x: 2, y: 0, z: '01' }, { x: 2, y: 0, z: '1' }]);
  expect(trace.state).toMatchObject({ audio: { scatterTimbre: [0, 1] } });
  expect(trace.state.audio).not.toHaveProperty('scatterDepth');
  trace.setIntersectionMode(true);
  expect(trace.state).toMatchObject({ audio: { scatterTimbre: 0 }, text: { asides: [{ value: '01' }] } });
  trace.setIntersectionMode(false);
  trace.setPointMode(true);
  expect(trace.state).toMatchObject({ audio: { scatterTimbre: 0 }, text: { asides: [{ value: '01' }] } });
});

it('ignores missing and non-finite measurements when resolving the depth range', () => {
  const trace = create([{ x: 1, y: 1, z: Infinity }, { x: 1, y: 2, z: -4 }, { x: 1, y: 3, z: 0 }, { x: 1, y: 4, z: 4 }]);
  expect(trace.state).toMatchObject({ audio: { scatterDepth: true, zIntensity: [0, 0, 0.5, 1] } });
  expect(create([{ x: 2, y: 3, z: 10 }]).state).toMatchObject({ audio: { zIntensity: [0] } });
  expect(create([{ x: 2, y: 3 }]).state.audio).not.toHaveProperty('scatterDepth');
});
