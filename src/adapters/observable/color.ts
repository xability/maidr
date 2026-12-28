/**
 * Reads a value back out of the colour it was drawn in.
 *
 * A continuous colour scale turns a value into one of the few hundred colours
 * an 8-bit ramp has, so a colour stands for a short range of values rather
 * than for one. What this returns is the roundest number in that range: the
 * value itself wherever the data is no finer than the ramp, and otherwise a
 * number a reader of the picture could not tell from it. A colour that stands
 * for a wide range, or for two ranges apart from one another as on a cyclical
 * scheme, says too little to be announced and is not read.
 *
 * Where the mark also writes its value, in a `<title>` or in a label drawn on
 * it, that number is taken instead, once the colour agrees that it is the
 * value.
 */

import type { AxisFormat } from '@type/grammar';
import type { PlotScale } from './types';
import { asKey, cleanNumber, isContinuous, isTemporal, normalizeColor, scaleSpan, toNumber } from './scales';

/** The colour scales that draw a continuous range of values. */
const CONTINUOUS_COLOR = /^(?:linear|pow|sqrt|log|symlog|diverging(?:-.+)?)$/;

/** How many colours of the scale are looked at before narrowing down. */
const SAMPLES = 4096;

/** The widest range, as a share of the domain, one colour may stand for. */
const WIDEST = 0.03;

/** Reads the values of one mark's colours. */
export type ColorReader = (color: string | null, written?: string | null) => number | null;

/**
 * Builds a reader for a colour scale.
 *
 * @param scale - The plot's colour scale.
 * @returns A function from a colour, and whatever text the mark carries, to a
 *          value or `null`; or `null` itself when the scale draws no numbers.
 */
export function colorReader(scale: PlotScale | undefined): ColorReader | null {
  const apply = scale?.apply;
  if (!scale || typeof apply !== 'function' || isTemporal(scale))
    return null;
  const continuous = CONTINUOUS_COLOR.test(scale.type);
  // A threshold scale's colour is a class of values. It names no number, but
  // it can confirm one the mark writes.
  if (!continuous && scale.type !== 'threshold')
    return null;

  const colorOf = (value: number): string => normalizeColor(String(apply(value)));
  const ranges = continuous ? colorRanges(scale, colorOf) : null;
  if (continuous && ranges === null)
    return null;

  return (color, written) => {
    if (!color)
      return null;
    const target = normalizeColor(color);
    for (const number of numbersIn(written ?? '')) {
      if (colorOf(number) === target)
        return number;
    }
    return ranges?.(target) ?? null;
  };
}

/** The values of a mark's colours, one per element. */
export interface Shades {
  values: (number | null)[];
  /** How a value is named, where the colours stand for classes. */
  format?: AxisFormat;
}

/** One coloured element: its colour, and whatever text it carries. */
export interface Shaded {
  color: string | null;
  written?: string | null;
}

/**
 * Reads the colours of a mark as numbers, or else as classes.
 *
 * A category's value is its place in the legend, and a class of a threshold
 * scale's is its place among the classes, lowest first; the format says which
 * one the place stands for, so that is what is announced.
 *
 * @param scale - The plot's colour scale.
 * @param marks - The mark's elements.
 * @returns The values, or `null` when no colour stands for anything.
 */
export function readShades(scale: PlotScale | undefined, marks: readonly Shaded[]): Shades | null {
  const read = colorReader(scale);
  const values = marks.map(({ color, written }) => read?.(color, written) ?? null);
  const classes = colorClasses(scale);
  if (classes && values.includes(null)) {
    const places = marks.map(({ color }) => classes.read(color));
    if (places.some(place => place !== null))
      return { values: places, format: classes.format };
  }
  return values.some(value => value !== null) ? { values } : null;
}

/** What each colour of a scale of classes stands for. */
export interface ColorClasses {
  read: ColorReader;
  names: string[];
  format: AxisFormat;
}

