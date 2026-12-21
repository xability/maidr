import type { EChartsInstance, EChartsList, EChartsSeriesModel } from '@adapters/echarts/types';
import type { BarPoint, LinePoint, MaidrLayer, PiePoint, ScatterPoint, SegmentedPoint } from '@type/grammar';
import { createMaidrFromEChart } from '@adapters/echarts/converters';
import { afterAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Orientation, TraceType } from '@type/grammar';
import { JSDOM } from 'jsdom';

/**
 * The shapes Apache Superset and Metabase hand ECharts (#1304).
 *
 * Both tools draw most of their charts with ECharts, and neither writes a
 * chart the way this adapter's own examples do. Measured against a running
 * Metabase 0.63 and against Superset's `transformProps`:
 *
 * - **Metabase feeds every cartesian series from a `dataset`**, one column
 *   per metric, and says which column a series reads with `encode`. The
 *   series' data list then carries every column of the dataset -- measured,
 *   `['\0_x', 'count', 'sum', '__\0ecstackresult_count', …]` -- so "the
 *   second column" is not the series' value. `mapDimension` is.
 * - **Metabase names no series.** Its legend is its own HTML; each series is
 *   identified by an `id` such as `43:CNT:Widget`.
 * - **Both draw a time series on a `time` axis**, whose positions arrive as
 *   epoch milliseconds.
 * - **Metabase paints in `hsla(…)`**, its hollow line symbols included.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

interface Column {
  [dimension: string]: (number | null)[];
}

interface FakeSeries {
  type: string;
  /** Every column the series' data list carries, in order. */
  columns: Column;
  /** Which column each coordinate reads, as `encode` resolves it. */
  encode: Record<string, string>;
  names?: string[];
  options?: Record<string, unknown>;
}

function fakeList(series: FakeSeries): EChartsList {
  const dimensions = Object.keys(series.columns);
  const count = Object.values(series.columns)[0].length;
  return {
    dimensions,
    count: () => count,
    getName: index => series.names?.[index] ?? '',
    get: (dimension, index) => series.columns[dimension]?.[index],
    mapDimension: coordinate => series.encode[coordinate],
  };
}

function fakeSeries(series: FakeSeries, index: number): EChartsSeriesModel {
  const options = series.options ?? {};
  return {
    subType: series.type,
    name: `series\0${index}`,
    getData: () => fakeList(series),
    get: key => options[key],
  };
}

function fakeInstance(
  series: FakeSeries[],
  axes: { x?: Record<string, unknown>; y?: Record<string, unknown> } = {},
  global?: Record<string, unknown>,
): EChartsInstance {
  const components: Record<string, Record<string, unknown>[]> = {
    xAxis: [axes.x ?? { type: 'category' }],
    yAxis: [axes.y ?? { type: 'value' }],
    title: [],
  };
  return {
    getModel: () => ({
      ...(global ? { get: (key: string) => global[key] } : {}),
      eachSeries: (callback) => {
        series.forEach((one, index) => callback(fakeSeries(one, index), index));
      },
      eachComponent: (query, callback) => {
        (components[query.mainType] ?? []).forEach((options, index) =>
          callback({ get: key => options[key] }, index));
      },
    }),
  };
}

/**
 * A drawn chart: `marks` filled paths, `lines` stroked ones, and whatever
 * extra furniture a case adds.
 */
function drawnChart(
  marks: number,
  lines: number,
  furniture: Record<string, string>[] = [],
): HTMLElement {
  const doc = new JSDOM('<!doctype html><body><div id="chart"></div></body>').window.document;
  const container = doc.getElementById('chart') as HTMLElement;
  const svg = doc.createElementNS(SVG_NS, 'svg');
  const add = (attributes: Record<string, string>): void => {
    const path = doc.createElementNS(SVG_NS, 'path');
    Object.entries(attributes).forEach(([key, value]) => path.setAttribute(key, value));
    svg.appendChild(path);
  };
  add({ fill: 'none', stroke: '#dbdee4' });
  for (let index = 0; index < marks; index++) {
    add({ fill: '#509EE3' });
  }
  for (let index = 0; index < lines; index++) {
    add({ 'fill': 'none', 'stroke': '#509EE3', 'stroke-width': '2' });
  }
  furniture.forEach(add);
  container.appendChild(svg);
  return container;
}

