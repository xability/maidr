/**
 * @jest-environment jsdom
 */
import type { LinePoint, MaidrLayer, SmoothPoint } from '@type/grammar';
import { beforeEach, describe, expect, test } from '@jest/globals';
import { LineTrace } from '@model/line';
import { SmoothTraceSvgXY } from '@model/smoothSvgXY';
import { TraceType } from '@type/grammar';

/**
 * A marked matplotlib line whose selector also matches the marker template.
 *
 * matplotlib writes a marked line's marker shape into a `<defs>` inside the
 * line's own group, so py-maidr's `g[id='maidr-…'] path` matches the stroke
 * and that template. Path parsing already left the template out (4.18.1),
 * but the element-per-point reading ran first and took any matches that
 * numbered the points as their marks: on `plt.plot([0, 1], [1, 2],
 * marker='o')`, measured in Chromium, point 1 outlined the whole stroke and
 * point 2 the template, which draws nothing.
 */

type Cell = SVGElement | SVGElement[];

/** The group matplotlib 3.11 writes for a marked line, stroke first. */
const MARKED_LINE = `
  <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
    <g id="maidr-a">
      <path d="M 73.83 295.49 L 398.49 53.57" style="fill: none; stroke: #1f77b4"></path>
      <defs><path id="m1" d="M 0 3 C 1.59 3 3 1.59 3 0 C 3 -1.59 1.59 -3 0 -3 z"></path></defs>
      <g>
        <use xlink:href="#m1" x="73.83" y="295.49"></use>
        <use xlink:href="#m1" x="398.49" y="53.57"></use>
      </g>
    </g>
  </svg>`;

const SELECTOR = 'g[id=\'maidr-a\'] path';

/**
 * jsdom implements none of the per-tag SVG interfaces, so the
 * `instanceof SVGPathElement` test path parsing runs would throw. Answer it
 * by tag, as a browser would.
 */
function defineSvgPathElement(): void {
  if ('SVGPathElement' in globalThis) {
    return;
  }
  Object.defineProperty(globalThis, 'SVGPathElement', {
    configurable: true,
    writable: true,
    value: class SVGPathElementShim {
      public static [Symbol.hasInstance](value: unknown): boolean {
        return value instanceof SVGElement && value.tagName === 'path';
      }
    },
  });
}

function highlightsOf(trace: LineTrace): Cell[][] | null {
  return (trace as unknown as { highlightValues: Cell[][] | null }).highlightValues;
}

/** Each column's element: its tag, centre, and whether it sits in `<defs>`. */
function marks(trace: LineTrace): { tag: string; cx: number; cy: number; inDefs: boolean }[] {
  return (highlightsOf(trace)?.[0] ?? []).map((cell) => {
    const element = Array.isArray(cell) ? cell[0] : cell;
    return {
      tag: element.tagName,
      cx: Number(element.getAttribute('cx')),
      cy: Number(element.getAttribute('cy')),
      inDefs: element.closest('defs') !== null,
    };
  });
}

describe('a marked line whose selector matches the marker template', () => {
  beforeEach(() => {
    defineSvgPathElement();
  });

  test('a line of two points marks each point on the stroke', () => {
    document.body.innerHTML = MARKED_LINE;
    const layer: MaidrLayer = {
      id: 'line',
      type: TraceType.LINE,
      axes: { x: { label: 'x' }, y: { label: 'y' } },
      selectors: [SELECTOR],
      data: [[{ x: 0, y: 1 }, { x: 1, y: 2 }] as LinePoint[]],
    };

    const trace = new LineTrace(layer);

    expect(marks(trace)).toEqual([
      { tag: 'circle', cx: 73.83, cy: 295.49, inDefs: false },
      { tag: 'circle', cx: 398.49, cy: 53.57, inDefs: false },
    ]);
    trace.dispose();
  });

  test('a line drawing a mark per point uses its drawn marks and not the template', () => {
    // Two drawn dots beside a template the selector matches as well: two
    // points read the dots, as before; three no longer read the dots and the
    // template as three marks.
    document.body.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg"><g id="dots">
        <defs><circle id="tpl" r="3"></circle></defs>
        <circle class="dot" cx="10" cy="20" r="3"></circle>
        <circle class="dot" cx="30" cy="40" r="3"></circle>
      </g></svg>`;
    const layer: MaidrLayer = {
      id: 'line',
      type: TraceType.LINE,
      axes: { x: { label: 'x' }, y: { label: 'y' } },
      selectors: ['#dots circle'],
      data: [[{ x: 0, y: 1 }, { x: 1, y: 2 }, { x: 2, y: 3 }] as LinePoint[]],
    };
    const dotsOnly: MaidrLayer = {
      ...layer,
      data: [[{ x: 0, y: 1 }, { x: 1, y: 2 }] as LinePoint[]],
    };

    const three = new LineTrace(layer);
    const two = new LineTrace(dotsOnly);

    // Three points do not take the two dots and the template.
    expect(marks(three).some(mark => mark.inDefs)).toBe(false);
    expect(marks(two)).toEqual([
      { tag: 'circle', cx: 10, cy: 20, inDefs: false },
      { tag: 'circle', cx: 30, cy: 40, inDefs: false },
    ]);
    three.dispose();
    two.dispose();
  });
});

describe('a smooth curve with svg_x and svg_y whose selector matches a marker template', () => {
  function smooth(data: SmoothPoint[]): MaidrLayer {
    return {
      id: 'smooth',
      type: TraceType.SMOOTH,
      axes: { x: { label: 'x' }, y: { label: 'y' } },
      selectors: [SELECTOR],
      data: [data],
    };
  }

  test('a curve of two points marks each point at its svg_x and svg_y', () => {
    document.body.innerHTML = MARKED_LINE;
    const trace = new SmoothTraceSvgXY(smooth([
      { x: 0, y: 1, svg_x: 73.83, svg_y: 295.49 },
      { x: 1, y: 2, svg_x: 398.49, svg_y: 53.57 },
    ]));

    expect(marks(trace)).toEqual([
      { tag: 'circle', cx: 73.83, cy: 295.49, inDefs: false },
      { tag: 'circle', cx: 398.49, cy: 53.57, inDefs: false },
    ]);
    trace.dispose();
  });

  test('the markers go beside the curve when the template comes first', () => {
    document.body.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg"><g id="maidr-a">
        <defs><path id="m1" d="M 0 3 L 3 0 z"></path></defs>
        <path d="M 10 90 L 50 50 L 90 10" style="fill: none; stroke: #1f77b4"></path>
      </g></svg>`;
    const trace = new SmoothTraceSvgXY(smooth([
      { x: 0, y: 0, svg_x: 10, svg_y: 90 },
      { x: 1, y: 1, svg_x: 50, svg_y: 50 },
      { x: 2, y: 2, svg_x: 90, svg_y: 10 },
    ]));

    expect(marks(trace)).toEqual([
      { tag: 'circle', cx: 10, cy: 90, inDefs: false },
      { tag: 'circle', cx: 50, cy: 50, inDefs: false },
      { tag: 'circle', cx: 90, cy: 10, inDefs: false },
    ]);
    trace.dispose();
  });
});
