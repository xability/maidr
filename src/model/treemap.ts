import type { ExtremaTarget } from '@type/extrema';
import type { MaidrLayer, TreemapPoint } from '@type/grammar';
import type { Coordinate, MovableDirection, Node } from '@type/movable';
import type { XValue } from '@type/navigation';
import type {
  ChartObject,
  ChartObjectList,
  ObjectFilterOption,
  ObjectMeasure,
  ObjectSortOption,
} from '@type/objectList';
import type { AudioState, BrailleState, DescriptionState, HighlightState, TextAside, TextState, TraceEmptyState, TraceState } from '@type/state';
import type { Dimension, NearestPoint, RotorFilterUnit } from './abstract';
import { TraceType } from '@type/grammar';
import { defaultFormat, fixedText, listSeparator } from '@util/format';
import { t } from '@util/i18n';
import { MathUtil } from '@util/math';
import { findNamedCell } from '@util/navigation';
import {
  chartOrderSort,
  counter,
  measureSort,
  measureVaries,
  nameSort,
  occurrenceKeys,
  offerFilters,
} from '@util/objectList';
import { Svg } from '@util/svg';
import { AbstractTrace, named } from './abstract';
import { extremumAt } from './extremaTarget';
import { MovableGraph } from './movable';

/**
 * One node of the tree, resolved from the declared points.
 *
 * Address is `(depth, index)` -- the coordinate the {@link MovableGraph} and
 * every modality index by -- while `parent` and `children` carry the shape
 * the address cannot: two nodes at the same depth are neighbours in the
 * address space and may sit in entirely different subtrees.
 */
interface TreeNode {
  /** What the node is called, among its siblings. */
  name: string;
  /**
   * The path it was declared at, root first and ending in its own name, as
   * the layer wrote it.
   *
   * Kept raw rather than rebuilt from the names, which are strings: `1` and
   * `'1'` are two nodes here, and joining their names would make them one.
   */
  path: readonly (string | number)[];
  /** How deep it sits, with a top-level node at zero. */
  depth: number;
  /** Its position among every node at that depth, in declared order. */
  index: number;
  /** Its parent's address, or null for a top-level node. */
  parent: Coordinate | null;
  /** Its children's addresses, in declared order. */
  children: Coordinate[];
  /** The magnitude the layer declared for it, or NaN. */
  declared: number;
  /** Its magnitude: the declared one, or its children's total. */
  value: number;
  /** Index into the declared array, for highlight selectors. */
  source: number | null;
  /** What sort of node its point says it is, when it says. */
  kind?: string;
}

/** The rotor unit's key, which the trace recognises a move request by. */
const LEVEL_ROTOR_KEY = 'level';

/**
 * Rotor unit that walks a whole level of the tree, across parents.
 *
 * Built per call rather than held as a constant, because its words are
 * translated and the trace outlives a language change.
 *
 * @returns The unit, named in the active language
 */
function levelRotorUnit(): RotorFilterUnit {
  return {
    key: LEVEL_ROTOR_KEY,
    label: t('model.rotorUnitLevel'),
    noun: t('model.rotorNounNodesOnLevel'),
  };
}

/** How many branches the top-level breakdown names before it stops. */
const NAMED_BRANCHES = 8;

/** The object list's measures, by id. */
const VALUE_MEASURE = 'value';
const CHILDREN_MEASURE = 'children';
const DESCENDANTS_MEASURE = 'descendants';

/**
 * The object list's filters, by id. Inside-current names whichever node the
 * cursor is on, so its id says where it points rather than what it is called.
 */
const INSIDE_CURRENT = 'inside-current';
const LEAVES = 'leaves';
const BRANCHES = 'branches';

/**
 * The id of the object list's filter for one level of the tree.
 *
 * @param depth - The level, with the top at zero
 * @returns The id, counted from 1 as the level is named
 */
function levelFilterId(depth: number): string {
  return `level-${depth + 1}`;
}

/**
 * What a hierarchy calls its node dimension when the layer names no x axis.
 *
 * @returns The label in the active language
 */
function nodeAxis(): string {
  return t('model.tableNode');
}

/**
 * What a hierarchy calls its value dimension when the layer names no y axis.
 *
 * @returns The label in the active language
 */
function valueAxis(): string {
  return t('model.tableValue');
}

/** Formats a fraction as a percentage, to one decimal place. */
function asPercent(fraction: number): string {
  return `${fixedText(fraction * 100, 1)}%`;
}

/**
 * Trace implementation for treemaps and any other hierarchy laid out as area.
 *
 * A treemap encodes a tree as nested rectangles whose area is a magnitude.
 * Every other trace in MAIDR is a flat grid, and a tree read as one loses the
 * only thing the chart is drawn to show: a list of thirty leaves says nothing
 * about which three of them make up most of Europe.
 *
 * **The tree navigates as a tree, on the arrow keys that already exist.** Up
 * returns to the parent, down enters the first child, left and right walk the
 * siblings -- the file-manager interaction, which is the one a reader already
 * has. No new command, no new keybinding: a node's address is `(depth,
 * index-at-that-depth)`, and {@link MovableGraph} already navigates an
 * arbitrary graph over such addresses. Siblings are linked to each other and
 * nothing else, so left and right stay inside one parent; a cousin is reached
 * by going up, across and back down, which is what the tree structure means.
 *
 * **This is a chart a non-visual reading can do better than a visual one.** A
 * sighted reader compares areas by eye and is poor at it -- that is the
 * standing criticism of the form. A reader given the tree is told each node's
 * exact share of its parent, which is the comparison the rectangles are drawn
 * to support and the one the eye estimates worst.
 *
 * **The hierarchy is declared as a path, never as a parent pointer.** A path
 * is acyclic by construction and cannot be orphaned: a node whose ancestors
 * are named is placed, and there is no id to dangle. Producers all have it --
 * a `d3.hierarchy` walk yields it directly, and Plotly's `labels`/`parents`
 * pair resolves to it -- and it is also the breadcrumb, so the reader is told
 * where they are out of the same field that put them there.
 *
 * Interior nodes need not be declared. A layer that emits only its leaves --
 * which is what a treemap draws -- gets its interior nodes and their totals
 * derived. A layer that declares them keeps the declared numbers, since a
 * parent may carry mass of its own that no child accounts for, and a total
 * that disagrees with the sum of its children is a fact about the data rather
 * than an error to correct.
 */
export class TreemapTrace extends AbstractTrace {
  /**
   * `]` and `[` go to the largest and the smallest leaf, and the Go To dialog
   * lists them: see {@link TreemapTrace.getExtremaTargets}. A tree whose
   * nodes carry no magnitudes offers none.
   *
   * Unrelated to `moveToExtreme`, the Ctrl+arrow jump out to the branch root
   * or in to the deepest descendant: that runs through the movable.
   */
  protected readonly supportsExtrema = true;
  protected readonly movable: MovableGraph;

