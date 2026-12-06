import type { ExampleCase } from '../utils/library-examples';
import { expect, test } from '@playwright/test';
import { LibraryExamplePage } from '../page-objects/plots/libraryExample-page';
import { describeExamples } from '../utils/library-examples';

/**
 * The Highcharts adapter's example pages, `examples/highcharts-*.html`, one
 * row per chart. See `e2e_tests/utils/library-examples.ts` for what each row
 * checks.
 *
 * The pages load Highcharts 13.1.1 and its modules from jsDelivr, and the
 * choropleth its map from `@highcharts/map-collection` there too, as a
 * reader's browser does. Not from code.highcharts.com: it refuses requests
 * with no Referer, which a page opened from a file never sends (see the CDN
 * note in `docs/highcharts.md`). Highcharts is not a dependency of this
 * repository, so these tests need the network, which CI has. They need
 * `dist/maidr.js` and `dist/highcharts.js`
 * (`node scripts/build.js core highcharts`).
 */

const POINT = '.highcharts-point';

const CASES: ExampleCase[] = [
  {
    page: 'highcharts-area',
    id: 'area-chart',
    type: 'Stacked Area Chart',
    title: 'World Population by Region',
    marks: POINT,
    // America is drawn last, so its markers follow the other three bands'.
    steps: [
      { keys: ['ArrowRight'], heard: 'Year is 1750, Population (millions) is 18, Band is America, Total is 789, 2.3% of it', mark: 18 },
      { keys: ['ArrowRight'], heard: 'Year is 1800, Population (millions) is 31, Band is America, Total is 976, 3.2% of it', mark: 19 },
    ],
  },
  {
    page: 'highcharts-bar',
    id: 'bar-chart',
    type: 'Bar Chart',
    title: 'Number of Tips by Day',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Day is Monday, Count is 20', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Day is Tuesday, Count is 14', mark: 1 },
    ],
  },
  {
    // The curve has no markers of its own to match the outline to.
    page: 'highcharts-bellcurve',
    id: 'bellcurve-chart',
    type: 'Smooth Line Chart',
    title: 'Sepal Length, with a Fitted Normal Curve',
    steps: [
      { keys: ['ArrowRight'], heard: 'Sepal length (cm) is 2.36, Density is 0.0127' },
      { keys: ['ArrowRight'], heard: 'Sepal length (cm) is 2.48, Density is 0.0327' },
    ],
  },
  {
    // A box is entered at its lower outliers, which this chart has none of.
    page: 'highcharts-box',
    id: 'box-chart',
    type: 'Box Plot',
    title: 'Iris Sepal Length Distribution',
    marks: '.highcharts-point path',
    steps: [
      { keys: ['ArrowRight'], heard: 'Species is Setosa, no Lower outlier(s) for Sepal Length (cm)', bare: true },
      { keys: ['ArrowUp'], heard: 'Species is Setosa, Minimum Sepal Length (cm) is 2.3', mark: 3 },
    ],
  },
  {
    page: 'highcharts-bump',
    id: 'bump-chart',
    type: 'Bump Chart',
    title: 'League Position by Matchday',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: 'X is MD1, Position is 1, Competitor is Ajax', mark: 0 },
      { keys: ['ArrowRight'], heard: 'X is MD2, Position is 2, Competitor is Ajax, Places lost is 1', mark: 1 },
    ],
  },
  {
    // MAIDR draws its own line at the close, which no Highcharts mark matches.
    page: 'highcharts-candlestick',
    id: 'candlestick-chart',
    type: 'Candlestick Chart',
    title: 'Stock Price',
    steps: [
      { keys: ['ArrowRight'], heard: 'Date is 2024-01-02, close Price ($) is 152.5, trend is bull' },
      { keys: ['ArrowRight'], heard: 'Date is 2024-01-03, close Price ($) is 151, trend is bear' },
    ],
  },
  {
    page: 'highcharts-chord',
    id: 'chord-chart',
    type: 'Chord Diagram',
    title: 'Migration Between Regions',
    steps: [
      { keys: ['ArrowRight'], heard: 'Node is Africa, Weight is 63, Splits into is 2' },
      { keys: ['ArrowRight'], heard: 'Node is Europe, Weight is 114, Along is Africa to Europe, 41, 65.1% of Africa, In and out is 114, 52, Splits into is 2' },
    ],
  },
  {
    page: 'highcharts-diverging',
    id: 'diverging-chart',
    type: 'Diverging Bar Chart',
    title: 'Population by Age Band',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Y is 0-9, Population (thousands) is 2100, Series is Men', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Y is 0-9, Population (thousands) is 2000, Series is Women', mark: 7 },
    ],
  },
  {
    page: 'highcharts-dodged',
    id: 'dodged-chart',
    type: 'Dodged Bar Chart',
    title: 'Quarterly Sales by Product',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Quarter is Q1, Revenue ($M) is 20, Series is Product A', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Quarter is Q2, Revenue ($M) is 14, Series is Product A', mark: 1 },
    ],
  },
  {
    page: 'highcharts-dot',
    id: 'dot-chart',
    type: 'Dot Plot',
    title: 'Median Annual Pay by Occupation',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Occupation is Nurse, Median pay ($000) is 61', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Occupation is Teacher, Median pay ($000) is 54', mark: 1 },
    ],
  },
  {
    // Each country's two ends: 1990 is the low marker, 2020 the high one.
    page: 'highcharts-dumbbell',
    id: 'dumbbell-chart',
    type: 'Dumbbell Chart',
    title: 'Life Expectancy, 1990 vs 2020',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Y is Norway, 1990 Years is 76.5, Increase is 6.7', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Y is Norway, 2020 Years is 83.2, Increase is 6.7', mark: 5 },
    ],
  },
  {
    page: 'highcharts-errorbar',
    id: 'errorbar-chart',
    type: 'Error Bar Chart',
    title: 'Average Monthly Rainfall',
    marks: '.highcharts-errorbar-series .highcharts-point',
    steps: [
      { keys: ['ArrowRight'], heard: 'X is Jan, value Rainfall (mm) is 49.9', mark: 0 },
      { keys: ['ArrowRight'], heard: 'X is Feb, value Rainfall (mm) is 71.5', mark: 1 },
    ],
  },
  {
    // Right walks a study's interval; the whole interval stays outlined.
    page: 'highcharts-forest',
    id: 'forest-chart',
    type: 'Forest Plot',
    title: 'Effect of the intervention on relapse',
    marks: '.highcharts-errorbar-series .highcharts-point',
    steps: [
      { keys: ['ArrowRight'], heard: 'Y is Adams 2016, estimate Odds ratio is 1.24, Weight is 14.0%, crosses the null', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Y is Adams 2016, upper bound Odds ratio is 1.69', mark: 0 },
    ],
  },
  {
    // A funnel's stages run down the page.
    page: 'highcharts-funnel',
    id: 'funnel-chart',
    type: 'Funnel Chart',
    title: 'Sales Funnel',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Stage is Website visits, Count is 15,654', mark: 0 },
      { keys: ['ArrowDown'], heard: 'Stage is Downloads, Count is 4064, Retained is 26.0%, Entered is 15,654, 26.0% of it', mark: 1 },
    ],
  },
  {
    page: 'highcharts-gantt',
    id: 'gantt-chart',
    type: 'Gantt Chart',
    title: 'Release Plan',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Task is Design, Wireframes, Date is Jan 1, 2024 through Jan 5, 2024, Length is 4 days', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Task is Design, Revisions, Date is Jan 11, 2024 through Jan 13, 2024, Length is 2 days', mark: 2 },
    ],
  },
  {
    page: 'highcharts-gauge',
    id: 'gauge-chart',
    type: 'Gauge',
    title: 'Speedometer',
    marks: '.highcharts-dial',
    steps: [
      { keys: ['ArrowRight'], heard: 'Measure is Speed, brisk km/h is 138, Range is 0 to 200', mark: 0 },
    ],
  },
  {
    // The second chart on the gauge page, a bullet.
    page: 'highcharts-gauge',
    id: 'bullet-chart',
    type: 'Gauge',
    title: 'Revenue Against Target',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Measure is Revenue, good USD (thousands) is 275, Range is 0 to 300, Target is 250', mark: 0 },
    ],
  },
  {
    // Four charts in one figure: Enter goes into the first.
    page: 'highcharts-grid',
    id: 'sales-grid',
    type: 'Multi-panel figure',
    title: 'Quarterly Sales by Region',
    marks: POINT,
    steps: [
      { keys: ['Enter'], heard: 'Entered subplot 1 of 4, North, bar plot.', bare: true },
      { keys: ['ArrowRight'], heard: 'Quarter is Q1, Sales ($K) is 42', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Quarter is Q2, Sales ($K) is 51', mark: 1 },
    ],
  },
  {
    // Highcharts orders the cells a column at a time, three to a column.
    page: 'highcharts-heatmap',
    id: 'heatmap-chart',
    type: 'Heatmap',
    title: 'Activity Heatmap',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: 'X is Mon, Values is Morning, Activity is 1', mark: 0 },
      { keys: ['ArrowRight'], heard: 'X is Tue, Values is Morning, Activity is 20', mark: 3 },
    ],
  },
  {
    page: 'highcharts-hexbin',
    id: 'hexbin-chart',
    type: 'Hexbin Plot',
    title: 'Observations per Hexagonal Bin',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Column is 0, Row is 0, Count is 4', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Column is 1, Row is 0, Count is 11', mark: 1 },
    ],
  },
  {
    // The page draws a new random sample each time it loads.
    page: 'highcharts-histogram',
    id: 'histogram-chart',
    type: 'Histogram',
    title: 'Distribution of Values',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: /^Value is -?\d+(\.\d+)? through -?\d+(\.\d+)?, Count is \d+$/, mark: 0 },
      { keys: ['ArrowRight'], heard: /^Value is -?\d+(\.\d+)? through -?\d+(\.\d+)?, Count is \d+$/, mark: 1 },
    ],
  },
  {
    page: 'highcharts-line',
    id: 'line-chart',
    type: 'Line Chart',
    title: 'Weekly Sales Comparison',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Week is W1, Sales ($K) is 10, Group is Series A', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Week is W2, Sales ($K) is 15, Group is Series A', mark: 1 },
    ],
  },
  {
    page: 'highcharts-lollipop',
    id: 'lollipop-chart',
    type: 'Lollipop Chart',
    title: 'Average Monthly Temperature in Oslo',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Month is Jan, Temperature (°C) is -4.3', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Month is Feb, Temperature (°C) is -3.9', mark: 1 },
    ],
  },
  {
    page: 'highcharts-manhattan',
    id: 'manhattan-chart',
    type: 'Manhattan Plot',
    title: 'Genome-wide Association',
    marks: POINT,
    braille: 'Braille is not supported for plot type: manhattan',
    steps: [
      { keys: ['ArrowRight'], heard: 'Genomic position (Mb) is 12, -log10 p is 2.1, Name is rs1042522, Region is chr1, Threshold is not cleared', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Genomic position (Mb) is 48, -log10 p is 8.4, Name is rs1801133, Region is chr1, Threshold is cleared', mark: 1 },
    ],
  },
  {
    page: 'highcharts-network',
    id: 'network-chart',
    type: 'Network Diagram',
    title: 'Who Worked With Whom',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Node is Grace, Links is 3, Linked to is Alan, Ada, Katherine', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Node is Alan, Links is 3, Linked to is Grace, Claude, Ada', mark: 1 },
    ],
  },
  {
    // Product C is the third series: four quarters each, after the first two.
    page: 'highcharts-normalized',
    id: 'normalized-chart',
    type: 'Normalized Stacked Bar Chart',
    title: 'Quarterly Revenue Share by Product',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Quarter is Q1, Share of Revenue (%) is 25.53, Series is Product C', mark: 8 },
      { keys: ['ArrowRight'], heard: 'Quarter is Q2, Share of Revenue (%) is 33.33, Series is Product C', mark: 9 },
    ],
  },
  {
    page: 'highcharts-panes',
    id: 'panes-chart',
    type: 'Multi-panel figure',
    title: 'ACME Stock — Price and Volume',
    marks: POINT,
    steps: [
      { keys: ['Enter'], heard: 'Entered subplot 1 of 2, Price, single line plot.', bare: true },
      { keys: ['ArrowRight'], heard: 'Day is Mon, Price ($) is 150, Group is Price', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Day is Tue, Price ($) is 152, Group is Price', mark: 1 },
    ],
  },
  {
    page: 'highcharts-parallel',
    id: 'parallel-chart',
    type: 'Parallel Coordinates Plot',
    title: 'Cars',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Axis is Miles per gallon, Value is 33, Observation is Datsun 710', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Axis is Cylinders, Value is 4, Observation is Datsun 710, intersection at (Datsun 710, VW Rabbit, Ford Pinto)', mark: 1 },
    ],
  },
  {
    page: 'highcharts-pareto',
    id: 'pareto-chart',
    type: 'Bar Chart',
    title: 'Reported Defects by Cause',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Cause is Assembly, Defects is 80', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Cause is Material, Defects is 60', mark: 1 },
    ],
  },
  {
    page: 'highcharts-pie',
    id: 'pie-chart',
    type: 'Pie Chart',
    title: 'Units Sold by Fruit',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Label is Apples, Value is 30, Percentage is 26.1%', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Label is Bananas, Value is 50, Percentage is 43.5%', mark: 1 },
    ],
  },
  {
    page: 'highcharts-radar',
    id: 'radar-chart',
    type: 'Radar Chart',
    title: 'Budget vs Spending',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: 'X is Sales, USD is 43,000, Series is Allocated Budget', mark: 0 },
      { keys: ['ArrowRight'], heard: 'X is Marketing, USD is 19,000, Series is Allocated Budget', mark: 1 },
    ],
  },
  {
    // The second chart on the radar page, a wind rose.
    page: 'highcharts-radar',
    id: 'windrose-chart',
    type: 'Polar Area Chart',
    title: 'Wind Frequency by Direction',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: 'X is N, Frequency (%) is 3.2, Series is Frequency', mark: 0 },
      { keys: ['ArrowRight'], heard: 'X is NE, Frequency (%) is 5.1, Series is Frequency', mark: 1 },
    ],
  },
  {
    page: 'highcharts-sankey',
    id: 'sankey-chart',
    type: 'Sankey Diagram',
    title: 'Where the Energy Goes',
    steps: [
      { keys: ['ArrowRight'], heard: 'Node is Coal, Weight is 34' },
      { keys: ['ArrowRight'], heard: 'Node is Electricity, Weight is 85, Along is Coal to Electricity, 34, 100.0% of Coal, In and out is 85, 85, Splits into is 3' },
    ],
  },
  {
    // Two of the first column's points share a sepal length.
    page: 'highcharts-scatter',
    id: 'scatter-chart',
    type: 'Scatter Plot',
    title: 'Iris Sepal vs Petal Length',
    marks: POINT,
    braille: 'Braille is not supported for plot type: point',
    steps: [
      { keys: ['ArrowRight'], heard: 'Sepal Length (cm) is 4.6, Petal Length (cm) are 1.4, 1.5', mark: 3 },
      { keys: ['ArrowRight'], heard: 'Sepal Length (cm) is 4.7, Petal Length (cm) is 1.3', mark: 2 },
    ],
  },
  {
    page: 'highcharts-stacked',
    id: 'stacked-chart',
    type: 'Stacked Bar Chart',
    title: 'Quarterly Revenue Breakdown',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Quarter is Q1, Revenue ($M) is 12, Series is Product C', mark: 8 },
      { keys: ['ArrowRight'], heard: 'Quarter is Q2, Revenue ($M) is 16, Series is Product C', mark: 9 },
    ],
  },
  {
    page: 'highcharts-sunburst',
    id: 'sunburst-chart',
    type: 'Sunburst Chart',
    title: 'Global Energy Supply by Source',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Node is Fossil, Value is 81, Share of total is 78.6%, Children is 3', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Node is Renewable, Value is 12, Share of total is 11.7%, Children is 3', mark: 1 },
    ],
  },
  {
    // Both arms start at 1, on the same spot.
    page: 'highcharts-survival',
    id: 'survival-chart',
    type: 'Survival Curve',
    title: 'Overall survival by treatment arm',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Months since randomisation is 0, Survival probability is 1, Arm is Treated, intersection at (Treated, Control), interval 1 through 1' },
      { keys: ['ArrowRight'], heard: 'Months since randomisation is 3, Survival probability is 0.94, Arm is Treated, interval 0.88 through 0.99', mark: 1 },
    ],
  },
  {
    page: 'highcharts-timeline',
    id: 'timeline-chart',
    type: 'Timeline',
    title: 'Milestones in Space Exploration',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Event is First artificial satellite, 1957 Sputnik 1', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Event is First human spaceflight, 1961 Vostok 1', mark: 1 },
    ],
  },
  {
    page: 'highcharts-treemap',
    id: 'treemap-chart',
    type: 'Treemap',
    title: 'Population by Region (millions)',
    steps: [
      { keys: ['ArrowRight'], heard: 'Node is Europe, Value is 197, Share of total is 5.3%, Children is 3' },
      { keys: ['ArrowRight'], heard: 'Node is Asia, Value is 2945, Share of total is 79.9%, Children is 3' },
    ],
  },
  {
    page: 'highcharts-variwide',
    id: 'variwide-chart',
    type: 'Mosaic Plot',
    title: 'GDP per Capita, Column Width by Population',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Country is Norway, GDP per capita (US$ thousands) is 42, Series is GDP per capita, Share of all is 3.9%', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Country is Germany, GDP per capita (US$ thousands) is 39, Series is GDP per capita, Share of all is 60.6%', mark: 1 },
    ],
  },
  {
    page: 'highcharts-volcano',
    id: 'volcano-chart',
    type: 'Volcano Plot',
    title: 'Differential Expression',
    marks: POINT,
    braille: 'Braille is not supported for plot type: volcano',
    steps: [
      { keys: ['ArrowRight'], heard: 'log2 fold change is -3.1, -log10 p is 6.7, Name is TP53, Region is Down-regulated, Threshold is cleared', mark: 5 },
      { keys: ['ArrowRight'], heard: 'log2 fold change is -2.2, -log10 p is 3.9, Name is PTEN, Region is Down-regulated, Threshold is cleared', mark: 6 },
    ],
  },
  {
    page: 'highcharts-waterfall',
    id: 'waterfall-chart',
    type: 'Waterfall Chart',
    title: 'Company Profit',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: 'X is Start, increase USD (thousands) is 120, Running total is 120', mark: 0 },
      { keys: ['ArrowRight'], heard: 'X is Product Revenue, increase USD (thousands) is 569, Running total is 689', mark: 1 },
    ],
  },
  {
    page: 'highcharts-wordcloud',
    id: 'wordcloud-chart',
    type: 'Word Cloud',
    title: 'Most Common Words in the Corpus',
    marks: POINT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Term is accessibility, Weight is 42', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Term is sonification, Weight is 31', mark: 1 },
    ],
  },
  {
    // The reader starts in the south-west; Right moves east, to the next
    // state with data. The marks are in the page's data order.
    page: 'highcharts-choropleth',
    id: 'choropleth-chart',
    type: 'Choropleth Map',
    title: 'Population density by state',
    marks: '.highcharts-point',
    steps: [
      { keys: ['ArrowRight'], heard: 'Region is California, Value is 97.6', mark: 10 },
      { keys: ['ArrowRight'], heard: 'Region is New Mexico, Value is 6.7', mark: 18 },
    ],
  },
];

