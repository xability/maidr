/**
 * @jest-environment jsdom
 */
/**
 * A d3 heatmap has to be told which row is the top one (#978).
 *
 * The schema orders rows top-first, and `Heatmap` turns them over so its own
 * row 0 is the bottom of the drawn grid — which is what makes ArrowUp move
 * visually up. The binder took its order from the cells' order of appearance
 * in the DOM, which is the order the author's `.data().join()` ran in and has
 * no particular relation to the order their scale draws.
 *
 * Unlike the four sibling adapters there is nothing to consult: a d3 chart's
 * scale lives in the author's own closure and is never handed to the binder.
 * So the caller says, via `yOrder`.
 *
 * Measured before the fix, driving the binder and then the real trace: a join
 * over an ascending band domain — `['first', 'second', 'third']`, which draws
 * 'first' at the bottom — entered at `'third'`, the visual **top**, and
 * ArrowUp moved to `'second'`, walking down. A top-down join entered at
 * `'first'` and climbed.
 */
import type { HeatmapData, MaidrLayer } from '@type/grammar';
import { bindD3Heatmap } from '@adapters/d3/binders/heatmap';
import { afterAll, afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { TraceFactory } from '@model/factory';

const SVG_NS = 'http://www.w3.org/2000/svg';

// jsdom exposes no specialised SVG constructors, and the heatmap model
// branches on all three; alias rect to the real one, keep the others disjoint.
const globals = globalThis as unknown as Record<string, unknown>;
globals.SVGRectElement = globals.SVGElement;
globals.SVGPathElement = class SVGPathElementStub {};
globals.SVGImageElement = class SVGImageElementStub {};

/** The rows as an ascending band scale would be walked: 'first' at the bottom. */
const BOTTOM_UP = ['first', 'second', 'third'];
/** The same rows in the order they are drawn, top first. */
const DRAWN = ['third', 'second', 'first'];

/**
 * A d3-joined heatmap: one `<rect>` per cell carrying its `__data__`, appended
 * in the order the join iterated.
 * @param joinOrder - The rows, in the order the join walked them
 * @returns The SVG root
 */
function buildSvg(joinOrder: string[]): SVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.id = 'chart';
  for (const y of joinOrder) {
    for (const x of ['c1', 'c2']) {
      const rect = document.createElementNS(SVG_NS, 'rect');
      rect.setAttribute('class', 'cell');
      // Values keyed to the row, so a mis-ordered row is visible in the payload.
      const value = BOTTOM_UP.indexOf(y) * 2 + (x === 'c1' ? 1 : 2);
      (rect as unknown as { __data__: unknown }).__data__ = { xVar: x, yVar: y, val: value };
      svg.appendChild(rect);
    }
  }
  document.body.appendChild(svg);
  return svg;
}

/**
 * The layer a joined heatmap converts to.
 * @param joinOrder - The rows, in the order the join walked them
 * @param yOrder - What the caller declares the drawn order to be
 * @returns The emitted layer
 */
function layerFor(joinOrder: string[], yOrder?: string[]): MaidrLayer {
  const svg = buildSvg(joinOrder);
  const { layer } = bindD3Heatmap(svg, {
    selector: 'rect.cell',
    title: 'cells',
    x: 'xVar',
    y: 'yVar',
    value: 'val',
    ...(yOrder ? { yOrder } : {}),
  });
  return layer;
}

/** Where the cursor lands, and where ArrowUp takes it. */
function walkUp(layer: MaidrLayer): { entry: unknown; afterUp: unknown } {
  const trace = TraceFactory.create(layer) as unknown as {
    state: { text?: { cross?: { value?: unknown } } };
    moveOnce: (direction: string) => boolean;
  };
  const entry = trace.state.text?.cross?.value;
  // The first move only settles the cursor, so step twice to actually travel.
  trace.moveOnce('UPWARD');
  trace.moveOnce('UPWARD');
  return { entry, afterUp: trace.state.text?.cross?.value };
}

