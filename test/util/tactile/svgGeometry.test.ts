/**
 * @jest-environment jsdom
 */

/**
 * Tests for `TactileSvgGeometry.isRenderable`, the filter that decides which
 * of a chart's SVG elements reach the pins.
 *
 * The rest of `svgGeometry.ts` needs `getScreenCTM` and the SVG geometry
 * interfaces, which jsdom does not implement; this half is attribute
 * inspection and can be held to its contract here.
 *
 * What it has to get right is a distinction with no margin for a near miss.
 * At sixty pins across, a tick mark is one or two pins long — the same size as
 * a small mark — so leaving the ticks in puts a row of things under the
 * reader's finger that feel exactly like data and are not. Dropping a mark
 * instead is the same failure in the other direction, and worse: the reader
 * has no way to tell a chart with a missing bar from a chart that never had
 * one. So the matching is on whole words rather than substrings, and the case
 * that proves it is `candlestick` — a plot type MAIDR supports, whose name
 * contains "tick".
 */

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { TactileSvgGeometry } from '@util/tactile/svgGeometry';
import { TactileViewport } from '@util/tactile/viewport';

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * An SVG element with the given attributes.
 * @param tag - The element's tag name
 * @param attributes - Attributes to set on it
 */
function element(tag: string, attributes: Record<string, string> = {}): Element {
  const created = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) {
    created.setAttribute(name, value);
  }
  return created;
}

describe('tactileSvgGeometry.isRenderable', () => {
  let plain: Element;

  beforeEach(() => {
    plain = element('path');
  });

  it('should render an ordinary shape', () => {
    expect(TactileSvgGeometry.isRenderable(plain)).toBe(true);
  });

  describe('tags carrying no geometry', () => {
    it.each(['text', 'tspan', 'defs', 'clipPath', 'title', 'desc', 'style'])(
      'should skip %s',
      (tag) => {
        expect(TactileSvgGeometry.isRenderable(element(tag))).toBe(false);
      },
    );
  });

  describe('maidr\'s own shapes', () => {
    it('should skip an element maidr owns', () => {
      expect(TactileSvgGeometry.isRenderable(element('rect', { 'data-maidr-owned': '' }))).toBe(false);
    });

    it('should skip a hidden element', () => {
      expect(TactileSvgGeometry.isRenderable(element('rect', { visibility: 'hidden' }))).toBe(false);
    });

    it('should skip an element that is not displayed', () => {
      expect(TactileSvgGeometry.isRenderable(element('rect', { display: 'none' }))).toBe(false);
    });
  });

  describe('axis furniture', () => {
    // Taken from what the libraries actually emit rather than invented: the
    // matplotlib ids are from `fig.savefig(format='svg')`, and the rest are
    // each library's documented class names.
    it.each([
      ['matplotlib, the whole x axis', 'id', 'matplotlib.axis_1'],
      ['matplotlib, one tick', 'id', 'xtick_3'],
      ['matplotlib, one y tick', 'id', 'ytick_1'],
      ['plotly, a tick', 'class', 'xtick'],
      ['plotly, a grid line', 'class', 'ygrid crisp'],
      ['d3, a tick group', 'class', 'tick'],
      ['d3, the axis line', 'class', 'domain'],
      ['vega, an axis tick', 'class', 'mark-rule role-axis-tick'],
      ['recharts, a tick line', 'class', 'recharts-cartesian-axis-tick-line'],
      ['highcharts, a grid line', 'class', 'highcharts-grid-line'],
      // Lettering matplotlib draws as cached glyph outlines rather than as a
      // `text` tag: `<g id="text_5"><use xlink:href="#DejaVuSans-35"/></g>`.
      // The tag test sees the `use` and keeps it, so a scatter plot arrived
      // with its tick labels and title on the pins — sixty-four glyphs, each
      // the size of a mark and none of them tellable from one by touch.
      ['matplotlib, a label group', 'id', 'text_5'],
      ['plotly, the legend', 'class', 'legend'],
      // A legend's swatches are drawn with the same marker as the data, so a
      // legend that reaches the pins reads as a cluster of real points.
      ['matplotlib, the legend', 'id', 'legend_1'],
    ])('should skip %s', (_case, attribute, value) => {
      expect(TactileSvgGeometry.isRenderable(element('path', { [attribute]: value }))).toBe(false);
    });
  });

  describe('data that only looks like furniture', () => {
    it('should render a candlestick mark', () => {
      // "candlestick" contains "tick". A substring match erases the whole
      // chart, and does it silently -- the display still draws, just with no
      // data on it.
      expect(TactileSvgGeometry.isRenderable(element('path', { class: 'candlestick' }))).toBe(true);
      expect(TactileSvgGeometry.isRenderable(element('path', { class: 'maidr-candlestick-body' }))).toBe(true);
    });

    it.each([
      'gridiron',
      'ticker',
      'axisymmetric',
      'domainwall',
      'spineless',
      'sticker-count',
      'context',
      'textile',
      'legendary',
    ])('should render a mark classed %s', (className) => {
      expect(TactileSvgGeometry.isRenderable(element('path', { class: className }))).toBe(true);
    });

    it('should render a bar whose id merely ends in a number', () => {
      expect(TactileSvgGeometry.isRenderable(element('path', { id: 'patch_3' }))).toBe(true);
    });

    it('should render the group holding the whole plot', () => {
      // matplotlib calls it `axes_1`, and everything drawn is inside it. This
      // is why the plural is not a furniture word: skipping it would skip the
      // chart wherever the walk starts above that group.
      expect(TactileSvgGeometry.isRenderable(element('g', { id: 'axes_1' }))).toBe(true);
    });
  });
});

