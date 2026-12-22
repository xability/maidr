/**
 * D3 binder for heatmaps.
 *
 * Extracts data from D3.js-rendered heatmap SVG elements and generates
 * the MAIDR JSON schema for accessible heatmap interaction.
 */

import type { AxisConfig, HeatmapData, MaidrLayer } from '../../../type/grammar';
import type { D3PanelScope } from '../selectors';
import type { D3BinderResult, D3BuiltLayer, D3HeatmapConfig } from '../types';
import { TraceType } from '../../../type/grammar';
import { withHeatmapClusters } from '../../shared/heatmapClusters';
import { asDateAxis, isInstant } from '../dates';
import { scopeSelector, stampOrderedSelectors } from '../selectors';
import { buildAxes, buildNoDatumError, buildNoElementsError, finalizeSingleChart, generateId, inferAccessor, queryD3Elements, resolveAccessor } from '../util';

/**
 * Binds a D3.js heatmap to MAIDR, generating the accessible data representation.
 *
 * Extracts cell data from D3-bound SVG elements (`<rect>`) organized in a grid
 * and produces a complete {@link Maidr} data structure. The cells are grouped
 * by their x and y category values to form the 2D points grid.
 *
 * @remarks
 * **Timing — call after D3 has rendered.** This function reads each matched
 * element's D3-bound `__data__`: the x/y category pair and cell value bound
 * to each heatmap cell. Calling it before `.data().join()` has run (or
 * before the SVG is mounted) throws "No elements found for selector …" or
 * "Property '…' not found on datum".
 *
 * Typical call sites:
 * - **Vanilla JS:** right after your `selectAll(...).data(...).join(...)` chain.
 * - **React:** inside `useEffect`, never during render. Prefer
 *   {@link MaidrD3} / {@link useD3Adapter} from `maidr/react`, which
 *   handle the post-render timing for you.
 * - **Async data:** inside the `.then(...)` of your fetch, after drawing.
 *
 * @see {@link MaidrD3}
 * @see {@link useD3Adapter}
 *
 * @remarks
 * **The rows are read top-first and the columns left-first, as drawn.** The
 * schema orders a heatmap's rows top-first and its columns left-first. Without
 * {@link D3HeatmapConfig.yOrder} and {@link D3HeatmapConfig.xOrder} the binder
 * reads that order off the cells where the page has laid them out, and
 * otherwise -- an SVG not yet attached, cells it cannot tell apart by
 * position, or cells a transition is still moving, the last two with a
 * console warning -- takes the order they appear in the DOM, the order your
 * `.data().join()` ran in. That need not be the order your scales draw: a band
 * scale whose range runs `[height, 0]` draws its first row at the bottom, and
 * read in join order the chart is upside down, the cursor entering at the top
 * row and <kbd>Up</kbd> walking down it (#978, #1013). `yOrder` and `xOrder`
 * still win where given: pass `yScale.domain()` and `xScale.domain()`,
 * reversing either for a band scale that runs the other way.
 *
 * @param svg - The SVG element containing the D3 heatmap.
 * @param config - Configuration specifying the selector and data accessors.
 * @remarks
 * **A grid the join does not fill is read, not refused.** A tidy array with no
 * row for one label pair simply draws no rect there, and the schema spells
 * that cell `null` rather than `0` -- a value the chart never drew (#1191).
 * Its slot in the selector grid is a hole too, so every drawn cell's selector
 * stays aligned with the value it names.
 *
 * @returns A {@link D3BinderResult} with the MAIDR data and generated layer.
 *
 * @example
 * ```ts
 * const result = bindD3Heatmap(svgElement, {
 *   selector: 'rect.cell',
 *   title: 'Correlation Matrix',
 *   axes: { x: 'Variable', y: 'Variable', fill: 'Correlation' },
 *   x: 'xVar',
 *   y: 'yVar',
 *   value: 'correlation',
 * });
 * ```
 */
export function bindD3Heatmap(svg: Element, config: D3HeatmapConfig): D3BinderResult {
  return finalizeSingleChart(svg, config, buildHeatmapLayer(svg, config));
}

/**
 * Pure extraction core for heatmaps. See {@link buildBarLayer} for the
 * single-chart vs multi-panel contract.
 *
 * @internal
 */
/** The attribute each cell is stamped with, so a selector names one cell. */
const CELL_ATTRIBUTE = 'data-maidr-heatmap-cell';

/**
 * The row labels in the order the chart draws them, top first.
 *
 * @param appearance - The categories in the order they appear in the DOM
 * @param declared - What the caller said the drawn order is, if anything
 * @returns The declared order when it names every one, else `appearance`
 */
