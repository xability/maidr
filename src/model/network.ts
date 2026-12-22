import type { ExtremaTarget } from '@type/extrema';
import type { MaidrLayer, NetworkNodePoint, NetworkPoint } from '@type/grammar';
import type { MovableDirection, Node } from '@type/movable';
import type { PointCloudHighlightable } from '@type/navigation';
import type {
  ChartObject,
  ChartObjectList,
  ObjectFilterOption,
  ObjectMeasure,
  ObjectSortOption,
} from '@type/objectList';
import type { AudioState, BrailleState, DescriptionState, TextAside, TextState } from '@type/state';
import type { Centrality } from '@util/graphCentrality';
import type { NodeAttributes } from '@util/nodeAttributes';
import type { Dimension, NearestPoint, RotorFilterUnit } from './abstract';
import { defaultFormat } from '@util/format';
import { centrality, withinCentralityBudget } from '@util/graphCentrality';
import { findClusters, isBeyondChance } from '@util/graphClusters';
import { t } from '@util/i18n';
import { MathUtil } from '@util/math';
import {
  attributeFilterId,
  attributeMeasureId,
  attributeMeasures,
  listedAttributes,
} from '@util/nodeAttributes';
import {
  chartOrderSort,
  counter,
  measureSort,
  measureVaries,
  nameSort,
  offerFilters,
} from '@util/objectList';
import { Svg } from '@util/svg';
import { AbstractTrace, named } from './abstract';
import { extremumAt } from './extremaTarget';
import { MovableGraph } from './movable';
import { NeighbourWalk } from './neighbourWalk';

/** The rotor unit's key, which the trace recognises a move request by. */
const LINK_ROTOR_KEY = 'links';

/**
 * Rotor unit that steps through the nodes this one is linked to.
 *
 * Built per call rather than held as a constant, because its words are
 * translated and the trace outlives a language change.
 *
 * @returns The unit, named in the active language
 */
function linkRotorUnit(): RotorFilterUnit {
  return {
    key: LINK_ROTOR_KEY,
    label: t('model.rotorUnitLinks'),
    noun: t('model.rotorNounLinkedNodes'),
    vertical: { up: t('model.walkNoWayBack'), down: t('model.walkNoFurther') },
  };
}

/** The key of the rotor unit that walks the chart cluster by cluster. */
const CLUSTER_ROTOR_KEY = 'clusters';

/**
 * Rotor unit that walks one cluster at a time, and from one to the next.
 *
 * @returns The unit, named in the active language
 */
function clusterRotorUnit(): RotorFilterUnit {
  return {
    key: CLUSTER_ROTOR_KEY,
    label: t('model.rotorUnitClusters'),
    noun: t('model.rotorNounClusterNodes'),
    vertical: { up: t('model.networkNoNextCluster'), down: t('model.networkNoPreviousCluster') },
  };
}

/**
 * The fewest nodes a group needs before it is looked at for clusters. A
 * shorter walk needs no breaking up, and a handful of nodes falls into
 * "clusters" of two or three that say nothing.
 */
const CLUSTERED_NODES = 8;

/**
 * The most links a group is looked at for clusters with. Finding them is paid
 * for on a key press, and past this it would hold the chart up for a second or
 * more.
 */
const CLUSTERED_LINKS = 10_000;

/**
 * The least modularity that counts as clusters. The usual rule of thumb: under
 * it, the parts are about as linked to each other as within themselves. It is
 * not enough by itself -- see {@link isBeyondChance}.
 */
const CLUSTERED_MODULARITY = 0.3;

/** How many names the description lists before it stops. */
const NAMED_NODES = 5;

/**
 * How many groups the object list offers a filter for, largest first. Past
 * ten, stepping through the filters would take longer than walking the
 * groups with the arrows.
 */
const FILTERED_GROUPS = 10;

/** The object list's filter for the neighbours of the node under the cursor. */
const LINKED_TO_CURRENT = 'linked-to-current';

/** And its filter for the nodes linked to nobody. */
const UNLINKED = 'unlinked';

/**
 * The object list's filter id for one group.
 *
 * @param component - The group's position among the components
 * @returns The id
 */
function groupFilterId(component: number): string {
  return `group-${component + 1}`;
}

/**
 * What a node-link diagram calls its nodes when the layer names no x axis.
 *
 * @returns The label in the active language
 */
function nodeAxis(): string {
  return t('model.tableNode');
}

/**
 * And what it calls a node's degree when the layer names no y axis.
 *
 * @returns The label in the active language
 */
function linkAxis(): string {
  return t('model.networkLinkAxis');
}

/**
 * And what it calls a link's weight when the layer names no z axis.
 *
 * @returns The label in the active language
 */
function weightAxis(): string {
  return t('model.networkWeightAxis');
}

/**
 * A sum of weights without the noise binary fractions add to it: 0.1 + 0.2
 * is announced as 0.3 rather than as 0.30000000000000004.
 *
 * @param total - The sum
 * @returns The same number to twelve significant digits
 */
function tidy(total: number): number {
  return Number(total.toPrecision(12));
}

/**
 * The object list's filter id for one cluster.
 *
 * @param cluster - The cluster's position among them
 * @returns The id
 */
function clusterFilterId(cluster: number): string {
  return `cluster-${cluster + 1}`;
}

/** The clusters of the chart. */
interface NetworkClusters {
  /** Node indices per cluster, each in the order the arrows walk them. */
  readonly members: readonly (readonly number[])[];
  /** Which cluster a node is in. A node linked to nobody is in none. */
  readonly of: ReadonlyMap<number, number>;
}

/** One node of the network. */
interface NetworkNode {
  /** Its own position in the node list, so nothing has to search for it. */
  id: number;
  /** What the node is called. */
  name: string;
  /**
   * Indices of the nodes it is linked to: most connected first, or, on a
   * chart that declares weights, strongest link first.
   */
  links: number[];
  /**
   * The weight of each of those links, in the same order, or null for a link
   * that declared none. Signed, as declared.
   */
  weights: (number | null)[];
  /**
   * What each of those links is called, in the same order, or undefined for
   * a link that declared no label.
   */
  labels: (string | undefined)[];
  /** What the layer says about the node beyond its links. */
  attributes: NodeAttributes;
  /** The element drawn for it, where the layer names one. */
  selector?: string;
  /**
   * The total weight of its links, each counted by its size, so a difference
   * network's negative links add to it rather than cancel. Zero on a chart
   * that declares no weights.
   */
  strength: number;
  /**
   * Where each of those links sat in the declared array, in the same order.
   *
   * Carried because a selector list is one entry per link in **declared**
   * order while `links` is sorted by degree: pairing by rank would highlight
   * whichever line happens to sit at that position.
   */
  linkAt: number[];
  /** Which connected component it belongs to. */
  component: number;
  /** Its position within that component. */
  index: number;
}

/**
 * Trace implementation for network and node-link diagrams.
 *
 * The same graph cursor a {@link FlowTrace} carries, with the constraints
 * relaxed: the edges are undirected and there are no stages, because a force
 * layout has no columns and nothing to lay them out along.
 *
 * **Layout position is emergent and carries no meaning, so it is not in the
 * schema at all.** Where a force-directed node lands is a fact about the
 * solver's random seed, and announcing "upper left" as though it were data
 * would be inventing a finding. The type has no `x` or `y` to be tempted by;
 * highlighting goes through selectors, as everywhere else.
 *
 * **What replaces position is the structure that is actually there.** A node's
 * **degree** is primary information on this chart -- the hub is the finding --
 * so it is announced on every move, and the nodes of a component are ordered
 * by it, which puts the hubs where a reader arrives first.
 *
 * **A reader must never be stuck in one component.** Following edges reaches
 * only the component you are in, and a graph with several would leave the rest
 * unreachable and unannounced. So the arrows do not follow edges:
 *
 * - **left and right** walk the nodes of this component, most connected first;
 * - **up and down** move to another component entirely.
 *
 * Between them they reach every node of the chart, which is the guarantee that
 * matters. Following an edge -- the graph traversal itself -- is the rotor,
 * which is also where it belongs on an undirected graph: a node's neighbours
 * have equal status, so there is no "the" edge for an arrow to take, unlike a
 * sankey where the widest ribbon is the one an eye follows.
 *
 * **A chart of eighty nodes in one group is one walk of eighty presses**, and
 * a sighted reader never takes it: they see the clumps first and look into one
 * of them. The rotor's **Clusters** unit is that reading -- up and down from
 * clump to clump, left and right inside one -- offered only where the links
 * really do fall into clusters.
 */