test.describe('Highcharts examples', () => {
  describeExamples(CASES, (chart, example) => chart.open(`examples/${example.page}.html`, example.id));
});

// #1809: MAIDR copies the mark when the reader reaches it, so a reader who
// presses a key while Highcharts is still animating the chart in keeps an
// outline where the mark was. When #1809 is fixed this turns red: drop the
// `test.fail` then.
test.fail('pie: a key pressed while the chart animates in outlines the slice announced', async ({ page }) => {
  const chart = new LibraryExamplePage(page);
  await chart.openWhileDrawing('examples/highcharts-pie.html', 'pie-chart');
  await chart.enter();

  const apples = await chart.step('ArrowRight');
  await chart.waitUntilStill();
  const outline = await chart.read();
  const slice = await chart.markBox('.highcharts-point', 0);

  expect(apples.text).toBe('Label is Apples, Value is 30, Percentage is 26.1%');
  expect(outline.box).not.toBeNull();
  const box = outline.box as NonNullable<typeof outline.box>;
  const off = Math.max(
    Math.abs(box.x + box.width / 2 - (slice.x + slice.width / 2)),
    Math.abs(box.y + box.height / 2 - (slice.y + slice.height / 2)),
  );
  expect(off, 'the outline is not on the Apples slice').toBeLessThanOrEqual(4);
});
