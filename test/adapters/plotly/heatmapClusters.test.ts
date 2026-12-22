/**
 * @jest-environment jsdom
 */

/**
 * The clusters of a plotly heatmap: declared in `trace.meta.maidr`, or drawn
 * as the outer level of a nested (`multicategory`) axis.
 *
 * Plotly brings the columns of one outer category together without permuting
 * the trace. Measured in Chromium on plotly.js 2.35.2 and 3.7.0, for a trace
 * nested `[['A', 'B', 'A'], ['s1', 's2', 's3']]`:
 *
 *   _categories           [['A', 's1'], ['A', 's3'], ['B', 's2']]
 *   calcdata xCenter      [0, 2, 1]
 *   calcdata z, trace.z   both still in the trace's order
 *
 * Without the levels being read, the columns were named "A,B,A", "s1,s2,s3"
 * and nothing.
 */

import type { PlotlyGraphDiv } from '@adapters/plotly/types';
import type { HeatmapData, MaidrLayer } from '@type/grammar';
import { extractPlotlyData } from '@adapters/plotly/extractor';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { TraceType } from '@type/grammar';

const Z = [[1, 2, 3], [4, 5, 6], [7, 8, 9]];
const FLAT = { type: 'heatmap', x: ['s1', 's2', 's3'], y: ['g1', 'g2', 'g3'], z: Z };
const NESTED = {
  type: 'heatmap',
  x: [['A', 'B', 'A'], ['s1', 's2', 's3']],
  y: [['K1', 'K1', 'K2'], ['g1', 'g2', 'g3']],
  z: Z,
};
const X_PAIRS = [['A', 's1'], ['A', 's3'], ['B', 's2']];
const Y_PAIRS = [['K1', 'g1'], ['K1', 'g2'], ['K2', 'g3']];

let warn: ReturnType<typeof jest.spyOn>;

beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  warn.mockRestore();
  document.body.innerHTML = '';
});

/**
 * The layer a drawn trace converts to.
 * @param trace - The trace
 * @param calc - The trace's calcdata entry
 * @param xaxis - What the x axis resolved to
 * @param yaxis - What the y axis resolved to
 * @returns The emitted layer
 */
function layerOf(trace: object, calc: object = {}, xaxis: object = {}, yaxis: object = {}): MaidrLayer {
  const div = document.createElement('div');
  div.id = 'chart';
  document.body.appendChild(div);
  const gd = Object.assign(div, {
    _fullData: [trace],
    _fullLayout: {
      xaxis: { type: 'category', range: [-0.5, 2.5], _categories: FLAT.x, ...xaxis },
      yaxis: { type: 'category', range: [-0.5, 2.5], _categories: FLAT.y, ...yaxis },
    },
    calcdata: [[calc]],
  }) as unknown as PlotlyGraphDiv;
  const layer = extractPlotlyData(gd)?.subplots[0][0].layers[0];
  if (!layer)
    throw new Error('no layer emitted');
  return layer;
}

/**
 * The data a heatmap nested on both axes converts to.
 * @param options - What differs from the measured chart
 * @param options.trace - Attributes added to the trace
 * @param options.calc - Attributes added to its calcdata
 * @param options.axis - Attributes added to both axes
 * @returns The emitted data
 */
function nestedData(options: { trace?: object; calc?: object; axis?: object } = {}): HeatmapData {
  return layerOf(
    { ...NESTED, ...options.trace },
    { xCenter: [0, 2, 1], yCenter: [0, 1, 2], ...options.calc },
    { type: 'multicategory', _categories: X_PAIRS, ...options.axis },
    { type: 'multicategory', _categories: Y_PAIRS, ...options.axis },
  ).data as HeatmapData;
}