function orderedCategories(appearance: string[], declared?: string[]): string[] {
  if (!declared) {
    return appearance;
  }

  const present = new Set(appearance);
  const taken = new Set<string>();
  const ordered: string[] = [];
  for (const row of declared) {
    // Repeats are dropped as well as unknowns, so the length check below
    // really does mean "names every category exactly once". Taking the first
    // mention and counting alone would let `['a', 'a']` past for a grid of
    // `a` and `b`, emitting one twice and losing the other outright.
    if (present.has(row) && !taken.has(row)) {
      taken.add(row);
      ordered.push(row);
    }
  }

  // Naming categories the chart does not draw is ordinary -- a scale's domain
  // outlives a filter -- so the extras are dropped. Naming *fewer* than it
  // draws is not a description of this grid, and honouring it would lose one
  // the reader can see, so appearance order is kept instead.
  return ordered.length === appearance.length ? ordered : appearance;
}

/**
 * How far apart, in CSS pixels, two places on an axis have to be to be two
 * places, and how far one label's cells may stray from each other and still
 * stand in one row or column.
 */
const PLACE_TOLERANCE = 0.5;

/**
 * The labels of one axis in the order the page draws them: top first for
 * rows, left first for columns.
 *
 * Each label is placed at the centre of its cells' laid-out boxes. The order
 * is declined, and appearance order kept, when the page cannot say:
 *
 * - no cell has a box, as in an SVG not attached to a laid-out page -- the
 *   ordinary case before rendering, declined without a word;
 * - some cells have a box and others none, as when cells grow from nothing
 *   in a transition;
 * - a label's cells are not all at one place on the axis, as when cells are
 *   bound while a staggered transition is moving them -- half-way, a row's
 *   cells are spread up the page and their mean can sit on the wrong side of
 *   another row's;
 * - two labels sit at one place, which is not a grid an order can be read
 *   off, and is where every cell of a transition from one point starts.
 *
 * Only the first case is silent: in the others the page is drawn, the binder
 * cannot tell how, and the rows or columns may be read in another order than
 * the reader sees, so it says so.
 *
 * @param cells - The cells, each with its label on this axis and its element
 * @param labelOf - The cell's label on this axis
 * @param axis - Which axis: rows are placed by `y`, columns by `x`
 * @param selector - The caller's cell selector, for the warning
 * @returns The labels in drawn order, or null when the drawing cannot say
 */
function drawnOrder<T extends { element: Element }>(
  cells: readonly T[],
  labelOf: (cell: T) => string,
  axis: 'x' | 'y',
  selector: string,
): string[] | null {
  const places = new Map<string, { min: number; max: number }>();
  let unboxed = 0;
  for (const cell of cells) {
    const box = cell.element.getBoundingClientRect();
    if (!(box.width > 0) || !(box.height > 0)) {
      unboxed++;
      continue;
    }
    const centre = axis === 'y' ? box.y + box.height / 2 : box.x + box.width / 2;
    const place = places.get(labelOf(cell));
    places.set(labelOf(cell), place
      ? { min: Math.min(place.min, centre), max: Math.max(place.max, centre) }
      : { min: centre, max: centre });
  }
  if (unboxed === cells.length) {
    return null;
  }

  const which = axis === 'y' ? 'rows' : 'columns';
  const declare = axis === 'y' ? 'yOrder' : 'xOrder';
  const decline = (why: string): null => {
    console.warn(
      `[maidr/d3] Heatmap cells matched by "${selector}": ${why}, so the ${which} `
      + `are read in the order the cells were joined, which may not be the order `
      + `they are drawn in. Bind once the cells are in place (after any `
      + `transition ends), or pass \`${declare}\`.`,
    );
    return null;
  };
  if (unboxed > 0) {
    return decline(`${unboxed} of the ${cells.length} cells are not laid out`);
  }
  for (const [label, place] of places) {
    if (place.max - place.min > PLACE_TOLERANCE) {
      return decline(`the cells of "${label}" are not drawn in one line`);
    }
  }
  const placed = [...places]
    .map(([label, place]) => ({ label, at: (place.min + place.max) / 2 }))
    .sort((a, b) => a.at - b.at);
  for (let i = 1; i < placed.length; i++) {
    if (placed[i].at - placed[i - 1].at < PLACE_TOLERANCE) {
      return decline(`"${placed[i - 1].label}" and "${placed[i].label}" are drawn at one place`);
    }
  }
  return placed.map(entry => entry.label);
}

