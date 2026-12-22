import type { BoxPoint, CandlestickTrend, Orientation, TraceType } from '@type/grammar';
import type { MovableDirection } from './movable';

/**
 * Union type representing state at any level of the plot hierarchy.
 */
export type PlotState = FigureState | SubplotState | TraceState;

/**
 * State for the top-level figure containing metadata and current subplot state.
 */
export type FigureState
  = | {
    empty: true;
    type: 'figure';
    warning?: boolean;
  }
  | {
    empty: false;
    type: 'figure';
    title: string;
    subtitle: string;
    caption: string;
    /**
     * Figure-wide X axis label shared across all subplots (facet grids).
     * Empty string when the JSON authored no figure-level x label; callers
     * then fall back to the focused subplot's own axis.
     */
    xAxis: string;
    /**
     * Figure-wide Y axis label shared across all subplots (facet grids).
     * Empty string when the JSON authored no figure-level y label.
     */
    yAxis: string;
    size: number;
    index: number;
    subplot: SubplotState;
    traceTypes: string[];
    highlight: PanelHighlightState; // Figure manages subplot highlighting
  };

/**
 * State for a subplot containing its index, size, and current trace state.
 */
export type SubplotState
  = | {
    empty: true;
    type: 'subplot';
    warning?: boolean;
  }
  | {
    empty: false;
    type: 'subplot';
    size: number;
    index: number;
    trace: TraceState;
    highlight: PanelHighlightState;
  };

/**
 * Empty trace state used as a placeholder when no data is available.
 *
 * A layer with nothing to read at the cursor -- one a producer sent with no
 * data -- is still a layer, and its state says what it is in the fields
 * below, as a populated state does. A step off the edge of the data is about
 * the move, not the layer, and its state leaves them out.
 */
export interface TraceEmptyState {
  empty: true;
  type: 'trace';
  traceType: TraceType;
  audio: AudioEmptyState;
  warning?: boolean;
  /** What the layer is, when the producer named it, as in a populated state. */
  name?: string;
  /** The layer's type as it announces itself, as in a populated state. */
  plotType?: string;
  /** The layer's title, as in a populated state. */
  title?: string;
  /** The x axis label the layer authored, or empty, as in a populated state. */
  xAxis?: string;
  /** The y axis label the layer authored, or empty, as in a populated state. */
  yAxis?: string;
  /**
   * Set on a braille state that is empty only outside grid navigation: a
   * scatter whose axes declare a grid shows its points in braille cell by
   * cell there, and nowhere else.
   */
  inGridNavigation?: boolean;
}

/**
 * State for a single trace/layer containing all rendering and navigation information.
 */
