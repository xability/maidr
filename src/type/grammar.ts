import type { HoverMode } from './settings';

/**
 * Represents the trend direction for candlestick data points.
 * Used across the application for audio palette selection and data representation.
 */
export type CandlestickTrend = 'Bull' | 'Bear' | 'Neutral';

/**
 * Format function signature for axis values.
 * Takes a value (number or string) and returns a formatted string.
 *
 * @example
 * // Currency formatting
 * const currencyFormat: FormatFunction = (v) => `$${Number(v).toFixed(2)}`;
 *
 * @example
 * // Date formatting
 * const dateFormat: FormatFunction = (v) => new Date(v).toLocaleDateString();
 */
export type FormatFunction = (value: number | string) => string;

/**
 * Supported format type specifiers for JSON/HTML API.
 */
export type FormatType = 'currency' | 'percent' | 'fixed' | 'number' | 'date' | 'scientific';

/**
 * Configuration for formatting values on an axis.
 *
 * Two ways to specify formatting:
 * 1. `function` - Function body string (for custom logic)
 * 2. `type` - Format type specifier (for common patterns)
 *
 * @example
 * // Using function string
 * { "function": "return `$${Number(value).toFixed(2)}`" }
 *
 * @example
 * // Using type specifier
 * { "type": "currency", "decimals": 2 }
 */
export interface AxisFormat {
  /**
   * Function body string for custom formatting.
   * The function receives `value` as parameter and must return a string.
   *
   * @example
   * // Currency formatting
   * { "function": "return `$${Number(value).toFixed(2)}`" }
   *
   * @example
   * // Date formatting
   * { "function": "return new Date(value).toLocaleDateString('en-US')" }
   */
  function?: string;

  /**
   * Format type specifier for common formatting patterns.
   * Use with `decimals`, `currency`, `locale`, `dateOptions` for customization.
   *
   * @example
   * { "type": "currency", "currency": "USD", "decimals": 2 }
   * { "type": "percent", "decimals": 1 }
   * { "type": "date", "dateOptions": { "month": "short", "day": "numeric" } }
   */
  type?: FormatType;

  /**
   * Number of decimal places for numeric formatters.
   * Used with: currency, percent, fixed, number, scientific
   * @default varies by type
   */
  decimals?: number;

  /**
   * ISO 4217 currency code for currency formatter.
   * @default 'USD'
   */
  currency?: string;

  /**
   * BCP 47 locale string for locale-aware formatters.
   * Used with: currency, number, date, percent, fixed, scientific
   *
   * A format without one reads in the language MAIDR speaks to the reader,
   * `'en-US'` for English. Name a locale to read the axis in that one
   * whatever the reader's language.
   * @default the language MAIDR speaks, `'en-US'` for English
   */
  locale?: string;

  /**
   * Options for Intl.DateTimeFormat when using date type.
   *
   * Epoch milliseconds are read in the reader's own time zone unless the
   * options name a `timeZone`. A date written without a time of day, such as
   * `"2023-01-15"`, is read as that day in every zone.
   *
   * @example
   * { "month": "short", "day": "numeric" } // "Jan 15"
   * { "year": "numeric", "month": "long" } // "January 2024"
   */
  dateOptions?: Intl.DateTimeFormatOptions;

  /**
   * The span of time one unit of the axis's values stands for, on an axis
   * whose values are times: `'day'` for matplotlib's and R's dates,
   * `'second'` for a Unix timestamp, `'millisecond'` for a JavaScript one.
   *
   * A `function` format says how a time reads and nothing about what its
   * numbers count, so a length along the axis -- a histogram's bin width --
   * read as a bare number: weekly bins of matplotlib dates, "constant 7".
   * With a unit it reads as a span of time, "constant 1 week". It applies to
   * any format but a `date` one -- a `number` format over Unix seconds can
   * carry one as well as a `function` can. A `date` format's values are epoch
   * milliseconds, which is how it prints them, so it ignores a unit and says
   * so in the console. Each unit may be written in the singular or the plural
   * and in any case -- `"day"`, `"days"`, `"Day"` -- though the type lists the
   * singular. Any other string is ignored, and the console says so.
   *
   * @example
   * { "function": "return new Date(value * 864e5).toISOString().slice(0, 10);", "unit": "day" }
   */
  unit?: TimeUnit;
}

/**
 * A span of time one unit of an axis's values stands for. See
 * {@link AxisFormat.unit}.
 */
export type TimeUnit = 'millisecond' | 'second' | 'minute' | 'hour' | 'day';

/**
 * Configuration options for violin plot display.
 * Controls which summary statistics are shown in the violin box overlay.
 * Sent from the Python backend alongside violin_kde and violin_box layers.
 */
export interface ViolinOptions {
  /** Show median line marker. Default: true */
  showMedian?: boolean;
  /** Show mean value marker. Default: false */
  showMean?: boolean;
  /** Show extrema (min/max) markers. Default: true */
  showExtrema?: boolean;
}

/**
 * Data point for violin KDE (kernel density estimation) curves.
 * Library-agnostic — no SVG coordinates embedded in data.
 * The density field falls back to width if absent.
 */
export interface ViolinKdePoint {
  /** Categorical label for the violin (e.g., "setosa") */
  x: string | number;
  /** Position along the density axis */
  y: number;
  /** KDE density value at this point. Falls back to `width` if absent. */
  density?: number;
  /** Half-width of the violin at this Y level (used as density fallback) */
  width?: number;
  /** SVG viewport x-coordinate for highlight positioning (provided by backend) */
  svg_x?: number;
  /** SVG viewport y-coordinate for highlight positioning (provided by backend) */
  svg_y?: number;
}

/**
 * Callback invoked when the active data point changes during navigation.
 * Used by canvas-based charting libraries (e.g., Chart.js) for visual highlighting.
 *
 * `null` means no data point is active — the cursor has left a subplot for the
 * figure lobby of a multi-panel chart. A consumer drawing an overlay must clear
 * it, since there is no other signal that the selection ended: without one, the
 * last point's highlight stays on screen and follows the user to another panel,
 * pointing at a chart it does not belong to.
 *
 * @param info - The current navigation position, or `null` when nothing is
 *   selected
 * @param info.layerId - The ID of the active layer/trace
 * @param info.row - The current row index (e.g., dataset index)
 * @param info.col - The current column index (e.g., data point index)
 * @param info.pointIndices - Present only for a point cloud (scatter, volcano,
 *   manhattan), whose selection is a *set of points* rather than a cell of a
 *   grid: the indices into that layer's `data` array — as the producer supplied
 *   it — of every point the highlight covers. When it is present `row` and
 *   `col` are both `-1`, because no row/column pair can name the selection, and
 *   a consumer that bounds-checks them (as it must) then clears the overlay
 *   rather than outlining an arbitrary mark.
 * @param panel - With `null`, the subplot the lobby is on, which a consumer
 *   can outline once it has cleared the point: MAIDR outlines a panel itself
 *   only where it can find one in the page, and a canvas chart draws its
 *   panels where MAIDR finds nothing.
 */
export type NavigateCallback = (info: {
  layerId: string;
  row: number;
  col: number;
  pointIndices?: readonly number[];
} | null, panel?: LobbyPanel) => void;

/**
 * The subplot the figure lobby is on, as {@link NavigateCallback} reports it.
 */
export interface LobbyPanel {
  /** The ids of the subplot's layers, in order, which name its panel. */
  layerIds: readonly string[];
}

/**
 * A position a host asks MAIDR to move its cursor to.
 *
 * The inbound counterpart of {@link NavigateCallback}, spelled in the same
 * currency so a host can hand back what it was given: a `{row, col}` cell for
 * a grid-shaped trace, or a `pointIndex` into the layer's `data` array for a
 * point cloud, where no row/column pair names a mark. It is what lets a
 * click in the host's own chart -- a Tableau mark, a canvas hit-test -- land
 * the reader on the same mark, so a sighted colleague pointing at a bar and a
 * screen-reader user reading the chart are on the same one.
 *
 * Delivered through `window.maidrLive.navigateTo` or `navigateMaidr`; see
 * `docs/LIVE_DATA.md`.
 */
export type NavigationTarget
  = | { layerId: string; row: number; col: number }
    | { layerId: string; pointIndex: number };

/**
 * Root MAIDR data structure containing figure metadata and subplot grid.
 * This is the type for the `data` prop passed to the `<Maidr>` React component.
 *
 * @example
 * ```typescript
 * const data: Maidr = {
 *   id: 'my-chart',
 *   title: 'Sales by Quarter',
 *   subplots: [[{
 *     layers: [{
 *       id: '0',
 *       type: 'bar',
 *       axes: { x: 'Quarter', y: 'Revenue' },
 *       data: [{ x: 'Q1', y: 120 }, { x: 'Q2', y: 200 }],
 *     }],
 *   }]],
 * };
 * ```
 */
export interface Maidr {
  /** Unique identifier for the chart. Used for DOM element IDs. */
  id: string;
  /** Chart title displayed in text descriptions. */
  title?: string;
  /** Chart subtitle. */
  subtitle?: string;
  /** Chart caption. */
  caption?: string;
  /**
   * Optional figure-wide axis labels shared across every subplot — e.g. a facet
   * grid whose panels all sit on one common X and Y axis drawn at the figure
   * margins. Only `label` is honored at the figure level, so the type is
   * narrowed to `Pick<AxisConfig, 'label'>` (a layer's `min` / `max` /
   * `tickStep` / `format` have no figure-wide meaning and would be silently
   * ignored — the narrower type surfaces that as a compile error instead).
   *
   * When present and authored, the figure lobby's `l x` / `l y` announce these
   * as the figure-wide label; when omitted they fall back to the focused
   * subplot's own axis, so existing charts are unaffected.
   *
   * @example
   * axes: { x: { label: "Year" }, y: { label: "Revenue" } }
   */
  axes?: {
    x?: Pick<AxisConfig, 'label'>;
    y?: Pick<AxisConfig, 'label'>;
  };
  /**
   * 2D grid of subplots. Each row is an array of subplots.
   * For a single chart, use `[[{ layers: [...] }]]`.
   */
  subplots: MaidrSubplot[][];
  /**
   * Enables live/realtime mode for this chart. When true:
   * - React consumers can update the `data` prop to replace the chart data in place.
   * - Script-tag consumers can push updates via `window.maidrLive.setData()` /
   *   `window.maidrLive.appendData()`.
   * - The 'M' key toggles monitor mode, which auto-sonifies and announces
   *   newly appended data points.
   *
   * Static charts (the default) are unaffected.
   */
  live?: boolean;
  /**
   * Sliding window size for streaming data. When set, appending a data point
   * beyond this width drops the oldest point(s), keeping at most `maxWidth`
   * points per series. Only applies to `appendData` updates.
   */
  maxWidth?: number;
  /**
   * How the pointer moves the reader's position in this chart, and so what it
   * highlights: `pointermove` (the default) follows the pointer as it hovers,
   * `click` moves only on a click, and `off` leaves the pointer out of it.
   *
   * This is the chart's starting value for the reader's "Hover Mode" setting.
   * A reader who has changed that setting keeps their mode on every chart.
   * Any other value is ignored with a console warning.
   */
  hoverMode?: HoverMode;
  /**
   * Optional callback invoked when the active data point changes.
   * Used by canvas-based charting libraries (e.g., Chart.js) for visual highlighting,
   * since canvas elements cannot be targeted with CSS selectors.
   *
   * This field is not serializable as JSON; it is only available when constructing
   * MAIDR data programmatically (e.g., via the Chart.js plugin or React API).
   */
  onNavigate?: NavigateCallback;
}

/**
 * Subplot data structure containing optional legend and trace layers.
 * A subplot groups one or more layers (traces) that share the same coordinate space.
 *
 * @example
 * ```typescript
 * const subplot: MaidrSubplot = {
 *   layers: [
 *     { id: '0', type: 'bar', axes: { x: 'X', y: 'Y' }, data: [...] },
 *     { id: '1', type: 'line', axes: { x: 'X', y: 'Y' }, data: [...] },
 *   ],
 * };
 * ```
 */
export interface MaidrSubplot {
  /** Legend labels for multi-series plots. */
  legend?: string[];
  /** CSS selector for the subplot container element. */
  selector?: string;
  /** Array of trace layers in this subplot. */
  layers: MaidrLayer[];
}

/**
 * Data point for bar charts with x and y coordinates.
 */
export interface BarPoint {
  x: string | number;
  y: number | string;
}

/**
 * Data point for boxplots containing quartiles, min/max, and outliers.
 */
export interface BoxPoint {
  z: string;
  /**
   * The group's name as the segmented-style producers write it.
   *
   * `z` is the field this schema asks for and the one to prefer, but the
   * violin bindings emit `fill` and no `z` at all -- the shipped
   * `examples/violin.html` is one -- so a reader of those charts was shown a
   * blank Group column and heard "326 (undefined)" for every extreme. Read as
   * a fallback rather than replacing `z`, since a producer may send either.
   */
  fill?: string;
  lowerOutliers: number[];
  min: number;
  q1: number;
  q2: number;
  q3: number;
  max: number;
  upperOutliers: number[];
  /** Mean value for violin plots when mean display is enabled. */
  mean?: number;
}

/**
 * One rung of a letter-value ladder: a pair of quantiles symmetric about the
 * median.
 *
 * `p` is the *tail* probability, which is how letter-value plots are defined
 * and how the libraries that draw them report it: `p = 0.25` is the rung
 * spanning the middle half, `p = 0.125` the middle three quarters, and so on
 * inwards from the median. The trace converts it to percentiles for the
 * announcement, because "the 12.5th percentile" is a number a reader can
 * place and "p is 0.125" is one they have to convert.
 */
export interface LetterValueLevel {
  /**
   * Tail probability, strictly between 0 and 0.5.
   *
   * The median is carried separately on `BoxenPoint` and is not a rung, so
   * `0.5` is out of range rather than a way of naming it: a rung at `0.5`
   * would put two positions labelled `50th percentile` either side of the one
   * already called `median`. Values outside the range are dropped.
   */
  p: number;
  /** The lower quantile of the pair: the `p` quantile. */
  lo: number;
  /** The upper quantile of the pair: the `1 - p` quantile. */
  hi: number;
}

/**
 * One boxen (letter-value) plot: a median, a ladder of quantile pairs around
 * it, and whatever fell outside the deepest rung.
 *
 * A box plot's five-number summary is this shape with exactly one rung, and
 * that fixed depth is the reason it cannot express a boxen: the point of a
 * letter-value plot is that a large sample gets *more* rungs, so the tails
 * stay legible instead of collapsing into a whisker and a scatter of dots.
 */
export interface BoxenPoint {
  /** The category this boxen summarises. */
  z: string;
  /** The middle of the distribution. */
  median: number;
  /**
   * The rungs, which the trace sorts outward from the median rather than
   * trusting the order they arrive in -- a producer emitting them
   * inward-first would otherwise be navigated backwards.
   */
  levels: LetterValueLevel[];
  /**
   * Values beyond the deepest rung, below it and above it. Each is a stop of
   * its own, walked in value order past that end of the ladder.
   */
  lowerOutliers?: number[];
  upperOutliers?: number[];
}

/**
 * DOM selectors for one boxen distribution: the element its ladder is drawn
 * as, and the marks of the outliers drawn beyond it.
 *
 * A plain string naming a distribution is `ladder` on its own. `outliers`
 * lets each outlier outline its own mark rather than the whole distribution:
 * every selector in it is resolved and the marks concatenated, then paired
 * with the distribution's outliers, both sides, by where they are drawn along
 * the value axis, the right way round on a reversed one -- so neither their
 * order nor how many selectors name them matters, and a selector matching
 * every mark of a flier group is enough, as long as there is one mark per
 * outlier. Any other number of marks outlines the whole distribution at its
 * outliers.
 */
