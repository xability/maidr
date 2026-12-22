/**
 * Minimal type definitions for Highcharts objects used by the MAIDR adapter.
 *
 * These types represent the subset of the Highcharts API needed for data
 * extraction and visual synchronization. Users provide the actual Highcharts
 * library; MAIDR does not depend on it directly.
 */

import type { MaidrTraceDeclaration } from '../../type/declaration';

/**
 * Options for customizing the {@link highchartsToMaidr} adapter output.
 */
export interface HighchartsAdapterOptions {
  /** Override the generated chart ID. Defaults to `highcharts-{n}`. */
  id?: string;
  /** Override the chart title. Defaults to `chart.title.textStr`. */
  title?: string;
  /** Convert only specific series by index. Default: all visible series. */
  seriesIndices?: number[];
  /**
   * What a dumbbell chart's two ends are called — "1990" and "2020",
   * "before" and "after".
   *
   * Supplied here because Highcharts names them nowhere: a dumbbell series
   * declares a `low` and a `high` and nothing that says what either one is,
   * so the names a legend gives a sighted reader have no field to be read
   * from. Omitted, MAIDR announces them as "start" and "end", which says
   * which dot the cursor is on but not which year it is.
   */
  dumbbellLabels?: {
    /** What the `low` end is called. */
    start?: string;
    /** What the `high` end is called. */
    end?: string;
  };
  /**
   * Whether the chart's line series carry **ranks** rather than values — a
   * bump chart.
   *
   * Highcharts has no bump series: the chart is ordinary `line` series over a
   * reversed axis, so the adapter otherwise decides from the data, and only
   * for a table that is a rank permutation at every period on a reversed axis
   * (see `readsAsBump`). Set it to force that reading on a chart the
   * heuristic declines, or to `false` to suppress it on one it accepts.
   */
  bump?: boolean;
  /**
   * Reads the chart's `scatter` series as a volcano or Manhattan plot.
   *
   * Declared here because Highcharts ships neither series: both are drawn as
   * an ordinary scatter with a plot line across it, and nothing in the chart
   * object distinguishes one from a scatter of two variables. Without this
   * the points are read as a scatter — accurate, but a per-point walk of
   * tens of thousands of points rather than the threshold reading the chart
   * was drawn for.
   */
  significancePlot?: {
    /**
     * Which of the two it is: `volcano` puts effect size against
     * significance, `manhattan` genomic position against it.
     */
    type: 'volcano' | 'manhattan';
    /**
     * Which series to read this way, by Highcharts series index. Defaults to
     * every scatter series, which is what a Manhattan needs — one series per
     * chromosome, all of them one cloud.
     */
    seriesIndices?: number[];
    /**
     * The significance cutoff on the y axis. Defaults to the first numeric
     * `yAxis.plotLines` value, which is the line the chart already draws.
     */
    significance?: number;
    /**
     * Which side of the cutoff is the significant one. MAIDR reads `above`
     * when nothing is declared, which suits the transformed axes these charts
     * usually carry; a **raw p axis runs the other way** and must say so.
     */
    significanceDirection?: 'above' | 'below';
    /**
     * The effect-size cutoff, applied to the magnitude of x. On a `volcano`
     * it defaults to the first non-zero numeric `xAxis.plotLines` value. A
     * `manhattan` has no default: its x is genomic position, so the plot
     * lines across it are chromosome dividers rather than a cutoff.
     */
    effect?: number;
  };
}

/**
 * Options for customizing the {@link highchartsGridToMaidr} adapter output.
 */
export interface HighchartsGridOptions {
  /** Override the generated figure ID. Defaults to `highcharts-grid-{n}`. */
  id?: string;
  /** Figure-level title announced for the whole grid. */
  title?: string;
  /** Figure-level subtitle. */
  subtitle?: string;
  /** Figure-level caption. */
  caption?: string;
  /**
   * Chunks a flat chart list into a grid. Ignored when a 2D chart array is
   * passed (2D input maps 1:1 to the subplot grid). When omitted, a flat
   * list becomes a single row.
   */
  layout?: {
    /** Number of grid rows (columns are derived when only rows is set). */
    rows?: number;
    /** Number of charts per row. Takes precedence over `rows`. */
    columns?: number;
  };
}