export type TraceState
  = | TraceEmptyState
    | {
      empty: false;
      type: 'trace';
      /** Unique identifier for the layer/trace */
      layerId: string;
      traceType: TraceType;
      plotType: string;
      title: string;
      /**
       * What this layer is, when the producer named it — see
       * {@link MaidrLayer.name}. Announced on a layer switch in place of the
       * trace type, which cannot tell two layers of one kind apart.
       */
      name?: string;
      /**
       * The x axis label the layer authored; empty when it authored none, or
       * a blank one -- as {@link FigureState} does. Point announcements use
       * the trace's own generic fallback, not this.
       */
      xAxis: string;
      /** The y axis label the layer authored, or empty. See `xAxis`. */
      yAxis: string;
      z: string;
      hasMultiPoints: boolean;
      audio: AudioState;
      braille: BrailleState;
      text: TextState;
      autoplay: AutoplayState;
      highlight: HighlightState;
      /**
       * Array of audio states for all lines that intersect at the current point.
       * Used for intersection-aware audio playback in multiline plots.
       * null/undefined for normal points (single line or no intersection).
       */
      intersections?: AudioState[] | null;
      /**
       * Number of groups/series in the plot.
       * Only present for multiline plots where plotType === 'multiline'.
       */
      groupCount?: number;
      /**
       * Label and name of the group/series the cursor is currently on, e.g.
       * `{ label: 'Group', value: 'Series 1' }`. Only present for multiline
       * plots (plotType === 'multiline') whose data names its groups; absent
       * when the spec authors no names, so consumers can omit group wording
       * rather than announce a positional placeholder.
       */
      group?: { label: string; value: string };
      /**
       * Plot orientation, if applicable (e.g. bar, box, violin).
       */
      orientation?: Orientation;
      /**
       * Where the first slice of a pie begins, in degrees clockwise from
       * 12 o'clock, as the layer declared it (see `MaidrLayer.startAngle`).
       * Present only for a pie, whose position announcement places each
       * slice on the dial from here.
       */
      startAngle?: number;
      /**
       * Where a tree's node sits among the siblings the arrow keys walk, and
       * at which level. Present for a tree, whose braille grid and pan run
       * across the whole depth -- every node at it, whoever its parent --
       * while left and right stop at the parent's last child, so neither
       * says where the reader is; and for a directed graph, whose scopes
       * nest as a tree's levels do. `index` and `level` are zero-based;
       * `parent` is the parent's name, absent at the top level.
       */
      treePosition?: { index: number; count: number; level: number; levels: number; parent?: string };
      /**
       * Which observation of a rug the cursor is on, of how many, in the
       * order the arrow keys walk them: ascending along the axis. Present
       * only for a rug, whose pan follows where the tick is drawn and whose
       * braille grid counts the ticks in each bin, so neither says which
       * observation the reader is on. `index` is zero-based.
       */
      rugPosition?: { index: number; count: number };
      /**
       * Where on the dial the wedge under the cursor is centred, in degrees
       * clockwise from 12 o'clock, from 0 up to 360. Present only for a polar
       * area, whose wedges all take the same share of the circle from where
       * the layer says its first one points (`MaidrLayer.startAngle`), so
       * that the position announcement can say where the wedge is as well as
       * which it is. A pie's wedges differ in width, and its announcement
       * works their edges out from {@link startAngle} and its values.
       */
      dialAngle?: number;
      /**
       * Present, and true, on a trace whose grid lists its categories as
       * columns while the chart draws them one above another: a horizontal
       * bar-family, dumbbell, forest or error bar chart, or an area drawn on
       * its side. Up and Down then walk the grid's columns and Left and Right
       * its rows, so the position announcement names a category's place as a
       * row and the place along it as a column, the way they are drawn.
       */
      categoriesRunDown?: true;
    };

/**
 * Type narrowing for non-empty trace states with full data.
 */
export type NonEmptyTraceState = Extract<TraceState, { empty: false }>;

/**
 * Extended trace state for layer switching mode with navigation indices.
 */
export interface LayerSwitchTraceState extends NonEmptyTraceState {
  isLayerSwitch: true;
  index: number;
  size: number;
}

/**
 * Type guard to check if a trace state is in layer switch mode.
 */
export function isLayerSwitchTraceState(state: TraceState): state is LayerSwitchTraceState {
  return (
    !state.empty
    && (state as Partial<LayerSwitchTraceState>).isLayerSwitch === true
    && typeof (state as Partial<LayerSwitchTraceState>).index === 'number'
    && typeof (state as Partial<LayerSwitchTraceState>).size === 'number'
  );
}

/**
 * Minimal audio state for empty traces containing only navigation indices.
 */
export interface AudioEmptyState {
  y: number;
  x: number;
  rows: number;
  cols: number;
}

/**
 * Audio state containing frequency mapping and current value for sonification.
 */
