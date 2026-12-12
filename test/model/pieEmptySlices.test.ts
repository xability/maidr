/**
 * @jest-environment jsdom
 */

/**
 * A pie whose empty slices draw no wedge (`domMapping.emptyPoints`, #1916).
 *
 * AnyChart draws three wedges for `[1, 0, 3, 2]` and for `[1, null, 3, 2]`.
 * Without the hint the pie reads exactly as before: one wedge per slice or no
 * highlight. With it, the wedges are paired with the slices that sweep an
 * angle, and a slice of 0 or with no value outlines nothing.
 */

import type { MaidrLayer, PiePoint } from '@type/grammar';
import type { TraceState } from '@type/state';
import { describe, expect, it } from '@jest/globals';
import { PieTrace } from '@model/pie';
import { PieDirection, TraceType } from '@type/grammar';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

/**
 * Renders one wedge per label under `#pie`, each carrying its label.
 *
 * @param labels - The slices that draw a wedge, in drawn order
 */
function renderWedges(labels: string[]): void {
  document.body.innerHTML = '';
  const svg = document.createElementNS(SVG_NAMESPACE, 'svg');
  const group = document.createElementNS(SVG_NAMESPACE, 'g');
  group.setAttribute('id', 'pie');
  for (const label of labels) {
    const wedge = document.createElementNS(SVG_NAMESPACE, 'path');
    wedge.setAttribute('data-slice', label);
    group.appendChild(wedge);
  }
  svg.appendChild(group);
  document.body.appendChild(svg);
}

/**
 * A pie layer over `data`, pointed at `#pie path`.
 *
 * @param data - The slices, in drawn order
 * @param emptyPoints - The hint, omitted when absent
 * @returns The layer
 */
function pieLayer(data: PiePoint[], emptyPoints?: 'drawn' | 'omitted'): MaidrLayer {
  return {
    id: 'slices',
    type: TraceType.PIE,
    selectors: '#pie path',
    axes: { x: { label: 'Fruit' }, y: { label: 'Units' } },
    data,
    ...(emptyPoints ? { domMapping: { emptyPoints } } : {}),
  };
}

const WITH_ZERO: PiePoint[] = [
  { x: 'a', y: 1 },
  { x: 'b', y: 0 },
  { x: 'c', y: 3 },
  { x: 'd', y: 2 },
];

/** What the trace outlines at each slice of its walk: a wedge's label, `null` for none. */
function outlinedAt(trace: PieTrace, count: number): (string | null)[] {
  return Array.from({ length: count }, (_, col) => {
    trace.moveToIndex(0, col);
    const state = trace.state as TraceState;
    if (state.empty || state.highlight.empty) {
      return null;
    }
    const elements = state.highlight.elements;
    const element = Array.isArray(elements) ? elements[0] : elements;
    // A placeholder is not in the document and outlines nothing.
    return element?.isConnected ? element.getAttribute('data-slice') : null;
  });
}

describe('pie empty slices', () => {
  it('outlines nothing at all without the hint when a 0 draws no wedge', () => {
    renderWedges(['a', 'c', 'd']);

    const trace = new PieTrace(pieLayer(WITH_ZERO));

    expect(outlinedAt(trace, 4)).toEqual([null, null, null, null]);
    expect(document.querySelectorAll('[data-maidr-owned]')).toHaveLength(0);
  });

  it('pairs the wedges with the slices that sweep an angle under the hint', () => {
    renderWedges(['a', 'c', 'd']);

    const trace = new PieTrace(pieLayer(WITH_ZERO, 'omitted'));

    expect(outlinedAt(trace, 4)).toEqual(['a', null, 'c', 'd']);
  });

  it('gives a slice of 0 a hidden placeholder that is not in the chart', () => {
    renderWedges(['a', 'c', 'd']);
    const trace = new PieTrace(pieLayer(WITH_ZERO, 'omitted'));

    trace.moveToIndex(0, 1);
    const state = trace.state as TraceState;

    if (state.empty || state.highlight.empty) {
      throw new Error('expected the placeholder as the highlight');
    }
    const element = state.highlight.elements as SVGElement;
    expect(element.isConnected).toBe(false);
    expect(element.getAttribute('visibility')).toBe('hidden');
    expect(element.hasAttribute('data-maidr-owned')).toBe(true);
  });

  it('pairs the wedges past a slice with no value, which is announced as missing', () => {
    renderWedges(['a', 'c', 'd']);
    const data: PiePoint[] = [
      { x: 'a', y: 1 },
      { x: 'b', y: Number.NaN },
      { x: 'c', y: 3 },
      { x: 'd', y: 2 },
    ];

    const trace = new PieTrace(pieLayer(data, 'omitted'));

    expect(outlinedAt(trace, 4)).toEqual(['a', null, 'c', 'd']);
  });

  it('pairs in drawn order before a counterclockwise pie is walked backwards', () => {
    renderWedges(['a', 'c', 'd']);

    const trace = new PieTrace({
      ...pieLayer(WITH_ZERO, 'omitted'),
      direction: PieDirection.COUNTERCLOCKWISE,
    });

    // The walk is d, c, b, a.
    expect(outlinedAt(trace, 4)).toEqual(['d', 'c', null, 'a']);
  });

  it('pairs one wedge per slice as before when every slice draws one', () => {
    renderWedges(['a', 'b', 'c', 'd']);

    const trace = new PieTrace(pieLayer(WITH_ZERO, 'omitted'));

    expect(outlinedAt(trace, 4)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('declines, and removes its copies, when the wedges are neither count', () => {
    renderWedges(['a', 'c']);

    const trace = new PieTrace(pieLayer(WITH_ZERO, 'omitted'));

    expect(outlinedAt(trace, 4)).toEqual([null, null, null, null]);
    expect(document.querySelectorAll('[data-maidr-owned]')).toHaveLength(0);
  });

  it('reads a hint of drawn as no hint at all', () => {
    renderWedges(['a', 'c', 'd']);

    const trace = new PieTrace(pieLayer(WITH_ZERO, 'drawn'));

    expect(outlinedAt(trace, 4)).toEqual([null, null, null, null]);
  });
});
