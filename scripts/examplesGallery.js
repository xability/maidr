/**
 * The examples gallery on `examples.html`, derived from `examples/`.
 *
 * It used to be a hand-written list of `loadHTML(...)` calls inside
 * `scripts/build-site.js`. That list named 88 pages while the directory held
 * 199, so 127 examples — most of the chart types added since — shipped with the
 * site and were reachable from nothing on it. A page nobody can open documents
 * nothing, and the drift was silent: adding an example never touched the list.
 *
 * So the list is read off the directory instead. Adding `examples/foo.html` now
 * adds a gallery entry, and the only way to keep a page out is to name it in
 * {@link EXCLUDED_EXAMPLES} with a reason.
 * `test/scripts/examplesGallery.esm-test.ts` fails if any page is in neither.
 *
 * Plain JS with hand-written declarations beside it, the same arrangement as
 * `scripts/testArgs.js` — `scripts/build-site.js` is run directly by node, and
 * `tsconfig.json` sets `allowJs: false`, so a `.ts` module could not be
 * imported there and a `.js` one cannot be typed without the `.d.ts`.
 */

import fs from 'node:fs';
import path from 'node:path';

/**
 * Pages under `examples/` that are deliberately not gallery entries.
 *
 * Every exclusion is written down rather than filtered out by a pattern,
 * because a pattern quietly widens: the point of generating the list is that a
 * page cannot go missing by accident, and a silent skip puts that back.
 */
export const EXCLUDED_EXAMPLES = [
  {
    page: 'react-app/index.html',
    reason:
      'Vite entry point, not a page. It loads ./main.tsx and renders nothing '
      + 'until bundled; `npm run build:react-example` emits the runnable page at '
      + 'examples/react/index.html, which the React group links.',
  },
  {
    page: 'recharts/index.html',
    reason:
      'Vite entry point, not a page. `npm run build:recharts-example` bundles it '
      + 'into a single file that build-site.js copies over this path in _site; the '
      + 'Recharts group links that build.',
  },
  {
    page: 'mui-x-charts/index.html',
    reason:
      'Vite entry point, not a page. `npm run build:mui-x-charts-example` bundles it '
      + 'into a single file that build-site.js copies over this path in _site; the '
      + 'MUI X Charts group links that build.',
  },
  {
    page: 'tableau-extension/configure.html',
    reason:
      'The Tableau extension\'s configuration dialog. Tableau opens it from the '
      + 'extension\'s Configure menu; outside a dashboard it has no settings to edit.',
  },
  {
    page: 'tableau-extension/index.html',
    reason:
      'The page maidr.trex points a Tableau dashboard at. It reads the dashboard '
      + 'it is a zone of, so outside Tableau there is nothing for it to show; the '
      + 'Tableau Integration Guide explains how to add it to a dashboard.',
  },
  {
    page: 'excel-addin/taskpane.html',
    reason:
      'The task pane manifest.xml points Excel at. It reads the workbook it is '
      + 'opened beside, so outside Excel there is nothing for it to show; '
      + 'excel-taskpane.html, in the Excel group, simulates one.',
  },
  {
    page: 'victory/index.html',
    reason:
      'Vite entry point, not a page. `npm run build:victory-example` bundles it '
      + 'into a single file that build-site.js copies over this path in _site; the '
      + 'Victory group links that build.',
  },
  {
    page: 'nivo/index.html',
    reason:
      'Vite entry point, not a page. `npm run build:nivo-example` bundles it '
      + 'into a single file that build-site.js copies over this path in _site; the '
      + 'Nivo group links that build.',
  },
];

/**
 * Chart vocabulary shared by every integration, keyed by the filename stem
 * left after a group's prefix is stripped.
 *
 * One map rather than one per group: `plotly-bar.html`, `d3-bindbar.html`,
 * `anychart/bar.html` and `highcharts-bar.html` all want to read "Bar Chart",
 * and the old hand-written list said exactly that for each of them.
 */
export const CHART_TITLES = {
  'area': 'Area Chart',
  'bar': 'Bar Chart',
  'bar-diverging': 'Diverging Bar',
  'bar-dodged': 'Dodged Bar',
  'bar-stacked': 'Stacked Bar',
  'box': 'Box Plot',
  'boxen': 'Letter-Value Plot (boxen)',
  'boxplot': 'Box Plot',
  'bump': 'Bump Chart',
  'candlestick': 'Candlestick',
  'chord': 'Chord Diagram',
  'choropleth': 'Choropleth Map',
  'contour': 'Contour Plot',
  'diverging': 'Diverging Bar',
  'dodged': 'Dodged Bar',
  'dot': 'Dot Plot',
  'dotplot': 'Dot Plot',
  'dumbbell': 'Dumbbell Plot',
  'errorbar': 'Error Bars',
  'errorbar-grouped': 'Error Bars, grouped',
  'facet-bar': 'Faceted Bar Chart',
  'facets': 'Faceted Charts',
  'forest': 'Forest Plot',
  'funnel': 'Funnel Chart',
  'gantt': 'Gantt Chart',
  'gauge': 'Gauge',
  'grouped-bar': 'Grouped Bar',
  'heatmap': 'Heatmap',
  'hexbin': 'Hexbin Plot',
  'histogram': 'Histogram',
  'icicle': 'Icicle Chart',
  'line': 'Line Chart',
  'lollipop': 'Lollipop Chart',
  'manhattan': 'Manhattan Plot',
  'mosaic': 'Mosaic Plot',
  'multiline': 'Multi-Line Chart',
  'multipanel': 'Multi-Panel Figure',
  'network': 'Network Graph',
  'directed-graph': 'Directed Graph',
  'normalized': 'Normalized Bar',
  'parallel': 'Parallel Coordinates',
  'percentile-band': 'Percentile Band (Fan Chart)',
  'pie': 'Pie Chart',
  'pr-curve': 'Precision-Recall Curve',
  'pyramid': 'Population Pyramid',
  'radar': 'Radar Chart',
  'ridgeline': 'Ridgeline Plot',
  'roc': 'ROC Curve',
  'rug': 'Rug Plot',
  'sankey': 'Sankey Diagram',
  'scatter': 'Scatter Plot',
  'smooth': 'Smooth Curve',
  'stacked': 'Stacked Bar',
  'stacked-bar': 'Stacked Bar',
  'step': 'Step Plot',
  'subplots': 'Subplots',
  'sunburst': 'Sunburst Chart',
  'survival': 'Survival Curve',
  'treemap': 'Treemap',
  'violin': 'Violin Plot',
  'volcano': 'Volcano Plot',
  'waterfall': 'Waterfall Chart',
  'wordcloud': 'Word Cloud',
};