export interface BoxenSelector {
  /** The element the distribution's ladder is drawn as. */
  ladder: string;
  /** The marks of its outliers, one per value of `lowerOutliers` and `upperOutliers` together. */
  outliers?: string[];
}

/**
 * DOM selectors for one boxen distribution that no element holds: its boxes,
 * as a row of a boxen's selector grid lists them, and the marks of the
 * outliers drawn beyond them.
 *
 * A stacked bar chart draws each box of a ladder in a `<Bar>` of its own, so
 * there is no element to name as a {@link BoxenSelector}'s `ladder`, and a
 * grid row has no place for the outliers' marks. `boxes` is read as a grid
 * row is, and `outliers` as a {@link BoxenSelector}'s.
 */
export interface BoxenBoxesSelector {
  /** The distribution's boxes, lowest value first; a `null` names none. */
  boxes: (string | null)[];
  /** The marks of its outliers, one per value of `lowerOutliers` and `upperOutliers` together. */
  outliers?: string[];
}

/**
 * DOM selectors for boxplot visual elements.
 */
export interface BoxSelector {
  lowerOutliers: string[];
  min: string;
  iq: string;
  q2: string;
  max: string;
  upperOutliers: string[];
  /** CSS selector for mean marker element in violin plots. */
  mean?: string;
  /** Optional direct CSS selector for Q1 element (bypasses iq edge derivation). */
  q1?: string;
  /** Optional direct CSS selector for Q3 element (bypasses iq edge derivation). */
  q3?: string;
}

/**
 * Data point for candlestick charts with OHLC values, volume, and trend information.
 */
export interface CandlestickPoint {
  value: string;
  /**
   * The period's opening price, where the chart records one.
   *
   * Optional because a real and common price chart does not have it.
   * Highcharts registers three price series and only two carry an open:
   * `candlestick` and `ohlc` do, and `hlc` draws the same high, low and
   * close without it. Required, the field forced that chart to be declined
   * outright -- announcing it as an error bar would have been exact in the
   * data and wrong in the name, which is the trade #1140 rules out.
   *
   * The same shape `ErrorBarPoint.y` took in #1047 for the band that draws
   * only bounds: absent means the chart never had one, not that it is zero.
   *
   * Its absence removes more than a row. The **body** is what an open makes
   * -- so a candle without one has no bullish/bearish/neutral trend, no
   * shape, and no pattern with its neighbours, because every one of those is
   * a statement about the body. {@link Candlestick} drops the section, the
   * trend and all of the pattern asides together rather than announcing any
   * of them empty.
   */
  open?: number;
  high: number;
  low: number;
  close: number;
  /** Optional volume data. May be undefined when source (e.g., Google Charts) doesn't provide it. */
  volume?: number;
  /**
   * Which way the body ran, absent on a candle with no {@link
   * CandlestickPoint.open} to measure it against.
   */
  trend?: CandlestickTrend;
  volatility: number;
}

/**
 * One estimate with the interval drawn around it.
 *
 * The interval is the reason this is a point shape of its own rather than a
 * scatter point: a chart drawn this way carries two magnitudes at every
 * sample — the estimate, and how far from it the data is consistent with —
 * and a reading that names only the first drops the part most statistical
 * graphics are drawn to show.
 *
 * `lower` and `upper` are absolute positions on the value axis, not offsets
 * from `y`. Producers disagree about which they hand out (matplotlib's
 * `yerr` is an offset, Vega-Lite's `errorbar` computes bounds), so the
 * schema fixes one and each adapter converts to it.
 *
 * The bounds are optional and independently so: a one-sided interval — an
 * upper bound with no lower, say — is a real chart, and dropping the point
 * for want of its other half would lose the estimate too.
 *
 * The *estimate* is optional for the mirror-image reason. A band with two
 * bounds and nothing between them is a real chart too — Highcharts draws it
 * as `arearange`, and the same shape arrives from `Plot.areaY` with
 * `y1`/`y2`, from `geom_ribbon`, and from `fill_between` without a centre
 * line. There is no honest number to put here for one: the midpoint is a
 * value the chart never draws, and either bound announced as the estimate
 * loses the other and implies a point reading the chart does not make
 * (#1047).
 */
export interface ErrorBarPoint {
  /** Position along the main axis. */
  x: number | string;
  /**
   * The estimate itself: a mean, a median, a fitted value.
   *
   * Absent on a band that draws only bounds. {@link ForestPoint} re-declares
   * it required, because a forest plot's whole reading is whether the
   * interval crosses the null *relative to the estimate* — so the shape that
   * needs it says so, rather than every reader of this one assuming it.
   */
  y?: number;
  /** Absolute lower bound of the interval, when the chart draws one. */
  yMin?: number;
  /** Absolute upper bound of the interval, when the chart draws one. */
  yMax?: number;
  /**
   * Name of the group this estimate belongs to, for a chart drawing an
   * interval per group at each category.
   *
   * Named to match {@link LinePoint.z} and carried for the same reason. A
   * dodged error bar over two treatments puts two estimates at every
   * category, and without this they arrive as two readings of one name with
   * nothing telling them apart. The grouping cannot be recovered from
   * emission order, because nothing states that order — so the comparison the
   * chart exists to support, whether one group's interval overlaps another's,
   * is the thing that goes missing (#942).
   *
   * Meaningful on the grouped shape, `ErrorBarPoint[][]`, where every point
   * in a series carries the same value. A single-series chart has one group
   * and needs no name for it.
   *
   * @example
   * { x: 'a', y: 2, yMin: 1.5, yMax: 2.9, z: 'control' }
   */
  z?: string;
}

/**
 * An {@link ErrorBarPoint} whose estimate is known.
 *
 * {@link ErrorBarPoint.y} is optional because a band may draw only bounds,
 * but most producers of an interval do compute an estimate and drop the
 * sample when they cannot — and a {@link ForestPoint} requires one. This
 * names that guarantee so a producer can state it once, at the point where
 * it is actually enforced, instead of every consumer asserting it (#1047).
 */
export type EstimatedPoint = ErrorBarPoint & { y: number };

/**
 * One row of a forest plot: a study's effect estimate with its interval.
 *
 * A meta-analysis draws one of these per study against a shared null line,
 * with a pooled summary at the foot. It is an {@link ErrorBarPoint} laid out
 * on a categorical row axis, plus the two things that make the figure a
 * forest plot rather than a row of intervals.
 */
export interface ForestPoint extends ErrorBarPoint {
  /**
   * The study's effect estimate.
   *
   * Required here where {@link ErrorBarPoint.y} is optional. A forest plot
   * is read by whether each interval crosses the null, and that question is
   * only answerable *relative to the estimate* — a row without one is not a
   * study with a missing number, it is not a forest plot row at all (#1047).
   */
  y: number;

  /**
   * The study's weight in the pooled estimate, as a fraction of one.
   *
   * A forest plot encodes this as marker *area*, which is a magnitude a
   * reader is otherwise never told: two studies whose intervals look alike
   * can contribute wholly differently to the result.
   */
  weight?: number;

  /**
   * Marks the pooled summary rather than a study.
   *
   * It is a different kind of row -- it is not evidence, it is what the
   * evidence came to -- and announcing it as one more study invites a reader
   * to count it among them.
   */
  pooled?: boolean;
}

/**
 * Display configuration for a forest plot layer.
 */
export interface ForestOptions {
  /**
   * The value that means "no effect" -- 1 for a ratio measure, 0 for a
   * difference.
   *
   * Whether an interval crosses it *is the result for that study*, so the
   * trace announces the crossing. There is deliberately **no default**: a
   * ratio chart guessed at 0 would report every study as not crossing, since
   * odds ratios are all positive, and that is a confident wrong answer given
   * to every row. A layer that does not declare it gets the estimate, the
   * interval and the weight, and no claim about significance.
   */
  nullValue?: number;
}

/**
 * What a waterfall step does to the running total.
 *
 * `total` marks a step that restates the running total rather than changing
 * it — the opening and closing bars, and any subtotal drawn along the way.
 * Those sit on the baseline instead of floating, and a reader told a subtotal
 * "rose by 950" would be hearing a contribution the chart never made.
 */
export type WaterfallKind = 'increase' | 'decrease' | 'total';

/**
 * One step of a waterfall chart.
 *
 * A waterfall answers "how did we get from here to there", so a step carries
 * two numbers that a bar chart would conflate: the contribution it made
 * (`delta`) and the running total it produced (`end`). The bar is drawn
 * floating between `start` and `end`, which is why neither alone describes it
 * — the height is the contribution and the position is the total.
 *
 * `start` and `end` are absolute positions on the value axis, so a producer
 * that only knows offsets has to accumulate them before emitting, the same
 * way {@link ErrorBarPoint} fixes absolute bounds.
 */
export interface WaterfallPoint {
  /** The step's label along the category axis. */
  x: number | string;
  /** Running total before this step. */
  start: number;
  /** Running total after this step. */
  end: number;
  /**
   * The signed contribution, `end - start`.
   *
   * Carried rather than derived because a producer may round the two totals
   * for display, and a delta recomputed from rounded ends is not the number
   * the chart's own label shows.
   */
  delta: number;
  /** Whether the step adds, subtracts, or restates the total. */
  kind: WaterfallKind;
}

/**
 * One term of a word cloud.
 *
 * A word cloud is the canonical chart that carries real data while being
 * readable only by eye: the weight is encoded as glyph size and written down
 * nowhere on the page. Structurally it is a categorical label and a
 * magnitude, which is why it needs no shape of its own beyond naming them.
 */
export interface WordCloudPoint {
  /** The term. */
  x: string;
  /**
   * Its weight -- a frequency, a score, a count.
   *
   * Widened to accept a string for the same reason {@link BarPoint.y} is:
   * hand-authored JSON and some producers send numbers as strings, and the
   * trace coerces on the way in. Declaring it `number` alone would not stop
   * one arriving, it would only stop the compiler from admitting it -- and a
   * string reaching the description's running total would concatenate rather
   * than add.
   */
  y: number | string;
}

/**
 * One qualitative band of a bullet chart, named and bounded above.
 *
 * Bands partition the range, so only the upper edge is carried: a band starts
 * where the previous one ended, and the first starts at the gauge's `min`.
 * Carrying both edges would let a chart declare overlapping or gapped bands
 * that the drawing cannot express.
 */
export interface GaugeBand {
  /** Upper edge of the band, inclusive. */
  to: number;
  /** What the band is called -- "poor", "ok", "good". */
  label: string;
}

/**
 * A gauge or bullet chart: one measure against a range.
 *
 * Unlike every other trace's data this is a single object rather than an
 * array, because the chart draws exactly one measure -- the same reason
 * {@link HeatmapData} is an object. An array of one would describe a shape the
 * chart does not have.
 *
 * The value alone is not the reading. "73" means nothing without the range it
 * sits in, the target it was aiming at, and the band it lands in, and none of
 * those are written anywhere a screen reader can reach on a drawn gauge.
 */
export interface GaugePoint {
  /** The measure. */
  value: number;
  /** Lower end of the dial. */
  min: number;
  /** Upper end of the dial. */
  max: number;
  /** What the measure is called, when the chart names it. */
  label?: string;
  /** The target marker a bullet chart draws, when it has one. */
  target?: number;
  /** Qualitative bands, in ascending order. */
  bands?: GaugeBand[];
}

/**
 * One interval of a gantt chart, timeline or swimlane diagram.
 *
 * The two coordinates are both positions on the same axis rather than a
 * position and a magnitude, which is what makes this a shape of its own. A bar
 * has one number and a baseline; an interval has two numbers and no baseline,
 * and its length is a difference the reader has to be told rather than a
 * height they can hear.
 */
export interface GanttPoint {
  /** Which lane the interval belongs to -- a task, a resource, a phase. */
  x: number | string;
  /** Where the interval begins. */
  start: number;
  /** Where the interval ends. */
  end: number;
  /**
   * What this interval is called, when the lane is not already its name.
   *
   * A lane commonly holds several intervals -- a resource booked twice, a
   * phase that pauses and resumes -- and without this they are announced by
   * position alone. Omit it when the lane names the work.
   */
  label?: string;
}

/**
 * A gantt chart: its lanes, and how its axis reads.
 *
 * An object rather than a bare array, for the reason {@link DumbbellData} is
 * one: a unit belongs to the chart and not to any row, and repeating it per
 * point would let a producer emit rows that disagree about what their numbers
 * measure.
 */
export interface GanttData {
  /**
   * The lanes, in the order the chart draws them, each holding the intervals
   * of one lane.
   *
   * Either end may come first. On a chart whose bars run left to right, Up
   * and Down follow the drawing: when the first lane is drawn above the last,
   * Down moves to the next lane, and when it is drawn below, Up does. Which
   * it is is measured from the highlight, or read from
   * {@link GanttData.firstLane} where there is nothing to measure.
   *
   * Nested rather than flat so a lane with no intervals still exists: an empty
   * row is a real statement about a schedule -- nothing is booked -- and a
   * flat list grouped by `x` cannot say it.
   */
  points: GanttPoint[][];
  /**
   * What each lane is called, in the order {@link GanttData.points} holds
   * them.
   *
   * A populated lane names itself: every interval carries its lane in `x`. An
   * **empty** lane holds no interval and so has nowhere to carry one, which
   * makes it the only row a reader can navigate onto and be told nothing
   * about -- and an empty lane is exactly the row this shape is nested to be
   * able to express. This is where its name goes.
   *
   * Optional, and optional per entry: a chart with no empty lanes need not
   * supply it, and the trace prefers a lane's own intervals over this when
   * both are present, so a producer cannot make the two disagree about a
   * populated lane.
   */
  lanes?: (string | number)[];
  /**
   * What a unit of the axis is called: "days", "hours", "weeks".
   *
   * The length of an interval is the fact a gantt exists to carry, and a bare
   * number does not carry it. Omitted, the trace announces the length without
   * a unit rather than guessing one.
   *
   * A unit of time named in English -- `seconds`, `minutes`, `hours`, `days`
   * or `weeks`, or one of them in the singular, in any case -- is read in the
   * reader's language, as MAIDR's own words are, and in the singular for a
   * length of one: "1 day", "3 Tage". Any other word is read as written.
   *
   * `milliseconds` (or `ms`) is what a chart on a time scale counts in, and
   * nobody counts a task in them: a length is then read in the unit of time
   * it lasts at least one of, "3 hours" or "2 days", and each length of the
   * table carries its own.
   */
  unit?: string;
  /**
   * Whether an interval's `end` is the last unit it covers rather than the
   * point where it stops: a packet field written `0-15` covers 16 bits and
   * ends on bit 15.
   *
   * Set, an interval is measured as `end - start + 1` and announced with the
   * `end` it was given, so the length and the ends both say what the chart
   * draws. Omitted, `end` is the boundary, as a schedule's is.
   */
  inclusive?: boolean;
  /**
   * How many units of the axis one lane is drawn across, when the lanes are
   * one axis folded into rows rather than lanes sharing an axis: a packet
   * diagram's 32 bits a row.
   *
   * Stereo position then follows where an interval starts within its row,
   * which is where it is drawn, rather than along the whole axis, so two
   * intervals drawn one above the other sound in the same place. Omitted,
   * the lanes share one axis, as a schedule's do.
   */
  wrap?: number;
  /**
   * Which end of the chart the first lane is drawn at, for a schedule whose
   * bars run left to right and whose drawing MAIDR cannot measure: one drawn
   * to a canvas, or one whose bars no highlight resolved. `'top'` when the
   * first lane is drawn at the top, as most schedules are; `'bottom'` when
   * it is drawn at the bottom.
   *
   * Where MAIDR can measure the drawing it does, and this is not read.
   * Omitted where nothing can be measured, the first lane is taken to be at
   * the bottom, as row 0 of a grid is, and Up moves to the next lane.
   */
  firstLane?: 'top' | 'bottom';
}

