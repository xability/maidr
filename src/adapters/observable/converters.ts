/**
 * Converts a rendered Observable Plot chart into MAIDR's schema.
 *
 * The adapter reads the drawn chart rather than the options that produced it,
 * because in the setting it was written for — an `{ojs}` cell in a Quarto
 * document — the options are not reachable. What is reachable is the `<svg>`
 * Plot inserted and the `scale` function it hung off that node, and between
 * them they carry everything a layer needs: an element's geometry says where
 * it was drawn, and running that back through the scale says what it means.
 *
 * ## What is recovered, and how exactly
 *
 * Inverting a pixel is exact to within float noise, which {@link cleanNumber}
 * removes, so a bar drawn for `3.14159` is announced as `3.14159`. Three things
 * are less exact than that, and none of them is presented as though it were:
 *
 * - **Marks whose value lives in a colour.** A `cell`, a `contour` or a shaded
 *   region keeps its number only in an 8-bit fill, so what comes back is the
 *   roundest number that is drawn in exactly that colour: {@link colorReader}
 *   gives the detail. A scale made of steps names its class instead. Where one
 *   colour covers too much of the scale to name a number, the mark is skipped
 *   unless its own text or title states the value.
 * - **Lines drawn with a non-interpolating curve.** `curveBasis` and its like
 *   draw through control points that are not data points. `curves.ts` works the
 *   samples back from them, which Plot's datum indices on the path check.
 * - **Every line and area, a little.** Their vertices are read back out of the
 *   path's `d` attribute, where the serializer already rounded each
 *   coordinate, so the value is rounded to the precision that quantum buys and
 *   no finer. On an ordinary chart it comes back exact.
 *
 * @packageDocumentation
 */

import type { PercentileBandPlan, ResolvedBandEdges } from '@adapters/shared/percentileBandOption';
import type {
  AxisConfig,
  BarPoint,
  BoxPoint,
  BoxSelector,
  ErrorBarPoint,
  HistogramPoint,
  LinePoint,
  Maidr,
  MaidrLayer,
  MaidrSubplot,
  ScatterPoint,
  SegmentedPoint,
  SmoothPoint,
  StepDirection,
  TreemapPoint,
} from '@type/grammar';
import type { ConversionContext, ConvertedMark } from './context';
import type { ParsedPath } from './geometry';
import type { LaneInterval } from './intervals';
import type { BoxComposite, MarkFacet, TreeComposite } from './introspect';
import type { MarkDatum, ObservablePlotOptions, PlotScale, PlotScales } from './types';
import {
  percentileBandPoints,
  readPercentileBandOptions,
  warnUnreadBand,
  warnUnreadMedian,
} from '@adapters/shared/percentileBandOption';
import { ensureContainerId, nextId } from '@adapters/shared/selectorUtil';
import { Orientation, TraceType } from '@type/grammar';
import { withLogScale } from '../shared/logScale';
import { toCategoryShares, toSegmentedShares } from '../shared/normalize';
import { readTimesOfDay } from '../shared/timeOfDay';
import { colorReader, numbersIn } from './color';
import { axisConfig, LONE_CATEGORY } from './context';
import {
  attributeNumber,
  datumIndices,
  dotCentre,
  firstSubpathEnds,
  imageCentre,
  isPath,
  markName,
  parsePathVertices,
  pathValue,
  readPathData,
  readPathGeometry,
  strokeOrFill,
  tickCentre,
  translateOf,
} from './geometry';
import { convertHeatmap } from './heatmap';
import {
  buildGantt,
  buildIntervalLayer,
  candleComposites,
  convertCandles,
  convertFloatingBars,
  convertRuleIntervals,
  holdsSeparateBars,
  settleIntervals,
} from './intervals';
import {
  boxComposites,
  drawsAxis,
  findMarkGroups,
  readAxisLabel,
  readColorLabel,
  readTitles,
  resolveSvg,
  splitFacets,
  TREE_PATH_SEPARATOR,
  treeComposite,
} from './introspect';
import { convertContour, convertGeo, isMap, mapPlace, placeAxes } from './maps';
import { convertNetwork, joinLinks, spotsOf } from './network';
import { convertRaster } from './raster';
import { convertLoneAxisDots, convertPositionLines } from './rug';
import {
  asKey,
  bandIntervals,
  cleanNumber,
  cleanToGeometry,
  deriveScale,
  insetFreeIntervals,
  isContinuous,
  isDiscrete,
  isTemporal,
  readScales,
  snapTime,
  toNumber,
  valueAtColor,
  valueAtPixel,
} from './scales';
import { orderElements, stampLayer, stampSeries } from './selectors';
import { convertHull, meshLinks, voronoiCentres } from './voronoi';

/** Prefix for generated element ids and the log prefix for adapter warnings. */
const PREFIX = 'maidr-observable';

/**
 * The step Plot writes a path coordinate at — three decimals, measured across
 * every mark this adapter reads.
 */
const PATH_QUANTUM = 0.001;

/**
 * Builds a MAIDR schema from a rendered Observable Plot chart.
 *
 * @param element - The element `Plot.plot()` returned, or any element of it.
 * @param options - Overrides for what the DOM cannot say.
 * @returns The schema, or `null` when no mark could be converted.
 */
export function observablePlotToMaidr(
  element: Element,
  options: ObservablePlotOptions = {},
): Maidr | null {
  const svg = resolveSvg(element);
  if (!svg)
    return null;

  const scales = resolveScales(element, svg);
  const containerId = ensureContainerId(svg, PREFIX);
  const titles = readTitles(element);
  // `ariaLabel` is what an author names a chart by when they draw no title.
  const title = options.title ?? titles.title ?? (svg.getAttribute('aria-label')?.trim() || undefined);

  const context: ConversionContext = {
    scales,
    containerId,
    axes: {
      x: options.axes?.x ?? readAxisLabel(svg, 'x'),
      y: options.axes?.y ?? readAxisLabel(svg, 'y'),
      z: options.axes?.z,
    },
    markTypes: options.markTypes ?? {},
    temporal: { x: isTemporal(scales.x), y: isTemporal(scales.y) },
    unread: { x: !scales.x && drawsAxis(svg, 'x'), y: !scales.y && drawsAxis(svg, 'y') },
    layerCount: 0,
    pointNames: new Map<Element, string>(),
    colorLabel: scales.color?.label || readColorLabel(element),
    fans: readPercentileBandOptions(options.percentileBands, 'Observable Plot'),
  };

  const cells = collectFacetCells(svg, context);
  if (cells.length === 0)
    return null;

  const subplots = arrangeSubplots(cells);
  if (subplots.length === 0)
    return null;

  const figureAxes = figureLevelAxes(svg, options, scales);

  return {
    id: options.id ?? nextId(PREFIX),
    ...(title ? { title } : {}),
    ...(options.subtitle ?? titles.subtitle ? { subtitle: options.subtitle ?? titles.subtitle } : {}),
    ...(options.caption ?? titles.caption ? { caption: options.caption ?? titles.caption } : {}),
    ...(figureAxes ? { axes: figureAxes } : {}),
    // The axes were formatted from the scales, before any point was read.
    subplots: readTimesOfDay(subplots),
  };
}

/**
 * Reads the plot's scales, falling back to the rendered axis ticks.
 *
 * The fallback matters for a plot the adapter did not see rendered — one
 * parsed from saved HTML, or moved with `innerHTML` — where Plot's `scale`
 * function is gone but every tick it drew is still there.
 *
 * @param element - Any element of the plot.
 * @param svg     - The plot's `<svg>`.
 * @returns The scales, with `x` and `y` filled in where possible.
 */
function resolveScales(element: Element, svg: Element): PlotScales {
  const scales = readScales(element);
  if (!scales.x)
    scales.x = deriveScale(svg, 'x');
  if (!scales.y)
    scales.y = deriveScale(svg, 'y');
  if (scales.projection || (!scales.x && !scales.y && drawsMap(svg))) {
    const [width, height] = [attributeNumber(svg, 'width'), attributeNumber(svg, 'height')];
    // Its own functions stay on the projection Plot gave.
    scales.projection = {
      invert: scales.projection?.invert?.bind(scales.projection),
      ...(width && height ? { size: { width, height } } : {}),
    };
  }
  return scales;
}

/**
 * Whether a plot without scales is drawn through a projection.
 *
 * Plot before 0.6.17 does not say so. It draws regions or a field, or a dot at a place of
 * its own in both directions, without a scale only on a map.
 *
 * @param svg - The plot's `<svg>`.
 * @returns True for a map.
 */
function drawsMap(svg: Element): boolean {
  return findMarkGroups(svg).some(({ label, group }) => {
    if (['geo', 'raster', 'contour', 'density'].includes(label))
      return true;
    const places = splitFacets(group).flatMap(({ elements }) => elements.flatMap(element => dotCentre(element) ?? []));
    return ['dot', 'text', 'vector'].includes(label)
      && new Set(places.map(({ x }) => x)).size > 1
      && new Set(places.map(({ y }) => y)).size > 1;
  });
}

/** One facet cell of the plot, with the layers drawn inside it. */
interface FacetCell {
  /** Row index within the `fy` domain, or 0 when the plot is not faceted. */
  row: number;
  /** Column index within the `fx` domain, or 0 when the plot is not faceted. */
  column: number;
  /** The facet's `fx` / `fy` values, announced as the subplot's title. */
  label?: string;
  layers: MaidrLayer[];
  /** Series names seen in the cell, in first-drawn order. */
  legend: string[];
}

/**
 * Converts every mark of the plot, grouped by the facet it was drawn in.
 *
 * @param svg     - The plot's `<svg>`.
 * @param context - The conversion context.
 * @returns One entry per facet that produced at least one layer.
 */
function collectFacetCells(svg: Element, context: ConversionContext): FacetCell[] {
  const cells = new Map<string, FacetCell>();
  const marks = new Map<string, ConvertedMark[]>();
  const groups = findMarkGroups(svg);
  // A box plot is four marks that only mean anything together. They are read as
  // one layer here and skipped in the loop below, where the interquartile box
  // would otherwise be announced as an ordinary bar whose value is a height
  // nobody plotted.
  const composites = boxComposites(groups);
  const claimed = new Set(composites.flatMap(({ bar, rule, tick, dot }) =>
    dot === undefined ? [bar, rule, tick] : [bar, rule, tick, dot]));

  // A `text` mark sitting on another mark labels it rather than being a
  // series of its own. Its names move onto the mark it labels and its group
  // is skipped below, where it would otherwise be read as a second scatter
  // at the same coordinates (#1106).
  const overlays = labelOverlays(groups);
  for (const index of overlays.claimed)
    claimed.add(index);
  for (const [element, name] of overlays.names)
    context.pointNames.set(element, name);

  // A tree is three marks that only mean anything together, and it is found
  // after the labels have moved onto the dots, because the paths it is read
  // from arrive that way. Its groups are skipped below, where the dots would
  // be announced as a scatter of the coordinates the layout algorithm chose
  // and the links would produce no layer at all (#1168).
  const tree = treeComposite(groups);
  if (tree) {
    claimed.add(tree.link).add(tree.dot);
    for (const index of tree.texts)
      claimed.add(index);
  }

  const place = (facet: MarkFacet, converted: ConvertedMark): void => {
    const position = facetPosition(facet, context.scales);
    const key = `${position.row}:${position.column}`;
    const cell = cells.get(key) ?? {
      ...position,
      layers: [],
      legend: [],
    };
    cells.set(key, cell);
    marks.set(key, [...(marks.get(key) ?? []), converted]);
  };

  for (const composite of composites) {
    for (const { facet, converted } of convertBoxComposite(composite, groups, context))
      place(facet, converted);
  }

  // A fan chart is a line and the areas around it, which only the caller can
  // say belong together; its marks are read as one layer and skipped below,
  // where each band would otherwise be passed over as an interval (#1092).
  for (const fan of planFans(groups, claimed, context)) {
    claimed.add(fan.median);
    for (const band of fan.bands)
      claimed.add(band.index);
    for (const { facet, converted } of convertFan(fan, groups, context))
      place(facet, converted);
  }

  // A candlestick chart is two rules, a wick and a body, which apart are read
  // as two unrelated sets of intervals.
  for (const composite of candleComposites(groups, claimed)) {
    const candles = convertCandles(composite, groups, context);
    if (candles.length === 0)
      continue;
    claimed.add(composite.wick).add(composite.body);
    for (const { facet, converted } of candles)
      place(facet, converted);
  }

  if (tree) {
    for (const { facet, converted } of convertTreeComposite(tree, groups, context))
      place(facet, converted);
  }

  for (const [index, { label, group }] of groups.entries()) {
    if (claimed.has(index))
      continue;
    for (const facet of splitFacets(group)) {
      for (const converted of [convertMark(label, facet, context) ?? []].flat())
        place(facet, converted);
    }
  }

  // What an interval belongs to is known once every mark around it is read.
  for (const [key, cell] of cells) {
    for (const converted of settleIntervals(marks.get(key) ?? [])) {
      cell.layers.push(converted.layer);
      for (const name of converted.legend) {
        if (!cell.legend.includes(name))
          cell.legend.push(name);
      }
    }
  }
  return Array.from(cells.values());
}

/**
 * Locates a facet within the `fx` / `fy` grid.
 *
 * Plot draws each facet in a group translated by the distance between that
 * facet's band and the first one, so adding the offset back to the start of
 * the inner scale's range gives a pixel inside the facet's band.
 *
 * @param facet  - The facet, as returned by `splitFacets`.
 * @param scales - The plot's scales.
 * @returns The facet's row, column, and label.
 */
function facetPosition(
  facet: MarkFacet,
  scales: PlotScales,
): { row: number; column: number; label?: string } {
  const column = facetIndex(scales.fx, scales.x, facet.offsetX);
  const row = facetIndex(scales.fy, scales.y, facet.offsetY);
  const parts = [
    column ? column.value : undefined,
    row ? row.value : undefined,
  ].filter((part): part is string | number => part !== undefined);

  return {
    row: row?.index ?? 0,
    column: column?.index ?? 0,
    ...(parts.length > 0 ? { label: parts.map(String).join(', ') } : {}),
  };
}

/**
 * Matches one facet offset to its band in the facet scale.
 *
 * @param facetScale - The `fx` or `fy` scale, when the plot is faceted.
 * @param innerScale - The corresponding `x` or `y` scale, whose range start is
 *                     the origin the offset is measured from.
 * @param offset     - The facet group's translate along that axis.
 * @returns The band's index and value, or `null` when there is no facet scale.
 */
function facetIndex(
  facetScale: PlotScale | undefined,
  innerScale: PlotScale | undefined,
  offset: number,
): { index: number; value: string | number } | null {
  if (!facetScale || !isDiscrete(facetScale))
    return null;

  const origin = toNumber(innerScale?.range?.[0]) ?? 0;
  const intervals = bandIntervals(facetScale);
  if (intervals.length === 0)
    return null;

  const pixel = offset + origin;
  const match = intervals.find(interval => pixel >= interval.start && pixel <= interval.end)
    ?? intervals.reduce((best, current) =>
      Math.abs(current.start - pixel) < Math.abs(best.start - pixel) ? current : best);

  return { index: intervals.indexOf(match), value: match.value };
}

/**
 * Lays facet cells out as MAIDR's row-major subplot grid.
 *
 * @param cells - The converted facet cells.
 * @returns The subplot grid, rows outermost.
 */
function arrangeSubplots(cells: FacetCell[]): MaidrSubplot[][] {
  const rowCount = Math.max(...cells.map(cell => cell.row)) + 1;
  const columnCount = Math.max(...cells.map(cell => cell.column)) + 1;

  const grid: MaidrSubplot[][] = [];
  for (let row = 0; row < rowCount; row++) {
    const rowSubplots: MaidrSubplot[] = [];
    for (let column = 0; column < columnCount; column++) {
      const cell = cells.find(one => one.row === row && one.column === column);
      // A facet grid can have empty cells — a combination with no data draws
      // nothing. MAIDR reads a subplot with no layers as an empty panel, which
      // is exactly what was drawn, so the hole is preserved rather than
      // collapsed (which would misalign every panel after it).
      rowSubplots.push({
        ...(cell && cell.legend.length > 1 ? { legend: cell.legend } : {}),
        layers: cell?.layers ?? [],
      });
    }
    grid.push(rowSubplots);
  }

  // Faceted plots name their panels so a reader arriving at one is told which
  // facet they are in rather than "Subplot 2 of 3: this is a bar plot" — which
  // is the whole content of the split, and what a legend gives a sighted
  // reader for free. The name goes on the layer's `title`, which is where
  // `focusedSubplotTitle` (src/model/plot.ts) reads a panel's name from.
  // An unfaceted plot has exactly one cell and nothing to name.
  if (grid.length === 1 && grid[0].length === 1)
    return grid;

  for (const cell of cells) {
    const layers = grid[cell.row]?.[cell.column]?.layers;
    if (!layers || !cell.label)
      continue;
    for (const layer of layers)
      layer.title ??= cell.label;
  }
  return grid;
}

/**
 * Figure-wide axis labels, which a faceted plot shares across its panels.
 *
 * @param svg     - The plot's `<svg>`.
 * @param options - The caller's overrides.
 * @param scales  - The plot's scales, used to tell a faceted plot from a plain one.
 * @returns The labels, or `undefined` when the plot is not faceted.
 */
function figureLevelAxes(
  svg: Element,
  options: ObservablePlotOptions,
  scales: PlotScales,
): { x?: Pick<AxisConfig, 'label'>; y?: Pick<AxisConfig, 'label'> } | undefined {
  if (!scales.fx && !scales.fy)
    return undefined;
  const x = options.axes?.x ?? readAxisLabel(svg, 'x');
  const y = options.axes?.y ?? readAxisLabel(svg, 'y');
  if (!x && !y)
    return undefined;
  return {
    ...(x ? { x: { label: x } } : {}),
    ...(y ? { y: { label: y } } : {}),
  };
}

/**
 * Converts one mark, in one facet, into a layer -- or into one per series,
 * where the series share positions and only their colours tell them apart.
 *
 * @param label   - The mark's Plot `aria-label`, which names its kind.
 * @param facet   - The mark's elements within one facet.
 * @param context - The conversion context.
 * @returns The layer, or `null` when the mark is not one the adapter reads.
 */
