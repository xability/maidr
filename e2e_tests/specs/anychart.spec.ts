import type { ExampleCase } from '../utils/library-examples';
import { test } from '@playwright/test';
import { describeExamples } from '../utils/library-examples';

/**
 * The AnyChart adapter's example pages, `examples/anychart/*.html` and
 * `examples/anychart-bindable.html`, one row per chart. See
 * `e2e_tests/utils/library-examples.ts` for what each row checks.
 *
 * AnyChart's SVG carries no classes of its own, so a row's marks are the
 * elements the adapter stamps for each point (`data-maidr-anychart-*`), and
 * the index is the point's place in the page's own data. Where MAIDR draws
 * the outline itself, as the dumbbell's ends, there is no mark to match.
 *
 * The pages load AnyChart 8.13.0, and the choropleth its map data, from
 * cdn.anychart.com, as a reader's browser does. AnyChart is not a
 * dependency of this repository, so these tests need the network, which CI
 * has. They need `dist/maidr.js` and `dist/anychart.js`
 * (`node scripts/build.js core anychart`).
 */

const CASES: ExampleCase[] = [
  {
    // anychart.bar() draws its bars on their side: Down walks the days.
    page: 'anychart-bindable',
    id: 'anychart-bar',
    type: 'Bar Chart',
    title: 'The Number of Tips by Day',
    marks: '[data-maidr-anychart-bar]',
    steps: [
      { keys: ['ArrowRight'], heard: 'Day is Sat, Count is 87', mark: 0 },
      { keys: ['ArrowDown'], heard: 'Day is Sun, Count is 76', mark: 1 },
    ],
  },
  {
    page: 'anychart/bar',
    id: 'anychart-bar',
    type: 'Bar Chart',
    title: 'The Number of Tips by Day',
    marks: '[data-maidr-anychart-bar]',
    steps: [
      { keys: ['ArrowRight'], heard: 'Day is Sat, Count is 87', mark: 0 },
      { keys: ['ArrowDown'], heard: 'Day is Sun, Count is 76', mark: 1 },
    ],
  },
  {
    // Tablet is the page's third series and the bottom band.
    page: 'anychart/area',
    id: 'anychart-area',
    type: 'Stacked Area Chart',
    title: 'Sessions by device',
    marks: '[data-maidr-anychart-line-point^="2-"]',
    steps: [
      { keys: ['ArrowRight'], heard: 'Year is 2019, Sessions (thousands) is 9, Band is Tablet, Total is 69, 13.0% of it', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Year is 2020, Sessions (thousands) is 11, Band is Tablet, Total is 91, 12.1% of it', mark: 1 },
    ],
  },
  {
    // A box is entered at its lower outliers, which this chart has none of.
    page: 'anychart/box',
    id: 'anychart-box',
    type: 'Box Plot',
    title: 'Distribution Summary',
    marks: '[data-maidr-anychart-box="0-0"][data-maidr-anychart-box-part="min"]',
    steps: [
      { keys: ['ArrowRight'], heard: 'Group is Set A, no Lower outlier(s) for Value', bare: true },
      { keys: ['ArrowUp'], heard: /^Group is Set A, Minimum Value is -?\d/, mark: 0 },
    ],
  },
  {
    page: 'anychart/candlestick',
    id: 'anychart-candlestick',
    type: 'Candlestick Chart',
    title: 'Daily OHLC Prices',
    steps: [
      { keys: ['ArrowRight'], heard: 'Date is 2024-01-01, close Price (USD) is 108, trend is bull' },
      { keys: ['ArrowRight'], heard: 'Date is 2024-01-02, close Price (USD) is 112, trend is bull' },
    ],
  },
  {
    page: 'anychart/diverging',
    id: 'anychart-diverging',
    type: 'Diverging Bar Chart',
    title: 'Population by age band',
    steps: [
      { keys: ['ArrowRight'], heard: 'Age band is 0-14, People is 1,240,000, Series is Male' },
      { keys: ['ArrowRight'], heard: 'Age band is 0-14, People is 1,185,000, Series is Female' },
    ],
  },
  {
    page: 'anychart/dotplot',
    id: 'anychart-dotplot',
    type: 'Dot Plot',
    title: 'Commute mode share',
    marks: '[data-maidr-anychart-point]',
    steps: [
      { keys: ['ArrowRight'], heard: 'Mode is Cycling, Share (%) is 41', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Mode is Walking, Share (%) is 33', mark: 1 },
    ],
  },
  {
    // AnyChart draws a range bar; MAIDR outlines each end with a dot of its own.
    page: 'anychart/dumbbell',
    id: 'anychart-dumbbell',
    type: 'Dumbbell Chart',
    title: 'Life expectancy, 1990 against 2019',
    steps: [
      { keys: ['ArrowRight'], heard: 'Country is Norway, Low Years is 74.9, Increase is 8.3' },
      { keys: ['ArrowRight'], heard: 'Country is Japan, Low Years is 71.9, Increase is 12.7' },
    ],
  },
  {
    page: 'anychart/funnel',
    id: 'anychart-funnel',
    type: 'Funnel Chart',
    title: 'Checkout funnel',
    marks: '[data-maidr-anychart-funnel-stage]',
    steps: [
      { keys: ['ArrowRight'], heard: 'Stage is Visited the site, Visitors is 24,000', mark: 0 },
      { keys: ['ArrowDown'], heard: 'Stage is Viewed a product, Visitors is 9800, Retained is 40.8%, Entered is 24,000, 40.8% of it', mark: 1 },
    ],
  },
  {
    // The page gives the chart no title.
    page: 'anychart/gantt',
    id: 'anychart-gantt',
    type: 'Gantt Chart',
    marks: '[data-maidr-anychart-task-bar]',
    steps: [
      { keys: ['ArrowRight'], heard: 'Task is Design, Date is 1/8/2024 through 2/5/2024, Length is 28 days', mark: 0 },
      { keys: ['ArrowDown'], heard: 'Task is User research, Date is 1/8/2024 through 1/22/2024, Length is 14 days', mark: 1 },
    ],
  },
  {
    // Gemini is the bottom row, where the reader starts, and the page's
    // third: its cells follow GPT-4's and Claude's four each.
    page: 'anychart/heatmap',
    id: 'anychart-heatmap',
    type: 'Heatmap',
    title: 'Model Scores by Task',
    marks: '[data-maidr-anychart-heatmap-cell]',
    steps: [
      { keys: ['ArrowRight'], heard: 'Task is Math, Model is Gemini, Level is 86', mark: 8 },
      { keys: ['ArrowRight'], heard: 'Task is Code, Model is Gemini, Level is 84', mark: 9 },
    ],
  },
  {
    page: 'anychart/line',
    id: 'anychart-line',
    type: 'Line Chart',
    title: 'Average Daily Sales',
    marks: '[data-maidr-anychart-line-point]',
    steps: [
      { keys: ['ArrowRight'], heard: 'Day is Mon, Sales (thousands) is 4.2', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Day is Tue, Sales (thousands) is 5.1', mark: 1 },
    ],
  },
  {
    page: 'anychart/lollipop',
    id: 'anychart-lollipop',
    type: 'Lollipop Chart',
    title: 'Language satisfaction',
    marks: '[data-maidr-anychart-line-point]',
    steps: [
      { keys: ['ArrowRight'], heard: 'Language is Rust, Satisfied (%) is 87', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Language is TypeScript, Satisfied (%) is 72', mark: 1 },
    ],
  },
  {
    page: 'anychart/mosaic',
    id: 'anychart-mosaic',
    type: 'Mosaic Plot',
    title: 'Titanic survival by class',
    steps: [
      { keys: ['ArrowRight'], heard: 'Class is First, Passengers is 122, Series is Died, Share of all is 24.7%' },
      { keys: ['ArrowRight'], heard: 'Class is Second, Passengers is 167, Series is Died, Share of all is 21.7%' },
    ],
  },
  {
    // Four charts in one figure: Enter goes into the first.
    page: 'anychart/multipanel',
    id: 'sales-by-quarter',
    type: 'Multi-panel figure',
    title: 'Sales by Quarter',
    steps: [
      { keys: ['Enter'], heard: /^Entered subplot 1 of 4, Q1 Sales/, bare: true },
      { keys: ['ArrowRight'], heard: /is \d/ },
      { keys: ['ArrowRight'], heard: /is \d/ },
    ],
  },
  {
    page: 'anychart/pie',
    id: 'anychart-pie',
    type: 'Pie Chart',
    title: 'Fruit Sales by Variety',
    marks: '[data-maidr-anychart-pie-slice]',
    steps: [
      { keys: ['ArrowRight'], heard: 'Fruit is Apples, Units sold is 30, Percentage is 26.8%', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Fruit is Bananas, Units sold is 50, Percentage is 44.6%', mark: 1 },
    ],
  },
  {
    page: 'anychart/radar',
    id: 'anychart-radar',
    type: 'Radar Chart',
    title: 'Vehicle profile',
    marks: '[data-maidr-anychart-spoke]',
    steps: [
      { keys: ['ArrowRight'], heard: 'Attribute is Speed, Score is 7', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Attribute is Power, Score is 4', mark: 1 },
    ],
  },
  {
    page: 'anychart/sankey',
    id: 'anychart-sankey',
    type: 'Sankey Diagram',
    title: 'Energy flow',
    steps: [
      { keys: ['ArrowRight'], heard: 'Source is Coal, Energy (PJ) is 56, Splits into is 3' },
      { keys: ['ArrowRight'], heard: 'Source is Electricity, Energy (PJ) is 46, Along is Coal to Electricity, 34, 60.7% of Coal, In and out is 46, 46, Splits into is 2' },
    ],
  },
  {
    page: 'anychart/scatter',
    id: 'anychart-scatter',
    type: 'Scatter Plot',
    title: 'Sample Scatter Plot',
    marks: '[data-maidr-anychart-point]',
    braille: 'Braille is not supported for plot type: point',
    steps: [
      { keys: ['ArrowRight'], heard: 'X Value is 1.1, Y Value is 2.3', mark: 0 },
      { keys: ['ArrowRight'], heard: 'X Value is 2.4, Y Value is 3.9', mark: 1 },
    ],
  },
  {
    page: 'anychart/waterfall',
    id: 'anychart-waterfall',
    type: 'Waterfall Chart',
    title: 'Budget bridge',
    marks: '[data-maidr-anychart-waterfall-step]',
    steps: [
      { keys: ['ArrowRight'], heard: 'Step is Opening, total Amount (thousands) is 1200, Running total is 1200', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Step is Marketing, decrease Amount (thousands) is -250, Running total is 950', mark: 1 },
    ],
  },
  {
    page: 'anychart/wordcloud',
    id: 'anychart-wordcloud',
    type: 'Word Cloud',
    title: 'Terms in the issue tracker',
    marks: '[data-maidr-anychart-word]',
    steps: [
      { keys: ['ArrowRight'], heard: 'Term is accessibility, Mentions is 142', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Term is sonification, Mentions is 118', mark: 1 },
    ],
  },
  {
    // The reader starts in the south-west; Right moves east. Its map data
    // is not on npm, so this row has only run in CI, which does not say
    // which of the two neighbours it reached.
    page: 'anychart/choropleth',
    id: 'anychart-choropleth',
    type: 'Choropleth Map',
    title: 'Installed solar capacity by state',
    steps: [
      { keys: ['ArrowRight'], heard: 'Region is California, Value is 68.3' },
      { keys: ['ArrowRight'], heard: /^Region is (Nevada, Value is 42\.1|Arizona, Value is 31\.4)$/ },
    ],
  },
];

test.describe('AnyChart examples', () => {
  describeExamples(CASES, (chart, example) => chart.open(`examples/${example.page}.html`, example.id));
});
