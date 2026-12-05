/**
 * Minimal uPlot type definitions for the MAIDR adapter.
 *
 * These describe only what the adapter reads off a live `uPlot` instance, so
 * `uplot` never has to be a compile-time dependency of MAIDR. A real instance
 * satisfies them structurally; the field names and meanings follow uPlot 1.6.
 */

/**
 * Columnar data in uPlot's aligned mode (`mode: 1`): `[xs, ys1, ys2, ...]`.
 * A `null` or `undefined` y is a gap in that series.
 */
export type UPlotAlignedData = ReadonlyArray<ArrayLike<number | null | undefined>>;

/**
 * Data in uPlot's faceted mode (`mode: 2`): index 0 is unused and every other
 * entry is one series' own `[xs, ys, ...]` columns.
 */
export type UPlotFacetedData = ReadonlyArray<ReadonlyArray<ArrayLike<number | null | undefined>> | null>;

/**
 * The path cache uPlot leaves on a series after drawing it.
 *
 * uPlot's `paths.bars` builder returns `flags: 0` and a fill path, while the
 * line, stepped and spline builders return `flags: 1` (clip the fill to the
 * band). A series whose `paths` returns nothing (points only) leaves `null`.
 */
export interface UPlotPathCache {
  flags?: number;
  fill?: unknown;
  stroke?: unknown;
}

/** One series, as uPlot holds it after `initSeries`. */
export interface UPlotSeries {
  label?: unknown;
  scale?: string;
  show?: boolean;
  /**
   * Formats a raw value the way uPlot's legend shows it. Always a function on
   * an initialised series; uPlot resolves a template string into one.
   */
  value?: unknown;
  points?: { show?: unknown };
  /** Set by uPlot on every draw of the series; see {@link UPlotPathCache}. */
  _paths?: UPlotPathCache | null;
  /**
   * Returns the series' fill, or `null` when it has none. uPlot turns the
   * `fill` option into this function on every initialised series.
   */
  fill?: unknown;
  /** Faceted mode only: which scale each data column is drawn against. */
  facets?: ReadonlyArray<{ scale?: string }>;
  /**
   * Per-series override read by this adapter only; uPlot keeps unknown keys
   * on a series untouched.
   */
  maidr?: UPlotSeriesMaidrOptions | false;
}

/** One axis, as uPlot holds it. */
export interface UPlotAxis {
  scale?: string;
  label?: unknown;
  show?: boolean;
}

/** One scale, as uPlot holds it. */
export interface UPlotScale {
  time?: boolean;
  /** The current range, once uPlot has laid the scale out. */
  min?: number | null;
  max?: number | null;
  distr?: number;
  ori?: number;
  dir?: number;
}

/** The instance options this adapter reads. */
export interface UPlotOptions {
  title?: string;
  mode?: number;
  ms?: number;
  plugins?: ReadonlyArray<unknown>;
}

/**
 * The parts of a `uPlot` instance the adapter reads.
 */
export interface UPlotInstance {
  /** The `.uplot` wrapper uPlot mounts into its target. */
  readonly root: HTMLElement;
  /** The plotting-area overlay; positioned over the plot, in CSS pixels. */
  readonly over: HTMLElement;
  readonly data: UPlotAlignedData | UPlotFacetedData;
  readonly series: ReadonlyArray<UPlotSeries>;
  readonly axes: ReadonlyArray<UPlotAxis>;
  readonly scales: Readonly<Record<string, UPlotScale | undefined>>;
  /**
   * Fills between pairs of series, `series: [upper, lower]` by index. uPlot has
   * no stacking of its own: a stacked chart is drawn from running totals, with
   * a band from each series down to the one beneath it.
   */
  readonly bands?: ReadonlyArray<{ series?: ReadonlyArray<number> }>;
  readonly mode?: number;
  readonly width?: number;
  readonly height?: number;
  /** Plot area in *device* pixels, relative to the canvas. */
  readonly bbox?: { left: number; top: number; width: number; height: number };
  readonly ctx?: CanvasRenderingContext2D;
  /**
   * Where uPlot's cursor is: `idx` is the nearest data index in aligned mode,
   * `idxs` the nearest index per series (the only one set in faceted mode),
   * `left`/`top` its CSS-pixel position in the plotting area.
   */
  readonly cursor?: {
    idx?: number | null;
    idxs?: ReadonlyArray<number | null>;
    left?: number;
    top?: number;
  };
  /** 1 once uPlot has drawn for the first time (`ready` has fired). */
  readonly status?: number;
  /**
   * Converts a data value to a CSS-pixel offset inside the plotting area
   * (`can = false`) or a device-pixel offset on the canvas (`can = true`).
   */
  valToPos: (val: number, scaleKey: string, can?: boolean) => number;
  setCursor?: (opts: { left: number; top: number }, fireHook?: boolean) => void;
}

/** What a series should be read as. */
export type UPlotSeriesKind = 'line' | 'area' | 'bar' | 'scatter' | 'pr_curve';

