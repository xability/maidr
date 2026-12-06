/**
 * Vega-Lite adapter entry point for MAIDR.
 *
 * This module re-exports the Vega-Lite adapter API and exposes it globally
 * for script-tag (UMD) usage. The primary consumer-facing API is
 * {@link bindVegaLite}, which converts a Vega-Lite spec to MAIDR and mounts
 * the accessible UI on the rendered SVG.
 *
 * @remarks
 * Vega-Lite renders asynchronously via `vegaEmbed()`. The adapter must be
 * called **after** `vegaEmbed()` resolves so that the SVG and the compiled
 * Vega view are both available.
 *
 * @example
 * ```html
 * <script src="https://cdn.jsdelivr.net/npm/vega@5"></script>
 * <script src="https://cdn.jsdelivr.net/npm/vega-lite@5"></script>
 * <script src="https://cdn.jsdelivr.net/npm/vega-embed@6"></script>
 * <script src="maidr.js"></script>
 * <script src="maidr/dist/vegalite.js"></script>
 * <script>
 *   const spec = {
 *     data: { values: [{ a: 'A', b: 28 }, { a: 'B', b: 55 }] },
 *     mark: 'bar',
 *     encoding: {
 *       x: { field: 'a', type: 'nominal' },
 *       y: { field: 'b', type: 'quantitative' },
 *     },
 *   };
 *   vegaEmbed('#chart', spec).then((result) => {
 *     maidrVegaLite.bindVegaLite(result.view, spec);
 *   });
 * </script>
 * ```
 *
 * @packageDocumentation
 */

import type { CellDomInfo } from './adapters/vegalite/facets';
import type {
  VegaLiteSpec,
  VegaLiteToMaidrOptions,
  VegaView,
} from './adapters/vegalite/types';
import type { BoxPoint, BoxSelector, DumbbellData, HeatmapData, HistogramPoint, LinePoint, Maidr, MaidrLayer } from './type/grammar';
import { cssEscape, ensureContainerId } from './adapters/shared/selectorUtil';
import { colourGroupPlaces, vegaLiteToMaidr } from './adapters/vegalite/converters';
import { buildCellDomMap, scopeSelector, stampFacetCells } from './adapters/vegalite/facets';
import { compiledName, viewName } from './adapters/vegalite/names';
import { followVegaRedraws } from './adapters/vegalite/redraw';
import { liveDataManager } from './service/liveData';
import { Orientation, TraceType } from './type/grammar';
import { initMaidrOnElement } from './util/initMaidr';

/**
 * Toggle this flag (`maidrVegaLite.debug = true`) to enable diagnostic
 * console output from the adapter. Useful when debugging highlight /
 * navigation alignment issues.
 */
let debugEnabled = false;

function debugLog(...args: unknown[]): void {
  if (debugEnabled) {
    // eslint-disable-next-line no-console
    console.log('[maidr/vegalite]', ...args);
  }
}

/**
 * Re-append the given elements to the DOM in array order.
 *
 * Several visual-order passes need `querySelectorAll` to return elements
 * in a new order without cloning (which would drop listeners / refs).
 * `appendChild` moves a node in place, so re-appending in the desired
 * order achieves that. Elements are grouped by parent first so
 * cross-parent ordering is never disturbed — only siblings within the
 * same parent are reordered.
 *
 * @param elements - Elements to re-append, in the desired final order.
 */
function reappendInOrder(elements: SVGGraphicsElement[]): void {
  const byParent = new Map<Element, SVGGraphicsElement[]>();
  for (const el of elements) {
    const parent = el.parentElement;
    if (!parent) {
      continue;
    }
    const arr = byParent.get(parent);
    if (arr) {
      arr.push(el);
    } else {
      byParent.set(parent, [el]);
    }
  }
  for (const [parent, group] of byParent) {
    for (const el of group) {
      parent.appendChild(el);
    }
  }
}

/**
 * Layer types drawn as one mark per category, which
 * {@link sortCategoryMarksByVisualOrder} puts in the order they are drawn.
 *
 * A dot plot is a bar chart drawn with a point, an error bar draws one whip
 * per sample and a dumbbell one connector per row, and each pairs its points
 * with those marks in document order, as a bar does.
 */
const ONE_MARK_PER_CATEGORY = new Set<TraceType>([
  TraceType.BAR,
  TraceType.DOT,
  TraceType.ERROR_BAR,
  TraceType.DUMBBELL,
]);

/**
 * A one-mark-per-category layer's points, as a list the pass can sort: a
 * dumbbell's live under `points`, every other type's are the data itself.
 *
 * @param layer - The layer
 * @returns The points, or `null` when the data is not one flat list
 */
function categoryPoints(layer: MaidrLayer): unknown[] | null {
  if (layer.type === TraceType.DUMBBELL) {
    const points = (layer.data as DumbbellData | undefined)?.points;
    return Array.isArray(points) ? points : null;
  }
  // A grouped error bar (`ErrorBarPoint[][]`) has no one mark per point.
  return Array.isArray(layer.data) && !layer.data.some(Array.isArray) ? layer.data : null;
}

/**
 * Put rendered marks in a new document order without moving them out of
 * their place in the drawing.
 *
 * Marks that are siblings in one mark group are re-appended there, as
 * {@link reappendInOrder} does. A `line` split by `detail` -- a dumbbell's
 * connectors -- draws each path in a group of its own, so there the groups
 * are what is reordered: the children of the marks' nearest common ancestor.
 * Vega draws those groups as the items of one scope group, which holds
 * nothing else; should the ancestor hold other marks too, the groups are
 * put back together where the last of them stood rather than appended, so
 * they are not drawn over marks that came after them.
 *
 * @param elements - The marks, in the desired order
 * @returns Whether the marks could be put in that order
 */
function reorderMarks(elements: SVGGraphicsElement[]): boolean {
  const parent = elements[0]?.parentElement;
  if (elements.every(element => element.parentElement === parent)) {
    reappendInOrder(elements);
    return true;
  }

  let common: Element | null = parent ?? null;
  while (common && !elements.every(element => common?.contains(element)))
    common = common.parentElement;
  if (!common)
    return false;
  const groups = elements.map((element) => {
    let node: Element = element;
    while (node.parentElement && node.parentElement !== common)
      node = node.parentElement;
    return node;
  });
  // Two marks in one group cannot be reordered by moving the group.
  if (new Set(groups).size !== groups.length)
    return false;

  const lastDrawn = groups.reduce((last, group) =>
    (last.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING ? group : last));
  const anchor = lastDrawn.nextSibling;
  for (const group of groups)
    common.insertBefore(group, anchor);
  return true;
}

/**
 * For layers drawn as one mark per category, Vega-Lite emits the marks
 * in **data order**, but lays them out visually in **scale-domain order**
 * (alphabetical by default for nominal axes). MAIDR's `BarTrace` and its
 * siblings highlight the i-th element returned by
 * `querySelectorAll(selector)` for the i-th data point, and announce
 * `data[i]` for that same point — so both arrays must agree with the
 * visual order.
 *
 * Before this step:
 *   - `layer.data[i]`     is the i-th row from the spec dataset (data flow order)
 *   - `querySelectorAll[i]` is the i-th mark in the SVG (also data flow order)
 *   ⇒ data[i] ↔ DOM[i] (paired correctly), but neither reflects the
 *     visual left-to-right order the user sees.
 *
 * We pair each DOM element with its data point, sort the pairs by the
 * element's `getBoundingClientRect()` position (x for vertical layers,
 * y for horizontal ones, top first), then:
 *   1. Reorder the elements so `querySelectorAll` returns visual order.
 *   2. Replace the layer's points with the sorted points so the
 *      announcement and audio for the i-th mark match what the user sees.
 *
 * Vega positions marks via `transform` attributes, so reordering only
 * changes DOM order — the visual layout is untouched. Segmented layers
 * (stacked / dodged / normalised) use `layer.domMapping` instead and
 * must NOT be re-ordered here.
 */
function sortCategoryMarksByVisualOrder(svg: SVGSVGElement, layers: MaidrLayer[]): void {
  for (const layer of layers) {
    if (!ONE_MARK_PER_CATEGORY.has(layer.type))
      continue;
    if (typeof layer.selectors !== 'string')
      continue;
    const data = categoryPoints(layer);
    if (!data)
      continue;

    const selector = layer.selectors;
    const elements = Array.from(svg.querySelectorAll<SVGGraphicsElement>(selector));
    if (elements.length < 2)
      continue;

    // Bail out if DOM/data lengths don't match — pairing would be
    // unsafe and the bug they describe is bigger than this step can fix.
    if (elements.length !== data.length) {
      debugLog(
        `${layer.type} layer "${layer.id}": skipping visual-order sort (DOM has `
        + `${elements.length} elements but data has ${data.length} entries)`,
      );
      continue;
    }

    // Defensive: if the SVG hasn't been laid out yet (display:none,
    // hidden tab, print stylesheet etc.) every bounding rect is zero
    // and the sort below would be non-deterministic.
    if (!isLaidOutForSort(elements[0])) {
      debugLog(`${layer.type} layer "${layer.id}": skipping visual-order sort (chart not laid out)`);
      continue;
    }

    const isHorizontal = layer.orientation === Orientation.HORIZONTAL;

    // Pair each data point with its corresponding DOM element. They
    // start aligned because Vega emits marks in data-flow order.
    const pairs = data.map((point, i) => ({
      point,
      element: elements[i],
    }));

    pairs.sort((a, b) => {
      const ra = a.element.getBoundingClientRect();
      const rb = b.element.getBoundingClientRect();
      return isHorizontal ? ra.y - rb.y : ra.x - rb.x;
    });

    // No-op when already sorted.
    const alreadySorted = pairs.every((p, i) => p.element === elements[i]);
    if (alreadySorted) {
      debugLog(`${layer.type} layer "${layer.id}": DOM order already matches visual order`);
      continue;
    }

    debugLog(
      `${layer.type} layer "${layer.id}": re-sorting ${pairs.length} marks by `
      + `${isHorizontal ? 'visual y' : 'visual x'} to align highlight + data with rendered order`,
    );

    // 1. Reorder the elements. Moving a node keeps it, so listeners/refs
    //    are preserved. Marks that cannot be moved apart keep the order
    //    they were paired in, and so do the points.
    if (!reorderMarks(pairs.map(p => p.element))) {
      debugLog(
        `${layer.type} layer "${layer.id}": marks share a group, so they and `
        + 'their points stay in the order they were drawn',
      );
      continue;
    }

    // 2. Replace the layer's points with the visual-order points.
    const sorted = pairs.map(p => p.point);
    layer.data = layer.type === TraceType.DUMBBELL
      ? { ...(layer.data as DumbbellData), points: sorted as DumbbellData['points'] }
      : sorted as MaidrLayer['data'];
  }
}

/**
 * Defensive visibility guard for sort/reorder passes that depend on
 * `getBoundingClientRect()`.
 *
 * When the chart container is `display: none` or `visibility: hidden`
 * (e.g. lazy-loaded tabs, responsive breakpoints, print stylesheets),
 * every `getBoundingClientRect()` call returns a zero rect. Sorting on
 * those keys is non-deterministic and would silently corrupt the data
 * ↔ DOM pairing the rest of the adapter depends on.
 *
 * We sample the first element only — Vega renders all marks in the
 * same SVG, so if the first one has a non-zero box the rest do too.
 * Returns `false` when the element appears not laid out, in which case
 * callers should skip the sort and leave the existing order intact.
 */
function isLaidOutForSort(el: Element | undefined): boolean {
  if (!el) {
    return false;
  }
  const r = el.getBoundingClientRect();
  return r.width > 0 || r.height > 0;
}

/**
 * Resolve the rendered fill colour of an SVG element. Vega applies
 * fill via either an attribute (`fill="..."`) or, in newer builds,
 * a `style="fill: ..."` declaration. We try both.
 */
function resolveFill(el: Element): string {
  const attr = el.getAttribute('fill');
  if (attr && attr !== 'none')
    return attr;
  // Fall back to computed style for browsers / Vega builds that put fill
  // on the inline `style` attribute.
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const computed = window.getComputedStyle(el).fill;
    if (computed)
      return computed;
  }
  return '';
}

/**
 * How a mark is painted: its fill, its stroke and its stroke's dashes. Bars
 * split by colour differ in their fill, and bars split by `stroke` or
 * `strokeDash` in the other two.
 *
 * @param el - The mark
 * @returns The three, joined
 */
function resolvePaint(el: Element): string {
  return [resolveFill(el), el.getAttribute('stroke') ?? '', el.getAttribute('stroke-dasharray') ?? ''].join('|');
}

/**
 * Detect the DOM emission order for a segmented (stacked / dodged /
 * normalised) bar layer by sampling the first two rendered elements.
 *
 * MAIDR's `SegmentedTrace.mapToSvgElements` reads `layer.domMapping` to
 * decide how to slice the flat DOM list back into the
 * `data[seriesIndex][barIndex]` 2-D grid.  Vega-Lite's actual emission
 * order, however, depends on the input row order — not the trace type —
 * so a static type-based default is unreliable.  We mirror the D3
 * adapter's runtime detection: compare how the first two rendered
 * elements are painted ({@link resolvePaint}).
 *
 * - Same paint → DOM is **series-major** (`[A1, A2, A3, B1, B2, B3]`)
 *   → `{ order: 'row' }`.
 * - Different paint → DOM is **subject-major** (`[A1, B1, A2, B2, A3, B3]`)
 *   → `{ order: 'column', groupDirection: 'forward' }`.
 *
 * Returns `undefined` when detection is impossible (fewer than 2
 * elements, no fills, or only one series exists) so the caller can
 * fall back to the type-based default rather than silently picking
 * the wrong order.
 *
 * Known limitations
 * -----------------
 * 1. **Single-series segmented layers**: when `data.length === 1` every
 *    rendered element shares the same fill, so the heuristic cannot
 *    distinguish series-major from subject-major. We bail out and let
 *    the caller's type-based default stand. (For one series, STACKED /
 *    NORMALIZED / DODGED all collapse to the same flat layout, so the
 *    type-based default produces the correct mapping.)
 * 2. **CSS fill normalisation**: if the host page applies a global CSS
 *    rule overriding all SVG fills (e.g. high-contrast themes), the
 *    fill comparison can yield a false `seriesMajor === true`. There is
 *    no general workaround at this layer — affected pages should set
 *    `options.domOrder` explicitly.
 * 3. **Coincidental fill collisions**: when two adjacent series happen
 *    to compile to the same colour, detection can flip. Vanishingly
 *    rare with default Vega palettes; users with custom palettes who
 *    hit it should set `options.domOrder` explicitly.
 */