const X = '\0_x';
const CATEGORIES = ['Doohickey', 'Gadget', 'Gizmo'];

const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

beforeEach(() => {
  warnSpy.mockClear();
});

afterAll(() => {
  warnSpy.mockRestore();
});

describe('a series fed from a dataset', () => {
  it('reads the column its encode names, not the second one', () => {
    // Metabase's own shape: a dataset holding two metrics, and a bar
    // encoding the second. The columns ECharts adds for stacking come along
    // too, as measured.
    const chart = fakeInstance([{
      type: 'bar',
      names: CATEGORIES,
      columns: {
        [X]: [0, 1, 2],
        'count': [42, 53, 51],
        'sum': [10, 20, 30],
        '__\0ecstackresult_sum': [10, 20, 30],
      },
      encode: { x: X, y: 'sum' },
      options: { id: 'sum', stack: 'bar_sum' },
    }]);

    const [layer] = createMaidrFromEChart(chart, drawnChart(3, 0)).subplots[0][0].layers;

    expect(layer.data as BarPoint[]).toEqual([
      { x: 'Doohickey', y: 10 },
      { x: 'Gadget', y: 20 },
      { x: 'Gizmo', y: 30 },
    ]);
  });

  it('reads a sideways bar from the column encoded on x', () => {
    const chart = fakeInstance(
      [{
        type: 'bar',
        names: ['p', 'q'],
        columns: { k: [0, 1], v: [3, 5] },
        encode: { y: 'k', x: 'v' },
      }],
      { x: { type: 'value' }, y: { type: 'category' } },
    );

    const [layer] = createMaidrFromEChart(chart, drawnChart(2, 0)).subplots[0][0].layers;

    expect(layer.orientation).toBe(Orientation.HORIZONTAL);
    expect(layer.data as BarPoint[]).toEqual([
      { x: 3, y: 'p' },
      { x: 5, y: 'q' },
    ]);
  });

  it('reads a pie from the column encoded as its value', () => {
    // Measured: the pie's list carries `['k', 'v', 'w']`, and reading the
    // first column took the names for values and produced no layer at all.
    const chart = fakeInstance([{
      type: 'pie',
      names: ['p', 'q'],
      columns: { k: [null, null], v: [3, 5], w: [9, 1] },
      encode: { value: 'w' },
    }]);

    const [layer] = createMaidrFromEChart(chart, drawnChart(2, 0)).subplots[0][0].layers;

    expect(layer.type).toBe(TraceType.PIE);
    expect(layer.data as PiePoint[]).toEqual([
      { x: 'p', y: 9 },
      { x: 'q', y: 1 },
    ]);
  });

  it('sizes a scatter by a spare column only when there is exactly one', () => {
    const one = fakeInstance(
      [{
        type: 'scatter',
        columns: { a: [1, 2], b: [2, 3], c: [30, 40] },
        encode: { x: 'a', y: 'b' },
      }],
      { x: { type: 'value' } },
    );
    const two = fakeInstance(
      [{
        type: 'scatter',
        columns: { a: [1, 2], b: [2, 3], c: [30, 40], d: [5, 6] },
        encode: { x: 'b', y: 'd' },
      }],
      { x: { type: 'value' } },
    );

    const [sized] = createMaidrFromEChart(one, drawnChart(2, 0)).subplots[0][0].layers;
    const [unsized] = createMaidrFromEChart(two, drawnChart(2, 0)).subplots[0][0].layers;

    expect(sized.data as ScatterPoint[]).toEqual([
      { x: 1, y: 2, z: 30 },
      { x: 2, y: 3, z: 40 },
    ]);
    // Two columns left over, and nothing to say which one sized the symbols.
    expect(unsized.data as ScatterPoint[]).toEqual([
      { x: 2, y: 5 },
      { x: 3, y: 6 },
    ]);
  });

  it('names the magnitude by the dataset column the symbols are sized by', () => {
    const chart = fakeInstance(
      [{
        type: 'scatter',
        columns: { gdp: [1, 2], life: [2, 3], population: [30, 40] },
        encode: { x: 'gdp', y: 'life' },
      }],
      { x: { type: 'value' } },
    );
    // A column ECharts named itself says nothing about what it holds.
    const inline = fakeInstance(
      [{ type: 'scatter', columns: { x: [1, 2], y: [2, 3], value: [30, 40] }, encode: { x: 'x', y: 'y' } }],
      { x: { type: 'value' } },
    );

    const [named] = createMaidrFromEChart(chart, drawnChart(2, 0)).subplots[0][0].layers;
    const [unnamed] = createMaidrFromEChart(inline, drawnChart(2, 0)).subplots[0][0].layers;

    expect(named.axes?.z).toEqual({ label: 'population' });
    expect(unnamed.axes?.z).toBeUndefined();
    expect(unnamed.data as ScatterPoint[]).toEqual([{ x: 1, y: 2, z: 30 }, { x: 2, y: 3, z: 40 }]);
  });
});

