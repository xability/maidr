/**
 * @jest-environment jsdom
 */
import type { ScatterTrace } from '@model/scatter';
import type { MaidrLayer, ScatterPoint } from '@type/grammar';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { Context } from '@model/context';
import { Figure } from '@model/plot';
import { isAppendedPointFocused } from '@service/liveData';
import { TraceType } from '@type/grammar';
import { setLocale } from '@util/i18n';
import { createLobbyObserver, createNavigateObserver } from '@util/navigateObserver';
import { MAX_SCATTER_VIEWS, scatterNavigation, scatterViewCount } from '@util/scatterGroup';
import '../../src/locale/ko';

const data: ScatterPoint[] = [
  { x: 8, y: 8, z: 30, zGroup: 'B' },
  { x: 2, y: 2, z: 10, zGroup: 'B' },
  { x: 4, y: 4, z: 20, zGroup: 'A' },
  { x: 4, y: 4, z: 15, zGroup: 'B' },
];

const cloud: MaidrLayer = {
  id: 'cloud',
  type: TraceType.SCATTER,
  axes: {
    x: { label: 'X', min: 0, max: 10, tickStep: 5 },
    y: { label: 'Y', min: 0, max: 10, tickStep: 5 },
    z: { label: 'Mass' },
  },
  scatterGroups: { label: 'Species', levels: ['A', 'B'] },
  data,
};
const fit: MaidrLayer = {
  id: 'fit',
  type: TraceType.LINE,
  name: 'Fit',
  data: [[{ x: 2, y: 3 }, { x: 4, y: 5 }]],
};

const figures: Figure[] = [];
function chart(...layers: MaidrLayer[]): Figure {
  const figure = new Figure({ id: 'chart', subplots: [[{ layers }]] });
  figures.push(figure);
  return figure;
}

afterEach(() => {
  for (const figure of figures.splice(0)) {
    figure.dispose();
  }
  jest.restoreAllMocks();
  setLocale('en');
  document.body.replaceChildren();
});