describe('tactileSvgGeometry.ringsOf on a mark the model supplied', () => {
  /**
   * Puts an element in a state `ringsOf` can measure. jsdom implements neither
   * `getScreenCTM` nor `getBBox`, and both are read directly, so a stand-in for
   * each is the whole of what is needed — the identity transform and a known
   * box, so a returned ring reads as the box it came from.
   *
   * @param target - The element to make measurable
   * @param box - The box `getBBox` should report
   * @param box.x - Left edge in user space
   * @param box.y - Top edge in user space
   * @param box.width - Width in user space
   * @param box.height - Height in user space
   */
  function measurable(
    target: Element,
    box: { x: number; y: number; width: number; height: number },
  ): SVGGraphicsElement {
    const graphics = target as unknown as Record<string, unknown>;
    graphics.getScreenCTM = (): unknown => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
    graphics.getBBox = (): unknown => box;
    return target as unknown as SVGGraphicsElement;
  }

  const viewport = new TactileViewport({ left: 0, top: 0, width: 100, height: 100 }, 60, 40);

  it('should draw a word rather than skipping it as a label', () => {
    // A word cloud is made of `<text>`: the words are the marks and their size
    // is the value. Sifting a chart's subtree drops lettering, because a tick
    // label at this scale is a pin of noise that reads as data — but a mark the
    // model hands over is data whatever it is made of, and applying the same
    // rule there left the display flat. Not a degraded picture: no picture, and
    // to a reader indistinguishable from a device that is switched off.
    const word = measurable(element('text'), { x: 10, y: 10, width: 30, height: 20 });

    expect(TactileSvgGeometry.ringsOf(word, viewport).length).toBeGreaterThan(0);
  });

  it('should draw the lettering inside a mark drawn as a group', () => {
    const group = element('g');
    const word = measurable(element('text'), { x: 10, y: 10, width: 30, height: 20 });
    group.appendChild(word);

    expect(TactileSvgGeometry.ringsOf(group as SVGGraphicsElement, viewport).length)
      .toBeGreaterThan(0);
  });

  it('should draw a labelled box as the box, not the words in it', () => {
    // A flowchart's node: a rectangle, and a label group with its own
    // background and the words, as SVG text or as HTML.
    const box = measurable(element('polygon', { points: '0,0 50,0 50,30 0,30' }), { x: 0, y: 0, width: 50, height: 30 });
    const label = element('g', { class: 'label' });
    label.append(
      measurable(element('rect', { width: '20', height: '10' }), { x: 10, y: 10, width: 20, height: 10 }),
      measurable(element('foreignObject'), { x: 10, y: 10, width: 20, height: 10 }),
    );
    const words = measurable(element('text'), { x: 10, y: 10, width: 20, height: 10 });
    const group = element('g');
    group.append(box, label, words);

    expect(TactileSvgGeometry.ringsOf(group as SVGGraphicsElement, viewport))
      .toEqual(TactileSvgGeometry.ringsOf(box, viewport));
    // With nothing but its label drawn, the label is the mark.
    box.remove();
    expect(TactileSvgGeometry.ringsOf(group as SVGGraphicsElement, viewport).length).toBeGreaterThan(0);
  });

  it('should still skip what a chart hides inside a mark', () => {
    const group = element('g');
    const hidden = measurable(
      element('text', { visibility: 'hidden' }),
      { x: 10, y: 10, width: 30, height: 20 },
    );
    group.appendChild(hidden);

    expect(TactileSvgGeometry.ringsOf(group as SVGGraphicsElement, viewport)).toEqual([]);
  });
});

