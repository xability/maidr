/**
 * Types for the Recharts adapter.
 *
 * Defines the configuration interfaces for converting Recharts data
 * and SVG structure into MAIDR's accessible format.
 */

import type { GaugeBand, Orientation, StepDirection } from '@type/grammar';

/**
 * Recharts chart types supported by the adapter.
 *
 * Mapping to MAIDR trace types:
 * - `'bar'` → `TraceType.BAR` — Simple bar chart
 * - `'stacked_bar'` → `TraceType.STACKED` — Stacked bar chart (Recharts `<Bar stackId="...">`)
 * - `'dodged_bar'` → `TraceType.DODGED` — Grouped/dodged bar chart (multiple `<Bar>` without stackId)
 * - `'normalized_bar'` → `TraceType.NORMALIZED` — Stacked normalized (100%) bar chart
 * - `'diverging_bar'` → `TraceType.DIVERGING` — Population pyramid or Likert
 *   scale: exactly two `yKeys` drawn back to back with
 *   `<BarChart stackOffset="sign">`, the left-hand one holding NEGATIVE values
 * - `'waterfall'` → `TraceType.WATERFALL` — A starting value carried to an
 *   ending one through signed contributions. The single `yKeys` entry holds
 *   each step's contribution and the adapter accumulates the running totals;
 *   see {@link WaterfallStepConfig}
 * - `'dumbbell'` → `TraceType.DUMBBELL` — Two values compared at each
 *   category, joined by a segment. Exactly two `yKeys` — the starting end
 *   first — named for the reader by `fillKeys`
 * - `'gantt'` → `TraceType.GANTT` — Intervals laid out along a shared axis,
 *   one row per interval: `xKey` names the lane and the two `yKeys` its start
 *   and end; see {@link GanttChartConfig}
 * - `'gauge'` → `TraceType.GAUGE` — One measure read against a range, drawn
 *   as a half-dial `<RadialBarChart>`; see {@link GaugeDialConfig}
 * - `'dot'` → `TraceType.DOT` — Cleveland dot plot: one point per category,
 *   drawn with `<Scatter>` against a category axis
 * - `'lollipop'` → `TraceType.LOLLIPOP` — Lollipop chart: a `<ComposedChart>`
 *   of a thin `<Bar>` stem plus a `<Scatter>` head. Read exactly as a bar is —
 *   the stem is the mark, not extra data
 * - `'funnel'` → `TraceType.FUNNEL` — Funnel chart (`<FunnelChart>` + `<Funnel>`):
 *   a population shrinking across ordered stages. The counts are a bar's data;
 *   MAIDR derives the retention and share it announces from them
 * - `'histogram'` → `TraceType.HISTOGRAM` — Histogram rendered as bar chart with bin ranges
 * - `'line'` → `TraceType.LINE` — Line chart
 * - `'step'` → `TraceType.STEP` — Step chart: a `<Line>` or `<Area>` drawn
 *   with `type="stepAfter"`, `"stepBefore"` or `"step"`. The value is held
 *   across an interval and then jumps rather than sliding between samples,
 *   which is what `StepTrace` navigates and describes in terms of runs.
 *   Which convention it is comes from {@link RechartsAdapterConfig.stepDirection}
 *   or is read off the `<Line>`: `hv`, `vh`, or `mid` for the centred
 *   `type="step"`, whose riser lands midway between the samples
 * - `'area'` → `TraceType.AREA` — Area chart (Recharts `<Area>`); the fill is
 *   decoration, so the data is a line's
 * - `'stacked_area'` → `TraceType.STACKED_AREA` — Stacked area chart
 *   (`<Area stackId="...">`, multiple `yKeys`)
 * - `'normalized_area'` → `TraceType.NORMALIZED_AREA` — 100% stacked area
 *   (`<AreaChart stackOffset="expand">`, multiple `yKeys`)
 * - `'radar'` → `TraceType.RADAR` — Radar/spider chart (`<RadarChart>` + `<Radar>`)
 * - `'polar_area'` → `TraceType.POLAR_AREA` — Coxcomb or rose chart: the same
 *   spokes a radar has, drawn as wedges whose radius is the value. A `<Pie>`
 *   with equal-angle slices and a per-datum `outerRadius`, NOT a
 *   `<RadialBarChart>` — that one puts the categories on rings and encodes the
 *   value as angle, which is a different chart
 * - `'bump'` → `TraceType.BUMP` — Bump chart: rank over time, drawn as a
 *   `<LineChart>` with `<YAxis reversed>`
 * - `'survival'` → `TraceType.SURVIVAL` — Kaplan-Meier curve: a
 *   `<Line type="stepAfter">` plus the censoring marks and confidence band
 *   declared through {@link SurvivalCurveConfig}
 * - `'pr_curve'` → `TraceType.PR_CURVE` — Precision-recall curve: a `<Line>`
 *   of precision (each `yKeys` entry, one per curve) against recall (`xKey`),
 *   with the thresholds and baselines declared through {@link PrCurveConfig}
 * - `'percentile_band'` → `TraceType.PERCENTILE_BAND` — Fan chart: a median
 *   `<Line>` (the single `yKeys` entry) and range `<Area>`s around it, whose
 *   quantile levels are declared through {@link PercentileBandConfig}
 * - `'scatter'` → `TraceType.SCATTER` — Scatter/point plot
 * - `'volcano'` → `TraceType.VOLCANO` — Volcano plot: effect size against
 *   significance, read through the cutoffs in {@link VolcanoPointConfig}
 * - `'manhattan'` → `TraceType.MANHATTAN` — Manhattan plot: genomic position
 *   against significance. Same payload and config as `'volcano'`
 * - `'error_bar'` → `TraceType.ERROR_BAR` — An estimate with the interval
 *   drawn around it (`<ErrorBar>` inside a `<Bar>`/`<Line>`/`<Scatter>`)
 * - `'forest'` → `TraceType.FOREST` — Forest plot: one interval per study
 *   against a shared null line, with the pooled summary last
 * - `'pie'` → `TraceType.PIE` — Pie/doughnut chart (Recharts `<Pie>`); a
 *   doughnut is a pie with an `innerRadius`, which changes nothing about the
 *   data, so both use this type
 * - `'alluvial'` → `TraceType.ALLUVIAL` — Weighted flow between nodes drawn
 *   as a `<Sankey>` whose node set repeats at each stage
 * - `'sankey'` → `TraceType.SANKEY` — The same weighted flow drawn as a
 *   left-to-right budget: one `<Sankey>`, one node set, ribbons that split and
 *   rejoin. Same data and same {@link FlowLinkConfig} as `'alluvial'`
 * - `'treemap'` → `TraceType.TREEMAP` — A hierarchy laid out as nested area
 *   (`<Treemap>`). `data` is the nested `{ name, children }` array the
 *   component itself is given, not the adapter's usual flat rows
 * - `'sunburst'` → `TraceType.SUNBURST` — The same hierarchy drawn as rings
 *   (`<SunburstChart>`). `data` is the root's `children`, since the sunburst
 *   draws every node except the root
 * - `'icicle'` → `TraceType.ICICLE` — The same hierarchy drawn as
 *   depth-ordered bands. Recharts has no icicle component, so it is built as a
 *   `<BarChart layout="vertical">` of floating bars — one row per node, the
 *   lane its depth — exactly the recipe `'gantt'` uses
 * - `'parallel'` → `TraceType.PARALLEL` (the string
 *   `'parallel_coordinates'`) — One polyline per observation crossing an axis
 *   per variable. A `<Line>` binds to one `yAxisId`, so the drawn values have
 *   to be min-max normalised onto a shared scale; the announced ones must not
 *   be, and {@link ParallelAxesConfig} names the RAW fields
 * - `'ridgeline'` → `TraceType.RIDGELINE` — One density curve per group along
 *   a shared value axis, drawn as overlapping `<Area>`s with a per-group
 *   offset baked into the plotted values. The offset is presentation, so
 *   {@link RidgelineCurveConfig} names the densities BEFORE it was added
 * - `'hexbin'` → `TraceType.HEXBIN` — A hexagonal lattice of counts, drawn as
 *   `<Scatter shape={hexagon}>` on numeric axes. Recharts places the marks and
 *   nothing else: the binning happens outside it, so the rows are precomputed
 *   bin centres and counts named by {@link HexbinLatticeConfig}
 * - `'boxen'` → `TraceType.BOXEN` — A letter-value plot: a median and a
 *   variable-depth ladder of quantile pairs per category, computed outside
 *   Recharts and named by {@link BoxenLadderConfig}
 */
