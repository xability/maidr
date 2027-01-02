/**
 * Scale access and pixel-to-value inversion for the Observable Plot adapter.
 *
 * Plot draws marks at pixel coordinates and keeps the scales that produced
 * them on the returned node. Recovering a datum is therefore a matter of
 * reading an element's geometry and running it back through the right scale —
 * `invert` for a continuous axis, a walk of the domain for a band one.
 *
 * Two things make that less mechanical than it sounds, and both are handled
 * here:
 *
 * 1. **Float noise.** Inverting a pixel is a divide followed by a multiply, so
 *    a bar drawn for `3.14159` inverts to `3.141589999999809`. Announcing that
 *    to a screen reader is a defect, not a rounding detail, so every inverted
 *    number goes through {@link cleanNumber}.
 * 2. **A missing `scale`.** The function is an own property of the node Plot
 *    returned; it does not survive serialization. A plot found in a static
 *    HTML file has the markup and not the scales, so {@link deriveScale} fits
 *    one from the axis ticks Plot rendered.
 *
 * @packageDocumentation
 */

import type { ObservablePlotElement, PlotProjection, PlotScale, PlotScales } from './types';
import { parseTranslate } from './introspect';

/** Scale names the adapter reads off a plot. */
const SCALE_NAMES = ['x', 'y', 'fx', 'fy', 'color', 'r', 'length'] as const;

/** Plot's scale types that map a continuous domain onto pixels. */
const CONTINUOUS_TYPES = new Set([
  'linear',
  'pow',
  'sqrt',
  'log',
  'symlog',
  'utc',
  'time',
  'identity',
]);

/**
 * The SI prefixes d3's default number format abbreviates with, so a tick
 * reading `1k` is recovered as 1000 rather than refused.
 *
 * Case matters, as it does in SI: `m` is milli and `M` is mega.
 */
const SI_SUFFIXES: Record<string, number> = {
  y: 1e-24,
  z: 1e-21,
  a: 1e-18,
  f: 1e-15,
  p: 1e-12,
  n: 1e-9,
  µ: 1e-6,
  m: 1e-3,
  k: 1e3,
  M: 1e6,
  G: 1e9,
  T: 1e12,
  P: 1e15,
  E: 1e18,
  Z: 1e21,
  Y: 1e24,
};

/**
 * Finds the node carrying Plot's `scale` function.
 *
 * `Plot.plot()` attaches `scale` to whatever it returns. That is the `<svg>`
 * for a bare plot, but the `<figure>` when the plot has a title, subtitle,
 * caption, or legend — and in the wrapped case the inner `<svg>` carries
 * nothing. Callers hold either one depending on how they found the chart, so
 * this looks in both directions.
 *
 * @param element - Any element of the plot.
 * @returns The node whose `scale` is callable, or `null` when there is none.
 */
export function findScaleSource(element: Element): ObservablePlotElement | null {
  const candidates: (Element | null | undefined)[] = [
    element,
    element.closest('figure'),
    element.querySelector('svg'),
    element.parentElement,
  ];
  for (const candidate of candidates) {
    if (candidate && typeof (candidate as ObservablePlotElement).scale === 'function')
      return candidate as ObservablePlotElement;
  }
  return null;
}

/**
 * Reads every scale a plot declares.
 *
 * Plot throws for a scale the chart does not have rather than returning
 * `undefined` in every version, so each lookup is guarded individually — one
 * missing `color` scale must not cost the caller its `x` and `y`.
 *
 * @param element - Any element of the plot.
 * @returns The scales that exist, keyed by name. Empty when `scale` is absent.
 */
export function readScales(element: Element): PlotScales {
  const source = findScaleSource(element);
  if (!source?.scale)
    return {};

  const scales: PlotScales = {};
  for (const name of SCALE_NAMES) {
    try {
      const scale = source.scale(name);
      if (scale && Array.isArray(scale.domain))
        scales[name] = scale;
    } catch {
      // Absent scale. Plot's own behaviour here has varied across versions;
      // treating a throw as "not present" is correct under all of them.
    }
  }
  try {
    const projection = source.scale('projection') as unknown as PlotProjection | undefined;
    if (projection)
      scales.projection = projection;
  } catch {
    // Before 0.6.17 Plot knows no scale of this name.
  }
  return scales;
}