export class NetworkTrace extends AbstractTrace implements PointCloudHighlightable {
  /**
   * `]` and `[` go to the most and the least connected node, and the Go To
   * dialog lists them: see {@link NetworkTrace.getExtremaTargets}.
   */
  protected readonly supportsExtrema = true;
  protected readonly movable: MovableGraph;

  /** Every node, in declared order. */
  private readonly nodes: NetworkNode[];

  /** Node indices per component, most connected first. */
  private readonly components: number[][];

  /** The address grid: `[component][positionWithinIt]`. */
  private readonly grid: (NetworkNode | null)[][];

  /** Degrees in the same shape, which is what the modalities read. */
  private readonly degrees: number[][];

  private readonly minDegree: number;
  private readonly maxDegree: number;

  /**
   * Whether any link between two nodes declares a weight.
   *
   * It decides what a node's magnitude is. Without weights that is its
   * degree; with them it is the total weight of its links, because a chart
   * that draws weights is usually one where the degree says nothing -- every
   * code of a co-occurrence network is linked to every other -- and the
   * weights are what the picture shows.
   */
  private readonly weighted: boolean;

  /**
   * What the pitch, the braille cells and `]`/`[` read, in the grid's shape:
   * {@link degrees} itself, or each node's total link weight on a weighted
   * chart.
   */
  private readonly magnitudes: number[][];

  private readonly minMagnitude: number;
  private readonly maxMagnitude: number;

  /**
   * How many nodes the chart drew a loop on.
   *
   * A self-link is kept out of every degree -- a node linked only to itself
   * is linked to nobody -- but the chart drew a line for it all the same, and
   * `mapToSvgElements` requires one selector per declared link including
   * these. Counted here so the description can say so rather than leave the
   * link count short of what is on the page.
   */
  private readonly selfLinks: number;

  /**
   * The link walk in progress. Every move the walk did not make itself ends
   * it -- see {@link NetworkTrace.moveOnce}.
   */
  private readonly linkWalk = new NeighbourWalk<NetworkNode>({
    neighbours: node => node.links.map(id => this.nodes[id]),
    place: node => ({ row: node.component, col: node.index }),
  });

  /** The rotor unit in use, when it is one of this trace's. */
  private rotorUnit: string | null = null;

  /** The clusters, once something has asked for them. */
  private foundClusters: NetworkClusters | null = null;

  /**
   * The nodes the reader has been on, latest last, so that a cluster is
   * re-entered where they last were in it, whatever took them out of it.
   */
  private readonly visited = new Set<number>();

  /**
   * Where the reader was in each group when they last left it, by group, so
   * Up and Down return to the node they left rather than to the group's hub.
   */
  private readonly leftAt = new Map<number, number>();

  /**
   * Betweenness and closeness per node, in the object list's order, once a
   * sort has asked for either.
   *
   * A walk from every node, so it is paid for on the press that chooses one of
   * those sorts rather than on every `o`. The links never change under a trace
   * -- a live-data rebuild makes a new one -- so it is worked out once.
   */
  private centralityByObject: Centrality | null = null;

  protected readonly highlightValues: (SVGElement[] | SVGElement)[][] | null;

  /**
   * Every line clone the selectors resolved to, in declared link order, each
   * once. The highlight lists a line under both of its ends and never a
   * loop, so this is what `dispose()` walks to remove them and what the
   * tactile view draws.
   */
  private lines: SVGElement[] = [];

  /** Every clone of a node the layer names an element for, by the node's id. */
  private marks = new Map<number, SVGElement>();

  /**
   * Creates a new network trace.
   *
   * @param layer - The MAIDR layer carrying the links
   */
  public constructor(layer: MaidrLayer) {
    super(layer);

    const links = layer.data as NetworkPoint[];
    this.weighted = links.some(link =>
      String(link.source) !== String(link.target) && Number.isFinite(link.weight));
    this.nodes = NetworkTrace.buildNodes(links, layer.nodes ?? [], this.weighted);
    this.components = this.findComponents();
    for (const [component, members] of this.components.entries()) {
      for (const [index, node] of members.entries()) {
        this.nodes[node].component = component;
        this.nodes[node].index = index;
      }
    }

    this.grid = this.components.map(members => members.map(node => this.nodes[node]));
    this.degrees = this.grid.map(row => row.map(node => node?.links.length ?? Number.NaN));
    const flat = this.degrees.flat();
    this.minDegree = MathUtil.safeMin(flat);
    this.maxDegree = MathUtil.safeMax(flat);
    this.magnitudes = this.weighted
      ? this.grid.map(row => row.map(node => node?.strength ?? Number.NaN))
      : this.degrees;
    const magnitudes = this.magnitudes.flat();
    this.minMagnitude = MathUtil.safeMin(magnitudes);
    this.maxMagnitude = MathUtil.safeMax(magnitudes);

    // Counted by node rather than by declaration, the way a pair declared
    // twice counts once: what the reader is told about is the loop on a node.
    this.selfLinks = new Set(
      links
        .filter(link => String(link.source) === String(link.target))
        .map(link => String(link.source)),
    ).size;

    this.highlightValues = this.mapToSvgElements(layer.selectors, links.length);
    this.movable = new MovableGraph(this.buildGraph());
  }

