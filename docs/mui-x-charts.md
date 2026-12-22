# MUI X Charts Integration

MAIDR provides a dedicated adapter for [MUI X Charts](https://mui.com/x/react-charts/) (`@mui/x-charts`) that makes MUI charts accessible without describing the data a second time. Wrap your chart with `<MaidrMuiCharts>`: the adapter reads the `series`, `xAxis`, `yAxis`, `dataset` and `layout` props the chart was given, and finds the rendered marks through the `data-series` attributes and class names MUI X stamps on its SVG. The chart itself is never modified.

## Installation

```bash
npm install maidr@latest @mui/x-charts
```

MUI X Charts v9 is supported. The Pro charts (`Heatmap`, `FunnelChart`, `SankeyChart`) come from `@mui/x-charts-pro` v9, under MUI's own license. MAIDR requires React 18 or 19 as a peer dependency, and MUI X Charts needs `@mui/material` and Emotion:

```bash
npm install react react-dom @mui/material @emotion/react @emotion/styled
```

## Quick Start

Import `MaidrMuiCharts` from `maidr/mui-x-charts` and wrap your chart:

```tsx
import { BarChart } from '@mui/x-charts/BarChart';
import { MaidrMuiCharts } from 'maidr/mui-x-charts';

function AccessibleBarChart() {
  return (
    <MaidrMuiCharts id="sales-chart" title="Quarterly Revenue">
      <BarChart
        width={600}
        height={360}
        xAxis={[{ scaleType: 'band', data: ['Q1', 'Q2', 'Q3', 'Q4'], label: 'Quarter' }]}
        yAxis={[{ label: 'Revenue ($)' }]}
        series={[{ data: [4200, 5800, 3900, 7100], label: 'Revenue' }]}
      />
    </MaidrMuiCharts>
  );
}
```

Give the chart a `width`. Without one, an MUI X chart sizes itself to its container, and MAIDR's plot is only as wide as the chart inside it, so the two shrink each other to a sliver. The adapter says so in the console when a chart has no `width`.

Axis labels come from each axis' `label`, series names from each series' `label`, and category names from the band axis' `data` (or its `dataKey` column of the `dataset`), formatted with the axis' `valueFormatter` when it has one. A series `label` that is empty or only whitespace counts as no label, since MUI X draws it as a legend swatch with no name beside it, and a padded one is read without its padding.

## Props Reference

### `<MaidrMuiCharts>`

| Prop | Type | Required | Description |
|------|------|----------|-------------|
| `id` | `string` | Yes | Unique identifier for the chart (used for DOM IDs). |
| `children` | `ReactNode` | Yes | One MUI X chart element (any component in the tables below), optionally inside plain wrapper elements. |
| `title` | `string` | No | Chart title displayed in text descriptions. MUI X charts have no title of their own. |
| `subtitle` | `string` | No | Chart subtitle. |
| `caption` | `string` | No | Chart caption. |
| `chartType` | `'bar' \| 'line' \| 'scatter' \| 'pie' \| 'sparkline' \| 'gauge' \| 'radar' \| 'heatmap' \| 'funnel' \| 'sankey'` | No | Which chart `children` is. Only needed when neither the component's name nor the rendered SVG says so. |
| `percentileBands` | `{ median: string; bands: { series: string; lower: number; upper: number }[]; title?: string; name?: string }[]` | No | A `LineChart`'s fan charts: the median's series and each band's stacked `area` series, by `id` or `label`. See [Fan Chart](#fan-chart-experimental). |
| `xClusters`, `yClusters` | `Record<string, string> \| (string \| null)[]` | No | The cluster of each column and row of a heatmap. See [Clustered heatmap](#clustered-heatmap). |

The kind of chart is read from the component's name (`BarChart`, `LineChart`, `ScatterChart`, `PieChart`, `SparkLineChart`, `Gauge`, `RadarChart`, `Heatmap`, `FunnelChart`, `SankeyChart`, and their `Pro`/`Premium` variants). A production build that minifies the name away still works: the adapter then reads the kind from the class names MUI puts on the rendered plot.

`<MaidrMuiCharts>` turns off MUI X's own keyboard navigation on the chart (`disableKeyboardNavigation`), which would otherwise add a second tab stop answering the same arrow keys. Set the prop on the chart yourself to decide otherwise. With the hook, set it on the chart you render.

## Supported Chart Types

### Stable chart types

| Chart | MUI X component | Highlight | Notes |
|---|---|---|---|
| Bar chart | `BarChart` | ✅ | One series. A `null` value draws no bar and is left out. |
| Grouped bar chart | `BarChart` | ✅ | Several series without a `stack`. |
| Stacked bar chart | `BarChart` | ✅ | Series sharing a `stack` id. |
| Normalized bar | `BarChart` | ✅ | A stack whose `stackOffset` is `'expand'`. |
| Horizontal bar | `BarChart` | ✅ | `layout="horizontal"`; the categories are read from the y axis. |
| Line chart | `LineChart` | ✅ | Every series is one line of a multi-line layer. A `null` value is a gap. Each point names its series by its `label`, or as `Series 1`, `Series 2` and so on when there are several; a lone line without a `label`, like a sparkline's, names none. |
| Step chart | `LineChart` | ✅ | Series with `curve: 'stepAfter'`, `'stepBefore'` or `'step'`. |
| Scatter plot | `ScatterChart` | ✅ | One layer; with several series, each point names its series and MAIDR adds a view per series (Page Up / Page Down). A value sized or coloured through a `zAxis` is read as a third value. A point outside an explicit axis `min`/`max` is not drawn, and is left out. |
| Pie / doughnut | `PieChart` | ⚠️ | A doughnut is the same component with an `innerRadius`. Several series (nested rings) become one layer per ring. See the notes below for sorted and partial pies. |
| Sparkline | `SparkLineChart` | ✅ | Read as the line (or, with `plotType="bar"`, the bar chart) it draws; `curve` as a `LineChart`'s. With `area`, it is the experimental area chart below. |
| Heatmap | `Heatmap` (Pro) | ✅ | The first series, as MUI draws it; the first y category is the top row, and an axis without `data` is numbered from 0. A cell the data leaves out, or leaves without a value, is announced as a gap; every cell MUI draws (its `zAxis` colour map gives it a colour) is outlined. |

### Experimental chart types

These may change without a deprecation period; see [Trace type stability](SCHEMA.md#trace-type-stability).

| Chart | MUI X component | Highlight | Notes |
|---|---|---|---|
| Area chart [experimental] | `LineChart` | ✅ | Series with `area: true` and no `stack`. |
| Stacked area [experimental] | `LineChart` | ✅ | Series sharing a `stack` id, filled or not: MUI draws each at the running total. |
| 100% stacked area [experimental] | `LineChart` | ✅ | A stack whose `stackOffset` is `'expand'`. |
| Gauge [experimental] | `Gauge` | ✅ | `value` on a dial from `valueMin` (0) to `valueMax` (100); the filled arc is outlined. |
| Radar chart [experimental] | `RadarChart` | ✅ | One row per series, one column per `radar.metrics` spoke. A radar draws no axis titles, so each point is read as its metric and its value: "Metric is Speed, Value is 80". Each point names its series by its `label`, or as `Series 1`, `Series 2` and so on when there are several; a lone series without a `label` names none. |
| Funnel chart [experimental] | `FunnelChart` (Pro) | ✅ | One layer per series, stages in data order, named by each item's `label` or else `categoryAxis.categories`. The default vertical funnel draws each value as a width. |
| Sankey [experimental] | `SankeyChart` (Pro) | ✅ | One flow per link, named by its nodes' `label`s (or ids; a label two nodes share is followed by the id). Two links between the same pair of nodes are both read, but not outlined. |
| Percentile band (fan chart) [experimental] | `LineChart` | ✅ | A median line and bands drawn as stacked `area` series, named in `percentileBands`; see [Fan Chart](#fan-chart-experimental). |
| Precision-recall curve [experimental] | `LineChart` | ✅ | Read off the axes: the x axis `label` exactly `Recall`, the y axis `Precision` (case aside), and every point from 0 to 1. Anything else, rates in percent included, stays a line. |

### Notes on these chart types

- A bar chart mixing stacked and unstacked series, or holding two stacks, becomes one layer per stack group.
- A bar with no value is not drawn, and is announced as a gap in a grouped or stacked chart. A bar lying wholly outside an explicit value-axis `min`/`max` is culled by MUI, and is not outlined.
- A pie with `sortingValues` is read in the order its slices are drawn round the dial, but not outlined: its arcs stay in data order in the page.
- A pie that does not go all the way round (`endAngle - startAngle` below 360) is read as if it did, so the clock position of each slice is approximate.
- `renderer="svg-batch"` (and, for a scatter, `"svg-progressive"`) draws no element per mark, so nothing is outlined. Audio, text and braille are unaffected. The adapter warns in the console.
- Charts built with the composition API (`<ChartsContainer>` with series of several types) are left unread, with a console warning.
- Console warnings name the chart by its `id`, once per chart.
- `SparkLineChart` accepts `disableKeyboardNavigation` but, as of MUI X 9.14, does not pass it on, so a sparkline keeps MUI's own tab stop beside MAIDR's.

## Data Examples by Chart Type

### Stable chart types

#### Bar Chart

```tsx
<MaidrMuiCharts id="bar-example" title="Quarterly Revenue">
  <BarChart
    width={600}
    height={360}
    xAxis={[{ scaleType: 'band', data: ['Q1', 'Q2', 'Q3', 'Q4'], label: 'Quarter' }]}
    yAxis={[{ label: 'Revenue ($)' }]}
    series={[{ data: [4200, 5800, 3900, 7100], label: 'Revenue' }]}
  />
</MaidrMuiCharts>
```

#### Grouped Bar Chart

Series can read from a shared `dataset` through `dataKey`:

```tsx
const dataset = [
  { quarter: 'Q1', north: 42, south: 31 },
  { quarter: 'Q2', north: 58, south: 44 },
];

<MaidrMuiCharts id="grouped-example" title="Units Sold by Region">
  <BarChart
    width={600}
    height={360}
    dataset={dataset}
    xAxis={[{ scaleType: 'band', dataKey: 'quarter', label: 'Quarter' }]}
    series={[
      { dataKey: 'north', label: 'North' },
      { dataKey: 'south', label: 'South' },
    ]}
  />
</MaidrMuiCharts>
```

#### Stacked Bar Chart

```tsx
<MaidrMuiCharts id="stacked-example" title="Electricity Generation by Source">
  <BarChart
    width={600}
    height={360}
    xAxis={[{ scaleType: 'band', data: ['2021', '2022', '2023'], label: 'Year' }]}
    series={[
      { data: [120, 135, 150], label: 'Solar', stack: 'total' },
      { data: [200, 210, 230], label: 'Wind', stack: 'total' },
    ]}
  />
</MaidrMuiCharts>
```

#### Horizontal Bar

```tsx
<MaidrMuiCharts id="horizontal-example" title="Favorite Fruit">
  <BarChart
    width={600}
    height={360}
    layout="horizontal"
    yAxis={[{ scaleType: 'band', data: ['Apple', 'Banana', 'Cherry'], label: 'Fruit' }]}
    xAxis={[{ label: 'Votes' }]}
    series={[{ data: [34, 21, 45] }]}
  />
</MaidrMuiCharts>
```

#### Line Chart

```tsx
<MaidrMuiCharts id="line-example" title="Average Temperature">
  <LineChart
    width={600}
    height={360}
    xAxis={[{ scaleType: 'point', data: ['Jan', 'Feb', 'Mar'], label: 'Month' }]}
    yAxis={[{ label: 'Temperature (°C)' }]}
    series={[
      { data: [5, 7, 10], label: 'Seattle' },
      { data: [12, 14, 17], label: 'Austin' },
    ]}
  />
</MaidrMuiCharts>
```

An axis whose positions are `Date`s is announced as dates ("1/31/2024"), in the zone MUI draws them in: the reader's own, or UTC on a `scaleType: 'utc'` axis. The time of day is added when two of them are less than a day apart ("1/31/2024, 9:00 AM"). This holds for a line, area or step chart's x axis, a bar chart's band axis, a scatter chart's points and a heatmap's column and row labels. An axis with a `valueFormatter` is announced through it, as the chart prints its ticks.

#### Step Chart

```tsx
<MaidrMuiCharts id="step-example" title="Subscription Price">
  <LineChart
    width={600}
    height={360}
    xAxis={[{ scaleType: 'point', data: ['2020', '2021', '2022', '2023'], label: 'Year' }]}
    series={[{ data: [8, 8, 10, 12], label: 'Price', curve: 'stepAfter' }]}
  />
</MaidrMuiCharts>
```

#### Scatter Plot

```tsx
<MaidrMuiCharts id="scatter-example" title="Height vs Weight">
  <ScatterChart
    width={600}
    height={360}
    xAxis={[{ label: 'Height (cm)' }]}
    yAxis={[{ label: 'Weight (kg)' }]}
    series={[{ data: [{ id: 0, x: 152, y: 48 }, { id: 1, x: 170, y: 66 }], label: 'People' }]}
  />
</MaidrMuiCharts>
```

With a `dataset`, name the columns through the series' `datasetKeys: { x: 'height', y: 'weight' }`, or read each row with a `valueGetter`, as MUI does. Bar and line series read a `dataset` through `dataKey` or `valueGetter` in the same way.

A chart of several series is one layer. Each point carries its series' legend name as its group (`zGroup`), and the names are listed in the order of the `series` prop (`scatterGroups.levels`); a series without a `label` is `Series 1`, `Series 2` and so on. MAIDR reads the whole cloud first, each series with a sound of its own, and offers one view per series after it: Page Up and Page Down move between them. A chart of one series is a plain layer with no groups.

```tsx
<MaidrMuiCharts id="scatter-groups" title="Height vs Weight by Team">
  <ScatterChart
    width={600}
    height={360}
    xAxis={[{ label: 'Height (cm)' }]}
    yAxis={[{ label: 'Weight (kg)' }]}
    series={[
      { label: 'Rowing', data: [{ id: 0, x: 188, y: 84 }, { id: 1, x: 192, y: 90 }] },
      { label: 'Cycling', data: [{ id: 2, x: 176, y: 66 }, { id: 3, x: 181, y: 70 }] },
    ]}
  />
</MaidrMuiCharts>
```

The series stay one layer each, switched with Page Up and Page Down, where one layer could not hold them: a series on a second x or y axis (`xAxisId`, `yAxisId`), two series with the same `label`, or series that do not all measure the same third value.

When an analysis has put the points in clusters and the legend shows something else, give each point its `cluster`, a name or a number: `{ id: 0, x: 188, y: 84, cluster: 1 }`. MAIDR's cluster navigation then walks those clusters by name, and says which groups each holds, instead of finding its own; see [declared clusters](SCHEMA.md#declared-clusters). A point without one is in no cluster. It is read from `data` and from what a `valueGetter` returns; `datasetKeys` names no such column.

A bubble chart's size is read as each point's third value (`z`): the `sizeValue` a `zAxis` with a continuous or piecewise `sizeMap` sizes the marker by. Without a size, the `colorValue` a continuous or piecewise `colorMap` colours it by is read instead. It is announced under the dataset column it comes from (`datasetKeys.sizeValue`, `datasetKeys.colorValue`, or the z axis's `dataKey`), since MUI's z axis has no label; points written inline name no column. A point without a number there has no third value. A value no `zAxis` scales changes nothing in the drawing and is not read, and neither is one an `ordinal` map sorts into classes.

```tsx
<MaidrMuiCharts id="bubble-example" title="Height vs Weight, sized by Age">
  <ScatterChart
    width={600}
    height={360}
    dataset={people}
    xAxis={[{ label: 'Height (cm)' }]}
    yAxis={[{ label: 'Weight (kg)' }]}
    zAxis={[{ sizeMap: { type: 'continuous', min: 18, max: 80, size: [4, 24] } }]}
    series={[{ datasetKeys: { id: 'id', x: 'height', y: 'weight', sizeValue: 'age' } }]}
  />
</MaidrMuiCharts>
```

#### Pie / Doughnut

```tsx
<MaidrMuiCharts id="pie-example" title="Browser Market Share">
  <PieChart
    width={500}
    height={320}
    series={[{
      innerRadius: 60, // omit for a pie
      data: [
        { id: 0, value: 64, label: 'Chrome' },
        { id: 1, value: 19, label: 'Safari' },
        { id: 2, value: 17, label: 'Other' },
      ],
    }]}
  />
</MaidrMuiCharts>
```

#### Sparkline

```tsx
<MaidrMuiCharts id="sparkline-example" title="Weekly Sign-ups">
  <SparkLineChart width={300} height={80} data={[3, 7, 4, 9, 6, 11, 8]} />
</MaidrMuiCharts>
```

#### Heatmap

```tsx
import { Heatmap } from '@mui/x-charts-pro/Heatmap';

<MaidrMuiCharts id="heatmap-example" title="Temperature by Hour">
  <Heatmap
    width={500}
    height={300}
    xAxis={[{ data: ['Mon', 'Tue', 'Wed'], label: 'Day' }]}
    yAxis={[{ data: ['Morning', 'Evening'], label: 'Time' }]}
    series={[{ data: [[0, 0, 12], [1, 0, 14], [2, 0, 11], [0, 1, 18], [1, 1, 19], [2, 1, 17]] }]}
  />
</MaidrMuiCharts>
```

Each entry is `[xIndex, yIndex, value]`.

##### Clustered heatmap

A clustered heatmap is a heatmap whose rows and columns are in the order of their clusters. Say which cluster each belongs to with `xClusters` and `yClusters`:

```tsx
<MaidrMuiCharts
  id="genes"
  title="Gene Expression"
  xClusters={{ s1: 'Control', s2: 'Control', s3: 'Treated' }}
  yClusters={{ BRCA1: 'Repair', TP53: 'Repair', MYC: 'Growth' }}
>
  <Heatmap
    width={500}
    height={300}
    xAxis={[{ data: ['s1', 's2', 's3'] }]}
    yAxis={[{ data: ['BRCA1', 'TP53', 'MYC'] }]}
    series={[{ data: [[0, 0, 6], [1, 0, 5], [2, 0, 1], [0, 1, 5], [1, 1, 4], [2, 1, 2], [0, 2, 1], [1, 2, 2], [2, 2, 6]] }]}
  />
</MaidrMuiCharts>
```

Each is an object from label to cluster name, or a list with one name per column (left to right) or per row (top to bottom), with `null` for one in no cluster. MAIDR then reads each cell with its clusters, and the rotor can jump from one cluster to the next.

### Experimental chart types

These may change without a deprecation period; see [Trace type stability](SCHEMA.md#trace-type-stability).

#### Stacked Area [experimental]

```tsx
<MaidrMuiCharts id="stacked-area-example" title="Traffic by Source">
  <LineChart
    width={600}
    height={360}
    xAxis={[{ data: [1, 2, 3], label: 'Week' }]}
    series={[
      { data: [100, 120, 140], label: 'Search', stack: 'total', area: true },
      { data: [60, 70, 65], label: 'Social', stack: 'total', area: true },
    ]}
  />
</MaidrMuiCharts>
```

#### Fan Chart [experimental]

MUI X has no range series, but a stacked `area` series is filled between its own top and the top of the series below it. So a band is a base series holding its lower edge and an `area` series stacked on it holding its width, and nothing on either says which quantiles those edges are. Say it with `percentileBands`:

```tsx
const p5 = [8, 9, 10], p25 = [10, 12, 13], p50 = [12, 14, 16], p75 = [14, 16, 19], p95 = [16, 19, 22];
const width = (lo: number[], hi: number[]) => hi.map((v, i) => v - lo[i]);

<MaidrMuiCharts
  id="fan-example"
  title="Forecast"
  percentileBands={[{
    median: 'median',
    bands: [
      { series: 'p90', lower: 0.05, upper: 0.95 },
      { series: 'p50', lower: 0.25, upper: 0.75 },
    ],
  }]}
>
  <LineChart
    width={500}
    height={300}
    xAxis={[{ data: [1, 2, 3], label: 'Quarter' }]}
    series={[
      { id: 'p90-base', data: p5, stack: 'p90', showMark: false, color: 'transparent' },
      { id: 'p90', data: width(p5, p95), stack: 'p90', area: true, showMark: false },
      { id: 'p50-base', data: p25, stack: 'p50', showMark: false, color: 'transparent' },
      { id: 'p50', data: width(p25, p75), stack: 'p50', area: true, showMark: false },
      { id: 'median', label: 'Median', data: p50 },
    ]}
  />
</MaidrMuiCharts>
```

`median` names a plain line series and each band's `series` the `area` series on top of its stack, by series `id` (or `label`). The median and every series of each named stack become one percentile band layer: each band's lower edge is the running total below it and its upper edge that total with its own value added -- a missing value adding nothing, as MUI stacks it -- matched to the median by position along x. The levels are fractions (`0.05`, not `5`), every `lower` below 0.5 and every `upper` above it, and the bands must nest; the same validator as the co-located `maidr` declaration other adapters read refuses an entry that fails, with a console warning. A band naming no series, one without `area: true`, or one that is not the top of a stack of two or more is reported and left out; a median that names no series, or one that is stacked or filled, leaves the chart read as before.

Each band is outlined as its fill, `path.MuiLineChart-area`, outermost first, and the median as its line -- verified against the markup MUI X Charts 9.14 renders, where the area runs between the base series' line and its own, and the five levels of a two-band fan outlined the outer band, the inner band, the median, the inner band and the outer band.

#### Gauge [experimental]

```tsx
<MaidrMuiCharts id="gauge-example" title="Storage Used">
  <Gauge width={250} height={200} value={72} valueMin={0} valueMax={100} />
</MaidrMuiCharts>
```

#### Radar Chart [experimental]

```tsx
<MaidrMuiCharts id="radar-example" title="Player Skills">
  <RadarChart
    width={450}
    height={350}
    series={[{ data: [80, 65, 90, 70], label: 'Alex' }, { data: [60, 85, 70, 90], label: 'Sam' }]}
    radar={{ max: 100, metrics: ['Speed', 'Power', 'Accuracy', 'Stamina'] }}
  />
</MaidrMuiCharts>
```

#### Funnel Chart [experimental]

```tsx
import { FunnelChart } from '@mui/x-charts-pro/FunnelChart';

<MaidrMuiCharts id="funnel-example" title="Checkout Funnel">
  <FunnelChart
    width={450}
    height={320}
    series={[{ data: [{ value: 2000, label: 'Visit' }, { value: 800, label: 'Cart' }, { value: 300, label: 'Purchase' }] }]}
  />
</MaidrMuiCharts>
```

#### Sankey [experimental]

```tsx
import { SankeyChart } from '@mui/x-charts-pro/SankeyChart';

<MaidrMuiCharts id="sankey-example" title="Energy Flow">
  <SankeyChart
    width={500}
    height={320}
    series={{
      data: {
        nodes: [{ id: 'coal', label: 'Coal' }, { id: 'power', label: 'Power' }, { id: 'heat', label: 'Heat' }],
        links: [{ source: 'coal', target: 'power', value: 50 }, { source: 'coal', target: 'heat', value: 20 }],
      },
    }}
  />
</MaidrMuiCharts>
```

## Using the Hook

`useMuiChartsAdapter` returns the MAIDR data for use with the `<Maidr>` component directly. Pass it the same config and a ref to the element wrapping the chart; every selector is scoped to that element, so several charts on one page never highlight each other's marks.

```tsx
import { LineChart } from '@mui/x-charts/LineChart';
import { Maidr } from 'maidr/react';
import { useMuiChartsAdapter } from 'maidr/mui-x-charts';
import { useRef } from 'react';

function AccessibleLineChart() {
  const containerRef = useRef<HTMLDivElement>(null);
  const chart = (
    <LineChart
      width={600}
      height={360}
      disableKeyboardNavigation
      xAxis={[{ data: [1, 2, 3], label: 'Day' }]}
      series={[{ data: [10, 20, 15], label: 'Visitors' }]}
    />
  );
  const maidrData = useMuiChartsAdapter({ id: 'visitors', title: 'Visitors', children: chart }, containerRef);

  return (
    <Maidr data={maidrData}>
      <div ref={containerRef}>{chart}</div>
    </Maidr>
  );
}
```

## How Highlighting Works

MUI X renders each series inside an element carrying `data-series="<series id>"` (the series' own `id`, or `auto-generated-id-<index>` when it has none), and gives each mark a class: `MuiBarChart-element`, `MuiLineChart-line`, `MuiScatterChart-marker`, `MuiPieChart-arc`. The adapter's selectors name those, prefixed with the wrapper's id. A line or area is highlighted along its line path rather than its fill, since the fill's outline runs down to the baseline and back.

If a future MUI X release changes that markup, highlighting degrades gracefully — audio, text, and braille are unaffected.

## TypeScript Types

```typescript
import type {
  MaidrMuiChartsProps,
  MuiChartKind,
  MuiChartProps,
  MuiChartsAdapterConfig,
} from 'maidr/mui-x-charts';
```

## Examples

See the [MUI X Charts examples](examples.html) for a live demo of every chart type above. To run them locally:

```bash
npm run dev:mui-x-charts
```