/**
 * Tests for how finely `ringsOf` samples a circle.
 *
 * A scatter is the chart a pin grid draws best, and a scatter is a few
 * thousand `<circle>`s. Every unfocused mark is reduced again on every
 * navigation move, and the outline is then stroked segment by segment, so the
 * sample count is paid twice per circle per arrow key. At whole-plot zoom a
 * point projects onto one or two pins, where the samples past the first few
 * land on pins already raised: work that buys the reader nothing and delays
 * the frame they are waiting for.
 *
 * So the count follows the size the circle actually reaches on the pins. The
 * cases below pin both ends of that — a mark the size the reader meets on a
 * dense scatter, and one zoomed in far enough to want the full outline.
 */
describe('tactileSvgGeometry.ringsOf on a circle', () => {
  // A plot whose shape matches the usable grid, so both axes project at the
  // same scale and a circle stays a circle on the pins: ten user units to the
  // dot, either way.
  const viewport = new TactileViewport({ left: 0, top: 0, width: 570, height: 370 }, 60, 40);

  /**
   * A circle `ringsOf` can measure, under the identity transform.
   * @param cx - Centre x in user space
   * @param cy - Centre y in user space
   * @param r - Radius in user space
   */
  function circle(cx: number, cy: number, r: number): SVGGraphicsElement {
    const created = document.createElementNS(SVG_NS, 'circle');
    created.setAttribute('cx', String(cx));
    created.setAttribute('cy', String(cy));
    created.setAttribute('r', String(r));
    const graphics = created as unknown as Record<string, unknown>;
    graphics.getScreenCTM = (): unknown => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
    return created as unknown as SVGGraphicsElement;
  }

  it('should not sample a scatter point far past the pins it covers', () => {
    // Three user units across, which is under a third of a pin: every sample
    // past the first few lands on a pin already raised.
    const point = circle(285, 185, 1.5);

    const ring = TactileSvgGeometry.ringsOf(point, viewport)[0];

    expect(ring.points.length).toBeLessThanOrEqual(12);
  });

  it('should still trace an outline large enough to feel', () => {
    // Forty pins across: a circle the reader follows round rather than lands
    // on, and one that wants every sample it can have.
    const blob = circle(285, 185, 200);

    const ring = TactileSvgGeometry.ringsOf(blob, viewport)[0];

    expect(ring.points.length).toBe(48);
  });

  it('should keep the sampled points on the circle', () => {
    // Fewer samples must mean a coarser polygon, not a smaller one: every
    // point still sits on the projected outline, so the mark keeps its size
    // and its place.
    const point = circle(285, 185, 30);

    const ring = TactileSvgGeometry.ringsOf(point, viewport)[0];

    // The vertices of a regular polygon average to its centre.
    const centre = {
      x: ring.points.reduce((sum, p) => sum + p.x, 0) / ring.points.length,
      y: ring.points.reduce((sum, p) => sum + p.y, 0) / ring.points.length,
    };
    // To three places: the viewport quantises every point to a thousandth of
    // a dot, so measurement noise cannot split one edge across two pins.
    for (const point of ring.points) {
      expect(Math.hypot(point.x - centre.x, point.y - centre.y)).toBeCloseTo(3, 2);
    }
  });
});