export type RechartsChartType
  = | 'bar'
    | 'stacked_bar'
    | 'dodged_bar'
    | 'normalized_bar'
    | 'diverging_bar'
    | 'waterfall'
    | 'dumbbell'
    | 'gantt'
    | 'gauge'
    | 'dot'
    | 'lollipop'
    | 'funnel'
    | 'histogram'
    | 'line'
    | 'step'
    | 'area'
    | 'stacked_area'
    | 'normalized_area'
    | 'radar'
    | 'polar_area'
    | 'bump'
    | 'survival'
    | 'pr_curve'
    | 'percentile_band'
    | 'scatter'
    | 'volcano'
    | 'manhattan'
    | 'error_bar'
    | 'forest'
    | 'pie'
    | 'alluvial'
    | 'sankey'
    | 'treemap'
    | 'sunburst'
    | 'icicle'
    | 'parallel'
    | 'ridgeline'
    | 'hexbin'
    | 'boxen';

/**
 * A single data series/layer configuration for composed charts.
 * Use this when a chart has multiple series of different types.
 */
export interface RechartsLayerConfig {
  /** Key in the data array for this series' y-values. */
  yKey: string;
  /** Chart type for this series. */
  chartType: RechartsChartType;
  /** Display name for this series (used in legends/descriptions). */
  name?: string;
  /**
   * This series' step convention, when it is a step or an area drawn as one.
   *
   * Declared per layer because a composed chart is where one curve is a
   * staircase and another is not; falls back to the chart-wide
   * {@link RechartsAdapterConfig.stepDirection} when this layer says nothing.
   */
  stepDirection?: StepDirection;
}

/**
 * Configuration for histogram bin ranges.
 * Required when `chartType` is `'histogram'`.
 */
export interface HistogramBinConfig {
  /** Key in data objects for the lower bin edge. */
  xMinKey: string;
  /** Key in data objects for the upper bin edge. */
  xMaxKey: string;
  /** Key in data objects for the minimum count (typically 0). Defaults to 0. */
  yMinKey?: string;
  /** Key in data objects for the maximum count. Defaults to the yKey value. */
  yMaxKey?: string;
}

/**
 * Configuration for a flow diagram.
 * Required when `chartType` is `'alluvial'` or `'sankey'`.
 *
 * The `data` array is the `links` half of what Recharts' `<Sankey>` is given:
 * one row per flow. `xKey` names the field holding the source node and the
 * single `yKeys` entry the field holding the magnitude, so only the target
 * needs a key of its own.
 */
export interface FlowLinkConfig {
  /** Key in link objects for the node the flow arrives at. */
  targetKey: string;
  /**
   * The `nodes` half of the `<Sankey>` data, used to resolve the numeric
   * indices Recharts links carry into node names.
   *
   * Recharts addresses nodes by their position in this array, and an index is
   * not something to announce — "flow from 3 to 7" names neither end. Omit it
   * only when the links already carry node names.
   */
  nodes?: Record<string, unknown>[];
  /** Key in node objects for the node's name. Mirrors `<Sankey nameKey>`, and defaults to `'name'`. */
  nodeNameKey?: string;
  /**
   * Where `<Sankey>` draws a node nothing flows out of: `'justify'`, Recharts'
   * default, draws every such node in the last column, and `'left'` one
   * column past the furthest node feeding it. Mirrors `<Sankey align>`, which
   * {@link MaidrRecharts} reads when this is not given; through
   * {@link useRechartsAdapter}, give it when the chart sets `align="left"`.
   * With `nodes`, the columns are declared from it, so MAIDR reads each node
   * in the column it is drawn in.
   */
  align?: 'justify' | 'left';
}

/**
 * What a scatter chart shows beyond x and y: a measured third quantity, and
 * the group each point belongs to. Optional when `chartType` is `'scatter'`.
 *
 * Both are read from the rows, never from what is drawn: a symbol's area or
 * colour does not give back the number or the name that produced it.
 */
export interface ScatterSeriesConfig {
  /**
   * Key holding each point's third value, the `<ZAxis dataKey>` of a bubble
   * chart. A row with no number under it is read without one.
   *
   * `<MaidrRecharts>` reads it off a `<ZAxis>` whose `range` sizes the
   * symbols; with the hook, name it here.
   */
  zKey?: string;
  /** What the third value measures, the `<ZAxis name>`. Defaults to `zKey`. */
  zLabel?: string;
  /**
   * Key holding the name of the group a row belongs to, for a chart drawn as
   * one `<Scatter>` per group over rows of its own. Each point carries it,
   * and MAIDR reads the whole cloud and then one view per group.
   *
   * List the rows group by group, in the order the `<Scatter>` elements are
   * declared: highlighting pairs symbols with points by index. A chart of
   * several `yKeys` names its series by those instead, and this is not read.
   */
  groupKey?: string;
  /** What the groups are, as a legend's title would say: "Team", "Species". */
  groupLabel?: string;
  /**
   * Key holding the cluster an analysis put each row in, such as a k-means
   * label, where the legend shows something else. MAIDR then walks these
   * clusters by name rather than those it finds itself. A row with nothing
   * under it is in no cluster.
   */
  clusterKey?: string;
  /**
   * `'log'` where the chart's `<XAxis scale="log">` is, so the grid the reader
   * moves by is cut evenly along it.
   */
  xScale?: 'linear' | 'log';
  /** `'log'` where the chart's `<YAxis scale="log">` is; see `xScale`. */
  yScale?: 'linear' | 'log';
}

/**
 * Configuration for volcano and Manhattan plots.
 * Optional when `chartType` is `'volcano'` or `'manhattan'`.
 *
 * None of this is inferable from a Recharts `<Scatter>`: the component holds
 * coordinates, and these charts are read for identity and for which side of a
 * cutoff a point falls on. Both arrive from the author or not at all.
 */
export interface VolcanoPointConfig {
  /** Key holding what the point *is* — a gene, a SNP, a probe. */
  labelKey?: string;
  /** Key holding the region the point belongs to — a chromosome. */
  groupKey?: string;
  /**
   * The significance cutoff on the y axis.
   *
   * There is no default: -log10(p) puts the line at 1.3 for p < 0.05 and at
   * 7.3 for genome-wide significance, and a guessed line sorts every point
   * onto the wrong side silently.
   */
  significance?: number;
  /**
   * Which side of the cutoff is the significant one. Defaults to `'above'`,
   * which is right for the transformed axes these charts usually carry.
   * A raw p axis runs the other way and must declare `'below'`.
   */
  significanceDirection?: 'above' | 'below';
  /** The effect-size cutoff, applied to the magnitude of x. */
  effect?: number;
}

/**
 * Configuration for the interval drawn around an estimate.
 * Used when `chartType` is `'error_bar'` or `'forest'`.
 *
 * MAIDR fixes the interval as ABSOLUTE positions on the value axis, while
 * Recharts' `<ErrorBar dataKey>` points at an OFFSET from the estimate. Both
 * are accepted here and normalised to absolutes: declare `errorKey` for the
 * Recharts field, or `yMinKey`/`yMaxKey` when the data already holds bounds.
 */
export interface ErrorIntervalConfig {
  /**
   * Key holding the interval as an offset from the estimate — the field a
   * `<ErrorBar dataKey>` points at. A number is a symmetric offset; a
   * `[lower, upper]` pair is an asymmetric one, exactly as Recharts reads it.
   */
  errorKey?: string;
  /** Key holding the absolute lower bound. Takes precedence over `errorKey`. */
  yMinKey?: string;
  /** Key holding the absolute upper bound. Takes precedence over `errorKey`. */
  yMaxKey?: string;
}

/**
 * Configuration for forest plots.
 * Optional when `chartType` is `'forest'`, but a forest plot that declares no
 * `nullValue` gets no claim about significance — see {@link nullValue}.
 */
export interface ForestPlotConfig {
  /**
   * Key holding the study's weight in the pooled estimate, as a fraction of
   * one. A forest plot encodes this as marker area, which no reader is
   * otherwise told: two studies whose intervals look alike can contribute
   * wholly differently to the result.
   */
  weightKey?: string;
  /** Key whose truthy value marks a row as the pooled summary rather than a study. */
  pooledKey?: string;
  /**
   * Index of the pooled summary row, for data that carries no flag column.
   * A meta-analysis draws the pooled row last, so this is usually
   * `data.length - 1`.
   */
  pooledIndex?: number;
  /**
   * The value that means "no effect" — 1 for a ratio measure, 0 for a
   * difference. It is the `<ReferenceLine>` the chart draws, and whether a
   * study's interval crosses it is that study's result.
   *
   * There is deliberately no default: guessing 0 for a ratio chart reports
   * every study as not crossing, since odds ratios are all positive.
   */
  nullValue?: number;
}

