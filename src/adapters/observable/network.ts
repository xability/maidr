/**
 * Reads `link` and `arrow` marks whose ends stand anywhere on the plot: as a
 * graph where they meet, and as separate lines from one place to another where
 * they do not.
 *
 * Plot writes where a link starts and ends and nothing about what stands
 * there, so the nodes are the places the links meet at. A place is named by
 * the dot, text or image drawn on it, and otherwise by its position.
 */

import type { DirectedGraphPoint, LinePoint, NetworkNodePoint, NetworkPoint } from '@type/grammar';
import type { ConversionContext, ConvertedMark } from './context';
import type { MarkFacet } from './introspect';
import type { PlotScales } from './types';
import { TraceType } from '@type/grammar';
import { colorReader } from './color';
import { axisConfig, dateFormat } from './context';
import { attributeNumber, dotCentre, firstSubpathEnds, imageCentre, isPath, markName, pathValue } from './geometry';
import { findMarkGroups, splitFacets } from './introspect';
import { isMap, mapPlace, placeAxes } from './maps';
import { isContinuous, isTemporal, toNumber, valueAtColor } from './scales';
import { NODE_ATTRIBUTE, stampLayer, stampSeries } from './selectors';

/** How far apart two readings of one place may be, in pixels. */
const SAME_PLACE = 0.5;

/** How far short of its node a link may stop, as `inset` makes it. */
const LONGEST_INSET = 30;

/** Half the quantum a path's coordinates are written at. */
const PIXEL_ERROR = 0.0005;

/** The marks that draw something standing at a place. */
const SPOT_MARKS = ['dot', 'image', 'text'];

/** A point in pixels. */
interface Point {
  x: number;
  y: number;
}

/** One link, as drawn. */
export interface DrawnLink {
  element: Element;
  from: Point;
  to: Point;
  pixelError: number;
}

/** A place links may meet at. */
export interface Spot extends Point {
  name: string | null;
  /** The mark drawn at it, unless that is only its label. */
  element?: Element;
}

/**
 * Reads links that meet as a graph, and links that do not as lines.
 *
 * @param facet    - The mark's paths within one facet.
 * @param context  - The conversion context.
 * @param directed - Whether the links point from one end to the other.
 * @returns The layer, or `null` when a link has no two ends to read.
 */
export function convertNetwork(facet: MarkFacet, context: ConversionContext, directed: boolean): ConvertedMark | null {
  const links: DrawnLink[] = [];
  for (const element of facet.elements.filter(isPath)) {
    const ends = firstSubpathEnds(element.getAttribute('d') ?? '', true);
    if (!ends)
      return null;
    links.push({ element, ...ends });
  }
  return joinLinks(links, facet, context, directed);
}

/**
 * Reads links whose ends are known; see {@link convertNetwork}.
 *
 * @param links    - The links.
 * @param facet    - The facet they are drawn in.
 * @param context  - The conversion context.
 * @param directed - Whether the links point from one end to the other.
 * @returns The layer, or `null` when there are none.
 */
