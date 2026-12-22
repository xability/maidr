/**
 * Shared Plotly.js internal types used across adapter modules.
 */

/** Plotly graph-div element with internal properties. */
export interface PlotlyGraphDiv extends HTMLElement {
  data?: PlotlyTrace[];
  layout?: PlotlyLayout;
  _fullData?: PlotlyTrace[];
  _fullLayout?: PlotlyFullLayout;
  calcdata?: PlotlyCalcData[][];
  /**
   * What plotly is still waiting for to finish drawing the chart, such as a
   * map's outlines fetched over the network; emptied once they settle.
   */
  _promises?: Promise<unknown>[];
  /**
   * Plotly's own emitter, which it hangs on the graph div when it first
   * draws into it and takes off again in `Plotly.purge`. Its events are not
   * DOM events.
   */
  on?: (event: string, listener: () => void) => unknown;
  /** Takes a listener off plotly's emitter; gone after `Plotly.purge`. */
  removeListener?: (event: string, listener: () => void) => unknown;
}

export interface PlotlyTrace {
  type?: string;
  mode?: string;
  name?: string;
  /**
   * The trace as the page wrote it, which plotly keeps on each trace of
   * `_fullData`. A name plotly gave an unnamed trace itself ("trace 0") is
   * not on it.
   */
  _input?: { name?: unknown };
  /**
   * Whether the legend lists the trace, as plotly resolved it on `_fullData`:
   * true unless the page or the trace type says otherwise.
   */
  showlegend?: boolean;
  uid?: string;
  visible?: boolean | 'legendonly';
  /**
   * Marker styling. `color` and `size` are data when they are an array of one
   * number per point: the value a colour scale shades the marker by, and the
   * value a bubble's area is drawn from. A single value, or an array of
   * colour names, is styling. `coloraxis` names the layout's shared colour
   * axis, whose colour bar then titles the colour in place of the trace's own.
   */
  marker?: {
    color?: unknown;
    size?: unknown;
    coloraxis?: string;
    colorbar?: { title?: { text?: string } | string };
  };
  /** Where the trace is listed in the legend; lower first, 1000 by default. */
  legendrank?: number;
  /**
   * What the hover label says. Plotly Express writes each column it drew
   * from here, as `name=%{attribute}`.
   */
  hovertemplate?: string | string[];
  /**
   * Line styling. `shape` is how plotly joins consecutive samples: `linear`
   * and `spline` interpolate, while `hv`, `vh`, `hvh` and `vhv` draw a
   * piecewise-constant staircase.
   */
  line?: { shape?: string; dash?: string };
  /**
   * What the trace fills towards: `tozeroy`, `tonexty`, `toself`, … Plotly
   * resolves an unfilled trace to the string `'none'` rather than dropping
   * the attribute, so a filled trace is any other non-empty value.
   */
  fill?: string;
  /**
   * The trace a `tonexty` fill reaches, as plotly links it on the resolved
   * trace: the previous scatter trace of the same subplot. Measured on
   * plotly.js 2.35.2, the fill between the two is drawn as the `path.js-fill`
   * in that previous trace's group.
   */
  _prevtrace?: { index?: number };
  /**
   * The stack this trace belongs to. Plotly stacks scatter traces that name
   * the same group, drawing them as an area chart whose bands sit on one
   * another; an empty or absent value means the trace stands alone.
   */
  stackgroup?: string;
  /**
   * How a stack group is rescaled: `percent` makes each column sum to 100,
   * `fraction` to 1. Empty or absent leaves the bands at their own totals.
   */
  groupnorm?: string;
  x?: (number | string)[];
  y?: (number | string)[];
  /**
   * A heatmap's grid of magnitudes — and a choropleth's flat column of them,
   * which is the same attribute carrying one value per region rather than one
   * per cell.
   *
   * A grid cell may be `null`: that is how plotly's own documentation writes a
   * hole in a field, and the readers here treat any non-number as one.
   */
  z?: (number | null)[][] | (number | string)[];
  xaxis?: string;
  yaxis?: string;
  orientation?: 'v' | 'h';
  /**
   * Value-axis offset every bar-like size is measured from. An ARRAY floats
   * each bar from its own offset, which is how a schedule is drawn: the bar
   * starts at `base[i]` and runs for the duration in `x[i]`.
   */
  base?: number | (number | string)[];
  /**
   * Text drawn at, or associated with, each point. A word cloud is a scatter
   * whose terms live here, and a choropleth names its regions here when the
   * locations themselves are codes.
   */
  text?: (number | string)[] | string;
  /** Hover-only text. Plotly.py's `hover_name` resolves to this. */
  hovertext?: (number | string)[] | string;
  /** A trace can be excluded from hover and clicks with `skip`. */
  hoverinfo?: string | string[];
  /**
   * Glyph styling for the text marks. An ARRAY of sizes is what makes a text
   * scatter a word cloud: the size is per term rather than per trace.
   */
  textfont?: { size?: number | number[] };
  /** Author-supplied values carried through to hover templates and events. */
  customdata?: unknown[];
  /**
   * Plotly's own arbitrary-metadata attribute, and the slot a co-located
   * `maidr` declaration rides in — `trace.meta.maidr`. Typed `unknown`
   * because it is very often a plain string that has nothing to do with
   * MAIDR; {@link readDeclarationSlot} narrows it.
   */
  meta?: unknown;
  /**
   * How wide each bar is drawn, in position-axis units. Ordinary bar styling
   * — which is exactly why a non-uniform array is NOT read as a marimekko on
   * its own. It becomes data only once a trace declares `type: 'mosaic'`.
   */
  width?: number | number[];
  // Waterfall-specific
  /**
   * What each step does to the running total: `relative` contributes,
   * `total` restates it, `absolute` resets it. Parallel to the position
   * array, and `relative` where it says nothing.
   */
  measure?: string[];
  // Error bars, which any scatter or bar trace may carry
  error_x?: PlotlyErrorBar;
  error_y?: PlotlyErrorBar;
  // Box-specific
  q1?: number[];
  median?: number[];
  q3?: number[];
  lowerfence?: number[];
  upperfence?: number[];
  mean?: number[];
  // Violin-specific
  /**
   * Which half of each violin is drawn. `positive` is plotly's own ridgeline
   * recipe: the curves are halved so they can overlap without hiding one
   * another.
   */
  side?: 'both' | 'positive' | 'negative';
  /** Inner box overlay. Plotly draws `path.box` only when `visible` is true. */
  box?: { visible?: boolean };
  /** Mean line overlay drawn across the violin. */
  meanline?: { visible?: boolean };
  // Candlestick-specific
  open?: number[];
  high?: number[];
  low?: number[];
  close?: number[];
  // Smoothed density grids (heatmap and histogram2d).
  zsmooth?: 'fast' | 'best' | false;
  showscale?: boolean;
  // Histogram-specific
  xbins?: { start?: number; end?: number; size?: number };
  /**
   * Bin bounds for a histogram binned up the y axis. Plotly puts the samples
   * on `y` and the counts on `x` for `orientation: 'h'`, and the bin size
   * moves to `ybins` with them.
   */
  ybins?: { start?: number; end?: number; size?: number };
  /**
   * How a histogram reduces the samples that fall in a bin. Plotly's default
   * is `'count'`, which is why a 2D histogram's cells are counts unless the
   * trace says otherwise.
   */
  histfunc?: 'count' | 'sum' | 'avg' | 'min' | 'max';
  /** How Plotly normalizes each bin after applying histfunc. */
  histnorm?: '' | 'percent' | 'probability' | 'density' | 'probability density';
  // Pie-specific, and shared with the hierarchy traces below, which name and
  // size their sectors through the same two arrays.
  /** Slice labels, in the order the trace was authored. */
  labels?: (number | string)[];
  /** Slice magnitudes, parallel to {@link labels}. */
  values?: (number | string)[];
  // Hierarchy traces (sunburst, icicle, treemap)
  /**
   * Each sector's parent, parallel to {@link labels}. An empty string means
   * the sector sits at the root. Plotly matches these against `ids` when a
   * trace has them and against `labels` otherwise.
   */
  parents?: (number | string)[];
  /** Sector ids, for a hierarchy whose labels repeat. Parallel to {@link labels}. */
  ids?: (number | string)[];
  /** How many levels below the entry point are drawn; `-1` for all of them. */
  maxdepth?: number;
  /** The sector the layout is entered at, drawing that subtree alone. */
  level?: number | string;
  // Sankey-specific
  /** The nodes the flows run between. */
  node?: { label?: (number | string)[]; groups?: number[][]; x?: number[] };
  /**
   * The flows themselves, held as three parallel arrays. `source` and
   * `target` are INDICES into {@link node}'s labels rather than the names a
   * MAIDR flow carries.
   */
  link?: {
    source?: number[];
    target?: number[];
    value?: number[];
    color?: string | string[];
    customdata?: unknown[];
    hovertemplate?: string | string[];
  };
  // Indicator-specific (gauge and bullet charts)
  /** The measure a gauge draws. */
  value?: number;
  /** What the measure is called. Only the indicator traces carry one. */
  title?: { text?: string } | string;
  /** The dial. Present only when `mode` includes `gauge`. */
  gauge?: PlotlyGauge;
  /** The comparison an indicator draws its delta against. */
  delta?: { reference?: number };
  // Polar-specific (scatterpolar, barpolar)
  /**
   * Which polar subplot the trace is drawn on (`polar`, `polar2`, …). Polar
   * traces carry this instead of an `xaxis`/`yaxis` pair.
   */
  subplot?: string;
  /** Radial coordinates — the magnitude on each spoke. */
  r?: (number | string)[];
  /** Angular coordinates — which spoke each value sits on. */
  theta?: (number | string)[];
  // Geographic traces
  /** A scattergeo point or route vertex, in degrees. */
  lon?: (number | null)[];
  lat?: (number | null)[];
  /**
   * Which geo subplot the trace is drawn on (`geo`, `geo2`, …). A choropleth
   * carries this instead of an `xaxis`/`yaxis` pair.
   */
  geo?: string;
  /**
   * The regions shaded, named the way `locationmode` addresses them — an ISO
   * code, a state name, a GeoJSON feature id. Parallel to the values in `z`.
   */
  locations?: (number | string)[];
  // Parallel-coordinates-specific
  /**
   * One entry per axis, each carrying the whole column of observations.
   * Plotly stores the transpose of the row-per-observation grid MAIDR reads.
   */
  dimensions?: PlotlyDimension[];
  /**
   * Whether plotly reorders the slices largest-first before drawing them.
   * Defaults to true, so the authored order is NOT the drawn order unless a
   * trace turns this off.
   */
  sort?: boolean;
  /**
   * The way round the dial a pie's slices follow one another. Plotly's
   * default is `'counterclockwise'`, the opposite of the walk MAIDR takes.
   */
  direction?: 'clockwise' | 'counterclockwise';
  /**
   * Where a pie's first slice begins, in degrees clockwise from 12 o'clock;
   * plotly's default is 0, the top.
   */
  rotation?: number;
  /**
   * Fraction of the paper the trace occupies, `[start, end]` in [0, 1] on each
   * side. A pie is positioned by this rather than by axes, so it is the only
   * thing that says where one sits relative to its siblings.
   */
  domain?: { x?: [number, number]; y?: [number, number] };
  // Heatmap colorbar
  colorbar?: { title?: { text?: string } | string };
  // Contour-specific
  /** The iso-value curves the trace draws. */
  contours?: PlotlyContours;
}