// The binder warns when a laid-out page cannot say how the cells are drawn;
// silenced for the whole file, cleared per test, and asserted where it is the
// behaviour under test.
const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

beforeEach(() => {
  warn.mockClear();
});

afterEach(() => {
  document.body.innerHTML = '';
});

afterAll(() => {
  warn.mockRestore();
});

describe('a d3 heatmap joined bottom-up', () => {
  it('is read in join order when neither the caller nor the page says otherwise', () => {
    // jsdom lays nothing out, so the cells have no boxes to read the drawn
    // order off, and appearance order is the only default left -- upside down
    // for this join. Laid out, the cells say (below).
    const { entry, afterUp } = walkUp(layerFor(BOTTOM_UP));

    expect(entry).toBe('third');
    expect(afterUp).toBe('second');
  });

  it('is read the right way up once the drawn order is declared', () => {
    const { entry, afterUp } = walkUp(layerFor(BOTTOM_UP, DRAWN));

    expect(entry).toBe('first');
    expect(afterUp).toBe('second');
  });

  it('emits the rows top-first', () => {
    expect((layerFor(BOTTOM_UP, DRAWN).data as HeatmapData).y).toEqual(DRAWN);
  });

  it('carries each value onto its own row', () => {
    const { y, points } = layerFor(BOTTOM_UP, DRAWN).data as HeatmapData;

    expect(points[y.indexOf('first')]).toEqual([1, 2]);
    expect(points[y.indexOf('second')]).toEqual([3, 4]);
    expect(points[y.indexOf('third')]).toEqual([5, 6]);
  });
});

describe('the highlight follows the rows', () => {
  it('names one cell per selector instead of one selector for all', () => {
    // A single selector resolves in DOM order, which is the join order the row
    // order was just taken off — so reordering the rows alone would announce
    // one cell and outline another.
    const { selectors } = layerFor(BOTTOM_UP, DRAWN);

    expect(Array.isArray(selectors)).toBe(true);
    expect((selectors as string[][]).length).toBe(3);
    expect((selectors as string[][])[0].length).toBe(2);
  });

  it('points row 0 at the cell row 0 announces', () => {
    // Model row 0 is the bottom of the grid — 'first' — whose cells were the
    // first two joined.
    const layer = layerFor(BOTTOM_UP, DRAWN);
    const first = (layer.selectors as string[][])[0][0];
    const element = document.querySelector(first);

    expect(element).not.toBeNull();
    expect((element as unknown as { __data__: { yVar: string; val: number } }).__data__.yVar).toBe('first');
    expect((element as unknown as { __data__: { yVar: string; val: number } }).__data__.val).toBe(1);
  });

  it('drops the domMapping hint it no longer needs', () => {
    // Per-cell selectors leave nothing to flatten, so the row/column-major
    // hint would only be another thing able to disagree.
    expect(layerFor(BOTTOM_UP, DRAWN).domMapping).toBeUndefined();
  });
});

describe('an order that does not describe the grid', () => {
  it('ignores labels the cells do not carry', () => {
    // A scale's domain outliving a filter is ordinary.
    expect((layerFor(BOTTOM_UP, [...DRAWN, 'ghost']).data as HeatmapData).y).toEqual(DRAWN);
  });

  it('declines an order missing a row the chart draws', () => {
    // Honouring it would lose a row the reader can see.
    expect((layerFor(BOTTOM_UP, ['third', 'second']).data as HeatmapData).y).toEqual(BOTTOM_UP);
  });

  it('declines an order that names one row twice instead of another', () => {
    // Counting mentions rather than distinct rows would let this past: three
    // entries for three rows, but 'first' emitted twice and 'second' lost.
    const repeated = ['third', 'first', 'first'];

    expect((layerFor(BOTTOM_UP, repeated).data as HeatmapData).y).toEqual(BOTTOM_UP);
  });

  it('ignores a stray repeat that still names every row', () => {
    // The order is recoverable here, so it is used rather than discarded.
    const repeated = ['third', 'second', 'third', 'first'];

    expect((layerFor(BOTTOM_UP, repeated).data as HeatmapData).y).toEqual(DRAWN);
  });
});