export interface AudioState {
  freq: {
    min: number;
    max: number;
    raw: number | number[];
  };
  /**
   * Stereo position, read by `AudioService` as
   * `interpolate(x, 0, cols - 1, -1, 1)` and clamped to that range.
   *
   * `x` and `cols` are usually a column index and a column count, which pans a
   * trace left to right. They are not required to be: what the service needs
   * is a position and the range to read it against. `PieTrace` supplies
   * `cols: 2` and a fractional `x` so the pan follows a slice around the dial
   * rather than along a row — a circle sweeps out and back, which an index
   * cannot express.
   *
   * When a chord's tones sit at different x positions, `x` stays the single
   * representative position every non-chord path reads (empty tone, zero tone,
   * click, glide, smooth, position announcement) and the per-tone slots go in
   * {@link AudioState.panX}.
   */
  panning: {
    y: number;
    x: number;
    rows: number;
    cols: number;
  };
  /**
   * Group index for multiclass plots.
   * Used to determine which audio palette entry to use.
   * If undefined, defaults to 0 (single group).
   */
  group?: number;
  /**
   * Indicates whether the audio is continuous.
   * If true, the audio plays without interruption.
   * If false or undefined, the audio may have discrete segments.
   */
  isContinuous?: boolean;
  /**
   * Candlestick trend information for audio palette selection.
   * Used by AudioService to determine appropriate audio characteristics.
   * Only applicable for candlestick traces.
   */
  trend?: CandlestickTrend;
  /**
   * When true, a raw value of exactly 0 plays a percussive click instead of
   * the default low "null" tone. Used by the candlestick delta layer, where
   * zero means "exactly on the reference line" — a meaningful data point,
   * not missing data.
   */
  zeroClick?: boolean;
  /**
   * When true, the value is an ordinal level's code -- a sleep stage, a
   * Likert response -- rather than a magnitude. A code of 0 is then the
   * lowest level, not the absence of one, so it is pitched like any other
   * value instead of played as the low "null" tone. Set by a line point that
   * carries a `label`.
   */
  ordinal?: boolean;
  /**
   * When true, the value is a position on the value axis -- where a line, a
   * contour or a quantile is drawn -- rather than a magnitude measured up
   * from zero, as a bar's height, a bin's count or a cell's value is. On an
   * axis that runs below zero a position of 0 lies between the values either
   * side of it, so it is pitched where it lies instead of played as the low
   * "null" tone, which marks a magnitude of zero. Set by the line-family
   * layers whose values are positions -- a line, step, survival curve,
   * contour, radar outline, percentile band and the rest -- and not by an
   * area or a polar area, whose bands and wedges are magnitudes.
   */
  positional?: boolean;
  /**
   * Pitch-glide direction for the tone. When set, the tone glides its pitch
   * over the note duration to convey a direction while `freq.raw` still sets
   * the base pitch: `'up'` sweeps upward (a rising "whoosh"), `'down'` sweeps
   * downward (a falling drop). Used by the candlestick delta layer so
   * above-line points rise and below-line points fall, independent of the
   * base pitch that still encodes the delta magnitude. Ignored for the zero
   * (`zeroClick`) path.
   */
  glide?: 'up' | 'down';
  /**
   * Volume multiplier for dynamic volume control.
   * Used to scale audio volume based on data characteristics (e.g., violin plot width).
   * If undefined, defaults to 1.0 (no volume scaling).
   * Range should typically be between 0.0 and 1.0, but can exceed 1.0 for emphasis.
   */
  volumeMultiplier?: number;
  /**
   * Volume scale for dynamic volume control (0-1 range).
   * Used to scale audio volume based on density values (e.g., violin plot density).
   * If undefined, defaults to 1.0 (no volume scaling).
   * Range is 0.0 to 1.0, where 0.0 = quietest and 1.0 = loudest.
   */
  volumeScale?: number;
  /**
   * Normalized z-axis intensity (0-1) for a third-dimension sonification cue.
   * Scalar for a single tone; array (index-aligned with `freq.raw`) for group playback.
   * A scatter presents depth according to the listener's audio settings.
   */
  zIntensity?: number | number[];
  /** Use the listener's depth preference for numeric scatter values. */
  scatterDepth?: boolean;
  /** Legend index for a single note, or one per chord tone in playback order. */
  scatterTimbre?: number | (number | undefined)[];
  /** The same x sounds in the same place across views, while P counts locally. */
  scatterPan?: { x: number; cols: number };
  /**
   * Per-tone stereo slots, index-aligned with `freq.raw` when that is an array
   * and read against the same `panning.cols`. Present only when one navigation
   * step emits a chord whose tones sit at different x positions — a 3D scatter
   * ROW plays one note per point, and collapsing them onto `panning.x` would
   * saturate the whole row into one ear.
   *
   * Absent everywhere else, so no existing consumer has to narrow a union:
   * `panning.x` remains a plain number for every reader that wants one
   * position, which is all of them but the chord loop.
   */
  panX?: number[];
}

