# amCharts 5 Integration

MAIDR ships an amCharts 5 *binder*. The recommended entry point, `bindAmCharts(root)`, mounts MAIDR over a rendered amCharts 5 `XYChart` and adds audio sonification, text descriptions, braille output, keyboard navigation, and a **visual highlight overlay** on the active data point. A lower-level `fromAmCharts(root)` returns plain MAIDR JSON (no highlighting) for the `maidr` attribute or the `<Maidr>` React component.

> **Note:** amCharts 5 is a commercial charting library and is **not** bundled with MAIDR — load it yourself. amCharts 4 has a different API and is not supported. The MAIDR amCharts adapter ships as both a UMD bundle (`dist/amcharts.js`, exposing the `maidrAmCharts` global for plain `<script>` tags) and an ES module (`dist/amcharts.mjs`, for bundlers via `import 'maidr/amcharts'`).

## Quick Start

Load amCharts 5 and MAIDR core, build your chart as usual, then convert it once it has rendered:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>My amCharts 5 Chart</title>
    <!-- 1. Load amCharts 5 (core + XY) -->
    <script src="https://cdn.amcharts.com/lib/5/index.js"></script>
    <script src="https://cdn.amcharts.com/lib/5/xy.js"></script>
    <!-- 2. Load the MAIDR amCharts adapter (UMD; bundles MAIDR + React) -->
    <script src="https://cdn.jsdelivr.net/npm/maidr/dist/amcharts.js"></script>
  </head>
  <body>
    <div id="chartdiv" style="width: 600px; height: 400px"></div>

    <!-- 3. Build the chart -->
    <script>
      var root = am5.Root.new("chartdiv");
      var chart = root.container.children.push(am5xy.XYChart.new(root, {}));
      var xAxis = chart.xAxes.push(
        am5xy.CategoryAxis.new(root, { categoryField: "day", renderer: am5xy.AxisRendererX.new(root, {}) })
      );
      var yAxis = chart.yAxes.push(
        am5xy.ValueAxis.new(root, { renderer: am5xy.AxisRendererY.new(root, {}) })
      );
      var series = chart.series.push(
        am5xy.ColumnSeries.new(root, {
          name: "Tips", xAxis: xAxis, yAxis: yAxis, valueYField: "count", categoryXField: "day",
        })
      );
      var data = [
        { day: "Sat", count: 87 }, { day: "Sun", count: 76 },
        { day: "Thur", count: 62 }, { day: "Fri", count: 19 },
      ];
      xAxis.data.setAll(data);
      series.data.setAll(data);
    </script>

    <!-- 4. After the chart renders, mount MAIDR with canvas highlighting. -->
    <script>
      // amCharts validates data asynchronously; in production listen to a
      // series' "datavalidated" event instead of a fixed timeout.
      setTimeout(function () {
        maidrAmCharts.bindAmCharts(root, {
          title: 'Number of Tips by Day',
          axisLabels: { x: 'Day', y: 'Count' },
        });
      }, 1000);
    </script>
  </body>