  /** Every node, indexed the way the cursor addresses them. */
  private readonly nodes: (TreeNode | null)[][];

  /** Magnitudes in the same shape, which is what the modalities read. */
  private readonly nodeValues: number[][];

  /**
   * The range each depth's magnitudes are pitched and brailled against: the
   * depth's smallest value to its largest, or from zero for a depth whose
   * nodes all hold one value (see the constructor).
   */
  private readonly depthMin: number[];
  private readonly depthMax: number[];

  /**
   * Each node's child count plus one, shaped as `nodes` is, with the range
   * each depth is scaled over: what braille and the pitch carry for a tree
   * that declares no magnitude (see {@link TreemapTrace.valued}). A null node
   * counts as a leaf.
   *
   * The range runs from a leaf's 1 up to the depth's bushiest node, rather
   * than from the depth's own smallest count. A depth with no leaves on it --
   * a lone root, or a timeline's periods of one event each -- otherwise put
   * its least-branched node on the floor of the range, where it sounded and
   * read exactly as a leaf does.
   */
  private readonly shape: number[][];
  private readonly shapeMin: number[];
  private readonly shapeMax: number[];

  /**
   * Where each node sits among its siblings, shaped as `nodes` is: what Left
   * and Right walk, and what a treemap's and a pack's pan follows.
   */
  private readonly siblingPlace: number[][];

  /**
   * Whether the rotor is on the Level unit, where Left and Right walk the
   * whole level across parents (see {@link moveToExtreme}).
   */
  private walkingLevel = false;

  /** Every top-level node's total, added up. */
  private readonly grandTotal: number;

  /**
   * Whether any node declared a magnitude at all.
   *
   * `TreemapPoint.y` is optional because an interior node's value is
   * ordinarily the sum of its children. A tree in which *no* node declares
   * one is a different thing: a pure hierarchy, which is what an org chart
   * is, and it has no magnitude to announce anywhere. Measured on a
   * Highcharts organization chart, every node's `value` and `weight` came
   * back null and the library's own internal `sum` was 1 for every node
   * alike, because it assigns one unit per link for layout (#1153).
   *
   * Read as an ordinary tree, such a chart announced `0` on every node and
   * derived shares from it -- and declaring Highcharts' own 1 instead was
   * strictly worse, because two siblings were then each announced as 100% of
   * their parent. What a reader actually wants from a pure hierarchy is
   * already here and already right: the navigation, the `Path` and the
   * `Children` count.
   *
   * A *mixed* tree is untouched. An undeclared interior node summing its
   * children is the documented ordinary case, and one declared magnitude
   * anywhere makes this true.
   */
  private readonly valued: boolean;

  /**
   * Where each node sits around the dial, in radians, shaped as `nodes` is.
   *
   * A sunburst lays a node's children across its own arc in proportion to
   * their values, so the angle is derived from the tree rather than declared:
   * it is the layout, computed the way the chart was drawn. Only a sunburst
   * reads it -- a treemap and an icicle are rectangular and have no dial.
   */
  private readonly midAngles: number[][];

  protected readonly highlightValues: SVGElement[][] | null;

  /**
   * Creates a new treemap trace.
   *
   * @param layer - The MAIDR layer carrying the nodes
   */
  public constructor(layer: MaidrLayer) {
    super(layer);

    const points = layer.data as TreemapPoint[];
    this.valued = points.some(
      point => typeof point.y === 'number' && Number.isFinite(point.y),
    );
    this.nodes = TreemapTrace.buildTree(points);
    this.nodeValues = this.nodes.map(level =>
      level.map(node => node?.value ?? Number.NaN));
    this.depthMax = this.nodeValues.map(level => MathUtil.safeMax(level));
    // A depth whose nodes all hold one value -- the lone root of a hierarchy
    // drawn from one root, as Plotly's sunbursts, treemaps and icicles usually
    // are -- has no spread to place them in, and an empty range is heard at
    // the bottom of the register: the root, the largest value on the chart,
    // played the lowest note and its largest child the highest. Measured from
    // zero, such a depth is heard, and read, at the top.
    this.depthMin = this.nodeValues.map((level, depth) => {
      const min = MathUtil.safeMin(level);
      return min === this.depthMax[depth] ? Math.min(0, min) : min;
    });
    this.shape = this.nodes.map(level => level.map(node => (node?.children.length ?? 0) + 1));
    this.shapeMin = this.shape.map(() => 1);
    this.shapeMax = this.shape.map(level => MathUtil.safeMax(level));
    this.grandTotal = (this.nodes[0] ?? []).reduce(
      (total, node) => total + (node?.value ?? 0),
      0,
    );
    this.midAngles = this.layOutAngles();
    this.siblingPlace = this.placeAmongSiblings();
    this.highlightValues = this.mapToSvgElements(layer.selectors, points.length);
    this.movable = new MovableGraph(this.buildGraph());
  }

  /**
   * Resolves the declared points into a tree addressed by depth and index.
   *
   * Every ancestor named by a path exists whether or not it was declared, so
   * a layer emitting only its leaves is a complete tree. Order within a level
   * is the order the producer declared its nodes in, which is the order the
   * rectangles were drawn and therefore the order the selectors are in.
   *
   * @param points - The declared nodes
   * @returns Every node, indexed by depth then by position within it
   */
  private static buildTree(points: TreemapPoint[]): (TreeNode | null)[][] {
    const levels: TreeNode[][] = [];
    // Keyed by the joined path, which cannot collide the way a string key
    // built from names alone could: the map is nested one level per ancestor.
    const byPath = new Map<string, TreeNode>();

    /**
     * The node at a path, created along with any missing ancestor.
     *
     * @param path - Names from the root down to the node
     * @returns The node
     */
    function ensure(path: readonly (string | number)[]): TreeNode {
      const key = JSON.stringify(path);
      const existing = byPath.get(key);
      if (existing !== undefined) {
        return existing;
      }

      const depth = path.length - 1;
      const parent = depth > 0 ? ensure(path.slice(0, -1)) : null;
      const level = levels[depth] ?? (levels[depth] = []);
      const node: TreeNode = {
        name: String(path[path.length - 1]),
        path,
        depth,
        index: level.length,
        parent: parent === null ? null : { row: parent.depth, col: parent.index },
        children: [],
        declared: Number.NaN,
        value: 0,
        source: null,
      };
      level.push(node);
      byPath.set(key, node);
      parent?.children.push({ row: depth, col: node.index });
      return node;
    }

    for (const [source, point] of points.entries()) {
      const path = [...(point.path ?? []), point.x];
      const node = ensure(path);
      node.source = source;
      if (typeof point.y === 'number' && Number.isFinite(point.y)) {
        node.declared = point.y;
      }
      const kind = typeof point.kind === 'string' ? point.kind.trim() : '';
      if (kind !== '') {
        node.kind = kind;
      }
    }

    // Deepest first, so a parent's children are already totalled when it is
    // reached. A declared total wins over the derived one: a parent may carry
    // mass no child accounts for, and correcting it would be inventing data.
    for (let depth = levels.length - 1; depth >= 0; depth--) {
      for (const node of levels[depth]) {
        node.value = Number.isFinite(node.declared)
          ? node.declared
          : node.children.reduce(
              (total, child) => total + (levels[child.row][child.col]?.value ?? 0),
              0,
            );
      }
    }

    return levels;
  }