export function joinLinks(
  links: readonly DrawnLink[],
  facet: MarkFacet,
  context: ConversionContext,
  directed: boolean,
): ConvertedMark | null {
  if (links.length === 0)
    return null;

  const spots = spotsOf(facet, context);
  const used: Spot[] = [];
  let meetings = 0;
  /** The node a link's end belongs to. */
  const nodeAt = (end: Point): Spot => {
    const at = (spot: Spot): number => Math.hypot(spot.x - end.x, spot.y - end.y);
    const known = used.find(spot => at(spot) <= SAME_PLACE);
    // A link of an `inset` stops short of the dot it runs to. A label is no
    // such sign: it may be written beside a link that ends in the open.
    const nearest = known ?? spots
      .filter(spot => at(spot) <= (spot.element ? LONGEST_INSET : SAME_PLACE))
      .reduce<Spot | null>((best, spot) => (best === null || at(spot) < at(best) ? spot : best), null)
      ?? { ...end, name: null };
    if (used.includes(nearest))
      meetings++;
    else
      used.push(nearest);
    return nearest;
  };
  const ends = links.map(link => ({ link, from: nodeAt(link.from), to: nodeAt(link.to) }));

  // Links that share no place and join nothing with a name are not a graph:
  // each is a change of its own, from one point to another. A line cannot run
  // to a category, so on an axis of those they stay links between places.
  if (meetings === 0 && (isMap(context.scales) || isContinuous(context.scales.y)) && !used.every(spot => spot.element && spot.name !== null))
    return convertPaths(links, context);

  const names = nodeNames(used, spots, context);
  const nameOf = (spot: Spot): string => names.get(spot) ?? '';
  const nodes = [...used, ...spots.filter(spot => spot.element && !used.includes(spot))];
  const strengths = readStrengths(links, context);
  const token = `L${context.layerCount++}`;
  const nodeSelector = ({ element }: Spot, index: number): string | undefined =>
    element && stampLayer([element], context.containerId, `${token}-${index}`, NODE_ATTRIBUTE);
  const elements = [...new Set(links.map(link => link.element))];
  const drawn = stampLayer(elements, context.containerId, token);
  // A mesh draws all its links in one path, which cannot be lit link by link.
  const isMesh = elements.length < links.length;

  if (directed || isMesh)
    placeMissingNodes(nodes, links);
  if (directed) {
    const data: DirectedGraphPoint[] = nodes.map((spot) => {
      const arriving = ends.map((end, index) => ({ ...end, index })).filter(({ to }) => to === spot);
      const labels = arriving.map(({ link, index }) => edgeLabel(link, context, strengths, index));
      return {
        id: nameOf(spot),
        ...(arriving.length > 0 ? { inputs: arriving.map(({ from }) => nameOf(from)) } : {}),
        ...(labels.some(label => label !== null) ? { inputLabels: labels } : {}),
      };
    });
    const selectors = nodes.flatMap((spot, index) => nodeSelector(spot, index) ?? []);
    return {
      legend: [],
      layer: {
        id: token,
        type: TraceType.DIRECTED_GRAPH,
        ...(selectors.length === nodes.length ? { selectors } : {}),
        contextSelectors: drawn,
        axes: { x: { label: 'Node' } },
        data,
      },
    };
  }

  const data: NetworkPoint[] = ends.map(({ link, from, to }, index) => {
    const label = linkLabel(link, context);
    const weight = strengths?.values[index];
    return {
      source: nameOf(from),
      target: nameOf(to),
      ...(weight === undefined ? {} : { weight }),
      ...(label === null ? {} : { label }),
    };
  });
  const declared: NetworkNodePoint[] = nodes.flatMap((spot, index) => {
    const selector = nodeSelector(spot, index);
    return selector ? [{ name: nameOf(spot), selector }] : [];
  });
  return {
    legend: [],
    layer: {
      id: token,
      type: TraceType.NETWORK,
      ...(isMesh ? { contextSelectors: drawn } : { selectors: drawn }),
      axes: { x: { label: 'Node' }, ...(strengths ? { z: { label: strengths.label } } : {}) },
      data,
      ...(declared.length > 0 ? { nodes: declared } : {}),
    },
  };
}

/**
 * Gives a node nothing is drawn at a transparent circle of its own.
 *
 * A directed graph is highlighted by its nodes, and arrows drawn alone have
 * none to highlight.
 *
 * @param nodes - The graph's nodes.
 * @param links - The arrows, whose group the circles are added to.
 */
function placeMissingNodes(nodes: readonly Spot[], links: readonly DrawnLink[]): void {
  const group = links[0].element.closest('g');
  if (!group)
    return;
  for (const stale of group.querySelectorAll(`circle[${NODE_ATTRIBUTE}]`))
    stale.remove();
  for (const spot of nodes.filter(({ element }) => !element)) {
    const circle = group.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'circle');
    for (const [name, value] of Object.entries({ 'cx': spot.x, 'cy': spot.y, 'r': 6, 'fill': 'transparent', 'stroke': 'none', 'pointer-events': 'none' }))
      circle.setAttribute(name, String(value));
    group.appendChild(circle);
    spot.element = circle;
  }
}

/** Links that never meet, each as a line of two points. */
function convertPaths(links: readonly DrawnLink[], context: ConversionContext): ConvertedMark | null {
  const { scales } = context;
  const series: LinePoint[][] = [];
  const legend: string[] = [];
  for (const { element, from, to, pixelError } of links) {
    const name = linkLabel({ element }, context) ?? valueAtColor(scales.color, element.getAttribute('stroke'));
    const points: LinePoint[] = [];
    for (const end of [from, to]) {
      const { x, y } = valuesAt(end, pixelError, scales);
      const height = toNumber(y);
      if (x === null || height === null || typeof y === 'string')
        return null;
      points.push({ x, y: height, ...(name === null ? {} : { z: String(name) }) });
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
      selectors: stampSeries(links.map(({ element }) => [element]), context.containerId, token),
      axes: axisConfig(placeAxes(context)),
      data: series,
    },
  };
}