/**
 * Directional guidance state for pointer/touch exploration near a curve.
 *
 * Position fields describe where the **curve point** sits relative to the
 * cursor, so they line up directly with the audio output: `curveVertical:
 * 'above'` plays a high pitch (point is up there), `curveHorizontal:
 * 'left'` pans audio to the left (point is to the left). `'center'`
 * signals exact horizontal alignment so the resolver can drop pan to zero
 * instead of choosing an arbitrary direction.
 */
export type PointerGuidanceState
  = | { onCurve: true }
    | {
      onCurve: false;
      /** Distance in screen pixels from pointer/finger to the nearest curve point center. */
      distancePx: number;
      /** Where the curve point sits vertically relative to the cursor. */
      curveVertical: 'above' | 'below';
      /** Where the curve point sits horizontally relative to the cursor. */
      curveHorizontal: 'left' | 'right' | 'center';
    };

/**
 * Union type for all braille display states across different plot types.
 */
export type BrailleState
  = | TraceEmptyState
    | BarBrailleState
    | BoxBrailleState
    | HeatmapBrailleState
    | LineBrailleState;

/**
 * Base braille state with common properties for all plot types.
 */
interface BaseBrailleState {
  id: string;
  empty: false;
  row: number;
  col: number;
  custom?: string[];
  /**
   * Whether row 0 is drawn at the top, so the next row is the one drawn
   * below it and Down moves to it. A multi-line display then keeps row 0 on
   * its top line, so the caret moves down when Down does. Absent, row 0 is
   * on the bottom line and Up moves the caret up, as the grid's own rule
   * has it.
   */
  rowsTopFirst?: boolean;
}

/**
 * Braille state for bar charts with grouped values and min/max per group.
 */
export interface BarBrailleState extends BaseBrailleState {
  values: number[][];
  min: number[];
  max: number[];
}

/**
 * Braille state for boxplots with quartile information.
 */
export interface BoxBrailleState extends BaseBrailleState {
  values: BoxPoint[];
  min: number;
  max: number;
}

/**
 * Braille state for candlestick charts with OHLC values.
 */
export interface CandlestickBrailleState extends BaseBrailleState {
  values: number[][];
  min: number;
  max: number;
}

/**
 * Braille state for line charts with multi-series values.
 */
export interface LineBrailleState extends BaseBrailleState {
  values: number[][];
  min: number[];
  max: number[];
}

/**
 * Braille state for heatmaps with 2D grid values.
 */
export interface HeatmapBrailleState extends BaseBrailleState {
  values: number[][];
  min: number;
  max: number;
}

/**
 * Axis type identifier for formatting.
 */
export type AxisType = 'x' | 'y' | 'z';

/**
 * One fact a point carries that sits on neither axis -- see
 * {@link TextState.asides}.
 */
export interface TextAside {
  /**
   * What the value is, read before it: "Weight is 12.0%". Left out for an
   * aside that is a statement rather than a reading -- a forest study's
   * verdict, "does not cross the null" -- which is read as its value alone,
   * after the readings, in both text modes.
   */
  label?: string;
  value: string;
  /**
   * What terse mode says in place of `value`, when `value` alone does not
   * say what it is.
   *
   * Terse mode drops every label, so it speaks `value` alone. That is enough
   * for a value that names itself -- "2 inputs, 1 output", "15.0%" on a
   * chart with one whole -- and not for one whose meaning is in the label: a
   * share whose whole is named only there, a count of children, a list of
   * names that would run into the next list. Such an aside carries the
   * shortest clause that still does -- "71.4% of infrastructure", "2
   * children", "from In stock?" -- and terse mode speaks that instead.
   */
  terse?: string;
  /**
   * Whether this aside says which point the cursor is on: a scatter point's
   * name, which is no value on either axis and so travels here, yet is what
   * tells one point from another.
   *
   * A layer switch announces where the reader landed in few words, the axis
   * values and none of the asides, and keeps an aside marked so with them.
   * Without it, Page Down onto a Wardley map's components said "Evolution is
   * 0.8, Visibility is 0.52" and not which component that was.
   */
  identifies?: boolean;
}