  /**
   * Wires the tree into the graph the cursor walks.
   *
   * `up` is the parent and `down` the first child, so a level of the tree is
   * entered and left the way a folder is. `left` and `right` are **siblings**
   * rather than neighbours at the same depth: two adjacent entries of a level
   * may belong to different parents, and stepping between them would carry
   * the reader into another subtree without saying so.
   *
   * @returns The navigation graph, addressed as the nodes are
   */
  private buildGraph(): (Node | null)[][] {
    const roots: Coordinate[] = (this.nodes[0] ?? []).map((_, col) => ({ row: 0, col }));

    return this.nodes.map(level =>
      level.map((node) => {
        if (node === null) {
          return null;
        }
        const siblings = this.siblingsOf(node, roots);
        const at = this.siblingPlace[node.depth][node.index];
        return {
          up: node.parent,
          down: node.children[0] ?? null,
          left: at > 0 ? siblings[at - 1] : null,
          right: at >= 0 && at < siblings.length - 1 ? siblings[at + 1] : null,
          // Out to the top of this branch, and in to the end of its first
          // line of descent -- the extremes of the axis these keys move on.
          // Each is null where the node already is that extreme, as left and
          // right are: a jump to the node itself replayed it, and with the
          // text off a press that went nowhere sounded like a step.
          top: this.rootOf(node),
          bottom: this.deepestOf(node),
          start: at > 0 ? siblings[0] : null,
          end: at >= 0 && at < siblings.length - 1 ? siblings[siblings.length - 1] : null,
        };
      }));
  }

  /**
   * Where every node sits among its siblings, worked out in one pass over the
   * tree. Searching a node's sibling list for the node instead reads the
   * whole list once per sibling, so a parent with k children costs O(k^2) --
   * and a flat treemap, which is what a disk-usage or a market-cap chart is,
   * hangs every leaf off a single parent.
   *
   * @returns Each node's index among its parent's children, or among the
   *   top-level nodes; -1 where no node is
   */
  private placeAmongSiblings(): number[][] {
    const places = this.nodes.map(level => level.map(() => -1));
    (this.nodes[0] ?? []).forEach((_, col) => {
      places[0][col] = col;
    });
    for (const level of this.nodes) {
      for (const node of level) {
        node?.children.forEach((child, at) => {
          places[child.row][child.col] = at;
        });
      }
    }
    return places;
  }

  /**
   * The addresses of a node's siblings, itself included.
   *
   * @param node - The node to place
   * @param roots - The top-level addresses, built once for the whole tree
   * @returns Its parent's children, or the top-level nodes
   */
  private siblingsOf(node: TreeNode, roots: Coordinate[]): Coordinate[] {
    if (node.parent === null) {
      return roots;
    }
    const parent = this.nodes[node.parent.row]?.[node.parent.col];
    return parent?.children ?? [];
  }

  /**
   * The top-level ancestor of a node, which is its branch of the tree.
   *
   * @param node - The node to trace back from
   * @returns The ancestor's address, or null when the node is already one
   */
  private rootOf(node: TreeNode): Coordinate | null {
    let at = node.parent;
    while (at !== null) {
      const parent = this.nodes[at.row]?.[at.col];
      if (parent?.parent == null) {
        return at;
      }
      at = parent.parent;
    }
    return null;
  }

  /**
   * The end of a node's first line of descent.
   *
   * @param node - The node to descend from
   * @returns The deepest first-child's address, or null for a leaf
   */
  private deepestOf(node: TreeNode): Coordinate | null {
    let at: Coordinate | null = node.children[0] ?? null;
    let deepest: Coordinate | null = at;
    while (at !== null) {
      const child: TreeNode | null = this.nodes[at.row]?.[at.col] ?? null;
      at = child?.children[0] ?? null;
      deepest = at ?? deepest;
    }
    return deepest;
  }

  /** The node the cursor is on, when it is on one. */
  private get current(): TreeNode | null {
    return this.nodes[this.row]?.[this.col] ?? null;
  }

  /**
   * The state, with where the node sits among the siblings the arrows walk.
   *
   * The pan and the braille grid both run across a whole depth -- every node
   * at it, whoever its parent -- so a position read from either said a lone
   * card in a kanban's second column was "column 3 of 4", where left and
   * right said there was nothing beside it.
   *
   * @returns The trace state
   */
  public override get state(): TraceState {
    const state = super.state;
    const node = this.current;
    if (state.empty || node === null) {
      return state;
    }
    const parent = node.parent === null ? null : this.nodes[node.parent.row]?.[node.parent.col] ?? null;
    return {
      ...state,
      treePosition: {
        index: this.siblingPlace[this.row]?.[this.col] ?? 0,
        count: parent === null ? (this.nodes[0]?.length ?? 0) : parent.children.length,
        level: this.row,
        levels: this.nodes.length,
        ...(parent === null ? {} : { parent: parent.name }),
      },
    };
  }

  /**
   * The node's name, which is what another layer of the same chart can find
   * it by. The default read a magnitude or nothing, so a layer switch landed a
   * reader on whatever came first rather than on the same node.
   *
   * @returns The name of the node under the cursor, or null off the chart
   */
  public override getCurrentXValue(): XValue | null {
    return this.current?.name ?? null;
  }

  /**
   * Moves to the node carrying a name, keeping the cursor where it is when
   * it already does (see {@link findNamedCell}).
   *
   * @param xValue - The name another layer was on
   * @returns True when a node carries it and the cursor moved there
   */
  public override moveToXValue(xValue: XValue): boolean {
    // Null when the layer left has no X: `String(null)` would find a node
    // named "null".
    if (xValue === null || xValue === undefined) {
      return false;
    }
    const at = findNamedCell(this.nodes, String(xValue), this.row, this.col);
    return at !== null && this.moveToIndex(at.row, at.col);
  }

  public override hasXValue(xValue: XValue): boolean {
    return xValue !== null && xValue !== undefined
      && findNamedCell(this.nodes, String(xValue), this.row, this.col) !== null;
  }