</html>
```

Once bound, click the chart (or Tab to it) and MAIDR activates with audio, text, braille, arrow-key navigation, and a highlight box drawn on the active data point.

## How It Works

There are two entry points:

- **`bindAmCharts(root, options?)`** (recommended) — mounts the MAIDR UI over the chart and returns `{ maidr, dispose }`. Because it hands a live data object (not JSON) to MAIDR's React component, it can wire an `onNavigate` callback that drives the **canvas highlight overlay**. This is the only way to get visual highlighting (see below). `bindXYChart(chart, root, options?)` is the same when you already hold the chart reference.
- **`fromAmCharts(root, options?)`** — returns plain MAIDR JSON for the `maidr` HTML attribute or `<Maidr data={...}>`. Enables audio, text, and braille, but **not** visual highlighting, because the highlight callback is a function and cannot survive JSON serialization.

Both walk the chart's series, classify each one, and extract its data into MAIDR's [schema](SCHEMA.md). Each series becomes a layer; all line series merge into a single multi-line layer. A series' `name` names its layer, which Page Up and Page Down announce; the chart's title is its own title label, or the `title` option. If no chart contains a supported series *with data*, both entry points throw a descriptive error — bind after your data has been set (see the `datavalidated` note in the Quick Start).

Series are classified by their amCharts class name and field configuration:

- `ColumnSeries` with one category axis → **bar**
- multiple `ColumnSeries` → **stacked**, **100%-stacked (normalized)**, or **dodged**, detected from each series' `stacked` flag and `valueYShow`/`valueXShow` setting
- `ColumnSeries` with both X and Y category axes → **heatmap** (heat value read from the `value` field)
- `ColumnSeries` on a value X axis with `openValueXField` bin edges → **histogram**
- `LineSeries` (incl. smoothed variants) → **line**, or **area** / **stacked area** / **100% stacked area** when its `fills` are visible
- `StepLineSeries` → **step**
- `RadarLineSeries` → **radar**; `RadarColumnSeries` → **polar area**
- `am5percent.FunnelSeries` (and `PyramidSeries`, `PictorialStackedSeries`) → **funnel**
- `ColumnSeries` with `openValueYField` on a category X axis → **waterfall** when the bars chain (each opens where the previous one closed), **dumbbell** when they do not
- `ColumnSeries` with `openValueXField` on a category Y axis → **gantt**
- `am5hierarchy.Treemap` → **treemap**; `am5hierarchy.Partition` → **icicle**; `am5hierarchy.Sunburst` → **sunburst**; `am5hierarchy.Tree` and `LinkedHierarchy` → **tree**; `am5hierarchy.Pack` → **pack**. One tree, five paintings, five names. `am5venn.Venn` is a set-overlap diagram rather than a hierarchy and is read as **venn**: a data item is a set, or the overlap of the sets its `intersections` name, sized by its `value`. The regions are announced, sonified and brailled but not outlined
- two `ColumnSeries` on one category axis, one side's values all negative and the other's all positive → **diverging bar** (a population pyramid); any other unstacked group stays **dodged**
- `LineSeries` with its stroke switched off and bullets pushed on, on a category axis → **dot** (a Cleveland dot plot)
- `ColumnSeries` whose columns are narrowed to a hairline, with bullets → **lollipop**
- `am5wc.WordCloud` → **word cloud**
- `am5flow.Sankey` → **sankey**; `Chord`, `ChordDirected` and `ChordNonRibbon` → **chord**; `ArcDiagram` → **sankey**, because it carries weights and a network has nowhere to put one
- `am5hierarchy.ForceDirected` → **network**
- `am5map.MapPolygonSeries` bound to a `valueField` (or carrying `heatRules`) → **choropleth**; a polygon series with neither, and every `MapLineSeries`, `MapPointSeries` or `GraticuleSeries`, is the base geography and is skipped
- `LineSeries` on a value axis whose renderer is `inversed`, carrying a genuine ranking → **bump** (rank over time); the `bump` option settles the cases the axis cannot

### Visual Highlighting

amCharts 5 renders to an HTML5 `<canvas>`, so there are no per-element SVG nodes for MAIDR's usual highlighting. `bindAmCharts` instead draws an absolutely-positioned outline box over the canvas at the active data point's pixel geometry (computed via am5's `sprite.toGlobal()`) — the same overlay approach the Chart.js adapter uses. The overlay re-anchors on resize. Call the returned `dispose()` to unmount MAIDR, remove the overlay, and restore the chart. Highlighting is unavailable on the `fromAmCharts` JSON/attribute path.

A sankey, alluvial or chord layer is outlined one **ribbon** at a time — the band the cursor's node is read through — and a network layer by every line of the cursor's node, rather than by a box around the node itself; see [Flow and network highlighting](#flow-and-network-highlighting).

## Supported Chart Types

### Stable chart types

| Chart Type | amCharts 5 series | Detection signal |
|-----------|-------------------|------------------|
| Bar / Column | `ColumnSeries` (single) | category axis + value axis |
| Dodged / Grouped Bar | multiple `ColumnSeries` | no `stacked` flag |
| Stacked Bar | multiple `ColumnSeries` | `stacked: true` |
| 100% Stacked (Normalized) | multiple `ColumnSeries` | `stacked: true` + `valueYShow: "valueYTotalPercent"` |
| Line (single & multi-series) | `LineSeries` | line series class, no visible fill |
| Step (single & multi-series) | `StepLineSeries` | step-line series class |
| Histogram | `ColumnSeries` | value X axis + `openValueXField` bin edges |
| Heatmap | `ColumnSeries` | category X **and** category Y axes + `value` field |
| Pie / Doughnut | `am5percent.PieSeries` | series class (requires `percent.js`) |
| Candlestick / OHLC | `CandlestickSeries`, `OHLCSeries` | series class |
| Scatter | the same | **declared** — `{ type: "point" }` |

### Experimental chart types

These may change without a deprecation period; see [Trace type stability](SCHEMA.md#trace-type-stability).

| Chart Type | amCharts 5 series | Detection signal |
|-----------|-------------------|------------------|
| Area [experimental] | `LineSeries` | visible `fills` template |
| Stacked Area [experimental] | multiple `LineSeries` | visible fills + `stacked: true` |
| 100% Stacked Area [experimental] | multiple `LineSeries` | visible fills + `stacked: true` + `valueYShow: "valueYTotalPercent"` |
| Funnel / Pyramid [experimental] | `am5percent.FunnelSeries`, `PyramidSeries`, `PictorialStackedSeries` | series class (requires `percent.js`) |
| Radar / Spider [experimental] | `am5radar.RadarLineSeries` | series class (requires `radar.js`) |
| Polar Area / Coxcomb [experimental] | `am5radar.RadarColumnSeries` | series class (requires `radar.js`) |
| Waterfall / Bridge [experimental] | `ColumnSeries` | category X axis + `openValueYField`, bars chaining end-to-end |
| Dumbbell / Barbell [experimental] | `ColumnSeries` | category X axis + `openValueYField`, bars **not** chaining |
| Gantt / Timeline [experimental] | `ColumnSeries` | category Y axis + `openValueXField` (or `openDateXField`) |
| Treemap [experimental] | `am5hierarchy.Treemap` | series class (requires `hierarchy.js`) |
| Icicle [experimental] | `am5hierarchy.Partition` | series class (requires `hierarchy.js`) |
| Sunburst [experimental] | `am5hierarchy.Sunburst` | series class (requires `hierarchy.js`) |
| Tree (node-link) [experimental] | `am5hierarchy.Tree`, `LinkedHierarchy` | series class (requires `hierarchy.js`) |
| Circle Packing [experimental] | `am5hierarchy.Pack` | series class (requires `hierarchy.js`) |
| Diverging Bar / Population Pyramid [experimental] | two `ColumnSeries` | shared categories, one series entirely negative and the other entirely positive |
| Dot Plot (Cleveland) [experimental] | `LineSeries` | category axis + `strokes.template` hidden + bullets |
| Lollipop [experimental] | `ColumnSeries` | category axis + hairline `columns.template` width + bullets |
| Word Cloud [experimental] | `am5wc.WordCloud` | series class (requires `wc.js`) |
| Venn [experimental] | `am5venn.Venn` | series class (requires `venn.js`) |
| Sankey [experimental] | `am5flow.Sankey`, `ArcDiagram` | series class (requires `flow.js`) |
| Chord [experimental] | `am5flow.Chord`, `ChordDirected`, `ChordNonRibbon` | series class (requires `flow.js`) |
| Network [experimental] | `am5hierarchy.ForceDirected` | series class (requires `hierarchy.js`) |
| Choropleth [experimental] | `am5map.MapPolygonSeries` inside a `MapChart` | series class + a bound `valueField` or `heatRules` (requires `map.js`) |
| Bump (rank over time) [experimental] | `LineSeries` | value axis renderer `inversed: true` **and** values that are a ranking; or the `bump` option |
| Gauge [experimental] | *no series* — an `am5radar.ClockHand` on a `RadarChart` axis | chart class `RadarChart` + a `ClockHand` bullet, asked only when the chart's series produced no layer (requires `radar.js`) |
| Survival (Kaplan-Meier) [experimental] | `StepLineSeries` | **declared** — `userData: { maidr: { type: "survival" } }` |
| Precision-Recall Curve [experimental] | `LineSeries` on two value axes, recall on x | **declared** — `{ type: "pr_curve" }` |
| Percentile Band [experimental] | a median `LineSeries` plus one series per band bound to `openValueYField` and `valueYField` | **declared** — `{ type: "percentile_band", bands: [...] }` |
| Error bar [experimental] | any XY series, with a floating column behind it | **declared** — `{ type: "error_bar" }` |
| Forest (meta-analysis) [experimental] | horizontal `openValueXField` columns plus estimate marks | **declared** — `{ type: "forest" }` |
| Volcano [experimental] | hidden-stroke `LineSeries` with bullets, two value axes | **declared** — `{ type: "volcano" }` |
| Manhattan [experimental] | the same, one series per chromosome | **declared** — `{ type: "manhattan" }` |
| Alluvial [experimental] | `am5flow.Sankey` | **declared** — `{ type: "alluvial" }` |
| Choropleth (renamed fields) [experimental] | `am5map.MapPolygonSeries` | **declared** — `{ type: "choropleth", value: "…" }` |

### Notes on these chart types

A `StepLineSeries` is piecewise constant — the value is held and then jumps — so it maps to MAIDR's step trace rather than to a line, and is announced and navigated as a step plot. amCharts positions the staircase from the axis cell rather than reporting a step convention, so the adapter emits no `stepDirection` and MAIDR's description does not name one.

A `PieSeries` lives in amCharts' separate `percent.js` module and is bound to no axis, so `axes.x` and `axes.y` default to `Label` and `Value`; the `axisLabels` option overrides both. A doughnut is a `PieChart` with an `innerRadius` and reads identically. Slices with no category or no numeric value are skipped rather than counted as zero.

A `FunnelSeries` lives in the same `percent.js` module, inside a `SlicedChart` rather than a `PieChart`, and is likewise bound to no axis — its dimensions default to `Stage` and `Value`. Its pyramid and pictorial-stack siblings carry the same ordered `category`/`value` stages and are read the same way.

**A default funnel is announced as horizontal, and that is not a contradiction of amCharts' own `orientation`.** The two settings name different directions: amCharts' names the direction the stages progress, MAIDR's names the direction the magnitude runs — the convention by which a chart with its bars running left to right is a *horizontal* bar chart. Measured through the series' own API for values 100/60/20, a default `FunnelSeries` draws uniform band heights of 100 against widths of 500/300/100: the value is a horizontal extent, so MAIDR reads it with the count in `x` and the stage in `y`. Set `orientation: "horizontal"` and the two flip, giving the layer MAIDR calls upright. On the default funnel Up and Down move between the stages as they are drawn, the first at the top; amCharts paints them into a canvas MAIDR cannot measure, so the adapter says so (`firstCategory: "top"`). A `PyramidSeries` is neither — its bands encode the value as an *area*, with no dimension proportional to it — so it is left with no orientation at all.

`RadarLineSeries` and `RadarColumnSeries` need `radar.js` on top of `xy.js`; a `RadarChart` extends `XYChart`, so the binder finds it with the rest.

The **declared** rows are declared rather than detected — see [Declaring What a Chart Means](#declaring-what-a-chart-means) below.

An `OHLCSeries` is read as a candlestick: it carries the same open, high, low and close, drawn with a different mark, and MAIDR announces the numbers.

> Box plots, violin, and smooth/regression layers are **not** supported by the amCharts binder.

### Dates

A line, step, column or candlestick series over a `DateAxis` is announced in dates, in the zone the root draws its dates in: UTC when the root's `utc` is set, else the root's `timezone`, else the reader's own. A point reads "1/15/2024", or "1/15/2024, 9:00 AM" when two points are less than a day apart. Columns bound to a date axis with `valueXField` (or `valueYField` for columns lying on their side) are read as a bar chart over those dates.

## Declaring What a Chart Means

Some readings amCharts leaves no signature for. A Kaplan-Meier curve and a step line are one series class. An error bar is a second series of floating columns, which is also how a waterfall and a dumbbell are drawn. A volcano, a Manhattan and a plain scatter are all a `LineSeries` with its stroke switched off and bullets pushed on, and so is a dot plot. An alluvial is an `am5flow.Sankey`. Every one of those configurations is worn by an ordinary chart, so the adapter's heuristics cannot separate them and do not try: a step line read as a survival curve announces censoring the chart never carried, which is worse than reading it as the step line it is.

What separates them is the author saying so, in the `userData` slot amCharts documents as *"a storage for any custom user data"*:

```js
var series = chart.series.push(am5xy.StepLineSeries.new(root, {
  name: "Treated",
  xAxis: xAxis, yAxis: yAxis, valueXField: "time", valueYField: "surv",
  userData: { maidr: { type: "survival", censored: "censored" } },
}));
```

`series.set("userData", { maidr: { … } })` works just as well, and the block survives JSON — so it can be written into a serialised chart config. A runnable page covering all five figures is at [`examples/amcharts-declared.html`](https://github.com/xability/maidr/blob/main/examples/amcharts-declared.html).

Two rules decide how every field is written:

1. **A fact that differs per point names a column of your own data; a fact that is the same for the whole layer carries the value itself.** So `weight` is a field name and `nullValue` is a number.
2. **Every field is spelled exactly like the grammar field it fills, and every field naming a column defaults to that same name.** A row that already carries a `censored` or a `weight` column needs nothing said about it.

A field you leave out falls back to its canonical name and then to a short list of common spellings of it (`ciLower` for `yMin`, `isCensored` for `censored`, `chr` for `group`). A field you *do* name is used verbatim, because a name that misses is a mistake worth reporting rather than papering over — the adapter warns and leaves the field out. The column is looked up on the row you handed amCharts (`dataItem.dataContext`), not on the chart's own reading of it, so a column the series was never bound to is still reachable.

**Nothing is guessed.** The four values that would invert a reading if guessed wrong — `significance`, `significanceDirection`, `effect` and `nullValue` — have no defaults at all. A chart that does not declare one gets the points, the intervals and the weights, and makes no claim about significance. A declaration the adapter cannot honour degrades the same way: it warns once, prefixed `[MAIDR amCharts]`, and reads the chart as whatever it was without the block.

### What each type accepts

| type | fields |
|---|---|
| `"survival"` | `censored`, `yMin`, `yMax`, `stepDirection`, `censoredSeries`, `bandSeries`, `merge` (default `true`) |
| `"pr_curve"` | `threshold`, `prevalence`, `ap`, `merge` (default `true`) |
| `"percentile_band"` | `bands` (required): `[{ series, lower, upper }]`, one entry per band |
| `"error_bar"` | `yMin`, `yMax`, `error`, `intervalSeries`, `orientation` |
| `"forest"` | everything `error_bar` takes, plus `weight`, `pooled`, `pooledIndex`, `pooledSeries`, `nullValue` |
| `"manhattan"` | `label`, `group`, `significance`, `significanceDirection`, `effect`, `merge` (default `true`) |
| `"volcano"` | the same, with `merge` defaulting to `false` |
| `"point"` | `label`, `merge` (default `false`) — note the value is `"point"`, not `"scatter"`. With `merge: true` the series become the scatter's categories — see [Scatter categories and sizes](#scatter-categories-and-sizes) |
| `"alluvial"` | nothing — the block is the whole declaration |
| `"choropleth"` | `region`, `value`, `lon`, `lat` |
| `"heat"` | `xClusters`, `yClusters` — see [Clustered heatmap](#clustered-heatmap) |

`"choropleth"` and `"heat"` are the declared types the adapter also detects on its own; a `"heat"` block only adds the clusters. A `MapPolygonSeries` bound to a `valueField` needs no block; the block is for a map whose region name, shaded value or centroid pair lives in a column amCharts was never told about — which is also the only way to get the centroids, and so the arrow keys walking north and south, out of a table that spells them `east`/`north` or keeps them beside the value. It is accepted only on a `MapPolygonSeries`; a block on anything else is reported and the chart is read as what it was drawn as.

`"alluvial"` takes no fields at all, and that is the point: an alluvial is the same weighted flow a sankey carries, drawn without a left-to-right budget, so the nodes, the links and their weights are already in the drawing and the only thing missing is which of the two readings it stands for. It is accepted only on an `am5flow` series that carries at least one readable link — a block on anything else is reported and the chart is read as what it was drawn as.

Every variant also accepts `title` (what the chart is called) and `name` (what this layer is called among its siblings). Any other key is reported and ignored, which is what catches a `significanse: 7.3` in plain JavaScript, where nothing else would.

### Scatter categories and sizes

A scatter drawn as one series per category — the usual chart with a legend — is declared once, on the first series, with `merge: true`:

```javascript
am5xy.LineSeries.new(root, {
  name: 'Bay',                    // the category, as the legend shows it
  valueXField: 'station',
  valueYField: 'temperature',
  valueField: 'depth',            // optional: what the bullets are sized by
  userData: { maidr: { type: 'point', merge: true } },
});
```

The undeclared series that follow join it, and the layer reads as one cloud: every point carries its series' name as its category, the layer lists the names in the order the series were added, and MAIDR offers the whole cloud first, each category on an instrument of its own, with a view of each category a Page Up / Page Down away. The highlight follows into those views, because it is addressed by the point's place in the data the adapter supplied. The names are the only thing that tells the categories apart, so a merged cloud whose series are unnamed, or share a name, stays one plain scatter. Without `merge`, a declared series is one scatter with no categories and its siblings are read as what they are drawn as.

A series bound to a `valueField` — the bubble recipe, whose heat rules size each bullet from it — hands every point a measured third quantity. It is announced with the point under the column's own name (`depth` above), or under `axisLabels.z` when the binder is given one. The value is read from the data item, never from the radius of the bullet, and a series with no `valueField` carries none.

### Companion series

A figure routinely spreads one layer over several series. The declaration names the extra one by its am5 `id` — `IEntitySettings.id`, which every am5 entity accepts. Setting an `id` on the companion is the one edit a working chart needs:

```js
// The interval: a column floating between `openValueY` and `valueY`.
var interval = chart.series.push(am5xy.ColumnSeries.new(root, {
  id: "ci",                      // ← the only edit this chart needs
  xAxis: xAxis, yAxis: yAxis,
  valueYField: "hi", openValueYField: "lo", categoryXField: "category",
}));