/**
 * Text description state containing labels and values for screen reader output.
 */
export interface TextState {
  /**
   * `string[]` for the same reason `number[]` is here: one navigation step can
   * cover several points. A categorical scatter reaches it — in ROW mode the
   * cross value is every x sharing that y, and on a strip plot those x are
   * category names ({@link ScatterPoint.xLabel}). `TextService` already
   * formats arrays as `(number | string)[]` and joins them, so this widens
   * the type to what the service has always accepted rather than adding a
   * shape it has to learn.
   */
  main: { label: string; value: number | number[] | string | string[] };
  /**
   * Optional, because a chart can have no cross axis to speak of.
   *
   * A pure hierarchy is the case that exists: `TreemapTrace` reads a tree
   * whose nodes declare no magnitude at all -- an org chart -- and every
   * value it could put here would be one the chart does not draw (#1153).
   * `TextService` tests for the clause before reading it in every path, and
   * omits both the label and the value rather than announcing a bare label.
   * Terse mode joins only the clauses a state carries, so an absent one
   * leaves no empty field behind it.
   *
   * Absent is not the same as empty. A trace that has a cross axis and no
   * reading at this point sends the axis with a non-finite value, which is
   * announced as "missing" (#925). Omitting the clause says the axis is not
   * there at all.
   */
  cross?: { label: string; value: number | number[] | string | string[] };
  /**
   * Third-dimension value for heatmaps, segmented bars, pie slices and 3D
   * scatter. `number[]` when one navigation step covers several points that
   * each carry their own z (a 3D scatter column or row); `TextService`
   * formats each entry and joins them, exactly as it already does for an
   * array `main`/`cross`.
   */
  z?: { label: string; value: number | number[] | string };
  /**
   * The running total a stacked point sits inside, alongside the point's own
   * value in `cross`.
   *
   * A stacked area draws two magnitudes at once: a band's height is its
   * series' value, and the band's top edge is the total of every series below
   * it. `cross` carries the first; without somewhere to put the second, the
   * announcement names a number the chart shows twice over and leaves the
   * reader unable to tell which one they heard. `share` is that value as a
   * fraction of the total, which is what a stacked chart is read for and what
   * a listener cannot divide out in their head mid-navigation.
   *
   * A waterfall step carries it for the same reason under a different name:
   * the bar's height is that step's contribution and its position is the
   * running total the step produced, so `cross` announces the one and this
   * announces the other. `label` is what distinguishes them to the reader,
   * which is why it travels with the value rather than being assumed.
   *
   * Absent on traces that draw a single magnitude, so nothing else changes
   * shape.
   */
  stack?: { label: string; value: number; share?: number };
  /**
   * The uncertainty around the value in `cross`, announced as a clause after
   * it rather than in place of it.
   *
   * Deliberately not {@link TextState.range}, which is a *main-axis* extent
   * that **replaces** the main value — right for a histogram bin ("x is 3
   * through 5") and wrong here, where the value is a real reading and the
   * interval is a second fact about it. A band on a fitted curve has to be
   * heard alongside "y is 3.2", not instead of it.
   *
   * Either bound may be absent: a one-sided interval is a real chart.
   */
  interval?: { min?: number; max?: number };
  range?: { min: number; max: number };
  /**
   * Facts the point carries that sit on neither axis, announced as their own
   * clauses after everything that does.
   *
   * A mosaic is the case this exists for. Its column width is a share of the
   * whole chart and its cell count is a tally, and neither is a value on the
   * main or cross axis -- so neither can travel in a field the text service
   * formats with an axis formatter, or a `percent` format declared for the
   * cross axis would announce a count of 203 as "20300.0%".
   *
   * `section` cannot carry them either. That field is a short qualifier which
   * gets fused onto the cross-axis label whenever `z` is present -- and a
   * segmented trace always sets `z` -- so a share put there read
   * "15.0% of all Proportion is 0.62", saying the proportion *was* the share.
   *
   * The values arrive already formatted, because only the trace knows what
   * they are: a share is a percentage and a tally is an integer, and there is
   * no axis to ask.
   *
   * Terse mode speaks each one's `value`, or its {@link TextAside.terse}
   * where the value needs a word of its label to be understood.
   */
  asides?: TextAside[];
  section?: string;
  /**
   * Original axis identity for main value.
   * For vertical plots: 'x', for horizontal plots: 'y'.
   * Used to apply correct formatter regardless of orientation.
   */
  mainAxis?: AxisType;
  /**
   * Original axis identity for cross value.
   * For vertical plots: 'y', for horizontal plots: 'x'.
   * Used to apply correct formatter regardless of orientation.
   */
  crossAxis?: AxisType;
  /**
   * Range for the cross axis, used in grid navigation to show both axis ranges.
   *
   * `bin` marks it as a bin, as a binned heatmap's row is: terse mode then
   * reads it "{min} through {max}", as it reads a histogram bin, rather than
   * with the dash a gantt task's span takes.
   */
  crossRange?: { min: number; max: number; bin?: boolean };
  /**
   * Points in the current grid cell, listed as coordinate pairs.
   */
  gridPoints?: { x: number; y: number }[];
  /**
   * The cluster of scatter points the reader is on, counted from 1. Its ranges
   * are {@link TextState.range} and {@link TextState.crossRange}.
   */
  cluster?: {
    /** What the chart calls it, when the chart declares its clusters. */
    name?: string;
    index: number;
    total: number;
    /** How many points it has. */
    size: number;
    /** Where on the plot it is, in words. */
    where: string;
    /** Whether to say which key opens it. */
    hint: boolean;
  };
  /** Number of observations sharing this scatter row or column. */
  scatterCount?: number;
  /** One-based position in a row, column or cell opened with Enter. */
  pointInGroup?: { index: number; size: number };
  /**
   * Current grid cell position (1-indexed for display).
   */
  gridPosition?: { row: number; col: number };
}