/**
 * The levels a contour trace draws its curves at.
 *
 * Plotly resolves all three during calc — `setContours` fills them in even
 * when the author left `autocontour` on — so a drawn chart states its own
 * levels and nothing has to be guessed from the grid.
 */
export interface PlotlyContours {
  /** The lowest level drawn. */
  start?: number;
  /** The highest level drawn; the walk stops at or before it. */
  end?: number;
  /** The value between one level and the next. */
  size?: number;
  /**
   * `levels` for the ordinary reading, `constraint` for the region-shading
   * one — which draws a boundary rather than a family of iso-curves, so its
   * `start`/`end` are the ends of an interval and not a level ladder.
   */
  type?: 'levels' | 'constraint';
  /**
   * Whether the curves themselves are stroked, default `true`.
   *
   * It decides whether the elements a contour is highlighted through exist at
   * all: `createLines` binds the level groups to no data when this is off, and
   * a labels-only trace has the group removed again once the labels are
   * placed. A fill-only contour is drawn entirely out of `g.contourfill`
   * paths, one per level with no per-curve element.
   */
  showlines?: boolean;
}

/**
 * The dial an indicator trace draws, as plotly resolves it.
 *
 * Only present when the trace's `mode` includes `gauge`; a `number`-only
 * indicator is a text tile with no dial and no container here.
 */