describe('scatter series that differ in name alone', () => {
  const series = (name: string, x: number[], options: Record<string, unknown> = {}): FakeSeries => ({
    type: 'scatter',
    columns: { gdp: x, life: x.map(value => value * 10), population: x.map(value => value * 100) },
    encode: { x: 'gdp', y: 'life' },
    options: { name, ...options },
  });
  const layersOf = (all: FakeSeries[], marks: number): MaidrLayer[] =>
    createMaidrFromEChart(fakeInstance(all, { x: { type: 'value' } }), drawnChart(marks, 0))
      .subplots[0][0]
      .layers;

  it('are one layer: the series is each point\'s category, the sized column its magnitude', () => {
    const [layer, ...rest] = layersOf([series('Europe', [1, 2]), series('Asia', [3])], 3);

    expect(rest).toEqual([]);
    expect(layer.type).toBe(TraceType.SCATTER);
    expect(layer.name).toBeUndefined();
    expect(layer.scatterGroups).toEqual({ levels: ['Europe', 'Asia'] });
    expect(layer.axes?.z).toEqual({ label: 'population' });
    expect(layer.data as ScatterPoint[]).toEqual([
      { x: 1, y: 10, z: 100, zGroup: 'Europe' },
      { x: 2, y: 20, z: 200, zGroup: 'Europe' },
      { x: 3, y: 30, z: 300, zGroup: 'Asia' },
    ]);
  });

  it('list their points in the order the marks are painted, and the legend as declared', () => {
    // ECharts paints by `z` before declaration order, and the layer's one
    // selector matches the marks in the order they are in the drawing.
    const all = [series('Europe', [1, 2], { z: 8 }), series('Asia', [3])];
    const chart = fakeInstance(all, { x: { type: 'value' } });
    const container = drawnChart(3, 0);

    const [layer] = createMaidrFromEChart(chart, container).subplots[0][0].layers;

    expect(layer.scatterGroups).toEqual({ levels: ['Europe', 'Asia'] });
    expect((layer.data as ScatterPoint[]).map(point => [point.x, point.zGroup])).toEqual([
      [3, 'Asia'],
      [1, 'Europe'],
      [2, 'Europe'],
    ]);
    // One mark per point, the n-th mark the n-th point's.
    const marks = Array.from(container.querySelectorAll('path[fill="#509EE3"]'));
    expect(Array.from(container.querySelectorAll(layer.selectors as string))).toEqual(marks);
  });

  it.each<[string, FakeSeries[]]>([
    ['a series nobody named', [
      { type: 'scatter', columns: { x: [1, 2], y: [10, 20] }, encode: { x: 'x', y: 'y' }, options: { name: 'Europe' } },
      { type: 'scatter', columns: { x: [3], y: [30] }, encode: { x: 'x', y: 'y' } },
    ]],
    ['two series left with one name', [series('Europe', [1, 2]), series('Europe', [3])]],
    ['a series on another axis', [series('Europe', [1, 2]), series('Asia', [3], { yAxisIndex: 1 })]],
    ['a name that is a colour', [series('Europe', [1, 2]), series('#ff0000', [3])]],
    ['series sized by different columns', [
      series('Europe', [1, 2]),
      { type: 'scatter', columns: { gdp: [3], life: [30], area: [9] }, encode: { x: 'gdp', y: 'life' }, options: { name: 'Asia' } },
    ]],
  ])('stay a layer each with %s', (_case, all) => {
    const layers = layersOf(all, 3);

    expect(layers).toHaveLength(2);
    for (const layer of layers) {
      expect(layer.scatterGroups).toBeUndefined();
      expect((layer.data as ScatterPoint[]).every(point => point.zGroup === undefined)).toBe(true);
    }
  });

  it('leave a line on the chart its own layer', () => {
    const fit: FakeSeries = {
      type: 'line',
      columns: { x: [1, 3], y: [10, 30] },
      encode: { x: 'x', y: 'y' },
      options: { name: 'Fit' },
    };

    const layers = createMaidrFromEChart(
      fakeInstance([series('Europe', [1, 2]), fit, series('Asia', [3])], { x: { type: 'value' } }),
      drawnChart(3, 1),
    ).subplots[0][0].layers;

    expect(layers.map(layer => layer.type)).toEqual([TraceType.SCATTER, TraceType.LINE]);
    expect(layers[0].scatterGroups).toEqual({ levels: ['Europe', 'Asia'] });
  });
});