/**
 * One row of a dumbbell chart: a category and the pair of values compared at
 * it.
 *
 * The pair is what the chart is for -- before and after, two groups, two
 * years -- and the segment drawn between the dots is the comparison. Which of
 * the two is larger is not fixed: a dumbbell showing a decline draws `end`
 * below `start`, and a chart usually contains both directions at once.
 *
 * The change between them is deliberately absent, and derived instead. A
 * drawn segment cannot disagree with the dots it joins, so an authored delta
 * is a second source of truth for a quantity that already has one -- and the
 * one a reader would be told is the one the chart did not draw.
 */
export interface DumbbellPoint {
  /** Position along the category axis. */
  x: number | string;
  /** The value the segment starts at -- the earlier, or the reference, one. */
  start: number;
  /** The value the segment ends at. */
  end: number;
}

/**
 * A dumbbell chart: its rows, and what its two ends are called.
 *
 * An object rather than a bare array -- as {@link HeatmapData} and
 * {@link GaugePoint} already are -- because the names of the two ends belong
 * to the chart and not to any one row. Repeating them on every point would
 * let a producer emit rows that disagree about what the chart is comparing.
 *
 * Those names are the content of the comparison. Announced as "start" and
 * "end", a chart of life expectancy in 1990 against 2020 tells the reader
 * which dot they are on and not which year it is, which is the one thing the
 * legend gives a sighted reader for free.
 */
export interface DumbbellData {
  /** The rows, in the order the chart draws them. */
  points: DumbbellPoint[];
  /** What the starting end is called -- "1990", "before", "control". */
  startLabel?: string;
  /** What the finishing end is called -- "2020", "after", "treatment". */
  endLabel?: string;
}

/**
 * Data structure for heatmap charts with x/y labels and 2D point values.
 *
 * **Rows run top-first**: `y[0]` names the row drawn at the *top* of the
 * chart and `points[0]` holds it, so the two arrays read the way a sighted
 * reader reads the grid. {@link Heatmap} turns both over on construction, so
 * that its own row 0 is the bottom of the drawn grid and <kbd>↑</kbd>, which
 * increments the row index, moves visually upward.
 *
 * Stated here because it cannot be recovered from the payload: a matrix of
 * numbers looks the same either way up, so a layer written bottom-first is
 * not wrong in any way the core could notice. It loads, it navigates, and
 * every value is still announced against its own label -- both arrays having
 * been reversed together -- while <kbd>↑</kbd> walks *down* the chart and the
 * cursor enters at the top instead of the bottom. A reader who then reports
 * what the top row contains has it exactly backwards (#971).
 *
 * Producers therefore have to know which way their own library counts.
 * matplotlib's array is top-first and needs nothing; plotly numbers a
 * heatmap's rows from the bottom and its adapter turns them over.
 */
export interface HeatmapData {
  /** Column labels, left to right. */
  x: string[];
  /** Row labels, **top row first**. */
  y: string[];
  /**
   * `points[row][col]`, rows **top-first**, aligned with `y` and `x`.
   *
   * A cell the chart drew no value at is `null`, or any non-finite number --
   * the same spelling {@link BarPoint} uses for a gap, and read through the
   * same `toBarValue`. It is not `0`: a grid is a rectangle, and an
   * adapter whose data does not fill it had no way to say so, so three of
   * them filled the holes with zeros and announced a value the chart never
   * drew (#1191). Measured on Highcharts 13.0.1, a 3x2 heatmap omitting one
   * cell and the same heatmap stating that cell as `0` produced byte-identical
   * payloads, while the first drew five cells and the second six.
   *
   * A calendar heat map is the case that makes it unavoidable rather than
   * merely wrong: Google draws every day of every year its data spans, so a
   * two-year chart of ten records is 731 cells with 721 holes.
   */
  points: (number | null)[][];
  /**
   * The numeric edges of the columns of a binned heatmap (a 2D histogram),
   * one more than `x`: column `i` lies between `xEdges[i]` and
   * `xEdges[i + 1]`.
   *
   * MAIDR then words a column as it words a histogram bin, "{min} through
   * {max}" in the reader's language (`text.rangeThrough`), each edge in the x
   * axis's format, instead of reading its label. Edges that are not
   * `x.length + 1` finite numbers are ignored with a warning, and the labels
   * read as before.
   */
  xEdges?: number[];
  /**
   * The numeric edges of the rows, one more than `y` and in the same order,
   * **top row first**: row `i` lies between `yEdges[i]` and `yEdges[i + 1]`,
   * read in the y axis's format. See {@link HeatmapData.xEdges}.
   */
  yEdges?: number[];
  /**
   * The cluster each column belongs to, on a clustered heatmap: the groups a
   * dendrogram was cut into, the slices a split heatmap is drawn in, or the
   * outer level of a nested axis.
   *
   * Neighbouring columns with one name are one cluster. MAIDR then names the
   * cluster of the cell the reader is on, offers the rotor's cluster
   * navigation, which jumps from one cluster to the next, and lists the
   * clusters in the description. Clusters that do not fit the labels are
   * ignored with a warning.
   */
  xClusters?: HeatmapClusters;
  /**
   * The cluster each row belongs to; a list is in the order of `y`, **top row
   * first**. See {@link HeatmapData.xClusters}.
   */
  yClusters?: HeatmapClusters;
}

/**
 * The clusters of a heatmap's rows or columns.
 *
 * Either a list with one name per label, in the labels' order, `null` where
 * the row or column belongs to no cluster; or an object from label to name,
 * which holds whatever order the chart draws the labels in.
 */
export type HeatmapClusters
  = | readonly (string | number | null)[]
    | Readonly<Record<string, string | number | null>>;

/**
 * One hexagonal bin: where its centre is, and how many points fell in it.
 *
 * The centre is carried per bin rather than derived from a lattice origin and
 * a cell size, because a hex lattice staggers alternate rows by half a cell --
 * so a bin's index does not give its position, and a consumer reconstructing
 * one would have to know which rows a particular library chose to offset.
 */
export interface HexbinPoint {
  /** The bin's centre along the x axis. */
  x: number | string;
  /** The bin's centre along the y axis. */
  y: number | string;
  /** How many points fell in it. */
  count: number;
}

/**
 * Data point for histograms extending bar points with bin ranges.
 */
export interface HistogramPoint extends BarPoint {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}

/**
 * Data point for line charts with optional fill color for multi-series plots.
 */
export interface LinePoint {
  x: number | string;
  /**
   * The magnitude at this x, or `null` where the series has a position but no
   * reading.
   *
   * A gap is not a zero. `seaborn.pointplot` pads a hue level missing from one
   * category so its estimate lines stay the same length, and a producer that
   * meets a break in a series has nowhere else to put it. `Number(null)` is
   * `0`, which would make the gap sound like a real low point, let it be
   * reached as the row's minimum, and pull the range every other point's pitch
   * is scaled against — the same trap `toBarValue` was written for (#925).
   *
   * `null` rather than a non-finite number because the payload has to survive
   * `JSON.parse`: `json.dumps` writes `NaN` and `Infinity` as bare tokens that
   * are legal JavaScript and invalid JSON, and a producer emitting one stops
   * the chart initialising at all (xability/py-maidr#427).
   */
  y: number | null;
  z?: string;
  /**
   * Ordinal level name announced in place of the raw numeric `y`, for a chart
   * whose y axis is a category rather than a magnitude — a hypnogram's sleep
   * stages, a Likert response, a severity grade. `y` stays numeric because it
   * drives sonification, braille and the min/max range, so the human-readable
   * name has to travel alongside it.
   *
   * An empty string counts as absent, so a producer that emits `''` for an
   * unnamed level gets the numeric announcement rather than a blank one.
   * Omitting it entirely is the right shape for a continuous y.
   *
   * @example
   * { x: 1.5, y: 3, label: 'REM' }
   */
  label?: string;
  /**
   * Lower bound of the uncertainty around `y`, when the chart draws one.
   *
   * A fitted curve almost always comes with a band, and it is the reason the
   * curve is drawn rather than a plain line: `geom_smooth(se = TRUE)` and
   * `sns.regplot` both default to one. Carried on the sample rather than in a
   * layer of its own so a reader hears the value and its interval at the same
   * x — the comparison a band exists for is whether the trend is
   * distinguishable from flat, and that cannot be made by navigating two
   * layers in turn.
   *
   * Named to match {@link ErrorBarPoint}, so a producer that already computes
   * an interval emits the same keys wherever it puts them.
   *
   * Both bounds are optional and independent: a one-sided interval is a real
   * chart, and a sample missing its bounds still carries its value.
   */
  yMin?: number;
  /** Upper bound of the uncertainty around `y`. See {@link LinePoint.yMin}. */
  yMax?: number;
}

/**
 * One point on one iso-value curve of a contour plot.
 *
 * A contour draws a scalar field as curves of constant value, so a layer is
 * one curve per level -- structurally the multi-line layer {@link LineTrace}
 * already navigates. What makes it a type of its own is that the **level is a
 * first-class object rather than a colour**: the questions a reader brings are
 * how many levels there are, where the 0.05 contour runs, and how far apart
 * the curves are here.
 */
export interface ContourPoint extends LinePoint {
  /**
   * The value of the field along this curve.
   *
   * Constant down a curve and carried on every point of it, the way `z` is:
   * the grammar's unit is the point, and a producer emitting a flat list has
   * nowhere else to put it.
   */
  level?: number;
  /**
   * Where the point is drawn, in the units of the path its selector matches.
   *
   * For a curve that is only part of a drawn outline, such as the level of a
   * filled contour that runs along the edge of the plot: the curve and the
   * path then span different boxes, and the one cannot be laid on the other.
   * Read when every point of the curve carries both.
   */
  svg_x?: number;
  /** See {@link ContourPoint.svg_x}. */
  svg_y?: number;
}

/**
 * One region of a choropleth map.
 *
 * The centroid is a **longitude and a latitude in degrees**, never a projected
 * coordinate. Every producer has the pair -- `d3.geoCentroid` returns exactly
 * it -- and asking for degrees removes the one thing MAIDR could not otherwise
 * resolve: whether a rising `y` means north or south. Without them the map is
 * read as a region list in declared order, which is a poorer reading but the
 * one the data supports.
 *
 * @example
 * { x: 'Nevada', y: 42.1, lon: -116.6, lat: 39.3, neighbors: ['Utah', 'Idaho'] }
 */
export interface ChoroplethPoint {
  /** The region's name. */
  x: string | number;
  /** The value the region is shaded by. */
  y: number;
  /** Centroid longitude, degrees east. */
  lon?: number;
  /** Centroid latitude, degrees north. */
  lat?: number;
  /**
   * The regions this one shares a border with, by name.
   *
   * Declared because it cannot be recovered: adjacency is not derivable from
   * rendered SVG paths, and not from centroids either -- two regions can have
   * near centroids and no shared border, and a long region can border one
   * whose centroid is far away. A layer that declares none keeps the spatial
   * walk and is told nothing about borders, rather than something guessed.
   */
  neighbors?: (string | number)[];
}

/**
 * One node of a treemap, or of any other hierarchy drawn as area.
 *
 * The hierarchy is declared as a **path** rather than as a parent pointer. A
 * path is acyclic by construction and cannot dangle: there is no id to point
 * at a node that was never emitted, and no way to author a cycle. Every
 * producer has one -- a `d3.hierarchy` walk yields it directly, and Plotly's
 * `labels`/`parents` pair resolves to it -- and it doubles as the breadcrumb
 * the reader is told when they are several levels down.
 *
 * Interior nodes need not be declared. A layer emitting only its leaves --
 * which is what a treemap draws -- gets its interior nodes and their totals
 * derived from the paths.
 *
 * @example
 * // A leaf three levels down, with its two ancestors named.
 * { x: 'France', y: 67.4, path: ['World', 'Europe'] }
 */
export interface TreemapPoint {
  /** What the node is called. Unique among its siblings, not chart-wide. */
  x: string | number;
  /**
   * The node's magnitude.
   *
   * Omitted for an interior node whose value is the sum of its children,
   * which is the ordinary case. A declared value is kept even where it
   * disagrees with that sum: a parent may carry mass no child accounts for,
   * and overwriting it would be inventing data.
   */
  y?: number;
  /**
   * The node's ancestors, root first, **excluding the node itself**.
   *
   * A top-level node omits it or declares `[]`.
   */
  path?: (string | number)[];
  /**
   * What sort of node this is, as the diagram calls it, when the layer's x
   * label is not true of every node: a kanban board's `Column`s and `Card`s,
   * an Ishikawa diagram's `Effect` above its `Category`s of `Cause`.
   * Announced in place of the x label for this node, and tabulated beside
   * its name. A node that declares none, or a blank one, and an ancestor no
   * point declares, are announced with the x label.
   */
  kind?: string;
}

/**
 * One weighted flow of a sankey, alluvial or chord diagram.
 *
 * A flow names both of its ends, so the **nodes are derived from the edges**
 * and a separate node list would be a second source of truth for something the
 * data already says -- the treemap's reasoning about paths, applied to a graph.
 * Each is placed one column past the furthest node feeding it, and a column is
 * in order of first appearance, unless the layer says where they were drawn
 * ({@link FlowOptions.columns}).
 *
 * @example
 * { source: 'Coal', target: 'Electricity', value: 34 }
 */
export interface FlowPoint {
  /** The node the flow leaves. */
  source: string | number;
  /** The node it arrives at. */
  target: string | number;
  /** How much flows. */
  value: number;
}

/**
 * How a sankey, alluvial or chord layer's nodes were laid out, read by
 * `FlowTrace` and ignored by every other trace type.
 */
export interface FlowOptions {
  /**
   * The columns the chart drew its nodes in, left to right, each naming its
   * nodes top to bottom as `FlowPoint.source` and `target` name them.
   *
   * Without it MAIDR derives the columns: a node sits one column past the
   * furthest node feeding it, and a column is in the order the flows first
   * name its nodes. A library that lays its nodes out otherwise -- d3-sankey's
   * `justify` alignment, which Mermaid draws with, puts every sink in the
   * last column, and its relaxation reorders each column -- declares where
   * it drew them, so that Up and Down, the stereo position, the braille rows
   * and the object list's stages follow the drawing.
   *
   * Used only when it names every node exactly once and every flow runs from
   * one column to a later one; otherwise the columns are derived. A chord
   * diagram, which cycles, has no columns to declare.
   *
   * @example
   * // Mermaid's sankey example: Heating, a sink, drawn in the last column
   * columns: [['Gas', 'Solar', 'Wind'], ['Electricity'], ['Heating', 'Homes', 'Industry']]
   */
  columns?: (string | number)[][];
}