/** What stands on the plot in the facet the links are drawn in. */
export function spotsOf(facet: MarkFacet, context: ConversionContext): Spot[] {
  const svg = facet.elements[0]?.closest('svg');
  if (!svg)
    return [];
  const spots: Spot[] = [];
  for (const { label, group } of findMarkGroups(svg)) {
    if (!SPOT_MARKS.includes(label))
      continue;
    const same = splitFacets(group).find(({ offsetX, offsetY }) => offsetX === facet.offsetX && offsetY === facet.offsetY);
    for (const element of same?.elements ?? []) {
      const at = label === 'image' ? imageCentre(element) : dotCentre(element);
      if (!at)
        continue;
      const name = context.pointNames.get(element) ?? markName(element);
      const known = spots.find(spot => Math.hypot(spot.x - at.x, spot.y - at.y) <= SAME_PLACE);
      if (!known) {
        spots.push({ ...at, name, ...(label === 'text' ? {} : { element }) });
        continue;
      }
      known.name ??= name;
      if (label !== 'text')
        known.element ??= element;
    }
  }
  return spots;
}

/** Names every node, apart from every other. */
function nodeNames(used: readonly Spot[], spots: readonly Spot[], context: ConversionContext): Map<Spot, string> {
  const names = new Map<Spot, string>();
  const taken = new Set<string>();
  for (const spot of [...used, ...spots.filter(spot => !used.includes(spot))]) {
    const place = placeName(spot, context.scales);
    // A title is often a tooltip of several lines, and its first names it.
    const own = spot.name?.split('\n')[0].trim() || null;
    let name = own ?? place ?? `Node ${names.size + 1}`;
    if (taken.has(name) && own !== null && place !== null)
      name = `${own} ${place}`;
    for (let copy = 2; taken.has(name); copy++)
      name = `${own ?? place ?? 'Node'} (${copy})`;
    taken.add(name);
    names.set(spot, name);
  }
  return names;
}

/** A place written as its position on the axes, such as `(3, 5)`. */
function placeName(at: Point, scales: PlotScales): string | null {
  const { x, y } = valuesAt(at, PIXEL_ERROR, scales);
  const written = ([[x, scales.x], [y, scales.y]] as const).flatMap(([value, scale]) => {
    if (value === null)
      return [];
    return isTemporal(scale) && typeof value === 'number'
      ? [new Date(value).toLocaleDateString('en-US', dateFormat(scale).dateOptions)]
      : [String(value)];
  });
  return written.length === 0 ? null : `(${written.join(', ')})`;
}

/** The values a pixel stands for on the two axes, or its place on a map. */
function valuesAt(
  at: Point,
  pixelError: number,
  scales: PlotScales,
): { x: string | number | null; y: string | number | null } {
  if (isMap(scales)) {
    const place = mapPlace(scales.projection, at.x, at.y);
    // A map's links are written to a thousandth of a pixel.
    return { x: place && Number(place.x.toFixed(2)), y: place && Number(place.y.toFixed(2)) };
  }
  return { x: pathValue(scales.x, at.x, pixelError), y: pathValue(scales.y, at.y, pixelError) };
}

/** What a link says of itself, in a title or in a label drawn on it. */
function linkLabel({ element }: { element: Element }, context: ConversionContext): string | null {
  return context.pointNames.get(element) ?? markName(element);
}

/** How strong each link is, and what that is called. */
interface Strengths {
  values: number[];
  label: string;
}

/**
 * Reads what a link is drawn stronger or weaker for.
 *
 * A colour is read off its scale. A width has no scale in Plot: the number the
 * chart gave is the number of pixels, and is called that.
 */
function readStrengths(links: readonly DrawnLink[], context: ConversionContext): Strengths | null {
  const read = colorReader(context.scales.color);
  const shades = links.map(({ element }) => read?.(element.getAttribute('stroke'), markName(element)) ?? null);
  if (shades.every((shade): shade is number => shade !== null))
    return { values: shades, label: context.axes.z ?? context.colorLabel ?? 'Link weight' };
  const widths = links.map(({ element }) => attributeNumber(element, 'stroke-width'));
  return widths.every((width): width is number => width !== null)
    ? { values: widths, label: context.axes.z ?? 'Line width' }
    : null;
}

/** What an arrow is announced with, beside the node it leads to. */
function edgeLabel(
  link: DrawnLink,
  context: ConversionContext,
  strengths: Strengths | null,
  index: number,
): string | null {
  const label = linkLabel(link, context) ?? valueAtColor(context.scales.color, link.element.getAttribute('stroke'));
  if (strengths === null)
    return label === null ? null : String(label);
  const strength = `${strengths.label} ${strengths.values[index]}`;
  return linkLabel(link, context) === null ? strength : `${label}, ${strength}`;
}