  /**
   * Resolves the declared links into nodes.
   *
   * Undirected, so each link is recorded on both of its ends: on this chart a
   * link between two nodes is a fact about the pair rather than a direction,
   * and treating it as one-way would halve every degree on the chart.
   *
   * A link a producer declares twice, once each way, counts once -- that is
   * how several libraries emit an undirected edge, and counting it twice would
   * report a degree the picture does not show. A self-link is dropped from
   * every degree instead: a node linked only to itself is linked to nobody,
   * and counting the loop would put it in a group of one and call it
   * connected. The chart still draws the loop, so {@link NetworkTrace.description}
   * reports those separately.
   *
   * A weight is taken from the declaration that drew the pair's line, the
   * first, for the same reason: the second is the same link said again.
   *
   * A label has no such reason: a pair joined by two lines, each called
   * something else, keeps both.
   *
   * The declared nodes come after the links', so listing one a link already
   * names moves nothing in the walk.
   *
   * @param links - The declared edges
   * @param declared - The nodes the layer lists beside them
   * @param weighted - Whether the chart declares weights, which then order
   *   each node's links in place of its neighbours' degrees
   * @returns Every node, with its neighbours attached
   */
  private static buildNodes(
    links: NetworkPoint[],
    declared: NetworkNodePoint[],
    weighted: boolean,
  ): NetworkNode[] {
    const byName = new Map<string, number>();
    const nodes: NetworkNode[] = [];
    const neighbours: Set<number>[] = [];
    // Which declared link first joined a pair, so a node can find the line
    // that was drawn for each of its neighbours.
    const drawnBy: Map<number, number>[] = [];
    // The weight of each pair: the first finite one declared for it, so a
    // pair emitted twice with the weight on only one of them keeps it.
    const weightBy: Map<number, number>[] = [];
    // Every distinct label of each pair, in declared order.
    const labelsBy: Map<number, Set<string>>[] = [];

    /**
     * The node with a name, created on first sight.
     *
     * @param name - What it is called
     * @returns Its index
     */
    function ensure(name: string): number {
      const existing = byName.get(name);
      if (existing !== undefined) {
        return existing;
      }
      byName.set(name, nodes.length);
      nodes.push({
        id: nodes.length,
        name,
        links: [],
        linkAt: [],
        weights: [],
        labels: [],
        attributes: {},
        strength: 0,
        component: 0,
        index: 0,
      });
      neighbours.push(new Set<number>());
      drawnBy.push(new Map<number, number>());
      weightBy.push(new Map<number, number>());
      labelsBy.push(new Map<number, Set<string>>());
      return nodes.length - 1;
    }

    for (const [at, link] of links.entries()) {
      const from = ensure(String(link.source));
      const to = ensure(String(link.target));
      if (from === to) {
        continue;
      }
      neighbours[from].add(to);
      neighbours[to].add(from);
      // First declaration wins, so a pair emitted twice -- once each way, as
      // several libraries do -- names the line that was drawn for it once.
      if (!drawnBy[from].has(to)) {
        drawnBy[from].set(to, at);
      }
      if (!drawnBy[to].has(from)) {
        drawnBy[to].set(from, at);
      }
      const weight = link.weight;
      if (typeof weight === 'number' && Number.isFinite(weight) && !weightBy[from].has(to)) {
        weightBy[from].set(to, weight);
        weightBy[to].set(from, weight);
      }
      const label = String(link.label ?? '').trim();
      if (label !== '') {
        const labels = labelsBy[from].get(to) ?? new Set<string>();
        labels.add(label);
        labelsBy[from].set(to, labels);
        labelsBy[to].set(from, labels);
      }
    }

    for (const { name, attributes, selector } of declared) {
      const node = nodes[ensure(String(name))];
      node.selector = selector ?? node.selector;
      node.attributes = { ...node.attributes, ...attributes };
    }

    /**
     * The weight a node's link to a neighbour declared.
     *
     * @param index - The node
     * @param neighbour - The node at the other end
     * @returns The weight, or null when the link declared no finite one
     */
    function weightOf(index: number, neighbour: number): number | null {
      return weightBy[index].get(neighbour) ?? null;
    }

    for (const [index, node] of nodes.entries()) {
      // Most connected first, so the rotor enumerates a node's links in the
      // order the chart draws attention in. Where the chart draws weights
      // that order is the widest line first, by size: a difference network's
      // strongest link is as often a negative one.
      node.links = [...neighbours[index]].sort((a, b) =>
        (weighted
          ? Math.abs(weightOf(index, b) ?? 0) - Math.abs(weightOf(index, a) ?? 0)
          : 0)
        || (neighbours[b].size - neighbours[a].size));
      node.linkAt = node.links.map(one => drawnBy[index].get(one) ?? -1);
      node.weights = node.links.map(one => weightOf(index, one));
      node.labels = node.links.map((one) => {
        const labels = labelsBy[index].get(one);
        return labels === undefined ? undefined : [...labels].join(', ');
      });
      node.strength = tidy(node.weights.reduce<number>(
        (total, weight) => total + Math.abs(weight ?? 0),
        0,
      ));
    }
    return nodes;
  }

  /**
   * Groups the nodes into the pieces the graph actually falls into.
   *
   * A component is real structure, unlike where the solver happened to put a
   * node, and it is what decides whether a reader can get anywhere: following
   * links never leaves the one you are in.
   *
   * Ordered largest component first, and within a component by degree, so the
   * reader arrives on the biggest hub of the biggest piece.
   *
   * @returns Node indices per component
   */
  private findComponents(): number[][] {
    const seen = new Set<number>();
    const found: number[][] = [];

    for (const [start] of this.nodes.entries()) {
      if (seen.has(start)) {
        continue;
      }
      const members: number[] = [];
      const queue = [start];
      seen.add(start);
      while (queue.length > 0) {
        const at = queue.pop() as number;
        members.push(at);
        for (const link of this.nodes[at].links) {
          if (!seen.has(link)) {
            seen.add(link);
            queue.push(link);
          }
        }
      }
      // By total link weight where the chart declares weights, which is the
      // hub such a chart draws largest; by degree otherwise, and to part two
      // nodes of one strength.
      members.sort((a, b) =>
        (this.nodes[b].strength - this.nodes[a].strength)
        || (this.nodes[b].links.length - this.nodes[a].links.length)
        || (a - b));
      found.push(members);
    }

    return found.sort((a, b) => b.length - a.length);
  }

  /**
   * Wires the grid the cursor walks.
   *
   * Left and right stay in the component; up and down leave it. Between them
   * every node of the chart is reachable, which is the point -- an arrow that
   * followed edges would strand every component but the first.
   *
   * @returns The navigation graph
   */
  private buildGraph(): (Node | null)[][] {
    return this.grid.map((row, component) =>
      row.map((node, index) => {
        if (node === null) {
          return null;
        }
        const above = this.components[component - 1];
        const below = this.components[component + 1];
        return {
          left: index > 0 ? { row: component, col: index - 1 } : null,
          right: index < row.length - 1 ? { row: component, col: index + 1 } : null,
          // Clamped to the neighbouring component's first node rather than to
          // the same column, which may not exist there. That is the first
          // arrival; `moveOnce` returns to the node the reader left.
          up: below === undefined ? null : { row: component + 1, col: 0 },
          down: above === undefined ? null : { row: component - 1, col: 0 },
          start: { row: component, col: 0 },
          end: { row: component, col: row.length - 1 },
          top: { row: this.grid.length - 1, col: 0 },
          bottom: { row: 0, col: 0 },
        };
      }));
  }

  /** The node the cursor is on, when it is on one. */
  private get current(): NetworkNode | null {
    return this.grid[this.row]?.[this.col] ?? null;
  }

  /**
   * What this chart calls a node.
   *
   * A force layout has no scales, so a producer that names no x axis is being
   * accurate. `xAxis` falls back to the literal `'X'` for that layer, and
   * while {@link AbstractTrace.getDescriptionAxes} keeps the placeholder out
   * of the dialog's Axes block, the table header and every move announcement
   * printed it -- a column of people's names headed `X`.
   */
  private get nodeLabel(): string {
    return named(this.layer.axes?.x?.label, nodeAxis());
  }

  /**
   * What this chart calls a node's degree.
   *
   * The announcement's cross value and the table's second column carry the
   * same number, so they take the same noun. Only the column had one, and
   * hard-coded: the cross kept `yAxis`, which is the literal `'Y'` on a layer
   * that names no axes -- what the echarts binder emits -- so a network read
   * "Node is Ada, Y is 4" beside a column headed `Links`. The fallback is the
   * label the amCharts, Chart.js and Highcharts binders already author here,
   * and reading both through the layer keeps a chart that renames it from
   * renaming only half.
   */
  private get linkLabel(): string {
    return named(this.layer.axes?.y?.label, linkAxis());
  }

  /**
   * What this chart calls a link's weight: the z axis, which is where a
   * layer names the third thing it encodes.
   */
  private get weightLabel(): string {
    return named(this.layer.axes?.z?.label, weightAxis());
  }

  /**
   * What this chart calls the total weight of a node's links, which is the
   * node's magnitude on a weighted chart.
   */
  private get strengthLabel(): string {
    const label = this.layer.axes?.z?.label?.trim();
    return label
      ? t('model.networkTotalOf', { label })
      : t('model.networkStrengthAxis');
  }

  /**
   * A linked node as a list names it: by name alone, or with the weight and
   * the label of the link to it where those were declared.
   *
   * @param node - The node whose link it is
   * @param at - The link's position in the node's own list
   * @returns The neighbour's name, and what the link declared
   */
  private linkedName(node: NetworkNode, at: number): string {
    const name = this.nodes[node.links[at]].name;
    const weight = node.weights[at];
    const weighed = weight === null || weight === undefined
      ? name
      : t('model.networkLinkWeight', { name, weight: defaultFormat(weight) });
    return NetworkTrace.labelled(weighed, node.labels[at]);
  }

  /**
   * A name with the label of the link it was reached by.
   *
   * @param name - The name
   * @param label - The link's label, when it has one
   * @returns The name, labelled
   */
  private static labelled(name: string, label: string | undefined): string {
    return label === undefined ? name : t('model.dagEdgeLabelled', { name, label });
  }

  protected get values(): number[][] {
    return this.magnitudes;
  }

