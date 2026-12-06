/**
 * Labels that are `Date`s are announced as the dates Frappe draws.
 *
 * Frappe has no time axis: it writes each label as text, so a `Date` is drawn
 * as its `toString()`, in the reader's own time zone. The adapter handed the
 * `Date` on, and the page's JSON turned it into its ISO form in UTC. A chart
 * of local midnights was announced "2024-01-14T15:00:00.000Z" in Seoul, the
 * day before the one drawn, and a scatter of them did not load at all.
 *
 * The dates are built from local fields, so the suite reads the same in any
 * zone it is run in.
 */
import type { FrappeChart, FrappeChartType, FrappeDataset } from '@adapters/frappe/types';
import type { BarPoint, LinePoint, Maidr, MaidrLayer, PiePoint, ScatterPoint, SegmentedPoint } from '@type/grammar';
import { createMaidrFromFrappeChart, createMaidrFromFrappeCharts } from '@adapters/frappe/converters';
import { describe, expect, it } from '@jest/globals';
import { TraceType } from '@type/grammar';
import { FormatUtil } from '@util/format';
import { JSDOM } from 'jsdom';

/** Midnight on 15, 16 and 17 January, and nine to eleven on the 15th, the reader's own. */
const DAYS = [15, 16, 17].map(day => new Date(2024, 0, day));
const HOURS = [9, 10, 11].map(hour => new Date(2024, 0, 15, hour));

const DAYS_READ = ['1/15/2024', '1/16/2024', '1/17/2024'];
const HOURS_READ = ['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM', '1/15/2024, 11:00 AM'];

function chartOf(labels: Array<string | number | Date>, datasets?: FrappeDataset[]): FrappeChart {
  return { data: { labels, datasets: datasets ?? [{ name: 'Visits', values: [3, 7, 4] }] } };
}

function containers(count: number): { wrapper: HTMLElement; panels: HTMLElement[] } {
  const dom = new JSDOM('<!doctype html><html><body><div id="wrapper"></div></body></html>');
  const wrapper = dom.window.document.getElementById('wrapper') as HTMLElement;
  const panels = Array.from({ length: count }, (_, index) => {
    const panel = dom.window.document.createElement('div');
    panel.id = `chart-${index}`;
    wrapper.appendChild(panel);
    return panel;
  });
  return { wrapper, panels };
}

/** The figure as the page carries it: through the `maidr` attribute's JSON. */
function figureOf(chart: FrappeChart, chartType: FrappeChartType): Maidr {
  const maidr = createMaidrFromFrappeChart(chart, containers(1).panels[0], { chartType, axes: { x: 'When', y: 'Visits' } });
  return JSON.parse(JSON.stringify(maidr)) as Maidr;
}

function layersOf(chart: FrappeChart, chartType: FrappeChartType): MaidrLayer[] {
  return figureOf(chart, chartType).subplots[0][0].layers;
}

/** What the reader hears for each label of a layer. */
function readLabels(layer: MaidrLayer): string[] {
  const points = (layer.data as unknown[]).flat() as { x: string | number }[];
  return points.map(point => point.x).map(FormatUtil.resolveFormat(layer.axes?.x?.format));
}