export interface PlotlyGauge {
  /** `angular` (the default dial) or `bullet` (a horizontal bar). */
  shape?: 'angular' | 'bullet';
  /** The dial's ends, on `axis.range`. */
  axis?: { range?: [number, number] };
  /**
   * The coloured arcs behind the bar. Plotly resolves `range` and `color` for
   * every step; `name` only when the author wrote one.
   */
  steps?: { range?: [number, number]; name?: string }[];
  /**
   * The target line. Plotly resolves `value` to the boolean `false` when the
   * author set none, which is why it is not simply coerced to a number.
   */
  threshold?: { value?: number | false };
}

/**
 * One series of a polar layer, together with where its trace sits among the
 * subplot's traces of that kind — which is what a selector counts by.
 */
export interface PolarSeries {
  trace: PlotlyTrace;
  position: number;
}

/** One axis of a parallel-coordinates trace, with its whole column of values. */
export interface PlotlyDimension {
  label?: string;
  values?: (number | string)[];
  /** False for an axis the author hid, which plotly then does not draw. */
  visible?: boolean;
}

/**
 * One node of a drawn sankey, as its calcdata holds it.
 *
 * `pointNumber` is the node's index in the trace's own `node.label` array;
 * `label` is the name plotly resolved for it.
 */
export interface PlotlySankeyNode {
  pointNumber?: number;
  label?: number | string;
}