/**
 * Per-page titles, for the pages the shared vocabulary cannot name.
 *
 * Every title the hand-written gallery carried is here, so generating the list
 * did not cost the wording someone chose for it. A string is the link text, and
 * the iframe heading is the group's prefix plus that text; an object sets the
 * two independently, which is what the pages whose heading is not simply
 * "<integration> <link text>" need.
 */
export const TITLES = {
  // `area.html` declares `stacked_area`, not `area` -- the plain one is
  // `area-overlapping.html`. The deslugify fallback would label this page
  // "Area" and seat it directly beside "Area Overlapping", where the two
  // read as a chart and a variant of it rather than as the two distinct
  // trace types they are. Link text is the whole of what a screen reader
  // announces here, so it names the type the page actually declares.
  'area.html': 'Stacked Area Chart',
  'alluvial.html': 'Alluvial Diagram',
  // Hand-authored MAIDR JSON pages: titles carried over from the old list.
  'barplot.html': 'Barplot',
  'candlestick_multilayer.html': 'Candlestick multilayer',
  'dodged_barplot.html': 'Dodged Barplot',
  'facet_barplot.html': 'Faceted Bar plots',
  'heatmap.html': 'Heatmap',
  'clustered-heatmap.html': 'Clustered heatmap',
  'histogram.html': 'Histogram',
  'horizontal-boxplot.html': 'Horizontal box plot',
  'lineplot.html': 'Single Line plot',
  'multilayer_plot.html': 'Multi layered plot',
  'multiline_plot.html': 'Multi line plot',
  'multipanel.html': 'Multi panel plot',
  'scatter_plot.html': 'Scatter plot',
  'network-clusters.html': 'Network Graph with Clusters',
  'scatter-clusters.html': 'Scatter plot with clusters',
  'scatter-depth.html': 'Scatter plot with audible depth and groups',
  'smooth_plot.html': 'Smooth plot',
  'stacked_bar.html': 'Stacked Bar plot',
  'stepplot.html': 'Step plot (hypnogram)',
  'vertical-boxplot.html': 'Vertical box plot',
  'vertical-candlestick.html': 'Vertical candle stick plot',
  'violin.html': 'Violin plot',

  'live-candlestick.html': 'Live candlestick feed',
  'live-coinbase.html': 'Live Coinbase feed',
  'live-line.html': 'Live line feed',
  'multiline_plot_intersection.html': 'Multi line plot with intersecting lines',
  'webmcp.html': 'WebMCP: a bar chart for browser AI agents',

  // `examples/` holds seven charts twice, under a hyphenated and an
  // underscored filename, and the old gallery listed only one of each pair.
  // Both are reachable now, so both need a name of their own: two links
  // reading "Dodged Barplot" are indistinguishable to anyone who hears the
  // link text rather than seeing which file it points at.
  'boxplot-horizontal.html': 'Horizontal box plot, second example',
  'boxplot-vertical.html': 'Vertical box plot, second example',
  'dodged-barplot.html': 'Dodged Barplot, second example',
  'multi-lineplot.html': 'Multi line plot, second example',
  'multi-panel.html': 'Multi panel plot, second example',
  'smoothplot.html': 'Smooth plot, second example',
  'stacked-barplot.html': 'Stacked Bar plot, second example',

  // Integration pages whose heading is not "<integration> <link text>".
  'amcharts.html': {
    label: 'amCharts 5 Examples (Bar, Dodged, Stacked, Normalized, Line, Histogram, Heatmap)',
    heading: 'amCharts 5 Examples',
  },
  'google-charts.html': {
    label: 'Google Charts Examples (Bar, Line, Scatter, Stacked, Dodged, Candlestick)',
    heading: 'Google Charts Examples',
  },
  'observable-plain.html': {
    label: 'Plain page &mdash; bar, scatter, stacked bar, and a chart redrawn on demand',
    heading: 'Observable Plot on a plain page',
  },
  'observable-quarto.html': {
    label: 'Quarto OJS cells (bar, scatter, line, histogram, facets)',
    heading: 'Observable Plot in a Quarto document',
  },

  // Pages holding several charts, or one the shared vocabulary would name
  // wrongly. Each label follows the page's own heading.
  'amcharts-declared.html': 'Declared Traces (no SVG scraping)',
  'amcharts-floating-columns.html': 'Floating-Column Charts',
  'amcharts-flow.html': 'Flow and Network',
  'amcharts-marks.html': 'Pyramid, Dot Plot and Lollipop',
  'apexcharts-bar-horizontal.html': 'Horizontal Bar Chart',
  'apexcharts-box-horizontal.html': 'Horizontal Box Plot',
  'apexcharts-bubble.html': 'Bubble Chart',
  'apexcharts-donut.html': 'Donut Chart',
  'apexcharts-mixed.html': 'Mixed (Column + Line)',
  'apexcharts-normalized.html': '100% Stacked Bar Chart',
  'apexcharts-polar-area.html': 'Polar Area Chart',
  'apexcharts-stacked-area.html': 'Stacked Area Chart',
  'anychart-bindable.html': 'Bar Chart (bound with bindAnyChart)',
  'chartjs/heatmap.html': 'Heatmap (Matrix)',
  'chartjs/line-stacked-panels.html': 'Stacked Axis Panels',
  'frappe-mixed.html': 'Mixed Axis (Bar + Line)',
  'frappe-pie.html': 'Pie / Donut',
  'uplot/line.html': 'Multi-Line Time Series',
  // One page per Mermaid diagram type.
  'mermaid/flowchart.html': 'Flowchart',
  'mermaid/sequence.html': 'Sequence Diagram',
  'mermaid/zenuml.html': 'ZenUML Sequence Diagram',
  'mermaid/class.html': 'Class Diagram',
  'mermaid/state.html': 'State Diagram',
  'mermaid/er.html': 'Entity Relationship Diagram',
  'mermaid/requirement.html': 'Requirement Diagram',
  'mermaid/usecase.html': 'Use Case Diagram',
  'mermaid/c4.html': 'C4 Context Diagram',
  'mermaid/block.html': 'Block Diagram',
  'mermaid/architecture.html': 'Architecture Diagram',
  'mermaid/gitgraph.html': 'Git Graph',
  'mermaid/eventmodeling.html': 'Event Model',
  'mermaid/swimlane.html': 'Swimlane Diagram',
  'mermaid/agentflow.html': 'Agent Flow',
  'mermaid/mindmap.html': 'Mindmap',
  'mermaid/kanban.html': 'Kanban Board',
  'mermaid/treeview.html': 'Tree View',
  'mermaid/ishikawa.html': 'Ishikawa Diagram',
  'mermaid/timeline.html': 'Timeline',
  'mermaid/railroad.html': 'Railroad Diagram',
  'mermaid/cynefin.html': 'Cynefin Framework',
  'mermaid/pie.html': 'Pie Chart',
  'mermaid/gantt.html': 'Gantt Chart',
  'mermaid/packet.html': 'Packet Diagram',
  'mermaid/quadrant.html': 'Quadrant Chart',
  'mermaid/xychart.html': 'XY Chart',
  'mermaid/radar.html': 'Radar Chart',
  'mermaid/sankey.html': 'Sankey Diagram',
  'mermaid/treemap.html': 'Treemap',
  'mermaid/journey.html': 'User Journey',
  'mermaid/venn.html': 'Venn Diagram',
  'mermaid/wardley.html': 'Wardley Map',
  'graphviz/digraph.html': 'Directed Graph',
  'graphviz/clusters.html': 'Directed Graph with Clusters',
  'graphviz/network.html': 'Network',
  'graphviz/patchwork.html': 'Treemap (patchwork)',
  'uplot/live.html': 'Live Streaming Line',
  'google-charts-gauge-map.html': 'Gauges and Maps',
  'google-charts-marks.html': 'Dot, Lollipop, Funnel, Diverging and Waterfall',
  'google-charts-relational.html': 'Flows, Hierarchies and Schedules',
  'google-charts-statistical.html': 'Statistical and Relational Readings',
  'highcharts-grid.html': 'Small Multiples (2×2 Grid)',
  'highcharts-panes.html': 'Multi-Pane Chart (Price + Volume)',
  'lightweight-charts.html': 'Candlestick, Moving Average and Volume',
  'lightweight-charts-live.html': 'Live Price Ticker (series.update streaming)',
  'plotly-subplots.html': 'Subplots (2×2 Grid)',
  'excel-taskpane.html': 'Task Pane (simulated workbook)',
  'office-taskpane.html': 'Task Pane (simulated presentation or document)',
  'powerbi-bar.html': 'Clustered Column Chart',
  'powerbi-line.html': 'Line Chart (companion mode)',
  'vegalite-bindbox-horizontal.html': 'Box Plot (horizontal)',
  'vegalite-hconcat-box.html': 'Box Plots side by side (hconcat)',
  'vegalite-nested-layer.html': 'Labelled Bars and a Line (nested layer)',
};