describe('tactileSvgGeometry.ringsOf on a path that walks back to its start', () => {
  const viewport = new TactileViewport({ left: 0, top: 0, width: 60, height: 40 }, 60, 40);

  /**
   * Gives a path element the two methods `ringsOf` reads, plus the sampled
   * geometry jsdom cannot produce.
   *
   * @param d - The `d` attribute to report
   * @param corners - Points `getPointAtLength` should walk through, in order
   */
  function sampledPath(d: string, corners: { x: number; y: number }[]): SVGGraphicsElement {
    const element = document.createElementNS(SVG_NS, 'path');
    element.setAttribute('d', d);
    const graphics = element as unknown as Record<string, unknown>;
    graphics.getScreenCTM = (): unknown => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
    graphics.getTotalLength = (): number => corners.length - 1;
    graphics.getPointAtLength = (length: number): unknown => {
      const index = Math.min(corners.length - 1, Math.max(0, Math.round(length)));
      return corners[index];
    };
    return element as unknown as SVGGraphicsElement;
  }

  const square = [
    { x: 4, y: 4 },
    { x: 10, y: 4 },
    { x: 10, y: 10 },
    { x: 4, y: 10 },
    { x: 4, y: 4 },
  ];

  it('should call it closed even without a z', () => {
    // matplotlib's heatmap draws every cell this way. Calling it an open
    // stroke stroked the border at the weight meant for lines, tripling it,
    // and skipped the fill that carries the cell's value — only a shape with
    // an inside can be given a texture. All 64 values went missing.
    const cell = sampledPath('M 4 4 L 10 4 L 10 10 L 4 10 L 4 4', square);

    expect(TactileSvgGeometry.ringsOf(cell, viewport)[0].closed).toBe(true);
  });

  it('should still call a path that ends somewhere else open', () => {
    const line = sampledPath('M 4 4 L 10 4 L 10 10', [
      { x: 4, y: 4 },
      { x: 10, y: 4 },
      { x: 10, y: 10 },
    ]);

    expect(TactileSvgGeometry.ringsOf(line, viewport)[0].closed).toBe(false);
  });

  it('should take a z at its word', () => {
    const closed = sampledPath('M 4 4 L 10 4 L 10 10 z', [
      { x: 4, y: 4 },
      { x: 10, y: 4 },
      { x: 10, y: 10 },
    ]);

    expect(TactileSvgGeometry.ringsOf(closed, viewport)[0].closed).toBe(true);
  });
});

