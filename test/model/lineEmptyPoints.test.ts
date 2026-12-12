/**
 * @jest-environment jsdom
 */

/**
 * A line-family series whose missing points draw no mark
 * (`domMapping.emptyPoints`, #1916).
 *
 * AnyChart draws three markers for `[1, null, 3, 2.5]`, on a Cartesian line,
 * a radar and a polar line alike, and three wedges on a polar column. Without
 * the hint the series reads exactly as before: three marks for four points is
 * not one per point, so the marks are not paired with the points. With it,
 * each mark goes to the next point that has a value, and a gap outlines
 * nothing.
 */

import type { LinePoint, MaidrLayer } from '@type/grammar';
import type { TraceState } from '@type/state';
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { LineTrace } from '@model/line';
import { RadarTrace } from '@model/radar';
import { PieDirection, TraceType } from '@type/grammar';

const WITH_GAP: LinePoint[] = [
  { x: 'a', y: 1 },
  { x: 'b', y: null },
  { x: 'c', y: 3 },
  { x: 'd', y: 2.5 },
];

/**
 * Puts one marker per label in the document, in the order given, each
 * carrying its label: AnyChart's markers, a filled arc path each.
 *
 * @param labels - The points that draw a marker, in drawn order
 */
function renderMarkers(labels: string[]): void {
  const markers = labels
    .map((label, i) => `<path class="pt" data-point="${label}" fill="red" d="M ${10 + 20 * i} 50 a 4 4 0 1 1 0.1 0 Z"></path>`)
    .join('');
  document.body.innerHTML = `
    <svg id="chart" xmlns="http://www.w3.org/2000/svg">
      <g id="series">${markers}</g>
    </svg>`;
}

/**
 * A layer over `data`, pointed at the markers.
 *
 * @param data - The series' points
 * @param domMapping - The layer's hints, omitted when absent
 * @param type - The layer type
 * @returns The layer
 */
function layer(
  data: LinePoint[],
  domMapping?: MaidrLayer['domMapping'],
  type: TraceType = TraceType.LINE,
): MaidrLayer {
  return {
    id: 'series',
    type,
    axes: { x: { label: 'Category' }, y: { label: 'Value' } },
    selectors: ['#series path.pt'],
    ...(domMapping ? { domMapping } : {}),
    data: [data],
  };
}

/**
 * What the trace outlines at each column: the label of the chart's own
 * marker, `'own'` for an element the trace made itself, `null` for nothing.
 *
 * @param trace - The trace to read
 * @param count - The number of columns
 * @returns One entry per column
 */
function outlinedAt(trace: LineTrace, count: number): (string | null)[] {
  return Array.from({ length: count }, (_, col) => {
    trace.moveToIndex(0, col);
    const state = trace.state as TraceState;
    if (state.empty || state.highlight.empty) {
      return null;
    }
    const elements = state.highlight.elements;
    const element = Array.isArray(elements) ? elements[0] : elements;
    if (element === undefined) {
      return null;
    }
    return element.getAttribute('data-point') ?? 'own';
  });
}

/** Whether this file put the `SVGPathElement` shim in place. */
let shimmed = false;

beforeAll(() => {
  // jsdom implements none of the per-tag SVG interfaces, so the
  // `instanceof SVGPathElement` the fallback asks of each marker would throw.
  // Answer it by tag, as a browser would.
  if ('SVGPathElement' in globalThis) {
    return;
  }
  shimmed = true;
  Object.defineProperty(globalThis, 'SVGPathElement', {
    configurable: true,
    writable: true,
    value: class SVGPathElementShim {
      public static [Symbol.hasInstance](value: unknown): boolean {
        return value instanceof SVGElement && value.tagName === 'path';
      }
    },
  });
});

afterAll(() => {
  if (shimmed) {
    delete (globalThis as { SVGPathElement?: unknown }).SVGPathElement;
  }
});

describe('line empty points', () => {
  it('outlines no point on its own marker without the hint', () => {
    renderMarkers(['a', 'c', 'd']);

    const trace = new LineTrace(layer(WITH_GAP));

    // The fallback reads the markers' outlines as vertices and draws circles
    // of its own, a marker's radius away from the marks.
    expect(outlinedAt(trace, 4)).toEqual(['own', null, 'own', 'own']);
  });

  it('pairs the markers with the points that have a value under the hint', () => {
    renderMarkers(['a', 'c', 'd']);

    const trace = new LineTrace(layer(WITH_GAP, { emptyPoints: 'omitted' }));

    expect(outlinedAt(trace, 4)).toEqual(['a', null, 'c', 'd']);
  });

  it('holds no element for the gap, so hovering cannot land on it', () => {
    renderMarkers(['a', 'c', 'd']);

    const trace = new LineTrace(layer(WITH_GAP, { emptyPoints: 'omitted' }));

    expect(trace.getAllHighlightElements().map(element => element.getAttribute('data-point')))
      .toEqual(['a', 'c', 'd']);
  });

  it('pairs in drawn order on a series the chart draws reversed', () => {
    // The payload is in drawn order reversed (`pointOrder: 'reverse'`), so the
    // first marker in the document is the last point listed.
    renderMarkers(['a', 'c', 'd']);
    const listed = [...WITH_GAP].reverse();

    const trace = new LineTrace(layer(listed, { pointOrder: 'reverse', emptyPoints: 'omitted' }));

    expect(outlinedAt(trace, 4)).toEqual(['d', 'c', null, 'a']);
  });

  it('pairs one marker per point as before when every point draws one', () => {
    renderMarkers(['a', 'b', 'c', 'd']);

    const trace = new LineTrace(layer(WITH_GAP, { emptyPoints: 'omitted' }));

    expect(outlinedAt(trace, 4)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('falls back as without the hint when the markers are neither count', () => {
    renderMarkers(['a', 'c']);
    const without = outlinedAt(new LineTrace(layer(WITH_GAP)), 4);
    renderMarkers(['a', 'c']);

    const trace = new LineTrace(layer(WITH_GAP, { emptyPoints: 'omitted' }));

    expect(outlinedAt(trace, 4)).toEqual(without);
    expect(outlinedAt(trace, 4)).not.toContain('a');
  });

  it('pairs a radar\'s markers with its spokes that have a value', () => {
    renderMarkers(['a', 'c', 'd']);

    const trace = new RadarTrace(layer(WITH_GAP, { emptyPoints: 'omitted' }, TraceType.RADAR));

    expect(outlinedAt(trace, 4)).toEqual(['a', null, 'c', 'd']);
  });

  it('pairs a counterclockwise radar in drawn order before it is walked turned round', () => {
    renderMarkers(['a', 'c', 'd']);
    const trace = new RadarTrace({
      ...layer(WITH_GAP, { emptyPoints: 'omitted' }, TraceType.POLAR_AREA),
      direction: PieDirection.COUNTERCLOCKWISE,
    });

    const outlined = outlinedAt(trace, 4);

    // The spokes are walked d, c, b, a; each still outlines its own mark.
    expect(outlined).toEqual(['d', 'c', null, 'a']);
  });
});
