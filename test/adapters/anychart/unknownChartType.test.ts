/**
 * A chart with no series API whose type the adapter does not recognise is not
 * bound; only a heat map goes to the heat-map builder.
 *
 * `buildSubplot` used to send every such chart to the heat-map builder. Measured
 * in Chromium, that bound a one-row heat map for AnyChart 7.14.4's tag cloud
 * (`getType()` `'tagCloud'`), and on 8.0.0, 8.13.0 and 9.0.0 for a venn diagram
 * (`'venn'`), a circular gauge (`'circular-gauge'`), a linear gauge
 * (`'linear-gauge'`), a bullet (`'bullet'`) and a sparkline (`'sparkline'`).
 */

import type { AnyChartInstance, AnyChartIterator } from '@adapters/anychart/types';
import type { HeatmapData } from '@type/grammar';
import { anyChartToMaidr, bindAnyChart } from '@adapters/anychart/converters';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { TraceType } from '@type/grammar';
import { JSDOM } from 'jsdom';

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
 * A single-dataset chart as AnyChart builds one: rows on `chart.data()` and no
 * `getSeriesCount()` / `getSeriesAt()`, which is what sends it past the series
 * loop. `type` is left off to model a chart with no `getType()`.
 */
function singleDatasetChart(
  rows: Array<Record<string, unknown>>,
  type?: string,
  container?: HTMLElement,
): AnyChartInstance {
  return {
    title: () => 'Chart',
    container: () => container ?? '',
    ...(type === undefined ? {} : { getType: () => type }),
    data: () => ({ getIterator: () => iterator(rows) }),
  } as unknown as AnyChartInstance;
}

/** The rows a tag cloud, a venn diagram or a sparkline carries: `x` and `value`, no `y`. */
const XV_ROWS = [
  { x: 'alpha', value: 30 },
  { x: 'beta', value: 20 },
  { x: 'gamma', value: 10 },
];

const HEAT_ROWS = [
  { x: 'c0', y: 'A', heat: 0 },
  { x: 'c1', y: 'A', heat: 1 },
  { x: 'c0', y: 'B', heat: 10 },
  { x: 'c1', y: 'B', heat: 11 },
];

let warn: ReturnType<typeof jest.spyOn>;
beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('anyChartToMaidr (chart type it does not recognise)', () => {
  it.each([
    'tagCloud',
    'venn',
    'circular-gauge',
    'linear-gauge',
    'bullet',
    'sparkline',
  ])('reads nothing from a %s chart and names its type', (type) => {
    const chart = singleDatasetChart(XV_ROWS, type);

    const result = anyChartToMaidr(chart);

    expect(result).toBeNull();
    expect(warn.mock.calls.flat().join(' '))
      .toContain(`Unsupported AnyChart chart type "${type}"`);
  });

  it('reads nothing from a chart that does not name its type', () => {
    const chart = singleDatasetChart(HEAT_ROWS);

    const result = anyChartToMaidr(chart);

    expect(result).toBeNull();
    expect(warn.mock.calls.flat().join(' '))
      .toContain('Unsupported AnyChart chart that does not name its type');
  });

  it.each(['heat-map', 'heatMap', 'HeatMap'])(
    'still reads a %s chart as a heat map',
    (type) => {
      const chart = singleDatasetChart(HEAT_ROWS, type);

      const layer = anyChartToMaidr(chart)!.subplots[0][0].layers[0];

      expect(layer.type).toBe(TraceType.HEATMAP);
      expect((layer.data as HeatmapData).points).toHaveLength(2);
      expect(warn).not.toHaveBeenCalled();
    },
  );
});

describe('bindAnyChart (chart type it does not recognise)', () => {
  it('leaves the container unbound', () => {
    const container = document.createElement('div');
    container.id = 'venn';
    container.appendChild(document.createElementNS(SVG_NS, 'svg'));
    document.body.appendChild(container);
    const chart = singleDatasetChart(XV_ROWS, 'venn', container);

    const result = bindAnyChart(chart);

    expect(result).toBeNull();
    expect(document.querySelector('[maidr-data]')).toBeNull();
    container.remove();
  });
});