function convertMark(
  label: string,
  facet: MarkFacet,
  context: ConversionContext,
): ConvertedMark | ConvertedMark[] | null {
  if (facet.elements.length === 0)
    return null;

  switch (label) {
    case 'bar':
      return convertBar(facet, context);
    case 'rect':
      return convertRect(facet, context);
    case 'dot':
      // A hexbin arrives labelled `dot` like any other, and its hexagons are
      // the same paths a `symbol: 'hexagon'` scatter draws. What sets it apart
      // is that every centre stands on one lattice; the author can also say so
      // through `markTypes`, as for a binned rect that is a histogram.
      return (context.markTypes.dot ?? (isHexLattice(facet.elements) ? TraceType.HEXBIN : undefined)) === TraceType.HEXBIN
        ? convertHexbin(facet, context)
        : convertLoneAxisDots(facet, context) ?? convertDot(facet, context, dotCentre, true);
    // A tick is a dot drawn as a stroke rather than a symbol -- one mark per
    // observation either way, and the same reading once its centre is found
    // (#1069).
    case 'tick':
      return barOrientation(context.scales)
        ? convertDot(facet, context, tickCentre)
        : convertPositionLines(facet, context);
    case 'line':
      return convertLine(facet, context, TraceType.LINE);
    case 'area':
      return convertLine(facet, context, TraceType.AREA);
    // The one mark Plot names after what it means rather than after what it
    // draws, which is what makes it readable without a heuristic (#1081).
    case 'linear-regression':
      return convertRegression(facet, context);
    // A waffle is a bar chart drawn as a count of cells, and the count is in
    // the markup exactly rather than approximated from a colour (#1093).
    case 'waffle':
      return convertWaffle(facet, context);
    // A link is a segment between two points, which is a span along one axis
    // when both of its ends share the other — and an arrow is the same segment
    // with a head on it (#1094).
    case 'link':
    case 'arrow':
      return convertLink(facet, context, label === 'arrow');
    // `Plot.spike` and `Plot.vector` share this label: a magnitude, a direction
    // or both, standing at a position (#1098).
    case 'vector':
      return convertVector(facet, context);
    // The same span a `link` draws, drawn as a `<line>` instead — which is how
    // Plot writes a high-low chart, a gantt and a range plot (#1100).
    case 'rule':
      return convertRule(facet, context);
    // A `text` mark that labels another one never arrives -- `labelOverlays`
    // claims it and gives its names away. What is left is a `Plot.text` that
    // stands alone, which is how a labelled scatter is drawn: a position per
    // point and a name at it, both exact in the markup (#1106).
    case 'text':
      return convertText(facet, context);
    // A picture standing at a point is a dot drawn as an image.
    case 'image':
      return convertDot(facet, context, imageCentre);
    case 'cell':
      return convertHeatmap(facet, context);
    case 'geo':
      return convertGeo(facet, context);
    case 'contour':
    case 'density':
      return convertContour(facet, context);
    case 'raster':
      return convertRaster(facet, context);
    case 'voronoi':
      return convertVoronoi(facet, context);
    case 'hull':
      return convertHull(facet, context);
    case 'delaunay link':
      return convertNetwork(facet, context, false);
    case 'delaunay mesh':
      return joinLinks(meshLinks(facet), facet, context, false);
    default:
      return null;
  }
}

/** A declared fan chart, resolved to its mark groups. */
interface PlotFan {
  plan: PercentileBandPlan;
  /** The median's `line` group. */
  median: number;
  /** The bands' `area` groups that could be read, outermost first. */
  bands: { series: string; lower: number; upper: number; index: number }[];
}

/**
 * The one mark group of a kind carrying a class, when exactly one does.
 *
 * @param groups - The plot's mark groups
 * @param label - The mark's kind, as Plot labels its group
 * @param name - The `className` the author gave the mark
 * @returns The group's index, `undefined` for none and `null` for several
 */
function groupNamed(
  groups: readonly { label: string; group: Element }[],
  label: string,
  name: string,
): number | undefined | null {
  const found = groups
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => entry.label === label && entry.group.classList.contains(name));
  if (found.length === 0)
    return undefined;
  return found.length === 1 ? found[0].index : null;
}

/**
 * Resolves each declared fan chart to its mark groups.
 *
 * The median has to be one `line` mark and each band one `area` mark, each
 * named by the `className` Plot stamps on its group. A band naming nothing,
 * or a mark another reading has claimed, is reported and left out; a fan
 * whose median cannot be read is reported and its marks are read as before.
 *
 * @param groups - The plot's mark groups
 * @param claimed - Groups another reading has already taken
 * @param context - The conversion context
 * @returns The fans that can be read
 */
function planFans(
  groups: readonly { label: string; group: Element }[],
  claimed: ReadonlySet<number>,
  context: ConversionContext,
): PlotFan[] {
  const used = new Set<number>(claimed);
  const fans: PlotFan[] = [];
  const why = (found: number | null | undefined, kind: string): string =>
    found === undefined
      ? `no ${kind} mark of this plot carries as its className`
      : found === null ? `more than one ${kind} mark carries as its className` : 'another reading already takes';
  for (const plan of context.fans) {
    const median = groupNamed(groups, 'line', plan.median);
    if (median === undefined || median === null || used.has(median)) {
      warnUnreadMedian('Observable Plot', plan, why(median, 'line'));
      continue;
    }
    used.add(median);
    const bands: PlotFan['bands'] = [];
    for (const band of plan.bands) {
      const index = groupNamed(groups, 'area', band.series);
      if (index === undefined || index === null || used.has(index)) {
        warnUnreadBand('Observable Plot', plan, band.series, why(index, 'area'));
        continue;
      }
      used.add(index);
      bands.push({ series: band.series, lower: band.lower, upper: band.upper, index });
    }
    fans.push({ plan, median, bands });
  }
  return fans;
}

/**
 * The one path a mark drew in a facet, when it drew exactly one.
 *
 * A mark split by `z`, `stroke` or `fill` draws a path per series, and which
 * of a median's series a band surrounds is nothing the drawing says.
 *
 * @param facet - The mark's elements in one facet
 * @returns The path, or null
 */
function onlyPath(facet: MarkFacet | undefined): Element | null {
  const paths = facet?.elements.filter(element => element.tagName.toLowerCase() === 'path') ?? [];
  return paths.length === 1 ? paths[0] : null;
}

/**
 * Reads one declared fan chart, facet by facet, as `percentile_band` layers.
 *
 * The median is read back out of its line's path and each band's two edges
 * out of its area's outline -- the top edge and the floor walked back --
 * through the plot's scales, and matched to the median by x. A band that drew
 * no single closed outline in a facet is a gap there. The layer is outlined
 * as a fan is: each band's path, outermost first, then the median's.
 *
 * @param fan - The fan chart
 * @param groups - The plot's mark groups
 * @param context - The conversion context
 * @returns One layer per facet the median drew in
 */
function convertFan(
  fan: PlotFan,
  groups: readonly { label: string; group: Element }[],
  context: ConversionContext,
): { facet: MarkFacet; converted: ConvertedMark }[] {
  const { scales } = context;
  const bandFacets = fan.bands.map(band => splitFacets(groups[band.index].group));
  const results: { facet: MarkFacet; converted: ConvertedMark }[] = [];

  splitFacets(groups[fan.median].group).forEach((facet, f) => {
    const medianPath = onlyPath(facet);
    const line = medianPath ? parsePathVertices(medianPath, false) : null;
    if (!medianPath || !line) {
      warnUnreadMedian('Observable Plot', fan.plan, 'did not draw a single unbroken path');
      return;
    }
    const medians = line.vertices.map(vertex => ({
      x: pathValue(scales.x, vertex.x, line.pixelError),
      value: toNumber(pathValue(scales.y, vertex.y, line.pixelError)),
    })).filter((point): point is { x: string | number; value: number | null } => point.x !== null);

    const paths: Element[] = [];
    const bands: ResolvedBandEdges[] = [];
    fan.bands.forEach((band, b) => {
      const path = onlyPath(bandFacets[b][f]);
      const area = path ? parsePathVertices(path, true) : null;
      if (!path || !area?.lower) {
        warnUnreadBand('Observable Plot', fan.plan, band.series, 'did not draw a single closed outline');
        return;
      }
      const edges = new Map<string, readonly [number | null, number | null]>();
      area.vertices.forEach((vertex, i) => {
        const x = pathValue(scales.x, vertex.x, area.pixelError);
        const floor = area.lower?.[i];
        const top = toNumber(pathValue(scales.y, vertex.y, area.pixelError));
        const bottom = floor ? toNumber(pathValue(scales.y, floor.y, area.pixelError)) : null;
        if (x === null || edges.has(String(x)))
          return;
        edges.set(String(x), top === null || bottom === null
          ? [null, null]
          : [Math.min(top, bottom), Math.max(top, bottom)]);
      });
      paths.push(path);
      bands.push({ lower: band.lower, upper: band.upper, edgesAt: position => edges.get(String(medians[position].x)) });
    });

    const token = `L${context.layerCount++}`;
    const title = fan.plan.title;
    results.push({
      facet,
      converted: {
        legend: [],
        layer: {
          id: token,
          type: TraceType.PERCENTILE_BAND,
          ...(title ? { title } : {}),
          ...(fan.plan.name ? { name: fan.plan.name } : {}),
          selectors: stampSeries([...paths, medianPath].map(path => [path]), context.containerId, token),
          axes: axisConfig(context),
          data: percentileBandPoints(medians, bands),
        },
      },
    });
  });
  return results;
}

/**
 * How far apart two parts of one category may sit and still be paired.
 *
 * Plot offsets a stroked mark by half a pixel so it lands on the pixel grid,
 * and it does that to the medians and whiskers but not to the boxes — so the
 * parts of one category sit at 192 and 192.5 rather than at one shared centre.
 * Requiring them to agree exactly would decline every box plot Plot draws.
 */
const PART_TOLERANCE = 1;

/**
 * One facet's box plot, and the facet it was drawn in.
 */
interface ConvertedBox {
  facet: MarkFacet;
  converted: ConvertedMark;
}

/**
 * Reads a box plot's four marks as one `box` layer, facet by facet.
 *
 * {@link boxComposites} has already established that these groups are a box
 * plot — the medians lie inside the boxes, the whiskers run along them, and
 * Plot drew the medians the way `boxY` draws them. What is left is pairing them
 * up category by category, which the detection does not do: it asks whether
 * each box has some median crossing it, and a reading needs to know which one.
 *
 * A facet is matched across the four groups by its offset rather than by its
 * index. Plot emits a facet's `dot` group only where that facet has outliers,
 * so the nth dot facet is not the nth box facet whenever an earlier facet had
 * none.
 *
 * @param composite - The groups this box plot is drawn with.
 * @param groups    - The plot's mark groups, in draw order.
 * @param context   - The conversion context.
 * @returns One entry per facet that could be read; empty when none could.
 */
/** What a tree's one axis is called, there being no second one. */
const TREE_NODE_AXIS = 'Node';

/**
 * Reads a `Plot.tree` or `Plot.cluster` as the hierarchy it draws.
 *
 * {@link treeComposite} has already established that these groups are a tree:
 * every node carries a `<title>` holding its full path from the root, and
 * every parent in those paths is itself a node. What is left is to turn each
 * path into the shape MAIDR addresses a hierarchy by — the node's name, and
 * its ancestors root first with itself excluded.
 *
 * The nodes come from the `dot` mark rather than from the text marks, for two
 * reasons. Plot splits the labels across two marks — leaf and internal — so
 * their document order is not the tree's, while the dots are one element per
 * node in one group; and the dots are what a reader's highlight can point at.
 * The paths reach them through `pointNames`, which {@link labelOverlays} has
 * already filled in by pairing each label to the mark it sits on (#1106) —
 * the same pairing that made this chart read as a labelled scatter before.
 *
 * No node carries a `y`. A tree layout sizes nothing by value and Plot draws
 * every dot alike, so there is no magnitude to announce and the layer names no
 * value axis — the reading `TreemapTrace` takes for a tree that declares none
 * (#1153), and the one an `organization` series, a `treegraph` and an
 * `OrgChart` all get.
 *
 * @param composite - The tree's groups, as indices into the plot's groups.
 * @param groups    - The plot's mark groups, in draw order.
 * @param context   - The conversion context.
 * @returns One entry per facet the tree was drawn in.
 */
function convertTreeComposite(
  composite: TreeComposite,
  groups: readonly { label: string; group: Element }[],
  context: ConversionContext,
): { facet: MarkFacet; converted: ConvertedMark }[] {
  const converted: { facet: MarkFacet; converted: ConvertedMark }[] = [];

  for (const facet of splitFacets(groups[composite.dot].group)) {
    const data: TreemapPoint[] = [];
    const elements: Element[] = [];

    for (const element of facet.elements) {
      // The node's own title, ahead of any label paired onto it. Plot titles
      // every tree dot with its full path, so the exact answer is on the mark
      // being read; the pairing is a fallback for a tree drawn without one.
      // It matters where two trees overlap -- sharing a pair of scales puts
      // their roots on the same point, and the pairing then answers with the
      // other tree's name.
      const path = markName(element) ?? context.pointNames.get(element);
      if (path === null || path === undefined || !path.startsWith(TREE_PATH_SEPARATOR))
        continue;
      const segments = path.split(TREE_PATH_SEPARATOR).slice(1);
      const name = segments[segments.length - 1];
      // Plot invents a root when the data has more than one, so that its
      // layout has somewhere to start: measured on `Plot.tree(['x/1','y/2'])`
      // it draws a sixth dot titled `/` and gives it no label, because it has
      // no name to draw. It is drawing rather than data, and announcing it
      // would put an unnamed node above two the reader can name, so it is
      // dropped and the forest keeps the two roots it has.
      if (name === undefined || name === '')
        continue;
      data.push({ x: name, path: segments.slice(0, -1) });
      elements.push(element);
    }

    if (data.length === 0)
      continue;

    const token = `L${context.layerCount++}`;
    converted.push({
      facet,
      converted: {
        legend: [],
        layer: {
          id: token,
          type: TraceType.TREE,
          // One per node rather than one for the layer: a hierarchy is
          // navigated node by node, and each has its own dot to outline.
          selectors: elements.map((element, index) =>
            stampLayer([element], context.containerId, `${token}-${index}`)),
          // Only the node axis. The tree's own x and y are where the layout
          // put each node, which is what reading this as a scatter announced.
          axes: { x: { label: TREE_NODE_AXIS } },
          data,
        },
      },
    });
  }

  return converted;
}

function convertBoxComposite(
  composite: BoxComposite,
  groups: readonly { label: string; group: Element }[],
  context: ConversionContext,
): ConvertedBox[] {
  const shifted = (index: number): { facets: MarkFacet[]; shift: { x: number; y: number } } => ({
    facets: splitFacets(groups[index].group),
    // Plot centres a rule and a dot on the band by translating their whole
    // group, so the shift belongs to every element inside it.
    shift: translateOf(groups[index].group) ?? { x: 0, y: 0 },
  });

  const boxes = shifted(composite.bar);
  const whiskers = shifted(composite.rule);
  const medians = shifted(composite.tick);
  const outliers = composite.dot === undefined ? null : shifted(composite.dot);

  const converted: ConvertedBox[] = [];
  for (const facet of boxes.facets) {
    const whisker = facetAt(whiskers.facets, facet);
    const median = facetAt(medians.facets, facet);
    if (!whisker || !median)
      continue;

    const layer = readBoxLayer(context, {
      boxes: { elements: facet.elements, shift: boxes.shift },
      whiskers: { elements: whisker.elements, shift: whiskers.shift },
      medians: { elements: median.elements, shift: medians.shift },
      outliers: outliers === null
        ? { elements: [], shift: { x: 0, y: 0 } }
        : { elements: facetAt(outliers.facets, facet)?.elements ?? [], shift: outliers.shift },
    });
    if (layer)
      converted.push({ facet, converted: layer });
  }
  return converted;
}

/**
 * Finds the facet of another mark drawn in the same place as this one.
 *
 * Compared exactly, unlike the parts within a facet below. A facet's offset is
 * not a measurement of anything: Plot writes the same translation into every
 * mark's group for a given facet, so two that belong together carry the same
 * string and parse to the same number. A tolerance here would only make two
 * genuinely adjacent facets confusable.
 *
 * @param facets - The other mark's facets.
 * @param anchor - The facet to match.
 * @returns The matching facet, or `null` when the mark skipped it.
 */
function facetAt(facets: readonly MarkFacet[], anchor: MarkFacet): MarkFacet | null {
  return facets.find(facet =>
    facet.offsetX === anchor.offsetX && facet.offsetY === anchor.offsetY) ?? null;
}

/** A mark's elements together with the translation its group carries. */
interface BoxPart {
  elements: readonly Element[];
  shift: { x: number; y: number };
}

/** The four marks of one facet's box plot. */
interface BoxParts {
  boxes: BoxPart;
  whiskers: BoxPart;
  medians: BoxPart;
  outliers: BoxPart;
}

/**
 * Builds the `box` layer for one facet.
 *
 * The parts are sorted along the category axis and paired by position, which
 * makes the pairing a bijection by construction; each pair then has to agree on
 * where its category is, or these are marks that overlap without belonging to
 * each other and nothing is read.
 *
 * Every value is read off a pixel through the scale, including the outliers'.
 * Plot binds a datum *index* to an outlier rather than the observation, and the
 * source data is not the adapter's to look in, so the pixel is the only place
 * the value exists.
 *
 * @param context - The conversion context.
 * @param parts   - The facet's four marks.
 * @returns The layer, or `null` when the parts do not pair up.
 */
function readBoxLayer(context: ConversionContext, parts: BoxParts): ConvertedMark | null {
  // A box plot of one distribution has no axis for its category at all.
  const { scales: { x, y }, unread } = context;
  const orientation = barOrientation(context.scales)
    ?? (!y && !unread.y && isContinuous(x)
      ? Orientation.HORIZONTAL
      : !x && !unread.x && isContinuous(y) ? Orientation.VERTICAL : null);
  if (!orientation)
    return null;

  const vertical = orientation === Orientation.VERTICAL;
  const categoryScale = vertical ? context.scales.x : context.scales.y;
  const valueScale = vertical ? context.scales.y : context.scales.x;

  const boxes = readIntervals(parts.boxes, vertical, valueScale);
  const whiskers = readSegments(parts.whiskers, vertical, valueScale);
  const medians = readSegments(parts.medians, vertical, valueScale);
  if (!boxes || !whiskers || !medians)
    return null;
  if (boxes.length === 0 || whiskers.length !== boxes.length || medians.length !== boxes.length)
    return null;

  const spots = readSpots(parts.outliers, vertical, valueScale);
  if (!spots)
    return null;

  const token = `L${context.layerCount++}`;
  const data: BoxPoint[] = [];
  const selectors: BoxSelector[] = [];

  for (const [index, box] of boxes.entries()) {
    const whisker = whiskers[index];
    const median = medians[index];
    if (Math.abs(whisker.centre - box.centre) > PART_TOLERANCE
      || Math.abs(median.centre - box.centre) > PART_TOLERANCE) {
      return null;
    }

    const category = categoryScale ? valueAtPixel(categoryScale, box.centre) : LONE_CATEGORY;
    if (category === null)
      return null;

    const mine = spots.filter(spot => nearest(boxes, spot.centre) === index);
    // One comparison rather than two, because a `dot` here is an outlier by
    // construction: Plot draws this mark only for the observations that fall
    // outside the whiskers. Anything not below the lower end is therefore above
    // the upper one, and testing that separately would leave a third case with
    // nowhere to go for a point that cannot occur.
    const lower = mine.filter(spot => spot.value < whisker.low);
    const upper = mine.filter(spot => spot.value >= whisker.low);

    data.push({
      z: String(category),
      lowerOutliers: lower.map(spot => spot.value).sort((a, b) => a - b),
      min: whisker.low,
      q1: box.low,
      q2: median.value,
      q3: box.high,
      max: whisker.high,
      upperOutliers: upper.map(spot => spot.value).sort((a, b) => a - b),
    });

    // One line spans both whiskers, so the minimum and the maximum highlight
    // the same element. It is the element that holds them both, which is the
    // truthful answer available; `buildViolinBoxSelectors` in the plotly
    // adapter resolves the same mismatch the same way, over a path that holds
    // the whole box.
    const whiskerSelector = stampLayer(
      [whisker.element],
      context.containerId,
      `${token}-${index}-w`,
    );
    selectors.push({
      lowerOutliers: stampEach(lower, context, `${token}-${index}-lo`),
      min: whiskerSelector,
      iq: stampLayer([box.element], context.containerId, `${token}-${index}-iq`),
      q2: stampLayer([median.element], context.containerId, `${token}-${index}-q2`),
      max: whiskerSelector,
      upperOutliers: stampEach(upper, context, `${token}-${index}-hi`),
    });
  }

  return {
    legend: [],
    layer: {
      id: token,
      type: TraceType.BOX,
      orientation,
      selectors,
      axes: axisConfig(context),
      data,
    },
  };
}