/**
 * One flow of a drawn sankey.
 *
 * The ends start out as indices, exactly as the trace authored them, and the
 * layout pass REPLACES them with the node objects themselves — so a link read
 * off a rendered chart carries objects and one read before layout carries
 * numbers. Both are admitted here because both are reachable.
 */
export interface PlotlySankeyLink {
  /** Index of the ribbon in the authored link arrays, before filtering. */
  pointNumber?: number;
  source?: number | PlotlySankeyNode;
  target?: number | PlotlySankeyNode;
  value?: number;
}

/**
 * One node of the tree a hierarchy trace was drawn from, as plotly's calc
 * leaves it on the first calcdata entry.
 *
 * `data.data` is the calc entry for the sector — the double hop is d3's: the
 * hierarchy wraps the stratified node, which wraps what plotly computed.
 */
export interface PlotlyHierarchyNode {
  children?: PlotlyHierarchyNode[];
  parent?: PlotlyHierarchyNode | null;
  /** The magnitude d3 resolved, which is the one the sector was drawn at. */
  value?: number;
  data?: { data?: PlotlySector };
}

/** What plotly computed for one sector of a hierarchy trace. */
export interface PlotlySector {
  /** Index into the trace's own arrays; absent on a root plotly synthesised. */
  i?: number;
  label?: string;
  /** Set on the stand-in root plotly adds when several sectors claim the top. */
  hasMultipleRoots?: boolean;
}

/**
 * The interval drawn around each sample on one axis.
 *
 * Plotly resolves `visible` for every trace that could carry error bars, so a
 * trace without them has `visible: false` rather than no container at all —
 * which is what makes the flag the reliable test. The magnitudes below are
 * what `type` selects between; plotly turns them into absolute bounds during
 * calc, and they are only read here when it has not.
 */
export interface PlotlyErrorBar {
  visible?: boolean;
  type?: 'data' | 'percent' | 'constant' | 'sqrt';
  /** False when the two sides are given separately. */
  symmetric?: boolean;
  /** Per-sample magnitudes, for `type: 'data'`. */
  array?: number[];
  /** Per-sample magnitudes below the estimate, when not symmetric. */
  arrayminus?: number[];
  /** Single magnitude, for `percent` and `constant`. */
  value?: number;
  /** Single magnitude below the estimate, when not symmetric. */
  valueminus?: number;
}