/**
 * The trace types `docs/SCHEMA.md` lists under "Stable". Every other type is
 * experimental, and a gallery entry whose chart reads only as experimental
 * types carries an `[experimental]` mark after its label -- the same mark the
 * braille guide and the integration guides put after an experimental type's
 * name. `test/scripts/examplesGallery.esm-test.ts` fails if this drifts from
 * the list in `docs/SCHEMA.md`.
 */
export const STABLE_TYPES = [
  'bar',
  'box',
  'candlestick',
  'dodged_bar',
  'heat',
  'hist',
  'line',
  'pie',
  'point',
  'smooth',
  'stacked_bar',
  'stacked_normalized_bar',
  'step',
  'violin_box',
  'violin_kde',
];

/** The mark appended to an experimental entry's link text and heading. */
export const EXPERIMENTAL_MARK = '[experimental]';

/**
 * The trace types each {@link CHART_TITLES} stem is read as.
 *
 * Kept beside the titles, keyed the same way, so a new chart name cannot be
 * added without deciding which types it shows; the test fails if the two maps
 * disagree about their keys. Where an integration reads a variant of the
 * chart (a plain area here, a stacked one there) the variants share a
 * stability, which is all the mark depends on.
 */
export const CHART_TYPES = {
  'area': ['area'],
  'bar': ['bar'],
  'bar-diverging': ['diverging_bar'],
  'bar-dodged': ['dodged_bar'],
  'bar-stacked': ['stacked_bar'],
  'box': ['box'],
  'boxen': ['boxen'],
  'boxplot': ['box'],
  'bump': ['bump'],
  'candlestick': ['candlestick'],
  'chord': ['chord'],
  'choropleth': ['choropleth'],
  'contour': ['contour'],
  'diverging': ['diverging_bar'],
  'dodged': ['dodged_bar'],
  'dot': ['dot'],
  'dotplot': ['dot'],
  'dumbbell': ['dumbbell'],
  'errorbar': ['error_bar'],
  'errorbar-grouped': ['error_bar'],
  'facet-bar': ['bar'],
  'facets': ['bar'],
  'forest': ['forest'],
  'funnel': ['funnel'],
  'gantt': ['gantt'],
  'gauge': ['gauge'],
  'grouped-bar': ['dodged_bar'],
  'heatmap': ['heat'],
  'hexbin': ['hexbin'],
  'histogram': ['hist'],
  'icicle': ['icicle'],
  'line': ['line'],
  'lollipop': ['lollipop'],
  'manhattan': ['manhattan'],
  'mosaic': ['mosaic'],
  'multiline': ['line'],
  'multipanel': ['bar', 'line'],
  'network': ['network'],
  'directed-graph': ['directed_graph'],
  'normalized': ['stacked_normalized_bar'],
  'parallel': ['parallel_coordinates'],
  'percentile-band': ['percentile_band'],
  'pie': ['pie'],
  'pr-curve': ['pr_curve'],
  'pyramid': ['diverging_bar'],
  'radar': ['radar'],
  'ridgeline': ['ridgeline'],
  'roc': ['roc'],
  'rug': ['rug'],
  'sankey': ['sankey'],
  'scatter': ['point'],
  'smooth': ['smooth'],
  'stacked': ['stacked_bar'],
  'stacked-bar': ['stacked_bar'],
  'step': ['step'],
  'subplots': ['bar', 'line'],
  'sunburst': ['sunburst'],
  'survival': ['survival'],
  'treemap': ['treemap'],
  'violin': ['violin_kde', 'violin_box'],
  'volcano': ['volcano'],
  'waterfall': ['waterfall'],
  'wordcloud': ['word_cloud'],
};