/**
 * Stamps each outlier separately, in the order its values were announced.
 *
 * @param spots   - The outliers of one end of one box.
 * @param context - The conversion context.
 * @param token   - Prefix identifying this end of this box.
 * @returns One selector per outlier.
 */
function stampEach(
  spots: readonly BoxSpot[],
  context: ConversionContext,
  token: string,
): string[] {
  return [...spots]
    .sort((a, b) => a.value - b.value)
    .map((spot, index) => stampLayer([spot.element], context.containerId, `${token}${index}`));
}

/** An interquartile box: where it sits, and the two values it spans. */
interface BoxInterval {
  element: Element;
  centre: number;
  low: number;
  high: number;
}

/** A whisker or a median: where it sits, and the value or values it marks. */
interface BoxSegment {
  element: Element;
  centre: number;
  low: number;
  high: number;
  value: number;
}

/** An outlier: where it sits, and what it is worth. */
interface BoxSpot {
  element: Element;
  centre: number;
  value: number;
}

/**
 * Reads the interquartile boxes, in category order.
 *
 * `q1` and `q3` come back as the smaller and the larger of the rect's two
 * edges rather than as its top and its bottom, so a reversed value axis — which
 * draws the larger value at the smaller pixel — still reports the quartiles the
 * right way round.
 *
 * @param part     - The `bar` mark's rects.
 * @param vertical - Whether the distribution runs up the chart.
 * @param scale    - The value axis.
 * @returns The boxes, or `null` when one could not be read.
 */
function readIntervals(
  part: BoxPart,
  vertical: boolean,
  scale: PlotScale | undefined,
): BoxInterval[] | null {
  const read: BoxInterval[] = [];
  for (const element of part.elements) {
    const x = attributeNumber(element, 'x');
    const y = attributeNumber(element, 'y');
    const width = attributeNumber(element, 'width');
    const height = attributeNumber(element, 'height');
    if (x === null || y === null || width === null || height === null)
      return null;

    const near = toNumber(valueAtPixel(scale, vertical ? y : x));
    const far = toNumber(valueAtPixel(scale, vertical ? y + height : x + width));
    if (near === null || far === null)
      return null;

    read.push({
      element,
      centre: vertical ? x + width / 2 + part.shift.x : y + height / 2 + part.shift.y,
      low: Math.min(near, far),
      high: Math.max(near, far),
    });
  }
  return read.sort((a, b) => a.centre - b.centre);
}

/**
 * Reads the whiskers or the medians, in category order.
 *
 * A whisker runs along the value axis and a median across it, so one carries
 * two values and the other one; both are read the same way and the caller takes
 * the field it needs.
 *
 * @param part     - The `rule` or `tick` mark's lines.
 * @param vertical - Whether the distribution runs up the chart.
 * @param scale    - The value axis.
 * @returns The segments, or `null` when one could not be read.
 */
function readSegments(
  part: BoxPart,
  vertical: boolean,
  scale: PlotScale | undefined,
): BoxSegment[] | null {
  const read: BoxSegment[] = [];
  for (const element of part.elements) {
    const x1 = attributeNumber(element, 'x1');
    const x2 = attributeNumber(element, 'x2');
    const y1 = attributeNumber(element, 'y1');
    const y2 = attributeNumber(element, 'y2');
    if (x1 === null || x2 === null || y1 === null || y2 === null)
      return null;

    const along = vertical ? [y1, y2] : [x1, x2];
    const across = vertical ? [x1, x2] : [y1, y2];
    const first = toNumber(valueAtPixel(scale, along[0]));
    const second = toNumber(valueAtPixel(scale, along[1]));
    if (first === null || second === null)
      return null;

    read.push({
      element,
      centre: (across[0] + across[1]) / 2 + (vertical ? part.shift.x : part.shift.y),
      low: Math.min(first, second),
      high: Math.max(first, second),
      value: first,
    });
  }
  return read.sort((a, b) => a.centre - b.centre);
}

/**
 * Reads the outliers.
 *
 * @param part     - The `dot` mark's circles.
 * @param vertical - Whether the distribution runs up the chart.
 * @param scale    - The value axis.
 * @returns The outliers, or `null` when one could not be read.
 */
function readSpots(
  part: BoxPart,
  vertical: boolean,
  scale: PlotScale | undefined,
): BoxSpot[] | null {
  const read: BoxSpot[] = [];
  for (const element of part.elements) {
    const cx = attributeNumber(element, 'cx');
    const cy = attributeNumber(element, 'cy');
    if (cx === null || cy === null)
      return null;

    const value = toNumber(valueAtPixel(scale, vertical ? cy : cx));
    if (value === null)
      return null;

    read.push({
      element,
      centre: vertical ? cx + part.shift.x : cy + part.shift.y,
      value,
    });
  }
  return read;
}

/**
 * Which box a pixel on the category axis belongs to.
 *
 * @param boxes  - The boxes, in category order.
 * @param centre - The pixel.
 * @returns The index of the nearest box.
 */
function nearest(boxes: readonly BoxInterval[], centre: number): number {
  let best = 0;
  for (const [index, box] of boxes.entries()) {
    if (Math.abs(box.centre - centre) < Math.abs(boxes[best].centre - centre))
      best = index;
  }
  return best;
}

/**
 * Reads a `linearRegressionY` / `linearRegressionX` mark as a smooth curve.
 *
 * Plot gives this mark a group of its own, `aria-label="linear-regression"`,
 * which no other mark produces — so unlike a box plot, whose parts arrive as
 * ordinary `rule`, `bar` and `tick` groups (#1074), nothing here has to be
 * guessed at or declared.
 *
 * The group holds two paths per series: the confidence band, drawn with
 * `stroke="none"`, and the fitted line, drawn with `fill="none"`. They are
 * told apart by that rather than by their order, so a future Plot that draws
 * them the other way round still reads.
 *
 * The band is read where the fit has a point to carry it, which is at its two
 * ends. It is narrower between them, and a straight line has no point there.
 *
 * The fitted line has exactly two vertices, its ends. That is not a loss: a
 * straight line is completely described by them, and what a reader gets is the
 * trend's start, its finish, and the slope between.
 *
 * @param facet   - The mark's paths.
 * @param context - The conversion context.
 * @returns The layer, or `null` when no fitted line can be read.
 */
function convertRegression(
  facet: MarkFacet,
  context: ConversionContext,
): ConvertedMark | null {
  const { scales } = context;
  const data: SmoothPoint[][] = [];
  const elements: Element[][] = [];
  const legend: string[] = [];

  const bands = facet.elements.filter(element => element.getAttribute('stroke') === 'none').map(element => ({
    name: valueAtColor(scales.color, element.getAttribute('fill')),
    outline: readPathGeometry(element)?.vertices ?? [],
  }));

  for (const element of facet.elements) {
    // The band is the filled half; the fit is the stroked one. A path that is
    // neither is not one of the two this mark draws.
    if (element.tagName.toLowerCase() !== 'path' || element.getAttribute('fill') !== 'none')
      continue;

    // The geometry alone: a fit's bound datum indices are the observations it
    // was computed from, not its two vertices, so the count check
    // `parsePathVertices` applies would refuse every fit.
    const path = readPathGeometry(element);
    if (path === null)
      continue;

    const points: SmoothPoint[] = [];
    for (const vertex of path.vertices) {
      const x = toNumber(pathValue(scales.x, vertex.x, path.pixelError));
      const y = toNumber(pathValue(scales.y, vertex.y, path.pixelError));
      if (x === null || y === null)
        continue;
      // The pixels as drawn, which is what `svg_x`/`svg_y` are for: the trace
      // reports where on the page the fit runs, not only what it says.
      points.push({ x, y, svg_x: vertex.x, svg_y: vertex.y });
    }
    if (points.length === 0)
      continue;

    // The interval at each end, where the band has an edge above and below it.
    const own = valueAtColor(scales.color, element.getAttribute('stroke'));
    const band = bands.find(({ name }) => name === own);
    for (const point of points) {
      const edges = band?.outline.filter(vertex => Math.abs(vertex.x - (point.svg_x ?? Number.NaN)) < 0.01)
        .map(vertex => toNumber(pathValue(scales.y, vertex.y, PATH_QUANTUM / 2))) ?? [];
      const known = edges.filter(edge => edge !== null);
      if (known.length > 1) {
        point.yMin = Math.min(...known);
        point.yMax = Math.max(...known);
      }
    }

    // The stroke, not `strokeOrFill`: that helper prefers `fill`, and a fitted
    // line's fill is `none` by construction — which is the very thing that
    // identified it. A split mark puts the series colour on the stroke.
    const name = valueAtColor(scales.color, element.getAttribute('stroke'));
    if (name !== null && !legend.includes(String(name)))
      legend.push(String(name));
    data.push(points);
    elements.push([element]);
  }

  if (data.length === 0)
    return null;

  const token = `L${context.layerCount++}`;
  return {
    legend,
    layer: {
      id: token,
      type: TraceType.SMOOTH,
      selectors: stampSeries(elements, context.containerId, token),
      axes: axisConfig(context),
      data,
    },
  };
}

/**
 * Reads a hexbin's bins as a lattice.
 *
 * `Plot.dot(data, Plot.hexbin({ r: 'count' }, { x, y }))` draws one `<path>`
 * per bin, each a regular hexagon placed by a `transform` and sized by the `r`
 * scale. Both halves invert exactly and neither goes through a colour:
 *
 * ```
 * transform="translate(30.5, 363.731)"   the bin's centre
 * d="M0,8.607L7.454,4.303L…Z"            radius 7.454, which the r scale
 *                                        maps back to a count of 5
 * ```
 *
 * **The author declares it**, because nothing in the markup can. The marks
 * arrive in a group labelled `dot`, and Plot's own `symbol: 'hexagon'` draws
 * the identical path shape at a different radius, so a scatter of hexagons and
 * a hexbin are indistinguishable. `markTypes` is the option that already
 * exists for exactly this, and a hexbin is a single mark, so one label maps to
 * one type without widening it.
 *
 * The shape is still checked rather than trusted: a declaration that points at
 * marks which are not hexagons is declined, so a mislabelled chart is read as
 * nothing rather than as a lattice of invented counts.
 *
 * `HexbinTrace` navigates rows of bins, and a hex lattice's rows share a
 * y **pixel** exactly, so they are grouped on that rather than on the inverted
 * value — the grouping is then exact instead of tolerant.
 *
 * @param facet   - The mark's hexagons.
 * @param context - The conversion context.
 * @returns The layer, or `null` when the marks are not hexagons.
 */
function convertHexbin(facet: MarkFacet, context: ConversionContext): ConvertedMark | null {
  const { scales } = context;
  const shade = colorReader(scales.color);
  const bins: { row: number; x: number; y: number; count: number; element: Element }[] = [];

  for (const element of facet.elements) {
    if (element.tagName.toLowerCase() !== 'path')
      continue;
    const centre = translateOf(element);
    const radius = hexagonRadius(element);
    if (centre === null || radius === null)
      return null;

    const x = toNumber(valueAtPixel(scales.x, centre.x));
    const y = toNumber(valueAtPixel(scales.y, centre.y));
    // Sized by the tally or shaded by it, whichever the author asked for.
    const count = scales.r
      ? binCount(valueAtPixel(scales.r, radius), scales.r, radius)
      : shade?.(strokeOrFill(element), markName(element)) ?? null;
    if (x === null || y === null || count === null)
      return null;
    bins.push({ row: centre.y, x, y, count, element });
  }

  if (bins.length === 0)
    return null;

  // Bottom row first, since that is the direction the trace steps its row
  // index in, and left to right within each — the way the lattice reads.
  const byRow = new Map<number, typeof bins>();
  for (const bin of bins) {
    const row = byRow.get(bin.row) ?? [];
    row.push(bin);
    byRow.set(bin.row, row);
  }
  const ordered = [...byRow.entries()]
    .sort(([a], [b]) => b - a)
    .map(([, row]) => [...row].sort((a, b) => a.x - b.x));

  const token = `L${context.layerCount++}`;
  return {
    legend: [],
    layer: {
      id: token,
      type: TraceType.HEXBIN,
      // One selector per bin, in lattice order. A single selector resolves
      // through `querySelectorAll`, which answers in *document* order, and
      // Plot draws the hexagons largest-radius-first — so document order is
      // neither row order nor left-to-right within a row. `HexbinTrace` pairs
      // the flat match with the bins by position and its count check passes
      // either way, so one selector silently outlines a bin the reader is not
      // being told about. `orderElements` is not the answer here as it is for
      // the tiling marks: hexagons overlap, and re-appending them would put
      // the small bins behind the large ones.
      selectors: stampSeries(
        ordered.flat().map(bin => [bin.element]),
        context.containerId,
        token,
      ),
      axes: axisConfig(context),
      data: ordered.map(row => row.map(({ x, y, count }) => ({ x, y, count }))),
    },
  };
}

/**
 * A bin's tally, cleaned to what the drawing actually supports.
 *
 * The radius reaches the `d` attribute rounded — Plot writes three decimals —
 * and a radius scale squares it on the way back, so the recovered tally is a
 * hair off: a bin of five comes back as 5.00059 from a drawn 7.454 where the
 * true radius was 7.45356.
 *
 * `HexbinPoint.count` is documented as "how many points fell in it", so a
 * whole number is what the field means, and rounding to one is reading its
 * contract rather than guessing. But only when the reading is unambiguous:
 * `r` need not be a count — a bin sized by a mean or a sum of fractions has a
 * genuinely fractional tally — so the rounding applies only when the recovered
 * value sits within the geometry's own error of an integer, and otherwise the
 * value is cleaned to the precision the pixels support and left alone.
 *
 * @param value  - The tally as inverted, or `null` when there is no r scale.
 * @param scale  - The radius scale.
 * @param radius - The drawn radius, for sizing the error.
 * @returns The tally, or `null` when none could be read.
 */
function binCount(
  value: string | number | null,
  scale: PlotScale | undefined,
  radius: number,
): number | null {
  const tally = toNumber(value);
  if (tally === null)
    return null;

  // Half the quantum Plot writes a coordinate at, carried through the scale.
  // The factor of two is the square-root scale's: `r ∝ √tally`, so a relative
  // error in the radius arrives doubled in the tally. `Plot.hexbin` always
  // sizes by that scale, and a linear one would make this estimate twice the
  // true error — conservative in the wrong direction, since it would round a
  // value that is not near an integer, so it is worth knowing which scale the
  // arithmetic belongs to.
  const error = Math.abs(2 * tally * (PATH_QUANTUM / 2) / radius);
  const whole = Math.round(tally);
  if (Math.abs(tally - whole) <= Math.max(error, 1e-9))
    return whole;
  return cleanToGeometry(tally, scale, PATH_QUANTUM / 2);
}

/**
 * The radius of a regular hexagon, or `null` when the path is not one.
 *
 * Plot draws a hexbin's cell with its vertices at `(0, ±2r/√3)` and
 * `(±r, ±r/√3)`, so the radius is the widest `|x|` — and every vertex has to
 * sit where that radius puts it, or this is some other six-sided shape and
 * reading a count off its size would be reading a number the chart does not
 * hold.
 *
 * @param element - The `<path>`.
 * @returns The radius, or `null` when the shape does not match.
 */
function hexagonRadius(element: Element): number | null {
  const drawn = readPathGeometry(element);
  if (drawn === null || drawn.vertices.length !== 6)
    return null;

  const radius = Math.max(...drawn.vertices.map(vertex => Math.abs(vertex.x)));
  if (!(radius > 0))
    return null;

  const tall = radius * 2 / Math.sqrt(3);
  const expected = [
    { x: 0, y: tall },
    { x: radius, y: tall / 2 },
    { x: radius, y: -tall / 2 },
    { x: 0, y: -tall },
    { x: -radius, y: -tall / 2 },
    { x: -radius, y: tall / 2 },
  ];
  // Against the quantum the coordinates were written at. Doubled to be
  // generous rather than because there are two sources of error — the expected
  // vertices are computed from the measured radius, so only the drawn path
  // carries the rounding. Erring loose here can only admit a shape that is
  // nearly a hexagon, never reject one that is.
  const tolerance = Math.max(drawn.pixelError * 2, 1e-6);
  const matches = expected.every(want => drawn.vertices.some(vertex =>
    Math.abs(vertex.x - want.x) <= tolerance && Math.abs(vertex.y - want.y) <= tolerance));
  return matches ? radius : null;
}

/**
 * Reads a bar mark, whether it is plain or stacked.
 *
 * Which it is cannot be asked of the mark — Plot stacks a `barY` the moment it
 * is given a `fill` channel, and draws the result as the same flat list of
 * rects — so it is read off the geometry: two rects sharing a band are a
 * stack, one rect per band is a plain bar.
 *
 * @param facet   - The mark's rects.
 * @param context - The conversion context.
 * @returns The layer, or `null` when neither axis is categorical.
 */
function convertBar(facet: MarkFacet, context: ConversionContext): ConvertedMark | null {
  const orientation = barOrientation(context.scales);
  if (!orientation)
    return null;

  const data = facet.elements
    .map(element => readRectDatum(element, context.scales, orientation, true))
    .filter((datum): datum is MarkDatum => datum !== null);
  if (data.length === 0)
    return null;

  if (isFloating(data, context.scales, orientation))
    return convertFloatingBars(data, orientation, context);

  return buildBarLayer(data, context, orientation, TraceType.BAR);
}

