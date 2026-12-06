import type { ExtremaTarget } from '@type/extrema';
import type { FlowOptions, FlowPoint, MaidrLayer } from '@type/grammar';
import type { Coordinate, MovableDirection, Node } from '@type/movable';
import type { PointCloudHighlightable } from '@type/navigation';
import type {
  ChartObject,
  ChartObjectList,
  ObjectFilterOption,
  ObjectMeasure,
  ObjectSortOption,
} from '@type/objectList';
import type { AudioState, BrailleState, DescriptionState, HighlightState, TextState } from '@type/state';
import type { Dimension, NearestPoint, RotorFilterUnit } from './abstract';
import { defaultFormat, fixedText } from '@util/format';
import { t } from '@util/i18n';
import { MathUtil } from '@util/math';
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

/** The two rotor units' keys, which the trace recognises a move request by. */
const OUT_ROTOR_KEY = 'outgoing';
const IN_ROTOR_KEY = 'incoming';

/**
 * Rotor unit that steps through the flows leaving the current node.
 *
 * Built per call rather than held as a constant, because its words are
 * translated and the trace outlives a language change.
 *
 * @returns The unit, named in the active language
 */
function outRotorUnit(): RotorFilterUnit {
  return {
    key: OUT_ROTOR_KEY,
    label: t('model.rotorUnitOutgoing'),
    noun: t('model.rotorNounOutgoingFlows'),
  };
}

/**
 * Rotor unit that steps through the flows arriving at the current node.
 *
 * @returns The unit, named in the active language
 */
function inRotorUnit(): RotorFilterUnit {
  return {
    key: IN_ROTOR_KEY,
    label: t('model.rotorUnitIncoming'),
    noun: t('model.rotorNounIncomingFlows'),
  };
}

/** How many hops the dominant path follows before it stops describing itself. */
const PATH_HOPS = 8;

/** The object list's filter for the nodes nothing flows into. */
const SOURCES = 'sources';

/** And for the nodes nothing flows out of. */
const SINKS = 'sinks';

/**
 * The object list's filter id for one stage.
 *
 * @param stage - The stage, the first at zero
 * @returns The id
 */
function stageFilterId(stage: number): string {
  return `stage-${stage + 1}`;
}

/**
 * What a flow chart calls its node dimension when the layer names no x axis.
 *
 * @returns The label in the active language
 */
function nodeAxis(): string {
  return t('model.tableNode');
}

/**
 * What a flow chart calls its value dimension when the layer names no y axis.
 *
 * @returns The label in the active language
 */
function valueAxis(): string {
  return t('model.tableValue');
}

/** One edge of the graph, resolved to node indices. */
interface Edge {
  /** Index of the node the flow leaves. */
  from: number;
  /** Index of the node the flow arrives at. */
  to: number;
  /** How much flows. */
  value: number;
  /**
   * Where the flow sat in the declared array.
   *
   * Carried on the edge rather than recovered later, because the edge lists
   * are sorted by value the moment they are built: a selector list is one
   * entry per flow in **declared** order, so re-deriving a position from the
   * sorted lists highlights a different ribbon than the one announced.
   */
  at: number;
}

/** One node of the graph, placed in the grid the cursor addresses. */
interface FlowNode {
  /** What the node is called. */
  name: string;
  /** Which column of the layout it sits in. */
  stage: number;
  /** Its position within that stage. */
  index: number;
  /** Edges leaving it, largest first. */
  out: Edge[];
  /** Edges arriving at it, largest first. */
  in: Edge[];
  /** Everything leaving it, added up. */
  outTotal: number;
  /** Everything arriving at it, added up. */
  inTotal: number;
}

/** Formats a fraction as a percentage, to one decimal place. */
function asPercent(fraction: number): string {
  return `${fixedText(fraction * 100, 1)}%`;
}

/**
 * Trace implementation for sankey, alluvial and chord diagrams.
 *
 * These charts encode weighted flow between nodes, and they exist to show
 * **routing and proportion at once**: where a quantity comes from, where it
 * splits, and how much is lost at each hop. That is a question about topology,
 * and topology is the thing a flat reading is worst at. A sighted reader
 * traces a ribbon in a second; MAIDR's grid had no equivalent action at all,
 * and unlike most gaps there was no partial reading available either -- the
 * chart is a graph and the model was a grid.
 *
 * **Following a ribbon is the primary move, and it is on the keys that already
 * exist.** A sankey is drawn as columns of nodes with flow running left to
 * right, so the arrows are given the chart's own geometry:
 *
 * - **right** follows the largest flow *out* of this node, to the next column;
 * - **left** follows the largest flow *in*, back upstream;
 * - **up and down** walk the other nodes stacked in this column.
 *
 * That is both the drawing and MAIDR's ordinary reading of its arrows -- left
 * and right move along, up and down move between -- so nothing has to be
 * relearned. The *largest* flow is the default because it is the ribbon an eye
 * follows: the widest band leaving a node is the one the chart is drawing
 * attention to. Every other flow is one rotor away.
 *
 * **The edge is announced, not just the node it lands on.** A move that said
 * only "Electricity, 34" would have withheld the entire content of the step --
 * which flow was taken, how big it was, and what share of this node's output
 * it represents. So the trace remembers the edge it arrived by and announces
 * it: *Coal to Electricity, 34, 60.7% of Coal*.
 *
 * **Stages are the drawing's columns, and a cycle is answered honestly.** A
 * producer that knows where it drew each node says so
 * ({@link FlowOptions.columns}). Otherwise a node's column is its longest
 * distance from a source, which is how these layouts are commonly built. A
 * chord diagram is cyclic and has no such thing, so when the graph does not
 * sort, every node goes in one stage: the ribbons still follow, and nothing is
 * claimed about an ordering the data does not have.
 *
 * **Nodes are derived from the edges.** A flow list names both of its ends, so
 * a separate node list would be a second source of truth for something the
 * edges already say -- the treemap's reasoning about paths, applied to a graph.
 */