describe('a time axis', () => {
  it('announces a position as the date it is, not as epoch milliseconds', () => {
    const chart = fakeInstance(
      [{
        type: 'line',
        columns: { x: [1577836800000, 1577923200000, 1577926800000], y: [5, 7, 3] },
        encode: { x: 'x', y: 'y' },
      }],
      { x: { type: 'time' } },
    );

    const [layer] = createMaidrFromEChart(chart, drawnChart(0, 1)).subplots[0][0].layers;

    // A day where the instant is a UTC midnight, the full instant otherwise.
    expect((layer.data as LinePoint[][])[0].map(point => point.x)).toEqual([
      '2020-01-01',
      '2020-01-02',
      '2020-01-02T01:00:00.000Z',
    ]);
  });

  it('turns a bar on its side when the time is on y, as Superset draws one', () => {
    // Superset's horizontal time-series bar exchanges its axes: the pairs
    // arrive `[value, time]`, x is the value axis and y the time axis.
    const chart = fakeInstance(
      [{
        type: 'bar',
        columns: { x: [989.44, 540.35], y: [1704067200000, 1706745600000] },
        encode: { x: 'x', y: 'y' },
      }],
      { x: { type: 'value' }, y: { type: 'time' } },
    );

    const [layer] = createMaidrFromEChart(chart, drawnChart(2, 0)).subplots[0][0].layers;

    expect(layer.orientation).toBe(Orientation.HORIZONTAL);
    expect(layer.data as BarPoint[]).toEqual([
      { x: 989.44, y: '2024-01-01' },
      { x: 540.35, y: '2024-02-01' },
    ]);
  });

  it('labels a scatter point with its date and keeps x a number', () => {
    const chart = fakeInstance(
      [{
        type: 'scatter',
        columns: { x: [1704067200000], y: [989.44] },
        encode: { x: 'x', y: 'y' },
      }],
      { x: { type: 'time' } },
    );

    const [layer] = createMaidrFromEChart(chart, drawnChart(1, 0)).subplots[0][0].layers;

    expect(layer.data as ScatterPoint[]).toEqual([
      { x: 1704067200000, y: 989.44, xLabel: '2024-01-01' },
    ]);
  });

  it('leaves a line drawn down a time axis upright, each axis with its own name', () => {
    const chart = fakeInstance(
      [{
        type: 'line',
        columns: { x: [1, 2], y: [1704067200000, 1706745600000] },
        encode: { x: 'x', y: 'y' },
      }],
      { x: { type: 'value', name: 'Depth' }, y: { type: 'time', name: 'When' } },
    );

    const [layer] = createMaidrFromEChart(chart, drawnChart(0, 1)).subplots[0][0].layers;

    expect((layer.data as LinePoint[][])[0][0]).toEqual({ x: 1, y: 1704067200000 });
    expect(layer.axes?.x?.label).toBe('Depth');
  });

  it('announces a date in local time when the chart draws in local time', () => {
    // ECharts' own default: `useUTC: false`. A local midnight read in UTC was
    // the day before east of Greenwich.
    const midnight = new Date(2024, 0, 1).getTime();
    const chart = fakeInstance(
      [{
        type: 'line',
        columns: { x: [midnight, midnight + 90 * 60 * 1000], y: [5, 7] },
        encode: { x: 'x', y: 'y' },
      }],
      { x: { type: 'time' } },
      { useUTC: false },
    );

    const [layer] = createMaidrFromEChart(chart, drawnChart(0, 1)).subplots[0][0].layers;

    expect((layer.data as LinePoint[][])[0].map(point => point.x)).toEqual([
      '2024-01-01',
      '2024-01-01 01:30:00',
    ]);
  });

  it('labels a scatter point on a category axis with its category, not a named point on a value axis', () => {
    const categorical = fakeInstance(
      [{
        type: 'scatter',
        names: ['a'],
        columns: { x: [0], y: [2] },
        encode: { x: 'x', y: 'y' },
      }],
      { x: { type: 'category' } },
    );
    const named = fakeInstance(
      [{
        type: 'scatter',
        names: ['Japan'],
        columns: { x: [1], y: [2] },
        encode: { x: 'x', y: 'y' },
      }],
      { x: { type: 'value' } },
    );

    const [labelled] = createMaidrFromEChart(categorical, drawnChart(1, 0)).subplots[0][0].layers;
    const [plain] = createMaidrFromEChart(named, drawnChart(1, 0)).subplots[0][0].layers;

    expect(labelled.data as ScatterPoint[]).toEqual([{ x: 0, y: 2, xLabel: 'a' }]);
    expect(plain.data as ScatterPoint[]).toEqual([{ x: 1, y: 2 }]);
  });

  it('leaves a value axis as the numbers it carries', () => {
    const chart = fakeInstance(
      [{
        type: 'line',
        columns: { x: [2025, 2026], y: [5, 7] },
        encode: { x: 'x', y: 'y' },
      }],
      { x: { type: 'value' } },
    );

    const [layer] = createMaidrFromEChart(chart, drawnChart(0, 1)).subplots[0][0].layers;

    expect((layer.data as LinePoint[][])[0].map(point => point.x)).toEqual([2025, 2026]);
  });
});