/**
 * Configuration for Kaplan-Meier survival curves.
 * Optional when `chartType` is `'survival'`.
 *
 * The key arrays map 1:1 with `yKeys` — the i-th entry belongs to the i-th
 * arm — the same way `fillKeys` names the i-th series.
 */
export interface SurvivalCurveConfig {
  /**
   * Keys whose truthy value marks a censored time, one per arm.
   *
   * Censoring is not an event: the curve does not step there. A reader who
   * cannot tell a censored time from an ordinary one cannot tell a flat tail
   * backed by two hundred subjects from one backed by three.
   */
  censoredKeys?: string[];
  /** Keys for the lower bound of the confidence band, one per arm. */
  yMinKeys?: string[];
  /** Keys for the upper bound of the confidence band, one per arm. */
  yMaxKeys?: string[];
  /**
   * Where the curve jumps between times. Defaults to `'hv'`, which is what
   * `<Line type="stepAfter">` draws and what a Kaplan-Meier curve means:
   * survival holds until an event drops it. Declare `'vh'` for a curve drawn
   * with `type="stepBefore"`.
   */
  stepDirection?: StepDirection;
}

/**
 * Configuration for precision-recall curves.
 * Optional when `chartType` is `'pr_curve'`.
 *
 * A precision-recall curve is drawn as an ordinary `<Line>`, so everything a
 * reader needs beyond the rates is the author's: which column holds each
 * point's threshold, and the share of positives and the average precision of
 * each curve. Every array is one entry per `yKeys` entry, in the same order;
 * an entry describes **that curve only**, and a curve given none says none.
 */
export interface PrCurveConfig {
  /** Keys holding the decision threshold each point was scored at, one per curve. */
  thresholdKeys?: string[];
  /**
   * The share of positives each curve was scored on, as a fraction from 0 to 1
   * -- the height of its chance baseline. Never inferred; a percentage is
   * refused with a warning rather than rescaled.
   */
  prevalence?: (number | undefined)[];
  /** Each curve's average precision as the producer computed it, from 0 to 1. */
  ap?: (number | undefined)[];
}

/** One band of a {@link PercentileBandConfig}. */
export interface PercentileBandEntry {
  /**
   * Key whose value is the band's `[low, high]` pair on every row -- the
   * `dataKey` of the range `<Area>` that draws it, which is how Recharts draws
   * an area between two values.
   */
  dataKey: string;
  /** The quantile the low edge is, as a fraction below 0.5. */
  lower: number;
  /** The quantile the high edge is, as a fraction above 0.5. */
  upper: number;
}

/**
 * Configuration for a fan chart.
 * Required when `chartType` is `'percentile_band'`.
 *
 * A range `<Area>` says nothing about which quantiles its edges are: the same
 * area draws a min-max envelope and a 95% interval. So the levels are
 * declared, one entry per band, and must nest -- each band strictly inside the
 * next wider one -- as the co-located `maidr` declaration's `bands` must.
 */
export interface PercentileBandConfig {
  /** The bands around the median, in any order. */
  bands: PercentileBandEntry[];
}

/**
 * Configuration for waterfall charts.
 * Optional when `chartType` is `'waterfall'`.
 *
 * The single `yKeys` entry names each step's CONTRIBUTION, and the adapter
 * accumulates the running totals MAIDR announces — a waterfall bar floats
 * between the total before the step and the total after it, and neither
 * number is in the data. This config only says which rows are *not*
 * contributions: an opening balance, a subtotal, a closing balance.
 */
export interface WaterfallStepConfig {
  /**
   * Key whose truthy value marks a row as restating the running total rather
   * than changing it. Such a row sits on the baseline instead of floating,
   * and a reader told a subtotal "rose by 950" would hear a contribution the
   * chart never made.
   *
   * A restating row's own value becomes the new running total. When it has
   * none, the accumulated total is used, so a "Closing" row need carry no
   * number of its own.
   */
  totalKey?: string;
  /**
   * Indices of the restating rows, for data that carries no flag column.
   * A waterfall usually opens and closes on one, so this is commonly
   * `[0, data.length - 1]`.
   */
  totalIndices?: number[];
  /**
   * Key holding the step kind outright — `'increase'`, `'decrease'` or
   * `'total'`. Takes precedence over both fields above; without any of the
   * three, a step is read from the sign of its contribution.
   */
  kindKey?: string;
}

/**
 * Configuration for gantt charts, timelines and swimlane diagrams.
 * Optional when `chartType` is `'gantt'`.
 *
 * One data row is one interval: `xKey` names its lane and the two `yKeys`
 * entries its start and end, both as positions on the same numeric axis.
 * Dates therefore have to arrive as epoch milliseconds — a `Date` is not a
 * position, and a length in milliseconds needs {@link unit} to read as one.
 */
export interface GanttChartConfig {
  /**
   * The lanes, in the order the chart draws them.
   *
   * Declared rather than derived so an EMPTY lane survives: nothing booked is
   * a real statement about a schedule, and a lane with no rows cannot name
   * itself. A lane a row names but this list omits is appended at the end
   * rather than dropped.
   */
  lanes?: (string | number)[];
  /**
   * Key holding what an individual interval is called, when its lane is not
   * already its name. A lane commonly holds several — a resource booked
   * twice, a phase that pauses — and without this they are announced by
   * position alone.
   */
  labelKey?: string;
  /**
   * What a unit of the axis is called: `'days'`, `'hours'`, `'weeks'`.
   * The length of an interval is the fact a gantt exists to carry, and a bare
   * number does not carry it.
   */
  unit?: string;
}

/**
 * Configuration for gauge and bullet charts.
 * Required when `chartType` is `'gauge'`.
 *
 * The value comes from the one data row, but nothing else on a gauge does:
 * a `<RadialBarChart>` holds a magnitude and an angle, while the reading is
 * "73 out of 100, 7 below target, in the 'ok' band". The range mirrors the
 * chart's own domain and the rest is author knowledge, so all of it arrives
 * here — there is deliberately no default range, since a guessed maximum
 * misreports the one number the chart draws.
 */
export interface GaugeDialConfig {
  /** Lower end of the dial — the `<PolarAngleAxis domain>` floor. */
  min: number;
  /** Upper end of the dial — the `<PolarAngleAxis domain>` ceiling. */
  max: number;
  /** The target marker a bullet chart draws, when it has one. */
  target?: number;
  /**
   * Qualitative bands, ascending and bounded above only: a band starts where
   * the previous one ended, and the first starts at {@link min}.
   */
  bands?: GaugeBand[];
  /**
   * What the measure is called. Defaults to the data row's `xKey` value, the
   * way every other chart type takes its category label from `xKey`.
   */
  label?: string;
}

/**
 * Configuration for parallel coordinates plots.
 * Required when `chartType` is `'parallel'`.
 *
 * One data row is one OBSERVATION and one dimension is one axis, which is the
 * transpose of what the chart is drawn from: a Recharts `<Line>` binds to a
 * single `yAxisId`, so a polyline crossing axes with different units has to be
 * drawn from values min-max normalised onto one shared scale, with one
 * `<Line>` per observation over rows keyed by axis.
 *
 * MAIDR is unaffected by that — a parallel trace derives each column's own
 * extent and pitches a value against its OWN axis — but it must never see the
 * normalised numbers, since every axis would then run 0 to 1 and the chart's
 * whole point would be flattened. So {@link dimensions} names the RAW fields,
 * and `data` here is the observations rather than the array the chart draws.
 */
export interface ParallelAxesConfig {
  /**
   * The axes, in the order they are drawn — which is the order a reader arrows
   * through them.
   *
   * Required, and required to be a list: nothing on an observation states the
   * order, and an object's key order is not an axis order. A bare string names
   * both the axis and the raw field; the object form separates them, for a
   * column whose key is not what a reader should hear.
   *
   * @example
   * dimensions: ['mpg', 'hp', { label: 'Weight (lb)', key: 'wt' }]
   */
  dimensions: (string | { label?: string; key: string })[];
  /**
   * Key holding what the observation IS — the car, the country, the patient.
   * It becomes the polyline's series name, and without it an observation is
   * announced by its position among the rest.
   *
   * Defaults to a `label` column, then `snp`, `id`, `name`, `gene`, `probe`.
   */
  labelKey?: string;
}