/** Whether a scale maps a continuous domain, and so can be inverted directly. */
export function isContinuous(scale: PlotScale | undefined): boolean {
  return !!scale && CONTINUOUS_TYPES.has(scale.type);
}

/** Whether a scale maps discrete categories onto pixels. */
export function isDiscrete(scale: PlotScale | undefined): boolean {
  return !!scale && (scale.type === 'band' || scale.type === 'point' || scale.type === 'ordinal');
}

/**
 * Whether a scale's domain is dates rather than numbers.
 *
 * A temporal axis inverts to a `Date`, which no MAIDR trace can carry: the
 * point types are typed `number` because the value has to drive sonification
 * and the min/max range. The adapter therefore carries epoch milliseconds and
 * declares a `date` format on the axis, in UTC for a `utc` scale, which is what
 * turns the number back into a date in the announcement.
 *
 * @param scale - The scale to test.
 * @returns True for Plot's `utc` and `time` scales.
 */
export function isTemporal(scale: PlotScale | undefined): boolean {
  return !!scale && (scale.type === 'utc' || scale.type === 'time');
}

/**
 * Whether a scale's domain contains zero.
 *
 * Only then can an inverted pixel legitimately be snapped to zero — on an axis
 * that runs from 1 to a billion, a value smaller than a billionth of the span
 * is an ordinary small value and not a bar's baseline.
 *
 * @param scale - The scale to test.
 * @returns True when zero lies between the domain's endpoints.
 */
function domainIncludesZero(scale: PlotScale | undefined): boolean {
  if (!scale || !Array.isArray(scale.domain) || scale.domain.length < 2)
    return false;
  const lo = toNumber(scale.domain[0]);
  const hi = toNumber(scale.domain[scale.domain.length - 1]);
  if (lo === null || hi === null)
    return false;
  return Math.min(lo, hi) <= 0 && Math.max(lo, hi) >= 0;
}

/**
 * The magnitude a continuous scale's domain spans, used to size rounding.
 *
 * @param scale - The scale to measure.
 * @returns The span, or `0` when the scale is not continuous or is degenerate.
 */
export function scaleSpan(scale: PlotScale | undefined): number {
  if (!scale || !Array.isArray(scale.domain) || scale.domain.length < 2)
    return 0;
  const lo = toNumber(scale.domain[0]);
  const hi = toNumber(scale.domain[scale.domain.length - 1]);
  if (lo === null || hi === null)
    return 0;
  return Math.abs(hi - lo);
}

/**
 * Removes the float noise that inverting a pixel coordinate introduces.
 *
 * The error is absolute rather than relative — it comes from arithmetic across
 * the whole domain, so a bar near zero on a chart that runs to 1200 is wrong in
 * the same decimal place as one near the top. Rounding is therefore sized from
 * the domain span and not from the value: keep ten digits below the span's
 * leading digit, which is far more precision than any plot's pixel resolution
 * can encode and far less than the noise floor.
 *
 * @param value - The inverted value.
 * @param span  - The domain span from {@link scaleSpan}.
 * @returns The cleaned value.
 *
 * @example
 * cleanNumber(3.141589999999974, 1246.8); // => 3.14159
 */
