import type { ExtremaTarget } from '@type/extrema';
import type { MaidrLayer, ViolinKdePoint } from '@type/grammar';
import type { Movable, MovableDirection } from '@type/movable';
import type { ChartObjectList } from '@type/objectList';
import type { AudioState, BrailleState, DescriptionState, TextState } from '@type/state';
import type { Dimension, NearestPoint } from './abstract';
import { defaultFormat, listSeparator } from '@util/format';
import { t } from '@util/i18n';
import { MathUtil } from '@util/math';
import { buildObjectList, counter, valueMeasure } from '@util/objectList';
import { Svg } from '@util/svg';
import { AbstractTrace, MAX_DESCRIPTION_TABLE_ROWS, named } from './abstract';
import { extremumAt } from './extremaTarget';
import { MovableGrid } from './movable';

/** The tallest sample of one curve: where it sits, and how tall it is. */
interface Mode {
  at: number;
  density: number;
}

/** The ridge each sample's marker stands for. */
const MARKED_BY = new WeakMap<SVGElement, SVGElement>();

/**
 * Trace implementation for ridgeline (joy) plots.
 *
 * One density curve per group along a shared value axis, the curves offset
 * down the page so their shapes can be compared. `ggridges`, Plotly's
 * ridgelines and the seaborn recipes all draw it.
 *
 * **The offset is not data.** A ridgeline's vertical stagger exists so the
 * curves do not sit on top of one another; it says nothing about any group. A
 * layer therefore carries each group's curve on its own terms -- the value it
 * was measured at and the density there -- and never the baseline it happened
 * to be drawn from. This is the same rule the area layer follows: read what
 * the chart is *of*, not where it was put.
 *
 * Two things follow, and they are what make this a type rather than a
 * {@link ViolinKdeTrace} with a different layout.
 *
 * **Every group is pitched against the whole chart.** The violin trace pitches
 * from a reference curve and uses the current group only for volume, which
 * suits a chart drawn to compare each violin against a first one. A ridgeline
 * is drawn so a reader can ask which distribution is tallest, and where --
 * a question that needs one scale across all of them. Scaled per row, every
 * group's own peak would be the highest note it can make and the chart would
 * report a dozen equally tall ridges.
 *
 * **Moving between groups holds the value.** Comparing at a fixed point on the
 * value axis is what the chart is *for*, and it is the comparison a listener
 * cannot make by holding a number in their head across a dozen groups. Groups
 * are not obliged to share a sample grid -- a KDE evaluated over each group's
 * own range does not -- so stepping to the next ridge by *index* lands at a
 * different value, silently: every sample is a real density at a real place,
 * and nothing in the announcement would give it away except the value itself,
 * which is what changed.
 */
export class RidgelineTrace extends AbstractTrace {
  /**
   * `]` goes to the peak of the ridge the reader is on and `[` to its lowest
   * density, and the Go To dialog lists both: see
   * {@link RidgelineTrace.getExtremaTargets}.
   */
  protected readonly supportsExtrema = true;
  protected readonly movable: Movable;

  private readonly points: ViolinKdePoint[][];
  private readonly densities: number[][];
  private readonly positions: number[][];

  /** Highest density anywhere, so one scale serves every group. */
  private readonly peak: number;

  /**
   * The value the reader is tracking across groups, or null before they start.
   *
   * Groups need not share a sample grid, so an index does not name a place on
   * the value axis. Holding the value the reader chose -- rather than
   * re-deriving it from whichever sample each ridge happened to offer -- is
   * what keeps a walk down the groups a comparison instead of a drift. The
   * hexbin trace holds an x for the same reason; this holds a value.
   */
  private anchor: number | null = null;

  protected readonly highlightValues: SVGElement[][] | null;

  /**
   * Each group's drawn curve, which a pointer is measured against; empty when
   * the selectors do not name one per group.
   */
  private readonly ridges: SVGElement[];