/**
 * One node of a directed graph -- one op or layer of a computation graph.
 *
 * The edges are declared on the node they arrive at, as `inputs`: that is how
 * a TensorFlow `GraphDef` names them (`NodeDef.input`) and how a Keras layer
 * names its inbound layers, so a producer copies a field rather than
 * inverting one. Edge order is node order, then input order -- the order the
 * edge selectors would be in.
 *
 * Scopes are declared as a path, the way {@link TreemapPoint.path} declares
 * a hierarchy: acyclic by construction, impossible to orphan, and already
 * what a TensorFlow name scope is (`block1/conv1/Conv2D` is the path
 * `['block1', 'conv1']` and the node `Conv2D`).
 *
 * @example
 * { id: 'block1/add', label: 'add', path: ['block1'],
 *   inputs: ['block1/conv2', 'input_1'],
 *   attributes: { 'Layer type': 'Add', 'Output shape': '(None, 32, 32, 64)' } }
 */
export interface DirectedGraphPoint {
  /** What the other nodes' `inputs` name this one by. Unique in the layer. */
  id: string | number;
  /** What the node is called when it is announced. Defaults to `id`. */
  label?: string | number;
  /**
   * The scopes the node sits in, outermost first, **excluding the node
   * itself**. A node at the top level omits it or declares `[]`.
   */
  path?: (string | number)[];
  /**
   * The `id`s of the nodes feeding this one, in the order it takes them.
   * An id naming no declared node, and a node naming itself, are ignored.
   */
  inputs?: (string | number)[];
  /**
   * What each edge in `inputs` is called, index for index: the `Yes` and `No`
   * of a flowchart's decision, a state machine's event, a relationship's
   * verb. `null`, an empty string or a missing entry leaves that edge
   * unnamed. An edge declared more than once carries each distinct label it
   * was given, in declared order.
   *
   * Announced beside the node's name wherever the edge is heard -- the from
   * and to lists, and the description's inputs and outputs -- because on a
   * diagram the label is often the only thing that says which way a branch
   * goes.
   *
   * @example
   * { id: 'approve', inputs: ['review', 'review'], inputLabels: ['yes', null] }
   */
  inputLabels?: (string | number | null)[];
  /**
   * Which drawn edge each edge in `inputs` is, index for index, where the
   * diagram draws one edge that is declared as several:
   *
   * - a line drawn with no arrow, or with an arrow at each end, which runs
   *   both ways and so is declared once from each end;
   * - an edge into or out of a scope -- a transition out of a composite
   *   state -- declared once for each node it enters or leaves.
   *
   * Edges sharing an id are one edge: the description counts it once, lists
   * the copies arriving from or leaving for one scope as that scope, and
   * does not call a line declared each way a cycle. Moves are unchanged, as
   * every declared edge is still one a reader can follow. `null`, an empty
   * string or a missing entry leaves that edge an edge of its own, apart
   * from any drawn edge between the same two nodes. Ids are compared as
   * text, so the two directions of a line must carry the same one.
   *
   * @example
   * // A line drawn between Database and Storage, with no arrow.
   * [{ id: 'db', inputs: ['disk'], inputEdges: ['db-disk'] }, { id: 'disk', inputs: ['db'], inputEdges: ['db-disk'] }]
   */
  inputEdges?: (string | number | null)[];
  /**
   * Anything else the reader should hear about the node, announced as
   * `key, value` clauses in declared order and tabulated in the
   * description: a layer type, an output shape, a parameter count.
   */
  attributes?: Record<string, string | number | boolean>;
}

/**
 * What a message of a sequence diagram is, as its arrow draws it.
 *
 * - `sync` -- a call the sender waits on, a solid line with a filled head.
 * - `async` -- a message the sender does not wait on, an open head.
 * - `reply` -- a return, drawn dashed.
 * - `create` and `destroy` -- a message that brings a participant into
 *   being or ends it.
 * - `note` -- a note pinned over one participant or spanning several,
 *   which is read in its place in time like a message.
 */
export type SequenceMessageKind = 'sync' | 'async' | 'reply' | 'create' | 'destroy' | 'note';

/**
 * One participant of a sequence diagram: a lifeline.
 */
export interface SequenceParticipant {
  /** What the messages' `from` and `to` name it by. Unique in the layer. */
  id: string | number;
  /** What it is called when it is announced. Defaults to `id`. */
  label?: string | number;
  /**
   * What sort of participant it is, as the diagram draws it: `actor`,
   * `participant`, `database`, `boundary` and the like. Announced with
   * its name.
   */
  kind?: string;
  /** The named box the diagram groups it in, when there is one. */
  group?: string;
}

/**
 * One message of a sequence diagram, in the order time runs down the page.
 *
 * @example
 * { from: 'Alice', to: 'Bob', text: 'Hello Bob', kind: 'sync', fragments: ['loop Every minute'] }
 */
export interface SequenceMessage {
  /** The participant it leaves. */
  from: string | number;
  /**
   * The participant it arrives at -- the same as `from` for a message to
   * oneself, or for a note over one participant. A note spanning several
   * participants names the last of them here.
   */
  to: string | number;
  /** What the arrow is labelled with. */
  text?: string;
  /** What the arrow is. Defaults to `sync`. */
  kind?: SequenceMessageKind;
  /**
   * The combined fragments it sits in, outermost first, each as the
   * diagram labels it: `loop Every minute`, `alt is sick`. Omitted or `[]`
   * outside every fragment.
   *
   * A later section of a fragment -- an else, a par's and, a critical's
   * option -- is written as the fragment's label, a comma and the section:
   * `alt is sick, else`. It is then announced with what it is the
   * alternative of, and counted with its fragment rather than as one of its
   * own.
   */
  fragments?: string[];
  /**
   * The number the diagram prints beside it, when it numbers its messages:
   * a count, as a Mermaid sequence diagram's autonumber prints one, or text,
   * as ZenUML prints `1.2.1` for a call made inside the second statement of
   * the first one.
   */
  number?: number | string;
}

/**
 * A sequence diagram: its participants, left to right, and its messages,
 * top to bottom.
 *
 * An object rather than a bare list for the reason {@link GanttData} is one:
 * a participant no message reaches is still a lifeline on the page, and a
 * list of messages has nowhere to declare it.
 */
export interface SequenceData {
  /**
   * The lifelines, in the order the diagram draws them. A participant a
   * message names that is not declared here is added after them, in the
   * order the messages first name it.
   */
  participants: SequenceParticipant[];
  /** The messages, in the order they happen. */
  messages: SequenceMessage[];
}

/**
 * One region of a Venn or Euler diagram: a set on its own, or the overlap of
 * several.
 *
 * A region names its sets rather than being nested under them because an
 * overlap belongs to every set it joins equally; the sets themselves are
 * derived from the regions, as a flow's nodes are from its flows.
 *
 * @example
 * { sets: ['Desirable', 'Feasible'], size: 2.5, label: 'Buildable' }
 */
export interface VennPoint {
  /** The sets the region is the overlap of, or the one set it is. */
  sets: (string | number)[];
  /**
   * How big the region is: the set's size for a single set, the size of the
   * overlap for several. Omitted when the diagram is drawn for its
   * membership alone.
   */
  size?: number;
  /** What the region is called on the diagram, when it is named. */
  label?: string;
  /** The items written inside the region, when the diagram lists them. */
  items?: string[];
}

/**
 * One link of a network or node-link diagram.
 *
 * Undirected: a link between two nodes is a fact about the pair, not a
 * direction, and the nodes are derived from the links exactly as a
 * {@link FlowPoint}'s are.
 *
 * **There is deliberately no position here.** Where a force-directed node
 * lands is a fact about the solver's seed rather than about the data, so
 * announcing it would be inventing a finding -- and a field that existed
 * would eventually be announced.
 *
 * A link may carry a {@link NetworkPoint.weight}, which is a fact about the
 * pair in the way a position is not.
 *
 * @example
 * { source: 'Ada', target: 'Grace' }
 */
export interface NetworkPoint {
  /** One end of the link. */
  source: string | number;
  /** The other end. */
  target: string | number;
  /**
   * How strong the link is, where the chart draws that -- a co-occurrence
   * count, a correlation, the line widths of an epistemic network.
   *
   * On a chart whose every node is linked to every other, which is what a
   * co-occurrence network usually is, the degree says nothing and the
   * weights are the whole finding. Once any link declares one, a node is
   * read by the **total weight of its links** rather than by their number:
   * that is what its pitch plays and what orders the walk, and each link is
   * announced with its own weight, strongest first.
   *
   * A weight may be negative, as in a network drawn as the difference of two
   * others. The sign is announced; the size is what is ordered and summed,
   * so a link that is much stronger in the second network counts as a strong
   * link rather than a weak one. A link that declares no weight, or one that
   * is not finite, is announced without one and adds nothing to a total.
   *
   * @example
   * { source: 'Data', target: 'Design reasoning', weight: 0.31 }
   */
  weight?: number;
  /**
   * What the link is called, where the chart writes that on it: the relation
   * between two people, the road between two towns.
   *
   * Announced beside the name of the node at the other end, wherever that is
   * named as linked. A pair declared more than once carries each distinct
   * label it was given. A label on a link from a node to itself is not read,
   * as that link leads nowhere.
   *
   * @example
   * { source: 'Ada', target: 'Charles', label: 'colleague' }
   */
  label?: string;
}

/**
 * What a `network` layer says about one node beyond its links, in
 * {@link MaidrLayer.nodes}.
 *
 * @example
 * { name: 'Ada', attributes: { Role: 'Mathematician', Born: 1815 } }
 */
export interface NetworkNodePoint {
  /**
   * The node, as the links' `source` and `target` name it. A name no link
   * mentions is a node linked to nobody.
   */
  name: string | number;
  /**
   * Anything else the reader should hear about the node, announced as
   * `key, value` clauses in declared order and tabulated in the description,
   * as {@link DirectedGraphPoint.attributes} is.
   */
  attributes?: Record<string, string | number | boolean>;
  /**
   * The element drawn for the node. Outlined with the node's links when the
   * reader is on it, and drawn with them on a tactile display, where lines
   * alone do not show the nodes they join. The first match is used.
   *
   * Without it a node is shown by its links alone, so one linked to nobody is
   * not shown at all.
   *
   * @example
   * { name: 'Ada', selector: '#ada' }
   */
  selector?: string;
}

/**
 * Data point for one slice of a pie chart.
 *
 * A pie layer's `data` is a flat `PiePoint[]` — one entry per slice, in the
 * order the slices are drawn — never the nested group array the bar-family
 * types use.
 *
 * `y` is strictly numeric, unlike {@link BarPoint.y}: it is both the sonified
 * magnitude and the numerator of the slice's percentage, and a percentage
 * derived from a string is not a percentage.
 *
 * There is deliberately no `percentage` field. The share of the whole is
 * derived once in the model as `y / sum(y) * 100`, so an authored percentage
 * can never disagree with the values it is supposedly derived from.
 */
export interface PiePoint {
  /** Slice label, e.g. the category the slice stands for. */
  x: string | number;
  /** Slice magnitude. Negative values are not meaningful in a pie. */
  y: number;
}

/**
 * One observation of a rug, given by its position along the marked axis.
 *
 * A vertical rug ({@link Orientation.VERTICAL}, the default) draws its ticks
 * standing on the x axis, so the position is `x`; a horizontal one draws them
 * lying along the y axis, so the position is `y`. The trace reads the field
 * the orientation names and ignores the other, which lets a producer that
 * already emits a rug as a scatter with a constant on the other axis switch
 * by changing `type` alone.
 *
 * @example
 * // three observations on the x axis
 * { type: 'rug', data: [{ x: 1.5 }, { x: 2.5 }, { x: 7 }] }
 */
export interface RugPoint {
  /** The observation's position, for a vertical rug. */
  x?: number;
  /** The observation's position, for a horizontal rug. */
  y?: number;
}

/**
 * One point of a precision-recall curve: the recall a classifier reaches and
 * the precision it keeps at one decision threshold.
 *
 * A precision-recall layer is `PrCurvePoint[][]`, one array per curve, so
 * several classifiers (or the classes of one, or the runs TensorBoard's PR
 * Curves dashboard overlays) are compared in one layer the way a multi-line
 * layer holds several series; `z` names the curve, as it names a line. Both
 * rates are fractions of one. Listed in any order -- `precision_recall_curve`
 * returns them from a recall of 1 down to 0 -- since the average precision is
 * measured over the points sorted by `x`.
 *
 * Unlike a ROC curve, the chart is not read against a diagonal: a classifier
 * that guesses keeps a precision equal to the share of positives in the data,
 * at every recall. That share is the curve's `prevalence`, and the baseline
 * it draws is a horizontal line.
 *
 * @example
 * // one classifier on data that is 30% positive, three thresholds
 * {
 *   type: 'pr_curve',
 *   axes: { x: { label: 'Recall' }, y: { label: 'Precision' } },
 *   data: [[
 *     { x: 0, y: 1, z: 'Logistic', prevalence: 0.3 },
 *     { x: 0.6, y: 0.8, threshold: 0.5, z: 'Logistic' },
 *     { x: 1, y: 0.3, threshold: 0, z: 'Logistic' },
 *   ]],
 * }
 */
export interface PrCurvePoint extends LinePoint {
  /** The recall at this threshold, from 0 to 1. */
  x: number;
  /** The precision at this threshold, from 0 to 1, or `null` for a gap. */
  y: number | null;
  /**
   * The decision threshold this point was scored at.
   *
   * The one number a reader can act on: without it the reader learns the
   * rates but not how to get them. Optional because a curve drawn from rates
   * alone is still a precision-recall curve -- and because
   * `precision_recall_curve` returns one threshold fewer than points, the
   * last point (recall 0, precision 1) having none.
   */
  threshold?: number | null;
  /**
   * The share of positives in the data this curve was scored on: the
   * precision a classifier that guesses keeps at every recall, and so the
   * height of the chart's chance baseline.
   *
   * Read from the first point of the curve that declares one, the way `z`
   * names a series. When no point declares it, the baseline is not said: it
   * cannot be recovered from the points with confidence.
   */
  prevalence?: number | null;
  /**
   * The average precision of this curve, as the producer computed it.
   *
   * Read from the first point of the curve that declares one. When no point
   * declares it, it is measured from the curve's own points the way
   * `sklearn.metrics.average_precision_score` computes it: the sum, over
   * each rise in recall, of the rise times the precision at its top.
   */
  ap?: number | null;
}

/**
 * One quantile of a {@link PercentileBandPoint}: the value below which a
 * `level` share of the distribution at that x falls.
 */
export interface PercentileBandQuantile {
  /**
   * The quantile, as a fraction from 0 to 1: `0` is the minimum, `0.5` the
   * median and `1` the maximum. TensorBoard's distribution dashboard draws
   * `0`, `0.0668`, `0.1587`, `0.3085`, `0.5`, `0.6915`, `0.8413`, `0.9332`
   * and `1` -- the median and the points one, two and three standard
   * deviations either side of it for a normal distribution.
   */
  level: number;
  /**
   * The value at that quantile, or `null` where the chart has a position but
   * no reading -- a gap, as {@link LinePoint.y} spells one.
   */
  value: number | null;
}

