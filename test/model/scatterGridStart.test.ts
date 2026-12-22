/**
 * @jest-environment jsdom
 */
import type { Trace } from '@model/plot';
import type { ScatterTrace } from '@model/scatter';
import type { NotificationService } from '@service/notification';
import type { TextService } from '@service/text';
import type { MaidrLayer, ScatterPoint } from '@type/grammar';
import { describe, expect, it, jest } from '@jest/globals';
import { Context } from '@model/context';
import { Figure } from '@model/plot';
import { scatterGrid, startsInGrid } from '@model/scatterGrid';
import { RotorNavigationService } from '@service/rotor';
import { TraceType } from '@type/grammar';

const DATA: ScatterPoint[] = [
  { x: 0, y: 0, zGroup: 'A' },
  { x: 10, y: 50, zGroup: 'B' },
  { x: 4, y: 45, zGroup: 'A' },
  { x: 9, y: 2, zGroup: 'B' },
];

function layer(over: Partial<MaidrLayer> = {}): MaidrLayer {
  return {
    id: 'cloud',
    type: TraceType.SCATTER,
    axes: { x: { label: 'X' }, y: { label: 'Y' } },
    data: DATA,
    ...over,
  } as MaidrLayer;
}

const FIT = { id: 'fit', type: TraceType.LINE, axes: { x: { label: 'X' }, y: { label: 'Y' } }, data: [[{ x: 0, y: 1 }, { x: 5, y: 2 }, { x: 10, y: 3 }]] } as MaidrLayer;

function open(...layers: MaidrLayer[]): { context: Context; rotor: RotorNavigationService; trace: () => ScatterTrace } {
  const context = new Context(new Figure({ id: 'f', subplots: [[{ layers }]] }));
  const rotor = new RotorNavigationService(
    context,
    { isOff: () => false, isTerse: () => false } as unknown as TextService,
    { notify: jest.fn() } as unknown as NotificationService,
  );
  return { context, rotor, trace: () => context.active as ScatterTrace };
}

describe('the grid of a scatter whose axes describe none', () => {
  it('cuts the range of the points five by five', () => {
    expect(scatterGrid(layer())).toEqual({
      x: { min: 0, max: 10, step: 2 },
      y: { min: 0, max: 50, step: 10 },
    });
  });

  it('keeps every point in a cell', () => {
    const { trace } = open(layer({ data: [{ x: 0.17, y: -3.3 }, { x: 5.93, y: 7.1 }, { x: 1.1, y: 0 }] }));
    const state = trace().state;
    if (state.empty || state.braille.empty) {
      throw new Error('expected a braille grid');
    }
    expect((state.braille.values as number[][]).flat().reduce((sum, count) => sum + count, 0)).toBe(3);
  });

  it('keeps the grid the axes describe, and cuts the points where they do not', () => {
    const axis = { min: 0, max: 20, tickStep: 5 };
    expect(scatterGrid(layer({ axes: { x: axis, y: { ...axis, max: 60 } } }))).toEqual({
      x: { min: 0, max: 20, step: 5 },
      y: { min: 0, max: 60, step: 5 },
    });
    expect(scatterGrid(layer({ axes: { x: axis, y: { ...axis, tickStep: 0 } } }))?.x).toEqual({ min: 0, max: 10, step: 2 });
  });

  it('has none without a range, on named axes, or on a volcano plot', () => {
    expect(scatterGrid(layer({ data: [{ x: 1, y: 1 }, { x: 1, y: 2 }] }))).toBeNull();
    expect(scatterGrid(layer({ data: [] }))).toBeNull();
    expect(scatterGrid(layer({ data: [{ x: 1, y: 1 }] }))).toBeNull();
    expect(scatterGrid(layer({ data: [{ x: 1, y: 1, xLabel: 'Mon' }, { x: 2, y: 2 }] }))).toBeNull();
    expect(scatterGrid(layer({ type: TraceType.VOLCANO }))).toBeNull();
    expect(startsInGrid(FIT)).toBe(false);
  });

  it('cuts every category where the whole cloud is cut', () => {
    const { context } = open(layer());
    context.selectTrace(1);
    expect((context.active as Trace).layerLabel).toContain('A');
    expect((context.active as ScatterTrace).getGridDimensions()).toEqual({ rows: 5, cols: 5 });
    (context.active as ScatterTrace).moveToExtreme('UPWARD');
    // y 40 to 50 of the whole, though A itself stops at 45.
    expect(context.state).toMatchObject({ text: { crossRange: { min: 40, max: 50 } } });
  });
});