  /**
   * What this chart calls a node, and what it calls a magnitude.
   *
   * A hierarchy has no scales, so a producer that authors no axis labels is
   * being accurate rather than careless -- the Chart.js and AnyChart branches
   * both do it deliberately. `xAxis` and `yAxis` fall back to the literal
   * `'X'` and `'Y'` for that layer, and while
   * {@link AbstractTrace.getDescriptionAxes} keeps those out of the dialog's
   * Axes block, the table header and the announcement beside it printed them:
   * a column of populations headed `Y`, read cell by cell as "Y, 1400".
   */
  private get nodeLabel(): string {
    return named(this.layer.axes?.x?.label, nodeAxis());
  }

  /**
   * What one node is called: the sort of node its point says it is, or the
   * layer's {@link TreemapTrace.nodeLabel} when it says nothing.
   *
   * @param node - The node
   * @returns The noun its name is announced with
   */
  private kindOf(node: TreeNode): string {
    return node.kind ?? this.nodeLabel;
  }

  /** @see {@link TreemapTrace.nodeLabel} */
  private get valueLabel(): string {
    return named(this.layer.axes?.y?.label, valueAxis());
  }

  protected get values(): number[][] {
    return this.nodeValues;
  }

  protected get audio(): AudioState {
    if (!this.valued) {
      // A pure hierarchy is pitched by its shape, the child count braille
      // shows (each node's count plus one, scaled per level from a leaf up):
      // a leaf the lowest, the bushiest node of its level the highest. Sounded as a
      // node with no value, every node played the empty tone -- the tone a
      // refused move plays, at the same pan -- so with text off a reader
      // could not tell a step onto a node from hitting the edge, and a flat
      // 0 would have claimed every node equal and small.
      return {
        freq: {
          min: this.shapeMin[this.row] ?? 0,
          max: this.shapeMax[this.row] ?? 0,
          raw: this.shape[this.row]?.[this.col] ?? Number.NaN,
        },
        panning: this.panning,
      };
    }
    const node = this.current;
    // Scaled within the depth rather than across the whole tree. A tree's
    // magnitudes fall by an order of magnitude per level, so a single scale
    // would put every leaf on the floor of the range and make the level a
    // reader is actually walking inaudible.
    return {
      freq: {
        min: this.depthMin[this.row] ?? 0,
        max: this.depthMax[this.row] ?? 0,
        raw: node?.value ?? 0,
      },
      panning: this.panning,
    };
  }

  /**
   * Where the sound sits in the stereo field.
   *
   * A sunburst is drawn around a dial, so the pan follows the node around it
   * rather than tracking an index: sweeping a ring goes out to one side and
   * comes back, which is what distinguishes a circle from a row and is the
   * pie's reasoning applied to a tree. `AudioService` reads the pan as
   * `interpolate(x, 0, cols - 1, -1, 1)`, so `cols: 2` makes the mapping
   * `2x - 1`, and `x = (sin θ + 1) / 2` lands the pan on `sin θ` exactly.
   *
   * A treemap and a pack tile each parent's own area with its children, so a
   * child pans by its place among its siblings: the zoomed-in view Left and
   * Right walk. Panned along the whole level instead, a branch's children
   * were squeezed into a slice of the field set by how many cousins came
   * before them -- a Graphviz patchwork's Cloud, drawn at the left, sounded
   * right of centre.
   *
   * A tree and an icicle draw each level as one row across every parent, in
   * order -- a kanban board's columns, a tidy tree's layers -- so they pan
   * along the level.
   *
   * @returns The panning state
   */
  private get panning(): AudioState['panning'] {
    if (this.type === TraceType.SUNBURST) {
      const angle = this.midAngles[this.row]?.[this.col];
      if (angle !== undefined && Number.isFinite(angle)) {
        return { x: (Math.sin(angle) + 1) / 2, y: this.row, rows: this.nodes.length, cols: 2 };
      }
    }
    const node = this.current;
    if ((this.type === TraceType.TREEMAP || this.type === TraceType.PACK) && node?.parent) {
      const parent = this.nodes[node.parent.row]?.[node.parent.col];
      return {
        x: Math.max(0, this.siblingPlace[this.row]?.[this.col] ?? 0),
        y: this.row,
        rows: this.nodes.length,
        cols: parent?.children.length ?? 1,
      };
    }
    return {
      x: this.col,
      y: this.row,
      rows: this.nodes.length,
      cols: this.nodes[this.row]?.length ?? 1,
    };
  }

  /**
   * The boundary tone sounds where the node the reader stopped at sounds: at
   * the edge of its siblings on a treemap or a pack, at its angle on a
   * sunburst. The base pans it by the node's index across the whole level.
   *
   * @returns The empty trace state, panned to the cursor's node
   */
  protected override get outOfBoundsState(): TraceEmptyState {
    return { empty: true, type: 'trace', traceType: this.type, audio: this.panning };
  }

  /**
   * Lays the tree out around the dial the way a sunburst is drawn.
   *
   * A node's children divide its own arc in proportion to their values, in
   * declared order, so the angle is the layout rather than a guess at it. The
   * top level divides the whole circle. A node whose children's values do not
   * account for its own -- a parent carrying mass no child names -- leaves
   * the remainder of its arc unclaimed, exactly as the drawn chart does.
   *
   * @returns Each node's mid-angle in radians, shaped as the nodes are
   */
  private layOutAngles(): number[][] {
    const angles: number[][] = this.nodes.map(level => level.map(() => Number.NaN));

    /**
     * Places one node and everything under it.
     *
     * @param at - The node's address
     * @param from - Where its arc begins, in radians
     * @param span - How wide its arc is, in radians
     */
    const place = (at: Coordinate, from: number, span: number): void => {
      const node = this.nodes[at.row]?.[at.col];
      if (node === undefined || node === null) {
        return;
      }
      angles[at.row][at.col] = from + span / 2;

      // Divided by the node's own value, not by its children's total: that is
      // what leaves an unaccounted remainder unclaimed rather than silently
      // inflating the children to fill the arc.
      let cursor = from;
      for (const child of node.children) {
        const value = this.nodes[child.row]?.[child.col]?.value ?? 0;
        const width = node.value === 0 ? 0 : span * (value / node.value);
        place(child, cursor, width);
        cursor += width;
      }
    };

    const roots = this.nodes[0] ?? [];
    let cursor = 0;
    for (const [col, node] of roots.entries()) {
      const width = this.grandTotal === 0
        ? 0
        : 2 * Math.PI * ((node?.value ?? 0) / this.grandTotal);
      place({ row: 0, col }, cursor, width);
      cursor += width;
    }
    return angles;
  }

