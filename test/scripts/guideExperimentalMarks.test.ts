import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from '@jest/globals';
import { declarableTypes, SCHEMA, typesInBackticks } from './schemaTypes';

/**
 * Each integration guide under `docs/` opens with a table of the chart types
 * its adapter reads, and walks through them again as example headings. An
 * experimental type carries `[experimental]` after its name in both places --
 * the convention `docs/SCHEMA.md` states under "Trace type stability" -- and a
 * stable one carries nothing. Someone choosing an adapter reads that table, not
 * the stability lists, so the table is where the promise has to be visible.
 *
 * Fifteen guides repeat the mark by hand, row by row, so the day a type moves
 * between SCHEMA's lists every one of them is wrong at once and nothing says
 * so. This test re-derives each mark from SCHEMA instead.
 *
 * The rows name charts ("Gantt / Timeline", "Stepped Area"), not types, so
 * which types a row covers is written out below rather than guessed from its
 * wording. It is settled by what the adapter emits, not by the chart's name:
 * a Google Charts bubble is read as `point`, a stepped area as `area`. A row or
 * heading the maps do not know fails, so a new one is classified on purpose
 * rather than left unmarked by omission. A row that covers no single type
 * (subplots, a mark absorbed into another) maps to `[]` and carries no mark.
 *
 * The two tiers are also kept apart rather than interleaved. The table is
 * split into a `Stable chart types` table followed by an `Experimental chart
 * types` one, each under its own heading one level below the table's; and where
 * the example sections include an experimental type, they are grouped the same
 * way under two headings at their own level, the stable group first. A marked
 * row or heading in the stable part, or an unmarked one in the experimental
 * part, fails; so does a typed example section left outside the two groups. A
 * guide that marks nothing may keep one table and one ungrouped run of
 * examples, and a mark appearing there fails too, so the split cannot be
 * skipped by omission.
 */

const MARK = ' [experimental]';

/**
 * Chart names that mean the same types in every guide, lower-cased. A guide
 * whose wording means something else overrides it in its own `labels`.
 */
const VOCABULARY: Record<string, string[]> = {
  // Stable
  'bar': ['bar'],
  'bar chart': ['bar'],
  'column': ['bar'],
  'horizontal bar': ['bar'],
  'bar / column': ['bar'],
  'bar / column chart': ['bar'],
  'bar/column chart': ['bar'],
  'stacked bar': ['stacked_bar'],
  'stacked bar chart': ['stacked_bar'],
  'stacked column': ['stacked_bar'],
  'stacked column chart': ['stacked_bar'],
  'grouped bar': ['dodged_bar'],
  'grouped bar chart': ['dodged_bar'],
  'dodged bar': ['dodged_bar'],
  'dodged (grouped) bar': ['dodged_bar'],
  'dodged (grouped) bar chart': ['dodged_bar'],
  'dodged / grouped bar': ['dodged_bar'],
  'dodged/grouped column': ['dodged_bar'],
  'dodged/grouped column chart': ['dodged_bar'],
  'normalized bar': ['stacked_normalized_bar'],
  '100% stacked (normalized)': ['stacked_normalized_bar'],
  '100% stacked (normalized) bar': ['stacked_normalized_bar'],
  'histogram': ['hist'],
  'line': ['line'],
  'line chart': ['line'],
  'multi-line': ['line'],
  'multi-line chart': ['line'],
  'multi-series line': ['line'],
  'line (single & multi-series)': ['line'],
  'step': ['step'],
  'step chart': ['step'],
  'step (single & multi-series)': ['step'],
  'scatter': ['point'],
  'scatter plot': ['point'],
  'scatter chart': ['point'],
  'box plot': ['box'],
  'violin plot': ['violin_kde', 'violin_box'],
  'heatmap': ['heat'],
  'clustered heatmap': ['heat'],
  'candlestick': ['candlestick'],
  'candlestick chart': ['candlestick'],
  'pie': ['pie'],
  'pie chart': ['pie'],
  'pie / doughnut': ['pie'],
  'pie / doughnut chart': ['pie'],
  'smooth': ['smooth'],

  // Experimental
  'area': ['area'],
  'area chart': ['area'],
  'stacked area': ['stacked_area'],
  '100% stacked area': ['stacked_normalized_area'],
  'normalized area': ['stacked_normalized_area'],
  'error bar': ['error_bar'],
  'error bars': ['error_bar'],
  'funnel': ['funnel'],
  'funnel chart': ['funnel'],
  'waterfall': ['waterfall'],
  'waterfall chart': ['waterfall'],
  'sunburst': ['sunburst'],
  'icicle': ['icicle'],
  'treemap': ['treemap'],
  'sankey': ['sankey'],
  'chord': ['chord'],
  'alluvial': ['alluvial'],
  'network': ['network'],
  'directed graph': ['directed_graph'],
  'precision-recall curve': ['pr_curve'],
  'percentile band': ['percentile_band'],
  'percentile band (fan chart)': ['percentile_band'],
  'fan chart': ['percentile_band'],
  'fan charts': ['percentile_band'],
  'tree': ['tree'],
  'pack': ['pack'],
  'gauge': ['gauge'],
  'gauge chart': ['gauge'],
  'radar': ['radar'],
  'radar chart': ['radar'],
  'polar area': ['polar_area'],
  'parallel coordinates': ['parallel_coordinates'],
  'ridgeline': ['ridgeline'],
  'diverging bar': ['diverging_bar'],
  'dot plot': ['dot'],
  'lollipop': ['lollipop'],
  'dumbbell': ['dumbbell'],
  'dumbbell chart': ['dumbbell'],
  'gantt': ['gantt'],
  'gantt chart': ['gantt'],
  'bump': ['bump'],
  'bump chart': ['bump'],
  'survival': ['survival'],
  'volcano': ['volcano'],
  'manhattan': ['manhattan'],
  'forest': ['forest'],
  'forest plot': ['forest'],
  'word cloud': ['word_cloud'],
  'choropleth': ['choropleth'],
  'mosaic': ['mosaic'],
  'hexbin': ['hexbin'],
  'contour': ['contour'],
};