describe('a series with no name', () => {
  const segments = (ids: unknown[]): FakeSeries[] => ids.map(id => ({
    type: 'bar',
    names: ['2025', '2026'],
    columns: { [X]: [0, 1], y: [1, 2] },
    encode: { x: X, y: 'y' },
    options: { id, stack: 'bar' },
  }));

  it('is named by the id its author gave it', () => {
    const chart = fakeInstance(segments(['43:CNT:Widget', '43:CNT:Gizmo']));

    const [layer] = createMaidrFromEChart(chart, drawnChart(4, 0)).subplots[0][0].layers;

    expect(layer.type).toBe(TraceType.STACKED);
    expect((layer.data as SegmentedPoint[][]).map(row => row[0].z)).toEqual([
      '43:CNT:Widget',
      '43:CNT:Gizmo',
    ]);
  });

  it('is named by the column it draws when it has no id either, as a Metabase trend line', () => {
    const chart = fakeInstance(
      [
        { type: 'line', columns: { [X]: [0, 1], y: [1, 2] }, encode: { x: X, y: 'y' }, options: { id: '57:count' } },
        { type: 'line', columns: { [X]: [0, 1], '57:count_trend': [1.5, 1.6] }, encode: { x: X, y: '57:count_trend' } },
      ],
    );

    const layers = createMaidrFromEChart(chart, drawnChart(0, 2)).subplots[0][0].layers;

    expect(layers.map(layer => layer.name)).toEqual(['57:count', '57:count_trend']);
  });

  it('is not named by an id ECharts invented', () => {
    const chart = fakeInstance(segments(['\0series\u00000\u00000', undefined]));

    const [layer] = createMaidrFromEChart(chart, drawnChart(4, 0)).subplots[0][0].layers;

    expect((layer.data as SegmentedPoint[][]).map(row => row[0].z)).toEqual([
      'Series 1',
      'Series 2',
    ]);
  });
});