/**
 * One `<Area>` of a ridgeline, by what names it.
 */
export interface RechartsRidgelineArea {
  /** Its `name`, the group it draws in the recipe: `<Area name="Jan">`. */
  name?: string;
  /** Its `dataKey`, when each `<Area>` draws its group's own column. */
  dataKey?: string;
}

/**
 * Configuration for ridgeline (joy) plots.
 * Required when `chartType` is `'ridgeline'`.
 *
 * Recharts has no ridgeline primitive: the chart is overlapping `<Area>`s with
 * a per-group vertical offset baked into the plotted values. The offset is
 * presentation — it exists so the curves do not overlap illegibly — so the
 * payload carries each curve on its own terms and the config must name the
 * density BEFORE the offset was added.
 *
 * The kernel density itself is computed outside Recharts and outside the
 * adapter; `data` is the sampled curves, one row per sample, tagged with the
 * group they belong to.
 */
export interface RidgelineCurveConfig {
  /**
   * Key holding the group a sample's curve belongs to. Rows are grouped by it
   * in first-appearance order, which is the order the ridges are read in when
   * {@link plottedKey} cannot place them, and the order the `<Area>`s have to
   * be declared in for highlighting when {@link areas} does not name them.
   */
  groupKey: string;
  /**
   * Key holding the height the `<Area>`s draw: the density with the group's
   * ridge offset added.
   *
   * Read only for where each ridge is drawn, never as data: a group's offset
   * is its drawn height less its density. With it the ridges are read bottom
   * first, as `RidgelineTrace` takes them, so Up moves to the ridge drawn
   * above. {@link MaidrRecharts} reads it off the `<Area dataKey>` in its
   * children when not given; through {@link useRechartsAdapter} it is yours
   * to state. Without it, or when a group has no sample to read an offset
   * from, the groups are read in first-appearance order, the first as the
   * lowest.
   */
  plottedKey?: string;
  /**
   * Whether the drawn heights are plotted on a reversed axis
   * (`<YAxis reversed>`), where a larger offset is drawn lower on the page,
   * so the ridges are read from the largest offset down. {@link MaidrRecharts}
   * reads it off the first `<YAxis>` in its children when not given.
   */
  plottedAxisReversed?: boolean;
  /**
   * The chart's `<Area>`s, in the order they are declared, each by its `name`
   * and its `dataKey`.
   *
   * Each ridge is highlighted on the band of the `<Area>` named after its
   * group, or else of the one whose `dataKey` is the group, so the order the
   * `<Area>`s are declared in does not matter. {@link MaidrRecharts} reads them
   * off its children when not given; through {@link useRechartsAdapter} they
   * are yours to state. When they do not name every group's `<Area>`, each
   * ridge is highlighted on the `<Area>` declared at its group's first
   * appearance in `data`, and the console says so once per chart.
   */
  areas?: readonly RechartsRidgelineArea[];
  /**
   * Key holding the position along the shared value axis.
   *
   * Defaults to a `value` column, then `x`, `t`, `position`.
   */
  valueKey?: string;
  /**
   * Key holding the kernel-density value BEFORE the group's ridge offset was
   * added.
   *
   * Fed the drawn y instead, every group's loudness would become a function of
   * where it was stacked and the lowest ridge would be the loudest. Where
   * nothing resolves, the reading is refused rather than a baseline guessed.
   *
   * Defaults to a `density` column, then `kde`, `width`, `p`, `estimate`.
   */
  densityKey?: string;
}

/**
 * Configuration for hexbin density plots.
 * Optional when `chartType` is `'hexbin'`.
 *
 * Recharts has no hexbin either: the marks are a `<Scatter>` given a hexagonal
 * `shape`, and the binning happens before the chart is drawn. So `data` is one
 * row per OCCUPIED bin — an empty bin is not drawn and not announced — and the
 * adapter assembles the lattice those bins form: rows grouped by their y
 * centre, ordered from the lowest upward, each row ordered left to right.
 *
 * The centres are in DATA units. Screen coordinates would announce every bin's
 * position in pixels.
 */
export interface HexbinLatticeConfig {
  /** Key holding the bin's centre along the x axis. Defaults to the chart's `xKey`. */
  xKey?: string;
  /** Key holding the bin's centre along the y axis. Defaults to the first `yKeys` entry, then a `y` column. */
  yKey?: string;
  /**
   * Key holding how many points fell in the bin.
   *
   * Defaults to a `count` column, then `length`, `value`, `n`, `total` — the
   * `length` fallback being what makes a `d3-hexbin` bin work untouched, since
   * its bins are arrays of the points that fell in them.
   */
  countKey?: string;
  /**
   * Key holding the lattice row a bin sits on, for data that names it.
   *
   * Omitted, rows are grouped by identical y centre, which is what a lattice
   * computed by the usual libraries produces.
   */
  rowKey?: string;
}

/**
 * Configuration for boxen (letter-value) plots.
 * Optional when `chartType` is `'boxen'`, but a boxen with no ladder is a box
 * plot — see {@link levelsKey}.
 *
 * Recharts has no box primitive at all, so the rungs are faked as stacked
 * `<Bar>`s with a transparent base segment. Neither the ladder nor the median
 * is anything the chart holds: both are computed from the raw sample before it
 * is drawn, and this names the columns they were computed into. One data row
 * is one distribution.
 */
export interface BoxenLadderConfig {
  /** Key holding the category the distribution summarises. Defaults to the chart's `xKey`. */
  xKey?: string;
  /**
   * Key holding the middle of the distribution.
   *
   * Defaults to a `median` column, then `q2`, `mid`, `y`.
   */
  medianKey?: string;
  /**
   * Key holding the ladder: an array of `{ p, lo, hi }` rungs, where `p` is
   * the TAIL probability — 0.25 for the rung spanning the middle half, 0.125
   * for the middle three quarters, and so on inwards.
   *
   * A rung whose three numbers are not all finite is dropped rather than
   * announced as a quantile the data does not contain. The order does not
   * matter: MAIDR walks the ladder outward from the median whichever way round
   * it arrives.
   *
   * Defaults to a `levels` column, then `letterValues`, `letter_values`,
   * `quantiles`, `ladder`.
   */
  levelsKey?: string;
  /** Key holding the values below the deepest rung. */
  lowerOutliersKey?: string;
  /** Key holding the values above the deepest rung. */
  upperOutliersKey?: string;
  /**
   * A class name every segment `<Bar>` of the ladder carries, and the
   * transparent base does not. With it, each stop outlines the box it is
   * read off: the segments' rectangles at a distribution's place, stacked
   * from the base, are its boxes, lowest value first. Where a distribution
   * has two ladder positions of one value, a segment has no height and
   * Recharts may draw no rectangle for it; that box, and the later
   * distributions' boxes in the same segment, are left out, with a warning.
   *
   * Without it no selector is generated, and a chart that wants a highlight
   * passes one as `selectorOverride`. A `selectorOverride` wins over it.
   */
  boxClassName?: string;
  /**
   * A class name on the one `<Scatter>` that draws the outliers. With it and
   * `boxClassName`, each outlier outlines its own point; without it, an
   * outlier outlines every box of its distribution.
   *
   * The `<Scatter>`'s `data` lists one point per outlier the rows list under
   * `lowerOutliersKey` and `upperOutliersKey`, a row's points together and
   * the rows in the order of `data`, as
   * `data.flatMap(row => [...row.low, ...row.high].map(value => ({ region: row.region, value })))`
   * writes them. The points are found by their place among the `<Scatter>`'s,
   * so it draws nothing else: no `line`, and no children.
   */
  outlierClassName?: string;
}

/**
 * Per-panel configuration for multi-panel (faceted) charts.
 *
 * Each panel is one Recharts chart in a grid of small multiples. Panel
 * fields mirror the corresponding {@link RechartsAdapterConfig} fields;
 * any field left out falls back to the top-level config value, so shared
 * settings (`data`, `xKey`, axis labels, ...) only need to be declared once.
 *
 * Every panel must define its own `chartType` + `yKeys` (simple mode) or
 * `layers` (composed mode) — these are the only fields without a top-level
 * default, because `subplots` is mutually exclusive with the top-level
 * `chartType`/`layers`.
 */