// The estimate, which declares the layer and absorbs the interval.
var estimate = chart.series.push(am5xy.LineSeries.new(root, {
  xAxis: xAxis, yAxis: yAxis, valueYField: "mean", categoryXField: "category",
  userData: { maidr: { type: "error_bar", intervalSeries: "ci" } },
}));
```

An absorbed companion is merged into the parent layer **by position**, not by index — a companion carrying fewer rows than the series it decorates still lines up — and it does not become a layer of its own. `openValueY` maps to `yMin` and `valueY` to `yMax` (`openValueX`/`valueX` on a horizontal chart); the bounds are **absolute positions** on the value axis, never offsets. An interval your data holds as an offset instead is declared with `error`, which takes a number for a symmetric interval or a `[lower, upper]` pair for an asymmetric one, both as positive magnitudes.

The roles are `intervalSeries` (error bar, forest), `censoredSeries` and `bandSeries` (survival), `pooledSeries` (forest), and each entry of `bands` (percentile band). A role naming no series is reported and the layer is emitted without that half — as is a role naming a series that declares a layer of its own, or one another declaration has already absorbed, since reading a series into two layers would announce the same rows twice over.

On a forest plot declaring both `intervalSeries` and `pooledSeries`, the interval companion covers the summary too: the join is by position, so a chart drawing every interval in one column series, the summary's included, has already said where the summary's interval is. The pooled series' own row fields and `error` offset still outrank it.

A forest plot or error bar chart drawn on its side, down a category y axis, is walked with Up and Down between its studies as they are drawn. Its studies are read in data order, which the axis draws from the bottom up, or from the top down when its renderer is `inversed`; amCharts paints them into a canvas MAIDR cannot measure, so the adapter says which (`firstCategory`).

### Percentile bands

A fan chart — a median with nested bands of quantiles around it, as a forecast's prediction intervals are drawn — is a median `LineSeries` and one series per band filled between `openValueYField` and `valueYField`. A band says nothing about which quantiles its edges are, so the median declares them:

```js
var median = chart.series.push(am5xy.LineSeries.new(root, {
  xAxis: xAxis, yAxis: yAxis, valueXField: "step", valueYField: "p50",
  userData: { maidr: { type: "percentile_band", bands: [
    { series: "p5-95", lower: 0.05, upper: 0.95 },
    { series: "p25-75", lower: 0.25, upper: 0.75 },
  ] } },
}));
```

Each band names its series by `id`, and its `openValueY` edge is read as the `lower` quantile and its `valueY` edge as the `upper` one, matched to the median by position; where a band draws nothing at one of the median's positions, both its quantiles are a gap there. The levels are fractions, each `lower` below 0.5 and each `upper` above it, and the bands must nest — a band in percentages, or bands that cross, is refused with a warning and the series stay what they are drawn as. A band naming no series, or a series bound to a single value, is reported and left out, and the layer keeps the rest. The overlay outlines the quantile the reader is on at its own edge: the median's mark, a band's mark for its high edge, and the matching point on the value axis for its low edge, which amCharts keeps no mark for.

### Merging siblings

A Manhattan is usually drawn as one series per chromosome, and a survival figure as one per arm. Both are **one** layer: `merge` folds every *following* sibling of the same drawn kind that carries no declaration of its own into the declared layer, so a reader gets one navigable trace rather than twenty-two layers to switch between. It is on by default for `survival` and `manhattan`, and off for `volcano` and `point`, whose sibling series are usually the comparison a reader wants kept apart. Set `merge: false` (or `true`) to say otherwise.

A precision-recall figure merges by default too — its curves are read against each other — with one difference: a following curve that declares `pr_curve` itself also joins the layer rather than standing on its own. `prevalence` (the share of positives, which sets the chance baseline) and `ap` (the average precision) are values on a block and describe **that series' curve only**, both as fractions from 0 to 1; so a figure whose every curve states its own puts a block on each, and they stay one layer. A curve merged in without a block of its own states neither rather than borrowing its neighbour's. The threshold is a column of each curve's own rows (`threshold`, falling back to `thresholds` and `cutoff`). Recall must be a number, so a curve drawn against a category axis is refused with a warning.

### Highlighting a declared layer

Every declared layer highlights like the rest of the amCharts adapter: the overlay outlines the mark the reader is on. A volcano, Manhattan or scatter layer is addressed differently from the others, and it is worth knowing why. A cloud is navigated through several different index spaces — columns of shared x, rows of shared y, a flat point order, a binned grid — so no single row/column position can say which mark is selected. MAIDR therefore sends the *identity* of the highlighted points instead: their indices into the `data` array this adapter supplied. The adapter maps them back through the same walk that produced that array, so the binning stays in MAIDR's model and is never reconstructed here.

One position often covers several marks — a column holds every point sharing an x, a grid cell every point binned into it — and the overlay outlines all of them. Where a reader is on a single point, as in point navigation or on a volcano's significant-point rotor, exactly one mark is outlined.

## Multi-Panel Charts

Every am5percent chart in the root's container — a `PieChart` or a `SlicedChart` — is a subplot too, on the same terms as the XYCharts below: a root holding a pie and a doughnut is one MAIDR figure with two panels.

When one amCharts `Root` contains **multiple XYCharts** — amCharts' native multi-panel pattern (`root.container.set("layout", root.verticalLayout)` plus several `XYChart` children, or a `horizontalLayout`/`GridLayout`) — both `bindAmCharts` and `fromAmCharts` convert **each chart into its own MAIDR subplot**. The same applies to **am5stock `StockChart` panels** (`StockPanel` extends `XYChart`), which the binder finds by walking the root's container tree; scrollbar preview charts (`XYChartScrollbar`) are excluded.

```js
var root = am5.Root.new("chartdiv");
root.container.set("layout", root.verticalLayout);
var priceChart = root.container.children.push(am5xy.XYChart.new(root, { height: am5.percent(60) }));
var volumeChart = root.container.children.push(am5xy.XYChart.new(root, { height: am5.percent(40) }));
// ... axes, series, data for each chart ...
maidrAmCharts.bindAmCharts(root); // one MAIDR figure, two subplots
```

Details:

- **Navigation:** a multi-panel figure starts in subplot mode — arrow keys move between panels, Enter drills into a panel, Escape returns. Inside a panel, the usual data-point navigation applies.
- **Panel grid:** panels are arranged by their rendered position (rows clustered by top coordinate, sorted left-to-right), so vertical, horizontal, and grid layouts all map naturally. Rows are ordered **bottom-first** — amCharts renders to canvas, so MAIDR cannot measure panel positions in the DOM, and bottom-first row order is what makes ArrowUp move to the visually *upper* panel. That order is only how the rows are stored, for the arrows: panels are numbered in reading order, as on every chart MAIDR can measure, so "Subplot 1" is the top-left panel, and the lobby opens on it. If geometry is not available yet (e.g. `fromAmCharts` called before layout), panels fall back to a single row in insertion order.
- **Panel names:** each chart's title (an `am5.Label` child of the chart) becomes the panel's display name in subplot summaries. Axis labels are read from each chart's own axes — from the title each axis draws, which is how amCharts 5 titles an axis: the first `am5.Label` among the axis' own `children` (its tick labels sit a level down and are not read), after a `title` setting and before the axis' `name`; the `axisLabels` option remains a figure-wide override. An axis that draws no title is given no name rather than a placeholder: MAIDR reads its points with its own generic `X` and `Y` and answers the label keys with "not available". Because `axisLabels` is one setting for the whole figure, give each panel's axes their titles on the chart when the panels measure different things.
- **Highlighting:** one overlay covers the whole root; each highlight box is clipped to the owning panel's plot area. Between panels, in the lobby, the overlay outlines the plot area of the panel the reader is on.
- `bindXYChart(chart, root)` / `fromXYChart(chart, containerEl)` still bind exactly one chart; `fromXYCharts(charts, containerEl)` converts a specific set of charts; `findXYCharts(root)` returns every chart the binder would find.

> Stacked value axes **within one** `XYChart` (the classic price+volume single-chart pattern) are *not* split into panels — amCharts cannot reliably distinguish that layout from a dual-scale overlay, so all series stay in one subplot. Charts in **separate Roots** (one `div` each) remain separate MAIDR figures.

## Code Examples

A complete, runnable page covering every supported type lives at [`examples/amcharts.html`](https://github.com/xability/maidr/blob/main/examples/amcharts.html). The snippets below show the per-type series configuration; the surrounding root/chart/axis boilerplate and the `fromAmCharts` conversion are identical to the Quick Start.

### Stable chart types

#### Dodged / Grouped Bar

Multiple column series with **no** `stacked` flag render side-by-side and map to the `DODGED` trace type.

```js
function addSeries(name, field) {
  var s = chart.series.push(am5xy.ColumnSeries.new(root, {
    name: name, xAxis: xAxis, yAxis: yAxis, valueYField: field, categoryXField: "city",
  }));
  s.data.setAll(data);
}
addSeries("2020", "y2020");
addSeries("2025", "y2025");
```

#### Stacked Bar

Add `stacked: true` to each column series; the binder maps these to the `STACKED` trace type.

```js
chart.series.push(am5xy.ColumnSeries.new(root, {
  name: "Survived", stacked: true,
  xAxis: xAxis, yAxis: yAxis, valueYField: "survived", categoryXField: "class",
}));
```

#### 100% Stacked (Normalized) Bar

`stacked: true` plus `valueYShow: "valueYTotalPercent"` produces a normalized chart (`STACKED_NORMALIZED_BAR`). Set `calculateTotals: true` on the value axis so amCharts can compute the percentages.

```js
var yAxis = chart.yAxes.push(am5xy.ValueAxis.new(root, {
  calculateTotals: true, min: 0, max: 100, renderer: am5xy.AxisRendererY.new(root, {}),
}));
chart.series.push(am5xy.ColumnSeries.new(root, {
  name: "Survived", stacked: true, valueYShow: "valueYTotalPercent",
  xAxis: xAxis, yAxis: yAxis, valueYField: "survived", categoryXField: "class",
}));
```

#### Multi-series Line

Each `LineSeries` becomes one line; the binder merges them into a single multi-line layer using the series names as group labels. A chart drawing a single line has nothing to tell apart, so its points carry no group and are announced by their two values alone; the same holds for a lone step, area, radar or polar-area series.

```js
chart.series.push(am5xy.LineSeries.new(root, {
  name: "Sales", xAxis: xAxis, yAxis: yAxis, valueYField: "sales", categoryXField: "year",
}));
chart.series.push(am5xy.LineSeries.new(root, {
  name: "Expenses", xAxis: xAxis, yAxis: yAxis, valueYField: "expenses", categoryXField: "year",
}));
```

#### Histogram

amCharts 5 has no native histogram series. Use a `ColumnSeries` on a **value** X axis with `openValueXField` (bin start) and `valueXField` (bin end); the count goes in `valueYField`.

```js
var xAxis = chart.xAxes.push(am5xy.ValueAxis.new(root, { renderer: am5xy.AxisRendererX.new(root, {}) }));
var series = chart.series.push(am5xy.ColumnSeries.new(root, {
  name: "Frequency", xAxis: xAxis, yAxis: yAxis,
  valueYField: "count", valueXField: "to", openValueXField: "from",
}));
series.data.setAll([
  { from: 0, to: 10, count: 4 }, { from: 10, to: 20, count: 11 },
  { from: 20, to: 30, count: 18 }, { from: 30, to: 40, count: 9 },
]);
```

#### Heatmap

A `ColumnSeries` with **both** a category X axis and a category Y axis forms a 2D grid; the binder reads the heat value from the `value` data field.

```js
var xAxis = chart.xAxes.push(am5xy.CategoryAxis.new(root, { categoryField: "weekday", renderer: am5xy.AxisRendererX.new(root, {}) }));
var yAxis = chart.yAxes.push(am5xy.CategoryAxis.new(root, { categoryField: "hour", renderer: am5xy.AxisRendererY.new(root, { inversed: true }) }));
var series = chart.series.push(am5xy.ColumnSeries.new(root, {
  calculateAggregates: true, xAxis: xAxis, yAxis: yAxis,
  categoryXField: "weekday", categoryYField: "hour", valueField: "value",
}));
```

#### Clustered heatmap

amCharts draws only the grid of a clustered heatmap, so its clusters are declared on the series:

```js
series.set("userData", { maidr: {
  type: "heat",
  xClusters: { s1: "Control", s2: "Control", s3: "Treated" },
  yClusters: { BRCA1: "DNA repair", TP53: "DNA repair", MYC: "Growth" },
} });
```

An object goes from label to cluster name; a list gives one name per label in the order they are drawn, columns left to right and rows top to bottom, with `null` for none. MAIDR then names the clusters with each cell and adds **Clusters** to the rotor, which jumps from one to the next. Axis ranges that label a run of categories are not read as clusters, since a range may mark anything.

#### Pie / Doughnut

A `PieChart` is not an `XYChart`, so it needs `percent.js` alongside `xy.js` and takes no axes. Give the binder `axisLabels` to name the two dimensions; without them the layer reads "Label is Apples, Value is 30". A runnable page is at [`examples/amcharts-pie.html`](https://github.com/xability/maidr/blob/main/examples/amcharts-pie.html).

```js
var chart = root.container.children.push(am5percent.PieChart.new(root, {
  layout: root.verticalLayout,
  // innerRadius: am5.percent(50)  // makes it a doughnut; nothing else changes
}));
var series = chart.series.push(am5percent.PieSeries.new(root, {
  name: "Units sold", valueField: "units", categoryField: "fruit",
}));
series.data.setAll([
  { fruit: "Apples", units: 30 }, { fruit: "Bananas", units: 50 },
  { fruit: "Cherries", units: 20 }, { fruit: "Dates", units: 15 },
]);