/**
 * Per-page trace types, for the pages whose stem is not a
 * {@link CHART_TYPES} key or names the wrong chart. A page holding several
 * charts lists every type it shows, and is marked only when all of them are
 * experimental.
 */
export const PAGE_TYPES = {
  // Hand-authored MAIDR JSON pages.
  'alluvial.html': ['alluvial'],
  'area.html': ['stacked_area'],
  'area-overlapping.html': ['area'],
  'barplot.html': ['bar'],
  'boxplot-horizontal.html': ['box'],
  'boxplot-vertical.html': ['box'],
  'candlestick_multilayer.html': ['candlestick', 'bar', 'line'],
  'clustered-heatmap.html': ['heat'],
  'dodged-barplot.html': ['dodged_bar'],
  'dodged_barplot.html': ['dodged_bar'],
  'facet_barplot.html': ['bar'],
  'horizontal-boxplot.html': ['box'],
  'live-candlestick.html': ['candlestick', 'bar', 'line'],
  'live-coinbase.html': ['candlestick', 'bar'],
  'live-line.html': ['line'],
  'lineplot.html': ['line'],
  'multi-lineplot.html': ['line'],
  'multi-panel.html': ['bar', 'line'],
  'multilayer_plot.html': ['bar', 'line'],
  'multiline_plot.html': ['line'],
  'multiline_plot_intersection.html': ['line', 'point'],
  'normalized-area.html': ['stacked_normalized_area'],
  'normalized-barplot.html': ['stacked_normalized_bar'],
  'polar-area.html': ['polar_area'],
  'scatter_plot.html': ['point'],
  'network-clusters.html': ['network'],
  'scatter-clusters.html': ['point'],
  'scatter-depth.html': ['point'],
  'smooth_plot.html': ['smooth'],
  'smoothplot.html': ['point', 'smooth'],
  'stacked-barplot.html': ['stacked_bar'],
  'stepplot.html': ['step'],
  'vertical-boxplot.html': ['box'],
  'vertical-candlestick.html': ['candlestick'],
  'webmcp.html': ['bar'],

  // Integration pages.
  'amcharts.html': ['bar', 'dodged_bar', 'stacked_bar', 'stacked_normalized_bar', 'line', 'hist', 'heat'],
  'amcharts-declared.html': ['survival', 'error_bar', 'forest', 'volcano', 'manhattan'],
  'amcharts-floating-columns.html': ['waterfall', 'gantt', 'dumbbell'],
  'amcharts-flow.html': ['sankey', 'chord', 'network', 'alluvial'],
  'amcharts-marks.html': ['diverging_bar', 'dot', 'lollipop'],
  'apexcharts-bar-horizontal.html': ['bar'],
  'apexcharts-box-horizontal.html': ['box'],
  'apexcharts-bubble.html': ['point'],
  'apexcharts-donut.html': ['pie'],
  'apexcharts-mixed.html': ['bar', 'line'],
  'apexcharts-polar-area.html': ['polar_area'],
  'apexcharts-stacked-area.html': ['stacked_area'],
  'anychart-bindable.html': ['bar'],
  'chartjs/boxplot-horizontal.html': ['box'],
  'chartjs/line-stacked-panels.html': ['line'],
  'd3-bindarea.html': ['stacked_area'],
  'd3-bindscatter-groups.html': ['point'],
  'frappe-mixed.html': ['bar', 'line'],
  'google-charts.html': ['bar', 'line', 'point', 'stacked_bar', 'dodged_bar', 'candlestick'],
  'google-charts-gauge-map.html': ['gauge', 'choropleth'],
  'google-charts-marks.html': ['dot', 'lollipop', 'funnel', 'diverging_bar', 'waterfall'],
  'google-charts-relational.html': ['sankey', 'treemap', 'gantt'],
  'google-charts-statistical.html': ['volcano', 'manhattan', 'survival', 'dumbbell', 'bump', 'tree'],
  'highcharts-bellcurve.html': ['smooth'],
  'highcharts-grid.html': ['bar'],
  'highcharts-panes.html': ['line', 'bar'],
  'lightweight-charts.html': ['candlestick', 'line', 'bar'],
  'lightweight-charts-live.html': ['candlestick', 'bar'],
  'highcharts-pareto.html': ['bar', 'line'],
  'highcharts-timeline.html': ['point'],
  'highcharts-variwide.html': ['mosaic'],
  'observable-plain.html': ['bar', 'point', 'stacked_bar', 'line'],
  'observable-quarto.html': ['bar', 'point', 'line', 'hist', 'stacked_bar'],
  'plotly-subplots.html': ['bar', 'point', 'line', 'hist'],
  'excel-taskpane.html': ['dodged_bar', 'line', 'pie', 'bar', 'treemap'],
  'office-taskpane.html': ['dodged_bar', 'waterfall', 'pie', 'line'],
  'powerbi-bar.html': ['dodged_bar', 'bar'],
  'tableau-bar.html': ['bar'],
  'uplot/live.html': ['line'],
  'mermaid/flowchart.html': ['directed_graph'],
  'mermaid/sequence.html': ['sequence'],
  'mermaid/zenuml.html': ['sequence'],
  'mermaid/class.html': ['directed_graph'],
  'mermaid/state.html': ['directed_graph'],
  'mermaid/er.html': ['directed_graph'],
  'mermaid/requirement.html': ['directed_graph'],
  'mermaid/usecase.html': ['directed_graph'],
  'mermaid/c4.html': ['directed_graph'],
  'mermaid/block.html': ['directed_graph'],
  'mermaid/architecture.html': ['directed_graph'],
  'mermaid/gitgraph.html': ['directed_graph'],
  'mermaid/eventmodeling.html': ['directed_graph'],
  'mermaid/swimlane.html': ['directed_graph'],
  'mermaid/agentflow.html': ['directed_graph'],
  'mermaid/mindmap.html': ['tree'],
  'mermaid/kanban.html': ['tree'],
  'mermaid/treeview.html': ['tree'],
  'mermaid/ishikawa.html': ['tree'],
  'mermaid/timeline.html': ['tree'],
  'mermaid/railroad.html': ['tree'],
  'mermaid/cynefin.html': ['tree', 'directed_graph'],
  'mermaid/pie.html': ['pie'],
  'mermaid/gantt.html': ['gantt'],
  'mermaid/packet.html': ['gantt'],
  'mermaid/quadrant.html': ['point'],
  'mermaid/xychart.html': ['bar', 'line'],
  'mermaid/radar.html': ['radar'],
  'mermaid/sankey.html': ['sankey'],
  'mermaid/treemap.html': ['treemap'],
  'mermaid/journey.html': ['line'],
  'mermaid/venn.html': ['venn'],
  'mermaid/wardley.html': ['point', 'directed_graph'],
  'graphviz/digraph.html': ['directed_graph'],
  'graphviz/clusters.html': ['directed_graph'],
  'graphviz/network.html': ['network'],
  'graphviz/patchwork.html': ['treemap'],
  'vegalite-bindbox-horizontal.html': ['box'],
  'vegalite-hconcat-box.html': ['box'],
  'vegalite-nested-layer.html': ['bar', 'line'],
};