/**
 * The order one axis is read in: the declared one where it names every
 * label, else the drawn one where the page says, else appearance order.
 *
 * The drawing is only read when no usable order is declared, so a chart that
 * declares one is never warned about how it is drawn.
 *
 * @param appearance - The labels in the order the cells were joined
 * @param declared - The caller's `yOrder` or `xOrder`, as labels
 * @param drawn - Reads the drawn order; see {@link drawnOrder}
 * @returns The labels, in the order they are read
 */
function axisOrder(
  appearance: string[],
  declared: string[] | undefined,
  drawn: () => string[] | null,
): string[] {
  const ordered = orderedCategories(appearance, declared);
  // `orderedCategories` hands `appearance` itself back when nothing is
  // declared or the declared order leaves a label out.
  return ordered !== appearance ? ordered : drawn() ?? appearance;
}

/**
 * How one axis's values are written as the labels a heatmap names its cells
 * by.
 *
 * A grid over days is drawn on a band scale of `Date`s, and `String` of one is
 * its `toString()`: "Mon Jan 15 2024 00:00:00 GMT-0600 (Central Standard
 * Time)". Where every value on the axis is a `Date`, each is written as its
 * ISO instant instead, which a date format on the axis reads as the day, and
 * the time of day, it is drawn at. So are epoch milliseconds on an axis the
 * chart declares a date format for: written as digits, a date format could
 * not read them.
 *
 * @param values - What the axis's accessor returned for each cell
 * @param axis - The axis as the chart declared it
 * @returns Whether the axis holds dates, and how to write a value of it
 */
function labelsOf(values: unknown[], axis: AxisConfig | undefined): { dated: boolean; label: (value: unknown) => string } {
  if (values.length > 0 && values.every(isInstant)) {
    return { dated: true, label: value => (isInstant(value) ? value.toISOString() : String(value)) };
  }
  const declaredDates = axis?.format?.type === 'date';
  if (declaredDates && values.length > 0 && values.every(isEpoch)) {
    return { dated: false, label: value => (isEpoch(value) ? new Date(value).toISOString() : String(value)) };
  }
  return { dated: false, label: value => String(value) };
}

/** Whether a value is a number of milliseconds a `Date` can hold. */
function isEpoch(value: unknown): value is number {
  return typeof value === 'number' && !Number.isNaN(new Date(value).getTime());
}