/**
 * Whether a bar mark's rects float free of the baseline.
 *
 * A bar's value is the length of the bar, which is only the datum because one
 * of its ends is zero. `y1`/`y2` breaks that: a waterfall step drawn from 140
 * down to 90 has length 50, and 50 is not what happened — the step is a fall of
 * 50, and 90 is where it landed. Such a mark is read by both of its ends, as a
 * waterfall or as intervals, rather than announced as a rise of 50.
 *
 * A stacked segment is also off the baseline and must *not* be caught by this:
 * there the length genuinely is the value. What separates them is that a stack
 * is built from a colour channel, so its segments carry a series and rest on
 * one another, and every column still has one segment standing on the baseline.
 * A mark where no rect reaches it is floating.
 *
 * @param data        - The mark's rects, as read.
 * @param scales      - The plot's scales, which say where zero is.
 * @param orientation - Which axis carries the magnitude.
 * @returns True when the mark is a ranged bar rather than a bar chart.
 */
function isFloating(
  data: readonly MarkDatum[],
  scales: PlotScales,
  orientation: Orientation,
): boolean {
  const value = orientation === Orientation.VERTICAL ? scales.y : scales.x;
  // A length of time from no particular start is always an interval.
  if (isTemporal(value))
    return true;
  const baseline = baselinePixel(value);

  // More rects than categories is what a stack is: its segments share a
  // category and pile up on one another, and the ones above the first are off
  // the baseline by design. Asking instead whether any rect has a *colour* —
  // which is what this did — exempts every mark with a `fill`, and a waterfall
  // coloured by rise and fall is both a floating bar and a coloured one. It
  // still has one rect per category, so counting is the test that separates
  // them, and it is the same one `stackedGrid` applies. Several rects that do
  // not pile up are the tasks of one lane.
  if (data.length > new Set(data.map(datum => datum.x)).size)
    return holdsSeparateBars(data, baseline, orientation === Orientation.VERTICAL);

  if (baseline === null)
    return false;
  const attributes = orientation === Orientation.VERTICAL
    ? (['y', 'height'] as const)
    : (['x', 'width'] as const);
  // Every rect, not merely one: a waterfall's opening step is drawn from zero
  // like any bar, so a mark is only a bar chart if all of them are.
  const elements = data.map(datum => datum.element);
  return countTouching(elements, attributes, baseline) < elements.length;
}

/**
 * Reads a rect mark — the shape Plot's binning produces.
 *
 * A `rect` on a continuous axis is a histogram: its bars span an interval
 * rather than sitting on a category. On a categorical axis it is an ordinary
 * bar chart drawn with a different mark, and is read as one.
 *
 * @param facet   - The mark's rects.
 * @param context - The conversion context.
 * @returns The layer, or `null` when the rects cannot be read.
 */
function convertRect(
  facet: MarkFacet,
  context: ConversionContext,
): ConvertedMark | ConvertedMark[] | null {
  const override = context.markTypes.rect;
  const orientation = barOrientation(context.scales);
  if (orientation && override !== TraceType.HISTOGRAM)
    return convertBar(facet, context);

  const { scales } = context;
  if (!isContinuous(scales.x) || !isContinuous(scales.y))
    return null;

  // Which axis the bins run along is not stated anywhere; `binX` and `binY`
  // both draw a `rect`. It is visible in the geometry: the bars all start at
  // the same baseline on the value axis and tile along the binned one. Read the
  // wrong way round, a horizontal histogram becomes a set of identical bars
  // whose value is the width of a bin.
  const binned = binnedOrientation(facet.elements, scales);
  const binScale = binned === Orientation.VERTICAL ? scales.x : scales.y;

  const measured = facet.elements
    .map(element => readRectDatum(element, scales, binned, false))
    .filter((datum): datum is MarkDatum => datum !== null);
  if (measured.length === 0)
    return null;

  // A rect on two binned axes stands on no baseline: its height is the size of
  // a bin and not a count, and read as a bar chart every one of its bars says
  // the same number. Its value is its colour, when it is anywhere.
  if (!standsOnBaseline(measured, scales, binned))
    return convertHeatmap(facet, context);

  const bins = withTrueEdges(measured, binScale, binned);

  // A binned rect given a `fill` channel is a *stacked* histogram: each bin is
  // drawn as several rects, one per series. Read as one bin apiece it would
  // double the bin count and halve every count, so it becomes a stacked bar
  // over the bins instead — which is what it is, and keeps the series split
  // that the fill was added to show.
  if (hasStackedBins(bins)) {
    // Series are named by a colour each. Rects shaded by a number are the cells
    // of a grid, whose rows can all start at zero as well.
    if (colorReader(scales.color))
      return convertHeatmap(facet, context);
    // Histograms drawn over one another, each from the baseline, share their
    // bins without adding up to anything, so each keeps a layer of its own.
    const overlaid = anyOverlap(bins.map(bin => bin.element)) ? bySeries(bins) : null;
    if (overlaid)
      return overlaid.map(({ name, data }) => buildHistogramLayer(data, context, binned, name));
    return buildBarLayer(bins, context, binned, TraceType.BAR);
  }

  return buildHistogramLayer(bins, context, binned);
}

/**
 * Splits a mark's data by the series its colours name.
 *
 * @param data - The mark's data, as read.
 * @returns One entry per series in first-drawn order, or `null` when the mark
 *          has fewer than two series or an element of none.
 */
function bySeries(data: readonly MarkDatum[]): { name: string; data: MarkDatum[] }[] | null {
  const split = new Map<string, MarkDatum[]>();
  for (const datum of data) {
    if (datum.series === undefined)
      return null;
    split.set(datum.series, [...(split.get(datum.series) ?? []), datum]);
  }
  return split.size < 2 ? null : [...split].map(([name, own]) => ({ name, data: own }));
}

/**
 * Whether every column of a binned mark rests on the value axis' zero.
 *
 * Asked per column rather than per rect, because the upper segments of a
 * stacked histogram rest on the ones below them.
 *
 * @param bins   - The mark's rects, as measured.
 * @param scales - The plot's scales.
 * @param binned - Which way the bars run.
 * @returns False when some column floats; true when the scale has no zero to
 *          rest on, which leaves the question unanswered.
 */
function standsOnBaseline(bins: readonly MarkDatum[], scales: PlotScales, binned: Orientation): boolean {
  const vertical = binned === Orientation.VERTICAL;
  const baseline = baselinePixel(vertical ? scales.y : scales.x);
  if (baseline === null || !Number.isFinite(baseline))
    return true;
  const attributes = vertical ? (['y', 'height'] as const) : (['x', 'width'] as const);
  const columns = new Map<string, Element[]>();
  for (const bin of bins) {
    const key = `${bin.xMin}:${bin.xMax}`;
    columns.set(key, [...(columns.get(key) ?? []), bin.element]);
  }
  return [...columns.values()].every(column => countTouching(column, attributes, baseline) > 0);
}

/**
 * Puts each bin on the edges it was drawn for, and its category at the middle.
 *
 * @param bins   - The mark's rects, as measured.
 * @param scale  - The scale of the binned axis.
 * @param binned - Which way the bars run.
 * @returns The same bins, with `xMin`, `xMax` and `x` corrected.
 */
function withTrueEdges(
  bins: readonly MarkDatum[],
  scale: PlotScale | undefined,
  binned: Orientation,
): MarkDatum[] {
  const [start, extent] = binned === Orientation.VERTICAL ? ['x', 'width'] : ['y', 'height'];
  const intervals = bins.map(({ element }): [number, number] => {
    const from = attributeNumber(element, start) ?? Number.NaN;
    return [from, from + (attributeNumber(element, extent) ?? Number.NaN)];
  });
  const edges = insetFreeIntervals(scale, intervals);
  return bins.map((bin, index) => {
    const [low, high] = edges?.[index] ?? [bin.xMin ?? 0, bin.xMax ?? 0];
    return { ...bin, xMin: low, xMax: high, x: (low + high) / 2 };
  });
}

/**
 * Builds the layer of one histogram.
 *
 * @param bins    - The bins, in draw order.
 * @param context - The conversion context.
 * @param binned  - Which way the bars run.
 * @param name    - The series this histogram is of, when it shares its axes.
 * @returns The layer.
 */
function buildHistogramLayer(
  bins: MarkDatum[],
  context: ConversionContext,
  binned: Orientation,
  name?: string,
): ConvertedMark {
  const ordered = orderedByBin(bins);
  const data = toHistogramPoints(ordered, binned);
  // The bins are announced left to right, so the elements are moved to match:
  // a selector resolves in document order, and Plot draws pre-binned intervals
  // in whatever order the author's rows arrived in.
  orderElements(ordered.map(bin => bin.element));
  const token = `L${context.layerCount++}`;

  return {
    legend: [],
    layer: {
      id: token,
      type: TraceType.HISTOGRAM,
      ...(name === undefined ? {} : { name }),
      orientation: binned,
      selectors: stampLayer(ordered.map(bin => bin.element), context.containerId, token),
      axes: axisConfig(context),
      data,
    },
  };
}

/**
 * Which axis a binned rect mark's bins run along.
 *
 * `binX` and `binY` both draw a `rect`, and nothing in the DOM says which was
 * used. What distinguishes them is the baseline: counts grow from zero, so on
 * the value axis every bar has an edge exactly where the scale puts zero, while
 * on the binned axis at most the one bin that happens to begin there does.
 *
 * That holds whether or not a `fill` channel stacked the bars — a stack's first
 * segment still sits on the baseline — which the geometry alone cannot settle,
 * because bins tile their axis and so do the stack positions.
 *
 * @param elements - The mark's rects.
 * @param scales   - The plot's scales, which say where zero is.
 * @returns The orientation, defaulting to vertical when nothing distinguishes
 *          the two.
 */
function binnedOrientation(elements: readonly Element[], scales: PlotScales): Orientation {
  const onX = countTouching(elements, ['x', 'width'], baselinePixel(scales.x));
  const onY = countTouching(elements, ['y', 'height'], baselinePixel(scales.y));
  return onX > onY ? Orientation.HORIZONTAL : Orientation.VERTICAL;
}

/**
 * Where a scale draws zero, which is where a count's bars start.
 *
 * @param scale - The scale to ask.
 * @returns The pixel, or `null` when the scale cannot place zero.
 */
function baselinePixel(scale: PlotScale | undefined): number | null {
  if (!scale || typeof scale.apply !== 'function' || !isContinuous(scale))
    return null;
  return toNumber(scale.apply(0));
}

/**
 * How many rects have an edge on a given pixel along one axis.
 *
 * @param elements   - The mark's rects.
 * @param attributes - The start and extent attributes for that axis.
 * @param baseline   - The pixel to look for.
 * @returns The count, or `0` when there is no baseline to look for.
 */
function countTouching(
  elements: readonly Element[],
  attributes: readonly [string, string],
  baseline: number | null,
): number {
  if (baseline === null)
    return 0;
  let count = 0;
  for (const element of elements) {
    const start = attributeNumber(element, attributes[0]);
    const extent = attributeNumber(element, attributes[1]);
    if (start === null || extent === null)
      continue;
    if (Math.abs(start - baseline) <= 1 || Math.abs(start + extent - baseline) <= 1)
      count++;
  }
  return count;
}

/**
 * The interval of one axis a rect covers, ordered low to high.
 *
 * @param scale  - The scale that axis is drawn on.
 * @param start  - The rect's near edge in pixels.
 * @param extent - Its size in pixels along that axis.
 * @returns The bin's bounds in data units.
 */
function binEdgesAlong(
  scale: PlotScale | undefined,
  start: number,
  extent: number,
): { xMin: number; xMax: number } {
  const near = toNumber(valueAtPixel(scale, start)) ?? 0;
  const far = toNumber(valueAtPixel(scale, start + extent)) ?? 0;
  return { xMin: Math.min(near, far), xMax: Math.max(near, far) };
}

/**
 * Whether the rects of a binned mark stack, rather than tiling the axis.
 *
 * @param bins - The mark's rects, as read.
 * @returns True when two rects cover the same interval of the x axis.
 */
function hasStackedBins(bins: MarkDatum[]): boolean {
  const seen = new Set<string>();
  for (const bin of bins) {
    const key = `${bin.xMin}:${bin.xMax}`;
    if (seen.has(key))
      return true;
    seen.add(key);
  }
  return false;
}

/**
 * Orders a mark's rects along the axis.
 *
 * A chart drawn out of order still reads left to right, and the elements are
 * moved to match so the highlight follows — stamping alone would not, since a
 * selector resolves in document order.
 *
 * @param bins - The mark's rects, as read.
 * @returns The same rects, ordered by bin start.
 */
function orderedByBin(bins: MarkDatum[]): MarkDatum[] {
  return [...bins].sort((a, b) => (a.xMin ?? 0) - (b.xMin ?? 0));
}

/**
 * Turns bin rectangles into histogram points.
 *
 * @param bins        - The bins, already ordered along the axis.
 * @param orientation - Which way the bars run.
 * @returns One histogram point per bin, in the same order.
 */
function toHistogramPoints(bins: MarkDatum[], orientation: Orientation): HistogramPoint[] {
  return bins.map((bin) => {
    const low = bin.xMin ?? 0;
    const high = bin.xMax ?? 0;
    const midpoint = (low + high) / 2;
    const count = bin.y;

    // `Histogram` reads the bin bounds from `xMin`/`xMax` when the layer is
    // vertical and from `yMin`/`yMax` when it is horizontal, and takes the
    // frequency from the other axis in both cases. See {@link placePoint}.
    return orientation === Orientation.VERTICAL
      ? { x: midpoint, y: count, xMin: low, xMax: high, yMin: 0, yMax: count }
      : { x: count, y: midpoint, xMin: 0, xMax: count, yMin: low, yMax: high };
  });
}

/**
 * Reads a dot mark.
 *
 * A dot against two continuous axes is a scatter plot; against a categorical
 * one it is a Cleveland dot plot, which MAIDR navigates as a bar chart and
 * announces as the mark the author actually drew.
 *
 * @param facet   - The mark's circles.
 * @param context - The conversion context.
 * @returns The layer, or `null` when the dots cannot be positioned.
 */
/**
 * Reads a standalone `Plot.text` as the labelled scatter it draws.
 *
 * Both halves are exact rather than inferred. The position is the mark's
 * `transform`, the same place `dot`, `tick` and `vector` take theirs from,
 * and the name is what the element draws -- nothing inverted, nothing
 * rounded, no colour involved.
 *
 * Only on two continuous scales, which is what a labelled scatter is. A
 * `text` on a categorical axis is a value written over a bar, and the bar
 * mark already carries that value; reading it here would announce every
 * count twice, once as a bar and once as a point standing at the same
 * place.
 *
 * @param facet   - The mark's elements within one facet.
 * @param context - The conversion context.
 * @returns The layer, or null when the mark is not a labelled scatter.
 */
function convertText(
  facet: MarkFacet,
  context: ConversionContext,
): ConvertedMark | ConvertedMark[] | null {
  const { scales } = context;
  return isMap(scales) || (isContinuous(scales.x) && isContinuous(scales.y))
    ? convertDot(facet, context)
    : null;
}

function convertDot(
  facet: MarkFacet,
  context: ConversionContext,
  centreOf: (element: Element) => { x: number; y: number } | null = dotCentre,
  // Only a `dot` is sized by an `r` channel and listed in a colour legend by
  // its own symbol; a tick's or a text's colour is not read.
  readsDepth = false,
): ConvertedMark | ConvertedMark[] | null {
  const { scales } = context;

  if (isMap(scales) || (isContinuous(scales.x) && isContinuous(scales.y))) {
    const points: ScatterPoint[] = [];
    const elements: Element[] = [];
    for (const element of facet.elements) {
      const centre = centreOf(element);
      if (!centre)
        continue;
      const place = pointAt(scales, centre);
      if (!place)
        continue;
      const { x, y } = place;
      // A label the mark carries itself -- a tree node's path, in a
      // `<title>` -- or one a `text` mark handed over.
      const name = context.pointNames.get(element) ?? markName(element);
      points.push(name === null ? { x, y } : { x, y, label: name });
      elements.push(element);
    }
    if (points.length === 0)
      return null;

    const groups = readsDepth ? readDotGroups(points, elements, scales.color) : undefined;
    const sized = readsDepth && readDotSizes(points, elements, scales.r);
    const shaded = readsDepth && !sized && !groups && readDotShades(points, elements, scales.color);
    // The radius has no axis for Plot to draw a label on, so the scale's own
    // is the chart's name for it, unless the caller gave the z axis one.
    const depth = sized ? scales.r?.label : shaded ? context.colorLabel : undefined;

    const token = `L${context.layerCount++}`;
    return {
      legend: [],
      layer: {
        id: token,
        type: TraceType.SCATTER,
        selectors: stampLayer(elements, context.containerId, token),
        axes: withLogScale(
          axisConfig(placeAxes(context), depth || undefined),
          { x: scales.x?.type === 'log', y: scales.y?.type === 'log' },
        ),
        ...(groups ? { scatterGroups: groups } : {}),
        data: points,
      },
    };
  }

  const orientation = barOrientation(scales);
  if (!orientation)
    return null;

  const data: MarkDatum[] = [];
  for (const element of facet.elements) {
    const centre = centreOf(element);
    if (!centre)
      continue;
    const datum = readPointDatum(element, scales, orientation, centre);
    if (datum)
      data.push(datum);
  }
  if (data.length === 0)
    return null;

  // Dots of several colours in one category are several groups measured there,
  // and a flat row of them says "Q1" three times without saying which is which.
  // Each group is a row of its own, named from the legend. A colour that only
  // repeats the category splits nothing and stays one row.
  const groups = bySeries(data);
  const categories = new Set(data.map(datum => datum.x)).size;
  const pairs = new Set(data.map(datum => `${datum.series}\u0000${datum.x}`)).size;
  if (groups && pairs > categories) {
    return groups.map(({ name, data: own }) => {
      const converted = buildBarLayer(own, context, orientation, TraceType.DOT);
      return { ...converted, layer: { ...converted.layer, name } };
    });
  }

  return buildBarLayer(data, context, orientation, TraceType.DOT);
}

/**
 * Reads a `voronoi` mark as the points its cells were drawn around.
 *
 * A cell with a colour or a name of its own says something about its point.
 * Without either, a dot drawn in every cell already says all there is.
 *
 * @param facet   - The mark's cells within one facet.
 * @param context - The conversion context.
 * @returns The layer, or `null` when the points are read elsewhere or cannot
 *          be told from the cells.
 */
function convertVoronoi(facet: MarkFacet, context: ConversionContext): ConvertedMark | ConvertedMark[] | null {
  const spots = spotsOf(facet, context);
  const centres = voronoiCentres(facet, spots);
  if (!centres)
    return null;
  const says = [...centres.keys()].some(cell =>
    markName(cell) !== null || context.pointNames.has(cell) || cell.hasAttribute('fill') || cell.hasAttribute('stroke'));
  const drawn = [...centres.values()].every(centre => spots.some(spot => spot === centre && spot.element));
  if (!says && drawn)
    return null;
  for (const [cell, centre] of centres) {
    const name = spots.find(spot => spot === centre)?.name;
    if (name && markName(cell) === null)
      context.pointNames.set(cell, name);
  }
  return convertDot(facet, context, cell => centres.get(cell) ?? null, true);
}

