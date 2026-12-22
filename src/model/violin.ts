import type { ExtremaTarget } from '@type/extrema';
import type { MaidrLayer, ViolinKdePoint } from '@type/grammar';
import type { Movable, MovableDirection } from '@type/movable';
import type { XValue } from '@type/navigation';
import type { ChartObjectList } from '@type/objectList';
import type { AudioState, AutoplayState, BrailleState, DescriptionState, TextState } from '@type/state';
import type { Dimension, NearestPoint } from './abstract';
import { Orientation } from '@type/grammar';
import { defaultFormat, listSeparator } from '@util/format';
import { t } from '@util/i18n';
import { MathUtil } from '@util/math';
import { buildObjectList, counter, valueMeasure } from '@util/objectList';
import { Svg } from '@util/svg';
import { watchViewport } from '@util/viewport';
import { AbstractTrace } from './abstract';
import { extremumAt } from './extremaTarget';
import { MovableGrid } from './movable';

/**
 * How many samples of each KDE curve the description's data table carries.
 *
 * A curve arrives with of the order of a hundred samples, and the dialog paints
 * a hundred rows at a time, so an unsampled table showed the first violin and
 * nothing of the rest. Evenly spaced, and always including the last sample, so
 * the shape of every curve survives the thinning.
 */
const SAMPLES_PER_CURVE = 20;

/**
 * Small adjustment value used to create a safety range when min and max density values
 * are equal. This prevents division by zero errors in interpolation calculations.
 */
const MIN_DENSITY_RANGE = 0.001;

/**
 * Concrete trace for violin KDE (kernel density estimation) layers.
 *
 * Data layout: points[violin][level] = ViolinKdePoint
 *   - Row index = which violin (categorical group)
 *   - Col index = level along the KDE curve: one value of the measured axis,
 *     however many points the producer drew it with (see {@link levelsOf})
 *
 * Navigation (vertical):
 *   - Left/Right (FORWARD/BACKWARD) = switch between violins (change row)
 *   - Up/Down (UPWARD/DOWNWARD) = traverse along the curve (change col)
 *
 * Navigation (horizontal):
 *   - Up/Down (UPWARD/DOWNWARD) = switch between violins (change row)
 *   - Left/Right (FORWARD/BACKWARD) = traverse along the curve (change col)
 *
 * Audio:
 *   - Pitch: derived from density values of the reference violin (row 0)
 *     for consistent pitch scaling across all violins
 *   - Volume: derived from the current violin's density at current position,
 *     normalized to 0-1 via volumeScale
 *
 * Extends AbstractTrace directly (no SmoothTrace/LineTrace dependency).
 */
export class ViolinKdeTrace extends AbstractTrace {
  /**
   * `]` goes to where the violin the reader is on is widest and `[` to where
   * it is narrowest, and the Go To dialog lists both: see
   * {@link ViolinKdeTrace.getExtremaTargets}.
   */
  protected readonly supportsExtrema = true;
  protected readonly movable: Movable;

  private readonly orientation: Orientation;
  /** Each violin's levels, each level holding every point drawn for it. */
  private readonly levels: ViolinKdePoint[][][];
  /** Each violin's levels, as the first point drawn for each. */
  private readonly points: ViolinKdePoint[][];
  private readonly densityValues: number[][];
  private readonly yValues: number[][];
  protected readonly highlightValues: (SVGElement | SVGElement[] | null)[][] | null;
  protected highlightCenters:
    | { x: number; y: number; row: number; col: number; element: SVGElement }[]
    | null;

  /**
   * Whether a scroll or resize has moved the curves since they were measured.
   *
   * `highlightCenters` holds viewport coordinates, and the pointer positions
   * they are compared against are always current -- so a page, or a container
   * the chart sits in, scrolling underneath leaves every centre off by
   * however far the chart moved, and a hover resolves to a point that is no
   * longer there. Rebuilding on the next hover rather than on the event keeps
   * a scroll itself free of layout reads.
   *
   * It starts stale, so the first hover measures rather than the constructor.
   * Measuring there is a forced layout right after the writes that inserted
   * the marks, once per trace, before the first announcement -- and a
   * keyboard reader, who is the primary audience, never asks the question.
   */
  private highlightCentersDirty = true;

  private readonly stopViewportWatch = watchViewport((): void => {
    this.highlightCentersDirty = true;
  });

  private readonly minDensity: number[];
  private readonly maxDensity: number[];

  /**
   * The elements the chart drew each violin's outline with, one per violin.
   *
   * The highlight markers are circles this trace synthesises along the curve,
   * which is what the visual highlight wants and not what the chart drew. See
   * {@link getGeometryElements}.
   */
  private readonly outlineElements: SVGElement[] = [];

