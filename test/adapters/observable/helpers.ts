/**
 * Test harness for the Observable Plot adapter.
 *
 * Mounts a captured chart from {@link FIXTURES} into a fresh JSDOM document
 * and, unless a test is exercising the fallback path, gives it back the
 * `scale` function Plot hangs off the node it returns.
 *
 * That function is rebuilt here rather than captured, because it is a closure.
 * The rebuild is the same arithmetic d3 does — a linear scale interpolates
 * between the domain and the range, a band scale looks its category up — and
 * it is checked by the assertions rather than trusted: every fixture's pixel
 * coordinates came from the real Plot, so a scale that did not match Plot's
 * would recover values that are not the data the chart was drawn from, and
 * every test would fail.
 */

import type { Fixture, FixtureScaleSpec } from './fixtures';
import { JSDOM } from 'jsdom';
import { FIXTURES } from './fixtures';

/** A mounted fixture, ready to hand to the adapter. */
export interface MountedFixture {
  /** The JSDOM window, for tests that need `CustomEvent` or an observer. */
  dom: JSDOM;
  document: Document;
  /** The chart's root — a `<figure>` when the fixture has one, else the `<svg>`. */
  element: Element;
  /** The chart's `<svg>`, which is what selectors are scoped to. */
  svg: Element;
}

/**
 * Mounts a captured chart into a fresh document.
 *
 * @param key         - Which fixture to mount.
 * @param withScales  - When `false`, the chart is mounted without Plot's
 *                      `scale` function, as one revived from saved HTML would
 *                      be. Defaults to `true`.
 * @returns The mounted chart.
 */
export function mountFixture(key: keyof typeof FIXTURES, withScales = true): MountedFixture {
  const fixture: Fixture = FIXTURES[key];
  const dom = new JSDOM(`<!doctype html><body><div id="host">${fixture.html}</div></body>`);
  const { document } = dom.window;
  const host = document.querySelector('#host');
  const element = host?.firstElementChild;
  const svg = element?.tagName.toLowerCase() === 'svg' ? element : element?.querySelector('svg');
  if (!element || !svg)
    throw new Error(`fixture "${String(key)}" did not mount`);

  if (withScales)
    attachScales(element, fixture.scales);
  if (fixture.indices !== undefined)
    attachDatumIndices(svg, path => fixture.indices?.[path]);
  else if (fixture.samples !== undefined)
    attachDatumIndices(svg, () => Array.from({ length: fixture.samples ?? 0 }, (_, index) => index));

  return { dom, document, element, svg };
}

/**
 * Gives each mark path back the datum indices Plot bound to it.
 *
 * Plot leaves `__data__` on the element, and markup cannot carry it — so
 * without this the adapter cannot tell how many samples a path was drawn
 * from, and every check that compares the two is unreachable from a fixture.
 * Only the mark groups are touched; an axis group's paths are tick marks and
 * were stripped when the fixture was captured.
 *
 * @param svg     - The mounted chart.
 * @param indices - The indices of the nth mark path.
 */
function attachDatumIndices(svg: Element, indices: (path: number) => number[] | undefined): void {
  let count = 0;
  for (const group of svg.querySelectorAll('g[aria-label]')) {
    if (/axis|label|grid|frame/.test(group.getAttribute('aria-label') ?? ''))
      continue;
    for (const path of group.querySelectorAll('path'))
      (path as Element & { __data__?: unknown }).__data__ = indices(count++);
  }
}

/**
 * Gives an element the `scale` function Plot would have put there.
 *
 * @param element - The chart's root element.
 * @param specs   - The captured scale descriptors.
 */
export function attachScales(element: Element, specs: Record<string, FixtureScaleSpec>): void {
  const built = new Map<string, unknown>();
  for (const [name, spec] of Object.entries(specs))
    built.set(name, buildScale(spec));

  Object.defineProperty(element, 'scale', {
    configurable: true,
    value: (name: string) => built.get(name),
  });
}

/**
 * Rebuilds one scale's `apply` and `invert` from its description.
 *
 * @param spec - The captured descriptor.
 * @returns The descriptor with its functions restored.
 */
