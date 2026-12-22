/**
 * Reads the graph out of an SVG Graphviz drew.
 *
 * Graphviz's SVG renderer is regular: the graph is a `<g class="graph">`, and
 * inside it each node is a `<g class="node">` and each edge a
 * `<g class="edge">`, every one titled with what the DOT source called it.
 * A node's title is its name; an edge's is its two ends joined by `->` in a
 * `digraph` and `--` in a `graph`, each end carrying its port when the edge
 * named one (`a:out->b`). That holds for every Graphviz that writes SVG --
 * the `dot` command, the WebAssembly build Quarto and d3-graphviz use, viz.js
 * and R's DiagrammeR -- so the adapter reads the drawing alone and needs no
 * DOT parser.
 *
 * A cluster is a `<g class="cluster">`, but its nodes are not drawn inside
 * it: every group is a sibling in the graph group. What puts a node in a
 * cluster is that the cluster's outline is drawn around it, so membership is
 * read from where each was drawn.
 */

import type { EdgeEnd } from './arrows';
import type { Bounds } from './geometry';
import type { GraphvizCluster, GraphvizEdge, GraphvizGraph, GraphvizNode } from './types';
import { edgeEnds } from './arrows';
import { areaOf, boundsOf, contains, distanceTo, onOutline, pointsOf, shapeBounds } from './geometry';

/**
 * An element's own `<title>` child: Graphviz titles the group, not a
 * descendant, and a node wrapped in a link carries the link's title deeper
 * down.
 *
 * @param element - A graph, node or edge group
 * @returns The title's text, or null when it has none
 */
function ownTitle(element: Element): string | null {
  for (const child of element.children) {
    if (child.localName === 'title') {
      return child.textContent ?? '';
    }
  }
  return null;
}

/**
 * Whether an element is one of Graphviz's groups of a kind.
 *
 * @param element - The element
 * @param kind - `graph`, `node`, `edge` or `cluster`
 * @returns Whether it is a `<g>` of that class
 */
function isGroup(element: Element, kind: string): boolean {
  return element.localName === 'g' && (element.getAttribute('class') ?? '').split(/\s+/).includes(kind);
}

/**
 * The text an element draws, as a reader would read it: each `<text>` in
 * drawing order, joined by spaces. A label written over several lines
 * (`"Compile\nsources"`) is drawn as one `<text>` per line.
 *
 * @param elements - The `<text>` elements
 * @returns The text, trimmed, with runs of whitespace collapsed
 */
function textOf(elements: Iterable<Element>): string {
  return [...elements]
    // A label MAIDR copied over its highlight, when the drawing is read again.
    .filter(text => text.closest('[data-maidr-owned]') === null)
    .map(text => (text.textContent ?? '').trim())
    .filter(text => text !== '')
    .join(' ')
    .replace(/\s+/g, ' ');
}

/**
 * The cell of a record or a table each text of a node is drawn in.
 *
 * A record divides its box with straight lines, and a table draws each cell
 * as a rectangle, so two texts are in one cell when no such line runs between
 * them and the smallest rectangle around each is the same.
 *
 * @param node - The node's group
 * @param texts - Its texts, in drawing order
 * @returns The texts, cell by cell
 */
function cellsOf(node: Element, texts: Element[]): Element[][] {
  const lines = [...node.querySelectorAll('polyline')].map(pointsOf).filter(line => line.length === 2);
  const boxes = [...node.querySelectorAll('polygon')].flatMap(box => shapeBounds(box) ?? []).sort((a, b) => areaOf(a) - areaOf(b));
  const cells: Element[][] = [];
  let last: { x: number; y: number; box?: Bounds } | undefined;
  for (const text of texts) {
    const [[x, y]] = pointsOf(text);
    const at = { x, y, box: boxes.find(box => contains(box, x, y)) };
    const divided = last !== undefined && (at.box !== last.box || lines.some(([[x1, y1], [x2, y2]]) => (
      x1 === x2
        ? (x1 - x) * (x1 - last!.x) < 0 && Math.min(y1, y2) <= y && Math.max(y1, y2) >= y
        : y1 === y2 && (y1 - y) * (y1 - last!.y) < 0 && Math.min(x1, x2) <= x && Math.max(x1, x2) >= x
    )));
    if (last === undefined || divided) {
      cells.push([]);
    }
    cells.at(-1)!.push(text);
    last = at;
  }
  return cells;
}