  /**
   * Precomputed safe min/max for the reference violin (row 0) used in audio pitch scaling.
   * Cached to avoid recomputing Math.min/max over ~200-element arrays on every autoplay tick.
   */
  private readonly refSafeMin: number;
  private readonly refSafeMax: number;
  private readonly refHasPositive: boolean;

  constructor(layer: MaidrLayer) {
    super(layer);

    this.orientation = layer.orientation ?? Orientation.VERTICAL;

    // For horizontal orientation, reverse points to match visual order
    // (same convention as ViolinBoxTrace). The levels are new arrays either
    // way: `dispose()` truncates the arrays it holds, and the caller's spec
    // held by reference would be emptied, so a figure rebuilt from it came up
    // empty.
    const curves = this.orientation === Orientation.HORIZONTAL
      ? [...(layer.data as ViolinKdePoint[][])].reverse()
      : layer.data as ViolinKdePoint[][];
    this.levels = curves.map(curve => ViolinKdeTrace.levelsOf(curve));
    this.points = this.levels.map(levels => levels.map(level => level[0]));

    // Extract density and y values for each violin
    // Falls back to `width` when `density` is absent (legacy format support)
    this.densityValues = this.points.map(row =>
      row.map(point => point.density ?? point.width ?? 0),
    );
    this.yValues = this.points.map(row =>
      row.map(point => Number(point.y)),
    );

    this.minDensity = this.densityValues.map(row => MathUtil.safeMin(row.filter(d => d > 0)));
    this.maxDensity = this.densityValues.map(row => MathUtil.safeMax(row));

    // Cache reference violin (row 0) audio values once at construction
    const refDensity = this.densityValues[0];
    if (refDensity && refDensity.length > 0 && this.minDensity[0] > 0) {
      this.refHasPositive = true;
      const refMin = this.minDensity[0];
      const refMax = this.maxDensity[0];
      this.refSafeMin = refMin === refMax ? Math.max(0, refMin - MIN_DENSITY_RANGE) : refMin;
      this.refSafeMax = refMin === refMax ? refMax + MIN_DENSITY_RANGE : refMax;
    } else {
      this.refHasPositive = false;
      this.refSafeMin = 0;
      this.refSafeMax = 1;
    }

    // For horizontal, selectors must be reversed to match the already-reversed
    // points array. mapToSvgElements pairs selectors[i] with this.points[i],
    // so both must be in the same order. No separate highlightValues.reverse()
    // is needed since the selectors are pre-aligned.
    //
    // `selectors` is optional in the grammar and the Chart.js extractor emits
    // none, so there may be nothing to reverse; spreading `undefined` threw
    // out of the constructor and took the figure with it. A single string is
    // the grammar's "one pattern for every violin", which `mapToSvgElements`
    // reads off a one-element array; spread, it would fall apart into
    // characters.
    const selectors = typeof layer.selectors === 'string'
      ? [layer.selectors]
      : Array.isArray(layer.selectors) && layer.selectors.every(one => typeof one === 'string')
        ? (layer.selectors as string[])
        : undefined;
    const kdeSelectors = selectors && this.orientation === Orientation.HORIZONTAL
      ? [...selectors].reverse()
      : selectors;
    this.highlightValues = this.mapToSvgElements(kdeSelectors);
    // Left for the first hover to measure. `highlightCentersDirty` starts
    // true, so findNearestPoint builds them the same way it does after a
    // scroll.
    this.highlightCenters = null;
    this.movable = new MovableGrid<ViolinKdePoint>(this.points, { row: 0 });
  }

  /**
   * Groups a curve's points into the levels it is read at.
   *
   * A violin is drawn mirrored, and producers send its outline as two points
   * at each value, one on each edge, as `docs/VIOLIN_PLOT_SPEC.md` asks: the
   * two carry the same value and the same width, so they are one reading
   * drawn twice. Walked as two positions, every value was announced twice in
   * a row and every other move along the curve told the reader nothing new.
   * So consecutive points that agree on both are one level, which the
   * highlight marks at each of its points; a curve sent as one point per
   * value keeps one level per point.
   *
   * @param curve - One violin's points, in the order they were sent
   * @returns Its levels, each holding the points drawn for it
   */
  private static levelsOf(curve: ViolinKdePoint[]): ViolinKdePoint[][] {
    const levels: ViolinKdePoint[][] = [];
    for (const point of curve) {
      const level = levels[levels.length - 1];
      if (level !== undefined && ViolinKdeTrace.isSameReading(level[0], point)) {
        level.push(point);
      } else {
        levels.push([point]);
      }
    }
    return levels;
  }