function buildScale(spec: FixtureScaleSpec): Record<string, unknown> {
  const scale: Record<string, unknown> = { ...spec };
  delete scale.positions;
  delete scale.colors;
  delete scale.ramp;

  if (spec.positions) {
    // Dates on a band axis are captured as the ISO strings they serialise to.
    const isDate = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d\d-\d\dT.*Z$/.test(value);
    const positions = new Map(spec.domain.map((value, index) => [value, spec.positions?.[index]]));
    scale.domain = spec.domain.map(value => isDate(value) ? new Date(value) : value);
    scale.apply = (value: unknown) =>
      positions.get(value instanceof Date ? value.toISOString() : value as string | number);
    return scale;
  }

  if (spec.type === 'projection') {
    const [x, y, x1, y1] = spec.range as number[];
    return {
      apply: ([lon, lat]: number[]) => [x + lon * (x1 - x), y + lat * (y1 - y)],
      invert: ([px, py]: number[]) => [(px - x) / (x1 - x), (py - y) / (y1 - y)],
    };
  }

  if (spec.type === 'threshold') {
    const steps = spec.domain as number[];
    scale.apply = (value: unknown) => spec.colors?.[steps.filter(step => Number(value) >= step).length];
    return scale;
  }

  if (spec.colors) {
    const colors = new Map(spec.domain.map((value, index) => [value, spec.colors?.[index]]));
    scale.apply = (value: unknown) => colors.get(value as string | number);
    return scale;
  }

  if (spec.ramp) {
    const [from, to] = spec.ramp.map(colour => (colour.match(/\d+/g) ?? []).map(Number));
    const [low, high] = spec.domain as number[];
    scale.apply = (value: unknown) => {
      const at = (Number(value) - low) / (high - low);
      return `rgb(${from.map((channel, i) => Math.round(channel + (to[i] - channel) * at)).join(', ')})`;
    };
    return scale;
  }

  const [r0, r1] = spec.range as number[];

  // A temporal scale's domain serialises as ISO strings and inverts to a Date,
  // which is the shape the adapter checks for.
  if (spec.type === 'utc' || spec.type === 'time') {
    const d0 = new Date(spec.domain[0] as string).getTime();
    const d1 = new Date(spec.domain[spec.domain.length - 1] as string).getTime();
    scale.domain = [new Date(d0), new Date(d1)];
    scale.apply = (value: unknown) => r0 + (Number(value) - d0) / (d1 - d0) * (r1 - r0);
    scale.invert = (pixel: unknown) =>
      new Date(d0 + ((pixel as number) - r0) / (r1 - r0) * (d1 - d0));
    return scale;
  }

  const [d0, d1] = spec.domain as number[];

  // A `pow` scale interpolates in the exponent, which is how Plot sizes a
  // radius: `r` defaults to a square root, so a bin holding five of nine
  // points is drawn at 10·√(5/9) rather than at five ninths of the range.
  // Rebuilt linearly, a hexbin's counts come back as 6.71 and 4.24.
  if (spec.type === 'pow') {
    const e = spec.exponent ?? 1;
    const signed = (value: number): number => Math.sign(value) * Math.abs(value) ** e;
    const p0 = signed(d0);
    const p1 = signed(d1);
    scale.apply = (value: unknown) =>
      r0 + (signed(Number(value)) - p0) / (p1 - p0) * (r1 - r0);
    scale.invert = (pixel: unknown) => {
      const at = p0 + ((pixel as number) - r0) / (r1 - r0) * (p1 - p0);
      return Math.sign(at) * Math.abs(at) ** (1 / e);
    };
    return scale;
  }

  // A log scale interpolates in the exponent, which is exactly what the
  // adapter's tick-derived fallback cannot do — so building it faithfully here
  // is what lets a test tell the two paths apart.
  if (spec.type === 'log') {
    const l0 = Math.log(d0);
    const l1 = Math.log(d1);
    scale.apply = (value: unknown) => r0 + (Math.log(Number(value)) - l0) / (l1 - l0) * (r1 - r0);
    scale.invert = (pixel: unknown) =>
      Math.exp(l0 + ((pixel as number) - r0) / (r1 - r0) * (l1 - l0));
    return scale;
  }

  scale.apply = (value: unknown) => r0 + ((value as number) - d0) / (d1 - d0) * (r1 - r0);
  scale.invert = (pixel: unknown) => d0 + ((pixel as number) - r0) / (r1 - r0) * (d1 - d0);
  return scale;
}
