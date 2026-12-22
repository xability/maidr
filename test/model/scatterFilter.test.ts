/**
 * @jest-environment jsdom
 */
import type { ScatterTrace } from '@model/scatter';
import type { MaidrLayer, ScatterPoint } from '@type/grammar';
import type { LayerSwitchTraceState } from '@type/state';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { Context } from '@model/context';
import { Figure } from '@model/plot';
import { isAppendedPointFocused } from '@service/liveData';
import { TraceType } from '@type/grammar';

const data: ScatterPoint[] = [
  { x: 8, y: 8, z: 'B' },
  { x: 2, y: 2, z: 'C' },
  { x: 4, y: 4, z: 'A' },
  { x: 5, y: 5, z: 'B' },
];
const cloud: MaidrLayer = {
  id: 'cloud',
  type: TraceType.SCATTER,
  axes: { x: { label: 'X' }, y: { label: 'Y' }, z: { label: 'Species' } },
  scatterGroups: { levels: ['A', 'B', 'C', 'Unseen'] },
  selectors: '#marks circle',
  data,
};
const fit: MaidrLayer = { id: 'fit', type: TraceType.LINE, name: 'Fit', data: [[{ x: 2, y: 3 }, { x: 4, y: 5 }]] };

const open: { dispose: () => void }[] = [];
function read(...layers: MaidrLayer[]): { figure: Figure; context: Context } {
  document.body.innerHTML = `<svg id="marks">${data.map(({ x, y }) => `<circle cx="${x}" cy="${y}" r="1"/>`).join('')}</svg>`;
  const figure = new Figure({ id: 'chart', subplots: [[{ layers }]] });
  const context = new Context(figure);
  open.push(context, figure);
  return { figure, context };
}
function names(figure: Figure): string[] {
  return figure.activeSubplot.traces.flat().map(trace => trace.layerLabel);
}
const active = (context: Context): ScatterTrace => context.active as ScatterTrace;
function ignore(): void {}

afterEach(() => {
  open.splice(0).forEach(item => item.dispose());
  document.body.replaceChildren();
});