/**
 * Represents a Highcharts chart instance.
 * Passed to {@link highchartsToMaidr} to generate MAIDR-compatible data.
 */
export interface HighchartsChart {
  series: HighchartsSeries[];
  xAxis: HighchartsAxis[];
  yAxis: HighchartsAxis[];
  title: { textStr?: string };
  subtitle?: { textStr?: string };
  caption?: { textStr?: string };
  /** The `.highcharts-container` element created by Highcharts. */
  container: HTMLElement;
  /** The user-provided render target element. */
  renderTo: HTMLElement;
  options: {
    chart?: {
      type?: string;
      inverted?: boolean;
      /**
       * Draws the cartesian plane wrapped around a circle — a radar, a spider
       * chart, or a wind rose. The series keep calling themselves `line` and
       * `column`, so this flag is the only thing that says which chart was
       * drawn.
       */
      polar?: boolean;
      /**
       * Draws one axis per variable side by side, with one series per
       * observation. Like `polar`, the series are still `line` series, so the
       * flag is what distinguishes the chart.
       */
      parallelCoordinates?: boolean;
    };
    /**
     * The legend, for the title drawn over it: what the chart calls the
     * thing its series are categories of.
     */
    legend?: { title?: { text?: string } };
    plotOptions?: {
      series?: { stacking?: string };
      column?: { stacking?: string };
      bar?: { stacking?: string };
      area?: { stacking?: string };
      areaspline?: { stacking?: string };
    };
  };
  tooltip?: {
    refresh: (point: HighchartsPoint | HighchartsPoint[]) => void;
    hide: () => void;
  };
  /**
   * The time settings the chart draws its dates with. Highcharts 12 and later
   * resolve the zone onto `timezone`, leaving it undefined for the browser's
   * own; earlier versions say whether it is UTC with `useUTC`. Both default
   * to UTC.
   */
  time?: {
    timezone?: string;
    useUTC?: boolean;
    /**
     * Before Highcharts 12: a fixed offset the chart draws its dates at, in
     * minutes behind UTC, as `Date#getTimezoneOffset` counts them.
     */
    timezoneOffset?: number;
    /** Before Highcharts 12: where a named `timezone` is kept. */
    options?: { timezone?: string };
  };
  /**
   * The Highmaps view (v10+) — the thing that knows the projection a map is
   * drawn through, and the only way back from where a shape sits to where it
   * is on the globe.
   */
  mapView?: {
    /**
     * Turns a position in the map's projected units into degrees.
     *
     * Returns nothing on a map with no geographic projection, which is the
     * answer MAIDR wants there: a pre-projected map's units are not degrees
     * and must not be announced as though they were.
     */
    projectedUnitsToLonLat?: (point: { x: number; y: number }) => MapLonLat | undefined;
  };
}

/**
 * A longitude and latitude in degrees.
 *
 * Both shapes are accepted because the pair is the one thing MAIDR needs off
 * the map view, and it is not worth losing every centroid on a Highcharts
 * release that spells the return value the other way.
 */
export type MapLonLat = [number, number] | { lon?: number; lat?: number };

/**
 * Represents a single data series within a Highcharts chart.
 */
/**
 * One node of a node-and-link series.
 *
 * A sankey, a dependency wheel and an organization chart all declare their
 * data as links and let Highcharts build the nodes from them, so the nodes
 * are a *resolved* structure rather than a declared one: `series.nodes` is
 * what the chart drew, and it is the only place a node's own options and its
 * drawn element can be reached.
 *
 * Only the organization converter reads this today. A sankey's payload is
 * its links, so nothing there needs the node objects.
 */