export function cleanNumber(value: number, span: number): number {
  if (!Number.isFinite(value))
    return value;
  const magnitude = Math.abs(span) || Math.abs(value) || 1;
  const fromSpan = 10 - decade(magnitude);
  // A value far below the span's own scale still deserves its digits: on a log
  // axis running to a billion, the span sets `fromSpan` to 1 and a millionth
  // would round to nothing. Keeping ten significant figures of the value itself
  // costs nothing on an ordinary axis, where it is the smaller of the two.
  const fromValue = value === 0 ? 0 : 10 - decade(Math.abs(value));
  const decimals = Math.min(15, Math.max(0, fromSpan, fromValue));
  const rounded = Number(value.toFixed(decimals));
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Which power of ten a value sits in, judged after the noise is rounded off.
 *
 * `Math.floor(Math.log10(v))` answers this for an exact value and gets it wrong
 * for the ones this module sees: inverting a pixel puts `0.001` a hair *below*
 * a power of ten, so the floor drops a decade, one digit too many is kept, and
 * the noise the rounding was meant to remove is preserved instead — `0.001`
 * announced as `0.00099999999996`.
 *
 * @param value - A positive, finite number.
 * @returns Its base-ten exponent.
 */
function decade(value: number): number {
  return Number(value.toExponential(6).split('e')[1]);
}

/**
 * Rounds a value to the precision the drawn geometry can actually carry.
 *
 * A line's vertices are read back out of its `d` attribute, and the path
 * serializer writes each coordinate to a fixed number of decimal places — so
 * unlike a rect's `x` and `y`, the number is quantised before the adapter ever
 * sees it. On a chart spanning thousands of units that quantisation is worth
 * more than a unit of data, and reporting the inverted figure in full would
 * dress a rounded pixel up as an exact measurement.
 *
 * So the value is rounded to the granularity the pixel quantum buys, and no
 * finer. On an ordinary chart the quantum is worth far less than the last
 * decimal of the data, and the value comes back exact.
 *
 * @param value      - The inverted value.
 * @param scale      - The scale it was inverted through.
 * @param pixelError - Half the pixel quantum the coordinate was written at.
 * @returns The value, rounded to the precision the geometry supports.
 */
export function cleanToGeometry(
  value: number,
  scale: PlotScale | undefined,
  pixelError: number,
): number {
  const span = scaleSpan(scale);
  const error = dataError(scale, pixelError);
  if (!Number.isFinite(value) || error <= 0)
    return cleanNumber(value, span);

  // `floor(-log10 e)`, not `-floor(log10 e)`: the second is `ceil(-log10 e)`,
  // which keeps one digit finer than the uncertainty it is meant to cap and so
  // leaves a digit of pure pixel noise on the end of every value.
  const decimals = Math.min(15, Math.max(0, Math.floor(-Math.log10(error))));
  const rounded = Number(value.toFixed(decimals));
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * How many pixels a scale's range covers.
 *
 * @param scale - The scale to measure.
 * @returns The width in pixels, or `0` when the range is not numeric.
 */
function rangePixels(scale: PlotScale | undefined): number {
  const range = scale?.range;
  if (!Array.isArray(range) || range.length < 2)
    return 0;
  const lo = toNumber(range[0]);
  const hi = toNumber(range[range.length - 1]);
  if (lo === null || hi === null)
    return 0;
  return Math.abs(hi - lo);
}

/**
 * How far off, in data units, a coordinate written to a given precision may be.
 *
 * @param scale      - The scale that positioned the coordinate.
 * @param pixelError - The most the coordinate can have been moved, in pixels.
 * @returns The error in data units, or zero when the scale has no extent.
 */
export function dataError(scale: PlotScale | undefined, pixelError: number): number {
  const pixels = rangePixels(scale);
  return pixels > 0 ? pixelError * scaleSpan(scale) / pixels : 0;
}

/** Calendar units, coarsest first, as how many of a date's fields each keeps. */
const CALENDAR_UNITS = [1, 2, 3, 4, 5, 6] as const;

/**
 * An instant's neighbouring calendar boundaries at one unit.
 *
 * @param time   - The instant, in epoch milliseconds.
 * @param fields - How many fields to keep: 1 for a year, 3 for a day, 6 for a second.
 * @param utc    - Whether the calendar is UTC's rather than the reader's own.
 * @returns The boundary at or before the instant, and the one after it.
 */
function calendarBoundaries(time: number, fields: number, utc: boolean): [number, number] {
  const date = new Date(time);
  const parts = utc
    ? [date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds()]
    : [date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds()];
  const at = (shift: number): number => {
    const [year, month = 0, day = 1, hour = 0, minute = 0, second = 0]
      = parts.slice(0, fields).map((part, index) => index === fields - 1 ? part + shift : part);
    // `setFullYear` rather than the constructor, which reads a year below 100
    // as one in the twentieth century.
    const boundary = new Date(0);
    if (utc) {
      boundary.setUTCFullYear(year, month, day);
      boundary.setUTCHours(hour, minute, second, 0);
    } else {
      boundary.setFullYear(year, month, day);
      boundary.setHours(hour, minute, second, 0);
    }
    return boundary.getTime();
  };
  return [at(0), at(1)];
}

/**
 * The instant a rounded coordinate was drawn for: the coarsest calendar
 * boundary within the coordinate's own error, or the instant itself.
 *
 * A path's coordinates are written to three decimals, which on a year of days
 * is worth a dozen seconds either way. A point drawn for February 1 then
 * inverted to 23:59:49 the evening before and was announced as January 31. The
 * error is known, so a boundary inside it is as good a reading of the pixel as
 * the raw instant is, and it is the one people put in data.
 *
 * @param time      - The inverted instant, in epoch milliseconds.
 * @param tolerance - How far off it may be, in milliseconds.
 * @param utc       - Whether the scale is a UTC one.
 * @returns The instant to announce, and the unit it falls on: `1` for the
 *          start of a year to `6` for a whole second, `7` for none of them.
 */
export function snapTime(time: number, tolerance: number, utc: boolean): { time: number; unit: number } {
  for (const unit of CALENDAR_UNITS) {
    const [before, after] = calendarBoundaries(time, unit, utc);
    const nearest = time - before <= after - time ? before : after;
    if (Math.abs(nearest - time) <= tolerance)
      return { time: nearest, unit };
  }
  return { time: Math.round(time), unit: CALENDAR_UNITS.length + 1 };
}

/**
 * A value measured to full precision, as the roundest number or date it could
 * be, with how round that is.
 *
 * @param scale - The scale the value was inverted through.
 * @param value - The inverted value.
 * @returns The value to announce, and a score that is lower the rounder it is.
 */
function roundestValue(scale: PlotScale, value: number): { value: number; score: number } {
  // Far below anything a pixel shows, and far above float noise.
  const tolerance = scaleSpan(scale) * 1e-8;
  if (isTemporal(scale)) {
    const { time, unit } = snapTime(value, Math.max(tolerance, 1), scale.type === 'utc');
    return { value: time, score: unit };
  }
  const coarsest = -decade(scaleSpan(scale) || 1);
  for (let digits = 0; digits < 8; digits++) {
    const step = 10 ** (coarsest + digits);
    const rounded = Math.round(value * step) / step;
    if (Math.abs(rounded - value) <= tolerance)
      return { value: cleanNumber(rounded, scaleSpan(scale)), score: digits };
  }
  return { value: cleanNumber(value, scaleSpan(scale)), score: 8 };
}

/** The most pixels Plot's own insets, or an author's, are looked for in. */
const WIDEST_INSET = 3;

/**
 * The intervals a mark's rects were drawn for, with Plot's inset undone.
 *
 * Plot insets a binned rect so that neighbours are visibly separate: by a
 * pixel on its leading edge unless the author chose otherwise. Read as drawn,
 * a bin over `[0, 10]` starts at 0.1 and a month starts at 7:31 in the
 * morning. The gap between two neighbours says how much was taken off, and
 * which edges it was taken off is settled by which answer puts the edges on
 * round numbers -- the ones thresholds are made of. Where no answer does, as
 * for thresholds nobody rounded, Plot's own default is taken.
 *
 * @param scale     - The scale of the binned axis.
 * @param intervals - Each rect's extent along it in pixels, start first.
 * @returns Each rect's bounds in data units, low first, or `null` when the
 *          scale cannot invert them.
 */
export function insetFreeIntervals(
  scale: PlotScale | undefined,
  intervals: readonly (readonly [number, number])[],
): [number, number][] | null {
  if (!scale || !isContinuous(scale) || intervals.length === 0)
    return null;
  const starts = [...new Set(intervals.map(([start]) => start))].sort((a, b) => a - b);
  const gaps = intervals.flatMap(([, end]) => {
    const next = starts.find(start => start > end - 1e-6);
    return next !== undefined && next - end <= WIDEST_INSET ? [Math.max(0, next - end)] : [];
  });
  const gap = gaps.length > 0 ? Math.min(...gaps) : undefined;
  const candidates: [number, number][] = gap === undefined
    ? [[1, 0], [0.5, 0.5], [0, 1], [0, 0]]
    : [[gap, 0], [gap / 2, gap / 2], [0, gap]];

  let best: { edges: [number, number][]; score: number } | null = null;
  for (const [leading, trailing] of candidates) {
    let score = 0;
    const edges: [number, number][] = [];
    for (const [start, end] of intervals) {
      const near = toNumber(scale.invert?.(start - leading));
      const far = toNumber(scale.invert?.(end + trailing));
      if (near === null || far === null)
        return null;
      const [a, b] = [roundestValue(scale, near), roundestValue(scale, far)];
      score += a.score + b.score;
      edges.push(a.value <= b.value ? [a.value, b.value] : [b.value, a.value]);
    }
    if (best === null || score < best.score)
      best = { edges, score };
  }
  return best?.edges ?? null;
}

/** One category's span in pixels, as {@link bandIntervals} reports it. */
interface BandInterval {
  value: string | number;
  start: number;
  end: number;
  center: number;
}

/**
 * The intervals already built for a scale.
 *
 * `valueAtPixel` is asked once per drawn element and the answer depends only
 * on the scale, so without this a mark of N elements over a D-category axis
 * costs N x D `apply` calls, N x D allocations and N sorts of D entries — and
 * the watcher re-runs the whole conversion on every OJS redraw, so a slider
 * drag pays it per frame.
 *
 * Keyed on the scale object and weakly held: `readScales` calls
 * `plot.scale(name)`, which hands back a fresh descriptor per render, so a
 * redrawn chart is a cache miss rather than a stale hit.
 */
const intervalCache = new WeakMap<PlotScale, BandInterval[]>();

/**
 * The pixel intervals a band or point scale assigns to its categories.
 *
 * Marks are not always drawn flush to their band — Plot insets rect and cell
 * marks by half a pixel, and a dot sits at the band's midpoint — so matching a
 * pixel to a category by equality fails. Intervals let
 * {@link valueAtPixel} ask which band contains a point instead.
 *
 * Built once per scale. The result describes the scale alone, so every caller
 * reading the same chart gets the same array back rather than rebuilding it.
 *
 * @param scale - A band, point, or ordinal scale.
 * @returns One entry per domain value, ordered by pixel position.
 */
export function bandIntervals(scale: PlotScale): BandInterval[] {
  const cached = intervalCache.get(scale);
  if (cached !== undefined)
    return cached;

  const built = buildBandIntervals(scale);
  intervalCache.set(scale, built);
  return built;
}

/**
 * Measures a scale's category spans, without consulting the cache.
 *
 * @param scale - A band, point, or ordinal scale.
 * @returns One entry per domain value, ordered by pixel position.
 */
function buildBandIntervals(scale: PlotScale): BandInterval[] {
  const apply = scale.apply;
  if (typeof apply !== 'function')
    return [];

  const width = typeof scale.bandwidth === 'number' && scale.bandwidth > 0
    ? scale.bandwidth
    : 0;

  const intervals = scale.domain
    .map((value) => {
      const start = toNumber(apply(value));
      if (start === null)
        return null;
      return {
        value: asKey(value),
        start,
        end: start + width,
        center: start + width / 2,
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((a, b) => a.start - b.start);

  // A point scale has no bandwidth: its categories are positions, not spans.
  // Give each one the half-step on either side so a mark drawn a fraction off
  // centre still lands in the right category.
  if (width === 0 && intervals.length > 1) {
    const step = typeof scale.step === 'number' && scale.step > 0
      ? scale.step
      : Math.abs(intervals[1].start - intervals[0].start);
    for (const interval of intervals) {
      interval.center = interval.start;
      interval.start = interval.center - step / 2;
      interval.end = interval.center + step / 2;
    }
  }

  return intervals;
}

/**
 * Maps a pixel coordinate back to the value the scale drew there.
 *
 * A temporal scale inverts to a `Date` and comes back as epoch milliseconds,
 * for the reason given on {@link isTemporal}. A band scale comes back as its
 * category.
 *
 * @param scale - The scale that positioned the mark.
 * @param pixel - The pixel coordinate read off the element.
 * @returns The domain value, or `null` when the scale cannot invert it.
 */
export function valueAtPixel(
  scale: PlotScale | undefined,
  pixel: number,
): string | number | null {
  if (!scale || !Number.isFinite(pixel))
    return null;

  if (isDiscrete(scale)) {
    const intervals = bandIntervals(scale);
    if (intervals.length === 0)
      return null;
    const containing = intervals.find(i => pixel >= Math.min(i.start, i.end) && pixel <= Math.max(i.start, i.end));
    if (containing)
      return containing.value;
    // Outside every band — pick the nearest centre rather than dropping the
    // point, which is what a half-pixel inset at the edge of the range needs.
    return intervals.reduce((best, current) =>
      Math.abs(current.center - pixel) < Math.abs(best.center - pixel) ? current : best).value;
  }

  const invert = scale.invert;
  if (typeof invert !== 'function')
    return null;

  const inverted = invert(pixel);
  const numeric = toNumber(inverted);
  if (numeric === null)
    return null;
  // Milliseconds, unrounded: a date's precision is its own, and the span of a
  // year's worth of them would otherwise round the time of day away.
  if (inverted instanceof Date)
    return Math.round(numeric);

  const span = scaleSpan(scale);
  // A bar's baseline inverts to a few parts in 1e13 of the span rather than to
  // zero. Snapping is only safe where zero is a value the axis actually draws:
  // on a log axis running to a billion, a millionth is an ordinary number.
  if (span > 0 && Math.abs(numeric) < span * 1e-12 && domainIncludesZero(scale))
    return 0;
  return cleanNumber(numeric, span);
}

/**
 * Maps a rendered fill colour back to the value the colour scale encoded.
 *
 * A cell mark carries its magnitude only in its fill, so a heatmap's z values
 * are unreadable without this. Continuous colour scales expose `invert`;
 * ordinal ones do not, and are matched against the range instead — which is
 * also what turns a series colour into its legend label.
 *
 * @param scale - The plot's colour scale.
 * @param color - The `fill` attribute read off the element.
 * @returns The domain value, or `null` when the colour is not on the scale.
 */
export function valueAtColor(
  scale: PlotScale | undefined,
  color: string | null,
): string | number | null {
  if (!scale || !color)
    return null;

  if (typeof scale.invert === 'function' && isContinuous(scale)) {
    const inverted = scale.invert(color);
    const numeric = toNumber(inverted);
    if (numeric !== null)
      return cleanNumber(numeric, scaleSpan(scale));
  }

  const apply = scale.apply;
  if (typeof apply !== 'function')
    return null;
  const target = normalizeColor(color);
  for (const value of scale.domain) {
    if (normalizeColor(String(apply(value))) === target)
      return asKey(value);
  }
  return null;
}

/**
 * Fits a scale from the axis ticks Plot rendered.
 *
 * This is the fallback for a plot whose `scale` function is gone — one parsed
 * out of saved HTML, or cloned through `innerHTML`. Plot draws every tick as a
 * `<text>` positioned by its own `transform`, in the same pixel space the marks
 * use, so a numeric axis can be recovered from two ticks and a categorical one
 * from all of them.
 *
 * Which of the two an axis is has to be read off the axis rather than guessed
 * from its labels, because guessing is how a chart gets transposed: an axis
 * labelled `10, 100, 1k, 10k` has labels that mostly do not parse as numbers,
 * and reading it as a set of categories turns a scatter plot into a horizontal
 * dot plot whose x values are the y axis's tick text. Plot sets
 * `font-variant="tabular-nums"` on a quantitative axis's labels and not on a
 * categorical one's, which settles it.
 *
 * The result is deliberately shaped like a real {@link PlotScale} so the rest
 * of the adapter cannot tell the difference.
 *
 * @param svg  - The plot's `<svg>`.
 * @param axis - Which axis to fit, matching Plot's `aria-label` prefix.
 * @returns The fitted scale, or `undefined` when the axis cannot be recovered
 *          faithfully — which leaves the chart unbound rather than wrong.
 */
export function deriveScale(svg: Element, axis: 'x' | 'y' | 'fx' | 'fy'): PlotScale | undefined {
  const group = svg.querySelector(`g[aria-label="${axis}-axis tick label"]`);
  if (!group)
    return undefined;

  const along: 'x' | 'y' = axis === 'y' || axis === 'fy' ? 'y' : 'x';
  const ticks: { label: string; pixel: number }[] = [];
  for (const text of Array.from(group.querySelectorAll('text'))) {
    const label = (text.textContent ?? '').trim();
    const pixel = translateOf(text, along);
    if (label && pixel !== null)
      ticks.push({ label, pixel });
  }
  if (ticks.length < 2)
    return undefined;

  const numeric = ticks.map(t => ({ ...t, value: parseTickNumber(t.label) }));
  // Plot's own signal, and only it. Labels that happen to parse as numbers say
  // nothing: a band axis of years is labelled 2020, 2021, 2022, and fitting a
  // line through those turns a bar chart's categories into a continuous axis —
  // which leaves the mark with no categorical axis at all, so it is dropped and
  // the chart never binds.
  const quantitative = group.getAttribute('font-variant') === 'tabular-nums';

  if (quantitative) {
    // A quantitative axis whose labels cannot all be read back is a dead end:
    // the pixel-to-value mapping is exactly what is missing, and there is
    // nothing else in the DOM that carries it.
    if (!numeric.every(t => t.value !== null))
      return undefined;
    const points = numeric as { pixel: number; value: number }[];
    // Two ticks fit a straight line perfectly and say nothing about whether the
    // axis is straight: the collinearity check below has nothing left to test,
    // so a log axis that happened to label only "100" and "1k" — which a short
    // chart does — passed as linear and announced a point drawn at 12 as -728.
    // Three is the fewest that can disagree with a line, so it is the fewest
    // this will fit one through.
    if (points.length < 3)
      return undefined;
    const first = points[0];
    const last = points[points.length - 1];
    if (first.pixel === last.pixel || first.value === last.value)
      return undefined;
    const slope = (last.value - first.value) / (last.pixel - first.pixel);
    const invert = (pixel: unknown): number =>
      first.value + ((toNumber(pixel) ?? first.pixel) - first.pixel) * slope;

    // The straight line through the outermost ticks only describes a linear
    // axis. A log axis puts its ticks at 1, 10, 100 and the same line would
    // read every mark between them as a different number entirely — so the fit
    // is checked against every tick it did not come from, and a scale that
    // fails is not offered at all. The chart is then left unbound, which is the
    // right outcome: no announcement beats a confident wrong one.
    const tolerance = Math.abs(last.value - first.value) * 1e-6;
    for (const point of points.slice(1, -1)) {
      if (Math.abs(invert(point.pixel) - point.value) > tolerance)
        return undefined;
    }

    return {
      type: 'linear',
      domain: [first.value, last.value],
      range: [first.pixel, last.pixel],
      apply: value => first.pixel + ((toNumber(value) ?? first.value) - first.value) / slope,
      invert,
    };
  }

  // Not quantitative: the labels are the categories, whatever they look like.
  const step = Math.abs(ticks[1].pixel - ticks[0].pixel);
  const positions = new Map(ticks.map(t => [t.label, t.pixel]));
  return {
    type: 'point',
    domain: ticks.map(t => t.label),
    range: [ticks[0].pixel, ticks[ticks.length - 1].pixel],
    step,
    apply: value => positions.get(String(value)) ?? Number.NaN,
  };
}

/**
 * Reads one component of the pixel offset an element's own translate applies.
 *
 * Plot positions each tick label with a translate of its own, inside a group
 * that carries a small presentational nudge. Only the element's translate is
 * in the scale's coordinate space, so the group's is deliberately ignored.
 *
 * @param element - The element to read.
 * @param axis    - Which component of the translate to return.
 * @returns The offset, or `null` when the element has no translate.
 */
function translateOf(element: Element, axis: 'x' | 'y'): number | null {
  const translate = parseTranslate(element);
  if (!translate)
    return null;
  return axis === 'x' ? translate[0] : translate[1];
}

/**
 * Parses a rendered tick label back into a number.
 *
 * Plot's default formatter groups thousands -- with a comma or, in some
 * locales, a narrow space -- and writes a negative sign as a Unicode minus,
 * all of which `Number.parseFloat` rejects.
 *
 * @param label - The tick's text content.
 * @returns The number, or `null` when the label is not numeric.
 */
function parseTickNumber(label: string): number | null {
  // A comma is a thousands separator only where it groups three digits. In a
  // locale that writes a decimal comma, `1,5` is one and a half, and dropping
  // the comma would read it as fifteen — a wrong number where refusing to read
  // the axis at all is the right answer.
  const grouped = label.replace(/\s/g, '');
  if (grouped.includes(',') && !/^-?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(grouped.replace(/\u2212/g, '-')))
    return null;
  const cleaned = grouped.replace(/,/g, '').replace(/\u2212/g, '-');
  const match = /^(-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)([yzafpn\u00B5mkMGTPEZY]?)$/.exec(cleaned);
  if (!match)
    return null;
  const parsed = Number.parseFloat(match[1]);
  if (!Number.isFinite(parsed))
    return null;
  const suffix = match[2];
  return suffix ? parsed * (SI_SUFFIXES[suffix] ?? 1) : parsed;
}

/**
 * Coerces a value to a finite number, or `null`.
 *
 * Strings are converted whole rather than parsed from the front. The
 * difference matters: `Number.parseFloat` reads an ISO timestamp as the year,
 * so a date reaching a numeric field would be announced as `2024` — a
 * plausible-looking number that was never in the chart. Refusing it lets the
 * caller fall back or drop the point instead.
 *
 * @param value - The value to coerce.
 * @returns The number, or `null` when the value is not entirely one.
 */
export function toNumber(value: unknown): number | null {
  if (value instanceof Date)
    return Number.isFinite(value.getTime()) ? value.getTime() : null;
  if (typeof value === 'number')
    return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || value.trim() === '')
    return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Renders a domain value as something a MAIDR schema can carry.
 *
 * Dates become ISO strings so they survive `JSON.stringify` and read back the
 * same way on the other side of the `maidr-data` attribute.
 */
export function asKey(value: unknown): string | number {
  // A date at midnight UTC is a day, and is written as Plot's own ticks and
  // tips write one. The clock time is noise in every category otherwise.
  if (value instanceof Date)
    return value.toISOString().replace(/T00:00:00\.000Z$/, '');
  if (typeof value === 'number')
    return value;
  return String(value);
}

/** A colour, spelled one way whether it was written as hex or as `rgb()`. */
export function normalizeColor(color: string): string {
  const written = color.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(written)?.[1];
  if (hex === undefined)
    return written.replace(/\s+/g, '');
  const pairs = hex.length === 3 ? [...hex].map(digit => digit + digit) : hex.match(/../g) ?? [];
  return `rgb(${pairs.map(pair => Number.parseInt(pair, 16)).join(',')})`;
}