export class FlowTrace extends AbstractTrace implements PointCloudHighlightable {
  /**
   * `]` and `[` go to the busiest and the quietest node, and the Go To dialog
   * lists them: see {@link FlowTrace.getExtremaTargets}. Unrelated to
   * `moveToExtreme`, which follows the dominant path to its end.
   */
  protected readonly supportsExtrema = true;
  protected readonly movable: MovableGraph;

  /** Every node, in declared order. */
  private readonly nodes: FlowNode[];

  /** Node indices per stage, so a column can be walked. */
  private readonly stages: number[][];

  /** The address grid: `[indexWithinStage][stage]`, or null where empty. */
  private readonly grid: (FlowNode | null)[][];

  /** Throughput in the same shape, which is what the modalities read. */
  private readonly flowValues: number[][];

  /**
   * Per-stage extremes, for the pitch range and the braille rows; the whole
   * chart's for a stage with no spread.
   */
  private readonly stageMin: number[];
  private readonly stageMax: number[];

  /**
   * The edge the cursor arrived by, or null when it did not arrive along one.
   *
   * Set before the move rather than after, because `moveOnce` notifies its
   * observers before returning and the announcement is assembled from `text`
   * during that notification.
   */
  private arrivedVia: Edge | null = null;

  protected readonly highlightValues: SVGElement[][] | null;

  /**
   * Every ribbon the chart drew, in declared flow order.
   *
   * The highlight covers one ribbon at a time -- the one just travelled, or
   * the widest one touching the node -- because that is what the reader
   * heard about or what an eye is drawn to. A renderer showing the chart's
   * shape wants all of them: the thin cross-flows are most of what an
   * alluvial has to say, and a display drawn from the highlight alone shows
   * six blocks where the chart shows fourteen bands.
   */
  private ribbons: SVGElement[] = [];

  /**
   * Creates a new flow trace.
   *
   * @param layer - The MAIDR layer carrying the flows
   */
  public constructor(layer: MaidrLayer) {
    super(layer);

    const flows = layer.data as FlowPoint[];
    this.nodes = FlowTrace.buildNodes(flows);
    this.stages = FlowTrace.drawnStages(this.nodes, layer.flowOptions?.columns)
      ?? FlowTrace.assignStages(this.nodes);
    for (const [stage, members] of this.stages.entries()) {
      for (const [index, node] of members.entries()) {
        this.nodes[node].stage = stage;
        this.nodes[node].index = index;
      }
    }

    const tallest = Math.max(1, ...this.stages.map(members => members.length));
    this.grid = Array.from({ length: tallest }, (_, index) =>
      this.stages.map(members =>
        members[index] === undefined ? null : this.nodes[members[index]]));
    this.flowValues = this.grid.map(row =>
      row.map(node => (node === null ? Number.NaN : this.throughputOf(node))));

    // A stage whose nodes are all one size -- most often a node alone in its
    // column -- has nothing to scale within, and an empty range sounds at the
    // floor and fills the lowest cell: Electricity, alone in the middle of
    // Mermaid's sankey and the largest node in it, was its lowest note. Such
    // a stage is scaled against the whole chart instead.
    const throughputs = this.stages.map(members =>
      members.map(node => this.throughputOf(this.nodes[node])));
    const chartMin = MathUtil.safeMin(throughputs.flat());
    const chartMax = MathUtil.safeMax(throughputs.flat());
    const spread = throughputs.map(values =>
      MathUtil.safeMin(values) < MathUtil.safeMax(values));
    this.stageMin = throughputs.map((values, stage) =>
      spread[stage] ? MathUtil.safeMin(values) : chartMin);
    this.stageMax = throughputs.map((values, stage) =>
      spread[stage] ? MathUtil.safeMax(values) : chartMax);

    this.highlightValues = this.mapToSvgElements(layer.selectors, flows.length);
    this.movable = new MovableGraph(this.buildGraph());
  }