function detectSegmentedDomOrder(
  svg: SVGSVGElement,
  layer: MaidrLayer,
): MaidrLayer['domMapping'] | undefined {
  if (typeof layer.selectors !== 'string') {
    return undefined;
  }
  // Bail out for single-series layers: every element shares the same
  // fill, so the heuristic below would always return `{ order: 'row' }`
  // regardless of the actual emission pattern. The type-based default
  // is correct for the single-series case so we leave it untouched.
  if (Array.isArray(layer.data) && layer.data.length < 2) {
    return undefined;
  }
  const elements = Array.from(svg.querySelectorAll<SVGGraphicsElement>(layer.selectors));
  if (elements.length < 2) {
    return undefined;
  }

  const fill0 = resolveFill(elements[0]);
  const fill1 = resolveFill(elements[1]);
  if (!fill0 || !fill1) {
    return undefined;
  }

  // The whole paint rather than the fill alone: bars stacked by `stroke` or
  // `strokeDash` are filled alike in every series.
  const seriesMajor = resolvePaint(elements[0]) === resolvePaint(elements[1]);
  return seriesMajor
    ? { order: 'row' }
    : { order: 'column', groupDirection: 'forward' };
}

/**
 * For each segmented layer (STACKED / DODGED / NORMALIZED), populate
 * `layer.domMapping` from runtime detection. Caller-supplied
 * `domMapping` is preserved (e.g. when set via `options.domOrder`).
 */
function applySegmentedDomMappings(
  svg: SVGSVGElement,
  layers: MaidrLayer[],
): void {
  for (const layer of layers) {
    if (
      layer.type !== TraceType.STACKED
      && layer.type !== TraceType.DODGED
      && layer.type !== TraceType.NORMALIZED
    ) {
      continue;
    }
    if (layer.domMapping) {
      continue;
    }
    const detected = detectSegmentedDomOrder(svg, layer);
    if (detected) {
      layer.domMapping = detected;
    }
  }
}

/**
 * For a STACKED layer, ensure that **`data[0]` is the visually
 * bottom-most series** (the one whose segments sit closest to the
 * x-axis baseline). Maidr's `SegmentedTrace` initialises navigation
 * at `row=0, col=0`, so without this step the user lands on whichever
 * series Vega happened to emit first — typically the *top* of the
 * stack, which is the opposite of what sighted users perceive as the
 * "first" segment.
 *
 * Why we re-order DOM as well as data: Maidr's
 * `SegmentedTrace.mapToSvgElements` reads `layer.domMapping` to slice
 * the flat DOM list back into the `data[seriesIndex][barIndex]` 2-D
 * grid. If we only re-ordered `data`, the slice would still pick the
 * original* series' elements, so the highlight would point to the
 * wrong segment. Re-appending the DOM nodes inside each x-category in
 * the new series order keeps `domMapping` valid — Vega positions
 * marks via `transform` so DOM order changes alone don't move the
 * visual layout.
 *
 * Applies to STACKED and NORMALIZED layers — both stack segments
 * vertically (or horizontally) on top of each other, sharing the same
 * x-category, so "bottom-most" is well-defined for both. DODGED bars
 * are side-by-side (no top/bottom) and are skipped.
 */
function reorderSegmentedSeriesByVisualBottom(
  svg: SVGSVGElement,
  layers: MaidrLayer[],
): void {
  for (const layer of layers) {
    if (layer.type !== TraceType.STACKED && layer.type !== TraceType.NORMALIZED) {
      continue;
    }
    if (typeof layer.selectors !== 'string') {
      continue;
    }
    if (!Array.isArray(layer.data) || layer.data.length < 2) {
      continue;
    }

    const data = layer.data as Array<Array<{ z?: string }>>;
    const seriesCount = data.length;
    const categoryCount = data[0]?.length ?? 0;
    if (categoryCount === 0) {
      continue;
    }

    const elements = Array.from(
      svg.querySelectorAll<SVGGraphicsElement>(layer.selectors),
    );
    if (elements.length !== seriesCount * categoryCount) {
      continue;
    }

    // Defensive: skip when the SVG isn't laid out (every rect would be
    // zero, so the bottom-of-stack comparison below is meaningless).
    if (!isLaidOutForSort(elements[0])) {
      debugLog(`segmented layer "${layer.id}": skipping series reorder (chart not laid out)`);
      continue;
    }

    // Resolve the indices of the elements that belong to the FIRST
    // x-category. Their bounding boxes tell us which series sits at
    // the visual bottom of the stack.
    const order = layer.domMapping?.order ?? 'row';
    const firstCatDomIndices: number[] = [];
    if (order === 'column') {
      // subject-major: per-category emission, so the first N elements
      // are the first category, one per series.
      for (let s = 0; s < seriesCount; s++) {
        firstCatDomIndices.push(s);
      }
    } else {
      // series-major: each series occupies a contiguous block of size
      // categoryCount; the first category is at the start of each block.
      for (let s = 0; s < seriesCount; s++) {
        firstCatDomIndices.push(s * categoryCount);
      }
    }

    // Resolve each series' first-category rect once, then pick the
    // baseline (data[0]) series from geometry.
    //
    // Vertical stack: segments sit on top of each other, so their visual
    // `bottom` (`y + height`) differs; the baseline is the one with the
    // largest bottom (closest to the x-axis baseline).
    //
    // Horizontal stack: every segment of the first category shares the
    // same bar row, so all bottoms tie within a sub-pixel epsilon. In
    // that case fall back to the smallest `x` (closest to the left
    // baseline). Both branches share the existing non-negative-values
    // assumption ("largest bottom / smallest x = baseline").
    const firstCatRects = firstCatDomIndices.map(
      domIdx => elements[domIdx].getBoundingClientRect(),
    );
    const bottoms = firstCatRects.map(r => r.y + r.height);
    const bottomSpread = Math.max(...bottoms) - Math.min(...bottoms);
    const HORIZONTAL_TIE_EPSILON = 0.5;

    let bottomDomSeries = 0;
    if (bottomSpread < HORIZONTAL_TIE_EPSILON) {
      // Horizontal stack: baseline series is the leftmost (smallest x).
      let minX = Infinity;
      firstCatRects.forEach((rect, dataDomSeries) => {
        if (rect.x < minX) {
          minX = rect.x;
          bottomDomSeries = dataDomSeries;
        }
      });
    } else {
      // Vertical stack: baseline series is the bottom-most (largest bottom).
      let maxBottom = -Infinity;
      firstCatRects.forEach((rect, dataDomSeries) => {
        const bottom = rect.y + rect.height;
        if (bottom > maxBottom) {
          maxBottom = bottom;
          bottomDomSeries = dataDomSeries;
        }
      });
    }

    if (bottomDomSeries === 0) {
      continue;
    }

    // Build the new series order: bottom-most first, others retain
    // their relative order. For 2-series this is just a swap; for
    // N-series it puts the bottom at index 0 and keeps the rest stable.
    const newOrder: number[] = [bottomDomSeries];
    for (let s = 0; s < seriesCount; s++) {
      if (s !== bottomDomSeries) {
        newOrder.push(s);
      }
    }

    // 1. Reorder `data` so series 0 is the bottom-most.
    const newData = newOrder.map(s => data[s]);
    layer.data = newData as MaidrLayer['data'];

    // 2. Reorder DOM elements *within each x-category* so that the
    //    layout assumed by `domMapping` still holds — the new data
    //    series 0 must point at the new DOM "first series" slot.
    const newElements: SVGGraphicsElement[] = [];
    if (order === 'column') {
      // subject-major: for each category, append elements in newOrder.
      for (let c = 0; c < categoryCount; c++) {
        for (const s of newOrder) {
          newElements.push(elements[c * seriesCount + s]);
        }
      }
    } else {
      // series-major: append entire series blocks in newOrder.
      for (const s of newOrder) {
        for (let c = 0; c < categoryCount; c++) {
          newElements.push(elements[s * categoryCount + c]);
        }
      }
    }

    // Re-append nodes to their parents in `newElements` order.
    // appendChild moves a node in place (no clone), so listeners /
    // refs survive. Group by parent to avoid disturbing cross-group
    // ordering.
    reappendInOrder(newElements);
  }
}

/**
 * For each segmented layer, put the **columns** in the order the chart draws
 * them.
 *
 * Vega sorts a nominal domain rather than keeping the rows' own order. That is
 * the same fact `orderedHeatmapAxis` documents for the heatmap (#977) and
 * {@link sortCategoryMarksByVisualOrder} fixes for a plain bar, and neither
 * reaches a segmented layer — whose two existing passes reorder *series* and
 * never columns. So every stacked, dodged and normalised bar announced its
 * categories in whatever order the rows happened to be listed in, which is the
 * drawn order only by luck (#994).
 *
 * Not a `sort`-only case, which is what makes it worth a pass of its own.
 * Measured with vega 6 on rows listed `charlie, alpha, bravo` and **no `sort`
 * in the spec at all**: the x domain resolves `alpha, bravo, charlie`, and the
 * marks are emitted in the rows' order at x = 205, 5, 105 respectively — so
 * `charlie` is announced first and drawn last.
 *
 * A segmented layer is read by column — column `c` is one category across
 * every series, and the summary row sums down it — so this permutes every
 * series the same way rather than each on its own.
 *
 * Runs after the two series passes so it reads the DOM as they left it, and
 * permutes *within* the grouping `domMapping` describes so that grouping
 * stays valid. Vega positions marks by their path data, so re-appending moves
 * nothing on screen.
 */
function reorderSegmentedColumnsByVisualOrder(
  svg: SVGSVGElement,
  layers: MaidrLayer[],
): void {
  for (const layer of layers) {
    if (
      layer.type !== TraceType.STACKED
      && layer.type !== TraceType.DODGED
      && layer.type !== TraceType.NORMALIZED
    ) {
      continue;
    }
    if (typeof layer.selectors !== 'string') {
      continue;
    }
    if (!Array.isArray(layer.data) || layer.data.length === 0) {
      continue;
    }

    const data = layer.data as unknown[][];
    const seriesCount = data.length;
    const categoryCount = data[0]?.length ?? 0;
    // One column has no order, and a ragged layer has no column at all: its
    // series do not line up, so there is nothing a shared permutation means.
    if (categoryCount < 2 || !data.every(row => row.length === categoryCount)) {
      continue;
    }

    const elements = Array.from(
      svg.querySelectorAll<SVGGraphicsElement>(layer.selectors),
    );
    if (elements.length !== seriesCount * categoryCount) {
      debugLog(
        `segmented layer "${layer.id}": skipping column sort (DOM has `
        + `${elements.length} elements but data has ${seriesCount * categoryCount} cells)`,
      );
      continue;
    }

    if (!isLaidOutForSort(elements[0])) {
      debugLog(`segmented layer "${layer.id}": skipping column sort (chart not laid out)`);
      continue;
    }

    // `applySegmentedDomMappings` normally settles this before any of the
    // three passes run, but `detectSegmentedDomOrder` declines when it cannot
    // resolve the first two marks' fills — and then each pass falls back to
    // its own type's default. A dodged chart's is subject-major, which is what
    // `reorderDodgedBarsByVisualPosition` assumes when it re-appends just
    // above; defaulting to `'row'` for every type here would leave the two
    // disagreeing about how the flat list chunks, and this one would regroup
    // the DOM the other pass had just arranged.
    const order = layer.domMapping?.order
      ?? (layer.type === TraceType.DODGED ? 'column' : 'row');
    const domIndex = (series: number, category: number): number =>
      order === 'column'
        ? category * seriesCount + series
        : series * categoryCount + category;

    // Series 0's bar places the whole column: a stack's segments share their
    // category's position outright, and a dodged group's are side by side
    // within it, so neither can cross into another category.
    const isHorizontal = layer.orientation === Orientation.HORIZONTAL;
    const newOrder = Array
      .from({ length: categoryCount }, (_, category) => {
        const rect = elements[domIndex(0, category)].getBoundingClientRect();
        return { category, at: isHorizontal ? rect.y : rect.x };
      })
      .sort((a, b) => a.at - b.at)
      .map(entry => entry.category);

    if (newOrder.every((category, at) => category === at)) {
      debugLog(`segmented layer "${layer.id}": columns already in drawn order`);
      continue;
    }

    debugLog(
      `segmented layer "${layer.id}": re-sorting ${categoryCount} categories by `
      + `${isHorizontal ? 'visual y' : 'visual x'} to align the announcement with the chart`,
    );

    // 1. Every series permuted the same way, so the columns stay aligned.
    layer.data = data.map(row => newOrder.map(category => row[category])) as MaidrLayer['data'];

    // 2. The DOM follows, keeping whichever grouping `domMapping` declares.
    const newElements: SVGGraphicsElement[] = [];
    if (order === 'column') {
      for (const category of newOrder) {
        for (let series = 0; series < seriesCount; series++) {
          newElements.push(elements[domIndex(series, category)]);
        }
      }
    } else {
      for (let series = 0; series < seriesCount; series++) {
        for (const category of newOrder) {
          newElements.push(elements[domIndex(series, category)]);
        }
      }
    }
    reappendInOrder(newElements);
  }
}

/**
 * For each DODGED layer, ensure that **`data[0]` is the visually
 * left-most series** (the subgroup whose bars are drawn at the smallest
 * x-coordinate within each x-category). Mirrors
 * {@link reorderSegmentedSeriesByVisualBottom} but applies a horizontal
 * (leftmost-first) sort instead of a vertical (bottom-first) sort,
 * because DODGED bars are side-by-side rather than stacked.
 *
 * Why this is needed: Vega-Lite's `xOffset` encoding draws subgroups
 * left-to-right by xOffset scale-domain order, but the dataset row
 * order driving `extractSegmentedData`'s grouping is independent of
 * that scale order — so without re-sorting, MAIDR's row=0 navigation
 * lands on whichever fill value happens to appear first in the data
 * rows, not the leftmost-rendered series.
 *
 * Subject-major DOM (`order: 'column'`, the default for DODGED): the
 * first N DOM elements correspond to the first x-category, one per
 * series, in series-emission order. We pick the leftmost of those.
 *
 * Series-major DOM (`order: 'row'`): each series occupies a contiguous
 * block of size categoryCount; we sample element[s * categoryCount] to
 * get each series' first-category bar.
 */