maidrAmCharts.bindAmCharts(root, { axisLabels: { x: "Fruit", y: "Units sold" } });
```

Left and Right move between slices; Up and Down are out of bounds, since a pie is a single row. Each slice announces its label, its value, and its share of the whole — "Fruit is Apples, Units sold is 30, Percentage is 26.1%".

### Experimental chart types

These may change without a deprecation period; see [Trace type stability](SCHEMA.md#trace-type-stability).

#### Area / Stacked Area [experimental]

An area chart is a `LineSeries` whose `fills` template has been made visible — amCharts has no area series — so that fill is what the adapter reads. A line with no visible fill stays a line. Add `stacked: true` for a stacked area. A runnable page is at [`examples/amcharts-area.html`](https://github.com/xability/maidr/blob/main/examples/amcharts-area.html).

A 100% stack takes two more settings:

- `valueYShow: "valueYTotalPercent"` on each band — and only there. Leave the key out of any other chart rather than passing `undefined`: amCharts applies its default only to a setting that is absent, and the series throws.
- `calculateTotals: true`, `min: 0`, `max: 100` and `strictMinMax: true` on the value axis. Left to choose its own range, the axis can start above the bottom band, which is then not drawn at all.

```js
var series = chart.series.push(am5xy.LineSeries.new(root, {
  name: "Search", xAxis: xAxis, yAxis: yAxis,
  valueYField: "search", categoryXField: "quarter",
  stacked: true, // omit for independent (overlapping) bands
}));
series.fills.template.setAll({ visible: true, fillOpacity: 0.4 });
```

Every area series of one chart merges into a **single** layer, and the stacking is read across the whole group: amCharts commonly sets `stacked` on the bands that sit *on* another one and leaves it off the bottom band, so splitting the group by that flag would strand the bottom band in a layer of its own. A stacked area announces two magnitudes per sample — the band's own value and the running total its top edge sits at — where a line reading collapses them to one.

#### Radar / Polar Area [experimental]

A `RadarChart` extends `XYChart`, so it is found like any other chart; its series classes are what identify it. `RadarLineSeries` becomes a radar layer (each spoke a column, each series a row), and `RadarColumnSeries` a polar area — the same values drawn as wedges. A spoke's stereo position follows its angle rather than its index, so sweeping the spokes goes out and comes back. A runnable page is at [`examples/amcharts-radar.html`](https://github.com/xability/maidr/blob/main/examples/amcharts-radar.html).

```js
var chart = root.container.children.push(am5radar.RadarChart.new(root, {}));
var xAxis = chart.xAxes.push(am5xy.CategoryAxis.new(root, {
  categoryField: "attribute", renderer: am5radar.AxisRendererCircular.new(root, {}),
}));
var yAxis = chart.yAxes.push(am5xy.ValueAxis.new(root, {
  renderer: am5radar.AxisRendererRadial.new(root, {}),
}));
chart.series.push(am5radar.RadarLineSeries.new(root, {
  name: "Model A", xAxis: xAxis, yAxis: yAxis,
  valueYField: "a", categoryXField: "attribute",
}));
```

#### Funnel / Pyramid [experimental]

A funnel lives in an `am5percent.SlicedChart`, not a `PieChart`, and takes no axes. The stages stay in data order, which is what the reading depends on: MAIDR pitches each stage against the **retention** from the one before it — the ratio a listener cannot compute from two heights heard one at a time — and announces the counts alongside. A runnable page is at [`examples/amcharts-funnel.html`](https://github.com/xability/maidr/blob/main/examples/amcharts-funnel.html).

```js
var chart = root.container.children.push(am5percent.SlicedChart.new(root, {}));
var series = chart.series.push(am5percent.FunnelSeries.new(root, {
  name: "Checkout", valueField: "people", categoryField: "stage",
}));
series.data.setAll([
  { stage: "Visited", people: 10000 }, { stage: "Signed up", people: 2400 },
  { stage: "Viewed cart", people: 2300 }, { stage: "Purchased", people: 100 },
]);