export interface HighchartsNode {
  /**
   * The identifier the links name this node by.
   *
   * Numeric as well as textual, because a chart may declare its links as
   * `[[1, 2], [1, 3]]` and Highcharts builds the nodes from whatever it is
   * given -- measured, such a chart draws the tree correctly. Readers key on
   * `String(id)` so both spellings resolve.
   */
  id: string | number;
  /** Display name, which Highcharts falls back to `id` for. */
  name?: string;
  /** The links whose `to` is this node — its parents, in an org chart. */
  linksTo?: HighchartsPoint[];
  /** The links whose `from` is this node — its children. */
  linksFrom?: HighchartsPoint[];
  /** The rendered box, which the per-node selectors are stamped onto. */
  graphic?: { element: SVGElement };
  options?: {
    /**
     * The second line an organization box draws, under the name — a job
     * title. Highcharts names it `title`, and it is a node option rather
     * than a point one, which is why it is reached through here.
     */
    title?: string;
  };
}

export interface HighchartsSeries {
  type: string;
  name: string;
  data: HighchartsPoint[];
  /**
   * The SVG group the series draws its marks into. A line draws its path
   * here, and MAIDR draws the dot for a line's point beside it.
   */
  group?: { element: SVGElement };
  /**
   * The nodes of a node-and-link series, resolved by Highcharts from the
   * links. Absent on every other series type.
   */
  nodes?: HighchartsNode[];
  xAxis: HighchartsAxis;
  yAxis: HighchartsAxis;
  /**
   * The chart the series is drawn in, which says the time zone a `datetime`
   * axis draws its dates in.
   */
  chart?: HighchartsChart;
  /**
   * The colour axis a heatmap or a map shades its cells by, when the chart
   * has one. Its title, when drawn, names what the colours measure.
   */
  colorAxis?: HighchartsAxis;
  index: number;
  visible: boolean;
  /**
   * The series this one is drawn against, resolved by Highcharts from
   * `options.linkedTo` before it renders. An error bar's estimate lives here:
   * the whip carries only the interval.
   */
  linkedParent?: HighchartsSeries;
  options: {
    type?: string;
    /** Identifier another series' `linkedTo` can name. */
    id?: string;
    /**
     * Binds this series to another one, either by its `id` or as `':previous'`.
     * Highcharts resolves it into {@link HighchartsSeries.linkedParent}.
     */
    linkedTo?: string;
    stacking?: string;
    /**
     * Where a line series' staircase rises, when it draws one. Highcharts
     * resolves `plotOptions` into here, so this is set however the chart
     * asked for it. Legacy `true` means `'left'`.
     */
    step?: 'left' | 'center' | 'right' | boolean;
    /**
     * The shape a tilemap draws its tiles with — `hexagon` (the default),
     * `diamond`, `circle` or `square`. The first three stagger alternate
     * columns; a square tilemap is an aligned grid.
     */
    tileShape?: string;
    /**
     * Where a pie's first slice begins, in degrees clockwise from 12 o'clock
     * (Highcharts' own convention, and the grammar's). Resolved here from
     * `plotOptions.pie` however the chart asked for it; 0 when unset.
     */
    startAngle?: number;
    /** Set by Highcharts on internal series (e.g. the Highstock navigator). */
    isInternal?: boolean;
    /**
     * Whether a gap is drawn and can be hovered. A `timeline` with it set
     * draws an event declared `y: null` like any other, marker and box.
     */
    nullInteraction?: boolean;
    /** User- or Highcharts-assigned class name (e.g. `highcharts-navigator-series`). */
    className?: string;
    /**
     * Highcharts' reserved subspace — documented as "a reserved subspace to
     * store options and values for customized functionality". MAIDR reads only
     * the `maidr` key of it, and leaves everything else alone.
     *
     * This is where a chart says what a series *means* when the drawing cannot:
     * nothing about a stepped `line` series says it is a survival curve, and
     * nothing about a `scatter` on an inverted category axis says its rows are
     * studies in a meta-analysis. See {@link MaidrTraceDeclaration}.
     */
    custom?: { maidr?: MaidrTraceDeclaration };
  };
}

/**
 * Represents an individual data point within a Highcharts series.
 */
