# Plotly.js Integration

MAIDR automatically detects and makes Plotly.js charts accessible — no configuration, no binder, no data attributes needed. Just add one script tag.

## Quick Start

Add `maidr.js` alongside your Plotly.js script. That's it:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>My Plotly Chart</title>
    <!-- 1. Load Plotly.js -->
    <script src="https://cdn.plot.ly/plotly-2.35.2.min.js"></script>
    <!-- 2. Load MAIDR — auto-detects Plotly charts -->
    <script src="https://cdn.jsdelivr.net/npm/maidr/dist/maidr.js"></script>
  </head>
  <body>
    <div id="chart" style="width: 700px; height: 500px"></div>

    <script>
      // 3. Create your chart normally — MAIDR hooks in automatically
      Plotly.newPlot('chart', [{
        x: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
        y: [20, 14, 23, 25, 22],
        type: 'bar'
      }], {
        title: { text: 'Tips by Day' },
        xaxis: { title: { text: 'Day' } },
        yaxis: { title: { text: 'Count' } }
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

No changes to your Plotly code are required.

## How It Works

MAIDR's Plotly adapter runs automatically on page load:

1. **Detection** — scans the DOM for `.js-plotly-plot` elements (added by Plotly during `newPlot()`)
2. **Extraction** — reads Plotly's internal data (`gd._fullData`, `gd._fullLayout`, `gd.calcdata`) and produces MAIDR's accessibility schema
3. **Normalization** — patches Plotly's SVG structure for compatibility (layout fixes, toolbar accessibility, click-to-focus)
4. **Activation** — initializes MAIDR on the chart with full keyboard navigation, audio, text, and braille support

For dynamically-created charts (SPAs, notebooks), a `MutationObserver` watches for new Plotly divs and initializes them as they appear.

The chart's title is the layout's `title`. A trace's `name` names its layer, which Page Up and Page Down announce ("Layer 2 of 2: Trend"); an unnamed trace is named as Plotly's legend lists it ("trace 0") where the legend lists it, and is left unnamed where it does not.

A panel's layers are listed in the order of their traces, which is the order Plotly draws them in and lists them in its legend (unless it turns the legend over, as it does for stacked bars and filled areas): a bar drawn before a line is Layer 1, whichever kind of chart each is. Traces read as one layer -- several lines, a stack of bars -- take the place of the first of them, and a fan chart the place of its median line.

## Bibliometrix and Biblioshiny

The R package's `maidr_biblioshiny()` starts the dashboard with MAIDR on
the page. To explore an individual bibliometrix Plotly chart, use
`maidr::maidr_bibliometrix(p)`.
The adapter reads the rendered output, including charts rebuilt after a
filter or a change of period. The following readings use the conventions
in bibliometrix 5.6. Translated axis titles or changes to the tooltip
wording can cause a chart to use the standard Plotly reading.

| View | What to explore |
| --- | --- |
| Ranked sources, authors, affiliations and terms | Move between the named entries in a lollipop plot. The stem and its printed value belong to the same observation. |
| Author production and trend topics | Each bubble carries the author or term, year and tooltip. Where the count is given for every bubble, it controls depth. In Trend Topics, change layers to compare the quartiles with the median and frequency. |
| Conceptual and thematic maps | Point labels identify the terms or clusters at their plotted coordinates. When present in the tooltips, contributions and cluster frequencies supply the third measurement. Density overlays also have a layer of labelled locations. |
| Author dominance, Lotka and Bradford | Explore authors by quadrant, compare observed and fitted productivity, and read the source and zone at each rank. |
| Reference publication year spectroscopy | Compare citations and deviations from the median by year. |
| Content analysis | Choose a document section and compare the TF-IDF scores of its terms. |
| Three-field plots | The field identifies each occurrence of a term. Follow the weighted flows between columns. |
| Thematic evolution | Follow themes across periods and compare lineage strengths. Transparent spacer ribbons are skipped. The stacked maps view links the corresponding themes as a directed graph. |
| Country production and collaboration | Explore publications by country. Change layers to follow the partners of a country or compare counts for pairs of countries. |

For the labelled locations on a density overlay, use Alt + Shift + Up
(Option + Shift + Up on macOS) to switch to grid navigation, then press
B for braille. The grid divides each hidden linear axis into ten bands.
The locations have audio and text readings. Plotly draws their labels
outside the grid, so they have no individual visual highlight.

Names on a categorical axis can come from Plotly's categories or from
ggplotly's numbered tick positions. The geographic reader uses named
country polygons and the pair counts in collaboration tooltips. Directional
navigation uses approximate centres on the flat country map. They can be
less accurate for large countries and islands near the date line. An
ordinary route with no collaboration data does not imply a count.
When the expected metadata is missing, the usual Plotly readers apply
where available.

## Supported Chart Types

### Stable chart types

| Chart Type | Plotly Trace | Example |
|-----------|-------------|---------|
| Bar | `type: 'bar'` | [Bar chart](examples.html) |
| Scatter | `type: 'scatter'` or `type: 'scattergeo'`, `mode: 'markers'` | [Scatter plot](examples.html) |
| Scatter in groups | several `mode: 'markers'` traces on one panel, each named in the legend | — |
| Bubble | `mode: 'markers'` with an array `marker.size` or a numeric array `marker.color` | — |
| Line | `type: 'scatter'`, `mode: 'lines'` | [Line chart](examples.html) |
| Step | `type: 'scatter'`, `mode: 'lines'`, `line: { shape: 'hv' \| 'vh' \| 'hvh' \| 'vhv' }` | [Step chart](examples.html) |
| Box Plot | `type: 'box'` | [Box plot](examples.html) |
| Violin Plot | `type: 'violin'` | [Violin plot](examples.html) |
| Heatmap | `type: 'heatmap'` or `type: 'histogram2d'` | [Heatmap](examples.html) |
| Histogram | `type: 'histogram'` | [Histogram](examples.html) |
| Candlestick | `type: 'candlestick'` | [Candlestick](examples.html) |
| Pie | `type: 'pie'` | [Pie chart](examples.html) |
| Grouped Bar | `barmode: 'group'` + multiple bar traces | [Grouped bar](examples.html) |
| Stacked Bar | `barmode: 'stack'` + multiple bar traces | [Stacked bar](examples.html) |
| Subplots / Facets | multiple `xaxis`/`yaxis` pairs, `layout.grid`, or Plotly Express facets | [Subplots](examples.html) |

### Experimental chart types

These may change without a deprecation period; see [Trace type stability](SCHEMA.md#trace-type-stability).

| Chart Type | Plotly Trace | Example |
|-----------|-------------|---------|
| Area [experimental] | `type: 'scatter'`, `fill: 'tozeroy' \| 'tozerox' \| 'toself'` | [Area chart](examples.html) |
| Stacked Area [experimental] | `type: 'scatter'` + `stackgroup` | [Stacked area](examples.html) |
| 100% Stacked Area [experimental] | `stackgroup` + `groupnorm: 'percent' \| 'fraction'` | [Normalized area](examples.html) |
| Funnel [experimental] | `type: 'funnel'` | [Funnel chart](examples.html) |
| Waterfall [experimental] | `type: 'waterfall'` | [Waterfall chart](examples.html) |
| Error Bars [experimental] | `error_y` or `error_x` on a scatter or bar trace | [Error bars](examples.html) |
| Sunburst [experimental] | `type: 'sunburst'` | [Sunburst](examples.html) |
| Icicle [experimental] | `type: 'icicle'` | [Icicle](examples.html) |
| Treemap [experimental] | `type: 'treemap'` | [Treemap](examples.html) |
| Sankey [experimental] | `type: 'sankey'` | [Sankey](examples.html) |
| Gauge / Bullet [experimental] | `type: 'indicator'` with `gauge` in `mode` | [Gauge](examples.html) |
| Radar [experimental] | `type: 'scatterpolar'` | [Radar](examples.html) |
| Polar Area / Rose [experimental] | `type: 'barpolar'` | [Polar area](examples.html) |
| Parallel Coordinates [experimental] | `type: 'parcoords'` | [Parallel coordinates](examples.html) |
| Ridgeline [experimental] | `type: 'violin'` with `side: 'positive'` | [Ridgeline](examples.html) |
| Gantt / Timeline [experimental] | horizontal `bar` traces with a `base` array on a date axis | [Gantt chart](examples.html) |
| Diverging Bar / Pyramid [experimental] | `barmode: 'relative'` + bar traces with opposed signs | [Population pyramid](examples.html) |
| Dot Plot [experimental] | `type: 'scatter'`, `mode: 'markers'`, one marker per category | [Dot plot](examples.html) |
| Word Cloud [experimental] | `type: 'scatter'`, `mode: 'text'`, array `textfont.size` | [Word cloud](examples.html) |
| Choropleth [experimental] | `type: 'choropleth'` | [Choropleth map](examples.html) |
| Contour [experimental] | `type: 'contour'` or `type: 'histogram2dcontour'` | [Contour plot](examples.html) |
| Mosaic / Marimekko [experimental] | stacked `bar` traces declaring `meta: { maidr: { type: 'mosaic' } }` | [Mosaic plot](examples.html) |
| Precision-Recall Curve [experimental] | `scatter` traces drawn with lines, one declaring `meta: { maidr: { type: 'pr_curve' } }` | — |
| Percentile Band [experimental] | a median `scatter` line declaring `meta: { maidr: { type: 'percentile_band', bands: [...] } }`, and each band a trace filled `tonexty` to the one before it | — |

### Notes on chart-type detection

- Marker traces a legend tells apart are one scatter in several groups, which
  is how Plotly Express draws `color='species'`: a trace per species. They are
  read as one layer whose points each carry their trace's name, so MAIDR reads
  the whole cloud first and PageUp and PageDown move through "All" and each
  group, every group with its own sound. The groups are listed as the legend
  lists them (`legendrank`, then trace order, turned over by
  `legend.traceorder: 'reversed'`), and `legend.title` names what they are.
  The layer names each trace's markers by the trace's own uid, in the order
  Plotly drew the trace groups, so a point is outlined on its own marker.
  Traces stay a layer each when that cannot hold or there is nothing to
  group by: fewer than two names between them, a trace the legend does not
  name, a `uid` that is not a usable class name, a `scattergl` trace (a
  canvas has no element per point), a trace with no drawn point, traces on
  different axis pairs (each panel is read on its own), and marker traces
  mixed with lines, which stay the line layer they were.
- A marker attribute given as one number per point is a measurement and is
  read as each point's z: a numeric `marker.color` array, which a colour scale
  shades, or else a `marker.size` array, which makes a bubble chart. The
  number is the one in the array, never the shade or the radius it was drawn
  as. The z axis is named by the colour bar's title (`marker.colorbar.title`,
  or the shared `coloraxis`'), or by the hover template where it writes
  `name=%{marker.size}` as Plotly Express does; a size nothing names is still
  read, under MAIDR's own word for it. Where both are arrays, the colour is
  read. A single `marker.size` or `marker.color`, and an array of colour
  names, style the markers and add nothing.
- A line trace whose `line.shape` is one of the step-wise shapes is piecewise
  constant — the value is held and then jumps — so it maps to MAIDR's step
  trace rather than to a line, and is announced and navigated as a step plot
  (including the Transitions rotor, which moves only between the points where
  the level changes). `hv` and `vh` carry across to MAIDR's `stepDirection`
  unchanged, and `hvh` becomes `mid`. `vhv` binds as a step but names no
  convention: its flat segments sit at the mean of the two levels rather than
  at either one, which none of MAIDR's three conventions describes.

- A line, a step or an area drawn without markers (`mode: 'lines'`) has no
  element per point, so the highlight is a marker MAIDR places on the point
  being read, along the line plotly drew; when every trace of the layer draws
  markers, it is the point's own marker. A staircase is marked at its
  samples whatever its shape: plotly draws `hvh` and `vhv` with three moves
  to a step, and the sample is the end of the third.

- A pie trace is bound to no axes — Plotly positions it by its own `domain`
  instead — so each pie becomes its own MAIDR subplot rather than joining
  whichever cartesian panel happens to use the first axis pair. `axes.x` and
  `axes.y` are named `Label` and `Value`, since there is no drawn axis title to
  read them from. A doughnut (`hole`) is the same trace and reads identically.

- A filled scatter is an area chart. Naming a `stackgroup` makes it a stacked
  one, and adding `groupnorm` makes that a 100% stacked one; each stack group
  in a panel becomes its own layer, so two independent stacks are never merged
  into a running total neither of them draws. The layer carries each band's
  **own** value rather than the running edge Plotly draws it at — MAIDR derives
  the totals and each band's share of them — except under `groupnorm`, where
  the rescaled heights Plotly drew are read from its calculated data so the
  announced number matches the percentage axis. A filled trace whose
  `line.shape` is step-wise stays a step chart: with nothing accumulating, the
  fill is decoration and the staircase convention is the part worth announcing.

- Error bars are a modifier rather than a trace type, so a scatter or bar trace
  whose `error_y` (or `error_x`) is visible becomes an error-bar layer instead
  of a scatter, line, or bar one. The interval is what such a chart is drawn to
  show, and a scatter reading announces the estimate and drops it. MAIDR reads
  the absolute bounds Plotly resolved for each sample, whichever way they were
  declared — `array`, `percent`, `constant`, or `sqrt` — and navigates them as
  three rows: lower bound, value, upper bound.

- A funnel is read as a bar chart whose order means something: the pitch
  carries the **retention** between adjacent stages rather than the count,
  since the drop-off is what a funnel is read for and a ratio is what a
  listener cannot take by ear. The counts are announced alongside it.

- A waterfall step carries both numbers the bar draws: the contribution (the
  bar's height, which is what the pitch follows) and the running total it
  produced (the bar's position). Steps whose `measure` is `total` or `absolute`
  are announced as totals, so a subtotal is not mistaken for a contribution.

- A sunburst, an icicle and a treemap are one tree drawn three ways, so MAIDR
  reads all three the same: the hierarchy navigates *as a hierarchy* on the
  arrow keys that already exist — up to the parent, down to the first child,
  left and right between siblings — and each node announces its share of its
  parent. Plotly stratifies `labels`/`parents` into a tree and, unless the
  trace sets `sort: false`, reorders every node's children largest first, so
  the adapter walks the tree Plotly computed rather than the arrays as written.
  A hierarchy Plotly has not computed yet is still read out, in the authored
  order, but without selectors — sector *k* is then not slice *k*.

- A sankey names both ends of every flow. Plotly stores them as indices into
  `node.label`, so the adapter resolves them back to the labels: "34 from Coal
  to Electricity" is the reading and "34 from 0 to 1" is not. The nodes are
  derived from the flows, so nothing is emitted for them separately. Flows
  Plotly drops before drawing — a non-positive value, an endpoint that is not a
  node — are dropped here too, since a ribbon nothing draws would still put a
  node in the graph.

- An `indicator` trace is a gauge only when it draws one. Without `gauge` in
  its `mode` it is a number set in text, which a screen reader already reaches,
  so it is skipped rather than announced twice. A gauge's `gauge.threshold.value`
  becomes the target; `delta.reference` stands in when there is no threshold,
  except when it equals the measure, which is the value Plotly defaults it to
  and not a target anyone set. Plotly's steps carry a range and a colour but no
  name, so the qualitative bands are announced only when the author named every
  step — an invented "band 2" would say nothing the numbers do not.

- A polar trace has no axis pair either: `scatterpolar` and `barpolar` name a
  `subplot` (`polar`, `polar2`, …) and are positioned by `layout.polar.domain`,
  so each polar subplot becomes its own MAIDR panel. Both read as spokes and
  values, the way a multi-line chart reads as samples and values, and the
  circle is carried in the panning rather than in the payload. Plotly's schema
  has no title for the angular axis, so the spokes are named `Spoke`; the
  radial axis title is read when there is one.

- A `parcoords` layer is transposed on the way in: Plotly stores a column of
  values per axis, and MAIDR reads a row per observation. The pitch is scaled
  per axis rather than for the layer, since the columns are different
  quantities and one range for all of them would sonify the units instead of
  the data. Plotly draws these lines to a canvas rather than to SVG, so the
  layer carries no selectors — audio, text, braille, and navigation all work,
  visual highlighting alone does not.

- A `histogram2d` is read as the heatmap of counts it draws. The grid comes
  from the calculated data rather than the trace, because a 2D histogram is
  given samples and plotly bins them while it draws — the same place a
  `histogram2dcontour`'s grid comes from. Each cell is named by the bin it
  stands for (`-0.5 to 1.5`) rather than by an index, since the extent is most
  of what a histogram is read for, and the fill axis is called `Count` unless
  the trace sets a `histfunc` other than counting or names its colorbar.

- A `contour` (and a `histogram2dcontour`) is read as one curve per level.
  Plotly computes its curves while it draws and keeps none of them — the
  calculated data holds the grid and nothing else — so MAIDR walks the grid
  itself by marching squares, at the levels the trace states in
  `contours.start`, `.end` and `.size`. Those are resolved by Plotly even when
  `autocontour` chose them, so nothing is guessed: a chart whose levels are not
  resolved is skipped rather than read at invented ones. The level is announced
  on the field's own axis — named from the colorbar title when there is one —
  and each point announces the distance to the nearest point on the adjacent
  level, which is what the crowding of the lines conveys visually. Where a
  level is drawn as several disjoint curves, they are walked as one row, in the
  order they were found. A `contours.type: 'constraint'` trace shades the
  region satisfying an inequality rather than drawing a level ladder, so it is
  skipped instead of being announced as one. Plotly draws a level as whole
  curves with no element per vertex, so the visual highlight is synthesised
  along the drawn curve; each level's selector is scoped to that level's own
  group, so a highlight always lands on the level being read. A fill-only
  contour — one that turned `contours.showlines` off — is drawn as one filled
  path per level with no curve elements at all, so it is read and sonified but
  not highlighted.

- A mosaic (marimekko) is **declared**, not detected. Plotly draws one as
  stacked `bar` traces with a per-column `width`, but `width` is ordinary bar
  styling that any bar trace may carry, so reading a non-uniform array as data
  would announce every column's width as a share of all observations — a number
  the chart does not contain. Writing `meta: { maidr: { type: 'mosaic' } }` on
  one of the panel's bar traces is what says otherwise; see
  [Declaring a mosaic](#declaring-a-mosaic).

- A precision-recall curve is **declared** too. Plotly draws one as an
  ordinary line of precision against recall, so undeclared it is a line layer,
  correct about every number and silent about the thresholds, the average
  precision and the chance baseline; see
  [Declaring a precision-recall curve](#declaring-a-precision-recall-curve).

- So is a fan chart. Its bands are traces filled `tonexty` to one another, and
  nothing says which quantiles their edges are, so undeclared they are lines
  and areas; see [Declaring a percentile band](#declaring-a-percentile-band).

- Plotly sorts pie slices by descending value unless the trace sets
  `sort: false`, so the authored order is not necessarily the drawn order. The
  adapter reads the slices Plotly actually drew where the rendered chart exposes
  them; where it can only see the authored order and Plotly may have re-sorted,
  it emits the layer without selectors, since slice *k* is then not wedge *k*.
  That costs visual highlighting only — audio, text, and braille are unaffected.
  Set `sort: false` to keep both.

### Dates

A date axis is announced the way plotly draws it.

- A date written as a string (`'2024-01-15'`, `'2024-01-15 09:00'`) is announced as written. Plotly draws it at that wall-clock time for every reader.
- A `Date` object, or epoch milliseconds on an axis of `type: 'date'`, is announced as a date in the reader's own time zone, which is where plotly draws it: "1/15/2024", or "1/15/2024, 9:00 AM" when two points are less than a day apart. This holds for line, step, area and scatter traces, and for the category axis of a bar chart.
- A timeline's starts and ends are announced on the same clock as its axis, so a task drawn from 9:00 to 12:00 reads that way in every time zone.

## Declaring a mosaic

Most Plotly charts name themselves in `trace.type`, and MAIDR reads them with
no configuration at all. A marimekko is the exception: it is stacked bars plus
a convention, and the convention is invisible to the schema. It is declared on
`meta`, Plotly's own metadata attribute — ordinary trace config, so it survives
`Plotly.react` and a JSON-authored figure.

```javascript
{
  type: 'bar',
  name: 'Survived',
  x: centres,          // cumulative column centres, computed by the author
  y: proportions,
  width: passengers,   // each column's width, in x-axis units
  customdata: rows,    // the author's own rows, one per column
  meta: {
    maidr: {
      type: 'mosaic',
      width: 'share',  // optional: the column of `customdata` holding the share
      count: 'count'   // optional: the column holding the cell's own count
    }
  }
}
```

Only the bare `{ type: 'mosaic' }` is required, and only on one of the panel's
bar traces — it declares the layer, not the series. Then:

- **The share of all observations** comes from `width` when the declaration
  names a column of `customdata` that carries it, and otherwise from the drawn
  widths, normalised by their own total. A chart authored in counts, in
  percentages or already in fractions therefore all read the same.
- **The cell count** is emitted only when a column holds it. A mosaic drawn
  from proportions alone genuinely has no counts, and multiplying a rounded
  share back out would put a number in the announcement that the data does not
  contain.
- **`customdata` rows must be objects**, `{ share: 0.3, count: 203 }` rather
  than `['First', 0.3, 203]`. A declared field is a column *name*, and Plotly's
  other canonical shape — one array per point — has no names to resolve
  against, so a declared column is reported as unresolved rather than guessed
  at by position.
- **The column names** come from the trace's `text`, then its `hovertext`, and
  then the axis `ticktext` at the matching `tickvals`. A marimekko's `x` is a
  precomputed position rather than a category, so without one of those a column
  is announced by the number it sits at.

The declaration is checked when it is read. An unknown key, a value of the
wrong kind, or a `type` that is not a MAIDR trace type is reported on the
console and the chart is read as the undeclared one — never dropped, and never
read as something it is not. A declaration this adapter cannot honour is
reported too: a `mosaic` on a trace that draws no bars, or on a panel whose
bars Plotly drew side by side, leaves the panel read as the grouped bar chart
it is.

## Declaring a precision-recall curve

A precision-recall curve is a `scatter` trace drawn with lines, recall along x
and precision up y. Write the block on a curve's trace:

```javascript
{
  type: 'scatter',
  mode: 'lines',
  name: 'Model A',
  x: recall,
  y: precision,
  customdata: thresholds.map(threshold => ({ threshold })),
  meta: { maidr: { type: 'pr_curve', prevalence: 0.3, ap: 0.82 } }
}
```

- **The curves.** Every line trace of the panel is one curve of the layer, in
  trace order, step traces included — scikit-learn's `PrecisionRecallDisplay`
  draws its curve as a staircase. They are announced as one figure because they
  are read against each other. With `merge: false` on the first declaring trace,
  only the traces carrying a `pr_curve` block of their own join it, and the rest
  stay lines.
- **The threshold** each point was scored at is a column of the trace's
  `customdata` rows — `threshold`, falling back to `thresholds` and `cutoff`, or
  whatever `threshold:` names. As for a mosaic, the rows must be objects. A
  named column no row carries is reported and left out.
- **`prevalence` and `ap`** are values on the block, fractions from 0 to 1, and
  describe the curve of the trace they are written on — never a curve merged in
  without a block, which may have been scored on different data. A percentage
  is refused with a warning rather than rescaled.
- **The highlight** is the line's own, as for a line: a marker placed on the
  point being read along the curve plotly drew, or that point's own marker
  when every curve draws markers.

A `pr_curve` written on a trace that draws no line — markers only, a bar — is
reported, and that trace is read as the undeclared chart.

## Declaring a percentile band

A fan chart — a median with nested bands of quantiles around it — is drawn in
plotly as a median line and, per band, two traces with the second filled
`tonexty` to the first. Nothing in either says which quantiles they are, so
the median declares them, naming each band by the `uid` or `name` of the trace
that fills:

```javascript
[
  { name: 'p5', y: p5, mode: 'lines', line: { width: 0 } },
  { name: 'p95', y: p95, mode: 'lines', fill: 'tonexty', line: { width: 0 } },
  { name: 'p25', y: p25, mode: 'lines', line: { width: 0 } },
  { name: 'p75', y: p75, mode: 'lines', fill: 'tonexty', line: { width: 0 } },
  { name: 'median', y: median, mode: 'lines',
    meta: { maidr: { type: 'percentile_band', bands: [
      { series: 'p95', lower: 0.05, upper: 0.95 },
      { series: 'p75', lower: 0.25, upper: 0.75 },
    ] } } },
]
```

The trace it fills to — the one plotly links as the previous trace of the
subplot — is the band's other edge, and which edge is the high one is read from
the values; a pair that crosses is no band. The levels are fractions, each
`lower` below 0.5 and each `upper` above it, and the bands must nest; a list
that fails is refused and the chart reads as its lines. A band naming no trace,
a trace not filled `tonexty`, or one another band already reads, is reported and
left out, and the layer keeps the rest. The edges are matched to the median by
`x`. Plotly draws the fill between a pair in the group of the trace filled to,
so the selectors name that fill for a band's quantiles and the median's line
for the median — measured on plotly.js 2.35.2, and emitted only when each
resolves to exactly one element of the drawn chart. The highlight is a marker
at the x being read, on the fill's edge or on the median's line.

## Clustered heatmaps

A clustered heatmap is drawn as an ordinary heatmap whose rows and columns are
in the order of their clusters. Say which cluster each belongs to with
`type: 'heat'` in the trace's `meta`:

```javascript
Plotly.newPlot('genes', [{
  type: 'heatmap',
  x: ['s1', 's2', 's3'],
  y: ['MYC', 'TP53', 'BRCA1'],
  z: [[1, 2, 6], [5, 4, 2], [6, 5, 1]],
  meta: { maidr: {
    type: 'heat',
    xClusters: { s1: 'Control', s2: 'Control', s3: 'Treated' },
    yClusters: { BRCA1: 'Repair', TP53: 'Repair', MYC: 'Growth' },
  } },
}]);
```

Each is an object from label to cluster name, or a list with one name per column (left to right) or per row (top to bottom), with `null` for one in no cluster.
Plotly draws the first row at the bottom, so a list for the rows runs the other
way from `y`. MAIDR then reads each cell with its clusters, and the rotor can jump from one cluster to the next.
`title` and `name` name the layer.

A heatmap on nested axes, where `x` or `y` is two lists such as
`[['Control', 'Control', 'Treated'], ['s1', 's2', 's3']]`, needs no
declaration: the outer names are read as the clusters and the inner names as the
labels, in the order plotly draws them. Clusters in `meta` win over the axis. A
`histogram2d` on nested axes is read by its bins, so declare its clusters.

## Code Examples

### Stable chart types

#### Bar Chart

```html
<div id="bar-chart" style="width: 700px; height: 500px"></div>
<script>
  Plotly.newPlot('bar-chart', [{
    x: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
    y: [20, 14, 23, 25, 22],
    type: 'bar',
    marker: { color: '#2ca02c' }
  }], {
    title: { text: 'Number of Tips by Day' },
    xaxis: { title: { text: 'Day' } },
    yaxis: { title: { text: 'Count' } }
  });
</script>
```

#### Scatter Plot

```html
<div id="scatter-chart" style="width: 700px; height: 500px"></div>
<script>
  Plotly.newPlot('scatter-chart', [{
    x: [5.1, 4.9, 4.7, 4.6, 5.0, 5.4, 4.6, 5.0],
    y: [1.4, 1.4, 1.3, 1.5, 1.4, 1.7, 1.4, 1.5],
    mode: 'markers',
    type: 'scatter',
    name: 'Setosa',
    marker: { size: 8 }
  }], {
    title: { text: 'Iris Sepal vs Petal Length' },
    xaxis: { title: { text: 'Sepal Length (cm)' } },
    yaxis: { title: { text: 'Petal Length (cm)' } }
  });
</script>
```

A trace per group, with a measurement on the marker size, is read as one
scatter: the legend's names are the groups, and the `marker.size` array is each
point's z.

```html
<div id="bubble-chart" style="width: 700px; height: 500px"></div>
<script>
  const hover = 'GDP per capita=%{x}<br>Life expectancy=%{y}<br>Population (millions)=%{marker.size}<extra></extra>';
  Plotly.newPlot('bubble-chart', [
    { name: 'Asia', x: [4.2, 12.6, 39.3], y: [68, 77, 84], mode: 'markers', type: 'scatter',
      marker: { size: [1380, 1400, 126], sizemode: 'area', sizeref: 1 }, hovertemplate: hover },
    { name: 'Europe', x: [46.2, 39.0], y: [81, 82], mode: 'markers', type: 'scatter',
      marker: { size: [83, 67], sizemode: 'area', sizeref: 1 }, hovertemplate: hover }
  ], {
    title: { text: 'Life expectancy against income' },
    legend: { title: { text: 'Continent' } },
    xaxis: { title: { text: 'GDP per capita (thousand $)' } },
    yaxis: { title: { text: 'Life expectancy (years)' } }
  });
</script>
```

#### Multi-Line Chart

```html
<div id="line-chart" style="width: 700px; height: 500px"></div>
<script>
  var trace1 = {
    x: [1, 2, 3, 4, 5, 6, 7],
    y: [10, 15, 13, 17, 22, 19, 25],
    mode: 'lines',
    type: 'scatter',
    name: 'Series A'
  };

  var trace2 = {
    x: [1, 2, 3, 4, 5, 6, 7],
    y: [16, 5, 11, 9, 14, 20, 12],
    mode: 'lines',
    type: 'scatter',
    name: 'Series B'
  };

  Plotly.newPlot('line-chart', [trace1, trace2], {
    title: { text: 'Weekly Sales Comparison' },
    xaxis: { title: { text: 'Week' } },
    yaxis: { title: { text: 'Sales ($K)' } }
  });
</script>
```

#### Box Plot

```html
<div id="box-chart" style="width: 700px; height: 500px"></div>
<script>
  Plotly.newPlot('box-chart', [
    { y: [2.3, 2.5, 2.8, 3.0, 3.2, 3.4, 3.6, 4.0, 4.5], type: 'box', name: 'Setosa' },
    { y: [4.7, 4.9, 5.2, 5.5, 5.9, 6.0, 6.3, 6.5, 7.0], type: 'box', name: 'Versicolor' },
    { y: [6.0, 6.3, 6.5, 6.9, 7.1, 7.3, 7.5, 7.7, 8.0], type: 'box', name: 'Virginica' }
  ], {
    title: { text: 'Iris Sepal Length Distribution' },
    xaxis: { title: { text: 'Species' } },
    yaxis: { title: { text: 'Sepal Length (cm)' } }
  });
</script>
```

Give the samples on `x` instead and plotly draws the boxes on their side;
MAIDR announces a horizontal box plot and reads the group off the y axis, which
is where it is drawn. The five numbers themselves do not move.

Plotly draws a box's median, body, whiskers and caps as one path, so MAIDR
draws each part again, hidden, beside the chart's own marks, and outlines the
part being read: the minimum and maximum at their caps (their whiskers where no
caps are drawn), the quartiles at the edges of the body and the median at its
line. A violin's inner box is drawn the same way: its quartiles and median are
outlined the same way, and its minimum and maximum marked at the ends of its
whiskers. So is a candle, whose open and close are outlined at the edges of its
body and its high and low at its wicks. A trace of `type: 'ohlc'` is read as a
candlestick too, but each of its bars is outlined whole, whichever price is
read: plotly draws a bar as one path, the open's tick, the line from the high to
the low and the close's tick.

#### Violin Plot

A violin becomes two layers in one subplot: the quartile summary (`violin_box`)
you land on, and the density curve (`violin_kde`) behind it. `PageUp` and
`PageDown` switch between them. Both come from Plotly's own calculations, so
the numbers announced are the ones the chart was drawn from.

```html
<div id="violin-chart" style="width: 700px; height: 500px"></div>
<script>
  Plotly.newPlot('violin-chart', [
    { y: [2.3, 2.5, 2.8, 3.0, 3.2, 3.4, 3.6, 4.0, 4.5], type: 'violin', name: 'Setosa', box: { visible: true }, meanline: { visible: true } },
    { y: [4.7, 4.9, 5.2, 5.5, 5.9, 6.0, 6.3, 6.5, 7.0], type: 'violin', name: 'Versicolor', box: { visible: true }, meanline: { visible: true } }
  ], {
    title: { text: 'Iris Sepal Length Distribution' },
    xaxis: { title: { text: 'Species' } },
    yaxis: { title: { text: 'Sepal Length (cm)' } }
  });
</script>
```

The inner box (`box: { visible: true }`) and the mean line
(`meanline: { visible: true }`) are optional: without them the statistics stay
navigable, they simply have no drawn element to highlight, and the mean is left
out of the sections.

Those two settings are per trace, while the sections a violin plot offers are
one list for the whole plot. So when only some traces draw a mean line, every
violin still has a mean to read — it is a statistic of each of them — and only
the ones drawn with a mean line highlight it.

#### Heatmap

```html
<div id="heatmap-chart" style="width: 700px; height: 500px"></div>
<script>
  Plotly.newPlot('heatmap-chart', [{
    z: [[1, 20, 30], [20, 1, 60], [30, 60, 1]],
    x: ['Monday', 'Tuesday', 'Wednesday'],
    y: ['Morning', 'Afternoon', 'Evening'],
    type: 'heatmap',
    colorscale: 'Viridis'
  }], {
    title: { text: 'Activity Heatmap' }
  });
</script>
```

#### Histogram

```html
<div id="histogram-chart" style="width: 700px; height: 500px"></div>
<script>
  // Generate random data
  var x = [];
  for (var i = 0; i < 500; i++) {
    x.push(Math.random() + Math.random() + Math.random() - 1.5);
  }

  Plotly.newPlot('histogram-chart', [{
    x: x,
    type: 'histogram',
    xbins: { size: 0.5 }
  }], {
    title: { text: 'Distribution of Values' },
    xaxis: { title: { text: 'Value' } },
    yaxis: { title: { text: 'Count' } }
  });
</script>
```

Give the samples on `y` instead of `x` and plotly bins up the y axis, drawing
the counts across the page. MAIDR reads that as a horizontal histogram — the
bin range is announced against the axis the bins run along, and the count
against the other — with no extra configuration.

#### Candlestick

```html
<div id="candlestick-chart" style="width: 700px; height: 500px"></div>
<script>
  Plotly.newPlot('candlestick-chart', [{
    x: ['2024-01-02', '2024-01-03', '2024-01-04', '2024-01-05'],
    open:  [150.0, 152.5, 151.0, 153.0],
    high:  [153.0, 154.0, 154.5, 155.0],
    low:   [149.0, 151.0, 150.0, 152.0],
    close: [152.5, 151.0, 153.0, 154.5],
    type: 'candlestick'
  }], {
    title: { text: 'Stock Price' },
    xaxis: { title: { text: 'Date' } },
    yaxis: { title: { text: 'Price ($)' } }
  });
</script>
```

#### Grouped Bar Chart

```html
<div id="grouped-bar" style="width: 700px; height: 500px"></div>
<script>
  Plotly.newPlot('grouped-bar', [
    { x: ['Q1', 'Q2', 'Q3', 'Q4'], y: [20, 14, 23, 25], name: 'Product A', type: 'bar' },
    { x: ['Q1', 'Q2', 'Q3', 'Q4'], y: [15, 18, 20, 22], name: 'Product B', type: 'bar' },
    { x: ['Q1', 'Q2', 'Q3', 'Q4'], y: [12, 16, 18, 20], name: 'Product C', type: 'bar' }
  ], {
    barmode: 'group',
    title: { text: 'Quarterly Sales by Product' },
    xaxis: { title: { text: 'Quarter' } },
    yaxis: { title: { text: 'Revenue ($M)' } }
  });
</script>
```

#### Stacked Bar Chart

```html
<div id="stacked-bar" style="width: 700px; height: 500px"></div>
<script>
  Plotly.newPlot('stacked-bar', [
    { x: ['Q1', 'Q2', 'Q3', 'Q4'], y: [20, 14, 23, 25], name: 'Product A', type: 'bar' },
    { x: ['Q1', 'Q2', 'Q3', 'Q4'], y: [15, 18, 20, 22], name: 'Product B', type: 'bar' }
  ], {
    barmode: 'stack',
    title: { text: 'Quarterly Revenue Breakdown' },
    xaxis: { title: { text: 'Quarter' } },
    yaxis: { title: { text: 'Revenue ($M)' } }
  });
</script>
```

#### Pie Chart

```html
<div id="pie-chart" style="width: 700px; height: 500px"></div>
<script>
  Plotly.newPlot('pie-chart', [{
    labels: ['Apples', 'Bananas', 'Cherries', 'Dates'],
    values: [30, 50, 20, 15],
    type: 'pie',
    sort: false
  }], {
    title: { text: 'Units Sold by Fruit' }
  });
</script>
```

Left and Right move between slices; Up and Down are out of bounds, since a pie
is a single row. Each slice announces its label, its value, and its share of the
whole — "Apples, 30, 26.1%". The share is derived from the values themselves, so
there is nothing to author for it.

### Experimental chart types

These may change without a deprecation period; see [Trace type stability](SCHEMA.md#trace-type-stability).

#### Contour Plot [experimental]

```html
<div id="contour-chart" style="width: 700px; height: 500px"></div>
<script>
  Plotly.newPlot('contour-chart', [{
    type: 'contour',
    z: field,                 // a 2D array of magnitudes
    x: eastings,              // one coordinate per column
    y: northings,             // one coordinate per row
    contours: { start: 0.2, end: 1.4, size: 0.2 },
    colorbar: { title: { text: 'Concentration' } }
  }], {
    title: { text: 'Concentration over the sampling area' },
    xaxis: { title: { text: 'Easting (km)' } },
    yaxis: { title: { text: 'Northing (km)' } }
  });
</script>
```

`contours` may be left out entirely — Plotly picks the ladder itself and MAIDR
reads whichever one it resolved.

#### Mosaic (Marimekko) [experimental]

```html
<div id="mosaic-chart" style="width: 700px; height: 500px"></div>
<script>
  // Column centres are cumulative: everything before the column, plus half
  // of it. The widths are what makes it a mosaic rather than a stacked bar.
  Plotly.newPlot('mosaic-chart', [{
    type: 'bar',
    name: 'Survived',
    x: centres,
    y: [0.62, 0.41, 0.25, 0.24],
    width: [325, 285, 706, 885],
    meta: { maidr: { type: 'mosaic' } }
  }, {
    type: 'bar',
    name: 'Died',
    x: centres,
    y: [0.38, 0.59, 0.75, 0.76],
    width: [325, 285, 706, 885]
  }], {
    title: { text: 'Titanic survival by class' },
    barmode: 'stack',
    bargap: 0,
    xaxis: {
      title: { text: 'Class' },
      tickmode: 'array',
      tickvals: centres,
      ticktext: ['First', 'Second', 'Third', 'Crew']
    },
    yaxis: { title: { text: 'Proportion' } }
  });
</script>
```

### Subplots (2x2 Grid)

Figures with multiple panels — whether built with manual axis pairs, `layout.grid`, or Python's `make_subplots` — become a navigable 2D grid. MAIDR reads each panel's axis domains to recover the visual layout (including ragged grids), so arrow keys move between panels in reading order, `Enter` drills into a panel, and `Escape` returns to panel navigation. The selected panel is outlined visually.

```html
<div id="subplot-chart" style="width: 900px; height: 600px"></div>
<script>
  Plotly.newPlot('subplot-chart', [
    { x: ['Mon', 'Tue'], y: [20, 14], type: 'bar', name: 'Tips' },
    { x: [1, 2, 3], y: [10, 15, 13], type: 'scatter', mode: 'lines+markers', name: 'Sales', xaxis: 'x2', yaxis: 'y2' },
    { x: [5.1, 4.9, 4.7], y: [1.4, 1.4, 1.3], type: 'scatter', mode: 'markers', name: 'Iris', xaxis: 'x3', yaxis: 'y3' },
    { x: [1.2, 1.9, 2.1, 2.4, 3.0], type: 'histogram', name: 'Distribution', xaxis: 'x4', yaxis: 'y4' }
  ], {
    title: { text: 'Four Views of the Data' },
    grid: { rows: 2, columns: 2, pattern: 'independent' }
  });
</script>
```

Each panel announces its trace name (e.g. "Subplot 1 of 4") while navigating; inset plots and overlaid dual-axis charts are kept as a flat panel list rather than forced into a grid.

### Facets (Plotly Express style)

Faceted figures — shared `matches:` axes plus facet-label annotations, the pattern Plotly Express emits for `facet_row`/`facet_col` — are fully supported:

- Facet labels (e.g. `"sex=Male"`) become the panel names announced during navigation.
- Axis titles carried only by the outer (matched) axis are resolved for every inner panel.

Both annotation shapes are recognized:

- **Paper refs** (`xref: 'paper'`, `yref: 'paper'`) — what plotly.py actually emits for Plotly Express facet labels and `make_subplots` `row_titles`/`column_titles`/`subplot_titles`. These are matched to panels geometrically: column titles above the top row, rotated row titles at the right edge, and per-panel titles (e.g. `facet_col_wrap`) just above each panel.
- **Axis-domain refs** (`xref: 'x2 domain'`) — hand-authored facet labels tied explicitly to a panel's axes, as in the example below.

```html
<div id="facet-chart" style="width: 900px; height: 450px"></div>
<script>
  Plotly.newPlot('facet-chart', [
    { x: [16.99, 10.34, 21.01], y: [1.01, 1.66, 3.5], type: 'scatter', mode: 'markers' },
    { x: [8.77, 26.88, 15.04], y: [2.0, 3.12, 1.96], type: 'scatter', mode: 'markers', xaxis: 'x2', yaxis: 'y2' }
  ], {
    xaxis: { domain: [0, 0.48], title: { text: 'Total Bill ($)' } },
    xaxis2: { domain: [0.52, 1], matches: 'x' },
    yaxis: { title: { text: 'Tip ($)' } },
    yaxis2: { matches: 'y', anchor: 'x2' },
    annotations: [
      { text: 'sex=Female', xref: 'x domain', yref: 'y domain', x: 0.5, y: 1.05, showarrow: false },
      { text: 'sex=Male', xref: 'x2 domain', yref: 'y2 domain', x: 0.5, y: 1.05, showarrow: false }
    ]
  });
</script>
```

Charts generated from Python (`plotly.express` facets, `make_subplots`) work the same way — the adapter reads the rendered figure, so no extra configuration is needed.

## Dynamic Charts

MAIDR handles charts created after initial page load (common in SPAs and Jupyter notebooks). A `MutationObserver` watches for new `.js-plotly-plot` elements and initializes them automatically.

A chart plotly is still drawing when MAIDR finds it is read once plotly has finished. A map is the usual case: plotly fetches its outlines over the network, and only then draws the regions and works out where each one is, which is what the arrow keys move between. A chart plotly has not finished after ten seconds is read as it stands.

The observer keeps watching for as long as the page is open, so a chart added at any time is found; a page that tears MAIDR down can stop it with `window.disconnectMaidrObservers()`, and it stops when the page unloads.

**Known limit:** MAIDR reads a chart's data once, when it binds it. If the page then changes the data, with `Plotly.react`, `Plotly.restyle` or any other call, MAIDR keeps announcing the values it first read: anything added to the chart later is not announced, and anything taken away still is. The highlight is drawn when the chart takes focus, on whatever mark plotly then draws in each value's place, so it can disagree with what is announced; a zoom or a change made while the chart has focus reaches the highlight only after focus leaves the chart and comes back. Calling `Plotly.newPlot` again on the same div does not make MAIDR read the chart again either. To have MAIDR read new data, draw the chart in a new element that replaces the old one: MAIDR binds it as it does any chart added to the page.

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

| Feature | Vanilla JS (CDN) | React Component | Plotly.js Adapter |
|---------|-----------------|-----------------|-------------------|
| Setup | `maidr-data` attribute with JSON | `data` prop on `<Maidr>` | Just add `<script>` tag |
| Data source | Manual JSON schema | Manual JSON schema | Auto-extracted from Plotly |
| SVG selectors | Manual CSS selectors | Manual CSS selectors | Auto-generated |
| Configuration | Required | Required | Zero configuration |
| Chart types | All MAIDR types | All MAIDR types | 29 Plotly types |
| Dynamic charts | Manual init | React lifecycle | Auto-detected |

## Python and R Binders

If you generate Plotly charts from Python or R, you may also be interested in:

- **[py-maidr](https://py.maidr.ai)** — Python binder for matplotlib and seaborn
- **[maidr (R)](https://r.maidr.ai)** — R binder for ggplot2

## API Documentation

For the complete TypeScript API reference, see the [API Documentation](api/index.html).