maidrAmCharts.bindAmCharts(root, { axisLabels: { x: "Stage", y: "People" } });
```

#### Waterfall / Dumbbell [experimental]

amCharts draws both with the same construct — a `ColumnSeries` whose bars float between `openValueY` and `valueY` — so the data decides which chart it is. A waterfall **chains**: each bar opens where the one before it closed, because the bars trace a single running total, and the bars that sit on the baseline are the opening, closing and subtotal steps. A dumbbell's pairs are independent, so the chain breaks at the second row of any real one. Both are runnable at [`examples/amcharts-floating-columns.html`](https://github.com/xability/maidr/blob/main/examples/amcharts-floating-columns.html).

```js
// Waterfall: `open` continues the running total, 0 restates it.
var series = chart.series.push(am5xy.ColumnSeries.new(root, {
  name: "Budget", xAxis: xAxis, yAxis: yAxis,
  categoryXField: "category", openValueYField: "open", valueYField: "value",
}));
series.data.setAll([
  { category: "Opening", open: 0, value: 1200 },
  { category: "Marketing", open: 1200, value: 950 },
  { category: "Closing", open: 0, value: 950 },
]);
```

A waterfall announces the contribution and the running total separately, because a bar chart would conflate them; the pitch follows the contribution, whose signed range is what makes the large movers audible.

A dumbbell's finding is the change between the two ends, so it travels with both. amCharts names the *series*, not the two ends, so nothing on the chart says what they stand for — pass `dumbbellLabels` and MAIDR announces "Denmark, 1990 71.2, increase 7.2" instead of "start" and "end":

```js
maidrAmCharts.bindAmCharts(root, { dumbbellLabels: { start: "1990", end: "2020" } });
```

The highlight outlines the whole pair — the column drawn as its stem and the bullets drawn as the dots at its two ends — and stays on it while Up and Down move between the ends. A pair whose ends are equal has a stem with no height, and is outlined by the dot amCharts draws for it.

#### Gantt / Timeline [experimental]

A schedule is floating columns on a category Y axis of lanes and a `DateAxis` of time. Pitch carries each interval's **length** and stereo position carries its **start**, mapped along the whole axis rather than by column index, so two lanes whose work overlaps sound like they overlap. Up and Down follow the drawing: amCharts draws the first lane at the bottom of the lane axis, or at the top when its renderer is `inversed`, as in the example below.

```js
var yAxis = chart.yAxes.push(am5xy.CategoryAxis.new(root, {
  categoryField: "category", renderer: am5xy.AxisRendererY.new(root, { inversed: true }),
}));
// Declare every lane on the axis, including one with nothing booked.
yAxis.data.setAll([{ category: "Design" }, { category: "Build" }, { category: "Launch" }]);

