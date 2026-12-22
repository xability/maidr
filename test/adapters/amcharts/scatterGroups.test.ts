import type { AmChartsBinderOptions, AmXYSeries } from '@adapters/amcharts/types';
import type { MaidrLayer } from '@type/grammar';
import { fromXYChart } from '@adapters/amcharts/adapter';
import { extractCloudMarks, planDeclarations } from '@adapters/amcharts/declaration';
import { TraceType } from '@type/grammar';
import { fakeChart, fakeContainerEl, fakeSeries } from './helpers';

/**
 * A declared scatter that merges its sibling series is the usual scatter with
 * a legend: one cloud, a series per category. Each point names the series it
 * came from in `zGroup` and the layer lists the series in legend order, which
 * is what MAIDR makes the combined view and the view per category from. A
 * series bound to a `valueField` — the bubble recipe — carries the measured
 * value as `z`.
 *
 * The highlight is addressed by data index, so the order of `data` has to stay
 * the walk `extractCloudMarks` makes over the same series.
 */

const CONTAINER = fakeContainerEl('chartdiv');

type Row = Record<string, unknown>;

const BAY: Row[] = [{ valueX: 1, valueY: 16, value: 4 }, { valueX: 2, valueY: 14, value: 9 }];
const CAPE: Row[] = [{ valueX: 1, valueY: 15, value: 2 }, { valueX: 3, valueY: null, value: 5 }, { valueX: 4, valueY: 11 }];

/** The amCharts scatter recipe: a `LineSeries` on two value axes. */
function cloudSeries(name: string | undefined, data: Row[], config: { maidr?: unknown; settings?: Row } = {}): AmXYSeries {
  return fakeSeries({
    className: 'LineSeries',
    name,
    userData: config.maidr === undefined ? undefined : { maidr: config.maidr },
    settings: config.settings,
    data,
  });
}

function layersOf(series: AmXYSeries[], options?: AmChartsBinderOptions): MaidrLayer[] {
  return fromXYChart(fakeChart({ series }), CONTAINER, options).subplots[0][0].layers;
}

describe('a declared scatter merged from several series', () => {
  it('names each point\'s series and lists the series in legend order', () => {
    const layers = layersOf([
      cloudSeries('Bay', BAY, { maidr: { type: 'point', merge: true } }),
      cloudSeries('Cape', CAPE),
    ]);

    expect(layers).toHaveLength(1);
    expect(layers[0].type).toBe(TraceType.SCATTER);
    expect(layers[0].scatterGroups).toEqual({ levels: ['Bay', 'Cape'] });
    // No series is bound to a `valueField`, so no size was measured.
    expect(layers[0].data).toEqual([
      { x: 1, y: 16, zGroup: 'Bay' },
      { x: 2, y: 14, zGroup: 'Bay' },
      { x: 1, y: 15, zGroup: 'Cape' },
      { x: 4, y: 11, zGroup: 'Cape' },
    ]);
    expect(layers[0].axes?.z).toBeUndefined();
  });

  it('lists its points in the order the highlight resolves their marks', () => {
    const series = [
      cloudSeries('Bay', BAY, { maidr: { type: 'point', merge: true } }),
      cloudSeries('Cape', CAPE),
    ];
    const chart = fakeChart({ series });

    const [layer] = fromXYChart(chart, CONTAINER).subplots[0][0].layers;
    const [declared] = [...planDeclarations(chart).declared.values()];
    const marks = extractCloudMarks(declared);

    // `data[i]` was drawn by `marks[i]`: same series, same position.
    expect(marks).toHaveLength((layer.data as unknown[]).length);
    expect(marks.map(mark => [mark.series.get('name'), mark.item.get('valueX'), mark.item.get('valueY')]))
      .toEqual((layer.data as { x: number; y: number; zGroup: string }[]).map(point => [point.zGroup, point.x, point.y]));
  });

  it('keeps the series one plain cloud when two of them share a name', () => {
    const layers = layersOf([
      cloudSeries('Team', BAY, { maidr: { type: 'point', merge: true } }),
      cloudSeries('Team', CAPE),
    ]);

    expect(layers).toHaveLength(1);
    expect(layers[0].scatterGroups).toBeUndefined();
    expect(layers[0].data).toEqual([{ x: 1, y: 16 }, { x: 2, y: 14 }, { x: 1, y: 15 }, { x: 4, y: 11 }]);
  });

  it('keeps the series one plain cloud when one of them has no name', () => {
    const layers = layersOf([
      cloudSeries('Bay', BAY, { maidr: { type: 'point', merge: true } }),
      cloudSeries(undefined, CAPE),
    ]);

    expect(layers[0].scatterGroups).toBeUndefined();
    expect((layers[0].data as object[]).every(point => !('zGroup' in point))).toBe(true);
  });
});