/** The trace types a page's charts show, or `undefined` when nothing says. */
function pageTypes(page, group) {
  return PAGE_TYPES[page] ?? CHART_TYPES[chartStem(page, group)];
}

/**
 * Whether a page's charts are all experimental, or `undefined` when nothing
 * says which types it shows.
 */
function isExperimental(types) {
  if (!types) {
    return undefined;
  }
  return types.every(type => !STABLE_TYPES.includes(type));
}

/** Words the de-slugified fallback should not simply capitalise. */
const WORDS = {
  d3: 'D3',
  js: 'JS',
  kde: 'KDE',
  ohlc: 'OHLC',
};

/**
 * The gallery's sections, in the order they appear on the page.
 *
 * The grouping is the one the hand-written list already had — by integration —
 * and it is kept because it is how someone arrives at the gallery: they know
 * which charting library they use, not which chart type MAIDR calls what. What
 * changed is only that membership is now decided by the filename rather than by
 * remembering to add a line.
 *
 * Order matters: `groupFor` returns the first group whose `dir`, `names` or
 * `prefixes` match, so a new prefix that is a substring of an earlier one would
 * quietly claim that group's pages rather than erroring. The prefixes here are
 * distinct today (`amcharts-` and `anychart-` share only `a`), but a prefix
 * added below an existing one it extends needs to go above it instead.
 */