  protected get braille(): BrailleState {
    if (!this.valued) {
      // A tree that declares no magnitude -- an org chart, a mindmap -- sums
      // to zero everywhere, and a zero is a blank cell: the display stayed
      // empty however the reader moved. Its shape is what it has, so each
      // cell is the node's child count plus one, a leaf the lowest dot and a
      // node with many children the tallest, scaled per level from a leaf up
      // -- as the pitch is.
      return {
        empty: false,
        id: this.id,
        values: this.shape,
        min: this.shapeMin,
        max: this.shapeMax,
        row: this.row,
        col: this.col,
      };
    }
    return {
      empty: false,
      id: this.id,
      values: this.nodeValues,
      min: this.depthMin,
      max: this.depthMax,
      row: this.row,
      col: this.col,
    };
  }

  protected get text(): TextState {
    const node = this.current;
    if (node === null) {
      return {
        main: { label: this.nodeLabel, value: '' },
        ...(this.valued ? { cross: { label: this.valueLabel, value: 0 } } : {}),
        mainAxis: 'x',
        crossAxis: 'y',
      };
    }

    // Off both axes -- a share, a count and an ancestry are none of them
    // positions on one -- so they travel as asides, which the text service
    // emits as their own clauses and never runs through an axis formatter.
    const asides: TextAside[] = [];

    // The two share clauses need no `valued` guard of their own, and one was
    // written and then removed for being unfalsifiable. In a tree that
    // declares no magnitude every node's value is a sum of zeroes, so both
    // denominators below are 0 and both branches are already skipped -- and
    // a tree with a genuine declared 0 in it is a *valued* tree, since one
    // finite magnitude anywhere makes it one. There is no input the extra
    // guard would change, so it is stated here rather than coded.
    const parent = node.parent === null
      ? null
      : this.nodes[node.parent.row]?.[node.parent.col] ?? null;
    const sharesParent = parent !== null && parent.value !== 0;

    const ancestors = this.ancestorsOf(node);
    if (ancestors.length > 1 || (ancestors.length === 1 && !sharesParent)) {
      // The breadcrumb, from the second level down. At the first level the
      // parent's name is the whole of the path, and the share clause below
      // names it -- except where there is no share to give: in a tree with
      // no magnitudes, or under a parent of 0, the breadcrumb is the only
      // clause that says which parent a first-level node is under.
      const path = ancestors.join(' > ');
      asides.push({ label: t('model.asidePath'), value: path, terse: t('model.tersePath', { path }) });
    }

    if (sharesParent) {
      // The comparison the rectangles are drawn to support, and the one a
      // sighted reader estimates worst. The parent is named with the share in
      // terse mode too, which drops the label that names it in verbose: a
      // bare percentage of nothing stated would sound like the share of the
      // whole a top-level node is announced with.
      const share = asPercent(node.value / parent.value);
      asides.push({
        label: t('model.asideShareOfParent', { parent: parent.name }),
        value: share,
        terse: t('model.terseShareOfParent', { share, parent: parent.name }),
      });
    } else if (parent === null && this.grandTotal !== 0) {
      asides.push({
        label: t('model.asideShareOfTotal'),
        value: asPercent(node.value / this.grandTotal),
      });
    }

    if (node.children.length > 0) {
      // Whether there is anything below, which is the one thing the reader
      // cannot discover without pressing down and being told there is not.
      const count = node.children.length;
      asides.push({
        label: t('model.asideChildren'),
        value: String(count),
        terse: t(count === 1 ? 'model.terseChildrenOne' : 'model.terseChildrenMany', { count }),
      });
    }

    return {
      main: { label: this.kindOf(node), value: node.name },
      // Omitted rather than sent as 0, or as the layout's per-link 1: both
      // announce a number no rectangle on the page stands for.
      ...(this.valued ? { cross: { label: this.valueLabel, value: node.value } } : {}),
      mainAxis: 'x',
      crossAxis: 'y',
      asides,
    };
  }

  /**
   * A node's ancestors, root first, excluding the node itself.
   *
   * @param node - The node to trace back from
   * @returns The names of its ancestors
   */
  private ancestorsOf(node: TreeNode): string[] {
    const names: string[] = [];
    let at = node.parent;
    while (at !== null) {
      const parent: TreeNode | null = this.nodes[at.row]?.[at.col] ?? null;
      if (parent === null) {
        break;
      }
      names.unshift(parent.name);
      at = parent.parent;
    }
    return names;
  }

  protected get dimension(): Dimension {
    return {
      rows: this.nodes.length,
      cols: this.nodes[this.row]?.length ?? 0,
    };
  }

  /**
   * Offers a walk along the whole level, across parents.
   *
   * The arrow keys stay the tree: left and right are siblings, and a step
   * past the last child of a parent is refused rather than landing in a
   * cousin's subtree unannounced. That is the right default and it is what
   * makes this a hierarchy rather than a grid -- but it is not the only
   * reading anyone wants. An icicle is *drawn* as depth-ordered bands, a
   * whole row of blocks per level, and "everything at this depth, in layout
   * order" is a question that reading asks directly.
   *
   * So the band goes on the rotor rather than on the arrows. One data model
   * with two different arrow semantics, chosen by which layout the producer
   * happened to pick, would be worse for a reader who meets both than one
   * semantics plus an explicit mode.
   *
   * Withheld on a level of one, where it could only ever answer "none found".
   *
   * @returns The level unit alongside whatever else is offered
   */
  public override getRotorFilterUnits(): readonly RotorFilterUnit[] {
    const inherited = super.getRotorFilterUnits();
    const hasBand = this.nodes.some(level => level.length > 1);
    return hasBand ? [...inherited, levelRotorUnit()] : inherited;
  }

  public override moveToRotorFilter(
    key: string,
    direction: 'left' | 'right',
  ): boolean {
    if (key !== LEVEL_ROTOR_KEY) {
      return super.moveToRotorFilter(key, direction);
    }

    if (this.isInitialEntry) {
      this.movable.handleInitialEntry();
    }

    const level = this.nodes[this.row] ?? [];
    const step = direction === 'right' ? 1 : -1;
    let target = this.col + step;
    while (target >= 0 && target < level.length && level[target] === null) {
      target += step;
    }

    if (target < 0 || target >= level.length) {
      this.notifyRotorBounds();
      return false;
    }

    this.movable.moveToIndex(this.row, target);
    this.notifyStateUpdate();
    return true;
  }

  /**
   * Hears whether the rotor is on the Level unit, which changes where
   * Control with Left and Right goes (see {@link moveToExtreme}).
   *
   * @param key - The active unit's key, or null
   */
  public override setRotorFilterUnit(key: string | null): void {
    this.walkingLevel = key === LEVEL_ROTOR_KEY;
  }