/**
 * One position along a percentile band (fan chart): the distribution at one
 * x, as an ordered list of its quantiles.
 *
 * A `percentile_band` layer is `PercentileBandPoint[]`, one entry per x in
 * drawn order. The layer's levels are every level any point declares; a
 * point that leaves one out has a gap there. The quantiles pair up into
 * nested bands from the outside in -- the lowest level with the highest, the
 * second lowest with the second highest -- and an odd one in the middle is
 * the median the bands surround. The pairing is by position in the sorted
 * list, so the levels are expected to be symmetric about 0.5 the way every
 * fan chart draws them; a band whose two levels are not is named by both of
 * them rather than as a "middle" share.
 *
 * @example
 * // one training step of a TensorBoard distribution
 * {
 *   x: 100,
 *   quantiles: [
 *     { level: 0, value: -0.92 },
 *     { level: 0.0668, value: -0.61 },
 *     { level: 0.1587, value: -0.31 },
 *     { level: 0.3085, value: -0.12 },
 *     { level: 0.5, value: 0.02 },
 *     { level: 0.6915, value: 0.16 },
 *     { level: 0.8413, value: 0.35 },
 *     { level: 0.9332, value: 0.64 },
 *     { level: 1, value: 0.97 },
 *   ],
 * }
 */
export interface PercentileBandPoint {
  /** The position along the band: a step, a time, a forecast horizon. */
  x: number | string;
  /** The distribution's quantiles at this x, in any order. */
  quantiles: PercentileBandQuantile[];
}

/**
 * One operating point of a ROC curve: the false positive rate a classifier
 * pays and the true positive rate it gets at one decision threshold.
 *
 * A ROC layer is `RocPoint[][]`, one array per curve, so several classifiers
 * (or the classes of one) are compared in one layer the way a multi-line
 * layer holds several series; `z` names the curve, as it names a line.
 * Both rates are fractions of one. Listed in any order: the area is
 * measured over the points sorted by `x`.
 *
 * @example
 * // one classifier, three thresholds, with the area it scored
 * {
 *   type: 'roc',
 *   data: [[
 *     { x: 0, y: 0, threshold: 1, z: 'Logistic', auc: 0.9 },
 *     { x: 0.1, y: 0.8, threshold: 0.5, z: 'Logistic' },
 *     { x: 1, y: 1, threshold: 0, z: 'Logistic' },
 *   ]],
 * }
 */
export interface RocPoint extends LinePoint {
  /** The false positive rate at this threshold, from 0 to 1. */
  x: number;
  /** The true positive rate at this threshold, from 0 to 1, or `null` for a gap. */
  y: number | null;
  /**
   * The decision threshold this operating point was scored at.
   *
   * It is the one number a reader can act on: the curve shows what each
   * threshold costs and buys, and without it the reader learns the rates but
   * not how to get them. Optional because a curve drawn from rates alone is
   * still a ROC curve.
   */
  threshold?: number | null;
  /**
   * The area under this curve, as the producer computed it.
   *
   * Read from the first point of the curve that declares one, the way `z`
   * names a series from its first point. When no point declares it, the area
   * is the trapezoid rule over the curve's own points -- which is what
   * `sklearn.metrics.auc` and `pROC::auc` compute, so a producer that has the
   * number can pass it and one that does not can leave it out.
   */
  auc?: number | null;
}

/**
 * Data point for scatter plots with x and y coordinates, plus optional z for 3D.
 */
export interface ScatterPoint {
  x: number;
  y: number;
  /** A numeric measurement conveys depth. A string is a category, even "1". */
  z?: number | string;
  /**
   * A category independent of numeric depth, such as the species of a
   * bubble whose size is a measurement. Use the legend text, never its
   * rendered colour. Takes precedence over a string z when both are given.
   */
  zGroup?: string;
  /**
   * The cluster an analysis put the point in, by name or number, such as a
   * k-means label. The reader then walks these clusters rather than those
   * maidr finds from where the points lie. Leave it out, or give `-1` or
   * `"Noise"`, for a point in no cluster.
   *
   * Needed only when the legend shows something else: a `zGroup` or `z`
   * whose legend title or values are called clusters is read the same way.
   */
  cluster?: string | number;
  /**
   * What the point *is* -- a country, a gene, a node of a tree.
   *
   * Distinct from {@link ScatterPoint.xLabel} and
   * {@link ScatterPoint.yLabel}, which name *the category a coordinate is a
   * position for*. \"This slot on the x axis is called Norway\" and \"this
   * point is Norway\" are different statements, and a chart can make either
   * one: a strip plot makes the first, a labelled scatter the second.
   *
   * On some charts identity is the whole payload rather than a decoration.
   * A reader told \"x is 2.3, y is 14.1\" has been given the two numbers they
   * can see the shape of already and withheld the one thing they came for --
   * which is why a volcano plot, a Manhattan plot and Observable's canonical
   * country-names-against-GDP scatter are all drawn this way, and why
   * `Plot.text` exists as a mark at all.
   *
   * Declared here rather than on {@link VolcanoPoint}, where it began: the
   * field is a property of *a point that has a name*, not of one chart type,
   * and `VolcanoPoint` inherits it unchanged.
   *
   * An empty string counts as absent, per {@link ScatterPoint.xLabel}.
   *
   * @example
   * { x: 3.1, y: 14.2, label: 'Norway' }
   */
  label?: string;
  /**
   * Which way the point's mark points, in degrees clockwise from straight up:
   * the arrow of a wind map or a flow field.
   *
   * Announced after the coordinates and given a column of the description's
   * table. It is a property of the mark and moves nothing.
   *
   * @example
   * { x: -122.4, y: 37.8, z: 12, direction: 270 }
   */
  direction?: number;
  /**
   * The name of the category `x` is a position for, when the x axis carries
   * names rather than measurements.
   *
   * `x` stays numeric because {@link ScatterTrace} does arithmetic on it —
   * `sort((a, b) => a.x - b.x)`, `Math.hypot(center.x - _x, …)`, and the
   * column index that stereo panning resolves through. `'a' - 'b'` is `NaN`,
   * so a string in `x` alone would give an unstable sort, a broken column
   * index and a highlight that resolves to nothing. The name therefore
   * travels *alongside* the position rather than in place of it, which is
   * also what the chart is: a category **at** a slot.
   *
   * {@link LinePoint} needs no equivalent for x because it never subtracts
   * one — `LinePoint.x` simply widens to `string`. {@link LinePoint.label} is
   * the same idea as this one applied to a line's *y*, which cannot widen
   * because it drives sonification.
   *
   * A categorical scatter is not a rare shape: it is what
   * `seaborn.stripplot`, `seaborn.swarmplot` and `ggplot2::geom_jitter` draw,
   * and what any `geom_point` on a discrete scale draws. Without this a
   * reader hears "g is 0" where the chart says "a" (#927).
   *
   * An empty string counts as absent, so a producer emitting `''` for an
   * unnamed slot gets the numeric announcement rather than a blank one.
   *
   * @example
   * { x: 0, xLabel: 'a', y: 12.5 }
   */
  xLabel?: string;
  /**
   * The name of the category `y` is a position for, for the same reasons
   * {@link ScatterPoint.xLabel} gives.
   *
   * Both axes carry one because either can be the categorical one: a strip
   * plot drawn `sns.stripplot(df, x='g', y='v')` puts the names on x, and
   * `sns.stripplot(df, y='g', x='v')` puts them on y. A single un-suffixed
   * `label` would leave a consumer guessing which coordinate it names.
   *
   * @example
   * { x: 12.5, y: 0, yLabel: 'a' }
   */
  yLabel?: string;
}

/**
 * One point of a volcano or Manhattan plot.
 *
 * Both are scatters read almost entirely through a threshold: a volcano puts
 * effect size against significance, a Manhattan puts genomic position against
 * it. They routinely carry tens of thousands of points of which a few dozen
 * matter, so the question is never "what is at this coordinate" -- it is
 * "which points cross the line, and what are they called".
 */
export interface VolcanoPoint extends ScatterPoint {
  /**
   * The region the point belongs to -- a chromosome on a Manhattan plot.
   *
   * Announced alongside the point, because "which chromosome is it on" is
   * the second question every one of these charts is read for.
   */
  group?: string;
}

/**
 * Display configuration for a volcano or Manhattan plot layer.
 */
export interface ThresholdOptions {
  /**
   * The significance cutoff on the y axis.
   *
   * There is deliberately no default. These charts are drawn on transformed
   * axes whose conventions differ by field and by software: -log10(p) at 1.3
   * for p < 0.05, and at 7.3 for genome-wide significance. A guessed line
   * would sort every point on the figure onto the wrong side, silently.
   */
  significance?: number;

  /**
   * Which side of the significance cutoff is the significant one.
   *
   * `above` is the default because the transformed axes these charts usually
   * carry -- -log10(p) and its relatives -- put the interesting points at the
   * top. A **raw p axis runs the other way**: there, p <= 0.05 is the
   * finding, and a reading fixed to `above` would select precisely the points
   * that failed to reach significance and announce them as the result.
   *
   * That is not a degraded reading, it is the exact inverse of one, which is
   * why this is declarable rather than assumed.
   */
  significanceDirection?: 'above' | 'below';

  /**
   * The effect-size cutoff on the x axis, applied to its **magnitude** -- a
   * volcano is symmetric, and a fold change of -2 is as large an effect as
   * one of +2.
   */
  effect?: number;
}

/**
 * Data point for segmented/grouped bar charts with fill color identifier.
 */
export interface SegmentedPoint extends BarPoint {
  z: string;
  /**
   * The bin the bar covers on the x axis, for a stacked, dodged or normalized
   * histogram drawn upright: both edges, or neither.
   *
   * MAIDR then words the bar's place as it words a histogram bin, "{min}
   * through {max}" in the reader's language (`text.rangeThrough`), each edge
   * in the x axis's format, instead of reading `x`. A point without both
   * reads `x` as before. A producer can keep a text label in `x` for older
   * releases.
   */
  xMin?: number;
  /** The upper edge of the bin; see {@link SegmentedPoint.xMin}. */
  xMax?: number;
  /**
   * The bin the bar covers on the y axis, for such a histogram drawn
   * sideways (`orientation: 'horz'`); see {@link SegmentedPoint.xMin}.
   */
  yMin?: number;
  /** The upper edge of the bin; see {@link SegmentedPoint.yMin}. */
  yMax?: number;
}

/**
 * One cell of a mosaic (marimekko) plot.
 *
 * A mosaic is a stacked bar chart in which the **bar widths also encode
 * data** -- typically each category's share of all observations. A reader
 * given only the segment heights has half the table: the conditional
 * proportions without the group sizes they were computed from, so a category
 * of six people and one of six hundred read identically.
 */
export interface MosaicPoint extends SegmentedPoint {
  /**
   * The category's share of all observations, as a fraction of one -- the
   * width its column is drawn at.
   *
   * Carried on every cell of the column rather than once per column, the way
   * `z` is carried on every cell of a series: the grammar's unit is the
   * point, and a producer emitting a flat list has nowhere else to put it.
   */
  width?: number;

  /**
   * The cell's own count, when the producer has the contingency table.
   *
   * A mosaic is drawn *from* a two-way table, and the count is the number the
   * table was built on. It is optional because a producer working from
   * proportions alone genuinely does not have it, and inventing one by
   * multiplying out a rounded share would put a number in the announcement
   * that the data does not contain.
   */
  count?: number;
}

/**
 * Data point for smooth/regression plots with data and SVG coordinate pairs.
 */
export interface SmoothPoint {
  x: number;
  y: number;
  svg_x: number;
  svg_y: number;
  /** Lower bound of the interval the fit is drawn with, as on a line's point. */
  yMin?: number;
  /** Upper bound of the interval. */
  yMax?: number;
}

/**
 * Where a step chart jumps between two consecutive samples.
 *
 * - `hv` — hold `y[i]` until `x[i+1]`, then jump (matplotlib `steps-post`).
 * - `vh` — jump at `x[i]`, then hold until `x[i+1]` (matplotlib `steps-pre`).
 * - `mid` — jump at the midpoint of the two x values (matplotlib `steps-mid`).
 *
 * `hv` is what `ggplot2::geom_step()` draws by default, but MAIDR substitutes
 * no default of its own: see {@link MaidrLayer.stepDirection}.
 */
export type StepDirection = 'hv' | 'vh' | 'mid';

/**
 * Data point for step charts — structurally a {@link LinePoint}.
 *
 * The ordinal `label` that lets a hypnogram announce "REM" instead of "3"
 * started here, but it is not a step-only pairing: a line or path over the
 * same ordinal y needs it just as much, so it now lives on `LinePoint` and
 * every trace in the line family reads it.
 *
 * The name is kept because a step layer's `data` is authored as
 * `StepPoint[][]`, and it says which chart the points belong to.
 *
 * @example
 * { x: 1.5, y: 3, label: 'REM' }
 */
export type StepPoint = LinePoint;

/**
 * One point of a Kaplan-Meier survival curve.
 *
 * The curve itself is a step function -- survival holds until an event drops
 * it -- so this is a {@link StepPoint} with the two things a survival figure
 * carries that a step chart does not.
 */
export interface SurvivalPoint extends StepPoint {
  /**
   * A subject left the study at this time without the event happening.
   *
   * Censoring marks are drawn as ticks on the curve rather than as steps,
   * because censoring does not change the estimate -- it changes how much of
   * the curve is still supported by data. A reader who cannot tell a censored
   * time from an ordinary one cannot tell a flat tail backed by two hundred
   * subjects from one backed by three.
   */
  censored?: boolean;

  /** Lower bound of the confidence band at this time, when the chart draws one. */
  yMin?: number;

  /** Upper bound of the confidence band at this time, when the chart draws one. */
  yMax?: number;
}

/**
 * Canonical axis configuration. Every axis (x, y, z) must be specified as an
 * object of this shape. The `label` is optional and falls back to built-in
 * defaults ('X', 'Y', 'Level') when omitted.
 *
 * Grid navigation properties (`min`, `max`, `tickStep`) are currently consumed
 * by scatter-plot traces only; they are silently ignored by other trace types.
 *
 * Formatting configuration lives inline as `format` on each axis, allowing
 * different formatters per axis without a separate top-level block.
 *
 * @example
 * // Simple label
 * axes: { x: { label: "Date" }, y: { label: "Price" } }
 *
 * @example
 * // With grid navigation (scatter)
 * axes: {
 *   x: { label: "Sepal Length", min: 4.3, max: 7.9, tickStep: 0.7 },
 *   y: { label: "Sepal Width",  min: 2,   max: 4.4, tickStep: 0.5 }
 * }
 *
 * @example
 * // With formatting
 * axes: {
 *   x: { label: "Date" },
 *   y: { label: "Price", format: { type: "currency", decimals: 2 } }
 * }
 */
export interface AxisConfig {
  /** Axis label displayed in text descriptions. Defaults applied when absent. */
  label?: string;
  /** Minimum value for scatter grid navigation, and the lower edge of a rug's braille bins. */
  min?: number;
  /** Maximum value for scatter grid navigation, and the upper edge of a rug's braille bins. */
  max?: number;
  /** Step size for scatter grid navigation, and the width of a rug's braille bins. */
  tickStep?: number;
  /**
   * How the axis is drawn. `'log'` is a logarithmic axis of any base, and cuts
   * a scatter's grid evenly along it, each cell the same number of times wider
   * than the last, rather than evenly in value; `tickStep` is then not read.
   * The points stay the plain numbers, never their logarithms. Absent, the
   * axis is linear.
   */
  scale?: 'linear' | 'log';
  /** Optional per-axis value formatting applied in text descriptions. */
  format?: AxisFormat;
}

/**
 * The way round the dial the slices of a pie, or the spokes of a radar or
 * polar area, follow one another from the start angle. See
 * {@link MaidrLayer.direction}.
 */
export enum PieDirection {
  CLOCKWISE = 'clockwise',
  COUNTERCLOCKWISE = 'counterclockwise',
}