export const GROUPS = [
  {
    id: 'react',
    heading: 'React',
    headingId: 'react-examples',
    statics: [{ href: 'examples/react/index.html', onclick: 'loadReact()', label: 'React Examples (Bar, Line, Smooth, D3 Bar, D3 Scatter)' }],
    note: 'See the <a href="react.html">React Integration Guide</a> for setup instructions, TypeScript types, and code examples for all plot types. The D3 examples show how to use <a href="d3.html">the D3 adapter</a> with the <code>&lt;MaidrD3&gt;</code> wrapper.',
  },
  {
    id: 'html',
    heading: 'HTML / Vanilla JS',
    // The fallback: a page matching no integration prefix is a hand-authored
    // page carrying its MAIDR JSON inline, which is what this group is.
    fallback: true,
  },
  {
    id: 'plotly',
    heading: 'Plotly.js',
    prefixes: ['plotly-'],
    headingPrefix: 'Plotly',
    note: 'See the <a href="plotly.html">Plotly.js Integration Guide</a> for setup instructions and code examples for all chart types.',
  },
  {
    id: 'recharts',
    heading: 'Recharts',
    statics: [{ href: 'examples/recharts/index.html', onclick: 'loadRecharts()', label: 'Recharts Examples (Bar, Line, Scatter, Stacked, Histogram)' }],
    note: 'See the <a href="recharts.html">Recharts Integration Guide</a> for setup instructions, TypeScript types, and code examples for all chart types.',
  },
  {
    id: 'google-charts',
    heading: 'Google Charts',
    prefixes: ['google-charts-'],
    names: ['google-charts'],
    headingPrefix: 'Google Charts',
    note: 'See the <a href="google-charts.html">Google Charts Integration Guide</a> for setup instructions and code examples for all chart types.',
  },
  {
    id: 'chartjs',
    heading: 'Chart.js',
    dir: 'chartjs',
    headingPrefix: 'Chart.js',
    note: 'See the <a href="chartjs.html">Chart.js Integration Guide</a> for setup instructions and code examples for all chart types.',
  },
  {
    id: 'observable',
    heading: 'Observable Plot &amp; Quarto',
    prefixes: ['observable-'],
    headingPrefix: 'Observable',
    note: 'The two differ only in how the scripts reach the page &mdash; the adapter is the same and neither asks you to change the code that draws the chart. See the <a href="observable.html">Observable Plot &amp; Quarto Integration Guide</a> for both, including the Quarto extension.',
  },
  {
    id: 'frappe',
    heading: 'Frappe Charts',
    prefixes: ['frappe-'],
    headingPrefix: 'Frappe',
    note: 'See the <a href="frappe.html">Frappe Charts Integration Guide</a> for setup instructions and code examples for all chart types.',
  },
  {
    id: 'mermaid',
    heading: 'Mermaid',
    dir: 'mermaid',
    headingPrefix: 'Mermaid',
    note: 'One page per Mermaid diagram type, each read with Mermaid\'s own parser. See the <a href="mermaid.html">Mermaid Integration Guide</a> for setup instructions and what each diagram becomes.',
  },
  {
    id: 'uplot',
    heading: 'uPlot',
    dir: 'uplot',
    headingPrefix: 'uPlot',
    note: 'See the <a href="uplot.html">uPlot Integration Guide</a> for setup instructions, series mapping, time axes and live streaming.',
  },
  {
    id: 'graphviz',
    heading: 'Graphviz',
    dir: 'graphviz',
    headingPrefix: 'Graphviz',
    note: 'Each diagram is the SVG Graphviz drew, read with no DOT source. See the <a href="graphviz.html">Graphviz Integration Guide</a> for setup instructions, Quarto and what each graph becomes.',
  },
  {
    id: 'd3',
    heading: 'D3.js',
    // No hyphen after the prefix: the pages are named `d3-bindbar.html`, and
    // `bind` is the adapter's verb rather than part of the chart's name.
    prefixes: ['d3-bind'],
    headingPrefix: 'D3',
    note: 'See the <a href="d3.html">D3.js Integration Guide</a> for setup instructions, TypeScript types, and code examples for all chart types.',
  },
  {
    id: 'vegalite',
    heading: 'Vega-Lite',
    prefixes: ['vegalite-'],
    // Same `bind` verb as the D3 pages, but here it follows the group prefix.
    strip: /^bind/,
    headingPrefix: 'Vega-Lite',
    note: 'See the <a href="vegalite.html">Vega-Lite Integration Guide</a> for setup instructions and code examples for all chart types.',
  },
  {
    id: 'amcharts',
    heading: 'amCharts 5',
    prefixes: ['amcharts-'],
    names: ['amcharts'],
    headingPrefix: 'amCharts 5',
    note: 'See the <a href="amcharts.html">amCharts 5 Integration Guide</a> for setup instructions and code examples for all chart types.',
  },
  {
    id: 'victory',
    heading: 'Victory',
    statics: [{ href: 'examples/victory/index.html', onclick: 'loadVictory()', label: 'Victory Examples (Bar, Line, Scatter, Stacked, Histogram, Box, Candlestick)' }],
    note: 'See the <a href="victory.html">Victory Integration Guide</a> for setup instructions, TypeScript types, and code examples for all chart types.',
  },
  {
    id: 'mui-x-charts',
    heading: 'MUI X Charts',
    statics: [{ href: 'examples/mui-x-charts/index.html', onclick: 'loadMuiXCharts()', label: 'MUI X Charts Examples (Bar, Line, Scatter, Pie, Sparkline, Gauge, Radar, Heatmap, Funnel, Sankey)' }],
    note: 'See the <a href="mui-x-charts.html">MUI X Charts Integration Guide</a> for setup instructions, TypeScript types, and code examples for all chart types.',
  },
  {
    id: 'nivo',
    heading: 'Nivo',
    statics: [{ href: 'examples/nivo/index.html', onclick: 'loadNivo()', label: 'Nivo Examples (Bar, Grouped, Stacked, Horizontal, Line, Scatter, Pie, Donut, Heatmap, Box)' }],
    note: 'See the <a href="nivo.html">Nivo Integration Guide</a> for setup instructions, TypeScript types, and code examples for all chart types.',
  },
  {
    id: 'anychart',
    heading: 'AnyChart',
    prefixes: ['anychart-'],
    dir: 'anychart',
    headingPrefix: 'AnyChart',
    note: 'See the <a href="anychart.html">AnyChart Integration Guide</a> for setup instructions and code examples for all chart types.',
  },
  {
    id: 'highcharts',
    heading: 'Highcharts',
    prefixes: ['highcharts-'],
    headingPrefix: 'Highcharts',
    note: 'See the <a href="highcharts.html">Highcharts Integration Guide</a> for setup instructions and code examples for all chart types.',
  },
  {
    id: 'apexcharts',
    heading: 'ApexCharts',
    prefixes: ['apexcharts-'],
    headingPrefix: 'ApexCharts',
    note: 'See the <a href="apexcharts.html">ApexCharts Integration Guide</a> for setup instructions and code examples for all chart types.',
  },
  {
    id: 'lightweight-charts',
    heading: 'TradingView Lightweight Charts',
    prefixes: ['lightweight-charts-'],
    names: ['lightweight-charts'],
    headingPrefix: 'Lightweight Charts',
    note: 'See the <a href="lightweight-charts.html">Lightweight Charts Integration Guide</a> for setup instructions, live streaming, and code examples.',
  },
  {
    id: 'tableau',
    heading: 'Tableau',
    prefixes: ['tableau-'],
    headingPrefix: 'Tableau',
    note: 'See the <a href="tableau.html">Tableau Integration Guide</a> for setup instructions and configuration options.',
  },
  {
    id: 'powerbi',
    heading: 'Power BI',
    prefixes: ['powerbi-'],
    headingPrefix: 'Power BI',
    note: 'See the <a href="powerbi.html">Power BI Integration Guide</a> for the custom visual setup, chart and companion modes, and cross-highlighting.',
  },
  {
    id: 'excel',
    heading: 'Excel',
    prefixes: ['excel-'],
    headingPrefix: 'Excel',
    note: 'See the <a href="excel.html">Excel Integration Guide</a> for the add-in task pane, the chart types it reads, and its limitations.',
  },
  {
    id: 'office',
    heading: 'PowerPoint and Word',
    prefixes: ['office-'],
    headingPrefix: 'PowerPoint and Word',
    note: 'See the <a href="office.html">PowerPoint and Word Integration Guide</a> for the add-in task pane, how a presentation or a document is read, and its limitations.',
  },
];

