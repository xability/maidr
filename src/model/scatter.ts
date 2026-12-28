import type { ExtremaTarget } from '@type/extrema';
import type { MaidrLayer, ScatterPoint } from '@type/grammar';
import type { MovableDirection } from '@type/movable';
import type { GridDivision, GridNavigable, PointCloudAddressable, PointCloudHighlightable, PointNavigable, XValue } from '@type/navigation';
import type { ChartObject, ChartObjectList, ObjectFilterOption } from '@type/objectList';
import type { AudioState, AxisType, BrailleState, DescriptionStat, DescriptionState, HighlightState, TextAside, TextState, TraceEmptyState, TraceState } from '@type/state';
import type { MessageKey } from '@util/i18n';
import type { ListedMeasure } from '@util/objectList';
import type { Dimension, NearestPoint, RotorFilterUnit } from './abstract';
import type { PlotAxes, ScatterCluster, ScatterClusters } from './scatterClusters';
import type { ScatterGrid } from './scatterGrid';
import type { ScatterView } from './scatterGroups';
import { TraceType } from '@type/grammar';
import { clusterTitle, declaredClusters } from '@util/declaredClusters';
import { defaultFormat, listSeparator, numberText } from '@util/format';
import { t } from '@util/i18n';
import { MathUtil } from '@util/math';
import { NAME_MATCHES } from '@util/navigation';
import { buildObjectList, counter, objectDetail, sharedFilter, VALUE_MEASURE } from '@util/objectList';
import { SCATTER_INLINE_POINTS } from '@util/scatterGroup';
import { selectorString } from '@util/selectors';
import { Svg } from '@util/svg';
import { watchViewport } from '@util/viewport';
import { AbstractTrace, MAX_DESCRIPTION_TABLE_ROWS } from './abstract';
import { extremumAt } from './extremaTarget';
import { MovablePlane } from './movable';
import { NO_CLUSTERS, placeOnPlot, scatterClusters } from './scatterClusters';
import { gridBins, gridCount, gridMiddle, gridPosition, gridSpan, scatterGrid, startsInGrid } from './scatterGrid';
import { scatterCategory, scatterGroups } from './scatterGroups';

/**
 * Represents scatter points grouped by X coordinate.
 * `y` and `z` are index-aligned: for the ith point sharing this x, `y[i]` is its y
 * and `z[i]` is its z (or NaN when z is absent).
 */
interface ScatterXPoint {
  x: number;
  y: number[];
  z: number[];
  /**
   * The category name this column stands for, when the x axis carries names.
   * Scalar because every point in the column shares the x that is the slot.
   *
   * Taken from the first point grouped into the column, which assumes one
   * name per numeric slot -- the premise of the shape, since the slot *is*
   * the category. A producer that emitted two different names for one `x`
   * would have the second silently dropped; there is nothing better to do
   * with it, and inventing a second column would split a category in half.
   */
  label?: string;
  /**
   * Index-aligned with `y`: the category name of each point's y, when the y
   * axis carries names. An array rather than a scalar because a column's y
   * values differ from one another, which is the whole reason the column
   * exists.
   */
  yLabels: (string | undefined)[];
  /**
   * Index-aligned with `y`: what each point in the column *is*, per
   * {@link ScatterPoint.label}.
   *
   * Separate from {@link ScatterXPoint.label}, which names the column --
   * "this slot is called Norway" against "this point is Norway". A column
   * holding several points has several names and no single one, which is
   * why this is an array and why it is announced only where the cursor
   * lands on exactly one.
   */
  names: (string | undefined)[];
}

/**
 * Represents scatter points grouped by Y coordinate.
 * `x` and `z` are index-aligned.
 */
interface ScatterYPoint {
  x: number[];
  y: number;
  z: number[];
  /** The category name this row stands for; see {@link ScatterXPoint.label}. */
  label?: string;
  /** Index-aligned with `x`; see {@link ScatterXPoint.yLabels}. */
  xLabels: (string | undefined)[];
  /** Index-aligned with `x`; see {@link ScatterXPoint.names}. */
  names: (string | undefined)[];
}

/**
 * Represents a single cell in the grid navigation overlay.
 * `zValues` is index-aligned with `points`/`yValues`/`xValues`/`svgElements`.
 */
interface GridCell {
  points: ScatterPoint[];
  yValues: number[];
  xValues: number[];
  zValues: number[];
  svgElements: SVGElement[];
  /**
   * Indices into the layer's `data` array of the points binned into this cell,
   * index-aligned with `points`. Unlike `svgElements` this is filled whether or
   * not the binder supplied elements, so a canvas chart — which has none — can
   * still say which points a cell holds.
   */
  indices: number[];
  xRange: { min: number; max: number };
  yRange: { min: number; max: number };
}

/** The key of the rotor unit that walks the clusters. */
const CLUSTER_UNIT = 'clusters';

/**
 * The most notes a cluster sounds. Past this they blur together, and a
 * staggered cluster would play for minutes.
 */
const CLUSTER_NOTES = 100;

/** The share of a cluster one group holds for the cluster to be mostly it. */
const MOSTLY = 2 / 3;

enum NavMode {
  COL = 'col',
  ROW = 'row',
}

/**
 * A category name if the producer supplied a usable one, otherwise undefined.
 *
 * An empty string counts as absent, per {@link ScatterPoint.xLabel}: a
 * producer that emits `''` for an unnamed slot gets the number announced
 * rather than a blank where a value should be.
 */
function nameOf(label: string | undefined): string | undefined {
  return label || undefined;
}

/**
 * The name a coordinate stands for, or the coordinate itself.
 *
 * Every announcement of an x or a y goes through this, so a categorical axis
 * reads as its categories and a continuous one is untouched. Kept as one
 * function rather than inlined at each site because the trace announces a
 * coordinate from six places (two base modes, point mode, intersection mode,
 * grid-cell point mode) and a site that forgot would announce a slot index as
 * though it were a measurement.
 */
function named(value: number, label: string | undefined): number | string {
  return label ?? value;
}

/**
 * How a correlation coefficient reads.
 *
 * Bands on |r| after Evans (1996), *Straightforward Statistics for the
 * Behavioral Sciences*, p. 146 -- a partition rather than Cohen's three anchor
 * points, which would leave r = 0.55 and r = 0.99 sharing one word.
 *
 * Below 0.1 no direction is claimed at all. The sign of a near-zero r is noise
 * -- moving one point flips it -- so "very weak negative" for r = -0.02 would
 * tell a reader the cloud tilts down when it does not. Tested on the magnitude
 * rather than against zero, because an exact zero essentially never survives
 * float arithmetic and `Math.sign(-0)` is `-0`, which would read a signed zero
 * as negative. `none` is also the right word for a symmetric cloud whose r is
 * genuinely 0: the claim the label makes is about *linear* correlation.
 *
 * @param r - Pearson's r, in [-1, 1]
 * @returns The strength, with its direction when one can be claimed
 */
function correlationStrength(r: number): string {
  const magnitude = Math.abs(r);
  if (magnitude < 0.1) {
    return t('model.correlationNone');
  }
  const direction = t(r > 0 ? 'model.correlationPositive' : 'model.correlationNegative');
  if (magnitude < 0.2) {
    return t('model.correlationVeryWeak', { direction });
  }
  if (magnitude < 0.4) {
    return t('model.correlationWeak', { direction });
  }
  if (magnitude < 0.6) {
    return t('model.correlationModerate', { direction });
  }
  if (magnitude < 0.8) {
    return t('model.correlationStrong', { direction });
  }
  return t('model.correlationVeryStrong', { direction });
}

/**
 * The most decimals a coefficient is printed with to keep it from reading as
 * a perfect one.
 */
const MAX_COEFFICIENT_DECIMALS = 6;

/**
 * A correlation coefficient as the summary prints it.
 *
 * Rounded as every other number in the dialog is, except where that would
 * make a coefficient that is not perfect read as one: r = 0.9954 read
 * "r = 1", a straight line the points do not lie on. Such a coefficient keeps
 * the decimals it takes to stay short of one, up to
 * {@link MAX_COEFFICIENT_DECIMALS}; past that the difference is float noise.
 *
 * @param r - Pearson's r, in [-1, 1]
 * @returns The coefficient as it is printed
 */
function coefficientText(r: number): string {
  const rounded = defaultFormat(r);
  if (Math.abs(r) === 1 || Math.abs(Number(r.toFixed(2))) !== 1) {
    return rounded;
  }
  for (let decimals = 3; decimals <= MAX_COEFFICIENT_DECIMALS; decimals++) {
    const kept = Number(r.toFixed(decimals));
    if (Math.abs(kept) !== 1) {
      return numberText(kept);
    }
  }
  return rounded;
}

/**
 * The four regions of a scatter, in quadrant order.
 *
 * Numbered anticlockwise from the upper right, as the convention has it, and
 * each carries the key for the plain words for where it is. A reader who cannot see the
 * chart has no picture to hang "quadrant 3" on, and a reader who knows the
 * convention should not have to take "lower left" on trust -- so both are
 * said, every time.
 */
const QUADRANTS = [
  { number: 1, where: 'model.quadrantUpperRight', right: true, top: true },
  { number: 2, where: 'model.quadrantUpperLeft', right: false, top: true },
  { number: 3, where: 'model.quadrantLowerLeft', right: false, top: false },
  { number: 4, where: 'model.quadrantLowerRight', right: true, top: false },
] as const satisfies readonly { number: number; where: MessageKey; right: boolean; top: boolean }[];

/**
 * How evenly the shares have to sit before the cloud is called evenly spread.
 *
 * In percentage points, between the largest quadrant and the smallest. Naming
 * a "densest" quadrant that holds 26% against another's 25% would report the
 * shape of the sample rather than the shape of the data.
 */
const EVEN_SPREAD_TOLERANCE = 5;

/**
 * The same, for the index-aligned arrays a column or row announces.
 *
 * Returns the numbers untouched when no element carries a name, so a
 * continuous axis keeps emitting `number[]` exactly as before.
 */
function namedAll(
  values: number[],
  labels: (string | undefined)[],
): number[] | string[] {
  if (!labels.some(Boolean)) {
    return values;
  }
  return values.map((value, index) => labels[index] ?? String(value));
}

/**
 * A single scatter datapoint as the point-navigation rotor sees it,
 * paired with its rendered SVG element (when one was found).
 */
interface FlatPoint {
  x: number;
  y: number;
  z: number;
  /** See {@link ScatterPoint.xLabel}; undefined on a continuous axis. */
  xLabel?: string;
  /** See {@link ScatterPoint.yLabel}; undefined on a continuous axis. */
  yLabel?: string;
  /** See {@link ScatterPoint.label}; undefined on an unnamed point. */
  label?: string;
  /** See {@link ScatterPoint.direction}; undefined on a mark that points nowhere. */
  direction?: number;
  svg: SVGElement | null;
  /** Index of this point's x among the sorted unique x values (`xPoints`). */
  xIndex: number;
  /** Index of this point's y within `xPoints[xIndex].y` (ascending). */
  yIndexInColumn: number;
}

/** A direction as it is announced, or nothing for a mark without one. */
function directionText(direction: number | undefined): string {
  return direction === undefined ? '' : `${Number(direction.toFixed(1))}°`;
}

/** What a scatter's object list holds; see {@link ScatterTrace.listing}. */
export interface PointListing {
  readonly indices: readonly number[];
  readonly measures: readonly ListedMeasure[];
  readonly filters: readonly ObjectFilterOption[];
  readonly groupsOf: (index: number) => string[];
}

export class ScatterTrace extends AbstractTrace implements GridNavigable, PointNavigable, PointCloudHighlightable, PointCloudAddressable {
  /** How many category names the summary lists before it stops. */
  private static readonly MAX_NAMED_CATEGORIES = 20;

  /**
   * The fewest points a quadrant breakdown is offered for.
   *
   * Below this the four percentages are a restatement of four small counts --
   * "25%, 25%, 25%, 25%" over four points tells a reader nothing they did not
   * already have from `Total points`.
   */
  private static readonly MIN_QUADRANT_POINTS = 8;

  private mode: NavMode;

  /**
   * The point just chosen from the object list, while its landing is being
   * announced, and null at every other time; see {@link moveToObject}.
   */
  private chosen: number | null = null;

  protected readonly movable: MovablePlane;
  /**
   * `]` and `[` go to the highest and the lowest point, and the Go To dialog
   * lists them: see {@link ScatterTrace.getExtremaTargets}.
   */
  protected readonly supportsExtrema = true;

  private readonly xPoints: ScatterXPoint[];
  private readonly yPoints: ScatterYPoint[];

  private readonly xValues: number[];
  /** Column index of each distinct x value, for O(1) stereo-pan resolution. */
  private readonly xIndexByValue: Map<number, number>;
  private readonly yIndexByValue: Map<number, number>;
  private readonly yValues: number[];

  private readonly highlightXValues: SVGElement[][] | null;
  private readonly highlightYValues: SVGElement[][] | null;
  /**
   * Every clone the selector resolved, in data order, whether or not its
   * coordinates could be read. A marker with none joins neither a column nor
   * a row, so this is the only list `dispose()` can remove it through.
   */
  private readonly svgClones: SVGElement[];
  protected highlightCenters:
    | { x: number; y: number; row: number; col: number; element: SVGElement }[]
    | null;

  // highlightCenters holds viewport coordinates from getBoundingClientRect(),
  // which shift when the page scrolls or the window resizes. Rather than
  // recompute every rect on each pointermove, mark the cache stale on
  // scroll/resize and rebuild it lazily on the next hover (findNearestPoint).
  // It starts stale for the same reason: measuring at construction is a
  // forced layout per trace that a keyboard reader never asks for.
  private highlightCentersDirty = true;

  private readonly stopViewportWatch = watchViewport((): void => {
    this.highlightCentersDirty = true;
  });

  private readonly minX: number;
  private readonly maxX: number;
  private readonly minY: number;
  private readonly maxY: number;

  private readonly hasZ: boolean;
  private readonly minZ: number;
  private readonly maxZ: number;

  // Grid navigation state
  /** The grid as last built, or null before the first use and without one. */
  private builtGrid: GridCell[][] | null = null;
  /** The axes the grid is cut from, or null without a grid. */
  private readonly grid: ScatterGrid | null;
  /** The division the reader starts with, or null without a grid. */
  private readonly authoredGrid: GridDivision | null;
  /** Cuts the axes' range into a division; absent without a grid and once disposed. */
  private buildGrid?: (division: GridDivision) => GridCell[][];
  /**
   * The division the reader chose, or null for the axes' own. Kept on the
   * whole cloud's trace, so its category views are cut the same way.
   */
  private chosenGrid: GridDivision | null = null;
  private gridRow: number;
  private gridCol: number;
  private isInGridMode: boolean;

  /**
   * The braille surface of the grid: one point count per cell, with the
   * busiest cell's count beside it.
   *
   * Built on the first braille read rather than per read. `braille` is
   * evaluated inside every state computation, so a fine grid rescanned every
   * cell and allocated a row array per grid row on each arrow key -- ten
   * thousand cell reads and a hundred allocations on a 100 x 100 grid.
   *
   * Once allocated, the grid is filled once by
   * {@link buildGridCells}. Two things change a count afterwards, and both
   * clear this: a new division, which builds another grid, and
   * {@link dispose}, which empties the cells, so a disposed trace does not
   * retain the matrix or report counts its cells no longer hold.
   */
  private gridCounts: { values: number[][]; max: number } | null = null;

  /**
   * Enter opens the selected row, column or grid cell as a list. Keep the
   * original data indices so even points with identical coordinates have
   * their own name, z value, SVG mark and canvas highlight. An empty list
   * means the reader is still on the group.
   */
  private pointList: readonly number[] = [];
  private cellPointIndex = 0;
  /** Stereo slots of the distinct x values in the open grid cell only. */
  private readonly cellPan = new Map<number, number>();
  private filtering = false;

  /** The clusters, once something has asked for them. */
  private foundClusters: ScatterClusters | null = null;
  /** The cluster the reader is on in cluster navigation, or null outside it. */
  private clusterIndex: number | null = null;
  /**
   * Whether the reader has heard a cluster since turning to them. Until then
   * a turn of the rotor past them leaves their place alone.
   */
  private clusterHeard = false;
  /** Whether to say which key opens a cluster: on the first one heard only. */
  private clusterHint = false;

  // Point navigation state (POINT_MODE)
  // - flatPoints: every individual datapoint, in original data order
  // - readingOrder / columnOrder: permutations of flatPoints indices for the
  //   two arrow axes. Right/Left walk readingOrder (y desc, x asc); Down/Up
  //   walk columnOrder (x asc, y desc). Out-of-bounds at either end of either
  //   array — no wrap.
  // - readingPos / columnPos: inverse lookups (flat index -> sort position),
  //   so a single keystroke is O(1).
  /**
   * Protected so a subclass can read the points themselves. A volcano plot
   * needs each point's identity and whether it clears a threshold, neither of
   * which is a coordinate.
   */
  protected readonly flatPoints: FlatPoint[];
  protected readonly readingOrder: number[];
  private readonly columnOrder: number[];
  /**
   * Protected alongside `readingOrder`: it is the precomputed inverse of it,
   * and a subclass filtering the reading order needs O(1) position lookups
   * rather than a linear scan per keystroke.
   */
  protected readonly readingPos: number[];
  private readonly columnPos: number[];
  protected isInPointMode: boolean;
  protected pointModeIndex: number;
  /**
   * The point the reader was on when they left point navigation, until they
   * hear another, or null. Leaving point navigation leaves the row and
   * column cursor where it was, so this is the one record of where they are
   * when the rotor's next mode is entered: the rotor leaves every mode before
   * it enters the new one.
   */
  private pointModeExitIndex: number | null;
  /**
   * The same for the cell they left grid navigation from: the point that
   * stands for it, where the mode entered next starts.
   */
  private cellExitIndex: number | null = null;

  // Intersection navigation state (INTERSECTION_MODE)
  // - xPointsSvg / yPointsSvg: parallel to xPoints / yPoints. Indexed the
  //   same way as the corresponding *Points entry, so a single point in a
  //   stack can be highlighted in COL or ROW mode respectively. null entries
  //   indicate the binder didn't supply elements (count mismatch).
  // - hasIntersectableStack: precomputed capability flag (any x has >=2 ys
  //   OR any y has >=2 xs). Either mode can enter intersection navigation,
  //   so the rotor offers the mode whenever either dimension stacks.
  // - isInIntersectionMode / intersectionStackIndex: active state when the
  //   rotor has the user inside INTERSECTION_MODE. The index walks the stack
  //   matching the current NavMode (xPoints[col].y in COL, yPoints[row].x
  //   in ROW), so entering intersection mode from either base mode keeps the
  //   user on the points they were just hearing.
  private readonly xPointsSvg: (SVGElement | null)[][] | null;
  private readonly yPointsSvg: (SVGElement | null)[][] | null;
  /**
   * The index twins of `xPointsSvg` / `yPointsSvg`: `[col][k]` is the `data`
   * index of the point `xPoints[col].y[k]` came from (and likewise for y).
   *
   * Built unconditionally, where the SVG arrays are built only when the binder
   * supplied one element per datapoint. A canvas chart has no elements at all,
   * so the identity of a highlighted point has to survive their absence.
   */
  private readonly xPointIndices: number[][];
  private readonly yPointIndices: number[][];
  private readonly hasIntersectableStack: boolean;
  /** The local order changes with navigation. Legend and source identity do not. */
  private readonly categories?: readonly string[];
  private readonly timbres?: readonly (number | undefined)[];
  private readonly palette?: ReadonlyMap<string, number>;
  private readonly localBySource?: ReadonlyMap<number, number>;
  private readonly scaleSource?: ScatterTrace;
  private isInIntersectionMode: boolean;
  private intersectionStackIndex: number;