var xAxis = chart.xAxes.push(am5xy.DateAxis.new(root, {
  baseInterval: { timeUnit: "day", count: 1 }, renderer: am5xy.AxisRendererX.new(root, {}),
}));
var series = chart.series.push(am5xy.ColumnSeries.new(root, {
  name: "Schedule", xAxis: xAxis, yAxis: yAxis,
  categoryYField: "category", openValueXField: "start", valueXField: "end",
}));
```

The lanes come from the **category axis**, not from the bars, so a lane with nothing booked survives — an empty lane is a real statement about a schedule and the only row a reader can navigate onto and be told nothing by, so MAIDR names it and reports the count up front.

A `DateAxis` stores positions as epoch milliseconds, which no reader can hear a length in, so the adapter restates them in the axis' own `baseInterval` time unit and gives the time axis a format that writes each one back as the date it names: a task reads "Jan 1, 2024 through Jan 31, 2024, length 30 days", in navigation and in the description, as the axis draws it. The dates are written in the time zone the chart draws them in — UTC when the root's `utc` is set, else the root's `timezone`, else the reader's own — with the time of day when an end falls off midnight. A unit of a day or longer is counted on that zone's calendar, so a task from Mar 1 to Mar 16, 2024 lasts 15 days in America/Chicago, where the clocks go forward an hour on Mar 10; a shorter unit counts the time that passed, which is what the axis spaces its hours by. On a page whose Content Security Policy forbids compiling that format, the positions stay in milliseconds and are written as dates through the eval-free date format, so the lengths are given in milliseconds. A plain `ValueAxis` is passed through untouched and named with no unit.

#### Treemap / Icicle / Sunburst / Tree / Pack [experimental]

An `am5hierarchy` layout is **not** a chart: it is a series pushed straight into a container, with no series list and no axes, so the adapter recognises the series itself and treats it as one panel. A treemap, an icicle (amCharts calls it a `Partition`) and a sunburst draw the same tree with different marks and are read identically — as a tree, not a grid: Left and Right move between siblings, Down steps into a node's children, Up returns to its parent. A runnable page covering all three is at [`examples/amcharts-treemap.html`](https://github.com/xability/maidr/blob/main/examples/amcharts-treemap.html).

```js
var series = root.container.children.push(am5hierarchy.Treemap.new(root, {
  name: "Population", valueField: "value", categoryField: "name", childDataField: "children",
}));
series.data.setAll([{
  name: "World",
  children: [
    { name: "Asia", children: [{ name: "China", value: 1425 }, { name: "India", value: 1428 }] },
    { name: "Africa", children: [{ name: "Nigeria", value: 224 }] },
  ],
}]);
```

The single root object amCharts requires is dropped: it is a container for the chart rather than a finding, and keeping it would add a level that always holds one node worth 100% of the total. A branch is emitted without a value unless it declares one of its own, so its total is derived from what is under it and cannot disagree with its own children.

A `Sunburst` extends `Partition` but carries its own class name, so it is recognised in its own right rather than inherited — which is also what keeps it from being announced as an icicle. `Tree`, `LinkedHierarchy` and `Pack` are recognised the same way and read through the same converter, and each is named after the painting on the page rather than after the treemap they share their data shape with: a node-link diagram and a circle-packing diagram are both **tree**-shaped to navigate, but neither is a treemap to look at. `Tree` and `LinkedHierarchy` share the name **tree** because `Tree` is drawn by extending `LinkedHierarchy`, so the two are one mark rather than two. The one thing the mark does change is the highlight: a treemap block and an icicle bar are rectangles, and a sunburst node is a `Slice`, a wedge, which is measured from its radius and sweep round its own origin (the same reading a pie wedge gets): its box is the wedge's own, while the middle of the box it reports is not the wedge's centre.

#### Gauge [experimental]

A gauge is the one chart in this adapter whose reading is not in a series at all. amCharts draws the needle as an `AxisBullet` on an **axis** data item, so a `ClockHand` gauge commonly carries zero series and there is nothing for the per-series conversion to find. The adapter therefore asks the chart directly — but only after the series loop produced no layer, which is what keeps an ordinary radar or polar-area chart, drawn in the very same `RadarChart`, from ever reaching this path. A runnable page is at [`examples/amcharts-gauge.html`](https://github.com/xability/maidr/blob/main/examples/amcharts-gauge.html).

```js
var chart = root.container.children.push(am5radar.RadarChart.new(root, { startAngle: 160, endAngle: 380 }));
var axis = chart.xAxes.push(am5xy.ValueAxis.new(root, {
  min: 0, max: 100, strictMinMax: true,
  renderer: am5radar.AxisRendererCircular.new(root, {}),
}));
// A band: MAIDR carries its UPPER edge only, since bands partition the range.
axis.createAxisRange(axis.makeDataItem({ value: 50, endValue: 80 }));
// The needle, and the value MAIDR reads.
var handItem = axis.makeDataItem({ value: 73 });
handItem.set("bullet", am5xy.AxisBullet.new(root, { sprite: am5radar.ClockHand.new(root, {}) }));
axis.createAxisRange(handItem);
```

The payload is a **single object**, not an array of one: the chart draws exactly one measure, and an array would describe a shape it does not have. The dial's ends come from the axis' `min`/`max` settings, falling back to the extremes amCharts computed when the author fixed neither — never from the axis' `start`/`end`, which are relative zoom positions and would quietly report every gauge as a 0-to-1 dial. **A dial with no finite ends emits no layer at all.** `GaugeTrace` pitches its tone against the range rather than against the value, so a reading with no range behind it is not a reading, and a chart left with no layers is dropped rather than announced as a dial of `NaN`s.

Bands are read from the axis' ranges: any range with a finite `endValue` becomes one, sorted ascending, and a band amCharts leaves unnamed is numbered by its position (`Band 1`, `Band 2`). The needle's own range carries a value and no end, which is exactly what keeps it out of the band list. A chart carrying several hands is read as its first, with a console warning.

Two things are **not** read. A bullet chart's `target` marker is omitted: amCharts has no unambiguous construct for one, and a guessed target is a number the chart never stated. And the highlight outlines the `ClockHand` sprite itself, by the box amCharts reports for it, which runs from the pin to the needle's tip however far the needle is turned — not by the hand's own corners, which turn with it — and if that sprite reports no measurable box, the overlay **clears** rather than falling back to the chart, because a box drawn around the whole dial says nothing about where the needle is.

#### Diverging Bar / Population Pyramid [experimental]

A runnable page covering all three of the marks below is at [`examples/amcharts-marks.html`](https://github.com/xability/maidr/blob/main/examples/amcharts-marks.html).

amCharts has no diverging series: the chart is two ordinary `ColumnSeries` on one category axis with one side's values negated, which is otherwise the signature of a dodged bar chart. What separates them is the sign — one series entirely on each side of the baseline, over the same categories in the same order — and that is a statement about the data rather than about how it was drawn.

```js
var yAxis = chart.yAxes.push(am5xy.CategoryAxis.new(root, {
  categoryField: "band", renderer: am5xy.AxisRendererY.new(root, {}),
}));
// One side negated, which is what draws it to the left of the baseline.
var data = [{ band: "0-14", men: -1200, women: 1140 }, { band: "15-29", men: -1150, women: 1100 }];
["men", "women"].forEach(function (field) {
  var s = chart.series.push(am5xy.ColumnSeries.new(root, {
    name: field, xAxis: xAxis, yAxis: yAxis, valueXField: field, categoryYField: "band",
  }));
  s.data.setAll(data);
});
```

The values reach MAIDR **signed**, exactly as the chart drew them. The trace pitches the magnitude and announces the side, so the biggest bar on the left is the loudest note on the left rather than the lowest note on the chart, and the summary row is the balance between the two sides rather than a "sum" that came out negative. A group carrying a `stacked` flag is taken at its word and stays a stacked bar chart — a pyramid's sides sit either side of the baseline rather than on top of one another.

#### Dot Plot / Lollipop [experimental]

amCharts has no dot or lollipop series either. A Cleveland dot plot is a `LineSeries` with its stroke switched off and bullets pushed on; a lollipop is a `ColumnSeries` narrowed to a hairline with a bullet on the end. Both carry one category and one value per mark and are navigated exactly as a bar chart is — the type names the chart the author drew.

```js
// Dot plot: the line is switched off, so what is drawn is the points alone.
var dots = chart.series.push(am5xy.LineSeries.new(root, {
  name: "Response time", xAxis: xAxis, yAxis: yAxis, valueXField: "ms", categoryYField: "endpoint",
}));
dots.strokes.template.setAll({ strokeOpacity: 0 });
dots.bullets.push(function () {
  return am5.Bullet.new(root, { sprite: am5.Circle.new(root, { radius: 5, fill: dots.get("fill") }) });
});