/**
 * Gives each point of a scatter the group its dot is coloured for, as
 * `zGroup`, and returns the legend the groups are listed in.
 *
 * A `fill` or `stroke` channel on an ordinal colour scale draws every dot of
 * a category in that category's colour, and the scale is the legend: its
 * domain lists the names in order, and its range pairs each with a colour.
 * A dot's colour is looked up there, never interpreted, so a name is read
 * only where the lookup has one answer. MAIDR then reads the one layer as the
 * whole cloud and as each group in turn, on the layer's own marks.
 *
 * Nothing is read from a continuous colour scale, whose shades do not invert
 * to the values they were drawn for (see the guide's "What is not supported
 * yet"); from a scale that draws two categories in one colour, as Plot's ten
 * colour scheme does from the eleventh on; or from a colour set on the mark
 * as a whole, which Plot writes on the group and which styles every dot
 * alike. Dots of fewer than two groups are the whole cloud.
 *
 * @param points   - The scatter's points, given their `zGroup` here.
 * @param elements - The dot each point was read from, in the same order.
 * @param scale    - The plot's colour scale.
 * @returns The legend, or `undefined` when the colour does not group the dots.
 */
function readDotGroups(
  points: ScatterPoint[],
  elements: Element[],
  scale: PlotScale | undefined,
): MaidrLayer['scatterGroups'] | undefined {
  const apply = scale?.apply;
  if (!scale || typeof apply !== 'function' || isContinuous(scale))
    return undefined;
  const colours = scale.domain.map(value => String(apply(value)).trim().toLowerCase().replace(/\s+/g, ''));
  if (new Set(colours).size !== colours.length)
    return undefined;

  // The dot's own attribute only: a channel is written on each element.
  const names = elements.map((element) => {
    const name = valueAtColor(scale, element.getAttribute('fill') ?? element.getAttribute('stroke'));
    return name === null ? undefined : String(name);
  });
  const seen = new Set(names.filter(name => name !== undefined));
  if (seen.size < 2)
    return undefined;

  points.forEach((point, index) => {
    const name = names[index];
    if (name !== undefined)
      point.zGroup = name;
  });
  // Written as `valueAtColor` writes the names it returned.
  const levels = [...new Set(scale.domain.map(value => String(asKey(value))))]
    .filter(name => seen.has(name));
  return {
    ...(typeof scale.label === 'string' && scale.label !== '' ? { label: scale.label } : {}),
    levels,
  };
}

/**
 * The data a point was drawn for: its values on the two axes, or on a map its
 * longitude and latitude. See {@link mapPlace}.
 *
 * @param scales - The plot's scales.
 * @param pixel  - The point, in pixels.
 * @param pixel.x - Its horizontal position.
 * @param pixel.y - Its vertical position.
 * @returns The two values, or `null` when either cannot be read.
 */
function pointAt(scales: PlotScales, pixel: { x: number; y: number }): { x: number; y: number } | null {
  if (isMap(scales))
    return mapPlace(scales.projection, pixel.x, pixel.y);
  const x = toNumber(valueAtPixel(scales.x, pixel.x));
  const y = toNumber(valueAtPixel(scales.y, pixel.y));
  return x === null || y === null ? null : { x, y };
}

/**
 * Reads each dot's colour off a continuous scale onto its point's `z`.
 *
 * @param points   - The scatter's points, which are given their `z`.
 * @param elements - The dots that draw them.
 * @param scale    - The plot's colour scale.
 * @returns True when every dot's colour stands for a number.
 */
function readDotShades(
  points: ScatterPoint[],
  elements: readonly Element[],
  scale: PlotScale | undefined,
): boolean {
  const read = colorReader(scale);
  // Only a colour of its own; one on the group is styling for the whole mark.
  const shades = elements.map(element =>
    read?.(['fill', 'stroke'].map(name => element.getAttribute(name)).find(color => color && color !== 'none') ?? null, markName(element)) ?? null);
  if (shades.includes(null))
    return false;
  for (const [index, shade] of shades.entries())
    points[index].z = shade!;
  return true;
}

/**
 * Whether a mark's hexagons stand on the lattice `Plot.hexbin` puts them on.
 *
 * A `symbol: 'hexagon'` scatter draws the same paths, so the shape alone does
 * not tell. The centres do: a hexbin's rows are a fixed distance apart, its
 * columns another that follows from the first, and every other row is shifted
 * by half a column. Points that come from data land on such a lattice only if
 * something put them there.
 *
 * @param elements - The mark's elements.
 * @returns True when there are enough of them to tell, all on one lattice.
 */
function isHexLattice(elements: readonly Element[]): boolean {
  if (elements.length < 4 || !elements.every(isPath) || hexagonRadius(elements[0]) === null)
    return false;
  const centres = elements.map(translateOf);
  if (centres.includes(null) || elements.some(element => hexagonRadius(element) === null))
    return false;
  const points = centres.filter(centre => centre !== null);
  const rows = [...new Set(points.map(({ y }) => y))].sort((a, b) => a - b);
  if (rows.length < 2 || new Set(points.map(({ x, y }) => `${x} ${y}`)).size < points.length)
    return false;

  const isWhole = (value: number): boolean => Math.abs(value - Math.round(value)) < 0.01;
  const closest = Math.min(...rows.slice(1).map((row, index) => row - rows[index]));
  // The rows with bins in them may all be several apart.
  return [1, 2, 3].some((apart) => {
    const rowStep = closest / apart;
    const halfColumn = rowStep * Math.sqrt(3) / 3;
    const [origin] = points;
    return points.every(({ x, y }) => {
      const down = (y - origin.y) / rowStep;
      const along = (x - origin.x) / halfColumn;
      return isWhole(down) && isWhole(along) && (Math.round(down) + Math.round(along)) % 2 === 0;
    });
  });
}

/**
 * Gives each point of a bubble chart the measurement its dot is sized for,
 * as a numeric `z`.
 *
 * An `r` channel draws each circle with a radius the `r` scale computed from
 * a value, and Plot has that scale only when a channel asked for one: a
 * radius set on the mark as a whole (`r: 5`) is styling and leaves none. The
 * radius is run back through the scale, as a position is through its own, so
 * what is read is the value and not the pixels. A symbol other than a circle
 * is a path with no radius written on it, and is left unmeasured.
 *
 * @param points   - The scatter's points, given their `z` here.
 * @param elements - The dot each point was read from, in the same order.
 * @param scale    - The plot's `r` scale.
 * @returns Whether any point was given a measurement.
 */
function readDotSizes(
  points: ScatterPoint[],
  elements: Element[],
  scale: PlotScale | undefined,
): boolean {
  if (!scale || !isContinuous(scale))
    return false;
  let measured = false;
  elements.forEach((element, index) => {
    const radius = element.tagName.toLowerCase() === 'circle' ? attributeNumber(element, 'r') : null;
    const value = radius === null ? null : toNumber(valueAtPixel(scale, radius));
    if (value !== null) {
      points[index].z = value;
      measured = true;
    }
  });
  return measured;
}

/**
 * Reads a `spike` or `vector` mark as positions carrying a magnitude, a
 * direction or both.
 *
 * A spike map stands a magnitude at a place, and both halves are written down:
 * the place is the mark's `translate`, and the magnitude is how far the spike
 * reaches, inverted through the `length` scale that sized it. Measured on
 * `@observablehq/plot@0.6.17` against a scale of `[0, 12] → [0, 18]`, spikes
 * drawn 7.5, 18 and 12 pixels tall return 5, 12 and 8 exactly.
 *
 * It is announced as a scatter carrying `z`, which is a labelled third
 * measurement: the trace speaks it alongside the position and scales it into
 * an audio intensity across the layer's range, so the magnitude is both said
 * and heard.
 *
 * `Plot.vector` draws the same with a `rotate`, which is written into the
 * transform exactly as the data gave it, in degrees clockwise from straight
 * up. It becomes the point's direction. A mark of either kind without a
 * `length` has no magnitude, and is read as its positions, directions and
 * colours.
 *
 * @param facet   - The mark's paths.
 * @param context - The conversion context.
 * @returns The layer, or `null` when no position can be read.
 */