  /**
   * Creates a new scatter trace instance and organizes data by X and Y coordinates.
   * @param layer - The MAIDR layer containing scatter plot data
   * @param view - Legend order, original point indices and common audio scales
   */
  public constructor(layer: MaidrLayer, private readonly view: ScatterView | undefined = scatterGroups(layer)) {
    super(layer);
    this.mode = NavMode.COL;

    const data = layer.data as ScatterPoint[];

    this.hasZ = data.some(p => Number.isFinite(p.z));
    if (view) {
      this.scaleSource = view.source ?? view.scaleSource;
      const palette = this.scaleSource?.palette ?? new Map(view.levels.map((category, i) => [category, i]));
      this.palette = palette;
      this.categories = data.map(scatterCategory);
      this.timbres = this.categories.map(category => palette.get(category));
      if (view.indices) {
        this.localBySource = new Map(view.indices.map((id, i) => [id, i]));
      }
    }

    // Columns and rows are built from an order over the point *indices*
    // rather than over copies of the points, so the one ordering serves both
    // the values a column holds and the data indices behind them
    // (`xPointIndices`, which INTERSECTION highlight needs). Ordering the
    // points and then ordering the indices the same way, as this did, is two
    // N log N sorts for one answer -- on a Manhattan plot of a few hundred
    // thousand points, the duplicates alone were a third of a second before
    // anything could be read, and every live-data append pays it again.
    const xOrder = ScatterTrace.orderedIndices(data, 'x');
    this.xPoints = new Array<ScatterXPoint>();
    this.xPointIndices = new Array<number[]>();
    let currentX: ScatterXPoint | null = null;
    let currentXIndices: number[] = [];
    for (const index of xOrder) {
      const point = data[index];
      if (!currentX || currentX.x !== point.x) {
        currentX = {
          x: point.x,
          y: [],
          z: [],
          label: nameOf(point.xLabel),
          yLabels: [],
          names: [],
        };
        this.xPoints.push(currentX);
        currentXIndices = [];
        this.xPointIndices.push(currentXIndices);
      }
      currentX.y.push(point.y);
      currentX.yLabels.push(nameOf(point.yLabel));
      currentX.names.push(nameOf(point.label));
      currentX.z.push(typeof point.z === 'number' ? point.z : Number.NaN);
      currentXIndices.push(index);
    }

    const yOrder = ScatterTrace.orderedIndices(data, 'y');
    this.yPoints = new Array<ScatterYPoint>();
    this.yPointIndices = new Array<number[]>();
    let currentY: ScatterYPoint | null = null;
    let currentYIndices: number[] = [];
    for (const index of yOrder) {
      const point = data[index];
      if (!currentY || currentY.y !== point.y) {
        currentY = {
          y: point.y,
          x: [],
          z: [],
          label: nameOf(point.yLabel),
          xLabels: [],
          names: [],
        };
        this.yPoints.push(currentY);
        currentYIndices = [];
        this.yPointIndices.push(currentYIndices);
      }
      currentY.x.push(point.x);
      currentY.xLabels.push(nameOf(point.xLabel));
      currentY.names.push(nameOf(point.label));
      currentY.z.push(typeof point.z === 'number' ? point.z : Number.NaN);
      currentYIndices.push(index);
    }

    this.xValues = this.xPoints.map(p => p.x);
    this.yValues = this.yPoints.map(p => p.y);
    // Stereo panning resolves an x value to its column index once per tone,
    // and a ROW-mode chord is one tone per point, so a linear scan there is
    // O(points x columns) on every keystroke. xValues is unique and built
    // once, so a lookup table costs one pass and makes each resolve O(1).
    this.xIndexByValue = new Map(this.xValues.map((x, index) => [x, index]));
    // The same table for the other axis, for the same reason: the COL -> ROW
    // toggle runs on every Up and Down arrow and located its target row by
    // scanning yValues, which on a continuous y is one entry per point.
    //
    // A NaN y is left out rather than keyed: `indexOf` compared with `===`,
    // which never matched it, while a Map key would (SameValueZero). Leaving
    // it out keeps `yIndexOf` answering -1 there, which is the miss the
    // toggle's fallback is written for.
    this.yIndexByValue = new Map();
    this.yValues.forEach((y, index) => {
      if (!Number.isNaN(y) && !this.yIndexByValue.has(y)) {
        this.yIndexByValue.set(y, index);
      }
    });

    this.minX = MathUtil.safeMin(this.xValues);
    this.maxX = MathUtil.safeMax(this.xValues);
    this.minY = MathUtil.safeMin(this.yValues);
    this.maxY = MathUtil.safeMax(this.yValues);

    if (this.hasZ) {
      const zValues = data.map(p => p.z).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      this.minZ = MathUtil.safeMin(zValues);
      this.maxZ = MathUtil.safeMax(zValues);
    } else {
      this.minZ = 0;
      this.maxZ = 0;
    }

    // Select SVG elements once, then share for COL/ROW grouping and grid cell
    // mapping. `selectorString` also reads the one-element list every
    // py-maidr release up to 1.24 emits for a scatter, which 4.0 had silently
    // stopped reading.
    const selector = selectorString(layer);
    // A category page borrows just its marks from All. Querying its
    // selector again would start at mark zero for every category.
    const allSvgClones = view?.source
      ? view.source.marksForView(view.indices ?? [])
      : selector ? Svg.selectAllElements(selector) : [];
    this.svgClones = allSvgClones;
    // One mark per point: the n-th mark is the n-th point's. Every navigation
    // mode that outlines points pairs them by this.
    const hasSvg = allSvgClones.length === data.length;

    // A column's or row's marks are the marks of the points in it, each mark
    // paired with the point at its index, as point, intersection and grid
    // navigation pair them, whenever the selector matches one mark per point.
    // Grouping the marks by where they are drawn instead outlined the mirror
    // row on every chart whose y grows upward, as r-maidr draws them, made
    // one group of two values drawn at one pixel, and made several of one
    // value drawn a hair apart or jittered. Marks that do not pair with the
    // points one to one are still grouped by where they are drawn.
    [this.highlightXValues, this.highlightYValues]
      = hasSvg
        ? [
            this.xPointIndices.map(column => column.map(index => allSvgClones[index])),
            this.yPointIndices.map(row => row.map(index => allSvgClones[index])),
          ]
        : this.groupSvgElements(allSvgClones);
    // Left for the first hover to measure. `highlightCentersDirty` starts
    // true, so findNearestPoint builds them the same way it does after a
    // scroll.
    this.highlightCenters = null;
    this.movable = new MovablePlane(this.xPoints, this.yPoints);

    this.isInGridMode = false;
    this.gridRow = 0;
    this.gridCol = 0;
    // A category's view is cut where the whole cloud is, so one cell means
    // the same place on every layer.
    this.grid = this.scaleSource ? this.scaleSource.grid : scatterGrid(layer);
    if (this.grid) {
      const { x, y } = this.grid;
      this.authoredGrid = { rows: gridCount(y), cols: gridCount(x) };
      // Built on first use rather than here: a fine grid can dwarf the points
      // it holds, and most readers never enter it.
      this.buildGrid = ({ rows, cols }) => this.buildGridCells(
        data,
        gridBins(x, cols),
        gridBins(y, rows),
        allSvgClones,
      );
    } else {
      this.authoredGrid = null;
    }

    // A point's slot inside its own column, for every column, in one pass.
    // Searching the column per point instead is O(points x column height),
    // which is quadratic on the charts that stack hardest — a strip plot at
    // a single x, a Manhattan plot over a handful of chromosomes. The slot
    // recorded is the first one holding that y, which is what a search for
    // it would have found. NaN is left out: a search never matches it, and
    // a Map would.
    const slotOfYInColumn = this.xPoints.map((column) => {
      const slots = new Map<number, number>();
      for (let k = 0; k < column.y.length; k++) {
        if (!Number.isNaN(column.y[k]) && !slots.has(column.y[k])) {
          slots.set(column.y[k], k);
        }
      }
      return slots;
    });

    // Point navigation: pair each data point with its rendered SVG element by
    // index (the same index correspondence buildGridCells relies on), then
    // build two sort orders. Both orders are full permutations of the flat
    // points list — the same N indices, just visited in different sequences.
    this.flatPoints = data.map((p, i) => {
      // Both lookups key off the very numbers xPoints was grouped from, so
      // they hit exactly; the fallbacks only guard a malformed layer.
      const xIndex = this.xIndexOf(p.x);
      return {
        x: p.x,
        y: p.y,
        z: typeof p.z === 'number' ? p.z : Number.NaN,
        xLabel: nameOf(p.xLabel),
        yLabel: nameOf(p.yLabel),
        label: nameOf(p.label),
        ...(Number.isFinite(p.direction) ? { direction: p.direction } : {}),
        svg: hasSvg ? allSvgClones[i] : null,
        xIndex,
        yIndexInColumn: slotOfYInColumn[xIndex]?.get(p.y) ?? 0,
      };
    });
    this.readingOrder = this.flatPoints
      .map((_, i) => i)
      .sort((a, b) => {
        const pa = this.flatPoints[a];
        const pb = this.flatPoints[b];
        return pb.y - pa.y || pa.x - pb.x;
      });
    this.columnOrder = this.flatPoints
      .map((_, i) => i)
      .sort((a, b) => {
        const pa = this.flatPoints[a];
        const pb = this.flatPoints[b];
        return pa.x - pb.x || pb.y - pa.y;
      });
    this.readingPos = Array.from<number>({ length: this.flatPoints.length });
    this.columnPos = Array.from<number>({ length: this.flatPoints.length });
    for (let i = 0; i < this.readingOrder.length; i++) {
      this.readingPos[this.readingOrder[i]] = i;
    }
    for (let i = 0; i < this.columnOrder.length; i++) {
      this.columnPos[this.columnOrder[i]] = i;
    }
    this.isInPointMode = false;
    this.pointModeIndex = 0;
    this.pointModeExitIndex = null;

    // Intersection mode setup. xPointsSvg / yPointsSvg parallel xPoints /
    // yPoints respectively and are built only when the binder supplied one
    // SVG per datapoint; otherwise highlight falls back to out-of-bounds
    // (consistent with how POINT_MODE handles missing SVGs).
    // hasIntersectableStack is the cheap capability check: either dimension
    // having any stack is enough — intersection mode from COL uses x-column
    // stacks, from ROW it uses y-row stacks, so we offer the mode whenever
    // either is non-trivial.
    this.xPointsSvg = hasSvg
      ? this.xPointIndices.map(group => group.map(i => allSvgClones[i] ?? null))
      : null;
    this.yPointsSvg = hasSvg
      ? this.yPointIndices.map(group => group.map(i => allSvgClones[i] ?? null))
      : null;
    this.hasIntersectableStack
      = this.xPoints.some(p => p.y.length >= 2)
        || this.yPoints.some(p => p.x.length >= 2);
    this.isInIntersectionMode = false;
    this.intersectionStackIndex = 0;
  }

  /**
   * The indices of `data`, ordered by one axis with the other breaking ties.
   *
   * The order the points are grouped into columns (`x` primary) or rows (`y`
   * primary) in, kept as indices so grouping produces both at once: the
   * values a column holds, and the `data` index behind each of them. The
   * indices are what INTERSECTION highlight focuses a single point of a
   * stack by, and the durable identity of a point besides -- the caller maps
   * one to an SVG element when the binder supplied one, and publishes it
   * as-is to a canvas adapter, which has no element to map it to.
   *
   * `Array.prototype.sort` is stable, so points agreeing on both axes stay in
   * the order the layer listed them, exactly as when the points themselves
   * were sorted.
   *
   * @param data - The layer's points
   * @param primary - The axis to group by; the other breaks ties
   * @returns The indices, ordered
   */
  private static orderedIndices(
    data: ScatterPoint[],
    primary: 'x' | 'y',
  ): number[] {
    const secondary = primary === 'x' ? 'y' : 'x';
    return data
      .map((_, i) => i)
      .sort(
        (a, b) =>
          data[a][primary] - data[b][primary]
          || data[a][secondary] - data[b][secondary],
      );
  }

  /**
   * Cleans up resources and removes all highlight elements from the DOM.
   */
  public override dispose(): void {
    this.stopViewportWatch();

    this.movable.dispose();

    this.xPoints.length = 0;
    this.yPoints.length = 0;

    // Removed through the full list rather than through the column and row
    // groupings alone: a clone whose coordinates could not be read is in
    // neither grouping, and left in the chart it accumulated on every
    // focus-out and live-data rebuild.
    if (!this.view?.source) {
      this.svgClones.forEach(el => Svg.isOwned(el) && el.remove());
    }
    this.buildGrid = undefined;
    this.svgClones.length = 0;
    if (this.highlightXValues) {
      this.highlightXValues.length = 0;
    }
    if (this.highlightYValues) {
      this.highlightYValues.length = 0;
    }
    this.highlightCenters = null;

    // Grid and grid-cell navigation hold the same clones by another route.
    this.builtGrid?.forEach(row => row.forEach((cell) => {
      cell.svgElements.length = 0;
      cell.points.length = 0;
    }));
    // Emptying the cells is the one thing that changes their counts, so the
    // braille matrix counted from them goes with them.
    this.gridCounts = null;
    this.pointList = [];
    this.cellPan.clear();

    // Point and intersection navigation cache their own references to the
    // chart's live geometry; leaving them behind retains a detached DOM tree
    // for as long as the disposed trace is reachable.
    this.flatPoints.length = 0;
    this.readingOrder.length = 0;
    this.columnOrder.length = 0;
    this.readingPos.length = 0;
    this.columnPos.length = 0;
    this.xPointsSvg?.forEach(group => (group.length = 0));
    this.yPointsSvg?.forEach(group => (group.length = 0));

    super.dispose();
  }

  /**
   * Returns the appropriate highlight elements based on current navigation mode.
   * @returns SVG elements for X-based or Y-based highlighting depending on mode
   */
  protected get highlightValues(): SVGElement[][] | null {
    return this.mode === NavMode.COL
      ? this.highlightXValues
      : this.highlightYValues;
  }

  /**
   * A stack can contain several categories. Its per-point palette travels
   * in audio.scatterTimbre, never in a single row or column number.
   */
  protected override getAudioGroupIndex(): { groupIndex?: number } {
    return {};
  }

  protected get values(): number[][] {
    // Always return a 2D array with both X and Y values
    // This ensures this.values[this.row] always exists
    // The navigation logic in moveOnce and isMovable handles the mode-specific behavior
    const result = [this.xValues, this.yValues];

    // Safety check: ensure row is within bounds for the current mode
    if (this.mode === NavMode.COL) {
      // In COL mode, row should be 0 since we navigate through xValues
      if (this.row !== 0) {
        this.row = 0;
      }
    } else {
      // In ROW mode, row should be within yPoints bounds
      if (this.row < 0 || this.row >= this.yPoints.length) {
        this.row = 0;
      }
    }

    return result;
  }

  protected get braille(): BrailleState {
    if (this.cluster) {
      return this.clusterBraille(this.cluster);
    }
    if (this.isInIntersectionMode) {
      // Intersection mode focuses a single point — same braille story as
      // POINT_MODE, no meaningful 2-D surface to render.
      return this.brailleOutsideGrid;
    }
    if (this.isInPointMode) {
      // Point mode renders one datapoint at a time; braille has no meaningful
      // surface for that, so fall through to the empty state.
      return this.brailleOutsideGrid;
    }
    // Grid mode: return 2D grid of point counts for braille display
    if (this.isInGridMode && this.gridCells) {
      const counts = this.countGridPoints(this.gridCells);
      return {
        empty: false,
        id: this.id,
        values: counts.values,
        min: 0,
        max: counts.max,
        row: this.gridRow,
        col: this.gridCol,
      };
    }

    // Normal row/col mode: braille not supported (return empty state)
    return this.brailleOutsideGrid;
  }

  /**
   * The braille state anywhere but grid navigation: empty, and marked as
   * shown in grid navigation when the axes declare a grid. Told only that the
   * chart has no braille, a reader would not look for it in the one mode that
   * has it.
   */
  private get brailleOutsideGrid(): TraceEmptyState {
    return this.supportsGridMode()
      ? { ...this.outOfBoundsState, inGridNavigation: true }
      : this.outOfBoundsState;
  }

  /**
   * The point count of every grid cell, and the largest of them.
   *
   * Memoised in {@link gridCounts}; see there for what invalidates it.
   * @param cells The grid to count, already known to exist
   * @returns The counts by row and column, with the busiest cell's count
   */
  private countGridPoints(cells: GridCell[][]): { values: number[][]; max: number } {
    if (this.gridCounts !== null) {
      return this.gridCounts;
    }

    const values: number[][] = [];
    let max = 0;
    for (let r = 0; r < this.numGridRows; r++) {
      values[r] = [];
      for (let c = 0; c < this.numGridCols; c++) {
        const count = cells[r][c].points.length;
        values[r][c] = count;
        if (count > max) {
          max = count;
        }
      }
    }

    this.gridCounts = { values, max };
    return this.gridCounts;
  }

  /**
   * Normalizes z values to a 0-1 intensity per point. Each NaN becomes 0 (no
   * 3D cue), each finite value is scaled by (z-minZ)/(maxZ-minZ). Returns
   * undefined when this trace has no z data, so the field is omitted from
   * AudioState and the audio service skips the echo path entirely.
   */
  private zIntensityFor(zValues: number[]): number[] | undefined {
    if (!this.hasZ) {
      return undefined;
    }
    const { minZ, maxZ } = this.scaleSource ?? this;
    const range = maxZ - minZ;
    if (range <= 0) {
      return zValues.map(() => 0);
    }
    return zValues.map(z =>
      Number.isFinite(z) ? MathUtil.clamp((z - minZ) / range, 0, 1) : 0,
    );
  }

  /**
   * A row or column keeps its chart-wide pan. Within a grid cell, spread
   * the x positions across the stereo field as before. Two observations
   * at the same x must sound at the same position, even on separate steps.
   */
  private listPanning(): AudioState['panning'] {
    const x = this.flatPoints[this.pointList[this.cellPointIndex]].xIndex;
    if (!this.isInGridMode) {
      return { x, y: 0, rows: 1, cols: this.xValues.length };
    }
    return { x: this.cellPan.get(x) ?? 0, y: 0, rows: 1, cols: this.cellPan.size };
  }

  /** Whether this trace shows only a selection of another layer's points. */
  public get isSelection(): boolean {
    return this.view?.source !== undefined;
  }

  private marksForView(indices: readonly number[]): SVGElement[] {
    return this.svgClones.length === this.flatPoints.length
      ? indices.map(i => this.svgClones[i])
      : [];
  }

  protected get audio(): AudioState {
    const audio = this.localAudio();
    if (this.hasZ && this.traceType === TraceType.SCATTER) {
      audio.scatterDepth = true;
    }
    if (!this.timbres) {
      return audio;
    }

    // The same indices pick the highlighted marks, spoken names and notes.
    // Re-sorting labels on their own loses the pairing at coincident points.
    const indices = this.cluster && !this.isInCellMode() ? this.clusterNotes(this.cluster) : this.localPointIndices;
    audio.scatterTimbre = Array.isArray(audio.freq.raw)
      ? indices.map(i => this.timbres?.[i])
      : this.timbres[indices[0]];

    // Keep pitch and stereo comparable when isolating one category. Position
    // announcements and description statistics still refer to this view.
    const scale = this.scaleSource ?? this;
    const row = this.walksRows && !this.isInPointMode;
    if (this.scaleSource) {
      audio.freq.min = row ? scale.minX : scale.minY;
      audio.freq.max = row ? scale.maxX : scale.maxY;
    }
    if (indices.length && (this.scaleSource || this.isInGridMode || this.cluster)) {
      const pan = (i: number): number => scale.xIndexOf(this.flatPoints[i].x);
      audio.scatterPan = { x: pan(indices[0]), cols: scale.xValues.length };
      if (Array.isArray(audio.freq.raw) && (row || this.isInGridMode || this.cluster)) {
        audio.panX = indices.map(pan);
      }
    }
    return audio;
  }

