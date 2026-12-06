import type { ExampleCase } from '../utils/library-examples';
import { test } from '@playwright/test';
import { describeExamples } from '../utils/library-examples';

/**
 * The Recharts example app, one row per example. See
 * `e2e_tests/utils/library-examples.ts` for what each row checks.
 *
 * The page is the Vite build of `examples/recharts`, a single file that
 * bundles Recharts and the adapter from `src/`, so it loads nothing from the
 * network. Build it first with `npm run build:recharts-example`. Where
 * Recharts draws no mark of its own for a point -- a dumbbell's ends, a
 * parallel coordinates line, a ridge -- MAIDR draws the outline itself and
 * the row matches no mark.
 */

const PAGE = 'examples/recharts/dist/index.html';

const BAR = '.recharts-rectangle';
const DOT = '.recharts-dot';
const SYMBOL = '.recharts-symbols';
const SECTOR = '.recharts-sector';

const CASES: ExampleCase[] = [
  {
    page: 'Bar Chart',
    id: 'bar-example',
    type: 'Bar Chart',
    title: 'Quarterly Revenue',
    marks: BAR,
    steps: [
      { keys: ['ArrowRight'], heard: 'Quarter is Q1, Revenue ($) is 4200', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Quarter is Q2, Revenue ($) is 5800', mark: 1 },
    ],
  },
  {
    page: 'Stacked Bar',
    id: 'stacked-bar-example',
    type: 'Stacked Bar Chart',
    title: 'Monthly Sales by Category',
    marks: BAR,
    steps: [
      { keys: ['ArrowRight'], heard: 'Month is Jan, Sales ($) is 4000, Series is Electronics', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Month is Feb, Sales ($) is 3000, Series is Electronics', mark: 1 },
    ],
  },
  {
    page: 'Dodged Bar',
    id: 'dodged-bar-example',
    type: 'Dodged Bar Chart',
    title: 'Average Temperature by City',
    marks: BAR,
    steps: [
      { keys: ['ArrowRight'], heard: 'City is New York, Temperature (F) is 55, Series is 2023', mark: 0 },
      { keys: ['ArrowRight'], heard: 'City is Chicago, Temperature (F) is 48, Series is 2023', mark: 1 },
    ],
  },
  {
    page: 'Normalized Bar',
    id: 'normalized-bar-example',
    type: 'Normalized Stacked Bar Chart',
    title: 'Gender Distribution by Department',
    marks: BAR,
    steps: [
      { keys: ['ArrowRight'], heard: 'Department is Engineering, Percentage (%) is 68, Series is Male', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Department is Marketing, Percentage (%) is 42, Series is Male', mark: 1 },
    ],
  },
  {
    // Women's bars follow all six of Men's.
    page: 'Diverging Bar',
    id: 'diverging-example',
    type: 'Diverging Bar Chart',
    title: 'Population by Age Band',
    marks: BAR,
    steps: [
      { keys: ['ArrowRight'], heard: 'Age band is 0-9, People is 2,140,000, Series is Men', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Age band is 0-9, People is 2,040,000, Series is Women', mark: 6 },
    ],
  },
  {
    page: 'Waterfall',
    id: 'waterfall-example',
    type: 'Waterfall Chart',
    title: 'ARR Bridge',
    marks: BAR,
    steps: [
      { keys: ['ArrowRight'], heard: 'Step is Opening ARR, total ARR ($k) is 1200, Running total is 1200', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Step is New business, increase ARR ($k) is 450, Running total is 1650', mark: 1 },
    ],
  },
  {
    page: 'Dumbbell',
    id: 'dumbbell-example',
    type: 'Dumbbell Chart',
    title: 'Life Expectancy, 1990 against 2020',
    steps: [
      { keys: ['ArrowRight'], heard: 'Country is Japan, 1990 Years is 78.9, Increase is 5.7' },
      { keys: ['ArrowRight'], heard: 'Country is Spain, 1990 Years is 76.9, Increase is 6.3' },
    ],
  },
  {
    // Tasks run down the page.
    page: 'Gantt',
    id: 'gantt-example',
    type: 'Gantt Chart',
    title: 'Release Plan',
    marks: BAR,
    steps: [
      { keys: ['ArrowRight'], heard: 'Task is Discovery, Interviews, Day is 0 through 6, Length is 6 days', mark: 0 },
      { keys: ['ArrowDown'], heard: 'Task is Design, Wireframes, Day is 4 through 11, Length is 7 days', mark: 1 },
    ],
  },
  {
    page: 'Gauge',
    id: 'gauge-example',
    type: 'Gauge',
    title: 'Net Promoter Score',
    steps: [
      { keys: ['ArrowRight'], heard: 'Measure is Net Promoter Score, good Value is 73, Range is 0 to 100, Target is 80' },
    ],
  },
  {
    page: 'Dot Plot',
    id: 'dot-example',
    type: 'Dot Plot',
    title: 'Median Pay by Role',
    marks: SYMBOL,
    steps: [
      { keys: ['ArrowRight'], heard: 'Role is Nurse, Median pay ($k) is 62', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Role is Teacher, Median pay ($k) is 54', mark: 1 },
    ],
  },
  {
    page: 'Lollipop',
    id: 'lollipop-example',
    type: 'Lollipop Chart',
    title: 'Market Share by Country',
    marks: SYMBOL,
    steps: [
      { keys: ['ArrowRight'], heard: 'Country is Japan, Share (%) is 12', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Country is Brazil, Share (%) is 8', mark: 1 },
    ],
  },
  {
    page: 'Funnel',
    id: 'funnel-example',
    type: 'Funnel Chart',
    title: 'Signup Funnel',
    marks: '.recharts-trapezoid',
    steps: [
      { keys: ['ArrowRight'], heard: 'Stage is Visited, Users is 10,000', mark: 0 },
      { keys: ['ArrowDown'], heard: 'Stage is Signed up, Users is 2400, Retained is 24.0%, Entered is 10,000, 24.0% of it', mark: 1 },
    ],
  },
  {
    page: 'Histogram',
    id: 'histogram-example',
    type: 'Histogram',
    title: 'Exam Score Distribution',
    marks: BAR,
    steps: [
      { keys: ['ArrowRight'], heard: 'Score Range is 0 through 10, Number of Students is 3', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Score Range is 10 through 20, Number of Students is 7', mark: 1 },
    ],
  },
  {
    page: 'Line Chart',
    id: 'line-example',
    type: 'Line Chart',
    title: 'Monthly Active Users',
    marks: DOT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Month is Jan, Active Users is 400', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Month is Feb, Active Users is 600', mark: 1 },
    ],
  },
  {
    page: 'Area Chart',
    id: 'area-example',
    type: 'Area Chart',
    title: 'Monthly Rainfall',
    marks: DOT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Month is Jan, Rainfall (mm) is 80', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Month is Feb, Rainfall (mm) is 65', mark: 1 },
    ],
  },
  {
    page: 'Stacked Area',
    id: 'stacked-area-example',
    type: 'Stacked Area Chart',
    title: 'Sessions by Source',
    marks: DOT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Month is Jan, Sessions is 4000, Band is organic, Total is 8200, 48.8% of it', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Month is Feb, Sessions is 4200, Band is organic, Total is 8200, 51.2% of it', mark: 1 },
    ],
  },
  {
    page: 'Normalized Area',
    id: 'normalized-area-example',
    type: 'Normalized Stacked Area Chart',
    title: 'Visit Share by Device',
    marks: DOT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Quarter is Q1, Visits is 5200, Band is desktop, Total is 9000, 57.8% of it', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Quarter is Q2, Visits is 4800, Band is desktop, Total is 9500, 50.5% of it', mark: 1 },
    ],
  },
  {
    page: 'Radar Chart',
    id: 'radar-example',
    type: 'Radar Chart',
    title: 'Player Attributes',
    marks: DOT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Attribute is Speed, Rating is 90, Series is alice', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Attribute is Power, Rating is 60, Series is alice', mark: 1 },
    ],
  },
  {
    // The reader starts at June, the page's sixth and smallest wedge.
    page: 'Polar Area',
    id: 'coxcomb-example',
    type: 'Polar Area Chart',
    title: 'Deaths by Month',
    marks: SECTOR,
    steps: [
      { keys: ['ArrowRight'], heard: 'Month is Jun, Deaths is 18', mark: 5 },
      { keys: ['ArrowRight'], heard: 'Month is May, Deaths is 27', mark: 4 },
    ],
  },
  {
    page: 'Bump Chart',
    id: 'bump-example',
    type: 'Bump Chart',
    title: 'League Position by Matchday',
    marks: DOT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Matchday is 1, Position is 3, Competitor is arsenal', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Matchday is 2, Position is 1, Competitor is arsenal, Places gained is 2', mark: 1 },
    ],
  },
  {
    page: 'Survival Curve',
    id: 'survival-example',
    type: 'Survival Curve',
    title: 'Overall Survival',
    marks: DOT,
    steps: [
      { keys: ['ArrowRight'], heard: 'Months since randomisation is 0, Survival probability is 1, Arm is Treatment, intersection at (Treatment, Control)', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Months since randomisation is 3, Survival probability is 0.94, Arm is Treatment', mark: 1 },
    ],
  },
  {
    page: 'Scatter Chart',
    id: 'scatter-example',
    type: 'Scatter Plot',
    title: 'Height vs Weight',
    marks: SYMBOL,
    braille: 'Braille is not supported for plot type: point',
    steps: [
      { keys: ['ArrowRight'], heard: 'Height (cm) is 150, Weight (kg) is 50', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Height (cm) is 155, Weight (kg) is 55', mark: 1 },
    ],
  },
  {
    // Read from the left: BRCA1 and PTEN are the page's third and sixth genes.
    page: 'Volcano Plot',
    id: 'volcano-example',
    type: 'Volcano Plot',
    title: 'Differential Expression',
    marks: SYMBOL,
    braille: 'Braille is not supported for plot type: volcano',
    steps: [
      { keys: ['ArrowRight'], heard: 'log2 fold change is -2.1, -log10(p) is 8.7, Name is BRCA1, Threshold is cleared', mark: 2 },
      { keys: ['ArrowRight'], heard: 'log2 fold change is -1.4, -log10(p) is 4.2, Name is PTEN, Threshold is cleared', mark: 5 },
    ],
  },
  {
    page: 'Manhattan Plot',
    id: 'manhattan-example',
    type: 'Manhattan Plot',
    title: 'Genome-Wide Association',
    marks: SYMBOL,
    braille: 'Braille is not supported for plot type: manhattan',
    steps: [
      { keys: ['ArrowRight'], heard: 'Genomic position (Mb) is 0.15, -log10(p) is 9.2, Name is rs1042522, Region is 1, Threshold is cleared', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Genomic position (Mb) is 0.89, -log10(p) is 2.4, Name is rs2234693, Region is 1, Threshold is not cleared', mark: 1 },
    ],
  },
  {
    page: 'Error Bars',
    id: 'error-bar-example',
    type: 'Error Bar Chart',
    title: 'Yield by Treatment',
    marks: '.recharts-errorBar',
    steps: [
      { keys: ['ArrowRight'], heard: 'Treatment is Control, value Yield (t/ha) is 4.2', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Treatment is Nitrogen, value Yield (t/ha) is 5.5', mark: 1 },
    ],
  },
  {
    page: 'Forest Plot',
    id: 'forest-example',
    type: 'Forest Plot',
    title: 'Effect of the intervention',
    steps: [
      { keys: ['ArrowRight'], heard: 'Study is Silva 2018, estimate Odds ratio is 0.62, Weight is 12.0%, does not cross the null' },
      { keys: ['ArrowRight'], heard: 'Study is Silva 2018, upper bound Odds ratio is 0.94' },
    ],
  },
  {
    page: 'Alluvial',
    id: 'alluvial-example',
    type: 'Alluvial Diagram',
    title: 'Cohort Movement',
    steps: [
      { keys: ['ArrowRight'], heard: 'Plan is Free (Q1), Accounts is 640, Splits into is 3' },
      { keys: ['ArrowRight'], heard: 'Plan is Free (Q2), Accounts is 420, Along is Free (Q1) to Free (Q2), 420, 65.6% of Free (Q1)' },
    ],
  },
  {
    page: 'Sankey',
    id: 'sankey-example',
    type: 'Sankey Diagram',
    title: 'Primary Energy Flow',
    steps: [
      { keys: ['ArrowRight'], heard: 'Node is Crude oil, Energy (PJ) is 520' },
      { keys: ['ArrowRight'], heard: 'Node is Refining, Energy (PJ) is 520, Along is Crude oil to Refining, 520, 100.0% of Crude oil, In and out is 520, 520, Splits into is 2' },
    ],
  },
  {
    page: 'Treemap',
    id: 'treemap-example',
    type: 'Treemap',
    title: 'Population by Region',
    steps: [
      { keys: ['ArrowRight'], heard: 'Node is Europe, Value is 198, Share of total is 37.9%, Children is 3' },
      { keys: ['ArrowRight'], heard: 'Node is Asia, Value is 252.6, Share of total is 48.3%, Children is 3' },
    ],
  },
  {
    // Each channel is drawn before its two children.
    page: 'Sunburst',
    id: 'sunburst-example',
    type: 'Sunburst Chart',
    title: 'Sessions by Channel',
    marks: SECTOR,
    steps: [
      { keys: ['ArrowRight'], heard: 'Node is Direct, Value is 2760, Share of total is 33.3%, Children is 2', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Node is Search, Value is 4500, Share of total is 54.3%, Children is 2', mark: 3 },
    ],
  },
  {
    // Each channel is drawn before its two children.
    page: 'Icicle',
    id: 'icicle-example',
    type: 'Icicle Chart',
    title: 'Sessions by Channel',
    marks: BAR,
    steps: [
      { keys: ['ArrowRight'], heard: 'Node is Direct, Value is 2760, Share of total is 33.3%, Children is 2', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Node is Search, Value is 4500, Share of total is 54.3%, Children is 2', mark: 3 },
    ],
  },
  {
    page: 'Parallel Coordinates',
    id: 'parallel-example',
    type: 'Parallel Coordinates Plot',
    title: 'Cars by Specification',
    steps: [
      { keys: ['ArrowRight'], heard: 'Variable is Miles per gallon, Value is 21, Observation is Mazda RX4' },
      { keys: ['ArrowRight'], heard: 'Variable is Horsepower, Value is 110, Observation is Mazda RX4, intersection at (Mazda RX4, Hornet 4 Drive)' },
    ],
  },
  {
    page: 'Ridgeline',
    id: 'ridgeline-example',
    type: 'Ridgeline Plot',
    title: 'Daily Temperature by Month',
    steps: [
      { keys: ['ArrowRight'], heard: 'Temperature (C) is -15, Oct Density is 0.00000102' },
      { keys: ['ArrowRight'], heard: 'Temperature (C) is -12.5, Oct Density is 0.00000788' },
    ],
  },
  {
    page: 'Hexbin',
    id: 'hexbin-example',
    type: 'Hexbin Plot',
    title: 'Carat against Price',
    marks: 'polygon',
    steps: [
      { keys: ['ArrowRight'], heard: 'Carat is 0.35, Price ($) is 800, Count is 41', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Carat is 0.55, Price ($) is 800, Count is 96', mark: 1 },
    ],
  },
  {
    page: 'Boxen',
    id: 'boxen-example',
    type: 'Letter-Value Plot',
    title: 'Response Time by Region',
    steps: [
      { keys: ['ArrowRight'], heard: 'Region is East, 6.25th percentile Response time (ms) is 110' },
      { keys: ['ArrowRight'], heard: 'Region is East, 12.5th percentile Response time (ms) is 130' },
    ],
  },
  {
    page: 'Composed Chart',
    id: 'composed-example',
    type: 'Bar Chart',
    title: 'Revenue and Trend',
    marks: BAR,
    steps: [
      { keys: ['ArrowRight'], heard: 'Month is Jan, Amount ($) is 4200', mark: 0 },
      { keys: ['ArrowRight'], heard: 'Month is Feb, Amount ($) is 5800', mark: 1 },
    ],
  },
  {
    // Four charts in one figure: Enter goes into the first.
    page: 'Faceted (Multi-Panel)',
    id: 'facet-example',
    type: 'Multi-panel figure',
    title: 'Quarterly Revenue by Region',
    marks: BAR,
    steps: [
      { keys: ['Enter'], heard: /^Entered subplot 1 of 4, East/, bare: true },
      { keys: ['ArrowRight'], heard: /is \d/, mark: 0 },
      { keys: ['ArrowRight'], heard: /is \d/, mark: 1 },
    ],
  },
];

test.describe('Recharts examples', () => {
  describeExamples(CASES, (chart, example) => chart.openInApp(PAGE, example.page, `${example.id}`));
});