interface Guide {
  /** The `##` heading the supported-types table sits under. */
  heading: string;
  /** The table column naming the chart, and carrying the mark. */
  column: number;
  /**
   * The fewest body rows each table has, so a truncated one cannot pass. A
   * guide listing no experimental type has one table and `experimental: 0`.
   */
  minRows: { stable: number; experimental: number };
  /**
   * Where the example headings are, and the level of the two grouping
   * headings; the grouped examples sit one level below. A guide with no
   * experimental example keeps them ungrouped at this level.
   */
  examples: { after: string; before: string; level: '##' | '###'; min: number };
  /** Labels this guide means differently, or alone uses. */
  labels: Record<string, string[]>;
}

const GUIDES: Record<string, Guide> = {
  'plotly': {
    heading: '## Supported Chart Types',
    column: 0,
    minRows: { stable: 13, experimental: 22 },
    examples: { after: '## Code Examples', before: '## Dynamic Charts', level: '###', min: 15 },
    labels: {
      'gauge / bullet': ['gauge'],
      // Both are a scatter: one of several legend entries, one carrying a z.
      'scatter in groups': ['point'],
      'bubble': ['point'],
      'polar area / rose': ['polar_area'],
      'gantt / timeline': ['gantt'],
      'diverging bar / pyramid': ['diverging_bar'],
      'mosaic / marimekko': ['mosaic'],
      'subplots / facets': [],
      'contour plot': ['contour'],
      'mosaic (marimekko)': ['mosaic'],
      'subplots (2x2 grid)': [],
      'facets (plotly express style)': [],
    },
  },
  'd3': {
    heading: '## Supported Chart Types',
    column: 1,
    minRows: { stable: 11, experimental: 32 },
    examples: { after: '## Data Examples by Chart Type', before: '## TypeScript Types', level: '###', min: 35 },
    labels: {
      'cleveland dot plot': ['dot'],
      'funnel / stage chart': ['funnel'],
      'line / multi-line, or a step chart with stepdirection': ['line', 'step'],
      'area / stacked area / 100% stacked area': ['area', 'stacked_area', 'stacked_normalized_area'],
      'bump / rank chart': ['bump'],
      'manhattan plot': ['manhattan'],
      'volcano plot': ['volcano'],
      'error bar / point range': ['error_bar'],
      'forest / meta-analysis': ['forest'],
      'boxen / letter-value': ['boxen'],
      'dumbbell / connected dot': ['dumbbell'],
      'waterfall / bridge': ['waterfall'],
      'ohlc candlestick': ['candlestick'],
      'stacked / dodged / normalized bars': ['stacked_bar', 'dodged_bar', 'stacked_normalized_bar'],
      'diverging bars / population pyramid': ['diverging_bar'],
      'mosaic / marimekko': ['mosaic'],
      'gantt / timeline / swimlane': ['gantt'],
      'gauge / bullet chart': ['gauge'],
      'smooth / regression curve': ['smooth'],
      'pie / doughnut': ['pie'],
      'polar area / coxcomb / rose': ['polar_area'],
      'radar / spider': ['radar'],
      'force-directed network': ['network'],
      'kaplan-meier survival curve': ['survival'],
      'percentile band / fan chart': ['percentile_band'],
      'ridgeline / joy plot': ['ridgeline'],
      'hexbin density': ['hexbin'],
      'contour / density field': ['contour'],
      'choropleth map': ['choropleth'],
      // Example headings
      'dot plot, lollipop, and funnel': ['dot', 'lollipop', 'funnel'],
      'line chart (single and multi-line)': ['line'],
      'boxen / letter-value plot': ['boxen'],
      'radar / spider chart': ['radar'],
      'polar area / coxcomb': ['polar_area'],
      'error bars / point range': ['error_bar'],
      'sankey / alluvial / chord': ['sankey', 'alluvial', 'chord'],
    },
  },
  'chartjs': {
    heading: '## Supported Chart Types',
    column: 0,
    minRows: { stable: 10, experimental: 24 },
    examples: { after: '## Code Examples', before: '## Multi-Panel Charts (Axis Stacking)', level: '###', min: 14 },
    labels: {
      'gantt / range bar': ['gantt'],
      'venn / euler': ['venn'],
      'volcano plot': ['volcano'],
      'manhattan plot': ['manhattan'],
      'heatmap (matrix)': ['heat'],
    },
  },
  'highcharts': {
    heading: '## Supported Chart Types',
    column: 0,
    minRows: { stable: 15, experimental: 33 },
    examples: { after: '## Code Examples', before: '## Advanced Usage', level: '###', min: 11 },
    labels: {
      // `pareto` is the cumulative line over a bar chart.
      'line (pareto)': ['line'],
      'normalized (percent-stacked) bar': ['stacked_normalized_bar'],
      'venn': ['venn'],
    },
  },
  'apexcharts': {
    heading: '## Supported Chart Types',
    column: 0,
    minRows: { stable: 14, experimental: 8 },
    examples: { after: '## Code Examples', before: '## Limitations', level: '###', min: 23 },
    labels: {
      '100% stacked bar': ['stacked_normalized_bar'],
      'bubble': ['point'],
      // A combo chart: the column series become a bar layer, the lines a line layer.
      'mixed (column + line)': ['bar', 'line'],
      'pie / donut': ['pie'],
      'range bar (gantt)': ['gantt'],
      'radial bar (gauge)': ['gauge'],
      // Example headings
      '100% stacked bar chart': ['stacked_normalized_bar'],
      'bubble chart': ['point'],
      'polar area chart': ['polar_area'],
      'pie / donut chart': ['pie'],
      'mixed chart (column + line)': ['bar', 'line'],
    },
  },
  'echarts': {
    heading: '## Supported series types',
    column: 1,
    minRows: { stable: 7, experimental: 1 },
    examples: { after: '## Supported series types', before: '## Highlighting', level: '##', min: 4 },
    labels: {
      'point': ['point'],
      'dodged_bar': ['dodged_bar'],
      'stacked_bar': ['stacked_bar'],
      // A step is a `line` trace carrying `stepDirection`.
      'line + stepdirection': ['line'],
      'pr_curve': ['pr_curve'],
      'percentile_band': ['percentile_band'],
      'single-value charts': ['pie', 'funnel', 'gauge'],
      'grid-value charts': ['heat', 'candlestick', 'box'],
      'hierarchies and graphs': ['treemap', 'sunburst', 'tree', 'sankey', 'network', 'directed_graph'],
      'theme rivers, parallel coordinates and radars': ['stacked_area', 'parallel_coordinates', 'radar'],
    },
  },
  'vegalite': {
    heading: '## Supported Chart Types',
    column: 2,
    minRows: { stable: 14, experimental: 12 },
    examples: {
      after: '## Code Examples',
      before: '## Multi-panel charts (facet, repeat, concat)',
      level: '###',
      min: 11,
    },
    labels: {
      'dodged (grouped) bar': ['dodged_bar'],
      'normalized stacked bar': ['stacked_normalized_bar'],
      'diverging bar (pyramid, likert)': ['diverging_bar'],
      'gantt (ranged bar)': ['gantt'],
      'waterfall (either orientation)': ['waterfall'],
      'dot plot (vertical & horizontal)': ['dot'],
      'box plot (vertical & horizontal)': ['box'],
      'pie (mark.innerradius makes it a doughnut)': ['pie'],
      'polar area (coxcomb, rose)': ['polar_area'],
      'choropleth map': ['choropleth'],
      'scatter, each point carrying its name': ['point'],
      'scatter, a view per colour group': ['point'],
      'scatter carrying the measurement as its z': ['point'],
      'absorbed — the names go to the layer it labels': [],
      'normalized (100%) stacked bar chart': ['stacked_normalized_bar'],
    },
  },
  'observable': {
    heading: '## What it reads',
    column: 1,
    minRows: { stable: 22, experimental: 15 },
    examples: { after: '## What it reads', before: '## What it does not read', level: '##', min: 11 },
    labels: {
      '100% stacked bar': ['stacked_normalized_bar'],
      // A strip plot is read as a dot plot, one point per tick.
      'strip plot': ['dot'],
      'scatter carrying z': ['point'],
      'scatter carrying each point\'s name': ['point'],
      'box': ['box'],
      '—': [],
      'subplots': [],
      // Example sections are named after Plot's marks, not charts.
      'hexbins': ['hexbin'],
      'precision-recall curves': ['pr_curve'],
      'gaps in a line': ['line'],
      'regression lines': ['smooth'],
      '100% stacked charts': ['stacked_normalized_bar', 'stacked_normalized_area'],
      'step curves': ['step'],
      'spike and vector marks': ['point'],
      'scatters in groups, and bubbles': ['point'],
      'link and arrow marks': ['gantt'],
      'rule marks': ['gantt'],
      'waffle charts': ['bar', 'stacked_bar'],
      'text marks': ['point'],
      'box plots': ['box'],
      'trees': ['tree'],
      'rug': ['rug'],
      'lines named by text, and lines with a band': ['line'],
      'values drawn as colours': ['heat'],
      'candlesticks': ['candlestick'],
      'gantt bars and waterfalls': ['gantt', 'waterfall'],
      'observations along one axis': ['rug'],
      'maps': ['choropleth'],
      'contours': ['contour'],
      'rasters': ['heat'],
      'neighbours: voronoi, delaunay and hull': ['point', 'line'],
    },
  },
  'amcharts': {
    heading: '## Supported Chart Types',
    column: 0,
    minRows: { stable: 10, experimental: 31 },
    examples: { after: '## Code Examples', before: '## Keyboard Controls', level: '###', min: 20 },
    labels: {
      'candlestick / ohlc': ['candlestick'],
      'funnel / pyramid': ['funnel'],
      'radar / spider': ['radar'],
      'polar area / coxcomb': ['polar_area'],
      'waterfall / bridge': ['waterfall'],
      'dumbbell / barbell': ['dumbbell'],
      'gantt / timeline': ['gantt'],
      'tree (node-link)': ['tree'],
      'venn': ['venn'],
      'circle packing': ['pack'],
      'diverging bar / population pyramid': ['diverging_bar'],
      'dot plot (cleveland)': ['dot'],
      'bump (rank over time)': ['bump'],
      'survival (kaplan-meier)': ['survival'],
      'forest (meta-analysis)': ['forest'],
      'choropleth (renamed fields)': ['choropleth'],
      // Example headings
      'area / stacked area': ['area', 'stacked_area'],
      'radar / polar area': ['radar', 'polar_area'],
      'waterfall / dumbbell': ['waterfall', 'dumbbell'],
      'treemap / icicle / sunburst / tree / pack': ['treemap', 'icicle', 'sunburst', 'tree', 'pack'],
      'dot plot / lollipop': ['dot', 'lollipop'],
      'sankey / alluvial / chord / network': ['sankey', 'alluvial', 'chord', 'network'],
    },
  },
  'anychart': {
    heading: '## Supported Chart Types',
    column: 0,
    minRows: { stable: 9, experimental: 17 },
    examples: { after: '## Code Examples', before: '## Binder Options', level: '###', min: 7 },
    labels: {
      'stacked / normalized area': ['stacked_area', 'stacked_normalized_area'],
    },
  },
  'google-charts': {
    heading: '## Supported Chart Types',
    column: 0,
    minRows: { stable: 9, experimental: 24 },
    examples: {
      after: '## Code Examples',
      before: '## Multi-Panel (Faceted) Figures',
      level: '###',
      min: 7,
    },
    labels: {
      'bubble': ['point'],
      'stepped area': ['area'],
      'stacked stepped area': ['stacked_area'],
      '100% stacked stepped area': ['stacked_normalized_area'],
      'error bars / intervals': ['error_bar'],
      'timeline': ['gantt'],
      'diverging / population pyramid': ['diverging_bar'],
      'choropleth / map': ['choropleth'],
      'survival (kaplan-meier)': ['survival'],
      // One heat-grid layer per calendar year.
      'calendar': ['heat'],
      'line chart (multi-series)': ['line'],
    },
  },
  'lightweight-charts': {
    heading: '## Supported Chart Types',
    column: 0,
    minRows: { stable: 6, experimental: 1 },
    examples: { after: '## Code Examples', before: '## Options', level: '###', min: 7 },
    labels: {
      // Named by the Lightweight Charts series type, read as the MAIDR layer.
      'ohlc bar': ['candlestick'],
      'area': ['line'],
      'baseline': ['line'],
      'histogram': ['bar'],
      'price, moving average and volume panes': ['candlestick', 'line', 'bar'],
    },
  },
  'frappe': {
    heading: '## Supported Chart Types',
    column: 0,
    minRows: { stable: 8, experimental: 4 },
    examples: { after: '## Code Examples', before: '## Multi-Panel Figures', level: '###', min: 10 },
    labels: {
      'bump (rank over time)': ['bump'],
      'mixed axis (bar + line)': ['bar', 'line'],
      'donut': ['pie'],
      'percentage': ['stacked_normalized_bar'],
      'bump chart (rank over time)': ['bump'],
      'diverging bar chart': ['diverging_bar'],
      'percentage chart': ['stacked_normalized_bar'],
      'mixed axis chart (bar + line)': ['bar', 'line'],
    },
  },
  'mermaid': {
    heading: '## Supported Diagram Types',
    column: 0,
    minRows: { stable: 5, experimental: 28 },
    examples: { after: '## Code Examples', before: '## Highlighting', level: '###', min: 13 },
    labels: {
      // Named by the Mermaid diagram, read as the MAIDR layer it becomes.
      'xy chart (bar and line)': ['bar', 'line'],
      'user journey': ['line'],
      'quadrant chart': ['point'],
      'wardley map': ['point', 'directed_graph'],
      'flowchart': ['directed_graph'],
      'sequence diagram': ['sequence'],
      'zenuml sequence diagram': ['sequence'],
      'class diagram': ['directed_graph'],
      'state diagram': ['directed_graph'],
      'entity relationship diagram': ['directed_graph'],
      'requirement diagram': ['directed_graph'],
      'use case diagram': ['directed_graph'],
      'c4 diagram': ['directed_graph'],
      'block diagram': ['directed_graph'],
      'architecture diagram': ['directed_graph'],
      'git graph': ['directed_graph'],
      'event model': ['directed_graph'],
      'swimlane diagram': ['directed_graph'],
      'agent flow': ['directed_graph'],
      'mindmap': ['tree'],
      'kanban board': ['tree'],
      'tree view': ['tree'],
      'ishikawa diagram': ['tree'],
      'timeline': ['tree'],
      'railroad diagram': ['tree'],
      'cynefin framework': ['tree', 'directed_graph'],
      'gantt chart': ['gantt'],
      'packet diagram': ['gantt'],
      'radar chart': ['radar'],
      'sankey diagram': ['sankey'],
      'treemap': ['treemap'],
      'venn diagram': ['venn'],
    },
  },
  'graphviz': {
    heading: '## Supported Graph Types',
    column: 0,
    minRows: { stable: 0, experimental: 1 },
    examples: { after: '## Code Examples', before: '## Quarto', level: '###', min: 1 },
    labels: {
      // Clusters are the directed graph's scopes, not a type of their own.
      'directed graph with clusters': ['directed_graph'],
      'treemap (patchwork)': ['treemap'],
    },
  },
  'uplot': {
    heading: '## Supported Series',
    column: 0,
    minRows: { stable: 7, experimental: 1 },
    examples: { after: '## Code Examples', before: '## Labels', level: '###', min: 3 },
    labels: {
      // Stepped and spline builders are read as plain `line` rows.
      'stepped or spline line': ['line'],
      // Every series of a `mode: 2` chart is a scatter layer.
      'faceted scatter': ['point'],
    },
  },
  'mui-x-charts': {
    heading: '## Supported Chart Types',
    column: 0,
    minRows: { stable: 11, experimental: 7 },
    examples: { after: '## Data Examples by Chart Type', before: '## Using the Hook', level: '###', min: 15 },
    labels: {
      // A sparkline is read as the line or bar chart it draws.
      sparkline: ['line', 'bar'],
    },
  },
  'excel': {
    heading: '## Supported Chart Types',
    column: 0,
    minRows: { stable: 24, experimental: 11 },
    // The guide has no per-type examples: the chart types come from Excel.
    examples: { after: '## Examples', before: '## API Documentation', level: '###', min: 0 },
    labels: {
      'clustered column': ['dodged_bar'],
      '100% stacked column': ['stacked_normalized_bar'],
      'clustered bar': ['dodged_bar'],
      '100% stacked bar': ['stacked_normalized_bar'],
      'doughnut': ['pie'],
      'pie of pie': ['pie'],
      // The second plot is a bar of the points split off the pie.
      'bar of pie': ['pie', 'bar'],
      'scatter with lines': ['line'],
      'bubble': ['point'],
      'stock, open-high-low-close': ['candlestick'],
      // The volume is a bar layer of its own beside the prices.
      'stock, volume-open-high-low-close': ['candlestick', 'bar'],
      // Candles with no open: MAIDR announces high, low and close.
      'stock, high-low-close': ['candlestick'],
      'stock, volume-high-low-close': ['candlestick', 'bar'],
      'surface and contour': ['heat'],
      // Binned by category, a histogram is a bar of each category's total.
      'histogram': ['hist', 'bar'],
      // The sorted bars, and the cumulative percentage as a line over them.
      'pareto': ['bar', 'line'],
      'box and whisker': ['box'],
      // A stacked line is drawn at each series' running total: a stacked area.
      'stacked line': ['stacked_area'],
      '100% stacked line': ['stacked_normalized_area'],
      'map': ['choropleth'],
    },
  },
  'recharts': {
    heading: '## Supported Chart Types',
    column: 0,
    minRows: { stable: 9, experimental: 28 },
    examples: {
      after: '## Data Examples by Chart Type',
      before: '## Multi-Panel (Faceted) Charts',
      level: '###',
      min: 30,
    },
    labels: {
      // The `chartType` prop, which is not always the trace type's name.
      'stacked_bar': ['stacked_bar'],
      'dodged_bar': ['dodged_bar'],
      'normalized_bar': ['stacked_normalized_bar'],
      'diverging_bar': ['diverging_bar'],
      'dot': ['dot'],
      'stacked_area': ['stacked_area'],
      'normalized_area': ['stacked_normalized_area'],
      'polar_area': ['polar_area'],
      'error_bar': ['error_bar'],
      'parallel': ['parallel_coordinates'],
      'boxen': ['boxen'],
      'pr_curve': ['pr_curve'],
      'percentile_band': ['percentile_band'],
      // Example headings
      'dot plot and lollipop chart': ['dot', 'lollipop'],
      'stacked and 100% stacked area': ['stacked_area', 'stacked_normalized_area'],
      'polar area (coxcomb) chart': ['polar_area'],
      'survival curve': ['survival'],
      'volcano and manhattan plots': ['volcano', 'manhattan'],
      'alluvial and sankey diagrams': ['alluvial', 'sankey'],
      'diverging bar chart (population pyramid)': ['diverging_bar'],
      'treemap, sunburst and icicle': ['treemap', 'sunburst', 'icicle'],
      'ridgeline (joy) plot': ['ridgeline'],
      'boxen (letter-value) plot': ['boxen'],
      'composed chart (bar + line)': ['bar', 'line'],
    },
  },
};