  /**
   * Jumps to an extreme of what the arrow keys walk.
   *
   * On the Level unit, Left and Right walk the whole level across parents,
   * so Control with them goes to the first or last node of the level, and is
   * refused only there. It went to the ends of the node's siblings instead:
   * on a timeline's last period of a section, Control+Right said there was
   * no more data while Right went on to the next section's first period. Up
   * and down, and every jump off the Level unit, keep the tree's own
   * extremes.
   *
   * @param direction - Which extreme
   * @returns True when the cursor moved, or entered the tree
   */
  public override moveToExtreme(direction: MovableDirection): boolean {
    if (!this.walkingLevel || (direction !== 'FORWARD' && direction !== 'BACKWARD')) {
      return super.moveToExtreme(direction);
    }

    // On entering, landing on the first node is the move, as it is for the
    // tree's own extremes.
    const entering = this.isInitialEntry;
    if (entering) {
      this.movable.handleInitialEntry();
    }

    const level = this.nodes[this.row] ?? [];
    const drawn = level.flatMap((node, col) => (node === null ? [] : [col]));
    const target = direction === 'FORWARD' ? drawn[drawn.length - 1] : drawn[0];
    if (target === undefined || (target === this.col && !entering)) {
      this.notifyOutOfBounds();
      return false;
    }

    this.movable.moveToIndex(this.row, target);
    this.notifyStateUpdate();
    return true;
  }

  /**
   * Why `[`, `]` and `G` have nothing to go to on a tree drawn without
   * values, such as an org chart: its nodes have no magnitude to rank.
   *
   * @returns That the nodes carry no values, or null on a valued tree
   */
  public override noExtremaReason(): string | null {
    return this.valued ? null : t('model.noExtremaNodesCarryNoValues');
  }

  /**
   * Every node of the tree, as the `o` list offers them.
   *
   * Listed as an outline -- each parent before its children, siblings in the
   * order they were declared -- because that is the order a tree view shows
   * and the one in which a node's path is already known by the time the
   * reader meets it. The address the cursor walks is by depth, which would
   * list every continent before any country and leave the countries cut off
   * from the continent they belong to.
   *
   * The sorts are the comparisons the rectangles are drawn for: the largest
   * nodes first, or on a tree with no magnitudes -- an org chart -- the
   * largest teams. The filters are the tree's own levels, and, once the reader
   * is on a node with anything below it, everything inside that node: with
   * "Value, highest first" that is "the largest countries in Europe", which
   * the arrow keys answer only by walking every sibling.
   *
   * @returns The list, or null when the tree has no nodes
   */
  public override getObjectList(): ChartObjectList | null {
    const outline = this.outline();
    if (outline.length === 0) {
      return null;
    }

    const below = this.descendantCounts(outline);
    const deep = this.nodes.length > 1;
    const current = this.isInitialEntry ? null : this.current;
    const at = current === null ? -1 : outline.indexOf(current);
    // A node's descendants follow it in the outline, all of them and nothing
    // else, so what is inside it is a run of the outline rather than a search.
    const inside = at < 0 ? 0 : below.get(outline[at]) ?? 0;

    const keyOf = occurrenceKeys();
    const objects = outline.map((node, position): ChartObject => {
      const ancestors = this.ancestorsOf(node);
      const groups: string[] = [];
      if (position > at && position <= at + inside) {
        groups.push(INSIDE_CURRENT);
      }
      if (deep) {
        groups.push(levelFilterId(node.depth));
      }
      groups.push(node.children.length === 0 ? LEAVES : BRANCHES);

      return {
        // The raw path, so two nodes whose names read the same are still two.
        key: keyOf(JSON.stringify(node.path)),
        label: node.name,
        ...(this.valued
          ? { value: { label: this.valueLabel, value: node.value, axis: 'y' } }
          : {}),
        ...(ancestors.length > 0 ? { detail: ancestors.join(' > ') } : {}),
        row: node.depth,
        col: node.index,
        measures: {
          ...(this.valued ? { [VALUE_MEASURE]: node.value } : {}),
          [CHILDREN_MEASURE]: node.children.length,
          [DESCENDANTS_MEASURE]: below.get(node) ?? 0,
        },
        groups,
      };
    });

    const value: ObjectMeasure = { id: VALUE_MEASURE, label: this.valueLabel, spoken: true };
    const children: ObjectMeasure = {
      id: CHILDREN_MEASURE,
      label: t('model.asideChildren'),
      spoken: false,
    };
    const descendants: ObjectMeasure = {
      id: DESCENDANTS_MEASURE,
      label: t('model.objectMeasureDescendants'),
      spoken: false,
    };

    const sorts: ObjectSortOption[] = [chartOrderSort(t('model.objectOrderHierarchy'))];
    if (this.valued && measureVaries(objects, VALUE_MEASURE)) {
      sorts.push(measureSort(value, 'descending'), measureSort(value, 'ascending'));
    }
    // What a tree with no magnitudes has instead: how much of it sits under a
    // node, which on an org chart is the size of a team.
    if (!this.valued && measureVaries(objects, DESCENDANTS_MEASURE)) {
      sorts.push(measureSort(descendants, 'descending'));
    }
    if (measureVaries(objects, CHILDREN_MEASURE)) {
      sorts.push(measureSort(children, 'descending'));
    }
    sorts.push(nameSort());

    // Most specific wording first, so where "Leaves" and the deepest level
    // are the same nodes -- every leaf of a two-level tree is on level 2 --
    // the level is the one kept.
    const candidates: ObjectFilterOption[] = [];
    if (current !== null && inside > 0) {
      candidates.push({
        id: INSIDE_CURRENT,
        label: t('model.objectFilterInside', { name: current.name }),
      });
    }
    if (deep) {
      this.nodes.forEach((_, depth) => candidates.push({
        id: levelFilterId(depth),
        label: t('model.objectFilterLevel', { level: depth + 1 }),
      }));
    }
    candidates.push(
      { id: LEAVES, label: t('model.objectFilterLeaves') },
      { id: BRANCHES, label: t('model.objectFilterBranches') },
    );

    return {
      title: t('model.objectsNodes'),
      count: counter('model.objectNodesOne', 'model.objectNodesMany'),
      objects,
      measures: this.valued ? [value, children, descendants] : [children, descendants],
      sorts,
      filters: offerFilters(objects, candidates),
    };
  }

  /**
   * Every node, each parent before its children and siblings in declared
   * order: the outline a tree view shows.
   *
   * @returns The nodes in outline order
   */
  private outline(): TreeNode[] {
    const order: TreeNode[] = [];
    const pending: (TreeNode | null)[] = [...(this.nodes[0] ?? [])].reverse();
    while (pending.length > 0) {
      const node = pending.pop();
      if (node === undefined || node === null) {
        continue;
      }
      order.push(node);
      // Pushed last child first, so the first child is the next one taken.
      for (let at = node.children.length - 1; at >= 0; at--) {
        const child = node.children[at];
        pending.push(this.nodes[child.row]?.[child.col] ?? null);
      }
    }
    return order;
  }