/**
 * Which way a layer is drawn, for the many trace types that can go either way
 * — the bar family, the box and violin family, error bars, funnels, Gantt
 * charts and dumbbells among them.
 *
 * See {@link MaidrLayer.orientation} for what setting it actually changes,
 * which is not the same for every type: for the bar family it selects which
 * field of a point carries the magnitude, and elsewhere it only swaps which
 * axis label a reading is announced against.
 */
export enum Orientation {
  VERTICAL = 'vert',
  HORIZONTAL = 'horz',
}

/**
 * DOM selectors for candlestick chart visual elements.
 */
export interface CandlestickSelector {
  body: string | string[];
  wickHigh?: string | string[];
  wickLow?: string | string[];
  wick?: string | string[]; // single combined wick (high-to-low) line
  open?: string | string[];
  close?: string | string[];
}

/**
 * A plain-language introduction to a chart type a layer names for itself:
 * what it is, what it is for, and what it looks like. See
 * {@link MaidrLayer.typeGuide}.
 */
export interface TypeGuide {
  /** What the chart is, in one or two sentences. */
  definition: string;
  /** What people use it for. */
  purpose: string;
  /** What it looks like, by shape and position rather than by colour alone. */
  appearance: string;
}

/**
 * A diagram MAIDR names and explains in the reader's language, though no
 * layer type of its own reads it: each is read as a layer type that
 * navigates it, as a flowchart is read as a `directed_graph` and a kanban
 * board as a `tree`. See {@link MaidrLayer.diagramType}.
 */
export enum DiagramType {
  /** A process as steps joined by arrows. */
  FLOWCHART = 'flowchart',
  /** A flowchart whose steps are divided into lanes, one per actor. */
  SWIMLANE = 'swimlane',
  /** The steps an AI agent takes to do a task. */
  AGENT_FLOW = 'agent_flow',
  /** The states something can be in, and the events between them. */
  STATE = 'state',
  /** A program's classes and how they are related. */
  CLASS = 'class',
  /** What a database records, and how its entities are related. */
  ENTITY_RELATIONSHIP = 'entity_relationship',
  /** A system's requirements and what meets or tests them. */
  REQUIREMENT = 'requirement',
  /** The actors that use a system, and what they can do with it. */
  USE_CASE = 'use_case',
  /** A C4 diagram of a software system, at a level it does not name. */
  C4 = 'c4',
  /** A C4 diagram of a system among the people and systems around it. */
  C4_CONTEXT = 'c4_context',
  /** A C4 diagram of the containers inside a system. */
  C4_CONTAINER = 'c4_container',
  /** A C4 diagram of the components inside a container. */
  C4_COMPONENT = 'c4_component',
  /** A C4 diagram of how its parts work together, step by step. */
  C4_DYNAMIC = 'c4_dynamic',
  /** A C4 diagram of where a system's containers run. */
  C4_DEPLOYMENT = 'c4_deployment',
  /** A system's parts as blocks in rows and columns. */
  BLOCK = 'block',
  /** The services a system is made of, and their connections. */
  ARCHITECTURE = 'architecture',
  /** A repository's commits, on their branches. */
  GIT_GRAPH = 'git_graph',
  /** How information moves through a system, as screens, commands and events. */
  EVENT_MODEL = 'event_model',
  /** Ideas branching out from one central topic. */
  MINDMAP = 'mindmap',
  /** Work as cards in columns, one per stage. */
  KANBAN = 'kanban',
  /** A hierarchy as an indented list, such as a project's files. */
  TREE_VIEW = 'tree_view',
  /** The causes of a problem, grouped into categories: a fishbone diagram. */
  ISHIKAWA = 'ishikawa',
  /** Events along a line of time. */
  TIMELINE = 'timeline',
  /** The rules of a grammar as tracks: a syntax diagram. */
  RAILROAD = 'railroad',
  /** Situations sorted into domains by how clearly cause and effect show. */
  CYNEFIN = 'cynefin',
  /** Items on two scales, in four quadrants. */
  QUADRANT = 'quadrant',
  /** The tasks a person goes through, and how satisfied they are at each. */
  USER_JOURNEY = 'user_journey',
  /** The layout of a block of data as fields of bits. */
  PACKET = 'packet',
  /** A user need's components by visibility and evolution. */
  WARDLEY_MAP = 'wardley_map',
}

/**
 * Layer/trace definition containing plot type, data, and rendering configuration.
 */