  private localAudio(): AudioState {
    if (this.isInCellMode()) {
      const point = this.flatPoints[this.pointList[this.cellPointIndex]];
      // Match the chord the reader just heard: a row sounds x, a column
      // or grid cell sounds y.
      return {
        freq: this.walksRows
          ? { raw: point.x, min: this.minX, max: this.maxX }
          : { raw: point.y, min: this.minY, max: this.maxY },
        panning: this.listPanning(),
        zIntensity: this.zIntensityFor([point.z])?.[0],
      };
    }

    if (this.cluster) {
      const notes = this.clusterNotes(this.cluster).map(index => this.flatPoints[index]);
      return {
        freq: { raw: notes.map(note => note.y), min: this.minY, max: this.maxY },
        panning: this.clusterPanning(this.cluster),
        panX: notes.map(note => note.xIndex),
        zIntensity: this.zIntensityFor(notes.map(note => note.z)),
      };
    }

    if (this.isInIntersectionMode) {
      // Focus a single point in the current stack. COL mode: y values at the
      // current x — frequency conveys y (mapped to yMin/yMax). ROW mode: x
      // values at the current y — frequency conveys x (mapped to xMin/xMax).
      //
      // Panning convention is "the point's natural chart position", not
      // "where it sits in the stack":
      //   COL — every point shares the column's x, so they all pan to the
      //         same horizontal slot (this.col within xPoints).
      //   ROW — each point has a distinct x, so the pan reads the x's index
      //         in the global xPoints axis. Stepping through the stack pans
      //         left/right exactly as it would in default navigation.
      // Geometry (rows/cols) is reported relative to the whole chart so the
      // audio engine maps pan positions over the full plot extent.
      const stack = this.getIntersectionStackValues();
      const idx = Math.min(this.intersectionStackIndex, Math.max(0, stack.length - 1));
      const value = stack[idx] ?? 0;
      const isCol = this.mode === NavMode.COL;
      const min = isCol ? this.minY : this.minX;
      const max = isCol ? this.maxY : this.maxX;
      const panX = isCol
        ? this.col
        : this.xIndexOf(value);
      // COL walks a stack at one x, so the stack index IS the vertical
      // position — it pairs with rows = stack.length below. Reporting 0 would
      // announce "row 1 of N" at every step of the stack, which is the one
      // thing the position key exists to tell apart. ROW walks across x at a
      // fixed y, so the row index is already the answer there.
      const panY = isCol ? idx : this.row;
      const rows = isCol ? Math.max(1, stack.length) : Math.max(1, this.yPoints.length);
      const cols = Math.max(1, this.xPoints.length);
      return {
        freq: { raw: value, min, max },
        panning: { y: panY, x: panX, rows, cols },
        // A user steps into intersection mode to pull one point out of a stack;
        // dropping z here would make the isolated point the only one they
        // cannot hear the third dimension of.
        zIntensity: this.zIntensityFor([this.getIntersectionStackZ()[idx] ?? Number.NaN])?.[0],
      };
    }

    if (this.isInPointMode) {
      const point = this.flatPoints[this.pointModeIndex];
      // Pan by position among unique x values so points at the same x produce
      // identical horizontal panning; xValues is sorted ascending in the
      // constructor.
      //
      // y / rows report the point's place inside its own x-column rather than
      // a flat {y: 0, rows: 1}. Panning is what AnnouncePositionCommand reads,
      // and point mode is precisely the mode where several points share an x:
      // a fixed row announces "row 1 of 1" for every one of them, leaving a
      // blind user unable to tell two stacked points apart. Stereo placement
      // is unaffected — only panning.x reaches the oscillator.
      return {
        freq: {
          raw: point.y,
          min: this.minY,
          max: this.maxY,
        },
        panning: {
          y: point.yIndexInColumn,
          x: point.xIndex,
          rows: this.pointColumnHeight(point),
          cols: this.xValues.length,
        },
        zIntensity: this.zIntensityFor([point.z])?.[0],
      };
    }

    if (this.isInGridMode && this.gridCells) {
      // Grid cell overview mode - play all Y values in cell
      const cell = this.gridCells[this.gridRow][this.gridCol];
      return {
        freq: {
          raw: cell.yValues,
          min: this.minY,
          max: this.maxY,
        },
        panning: {
          y: this.gridRow,
          x: this.gridCol,
          rows: this.numGridRows,
          cols: this.numGridCols,
        },
        zIntensity: this.zIntensityFor(cell.zValues),
      };
    }

    if (this.mode === NavMode.COL) {
      const current = this.xPoints[this.col];
      return {
        freq: {
          raw: current.y,
          min: this.minY,
          max: this.maxY,
        },
        panning: {
          // The row Up or Down turns into, counted among the rows they walk,
          // which is what the position announcement reads. `this.row` is 0
          // throughout column navigation, and with the column's own height
          // it said "row 1 of 1" of a point Up then placed in row 3 of 4.
          // Only `x` and `cols` reach the stereo panner.
          y: this.rowEnteredFrom(current),
          x: this.col,
          rows: this.yPoints.length,
          cols: this.xPoints.length,
        },
        zIntensity: this.zIntensityFor(current.z),
      };
    } else {
      const current = this.yPoints[this.row];
      // Each tone in the chord is a distinct (x, y=row's y) point, so emit
      // a per-tone pan parallel to freq.raw — the audio service walks the
      // chord and reads panX[i] for tone i. Slots are global xPoints indices
      // so the row's points pan to where they would be in normal navigation
      // rather than clumping at one location. Previously this passed a
      // single `this.col` (a leftover COL-mode index), which collapsed the
      // whole chord onto one stereo slot and saturated to one ear whenever
      // that slot fell outside the row's effective range.
      const panXArray = current.x.map(xv => this.xIndexOf(xv));
      return {
        freq: {
          raw: current.x,
          min: this.minX,
          max: this.maxX,
        },
        panning: {
          // The single representative slot every non-chord path reads (the
          // out-of-bounds tone, the position announcement); panX carries the
          // per-tone slots for the chord itself.
          y: this.row,
          x: panXArray[0] ?? 0,
          rows: this.yPoints.length,
          cols: Math.max(1, this.xPoints.length),
        },
        panX: panXArray,
        zIntensity: this.zIntensityFor(current.z),
      };
    }
  }

  /**
   * Resolves an x value to its column index for stereo panning.
   *
   * Every caller passes a value taken from this trace's own points, so the
   * lookup always hits; the 0 fallback exists so a future caller cannot pan
   * from a negative index.
   *
   * @param value - An x value drawn from this trace's data
   * @returns The column index of that value, or 0 if it is not a known x
   */
  private xIndexOf(value: number): number {
    return this.xIndexByValue.get(value) ?? 0;
  }

  /**
   * Resolves a y value to its row index on the sorted unique y axis.
   *
   * Unlike {@link xIndexOf}, a miss answers -1 rather than 0: both callers
   * test for it, one to fall back to the first row and one to clamp.
   * @param value - A y value drawn from this trace's data
   * @returns The row index of that value, or -1 if it is not a known y
   */
  private yIndexOf(value: number): number {
    return this.yIndexByValue.get(value) ?? -1;
  }

  /**
   * How many points share this point's x — the denominator of the "row n of m"
   * that point mode announces. Read by both the in-bounds audio state and the
   * out-of-bounds one so the boundary chime describes the same geometry as the
   * tone before it.
   */
  private pointColumnHeight(point: FlatPoint): number {
    return Math.max(1, this.xPoints[point.xIndex]?.y.length ?? 1);
  }

  /**
   * Builds the z field for TextState from the z of each point the cursor is
   * on, one per point and in their order.
   *
   * A z is read only when every one of those points has one. The z values are
   * read beside the points' x or y values and paired with them by place, so
   * a point without one cannot simply be skipped: of two points sharing a y,
   * one at x = 2 with no z and one at x = 5 with a z of 5.5, "x are 2, 5,
   * Depth is 5.5" gave the 5.5 to either, and of three points the z after the
   * gap went to the wrong one. Each point's own z is still read where the
   * cursor is on that point alone, in point mode and at an intersection.
   *
   * @param zValues - The z of each point, NaN where a point has none
   * @returns A scalar for one point, an array for several, and undefined when
   *   the trace has no z or a point here has none
   */
  private textZ(zValues: number[]): TextState['z'] {
    if (!this.hasZ || zValues.length === 0 || !zValues.every(v => Number.isFinite(v))) {
      return undefined;
    }
    const value = zValues.length === 1 ? zValues[0] : zValues;
    return { label: this.z, value };
  }

  /**
   * The `asides` naming the point the cursor is on, when it names one.
   *
   * A name identifies a *point*, so it is announced only where the cursor
   * identifies one -- the same rule the volcano trace states, applied to
   * every scatter now that {@link ScatterPoint.label} lives there. Column
   * and row modes sit on a stack of points at once, and naming any of them
   * there would name the wrong one; a stack of exactly one has no wrong one
   * to pick, which is the ordinary case for a labelled scatter, where every
   * point has its own x.
   *
   * An aside rather than part of `main`: `main` carries the value on an
   * axis, formatted as that axis formats, and a country's name is not a
   * value on one.
   *
   * @param names - The names of the points the cursor is on
   * @returns The aside list, or undefined when nothing is named
   */
  private nameAside(
    names: readonly (string | undefined)[],
  ): TextAside[] | undefined {
    if (names.length !== 1 && this.chosen === null) {
      return undefined;
    }
    const point = this.chosen === null ? undefined : this.flatPoints[this.chosen];
    if (point !== undefined && !point.label) {
      // One with no name is told apart by where it is.
      const y = { label: this.yAxis, value: point.yLabel ?? this.axisNamer('y')(point.y) };
      return this.isInGridMode
        ? [{ label: this.xAxis, value: point.xLabel ?? this.axisNamer('x')(point.x) }, y]
        : names.length === 1 ? undefined : [y];
    }
    const only = point === undefined ? names[0] : point.label;
    return only === undefined || only === ''
      ? undefined
      : [{ label: t('model.asideName'), value: only, identifies: true }];
  }

  /**
   * Which way the marks under the cursor point, when they point anywhere.
   *
   * @returns One aside, or none for a chart without directions and for a stack
   *   too long to read out
   */
  private directionAside(): TextAside[] {
    const indices = this.localPointIndices;
    const directions = indices.flatMap(index => this.flatPoints[index]?.direction ?? []);
    if (directions.length === 0 || directions.length !== indices.length || indices.length > SCATTER_INLINE_POINTS) {
      return [];
    }
    return [{ label: t('model.asideDirection'), value: directions.map(directionText).join(listSeparator()) }];
  }

  /**
   * `state` with the point's name attached, where it has one.
   *
   * @param state - The announcement so far
   * @param names - The names of the points the cursor is on
   * @returns The announcement, named or unchanged
   */
  private named(
    state: TextState,
    names: readonly (string | undefined)[],
  ): TextState {
    const details = [...this.nameAside(names) ?? [], ...this.directionAside()];
    // In a short stack use the same order as the coordinates. A long stack
    // gives details on Enter, without a second list of dozens of names.
    if (this.categories && names.length > 0 && names.length <= SCATTER_INLINE_POINTS) {
      const categories = this.categories;
      const values = this.localPointIndices.map(i => categories[i]);
      if (values.length && (values.length > 1 || values[0] !== names[0])) {
        details.push({
          label: this.view?.label ?? t('model.nounGroup'),
          value: values.every(value => value === values[0]) ? values[0] : values.join(listSeparator()),
          // A layer switch already names the isolated category.
          identifies: !this.scaleSource,
        });
      }
    }
    return details.length ? { ...state, asides: details } : state;
  }

  protected get text(): TextState {
    if (this.isInCellMode()) {
      const point = this.flatPoints[this.pointList[this.cellPointIndex]];
      const x = { label: this.xAxis, value: named(point.x, point.xLabel) };
      const y = { label: this.yAxis, value: named(point.y, point.yLabel) };
      const row = this.walksRows;
      return this.named({
        main: row ? y : x,
        cross: row ? x : y,
        mainAxis: row ? 'y' : 'x',
        crossAxis: row ? 'x' : 'y',
        z: this.textZ([point.z]),
        pointInGroup: { index: this.cellPointIndex + 1, size: this.pointList.length },
        gridPosition: this.isInGridMode ? { row: this.gridRow + 1, col: this.gridCol + 1 } : undefined,
      }, [point.label]);
    }

    if (this.cluster) {
      return this.clusterText(this.cluster);
    }

    if (this.isInIntersectionMode) {
      // One (x, y) pair, with main/cross labels swapped to match the base
      // mode the user came from. COL: x is the shared anchor, y is the
      // varying stack value (matches existing COL announcement). ROW: y is
      // the anchor, x varies (matches existing ROW announcement).
      const stack = this.getIntersectionStackValues();
      const idx = Math.min(this.intersectionStackIndex, Math.max(0, stack.length - 1));
      const z = this.textZ([this.getIntersectionStackZ()[idx] ?? Number.NaN]);
      // The stack is one axis' values; its names come from the other point's
      // index-aligned label array, so the cursor announces the category the
      // chart drew rather than the slot it was drawn at.
      const stackLabels = this.getIntersectionStackLabels();
      // The stack index picks out one point, so a name here names it.
      const stackName = [this.getIntersectionStackNames()[idx]];
      if (this.mode === NavMode.COL) {
        const xPoint = this.xPoints[this.col];
        return this.named({
          main: {
            label: this.xAxis,
            value: xPoint === undefined ? '' : named(xPoint.x, xPoint.label),
          },
          cross: {
            label: this.yAxis,
            value: stack[idx] === undefined ? '' : named(stack[idx], stackLabels[idx]),
          },
          z,
        }, stackName);
      }
      const yPoint = this.yPoints[this.row];
      return this.named({
        main: {
          label: this.yAxis,
          value: yPoint === undefined ? '' : named(yPoint.y, yPoint.label),
        },
        cross: {
          label: this.xAxis,
          value: stack[idx] === undefined ? '' : named(stack[idx], stackLabels[idx]),
        },
        z,
        // A row is read y first, so the y is formatted as y and the x as x.
        mainAxis: 'y',
        crossAxis: 'x',
      }, stackName);
    }

    if (this.isInPointMode) {
      const point = this.flatPoints[this.pointModeIndex];
      // Always expose the exact measurement alongside its auditory cue.
      return this.named({
        main: { label: this.xAxis, value: named(point.x, point.xLabel) },
        cross: { label: this.yAxis, value: named(point.y, point.yLabel) },
        z: this.textZ([point.z]),
      }, [point.label]);
    }

    if (this.isInGridMode && this.gridCells) {
      const cell = this.gridCells[this.gridRow][this.gridCol];

      // Grid cell navigation mode (cell overview) - z omitted to keep summary compact
      const asides = this.chosen === null ? undefined : this.nameAside([]);
      return {
        ...(asides === undefined ? {} : { asides }),
        main: { label: this.xAxis, value: '' },
        cross: { label: this.yAxis, value: '' },
        range: { min: cell.xRange.min, max: cell.xRange.max },
        crossRange: { min: cell.yRange.min, max: cell.yRange.max },
        gridPoints: cell.points,
        gridPosition: { row: this.gridRow + 1, col: this.gridCol + 1 },
      };
    }

    if (this.mode === NavMode.COL) {
      const current = this.xPoints[this.col];
      return this.named({
        main: { label: this.xAxis, value: named(current.x, current.label) },
        cross: { label: this.yAxis, value: namedAll(current.y, current.yLabels) },
        scatterCount: this.filtering ? undefined : current.y.length,
        z: this.textZ(current.z),
      }, current.names);
    } else {
      const current = this.yPoints[this.row];
      return this.named({
        main: { label: this.yAxis, value: named(current.y, current.label) },
        cross: { label: this.xAxis, value: namedAll(current.x, current.xLabels) },
        scatterCount: this.filtering ? undefined : current.x.length,
        z: this.textZ(current.z),
        // A row is read y first. Unmarked, `main` is formatted with the x
        // axis's format and `cross` with the y axis's, which gave each value
        // here the other's: on a chart formatting x to one decimal and y to
        // two, a row read "y is 0.5, x is 0.00" where it reads "y is 0.53,
        // x is 0.0" now.
        mainAxis: 'y',
        crossAxis: 'x',
      }, current.names);
    }
  }

  /**
   * Gets the description state for the scatter trace.
   * @returns The description state containing chart metadata and data table
   */
  public get description(): DescriptionState {
    const totalPoints = this.xPoints.reduce((sum, xp) => sum + xp.y.length, 0);

    // First of all: a cloud in clumps is seen as clumps before it is seen to
    // tilt, and its correlation is often no more than where they lie.
    const stats: DescriptionState['stats'] = this.clusterStats();

    const correlation = this.correlationStat();
    if (correlation) {
      // First, for the reason VolcanoTrace puts its own shape stat first: it
      // is what a sighted reader takes from the cloud before any one point.
      stats.push(correlation);
    }

    // Beside the correlation, and before the counts: the two of them are what
    // the cloud looks like, and the counts are what it is made of.
    const quadrants = this.quadrantStats();
    if (quadrants.length > 0) {
      stats.push(quadrants[0]);
    }

    stats.push({ label: t('model.statTotalPoints'), value: totalPoints });

    // Named after the axes rather than after `x` and `y`, so the summary and
    // the table headers three lines down call the same axis the same thing.
    // Each range reads through its axis's own format where the layer declares
    // one, as the announcements and the table read the same values: a scatter
    // over times, which r-maidr sends as the axis's seconds with a time
    // format, said "t range: 1,767,225,600 to ..." over a table of dates
    // (#1716).
    const xNames = ScatterTrace.categoriesOf(this.xPoints);
    const yNames = ScatterTrace.categoriesOf(this.yPoints);
    stats.push(
      { label: t('model.statUniqueAxisValues', { axis: this.xAxis }), value: this.xPoints.length },
      { label: t('model.statUniqueAxisValues', { axis: this.yAxis }), value: this.yPoints.length },
      xNames
        ? { label: t('model.statAxisCategories', { axis: this.xAxis }), value: ScatterTrace.listed(xNames) }
        : {
            label: t('model.statAxisRange', { axis: this.xAxis }),
            value: MathUtil.spannedOrMissing(this.minX, this.maxX, this.authoredFormat('x') ?? defaultFormat),
          },
      yNames
        ? { label: t('model.statAxisCategories', { axis: this.yAxis }), value: ScatterTrace.listed(yNames) }
        : {
            label: t('model.statAxisRange', { axis: this.yAxis }),
            value: MathUtil.spannedOrMissing(this.minY, this.maxY, this.authoredFormat('y') ?? defaultFormat),
          },
    );

    if (this.hasZ) {
      stats.push({
        label: t('model.statAxisRange', { axis: this.z }),
        value: MathUtil.spannedOrMissing(this.minZ, this.maxZ, this.authoredFormat('z') ?? defaultFormat),
      });
    }

    // How deep the deepest column is. A plain scatter, where every point has
    // its own x, gains no line; a strip plot or a Manhattan plot -- the shapes
    // this trace stacks for -- gain the one number that says points overlap at
    // all, which `Total points` beside `Unique x values` only implies.
    const tallest = this.xPoints.reduce((most, xp) => Math.max(most, xp.y.length), 0);
    if (tallest > 1) {
      stats.push({ label: t('model.statMostPointsAtOne', { axis: this.xAxis }), value: tallest });
    }

    // The breakdown sits down here rather than beside its headline: a reader
    // who wants the shape has already had it in one line, and four percentages
    // and a pair of dividing values in front of the counts would bury them.
    stats.push(...quadrants.slice(1));

    if (this.categories) {
      stats.push({
        label: t('model.statAxisCategories', { axis: this.view?.label ?? t('model.nounGroup') }),
        value: ScatterTrace.listed([...new Set(this.categories)]),
      });
    }

    if (this.supportsGridMode()) {
      stats.push({
        label: t('model.statGrid'),
        value: t('model.statGridValue', { rows: this.numGridRows, cols: this.numGridCols }),
      });
    }

    const hasNames = this.xPoints.some(xp => xp.names.some(Boolean));
    const hasDirections = this.flatPoints.some(point => point.direction !== undefined);
    const headers = [
      this.xAxis,
      this.yAxis,
      ...(this.hasZ ? [this.z] : []),
      ...(this.categories ? [this.view?.label ?? t('model.nounGroup')] : []),
      ...(hasNames ? [t('model.asideName')] : []),
      ...(hasDirections ? [t('model.asideDirection')] : []),
    ];
    // Named the same way the announcements are, so the table a reader exports
    // or reads cell by cell agrees with what navigation told them. A table
    // still showing slot indices after the cursor said "a" would be the same
    // defect one surface over.
    const allRows: (string | number)[][] = this.xPoints.flatMap((xp, column) =>
      xp.y.map((y, index) => [
        named(xp.x, xp.label),
        named(y, xp.yLabels[index]),
        ...(this.hasZ ? [Number.isFinite(xp.z[index]) ? xp.z[index] : ''] : []),
        ...(this.categories ? [this.categories[this.xPointIndices[column][index]]] : []),
        ...(hasNames ? [xp.names[index] ?? ''] : []),
        ...(hasDirections ? [directionText(this.flatPoints[this.xPointIndices[column][index]].direction)] : []),
      ]),
    );
    const rows = allRows.slice(0, MAX_DESCRIPTION_TABLE_ROWS);
    if (allRows.length > rows.length) {
      // Said rather than silently done: the dialog prints the row count it is
      // given, and a count that claims the whole layer over a table holding a
      // thousandth of it is worse than no table.
      stats.push({
        label: t('model.statTableRows'),
        value: t('model.statTableRowsFirstOf', { shown: rows.length, total: allRows.length }),
      });
    }

    // The two coordinates are readings on x and y, and the depth column on z,
    // the axis its own header is named from. `Name` is what a point *is*
    // rather than a reading off any axis, so it keeps the dialog's own
    // rounding. Built from the same two conditions the headers were.
    const columnAxes: DescriptionState['dataTable']['columnAxes'] = [
      'x',
      'y',
      ...(this.hasZ ? ['z' as AxisType] : []),
      ...(this.categories ? [undefined] : []),
      ...(hasNames ? [undefined] : []),
      ...(hasDirections ? [undefined] : []),
    ];

    return {
      chartType: this.getChartTypeLabel(),
      title: this.title,
      axes: this.getDescriptionAxes(),
      stats,
      dataTable: { headers, columnAxes, rows },
    };
  }

