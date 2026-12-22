import type { Rgb } from '@type/color';
import { Color } from './color';
import { Constant } from './constant';
import { recordCopy } from './copyGeometry';
import { insertCopy, markOfPlacedCopy } from './copyPlacement';
import { SELECTOR_CONTRACT_URL } from './selectors';

/**
 * Edge positions for SVG bounding box calculations.
 */
export type Edge = 'top' | 'bottom' | 'left' | 'right';

/**
 * Somewhere a chart's selectors are matched: the chart's own element, a layer
 * it draws outside that element, or the whole page.
 */
export type QueryRoot = Element | Document;

/**
 * One line to draw along one edge of one element's bounding box.
 */
export interface LineRequest {
  /** The element to measure and draw along. */
  readonly box: SVGElement;
  /** Which of its edges the line runs along. */
  readonly edge: Edge;
}

/** An element's paint as {@link Svg.markerPaintOf} reads it. */
export interface MarkerPaint {
  stroke: string;
  fill: string;
  strokeWidth: string;
}

/**
 * One whisker to draw between a cap and the box it belongs to.
 */
export interface WhiskerRequest {
  /** The whisker's end. */
  readonly cap: SVGElement;
  /** The box the whisker joins, and the element it is inserted beside. */
  readonly body: SVGElement;
  /** Whether the box stands upright, so the whisker does too. */
  readonly vertical: boolean;
}

/** What one anchor was measured to be, read once and reused. */
interface Measured {
  readonly bBox: DOMRect;
  readonly stroke: string;
  readonly strokeWidth: string;
}

/**
 * Abstract utility class for SVG element manipulation, conversion, and highlighting operations.
 */
export abstract class Svg {
  /**
   * The vertices of a path `d` attribute, in the path's own user units.
   *
   * Shared by the line family, which places a marker on each vertex, and the
   * scatter, which centres an inline marker on the box they span.
   */
  public static pathVertices(pathD: string): Array<{ x: number; y: number }> {
    return pathVertices(pathD);
  }

  /**
   * The subpaths of a path `d` attribute: the same vertices as
   * {@link pathVertices}, kept apart where a moveto starts a new subpath,
   * each with whether it closes.
   *
   * A contour level matplotlib draws, or one D3 draws from a `MultiPolygon`,
   * is one path holding a subpath per ring. Read as one run of vertices, the
   * rings are joined by a segment across ground the path never draws.
   *
   * @param pathD - The `d` attribute of the rendered path
   * @returns One outline per subpath, in drawing order
   */
  public static pathSubpaths(pathD: string): ShapeOutline[] {
    return pathSubpaths(pathD);
  }

  /**
   * The outline a shape is drawn along, in its own user units: a path's
   * vertices, a polyline's or a polygon's points, or those of the shape a
   * `<use>` draws, moved by its offset -- matplotlib draws a filled band as a
   * `<use>` of a path kept in its definitions.
   *
   * @param element - The shape
   * @returns Its vertices and whether it closes, or null for an element that
   *   is none of these
   */
  public static outlineOf(element: Element): ShapeOutline | null {
    return outlineOf(element);
  }

  /**
   * Where an outline crosses the vertical line at `x`: a band's two bounds, a
   * line's one point.
   *
   * @param outline - The outline, from {@link outlineOf}
   * @param x - Where the vertical line is, in the outline's units
   * @returns The y of every crossing, in drawing order; a segment lying along
   *   the line gives both its ends
   */
  public static crossingsAt(outline: ShapeOutline, x: number): number[] {
    return crossingsAt(outline, x);
  }

  /**
   * Where along an outline's x each of a series of points is drawn.
   *
   * An outline drawn through every point has a vertex at each one's x, and
   * those are the places, in order. One with fewer -- Plotly drops each
   * vertex within a fraction of a pixel of the line through its neighbours,
   * and a smooth fan of fifty steps drawn by Plotly 2.35.2 kept 37 -- has
   * its points spread over
   * its extent by their own x, as a linear axis draws them, or evenly, as a
   * category axis does, but only when every vertex it kept between its ends
   * stands at one of those places. Otherwise -- a log axis, an outline with
   * no vertex kept between its ends, a curve that does not pass through its
   * points -- where each point is drawn cannot be read, and none is given,
   * with a warning: the caller outlines the whole shape, coarse but never
   * away from the point. Spread without that check, as this did, a log
   * axis's markers stood where a linear one would have drawn its points.
   *
   * @param outline - The outline, from {@link outlineOf}
   * @param keys - Each point's x, in the order the points are drawn
   * @returns The x each point is drawn at, in the outline's units, or none
   *   when the outline does not say
   */
  public static columnsAlong(outline: ShapeOutline, keys: readonly (number | string)[]): number[] {
    return columnsAlong(outline, keys);
  }

  /**
   * Which of some heights in an element's user units is drawn highest on the
   * page, and which lowest. A chart flipped upright -- gridSVG draws R's
   * charts with their y running up -- has them the other way round.
   *
   * @param element - The element the heights are measured in
   * @param ys - The heights
   * @returns The top and bottom ones, or null for none
   */
  public static topAndBottom(element: SVGElement, ys: readonly number[]): { top: number; bottom: number } | null {
    if (ys.length === 0) {
      return null;
    }
    const min = Math.min(...ys);
    const max = Math.max(...ys);
    const graphics = element as SVGGraphicsElement;
    const matrix = typeof graphics.getScreenCTM === 'function' ? graphics.getScreenCTM() : null;
    return matrix === null || matrix.d >= 0 ? { top: min, bottom: max } : { top: max, bottom: min };
  }

  private constructor() { /* Prevent instantiation */ }

  /**
   * SVG namespace URI for creating SVG elements.
   */
  private static SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

  /**
   * Attribute stamped on every element MAIDR creates (hidden clones, markers,
   * overlay shapes). Distinguishes MAIDR-owned elements from the chart's own
   * live geometry so disposal can remove the former without deleting the latter.
   */
  private static readonly OWNED_ATTRIBUTE = 'data-maidr-owned';

  /**
   * Marks an element as created (and therefore owned) by MAIDR.
   * Public so trace code that clones or synthesizes highlight elements
   * outside this utility can participate in ownership-aware disposal.
   * @param element - The element to mark
   * @returns The same element, for chaining
   */
  public static markOwned<T extends SVGElement>(element: T): T {
    element.setAttribute(this.OWNED_ATTRIBUTE, 'true');
    return element;
  }

  /**
   * Returns true if the element was created by MAIDR (safe to remove on
   * disposal). Original chart elements referenced for in-place highlighting
   * are not owned and must never be removed.
   * @param element - The element to check
   */
  public static isOwned(element: Element): boolean {
    return element.hasAttribute(this.OWNED_ATTRIBUTE);
  }

  /**
   * What a chart's own stylesheet can decide about how a mark looks. A copy of
   * the chart leaves the page and its stylesheets behind, so these are written
   * onto each copied element from the values the page computed.
   */
  private static readonly PAINTED_PROPERTIES = [
    'display',
    'visibility',
    'opacity',
    'fill',
    'fill-opacity',
    'stroke',
    'stroke-width',
    'stroke-opacity',
    'stroke-dasharray',
    'stop-color',
    'stop-opacity',
    'color',
    'font-family',
    'font-size',
    'font-style',
    'font-weight',
    'text-anchor',
    'dominant-baseline',
  ];

  /** The longest side, in pixels, of a picture sent to the AI; larger charts are scaled down. */
  private static readonly MAX_PICTURE_SIDE = 2048;

  /**
   * Draws a chart as the reader sees it, as a Base64-encoded JPEG data URL.
   *
   * A chart is one or more SVGs, canvases or images, anywhere inside the
   * element MAIDR made focusable around it. Each is drawn where it stands on
   * the page. All of them are copied before this method first yields, so what
   * the reader does next cannot reach the picture.
   *
   * @param roots - The elements the chart is drawn in, the bottom one first
   * @returns A promise resolving to the data URL, or empty string when there is
   * nothing to draw or the browser refuses
   */
  public static async toBase64(...roots: Element[]): Promise<string> {
    try {
      const pictures = roots
        .flatMap(root => this.picturesIn(root))
        .map(element => ({ box: element.getBoundingClientRect(), image: this.copyPicture(element) }))
        .filter(({ box, image }) => image !== null && box.width > 0 && box.height > 0);
      if (pictures.length === 0) {
        return '';
      }
      const background = this.backgroundBehind(roots[0]);

      const left = Math.min(...pictures.map(({ box }) => box.left));
      const top = Math.min(...pictures.map(({ box }) => box.top));
      const canvas = document.createElement('canvas');
      const width = Math.max(...pictures.map(({ box }) => box.right)) - left;
      const height = Math.max(...pictures.map(({ box }) => box.bottom)) - top;
      const scale = Math.min(1, this.MAX_PICTURE_SIDE / Math.max(width, height));
      canvas.width = Math.ceil(width * scale);
      canvas.height = Math.ceil(height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        console.error('Error drawing the chart for the AI: Canvas context unavailable');
        return '';
      }

      // JPEG has no transparency: without a ground, an unpainted one is black.
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(scale, scale);
      // One layer the browser cannot decode does not cost the others.
      const images = await Promise.allSettled(pictures.map(({ image }) => image));
      let drawn = 0;
      images.forEach((image, i) => {
        if (image.status === 'fulfilled') {
          const { box } = pictures[i];
          ctx.drawImage(image.value!, box.left - left, box.top - top, box.width, box.height);
          drawn++;
        }
      });
      if (drawn === 0) {
        throw new Error('No part of the chart could be decoded');
      }
      return canvas.toDataURL('image/jpeg', 0.92);
    } catch (error) {
      console.error('Error drawing the chart for the AI:', error instanceof Error ? error.message : error);
      return '';
    }
  }

  /**
   * The outermost SVGs, canvases and images of a chart, in the order they are
   * painted.
   * @param root - An element the chart is drawn in
   */
  private static picturesIn(root: Element): Element[] {
    const drawn = 'svg, canvas, img';
    if (root.matches(drawn)) {
      return [root];
    }
    return Array.from(root.querySelectorAll(drawn)).filter(element =>
      element.parentElement?.closest('svg') == null
      && getComputedStyle(element).visibility !== 'hidden',
    );
  }

  /**
   * Copies one picture of a chart, synchronously; only decoding an SVG's copy
   * is left for later.
   * @param element - An SVG, canvas or image
   * @returns The copy, or null for one the page may not read, such as an image
   * from another site
   */
  private static copyPicture(element: Element): HTMLCanvasElement | Promise<HTMLImageElement> | null {
    if (element.localName === 'svg') {
      return this.copySvg(element as SVGSVGElement);
    }

    const source = element as HTMLCanvasElement | HTMLImageElement;
    const copy = document.createElement('canvas');
    copy.width = 'naturalWidth' in source ? source.naturalWidth : source.width;
    copy.height = 'naturalHeight' in source ? source.naturalHeight : source.height;
    const ctx = copy.getContext('2d');
    if (!ctx || copy.width === 0 || copy.height === 0) {
      return null;
    }
    ctx.drawImage(source, 0, 0);
    try {
      // Throws for pixels from another site, which would make the whole
      // picture unreadable once drawn into it.
      ctx.getImageData(0, 0, 1, 1);
    } catch {
      return null;
    }
    return copy;
  }