export interface MaidrLayer {
  id: string;
  type: TraceType;
  title?: string;
  /**
   * What this layer is, when a subplot's layers are the same kind of thing.
   *
   * Announced on a layer switch in place of the trace type. Without it, two
   * layers of one type are indistinguishable — a hue-split error bar chart
   * announces "Layer 1 of 2: error_bar plot" and then "Layer 2 of 2:
   * error_bar plot", so a reader hears two different sets of numbers and is
   * never told that the first is Male and the second Female, which is the
   * whole content of the split and what a legend gives a sighted reader for
   * free.
   *
   * Distinct from `title`, which names the *chart* rather than the layer:
   * producers put the figure's title there for every layer of a figure, so it
   * cannot say which layer this is.
   *
   * @example
   * name: 'Male'
   */
  name?: string;
  /**
   * What the chart is called, when it is read as a trace type it is not: a
   * deal pipeline read as a `tree`, its stages columns and its deals cards.
   *
   * Said in place of the trace type's name wherever the chart's type is
   * named -- its accessible name, the instruction on entering it, the
   * description's Chart Type and layer tab, a layer switch -- and the
   * description leaves out its "About this chart type" guide, which explains
   * the trace type rather than this chart, unless the layer gives a guide to
   * its own chart in {@link typeGuide}. Written as given, in every language,
   * as `title` is: a diagram MAIDR knows is better named by
   * {@link diagramType}, which MAIDR says in the reader's language.
   *
   * @example
   * typeLabel: 'Deal Pipeline'
   */
  typeLabel?: string;
  /**
   * A plain-language introduction to the chart {@link typeLabel} names, shown
   * in the description's "About this chart type" section in place of the
   * guide to the trace type, which a layer that names its chart leaves out.
   *
   * Read only beside a `typeLabel`: that section is headed with the chart
   * type's name, and without one it names the trace type, which this guide
   * does not explain. All three parts must be given, since the section reads
   * all three; a guide missing one, or blank in one, is not shown. Written as
   * given, in every language, as `typeLabel` is.
   *
   * @example
   * typeGuide: {
   *   definition: 'A deal pipeline shows deals as cards in columns, one for each stage of a sale.',
   *   purpose: 'It is used to see how many deals are at each stage, and which are stuck.',
   *   appearance: 'Columns stand side by side, each headed by its stage, with a card for each deal.',
   * }
   */
  typeGuide?: TypeGuide;
  /**
   * What the chart is, when it is a diagram MAIDR knows but reads as a layer
   * type it is not: a Mermaid flowchart read as a `directed_graph`, a kanban
   * board as a `tree`, a packet diagram as a `gantt`.
   *
   * MAIDR names the diagram wherever {@link typeLabel} would name it, and
   * explains it in the description's "About this chart type" guide, both in
   * the reader's language, as it does a layer type. Where MAIDR knows the
   * diagram, this wins over `typeLabel` and {@link typeGuide}; a producer may
   * give those as well, for a MAIDR that does not, and they are read as
   * before. One this MAIDR does not know is said in the console.
   *
   * @example
   * diagramType: DiagramType.FLOWCHART // "flowchart" in JSON
   */
  diagramType?: DiagramType;
  /**
   * The nodes of a `network` layer that its links do not fully describe: one
   * linked to nobody, one with attributes to announce, or one whose own
   * element is to be outlined. Every other node is named by the links in
   * `data` and need not be listed.
   *
   * Beside `data` rather than in it, so `data` and `selectors` stay one entry
   * per link. Other layer types do not read it.
   *
   * @example
   * nodes: [{ name: 'Ada', attributes: { Role: 'Mathematician' } }, { name: 'Emmy' }]
   */
  nodes?: NetworkNodePoint[];
  /**
   * Which element of the chart each point of the layer is drawn as.
   *
   * What each shape means depends on the layer type, and is written down per
   * type in the "Selectors" section of `docs/SCHEMA.md`: a string is resolved
   * with `querySelectorAll`; a list is one element per point for a bar, one per
   * series for the line family, and resolved entry by entry for most others; a
   * grid names one element per cell of a segmented layer or a heat map, and
   * a boxen's boxes, one row per distribution, which a
   * {@link BoxenBoxesSelector} names with its outliers. A layer whose selectors
   * resolve to nothing is still read aloud, and MAIDR says so in the console.
   *
   * A grid cell may be `null`, which says the chart drew **no element** for
   * that cell — a category a series has no bar at, or a position a heat grid
   * is not a rectangle at. That is different from a selector that fails to
   * resolve, which is a mistake and declines the whole grid: without a way to
   * tell the two apart, a producer whose layer has a gap has to choose between
   * losing the highlight everywhere and inferring the gaps from the values,
   * and a value of zero is not evidence that a bar was never drawn (#1002).
   *
   * It is also not the same as a `null` in {@link HeatmapData.points}, which
   * says the chart drew no *value*. A calendar has both, at different cells:
   * a day inside the year with no row is drawn as a white square, so it has
   * an element and no value, while the slots outside the year have neither
   * (#1174).
   */
  selectors?: string | string[] | (string | null)[][] | BoxSelector[] | BoxenSelector[] | BoxenBoxesSelector[] | CandlestickSelector;
  /**
   * What the chart draws around the layer's marks that a hand needs to make
   * sense of them: the arrows joining a graph's boxes, the lifelines a
   * sequence diagram's messages run between.
   *
   * Drawn on a tactile display with the marks, and used for nothing else:
   * these elements are no points, so they are never announced or highlighted.
   * Each entry is resolved with `querySelectorAll`; one that matches nothing
   * is ignored. A line drawn with an arrow marker (`marker-end` or
   * `marker-start`) is given a raised arrowhead.
   *
   * @example
   * contextSelectors: '#diagram .edgePaths path'
   */
  contextSelectors?: string | string[];
  /**
   * Which way the layer is drawn. Defaults to {@link Orientation.VERTICAL}.
   *
   * For one family of traces this key decides **which field of a point holds
   * the magnitude**, so getting it wrong is not a cosmetic error — the trace
   * reads a category name where it expects a number and sounds with no
   * magnitude at all. For every other trace it changes only which axis label
   * a reading is announced against, or which way the arrow keys move, and the
   * payload is written the same way whichever value is set.
   *
   * **What the two words name.** Orientation is the direction the *magnitude*
   * runs, not which axis happens to be called `x`. That is the convention the
   * whole field uses: a horizontal bar chart is one whose bars run left to
   * right, with the categories down the y axis — and it is how the drawing
   * libraries name the same switch. Chart.js: `indexAxis: 'y'` gives
   * "horizontal bars", the y axis holding the categories and the x axis the
   * values. Highcharts: `chart.inverted` makes "the x axis vertical and y axis
   * horizontal". Matplotlib 3.10 replaced `boxplot(vert=False)` with
   * `orientation='horizontal'`, which "plots the boxes horizontally". Plotly
   * states it outright: with `'h'`, "the value of each bar spans along the
   * horizontal".
   *
   * A producer therefore reads its chart, not its API's vocabulary. Where a
   * library names the *other* direction — ECharts' and amCharts' funnel
   * `orient`/`orientation` name the way the stages progress, so their default
   * funnels encode the value as a band's width and are `horz` here — the
   * adapter translates, and says so where it does.
   *
   * A funnel shows this most plainly, because it can be drawn either way. A
   * funnel that draws each stage's value as the **height** of its band stands
   * its stages side by side across the page (amCharts' `orientation:
   * 'horizontal'`, MUI X's `layout: 'horizontal'`). Its magnitude runs up the
   * page, so it is `vert`: `x` is the stage and `y` the value, listed in the
   * order the stages are drawn from the left, and Left and Right walk them.
   * A funnel that draws the value as a band's **width** stacks its stages one
   * above another. Its magnitude runs across, so it is `horz`: `x` is the
   * value and `y` the stage, Up and Down walk the stages, and
   * {@link MaidrLayer.firstCategory} says which end the first stage is drawn
   * at where MAIDR cannot measure it.
   *
   * The rule is: **the bar family swaps `x` and `y`; nothing else does.**
   *
   * | trace | `vert` | `horz` |
   * | --- | --- | --- |
   * | the bar family, listed below | `x` is the category, `y` the magnitude | `x` is the **magnitude**, `y` the category |
   * | `error_bar`, `forest` | `x` is the category, `y`/`yMin`/`yMax` the magnitudes | unchanged — only the axis labels swap |
   * | `box`, `boxen`, `violin_box` | quantile fields, no axis assignment | unchanged |
   * | `gantt`, `dumbbell` | — | unchanged; navigation and panning only |
   * | `rug` | the ticks stand on the x axis and `x` is the position | the ticks lie along the y axis and `y` is the position |
   * | `area`, `stacked_area`, `stacked_normalized_area` | `x` is the position along the band, `y` the value | unchanged; the positions are drawn up the page, and Up and Down move along the band, Left and Right between bands |
   *
   * The bar family is defined by what a type is built on rather than by what
   * it is called, because the exchange is inherited from `AbstractBarPlot`'s
   * constructor: `bar`, `histogram`, `stacked`, `dodged`, `normalized` and
   * the traces built on those (`diverging`, `mosaic`) — and also `dot` and
   * `lollipop`, which the factory constructs as a `BarTrace` outright, and
   * `funnel`, whose trace extends `BarTrace` and never undoes the exchange.
   * Reading one model file at a time misses those last three, so
   * `test/type/orientationContract.test.ts` runs the list rather than
   * restating it.
   *
   * Note that this is a different question from the one
   * `resolveOrientation()` in `src/util/orientation.ts` answers. Its
   * `IS_ORIENTED` record says whether a type has an orientation worth
   * announcing ("vertical bar plot"); a type can be oriented in that sense
   * and still not want its payload swapped, which is the trap this table
   * exists to close. Both r-maidr #184 and #186 were emitted against the
   * wrong half of it.
   *
   * @example
   * // a horizontal bar chart of apple = 30
   * { orientation: 'horz', data: [{ x: 30, y: 'apple' }] }
   */
  orientation?: Orientation;
  /**
   * Where a pie's first slice begins, in degrees clockwise from 12 o'clock.
   * Defaults to `0`.
   *
   * MAIDR lays the slices of a pie out round a dial from this point — the
   * audio pan follows each slice round the circle and `p` names the slice's
   * clock position — so a producer whose pie does not start at the top says
   * where it does. matplotlib's default `startangle=0` puts the first edge
   * at 3 o'clock, which is `90` here; its `startangle=90` is `0`. Chart.js's
   * `rotation` is already clockwise from the top and carries over unchanged.
   * Plotly's `rotation` is too, but a counterclockwise plotly pie starts
   * `rotation` plus its first wedge's sweep round: plotly ends the first
   * wedge at `rotation` and draws it clockwise of there, then lays the rest
   * out counterclockwise from `rotation`.
   *
   * A radar or polar area reads it as where its **first spoke** points: for a
   * polar area, whose wedges are centred on their spokes, the middle of the
   * first wedge rather than its edge. Its spokes are panned from there, and
   * `0` is where a layer that declares nothing has always had its first
   * spoke. A library that says where its first wedge begins, as a Recharts
   * `<Pie>` drawing a coxcomb does, is half a wedge short of it.
   *
   * Read by the pie, radar and polar area traces and ignored by every other
   * type.
   *
   * @example
   * // a pie whose first slice starts at 3 o'clock
   * { type: 'pie', startAngle: 90, data: [...] }
   */
  startAngle?: number;
  /**
   * The way round the dial a pie's slices follow one another from
   * {@link MaidrLayer.startAngle}. Defaults to {@link PieDirection.CLOCKWISE}.
   *
   * MAIDR steps Right through a pie **clockwise**: the next slice under the
   * Right arrow is the next one round the dial the way a clock hand goes,
   * whatever order the producer wrote them in. A producer whose library laid
   * the slices out the other way — matplotlib, base R's `pie()` and plotly
   * all draw counterclockwise by default — says so here, and the trace walks
   * `data` in reverse: the slice drawn last is the first one clockwise from
   * the start, so Right still moves clockwise and the outline, the pan and
   * the clock position all describe the wedge under the cursor. `data` and
   * `selectors` stay in drawn order either way; only the walk changes.
   *
   * A radar or polar area takes it the same way: its spokes run from
   * {@link MaidrLayer.startAngle} in this direction, and a counterclockwise
   * one is walked turned round, its outline with it, so Right still moves
   * clockwise.
   *
   * Read by the pie, radar and polar area traces and ignored by every other
   * type. Omit it unless the drawn direction is known: a layer that declares
   * `'counterclockwise'` and is not drawn that way is walked backwards.
   *
   * @example
   * // a plotly pie drawn with its default direction
   * { type: 'pie', direction: 'counterclockwise', data: [...] }
   */
  direction?: PieDirection;
  /**
   * Optional DOM mapping hints. When provided, individual traces can opt-in
   * to use these hints to map DOM elements to the internal row-major data grid
   * without changing default behavior when omitted.
   */
  domMapping?: {
    /**
     * Specify DOM flattening order for grid-like traces.
     * 'row' => row-major, 'column' => column-major.
     */
    order?: 'row' | 'column';
    /**
     * For segmented/dodged bars walked category by category, which series a
     * category's elements start from. A stack's series are listed bottom
     * segment first.
     * 'forward' => the first series (as previously domOrder='forward'): a
     * column drawn from its bottom segment up, as base R draws one.
     * 'reverse' => the last series (default): a column drawn from its top
     * segment down, as ggplot2 draws one.
     */
    groupDirection?: 'forward' | 'reverse';
    /**
     * For boxplots, control the Q1/Q3 edge mapping for IQR box.
     * 'forward' => Q1=bottom, Q3=top (default for vertical)
     * 'reverse' => Q1=top, Q3=bottom (for Base R vertical boxplots)
     */
    iqrDirection?: 'forward' | 'reverse';
    /**
     * For a line-family layer, whether the chart draws the series' points in
     * the opposite order from the one `data` lists them in.
     * `'data'` (the default) => the r-th mark drawn is `data[r]`.
     * `'reverse'` => the marks run the other way, so the last one drawn is
     * `data[0]`.
     *
     * A reversed category axis draws a series from its far end while the
     * library goes on reporting its points in the order they were written, so
     * a chart read in the written order is announced as its own mirror image:
     * every value right, the shape backwards, and with it the stereo pan, the
     * braille line and the direction autoplay sweeps (#1007).
     *
     * A bar layer fixes that adapter-side, by reversing the rows and naming
     * each bar outright so the highlight follows (#995). A line cannot: it has
     * no per-point selector to permute -- `LineTrace` reads its points out of
     * one `<path>`'s geometry, in path order, which is the *library's* data
     * order whichever way the axis runs. Reversing the payload alone would
     * pair `data[0]` with the vertex at the other end of the chart, trading a
     * correct highlight for a wrong one (#988, #990). This is how an adapter
     * says it has reversed the payload, so the trace can pair the two halves
     * back up.
     *
     * Read by `LineTrace` (and the traces built on it) and ignored by every
     * other type. Omit it unless the drawn direction is known: a layer that
     * declares `'reverse'` and is not drawn that way outlines the wrong end
     * of the series, which is worse than the direction being wrong on its own.
     */
    pointOrder?: 'data' | 'reverse';
    /**
     * Whether the chart draws a mark for a point that has nothing to show:
     * a point with no value (`null`, absent, or anything else the trace reads
     * as missing) and, on a pie, a slice of 0, which sweeps no angle.
     * `'drawn'` (the default) => the selectors match one element per point,
     * as every layer has always read them.
     * `'omitted'` => such a point draws no mark, so the selectors match the
     * marks of the other points only, in the same order.
     *
     * AnyChart draws no wedge for a pie slice of 0 and no marker or wedge
     * for a row with no value, so a pie of `[1, 0, 3, 2]` has three wedges
     * for four slices, and a radar of `[1, null, 3, 2.5]` three markers for
     * four spokes. Paired one to one, they cannot be read: a pie declines
     * its highlight, and a line falls back to reading vertices off the marks'
     * outlines, which puts each outline a marker's radius away from its mark,
     * or on the chart's centre for a polar column's wedges (#1916).
     *
     * With `'omitted'`, a layer whose matches are exactly one per point is
     * read as before. One whose matches are exactly one per point that draws
     * a mark pairs them, in drawn order, with those points; a point that
     * draws none outlines nothing. Any other count is read as it is without
     * this field. `pointOrder` and a counterclockwise `direction` still apply:
     * the pairing is made in the order the chart draws the points.
     *
     * Read by `PieTrace` and by `LineTrace` (and the traces built on it, such
     * as radar, polar area, step and area) and ignored by every other type.
     * Omit it unless the chart is known to leave such points unmarked.
     */
    emptyPoints?: 'drawn' | 'omitted';
  };
  /**
   * Axis configuration. Every axis (x, y, z) is specified as an {@link AxisConfig}
   * object with an optional `label`, optional grid navigation properties
   * (`min`, `max`, `tickStep`), and optional per-axis `format`.
   *
   * @example
   * // Basic labels
   * axes: { x: { label: "Date" }, y: { label: "Price" } }
   *
   * @example
   * // With per-axis formatting
   * axes: {
   *   x: { label: "Date" },
   *   y: { label: "Price", format: { type: "currency", decimals: 2 } }
   * }
   *
   * @example
   * // With grid navigation (scatter)
   * axes: {
   *   x: { label: "Sepal Length", min: 4.3, max: 7.9, tickStep: 0.7 },
   *   y: { label: "Sepal Width",  min: 2,   max: 4.4, tickStep: 0.5 }
   * }
   */
  axes?: {
    x?: AxisConfig;
    y?: AxisConfig;
    z?: AxisConfig;
  };
  /**
   * Optional scatter legend. By default a categorical scatter offers the
   * whole cloud and a view per category. A producer already emitting those
   * layers can set views to false and share the same ordered levels.
   */
  scatterGroups?: {
    label?: string;
    levels?: string[];
    views?: boolean;
  };
  /** Display configuration for a forest plot layer. */
  forestOptions?: ForestOptions;
  /** Where a sankey, alluvial or chord layer's nodes were drawn. */
  flowOptions?: FlowOptions;
  /** Threshold configuration for a volcano or Manhattan plot layer. */
  thresholdOptions?: ThresholdOptions;
  /**
   * Optional display configuration for violin plot layers (VIOLIN_KDE and VIOLIN_BOX).
   * Controls which summary statistics are shown in the violin box overlay.
   */
  violinOptions?: ViolinOptions;
  /**
   * Where a {@link TraceType.STEP} layer jumps between samples, and how a
   * stepped {@link TraceType.AREA} band moves between them. Read by
   * `StepTrace` and by `AreaTrace` -- `line.shape` and a fill are independent,
   * so a band can be a staircase -- and ignored by every other trace type.
   * Omit it when the producing library does not report one, rather than
   * guessing: the announcement names the convention, and naming the wrong one
   * is worse than staying silent.
   */
  stepDirection?: StepDirection;
  /**
   * Where a {@link TraceType.BUMP} layer draws first place: `'top'`, as a
   * bump chart is usually drawn, with its rank axis running down the page, or
   * `'bottom'`, on a chart whose rank axis runs up it.
   *
   * Up and Down follow the drawing. With first place at the top, Up moves to
   * the competitor one place better, drawn above, and Control + Up to first
   * place; with first place at the bottom, Up moves one place worse, which is
   * the place drawn above there. The pitch does not change with it: first
   * place is the highest note either way, and `]` goes to a competitor's best
   * place.
   *
   * Optional. Left out, MAIDR reads where first place is drawn from the marks
   * the highlight resolves, and where it has nothing to measure -- a chart
   * drawn to a canvas, or no highlight -- Up moves to the next larger rank
   * number, as on a line. A layer left without it whose drawing turns Up and
   * Down round from that rule logs a console warning, once, asking for it.
   * Say it where the drawing cannot be measured: the Chart.js and amCharts
   * adapters do, Highcharts says it from its reversed axis, Vega-Lite from its
   * y scale, and Frappe, which cannot reverse an axis, says `'bottom'`. Read
   * by `BumpTrace` and ignored by every other type.
   *
   * @example
   * // a bump chart whose rank axis runs up the page
   * { type: 'bump', firstPlace: 'bottom', data: [...] }
   */
  firstPlace?: 'top' | 'bottom';
  /**
   * Which end of the chart a layer drawn on its side draws its first
   * category at: `'top'` or `'bottom'`. A horizontal bar, dot, lollipop or
   * funnel chart, a horizontal dumbbell or a horizontal forest plot draws its
   * categories one above another, and Up and Down move between them as they
   * are drawn. An area drawn on its side draws its positions one above
   * another, and Up and Down move along the band the same way.
   *
   * Optional. Where MAIDR can measure the drawing -- the marks the highlight
   * resolves -- it does, and this is not read. Say it where the drawing
   * cannot be measured: a chart drawn to a canvas, or a layer with no
   * highlight. Left out there, the first category is taken to be at the
   * bottom, as row 0 of a grid is, and Up moves to the next category. The
   * Chart.js adapter says `'top'`, as Chart.js draws a category axis on the
   * left from the top; the uPlot adapter says it from its scale's direction;
   * the amCharts and Excel adapters say `'top'` for a funnel, which both
   * draw from its first stage down; and the amCharts adapter says where a
   * declared forest plot or error bar chart's first study is, from whether
   * its category axis is inversed. Read by the traces above, on a horizontal
   * layer, and ignored by every other type.
   *
   * @example
   * // a horizontal bar chart drawn to a canvas, first category at the top
   * { type: 'bar', orientation: 'horz', firstCategory: 'top', data: [...] }
   */
  firstCategory?: 'top' | 'bottom';
  /**
   * The quantiles, from 0 to 1, at which a {@link TraceType.BOX} layer's lower
   * and upper whiskers end: `[0.1, 0.9]` for whiskers drawn to the 10th and
   * 90th percentiles. Read by `BoxTrace` and ignored by every other type.
   *
   * A box's `min` and `max` are announced as "Minimum" and "Maximum", which
   * is what they are for a Tukey or a range whisker. A library that draws its
   * whiskers at fixed quantiles instead -- Nivo's box plot defaults to the
   * 10th and 90th -- would have a reader told the 90th percentile was the
   * largest value. With this set, the whisker ends are named as the
   * percentiles they are, in the announcement, the section names and the
   * summary.
   *
   * Omit it when the whiskers end at the data's extremes or at 1.5 × IQR; a
   * value of `[0, 1]`, or one that is not two quantiles in increasing order,
   * is treated as absent. Each end is read on its own: a lower end at 0 is
   * still the minimum, and an upper end at 1 the maximum, so `[0.05, 1]`
   * names only the lower end as a percentile.
   *
   * @example
   * // Nivo's default quantiles, [0.1, 0.25, 0.5, 0.75, 0.9]
   * { type: 'box', whiskerQuantiles: [0.1, 0.9], data: [...] }
   */
  whiskerQuantiles?: [number, number];
  data:
    | BarPoint[]
    | FlowPoint[]
    | NetworkPoint[]
    | DirectedGraphPoint[]
    | BoxPoint[]
    | BoxenPoint[]
    | CandlestickPoint[]
    | DumbbellData
    | ErrorBarPoint[]
    | ErrorBarPoint[][]
    | ForestPoint[]
    | GanttData
    | SequenceData
    | VennPoint[]
    | GaugePoint
    | HeatmapData
    | HexbinPoint[][]
    | HistogramPoint[]
    | LinePoint[][]
    | PiePoint[]
    | PrCurvePoint[][]
    | PercentileBandPoint[]
    | RocPoint[][]
    | RugPoint[]
    | ScatterPoint[]
    | MosaicPoint[][]
    | VolcanoPoint[]
    | SegmentedPoint[][]
    | SmoothPoint[][]
    | ContourPoint[][]
    | StepPoint[][]
    | ChoroplethPoint[]
    | SurvivalPoint[][]
    | TreemapPoint[]
    | ViolinKdePoint[][]
    | WaterfallPoint[]
    | WordCloudPoint[];
}

/**
 * Enumeration of supported plot trace types.
 * Use these values for the `type` field in {@link MaidrLayer}.
 *
 * @example
 * ```typescript
 * import { TraceType } from 'maidr/react';
 * const layer = { id: '0', type: TraceType.BAR, ... };
 * // Or use the string value directly:
 * const layer2 = { id: '0', type: 'bar', ... };
 * ```
 */