  protected get audio(): AudioState {
    const node = this.current;
    // One scale for the whole chart: degree is comparable everywhere, and a
    // per-component scale would make a hub of three sound like a hub of
    // thirty, which is the comparison this chart exists for.
    return {
      freq: {
        min: this.minMagnitude,
        max: this.maxMagnitude,
        raw: (this.weighted ? node?.strength : node?.links.length) ?? 0,
      },
      panning: {
        x: this.col,
        y: this.row,
        rows: this.grid.length,
        cols: Math.max(2, this.grid[this.row]?.length ?? 1),
      },
    };
  }

  protected get braille(): BrailleState {
    return {
      empty: false,
      id: this.id,
      values: this.magnitudes,
      min: this.magnitudes.map(() => this.minMagnitude),
      max: this.magnitudes.map(() => this.maxMagnitude),
      row: this.row,
      col: this.col,
    };
  }

  protected get text(): TextState {
    const node = this.current;
    if (node === null) {
      return {
        main: { label: this.nodeLabel, value: '' },
        cross: { label: this.linkLabel, value: 0 },
        mainAxis: 'x',
        crossAxis: 'y',
      };
    }

    // Terse mode drops each aside's label, so both keep a word of it there,
    // as a directed graph's From and To do: bare, the neighbours ran on from
    // the node's own name and the group's "1 of 2" from the last neighbour,
    // where it sounded like the node's position -- "Ana, 2, Chloe, Ben, 1 of
    // 2, 4 nodes".
    const asides: TextAside[] = [];

    // The degree is the cross value, so the aside names the neighbours and
    // leaves the count to it: repeating it read "Links is 3, Links is 3, to
    // Ana, Ben, Dev". An isolated node is announced by its cross value of 0,
    // and has nobody to name.
    const links = node.links.length;

    // The link a walk has just travelled, before anything about the node it
    // led to: the node's own total is every link it has, and the one the
    // reader followed here is the number they asked for.
    const walked = this.walkedWeight();
    if (walked !== null) {
      const reading = t('model.networkWalkWeight', {
        weight: defaultFormat(walked.weight),
        name: walked.from,
      });
      asides.push({ label: this.weightLabel, value: reading, terse: reading });
    }

    if (this.weighted) {
      // The total is the cross value here, so the count it replaced is said
      // after it: on a chart where it does vary, it is still the degree.
      asides.push({
        label: this.linkLabel,
        value: String(links),
        terse: `${this.linkLabel} ${links}`,
      });
    }

    const walk = this.linkWalk.at(this.row, this.col);
    if (walk !== null) {
      // How far along the links this is, and whose they are: the two things a
      // reader following links otherwise has to keep count of.
      const position = t('model.walkPositionFrom', {
        index: walk.index + 1,
        total: walk.total,
        name: NetworkTrace.labelled(walk.from.name, walk.from.labels[walk.index]),
      });
      asides.push({
        label: t('model.nounLink'),
        value: position,
        terse: t('model.terseLink', { position }),
      });
    }

    const clusterAsides = this.rotorUnit === CLUSTER_ROTOR_KEY ? this.clusterAsides(node) : [];
    asides.push(...clusterAsides);

    // Walking clusters, what a node adds is where it leads outside its own:
    // the names it is linked to are what the Links unit reads.
    if (links > 0 && clusterAsides.length === 0) {
      const names = node.links.slice(0, 3).map((_, at) => this.linkedName(node, at)).join(', ')
        + (links > 3 ? t('model.networkAndMore', { count: links - 3 }) : '');
      asides.push({
        label: t('model.tableLinkedTo'),
        value: names,
        terse: t('model.terseLinkedTo', { names }),
      });
    }

    // A link never leaves its group and a cluster is a part of one, so neither
    // walk repeats the group on every step.
    if (this.components.length > 1 && walk === null && clusterAsides.length === 0) {
      // Which piece of the chart the reader is in, and how big it is. Without
      // it a reader walking one component has no way to tell whether the
      // chart is that component or one of several.
      const position = t(this.grid[this.row].length === 1 ? 'model.networkGroupPositionOne' : 'model.networkGroupPositionMany', {
        index: this.row + 1,
        total: this.components.length,
        size: this.grid[this.row].length,
      });
      asides.push({
        label: t('model.nounGroup'),
        value: position,
        terse: t('model.terseGroup', { position }),
      });
    }

    for (const [label, value] of Object.entries(node.attributes)) {
      asides.push({ label, value: String(value) });
    }

    return {
      main: { label: this.nodeLabel, value: node.name },
      cross: this.weighted
        ? { label: this.strengthLabel, value: node.strength }
        : { label: this.linkLabel, value: links },
      mainAxis: 'x',
      crossAxis: 'y',
      asides,
    };
  }

  /**
   * The weight of the link a walk's last step travelled, while the cursor is
   * still where that step left it.
   *
   * @returns The weight and the node the walk is anchored on, or null when
   *   no walk is in progress or the link declared no weight
   */
  private walkedWeight(): { weight: number; from: string } | null {
    const walk = this.linkWalk.at(this.row, this.col);
    if (walk === null) {
      return null;
    }
    const { from } = walk;
    const weight = from.weights[walk.index];
    return weight === null || weight === undefined ? null : { weight, from: from.name };
  }

  /** Notes where the reader now is, as every move ends by notifying. */
  public override notifyStateUpdate(): void {
    const node = this.isInitialEntry ? null : this.current;
    if (node !== null) {
      this.visited.delete(node.id);
      this.visited.add(node.id);
    }
    super.notifyStateUpdate();
  }

  /**
   * Where a move into a cluster lands: the node the reader was last on there,
   * or its first node when they have not been.
   *
   * @param cluster - Its position among the clusters
   * @returns The node, or undefined when there is no such cluster
   */
  private entryOf(cluster: number): number | undefined {
    const { members, of } = this.clusters;
    return [...this.visited].reverse().find(node => of.get(node) === cluster)
      ?? members[cluster]?.[0];
  }

  /**
   * The chart's clusters, found on the first call and kept.
   *
   * Looked for in each group separately, so that being in different groups,
   * which the arrows already show, never counts as being clustered. A group
   * whose links do not fall into clusters is one cluster, and a node linked
   * to nobody is in none.
   */
  private get clusters(): NetworkClusters {
    if (this.foundClusters === null) {
      const members = this.components
        .filter(component => component.length > 1)
        .flatMap(component => this.clustersWithin(component))
        .sort((a, b) => b.length - a.length);
      this.foundClusters = {
        members,
        of: new Map(members.flatMap((nodes, cluster) =>
          nodes.map((node): [number, number] => [node, cluster]))),
      };
    }
    return this.foundClusters;
  }

  /**
   * Splits one group into its clusters.
   *
   * @param component - The group's nodes, in walk order
   * @returns The clusters, each in walk order, or the group itself when it
   *   has none
   */
  private clustersWithin(component: readonly number[]): (readonly number[])[] {
    if (component.length < CLUSTERED_NODES) {
      return [component];
    }
    const weights = component.flatMap(node => this.nodes[node].weights);
    // Every link is listed from both of its ends.
    if (weights.length / 2 > CLUSTERED_LINKS) {
      return [component];
    }
    // A negative link is not one that holds a cluster together, and there is
    // no agreed reading of a chart that mixes the two.
    if (weights.some(weight => weight !== null && weight < 0)) {
      return [component];
    }
    const place = new Map(component.map((node, at) => [node, at]));
    const adjacency = component.map(node =>
      this.nodes[node].links.map(other => place.get(other) ?? 0));
    // Weights count only where every link has one: a missing weight is
    // unknown, and any number put in its place would be made up. Nor do they
    // where a node's come to nothing, which would leave it a cluster of one.
    const weighing = weights.includes(null) || component.some(node => this.nodes[node].strength === 0)
      ? undefined
      : component.map(node => this.nodes[node].weights.map(weight => weight ?? 0));
    const { clusterOf, modularity } = findClusters(adjacency, weighing);
    if (modularity < CLUSTERED_MODULARITY || !isBeyondChance(adjacency, weighing, modularity)) {
      return [component];
    }
    const found: number[][] = [];
    component.forEach((node, at) => {
      (found[clusterOf[at]] ??= []).push(node);
    });
    return found;
  }

