# Observable Plot & Quarto Integration

MAIDR provides an adapter for [Observable Plot](https://observablehq.com/plot) — the grammar-of-graphics library built on D3 — that turns its charts into accessible, navigable visualizations with audio sonification, text descriptions, braille output, and keyboard navigation.

There are two ways it gets used, and they differ only in how the scripts get onto the page:

| | You are writing | Load the scripts by | Your chart code changes |
|---|---|---|---|
| **[Plain page](#plain-page-quick-start)** | HTML, or an app that renders Plot charts | putting two `<script>` tags in `<head>` | not at all |
| **[Quarto](#quarto-quick-start)** | a `.qmd` with `{ojs}` cells | `include-in-header`, or `quarto add xability/maidr` | not at all |
| **[Framework](#observable-framework)** | a Framework project | `head` in `observablehq.config.js` | not at all |
| **[Embedded notebook](#embedded-notebooks)** | a page running `@observablehq/runtime` | two `<script>` tags on the host page | not at all |

The adapter itself does not know which one it is in. It watches the page for Plot charts and binds each one as it appears — that is the whole mechanism, and it is why neither case asks you to touch the code that draws the chart.

Quarto gets its own section because it is the case that *cannot* work any other way: an `{ojs}` cell's value **is** the chart, so there is nowhere in the cell to call a binder even if you wanted to. On a plain page you have the choice, and [Manual binding](#manual-binding) covers taking it.

## Plain page quick start

Two script tags. Draw charts however you already do.

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>My Observable Plot chart</title>
    <!-- 1. MAIDR core, then the Observable Plot adapter -->
    <script src="https://cdn.jsdelivr.net/npm/maidr/dist/maidr.js"></script>
    <script src="https://cdn.jsdelivr.net/npm/maidr/dist/observable.js"></script>
  </head>
  <body>
    <div id="chart"></div>

    <script type="module">
      import * as Plot from 'https://cdn.jsdelivr.net/npm/@observablehq/plot/+esm';

      const data = [
        { day: 'Mon', count: 120 },
        { day: 'Tue', count: 240 },
        { day: 'Wed', count: 180 },
      ];

      document.querySelector('#chart').append(Plot.plot({
        title: 'Daily visitors',
        x: { label: 'Day' },
        y: { label: 'Visitors' },
        marks: [Plot.barY(data, { x: 'day', y: 'count' })],
      }));
      // Nothing else to do: the adapter binds the chart as it is inserted.
    </script>
  </body>
</html>
```

Tab to the chart. Arrow keys move between bars, `S` toggles sonification, `B` toggles braille, `T` toggles text descriptions.

A chart appended later — after a `fetch`, on a click, on every frame of a slider drag — is bound as it appears, and one the page throws away is released. So a dashboard that redraws does not accumulate charts, and you do not re-bind anything by hand.

If you install from npm rather than a CDN, `maidr/observable` is the entry point:

```js
import 'maidr';
import 'maidr/observable';
```

## Quarto quick start

Add the scripts to your document's header. Nothing else changes.

```yaml
---
title: "Palmer Penguins"
format:
  html:
    include-in-header:
      - text: |
          <script src="https://cdn.jsdelivr.net/npm/maidr/dist/maidr.js"></script>
          <script src="https://cdn.jsdelivr.net/npm/maidr/dist/observable.js"></script>
---
```

````markdown
```{ojs}
data = FileAttachment("penguins.csv").csv({ typed: true })
```

```{ojs}
Plot.plot({
  title: "Body mass by species",
  marks: [Plot.barY(data, Plot.groupX({ y: "mean" }, { x: "species", y: "body_mass_g" }))]
})
```
````

Render the document and Tab to the chart — the same keys as above.

To apply it to a whole project, put the same `include-in-header` block under `format: html:` in `_quarto.yml`.

### Reactive cells

An `{ojs}` cell that depends on a `viewof` input re-runs whenever the reader changes it, and the runtime replaces the chart node each time. The adapter watches for that and binds the replacement, so a chart driven by a slider stays navigable after every change — nothing to wire up.

````markdown
```{ojs}
viewof year = Inputs.range([2000, 2024], { step: 1, label: "Year" })
```

```{ojs}
Plot.plot({ marks: [Plot.barY(data.filter(d => d.year === year), { x: "region", y: "sales" })] })
```
````

### Quarto extension

If you would rather not paste the header block into every project, install the extension:

```bash
quarto add xability/maidr
```

Then add the filter to your document or `_quarto.yml`:

```yaml
filters:
  - maidr
```

The filter injects the same two scripts, and the Mermaid and Graphviz adapters with them, so the document's `{mermaid}` and `{dot}` cells are made accessible too (see the [Mermaid](mermaid.md#quarto) and [Graphviz](graphviz.md#quarto) guides). `maidr-version` pins which release to load, and `maidr-base-url` points at your own copies instead of the CDN:

```yaml
filters:
  - maidr
maidr-version: "4.2.0"
```

### Reveal.js slides

An `{ojs}` cell draws its chart straight into the slide, so the deck's own tab
order is the browser's: **Tab** reaches the chart, and the arrow keys explore
it. While the chart has focus, MAIDR holds reveal.js's own keys off, so an
arrow key or **Space** is the chart's and does not turn the slide, and
**Ctrl+Shift+F** (**Cmd+Shift+F** on a Mac) does not open the deck's search.
**Shift+Tab** goes back to whatever precedes the chart on the slide; when
nothing does, because the chart is the first thing on the page, it takes you
to the slide itself rather than out of the page. From there **Space** advances
the deck.

One reveal.js behaviour gets in the way, and it has nothing to do with MAIDR.
reveal.js keeps the slides on either side of the current one rendered so that
transitions stay smooth, and marking them `hidden` does not take them out of
the tab order — reveal's own inline style overrides the attribute. On a deck
with a chart on every slide, a single **Tab** therefore lands on an off-screen
slide's chart rather than the one in front of the reader. This is
[hakimel/reveal.js#1587](https://github.com/hakimel/reveal.js/issues/1587),
reported in 2016.

reveal.js 6.0.2 fixes it by marking every slide but the current one `inert`.
Quarto carries its own copy of reveal.js, though, and Quarto 1.10 still ships
5.1.0, so a Quarto deck keeps the problem until Quarto moves to 6.0.2 or applies
the same rule itself, which
[quarto-dev/quarto-cli#14795](https://github.com/quarto-dev/quarto-cli/issues/14795)
tracks. Nothing will need to change in your deck when it does.

Until then,
[quarto-revealjs-a11y](https://github.com/mcanouil/quarto-revealjs-a11y) does
the same thing for a Quarto deck. It is a separate extension, installed
alongside this one:

```bash
quarto add mcanouil/quarto-revealjs-a11y
```

```yaml
filters:
  - maidr
format:
  revealjs:
    revealjs-plugins:
      - a11y
```

Use **0.2.3 or newer**. Earlier versions took off-slide elements out of the tab
order by setting `tabindex="-1"` on them and could not find them again to put
them back, which left the chart on the *current* slide unreachable as well.

## Observable's own runtimes

The two quick starts cover a page you control. Observable ships two other ways
to run Plot, and the adapter works in both — the mechanism is the same, so the
only question in each is where the two script tags go.

### Observable Framework

Put the bundles in your source root and name them in `head`. Framework rewrites
the paths and content-hashes the files for you, so `/maidr.js` resolves to
whatever it emitted:

```js
// observablehq.config.js
export default {
  root: 'src',
  head: '<script src="/maidr.js"></script><script src="/observable.js"></script>',
};
```

Charts in `display(Plot.plot(...))` cells bind as they render, and a cell driven
by `view(Inputs.range(...))` rebinds each time the reader moves the input.

### Embedded notebooks

A notebook embedded with `@observablehq/runtime` and `@observablehq/inspector`
works the same way: load the two bundles on the host page and every cell whose
value is a Plot chart becomes navigable, including cells the runtime re-runs
when you `redefine` a value.

**Verified against** Framework 1.13.4, runtime 5.9.9 and inspector 5.0.1 — the
charts bind, the reactive re-runs rebind, and the chart each re-run discards is
released rather than accumulated.

**Not verified:** a notebook on observablehq.com itself. The adapter needs its
two scripts on the page, and on a notebook hosted there you do not control the
page's head. Whether a cell can inject them into its own document is untested —
so it is an open question rather than a documented route.

## How it works

The adapter reads the chart that was drawn. Plot labels every mark it renders — a bar mark becomes `<g aria-label="bar">`, a scatter becomes `<g aria-label="dot">` — and hangs its scales off the element it returns. Running an element's geometry back through the matching scale recovers the datum it was drawn for, exactly: a bar drawn for `3.14159` is announced as `3.14159`, not as `3.141589999999809`.

That is why the adapter needs no configuration and works on charts written before MAIDR was in the picture, including ones you did not author.

A chart it binds is padded by 6px inside its own size (`padding: 6px; box-sizing: border-box` on the `<svg>`). MAIDR's focus ring is drawn 5px into the chart while it has focus, and Plot draws its axis titles, such as "↑ Visitors" and "Day", a few pixels inside the edge of the `<svg>`, where the ring would cover them. A padding you give the `<svg>` yourself, on it or in a stylesheet, is left alone, and a chart converted with `autoApply: false` is not touched.

## What it reads

### Stable chart types

| Plot mark | MAIDR trace | Notes |
|-----------|-------------|-------|
| `barY` / `barX` | Bar | Orientation comes from which axis is categorical |
| `barY` / `barX` with `fill` | Stacked bar | One series per fill colour, with a legend |
| the same under `stackY({offset: 'normalize'})` | 100% stacked bar | Announced as percentages |
| `rectY` / `rectX` with `binX` / `binY` | Histogram | Bin edges are reconstructed; see [Precision](#precision). Histograms drawn over one another with `y2` are a layer each, named after their group |
| `rectY` / `rectX` with `binX` and a `fill` | Stacked bar | A stacked histogram, read over its bins |
| `rectY` / `rectX` on a categorical axis | Bar | |
| `dot` on two continuous axes | Scatter | A categorical `fill` or `stroke` gives each point its group, and an `r` channel its measurement; see below |
| `line` | Line | One series per line, named by its colour or by the text at its end. A line whose colour varies along the way is one series, a gap is announced as a missing value, and an `area` band around a line is that line's interval; see below |
| `line` under `curveStep` / `curveStepAfter` / `curveStepBefore` | Step | Which side the value is held on is announced; see below |
| `linearRegressionY` / `linearRegressionX` | Smooth | The fitted line; see below |
| `spike` and `vector` | Scatter carrying `z` | The magnitude is said and heard, and a vector's direction is announced in degrees; see below |
| `waffleY` / `waffleX` | Bar | Counted from the cells rather than inverted from a colour; see below |
| `waffleY` / `waffleX` with `fill` | Stacked bar | One path per segment in a band |
| `cell`, and `rect` binned on both axes, with a `fill` | Heatmap | The number, class or category is read back from the colour; see [Values drawn as colours](#values-drawn-as-colours) |
| `raster` | Heatmap | Read off the pixels of its image; see [Rasters](#rasters) |
| `voronoi` | Scatter | The points its cells were drawn around; see [Neighbours](#neighbours-voronoi-delaunay-and-hull) |
| `hull` | Line | The outline, from one outermost point to the next |
| `cellX` / `cellY` | Heatmap | One row or one column |
| `ruleX` twice, a thin rule from low to high and a thick one from open to close | Candlestick | Plot's own candlestick recipe; see below |
| `image` on two continuous axes | Scatter | One point at each picture |
| `dot`, `image` and `text` under a `projection` | Scatter | Placed by longitude and latitude, or by how far across and up the map before Plot 0.6.17 |
| `link` whose lines all run between the same two x | Line | A slope chart, one line of two points per link |
| `link` / `arrow` that share no ends | Line | One line of two points per link |
| `text` on two continuous axes | Scatter carrying each point's name | A labelled scatter; see below |
| `text` sitting on another mark | — | Read as that mark's names rather than as a series; see below |
| `boxY` / `boxX` | Box | Four marks read as one distribution, with or without a category; see below |
| any of the above with `fx` / `fy` | Subplots | One MAIDR panel per facet, named after it |

### Experimental chart types

These may change without a deprecation period; see [Trace type stability](SCHEMA.md#trace-type-stability).

| Plot mark | MAIDR trace | Notes |
|-----------|-------------|-------|
| `dot` on a categorical axis | Dot plot [experimental] | Navigated as a bar chart. Dots coloured by a category are a layer per group, each named |
| `tickX` / `tickY` on a categorical axis | Strip plot [experimental] | Read as a dot plot: one point per observation, so a category with several ticks keeps all of them |
| `area` / `areaY` / `areaX` | Area [experimental] | |
| `areaY` under `stackY({offset: 'normalize'})` | 100% stacked area [experimental] | Announced as percentages |
| `areaY` given `y1` and `y2`, on its own | Error bar [experimental] | The two edges at each sample |
| `ruleX` / `ruleY` around a bar, a dot or a line's point | Error bar [experimental] | The value inside each interval is its estimate |
| `barY` / `barX` given both ends | Gantt [experimental] | An interval in a lane, in days and hours on a date axis |
| `barY` whose bars each start where the last one ended | Waterfall [experimental] | See below |
| `tickX`, `ruleX`, `dotX`, or `dot` under `dodge`, with a single axis | Rug [experimental] | One value per mark: a barcode plot, a beeswarm |
| `geo` with a `fill` | Choropleth [experimental] | Named by its `title`, or by where the region is; see below |
| `contour` and `density` | Contour [experimental] | See below |
| `dot` under `hexbin` | Hexbin [experimental] | The count from the radius, or from the colour — see below |
| `areaY` bands given `y1`/`y2` around a `lineY` median | Percentile band (fan chart) [experimental] | Only when named in `percentileBands` — see below |
| `line` of `precision` against `recall` | Precision-recall curve [experimental] | From the axis labels, or declared; see below |
| `link` / `arrow` whose ends share a coordinate | Gantt [experimental] | An interval in a lane; see below |
| `link` whose lines meet, `delaunayLink`, `delaunayMesh` | Network [experimental] | The nodes are named by what is drawn where the lines meet; see below |
| `arrow` whose arrows meet | Directed graph [experimental] | See below |
| `ruleX` / `ruleY` carrying an interval | Gantt [experimental] | The same reading off a `<line>`; a rule that agrees with itself is refused — see below |
| `tree` / `cluster` | Tree [experimental] | Three marks read as one hierarchy, from the path in each node's `<title>`; see below |

### Notes on these chart types

Titles, subtitles, captions, and axis labels are taken from what Plot rendered. The directional arrows Plot draws into an axis label (`↑ Count`) are stripped.

## Stable chart types

### Scatters in groups, and bubbles

A `dot` coloured by a category is one scatter whose points each carry their group. The colour scale of a categorical `fill` or `stroke` is the chart's legend: its domain lists the names in order, and each dot's colour is looked up there for the name it stands for. MAIDR then reads the layer as the whole cloud and as each group in turn (PageUp and PageDown), on the same dots, and gives each group its own sound. Plot's colour scale does not say what its field is called (measured on 0.6.17, whose `plot.scale('color')` carries no `label`), so the groups are announced under MAIDR's own word for them unless the scale does carry one or, on a scatter with no `r` channel, `axes.z` names them.

```js
Plot.dot(penguins, {x: 'culmen_length_mm', y: 'culmen_depth_mm', stroke: 'species', r: 'body_mass_g'}).plot()
```

An `r` channel is a measurement, and each point carries it as its z: the circle's radius run back through the `r` scale that sized it, the way a position is run back through its axis' scale. Pass `axes.z` to name it (`bindObservablePlot(chart, { axes: { z: 'Body mass (g)' } })`): the `r` scale has no axis for Plot to draw a label on, and its `label` is read only where the scale carries one. So the chart above reads the species as each point's group and the body mass as its z.

Nothing is read from styling. A colour or radius set on the whole mark (`stroke: 'steelblue'`, `r: 5`) is written on the mark's group and has no scale, so it adds neither a group nor a z. A colour along a continuous scale is a number, and is read as the point's z when no `r` channel is, as [Values drawn as colours](#values-drawn-as-colours) describes. A colour scale that draws two categories alike, as the default scheme does from the eleventh category on, names no groups, because a dot's colour then has two answers. A symbol other than a circle is a path with no radius on it, and has no z from its size. Dots of a single category are the whole cloud, and are read as a plain scatter.

### Gaps in a line

Plot ends a line or an area at a missing value and starts a new piece after it. The path still says which samples it skipped, because Plot binds the datum indices to it with a `-1` for each one missing, so every piece is read against its own samples and no corner is taken for a value. The missing sample is announced as missing, at its own place, where the chart says what that place is:

- a category of the axis' domain that no sample stands on;
- an x another line of the mark has a sample at;
- the even step the line's other samples keep, such as every day or every month.

A gap none of those locates, such as one between two unevenly spaced samples, is read as the samples on either side of it and nothing between them, since a place for it would be a guess.

### Lines named by text, and lines with a band

Two lines drawn in one colour are told apart on the page by a word at the end of each. A `text` mark with one label on each line, such as `Plot.text(data, Plot.selectLast({x, y, z, text: 'name'}))`, therefore names the lines rather than being read as points of its own.

An `areaY` given `y1` and `y2` around a line is that line's interval, and so is `Plot.bollingerY`'s band. Each point of the line announces its value and the two edges at its place. Several bands around one line are a fan, which a point has no room for: each stays a layer of its own unless [declared](#fan-charts-experimental).

### Values drawn as colours

`cell`, a `rect` binned on both axes, `raster`, `voronoi`, `geo`, `contour`, `vector` and a `dot` with a numeric `fill` keep their number only in a colour. MAIDR walks the colour scale Plot hands out and looks up which numbers it draws in exactly the colour on the mark.

That is a short range and not one number, because a scheme has a few hundred distinct colours. **What is announced is the roundest number in the range.** On a scale from 0 to 100 a range is a few tenths wide, so 37 comes back as 37 and 37.42 as 37.4. Three things to know:

- **Write the value and it is exact.** A number in the mark's `title`, or in a `text` drawn on the cell, is announced instead whenever the colour agrees with it: `Plot.cell(data, {x, y, fill: 'v', title: 'v'})`.
- **The ends of the scale are announced as its ends.** Unless you set `color.domain`, they are the least and the greatest value of the data. With a domain of your own, a value beyond it is drawn in the end's colour and announced as the end.
- **A colour that says too little is not read.** That is one covering more than 3% of the scale, and one a cyclical scheme draws twice. Such a mark is read only where it also writes its values, and is otherwise left alone.

The colours of a `threshold`, `quantize` or `quantile` scale stand for classes, and are announced as them: “below 12”, “12 to 18”, “18 or more”. Cells, regions and pixels coloured by a category announce the category. Both are sounded by their place in the legend, lowest class or first category first.

A place the grid has no cell at is announced as missing. The colour legend's label names the value.

### Candlesticks

Plot has no candlestick mark. [Its own example](https://observablehq.com/@observablehq/plot-candlestick-chart) draws two rules at each date, one from the low to the high and one from the open to the close, and the pair is read as one candlestick chart:

```js
Plot.plot({
  marks: [
    Plot.ruleX(aapl, { x: 'Date', y1: 'Low', y2: 'High' }),
    Plot.ruleX(aapl, { x: 'Date', y1: 'Open', y2: 'Close', stroke: (d) => Math.sign(d.Close - d.Open), strokeWidth: 4 }),
  ],
});
```

A line keeps the order its ends were given in, so whether a day rose or fell is read from the drawing and not from the colour. Give `y1` the open and `y2` the close; the other way round, every day reads reversed. Rules that all run the same way are a range within a range, not candlesticks, and are read as two sets of intervals.

### Regression lines

`Plot.linearRegressionY` and `Plot.linearRegressionX` are read as smooth curves. This is the one mark Plot names after what it *means* rather than after what it draws — its group is `aria-label="linear-regression"`, which nothing else produces — so it needs neither a heuristic nor an option, unlike the box marks below.

The group holds two paths per series: the confidence band, drawn with `stroke="none"`, and the fitted line, drawn with `fill="none"`. They are told apart by that rather than by their order. A mark split by `stroke` gives one fit per series, each named from the colour scale.

The fitted line has exactly two vertices, its ends, and both are read along with the pixels they were drawn at. That is not a loss: a straight line is completely described by its ends, and what a reader gets is where the trend starts, where it finishes, and the slope between.

The confidence band is read at the same two places, so each end of the fit announces the interval it lies in. The band is narrower between them, which two ends cannot say.

### 100% stacked charts

`Plot.stackY({ offset: 'normalize' })` divides before it draws, so a chart drawn with it is read as `stacked_normalized_bar` — or `stacked_normalized_area` for an area — rather than as an ordinary stack. Its values are announced as **percentages**, which is what every 100% chart MAIDR reads announces, and the reader is told the columns are parts of a whole.

What decides it is that **every column adds up to one**, not the shape of the y scale. A domain of exactly `[0, 1]` is the obvious signal and is the wrong one: widening the axis for headroom — `y: { domain: [0, 1.2] }` — draws a 100% chart whose domain is not `[0, 1]` and whose columns no longer span the frame, and a scale test misses it. Summing the columns catches that chart and needs no second signal.

The same test does not separate Plot's own normalization from an author who divided their numbers before drawing, and there is nothing there to separate: both are charts of shares. Values already written as `0.3` and `0.7` are announced as 30 and 70, the same as Plot's own.

### Step curves

A line drawn with `curve: 'step-after'`, `'step-before'` or `'step'` is a **step chart**: navigated by transition rather than by sample, described in runs, and announced as a step plot. Which convention drew it is read off the path rather than declared:

| Plot curve | announced as | the riser sits |
|---|---|---|
| `step-after` | `hv` | at the next sample |
| `step-before` | `vh` | at the current sample |
| `step` | `mid` | halfway between the two |

A staircase passes through every sample and adds a corner between each pair, so the samples are all on the path and the corners say which convention put them there. Every corner is checked, not just counted — a path that merely happens to carry the right number of vertices is refused, because reading it as a staircase would announce transitions the chart never drew.

The centred `step` needs one thing the other two do not. Its interior samples are **not on the path** — only the midpoints between them are — so they are recovered by walking out from the first, and the last sample, which *is* drawn, checks the result. The error does not accumulate along the series: measured over 50 samples at uneven spacing, the largest departure from the true pixel was 0.002, which is the quantum the coordinates were written at.

An **area** drawn with a step curve stays an area and carries the convention, which is what its trace reads to tell a stepped band's risers from its samples. A stacked one works too: the baseline is stepped alongside the top edge, so the two stay aligned.

This is the one reading in the adapter that is *detected* rather than declared, and it is worth knowing why. Plot binds the datum indices to the path, so how many samples there should be is known — which is what lets the surplus vertices be identified as corners rather than mistaken for data. A binder that reads its data from the source rather than from the drawing has no such handle, which is why MAIDR's d3 binder asks you to declare the convention instead.

A **date axis** works: values travel as epoch milliseconds — every trace's point type is numeric, because the value has to drive sonification and the min/max range — and the layer declares a `date` format, which is what turns them back into dates in the announcement. The dates are read in the zone the scale draws them in: in UTC on a `utc` scale, which is what Plot gives dates unless told otherwise (`format: { type: 'date', dateOptions: { timeZone: 'UTC' } }`), and in the reader's own zone on a `time` scale (`format: { type: 'date' }`). A point the axis draws on Jan 15 used to be announced as Jan 14 anywhere west of Greenwich, where midnight UTC is the evening before. The time of day is read too when two of a layer's points are less than a day apart on the axis ("1/15/2024, 9:00 AM"), and the seconds when they are less than a minute apart; a chart of hourly readings used to announce every point of a day with the same date.

### Spike and vector marks

`Plot.spike` stands a magnitude at a place, and both halves are in the markup — the place is the mark's `transform`, and the magnitude is how far the spike reaches, put back through the `length` scale that sized it:

```js
const chart = Plot.plot({ marks: [Plot.spike(cities, { x: 'lon', y: 'lat', length: 'net' })] });
observablePlotToMaidr(chart);
```

It is announced as a scatter carrying `z`, which the trace speaks alongside the position *and* scales into an audio intensity across the layer's range, so the magnitude is both said and heard.

The scale sizes a distance, so the direction of the reach carries the sign: a magnitude of −8 is drawn reaching down by the same pixels a magnitude of 8 reaches up. Taken as a raw height, a spike map of net migration would announce every loss as a gain.

A magnitude of exactly zero is still a reading. Plot draws it as a triangle with no height, so the place is on the chart and the answer there is “none” — it is announced as `z: 0` rather than left out, which would put a silent hole in the middle of a map a reader is sweeping.

`Plot.vector` draws the same magnitude with a shaft and an arrowhead, and is read the same way. Its `rotate` channel is a direction, and each arrow announces it in degrees clockwise from straight up, as Plot counts them: 0° points up, 90° to the right. For a wind that is where it blows *to*. The direction is said and stands in the description's table; it has no sound of its own, since a pitch that rises to 359° and falls back to 0° would make two neighbouring directions the furthest apart.

```js
Plot.vector(wind, { x: 'longitude', y: 'latitude', length: 'speed', rotate: 'direction' }).plot()
```

An arrow with no `length` channel is drawn at the mark's default height, which is styling and is not announced. Its colour is then its measurement, where it has one. A vector given both a `length` and a colour announces the length, and not the number in the colour.

### Rasters

`Plot.raster` is one `<image>`, with no element for any of its pixels. MAIDR decodes the image and puts each pixel's colour back through the scale, as for a [cell](#values-drawn-as-colours), so what is announced is what is drawn, `interpolate` included. A picture of thousands of pixels is no use to walk through one by one, so **a raster of more than 50 columns or 30 rows is averaged into a grid of that size**, or read as the commonest class of each block when its colours are classes. A blank pixel is a missing value. The highlight outlines the part of the image that is announced.

A raster is left alone when its image is not one the page can decode (Plot writes a PNG into the page itself), or when its pixels do not match the colour scale.

### Neighbours: voronoi, delaunay and hull

These marks are computed from a set of points, and hold them only by what they draw.

- **`Plot.voronoi`** is read as the points its cells were drawn around, with the colour or the `title` of each cell. A border is halfway between two points, and the borders together say where every point is. Two cells or fewer leave that open, and are not read. Cells drawn over dots that are read already add nothing and are not read twice.
- **`Plot.delaunayLink`** and **`Plot.delaunayMesh`** are read as a [network](#link-and-arrow-marks-experimental) of points and their neighbours. A mesh is a single path, so the highlight outlines the node and not one link.
- **`Plot.hull`** is read as the line around the outermost points.
- **`Plot.voronoiMesh`** is a single path of borders, and is background to the dots it is drawn with. It is not read.

### Waffle charts

`Plot.waffleY` and `Plot.waffleX` are read as bar charts of their tallies:

```js
const chart = Plot.plot({ marks: [Plot.waffleY(sales, { x: 'region', y: 'units' })] });
observablePlotToMaidr(chart);
```

The tally is measured rather than approximated. A waffle draws each category as one `<path>` around its filled cells — a rectangle when they fill whole rows, a staircase when the last row is partial — and fills it with a `<pattern>` that gives the cell's size, so the count is the outline's area over the cell's. Nothing is inverted from a colour.

What gets announced is the height those cells would have as a solid bar, put back through the y scale. That matters because a cell is not always one unit: `unit: 5` draws 12 as 2.4 cells, and announcing the cell count would report 2.4. Going through the scale returns what the axis shows and never has to know what `unit` was.

The lattice's width is taken across the whole mark, not off one path. A category holding less than a full row is only as wide as the cells it drew, so on its own it understates how many columns there are — and some category always fills a row, because Plot sizes the lattice to the largest value.

`waffleX` needs no separate arithmetic: it lays its cells along the band rather than up it, so each outline is a plain rectangle and the same area gives the same count. A `fill` channel puts one path per segment in the same band and is read as a stacked bar; the series colour is on the pattern's swatch rather than on the path, which carries only `url(#…)`. A category holding nothing is still drawn — every vertex on the origin — and is announced as the zero it is rather than dropped. A fractional tally stays fractional.

### Text marks

`Plot.text` draws a name at a position, and both halves are exact in the
markup — the position is the element's `transform`, the same place `dot`,
`tick` and `vector` take theirs from, and the name is what the element draws.
Nothing is inverted from a colour or inferred from a shape.

```js
Plot.plot({marks: [Plot.text(countries, {x: 'gdp', y: 'life', text: 'name'})]})
```

reads as a scatter whose every point carries its name, announced wherever the
cursor is on exactly one point — which, on a chart where each point has its
own x, is the ordinary sweep.

The same mark is also how another mark's labels are drawn, and where it sits
says which it is. Plot writes a label's position from the same channel it
writes the labelled point's, so a label lands on what it labels — a `dy`
offset moves the glyph when the text is laid out, not the `transform`. A
`text` mark under which another mark's points lie is therefore that mark's
names: they move onto it, and the group is not read a second time.

That is what keeps a labelled scatter drawn by hand

```js
Plot.plot({marks: [
  Plot.dot(data, {x: 'x', y: 'y'}),
  Plot.text(data, {x: 'x', y: 'y', text: 'name', dy: -8}),
]})
```

to one named series rather than a nameless one beside a second copy of the
same coordinates. It is also what `Plot.tree` needs: a tree is a `link`, a
`dot`, and two `text` marks sitting on the dots, so a five-node tree would
otherwise be three layers a reader has to walk separately to learn one thing.

A tree's dots name themselves as well — each carries its node's full path in a
`<title>`, which is preferred over the glyph, since the glyph shows only the
leaf. Its `x` and `y` stay what the chart drew, which are d3 tree layout
coordinates on scales `Plot.tree` renders with `axis: null`; reading the names
does not make those meaningful, it stops them being all a reader gets.

A `text` on a categorical axis is skipped. That is a value written over a bar,
and the bar mark already carries the value — reading it here would announce
every count twice, once as a bar and once as a point standing at the same
place.

### Box plots

`Plot.boxY` and `Plot.boxX` are read as a MAIDR box trace, with no option to set:

```js
const chart = Plot.plot({ marks: [Plot.boxY(penguins, { x: 'species', y: 'body_mass' })] });
observablePlotToMaidr(chart);
```

Each category is announced with its five-number summary and its outliers, and
every one of those numbers is recovered from the pixels the chart was drawn at.

A box plot is not a mark in Plot: it is a `rule` for the whiskers, a `bar` for
the interquartile box, a `tick` for the median and a `dot` for the outliers,
drawn as four independent groups whose labels are exactly those of a hand-drawn
rule, bar and tick. Two things identify it.

**How the parts sit on one another.** Every median lies inside its box and every
whisker runs along it. An error-bar chart and a bar chart with a target line
draw the same three marks without either holding.

**That Plot drew the median as a box plot's median.** The arrangement alone is
not conclusive: a floating rect inside a rule with a line across it is a box
plot's shape, and equally a bullet chart's (a qualitative range, a measure, a
target) or a candlestick's with a marker in its body. Those are ordinary charts
and reading one as a distribution would announce its two ends as the quartiles.
`Plot.boxY` builds its median from a `tick` with `strokeWidth: 2`, which a tick
mark does not otherwise carry, so the adapter asks Plot what it drew rather than
inferring it from where things sit. Overriding the box's `fill` or `stroke` does
not disturb this; a box plot styled by its author still reads.

Because the second answers what the geometry cannot, the first can stay loose
enough to be true of every box plot. A whisker usually reaches past both ends of
its box, but outliers move a quartile, and enough of them on one side pull it
beyond the whisker — so the box sticks out, and requiring containment left that
chart unread with its medians announced as a dot plot instead. A whisker now
only has to run along its box, not around it.

No author declaration is involved, and a chart that fails either test is not
claimed at all: its marks are handed back and read as whatever they are, so a
bullet chart is announced as the bar chart and target it is rather than going
out silent.

One more thing has to hold before anything is announced: the parts must pair up
one-to-one along the category axis. A chart with an extra tick, or a whisker
with no box, is left unread rather than announced with a part borrowed from the
wrong category.

Three details worth knowing:

- **One distribution needs no category.** `Plot.boxX(values)` has a single axis, and its box is announced under the name “All”.
- **The whiskers highlight as one.** Plot draws a whisker as a single `<line>`
  spanning both ends, so the minimum and the maximum resolve to the same
  element. The announcement still moves between them; the outline does not.
  Splitting the line would mean inserting elements into your chart, which this
  adapter does not do.
- **Outlier values come from the pixels**, like everything else. Plot binds a
  datum *index* to an outlier rather than the observation, and the adapter never
  sees your source data.

## Experimental chart types

These may change without a deprecation period; see [Trace type stability](SCHEMA.md#trace-type-stability).

### Precision-recall curves [experimental]

A precision-recall curve is a `Plot.line` of precision against recall, and Plot has no mark that says so. It is read as one when both axes say it — the x axis labelled exactly `recall` and the y axis `precision`, case aside, which is what Plot writes when the channels are those two columns — or when you declare it:

```js
observablePlotToMaidr(chart, { markTypes: { line: 'pr_curve' } });
```

Either way every point has to be a number from 0 to 1 on both axes: rates written as percentages stay a line. The points and the highlight are the line's own, one curve per drawn path, and a stepped curve is read the same. The rendered chart carries no thresholds, prevalence or average precision, so none is announced; MAIDR measures the average precision from the points.

### Fan charts [experimental]

A fan chart in Plot is a median `lineY` and an `areaY` per band, each band given its two edges as `y1` and `y2`. Undeclared, each band is read as a layer of intervals, because nothing in the drawn chart says which quantiles their edges are: the same area draws a min-max envelope and a 90% interval. Name the marks with Plot's own `className` option and say what they are:

```js
const chart = Plot.plot({
  marks: [
    Plot.areaY(rows, { x: 'step', y1: 'p5', y2: 'p95', fillOpacity: 0.2, className: 'p90' }),
    Plot.areaY(rows, { x: 'step', y1: 'p25', y2: 'p75', fillOpacity: 0.4, className: 'p50' }),
    Plot.lineY(rows, { x: 'step', y: 'p50', className: 'median' }),
  ],
});
observablePlotToMaidr(chart, {
  percentileBands: [{
    median: 'median',
    bands: [
      { series: 'p90', lower: 0.05, upper: 0.95 },
      { series: 'p50', lower: 0.25, upper: 0.75 },
    ],
  }],
});
```

`median` names the one `line` mark carrying that class, and each band's `series` the one `area` mark carrying its class. They become one `percentile_band` layer per facet: the median read back out of its path, and each band's two edges out of its outline -- the top edge and the floor walked back -- matched to the median by x, to the precision the path's coordinates carry, as every line and area is. The levels are fractions (`0.05`, not `5`), every `lower` below 0.5 and every `upper` above it, and the bands must nest; they are checked by the same validator as the co-located `maidr` declaration other adapters read, and an entry that fails is refused with a console warning. A band no `area` mark carries, or one that does not draw a single closed outline, is reported and left out; a median no single `line` mark carries leaves the marks read as before. A mark split into several series by `z`, `stroke` or `fill` draws a path per series, and is not read as a fan.

Each band is outlined as its own path, outermost first, and the median as its line. Verified against Plot 0.6.17 in Chromium: the five levels of a two-band fan outlined the outer band, the inner band, the median, the inner band and the outer band.

### Hexbins [experimental]

`Plot.dot(data, Plot.hexbin({ r: 'count' }, { x, y }))` is read as a lattice of bins:

```js
const chart = Plot.dot(points, Plot.hexbin({ r: 'count' }, { x: 'x', y: 'y' })).plot();
observablePlotToMaidr(chart);
```

A hexbin's cells arrive in a group labelled `dot`, exactly like a scatter's, and Plot's own `symbol: 'hexagon'` draws the same shape. What tells them apart is where they stand: every cell of a hexbin is on one hexagonal grid, and the points of a scatter are not. A lattice too small to be sure of can be declared with `markTypes: { dot: 'hexbin' }`, and one that is really a scatter with `markTypes: { dot: 'point' }`.

The declaration does not override the geometry. The cells still have to be hexagons: six vertices, at the positions a regular hexagon of that width puts them. A declaration pointing at diamonds, or at a bubble chart, is declined rather than read as a lattice of invented tallies.

Each half of a bin is read off the drawing:

- the **centre** is the cell's `transform`, through the x and y scales;
- the **tally** is the hexagon's radius through the `r` scale — a square root by default, so a bin holding five of nine points is drawn at `10·√(5/9) = 7.454`. Under `fill: 'count'` every cell is one size, and the tally is read from its [colour](#values-drawn-as-colours).

The tally is rounded to a whole number **when the drawing is unambiguous about it**. `HexbinPoint.count` is documented as "how many points fell in it", and the radius reaches the `d` attribute rounded to three decimals, so a bin of five inverts to 5.00059 — within the geometry's own error of an integer. A hexbin sized by something that is not a count, such as `r: 'mean'` over a weight, has a genuinely fractional tally and is left alone.

Rows are grouped on the cells' **y pixel**, which a hex lattice's rows share exactly, and are ordered from the bottom up — the direction the trace steps through them.

### Link and arrow marks [experimental]

A `Plot.link` whose two ends share a coordinate is a **span** along the other axis, at one position on this one — an interval in a lane — and is read as a gantt:

```js
const chart = Plot.plot({ marks: [Plot.link(tasks, { y: 'task', x1: 'start', x2: 'end' })] });
observablePlotToMaidr(chart);
```

A gantt rather than a dumbbell, deliberately. The dumbbell shape says the two ends are a comparison — before and after, two groups, two years — and only the dots that usually sit at each end suggest that. Those are a separate mark with their own label, so pairing them would mean inferring a composite out of two independently labelled groups, and Plot leaves nothing behind that says they belong together. `GanttPoint` claims only a lane and two positions, which is exactly what a link draws; the dots keep being read as the scatter they are.

Both orientations work, and so does a `curve`: Plot joins a link's two endpoints with a single command whatever the curve, so the connector's shape never becomes a position. `Plot.arrow` is read the same way — its head goes into the same `d` as a second subpath, and those vertices are dropped rather than taken for an end.

A lane holding several intervals and a lane holding none are both kept: the intervals nest under their lane, and an empty lane stays as an empty row, named from the scale's domain. That is a real statement about a schedule and the one a flat list cannot make.

Links that all run between the same two x are a slope chart, and are read as lines of two points.

**Links that meet are a network.** Where lines share their ends, or every end stands on a dot, they are the edges of a node-link diagram: a `link` is read as a network, and an `arrow`, which has a direction, as a directed graph.

```js
Plot.plot({
  marks: [
    Plot.link(ties, { x1: 'x1', y1: 'y1', x2: 'x2', y2: 'y2', strokeWidth: 'weight' }),
    Plot.dot(people, { x: 'x', y: 'y' }),
    Plot.text(people, { x: 'x', y: 'y', text: 'name', dy: -10 }),
  ],
})
```

Only the ends of a line are drawn, so a node's name comes from what stands there: a `text`, or the `title` of a `dot` or an `image`. An arrow drawn short of its dot with `inset` is still taken to end at it. A node with nothing on it is named by its position, as in “(4, 2)”, or by its longitude and latitude on a map. A dot no link reaches is a node with no links. The weight of a link is the number in its colour, or else its width in pixels, which is announced as “Line width” because Plot has no scale for it.

Links that neither run along a lane nor meet are each read as a line of two points: a change from one place to another, or a path on a map. The question is asked of the whole mark rather than of each path: one `link` can hold spans and edges together, and reading three spans out of four paths would announce a gantt quietly missing a quarter of its chart.

### Rule marks [experimental]

`Plot.ruleX` and `Plot.ruleY` are how Plot draws a high–low chart, a range plot and a gantt, and a rule carrying an interval is read as the same gantt a `link` produces:

```js
const chart = Plot.plot({ marks: [Plot.ruleY(tasks, { y: 'task', x1: 'start', x2: 'end' })] });
observablePlotToMaidr(chart);
```

A rule is exact. A `<line>` carries both of its ends as attributes, so there is no path to tokenise and nothing rounded to undo — unlike a link, whose `d` is written at three decimals and has to be cleaned back to the value it came from.

Both orientations work, and a lane holding several intervals keeps them nested under that lane, as a link's do.

**A rule that agrees with itself is not a measurement.** Three other things wear the same label, and each gives itself away by ending where every other line ends:

- a reference line, `Plot.ruleY([5])`, drawn from the x range's minimum to its maximum because Plot handed it the frame — and drawn *across* the lanes of the chart it annotates rather than along one, which is the shape that turns it away;
- a positional rule, `Plot.ruleX(data, {x})`, drawn the full height of the frame at every position. Alone on a chart it is a [barcode plot](#observations-along-one-axis-experimental); beside other marks it is a line to measure against, and is left out;
- a lollipop's stems, `Plot.ruleX(data, {x, y})`, which all start at the baseline — announced as intervals they would say “0 to 8” where the chart means “8”, and the `dot` at each tip is already read as the value.

Both ends are asked the same question, because which one Plot writes a constant into is the caller's spelling: `y1: 'v', y2: 0` and `y1: 0, y2: 'v'` are the same lollipop.

`Plot.boxY`'s own whiskers are not, because a box plot is claimed as one composite and read as a box; but a chart that only *looks* like a box plot — a bullet chart, a candlestick with a marker in its body — is declined as a box and its marks go back to the readings they belong to. A bullet's rule stands on the baseline and is declined again here; a candlestick's wick floats at both ends, which is what a high and a low are, so it comes back as the range it draws.

The cost is a rule mark holding one line, and a gantt whose rows genuinely all begin — or all end — together. Those are drawn exactly as the cases above and the markup cannot separate them. The trade goes the other way from the constant floor above, because there refusing would cost a chart its only reading, while here what is being refused is either not data at all or already announced by the mark beside it.

### Error bars [experimental]

Plot draws an error bar as two marks, a `ruleX` from the lower end to the upper one and the bar or dot it belongs to, and nothing on the page ties them together but where they are. When every interval of a rule holds exactly one value of the mark beside it, the layer is read as error bars and each announces its estimate with its two ends. A rule at places along a continuous axis is read as intervals without an estimate when nothing is drawn inside it. The bar or the dot stays a layer of its own.

### Gantt bars and waterfalls [experimental]

A bar's length is its value only because one end is zero. A bar given both ends, `Plot.barX(tasks, {y: 'task', x1: 'start', x2: 'end'})`, is an interval, and is read as a gantt with both ends announced. On a date axis its length is announced as a span of time.

Vertical bars that each start where the one before them ended, the first of them at zero, are a waterfall: each step announces how far it rose or fell and where that leaves the total, and a bar standing on zero that repeats the total is announced as the total. The order is the axis', so give `x` a `domain` in the order of the steps, which Plot otherwise sorts alphabetically. A chain that only rises is read as a gantt, because tasks that follow one another are drawn in exactly the same way.

### Observations along one axis [experimental]

`Plot.tickX(data, {x})`, `Plot.ruleX(data, {x})`, `Plot.dotX(data, {x})` and a beeswarm made with `Plot.dodgeY` each draw one mark per observation along the only axis there is. They are read as a rug: the arrow keys go through the values in order. Where a beeswarm has moved a dot sideways, that is room and not a value, and is not announced.

### Maps [experimental]

`Plot.geo` with a `fill` is read as a choropleth, each region with its name, its [value](#values-drawn-as-colours) and the longitude and latitude of its middle. **Give the mark a `title`.** Plot writes a region's name nowhere else, and without one a region is announced by where it is, as in “Region at 40.4°N, 82.8°W”.

```js
Plot.geo(states, { fill: (d) => d.properties.rate, title: (d) => d.properties.name })
```

A tooltip's value after the name, as in `Ohio: 4.2`, is taken off it. Regions drawn in one colour, such as a base map, are left out. Dots, pictures, labels, links, vectors, rasters and contours on a map are read at their longitude and latitude.

Plot has offered a way back from a projection since 0.6.17. In an earlier version, such as the 0.6.11 that Quarto carries, places are announced as how far across and up the map they are, in percent, and a region without a title is “Region 1”, “Region 2” and so on.

### Contours [experimental]

`Plot.contour` draws one shape per level, and the level is its [colour](#values-drawn-as-colours). Each curve is read as the points it passes through and the level it stands for. Where a shape runs along the edge of the plot, the picture ends and not the level, so that part is left out, and a curve is announced at points about eight pixels apart. `Plot.density` is read the same way when its `fill` or `stroke` is `'density'`. By default every line of it is one colour, which does not say what its density is, only that each line encloses more of it than the one before. The levels are then announced by number from the outermost, level 1, inward. Densities coloured by a category are a layer per category.

### Trees [experimental]

`Plot.tree` and `Plot.cluster` are not marks but three of them — a `link` for the edges, a `dot` for the nodes, and a `text` for their names, which Plot draws as **two** text marks because leaf labels and internal-node labels sit on opposite sides of their dot. Read individually the hierarchy disappears: the dots become a scatter whose coordinates are where d3's layout put each node, on scales Plot itself renders with `axis: null` because they mean nothing to a reader, and the links — the only place the structure lives — produce no layer at all (#1168).

They are read as one `tree` layer, and what identifies one is a fact in the markup rather than an arrangement. Plot gives every tree node a `<title>` holding its **full path from the root**:

```html
<text y="0.32em" transform="translate(330,253)">Engineering<title>/Company/Engineering</title></text>
```

so the test is whether the **nodes'** titles form a rooted hierarchy — every one beginning with the separator, and every one's parent prefix either empty or another title. A labelled scatter whose labels happen to look like paths fails it as soon as one parent is missing, and a `link` mark on its own keeps the span reading above.

Five details are worth knowing:

- **The separator is always `/`**, whatever `delimiter` you passed. Measured on `Plot.tree(data, {delimiter: '.'})`, the titles still come back `/`-joined, because Plot normalises the path it parsed rather than echoing the spelling it was given.
- **The nodes come from the `dot` mark**, not from the text marks. Plot splits the labels across two marks, so their document order is not the tree's — and the dots are what a reader's highlight can point at, one per node. Each node's name is read from its own `<title>` rather than from the label drawn beside it, which matters where two trees overlap: sharing a pair of scales puts both roots on the same point, and the nearest label is then as likely to be the other tree's.
- **A forest keeps its roots.** Given more than one, Plot invents an unnamed root so its layout has somewhere to start, and draws a dot for it titled just `/`. That is drawing rather than data, so it is dropped and the roots you declared stay roots.
- **Other marks on the chart do not hide the tree.** A tree found among them is read as one, and the marks around it are read as whatever they are: a `Plot.dot` scatter drawn before the tree does not take its nodes' place, and a `Plot.text` labelled from data of its own is not swallowed as the tree's names. Only the text marks titled from these nodes' paths belong to the tree.
- **One tree per plot.** Two of them share a pair of scales and draw over one another, which is not a chart anyone makes; the first is read and the second is left as it was rather than the two being merged into a hierarchy neither draws.

No node carries a magnitude. A tree layout sizes nothing by value and every dot is drawn alike, so the layer names only the node axis rather than claiming a second dimension the chart does not have.

## What it does not read

- **Colours that could be several numbers.** A cyclical scheme, or a scale with few colours; see [Values drawn as colours](#values-drawn-as-colours). The second measurement of a `vector` given both a `length` and a colour.
- **Borders without their points.** A `voronoiMesh`, and a `voronoi` of one or two cells; see [Neighbours](#neighbours-voronoi-delaunay-and-hull).
- **A stack whose rows were not aggregated.** Two rows sharing a category and a series draw two segments that the stack transform left separate; there is one cell in a stacked layer for them and two marks on screen. The layer is read as a plain bar chart instead, which announces both.

A chart whose marks are all unread is left alone; other charts on the page are unaffected.

## Precision

A bar, a dot, and a rect are positioned by attributes the adapter reads directly, so inverting them recovers the datum exactly: a bar drawn for `3.14159` is announced as `3.14159`, not as `3.141589999999809`.

A **line or area** is different. Its vertices come back out of the path's `d` attribute, where the serializer has already rounded each coordinate, so the value is only good to the quantum that rounding left. The adapter rounds to that precision and no finer — on an ordinary chart the quantum is worth far less than the last decimal of the data and the value comes back exact, but a line spanning tens of thousands of units will be announced to the nearest hundredth or so. Reporting the inverted figure in full would present a rounded pixel as an exact measurement.

A line drawn with a **smoothing curve** does not pass through its data, and the samples are worked back from the curve. `basis`, `basis-closed`, `cardinal-closed` and `catmull-rom-closed` come back as they were given, to the same rounding. Two cannot, because the drawing does not hold what is missing:

- **`bundle`** straightens its samples before it draws them, and leaves the same path a `basis` curve through the straightened ones would. Those are what is announced. In our checks they were up to 15% of the axis away from the data at Plot's default tension. Use another curve where the values matter.
- **`cardinal-open`** and **`catmull-rom-open`** do not draw their first and last sample, so those are not announced.

A path that no curve explains is skipped rather than announced as data.

A **value drawn as a colour** is good to the width of one step of the scale's colours; see [Values drawn as colours](#values-drawn-as-colours).

**Bin edges** are reconstructed rather than measured. Plot insets a binned rect so neighbouring bars are visually separated, which puts a measured edge up to a pixel inside the true one. The inset is a whole pixel or half of one and the same for every bar, so the adapter undoes the one that leaves the edges on the roundest numbers. That holds for bins of uneven width and for bins with an empty one between them, not only for a run of equal ones.

**Dates** on a line or an area are read to the calendar unit the drawing supports. A thousandth of a pixel on an axis of a few months is most of a minute, so a sample within that distance of a midnight, or of a round hour or minute, is announced as it. Read as measured, February 1 came back as a few seconds before it and was announced as January 31. A date that names a category, on a band axis, is announced as the date alone when it falls on midnight UTC.

Three more things worth knowing:

- **Navigation follows the axis, except where the marks overlap.** Plot draws in the order the data arrived, which `sort` makes something other than the visual order, so the adapter puts each layer in axis order and *moves the elements to match* — reordering siblings only changes paint order, and marks that tile do not paint over each other. Marks that do overlap keep draw order instead, because moving one there would change the picture; on such a chart the arrow keys will not sweep strictly left to right. The highlight always matches what was announced either way.
- **A chart the adapter cannot read faithfully is left unbound.** When Plot's `scale` function is missing — a chart revived from saved HTML rather than drawn on the page — the scales are fitted from the rendered axis ticks. That fit describes a linear axis, so a log axis is refused rather than approximated, and a quantitative axis whose labels cannot be read back is refused too. No announcement beats a confident wrong one.
- **Plot 0.6.3 or later.** The adapter reads the separate axis groups Plot has emitted since 0.6.3. Quarto currently bundles Plot 0.6.11, which has no waffle marks; import a newer Plot in the document to draw them.

## Manual binding

Auto-binding is what both quick starts rely on, and on a plain page it is optional. When you want the schema instead — to edit it, or to hand it to the `<Maidr>` React component — call the adapter yourself, and turn the watcher off first so it does not bind the chart behind you.

```js
// Before the bundle loads, if you are loading it with a script tag.
window.maidrObservableAutoInit = false;
```

```js
import { bindObservablePlot, observablePlotToMaidr } from 'maidr/observable';

const chart = Plot.plot({ marks: [Plot.barY(data, { x: 'day', y: 'count' })] });
document.body.append(chart);

// Bind it, and get the schema back.
const { maidr } = bindObservablePlot(chart, {
  title: 'Daily visitors',
  axes: { x: 'Day', y: 'Visitors' },
});

// Or get the schema without handing it to the runtime.
const { maidr: schema } = bindObservablePlot(chart, { autoApply: false });
```

Both of them read the chart in place and write to it: the selectors they generate point at an id and at attributes the adapter stamps on the marks, so the chart has to be in the document and will not come back untouched. What `autoApply: false` skips is the last step — writing `maidr-data` and telling the runtime — not the stamping. `observablePlotToMaidr` is the conversion on its own and never takes that step, so it ignores the option entirely.

Script-tag users get the same functions on `window.maidrObservable`.

### Options

| Option | Type | Description |
|--------|------|-------------|
| `id` | `string` | Figure id. Generated when omitted. |
| `title` / `subtitle` / `caption` | `string` | Override what Plot rendered. |
| `axes` | `{ x?, y?, z? }` | Override the drawn axis labels. |
| `markTypes` | `Record<string, string>` | Force a mark's trace type, keyed by its Plot `aria-label`. |
| `percentileBands` | `{ median, bands: { series, lower, upper }[], title?, name? }[]` | Read a median `line` and `area` bands, each named by its `className`, as one fan chart. See [Fan charts](#fan-charts-experimental). |
| `autoApply` | `boolean` | `false` returns the schema without writing it to the DOM. |

### Turning auto-binding off

Set the flag before the bundle loads, then drive it yourself:

```html
<script>window.maidrObservableAutoInit = false;</script>
<script src="https://cdn.jsdelivr.net/npm/maidr/dist/observable.js"></script>
<script>
  // Watch only part of the page, or bind charts one at a time.
  maidrObservable.initObservablePlots({ root: document.querySelector('#report') });
</script>
```

`initObservablePlots` returns a function that stops the watcher.

## Keyboard Controls

Once a chart is focused, use standard MAIDR keyboard shortcuts:

| Function | Key (Windows) | Key (Mac) |
|----------|--------------|-----------|
| Move between data points | Arrow keys | Arrow keys |
| Choose a panel (facets), then go into it and back out | Arrow keys, then Enter and Escape | Arrow keys, then Return and Escape |
| Go to extremes | Ctrl + Arrow | Cmd + Arrow |
| Toggle Sonification | S | S |
| Toggle Braille Mode | B | B |
| Toggle Text Mode | T | T |
| Toggle Review Mode | R | R |
| Auto-play | Ctrl + Shift + Arrow | Cmd + Shift + Arrow |
| Stop Auto-play | Ctrl | Cmd |

For the full list, see the [Keyboard Controls](CONTROLS.md) reference.

## API Documentation

For the complete TypeScript API reference, see the [API Documentation](api/index.html).