describe('tactileSvgGeometry.ringsOf on a path drawn in several pieces', () => {
  const viewport = new TactileViewport({ left: 0, top: 0, width: 60, height: 40 }, 60, 40);

  /**
   * Length of absolute `M`/`L` path data, the way a browser measures it: a
   * move lifts the pen and adds nothing.
   * @param d - Path data using only absolute `M` and `L`
   */
  function lengthOf(d: string): number {
    const commands = d.match(/[ML][^ML]*/g) ?? [];
    let length = 0;
    let at: { x: number; y: number } | null = null;
    for (const command of commands) {
      const [x, y] = command.slice(1).trim().split(/[\s,]+/).map(Number);
      if (command[0] === 'L' && at !== null) {
        length += Math.hypot(x - at.x, y - at.y);
      }
      at = { x, y };
    }
    return length;
  }

  /**
   * Walks absolute `M`/`L` path data to the point a length along it.
   * @param d - Path data using only absolute `M` and `L`
   * @param target - How far along
   */
  function pointAt(d: string, target: number): { x: number; y: number } {
    const commands = d.match(/[ML][^ML]*/g) ?? [];
    let walked = 0;
    let at = { x: 0, y: 0 };
    for (const command of commands) {
      const [x, y] = command.slice(1).trim().split(/[\s,]+/).map(Number);
      if (command[0] === 'L') {
        const step = Math.hypot(x - at.x, y - at.y);
        if (walked + step >= target && step > 0) {
          const t = (target - walked) / step;
          return { x: at.x + (x - at.x) * t, y: at.y + (y - at.y) * t };
        }
        walked += step;
      }
      at = { x, y };
    }
    return at;
  }

  /**
   * A path measured the way a browser measures one, including the detached
   * copies `ringsOf` makes to find where each piece starts.
   * @param d - Path data using only absolute `M` and `L`
   */
  function measuredPath(d: string): SVGGraphicsElement {
    const element = document.createElementNS(SVG_NS, 'path');
    element.setAttribute('d', d);
    const graphics = element as unknown as Record<string, unknown>;
    graphics.getScreenCTM = (): unknown => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
    graphics.getTotalLength = (): number => lengthOf(d);
    graphics.getPointAtLength = (length: number): unknown => pointAt(d, length);
    return element as unknown as SVGGraphicsElement;
  }

  const create = document.createElementNS.bind(document);

  beforeEach(() => {
    jest.spyOn(document, 'createElementNS').mockImplementation(((namespace: string, tag: string) => {
      const created = create(namespace, tag);
      (created as unknown as Record<string, unknown>).getTotalLength = (): number =>
        lengthOf(created.getAttribute('d') ?? '');
      return created;
    }) as typeof document.createElementNS);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should keep an error bar\'s caps and stem apart rather than joining them', () => {
    // One path, three pieces. Sampled as one run, the pen was dragged from
    // the end of the top cap to the top of the stem and from the foot of the
    // stem to the start of the bottom cap: a few steps in, the error bar came
    // back as a Z.
    const errorBar = measuredPath('M 4 4 L 10 4 M 7 4 L 7 20 M 4 20 L 10 20');

    const [ring] = TactileSvgGeometry.ringsOf(errorBar, viewport);

    expect(ring.parts).toHaveLength(3);
    expect(ring.parts?.map(part => part.closed)).toEqual([false, false, false]);
    // Every point of each piece on that piece's own line, and none on a
    // bridge between two of them.
    const top = viewport.toDot(0, 4).y;
    const stem = viewport.toDot(7, 0).x;
    const bottom = viewport.toDot(0, 20).y;
    expect(ring.parts?.[0].points.every(point => Math.abs(point.y - top) < 1e-3)).toBe(true);
    expect(ring.parts?.[1].points.every(point => Math.abs(point.x - stem) < 1e-3)).toBe(true);
    expect(ring.parts?.[2].points.every(point => Math.abs(point.y - bottom) < 1e-3)).toBe(true);
  });

  it('should tell a closed piece from an open one in the same path', () => {
    const box = measuredPath('M 4 4 L 10 4 L 10 10 L 4 10 Z M 7 10 L 7 20');

    const [ring] = TactileSvgGeometry.ringsOf(box, viewport);

    expect(ring.parts?.map(part => part.closed)).toEqual([true, false]);
    expect(ring.closed).toBe(true);
  });

  it('should keep each piece its own path data past a bare move', () => {
    // A bare move -- a missing point -- has no length, so it is no boundary
    // along the path. It still stood in the path data, and counted there the
    // piece after it was read from its neighbour's text: the closed box came
    // back open.
    const box = measuredPath('M 7 0 L 7 4 M 2 2 M 4 4 L 10 4 L 10 10 L 4 10 Z');

    const [ring] = TactileSvgGeometry.ringsOf(box, viewport);

    expect(ring.parts?.map(part => part.closed)).toEqual([false, true]);
  });

  it('should leave a path in one piece as it was', () => {
    const line = measuredPath('M 4 4 L 10 4 L 10 10');

    const [ring] = TactileSvgGeometry.ringsOf(line, viewport);

    expect(ring.parts).toBeUndefined();
  });
});

describe('tactileSvgGeometry.ringsOf on a shape placed by <use>', () => {
  const viewport = new TactileViewport({ left: 0, top: 0, width: 60, height: 40 }, 60, 40);

  interface Affine {
    a: number;
    b: number;
    c: number;
    d: number;
    e: number;
    f: number;
    translate: (x: number, y: number) => Affine;
    multiply: (other: Affine) => Affine;
  }

  /**
   * The part of `DOMMatrix` the geometry reads, which jsdom does not supply.
   */
  function affine(a: number, b: number, c: number, d: number, e: number, f: number): Affine {
    const self: Affine = {
      a,
      b,
      c,
      d,
      e,
      f,
      translate: (x, y) => affine(a, b, c, d, a * x + c * y + e, b * x + d * y + f),
      multiply: o => affine(
        a * o.a + c * o.b,
        b * o.a + d * o.b,
        a * o.c + c * o.d,
        b * o.c + d * o.d,
        a * o.e + c * o.f + e,
        b * o.e + d * o.f + f,
      ),
    };
    return self;
  }

  /**
   * An SVG holding a square declared in `<defs>` and a `<use>` placing it.
   * @param attribute - The attribute the `<use>` names the square with
   */
  function placedSquare(attribute: 'href' | 'xlink:href'): { use: SVGGraphicsElement; declared: SVGGraphicsElement } {
    const svg = document.createElementNS(SVG_NS, 'svg');
    const defs = document.createElementNS(SVG_NS, 'defs');
    const declared = document.createElementNS(SVG_NS, 'rect');
    declared.setAttribute('id', `square-${attribute.length}`);
    declared.setAttribute('width', '10');
    declared.setAttribute('height', '10');
    defs.append(declared);
    const use = document.createElementNS(SVG_NS, 'use');
    if (attribute === 'href') {
      use.setAttribute('href', `#square-${attribute.length}`);
    } else {
      use.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', `#square-${attribute.length}`);
    }
    use.setAttribute('x', '20');
    use.setAttribute('y', '5');
    svg.append(defs, use);
    document.body.append(svg);
    for (const element of [use, declared]) {
      (element as unknown as Record<string, unknown>).getScreenCTM = (): Affine => affine(1, 0, 0, 1, 0, 0);
    }
    return { use: use as unknown as SVGGraphicsElement, declared: declared as unknown as SVGGraphicsElement };
  }

  afterEach(() => {
    document.body.replaceChildren();
  });

  it('should draw the shape a <use> places, where it places it', () => {
    // matplotlib draws a violin's outline this way. Measured as a box of its
    // own, the <use> came back as the violin's bounding rectangle.
    const { use } = placedSquare('href');

    const [ring] = TactileSvgGeometry.ringsOf(use, viewport);

    expect(ring.points).toEqual([
      viewport.toDot(20, 5),
      viewport.toDot(30, 5),
      viewport.toDot(30, 15),
      viewport.toDot(20, 15),
    ]);
  });

  it('should follow an xlink:href as well', () => {
    const { use } = placedSquare('xlink:href');

    const [ring] = TactileSvgGeometry.ringsOf(use, viewport);

    expect(ring.points[0]).toEqual(viewport.toDot(20, 5));
  });

  it('should not draw a definition where it is declared', () => {
    // A selector reaching into <defs> finds the definition, which is drawn
    // only where a <use> places it; measured where it is declared it lands
    // wherever its own coordinates point.
    const { declared } = placedSquare('href');

    expect(TactileSvgGeometry.ringsOf(declared, viewport)).toEqual([]);
  });
});

/**
 * Tests for `TactileSvgGeometry.withoutPanel`, which drops the rectangle a
 * chart is drawn on and the spines around it.
 *
 * This runs only on the fallback path, where the model named no marks and the
 * whole subtree is a guess. The panel cannot be found by name there: a chart
 * that has been through MAIDR has had its groups renamed for selector use, so
 * matplotlib's `patch_1` is gone and only the geometry is left.
 *
 * The failure to guard against is dropping the chart itself. A background that
 * stays costs a band of pins and squeezes the marks into what is left; a mark
 * that goes leaves the reader with a chart they cannot tell from one that
 * never had it.
 */
describe('tactileSvgGeometry.withoutPanel', () => {
  /**
   * A shape reporting the given screen rect.
   * @param left - Left edge
   * @param top - Top edge
   * @param width - Width, which is zero for a vertical spine
   * @param height - Height, which is zero for a horizontal spine
   * @param tag - What the shape is drawn with; a path closes on itself, the
   * way a background does, unless told otherwise
   * @param closed - Whether a path returns to its start
   */
  function shape(
    left: number,
    top: number,
    width: number,
    height: number,
    tag: string = 'path',
    closed: boolean = true,
  ): SVGGraphicsElement {
    const created = element(tag) as SVGGraphicsElement;
    if (tag === 'path') {
      created.setAttribute('d', closed ? 'M 0 0 L 1 0 L 1 1 z' : 'M 0 0 L 1 0 L 1 1');
    }
    created.getBoundingClientRect = (): DOMRect => ({
      left,
      top,
      width,
      height,
      right: left + width,
      bottom: top + height,
      x: left,
      y: top,
      toJSON: () => ({}),
    });
    return created;
  }

  const background = shape(0, 0, 100, 100);
  const leftSpine = shape(0, 0, 0, 100);
  const rightSpine = shape(100, 0, 0, 100);
  const topSpine = shape(0, 0, 100, 0);
  const bottomSpine = shape(0, 100, 100, 0);
  const marks = [shape(10, 20, 6, 6), shape(40, 55, 6, 6), shape(80, 30, 6, 6)];

  it('should drop the background and keep the marks', () => {
    const kept = TactileSvgGeometry.withoutPanel([background, ...marks]);

    expect(kept).toEqual(marks);
  });

  it('should drop all four spines', () => {
    const panel = [background, leftSpine, rightSpine, topSpine, bottomSpine];

    const kept = TactileSvgGeometry.withoutPanel([...panel, ...marks]);

    expect(kept).toEqual(marks);
  });

  it('should keep a mark that reaches an edge without tracing one', () => {
    // A bar chart's leftmost bar starts at the panel's left edge and its
    // tallest one reaches the top. Neither of those makes a bar furniture —
    // a spine is a hairline, and a bar has width.
    const tallestBar = shape(0, 0, 12, 100);
    const shorterBar = shape(20, 60, 12, 40);

    const kept = TactileSvgGeometry.withoutPanel([tallestBar, shorterBar]);

    expect(kept).toEqual([tallestBar, shorterBar]);
  });

  it('should keep a hairline that does not lie along an edge', () => {
    // A reference line drawn across the middle of a chart is data. Only one at
    // the extremes is a spine.
    const reference = shape(0, 50, 100, 0);

    const kept = TactileSvgGeometry.withoutPanel([reference, ...marks]);

    expect(kept).toContain(reference);
  });

  it('should keep a stroke that crosses the whole chart', () => {
    // The series on a bump chart that falls from first place to last runs
    // corner to corner, and so did the panel background -- and the only
    // difference between them is that one has an inside. Dropping the line
    // put a four-series chart on the pins with one series showing.
    const cornerToCorner = shape(0, 0, 100, 100, 'polyline');
    const openPath = shape(0, 0, 100, 100, 'path', false);

    const kept = TactileSvgGeometry.withoutPanel([background, cornerToCorner, openPath, ...marks]);

    expect(kept).toEqual([cornerToCorner, openPath, ...marks]);
  });

  it('should drop a background drawn as a rectangle', () => {
    const rectangle = shape(0, 0, 100, 100, 'rect');

    const kept = TactileSvgGeometry.withoutPanel([rectangle, ...marks]);

    expect(kept).toEqual(marks);
  });

  it('should drop a background drawn as a filled open path', () => {
    // Some libraries paint the panel with a path that never writes a z. The
    // fill is what says it has an inside.
    const painted = shape(0, 0, 100, 100, 'path', false);
    painted.setAttribute('fill', '#ffffff');

    const kept = TactileSvgGeometry.withoutPanel([painted, ...marks]);

    expect(kept).toEqual(marks);
  });

  it('should keep everything rather than empty the display', () => {
    // Two shapes each spanning the whole extent, which is what a pair of
    // overlaid series does. Dropping both would send a blank frame, and a
    // blank frame is the one thing a reader cannot tell from a display that
    // is switched off.
    const first = shape(0, 0, 100, 100);
    const second = shape(0, 0, 100, 100);

    const kept = TactileSvgGeometry.withoutPanel([first, second]);

    expect(kept).toEqual([first, second]);
  });

  it('should keep a chart drawn as a single shape', () => {
    const only = shape(0, 0, 100, 100);

    expect(TactileSvgGeometry.withoutPanel([only])).toEqual([only]);
  });
});
