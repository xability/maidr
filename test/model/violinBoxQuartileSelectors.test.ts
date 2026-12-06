/**
 * @jest-environment jsdom
 */
import type { BoxSelector, MaidrLayer } from '@type/grammar';
import type { TraceState } from '@type/state';
import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { ViolinBoxTrace } from '@model/violinBox';
import { Orientation, TraceType } from '@type/grammar';
import { Svg } from '@util/svg';

/**
 * seaborn's `violinplot(inner="quart")` draws each violin's quartiles as
 * three lines and no box, so py-maidr (xability/py-maidr#978) leaves `iq`
 * empty and names the lines under `q1`, `q2` and `q3`, the keys the box
 * trace reads. The violin box read only `iq` for its 25% and 75% stops, so
 * both were announced with nothing outlined.
 *
 * jsdom measures nothing, so each element is given its box by hand, as the
 * chart laid it out.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Puts an element in the chart with a fixed measured box.
 * @param id - Its id, which the selector names
 * @param box - What `getBBox` reports
 * @param getBBox - The measuring function, when a test counts the calls
 * @returns The element
 */
function place(id: string, box: Box, getBBox: () => Box = () => ({ ...box })): SVGElement {
  const element = document.createElementNS(SVG_NS, 'path');
  element.setAttribute('id', id);
  element.setAttribute('style', 'stroke: #3d3d3d; stroke-width: 2px; fill: none');
  Object.defineProperty(element, 'getBBox', { value: getBBox, configurable: true });
  document.querySelector('g')?.appendChild(element);
  return element;
}

/**
 * A layer of one violin's box, with seaborn's three quartile lines unless a
 * test names otherwise.
 * @param selector - The fields that differ from a quartile-lines selector
 * @param orientation - Which way the violin stands
 * @returns The layer
 */
function layer(
  selector: Partial<BoxSelector>,
  orientation = Orientation.VERTICAL,
): MaidrLayer {
  return {
    id: 'violin-box',
    type: TraceType.VIOLIN_BOX,
    title: 'Violins',
    orientation,
    axes: { x: { label: 'g' }, y: { label: 'y' } },
    data: [{ z: 'a', lowerOutliers: [], min: -2.3, q1: -0.6, q2: -0.1, q3: 0.4, max: 1.5, upperOutliers: [] }],
    selectors: [{
      lowerOutliers: [],
      min: '',
      iq: '',
      q1: '#q1',
      q2: '#q2',
      q3: '#q3',
      max: '',
      upperOutliers: [],
      ...selector,
    }],
  } as MaidrLayer;
}

/**
 * What the highlight marks at a section of the one violin.
 * @param trace - The trace
 * @param section - The section's index: 0 minimum, 1 25%, 2 50%, 3 75%, 4 maximum
 * @param orientation - Which way the violin stands
 * @returns The marked element
 */
function markedAt(trace: ViolinBoxTrace, section: number, orientation = Orientation.VERTICAL): SVGElement {
  if (orientation === Orientation.VERTICAL) {
    trace.moveToIndex(section, 0);
  } else {
    trace.moveToIndex(0, section);
  }
  const state: TraceState = trace.state;
  if (state.empty || state.highlight.empty) {
    throw new Error(`nothing is marked at section ${section}`);
  }
  const [element] = [state.highlight.elements].flat();
  return element;
}

/**
 * Where a derived edge is drawn.
 * @param line - The `<line>`
 * @returns Its two ends
 */
function ends(line: SVGElement): number[] {
  return ['x1', 'y1', 'x2', 'y2'].map(name => Number(line.getAttribute(name)));
}

/**
 * Places seaborn's three quartile lines of a vertical violin.
 * @returns The lines, 25% first
 */
function verticalLines(): [SVGElement, SVGElement, SVGElement] {
  return [
    place('q1', { x: 90, y: 120, width: 20, height: 0 }),
    place('q2', { x: 85, y: 100, width: 30, height: 0 }),
    place('q3', { x: 92, y: 80, width: 16, height: 0 }),
  ];
}

