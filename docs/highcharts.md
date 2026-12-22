# Highcharts Integration

MAIDR provides a dedicated adapter for [Highcharts](https://www.highcharts.com/) that converts a rendered chart instance into MAIDR-compatible data. Once converted, the chart is fully accessible via audio sonification, text descriptions, braille output, and keyboard navigation.

Highcharts is **not bundled** — bring your own copy. The adapter only reads from the Highcharts chart API; it has zero runtime dependency on Highcharts itself.

## Quick Start

Render your chart with Highcharts, convert it with `maidrHighcharts.highchartsToMaidr()`, attach the result as a `maidr-data` attribute, and let MAIDR pick it up:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>My Highcharts Chart</title>
    <!-- 1. Load Highcharts -->
    <script src="https://cdn.jsdelivr.net/npm/highcharts/highcharts.js"></script>
    <!-- 2. Load MAIDR core + the Highcharts adapter -->
    <script src="https://cdn.jsdelivr.net/npm/maidr/dist/maidr.js"></script>
    <script src="https://cdn.jsdelivr.net/npm/maidr/dist/highcharts.js"></script>
  </head>
  <body>
    <div id="chart" style="width: 700px; height: 500px"></div>

    <script>
      // 3. Render your chart normally
      const chart = Highcharts.chart('chart', {
        chart: { type: 'column' },
        title: { text: 'Tips by Day' },
        xAxis: { categories: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] },
        yAxis: { title: { text: 'Count' } },
        series: [{ name: 'Tips', data: [20, 14, 23, 25, 22] }],
      });

      // 4. Convert and attach to the container
      const maidrData = maidrHighcharts.highchartsToMaidr(chart, { id: 'chart' });
      document.getElementById('chart').setAttribute('maidr-data', JSON.stringify(maidrData));

      // 5. (Optional) Highcharts' tooltip and hover state follow MAIDR's cursor
      maidrHighcharts.createHighchartsSync(chart);
    </script>
  </body>
</html>
```

The adapter exposes a global `maidrHighcharts` object with `highchartsToMaidr()` and `createHighchartsSync()`. This works directly from `file://` URLs — no module server required.