export interface RechartsSubplotConfig {
  /**
   * Panel display name (e.g. the facet value, "Region: East").
   * Announced when navigating between subplots.
   */
  title?: string;
  /** Panel data array. Falls back to the top-level `data`. */
  data?: Record<string, unknown>[];
  /** Chart type for this panel (simple mode). Mutually exclusive with `layers`. */
  chartType?: RechartsChartType;
  /** Key in data objects for x-axis values. Falls back to the top-level `xKey`. */
  xKey?: string;
  /** Keys in data objects for y-axis values (simple mode). Falls back to the top-level `yKeys`. */
  yKeys?: string[];
  /** Layer configurations for a composed panel (composed mode). */
  layers?: RechartsLayerConfig[];
  /** X-axis label. Falls back to the top-level `xLabel`. */
  xLabel?: string;
  /** Y-axis label. Falls back to the top-level `yLabel`. */
  yLabel?: string;
  /** Bar chart orientation. Falls back to the top-level `orientation`. */
  orientation?: Orientation;
  /**
   * This panel's step convention. Falls back to the top-level `stepDirection`.
   *
   * Declared rather than derived: {@link MaidrRecharts} reads the convention
   * off the chart's own `<Line>` in simple and composed mode, but a grid has
   * one walk and many charts, and the first panel's curve is not evidence
   * about the rest.
   */
  stepDirection?: StepDirection;
  /** Series display names. Falls back to the top-level `fillKeys`. */
  fillKeys?: string[];
  /** Histogram bin range configuration. Falls back to the top-level `binConfig`. */
  binConfig?: HistogramBinConfig;
  /**
   * Custom CSS selector override for this panel's highlight elements.
   * Unlike other fields, this does NOT fall back to the top-level
   * `selectorOverride` (a single override cannot distinguish panels).
   * Provide an already panel-scoped selector when using this.
   */
  selectorOverride?: string;
  /**
   * Custom CSS selector for this panel's container element — the escape
   * hatch when you render the panel DOM yourself (e.g. via the
   * `useRechartsAdapter` hook) instead of letting `<MaidrRecharts>`
   * generate `.maidr-panel-<row>-<col>` wrapper divs.
   *
   * Used both to scope this panel's highlight selectors and as the
   * subplot container selector, so it must match ONLY this panel.
   */
  panelSelector?: string;
}