/**
 * Which part of a list an entry sits in: one of the two tiers, the single
 * table or ungrouped run of a guide that has not split them, or (for example
 * sections) after the two groups, where only sections covering no type belong.
 */
type Tier = 'stable' | 'experimental' | 'unsplit' | 'outside';

/** One labelled thing in a guide that may carry the mark. */
interface Entry {
  guide: string;
  where: 'table' | 'heading';
  /** The text as written, mark included. */
  text: string;
  tier: Tier;
}

const STABLE = 'Stable chart types';
const EXPERIMENTAL = 'Experimental chart types';

function read(guide: string): string {
  return readFileSync(resolve(__dirname, `../../docs/${guide}.md`), 'utf8');
}

/** A table row's cells, honouring `\|` inside a cell. */
function cells(row: string): string[] {
  return row.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map(cell => cell.trim());
}

/** The label cell of each body row of the first table between `from` and `until`. */
function tableAt(lines: string[], from: number, column: number, until = lines.length): string[] {
  const first = lines.findIndex((line, i) => i > from && line.startsWith('|'));
  if (first < 0 || first >= until)
    return [];
  const rows: string[] = [];
  for (let i = first + 2; i < lines.length && lines[i].startsWith('|'); i++)
    rows.push(cells(lines[i])[column]);
  return rows;
}