  /**
   * How many nodes sit under each node, at any depth.
   *
   * Counted from the end of the outline back, which reaches every child
   * before its parent, so each total is ready by the time it is added in.
   *
   * @param outline - The nodes in outline order
   * @returns Each node's descendant count
   */
  private descendantCounts(outline: readonly TreeNode[]): Map<TreeNode, number> {
    const counts = new Map<TreeNode, number>();
    for (let position = outline.length - 1; position >= 0; position--) {
      const node = outline[position];
      let total = 0;
      for (const child of node.children) {
        const below = this.nodes[child.row]?.[child.col];
        if (below !== undefined && below !== null) {
          total += 1 + (counts.get(below) ?? 0);
        }
      }
      counts.set(node, total);
    }
    return counts;
  }

  /**
   * The shallowest level of the tree that divides anything, and what it
   * divides.
   *
   * Ordinarily the top level. On a tree with a single root it is one level
   * down: `grandTotal` is then that root's own value, so a top-level
   * breakdown reported the root as 100% of itself -- and that is the shape of
   * every hierarchy Plotly builds from a `labels`/`parents` pair. What a
   * sighted reader takes from the layout is the first ring that has more than
   * one arc in it, so a chain of only children is walked past as well.
   *
   * @returns The nodes on that level and the parent they divide, or null when
   *   nothing on the tree divides
   */
  private firstDivision(): { parent: TreeNode | null; branches: TreeNode[] } | null {
    let parent: TreeNode | null = null;
    let branches = (this.nodes[0] ?? []).filter((node): node is TreeNode => node !== null);
    while (branches.length === 1 && branches[0].children.length > 0) {
      parent = branches[0];
      branches = parent.children
        .map(at => this.nodes[at.row]?.[at.col] ?? null)
        .filter((node): node is TreeNode => node !== null);
    }
    return branches.length > 1 ? { parent, branches } : null;
  }

  public get description(): DescriptionState {
    const every = this.nodes.flat().filter((node): node is TreeNode => node !== null);
    const leaves = every.filter(node => node.children.length === 0);

    // The shape of the tree is real whether or not it carries magnitudes;
    // the total is not. A pure hierarchy keeps the counts and loses every
    // stat derived from a value it never declared (#1153).
    const stats: DescriptionState['stats'] = [
      { label: t('model.statLevels'), value: this.nodes.length },
      { label: t('model.statNumberOfNodes'), value: every.length },
      { label: t('model.statNumberOfLeaves'), value: leaves.length },
      // How the tree is shaped, not only how deep it is: two roots over five
      // leaves and forty roots over forty-one are both `Levels: 2`.
      //
      // A tree of one level has no shape to give: the figure would be
      // `Number of nodes` again, and an empty layer joined an empty list into
      // an empty string -- a label with nothing after it, which is what the
      // dialog prints for a value it blanks.
      ...(this.nodes.length > 1
        ? [{
            label: t('model.statNodesPerLevel'),
            value: this.nodes.map(level => level.length).join(', '),
          }]
        : []),
      ...(this.valued ? [{ label: t('model.statTotal'), value: this.grandTotal }] : []),
    ];

    if (this.valued && leaves.length > 1) {
      // The spread the rectangles encode. `Largest leaf` names the top of it
      // and nothing named the bottom, so a chart one rectangle dominates read
      // the same as an even one -- which is the comparison a treemap is drawn
      // to support.
      const magnitudes = leaves.map(node => node.value);
      stats.push({
        label: t('model.statLeafRange'),
        value: MathUtil.spannedOrMissing(
          MathUtil.safeMin(magnitudes),
          MathUtil.safeMax(magnitudes),
        ),
      });
    }

    const division = this.firstDivision();
    const basis = division === null ? 0 : division.parent?.value ?? this.grandTotal;
    if (this.valued && division !== null && basis !== 0) {
      // The breakdown the layout shows at a glance and a walk of thirty
      // leaves would assemble last.
      //
      // Largest first and capped. A flat treemap -- which is what a disk-usage
      // or a market-cap chart is -- hangs every leaf off one parent, and an
      // uncapped list read every rectangle on the chart out in a single stat;
      // a truncated one only answers the question the stat is for if what it
      // kept is the part the chart is mostly made of.
      const ordered = [...division.branches].sort((a, b) => b.value - a.value);
      const shown = ordered
        .slice(0, NAMED_BRANCHES)
        .map(node => t('model.treemapShare', {
          name: node.name,
          share: asPercent(node.value / basis),
        }))
        .join(listSeparator());
      stats.push({
        label: division.parent === null
          ? t('model.statTopLevel')
          : t('model.statInsideNode', { name: division.parent.name }),
        value: ordered.length > NAMED_BRANCHES
          ? t('model.treemapAndMore', {
              shown,
              count: ordered.length - NAMED_BRANCHES,
            })
          : shown,
      });
    }

    const largest = leaves.reduce<TreeNode | null>(
      (best, node) => (best === null || node.value > best.value ? node : best),
      null,
    );
    if (this.valued && largest !== null) {
      // Named with its ancestry, because a leaf's name alone does not say
      // which branch it is the largest thing in, and with its share, because
      // whether one rectangle is most of the chart is what the areas are
      // drawn to show.
      //
      // The magnitude goes through `defaultFormat` because it is interpolated
      // into a string, which the description service takes for display text
      // and leaves alone: a derived total reached the dialog as
      // `1400.0000000000002` beside the `1400` the table printed for the same
      // node.
      stats.push({
        label: t('model.statLargestLeaf'),
        value: t('model.treemapLargestLeaf', {
          path: [...this.ancestorsOf(largest), largest.name].join(' > '),
          value: defaultFormat(largest.value),
          share: this.grandTotal === 0
            ? ''
            : t('model.treemapShareOfTotal', {
                share: asPercent(largest.value / this.grandTotal),
              }),
        }),
      });
    }

    // What each node is, beside its name, when the nodes say: the noun each
    // one is announced with, which the x label heading the names is not true
    // of for every row. Sits on no axis.
    const kinded = every.some(node => node.kind !== undefined);
    const kindHeader = kinded ? [t('model.tableKind')] : [];
    const kindAxis = kinded ? [undefined] : [];
    const kindCell = (node: TreeNode): string[] => (kinded ? [this.kindOf(node)] : []);

    return {
      chartType: this.getChartTypeLabel(),
      title: this.title,
      axes: this.getDescriptionAxes(),
      stats,
      dataTable: this.valued
        ? {
            headers: [
              t('model.asidePath'),
              ...kindHeader,
              this.nodeLabel,
              this.valueLabel,
              t('model.asideShareOfTotal'),
            ],
            // The name sits on x and the magnitude on y, the axes the
            // announcement already speaks a node through. The path is an
            // ancestry joined here and the share is divided out of the total,
            // so neither is a reading the layer declared an axis for.
            columnAxes: [undefined, ...kindAxis, 'x', 'y', undefined],
            rows: every.map(node => [
              this.ancestorsOf(node).join(' > '),
              ...kindCell(node),
              node.name,
              node.value,
              this.grandTotal === 0 ? '' : asPercent(node.value / this.grandTotal),
            ]),
          }
        : {
            // Two columns rather than four, half of them zeroes and blanks:
            // the ancestry and the name are the whole of what a pure
            // hierarchy has to tabulate.
            headers: [t('model.asidePath'), ...kindHeader, this.nodeLabel],
            // The same two columns, so the same two entries: the joined
            // ancestry sits on no axis, the name on x.
            columnAxes: [undefined, ...kindAxis, 'x'],
            rows: every.map(node => [
              this.ancestorsOf(node).join(' > '),
              ...kindCell(node),
              node.name,
            ]),
          },
    };
  }