/**
 * Configuration for the Recharts-to-MAIDR adapter.
 *
 * Supports three configuration modes:
 * 1. **Simple mode** — Set `chartType` and `yKeys` for a single chart type
 *    with one or more data series.
 * 2. **Composed mode** — Set `layers` for mixed chart types (e.g., bar + line).
 * 3. **Subplot mode** — Set `subplots` for multi-panel (faceted) figures
 *    made of a grid of Recharts charts.
 *
 * @example Simple bar chart
 * ```typescript
 * const config: RechartsAdapterConfig = {
 *   id: 'sales-chart',
 *   title: 'Sales by Quarter',
 *   data: [{ quarter: 'Q1', revenue: 100 }, { quarter: 'Q2', revenue: 200 }],
 *   chartType: 'bar',
 *   xKey: 'quarter',
 *   yKeys: ['revenue'],
 *   xLabel: 'Quarter',
 *   yLabel: 'Revenue ($)',
 * };
 * ```
 *
 * @example Stacked bar chart
 * ```typescript
 * const config: RechartsAdapterConfig = {
 *   id: 'stacked-chart',
 *   title: 'Revenue by Product',
 *   data: [{ month: 'Jan', productA: 50, productB: 30 }],
 *   chartType: 'stacked_bar',
 *   xKey: 'month',
 *   yKeys: ['productA', 'productB'],
 *   fillKeys: ['Product A', 'Product B'],
 *   xLabel: 'Month',
 *   yLabel: 'Revenue',
 * };
 * ```
 *
 * @example Histogram
 * ```typescript
 * const config: RechartsAdapterConfig = {
 *   id: 'hist-chart',
 *   title: 'Score Distribution',
 *   data: [{ bin: '0-10', count: 5, xMin: 0, xMax: 10 }],
 *   chartType: 'histogram',
 *   xKey: 'bin',
 *   yKeys: ['count'],
 *   binConfig: { xMinKey: 'xMin', xMaxKey: 'xMax' },
 *   xLabel: 'Score',
 *   yLabel: 'Frequency',
 * };
 * ```
 *
 * @example Stacked area chart
 * ```typescript
 * // Pass each band's OWN value, not the accumulated edge — MAIDR sums the
 * // series to get the running total it announces.
 * const config: RechartsAdapterConfig = {
 *   id: 'traffic-chart',
 *   title: 'Traffic by Source',
 *   data: [{ month: 'Jan', organic: 40, paid: 20 }],
 *   chartType: 'stacked_area',
 *   xKey: 'month',
 *   yKeys: ['organic', 'paid'],
 *   xLabel: 'Month',
 *   yLabel: 'Sessions',
 * };
 * ```
 *
 * @example Bump chart
 * ```typescript
 * // Each yKey holds the competitor's RANK in that period (1 is best), not
 * // the underlying value. MAIDR inverts the pitch so rank 1 is the highest
 * // note; handing it values instead would sonify the chart upside down.
 * const config: RechartsAdapterConfig = {
 *   id: 'table-chart',
 *   title: 'League Position by Matchday',
 *   data: [{ matchday: 1, arsenal: 3, chelsea: 1 }],
 *   chartType: 'bump',
 *   xKey: 'matchday',
 *   yKeys: ['arsenal', 'chelsea'],
 *   xLabel: 'Matchday',
 *   yLabel: 'Position',
 * };
 * ```
 *
 * @example Polar area (coxcomb) chart
 * ```typescript
 * // The payload is a radar's — one value per spoke — because that is what a
 * // reader navigates either way. The `<Pie>` drawing it takes its ANGLE from
 * // a constant field so every wedge is the same width, and its RADIUS from
 * // the measure, which is the field named here.
 * const config: RechartsAdapterConfig = {
 *   id: 'nightingale-chart',
 *   title: 'Deaths by Month',
 *   data: [{ month: 'Jan', deaths: 120, slice: 1 }, { month: 'Feb', deaths: 84, slice: 1 }],
 *   chartType: 'polar_area',
 *   xKey: 'month',
 *   yKeys: ['deaths'],
 *   xLabel: 'Month',
 *   yLabel: 'Deaths',
 * };
 * ```
 *
 * @example Survival curve
 * ```typescript
 * // One `yKeys` entry per arm, and the per-arm keys line up with it the way
 * // `fillKeys` does. Censoring marks a time where a subject left the study
 * // without the event happening — the curve does not step there.
 * const config: RechartsAdapterConfig = {
 *   id: 'km-chart',
 *   title: 'Overall Survival',
 *   data: [{ months: 0, treated: 1, treatedCensored: false }],
 *   chartType: 'survival',
 *   xKey: 'months',
 *   yKeys: ['treated'],
 *   survivalConfig: { censoredKeys: ['treatedCensored'] },
 *   xLabel: 'Months',
 *   yLabel: 'Survival probability',
 * };
 * ```
 *
 * @example Error bars
 * ```typescript
 * // `errorKey` is the field the Recharts `<ErrorBar dataKey>` points at, so
 * // it holds an OFFSET; the adapter turns it into the absolute bounds MAIDR
 * // announces. Data that already holds bounds uses yMinKey/yMaxKey instead.
 * const config: RechartsAdapterConfig = {
 *   id: 'yield-chart',
 *   title: 'Yield by Treatment',
 *   data: [{ treatment: 'Control', mean: 4.2, sd: 0.6 }],
 *   chartType: 'error_bar',
 *   xKey: 'treatment',
 *   yKeys: ['mean'],
 *   errorConfig: { errorKey: 'sd' },
 *   xLabel: 'Treatment',
 *   yLabel: 'Yield (t/ha)',
 * };
 * ```
 *
 * @example Forest plot
 * ```typescript
 * // `nullValue` is the <ReferenceLine> the chart draws: 1 for a ratio, 0 for
 * // a difference. Without it MAIDR reports the estimate, the interval and the
 * // weight, and makes no claim about significance.
 * const config: RechartsAdapterConfig = {
 *   id: 'meta-chart',
 *   title: 'Effect of the intervention',
 *   data: [{ study: 'Silva 2018', or: 0.62, lo: 0.41, hi: 0.94, weight: 0.12 }],
 *   chartType: 'forest',
 *   xKey: 'study',
 *   yKeys: ['or'],
 *   orientation: Orientation.HORIZONTAL,
 *   errorConfig: { yMinKey: 'lo', yMaxKey: 'hi' },
 *   forestConfig: { weightKey: 'weight', pooledKey: 'pooled', nullValue: 1 },
 *   xLabel: 'Study',
 *   yLabel: 'Odds ratio',
 * };
 * ```
 *
 * @example Volcano plot
 * ```typescript
 * // The labels are the payload on these charts — a reader told "x is 2.3,
 * // y is 14.1" has been given the two numbers they can already see the shape
 * // of, and withheld the gene they came for.
 * const config: RechartsAdapterConfig = {
 *   id: 'volcano-chart',
 *   title: 'Differential Expression',
 *   data: [{ gene: 'TP53', log2fc: 2.4, negLog10P: 14.1 }],
 *   chartType: 'volcano',
 *   xKey: 'log2fc',
 *   yKeys: ['negLog10P'],
 *   volcanoConfig: { labelKey: 'gene', significance: 1.3, effect: 1 },
 *   xLabel: 'log2 fold change',
 *   yLabel: '-log10(p)',
 * };
 * ```
 *
 * @example Alluvial or Sankey diagram
 * ```typescript
 * // `data` is the `links` half of what <Sankey> is given; `flowConfig.nodes`
 * // is the other half, and resolves the indices the links carry into names.
 * // `'sankey'` takes exactly this config: the two differ in whether the node
 * // set repeats at each stage, which is a fact about the data rather than
 * // anything the adapter emits.
 * const config: RechartsAdapterConfig = {
 *   id: 'flow-chart',
 *   title: 'Cohort Movement',
 *   data: [{ source: 0, target: 2, value: 34 }],
 *   chartType: 'alluvial',
 *   xKey: 'source',
 *   yKeys: ['value'],
 *   flowConfig: { targetKey: 'target', nodes: [{ name: 'Free' }, { name: 'Paid' }] },
 *   xLabel: 'Stage',
 *   yLabel: 'Users',
 * };
 * ```
 *
 * @example Diverging bar chart (population pyramid)
 * ```typescript
 * // Exactly two yKeys, the LEFT-hand side first and holding NEGATIVE values —
 * // the sign is the side, and MAIDR pitches the magnitude so the biggest bar
 * // on the left is not heard as the smallest note on the chart.
 * const config: RechartsAdapterConfig = {
 *   id: 'pyramid-chart',
 *   title: 'Population by Age Band',
 *   data: [{ band: '0-9', men: -2_100_000, women: 2_000_000 }],
 *   chartType: 'diverging_bar',
 *   xKey: 'band',
 *   yKeys: ['men', 'women'],
 *   fillKeys: ['Men', 'Women'],
 *   orientation: Orientation.HORIZONTAL,
 *   xLabel: 'Age band',
 *   yLabel: 'People',
 * };
 * ```
 *
 * @example Waterfall chart
 * ```typescript
 * // The yKey holds each step's CONTRIBUTION; the adapter accumulates the
 * // running totals, because a waterfall bar floats between the total before
 * // the step and the total after it and neither number is in the data.
 * const config: RechartsAdapterConfig = {
 *   id: 'bridge-chart',
 *   title: 'Revenue Bridge',
 *   data: [
 *     { step: 'Opening', change: 1200, restates: true },
 *     { step: 'New sales', change: 450 },
 *     { step: 'Churn', change: -180 },
 *     { step: 'Closing', restates: true },
 *   ],
 *   chartType: 'waterfall',
 *   xKey: 'step',
 *   yKeys: ['change'],
 *   waterfallConfig: { totalKey: 'restates' },
 *   xLabel: 'Step',
 *   yLabel: 'Revenue ($k)',
 * };
 * ```
 *
 * @example Dumbbell chart
 * ```typescript
 * // Two yKeys, the starting end first, and `fillKeys` names them: those
 * // names are what the comparison is about, and the legend is where a
 * // sighted reader gets them.
 * const config: RechartsAdapterConfig = {
 *   id: 'life-chart',
 *   title: 'Life Expectancy, 1990 against 2020',
 *   data: [{ country: 'Japan', then: 78.9, now: 84.6 }],
 *   chartType: 'dumbbell',
 *   xKey: 'country',
 *   yKeys: ['then', 'now'],
 *   fillKeys: ['1990', '2020'],
 *   xLabel: 'Country',
 *   yLabel: 'Years',
 * };
 * ```
 *
 * @example Gantt chart
 * ```typescript
 * // One row per interval: `xKey` is its lane and the two `yKeys` its start
 * // and end. Declare `lanes` so a lane with nothing booked still exists —
 * // an empty row is a real statement about a schedule.
 * const config: RechartsAdapterConfig = {
 *   id: 'plan-chart',
 *   title: 'Release Plan',
 *   data: [{ task: 'Design', from: 0, to: 5 }, { task: 'Build', from: 3, to: 12 }],
 *   chartType: 'gantt',
 *   xKey: 'task',
 *   yKeys: ['from', 'to'],
 *   ganttConfig: { lanes: ['Design', 'Build', 'Launch'], unit: 'days' },
 *   xLabel: 'Task',
 *   yLabel: 'Day',
 * };
 * ```
 *
 * @example Gauge chart
 * ```typescript
 * // One data row, and everything the reading needs beyond its value comes
 * // from the config: "73" is not the reading, "73 out of 100, 7 below
 * // target, in the 'ok' band" is.
 * const config: RechartsAdapterConfig = {
 *   id: 'nps-chart',
 *   title: 'Net Promoter Score',
 *   data: [{ measure: 'NPS', score: 73 }],
 *   chartType: 'gauge',
 *   xKey: 'measure',
 *   yKeys: ['score'],
 *   gaugeConfig: {
 *     min: 0,
 *     max: 100,
 *     target: 80,
 *     bands: [{ to: 40, label: 'poor' }, { to: 70, label: 'ok' }, { to: 100, label: 'good' }],
 *   },
 * };
 * ```
 *
 * @example Treemap / sunburst / icicle
 * ```typescript
 * // `data` is the nested array Recharts is given, not the adapter's usual
 * // flat rows. `xKey` is the `<Treemap nameKey>` and the single `yKeys`
 * // entry its `dataKey`; children live under `children`, as Recharts
 * // requires. A `<SunburstChart data={{ name: 'World', children }}>` passes
 * // that same `children` array here, since it draws every node but the root,
 * // and an `'icicle'` takes the same nested array again.
 * const config: RechartsAdapterConfig = {
 *   id: 'regions-chart',
 *   title: 'Population by Region',
 *   data: [
 *     { name: 'Europe', children: [{ name: 'France', people: 67.4 }] },
 *     { name: 'Asia', children: [{ name: 'Japan', people: 125.1 }] },
 *   ],
 *   chartType: 'treemap',
 *   xKey: 'name',
 *   yKeys: ['people'],
 * };
 * ```
 *
 * @example Pie chart
 * ```typescript
 * // `xKey` is the Recharts `<Pie nameKey>` (the slice label) and the single
 * // `yKeys` entry is its `dataKey` (the slice magnitude).
 * const config: RechartsAdapterConfig = {
 *   id: 'fruit-chart',
 *   title: 'Fruit Sales',
 *   data: [{ fruit: 'Apples', units: 30 }, { fruit: 'Bananas', units: 50 }],
 *   chartType: 'pie',
 *   xKey: 'fruit',
 *   yKeys: ['units'],
 *   xLabel: 'Fruit',
 *   yLabel: 'Units',
 * };
 * ```
 *
 * @example Parallel coordinates
 * ```typescript
 * // `data` is the OBSERVATIONS with their raw values; the chart is drawn from
 * // a normalised transpose of them, because a <Line> binds to one yAxisId.
 * // MAIDR pitches each value against its own axis, so it must see the raw
 * // numbers — handed the normalised ones, every axis would run 0 to 1.
 * const config: RechartsAdapterConfig = {
 *   id: 'cars-chart',
 *   title: 'Cars by Specification',
 *   data: [{ car: 'Mazda RX4', mpg: 21, hp: 110, wt: 2.62 }],
 *   chartType: 'parallel',
 *   xKey: 'car',
 *   parallelConfig: {
 *     dimensions: ['mpg', 'hp', { label: 'Weight (1000 lb)', key: 'wt' }],
 *     labelKey: 'car',
 *   },
 *   xLabel: 'Variable',
 *   yLabel: 'Value',
 * };
 * ```
 *
 * @example Ridgeline plot
 * ```typescript
 * // One row per KDE sample, tagged with its group. `densityKey` names the
 * // density BEFORE the ridge offset: the offset is what keeps the curves from
 * // overlapping on screen and says nothing about any group.
 * const config: RechartsAdapterConfig = {
 *   id: 'temps-chart',
 *   title: 'Daily Temperature by Month',
 *   data: [{ month: 'Jan', temp: -4, density: 0.06, plotted: 11.06 }],
 *   chartType: 'ridgeline',
 *   xKey: 'temp',
 *   ridgelineConfig: { groupKey: 'month', valueKey: 'temp', densityKey: 'density' },
 *   xLabel: 'Temperature (C)',
 *   yLabel: 'Month',
 * };
 * ```
 *
 * @example Hexbin plot
 * ```typescript
 * // One row per occupied bin, its centre in DATA units. The lattice — rows
 * // from the bottom up, each ordered left to right — is assembled here, since
 * // a hex row staggers and a bin's index therefore is not its position.
 * const config: RechartsAdapterConfig = {
 *   id: 'diamonds-chart',
 *   title: 'Carat against Price',
 *   data: [{ cx: 0.5, cy: 1200, count: 43 }],
 *   chartType: 'hexbin',
 *   xKey: 'cx',
 *   yKeys: ['cy'],
 *   hexbinConfig: { countKey: 'count' },
 *   xLabel: 'Carat',
 *   yLabel: 'Price ($)',
 * };
 * ```
 *
 * @example Boxen (letter-value) plot
 * ```typescript
 * // One row per distribution, carrying the ladder computed from the sample.
 * // `p` is the TAIL probability, so 0.25 is the rung spanning the middle half.
 * const config: RechartsAdapterConfig = {
 *   id: 'latency-chart',
 *   title: 'Response Time by Region',
 *   data: [{
 *     region: 'East',
 *     median: 180,
 *     levels: [{ p: 0.25, lo: 150, hi: 240 }, { p: 0.125, lo: 130, hi: 310 }],
 *     high: [820, 910],
 *   }],
 *   chartType: 'boxen',
 *   xKey: 'region',
 *   boxenConfig: { upperOutliersKey: 'high' },
 *   xLabel: 'Region',
 *   yLabel: 'Milliseconds',
 * };
 * ```
 *
 * @example Composed chart (bar + line)
 * ```typescript
 * const config: RechartsAdapterConfig = {
 *   id: 'mixed-chart',
 *   title: 'Revenue and Trend',
 *   data: [{ month: 'Jan', revenue: 100, trend: 95 }],
 *   xKey: 'month',
 *   layers: [
 *     { yKey: 'revenue', chartType: 'bar', name: 'Revenue' },
 *     { yKey: 'trend', chartType: 'line', name: 'Trend' },
 *   ],
 *   xLabel: 'Month',
 *   yLabel: 'Value',
 * };
 * ```
 *
 * @example Multi-panel (faceted) figure — 1x2 grid of bar charts
 * ```typescript
 * const config: RechartsAdapterConfig = {
 *   id: 'sales-by-region',
 *   title: 'Sales by Region',
 *   xKey: 'quarter',           // top-level fields are defaults for every panel
 *   yKeys: ['revenue'],
 *   xLabel: 'Quarter',
 *   yLabel: 'Revenue ($)',
 *   subplots: [[
 *     { title: 'East', chartType: 'bar', data: eastData },
 *     { title: 'West', chartType: 'bar', data: westData },
 *   ]],
 * };
 * ```
 */
