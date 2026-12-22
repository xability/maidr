import type { MaidrLayer } from '@type/grammar';
import { describe, expect, test } from '@jest/globals';
import { Context } from '@model/context';
import { Figure } from '@model/plot';
import { ScatterTrace } from '@model/scatter';
import { TraceType } from '@type/grammar';

/** Twelve points in two categories over a 0 to 12 square the axes cut into 4 by 4. */
function layer(overrides: Partial<MaidrLayer> = {}): MaidrLayer {
  return {
    id: 'cloud',
    type: TraceType.SCATTER,
    axes: {
      x: { label: 'X', min: 0, max: 12, tickStep: 3 },
      y: { label: 'Y', min: 0, max: 12, tickStep: 3 },
      z: { label: 'Team' },
    },
    data: Array.from({ length: 12 }, (_, i) => ({ x: i + 0.5, y: i + 0.5, z: i % 2 ? 'odd' : 'even' })),
    ...overrides,
  } as MaidrLayer;
}

function braille(trace: ScatterTrace): number[][] {
  const state = trace.state;
  if (state.empty || state.braille.empty) {
    throw new Error('expected a braille grid');
  }
  return state.braille.values as number[][];
}

describe('setGridDivision', () => {
  test('cuts the axes evenly into the rows and columns asked for', () => {
    const trace = new ScatterTrace(layer());
    trace.setGridDivision({ rows: 2, cols: 3 });
    trace.setGridMode(true);

    expect(trace.getGridDimensions()).toEqual({ rows: 2, cols: 3 });
    expect(braille(trace)).toEqual([[4, 2, 0], [0, 2, 4]]);
  });

  test('recounts the braille of a grid already read', () => {
    const trace = new ScatterTrace(layer());
    trace.setGridMode(true);
    expect(braille(trace)).toHaveLength(4);

    trace.setGridDivision({ rows: 1, cols: 1 });

    expect(braille(trace)).toEqual([[12]]);
  });

  test('keeps the reader in the part of the plot they were in', () => {
    const trace = new ScatterTrace(layer());
    trace.setGridMode(true);
    trace.moveGridUp(); // enters the grid's first cell
    trace.moveGridUp();
    trace.moveGridUp();
    trace.moveGridRight();
    expect(trace.getGridPosition()).toEqual({ row: 3, col: 2 }); // y 6 to 9, x 3 to 6

    trace.setGridDivision({ rows: 2, cols: 12 });

    expect(trace.getGridPosition()).toEqual({ row: 2, col: 5 }); // around y 7.5, x 4.5
  });

  test('puts the chart\'s own division back for null', () => {
    const trace = new ScatterTrace(layer());
    trace.setGridDivision({ rows: 9, cols: 9 });
    trace.setGridDivision(null);

    expect(trace.getChosenGrid()).toBeNull();
    expect(trace.getGridDimensions()).toEqual({ rows: 4, cols: 4 });
  });

  test('holds for every category of the cloud, whichever one it is set on', () => {
    const figure = new Figure({ id: 'f', subplots: [[{ layers: [layer()] }]] });
    const traces = figure.activeSubplot.traces.flat() as ScatterTrace[];
    expect(traces).toHaveLength(3);
    traces[0].setGridMode(true);
    traces[0].setGridMode(false);

    traces[1].setGridDivision({ rows: 2, cols: 2 });

    traces.forEach((trace) => {
      trace.setGridMode(true);
      expect(braille(trace)).toHaveLength(2);
    });
    expect(braille(traces[2])).toEqual([[3, 0], [0, 3]]);
  });

  test('keeps every point on an axis a few thousandths long', () => {
    const trace = new ScatterTrace(layer({
      axes: {
        x: { label: 'X', min: 0, max: 0.0012, tickStep: 0.0004 },
        y: { label: 'Y', min: 0, max: 0.0012, tickStep: 0.0004 },
      },
      data: Array.from({ length: 12 }, (_, i) => ({ x: (i + 0.5) / 10_000, y: (i + 0.5) / 10_000 })),
    }));
    trace.setGridMode(true);
    expect(braille(trace)).toEqual([[4, 0, 0], [0, 4, 0], [0, 0, 4]]);

    trace.setGridDivision({ rows: 1, cols: 6 });

    expect(braille(trace)).toEqual([[2, 2, 2, 2, 2, 2]]);
  });
});

describe('a figure rebuilt under the reader', () => {
  const build = (): Figure => new Figure({ id: 'f', subplots: [[{ layers: [layer()] }]] });

  test('keeps the grid size through a live data update', () => {
    const context = new Context(build());
    (context.active as ScatterTrace).setGridDivision({ rows: 6, cols: 7 });

    context.replaceFigure(build);

    expect((context.active as ScatterTrace).getGridDimensions()).toEqual({ rows: 6, cols: 7 });
  });

  test('hands the grid size to the context built when the reader returns', () => {
    const left = new Context(build());
    (left.active as ScatterTrace).setGridDivision({ rows: 6, cols: 7 });
    const back = new Context(build());

    back.restoreGridDivisions(left.captureGridDivisions());

    expect((back.active as ScatterTrace).getGridDimensions()).toEqual({ rows: 6, cols: 7 });
  });
});