/**
 * Lists what the colours of a categorical or threshold scale stand for.
 *
 * @param scale - The plot's colour scale.
 * @returns The classes, or `null` when the scale has none or draws two of them
 *          in one colour, as a scheme of ten does from the eleventh category.
 */
export function colorClasses(scale: PlotScale | undefined): ColorClasses | null {
  const apply = scale?.apply;
  if (!scale || typeof apply !== 'function')
    return null;
  const classes = scale.type === 'threshold'
    ? thresholdClasses(scale)
    : isContinuous(scale) || CONTINUOUS_COLOR.test(scale.type)
      ? null
      : scale.domain.map(value => ({ value, name: String(asKey(value)) }));
  if (!classes || classes.length === 0)
    return null;
  const colors = classes.map(({ value }) => normalizeColor(String(apply(value))));
  if (new Set(colors).size !== colors.length)
    return null;
  const names = classes.map(({ name }) => name);
  return {
    read: (color) => {
      const place = color ? colors.indexOf(normalizeColor(color)) : -1;
      return place === -1 ? null : place;
    },
    names,
    format: { function: `return ${JSON.stringify(names)}[Math.round(value)] ?? String(value);` },
  };
}

/** The classes between a scale's thresholds, each with a value inside it. */
function thresholdClasses(scale: PlotScale): { value: number; name: string }[] | null {
  const cuts = scale.domain.map(toNumber).filter((cut): cut is number => cut !== null).sort((a, b) => a - b);
  if (cuts.length === 0 || cuts.length !== scale.domain.length || scale.domain.some(cut => cut instanceof Date))
    return null;
  const last = cuts[cuts.length - 1];
  return [
    { value: cuts[0] - 1, name: `below ${cuts[0]}` },
    ...cuts.slice(1).map((cut, index) => ({ value: cuts[index], name: `${cuts[index]} to ${cut}` })),
    { value: last, name: `${last} or more` },
  ];
}

/**
 * The numbers a label holds, as written and, before a percent sign, as shares.
 *
 * @param label - The text a mark carries.
 * @returns The numbers, in the order they are written.
 */
export function numbersIn(label: string): number[] {
  return [...label.matchAll(/([-\u2212]?)(\d[\d,]*(?:\.\d+)?|\.\d+)(?:e([-+]?\d+))?\s*(%?)/gi)].flatMap((match) => {
    const [, sign, digits, exponent, percent] = match;
    const value = (sign ? -1 : 1) * Number(digits.replace(/,/g, '')) * 10 ** Number(exponent ?? 0);
    if (!Number.isFinite(value))
      return [];
    return percent ? [value, value / 100] : [value];
  });
}

/**
 * Looks colours up in a continuous scale.
 *
 * @param scale   - The colour scale.
 * @param colorOf - The colour it draws a value in.
 * @returns A function from a normalized colour to a value or `null`, or `null`
 *          when the scale's domain cannot be walked.
 */