  /**
   * Whether the cloud tilts up, tilts down, or does not tilt -- the fact a
   * scatter plot is drawn to show, and the one a reader walking it point by
   * point never arrives at.
   *
   * Only claimed for two *measured* axes. A named axis's numbers are slots the
   * producer chose (0, 1, 2 for a, b, c on a strip plot), so a coefficient over
   * them would describe that producer's category ordering while sounding like a
   * statement about the data -- the same error {@link named} exists to keep out
   * of the announcements. One name anywhere on an axis is enough to disqualify
   * it: that makes the axis a scale of categories with some slots unlabelled,
   * not a measurement.
   *
   * Silent, rather than saying "not applicable", when there is no claim to make
   * -- the convention the rest of the description follows for a fact a layer
   * does not carry.
   *
   * @returns The correlation stat, or null when none can honestly be given
   */
  private correlationStat(): DescriptionStat | null {
    const named = this.flatPoints.some(p => p.xLabel !== undefined || p.yLabel !== undefined);
    if (named) {
      return null;
    }

    const xs = this.flatPoints.map(p => p.x);
    const ys = this.flatPoints.map(p => p.y);
    const r = MathUtil.pearson(xs, ys);
    if (r === null) {
      return null;
    }

    return {
      label: t('model.statCorrelation'),
      // `n` travels inside the value because it is the count the coefficient
      // was actually computed over, which on a layer with gaps is not the
      // `Total points` stated below it. Rounded here rather than left to the
      // service, which rounds numbers and passes composed strings through.
      value: t('model.statCorrelationValue', {
        strength: correlationStrength(r),
        r: coefficientText(r),
        n: MathUtil.pairedCount(xs, ys),
      }),
    };
  }

  /**
   * Where the cloud actually sits: the share of the points in each quarter of
   * the plotted area, and which quarter holds most of them.
   *
   * The second thing a sighted reader takes from a scatter, after the tilt.
   * Correlation says which way the cloud leans; this says where it is, which
   * is a different fact and one r cannot carry -- an r of 0.9 is the same
   * number whether the cloud sits low and left or high and right.
   *
   * WHERE THE LINES ARE DRAWN. Through the origin when both axes actually
   * cross it, which is what a sighted reader sees and what "quadrant" means
   * everywhere else. Through the middle of each axis's extent otherwise: most
   * scatters -- horsepower against mileage, height against weight -- hold no
   * negative value at all, so origin quadrants would put every point in the
   * first and say nothing. The dividing values are reported either way, as
   * their own line, so a reader never has to guess which rule applied.
   *
   * A point sitting exactly on a dividing line is counted up and to the right,
   * so every point lands in exactly one quadrant and the four shares are a
   * partition of the whole. With the midpoint rule the highest point sits on
   * neither line and the lowest sits on both, which is why the rule has to be
   * stated rather than left to whichever comparison was written first.
   *
   * Claimed only for two measured axes, for the same reason
   * {@link correlationStat} is: on a named axis the horizontal split falls
   * between two categories the producer happened to order that way, and
   * "62% on the left" would be a fact about that ordering. An axis that never
   * moves is excluded too -- a split through a constant puts every point on
   * one side of it.
   *
   * @returns The headline, the breakdown and the dividing values, or nothing
   *   when no honest claim can be made.
   */
  private quadrantStats(): DescriptionStat[] {
    const usable = this.flatPoints.filter(
      point =>
        point.xLabel === undefined
        && point.yLabel === undefined
        && Number.isFinite(point.x)
        && Number.isFinite(point.y),
    );
    // Four shares of three points are three statements about one point each,
    // dressed up as percentages.
    if (usable.length < ScatterTrace.MIN_QUADRANT_POINTS
      || usable.length !== this.flatPoints.length) {
      return [];
    }
    if (this.minX === this.maxX || this.minY === this.maxY) {
      return [];
    }

    const splitX = ScatterTrace.splitOf(this.minX, this.maxX);
    const splitY = ScatterTrace.splitOf(this.minY, this.maxY);

    const counts = QUADRANTS.map(quadrant => usable.filter(
      point =>
        (point.x >= splitX) === quadrant.right && (point.y >= splitY) === quadrant.top,
    ).length);
    const shares = MathUtil.sharePercentages(counts);

    const highest = Math.max(...shares);
    const lowest = Math.min(...shares);
    // The densest by count rather than by rounded share, so quadrants holding
    // the same number of points are named together, with the share they
    // were given.
    const most = Math.max(...counts);
    const densest = QUADRANTS.filter((_, index) => counts[index] === most);

    return [
      {
        label: t('model.statMostPoints'),
        value: highest - lowest <= EVEN_SPREAD_TOLERANCE
          ? t('model.quadrantsEvenSpread')
          : t('model.quadrantDensest', {
              share: shares[counts.indexOf(most)],
              quadrants: densest
                .map(q => t('model.quadrantNamed', { where: t(q.where), number: q.number }))
                .join(t('model.quadrantJoin')),
            }),
      },
      {
        label: t('model.statPointsByQuadrant'),
        value: QUADRANTS
          .map((quadrant, index) => t('model.quadrantShare', {
            number: quadrant.number,
            where: t(quadrant.where),
            share: shares[index],
          }))
          .join(listSeparator()),
      },
      {
        // In each axis's format, as the ranges above are: the split is a
        // value on that axis like any other.
        label: t('model.statQuadrantsSplitAt'),
        value: t('model.quadrantSplitValue', {
          xAxis: this.xAxis,
          x: (this.authoredFormat('x') ?? defaultFormat)(splitX),
          yAxis: this.yAxis,
          y: (this.authoredFormat('y') ?? defaultFormat)(splitY),
        }),
      },
    ];
  }

  /**
   * Where an axis is cut in two for the quadrant count.
   *
   * @param min - The axis minimum
   * @param max - The axis maximum
   * @returns Zero when the axis crosses it, the midpoint of the extent otherwise
   */
  private static splitOf(min: number, max: number): number {
    return min < 0 && max > 0 ? 0 : (min + max) / 2;
  }

  /**
   * The category names of an axis, when every slot on it carries one.
   *
   * @param groups - That axis's columns or rows, in axis order
   * @returns The names in axis order, or null on a continuous axis
   */
  private static categoriesOf(groups: readonly { label?: string }[]): string[] | null {
    const names = groups
      .map(group => group.label)
      .filter((name): name is string => name !== undefined);
    return names.length > 0 && names.length === groups.length ? names : null;
  }

  /**
   * A category list, cut short before it becomes a recital.
   *
   * @param names - The categories, in axis order
   * @returns The list as it reads
   */
  private static listed(names: string[]): string {
    const cap = ScatterTrace.MAX_NAMED_CATEGORIES;
    return names.length <= cap
      ? names.join(', ')
      : t('model.listedAndMore', {
          names: names.slice(0, cap).join(', '),
          count: names.length - cap,
        });
  }

  protected get dimension(): Dimension {
    if (this.cluster && !this.isInCellMode()) {
      const { length } = this.clusters.list;
      return { rows: length, cols: length };
    }
    if (this.isInIntersectionMode) {
      // Match the audio panning geometry so out-of-bounds fallback pans the
      // same way as the in-bounds case. Both use full-chart cols (xPoints
      // axis); rows is per-mode (stack length for COL, yPoints for ROW).
      const isCol = this.mode === NavMode.COL;
      const stack = this.getIntersectionStackValues();
      return {
        rows: isCol ? Math.max(1, stack.length) : Math.max(1, this.yPoints.length),
        cols: Math.max(1, this.xPoints.length),
      };
    }
    if (this.isInPointMode) {
      // Single-point view; dimension feeds out-of-bounds panning fallback.
      return {
        rows: 1,
        cols: this.xValues.length,
      };
    }
    if (this.isInCellMode()) {
      // Autoplay divides its duration budget by these, so a cell traversal
      // must be paced over the cell's points, not the grid's cells.
      return {
        rows: 1,
        cols: Math.max(1, this.pointList.length),
      };
    }
    if (this.isInGridMode) {
      return {
        rows: this.numGridRows,
        cols: this.numGridCols,
      };
    }
    return {
      rows: this.yPoints.length,
      cols: this.xPoints.length,
    };
  }

  protected override get highlight(): HighlightState {
    if (this.cluster && !this.isInCellMode()) {
      const elements = this.cluster.indices
        .map(index => this.flatPoints[index].svg)
        .filter((svg): svg is SVGElement => svg !== null);
      return elements.length > 0 ? { empty: false, elements } : this.outOfBoundsState;
    }
    if (this.isInIntersectionMode) {
      // Highlight a single point in the current stack. Parallel SVG arrays
      // for each axis line up with the corresponding xPoints / yPoints
      // entries (both share the constructor's sort order). Falls back to
      // out-of-bounds when the binder didn't supply per-point elements.
      const svgStack = this.mode === NavMode.COL
        ? this.xPointsSvg?.[this.col]
        : this.yPointsSvg?.[this.row];
      if (!svgStack) {
        return this.outOfBoundsState;
      }
      const idx = Math.min(this.intersectionStackIndex, Math.max(0, svgStack.length - 1));
      const element = svgStack[idx] ?? null;
      if (!element) {
        return this.outOfBoundsState;
      }
      return {
        empty: false,
        elements: [element],
      };
    }

    if (this.isInPointMode || this.isInCellMode()) {
      const index = this.isInPointMode ? this.pointModeIndex : this.pointList[this.cellPointIndex];
      const point = this.flatPoints[index];
      if (!point.svg) {
        return this.outOfBoundsState;
      }
      return {
        empty: false,
        elements: [point.svg],
      };
    }

    if (this.isInGridMode && this.gridCells) {
      const cell = this.gridCells[this.gridRow][this.gridCol];

      // Grid cell overview - highlight all points in cell
      if (cell.svgElements.length === 0) {
        return this.outOfBoundsState;
      }
      return {
        empty: false,
        elements: cell.svgElements,
      };
    }

    if (this.highlightValues === null) {
      return this.outOfBoundsState;
    }

    const elements = this.mode === NavMode.COL
      ? this.col < this.highlightValues.length ? this.highlightValues![this.col] : null
      : this.row < this.highlightValues.length ? this.highlightValues![this.row] : null;
    if (!elements) {
      return this.outOfBoundsState;
    }

    return {
      empty: false,
      elements,
    };
  }

  /**
   * The points the highlight currently covers, as indices into this layer's
   * `data` array.
   *
   * This is `highlight` answered in a renderer-neutral currency. `highlight`
   * resolves the same five navigation modes into `SVGElement`s, which a canvas
   * chart has none of — so a canvas adapter is handed back an index into the
   * `data` array it supplied, and inverts it against its own extraction walk.
   * That keeps the binning here, in the model that owns it: the adapter never
   * learns what a grid cell or an x-bucket is.
   *
   * Deliberately not gated on SVG availability, where `highlight` falls back to
   * out-of-bounds when the binder supplied no elements. A canvas chart has no
   * elements by definition, and that is exactly the case this exists to serve.
   *
   * Returns an empty array when nothing is addressed, which a consumer reads as
   * "clear the overlay".
   *
   * @returns Indices into `layer.data`, in no particular order.
   */
  public get highlightedPointIndices(): readonly number[] {
    const source = this.view?.indices;
    return source ? this.localPointIndices.map(i => source[i]) : this.localPointIndices;
  }

  private get localPointIndices(): readonly number[] {
    if (this.isInCellMode()) {
      return [this.pointList[this.cellPointIndex]];
    }

    if (this.cluster) {
      return this.cluster.indices;
    }

    if (this.isInIntersectionMode) {
      // A single point in the current stack, selected the same way the SVG
      // branch selects its element.
      const stack = this.mode === NavMode.COL
        ? this.xPointIndices[this.col]
        : this.yPointIndices[this.row];
      if (!stack || stack.length === 0) {
        return [];
      }
      const idx = Math.min(this.intersectionStackIndex, Math.max(0, stack.length - 1));
      const index = stack[idx];
      return index === undefined ? [] : [index];
    }

    if (this.isInPointMode) {
      // pointModeIndex indexes flatPoints, which is `data.map(...)` — so it is
      // already a data index, with no bookkeeping in between.
      return this.pointModeIndex >= 0 && this.pointModeIndex < this.flatPoints.length
        ? [this.pointModeIndex]
        : [];
    }

    if (this.isInGridMode && this.gridCells) {
      return this.gridCells[this.gridRow]?.[this.gridCol]?.indices ?? [];
    }

    return (this.mode === NavMode.COL
      ? this.xPointIndices[this.col]
      : this.yPointIndices[this.row]) ?? [];
  }

  /**
   * Where one of this layer's `data` points sits in the trace's own
   * coordinates — the inverse of {@link ScatterTrace.highlightedPointIndices}.
   *
   * A scatter does not navigate its points in the order they arrived: the
   * constructor sorts by x and groups the duplicates, so a column is one
   * unique x. A raw data index read as a column therefore names a different
   * point, or none at all once duplicates have collapsed several into one.
   * That is what a streamed point needs translating out of before it can be
   * announced (`LiveDataManager.appendData` reports the new point by data
   * index).
   *
   * Mode-aware, because the coordinate the state getters read is: `COL`
   * announces the column at `col` and pans by the point's place within it,
   * `ROW` announces the row at `row`.
   *
   * @param index - An index into this layer's `data` array
   * @returns The position to read that point at, or null when the index is
   *          not one this trace has
   */
  public positionOfDataIndex(index: number): { row: number; col: number } | null {
    const local = this.localBySource ? this.localBySource.get(index) : index;
    const point = local === undefined ? undefined : this.flatPoints[local];
    if (!point) {
      return null;
    }
    if (this.mode === NavMode.COL) {
      return { row: point.yIndexInColumn, col: point.xIndex };
    }
    // yValues is the sorted unique y axis, so a point of this trace is always
    // on it; the clamp only guards a malformed layer.
    return { row: Math.max(0, this.yIndexOf(point.y)), col: point.xIndex };
  }

  protected override get hasMultiPoints(): boolean {
    return true;
  }

  /**
   * Returns out-of-bounds state with the position the active navigation mode is
   * actually on, so the boundary chime pans from where the user is.
   *
   * Grid, point and intersection mode each keep their own cursor; the base
   * implementation pans by row/col, which in those modes is the stale cursor
   * from before the mode was entered.
   */
  protected override get outOfBoundsState(): TraceEmptyState {
    if (this.isInCellMode()) {
      return {
        empty: true,
        type: 'trace',
        traceType: this.type,
        audio: this.listPanning(),
      };
    }

    if (this.cluster) {
      return {
        empty: true,
        type: 'trace',
        traceType: this.type,
        audio: this.clusterPanning(this.cluster),
      };
    }

    // Use grid position when in grid mode for correct panning
    if (this.isInGridMode && this.gridCells) {
      return {
        empty: true,
        type: 'trace',
        traceType: this.type,
        audio: {
          y: this.gridRow,
          x: this.gridCol,
          rows: this.numGridRows,
          cols: this.numGridCols,
        },
      };
    }

    if (this.isInPointMode && this.flatPoints.length > 0) {
      const point = this.flatPoints[this.pointModeIndex];
      return {
        empty: true,
        type: 'trace',
        traceType: this.type,
        audio: {
          y: point.yIndexInColumn,
          x: point.xIndex,
          rows: this.pointColumnHeight(point),
          cols: Math.max(1, this.xValues.length),
        },
      };
    }

    if (this.isInIntersectionMode) {
      const stack = this.getIntersectionStackValues();
      const idx = Math.min(this.intersectionStackIndex, Math.max(0, stack.length - 1));
      const isCol = this.mode === NavMode.COL;
      return {
        empty: true,
        type: 'trace',
        traceType: this.type,
        audio: {
          y: isCol ? idx : this.row,
          x: isCol ? this.col : this.xIndexOf(stack[idx] ?? 0),
          rows: isCol ? Math.max(1, stack.length) : Math.max(1, this.yPoints.length),
          cols: Math.max(1, this.xPoints.length),
        },
      };
    }

    // Up and Down walk the rows and leave `col` on the column the walk began
    // from, so the parent's slot panned the chime there rather than at the
    // row the reader was hearing. The row's own slot is the one its tone
    // reports in `audio`: the column of its first point.
    if (this.mode === NavMode.ROW) {
      const first = this.yPoints[this.row]?.x[0];
      return {
        empty: true,
        type: 'trace',
        traceType: this.type,
        audio: {
          y: this.row,
          x: first === undefined ? 0 : this.xIndexOf(first),
          rows: this.yPoints.length,
          cols: Math.max(1, this.xPoints.length),
        },
      };
    }

    // Fall back to parent implementation for column navigation
    return super.outOfBoundsState;
  }

  /**
   * Initializes scatter plot navigation at the origin in column mode.
   */
  protected handleInitialEntry(): void {
    this.isInitialEntry = false;
    // For scatter plots, start in COL mode with row=0, col=0
    this.row = 0;
    this.col = 0;
    this.mode = NavMode.COL;
  }

  /**
   * The row Up or Down turns into from a column: the row of the column's
   * middle point, or the first row when that y is on no row (a NaN y).
   *
   * @param column - The column the reader is on
   * @returns The row index
   */
  private rowEnteredFrom(column: ScatterXPoint): number {
    const row = this.yIndexOf(column.y[Math.floor(column.y.length / 2)]);
    return row === -1 ? 0 : row;
  }