  /**
   * Whether two points say the same thing: one value, one width.
   *
   * @param a - One point
   * @param b - The other
   * @returns True when a reader would hear the same reading at both
   */
  private static isSameReading(a: ViolinKdePoint, b: ViolinKdePoint): boolean {
    return Number(a.y) === Number(b.y)
      && (a.density ?? a.width ?? 0) === (b.density ?? b.width ?? 0);
  }

  /**
   * Gets the description state for the violin KDE trace.
   * @returns The description state containing chart metadata and data table
   */
  public get description(): DescriptionState {
    const violinNames = this.points.map((_, violin) => this.violinName(violin));

    // Across every curve, not the first one's length: every other read in the
    // class asks per row, and a chart whose curves are sampled at different
    // depths reported the first violin's depth as though it were the chart's.
    const lengths = this.points.map(row => row.length);
    const shortest = MathUtil.safeMin(lengths);
    const longest = MathUtil.safeMax(lengths);

    const isHorizontal = this.orientation === Orientation.HORIZONTAL;
    const stats: DescriptionState['stats'] = [
      { label: t('model.statNumberOfViolins'), value: this.points.length },
      {
        label: t('model.statPointsPerCurve'),
        value: shortest === longest
          ? longest
          : t('model.spanRange', { min: shortest, max: longest }),
      },
      { label: t('model.statViolinNames'), value: violinNames.join(', ') },
    ];

    // Where each curve is fattest, and how far it runs -- the two things a
    // violin is drawn to show, and the two the summary said nothing about. The
    // sibling ridgeline plot already reports both; this reported only the
    // shape of its own arrays.
    const peaks = this.points
      .map((_, violin) => ({ violin, mode: this.modeOf(violin) }))
      .filter((entry): entry is { violin: number; mode: number } => entry.mode !== null);
    if (peaks.length > 0) {
      stats.push({
        label: t('model.statPeakOfEachViolin'),
        value: peaks
          .map(({ violin, mode }) => t('model.nameAtValue', {
            name: violinNames[violin],
            value: defaultFormat(mode),
          }))
          .join(listSeparator()),
      });
    }
    const allY = this.yValues.flat().filter(Number.isFinite);
    if (allY.length > 0) {
      stats.push({
        label: t('model.statAxisRange', { axis: isHorizontal ? this.xAxis : this.yAxis }),
        value: MathUtil.spannedOrMissing(MathUtil.safeMin(allY), MathUtil.safeMax(allY)),
      });
    }

    // No `Position` column: it was the raw index into the KDE sample array, a
    // number that appears in no announcement and means nothing to a reader.
    //
    // The last column holds each point's density, or its width where the
    // producer sent no density, and is named for which: py-maidr and r-maidr
    // send only the width the violin is drawn at, which the table called
    // "Density" while the announcement called it something else again.
    const sentDensity = this.points.some(violin => violin.some(point => point.density !== undefined));
    const headers = [
      isHorizontal ? this.yAxis : this.xAxis,
      isHorizontal ? this.xAxis : this.yAxis,
      sentDensity ? t('model.tableDensity') : t('model.tableWidth'),
    ];
    // Sampled, not dumped. A curve arrives with of the order of a hundred
    // samples, so the full cross product filled the dialog's first page with
    // one violin and showed nothing of the others.
    const rows: (string | number)[][] = this.points.flatMap((violin, violinIdx) => {
      const stride = Math.max(1, Math.ceil(violin.length / SAMPLES_PER_CURVE));
      return violin.flatMap((point, col) =>
        col % stride === 0 || col === violin.length - 1
          ? [[
              violinNames[violinIdx],
              Number(point.y),
              this.densityValues[violinIdx][col],
            ]]
          : [],
      );
    });

    // The violin name sits on whichever axis carries the categories and the
    // sampled value on the other one, so both read the way the layer's own
    // format asks for. The density or width is the height of the curve, which
    // no axis declares.
    const columnAxes: DescriptionState['dataTable']['columnAxes'] = [
      isHorizontal ? 'y' : 'x',
      isHorizontal ? 'x' : 'y',
      undefined,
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
   * What a violin is called: its category, or its place among the violins.
   *
   * @param violin - Which violin
   * @returns Its name
   */
  private violinName(violin: number): string {
    const firstPoint = this.points[violin]?.[0];
    return typeof firstPoint?.x === 'string'
      ? firstPoint.x
      : t('model.fallbackNumbered', { noun: t('model.nounViolin'), index: violin + 1 });
  }

  /**
   * Where the violin the reader is on is widest and where it is narrowest,
   * for `]`, `[` and the Go To dialog.
   *
   * Per violin, as a ridgeline's are per ridge: each violin is one group's
   * curve, walked along, and `]` answers where that group's values bunch
   * most, the peak the description names for each violin. `[` goes to where
   * the same curve is narrowest, usually a tail. Each target is a level, a
   * value the curve is read at, however many edges it is drawn on. Every
   * level holding an extreme is offered, so a tie is walked; a level drawn
   * with neither a density nor a width is never one.
   *
   * @returns The targets on the current violin, or none for a violin with no
   *   measured width
   */
  public override getExtremaTargets(): ExtremaTarget[] {
    const violin = this.row;
    const levels = (this.points[violin] ?? [])
      .map((point, col) => ({ y: Number(point.y), size: point.density ?? point.width, col }))
      .filter((level): level is { y: number; size: number; col: number } => Number.isFinite(level.size));
    if (levels.length === 0) {
      return [];
    }

    const sizes = levels.map(({ size }) => size);
    const span = this.valueSpan;
    const at = (extreme: number, type: 'max' | 'min'): ExtremaTarget[] => levels
      .filter(({ size }) => MathUtil.nearlyEqualInRange(size, extreme, span))
      .map(({ y, size, col }) => ({
        ...extremumAt(
          t(type === 'max' ? 'model.extremaMaxPoint' : 'model.extremaMinPoint'),
          defaultFormat(y),
        ),
        value: size,
        pointIndex: col,
        segment: this.violinName(violin),
        type,
        groupIndex: violin,
        categoryIndex: col,
        navigationType: 'group',
      }));
    return [
      ...at(MathUtil.safeMax(sizes), 'max'),
      ...at(MathUtil.safeMin(sizes), 'min'),
    ];
  }

  /**
   * Moves to the level a target names, as any jump does.
   *
   * @param target - A target from {@link ViolinKdeTrace.getExtremaTargets}
   */
  public override navigateToExtrema(target: ExtremaTarget): void {
    if (target.groupIndex !== undefined && target.categoryIndex !== undefined) {
      this.moveToIndex(target.groupIndex, target.categoryIndex);
    }
  }

  /**
   * The y at which a violin's density is highest -- where the curve is
   * fattest, and where most of the observations are.
   *
   * @param violin - Which violin
   * @returns The modal y, or null when the curve carries no usable density
   */
  private modeOf(violin: number): number | null {
    const densities = this.densityValues[violin];
    const ys = this.yValues[violin];
    if (densities === undefined || ys === undefined) {
      return null;
    }
    let best: number | null = null;
    let bestDensity = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < densities.length; i++) {
      if (Number.isFinite(densities[i]) && densities[i] > bestDensity) {
        bestDensity = densities[i];
        best = ys[i];
      }
    }
    return best !== null && Number.isFinite(best) ? best : null;
  }

  public override dispose(): void {
    this.stopViewportWatch();
    this.outlineElements.length = 0;

    this.levels.length = 0;
    this.points.length = 0;
    this.densityValues.length = 0;
    this.yValues.length = 0;
    this.minDensity.length = 0;
    this.maxDensity.length = 0;
    super.dispose();
  }

  protected get values(): number[][] {
    return this.densityValues;
  }

  protected get dimension(): Dimension {
    return {
      rows: this.points.length,
      cols: this.points[this.row]?.length ?? 0,
    };
  }

  // ── Navigation ──────────────────────────────────────────────────────

  public override isMovable(target: [number, number] | MovableDirection): boolean {
    if (Array.isArray(target)) {
      const [row, col] = target;
      return (
        row >= 0
        && row < this.points.length
        && col >= 0
        && col < (this.points[row]?.length ?? 0)
      );
    }

    const isHorizontal = this.orientation === Orientation.HORIZONTAL;

    if (isHorizontal) {
      // Horizontal: UPWARD/DOWNWARD switch violins (row), FORWARD/BACKWARD traverse curve (col)
      switch (target) {
        case 'UPWARD':
          return this.row < this.points.length - 1;
        case 'DOWNWARD':
          return this.row > 0;
        case 'FORWARD':
          return this.col < (this.points[this.row]?.length ?? 0) - 1;
        case 'BACKWARD':
          return this.col > 0;
      }
    }

    // Vertical: FORWARD/BACKWARD switch violins (row), UPWARD/DOWNWARD traverse curve (col)
    switch (target) {
      case 'FORWARD':
        return this.row < this.points.length - 1;
      case 'BACKWARD':
        return this.row > 0;
      case 'UPWARD':
        return this.col < (this.points[this.row]?.length ?? 0) - 1;
      case 'DOWNWARD':
        return this.col > 0;
    }
  }

  protected handleInitialEntry(): void {
    this.isInitialEntry = false;
    this.row = 0;
    this.col = 0;
  }

  public override moveOnce(direction: MovableDirection): boolean {
    if (this.isInitialEntry) {
      this.handleInitialEntry();
      this.notifyStateUpdate();
      return true;
    }

    if (!this.isMovable(direction)) {
      this.notifyOutOfBounds();
      return false;
    }

    const isHorizontal = this.orientation === Orientation.HORIZONTAL;

    if (isHorizontal) {
      // Horizontal: UPWARD/DOWNWARD switch violins, FORWARD/BACKWARD traverse curve
      switch (direction) {
        case 'UPWARD':
          this.row += 1;
          this.col = 0;
          this.notifyStateUpdate();
          return true;
        case 'DOWNWARD':
          this.row -= 1;
          this.col = 0;
          this.notifyStateUpdate();
          return true;
        case 'FORWARD':
          this.col += 1;
          this.notifyStateUpdate();
          return true;
        case 'BACKWARD':
          this.col -= 1;
          this.notifyStateUpdate();
          return true;
      }
    }

    // Vertical: FORWARD/BACKWARD switch violins, UPWARD/DOWNWARD traverse curve
    switch (direction) {
      case 'FORWARD':
        this.row += 1;
        this.col = 0;
        this.notifyStateUpdate();
        return true;

      case 'BACKWARD':
        this.row -= 1;
        this.col = 0;
        this.notifyStateUpdate();
        return true;

      case 'UPWARD':
        this.col += 1;
        this.notifyStateUpdate();
        return true;

      case 'DOWNWARD':
        this.col -= 1;
        this.notifyStateUpdate();
        return true;
    }
  }

  /**
   * Override moveToExtreme for violin navigation.
   * Orientation-aware: swaps violin-switch and curve-traverse directions.
   */
  public override moveToExtreme(direction: MovableDirection): boolean {
    if (this.isInitialEntry) {
      this.handleInitialEntry();
      this.notifyStateUpdate();
      return true;
    }

    const isHorizontal = this.orientation === Orientation.HORIZONTAL;

    if (isHorizontal) {
      // Horizontal: UPWARD/DOWNWARD switch violins, FORWARD/BACKWARD traverse curve
      switch (direction) {
        case 'UPWARD':
          this.row = this.points.length - 1;
          this.col = 0;
          break;
        case 'DOWNWARD':
          this.row = 0;
          this.col = 0;
          break;
        case 'FORWARD':
          this.col = (this.points[this.row]?.length ?? 1) - 1;
          break;
        case 'BACKWARD':
          this.col = 0;
          break;
      }
    } else {
      // Vertical: FORWARD/BACKWARD switch violins, UPWARD/DOWNWARD traverse curve
      switch (direction) {
        case 'FORWARD':
          this.row = this.points.length - 1;
          this.col = 0;
          break;
        case 'BACKWARD':
          this.row = 0;
          this.col = 0;
          break;
        case 'UPWARD':
          this.col = (this.points[this.row]?.length ?? 1) - 1;
          break;
        case 'DOWNWARD':
          this.col = 0;
          break;
      }
    }

    this.notifyStateUpdate();
    return true;
  }

  // ── Audio ───────────────────────────────────────────────────────────

  protected get audio(): AudioState {
    const isHorizontal = this.orientation === Orientation.HORIZONTAL;
    const colCount = this.points[this.row]?.length ?? 0;
    // Stereo position follows the on-screen x. Horizontal: the curve runs
    // along x, so the position on it (col) pans. Vertical: the violins sit
    // side by side along x, so the violin (row) pans and climbing the curve
    // holds the pan still.
    const panning = isHorizontal
      ? { x: this.col, y: this.row, rows: this.points.length, cols: colCount }
      : { x: this.row, y: this.col, rows: colCount, cols: this.points.length };

    // Use precomputed reference violin values (cached in constructor)
    if (!this.refHasPositive) {
      return { freq: { min: 0, max: 1, raw: 0 }, panning };
    }

    // Pitch from reference violin (row 0) density — use cached safe min/max
    const refDensity = this.densityValues[0];
    const safeCol = Math.min(this.col, refDensity.length - 1);
    const clamp = (i: number): number => refDensity[Math.max(0, Math.min(i, refDensity.length - 1))];

    const prevDensity = safeCol > 0 ? clamp(safeCol - 1) : clamp(safeCol);
    const currDensity = clamp(safeCol);
    const nextDensity = safeCol < refDensity.length - 1 ? clamp(safeCol + 1) : clamp(safeCol);

    // Volume from current violin's density — use cached min/max per row
    let volumeScale = 1.0;
    const currentRowDensity = this.densityValues[this.row];
    if (currentRowDensity && currentRowDensity.length > 0) {
      const currentCol = Math.min(this.col, currentRowDensity.length - 1);
      const currentDensity = currentRowDensity[currentCol];
      const currentMax = this.maxDensity[this.row];

      if (currentMax > 0 && currentDensity > 0) {
        const currentMin = this.minDensity[this.row];
        const safeCurrentMax = currentMin === currentMax
          ? currentMax + MIN_DENSITY_RANGE
          : currentMax;
        volumeScale = currentDensity / safeCurrentMax;
      }
    }

    return {
      freq: {
        min: this.refSafeMin,
        max: this.refSafeMax,
        raw: [prevDensity, currDensity, nextDensity],
      },
      panning,
      isContinuous: true,
      volumeScale,
    };
  }

  // ── Autoplay ──────────────────────────────────────────────────────

  /**
   * Override autoplay state for orientation-aware violin navigation.
   * Maps directions to the number of steps in each direction.
   */
  protected override get autoplay(): AutoplayState {
    const isHorizontal = this.orientation === Orientation.HORIZONTAL;

    if (isHorizontal) {
      // Horizontal: UPWARD/DOWNWARD switch violins (rows), FORWARD/BACKWARD traverse curve (cols)
      return {
        UPWARD: this.dimension.rows,
        DOWNWARD: this.dimension.rows,
        FORWARD: this.dimension.cols,
        BACKWARD: this.dimension.cols,
      };
    }

    // Vertical: FORWARD/BACKWARD switch violins (rows), UPWARD/DOWNWARD traverse curve (cols)
    return {
      UPWARD: this.dimension.cols,
      DOWNWARD: this.dimension.cols,
      FORWARD: this.dimension.rows,
      BACKWARD: this.dimension.rows,
    };
  }

  // ── Text ────────────────────────────────────────────────────────────

  /**
   * What a violin is called: the name its curve carries, or its place.
   *
   * @param row - Which violin
   * @returns The name
   */
  private violinNameAt(row: number): string {
    const name = this.points[row]?.[0]?.x;
    return typeof name === 'string'
      ? name
      : t('model.fallbackNumbered', { noun: t('model.nounViolin'), index: row + 1 });
  }

  protected get text(): TextState {
    const currentPoint = this.points[this.row][this.col];
    const roundTo4 = (num: number): number => Math.round(num * 10000) / 10000;
    const isHorizontal = this.orientation === Orientation.HORIZONTAL;

    // Categorical label for the violin (shared across all points in a row)
    const categoricalValue = typeof currentPoint.x === 'string'
      ? currentPoint.x
      : this.violinNameAt(this.row);

    const roundedY = roundTo4(Number(currentPoint.y));

    // For horizontal: main = yAxis (categorical), cross = xAxis (continuous)
    // For vertical:   main = xAxis (categorical), cross = yAxis (continuous)
    const textState: TextState = {
      main: { label: isHorizontal ? this.yAxis : this.xAxis, value: categoricalValue },
      cross: { label: isHorizontal ? this.xAxis : this.yAxis, value: roundedY },
      mainAxis: isHorizontal ? 'y' : 'x',
      crossAxis: isHorizontal ? 'x' : 'y',
    };

    // What the curve measures here, named for the field it came in, as the
    // data table's column is: the density where the producer sent one, as
    // Plotly, Chart.js and D3 charts do, and otherwise the width the violin
    // is drawn at. Only the width was read, so a curve sent as densities
    // announced no number at all.
    //
    // Chosen as `densityValues` chooses, `density ?? width`, so the text reads
    // what the table, the pitch and braille read: a density of 0 beside a
    // width is a density of 0, and the width is not read in its place.
    const density = currentPoint.density ?? null;
    if (density !== null) {
      if (density > 0) {
        // Left a number for the text service to format: a density per unit
        // of a wide axis, 0.00012 a dollar, rounded to four decimals read as 0.
        textState.z = { label: t('model.asideDensity'), value: density };
      }
    } else if (currentPoint.width !== undefined && currentPoint.width > 0) {
      textState.z = { label: t('model.asideWidth'), value: String(roundTo4(currentPoint.width)) };
    }

    return textState;
  }

  // ── Braille ─────────────────────────────────────────────────────────

  protected get braille(): BrailleState {
    return {
      empty: false,
      id: this.id,
      values: this.densityValues,
      min: this.minDensity,
      max: this.maxDensity,
      row: this.row,
      col: this.col,
    };
  }

  // ── Layer switching ─────────────────────────────────────────────────

  /**
   * Returns the violin index (row) for layer switching.
   */
  public override getCurrentXValue(): XValue | null {
    return this.row >= 0 && this.row < this.points.length ? this.row : null;
  }

  /**
   * Moves to the specified violin, resetting to bottom of curve.
   */
  public override moveToXValue(xValue: XValue): boolean {
    if (this.isInitialEntry) {
      this.handleInitialEntry();
    }

    if (typeof xValue !== 'number') {
      return false;
    }

    const violinIndex = Math.floor(xValue);
    if (violinIndex < 0 || violinIndex >= this.points.length) {
      return false;
    }

    const currentViolin = this.row;
    this.row = violinIndex;

    if (violinIndex !== currentViolin) {
      this.col = 0;
    } else {
      const maxCol = this.points[violinIndex]?.length ? this.points[violinIndex].length - 1 : 0;
      this.col = Math.min(this.col, maxCol);
    }

    this.updateVisualPointPosition();
    this.notifyStateUpdate();
    return true;
  }

  /**
   * Returns the current Y value for cross-layer Y preservation.
   */
  public getCurrentYValue(): number | null {
    const rowYValues = this.yValues[this.row];
    if (!rowYValues || rowYValues.length === 0) {
      return null;
    }
    if (this.col >= 0 && this.col < rowYValues.length) {
      return rowYValues[this.col];
    }
    return null;
  }

  /**
   * Moves to a specific violin (X) and closest Y position on the KDE curve.
   */
  public moveToXAndYValue(xValue: XValue, yValue: number): boolean {
    if (this.isInitialEntry) {
      this.isInitialEntry = false;
    }

    if (typeof xValue !== 'number') {
      return false;
    }

    const violinIndex = Math.floor(xValue);
    if (violinIndex < 0 || violinIndex >= this.yValues.length) {
      return false;
    }

    this.row = violinIndex;
    const rowYValues = this.yValues[this.row];

    if (!rowYValues || rowYValues.length === 0) {
      this.col = 0;
      this.updateVisualPointPosition();
      this.notifyStateUpdate();
      return true;
    }

    // Find closest Y value
    let closestIndex = 0;
    let minDistance = Math.abs(rowYValues[0] - yValue);
    for (let i = 1; i < rowYValues.length; i++) {
      const distance = Math.abs(rowYValues[i] - yValue);
      if (distance < minDistance) {
        minDistance = distance;
        closestIndex = i;
      }
    }

    this.col = closestIndex;
    this.updateVisualPointPosition();
    this.notifyStateUpdate();
    return true;
  }

  // ── SVG highlight ───────────────────────────────────────────────────

  /**
   * The elements whose geometry is the violins themselves, for renderers that
   * need the drawn shape rather than the points on it.
   *
   * The highlight markers are a column of circles along each curve. Drawn in
   * the violin's place, they are a smooth outline at rest and, a few zoom
   * steps in, a ladder of separate loops where the violin should be. Empty
   * when no outline element was found, so the caller falls back to the
   * markers.
   */
  public getGeometryElements(): SVGElement[] {
    return [...this.outlineElements];
  }

  /**
   * The elements a violin's geometry could be, in preference order.
   *
   * `<use>` reference elements first, then `<path>` geometry, then
   * `<polygon>` (gridSVG/R renders violins as polygons).
   *
   * @param matched - Everything the selector resolved to
   * @returns The candidates of the first kind present, or none
   */
  private static candidatesOf(matched: SVGElement[]): SVGElement[] {
    const useElements = matched.filter(el => el instanceof SVGUseElement);
    if (useElements.length > 0) {
      return useElements;
    }
    const pathElements = matched.filter(el => el instanceof SVGPathElement);
    if (pathElements.length > 0) {
      return pathElements;
    }
    return matched.filter(el => el instanceof SVGPolygonElement);
  }

  protected mapToSvgElements(
    selectors?: string[],
  ): (SVGElement | SVGElement[] | null)[][] | null {
    if (!selectors || selectors.length === 0) {
      return null;
    }

    const elementsByViolin: (SVGElement | SVGElement[] | null)[][] = [];
    let allFailed = true;

    // Support: one selector per violin (selectors.length === points.length)
    // or single pattern selector (selectors.length === 1)
    const isOnePerViolin = selectors.length === this.points.length;

    // One shared pattern selector answers the same for every violin, so it
    // is resolved and narrowed once instead of once per violin -- N repeats
    // of the same querySelectorAll, and up to three more passes over its
    // result each time to pick the geometry element.
    const shared = isOnePerViolin || !selectors[0]
      ? null
      : ViolinKdeTrace.candidatesOf(Svg.selectAllElements(selectors[0], false));

    for (let r = 0; r < this.points.length; r++) {
      const levels = this.levels[r];

      const selector = isOnePerViolin ? selectors[r] : selectors[0];
      if (!selector) {
        elementsByViolin.push([]);
        continue;
      }

      const candidates = shared
        ?? ViolinKdeTrace.candidatesOf(Svg.selectAllElements(selector, false));
      const primaryElement = candidates.length > 0
        ? candidates[isOnePerViolin ? 0 : (r < candidates.length ? r : 0)]
        : null;

      if (primaryElement && !this.outlineElements.includes(primaryElement)) {
        this.outlineElements.push(primaryElement);
      }

      if (!primaryElement || !levels) {
        elementsByViolin.push([]);
        continue;
      }

      // Use SVG viewport coordinates when available (from backend). Every
      // point of a level is marked -- both edges of the violin, where the
      // producer sent both -- in one batch per violin, and the markers are
      // then handed back to the level they belong to, so a point sent
      // without coordinates leaves its own level unmarked rather than
      // shifting every marker after it onto the wrong level.
      const centres = levels.map(level => level.flatMap((point) => {
        const x = point.svg_x;
        const y = point.svg_y;
        return x !== undefined && y !== undefined && !Number.isNaN(x) && !Number.isNaN(y)
          ? [{ cx: x, cy: y }]
          : [];
      }));
      const markers = Svg.createCircleElements(centres.flat(), primaryElement);
      if (markers.length > 0) {
        allFailed = false;
      }

      let next = 0;
      elementsByViolin.push(centres.map((own) => {
        const mine = markers.slice(next, next + own.length);
        next += own.length;
        return mine.length === 0 ? null : mine.length === 1 ? mine[0] : mine;
      }));
    }

    return allFailed ? null : elementsByViolin;
  }

  protected mapSvgElementsToCenters():
    | { x: number; y: number; row: number; col: number; element: SVGElement }[]
    | null {
    if (!this.highlightValues) {
      return null;
    }

    const centers: { x: number; y: number; row: number; col: number; element: SVGElement }[] = [];
    for (let row = 0; row < this.highlightValues.length; row++) {
      for (let col = 0; col < this.highlightValues[row].length; col++) {
        // A level marked on both edges answers to a pointer at either.
        const cell = this.highlightValues[row][col];
        const elements = Array.isArray(cell) ? cell : cell ? [cell] : [];
        for (const element of elements) {
          const bbox = element.getBoundingClientRect();
          centers.push({
            x: bbox.x + bbox.width / 2,
            y: bbox.y + bbox.height / 2,
            row,
            col,
            element,
          });
        }
      }
    }

    return centers;
  }

  public findNearestPoint(
    x: number,
    y: number,
  ): NearestPoint | null {
    // Measure again when a scroll or resize has moved the cached centres out
    // from under the pointer coordinates they are compared against.
    if (this.highlightCentersDirty) {
      this.highlightCenters = this.mapSvgElementsToCenters();
      this.highlightCentersDirty = false;
    }

    if (!this.highlightCenters) {
      return null;
    }

    let nearestDistance = Infinity;
    let nearestIndex = -1;

    for (let i = 0; i < this.highlightCenters.length; i++) {
      const center = this.highlightCenters[i];
      const distance = Math.hypot(center.x - x, center.y - y);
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

  protected override updateVisualPointPosition(): void {
    const { row: safeRow, col: safeCol } = this.getSafeIndices();
    this.row = safeRow;
    this.col = safeCol;
  }

  /**
   * Every violin, as the `o` list offers them: by where it is densest, which is
   * also where choosing one lands.
   *
   * @returns The list, or null for fewer than two
   */
  public override getObjectList(): ChartObjectList | null {
    const label = t('model.objectMeasureDensest');
    const isHorizontal = this.orientation === Orientation.HORIZONTAL;
    return buildObjectList({
      count: counter('model.objectGroupsOne', 'model.objectGroupsMany'),
      items: this.points.flatMap((line, row) => {
        if (line.length === 0) {
          return [];
        }
        const densities = this.densityValues[row];
        const peak = densities.reduce((best, density, col) => (density > densities[best] ? col : best), 0);
        return [{
          label: this.violinNameAt(row),
          row,
          col: !this.isInitialEntry && row === this.row ? this.col : peak,
          value: { label, value: this.yValues[row][peak], axis: isHorizontal ? 'x' as const : 'y' as const },
        }];
      }),
      measures: [valueMeasure(label)],
    });
  }
}