export interface HighchartsPoint {
  x: number;
  y: number | null;
  category?: string;
  name?: string;
  /**
   * The second line of a `timeline` event's box.
   *
   * A timeline draws two strings per event — `name` on the first line and
   * this on the second — and on the ordinary timeline, whose x axis is
   * hidden and whose `x` is a bare index, this is the only place the date
   * appears. Highcharts uses the same key for a series-level label elsewhere;
   * only the timeline converter reads it.
   */
  label?: string;
  /**
   * The far end of an interval — a gantt task's finish, an xrange bar's right
   * edge. Highcharts aliases a gantt point's `end` onto it, so both series
   * read the same way.
   */
  x2?: number;
  /**
   * A bubble's size, as the third quantity the marker's area encodes.
   *
   * Highcharts names it `z` and so does `ScatterPoint`, which reads it through
   * `zIntensityFor()` -- so a bubble's size is a measurement to be announced
   * and sonified rather than a drawing parameter (#1138).
   */
  z?: number;
  /**
   * A map marker's own position, in degrees east and degrees north.
   *
   * `mappoint` and `mapbubble` place their markers from these rather than by
   * joining to a map feature, so they are filled exactly where `properties`
   * and `bounds` -- the two places a `map` region's centroid comes from --
   * are both empty. Measured on Highcharts 13.0.1, a `mappoint` declared
   * `{name, lat, lon}` carries `lat`/`lon` on the point and no `y` at all.
   */
  lat?: number;
  /** See {@link HighchartsPoint.lat}. */
  lon?: number;
  /**
   * A flag's headline, drawn inside the marker Highcharts pins to the axis.
   *
   * A `flags` point carries this and `text` and no magnitude: measured, its
   * `y` is absent on a flag placed against a base series and present on the
   * next one, because it is where the marker was *put* rather than anything
   * the chart measured.
   */
  title?: string;
  /** A flag's body, drawn in its tooltip. See {@link HighchartsPoint.title}. */
  text?: string;
  /** Boxplot / candlestick high value, error bar upper bound, dumbbell high. */
  high?: number;
  /** Boxplot / candlestick low value, error bar lower bound, dumbbell low. */
  low?: number;
  /** Boxplot first quartile. */
  q1?: number;
  /** Boxplot third quartile. */
  q3?: number;
  /** Boxplot median. */
  median?: number;
  /** Candlestick open value. */
  open?: number;
  /** Candlestick close value. */
  close?: number;
  /** Percentage of total when stacking is 'percent'. */
  percentage?: number;
  /**
   * Magnitude for the series that declare `pointArrayMap: ['weight']` rather
   * than a `y` — a word cloud term's weight, and a sankey / dependency wheel /
   * arc diagram link's flow.
   */
  weight?: number;
  /** Sankey-family and network link source node id. */
  from?: string | number;
  /** Sankey-family and network link target node id. */
  to?: string | number;
  /** Treemap / sunburst node id, referenced by a child's `parent`. */
  id?: string;
  /** Treemap / sunburst id of this node's parent, empty at the top level. */
  parent?: string;
  /**
   * Treemap / sunburst magnitude, and a heatmap or tilemap cell's colour
   * value. Those series declare `value` in their `pointArrayMap`, so the
   * number is here rather than in `y` — on a tilemap `y` is the lattice row.
   */
  value?: number;
  /** A Venn or Euler region's sets: one name for a set, several for an overlap. */
  sets?: (string | number)[];
  /** The marker a bullet chart draws beside its bar. */
  target?: number;
  /** Waterfall step that restates the total of every step so far. */
  isSum?: boolean;
  /** Waterfall step that restates the total since the previous subtotal. */
  isIntermediateSum?: boolean;
  options?: Record<string, unknown>;
  /**
   * The map feature's own properties, copied off the GeoJSON / TopoJSON
   * geometry the point was joined to. Some map collections carry a centroid
   * here as `hc-middle-lon` / `hc-middle-lat`, in degrees.
   */
  properties?: Record<string, unknown>;
  /**
   * A map point's extent in the map view's **projected** units, set while the
   * series projects its geometry. `midX`/`midY` are the anchor Highcharts
   * places the shape's label at, which is the nearest thing a map series has
   * to a centroid.
   */
  bounds?: {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    midX?: number;
    midY?: number;
  };
  /** Reference to the SVG element for this point (may be undefined if not rendered). */
  graphic?: { element: SVGElement };
  /**
   * Whether Highcharts reads the point as a gap. A `timeline` sets it on an
   * event declared with `y: null` and draws nothing for that event, while its
   * `y` still reads 1, the value the series puts on every event.
   */
  isNull?: boolean;
  /** False for a point declared `visible: false`, which a `timeline` draws nothing for. */
  visible?: boolean;
  /**
   * Where the point is drawn, in the coordinates of its series' group: the
   * vertex a line passes through at this point.
   */
  plotX?: number;
  /** See {@link HighchartsPoint.plotX}. */
  plotY?: number;
  series: HighchartsSeries;
  index: number;
  setState?: (state: string) => void;
  /**
   * Set once Highcharts has destroyed the point, as a redraw does to the
   * points it replaces: it deletes the point's own properties, `series` among
   * them, and `setState`, which stays on the prototype, then throws.
   */
  destroyed?: boolean;
}