/**
 * Autoplay state mapping directions to point counts for continuous playback.
 */
export type AutoplayState = {
  [key in MovableDirection]: number;
};

/**
 * A single statistic entry for chart description (e.g., "Min: 5", "Groups: 3").
 */
export interface DescriptionStat {
  label: string;
  value: string | number;
}

/**
 * A plain-language introduction to a kind of chart, shown in the description
 * dialog's collapsible "About this chart type" section.
 *
 * The rest of the dialog assumes the reader already knows what the chart type
 * is. A reader who has never seen one -- which, for someone blind from birth,
 * may be most of them -- is told a name like "Violin Plot" and nothing else,
 * so each type also says what it is, what it is for, and what it looks like.
 */
export interface ChartGuide {
  /** What the chart is, in one or two sentences. */
  definition: string;
  /** What people use it for. */
  purpose: string;
  /** What it looks like, by shape and position rather than by colour alone. */
  appearance: string;
}

/**
 * Summary of a single subplot in a multi-panel figure, used to give users
 * an at-a-glance list of what's available before they navigate in.
 */
export interface SubplotSummary {
  /** 1-based visual index (top-left = 1, reading order). */
  index: number;
  /** Layer title for the subplot, or empty string if not available. */
  title: string;
  /**
   * Display labels for the subplot's layers, one per layer (e.g. `Scatter
   * Plot`), not the raw {@link TraceType} values -- the dialog prints these
   * verbatim. `Figure.getSubplotSummaries` maps them.
   */
  traceTypes: string[];
  /** True if this is the subplot the user is currently focused on. */
  isActive: boolean;
}

/**
 * One layer of the subplot the description was taken from, used to build the
 * description dialog's layer tab strip.
 *
 * Present only for multi-layer subplots: a single-layer subplot offers no
 * choice, and the dialog omits the strip entirely.
 */
export interface LayerSummary {
  /** Zero-based layer index within the subplot. */
  index: number;
  /**
   * How the layer names itself — the producer's `name` when there is one, and
   * the chart-type label otherwise. See `Trace.layerLabel`.
   */
  label: string;
  /** True if this is the layer the description currently describes. */
  isActive: boolean;
}