  /**
   * Maps the declared nodes onto their drawn rectangles.
   *
   * A selector list is in the order the nodes were declared, so it is indexed
   * by `source` rather than by address -- a node the layer derived from a
   * path has no selector of its own, and gets a hidden placeholder so the
   * shape still matches the cursor's; {@link highlight} outlines the nodes
   * below it instead.
   *
   * Withdrawn entirely on a count mismatch, the way {@link BoxenTrace} does:
   * a list that has slipped by one highlights a neighbouring rectangle for
   * the rest of the chart, which is worse than not highlighting at all.
   *
   * @param selectors - Whatever the layer declared
   * @param declared - How many nodes the layer declared
   * @returns One element per node, in the cursor's own shape, or null
   */
  private mapToSvgElements(
    selectors: MaidrLayer['selectors'],
    declared: number,
  ): SVGElement[][] | null {
    // Resolved live first and cloned only once the count fits. A clone is
    // inserted beside its original the moment it is made, so declining after
    // cloning left every copy in the chart for `dispose()` never to reach --
    // and the next resolution matched the copies too.
    let live: SVGElement[];
    if (typeof selectors === 'string') {
      live = Svg.selectAllElements(selectors, false);
    } else if (Array.isArray(selectors) && selectors.every(one => typeof one === 'string')) {
      live = selectors.flatMap(one => Svg.selectAllElements(one, false));
    } else {
      return null;
    }

    if (live.length !== declared) {
      return null;
    }
    const flat = live.map(element => Svg.cloneHidden(element));

    return this.nodes.map(level =>
      level.map((node) => {
        const element = node === null || node.source === null
          ? undefined
          : flat[node.source];
        return element ?? Svg.createEmptyElement();
      }));
  }

  /**
   * On a node the layer derived from its children's paths, the nodes below
   * it that the chart drew.
   *
   * A derived node was never declared, so no selector names it, and its own
   * cell is a hidden placeholder: on a layer that lists only its leaves, the
   * top level of the tree -- where the reader enters -- outlined nothing at
   * all. What the chart draws of such a node is the block of its descendants,
   * so they are outlined instead, as a closed scope of a directed graph
   * outlines its members. A declared node outlines its own shape, as before.
   *
   * @returns The highlight at the cursor
   */
  protected override get highlight(): HighlightState {
    const values = this.highlightValues;
    const node = this.current;
    if (values === null || this.isInitialEntry || node === null || node.source !== null) {
      return super.highlight;
    }
    const elements = this.drawnBelow(node).map(drawn => values[drawn.depth][drawn.index]);
    return elements.length > 0 ? { empty: false, elements } : super.highlight;
  }

  /**
   * The declared nodes nearest below a node on each of its branches: a
   * declared child stands for its own subtree, whose shape it encloses, and
   * a derived one is looked through to its children.
   *
   * @param node - The node to look below
   * @returns The declared nodes, in tree order
   */
  private drawnBelow(node: TreeNode): TreeNode[] {
    return node.children.flatMap((address) => {
      const child = this.nodes[address.row]?.[address.col] ?? null;
      if (child === null) {
        return [];
      }
      return child.source === null ? this.drawnBelow(child) : [child];
    });
  }

  protected findNearestPoint(): NearestPoint | null {
    // A treemap's rectangles nest, so a pointer sits inside every ancestor of
    // the leaf it is over at once. Which of them the reader meant is a
    // question the coordinates cannot answer, and guessing the leaf would
    // drop them out of whichever level they were walking.
    return null;
  }

  /**
   * The largest and the smallest leaves, for `]`, `[` and the Go To dialog.
   *
   * Leaves rather than every node: a branch's magnitude is its children's
   * total, so the largest node would always be a top-level one, and the
   * description names the largest leaf and the range of the leaves. Each is
   * named by its path, as the description names it, so two leaves called
   * alike under different branches are told apart. Every leaf holding an
   * extreme is offered, level by level, so a tie is walked. A tree whose
   * nodes carry no magnitudes has nothing to rank, and offers none.
   *
   * @returns The targets, or none for a tree without magnitudes
   */
  public override getExtremaTargets(): ExtremaTarget[] {
    if (!this.valued) {
      return [];
    }
    const leaves = this.nodes
      .flat()
      .filter((node): node is TreeNode => node !== null
        && node.children.length === 0
        && Number.isFinite(node.value));
    if (leaves.length === 0) {
      return [];
    }

    const values = leaves.map(leaf => leaf.value);
    const span = this.valueSpan;
    const at = (extreme: number, type: 'max' | 'min'): ExtremaTarget[] => leaves
      .filter(leaf => MathUtil.nearlyEqualInRange(leaf.value, extreme, span))
      .map(leaf => ({
        ...extremumAt(
          t(type === 'max' ? 'model.extremaMaxPoint' : 'model.extremaMinPoint'),
          [...this.ancestorsOf(leaf), leaf.name].join(' > '),
        ),
        value: leaf.value,
        pointIndex: leaf.index,
        segment: leaf.name,
        type,
        groupIndex: leaf.depth,
        categoryIndex: leaf.index,
        navigationType: 'group',
      }));
    return [
      ...at(MathUtil.safeMax(values), 'max'),
      ...at(MathUtil.safeMin(values), 'min'),
    ];
  }

  /**
   * Moves to the leaf a target names, as any jump does.
   *
   * @param target - A target from {@link TreemapTrace.getExtremaTargets}
   */
  public override navigateToExtrema(target: ExtremaTarget): void {
    if (target.groupIndex !== undefined && target.categoryIndex !== undefined) {
      this.moveToIndex(target.groupIndex, target.categoryIndex);
    }
  }
}