describe('a series that only carries labels', () => {
  it('is counted among the marks but not read, as Metabase\'s stack totals', () => {
    // A bar stacked on the real ones, holding the smallest positive number
    // there is, silent and with no symbol: the stack's total label.
    const segments: FakeSeries[] = ['58:CNT:Widget', '58:CNT:Gizmo'].map(id => ({
      type: 'bar',
      names: ['2025', '2026'],
      columns: { [X]: [0, 1], y: [2, 3] },
      encode: { x: X, y: 'y' },
      options: { id, stack: 'bar' },
    }));
    const total: FakeSeries = {
      type: 'bar',
      names: ['2025', '2026'],
      columns: { [X]: [0, 1], y: [5e-324, 5e-324] },
      encode: { x: X, y: 'y' },
      options: { id: 'bar_\0_positiveStackTotal', stack: 'bar', silent: true, symbolSize: 0 },
    };

    const [layer] = createMaidrFromEChart(fakeInstance([...segments, total]), drawnChart(6, 0))
      .subplots[0][0]
      .layers;

    expect(warnSpy).not.toHaveBeenCalled();
    expect((layer.data as SegmentedPoint[][]).map(row => row[0].z)).toEqual(['58:CNT:Widget', '58:CNT:Gizmo']);
    expect(layer.selectors).toHaveLength(2);
  });
});

describe('a box plot fed from a dataset', () => {
  it('reads its five numbers from the columns its encode names', () => {
    const summary = ['min', 'q1', 'median', 'q3', 'max'].map(part => `50:TOTAL\0${part}`);
    const columns: Column = { [X]: [0] };
    summary.forEach((column, index) => {
      columns[column] = [10 * (index + 1)];
    });
    const list = fakeInstance(
      [{ type: 'boxplot', names: ['Widget'], columns, encode: { x: X } }],
    );
    const chart: EChartsInstance = {
      getModel: () => {
        const model = list.getModel();
        return {
          ...model,
          eachSeries: callback => model.eachSeries((seriesModel, index) => {
            const data = seriesModel.getData();
            callback({ ...seriesModel, getData: () => ({ ...data, mapDimensionsAll: () => summary }) }, index);
          }),
        };
      },
    };

    const [layer] = createMaidrFromEChart(chart, drawnChart(0, 0)).subplots[0][0].layers;

    expect(layer.data).toEqual([
      expect.objectContaining({ z: 'Widget', min: 10, q1: 20, q2: 30, q3: 40, max: 50 }),
    ]);
  });
});

describe('marks painted out of declaration order', () => {
  it('are handed out in the order ECharts paints them, by z', () => {
    // Metabase's waterfall declares a label scatter (z 8) before its total
    // bar (z 2), and the bar's mark comes first in the drawing.
    const doc = new JSDOM('<!doctype html><body><div id="chart"></div></body>').window.document;
    const container = doc.getElementById('chart') as HTMLElement;
    container.innerHTML = '<svg><path id="bar" fill="#303D46"></path><path id="dot" fill="#b6d634"></path></svg>';
    const chart = fakeInstance(
      [
        { type: 'scatter', columns: { x: [0], y: [5] }, encode: { x: 'x', y: 'y' }, options: { id: 'labels', z: 8 } },
        { type: 'bar', names: ['Total'], columns: { x: [0], y: [150] }, encode: { x: 'x', y: 'y' }, options: { id: 'total' } },
      ],
    );

    const [bar] = createMaidrFromEChart(chart, container).subplots[0][0].layers;

    expect(container.querySelector((bar.selectors as string[])[0])?.id).toBe('bar');
  });
});

