/**
 * @jest-environment jsdom
 */
import type { MaidrLayer, ScatterPoint } from '@type/grammar';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { Context } from '@model/context';
import { Figure } from '@model/plot';
import { ScatterTrace } from '@model/scatter';
import { Scope } from '@type/event';
import { TraceType } from '@type/grammar';

const data: ScatterPoint[] = [
  { x: 1, y: 2, label: 'Later', z: 40 },
  { x: 1, y: 1, label: 'First', z: 10 },
  { x: 1, y: 1, label: 'Second', z: 20 },
  { x: 1, y: 3, label: 'Last', z: 60 },
  { x: 6, y: 1, label: 'Outside' },
];

function layer(grid = false): MaidrLayer {
  const ticks = grid ? { min: 0, max: 10, tickStep: 5 } : {};
  return {
    id: 'points',
    type: TraceType.SCATTER,
    axes: { x: { label: 'X', ...ticks }, y: { label: 'Y', ...ticks }, z: { label: 'Depth' } },
    data,
  };
}

function figure(): Figure {
  return new Figure({ id: 'plot', subplots: [[{ layers: [layer()] }]] });
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('inspecting a scatter group', () => {
  it('opens a column without grid metadata and leaves its cursor in place', () => {
    const context = new Context(figure());
    context.setStartsInGrid(false);
    const trace = context.active as ScatterTrace;
    context.moveOnce('FORWARD');
    const group = trace.highlightedPointIndices;
    expect(group).toEqual([1, 2, 0, 3]);

    expect(context.enterGridCell()).toBe(true);
    expect(context.scope).toBe(Scope.GRID_CELL);
    expect(trace.highlightedPointIndices).toEqual([1]);
    context.moveCellPointRight();
    expect(trace.highlightedPointIndices).toEqual([2]);
    expect(context.state).toMatchObject({
      text: { asides: [{ value: 'Second' }], z: { value: 20 } },
      audio: { freq: { raw: 1 }, panning: { x: 0, cols: 2 }, zIntensity: 0.2 },
    });
    context.exitGridCell();

    expect(context.scope).toBe(Scope.TRACE);
    expect(trace.highlightedPointIndices).toEqual(group);
    context.moveOnce('FORWARD');
    expect(trace.highlightedPointIndices).toEqual([4]);
    expect(context.enterGridCell()).toBe(false);
    trace.dispose();
  });

  it('walks a row in increasing x with row pitch, and returns to that y', () => {
    const context = new Context(figure());
    context.setStartsInGrid(false);
    const trace = context.active as ScatterTrace;
    context.moveToExtreme('DOWNWARD');
    expect(trace.highlightedPointIndices).toEqual([1, 2, 4]);

    expect(context.enterGridCell()).toBe(true);
    context.moveToExtreme('FORWARD');
    expect(trace.highlightedPointIndices).toEqual([4]);
    expect(context.state).toMatchObject({
      text: { main: { value: 1 }, mainAxis: 'y', cross: { value: 6 }, crossAxis: 'x' },
      audio: { freq: { raw: 6, min: 1, max: 6 } },
    });
    context.exitGridCell();

    expect(trace.highlightedPointIndices).toEqual([1, 2, 4]);
    context.moveOnce('UPWARD');
    expect(trace.highlightedPointIndices).toEqual([0]);
    trace.dispose();
  });

  it('visits coincident marks separately with matching SVG and data indices, keeping braille on the cell', () => {
    document.body.innerHTML = `<svg>${data.map((_, i) => `<circle class="pt" data-id="${i}" cx="1" cy="1" r="1"/>`).join('')}</svg>`;
    const trace = new ScatterTrace({ ...layer(true), selectors: 'circle.pt' });
    trace.setGridMode(true);
    const update = jest.fn();
    trace.addObserver({ update });

    expect(trace.enterGridCell()).toBe(true);
    expect(trace.getCellPointCount()).toBe(4);
    expect(trace.isInitialEntry).toBe(false);
    for (const [offset, index] of [1, 2, 0, 3].entries()) {
      if (offset) {
        expect(trace.moveOnce('FORWARD')).toBe(true);
      }
      expect(update).toHaveBeenCalledTimes(offset + 1);
      expect(trace.highlightedPointIndices).toEqual([index]);
      const state = trace.state;
      if (state.empty || state.highlight.empty || !Array.isArray(state.highlight.elements)) {
        throw new Error('Missing SVG point');
      }
      expect(state.highlight.elements.map(el => el.getAttribute('data-id'))).toEqual([String(index)]);
      expect(state.braille).toMatchObject({ row: 0, col: 0, values: [[4, 1], [0, 0]] });
      expect(state.autoplay.FORWARD).toBe(4);
      expect(state.audio.freq.raw).toBe(data[index].y);
      expect(state.text).toMatchObject({ asides: [{ value: data[index].label }], z: { value: data[index].z } });
    }

    expect(trace.moveCellPointRight()).toBe(false);
    expect(trace.highlightedPointIndices).toEqual([3]);
    trace.moveCellPointLeft();
    expect(trace.highlightedPointIndices).toEqual([0]);
    trace.exitGridCell();
    expect(trace.highlightedPointIndices).toEqual([0, 1, 2, 3]);
    trace.dispose();
  });

  it('returns the keyboard to the chart if live data replaces an open group', () => {
    const context = new Context(figure());
    context.setStartsInGrid(false);
    context.moveOnce('FORWARD');
    expect(context.enterGridCell()).toBe(true);

    context.replaceFigure(figure);

    expect(context.scope).toBe(Scope.TRACE);
    context.moveOnce('FORWARD');
    expect((context.active as ScatterTrace).highlightedPointIndices).toEqual([4]);
    context.active.dispose();
  });
});

it('pans by distinct x within the cell, unaffected by other rows', () => {
  const trace = new ScatterTrace({
    ...layer(true),
    data: [{ x: 1, y: 1 }, { x: 1.5, y: 8 }, { x: 2, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 2 }],
  });
  trace.setGridMode(true);
  trace.enterGridCell();

  for (const x of [0, 1, 1, 2]) {
    expect(trace.state).toMatchObject({ audio: { panning: { x, cols: 3 } } });
    if (trace.isMovable('FORWARD')) {
      trace.moveCellPointRight();
    }
  }
  trace.dispose();
});

it('does not offer the underlying column while the rotor owns navigation', () => {
  const trace = new ScatterTrace(layer());
  trace.moveOnce('FORWARD');
  trace.setPointMode(true);
  expect(trace.enterGridCell()).toBe(false);
  trace.setPointMode(false);
  trace.setIntersectionMode(true);
  expect(trace.enterGridCell()).toBe(false);
  trace.setIntersectionMode(false);
  trace.setRotorFilterUnit('significant');
  expect(trace.enterGridCell()).toBe(false);
  trace.setRotorFilterUnit(null);
  expect(trace.enterGridCell()).toBe(true);
  trace.dispose();
});