function colorRanges(
  scale: PlotScale,
  colorOf: (value: number) => string,
): ((color: string) => number | null) | null {
  const ends = scale.domain.map(toNumber);
  const low = Math.min(...ends.map(end => end ?? Number.NaN));
  const high = Math.max(...ends.map(end => end ?? Number.NaN));
  if (!(high > low))
    return null;

  // A log scale spends most of its colours on the small end of the domain.
  const byRatio = scale.type.endsWith('log') && !scale.type.endsWith('symlog') && low > 0;
  const at = (index: number): number => {
    if (index <= 0)
      return low;
    if (index >= SAMPLES)
      return high;
    return byRatio ? low * (high / low) ** (index / SAMPLES) : low + (high - low) * index / SAMPLES;
  };

  /** Where each colour was seen, as the first and last sample of each run. */
  const seen = new Map<string, [number, number][]>();
  for (let index = 0; index <= SAMPLES; index++) {
    const color = colorOf(at(index));
    const runs = seen.get(color);
    const last = runs?.[runs.length - 1];
    if (last && last[1] === index - 1)
      last[1] = index;
    else if (runs)
      runs.push([index, index]);
    else
      seen.set(color, [[index, index]]);
  }

  /** The channels of each sample's colour, for finding one between samples. */
  let channels: (number[] | null)[] | null = null;
  /**
   * Where a colour too short-lived to have been sampled is, as a share of the
   * way from one sample to the next. A ramp of many hues changes faster than
   * the samples are apart.
   */
  const between = (target: string): number | null => {
    const wanted = channelsOf(target);
    if (!wanted)
      return null;
    channels ??= Array.from({ length: SAMPLES + 1 }, (_, index) => channelsOf(colorOf(at(index))));
    const near = (sample: number[] | null): boolean =>
      sample !== null && sample.every((channel, index) => Math.abs(channel - wanted[index]) <= 2);
    for (let index = 0; index < SAMPLES; index++) {
      if (!near(channels[index]) || !near(channels[index + 1]))
        continue;
      for (let part = 1; part < 32; part++) {
        if (colorOf(at(index) + (at(index + 1) - at(index)) * part / 32) === target)
          return index + part / 32;
      }
    }
    return null;
  };

  /** Narrows the place a colour changes down between two samples. */
  const edge = (inside: number, outside: number, color: string): number => {
    let [near, far] = [inside, outside];
    for (let step = 0; step < 24; step++) {
      const middle = (near + far) / 2;
      if (colorOf(middle) === color)
        near = middle;
      else
        far = middle;
    }
    return near;
  };

  const read = new Map<string, number | null>();
  return (color) => {
    const known = read.get(color);
    if (known !== undefined)
      return known;
    let value: number | null = null;
    const runs = seen.get(color);
    if (runs) {
      // Rounding can put another colour between two runs of one, a sample or
      // two wide. Runs further apart are two values drawn alike.
      const [first, last] = [runs[0][0], runs[runs.length - 1][1]];
      const from = first === 0 ? low : edge(at(first), at(first - 1), color);
      const to = last === SAMPLES ? high : edge(at(last), at(last + 1), color);
      const share = (last - first) / SAMPLES;
      if (share <= WIDEST) {
        // Unless an author chose it, the domain ends on the least and the
        // greatest value of the data.
        value = first === 0 ? low : last === SAMPLES ? high : roundestBetween(from, to, scaleSpan(scale));
      }
    }
    const place = runs ? null : between(color);
    if (place !== null) {
      const [before, after] = [at(Math.floor(place)), at(Math.ceil(place))];
      const inside = before + (after - before) * (place - Math.floor(place));
      value = roundestBetween(edge(inside, before, color), edge(inside, after, color), scaleSpan(scale));
    }
    read.set(color, value);
    return value;
  };
}

/** The red, green and blue of a normalized colour. */
function channelsOf(color: string): number[] | null {
  const channels = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(color)?.slice(1).map(Number)
    ?? /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(color)?.slice(1).map(channel => Number.parseInt(channel, 16));
  return channels ?? null;
}

/**
 * The number with the fewest digits in a range, nearest its middle.
 *
 * @param from - The low end.
 * @param to   - The high end.
 * @param span - The extent of the scale's domain, for sizing the digits.
 * @returns The number.
 */
export function roundestBetween(from: number, to: number, span: number): number {
  const middle = (from + to) / 2;
  const coarsest = Math.floor(Math.log10(span || Math.abs(middle) || 1)) + 1;
  for (let digits = 0; digits < 12; digits++) {
    const step = 10 ** (coarsest - digits);
    const rounded = Math.round(middle / step) * step;
    if (rounded >= from - span * 1e-9 && rounded <= to + span * 1e-9)
      return cleanNumber(rounded, span);
  }
  return cleanNumber(middle, span);
}