This binds a chart drawn while the page loads. A chart drawn later — after an awaited `fetch`, say — is bound by dispatching `maidr:bindchart` as well, and a bound chart drawn again is handed its new data with `window.maidrLive.setData()`; see [Charts drawn after the page loads](#charts-drawn-after-the-page-loads).

Once the page loads, click on the chart (or Tab to it) and MAIDR activates with:

- **Audio sonification** — tones representing data values
- **Text descriptions** — spoken via screen readers
- **Braille output** — refreshable braille display support
- **Keyboard navigation** — arrow keys to move between data points

## How It Works

The adapter pipeline runs in three short steps:

1. **Read** — `highchartsToMaidr(chart)` reads `chart.series`, `chart.xAxis`, `chart.yAxis`, `chart.title`, and (when present) `chart.subtitle` / `chart.caption`. Each series is mapped to a MAIDR `TraceType` based on its rendered type (`bar`, `line`, `scatter`, etc.) and Highcharts `stacking` mode. Each axis is named by the title the chart draws on it; an axis drawn without a title, or not drawn at all (`visible: false`), is left unnamed, so MAIDR says its label is not available rather than calling it "X".
2. **Locate** — Scoped CSS selectors are generated per chart container so MAIDR can highlight the correct SVG element for the active data point.
3. **Sync (optional)** — `createHighchartsSync(chart)` watches the chart for the highlight MAIDR draws as the reader moves and points Highcharts' native `tooltip.refresh()` and `point.setState('hover')` at the same point, so the chart's own tooltip follows the reader.

The chart's title is `chart.title`. A series' `name` names its layer, which Page Up and Page Down announce; it is never read as the chart's title.

## Installation

### CDN (script tags — works on `file://` and any web server)

```html
<script src="https://cdn.jsdelivr.net/npm/highcharts/highcharts.js"></script>
<script src="https://cdn.jsdelivr.net/npm/maidr/dist/maidr.js"></script>
<script src="https://cdn.jsdelivr.net/npm/maidr/dist/highcharts.js"></script>
<script>
  // Globals: Highcharts, maidrHighcharts
  const maidrData = maidrHighcharts.highchartsToMaidr(chart, { id: 'chart' });
</script>
```

> **CDN note:** Use `cdn.jsdelivr.net/npm/highcharts/...` rather than `code.highcharts.com/...` for local `file://` testing — the official Highcharts CDN's WAF blocks requests with no `Referer` header (which `file://` origins always send), returning HTTP 403. jsDelivr does not have this restriction.

### ESM (modern build tooling / bundlers)

```html
<script src="https://cdn.jsdelivr.net/npm/highcharts/highcharts.js"></script>
<script type="module">
  import { createHighchartsSync, highchartsToMaidr } from 'https://cdn.jsdelivr.net/npm/maidr/dist/highcharts.mjs';
</script>
```

> ESM imports require an HTTP(S) origin (CORS blocks them on `file://`). For local-file demos, use the UMD `dist/highcharts.js` bundle above.

### npm

```bash
npm install maidr highcharts
```

```ts
import Highcharts from 'highcharts';
import { createHighchartsSync, highchartsToMaidr } from 'maidr/highcharts';
```

## Supported Chart Types

### Stable chart types

| MAIDR Type | Highcharts series type(s) | Example |
|------------|---------------------------|---------|
| Bar | `bar`, `column`, `columnpyramid` (requires `highcharts-more.js`), `pictorial` (requires `modules/pictorial.js`) | [highcharts-bar.html](examples/highcharts-bar.html) |
| Line | `line`, `spline` | [highcharts-line.html](examples/highcharts-line.html) |
| Step | `line`, `spline` + `step: 'left' \| 'center' \| 'right'` | [highcharts-line.html](examples/highcharts-line.html) |
| Scatter | `scatter` on numeric axes, `bubble` (requires `highcharts-more.js`) on any axis; several series on the same axes are one layer with a view per series | [highcharts-scatter.html](examples/highcharts-scatter.html) |
| Box Plot | `boxplot` | [highcharts-box.html](examples/highcharts-box.html) |
| Heatmap | `heatmap` (requires `modules/heatmap.js`) | [highcharts-heatmap.html](examples/highcharts-heatmap.html) |
| Scatter | `mappoint` (Highmaps — requires `maps/highmaps.js`), placed by `lat`/`lon` | — |
| Histogram | `histogram` (requires `modules/histogram-bellcurve.js`) | [highcharts-histogram.html](examples/highcharts-histogram.html) |
| Candlestick | `candlestick`, `ohlc`, `hlc` (Highstock) | [highcharts-candlestick.html](examples/highcharts-candlestick.html) |
| Stacked Bar | `column`/`bar` + `plotOptions.column.stacking: 'normal'` | [highcharts-stacked.html](examples/highcharts-stacked.html) |
| Dodged (Grouped) Bar | `column`/`bar` (default, no stacking) with multiple series | [highcharts-dodged.html](examples/highcharts-dodged.html) |
| Normalized Bar | `column`/`bar` + `plotOptions.column.stacking: 'percent'` | [highcharts-normalized.html](examples/highcharts-normalized.html) |
| Pie | `pie` (a doughnut is a `pie` with an `innerSize`), `item` (requires `modules/item-series.js`) | [highcharts-pie.html](examples/highcharts-pie.html) |
| Smooth | `bellcurve` (requires `modules/histogram-bellcurve.js`) | [highcharts-bellcurve.html](examples/highcharts-bellcurve.html) |
| Line (Pareto) | `pareto` (requires `modules/pareto.js`) — the cumulative curve over a bar chart | [highcharts-pareto.html](examples/highcharts-pareto.html) |

### Experimental chart types

These may change without a deprecation period; see [Trace type stability](SCHEMA.md#trace-type-stability).

| MAIDR Type | Highcharts series type(s) | Example |
|------------|---------------------------|---------|
| Area [experimental] | `area`, `areaspline` | [highcharts-area.html](examples/highcharts-area.html) |
| Stacked Area [experimental] | `area`/`areaspline` + `stacking: 'normal'`, `streamgraph` (requires `modules/streamgraph.js`) | [highcharts-area.html](examples/highcharts-area.html) |
| Normalized Area [experimental] | `area`/`areaspline` + `stacking: 'percent'` | [highcharts-area.html](examples/highcharts-area.html) |
| Dot Plot [experimental] | `scatter` on a category x axis | [highcharts-dot.html](examples/highcharts-dot.html) |
| Lollipop [experimental] | `lollipop` (requires `highcharts-more.js`, `modules/dumbbell.js` and `modules/lollipop.js`) | [highcharts-lollipop.html](examples/highcharts-lollipop.html) |
| Funnel [experimental] | `funnel`, `pyramid` (requires `modules/funnel.js`) | [highcharts-funnel.html](examples/highcharts-funnel.html) |
| Word Cloud [experimental] | `wordcloud` (requires `modules/wordcloud.js`) | [highcharts-wordcloud.html](examples/highcharts-wordcloud.html) |
| Sankey [experimental] | `sankey` (requires `modules/sankey.js`), `arcdiagram` (requires `modules/sankey.js` and `modules/arc-diagram.js`) | [highcharts-sankey.html](examples/highcharts-sankey.html) |
| Venn [experimental] | `venn`, `euler` (requires `modules/venn.js`) | — |
| Chord [experimental] | `dependencywheel` (requires `modules/sankey.js` and `modules/dependency-wheel.js`) | [highcharts-chord.html](examples/highcharts-chord.html) |
| Network [experimental] | `networkgraph` (requires `modules/networkgraph.js`) | [highcharts-network.html](examples/highcharts-network.html) |
| Treemap [experimental] | `treemap` (requires `modules/treemap.js`) | [highcharts-treemap.html](examples/highcharts-treemap.html) |
| Sunburst [experimental] | `sunburst` (requires `modules/sunburst.js`, which ships treemap) | [highcharts-sunburst.html](examples/highcharts-sunburst.html) |
| Tree [experimental] | `organization` (requires `modules/sankey.js` and `modules/organization.js`), read as a hierarchy with no magnitude | — |
| Tree [experimental] | `treegraph` (requires `modules/treegraph.js`, which ships treemap) | — |
| Tree [experimental] | `timeline` (requires `modules/timeline.js`) — a row of named events, read as a tree of one level | [highcharts-timeline.html](examples/highcharts-timeline.html) |
| Pack [experimental] | `packedbubble` (requires `highcharts-more.js`) | — |
| Gauge [experimental] | `gauge`, `solidgauge` (require `highcharts-more.js`; solid gauge also `modules/solid-gauge.js`), `bullet` (requires `modules/bullet.js`) | [highcharts-gauge.html](examples/highcharts-gauge.html) |
| Waterfall [experimental] | `waterfall` (requires `highcharts-more.js`) | [highcharts-waterfall.html](examples/highcharts-waterfall.html) |
| Error Bar [experimental] | `errorbar` (requires `highcharts-more.js`), reading its estimates from the series it is `linkedTo`; `arearange`, `areasplinerange`, `columnrange` (require `highcharts-more.js`), each read as the band of intervals it draws | [highcharts-errorbar.html](examples/highcharts-errorbar.html) |
| Dumbbell [experimental] | `dumbbell` (requires `highcharts-more.js` and `modules/dumbbell.js`) | [highcharts-dumbbell.html](examples/highcharts-dumbbell.html) |
| Gantt [experimental] | `gantt` (requires `modules/gantt.js`), `xrange` (requires `modules/xrange.js`) | [highcharts-gantt.html](examples/highcharts-gantt.html) |
| Radar [experimental] | `chart.polar: true` with `line`/`spline`/`area`/`areaspline` series (requires `highcharts-more.js`) | [highcharts-radar.html](examples/highcharts-radar.html) |
| Polar Area [experimental] | `chart.polar: true` with `column`/`bar` series — a wind rose or coxcomb (requires `highcharts-more.js`) | [highcharts-radar.html](examples/highcharts-radar.html) |
| Parallel Coordinates [experimental] | `chart.parallelCoordinates: true` (requires `modules/parallel-coordinates.js`) | [highcharts-parallel.html](examples/highcharts-parallel.html) |
| Diverging Bar [experimental] | two `column`/`bar` series with `stacking: 'normal'`, one growing each way | [highcharts-diverging.html](examples/highcharts-diverging.html) |
| Bump [experimental] | `line`/`spline` series carrying ranks on a `reversed` y axis | [highcharts-bump.html](examples/highcharts-bump.html) |
| Hexbin [experimental] | `tilemap` with a tessellating `tileShape` — `hexagon` (the default), `diamond` or `circle` (requires `modules/heatmap.js` and `modules/tilemap.js`) | [highcharts-hexbin.html](examples/highcharts-hexbin.html) |
| Volcano [experimental] | `scatter` declared with `significancePlot: { type: 'volcano' }` | [highcharts-volcano.html](examples/highcharts-volcano.html) |
| Manhattan [experimental] | `scatter` series, one per chromosome, declared with `significancePlot: { type: 'manhattan' }` | [highcharts-manhattan.html](examples/highcharts-manhattan.html) |
| Survival [experimental] | `line`/`spline` declared with `custom.maidr: { type: 'survival' }`, absorbing a linked `scatter` and `arearange` | [highcharts-survival.html](examples/highcharts-survival.html) |
| Precision-Recall Curve [experimental] | `line`/`spline` declared with `custom.maidr: { type: 'pr_curve' }`, merging the curves that follow it | — |
| Percentile Band [experimental] | a median `line`/`spline` declared with `custom.maidr: { type: 'percentile_band', bands: [...] }`, absorbing the `arearange`/`areasplinerange` series it names | — |
| Forest [experimental] | the estimate series declared with `custom.maidr: { type: 'forest', … }`, taking its interval from the `errorbar` linked over it | [highcharts-forest.html](examples/highcharts-forest.html) |
| Choropleth [experimental] | `map` (Highmaps — requires `maps/highmaps.js` and a map topology) | [highcharts-choropleth.html](examples/highcharts-choropleth.html) |
| Choropleth [experimental] | `mapbubble` (Highmaps — requires `maps/highmaps.js`), sized by `z` | — |
| Mosaic [experimental] | `variwide` (requires `modules/variwide.js`) | [highcharts-variwide.html](examples/highcharts-variwide.html) |

### Notes on these chart types

> **Pie note:** a pie series is bound to no axis, so `axes.x` and `axes.y` are named `Label` and `Value` rather than read from an axis title. Highcharts renders the wedges in `series.data` order, so slice *k* is wedge *k* and highlighting is index-aligned without any extra configuration. The same holds for word cloud layers, whose dimensions are named `Term` and `Weight`, and for funnel layers, named `Count` and `Stage`: a `funnel` or `pyramid` lies on its side, because Highcharts stacks the segments one above another, so the count is the layer's `x`, and Up and Down move between the stages as they are drawn, a funnel's first stage at the top and a pyramid's at the bottom.

> **Pareto note:** a `pareto` series is the cumulative curve Highcharts draws over a bar chart's columns, as its own series — so it reads as a second `line` layer beside the bar layer the columns already produce, which is what the chart is. **Its numbers are percentages, not a running total.** Measured on Highcharts 11 over base counts of 80, 60, 40, 20 (total 200), the series carries 40, 70, 90, 100 rather than 80, 140, 180, 200 — so nothing converts them back into counts, because the chart does not draw counts. The axis they are bound to is the secondary one the author titled, conventionally "Cumulative %", which `getAxisLabel` reads off the series' own axis.

> **Bell curve note:** a `bellcurve` series fits a normal distribution to another series and evaluates it at points the *renderer* chooses, so it is read as a `smooth` rather than a `line`. Measured on Highcharts 11: the same nine observations give 19 points by default and 31 under `pointsInInterval: 5`, so the sample count is a drawing parameter and announcing those points as a series of observations would hand a reader a sample size the chart invented. The observations are a separate series — `baseSeries` — which the adapter reads on its own terms, so a chart drawing both gets both. The axes are the curve's own, which is where a bell curve is conventionally drawn: a curve bound to a secondary pair is named by that pair's titles rather than by the base series'.

> **Timeline note:** a timeline is a row of named events, and its whole payload is *which events happened, in what order* — so it is read as a tree of one level, as MAIDR reads a Mermaid timeline: each event is announced by the text its box draws, "Event is First artificial satellite, 1957 Sputnik 1", Right moves to the next, and `p` says where it is among them, "Position is 1 of 5". It used to be read as a scatter, and every event was announced after two numbers the chart does not draw — its index on the hidden x axis and the constant 1 Highcharts puts on `y`, "X is 0, Y is 1" — since a scatter has no way to say it has no second measure. With no magnitude to it, every event is pitched the same and panned by its place along the row. The layer names its chart a timeline (`typeLabel`), with a guide to one, so the chart's name, the instruction on entering it and the description say "Timeline". Each event's name is both of the strings its box draws, joined: `name` on the first line and `label` on the second; on the ordinary timeline, whose x axis is hidden and counts 0, 1, 2, 3, `label` is the only place the date appears at all. On a `datetime` x axis the event's date is its `x`, so the date leads. It is written in English, day, month and year, in the time zone the chart draws its dates in, as the gantt's dates are, whatever format the chart's own axis uses; a time zone the browser cannot name leaves the date out, and the event is still named by its box. Two events whose names come out the same are told apart by a count, "Launch (2)". `description` is not folded in — it is the tooltip's text rather than anything drawn.

> **Item note:** an `item` chart is a pie drawn as discrete symbols — a parliament diagram is the canonical one, each seat a dot. Highcharts registers it as its own series type and documents it as inheriting from `pie`, and its points carry the same `name` and `y` a pie's do, so it reads through the same converter and announces identically to the pie of the same data. Without that it fell to the dispatch's `default:` and its chart came out with no layers at all (#1138) — the same gap `columnpyramid` and `pictorial` had against `column`, and the same answer: the painting differs, the data does not.

> **Column-family note:** `columnpyramid` and `pictorial` are a column drawn differently — a tapered outline, and a repeated icon — and carry the same `point.y` per category that `column` does, so they read as bars. `streamgraph` is a stacked area under its own series name and reads as one. `bubble` reads as a scatter rather than as a dot plot even on a category axis, because a dot plot is one value per category and a bubble has two — the category name is not lost either way, it travels as `xLabel`. All four were read before they were written down here; the omission was in this guide rather than in the adapter.

> **Variwide note:** a variwide is a column chart whose widths carry a second quantity, so it is read as a mosaic rather than as a bar: `BarPoint` is `{x, y}` and has nowhere to put the width, which is half of what the chart draws. `point.y` is the column's height and `point.z` its width, and the share `MosaicPoint.width` carries is `z / sum(z)` — measured on Highcharts 11 to be the fraction of the plot each column is drawn at, to the pixel. No `count` is emitted: a mosaic is usually drawn from a contingency table, but a variwide's `z` is any measure at all, and declaring one would announce "Count 83.2" for a chart of millions of people. Each series becomes its own mosaic, since two variwide series are drawn side by side and each sizes its columns from its own total.

> **Stacked bar note:** Highcharts draws the first series of a stack at its top — `yAxis.reversedStacks` is true unless the chart turns it off — while MAIDR reads a stacked layer from the segment on the baseline up, with Up moving to the segment drawn above and ending on the total. So a stacked or percent-stacked group is emitted from the series drawn at the base of each stack to the one on top, the reverse of the order it was declared in; a chart that sets `reversedStacks: false` stacks in declared order and is read in it. Negative values, which Highcharts stacks down from the baseline, are stacked from the same end, so on each side of the baseline the segments are read from the baseline outwards. Up and Down follow that one order rather than the page, so on a column with segments on both sides of the baseline, Up can move down the page or across the baseline.

> **Area note:** every `area`/`areaspline` series in one panel becomes a single area layer, because a stacked band's running total only exists when all the bands share a layer. A stacked area is read as such — each point announces its own height alongside the total it sits in — and a percent stack carries the shares Highcharts computed, which is what the chart draws. `step` is not carried through on an area series: a layer holds one trace type, and announcing a stacked area as a step layer would drop the totals.

> **Dot plot note:** a scatter drawn against a category axis is a Cleveland dot plot, and is emitted as one. MAIDR's scatter payload takes a strictly numeric `x`, so reading such a series as a scatter would announce the bare tick index instead of the category the chart prints.

> **Word cloud note:** Highcharts lays a cloud out heaviest word first, so the adapter emits its terms in that order to keep each announcement matched with the glyph it highlights. A word Highcharts could not fit into the playing field is not drawn at all; MAIDR then reports the terms and their weights but disables highlighting for that layer, rather than pairing announcements with the wrong glyphs.

> **Flow note:** a sankey, dependency wheel and arc diagram are the same weighted graph — the latter two extend the sankey series — declared as one point per link with `from`, `to` and `weight`. MAIDR derives the nodes from those links, so `series.nodes` is deliberately not read: a second node list would be a second source of truth for something the links already say. Only the announced chart type differs between the three, so the chart names itself as the form the author drew. A link whose weight is zero is dropped, because Highcharts renders no ribbon for it. A network graph is the same shape without the weight, and carries no node positions: where a force solver drops a node is a fact about its seed rather than about the data.

> **Hierarchy note:** Highcharts declares a treemap or sunburst with `id`/`parent` pointers, and MAIDR declares one as a path — a node's ancestors, root first, itself excluded — so the adapter walks each node's parent chain to build it. A parent id that was never declared ends the path there, matching how Highcharts attaches such a node to the root, and a cyclic chain is broken with a warning rather than followed. Interior nodes keep whatever value they declared and are otherwise left valueless, since MAIDR derives an interior total from the children the paths give it. Both series file their marks into one DOM group per depth ordered by z-index, so document order says nothing about declaration order; the adapter stamps `data-maidr-node-index` onto each rendered node and the selectors address the stamp. A node Highcharts did not draw leaves MAIDR with fewer elements than nodes, and highlighting is withdrawn for that layer rather than paired with the wrong rectangles.

> **Treegraph note:** a treegraph declares exactly what a treemap does — `id`, `parent`, `name` — and draws it as boxes joined by links rather than nested rectangles, so it shares the parent-chain walk above and is read as a `tree` for the same reason `organization` is: the trace type is what the reader is told is on the page. What it does **not** share is where the magnitude comes from. A treegraph's layout sizes nothing by value and Highcharts fills the field in regardless — measured on a five-node chart in Highcharts 13, every node came back with `value === 0` and `options.value === undefined` — so the adapter reads the author's declaration instead. With nothing declared, no node carries a `y` and the layer names no value axis; with values declared, they are read as written, and an undeclared node beside declared siblings is left valueless so the trace derives its total from the children. A treemap keeps reading the computed field, where it is a real total rather than an artefact: an interior node with no declared value comes back carrying the sum of its children, and a treemap with no values anywhere renders no nodes at all.
>
> **Scatter series note:** a scatter or bubble chart with a series per category — the usual chart with a legend — is read as **one** `point` layer rather than a layer per series. Each point carries its series' name as its category (`zGroup`), the layer lists the names in legend order (`scatterGroups.levels`) and takes the legend's title, when the chart sets `legend.title.text`, as the name of that scale. MAIDR then offers the whole cloud first, with each category on an instrument of its own, and Page Up / Page Down reach a view of each category alone. A `bubble` keeps its `z` beside the category as a measured third quantity, announced as **Size**, the word Highcharts' own tooltip uses — the value is read from the data, never from the radius drawn. Series are merged only where one layer is certainly what was drawn: the same series type, the same x and y axis, a name of its own for every series, and markers drawn in series order. A series on another axis, a `scatter` beside `bubble`s, series that share a name or have none, and a series moved with `zIndex` each keep a layer of their own, exactly as before; a hidden series is left out, and a single series is one layer named after itself with no category at all.
>
> **Packed bubble note:** a `packedbubble` series is a group of circles sized by value, with no `parent` on anything — the grouping is which series a bubble is in, and each series already becomes its own layer named after it. So the paths are empty and each layer is the flat pack the chart draws. It is read as `pack`, the name #1159 added for circle packing, rather than as a treemap: the navigation is the same and the picture is not. Note that Highcharts classes its legend swatches `highcharts-point` too; the selectors are scoped inside `.highcharts-series-group`, which the legend is not part of.
>
> **Organization note:** an organization chart is a pure hierarchy and carries no magnitude at all. Measured on a six-node chart in Highcharts 11, every node came back with **no `value` field** and with Highcharts' own internal `sum` at `1` for every node alike, because the layout assigns one unit per link. It is read as a `tree` layer -- the same hierarchy a treemap is, under the name of the painting that is actually on the page -- declaring no `y`, which the trace recognises as a tree with nothing to announce on a second axis: no value clause, no shares, no total, and each node pitched, as its braille cell is, by how many reports it has rather than by a flat tone or the empty tone a refused move plays. What a reader gets is the structure — moving up to a manager, down to a report, across to a peer, the ancestry, and how many people report to whoever the cursor is on.
>
> The structure comes from `series.nodes` rather than from the links, because that is where Highcharts resolves `linksTo`, the display `name`, the `title` drawn under it, and the box itself. A node's label joins its name and its title, which is what the box says; a name Highcharts fell back to the id for is not repeated. A cyclic chain is cut with a warning, as it is for a treemap.
>
> **A node with more than one parent declines the whole series.** `TreemapPoint.path` is one ancestry, so a tree cannot say that someone reports to two managers, and reading it as one would drop a link the chart plainly draws. A silently missing edge is worse than the fallback, which at least says what it is.

> **Gauge note:** a gauge layer's data is a single object rather than an array, because the chart draws exactly one measure; a series declaring several dials is read as its first. The dial's ends come from the value axis' extremes, a bullet chart's target from the point, and the qualitative bands from the axis' `plotBands`, sorted ascending because MAIDR carries only each band's upper edge. Highcharts bands are usually drawn in colour and named nowhere, so a band with neither a `label.text` nor a styled-mode `className` is numbered by its position in the partition. The three series draw the reading differently — a needle carrying no point class, an arc that is an ordinary point, a bar beside a target marker that also carries the point class — so each has its own highlight selector.

> **Waterfall note:** Highcharts declares only what each step contributes, while MAIDR's step also carries the absolute positions its bar floats between, so the adapter accumulates the running total as it walks the series. The two kinds of restating bar are placed the way Highcharts draws them: an `isSum` step spans the baseline to the running total, an `isIntermediateSum` step spans the previous subtotal's edge to the current running total. Both are announced as `total` steps and are left out of "largest contribution", since they restate a number rather than contribute one.

> **Error bar note:** Highcharts splits the reading across two series. The error bar carries the interval — `low` and `high`, already absolute positions on the value axis, which is the form MAIDR wants — while the ESTIMATE lives in the series it is `linkedTo`, normally the column or scatter it is drawn over. The adapter resolves that parent and zips the two together by x into one layer carrying all three magnitudes, and then leaves the parent out of the bar layer it would otherwise have become, so the same estimates are not announced twice in a layer that has lost the interval. A parent with samples the error bar skips keeps its own layer, so no sample goes unannounced. An unlinked error bar still reads: the estimate is taken as the midpoint of the interval, which is where such a chart draws it. A point without a `high` is dropped, because `pointValKey` is `high` and Highcharts places no whip without it.

> **Dumbbell note:** MAIDR announces which end of the pair the cursor is on, and Highcharts names neither — a dumbbell point declares a `low` and a `high` and nothing that says what either one is. Pass `dumbbellLabels: { start, end }` to `highchartsToMaidr` to supply them; without it MAIDR says "start" and "end", which tells a reader which dot they are on but not which year it is. `low` is the start. Highlighting targets the connector between the two dots rather than the dots themselves: MAIDR wants one element per row, and the connector is also the one Highcharts always draws — it drops the markers once the points get dense enough to overlap.

> **Gantt note:** MAIDR nests a gantt's intervals by lane, because a lane with nothing booked is a real statement about a schedule and only a nested list can make it. Highcharts draws the intervals in `series.data` order, which interleaves lanes freely, so the adapter regroups them and stamps `data-maidr-task-index` onto each rendered interval in the regrouped order — MAIDR slices its selector list lane by lane, so document order cannot be indexed into. The lanes come from the y axis' categories, which a Gantt chart's tree grid axis builds from the tasks and an xrange declares outright. A milestone becomes a zero-length interval at its own instant, which is what the diamond shows. A Highcharts datetime axis counts milliseconds since 1970, which no reader can use, so a schedule on one is restated in the coarsest unit its shortest task fills — days, hours, minutes or seconds — and its lengths are announced in it ("Length is 4 days"). The time axis carries a format that turns each position back into the date it names, in the time zone the chart draws its dates in (UTC unless `time.timezone` says otherwise), so a task reads "Jan 1, 2024 through Jan 5, 2024". The dates are written in English (`en-US`), as every other word this adapter supplies is, whatever language MAIDR is set to. The positions keep their places along the axis, so each task still sounds where the chart draws it. That format is a function body MAIDR compiles; on a page whose Content Security Policy forbids compiling one, the positions stay in milliseconds, are written through the eval-free `date` format, and the lengths are announced in `ms`.

> **Polar note:** `chart.polar` and `chart.parallelCoordinates` are chart-wide drawing modes rather than series types — a radar's spokes are still `line` series and a wind rose's wedges still `column` ones — so the adapter reads the flags before it groups the series, or the spokes would be merged into an ordinary line or bar layer announcing the wrong chart. Under a polar chart an `area` series is one more outline around the spokes rather than a band with a baseline to stack on, so it joins the radar layer instead of an area one. A radar's outline is a single closed path whose last vertex repeats its first; MAIDR trims the repeat, so highlighting is spoke-aligned without any extra configuration. MAIDR pans spoke *k* of *n* to *k*/*n* of the way round from 12 o'clock, so draw a polar chart's series with `pointPlacement: 'on'`, as Highcharts' own spider web and wind rose demos do: it puts the first category at 12 o'clock, where without it Highcharts draws every spoke half a category further round and each one sounds where it is not drawn. A parallel coordinates chart that is also polar — a star plot — is read as parallel coordinates: every column is still a different quantity, which is what decides how it has to be pitched. Highcharts draws the per-variable names as the x axis' categories rather than as axis titles, so that is where the adapter reads them, falling back to `yAxis[i].title.text` for a chart that titled them instead.

> **Diverging note:** Highcharts has no diverging series type, so the chart is recognised from its data: exactly two stacked series, one entirely at or below zero and the other entirely at or above it. That is a narrow shape — a genuine stack puts its segments on the same side of the baseline so they accumulate — and the reading it selects is the safer one where the two overlap, since a segmented layer pitches a signed value directly and would make a two-million cohort drawn to the left sound smaller than a ten-thousand cohort drawn to the right. The values keep their sign; the trace pitches the magnitude and names the side.

> **Bump note:** Highcharts has no bump series either — the chart is its own line-chart demo pattern, one line per competitor over a `yAxis.reversed` axis so that rank 1 is drawn at the top — so this too is recognised from the data, and narrowly. Both halves have to hold: the value axis is reversed, **and** at every period the values across the series are exactly 1..k with no duplicates. That second half is what keeps a depth profile or a golf scorecard out, because reading one as ranks is not a degraded reading: MAIDR inverts the pitch for a bump chart, so an ordinary line chart read as one sonifies every value upside down. Pass `bump: true` to force the reading on a rank table the heuristic declines (ties, or ranks that skip), or `bump: false` to suppress it on a permutation that is not a standings table. A ragged table reads correctly — ranks are keyed by the period's label, so a competitor that joined late is compared against the others in the periods it actually ran. `step` is not carried through: a rank table is one layer whatever its lines are drawn like.

> **Hexbin note:** a tilemap is a heatmap whose tiles tessellate, and the shape decides which it reads as — `square` tiles are the aligned grid a heatmap already is, while every other shape staggers alternate columns so the tiles interlock, which is the lattice `HexbinTrace` navigates by. Two things this reading is honest about. **Highcharts never binned anything:** the tiles are supplied pre-binned, so a bin's count is whatever magnitude the author gave the tile, and a tile with no value counts as zero, which is what an empty bin is. **The centres are the authored ones:** the half-row shift is applied in pixel space during `translate` and never reaches the point, so announcing a shifted coordinate would put the bin somewhere nothing else on the page — the tooltip included — agrees with. The bins are regrouped into lattice rows and ordered along x within each, since a tilemap is routinely authored in some other order entirely (a honeycomb map is declared country by country); the adapter stamps `data-maidr-bin-index` onto each rendered tile in that order and the selectors address the stamp. A tile Highcharts did not draw leaves MAIDR with fewer elements than bins, and highlighting is withdrawn for that layer rather than paired with the wrong tiles — which on a staggered lattice is not even a neighbour in the direction a reader would guess.

> **Volcano and Manhattan note:** Highcharts ships neither series. Both are drawn as an ordinary `scatter` with the cutoff as a `plotLine`, and nothing in the chart object distinguishes one from a scatter of two variables — so the reading is **declared**, never guessed, with `significancePlot: { type: 'volcano' | 'manhattan' }`. Every scatter series in the panel is read as one cloud by default, which is what a Manhattan needs: it is one genome drawn as one series per chromosome, and its threshold spans all of them. Name `seriesIndices` to read only some of them. The point's `name` travels as the label and the series name as the group, because identity is the payload on these charts — a reader told "x is 2.3, y is 14.1" has been given the two numbers the axes already describe and withheld the gene. The cutoffs default to the lines the chart already draws: the first numeric `yAxis.plotLines` value is the significance cutoff, and the magnitude of the first non-zero `xAxis.plotLines` value is a volcano's effect cutoff. That last default is a **volcano's alone**. A volcano's x is fold change, so a line across it is a cutoff; a Manhattan's x is genomic position, where the lines a chart draws are chromosome dividers. Reading one as an effect would test every point's position against a divider's coordinate, reject nearly all of them, and leave both the significance summary and the significant-points rotor filter empty — so a Manhattan gets an effect cutoff only by stating `effect` outright. `significanceDirection` is passed through only when stated — MAIDR reads `above`, which suits a -log10(p) axis, and a **raw p axis runs the other way** and must say so, or the reading selects exactly the points that failed to reach significance and announces them as the finding. A layer that ends up declaring no cutoff at all carries no `thresholdOptions`, and MAIDR reads the cloud without making any claim about significance.

> **Choropleth note:** the Highmaps `map` series is the one chart in this list that needs no configuration at all — `map` is a series type of its own, so nothing plainer wears the configuration. What makes it a map rather than a bar chart whose categories happen to be places is the **centroids**: `ChoroplethTrace` walks north, south, east and west out of a longitude and a latitude, and the grammar takes those in **degrees** and in nothing else. The adapter reads them from the two places that state degrees outright — the map feature's own `hc-middle-lon` / `hc-middle-lat`, and the map view's `projectedUnitsToLonLat` applied to the anchor Highcharts placed the shape's label at — and drops any reading that could not be a coordinate. A map with no geographic projection therefore gets no centroids, which is correct: its units are not degrees, and a wrong compass direction is worse than the region list in declared order the grammar sanctions when the pair is missing. `neighbors` is not emitted at all — Highcharts knows which shapes it drew, not which of them share a border, and centroids do not answer it either, so the trace is told nothing about borders rather than something guessed. A region the chart shades as null has no value to announce and is left out; the announced regions are stamped with `data-maidr-region-index` and the selectors address the stamp, so a map with a gap in it still highlights the country it is talking about. The dimensions are named `Region` and `Value`, since a map series is bound to no axis a title could be read from.

> **Price series note:** Highcharts registers three, and MAIDR reads all three as a `candlestick`. `candlestick` and `ohlc` carry an opening price; **`hlc` does not** — measured, an `hlc` point comes back as `{"x":0,"y":3,"low":1,"high":5,"close":3}`, with no `open` and the close on `y`. It was declined outright until #1188, because `CandlestickPoint.open` was required and the converter filtered on it, so dispatching it there would have emitted zero points.
>
> The open is optional now, the way `ErrorBarPoint.y` became optional in #1047 for the band that draws only bounds, and its **absence removes more than a row**. The body is what an open makes, so a chart without one has no bullish/bearish/neutral trend, no candle shape, and no pattern between neighbours — a doji is a body of no height, a hammer a small body over a long wick, an engulfing one body covering another. All of them go together: the trace drops the `open` section, offers no trend rotor unit (a rotor that can never advance is a keyboard trap), leaves `z` off the announcement rather than naming an empty trend, and leaves the Open and Trend columns out of the data table. Nothing is defaulted — an open defaulted to the close would make every candle "Neutral", which is a finding where the truth is that the chart never said.

> **Map marker note:** `mapbubble` and `mappoint` are the `map` series' two siblings, and until #1186 both fell to the adapter's `default:` and emitted no layer — so a chart whose only series was one of them attached MAIDR and gave the reader nothing to navigate. They differ by one field, and that field decides how each reads.
>
> A **map bubble** is a named place with a magnitude and a position, which is `ChoroplethPoint` exactly, so it reads as a **choropleth** — the same call the Chart.js adapter already makes for `chartjs-chart-geo`'s `bubbleMap`, where a row carrying its own longitude and latitude is what turns the region list into the spatial walk. It was declined before on the grounds that announcing its bubbles as shaded regions would report a magnitude the chart draws nowhere, which was wrong twice over: the magnitude *is* drawn, as the bubble's area, and the two adapters were meanwhile giving one chart two different answers. The magnitude is the **size** Highcharts names `z`, taken ahead of any `value` the same point carries: a bubble joined to a map feature can hold both, Highcharts colours it by `value` and sizes it by `z`, and the bubble is what the chart is named for. That ordering also keeps a bubble placed in the map view's projected units honest — such a point carries `y` as a *position*, and the plain `value ?? y` chain announced it as the measurement.
>
> A **map point** is that chart with the magnitude taken away — measured, `{name, lat, lon}` and an `x` that is the marker's index, and no `y` at all. `ChoroplethPoint.y` is required and the only ways to fill it are to invent a constant or to promote the index, both of which announce a measurement the chart never made, so it reads as a **scatter** of degrees east against degrees north with the place name on the point. A marker placed in projected units rather than in degrees states nothing that can be announced as a coordinate; the series is declined with a warning rather than read, so the rest of the chart stays readable.

> **What Highcharts draws and this adapter declines.** Recorded so each is a decision rather than an omission. `vector` and `windbarb` carry a **length and a direction** at every position, and MAIDR has no directional quantity — a reading would drop the direction and announce half the datum with full confidence. `polygon` and `mapline` carry vertices and nothing else; a polygon's canonical use is a hull drawn over a scatter that is already read, so the shape is drawing rather than data.

> **Survival note:** a Kaplan-Meier curve is indistinguishable from any other step chart by inspection, so it is **declared**: without the declaration the same series is a step layer, correct about every number and silent about the median survival and the censoring that are what the figure is read for. Write `custom: { maidr: { type: 'survival' } }` on the curve. The figure is up to three Highcharts series and one MAIDR layer: the curve carries the estimates, a linked `scatter` draws the censoring ticks, and a linked `arearange` draws the confidence band. Both companions are paired with Highcharts' own `linkedTo` — the mechanism the adapter already uses for error bars — matched to the curve by x, and suppressed from becoming layers of their own; a band read as its own area layer would announce the interval as if it were the estimate. A chart that does not link can name them with `censoredSeries` and `bandSeries`, by series `id`. Censoring is read from the curve's own rows first (`censored`, or whatever `censored:` names, falling back to `censor` and `isCensored`) and from the tick series second, and it is read **strictly**: `true`, `1`, `'1'` and `'true'` censor and nothing else does, because a truthy reading of the string `'0'` would censor every subject in a CSV. Sibling curves merge into further arms by default, since treated and control are read against each other and splitting them across layers puts the comparison the figure exists for behind a layer switch; set `merge: false` for curves that are genuinely separate charts. `stepDirection` comes from the series' own `step` option, or from the declaration for a curve drawn interpolated.

> **Precision-recall note:** a precision-recall curve is an ordinary line with recall along x and precision up y, and nothing on the series says so, so it is **declared**: without the declaration it is a line layer, correct about every number and silent about the thresholds, the average precision and the chance baseline the figure is read against. Write `custom: { maidr: { type: 'pr_curve' } }` on the first curve. The points and the highlight are the line's own; only what is announced changes. The threshold each point was scored at is a column of the curve's own rows (`threshold`, falling back to `thresholds` and `cutoff`, or whatever `threshold:` names). `prevalence` — the share of positives, which is the height of the chance baseline — and `ap`, the average precision as the producer computed it, are **values** on the block, fractions from 0 to 1; a percentage is refused with a warning rather than rescaled, and with no `prevalence` the baseline is simply not said. Following `line`/`spline` series merge into the layer as further curves, as a survival figure's arms do — including a following series carrying a `pr_curve` block of its own, which is how each curve says its own `prevalence` and `ap`. Neither is ever lent to a curve whose series did not say it, since curves are not always scored on the same data. Set `merge: false` for curves that are genuinely separate charts.

> **Percentile band note:** a fan chart — a median with nested bands of quantiles around it, as a forecast's prediction intervals are drawn — is an ordinary `line` and one `arearange` (or `areasplinerange`) per band, and a range series says nothing about which quantiles its edges are: the same series draws a min-max envelope, a 95% confidence interval and a mean plus or minus one standard deviation. So it is **declared**, on the median: `custom: { maidr: { type: 'percentile_band', bands: [{ series: 'p5-95', lower: 0.05, upper: 0.95 }, { series: 'p25-75', lower: 0.25, upper: 0.75 }] } }`. Each band names its range series by `id` and the two levels its low and high edges are, as fractions — a band in percentages, a band that does not straddle 0.5, or bands that cross rather than nest are refused with a warning and the series stay what they are drawn as. The median is read at level 0.5, every x it draws carries the bands' edges at that x, and the band series are absorbed rather than announced again as areas. A band naming no series, or a series that is not a range, is reported and left out, and the layer keeps the rest. The highlight is a marker at the x being read: on the edge of the band a quantile bounds, read from the band's `path.highcharts-area`, and on the median's own line.

> **Forest note:** a forest plot is an error bar chart laid out on a categorical row axis, which the adapter already reads — what is **declared** is everything else, because none of it is in the chart object at all. Write `custom: { maidr: { type: 'forest', … } }` on the estimate series; the `errorbar` linked over it supplies the interval, or name it with `intervalSeries`. The **weight** is drawn as marker *area*, so it exists in the drawing as a radius and nowhere else: it comes from a column of the author's own rows (`weight`, falling back to `w` and `share`) or not at all. Inverting it back out of `point.marker.radius` is deliberately not attempted — the arithmetic depends on how the author scaled the markers, and it yields a confident number for every figure whose author never varied them. A weight outside 0 to 1 is a percentage rather than a share and is left out with a warning, since rescaling would guess that the column sums to a hundred. The **pooled row** is named by a flag column (`pooled`, falling back to `isPooled` and `summary`, read on the same strict table as `censored`), by `pooledIndex` for data that carries none — counted over the declaring series' rows as authored, dropped ones included — or by the companion series that draws its diamond, named with `pooledSeries`. The **null line** comes from `nullValue` in the declaration and from nowhere else: the adapter's `xAxis.plotLines` fallback belongs to a volcano's threshold and is not reused here, because a forest plot's axis carries reference lines for other reasons too and a guessed null reports every study as not crossing — a wrong answer handed to every row. A layer that declares none gets the estimate, the interval and the weight, and makes no claim about significance. An interval given as a positive offset rather than as bounds is named with `error` and normalised, losing to `yMin`/`yMax` where both are present.

### Series types that are deliberately not read

Every other Highcharts series type either has a reading above or is a spelling of one. These two are drawn, understood, and declined — a chart containing one gets no layer for it. They are listed so that a later sweep finds the reasons rather than re-deriving them.

| Series | Why it is declined |
| --- | --- |
| `polygon` | An arbitrary closed shape with no statistical reading — already noted in `test/adapters/highcharts/arearange.test.ts`. |
| `vector`, `windbarb`, `flags` | Direction and annotation rather than a measured series. A vector's payload is an angle and a length at a position; a flag is a note pinned to a date. |

`packedbubble` was a fourth entry here, declined because "it has a magnitude, but the positions are a packing rather than data — announcing a bubble's x and y would report where the layout put it." That reason was right about the chart and is now answered by the grammar: `pack` (#1159) is a trace whose points carry a magnitude and **no** coordinate at all, so nothing announces where the layout put a bubble. It is read as one, per the packed bubble note above.

## Declaring What a Series Means

Survival, precision-recall, percentile band and forest layers are drawn with a Highcharts series type they share with something plainer, so the reading is declared rather than guessed. (A choropleth is not: the `map` series names itself, and an author writes nothing.) The declaration is a `maidr` block on the series the author already wrote, in `custom` — the subspace Highcharts documents as "a reserved subspace to store options and values for customized functionality":

```js
series: [{
  id: 'treated',
  type: 'line',
  step: 'left',
  custom: { maidr: { type: 'survival', censored: 'censored' } },
  data: [/* … */],
}]
```

Two rules decide how a field is written. **A fact that differs per point names a column of your own rows; a fact that is the same for the whole layer carries the value itself** — so `weight` is a field name and `nullValue` is a number. **Every field is spelled exactly like the grammar field it fills, and every field name defaults to that same name** — so a row that already carries a `weight` column needs no `weight:` at all. The accepted spellings are listed on `MaidrTraceDeclaration` in `src/type/declaration.ts`, which this adapter re-exports.

The block is checked when it is read and never throws. A `type` that names no trace type, a key the declared type does not accept, and a value of the wrong kind are each warned about on the console with the series named, and the reading degrades to the undeclared chart rather than to a confident wrong one. Companion series are named by `id`, never by index — an index into a series list goes stale the moment a series is filtered or reordered.

This adapter reads a co-located block for `survival`, `pr_curve`, `percentile_band`, `forest`, `choropleth` and `heat` (see [Clustered heatmap](#clustered-heatmap)). A block naming any other trace type is warned about by name and the series is read as the undeclared chart it is drawn as — so declaring `volcano` or `manhattan` on a series does nothing but log. `significancePlot` remains the way to declare those two here, and it is chart-level: it names the scatters through `seriesIndices`, not through a block on any one of them.

## Multi-Panel Charts

MAIDR supports two multi-panel patterns. In both cases the panels become a MAIDR subplot grid: arrow keys move between panels, `Enter` drills into a panel, and `Escape` returns to panel navigation.

### Panes within one chart

A single Highcharts chart can stack multiple panes via `yAxis` `top`/`height` (and side-by-side via `xAxis` `left`/`width`) — the classic Highstock price + volume layout. `highchartsToMaidr()` detects panes automatically from the rendered axis geometry and emits one subplot per pane. No new API is needed:

```js
const chart = Highcharts.chart('panes-chart', {
  title: { text: 'ACME Stock — Price and Volume' },
  xAxis: { categories: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] },
  yAxis: [
    { title: { text: 'Price ($)' }, height: '60%' },
    { title: { text: 'Volume' }, top: '70%', height: '30%', offset: 0 },
  ],
  series: [
    { type: 'line', name: 'Price', data: [150, 152, 149, 153, 155], yAxis: 0 },
    { type: 'column', name: 'Volume', data: [1200, 1450, 980, 1610, 1330], yAxis: 1 },
  ],
});

const maidrData = maidrHighcharts.highchartsToMaidr(chart, { id: 'panes-chart' });
```

Notes:

- Each pane's panel name comes from its first series' name, falling back to the pane's y-axis title.
- Highstock's internal navigator series is excluded automatically.
- Ambiguous layouts (overlapping axis bands, dual-axis overlays sharing the same plot area) safely fall back to today's single-panel output.

See [highcharts-panes.html](examples/highcharts-panes.html) for a full example.

### Multiple chart instances (small multiples)

Highcharts has no native faceting API — small multiples are built as separate chart instances in separate divs. `highchartsGridToMaidr()` combines them into one MAIDR figure (one subplot per chart). Attach the result to a wrapper element enclosing all the chart divs:

```js
const charts = [
  Highcharts.chart('region-north', { title: { text: 'North' }, /* ... */ }),
  Highcharts.chart('region-east', { title: { text: 'East' }, /* ... */ }),
  Highcharts.chart('region-south', { title: { text: 'South' }, /* ... */ }),
  Highcharts.chart('region-west', { title: { text: 'West' }, /* ... */ }),
];

const maidrData = maidrHighcharts.highchartsGridToMaidr(charts, {
  title: 'Quarterly Sales by Region',
  layout: { columns: 2 }, // chunk the flat list into a 2x2 grid
});

document.getElementById('wrapper').setAttribute('maidr-data', JSON.stringify(maidrData));
```

Pass charts in visual reading order (top-left first). A 2D array (`Chart[][]`) maps rows 1:1 instead of using `layout`. Each chart's own title becomes its panel name, and a chart with no title is named after its first series. If a member chart itself contains multiple panes (stacked `yAxis` bands), the same pane detection as `highchartsToMaidr()` applies: each pane becomes its own cell, flattened into that chart's grid row (a console warning notes the flattening). See [highcharts-grid.html](examples/highcharts-grid.html) for a full example.

## API Reference

### `highchartsToMaidr(chart, options?)`

Converts a rendered Highcharts chart into a `Maidr` data object.

| Parameter | Type | Description |
|-----------|------|-------------|
| `chart` | `HighchartsChart` | Return value of `Highcharts.chart()` (the chart must already be rendered). |
| `options.id` | `string?` | Override the generated chart ID. Defaults to `highcharts-{n}`. |
| `options.title` | `string?` | Override the chart title. Defaults to `chart.title.textStr`. |
| `options.seriesIndices` | `number[]?` | Convert only specific series by index. Default: all visible series. |
| `options.dumbbellLabels` | `{ start?: string; end?: string }?` | What a dumbbell chart's two ends are called — `low` is the start. Default: MAIDR announces them as "start" and "end" (see the dumbbell note above). |
| `options.bump` | `boolean?` | Force (`true`) or suppress (`false`) the bump reading of the chart's line series. Default: decided from the data (see the bump note above). |
| `options.significancePlot` | `object?` | Read the chart's `scatter` series as one volcano or Manhattan plot: `{ type: 'volcano' \| 'manhattan', seriesIndices?, significance?, significanceDirection?, effect? }`. The only way to declare a volcano or Manhattan here — a series' own `custom.maidr` block is not read for either type yet. Default: absent, and the scatters are read as scatters. |

Returns a `Maidr` object ready to assign to a `maidr-data` attribute, pass to the `<Maidr>` React component, or serialize for downstream tooling. Multi-pane charts produce a subplot grid (see [Multi-Panel Charts](#multi-panel-charts)).

### `highchartsGridToMaidr(charts, options?)`

Combines multiple rendered chart instances into one `Maidr` figure with subplot navigation.

| Parameter | Type | Description |
|-----------|------|-------------|
| `charts` | `HighchartsChart[]` or `HighchartsChart[][]` | Rendered chart instances in visual reading order. A 2D array maps 1:1 to the subplot grid (ragged rows OK). |
| `options.id` | `string?` | Override the generated figure ID. Defaults to `highcharts-grid-{n}`. |
| `options.title` | `string?` | Figure-level title announced for the whole grid. |
| `options.subtitle` | `string?` | Figure-level subtitle. |
| `options.caption` | `string?` | Figure-level caption. |
| `options.layout` | `{ rows?: number; columns?: number }?` | Chunks a flat chart list into a grid (`columns` = charts per row). Ignored for 2D input. |

Charts with no convertible series are skipped with a console warning; if **no** chart in the grid produces any convertible series, an `Error` is thrown (attaching an empty figure would break MAIDR on focus). A member chart with multiple panes contributes one cell per pane, flattened into its row. Attach the returned JSON as `maidr-data` on a wrapper element that encloses all the chart containers.

### `createHighchartsSync(chart)`

Makes Highcharts' own tooltip and hover state follow MAIDR's cursor, from the moment it is called. MAIDR draws its highlight into the chart as a copy of the mark the reader is on; the sync watches the chart's container for those copies, finds the Highcharts point drawn with the same shape (or, on a line, the point at the dot MAIDR draws on its vertex), sets it to its hover state and shows its tooltip. When the reader is on something no single point draws — a stacked total, a whole column of a scatter, a candle MAIDR highlights in parts — the tooltip is hidden rather than left on another point, and it is hidden when MAIDR takes its highlight away. Returns a `HighchartsSync` object: `highlightPoint(seriesIndex, pointIndex)` and `clearHighlight()` drive the same tooltip by hand, and `dispose()` stops following MAIDR.

```ts
const sync = maidrHighcharts.createHighchartsSync(chart);
// ... the reader navigates with MAIDR; the Highcharts tooltip follows
sync.dispose();
```

### Type exports

```ts
import type {
  HighchartsAdapterOptions,
  HighchartsAxis,
  HighchartsChart,
  HighchartsGridOptions,
  HighchartsPoint,
  HighchartsSeries,
  HighchartsSync,
} from 'maidr/highcharts';
```

These are **minimal structural types** — they describe just the subset of the Highcharts API that the adapter actually reads, so MAIDR can stay version-independent of Highcharts releases.

## Code Examples

### Bar / Column Chart

```js
const chart = Highcharts.chart('bar-chart', {
  chart: { type: 'column' },
  title: { text: 'Number of Tips by Day' },
  xAxis: { categories: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], title: { text: 'Day' } },
  yAxis: { title: { text: 'Count' } },
  series: [{ name: 'Tips', data: [20, 14, 23, 25, 22] }],
});

const maidrData = maidrHighcharts.highchartsToMaidr(chart, { id: 'bar-chart' });
document.getElementById('bar-chart').setAttribute('maidr-data', JSON.stringify(maidrData));
```

### Multi-Line Chart

```js
const chart = Highcharts.chart('line-chart', {
  chart: { type: 'line' },
  title: { text: 'Weekly Sales Comparison' },
  xAxis: { categories: ['W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7'], title: { text: 'Week' } },
  yAxis: { title: { text: 'Sales ($K)' } },
  series: [
    { name: 'Series A', data: [10, 15, 13, 17, 22, 19, 25] },
    { name: 'Series B', data: [16, 5, 11, 9, 14, 20, 12] },
  ],
});
```

### Scatter Plot

```js
const chart = Highcharts.chart('scatter-chart', {
  chart: { type: 'scatter' },
  title: { text: 'Iris Sepal vs Petal Length' },
  xAxis: { title: { text: 'Sepal Length (cm)' } },
  yAxis: { title: { text: 'Petal Length (cm)' } },
  series: [{
    name: 'Setosa',
    data: [[5.1, 1.4], [4.9, 1.4], [4.7, 1.3], [4.6, 1.5], [5.0, 1.4]],
  }],
});
```

When an analysis has put the points in clusters and the legend shows something else, give each point its `cluster`, a name or a number: `{ x: 5.1, y: 1.4, cluster: 1 }`. MAIDR's cluster navigation then walks those clusters by name, and says which groups each holds, instead of finding its own; see [declared clusters](SCHEMA.md#declared-clusters). A point without one is in no cluster. This is the point's own `cluster`, not the `cluster` option of the marker-clusters module.

### Box Plot

```js
const chart = Highcharts.chart('box-chart', {
  chart: { type: 'boxplot' },
  title: { text: 'Sepal Length Distribution' },
  xAxis: { categories: ['Setosa', 'Versicolor', 'Virginica'] },
  yAxis: { title: { text: 'Sepal Length (cm)' } },
  series: [{
    name: 'Observations',
    data: [
      // [low, q1, median, q3, high]
      [2.3, 2.7, 3.0, 3.4, 4.5],
      [4.7, 5.2, 5.9, 6.3, 7.0],
      [6.0, 6.5, 7.1, 7.5, 8.0],
    ],
  }],
});
```

### Heatmap

> Requires the Highcharts heatmap module: `<script src="https://cdn.jsdelivr.net/npm/highcharts/modules/heatmap.js"></script>`.

```js
const chart = Highcharts.chart('heatmap-chart', {
  chart: { type: 'heatmap' },
  title: { text: 'Activity Heatmap' },
  xAxis: { categories: ['Mon', 'Tue', 'Wed'] },
  yAxis: { categories: ['Morning', 'Afternoon', 'Evening'] },
  colorAxis: { min: 0, minColor: '#FFFFFF', maxColor: '#7CB5EC' },
  series: [{
    name: 'Activity',
    data: [[0, 0, 1], [0, 1, 20], [0, 2, 30], [1, 0, 20], [1, 1, 1], [1, 2, 60]],
  }],
});
```

### Clustered heatmap

Highcharts draws a clustered heatmap as a plain grid whose rows and columns are already in order, so the clusters are declared on the series:

```js
series: [{
  name: 'Expression',
  custom: { maidr: {
    type: 'heat',
    xClusters: { s1: 'Control', s2: 'Control', s3: 'Treated' },
    yClusters: { BRCA1: 'DNA repair', TP53: 'DNA repair', MYC: 'Growth' },
  } },
  data: [/* … */],
}]
```

An object goes from label to cluster name; a list gives one name per label in the order they are drawn, columns left to right and rows top to bottom, with `null` for none. On an inverted chart `xClusters` are those of the columns as drawn, which are the y axis' categories. MAIDR then names the clusters with each cell and adds **Clusters** to the rotor, which jumps from one to the next. The block also takes `title` and `name`.

An axis nested by the [grouped-categories plugin](https://www.npmjs.com/package/highcharts-grouped-categories), `categories: [{ name: 'Control', categories: ['s1', 's2'] }, …]`, needs no declaration: its groups are read as the clusters and its inner categories as the labels. A declared `xClusters` or `yClusters` is used in place of the groups.

### Histogram

> Requires the Highcharts histogram module: `<script src="https://cdn.jsdelivr.net/npm/highcharts/modules/histogram-bellcurve.js"></script>`.

```js
const chart = Highcharts.chart('histogram-chart', {
  title: { text: 'Distribution of Values' },
  series: [
    { type: 'histogram', name: 'Histogram', baseSeries: 's1', binsNumber: 15 },
    { type: 'scatter', id: 's1', name: 'Samples', data: samples, visible: false },
  ],
});
```

`chart: { inverted: true }` draws the bins down the page, and MAIDR reads it as
a horizontal histogram — the same flag it already reads for bars.

### Candlestick

> Requires Highstock: `<script src="https://cdn.jsdelivr.net/npm/highcharts/highstock.js"></script>`.

```js
const chart = Highcharts.chart('candlestick-chart', {
  chart: { type: 'candlestick' },
  title: { text: 'Stock Price' },
  xAxis: { categories: ['2024-01-02', '2024-01-03', '2024-01-04', '2024-01-05'] },
  yAxis: { title: { text: 'Price ($)' } },
  series: [{
    name: 'AAPL',
    data: [
      // [open, high, low, close]
      [150.0, 153.0, 149.0, 152.5],
      [152.5, 154.0, 151.0, 151.0],
      [151.0, 154.5, 150.0, 153.0],
      [153.0, 155.0, 152.0, 154.5],
    ],
  }],
});
```

### Stacked Bar

```js
const chart = Highcharts.chart('stacked-chart', {
  chart: { type: 'column' },
  title: { text: 'Quarterly Revenue Breakdown' },
  xAxis: { categories: ['Q1', 'Q2', 'Q3', 'Q4'] },
  yAxis: { title: { text: 'Revenue ($M)' } },
  plotOptions: { column: { stacking: 'normal' } },
  series: [
    { name: 'Product A', data: [20, 14, 23, 25] },
    { name: 'Product B', data: [15, 18, 20, 22] },
  ],
});
```

### Dodged (Grouped) Bar

```js
const chart = Highcharts.chart('dodged-chart', {
  chart: { type: 'column' },
  title: { text: 'Quarterly Sales by Product' },
  xAxis: { categories: ['Q1', 'Q2', 'Q3', 'Q4'] },
  yAxis: { title: { text: 'Revenue ($M)' } },
  // No `stacking` option = grouped (dodged) by default.
  series: [
    { name: 'Product A', data: [20, 14, 23, 25] },
    { name: 'Product B', data: [15, 18, 20, 22] },
  ],
});
```

### Normalized (Percent-Stacked) Bar

```js
const chart = Highcharts.chart('normalized-chart', {
  chart: { type: 'column' },
  title: { text: 'Quarterly Revenue Share by Product' },
  xAxis: { categories: ['Q1', 'Q2', 'Q3', 'Q4'] },
  yAxis: { title: { text: 'Share (%)' } },
  plotOptions: { column: { stacking: 'percent' } },
  series: [
    { name: 'Product A', data: [20, 14, 23, 25] },
    { name: 'Product B', data: [15, 18, 20, 22] },
  ],
});
```

### Pie Chart

```js
const chart = Highcharts.chart('pie-chart', {
  chart: { type: 'pie' },
  title: { text: 'Units Sold by Fruit' },
  series: [{
    name: 'Fruit sales',
    data: [
      { name: 'Apples', y: 30 },
      { name: 'Bananas', y: 50 },
      { name: 'Cherries', y: 20 },
      { name: 'Dates', y: 15 },
    ],
  }],
});

const maidrData = maidrHighcharts.highchartsToMaidr(chart, { id: 'pie-chart' });
document.getElementById('pie-chart').setAttribute('maidr-data', JSON.stringify(maidrData));
```

Left and Right move between slices; Up and Down are out of bounds, since a pie is a single row. Each slice announces its label, its value, and its share of the whole — "Apples, 30, 26.1%". Adding `plotOptions: { pie: { innerSize: '50%' } }` makes it a doughnut, which reads identically.

## Advanced Usage

### Dates

A series on a `datetime` axis is announced in dates, in the time zone the chart draws its ticks in: "1/15/2024", or "1/15/2024, 9:00 AM" when two points are less than a day apart. That zone is UTC unless the chart says otherwise: `time.timezone`, `time.useUTC: false` (the reader's own zone), or, before Highcharts 12, the old global `useUTC` and a whole-hour `time.timezoneOffset`. This holds for line, area, scatter, column and bar series, whether the positions were given as milliseconds, as date strings, through `pointStart`, or as `{ x: new Date(...) }`. A candle on a `datetime` axis is named by its date in the same zone, "Jan 15, 2024", with the time of day when the candles are less than a day apart.

A `Date` in the array form of a point (`[new Date(...), 3]`) is not read as a date by Highcharts itself, which draws it at 1970; give it as milliseconds or as `{ x: date }`.

### Inverted charts (horizontal bars)

The adapter inspects `chart.options.chart.inverted` and produces a horizontal-oriented MAIDR layer when set. No extra configuration is needed:

```js
Highcharts.chart('h-bar', {
  chart: { type: 'bar', inverted: true },
  // ...
});
```

Every series type that has an orientation follows the flag, not the bars alone: a box plot, a histogram, a category scatter read as a dot plot, a lollipop, a dumbbell, an error bar and a forest plot are all announced as horizontal on an inverted chart, and each is read against the axis it is actually drawn on. Highcharts keeps calling the category axis `xAxis` whichever way it draws the chart, so MAIDR swaps the two axis titles with the axes they name.

### Filtering series

Pass `seriesIndices` to convert only specific series:

```js
const maidrData = maidrHighcharts.highchartsToMaidr(chart, {
  id: 'chart',
  seriesIndices: [0, 2], // skip series index 1
});
```

### Visual sync lifecycle

`createHighchartsSync()` observes the chart container. Always call `sync.dispose()` if you destroy the chart manually (otherwise the observer outlives it):

```js
const sync = maidrHighcharts.createHighchartsSync(chart);

// later:
chart.destroy();
sync.dispose();
```

### Charts drawn after the page loads

MAIDR reads `maidr-data` attributes once, when the page has loaded, and setting one after that changes nothing it reads. A chart drawn later — after an awaited `fetch`, as a map's topology usually is — is bound by setting the attribute and dispatching `maidr:bindchart` on the element, as [highcharts-choropleth.html](examples/highcharts-choropleth.html) does:

```js
const container = document.getElementById('chart');
container.setAttribute('maidr-data', JSON.stringify(maidrHighcharts.highchartsToMaidr(chart, { id: 'chart' })));
container.dispatchEvent(new CustomEvent('maidr:bindchart', { bubbles: true }));
```

A chart MAIDR has bound that is drawn again, with `chart.update()` or `chart.addSeries()`, is handed its new data under the same `id` with `window.maidrLive.setData()` (see [Live data](LIVE_DATA.md)). Dispatching `maidr:bindchart` again would work too, but it mounts MAIDR afresh and takes a reader who is in the chart out of it. Mark the data `live: true` and the change reaches a reader who is in the chart at once, keeping their place when the chart keeps the same panels and layers; without it, MAIDR reads the new data the next time they enter the chart:

```js
window.maidrLive.setData({ ...maidrHighcharts.highchartsToMaidr(chart, { id: 'chart' }), live: true });
```

Load `maidr.js` once, before the chart is bound.

## Keyboard Controls

Once a chart is focused, use standard MAIDR keyboard shortcuts:

| Function | Key (Windows / Linux) | Key (macOS) |
|----------|----------------------|-------------|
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

| Feature | Vanilla JS (CDN) | React Component | Highcharts Adapter |
|---------|------------------|-----------------|--------------------|
| Setup | `maidr-data` attribute with JSON | `data` prop on `<Maidr>` | `highchartsToMaidr(chart)` + attribute |
| Data source | Manual JSON schema | Manual JSON schema | Auto-extracted from chart instance |
| SVG selectors | Manual CSS selectors | Manual CSS selectors | Auto-generated, scoped per container |
| Chart types | All MAIDR types | All MAIDR types | 10 Highcharts series types |
| Visual tooltip sync | Manual | Manual | Built-in via `createHighchartsSync()` |

## API Documentation

For the complete TypeScript API reference, see the [API Documentation](api/index.html).