  /**
   * Creates a new ridgeline trace.
   *
   * @param layer - The MAIDR layer carrying one curve per group
   */
  public constructor(layer: MaidrLayer) {
    super(layer);

    this.points = layer.data as ViolinKdePoint[][];
    this.densities = this.points.map(row =>
      row.map(point => Number(point.density ?? point.width ?? 0)),
    );
    this.positions = this.points.map(row => row.map(point => Number(point.y)));

    this.peak = MathUtil.safeMax(this.densities.flat().filter(Number.isFinite));

    const ridges = this.resolveRidges(layer.selectors);
    this.ridges = ridges ?? [];
    this.highlightValues = ridges === null ? null : this.markRidges(ridges);
    this.movable = new MovableGrid<ViolinKdePoint>(this.points);
  }

  /**
   * Resolves the layer's selectors to one element per group.
   *
   * Withdrawn unless the count matches the number of groups exactly: a list
   * off by one lights a neighbouring ridge for the rest of the chart, and the
   * curves overlap, so which one is lit is not obvious even to a sighted
   * reader looking at it.
   *
   * @param selectors - The layer's selectors, when it has any
   * @returns The chart's own curves, one per group, or null when unresolvable
   */
  private resolveRidges(selectors?: MaidrLayer['selectors']): SVGElement[] | null {
    // Resolved live here, and marked only once the count fits. A copy is
    // inserted beside its original the moment it is made, so declining after
    // making them left every copy in the chart for `dispose()` never to
    // reach -- and the next resolution matched the copies too.
    let live: SVGElement[];
    if (typeof selectors === 'string') {
      live = Svg.selectAllElements(selectors, false);
    } else if (Array.isArray(selectors) && selectors.every(one => typeof one === 'string')) {
      live = selectors.flatMap(one => Svg.selectAllElements(one, false));
    } else {
      return null;
    }
    return live.length === this.points.length ? live : null;
  }

  /**
   * A marker at each sample of every group, on top of the group's curve
   * where the sample's value is drawn.
   *
   * A ridgeline is drawn as one filled path per group, not one element per
   * sample. Outlining that path at every sample, as this did, left the
   * highlight where it was on every step along the curve. A group whose
   * curve cannot be read -- something other than a path, a polyline, a
   * polygon or a `<use>` of one, or one that misses a sample's value --
   * outlines the whole curve at every sample, as before.
   *
   * @param ridges - The chart's own curves, one per group
   * @returns Elements shaped groups x samples
   */
  private markRidges(ridges: SVGElement[]): SVGElement[][] {
    return this.points.map((row, group) => {
      const ridge = ridges[group];
      const markers = this.markersOn(ridge, row);
      if (markers !== null) {
        return markers;
      }
      const whole = Svg.cloneHidden(ridge);
      return row.map(() => whole);
    });
  }

  /**
   * One marker per sample on top of a curve, at the sample's value.
   *
   * @param ridge - The group's curve
   * @param row - The group's samples
   * @returns The markers, in sample order, or null when a sample cannot be
   *   placed on the curve
   */
  private markersOn(ridge: SVGElement, row: ViolinKdePoint[]): SVGElement[] | null {
    const outline = Svg.outlineOf(ridge);
    if (outline === null || outline.vertices.length < 2) {
      return null;
    }
    const xs = Svg.columnsAlong(outline, row.map(point => Number(point.y)));
    if (xs.length !== row.length) {
      return null;
    }
    const centres: { cx: number; cy: number }[] = [];
    for (const x of xs) {
      const ends = Svg.topAndBottom(ridge, Svg.crossingsAt(outline, x));
      if (ends === null) {
        return null;
      }
      centres.push({ cx: x, cy: ends.top });
    }
    const markers = Svg.createCircleElements(centres, ridge);
    markers.forEach(marker => MARKED_BY.set(marker, ridge));
    return markers;
  }

  /**
   * The ridge a sample's marker stands for, so that high contrast paints the
   * ridge as a mark: the markers are no copies of it, and the pairing of a
   * copy with the element before it finds none.
   *
   * @param marker - A marker in this trace's highlight values
   * @returns The ridge, or null for anything else
   */
  protected override originalMarkedBy(marker: SVGElement): SVGElement | null {
    return MARKED_BY.get(marker) ?? null;
  }

  protected get values(): number[][] {
    return this.densities;
  }

  protected get dimension(): Dimension {
    return {
      rows: this.points.length,
      cols: this.points.reduce((widest, row) => Math.max(widest, row.length), 0),
    };
  }