describe('a d3 heatmap whose cells are laid out', () => {
  /**
   * Gives each cell the box a band scale would draw it in.
   * @param svg - The joined heatmap
   * @param top - The rows from the top of the page down
   * @param left - The columns from the left
   */
  function layOut(svg: SVGElement, top: string[], left: string[]): void {
    for (const rect of Array.from(svg.querySelectorAll('rect.cell'))) {
      const { xVar, yVar } = (rect as unknown as { __data__: { xVar: string; yVar: string } }).__data__;
      const box = { x: 40 * left.indexOf(xVar), y: 30 * top.indexOf(yVar), width: 40, height: 30 };
      rect.getBoundingClientRect = () => ({ ...box, top: box.y, left: box.x, right: box.x + 40, bottom: box.y + 30, toJSON: () => box }) as DOMRect;
    }
  }

  /**
   * The layer a laid-out heatmap converts to.
   * @param top - The rows from the top of the page down
   * @param left - The columns from the left
   * @param yOrder - What the caller declares, if anything
   * @returns The emitted layer
   */
  function laidOutLayer(top: string[], left: string[], yOrder?: string[]): MaidrLayer {
    const svg = buildSvg(BOTTOM_UP);
    layOut(svg, top, left);
    return bindD3Heatmap(svg, {
      selector: 'rect.cell',
      title: 'cells',
      x: 'xVar',
      y: 'yVar',
      value: 'val',
      ...(yOrder ? { yOrder } : {}),
    }).layer;
  }

  it('reads the rows top first off where the cells are drawn', () => {
    // A band scale with range `[height, 0]`, as the d3 graph gallery's heatmap
    // draws it: 'first' at the bottom. Measured in Chromium before this
    // change, the reader entered at 'third', the top, and ArrowUp moved down.
    const layer = laidOutLayer(DRAWN, ['c1', 'c2']);
    const { entry, afterUp } = walkUp(layer);

    expect((layer.data as HeatmapData).y).toEqual(DRAWN);
    expect(entry).toBe('first');
    expect(afterUp).toBe('second');
  });

  it('reads the columns left first off where the cells are drawn', () => {
    const { x, points } = laidOutLayer(DRAWN, ['c2', 'c1']).data as HeatmapData;

    expect(x).toEqual(['c2', 'c1']);
    expect(points[0]).toEqual([6, 5]);
  });

  it('points model row 0 at a cell of the bottom row', () => {
    const layer = laidOutLayer(DRAWN, ['c1', 'c2']);
    const element = document.querySelector((layer.selectors as string[][])[0][0]);

    expect((element as unknown as { __data__: { yVar: string } }).__data__.yVar).toBe('first');
  });

  it('keeps a declared order over the drawing', () => {
    expect((laidOutLayer(DRAWN, ['c1', 'c2'], BOTTOM_UP).data as HeatmapData).y).toEqual(BOTTOM_UP);
  });

  it('keeps join order when two rows are drawn at one height', () => {
    // Not a grid an order can be read off.
    expect((laidOutLayer(['first', 'first', 'first'], ['c1', 'c2']).data as HeatmapData).y).toEqual(BOTTOM_UP);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('drawn at one place'));
  });

  it('says nothing about a grid whose cells are in place', () => {
    laidOutLayer(DRAWN, ['c1', 'c2']);

    expect(warn).not.toHaveBeenCalled();
  });

  it('says nothing about a page not laid out yet', () => {
    layerFor(BOTTOM_UP);

    expect(warn).not.toHaveBeenCalled();
  });
});