/**
 * Per-series options, set on the series itself as `maidr: { ... }` or passed
 * through {@link MaidrUPlotOptions.series}.
 */
export interface UPlotSeriesMaidrOptions {
  /**
   * What the series is read as. uPlot draws every kind through an opaque
   * `paths` function, so MAIDR infers the kind from the path uPlot last built
   * for it; set this when a custom path builder defeats that inference.
   * `area` is never inferred unless {@link MaidrUPlotOptions.areas} is set; it
   * reads as MAIDR's experimental `area` trace type.
   */
  kind?: UPlotSeriesKind;
  /** Leave this series out of MAIDR entirely. */
  exclude?: boolean;
  /**
   * With `kind: 'pr_curve'`: the share of positives this curve was scored on,
   * as a fraction from 0 to 1 -- the height of its chance baseline. Describes
   * this series' curve only; never inferred, and a percentage is refused.
   */
  prevalence?: number;
  /** With `kind: 'pr_curve'`: this curve's average precision, from 0 to 1. */
  ap?: number;
  /**
   * Read this series as the median of a fan chart, with the uPlot bands
   * around it as its percentile bands. Each entry names one of the chart's
   * own `bands` by its index there -- `{ series: [upper, lower] }`, the pair
   * uPlot fills between -- and the two quantile levels its edges are. The
   * levels are checked as the co-located `maidr` declaration's are:
   * fractions, straddling the median, nesting.
   */
  bands?: ReadonlyArray<{ band: number; lower: number; upper: number }>;
}

/**
 * Options accepted by `bindUPlot` and `maidrPlugin`.
 */
export interface MaidrUPlotOptions {
  /** Chart id used for DOM ids; generated when omitted. */
  id?: string;
  /** Chart title; defaults to uPlot's own `title` option. */
  title?: string;
  subtitle?: string;
  caption?: string;
  /** X axis label; defaults to the x axis' label, then the x series' label. */
  xLabel?: string;
  /** Y axis label; defaults to each y scale's axis label. */
  yLabel?: string;
  /**
   * Treat x values as timestamps in this many milliseconds per unit: `1000`
   * for seconds (uPlot's default) or `1` for milliseconds (`ms: 1` in the
   * uPlot options). Only consulted when the x scale is a time scale; inferred
   * from the size of the values when omitted.
   */
  msPerUnit?: number;
  /**
   * The IANA time zone the chart draws its time axis in, such as
   * `'Europe/Berlin'`, for a chart whose uPlot options set `tzDate`. uPlot
   * does not keep `tzDate` on the instance. A chart drawn in UTC is found
   * from what its legend writes; any other zone has to be named here, or the
   * dates are announced in the reader's own zone, which is uPlot's default.
   */
  timeZone?: string;
  /** Per-series overrides, keyed by the series index in `u.series`. */
  series?: Readonly<Record<number, UPlotSeriesMaidrOptions>>;
  /**
   * Keep MAIDR's reading in step with `u.setData(...)`. On by default: an
   * update replaces the data in place, and new points appended at the end are
   * streamed so monitor mode (`M`) announces them. Set `false` for a chart
   * whose data never changes.
   */
  live?: boolean;
  /**
   * Read the chart as stacked: uPlot draws a stack from running totals, with a
   * band (`bands: [{ series: [upper, lower] }]`) from each series down to the
   * one beneath it, so taken at face value every series but the lowest reads
   * as the total so far. With this set, each series joined to a lower one by
   * a band is read as its own share (its value less the one beneath), and
   * stacked bars become one stacked-bar layer with a total per category.
   *
   * Off by default, because a band is also how a range -- a min/max envelope,
   * a confidence interval -- is filled, and there the upper series is a value
   * in its own right.
   */
  stacked?: boolean;
  /**
   * Read line series drawn with a fill as area series. Off by default: area is
   * an experimental MAIDR trace type, and a filled line navigates exactly as a
   * line does.
   */
  areas?: boolean;
  /**
   * Color of the visual highlight drawn over the canvas. Defaults to the
   * reader's highlight color from MAIDR's settings.
   */
  highlightColor?: string;
  /** Skip binding entirely (for a plugin registered on many charts). */
  enabled?: boolean;
}

/**
 * A live binding between one uPlot instance and MAIDR.
 */
export interface MaidrUPlotHandle {
  /** The MAIDR chart id. */
  readonly id: string;
  /**
   * Re-reads the instance, as `u.setData` does automatically. Call it after
   * changing series or axes (`u.addSeries`, `u.setSeries`, ...).
   */
  refresh: () => void;
  /** Unmounts MAIDR and puts the chart back where it was. */
  dispose: () => void;
}

/**
 * The plugin object uPlot accepts in its `plugins` option.
 */
export interface UPlotPlugin {
  hooks: {
    ready?: (u: UPlotInstance) => void;
    setData?: (u: UPlotInstance) => void;
    setSize?: (u: UPlotInstance) => void;
    destroy?: (u: UPlotInstance) => void;
  };
}