  /** Whether any group falls into clusters, and there is a level to walk. */
  private get isClustered(): boolean {
    return this.clusters.members.length
      > this.components.filter(component => component.length > 1).length;
  }

  /**
   * The other clusters a node has a link into, in cluster order.
   *
   * @param node - The node
   * @returns Their positions among the clusters
   */
  private clustersReachedFrom(node: NetworkNode): number[] {
    const { of } = this.clusters;
    const own = of.get(node.id);
    const reached = new Set(node.links.map(other => of.get(other)));
    return [...reached]
      .filter((one): one is number => one !== undefined && one !== own)
      .sort((a, b) => a - b);
  }

  /**
   * What a cluster is called: its first node, the hub the arrows reach first.
   *
   * @param cluster - Its position among the clusters
   * @returns The node's name
   */
  private clusterName(cluster: number): string {
    return this.nodes[this.clusters.members[cluster][0]].name;
  }

  /**
   * What a node says about its cluster while the rotor walks them.
   *
   * @param node - The node
   * @returns Which cluster it is in, and which others it links to
   */
  private clusterAsides(node: NetworkNode): TextAside[] {
    const cluster = this.clusters.of.get(node.id);
    if (cluster === undefined) {
      return [];
    }
    const position = t('model.networkClusterPosition', {
      index: cluster + 1,
      total: this.clusters.members.length,
      name: this.clusterName(cluster),
      size: this.clusters.members[cluster].length,
    });
    const asides: TextAside[] = [{
      label: t('model.nounCluster'),
      value: position,
      terse: t('model.terseCluster', { position }),
    }];

    const reached = this.clustersReachedFrom(node);
    if (reached.length > 0) {
      const names = reached.slice(0, 3).map(one => this.clusterName(one)).join(', ')
        + (reached.length > 3 ? t('model.networkAndMore', { count: reached.length - 3 }) : '');
      asides.push({
        label: t('model.networkBridgesTo'),
        value: names,
        terse: t('model.terseBridgesTo', { names }),
      });
    }
    return asides;
  }

  protected get dimension(): Dimension {
    return {
      rows: this.grid.length,
      cols: this.grid[this.row]?.length ?? 0,
    };
  }

  /**
   * Offers a walk along the current node's links.
   *
   * The arrows deliberately do not follow edges -- that would strand every
   * component but the first -- so this is where the graph traversal lives. It
   * is also where it belongs on an undirected graph: a node's neighbours have
   * equal status, so there is no single edge for an arrow to take.
   *
   * Withheld on a chart where nothing is linked to anything. The clusters are
   * offered beside it where the chart has some.
   *
   * @returns The link and cluster units alongside whatever else is offered
   */
  public override getRotorFilterUnits(): readonly RotorFilterUnit[] {
    const inherited = super.getRotorFilterUnits();
    const linked = this.nodes.some(node => node.links.length > 0);
    return [
      ...inherited,
      ...(linked ? [linkRotorUnit()] : []),
      ...(this.isClustered ? [clusterRotorUnit()] : []),
    ];
  }

  /**
   * Remembers which unit the rotor is on: walking clusters, each move says
   * which one it is in, and Control with an arrow goes to the ends of it.
   *
   * @param key - The active unit's key, or null
   */
  public override setRotorFilterUnit(key: string | null): void {
    this.rotorUnit = key;
    if (key !== LINK_ROTOR_KEY) {
      this.linkWalk.end();
    }
  }

  public override moveToRotorFilter(
    key: string,
    direction: 'left' | 'right' | 'up' | 'down',
  ): boolean {
    if (key === CLUSTER_ROTOR_KEY) {
      return this.moveByCluster(direction);
    }
    if (key !== LINK_ROTOR_KEY) {
      return super.moveToRotorFilter(key, direction);
    }
    // Up on a walk not yet begun has nowhere to go, so it does not enter the
    // chart either.
    if (this.isInitialEntry && direction !== 'up') {
      this.movable.handleInitialEntry();
    }

    const node = this.current;
    const at = node === null
      ? null
      : this.linkWalk.move(node, { row: this.row, col: this.col }, key, direction);
    if (at === null) {
      this.notifyRotorBounds();
      return false;
    }
    this.movable.moveToIndex(at.row, at.col);
    this.notifyStateUpdate();
    return true;
  }

  /**
   * Moves on the Clusters unit: left and right inside a cluster, up to the
   * next one and down to the previous, as the plain arrows change group.
   *
   * A cluster is entered on its hub, and after that on the node the reader
   * was last on there.
   *
   * @param direction - The key's direction
   * @returns True when the cursor moved
   */
  private moveByCluster(direction: 'left' | 'right' | 'up' | 'down'): boolean {
    this.linkWalk.end();
    if (this.isInitialEntry) {
      this.movable.handleInitialEntry();
      this.notifyStateUpdate();
      return true;
    }
    const { members, of } = this.clusters;
    const node = this.current;
    const cluster = node === null ? undefined : of.get(node.id);

    let target: number | undefined;
    if (node === null || cluster === undefined) {
      // On a node linked to nobody, past the last cluster.
      target = direction === 'down' ? this.entryOf(members.length - 1) : undefined;
    } else if (direction === 'left' || direction === 'right') {
      target = members[cluster][members[cluster].indexOf(node.id) + (direction === 'right' ? 1 : -1)];
    } else {
      target = this.entryOf(cluster + (direction === 'up' ? 1 : -1));
    }
    if (target === undefined) {
      this.notifyRotorBounds();
      return false;
    }
    return this.landOn(target);
  }

  /**
   * Puts the cursor on a node and says so.
   *
   * @param node - The node's index
   * @returns True, the cursor having moved
   */
  private landOn(node: number): boolean {
    const { component, index } = this.nodes[node];
    if (component !== this.row) {
      this.leftAt.set(this.row, this.col);
    }
    this.movable.moveToIndex(component, index);
    this.notifyStateUpdate();
    return true;
  }

  /**
   * Ends any link walk before a jump.
   *
   * A jump from the object list can land on the very node a walk last stepped
   * to, and the walk would then carry on through the neighbours of the node it
   * started from rather than of the one the reader chose. The walk's own steps
   * move the cursor directly, so they are not affected.
   *
   * @param row - The group to move to
   * @param col - The node's position within it
   * @returns True when the cursor moved
   */
  public override moveToIndex(row: number, col: number): boolean {
    this.linkWalk.end();
    if (!this.isInitialEntry && row !== this.row) {
      this.leftAt.set(this.row, this.col);
    }
    return super.moveToIndex(row, col);
  }

  /**
   * Up and Down change group, returning to the node the reader left there.
   *
   * A group is entered on its most connected node the first time. Every time
   * after, a reader who looks at another group and comes back lands on the
   * person they left -- Ana, Up to Eli, Down to Ana -- rather than on the hub,
   * from which a group of forty is a walk of up to thirty-nine presses back.
   * Which way is which is the grid's: Up is the next group.
   *
   * Any arrow move ends a link walk. The walk knew the reader had moved off
   * only by the cursor no longer being where its last step left it, which a
   * move away and back cannot show, so the next Links step carried on
   * through the neighbours of the node the walk started from.
   *
   * @param direction - The key's direction
   * @returns True when the cursor moved
   */
  public override moveOnce(direction: MovableDirection): boolean {
    this.linkWalk.end();
    const vertical = direction === 'UPWARD' || direction === 'DOWNWARD';
    if (this.isInitialEntry || !vertical) {
      return super.moveOnce(direction);
    }
    const target = this.row + (direction === 'UPWARD' ? 1 : -1);
    if (target < 0 || target >= this.grid.length) {
      this.notifyOutOfBounds();
      return false;
    }
    this.leftAt.set(this.row, this.col);
    this.movable.moveToIndex(target, this.leftAt.get(target) ?? 0);
    this.notifyStateUpdate();
    return true;
  }

