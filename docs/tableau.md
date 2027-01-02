# Tableau Integration

MAIDR ships two Tableau *binders*. The main one is for the [Tableau Embedding API v3](https://help.tableau.com/current/api/embedding_api/en-us/index.html): one call — `bindTableau(viz)` — reads the summary data out of an embedded `<tableau-viz>` worksheet or dashboard and mounts MAIDR's accessible layer beside it, adding audio sonification, text descriptions, braille output, keyboard navigation, and a description modal to a visualization that a screen reader otherwise reaches only as a static image with a tooltip. The second, `bindTableauExtension()`, runs the same thing *inside* a dashboard as a [dashboard extension](#dashboard-extension), for dashboards whose host page you cannot change; it is experimental until its screen-reader reach is established.

> **What this adapter is not.** It does **not** draw a highlight box. A `<tableau-viz>` is a cross-origin `<iframe>`: the host page cannot read its SVG, cannot inject ARIA into it, and cannot style anything inside it. Everything the adapter knows comes from the asynchronous data API, and the only visual feedback it can produce is Tableau's **own mark selection**, driven from the keyboard as the reader navigates. See [Limitations](#limitations) before you plan around it.

## Quick Start

Load the Embedding API v3 library, MAIDR core, and the MAIDR Tableau adapter; place a `<tableau-viz>` pointing at a view; then bind once the viz reports that it is interactive.

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>My Tableau View</title>
    <!-- 1. The Tableau Embedding API v3 — must be type="module". -->
    <script
      type="module"
      src="https://public.tableau.com/javascripts/api/tableau.embedding.3.latest.min.js"
    ></script>
    <!-- 2. MAIDR core, then the MAIDR Tableau adapter (UMD; exposes maidrTableau). -->
    <script src="https://cdn.jsdelivr.net/npm/maidr/dist/maidr.js"></script>
    <script src="https://cdn.jsdelivr.net/npm/maidr/dist/tableau.js"></script>
  </head>
  <body>
    <tableau-viz
      id="tableauViz"
      src="https://public.tableau.com/views/Superstore_embedded_800x800/Overview"
      toolbar="bottom"
      hide-tabs
    ></tableau-viz>

    <script type="module">
      // 3. Wait for FirstInteractive — nothing in the workbook is readable
      //    before it, and the data API rejects if you ask early.
      const viz = document.getElementById('tableauViz');
      viz.addEventListener('firstinteractive', () => {
        maidrTableau.bindTableau(viz, { title: 'Superstore Overview' });
      });
    </script>
  </body>
</html>
```

The binder inserts a focusable block **immediately before** the viz element. Tab to it (it is ahead of the iframe in DOM order, so a keyboard user reaches it before Tableau's own controls swallow focus), press <kbd>Enter</kbd>, and MAIDR activates with:

- **Audio sonification** — tones representing data values
- **Text descriptions** — announced through the screen reader
- **Braille output** — refreshable braille display support
- **Keyboard navigation** — arrow keys through data points; <kbd>Escape</kbd> back out to the dashboard's worksheets, the arrow keys to choose another one (<kbd>Up</kbd>/<kbd>Down</kbd> between the dashboard's rows, <kbd>Left</kbd>/<kbd>Right</kbd> along a row), <kbd>Enter</kbd> to open it
- **Mark selection** — the mark under the cursor is selected in the Tableau view itself, which is what a sighted colleague sees highlight

A dashboard of several worksheets opens in MAIDR's *subplot lobby* rather than inside a chart: on activation MAIDR announces how many subplots the figure has and tells you to use the arrow keys and <kbd>Enter</kbd>. See [Keyboard Controls](#keyboard-controls) for the exact keys.

Two hosting notes, both from Tableau's own documentation:

- **The page must be served over `http(s)`, not opened from `file://`.** The Embedding API is an ES module; loading it from the file system fails CORS with `Access to script at 'file:///…' from origin 'null' has been blocked`. Any static server (`npx serve`, `python3 -m http.server`) is enough — no application server is involved.
- **Tableau Public views need no authentication.** Tableau Cloud and Tableau Server do; see [Limitations](#limitations).

## How It Works

The adapter never imports a Tableau package. It duck-types the live `<tableau-viz>` element the page already created, so it stays independent of the Embedding library's version.

1. **Find the worksheets.** `viz.workbook.activeSheet` is read at bind time, and again on every refresh — a `tabswitched` event changes which sheet the worksheets come from. A `worksheet` sheet is a single worksheet; a `dashboard` contributes `dashboard.worksheets`, in the order the author added them — which is also the order Tableau's own documentation says a screen reader narrates a dashboard. A `story` sheet is skipped with a warning (see [Limitations](#limitations)).
2. **Read the summary data.** For each worksheet the adapter calls `getSummaryColumnsInfoAsync()` for the columns *in view order*, then opens a `getSummaryDataReaderAsync()` and pages through it. The reader hands its columns back **alphabetically**, so the adapter builds a view-order-to-alphabetical index map by `fieldId` and remaps every row; every index downstream is a view index. The reader is always released in a `finally` block, and every read goes through a per-viz promise chain, because Tableau supports **only one active summary-data reader at a time** and a leaked one blocks the next read.
3. **Classify the columns.** Each column becomes a measure or a dimension — see [Supported Chart Types](#supported-chart-types).
4. **Decide the trace type and build the layer.** One worksheet produces exactly **one** MAIDR layer inside its own subplot. How those subplots are arranged depends on what the dashboard reports about itself — see [Dashboard Layout](#dashboard-layout).
5. **Mount.** A wrapper `<div>` is inserted before the viz element and a React root renders MAIDR into it. The viz element itself is never moved — `<tableau-viz>` is a custom element and re-parenting re-runs its `connectedCallback`, with undocumented consequences for the iframe.

### Dashboard Layout

A dashboard's worksheets become a **two-dimensional subplot grid that follows the dashboard's own layout** when the layout is readable and unambiguous, and a **one-worksheet-per-row column** whenever it is not. Both paths are always available and nothing on the page has to opt in.

The geometry comes from `dashboard.objects`: each object reports a `position`, a `size`, and — for a worksheet object — the worksheet inside it. The binder reads it once per re-read and hands four numbers and two flags per worksheet to the extractor, which stays pure.

**How the grid is worked out.** Worksheets are swept top to bottom into *bands*. A worksheet joins the band being built when its vertical extent overlaps the band's by at least **half of the shorter of the two**, and starts a new band otherwise; within a band the order is left to right. The threshold is a ratio rather than a pixel tolerance on purpose — ten pixels is generous on a 600px dashboard and meaningless on a 4000px one, and it moves again under browser zoom. Real tiled dashboards miss perfect alignment by the few pixels of an object's padding and border, which is an overlap of about 98%, so the threshold only bites on layouts that are genuinely ambiguous.

Rows are **ragged by design**: a dashboard with two worksheets over one wide one is a two-then-one grid, not a padded 2×2.

**The bottom row of the dashboard is row 0 of the figure**, so <kbd>↑</kbd> moves up the dashboard and <kbd>↓</kbd> moves down it. This is a consequence of there being no DOM to measure: MAIDR resolves a figure's visual ordering from the rendered SVG, the adapter emits no selectors because the marks are inside a cross-origin iframe, and the layout it falls back to takes row 0 for the bottom. That layout numbers the rows from the top, so the top-left worksheet is announced as "Subplot 1 of 6", and the figure opens on it.

**When the column is used instead.** Any one of these is enough, and each one applies to the *whole* figure — a partly-guessed grid is worse than an honest column:

- the embedding library on the page reports no dashboard geometry at all (an older build), or reports none for even one worksheet in the figure;
- the active sheet is a single worksheet or a story, so there is no layout to read;
- any worksheet **floats** rather than sitting in the tiled layout — a floating object is positioned independently and routinely sits on top of a tiled one, so its coordinates do not place it in a row;
- any worksheet is **hidden** on the dashboard — dropping it would silently remove data the page may have named explicitly, and placing it in the grid would claim it is on screen;
- any worksheet reports a zero or negative size;
- the worksheets form a **staircase** that only chains into a row through a third worksheet in the middle;
- two worksheets in the same band overlap horizontally by more than half the narrower one, so there is no left-to-right order between them;
- the page passed `layout: 'column'`.

Every case except the last two logs nothing when there was no geometry to judge; a dashboard that *did* report geometry and still got a column says why in one console warning.

The layout is computed when the worksheets are read. A window resize does not recompute it — the adapter re-reads on filter, parameter, data and tab changes, not on `resize` — for the same reason refreshes are deferred by default: rebuilding the figure under someone who is mid-navigation is worse than a layout that reflects the dashboard as it was read.

### Highlighting

There is no overlay, and that is a consequence of the embedding surface rather than a gap. The marks live inside a cross-origin iframe, so their geometry is unreachable; a box drawn on the host page would be drawn from guessed coordinates.

Instead, as the reader moves, the adapter calls `selectMarksByValueAsync()` on the owning worksheet with the field values of the row under the cursor, using Tableau's `select-replace` update type. Tableau then highlights that mark with its own selection styling, exactly as a mouse click would.

The selection is cleared again in three places, so a highlight never outlives the cursor that put it there:

- **When focus leaves MAIDR's block.** The adapter listens for `focusout` on its own wrapper and, one task later, re-checks whether the focused element is still inside it — the same test MAIDR's controller uses to decide a reading session has ended. Tabbing on into the Tableau iframe, or away to the rest of the page, clears every bound worksheet. The adapter has to do this itself: disposing the controller notifies nothing, so without the listener the mark would stay highlighted in the workbook with nothing explaining why.
- **Before every re-read.** A filter or parameter change clears first, so MAIDR's own selection cannot bias the data that comes back.
- **On `dispose()`.** Every bound worksheet is cleared as the binding is torn down.

Three honest consequences:

- **A cell MAIDR invented has nothing to select.** A grouped bar chart is rectangularized so every series has the same categories (see [Supported Chart Types](#supported-chart-types)); a filler cell carries no criteria, and navigating onto it *clears* the selection rather than selecting a neighbouring mark.
- **A point cloud selects only what it can name exactly.** When MAIDR reports several points at once, the adapter emits a multi-value selection only if those points differ in exactly one field. Otherwise it clears — passing two fields with two values each selects the four-way cross product, not the two marks the reader is on.
- **A rejected selection disables selection for that worksheet permanently.** `selectMarksByValueAsync` throws on a field name or value it does not accept. The first rejection logs one console warning naming the worksheet and the field, clears the selection, and stops calling for that worksheet. The latch is keyed by worksheet *name*, not by layer id, because a refresh that drops a worksheet renumbers the ids after it. Audio, text, braille, autoplay and review keep working — a chart that is readable but not highlighted is far better than one that throws on every keypress.

### Following a click

Selection runs the other way too. When someone clicks a mark in the viz — a sighted colleague pointing at a bar — Tableau fires `markselectionchanged`, the adapter reads the marks the selection now covers with `getMarksAsync()`, and matches their dimension values against the values every navigable position was read from. When exactly one position matches, MAIDR's cursor is sent there through `window.maidrLive.navigateTo` (see [Live & Streaming Data](LIVE_DATA.md)):

- **while the reader is inside the figure**, the cursor moves at once and the mark is announced, with audio, braille and text catching up together;
- **otherwise** — which is the usual case, because the click that selected the mark also took the keyboard focus, and MAIDR's controller is disposed when focus leaves — the position is kept and the reader lands on it the next time they focus in. A later click on empty space withdraws it, and a data change discards it, since it addressed the figure that data described.

Two things the API does not give the adapter, and what it does instead:

- **A programmatic selection fires the same event as a click.** Every selection and clear the adapter issues is remembered, by position, and an event that resolves to one of them is its echo, consumed and ignored — including an echo that arrives after the cursor has moved on, which would otherwise drag the cursor back through where it had been. A user's click on the mark MAIDR is already on is therefore read as an echo too; nothing is lost, since the cursor is already there.
- **A mark carries no id**, so the position is reconstructed from the mark's field values. A mark whose values two positions share — a point cloud the page declared with `overrides[name].traceType` over rows that repeat a detail value — moves nothing, and so does a multi-mark selection that spans several positions: landing the reader on the wrong one of two is worse than leaving them where they are.

The click also changes what leaving the figure clears. Focus leaving MAIDR's block still clears the selection MAIDR made — but only the worksheets MAIDR still holds a selection in, and when focus went *into the viz* the clear waits one second first. The click that took the focus there may have selected a mark, and Tableau reports that a moment later; clearing on the focus change alone would remove the very mark the reader is about to be taken to. A click on a filter control, which changes no marks, leaves MAIDR's highlight for that second and no longer.

## Installation

### CDN (script tags)

```html
<script
  type="module"
  src="https://public.tableau.com/javascripts/api/tableau.embedding.3.latest.min.js"
></script>
<script src="https://cdn.jsdelivr.net/npm/maidr/dist/maidr.js"></script>
<script src="https://cdn.jsdelivr.net/npm/maidr/dist/tableau.js"></script>
<script type="module">
  // Global: maidrTableau
  document.getElementById('tableauViz').addEventListener('firstinteractive', (event) => {
    maidrTableau.bindTableau(event.target);
  });
</script>
```

`tableau.embedding.3.latest.min.js` is served from your own Tableau host — `public.tableau.com` for Tableau Public, `https://your-server/javascripts/api/…` for Tableau Server, `https://<pod>.online.tableau.com/javascripts/api/…` for Tableau Cloud. The version-pinned Tableau CDN build at `https://embedding.tableauusercontent.com/tableau.embedding.3.N.N.min.js` works too, and is the only one where the version is under your control.

Unlike the other MAIDR adapters, this one cannot be demonstrated from a `file://` URL, because the Embedding API refuses to load there.

### ESM (modern build tooling / bundlers)

```html
<script type="module">
  import { TableauEventType } from 'https://public.tableau.com/javascripts/api/tableau.embedding.3.latest.min.js';
  import { bindTableau } from 'https://cdn.jsdelivr.net/npm/maidr/dist/tableau.mjs';

  const viz = document.getElementById('tableauViz');
  viz.addEventListener(TableauEventType.FirstInteractive, () => bindTableau(viz));
</script>
```

### npm

```bash
npm install maidr
```

```ts
import type { TableauAdapterOptions } from 'maidr/tableau';
import { bindTableau } from 'maidr/tableau';

const options: TableauAdapterOptions = { title: 'Regional sales' };

// `bindTableau` is async — it can only tell you whether any worksheet produced
// a navigable layer after the first read has finished. Top-level `await` is
// valid in an ES module, so no wrapping IIFE is needed.
const binding = await bindTableau(viz, options);
// later: binding?.dispose();
```

No `@tableau/*` package is required or installed. The adapter's Tableau types are its own structural interfaces, which is what keeps it version-independent — and what lets the same extraction code serve the [Dashboard Extensions binder](#dashboard-extension) unchanged. They describe only the members it reads, with one exception: the visual specification is mirrored whole, member for member, against the declarations shipped in `@tableau/embedding-api@3.12.1`, and each of those types names the file it was read from so it can be re-verified against the package rather than against prose.

## Supported Chart Types

`getVisualSpecificationAsync()` — the call that reports the mark type, the shelves and the encodings — is declared on **both** public `Worksheet` interfaces, Embedding and Extensions, and is implemented by the Embedding API's own `Worksheet` class. When the page has loaded a library build that has it, the adapter uses it and the mark type settles the chart type.

The adapter still **feature-detects** the call rather than assuming it, because the declaration describes the contract and not the host: the page loads whichever build of the Embedding library it chooses, and an older one predates the method. (A current library talking to an older Tableau Server can also have the method and be refused at runtime; that is caught and treated the same way.) When there is no specification, the chart type is read from the **shape of the summary data** instead.

Every column is first classified as a measure or a dimension:

| Column | Read as |
|---|---|
| `isReferenced: false` (a tooltip-only passenger) | dropped |
| `dataType` of `spatial` or `unknown` | dropped — nothing sonifiable |
| `SUM(Sales)`, `AVG(Profit)`, `CNTD(Order ID)`, … on a numeric type | **measure**, captioned `Sales`, `Profit`, `Order ID` |
| `YEAR(Order Date)`, `MONTH(Ship Date)`, `WEEKDAY(…)`, … | **dimension**, temporal |
| any other numeric column | **measure** |
| anything else | **dimension**, temporal when its type is a date |

The aggregation wrapper is matched by name, and Tableau documents `fieldName` as **not stable across languages** — a French workbook yields `SOMME(Ventes)`, which no wrapper list will match. That is why the numeric `dataType` is the backstop rather than the regex being the only test: such a column is still read as a measure, and the only thing that degrades is the caption, which keeps its wrapper. Nothing is ever assigned the wrong role because of a localized name.

With `D` the dimensions and `M` the measures, both in view order, the rungs are tried **in this order** — and the order is load-bearing:

| Condition | MAIDR trace | Data shape |
|---|---|---|
| No measure at all | **worksheet skipped**, with a warning | — |
| Two or more measures, and every dimension is a detail dimension (as many distinct values as there are rows) | **Scatter** (`point`) | flat points, `x` = first measure, `y` = second, `z` = third when present |
| No dimension at all | **worksheet skipped**, with a warning — a single aggregate has nothing to navigate | — |
| The first dimension is temporal | **Line** (`line`) | nested series, one per group; a missing sample is a `null` gap, never a zero |
| One dimension | **Bar** (`bar`) | flat points, one per row, in [the order the axis draws them](#the-order-of-the-bars) |
| Two or more dimensions | **Dodged bar** (`dodged_bar`) | nested segments, grouped by the second dimension |

The scatter rung is tested **before** the "no dimension" skip on purpose. A worksheet with a continuous field on an axis — an unaggregated `Discount`, or a `Sales (bin)` field — has that field classified as a second *measure*, because every numeric column goes to the measure rung above. Such a worksheet reaches the ladder with no dimensions at all, where "every dimension is a detail dimension" is vacuously true, and numeric-x-against-numeric-y is exactly what it is. Tested the other way round, a perfectly readable view would vanish from the figure.

For the same reason the line rung asks only whether the first dimension is *temporal*: a continuous numeric field never arrives as a dimension, so a date-part wrapper such as `YEAR(Order Date)` is the only dimension that can be numeric, and it is already temporal.

A third and further dimension is ignored, with one warning naming them. Grouping always uses the second dimension.

When a visual specification *is* available, the mark type outranks the ladder above: `bar` reads as a bar or dodged bar, `line` as a line, `area` as an area, `pie` as a pie, `square`/`heatmap` as a heatmap when the grid is complete, and `circle`/`shape` as a scatter when there are two measures to put on the axes. Those are eight of the thirteen mark types Tableau declares; the other five are refused — see [Box plots, histograms, gantt charts, treemaps and choropleths](#box-plots-histograms-gantt-charts-treemaps-and-choropleths). A mark type from a later Tableau than this list knows about falls through to the ladder rather than being guessed at.

**A scatter's legend.** A scatter is always one `point` layer, its points in row order. When the active marks card has a dimension on Color — or, with none there, on Shape — that dimension is each point's category: the point carries the cell's text as `zGroup`, and the layer names the field in `scatterGroups.label`. From that MAIDR offers the whole cloud and a view of each category, each with a sound of its own, and reports a point by its index in the layer whichever view the reader is in, so mark selection addresses the same mark as before. A third measure is still each point's numeric `z`, named on the `z` axis, beside the category. Three limits, all deliberate:

- The category is the field's *value*, never its paint: the palette is not read, and a measure on Color adds no category.
- Tableau reports no legend order — a manual sort leaves no trace in the summary data — so no `scatterGroups.levels` are emitted and the categories read in view order.
- Without a visual specification nothing says which dimension is on Color: a legend field and a Detail field look the same in the summary data, so the points carry no category. Name the dimension with `overrides[name].z` to declare it. A row whose legend cell is empty gets no `zGroup` rather than a made-up one.

A dual-axis worksheet reports one marks card per measure. Only the active card is read, and a warning names how many there were: nothing in the API says which axis a card belongs to, or which summary-data column came from it, so merging them into one figure would be invention.

### The order of the bars

MAIDR starts at the leftmost bar and <kbd>→</kbd> moves right; on a layer declared `orientation: 'horz'` it starts at the bottom bar and <kbd>↑</kbd> moves up. A heatmap starts at its bottom row. Tableau's summary rows come in none of these orders reliably, and no member of the API reports an axis's order, so the adapter works it out from the rows and the shelves. Tableau does not document the row order. This is what about 170 Tableau Public workbooks returned on 2 January 2027, for every mark except lines and areas:

- The **last** field on Columns or Rows is listed backwards: the rightmost bar first, the bottom bar first.
- A field **before** the last splits the view into panes, and panes are listed as they are read: left to right, top to bottom.
- A dimension on Color or Detail groups the marks before the axis orders them, so the adapter compares only rows that agree on every such field. That also puts a category in its place when the first color of a stack has no mark in it.

The segments of a stack, colored by a field on neither shelf, are listed from the baseline up and keep that order.

The order of the rows is kept as it is where that rule has nothing to say:

- for a line or an area, whose points are already listed along it;
- for a view that mixes lines or areas with other marks, such as bars and a line on a dual axis. Each part is listed in its own direction, and nothing says which comes first;
- for a pie, whose slices are on no shelf;
- for a category on Rows of a layer not declared `'horz'`;
- when the library on the page reports no visual specification.

Sometimes the rows leave the order open. In a bar chart with one highlighted bar, for example, a dimension on Color puts that bar in a group of its own, and nothing says where it stands among the others. MAIDR then warns in the console, naming the worksheet and the field. Give the order yourself with `xOrder`, for this or for any view in the list above, with the values written as the worksheet shows them:

```js
overrides: {
  'Listings': {
    orientation: 'horz',
    xOrder: ['Entire home', 'Private room', 'Hotel room', 'Shared room'],
  },
},
```

The list runs left to right, or top to bottom on a horizontal bar layer. A value the view does not have is ignored, so a filter can remove one. A value the list leaves out comes after the listed ones.

### Precision-recall curve [experimental]

Tableau has no precision-recall mark. A classifier's curve is a `line` card with the recall, a continuous field, on Columns and the precision on Rows. Without help that view is misread: every numeric column is classified as a measure, so the line has no category, the `line` mark cannot be built and the ladder reads a point cloud, or, with a dimension on the card, a line along that dimension.

So before the chart type is decided, a worksheet is read as a `pr_curve` layer when the visual specification says all of this:

- the active card draws `line` marks;
- Columns holds exactly one field named `Recall` and Rows exactly one named `Precision`, case and an aggregation wrapper such as `AVG(…)` aside;
- two summary measures carry those names, and every row's recall and precision is a number from 0 to 1. An `overrides[name].axes` caption that names an axis anything else keeps the ordinary reading.

Anything else keeps its reading: rates in percent, the axes the other way round, a second field on a shelf, other marks, or no visual specification at all, where nothing says the marks are a line. `overrides[name].traceType` outranks it, as it outranks every reading.

- **One curve per line.** Tableau draws one line per value of the dimensions on the card, except a dimension on Path, which orders a line rather than splitting it. One such dimension names the curves; with two or more the worksheet keeps its ordinary reading.
- **Every row is a point**, in view order, so two thresholds that reach the same recall are both kept. Aggregating the precision (`AVG`, `SUM`) merges the rows Tableau merged; a sum above 1 keeps the ordinary reading.
- **Thresholds.** A measure named `Threshold`, `Thresholds` or `Cutoff`, on Path, Detail or Tooltip, is carried on each point.
- **Highlighting** selects the mark by the dimensions of its row. A curve with no dimension at all (the recall and precision alone) has nothing to address a mark by, so it is read and announced but not highlighted.

### What the adapter refuses to guess

Three readings are reachable only by declaring them (see [When The Heuristics Are Wrong](#when-the-heuristics-are-wrong)), and each refusal has a reason worth knowing:

- **Stacked versus side-by-side bars is not something the API reports.** Tableau's summary data gives each segment's own value in both layouts; nothing in the numbers says whether they were drawn on top of one another or beside one another, and no property anywhere in the public contract reports Tableau's *Stack Marks* setting. The visual specification does carry the shelves and the encodings, so the layout is not entirely unevidenced — but inferring it from where a field sits would be a claim about Tableau's authoring habits, not a reading of a declared fact, and the adapter does not make it. `dodged_bar` is the default because it announces each group's own value and never claims a total the view may not have drawn. MAIDR's segmented trace appends its synthetic *Total* summary row either way, so the totals are still there for a stacked view — they are simply not asserted as the drawing.

  The marks card's *Color* encoding does not settle it either, because Tableau's own *Analysis → Stack Marks* menu is a counterexample: take a `bar` card with a dimension on *Color* and on neither shelf, then switch *Stack Marks* from *Automatic* to *Off*. The view goes from stacked bars to overlapping ones, and the visual specification before and after is identical — the same `primitiveType`, the same `encodings`, the same `rowFields` and `columnFields`. Any rule over those members gives both views the same answer, so at least one of them would be announced wrongly. This was re-checked against the latest declarations published at the time of writing, `@tableau/embedding-api@3.16.1` and `@tableau/extensions-api-types@1.17.0`: `VisualSpecification`, `MarksSpecification` and `Encoding` are unchanged from 3.12.1, and nothing anywhere in either contract names stacking. **`overrides[name].traceType` is the only way to say a view is stacked** (`'stacked_bar'`) or normalized (`'stacked_normalized_bar'`), and it applies equally to both binders.
- **A heatmap is never inferred.** Two dimensions and one measure is *equally* the signature of a highlight table and of a grouped bar chart. Reading it as a dodged bar announces exactly the same numbers, needs no complete grid, and does not silently reverse the y axis the way a heatmap layer does.
- **Check the order of the segments after sorting a stacked view.** The adapter takes the segments in the order their field's values first appear in Tableau's summary rows. MAIDR treats the first series as the bottom of a vertical stack or the left of a horizontal stack. To check a view, follow one bar from that end, read the series names from its tooltips, and compare them with keyboard navigation in MAIDR: <kbd>↑</kbd> on a vertical stack, <kbd>→</kbd> on a horizontal one. A horizontal worksheet also needs `overrides[name].orientation: 'horz'`; without it MAIDR reads the bars as vertical, and <kbd>→</kbd> moves between bars instead of along one. Repeat after changing the sort of the field on Color.

  For a reproducible horizontal example, open Andy Kriebel's [18 Ways to Visualize Bar Charts](https://public.tableau.com/views/18WaystoVisualizeBarCharts/BarCharts) and find the **West** bar on **STACKED BAR CHART**. Its tooltips read **2022, 2021, 2020, 2019** from left to right. The worksheet's summary rows return the same four years in first-appearance order. This verifies that worksheet's published sort. Check your own worksheet after sorting it.

- **Normalized and 100%-stacked readings are never inferred**, for the same reason as the stacking above.

### Box plots, histograms, gantt charts, treemaps and choropleths

None of these are ever *inferred as themselves*, and the reasons are real: Tableau's summary data for a box plot is the disaggregated marks, not the quartiles, and a quartile MAIDR computed itself is not the quartile Tableau drew; a gantt needs a start and an end, which the summary reports as a duration measure; a choropleth needs centroid latitude/longitude and a neighbour list the API does not expose. Nothing in a table of numbers says which of these the author drew.

What happens instead splits two ways, and the split is by mark type rather than by API surface:

- **Refused outright**, with a warning and no layer, when the visual specification says the marks are `gantt-bar`, `text`, `map`, `polygon` or `viz-extension`. So a gantt chart and a choropleth are skipped rather than mis-announced, on the embedding surface as much as the extensions one.
- **Read as something else**, because the mark type is one MAIDR does support and the primitive alone cannot separate the two uses. A treemap draws `square` marks, which read as a heatmap on a complete grid and otherwise fall to the ladder; a histogram draws `bar` marks, which read as a bar chart; a box plot draws `circle` marks, which read as a scatter when there are two measures and otherwise fall to the ladder, where its disaggregated marks become one bar per underlying record with the category label repeated. These readings are produced **without a warning**, because nothing detectable went wrong. The reading will be wrong, and MAIDR has no way to know it.

When the host's library build has no `getVisualSpecificationAsync` at all, the first group loses its refusal too and every one of these views falls to the ladder unwarned.

**The remedy is to name the worksheet.** Set `overrides['<worksheet>'].skip = true` to leave a distribution or a geographic view out of the figure, or `overrides['<worksheet>'].traceType` to declare what it really is — see [When The Heuristics Are Wrong](#when-the-heuristics-are-wrong).

A worksheet that yields no layer contributes **no subplot**, so a skipped worksheet never shifts the numbering of the ones that survive. If *every* worksheet is skipped, `bindTableau` warns once, mounts nothing, and resolves to `null`, leaving the page exactly as it was.

## When The Heuristics Are Wrong

Everything above can be overridden per worksheet, by name, through the options object. There is one configuration channel and it is plain JavaScript — the Embedding API exposes no settings store, and a second channel before a second host exists would be an abstraction with one caller.

```js
maidrTableau.bindTableau(viz, {
  title: 'Regional performance',
  worksheets: ['Sales by Region', 'Trend'],   // include-list, honoured in this order
  overrides: {
    'Sales by Region': {
      traceType: 'stacked_bar',               // the data cannot reveal this — say so
      x: 'Region',                            // Column.fieldName, or fieldId
      y: 'SUM(Sales)',
      z: 'Segment',
      orientation: 'horz',                    // 'horz' or 'vert' — the summary
                                              // data cannot reveal which
      // A horizontal bar puts the magnitude on x and the category on y, and an
      // explicit caption names the axis as the layer emits it.
      axes: { x: 'Sales (USD)', y: 'Region', z: 'Customer segment' },
    },
    'Trend': { title: 'Sales over time' },
    'Scratch sheet': { skip: true },
  },
});
```

Three rules govern how an override is honoured:

- **Precedence.** `overrides[name].traceType` outranks the visual specification, which outranks the heuristic ladder.
- **A name that resolves to nothing degrades rather than throws.** `x` / `y` / `z` are matched against `Column.fieldName` first and `Column.fieldId` second. An unmatched name logs one warning that lists the columns the worksheet actually has, and the heuristic pick is used instead.
- **An override that cannot be honoured degrades too.** `traceType: 'heat'` on a worksheet whose grid is incomplete falls back to the ladder's answer and warns. A truthful smaller reading, never a confident wrong one.

Two things the summary data never reveals, and which therefore have no default:

- **`orientation`** — `'horz'` or `'vert'`, the grammar's own values rather than the words they abbreviate. Read only by the bar family; a line, scatter, heatmap or pie layer ignores it. Nothing in the summary data says whether Tableau drew the bars horizontally, so the field is emitted only when you set it. Setting `'horz'` transposes the payload the adapter builds — magnitude on `x`, category on `y`, which is what MAIDR's bar model reads for an oriented layer — and swaps the default axis captions with it, so an explicit `axes` caption still names the axis it is written for. A value outside those two strings is not the same as leaving it unset: the model compares it against `'vert'` and treats anything else as horizontal, so the payload and the flag disagree and every bar sonifies as a non-number.
- **`stepDirection`** — likewise for a step chart's convention: `'hv'`, `'vh'` or `'mid'`.

### Clustered heatmap

Name a heatmap's clusters with `xClusters` and `yClusters` on the worksheet's override:

```js
overrides: {
  'Gene expression': {
    traceType: 'heat',
    x: 'Sample',
    z: 'Gene',
    xClusters: { s1: 'Control', s2: 'Control', s3: 'Treated' },
    yClusters: { BRCA1: 'Repair', TP53: 'Repair', MYC: 'Growth' },
  },
}
```

Each is an object from label to cluster name, or a list with one name per column (left to right) or per row (top to bottom), with `null` for one in no cluster. MAIDR then reads each cell with its clusters, and the rotor can jump from one cluster to the next.

A cluster dimension placed on a shelf beside the labels is not read as clusters. With such a view, set `x` and `z` to the two dimensions that label the columns and rows, as above, and name the clusters here.

## Refresh and Filters

The binder listens on the `<tableau-viz>` element, which is an ordinary DOM `EventTarget` (the Tableau payload arrives in `event.detail`):

| Event | String | Why it matters |
|---|---|---|
| `FirstInteractive` | `firstinteractive` | the gate — nothing is readable before it |
| `FilterChanged` | `filterchanged` | quick filters and dashboard actions change the rows |
| `ParameterChanged` | `parameterchanged` | a parameter control can reshape the whole view |
| `SummaryDataChanged` | `summarydatachanged` | a data source refresh or extract update |
| `TabSwitched` | `tabswitched` | the active sheet changed, so which worksheets exist changed too |
| `MarkSelectionChanged` | `markselectionchanged` | a user clicked a mark — MAIDR's cursor follows it (see [Following a click](#following-a-click)); the adapter's own selections arrive as the same event and are ignored |

The four change events funnel into a single **trailing-debounced** re-read, 250 ms after the last one, because one dashboard filter fires several events across several worksheets and only one re-read is wanted. Each re-read re-discovers the worksheets from the active sheet (`tabswitched` arrives on the same path and can change which sheet they come from), clears the mark selection first so MAIDR's own selection cannot bias the data that comes back, then re-reads every bound worksheet through the same one-reader-at-a-time chain and rebuilds the figure. A refresh that throws is logged and **leaves the previous figure mounted** — a stale but correct figure beats a dead one.

**By default the refresh is not applied while the reader is inside the chart.** It is stored and picked up on the next focus-in, which is far less disruptive than rebuilding the figure under someone who is mid-navigation, and it means an idle dashboard on an auto-refreshing extract never interrupts anyone. Pass `live: true` to opt into in-place updating with cursor preservation instead:

```js
maidrTableau.bindTableau(viz, { live: true });
```

The figure's id is captured once at bind time and reused across every refresh, so the same MAIDR instance is updated rather than replaced.

## Dashboard Extension

`bindTableauExtension()` runs MAIDR as a zone *of* a Tableau dashboard rather than beside an embedded one. Use it when you author the dashboard but do not control the page it is shown on — Tableau Desktop, Tableau Server and Tableau Cloud dashboards viewed in Tableau itself. Everything after discovery is the same code `bindTableau` runs: the same reads, the same chart-type decisions, the same overrides, the same mark-selection bridge.

> **Experimental.** A browser keeps the extension reachable and its keys to itself, and that is tested. Whether a *Tableau dashboard* and a *screen reader* do is not — see [below](#what-is-and-is-not-known-about-reaching-it) before relying on it for readers who depend on it. The [Embedding binder](#quick-start) has no such open question.

### Adding it to a dashboard

1. Download [`maidr.trex`](examples/tableau-extension/maidr.trex).
2. In a dashboard, drag an **Extension** object from the *Objects* pane, choose **Access Local Extensions**, and pick the file.
3. Allow it **full data** when Tableau asks. The extension reads each worksheet's summary data, which the Extensions API returns only to an extension that declares it.
4. Optionally, open the zone's **Configure** menu to set [options](#configuring-it).

The manifest points at `https://maidr.ai/examples/tableau-extension/index.html`, which is rebuilt with every release, so the extension follows the latest MAIDR. It needs Extensions API 1.10 or later — the release that added the paged summary-data reader — and uses a worksheet's visual specification when the Tableau version has it (Extensions API 1.11 and Tableau 2024.1), falling back to the summary data's shape otherwise, exactly as [Supported Chart Types](#supported-chart-types) describes.

**Tableau Server and Tableau Cloud** run a network-enabled extension only after a site administrator adds its URL to the site's safe list, with full data access allowed. That is a per-site decision this adapter cannot make for you.

**Hosting it yourself.** Copy `examples/tableau-extension/` to your own origin, serve `dist/maidr.js` and `dist/tableau.js` beside it (the pages load them from `../../dist/`), and change the manifest's `<url>`. Tableau requires `https`, except for `http://localhost` while you develop. The pages load the Extensions API library, `tableau.extensions.1.latest.min.js`, pinned to 1.17.0 from Tableau's `extensions-api` repository through jsDelivr; vendor it instead if the site's policy wants every script on one origin.

### Configuring it

The options are the same [`TableauAdapterOptions`](#tableauadapteroptions) `bindTableau` takes, stored as JSON in the extension's workbook settings under the key `maidr` — so an author configures them once and every viewer of the workbook gets them. Settings belong to the extension *instance*, so two MAIDR zones on one dashboard are configured independently.

The **Configure** menu opens a dialog with one labelled editor for that JSON. It checks what was typed with the same parser the extension uses, `parseTableauSettings`, before anything is saved: invalid JSON, an unknown option, a misspelt override field, a trace type MAIDR does not have and an orientation other than `'horz'` or `'vert'` are all refused with a message naming the option, shown beside the editor and announced. A setting that is somehow saved invalid anyway — written by another tool, say — is not guessed at either: the extension warns in the console and uses its defaults.

```json
{
  "title": "Regional performance",
  "worksheets": ["Sales by Region", "Trend"],
  "overrides": {
    "Sales by Region": { "traceType": "stacked_bar" },
    "Scratch sheet": { "skip": true }
  }
}
```

Saving rebuilds the figure from the new options at once.

### What differs from the Embedding binder

- **Where the worksheets come from.** `tableau.extensions.dashboardContent.dashboard`: every worksheet on the dashboard, laid out by the dashboard's own geometry exactly as [Dashboard Layout](#dashboard-layout) describes. MAIDR's own zone is an `extension` object and is left out like any other furniture. A viz extension (`worksheetContent`) is refused with a warning.
- **What triggers a re-read.** `filter-changed` and `summary-data-changed` on each worksheet, `parameter-changed` on each parameter, and `dashboard-layout-changed` on the dashboard. There is no tab switch: an extension lives on one dashboard. An Extensions library too old to know one of these events costs that one kind of re-read, with a console warning, not the figure.
- **Tearing down.** Every listener is removed through the unregister function the Extensions API returned for it, parameters that arrive after `dispose()` included.
- **Leaving the figure.** Focus leaving the extension's document for the dashboard is what "into the viz" means here, and the selection clear waits for a click's selection to arrive, as [Following a click](#following-a-click) describes.

### What is and is not known about reaching it

A dashboard holds every extension in an `<iframe>`, and a reader has to be able to get into it, use it, and get out again with the keyboard alone. `e2e_tests/specs/tableauExtension.spec.ts` drives the built extension inside an iframe placed between two focusable controls, and establishes in a real browser that:

- the frame is in the page's sequential focus order, and **Tab from the content before it lands on MAIDR's entry point**;
- the arrow keys are **handled inside the frame and never reach the page** around it;
- MAIDR's announcements update a **live region inside the frame**;
- the cursor is mirrored into the worksheet as a mark selection;
- **focus is not trapped**: Tab carries on out of the frame to the content after it.

What it cannot establish is Tableau's half, because the dashboard there is a stand-in. These are open, and tracked in [#934](https://github.com/xability/maidr/issues/934):

- whether a Tableau dashboard puts its extension zones in its own tab order, and where in the reading order relative to the worksheets they describe;
- whether Tableau's own key handlers see a key before the zone does;
- whether NVDA, JAWS and VoiceOver announce a live region inside the zone while reading the dashboard;

on Tableau Desktop, Server web, Cloud and Public alike. The Extensions API offers no way to request focus, so none of these can be worked around from inside the extension. Until they are answered, treat the extension as experimental and prefer the Embedding binder where you control the page.

## API Reference

### `bindTableau(viz, options?)`

Mounts MAIDR beside a `<tableau-viz>` element. Call it after the viz has fired `firstinteractive`.

| Parameter | Type | Description |
|---|---|---|
| `viz` | `TableauViz` | The live `<tableau-viz>` element (`document.getElementById(...)`, or `event.target` in a `firstinteractive` handler). |
| `options` | `TableauAdapterOptions?` | Everything below. |

**Returns `Promise<TableauBinding | null>` — `await` it.** The call is asynchronous by necessity: whether any worksheet yields a navigable layer is only knowable once the first read has finished. It resolves to **`null`** when no worksheet produced a layer, in which case the page is left exactly as it was found and there is nothing to tab to. Null-check the **awaited** value, never the call itself: a promise is always truthy, so `bindTableau(viz)?.dispose()` neither short-circuits nor works — it throws `TypeError: binding.dispose is not a function`.

The resolved handle carries three members:

| Member | Type | Description |
|---|---|---|
| `maidr` | `Maidr` | Getter for the MAIDR data currently mounted, including the `onNavigate` callback. A getter rather than a snapshot, because every successful refresh replaces the object wholesale. |
| `refresh` | `() => Promise<void>` | Re-read every bound worksheet and re-render, on demand. Never rejects: a read failure is logged and the previously mounted figure is left in place. Calls are serialized behind any refresh already running. |
| `dispose` | `() => void` | Unregisters every listener, cancels the pending debounce, clears each bound worksheet's mark selection, unmounts the React root and removes the wrapper element. The `<tableau-viz>` element is left exactly as it was found. |

### `TableauAdapterOptions`

| Option | Type | Description |
|---|---|---|
| `id` | `string?` | Stable figure id, kept across refreshes. Defaults to `maidr-tableau-<n>`. |
| `title` | `string?` | Figure title announced for the whole view. |
| `live` | `boolean?` | Apply refreshes in place while the reader is inside the chart. Default `false` — see [Refresh and Filters](#refresh-and-filters). |
| `worksheets` | `string[]?` | Worksheet names to include, honoured in the order written. Default: every worksheet of the active sheet. |
| `layout` | `'grid' \| 'column'?` | How a dashboard's worksheets are arranged into subplots. Default `'grid'`: follow the dashboard's own geometry when it is readable and unambiguous, and fall back to one worksheet per row otherwise. `'column'` always uses the column. See [Dashboard Layout](#dashboard-layout). |
| `overrides` | `Record<string, TableauWorksheetOverride>?` | Per-worksheet configuration, keyed by worksheet name. |
| `anchorLabel` | `string?` | Text on the keyboard entry point rendered beside the viz. Defaults to `Accessible chart view — press Enter, then use arrow keys`. Style it with the `[data-maidr-tableau-anchor]` attribute selector. |

Every field is JSON-serializable by design, so the same object is what the [dashboard extension](#dashboard-extension) saves with the workbook and parses back.

### `TableauWorksheetOverride`

| Option | Type | Description |
|---|---|---|
| `skip` | `boolean?` | Leave this worksheet out of the figure entirely. |
| `traceType` | `TraceType?` | Force the reading. Outranks both the visual specification and the ladder; falls back with a warning if it cannot be honoured. |
| `title` | `string?` | Layer title. Defaults to the worksheet name. |
| `x` | `string?` | `Column.fieldName` (or `fieldId`) to use as the category / x axis. |
| `y` | `string?` | The measure to use as the value. |
| `z` | `string?` | The dimension to group series by. On a scatter, the dimension that is each point's category (its legend). |
| `xOrder` | `string[]?` | The category's values in the order they are drawn: left to right, or top to bottom on a horizontal bar layer. Outranks the order read from the rows. See [The order of the bars](#the-order-of-the-bars). |
| `orientation` | `Orientation?` — `'horz'` or `'vert'` | Emitted only when set — the summary data does not reveal it. Read only by the bar family. Any other string is treated as horizontal by the model, not ignored. |
| `stepDirection` | `StepDirection?` — `'hv'`, `'vh'` or `'mid'` | Emitted only when set, for a step reading. |
| `axes` | `{ x?: string; y?: string; z?: string }?` | Axis labels. Default to the resolved columns' captions — swapped along with the payload on a horizontal bar layer. An explicit caption always wins, and names the axis as the layer emits it. |
| `xClusters`, `yClusters` | `HeatmapClusters?` | The cluster of each column and row, read only by a heatmap. See [Clustered heatmap](#clustered-heatmap). |

### `bindTableauExtension(options?)`

Runs MAIDR as a dashboard extension. Call it from the extension's page, after the Extensions library has loaded; it calls `initializeAsync` itself.

| Option | Type | Description |
|---|---|---|
| `container` | `HTMLElement?` | Where the figure is appended. Defaults to `document.body`. |
| `configureUrl` | `string?` | The configuration dialog's URL, relative to the page. When set, the zone's **Configure** menu opens it. |
| `settingsKey` | `string?` | The settings key the options are saved under. Defaults to `'maidr'`. |
| `defaults` | `TableauAdapterOptions?` | Options that apply when the saved settings leave them out. The saved settings win key by key. |
| `extensions` | `TableauExtensions?` | The Extensions API. Defaults to `window.tableau.extensions`. |

**Returns `Promise<TableauExtensionBinding | null>`.** `null` when there is no Extensions API on the page, initialization failed, or the extension is not in a dashboard. Otherwise a handle with:

| Member | Type | Description |
|---|---|---|
| `binding` | `TableauBinding \| null` | The figure currently mounted — the same handle `bindTableau` returns — or `null` when the current options leave nothing to mount. Replaced whenever the saved settings change. |
| `options` | `TableauAdapterOptions` | The options the current figure was built from: `defaults`, then the saved settings. |
| `configure` | `() => Promise<void>` | Open the configuration dialog. |
| `dispose` | `() => void` | Remove every listener and the figure. |

### `configureTableauExtension(options?)`

Renders the configuration dialog. Call it from the page at `configureUrl`. Takes `container`, `settingsKey` and `extensions`, with the same defaults as above; the `settingsKey` must match the extension's. Resolves to `false` when there is no Extensions API or the dialog would not initialize.

### `parseTableauSettings(raw)`

Reads a saved setting: `{ options }` for a valid one — a missing or blank setting is `{ options: {} }` — or `{ error }` with a message naming what is wrong. Exported so a page or a build step can check a setting the way the extension and its dialog do.

### `extractTableau(snapshots, options?)`

The pure half of the adapter: it takes the worksheet snapshots the reader produced and returns a `TableauExtraction` — `{ maidr, selection }`, the MAIDR schema plus a `SelectionIndex` mapping every navigable position back to the Tableau selection criteria that address it (`cells` for grid positions, `points` for point clouds, and `worksheets` for which worksheet each layer id came from). Synchronous: no DOM, no React, no `await`. The returned `maidr` carries no `onNavigate` — the binder attaches that. Exported for tooling and tests; a page that just wants an accessible chart wants `bindTableau`.

### Type exports

```ts
import type {
  SelectionIndex,
  TableauAdapterOptions,
  TableauBinding,
  TableauColumn,
  TableauDataType,
  TableauExtensionBinding,
  TableauExtensionDialogOptions,
  TableauExtensionOptions,
  TableauExtensions,
  TableauExtraction,
  TableauSelectionCriteria,
  TableauSettingsResult,
  TableauViz,
  TableauWorksheet,
  TableauWorksheetOverride,
  WorksheetSnapshot,
} from 'maidr/tableau';
```

These are **minimal structural types** describing only the subset of the Tableau API the adapter actually reads. Nothing here depends on a `@tableau/*` package.

## Keyboard Controls

Once the figure is focused, the standard MAIDR shortcuts apply:

| Function | Key (Windows) | Key (Mac) |
|----------|--------------|-----------|
| Move between data points | Arrow keys | Arrow keys |
| Go to extremes | Ctrl + Arrow | Cmd + Arrow |
| Leave a worksheet for the dashboard's worksheets | Escape (or Backspace) | Escape (or Delete) |
| Move between those worksheets | Arrow keys: Up / Down between rows, Left / Right along a row (column layout: Up / Down only) | Arrow keys: Up / Down between rows, Left / Right along a row (column layout: Up / Down only) |
| Open the selected worksheet | Enter | Enter |
| Toggle Sonification | S | S |
| Toggle Braille Mode | B | B |
| Toggle Text Mode | T | T |
| Toggle Review Mode | R | R |
| Auto-play | Ctrl + Shift + Arrow | Cmd + Shift + Arrow |
| Stop Auto-play | Ctrl | Cmd |

Two notes specific to this adapter:

- **Which arrows move between worksheets depends on the dashboard.** In the geometry-aware grid, Up and Down move between the dashboard's rows and Left and Right move along one — in the direction the dashboard is laid out, since its bottom row is the figure's row 0. In the column fallback there is one worksheet per row, the first on top: Down moves to the next worksheet, and Left and Right are always out of bounds. See [Dashboard Layout](#dashboard-layout).
- **<kbd>Page Up</kbd> and <kbd>Page Down</kbd> do nothing here.** Those keys switch between *layers* of one subplot, and a Tableau worksheet always produces exactly one layer. There is nothing for them to switch to.

For the full list, see the [Keyboard Controls](CONTROLS.md) reference.

## Limitations

Stated plainly, because every one of these is a place where a plausible-looking feature would have had to be guessed:

- **No highlight overlay.** The marks are inside a cross-origin iframe. The only visual feedback is Tableau's own mark selection, described under [How It Works](#how-it-works).
- **A click is followed only when it names one position.** A mark carries no stable id, so the position is reconstructed from the mark's field values; a mark two positions share, or a multi-mark selection spanning several, moves nothing. The API also gives no way to tell a programmatic selection from a user's, so the adapter's own selections are recognised by what they selected — which means a click on the very mark MAIDR is on is read as an echo. See [Following a click](#following-a-click).
- **Stacked and side-by-side bars are not told apart**, and neither are normalized ones. No property in Tableau's public contract reports the *Stack Marks* setting, and the adapter will not infer the layout from where a field sits on the shelves. Set `overrides[name].traceType` to say which it is.
- **Box plots, histograms and treemaps are never inferred as themselves, and are not skipped either.** Their mark primitives — `circle`, `bar`, `square` — are the same ones a scatter, a bar chart and a heatmap are drawn with, so the mark type cannot separate them and they are announced as those instead, with no warning. (Gantt charts and choropleths *are* skipped: `gantt-bar` and `map` are theirs alone.) Exclude a view by name with `overrides['<worksheet>'].skip`, or declare what it is with `overrides['<worksheet>'].traceType`. See [Supported Chart Types](#supported-chart-types).
- **A dual-axis worksheet is read as one of its axes.** Tableau reports a marks card per measure but nothing that says which axis a card belongs to, whether the axes are synchronized, or which summary-data column came from which card. The active card is read and the others are named in a warning.
- **Story sheets are skipped.** The Embedding API has a listed known issue: a worksheet inside a story throws *operation not allowed on non-active sheet*.
- **A dashboard layout is followed only when it is unambiguous.** The grid is built from `dashboard.objects`' positions and sizes; a floating or hidden worksheet, a staircase, an overlap inside a row, or an embedding library that reports no geometry all fall the *whole* figure back to one worksheet per row, in the order the worksheets were added — the order Tableau documents a screen reader as narrating them. The full list is under [Dashboard Layout](#dashboard-layout).
- **Summary data only.** Underlying data (`getUnderlyingTableDataReaderAsync`) is gated to Explorer and Creator roles and would fail silently for Viewer-role users, so it is never requested.
- **Nothing is written back into the workbook.** No annotations, no filters, no parameter changes; the only write is the mark selection, and that is cleared when focus leaves MAIDR's block, before every re-read, and on `dispose()` — see [How It Works](#how-it-works).
- **Authentication is the host page's job.** Tableau Public needs none. Tableau Cloud and Tableau Server do: a connected-app JWT must be minted **by your server** — the connected-app secret must never reach the browser — and handed to the component through the `token` attribute or `viz.token` before you bind. The adapter neither mints, refreshes, nor inspects a token.
- **The dashboard extension's screen-reader reach is not yet established.** A browser puts it in the tab order and keeps its keys to itself; whether Tableau's dashboards and NVDA, JAWS and VoiceOver do the same is untested. See [What is and is not known about reaching it](#what-is-and-is-not-known-about-reaching-it).

A runnable page is at [tableau-bar.html](examples/tableau-bar.html); remember that it must be served over `http(s)` and needs a live connection to Tableau Public.

## API Documentation

For the complete TypeScript API reference, see the [API Documentation](api/index.html).