  /**
   * Toggles between COL and ROW navigation modes while maintaining logical position mapping.
   */
  private toggleNavigation(): void {
    if (this.mode === NavMode.COL) {
      // Switch from COL to ROW mode
      this.row = this.rowEnteredFrom(this.xPoints[this.col]);
      this.mode = NavMode.ROW;
    } else {
      // Switch from ROW to COL mode
      const currentYPoint = this.yPoints[this.row];
      const middleXValue
        = currentYPoint.x[Math.floor(currentYPoint.x.length / 2)];
      const targetCol = this.xIndexOf(middleXValue);

      // Safety check: ensure the calculated col is valid
      if (targetCol === -1 || targetCol >= this.xPoints.length) {
        this.col = 0;
      } else {
        this.col = targetCol;
      }

      this.mode = NavMode.COL;
      this.row = 0; // Set to 0 for COL mode since values[0] = xValues
    }
  }

  public override moveOnce(direction: MovableDirection): boolean {
    if (this.isInitialEntry) {
      this.handleInitialEntry();
      this.notifyStateUpdate();
      return true;
    }

    // Enter gives the list its own cursor. Autoplay must stay inside the
    // selected group until Escape, just like the manual arrow keys.
    if (this.isInCellMode()) {
      return this.moveOnceInList(direction);
    }

    if (this.cluster) {
      return this.stepCluster(direction) || this.refuseMove();
    }

    // Handle grid mode navigation (used by autoplay and direct calls)
    if (this.isInGridMode && this.gridCells) {
      return this.moveOnceInGridMode(direction);
    }

    // Point and intersection mode reshape the state getters, so a raw row/col
    // step — which is what autoplay issues — would repeat one tone while
    // silently flipping NavMode underneath the user. Route it through the same
    // steppers the rotor arrows use, matching the grid branch above.
    if (this.isInPointMode) {
      switch (direction) {
        case 'FORWARD':
          return this.movePointRight();
        case 'BACKWARD':
          return this.movePointLeft();
        case 'UPWARD':
          return this.movePointUp();
        case 'DOWNWARD':
          return this.movePointDown();
      }
    }

    if (this.isInIntersectionMode) {
      return direction === 'FORWARD' || direction === 'UPWARD'
        ? this.moveToNextIntersection()
        : this.moveToPrevIntersection();
    }

    if (!this.isMovable(direction)) {
      this.notifyOutOfBounds();
      return false;
    }

    if (this.mode === NavMode.COL) {
      switch (direction) {
        case 'FORWARD':
          this.col++;
          break;
        case 'BACKWARD':
          this.col--;
          break;
        case 'UPWARD':
        case 'DOWNWARD': {
          this.toggleNavigation();
          break;
        }
      }
    } else {
      switch (direction) {
        case 'UPWARD':
          this.row++;
          break;
        case 'DOWNWARD':
          this.row--;
          break;
        case 'FORWARD':
        case 'BACKWARD': {
          this.toggleNavigation();
          break;
        }
      }
    }

    this.notifyStateUpdate();
    return true;
  }

  /**
   * Handles movement inside an entered grid cell, mapping directions to the
   * cell's own point cursor. Only left/right are meaningful — a cell's points
   * are walked as one horizontal list — so up/down report out of bounds
   * rather than falling through and moving the grid selection underneath a
   * user who believes they are still inside the cell.
   *
   * Used by autoplay, which drives movement through moveOnce; manual arrows
   * reach the same moveCellPoint* methods through their own commands. Those
   * methods notify observers or report bounds themselves.
   * @param direction - The movement direction
   * @returns True if movement was successful, false at a boundary
   */
  private moveOnceInList(direction: MovableDirection): boolean {
    switch (direction) {
      case 'FORWARD':
        return this.moveCellPointRight();
      case 'BACKWARD':
        return this.moveCellPointLeft();
      case 'UPWARD':
      case 'DOWNWARD':
      default:
        this.notifyOutOfBounds();
        return false;
    }
  }

  /**
   * Handles movement in grid mode, mapping directions to grid cell selection.
   * Only reached when the user is browsing the grid itself; once they have
   * pressed Enter into a cell, {@link moveOnceInList} takes over.
   * @param direction - The movement direction
   * @returns True if movement was successful, false if at boundary
   */
  private moveOnceInGridMode(direction: MovableDirection): boolean {
    let moved = false;
    switch (direction) {
      case 'FORWARD':
        moved = this.moveGridRight();
        break;
      case 'BACKWARD':
        moved = this.moveGridLeft();
        break;
      case 'UPWARD':
        moved = this.moveGridUp();
        break;
      case 'DOWNWARD':
        moved = this.moveGridDown();
        break;
    }
    // Grid movement methods already call notifyStateUpdate() or notifyOutOfBounds()
    return moved;
  }

  public override moveToExtreme(direction: MovableDirection): boolean {
    // Cell, grid, point and intersection mode own the cursor (see moveOnce).
    // Ctrl+Arrow is bound whatever mode is active, so the extreme is taken
    // within the mode: jumping the row/col cursor underneath it would
    // re-announce the unchanged point and leave the reader somewhere else,
    // unannounced, the moment they left the mode.
    if (this.isInCellMode()) {
      return this.moveToExtremeInList(direction);
    }
    if (this.cluster) {
      const { upward, list } = this.clusters;
      const target = {
        FORWARD: list.length - 1,
        BACKWARD: 0,
        UPWARD: upward[upward.length - 1],
        DOWNWARD: upward[0],
      }[direction];
      return this.readCluster(target);
    }
    if (this.isInGridMode && this.gridCells) {
      return this.moveToExtremeInGrid(direction);
    }
    if (this.isInPointMode) {
      return this.moveToExtremePoint(direction);
    }
    if (this.isInIntersectionMode) {
      return this.moveToExtremeIntersection(direction);
    }

    if (this.isInitialEntry) {
      this.handleInitialEntry();
    }

    if (this.mode === NavMode.COL) {
      switch (direction) {
        case 'UPWARD':
          this.toggleNavigation();
          this.row = this.yPoints.length - 1; // Go to last Y coordinate
          break;
        case 'DOWNWARD':
          this.toggleNavigation();
          this.row = 0; // Go to first Y coordinate
          break;
        case 'FORWARD':
          this.col = this.xPoints.length - 1;
          break;
        case 'BACKWARD':
          this.col = 0;
          break;
      }
    } else {
      switch (direction) {
        case 'UPWARD':
          this.row = this.yPoints.length - 1; // Go to last Y coordinate
          break;
        case 'DOWNWARD':
          this.row = 0; // Go to first Y coordinate
          break;
        case 'FORWARD':
          this.toggleNavigation();
          this.col = this.xPoints.length - 1;
          break;
        case 'BACKWARD':
          this.toggleNavigation();
          this.col = 0;
          break;
      }
    }
    this.notifyStateUpdate();
    return true;
  }

  /**
   * The first or last observation in the current group.
   *
   * @param direction - The direction of the jump
   * @returns True when the cell cursor moved to its first or last point
   */
  private moveToExtremeInList(direction: MovableDirection): boolean {
    if (this.pointList.length === 0 || direction === 'UPWARD' || direction === 'DOWNWARD') {
      this.notifyOutOfBounds();
      return false;
    }
    this.cellPointIndex = direction === 'FORWARD' ? this.pointList.length - 1 : 0;
    this.notifyStateUpdate();
    return true;
  }

  /**
   * The extreme cell of the grid in a direction.
   *
   * @param direction - The direction of the jump
   * @returns True, the grid always has an edge to jump to
   */
  private moveToExtremeInGrid(direction: MovableDirection): boolean {
    this.isInitialEntry = false;
    switch (direction) {
      case 'UPWARD':
        this.gridRow = this.numGridRows - 1;
        break;
      case 'DOWNWARD':
        this.gridRow = 0;
        break;
      case 'FORWARD':
        this.gridCol = this.numGridCols - 1;
        break;
      case 'BACKWARD':
        this.gridCol = 0;
        break;
    }
    this.notifyStateUpdate();
    return true;
  }

  /**
   * The first or last point of the order point mode walks in a direction:
   * reading order for left/right, column order for up/down.
   *
   * @param direction - The direction of the jump
   * @returns True when there is a point to land on
   */
  private moveToExtremePoint(direction: MovableDirection): boolean {
    if (this.flatPoints.length === 0) {
      this.notifyOutOfBounds();
      return false;
    }
    switch (direction) {
      case 'FORWARD':
        this.pointModeIndex = this.readingOrder[this.readingOrder.length - 1];
        break;
      case 'BACKWARD':
        this.pointModeIndex = this.readingOrder[0];
        break;
      // columnOrder is sorted (x asc, y desc), so up is backward in it.
      case 'UPWARD':
        this.pointModeIndex = this.columnOrder[0];
        break;
      case 'DOWNWARD':
        this.pointModeIndex = this.columnOrder[this.columnOrder.length - 1];
        break;
    }
    this.notifyStateUpdate();
    return true;
  }

  /**
   * The first or last point of the stack intersection mode is walking.
   *
   * @param direction - The direction of the jump
   * @returns True when the stack has a point to land on
   */
  private moveToExtremeIntersection(direction: MovableDirection): boolean {
    const size = this.getIntersectionStackValues().length;
    if (size === 0) {
      this.notifyOutOfBounds();
      return false;
    }
    this.intersectionStackIndex = direction === 'FORWARD' || direction === 'UPWARD' ? size - 1 : 0;
    this.notifyStateUpdate();
    return true;
  }

  public override moveToIndex(row: number, col: number): boolean {
    if (this.cluster) {
      // Only the braille field moves by position here, and it shows the grid.
      const target = this.clusterInCell(row, col);
      return target === null ? this.refuseMove() : this.readCluster(target);
    }
    // Grid semantics: `col` is the x index (COL mode) and `row` is the y index
    // (ROW mode). `moveToXValueInValues` (@util/navigation) preserves X across
    // layer switches by calling moveToIndex(0, xIndex), so COL mode must read
    // the column argument (previously it read `row`, always landing on x=0).
    if (this.mode === NavMode.COL) {
      if (col >= 0 && col < this.xPoints.length) {
        this.col = col;
        this.row = 0;
        if (this.isInGridMode) {
          this.moveToCellOf(this.computeEntryPointIndex());
        }
        this.notifyStateUpdate();
        return true;
      } else {
        this.notifyOutOfBounds();
        return false;
      }
    } else {
      if (row >= 0 && row < this.yPoints.length) {
        this.row = row;
        // Keep the x cursor inside the target row's bounds: ROW-mode panning
        // and highlight lookup index yPoints[row].x by this.col.
        this.col = Math.max(0, Math.min(this.col, this.yPoints[row].x.length - 1));
        if (this.isInGridMode) {
          this.moveToCellOf(this.computeEntryPointIndex());
        }
        this.notifyStateUpdate();
        return true;
      } else {
        this.notifyOutOfBounds();
        return false;
      }
    }
  }

  /**
   * The x the reader is at, in terms of the axis they are walking.
   *
   * COL mode walks the x values, so it is the column's x. ROW mode walks the
   * y values, so the x reported is the one the reader would land on when
   * switching back to columns (the same middle-of-the-row rule
   * `toggleNavigation` applies), which keeps a layer switch near the points
   * they were hearing. The inherited reading of `values[row][col]` over
   * `[xValues, yValues]` answered with a y value at row 1 and with nothing
   * at all above it.
   *
   * @returns The current x, or null when the cursor is off the data
   */
  public override getCurrentXValue(): XValue | null {
    if (this.isInGridMode && this.flatPoints.length > 0) {
      return this.flatPoints[this.gridAnchor()].x;
    }
    if (this.mode === NavMode.COL) {
      return this.xPoints[this.col]?.x ?? null;
    }
    const xs = this.yPoints[this.row]?.x;
    if (xs === undefined || xs.length === 0) {
      return null;
    }
    return xs[Math.floor(xs.length / 2)];
  }

  /**
   * The name of the point the reader is on, as its announcement gives it,
   * or null where the cursor is on no one named point.
   *
   * Another layer of the chart may draw the same things by name rather than
   * by place: the value chain of a Wardley map is a graph of the very
   * components the map places. Offered as a second X, it lets a layer switch
   * land on the same component where the evolution, a number, matched no
   * node and put the reader on the first.
   *
   * A column or a row of several points names none of them, and is offered
   * by the name of the one point navigation would start on, the first in
   * reading order: two components at one evolution are both the reader's,
   * and the layer entered draws each of them, where the evolution matched
   * neither and put the reader on its first node.
   *
   * @returns The point's name, or null
   */
  public getAlternateXValue(): XValue | null {
    // A layer with no points has no cursor for `text` to read.
    if (this.xPoints.length === 0) {
      return null;
    }
    const named = this.text.asides?.find(aside => aside.identifies === true)?.value;
    if (named !== undefined || this.isInPointMode || this.isInIntersectionMode) {
      return named ?? null;
    }
    const index = this.isInGridMode ? this.gridAnchor() : this.computeEntryPointIndex();
    return this.flatPoints[index]?.label ?? null;
  }

  /**
   * Whether a column carries this name, or a point is called it.
   *
   * A layer switch asks this of a name another layer offers (see
   * {@link getAlternateXValue}). A number is not answered, as before: a
   * numeric x is matched to the nearest column whatever it is.
   *
   * @param xValue - The x a layer switch would carry
   * @returns True when {@link moveToXValue} would find it by name
   */
  public override hasXValue(xValue: XValue): boolean {
    return typeof xValue === 'string' && this.xIndexNearest(xValue) !== -1;
  }

  /**
   * The column x that the x axis writes as `reading`, or null where the
   * layer declares no x format or no column's x reads that way.
   *
   * The points are kept by column here rather than in `points`, which the
   * inherited lookup reads. A line over a time column holds its x as the
   * text the scatter's time format writes, and a layer switch from it finds
   * the scatter's point this way (#1717).
   *
   * @param reading - The text another layer holds the place as
   * @returns The x, or null
   */
  public override xValueReadAs(reading: string): XValue | null {
    const format = this.authoredFormat('x');
    if (format === null) {
      return null;
    }
    return this.xValues.find(x => format(x) === reading) ?? null;
  }

  /**
   * Moves to the column at an x value, entering COL mode to do so.
   *
   * An exact x wins; a numeric x with no exact column falls back to the
   * nearest one, as the shared helper does for other traces, and a
   * categorical x is matched against the column labels, then against the
   * names of the points. A point found by its name in a column it shares is
   * landed on by its row instead, where that names it (see
   * {@link rowNaming}).
   *
   * @param xValue - The x to move to
   * @returns True when a column was found and the cursor moved
   */
  public override moveToXValue(xValue: XValue): boolean {
    const index = this.xIndexNearest(xValue);
    if (index === -1) {
      return false;
    }
    const row = this.rowNaming(xValue, index);
    if (row !== -1) {
      this.mode = NavMode.ROW;
      return this.moveToIndex(row, 0);
    }
    this.mode = NavMode.COL;
    return this.moveToIndex(0, index);
  }

  /**
   * The row to land on for a point found by its name, where its column does
   * not name it: the column holds other points too, which column navigation
   * reads together and names none of, and the point has its row to itself,
   * which names it. A Wardley map's Tea and Hot Water at one evolution are
   * each found on their own visibility, where the column read both and named
   * neither.
   *
   * @param xValue - The x a layer switch carries
   * @param col - The column {@link xIndexNearest} found it in
   * @returns The row index, or -1 where the column is the place to land: for
   *   an x or a column's label, a point alone in its column, and a point
   *   that shares its row too
   */
  private rowNaming(xValue: XValue, col: number): number {
    const column = this.xPoints[col];
    if (typeof xValue !== 'string' || column.label === xValue || column.names.length < 2) {
      return -1;
    }
    for (const matches of NAME_MATCHES) {
      const slot = column.names.findIndex(other => other !== undefined && matches(xValue, other));
      if (slot !== -1) {
        const row = this.yIndexOf(column.y[slot]);
        return this.yPoints[row]?.x.length === 1 ? row : -1;
      }
    }
    return -1;
  }

  /**
   * The column index for an x value: exact, else nearest numeric, else by
   * column label, else the column of the point of that name.
   *
   * A point is found by its name exactly, or failing that with a note in
   * parentheses on either side ({@link NAME_MATCHES}), as a graph or a tree
   * finds a node: a Wardley component is "Kettle (evolving to 0.62)" on the
   * map and "Kettle" in the value chain.
   *
   * @param xValue - The x to look up
   * @returns The column index, or -1 when nothing matches
   */
  private xIndexNearest(xValue: XValue): number {
    if (typeof xValue !== 'number') {
      const name = String(xValue);
      const labelled = this.xPoints.findIndex(point => point.label === name);
      if (labelled !== -1) {
        return labelled;
      }
      for (const matches of NAME_MATCHES) {
        const index = this.xPoints.findIndex(point =>
          point.names.some(other => other !== undefined && matches(name, other)));
        if (index !== -1) {
          return index;
        }
      }
      return -1;
    }
    const exact = this.xIndexByValue.get(xValue);
    if (exact !== undefined) {
      return exact;
    }
    let best = -1;
    let bestDistance = Number.POSITIVE_INFINITY;
    this.xValues.forEach((x, index) => {
      const distance = Math.abs(x - xValue);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    });
    return best;
  }

  /**
   * Checks if movement in the specified direction is possible from current position.
   * @param target - Direction or coordinate to check
   * @returns True if movement is possible, false otherwise
   */
  public override isMovable(target: [number, number] | MovableDirection): boolean {
    if (Array.isArray(target)) {
      // Array targets are raw cursor coordinates, used by
      // Context.restoreTracePosition to keep the user's position across
      // live data updates. A rebuilt trace always starts in COL mode, where
      // the cursor is (0, xIndex); ROW mode uses (yIndex, xIndex).
      const [row, col] = target;
      if (this.mode === NavMode.COL) {
        return row === 0 && col >= 0 && col < this.xPoints.length;
      }
      return row >= 0 && row < this.yPoints.length && col >= 0 && col < this.xPoints.length;
    }

    if (this.cluster && !this.isInCellMode()) {
      return !this.clusterHeard || this.clusterToward(target) !== undefined;
    }

    if (this.isInPointMode) {
      switch (target) {
        case 'FORWARD':
          return this.canStepPoint(this.readingPos, this.readingOrder, +1);
        case 'BACKWARD':
          return this.canStepPoint(this.readingPos, this.readingOrder, -1);
        case 'UPWARD':
          return this.canStepPoint(this.columnPos, this.columnOrder, -1);
        case 'DOWNWARD':
          return this.canStepPoint(this.columnPos, this.columnOrder, +1);
        default:
          return false;
      }
    }

    if (this.isInIntersectionMode) {
      const stackLength = this.getIntersectionStackValues().length;
      return target === 'FORWARD' || target === 'UPWARD'
        ? this.intersectionStackIndex < stackLength - 1
        : this.intersectionStackIndex > 0;
    }

    // Check grid cell boundaries. Autoplay gates on this before every step,
    // so it has to describe the cell's point list rather than the grid the
    // cell sits in. Horizontal-only, matching moveOnceInList.
    if (this.isInCellMode()) {
      switch (target) {
        case 'FORWARD':
          return this.cellPointIndex < this.pointList.length - 1;
        case 'BACKWARD':
          return this.cellPointIndex > 0;
        default:
          return false;
      }
    }

    // Check grid mode boundaries
    if (this.isInGridMode && this.gridCells) {
      switch (target) {
        case 'FORWARD':
          return this.gridCol < this.numGridCols - 1;
        case 'BACKWARD':
          return this.gridCol > 0;
        case 'UPWARD':
          return this.gridRow < this.numGridRows - 1;
        case 'DOWNWARD':
          return this.gridRow > 0;
        default:
          return false;
      }
    }

    if (this.mode === NavMode.COL) {
      switch (target) {
        case 'FORWARD':
          return this.col < this.xPoints.length - 1;
        case 'BACKWARD':
          return this.col > 0;
        case 'UPWARD':
        case 'DOWNWARD':
          return true;
        default:
          return false;
      }
    } else {
      switch (target) {
        case 'UPWARD':
          return this.row < this.yPoints.length - 1;
        case 'DOWNWARD':
          return this.row > 0;
        case 'FORWARD':
        case 'BACKWARD':
          return true;
        default:
          return false;
      }
    }
  }