  /**
   * Moves the cursor, holding the value when it changes group.
   *
   * Along a curve the index *is* the position, so a horizontal move is the
   * grid's own and ends whatever comparison was in progress. Between groups
   * the index is not a position, because two groups need not share a sample
   * grid -- so the group is stepped and the sample re-chosen as whichever
   * sits nearest the value the reader is holding.
   *
   * @param direction - Which way to move
   * @returns True if the cursor moved
   */
  public override moveOnce(direction: MovableDirection): boolean {
    if (direction !== 'UPWARD' && direction !== 'DOWNWARD') {
      const moved = super.moveOnce(direction);
      if (moved) {
        // Choosing a new place on the value axis is what ends a comparison.
        this.anchor = null;
      }
      return moved;
    }

    if (this.isInitialEntry) {
      // The first arrow press enters the grid rather than stepping through it.
      return super.moveOnce(direction);
    }

    const targetGroup = this.row + (direction === 'UPWARD' ? 1 : -1);
    const row = this.positions[targetGroup];
    if (row === undefined || row.length === 0) {
      this.notifyOutOfBounds();
      return false;
    }

    const held = this.anchor ?? this.currentValue();
    if (held === null) {
      this.notifyOutOfBounds();
      return false;
    }

    const moved = this.moveToIndex(targetGroup, RidgelineTrace.nearestTo(row, held));
    if (moved) {
      // Set after the move, since moveToIndex clears it: the value has to
      // survive the whole walk down the groups.
      this.anchor = held;
    }
    return moved;
  }

  /**
   * Jumps to the first or last group, holding the value.
   *
   * A vertical extreme is a vertical move and has the same problem: the base
   * grid carries the *column index* into the far group, and an index is not a
   * place on the value axis when the groups do not share a sample grid. This
   * is reachable from Ctrl+Up and Ctrl+Down, which are bound unconditionally
   * rather than gated on `supportsExtrema` -- that flag gates the statistical
   * extrema menu, not the grid-edge jump.
   *
   * A horizontal extreme is the grid's own -- within a curve the index is the
   * position -- and ends the comparison the same way a horizontal step does.
   *
   * @param direction - Which edge to jump to
   * @returns True if the cursor moved
   */
  public override moveToExtreme(direction: MovableDirection): boolean {
    if (direction !== 'UPWARD' && direction !== 'DOWNWARD') {
      const moved = super.moveToExtreme(direction);
      if (moved) {
        this.anchor = null;
      }
      return moved;
    }

    if (this.isInitialEntry) {
      return super.moveToExtreme(direction);
    }

    const targetGroup = direction === 'UPWARD' ? this.positions.length - 1 : 0;
    const row = this.positions[targetGroup];
    const held = this.anchor ?? this.currentValue();
    if (row === undefined || row.length === 0 || held === null) {
      return super.moveToExtreme(direction);
    }

    const moved = this.moveToIndex(targetGroup, RidgelineTrace.nearestTo(row, held));
    if (moved) {
      // The value survives, as it does across an ordinary step: a jump to the
      // far group is still one comparison, and where it lands is decided by
      // whatever that group happens to have sampled.
      this.anchor = held;
    }
    return moved;
  }

  public override moveToIndex(row: number, col: number): boolean {
    const moved = super.moveToIndex(row, col);
    if (moved) {
      // An explicit jump is a new starting point, not a continuation.
      this.anchor = null;
    }
    return moved;
  }

  /**
   * The value under the cursor.
   *
   * @returns The value, or null when the cursor is not on a sample
   */
  private currentValue(): number | null {
    const value = this.positions[this.row]?.[this.col];
    return value === undefined || !Number.isFinite(value) ? null : value;
  }