describe('a waterfall drawn with a custom series', () => {
  it('is read as the steps it ranges over, as Metabase draws one', () => {
    const steps: FakeSeries = {
      type: 'custom',
      names: ['Jan', 'Feb', 'Total'],
      columns: { [X]: [0, 1, 2], start: [0, 120, 0], end: [120, 80, 80] },
      encode: { x: X },
      options: { id: '49:DELTA' },
    };
    const list = fakeInstance([steps]);
    const chart: EChartsInstance = {
      getModel: () => {
        const model = list.getModel();
        return {
          ...model,
          eachSeries: callback => model.eachSeries((seriesModel, index) => {
            const data = seriesModel.getData();
            callback({ ...seriesModel, getData: () => ({ ...data, mapDimensionsAll: () => ['start', 'end'] }) }, index);
          }),
        };
      },
    };

    const [layer] = createMaidrFromEChart(chart, drawnChart(3, 0)).subplots[0][0].layers;

    expect(layer.type).toBe(TraceType.WATERFALL);
    expect(layer.data).toEqual([
      { x: 'Jan', start: 0, end: 120, delta: 120, kind: 'increase' },
      { x: 'Feb', start: 120, end: 80, delta: -40, kind: 'decrease' },
      { x: 'Total', start: 0, end: 80, delta: 80, kind: 'total' },
    ]);
    expect(layer.selectors).toHaveLength(3);
  });

  it('takes in the bar that only restates its total, as Metabase draws one', () => {
    const steps: FakeSeries = {
      type: 'custom',
      names: ['Jan', 'Total'],
      columns: { [X]: [0, 1], start: [0, 0], end: [120, 120] },
      encode: { x: X },
      options: { id: '49:DELTA' },
    };
    const total: FakeSeries = {
      type: 'bar',
      names: ['Jan', 'Total'],
      columns: { [X]: [0, 1], y: [Number.NaN, 120] },
      encode: { x: X, y: 'y' },
      options: { id: 'total' },
    };
    const list = fakeInstance([steps, total]);
    const chart: EChartsInstance = {
      getModel: () => {
        const model = list.getModel();
        return {
          ...model,
          eachSeries: callback => model.eachSeries((seriesModel, index) => {
            const data = seriesModel.getData();
            callback({ ...seriesModel, getData: () => ({ ...data, mapDimensionsAll: () => (seriesModel.subType === 'custom' ? ['start', 'end'] : ['y']) }) }, index);
          }),
        };
      },
    };

    const layers = createMaidrFromEChart(chart, drawnChart(3, 0)).subplots[0][0].layers;

    expect(warnSpy).not.toHaveBeenCalled();
    expect(layers.map(layer => layer.type)).toEqual([TraceType.WATERFALL]);
  });

  it('is not read when it draws anything but a range', () => {
    const chart = fakeInstance([
      { type: 'custom', columns: { x: [0], y: [400] }, encode: { x: 'x', y: 'y' }, options: { id: '\0_goal_line' } },
    ]);

    expect(() => createMaidrFromEChart(chart, drawnChart(0, 0))).toThrow(/Unsupported/);
  });
});