/**
 * What a node says, as a reader would read it.
 *
 * @param node - The node's group
 * @returns Its text, with a comma between the cells of a record or a table
 */
function nodeText(node: Element): string {
  return cellsOf(node, [...node.querySelectorAll('text')]).map(textOf).filter(text => text !== '').join(', ');
}

/**
 * How Graphviz places every graph group it writes, and nothing else does.
 */
const PLACED = /^scale\([^)]*\) rotate\([^)]*\) translate\([^)]*\)$/;

/**
 * The graph groups of a drawing: the `<g class="graph">` Graphviz puts every
 * other element in. There is one, unless the graph is drawn in `layers`: then
 * there is one in the group of each layer, holding what that layer shows.
 *
 * @param svg - The drawing
 * @returns The groups
 */
function graphGroups(svg: Element): Element[] {
  return [...svg.children].flatMap(child => (isGroup(child, 'layer') ? [...child.children] : [child])).filter(child => isGroup(child, 'graph'));
}

/**
 * Whether an SVG is a Graphviz drawing.
 *
 * Graphviz opens every drawing with a `<g class="graph">`, numbered
 * `graph0`, and puts each node, edge and cluster in a group of its own class
 * directly inside it -- a shape no charting library writes. The group carries
 * a `<title>` only when the graph has a name, and an author's `id` replaces
 * its number, so either the number or the way Graphviz places the group is
 * what is checked.
 *
 * @param svg - The SVG
 * @returns Whether Graphviz drew it
 */
export function isGraphvizSvg(svg: Element): boolean {
  return graphGroups(svg).some(graph => /^graph\d+$/.test(graph.id) || PLACED.test(graph.getAttribute('transform') ?? ''));
}

/**
 * Resolves one end of an edge's title to the node it names.
 *
 * The end is the node's name, followed by `:port` and `:compass` when the
 * edge named them. A node's name may itself hold a colon (`"a:b"` is a
 * valid quoted name), so the longest prefix that names a node wins.
 *
 * @param end - One side of the title
 * @param names - Every node's name
 * @returns The node's name, or null when the end names none
 */
function resolveEnd(end: string, names: Set<string>): string | null {
  if (names.has(end)) {
    return end;
  }
  for (let at = end.lastIndexOf(':'); at > 0; at = end.lastIndexOf(':', at - 1)) {
    const name = end.slice(0, at);
    if (names.has(name)) {
      return name;
    }
  }
  return null;
}

/**
 * Splits an edge's title into the two nodes it joins.
 *
 * A quoted name may hold `->` or `--` itself, so every place the operator
 * appears is tried, and the first split whose sides both name a node is
 * taken.
 *
 * @param title - The edge's title, e.g. `a->b` or `a:out--b`
 * @param names - Every node's name
 * @returns The ends and whether the edge is directed, or null when no split
 *   names two nodes
 */
export function splitEdgeTitle(
  title: string,
  names: Set<string>,
): { tail: string; head: string; directed: boolean } | null {
  for (const operator of ['->', '--']) {
    for (let at = title.indexOf(operator); at >= 0; at = title.indexOf(operator, at + 1)) {
      const tail = resolveEnd(title.slice(0, at), names);
      const head = resolveEnd(title.slice(at + operator.length), names);
      if (tail !== null && head !== null) {
        return { tail, head, directed: operator === '->' };
      }
    }
  }
  return null;
}

/**
 * What a cluster that draws no label is called: its name without the
 * `cluster` prefix Graphviz requires of it (`cluster_build` is `build`).
 *
 * @param name - The subgraph's name
 * @returns The name to announce
 */
function clusterName(name: string): string {
  return name.replace(/^cluster[\s_-]*/i, '') || name;
}

/** A cluster with its outline and where it falls in drawing order. */
interface Outline {
  cluster: GraphvizCluster;
  bounds: Bounds;
  order: number;
}

/**
 * The clusters drawn around a point, outermost first.
 *
 * Graphviz never lets two clusters overlap unless one holds the other, so
 * every cluster whose outline holds the point holds it, and the larger of
 * two holds the smaller. Two outlines can coincide -- a cluster whose only
 * content is another cluster, as `patchwork` draws it -- and then the one
 * drawn first holds the other, since Graphviz draws a cluster before those
 * inside it.
 *
 * @param x - The point's x
 * @param y - The point's y
 * @param outlines - The outlines that may hold it
 * @returns The clusters holding the point
 */