function reorderDodgedBarsByVisualPosition(
  svg: SVGSVGElement,
  layers: MaidrLayer[],
): void {
  // Wrap entire body in try/catch so a runtime exception here cannot
  // abort the rest of the visual-order pipeline (which includes
  // buildBoxPlotSelectorsFromDom). The catch logs an error so a real
  // failure surfaces in the console without breaking subsequent steps.
  try {
    for (const layer of layers) {
      if (layer.type !== TraceType.DODGED) {
        continue;
      }
      if (typeof layer.selectors !== 'string') {
        continue;
      }
      if (!Array.isArray(layer.data) || layer.data.length < 2) {
        continue;
      }

      const data = layer.data as Array<Array<{ z?: string }>>;
      const seriesCount = data.length;
      const categoryCount = data[0]?.length ?? 0;
      if (categoryCount === 0) {
        continue;
      }

      const elements = Array.from(
        svg.querySelectorAll<SVGGraphicsElement>(layer.selectors),
      );
      if (elements.length !== seriesCount * categoryCount) {
        continue;
      }

      if (!isLaidOutForSort(elements[0])) {
        debugLog(`dodged layer "${layer.id}": skipping leftmost reorder (chart not laid out)`);
        continue;
      }

      // Resolve the indices of the elements that belong to the FIRST
      // x-category. Their bounding boxes tell us which series sits at
      // the visual left of that category.
      const order = layer.domMapping?.order ?? 'column';
      const firstCatDomIndices: number[] = [];
      if (order === 'column') {
      // subject-major: first N elements are the first category.
        for (let s = 0; s < seriesCount; s++) {
          firstCatDomIndices.push(s);
        }
      } else {
      // series-major: each series occupies a contiguous block of size
      // categoryCount; the first category is at the start of each block.
        for (let s = 0; s < seriesCount; s++) {
          firstCatDomIndices.push(s * categoryCount);
        }
      }

      // Sort series by visual x of their first-category bar (ascending).
      // Stable sort preserves relative order for equal-x cases.
      const seriesByLeftX = firstCatDomIndices
        .map((domIdx, dataDomSeries) => ({
          dataDomSeries,
          x: elements[domIdx].getBoundingClientRect().x,
        }))
        .sort((a, b) => a.x - b.x);

      const newOrder = seriesByLeftX.map(s => s.dataDomSeries);

      // No-op when already left-to-right.
      const alreadyOrdered = newOrder.every((s, i) => s === i);
      if (alreadyOrdered) {
        debugLog(`dodged layer "${layer.id}": series already in left-to-right order`);
        continue;
      }

      debugLog(
        `dodged layer "${layer.id}": re-sorting ${seriesCount} series by `
        + `visual leftmost x within first category`,
      );

      // 1. Reorder `data` so series 0 is the leftmost-most.
      const newData = newOrder.map(s => data[s]);
      layer.data = newData as MaidrLayer['data'];

      // 2. Reorder DOM elements *within each x-category* so that the
      //    layout assumed by `domMapping` still holds.
      const newElements: SVGGraphicsElement[] = [];
      if (order === 'column') {
        for (let c = 0; c < categoryCount; c++) {
          for (const s of newOrder) {
            newElements.push(elements[c * seriesCount + s]);
          }
        }
      } else {
        for (const s of newOrder) {
          for (let c = 0; c < categoryCount; c++) {
            newElements.push(elements[s * categoryCount + c]);
          }
        }
      }

      // Re-append nodes in `newElements` order, grouped by parent so we
      // don't disturb cross-group ordering.
      reappendInOrder(newElements);
    }
  } catch (err) {
    console.error('[maidr/vegalite] dodged reorder failed:', err);
  }
}

/**
 * How many decimals a number is written with: 2 for `2.25`, 7 for `1e-7`, 0
 * for `1500` or `1e21`.
 *
 * @param value - The number
 * @returns Its decimal places, as `String` writes it
 */
function decimalsOf(value: number): number {
  const [mantissa, exponent = '0'] = String(value).split('e');
  const fraction = mantissa.split('.')[1]?.length ?? 0;
  return Math.min(Math.max(fraction - Number(exponent), 0), 100);
}

/**
 * A histogram's bins, in the order they are drawn, with the empty bins
 * Vega-Lite leaves out put back as bins of 0.
 *
 * Vega-Lite counts a bin with an aggregate, which has no row -- and so no
 * bar -- for a bin no value falls in. Read from those rows, a histogram with
 * a gap lost it: Altair's iris petal lengths, binned by 0.5 from 1 to 7, were
 * read as 10 bins, "1.5 through 2" followed by "3 through 3.5", and the gap
 * the chart shows between the two clusters was in neither the count, the
 * sound nor the braille.
 *
 * Every bin has the width of the bin step, so a gap between one bin's end and
 * the next one's start is a whole number of steps, each an empty bin.
 * `Histogram` pairs its bars with the bins that are not empty, in order, so
 * the drawn bars stay paired with their own bins. Nothing is added when the
 * bins do not share one width, when a drawn bin already counts 0 (a bar that
 * pairing would pass over), or when a gap is not a whole number of steps.
 *
 * @param bins - The bins, in drawn order: ascending left to right, or, along
 *   y, descending from the top
 * @param isHorizontal - Whether the bins run along y
 * @returns The bins with the empty ones in place, or `bins` itself
 */
function withEmptyBins(bins: HistogramPoint[], isHorizontal: boolean): HistogramPoint[] {
  if (bins.length < 2) {
    return bins;
  }
  const start = (bin: HistogramPoint): number => Number(isHorizontal ? bin.yMin : bin.xMin);
  const end = (bin: HistogramPoint): number => Number(isHorizontal ? bin.yMax : bin.xMax);
  const count = (bin: HistogramPoint): number => Number(isHorizontal ? bin.x : bin.y);

  const step = end(bins[0]) - start(bins[0]);
  const slack = Math.abs(step) * 1e-6;
  if (!(step > 0)
    || bins.some(bin => Math.abs(end(bin) - start(bin) - step) > slack || count(bin) === 0)) {
    return bins;
  }

  // An edge computed by adding steps picks up float noise (`0.1 + 0.2`), so
  // it is written to as many decimals as the most precise edge Vega-Lite
  // wrote, and reads as theirs do: '2-2.5' beside '1.5-2'.
  const decimals = Math.max(...bins.flatMap(bin => [start(bin), end(bin)]).map(decimalsOf));
  const edge = (value: number): number => Number(value.toFixed(decimals));
  const empty = (from: number): HistogramPoint => {
    const lo = edge(from);
    const hi = edge(from + step);
    return isHorizontal
      ? { x: 0, y: `${lo}-${hi}`, xMin: 0, xMax: 0, yMin: lo, yMax: hi }
      : { x: `${lo}-${hi}`, y: 0, xMin: lo, xMax: hi, yMin: 0, yMax: 0 };
  };

  const filled: HistogramPoint[] = [bins[0]];
  for (let i = 1; i < bins.length; i++) {
    const previous = bins[i - 1];
    const next = bins[i];
    const rising = start(next) >= end(previous) - slack;
    if (!rising && end(next) > start(previous) + slack) {
      return bins;
    }
    const gap = rising ? start(next) - end(previous) : start(previous) - end(next);
    const missing = Math.round(gap / step);
    if (Math.abs(gap - missing * step) > slack) {
      return bins;
    }
    for (let k = 0; k < missing; k++) {
      filled.push(empty(rising ? end(previous) + k * step : start(previous) - (k + 1) * step));
    }
    filled.push(next);
  }
  return filled;
}

/**
 * For HISTOGRAM layers, pair each data bin with its corresponding DOM
 * element and sort by visual x-position (or y for horizontal). This
 * mirrors {@link sortCategoryMarksByVisualOrder} but applies to histograms
 * specifically, since the post-binning Vega dataset row order is not
 * guaranteed to match the rendered left-to-right bin order — Vega's
 * binning transform sorts by `bin_start` but other transforms
 * (filters, calculate, sample) may reorder rows in the dataset the
 * adapter reads from.
 *
 * The current symptom we're fixing is "nav and announced data are
 * correct, but the highlight rectangle moves randomly" — that
 * indicates `data[i]` is paired with the wrong `<path>`, which is
 * exactly what visual-order sorting fixes.
 */
function sortHistogramBinsByVisualOrder(
  svg: SVGSVGElement,
  layers: MaidrLayer[],
): void {
  for (const layer of layers) {
    if (layer.type !== TraceType.HISTOGRAM) {
      continue;
    }
    if (typeof layer.selectors !== 'string') {
      continue;
    }
    if (!Array.isArray(layer.data)) {
      continue;
    }

    const selector = layer.selectors;
    const elements = Array.from(
      svg.querySelectorAll<SVGGraphicsElement>(selector),
    );
    const data = layer.data as unknown[];

    if (elements.length === 0) {
      continue;
    }
    if (elements.length !== data.length) {
      // Most likely cause: Vega omitted zero-count bins from the DOM,
      // or the selector picked up extra elements. Either way pairing
      // is unsafe — bail and let the existing `mapToSvgElements`
      // zero-bin handling do its best.
      continue;
    }

    // Defensive: skip when the chart isn't laid out yet — sorting on
    // zero rects would produce a non-deterministic permutation.
    if (!isLaidOutForSort(elements[0])) {
      debugLog(`histogram layer "${layer.id}": skipping visual-order sort (chart not laid out)`);
      continue;
    }

    const isHorizontal = layer.orientation === Orientation.HORIZONTAL;

    const pairs = data.map((point, i) => ({
      point,
      element: elements[i],
    }));

    pairs.sort((a, b) => {
      const ra = a.element.getBoundingClientRect();
      const rb = b.element.getBoundingClientRect();
      return isHorizontal ? ra.y - rb.y : ra.x - rb.x;
    });

    // 1. Replace `layer.data` with the visual-order sequence, the bins Vega
    //    drew no bar for put back in it.
    const alreadySorted = pairs.every((p, i) => p.element === elements[i]);
    const bins = withEmptyBins(pairs.map(p => p.point as HistogramPoint), isHorizontal);
    if (!alreadySorted || bins.length !== pairs.length) {
      layer.data = bins as MaidrLayer['data'];
    }

    // 2. Re-append DOM elements in sorted order so `querySelectorAll`
    //    later returns them in the same sequence as `layer.data`.
    if (!alreadySorted) {
      reappendInOrder(pairs.map(p => p.element));
    }
  }
}

/**
 * The row Vega bound to a rendered mark, or `undefined` when there is none.
 *
 * Vega's SVG renderer keeps the scenegraph item a node was drawn for on the
 * node's `__data__`, and the item keeps the data row it came from on `datum`
 * -- the same pairing `resolveMarkItemData` reads off the view's mark
 * datasets.
 *
 * @param element - A rendered mark
 * @returns The row the mark was drawn from, when the renderer bound one
 */
function boundRow(element: Element): Record<string, unknown> | undefined {
  const item = (element as { __data__?: { datum?: unknown } }).__data__;
  const datum = item?.datum;
  return typeof datum === 'object' && datum !== null && !Array.isArray(datum)
    ? datum as Record<string, unknown>
    : undefined;
}

/** One drawn heatmap cell: where the chart put it, and the row behind it. */
interface DrawnCell {
  element: SVGGraphicsElement;
  cx: number;
  cy: number;
  /** Visual row, counted from the top. */
  row: number;
  /** Visual column, counted from the left. */
  col: number;
  /** The row Vega bound to the cell, when it bound one. */
  datum?: Record<string, unknown>;
}

/**
 * The column of the cells' rows that one heatmap axis is read from.
 *
 * The pass is handed an axis' labels rather than its field, so the field is
 * recognised from the rows: every cell carries it, its values are exactly the
 * axis' labels, and it stays the same along the line of cells the axis names
 * -- a column of the grid for x, a row for y. That last test is what tells the
 * two axes apart when they share their labels, as a correlation matrix's do.
 *
 * @param cells  - The drawn cells, each with its row
 * @param labels - The axis' labels
 * @param lineOf - Which line of the grid a cell is on along this axis
 * @returns The field, or `undefined` when no column qualifies
 */
function axisField(
  cells: readonly DrawnCell[],
  labels: readonly string[],
  lineOf: (cell: DrawnCell) => number,
): string | undefined {
  const first = cells[0]?.datum;
  if (!first) {
    return undefined;
  }
  const wanted = new Set(labels);
  return Object.keys(first).find((field) => {
    const lineLabel = new Map<number, string>();
    const seen = new Set<string>();
    for (const cell of cells) {
      if (!cell.datum || !(field in cell.datum)) {
        return false;
      }
      const label = String(cell.datum[field] ?? '');
      const line = lineOf(cell);
      if (!wanted.has(label) || (lineLabel.get(line) ?? label) !== label) {
        return false;
      }
      lineLabel.set(line, label);
      seen.add(label);
    }
    return seen.size === wanted.size;
  });
}

/**
 * The lines of a heatmap's grid along one direction: the drawn cells grouped
 * by where they sit, in the order the lines are drawn.
 *
 * @param cells     - The drawn cells
 * @param at        - A cell's centre along the direction
 * @param tolerance - How far apart two centres on one line can be
 * @returns The lines, first drawn first, each holding its cells
 */
function gridLines(
  cells: readonly DrawnCell[],
  at: (cell: DrawnCell) => number,
  tolerance: number,
): DrawnCell[][] {
  const lines: DrawnCell[][] = [];
  for (const cell of [...cells].sort((a, b) => at(a) - at(b))) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(at(last[0]) - at(cell)) < tolerance) {
      last.push(cell);
    } else {
      lines.push([cell]);
    }
  }
  return lines;
}

/**
 * The place on the grid of each line of drawn cells along one direction.
 *
 * When a cell is drawn on every line of the grid, the k-th line is the k-th
 * place. A grid can also have a line with no cell on it: a bin of a binned
 * axis no value falls in, which the axis keeps as a band of empty cells
 * (#1814). The places are then spaced evenly between the first line and the
 * last, as a binned axis or a band scale draws them, and each line is put at
 * the place its centre falls on. Only a line between two drawn lines can be
 * placed so: nothing says where an undrawn first or last line would be.
 *
 * @param lines    - The drawn lines, first drawn first
 * @param at       - A cell's centre along the direction
 * @param places   - How many places the grid has along the direction
 * @param cellSize - The size of a cell along the direction
 * @returns Each line's place, or `undefined` when the lines cannot be placed
 */
function linePlaces(
  lines: readonly DrawnCell[][],
  at: (cell: DrawnCell) => number,
  places: number,
  cellSize: number,
): number[] | undefined {
  if (lines.length === places) {
    return lines.map((_, i) => i);
  }
  if (lines.length < 2 || lines.length > places) {
    return undefined;
  }
  const first = at(lines[0][0]);
  const step = (at(lines[lines.length - 1][0]) - first) / (places - 1);
  // Cells on neighbouring places do not overlap.
  if (!(step >= cellSize * 0.9)) {
    return undefined;
  }
  const result: number[] = [];
  for (const line of lines) {
    const offset = (at(line[0]) - first) / step;
    const place = Math.round(offset);
    if (Math.abs(offset - place) > 0.1 || place <= (result[result.length - 1] ?? -1)) {
      return undefined;
    }
    result.push(place);
  }
  return result;
}

/**
 * Pair the cells of a heatmap that draws fewer of them than its grid has
 * places, and give the layer a selector per place.
 *
 * Vega draws one rectangle per row of the data. A pair of categories no row
 * names has none, and neither has a row whose colour is null, so the grid has
 * empty places: weather against temperature, coloured by the count of days,
 * has none for a temperature it never rained at. The count of elements then
 * differs from rows times columns, which is the one thing a single selector
 * is paired by, and the layer was announced with no cell outlined.
 *
 * Each drawn cell is put on its row and its column by where it sits. Most
 * labels of an axis come from a row of the data, so their rows and columns
 * hold at least one cell; a bin no value falls in holds none, and its line is
 * found between the drawn ones ({@link linePlaces}). The rows and columns are
 * then named from the rows
 * Vega bound to the cells, as a full grid's are, and each cell is stamped
 * with its place. The layer's selectors become a grid naming the stamps,
 * `null` where nothing is drawn, which `Heatmap` reads as a place to announce
 * and not to outline (#1174).
 *
 * Left alone when the cells' lines cannot be placed on the grid, or when two
 * of them share a place.
 *
 * @param layer          - The heatmap layer, whose data and selectors are rewritten
 * @param data           - The layer's grid, as the converter read it
 * @param cells          - The drawn cells
 * @param cellWidth      - The width of a cell
 * @param cellHeight     - The height of a cell
 * @param containerScope - The chart container's selector prefix
 */