export interface PlotlyLayout {
  title?: { text?: string } | string;
  xaxis?: PlotlyAxis;
  yaxis?: PlotlyAxis;
  grid?: {
    rows?: number;
    columns?: number;
    pattern?: string;
    roworder?: string;
  };
  annotations?: PlotlyAnnotation[];
  [key: string]: unknown;
}

/**
 * A layout annotation. plotly.py (Plotly Express facets, `make_subplots`
 * row/column/subplot titles) emits facet labels (e.g. "sex=Male") as
 * annotations with `xref: 'paper'` / `yref: 'paper'` positioned via paper
 * coordinates; hand-authored charts may instead use axis-domain references
 * such as `'x2 domain'`. Both shapes are recognised by the extractor.
 */
export interface PlotlyAnnotation {
  visible?: boolean;
  text?: string;
  xref?: string;
  yref?: string;
  x?: number | string;
  y?: number | string;
  showarrow?: boolean;
  textangle?: number | string;
}

export interface PlotlyFullLayout extends PlotlyLayout {
  /**
   * Whether the legend is drawn, as plotly resolved it: the page's own
   * setting, or on by itself for a figure of two legend traces or more.
   */
  showlegend?: boolean;
  barmode?: string;
  barnorm?: string;
  /**
   * The placeholder titles Plotly resolves an *absent* title to. Plotly's own
   * title renderer compares against this container to decide that a title is
   * a placeholder, and only draws it in editable mode.
   */
  _dfltTitle?: PlotlyDfltTitle;
  [key: string]: unknown;
}

/**
 * Plotly's placeholder title strings, one per title slot. Populated by
 * plotly.js through its localisation dictionary, so the values are translated
 * on a chart configured with a non-English locale.
 *
 * The slots below are the ones plotly.js 3.1.1 fills. The index signature
 * carries the rest: a version that adds a slot should have it recognised as a
 * placeholder rather than announced, and without it `Object.entries` widens
 * each value to `any`.
 */
export interface PlotlyDfltTitle {
  plot?: string;
  subtitle?: string;
  x?: string;
  y?: string;
  colorbar?: string;
  annotation?: string;
  [key: string]: string | undefined;
}

export interface PlotlyAxis {
  showticklabels?: boolean;
  title?: { text?: string } | string;
  range?: [number, number];
  dtick?: number | string;
  tick0?: number | string;
  tickmode?: 'auto' | 'linear' | 'array';
  tickvals?: number[];
  /**
   * The label drawn at each of {@link PlotlyAxis.tickvals}. A marimekko names
   * its columns here: its bars sit at precomputed cumulative positions, so
   * the tick text is the only place the category names survive.
   */
  ticktext?: (number | string)[];
  type?: string;
  categories?: string[];
  /** Fraction of the plot area this axis spans: `[start, end]` in [0, 1]. */
  domain?: [number, number];
  /** The axis this one is anchored to (e.g. `'y2'`). */
  anchor?: string;
  /** Axis id whose range this axis mirrors (facet-style shared axes). */
  matches?: string;
  /** Computed pixel offset of the axis within the SVG (plotly internal). */
  _offset?: number;
  /** Computed pixel length of the axis within the SVG (plotly internal). */
  _length?: number;
  /**
   * Category labels in axis order, indexed by a categorical coordinate. A
   * `multicategory` axis lists `[outer, inner]` pairs instead.
   */
  _categories?: (number | string | [outer: number | string, inner: number | string])[];
  /**
   * Converts a data coordinate to a pixel position within the plot area
   * (plotly internal, available once the chart has been drawn).
   */
  c2p?: (value: number) => number;
}