function convertVector(facet: MarkFacet, context: ConversionContext): ConvertedMark | null {
  const { scales, unread } = context;
  if (!isMap(scales) && (unread.x || unread.y))
    return null;
  const points: ScatterPoint[] = [];
  const elements: Element[] = [];
  for (const element of facet.elements) {
    if (!isPath(element))
      continue;
    const at = translateOf(element);
    const rise = spikeRise(element);
    const place = at && slotAt(scales, at);
    if (!place || rise === null)
      continue;
    const name = context.pointNames.get(element) ?? markName(element);
    const point: ScatterPoint = { ...place, ...(name === null ? {} : { label: name }) };

    // The scale is sized from the magnitude's size, so it inverts a distance
    // and the direction of the rise carries the sign: measured, a magnitude of
    // -8 draws `M-3.5,0L0,12L3.5,0`, reaching *down* by the same 12 pixels a
    // magnitude of 8 reaches up. Read off the raw `y` instead, a spike map of
    // net migration would announce every loss as a gain.
    //
    // A mark with no `length` channel has no such scale: every arrow is drawn
    // at the same default height, which is styling and is not read.
    if (scales.length) {
      const size = toNumber(pathValue(scales.length, Math.abs(rise), PATH_QUANTUM / 2));
      if (size === null)
        continue;
      // `rise > 0` rather than `rise < 0` so that a flat spike keeps a positive
      // zero: `-size` on a size of `0` is `-0`, which is a magnitude of zero
      // wearing a minus sign.
      point.z = rise > 0 ? -size : size;
    }
    const turn = /\brotate\(\s*(-?[\d.]+(?:e[+-]?\d+)?)/i.exec(element.getAttribute('transform') ?? '');
    if (turn) {
      const degrees = Number.parseFloat(turn[1]) % 360;
      point.direction = cleanNumber(degrees < 0 ? degrees + 360 : degrees, 360);
    }
    points.push(point);
    elements.push(element);
  }
  if (points.length === 0)
    return null;

  // A length and a colour are two measurements and a point has room for one, so
  // the colour is read where the length says nothing.
  const groups = readDotGroups(points, elements, scales.color);
  const shaded = !scales.length && !groups && readDotShades(points, elements, scales.color);
  const depth = scales.length ? scales.length.label : shaded ? context.colorLabel : undefined;
  const token = `L${context.layerCount++}`;

  return {
    legend: [],
    layer: {
      id: token,
      type: TraceType.SCATTER,
      selectors: stampLayer(elements, context.containerId, token),
      axes: withLogScale(
        axisConfig(placeAxes(context), depth || undefined),
        { x: scales.x?.type === 'log', y: scales.y?.type === 'log' },
      ),
      ...(groups ? { scatterGroups: groups } : {}),
      data: points,
    },
  };
}

/**
 * Where a mark stands, naming its slot on an axis of categories.
 *
 * @param scales - The plot's scales.
 * @param pixel  - The mark's position, in pixels.
 * @param pixel.x - Its horizontal position.
 * @param pixel.y - Its vertical position.
 * @returns The two coordinates, or `null` when one cannot be read.
 */
function slotAt(
  scales: PlotScales,
  pixel: { x: number; y: number },
): Pick<ScatterPoint, 'x' | 'y' | 'xLabel' | 'yLabel'> | null {
  if (isMap(scales))
    return pointAt(scales, pixel);
  const on = (scale: PlotScale | undefined, at: number, upwards: boolean): { value: number; label?: string } | null => {
    // A chart of one axis draws every mark at one height.
    if (!scale)
      return { value: 0, label: LONE_CATEGORY };
    const value = valueAtPixel(scale, at);
    if (!isDiscrete(scale)) {
      const number = toNumber(value);
      return number === null ? null : { value: number };
    }
    const lines = [...bandIntervals(scale)].sort((a, b) => upwards ? b.center - a.center : a.center - b.center);
    const slot = lines.findIndex(line => line.value === value);
    return slot === -1 ? null : { value: slot, label: String(value) };
  };
  const x = on(scales.x, pixel.x, false);
  const y = on(scales.y, pixel.y, true);
  return x && y && {
    x: x.value,
    y: y.value,
    ...(x.label === undefined ? {} : { xLabel: x.label }),
    ...(y.label === undefined ? {} : { yLabel: y.label }),
  };
}

/**
 * How far a spike rises from its base, in pixels, and which way.
 *
 * Both shapes grow from the origin they are translated to — a spike is a
 * triangle, `M-3.5,0L0,-7.5L3.5,0`, and a vector is a shaft with a head,
 * `M0,0L0,-7.5M-1.5,-6L0,-7.5L1.5,-6` — so the apex is the vertex furthest
 * from that base. Its sign is kept because it is the magnitude's: a negative
 * magnitude reaches down rather than up.
 *
 * Taken across the whole `d` rather than the first subpath. A vector's head is
 * drawn at the far end, so it cannot reach past the apex, and a spike has no
 * second subpath at all.
 *
 * A rise of zero is a rise, not a failure to find one. A magnitude of exactly
 * `0` is still drawn — measured, `M-3.5,0L0,0L3.5,0` for a spike and
 * `M0,0L0,0M0,0L0,0L0,0` for a vector — and a spike map of net migration that
 * dropped every place with no net change would be missing the places the
 * reader most wants to hear are there. `null` is reserved for a path that
 * could not be read at all, which `readPathGeometry` already reports.
 *
 * @param element - The mark's `<path>`.
 * @returns The signed rise in pixels, or `null` when the path cannot be read.
 */
function spikeRise(element: Element): number | null {
  const drawn = readPathGeometry(element);
  if (drawn === null)
    return null;

  return drawn.vertices.reduce(
    (far, vertex) => (Math.abs(vertex.y) > Math.abs(far) ? vertex.y : far),
    0,
  );
}

/**
 * Reads a `link` or `arrow` mark as a gantt of the spans it draws.
 *
 * A link joins two points, which says nothing on its own. It says something
 * when both ends share a coordinate: the segment is then a **span** along the
 * other axis, at one position on this one — an interval in a lane, which is
 * what a gantt, a timeline and a swimlane diagram all are.
 *
 * A gantt rather than a dumbbell, deliberately. The dumbbell shape asserts that
 * the two ends are a comparison — before and after, two groups, two years — and
 * nothing in a `link` says so. The dots that usually sit at each end are a
 * separate mark with its own `aria-label`, so reading them as one chart would
 * mean inferring a composite out of two independently labelled groups, which is
 * the inference that went wrong in #1088. There it was settled by provenance;
 * here Plot leaves none. `GanttPoint` claims only `{lane, start, end}`, which is
 * exactly what was drawn, and the dots stay the scatter they are.
 *
 * The question is asked of the **whole mark**, not of each path. One `link` can
 * hold both spans and diagonals, and three spans plus one diagonal is not a
 * gantt with a stray element — it is a chart this reading does not understand,
 * and announcing three quarters of it would be worse than declining it.
 *
 * @param facet   - The mark's paths.
 * @param context - The conversion context.
 * @returns The layer, or `null` when the mark is not a set of spans.
 */
function convertLink(facet: MarkFacet, context: ConversionContext, directed: boolean): ConvertedMark | null {
  return convertSpans(facet, context, readSpan, isPath)
    ?? convertSlopes(facet, context)
    ?? convertNetwork(facet, context, directed);
}

/**
 * Reads links that all run between the same two places on the x axis, as the
 * lines of a slope chart.
 *
 * Each is a line of two points. Links whose ends stand anywhere are left to
 * {@link convertNetwork}.
 *
 * @param facet   - The mark's paths.
 * @param context - The conversion context.
 * @returns The layer, or `null` when the links are not slopes.
 */
function convertSlopes(facet: MarkFacet, context: ConversionContext): ConvertedMark | null {
  const { scales } = context;
  if (!scales.x || !isContinuous(scales.y))
    return null;
  const slopes = facet.elements.filter(isPath).map(element => ({ element, ends: firstSubpathEnds(element.getAttribute('d') ?? '') }));
  const [first] = slopes;
  if (slopes.length < 2 || !first.ends || first.ends.from.x === first.ends.to.x)
    return null;

  const series: LinePoint[][] = [];
  const legend: string[] = [];
  for (const { element, ends } of slopes) {
    if (!ends || ends.from.x !== first.ends.from.x || ends.to.x !== first.ends.to.x)
      return null;
    const name = context.pointNames.get(element) ?? markName(element) ?? valueAtColor(scales.color, strokeOrFill(element));
    const points: LinePoint[] = [];
    for (const { x: across, y: up } of [ends.from, ends.to]) {
      const x = pathValue(scales.x, across, ends.pixelError);
      const y = toNumber(pathValue(scales.y, up, ends.pixelError));
      if (x === null || y === null)
        return null;
      points.push({ x, y, ...(name === null ? {} : { z: String(name) }) });
    }
    series.push(points);
    if (name !== null && !legend.includes(String(name)))
      legend.push(String(name));
  }

  const token = `L${context.layerCount++}`;
  return {
    legend,
    layer: {
      id: token,
      type: TraceType.LINE,
      selectors: stampSeries(slopes.map(({ element }) => [element]), context.containerId, token),
      axes: axisConfig(context),
      data: series,
    },
  };
}

/**
 * Reads a mark whose elements are spans as a gantt of them.
 *
 * The two callers differ only in what a span is drawn as — a `link` writes a
 * `<path>`, a `rule` writes a `<line>` — and in what each has to refuse before
 * getting here. Everything downstream of that is one reading, so it is one
 * function.
 *
 * @param facet   - The mark's elements.
 * @param context - The conversion context.
 * @param read    - How to take a span off one element.
 * @param drawn   - Which of the mark's elements were meant to carry a span, so
 *                  that "every one or none" counts the right denominator.
 * @returns The layer, or `null` when the mark is not a set of spans.
 */
function convertSpans(
  facet: MarkFacet,
  context: ConversionContext,
  read: (element: Element, alongX: boolean) => Span | null,
  drawn: (element: Element) => boolean,
): ConvertedMark | null {
  const { scales } = context;
  const orientation = barOrientation(scales);
  if (!orientation)
    return null;

  // A lane runs along the axis the two ends agree on, so a horizontal span —
  // the ordinary gantt — sits on a discrete y, which is what `barOrientation`
  // calls horizontal.
  const alongX = orientation === Orientation.HORIZONTAL;
  const spans = facet.elements
    .map(element => read(element, alongX))
    .filter((span): span is Span => span !== null);
  // Every element or none: a mark holding one diagonal is handed back whole.
  if (spans.length === 0 || spans.length !== facet.elements.filter(drawn).length)
    return null;

  const laneScale = alongX ? scales.y : scales.x;
  const spanScale = alongX ? scales.x : scales.y;
  const intervals: LaneInterval[] = [];
  for (const span of spans) {
    const lane = valueAtPixel(laneScale, span.at);
    // Through the path's own quantum, not the raw pixel: a `link` writes its
    // `d` at three decimals, so inverting 88.333 in full announced 2.9999931
    // for a span drawn from 3. A rect's attributes are exact and need no such
    // care; a path's have already been rounded once.
    const start = toNumber(pathValue(spanScale, span.from, span.pixelError));
    const end = toNumber(pathValue(spanScale, span.to, span.pixelError));
    if (lane !== null && start !== null && end !== null)
      intervals.push({ lane, start, end, element: span.element });
  }
  return buildGantt(intervals, laneScale, orientation, context);
}

/**
 * Reads a `rule` mark as a gantt of the intervals it draws.
 *
 * `Plot.ruleX` and `Plot.ruleY` are how Plot draws a high-low chart, a range
 * plot and a gantt, and they draw them exactly: a `<line>` carries both of its
 * ends as attributes, so there is no `d` to tokenise and nothing rounded to
 * undo. Measured on `@observablehq/plot@0.6.17`, `ruleY(rows, {y, x1, x2})`
 * over lanes Mon/Tue/Wed writes `x1="98" x2="446" y1="32" y2="32"`, which on a
 * scale of `[1, 11] → [40, 620]` is the interval 2 to 8 in the first lane.
 *
 * **A rule that agrees with itself is not a measurement.** Three other things
 * wear this same label, and all three give themselves away the same way — every
 * line ends where every other one does:
 *
 * - `Plot.ruleY([5])`, a reference line, is drawn once from the x range's
 *   minimum to its maximum. It spans the frame because Plot handed it the
 *   frame, not because a row said so, and announcing it as an interval would
 *   put a span in the reading that no row of the data contains.
 * - `Plot.ruleX(rows, {x})`, positions with no value, draws every line the
 *   same full height of the frame.
 * - `Plot.ruleX(rows, {x, y})`, a lollipop's stems, all start at the baseline:
 *   measured, `y1="370"` on every line, which is 0 on a domain of `[0, 11]`.
 *   Read as spans they announce "0 to 8" where the chart means "8", and the
 *   `dot` mark at their tips is already read as a scatter carrying that 8.
 *
 * So the question is asked of the whole mark, as it is for a `link` (#1094):
 * if every line shares an end, that end is the frame or the baseline rather
 * than anything measured, and the mark is handed back.
 *
 * The cost is a rule mark holding one line, and a gantt whose rows genuinely
 * all begin together — both are drawn exactly as the cases above and the markup
 * cannot separate them. That trade goes the other way from the constant floor
 * in #1095, because there refusing cost the chart its only reading, while here
 * the shapes being refused are either not data at all or already announced by
 * the mark beside them.
 *
 * @param facet   - The mark's lines.
 * @param context - The conversion context.
 * @returns The layer, or `null` when the mark is not a set of intervals.
 */
function convertRule(facet: MarkFacet, context: ConversionContext): ConvertedMark | null {
  // Read through the same projector the shared body will use, so the two agree
  // on what a span is: a line lying across the lanes rather than along one is
  // refused there, and never reaches the question below.
  const alongX = barOrientation(context.scales) === Orientation.HORIZONTAL;
  const spans = facet.elements
    .filter(isLine)
    .map(line => lineSpan(line, alongX))
    .filter((span): span is Span => span !== null);

  // Vacuously true on no spans, which refuses a mark holding nothing readable
  // for the same reason it refuses one holding nothing measured.
  const agrees = (pick: (span: Span) => number): boolean =>
    spans.every(span => pick(span) === pick(spans[0]));
  if (barOrientation(context.scales) === null) {
    const positions = facet.elements.length > 1 ? convertPositionLines(facet, context) : null;
    return positions ? { ...positions, role: 'position' } : convertRuleIntervals(facet, context);
  }
  if (agrees(span => span.from) || agrees(span => span.to))
    return null;

  const converted = convertSpans(facet, context, lineSpan, isLine);
  return converted && { ...converted, role: 'interval' };
}

/**
 * The span a `<line>` draws, or `null` when its ends disagree on the lane axis.
 *
 * A line writes both of its ends as attributes, at whatever precision they were
 * computed to — `y2="125.00000000000001"` for a value of 8 — so there is no
 * serialiser to have rounded them and `pixelError` is zero. The cleaning that
 * turns that back into 8 is the scale's, and it happens downstream.
 *
 * @param element - The mark's `<line>`.
 * @param alongX  - Whether the span runs along x.
 * @returns The span, or `null` when this is not one.
 */
function lineSpan(element: Element, alongX: boolean): Span | null {
  if (!isLine(element))
    return null;

  const x1 = attributeNumber(element, 'x1');
  const y1 = attributeNumber(element, 'y1');
  const x2 = attributeNumber(element, 'x2');
  const y2 = attributeNumber(element, 'y2');
  if (x1 === null || y1 === null || x2 === null || y2 === null)
    return null;

  const at = alongX ? y1 : x1;
  const other = alongX ? y2 : x2;
  if (at !== other)
    return null;

  return {
    element,
    at,
    from: alongX ? x1 : y1,
    to: alongX ? x2 : y2,
    pixelError: 0,
  };
}

/** One drawn span: where along its lane axis it sits, and the two ends. */
interface Span {
  element: Element;
  /** Position on the axis both ends share. */
  at: number;
  /** Pixel of the end drawn first. */
  from: number;
  /** Pixel of the end drawn last. */
  to: number;
  /**
   * The quantum the coordinates were written at, or `0` when they were not
   * written at one — a `<line>`'s ends are attributes rather than a serialised
   * `d`, so there is no rounding to undo.
   */
  pixelError: number;
}

/** Whether an element is a `<line>`. */
function isLine(element: Element): boolean {
  return element.tagName.toLowerCase() === 'line';
}

/**
 * Reads one link as a span, or refuses it.
 *
 * Only the **first subpath** is the segment. `Plot.arrow` writes its head into
 * the same `d` as a second subpath, and those vertices are decoration rather
 * than data. Within that subpath only the two ends are data either: a `curve`
 * puts control points between them — `bump-x` writes
 * `M88.333,32C233.333,32,233.333,32,378.333,32` — which are the shape of the
 * connector and not positions anything was measured at.
 *
 * @param element - A child of the mark's group.
 * @param alongX  - Whether the span is expected to run along x.
 * @returns The span, or `null` when this path is not one.
 */
function readSpan(element: Element, alongX: boolean): Span | null {
  if (!isPath(element))
    return null;

  const ends = firstSubpathEnds(element.getAttribute('d') ?? '');
  if (!ends)
    return null;

  const { from, to } = ends;
  // The ends have to agree on the lane axis exactly. Both come from the same
  // `d`, written at one precision, so a span really drawn across one lane says
  // so in the same digits — the argument {@link floorIsLevel} rests on.
  const at = alongX ? from.y : from.x;
  const other = alongX ? to.y : to.x;
  if (at !== other)
    return null;

  return {
    element,
    at,
    from: alongX ? from.x : from.y,
    to: alongX ? to.x : to.y,
    pixelError: ends.pixelError,
  };
}

/**
 * Reads a waffle mark as a bar chart of tallies.
 *
 * A waffle says its value by how many cells it fills, and both halves of that
 * are written down: the `<pattern>` a path is filled with gives the cell's
 * size, and the path itself is the outline around the filled cells — a
 * rectangle when they fill whole rows, a staircase when the last row is
 * partial. Nothing here is inverted from a colour or approximated.
 *
 * The tally is not announced directly, because a cell is not always one unit:
 * `unit: 5` draws 12 as 2.4 cells. What is announced is the height those cells
 * would have as a solid bar — their total area over the width of the lattice —
 * put back through the scale, which is the same reading a bar gets and needs no
 * knowledge of `unit` at all.
 *
 * The lattice's width has to be taken across the whole mark. A category holding
 * less than a full row is only as wide as the cells it drew, so on its own it
 * understates how many lanes there are; some category always fills a row,
 * because Plot sizes the lattice to the largest value.
 *
 * Measured on `@observablehq/plot@0.6.17` against `waffleY` and `waffleX`, a
 * `fill`-stacked waffle, `unit` of 2 and 5, a partial row, and a fractional
 * value: every tally comes back exactly.
 *
 * @param facet   - The mark's paths and patterns.
 * @param context - The conversion context.
 * @returns The layer, or `null` when the mark is not a readable waffle.
 */
function convertWaffle(facet: MarkFacet, context: ConversionContext): ConvertedMark | null {
  const { scales } = context;
  const orientation = barOrientation(scales);
  if (!orientation)
    return null;

  const vertical = orientation === Orientation.VERTICAL;
  const patches = facet.elements
    .map(element => readWafflePatch(element))
    .filter((patch): patch is WafflePatch => patch !== null);
  if (patches.length === 0)
    return null;

  // The cell's size across the lattice, which is the axis the lanes run along:
  // a `waffleY` stacks rows up the band and lays its cells out across it, and
  // a `waffleX` does the same thing turned on its side.
  const laneSize = vertical ? patches[0].cell.width : patches[0].cell.height;
  if (!(laneSize > 0))
    return null;
  const widest = Math.max(...patches.map(patch => (vertical ? patch.across.x : patch.across.y)));
  const lanes = Math.round(widest / laneSize);
  // Only a mark whose every category tallies zero has nothing to size the
  // lattice from, and Plot does not draw one: measured on 0.6.17, a waffle of
  // all zeroes — one category or three, `waffleY` or `waffleX` — emits no
  // group at all, so there is no mark here to arrive with. Guarded anyway, so
  // that a lattice of no lanes cannot divide a tally.
  if (!(lanes >= 1))
    return null;

  const magnitude = vertical ? scales.y : scales.x;
  const category = vertical ? scales.x : scales.y;
  const data: MarkDatum[] = [];
  for (const patch of patches) {
    // The height this many cells would have as a solid bar: their area spread
    // across the lattice's full width.
    const depth = patch.area / (lanes * laneSize);
    const from = vertical ? patch.origin.y : patch.origin.x;
    // A vertical waffle grows upward, which is towards smaller pixels.
    const to = vertical ? from - depth : from + depth;
    const base = toNumber(valueAtPixel(magnitude, from));
    const tip = toNumber(valueAtPixel(magnitude, to));
    const where = valueAtPixel(category, vertical ? patch.origin.x : patch.origin.y);
    if (base === null || tip === null || where === null)
      continue;

    // The colour lives on the pattern's swatch rather than on the path, so the
    // series is named the same way every other mark names one — through the
    // colour scale — just from a step further in.
    const series = valueAtColor(scales.color, patch.colour);

    data.push({
      element: patch.element,
      x: where,
      y: signedMagnitude(tip, base),
      ...(series === null ? {} : { series: String(series) }),
    });
  }
  if (data.length === 0)
    return null;

  return buildBarLayer(data, context, orientation, TraceType.BAR);
}

/** One filled region of a waffle, and the lattice it was drawn on. */
interface WafflePatch {
  element: Element;
  /** Area of the filled outline, in square pixels. */
  area: number;
  /** How far the outline reaches along each axis, in pixels. */
  across: { x: number; y: number };
  /** Where the mark placed this patch, from its `transform`. */
  origin: { x: number; y: number };
  /** The lattice cell, from the `<pattern>` the patch is filled with. */
  cell: { width: number; height: number };
  /** The swatch colour on the patch's pattern, when a `fill` split the mark. */
  colour: string | null;
}

/**
 * Reads one waffle path, together with the pattern it is filled with.
 *
 * The pattern is where the cell's size lives, and — when a `fill` channel split
 * the mark — where its colour lives too: Plot puts the series colour on the
 * `<rect>` inside the pattern rather than on the path, which carries only
 * `url(#…)`.
 *
 * @param element - A child of the waffle group.
 * @returns The patch, or `null` when this is not a filled waffle path.
 */
function readWafflePatch(element: Element): WafflePatch | null {
  if (element.tagName.toLowerCase() !== 'path')
    return null;

  const pattern = patternOf(element);
  if (!pattern)
    return null;
  const width = attributeNumber(pattern, 'width');
  const height = attributeNumber(pattern, 'height');
  if (width === null || height === null || width <= 0 || height <= 0)
    return null;

  const drawn = readPathGeometry(element);
  // One outline, not several: a waffle draws its filled cells as a single
  // closed region, and a `d` in pieces is some other mark in this group whose
  // vertices would enclose an area belonging to neither piece.
  //
  // No minimum vertex count, deliberately. A category holding nothing is still
  // drawn — `M0,0L0,0…Z`, every vertex on the origin — and encloses no area,
  // so it reads as the zero it is rather than being dropped from the chart.
  // Anything degenerate enough to have fewer vertices encloses no area either
  // and arrives at the same answer.
  if (drawn === null || drawn.subpaths !== 1)
    return null;

  const swatch = pattern.querySelector('rect');
  const colour = swatch?.getAttribute('fill') ?? null;

  return {
    element,
    area: polygonArea(drawn.vertices),
    across: { x: extentOf(drawn.vertices, 'x'), y: extentOf(drawn.vertices, 'y') },
    origin: translateOf(element) ?? { x: 0, y: 0 },
    cell: { width, height },
    colour,
  };
}

/**
 * The `<pattern>` an element's `fill` points at.
 *
 * @param element - The filled element.
 * @returns The pattern, or `null` when the fill is not a pattern reference.
 */
function patternOf(element: Element): Element | null {
  const reference = /^url\(#(.+)\)$/.exec(element.getAttribute('fill') ?? '');
  if (!reference)
    return null;

  // Scanned rather than selected by id: an id goes into a selector unescaped
  // only if it happens to be a valid identifier, and `CSS.escape` is not
  // something this adapter can count on in every document it is handed.
  const scope = element.closest('svg') ?? element.parentElement;
  const patterns = Array.from(scope?.querySelectorAll('pattern') ?? []);
  return patterns.find(pattern => pattern.getAttribute('id') === reference[1]) ?? null;
}

/**
 * The area a closed outline encloses, by the shoelace formula.
 *
 * Taken as a magnitude, because the sign only says which way round the outline
 * was drawn.
 *
 * @param vertices - The outline's vertices, in drawing order.
 * @returns The area in square pixels.
 */
function polygonArea(vertices: readonly { x: number; y: number }[]): number {
  let twice = 0;
  for (let index = 0; index < vertices.length; index++) {
    const here = vertices[index];
    const next = vertices[(index + 1) % vertices.length];
    twice += here.x * next.y - next.x * here.y;
  }
  return Math.abs(twice) / 2;
}

/**
 * How far a set of vertices reaches along one axis.
 *
 * @param vertices - The vertices.
 * @param axis     - Which coordinate to measure.
 * @returns The extent in pixels.
 */
function extentOf(vertices: readonly { x: number; y: number }[], axis: 'x' | 'y'): number {
  const values = vertices.map(vertex => vertex[axis]);
  return Math.max(...values) - Math.min(...values);
}

/**
 * Reads a line or area mark, one series per drawn path.
 *
 * @param facet   - The mark's paths.
 * @param plot    - The conversion context.
 * @param type    - Which trace to emit.
 * @returns The layer, or `null` when no path could be parsed.
 */
function convertLine(
  facet: MarkFacet,
  plot: ConversionContext,
  type: TraceType.LINE | TraceType.AREA,
): ConvertedMark | ConvertedMark[] | null {
  // An `areaX` is an `areaY` on its side, and is read as one: its positions
  // are the layer's x, whichever way they run.
  const onItsSide = type === TraceType.AREA && facet.elements.some(growsAcross);
  const context = onItsSide ? transposed(plot) : plot;
  const { scales } = context;
  const series: LinePoint[][] = [];
  const elements: Element[][] = [];
  const legend: string[] = [];
  /** Each band's drawn edges in pixels, for deciding whether they stack. */
  const bands: { upper: number[]; lower: number[] }[] = [];
  /**
   * The convention the mark's curve draws, when it draws a staircase. One
   * mark has one curve, so the first path that says so answers for all of
   * them.
   */
  let stepDirection: StepDirection | undefined;

  // Parsed first, read second: whether a band's floor is the series below it
  // or a lower bound of its own is a question about the whole mark, and the
  // answer decides how each band's own value is read.
  const drawn: { elements: Element[]; path: ParsedPath; name: unknown }[] = [];
  let previous: Element | null = null;
  for (const element of facet.elements) {
    if (element.tagName.toLowerCase() !== 'path')
      continue;

    const name = valueAtColor(scales.color, strokeOrFill(element)) ?? context.pointNames.get(element) ?? null;
    const path = parsePathVertices(element, type === TraceType.AREA, onItsSide);
    const continues: boolean = type === TraceType.LINE && previous !== null && continuesLine(previous, element);
    previous = path === null ? null : element;
    if (path === null)
      continue;
    stepDirection ??= path.stepDirection;

    // A line whose colour changes along the way is drawn as a path per colour,
    // each starting on the sample the last one ended on. It is one line, and
    // read as its pieces it was several of two points each.
    const line = drawn[drawn.length - 1];
    if (continues && line) {
      const offset = line.path.vertices.length - 1;
      line.elements.push(element);
      line.path.vertices.push(...path.vertices.slice(1));
      line.path.gaps.push(...path.gaps.map(gap => ({ ...gap, after: gap.after + offset })));
      if (line.name !== name)
        line.name = null;
      continue;
    }

    drawn.push({ elements: [element], path, name });
    // Every parsed band counts towards the stack question, including one whose
    // vertices go on to invert to nothing and leave it with no points. Whether
    // the bands rest on one another is a fact about what was drawn, and a band
    // drawn on a scale that cannot invert it is still holding up the one above.
    // Collected before the reading rather than after it, which is a change from
    // when the two were one pass: such a band used to be invisible here.
    if (path.lower) {
      bands.push({
        upper: path.vertices.map(vertex => vertex.y),
        lower: path.lower.map(vertex => vertex.y),
      });
    }
  }

  // A stacked area draws two magnitudes per sample — the band's own height and
  // the running total its top edge traces — and `AreaTrace` announces the
  // second only when it is told the layer is stacked. Typed as a plain area the
  // values are right and half the chart's meaning is missing, because a reader
  // is never told what the bands add up to or what share this one is. The
  // totals are summed there rather than sent from here, which is what the
  // per-series values read off the band are.
  const stacked = type === TraceType.AREA && bandsStack(bands);
  /** The bands that are intervals, sample by sample. */
  const intervals: { point: ErrorBarPoint; element: Element }[][] = [];

  for (const { elements: own, path, name } of drawn) {
    // Subtracting the floor turns a stack's running total back into each
    // series' own value, and it says something quite different about a band
    // that stacks on nothing. A floor that follows the data is a lower bound —
    // a confidence band, a min/max range, a Bollinger band — and the distance
    // up to the ceiling is the interval's width, not a value: measured, a band
    // drawn at 8/12, 11/15, 9/13 and 13/17 announced a flat 4, which its own y
    // axis contradicts (#1092).
    //
    // So it is read by its two edges, and the line it surrounds, when there is
    // one, supplies the value.
    if (type === TraceType.AREA && !stacked && path.lower && !floorIsLevel(path.lower)) {
      const [element] = own;
      intervals.push(path.vertices.flatMap((vertex, index) => {
        const x = pathValue(scales.x, vertex.x, path.pixelError);
        const ends = [vertex.y, path.lower?.[index]?.y ?? Number.NaN]
          .map(pixel => toNumber(pathValue(scales.y, pixel, path.pixelError)));
        const [one, other] = ends;
        if (x === null || one === null || other === null)
          return [];
        const point = { x, yMin: Math.min(one, other), yMax: Math.max(one, other), ...(name === null ? {} : { z: String(name) }) };
        return [{ point, element }];
      }));
      continue;
    }

    const points: LinePoint[] = [];
    for (const [index, vertex] of path.vertices.entries()) {
      // Unlike a rect's x and y, a path's coordinates were rounded on the way
      // into the `d` attribute, so the inverted value is only good to the
      // quantum that rounding left. Reporting it in full would dress a rounded
      // pixel up as an exact measurement.
      const x = pathValue(scales.x, vertex.x, path.pixelError);
      const top = toNumber(pathValue(scales.y, vertex.y, path.pixelError));
      if (x === null || top === null)
        continue;

      // An area's value is the height of its band, not the height of its top
      // edge. The two agree only while the band sits on the baseline, and a
      // `fill` channel makes `Plot.areaY` stack by default — so the top edge is
      // then the running total and this series' own value appears nowhere else.
      // Read that way a three-series chart announced 180 for a series drawn
      // from 60.
      const floor = path.lower?.[index];
      const base = floor
        ? toNumber(pathValue(scales.y, floor.y, path.pixelError))
        : 0;
      if (base === null)
        continue;
      // Rounded to what the geometry supports, and against twice the quantum:
      // both edges were rounded on the way into the `d` attribute, so their
      // difference carries both errors. Without it a band of exactly 33 comes
      // back as 33.0001 — a rounded pixel presented as a measurement.
      const y = base === 0
        ? top
        : cleanToGeometry(top - base, scales.y, path.pixelError * 2);

      points.push({ x, y, ...(name !== null ? { z: String(name) } : {}) });
    }
    if (points.length === 0)
      continue;

    // Only where every vertex became a point, since a gap is placed by which
    // two vertices it falls between.
    const others = drawn.filter(one => one.path !== path).flatMap(one => one.path.vertices.map(vertex => vertex.x));
    series.push(points.length === path.vertices.length
      ? withGaps(points, path, scales.x, others)
      : points);
    elements.push(own);
    if (name !== null && !legend.includes(String(name)))
      legend.push(String(name));
  }

  const around = intervals.some(samples => samples.length > 0)
    ? [buildIntervalLayer(
        intervals.filter(samples => samples.length > 0),
        onItsSide ? Orientation.HORIZONTAL : Orientation.VERTICAL,
        plot,
      )]
    : [];
  if (series.length === 0)
    return around;

  const token = `L${plot.layerCount++}`;
  // The same question of a stacked area, asked per sample rather than per
  // column: bands that add to one at every x are a 100% area.
  const heights = series[0]?.map((_, sample) =>
    series.map(band => Number(band[sample]?.y))) ?? [];
  const normalized = stacked && columnsAreShares(heights, scales.y?.percent ? 100 : 1);
  if (normalized) {
    const scaled = toCategoryShares(series.map(band => band.map(point => Number(point.y))));
    for (const [band, values] of scaled.entries()) {
      for (const [sample, value] of values.entries())
        series[band][sample] = { ...series[band][sample], y: value };
    }
  }
  // A staircase is a step chart, which is navigated by transition rather than
  // by sample and described in runs. An area stays an area: its trace reads
  // the convention to tell a stepped band's risers from its samples, the way
  // `bindD3Area` does.
  const lineKind = normalized
    ? TraceType.NORMALIZED_AREA
    : stacked
      ? TraceType.STACKED_AREA
      : (type === TraceType.LINE && stepDirection !== undefined ? TraceType.STEP : type);
  // A precision-recall curve is drawn as a line, stepped or not, and keeps
  // the line's points and marks; only what is announced changes.
  const kind = type === TraceType.LINE && readsAsPrCurve(context, series)
    ? TraceType.PR_CURVE
    : lineKind;

  return [...around, {
    legend,
    layer: {
      id: token,
      type: kind,
      ...(onItsSide ? { orientation: Orientation.HORIZONTAL } : {}),
      ...(stepDirection !== undefined && kind !== TraceType.PR_CURVE ? { stepDirection } : {}),
      selectors: stampSeries(elements, context.containerId, token),
      axes: axisConfig(context),
      data: series,
    },
  }];
}

/**
 * Whether an area is filled across the page, as `areaX` draws it, rather than
 * up it: the two edges of its band then agree on y instead of on x.
 *
 * @param element - The area's `<path>`.
 * @returns True for an area on its side.
 */
function growsAcross(element: Element): boolean {
  const vertices = readPathData((element.getAttribute('d') ?? '').split(/(?!^)(?=M)/)[0])?.vertices ?? [];
  const last = vertices.length - 1;
  const agree = (axis: 'x' | 'y'): boolean => vertices.length > 3
    && vertices.every((vertex, index) => vertex[axis] === vertices[last - index][axis]);
  return agree('y') && !agree('x');
}

/** The context with its two axes exchanged. */
function transposed(context: ConversionContext): ConversionContext {
  const { scales, axes, temporal } = context;
  return {
    ...context,
    scales: { ...scales, x: scales.y, y: scales.x },
    axes: { ...axes, x: axes.y, y: axes.x },
    temporal: { x: temporal.y, y: temporal.x },
  };
}

/**
 * Whether a path carries on the line the one before it was drawing.
 *
 * @param before - The earlier path of the mark.
 * @param after  - The path drawn next.
 * @returns True when the later one starts on the sample the earlier ended on.
 */
function continuesLine(before: Element, after: Element): boolean {
  const last = datumIndices(before)?.slice(-1)[0];
  return last !== undefined && last >= 0 && last === datumIndices(after)?.[0];
}

/** How unevenly spaced a series may be and still say where a sample is missing. */
const SPACING_TOLERANCE = 0.15;

/**
 * Puts a series' missing readings back between the ones that were drawn.
 *
 * Plot breaks a line at a missing value and binds a `-1` where the sample was,
 * so how many are missing and between which two is known. Where along the axis
 * they stood is not drawn, and is answered only from something that says so:
 * the categories of a discrete axis, the samples another line of the mark has
 * there, or the even spacing of the series itself, a month of 28 days counting
 * as even. A gap none of those places is left as the break between two
 * readings rather than being given a position nobody drew.
 *
 * @param points - The series' readings.
 * @param path   - The path they were read from.
 * @param scale  - The x scale.
 * @param others - The x pixels the mark's other series have samples at.
 * @returns The readings, with a `null` one for every missing sample placed.
 */
function withGaps(
  points: LinePoint[],
  path: ParsedPath,
  scale: PlotScale | undefined,
  others: readonly number[],
): LinePoint[] {
  const filled = [...points];
  // Last gap first, so that an insertion moves no index still to be used.
  for (const { after, count } of [...path.gaps].reverse()) {
    const next = after + 1;
    const places = missingPositions(points, path, scale, others, after, next, count);
    filled.splice(next, 0, ...places.map(x => ({
      x,
      y: null,
      ...(points[after].z === undefined ? {} : { z: points[after].z }),
    })));
  }
  return filled;
}

/**
 * Where the samples missing between two readings stood, when something says.
 *
 * @param points - The series' readings.
 * @param path   - The path they were read from.
 * @param scale  - The x scale.
 * @param others - The x pixels the mark's other series have samples at.
 * @param after  - Index of the reading before the gap.
 * @param next   - Index of the reading after it.
 * @param count  - How many samples are missing.
 * @returns One position per missing sample, or none.
 */
function missingPositions(
  points: readonly LinePoint[],
  path: ParsedPath,
  scale: PlotScale | undefined,
  others: readonly number[],
  after: number,
  next: number,
  count: number,
): (string | number)[] {
  const [from, to] = [points[after].x, points[next].x];
  if (isDiscrete(scale)) {
    const categories = scale?.domain.map(asKey) ?? [];
    const between = categories.slice(categories.indexOf(from) + 1, categories.indexOf(to));
    return between.length === count ? between : [];
  }
  if (typeof from !== 'number' || typeof to !== 'number')
    return [];

  const [left, right] = [path.vertices[after].x, path.vertices[next].x];
  const shared = [...new Set(others)]
    .filter(pixel => (pixel - left) * (pixel - right) < 0)
    .sort((a, b) => (a - b) * Math.sign(right - left));
  if (shared.length === count) {
    const places = shared.map(pixel => pathValue(scale, pixel, path.pixelError));
    return places.every(place => place !== null) ? places : [];
  }

  const steps = points.slice(1)
    .map((point, index) => Number(point.x) - Number(points[index].x))
    .filter((_, index) => !path.gaps.some(gap => gap.after === index))
    .sort((a, b) => a - b);
  const step = steps[Math.floor(steps.length / 2)];
  const spacing = (to - from) / (count + 1);
  if (step === undefined || !(Math.abs(spacing - step) <= Math.abs(step) * SPACING_TOLERANCE))
    return [];
  return Array.from({ length: count }, (_, index) => {
    const place = from + spacing * (index + 1);
    return isTemporal(scale)
      ? snapTime(place, Math.abs(step) * SPACING_TOLERANCE, scale?.type === 'utc').time
      : cleanToGeometry(place, scale, path.pixelError);
  });
}

/**
 * Whether a channel's axis label is exactly one rate, case aside.
 *
 * @param label - The axis label, with Plot's direction arrow already removed
 * @param rate - The rate's name, in lower case
 * @returns True when the label names that rate and nothing else
 */
function namesRate(label: string | undefined, rate: string): boolean {
  return typeof label === 'string' && label.trim().toLowerCase() === rate;
}

/**
 * Whether a line mark draws a precision-recall curve: recall along x and
 * precision up y, every point a fraction of one.
 *
 * Plot has no such mark -- scikit-learn's curve redrawn in Plot is a
 * `Plot.line` over two columns -- so it is either said, through
 * `markTypes: { line: TraceType.PR_CURVE }`, or read off the two axis
 * labels, which Plot writes from the channels' field names: `recall` on x and
 * `precision` on y, the reading the Vega-Lite adapter gives the same chart.
 * Either way every point has to be a number from 0 to 1 on both axes, which a
 * rate is and a percentage is not; anything less keeps the line reading,
 * which is never wrong about a line.
 *
 * @param context - The conversion context, for the option and the labels
 * @param series - The line's points, one array per series
 * @returns True for a precision-recall curve
 */
function readsAsPrCurve(context: ConversionContext, series: LinePoint[][]): boolean {
  const declared = context.markTypes.line === TraceType.PR_CURVE;
  const named = namesRate(context.axes.x, 'recall') && namesRate(context.axes.y, 'precision');
  if (!declared && !named)
    return false;
  const isRate = (value: unknown): boolean =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
  return series.length > 0 && series.every(points =>
    points.length > 0 && points.every(point => isRate(point.x) && isRate(point.y)));
}

/**
 * Assembles bar-shaped data into a plain or a stacked layer.
 *
 * @param data        - The mark's data, in draw order.
 * @param context     - The conversion context.
 * @param orientation - Which axis carries the magnitude.
 * @param plainType   - The trace to emit when the bars do not stack.
 * @returns The layer and its series names.
 */
function buildBarLayer(
  data: MarkDatum[],
  context: ConversionContext,
  orientation: Orientation,
  plainType: TraceType.BAR | TraceType.DOT,
): ConvertedMark {
  const token = `L${context.layerCount++}`;
  const seriesNames = uniqueInOrder(
    data.map(datum => datum.series).filter((name): name is string => name !== undefined),
  );
  // Only bars stack. A dot mark split by colour is a Cleveland dot plot with
  // groups, and typing it `stacked_bar` both announces it as the wrong chart
  // and loses its highlight — a segmented layer resolves its marks as rects or
  // paths, and a dot draws neither.
  const grid = plainType === TraceType.BAR && seriesNames.length > 1
    ? stackedGrid(data, seriesNames, orientation)
    : null;

  if (!grid) {
    // Along the axis rather than in the order Plot drew them, so the arrow keys
    // sweep the chart the way it looks. Plot draws in data order, which a
    // `sort` option makes something else entirely.
    const ordered = orderAlongAxis(data, orientation);
    const points: BarPoint[] = ordered.map(datum =>
      placePoint(datum.x, datum.y, orientation));
    return {
      legend: [],
      layer: {
        id: token,
        type: plainType,
        orientation,
        selectors: stampLayer(ordered.map(datum => datum.element), context.containerId, token),
        axes: axisConfig(context),
        data: points,
      },
    };
  }

  // Document order now runs series by series across the categories, which is
  // what `order: 'row'` names — and it is true by construction rather than by
  // inspection, so there is no draw order Plot can produce that this misreads.
  orderElements(grid.elements);

  // A 100% stack is the same grid with every column adding to one. Read as a
  // plain stack it announces fractions and never says they are parts of a
  // whole, so the shares are pinned to a hundred here the way the Recharts,
  // Vega-Lite, amCharts and Frappe adapters do — `NORMALIZED` divides nothing
  // itself.
  const horizontal = orientation === Orientation.HORIZONTAL;
  const magnitude = (point: SegmentedPoint): number =>
    Number(horizontal ? point.x : point.y);
  const columns = grid.rows[0]?.map((_, column) =>
    grid.rows.map(row => magnitude(row[column]))) ?? [];
  const valueScale = horizontal ? context.scales.x : context.scales.y;
  const shares = columnsAreShares(columns, valueScale?.percent ? 100 : 1);

  return {
    legend: seriesNames,
    layer: {
      id: token,
      type: shares ? TraceType.NORMALIZED : TraceType.STACKED,
      orientation,
      // A cell nothing was drawn for reads as zero, which is also what a segment
      // of zero reads as, and Plot draws a flat rect for that one. Counting
      // elements cannot tell the two apart, so once a cell is missing each is
      // named outright.
      ...(grid.elements.length === grid.cells.flat().length
        ? {
            selectors: stampLayer(grid.elements, context.containerId, token),
            domMapping: { order: 'row' as const },
          }
        : {
            selectors: grid.cells.map((row, r) => row.map((element, c) =>
              element && stampLayer([element], context.containerId, `${token}-${r}-${c}`))),
          }),
      axes: axisConfig(context),
      data: shares ? toSegmentedShares(grid.rows, horizontal) : grid.rows,
    },
  };
}

/**
 * Whether a stack's columns each add up to one — that is, whether it is a 100%
 * chart rather than an ordinary stack.
 *
 * `Plot.stackY({ offset: 'normalize' })` divides before it draws, so the values
 * that come back out of the pixels are already shares. Read as a plain stack
 * they are announced as fractions of one, and the reader is never told the
 * columns are parts of a whole.
 *
 * The test is on the values rather than on the scale. A y domain of exactly
 * `[0, 1]` looks like the obvious signal and is not one: an author who widens
 * it for headroom (`y: { domain: [0, 1.2] }`) draws a 100% chart whose domain
 * is not `[0, 1]` and whose columns do not span the frame, and the domain test
 * misses it. Summing the columns catches that chart and needs nothing else.
 *
 * It does not separate Plot's own normalization from an author who divided
 * their numbers first, and there is nothing there to separate: both are a
 * chart of shares, and {@link toCategoryShares} is idempotent in proportion,
 * so `0.3`/`0.7` and Plot's `0.75`/`0.25` both come out as percentages of a
 * hundred.
 *
 * A share is never negative. The two sides of a population pyramid can add up
 * to one by coincidence, and are not parts of anything.
 *
 * @param columns - The stack's magnitudes, as `[column][segment]`.
 * @param whole   - What a whole column adds up to: one, or a hundred on a scale
 *                  Plot was told to draw in percent.
 * @returns True when every column sums to the whole.
 */
function columnsAreShares(columns: readonly number[][], whole: number): boolean {
  if (columns.length === 0)
    return false;
  return columns.every((column) => {
    if (column.some(value => !Number.isFinite(value) || value < 0))
      return false;
    const total = column.reduce((sum, value) => sum + value, 0);
    // Loose enough for the float noise of inverting a pixel, tight enough that
    // a stack of counts is never mistaken for one of shares: the nearest
    // whole-number total is two.
    return Math.abs(total / whole - 1) < 1e-6;
  });
}

/**
 * Whether an area's floor is a base it was given rather than data of its own.
 *
 * A level floor is one the chart chose: the baseline, which `Plot.areaY` draws
 * at the value zero whatever the y domain says — measured on 0.6.17 at pixel
 * 486.667 for a domain of `[5, 20]` whose range ends at 370, off the frame and
 * inverting to exactly zero — or a constant `y1`, which is the same thing at a
 * different height. Either way the band's height is a magnitude above a base,
 * which is what the reading announces.
 *
 * A floor that moves is following something. Given `y1` and `y2` off the data
 * an area is an interval, and its floor traces the lower bound sample by
 * sample — so the height is the width of that interval and not a value.
 *
 * The one case this cannot separate is a genuine interval around a flat
 * series, whose lower bound is constant and so looks exactly like a chosen
 * base. Nothing in the drawing tells those apart, which is where the test
 * stops rather than where it guesses.
 *
 * Compared exactly, unlike {@link bandsStack}, which needs a pixel of slack
 * because it compares two *different* paths' edges and Plot offsets a stroked
 * mark by half a pixel. There is nothing to absorb inside one path: a floor's
 * vertices are read from the `d` attribute rather than computed, so Plot's
 * output rounding has already erased any noise below the quantum. Measured on
 * 0.6.17, a `y1` of `1/3`, of `Math.PI`, of `-2.7`, one alternating between
 * `0.1 + 0.2` and `0.3`, and one stepping by `1e-9` all write the same number
 * at every vertex; a `y1` stepping by `0.4` writes `314 328 342 356 370`. A
 * floor either does not move or moves in whole pixels, so slack here would
 * only admit a band whose bound moves too little to see.
 *
 * @param floor - The band's lower edge, in pixels.
 * @returns True when every floor vertex sits at one height.
 */
function floorIsLevel(floor: readonly { x: number; y: number }[]): boolean {
  return floor.every(vertex => vertex.y === floor[0].y);
}

/**
 * Whether a mark's area bands rest on one another.
 *
 * `Plot.areaY` stacks by default when a `fill` splits it, but bands given their
 * own `y1` and `y2` are independent and may overlap — and the difference is not
 * cosmetic. A stacked layer makes `AreaTrace` announce a running total and each
 * band's share of it, so calling an independent set stacked hands a reader a
 * total of things that were never added together.
 *
 * The drawn edges answer it outright: bands stack exactly when each one's floor
 * is the previous one's ceiling. Comparing the pixels rather than the inverted
 * values keeps the tolerance in the units the question is about — a pixel — and
 * a band's floor is the very edge the one below it drew.
 *
 * @param bands - Each band's upper and lower edge, in pixels, in draw order.
 * @returns True when every band after the first sits on the one before it.
 */
function bandsStack(bands: readonly { upper: number[]; lower: number[] }[]): boolean {
  if (bands.length < 2)
    return false;
  for (let index = 1; index < bands.length; index++) {
    const floor = bands[index].lower;
    const ceiling = bands[index - 1].upper;
    if (floor.length !== ceiling.length)
      return false;
    if (floor.some((pixel, at) => Math.abs(pixel - ceiling[at]) > 1))
      return false;
  }
  return true;
}

/**
 * Puts a category and its value on the axes MAIDR reads them from.
 *
 * A trace does not infer which of a point's coordinates is the measurement; it
 * is told by the layer's orientation and reads that axis. `AbstractBarPlot`
 * takes the value from `point.y` when the layer is vertical and from `point.x`
 * when it is horizontal (`src/model/bar.ts`), and `SegmentedTrace` names the
 * category off the opposite one. So a horizontal layer is not a vertical layer
 * with a flag on it: its points are transposed.
 *
 * Emitting them the same way round for both — which this adapter did — leaves a
 * horizontal chart looking bound and reading as nothing at all: `Number('Mon')`
 * is `NaN`, so there is no sonification, no braille, and the description
 * reports its minimum and maximum as missing. Nothing about that is visible in
 * the schema on its own, which is why the layers this builds are checked
 * against the real traces in `test/adapters/observable/traceContract.test.ts`
 * rather than against an expected shape.
 *
 * @param category    - The value on the categorical axis.
 * @param value       - The measurement.
 * @param orientation - Which way the layer runs.
 * @returns The point, with each figure on the axis its trace reads it from.
 */
function placePoint(
  category: string | number,
  value: number,
  orientation: Orientation,
): BarPoint {
  return orientation === Orientation.VERTICAL
    ? { x: category, y: value }
    : { x: value, y: category };
}

/**
 * Arranges a split mark's segments into MAIDR's series-by-category grid.
 *
 * Two orders have to agree here, and neither can be assumed. The categories are
 * ordered along the axis, because that is the order a reader arrows through
 * them — Plot draws in the order the data arrived, which for a stack out of a
 * database is whatever the rows were sorted by. The elements are then listed in
 * the order the grid reads, so the caller can move the DOM to match; a cell
 * with no segment contributes a zero and a `null` cell.
 *
 * @param data        - The mark's segments, as read.
 * @param seriesNames - The series, in first-drawn order.
 * @param orientation - Which axis carries the categories.
 * @returns The grid and the elements it describes, or `null` when the segments
 *          do not form one — which is not an error, only a plain bar chart.
 */
function stackedGrid(
  data: MarkDatum[],
  seriesNames: string[],
  orientation: Orientation,
): { rows: SegmentedPoint[][]; elements: Element[]; cells: (Element | null)[][] } | null {
  const categories = categoriesAlongAxis(data, orientation);
  if (data.length <= categories.length)
    return null;

  // Two segments sharing a category and a series are two rows of the author's
  // data that the stack transform did not aggregate. The grid has one cell for
  // them and the mark has two rects, so the counts diverge and every later
  // highlight shifts by one. A plain bar layer reads all of them, in order.
  const seen = new Set<string>();
  for (const datum of data) {
    const key = `${String(datum.series)}\u0000${String(datum.x)}`;
    if (seen.has(key))
      return null;
    seen.add(key);
  }

  // Reading this as a stack means moving its segments into the grid's order,
  // and moving a sibling changes what is painted over what. A real stack's
  // segments meet without overlapping, so a mark whose segments do overlap is
  // not one, and is left to the plain bar path — which keeps draw order and
  // repaints nothing.
  if (anyOverlap(data.map(datum => datum.element)))
    return null;

  const rows: SegmentedPoint[][] = [];
  const elements: Element[] = [];
  const cells: (Element | null)[][] = [];
  for (const name of seriesNames) {
    const row: SegmentedPoint[] = [];
    const cellRow: (Element | null)[] = [];
    for (const category of categories) {
      const match = data.find(datum => datum.series === name && datum.x === category);
      row.push({
        ...placePoint(category, match?.y ?? 0, orientation),
        z: name,
        ...binOf(data.find(datum => datum.x === category), orientation),
      });
      cellRow.push(match?.element ?? null);
      if (match)
        elements.push(match.element);
    }
    rows.push(row);
    cells.push(cellRow);
  }

  return { rows, elements, cells };
}

/**
 * The bin a stacked histogram's column covers, on the axis it is binned along.
 *
 * @param datum       - Any segment of the column.
 * @param orientation - Which way the bars run.
 * @returns The bin's two edges, or nothing for a column that is a category.
 */
function binOf(
  datum: MarkDatum | undefined,
  orientation: Orientation,
): Pick<SegmentedPoint, 'xMin' | 'xMax' | 'yMin' | 'yMax'> {
  if (datum?.xMin === undefined || datum.xMax === undefined)
    return {};
  return orientation === Orientation.VERTICAL
    ? { xMin: datum.xMin, xMax: datum.xMax }
    : { yMin: datum.xMin, yMax: datum.xMax };
}

/**
 * Puts a mark's data in the order a reader arrows through it, moving the
 * elements to match.
 *
 * Reordering is skipped when any two of the mark's elements overlap: moving a
 * sibling changes what is painted over what, which is invisible for marks that
 * tile — bars, bins, a Cleveland dot plot — and is not for ones that do not.
 * The data then stays in draw order, where it still lines up with the elements.
 *
 * @param data        - The mark's data, in draw order.
 * @param orientation - Which axis carries the categories.
 * @returns The data, ordered along the axis where that is safe.
 */
function orderAlongAxis(data: MarkDatum[], orientation: Orientation): MarkDatum[] {
  if (data.length < 2 || anyOverlap(data.map(datum => datum.element)))
    return data;

  const ordered = [...data].sort((a, b) =>
    markPosition(a.element, orientation) - markPosition(b.element, orientation));
  orderElements(ordered.map(datum => datum.element));
  return ordered;
}

/**
 * Whether any two of a mark's elements overlap on screen.
 *
 * @param elements - The mark's elements.
 * @returns True when two rectangles intersect.
 */
function anyOverlap(elements: readonly Element[]): boolean {
  const boxes = elements.map(bounds).filter((box): box is Bounds => box !== null);
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      if (boxes[i].x1 > boxes[j].x0 && boxes[j].x1 > boxes[i].x0
        && boxes[i].y1 > boxes[j].y0 && boxes[j].y1 > boxes[i].y0) {
        return true;
      }
    }
  }
  return false;
}