  /**
   * Ends any link walk before a move to the end of a group, for the reason
   * {@link NetworkTrace.moveOnce} gives.
   *
   * Walking clusters, the ends are the cluster's own, which is what Left and
   * Right walk there: Control with an arrow does not go through the rotor.
   * Up and Down go to the last and the first cluster in the same way.
   *
   * @param direction - The key's direction
   * @returns True when the cursor moved
   */
  public override moveToExtreme(direction: MovableDirection): boolean {
    this.linkWalk.end();
    const node = this.isInitialEntry ? null : this.current;
    const cluster = node === null || this.rotorUnit !== CLUSTER_ROTOR_KEY
      ? undefined
      : this.clusters.of.get(node.id);
    if (node === null || cluster === undefined) {
      return super.moveToExtreme(direction);
    }

    const { members } = this.clusters;
    const own = members[cluster];
    const target = {
      FORWARD: own[own.length - 1],
      BACKWARD: own[0],
      UPWARD: members[members.length - 1][0],
      DOWNWARD: members[0][0],
    }[direction];
    if (target === node.id) {
      this.notifyOutOfBounds();
      return false;
    }
    return this.landOn(target);
  }

  /**
   * Every node, for the `o` list, in the order the arrows walk them: group by
   * group, most connected first.
   *
   * It opens on the alphabet rather than on that order. The arrows already
   * give the walk, and what a reader opening a list of people wants is to find
   * one by name. Each node is listed with its degree, the number every move
   * announces; betweenness and closeness -- how much of a bridge a node is,
   * and how near it sits to everyone else -- are what neither the walk nor the
   * degree shows, and are worked out only when a sort asks for them.
   *
   * @returns The list, or null on a chart with no nodes
   */
  public override getObjectList(): ChartObjectList | null {
    if (this.nodes.length === 0) {
      return null;
    }

    const grouped = this.components.length > 1;
    const linkLabel = this.linkLabel;
    const strengthLabel = this.strengthLabel;
    // Only once the reader is on a node: before that the cursor's (0, 0) is
    // where the walk will start, not anything they chose.
    const current = this.isInitialEntry ? null : this.current;
    const linkedToCurrent = new Set(current?.links ?? []);
    const clustered = this.isClustered;
    const { numeric, shared } = listedAttributes(this.nodes.map(node => node.attributes));
    const filtered = new Set(shared.map(([key]) => key));

    const objects: ChartObject[] = this.components.flatMap((members, component) =>
      members.map((at, index): ChartObject => {
        const node = this.nodes[at];
        const groups: string[] = [];
        if (linkedToCurrent.has(at)) {
          groups.push(LINKED_TO_CURRENT);
        }
        if (members.length > 1 && component < FILTERED_GROUPS) {
          groups.push(groupFilterId(component));
        }
        const cluster = clustered ? this.clusters.of.get(at) : undefined;
        if (cluster !== undefined && cluster < FILTERED_GROUPS) {
          groups.push(clusterFilterId(cluster));
        }
        if (node.links.length === 0) {
          groups.push(UNLINKED);
        }
        for (const [key, value] of Object.entries(node.attributes)) {
          if (filtered.has(key)) {
            groups.push(attributeFilterId(key, String(value)));
          }
        }
        return {
          key: node.name,
          label: node.name,
          value: this.weighted
            ? { label: strengthLabel, value: node.strength, axis: 'y' }
            : { label: linkLabel, value: node.links.length, axis: 'y' },
          // The group every move announces, isolated nodes included, and only
          // where the announcement says it.
          ...(grouped ? { detail: t('model.objectFilterGroup', { index: component + 1 }) } : {}),
          row: component,
          col: index,
          measures: {
            degree: node.links.length,
            ...(this.weighted ? { strength: node.strength } : {}),
            ...attributeMeasures(node.attributes, numeric),
          },
          groups,
        };
      }));

    // The value each row speaks is the node's magnitude, which on a weighted
    // chart is its total link weight; the degree is then a column to sort by
    // rather than a second number read on every row.
    const degree: ObjectMeasure = { id: 'degree', label: linkLabel, spoken: !this.weighted };
    const strength: ObjectMeasure = { id: 'strength', label: strengthLabel, spoken: true };
    const byStrength = this.weighted && measureVaries(objects, strength.id);
    const betweenness: ObjectMeasure = {
      id: 'betweenness',
      label: t('model.objectMeasureBetweenness'),
      spoken: false,
    };
    const closeness: ObjectMeasure = {
      id: 'closeness',
      label: t('model.objectMeasureCloseness'),
      spoken: false,
    };
    const attributes: ObjectMeasure[] = numeric
      .map(key => ({ id: attributeMeasureId(key), label: key, spoken: false }))
      .filter(measure => measureVaries(objects, measure.id));
    // Every degree alike -- a ring, a set of pairs -- and a sort by it would
    // only repeat another order under a new name.
    const byDegree = measureVaries(objects, degree.id);
    // A node is between two others only in a group of three or more that is
    // not linked all to all: pairs, triangles and isolated nodes would score
    // every node alike, and a sort by that would only repeat another order.
    const central = this.components.some(members => members.length >= 3
      && members.reduce((links, at) => links + this.nodes[at].links.length, 0) / 2
      < (members.length * (members.length - 1)) / 2)
    && withinCentralityBudget(this.nodes.map(node => node.links));

    const sorts: ObjectSortOption[] = [
      nameSort(),
      ...(byStrength
        ? [measureSort(strength, 'descending'), measureSort(strength, 'ascending')]
        : []),
      ...(byDegree ? [measureSort(degree, 'descending'), measureSort(degree, 'ascending')] : []),
      ...(central
        ? [measureSort(betweenness, 'descending'), measureSort(closeness, 'descending')]
        : []),
      ...attributes.map(measure => measureSort(measure, 'descending')),
      chartOrderSort(t('model.objectOrderGroups')),
    ];

    const candidates: ObjectFilterOption[] = [];
    if (current !== null && current.links.length > 0) {
      candidates.push({
        id: LINKED_TO_CURRENT,
        label: t('model.objectFilterLinkedTo', { name: current.name }),
      });
    }
    // The groups that are groups, largest first. A single one is offered only
    // beside unlinked nodes, where it is the linked part of the chart; alone,
    // it is the whole chart, and `offerFilters` drops it as such.
    this.components.slice(0, FILTERED_GROUPS).forEach((members, component) => {
      if (members.length > 1) {
        candidates.push({
          id: groupFilterId(component),
          label: t('model.objectFilterGroup', { index: component + 1 }),
        });
      }
    });
    if (clustered) {
      this.clusters.members.slice(0, FILTERED_GROUPS).forEach((_, cluster) => {
        candidates.push({
          id: clusterFilterId(cluster),
          label: t('model.objectFilterCluster', { name: this.clusterName(cluster) }),
        });
      });
    }
    candidates.push({ id: UNLINKED, label: t('model.objectFilterUnlinked') });
    for (const [name, values] of shared) {
      for (const value of values) {
        candidates.push({
          id: attributeFilterId(name, value),
          label: t('model.objectFilterAttribute', { name, value }),
        });
      }
    }

    return {
      title: t('model.objectsNodes'),
      count: counter('model.objectNodesOne', 'model.objectNodesMany'),
      objects,
      measures: [
        ...(byStrength ? [strength] : []),
        ...(byDegree ? [degree] : []),
        ...(central ? [betweenness, closeness] : []),
        ...attributes,
      ],
      sorts,
      filters: offerFilters(objects, candidates),
      ...(central
        ? {
            deferred: {
              betweenness: () => this.centralityInListOrder().betweenness,
              closeness: () => this.centralityInListOrder().closeness,
            },
          }
        : {}),
    };
  }

  /**
   * Betweenness and closeness for every node, in the object list's order,
   * worked out on the first call and kept.
   *
   * The links are undirected, deduplicated and free of loops, which is the
   * adjacency {@link centrality} asks for.
   *
   * @returns Both measures, one value per listed node
   */
  private centralityInListOrder(): Centrality {
    if (this.centralityByObject === null) {
      const { betweenness, closeness } = centrality(this.nodes.map(node => node.links));
      const listed = this.components.flat();
      this.centralityByObject = {
        betweenness: listed.map(at => betweenness[at]),
        closeness: listed.map(at => closeness[at]),
      };
    }
    return this.centralityByObject;
  }