describe('starting a scatter in grid navigation', () => {
  it('does so before the first key, which enters the first cell', () => {
    const { context, rotor, trace } = open(layer());
    expect(rotor.getModeKey()).toBe('grid');
    expect(context.isRotorEnabled()).toBe(true);

    rotor.moveRight();
    expect(trace().getGridPosition()).toEqual({ row: 1, col: 1 });
    rotor.moveRight();
    expect(trace().getGridPosition()).toEqual({ row: 1, col: 2 });
  });

  it('enters at the leftmost point, not at a corner that may be empty', () => {
    const { context, rotor, trace } = open(layer({ data: [{ x: 0, y: 9 }, { x: 5, y: 5 }, { x: 9, y: 0 }] }), FIT);
    rotor.moveRight();
    expect(trace().getGridPosition()).toEqual({ row: 5, col: 1 });
    expect(trace().highlightedPointIndices).toEqual([0]);

    trace().resetToInitialEntry();
    trace().setGridDivision({ rows: 2, cols: 2 });
    expect(context.enterIfInitialEntry()).toBe(true);
    expect(trace().getGridPosition()).toEqual({ row: 2, col: 1 });
  });

  it('enters at the leftmost point that has both values and is in the grid', () => {
    const missing = [{ x: 0, y: Number.NaN }, { x: Number.NaN, y: 0 }, { x: 1, y: 9 }, { x: 5, y: 1 }];
    const derived = open(layer({ data: missing }));
    derived.rotor.moveRight();
    expect(derived.trace().highlightedPointIndices).toEqual([2]);

    const axis = { min: 1, max: 9, tickStep: 2 };
    const declared = open(layer({ data: missing, axes: { x: axis, y: axis } }));
    declared.rotor.moveRight();
    expect(declared.trace().highlightedPointIndices).toEqual([2]);
    declared.rotor.moveToPrevRotorUnit();
    expect(declared.trace().highlightedPointIndices).toEqual([2]);
  });

  it('turns to rows and columns at the point of the cell, and back to the cell', () => {
    const { rotor, trace } = open(layer());
    rotor.moveRight();
    for (let i = 0; i < 4; i++) {
      rotor.moveRight();
    }
    expect(trace().highlightedPointIndices).toEqual([3]);

    rotor.moveToPrevRotorUnit();
    expect(rotor.getModeKey()).toBe('data');
    expect(trace().highlightedPointIndices).toEqual([3]);

    rotor.moveToNextRotorUnit();
    expect(trace().getGridPosition()).toEqual({ row: 1, col: 5 });
  });

  it('keeps the cell from one category to the next', () => {
    const { context, rotor, trace } = open(layer());
    rotor.moveRight();
    rotor.moveUp();
    rotor.moveRight();
    rotor.resetToStartingMode();
    context.stepTrace('UPWARD');
    expect(rotor.getModeKey()).toBe('grid');
    expect(trace().getGridPosition()).toEqual({ row: 2, col: 2 });
  });

  it('follows the reader who left the grid onto the other layers', () => {
    const { context, rotor } = open(layer());
    rotor.moveRight();
    rotor.moveToPrevRotorUnit();
    rotor.resetToStartingMode();
    context.stepTrace('UPWARD');
    expect(rotor.getModeKey()).toBe('data');

    rotor.enterGridMode();
    rotor.resetToStartingMode();
    context.stepTrace('DOWNWARD');
    expect(rotor.getModeKey()).toBe('grid');
  });

  it('carries the x of the cell to a line, and the line\'s back to a cell', () => {
    const { context, rotor, trace } = open(layer({ data: [{ x: 0, y: 0 }, { x: 5, y: 1 }, { x: 10, y: 50 }] }), FIT);
    rotor.moveRight();
    rotor.moveRight();
    rotor.moveRight();
    rotor.resetToStartingMode();
    context.stepTrace('UPWARD');
    expect(rotor.getModeKey()).toBe('data');
    expect((context.active as Trace).getCurrentXValue()).toBe(5);
    context.moveOnce('FORWARD');
    rotor.resetToStartingMode();
    context.stepTrace('DOWNWARD');
    expect(rotor.getModeKey()).toBe('grid');
    expect(trace().getGridPosition()).toEqual({ row: 5, col: 5 });
  });

  it('reads the exact point a host sends the reader to', () => {
    const { context, rotor, trace } = open(layer());
    expect(context.navigateTo({ layerId: 'cloud', pointIndex: 2 })).toBe(true);
    expect(rotor.getModeKey()).toBe('data');
    expect(trace().highlightedPointIndices).toEqual([2]);
  });

  it('leaves a diagram that names its own type at its named points, with the grid on the rotor', () => {
    const { rotor, trace } = open(layer({ typeLabel: 'Quadrant Chart' }));
    expect(rotor.getModeKey()).toBe('data');
    expect(trace().supportsGridMode()).toBe(true);
  });

  it('keeps a reader in the grid when they leave a group out', () => {
    for (const typeLabel of [undefined, 'Quadrant Chart']) {
      const { context, rotor } = open(layer({ typeLabel }));
      rotor.moveRight();
      rotor.enterGridMode();
      rotor.resetToStartingMode();
      expect(context.filterScatter(['A'], () => {})).toBe(true);
      expect(rotor.getModeKey()).toBe('grid');
      expect(context.filterScatter([], () => {})).toBe(true);
      expect(rotor.getModeKey()).toBe('grid');
    }
  });

  it('leaves a volcano plot in its own mode', () => {
    const axis = { min: 0, max: 50, tickStep: 10 };
    const { rotor } = open(layer({ type: TraceType.VOLCANO, axes: { x: axis, y: axis } }));
    expect(rotor.getModeKey()).toBe('data');
  });
});