describe('frappe charts whose labels are Dates', () => {
  it('announces a line over days as the days it is drawn on', () => {
    const [layer] = layersOf(chartOf(DAYS), 'line');

    expect(layer.type).toBe(TraceType.LINE);
    expect((layer.data as LinePoint[][])[0].map(point => point.x)).toEqual(DAYS.map(day => day.getTime()));
    expect(layer.axes?.x).toEqual({ label: 'When', format: { type: 'date' } });
    expect(readLabels(layer)).toEqual(DAYS_READ);
    expect(layer.axes?.y).toEqual({ label: 'Visits' });
  });

  it('announces the time of day on a line over the hours of one day', () => {
    const [layer] = layersOf(chartOf(HOURS), 'line');

    expect(readLabels(layer)).toEqual(HOURS_READ);
  });

  it.each<FrappeChartType>(['bar', 'dot', 'area', 'bump'])('announces a %s chart over days and over hours', (chartType) => {
    const [days] = layersOf(chartOf(DAYS), chartType);
    const [hours] = layersOf(chartOf(HOURS), chartType);

    expect(readLabels(days)).toEqual(DAYS_READ);
    expect(readLabels(hours)).toEqual(HOURS_READ);
  });

  it('reads a scatter over Dates, which did not load', () => {
    const [layer] = layersOf(chartOf(HOURS), 'scatter');

    expect(layer.type).toBe(TraceType.SCATTER);
    expect((layer.data as ScatterPoint[]).map(point => point.x)).toEqual(HOURS.map(hour => hour.getTime()));
    expect(readLabels(layer)).toEqual(HOURS_READ);
  });

  it('announces both layers of a mixed chart', () => {
    const layers = layersOf(chartOf(DAYS, [
      { name: 'Visits', values: [3, 7, 4], chartType: 'bar' },
      { name: 'Average', values: [4, 5, 5], chartType: 'line' },
    ]), 'axis-mixed');

    expect(layers.map(layer => layer.type)).toEqual([TraceType.BAR, TraceType.LINE]);
    expect(layers.map(readLabels)).toEqual([DAYS_READ, DAYS_READ]);
  });

  it('announces both sides of a diverging chart', () => {
    const [layer] = layersOf(chartOf(DAYS, [
      { name: 'Out', values: [-3, -7, -4] },
      { name: 'In', values: [2, 5, 6] },
    ]), 'diverging');

    expect((layer.data as SegmentedPoint[][]).map(side => side.map(point => point.x)))
      .toEqual([DAYS.map(day => day.getTime()), DAYS.map(day => day.getTime())]);
    expect(readLabels(layer)).toEqual([...DAYS_READ, ...DAYS_READ]);
  });

  it('announces the time of day in every panel of a grid', () => {
    const { wrapper, panels } = containers(2);

    const maidr = createMaidrFromFrappeCharts([
      { chart: chartOf(HOURS), container: panels[0], chartType: 'line' },
      { chart: chartOf(DAYS), container: panels[1], chartType: 'bar' },
    ], wrapper);

    expect(maidr.subplots[0].map(subplot => readLabels(subplot.layers[0]))).toEqual([HOURS_READ, DAYS_READ]);
  });

  it('names a pie\'s slices as Frappe writes them in its legend', () => {
    const [layer] = layersOf(chartOf(DAYS), 'pie');

    expect((layer.data as PiePoint[]).map(point => point.x)).toEqual(DAYS.map(String));
    expect(layer.axes?.x).toEqual({ label: 'When' });
  });

  it('reads a Date among other labels as the text Frappe writes for it', () => {
    const [layer] = layersOf(chartOf([DAYS[0], 'Later', 2025]), 'bar');

    expect((layer.data as BarPoint[]).map(point => point.x)).toEqual([String(DAYS[0]), 'Later', 2025]);
    expect(layer.axes?.x).toEqual({ label: 'When' });
  });
});

describe('frappe charts whose labels are not Dates', () => {
  it('reads date strings as they are written, which is how Frappe draws them', () => {
    const [layer] = layersOf(chartOf(['2024-01-15', '2024-01-16', '2024-01-17']), 'line');

    expect(readLabels(layer)).toEqual(['2024-01-15', '2024-01-16', '2024-01-17']);
    expect(layer.axes?.x).toEqual({ label: 'When' });
  });

  it('gives an axis of numbers no date format', () => {
    const [layer] = layersOf(chartOf(DAYS.map(day => day.getTime())), 'bar');

    expect((layer.data as BarPoint[]).map(point => point.x)).toEqual(DAYS.map(day => day.getTime()));
    expect(layer.axes?.x).toEqual({ label: 'When' });
  });
});
