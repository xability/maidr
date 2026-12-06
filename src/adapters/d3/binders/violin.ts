/**
 * D3 binder for violin plots.
 *
 * A violin is two layers over one set of marks, which is why it is a binder of
 * its own rather than an option on another: the KDE curve a reader walks along,
 * and the five-number summary the box overlay draws. `VIOLIN_KDE` and
 * `VIOLIN_BOX` are both in the grammar and neither had a d3 binder (#1068).
 */

import type { BoxPoint, BoxSelector, MaidrLayer, ViolinKdePoint } from '../../../type/grammar';
import type { D3PanelScope } from '../selectors';
import type { D3BinderResult, D3BuiltLayer, D3ViolinConfig, DataAccessor } from '../types';
import { Orientation, TraceType } from '../../../type/grammar';
import { selectorPrefix } from '../selectors';
import { buildAxes, buildNoDatumError, buildNoElementsError, finalizeChart, generateId, inferAccessor, queryD3Elements, resolveAccessorOptional } from '../util';
import { boxLinePart } from './box';
import { stampSeriesSelectors } from './line';
import { violinEdges } from './violinOutline';

/**
 * Binds a D3.js violin plot to MAIDR, generating the accessible data
 * representation.
 *
 * A violin is `d3.area()` over the KDE bins, mirrored about each category's
 * centre, so `selector` matches one `<path>` per category with that category's
 * bin array bound to it — exactly the shape {@link bindD3Line} reads off a line
 * path. Point `boxSelector` at the box overlay's groups, when the chart draws
 * one, and the summary is read from them the way {@link bindD3Box} reads a box.
 *
 * @remarks
 * **The KDE is never used to derive the summary.** Quartiles can be computed
 * off a density curve, and doing so would announce numbers that are not the
 * data's: a KDE is smoothed, so its quartiles belong to the bandwidth rather
 * than to the observations, and a reader told "Q1 is 4.2" cannot tell that it
 * was inferred. A violin drawn without a summary is read as its curves alone.
 *
 * **Timing — call after D3 has rendered**, as with every binder here: the
 * bound `__data__` is what is read, so calling before `.data().join()` throws
 * "No elements found for selector …".
 *
 * @param svg - The SVG element containing the D3 violin plot.
 * @param config - Configuration specifying selectors and data accessors.
 * @returns A {@link D3BinderResult} whose `layer` is the KDE and whose `layers`
 *          carries the box summary too, when the chart states one.
 *
 * @example
 * ```ts
 * bindD3Violin(svgElement, {
 *   selector: 'path.violin',
 *   boxSelector: 'g.box',
 *   title: 'Distribution by Species',
 *   axes: { x: 'Species', y: 'Sepal length' },
 *   fill: 'species',
 *   value: 'v',
 *   density: 'estimate',
 * });
 * ```
 */
export function bindD3Violin(svg: Element, config: D3ViolinConfig): D3BinderResult {
  const built: D3BuiltLayer[] = [buildViolinKdeLayer(svg, config)];
  const box = buildViolinBoxLayer(svg, config);
  if (box) {
    built.push(box);
  }
  return finalizeChart(svg, config, built);
}

/**
 * The KDE half: one curve per category, each sample carrying its density.
 *
 * @param root   - The element to query within.
 * @param config - The binder config.
 * @param panel  - The panel scope, on a multi-panel bind.
 * @returns The built layer.
 * @throws When the selector matches nothing, or a violin carries no datum.
 */