function clustersAround(x: number, y: number, outlines: Outline[]): GraphvizCluster[] {
  return outlines
    .filter(({ bounds }) => contains(bounds, x, y))
    .sort((a, b) => areaOf(b.bounds) - areaOf(a.bounds) || a.order - b.order)
    .map(({ cluster }) => cluster);
}

/**
 * The centre of an element's box, or null when it draws nothing.
 *
 * @param element - A node or cluster group
 * @param shapesOnly - Whether to leave its text out
 * @returns The centre
 */
function centreOf(element: Element, shapesOnly = false): [number, number] | null {
  const bounds = boundsOf(element, shapesOnly);
  return bounds === null ? null : [(bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2];
}

/**
 * Gives each of two or more clusters drawn with the same label inside the
 * same cluster -- or at the top level -- its name beside the label.
 *
 * A path names its scopes by label, so siblings sharing one would be read as
 * one scope. DOT makes that common: a subgraph inherits its parent's
 * `label`, so every cluster inside a labelled graph that sets none draws the
 * graph's label.
 *
 * @param clusters - Every cluster
 * @param parents - The cluster immediately holding each, if any
 */
function distinguishSiblings(
  clusters: GraphvizCluster[],
  parents: Map<GraphvizCluster, GraphvizCluster | undefined>,
): void {
  const groups = new Map<string, GraphvizCluster[]>();
  for (const cluster of clusters) {
    const parent = parents.get(cluster);
    const key = `${parent === undefined ? -1 : clusters.indexOf(parent)}\u0000${cluster.label}`;
    groups.set(key, [...(groups.get(key) ?? []), cluster]);
  }
  for (const siblings of groups.values()) {
    if (siblings.length > 1) {
      for (const cluster of siblings) {
        cluster.label = `${cluster.label} (${clusterName(cluster.name)})`;
      }
    }
  }
}

/**
 * Puts each node and cluster inside the clusters drawn around it.
 *
 * A cluster that draws no outline -- `style=invis` draws nothing at all --
 * holds nothing: a sighted reader sees no group there either.
 *
 * @param nodes - The nodes, whose paths are filled in
 * @param clusters - The clusters, whose labels may be distinguished and
 *   whose paths are filled in
 * @returns The outlines of the clusters that draw one
 */
function nestInClusters(nodes: GraphvizNode[], clusters: GraphvizCluster[]): Outline[] {
  const outlines: Outline[] = clusters.flatMap((cluster, order) => {
    const bounds = boundsOf(cluster.element, true);
    return bounds === null ? [] : [{ cluster, bounds, order }];
  });

  const holders = new Map<GraphvizCluster | GraphvizNode, GraphvizCluster[]>();
  for (const [order, cluster] of clusters.entries()) {
    const centre = centreOf(cluster.element, true);
    // Only a cluster drawn earlier can hold this one.
    const earlier = outlines.filter(outline => outline.order < order);
    holders.set(cluster, centre === null ? [] : clustersAround(centre[0], centre[1], earlier));
  }
  for (const node of nodes) {
    const centre = centreOf(node.element);
    holders.set(node, centre === null ? [] : clustersAround(centre[0], centre[1], outlines));
  }

  distinguishSiblings(clusters, new Map(clusters.map(cluster => [cluster, holders.get(cluster)?.at(-1)])));
  for (const item of [...clusters, ...nodes]) {
    item.path = (holders.get(item) ?? []).map(around => around.label);
  }
  for (const cluster of clusters) {
    cluster.parent = holders.get(cluster)?.at(-1)?.name;
  }
  for (const node of nodes) {
    node.cluster = holders.get(node)?.at(-1)?.name;
  }
  return outlines;
}

/**
 * How near the outline an edge stops at its tip is drawn, in points.
 */
const REACHES = 2;

/**
 * The cluster an edge stops at the outline of, short of the node it names:
 * `lhead` and `ltail` cut an edge there, to draw it to or from the cluster
 * as a whole.
 *
 * @param end - The end of the edge
 * @param node - The node the edge names there
 * @param other - The node at its other end, which the cluster cannot hold
 * @param outlines - The clusters' outlines
 * @returns The cluster's name, or undefined when the edge reaches the node
 */
function clusterReached(end: EdgeEnd, node: GraphvizNode, other: GraphvizNode, outlines: Outline[]): string | undefined {
  const box = boundsOf(node.element);
  if (box === null || distanceTo(box, end.tip) <= REACHES) {
    return undefined;
  }
  const centre = (one: GraphvizNode): [number, number] => centreOf(one.element) ?? [Number.NaN, Number.NaN];
  return outlines.find(({ bounds }) => onOutline(bounds, end.tip, REACHES)
    && contains(bounds, ...centre(node)) && !contains(bounds, ...centre(other)))?.cluster.name;
}

/**
 * What an edge's drawing says beside its title: which way it points, and
 * whether it stops at a cluster.
 *
 * @param element - The edge's group
 * @param tail - The node it names first
 * @param head - The node it names second
 * @param outlines - The clusters' outlines
 * @returns What was read
 */
function readDrawnEdge(
  element: Element,
  tail: GraphvizNode,
  head: GraphvizNode,
  outlines: Outline[],
): Pick<GraphvizEdge, 'arrows' | 'headCluster' | 'tailCluster'> {
  const ends = edgeEnds(element);
  if (ends === null) {
    return {};
  }
  const arrows = ends.tail.pointing
    ? (ends.head.pointing ? 'both' : 'back')
    : ends.head.pointing ? 'forward' : ends.tail.marked || ends.head.marked ? undefined : 'none';
  const tailCluster = clusterReached(ends.tail, tail, head, outlines);
  const headCluster = clusterReached(ends.head, head, tail, outlines);
  return {
    ...(arrows ? { arrows } : {}),
    ...(tailCluster !== undefined ? { tailCluster } : {}),
    ...(headCluster !== undefined ? { headCluster } : {}),
  };
}

/**
 * Reads a Graphviz drawing's nodes, clusters and edges.
 *
 * @param svg - The drawing
 * @returns What it shows
 * @throws Error when the SVG is not a Graphviz drawing
 */
export function readGraphviz(svg: Element): GraphvizGraph {
  if (!isGraphvizSvg(svg)) {
    throw new Error('[maidr/graphviz] The SVG is not a Graphviz drawing: it has no <g id="graph0" class="graph">.');
  }

  const nodes: GraphvizNode[] = [];
  const clusters: GraphvizCluster[] = [];
  const edgeGroups: Element[] = [];
  const labelTexts: Element[] = [];
  // A layered drawing draws what several layers show once in each.
  const layers = graphGroups(svg);
  const seen = new Set<string>();
  const isNew = (kind: string, name: string | undefined): boolean => {
    const key = `${kind} ${name}`;
    if (layers.length === 1 || name === undefined) {
      return true;
    }
    return !seen.has(key) && seen.add(key) !== undefined;
  };
  for (const child of layers.flatMap(graph => [...graph.children])) {
    // A copy MAIDR draws beside a node it highlights, when the drawing is
    // read again while MAIDR shows it: on a change of language.
    if (child.hasAttribute('data-maidr-owned')) {
      continue;
    }
    if (isGroup(child, 'node')) {
      const name = ownTitle(child);
      if (name !== null && isNew('node', name)) {
        nodes.push({ name, label: nodeText(child), path: [], element: child });
      }
    } else if (isGroup(child, 'cluster')) {
      const name = ownTitle(child) ?? '';
      const label = textOf(child.querySelectorAll('text')) || clusterName(name);
      if (isNew('cluster', name)) {
        clusters.push({ name, label, path: [], element: child });
      }
    } else if (isGroup(child, 'edge')) {
      if (isNew('edge', /edge\d+/.exec(child.id)?.[0])) {
        edgeGroups.push(child);
      }
    } else if (child.localName === 'text' && isNew('label', `${child.getAttribute('y')} ${child.textContent}`)) {
      // The graph's own label is the only text drawn straight into the
      // graph group; a cluster's sits in the cluster's group.
      labelTexts.push(child);
    }
  }

  const outlines = nestInClusters(nodes, clusters);

  const byName = new Map(nodes.map(node => [node.name, node]));
  const names = new Set(byName.keys());
  const edges: GraphvizEdge[] = [];
  for (const element of edgeGroups) {
    const ends = splitEdgeTitle(ownTitle(element) ?? '', names);
    if (ends === null) {
      continue;
    }
    const label = textOf(element.querySelectorAll('text'));
    const drawn = readDrawnEdge(element, byName.get(ends.tail)!, byName.get(ends.head)!, outlines);
    edges.push({ ...ends, ...drawn, ...(label ? { label } : {}), element });
  }

  const label = textOf(labelTexts);
  return { ...(label ? { label } : {}), nodes, clusters, edges };
}