/**
 * Description state containing objective chart metadata for the description modal.
 * Fetched on-demand when the user opens the description dialog.
 */
export interface DescriptionState {
  /** Chart/trace type label (e.g., "Bar Chart", "Line Plot") */
  chartType: string;
  /** Chart title */
  title: string;
  /** Axes information */
  axes: {
    x?: string;
    y?: string;
    z?: string;
  };
  /** Chart-specific summary statistics */
  stats: DescriptionStat[];
  /**
   * A plain-language introduction to the chart type named by
   * {@link chartType}. Absent when there is nothing to introduce.
   */
  guide?: ChartGuide;
  /**
   * Data table for raw data display.
   *
   * A cell holds a `number[]` when one row carries several numbers for a
   * column — a box plot's outliers are the only case today. Traces hand those
   * over unjoined so `DescriptionService` can round each one before joining
   * them for display; a pre-joined string would arrive as opaque text. The
   * array form is numeric on purpose: a column of several *strings* has no
   * caller, and widening it would mean rounding logic for a shape nothing
   * produces.
   */
  dataTable: {
    headers: string[];
    /**
     * Which axis each column's values were measured on, index-aligned with
     * {@link headers}, so the dialog can read a column the way the chart's
     * author asked for it to be read.
     *
     * A layer may declare a `format` per axis -- currency, a percentage, a
     * date -- and the announcements honour it, so navigating a candlestick
     * says "Nov 3" and "$180.25". The table had no way to know which column
     * was which axis and printed the raw numbers, so one dialog described one
     * value two ways.
     *
     * `undefined` for a column that sits on no axis: a category name, a
     * quantile label, a computed share, a count the layer never declared a
     * format for. Omitting the whole array is the same as every column being
     * undefined, which is what a trace that has not been taught this does --
     * its table keeps the description's own rounding, exactly as before.
     */
    columnAxes?: (AxisType | undefined)[];
    rows: (string | number | number[])[][];
  };
  /**
   * List of all subplots in the figure, populated only when the figure has
   * more than one subplot. Lets users see what other subplots are available
   * without having to navigate through them.
   */
  subplots?: SubplotSummary[];
  /**
   * Every layer of the subplot this description was taken from, populated only
   * when the subplot has more than one. The dialog renders these as tabs, so a
   * reader is told how many layers there are and which one they are on, and
   * can switch to another without leaving the description.
   */
  layers?: LayerSummary[];
}

/**
 * A description whose values have been rounded for display — what
 * `DescriptionService` hands the ViewModel, and what the dialog renders.
 *
 * The one difference from {@link DescriptionState} is the cell type: a
 * multi-value cell has been rounded value by value and joined by the time it
 * gets here, so the view never has to deal with an array.
 */
export interface DisplayDescriptionState extends Omit<DescriptionState, 'dataTable'> {
  dataTable: {
    headers: string[];
    rows: (string | number)[][];
  };
  /**
   * Where `title` came from: the layer the reader is on, or the figure it sits
   * in. Absent when there is no authored title at all.
   *
   * The dialog resolves one from the other, and used to render the winner as a
   * bare "Title" either way — while `l t`, which implements the same
   * precedence, is careful to say "Subplot title" or "Figure title" in a
   * multi-panel figure so the announcement names its own source.
   */
  titleSource?: 'layer' | 'figure';
}

/**
 * Highlight state for visual emphasis of current plot elements.
 */
export type HighlightState
  = | {
    empty: true;
    type: 'trace';
    traceType?: TraceType;
    audio: AudioEmptyState;
  }
  | {
    empty: false;
    elements: SVGElement | SVGElement[];
  };

/**
 * What a figure or a subplot outlines: the panel the reader is on. A panel is
 * whatever the producer drew it as or named it by, which need not be SVG --
 * py-maidr names each panel of a Bokeh figure, drawn on canvases, by an HTML
 * element laid over it.
 */
export type PanelHighlightState
  = | Extract<HighlightState, { empty: true }>
    | {
      empty: false;
      elements: Element;
    };