/**
 * Directories under `examples/` holding build output rather than source pages.
 *
 * `examples/react/` is written by `npm run build:react-example` and is
 * gitignored, so it is there after a build and not on a fresh checkout. Listing
 * it would make the gallery depend on whether anyone had run a build, which is
 * the one thing a generated list must not do. Nothing is lost by skipping it:
 * the React group's entry loads `examples/react/index.html` already.
 */
const BUILD_OUTPUT_DIRS = new Set(['react', 'dist', 'node_modules']);

/**
 * Every page under `examples/` that could be a gallery entry.
 *
 * Two levels deep, which is as deep as an example page goes: the top level
 * holds the hand-authored and prefixed pages, and one subdirectory per
 * integration holds the rest. Anything deeper is build output —
 * `examples/recharts/dist/index.html` and friends — and is not a source page.
 */
export function listExamplePages(examplesDir) {
  const pages = [];

  for (const entry of fs.readdirSync(examplesDir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.html')) {
      pages.push(entry.name);
      continue;
    }
    if (!entry.isDirectory() || BUILD_OUTPUT_DIRS.has(entry.name)) {
      continue;
    }
    const nested = fs.readdirSync(path.join(examplesDir, entry.name), { withFileTypes: true });
    for (const file of nested) {
      if (file.isFile() && file.name.endsWith('.html')) {
        pages.push(`${entry.name}/${file.name}`);
      }
    }
  }

  return pages.sort();
}

/** The group a page belongs to, by filename. */
function groupFor(page) {
  const slash = page.indexOf('/');
  const dir = slash === -1 ? null : page.slice(0, slash);
  const stem = path.posix.basename(page, '.html').toLowerCase();

  for (const group of GROUPS) {
    if (dir !== null) {
      if (group.dir === dir) {
        return group;
      }
      continue;
    }
    if (group.names?.includes(stem)) {
      return group;
    }
    if (group.prefixes?.some(prefix => stem.startsWith(prefix))) {
      return group;
    }
  }

  // A nested page in a directory no group claims would otherwise land in the
  // hand-authored group and read as one, so it is left unmatched and the test
  // reports it rather than the gallery mislabelling it.
  return dir === null ? GROUPS.find(group => group.fallback) : undefined;
}

/**
 * The part of a filename that names the chart, with the group's prefix gone.
 *
 * Only `prefixes` is stripped, not `names`: a page matched by `names` is the
 * group's own landing page, and both of them (`amcharts.html`,
 * `google-charts.html`) carry a curated `TITLES` entry, so this never runs for
 * one. A `names` group added without that entry would be labelled from its full
 * stem — give it a `TITLES` entry rather than stripping `names` here.
 */
function chartStem(page, group) {
  let stem = path.posix.basename(page, '.html').toLowerCase().replace(/_/g, '-');

  const prefix = group.prefixes?.find(candidate => stem.startsWith(candidate));
  if (prefix) {
    stem = stem.slice(prefix.length);
  }
  if (group.strip) {
    stem = stem.replace(group.strip, '');
  }

  return stem;
}

/** Turn a filename stem into words: `bindbox-horizontal` → `Bindbox Horizontal`. */
function deslugify(stem) {
  return stem
    .split(/[-_]+/)
    .filter(Boolean)
    .map(word => WORDS[word] ?? word[0].toUpperCase() + word.slice(1))
    .join(' ');
}

/** The link text and iframe heading for one page. */
function titleFor(page, group) {
  const override = TITLES[page];
  if (typeof override === 'object') {
    return { label: override.label, heading: override.heading };
  }

  const stem = chartStem(page, group);
  const label = override ?? CHART_TITLES[stem] ?? deslugify(stem);
  const heading = group.headingPrefix ? `${group.headingPrefix} ${label}` : label;

  return { label, heading };
}