describe('a declared scatter that does not merge', () => {
  it('reads one series as coordinates alone', () => {
    const layers = layersOf([cloudSeries('Bay', BAY, { maidr: { type: 'point' } })]);

    expect(layers[0].name).toBe('Bay');
    expect(layers[0].scatterGroups).toBeUndefined();
    expect(layers[0].data).toEqual([{ x: 1, y: 16 }, { x: 2, y: 14 }]);
  });

  it('leaves an undeclared sibling the layer it was', () => {
    const layers = layersOf([
      cloudSeries('Bay', BAY, { maidr: { type: 'point' } }),
      cloudSeries('Cape', CAPE),
    ]);

    expect(layers.map(layer => layer.type)).toEqual([TraceType.SCATTER, TraceType.LINE]);
    expect(layers[0].scatterGroups).toBeUndefined();
  });
});

describe('a declared scatter whose bullets are sized by a value', () => {
  const sized = { settings: { valueField: 'population' } };

  it('carries the bound value as z, named by its column', () => {
    const layers = layersOf([
      cloudSeries('Bay', BAY, { maidr: { type: 'point', merge: true }, ...sized }),
      cloudSeries('Cape', CAPE, sized),
    ]);

    expect(layers[0].axes?.z).toEqual({ label: 'population' });
    // A mark with no value keeps its place and carries no third quantity.
    expect(layers[0].data).toEqual([
      { x: 1, y: 16, z: 4, zGroup: 'Bay' },
      { x: 2, y: 14, z: 9, zGroup: 'Bay' },
      { x: 1, y: 15, z: 2, zGroup: 'Cape' },
      { x: 4, y: 11, zGroup: 'Cape' },
    ]);
  });

  it('lets the caller name the size', () => {
    const layers = layersOf(
      [cloudSeries('Bay', BAY, { maidr: { type: 'point' }, ...sized })],
      { axisLabels: { z: 'Population (millions)' } },
    );

    expect(layers[0].axes?.z).toEqual({ label: 'Population (millions)' });
    expect(layers[0].data).toEqual([{ x: 1, y: 16, z: 4 }, { x: 2, y: 14, z: 9 }]);
  });

  it('does not read a value off a series that is not bound to one', () => {
    // The rows carry a `value`, but nothing sizes the bullets by it.
    const layers = layersOf([cloudSeries('Bay', BAY, { maidr: { type: 'point' } })]);

    expect(layers[0].axes?.z).toBeUndefined();
    expect(layers[0].data).toEqual([{ x: 1, y: 16 }, { x: 2, y: 14 }]);
  });

  it('names no one column when the series are sized by different ones', () => {
    const layers = layersOf([
      cloudSeries('Bay', BAY, { maidr: { type: 'point', merge: true }, ...sized }),
      cloudSeries('Cape', CAPE, { settings: { valueField: 'area' } }),
    ]);

    expect(layers[0].axes?.z).toBeUndefined();
  });
});

describe('a declared scatter on a logarithmic value axis', () => {
  it('declares the axis logarithmic', () => {
    const [layer] = layersOf([cloudSeries('Bay', BAY, {
      maidr: { type: 'point' },
      settings: { xAxis: { get: (key: string) => (key === 'logarithmic' ? true : undefined) } },
    })]);

    expect(layer.axes?.x?.scale).toBe('log');
    expect(layer.axes?.y?.scale).toBeUndefined();
  });
});