/**
 * The supported-types table's rows, by tier, or `undefined` when the guide's
 * heading is missing or its two tier headings are not both there in order.
 */
function tableEntries(guide: string): { text: string; tier: Tier }[] | undefined {
  const { heading, column } = GUIDES[guide];
  const lines = read(guide).split('\n');
  const start = lines.indexOf(heading);
  if (start < 0)
    return undefined;
  const level = heading.split(' ')[0];
  const end = lines.findIndex((line, i) => i > start && new RegExp(`^#{1,${level.length}} `).test(line));
  const section = end < 0 ? lines.length : end;
  const find = (title: string): number => lines.findIndex((line, i) => i > start && i < section && line === `${level}# ${title}`);
  const stable = find(STABLE);
  const experimental = find(EXPERIMENTAL);
  if (stable < 0 && experimental < 0)
    return tableAt(lines, start, column).map(text => ({ text, tier: 'unsplit' }));
  if (stable < 0 || experimental < stable)
    return undefined;
  return [
    ...tableAt(lines, stable, column, experimental).map(text => ({ text, tier: 'stable' as const })),
    ...tableAt(lines, experimental, column, section).map(text => ({ text, tier: 'experimental' as const })),
  ];
}

/**
 * The example headings, without their `#`s, by tier, or `undefined` when the
 * section is missing or its two grouping headings are not both there in order.
 */