function buildViolinKdeLayer(
  root: Element,
  config: D3ViolinConfig,
  panel?: D3PanelScope,
): D3BuiltLayer {
  const { title, axes, format, selector, orientation = Orientation.VERTICAL } = config;

  const violins = queryD3Elements(root, selector);
  if (violins.length === 0) {
    throw buildNoElementsError(root, selector, 'violin path');
  }

  // The datum bound to a violin is either the bin array itself -- which is what
  // `.data(groups.map(g => g.bins))` leaves -- or an object wrapping it
  // alongside the category name. Sampling the first one decides which, and the
  // sample for the per-bin accessors is a bin either way.
  const first = violins[0].datum;
  const kdeAccessor = inferAccessor<unknown[]>(
    config,
    'kde',
    'kde',
    ['density', 'samples', 'bins', 'values'],
    Array.isArray(first) ? undefined : first,
  );
  const sampleBins = binsOf(first, kdeAccessor, 0);
  const sampleBin = sampleBins?.[0];

  const fillAccessor = inferAccessor<string>(
    config,
    'fill',
    'fill',
    ['group', 'series', 'category', 'z', 'label', 'name'],
    Array.isArray(first) ? sampleBin : first,
  );
  const valueAccessor = inferAccessor<number>(
    config,
    'value',
    'value',
    ['v', 'y', 'x'],
    sampleBin,
  );
  const densityAccessor = inferAccessor<number>(
    config,
    'density',
    'density',
    ['estimate', 'd', 'count'],
    sampleBin,
  );

  const data: ViolinKdePoint[][] = [];
  const curvePaths: (Element | null)[] = [];
  // Violins whose outline could not be read off their path.
  let unread = 0;

  for (const { element, datum, index } of violins) {
    if (datum === undefined || datum === null) {
      throw buildNoDatumError(selector, index);
    }
    const bins = binsOf(datum, kdeAccessor, index);
    if (!bins || bins.length === 0) {
      continue;
    }

    // A violin bound its bin array directly has no room for the category name,
    // so the bins carry it; one bound an object usually names it there.
    const label = resolveAccessorOptional<string>(
      Array.isArray(datum) ? bins[0] : datum,
      fillAccessor,
      index,
    ) ?? `Violin ${index + 1}`;

    // Each sample at both edges of the violin, where the path says where they
    // are drawn: the trace outlines a sample only at the coordinates it is
    // sent, and folds the two points of one reading into one stop.
    const edges = violinEdges(element, bins.length, orientation);
    if (edges === null) {
      unread++;
    }
    data.push(bins.flatMap((bin, binIndex) => {
      const point: ViolinKdePoint = {
        x: label,
        y: Number(resolveAccessorOptional<number>(bin, valueAccessor, binIndex) ?? Number.NaN),
        density: Number(resolveAccessorOptional<number>(bin, densityAccessor, binIndex) ?? Number.NaN),
      };
      return edges === null
        ? [point]
        : edges[binIndex].map(edge => ({ ...point, svg_x: edge.x, svg_y: edge.y }));
    }));
    curvePaths.push(element);
  }

  if (data.length === 0) {
    throw buildNoElementsError(root, selector, 'violin path with KDE samples');
  }
  if (unread > 0) {
    console.warn(
      `[maidr/d3] ${unread} of the ${data.length} violins matched by "${selector}" `
      + 'are announced but not outlined: the outline is read off a path `d3.area()` '
      + 'draws through every KDE sample, one vertex per sample on each edge, with no '
      + '`transform` of its own. A curve that passes through its points (linear, '
      + 'Catmull-Rom, monotone, natural) is read; basis and step curves are not.',
    );
  }

  const layer: MaidrLayer = {
    id: generateId(),
    type: TraceType.VIOLIN_KDE,
    title,
    orientation,
    // One selector per curve, the way a multi-series line is stamped: the trace
    // walks a row at a time, so a single shared selector would resolve every
    // curve for every row.
    selectors: stampSeriesSelectors(root, selector, curvePaths, data.length, panel),
    axes: buildAxes(axes, format),
    data,
  };

  return { layer, legend: data.map(curve => String(curve[0]?.x ?? '')) };
}

/**
 * The box half, when the chart draws one and states a summary.
 *
 * Returns `null` rather than throwing on every way it can be absent — no
 * `boxSelector`, no groups matching it, no quantiles on their data — because a
 * violin without a summary is a chart this adapter can still read, not one it
 * failed on.
 *
 * @param root   - The element to query within.
 * @param config - The binder config.
 * @param panel  - The panel scope, on a multi-panel bind.
 * @returns The built layer, or `null` when there is no summary to read.
 */