describe('a violin box whose selectors name its quartiles', () => {
  beforeEach(() => {
    document.body.innerHTML = `<svg xmlns="${SVG_NS}"><g></g></svg>`;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('outlines a copy of each quartile line at its own stop on an upright violin', () => {
    const [q1, q2, q3] = verticalLines();
    const trace = new ViolinBoxTrace(layer({}));

    const lower = markedAt(trace, 1);
    const median = markedAt(trace, 2);
    const upper = markedAt(trace, 3);

    expect(lower.previousElementSibling).toBe(q1);
    expect(median.previousElementSibling).toBe(q2);
    expect(upper.previousElementSibling).toBe(q3);
    for (const copy of [lower, median, upper]) {
      expect(Svg.isOwned(copy)).toBe(true);
      expect(copy.getAttribute('visibility')).toBe('hidden');
    }
  });

  test('outlines a copy of each quartile line at its own stop on a violin lying on its side', () => {
    const q1 = place('q1', { x: 80, y: 90, width: 0, height: 20 });
    const q2 = place('q2', { x: 100, y: 85, width: 0, height: 30 });
    const q3 = place('q3', { x: 120, y: 92, width: 0, height: 16 });
    const trace = new ViolinBoxTrace(layer({}, Orientation.HORIZONTAL));

    const lower = markedAt(trace, 1, Orientation.HORIZONTAL);
    const median = markedAt(trace, 2, Orientation.HORIZONTAL);
    const upper = markedAt(trace, 3, Orientation.HORIZONTAL);

    expect(lower.previousElementSibling).toBe(q1);
    expect(median.previousElementSibling).toBe(q2);
    expect(upper.previousElementSibling).toBe(q3);
  });

  test('pairs each copy with the line it was made of', () => {
    const [q1, q2, q3] = verticalLines();
    const trace = new ViolinBoxTrace(layer({}));

    const originals = trace.getAllOriginalElements();

    expect(originals).toEqual(expect.arrayContaining([q1, q2, q3]));
  });

  test('gives the quartile lines as the inner box\'s drawn shape', () => {
    const [q1, q2, q3] = verticalLines();
    const trace = new ViolinBoxTrace(layer({}));

    const geometry = trace.getGeometryElements();

    expect(geometry).toEqual(expect.arrayContaining([q1, q2, q3]));
  });

  test('outlines nothing of the chart at a minimum and maximum whose selectors are empty', () => {
    verticalLines();
    const trace = new ViolinBoxTrace(layer({}));

    const minimum = markedAt(trace, 0);
    const maximum = markedAt(trace, 4);

    expect(minimum.isConnected).toBe(false);
    expect(maximum.isConnected).toBe(false);
  });

  test('removes the copies on dispose and leaves the lines', () => {
    const lines = verticalLines();
    const trace = new ViolinBoxTrace(layer({}));

    trace.dispose();

    expect(document.querySelectorAll('[data-maidr-owned]')).toHaveLength(0);
    expect(lines.every(line => line.isConnected)).toBe(true);
  });
});

describe('a violin box that names the box spanning its quartiles', () => {
  beforeEach(() => {
    document.body.innerHTML = `<svg xmlns="${SVG_NS}"><g></g></svg>`;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('outlines the box\'s lower and upper edges on an upright violin, as before', () => {
    place('iq', { x: 96, y: 80, width: 8, height: 40 });
    place('q2', { x: 98, y: 98, width: 4, height: 4 });
    const trace = new ViolinBoxTrace(layer({ iq: '#iq', q1: undefined, q3: undefined }));

    const lower = markedAt(trace, 1);
    const upper = markedAt(trace, 3);

    expect(lower.tagName).toBe('line');
    expect(ends(lower)).toEqual([96, 120, 104, 120]);
    expect(upper.tagName).toBe('line');
    expect(ends(upper)).toEqual([96, 80, 104, 80]);
  });

  test('outlines the box\'s left and right edges on a violin lying on its side, as before', () => {
    place('iq', { x: 80, y: 96, width: 40, height: 8 });
    place('q2', { x: 98, y: 98, width: 4, height: 4 });
    const trace = new ViolinBoxTrace(layer({ iq: '#iq', q1: undefined, q3: undefined }, Orientation.HORIZONTAL));

    const lower = markedAt(trace, 1, Orientation.HORIZONTAL);
    const upper = markedAt(trace, 3, Orientation.HORIZONTAL);

    expect(ends(lower)).toEqual([80, 96, 80, 104]);
    expect(ends(upper)).toEqual([120, 96, 120, 104]);
  });

  test('outlines the named lines rather than the box when it names both, and does not measure the box for them', () => {
    const iqBox = { x: 96, y: 80, width: 8, height: 40 };
    const measureBox = jest.fn(() => ({ ...iqBox }));
    place('iq', iqBox, measureBox);
    const [q1, , q3] = verticalLines();
    const trace = new ViolinBoxTrace(layer({ iq: '#iq' }));

    const lower = markedAt(trace, 1);
    const upper = markedAt(trace, 3);

    expect(lower.previousElementSibling).toBe(q1);
    expect(upper.previousElementSibling).toBe(q3);
    expect(measureBox).not.toHaveBeenCalled();
  });

  test('takes both stops from the box when only one quartile is named', () => {
    place('iq', { x: 96, y: 80, width: 8, height: 40 });
    verticalLines();
    const trace = new ViolinBoxTrace(layer({ iq: '#iq', q3: undefined }));

    const lower = markedAt(trace, 1);
    const upper = markedAt(trace, 3);

    expect(ends(lower)).toEqual([96, 120, 104, 120]);
    expect(ends(upper)).toEqual([96, 80, 104, 80]);
  });

  test('takes both stops from the box when the named quartiles match nothing', () => {
    place('iq', { x: 96, y: 80, width: 8, height: 40 });
    place('q2', { x: 98, y: 98, width: 4, height: 4 });
    const trace = new ViolinBoxTrace(layer({ iq: '#iq', q1: '#missing-q1', q3: '#missing-q3' }));

    const lower = markedAt(trace, 1);
    const upper = markedAt(trace, 3);

    expect(ends(lower)).toEqual([96, 120, 104, 120]);
    expect(ends(upper)).toEqual([96, 80, 104, 80]);
  });

  test('outlines nothing of the chart at the quartiles when neither the box nor the lines match', () => {
    place('q2', { x: 98, y: 98, width: 4, height: 4 });
    const trace = new ViolinBoxTrace(layer({ q1: '#missing-q1', q3: '#missing-q3' }));

    const lower = markedAt(trace, 1);
    const upper = markedAt(trace, 3);

    expect(lower.isConnected).toBe(false);
    expect(upper.isConnected).toBe(false);
  });
});