describe('a d3 heatmap bound before its cells are in place', () => {
  /** A cell's box, or null for one with no size yet. */
  type Place = { x: number; y: number } | null;

  /**
   * Binds a heatmap joined bottom-up whose cells stand where `placeOf` says,
   * 40 by 30 each.
   * @param placeOf - Where a cell's top left corner is, by its column and row
   * @param orders - What the caller declares, if anything
   * @param orders.xOrder - The declared column order
   * @returns The emitted data
   */
  function boundAt(
    placeOf: (x: string, y: string) => Place,
    orders: { xOrder?: string[] } = {},
  ): HeatmapData {
    const svg = buildSvg(BOTTOM_UP);
    for (const rect of Array.from(svg.querySelectorAll('rect.cell'))) {
      const { xVar, yVar } = (rect as unknown as { __data__: { xVar: string; yVar: string } }).__data__;
      const place = placeOf(xVar, yVar);
      const box = place === null
        ? { x: 0, y: 0, width: 0, height: 0 }
        : { ...place, width: 40, height: 30 };
      rect.getBoundingClientRect = () => ({
        ...box,
        top: box.y,
        left: box.x,
        right: box.x + box.width,
        bottom: box.y + box.height,
        toJSON: () => box,
      }) as DOMRect;
    }
    return bindD3Heatmap(svg, {
      selector: 'rect.cell',
      title: 'cells',
      x: 'xVar',
      y: 'yVar',
      value: 'val',
      ...orders,
    }).layer.data as HeatmapData;
  }

  /** Where a settled grid draws a cell: rows top-down as {@link DRAWN}, c1 left of c2. */
  function settled(x: string, y: string): Place {
    return { x: x === 'c1' ? 0 : 40, y: 30 * DRAWN.indexOf(y) };
  }

  it('keeps join order, and warns, when some cells are not laid out', () => {
    // Cells that grow from nothing: the top row has no size yet.
    const data = boundAt((x, y) => (y === 'third' ? null : settled(x, y)));

    expect(data.y).toEqual(BOTTOM_UP);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('2 of the 6 cells are not laid out'));
  });

  it('keeps join order, and warns, half-way through a staggered transition', () => {
    // Cells sliding down from y = 0 to a settled grid of rows 30 apart,
    // 'third' on top, each starting a little after the one joined before it.
    // Half-way, the bottom row's first cell is at 40 and its second has not
    // moved; 'second' is at 30. Placed by the mean of its cells, 'first' sits
    // at 35, above 'second', and the rows were read third, first, second --
    // neither the drawn order nor the join order.
    const halfWay: Record<string, Record<string, number>> = {
      first: { c1: 40, c2: 0 },
      second: { c1: 30, c2: 30 },
      third: { c1: 0, c2: 0 },
    };
    const data = boundAt((x, y) => ({ x: x === 'c1' ? 0 : 40, y: halfWay[y][x] }));

    expect(data.y).toEqual(BOTTOM_UP);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('the cells of "first" are not drawn in one line'));
  });

  it('keeps join order on both axes, and warns for each, when every cell starts at one point', () => {
    const data = boundAt(() => ({ x: 0, y: 0 }));

    expect(data.y).toEqual(BOTTOM_UP);
    expect(data.x).toEqual(['c1', 'c2']);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('keeps a declared xOrder over a drawing, and reads only the rows off it', () => {
    // The columns are still moving, but the caller has said how they run, so
    // there is nothing to read off them and nothing to warn about.
    const data = boundAt(
      (x, y) => ({ x: x === 'c1' ? 40 + DRAWN.indexOf(y) * 7 : 0, y: settled(x, y)?.y ?? 0 }),
      { xOrder: ['c2', 'c1'] },
    );

    expect(data.x).toEqual(['c2', 'c1']);
    expect(data.y).toEqual(DRAWN);
    expect(warn).not.toHaveBeenCalled();
  });
});