describe('a plotly heatmap whose trace declares clusters', () => {
  it('carries an object and a list as written, with the title and the name', () => {
    const layer = layerOf({
      ...FLAT,
      meta: { maidr: { type: 'heat', title: 'Genes', name: 'Expression', xClusters: { s1: 'A' }, yClusters: ['K2', 'K1', 'K1'] } },
    });

    expect(layer.type).toBe(TraceType.HEATMAP);
    expect(layer.title).toBe('Genes');
    expect(layer.name).toBe('Expression');
    expect(layer.data).toMatchObject({ xClusters: { s1: 'A' }, yClusters: ['K2', 'K1', 'K1'] });
    expect(warn).not.toHaveBeenCalled();
  });

  it('reads the undeclared chart as before', () => {
    expect(layerOf(FLAT).data).toEqual({
      x: ['s1', 's2', 's3'],
      y: ['g3', 'g2', 'g1'],
      points: [[7, 8, 9], [4, 5, 6], [1, 2, 3]],
    });
  });

  it('reports a declaration on a trace that draws no grid', () => {
    const layer = layerOf({ type: 'bar', x: ['s1'], y: [1], meta: { maidr: { type: 'heat', xClusters: ['A'] } } });

    expect(layer.type).toBe(TraceType.BAR);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('needs a heatmap or histogram2d trace'));
  });
});

describe('a plotly heatmap on nested axes', () => {
  it('reads the inner level as labels and the outer one as clusters, in drawn order', () => {
    expect(nestedData()).toEqual({
      x: ['s1', 's3', 's2'],
      y: ['g3', 'g2', 'g1'],
      points: [[7, 9, 8], [4, 6, 5], [1, 3, 2]],
      xClusters: ['A', 'A', 'B'],
      yClusters: ['K2', 'K1', 'K1'],
    });
  });

  it('turns the clusters round with a reversed axis', () => {
    expect(nestedData({ axis: { range: [2.5, -0.5] } })).toEqual({
      x: ['s2', 's3', 's1'],
      y: ['g1', 'g2', 'g3'],
      points: [[2, 3, 1], [5, 6, 4], [8, 9, 7]],
      xClusters: ['B', 'A', 'A'],
      yClusters: ['K1', 'K1', 'K2'],
    });
  });

  it('keeps an inner label that two clusters share apart', () => {
    const data = nestedData({
      axis: { _categories: [['A', 's1'], ['A', 's2'], ['B', 's1']] },
      calc: { xCenter: [0, 1, 2] },
    });

    expect(data.x).toEqual(['s1', 's2', 's1']);
    expect(data.xClusters).toEqual(['A', 'A', 'B']);
  });

  it('gives a blank outer name no cluster, and all blank ones no clusters', () => {
    const blankOuter = (outer: string[]): HeatmapData => nestedData({
      axis: { _categories: outer.map((name, i) => [name, `s${i + 1}`]) },
      calc: { xCenter: [0, 1, 2] },
    });

    expect(blankOuter(['A', '', '']).xClusters).toEqual(['A', null, null]);
    expect(blankOuter(['', '', ''])).not.toHaveProperty('xClusters');
  });

  it('finds a trace that shares its axis with another by position', () => {
    const data = nestedData({
      axis: { _categories: [...X_PAIRS, ['C', 't1'], ['C', 't2'], ['D', 't3']] },
      calc: { xCenter: [3, 4, 5] },
    });

    expect(data.x).toEqual(['t1', 't2', 't3']);
    expect(data.xClusters).toEqual(['C', 'C', 'D']);
  });

  it('numbers a column past the last label plotly was given', () => {
    // Plotly leaves `xCenter` out when the grid has more columns than labels.
    const data = nestedData({ axis: { _categories: [['A', 's1'], ['A', 's2']] }, calc: { xCenter: undefined } });

    expect(data.x).toEqual(['s1', 's2', '2']);
    expect(data.xClusters).toEqual(['A', 'A', null]);
  });

  it('prefers the clusters the author declares', () => {
    const data = nestedData({ trace: { meta: { maidr: { type: 'heat', xClusters: { s1: 'First' } } } } });

    expect(data.xClusters).toEqual({ s1: 'First' });
    expect(data.yClusters).toEqual(['K2', 'K1', 'K1']);
  });
});