  /**
   * Resolves the declared flows into nodes.
   *
   * A flow names both of its ends, so the nodes are already in the data and a
   * separate list would be a second source of truth for them. Order is first
   * appearance, which is the order the producer drew them in.
   *
   * @param flows - The declared edges
   * @returns Every node, with its edges attached largest first
   */
  private static buildNodes(flows: FlowPoint[]): FlowNode[] {
    const byName = new Map<string, number>();
    const nodes: FlowNode[] = [];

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
        name,
        stage: 0,
        index: 0,
        out: [],
        in: [],
        outTotal: 0,
        inTotal: 0,
      });
      return nodes.length - 1;
    }

    for (const [at, flow] of flows.entries()) {
      const value = Number(flow.value);
      if (!Number.isFinite(value)) {
        continue;
      }
      const from = ensure(String(flow.source));
      const to = ensure(String(flow.target));
      const edge: Edge = { from, to, value, at };
      nodes[from].out.push(edge);
      nodes[to].in.push(edge);
      nodes[from].outTotal += value;
      nodes[to].inTotal += value;
    }

    // Largest first, so "follow this ribbon" takes the widest band and the
    // rotor enumerates in the order the chart draws attention in.
    for (const node of nodes) {
      node.out.sort((a, b) => b.value - a.value);
      node.in.sort((a, b) => b.value - a.value);
    }
    return nodes;
  }

  /**
   * The columns the producer drew the nodes in, when it declared them and
   * they are a drawing of these flows.
   *
   * A layout library places nodes by rules of its own -- d3-sankey's default
   * alignment puts every sink in the last column, and orders each column by
   * relaxing the ribbons -- so a derived column or order can contradict the
   * chart: Up said there was nothing above a node drawn under another, and a
   * sink drawn at the right was heard in the middle. Declared columns are
   * taken as they are, top to bottom, but only when they name every node
   * once and every flow runs from one column to a later one; anything else
   * is not a layout of this graph, and the stages are derived instead.
   *
   * @param nodes - Every node, with its edges
   * @param columns - The declared columns, left to right, by node name
   * @returns Node indices per stage, or null to derive them
   */
  private static drawnStages(
    nodes: FlowNode[],
    columns: (string | number)[][] | undefined,
  ): number[][] | null {
    if (!Array.isArray(columns) || nodes.length === 0) {
      return null;
    }
    const byName = new Map(nodes.map((node, index) => [node.name, index]));
    const stageOf = new Map<number, number>();
    const stages: number[][] = [];
    for (const column of columns) {
      if (!Array.isArray(column) || column.length === 0) {
        return null;
      }
      const members: number[] = [];
      for (const name of column) {
        const index = byName.get(String(name));
        if (index === undefined || stageOf.has(index)) {
          return null;
        }
        stageOf.set(index, stages.length);
        members.push(index);
      }
      stages.push(members);
    }
    if (stageOf.size !== nodes.length) {
      return null;
    }
    const forward = nodes.every((node, index) =>
      node.out.every(edge => (stageOf.get(index) ?? 0) < (stageOf.get(edge.to) ?? 0)));
    return forward ? stages : null;
  }

  /**
   * Places every node in a column, when the producer did not say where.
   *
   * A node's stage is its longest distance from a source, which is how these
   * layouts are built: a node sits one column past the furthest thing that
   * feeds it, so no ribbon ever runs backwards.
   *
   * A cyclic graph -- a chord diagram, where every node both sends and
   * receives -- has no such ordering, and the sort simply does not complete.
   * That answers with a single stage holding everything rather than with a
   * partial layering, because a partial one would put some ribbons in a
   * direction the data does not support and read as though it meant something.
   *
   * @param nodes - Every node, with its edges
   * @returns Node indices per stage
   */
  private static assignStages(nodes: FlowNode[]): number[][] {
    const remaining = nodes.map(node => node.in.length);
    const depth = nodes.map(() => 0);
    const queue = nodes
      .map((_, index) => index)
      .filter(index => remaining[index] === 0);
    let sorted = 0;

    for (let head = 0; head < queue.length; head++) {
      const at = queue[head];
      sorted++;
      for (const edge of nodes[at].out) {
        // `max` rather than assignment, though the in-degree gate above makes
        // the two agree here: a node is only queued once every edge into it
        // has been counted, and a node at depth d is fed only by nodes of
        // depth < d, so writes arrive in non-decreasing depth and the last
        // one is already the largest. It is kept because it is what the rule
        // *is* -- one column past the furthest feeder -- and a later change
        // to the traversal would otherwise turn a correct line into a subtly
        // wrong one. No test can distinguish the two, so none claims to.
        depth[edge.to] = Math.max(depth[edge.to], depth[at] + 1);
        remaining[edge.to]--;
        if (remaining[edge.to] === 0) {
          queue.push(edge.to);
        }
      }
    }

    if (sorted !== nodes.length || nodes.length === 0) {
      return nodes.length === 0 ? [] : [nodes.map((_, index) => index)];
    }

    const stages: number[][] = [];
    for (const [index] of nodes.entries()) {
      const stage = depth[index];
      (stages[stage] ??= []).push(index);
    }
    return stages.map(members => members ?? []);
  }

  /**
   * Wires the graph the cursor walks.
   *
   * Left and right cross stages by following a ribbon; up and down stay in
   * the column. The address is `[indexWithinStage][stage]`, so a step along a
   * ribbon changes both coordinates -- which is exactly what
   * {@link MovableGraph} exists to allow and a grid cannot express.
   *
   * @returns The navigation graph, addressed as the grid is
   */
  private buildGraph(): (Node | null)[][] {
    return this.grid.map((row, index) =>
      row.map((node, stage) => {
        if (node === null) {
          return null;
        }
        const column = this.stages[stage] ?? [];
        return {
          up: index > 0 ? { row: index - 1, col: stage } : null,
          down: index < column.length - 1 ? { row: index + 1, col: stage } : null,
          right: this.addressOf(node.out[0]?.to),
          left: this.addressOf(node.in[0]?.from),
          // None from the node already at the top or the bottom of its
          // column, so the jump there gives the edge signal, as Up and Down
          // do. Pointing at the node itself, the jump landed where it was
          // and announced the node again.
          top: index > 0 ? { row: 0, col: stage } : null,
          bottom: index < column.length - 1 ? { row: column.length - 1, col: stage } : null,
          // The ribbon followed to its end, and back to its origin: the
          // sighted action this chart is read with, in one keystroke. A
          // route that goes round in a cycle has neither, and the jump is
          // refused there: see `extremeRefusal`.
          end: this.addressOf(this.followFrom(node, 'out') ?? undefined),
          start: this.addressOf(this.followFrom(node, 'in') ?? undefined),
        };
      }));
  }

  /**
   * Where a node sits, as the cursor addresses it.
   *
   * @param node - Which node, by index
   * @returns Its address, or null when there is no such node
   */
  private addressOf(node: number | undefined): Coordinate | null {
    if (node === undefined) {
      return null;
    }
    const found = this.nodes[node];
    return found === undefined ? null : { row: found.index, col: found.stage };
  }

  /**
   * Follows the largest flow repeatedly until it runs out.
   *
   * On a graph with a cycle -- a chord diagram is cyclic by construction --
   * the route can come back to a node it has already passed, and then it
   * never runs out: every node on the loop has a largest flow onward, so the
   * arrows go round it for as long as they are pressed. Such a route has no
   * end. Answering with the last node before the loop closed named an end
   * that the next arrow walked straight past, so the route is reported as
   * looping instead.
   *
   * @param from - Where to start
   * @param along - Whether to run with the flow or against it
   * @returns The last node reached; undefined when the first step is not
   *   available; null when the route comes back on itself
   */
  private followFrom(from: FlowNode, along: 'out' | 'in'): number | null | undefined {
    const seen = new Set<FlowNode>([from]);
    let at = from;
    let last: number | undefined;
    for (;;) {
      const edge = at[along][0];
      if (edge === undefined) {
        return last;
      }
      const next = this.nodes[along === 'out' ? edge.to : edge.from];
      if (next === undefined) {
        return last;
      }
      if (seen.has(next)) {
        return null;
      }
      seen.add(next);
      last = along === 'out' ? edge.to : edge.from;
      at = next;
    }
  }

  /**
   * Why there is no end, or no start, to jump to from the node the cursor is
   * on, when that is because the largest flows go round in a cycle.
   *
   * Control + Right follows the largest flow out of each node to where the
   * flows run out, and Control + Left the largest flow in. Where that route
   * loops, nothing ends it, and Right and Left go round the loop for as long
   * as they are pressed -- so the jump says so rather than landing on a node
   * the next arrow moves on from. The edge signal would be no better: it
   * says the cursor is at the end, and the next arrow moves.
   *
   * Before the reader has entered the chart the jump lands on the first
   * node, as on every other chart, so there is no refusal to make yet.
   *
   * @param direction - Which way the jump goes
   * @returns What to tell the reader, or null when the route has an end, or
   *   no first step, which the edge signal answers
   */
  public extremeRefusal(direction: 'FORWARD' | 'BACKWARD'): string | null {
    const node = this.isInitialEntry ? null : this.current;
    if (node === null) {
      return null;
    }
    const along = direction === 'FORWARD' ? 'out' : 'in';
    if (this.followFrom(node, along) !== null) {
      return null;
    }
    return t(
      along === 'out' ? 'model.flowNoEndCycle' : 'model.flowNoStartCycle',
      { node: node.name },
    );
  }

  /** The node the cursor is on, when it is on one. */
  private get current(): FlowNode | null {
    return this.grid[this.row]?.[this.col] ?? null;
  }

  /**
   * What this chart calls a node, and what it calls an amount.
   *
   * A sankey has no scales, so a producer that authors no axis labels is
   * being accurate rather than careless -- the Chart.js and AnyChart branches
   * both do it deliberately, on the understanding that this trace names its
   * own dimensions. It did not: `xAxis` and `yAxis` fall back to the literal
   * `'X'` and `'Y'`, and while {@link AbstractTrace.getDescriptionAxes} keeps
   * those out of the dialog's Axes block, the table header and every move
   * announcement printed them -- a column of petajoules headed `Y`, read cell
   * by cell as "Y, 34".
   */
  private get nodeLabel(): string {
    return named(this.layer.axes?.x?.label, nodeAxis());
  }

  /** @see {@link FlowTrace.nodeLabel} */
  private get valueLabel(): string {
    return named(this.layer.axes?.y?.label, valueAxis());
  }

  /**
   * What a node carries.
   *
   * A source has no input and a sink no output, so the larger of the two is
   * the amount that passes through it -- and on a conserving graph they agree
   * everywhere in between.
   *
   * @param node - The node to measure
   * @returns Its throughput
   */
  private throughputOf(node: FlowNode): number {
    return Math.max(node.outTotal, node.inTotal);
  }

  public override moveOnce(direction: MovableDirection): boolean {
    // An arrow ends a flow walk, even one that comes back to the node the
    // walk stopped on: the walk's own check, that the cursor is still where
    // it left it, cannot tell that apart from not having moved.
    this.flowWalk = null;
    // Recorded before the move, because `super.moveOnce` notifies during the
    // call and the announcement is assembled from `text` at that moment.
    // The initial entry lands on the first node without following anything,
    // so it names no ribbon either.
    const node = this.isInitialEntry ? null : this.current;
    this.arrivedVia = node === null
      ? null
      : direction === 'FORWARD'
        ? node.out[0] ?? null
        : direction === 'BACKWARD' ? node.in[0] ?? null : null;

    const moved = super.moveOnce(direction);
    if (!moved) {
      this.arrivedVia = null;
    }
    return moved;
  }

  public override moveToExtreme(direction: MovableDirection): boolean {
    // A jump follows many ribbons rather than one, so naming any of them
    // would name an arbitrary hop of the path taken. It ends a flow walk as
    // an arrow does.
    this.arrivedVia = null;
    this.flowWalk = null;
    return super.moveToExtreme(direction);
  }

  public override moveToIndex(row: number, col: number): boolean {
    this.arrivedVia = null;
    // A jump -- from the object list, say -- can land on the very node a flow
    // walk last stepped to, and the walk would then carry on through the
    // flows of the node it started from rather than of the one chosen. The
    // walk's own steps move the cursor directly, so they are not affected.
    this.flowWalk = null;
    return super.moveToIndex(row, col);
  }

  protected get values(): number[][] {
    return this.flowValues;
  }

  protected get audio(): AudioState {
    const node = this.current;
    return {
      freq: {
        // Scaled within the stage. Flow is conserved across a sankey, so the
        // whole-chart range is dominated by the source, and every node past
        // the first split would sit near the floor of it.
        min: this.stageMin[this.col] ?? 0,
        max: this.stageMax[this.col] ?? 0,
        raw: node === null ? 0 : this.throughputOf(node),
      },
      panning: {
        // Along the flow, so moving downstream moves rightwards in the stereo
        // field: the chart's own left-to-right geometry, heard.
        x: this.col,
        y: this.row,
        rows: this.grid.length,
        cols: Math.max(2, this.stages.length),
      },
    };
  }

  protected get braille(): BrailleState {
    // Transposed: the cursor is addressed as `[indexWithinStage][stage]`
    // because that is what puts the arrows on the chart's geometry, while a
    // braille line has to be a **stage** -- a column of the drawing -- or the
    // row would be "the third node of every stage", which is not a thing.
    const byStage = this.stages.map(members =>
      members.map(node => this.throughputOf(this.nodes[node])));
    return {
      empty: false,
      id: this.id,
      values: byStage,
      min: this.stageMin,
      max: this.stageMax,
      row: this.col,
      col: this.row,
    };
  }

  protected get text(): TextState {
    const node = this.current;
    if (node === null) {
      return {
        main: { label: this.nodeLabel, value: '' },
        cross: { label: this.valueLabel, value: 0 },
        mainAxis: 'x',
        crossAxis: 'y',
      };
    }

    const asides: { label: string; value: string }[] = [];

    const via = this.arrivedVia;
    if (via !== null) {
      // The whole content of the step. A move announcing only where it landed
      // would withhold which ribbon was taken, how big it is, and what share
      // of its source that represents -- which is what the chart draws.
      const source = this.nodes[via.from];
      const target = this.nodes[via.to];
      const basis = source.outTotal;
      const share = basis === 0
        ? ''
        : t('model.flowShareOfSource', {
            share: asPercent(via.value / basis),
            source: source.name,
          });
      // The amounts go through `defaultFormat` because they are announced
      // inside a sentence this trace assembles, which `TextService` speaks as
      // it is given: a derived total said "34.000000000000004" where the same
      // figure read through the cross axis said "34".
      asides.push({
        label: t('model.asideAlong'),
        value: t('model.flowAlongValue', {
          source: source.name,
          target: target.name,
          value: defaultFormat(via.value),
          share,
        }),
      });
    }

    if (node.in.length > 0 && node.out.length > 0) {
      // Where the quantity goes once it arrives, which is the split a reader
      // is tracing. A pure source or sink has only one side and the
      // throughput already carries it.
      asides.push({
        label: t('model.asideInAndOut'),
        value: t('model.flowInOut', {
          in: defaultFormat(node.inTotal),
          out: defaultFormat(node.outTotal),
        }),
      });
    }

    const branches = node.out.length;
    if (branches > 1) {
      asides.push({ label: t('model.asideSplitsInto'), value: String(branches) });
    }

    return {
      main: { label: this.nodeLabel, value: node.name },
      cross: { label: this.valueLabel, value: this.throughputOf(node) },
      mainAxis: 'x',
      crossAxis: 'y',
      ...(asides.length > 0 ? { asides } : {}),
    };
  }

  protected get dimension(): Dimension {
    return {
      rows: this.grid.length,
      cols: this.stages.length,
    };
  }

  /**
   * Offers the flows on either side of the current node.
   *
   * The arrows follow the largest ribbon, which is the one the chart draws
   * attention to; everything else is here. Withheld where nothing branches,
   * since a mode whose only answer is the move the arrows already make is not
   * worth a keystroke.
   *
   * @returns The flow units alongside whatever else is offered
   */
  public override getRotorFilterUnits(): readonly RotorFilterUnit[] {
    const units = [...super.getRotorFilterUnits()];
    if (this.nodes.some(node => node.out.length > 1)) {
      units.push(outRotorUnit());
    }
    if (this.nodes.some(node => node.in.length > 1)) {
      units.push(inRotorUnit());
    }
    return units;
  }

  public override moveToRotorFilter(
    key: string,
    direction: 'left' | 'right',
  ): boolean {
    const along = key === OUT_ROTOR_KEY
      ? 'out'
      : key === IN_ROTOR_KEY ? 'in' : null;
    if (along === null) {
      return super.moveToRotorFilter(key, direction);
    }

    if (this.isInitialEntry) {
      this.movable.handleInitialEntry();
    }

    // Anchored on the node the walk started from, not on wherever the cursor
    // now sits: a step along an edge lands on another node with edges of its
    // own, so deriving the list from the cursor would enumerate a different
    // node's flows on every press.
    const anchor = this.rotorAnchor(along);
    if (anchor === null) {
      this.notifyRotorBounds();
      return false;
    }

    // Once the start node's flows run out this way, the walk carries on with
    // the flows of the node it has reached. Refusing there said "No outgoing
    // flows found to the right of the current value" about the start node
    // while the reader was on another, often one with several. Only a press
    // the way the walk runs carries it on; a press back past the flow it
    // began with is refused, as on a fresh walk. Carrying that on as well
    // began a reversed walk of the node reached, so Left straight after Right
    // went on downstream and never back along the flow just taken.
    const current = this.current;
    const way = anchor.way ?? direction;
    const step = FlowTrace.stepFrom(anchor, along, direction)
      ?? (way === direction && current !== null && current !== anchor.node
        ? FlowTrace.stepFrom({ node: current, index: -1 }, along, direction)
        : null);
    if (step === null) {
      this.notifyRotorBounds();
      return false;
    }

    const { from, index, edge } = step;
    const to = this.nodes[along === 'out' ? edge.to : edge.from];
    this.flowWalk = { from, along, index, way, at: { row: to.index, col: to.stage } };
    this.arrivedVia = edge;
    this.movable.moveToIndex(to.index, to.stage);
    this.notifyStateUpdate();
    return true;
  }

  /**
   * The walk in progress: whose flows, in which direction, and how far along.
   *
   * `way` is the press that began walking `from`'s flows: the walk carries on
   * past their end only that way. `at` is how the walk notices it has been
   * abandoned -- if the cursor is no longer where the last step left it, the
   * reader moved some other way. An arrow, a jump to the end of a route and a
   * jump to a node end it outright.
   */
  private flowWalk: {
    from: FlowNode;
    along: 'out' | 'in';
    index: number;
    way: 'left' | 'right';
    at: Coordinate;
  } | null = null;

  /**
   * The next flow of a walk, one press on.
   *
   * @param anchor - Where the walk is
   * @param anchor.node - Whose flows it walks
   * @param anchor.index - How far along them it is; -1 is a fresh walk
   * @param along - Which side is being walked
   * @param direction - Which way the press goes
   * @returns The flow and its place in the list, or null past either end
   */
  private static stepFrom(
    anchor: { node: FlowNode; index: number },
    along: 'out' | 'in',
    direction: 'left' | 'right',
  ): { from: FlowNode; index: number; edge: Edge } | null {
    const edges = anchor.node[along];
    // A fresh walk has no position to step from, so it is seeded at whichever
    // end the reader is entering from. A single "before the first element"
    // sentinel only reads correctly rightwards: stepping back from it lands
    // at -2, which is not a position, and the mode reports no flows on a node
    // that plainly has several.
    const index = anchor.index >= 0
      ? anchor.index + (direction === 'right' ? 1 : -1)
      : (direction === 'right' ? 0 : edges.length - 1);
    const edge = edges[index];
    return edge === undefined ? null : { from: anchor.node, index, edge };
  }

  /**
   * The node whose flows the rotor is enumerating, and how far it has got.
   *
   * @param along - Which side is being walked
   * @returns The anchor, with the way its walk runs (null on a fresh one), or
   * null when the cursor is nowhere
   */
  private rotorAnchor(
    along: 'out' | 'in',
  ): { node: FlowNode; index: number; way: 'left' | 'right' | null } | null {
    const walk = this.flowWalk;
    const continuing = walk !== null
      && walk.along === along
      && walk.at.row === this.row
      && walk.at.col === this.col;
    if (continuing && walk !== null) {
      return { node: walk.from, index: walk.index, way: walk.way };
    }
    const node = this.current;
    return node === null ? null : { node, index: -1, way: null };
  }

  /**
   * Every node, for the `o` list, stage by stage and down each stage, which is
   * the order the arrows reach them in.
   *
   * Each node is listed with its throughput, the amount every move announces.
   * A chart in stages opens on them, because the stages are what a sankey is
   * read by -- where the quantity starts, where it goes next -- and can be
   * narrowed to one. A chord diagram, or any flow that cycles, has one stage
   * holding everything and no order to read it in, so its list opens on the
   * busiest node instead.
   *
   * @returns The list, or null on a chart with no flows
   */
  public override getObjectList(): ChartObjectList | null {
    if (this.nodes.length === 0) {
      return null;
    }

    const staged = this.stages.length > 1;
    const valueLabel = this.valueLabel;
    // Built from each node's own address: stages differ in height, so the
    // grid has holes and walking its dimensions would list nothing at them.
    const objects = this.stages.flatMap((members, stage) =>
      members.map((at): ChartObject => {
        const node = this.nodes[at];
        const throughput = this.throughputOf(node);
        const groups: string[] = [];
        if (staged) {
          groups.push(stageFilterId(stage));
        }
        if (node.in.length === 0) {
          groups.push(SOURCES);
        }
        if (node.out.length === 0) {
          groups.push(SINKS);
        }
        return {
          key: node.name,
          label: node.name,
          value: { label: valueLabel, value: throughput, axis: 'y' },
          ...(staged ? { detail: t('model.objectFilterStage', { stage: stage + 1 }) } : {}),
          row: node.index,
          col: node.stage,
          measures: { throughput },
          groups,
        };
      }));

    const throughput: ObjectMeasure = { id: 'throughput', label: valueLabel, spoken: true };
    const varies = measureVaries(objects, throughput.id);
    const bySize = varies
      ? [measureSort(throughput, 'descending'), measureSort(throughput, 'ascending')]
      : [];
    const sorts: ObjectSortOption[] = staged
      ? [chartOrderSort(t('model.objectOrderStages')), ...bySize, nameSort()]
      : [...bySize, nameSort(), chartOrderSort()];

    // On a chart in stages the starting nodes are the first stage exactly, so
    // only the end is worth a filter of its own; with one stage, both ends are.
    const candidates: ObjectFilterOption[] = staged
      ? this.stages.map((_members, stage) => ({
          id: stageFilterId(stage),
          label: t('model.objectFilterStage', { stage: stage + 1 }),
        }))
      : [{ id: SOURCES, label: t('model.objectFilterSources') }];
    candidates.push({ id: SINKS, label: t('model.objectFilterSinks') });

    return {
      title: t('model.objectsNodes'),
      count: counter('model.objectNodesOne', 'model.objectNodesMany'),
      objects,
      measures: varies ? [throughput] : [],
      sorts,
      filters: offerFilters(objects, candidates),
    };
  }

  public get description(): DescriptionState {
    const sources = this.nodes.filter(node => node.in.length === 0);
    const sinks = this.nodes.filter(node => node.out.length === 0);

    const stats: DescriptionState['stats'] = [
      { label: t('model.statNumberOfNodes'), value: this.nodes.length },
      {
        label: t('model.statNumberOfFlows'),
        value: this.nodes.reduce((n, node) => n + node.out.length, 0),
      },
      // A single stage is not a one-column drawing: `assignStages` answers
      // with one stage holding everything exactly when the sort does not
      // complete, which is what a chord diagram always is and what a sankey
      // fed by a cycle is. Reporting `1` presented that as a geometry, and on
      // a graph with a source upstream of a cycle it is plainly not one.
      this.stages.length === 1
        ? { label: t('model.statStages'), value: t('model.flowCycle') }
        : { label: t('model.statStages'), value: this.stages.length },
    ];

    // A sankey conserves its quantity across the stages, so what enters is
    // the total and adding every ribbon would count the same energy again at
    // each hop. A chord diagram has no source at all -- it is cyclic by
    // construction -- and there the ribbons are disjoint, so their sum is the
    // total and the source reading is 0. Taking the source sum unconditionally
    // dropped the stat on the one layout whose ribbons are the whole chart.
    //
    // Flows that form a cycle -- one stage -- do not pass through once from
    // their sources even where there are sources: they go round. So the
    // ribbons' sum is the total there too. Taken from the sources, a chord
    // diagram with one node that only sends reported that node's outflow
    // alone, 63 of the 235 its seven ribbons carry.
    const throughSources = sources.length > 0 && this.stages.length > 1;
    const total = throughSources
      ? sources.reduce((sum, node) => sum + node.outTotal, 0)
      : this.nodes.reduce((sum, node) => sum + node.outTotal, 0);
    if (total > 0) {
      stats.push({
        label: t(throughSources ? 'model.statTotalFlow' : 'model.statTotalOfAllFlows'),
        value: total,
      });
    }

    if (sources.length > 0 || sinks.length > 0) {
      // Where the quantity enters the chart and where it leaves, in the order
      // the label names them -- the two ends of every route, and the shape a
      // reader stepping from node to node has no vantage point on.
      stats.push({
        label: t('model.statSourcesAndSinks'),
        value: t('model.flowSourcesSinks', {
          sources: sources.length,
          sinks: sinks.length,
        }),
      });
    }

    const busiest = this.nodes.reduce<FlowNode | null>((best, node) =>
      (best === null || this.throughputOf(node) > this.throughputOf(best) ? node : best), null);
    if (busiest !== null && this.throughputOf(busiest) > 0) {
      // The node the widest ribbons meet at, which is what the pitch is
      // scaled against and the finding a walk would have to hold every total
      // in mind to make. `NetworkTrace` names its hub for the same reason.
      stats.push({
        label: t('model.statBusiestNode'),
        value: t('model.nameWithValue', {
          name: busiest.name,
          value: defaultFormat(this.throughputOf(busiest)),
        }),
      });
    }

    const biggest = this.nodes
      .flatMap(node => node.out)
      .reduce<Edge | null>((best, edge) =>
        (best === null || edge.value > best.value ? edge : best), null);
    if (biggest !== null) {
      // Through `defaultFormat`, because an amount interpolated into a string
      // reaches the dialog as display text and is never rounded again -- the
      // table below prints the same flow to two decimals.
      stats.push({
        label: t('model.statLargestFlow'),
        value: t('model.flowLargest', {
          from: this.nodes[biggest.from].name,
          to: this.nodes[biggest.to].name,
          value: defaultFormat(biggest.value),
        }),
      });
    }

    const { names: path, truncated, loopsTo } = this.dominantPath();
    if (path.length > 1) {
      // The route the eye takes: start at the biggest source and follow the
      // widest ribbon at every branch. It is the one thing a reader walking
      // node by node cannot assemble, because it is a fact about the
      // succession of choices rather than about any node.
      //
      // A route the cap cut short says so. Ending silently at the eighth hop
      // names a node the flow passes straight through as though it were where
      // the chart ends, which is worse than the truncation it hides. So does
      // a route that comes back on itself: ending at the last node it had not
      // passed named that node as the end of a route that goes on round.
      const route = path.join(t('model.flowRouteJoin'));
      stats.push({
        label: t('model.statMainRoute'),
        value: truncated
          ? t('model.flowRouteTruncated', { path: route })
          : loopsTo === null ? route : t('model.flowRouteLoops', { path: route, node: loopsTo }),
      });
    }

    return {
      chartType: this.getChartTypeLabel(),
      title: this.title,
      axes: this.getDescriptionAxes(),
      stats,
      dataTable: {
        headers: [t('model.tableFrom'), t('model.tableTo'), this.valueLabel],
        // Both ends of a ribbon are node names, which this chart carries on x,
        // and the amount is the y reading `cross` announces.
        columnAxes: ['x', 'x', 'y'],
        rows: this.nodes.flatMap(node =>
          node.out.map(edge => [
            this.nodes[edge.from].name,
            this.nodes[edge.to].name,
            edge.value,
          ])),
      },
    };
  }

  /**
   * The widest route through the chart, named node by node.
   *
   * Starts at the largest source and takes the biggest branch at each step.
   * Capped, and guarded against revisiting so a cycle terminates.
   *
   * Whether the cap cut the walk short travels with the names, because the
   * caller cannot tell the endings apart from the names alone and a route
   * that stopped at the cap would otherwise name a false last node. So does
   * the node the route goes back to when it stopped because its largest flow
   * leads to a node it has already passed.
   *
   * @returns The node names along the route, whether it continues past the
   *   last of them, and the name of the node it goes back to, if it does
   */
  private dominantPath(): { names: string[]; truncated: boolean; loopsTo: string | null } {
    const sources = this.nodes.filter(node => node.in.length === 0);
    const start = (sources.length > 0 ? sources : this.nodes)
      .reduce<FlowNode | null>((best, node) =>
        (best === null || node.outTotal > best.outTotal ? node : best), null);
    if (start === null) {
      return { names: [], truncated: false, loopsTo: null };
    }

    const seen = new Set<FlowNode>([start]);
    const path = [start.name];
    let at = start;
    while (path.length < PATH_HOPS) {
      const edge = at.out[0];
      if (edge === undefined) {
        break;
      }
      const next = this.nodes[edge.to];
      if (next === undefined || seen.has(next)) {
        break;
      }
      seen.add(next);
      path.push(next.name);
      at = next;
    }

    // Cut off rather than finished: the node the walk stopped on still has a
    // ribbon leaving it for somewhere the route has not been. Or back on
    // itself: its largest ribbon leads to a node the route has passed.
    const beyond = at.out[0] === undefined ? undefined : this.nodes[at.out[0].to];
    return {
      names: path,
      truncated: beyond !== undefined && !seen.has(beyond),
      loopsTo: beyond !== undefined && seen.has(beyond) ? beyond.name : null,
    };
  }

  /**
   * Maps the declared flows onto their drawn ribbons.
   *
   * A selector list is one entry per **flow**, in declared order, because a
   * ribbon is what the chart draws -- the nodes are the gaps between them. The
   * cursor sits on a node, so each cell holds the node's own ribbon, from
   * {@link ribbonOf}; the highlight swaps in the ribbon just travelled when
   * there is one (see {@link highlightedRibbon}).
   *
   * @param selectors - Whatever the layer declared
   * @param declared - How many flows the layer declared
   * @returns Elements in the cursor's own shape, or null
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
    this.ribbons = flat;

    // Indexed by the edge's own declared position. Walking the sorted edge
    // lists to re-derive one would pair a node with whichever ribbon happens
    // to sit at that rank, so a chart whose flows are not authored in
    // descending order highlights one ribbon while announcing another --
    // and nothing about the announcement would look wrong.
    return this.grid.map(row =>
      row.map((node) => {
        const at = FlowTrace.ribbonOf(node);
        const element = at === undefined ? undefined : flat[at];
        return element ?? Svg.createEmptyElement();
      }));
  }

  /**
   * The ribbons as the chart drew them, all of them, for a renderer that wants
   * the shape rather than the highlight. Empty when the selectors did not
   * resolve, so a caller can fall back in one check.
   */
  public getGeometryElements(): SVGElement[] {
    return [...this.ribbons];
  }

  /**
   * Removes every ribbon clone, not only the ones the highlight covers.
   *
   * `AbstractTrace.dispose()` walks `highlightValues`, which holds one ribbon
   * per node; a ribbon that is nobody's widest is referenced only from
   * {@link ribbons}, and left in the chart it accumulated on every focus
   * cycle and live-data rebuild.
   */
  public override dispose(): void {
    for (const ribbon of this.ribbons) {
      if (Svg.isOwned(ribbon)) {
        ribbon.remove();
      }
    }
    this.ribbons = [];
    super.dispose();
  }

  /**
   * A node's own ribbon, as its position in the declared flow array: the one
   * the highlight covers when the cursor did not arrive along a ribbon.
   *
   * Outgoing first, because that is the direction the chart is drawn in and the
   * ribbon the FORWARD arrow follows; a sink has no outgoing flow, so it falls
   * back to the widest one arriving. Both lists are sorted largest first, so
   * this is the widest ribbon touching the node -- the one an eye goes to.
   *
   * @param node - The node under the cursor, or null where the grid is empty
   * @returns Its ribbon's index into the declared flows, or undefined when the
   *   node draws no ribbon at all
   */
  private static ribbonOf(node: FlowNode | null): number | undefined {
    if (node === null) {
      return undefined;
    }
    return node.out[0]?.at ?? node.in[0]?.at;
  }

  /**
   * The one ribbon the highlight covers, as its position in the declared flow
   * array: the ribbon just travelled, which the announcement names as the
   * step's "Along", or else the node's own from {@link ribbonOf}.
   *
   * **This is the single expression both highlight channels read.** A node
   * touches every flow on either side of it, but the chart is not asked to
   * outline all of them: `highlight` takes one ribbon, and
   * {@link highlightedPointIndices} names one index. Writing the rule twice is
   * how the two would come to disagree -- a canvas highlight and an SVG
   * highlight on different ribbons for the same trace at the same cursor
   * position, which reads as correct and is not. Arriving along a ribbon and
   * lighting another one was that same mistake between the highlight and the
   * announcement: Wind, Solar and Gas all lit Electricity's widest outflow on
   * arrival, while each step named its own flow in.
   *
   * @returns Its index into the declared flows, or undefined when the cursor
   *   is on no node or on one no ribbon was drawn for
   */
  private highlightedRibbon(): number | undefined {
    return this.arrivedVia?.at ?? FlowTrace.ribbonOf(this.current);
  }

  protected override get highlight(): HighlightState {
    if (this.highlightValues === null || this.isInitialEntry) {
      return super.highlight;
    }
    const at = this.highlightedRibbon();
    const ribbon = at === undefined ? undefined : this.ribbons[at];
    return ribbon === undefined ? super.highlight : { empty: false, elements: ribbon };
  }

  /**
   * The ribbon the highlight currently covers, as an index into this layer's
   * `data` array.
   *
   * This is `highlight` answered in a renderer-neutral currency. A flow chart
   * drawn on a canvas has no SVG elements for `selectors` to reach, and an
   * adapter that rebuilt the stage layering to find the node itself would drift
   * from {@link assignStages} silently -- so the trace names the ribbon by the
   * position it occupies in the flow array the adapter supplied, and the
   * adapter inverts that against its own extraction walk.
   *
   * Derived from {@link highlightedRibbon}, the same expression `highlight`
   * picks its ribbon by, so the canvas highlight and the SVG highlight cannot
   * name different ribbons.
   *
   * Deliberately not gated on SVG availability: a canvas chart has no elements
   * by definition, and that is the case this exists to serve.
   *
   * @returns One index into `layer.data`, or nothing when the cursor is on no
   *   node or on a node no ribbon was drawn for.
   */
  public get highlightedPointIndices(): readonly number[] {
    if (this.isInitialEntry) {
      // The inherited `highlight` reports out of bounds until the cursor has
      // entered the trace; an empty array is how this channel says the same
      // thing, so the two agree at every position including this one.
      return [];
    }
    const at = this.highlightedRibbon();
    return at === undefined ? [] : [at];
  }

  protected findNearestPoint(): NearestPoint | null {
    // A ribbon is a curved band rather than a point or a rectangle, and the
    // cursor sits on nodes rather than on the ribbons the pointer would be
    // over. There is nothing here the pointer helpers can measure against.
    return null;
  }

  /**
   * The busiest and the quietest nodes, for `]`, `[` and the Go To dialog.
   *
   * A node's value is its throughput, what every move announces and the
   * pitch plays, and the busiest is the one the description names. Every
   * node holding an extreme is offered, stage by stage and down each stage,
   * so a tie is walked. A throughput is a sum of flows, so two that are equal
   * on paper can differ in the last bit; they tie within a billionth of the
   * range the throughputs span, {@link valueSpan}, as every layer's extremes
   * do, while flows that are small in their own units, 1e-12 and 5e-11, stay
   * apart, their range being small too. The service that walks the ties
   * compares them again within the same span. They carried a `rankValue`
   * once, which the service ties within a billionth of the value itself, and
   * it dropped the nodes of 2.0001 that this offered beside those of 2 on a
   * chart whose throughputs reach a million.
   *
   * @returns The targets, or none for a chart with no node
   */
  public override getExtremaTargets(): ExtremaTarget[] {
    const measured = [...this.nodes]
      .sort((a, b) => a.stage - b.stage || a.index - b.index)
      .map(node => ({ node, throughput: this.throughputOf(node) }))
      .filter(({ throughput }) => Number.isFinite(throughput));
    if (measured.length === 0) {
      return [];
    }

    const throughputs = measured.map(({ throughput }) => throughput);
    const span = this.valueSpan;
    const at = (extreme: number, type: 'max' | 'min'): ExtremaTarget[] => measured
      .filter(({ throughput }) => MathUtil.nearlyEqualInRange(throughput, extreme, span))
      .map(({ node, throughput }) => ({
        ...extremumAt(
          t(type === 'max' ? 'model.extremaMaxPoint' : 'model.extremaMinPoint'),
          node.name,
        ),
        value: throughput,
        pointIndex: node.stage,
        segment: node.name,
        type,
        groupIndex: node.index,
        categoryIndex: node.stage,
        navigationType: 'group',
      }));
    return [
      ...at(MathUtil.safeMax(throughputs), 'max'),
      ...at(MathUtil.safeMin(throughputs), 'min'),
    ];
  }

  /**
   * Moves to the node a target names, as any jump does.
   *
   * @param target - A target from {@link FlowTrace.getExtremaTargets}
   */
  public override navigateToExtrema(target: ExtremaTarget): void {
    if (target.groupIndex !== undefined && target.categoryIndex !== undefined) {
      this.moveToIndex(target.groupIndex, target.categoryIndex);
    }
  }
}