describe('a scatter with a categorical legend', () => {
  it('gives one localized shortcut per entry only when there are groups to switch to', () => {
    const context = new Context(chart(cloud, { ...cloud, id: 'second' }));
    expect(context.getInstruction(true).match(/Page Up and Page Down/g)).toHaveLength(1);
    setLocale('ko');
    expect(context.getInstruction(false)).toContain('Page Up과 Page Down 키로 전체 점 보기와 그룹별 보기를 전환하세요.');
    context.dispose();

    const optOut = { ...cloud, scatterGroups: { ...cloud.scatterGroups, views: false } };
    const ordinary = new Context(chart(optOut, fit));
    expect(ordinary.getInstruction(true)).not.toContain('Page Up');
    expect(scatterNavigation([optOut, fit])).toEqual({ layerCount: 2, hasScatterGroups: false });
    ordinary.dispose();
  });

  it('offers All and each observed category in legend order, before the next authored layer', () => {
    const figure = chart(cloud, fit);
    const context = new Context(figure);
    context.setStartsInGrid(false);
    const subplot = figure.activeSubplot;
    expect(scatterViewCount(cloud)).toBe(2);
    expect(context.getLayerSummaries().map(layer => layer.label)).toEqual([
      'All Species groups',
      'Species: A',
      'Species: B',
      'Fit',
    ]);
    const update = jest.fn();
    subplot.traces.flat().forEach(trace => trace.addObserver({ update }));

    context.moveOnce('FORWARD');
    context.moveOnce('FORWARD');
    expect((context.active as ScatterTrace).highlightedPointIndices).toEqual([2, 3]);
    expect(context.state).toMatchObject({ audio: { scatterTimbre: [0, 1] } });
    update.mockClear();
    context.stepTrace('UPWARD');

    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ isLayerSwitch: true, index: 2, size: 4, name: 'Species: A' }));
    expect(context.state).toMatchObject({
      audio: { scatterTimbre: [0], freq: { raw: [4], min: 2, max: 8 }, zIntensity: [0.5], scatterPan: { x: 1, cols: 3 } },
    });
    context.stepTrace('UPWARD');
    expect((context.active as ScatterTrace).highlightedPointIndices).toEqual([3]);
    expect(context.state).toMatchObject({ audio: { scatterTimbre: [1], zIntensity: [0.25] } });
    context.stepTrace('UPWARD');
    expect(subplot.activeTrace?.getId()).toBe('fit');
    expect(subplot.activeSourceLayerIndex).toBe(1);
    context.stepTrace('DOWNWARD');
    expect(subplot.activeTrace?.layerLabel).toBe('Species: B');
    context.stepTrace('DOWNWARD');
    context.stepTrace('DOWNWARD');
    expect(subplot.activeTrace?.layerLabel).toBe('All Species groups');
    context.dispose();
  });

  it('pairs each subset highlight and canvas callback with the original mark, including ties', () => {
    document.body.innerHTML = `<svg>${data.map((_, i) => `<circle data-id="${i}" r="1"/>`).join('')}</svg>`;
    const figure = chart({ ...cloud, selectors: 'circle' });
    const context = new Context(figure);
    context.setStartsInGrid(false);
    expect(document.querySelectorAll('[data-maidr-owned]')).toHaveLength(data.length);
    expect(context.selectTrace(2)).toBe(true);
    const subset = context.active as ScatterTrace;
    const callback = jest.fn();
    subset.addObserver(createNavigateObserver(subset, callback));

    expect(subset.positionOfDataIndex(2)).toBeNull();
    expect(subset.positionOfDataIndex(3)).toEqual({ col: 1, row: 0 });
    subset.moveToIndex(0, 1);

    expect(callback).toHaveBeenCalledWith({ layerId: 'cloud', row: -1, col: -1, pointIndices: [3] });
    const state = subset.state;
    if (state.empty || state.highlight.empty || !Array.isArray(state.highlight.elements)) {
      throw new Error('Expected one SVG mark');
    }
    expect(state.highlight.elements.map(el => el.getAttribute('data-id'))).toEqual(['3']);
    expect(context.navigateTo({ layerId: 'cloud', pointIndex: 2 })).toBe(true);
    expect(figure.activeSubplot.activeLayerIndex).toBe(0);
    expect((context.active as ScatterTrace).highlightedPointIndices).toEqual([2, 3]);
    context.dispose();
    figure.dispose();
    expect(document.querySelectorAll('circle')).toHaveLength(data.length);
  });

  it('counts just the selected category on a braille grid and keeps its source IDs on Enter', () => {
    const subplot = chart(cloud).activeSubplot;
    const subset = subplot.selectLayer(2) as ScatterTrace;

    subset.setGridMode(true);

    expect(subset.state).toMatchObject({ braille: { values: [[2, 0], [0, 1]], row: 0, col: 0 } });
    expect(subset.enterGridCell()).toBe(true);
    expect(subset.highlightedPointIndices).toEqual([1]);
    expect(subset.moveCellPointRight()).toBe(true);
    expect(subset.highlightedPointIndices).toEqual([3]);
    expect(subset.state).toMatchObject({ audio: { scatterTimbre: 1, zIntensity: 0.25 } });
  });

  it('uses string z, skips absent levels, and keeps missing observations reachable', () => {
    const layer = {
      ...cloud,
      axes: { z: { label: 'Type' } },
      scatterGroups: { levels: ['Absent', '1', '1'] },
      data: [{ x: 1, y: 2, z: ' 01 ' }, { x: 3, y: 5 }, { x: 3, y: 4, z: '1' }, { x: 5, y: 8, zGroup: '#FF8800' }],
    };
    const subplot = chart(layer).activeSubplot;

    expect(subplot.getSize()).toBe(scatterViewCount(layer) + 1);
    expect(subplot.getLayerSummaries().map(layer => layer.label)).toEqual([
      'All Type groups',
      'Type: 1',
      'Type: 01',
      'Type: Unspecified',
    ]);
    const missing = subplot.selectLayer(3) as ScatterTrace;
    expect(missing.highlightedPointIndices).toEqual([1]);
    expect(missing.state).toMatchObject({ audio: { scatterTimbre: [3] } });
    missing.moveOnce('FORWARD');
    expect(missing.highlightedPointIndices).toEqual([3]);
  });

  it('shares sound scales across explicit sibling layers without remapping their own marks', () => {
    const scatterGroups = { label: 'Species', levels: ['A', 'B'], views: false };
    const all = { ...cloud, scatterGroups, name: 'All' };
    const a = { ...cloud, id: 'a', name: 'A', scatterGroups, data: [data[2]] };
    const b = { ...cloud, id: 'b', name: 'B', scatterGroups, data: [data[3]] };
    const subplot = chart(all, a, b, fit, { ...a, id: 'independent' }).activeSubplot;

    expect(scatterNavigation([all, a, b])).toEqual({ layerCount: 3, hasScatterGroups: true });
    expect(subplot.hasScatterGroups).toBe(true);
    expect(subplot.getLayerSummaries().map(layer => layer.label)).toEqual(['All Species groups', 'A', 'B', 'Fit', 'A']);
    expect((subplot.selectLayer(1) as ScatterTrace).highlightedPointIndices).toEqual([0]);
    expect(subplot.activeTrace?.state).toMatchObject({ layerId: 'a', audio: { scatterTimbre: [0], zIntensity: [0.5] } });
    expect(subplot.selectLayer(2)?.state).toMatchObject({ layerId: 'b', audio: { scatterTimbre: [1], zIntensity: [0.25] } });
    expect(subplot.selectLayer(4)?.state).toMatchObject({ audio: { freq: { min: 4, max: 4 } } });
  });

  it('keeps the All palette even when an authored subset omits unlisted or missing categories', () => {
    const scatterGroups = { label: 'Species', levels: ['A', 'B'], views: false };
    const missing = { x: 5, y: 5, z: 25 };
    const extra = { x: 6, y: 6, z: 22, zGroup: 'C' };
    const all = { ...cloud, scatterGroups, name: 'All', data: [...data, missing, extra] };
    const a = { ...all, id: 'a', name: 'A', data: [data[2]] };
    const other = { ...all, id: 'other', name: 'Unknown', data: [missing] };
    const different = { ...a, id: 'independent', scatterGroups: { ...scatterGroups, levels: ['B', 'A'] } };
    const subplot = chart(all, a, other, different).activeSubplot;

    expect(subplot.selectLayer(1)?.state).toMatchObject({ audio: { scatterTimbre: [0], zIntensity: [0.5] } });
    expect(subplot.selectLayer(2)?.state).toMatchObject({ audio: { scatterTimbre: [3], zIntensity: [0.75] } });
    expect(subplot.selectLayer(3)?.state).toMatchObject({ audio: { scatterTimbre: [1], freq: { min: 4, max: 4 } } });
  });

  it('reports each producer layer once and monitors only appends in the selected category', () => {
    const figure = chart(cloud, fit);
    const subplot = figure.activeSubplot;
    const callback = jest.fn();
    const observer = createLobbyObserver({ size: 2, activeSubplot: subplot }, callback);
    const appended = { subplotRow: 0, subplotCol: 0, row: 0, col: 3, layerIndex: 0, layerId: 'cloud', colShift: 0, rowShift: 0, trimmed: 0, nested: false };

    observer.update({ type: 'figure', empty: true });
    expect(callback).toHaveBeenCalledWith(null, { layerIds: ['cloud', 'fit'] });
    subplot.selectLayer(1);
    expect(isAppendedPointFocused(figure, appended)).toBe(false);
    subplot.selectLayer(2);
    expect(isAppendedPointFocused(figure, appended)).toBe(true);
    subplot.selectLayer(3);
    expect(isAppendedPointFocused(figure, { ...appended, layerIndex: 1, layerId: 'fit' })).toBe(true);
  });

  it('leaves numeric depth, a single category and genomic region names on their own layers', () => {
    const depth = { ...cloud, name: 'Depth', data: [{ x: 1, y: 2, z: 0 }, { x: 2, y: 1, z: 4 }], scatterGroups: undefined };
    const one = { ...cloud, id: 'one', name: 'One', data: [data[0]] };
    const volcano = { ...cloud, id: 'genes', name: 'Hits', type: TraceType.VOLCANO };
    const manhattan = { ...cloud, id: 'variants', name: 'Regions', type: TraceType.MANHATTAN };

    const subplot = chart(depth, one, volcano, manhattan).activeSubplot;

    expect(subplot.getLayerSummaries().map(layer => layer.label)).toEqual(['Depth', 'One', 'Hits', 'Regions']);
  });

  it('keeps every point and its instrument when a legend is too large for individual layers', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const layer = { ...cloud, scatterGroups: undefined, data: Array.from({ length: MAX_SCATTER_VIEWS + 1 }, (_, i) => ({ x: i, y: i, z: String(i) })) };
    const subplot = chart(layer).activeSubplot;

    expect(warn).toHaveBeenCalledTimes(1);
    expect(subplot.getSize()).toBe(1);
    expect(subplot.hasScatterGroups).toBe(false);
    expect(scatterViewCount(layer)).toBe(0);
    const all = subplot.activeTrace as ScatterTrace;
    all.moveToExtreme('FORWARD');
    expect(all.highlightedPointIndices).toEqual([MAX_SCATTER_VIEWS]);
    expect(all.state).toMatchObject({ audio: { scatterTimbre: [MAX_SCATTER_VIEWS] } });
  });
});