  public get description(): DescriptionState {
    const edges = this.nodes.reduce((n, node) => n + node.links.length, 0) / 2;
    const isolated = this.nodes.filter(node => node.links.length === 0);
    const grouped = this.components.length > 1;

    const stats: DescriptionState['stats'] = [
      { label: t('model.statNumberOfNodes'), value: this.nodes.length },
      { label: t('model.statNumberOfLinks'), value: edges },
    ];

    if (this.selfLinks > 0) {
      // Kept out of every degree on purpose, so the count above is short of
      // the lines the chart drew and a reader comparing the two would find
      // one missing with nothing to explain it.
      stats.push({ label: t('model.statSelfLinks'), value: this.selfLinks });
    }

    stats.push({ label: t('model.statSeparateGroups'), value: this.components.length });

    // The range the pitch is scaled against, so a reader hearing degree knows
    // what the two ends of the register mean. `Most connected` names the top
    // of it and nothing named the bottom, which leaves "Ada 4" with nothing
    // to be read against short of walking every node.
    stats.push({
      label: t('model.statLinksPerNode'),
      value: MathUtil.spannedOrMissing(this.minDegree, this.maxDegree),
    });

    if (this.weighted) {
      stats.push(...this.weightStats());
    }

    const hubs = [...this.nodes]
      .filter(node => node.links.length > 0)
      .sort((a, b) => b.links.length - a.links.length)
      .slice(0, NAMED_NODES);
    if (hubs.length > 0) {
      // The hub is usually the whole reason the chart was drawn, and it is
      // the one thing a reader walking node by node would have to hold every
      // degree in mind to find.
      stats.push({
        label: t('model.statMostConnected'),
        value: hubs
          .map(node => t('model.networkNodeDegree', {
            name: node.name,
            count: node.links.length,
          }))
          .join(', '),
      });
    }

    // Only the components that are groups. Every isolated node is a component
    // of its own, so a chart with fifty of them listed `1` fifty times here
    // and then named them again under `Unconnected` -- the same fact twice,
    // at length. Capped for the reason every other list in the dialog is.
    const clusters = this.components.filter(members => members.length > 1);
    if (clusters.length > 1 || (clusters.length > 0 && isolated.length > 0)) {
      // How the chart breaks up, which is structure a reader following links
      // can never discover -- links do not cross between groups, which is
      // what makes them groups.
      const shown = clusters.slice(0, NAMED_NODES).map(members => members.length).join(', ');
      stats.push({
        // "Linked", because the count two lines up includes every isolated
        // node as a component of its own while this lists only the groups. A
        // bare "Group sizes: 5, 2" under "Separate groups: 3" reads as a third
        // size having been dropped, and a reader should not have to reconcile
        // it against the `Unconnected` line below to hear that it was not.
        label: t('model.statLinkedGroupSizes'),
        value: clusters.length > NAMED_NODES
          ? t('model.networkAndMoreList', {
              shown,
              count: clusters.length - NAMED_NODES,
            })
          : shown,
      });
    }

    if (this.isClustered) {
      stats.push(...this.clusterStats());
    }

    if (isolated.length > 0) {
      // The count and then the names, which stop where every other list in
      // MAIDR stops. Cut silently, `50: Ada, Bo, Cy, Di, Ed` read as a list
      // of fifty that had lost forty-five of its names.
      const shown = isolated.slice(0, NAMED_NODES).map(node => node.name).join(', ');
      stats.push({
        label: t('model.statUnconnected'),
        value: isolated.length > NAMED_NODES
          ? t('model.networkIsolatedListMore', {
              count: isolated.length,
              shown,
              more: isolated.length - NAMED_NODES,
            })
          : t('model.networkIsolatedList', { count: isolated.length, shown }),
      });
    }

    // Every attribute any node declares, in first-seen order, one column each.
    const keys = [...new Set(this.nodes.flatMap(node => Object.keys(node.attributes)))];

    return {
      chartType: this.getChartTypeLabel(),
      title: this.title,
      axes: this.getDescriptionAxes(),
      stats,
      dataTable: {
        headers: [
          this.nodeLabel,
          ...(this.weighted ? [this.strengthLabel] : []),
          this.linkLabel,
          ...(grouped ? [t('model.nounGroup')] : []),
          t('model.tableLinkedTo'),
          ...keys,
        ],
        // The node sits on x and its degree on y, as `text` announces them.
        // `Group` is a position among the components and `Linked to` is
        // several names joined into one cell rather than one x reading, so
        // neither takes an axis. Built on `grouped`, like the headers above.
        // On a weighted chart the total is the reading on y, and the count
        // beside it is a column of its own.
        columnAxes: [
          'x',
          'y',
          ...(this.weighted ? [undefined] : []),
          ...(grouped ? [undefined] : []),
          undefined,
          ...keys.map(() => undefined),
        ],
        // Walked component by component, most connected first, which is the
        // order the arrows take a reader through the chart and the order the
        // group sizes above are in. `this.nodes` is the order the producer
        // declared its links in, which is nothing a reader ever sees -- and
        // the group a node is in, which every move announces, was not in the
        // table at all.
        rows: this.components.flatMap((members, component) =>
          members.map((at) => {
            const node = this.nodes[at];
            const attributes = new Map(Object.entries(node.attributes));
            return [
              node.name,
              ...(this.weighted ? [node.strength] : []),
              node.links.length,
              ...(grouped
                ? [t('model.networkGroupCell', {
                    index: component + 1,
                    total: this.components.length,
                  })]
                : []),
              node.links.map((_, link) => this.linkedName(node, link)).join(', '),
              ...keys.map(key => String(attributes.get(key) ?? '')),
            ];
          })),
      },
    };
  }

  /**
   * What the description says about the clusters, on a chart that has them.
   *
   * The clumps a sighted reader sees before any one node, largest first and
   * each named by its hub, and the nodes that hold them
   * together: the ones with links into the most other clusters.
   *
   * @returns The stats, in the order the dialog lists them
   */
  private clusterStats(): DescriptionState['stats'] {
    const { members } = this.clusters;
    const named = (shown: string[], total: number): string => (total > shown.length
      ? t('model.networkAndMoreList', { shown: shown.join(', '), count: total - shown.length })
      : shown.join(', '));

    const sizes = members.slice(0, NAMED_NODES).map((nodes, cluster) =>
      t('model.networkClusterSize', { name: this.clusterName(cluster), size: nodes.length }));
    const bridges = this.nodes
      .map(node => ({ name: node.name, count: this.clustersReachedFrom(node).length }))
      .filter(node => node.count > 0)
      .sort((a, b) => b.count - a.count);

    return [
      { label: t('model.statClusters'), value: members.length },
      { label: t('model.statClusterSizes'), value: named(sizes, members.length) },
      {
        label: t('model.statBridges'),
        value: named(
          bridges.slice(0, NAMED_NODES).map(node => t('model.networkNodeDegree', node)),
          bridges.length,
        ),
      },
    ];
  }