/**
 * Give two entries in one section that ended up with the same link text their
 * filenames back, because two links reading "Dodged Barplot" and going to
 * different pages leave a screen reader user no way to tell them apart — the
 * link text is the whole of what is announced. `examples/` holds several pages
 * that draw the same chart under a second filename, so this is not theoretical.
 */
function disambiguate(items) {
  const counts = new Map();
  for (const item of items) {
    counts.set(item.label, (counts.get(item.label) ?? 0) + 1);
  }

  for (const item of items) {
    if (item.page && counts.get(item.label) > 1) {
      const stem = path.posix.basename(item.page, '.html');
      item.heading = `${item.heading} (${stem})`;
      item.label = `${item.label} (${stem})`;
    }
  }

  return items;
}

/**
 * Append the experimental mark to an entry's link text and to the heading it
 * is announced under, after {@link disambiguate} so the mark stays last.
 */
function markExperimental(item) {
  if (!item.experimental) {
    return item;
  }
  return {
    ...item,
    label: `${item.label} ${EXPERIMENTAL_MARK}`,
    heading: `${item.heading} ${EXPERIMENTAL_MARK}`,
  };
}

/**
 * Sort the gallery's sections and their entries.
 *
 * Alphabetical by link text within a section. The hand-written list was ordered
 * by whatever each contributor appended, which was survivable at 88 entries and
 * is not at 240 — the point of a gallery is that you can find the chart you
 * came for.
 */
function byLabel(a, b) {
  if (a.label === b.label) {
    return (a.page ?? '') < (b.page ?? '') ? -1 : 1;
  }
  return a.label.toLowerCase() < b.label.toLowerCase() ? -1 : 1;
}

/**
 * Build the gallery's sections from a list of example pages.
 *
 * Takes the pages rather than reading them so the shape can be checked against
 * a list the test writes.
 */
export function buildGallery(pages) {
  const excluded = new Set(EXCLUDED_EXAMPLES.map(entry => entry.page));
  const items = new Map(GROUPS.map(group => [group.id, []]));
  const unclaimed = [];

  for (const page of pages) {
    if (excluded.has(page)) {
      continue;
    }
    const group = groupFor(page);
    if (!group) {
      unclaimed.push(page);
      continue;
    }
    const types = pageTypes(page, group);
    items.get(group.id).push({ page, ...titleFor(page, group), types, experimental: isExperimental(types) });
  }

  const sections = GROUPS.map(group => ({
    id: group.id,
    heading: group.heading,
    headingId: group.headingId,
    note: group.note,
    items: [
      ...(group.statics ?? []).map(item => ({ ...item, heading: item.label })),
      ...disambiguate(items.get(group.id)).map(markExperimental).sort(byLabel),
    ],
  }));

  return { sections, unclaimed };
}

/** Escape a string for use inside a double-quoted HTML attribute. */
function attr(value) {
  return value.replace(/"/g, '&quot;');
}

/** Escape a string for use inside a single-quoted JavaScript literal. */
function js(value) {
  return value.replace(/\\/g, '\\\\').replace(/'/g, '\\\'');
}

/**
 * One `<li>`: a real link to the example page, with the same `loadHTML` call
 * as before on click.
 *
 * The `href` used to be `#`, which made every entry a link in name only: no
 * crawler could reach a page under `examples/` from the gallery, and a
 * screen reader announced a link that went nowhere. The handler still
 * `return false`s, so a click (or Enter on the focused link) opens the
 * example in the iframe below rather than navigating, and the href is what a
 * middle-click, a crawler, or a user without JavaScript follows.
 */
function renderItem(item) {
  const href = item.href ?? `examples/${item.page}`;
  const onclick = item.onclick ?? `loadHTML('${js(item.page)}', '${js(item.heading)}')`;
  return `    <li><a href="${attr(href)}" onclick="${attr(onclick)}; return false;">${item.label}</a></li>`;
}

/** One `<ul>` of entries. */
function renderList(items) {
  return ['  <ul>', items.map(renderItem).join('\n'), '  </ul>'].join('\n');
}

/**
 * A group's entries: stable charts first, then experimental ones, each under
 * its own `<h4>` -- the same Stable-then-Experimental split the docs use
 * wherever they enumerate chart types (see "Trace type stability" in
 * `docs/SCHEMA.md`).
 *
 * The sub-headings appear only in a group that has at least one experimental
 * entry. A group with none keeps a single unheaded list, because a lone
 * "Stable charts" heading over every entry says nothing the missing marks do
 * not. A sub-heading whose list would be empty is skipped. Hand-written
 * entries that are not pages (the bundled React example and the like) carry
 * no `experimental` flag and count as stable.
 */
function renderEntries(items) {
  const stable = items.filter(item => item.experimental !== true);
  const experimental = items.filter(item => item.experimental === true);
  if (experimental.length === 0) {
    return renderList(stable);
  }
  return [
    ...(stable.length > 0 ? ['  <h4>Stable charts</h4>', renderList(stable)] : []),
    '  <h4>Experimental charts</h4>',
    renderList(experimental),
  ].join('\n');
}

/** The gallery's markup, for `scripts/build-site.js` to drop into the page. */
export function renderGallery(sections) {
  return sections
    .filter(section => section.items.length > 0)
    .map((section) => {
      const id = section.headingId ? ` id="${section.headingId}"` : '';
      const note = section.note ? `\n  <p>${section.note}</p>` : '';
      return [
        `  <h3${id}>${section.heading}</h3>`,
        renderEntries(section.items),
      ].join('\n') + note;
    })
    .join('\n\n');
}