function exampleEntries(guide: string): { text: string; tier: Tier }[] | undefined {
  const { after, before, level } = GUIDES[guide].examples;
  const lines = read(guide).split('\n');
  const start = lines.indexOf(after);
  const end = lines.indexOf(before);
  if (start < 0 || end < start)
    return undefined;
  const region = lines.slice(start + 1, end);
  const stable = region.indexOf(`${level} ${STABLE}`);
  const experimental = region.indexOf(`${level} ${EXPERIMENTAL}`);
  if (stable < 0 && experimental < 0) {
    return region
      .filter(line => line.startsWith(`${level} `))
      .map(line => ({ text: line.slice(level.length + 1), tier: 'unsplit' }));
  }
  if (stable < 0 || experimental < stable)
    return undefined;
  const inner = `${level}# `;
  // The experimental group runs to the next heading at the grouping level.
  // Any other heading at that level is outside both groups, wherever it is.
  const close = region.findIndex((line, i) => i > experimental && line.startsWith(`${level} `));
  const groupEnd = close < 0 ? region.length : close;
  return region.flatMap((line, i): { text: string; tier: Tier }[] => {
    if (i > stable && i < experimental && line.startsWith(inner))
      return [{ text: line.slice(inner.length), tier: 'stable' }];
    if (i > experimental && i < groupEnd && line.startsWith(inner))
      return [{ text: line.slice(inner.length), tier: 'experimental' }];
    if (i !== stable && i !== experimental && line.startsWith(`${level} `))
      return [{ text: line.slice(level.length + 1), tier: 'outside' }];
    return [];
  });
}