function pairSparseHeatmapCells(
  layer: MaidrLayer,
  data: HeatmapData,
  cells: DrawnCell[],
  cellWidth: number,
  cellHeight: number,
  containerScope: string,
): void {
  const drawnRows = gridLines(cells, cell => cell.cy, cellHeight / 2);
  const drawnColumns = gridLines(cells, cell => cell.cx, cellWidth / 2);
  const rowPlaces = linePlaces(drawnRows, cell => cell.cy, data.y.length, cellHeight);
  const columnPlaces = linePlaces(drawnColumns, cell => cell.cx, data.x.length, cellWidth);
  if (!rowPlaces || !columnPlaces) {
    debugLog(
      `heatmap layer "${layer.id}": ${cells.length} cells on ${drawnRows.length} rows and `
      + `${drawnColumns.length} columns do not fill a grid of ${data.y.length} by ${data.x.length}`,
    );
    return;
  }
  drawnRows.forEach((line, i) => line.forEach((cell) => {
    cell.row = rowPlaces[i];
  }));
  drawnColumns.forEach((line, i) => line.forEach((cell) => {
    cell.col = columnPlaces[i];
  }));
  // Every place of the grid, each holding the cells drawn on it, if any.
  const rows: DrawnCell[][] = data.y.map(() => []);
  drawnRows.forEach((line, i) => rows[rowPlaces[i]].push(...line));
  const columns: DrawnCell[][] = data.x.map(() => []);
  drawnColumns.forEach((line, i) => columns[columnPlaces[i]].push(...line));

  const drawn: (DrawnCell | null)[][] = rows.map(() => columns.map(() => null));
  for (const cell of cells) {
    if (drawn[cell.row][cell.col]) {
      debugLog(`heatmap layer "${layer.id}": two cells are drawn at one place`);
      return;
    }
    drawn[cell.row][cell.col] = cell;
  }

  // Name the rows and columns from the rows Vega bound to the cells. Without
  // them the converter's grid stands, in the order of the scales' domains.
  const xField = axisField(cells, data.x, cell => cell.col);
  const yField = axisField(cells, data.y, cell => cell.row);
  if (xField !== undefined && yField !== undefined) {
    const xIndex = new Map(data.x.map((label, i) => [label, i]));
    const yIndex = new Map(data.y.map((label, i) => [label, i]));
    const x = columns.map(line => String(line[0]?.datum?.[xField] ?? ''));
    const y = rows.map(line => String(line[0]?.datum?.[yField] ?? ''));
    const points = y.map((rowLabel) => {
      const yi = yIndex.get(rowLabel);
      return x.map((columnLabel) => {
        const xi = xIndex.get(columnLabel);
        return yi === undefined || xi === undefined ? null : data.points[yi]?.[xi] ?? null;
      });
    });
    layer.data = { x, y, points };
  } else {
    debugLog(`heatmap layer "${layer.id}": no bound rows, keeping the converter's grid`);
  }

  // Quotes and backslashes would end or escape the attribute value.
  const owner = String(layer.id).replace(/["\\]/g, '_');
  const selectors = drawn.map((line, r) => line.map((cell, c) => {
    if (!cell) {
      return null;
    }
    const stamp = `${owner}/${r}/${c}`;
    cell.element.setAttribute('data-maidr-heat-cell', stamp);
    return `${containerScope} ${cell.element.tagName.toLowerCase()}[data-maidr-heat-cell="${stamp}"]`;
  }));
  // A selector grid's rows run bottom first, the reverse of `data.points`.
  layer.selectors = selectors.reverse();
}

/**
 * For HEATMAP layers, reconcile the data layout (`HeatmapData.x`,
 * `.y`, `.points`) and the DOM emission order with the **visual grid
 * layout** that Vega-Lite renders.
 *
 * Why this is needed
 * ------------------
 * Vega-Lite emits one mark per dataset row in **input row order**,
 * which does NOT necessarily match the visual grid laid out by the
 * x/y scales (which are typically alphabetical or by scale-domain).
 *
 * `Heatmap.mapToSvgElements`'s SVGPath branch (the one our adapter
 * hits, since `buildSelector` returns `path` for `mark: 'rect'`)
 * assumes DOM is in **row-major visual order**:
 *
 *   flatIndex = (numRows - 1 - r) * numCols + c
 *
 * (with the `numRows - 1 - r` flip mirroring the model's reversal of
 * `points` so navigation row 0 = visual bottom). When DOM emission
 * doesn't follow row-major visual order, the highlight rect lands
 * on the wrong cell while the announced text matches the data —
 * the "highlight jumps randomly" symptom.
 *
 * A cell's place in the DOM says nothing about which cell of the payload it
 * is: `extractHeatmapData` orders both axes by the compiled scales' domains
 * (#977), not by the order the rows arrive in. So each drawn cell is named by
 * the row Vega bound to it, which also covers a scale drawn the other way
 * round, whose domain order is not its top-to-bottom order.
 *
 * Strategy
 * --------
 * 1. Cluster the cells sorted by y into visual rows (using a
 *    half-cell-height tolerance), each sorted left to right.
 * 2. Name each visual row and column from the rows Vega bound to the cells;
 *    without them, keep the converter's scale-ordered grid.
 * 3. Rebuild `HeatmapData` so `y` is top-to-bottom labels, `x` is
 *    left-to-right labels, and `points[r][c]` is the value at the
 *    visual cell at row `r` (from top) and column `c` (from left).
 * 4. Re-append DOM nodes in row-major visual order.
 *
 * The model's existing reverse on `y` and `points` then makes
 * navigation row 0 = visual bottom, which is what sighted users
 * expect (Cartesian "first" = bottom).
 *
 * A grid with fewer drawn cells than it has places is paired a cell at a
 * time instead ({@link pairSparseHeatmapCells}): its DOM cannot be put in
 * an order that says which places are empty.
 *
 * @param svg - The chart's SVG
 * @param layers - Every layer of the chart
 * @param containerScope - The chart container's selector prefix
 */
function sortHeatmapCellsByVisualOrder(
  svg: SVGSVGElement,
  layers: MaidrLayer[],
  containerScope: string,
): void {
  for (const layer of layers) {
    if (layer.type !== TraceType.HEATMAP) {
      continue;
    }
    if (typeof layer.selectors !== 'string') {
      continue;
    }
    const data = layer.data as HeatmapData | undefined;
    if (
      !data
      || !Array.isArray(data.x)
      || !Array.isArray(data.y)
      || !Array.isArray(data.points)
    ) {
      continue;
    }

    const ny = data.y.length;
    const nx = data.x.length;
    const expected = nx * ny;
    // A 0- or 1-cell heatmap needs no visual reordering.
    if (expected < 2) {
      continue;
    }

    const elements = Array.from(
      svg.querySelectorAll<SVGGraphicsElement>(layer.selectors),
    );

    if (elements.length === 0 || elements.length > expected) {
      continue;
    }

    // Defensive: skip when the chart isn't laid out — the row/col
    // detection below depends on real bounding rects, and rebuilding
    // the heatmap from zero-rect data would scramble points/labels.
    if (!isLaidOutForSort(elements[0])) {
      debugLog(`heatmap layer "${layer.id}": skipping visual-order sort (chart not laid out)`);
      continue;
    }

    const first = elements[0].getBoundingClientRect();
    const cellHeight = first.height || first.width || 1;
    const cells: DrawnCell[] = elements.map((element) => {
      const rect = element.getBoundingClientRect();
      return {
        element,
        cx: rect.x + rect.width / 2,
        cy: rect.y + rect.height / 2,
        row: 0,
        col: 0,
        datum: boundRow(element),
      };
    });

    // Fewer cells than places: Vega draws no rectangle where the data has no
    // row, or where the row's colour is null.
    if (elements.length < expected) {
      const cellWidth = first.width || first.height || 1;
      pairSparseHeatmapCells(layer, data, cells, cellWidth, cellHeight, containerScope);
      continue;
    }

    // 1. Sort by visual y, then cluster into rows by y proximity.
    const rows = gridLines(cells, cell => cell.cy, cellHeight / 2);

    // Sort each row left-to-right; verify uniform width.
    for (const row of rows) {
      row.sort((a, b) => a.cx - b.cx);
    }
    if (rows.length !== ny || rows.some(r => r.length !== nx)) {
      continue;
    }
    rows.forEach((row, r) => row.forEach((cell, c) => {
      cell.row = r;
      cell.col = c;
    }));

    // 2. Name the drawn rows and columns from the rows Vega bound to the
    //    cells. Vega's SVG renderer binds every mark, so this falls
    //    through only for a DOM it did not draw; the converter's grid
    //    then stands, in the order of the compiled scales' domains, which
    //    is the drawn order unless a scale is reversed.
    const xField = axisField(cells, data.x, cell => cell.col);
    const yField = axisField(cells, data.y, cell => cell.row);
    if (xField !== undefined && yField !== undefined) {
      const xIndex = new Map(data.x.map((label, i) => [label, i]));
      const yIndex = new Map(data.y.map((label, i) => [label, i]));
      const labelOf = (cell: DrawnCell, field: string): string =>
        String(cell.datum?.[field] ?? '');
      const valueOf = (cell: DrawnCell): number | null => {
        const yi = yIndex.get(labelOf(cell, yField));
        const xi = xIndex.get(labelOf(cell, xField));
        return yi === undefined || xi === undefined ? null : data.points[yi]?.[xi] ?? null;
      };

      // 3. Rebuild HeatmapData in visual top→bottom, left→right order.
      const newY = rows.map(r => labelOf(r[0], yField));
      const newX = rows[0].map(c => labelOf(c, xField));
      const newPoints = rows.map(r => r.map(valueOf));
      layer.data = { x: newX, y: newY, points: newPoints };
    } else {
      debugLog(`heatmap layer "${layer.id}": no bound rows, keeping the converter's grid`);
    }

    // Leave the DOM alone when it is already in canonical row-major
    // visual order — avoids a needless reflow.
    const flatVisual = rows.flat();
    if (flatVisual.every((c, i) => c.element === elements[i])) {
      continue;
    }

    // 4. Re-append DOM elements in visual row-major order so
    //    Heatmap.mapToSvgElements's path branch (flatIndex =
    //    (numRows-1-r)*numCols + c) lands on the right cell.
    reappendInOrder(flatVisual.map(c => c.element));
  }
}

/**
 * Read the X-axis tick labels in **visual left-to-right order**.
 *
 * Vega-Lite renders both X and Y axes inside `g.role-axis` groups; we
 * pick the one whose label texts vary along the X-screen direction
 * (vs. Y) and return their `textContent` sorted by screen X. Returns
 * `[]` when no suitable axis can be found (e.g. quantitative axis with
 * tick labels not laid out as discrete categories).
 *
 * Used by {@link sortLinesByVisualOrder} to align line-chart data with
 * the visual order Vega-Lite renders for nominal/ordinal X scales.
 *
 * `root` is the element to search under — the whole SVG for single-panel
 * charts, or one panel's cell group for multi-panel charts whose cells
 * carry their own axes (repeat).
 */
function readXAxisLabelsInVisualOrder(root: Element): string[] {
  const axisGroups = Array.from(root.querySelectorAll<SVGGElement>('g.role-axis'));
  let bestLabels: string[] = [];
  let bestVariance = -1;

  for (const axisGroup of axisGroups) {
    const texts = Array.from(axisGroup.querySelectorAll<SVGTextElement>('text'));
    if (texts.length < 2)
      continue;

    // Defensive: if the axis text isn't laid out, every getBoundingClientRect
    // returns zero and the variance comparison below is meaningless.
    if (!isLaidOutForSort(texts[0])) {
      continue;
    }

    const items = texts
      .map((t) => {
        const r = t.getBoundingClientRect();
        return {
          x: r.left + r.width / 2,
          y: r.top + r.height / 2,
          label: (t.textContent ?? '').trim(),
        };
      })
      .filter(it => it.label.length > 0);

    if (items.length < 2)
      continue;

    const xs = items.map(it => it.x);
    const ys = items.map(it => it.y);
    const xVar = Math.max(...xs) - Math.min(...xs);
    const yVar = Math.max(...ys) - Math.min(...ys);

    // X axis: text x-positions vary more than y-positions.
    if (xVar > yVar && xVar > bestVariance) {
      const sorted = items.slice().sort((a, b) => a.x - b.x);
      bestLabels = sorted.map(it => it.label);
      bestVariance = xVar;
    }
  }

  return bestLabels;
}

/**
 * The layers whose points sit at a value on the y axis, which can be one of
 * the levels the axis names.
 */
const READ_AGAINST_Y_AXIS = new Set<TraceType>([
  TraceType.LINE,
  TraceType.STEP,
  TraceType.AREA,
  TraceType.SMOOTH,
  TraceType.BUMP,
]);

/**
 * Whether an axis label is a number as d3-format writes one: grouping
 * separators and the typographic minus sign allowed.
 *
 * @param text - The label
 * @returns True for a plain numeral
 */
function isNumeral(text: string): boolean {
  const plain = text.replace(/\u2212/g, '-').replace(/[,\s]/g, '');
  return plain !== '' && Number.isFinite(Number(plain));
}

/**
 * Whether an axis label writes its own tick's value, as a label that formats
 * a number does: `50%` for 50 or for 0.5, `$1,000` for 1000.
 *
 * @param text - The label
 * @param value - The value of its tick
 * @returns True when the label carries the value's numeral
 */
function writesItsValue(text: string, value: number): boolean {
  const plain = text.replace(/\u2212/g, '-').replace(/[,\s]/g, '');
  return [value, Number((value * 100).toFixed(10))].some(numeral => plain.includes(String(numeral)));
}

/**
 * The names a chart's one vertical axis gives its tick values, when they are
 * names rather than numerals.
 *
 * Vega binds each axis label to its tick, whose `value` is what the label
 * stands for; the text is what the axis draws for it, after any `labelExpr`.
 * An axis whose labels are all numerals names nothing, and nor does one
 * each of whose labels writes its own value: a `labelExpr` such as
 * `datum.value + '%'` formats the numbers rather than naming levels. With
 * more than one vertical axis -- a dual-axis chart, a grid of panels --
 * there is no telling which one a layer is read against, so none is used.
 *
 * @param root - The chart's SVG, or one panel of it
 * @returns The names by tick value, or `null`
 */
function axisLevelNames(root: Element): Map<number, string> | null {
  const vertical: Array<Array<{ value: number; text: string }>> = [];
  for (const axis of Array.from(root.querySelectorAll('g.role-axis'))) {
    const texts = Array.from(axis.querySelectorAll<SVGTextElement>('g.role-axis-label text'));
    if (texts.length < 2 || !isLaidOutForSort(texts[0]))
      continue;
    const labels = texts.map((text) => {
      const tick = (text as { __data__?: { datum?: { value?: unknown } } }).__data__?.datum;
      const box = text.getBoundingClientRect();
      return {
        value: tick?.value,
        text: (text.textContent ?? '').trim(),
        x: box.left + box.width / 2,
        y: box.top + box.height / 2,
      };
    });
    const spread = (pick: (label: { x: number; y: number }) => number): number =>
      Math.max(...labels.map(pick)) - Math.min(...labels.map(pick));
    if (spread(label => label.y) <= spread(label => label.x))
      continue;
    const named = labels.filter((label): label is typeof label & { value: number } =>
      typeof label.value === 'number' && label.text !== '');
    if (named.length !== labels.length)
      return null;
    vertical.push(named);
  }
  if (vertical.length !== 1
    || vertical[0].every(label => isNumeral(label.text) || writesItsValue(label.text, label.value))) {
    return null;
  }
  return new Map(vertical[0].map(label => [label.value, label.text]));
}

/**
 * Whether a spec names the values of a y axis with a `labelExpr` -- on any of
 * its views, since the composite's children and layers draw their own or a
 * shared axis.
 *
 * @param spec - The spec, or one of its views
 * @returns True when some view's y axis carries a `labelExpr`
 */
function namesYAxisValues(spec: VegaLiteSpec | undefined): boolean {
  if (!spec)
    return false;
  const axis = spec.encoding?.y?.axis as { labelExpr?: unknown } | null | undefined;
  if (typeof axis?.labelExpr === 'string' && axis.labelExpr.trim() !== '')
    return true;
  const children = [
    ...(spec.layer ?? []),
    ...(spec.hconcat ?? []),
    ...(spec.vconcat ?? []),
    ...(spec.concat ?? []),
  ];
  return children.some(namesYAxisValues) || namesYAxisValues(spec.spec);
}

/**
 * For a line read against a y axis that names its levels, give every point
 * the name of the level it sits on.
 *
 * A chart whose y is a category coded as a number -- a hypnogram's sleep
 * stages, a Likert scale -- draws the codes as names with Vega-Lite's
 * `labelExpr`. `LinePoint.label` carries such a name beside the numeric `y`
 * that sonification, braille and the range read, and the converter cannot
 * fill it: the names exist only once Vega has drawn the axis. py-maidr's
 * Altair hypnogram, whose axis reads N3, N2, N1, REM, Awake, was announced as
 * "Sleep stage is 3".
 *
 * Only for a spec that writes a `labelExpr` for a y axis: an axis whose labels
 * are merely formatted (`$10`, `50%`, `2.5M`) measures its values rather than
 * naming them, and its points keep their numbers -- as they do under a
 * `labelExpr` that only formats them, whose every label writes its own value.
 * And only when every point sits on a named tick, so a line that passes
 * through tick values on a continuous axis keeps its numbers too. A name the
 * layer already carries stays.
 *
 * @param svg - The chart's SVG
 * @param layers - Every layer of the chart
 * @param spec - The spec the chart was drawn from
 * @param cellDomMap - Each panel layer's own root, for charts of panels
 */
function nameLevelsFromAxis(
  svg: SVGSVGElement,
  layers: MaidrLayer[],
  spec: VegaLiteSpec,
  cellDomMap?: Map<MaidrLayer, CellDomInfo>,
): void {
  if (!namesYAxisValues(spec))
    return;
  let chartLevels: Map<number, string> | null | undefined;
  for (const layer of layers) {
    if (!READ_AGAINST_Y_AXIS.has(layer.type) || !Array.isArray(layer.data)
      || !layer.data.every(Array.isArray)) {
      continue;
    }
    const panel = cellDomMap?.get(layer)?.root;
    let levels = panel ? axisLevelNames(panel) : null;
    if (!levels) {
      if (chartLevels === undefined)
        chartLevels = axisLevelNames(svg);
      levels = chartLevels;
    }
    if (!levels)
      continue;

    const points = (layer.data as LinePoint[][]).flat().filter(
      (point): point is LinePoint & { y: number } => typeof point.y === 'number',
    );
    const names = levels;
    if (points.length === 0 || !points.every(point => names.has(point.y)))
      continue;
    for (const point of points) {
      if (point.label === undefined || point.label === '')
        point.label = names.get(point.y);
    }
    debugLog(`${layer.type} layer "${layer.id}": named its points by the y axis' levels`);
  }
}

/**
 * The layers `extractLineData` emits, which all share one geometry: one
 * `<path>` per series, whose vertices Vega writes in the order it drew them.
 *
 * They therefore all need {@link sortLinesByVisualOrder}. Only `LINE` used to
 * reach it, which left an area, a staircase and a bump chart in the rows'
 * order while their paths ran in the axis' -- and the highlight comes from
 * that path, so the two were mis-paired rather than merely read backwards
 * (#1042). Parallel coordinates share the geometry, one polyline per
 * observation across axes Vega-Lite sorts like any nominal x, and were read
 * in the fold's order.
 */
const LINE_SHAPED = new Set<TraceType>([
  TraceType.LINE,
  TraceType.AREA,
  TraceType.STEP,
  TraceType.STACKED_AREA,
  TraceType.NORMALIZED_AREA,
  TraceType.BUMP,
  TraceType.PARALLEL,
]);

/**
 * Which of those are read down a column rather than along a series.
 *
 * `AreaTrace` derives the running total at column `c` by summing `data[s][c]`
 * over the bands, so the columns of every series have to name the same
 * category. That makes the permutation all-or-nothing for these -- see
 * {@link sortLinesByVisualOrder}. A parallel coordinates plot reads the order
 * of its axes off its observations, so they too have to keep one order.
 */
const READ_BY_COLUMN = new Set<TraceType>([
  TraceType.STACKED_AREA,
  TraceType.NORMALIZED_AREA,
  TraceType.PARALLEL,
]);

/**
 * For LINE layers, Vega-Lite renders the `<path>`'s `d` attribute with
 * M/L commands in **visual x-axis order** (alphabetical by default for
 * nominal/ordinal scales), but `extractLineData` returns
 * `LinePoint[][]` in **insertion order**. MAIDR's `LineTrace`
 * highlights synthetic circles derived from path coordinates (visual
 * order) but announces `data[seriesIdx][i]` from insertion order — so
 * the green dot lands on Aug while the text reads "Feb, 32".
 *
 * Fix: read the X-axis tick labels in visual position order, then
 * reorder each series' data so `data[seriesIdx][i].x === axisLabels[i]`.
 *
 * No DOM mutation is needed — `LineTrace.mapViaPathParsing` already
 * walks the path in visual order; we only have to align the data
 * array. Skipped for numeric/temporal axes (where natural ordering
 * matches insertion order) and for layers whose data labels can't be
 * matched against axis ticks.
 *
 * Multi-panel awareness: when `cellDomMap` provides a per-panel root for
 * a layer, axis labels are read from that panel first (repeat cells have
 * their own axes, possibly with different domains per cell) and only
 * fall back to the whole SVG when the panel has no labelled axis of its
 * own (facet cells share axes rendered in the header/footer groups).
 */
function sortLinesByVisualOrder(
  svg: SVGSVGElement,
  layers: MaidrLayer[],
  cellDomMap?: Map<MaidrLayer, CellDomInfo>,
): void {
  let svgAxisLabels: string[] | null = null;

  for (const layer of layers) {
    if (!LINE_SHAPED.has(layer.type))
      continue;
    if (!Array.isArray(layer.data) || layer.data.length === 0)
      continue;

    const seriesArr = layer.data as LinePoint[][];

    // Skip when the data is purely numeric/temporal — Vega renders
    // those in natural numeric order, which already matches the
    // insertion order of the converter.
    let hasStringX = false;
    for (const series of seriesArr) {
      if (series.length > 0 && typeof series[0].x === 'string') {
        hasStringX = true;
        break;
      }
    }
    if (!hasStringX)
      continue;

    // Resolve axis labels: the layer's own panel first, then the SVG-wide
    // labels (lazily resolved once per call).
    let axisLabels: string[] = [];
    const cellRoot = cellDomMap?.get(layer)?.root;
    if (cellRoot) {
      axisLabels = readXAxisLabelsInVisualOrder(cellRoot);
    }
    if (axisLabels.length === 0) {
      if (svgAxisLabels === null) {
        svgAxisLabels = readXAxisLabelsInVisualOrder(svg);
      }
      axisLabels = svgAxisLabels;
    }
    if (axisLabels.length === 0) {
      debugLog(`line layer "${layer.id}": no X-axis labels found, skipping visual-order sort`);
      continue;
    }

    // A stacked band is read by COLUMN: `AreaTrace` derives the running total
    // at column `c` by summing `data[s][c]` down the series. Permuting one
    // series and not another would pair one band's `D` with the next band's
    // `A` and total two different categories together, so those layers take
    // the permutation all or not at all -- the rule
    // `reorderSegmentedColumnsByVisualOrder` already applies to a segmented
    // bar, for the same reason (#1042). An unstacked multi-line has no such
    // tie between its series, so a series these labels do not describe simply
    // goes unpermuted while its siblings are corrected.
    const byColumn = READ_BY_COLUMN.has(layer.type);
    const permuted = new Map<number, LinePoint[]>();
    let declined = false;

    for (let s = 0; s < seriesArr.length; s++) {
      const series = seriesArr[s];
      if (series.length < 2)
        continue;

      const map = new Map<string, LinePoint>();
      for (const pt of series) {
        map.set(String(pt.x), pt);
      }

      const reordered: LinePoint[] = [];
      for (const label of axisLabels) {
        const pt = map.get(label);
        if (pt !== undefined)
          reordered.push(pt);
      }

      // Only swap when the reorder is complete (every data point
      // matched an axis label) and actually differs from the original.
      if (reordered.length !== series.length) {
        declined = true;
        continue;
      }
      const same = reordered.every((pt, i) => pt === series[i]);
      if (same)
        continue;

      permuted.set(s, reordered);
    }

    if (byColumn && declined) {
      debugLog(
        `${layer.type} layer "${layer.id}": a series does not match the axis `
        + 'labels, so the columns are left as they arrived',
      );
      continue;
    }

    for (const [s, reordered] of permuted) {
      seriesArr[s] = reordered;
    }

    if (permuted.size > 0) {
      debugLog(`${layer.type} layer "${layer.id}": reordered series data to match visual x-axis order`);
    }
  }
}

/**
 * Give each series of a layer drawn as one path per series a selector of its
 * own.
 *
 * Vega draws a colour-split line's series as paths under the same classes,
 * so `buildLineSelectors` cannot tell them apart and repeats one selector
 * per series; `LineTrace` then takes the r-th match for series r. It first
 * tries each selector as one element per *point*, though, and takes it so
 * whenever the selector matches as many elements as the series has points.
 * A chart with as many series as points per series -- three competitors
 * over three rounds, three cars over three axes -- was therefore highlighted
 * as a whole line chosen by the column, and Up/Down never moved it.
 *
 * The r-th match is stamped with its series and series r is given a
 * selector naming the stamp: the pairing `LineTrace` made, without the
 * ambiguity. Left alone when the matches do not come one per series, and
 * when a series has a single point, which `LineTrace` would take its whole
 * path for, costing the other series their markers.
 *
 * @param svg - The chart's SVG
 * @param layers - Every layer of the chart
 * @param containerScope - The chart container's selector prefix
 */
function distinguishSeriesSelectors(
  svg: SVGSVGElement,
  layers: MaidrLayer[],
  containerScope: string,
): void {
  for (const layer of layers) {
    const selectors = layer.selectors;
    if (!Array.isArray(selectors) || selectors.length < 2)
      continue;
    const shared = selectors[0];
    if (typeof shared !== 'string' || !selectors.every(selector => selector === shared))
      continue;
    const series = layer.data;
    if (!Array.isArray(series) || series.length !== selectors.length
      || !series.every(points => Array.isArray(points) && points.length > 1)) {
      continue;
    }

    const paths = Array.from(svg.querySelectorAll<SVGElement>(shared));
    if (paths.length !== selectors.length) {
      debugLog(
        `${layer.type} layer "${layer.id}": ${paths.length} paths for `
        + `${selectors.length} series, so the series keep their shared selector`,
      );
      continue;
    }

    // Quotes and backslashes would end or escape the attribute value.
    const owner = String(layer.id).replace(/["\\]/g, '_');
    layer.selectors = paths.map((path, r) => {
      const stamp = `${owner}/${r}`;
      path.setAttribute('data-maidr-series', stamp);
      return `${containerScope} ${path.tagName.toLowerCase()}[data-maidr-series="${stamp}"]`;
    });
  }
}

/**
 * Mark the points of each colour group of a scatter, and give the group a
 * selector naming its marks.
 *
 * A group leaves the converter with the places of its points among the
 * elements of its mark's group (see `colourGroupPlaces`), which are read
 * here by index, before MAIDR has inserted anything among them. MAIDR inserts
 * a hidden copy beside each element a layer's selector names when it reads
 * the layer, so places counted once the first group was read took in its
 * copies: the iris scatter's versicolor point at 4.9 by 2.4 was outlined on a
 * setosa point at 5.2 by 3.4. Each group's points are marked with its id,
 * which a copy of another group's point does not carry.
 *
 * Places that do not name one drawn element per point were not counted among
 * the marks the chart drew, and the elements they name may be any group's.
 * Such a group is left without a selector, heard and felt but not outlined,
 * and a warning says so.
 *
 * @param svg - The chart's SVG
 * @param layers - Every layer of the chart
 * @param containerScope - The chart container's selector prefix
 */
function stampColourGroups(svg: SVGSVGElement, layers: MaidrLayer[], containerScope: string): void {
  for (const layer of layers) {
    const places = colourGroupPlaces(layer);
    if (!places)
      continue;
    const points: Element[] = [];
    for (const group of Array.from(svg.querySelectorAll(scopeSelector(places.marks, containerScope)))) {
      for (const position of places.positions) {
        const point = group.children[position];
        if (point?.tagName.toLowerCase() === places.element)
          points.push(point);
      }
    }
    const count = Array.isArray(layer.data) ? layer.data.length : 0;
    if (points.length !== count) {
      console.warn(
        `[maidr/vegalite] The ${count} points of scatter layer "${layer.name ?? layer.id}" `
        + `name ${points.length} drawn marks, so they are read without an outline.`,
      );
      continue;
    }
    // Quotes and backslashes would end or escape the attribute value.
    const owner = String(layer.id).replace(/["\\]/g, '_');
    for (const point of points)
      point.setAttribute('data-maidr-group', owner);
    layer.selectors = `${containerScope} ${places.element}[data-maidr-group="${owner}"]`;
  }
}

/**
 * The layer types whose bands are stacked on one another, read as listed from
 * the bottom of the stack up.
 */
const STACKED_BANDS = new Set<TraceType>([
  TraceType.STACKED_AREA,
  TraceType.NORMALIZED_AREA,
]);

/**
 * For stacked area layers, list the bands from the bottom of the stack up,
 * as the chart draws them.
 *
 * MAIDR reads a stacked area's bands as listed from the bottom of the stack
 * up: `AreaTrace` sums a column's values down the listed bands for each
 * band's running total, and Up moves to the band listed next. The converter
 * lists the bands in the order their rows first appear, while Vega-Lite
 * stacks a vertical stack's bands in descending order of the field that
 * splits them, unless an `order` channel says otherwise -- so rows listing
 * Zeta, Alpha, Mid were read in that order under a stack drawn Zeta, Mid,
 * Alpha from the bottom.
 *
 * The bands are put in the order they are drawn: bottom first for a vertical
 * stack, left first for a horizontal one, read from where each band's path
 * sits. A band's centre is below the centre of every band stacked on it,
 * since bands do not cross. Each band takes with it the selector of its own
 * that {@link distinguishSeriesSelectors} gives it, so its highlight stays on
 * its path.
 *
 * Left alone when a band has no path of its own -- the paths do not come one
 * per band, as when an `order` channel splits every band into a path per
 * row -- and when the chart is not laid out.
 *
 * @param svg - The chart's SVG
 * @param layers - Every layer of the chart
 */
function sortStackedBandsByDrawnOrder(svg: SVGSVGElement, layers: MaidrLayer[]): void {
  for (const layer of layers) {
    if (!STACKED_BANDS.has(layer.type))
      continue;
    const bands = layer.data;
    const selectors = layer.selectors as unknown;
    if (!Array.isArray(bands) || bands.length < 2 || !Array.isArray(selectors)
      || selectors.length !== bands.length) {
      continue;
    }

    const own = selectors.filter((selector): selector is string => typeof selector === 'string');
    const paths = own.map((selector) => {
      const matches = svg.querySelectorAll<SVGGraphicsElement>(selector);
      return matches.length === 1 ? matches[0] : undefined;
    });
    if (own.length !== bands.length || paths.includes(undefined)) {
      debugLog(`${layer.type} layer "${layer.id}": a band has no path of its own, so the bands keep their order`);
      continue;
    }
    const drawn = paths as SVGGraphicsElement[];
    if (!isLaidOutForSort(drawn[0])) {
      debugLog(`${layer.type} layer "${layer.id}": skipping band reorder (chart not laid out)`);
      continue;
    }

    const centres = drawn.map((path) => {
      const rect = path.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    });
    const spread = (values: number[]): number => Math.max(...values) - Math.min(...values);
    const vertical = spread(centres.map(c => c.y)) >= spread(centres.map(c => c.x));
    // The page's y grows downward, so the bottom band has the largest.
    const order = drawn
      .map((_, band) => band)
      .sort((a, b) => vertical ? centres[b].y - centres[a].y : centres[a].x - centres[b].x);
    if (order.every((band, at) => band === at))
      continue;

    layer.data = order.map(band => bands[band]) as MaidrLayer['data'];
    layer.selectors = order.map(band => own[band]);
    debugLog(`${layer.type} layer "${layer.id}": listed the bands from the bottom of the stack up`);
  }
}

/**
 * Whether a box plot's value axis draws its values against the screen's
 * usual direction: larger values lower down a vertical axis, or further left
 * along a horizontal one, as `scale: { reverse: true }` draws them.
 *
 * Read from the axis Vega drew: each label is bound to its tick, whose
 * `value` it stands for, so two labels say which way the values run. Without
 * a readable axis -- one hidden with `axis: null` -- the usual direction is
 * assumed.
 *
 * @param root - The box plot's panel, or the chart's SVG
 * @param vertical - Whether the values run up the y axis
 * @returns True when the values run down (or leftwards)
 */
function valuesRunBackwards(root: Element, vertical: boolean): boolean {
  for (const axis of Array.from(root.querySelectorAll('g.role-axis'))) {
    const ticks = Array.from(axis.querySelectorAll<SVGTextElement>('g.role-axis-label text'))
      .map((text) => {
        const value = (text as { __data__?: { datum?: { value?: unknown } } }).__data__?.datum?.value;
        const box = text.getBoundingClientRect();
        return { value, x: box.left + box.width / 2, y: box.top + box.height / 2 };
      })
      .filter((tick): tick is { value: number; x: number; y: number } => typeof tick.value === 'number');
    if (ticks.length < 2)
      continue;
    const low = ticks.reduce((a, b) => (b.value < a.value ? b : a));
    const high = ticks.reduce((a, b) => (b.value > a.value ? b : a));
    const along = vertical ? low.y - high.y : high.x - low.x;
    const across = vertical ? Math.abs(high.x - low.x) : Math.abs(high.y - low.y);
    // The other positional axis, or labels that are not laid out.
    if (Math.abs(along) <= across)
      continue;
    return along < 0;
  }
  return false;
}

/**
 * Give one side of a box's drawn outliers the values the data holds.
 *
 * The converter takes a box's outliers from the observations themselves, so
 * they are exact; the values estimated from where each symbol is drawn are
 * not, and are rounded on top. When the two lists agree in length, the drawn
 * symbols -- already in ascending order of position -- take the observed
 * values in ascending order. Otherwise the estimates stand, since they are
 * the only values paired with a symbol.
 *
 * @param drawn - The symbols on one side of a box, in ascending order
 * @param observed - The converter's outliers on the same side, if any
 */
function adoptObservedOutliers(
  drawn: Array<{ value: number }>,
  observed: number[] | undefined,
): void {
  if (!observed || observed.length !== drawn.length) {
    return;
  }
  const ascending = [...observed].sort((a, b) => a - b);
  drawn.forEach((outlier, k) => {
    outlier.value = ascending[k];
  });
}

/**
 * For BOX layers, replace the placeholder single-string selector
 * (`"g.mark-rect.role-mark.{marks} path"`) with a properly typed
 * `BoxSelector[]` (one entry per box group), populate outlier
 * values into `BoxPoint.lowerOutliers` / `.upperOutliers`, and stamp
 * `data-maidr-box-index` / `data-maidr-box-part` attributes on each
 * sub-mark element so attribute-scoped selectors uniquely identify
 * each part regardless of how Vega-Lite nests `<g class="mark-group">`
 * wrappers around the rendered sub-marks.
 *
 * Why this is needed
 * ------------------
 * Vega-Lite's `mark: 'boxplot'` is a composite that compiles to four
 * sub-mark groups, **each containing all groups' sub-marks mixed
 * together** rather than one group per box:
 *   - `g.mark-rect`   (one `<path>` per group: Q1–Q3 box)
 *   - `g.mark-rule`   (two `<line>`s per group: lower & upper whiskers)
 *   - `g.mark-tick`   (one `<path>` per group: median tick)
 *   - `g.mark-symbol` (variable `<path>` per outlier)
 *
 * MAIDR's `BoxTrace.mapToSvgElements` expects `BoxSelector[]` with
 * one entry per group, each containing per-sub-mark CSS selectors.
 * The current adapter passes a single string, so the type cast in
 * `BoxTrace` results in `mapToSvgElements` returning `null` and no
 * highlight is drawn at all.
 *
 * Strategy
 * --------
 * 1. Query each sub-mark group (rects, rules, ticks, outliers).
 * 2. Validate counts: `N` rects, `N` ticks, `2N` rules.
 * 3. Pair sub-marks to box groups by visual cx (vertical) / cy
 *    (horizontal). For each rect, find its 2 nearest rules
 *    (whiskers) and 1 nearest tick (median).
 * 4. Distinguish min vs max whisker by cy (vertical: larger cy is
 *    visually lower → min) or cx (horizontal: smaller cx is the
 *    "min" side).
 * 5. For each outlier, assign to the nearest group; classify upper
 *    vs lower by comparing its cy/cx to the rect centre.
 * 6. Give each outlier the converter's value for it, in ascending
 *    order of position; where the converter's list does not match the
 *    drawn symbols in length, estimate it by linear interpolation
 *    between the `min` rule's far-end pixel anchor (= `BoxPoint.min`)
 *    and the `max` rule's far-end anchor (= `BoxPoint.max`), rounded
 *    to an integer.
 * 7. Re-append elements in deterministic group-major order and stamp
 *    `data-maidr-box-index` / `data-maidr-box-part` attributes on
 *    each sub-mark (rect, rules, tick, outliers).
 * 8. Reorder `layer.data` to match the new visual group order and
 *    populate the outlier arrays.
 * 9. Replace `layer.selectors` with the new `BoxSelector[]` built
 *    from attribute-scoped selectors (avoids `:nth-of-type()` which
 *    is ambiguous under Vega-Lite's nested `<g class="mark-group">`
 *    wrappers).
 *
 * Caveats
 * -------
 * - Assumes the y-scale is linear (true for the typical box plot;
 *   logs and bails on degenerate cases like zero IQR).
 * - An outlier value estimated from pixels (step 6) may differ by ±1
 *   unit due to rounding.
 * - Bails (with a diag log) on any structural surprise (count
 *   mismatch, unparseable selector); the layer remains in its
 *   current (already-broken) state — never worse.
 */
function buildBoxPlotSelectorsFromDom(
  svg: SVGSVGElement,
  layers: MaidrLayer[],
  cellDomMap?: Map<MaidrLayer, CellDomInfo>,
  containerScope?: string,
): void {
  for (const layer of layers) {
    if (layer.type !== TraceType.BOX) {
      continue;
    }
    if (typeof layer.selectors !== 'string') {
      continue;
    }
    if (!Array.isArray(layer.data)) {
      continue;
    }
    const data = layer.data as BoxPoint[];
    const N = data.length;
    if (N === 0) {
      continue;
    }

    // Multi-panel awareness: scope the group discovery to the layer's own
    // panel so sibling panels' boxes don't contaminate the pairing, and
    // prefix the attribute selectors built in step 9 with the panel scope
    // — every panel numbers its boxes from 0, so the bare attribute
    // selector would match all panels at document level. Single-panel
    // layers fall back to the chart's container scope for the same
    // reason: every CHART numbers its boxes from 0 too, so a bare
    // attribute selector would match another chart's boxes when several
    // box plots share the page.
    const cellInfo = cellDomMap?.get(layer);
    const root: Element = cellInfo?.root ?? svg;
    const scopePrefix = cellInfo
      ? `${cellInfo.scope} `
      : (containerScope ? `${containerScope} ` : '');

    // 0. Discover sub-mark groups in the rendered DOM.
    //
    //    Vega-Lite v5 compiles `mark: 'boxplot'` to a nested layered
    //    spec. The actual DOM has FIVE groups:
    //      - g.mark-symbol.role-mark.layer_0_layer_0_marks    → outliers
    //      - g.mark-rule.role-mark.layer_0_layer_1_layer_0_marks → 1
    //          whisker line per box (one of {lower, upper})
    //      - g.mark-rule.role-mark.layer_0_layer_1_layer_1_marks → 1
    //          whisker line per box (the other side)
    //      - g.mark-rect.role-mark.layer_1_layer_0_marks       → IQ box
    //          (one path per box; data-bearing aria-labels)
    //      - g.mark-rect.role-mark.layer_1_layer_1_marks       → median
    //          bar (one 1px-tall path per box; no aria-label)
    //
    //    The placeholder `marksClass` in `layer.selectors` does not
    //    correspond to any single group, so we must discover groups by
    //    scanning the DOM and disambiguating IQ vs median (by aria-label
    //    presence) and lower vs upper whisker (by geometric position).
    const allRectGroups = Array.from(
      root.querySelectorAll<SVGGElement>('g.mark-rect.role-mark'),
    );
    const allRuleGroups = Array.from(
      root.querySelectorAll<SVGGElement>('g.mark-rule.role-mark'),
    );
    const allSymbolGroups = Array.from(
      root.querySelectorAll<SVGGElement>('g.mark-symbol.role-mark'),
    );

    // IQ rect group's first path has a non-empty aria-label; the
    // median rect group's paths have no aria-label.
    let iqRectGroup: SVGGElement | null = null;
    let medianRectGroup: SVGGElement | null = null;
    for (const g of allRectGroups) {
      const firstPath = g.querySelector('path');
      if (!firstPath) {
        continue;
      }
      const ariaLabel = firstPath.getAttribute('aria-label') ?? '';
      if (ariaLabel.length > 0) {
        if (!iqRectGroup) {
          iqRectGroup = g;
        }
      } else if (!medianRectGroup) {
        medianRectGroup = g;
      }
    }
    if (!iqRectGroup || !medianRectGroup || allRuleGroups.length < 2) {
      continue;
    }

    // 1. Query sub-marks within each discovered group.
    const rects = Array.from(
      iqRectGroup.querySelectorAll<SVGGraphicsElement>('path'),
    );
    const ticks = Array.from(
      medianRectGroup.querySelectorAll<SVGGraphicsElement>('path'),
    );
    const ruleGroupAEls = Array.from(
      allRuleGroups[0].querySelectorAll<SVGGraphicsElement>('line'),
    );
    const ruleGroupBEls = Array.from(
      allRuleGroups[1].querySelectorAll<SVGGraphicsElement>('line'),
    );
    const outliers = allSymbolGroups.length > 0
      ? Array.from(
          allSymbolGroups[0].querySelectorAll<SVGGraphicsElement>('path'),
        )
      : [];

    // 2. Validate counts.
    if (
      rects.length !== N
      || ticks.length !== N
      || ruleGroupAEls.length !== N
      || ruleGroupBEls.length !== N
    ) {
      continue;
    }

    // Defensive: every step below depends on real bounding rects
    // (sort by visual position, lower/upper whisker classification,
    // outlier interpolation). Bail out if the chart isn't laid out
    // yet — the existing single-string selector remains in place and
    // BoxTrace will fall back to its standard mapping.
    if (!isLaidOutForSort(rects[0])) {
      debugLog(`box layer "${layer.id}": skipping selector rebuild (chart not laid out)`);
      continue;
    }

    const isVertical = layer.orientation !== Orientation.HORIZONTAL;
    // A reversed value axis draws the minimum where the maximum usually is,
    // so every comparison of positions below turns round with it. Read as
    // drawn the usual way, the whisker ends swapped, each outlier was filed on
    // the other side of its box, and its value read off the wrong end.
    const backwards = valuesRunBackwards(root, isVertical);

    interface ElInfo {
      el: SVGGraphicsElement;
      cx: number;
      cy: number;
      rect: DOMRect;
    }
    const toInfo = (el: SVGGraphicsElement): ElInfo => {
      const r = el.getBoundingClientRect();
      return {
        el,
        cx: r.x + r.width / 2,
        cy: r.y + r.height / 2,
        rect: r,
      };
    };

    const rectInfos = rects.map(toInfo);
    const tickInfos = ticks.map(toInfo);
    const ruleAInfos = ruleGroupAEls.map(toInfo);
    const ruleBInfos = ruleGroupBEls.map(toInfo);
    const outlierInfos = outliers.map(toInfo);

    // 3. Sort each per-box collection in visual order. Because rects,
    //    ticks, and the two rule arrays each contain exactly N elements
    //    (one per box), sorting them by the same axis pairs them up
    //    index-wise without any nearest-neighbour matching.
    const cmpVisual = (a: ElInfo, b: ElInfo): number =>
      isVertical ? a.cx - b.cx : a.cy - b.cy;
    rectInfos.sort(cmpVisual);
    tickInfos.sort(cmpVisual);
    ruleAInfos.sort(cmpVisual);
    ruleBInfos.sort(cmpVisual);

    // 4. Classify rule groups: which is the lower-whisker group and
    //    which is the upper-whisker group? Each group has N lines (one
    //    per box). For vertical boxplots, the lower whisker extends
    //    BELOW the box (visually larger cy); for horizontal, to the
    //    LEFT (smaller cx); the other way round on a reversed axis.
    //    Compare averages once per layer and use the result for every
    //    box.
    const avg = (xs: ElInfo[], pick: (e: ElInfo) => number): number =>
      xs.reduce((s, e) => s + pick(e), 0) / xs.length;
    let lowerRuleInfos: ElInfo[];
    let upperRuleInfos: ElInfo[];
    // Higher avg cy → visually lower → lower whisker group; smaller avg
    // cx → visually left → lower (min) whisker group.
    const aDrawnLower = isVertical
      ? avg(ruleAInfos, e => e.cy) > avg(ruleBInfos, e => e.cy)
      : avg(ruleAInfos, e => e.cx) < avg(ruleBInfos, e => e.cx);
    if (aDrawnLower !== backwards) {
      lowerRuleInfos = ruleAInfos;
      upperRuleInfos = ruleBInfos;
    } else {
      lowerRuleInfos = ruleBInfos;
      upperRuleInfos = ruleAInfos;
    }
    interface GroupBundle {
      rect: ElInfo;
      minRule: ElInfo;
      maxRule: ElInfo;
      tick: ElInfo;
      lowerOutliers: Array<{ info: ElInfo; value: number }>;
      upperOutliers: Array<{ info: ElInfo; value: number }>;
      dataIndex: number;
    }

    // 5. Build per-box bundles by index-wise pairing.
    const groups: GroupBundle[] = rectInfos.map((rectInfo, i) => ({
      rect: rectInfo,
      minRule: lowerRuleInfos[i],
      maxRule: upperRuleInfos[i],
      tick: tickInfos[i],
      lowerOutliers: [],
      upperOutliers: [],
      dataIndex: -1,
    }));

    // Map each visual group to a data row. Prefer label-based matching
    // (parse the IQ rect's aria-label and search for any `data[].z`
    // token within it). Fall back to positional pairing when a label
    // can't be resolved — this keeps the previously-working alphabetic
    // case correct while supporting unsorted / custom-domain data.
    const usedDataIdx = new Set<number>();
    groups.forEach((g, i) => {
      const label = g.rect.el.getAttribute('aria-label') ?? '';
      let matchIdx = -1;
      if (label.length > 0) {
        for (let j = 0; j < data.length; j++) {
          if (usedDataIdx.has(j)) {
            continue;
          }
          const z = data[j].z;
          if (typeof z === 'string' && z.length > 0 && label.includes(z)) {
            matchIdx = j;
            break;
          }
        }
      }
      if (matchIdx === -1) {
        // Positional fallback — first unused data index in visual order.
        for (let j = 0; j < data.length; j++) {
          if (!usedDataIdx.has(j)) {
            matchIdx = j;
            break;
          }
        }
        if (matchIdx === -1) {
          matchIdx = i;
        }
      }
      usedDataIdx.add(matchIdx);
      g.dataIndex = matchIdx;
    });

    // 5. Classify outliers: nearest group, then upper/lower.
    for (const ot of outlierInfos) {
      let bestIdx = 0;
      let bestDist = Number.POSITIVE_INFINITY;
      for (let i = 0; i < groups.length; i++) {
        const d = isVertical
          ? Math.abs(ot.cx - groups[i].rect.cx)
          : Math.abs(ot.cy - groups[i].rect.cy);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      const g = groups[bestIdx];
      const drawnLower = isVertical
        ? ot.cy > g.rect.cy
        : ot.cx < g.rect.cx;
      const isLower = drawnLower !== backwards;

      // 6. Estimate the outlier's value via linear interpolation
      //    between the min/max rule far-end pixel anchors.
      //
      //    The estimate stands only where the converter has no outlier
      //    list of the same length to pair with the symbols
      //    (`adoptObservedOutliers`): it assumes the Y axis (or X for
      //    horizontal boxplots) uses a LINEAR scale, so for log / sqrt /
      //    pow / time scales it is biased, and `Math.round` takes it to
      //    a whole number.
      // The far end of each whisker, which is the end away from the box.
      const minAnchor = isVertical
        ? (backwards ? g.minRule.rect.top : g.minRule.rect.bottom)
        : (backwards ? g.minRule.rect.right : g.minRule.rect.left);
      const maxAnchor = isVertical
        ? (backwards ? g.maxRule.rect.bottom : g.maxRule.rect.top)
        : (backwards ? g.maxRule.rect.left : g.maxRule.rect.right);
      const span = minAnchor - maxAnchor;
      const dp = data[g.dataIndex];
      let value: number;
      if (Math.abs(span) < 0.5 || dp.max === dp.min) {
        value = isLower ? dp.min : dp.max;
      } else {
        const pos = isVertical ? ot.cy : ot.cx;
        const t = (minAnchor - pos) / span;
        value = Math.round(dp.min + t * (dp.max - dp.min));
      }

      if (isLower) {
        g.lowerOutliers.push({ info: ot, value });
      } else {
        g.upperOutliers.push({ info: ot, value });
      }
    }

    // Sort outliers ascending so DOM order matches data array order
    // (lower outliers go from most-extreme-low to least-extreme;
    // upper outliers go from least-extreme-high to most-extreme). By
    // position rather than by the rounded estimate, which ties values
    // closer together than a unit.
    const along = (o: { info: ElInfo }): number =>
      (isVertical ? -o.info.cy : o.info.cx) * (backwards ? -1 : 1);
    for (const g of groups) {
      g.lowerOutliers.sort((a, b) => along(a) - along(b));
      g.upperOutliers.sort((a, b) => along(a) - along(b));
      const dp = data[g.dataIndex];
      adoptObservedOutliers(g.lowerOutliers, dp.lowerOutliers);
      adoptObservedOutliers(g.upperOutliers, dp.upperOutliers);
    }

    // 7. Re-append nodes in deterministic group-major order and stamp
    //    `data-maidr-box-index` / `data-maidr-box-part` attributes on
    //    each element. Stamping is required because Vega-Lite wraps
    //    each sub-mark in a `<g class="mark-group">`, which makes
    //    `:nth-of-type()` selectors sibling-relative and ambiguous
    //    (every path is :nth-of-type(1) within its own parent group).
    //    Attribute-scoped selectors built in step 9 are robust against
    //    that nesting.
    const reappend = (el: SVGGraphicsElement): void => {
      const parent = el.parentElement;
      if (parent) {
        parent.appendChild(el);
      }
    };
    groups.forEach((g, i) => {
      reappend(g.rect.el);
      g.rect.el.setAttribute('data-maidr-box-index', String(i));
      g.rect.el.setAttribute('data-maidr-box-part', 'iq');
    });
    groups.forEach((g, i) => {
      reappend(g.minRule.el);
      g.minRule.el.setAttribute('data-maidr-box-index', String(i));
      g.minRule.el.setAttribute('data-maidr-box-part', 'min');
      reappend(g.maxRule.el);
      g.maxRule.el.setAttribute('data-maidr-box-index', String(i));
      g.maxRule.el.setAttribute('data-maidr-box-part', 'max');
    });
    groups.forEach((g, i) => {
      reappend(g.tick.el);
      g.tick.el.setAttribute('data-maidr-box-index', String(i));
      g.tick.el.setAttribute('data-maidr-box-part', 'q2');
    });
    groups.forEach((g, i) => {
      g.lowerOutliers.forEach((o, k) => {
        reappend(o.info.el);
        o.info.el.setAttribute('data-maidr-box-index', String(i));
        o.info.el.setAttribute('data-maidr-box-part', 'lower-outlier');
        o.info.el.setAttribute('data-maidr-outlier-index', String(k));
      });
      g.upperOutliers.forEach((o, k) => {
        reappend(o.info.el);
        o.info.el.setAttribute('data-maidr-box-index', String(i));
        o.info.el.setAttribute('data-maidr-box-part', 'upper-outlier');
        o.info.el.setAttribute('data-maidr-outlier-index', String(k));
      });
    });
    // 8. Reorder layer.data to match visual group order and populate
    //    outlier arrays.
    const newData: BoxPoint[] = groups.map((g) => {
      const dp = data[g.dataIndex];
      return {
        ...dp,
        lowerOutliers: g.lowerOutliers.map(o => o.value),
        upperOutliers: g.upperOutliers.map(o => o.value),
      };
    });
    layer.data = newData;

    // 9. Build the per-group BoxSelector[] using attribute-scoped
    //    selectors. We avoid `:nth-of-type()` because Vega-Lite wraps
    //    each sub-mark in a `<g class="mark-group">`, which makes those
    //    selectors sibling-relative.
    //
    //    We also avoid scoping by parent class (e.g. `.layer_1_layer_0_marks`)
    //    because Vega-Lite's compound boxplot uses different `layer_*_marks`
    //    classes for each sub-mark, and the class names are not stable
    //    across spec variations. The data attributes stamped in step 7
    //    provide unambiguous identification on their own — combined
    //    with the tag name they're guaranteed to match exactly one
    //    element per (box, part) pair.
    const boxSelectors: BoxSelector[] = groups.map((g, i) => {
      const idxAttr = `[data-maidr-box-index="${i}"]`;
      const lowerSels = g.lowerOutliers.map((_, k) =>
        `${scopePrefix}path${idxAttr}[data-maidr-box-part="lower-outlier"][data-maidr-outlier-index="${k}"]`,
      );
      const upperSels = g.upperOutliers.map((_, k) =>
        `${scopePrefix}path${idxAttr}[data-maidr-box-part="upper-outlier"][data-maidr-outlier-index="${k}"]`,
      );
      return {
        lowerOutliers: lowerSels,
        min: `${scopePrefix}line${idxAttr}[data-maidr-box-part="min"]`,
        max: `${scopePrefix}line${idxAttr}[data-maidr-box-part="max"]`,
        iq: `${scopePrefix}path${idxAttr}[data-maidr-box-part="iq"]`,
        q2: `${scopePrefix}path${idxAttr}[data-maidr-box-part="q2"]`,
        upperOutliers: upperSels,
      };
    });

    layer.selectors = boxSelectors;
  }
}

/**
 * Walk the MAIDR schema and collect every layer.  The schema is a
 * 2-D grid of subplots, each containing a list of layers; this helper
 * just flattens that for the post-render DOM-sort step.
 */
function collectLayers(maidr: Maidr): MaidrLayer[] {
  const layers: MaidrLayer[] = [];
  for (const row of maidr.subplots) {
    for (const subplot of row) {
      for (const layer of subplot.layers) {
        layers.push(layer);
      }
    }
  }
  return layers;
}

/**
 * Prefix every selector in the schema with the chart container's scope
 * (`#<containerId>`) so several charts on one page never resolve each
 * other's DOM elements, wherever a selector is read.
 *
 * Applies to subplot selectors and to string / string[] layer selectors.
 * BOX layers still carry their placeholder string selector at this point;
 * the `BoxSelector[]` structures built later by
 * {@link buildBoxPlotSelectorsFromDom} receive the same scope through its
 * `containerScope` / cell-scope prefixes.
 */
function scopeSelectorsToContainer(
  maidr: Maidr,
  layers: MaidrLayer[],
  containerScope: string,
): void {
  for (const row of maidr.subplots) {
    for (const subplot of row) {
      if (typeof subplot.selector === 'string') {
        subplot.selector = scopeSelector(subplot.selector, containerScope);
      }
    }
  }
  for (const layer of layers) {
    const selectors = layer.selectors;
    if (typeof selectors === 'string') {
      layer.selectors = scopeSelector(selectors, containerScope);
    } else if (
      Array.isArray(selectors)
      && selectors.every(sel => typeof sel === 'string')
    ) {
      layer.selectors = (selectors as string[]).map(sel => scopeSelector(sel, containerScope));
    }
  }
}

export { vegaLiteToMaidr } from './adapters/vegalite/converters';

export type {
  VegaLiteChannelDef,
  VegaLiteEncoding,
  VegaLiteSpec,
  VegaLiteToMaidrOptions,
  VegaView,
} from './adapters/vegalite/types';

// The co-located declaration a spec writes on `usermeta.maidr`.
export type { ChoroplethDeclaration, MaidrTraceDeclaration } from './type/declaration';

/**
 * The function that stops following each bound view, so a view bound again
 * is followed once.
 */
const followers = new WeakMap<VegaView, () => void>();

/**
 * Initialise MAIDR on an already-rendered Vega-Lite chart.
 *
 * Locates the `<svg>` inside the Vega view's container, converts the spec
 * to a {@link Maidr} schema, and mounts the accessible MAIDR UI on it.
 *
 * **The view must have completed its first render before this is called.**
 * `vegaEmbed(...)` resolves when the view is *constructed*, not when it has
 * rendered*, so callers using this entry point directly must
 * `await view.runAsync()` between embedding and binding:
 *
 * ```js
 * const result = await vegaEmbed('#vis', vlSpec, { renderer: 'svg' });
 * await result.view.runAsync(); // wait for the first paint
 * maidrVegaLite.bindVegaLite(result.view, vlSpec, { id: 'my-chart' });
 * ```
 *
 * For most use cases prefer {@link embed}, which performs both steps for you.
 *
 * @param view - The compiled Vega `View` returned by `vegaEmbed`.
 * @param spec - The original Vega-Lite specification.
 * @param options - Optional id / title overrides.
 */
export function bindVegaLite(
  view: VegaView,
  spec: VegaLiteSpec,
  options?: VegaLiteToMaidrOptions,
): void {
  const container = view.container();
  if (!container) {
    console.error('[maidr/vegalite] View has no container element.');
    return;
  }

  const svg = container.querySelector('svg');
  if (!svg) {
    console.error(
      '[maidr/vegalite] No <svg> element found in the Vega view container. '
      + 'The chart will not be focusable or accessible.\n\n'
      + 'This usually means one of:\n'
      + '  1. The view has not finished its first render yet.\n'
      + '     Fix: await view.runAsync() before calling bindVegaLite(),\n'
      + '     or use maidrVegaLite.embed() which does this for you.\n'
      + '  2. The view was created with renderer: "canvas".\n'
      + '     Fix: pass { renderer: "svg" } to vegaEmbed() — MAIDR can\n'
      + '     only navigate SVG output.',
    );
    return;
  }

  // Ensure the container carries an id: every selector emitted below is
  // prefixed with `#<containerId>` so it names this chart's elements alone
  // wherever it is read — without the prefix, two charts compiled from the
  // same spec (identical Vega class names) would share every selector. The
  // chart id defaults to the container id so the two stay aligned. (Use ||
  // since an empty options.id is falsy.)
  const containerId = ensureContainerId(container, 'vl');
  const id = options?.id || containerId;
  const chartSvg = svg as SVGSVGElement;
  const read = (): Maidr => readChart(view, spec, { ...options, id }, chartSvg, containerId);

  // Binding a view again replaces the binding before it.
  followers.get(view)?.();
  followers.delete(view);

  let mounted = false;
  const first = read();
  // A schema with no usable layer at all is the converter's fallback for
  // unsupported specs (a lone `{ layers: [] }` subplot), or what a chart
  // whose data has not arrived yet reads as. Core tolerates that shape now,
  // but binding it would only give the user a figure that reports itself as
  // empty on every keystroke, so it is not bound until the chart draws
  // something that reads.
  if (collectLayers(first).length === 0) {
    console.warn(
      '[maidr/vegalite] Spec produced no accessible layers; MAIDR is not '
      + 'bound to it until it draws something that has. The chart renders '
      + 'normally but is not keyboard-navigable until then.',
    );
  } else {
    initMaidrOnElement(first, svg);
    mounted = true;
  }

  // Read the chart again whenever the view draws other rows: data inserted
  // or changed after binding, or a layer a selection shows or hides.
  followers.set(view, followVegaRedraws(view, () => {
    if (!chartSvg.isConnected) {
      return;
    }
    const maidr = withoutHighlightCopies(chartSvg, read);
    if (!mounted) {
      if (collectLayers(maidr).length > 0) {
        initMaidrOnElement(maidr, svg);
        mounted = true;
      }
      return;
    }
    handOver(maidr, chartSvg);
  }));
}

/**
 * Hands a new reading of a bound chart to the MAIDR instance mounted on it.
 *
 * Through the live-data registry, the core's in-place update, so a reader
 * inside the chart keeps their focus and, when the layers are the same
 * kinds, their place. The reading is marked `live: true`, which is what
 * makes the core apply it while the reader is in the chart rather than on
 * their next visit. An instance React has not registered yet is mounted
 * afresh instead.
 *
 * @param maidr - The new reading
 * @param svg - The chart's SVG, which MAIDR is mounted on
 */
function handOver(maidr: Maidr, svg: SVGSVGElement): void {
  const live: Maidr = { ...maidr, live: true };
  debugLog('read again after a redraw', live);
  if (liveDataManager.getData(live.id) !== undefined && liveDataManager.setData(live)) {
    return;
  }
  initMaidrOnElement(live, svg);
}

/**
 * Runs `read` with MAIDR's highlight copies taken out of the SVG.
 *
 * While the reader is in the chart, MAIDR keeps a hidden copy beside each
 * mark a layer names, and the outline it shows is one more. The passes that
 * read the chart count marks by their place among their siblings, and the
 * layers' selectors name marks by their group, so both would take the copies
 * for marks: a bar layer of three bars would read four paths, the outline
 * among them, and outline none. The copies belong to the reading being
 * replaced, which removes them when it is disposed, so they stay out once
 * `read` has returned. Should `read` throw, they are put back, and the
 * reading being replaced keeps its outline.
 *
 * @param svg - The chart's SVG
 * @param read - Reads the chart
 * @returns What `read` returned
 */
function withoutHighlightCopies<T>(svg: SVGSVGElement, read: () => T): T {
  const copies = Array.from(svg.querySelectorAll('[data-maidr-owned]'))
    .filter(copy => copy.parentElement?.closest('[data-maidr-owned]') === null)
    .map(copy => ({ copy, parent: copy.parentNode, next: copy.nextSibling }));
  for (const { copy } of copies) {
    copy.remove();
  }
  try {
    return read();
  } catch (error) {
    for (const { copy, parent, next } of copies.reverse()) {
      if (parent?.isConnected) {
        parent.insertBefore(copy, next !== null && next.parentNode === parent ? next : null);
      }
    }
    throw error;
  }
}

/**
 * Reads a drawn chart: converts the spec against the view, then aligns the
 * reading with the SVG the view drew, stamping and re-ordering its marks
 * where a layer names them by their place.
 *
 * @param view - The view
 * @param spec - The Vega-Lite specification
 * @param options - The conversion options, the chart's id among them
 * @param svg - The SVG the view drew
 * @param containerId - The id of the view's container
 * @returns The reading; one with no layers is returned as converted
 */
function readChart(
  view: VegaView,
  spec: VegaLiteSpec,
  options: VegaLiteToMaidrOptions,
  svg: SVGSVGElement,
  containerId: string,
): Maidr {
  const maidr: Maidr = vegaLiteToMaidr(spec, view, options);
  const layers = collectLayers(maidr);
  if (layers.length === 0) {
    return maidr;
  }

  // Prefix every selector with the container id (unique on the page).
  // Facet selectors already bake the chart id into their `data-maidr-cell`
  // attribute values, where the prefix is harmless; it is essential for
  // repeat / concat / single-view selectors, which are class-only and
  // identical across charts built from the same spec.
  const containerScope = `#${cssEscape(containerId)}`;
  scopeSelectorsToContainer(maidr, layers, containerScope);

  // For faceted specs, stamp each rendered cell with the `data-maidr-cell`
  // attribute the converter baked into that panel's selectors. Must run
  // BEFORE any pass (or MAIDR trace construction) resolves those
  // selectors — until the stamp exists they match nothing. The cells are
  // the items of the facet's `cell` group, named after the facet, which is
  // the top-level view.
  stampFacetCells(svg, maidr, compiledName(viewName(spec, '', ''), 'cell'));

  // Per-layer cell roots for the passes that would otherwise query the
  // whole SVG and cross-contaminate panels (box-plot selector rebuild,
  // per-cell axis label reads). Empty for single-panel and concat charts.
  const cellDomMap = buildCellDomMap(svg, maidr);

  // Align the DOM order of layers drawn as one mark per category (bars,
  // dot plots, error bars, dumbbells) with the visual order so MAIDR's
  // index-based highlight lands on the right mark. Segmented layers are
  // handled by the dom-mapping step below instead of re-ordering the DOM.
  sortCategoryMarksByVisualOrder(svg, layers);

  // For segmented (stacked / dodged / normalised) layers, detect the
  // actual DOM emission order from the rendered SVG and populate
  // `layer.domMapping`. This avoids wrongly assuming a layout order
  // based on trace type — Vega's emission depends on input row order.
  applySegmentedDomMappings(svg, layers);

  // For STACKED layers, ensure series 0 in `data` is the visually
  // bottom-most series so initial focus (row=0) lands at the bottom of
  // the stack, matching sighted-user expectations. Must run AFTER
  // `applySegmentedDomMappings` because we rely on its `domMapping`
  // output to know how DOM elements are grouped per category.
  reorderSegmentedSeriesByVisualBottom(svg, layers);

  // For DODGED layers, ensure series 0 in `data` is the visually
  // leftmost subgroup so initial focus (row=0) lands on the leftmost
  // bar of the first x-category, matching sighted-user expectations
  // ("first" = leftmost). Must run AFTER `applySegmentedDomMappings`
  // for the same reason as the segmented bottom-reorder above.
  reorderDodgedBarsByVisualPosition(svg, layers);

  // For every segmented layer, put the COLUMNS in the order the chart draws
  // them. The two passes above settle which series is first; nothing settled
  // which category was, so a chart whose rows were not listed in the scale's
  // order announced them in the wrong one (#994). Runs last of the three so it
  // reads the DOM as they left it.
  reorderSegmentedColumnsByVisualOrder(svg, layers);

  // For HISTOGRAM layers, pair data bins with DOM elements and sort by
  // visual position so `data[i]` lines up with the i-th left-to-right
  // bin. Fixes "highlight jumps randomly" when the post-bin Vega
  // dataset row order differs from the rendered visual order.
  sortHistogramBinsByVisualOrder(svg, layers);

  // For HEATMAP layers, reconcile data axis label order, the
  // `points[yi][xi]` matrix, and DOM emission order with the actual
  // visual grid layout. Fixes "highlight on wrong cell" when Vega
  // emits marks in dataset row order rather than scale-domain order.
  sortHeatmapCellsByVisualOrder(svg, layers, containerScope);

  // For LINE layers, align each series' data with the visual x-axis
  // tick order. Fixes "highlight column != announced x-value" when
  // Vega-Lite renders nominal/ordinal X scales alphabetically while
  // the dataset is in insertion (e.g. calendar) order.
  sortLinesByVisualOrder(svg, layers, cellDomMap);

  // For layers drawn as one path per series, replace the one selector they
  // repeat per series with one per series, so a chart with as many series as
  // points per series is not highlighted a point at a time.
  distinguishSeriesSelectors(svg, layers, containerScope);

  // For the colour groups of a scatter, mark each group's points before
  // MAIDR inserts its highlight copies among them, which a selector naming
  // the points by their place would count.
  stampColourGroups(svg, layers, containerScope);

  // For stacked area layers, list the bands from the bottom of the stack up,
  // as they are drawn, each band taking its own selector with it.
  sortStackedBandsByDrawnOrder(svg, layers);

  // For BOX layers, build the per-group BoxSelector[] from the
  // rendered DOM and populate outlier values. Fixes "highlight
  // doesn't appear at all" caused by `buildSelector` returning a
  // single string instead of the per-group structure
  // BoxTrace.mapToSvgElements expects.
  buildBoxPlotSelectorsFromDom(svg, layers, cellDomMap, containerScope);

  // For lines read against a y axis that names its levels (a hypnogram's
  // stages drawn through `labelExpr`), carry each point's level name.
  nameLevelsFromAxis(svg, layers, spec, cellDomMap);

  return maidr;
}

/**
 * Options accepted by {@link embed}.
 */
export interface VegaLiteEmbedOptions extends VegaLiteToMaidrOptions {
  /**
   * Options forwarded to `vegaEmbed`. By default `actions: false` is set
   * but can be overridden here.
   */
  embedOptions?: Record<string, unknown>;
}

/**
 * Result of {@link embed} — gives callers access to the underlying Vega view.
 */
export interface VegaLiteEmbedResult {
  view: VegaView;
}

/**
 * Render a Vega-Lite spec **and** mount MAIDR on it, in a single call.
 *
 * This wraps `vegaEmbed()` + {@link bindVegaLite} and handles the two things
 * that make the manual path error-prone:
 *
 * 1. Forces `renderer: "svg"`. MAIDR navigates the rendered DOM via CSS
 *    selectors that target SVG elements (`g.mark-rect path`, etc.) and
 *    cannot operate on a `<canvas>`-rendered chart. If the caller passes
 *    `embedOptions: { renderer: 'canvas' }` we log a warning and override.
 * 2. `await result.view.runAsync()` — waits for the first render frame to
 *    complete. `vegaEmbed(...)` resolves when the view is *constructed*,
 *    not when it has *painted*; binding before the first paint races the
 *    DOM and is the root cause of "No SVG found" errors on slow/aggregated
 *    specs (histograms, complex transforms).
 *
 * Requires the global `vegaEmbed` (from the `vega-embed` script) to be
 * loaded before this function is called.
 *
 * @param target - A CSS selector or HTMLElement that will host the chart.
 * @param spec - The Vega-Lite specification.
 * @param options - Optional MAIDR id / title and `vegaEmbed` options.
 * @returns A promise that resolves with the underlying Vega `View`.
 *
 * @example
 * ```js
 * maidrVegaLite.embed('#chart', spec, { id: 'tips-bar' });
 * ```
 */
export async function embed(
  target: string | HTMLElement,
  spec: VegaLiteSpec,
  options?: VegaLiteEmbedOptions,
): Promise<VegaLiteEmbedResult> {
  const container = typeof target === 'string'
    ? document.querySelector<HTMLElement>(target)
    : target;
  if (!container) {
    throw new Error(`[maidr/vegalite] embed(): container not found for ${String(target)}`);
  }

  const vegaEmbedFn

    = (typeof window !== 'undefined' ? (window as any).vegaEmbed : undefined) as
      | ((
        el: HTMLElement | string,
        spec: VegaLiteSpec,
        opts?: Record<string, unknown>,
      ) => Promise<{ view: VegaView }>)
      | undefined;
  if (typeof vegaEmbedFn !== 'function') {
    throw new TypeError(
      '[maidr/vegalite] embed(): global `vegaEmbed` is not available. '
      + 'Load the vega-embed script (https://cdn.jsdelivr.net/npm/vega-embed@6) '
      + 'before calling maidrVegaLite.embed().',
    );
  }

  // Merge user options, then enforce `renderer: 'svg'`. We explicitly
  // override after the spread so a caller-supplied `renderer: 'canvas'`
  // can't slip through and produce a non-navigable chart.
  const userEmbedOpts = options?.embedOptions ?? {};
  const userRenderer = (userEmbedOpts as { renderer?: string }).renderer;
  if (userRenderer && userRenderer !== 'svg') {
    console.warn(
      `[maidr/vegalite] MAIDR requires renderer: "svg" but received `
      + `"${userRenderer}". Overriding so the chart remains navigable.`,
    );
  }
  const embedOpts = {
    actions: false,
    ...userEmbedOpts,
    renderer: 'svg' as const,
  };

  const result = await vegaEmbedFn(container, spec, embedOpts);

  // Wait for the first render to complete. Without this, the SVG may not
  // be in the DOM yet when bindVegaLite runs querySelector('svg').
  await result.view.runAsync();

  // Forward every MAIDR-level option to bindVegaLite. Earlier this only
  // passed `id` and `title`, which silently dropped `domOrder` (and any
  // future fields added to VegaLiteToMaidrOptions) on the embed() path.
  // We strip the embed-only `embedOptions` field here because it is
  // consumed above and not part of the MAIDR conversion options.
  const { embedOptions: _embedOptions, ...maidrOptions } = options ?? {};
  bindVegaLite(result.view, spec, maidrOptions);
  return { view: result.view };
}

/**
 * Toggle adapter-level diagnostic logging at runtime.
 *
 * Useful when debugging highlight or navigation alignment problems —
 * the adapter logs the converted MAIDR schema and any DOM re-ordering
 * it performs. Off by default.
 *
 * @example
 * ```js
 * maidrVegaLite.setDebug(true);
 * maidrVegaLite.embed('#chart', spec);
 * ```
 */
export function setDebug(enabled: boolean): void {
  debugEnabled = !!enabled;
}

// Expose the Vega-Lite adapter globally for script-tag usage (UMD build).
// Only runs in browser environments (not SSR / Node.js).
declare global {
  interface Window {
    maidrVegaLite?: {
      bindVegaLite: typeof bindVegaLite;
      embed: typeof embed;
      vegaLiteToMaidr: typeof vegaLiteToMaidr;
      setDebug: typeof setDebug;
      /**
       * Setter-style alias for {@link setDebug} so callers can write
       * `maidrVegaLite.debug = true` instead of calling `setDebug()`.
       */
      debug: boolean;
    };
  }
}

if (typeof window !== 'undefined') {
  // Merged, not assigned. The UMD build hands this global to the bundle and
  // writes the remaining exports onto it; replacing it would drop them — the
  // enums a script-tag consumer needs to read a layer's `type`, among them.
  // defineProperties rather than Object.assign, so the `debug` accessor below
  // is copied as an accessor and not read once into a plain value.
  const api = (window.maidrVegaLite ?? {}) as Window['maidrVegaLite'];
  Object.defineProperties(api, {
    bindVegaLite: { value: bindVegaLite, enumerable: true, writable: true, configurable: true },
    embed: { value: embed, enumerable: true, writable: true, configurable: true },
    vegaLiteToMaidr: { value: vegaLiteToMaidr, enumerable: true, writable: true, configurable: true },
    setDebug: { value: setDebug, enumerable: true, writable: true, configurable: true },
    // Exposed as a getter/setter so the canonical `maidrVegaLite.debug = true`
    // toggle works.
    debug: {
      get: () => debugEnabled,
      set: (v: boolean) => {
        debugEnabled = !!v;
      },
      enumerable: true,
      configurable: true,
    },
  });
  window.maidrVegaLite = api;
}

// Re-export core MAIDR types that consumers may need alongside the adapter.
export type { Maidr as MaidrData, MaidrLayer, MaidrSubplot } from './type/grammar';
export { Orientation, TraceType } from './type/grammar';