export interface RechartsAdapterConfig {
  /** Unique identifier for the chart (used for DOM IDs). */
  id: string;

  /** Chart title displayed in text descriptions. */
  title?: string;

  /** Chart subtitle. */
  subtitle?: string;

  /** Chart caption. */
  caption?: string;

  /**
   * Recharts data array. Each item is one data point with named fields.
   * Required in simple/composed mode. In subplot mode it acts as the
   * default data for panels that do not provide their own `data`, and may
   * be omitted when every panel does.
   */
  data?: Record<string, unknown>[];

  /**
   * Chart type for simple mode (single chart type with one or more series).
   * Mutually exclusive with `layers`.
   */
  chartType?: RechartsChartType;

  /**
   * Whether `xKey`'s values are instants: epoch milliseconds drawn on a time
   * scale (`<XAxis scale="time" />`), which is how Recharts plots a time
   * series. They are then announced as dates, in the reader's own time zone,
   * rather than as "1,705,298,400,000".
   *
   * {@link MaidrRecharts} reads it off the `scale` of the axis that carries
   * `xKey` in its own children, so a chart need not say it twice; set it for
   * a scale of the chart's own, or when using the hook, which sees no
   * children. Rows that give `xKey` as `Date` objects are read as dates
   * without it.
   */
  timeAxis?: boolean;

  /**
   * Whether `xKey` is placed along a number axis: an `<XAxis type="number">`,
   * or the `<YAxis>` of a chart drawn on its side, which is a number axis
   * unless it says `type="category"`.
   *
   * Read only when `data` has a missing row (`null` or `undefined`). Recharts
   * places a row on a category axis by its index among all the rows, so the
   * rows after a missing one are drawn at the wrong category; on a number
   * axis a line, step, area or scatter is drawn where its values put it, and
   * those keep their outline. {@link MaidrRecharts} reads it off the axis in
   * its own children; set it when using the hook, which sees no children.
   *
   * An `<XAxis>` without `type` is a category axis in every chart, a
   * `<ScatterChart>` included. Only the axis along `xKey` is read: a scatter
   * is taken to have a number axis for its other coordinate too. A bar,
   * stacked or dodged bar and every other chart type is placed by index
   * whatever its axis, so for them this changes nothing.
   */
  numberAxis?: boolean;

  /**
   * What the category axis prints for each row of `data`, in the same order:
   * the text its `tickFormatter` makes of the row's value under `xKey`. A
   * category is then announced by that text rather than by its value, so
   * timestamps on a category axis that prints "Jan 5" are read as "Jan 5".
   *
   * {@link MaidrRecharts} fills it in by calling the `tickFormatter` of the
   * category axis in its own children on every row. Set it when using the
   * hook, which sees no children:
   * `data.map((row, index) => format(row[xKey], index))`, where `index`
   * counts only the rows that are not missing, as Recharts counts its ticks
   * (a missing row takes `null`). An entry that is
   * not a string with text in it or a finite number leaves its row's value
   * as it is.
   *
   * Read for line, step and area charts and for the category axis of a bar
   * chart, in simple and composed mode. Not read where the positions are
   * announced as dates (`timeAxis`, or `Date` rows), nor in subplot mode.
   */
  categoryNames?: readonly (string | number | null)[];

  /**
   * Whether the axis carrying the categories is drawn from its far end.
   *
   * Not a prop an author sets: {@link MaidrRecharts} derives it by reading
   * `reversed` off the `<XAxis>` / `<YAxis>` inside its own children that the
   * series are drawn on, which is where Recharts states it and where the
   * converter cannot otherwise see it (#1017).
   */
  categoryAxisReversed?: boolean;

  /**
   * Which way a step curve's riser goes: `'hv'` holds the level and jumps at
   * the next sample (`<Line type="stepAfter">`), `'vh'` jumps at the current
   * one (`type="stepBefore"`).
   *
   * Read for `'step'` and for the area types, whose trace carries a step the
   * same way. {@link MaidrRecharts} fills it in from the `<Line>` / `<Area>`
   * inside its own children when a step chart does not declare one, so an
   * author usually need not.
   *
   * Left undefined rather than defaulted when nothing says. Every curve
   * Recharts draws has a name — `hv`, `vh`, or `mid` for the centred
   * `type="step"` — so a default here would be substituting one of them for a
   * config that named none, and an undeclared direction is the one case
   * `StepTrace` is written to expect.
   */
  stepDirection?: StepDirection;

  /**
   * The same answer per panel, in the grid's row-major order, in subplot mode.
   *
   * A panel has its own chart and so its own axes: one verdict for the whole
   * grid would apply the first panel's answer to every other. Derived by
   * {@link MaidrRecharts} from each panel's own child element.
   */
  categoryAxisReversedPerPanel?: boolean[];

  /**
   * Where a `<Pie>` starts and ends, in Recharts' own terms: degrees
   * counterclockwise from 3 o'clock, `startAngle` 0 and `endAngle` 360 by
   * default — which draws the slices counterclockwise from the right, not
   * clockwise from the top. MAIDR walks a pie clockwise, so the layer says
   * which way the wedges were laid out and where the ring begins, and the
   * trace turns the walk round to match; the `startAngle={90}
   * endAngle={-270}` recipe for a clockwise pie from 12 o'clock reads as
   * exactly that. A `polar_area` is read the same way, its coxcomb being a
   * `<Pie>` as well, with its first spoke in the middle of the first wedge.
   *
   * Read off the `<Pie>` in `children` by {@link MaidrRecharts} when not
   * given, in simple and composed mode; through {@link useRechartsAdapter}
   * it is yours to state. Left out, Recharts' defaults are assumed.
   */
  pieAngles?: RechartsPieAngles;