export enum TraceType {
  /**
   * A filled band between a series and a baseline. Navigates exactly as
   * {@link TraceType.LINE} does — the fill is what the mark looks like, not
   * an extra magnitude — so several `AREA` series are read independently of
   * one another. Use {@link TraceType.STACKED_AREA} when the bands sit on
   * top of each other instead.
   */
  AREA = 'area',
  /**
   * Categories that stay put while a quantity is re-divided between them at
   * each step -- an alluvial diagram. The same weighted flow a
   * {@link TraceType.SANKEY} carries, drawn without a left-to-right budget.
   */
  ALLUVIAL = 'alluvial',
  BAR = 'bar',
  /**
   * Rank over time, one line per competitor -- a bump chart. Navigated as a
   * multi-line layer, with the one difference that decides whether it reads
   * correctly: the y axis is a *rank*, so rank 1 is the best position and the
   * smallest number, and the pitch is inverted to match. Each point announces
   * the places gained or lost alongside the rank, since the overtake is what
   * the chart is drawn for.
   *
   * A slope graph of *values* is a {@link TraceType.LINE} layer with two
   * samples, not this.
   */
  BUMP = 'bump',
  BOX = 'box',
  /**
   * A letter-value plot: the box plot's five-number summary generalised to a
   * variable-depth ladder of quantiles, so a large sample's tails stay
   * legible. Navigated as a box plot is -- one distribution per row, its
   * summary values walked along the other axis -- with the ladder read
   * outward from the median in value order, and each rung announced as the
   * percentile it actually is.
   */
  BOXEN = 'boxen',
  CANDLESTICK = 'candlestick',
  /**
   * Virtual layer comparing candlestick OHLC fields against a reference
   * line (e.g. a moving average). Never declared in MAIDR JSON — created at
   * runtime by the candlestick delta feature (Alt+L to toggle, Ctrl+Shift+L
   * to pick the reference line).
   */
  CANDLESTICK_DELTA = 'candlestick_delta',
  /**
   * Flow between members of one set, drawn around a circle. Cyclic by
   * construction, so it has no stages -- and every ribbon still follows.
   */
  CHORD = 'chord',
  /**
   * Geographic regions shaded by a value. Read as a bar chart whose
   * categories happen to be places, it loses everything spatial: where the
   * high values sit, which way the gradient runs, and which borders the
   * value jumps across.
   */
  CHOROPLETH = 'choropleth',
  /**
   * A scalar field drawn as curves of constant value. Read as a
   * {@link TraceType.LINE} layer the level is just a series name, so the two
   * questions the chart is drawn for -- what value this curve is, and how
   * steeply the field changes here -- both go unanswered.
   */
  CONTOUR = 'contour',
  /**
   * A directed acyclic graph whose nodes may be nested in named scopes -- a
   * neural network's architecture as TensorBoard's Graphs dashboard or
   * Keras' `plot_model` draws it, or any other computation graph.
   *
   * Named apart from {@link TraceType.NETWORK} rather than as a flag on it,
   * because almost nothing of that trace survives a direction. A network is
   * read by degree, in components, with its links undirected; a model graph
   * is read along its edges, input to output, scope by scope. The point
   * shape differs too: a network derives its nodes from its links, and a
   * graph like this has to declare its nodes, since they carry the
   * attributes (layer type, output shape, parameter count) and the scope a
   * reader needs and a link list has nowhere to put either.
   */
  DIRECTED_GRAPH = 'directed_graph',
  /**
   * Two series drawn back to back across a shared category axis, one growing
   * left and one growing right -- a population pyramid, or a Likert scale
   * split around a neutral midpoint. Navigated as a
   * {@link TraceType.STACKED} layer is, with the one difference that decides
   * whether it reads correctly: the values arrive **signed**, and the sign is
   * a direction rather than a magnitude, so the pitch takes the size and the
   * announcement names the side.
   */
  DIVERGING = 'diverging_bar',
  DODGED = 'dodged_bar',
  /**
   * A category and a value drawn as a point rather than a bar -- a Cleveland
   * dot plot. Read exactly as a {@link TraceType.BAR} is; the two differ in
   * the mark, not in what a reader navigates, which is why this carries no
   * model of its own. It exists so the chart announces itself as the chart
   * the author drew.
   */
  DOT = 'dot',
  /**
   * Two values per category joined by a segment -- before and after, two
   * groups, two years. The gap is the message, so the trace announces the
   * change alongside each end rather than leaving the reader to subtract two
   * numbers they heard one at a time.
   */
  DUMBBELL = 'dumbbell',
  /**
   * An estimate with the interval drawn around it — an error bar, a
   * confidence interval, a point range. Navigated as a grid of
   * `[lower, value, upper]` against the samples, so the reader can move
   * between the three magnitudes at one x as readily as between samples.
   */
  ERROR_BAR = 'error_bar',
  /**
   * One effect estimate with its interval per study, against a shared null
   * line, with a pooled summary at the foot -- the standard figure of a
   * meta-analysis. Read as an {@link TraceType.ERROR_BAR} layer it loses the
   * three things it is drawn for: whether an interval crosses the null, how
   * much each study weighs, and which row is the pooled result rather than
   * evidence.
   */
  FOREST = 'forest',
  /**
   * Intervals along a shared axis, one lane per row -- a gantt chart, a
   * timeline, a swimlane diagram. Each point carries a start and an end
   * rather than a magnitude, so what the reader is told is a span and its
   * length, and where it sits is carried in the panning: a lane's intervals
   * sweep left to right with the axis, so later is audibly later.
   */
  GANTT = 'gantt',
  /**
   * A population shrinking across ordered stages. Navigated as a
   * {@link TraceType.BAR} layer is, with the one difference that decides
   * whether the chart is readable: the number a reader wants is the
   * **retention** between adjacent stages, not the count, so that is what the
   * pitch carries. The counts are announced alongside it.
   */
  FUNNEL = 'funnel',
  /**
   * A single measure read against a range -- a gauge, or a bullet chart with
   * its target and qualitative bands. One navigable point whose meaning is
   * entirely relational: 73 says nothing without the 100 it is out of, the 80
   * it was aiming at, and the band it lands in.
   */
  GAUGE = 'gauge',
  HEATMAP = 'heat',
  /**
   * Hexagonal binning: the standard answer to an overplotted scatter. Read as
   * a lattice of cells each carrying a count, which is a {@link
   * TraceType.HEATMAP} -- with the one difference that decides its
   * navigation: a hex lattice staggers alternate rows, so a column index does
   * not identify a position. A vertical move keeps the bin whose centre is
   * nearest in x, and the announcement gives the centre rather than the
   * indices.
   */
  HEXBIN = 'hexbin',
  HISTOGRAM = 'hist',
  /**
   * The same hierarchy as a {@link TraceType.TREEMAP}, drawn as depth-ordered
   * bands rather than nested rectangles. The layout differs; the tree does
   * not, so it is read by the same trace.
   */
  ICICLE = 'icicle',
  LINE = 'line',
  /**
   * A dot plot with a stem to the baseline. Read exactly as
   * {@link TraceType.DOT} and {@link TraceType.BAR} are -- the stem is what
   * the mark looks like, not a second magnitude.
   */
  LOLLIPOP = 'lollipop',
  /**
   * Genomic position against significance -- the standard figure of a GWAS.
   * Read as a {@link TraceType.SCATTER} it offers point-by-point navigation
   * over tens of thousands of points, which is not a viable path to the few
   * dozen that matter.
   */
  MANHATTAN = 'manhattan',
  /**
   * A stacked bar chart whose bar **widths** also encode data -- a two-way
   * contingency table drawn as tiles. Read as a {@link TraceType.STACKED}
   * layer it loses the width entirely, which is half the table: the
   * conditional proportions arrive without the group sizes they were
   * computed from.
   */
  MOSAIC = 'mosaic',
  /**
   * A node-link diagram: nodes joined by undirected links, laid out by a
   * force solver or similar. The same graph a {@link TraceType.SANKEY}
   * carries with the constraints relaxed -- no stages, no direction -- and
   * with degree in place of magnitude as the thing a reader is after.
   */
  NETWORK = 'network',
  NORMALIZED = 'stacked_normalized_bar',
  /** {@link TraceType.STACKED_AREA} whose bands are shares of a common total. */
  NORMALIZED_AREA = 'stacked_normalized_area',
  /**
   * One polyline per observation across several axes, one axis per variable.
   * Navigated as a multi-line layer -- an observation per row, an axis per
   * column -- with the one difference that decides the chart: every column is
   * a different quantity, so a value is pitched against its OWN axis rather
   * than against one range for the layer.
   */
  PARALLEL = 'parallel_coordinates',
  /**
   * The distribution of a quantity at each x drawn as nested shaded bands
   * around its median -- TensorBoard's distributions, a forecast fan chart,
   * a quantile band. Read as one {@link TraceType.LINE} per quantile, the
   * chart loses that the lines bound nested bands; read as a
   * {@link TraceType.BOX} per x it loses the outer quantiles and treats x as
   * categories. Here x is walked as a line is, the median is the tone a
   * reader starts on, up and down walk the band bounds, every point says the
   * median and the band around it, and the description says where the
   * spread widens and narrows most.
   */
  PERCENTILE_BAND = 'percentile_band',
  PIE = 'pie',
  /**
   * Categories arranged around a circle rather than along an axis, drawn as
   * wedges whose radius is the value -- a polar area, coxcomb or rose chart.
   * Read exactly as {@link TraceType.RADAR} is; the two differ in the mark,
   * not in what a reader navigates.
   */
  POLAR_AREA = 'polar_area',
  /**
   * A precision-recall curve: a classifier's precision against its recall,
   * one point per decision threshold, one curve per classifier, class or run
   * -- scikit-learn's `PrecisionRecallDisplay` and TensorBoard's PR Curves
   * dashboard. Shares {@link TraceType.ROC}'s reading of two rates on the
   * unit interval, and is read against a different reference: a chance
   * classifier keeps a precision equal to the prevalence of positives at
   * every recall, so the baseline is horizontal, the summary is the average
   * precision against that baseline, and the point of interest is the best
   * F1 rather than the furthest from a diagonal.
   */
  PR_CURVE = 'pr_curve',
  /**
   * Categories arranged around a circle rather than along an axis, joined
   * into a closed outline -- a radar or spider chart. Navigated as a
   * multi-line layer, with each spoke a column and each series a row; what
   * the circle adds is that a spoke's stereo position follows its angle
   * rather than its index, so a sweep goes out and comes back.
   */
  RADAR = 'radar',
  /**
   * One density curve per group along a shared value axis, the curves offset
   * down the page so their shapes can be compared. The offset is presentation
   * -- it exists so the curves do not overlap illegibly -- so a layer carries
   * each group's curve on its own terms and never the baseline it was drawn
   * from. Reading it as a {@link TraceType.VIOLIN_KDE} pitches every group
   * against a reference curve, which answers a different question than the
   * one a ridgeline is drawn to ask.
   */
  RIDGELINE = 'ridgeline',
  /**
   * A receiver operating characteristic curve: a classifier's true positive
   * rate against its false positive rate, one point per decision threshold,
   * one curve per classifier. Structurally a multi-line layer, and read as
   * one it answers the wrong questions: the min and max are always 0 and 1,
   * the pitch is scaled to each curve's own range so two classifiers sound
   * alike, and the numbers the chart is drawn for -- the area under each
   * curve, and how far each point sits above the chance diagonal -- are
   * never said. Here the pitch is the rate on the unit interval, the pan
   * follows the false positive rate, every point announces its threshold
   * and its distance above chance, and the description gives the area and
   * the best operating point.
   */
  ROC = 'roc',
  /**
   * Observations drawn as ticks along one axis -- a rug. The chart has one
   * quantity per observation, its position, and is drawn to show where the
   * observations fall and where they bunch up. Read as a
   * {@link TraceType.SCATTER} whose other coordinate is a constant, every
   * tick sounds the same note and the clustering reaches the reader only as
   * text, one observation at a time (#1132). Here the position is what the
   * pitch carries, and the braille is the observation count along the axis.
   */
  RUG = 'rug',
  /**
   * Weighted flow between nodes, drawn as ribbons whose width is the
   * magnitude. The chart exists to show routing and proportion at once, which
   * is a question about topology -- and there is no partial reading of it
   * available on a grid, because the chart is a graph.
   */
  SANKEY = 'sankey',
  /**
   * A sequence diagram: participants side by side as lifelines, and the
   * messages between them in the order they happen, down the page.
   *
   * Neither a network nor a directed graph, though both have nodes and
   * arrows: what a sequence diagram is read for is **order in time**. The
   * same two participants exchange many messages, and the third call from
   * the client to the server is a different fact from the first, so the
   * messages are the points and the participants are the lanes they move
   * between.
   */
  SEQUENCE = 'sequence',
  SCATTER = 'point',
  SMOOTH = 'smooth',
  /**
   * A scatter for data with ties, where several observations landing on one
   * coordinate are drawn as a single mark with that many petals.
   *
   * Read by {@link ScatterTrace}, over plain {@link ScatterPoint}s whose `z`
   * is how many observations are on the mark -- `z` being announced with its
   * axis label and driving the intensity, so the multiplicity is both spoken
   * and audible rather than a field the reader has to go looking for.
   *
   * Named apart from {@link TraceType.SCATTER} for a reason stronger than the
   * one {@link TraceType.TREE} gives. It is not only that "scatter plot"
   * names a chart nobody drew: a sunflower plot's **marks are not its
   * observations**. Sixty observations come back as twenty-one marks, because
   * coincident ones were collapsed -- which is the single fact the chart was
   * chosen to convey. A reader told "scatter" has been told the marks are the
   * data, and here they are not.
   */
  SUNFLOWER = 'sunflower',
  STACKED = 'stacked_bar',
  /**
   * Area bands stacked on one another, so a band's *height* is its own
   * series' value while the band's *top edge* is the running total. Reading
   * such a layer as a {@link TraceType.LINE} announces one number where the
   * chart draws two, with nothing to say which one was heard — which is why
   * this is a type of its own rather than a line with a fill.
   *
   * The series are listed from the bottom of the stack up: the first is the
   * bottom band, and Up moves to the next, the band drawn on top of it. A
   * chart whose highlight can be measured is walked the way it is drawn
   * whichever end of the list is on top, so a list in legend order, top band
   * first, reads the same.
   */
  STACKED_AREA = 'stacked_area',
  STEP = 'step',
  /**
   * A hierarchy drawn as nested rectangles whose area is a magnitude. It is
   * the first trace type that is not a flat grid: a node's address is its
   * depth and its position within that depth, and the arrow keys move between
   * parent, child and sibling rather than along rows and columns.
   */
  TREEMAP = 'treemap',
  /**
   * The same hierarchy as a {@link TraceType.TREEMAP}, drawn as boxes joined
   * by links rather than as nested areas. The tree does not differ and the
   * painting does, so it is read by the same trace and named apart only so
   * that the reader is told what is on the page: an organization chart
   * announced as a treemap is a chart type nobody drew.
   *
   * The magnitude is commonly absent here -- a reporting line has no size --
   * which is the case {@link TreemapPoint.y} being optional exists for.
   */
  TREE = 'tree',
  /**
   * The same hierarchy as a {@link TraceType.TREEMAP}, drawn as circles
   * nested inside circles rather than as nested rectangles. Sized by value
   * like a treemap and navigated identically, and named apart for the reason
   * {@link TraceType.TREE} is: the reader is told which chart is on the page,
   * and a circle-packing diagram announced as a treemap is a chart type
   * nobody drew.
   */
  PACK = 'pack',
  /**
   * The same hierarchy as a {@link TraceType.TREEMAP}, drawn as rings around
   * a centre rather than as nested rectangles. The layout differs and the
   * tree does not, so it is read by the same trace -- with one thing of its
   * own: the rings are angular, so the sound is panned around the dial the
   * way a pie's is, and sweeping a ring goes out and comes back.
   */
  SUNBURST = 'sunburst',
  /**
   * A Kaplan-Meier survival curve: the probability of surviving past each
   * time, dropping in steps as events occur. Read as a {@link TraceType.STEP}
   * layer it loses the two facts the figure is drawn for -- the median
   * survival, which is the number most readers came for, and which times are
   * censored rather than events.
   */
  SURVIVAL = 'survival',
  /**
   * A Venn or Euler diagram: overlapping circles whose overlaps are the
   * members two or more sets share.
   *
   * Its own type because nothing else reads an overlap. A pie's slices and
   * a treemap's boxes partition a whole; a Venn diagram's regions are sets
   * that contain one another's members, and the question a reader brings --
   * what do A and B share, what is in A alone -- is a question about
   * membership, which no partition can answer.
   */
  VENN = 'venn',
  VIOLIN_BOX = 'violin_box',
  VIOLIN_KDE = 'violin_kde',
  /**
   * Effect size against significance -- the standard figure of a differential
   * expression analysis. Read as a {@link TraceType.SCATTER} it announces the
   * two coordinates and withholds the point's identity, which is the payload.
   */
  VOLCANO = 'volcano',
  /**
   * A sequence of signed contributions carrying a starting value to an ending
   * one — the staple of financial and product reporting. Each step draws a
   * floating bar from its running total before to its running total after, so
   * the point carries both the contribution and the total it produced.
   */
  WATERFALL = 'waterfall',
  /**
   * Terms sized by weight. The layout carries no information -- it is chosen
   * to pack glyphs, not to encode anything -- so the trace reads it as what
   * it measures: a term and a magnitude, walked in weight order.
   */
  WORD_CLOUD = 'word_cloud',
}
