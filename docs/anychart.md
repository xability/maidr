# AnyChart Integration

MAIDR makes [AnyChart](https://www.anychart.com/) charts accessible through audio sonification, text descriptions, braille output, and keyboard navigation. The adapter exposes a one-line binder you call **after** the chart has been drawn.

## Quick Start

Load AnyChart, MAIDR's core runtime, and the AnyChart adapter, then call `bindAnyChart()`:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>My AnyChart Chart</title>
    <!-- 1. Load AnyChart -->
    <script src="https://cdn.anychart.com/releases/8.13.0/js/anychart-base.min.js"></script>
    <!-- 2. Load the MAIDR core runtime -->
    <script src="https://cdn.jsdelivr.net/npm/maidr/dist/maidr.js"></script>
  </head>
  <body>
    <div id="container" style="width: 700px; height: 500px"></div>

    <!-- 3. Load the AnyChart adapter and bind your chart -->
    <script type="module">
      import { bindAnyChart } from 'https://cdn.jsdelivr.net/npm/maidr/dist/anychart.mjs';

      document.addEventListener('DOMContentLoaded', () => {
        const chart = anychart.bar([
          ['Mon', 20], ['Tue', 14], ['Wed', 23], ['Thu', 25], ['Fri', 22],
        ]);
        chart.title('Tips by Day');
        chart.xAxis().title('Day');
        chart.yAxis().title('Count');
        chart.container('container').draw();

        // One line — extracts data, sets maidr-data, fires init event.
        bindAnyChart(chart, {
          id: 'tips-by-day',
          title: 'Tips by Day',
          axes: { x: 'Day', y: 'Count' },
        });
      });
    </script>
  </body>
</html>
```

Once the page loads, click on the chart (or Tab to it) and MAIDR activates with:

- **Audio sonification** — tones representing data values
- **Text descriptions** — spoken via screen readers
- **Braille output** — refreshable braille display support
- **Keyboard navigation** — arrow keys to move between data points

## How It Works

The adapter is a small wrapper around AnyChart's public API:

1. **Inspection** — walks the chart's series via `chart.getSeriesCount()` / `chart.getSeriesAt(i)` to identify series types
2. **Extraction** — iterates each series with `series.getIterator()` and converts the rows into MAIDR's accessibility schema
3. **Binding** — writes a `maidr-data` attribute onto the chart container and dispatches the `maidr:bindchart` event so MAIDR initializes the chart
4. **Following redraws** — each time AnyChart draws the chart again (a legend click, a resize, a change of data), stamps the drawing again and hands MAIDR the chart's data again (see [After a redraw](#after-a-redraw))

AnyChart must be loaded separately — the adapter does not bundle the AnyChart library. Always call `bindAnyChart()` **after** `chart.draw()`; the series data and SVG container only become available once the chart is rendered.

The adapter needs **AnyChart 8.0 or later**. It was measured on 8.0.0, 8.13.0, 8.14.1 and 9.0.0. AnyChart 7 gives its SVG elements none of the ids the adapter finds marks by, and it names chart types differently. Measured on 7.14.4, bar, line, scatter, box, area and stick charts work as they do on 8.x. Heat maps, pies, candlesticks, funnels, radars, waterfalls and marimekkos are read and navigated, but nothing is highlighted. Range series and tag clouds are not read. On AnyChart 7 the adapter writes a console warning once per page that names the loaded version. On a 7.14.4 heat map, your own [`selectors`](#the-selectors-option) entry of `'svg g[clip-path] > path'` brings the highlight back, outlining the same cells as on 8.13.0. Selectors do not fix the chart types that are read wrongly.

## Supported Chart Types

### Stable chart types

| MAIDR Type | AnyChart Series / Chart | Example |
|-----------|----------------|---------|
| Bar | `bar`, `column` | [Bar chart](examples.html) |
| Horizontal bar | any of the above inside `anychart.bar()` — see below | [Bar chart](examples.html) |
| Line | `line`, `spline` | [Line chart](examples.html) |
| Step | `step-line`, `step-area` | [Step plot](examples.html) |
| Scatter | `scatter`, `marker`, `bubble` | [Scatter plot](examples.html) |
| Box Plot | `box` | [Box plot](examples.html) |
| Heatmap | `heatmap`, `heat` | [Heatmap](examples.html) |
| Candlestick | `candlestick`, `ohlc` | [Candlestick](examples.html) |
| Pie | `pie` (a doughnut is a pie with `innerRadius()`), `pie-3d` | [Pie chart](examples.html) |

### Experimental chart types

These may change without a deprecation period; see [Trace type stability](SCHEMA.md#trace-type-stability).

| MAIDR Type | AnyChart Series / Chart | Example |
|-----------|----------------|---------|
| Area [experimental] | `area`, `spline-area` | [Area chart](examples.html) |
| Stacked / Normalized Area [experimental] | the same, with `yScale().stackMode('value' \| 'percent')` | [Area chart](examples.html) |
| Dot Plot [experimental] | `marker`, on a chart whose x scale is ordinal | [Dot plot](examples.html) |
| Lollipop [experimental] | `stick` | [Lollipop chart](examples.html) |
| Dumbbell [experimental] | `range-column`, `range-bar` | [Dumbbell chart](examples.html) |
| Diverging Bar [experimental] | two or more `bar` / `column` series, with `diverging: true` | [Diverging bars](examples.html) |
| Funnel [experimental] | `anychart.funnel()`, `anychart.pyramid()` | [Funnel chart](examples.html) |
| Word Cloud [experimental] | `anychart.tagCloud()` | [Tag cloud](examples.html) |
| Sankey [experimental] | `anychart.sankey()` | [Sankey diagram](examples.html) |
| Directed graph [experimental] | `anychart.graph()` with `edges().arrows({ enabled: true })` | — |
| Precision-recall curve [experimental] | a `line` series declaring `series.meta('maidr', { type: 'pr_curve' })` | — |
| Percentile band [experimental] | a median `line` declaring `series.meta('maidr', { type: 'percentile_band', bands })`, and a `rangeArea` per band | — |
| Waterfall [experimental] | `anychart.waterfall()` | [Waterfall chart](examples.html) |
| Radar [experimental] | `anychart.radar()`, and a polar `line` / `marker` series | [Radar chart](examples.html) |
| Polar Area [experimental] | `anychart.polar()` with a `column` / `area` series | [Radar chart](examples.html) |
| Mosaic [experimental] | `anychart.mekko()`, `anychart.mosaic()`, `anychart.barmekko()` | [Marimekko chart](examples.html) |
| Choropleth [experimental] | a `choropleth` series on `anychart.map()` | [Choropleth map](examples.html) |
| Gantt [experimental] | `anychart.ganttProject()`, `anychart.ganttResource()` | [Gantt chart](examples.html) |
| Sunburst [experimental] | `anychart.sunburst()` | [Sunburst chart](examples.html) |
| Pack [experimental] | `anychart.circlePacking()` | [Circle packing](examples.html) |

### Notes on chart-type detection

`step-area` is the one series that still loses its fill: MAIDR has no stepped area trace, so it keeps its staircase and maps to a step trace. A console warning is emitted when that downgrade occurs.

- **Step** series (`step-line`, `step-area`) are piecewise constant — the value is held and then jumps — so they map to MAIDR's step trace rather than to a line, and are announced and navigated as step plots. AnyChart does not expose which step convention a series was drawn with, so the adapter emits no `stepDirection` and MAIDR's description does not name one.

- **Heatmap** charts use AnyChart's separate `anychart-heatmap.min.js` module and expose a chart-level data API (no `getSeriesCount()`). The adapter detects them via `chart.getType()` containing `heat` (`'heat-map'`, or AnyChart 7's `'heatMap'`). A chart with no series API whose type is none of the ones listed here, or that has no `getType()`, is not bound, and the adapter warns with its type: a venn diagram, a gauge, a bullet or a sparkline used to be read as a heat map of one row.
- **Candlestick** support also covers OHLC series. Both come from AnyChart's financial / stock module (`anychart-stock.min.js`). Each row is `[x, open, high, low, close]`; outlier and volume fields are not extracted by AnyChart's iterator API.
- **Area** series are read as the filled bands they are drawn as, rather than downgraded to lines. Whether the bands are stacked is a property of the chart's y **scale**, not of any series — AnyChart reports every one of them as `area` either way — so the adapter reads `chart.yScale().stackMode()` once per chart: `'value'` promotes them to a stacked area, `'percent'` to a normalized one. A stacked chart's bands are merged into **one** layer, because the running total a stacked area draws is only computable across the whole set; each band still carries its own value, never the accumulated edge.

- **Pie** charts are the other single-dataset type: like the heatmap they hold their data on `chart.data()` rather than on a series, and `getType()` reports `'pie'` for a doughnut too (AnyChart draws one by giving an ordinary pie an inner radius), so both read identically. A 3D pie (`anychart.pie3d()`, `getType()` `'pie-3d'`) reads the same way too; AnyChart draws each of its slices from several faces, and the highlight outlines the top one. A pie is bound to no axis, so its axis labels fall back to `Label` and `Value` unless `options.axes` names them. A slice with no numeric value (`null`, absent, `NaN` or a string that is not a number) is announced as missing, and a slice of 0 as 0. A negative slice is announced as missing too, with a console warning: AnyChart draws no wedge for one and leaves it out of the percentages, as it does a slice with no value, so the percentages MAIDR announces are the ones AnyChart labels the wedges with. AnyChart draws no wedge for either, though its legend lists both, so neither is outlined, and every other slice is outlined on its own wedge. Earlier releases left a slice with no value out of the reading, and outlined nothing on a pie holding a slice of 0 (#1916).

- **Funnel** and **pyramid** charts come from AnyChart's `anychart-pyramid-funnel.min.js` module and are the same single-dataset shape as a pie. `getType()` reports `'funnel'` or `'pyramid'`, and both are read as a funnel — only which end tapers differs. Their default data mapping is `name` / `value` rather than the pie's `x` / `value`. Both lie on their side, because AnyChart stacks the stages one above another: Up and Down move between the stages as they are drawn, a funnel's first stage at the top and a pyramid's at the bottom, and the count is the layer's `x`. Axis labels fall back to `Count` and `Stage`. A page's `axes` name AnyChart's x and y, so `axes.x` still names the stage. MAIDR sonifies the **retention** from the previous stage rather than the raw count, because that ratio is what a funnel is read for and what a listener cannot compute by ear.
- **Precision-recall curves** and **percentile bands** are declared, because AnyChart draws both with series that say nothing of it. The block rides in AnyChart's own series metadata, `series.meta('maidr', { ... })`, which hands back what it was given. A `line`, `spline` or `step-line` series declaring `{ type: 'pr_curve', prevalence, ap, threshold }` keeps its points and marks and is announced as a precision-recall curve: its x has to be a number at every point (a category axis of `'0.5'`-style labels is read as numbers), each point's threshold is read from its row (`threshold`, then `thresholds`, `cutoff`, or the field named), and `prevalence` and `ap` are fractions from 0 to 1 describing that series' curve alone. A fan chart is a median line declaring `{ type: 'percentile_band', bands: [{ series, lower, upper }] }`, each band naming the `id()` of a `rangeArea` (or `rangeSplineArea`, `rangeStepArea`) series whose `low` and `high` are its two quantiles; the bands are checked as the shared declaration's are and matched to the median by `x`, and the band series are absorbed. A band naming no range series is reported and left out. The fan carries no selectors, since a range area's fill has not been measured against the bands.
- **Directed graphs** come from `anychart-graph.min.js`: `getType()` reports `'graph'`, and the nodes and edges live on `chart.data()` as two data sets. A graph whose edges draw arrows — `chart.edges().arrows({ enabled: true })` — is read as a directed graph: every node in data order, keyed by its `id` and announced by its `name` where it has one, its inputs the `from` ends of the edges arriving at it. Measured on AnyChart 8.14.1, an arrowhead's tip points at the edge's `to` node wherever along the edge `position` places it, so an arrowed edge always runs from `from` to `to`. A graph without arrows is not read. Nodes, edges and arrowheads are drawn as unlabelled paths, so nothing is outlined.
- **Sankey** diagrams come from `anychart-sankey.min.js` and are single-dataset too: `getType()` reports `'sankey'` and the flows live on `chart.data()` as `from` / `to` / `weight` rows. Only the edges are emitted — a flow names both of its ends, so MAIDR derives the nodes from the edges. Their columns are read off the drawing and emitted as `flowOptions.columns`: AnyChart puts every node nothing leaves in the last column and reorders each column to shorten the ribbons, which the edges alone do not say, so each node is placed where its label is drawn. The columns are checked against the flows: every flow must run from one column to a later one, and there must be as many columns as the longest chain of flows has nodes. When a node's label cannot be found exactly once (labels turned off or reformatted, or another text on the chart reading the same), or the columns the labels give fail that check (labels moved off the middle of their nodes), MAIDR derives the columns from the edges instead. A row whose `to` is absent is AnyChart's "dropoff", drawn as a ribbon leaving the node and going nowhere; it names no target, so it is not a flow. Axis labels fall back to `Node` and `Flow`.

- **Waterfall** charts come from `anychart-waterfall.min.js`. `WaterfallPoint` fixes `start` and `end` as absolute positions on the value axis, so the adapter accumulates the running total itself and honours `chart.dataMode()`: in AnyChart's default `'diff'` mode a row's `value` is the step's contribution, and in `'absolute'` mode it is the total the step arrives at. A row marked `isTotal` restates the running total rather than changing it, and the first step is read as a total too — nothing is carried into it. A waterfall drawn from several series stacks them within each category, so the series are summed into **one** bridge: that is what the chart draws, and there is no series dimension in the reading to spend the breakdown on.

- **Marimekko** charts (`anychart-mekko.min.js`) are stacked columns whose WIDTHS carry data too, and the width is the one number the rows do not hold — AnyChart derives it from the table, so the adapter does the same: each column's total over the grand total, carried on every cell of the column as the grammar requires. All of the chart's `mekko` series are merged into **one** layer, because a column's width is only computable across the whole set. AnyChart stacks the series from the top of each column down, and MAIDR reads a column from the bottom up, so the last series is the first row: the reader starts on the bottom tile and Up moves up the column, as drawn. A `selectors` entry of your own is paired with the rows in document order, so with one the rows stay in series order, top tile first. `count` is deliberately not emitted: a marimekko is usually drawn from a contingency table, but AnyChart accepts any measure, and declaring one would announce "Count" for a chart of revenue.

- **Radar** and **polar** charts are the one family that cannot be recognised from a series at all. Their series report `seriesType()` as plain `'line'`, `'area'`, `'marker'` or `'column'`, so without the chart-level check a radar reads as an ordinary line chart — a mis-description rather than a gap. The adapter therefore asks `chart.getType()`: everything on a radar is read as a radar, and on a polar chart the wedge-drawn series (`column`, `area`, `polygon`) become a polar area while its lines and markers stay a radar. Both share MAIDR's radar trace and the same points; what changes is the announcement and the panning, which follows each spoke's angle around the circle. A polar `rangeColumn` series is skipped: its rows carry `low` / `high` and no `value`. On a polar chart left at its default linear x scale, AnyChart draws no mark for a row whose x is not a number (`'a'`, say), so those rows are not read either; a series made only of them is skipped, with a console warning saying to set `chart.xScale('ordinal')`. The highlight outlines a polar column's wedge and the marker of a line, area or marker series. A polar `polygon` or `polyline` draws no marker unless you turn markers on, only one stroke through its points; the adapter stamps that stroke, and MAIDR draws its own circle at each point's vertex on it. If a row has no value the stroke breaks there, so nothing is outlined for that series and the adapter warns. A radar or polar chart is highlighted only when it has one series, or when every series it draws is a polar `column` series. In that case each series' wedges are outlined; a row that has no value draws no wedge and is not outlined.

- **Dot plots** are the one reading a series cannot declare. A Cleveland dot plot is a `marker` series — the same series a scatter draws — and what separates the two is the scale beneath it: AnyChart gives a Cartesian chart an ordinal x scale and a scatter chart a linear one. So the adapter reads `chart.xScale().getType()` once per chart and promotes a `marker` series to a dot plot when it answers `'ordinal'`. Both are announced and navigated as bar charts are; the mark differs, and what a reader navigates does not. A `bubble` series is deliberately left alone: its rows carry a size, and a dot plot has nowhere to put one.

- **Lollipop** charts are AnyChart's `stick` series: a stroke from the baseline to the value. The adapter enables the series' markers, which is both what gives the chart its dots and the only element per point it can highlight — a stick is a tall thin stroke, and the geometric filter that finds line and scatter markers rejects it for exactly that shape.

- **Dumbbell** charts come from the `range-column` and `range-bar` series, whose rows carry `low` / `high` rather than `value`. AnyChart draws the pair as one floating bar rather than as two dots joined by a segment, so the mark is not the one the trace type is named after — but the reading is: two values per category, with the gap between them announced alongside each end. The ends are named `Low` and `High`, AnyChart's own names for the fields, because a range series records which value is the smaller and never what the pair is a comparison **of**; a caller who has better names sets `startLabel` / `endLabel` on the emitted layer. A row missing either end is dropped, since AnyChart draws no bar for one. The `hilo` series carries the same two fields and is **not** read: it is drawn as a bare stroke, which no lookup here can tell from a grid line, so it would announce correctly and never highlight.

- **Diverging bars** — a tornado chart, or a population pyramid — are **opt-in** via `bindAnyChart(chart, { diverging: true })`. AnyChart has no diverging chart type: the idiom is a stacked `anychart.bar()` whose two series straddle zero, and nothing distinguishes that from a stacked bar chart that happens to contain negative values. Guessing would not merely rename an ordinary chart — a diverging trace replaces the sign in every announcement with the name of a side, which is the one clue a reader would have that the reading was wrong. When declared, every bar series is merged into **one** layer, because the balance MAIDR announces is a difference read down a column of one grid; the values are emitted signed, exactly as the chart draws them, and each side is named by its series. A chart with fewer than two bar series keeps its ordinary bar layers and says why.

- **Tag clouds** come from `anychart-tag-cloud.min.js` and report `getType()` as `'tag-cloud'`. Axis labels fall back to `Term` and `Weight`. Highlighting pairs each term with its own `<text>` element by matching the rendered text rather than by counting DOM order: a cloud writes its words in packing order, which has no relation to the order they were declared in, so counting them off would announce one term while highlighting another. The match ignores case, because AnyChart draws every word in lower case ("Screen Reader" as "screen reader"). It lowercases the way AnyChart does, with JavaScript's `toLowerCase()`, which gives the same word on a page in any language: "İstanbul" is drawn and matched as "i̇stanbul", with a combining dot above the "i". Two terms that differ only in case are drawn alike, and are told apart by the order AnyChart 8.13 writes its words in: heaviest first, ties in the order the data lists them. That order is checked against the sizes the words are drawn at, since AnyChart sizes a word by its weight: where the heavier term's word is not the larger, or terms of one weight are drawn at different sizes, the cloud is left without a highlight and the console says why, rather than outlining each term on the other's word. AnyChart writes every word a second time, nearly invisible, to catch the pointer; that copy is passed over. Terms that do not match as many visible words as there are of them disable highlighting for the whole chart rather than placing a guess.

- **Choropleth** maps come from `anychart-map.min.js` plus a geodata file, and the `choropleth` series is what carries the data — `marker`, `bubble` and `connector` draw *over* a map rather than colouring it. The **series' own type is the whole detection**: `chart.getType()` is deliberately not required, because it answers `''` on a build without it and on a chart that has not been drawn, and gating on it would drop working maps. A row names a region by the id the geodata declared (`US.NV`) and never by name, so the name is read from the bound geo feature — `point.getFeatureProp()` where the build offers it, and the geodata's own `properties` matched by id otherwise. A region nothing names keeps its id, which is a poor name but a true one. Axis labels fall back to `Region` and `Value`.

  `lon` and `lat` are **deliberately omitted**. MAIDR's centroids are degrees east and north; what AnyChart has are its features' `middle-x` / `middle-y`, normalised coordinates in the map's own projection, which cannot be turned into degrees without inverting a projection the chart does not name. Passing them through would tell a reader that one region lies north of another when the map says nothing of the kind, so the map is read as a region list in declared order — the poorer reading the schema explicitly sanctions. `neighbors` is not derivable from AnyChart either and stays absent.

- **Gantt** charts come from `anychart-gantt.min.js`. `anychart.ganttProject()` and `anychart.ganttResource()` report `'gantt-project'` and `'gantt-resource'`, and the type name is corroborated structurally before anything is read: a gantt has no series API at all and its `chart.data()` hands back an `anychart.data.Tree` of tasks rather than a data view, so a chart naming itself a gantt with no tree behind it is bound as nothing rather than as an empty schedule. The tree is flattened depth-first — parents before their children, the order the chart stacks its rows in — into one lane per row. A parent task states no dates of its own, so the pair AnyChart derived for it (`autoStart` / `autoEnd`) is read instead; a task with a start and no end is a milestone and is emitted as the zero-length interval it is; a resource chart's `periods` array becomes several intervals in one lane. A task with no dates at all becomes an **empty lane** that still carries its name, which is what MAIDR's nested gantt shape exists to express. Axis labels fall back to `Date` and `Task` (`Resource` on a resource chart).

  The ends are restated in whole days — or hours, on a schedule spanning less than two days — and the unit is named alongside them, because a gantt is read for how long its intervals run and epoch milliseconds announce as an unreadable nine-digit figure. This is read rather than guessed: a gantt's timeline is a date-time scale, so what the tree holds is instants. The x axis carries a formatter that turns a position back into a date, so each end is still announced as one — in the zone AnyChart draws its timeline in, so a reader hears the date the chart shows wherever they are. That zone is UTC, or the offset the page sets with `anychart.format.outputTimezone()`, which the adapter reads from the `anychart` global when the chart is bound; a zone set after binding is not followed.

- **Sunburst** charts come from `anychart-sunburst.min.js` and report `getType()` as `'sunburst'`. Like the gantt, their data is an `anychart.data.Tree` on `chart.data()` rather than a data view, and the type name is corroborated by that tree before anything is read. The tree is walked depth-first and emitted as one node per ring segment, each carrying its name, its ancestors, and its own value. An **interior node carries no value**: AnyChart derives a total for the layout, and a node announced with a total the author never wrote states a magnitude the chart does not — while a leaf genuinely written as `0` keeps it. Axis labels fall back to `Node` and `Value`.

  Depth-first is not a convention chosen here; it is the order AnyChart draws the arcs in, which is what lets each node be pointed at individually. Measured on a deliberately unbalanced tree, so that depth-first and breadth-first disagree, the arcs came back depth-first — and `sort('asc')` / `sort('desc')` reorder the rings around the circle while leaving the drawing order alone.

- **Circle packings** come from `anychart-circle-packing.min.js` and are read as a `pack` — the same hierarchy as a treemap, drawn as nested circles sized by magnitude, which is what the reader is told is on the page. Two things make it the odd one out. It is the only chart here that reports **no `getType()` at all** (`toJson()` throws on it too), so it is identified by `labelsMode()` — its own label placement, and the one public method the other two hierarchy charts lack — corroborated by having no series API and a tree on `data()`. And it does not draw the tree in the author's order: it sorts each parent's children by magnitude, largest first, and walks depth first, which is the order the layer's nodes and selectors come back in.

  That order is **checked rather than assumed**. A packing sizes a circle by the square root of its magnitude, so within one parent's children `r / sqrt(total)` is a single constant; measured across four tree shapes it held to four significant figures every time. The pairing is confirmed against those radii before anything is stamped, so a future change in AnyChart's packing would cost the chart its highlight rather than quietly move it onto the wrong circle.

  **A tie is refused.** Two children of one parent with the same magnitude are drawn as two circles of the same radius, and a packing labels only its root — so nothing on the chart says which is which, and that chart binds as nothing rather than announcing one node's name over another's circle. An interior node is sized by its subtree, but that derived total is never emitted as its value: it orders the siblings and checks the circle, and the node's own value stays absent exactly as it is written.

- **Treemaps** are **not** read, though they draw the same hierarchy from the same tree (#1170). `anychart.treeMap()` shows an aggregate: `maxDepth` defaults to 1, so an interior node stands in for its whole subtree and the nodes beneath it have no element on the chart at all. Announcing the full hierarchy over that would name nodes the reader is not being shown, and pointing at one would outline its parent, so it binds as nothing instead.

  `anychart.timeline()` is **not** read. It is a third constructor with a series API of its own whose `moment` series are instants rather than intervals, and announcing one as a schedule would describe work the chart never drew; it binds as nothing instead.

A row whose value is `null`, absent, `NaN`, `true`, `false` or a string that is not a number draws nothing in AnyChart, and is announced as missing rather than as 0 on a column, bar, marker, line, area, stacked area, step, radar, polar, diverging bar or marimekko chart. So is an infinite value, which has no place on the value axis: AnyChart 8.13.0 does not draw a chart holding `Infinity` at all, and draws every mark of one holding `-Infinity` off the plot. A blank string (`''`) is drawn as a mark of height 0 and is read as 0. A marimekko category that a series has no row for is announced as missing too. A scatter point has no gap to announce, so a scatter leaves such a row out, and also a row whose `x` is `null`, `NaN`, a boolean or a string that is not a number on any x scale but an ordinal one; a console warning says how many rows it left out.

Such a row has no outline, and every other row keeps its own: the adapter pairs the marks AnyChart drew with the rows that drew one. On a line, area, step, radar or polar line or marker series the outline is the row's own marker, and on a polar column the row's own wedge. A column or bar chart whose category axis is inverted is not outlined at all when it has such a row, and the console says why. On a column, bar, dot or lollipop chart with such a row, a row of 0 is not outlined either.

Two or more `marker` or `bubble` series on the same scales — a scatter with a legend — are read as **one** point layer. Each point carries its series' name as its category and the layer lists the names in legend order, under the legend's title when the chart turns one on (`chart.legend().title('Team')`). MAIDR reads the whole cloud first, each series on an instrument of its own, and Page Up / Page Down move to a view of one series at a time. Series stay a layer each when they are drawn against scales of their own, when markers sit beside bubbles, when two series share a name, and when `selectors` names the marks of each series. A hidden series is left out, and one series alone is a plain layer with no category.

A bubble's `size` is read as a measured third quantity and announced with the point as **Size**, the word AnyChart's own tooltip uses, or as the `axes.z` passed to the adapter. It is the row's value, not the radius drawn: an empty string or `Infinity` draws a bubble and measures nothing, so that bubble is announced without one.

A bubble is outlined on the circle AnyChart draws for it, whatever its size. A row whose `size` is missing, `NaN`, a boolean or a string that is not a number draws no bubble, and neither does a negative size unless the series sets `displayNegative(true)`. A bubble series leaves such a row out, as a scatter does, and a console warning says how many rows it left out. A size of 0, `''`, a numeric string or `Infinity` draws a bubble and is kept.

### Dates

A line, step, area, scatter, column or bar chart on `anychart.scales.dateTime()` is announced in dates, in the zone AnyChart draws its ticks in: "1/15/2024", or "1/15/2024, 9:00 AM" when two points are less than a day apart. A box, a candlestick or a range column on such a scale is named by the same date, written out ("1/15/2024"). That zone is UTC unless the page sets `anychart.format.outputTimezone()`. The positions may be given as milliseconds, as `Date`s or as date strings; a string is read by the page's `anychart.format.parseDateTime`, as AnyChart reads it, so it follows `anychart.format.inputDateTimeFormat()`. Both settings are read when the chart is bound; one changed after binding is not followed. A chart on the default ordinal scale names its categories as written.

## Code Examples

### Bar Chart

```html
<div id="container" style="width: 700px; height: 400px"></div>
<script type="module">
  import { bindAnyChart } from 'https://cdn.jsdelivr.net/npm/maidr/dist/anychart.mjs';

  const chart = anychart.bar([
    ['Sat', 87], ['Sun', 76], ['Thu', 62], ['Fri', 19],
  ]);
  chart.title('The Number of Tips by Day');
  chart.xAxis().title('Day');
  chart.yAxis().title('Count');
  chart.container('container').draw();

  bindAnyChart(chart, {
    id: 'tips-bar',
    title: 'The Number of Tips by Day',
    axes: { x: 'Day', y: 'Count' },
  });
</script>
```

#### Multi-dataset Bar Charts

Adding multiple bar series to the same chart produces a dodged (grouped) bar trace in MAIDR — each series becomes its own row of bars, navigable with up / down arrows:

```html
<div id="container" style="width: 700px; height: 400px"></div>
<script type="module">
  import { bindAnyChart } from 'https://cdn.jsdelivr.net/npm/maidr/dist/anychart.mjs';

  const chart = anychart.bar();
  chart.bar([['Mon', 20], ['Tue', 14], ['Wed', 23]]).name('Lunch');
  chart.bar([['Mon', 12], ['Tue', 19], ['Wed', 15]]).name('Dinner');
  chart.title('Tips by Meal');
  chart.container('container').draw();

  bindAnyChart(chart, {
    id: 'tips-grouped',
    title: 'Tips by Meal',
    axes: { x: 'Day', y: 'Count' },
  });
</script>
```

Each `chart.bar(...)` call adds one series. The adapter walks every series via `chart.getSeriesCount()` / `chart.getSeriesAt(i)` and emits one MAIDR layer per series. Series names (set via `.name('Lunch')`) become the layer titles announced to screen readers.

**`anychart.bar()` is the sideways chart and `anychart.column()` the upright one**, and MAIDR announces each as it is drawn — AnyChart names the two arrangements as separate chart types rather than as an option on one. Every mark inside a bar chart follows: a `marker` series is a Cleveland dot plot, a `stick` a sideways lollipop, a `range-bar` a sideways dumbbell. The bar family's magnitude then travels in the point's `x`, and the two axis titles are swapped with the axes they name, since `chart.xAxis()` is the category axis whichever way the chart is drawn. `anychart.barmekko()` is not affected: despite the name it draws its categories across the page.

### Line Chart

```html
<div id="container" style="width: 700px; height: 400px"></div>
<script type="module">
  import { bindAnyChart } from 'https://cdn.jsdelivr.net/npm/maidr/dist/anychart.mjs';

  const chart = anychart.line([
    ['Mon', 4.2], ['Tue', 5.1], ['Wed', 6.3], ['Thu', 5.8],
    ['Fri', 7.4], ['Sat', 8.9], ['Sun', 7.7],
  ]);
  chart.title('Average Daily Sales');
  chart.container('container').draw();

  bindAnyChart(chart, {
    id: 'sales-line',
    title: 'Average Daily Sales',
    axes: { x: 'Day', y: 'Sales (thousands)' },
  });
</script>
```

### Scatter Plot

```html
<div id="container" style="width: 700px; height: 400px"></div>
<script type="module">
  import { bindAnyChart } from 'https://cdn.jsdelivr.net/npm/maidr/dist/anychart.mjs';

  const chart = anychart.scatter();
  chart.marker([
    { x: 1.1, value: 2.3 }, { x: 2.4, value: 3.9 },
    { x: 3.0, value: 5.2 }, { x: 4.5, value: 4.4 },
    { x: 5.2, value: 6.8 }, { x: 6.7, value: 7.1 },
  ]);
  chart.title('Sample Scatter Plot');
  chart.container('container').draw();

  bindAnyChart(chart, {
    id: 'sample-scatter',
    title: 'Sample Scatter Plot',
    axes: { x: 'X Value', y: 'Y Value' },
  });
</script>
```

### Box Plot

```html
<div id="container" style="width: 700px; height: 400px"></div>
<script type="module">
  import { bindAnyChart } from 'https://cdn.jsdelivr.net/npm/maidr/dist/anychart.mjs';

  // Rows: [x, lowest, q1, median, q3, highest]
  const chart = anychart.box([
    ['Set A', 760, 801, 848, 895, 965],
    ['Set B', 733, 853, 939, 980, 1080],
    ['Set C', 714, 762, 817, 870, 918],
  ]);
  chart.title('Distribution Summary');
  chart.container('container').draw();

  bindAnyChart(chart, {
    id: 'dist-box',
    title: 'Distribution Summary',
    axes: { x: 'Group', y: 'Value' },
  });
</script>
```

> **Note:** AnyChart's iterator API does not expose outlier arrays. The MAIDR representation reports only the five-number summary (min, Q1, median, Q3, max).

### Heatmap

```html
<!-- Heatmap is a separate AnyChart module on top of anychart-base -->
<script src="https://cdn.anychart.com/releases/8.13.0/js/anychart-heatmap.min.js"></script>

<div id="container" style="width: 700px; height: 400px"></div>
<script type="module">
  import { bindAnyChart } from 'https://cdn.jsdelivr.net/npm/maidr/dist/anychart.mjs';

  const data = [
    { x: 'Math', y: 'GPT-4', heat: 92 },
    { x: 'Math', y: 'Claude', heat: 89 },
    { x: 'Code', y: 'GPT-4', heat: 88 },
    { x: 'Code', y: 'Claude', heat: 91 },
  ];

  const chart = anychart.heatMap(data);
  chart.title('Model Scores by Task');
  chart.container('container').draw();

  bindAnyChart(chart, {
    id: 'scores-heat',
    title: 'Model Scores by Task',
    axes: { x: 'Task', y: 'Model' },
  });
</script>
```

### Clustered heatmap

Name the cluster of each column and row in the binder's options:

```js
bindAnyChart(chart, {
  xClusters: { s1: 'Control', s2: 'Control', s3: 'Treated' },
  yClusters: { BRCA1: 'DNA repair', TP53: 'DNA repair', MYC: 'Growth' },
});
```

An object goes from label to cluster name; a list gives one name per label in the order they are drawn, columns left to right and rows top to bottom, with `null` for none. MAIDR then names the clusters with each cell and adds **Clusters** to the rotor, which jumps from one to the next. `bindAnyCharts` takes the same two options and applies them to every heat map of the figure.

### Candlestick

```html
<!-- Candlestick is provided by the financial / stock module -->
<script src="https://cdn.anychart.com/releases/8.13.0/js/anychart-stock.min.js"></script>

<div id="container" style="width: 700px; height: 400px"></div>
<script type="module">
  import { bindAnyChart } from 'https://cdn.jsdelivr.net/npm/maidr/dist/anychart.mjs';

  // Rows: [x, open, high, low, close]
  const chart = anychart.candlestick([
    ['2024-01-01', 100, 110,  95, 108],
    ['2024-01-02', 108, 115, 105, 112],
    ['2024-01-03', 112, 113, 100, 102],
    ['2024-01-04', 102, 108,  98, 106],
  ]);
  chart.title('Daily OHLC Prices');
  chart.container('container').draw();

  bindAnyChart(chart, {
    id: 'ohlc-candle',
    title: 'Daily OHLC Prices',
    axes: { x: 'Date', y: 'Price (USD)' },
  });
</script>
```

### Pie Chart

```html
<div id="container" style="width: 700px; height: 400px"></div>
<script type="module">
  import { bindAnyChart } from 'https://cdn.jsdelivr.net/npm/maidr/dist/anychart.mjs';

  const chart = anychart.pie([
    ['Apples', 30], ['Bananas', 50], ['Cherries', 20], ['Dates', 12],
  ]);
  chart.title('Fruit Sales by Variety');
  // chart.innerRadius('40%');  // makes it a doughnut; nothing else changes
  chart.container('container').draw();

  bindAnyChart(chart, {
    id: 'fruit-pie',
    title: 'Fruit Sales by Variety',
    axes: { x: 'Fruit', y: 'Units sold' },
  });
</script>
```

Left and Right move between slices; Up and Down are out of bounds, since a pie is a single row. Each slice announces its label, its value, and its share of the whole — "Fruit is Apples, Units sold is 30, Percentage is 26.8%". The binder stamps a `data-maidr-anychart-pie-slice` attribute on each rendered wedge in data order, so highlighting needs no manual `selectors` entry.

## Binder Options

```ts
bindAnyChart(chart, {
  id?: string;                                     // defaults to container element's id
  title?: string;                                  // defaults to chart.title().text(), when the chart draws it
  axes?: { x?: string; y?: string };               // override axis labels (default: the axis titles the chart draws)
  selectors?: Array<string | string[] | undefined>; // per-series CSS selectors for SVG highlighting
  xClusters?, yClusters?                           // a heat map's clusters; see Clustered heatmap
});
```

### The `selectors` Option

For bar, line, scatter, box, heatmap, and candlestick charts the adapter auto-discovers the SVG elements it needs to highlight (see [How Highlighting Works (Advanced)](#how-highlighting-works-advanced) below). For charts where the heuristics fall short — or to override them — pass explicit CSS selectors:

```js
// 1. Per-series selectors. Each array entry maps to a series by index.
bindAnyChart(chart, {
  selectors: ['.series-0 rect', '.series-1 rect'],
});

// 2. Skip highlighting for a specific series with `undefined`.
bindAnyChart(chart, {
  selectors: ['.series-0 rect', undefined], // series 1 gets no highlight
});

// 3. Single-element array — applied to every series.
bindAnyChart(chart, {
  selectors: ['.chart rect'],
});

// 4. Per-point selectors via nested string[] (one entry per data point).
bindAnyChart(chart, {
  selectors: [['#bar-mon', '#bar-tue', '#bar-wed']],
});
```

Selectors are resolved against the chart container, so they may be scoped relatively (e.g. `'.series-0 rect'` rather than `'#container .series-0 rect'`).

## Multi-Panel Figures

AnyChart has no native facet/small-multiples concept — the idiom is one chart instance per container. `bindAnyCharts()` groups several drawn charts into ONE multi-panel MAIDR figure: users navigate between panels with arrow keys, press <kbd>Enter</kbd> to drill into a panel, and <kbd>Esc</kbd> to return to panel navigation.

```html
<!-- Keep all panel containers inside ONE wrapper element. -->
<div id="dashboard">
  <div id="panel-q1"></div>
  <div id="panel-q2"></div>
  <div id="panel-q3"></div>
  <div id="panel-q4"></div>
</div>
<script type="module">
  import { bindAnyCharts } from 'https://cdn.jsdelivr.net/npm/maidr/dist/anychart.mjs';

  // q1…q4 are ordinary drawn AnyChart instances, one per container.
  // A 2D array maps 1:1 onto the subplot grid (visual reading order,
  // top-left panel first). Ragged rows are fine; empty rows are not.
  bindAnyCharts(
    [
      [q1, q2],
      [q3, q4],
    ],
    { id: 'sales-by-quarter', title: 'Sales by Quarter' },
  );
</script>
```

A flat array works too — arrange it with `options.layout`:

```js
// Chunk row-major into 2 columns → [[q1, q2], [q3, q4]].
bindAnyCharts([q1, q2, q3, q4], { layout: { columns: 2 } });

// Or derive the grid from each container's on-page position:
// containers are clustered into rows by their top edge and sorted
// left-to-right within each row.
bindAnyCharts([q1, q2, q3, q4], { layout: 'auto' });
```

How it fits together:

- **Panel names** — each chart's own `title()` becomes its panel's display name in MAIDR's subplot summaries. `options.title` names the whole figure, and `options.axes` (when set) overrides every panel's axis labels; otherwise axis titles are extracted per chart.
- **Per-panel highlighting** — the adapter stamps `data-maidr-anychart-panel="<figureId>-<row>-<col>"` on each chart's own `<svg>` and scopes every highlight selector to that panel, so highlighting can never leak between panels (or between figures on the same page).
- **Visual navigation order** — MAIDR resolves each panel's on-screen position by measuring the element matched by that same per-panel `svg[data-maidr-anychart-panel="…"]` selector, so panel numbering follows visual reading order (top-left is "Subplot 1") and the Up/Down arrows on multi-ROW grids move visually up/down.
- **One mount point** — the combined `maidr-data` attribute goes on a transparent host `<div>` wrapping the panels' common ancestor, so place all panel containers inside one wrapper element (or under one common parent). Charts drawn onto a shared Stage/container are **not** supported — give each chart its own container.
- **Panel CSS** — binding may move contiguous panel containers into MAIDR's transparent host `<div>`, so they are no longer direct children of your wrapper. Size panel containers with a class or descendant selector (e.g. `#dashboard .panel { … }`), **not** a child combinator like `#dashboard > div`, which stops matching after binding and breaks later AnyChart re-layouts (window resize, `chart.draw()` on data updates). Panels with other content interleaved between them (headings, captions) are fine: the adapter then wraps their shared ancestor in place instead of moving them, preserving page order.
- **Options** — `bindAnyCharts(charts, { id?, title?, axes?, layout? })`. The per-series `selectors` override is not available in grouped mode.

`anyChartsToMaidr(charts, options)` is the matching data-only converter (same relationship as `anyChartToMaidr()` to `bindAnyChart()`): it returns the combined `Maidr | null` without touching the DOM. Note that its default selectors refer to panel attributes that only `bindAnyCharts()` stamps, and that you should pass a stable `id` if you need deterministic output.

Known limitation: because AnyChart SVGs contain no per-panel `g[id^="axes_"]` groups, there is no visual panel-outline highlight while navigating between panels (panel navigation, text, audio, and per-point highlighting inside each panel are unaffected).

See [`examples/anychart/multipanel.html`](https://github.com/xability/maidr/blob/main/examples/anychart/multipanel.html) for a complete 2×2 dashboard.

## How Highlighting Works (Advanced)

AnyChart's SVG output uses opaque, internally-generated ids (`ac_path_*`, `ac_rect_*`, `ac_layer_*`) and does not expose stable CSS classes. To still provide reliable per-point highlighting without forcing every consumer to write selectors, `bindAnyChart()` stamps stable `data-maidr-anychart-*` attributes onto the relevant SVG elements after the chart renders:

| Chart type | Attribute | Value format |
|------------|-----------|--------------|
| Bar / column / diverging | `data-maidr-anychart-bar` | `"<seriesIndex>-<pointIndex>"` |
| Line / area / spline / step / stick | `data-maidr-anychart-line-point` | `"<seriesIndex>-<pointIndex>"` |
| Scatter / marker / bubble / dot plot | `data-maidr-anychart-point` | `"<seriesIndex>-<pointIndex>"` |
| Dumbbell (`range-column` / `range-bar`) | `data-maidr-anychart-pair` | `"<seriesIndex>-<pairIndex>"` |
| Box plot | `data-maidr-anychart-box` | `"<seriesIndex>-<pointIndex>"` |
| Heatmap | `data-maidr-anychart-heatmap-cell` | `"<rowIndex>-<colIndex>"` |
| Candlestick / OHLC | `data-maidr-anychart-candlestick-cell` | `"<seriesIndex>-<pointIndex>"` |
| Pie | `data-maidr-anychart-pie-slice` | `"<seriesIndex>-<sliceIndex>"` |
| Funnel / pyramid | `data-maidr-anychart-funnel-stage` | `"<seriesIndex>-<stageIndex>"` |
| Tag cloud | `data-maidr-anychart-word` | `"<seriesIndex>-<termIndex>"` |
| Sankey | `data-maidr-anychart-flow` | `"<seriesIndex>-<flowIndex>"` |
| Waterfall | `data-maidr-anychart-waterfall-step` | `"<seriesIndex>-<stepIndex>"` |
| Radar / polar | `data-maidr-anychart-spoke` | `"<seriesIndex>-<spokeIndex>"`; on the stroke of a polar `polygon` / `polyline` without markers, `"<seriesIndex>-outline"` |
| Marimekko | `data-maidr-anychart-tile` | `"<seriesIndex>-<categoryIndex>"` |
| Choropleth | `data-maidr-anychart-region` | `"<seriesIndex>-<regionIndex>"` |
| Gantt | `data-maidr-anychart-task-bar` | `"<laneIndex>-<intervalIndex>"` |
| Sunburst | `data-maidr-anychart-sunburst-node` | `"<nodeIndex>"`, depth-first |
| Pack | `data-maidr-anychart-pack-node` | `"<nodeIndex>"`, depth-first, siblings largest first |

The adapter's generated `selectors` then target those attributes (e.g. `[data-maidr-anychart-bar="0-3"]`), which keeps highlighting stable across re-renders.

#### After a redraw

AnyChart draws a chart again when a legend item is clicked, when its container is resized and when its data changes, and fires `chartdraw` when it is done. On each one with the chart laid out on the page, the adapter takes its stamps off and stamps the chart again from scratch, as binding did, so the stamps say what the drawing now holds. A series a legend click showed is stamped, and a mark the redraw reused for another point is stamped as that point. MAIDR's own hidden copies of the marks it outlines, there while the reader is in the chart, are passed over. The adapter then reads the chart again and hands MAIDR the new data through `window.maidrLive.setData`, as the ApexCharts adapter does. A redraw whose data reads as before, such as one for a resize, is handed over only while the reader is in the chart, where it has moved the marks the outline stands on: MAIDR puts a reader who comes back to a chart where they left it unless its data was replaced while they were away.

A series hidden with `enabled(false)` or with its legend item is not read: it is left out of the data, whether it was hidden before the chart was bound or after. Every chart is bound with `live: true`, which is what makes MAIDR apply the new data while the reader is in the chart, keeping their place when the chart still has the same layers. The outline then follows the marks a rescale moved. When a legend click changes how many layers the chart has, MAIDR starts the reader again at the beginning of the chart. Live data also makes MAIDR's monitor mode (M) available; a redraw replaces the data rather than appending to it, so monitor mode has nothing to announce here.

#### Layer discrimination

For heatmap and candlestick charts, the stamping logic must find the correct `<g>` layer holding the data paths. AnyChart applies a `clip-path="url(#ac_clip_*)"` attribute to series-data layers so that rendering is clipped to the plot area; chart-level layers (axes, gridlines, background) are intentionally **unclipped** so they can paint outside the plot area (axis labels, ticks, title space).

The adapter uses this `clip-path` presence as the primary discriminator when picking the series layer. Without it, the chosen layer can end up being the axes/background group — whose children outnumber the actual data paths — producing off-by-one highlighting (the first highlight covers the background and the last data point is missed). Defense-in-depth path filters also skip:

- Paths with `fill-opacity < 1` (hover / selection overlays).
- Degenerate paths whose `d` attribute contains a single SVG command (clip-path boundary sentinels).

Two families cannot be found by counting at all:

- A **choropleth** is *located* rather than counted. AnyChart paints every feature of the bound geodata — all fifty states for a table naming six — in the geodata's order rather than the data's, and the paths carry no id, so counting them off would put California's highlight on Alabama's shape. Each region is instead matched to the shape whose own box is the one `point.getFeatureBounds()` says the chart drew it at. A region matching no shape, or more than one, disables highlighting for the whole map.
- A **gantt** is picked out by count, but from more filled shapes than any other chart here: the row stripes behind both halves of the split widget, the header, and the progress fill inside a bar that has one. When the whole SVG holds exactly as many filled paths as the schedule has intervals they are the bars; otherwise the search narrows to the `<g>` layer holding exactly that many, once the progress fills are set aside: AnyChart draws each one into the bars' layer, from its task's start and inside its task's bar, so in a layer holding more shapes than the schedule has intervals, a shape that starts where an earlier one starts and lies within it is not counted. Two layers answering to the same count — the stripes behind a one-interval-per-row project chart are exactly that — are separated by the one property a schedule has and a backdrop does not: its bars begin and end in different places. Anything still ambiguous is left unstamped and said out loud.

If you want to bypass auto-stamping entirely, pass explicit `selectors` — they always take precedence over the generated `data-maidr-anychart-*` selectors.

## Keyboard Controls

Once a chart is focused, use standard MAIDR keyboard shortcuts:

| Function | Key (Windows) | Key (Mac) |
|----------|--------------|-----------|
| Move between data points | Arrow keys | Arrow keys |
| Go to extremes | Ctrl + Arrow | Cmd + Arrow |
| Toggle Sonification | S | S |
| Toggle Braille Mode | B | B |
| Toggle Text Mode | T | T |
| Toggle Review Mode | R | R |
| Auto-play | Ctrl + Shift + Arrow | Cmd + Shift + Arrow |
| Stop Auto-play | Ctrl | Cmd |

For the full list, see the [Keyboard Controls](CONTROLS.md) reference.

## Integration Comparison

| Feature | Vanilla JS (CDN) | React Component | AnyChart Adapter |
|---------|-----------------|-----------------|------------------|
| Setup | `maidr-data` attribute with JSON | `data` prop on `<Maidr>` | `bindAnyChart(chart, opts)` after `draw()` |
| Data source | Manual JSON schema | Manual JSON schema | Auto-extracted from AnyChart series |
| SVG selectors | Manual CSS selectors | Manual CSS selectors | Optional `selectors` option |
| Configuration | Required | Required | Minimal — id, title, axes only |
| Chart types | All MAIDR types | All MAIDR types | 14 AnyChart families |
| Dynamic charts | Manual init | React lifecycle | Followed on every redraw |

## npm Installation (Optional)

For bundler-based projects:

```bash
npm install maidr anychart
```

```ts
import anychart from 'anychart';
import 'maidr'; // loads the core runtime (registers maidr:bindchart listener)
import { bindAnyChart } from 'maidr/anychart';

const chart = anychart.bar([['Mon', 20], ['Tue', 14], ['Wed', 23]]);
chart.container('container').draw();

bindAnyChart(chart, {
  id: 'my-chart',
  title: 'Tips by Day',
  axes: { x: 'Day', y: 'Count' },
});
```

Both `maidr` and `maidr/anychart` ship ESM modules with TypeScript declarations.

## Advanced: Manual Data Extraction

In addition to the one-line `bindAnyChart()` binder, the adapter exports a lower-level `anyChartToMaidr()` function that returns the generated MAIDR JSON without touching the DOM or dispatching any events:

```ts
import { anyChartToMaidr } from 'maidr/anychart';

const chart = anychart.bar([['Mon', 20], ['Tue', 14], ['Wed', 23]]);
chart.container('container').draw();

const maidrData = anyChartToMaidr(chart, {
  id: 'tips-bar',
  title: 'Tips by Day',
  axes: { x: 'Day', y: 'Count' },
});
// maidrData is a Maidr JSON object, or null if no convertible series found.
```

Useful when you want to:

- Pass the data to the React `<Maidr data={maidrData}>` component instead of the vanilla DOM binder.
- Persist / serialize the MAIDR schema (e.g. cache it, send it to a server, snapshot it for testing).
- Inspect what the adapter extracted before binding (debugging unsupported series types).
- Combine multiple chart conversions into a single composite MAIDR figure.

`anyChartToMaidr()` accepts the same options as `bindAnyChart()` (`id`, `title`, `axes`, `selectors`) and returns the same `Maidr | null` shape that the binder produces internally — the binder just additionally writes the JSON to the container's `maidr-data` attribute and fires the `maidr:bindchart` event.

## API Documentation

For the complete TypeScript API reference, see the [API Documentation](api/index.html).