function entries(): Entry[] {
  return Object.keys(GUIDES).flatMap(guide => [
    ...(tableEntries(guide) ?? []).map(entry => ({ guide, where: 'table' as const, ...entry })),
    ...(exampleEntries(guide) ?? []).map(entry => ({ guide, where: 'heading' as const, ...entry })),
  ]);
}

/** The label a map is keyed by: no mark, no code quoting, lower case. */
function key(text: string): string {
  return text.replace(MARK, '').replace(/`/g, '').trim().replace(/^'(.*)'$/, '$1').toLowerCase();
}

/** The types an entry covers, or `undefined` when no map knows it. */
function typesOf(entry: Entry): string[] | undefined {
  const label = key(entry.text);
  return GUIDES[entry.guide].labels[label] ?? VOCABULARY[label];
}

function describeEntry(entry: Entry): string {
  return `docs/${entry.guide}.md ${entry.where}: "${entry.text}"`;
}

/** The experimental list in `docs/SCHEMA.md`. */
function experimentalTypes(): Set<string> {
  const start = SCHEMA.indexOf('### Experimental\n');
  const rest = SCHEMA.slice(start + '### Experimental\n'.length);
  return new Set(typesInBackticks(rest.slice(0, rest.indexOf('\n#'))));
}

describe('integration guides\' experimental marks', () => {
  test.each(Object.keys(GUIDES))('finds the whole supported-types table in docs/%s.md', (guide) => {
    const rows = tableEntries(guide);
    const { stable, experimental } = GUIDES[guide].minRows;

    expect(rows).toBeDefined();
    const count = (tier: Tier): number => (rows ?? []).filter(row => row.tier === tier).length;
    if (experimental === 0) {
      expect(count('unsplit')).toBeGreaterThanOrEqual(stable);
    } else {
      expect(count('stable')).toBeGreaterThanOrEqual(stable);
      expect(count('experimental')).toBeGreaterThanOrEqual(experimental);
    }
  });

  test.each(Object.keys(GUIDES))('finds the example headings in docs/%s.md', (guide) => {
    const headings = exampleEntries(guide);

    expect(headings).toBeDefined();
    expect((headings ?? []).length).toBeGreaterThanOrEqual(GUIDES[guide].examples.min);
  });

  test('lists stable types first and experimental ones after, each in its own part', () => {
    // An experimental entry anywhere but the experimental part -- or a stable
    // one inside it -- is the interleaving the split exists to prevent. An
    // unsplit list may hold only stable entries.
    const misplaced = entries()
      .filter(entry => entry.text.endsWith(MARK) !== (entry.tier === 'experimental'))
      .map(entry => `${describeEntry(entry)} (${entry.tier})`);

    expect(misplaced).toEqual([]);
  });

  test('leaves only sections that cover no type outside the two example groups', () => {
    const stray = entries()
      .filter(entry => entry.tier === 'outside' && (typesOf(entry) ?? []).length > 0)
      .map(describeEntry);

    expect(stray).toEqual([]);
  });

  test('knows which types every row and example heading covers', () => {
    const unknown = entries().filter(entry => typesOf(entry) === undefined).map(describeEntry);

    expect(unknown).toEqual([]);
  });

  test('names only declarable types', () => {
    const declarable = new Set(declarableTypes());
    const mapped = [
      ...Object.values(VOCABULARY),
      ...Object.values(GUIDES).flatMap(guide => Object.values(guide.labels)),
    ].flat();

    const stray = mapped.filter(type => !declarable.has(type));

    expect(stray).toEqual([]);
  });

  test('marks a row or heading exactly when every type it covers is experimental', () => {
    const experimental = experimentalTypes();

    const wrong = entries().filter((entry) => {
      const types = typesOf(entry) ?? [];
      const expected = types.length > 0 && types.every(type => experimental.has(type));
      return entry.text.endsWith(MARK) !== expected;
    }).map(describeEntry);

    expect(wrong).toEqual([]);
  });
});