/** A drawn element's bounding box. */
interface Bounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * A rect's bounding box, or `null` for anything else.
 *
 * Only rects are measured: they are the marks whose paint order the reordering
 * could change, and the only ones whose extent is readable without a layout.
 *
 * @param element - The element to measure.
 * @returns Its box, or `null`.
 */
function bounds(element: Element): Bounds | null {
  const x = attributeNumber(element, 'x');
  const y = attributeNumber(element, 'y');
  const width = attributeNumber(element, 'width');
  const height = attributeNumber(element, 'height');
  if (x === null || y === null || width === null || height === null)
    return null;
  return { x0: x, y0: y, x1: x + width, y1: y + height };
}

/**
 * The categories of a split mark, ordered the way a reader arrows through them
 * rather than by when they were drawn.
 *
 * @param data        - The mark's segments, as read.
 * @param orientation - Which axis carries the categories.
 * @returns Each distinct category once, in axis order.
 */
function categoriesAlongAxis(
  data: MarkDatum[],
  orientation: Orientation,
): (string | number)[] {
  const positions = new Map<string | number, number>();
  for (const datum of data) {
    const pixel = markPosition(datum.element, orientation);
    const known = positions.get(datum.x);
    if (known === undefined || pixel < known)
      positions.set(datum.x, pixel);
  }
  const entries = [...positions.entries()];
  // Numeric categories are bins, and bins read low to high whichever way the
  // axis points. A horizontal chart draws its first band at the top, so
  // ordering those by pixel would announce the largest bin first.
  if (entries.every(([category]) => typeof category === 'number'))
    entries.sort((a, b) => (a[0] as number) - (b[0] as number));
  else
    entries.sort((a, b) => a[1] - b[1]);
  return entries.map(([category]) => category);
}