  // ── Grid navigation methods ───────────────────────────────────────────

  /**
   * Enters or leaves grid navigation.
   *
   * Entry starts in the cell holding the point the reader is on -- the one
   * they reached in point navigation when they come straight from it, else
   * the one {@link setPointMode} would start on -- so the first arrow moves
   * from where they are, and the point still outlined lies in the cell the
   * cursor is on. Before the reader has entered the data, or when that point
   * lies outside the grid, it starts in the bottom-left cell. Always starting
   * there put the cursor in a cell the reader was not in, unannounced, with
   * their own point still outlined elsewhere.
   *
   * @param enabled - Whether grid navigation is on
   */
  public setGridMode(enabled: boolean): void {
    if (!this.supportsGridMode()) {
      this.isInGridMode = false;
      return;
    }
    if (!enabled && this.isInGridMode && !this.isInitialEntry) {
      this.leaveCell();
    }
    this.isInGridMode = enabled;
    if (enabled) {
      const point = this.cellExitIndex ?? this.pointModeExitIndex ?? this.computeEntryPointIndex();
      const cell = this.gridCellOf(point) ?? (this.isInitialEntry ? this.firstOccupiedCell() : null);
      this.gridRow = cell?.row ?? 0;
      this.gridCol = cell?.col ?? 0;
      this.pointModeExitIndex = null;
      this.cellExitIndex = null;
    }
  }

  /**
   * Puts the row and column cursor on the point {@link gridAnchor} names, so
   * the mode entered next starts from the cell the reader leaves.
   */
  private leaveCell(): void {
    this.standOn(this.gridAnchor());
  }

  /** Puts the row and column cursor on a point, for the mode entered next. */
  private standOn(index: number): void {
    if (index !== this.computeEntryPointIndex()) {
      this.mode = NavMode.COL;
      this.col = this.flatPoints[index].xIndex;
      this.row = 0;
    }
    this.cellExitIndex = index;
  }

  /**
   * The point that stands for the cell the reader is in: the one the row and
   * column cursor is on while the cell holds it, else the cell's leftmost, or
   * for an empty cell the nearest to its middle. Moving between cells leaves
   * the row and column cursor behind.
   *
   * @returns An index into the layer's points
   */
  private gridAnchor(): number {
    const current = this.computeEntryPointIndex();
    const cell = this.gridCells?.[this.gridRow][this.gridCol];
    if (!cell || !this.grid || this.isInitialEntry || cell.indices.includes(current)) {
      return current;
    }
    const lowest = (indices: Iterable<number>, rank: (point: FlatPoint) => number): number => {
      let best = current;
      let bestRank = Number.POSITIVE_INFINITY;
      for (const index of indices) {
        const own = rank(this.flatPoints[index]);
        if (own < bestRank) {
          best = index;
          bestRank = own;
        }
      }
      return best;
    };
    if (cell.indices.length > 0) {
      return lowest(cell.indices, point => point.x);
    }
    const { x, y } = this.grid;
    const middleX = gridPosition(x, gridMiddle(x, cell.xRange));
    const middleY = gridPosition(y, gridMiddle(y, cell.yRange));
    return lowest(this.flatPoints.keys(), point => Math.hypot(
      (gridPosition(x, point.x) - middleX) / gridSpan(x),
      (gridPosition(y, point.y) - middleY) / gridSpan(y),
    ));
  }

  /**
   * The cell of the leftmost point that is in one. The first column's point
   * may not be: a value can be missing, or lie outside the axes' range.
   */
  private firstOccupiedCell(): { row: number; col: number } | null {
    for (const index of this.xPointIndices.flat()) {
      const cell = this.gridCellOf(index);
      if (cell) {
        return cell;
      }
    }
    return null;
  }

  /** Moves the reader to the cell holding a point; a point in none moves nothing. */
  private moveToCellOf(index: number): void {
    const cell = this.gridCellOf(index);
    if (cell) {
      this.gridRow = cell.row;
      this.gridCol = cell.col;
    }
  }

  public startsInGrid(): boolean {
    return startsInGrid(this.layer) && this.supportsGridMode();
  }

  /**
   * Puts the reader in a cell of the grid, silently: the one they were in
   * before the chart was rebuilt.
   *
   * @param cell - The cell, counted from 1 as {@link getGridPosition} counts
   * @param cell.row - Its row, the lowest first
   * @param cell.col - Its column
   */
  public setGridPosition({ row, col }: { row: number; col: number }): void {
    this.gridRow = MathUtil.clamp(row - 1, 0, this.numGridRows - 1);
    this.gridCol = MathUtil.clamp(col - 1, 0, this.numGridCols - 1);
  }

  /**
   * Keeps the reader in the same cell on another view of one cloud, so
   * categories are compared over the same part of the plot.
   *
   * @param from - The layer being left
   */
  public takeGridCell(from: unknown): void {
    if (from instanceof ScatterTrace && from.isInGridMode && this.isInGridMode
      && !from.isInitialEntry && from.gridOwner === this.gridOwner) {
      this.gridRow = from.gridRow;
      this.gridCol = from.gridCol;
    }
  }

  /**
   * Back to where the first arrow key enters: the first column's point, and
   * the cell holding it, which unlike the corner cell is never an empty one.
   */
  public override resetToInitialEntry(): void {
    super.resetToInitialEntry();
    this.mode = NavMode.COL;
    const cell = this.gridCellOf(this.computeEntryPointIndex()) ?? this.firstOccupiedCell();
    this.gridRow = cell?.row ?? 0;
    this.gridCol = cell?.col ?? 0;
    this.pointModeExitIndex = null;
    this.cellExitIndex = null;
    this.clusterHeard = false;
  }

  /**
   * Announces the cell the reader starts in, for the first arrow key they
   * press: as in every other mode, it enters the chart rather than moves.
   *
   * @returns False when they have entered already
   */
  private enterGridInitially(): boolean {
    if (!this.isInitialEntry) {
      return false;
    }
    this.handleInitialEntry();
    this.notifyStateUpdate();
    return true;
  }

  /** The trace that holds the reader's division for the whole cloud. */
  private get gridOwner(): ScatterTrace {
    return this.scaleSource?.gridOwner ?? this;
  }

  private get gridDivision(): GridDivision {
    return this.gridOwner.chosenGrid ?? this.authoredGrid ?? { rows: 0, cols: 0 };
  }

  private get numGridRows(): number {
    return this.gridDivision.rows;
  }

  private get numGridCols(): number {
    return this.gridDivision.cols;
  }

  /**
   * The grid's cells, cut as the reader last asked. Rebuilt when the division
   * has changed since, on this trace or on another view of the same cloud.
   */
  private get gridCells(): GridCell[][] | null {
    const { rows, cols } = this.gridDivision;
    const built = this.builtGrid;
    if (this.buildGrid && (built === null || built.length !== rows || built[0].length !== cols)) {
      this.builtGrid = this.buildGrid({ rows, cols });
      this.gridCounts = null;
    }
    return this.builtGrid;
  }

  public getAuthoredGrid(): GridDivision | null {
    return this.authoredGrid;
  }

  public getChosenGrid(): GridDivision | null {
    return this.gridOwner.chosenGrid;
  }

  /**
   * Cuts the grid into another number of rows and columns. A reader in grid
   * navigation stays where they were: in the new cell that holds the middle
   * of the one they were on.
   *
   * No notifyStateUpdate(), as for {@link setGridMode}: the caller announces.
   *
   * @param division - The rows and columns, or null for the axes' own
   */
  public setGridDivision(division: GridDivision | null): void {
    const from = this.isInGridMode ? this.gridCells?.[this.gridRow][this.gridCol] : undefined;
    this.gridOwner.chosenGrid = division;
    const grid = from && this.gridCells;
    if (grid && this.isInitialEntry) {
      this.resetToInitialEntry();
    } else if (grid && this.grid) {
      const { x, y } = this.grid;
      this.gridRow = Math.max(0, this.findGridBin(gridMiddle(y, from.yRange), grid.map(row => row[0].yRange)));
      this.gridCol = Math.max(0, this.findGridBin(gridMiddle(x, from.xRange), grid[0].map(cell => cell.xRange)));
    }
  }

  /**
   * Notifies the observers of the reader's new place. Whatever they hear
   * now, they are no longer on the point they left point navigation on.
   */
  public override notifyStateUpdate(): void {
    this.pointModeExitIndex = null;
    this.cellExitIndex = null;
    super.notifyStateUpdate();
  }

  /**
   * Notifies the observers of a state built for them, as a layer switch
   * announces the layer it lands on. As {@link notifyStateUpdate}, the
   * reader is then on the point announced.
   *
   * @param state - The state to announce
   */
  public override notifyObserversWithState(state: TraceState): void {
    this.pointModeExitIndex = null;
    this.cellExitIndex = null;
    super.notifyObserversWithState(state);
  }

  /**
   * The grid cell a point was binned into.
   *
   * @param index - The point's index in the layer's `data`
   * @returns The cell's row and column, or null when the point is in none
   */
  private gridCellOf(index: number): { row: number; col: number } | null {
    const grid = this.gridCells ?? [];
    for (let row = 0; row < grid.length; row++) {
      const col = grid[row].findIndex(cell => cell.indices.includes(index));
      if (col !== -1) {
        return { row, col };
      }
    }
    return null;
  }

  public override supportsCompareMode(): boolean {
    return false;
  }

  public override dataModeName(): string {
    return t('rotor.rowColMode');
  }

  public supportsGridMode(): boolean {
    return this.authoredGrid !== null;
  }

  public isGridModeActive(): boolean {
    return this.isInGridMode;
  }

  public getGridDimensions(): { rows: number; cols: number } | null {
    if (!this.supportsGridMode())
      return null;
    return { rows: this.numGridRows, cols: this.numGridCols };
  }

  public getGridPosition(): { row: number; col: number } | null {
    if (!this.supportsGridMode())
      return null;
    // Return 1-indexed position for user display
    return { row: this.gridRow + 1, col: this.gridCol + 1 };
  }

  public moveGridUp(): boolean {
    if (!this.gridCells)
      return false;
    if (this.enterGridInitially())
      return true;
    if (this.gridRow >= this.numGridRows - 1) {
      this.notifyOutOfBounds();
      return false;
    }
    this.gridRow++;
    this.notifyStateUpdate();
    return true;
  }

  public moveGridDown(): boolean {
    if (!this.gridCells)
      return false;
    if (this.enterGridInitially())
      return true;
    if (this.gridRow <= 0) {
      this.notifyOutOfBounds();
      return false;
    }
    this.gridRow--;
    this.notifyStateUpdate();
    return true;
  }

  public moveGridLeft(): boolean {
    if (!this.gridCells)
      return false;
    if (this.enterGridInitially())
      return true;
    if (this.gridCol <= 0) {
      this.notifyOutOfBounds();
      return false;
    }
    this.gridCol--;
    this.notifyStateUpdate();
    return true;
  }

  public moveGridRight(): boolean {
    if (!this.gridCells)
      return false;
    if (this.enterGridInitially())
      return true;
    if (this.gridCol >= this.numGridCols - 1) {
      this.notifyOutOfBounds();
      return false;
    }
    this.gridCol++;
    this.notifyStateUpdate();
    return true;
  }

  // ── Inspecting a row, column or grid cell ─────────────────────────────

  /**
   * A volcano's filter is active even before it lands on its first point.
   *
   * Clusters start from the one the reader is in or nearest to, and leave
   * them at its middle point; see {@link clusterHeard}.
   */
  public override setRotorFilterUnit(key: string | null): void {
    this.filtering = key !== null;
    if (key !== CLUSTER_UNIT) {
      if (this.cluster && this.clusterHeard) {
        this.standOn(this.cluster.center);
      }
      this.clusterIndex = null;
      return;
    }
    if (this.clusters.list.length > 0) {
      const from = this.isInPointMode
        ? this.pointModeIndex
        : this.isInGridMode
          ? this.gridAnchor()
          : this.cellExitIndex ?? this.pointModeExitIndex ?? this.computeEntryPointIndex();
      this.clusterIndex = this.clusterNearest(from);
      this.clusterHeard = false;
      this.clusterHint = true;
    }
  }

  /** Whether Enter can open the current row or column without a grid. */
  public canInspectStack(): boolean {
    if (this.cluster) {
      return !this.isInCellMode();
    }
    return !this.filtering && !this.isInGridMode && !this.isInPointMode && !this.isInIntersectionMode
      && !this.isInCellMode() && this.getIntersectionStackValues().length > 1;
  }

  /** The grid cell keyboard scope also handles a row or column opened with Enter. */
  public isInCellMode(): boolean {
    return this.pointList.length > 0;
  }

  /**
   * Reveal one observation at a time without moving the parent cursor.
   * Rows and columns are already ordered along their varying axis. Sort a
   * copy of a cell's indices so its overview keeps the original data order.
   */
  public enterGridCell(): boolean {
    if (this.isInCellMode()) {
      return false;
    }
    if (this.isInGridMode && this.gridCells) {
      const cell = this.gridCells[this.gridRow][this.gridCol];
      if (cell.indices.length === 0) {
        this.notifyOutOfBounds();
        return false;
      }
      this.pointList = [...cell.indices].sort((a, b) =>
        this.flatPoints[a].x - this.flatPoints[b].x || this.flatPoints[a].y - this.flatPoints[b].y,
      );
      for (const index of this.pointList) {
        const x = this.flatPoints[index].xIndex;
        if (!this.cellPan.has(x)) {
          this.cellPan.set(x, this.cellPan.size);
        }
      }
    } else if (this.cluster) {
      this.pointList = this.cluster.indices;
      this.clusterHeard = true;
    } else if (this.canInspectStack()) {
      this.pointList = this.mode === NavMode.COL
        ? this.xPointIndices[this.col]
        : this.yPointIndices[this.row];
    } else {
      return false;
    }

    // Enter already reads point one. Autoplay and Space must start there.
    this.isInitialEntry = false;
    this.cellPointIndex = 0;
    this.notifyStateUpdate();
    return true;
  }

  /** Leave the list and read the unchanged row, column or cell again. */
  public exitGridCell(): void {
    this.pointList = [];
    this.cellPan.clear();
    this.cellPointIndex = 0;
    this.notifyStateUpdate();
  }

  public moveCellPointLeft(): boolean {
    return this.stepInList(-1);
  }

  public moveCellPointRight(): boolean {
    return this.stepInList(1);
  }

  private stepInList(delta: -1 | 1): boolean {
    if (!this.isInCellMode()) {
      return false;
    }
    if (!this.isMovable(delta === 1 ? 'FORWARD' : 'BACKWARD')) {
      this.notifyOutOfBounds();
      return false;
    }
    this.cellPointIndex += delta;
    this.notifyStateUpdate();
    return true;
  }

  public getCellPointIndex(): number {
    return this.cellPointIndex;
  }

  public getCellPointCount(): number {
    return this.pointList.length;
  }

  /** Keep the original column-shaped accessor, now with just the selected mark. */
  public getCurrentCellPoint(): ScatterXPoint | null {
    if (!this.isInCellMode()) {
      return null;
    }
    const point = this.flatPoints[this.pointList[this.cellPointIndex]];
    return {
      x: point.x,
      y: [point.y],
      z: [point.z],
      label: point.xLabel,
      yLabels: [point.yLabel],
      names: [point.label],
    };
  }

  // ── Cluster navigation ────────────────────────────────────────────────

  /**
   * The clusters the chart declares, or else those its points fall into, found
   * on the first call and kept.
   *
   * Only for a plain scatter plot, as the grid it starts in is: a volcano's
   * points are drawn apart by a threshold, and an axis of names has no
   * distances to find clumps by.
   */
  private get clusters(): ScatterClusters {
    this.foundClusters ??= this.startsInGrid()
      ? scatterClusters(this.flatPoints, this.plotAxes, declaredClusters(this.layer))
      : NO_CLUSTERS;
    return this.foundClusters;
  }

  /**
   * The axes the clusters are seen on: the whole plot's on one group's layer.
   * A logarithmic one leaves out the points it cannot draw, as the grid does.
   */
  private get plotAxes(): PlotAxes {
    const { minX, maxX, minY, maxY } = this.scaleSource ?? this;
    const { x, y } = this.grid ?? {};
    return {
      x: x?.log ? x : { min: minX, max: maxX, step: maxX - minX },
      y: y?.log ? y : { min: minY, max: maxY, step: maxY - minY },
    };
  }

  /** The cluster the reader is on, or undefined outside cluster navigation. */
  private get cluster(): ScatterCluster | undefined {
    return this.clusterIndex === null ? undefined : this.clusters.list[this.clusterIndex];
  }

  /** Whether the group the reader is on is a row, which sounds and reads x. */
  private get walksRows(): boolean {
    return this.mode === NavMode.ROW && !this.isInGridMode && !this.cluster;
  }

  /**
   * Offers the clusters where there are some, and says how many, so that the
   * reader knows how far there is to go before they start.
   *
   * @returns The cluster unit alongside whatever else is offered
   */
  public override getRotorFilterUnits(): readonly RotorFilterUnit[] {
    const inherited = super.getRotorFilterUnits();
    const count = this.clusters.list.length;
    if (count === 0) {
      return inherited;
    }
    const noun = t('model.rotorNounCluster');
    return [...inherited, {
      key: CLUSTER_UNIT,
      label: t('model.rotorUnitScatterClusters', { count }),
      noun,
      vertical: {
        up: t('rotor.noneFoundVerticalTerse', { noun, direction: t('rotor.directionAbove') }),
        down: t('rotor.noneFoundVerticalTerse', { noun, direction: t('rotor.directionBelow') }),
      },
    }];
  }

  /**
   * Moves to the next cluster in a direction. Left and right walk all of them
   * by where their middles are across the plot, and up and down all of them
   * by how high they are, so none is out of reach of either pair of keys.
   *
   * @param key - The active rotor unit
   * @param direction - The arrow pressed
   * @returns True when the reader is on a cluster to be read
   */
  public override moveToRotorFilter(
    key: string,
    direction: 'left' | 'right' | 'up' | 'down',
  ): boolean {
    if (key !== CLUSTER_UNIT) {
      return super.moveToRotorFilter(key, direction);
    }
    const toward = { left: 'BACKWARD', right: 'FORWARD', up: 'UPWARD', down: 'DOWNWARD' } as const;
    if (this.stepCluster(toward[direction])) {
      return true;
    }
    this.notifyRotorBounds();
    return false;
  }

  /** The first press after turning to the clusters reads the one they are at. */
  private stepCluster(direction: MovableDirection): boolean {
    const target = this.clusterHeard ? this.clusterToward(direction) : this.clusterIndex ?? undefined;
    return target !== undefined && this.readCluster(target);
  }

  private clusterToward(direction: MovableDirection): number | undefined {
    if (this.clusterIndex === null) {
      return undefined;
    }
    const { list, upward } = this.clusters;
    const step = direction === 'FORWARD' || direction === 'UPWARD' ? 1 : -1;
    if (direction === 'UPWARD' || direction === 'DOWNWARD') {
      return upward[upward.indexOf(this.clusterIndex) + step];
    }
    const next = this.clusterIndex + step;
    return next in list ? next : undefined;
  }

  private readCluster(index: number): boolean {
    this.clusterHint = !this.clusterHeard;
    this.clusterIndex = index;
    this.clusterHeard = true;
    this.isInitialEntry = false;
    this.notifyStateUpdate();
    return true;
  }

  private refuseMove(): false {
    this.notifyOutOfBounds();
    return false;
  }

  /** The cluster a point is in, or else the one whose middle is nearest it. */
  private clusterNearest(index: number): number {
    const { list, ofPoint } = this.clusters;
    const own = ofPoint.get(index);
    if (own !== undefined) {
      return own;
    }
    const axes = this.plotAxes;
    const from = placeOnPlot(this.flatPoints[index], axes);
    const distances = list.map(({ center }) => {
      const to = placeOnPlot(this.flatPoints[center], axes);
      return Math.hypot(to.x - from.x, to.y - from.y);
    });
    return Math.max(0, distances.indexOf(Math.min(...distances)));
  }