describe('Superset\'s helper series and names', () => {
  const T0 = 1704067200000;
  const MONTH = 2678400000;

  it('leaves an invisible line unread: a forecast\'s lower bound, a stream\'s baseline', () => {
    const line = (id: string, options: Record<string, unknown>): FakeSeries => ({
      type: 'line',
      columns: { x: [T0, T0 + MONTH], y: [1, 2] },
      encode: { x: 'x', y: 'y' },
      options: { id, name: 'SUM(amount)', ...options },
    });
    const chart = fakeInstance(
      [
        line('SUM(amount)__yhat_lower', { lineStyle: { opacity: 0 } }),
        line('SUM(amount)__yhat_upper', { lineStyle: { opacity: 0 }, areaStyle: { opacity: 0.2 } }),
        line('baseline', { name: 'baseline', silent: true, lineStyle: { opacity: 0 }, areaStyle: { opacity: 0 } }),
        line('SUM(amount)__yhat', {}),
      ],
      { x: { type: 'time' } },
    );

    const layers = createMaidrFromEChart(chart, drawnChart(2, 4)).subplots[0][0].layers;

    // The band keeps its line hidden but its fill shown, as every Superset
    // area does, so it is read.
    expect(layers.map(layer => layer.name)).toEqual(['SUM(amount)__yhat_upper', 'SUM(amount)__yhat']);
  });

  it('names series that share a name by the ids that tell them apart', () => {
    const chart = fakeInstance(
      ['SUM(amount)__yhat', 'SUM(amount)'].map(id => ({
        type: 'line',
        columns: { x: [T0], y: [1] },
        encode: { x: 'x', y: 'y' },
        options: { id, name: 'SUM(amount)' },
      })),
      { x: { type: 'time' } },
    );

    const layers = createMaidrFromEChart(chart, drawnChart(0, 2)).subplots[0][0].layers;

    expect(layers.map(layer => layer.name)).toEqual(['SUM(amount)__yhat', 'SUM(amount)']);
  });

  it('titles an untitled value axis with what the layer\'s one series measures', () => {
    const chart = fakeInstance(
      [{ type: 'line', columns: { x: [T0], y: [989.44] }, encode: { x: 'x', y: 'y' }, options: { name: 'SUM(amount)' } }],
      { x: { type: 'time' }, y: { type: 'value', name: '' } },
    );

    const [layer] = createMaidrFromEChart(chart, drawnChart(0, 1)).subplots[0][0].layers;

    expect(layer.axes?.y?.label).toBe('SUM(amount)');
    expect(layer.axes?.x?.label).toBeUndefined();
  });

  it('does not read a scatter datum stored as NaN, which ECharts makes of null', () => {
    const chart = fakeInstance(
      [{ type: 'scatter', columns: { x: [T0, T0 + MONTH], y: [5, Number.NaN] }, encode: { x: 'x', y: 'y' } }],
      { x: { type: 'time' } },
    );

    const [layer] = createMaidrFromEChart(chart, drawnChart(1, 0)).subplots[0][0].layers;

    expect(warnSpy).not.toHaveBeenCalled();
    expect(layer.data).toHaveLength(1);
  });

  it('reads a stack lifted by a transparent placeholder as a waterfall', () => {
    // Superset's waterfall: Assist, painted clear wherever it lifts, under
    // Increase, Decrease and Total, each holding a value only where it draws.
    const gap = Number.NaN;
    const names = [Date.UTC(2024, 0, 1), Date.UTC(2024, 1, 1), Date.UTC(2024, 2, 1)].map(String).concat('Total');
    const bar = (name: string, values: number[], clear = false): FakeSeries => ({
      type: 'bar',
      names,
      columns: { x: [0, 1, 2, 3], y: values },
      encode: { x: 'x', y: 'y' },
      options: { name, stack: 'stack', clear },
    });
    const series = [
      bar('Assist', [0, 60, 60, 0], true),
      bar('Increase', [100, gap, 30, gap]),
      bar('Decrease', [gap, 40, gap, gap]),
      bar('Total', [gap, gap, gap, 90]),
    ];
    const list = fakeInstance(series, {}, { useUTC: true });
    const chart: EChartsInstance = {
      getModel: () => {
        const model = list.getModel();
        return {
          ...model,
          eachSeries: callback => model.eachSeries((seriesModel, index) => {
            const data = seriesModel.getData();
            const clear = seriesModel.get('clear') === true;
            callback({
              ...seriesModel,
              getData: () => ({
                ...data,
                getItemVisual: (item: number) => ({ fill: clear && item > 0 ? 'transparent' : '#5ac189' }),
              }),
            }, index);
          }),
        };
      },
    };

    // Four visible bars and the placeholder's one zero-height bar at the start.
    const [layer] = createMaidrFromEChart(chart, drawnChart(5, 0)).subplots[0][0].layers;

    expect(warnSpy).not.toHaveBeenCalled();
    expect(layer.type).toBe(TraceType.WATERFALL);
    expect(layer.data).toEqual([
      { x: '2024-01-01', start: 0, end: 100, delta: 100, kind: 'increase' },
      { x: '2024-02-01', start: 100, end: 60, delta: -40, kind: 'decrease' },
      { x: '2024-03-01', start: 60, end: 90, delta: 30, kind: 'increase' },
      { x: 'Total', start: 0, end: 90, delta: 90, kind: 'total' },
    ]);
    expect(layer.selectors).toHaveLength(4);
  });
});

describe('a mark painted in hsla()', () => {
  it('is furniture when it is white, so an area keeps its outline', () => {
    // A Metabase area: one band, one stroke, and a hollow symbol per point
    // written `hsla(0, 0%, 100%, 1.00)` -- which counted as marks and cost
    // the chart its highlighting until the spelling was understood.
    const hollow = { 'fill': 'hsla(0, 0%, 100%, 1.00)', 'stroke': '#509EE3', 'stroke-width': '0' };
    const chart = fakeInstance(
      [
        {
          type: 'line',
          columns: { x: [1, 2, 3], y: [5, 7, 3] },
          encode: { x: 'x', y: 'y' },
          options: { areaStyle: { opacity: 0.3 } },
        },
        {
          type: 'bar',
          columns: { x: [1, 2, 3], y: [1, 2, 3] },
          encode: { x: 'x', y: 'y' },
        },
      ],
      { x: { type: 'value' } },
    );

    const layers = createMaidrFromEChart(
      chart,
      drawnChart(4, 1, [hollow, hollow, hollow]),
    ).subplots[0][0].layers;

    expect(warnSpy).not.toHaveBeenCalled();
    expect(layers.every(layer => layer.selectors !== undefined)).toBe(true);
  });
});