/**
 * Where a mark's element sits along the axis its categories run on.
 *
 * A vertical bar's categories are spaced across x and a horizontal bar's down
 * y, so reading the wrong one would order every category by its *value*.
 *
 * @param element     - The mark's element.
 * @param orientation - Which axis carries the categories.
 * @returns Its position in pixels along that axis.
 */
function markPosition(element: Element, orientation: Orientation): number {
  const vertical = orientation === Orientation.VERTICAL;
  const names = vertical ? (['x', 'cx'] as const) : (['y', 'cy'] as const);
  const attribute = attributeNumber(element, names[0]) ?? attributeNumber(element, names[1]);
  if (attribute !== null)
    return attribute;
  // Plot draws a dot as a `<circle>` only for the default symbol; every other
  // one is a `<path>` put in place by a transform. Reading zero for those would
  // collapse every category to the same position and fall back to draw order.
  const centre = dotCentre(element);
  if (centre)
    return vertical ? centre.x : centre.y;
  return 0;
}

/**
 * Reads one rectangle as a datum.
 *
 * @param element     - The `<rect>`.
 * @param scales      - The plot's scales.
 * @param orientation - Which axis carries the magnitude.
 * @param categorical - Whether the base axis is a band scale.
 * @returns The datum, or `null` when the rect cannot be read.
 */
function readRectDatum(
  element: Element,
  scales: PlotScales,
  orientation: Orientation,
  categorical: boolean,
): MarkDatum | null {
  const x = attributeNumber(element, 'x');
  const y = attributeNumber(element, 'y');
  const width = attributeNumber(element, 'width');
  const height = attributeNumber(element, 'height');
  if (x === null || y === null || width === null || height === null)
    return null;

  const series = valueAtColor(scales.color, strokeOrFill(element));
  const seriesField = series === null ? {} : { series: String(series) };

  if (orientation === Orientation.VERTICAL) {
    const upper = toNumber(valueAtPixel(scales.y, y));
    const lower = toNumber(valueAtPixel(scales.y, y + height));
    if (upper === null || lower === null)
      return null;
    const base = categorical
      ? valueAtPixel(scales.x, x + width / 2)
      : toNumber(valueAtPixel(scales.x, x + width / 2));
    if (base === null)
      return null;

    return {
      element,
      x: base,
      y: signedMagnitude(upper, lower),
      yMin: Math.min(upper, lower),
      yMax: Math.max(upper, lower),
      // Ordered rather than left-then-right: a reversed x axis draws the
      // interval's larger value at the smaller pixel, and a bin that reports a
      // minimum above its maximum reads as an empty range.
      ...(categorical ? {} : binEdgesAlong(scales.x, x, width)),
      ...seriesField,
    };
  }

  const right = toNumber(valueAtPixel(scales.x, x + width));
  const left = toNumber(valueAtPixel(scales.x, x));
  const base = categorical
    ? valueAtPixel(scales.y, y + height / 2)
    : toNumber(valueAtPixel(scales.y, y + height / 2));
  if (right === null || left === null || base === null)
    return null;

  return {
    element,
    x: base,
    y: signedMagnitude(right, left),
    yMin: Math.min(left, right),
    yMax: Math.max(left, right),
    // A horizontal histogram bins along y, so that is where its intervals are.
    ...(categorical ? {} : binEdgesAlong(scales.y, y, height)),
    ...seriesField,
  };
}

/**
 * Reads one dot as a datum on a categorical axis.
 *
 * @param element     - The dot's element.
 * @param scales      - The plot's scales.
 * @param orientation - Which axis carries the magnitude.
 * @param centre      - The dot's centre in pixels.
 * @param centre.x    - Its horizontal position.
 * @param centre.y    - Its vertical position.
 * @returns The datum, or `null` when either coordinate cannot be read.
 */
function readPointDatum(
  element: Element,
  scales: PlotScales,
  orientation: Orientation,
  centre: { x: number; y: number },
): MarkDatum | null {
  const isVertical = orientation === Orientation.VERTICAL;
  const base = valueAtPixel(isVertical ? scales.x : scales.y, isVertical ? centre.x : centre.y);
  const magnitude = toNumber(
    valueAtPixel(isVertical ? scales.y : scales.x, isVertical ? centre.y : centre.x),
  );
  if (base === null || magnitude === null)
    return null;

  const series = valueAtColor(scales.color, strokeOrFill(element));
  return {
    element,
    x: base,
    y: magnitude,
    ...(series === null ? {} : { series: String(series) }),
  };
}

/**
 * The value a bar of the given extent encodes.
 *
 * A bar is drawn between a baseline and its value, so the value is the end
 * that is not the baseline — and for a stacked segment, the distance between
 * the two ends, signed by which side of zero it sits on.
 *
 * @param upper - The greater of the two ends, in data units.
 * @param lower - The lesser.
 * @returns The signed value.
 */
function signedMagnitude(upper: number, lower: number): number {
  const magnitude = Math.abs(upper - lower);
  // Which side of zero the bar was drawn on, not which of its two ends landed
  // on the smaller pixel. Those agree only while the axis runs the usual way:
  // `y: {reverse: true}`, or an explicitly descending domain, puts the bar's
  // near-zero end at the top and its negative end at the bottom, and reading
  // the sign off pixel order then announced a budget cut of 4.2 as a gain of
  // 4.2 — with the sonified pitch and the reported range wrong to match.
  const away = Math.abs(upper) >= Math.abs(lower) ? upper : lower;
  return away < 0 ? -magnitude : magnitude;
}

/**
 * Decides which axis of a bar-shaped mark carries its magnitude.
 *
 * @param scales - The plot's scales.
 * @returns The orientation, or `null` when neither axis is categorical.
 */
function barOrientation(scales: PlotScales): Orientation | null {
  if (isDiscrete(scales.x) && isContinuous(scales.y))
    return Orientation.VERTICAL;
  if (isDiscrete(scales.y) && isContinuous(scales.x))
    return Orientation.HORIZONTAL;
  return null;
}

/**
 * How far apart a label and the point it names may sit and still be paired.
 *
 * Plot writes a label's position into the same `transform` it writes the
 * point's, so the two coincide exactly -- a `dy` offset is applied when the
 * text is laid out, not to the transform. Measured on a `Plot.dot` +
 * `Plot.text` scatter with `dy: -8`: both marks at `translate(40,238.376)`.
 * The tolerance is here for the half-pixel Plot nudges stroked marks by,
 * not because anything is expected to be further off than that.
 */
const LABEL_TOLERANCE = 1;

/**
 * Pairs each `text` mark that labels another mark with what it labels.
 *
 * `Plot.text` draws a labelled scatter on its own, and it also draws the
 * labels *of* another mark -- `Plot.tree` is four marks, of which two are
 * `text` sitting exactly on the `dot` it drew for each node. Read
 * independently the second case emits a second and third series at the same
 * coordinates as the first, so a five-node tree becomes three layers a
 * reader has to walk separately to learn one thing.
 *
 * Position is what tells them apart, and it tells them apart exactly:
 * Plot writes the label's transform from the same channel it writes the
 * point's, so a label of a mark lands on it. A `Plot.text` that is its own
 * series has no mark under it to land on.
 *
 * The names travel onto the labelled mark rather than the `text` group
 * being merely dropped, so a `Plot.dot` + `Plot.text` scatter -- the
 * ordinary way to draw one -- reads as one named series rather than as an
 * unnamed one beside a nameless duplicate.
 *
 * Compared facet by facet, through `splitFacets`, because a faceted mark's
 * own children are per-facet wrappers rather than the elements it drew.
 * Reading positions off those compares the *facets'* offsets, which
 * coincide between any two marks faceted alike -- so every pairing appears
 * to succeed, the `text` group is claimed, and the names are keyed by
 * wrappers that nothing ever looks up. Measured: a faceted `Plot.dot` +
 * `Plot.text` came out as one unnamed layer per panel, having lost the
 * names rather than duplicated them.
 *
 * @param groups - The plot's mark groups, in draw order.
 * @returns The `text` groups to skip, and the names they give away.
 */
export function labelOverlays(
  groups: readonly { label: string; group: Element }[],
): { claimed: Set<number>; names: Map<Element, string> } {
  const claimed = new Set<number>();
  const names = new Map<Element, string>();

  groups.forEach(({ label, group }, index) => {
    if (label !== 'text')
      return;
    const labelFacets = splitFacets(group);
    if (labelFacets.every(facet => facet.elements.length === 0))
      return;

    for (const [target, entry] of groups.entries()) {
      if (target === index || entry.label === 'text')
        continue;
      const pointFacets = splitFacets(entry.group);
      if (pointFacets.length !== labelFacets.length)
        continue;

      const paired = new Map<Element, string>();
      const everyFacetPairs = labelFacets.every((facet, at) =>
        pairLabels(facet.elements, pointFacets[at].elements, paired));
      if (!everyFacetPairs)
        continue;
      // A number beside a line's end is its last value and not its name.
      if (entry.label === 'line' && [...paired.values()].some(name => numbersIn(name).length > 0 && /^[-\u2212\d.,%\s]+$/.test(name)))
        continue;

      claimed.add(index);
      for (const [element, name] of paired)
        names.set(element, name);
      break;
    }
  });

  return { claimed, names };
}

/**
 * Where a label of an element may stand: on a dot, in the middle of a cell, or
 * at either end of a line.
 *
 * @param element - An element of the labelled mark.
 * @returns The places in pixels.
 */
function labelledPlaces(element: Element): { x: number; y: number }[] {
  const centre = dotCentre(element);
  if (centre)
    return [centre];
  if (element.closest('g[aria-label="cell"]')) {
    const middle = imageCentre(element);
    return middle ? [middle] : [];
  }
  if (isPath(element) && element.closest('g[aria-label="line"], g[aria-label="link"], g[aria-label="arrow"]')) {
    const vertices = readPathData(element.getAttribute('d') ?? '')?.vertices ?? [];
    return vertices.length > 1 ? [vertices[vertices.length - 1], vertices[0]] : [];
  }
  return [];
}

/**
 * Matches every label in one facet to a point of its own in another.
 *
 * @param labels - The `text` elements drawn in the facet.
 * @param points - The elements of the mark they might label.
 * @param into   - Collects the name each matched point is given.
 * @returns True when every label found a point of its own.
 */
function pairLabels(
  labels: readonly Element[],
  points: readonly Element[],
  into: Map<Element, string>,
): boolean {
  const centres = points.flatMap(element =>
    labelledPlaces(element).map(place => ({ element, ...place })));

  const taken = new Set<Element>();
  for (const element of labels) {
    const at = dotCentre(element);
    if (at === null)
      return false;
    const match = centres.find(point => !taken.has(point.element)
      && Math.abs(point.x - at.x) <= LABEL_TOLERANCE
      && Math.abs(point.y - at.y) <= LABEL_TOLERANCE);
    if (!match)
      return false;
    taken.add(match.element);
    const name = markName(element);
    if (name !== null)
      into.set(match.element, name);
  }

  // Every label had to find a point of its own. One that did not is a series
  // in its own right that happens to pass near another mark.
  return labels.length > 0;
}

/** The distinct values of a list, in the order they first appear. */
function uniqueInOrder<T>(values: T[]): T[] {
  const seen: T[] = [];
  for (const value of values) {
    if (!seen.includes(value))
      seen.push(value);
  }
  return seen;
}
