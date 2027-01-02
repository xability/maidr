import type { MaidrLayer, ScatterPoint } from '@type/grammar';
import { describe, expect, it } from '@jest/globals';
import { ScatterTrace } from '@model/scatter';
import { TraceType } from '@type/grammar';

/** A mark that points somewhere, such as an arrow of a wind map. */
function traceOf(data: ScatterPoint[]): ScatterTrace {
  const layer: MaidrLayer = {
    id: 'wind',
    type: TraceType.SCATTER,
    axes: { x: { label: 'East' }, y: { label: 'North' }, z: { label: 'Speed' } },
    data,
  };
  return new ScatterTrace(layer);
}

function asides(trace: ScatterTrace): unknown {
  const { state } = trace;
  return state.empty ? null : (state.text.asides ?? []).map(({ label, value }) => [label, value]);
}

describe('a scatter whose points have a direction', () => {
  it('announces the direction of the point it is on', () => {
    expect(asides(traceOf([{ x: 1, y: 1, z: 5, direction: 350 }, { x: 3, y: 2, z: 8, direction: 45.26 }])))
      .toEqual([['Direction', '350°']]);
  });

  it('announces a direction of zero', () => {
    expect(asides(traceOf([{ x: 1, y: 1, direction: 0 }]))).toEqual([['Direction', '0°']]);
  });

  it('announces none where none was given', () => {
    expect(asides(traceOf([{ x: 1, y: 1, z: 5 }]))).toEqual([]);
  });

  it('lists the directions in the description', () => {
    const table = traceOf([{ x: 1, y: 1, z: 5, direction: 350 }, { x: 3, y: 2, z: 8, direction: 45.26 }])
      .description
      .dataTable;

    expect(table?.headers).toContain('Direction');
    expect(table?.rows.map(row => row.at(-1))).toEqual(['350°', '45.3°']);
  });
});