  /**
   * What the description says about the weights, on a chart that has them.
   *
   * The range of a link's weight, the strongest links by name -- the widest
   * lines, which are what the chart is drawn to show and what a reader
   * walking node by node would have to hold every weight in mind to find --
   * and the range of a node's total, which is what the pitch is scaled
   * against.
   *
   * @returns The stats, in the order the dialog lists them
   */
  private weightStats(): DescriptionState['stats'] {
    // Each link once, from its lower-numbered end.
    const pairs = this.nodes.flatMap(node =>
      node.links.flatMap((other, at) => {
        const weight = node.weights[at];
        return other > node.id && weight !== null
          ? [{ source: node.name, target: this.nodes[other].name, weight }]
          : [];
      }));
    const weights = pairs.map(pair => pair.weight);
    const strongest = [...pairs]
      .sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight))
      .slice(0, NAMED_NODES);

    return [
      {
        label: this.weightLabel,
        value: MathUtil.spannedOrMissing(MathUtil.safeMin(weights), MathUtil.safeMax(weights)),
      },
      {
        label: t('model.statStrongestLinks'),
        value: strongest
          .map(pair => t('model.networkLinkPair', {
            source: pair.source,
            target: pair.target,
            weight: defaultFormat(pair.weight),
          }))
          .join(', '),
      },
      {
        label: this.strengthLabel,
        value: MathUtil.spannedOrMissing(this.minMagnitude, this.maxMagnitude),
      },
    ];
  }

  /**
   * Maps the declared links onto their drawn lines.
   *
   * A selector list is one entry per **link**, in declared order, because a
   * line is what the chart draws between two nodes. The cursor sits on a
   * node, so a node highlights every line it touches, and the element drawn
   * for the node itself where the layer names one.
   *
   * @param selectors - Whatever the layer declared
   * @param declared - How many links the layer declared
   * @returns Elements in the cursor's own shape, or null
   */
  private mapToSvgElements(
    selectors: MaidrLayer['selectors'],
    declared: number,
  ): (SVGElement[] | SVGElement)[][] | null {
    // Resolved live first and cloned only once the count fits. A clone is
    // inserted beside its original the moment it is made, so declining after
    // cloning left every copy in the chart for `dispose()` never to reach --
    // and the next resolution matched the copies too.
    let live: SVGElement[] = [];
    if (typeof selectors === 'string') {
      live = Svg.selectAllElements(selectors, false);
    } else if (Array.isArray(selectors) && selectors.every(one => typeof one === 'string')) {
      live = selectors.flatMap(one => Svg.selectAllElements(one, false));
    }
    if (live.length !== declared) {
      live = [];
    }
    const drawn = this.nodes.flatMap((node): [number, SVGElement][] => {
      const [element] = node.selector ? Svg.selectAllElements(node.selector, false) : [];
      return element === undefined ? [] : [[node.id, element]];
    });
    if (live.length === 0 && drawn.length === 0) {
      return null;
    }
    const flat = live.map(element => Svg.cloneHidden(element));
    this.lines = flat;
    this.marks = new Map(drawn.map(([id, element]) => [id, Svg.cloneHidden(element)]));

    // The node, and every line drawn to it, so the node is where the outlined
    // lines meet. A line has two ends, and one line alone was the same
    // highlight on both of them. An isolated node whose own element the layer
    // does not name has nothing to point at and gets a hidden placeholder,
    // which is the honest answer rather than a line belonging to somebody
    // else.
    return this.grid.map(row =>
      row.map((node) => {
        const mark = node === null ? undefined : this.marks.get(node.id);
        const elements = [mark, ...NetworkTrace.linesOf(node).map(at => flat[at])]
          .filter((element): element is SVGElement => element !== undefined);
        return elements.length > 0 ? elements : Svg.createEmptyElement();
      }));
  }

  /**
   * Every line the selectors resolved to, each once, and every node.
   *
   * The inherited walk over `highlightValues` would list each line twice,
   * once under each of its ends, and the tactile view would draw it twice.
   *
   * @returns The line clones, in declared link order, then the node clones
   */
  public override getAllHighlightElements(): SVGElement[] {
    return [...this.lines, ...this.marks.values()];
  }

  /**
   * Removes every line and node clone, not only the ones the highlight covers.
   *
   * `AbstractTrace.dispose()` walks `highlightValues`, which holds no loop; a
   * loop is referenced only from {@link lines}, and left in the chart it
   * accumulated on every focus cycle and live-data rebuild.
   */
  public override dispose(): void {
    for (const element of this.getAllHighlightElements()) {
      if (Svg.isOwned(element)) {
        element.remove();
      }
    }
    this.lines = [];
    this.marks.clear();
    super.dispose();
  }

  /**
   * The lines a node's highlight covers, as their positions in the declared
   * link array.
   *
   * **This is the single expression both highlight channels read.**
   * `mapToSvgElements` outlines these lines and {@link highlightedPointIndices}
   * names them. Writing the rule twice is how the two would come to disagree
   * -- an adapter publishing one link while the SVG path outlined another
   * puts a canvas highlight and an SVG highlight on different lines for the
   * same trace at the same cursor position, which reads as correct and is not.
   *
   * Every line the node touches, so the node is where they meet: one line
   * alone, the one to its most connected neighbour, was the same highlight
   * on Ana and on Chloe when each was the other's. Two nodes still share one
   * when they are a group of two by themselves, which a line between them
   * cannot tell apart. `linkAt` runs parallel to `links`, which is sorted
   * most-connected first, so the line the rotor's first step from here
   * travels comes first. A `-1` marks a neighbour no declared link was found
   * for, and an isolated node has no entry at all; both mean "no line",
   * which is honest rather than pointing at somebody else's.
   *
   * @param node - The node under the cursor, or null where the grid is empty
   * @returns Its lines' indices into the declared links, none when the node
   *   has no line drawn for it
   */
  private static linesOf(node: NetworkNode | null): number[] {
    return node === null ? [] : node.linkAt.filter(at => at >= 0);
  }

  /**
   * The lines the highlight currently covers, as indices into this layer's
   * `data` array.
   *
   * This is `highlight` answered in a renderer-neutral currency. A network
   * drawn on a canvas has no SVG elements for `selectors` to reach, and an
   * adapter that rebuilt the component walk to find the node itself would drift
   * from {@link findComponents} silently -- so the trace names the line by the
   * position it occupies in the link array the adapter supplied, and the
   * adapter inverts that against its own extraction walk.
   *
   * Derived from {@link linesOf}, the same expression `mapToSvgElements` indexes
   * its elements with, so the canvas highlight and the SVG highlight cannot
   * name different lines.
   *
   * Deliberately not gated on SVG availability: a canvas chart has no elements
   * by definition, and that is the case this exists to serve.
   *
   * @returns Indices into `layer.data`, or nothing when the cursor is on no
   *   node or on an isolated one.
   */
  public get highlightedPointIndices(): readonly number[] {
    if (this.isInitialEntry) {
      // The inherited `highlight` reports out of bounds until the cursor has
      // entered the trace; an empty array is how this channel says the same
      // thing, so the two agree at every position including this one.
      return [];
    }
    return NetworkTrace.linesOf(this.current);
  }

  protected findNearestPoint(): NearestPoint | null {
    // The cursor is addressed by component and degree rank, neither of which
    // is where anything is drawn -- and where a force-directed node lands is
    // a fact about the solver rather than about the data.
    return null;
  }

  /**
   * The most and the least connected nodes, for `]`, `[` and the Go To
   * dialog.
   *
   * A node's value is its degree, the number of links every move announces
   * and the pitch plays, and the most connected is the hub the description
   * names. Every node holding an extreme is offered, group by group in the
   * order the arrows walk them, so a tie is walked; a node linked only to
   * itself has a degree of 0, as everywhere else on this chart.
   *
   * @returns The targets, or none for a chart with no node
   */
  public override getExtremaTargets(): ExtremaTarget[] {
    if (this.nodes.length === 0) {
      return [];
    }
    const at = (degree: number, type: 'max' | 'min'): ExtremaTarget[] =>
      this.grid.flatMap((group, component) => group.flatMap((node, index) => (
        node === null || this.magnitudes[component][index] !== degree
          ? []
          : [{
              ...extremumAt(
                t(type === 'max' ? 'model.extremaMaxPoint' : 'model.extremaMinPoint'),
                node.name,
              ),
              value: degree,
              pointIndex: index,
              segment: node.name,
              type,
              groupIndex: component,
              categoryIndex: index,
              navigationType: 'group' as const,
            }]
      )));
    return [...at(this.maxMagnitude, 'max'), ...at(this.minMagnitude, 'min')];
  }

  /**
   * Moves to the node a target names, as any jump does.
   *
   * @param target - A target from {@link NetworkTrace.getExtremaTargets}
   */
  public override navigateToExtrema(target: ExtremaTarget): void {
    if (target.groupIndex !== undefined && target.categoryIndex !== undefined) {
      this.moveToIndex(target.groupIndex, target.categoryIndex);
    }
  }
}
