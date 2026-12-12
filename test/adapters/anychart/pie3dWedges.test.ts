/**
 * A 3D pie's slices are stamped on their top faces, in data order.
 *
 * `anychart.pie3d()` draws each slice from several filled faces -- top,
 * bottom, flat sides and curved sides -- so the pie stamper, which took every
 * filled arc path for a slice, found eight for a two-slice pie, warned
 * "Expected 2 pie wedges but found 8", and stamped the first two: both bottom
 * faces, which the tops hide. The outline was drawn one pie thickness below
 * the slice the reader was on. The fixtures are the faces real AnyChart drew
 * (see ./fixtures/pie3d.ts).
 */

import type { AnyChartInstance, AnyChartIterator } from '@adapters/anychart/types';
import type { PiePoint } from '@type/grammar';
import type { Pie3dCapture } from './fixtures/pie3d';
import { anyChartToMaidr, bindAnyChart } from '@adapters/anychart/converters';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { TraceType } from '@type/grammar';
import { JSDOM } from 'jsdom';
import {
  PIE3D_DOUGHNUT_THREE_SLICES,
  PIE3D_TWO_SLICES,
  PIE3D_TWO_SLICES_8_0_0,
} from './fixtures/pie3d';

const dom = new JSDOM('<!doctype html><html><body></body></html>');
Object.assign(globalThis, {
  document: dom.window.document,
  window: dom.window,
  HTMLElement: dom.window.HTMLElement,
  SVGElement: dom.window.SVGElement,
  Node: dom.window.Node,
  CustomEvent: dom.window.CustomEvent,
  MutationObserver: dom.window.MutationObserver,
});

const SVG_NS = 'http://www.w3.org/2000/svg';
const PIE_ATTR = 'data-maidr-anychart-pie-slice';

function element(tag: string, attributes: Record<string, string>, parent: Element): SVGElement {
  const el = document.createElementNS(SVG_NS, tag) as unknown as SVGElement;
  for (const [name, value] of Object.entries(attributes))
    el.setAttribute(name, value);
  parent.appendChild(el);
  return el;
}

function iterator(rows: Array<Record<string, unknown>>): AnyChartIterator {
  let index = -1;
  return {
    advance: () => ++index < rows.length,
    get: (field: string) => rows[index]?.[field],
    getIndex: () => index,
    getRowsCount: () => rows.length,
    reset: () => {
      index = -1;
    },
  };
}

/**
 * A drawn 3D pie laid out as AnyChart 8.13.0 lays it out: the root layer and
 * chart group, the background, the layer of faces (each filled face followed
 * by its `fill="none"` twin), and the legend swatches.
 */
function renderPie3d(id: string, capture: Pie3dCapture): HTMLElement {
  const container = document.createElement('div');
  container.id = id;
  const svg = document.createElementNS(SVG_NS, 'svg');
  container.appendChild(svg);
  document.body.appendChild(container);

  const root = element('g', { id: 'ac_layer_1' }, svg);
  const chartGroup = element('g', { id: 'ac_chart_2' }, root);
  const background = element('g', { id: 'ac_layer_4' }, chartGroup);
  element('path', { id: 'ac_path_3', fill: '#ffffff', d: 'M 0 0 L 600 0 600 400 0 400 Z' }, background);

  const faceLayer = element('g', { id: 'ac_layer_1n' }, chartGroup);
  for (const face of capture.faces) {
    element('path', { id: face.id, fill: face.fill, stroke: face.fill, d: face.d }, faceLayer);
    element('path', { id: `${face.id}_hatch`, fill: 'none', stroke: 'none', d: face.d }, faceLayer);
  }

  const legend = element('g', { id: 'ac_layer_8' }, chartGroup);
  for (let i = 0; i < capture.tops.length; i++)
    element('path', { id: `ac_path_legend_${i}`, fill: '#64b5f6', d: 'M 0 0 L 15 0 15 15 0 15 Z' }, legend);

  return container;
}

function pie3dChart(values: number[], container?: HTMLElement): AnyChartInstance {
  const rows = values.map((value, i) => ({ x: `r${i}`, value }));
  return {
    title: () => 'Pie',
    container: () => container ?? '',
    getType: () => 'pie-3d',
    data: () => ({ getIterator: () => iterator(rows) }),
  } as unknown as AnyChartInstance;
}

/** The ids of the stamped elements, in the order their stamps name. */
function stampedIds(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll(`[${PIE_ATTR}]`))
    .sort((a, b) => (a.getAttribute(PIE_ATTR) ?? '').localeCompare(b.getAttribute(PIE_ATTR) ?? ''))
    .map(el => el.id);
}

function cleanUp(container: HTMLElement): void {
  (container.closest('[data-maidr-anychart-host]') ?? container).remove();
}

let warn: ReturnType<typeof jest.spyOn>;
beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('bindAnyChart (3D pie wedges)', () => {
  it.each([
    ['two slices, 8.13.0', PIE3D_TWO_SLICES, [30, 70]],
    ['a three-slice doughnut, 8.13.0', PIE3D_DOUGHNUT_THREE_SLICES, [30, 70, 20]],
    ['two slices, 8.0.0, which draws no bottom faces', PIE3D_TWO_SLICES_8_0_0, [30, 70]],
  ])('stamps each slice\'s top face, in data order: %s', (_case, capture, values) => {
    const container = renderPie3d('pie3d', capture);
    const chart = pie3dChart(values, container);

    bindAnyChart(chart);

    expect(stampedIds(container)).toEqual(capture.tops);
    const tops = capture.tops.map(id => container.querySelector(`#${id}`));
    expect(tops.map(top => top?.getAttribute(PIE_ATTR)))
      .toEqual(values.map((_, i) => `0-${i}`));
    // The layer's selector resolves one element per slice, in document order.
    const selectors = anyChartToMaidr(chart)?.subplots[0][0].layers[0].selectors as string;
    expect(Array.from(container.querySelectorAll(selectors)).map(el => el.id))
      .toEqual(capture.tops);
    expect(warn).not.toHaveBeenCalled();
    cleanUp(container);
  });

  it('stamps the same top faces again, without a warning, when bound twice', () => {
    // Already stamped tops are skipped on the second bind. Were they left out
    // of the faces before the bottoms are matched against them, each bottom
    // would lose its twin above and be stamped as a slice.
    const container = renderPie3d('pie3d-twice', PIE3D_TWO_SLICES);
    const chart = pie3dChart([30, 70], container);

    bindAnyChart(chart);
    bindAnyChart(chart);

    expect(stampedIds(container)).toEqual(PIE3D_TWO_SLICES.tops);
    cleanUp(container);
  });

  it('emits the same pie layer as a flat pie', () => {
    const layer = anyChartToMaidr(pie3dChart([30, 70]))?.subplots[0][0].layers[0];

    expect(layer?.type).toBe(TraceType.PIE);
    expect(layer?.selectors).toBe(`[${PIE_ATTR}^="0-"]`);
    expect(layer?.data as PiePoint[]).toEqual([
      { x: 'r0', y: 30 },
      { x: 'r1', y: 70 },
    ]);
  });
});