  /** The cluster with the most points in a grid cell, or null with none there. */
  private clusterInCell(row: number, col: number): number | null {
    const { list, ofPoint } = this.clusters;
    const inCell = this.gridCells?.[row]?.[col]?.indices ?? [];
    const counts = list.map((_, at) => inCell.filter(index => ofPoint.get(index) === at).length);
    const most = Math.max(0, ...counts);
    return most === 0 ? null : counts.indexOf(most);
  }

  /** The points a cluster sounds, left to right, spread evenly over a large one. */
  private clusterNotes({ indices }: ScatterCluster): readonly number[] {
    const every = indices.length / CLUSTER_NOTES;
    return every <= 1
      ? indices
      : Array.from({ length: CLUSTER_NOTES }, (_, note) => indices[Math.floor(note * every)]);
  }

  private clusterPanning({ center }: ScatterCluster): AudioState['panning'] {
    const { x, y } = this.flatPoints[center];
    return { x: this.xIndexOf(x), y: Math.max(0, this.yIndexOf(y)), rows: this.yValues.length, cols: this.xValues.length };
  }

  /** The grid with only this cluster's points in it: its shape and its place. */
  private clusterBraille({ indices, center }: ScatterCluster): BrailleState {
    const cells = this.gridCells;
    if (!cells) {
      return this.brailleOutsideGrid;
    }
    const own = new Set(indices);
    const values = cells.map(row => row.map(cell => cell.indices.filter(index => own.has(index)).length));
    const at = this.gridCellOf(center);
    return {
      empty: false,
      id: this.id,
      values,
      min: 0,
      max: this.countGridPoints(cells).max,
      row: at?.row ?? 0,
      col: at?.col ?? 0,
    };
  }

  private clusterText(cluster: ScatterCluster): TextState {
    const category = this.clusterCategory(cluster);
    return {
      main: { label: this.xAxis, value: '' },
      cross: { label: this.yAxis, value: '' },
      range: cluster.xRange,
      crossRange: cluster.yRange,
      cluster: {
        ...(cluster.name === undefined ? {} : { name: clusterTitle(cluster.name) }),
        index: (this.clusterIndex ?? 0) + 1,
        total: this.clusters.list.length,
        size: cluster.indices.length,
        where: t(cluster.where),
        hint: this.clusterHint,
      },
      ...(category ? { asides: [category] } : {}),
    };
  }

  /**
   * Which group of the legend a cluster is made of, where the points have
   * groups: the question a cloud coloured by group is drawn to answer.
   */
  private clusterCategory({ name, indices }: ScatterCluster): TextAside | null {
    const { categories } = this;
    // On one group's own layer they are all of that group, and a cluster the
    // legend declares has said its group as its name.
    if (!categories || new Set(categories).size < 2 || categories[indices[0]] === name) {
      return null;
    }
    const counts = new Map<string, number>();
    for (const index of indices) {
      counts.set(categories[index], (counts.get(categories[index]) ?? 0) + 1);
    }
    const ranked = [...counts].sort((a, b) => b[1] - a[1]);
    const [category, count] = ranked[0];
    const total = indices.length;
    const label = this.view?.label ?? t('model.nounGroup');
    if (count === total) {
      return { label, value: category };
    }
    if (count >= total * MOSTLY) {
      return { label, value: t('model.clusterMostly', { category, count, total }) };
    }
    const names = ranked.slice(0, SCATTER_INLINE_POINTS)
      .map(([name, size]) => t('model.clusterWithSize', { name, count: size }))
      .join(listSeparator());
    const more = ranked.length - SCATTER_INLINE_POINTS;
    return { label, value: more > 0 ? t('model.listedAndMore', { names, count: more }) : names };
  }

  private clusterStats(): DescriptionStat[] {
    const { list } = this.clusters;
    if (list.length === 0) {
      return [];
    }
    const outside = this.flatPoints.length - list.reduce((sum, { indices }) => sum + indices.length, 0);
    return [
      {
        label: t('model.statScatterClusters'),
        value: list
          .map(({ name, where, indices }, at) => t('model.clusterItem', { index: name === undefined ? at + 1 : clusterTitle(name), where: t(where), count: indices.length }))
          .join('; '),
      },
      ...(outside > 0 ? [{ label: t('model.statOutsideClusters'), value: outside }] : []),
    ];
  }

  // ── Intersection navigation (INTERSECTION_MODE) ───────────────────────

  /**
   * Mirrors LineTrace's intersection rule: the mode is offered only when
   * navigating across the data is meaningful. For scatter, that means a
   * stack exists on either axis — either an x with multiple ys (column
   * stack) or a y with multiple xs (row stack). Either base mode (COL / ROW)
   * can enter the rotor and cycle through its corresponding stack, so the
   * capability check is the OR of both.
   */
  public override supportsIntersectionMode(): boolean {
    return this.hasIntersectableStack;
  }

  /**
   * Called by the rotor service when entering / leaving INTERSECTION_MODE.
   * Preserve the active NavMode: entering from COL cycles through the
   * y-stack at the current x; entering from ROW cycles through the x-stack
   * at the current y. Force-switching modes here would silently re-anchor
   * the user on a different point set — the bug fixed by this commit.
   *
   * No notifyStateUpdate(): mirrors {@link setPointMode} and
   * {@link setGridMode}; the rotor announces the mode name and the next
   * arrow press emits the focused state.
   */
  public override setIntersectionMode(enabled: boolean): void {
    if (enabled === this.isInIntersectionMode) {
      return;
    }
    this.isInIntersectionMode = enabled;
    if (enabled) {
      this.intersectionStackIndex = 0;
      // See setPointMode: entering the mode anchors the cursor on a real
      // point, so the ROW_COL initial-entry handshake is spent. Assigning the
      // flag directly rather than calling handleInitialEntry() matters here —
      // that would reset row/col/mode and re-anchor the stack this mode walks.
      this.isInitialEntry = false;
    }
  }

  /**
   * Why `[`, `]` and `G` have nothing to go to in grid and intersecting point
   * navigation: the one moves between cells rather than points, and the other
   * only among the points at the same x or y, so neither has a point of the
   * whole plot to go to.
   *
   * @returns The reason in those two modes, null in the others
   */
  public override noExtremaReason(): string | null {
    if (this.isInGridMode) {
      return t('model.noExtremaGridCells');
    }
    if (this.cluster) {
      return t('model.noExtremaClusters');
    }
    if (this.isInIntersectionMode) {
      return t('model.noExtremaIntersectionStack');
    }
    return null;
  }

  /**
   * Walks one step forward through the current stack — y values at the
   * current x in COL mode, x values at the current y in ROW mode. Returns
   * false at the top of the stack so the rotor can announce the boundary;
   * no chime (consistent with LineTrace's intersection bounds).
   */
  public override moveToNextIntersection(): boolean {
    return this.stepIntersection(+1);
  }

  /**
   * Walks one step backward through the current stack.
   */
  public override moveToPrevIntersection(): boolean {
    return this.stepIntersection(-1);
  }

  /**
   * Single-direction step for intersection mode. Resolves the current stack
   * based on NavMode, then walks it. Clamps the index first so an externally
   * changed col/row doesn't read out of bounds.
   */
  private stepIntersection(delta: -1 | 1): boolean {
    if (!this.isInIntersectionMode) {
      return false;
    }
    const stack = this.getIntersectionStackValues();
    if (stack.length === 0) {
      return false;
    }
    if (this.intersectionStackIndex >= stack.length) {
      this.intersectionStackIndex = stack.length - 1;
    }
    const next = this.intersectionStackIndex + delta;
    if (next < 0 || next >= stack.length) {
      return false;
    }
    this.intersectionStackIndex = next;
    this.notifyStateUpdate();
    return true;
  }

  /**
   * Returns the raw numeric stack the intersection rotor is currently
   * walking. COL mode: y values at the current x. ROW mode: x values at the
   * current y. Empty array when the anchor index is out of range — callers
   * treat that as a bound condition.
   */
  private getIntersectionStackValues(): number[] {
    if (this.mode === NavMode.COL) {
      return this.xPoints[this.col]?.y ?? [];
    }
    return this.yPoints[this.row]?.x ?? [];
  }

  /**
   * The z values of the stack the intersection cursor is walking, index-aligned
   * with {@link getIntersectionStackValues}.
   *
   * @returns One z per point in the current stack; empty when the trace has no z
   */
  private getIntersectionStackZ(): number[] {
    if (this.mode === NavMode.COL) {
      return this.xPoints[this.col]?.z ?? [];
    }
    return this.yPoints[this.row]?.z ?? [];
  }

  /**
   * The category names of the stack the intersection cursor is walking,
   * index-aligned with {@link getIntersectionStackValues}.
   *
   * The stack holds the *cross* axis' values — a column's y in COL mode, a
   * row's x in ROW mode — so the names come from the matching label array.
   *
   * @returns One name per point in the current stack, `undefined` where the
   *   axis is continuous; empty when the cursor is out of bounds
   */
  private getIntersectionStackLabels(): (string | undefined)[] {
    if (this.mode === NavMode.COL) {
      return this.xPoints[this.col]?.yLabels ?? [];
    }
    return this.yPoints[this.row]?.xLabels ?? [];
  }

  /**
   * What each point of the stack *is*, index-aligned with the stack.
   *
   * The same array in both modes -- a point's name does not depend on which
   * axis the cursor came in on, unlike the *category* names, which are the
   * other axis' by construction.
   *
   * @returns One name per stacked point, `undefined` where it has none
   */
  private getIntersectionStackNames(): (string | undefined)[] {
    if (this.mode === NavMode.COL) {
      return this.xPoints[this.col]?.names ?? [];
    }
    return this.yPoints[this.row]?.names ?? [];
  }

  // ── Point navigation (POINT_MODE) ─────────────────────────────────────

  public override supportsPointMode(): boolean {
    return this.flatPoints.length > 0;
  }

  /**
   * Enters or exits point-by-point navigation mode.
   *
   * On entry, the current point is seeded from whatever ROW_COL position the
   * user was on so they keep their place in the data. When the previous mode
   * highlighted a group of points (e.g. a column of points sharing an x in
   * COL mode), we pick the first point in reading order from that group —
   * highest y for COL mode, lowest x for ROW mode.
   *
   * On exit, no state needs to be unwound; the existing row/col indices are
   * untouched while in point mode, so ROW_COL navigation resumes where it
   * left off. The point the reader was on is kept until they hear another,
   * so grid navigation entered next starts in its cell (see
   * {@link setGridMode}).
   */
  public setPointMode(enabled: boolean): void {
    if (enabled === this.isInPointMode) {
      return;
    }
    this.isInPointMode = enabled;
    if (enabled) {
      this.pointModeIndex = this.cellExitIndex ?? this.computeEntryPointIndex();
      // Seeding the cursor IS the entry into the data, so consume the
      // initial-entry handshake here. Leaving it armed makes moveOnce swallow
      // autoplay's first tick — it takes the initial-entry branch, notifies
      // without moving, and replays the point the user is already standing on.
      this.isInitialEntry = false;
    } else {
      this.pointModeExitIndex = this.pointModeIndex;
      this.cellExitIndex = null;
    }
  }

  public movePointLeft(): boolean {
    return this.stepPoint(this.readingPos, this.readingOrder, -1);
  }

  public movePointRight(): boolean {
    return this.stepPoint(this.readingPos, this.readingOrder, +1);
  }

  public movePointUp(): boolean {
    // columnOrder is sorted (x asc, y desc), so y-increasing within an
    // x-column means stepping backward in that order.
    return this.stepPoint(this.columnPos, this.columnOrder, -1);
  }

  public movePointDown(): boolean {
    return this.stepPoint(this.columnPos, this.columnOrder, +1);
  }

  /**
   * Walks one step in a sort order. Out-of-bounds notifies and returns false
   * without moving the index.
   */
  private stepPoint(positions: number[], order: number[], delta: -1 | 1): boolean {
    if (!this.isInPointMode || this.flatPoints.length === 0) {
      return false;
    }
    const pos = positions[this.pointModeIndex];
    const next = pos + delta;
    if (next < 0 || next >= order.length) {
      this.notifyOutOfBounds();
      return false;
    }
    this.pointModeIndex = order[next];
    this.notifyStateUpdate();
    return true;
  }

  /**
   * Whether {@link stepPoint} would find a next point in this order.
   *
   * Shares its bounds test so autoplay's `isMovable` gate cannot drift from
   * the movement it gates.
   *
   * @param positions - Inverse lookup from flat index to sort position
   * @param order - The sort order being walked
   * @param delta - Step direction within that order
   * @returns True when a next point exists
   */
  private canStepPoint(positions: number[], order: number[], delta: -1 | 1): boolean {
    if (!this.isInPointMode || this.flatPoints.length === 0) {
      return false;
    }
    const next = positions[this.pointModeIndex] + delta;
    return next >= 0 && next < order.length;
  }

  /**
   * Picks the seed flat-point index for entering POINT_MODE based on the
   * current ROW_COL selection. The previous mode may have highlighted several
   * points at once (a whole x-column in COL mode, a whole y-row in ROW mode);
   * we pick the first of that group in reading order so the user starts at a
   * predictable corner of the highlighted region.
   */
  private computeEntryPointIndex(): number {
    let targetX: number;
    let targetY: number;
    if (this.mode === NavMode.COL) {
      // COL mode highlights every point at xPoints[col].x; first in reading
      // order at fixed x is the one with the highest y. xPoints[col].y is
      // sorted ascending in the constructor, so the last entry is the max.
      const group = this.xPoints[this.col];
      if (!group || group.y.length === 0) {
        return 0;
      }
      targetX = group.x;
      targetY = group.y[group.y.length - 1];
    } else {
      // ROW mode highlights every point at yPoints[row].y; first in reading
      // order at fixed y is the one with the lowest x. yPoints[row].x is
      // sorted ascending, so the first entry is the min.
      const group = this.yPoints[this.row];
      if (!group || group.x.length === 0) {
        return 0;
      }
      targetX = group.x[0];
      targetY = group.y;
    }
    // Exact equality is safe here, and deliberately so: both sides are the same
    // original data values copied into two groupings, never the result of any
    // arithmetic, so they are bit-for-bit identical. A tolerance would be the
    // riskier choice — it could match a neighbouring point at a nearby x.
    const idx = this.flatPoints.findIndex(p => p.x === targetX && p.y === targetY);
    return idx === -1 ? 0 : idx;
  }

  // ── Grid construction helpers ─────────────────────────────────────────

  /**
   * Finds which bin index a value belongs to.
   * Uses half-open intervals [min, max) except the last bin which is [min, max].
   */
  private findGridBin(
    value: number,
    bins: { min: number; max: number }[],
  ): number {
    for (let i = 0; i < bins.length; i++) {
      if (i === bins.length - 1) {
        if (value >= bins[i].min && value <= bins[i].max)
          return i;
      } else {
        if (value >= bins[i].min && value < bins[i].max)
          return i;
      }
    }
    return -1;
  }

  /**
   * Builds the 2D grid of cells and bins data points into them.
   * Also maps SVG elements to grid cells by data point index correspondence.
   * @param data - The original (unsorted) scatter point data array
   * @param xSteps - X-axis bin boundaries
   * @param ySteps - Y-axis bin boundaries
   * @param svgClones - Pre-selected SVG element clones (index-matched to data array)
   */
  private buildGridCells(
    data: ScatterPoint[],
    xSteps: { min: number; max: number }[],
    ySteps: { min: number; max: number }[],
    svgClones: SVGElement[],
  ): GridCell[][] {
    // Initialize empty grid: gridCells[row][col]
    // Row 0 = lowest Y range, row N = highest Y range
    const grid: GridCell[][] = [];
    for (let r = 0; r < ySteps.length; r++) {
      grid[r] = [];
      for (let c = 0; c < xSteps.length; c++) {
        grid[r][c] = {
          points: [],
          yValues: [],
          xValues: [],
          zValues: [],
          svgElements: [],
          indices: [],
          xRange: xSteps[c],
          yRange: ySteps[r],
        };
      }
    }

    const hasElements = svgClones.length === data.length;

    // Bin each data point into the appropriate cell
    for (let i = 0; i < data.length; i++) {
      const point = data[i];
      const colIdx = this.findGridBin(point.x, xSteps);
      const rowIdx = this.findGridBin(point.y, ySteps);
      if (rowIdx !== -1 && colIdx !== -1) {
        grid[rowIdx][colIdx].points.push(point);
        grid[rowIdx][colIdx].yValues.push(point.y);
        grid[rowIdx][colIdx].xValues.push(point.x);
        grid[rowIdx][colIdx].zValues.push(typeof point.z === 'number' ? point.z : Number.NaN);
        // Not guarded by hasElements: the identity of a binned point does not
        // depend on the binder having drawn something we could select.
        grid[rowIdx][colIdx].indices.push(i);
        if (hasElements) {
          grid[rowIdx][colIdx].svgElements.push(svgClones[i]);
        }
      }
    }

    return grid;
  }

  // ── Existing private methods ──────────────────────────────────────────