  /**
   * The series of a line-family chart that draw their dots, by `dataKey`, in
   * the order the chart draws them; `null` for one whose `dataKey` is not a
   * string.
   *
   * Recharts writes nothing on a series' dots that says which series they
   * belong to, so on a chart of several series -- lines, areas, radars, bump
   * and survival charts and precision-recall curves -- each series' dots are
   * named by their place among the series that draw dots, and the highlight
   * marks the dot of the point being read. A series drawn without dots has no
   * place, which is why this lists the ones that do.
   *
   * Read off the `<Line>`, `<Area>` or `<Radar>` elements in `children` by
   * {@link MaidrRecharts} when not given, in simple mode; through
   * {@link useRechartsAdapter} it is yours to state. Left out, or naming a
   * series twice or not at all, a chart of several series is not highlighted.
   */
  dotSeries?: (string | null)[];

  /**
   * Where a `'bump'` chart draws first place: `'top'` on a chart whose rank
   * axis is `<YAxis reversed>`, as a bump chart is usually drawn, `'bottom'`
   * on one whose rank axis runs up the page, as an ordinary `<YAxis>` does.
   * Up and Down move to the place drawn above and below.
   *
   * {@link MaidrRecharts} says `'top'` when the first `<YAxis>` its
   * `children` draw is `reversed` -- passing over one under `hide`, unless
   * every one is -- in simple and composed mode, and nothing otherwise. A
   * grid reads no panel's axis, and this, given on the grid, reaches every
   * panel; through {@link useRechartsAdapter} it is yours to state. Left
   * out, MAIDR reads it from the highlighted dots where it can, and otherwise
   * moves Up to the next larger rank number. Give it for a chart whose rank
   * axis is turned another way, by its `domain` or a scale of its own, or is
   * not the first `<YAxis>` it draws.
   */
  firstPlace?: 'top' | 'bottom';

  /** Key in data objects for x-axis values. */
  xKey: string;

  /**
   * Keys in data objects for y-axis values (simple mode).
   * Each key creates a separate data series.
   * Mutually exclusive with `layers`.
   */
  yKeys?: string[];

  /**
   * Layer configurations for composed charts (composed mode).
   * Each layer defines a chart type and data key.
   * Mutually exclusive with `chartType`/`yKeys`.
   */
  layers?: RechartsLayerConfig[];

  /**
   * Panel configurations for multi-panel (faceted) figures (subplot mode).
   * Mutually exclusive with the top-level `chartType` and `layers`.
   *
   * A 2D array describes the panel grid directly in row-major visual
   * reading order (`subplots[0][0]` is the top-left panel). A flat array
   * is chunked into rows of {@link columns} panels (one single row when
   * `columns` is omitted). Rows may be ragged but never empty.
   *
   * When rendering through `<MaidrRecharts>`, pass one Recharts chart per
   * panel as children in the same row-major order — each child is wrapped
   * in a generated `.maidr-panel-<row>-<col>` div used for per-panel
   * highlight scoping. See {@link RechartsSubplotConfig.panelSelector} for
   * the custom-DOM escape hatch.
   */
  subplots?: RechartsSubplotConfig[] | RechartsSubplotConfig[][];

  /**
   * Number of panels per row when `subplots` is a flat array.
   * Ignored when `subplots` is already a 2D grid.
   */
  columns?: number;

  /** X-axis label. */
  xLabel?: string;

  /** Y-axis label. */
  yLabel?: string;

  /** Bar/box chart orientation. Defaults to vertical. */
  orientation?: Orientation;

  /**
   * Display names for each series in stacked/dodged/normalized/diverging bar
   * charts. Maps 1:1 with `yKeys` — the i-th fillKey names the i-th yKey.
   * When omitted, the yKey strings are used as fill labels.
   *
   * A dumbbell reads them as the names of its two ends. They are the content
   * of that comparison: announced as "start" and "end", a chart of life
   * expectancy in 1990 against 2020 tells the reader which dot they are on
   * and not which year it is.
   */
  fillKeys?: string[];

  /**
   * Histogram bin range configuration.
   *
   * Required when `chartType` is `'histogram'`, unless every bin's `xKey`
   * label is itself a number — then each bin is read as a zero-width bin at
   * its label. A label such as `'0-10'` places nothing, and a histogram
   * carrying those without this config is refused rather than announced with
   * a bin range nothing stated.
   */
  binConfig?: HistogramBinConfig;

  /**
   * Flow link configuration.
   * Required when `chartType` is `'alluvial'` or `'sankey'`.
   */
  flowConfig?: FlowLinkConfig;

  /**
   * Point labels and cutoffs for a volcano or Manhattan plot.
   * Used when `chartType` is `'volcano'` or `'manhattan'`.
   */
  volcanoConfig?: VolcanoPointConfig;

  /**
   * The third value and the groups of a scatter chart.
   * Used when `chartType` is `'scatter'`.
   */
  scatterConfig?: ScatterSeriesConfig;

  /**
   * Interval configuration.
   * Used when `chartType` is `'error_bar'` or `'forest'`.
   */
  errorConfig?: ErrorIntervalConfig;

  /**
   * Forest plot configuration.
   * Used when `chartType` is `'forest'`.
   */
  forestConfig?: ForestPlotConfig;

  /**
   * Survival curve configuration.
   * Used when `chartType` is `'survival'`.
   */
  survivalConfig?: SurvivalCurveConfig;

  /**
   * Precision-recall curve configuration.
   * Used when `chartType` is `'pr_curve'`.
   */
  prCurveConfig?: PrCurveConfig;

  /**
   * Fan chart bands.
   * Required when `chartType` is `'percentile_band'`.
   */
  percentileBandConfig?: PercentileBandConfig;

  /**
   * Waterfall step configuration.
   * Used when `chartType` is `'waterfall'`.
   */
  waterfallConfig?: WaterfallStepConfig;

  /**
   * Gantt lane configuration.
   * Used when `chartType` is `'gantt'`.
   */
  ganttConfig?: GanttChartConfig;

  /**
   * Gauge range, target and bands.
   * Required when `chartType` is `'gauge'`.
   */
  gaugeConfig?: GaugeDialConfig;

  /**
   * Axis order and raw value keys for a parallel coordinates plot.
   * Required when `chartType` is `'parallel'`.
   */
  parallelConfig?: ParallelAxesConfig;

  /**
   * Group, value and density keys for a ridgeline plot.
   * Required when `chartType` is `'ridgeline'`.
   */
  ridgelineConfig?: RidgelineCurveConfig;

  /**
   * Bin centre, count and lattice row keys for a hexbin plot.
   * Used when `chartType` is `'hexbin'`.
   */
  hexbinConfig?: HexbinLatticeConfig;

  /**
   * Median, ladder and outlier keys for a boxen plot.
   * Used when `chartType` is `'boxen'`.
   */
  boxenConfig?: BoxenLadderConfig;

  /**
   * Custom CSS selector override for SVG highlighting.
   *
   * By default the adapter generates selectors from Recharts' built-in
   * class names. For multi-series charts, CSS selectors cannot reliably
   * distinguish between series, so highlighting is disabled.
   *
   * To enable highlighting for multi-series charts, add a custom
   * `className` to each Recharts component and pass the selector here:
   *
   * @example
   * ```tsx
   * <Bar className="revenue-bar" dataKey="revenue" />
   * // then set selectorOverride: '.revenue-bar .recharts-bar-rectangle'
   * ```
   */
  selectorOverride?: string;
}

/**
 * Props for the MaidrRecharts wrapper component.
 */
/**
 * A `<Pie>`'s `startAngle` / `endAngle` props, as Recharts reads them:
 * degrees counterclockwise from 3 o'clock, sweeping from the first to the
 * second. See {@link RechartsAdapterConfig.pieAngles}.
 */
export interface RechartsPieAngles {
  /** Where the first slice begins. Recharts' default is 0, 3 o'clock. */
  startAngle?: number;
  /** Where the last slice ends. Recharts' default is 360. */
  endAngle?: number;
}

export interface MaidrRechartsProps extends RechartsAdapterConfig {
  /** Recharts chart component(s) to make accessible. */
  children: React.ReactNode;
}