// Lollipop: a hairline column with a bullet on the end.
var stems = chart.series.push(am5xy.ColumnSeries.new(root, {
  name: "Life expectancy", xAxis: xAxis, yAxis: yAxis, valueYField: "years", categoryXField: "country",
}));
stems.columns.template.setAll({ width: 2 });
stems.bullets.push(function () {
  // locationY: 1 puts the dot at the value; a column's bullet sits halfway along it by default.
  return am5.Bullet.new(root, { locationY: 1, sprite: am5.Circle.new(root, { radius: 6, fill: stems.get("fill") }) });
});
```

A lollipop's highlight outlines the stem and the dot on its end together, as a dumbbell's outlines its stem and both dots.

Both probes require the bullets, because either half alone is something else: a strokeless line with no bullets draws nothing, a line with bullets **and** a stroke is a line chart with markers, and a narrow bar chart with no bullets is a narrow bar chart. A stem width declared as a `Percent` is read as an ordinary bar — a column half its cell wide is not a hairline however small the number reads.

The dot-plot probe also requires a **category** axis, and that is what keeps it apart from a scatter: the same drawing on two value axes is a scatter, a volcano or a Manhattan, and nothing about the configuration says which. So it stays a line chart unless the author declares one — see [Declaring What a Chart Means](#declaring-what-a-chart-means).

#### Word Cloud [experimental]

An `am5wc.WordCloud` is a standalone series like an `am5hierarchy` layout: pushed straight into a container, with no chart around it, so the adapter recognises the series itself and treats it as one panel. It needs `wc.js` on top of `index.js`. A runnable page is at [`examples/amcharts-wordcloud.html`](https://github.com/xability/maidr/blob/main/examples/amcharts-wordcloud.html).

```js
var series = root.container.children.push(am5wc.WordCloud.new(root, {
  categoryField: "tag", valueField: "count",
}));
series.data.setAll([
  { tag: "neural", count: 128 }, { tag: "machine", count: 412 }, { tag: "gradient", count: 57 },
]);
```

A cloud's arrangement is chosen to pack glyphs and encodes nothing, so MAIDR walks the terms **heaviest first** rather than in layout order, and each term announces the weight the chart prints nowhere. The layer declares the terms in data order; the reading order is derived from the weights themselves, so it cannot disagree with them. The highlight box is drawn around the active term's glyph, rotated words included.

#### Sankey / Alluvial / Chord / Network [experimental]

An `am5flow` diagram is a standalone series like an `am5hierarchy` layout: pushed straight into a container, with no chart around it. It needs `flow.js` on top of `index.js`; a force-directed network needs `hierarchy.js` instead. A runnable page covering all four is at [`examples/amcharts-flow.html`](https://github.com/xability/maidr/blob/main/examples/amcharts-flow.html).

```js
var series = root.container.children.push(am5flow.Sankey.new(root, {
  sourceIdField: "from", targetIdField: "to", valueField: "value",
}));
series.data.setAll([
  { from: "Coal", to: "Electricity", value: 34 },
  { from: "Gas", to: "Electricity", value: 21 },
  { from: "Electricity", to: "Homes", value: 40 },
]);
```

The payload is **one point per link**. The nodes are derived from the ends, so `series.nodes` is deliberately not read — a second node list would be a second source of truth for something the links already say, and the two could then disagree. A link missing an end, or carrying no weight, is dropped rather than kept as a gap: amCharts draws no ribbon for it, and a mark MAIDR counted but the chart never drew would slide every later position onto its neighbour.

An `ArcDiagram` is announced as a **sankey**, not as a network. It extends `FlowSeries` and carries a weight per link, and MAIDR's network payload has nowhere to put one, so reading it as a network would silently drop the magnitudes.

All three `Chord` classes — `Chord`, `ChordDirected`, `ChordNonRibbon` — are announced as a **chord**. One honesty note: a chord graph is cyclic, and MAIDR's flow trace lays nodes out by their longest distance from a source. A cyclic graph has no such layering, so every node collapses into a single stage by design. Navigation and sonification are correct; there is simply no left-to-right ordering to announce, and the trace does not claim one.

An **alluvial** has no amCharts class at all — it is an `am5flow.Sankey` with the nodes repeated across stages — so it is [declared](#declaring-what-a-chart-means) rather than detected:

```js
series.set("userData", { maidr: { type: "alluvial" } });
```

A **network** comes from `am5hierarchy.ForceDirected`, which is a *hierarchy* series rather than a link list: its data is a tree of `children`, and the links are that tree's parent-child edges plus whatever cross-links each row names in the column `linkWithField` points at.

```js
var series = root.container.children.push(am5hierarchy.ForceDirected.new(root, {
  categoryField: "name", childDataField: "children",
  idField: "name", linkWithField: "linkWith",
}));
```

The tree is read as amCharts draws it, which the series' `topDepth` decides. At its default of 0 the root of the data is drawn as a node like any other, linked to each of its children, and is read as one. Set `topDepth` to 1, as a chart with a synthetic container root usually does, or higher, and amCharts draws no line from a node above that depth to its children; once a node is selected, as `series.set("selectedDataItem", series.dataItems[0])` selects the root, it hides those nodes too, and every `linkWith` line that reaches one. None of them is read: at `topDepth: 2`, a graph is read from its third level down, with the lines among the nodes there. A chart that selects no node still draws the nodes above `topDepth`, unlinked from their children, with their `linkWith` lines, and those lines are not read either. A root with no `categoryField` value is not read even when drawn, since there is nothing to announce it by, and neither are its lines. Nor is a drawn node that no drawn line reaches, such as a leaf whose parent `topDepth` hides: a network layer is a list of links, and a node is known only by the links that end at it, so a graph whose every node is alone has no layer at all. A `linkWith` entry naming something the walk never saw is skipped rather than turned into a node: amCharts draws no link for it either, and inventing the node would announce a participant the chart does not have. A pair that names itself from both ends yields one link, because a link is undirected. **Nothing about the layout is read** — where the force solver dropped a node is a fact about its seed rather than about the data, and MAIDR's network point has nowhere to put a position for exactly that reason.

##### Flow and network highlighting

A sankey, alluvial, chord or network layer **is** outlined, and what it outlines is ribbons: the band amCharts drew for a flow link, or every line it drew to a network's node. Not a box around the node the cursor is on — amCharts paints its nodes into the same canvas as everything else, and a node's own extent is not what the reading is about.

The route is worth stating, because the obvious one is wrong. MAIDR hands a canvas adapter either an explicit list of point indices, for traces that publish which marks they mean, or the **braille** position for everything else. A flow trace's braille position is `(stage, index within that stage)` and a network trace's is `(component, index within that component)`, and turning either back into a node would mean reimplementing, inside this adapter, the model's own first-appearance node ordering *together with* its stage layering — or, for a network, its connected-component discovery, member sort and component sort. Those are **derived graph structures**, not orderings over data the adapter emitted, and a copy of one drifts from the model silently and then outlines a confidently wrong node while the announcement says something else. Both types shipped with no highlight at all rather than that.

They are in the first group now: `FlowTrace` and `NetworkTrace` publish the mark they highlighted as an index into the `data` this adapter supplied, and the adapter inverts that index against its own extraction walk. The n-th flow point was read from the n-th readable link, so a flow index reaches its ribbon directly; a network's links are not data items at all, so the index names two nodes and the drawn line joining that pair is found by name, in either direction. The binning, the layering and the component walk all stay in the model.

The published set is the same an SVG renderer outlines for the same trace at the same cursor position, so a chart read on amCharts and a chart read on Vega-Lite light up the same ribbons. For a flow it is exactly **one** band, the one the step just travelled along, or the node's widest after a step that travelled none: a node in a sankey touches every flow on either side of it, and outlining all of them would have been the wider, wrong-looking-right answer. For a network it is every line to the node, so the node is where they meet: a line has two ends, and one line alone was the same outline on both of them.

The outline is the ribbon's axis-aligned box — coarse for a long curved band, but it hugs the mark and says which way navigation moved. A network's lines report no box at all — the hierarchy theme turns a link's `isMeasured` off, so amCharts never measures one — and each is measured instead between the centres of the two nodes it joins. A link drawn perfectly straight has a box with no thickness and is padded to a hairline rather than dropped. A build that hands back no geometry at all, or a pair no drawn line joins, clears the overlay instead of outlining something nearby.

#### Choropleth [experimental]

A choropleth is an `am5map.MapPolygonSeries` shaded by a value, inside a `MapChart`. It needs `map.js` and a geodata file on top of `index.js`. A runnable page is at [`examples/amcharts-choropleth.html`](https://github.com/xability/maidr/blob/main/examples/amcharts-choropleth.html).

```js
var chart = root.container.children.push(am5map.MapChart.new(root, {
  projection: am5map.geoAlbersUsa(),
}));
var series = chart.series.push(am5map.MapPolygonSeries.new(root, {
  geoJSON: am5geodata_region_usa_low,
  valueField: "value",
  calculateAggregates: true,
}));
series.set("heatRules", [{
  target: series.mapPolygons.template, dataField: "value",
  key: "fill", min: am5.color(0xeeeeee), max: am5.color(0x203080),
}]);
series.data.setAll([
  { id: "US-WA", value: 12.1 },
  { id: "US-OR", value: 16.4 },
  { id: "US-NV", value: 38.9 },
]);
```

A `MapChart` is a `SerialChart`: it has a series list and no axes, so the adapter recognises it by its class name, exactly as it does a `PieChart`. Only a **shaded** polygon series becomes a layer — one bound to a `valueField`, or carrying `heatRules`. The base geography drawn underneath, the graticule, route lines and city pins are all skipped: announcing the base map would offer a list of every shape on it with nothing to say about any of them. A region amCharts drew but joined no value onto is left out of the layer too, which is the ordinary case for the shapes drawn in the no-data colour.

The map is bound to no axis — the value runs along a colour ramp and the regions along nothing at all — so its dimensions are named `Region` and `Value`; the `axisLabels` option overrides both.

**The centroids are what make this a map** rather than a bar chart whose categories happen to be places. MAIDR's choropleth trace bands the regions by latitude and reads each band west to east, so Up is north and Right is east — and it does that out of a longitude and a latitude in **degrees** and out of nothing else. The adapter reads them from two places, in this order:

1. your own row, from `lon`/`longitude`/`long` and `lat`/`latitude`, or from whatever a [declaration](#declaring-what-a-chart-means) renames them to;
2. the drawn polygon's `geoCentroid()`.

A pair that resolves to neither is **omitted**, never converted. A projected or normalised coordinate announced as a degree is a wrong compass direction, which is worse than what the omission costs: without the pair the regions are read as one band in declared order — a region list, which is a poorer reading but the one the data supports. Values outside ±180 / ±90 are refused for the same reason, and half a pair is treated as none.

`neighbors` is not emitted at all. Adjacency is not recoverable from rendered geometry, and centroids do not answer it either — two regions can have near centroids and no shared border. The trace keeps its spatial walk and is told nothing about borders rather than something guessed, so the "bordering regions" rotor is simply empty on an amCharts map.

**Highlighting** outlines the drawn polygon's axis-aligned box. That is coarse for a long thin country, but it hugs the shape and says which way navigation moved, which is what the overlay is for — the same call the word cloud's rotated glyphs make. amCharts reports no box for a map polygon — its map theme turns the polygon's `isMeasured` off, so `globalBounds()` answers a point — so the box is measured from the region's own geometry, through the map's projection and its current pan and zoom: the box amCharts' own keyboard focus outlines a region with. A polygon that can be measured neither way clears the overlay rather than drawing a hairline somewhere plausible.

#### Bump (Rank Over Time) [experimental]

amCharts has no bump series: a rank table is ordinary `LineSeries` on a `ValueAxis` whose renderer is `inversed`, so that first place is drawn at the top. A runnable page is at [`examples/amcharts-bump.html`](https://github.com/xability/maidr/blob/main/examples/amcharts-bump.html).

```js
var yAxis = chart.yAxes.push(am5xy.ValueAxis.new(root, {
  min: 1, max: 4, strictMinMax: true,
  renderer: am5xy.AxisRendererY.new(root, { inversed: true }),
}));
["ash", "birch", "cedar", "cyan"].forEach(function (field) {
  var s = chart.series.push(am5xy.LineSeries.new(root, {
    name: field, xAxis: xAxis, yAxis: yAxis, valueYField: field, categoryXField: "round",
  }));
  s.data.setAll(data); // one place per competitor per round: 1, 2, 3, 4
});
```

**A rank is not a magnitude**, and that is the whole of what this type buys. Rank 1 is the best position and the smallest number, so read as a line chart the leader is sonified as the lowest note on the chart and a team climbing the table is heard *falling* — on every move, with nothing to say the reading was upside down. MAIDR's bump trace inverts the pitch so first place is the highest note, announces the places gained or lost alongside the rank (the overtake is what the chart is drawn for, and it is not recoverable from hearing ranks one at a time), and offers rank-gained / rank-lost rotor units that jump between the periods where something moved.

An inversed axis alone does not make a bump chart — it is also how a plain chart counting down is drawn — so the adapter corroborates it against the values, which have to read as a ranking: whole places, no two competitors on the same place in the same period, and somebody in first. A chart drawn from the *middle* of a larger field (places 3 through 9 of twenty) fails that test and stays a line chart rather than being sonified against a rank range it does not carry.

The `bump` option settles what amCharts leaves ambiguous:

```js
// The axis runs the ordinary way up, but the lines carry places.
maidrAmCharts.bindAmCharts(root, { bump: true });
// A chart of small integers that only looks like a ranking.
maidrAmCharts.bindAmCharts(root, { bump: false });
```

`true` stands in for the inversed axis and no more: the values still have to read as a ranking, because the option applies to every panel of the figure and must not invert the pitch of a plain line chart in the next one. It does not turn the chart over either: a bump chart on an ordinary axis draws first place at the bottom, and the adapter says so (`firstPlace: "bottom"`), so Up and Down still follow the drawing there. On an inversed axis it says `firstPlace: "top"`: amCharts draws to a canvas, which MAIDR cannot measure to find where first place is. `false` suppresses the reading outright. A *slope graph* of values is not a bump chart — it is a line layer with two samples, which the line trace already reads correctly.

## Keyboard Controls

Once a chart is focused, use the standard MAIDR shortcuts:

| Function | Key (Windows) | Key (Mac) |
|----------|--------------|-----------|
| Move between data points | Arrow keys | Arrow keys |
| Go to extremes | Ctrl + Arrow | Cmd + Arrow |
| Move between layers | Page Up / Page Down | Page Up / Page Down |
| Toggle Sonification | S | S |
| Toggle Braille Mode | B | B |
| Toggle Text Mode | T | T |
| Toggle Review Mode | R | R |
| Auto-play | Ctrl + Shift + Arrow | Cmd + Shift + Arrow |
| Stop Auto-play | Ctrl | Cmd |

For the full list, see the [Keyboard Controls](CONTROLS.md) reference.

## npm Installation (Optional)

For bundler-based projects:

```bash
npm install maidr @amcharts/amcharts5
```

```ts
import { bindAmCharts } from 'maidr/amcharts';

// root: am5.Root — mounts MAIDR + canvas highlight overlay, returns a handle.
const binding = bindAmCharts(root, { title: 'Sales by Day' });
// later: binding.dispose();
```

`bindAmCharts(root, options?)` finds every `XYChart` in `root.container` (one subplot per chart — see [Multi-Panel Charts](#multi-panel-charts)); `bindXYChart(chart, root, options?)` takes a chart you already hold. Options accept `title`, `subtitle`, `axisLabels: { x, y }`, `dumbbellLabels: { start, end }`, `bump`, plus `highlight` (default `true`) and `highlightColor`. Pass `{ highlight: false }` to mount the accessible UI without the overlay.

For the data-only path (no highlighting), use `fromAmCharts(root, options?)` / `fromXYChart(chart, containerEl, options?)`, which return MAIDR JSON for the `maidr` attribute or `<Maidr data={...}>`.

## API Documentation

For the complete TypeScript API reference, see the [API Documentation](api/index.html).