  /**
   * Groups pre-selected SVG elements by their X and Y coordinates.
   *
   * Used only for marks that do not pair with the points one to one, where
   * nothing says which mark is which point. The rows are ordered largest `y`
   * first, which is lowest on the page only where y grows downward.
   * @param elements - Array of SVG element clones (already selected from the DOM)
   * @returns Tuple of SVG element arrays grouped by X and Y, or null arrays if empty
   */
  private groupSvgElements(
    elements: SVGElement[],
  ): [SVGElement[][], SVGElement[][]] | [null, null] {
    if (elements.length === 0) {
      return [null, null];
    }

    const xGroups = new Map<number, SVGElement[]>();
    const yGroups = new Map<number, SVGElement[]>();
    elements.forEach((element) => {
      let x = Number.parseFloat(element.getAttribute('x') || '');
      let y = Number.parseFloat(element.getAttribute('y') || '');

      // SVG circles use cx/cy instead of x/y (Google Charts uses circles)
      if (Number.isNaN(x) || Number.isNaN(y)) {
        const cx = element.getAttribute('cx');
        const cy = element.getAttribute('cy');
        if (cx && cy) {
          x = Number.parseFloat(cx);
          y = Number.parseFloat(cy);
          // A circle can be drawn at the origin and moved into place, as MUI
          // X Charts draws every marker: `cx="0" cy="0"
          // transform="translate(65, 255)"`. Reading `cx`/`cy` alone put the
          // whole scatter at (0, 0) -- one column holding every marker, and
          // no marker for any other point. The translate is part of where
          // the circle is drawn, so it is added; a circle without one is
          // read as before.
          const offset = ScatterTrace.translateOffset(element);
          x += offset.x;
          y += offset.y;
        }
      }

      // Plotly uses transform="translate(x, y)" instead of x/y attributes
      if (Number.isNaN(x) || Number.isNaN(y)) {
        const transform = element.getAttribute('transform');
        if (transform) {
          const match = transform.match(
            /translate\s*\(\s*([\d.eE+-]+)[\s,]+([\d.eE+-]+)/,
          );
          if (match) {
            x = Number.parseFloat(match[1]);
            y = Number.parseFloat(match[2]);
          }
        }
      }

      // ECharts scales its symbols into place rather than moving them:
      // `matrix(s, 0, 0, s, e, f)`, where the symbol's own path is a unit
      // shape about the origin, so the mark's centre is `(e, f)` -- the last
      // two numbers, which is what a matrix translates by whatever the other
      // four are. Read before the `d` fallback below and not after, because
      // ECharts writes both: every symbol's `d` begins `M1 0`, so the
      // fallback would answer the same coordinate for every point on the
      // chart and group the whole scatter into one column.
      if (Number.isNaN(x) || Number.isNaN(y)) {
        const transform = element.getAttribute('transform');
        if (transform) {
          const match = transform.match(
            /matrix\s*\(\s*(?:[\d.eE+-]+[\s,]+){4}([\d.eE+-]+)[\s,]+([\d.eE+-]+)/,
          );
          if (match) {
            x = Number.parseFloat(match[1]);
            y = Number.parseFloat(match[2]);
          }
        }
      }

      // A marker drawn as an inline `<path>` -- Highcharts' symbols, and
      // matplotlib's whenever the markers vary from point to point -- carries
      // its position only in `d`, and is centred on the box that spans it.
      // The first `M x y` is not the centre: it is wherever the shape's
      // outline starts, the bottom of a matplotlib circle and a corner of its
      // `X`, so two shapes at the same x fell into different columns.
      if (Number.isNaN(x) || Number.isNaN(y)) {
        const centre = ScatterTrace.pathCentre(element);
        if (centre !== null) {
          x = centre.x;
          y = centre.y;
        }
      }

      if (!Number.isNaN(x)) {
        if (!xGroups.has(x))
          xGroups.set(x, []);
        xGroups.get(x)!.push(element);
      }

      if (!Number.isNaN(y)) {
        if (!yGroups.has(y))
          yGroups.set(y, []);
        yGroups.get(y)!.push(element);
      }
    });

    const sortedXElements = Array.from(xGroups.entries())
      .sort(([x1], [x2]) => x1 - x2)
      .map(([_, elements]) => elements);
    const sortedYElements = Array.from(yGroups.entries())
      .sort(([y1], [y2]) => y2 - y1)
      .map(([_, elements]) => elements);

    return [sortedXElements, sortedYElements];
  }

  /**
   * How far an element's own `transform` moves it, when that transform is a
   * `translate`; nothing otherwise.
   *
   * Only a leading `translate` is read. A scale or rotation would move the
   * element by an amount that depends on its coordinates, which no producer
   * has been seen to draw a scatter marker with.
   *
   * @param element - A scatter marker
   * @returns The translation, `{ x: 0, y: 0 }` when there is none
   */
  private static translateOffset(element: SVGElement): { x: number; y: number } {
    const match = (element.getAttribute('transform') ?? '').match(
      /^\s*translate\s*\(\s*([\d.eE+-]+)(?:[\s,]+([\d.eE+-]+))?\s*\)/,
    );
    if (!match)
      return { x: 0, y: 0 };
    const x = Number.parseFloat(match[1]);
    // `translate(tx)` leaves y where it is.
    const y = match[2] === undefined ? 0 : Number.parseFloat(match[2]);
    return { x: Number.isFinite(x) ? x : 0, y: Number.isFinite(y) ? y : 0 };
  }

  /**
   * The centre of the box a path-drawn marker spans, or null for an element
   * that draws no path.
   *
   * The browser's `getBBox()` when it has one to give; otherwise -- jsdom, or
   * an element not laid out, which answers an empty box -- the box of the
   * vertices `d` lists. Both are in the path's own user space, the space its
   * `d` is written in.
   *
   * @param element - A scatter marker with no x/y, cx/cy or transform
   * @returns The centre, or null when the element has no usable `d`
   */
  private static pathCentre(element: SVGElement): { x: number; y: number } | null {
    const d = element.getAttribute('d');
    if (!d) {
      return null;
    }

    const graphics = element as SVGGraphicsElement;
    if (typeof graphics.getBBox === 'function') {
      try {
        const box = graphics.getBBox();
        if (box.width > 0 || box.height > 0) {
          return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        }
      } catch {
        // Firefox throws for an element that is not rendered; read `d`.
      }
    }

    const vertices = Svg.pathVertices(d);
    if (vertices.length === 0) {
      return null;
    }
    const xs = vertices.map(v => v.x);
    const ys = vertices.map(v => v.y);
    return {
      x: (Math.min(...xs) + Math.max(...xs)) / 2,
      y: (Math.min(...ys) + Math.max(...ys)) / 2,
    };
  }

  /**
   * Converts SVG elements to center coordinates for proximity-based navigation.
   * @returns Array of center points with coordinates and indices, or null if unavailable
   */
  protected mapSvgElementsToCenters():
    | { x: number; y: number; row: number; col: number; element: SVGElement }[]
    | null {
    const svgElements: (SVGElement | SVGElement[])[][] | null = this.highlightXValues;

    if (!svgElements) {
      return null;
    }

    const centers: {
      x: number;
      y: number;
      row: number;
      col: number;
      element: SVGElement;
    }[] = [];
    for (let row = 0; row < svgElements.length; row++) {
      for (let col = 0; col < svgElements[row].length; col++) {
        const element = svgElements[row][col];
        const targetElement = Array.isArray(element) ? element[0] : element;
        if (targetElement) {
          const bbox = targetElement.getBoundingClientRect();
          centers.push({
            x: bbox.x + bbox.width / 2,
            y: bbox.y + bbox.height / 2,
            row,
            col,
            element: targetElement,
          });
        }
      }
    }

    return centers;
  }

  /**
   * Finds the nearest scatter point to the given screen coordinates.
   * @param _x - The x-coordinate in screen space
   * @param _y - The y-coordinate in screen space
   * @returns The nearest point with its element and indices, or null if unavailable
   */
  public findNearestPoint(
    _x: number,
    _y: number,
  ): NearestPoint | null {
    // Rebuild stale centers lazily: scroll/resize invalidated the cached
    // viewport coordinates (see stopViewportWatch).
    if (this.highlightCentersDirty) {
      this.highlightCenters = this.mapSvgElementsToCenters();
      this.highlightCentersDirty = false;
    }

    // loop through highlightCenters to find nearest point
    if (!this.highlightCenters) {
      return null;
    }

    let nearestDistance = Infinity;
    let nearestIndex = -1;

    for (let i = 0; i < this.highlightCenters.length; i++) {
      const center = this.highlightCenters[i];
      const distance = Math.hypot(center.x - _x, center.y - _y);
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearestIndex = i;
      }
    }

    if (nearestIndex === -1) {
      return null;
    }

    return {
      element: this.highlightCenters[nearestIndex].element,
      row: this.highlightCenters[nearestIndex].row,
      col: this.highlightCenters[nearestIndex].col,
      centerX: this.highlightCenters[nearestIndex].x,
      centerY: this.highlightCenters[nearestIndex].y,
    };
  }

  /**
   * Switches scatter into column-navigation mode only when committing the
   * hovered point. Off-curve guidance probes intentionally skip the mode
   * change: `moveToPointAndGetPointerGuidance` fires on every pointermove,
   * and an unconditional reset would silently erase a `ROW` mode the user
   * set via keyboard while exploring nearby.
   */
  /**
   * Reads state at an explicit cursor, with the trace-local navigation modes
   * suspended for the duration.
   *
   * `getStateAt` moves row/col and reads the state getters, but point,
   * intersection and grid mode short-circuit those getters onto their own
   * cursor — so a live-appended point would be announced as whichever point
   * or cell the user happens to be focused on. Suspending the flags makes the
   * read positional again, which is what every caller of this method asks for.
   *
   * @param row - Row index to read at
   * @param col - Column index to read at
   * @returns The trace state at that position
   */
  public override getStateAt(row: number, col: number): TraceState {
    const wasInPointMode = this.isInPointMode;
    const wasInIntersectionMode = this.isInIntersectionMode;
    const wasInGridMode = this.isInGridMode;
    const pointList = this.pointList;
    const clusterIndex = this.clusterIndex;
    this.clusterIndex = null;
    this.isInPointMode = false;
    this.isInIntersectionMode = false;
    this.isInGridMode = false;
    this.pointList = [];
    try {
      return super.getStateAt(row, col);
    } finally {
      this.isInPointMode = wasInPointMode;
      this.isInIntersectionMode = wasInIntersectionMode;
      this.isInGridMode = wasInGridMode;
      this.pointList = pointList;
      this.clusterIndex = clusterIndex;
    }
  }

  protected override moveToNearest(
    _x: number,
    _y: number,
    nearest: NearestPoint,
    onCurve: boolean,
  ): void {
    if (!onCurve) {
      return;
    }
    // Point and intersection mode own the cursor. Re-anchoring the base
    // row/col from a hover would swap the stack — or NavMode — out from under
    // the user while the state getters keep reading the mode's own index, so a
    // mouse twitch would re-announce an unchanged point against changed data.
    if (this.isInPointMode || this.isInIntersectionMode || this.isInCellMode()) {
      return;
    }
    if (this.cluster) {
      // Quiet between the clusters, and while the pointer stays within one.
      const index = this.xPointIndices[nearest.row]?.[nearest.col];
      const hovered = this.clusters.ofPoint.get(index);
      if (hovered !== undefined && (hovered !== this.clusterIndex || !this.clusterHeard)) {
        this.readCluster(hovered);
      }
      return;
    }
    if (this.isInGridMode) {
      // To the hovered point's cell, not its column's: a column can run
      // through several. Quiet while the pointer stays within one.
      const index = this.xPointIndices[nearest.row]?.[nearest.col];
      const cell = index === undefined ? null : this.gridCellOf(index);
      if (cell && (this.isInitialEntry || cell.row !== this.gridRow || cell.col !== this.gridCol)) {
        this.isInitialEntry = false;
        this.gridRow = cell.row;
        this.gridCol = cell.col;
        this.notifyStateUpdate();
      }
      return;
    }
    this.mode = NavMode.COL;
    // highlightCenters stores the x-group index in `row`; feed it as the
    // column argument so moveToIndex (COL mode: col = x index) lands on the
    // hovered x position. Calling moveToIndex directly rather than delegating
    // to super avoids the base early-return guard, which compares against the
    // wrong fields for scatter's (mode, row, col) coordinate system.
    this.moveToIndex(0, nearest.row);
  }

  /**
   * The range of the y values, which `]` and `[` rank the points by. The
   * layer's {@link values} hold its x values beside them, and reading them
   * moves the cursor's row back into bounds.
   *
   * @returns The y range, never negative
   */
  public override get valueSpan(): number {
    const ys = this.yValues.filter(y => Number.isFinite(y));
    return ys.length > 1 ? MathUtil.safeMax(ys) - MathUtil.safeMin(ys) : 0;
  }

  /**
   * The highest and the lowest points, for `]`, `[` and the Go To dialog:
   * the largest and the smallest y, what the pitch plays.
   *
   * Walking columns and rows, each is the row of points at that y, where
   * Control + Up and Control + Down go from a column; one row holds every
   * point at its y, so it is one target, unless another row's y is within a
   * billionth of the plot's y range of it, which is the same extreme. In
   * point navigation each is a point, and every point holding the extreme
   * is offered in reading order, so a tie is walked. Grid and intersection
   * navigation offer none: their cursors are a cell and a stack of points
   * rather than a point.
   *
   * @returns The targets, or none in grid or intersection navigation or for
   *   a plot with no measured y
   */
  public override getExtremaTargets(): ExtremaTarget[] {
    if (this.isInGridMode || this.isInIntersectionMode || this.cluster) {
      return [];
    }
    if (this.isInPointMode) {
      return this.pointExtremaTargets();
    }
    // Measured rows only: the rows keep a point with no y, and a target at
    // it is one the service drops, which turned ] away on a plot whose
    // highest measured row was there to go to.
    const measured = this.yPoints
      .map((row, index) => ({ y: row.y, index }))
      .filter(({ y }) => Number.isFinite(y));
    if (measured.length === 0) {
      return [];
    }
    const span = this.valueSpan;
    const ys = measured.map(({ y }) => y);
    const rowsAt = (extreme: number): number[] => measured
      .filter(({ y }) => MathUtil.nearlyEqualInRange(y, extreme, span))
      .map(({ index }) => index);
    const rowTarget = (row: number, type: 'max' | 'min'): ExtremaTarget => ({
      ...extremumAt(
        t(type === 'max' ? 'model.extremaMaxPoint' : 'model.extremaMinPoint'),
        this.rowWhere(this.yPoints[row]),
      ),
      value: this.yPoints[row].y,
      pointIndex: row,
      segment: 'row',
      type,
      groupIndex: row,
      categoryIndex: 0,
      navigationType: 'group',
    });
    return [
      ...rowsAt(MathUtil.safeMax(ys)).map(row => rowTarget(row, 'max')),
      ...rowsAt(MathUtil.safeMin(ys)).map(row => rowTarget(row, 'min')),
    ];
  }

  /**
   * The points holding the largest and the smallest y, in reading order.
   *
   * @returns One target per point, or none for a plot with no measured y
   */
  private pointExtremaTargets(): ExtremaTarget[] {
    const measured = this.readingOrder.filter(index => Number.isFinite(this.flatPoints[index].y));
    if (measured.length === 0) {
      return [];
    }
    const ys = measured.map(index => this.flatPoints[index].y);
    const span = this.valueSpan;
    const at = (extreme: number, type: 'max' | 'min'): ExtremaTarget[] => measured
      .filter(index => MathUtil.nearlyEqualInRange(this.flatPoints[index].y, extreme, span))
      .map((index) => {
        const point = this.flatPoints[index];
        return {
          // The raw x where no name stands in for it, and it again as
          // `xValue`, so the Go To dialog writes it with the x axis's format,
          // as the landing announces it. A name is written as it is.
          ...extremumAt(
            t(type === 'max' ? 'model.extremaMaxPoint' : 'model.extremaMinPoint'),
            point.label ?? point.xLabel ?? point.x,
          ),
          value: point.y,
          pointIndex: index,
          segment: 'point',
          type,
          navigationType: 'point',
          xValue: point.x,
        };
      });
    return [...at(MathUtil.safeMax(ys), 'max'), ...at(MathUtil.safeMin(ys), 'min')];
  }

  /**
   * Where a row's points are, as its target names them: each point by its
   * name where it has one, and otherwise by its x. Every point is named, so a
   * row whose points are named only in part still reads as the whole row.
   *
   * @param row - The row
   * @returns Each point's name or x, joined
   */
  private rowWhere(row: ScatterYPoint): string {
    return row.x.map((x, index) => row.names[index] ?? row.xLabels[index] ?? defaultFormat(x)).join(listSeparator());
  }

  /**
   * Moves to the point a target names: in point navigation the point itself,
   * and otherwise its row, turning a column into rows as Control + Up does.
   *
   * @param target - A target from {@link ScatterTrace.getExtremaTargets}
   */
  public override navigateToExtrema(target: ExtremaTarget): void {
    if (this.isInPointMode) {
      this.pointModeIndex = target.pointIndex;
      this.finalizeNavigation();
      return;
    }
    if (this.isInitialEntry) {
      this.handleInitialEntry();
    }
    if (this.mode === NavMode.COL) {
      this.toggleNavigation();
    }
    this.moveToIndex(target.groupIndex ?? target.pointIndex, this.col);
  }

  /**
   * Whether the cursor stands on a target. In point navigation the cursor is
   * a point's index, which neither the row nor the column holds; walking
   * columns and rows, it is on a row target only once it is walking rows.
   *
   * @param target - A target from {@link ScatterTrace.getExtremaTargets}
   * @returns Whether the cursor is on it
   */
  public override isAtExtremum(target: ExtremaTarget): boolean {
    if (this.isInPointMode) {
      return target.navigationType === 'point' && this.pointModeIndex === target.pointIndex;
    }
    return this.mode === NavMode.ROW && target.groupIndex === this.row;
  }

  /**
   * The points worth looking up, as the `o` list offers them: those the chart
   * names. A cloud of unnamed points has none -- a list of their coordinates
   * is the axis over again -- and neither do the modes whose cursor is a
   * cluster or a stack rather than a point. In grid navigation, which a chart
   * can start in, a point is found in its cell.
   *
   * @returns The list, or null where there is none
   */
  public override getObjectList(): ChartObjectList | null {
    if (this.isInIntersectionMode || this.isInCellMode() || this.cluster) {
      return null;
    }
    // An authored grid need not reach every point, and one outside it has no
    // cell to be found in.
    const reachable = this.isInGridMode && this.gridCells
      ? new Set(this.gridCells.flat().flatMap(cell => cell.indices))
      : null;
    const nameX = this.axisNamer('x');
    const nameY = this.axisNamer('y');
    const groupLabel = this.view?.label ?? t('model.nounGroup');
    const listing = this.listing();
    return buildObjectList({
      count: counter('model.objectPointsOne', 'model.objectPointsMany'),
      items: listing.indices.filter(index => reachable === null || reachable.has(index)).map((index) => {
        const point = this.flatPoints[index];
        const x = objectDetail(this.xAxis, point.xLabel ?? nameX(point.x));
        const named = point.label !== undefined && point.label !== '';
        return {
          label: named
            ? point.label ?? ''
            : t('model.ganttLabelled', { name: point.xLabel ?? nameX(point.x), label: point.yLabel ?? nameY(point.y) }),
          row: 0,
          col: index,
          declared: index,
          ...(point.yLabel === undefined
            ? { value: { label: this.yAxis, value: point.y, axis: 'y' as const }, detail: x }
            : { detail: [objectDetail(this.yAxis, point.yLabel), x].join(listSeparator()) }),
          groups: [
            ...(this.categories ? [`group:${this.categories[index]}`] : []),
            ...listing.groupsOf(index),
          ],
        };
      }),
      measures: [
        { id: VALUE_MEASURE, label: this.yAxis, spoken: true, of: ({ col }) => this.flatPoints[col].y },
        { id: 'x', label: this.xAxis, spoken: true, of: ({ col }) => this.flatPoints[col].x },
        ...listing.measures,
      ],
      filters: [
        ...listing.filters,
        ...[...new Set(this.categories ?? [])].map(name => sharedFilter(`group:${name}`, groupLabel, name)),
      ],
    });
  }

  /**
   * Which points the list holds, and what a subclass adds to it.
   *
   * @returns Indices into `flatPoints`, further orders, and filters with the
   *   ones a point belongs to
   */
  protected listing(): PointListing {
    return {
      indices: this.readingOrder.filter(index => Boolean(this.flatPoints[index].label)),
      measures: [],
      filters: [],
      groupsOf: () => [],
    };
  }

  /**
   * Moves to a point of the list.
   *
   * In grid navigation, onto its cell, naming the point. Walking point by
   * point, onto the point itself. Walking columns, onto its
   * column, or onto its row where the column holds other points and the row
   * does not, so the landing reads that point alone wherever it can. Where
   * both hold others the column is read, led by the name of the point chosen,
   * which a column of several does not say.
   *
   * @param key - The key the list gave the point
   * @returns True when the cursor moved
   */
  public override moveToObject(key: string): boolean {
    const index = this.getObjectList()?.objects.find(object => object.key === key)?.col;
    const point = index === undefined ? undefined : this.flatPoints[index];
    if (index === undefined || point === undefined) {
      return false;
    }
    if (this.isInitialEntry) {
      this.handleInitialEntry();
    }
    if (this.isInGridMode) {
      const cell = this.gridCellOf(index);
      if (cell === null) {
        return false;
      }
      this.gridRow = cell.row;
      this.gridCol = cell.col;
      this.standOn(index);
    } else if (this.isInPointMode || this.filtering) {
      this.isInPointMode = true;
      this.pointModeIndex = index;
    } else {
      const row = this.yPointIndices.findIndex(indices => indices.includes(index));
      const alone = this.xPointIndices[point.xIndex]?.length === 1
        || row === -1 || this.yPointIndices[row].length > 1;
      this.mode = alone ? NavMode.COL : NavMode.ROW;
      this.row = alone ? 0 : row;
      this.col = alone ? point.xIndex : 0;
    }
    this.chosen = index;
    this.updateVisualPointPosition();
    this.notifyStateUpdate();
    this.chosen = null;
    // Until they move, the mode they enter next starts from this point, not
    // from another its column, row or cell holds.
    if (!this.isInPointMode) {
      this.cellExitIndex = index;
    }
    return true;
  }

  /**
   * Whether the reader is on a point: the one they just chose, or any of
   * those their column, row or cell holds.
   *
   * @param object - A point of the list
   * @returns True when the cursor is on it
   */
  public override isAtObject(object: ChartObject): boolean {
    return this.cellExitIndex === null
      ? this.localPointIndices.includes(object.col)
      : object.col === this.cellExitIndex;
  }
}