  /**
   * Copies an SVG into a standalone image that looks as it does on the page.
   * @param svg - The SVG to copy
   * @returns A promise resolving to the decoded image
   */
  private static copySvg(svg: SVGSVGElement): Promise<HTMLImageElement> {
    const box = svg.getBoundingClientRect();
    const copy = svg.cloneNode(true) as SVGSVGElement;
    const copies = [copy, ...Array.from(copy.querySelectorAll<SVGElement>('*'))];
    [svg, ...Array.from(svg.querySelectorAll('*'))].forEach((element, i) => {
      // A definition takes its look from where it is used. Matplotlib draws
      // every digit of one shape from a single definition, whatever its color.
      if (element.localName !== 'stop' && element.closest('defs, symbol') !== null) {
        return;
      }
      const style = getComputedStyle(element);
      for (const property of this.PAINTED_PROPERTIES) {
        copies[i].style?.setProperty(property, style.getPropertyValue(property));
      }
    });
    // An image has no page to take a size from.
    for (const [side, size] of [['width', svg.clientWidth || box.width], ['height', svg.clientHeight || box.height]] as const) {
      copy.setAttribute(side, String(size));
      copy.style.setProperty(side, `${size}px`);
    }

    this.bringReferences(copy, svg.ownerDocument);

    const source = new XMLSerializer().serializeToString(copy);
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Failed to load SVG image'));
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`;
    });
  }

  /**
   * Adds to an SVG's copy the gradients, patterns and clips it uses from
   * elsewhere on the page. Plotly draws a color bar in one SVG and defines its
   * gradient in another.
   * @param copy - The copied SVG
   * @param page - The document it was copied from
   */
  private static bringReferences(copy: SVGSVGElement, page: Document): void {
    const has = new Set(Array.from(copy.querySelectorAll('[id]'), element => element.id));
    const used = new XMLSerializer().serializeToString(copy).matchAll(/url\((?:&quot;|["'])?#([^"'&)]+)/g);
    const defs = page.createElementNS(this.SVG_NAMESPACE, 'defs');
    for (const id of new Set(Array.from(used, match => match[1]))) {
      const definition = has.has(id) ? null : page.getElementById(id);
      if (definition) {
        defs.append(definition.cloneNode(true));
      }
    }
    copy.append(defs);
  }

  /**
   * The color a chart stands on: that of the nearest element behind it that
   * has one, else white.
   * @param element - The chart's element
   */
  private static backgroundBehind(element: Element): string {
    for (let behind: Element | null = element; behind; behind = behind.parentElement) {
      const color = getComputedStyle(behind).backgroundColor;
      if (color && color !== 'transparent' && !/^rgba\(.*, 0(?:\.\d+)?\)$/.test(color)) {
        return color;
      }
    }
    return '#fff';
  }

  /**
   * Reports whether a value can be handed to `querySelector`/`querySelectorAll`.
   *
   * Selectors reach MAIDR through parsed JSON and are cast to `string` at the
   * call site, so the declared type gives no runtime protection. A producer
   * that resolves no elements for a layer emits `[]`, which is truthy — it
   * passes every `if (!selector)` guard in the model layer and only fails once
   * the DOM coerces it to `''` and throws `SyntaxError`. That exception escapes
   * figure construction, so one unresolvable layer leaves the whole figure
   * inert. Treating an unusable query as "matches nothing" keeps the failure
   * local: that layer loses its highlight, every other layer still works.
   *
   * @param query - The value supplied as a CSS selector
   * @returns True when the value is a non-empty selector string
   */
  private static isUsableSelector(query: unknown): query is string {
    return typeof query === 'string' && query.trim() !== '';
  }

  /**
   * Where the chart whose model is being built is drawn, or null outside
   * {@link withQueryRoots}.
   */
  private static queryRoots: readonly QueryRoot[] | null = null;

  /**
   * Builds a chart's model with its selectors resolved inside the chart.
   *
   * Every selector a model reads is looked up while `new Figure()` runs, so
   * the chart's roots are set for that call rather than threaded through
   * every trace constructor, and the model stays free of the DOM. Two charts
   * whose producer gave them the same ids, or Plotly charts whose selectors
   * name no chart at all, each find their own marks this way instead of the
   * first chart's.
   *
   * @param roots - The chart's own element, and any layer it draws outside it
   * @param build - Builds the model
   * @returns What `build` returned
   */
  public static withQueryRoots<R>(roots: readonly QueryRoot[], build: () => R): R {
    const previous = this.queryRoots;
    this.queryRoots = roots;
    try {
      return build();
    } finally {
      this.queryRoots = previous;
    }
  }

  /**
   * The elements a selector matches, in document order.
   *
   * Inside `roots` when anything there matches. The selector is still matched
   * against the whole document, so a part naming an ancestor of the chart --
   * `#vl-1 svg rect`, `[id="svg-id"] path` -- matches as before. When nothing
   * inside matches, the rest of the page is searched, leaving out what lies
   * inside another chart, and the console says so once per selector: a chart
   * whose marks sit outside its own element reads them as it always did.
   *
   * @param query - A usable CSS selector
   * @param roots - Where the chart is drawn; null, the default outside
   *   {@link withQueryRoots}, searches the whole page
   * @returns The matches
   */
  public static queryAll<T extends Element>(
    query: string,
    roots: readonly QueryRoot[] | null = this.queryRoots,
  ): T[] {
    if (roots === null) {
      return Array.from(document.querySelectorAll<T>(query));
    }
    const ordered = inDocumentOrder(roots);
    const inside = ordered.flatMap(root => Array.from(root.querySelectorAll<T>(query)));
    return inside.length > 0 ? inside : this.queryOutside<T>(query, ordered);
  }

  /**
   * The first element {@link queryAll} would return, without collecting the
   * rest.
   *
   * @param query - A usable CSS selector
   * @returns The first match, or null
   */
  private static queryFirst<T extends Element>(query: string): T | null {
    const roots = this.queryRoots;
    if (roots === null) {
      return document.querySelector<T>(query);
    }
    const ordered = inDocumentOrder(roots);
    for (const root of ordered) {
      const found = root.querySelector<T>(query);
      if (found !== null) {
        return found;
      }
    }
    return this.queryOutside<T>(query, ordered)[0] ?? null;
  }

  /**
   * The matches of a selector outside a chart that has none of its own,
   * leaving out every element inside another chart.
   *
   * @param query - A usable CSS selector
   * @param roots - Where the chart is drawn
   * @returns The matches
   */
  private static queryOutside<T extends Element>(query: string, roots: readonly QueryRoot[]): T[] {
    const found = Array
      .from(document.querySelectorAll<T>(query))
      .filter(element => !insideAnotherChart(element, roots));
    if (found.length > 0) {
      warnResolvedOutside(query);
    }
    return found;
  }

  /**
   * Selects all SVG elements matching a query and optionally clones them.
   * @template T - The type of SVG element to select
   * @param query - CSS selector string to query elements
   * @param shouldClone - Whether to clone elements and insert them as hidden copies (default: true)
   * @returns Array of selected (or cloned) SVG elements, empty when the query is not a usable selector
   */
  public static selectAllElements<T extends SVGElement>(query: string, shouldClone: boolean = true): T[] {
    if (!this.isUsableSelector(query)) {
      return [];
    }

    return this.queryAll<T>(query)
      .map((element) => {
        if (!shouldClone) {
          return element;
        }

        const clone = element.cloneNode(true) as T;
        clone.setAttribute(Constant.VISIBILITY, Constant.HIDDEN);
        this.markOwned(clone);
        insertCopy(element, clone);
        recordCopy(element, clone);
        return clone;
      });
  }

  /**
   * Selects a single SVG element matching a query and optionally clones it.
   * @template T - The type of SVG element to select
   * @param query - CSS selector string to query the element
   * @param shouldClone - Whether to clone the element and insert it as a hidden copy (default: true)
   * @returns The selected (or cloned) SVG element, or null when nothing matches or the query is not a usable selector
   */
  public static selectElement<T extends SVGElement>(query: string, shouldClone: boolean = true): T | null {
    if (!this.isUsableSelector(query)) {
      return null;
    }

    const element = this.queryFirst<T>(query);
    if (!shouldClone) {
      return element;
    }

    if (!element) {
      return null;
    }

    return this.cloneHidden(element);
  }

  /**
   * Clones an element, hides the copy, and inserts it straight after the
   * original, or where the chart's adapter places copies (see
   * `copyPlacement.ts`).
   *
   * This is the side effect {@link selectElement} performs once it has found
   * its element, split out so a caller can do the finding first. Resolving a
   * positional* selector -- `:nth-child(N)` and friends -- while earlier
   * clones are already in the DOM counts siblings the chart never drew, and
   * answers with the clone of an earlier element; a caller with a list of such
   * selectors has to look them all up before inserting anything (#1004).
   *
   * @param element - The live element to stand a highlight copy beside
   * @returns The inserted clone
   */
  public static cloneHidden<T extends SVGElement>(element: T): T {
    const clone = this.markOwned(element.cloneNode(true) as T);
    clone.setAttribute(Constant.VISIBILITY, Constant.HIDDEN);
    insertCopy(element, clone);
    recordCopy(element, clone);
    return clone;
  }

  /**
   * Select the Nth element matching a query, in document order.
   *
   * Useful when a single CSS selector matches multiple sibling elements
   * (e.g. multi-series Vega-Lite line charts where each series renders as
   * a separate `<g class="mark-line role-mark layer_0_marks">` group, all
   * with the same class). CSS `:nth-child(N)` cannot address the Nth
   * matching group when classes differ; this helper does it via JS.
   *
   * Always returns the live DOM element (no cloning side-effects), since
   * the indexed-selection use case is for resolving live DOM nodes that
   * downstream code (highlight pipeline, etc.) operates on directly.
   *
   * @template T - The type of SVG element to select
   * @param query - CSS selector string
   * @param n - Zero-based index into the query results
   * @returns The Nth matching element, or null if no Nth match exists or the query is not a usable selector
   */
  public static selectNthElement<T extends SVGElement>(
    query: string,
    n: number,
  ): T | null {
    if (!this.isUsableSelector(query)) {
      return null;
    }

    return this.queryAll<T>(query)[n] ?? null;
  }

  /**
   * Creates an empty, hidden, transparent SVG element of the specified type.
   * @param type - The SVG element type to create (default: 'rect')
   * @returns The newly created SVG element
   */
  public static createEmptyElement(type: string = 'rect'): SVGElement {
    const element = document.createElementNS(this.SVG_NAMESPACE, type) as SVGElement;
    element.setAttribute(Constant.FILL, Constant.TRANSPARENT);
    element.setAttribute(Constant.STROKE, Constant.TRANSPARENT);
    element.setAttribute(Constant.VISIBILITY, Constant.HIDDEN);
    return this.markOwned(element);
  }

  /**
   * The smallest radius {@link createCircleElements} draws a marker at, in the
   * chart's units: the radius an ordinary 2px line's marker has.
   */
  private static readonly MIN_MARKER_RADIUS = 4;

  /**
   * The paint of an element that {@link createCircleElements} gives the
   * markers drawn beside it, read now, as plain values.
   *
   * @param element - The element the markers are to stand on
   * @returns Its computed stroke, fill and stroke width
   */
  public static markerPaintOf(element: SVGElement): MarkerPaint {
    // The element's own window, which on a page is the page's: a chart built
    // in a document of its own, as the adapters' tests build theirs, has no
    // page-global `window`.
    const style = (element.ownerDocument.defaultView ?? window).getComputedStyle(element);
    return { stroke: style.stroke, fill: style.fill, strokeWidth: style.strokeWidth };
  }

  /**
   * Creates one circle element per centre, styled to match the parent
   * element's stroke or fill.
   *
   * A whole series at once rather than a point at a time, because the two
   * expensive parts of the job are per-series rather than per-point: the
   * paint is one computed style for a line all of whose markers share it,
   * and the insertion is one fragment. Reading a style back after inserting
   * an element is what forces the browser to recalculate it, so a loop
   * alternating the two paid a recalculation per point of every line, at
   * construction and again on every live-data rebuild. A caller marking
   * several elements can read each one's paint first, with
   * {@link markerPaintOf}, and pass it in, so that no element's style is
   * read after another's markers are inserted.
   *
   * A marker's radius is twice the width the line it stands on is drawn at,
   * and never less than {@link MIN_MARKER_RADIUS}. Sized from the stroke
   * alone, a marker on a thin line, or on a band drawn by its fill alone --
   * whose stroke width still computes as `1px` -- was a dot four pixels
   * across, half the size of one on an ordinary line, which a reader could
   * barely find.
   *
   * @param centres - Where to put each circle, in order
   * @param parent - The SVG element to inherit styling from and sit beside
   * @param paint - The parent's paint, when the caller read it beforehand
   * @returns The circles, in the order the centres were given
   */
  public static createCircleElements(
    centres: readonly { cx: string | number; cy: string | number }[],
    parent: SVGElement,
    paint: MarkerPaint = this.markerPaintOf(parent),
  ): SVGElement[] {
    // The markers are made in the parent's own document, for the reason its
    // paint is read through that document's window in markerPaintOf.
    const page = parent.ownerDocument;
    const style = paint;
    const color = style.stroke || style.fill;
    const strokeWidth = style.strokeWidth || '2';
    const stroked = style.stroke !== '' && style.stroke !== 'none';
    const width = stroked ? Number.parseFloat(strokeWidth) : Number.NaN;
    const radius = Math.max(Number.isFinite(width) ? width * 2 : 0, this.MIN_MARKER_RADIUS);

    const fragment = page.createDocumentFragment();
    const elements = centres.map(({ cx, cy }) => {
      const element = page.createElementNS(this.SVG_NAMESPACE, Constant.CIRCLE) as SVGElement;

      element.setAttribute(Constant.CIRCLE_X, String(cx));
      element.setAttribute(Constant.CIRCLE_Y, String(cy));
      element.setAttribute(Constant.RADIUS, String(radius));
      element.setAttribute(Constant.FILL, color);
      element.setAttribute(Constant.STROKE, color);
      element.setAttribute(Constant.STROKE_WIDTH, strokeWidth);
      element.setAttribute(Constant.VISIBILITY, Constant.HIDDEN);
      this.markOwned(element);
      fragment.appendChild(element);
      return element;
    });

    parent.parentElement?.appendChild(fragment);
    return elements;
  }

  /**
   * Minimum span (in SVG user units) used when getBBox() returns a
   * zero-width or zero-height bounding box — e.g. a vertical `<path>`
   * line drawn for the IQ range inside a violin plot.
   */
  private static readonly MIN_LINE_SPAN = 10;

  /**
   * Which of an element's own edges is drawn on each side of the chart, when
   * the element is drawn turned a quarter.
   *
   * An edge named for {@link buildLineElements} is an edge of the element's
   * bounding box in its own coordinates. Turned a quarter, as Nivo draws a
   * horizontal box -- a vertical one inside a group rotated by -90° -- its
   * own top and bottom are drawn as the chart's left and right. Read before
   * anything is inserted, as the lines are.
   *
   * @param element - The element
   * @returns The element's own edge drawn on each side of the chart, or null
   *   when the element is not turned a quarter, or cannot be measured
   */
  public static quarterTurnedEdges(element: SVGElement): Record<Edge, Edge> | null {
    const graphic = element as Partial<SVGGraphicsElement>;
    if (typeof graphic.getCTM !== 'function' || typeof graphic.getBBox !== 'function') {
      return null;
    }
    let measured: { matrix: DOMMatrix | null; box: DOMRect };
    try {
      measured = { matrix: graphic.getCTM(), box: graphic.getBBox() };
    } catch {
      return null;
    }
    const { matrix, box } = measured;
    // A quarter turn's off-diagonal terms outweigh its diagonal ones:
    // rotate(±90) has b and c at ±1 and a and d at 0. A rotation nearer
    // upright than 45°, or a skew that leaves the diagonal larger, is read
    // as upright, as a box is otherwise drawn.
    if (matrix === null || Math.abs(matrix.b) + Math.abs(matrix.c) <= Math.abs(matrix.a) + Math.abs(matrix.d)) {
      return null;
    }
    const drawn = (x: number, y: number): { x: number; y: number } => ({
      x: matrix.a * x + matrix.c * y + matrix.e,
      y: matrix.b * x + matrix.d * y + matrix.f,
    });
    const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const top = drawn(middle.x, box.y);
    const bottom = drawn(middle.x, box.y + box.height);
    const left = drawn(box.x, middle.y);
    const right = drawn(box.x + box.width, middle.y);
    // A quarter turn lays the element's own top and bottom across the
    // chart, and its own left and right up and down it.
    const [onLeft, onRight]: [Edge, Edge] = top.x <= bottom.x ? ['top', 'bottom'] : ['bottom', 'top'];
    const [onTop, onBottom]: [Edge, Edge] = left.y <= right.y ? ['left', 'right'] : ['right', 'left'];
    return { left: onLeft, right: onRight, top: onTop, bottom: onBottom };
  }

  /**
   * Builds one line per request, each along one edge of one element's
   * bounding box, and returns them **detached**.
   *
   * A whole batch at once rather than a line at a time, for the reason given
   * on {@link createCircleElements}: measuring an element after inserting a
   * node beside it is what forces the browser to lay the chart out again, and
   * a loop that alternated the two paid a layout per line. Reading every
   * anchor first and building from the numbers costs one layout for the batch
   * however many lines it holds -- and a candlestick or a box plot builds two
   * per candle or per box, at construction and again on every live-data
   * rebuild.
   *
   * Building is split from inserting because *where* a line lands among its
   * siblings is behaviour, not bookkeeping: an anchor that is also the
   * original of a hidden clone pairs with that clone by
   * `previousElementSibling`, so a line inserted between them changes which
   * elements a trace reports as its originals and therefore what a
   * high-contrast reader is shown. The caller inserts with
   * {@link insertDerived}, at the point in its own writes where the line
   * belongs.
   *
   * Each anchor is measured and styled once even when several lines are drawn
   * along it: inserting a hidden sibling does not move the anchor, so the
   * second read only ever returned what the first did.
   *
   * When a bounding box has zero width (vertical path) or zero height
   * (horizontal path), a minimum span is used so the resulting line is
   * visible.
   *
   * @param requests - The lines to draw, in the order they should be made
   * @returns The lines, index-aligned with the requests, not yet in the document
   */
  public static buildLineElements(requests: readonly LineRequest[]): SVGElement[] {
    if (requests.length === 0) {
      return [];
    }

    // READ. Every measurement the batch needs, before anything is inserted.
    const measured = new Map<SVGElement, Measured>();
    for (const { box } of requests) {
      if (measured.has(box)) {
        continue;
      }
      const bBox = (box as SVGGraphicsElement).getBBox();
      const style = window.getComputedStyle(box);
      measured.set(box, {
        bBox,
        stroke: style.stroke,
        strokeWidth: style.strokeWidth || '2',
      });
    }

    // BUILD. Arithmetic only; nothing enters the document yet.
    const lines = requests.map(({ box, edge }) => {
      const { bBox, stroke, strokeWidth } = measured.get(box)!;
      const [x1, y1, x2, y2] = this.edgeOf(bBox, edge);

      const line = document.createElementNS(this.SVG_NAMESPACE, Constant.LINE) as SVGElement;
      line.setAttribute(Constant.X1, String(x1));
      line.setAttribute(Constant.Y1, String(y1));
      line.setAttribute(Constant.X2, String(x2));
      line.setAttribute(Constant.Y2, String(y2));
      line.setAttribute(Constant.STROKE, stroke);
      line.setAttribute(Constant.STROKE_WIDTH, strokeWidth);
      line.setAttribute(Constant.VISIBILITY, Constant.HIDDEN);
      return this.markOwned(line);
    });

    return lines;
  }

  /**
   * Where one edge of a measured box runs.
   *
   * A zero-width or zero-height box -- a vertical or horizontal `<path>`, as
   * a violin plot draws its IQ range -- is given {@link MIN_LINE_SPAN} along
   * the degenerate axis so the edge is still a visible line rather than a
   * point.
   *
   * @param bBox - The measured box
   * @param edge - Which edge
   * @returns The line's `[x1, y1, x2, y2]`
   */
  private static edgeOf(bBox: DOMRect, edge: Edge): [number, number, number, number] {
    const effectiveWidth = bBox.width || this.MIN_LINE_SPAN;
    const effectiveHeight = bBox.height || this.MIN_LINE_SPAN;
    const cx = bBox.x + bBox.width / 2;
    const cy = bBox.y + bBox.height / 2;

    switch (edge) {
      case 'top':
        return bBox.width === 0
          ? [cx - effectiveWidth / 2, bBox.y, cx + effectiveWidth / 2, bBox.y]
          : [bBox.x, bBox.y, bBox.x + bBox.width, bBox.y];
      case 'bottom':
        return bBox.width === 0
          ? [cx - effectiveWidth / 2, bBox.y + bBox.height, cx + effectiveWidth / 2, bBox.y + bBox.height]
          : [bBox.x, bBox.y + bBox.height, bBox.x + bBox.width, bBox.y + bBox.height];
      case 'left':
        return bBox.height === 0
          ? [bBox.x, cy - effectiveHeight / 2, bBox.x, cy + effectiveHeight / 2]
          : [bBox.x, bBox.y, bBox.x, bBox.y + bBox.height];
      case 'right':
        return bBox.height === 0
          ? [bBox.x + bBox.width, cy - effectiveHeight / 2, bBox.x + bBox.width, cy + effectiveHeight / 2]
          : [bBox.x + bBox.width, bBox.y, bBox.x + bBox.width, bBox.y + bBox.height];
    }
  }

  /**
   * Puts derived nodes into the document directly after the element they were
   * derived from, one at a time and in the order they were built.
   *
   * `insertAdjacentElement(AFTER_END, ...)` puts each node straight after the
   * anchor, so building `a` then `b` and inserting both leaves `[anchor, b,
   * a]`. That reversal is the child order every renderer, highlight and
   * high-contrast pass has always seen, so it is reproduced exactly rather
   * than tidied: the caller passes the nodes in the order it built them.
   *
   * Where the caller makes this call matters as much as the order within it.
   * A node inserted after an anchor that is itself the original of a hidden
   * clone lands between the two, and `AbstractTrace.getAllOriginalElements`
   * pairs a clone to its original by `previousElementSibling`; inserting
   * earlier or later than the chart's own clones therefore changes which
   * elements `HighContrastService` recolours. Callers insert at the point
   * their one-at-a-time predecessor did.
   *
   * An anchor with no parent inserts nothing, exactly as
   * `insertAdjacentElement` does.
   *
   * @param anchor - The element the nodes were derived from and sit beside
   * @param nodes - The nodes, in the order they were built; nulls are skipped
   */
  public static insertDerived(
    anchor: SVGElement,
    ...nodes: readonly (SVGElement | null)[]
  ): void {
    for (const node of nodes) {
      if (node !== null) {
        anchor.insertAdjacentElement(Constant.AFTER_END, node);
      }
    }
  }

  /**
   * Draws the whiskers between box plots' caps and their boxes.
   *
   * A box plot's selectors name the caps and the box, and a highlight only
   * ever needs those. A renderer showing the chart's shape needs the whisker
   * between them as well, or a box arrives as a rectangle with two detached
   * dashes floating beyond it. The whisker runs from the cap's centre to the
   * nearer edge of the box, and it is hidden: it is geometry for a renderer
   * to read, not a mark for the chart to show.
   *
   * A whole batch at once for the reason given on
   * {@link buildLineElements}: one box plot's whiskers used to be measured
   * after the previous one's had been inserted, so every box cost the browser
   * two more layouts. The same element is measured once however many whiskers
   * touch it -- a box and both its caps were read four times per box. The
   * whiskers come back detached, for the caller to insert with
   * {@link insertDerived} where its one-at-a-time predecessor did.
   *
   * @param requests - The whiskers to draw, in the order they should be made
   * @returns One entry per request, index-aligned and not yet in the document:
   *   the hidden line, or null when the cap and the box do not sit apart along
   *   the box's axis, or when the document cannot measure them
   */
  public static buildWhiskerElements(
    requests: readonly WhiskerRequest[],
  ): (SVGElement | null)[] {
    if (requests.length === 0) {
      return [];
    }

    // READ. `getBBox` throws on an element the document cannot measure, and
    // that stays a per-request failure: null for the whisker that asked, and
    // nothing built or inserted for it.
    const measured = new Map<SVGElement, DOMRect | null>();
    const measure = (element: SVGElement): DOMRect | null => {
      if (measured.has(element)) {
        return measured.get(element)!;
      }
      let bBox: DOMRect | null;
      try {
        bBox = (element as SVGGraphicsElement).getBBox();
      } catch {
        bBox = null;
      }
      measured.set(element, bBox);
      return bBox;
    };
    for (const { cap, body } of requests) {
      measure(cap);
      measure(body);
    }

    // BUILD. Arithmetic only; nothing enters the document yet.
    const whiskers = requests.map(({ cap, body, vertical }) => {
      const capBox = measured.get(cap)!;
      const bodyBox = measured.get(body)!;
      if (capBox === null || bodyBox === null) {
        return null;
      }

      const cx = capBox.x + capBox.width / 2;
      const cy = capBox.y + capBox.height / 2;
      let x2: number;
      let y2: number;
      if (vertical) {
        if (cy >= bodyBox.y && cy <= bodyBox.y + bodyBox.height) {
          return null;
        }
        x2 = cx;
        y2 = cy < bodyBox.y ? bodyBox.y : bodyBox.y + bodyBox.height;
      } else {
        if (cx >= bodyBox.x && cx <= bodyBox.x + bodyBox.width) {
          return null;
        }
        x2 = cx < bodyBox.x ? bodyBox.x : bodyBox.x + bodyBox.width;
        y2 = cy;
      }

      const line = document.createElementNS(this.SVG_NAMESPACE, Constant.LINE) as SVGElement;
      line.setAttribute(Constant.X1, String(cx));
      line.setAttribute(Constant.Y1, String(cy));
      line.setAttribute(Constant.X2, String(x2));
      line.setAttribute(Constant.Y2, String(y2));
      line.setAttribute(Constant.VISIBILITY, Constant.HIDDEN);
      return this.markOwned(line);
    });

    return whiskers;
  }

  /**
   * Minimum opacity value for fill to be considered visible.
   */
  private static readonly MIN_VISIBLE_FILL_OPACITY = 0.01;
  /**
   * Minimum opacity value for stroke to be considered visible.
   */
  private static readonly MIN_VISIBLE_STROKE_OPACITY = 0.01;
  /**
   * Amount to increase stroke width for highlighting line elements, and the
   * shapes a highlighted group is outlined through.
   */
  private static readonly STROKE_WIDTH_HIGHLIGHT_INCREASE = 2;
  /**
   * The shapes a highlighted group is outlined through.
   */
  private static readonly HIGHLIGHT_SHAPES = 'rect, path, circle, ellipse, polygon, line, polyline';
  /**
   * The contrast a label must reach on a highlight under it: WCAG AA's for
   * text.
   */
  private static readonly LABEL_CONTRAST_RATIO = 4.5;

  /**
   * Adjusts opacity values to ensure visibility, returning '1' if below threshold.
   * @param value - The opacity value string to adjust
   * @param minThreshold - The minimum threshold for visibility
   * @returns Adjusted opacity value as a string
   */
  private static getAdjustedOpacity(value: string | null, minThreshold: number): string {
    const parsed = value ? Number.parseFloat(value) : Number.NaN;
    if (!Number.isNaN(parsed) && parsed > minThreshold) {
      return parsed.toString();
    }
    return '1';
  }

  /**
   * Creates a highlighted clone of an SVG element with enhanced visibility.
   *
   * When the element is too small to see (see {@link isTooSmallToSee}), a
   * visible ``<circle>`` is created at its centre instead: a copy of it would
   * be as invisible as it is.
   *
   * A group that holds shapes, as a Mermaid or Graphviz node, edge or cluster
   * does, is outlined through those shapes instead of painted whole (see
   * {@link outlineShapes}).
   *
   * A line, a polyline, and a path drawn by its stroke alone (see
   * {@link isDrawnByStroke}) are drawn as lines: stroked in the highlight
   * colour, wider than drawn, and filled only where the chart fills them.
   *
   * @param element - The SVG element to highlight
   * @param fallbackColor - Color to use if original color cannot be determined
   * @param options - How the colour is chosen
   * @param options.useColorAsIs - Draw a light mark in `fallbackColor` too,
   *   rather than in a darker shade of its own colour. In high contrast every
   *   mark is painted from the reader's palette, often its light colour on a
   *   dark page, where a darker shade of it is only a dimmer copy of the
   *   labels around it.
   * @returns The highlighted clone element, inserted straight after `element`
   *   or where the chart's adapter places copies (see `copyPlacement.ts`)
   */
  public static createHighlightElement(
    element: SVGElement,
    fallbackColor: string,
    options: { useColorAsIs?: boolean } = {},
  ): SVGElement {
    // A mark too small to see gets a circle marker instead of a copy.
    try {
      const bbox = (element as SVGGraphicsElement).getBBox();
      if (this.isTooSmallToSee(element, bbox) && this.isRendered(element)) {
        const style = window.getComputedStyle(element);
        const strokeWidth = Number.parseFloat(style.strokeWidth || '2');
        const radius = Math.max(strokeWidth * 1.5, 4);
        const circle = document.createElementNS(this.SVG_NAMESPACE, 'circle') as SVGElement;
        circle.setAttribute('cx', String(bbox.x + bbox.width / 2));
        circle.setAttribute('cy', String(bbox.y + bbox.height / 2));
        circle.setAttribute('r', String(radius));
        circle.setAttribute(Constant.FILL, fallbackColor);
        circle.setAttribute(Constant.STROKE, fallbackColor);
        circle.setAttribute(Constant.STROKE_WIDTH, '2');
        circle.setAttribute(Constant.VISIBILITY, Constant.VISIBLE);
        this.markOwned(circle);
        element.insertAdjacentElement(Constant.AFTER_END, circle);
        return circle;
      }
    } catch {
      // getBBox may fail for elements not in the DOM; fall through to normal path.
    }

    const clone = this.markOwned(element.cloneNode(true) as SVGElement);
    const computed = window.getComputedStyle(element);
    const fillOpacity = computed.getPropertyValue('fill-opacity');
    const strokeOpacity = computed.getPropertyValue('stroke-opacity');
    clone.style.fillOpacity = this.getAdjustedOpacity(fillOpacity, this.MIN_VISIBLE_FILL_OPACITY);
    clone.style.strokeOpacity = this.getAdjustedOpacity(strokeOpacity, this.MIN_VISIBLE_STROKE_OPACITY);
    clone.setAttribute(Constant.VISIBILITY, Constant.VISIBLE);

    if (this.outlineShapes(element, clone, fallbackColor)) {
      // Last in its parent, so the marks drawn after the group -- the leaves
      // a Graphviz patchwork tiles over its branch -- cannot cover the
      // outline. Its shapes are unfilled, so the group shows through it, and
      // it takes no pointer events from what lies beneath.
      clone.style.pointerEvents = 'none';
      element.parentNode?.appendChild(clone);
      return clone;
    }

    const tag = element.tagName.toLowerCase();
    const drawnByStroke = this.isDrawnByStroke(element, computed);
    const isLineElement = tag === Constant.POLYLINE || tag === Constant.LINE || drawnByStroke;
    // A mark drawn by its stroke alone is all stroke, and its copy is drawn
    // opaque: a Recharts sankey ribbon, stroked at 20%, was highlighted as a
    // slightly deeper tint of the same pale colour, at 1.2:1 against the
    // ribbons beside it. A filled mark keeps its opacity, so that the marks a
    // translucent point or bar is drawn over still show through its copy.
    if (isLineElement) {
      clone.style.strokeOpacity = '1';
    }
    const originalColor = isLineElement
      ? computed.getPropertyValue(Constant.STROKE)
      : computed.getPropertyValue(Constant.FILL);
    const color = options.useColorAsIs
      ? fallbackColor
      : this.getHighlightColor(originalColor, fallbackColor);
    // A filled mark keeps the edge it draws in a colour of its own, a pie
    // slice's black or a gantt task's border, so a pale fill keeps its
    // boundary. Set outright: the clone takes a new id, and a rule naming the
    // mark's id would no longer reach it.
    const stroke = !isLineElement && this.hasOwnEdge(computed)
      ? computed.getPropertyValue(Constant.STROKE)
      : color;
    // A line is filled only where the chart fills it. A fill on an unfilled
    // line covers the region between the line and the chord joining its ends,
    // which the chart never drew.
    const fill = isLineElement
      && (drawnByStroke || !this.isPainted(computed.fill, computed.fillOpacity))
      ? 'none'
      : color;

    clone.setAttribute(Constant.STROKE, stroke);
    clone.setAttribute(Constant.FILL, fill);
    clone.style.fill = fill;
    clone.style.stroke = stroke;

    if (isLineElement) {
      // Read the width from the original, which is in the document. The clone
      // is still detached here, and a detached element resolves no computed
      // style, so reading it there would always fall through to the increment.
      const strokeWidth = computed.getPropertyValue(Constant.STROKE_WIDTH);
      const match = strokeWidth.match(/^([0-9.]+)([a-z%]*)$/i);
      let width: string;
      if (match) {
        const value = Number.parseFloat(match[1]);
        const unit = match[2] || '';
        width = `${value + this.STROKE_WIDTH_HIGHLIGHT_INCREASE}${unit}`;
      } else {
        const parsed = Number.parseFloat(strokeWidth);
        const value = Number.isNaN(parsed)
          ? this.STROKE_WIDTH_HIGHLIGHT_INCREASE
          : parsed + this.STROKE_WIDTH_HIGHLIGHT_INCREASE;
        width = `${value}`;
      }
      // Inline as well: a stylesheet rule, such as Mermaid's
      // `.messageLine0 { stroke-width: 1.5px }`, beats the attribute, and
      // kept the line as thin as it was drawn.
      clone.setAttribute(Constant.STROKE_WIDTH, width);
      clone.style.strokeWidth = width;
    }

    insertCopy(element, clone);
    return clone;
  }

  /**
   * The shapes SVG draws nothing of, fill or stroke, once their width or
   * height is zero.
   */
  private static readonly AREA_SHAPES: ReadonlySet<string> = new Set(['rect', 'circle', 'ellipse']);

  /**
   * The size on the page, in CSS pixels, under which a mark that is that
   * small both ways is too small to see.
   */
  private static readonly MIN_VISIBLE_PX = 1;

  /**
   * Whether a mark is too small to see, so that a copy of it would be too.
   *
   * A point drawn as a zero-length path, such as a violin's median, has no
   * box at all. A mark under a pixel both ways draws a speck at most: a
   * candle's upper wick 0.04 price units long was a tenth of a pixel, and its
   * copy showed nothing, while the zero-length wick of the same candle got a
   * marker. And a rect, circle or ellipse with no width or no height is not
   * drawn at all, stroke included: a spine plot's empty tile, 52 px wide and
   * 0 high, was copied as an invisible rect.
   *
   * @param element - The mark, in the document
   * @param bbox - Its box, in its own user units
   * @returns True when a marker should stand in for the mark
   */
  private static isTooSmallToSee(element: SVGElement, bbox: DOMRect): boolean {
    if (bbox.width === 0 && bbox.height === 0) {
      return true;
    }
    if (this.AREA_SHAPES.has(element.tagName.toLowerCase()) && (bbox.width === 0 || bbox.height === 0)) {
      return true;
    }
    const box = this.sizeOnPage(element, bbox);
    return box.width < this.MIN_VISIBLE_PX && box.height < this.MIN_VISIBLE_PX;
  }

  /**
   * A mark's size on the page, in CSS pixels: its box in its own user units,
   * through the matrix that draws them on the screen.
   *
   * Not `getBoundingClientRect`, which browsers answer differently for SVG.
   * Chromium measures the geometry; Firefox measures what is painted, stroke
   * included, so a line drawn with no stroke reads as 0 by 0 there. The Q1
   * and Q3 edges MAIDR derives from a box take the box's stroke width, and
   * Nivo draws its boxes with none: in Firefox each edge passed for a speck,
   * and was outlined by a dot at its middle rather than along its length.
   * `getBoundingClientRect` is read only for an element with no screen
   * matrix.
   *
   * @param element - The mark, in the document
   * @param bbox - Its box, in its own user units
   * @returns Its width and height on the page
   */
  private static sizeOnPage(element: SVGElement, bbox: DOMRect): { width: number; height: number } {
    const graphic = element as Partial<SVGGraphicsElement>;
    const matrix = typeof graphic.getScreenCTM === 'function' ? graphic.getScreenCTM() : null;
    if (!matrix) {
      const box = element.getBoundingClientRect();
      return { width: box.width, height: box.height };
    }
    const corners = [
      [bbox.x, bbox.y],
      [bbox.x + bbox.width, bbox.y],
      [bbox.x, bbox.y + bbox.height],
      [bbox.x + bbox.width, bbox.y + bbox.height],
    ];
    const xs = corners.map(([x, y]) => matrix.a * x + matrix.c * y);
    const ys = corners.map(([x, y]) => matrix.b * x + matrix.d * y);
    return {
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
    };
  }

  /**
   * Where a mark's geometry lies on the page, its stroke left out, in the
   * coordinates `getBoundingClientRect` uses.
   *
   * Not `getBoundingClientRect` itself, for the reason {@link Svg.sizeOnPage}
   * gives: Firefox counts half the stroke on every side of an SVG shape and
   * Chromium none, so shapes drawn edge to edge overlap by a stroke's width in
   * Firefox alone. A seaborn boxen's boxes, 0.75px strokes tiled edge to edge,
   * overlapped by a pixel there, read as not tiled, and every stop outlined
   * the whole ladder. Falls back to `getBoundingClientRect` for an element
   * that cannot be measured otherwise.
   *
   * @param element - The mark, in the document
   * @returns Its left, right, top and bottom edges on the page
   */
  public static boxOnPage(element: SVGElement): { left: number; right: number; top: number; bottom: number } {
    const graphic = element as Partial<SVGGraphicsElement>;
    let matrix: DOMMatrix | null = null;
    let box: DOMRect | null = null;
    try {
      matrix = typeof graphic.getScreenCTM === 'function' ? graphic.getScreenCTM() : null;
      box = matrix && typeof graphic.getBBox === 'function' ? graphic.getBBox() : null;
    } catch {
      // `getBBox` throws on an element the document cannot measure.
      matrix = null;
    }
    if (!matrix || !box) {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    }
    const corners = [
      [box.x, box.y],
      [box.x + box.width, box.y],
      [box.x, box.y + box.height],
      [box.x + box.width, box.y + box.height],
    ];
    const xs = corners.map(([x, y]) => matrix.a * x + matrix.c * y + matrix.e);
    const ys = corners.map(([x, y]) => matrix.b * x + matrix.d * y + matrix.f);
    return {
      left: Math.min(...xs),
      right: Math.max(...xs),
      top: Math.min(...ys),
      bottom: Math.max(...ys),
    };
  }

  /**
   * Whether a mark is drawn at all: neither it nor anything it is drawn in is
   * `display: none`.
   *
   * A mark that is not drawn measures as nothing -- an empty box on the page,
   * and `getBBox` reporting zeros or throwing -- so it would pass for one too
   * small to see, and the marker standing in for it would be drawn, visible,
   * at that empty box. Its copy is not drawn either, as it never was.
   *
   * @param element - The mark, in the document
   * @returns False when it or an element it is in has `display: none`
   */
  private static isRendered(element: Element): boolean {
    for (let node: Element | null = element; node !== null; node = node.parentElement) {
      if (window.getComputedStyle(node).display === 'none') {
        return false;
      }
    }
    return true;
  }

  /**
   * Outlines the shapes inside a highlighted group in the highlight colour.
   *
   * A group's own fill and stroke reach a child only by inheritance, and lose
   * to any paint the child declares: Graphviz writes `stroke="black"` on every
   * polygon and path, Mermaid styles `.node rect` from its stylesheet, and C4
   * inline with `!important`. Painting the group left its shapes as drawn, so
   * a node, an edge or a cluster showed its label in the highlight colour at
   * best, and nothing at all at worst. Each shape is stroked here instead,
   * wider than drawn, as `!important` inline style, the one declaration a
   * stylesheet's `!important` rule cannot beat; and left unfilled, so the
   * group shows through. Text keeps its own colour, and the arrowheads a
   * shape's markers draw are left to the shape under the outline: a marker
   * is scaled by the width of the line it is on, so the outline's copy drew
   * the arrowhead larger, in its own paint, over the line it outlined.
   *
   * The colour is not derived from the group, whose fill is only what it
   * inherited.
   *
   * A shape drawn with no edge of its own, such as a Mermaid architecture
   * service's tile, is outlined twice as wide as the increase. Half of a
   * stroke falls inside the shape, so at the increase alone one unit showed
   * outside the tile, a third of the outline other diagrams' nodes get. And
   * an `<svg>` nested in the group, such as the tile's icon, is let draw
   * past its box in the copy: like every nested `<svg>` it clips what it
   * holds, and cut the outline's outer half, the half on the page, away.
   *
   * @param element - The element highlighted, in the document, so its shapes'
   *   styles resolve
   * @param clone - Its deep clone, whose shapes are its own in the same order
   * @param color - The highlight colour
   * @returns Whether any shape was outlined: never for a shape itself, nor for
   *   a group drawing nothing but text, which is painted whole instead
   */
  private static outlineShapes(element: SVGElement, clone: SVGElement, color: string): boolean {
    if (element.matches(this.HIGHLIGHT_SHAPES)) {
      return false;
    }
    const shapes = clone.querySelectorAll<SVGElement>(this.HIGHLIGHT_SHAPES);
    let outlined = false;
    element.querySelectorAll<SVGElement>(this.HIGHLIGHT_SHAPES).forEach((source, at) => {
      const style = window.getComputedStyle(source);
      const stroked = this.isPainted(style.stroke, style.strokeOpacity)
        && Number.parseFloat(style.strokeWidth) !== 0;
      // A shape the chart draws with no paint, such as a hit area, stays
      // invisible rather than growing an outline nobody saw before.
      if (style.display === 'none' || (!stroked && !this.isPainted(style.fill, style.fillOpacity))) {
        return;
      }
      const width = stroked
        ? (Number.parseFloat(style.strokeWidth) || 0) + this.STROKE_WIDTH_HIGHLIGHT_INCREASE
        : 2 * this.STROKE_WIDTH_HIGHLIGHT_INCREASE;
      const shape = shapes[at];
      shape.style.setProperty(Constant.STROKE, color, 'important');
      shape.style.setProperty('stroke-opacity', '1', 'important');
      shape.style.setProperty(Constant.STROKE_WIDTH, `${width}px`, 'important');
      shape.style.setProperty(Constant.FILL, 'none', 'important');
      for (const marker of ['marker-start', 'marker-mid', 'marker-end']) {
        shape.style.setProperty(marker, 'none', 'important');
      }
      outlined = true;
    });
    if (outlined) {
      clone.querySelectorAll<SVGSVGElement>('svg').forEach((nested) => {
        nested.style.setProperty('overflow', 'visible', 'important');
      });
    }
    return outlined;
  }

  /**
   * Copies the labels drawn over a mark its highlight fills, in the colour that
   * reads on the highlight, each just above the label it copies.
   *
   * A label drawn after its mark stays above the highlight, which is inserted
   * just after the mark, but keeps the colour it was given for the mark: a
   * white label on a red gantt task, or on a packet field high contrast
   * painted black, sat on the highlight colour at 2.27:1. Each such label is
   * copied over itself in whichever of `colors` contrasts more with the
   * highlight, where the label itself falls below 4.5:1 on it; the label is
   * left as the chart and high contrast painted it, and the copies go with
   * the highlight. An outline the label draws round its glyphs is drawn in
   * the other of `colors`, so the glyphs stand out from it as they did from
   * the label's own. A label already readable on the highlight is left alone --
   * the dark label on a light mark's darker shade, which stops at 3:1 for it
   * -- and so is everything that is not text over the filled shape: a label
   * beside it or drawn under it, one on a shape drawn over the mark, as a
   * treemap draws its items over their section, the labels of a group, which
   * is outlined and keeps its fill, and text within a line's box.
   *
   * A highlight its chart's adapter placed after the chart's own groups (see
   * `copyPlacement.ts`) is drawn over the labels drawn on the mark as well as
   * the mark. Each of those is copied over it whatever its contrast, in its
   * own colour where that reads on the highlight.
   *
   * @param element - The mark highlighted, in the document
   * @param highlight - Its highlight, from {@link createHighlightElement}
   * @param colors - The colours a label may take: black and white, or the
   *   reader's high contrast pair
   * @returns The copies, owned by MAIDR, for removing with the highlight
   */
  public static createLabelHighlights(
    element: SVGElement,
    highlight: SVGElement,
    colors: readonly string[],
  ): SVGElement[] {
    const tag = element.tagName.toLowerCase();
    if (tag === Constant.LINE || tag === Constant.POLYLINE || !element.matches(this.HIGHLIGHT_SHAPES)) {
      return [];
    }
    const fill = Color.parse(highlight.style.fill);
    const style = window.getComputedStyle(element);
    const root = this.outermostSvg(element);
    const box = element.getBoundingClientRect();
    // A highlight placed after the chart's own groups is drawn over the labels
    // on the mark even where the mark itself fills nothing, as a sunburst's
    // root does: its highlight is filled.
    const placed = markOfPlacedCopy(highlight) !== null;
    if (fill === null || root === null || (!placed && !this.isPainted(style.fill, style.fillOpacity))
      || box.width <= 0 || box.height <= 0) {
      return [];
    }
    const contrastOn = (color: string): number => {
      const rgb = Color.parse(color);
      return rgb === null ? 0 : Color.getContrastRatio(rgb, fill);
    };
    const best = colors.reduce<string | null>(
      (chosen, color) => (chosen === null || contrastOn(color) > contrastOn(chosen) ? color : chosen),
      null,
    );
    if (best === null) {
      return [];
    }
    // Where the chart drew the mark: `element` itself, or the copy of it just
    // after it, unless the chart's adapter placed the copy elsewhere.
    const mark = markOfPlacedCopy(element) ?? element;
    const reads = (shown: number): boolean => shown >= this.LABEL_CONTRAST_RATIO || contrastOn(best) <= shown;

    // The shapes drawn between the mark and a label, any of which may cover
    // the highlight where the label is. Read only once a label is over the
    // mark, which on most moves none is.
    let shapes: SVGElement[] | null = null;
    const isCovered = (label: SVGElement, x: number, y: number): boolean => {
      shapes ??= Array.from(root.querySelectorAll<SVGElement>(this.HIGHLIGHT_SHAPES));
      return shapes.some(shape =>
        (mark.compareDocumentPosition(shape) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
        && (shape.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
        && this.fillsOver(shape, x, y));
    };

    const labels = Array.from(root.querySelectorAll<SVGElement>('text')).filter((label) => {
      if ((mark.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING) === 0) {
        return false;
      }
      const rect = label.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      if (rect.width <= 0 || rect.height <= 0
        || x < box.left || x > box.right || y < box.top || y > box.bottom
        || label.closest(`[${this.OWNED_ATTRIBUTE}]`) !== null
        || !this.fillsPoint(element, x, y)) {
        return false;
      }
      const ink = window.getComputedStyle(label);
      // A label the highlight is drawn after is under it, and lost whatever
      // its contrast.
      const under = (label.compareDocumentPosition(highlight) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
      return ink.display !== 'none' && ink.visibility !== Constant.HIDDEN
        && (under || !reads(contrastOn(ink.fill)))
        && !isCovered(label, x, y);
    });

    // The outline a label draws round its glyphs -- Highcharts' text-outline
    // span, or a stroke painted under the text -- is redrawn in the other
    // colour. Left in its own, a white outline round the white glyphs of a
    // copy filled the letters in, and the label was a white smear.
    const outline = this.outlineColor(best, colors);

    return labels.map((label) => {
      const copy = this.markOwned(label.cloneNode(true) as SVGElement);
      for (const node of [copy, ...Array.from(copy.querySelectorAll('[id]'))]) {
        node.removeAttribute('id');
      }
      copy.setAttribute('aria-hidden', 'true');
      copy.style.pointerEvents = 'none';
      // The copy's spans are the label's own, in the same order: a deep
      // clone keeps them so.
      const drawn = [label, ...Array.from(label.querySelectorAll<SVGElement>('tspan, textPath'))];
      // Copied only for being under the highlight, a label that reads on it
      // keeps its colour.
      if (reads(contrastOn(window.getComputedStyle(label).fill))) {
        insertCopy(label, copy);
        return copy;
      }
      [copy, ...Array.from(copy.querySelectorAll<SVGElement>('tspan, textPath'))].forEach((glyphs, at) => {
        glyphs.style.setProperty(Constant.FILL, best, 'important');
        const source = drawn[at];
        if (source !== undefined && this.drawsOutline(source)) {
          glyphs.style.setProperty(Constant.STROKE, outline, 'important');
        }
      });
      insertCopy(label, copy);
      return copy;
    });
  }

  /**
   * The colour a label copy's outline is drawn in: whichever of `colors`
   * contrasts most with its glyphs, or, where none contrasts at all, black
   * round light glyphs and white round dark ones.
   *
   * A reader can set both high contrast colours to the same one, and then
   * the only colour on offer was the glyphs' own: the outline filled the
   * letters in, as Highcharts' white outline did.
   *
   * @param glyphs - The colour the copy's glyphs are drawn in
   * @param colors - The colours a label may take
   * @returns The outline's colour
   */
  private static outlineColor(glyphs: string, colors: readonly string[]): string {
    const other = colors.reduce(
      (chosen, color) => (this.contrastBetween(color, glyphs) > this.contrastBetween(chosen, glyphs) ? color : chosen),
      glyphs,
    );
    if (this.contrastBetween(other, glyphs) > 1) {
      return other;
    }
    return this.contrastBetween(glyphs, '#ffffff') > this.contrastBetween(glyphs, '#000000') ? '#ffffff' : '#000000';
  }

  /**
   * Whether text draws a stroke round its glyphs.
   *
   * The stroke is not parsed as a colour: Chromium reports the white of
   * Highcharts' text outline as `color(srgb 1 1 1)`, which no parser here
   * reads, and an outline read as unpainted was left white.
   *
   * @param text - A text element or span, in the document
   * @returns True for a stroke that is painted and of some width
   */
  private static drawsOutline(text: SVGElement): boolean {
    const ink = window.getComputedStyle(text);
    return ink.stroke !== ''
      && this.isPainted(ink.stroke, ink.strokeOpacity)
      && Number.parseFloat(ink.strokeWidth) !== 0;
  }

  /**
   * The WCAG contrast between two colours.
   * @param a - One colour
   * @param b - The other
   * @returns The ratio, or 0 when either is not a colour
   */
  private static contrastBetween(a: string, b: string): number {
    const first = Color.parse(a);
    const second = Color.parse(b);
    return first === null || second === null ? 0 : Color.getContrastRatio(first, second);
  }

  /**
   * Whether a shape of the chart's own is drawn filled at a point on screen,
   * covering what lies under it there. A shape in definitions -- a clip path,
   * a marker -- draws nothing where it is, and MAIDR's copies are not the
   * chart's.
   * @param shape - The shape
   * @param x - The point's distance from the viewport's left
   * @param y - The point's distance from the viewport's top
   * @returns True when the shape's fill is drawn at the point
   */
  private static fillsOver(shape: SVGElement, x: number, y: number): boolean {
    if (shape.closest(`[${this.OWNED_ATTRIBUTE}], defs, clipPath, mask, marker, pattern, symbol`) !== null) {
      return false;
    }
    const rect = shape.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0
      || x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) {
      return false;
    }
    const style = window.getComputedStyle(shape);
    return style.display !== 'none' && style.visibility !== Constant.HIDDEN
      && this.isPainted(style.fill, style.fillOpacity) && this.fillsPoint(shape, x, y);
  }

  /**
   * The `<svg>` an element is drawn in, past any nested inside it.
   * @param element - The element
   * @returns The outermost `<svg>`, or null for an element outside one
   */
  private static outermostSvg(element: SVGElement): SVGSVGElement | null {
    let root = (element as SVGGraphicsElement).ownerSVGElement ?? null;
    while (root?.ownerSVGElement) {
      root = root.ownerSVGElement;
    }
    return root;
  }

  /**
   * Whether a shape fills a point on screen, rather than only its box. Where
   * the browser cannot say, the box is taken for the shape.
   * @param element - The shape
   * @param x - The point's distance from the viewport's left
   * @param y - The point's distance from the viewport's top
   * @returns False only for a point the shape's fill misses
   */
  private static fillsPoint(element: SVGElement, x: number, y: number): boolean {
    const shape = element as SVGGeometryElement;
    if (typeof shape.isPointInFill !== 'function' || typeof shape.getScreenCTM !== 'function') {
      return true;
    }
    const matrix = shape.getScreenCTM();
    if (matrix === null) {
      return true;
    }
    return shape.isPointInFill(new DOMPoint(x, y).matrixTransform(matrix.inverse()));
  }

  /**
   * Whether a path is drawn by its stroke alone, so that only a stroke can
   * highlight it, as a line's does.
   *
   * Two kinds of path are. One whose fill covers nothing, every run of it
   * straight: Plotly draws an error bar as three strokes and leaves its fill
   * at the default black, and its clone, with the fill recoloured and its own
   * stroke kept, was the bar exactly as drawn. And an unfilled path left
   * open, an arc or a line, which a fill closes with a straight chord: a
   * gauge's arc, a donut's ring and a percentile band's median were filled
   * across the hole, or between the line and the chord joining its ends. An
   * unfilled shape that closes on itself, such as a hollow marker, is still
   * filled: its fill is the shape its stroke draws.
   *
   * @param element - The path, in the document
   * @param style - Its computed style
   * @returns False for anything that is not a path, for a path with no
   *   subpath, and for one whose stroke draws nothing
   */
  private static isDrawnByStroke(element: SVGElement, style: CSSStyleDeclaration): boolean {
    if (element.tagName.toLowerCase() !== 'path'
      || !this.isPainted(style.stroke, style.strokeOpacity)
      || Number.parseFloat(style.strokeWidth) === 0) {
      return false;
    }
    const runs = subpathRuns(element.getAttribute(Constant.D) ?? '');
    return runs.length > 0
      && (runs.every(run => !run.bends)
        || (!this.isPainted(style.fill, style.fillOpacity) && runs.some(run => run.bends && !run.closed)));
  }

  /**
   * Whether a filled mark draws a visible edge in a colour other than its fill.
   * @param style - The mark's computed style
   * @returns False for an unfilled mark, an edge drawn in the fill's own
   *   colour, and an edge that draws nothing
   */
  private static hasOwnEdge(style: CSSStyleDeclaration): boolean {
    const fill = style.getPropertyValue(Constant.FILL);
    const stroke = style.getPropertyValue(Constant.STROKE);
    return Color.parse(fill) !== null
      && Color.parse(stroke) !== null
      && this.isPainted(stroke, style.getPropertyValue('stroke-opacity'))
      && Number.parseFloat(style.getPropertyValue(Constant.STROKE_WIDTH)) !== 0
      && !Color.isEqual(stroke, fill);
  }

  /**
   * Whether a computed fill or stroke draws anything.
   * @param paint - The computed paint
   * @param opacity - Its computed opacity
   * @returns False for `none`, a fully transparent colour, or zero opacity
   */
  private static isPainted(paint: string, opacity: string): boolean {
    return paint !== 'none'
      && paint !== Constant.TRANSPARENT
      && Color.parseRgba(paint)?.a !== 0
      && Number.parseFloat(opacity) !== 0;
  }

  /**
   * Determines an appropriate highlight color based on the original color's luminance.
   *
   * A dark mark is drawn in the fallback colour. A light one is drawn in a
   * darker shade of its own colour, at least `HIGHLIGHT_CONTRAST_RATIO`
   * against the mark and so against a white page as well: scaling only the
   * dominant channel, as this did, moved a lavender pie slice by 1.06:1 and
   * a yellow radar point by 1.17:1, since blue and red carry little of a
   * colour's luminance. It stops at that contrast rather than going to
   * black, so a dark label drawn over the mark stays readable on it. A white
   * or light grey mark, which has no hue of its own, is drawn in a shade of
   * the fallback colour instead, to the same contrast.
   *
   * @param originalColor - The original color to base the highlight on
   * @param fallbackColor - Color to use if original cannot be parsed or is dark
   * @returns The computed highlight color string
   */
  private static getHighlightColor(originalColor: string, fallbackColor: string): string {
    const originalRgb = Color.parse(originalColor);
    if (!originalRgb) {
      return fallbackColor;
    }

    const contrastWithWhite = Color.getContrastRatio(originalRgb, Constant.HIGHLIGHT_BASE_COLOR);
    const isLight = contrastWithWhite < Constant.HIGHLIGHT_CONTRAST_RATIO;

    // For dark colors, just use the fallback color
    if (!isLight) {
      return fallbackColor;
    }

    // A white or light grey mark has no hue to keep, and a darker shade of
    // its own colour is a mid grey, the colour of the axes and gridlines
    // around it: a Recharts line's white dot was highlighted grey inside its
    // unchanged ring. A shade of the highlight colour is taken instead.
    const fallbackRgb = Color.parse(fallbackColor);
    const base = fallbackRgb !== null && this.isGrey(originalRgb) ? fallbackRgb : originalRgb;
    return Color.rgbToString(this.darkenToContrast(base, Constant.HIGHLIGHT_CONTRAST_RATIO, originalRgb));
  }

  /**
   * The most a colour's channels may differ for it to count as a grey: a
   * white or a grey a little off true, as `#fafaf5` is. A cut-off, chosen by
   * eye: a pale tint whose channels spread further, as `#f0f0ff`'s do, is
   * read as having a hue, and keeps a darker shade of its own colour.
   */
  private static readonly GREY_CHANNEL_SPREAD = 8;

  /**
   * Whether a colour is a white, a grey or a black, with no hue of its own.
   * @param rgb - The colour
   * @returns True when its channels are all but equal
   */
  private static isGrey(rgb: Rgb): boolean {
    return Math.max(rgb.r, rgb.g, rgb.b) - Math.min(rgb.r, rgb.g, rgb.b) <= this.GREY_CHANNEL_SPREAD;
  }

  /**
   * The lightest shade of a colour that reaches a given contrast against a
   * light colour, which is the colour itself unless another is given.
   *
   * Every channel is scaled by the same factor, so the hue is kept; the
   * factor is found by halving, since once the shade is darker than the
   * light colour the contrast only grows as it falls. Black always reaches
   * the contrast asked against a light colour, so the search always ends on
   * a shade that does.
   *
   * @param rgb - The colour
   * @param ratio - The contrast the shade must reach
   * @param against - The light colour it must reach it against
   * @returns The shade
   */
  private static darkenToContrast(rgb: Rgb, ratio: number, against: Rgb = rgb): Rgb {
    const scale = (factor: number): Rgb => ({
      r: Math.floor(rgb.r * factor),
      g: Math.floor(rgb.g * factor),
      b: Math.floor(rgb.b * factor),
    });
    let low = 0;
    let high = 1;
    for (let step = 0; step < 16; step++) {
      const middle = (low + high) / 2;
      if (Color.getContrastRatio(scale(middle), against) >= ratio) {
        low = middle;
      } else {
        high = middle;
      }
    }
    return scale(low);
  }

  /**
   * Calculates a contrasting color (black or white) based on the element's fill color.
   * @param element - The SVG element to analyze
   * @returns '#000' for light backgrounds, '#fff' for dark backgrounds
   */
  public static getContrastingColorForElement(element: SVGElement): string {
    const fill = window.getComputedStyle(element).fill || 'rgb(255,255,255)';
    const rgb = Color.parse(fill);
    if (!rgb)
      return '#000';
    const luminance = (0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b) / 255;
    return luminance > 0.5 ? '#000' : '#fff';
  }

  /**
   * Applies CSS outline styling to highlight a subplot element.
   * @param element - The SVG element to highlight
   * @param color - The color for the outline
   */
  public static setSubplotHighlightCss(element: SVGElement, color: string): void {
    element.style.outline = `4px solid ${color}`;
    element.style.outlineOffset = '3px';
    element.style.borderRadius = '3px';
    element.style.overflow = 'visible';
  }

  /**
   * Removes CSS outline highlighting from a subplot element.
   * @param element - The SVG element to remove highlighting from
   */
  public static removeSubplotHighlightCss(element: SVGElement): void {
    element.style.removeProperty('outline');
    element.style.removeProperty('outline-offset');
    element.style.removeProperty('border-radius');
    element.style.removeProperty('overflow');
  }

  /**
   * The shapes a panel's outline is drawn on by stroking them, rather than
   * by a box round them.
   */
  private static readonly PANEL_SHAPES = 'rect, path, polygon, circle, ellipse';

  /** The box drawn round each panel by {@link outlinePanel}, by panel. */
  private static readonly panelBoxes = new WeakMap<Element, HTMLElement>();

  /** The width of the border of a panel's box, in CSS pixels, as wide as a stroked panel's. */
  private static readonly PANEL_BOX_BORDER = 4;

  /** How far a panel's box stands outside the panel, in CSS pixels, clear of what it draws at its edge. */
  private static readonly PANEL_BOX_GAP = 2;

  /**
   * Outlines the panel of a multi-panel figure the reader is on in the lobby,
   * in a colour adapted to what it is drawn on.
   *
   * A shape -- a matplotlib axes' background patch, a lattice panel's
   * border, a Vega-Lite cell's background -- is stroked. Anything else -- a
   * group with no background of its own, a panel drawn as an `<svg>` of its
   * own, an HTML element laid over a canvas panel -- gets a box drawn round
   * it, over the chart, owned by MAIDR. Restroking only the first shape of a
   * group, as this did, outlined a group's first mark when it drew no
   * background, and nothing at all for a panel that is not a group.
   *
   * @param panel - The panel, or the background shape it is outlined along
   * @param fallbackColor - The highlight colour, used where no background
   *   colour can be read
   * @param figureBgElement - The figure's background, which a panel with no
   *   fill of its own is drawn on
   */
  public static outlinePanel(panel: Element, fallbackColor: string, figureBgElement?: SVGElement): void {
    let originalColor = panel instanceof SVGElement && panel.matches(this.PANEL_SHAPES)
      ? window.getComputedStyle(panel).getPropertyValue('fill')
      : '';
    if (!originalColor || originalColor === 'none' || originalColor === 'transparent' || originalColor === 'rgba(0, 0, 0, 0)') {
      originalColor = figureBgElement
        ? window.getComputedStyle(figureBgElement).getPropertyValue('fill')
        : fallbackColor;
    }
    const highlightColor = this.getHighlightColor(originalColor, fallbackColor);

    if (panel instanceof SVGElement && panel.matches(this.PANEL_SHAPES)) {
      // Stash the element's original stroke attributes before overwriting
      // so removePanelOutline can restore them instead of stripping any
      // pre-existing attribute-based border. Guard against re-saving on
      // repeated highlight calls, which would otherwise capture the
      // highlight values as the "original".
      if (!panel.hasAttribute('data-maidr-orig-stroke')) {
        panel.setAttribute('data-maidr-orig-stroke', panel.getAttribute('stroke') ?? '');
        panel.setAttribute('data-maidr-orig-stroke-width', panel.getAttribute('stroke-width') ?? '');
      }
      panel.setAttribute('stroke', highlightColor);
      panel.setAttribute('stroke-width', '4');
      return;
    }
    this.drawPanelBox(panel, highlightColor);
  }

  /**
   * Removes a panel's outline, from {@link outlinePanel}.
   * @param panel - The panel, or the background shape it was outlined along
   */
  public static removePanelOutline(panel: Element): void {
    this.panelBoxes.get(panel)?.remove();
    this.panelBoxes.delete(panel);
    // Restore the original stroke attributes saved when the highlight was
    // applied. Only elements we highlighted carry the data- markers; for
    // those, re-apply the saved value if one existed, otherwise remove the
    // attribute we added. Elements we never highlighted are left untouched
    // so their own attribute-based borders survive.
    if (panel.hasAttribute('data-maidr-orig-stroke')) {
      const origStroke = panel.getAttribute('data-maidr-orig-stroke') ?? '';
      if (origStroke === '') {
        panel.removeAttribute('stroke');
      } else {
        panel.setAttribute('stroke', origStroke);
      }
      panel.removeAttribute('data-maidr-orig-stroke');
    }
    if (panel.hasAttribute('data-maidr-orig-stroke-width')) {
      const origStrokeWidth = panel.getAttribute('data-maidr-orig-stroke-width') ?? '';
      if (origStrokeWidth === '') {
        panel.removeAttribute('stroke-width');
      } else {
        panel.setAttribute('stroke-width', origStrokeWidth);
      }
      panel.removeAttribute('data-maidr-orig-stroke-width');
    }
  }

  /**
   * Draws a box round a panel, over the chart.
   *
   * An HTML element, so it can be drawn over a panel whatever the panel is:
   * a group inside an `<svg>`, an `<svg>` of its own, or an element laid
   * over a canvas. It goes last in the parent of the panel's outermost
   * HTML-level element, so no selector counting the chart's own children is
   * moved by it, and is placed by its containing block from where the panel
   * is on the page.
   *
   * It is drawn outside the panel, {@link PANEL_BOX_GAP} clear of its edge.
   * Drawn on the edge, over the chart, its border covered whatever the panel
   * draws there: a panel found as the element holding its marks ends at its
   * outermost marks, so a base R scatter's corner point, the one being read
   * among them, was hidden under the border.
   *
   * @param panel - The panel
   * @param color - The outline colour
   */
  private static drawPanelBox(panel: Element, color: string): void {
    this.panelBoxes.get(panel)?.remove();
    const anchor = outermostSvgOf(panel) ?? panel;
    const parent = anchor.parentElement;
    const box = panel.getBoundingClientRect();
    if (parent === null || box.width <= 0 || box.height <= 0) {
      this.panelBoxes.delete(panel);
      return;
    }

    const outline = document.createElement('div');
    outline.setAttribute(this.OWNED_ATTRIBUTE, 'true');
    outline.setAttribute('aria-hidden', 'true');
    const outset = this.PANEL_BOX_BORDER + this.PANEL_BOX_GAP;
    Object.assign(outline.style, {
      position: 'absolute',
      boxSizing: 'border-box',
      pointerEvents: 'none',
      border: `${this.PANEL_BOX_BORDER}px solid ${color}`,
      borderRadius: '3px',
      width: `${box.width + 2 * outset}px`,
      height: `${box.height + 2 * outset}px`,
    });
    parent.appendChild(outline);
    const origin = containingBlockOrigin(outline);
    outline.style.left = `${box.left - origin.left - outset}px`;
    outline.style.top = `${box.top - origin.top - outset}px`;
    this.panelBoxes.set(panel, outline);
  }
}

/**
 * The outermost `<svg>` an element is drawn in, or the element itself when
 * it is one.
 * @param element - Any element
 * @returns The `<svg>`, or null for an element in none
 */
function outermostSvgOf(element: Element): Element | null {
  let svg: Element | null = element.tagName.toLowerCase() === 'svg' ? element : element.closest('svg');
  while (svg?.parentElement?.closest('svg')) {
    svg = svg.parentElement.closest('svg');
  }
  return svg;
}

/**
 * Where an absolutely positioned element's offsets are measured from, on the
 * page: its containing block's padding box, or the page's top left when no
 * ancestor is positioned.
 * @param element - The element, in the document
 * @returns The origin, in viewport pixels
 */
function containingBlockOrigin(element: HTMLElement): { left: number; top: number } {
  const parent = element.offsetParent;
  if (parent === null || (parent === document.body && window.getComputedStyle(parent).position === 'static')) {
    return { left: -window.scrollX, top: -window.scrollY };
  }
  const rect = parent.getBoundingClientRect();
  return {
    left: rect.left + parent.clientLeft - parent.scrollLeft,
    top: rect.top + parent.clientTop - parent.scrollTop,
  };
}

// Reading the vertices out of an SVG path's `d` attribute: shared by the line
// family, which places a marker on each vertex, and the scatter, which centres
// an inline marker on the box they span.

/** One vertex of a path, in the path's own user units. */
interface PathVertex {
  x: number;
  y: number;
}

/** The outline a shape is drawn along, from {@link Svg.outlineOf}. */
export interface ShapeOutline {
  /** Its vertices, in drawing order, in the shape's own user units. */
  vertices: PathVertex[];
  /** Whether it closes, back from its last vertex to its first. */
  closed: boolean;
}

/**
 * How far from a segment's end a vertical line may pass and still cross it,
 * and how near upright a segment may be and still lie along the line, in a
 * shape's user units: enough for the rounding of relative path commands.
 */
const CROSSING_TOLERANCE = 1e-6;

/**
 * How close two vertices' x have to be to stand at one place along an
 * outline, in a shape's user units: well under a pixel, and over the
 * rounding a renderer writes coordinates with.
 */
const COLUMN_TOLERANCE = 0.01;

/**
 * Splits a path `d` attribute into commands, each with its argument text.
 *
 * `A`/`a` is listed here but absent from {@link SVG_PATH_ARITY}, so an arc is
 * recognised and then skipped. Both halves matter. It has to be *recognised*
 * because the argument group runs to the next command letter: leaving `A` out
 * of the class would sweep an arc's flags and coordinates into the preceding
 * command's arguments, where they are consumed as further repetitions of that
 * command's arity. Measured on `M 0 0 L 10 10 A 5 5 0 0 1 20 20 L 30 30`,
 * that fabricated three vertices — `(5,5)`, `(0,0)`, `(1,20)` — rather than
 * leaving the arc merely unread.
 *
 * It is then *skipped* because an arc's flag arguments are legally written
 * without separators — `a1 1 0 011 1` is three flags and a coordinate pair —
 * so a plain number scan cannot tell where the endpoint starts. That leaves
 * the current point stale across an arc, which only misplaces a *relative*
 * command that follows one; line-family geometry contains neither.
 */
const SVG_PATH_COMMAND_REGEX = /([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/gi;

/** One number of a path argument list, including exponent notation. */
const SVG_PATH_NUMBER_REGEX = /-?\d*\.?\d+(?:e[-+]?\d+)?/gi;

/**
 * How many numbers each path command takes per repetition.
 *
 * A command may carry several repetitions in one argument list — `L1 2 3 4`
 * is two linetos — so the arity is what the argument list is walked in.
 *
 * `Z` and `A` are absent, and an absent entry contributes no vertices: the
 * walk's bound is `i + arity <= args.length`, and `undefined` makes that
 * comparison false at once. `Z` is handled before the lookup because it still
 * moves the pen; `A` is not, for the reason
 * {@link SVG_PATH_COMMAND_REGEX} gives.
 */
const SVG_PATH_ARITY: Record<string, number> = {
  M: 2,
  L: 2,
  H: 1,
  V: 1,
  C: 6,
  S: 4,
  Q: 4,
  T: 2,
};

/**
 * The vertices an SVG path `d` attribute draws.
 *
 * One vertex per drawing command, taken at that command's endpoint — which
 * for a curve is where it lands, not where its control points sit. The path
 * is walked rather than pattern-matched because the endpoint of `H`, `V`,
 * and every relative command is only defined against the current point,
 * which a regex over the whole string cannot know.
 *
 * That is what this used to be, and it left `H`/`V` unread. A staircase is
 * precisely the shape a renderer draws with them, every segment being
 * axis-aligned, so a Plotly step chart parsed to its single `M` and nothing
 * else: measured, `M0,399H246.67V147H493.33V273H740V21` yielded 1 vertex for
 * 4 samples. `LineTrace.reconcilePathCoordinates` then padded with `NaN`, the series
 * was marked failed, and `mapToSvgElements` returned null — correct audio,
 * braille and text, no highlight, and nothing anywhere saying why (#907).
 *
 * `M`, `L` and `C` behave exactly as they did; a cubic still contributes its
 * endpoint alone.
 *
 * @param pathD - The `d` attribute of the rendered path
 * @returns The vertices, in drawing order
 */
function pathVertices(pathD: string): PathVertex[] {
  return pathSubpaths(pathD).flatMap(subpath => subpath.vertices);
}

/**
 * See {@link Svg.pathSubpaths}. Walked as {@link pathVertices} describes; a
 * subpath starts at each moveto, and closes at a closepath.
 *
 * @param pathD - The `d` attribute of the rendered path
 * @returns One outline per subpath, in drawing order
 */
function pathSubpaths(pathD: string): ShapeOutline[] {
  const subpaths: ShapeOutline[] = [];
  // The subpath vertices are being added to; none until something draws.
  let current: ShapeOutline | null = null;
  let x = 0;
  let y = 0;
  // Where the current subpath began, which is where `Z` returns to.
  let startX = 0;
  let startY = 0;

  SVG_PATH_COMMAND_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null = SVG_PATH_COMMAND_REGEX.exec(pathD);
  while (match !== null) {
    const command = match[1];
    const absolute = command.toUpperCase();
    const isRelative = command !== absolute;
    const args = (match[2].match(SVG_PATH_NUMBER_REGEX) ?? []).map(Number);
    match = SVG_PATH_COMMAND_REGEX.exec(pathD);

    if (absolute === 'Z') {
      // A closepath draws back to a vertex already recorded, so it moves the
      // pen without adding a point. Emitting one would duplicate the start.
      x = startX;
      y = startY;
      if (current !== null) {
        current.closed = true;
      }
      current = null;
      continue;
    }

    const arity = SVG_PATH_ARITY[absolute];
    for (let i = 0; i + arity <= args.length; i += arity) {
      if (absolute === 'H') {
        x = isRelative ? x + args[i] : args[i];
      } else if (absolute === 'V') {
        y = isRelative ? y + args[i] : args[i];
      } else {
        // The endpoint is the last pair of every remaining command; the
        // control points before it are not on the drawn path.
        const endX = args[i + arity - 2];
        const endY = args[i + arity - 1];
        x = isRelative ? x + endX : endX;
        y = isRelative ? y + endY : endY;
      }

      // Only the first pair of a moveto starts a subpath; the repetitions
      // after it are implicit linetos, per the SVG path grammar.
      if (absolute === 'M' && i === 0) {
        startX = x;
        startY = y;
        current = null;
      }
      if (current === null) {
        current = { vertices: [], closed: false };
        subpaths.push(current);
      }
      current.vertices.push({ x, y });
    }
  }

  return subpaths;
}

/** One subpath of a path, as its fill sees it. */
interface SubpathRun {
  /** Whether it ends in a closepath, so that its stroke bounds its fill. */
  closed: boolean;
  /**
   * Whether it encloses anything: a curve, an arc, or a vertex off the line
   * through the others. A straight run's fill covers nothing.
   */
  bends: boolean;
}

/**
 * How far a vertex may lie off the line through its subpath, in the path's
 * user units, and still be on it: enough for the rounding of relative
 * commands, and far below anything a fill could show.
 */
const COLLINEAR_TOLERANCE = 1e-6;

/**
 * The subpaths an SVG path `d` attribute draws, each as its fill sees it.
 *
 * Walked as {@link pathVertices} walks it. An arc is known to bend, but its
 * endpoint is not read, for the reason {@link SVG_PATH_COMMAND_REGEX} gives.
 *
 * @param pathD - The `d` attribute of the rendered path
 * @returns One entry per subpath, in drawing order
 */
function subpathRuns(pathD: string): SubpathRun[] {
  const subpaths: (SubpathRun & { points: PathVertex[] })[] = [];
  let drawing: (SubpathRun & { points: PathVertex[] }) | null = null;
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;

  SVG_PATH_COMMAND_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null = SVG_PATH_COMMAND_REGEX.exec(pathD);
  while (match !== null) {
    const command = match[1];
    const absolute = command.toUpperCase();
    const isRelative = command !== absolute;
    const args = (match[2].match(SVG_PATH_NUMBER_REGEX) ?? []).map(Number);
    match = SVG_PATH_COMMAND_REGEX.exec(pathD);

    if (absolute === 'Z') {
      if (drawing !== null) {
        drawing.closed = true;
      }
      // A command after a closepath starts a new subpath where the last began.
      drawing = null;
      x = startX;
      y = startY;
      continue;
    }

    if (drawing === null && absolute !== 'M') {
      drawing = { closed: false, bends: false, points: [{ x, y }] };
      subpaths.push(drawing);
    }
    if (absolute === 'A') {
      if (drawing !== null) {
        drawing.bends = true;
      }
      continue;
    }

    const arity = SVG_PATH_ARITY[absolute];
    for (let i = 0; i + arity <= args.length; i += arity) {
      if (absolute === 'H') {
        x = isRelative ? x + args[i] : args[i];
      } else if (absolute === 'V') {
        y = isRelative ? y + args[i] : args[i];
      } else {
        const endX = args[i + arity - 2];
        const endY = args[i + arity - 1];
        x = isRelative ? x + endX : endX;
        y = isRelative ? y + endY : endY;
      }

      if (absolute === 'M' && i === 0) {
        startX = x;
        startY = y;
        drawing = { closed: false, bends: false, points: [{ x, y }] };
        subpaths.push(drawing);
        continue;
      }
      if (drawing !== null) {
        // A curve bends wherever its endpoints are; a lineto only off the line.
        drawing.bends ||= 'CSQT'.includes(absolute);
        drawing.points.push({ x, y });
      }
    }
  }

  return subpaths.map(subpath => ({
    closed: subpath.closed,
    bends: subpath.bends || !isCollinear(subpath.points),
  }));
}

/**
 * Whether points all lie on one straight line.
 *
 * @param points - The points, in any order
 * @returns True for fewer than three distinct points, too
 */
function isCollinear(points: readonly PathVertex[]): boolean {
  if (points.length === 0) {
    return true;
  }
  const [first] = points;
  const far = points.find(point =>
    Math.hypot(point.x - first.x, point.y - first.y) > COLLINEAR_TOLERANCE);
  if (far === undefined) {
    return true;
  }
  const dx = far.x - first.x;
  const dy = far.y - first.y;
  const length = Math.hypot(dx, dy);
  return points.every(point =>
    Math.abs(dx * (point.y - first.y) - dy * (point.x - first.x)) / length <= COLLINEAR_TOLERANCE);
}

/**
 * See {@link Svg.outlineOf}.
 * @param element - The shape
 * @returns Its vertices and whether it closes, or null
 */
function outlineOf(element: Element): ShapeOutline | null {
  const tag = element.tagName.toLowerCase();
  if (tag === 'use') {
    const href = element.getAttribute('href') ?? element.getAttribute('xlink:href') ?? '';
    const shape = href.startsWith('#') ? element.ownerDocument.getElementById(href.slice(1)) : null;
    const outline = shape === null || shape.tagName.toLowerCase() === 'use' ? null : outlineOf(shape);
    if (outline === null) {
      return null;
    }
    const dx = Number.parseFloat(element.getAttribute(Constant.X) ?? '') || 0;
    const dy = Number.parseFloat(element.getAttribute(Constant.Y) ?? '') || 0;
    return {
      vertices: outline.vertices.map(vertex => ({ x: vertex.x + dx, y: vertex.y + dy })),
      closed: outline.closed,
    };
  }
  if (tag === 'path') {
    const d = element.getAttribute(Constant.D) ?? '';
    return { vertices: pathVertices(d), closed: /z/i.test(d) };
  }
  if (tag === Constant.POLYLINE || tag === 'polygon') {
    const numbers = (element.getAttribute(Constant.POINTS) ?? '').match(SVG_PATH_NUMBER_REGEX) ?? [];
    const vertices: PathVertex[] = [];
    for (let i = 0; i + 1 < numbers.length; i += 2) {
      vertices.push({ x: Number(numbers[i]), y: Number(numbers[i + 1]) });
    }
    return { vertices, closed: tag === 'polygon' };
  }
  return null;
}

/**
 * See {@link Svg.crossingsAt}.
 * @param outline - The outline
 * @param x - Where the vertical line is
 * @returns The y of every crossing
 */
function crossingsAt(outline: ShapeOutline, x: number): number[] {
  const { vertices, closed } = outline;
  const crossings: number[] = [];
  const segments = closed ? vertices.length : vertices.length - 1;
  for (let i = 0; i < segments; i++) {
    const from = vertices[i];
    const to = vertices[(i + 1) % vertices.length];
    if (x < Math.min(from.x, to.x) - CROSSING_TOLERANCE || x > Math.max(from.x, to.x) + CROSSING_TOLERANCE) {
      continue;
    }
    if (Math.abs(to.x - from.x) <= CROSSING_TOLERANCE) {
      crossings.push(from.y, to.y);
    } else if (Math.abs(x - from.x) <= CROSSING_TOLERANCE) {
      crossings.push(from.y);
    } else if (Math.abs(x - to.x) <= CROSSING_TOLERANCE) {
      crossings.push(to.y);
    } else {
      crossings.push(from.y + ((x - from.x) / (to.x - from.x)) * (to.y - from.y));
    }
  }
  return crossings;
}

/**
 * See {@link Svg.columnsAlong}.
 * @param outline - The outline
 * @param keys - Each point's x
 * @returns The x each point is drawn at
 */
function columnsAlong(outline: ShapeOutline, keys: readonly (number | string)[]): number[] {
  const xs = outline.vertices.map(vertex => vertex.x).sort((a, b) => a - b);
  const distinct = xs.filter((x, i) => i === 0 || x - xs[i - 1] > COLUMN_TOLERANCE);
  if (distinct.length === keys.length) {
    return distinct;
  }
  const placed = placeByKeptVertices(distinct, keys);
  if (placed !== null) {
    return placed;
  }
  if (keys.length > 0) {
    warnNotOnePerPoint(distinct.length, keys.length);
  }
  return [];
}

/**
 * How far a vertex an outline kept may stand from where a point is placed and
 * still be taken for that point's, in the outline's units: over the rounding
 * a renderer writes coordinates with, Plotly's two decimals among them, and
 * far under the gap between two points a reader could tell apart.
 */
const KEPT_VERTEX_TOLERANCE = 0.05;

/**
 * Where each point is drawn along an outline that kept fewer vertices than it
 * has points: spread over the outline's extent by the points' own x, as a
 * linear axis draws them, or evenly, as a category axis does -- whichever
 * puts a point at every vertex the outline kept.
 *
 * @param columns - The outline's distinct x, in order
 * @param keys - Each point's x, in the order the points are drawn
 * @returns The x of each point, or null when the outline kept more vertices
 *   than points, kept none between its ends, or kept one at neither placing
 */
function placeByKeptVertices(columns: readonly number[], keys: readonly (number | string)[]): number[] | null {
  if (columns.length < 3 || columns.length >= keys.length) {
    return null;
  }
  const min = columns[0];
  const span = columns[columns.length - 1] - min;
  const placings = [keys.map((_, i) => min + (i / (keys.length - 1)) * span)];
  const first = keys[0];
  const last = keys[keys.length - 1];
  if (typeof first === 'number' && typeof last === 'number' && first !== last
    && keys.every(key => typeof key === 'number' && Number.isFinite(key))) {
    placings.unshift(keys.map(key => min + ((Number(key) - first) / (last - first)) * span));
  }
  return placings.find(places => columns.every(column =>
    places.some(place => Math.abs(place - column) <= KEPT_VERTEX_TOLERANCE))) ?? null;
}

/** The shapes, as `columns:points`, {@link warnNotOnePerPoint} has told of. */
const toldOf = new Set<string>();

/**
 * Tells a producer, once per shape of outline, that a band or a ridge is
 * outlined whole at every point, because its outline has not one vertex per
 * point to say where each is drawn. Once: the trace is built again each time
 * the chart takes focus, and a second chart of the same shape is drawn the
 * same way.
 *
 * @param columns - How many distinct x the outline has
 * @param points - How many points it was to mark
 */
function warnNotOnePerPoint(columns: number, points: number): void {
  const key = `${columns}:${points}`;
  if (toldOf.has(key)) {
    return;
  }
  toldOf.add(key);
  console.warn(
    `[MAIDR] An outline drawn at ${columns} distinct x positions is to mark ${points} points, so where `
    + 'each is drawn cannot be read from it, and it is outlined whole at every point. '
    + 'Draw the outline with a vertex at each point to mark them one by one.',
  );
}

/** The element MAIDR wraps every chart it reads in. */
const CHART_ARTICLE_SELECTOR = 'article[id^="maidr-article-"]';

/**
 * Roots in document order, leaving out any one another of them holds, so that
 * the matches of each, one root after another, are in document order too.
 *
 * @param roots - Where a chart is drawn
 * @returns The outermost roots, in document order
 */
function inDocumentOrder(roots: readonly QueryRoot[]): QueryRoot[] {
  const distinct = Array.from(new Set(roots));
  if (distinct.length === 1) {
    return distinct;
  }
  return distinct
    .filter(root => !distinct.some(other => other !== root && other.contains(root)))
    .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
}

/**
 * The chart an element is drawn in: the article MAIDR wraps it in, or, for
 * the layers Plotly draws over a chart outside that article, the graph div
 * holding one.
 *
 * @param element - Any element on the page
 * @returns The chart's outermost element, or null when it is in none
 */
function chartOf(element: Element): Element | null {
  const article = element.closest(CHART_ARTICLE_SELECTOR);
  if (article !== null) {
    return article;
  }
  const graph = element.closest('.js-plotly-plot');
  return graph?.querySelector(CHART_ARTICLE_SELECTOR) ? graph : null;
}

/**
 * Whether an element belongs to a chart other than the one drawn in `roots`.
 *
 * @param element - A match found outside `roots`
 * @param roots - Where the chart being built is drawn
 * @returns True when the element is inside another chart
 */
function insideAnotherChart(element: Element, roots: readonly QueryRoot[]): boolean {
  const chart = chartOf(element);
  return chart !== null && !roots.some(root => chart.contains(root));
}

/** Selectors already reported as resolved outside their chart. */
const resolvedOutside = new Set<string>();

/**
 * Tells a producer, once per selector, that a selector matched nothing in its
 * chart and was answered from the rest of the page.
 *
 * @param query - The selector
 */
function warnResolvedOutside(query: string): void {
  if (resolvedOutside.has(query)) {
    return;
  }
  resolvedOutside.add(query);
  console.warn(
    `[MAIDR] Selector "${query}" matches nothing inside its chart, so the elements it `
    + 'matches elsewhere on the page were used. Name elements inside the chart. '
    + `See ${SELECTOR_CONTRACT_URL} for how selectors are resolved.`,
  );
}
