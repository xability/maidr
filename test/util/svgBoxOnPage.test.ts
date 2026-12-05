/**
 * @jest-environment jsdom
 */

/**
 * `Svg.boxOnPage` measures a shape by its geometry, `getBBox()` through
 * `getScreenCTM()`, rather than by `getBoundingClientRect`, which Firefox
 * answers with half the stroke on every side and Chromium without (#1734).
 *
 * jsdom implements neither `getBBox` nor `getScreenCTM`, so every other test
 * that reaches the helper takes its fallback. These give an element both and
 * pin the path a browser takes: the matrix applied to every corner, its
 * translation included, and the fallback when either cannot be read.
 */

import { afterEach, describe, expect, it } from '@jest/globals';
import { Svg } from '@util/svg';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

/** The rect `getBoundingClientRect` reports, a stroke's width wider than the geometry. */
const PAINTED = { left: 1, right: 2, top: 3, bottom: 4 };

/** A matrix as `getScreenCTM` returns one. */
interface Matrix {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

/**
 * A path in the document whose page rect is {@link PAINTED} and which
 * measures as given.
 * @param measure - What its `getScreenCTM` and `getBBox` answer; left out, it has neither
 * @param measure.matrix - What `getScreenCTM` returns
 * @param measure.bbox - What `getBBox` returns, or throws
 * @returns The element
 */
function shape(measure?: { matrix: Matrix | null; bbox: () => DOMRect }): SVGElement {
  document.body.innerHTML = `<svg xmlns="${SVG_NAMESPACE}"><path/></svg>`;
  const element = document.querySelector('path') as SVGElement;
  Object.assign(element, {
    getBoundingClientRect: () => ({
      ...PAINTED,
      x: PAINTED.left,
      y: PAINTED.top,
      width: PAINTED.right - PAINTED.left,
      height: PAINTED.bottom - PAINTED.top,
      toJSON: () => ({}),
    }),
  });
  if (measure) {
    Object.assign(element, { getScreenCTM: () => measure.matrix, getBBox: measure.bbox });
  }
  return element;
}

/**
 * A box in user units.
 * @param x - Its left edge
 * @param y - Its top edge
 * @param width - Its width
 * @param height - Its height
 * @returns The box
 */
function box(x: number, y: number, width: number, height: number): () => DOMRect {
  return () => ({ x, y, width, height }) as DOMRect;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('Svg.boxOnPage', () => {
  it('should place the geometry by the screen matrix, scale and translation both, not by the painted rect', () => {
    const element = shape({ matrix: { a: 2, b: 0, c: 0, d: 2, e: 100, f: 50 }, bbox: box(10, 20, 30, 40) });

    const edges = Svg.boxOnPage(element);

    expect(edges).toEqual({ left: 120, right: 180, top: 90, bottom: 170 });
  });

  it('should order the edges on a matrix that flips the y axis', () => {
    // A chart drawn with its y running up: user y grows toward the top of the page.
    const element = shape({ matrix: { a: 1, b: 0, c: 0, d: -1, e: 0, f: 300 }, bbox: box(10, 20, 30, 40) });

    const edges = Svg.boxOnPage(element);

    expect(edges).toEqual({ left: 10, right: 40, top: 240, bottom: 280 });
  });

  it('should bound a rotated shape by all four of its corners', () => {
    // A quarter turn: x on the page comes from -y, y on the page from x.
    const element = shape({ matrix: { a: 0, b: 1, c: -1, d: 0, e: 0, f: 0 }, bbox: box(10, 20, 30, 40) });

    const edges = Svg.boxOnPage(element);

    expect(edges).toEqual({ left: -60, right: -20, top: 10, bottom: 40 });
  });

  it('should fall back to the page rect when getBBox throws', () => {
    const element = shape({
      matrix: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
      bbox: () => {
        throw new Error('cannot measure');
      },
    });

    const edges = Svg.boxOnPage(element);

    expect(edges).toEqual(PAINTED);
  });

  it('should fall back to the page rect when there is no screen matrix', () => {
    const element = shape({ matrix: null, bbox: box(10, 20, 30, 40) });

    const edges = Svg.boxOnPage(element);

    expect(edges).toEqual(PAINTED);
  });

  it('should fall back to the page rect for an element that cannot be measured at all', () => {
    const element = shape();

    const edges = Svg.boxOnPage(element);

    expect(edges).toEqual(PAINTED);
  });
});