function buildViolinBoxLayer(
  root: Element,
  config: D3ViolinConfig,
  panel?: D3PanelScope,
): D3BuiltLayer | null {
  const {
    title,
    axes,
    format,
    boxSelector,
    boxRectSelector = 'rect',
    orientation = Orientation.VERTICAL,
  } = config;
  if (!boxSelector) {
    return null;
  }

  const groups = queryD3Elements(root, boxSelector);
  if (groups.length === 0) {
    return null;
  }

  const sample = groups[0].datum;
  const fillAccessor = inferAccessor<string>(
    config,
    'fill',
    'fill',
    ['group', 'series', 'category', 'z', 'label', 'name'],
    sample,
  );
  const quantiles = {
    min: inferAccessor<number>(config, 'min', 'min', ['whiskerLow', 'lower'], sample),
    q1: inferAccessor<number>(config, 'q1', 'q1', ['lowerQuartile'], sample),
    q2: inferAccessor<number>(config, 'q2', 'q2', ['median'], sample),
    q3: inferAccessor<number>(config, 'q3', 'q3', ['upperQuartile'], sample),
    max: inferAccessor<number>(config, 'max', 'max', ['whiskerHigh', 'upper'], sample),
  };
  const lowerOutliers = inferAccessor<number[]>(config, 'lowerOutliers', 'lowerOutliers', ['lowOutliers'], sample);
  const upperOutliers = inferAccessor<number[]>(config, 'upperOutliers', 'upperOutliers', ['highOutliers'], sample);

  const data: BoxPoint[] = [];
  const boxes: Element[] = [];

  for (const { element, datum, index } of groups) {
    if (datum === undefined || datum === null) {
      continue;
    }
    const five = readQuantiles(datum, quantiles, index);
    if (!five) {
      continue;
    }
    data.push({
      z: resolveAccessorOptional<string>(datum, fillAccessor, index) ?? `Violin ${index + 1}`,
      lowerOutliers: resolveAccessorOptional<number[]>(datum, lowerOutliers, index) ?? [],
      ...five,
      upperOutliers: resolveAccessorOptional<number[]>(datum, upperOutliers, index) ?? [],
    });
    boxes.push(element);
  }

  // All of them or none: `BoxTrace` pairs its selectors with its points by
  // index, so a summary read for some categories and not others would put every
  // later box's highlight on the wrong category.
  if (data.length === 0 || data.length !== groups.length) {
    return null;
  }

  const layer: MaidrLayer = {
    id: generateId(),
    type: TraceType.VIOLIN_BOX,
    title,
    orientation,
    selectors: boxSelectors(root, boxes, boxRectSelector, orientation, panel),
    axes: buildAxes(axes, format),
    data,
  };

  return { layer };
}

/** The five-number summary on a datum, or `null` when it does not state one. */
function readQuantiles(
  datum: unknown,
  accessors: Record<'min' | 'q1' | 'q2' | 'q3' | 'max', DataAccessor<number>>,
  index: number,
): { min: number; q1: number; q2: number; q3: number; max: number } | null {
  const read = (key: 'min' | 'q1' | 'q2' | 'q3' | 'max'): number | undefined => {
    const value = resolveAccessorOptional<number>(datum, accessors[key], index);
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  };

  const min = read('min');
  const q1 = read('q1');
  const q2 = read('q2');
  const q3 = read('q3');
  const max = read('max');
  if (min === undefined || q1 === undefined || q2 === undefined
    || q3 === undefined || max === undefined) {
    return null;
  }
  return { min, q1, q2, q3, max };
}

/**
 * The KDE bins on a violin's datum, whichever way they were bound.
 *
 * @param datum    - The violin's `__data__`.
 * @param accessor - The configured or inferred bins accessor.
 * @param index    - The violin's index, for accessors that take one.
 * @returns The bins, or `null` when the datum holds none.
 */
function binsOf(datum: unknown, accessor: DataAccessor<unknown[]>, index: number): unknown[] | null {
  if (Array.isArray(datum)) {
    return datum;
  }
  const bins = resolveAccessorOptional<unknown[]>(datum, accessor, index);
  return Array.isArray(bins) ? bins : null;
}

/** The attribute a box group's parts are stamped with. */
const PART_ATTRIBUTE = 'data-maidr-box-part';