describe('choosing the categories of a scatter plot', () => {
  it('offers the observed categories in legend order, all included', () => {
    const { context } = read(cloud);
    expect(context.getScatterFilter()).toEqual({
      label: 'Species',
      levels: ['A', 'B', 'C'].map(name => ({ name, included: true })),
    });
  });

  it('reads only the kept points and layers, and brings the rest back', () => {
    const { figure, context } = read(cloud, fit);
    expect(context.filterScatter(['B'], ignore)).toBe(true);
    expect(names(figure)).toEqual(['2 of 3 Species groups', 'Species: A', 'Species: C', 'Fit']);
    expect(active(context).description.dataTable.rows).toEqual([[2, 2, 'C'], [4, 4, 'A']]);
    expect(context.getScatterFilter()?.levels.map(level => level.included)).toEqual([true, false, true]);

    // The layers after the scatter still know which of the producer's they are.
    context.selectTrace(3);
    expect(figure.activeSubplot.activeSourceLayerIndex).toBe(1);
    expect(context.getScatterFilter()).toBeNull();

    context.selectTrace(0);
    expect(context.filterScatter([], ignore)).toBe(true);
    expect(names(figure)).toEqual(['All Species groups', 'Species: A', 'Species: B', 'Species: C', 'Fit']);
    expect(active(context).description.dataTable.rows).toHaveLength(4);
  });

  it('never leaves out every category', () => {
    const { figure, context } = read(cloud);
    const before = context.active;
    expect(context.filterScatter(['A', 'B', 'C'], ignore)).toBe(false);
    expect(context.active).toBe(before);
    expect(names(figure)).toHaveLength(4);
  });

  it('offers one layer for one category, and the others again after it', () => {
    const { figure, context } = read(cloud);
    context.filterScatter(['A', 'C'], ignore);
    expect(names(figure)).toEqual(['Species: B']);
    context.filterScatter(['C'], ignore);
    context.stepTrace('UPWARD');
    expect(active(context).layerLabel).toBe('Species: A');
  });

  it('keeps the reader near where they were and announces the layer once', () => {
    const { context } = read(cloud);
    context.moveToIndex(0, 2);
    expect(active(context).getCurrentXValue()).toBe(5);
    const update = jest.fn<(state: LayerSwitchTraceState) => void>();
    context.filterScatter(['B'], trace => trace.addObserver({ update: state => update(state as LayerSwitchTraceState) }));
    expect(update).not.toHaveBeenCalled();
    expect(active(context).getCurrentXValue()).toBe(4);
    context.notifyActiveTrace();
    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0][0]).toMatchObject({ isLayerSwitch: true, index: 1, size: 3 });
  });

  it('goes from a left-out category to the points that are kept', () => {
    const { context } = read(cloud);
    context.selectTrace(2);
    expect(active(context).layerLabel).toBe('Species: B');
    context.filterScatter(['B'], ignore);
    expect(active(context).layerLabel).toBe('2 of 3 Species groups');
  });

  it('borrows the marks, the instruments and the scale of the whole cloud', () => {
    const { figure, context } = read(cloud);
    const all = document.querySelectorAll('circle').length;
    context.filterScatter(['A'], ignore);
    context.moveToIndex(0, 1);
    expect(document.querySelectorAll('circle')).toHaveLength(all);
    expect(active(context).highlightedPointIndices).toEqual([3]);
    expect(active(context).state).toMatchObject({ audio: { scatterTimbre: [1], freq: { min: 2, max: 8 } } });
    // What recolours the chart still reaches the marks left out.
    expect(new Set(figure.activeSubplot.allTraces.flatMap(trace => trace.getAllOriginalElements()))).toHaveProperty('size', 4);
    figure.dispose();
    expect(document.querySelectorAll('circle')).toHaveLength(4);
  });

  it('follows an appended point only when its category is kept', () => {
    const { figure, context } = read(cloud);
    context.filterScatter(['B'], ignore);
    const appended = (col: number): Parameters<typeof isAppendedPointFocused>[1] => ({
      subplotRow: 0,
      subplotCol: 0,
      layerIndex: 0,
      row: 0,
      col,
      nested: false,
      trimmed: 0,
      colShift: 0,
      rowShift: 0,
    } as Parameters<typeof isAppendedPointFocused>[1]);
    expect(isAppendedPointFocused(figure, appended(0))).toBe(false);
    expect(isAppendedPointFocused(figure, appended(1))).toBe(true);
  });

  it('survives a rebuild of the model, position and all, and shows a new category', () => {
    const { figure, context } = read(cloud);
    context.filterScatter(['B'], ignore);
    context.stepTrace('UPWARD');
    context.stepTrace('UPWARD');
    const exclusions = figure.scatterExclusions;
    const rebuilt = context.replaceFigure(() => {
      const next = new Figure({ id: 'chart', subplots: [[{ layers: [cloud] }]] });
      next.restoreScatterExclusions(exclusions);
      return next;
    });
    open.push(rebuilt);
    expect(active(context).layerLabel).toBe('Species: C');

    const grown = new Figure({ id: 'chart', subplots: [[{ layers: [{ ...cloud, data: [...data, { x: 1, y: 1, z: 'D' }] }] }]] });
    open.push(grown);
    grown.restoreScatterExclusions(exclusions);
    expect(names(grown)).toEqual(['3 of 4 Species groups', 'Species: A', 'Species: C', 'Species: D']);

    // A chart left with none of the kept categories shows all it has.
    const other = new Figure({ id: 'chart', subplots: [[{ layers: [{ ...cloud, data: data.filter(({ z }) => z === 'B') }] }]] });
    open.push(other);
    expect(() => other.restoreScatterExclusions(exclusions)).not.toThrow();
    expect(names(other)).toHaveLength(1);
  });

  it('moves on from one choice to the next without a trace of the first', () => {
    const { figure, context } = read(cloud);
    context.filterScatter(['B'], ignore);
    const first = active(context);
    const dispose = jest.spyOn(first, 'dispose');
    context.filterScatter(['A'], ignore);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(names(figure)).toEqual(['2 of 3 Species groups', 'Species: B', 'Species: C']);
  });

  it('filters the layers a producer supplies itself', () => {
    const groups = { label: 'Species', levels: ['A', 'B', 'C'], views: false };
    const authored = ['A', 'B', 'C'].map((name): MaidrLayer => ({
      ...cloud,
      id: name,
      name,
      selectors: undefined,
      scatterGroups: groups,
      data: data.filter(({ z }) => z === name),
    }));
    const { figure, context } = read({ ...cloud, name: 'Penguins', scatterGroups: groups }, ...authored, fit);
    context.filterScatter(['A'], ignore);
    expect(names(figure)).toEqual(['Penguins (2 of 3 Species groups)', 'B', 'C', 'Fit']);
    context.selectTrace(2);
    expect(figure.activeSubplot.activeSourceLayerIndex).toBe(3);
  });

  it('keeps the grid size the reader chose, also through a live update', () => {
    const gridded: MaidrLayer = {
      ...cloud,
      axes: {
        x: { label: 'X', min: 0, max: 10, tickStep: 5 },
        y: { label: 'Y', min: 0, max: 10, tickStep: 5 },
        z: { label: 'Species' },
      },
    };
    const { figure, context } = read(gridded);
    active(context).setGridDivision({ rows: 4, cols: 3 });
    context.filterScatter(['B'], ignore);
    expect(active(context).getGridDimensions()).toEqual({ rows: 4, cols: 3 });

    const { scatterExclusions } = figure;
    context.replaceFigure(() => {
      const next = new Figure({ id: 'chart', subplots: [[{ layers: [gridded] }]] });
      next.restoreScatterExclusions(scatterExclusions);
      open.push(next);
      return next;
    });
    expect(active(context).layerLabel).toBe('2 of 3 Species groups');
    expect(active(context).getGridDimensions()).toEqual({ rows: 4, cols: 3 });
    context.filterScatter([], ignore);
    expect(active(context).getGridDimensions()).toEqual({ rows: 4, cols: 3 });
  });

  it('has nothing to offer without two categories', () => {
    expect(read({ ...cloud, data: data.map(({ x, y }) => ({ x, y })), scatterGroups: undefined }).context.getScatterFilter()).toBeNull();
    expect(read({ ...cloud, data: [data[0], data[3]] }).context.getScatterFilter()).toBeNull();
    expect(read(fit).context.getScatterFilter()).toBeNull();
  });
});