  /**
   * The sample in a curve closest to a given value.
   *
   * Ties take the earlier sample, so a reader stepping down and straight back
   * up lands where they started rather than somewhere that depends on the
   * direction of travel.
   *
   * @param row - The curve to search
   * @param value - The value to stay closest to
   * @returns The index of the nearest sample
   */
  private static nearestTo(row: number[], value: number): number {
    let best = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let index = 0; index < row.length; index++) {
      const distance = Math.abs(row[index] - value);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    }
    return best;
  }

  /**
   * What a group is called.
   *
   * `ViolinKdePoint.x` is `string | number`, and a ridgeline over years, months
   * or bin numbers is the canonical form of the chart -- so a test for a string
   * threw away every one of those names and replaced it with an ordinal that
   * looks authoritative enough to hide the substitution. The siblings that name
   * a series from their own data all coerce and fall back only on an absent or
   * empty name.
   *
   * @param group - Which curve
   * @returns Its name
   */
  private groupNameAt(group: number): string {
    const authored = this.points[group]?.[0]?.x;
    return authored === undefined || authored === null || String(authored) === ''
      ? t('model.fallbackNumbered', { noun: t('model.nounGroup'), index: group + 1 })
      : String(authored);
  }

  /**
   * What this chart calls the height of a ridge.
   *
   * Read off the layer rather than through `this.z`, whose fallback is the
   * generic `Level` placeholder: `Level is 0.9` says nothing about a KDE, and
   * the same word would then head the table column holding the densities.
   *
   * A `z` repeating the group axis's own label is not a name for the height.
   * `examples/ridgeline.html` labels both of them `Cohort` -- the shape a
   * producer emits when it has one categorical axis and puts it on both -- and
   * taking it headed the group column and the density column beside it with
   * the same word, then announced a KDE value as a cohort.
   * {@link ViolinKdeTrace} reads the same point shape and heads that column
   * with the word below unconditionally, for the same reason.
   *
   * @returns The authored z label, or `Density`
   */
  private get densityLabel(): string {
    const authored = this.layer.axes?.z?.label?.trim();
    return authored && authored !== this.groupLabel ? authored : t('model.tableDensity');
  }

  /**
   * What this chart calls the axis its groups sit on.
   *
   * A ridgeline stacks its groups down the y axis -- `ggridges` puts the
   * groups there and the measured value on x -- so that label heads the
   * table's group column. Its own fallback rather than `this.yAxis`'s bare
   * `Y`, for the reason {@link densityLabel} has one.
   *
   * @returns The authored y label, or `Group`
   */
  private get groupLabel(): string {
    return named(this.layer.axes?.y?.label, t('model.nounGroup'));
  }

  protected get audio(): AudioState {
    const density = this.densities[this.row]?.[this.col];

    return {
      freq: {
        // Zero to the chart's peak, not this group's. A ridgeline is drawn to
        // be read across its groups, and a per-group scale would make every
        // ridge's own summit the top of the register -- so a group holding a
        // tenth of another's density would sound exactly as tall.
        min: 0,
        max: this.peak,
        raw: density === undefined ? Number.NaN : density,
      },
      panning: {
        x: this.col,
        y: this.row,
        rows: this.points.length,
        cols: this.points[this.row]?.length ?? 1,
      },
    };
  }

  protected get braille(): BrailleState {
    // One row per group, every row against the chart's range for the reason
    // the pitch is: a row of full cells should mean a dense group, not merely
    // the densest part of a sparse one.
    return {
      empty: false,
      id: this.id,
      values: this.densities,
      min: this.densities.map(() => 0),
      max: this.densities.map(() => this.peak),
      row: this.row,
      col: this.col,
    };
  }

  protected get text(): TextState {
    const point = this.points[this.row]?.[this.col];
    const density = this.densities[this.row]?.[this.col];

    return {
      main: { label: this.xAxis, value: point === undefined ? Number.NaN : Number(point.y) },
      cross: { label: this.densityLabel, value: density === undefined ? Number.NaN : density },
      section: this.groupNameAt(this.row),
    };
  }

  public get description(): DescriptionState {
    const stats: DescriptionState['stats'] = [
      { label: t('model.statNumberOfGroups'), value: this.points.length },
      {
        label: t('model.statGroups'),
        value: this.points.map((_, i) => this.groupNameAt(i)).join(', '),
      },
    ];

    if (this.points.length > 0) {
      // How far a walk along one ridge is. Groups are not obliged to share a
      // sample grid -- this trace exists because they do not -- so a single
      // number would be a claim about every curve that a KDE fitted per group
      // does not support.
      const lengths = this.points.map(row => row.length);
      const fewest = MathUtil.safeMin(lengths);
      const most = MathUtil.safeMax(lengths);
      stats.push({
        label: t('model.statSamplesPerGroup'),
        value: fewest === most ? most : t('model.spanRange', { min: fewest, max: most }),
      });
    }

    // Where each group peaks, which is the ridgeline's headline finding: the
    // chart is drawn so a reader can see the modes march across the axis, or
    // fail to. Reading it by ear otherwise means walking every sample of
    // every group and holding a dozen maxima in mind.
    const modes = this.points
      .map((_, group) => ({ group, mode: this.modeOf(group) }))
      .filter((entry): entry is { group: number; mode: Mode } => entry.mode !== null);

    if (modes.length > 0) {
      // Formatted here rather than left to the description service, which
      // rounds a value that is a number and passes a composed string through
      // untouched. A KDE is evaluated on a `linspace` grid, so these positions
      // are full-precision floats -- `early at 3.2857142857142856` spoken.
      stats.push({
        label: t('model.statPeakOfEachGroup'),
        value: modes
          .map(({ group, mode }) => t('model.nameAtValue', {
            name: this.groupNameAt(group),
            value: defaultFormat(mode.at),
          }))
          .join(listSeparator()),
      });

      // Two groups whose peaks sit at the same place have the same typical
      // value however different their spread, and a reader comparing shapes
      // wants to know which it is.
      const latest = modes.reduce((a, b) => (a.mode.at > b.mode.at ? a : b));
      const earliest = modes.reduce((a, b) => (a.mode.at < b.mode.at ? a : b));
      if (latest.mode.at !== earliest.mode.at) {
        stats.push({
          label: t('model.statPeaksSpan'),
          value: t('model.spanRange', {
            min: defaultFormat(earliest.mode.at),
            max: defaultFormat(latest.mode.at),
          }),
        });
      }

      // Which ridge is tallest -- the other half of the question this chart is
      // drawn for, and the half the positions above cannot answer. The pitch
      // is scaled across the whole chart so that half is answerable by ear at
      // all, but only by walking every sample of every group to find it.
      //
      // The height is named by the axis it is read on, as the announcements
      // and the table name it: a ridgeline of TensorBoard histograms measures
      // counts, and its tallest count was called a "peak density".
      const tallest = modes.reduce((a, b) =>
        (a.mode.density > b.mode.density ? a : b));
      stats.push({
        label: t('model.statTallestRidge'),
        value: t('model.ridgelinePeakDensity', {
          group: this.groupNameAt(tallest.group),
          label: this.densityLabel,
          density: defaultFormat(tallest.mode.density),
        }),
      });
    }

    const headers = [this.groupLabel, this.xAxis, this.densityLabel];
    const allRows: (string | number)[][] = this.points.flatMap((row, group) =>
      row.map((point, col) => [
        this.groupNameAt(group),
        Number(point.y),
        this.densities[group][col],
      ]));

    const rows = allRows.slice(0, MAX_DESCRIPTION_TABLE_ROWS);
    if (allRows.length > rows.length) {
      // A KDE is conventionally evaluated on 512 grid points per group, so ten
      // groups make five thousand rows of an estimator's evaluation grid. Said
      // rather than silently done, the way `ScatterTrace` says it: the dialog
      // prints the row count it is given.
      stats.push({
        label: t('model.statTableRows'),
        value: t('model.statTableRowsFirstOf', { shown: rows.length, total: allRows.length }),
      });
    }

    // The groups stack down y and the value they were measured at sits on x,
    // the same pair the headers above are named from. The density is the
    // estimator's own output -- the z label only heads the column, it is not
    // an axis the curve was read off -- so it keeps the dialog's rounding.
    const columnAxes: DescriptionState['dataTable']['columnAxes'] = [
      'y',
      'x',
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
   * Where a group's density is highest, and how high.
   *
   * Both, because the position alone answers only half of "which distribution
   * is tallest, and where" -- and the scan had the density in hand and threw
   * it away.
   *
   * @param group - Which curve
   * @returns The mode, or null when the curve carries no density
   */
  private modeOf(group: number): Mode | null {
    const densities = this.densities[group];
    const positions = this.positions[group];
    if (densities === undefined || densities.length === 0) {
      return null;
    }

    let best: Mode | null = null;
    for (let index = 0; index < densities.length; index++) {
      const density = densities[index];
      if (Number.isFinite(density) && (best === null || density > best.density)) {
        best = { at: positions[index], density };
      }
    }
    return best === null || !Number.isFinite(best.at) ? null : best;
  }

  /**
   * Finds the group whose drawn curve is nearest a pointer position.
   *
   * Measured once per group rather than once per sample: a ridgeline draws
   * one curve per group, and its markers say nothing a pointer over the
   * curve could choose between that the curve does not. Measuring them is a
   * layout read apiece, taken on every `pointermove`.
   *
   * The sample the pointer resolves to is therefore the group's first, as it
   * has always been.
   *
   * @param x - Horizontal pointer position
   * @param y - Vertical pointer position
   * @returns The nearest sample, or null when nothing is resolvable
   */
  protected findNearestPoint(x: number, y: number): NearestPoint | null {
    let nearest: NearestPoint | null = null;
    let nearestDistance = Number.POSITIVE_INFINITY;

    for (let row = 0; row < this.ridges.length; row++) {
      const element = this.ridges[row];
      if (!element) {
        continue;
      }

      const box = element.getBoundingClientRect();
      const centerX = box.left + box.width / 2;
      const centerY = box.top + box.height / 2;
      const distance = (centerX - x) ** 2 + (centerY - y) ** 2;
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearest = { element, row, col: 0, centerX, centerY };
      }
    }

    return nearest;
  }

  /**
   * The peak of the ridge the reader is on and its lowest density, for `]`,
   * `[` and the Go To dialog.
   *
   * Per ridge, as a line chart's are per line: each ridge is one group's
   * curve, walked along, and `]` answers where that group's values bunch
   * most, the peak the description names for each group. `[` goes to where
   * the same curve is thinnest, usually a tail. Every sample holding an
   * extreme is offered, so a tie is walked; a density that is a gap is never
   * one.
   *
   * @returns The targets on the current ridge, or none for a ridge with no
   *   measured density
   */
  public override getExtremaTargets(): ExtremaTarget[] {
    const row = this.row;
    const samples = (this.densities[row] ?? [])
      .map((density, col) => ({ density, col }))
      .filter(({ density }) => Number.isFinite(density));
    if (samples.length === 0) {
      return [];
    }

    const densities = samples.map(({ density }) => density);
    const span = this.valueSpan;
    const at = (extreme: number, type: 'max' | 'min'): ExtremaTarget[] => samples
      .filter(({ density }) => MathUtil.nearlyEqualInRange(density, extreme, span))
      .map(({ density, col }) => ({
        // The raw position, and it again as `xValue`, so the Go To dialog
        // writes it with the x axis's format, as the landing announces it.
        ...extremumAt(
          t(type === 'max' ? 'model.extremaMaxPoint' : 'model.extremaMinPoint'),
          this.positions[row][col],
        ),
        value: density,
        pointIndex: col,
        segment: this.groupNameAt(row),
        type,
        groupIndex: row,
        categoryIndex: col,
        navigationType: 'group',
        xValue: this.positions[row][col],
      }));
    return [
      ...at(MathUtil.safeMax(densities), 'max'),
      ...at(MathUtil.safeMin(densities), 'min'),
    ];
  }

  /**
   * Moves to the sample a target names. A jump, so the value the arrows
   * were holding is let go, as {@link RidgelineTrace.moveToIndex} lets it go.
   *
   * @param target - A target from {@link RidgelineTrace.getExtremaTargets}
   */
  public override navigateToExtrema(target: ExtremaTarget): void {
    if (target.groupIndex !== undefined && target.categoryIndex !== undefined) {
      this.moveToIndex(target.groupIndex, target.categoryIndex);
    }
  }

  /**
   * Every ridge, as the `o` list offers them: by where it is densest, which is
   * also where choosing one lands.
   *
   * @returns The list, or null for fewer than two
   */
  public override getObjectList(): ChartObjectList | null {
    const label = t('model.objectMeasureDensest');
    return buildObjectList({
      count: counter('model.objectGroupsOne', 'model.objectGroupsMany'),
      items: this.points.flatMap((line, row) => {
        if (line.length === 0) {
          return [];
        }
        const densities = this.densities[row];
        const peak = densities.reduce((best, density, col) => (density > densities[best] ? col : best), 0);
        return [{
          label: this.groupNameAt(row),
          row,
          col: !this.isInitialEntry && row === this.row ? this.col : peak,
          value: { label, value: this.positions[row][peak], axis: 'x' as const },
        }];
      }),
      measures: [valueMeasure(label)],
    });
  }
}