/**
 * One {@link BoxSelector} per box, naming the parts each group draws.
 *
 * `ViolinBoxTrace` reads a box the way `BoxTrace` does: an object per box
 * whose keys name the element outlined at each stop. A bare selector string
 * per box has none of those keys, so every stop resolved nothing -- measured
 * in Chromium, a violin overlay of a rect and a median line outlined nothing
 * at the minimum, 25%, 50%, 75% or maximum.
 *
 * Each group is read in one of two shapes:
 *
 * - **A box**: the element `rect` matches is the body, `iq`, whose edges are
 *   the 25% and 75%; its `<line>` children are the median and the whiskers,
 *   told apart as {@link boxLinePart} tells a box plot's.
 * - **Quartile lines and no box**, as seaborn's `inner="quart"` draws them:
 *   three `<line>` children across the violin are the 25%, the median and
 *   the 75%, in the order they run up the value axis, named `q1`, `q2` and
 *   `q3`.
 *
 * A stop the group draws nothing for gets an empty selector, announced with
 * no outline.
 *
 * @param root        - The element the selectors are scoped to.
 * @param boxes       - The box groups, in payload order.
 * @param rect        - Selector for the IQR rect within a group.
 * @param orientation - Which way the violins stand.
 * @param panel       - The panel scope, on a multi-panel bind.
 * @returns One selector per box.
 */
function boxSelectors(
  root: Element,
  boxes: Element[],
  rect: string,
  orientation: Orientation,
  panel?: D3PanelScope,
): BoxSelector[] {
  const prefix = selectorPrefix(root, panel);
  const isHorizontal = orientation === Orientation.HORIZONTAL;
  return boxes.map((element, index) => {
    element.removeAttribute('data-maidr-violin-box');
    element.setAttribute('data-maidr-violin-box', String(index));
    const base = `${prefix} [data-maidr-violin-box="${index}"]`;
    const part = (name: string): string => `${base} [${PART_ATTRIBUTE}="${name}"]`;
    const lines = Array.from(element.children).filter(child => child.localName === 'line');
    lines.forEach(line => line.removeAttribute(PART_ATTRIBUTE));

    const body = element.querySelector(rect);
    if (body) {
      body.removeAttribute(PART_ATTRIBUTE);
      body.setAttribute(PART_ATTRIBUTE, 'iq');
      const bounds = {
        x: Number(body.getAttribute('x') ?? 0),
        y: Number(body.getAttribute('y') ?? 0),
        width: Number(body.getAttribute('width') ?? 0),
        height: Number(body.getAttribute('height') ?? 0),
      };
      const named = new Set<string>();
      for (const line of lines) {
        const name = boxLinePart(line, bounds, isHorizontal);
        line.setAttribute(PART_ATTRIBUTE, name);
        named.add(name);
      }
      return {
        lowerOutliers: [],
        min: named.has('lower-whisker') ? part('lower-whisker') : '',
        iq: part('iq'),
        q2: named.has('q2') ? part('q2') : '',
        max: named.has('upper-whisker') ? part('upper-whisker') : '',
        upperOutliers: [],
      };
    }

    const quartiles = quartileLines(lines, isHorizontal);
    if (!quartiles) {
      return { lowerOutliers: [], min: '', iq: '', q2: '', max: '', upperOutliers: [] };
    }
    quartiles.forEach((line, k) => line.setAttribute(PART_ATTRIBUTE, ['q1', 'q2', 'q3'][k]));
    return {
      lowerOutliers: [],
      min: '',
      iq: '',
      q1: part('q1'),
      q2: part('q2'),
      q3: part('q3'),
      max: '',
      upperOutliers: [],
    };
  });
}

/**
 * A group's three quartile lines, lowest value first.
 *
 * Each crosses the violin -- horizontal on an upright one, vertical on one on
 * its side -- and they are ordered up the value axis: from the bottom of the
 * page, or from the left.
 *
 * @param lines        - The group's `<line>` children.
 * @param isHorizontal - Whether the violins lie on their side.
 * @returns The 25%, 50% and 75% lines, or null when the group is not three
 *          lines across
 */
function quartileLines(lines: Element[], isHorizontal: boolean): Element[] | null {
  const read = (line: Element, key: string): number => Number(line.getAttribute(key) ?? 0);
  const across = lines.filter((line) => {
    const dx = Math.abs(read(line, 'x2') - read(line, 'x1'));
    const dy = Math.abs(read(line, 'y2') - read(line, 'y1'));
    return isHorizontal ? dy > dx : dx > dy;
  });
  if (across.length !== 3 || across.length !== lines.length) {
    return null;
  }
  const along = (line: Element): number => isHorizontal
    ? (read(line, 'x1') + read(line, 'x2')) / 2
    // SVG y grows downward, so the lowest value is the largest y.
    : -(read(line, 'y1') + read(line, 'y2')) / 2;
  return [...across].sort((a, b) => along(a) - along(b));
}