export interface PlotlyCalcData {
  /**
   * One sample's position — and, on the 2d-map traces whose calc entry holds
   * the whole grid rather than one point, the ARRAY of coordinates that grid
   * is indexed by. A contour's `x` is its columns' coordinates in data units,
   * already trimmed to the grid plotly drew.
   */
  x?: number | number[];
  y?: number | number[];
  p?: number | string; // position (bar, box)
  s?: number; // size/value (bar); running total after the step (waterfall)
  s0?: number;
  s1?: number;
  /**
   * Index into the trace's own arrays, and `null` for a sample plotly
   * inserted rather than the author writing it — the positions a stacked
   * scatter borrows from the other traces in its stack.
   */
  i?: number | null;
  // Stacked scatter (area)
  /** This band's own size after `groupnorm` rescaled the stack. */
  sNorm?: number;
  // Waterfall calc data
  /** The step's authored contribution, before it was accumulated. */
  rawS?: number;
  /** Whether the step restates the running total rather than changing it. */
  isSum?: boolean;
  /** Base the bar is measured from, set while plotly positions the group. */
  b?: number;
  // Error bars: the bounds plotly resolved per sample, on each axis
  xs?: number;
  xh?: number;
  ys?: number;
  yh?: number;
  // Box calc data
  pos?: number | string;
  min?: number;
  max?: number;
  q1?: number;
  q3?: number;
  med?: number;
  mean?: number;
  lf?: number; // lower fence
  uf?: number; // upper fence
  lo?: number; // lower outlier threshold
  uo?: number; // upper outlier threshold
  pts?: PlotlyCalcPoint[];
  pts2?: PlotlyCalcPoint[];
  // Violin calc data
  /** KDE samples: `t` is the value-axis coordinate, `v` the density there. */
  density?: PlotlyDensitySample[];
  /** Pixel centre of this violin on the position axis, set when plotly draws it. */
  posCenterPx?: number;
  /** Per-trace calc metadata; plotly stores it on the first entry of a trace. */
  t?: PlotlyCalcMeta;
  // Pie calc data
  /**
   * Slice magnitude, after plotly dropped the values it would not draw. A
   * waterfall keeps the running total the step produced here instead.
   */
  v?: number;
  /** Slice label. */
  label?: number | string;
  // Hierarchy traces: plotly stashes the whole tree on the first entry
  /** The stratified, sorted tree the sectors were drawn from. */
  hierarchy?: PlotlyHierarchyNode;
  // Sankey: plotly stashes the whole graph on the first entry
  /** The flows plotly kept, in the order it drew the ribbons. */
  _links?: PlotlySankeyLink[];
  // Geographic traces
  /** Plotly also resolves a scattergeo location code to this coordinate. */
  lonlat?: [number | null, number | null];
  /** The region this entry shades, as the trace addressed it. */
  loc?: number | string | null;
  /**
   * The region's centroid as `[lon, lat]` in degrees, copied off the
   * topojson/GeoJSON feature plotly resolved the region to. Present only once
   * the map has been drawn.
   */
  ct?: [number, number];
  // Polar
  /** Radial coordinate (scatterpolar). */
  r?: number;
  /** Angular coordinate (scatterpolar). */
  theta?: number | string;
  // Heatmap, and choropleth — where the same field is one region's magnitude
  // rather than a grid of them.
  z?: number[][] | number;
  /**
   * The position each of a heatmap's columns is centred on: on a category
   * axis, an index into its `_categories`. Absent when the trace gives another
   * number of labels than the grid has columns.
   */
  xCenter?: (number | null)[];
  /** The position each of a heatmap's rows is centred on. */
  yCenter?: (number | null)[];
  trace?: PlotlyTrace;
  [key: string]: unknown;
}

/**
 * One polar subplot's layout. Polar traces name theirs on `trace.subplot`,
 * and it is what says where the subplot sits on the paper — polar has no
 * axis pair with a domain to read one from.
 */
export interface PlotlyPolarLayout {
  domain?: { x?: [number, number]; y?: [number, number] };
  radialaxis?: PlotlyAxis;
  angularaxis?: PlotlyAxis;
}

export interface PlotlyDensitySample {
  /** Density at this position. */
  v: number;
  /** Value-axis coordinate of the sample. */
  t: number;
}

export interface PlotlyCalcMeta {
  /** Offset from the position-axis centre, non-zero for grouped box/violin traces. */
  bPos?: number;
}

export interface PlotlyCalcPoint {
  v?: number;
  x?: number;
  y?: number;
  i?: number;
}