/**
 * One category of an axis under the grouped-categories plugin, which replaces
 * the strings of `axis.categories` with these.
 */
export interface HighchartsGroupedCategory {
  /** The category's own label. */
  name: string;
  /** The group it is drawn under, when it is in one. */
  parent?: HighchartsGroupedCategory;
}

/**
 * Represents an axis in a Highcharts chart.
 */
export interface HighchartsAxis {
  categories?: string[];
  /**
   * The other place Highcharts keeps a category axis' labels.
   *
   * An axis declared `categories: [...]` fills `categories` and leaves this
   * empty. An axis declared `type: 'category'` -- the spelling Highcharts'
   * own documentation uses for a chart of named tuples -- does the reverse:
   * it collects the point names here and leaves `categories` an **empty
   * array**, which is truthy and indexes to `undefined` (#1146).
   *
   * Read through `declaredCategories()` rather than directly, so that
   * "what does the axis call slot 2" has one answer.
   */
  names?: string[];
  getExtremes: () => { min: number; max: number };
  isDatetimeAxis?: boolean;
  /**
   * Whether the axis runs the other way — the resolved value, which
   * Highcharts copies from `options.reversed` and also sets by itself on an
   * inverted chart's x axis.
   */
  reversed?: boolean;
  /** Rendered distance from the chart top in px (present after render). */
  top?: number;
  /** Rendered distance from the chart left in px (present after render). */
  left?: number;
  /** Rendered axis height in px (present after render). */
  height?: number;
  /** Rendered axis width in px (present after render). */
  width?: number;
  options: {
    title?: { text?: string };
    type?: string;
    /**
     * False on an axis the chart does not draw — a timeline's, usually. Its
     * title is then drawn nowhere, though Highcharts still fills one in.
     */
    visible?: boolean;
    /** Declares {@link HighchartsAxis.reversed}; read as its fallback. */
    reversed?: boolean;
    /**
     * Whether the first series of a stack is drawn at the top of it rather
     * than at its base. Highcharts defaults it to true on a y axis, so a
     * stacked chart that never mentions it draws its first series on top.
     */
    reversedStacks?: boolean;
    /**
     * Reference lines drawn across the plot — the significance cutoff of a
     * volcano or Manhattan plot, which is the only place either chart states
     * where its threshold is.
     */
    plotLines?: { value?: number }[];
    /**
     * Qualitative bands drawn behind the axis — the shaded zones of a gauge
     * or a bullet chart. Highcharts names one only in styled mode (via
     * `className`) or through a `label`, so both are read.
     */
    plotBands?: {
      from?: number;
      to?: number;
      label?: { text?: string };
      className?: string;
    }[];
  };
}
