import type { ChartJsChart, ChartJsData, ChartJsDataset, ChartJsOptions, ChartJsRuntimeScale } from '@adapters/chartjs/types';
import type { LinePoint } from '@type/grammar';
import { extractChartData, extractMaidrData } from '@adapters/chartjs/extractor';
import { TraceType } from '@type/grammar';

interface MockChartConfig {
  type: string;
  data: ChartJsData;
  options?: ChartJsOptions;
  /** Runtime (laid-out) scales; omitted to simulate pre-layout charts. */
  scales?: Record<string, ChartJsRuntimeScale>;
}

function createChart(config: MockChartConfig): ChartJsChart {
  return {
    canvas: { id: 'test-chart' } as unknown as HTMLCanvasElement,
    data: config.data,
    options: config.options ?? {},
    config: { type: config.type },
    ...(config.scales ? { scales: config.scales } : {}),
    getDatasetMeta: () => ({ data: [], type: config.type }),
    setActiveElements: () => {},
    update: () => {},
  };
}

describe('chart.js extractor', () => {
  describe('single-panel behavior (unchanged)', () => {
    it('emits a 1x1 subplot grid for a plain bar chart', () => {
      const chart = createChart({
        type: 'bar',
        data: {
          labels: ['A', 'B', 'C'],
          datasets: [{ label: 'Sales', data: [1, 2, 3] }],
        },
      });

      const { maidr, layerDatasetIndices } = extractChartData(chart);

      expect(maidr.subplots).toHaveLength(1);
      expect(maidr.subplots[0]).toHaveLength(1);
      const layer = maidr.subplots[0][0].layers[0];
      expect(layer.id).toBe('0');
      expect(layer.type).toBe(TraceType.BAR);
      expect(layerDatasetIndices.get('0')).toEqual([0]);
    });

    it('names a dataset in its layer\'s name and leaves the title to the chart', () => {
      // MAIDR reads a layer's title as the chart's: the pie titled "Fruit
      // Sales" was announced as "Title is Units Sold".
      const chart = createChart({
        type: 'pie',
        data: {
          labels: ['Apples', 'Bananas'],
          datasets: [{ label: 'Units Sold', data: [30, 50] }],
        },
        options: { plugins: { title: { display: true, text: 'Fruit Sales' } } },
      });

      const { maidr } = extractChartData(chart);
      const layer = maidr.subplots[0][0].layers[0];

      expect(maidr.title).toBe('Fruit Sales');
      expect(layer.title).toBeUndefined();
      expect(layer.name).toBe('Units Sold');
    });

    it.each([
      ['no title plugin', {}],
      ['an empty title', { plugins: { title: { display: true, text: '' } } }],
    ] as [string, ChartJsOptions][])('leaves the title out of a chart with %s', (_case, options) => {
      // The adapter called such a chart "Chart", which MAIDR read as its
      // title: "Title is Chart". With no title, `l t` says none is available,
      // as it does for an untitled chart from any other adapter.
      const chart = createChart({
        type: 'bar',
        data: { labels: ['A', 'B'], datasets: [{ label: 'Sales', data: [1, 2] }] },
        options,
      });

      const { maidr } = extractChartData(chart);

      expect(maidr).not.toHaveProperty('title');
    });

    it('keeps the title the plugin options give a chart with no title plugin', () => {
      const chart = createChart({
        type: 'bar',
        data: { labels: ['A', 'B'], datasets: [{ label: 'Sales', data: [1, 2] }] },
      });

      const { maidr } = extractChartData(chart, { title: 'Quarterly sales' });

      expect(maidr.title).toBe('Quarterly sales');
    });

    it.each<[string, ChartJsData, ChartJsOptions, TraceType | undefined]>([
      ['bar', { labels: ['A', 'B'], datasets: [{ label: 'Cash flow', data: [1, 2] }] }, {}, undefined],
      [
        'dumbbell',
        { labels: ['Japan', 'Spain'], datasets: [{ label: 'Cash flow', data: [[79, 84], [77, 83]] }] },
        { indexAxis: 'y' },
        TraceType.DUMBBELL,
      ],
      [
        'waterfall',
        { labels: ['Open', 'Sales', 'Close'], datasets: [{ label: 'Cash flow', data: [[0, 100], [100, 150], [0, 150]] }] },
        {},
        undefined,
      ],
    ])('names a %s dataset in its layer\'s name', (type, data, options, traceType) => {
      const chart = createChart({
        type: 'bar',
        data,
        options: { ...options, plugins: { title: { display: true, text: 'Quarterly Cash Flow' } } },
      });

      const { maidr } = extractChartData(chart, traceType ? { traceType } : undefined);
      const layer = maidr.subplots[0][0].layers[0];

      expect(layer.type).toBe(type);
      expect(maidr.title).toBe('Quarterly Cash Flow');
      expect(layer.title).toBeUndefined();
      expect(layer.name).toBe('Cash flow');
    });

    it('keeps a classic dual-axis chart (no stack option) as ONE subplot', () => {
      const chart = createChart({
        type: 'line',
        data: {
          labels: ['Jan', 'Feb'],
          datasets: [
            { label: 'Revenue', data: [10, 20] },
            { label: 'Growth', data: [1, 2], yAxisID: 'y2' },
          ],
        },
        options: {
          scales: {
            x: {},
            y: { title: { text: 'USD' } },
            y2: { title: { text: 'Percent' } },
          },
        },
      });

      const { maidr } = extractChartData(chart);

      expect(maidr.subplots).toHaveLength(1);
      expect(maidr.subplots[0]).toHaveLength(1);
      expect(maidr.subplots[0][0].layers).toHaveLength(1);
      expect(maidr.subplots[0][0].layers[0].id).toBe('0');
    });

    it('keeps overlapping same-kind runtime bands (dual axis) as ONE subplot', () => {
      const chart = createChart({
        type: 'line',
        data: {
          labels: ['Jan', 'Feb'],
          datasets: [
            { label: 'Revenue', data: [10, 20] },
            { label: 'Growth', data: [1, 2], yAxisID: 'y2' },
          ],
        },
        options: { scales: { x: {}, y: {}, y2: {} } },
        scales: {
          x: { axis: 'x', top: 400, bottom: 430, left: 40, right: 600 },
          y: { axis: 'y', top: 0, bottom: 400, left: 0, right: 40 },
          y2: { axis: 'y', top: 0, bottom: 400, left: 600, right: 640 },
        },
      });

      const { maidr } = extractChartData(chart);

      expect(maidr.subplots).toHaveLength(1);
      expect(maidr.subplots[0]).toHaveLength(1);
    });

    it('falls back to a single subplot when all datasets share one stacked scale', () => {
      const chart = createChart({
        type: 'line',
        data: {
          labels: ['Jan', 'Feb'],
          datasets: [{ label: 'Only', data: [1, 2] }],
        },
        options: {
          scales: {
            x: {},
            y: { stack: 'demo' },
            y2: { stack: 'demo' },
          },
        },
      });

      const { maidr } = extractChartData(chart);

      expect(maidr.subplots).toHaveLength(1);
      expect(maidr.subplots[0]).toHaveLength(1);
      expect(maidr.subplots[0][0].layers[0].id).toBe('0');
    });
  });

  describe('stepped line datasets', () => {
    const steppedChart = (
      stepped: ChartJsDataset['stepped'],
      options?: ChartJsOptions,
    ): ChartJsChart => createChart({
      type: 'line',
      data: {
        labels: ['a', 'b', 'c'],
        datasets: [{ label: 'Stage', data: [1, 1, 2], stepped }],
      },
      options,
    });

    it.each([
      ['before', 'hv'],
      ['after', 'vh'],
      ['middle', 'mid'],
    ] as const)('binds stepped %s as a step layer jumping %s', (stepped, direction) => {
      const layer = extractChartData(steppedChart(stepped)).maidr.subplots[0][0].layers[0];

      expect(layer.type).toBe(TraceType.STEP);
      expect(layer.stepDirection).toBe(direction);
      expect(layer.data as LinePoint[][]).toEqual([[
        { x: 'a', y: 1, z: 'Stage' },
        { x: 'b', y: 1, z: 'Stage' },
        { x: 'c', y: 2, z: 'Stage' },
      ]]);
    });

    it('reads the bare boolean as the before default it stands for', () => {
      const layer = extractChartData(steppedChart(true)).maidr.subplots[0][0].layers[0];

      expect(layer.type).toBe(TraceType.STEP);
      expect(layer.stepDirection).toBe('hv');
    });

    it.each([undefined, false] as const)('keeps an unstepped line a line (%s)', (stepped) => {
      const layer = extractChartData(steppedChart(stepped)).maidr.subplots[0][0].layers[0];

      expect(layer.id).toBe('0');
      expect(layer.type).toBe(TraceType.LINE);
      expect(layer.stepDirection).toBeUndefined();
    });

    it('falls back to the chart-wide elements.line default', () => {
      const chart = steppedChart(undefined, { elements: { line: { stepped: 'middle' } } });

      const layer = extractChartData(chart).maidr.subplots[0][0].layers[0];

      expect(layer.type).toBe(TraceType.STEP);
      expect(layer.stepDirection).toBe('mid');
    });

    it('lets a dataset\'s own setting win over the chart-wide default', () => {
      const chart = steppedChart(false, { elements: { line: { stepped: 'before' } } });

      expect(extractChartData(chart).maidr.subplots[0][0].layers[0].type).toBe(TraceType.LINE);
    });

    it('splits mixed datasets into layers that each route to their own data', () => {
      const chart = createChart({
        type: 'line',
        data: {
          labels: ['a', 'b'],
          datasets: [
            { label: 'Trend', data: [1, 2] },
            { label: 'Before', data: [3, 4], stepped: 'before' },
            { label: 'After', data: [5, 6], stepped: 'after' },
            { label: 'Trend 2', data: [7, 8] },
          ],
        },
      });

      const { maidr, layerDatasetIndices } = extractChartData(chart);

      const layers = maidr.subplots[0][0].layers;
      expect(layers.map(layer => [layer.id, layer.type, layer.stepDirection])).toEqual([
        ['0', TraceType.LINE, undefined],
        ['1', TraceType.STEP, 'hv'],
        ['2', TraceType.STEP, 'vh'],
      ]);
      // Each layer's MAIDR rows must route back to the datasets it holds, or
      // every highlight on a mixed chart lands on the wrong series.
      expect(layerDatasetIndices.get('0')).toEqual([0, 3]);
      expect(layerDatasetIndices.get('1')).toEqual([1]);
      expect(layerDatasetIndices.get('2')).toEqual([2]);
    });

    it('routes step rows to chart datasets inside an axis-stacked panel', () => {
      const chart = createChart({
        type: 'line',
        data: {
          labels: ['a', 'b'],
          datasets: [
            { label: 'Top line', data: [1, 2] },
            { label: 'Top step', data: [3, 4], stepped: 'before' },
            { label: 'Bottom', data: [5, 6], yAxisID: 'y2' },
          ],
        },
        options: {
          scales: { x: {}, y: { stack: 'panels' }, y2: { stack: 'panels' } },
        },
        scales: {
          x: { axis: 'x', left: 0, right: 400, top: 300, bottom: 320 },
          y: { axis: 'y', left: 0, right: 40, top: 0, bottom: 140 },
          y2: { axis: 'y', left: 0, right: 40, top: 160, bottom: 300 },
        },
      });

      const { maidr, layerDatasetIndices } = extractChartData(chart);

      // y-stacks are emitted bottom row first, so the two-layer panel is last.
      const topLayers = maidr.subplots[1][0].layers;
      expect(topLayers.map(layer => layer.type)).toEqual([TraceType.LINE, TraceType.STEP]);
      expect(layerDatasetIndices.get(topLayers[0].id)).toEqual([0]);
      expect(layerDatasetIndices.get(topLayers[1].id)).toEqual([1]);
    });
  });

  describe('axis-stacked panels', () => {
    const stackedLineChart = (scales?: Record<string, ChartJsRuntimeScale>): ChartJsChart =>
      createChart({
        type: 'line',
        data: {
          labels: ['Jan', 'Feb', 'Mar'],
          datasets: [
            { label: 'Price', data: [10, 20, 30] },
            { label: 'Volume', data: [1, 2, 3], yAxisID: 'y2' },
          ],
        },
        options: {
          scales: {
            x: { title: { text: 'Month' } },
            y: { stack: 'demo', stackWeight: 2, title: { text: 'Price ($)' } },
            y2: { stack: 'demo', stackWeight: 1, title: { text: 'Volume' } },
          },
        },
        scales,
      });

    it('splits y-stacked scales into an N rows x 1 col subplot grid', () => {
      const { maidr } = extractChartData(stackedLineChart());

      expect(maidr.subplots).toHaveLength(2);
      expect(maidr.subplots[0]).toHaveLength(1);
      expect(maidr.subplots[1]).toHaveLength(1);
    });

    it('leaves the figure title out when the chart has none, and still names each panel', () => {
      const { maidr } = extractChartData(stackedLineChart());

      expect(maidr).not.toHaveProperty('title');
      expect(maidr.subplots.flat().map(subplot => subplot.layers[0].title).sort())
        .toEqual(['Price ($)', 'Volume']);
    });

    it('gives every layer a figure-unique id and maps it to its datasets', () => {
      const { maidr, layerDatasetIndices } = extractChartData(stackedLineChart());

      // Rows are bottom-first: y2 (declared last = visually below) is row 0.
      const first = maidr.subplots[0][0].layers[0];
      const second = maidr.subplots[1][0].layers[0];
      expect(first.id).toBe('0_0');
      expect(second.id).toBe('1_0');
      expect(layerDatasetIndices.get('0_0')).toEqual([1]);
      expect(layerDatasetIndices.get('1_0')).toEqual([0]);
    });

    it('labels each panel with its OWN scale title and shares the index axis', () => {
      const { maidr } = extractChartData(stackedLineChart());

      const bottom = maidr.subplots[0][0].layers[0];
      const top = maidr.subplots[1][0].layers[0];
      expect(bottom.axes?.y).toEqual({ label: 'Volume' });
      expect(top.axes?.y).toEqual({ label: 'Price ($)' });
      expect(bottom.axes?.x).toEqual({ label: 'Month' });
      expect(top.axes?.x).toEqual({ label: 'Month' });
      // Panel display name (first layer title) comes from the scale title.
      expect(bottom.title).toBe('Volume');
      expect(top.title).toBe('Price ($)');
    });

    it('orders y-stack rows bottom-first by runtime band position, not declaration', () => {
      // y2's band is laid out ABOVE y's, so y (the bottom band) must be row 0:
      // the core maps Up Arrow to row+1 (matplotlib convention) and canvas
      // charts have no DOM geometry to auto-invert from, so bottom-first rows
      // are what keep Up moving visually up.
      const { maidr } = extractChartData(stackedLineChart({
        x: { axis: 'x', top: 400, bottom: 430, left: 40, right: 600 },
        y: { axis: 'y', top: 210, bottom: 400, left: 0, right: 40 },
        y2: { axis: 'y', top: 0, bottom: 200, left: 0, right: 40 },
      }));

      expect(maidr.subplots[0][0].layers[0].title).toBe('Price ($)');
      expect(maidr.subplots[1][0].layers[0].title).toBe('Volume');
      // Ids stay contiguous in emission (row) order.
      expect(maidr.subplots[0][0].layers[0].id).toBe('0_0');
      expect(maidr.subplots[1][0].layers[0].id).toBe('1_0');
    });

    it('emits the visually BOTTOM panel as row 0 in declaration-order fallback', () => {
      // Without runtime layout, declaration order stands in for top-to-bottom
      // on-canvas order, so the LAST declared y scale becomes row 0.
      const { maidr } = extractChartData(stackedLineChart());

      expect(maidr.subplots[0][0].layers[0].title).toBe('Volume');
      expect(maidr.subplots[1][0].layers[0].title).toBe('Price ($)');
    });

    it('detects stacked layout from disjoint runtime bands even without the stack option', () => {
      const chart = createChart({
        type: 'line',
        data: {
          labels: ['Jan', 'Feb'],
          datasets: [
            { label: 'Price', data: [10, 20] },
            { label: 'Volume', data: [1, 2], yAxisID: 'y2' },
          ],
        },
        options: { scales: { x: {}, y: {}, y2: {} } },
        scales: {
          x: { axis: 'x', top: 400, bottom: 430, left: 40, right: 600 },
          y: { axis: 'y', top: 0, bottom: 200, left: 0, right: 40 },
          y2: { axis: 'y', top: 210, bottom: 400, left: 0, right: 40 },
        },
      });

      const { maidr } = extractChartData(chart);

      expect(maidr.subplots).toHaveLength(2);
      expect(maidr.subplots[0]).toHaveLength(1);
    });

    it('splits x-stacked scales into a 1 row x N cols subplot grid', () => {
      const chart = createChart({
        type: 'line',
        data: {
          labels: ['a', 'b'],
          datasets: [
            { label: 'Left', data: [1, 2] },
            { label: 'Right', data: [3, 4], xAxisID: 'x2' },
          ],
        },
        options: {
          scales: {
            y: {},
            x: { stack: 'cols', title: { text: 'Left Panel' } },
            x2: { stack: 'cols', title: { text: 'Right Panel' } },
          },
        },
      });

      const { maidr } = extractChartData(chart);

      expect(maidr.subplots).toHaveLength(1);
      expect(maidr.subplots[0]).toHaveLength(2);
      expect(maidr.subplots[0][0].layers[0].title).toBe('Left Panel');
      expect(maidr.subplots[0][1].layers[0].title).toBe('Right Panel');
    });

    it('classifies stacked/dodged bars per panel from the panel\'s own scale', () => {
      const chart = createChart({
        type: 'bar',
        data: {
          labels: ['Q1', 'Q2'],
          datasets: [
            { label: 'East', data: [1, 2] },
            { label: 'West', data: [3, 4] },
            { label: 'North', data: [5, 6], yAxisID: 'y2' },
            { label: 'South', data: [7, 8], yAxisID: 'y2' },
          ],
        },
        options: {
          scales: {
            x: {},
            y: { stack: 'demo', stacked: true },
            y2: { stack: 'demo' },
          },
        },
      });

      const { maidr, layerDatasetIndices } = extractChartData(chart);

      // Bottom-first rows: y2 (declared last) is row 0, y is row 1.
      expect(maidr.subplots).toHaveLength(2);
      expect(maidr.subplots[0][0].layers[0].type).toBe(TraceType.DODGED);
      expect(maidr.subplots[1][0].layers[0].type).toBe(TraceType.STACKED);
      expect(layerDatasetIndices.get(maidr.subplots[0][0].layers[0].id)).toEqual([2, 3]);
      expect(layerDatasetIndices.get(maidr.subplots[1][0].layers[0].id)).toEqual([0, 1]);
    });

    it('reads each panel\'s scatter datasets as one cloud, mapped to original datasets', () => {
      const chart = createChart({
        type: 'scatter',
        data: {
          datasets: [
            { label: 'S1', data: [{ x: 1, y: 2 }] },
            { label: 'S2', data: [{ x: 3, y: 4 }] },
            { label: 'S3', data: [{ x: 5, y: 6 }], yAxisID: 'y2' },
          ],
        },
        options: {
          scales: {
            x: {},
            y: { stack: 'demo' },
            y2: { stack: 'demo' },
          },
        },
      });

      const { maidr, layerDatasetIndices } = extractChartData(chart);

      // Bottom-first rows: the y2 panel (declared last) is row 0. It holds one
      // dataset, which stays a plain layer; the y panel's two are one cloud.
      expect(maidr.subplots).toHaveLength(2);
      const [panelOne] = maidr.subplots[0][0].layers;
      const panelTwo = maidr.subplots[1][0].layers;
      expect(panelOne.id).toBe('0_0');
      expect(panelOne.scatterGroups).toBeUndefined();
      expect(panelTwo.map(l => l.id)).toEqual(['1_0']);
      expect(panelTwo[0].scatterGroups).toEqual({ levels: ['S1', 'S2'] });
      expect(layerDatasetIndices.get('0_0')).toEqual([2]);
      expect(layerDatasetIndices.get('1_0')).toEqual([0, 1]);
    });

    it('falls back to the first dataset label when a panel scale has no title', () => {
      const chart = createChart({
        type: 'line',
        data: {
          labels: ['Jan'],
          datasets: [
            { label: 'Price', data: [10] },
            { label: 'Volume', data: [1], yAxisID: 'y2' },
          ],
        },
        options: {
          scales: { x: {}, y: { stack: 'demo' }, y2: { stack: 'demo' } },
        },
      });

      const { maidr } = extractChartData(chart);

      // Bottom-first rows: the y2 panel (Volume) is row 0.
      expect(maidr.subplots[0][0].layers[0].title).toBe('Volume');
      expect(maidr.subplots[1][0].layers[0].title).toBe('Price');
    });

    it('still throws for unsupported chart types', () => {
      // A name no plugin will ever register, rather than a real one that is
      // merely unsupported today. This line has already moved twice --
      // 'radar' when radar landed, 'treemap' when treemap did (#1108) -- and
      // each move was prompted by a *failing* test rather than by noticing:
      // a supported type here asserts nothing about the default branch, and
      // fails quietly, since a dataset shaped for one plugin holds nothing
      // another can read and the reading returns no layers instead of
      // throwing. Naming a non-type is what stops the expiry.
      const chart = createChart({
        type: 'notAChartTypeAnyPluginRegisters',
        data: { datasets: [{ data: [1, 2] }] },
        options: {
          scales: { x: {}, y: { stack: 'demo' }, y2: { stack: 'demo' } },
        },
      });

      expect(() => extractChartData(chart)).toThrow(/unsupported chart type/);
    });
  });

  describe('default-scale resolution (Chart.js firstIDs semantics)', () => {
    it('folds datasets without a yAxisID into the FIRST declared y scale, not a phantom "y"', () => {
      const chart = createChart({
        type: 'line',
        data: {
          labels: ['Jan', 'Feb'],
          datasets: [
            // No yAxisID: Chart.js plots this on the first declared y scale
            // ('price'), NOT on a scale literally named 'y'.
            { label: 'Price', data: [10, 20] },
            { label: 'Volume', data: [1, 2], yAxisID: 'volume' },
          ],
        },
        options: {
          scales: {
            x: {},
            price: { axis: 'y', stack: 's', title: { text: 'Price ($)' } },
            volume: { axis: 'y', stack: 's', title: { text: 'Volume' } },
          },
        },
      });

      const { maidr, layerDatasetIndices } = extractChartData(chart);

      // Exactly two panels — no ghost 'y' subplot. Bottom-first rows put the
      // volume panel (declared last) at row 0 and price at row 1.
      expect(maidr.subplots).toHaveLength(2);
      expect(maidr.subplots[0][0].layers[0].title).toBe('Volume');
      const pricePanel = maidr.subplots[1][0].layers[0];
      expect(pricePanel.title).toBe('Price ($)');
      expect(pricePanel.axes?.y).toEqual({ label: 'Price ($)' });
      expect(layerDatasetIndices.get(pricePanel.id)).toEqual([0]);
    });

    it('keeps a 2-band chart at 2 panels when another dataset targets the default scale explicitly', () => {
      const chart = createChart({
        type: 'line',
        data: {
          labels: ['Jan', 'Feb'],
          datasets: [
            { label: 'Bid', data: [10, 20] }, // defaults to 'price'
            { label: 'Ask', data: [11, 21], yAxisID: 'price' },
            { label: 'Volume', data: [1, 2], yAxisID: 'volume' },
          ],
        },
        options: {
          scales: {
            x: {},
            price: { axis: 'y', stack: 's', title: { text: 'Price ($)' } },
            volume: { axis: 'y', stack: 's', title: { text: 'Volume' } },
          },
        },
      });

      const { maidr, layerDatasetIndices } = extractChartData(chart);

      expect(maidr.subplots).toHaveLength(2);
      const pricePanel = maidr.subplots[1][0].layers[0];
      expect(pricePanel.title).toBe('Price ($)');
      expect(layerDatasetIndices.get(pricePanel.id)).toEqual([0, 1]);
    });

    it('resolves the default to the first DECLARED y scale even when a scale named "y" comes later', () => {
      const chart = createChart({
        type: 'line',
        data: {
          labels: ['Jan', 'Feb'],
          datasets: [
            { label: 'Upper', data: [10, 20] }, // defaults to 'upper', not 'y'
            { label: 'Lower', data: [1, 2], yAxisID: 'y' },
          ],
        },
        options: {
          scales: {
            x: {},
            upper: { axis: 'y', stack: 's', title: { text: 'Upper Panel' } },
            y: { stack: 's', title: { text: 'Lower Panel' } },
          },
        },
      });

      const { maidr, layerDatasetIndices } = extractChartData(chart);

      expect(maidr.subplots).toHaveLength(2);
      const upperPanel = maidr.subplots[1][0].layers[0];
      expect(upperPanel.title).toBe('Upper Panel');
      expect(layerDatasetIndices.get(upperPanel.id)).toEqual([0]);
    });
  });

  describe('stack-group matching (position + stack name)', () => {
    const dualAxisData: ChartJsData = {
      labels: ['Jan', 'Feb'],
      datasets: [
        { label: 'Revenue', data: [10, 20] },
        { label: 'Growth', data: [1, 2], yAxisID: 'y2' },
      ],
    };

    it('keeps scales with DIFFERENT stack names as a single subplot', () => {
      // Chart.js keys layout stacks by position + stack name, so 'a' and 'b'
      // never band together — this renders as a classic dual-axis overlay.
      const chart = createChart({
        type: 'line',
        data: dualAxisData,
        options: {
          scales: {
            x: {},
            y: { position: 'left', stack: 'a' },
            y2: { position: 'right', stack: 'b' },
          },
        },
      });

      const { maidr } = extractChartData(chart);

      expect(maidr.subplots).toHaveLength(1);
      expect(maidr.subplots[0]).toHaveLength(1);
    });

    it('keeps the same stack name at different positions (left/right) as a single subplot', () => {
      const chart = createChart({
        type: 'line',
        data: dualAxisData,
        options: {
          scales: {
            x: {},
            y: { position: 'left', stack: 'a' },
            y2: { position: 'right', stack: 'a' },
          },
        },
        scales: {
          x: { axis: 'x', top: 400, bottom: 430, left: 40, right: 600 },
          y: { axis: 'y', position: 'left', top: 0, bottom: 400, left: 0, right: 40 },
          y2: { axis: 'y', position: 'right', top: 0, bottom: 400, left: 600, right: 640 },
        },
      });

      const { maidr } = extractChartData(chart);

      expect(maidr.subplots).toHaveLength(1);
      expect(maidr.subplots[0]).toHaveLength(1);
    });

    it('falls back to the RUNTIME position when the scale options omit it', () => {
      const chart = createChart({
        type: 'line',
        data: dualAxisData,
        options: {
          scales: {
            x: {},
            y: { stack: 'a' },
            y2: { stack: 'a' },
          },
        },
        scales: {
          x: { axis: 'x', top: 400, bottom: 430, left: 40, right: 600 },
          y: { axis: 'y', position: 'left', top: 0, bottom: 400, left: 0, right: 40 },
          y2: { axis: 'y', position: 'right', top: 0, bottom: 400, left: 600, right: 640 },
        },
      });

      const { maidr } = extractChartData(chart);

      expect(maidr.subplots).toHaveLength(1);
      expect(maidr.subplots[0]).toHaveLength(1);
    });
  });

  describe('pie and doughnut charts', () => {
    const pieData: ChartJsData = {
      labels: ['Apples', 'Bananas', 'Cherries'],
      datasets: [{ label: 'Units', data: [30, 50, 20] }],
    };

    it.each(['pie', 'doughnut'])('emits a flat PiePoint[] layer for a %s chart', (type) => {
      const { maidr, layerDatasetIndices } = extractChartData(createChart({ type, data: pieData }));

      const layer = maidr.subplots[0][0].layers[0];
      expect(layer.type).toBe(TraceType.PIE);
      expect(layer.name).toBe('Units');
      // Flat, never nested, and with no producer-authored percentage.
      expect(layer.data).toEqual([
        { x: 'Apples', y: 30 },
        { x: 'Bananas', y: 50 },
        { x: 'Cherries', y: 20 },
      ]);
      expect(layer.orientation).toBeUndefined();
      expect(layerDatasetIndices.get('0')).toEqual([0]);
    });

    it('carries a rotated start over and says nothing for the default', () => {
      // Chart.js sweeps clockwise from `rotation` degrees past the top, the
      // grammar's own convention, so the number is the layer's `startAngle`.
      const rotated = extractChartData(
        createChart({ type: 'pie', data: pieData, options: { rotation: -90 } }),
      );
      const plain = extractChartData(createChart({ type: 'pie', data: pieData }));

      expect(rotated.maidr.subplots[0][0].layers[0].startAngle).toBe(-90);
      expect(plain.maidr.subplots[0][0].layers[0].startAngle).toBeUndefined();
      expect(plain.maidr.subplots[0][0].layers[0].direction).toBeUndefined();
    });

    it('names the axes for a chart that has no scales to read', () => {
      const { maidr } = extractChartData(createChart({ type: 'pie', data: pieData }));

      // Without this the core would fall back to announcing "X is Apples".
      const layer = maidr.subplots[0][0].layers[0];
      expect(layer.axes?.x).toEqual({ label: 'Category' });
      expect(layer.axes?.y).toEqual({ label: 'Value' });
    });

    it('honours the plugin axis overrides', () => {
      const { maidr } = extractChartData(
        createChart({ type: 'pie', data: pieData }),
        { axes: { x: 'Fruit', y: 'Units sold' } },
      );

      const layer = maidr.subplots[0][0].layers[0];
      expect(layer.axes?.x).toEqual({ label: 'Fruit' });
      expect(layer.axes?.y).toEqual({ label: 'Units sold' });
    });

    it('skips gap markers rather than announcing them as measured zeros', () => {
      const { maidr } = extractChartData(createChart({
        type: 'pie',
        data: {
          labels: ['Apples', 'Bananas', 'Cherries'],
          datasets: [{ data: [30, null, 20] }],
        },
      }));

      expect(maidr.subplots[0][0].layers[0].data).toEqual([
        { x: 'Apples', y: 30 },
        { x: 'Cherries', y: 20 },
      ]);
    });

    it('gives each concentric ring its own layer and dataset', () => {
      const { maidr, layerDatasetIndices } = extractChartData(createChart({
        type: 'doughnut',
        data: {
          labels: ['A', 'B'],
          datasets: [
            { label: 'Inner', data: [1, 2] },
            { label: 'Outer', data: [3, 4] },
          ],
        },
      }));

      // Chart.js draws a second dataset as its own ring with its own total, so
      // the two must not be merged into one pie.
      const layers = maidr.subplots[0][0].layers;
      expect(layers.map(l => l.id)).toEqual(['0', '1']);
      expect(layers.map(l => l.name)).toEqual(['Inner', 'Outer']);
      expect(layerDatasetIndices.get('1')).toEqual([1]);
    });

    it('names a ring labelled with a number by its digits, and an unlabelled one not at all', () => {
      // A layer's name has to be a string: MAIDR trims it as it reads the
      // layer, so the number 2024 would stop the chart from loading.
      const chart = createChart({
        type: 'doughnut',
        data: {
          labels: ['Apples', 'Bananas'],
          datasets: [
            { label: 2024 as unknown as string, data: [30, 50] },
            { label: '', data: [20, 40] },
          ],
        },
      });

      const layers = extractChartData(chart).maidr.subplots[0][0].layers;

      expect(layers.map(layer => layer.name)).toEqual(['2024', undefined]);
    });
  });

  describe('extractMaidrData wrapper', () => {
    it('returns the same schema shape as extractChartData().maidr', () => {
      const chart = createChart({
        type: 'line',
        data: {
          labels: ['Jan'],
          datasets: [
            { label: 'Price', data: [10] },
            { label: 'Volume', data: [1], yAxisID: 'y2' },
          ],
        },
        options: {
          scales: { x: {}, y: { stack: 'demo' }, y2: { stack: 'demo' } },
        },
      });

      const maidr = extractMaidrData(chart);

      expect(maidr.subplots).toHaveLength(2);
      expect(maidr.subplots[0][0].layers[0].id).toBe('0_0');
    });
  });
  describe('bubble charts', () => {
    it('carries the radius as z so the size dimension is announced', () => {
      // A Chart.js bubble datum is {x, y, r}, and r is usually the reason the
      // chart is a bubble chart: population, market cap, sample size. Routing
      // it through the scatter extractor used to read x and y and drop r
      // entirely, so the chart was described as if it only ever had two
      // variables -- a wrong reading rather than a partial one (#813).
      const chart = createChart({
        type: 'bubble',
        data: {
          datasets: [{
            label: 'Countries',
            data: [
              { x: 1, y: 2, r: 30 },
              { x: 3, y: 4, r: 5 },
            ],
          }],
        },
      });

      const maidr = extractMaidrData(chart);
      const layer = maidr.subplots[0][0].layers[0];

      expect(layer.type).toBe(TraceType.SCATTER);
      expect(layer.data).toEqual([
        { x: 1, y: 2, z: 30 },
        { x: 3, y: 4, z: 5 },
      ]);
    });

    it('names the size dimension so the value is not announced bare', () => {
      const chart = createChart({
        type: 'bubble',
        data: { datasets: [{ label: 'Countries', data: [{ x: 1, y: 2, r: 30 }] }] },
      });

      const layer = extractMaidrData(chart).subplots[0][0].layers[0];

      expect(layer.axes?.z).toEqual({ label: 'Size' });
    });

    it('lets the page name the size dimension itself', () => {
      // Chart.js has no scale for r, so unlike x and y there is no axis title
      // to read the real variable name off. Only the author knows it.
      const chart = createChart({
        type: 'bubble',
        data: { datasets: [{ label: 'Countries', data: [{ x: 1, y: 2, r: 30 }] }] },
      });

      const layer = extractMaidrData(chart, { axes: { z: 'Population' } })
        .subplots[0][0]
        .layers[0];

      expect(layer.axes?.z).toEqual({ label: 'Population' });
    });

    it('leaves a plain scatter with no z axis at all', () => {
      // The same extractor serves both. A z axis on a chart with no third
      // variable would announce a label for something that is not there.
      const chart = createChart({
        type: 'scatter',
        data: { datasets: [{ label: 'Points', data: [{ x: 1, y: 2 }, { x: 3, y: 4 }] }] },
      });

      const layer = extractMaidrData(chart).subplots[0][0].layers[0];

      expect(layer.axes?.z).toBeUndefined();
      expect(layer.data).toEqual([{ x: 1, y: 2 }, { x: 3, y: 4 }]);
    });

    it('keeps a bubble with no radius indistinguishable from a scatter point', () => {
      // Chart.js tolerates a mixed dataset; a datum without r has no size to
      // report, and inventing one would be worse than omitting it.
      const chart = createChart({
        type: 'bubble',
        data: { datasets: [{ label: 'Mixed', data: [{ x: 1, y: 2, r: 8 }, { x: 3, y: 4 }] }] },
      });

      const layer = extractMaidrData(chart).subplots[0][0].layers[0];

      expect(layer.data).toEqual([{ x: 1, y: 2, z: 8 }, { x: 3, y: 4 }]);
      // One radius-less point must not suppress the label for the whole
      // layer: the other point in this dataset does carry a size, and it is
      // the layer that owns the axis.
      expect(layer.axes?.z).toEqual({ label: 'Size' });
    });
  });

  describe('scatter series as one cloud', () => {
    const series = (extra: Partial<ChartJsDataset>[] = [{}, {}]): ChartJsData => ({
      datasets: [
        { label: 'Adelie', data: [{ x: 1, y: 2 }, { x: 3, y: 4 }], ...extra[0] },
        { label: 'Gentoo', data: [{ x: 5, y: 6 }], ...extra[1] },
      ],
    });

    it('folds the datasets into one layer whose points name their dataset', () => {
      // "Colour = series" is one cloud split by a legend. A layer per dataset
      // never lets the reader hear the cloud; one layer with the dataset's
      // name on each point gets the whole cloud and a view per series.
      const chart = createChart({ type: 'scatter', data: series() });

      const { maidr, layerDatasetIndices } = extractChartData(chart);
      const layers = maidr.subplots[0][0].layers;

      expect(layers).toHaveLength(1);
      expect(layers[0].type).toBe(TraceType.SCATTER);
      // The cloud is not any one series, so it takes no dataset's name.
      expect(layers[0].name).toBeUndefined();
      expect(layers[0].scatterGroups).toEqual({ levels: ['Adelie', 'Gentoo'] });
      expect(layers[0].data).toEqual([
        { x: 1, y: 2, zGroup: 'Adelie' },
        { x: 3, y: 4, zGroup: 'Adelie' },
        { x: 5, y: 6, zGroup: 'Gentoo' },
      ]);
      expect(layerDatasetIndices.get(layers[0].id)).toEqual([0, 1]);
    });

    it('keeps the cluster a datum names beside its series', () => {
      const chart = createChart({
        type: 'scatter',
        data: series([{ data: [{ x: 1, y: 2, cluster: 1 }, { x: 3, y: 4, cluster: null }] }, { data: [{ x: 5, y: 6, cluster: 'B' }] }]),
      });

      expect(extractMaidrData(chart).subplots[0][0].layers[0].data).toStrictEqual([
        { x: 1, y: 2, cluster: 1, zGroup: 'Adelie' },
        { x: 3, y: 4, zGroup: 'Adelie' },
        { x: 5, y: 6, cluster: 'B', zGroup: 'Gentoo' },
      ]);
    });

    it('names the legend by the title Chart.js draws over it', () => {
      const shown = createChart({
        type: 'scatter',
        data: series(),
        options: { plugins: { legend: { title: { display: true, text: 'Species' } } } },
      });
      // Chart.js ignores a title that is not displayed, so it names nothing.
      const unshown = createChart({
        type: 'scatter',
        data: series(),
        options: { plugins: { legend: { title: { text: 'Species' } } } },
      });

      expect(extractMaidrData(shown).subplots[0][0].layers[0].scatterGroups)
        .toEqual({ levels: ['Adelie', 'Gentoo'], label: 'Species' });
      expect(extractMaidrData(unshown).subplots[0][0].layers[0].scatterGroups)
        .toEqual({ levels: ['Adelie', 'Gentoo'] });
    });

    it('keeps a bubble\'s radius beside its series', () => {
      // Size is a measurement and the dataset a category: z and zGroup.
      const chart = createChart({
        type: 'bubble',
        data: {
          datasets: [
            { label: 'Europe', data: [{ x: 1, y: 2, r: 30 }] },
            { label: 'Asia', data: [{ x: 3, y: 4, r: 5 }] },
          ],
        },
      });

      const layer = extractMaidrData(chart, { axes: { z: 'Population' } }).subplots[0][0].layers[0];

      expect(layer.axes?.z).toEqual({ label: 'Population' });
      expect(layer.scatterGroups).toEqual({ levels: ['Europe', 'Asia'] });
      expect(layer.data).toEqual([
        { x: 1, y: 2, z: 30, zGroup: 'Europe' },
        { x: 3, y: 4, z: 5, zGroup: 'Asia' },
      ]);
    });

    it('leaves a single dataset without a legend of one', () => {
      const chart = createChart({
        type: 'scatter',
        data: { datasets: [{ label: 'Points', data: [{ x: 1, y: 2 }] }] },
      });

      const layer = extractMaidrData(chart).subplots[0][0].layers[0];

      expect(layer.name).toBe('Points');
      expect(layer.scatterGroups).toBeUndefined();
      expect(layer.data).toEqual([{ x: 1, y: 2 }]);
    });

    it.each<[string, Partial<ChartJsDataset>[]]>([
      ['a dataset on another scale', [{}, { yAxisID: 'y2' }]],
      ['a dataset drawn as another type', [{}, { type: 'line' }]],
      ['a hidden dataset', [{}, { hidden: true }]],
      ['a dataset with no label', [{}, { label: undefined }]],
      ['a label that is a colour', [{}, { label: '#ff0000' }]],
      ['two datasets with one label', [{}, { label: 'Adelie' }]],
      ['a dataset that declares its own reading', [{}, { maidr: { type: 'point' } } as Partial<ChartJsDataset>]],
    ])('keeps a layer per dataset with %s', (_case, extra) => {
      // Anything that makes the datasets more than a legend: their points do
      // not share a reading, or the legend does not tell them apart.
      const chart = createChart({ type: 'scatter', data: series(extra) });

      const layers = extractMaidrData(chart).subplots[0][0].layers;

      expect(layers.map(layer => layer.id)).toEqual(['0', '1']);
      for (const layer of layers) {
        expect(layer.scatterGroups).toBeUndefined();
        expect((layer.data as { zGroup?: string }[]).every(point => point.zGroup === undefined)).toBe(true);
      }
    });

    it('keeps a layer per dataset when Chart.js reports one as not drawn', () => {
      // A legend click hides a dataset without touching `dataset.hidden`.
      const chart = {
        ...createChart({ type: 'scatter', data: series() }),
        isDatasetVisible: (index: number) => index !== 1,
      };

      expect(extractMaidrData(chart).subplots[0][0].layers).toHaveLength(2);
    });

    it('leaves a chart-wide volcano as the layers it declared', () => {
      const chart = createChart({ type: 'scatter', data: series() });

      const layers = extractMaidrData(chart, { traceType: TraceType.VOLCANO }).subplots[0][0].layers;

      expect(layers.map(layer => layer.type)).toEqual([TraceType.VOLCANO, TraceType.VOLCANO]);
    });
  });
});