export function buildHeatmapLayer(root: Element, config: D3HeatmapConfig, panel?: D3PanelScope): D3BuiltLayer {
  const {
    title,
    axes,
    format,
    selector,
    yOrder,
    xOrder,
  } = config;

  const elements = queryD3Elements(root, selector);
  if (elements.length === 0) {
    throw buildNoElementsError(root, selector, 'heatmap cell');
  }

  // Infer accessors from the first datum's keys when the user did not specify.
  const firstDatum = elements[0].datum;
  const xAccessor = inferAccessor<string>(
    config,
    'x',
    'x',
    ['xLabel', 'xVar', 'category', 'col', 'column'],
    firstDatum,
  );
  const yAccessor = inferAccessor<string>(
    config,
    'y',
    'y',
    ['yLabel', 'yVar', 'group', 'row'],
    firstDatum,
  );
  const valueAccessor = inferAccessor<number>(
    config,
    'value',
    'value',
    ['count', 'amount', 'v', 'z', 'correlation'],
    firstDatum,
  );

  // Extract raw cell data
  const read = elements.map(({ element, datum, index }) => {
    if (datum === undefined || datum === null) {
      throw buildNoDatumError(selector, index);
    }
    return {
      x: resolveAccessor<unknown>(datum, xAccessor, index),
      y: resolveAccessor<unknown>(datum, yAccessor, index),
      value: resolveAccessor<number>(datum, valueAccessor, index),
      element,
    };
  });
  const declared = buildAxes(axes, format);
  const columns = labelsOf(read.map(cell => cell.x), declared?.x);
  const rows = labelsOf(read.map(cell => cell.y), declared?.y);
  const cells: { x: string; y: string; value: number; element: Element }[] = read.map(cell => ({
    ...cell,
    x: columns.label(cell.x),
    y: rows.label(cell.y),
  }));

  // Build unique x and y labels (preserving order of appearance)
  const appearanceX: string[] = [];
  const appearanceY: string[] = [];
  const seenX = new Set<string>();
  const seenY = new Set<string>();

  for (const cell of cells) {
    if (!seenX.has(cell.x)) {
      seenX.add(cell.x);
      appearanceX.push(cell.x);
    }
    if (!seenY.has(cell.y)) {
      seenY.add(cell.y);
      appearanceY.push(cell.y);
    }
  }

  // `HeatmapData` runs top-first and left-first, and appearance order is the
  // order the join happened to run in -- which for a band scale whose range
  // runs up the page is bottom-first, and for anything else is nobody's order
  // in particular. There is no scale to consult here, so the caller can say
  // (rows since #978, columns since #1013); where it does not, the cells are
  // where the scales put them. Measured in Chromium on d3 7.9, a band scale
  // with range `[height, 0]` and no `yOrder` started the reader on the top
  // row with ArrowUp moving down, and a reversed x range made ArrowRight move
  // left.
  // A declared order is usually the band scale's domain, so on an axis of
  // dates it names them as the cells do.
  const yLabels = axisOrder(
    appearanceY,
    yOrder?.map(rows.label),
    () => drawnOrder(cells, cell => cell.y, 'y', selector),
  );
  const xLabels = axisOrder(
    appearanceX,
    xOrder?.map(columns.label),
    () => drawnOrder(cells, cell => cell.x, 'x', selector),
  );

  // Build the 2D points grid using nested Maps to avoid key collisions
  const cellMap = new Map<string, Map<string, number>>();
  for (const cell of cells) {
    let row = cellMap.get(cell.y);
    if (!row) {
      row = new Map();
      cellMap.set(cell.y, row);
    }
    row.set(cell.x, cell.value);
  }

  // A grid is a rectangle and a join need not fill it: a tidy array with no
  // row for one label pair simply draws no rect there. `HeatmapData.points`
  // spells that cell `null` -- not `0`, which is a value the chart never drew
  // (#1191) -- so the gap is emitted rather than aborting the whole bind.
  const points: (number | null)[][] = [];
  for (const yLabel of yLabels) {
    const row: (number | null)[] = [];
    const rowMap = cellMap.get(yLabel);
    for (const xLabel of xLabels) {
      const value = rowMap?.get(xLabel);
      row.push(value === undefined ? null : value);
    }
    points.push(row);
  }

  const data: HeatmapData = withHeatmapClusters({
    x: xLabels,
    y: yLabels,
    points,
  }, config);

  // One selector per cell, keyed to a stamp rather than to the DOM's own
  // order. A single selector resolves in DOM order, which ties the highlight
  // back to the join the row order was just taken off -- so reordering the
  // rows alone would announce one cell and outline another. The model indexes
  // `selectors[r][c]` by its *own* row, which is the reverse of the payload's
  // (it turns the rows over on construction), so the grid is laid out that way
  // here (#978).
  const byCell = new Map<string, Element>();
  for (const cell of cells) {
    byCell.set(`${cell.y}\u0000${cell.x}`, cell.element);
  }
  // A cell the join drew no mark for keeps its slot as `null`, which the grid
  // explicitly permits. Dropping it instead would shift every later cell's
  // selector one place left of the value it names.
  const ordered: (Element | null)[] = [];
  for (let r = 0; r < yLabels.length; r++) {
    const yLabel = yLabels[yLabels.length - 1 - r];
    for (const xLabel of xLabels) {
      ordered.push(byCell.get(`${yLabel}\u0000${xLabel}`) ?? null);
    }
  }
  const drawn = ordered.filter((element): element is Element => element !== null);
  const flat = drawn.length === cells.length
    ? stampOrderedSelectors(root, selector, CELL_ATTRIBUTE, drawn, panel)
    : null;
  let stamped = 0;
  const grid = flat === null
    ? null
    : ordered.map(element => element === null ? null : flat[stamped++]);
  const selectors = grid === null
    ? scopeSelector(root, selector, panel)
    : yLabels.map((_, r) => grid.slice(r * xLabels.length, (r + 1) * xLabels.length));

  const layer: MaidrLayer = {
    id: generateId(),
    type: TraceType.HEATMAP,
    title,
    selectors,
    axes: columns.dated || rows.dated
      ? {
          ...declared,
          ...(columns.dated ? { x: asDateAxis(declared?.x) } : {}),
          ...(rows.dated ? { y: asDateAxis(declared?.y) } : {}),
        }
      : declared,
    data,
    // Only meaningful for the fallback, where one selector still has to be
    // flattened: D3 joins rects row-major, while the model otherwise assumes
    // the column-major convention matplotlib's path elements use.
    ...(flat === null ? { domMapping: { order: 'row' as const } } : {}),
  };

  return { layer };
}
