import type { BoxplotSectionType } from '@type/boxplotSection';
import type { ExtremaTarget } from '@type/extrema';
import type { BoxPoint, BoxSelector, MaidrLayer, ViolinOptions } from '@type/grammar';
import type { Movable, MovableDirection } from '@type/movable';
import type { XValue } from '@type/navigation';
import type { ChartObjectList } from '@type/objectList';
import type { AudioState, AxisType, BrailleState, DescriptionState, TextState } from '@type/state';
import type { Edge, LineRequest, MarkerPaint, WhiskerRequest } from '@util/svg';
import type { Dimension, NearestPoint } from './abstract';
import { BoxplotSection, boxSectionLabel } from '@type/boxplotSection';
import { Orientation } from '@type/grammar';
import { t } from '@util/i18n';
import { MathUtil } from '@util/math';
import { buildObjectList, counter, valueMeasure } from '@util/objectList';
import { Svg } from '@util/svg';
import { watchViewport } from '@util/viewport';
import { AbstractTrace } from './abstract';
import { extremeStat, groupNameAt, isHigher, isLower, whiskerEndTargets } from './boxExtremes';
import { MovableGrid } from './movable';

/**
 * Concrete trace for violin box (summary statistics) layers.
 *
 * This is the box-plot overlay that sits inside a violin plot, showing
 * configurable summary statistics (median, mean, extrema)
 * controlled by ViolinOptions from the backend.
 * Outliers are excluded — violin plots do not produce outliers.
 *
 * Data layout depends on orientation:
 *   - Vertical: boxValues[section][violinIndex] — row=section, col=violin
 *   - Horizontal: boxValues[violinIndex][section] — row=violin, col=section
 *
 * Navigation:
 *   - FORWARD/BACKWARD = switch between violins (resets to MIN section)
 *   - UPWARD/DOWNWARD = traverse between sections within a violin
 *
 * Extends AbstractTrace directly (no BoxTrace dependency).
 */
export class ViolinBoxTrace extends AbstractTrace {
  /**
   * `[` and `]` go to the lowest minimum and the highest maximum, and the Go
   * To dialog lists both: see {@link ViolinBoxTrace.getExtremaTargets}.
   */
  protected readonly supportsExtrema = true;
  protected readonly movable: Movable;

  private readonly points: BoxPoint[];
  private readonly boxValues: (number[] | number)[][];
  protected readonly highlightValues: (SVGElement[] | SVGElement)[][] | null;

  /**
   * The inner box as the chart drew it, with a whisker between each cap and
   * the box. The highlight is built from the box's edges; see the same list
   * on the box trace for why a renderer wants the shape instead.
   */
  private readonly geometry: SVGElement[] = [];

  /**
   * The whisker each of this trace's whisker markers stands for, so that
   * high contrast paints the whisker as a mark: the markers are no copies,
   * and the pairing of a copy with the element before it finds none.
   */
  private readonly whiskerMarkedBy = new WeakMap<SVGElement, SVGElement>();

  protected highlightCenters:
    | { x: number; y: number; row: number; col: number; element: SVGElement }[]
    | null;

  /**
   * Whether a scroll or resize has moved the boxes since they were measured.
   *
   * `highlightCenters` holds viewport coordinates, and the pointer positions
   * they are compared against are always current -- so a page, or a container
   * the chart sits in, scrolling underneath leaves every centre off by
   * however far the chart moved, and the guidance beep points at a section
   * that is no longer there. Rebuilding on the next hover rather than on the
   * event keeps a scroll itself free of layout reads.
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

  private readonly orientation: Orientation;
  private readonly sections: BoxplotSectionType[];
  private readonly violinOptions: ViolinOptions;

  private readonly min: number;
  private readonly max: number;

  /** Cached index of MIN section for quick access during navigation. */
  private readonly minSectionIndex: number;

  constructor(layer: MaidrLayer) {
    super(layer);

    this.violinOptions = layer.violinOptions ?? {};
    this.orientation = layer.orientation ?? Orientation.VERTICAL;

    // For horizontal orientation, reverse points to match visual order
    if (this.orientation === Orientation.HORIZONTAL) {
      this.points = [...(layer.data as BoxPoint[])].reverse();
    } else {
      // Copied, like the reversed branch above: `dispose()` truncates the
      // array it holds, and held by reference that would empty the caller's
      // spec, so a figure rebuilt from it came up empty.
      this.points = [...(layer.data as BoxPoint[])];
    }

    // Build sections based on violin options
    const { sections, accessors } = this.buildViolinSections();
    this.sections = sections;
    this.boxValues = this.computeBoxValues(accessors);

    // Compute min/max, filtering NaN values
    const flatValues = this.boxValues.map(row =>
      row.flatMap(cell => (Array.isArray(cell) ? cell : [cell])),
    ).map(row => row.filter(v => !Number.isNaN(v)));
    this.min = MathUtil.minFrom2D(flatValues);
    this.max = MathUtil.maxFrom2D(flatValues);

    this.highlightValues = this.mapToSvgElements(layer.selectors as BoxSelector[]);
    if (this.orientation === Orientation.HORIZONTAL) {
      this.highlightValues?.reverse();
    }
    // Left for the first hover to measure. `highlightCentersDirty` starts
    // true, so findNearestPoint builds them the same way it does after a
    // scroll.
    this.highlightCenters = null;

    this.movable = new MovableGrid<number[] | number>(this.boxValues, { row: 0 });

    // Cache MIN section index (always 0 since outliers are excluded)
    const minIdx = this.sections.indexOf(BoxplotSection.MIN);
    this.minSectionIndex = minIdx >= 0 ? minIdx : 0;
  }

  /**
   * Build sections and accessors based on ViolinOptions.
   * Always includes: MIN, Q1, Q3.
   * Conditionally adds: Q2 (median), MEAN, MAX based on options.
   * Outliers are excluded — violin plots do not produce outliers.
   */
  private buildViolinSections(): {
    sections: BoxplotSectionType[];
    accessors: ((p: BoxPoint) => number | number[])[];
  } {
    const sections: BoxplotSectionType[] = [BoxplotSection.MIN];
    const accessors: ((p: BoxPoint) => number | number[])[] = [
      (p: BoxPoint) => p.min,
    ];

    // Q1 (25%) — always included as core box plot statistic
    sections.push(BoxplotSection.Q1);
    accessors.push((p: BoxPoint) => p.q1);

    // showMedian defaults to true if not specified
    if (this.violinOptions.showMedian !== false) {
      sections.push(BoxplotSection.Q2);
      accessors.push((p: BoxPoint) => p.q2);
    }

    // showMean defaults to false if not specified
    if (this.violinOptions.showMean === true) {
      sections.push(BoxplotSection.MEAN);
      accessors.push((p: BoxPoint) => p.mean ?? Number.NaN);
    }

    // Q3 (75%) — always included as core box plot statistic
    sections.push(BoxplotSection.Q3);
    accessors.push((p: BoxPoint) => p.q3);

    // showExtrema defaults to true
    if (this.violinOptions.showExtrema !== false) {
      sections.push(BoxplotSection.MAX);
      accessors.push((p: BoxPoint) => p.max);
    }

    return { sections, accessors };
  }

  /**
   * Compute box values array based on section accessors and orientation.
   */
  private computeBoxValues(
    sectionAccessors: ((p: BoxPoint) => number | number[])[],
  ): (number[] | number)[][] {
    if (this.orientation === Orientation.HORIZONTAL) {
      return this.points.map(point =>
        sectionAccessors.map(accessor => accessor(point)),
      );
    }
    // Vertical: [sections][positions]
    return sectionAccessors.map(accessor =>
      this.points.map(point => accessor(point)),
    );
  }

  /**
   * Gets the description state for the violin box trace.
   * @returns The description state containing chart metadata and data table
   */
  public get description(): DescriptionState {
    // The chart's own noun in both layers of a violin: this layer and the KDE
    // layer beside it counted the same violins under two different words, in
    // adjacent tabs of the same dialog.
    const violinNames = this.points
      .map(point => (point.z ?? point.fill))
      .filter((name): name is string => typeof name === 'string' && name.trim() !== '')
      .map(name => name.trim());

    const stats: DescriptionState['stats'] = [
      { label: t('model.statNumberOfViolins'), value: this.points.length },
      ...(violinNames.length > 0
        ? [{ label: t('model.statViolinNames'), value: violinNames.join(', ') }]
        : []),
      { label: t('model.statSections'), value: this.sections.map(boxSectionLabel).join(', ') },
      ...this.rangeStats(),
    ];

    const isHorizontal = this.orientation === Orientation.HORIZONTAL;
    // The authored label for whichever axis carries the categories, read off
    // the layer rather than through `this.xAxis` so the 'X'/'Y' placeholders
    // `named()` substitutes do not become a column heading.
    const categorical = isHorizontal
      ? this.layer.axes?.y?.label
      : this.layer.axes?.x?.label;
    const headers = [
      categorical?.trim() ? categorical.trim() : t('model.nounViolin'),
      ...this.sections.map(boxSectionLabel),
    ];

    const rows: DescriptionState['dataTable']['rows'] = this.points.map((point, pointIdx) => {
      const sectionValues = this.sections.map((_, sectionIdx) => {
        const value = isHorizontal
          ? this.boxValues[pointIdx]?.[sectionIdx]
          : this.boxValues[sectionIdx]?.[pointIdx];
        return value ?? '';
      });
      // Not `point.z`: the violin bindings emit `fill` and no `z`, so every
      // cell of this column was blank on the shipped violin example.
      return [groupNameAt(this.points, pointIdx, 'model.nounViolin'), ...sectionValues];
    });

    // The violin column sits on whichever axis carries the categories and
    // every section column on the other one, so a layer that formats its
    // values -- or names its categories through a format function -- reads the
    // same way here as it does when the reader walks the box.
    const columnAxes: DescriptionState['dataTable']['columnAxes'] = [
      isHorizontal ? 'y' : 'x',
      ...this.sections.map<AxisType>(() => (isHorizontal ? 'x' : 'y')),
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
   * Builds the range rows of the summary.
   *
   * Each violin carries its own ends, so a single chart-wide Min/Max pair reads
   * as though a chart of several violins had one minimum and one maximum. Each
   * extreme is instead attributed to the violin it came from, and the per-group
   * breakdown is left to the data table below.
   *
   * Only sections the violin actually draws get a row. The minimum is always
   * drawn, but the maximum rides on `showExtrema`, and naming a maximum the
   * user cannot navigate to would describe a section that is not there.
   *
   * @returns The range rows, minus any whose section this violin omits.
   */
  private rangeStats(): DescriptionState['stats'] {
    // Nothing to describe, and `extremeStat`'s singular branch would otherwise
    // emit "Minimum: missing" for a chart with no violins at all.
    if (this.points.length === 0) {
      return [];
    }

    const stats = [
      extremeStat(
        this.points,
        { single: 'model.statMinimum', grouped: 'model.statLowestMinimum' },
        p => p.min,
        isLower,
      ),
    ];

    if (this.sections.includes(BoxplotSection.MAX)) {
      stats.push(extremeStat(
        this.points,
        { single: 'model.statMaximum', grouped: 'model.statHighestMaximum' },
        p => p.max,
        isHigher,
      ));
    }

    return stats;
  }

  public override dispose(): void {
    this.stopViewportWatch();

    // The whiskers built for the box's shape are MAIDR's own and in no
    // highlight value, which is all the parent's disposal removes. Left on
    // the page, a violin's box gained a set of hidden whisker lines every
    // time the chart took focus and the trace was built again.
    for (const part of this.geometry) {
      if (Svg.isOwned(part)) {
        part.remove();
      }
    }
    this.geometry.length = 0;

    this.points.length = 0;
    this.sections.length = 0;
    super.dispose();
  }

  /**
   * The violins holding the highest maximum and the lowest minimum, for `]`,
   * `[` and the Go To dialog: the extremes the description's range rows
   * name, so the keys land where the summary says they are.
   *
   * A violin drawn without its extrema has no maximum section, and the
   * description names no maximum, so `]` has nothing to go to there either.
   * The minimum is always drawn. Every violin holding an extreme is offered,
   * so a tie is walked.
   *
   * @returns The targets, or none for a plot with no measured extremes
   */
  public override getExtremaTargets(): ExtremaTarget[] {
    const single = this.points.length === 1;
    const cellOf = (section: BoxplotSectionType) => (violin: number): [number, number] => {
      const index = this.sections.indexOf(section);
      return this.orientation === Orientation.HORIZONTAL ? [violin, index] : [index, violin];
    };
    const span = this.valueSpan;
    const highest = this.sections.includes(BoxplotSection.MAX)
      ? whiskerEndTargets(
          this.points,
          'max',
          t(single ? 'model.statMaximum' : 'model.statHighestMaximum'),
          'model.nounViolin',
          cellOf(BoxplotSection.MAX),
          span,
        )
      : [];
    return [
      ...highest,
      ...whiskerEndTargets(
        this.points,
        'min',
        t(single ? 'model.statMinimum' : 'model.statLowestMinimum'),
        'model.nounViolin',
        cellOf(BoxplotSection.MIN),
        span,
      ),
    ];
  }

  /**
   * Moves to the section a target names.
   *
   * @param target - A target from {@link ViolinBoxTrace.getExtremaTargets}
   */
  public override navigateToExtrema(target: ExtremaTarget): void {
    if (target.groupIndex !== undefined && target.categoryIndex !== undefined) {
      this.moveToIndex(target.groupIndex, target.categoryIndex);
    }
  }

  protected get values(): (number[] | number)[][] {
    return this.boxValues;
  }

  protected get dimension(): Dimension {
    // boxValues is orientation-normalized (row = navigation row, col =
    // navigation col), so rows/cols map directly to its shape.
    return {
      rows: this.boxValues.length,
      cols: this.boxValues[this.row]?.length ?? 0,
    };
  }

  // ── Navigation ──────────────────────────────────────────────────────

  protected handleInitialEntry(): void {
    this.isInitialEntry = false;
    const minSectionIndex = this.minSectionIndex;
    if (this.orientation === Orientation.VERTICAL) {
      this.row = Math.min(minSectionIndex, this.boxValues.length - 1);
      this.col = 0;
    } else {
      this.row = 0;
      this.col = Math.min(minSectionIndex, this.boxValues[0]?.length ?? 1);
    }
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

    const minSectionIndex = this.minSectionIndex;

    if (this.orientation === Orientation.VERTICAL) {
      // col = violin index, row = section index
      if (direction === 'FORWARD') {
        this.col += 1;
        this.row = minSectionIndex;
      } else if (direction === 'BACKWARD') {
        this.col -= 1;
        this.row = minSectionIndex;
      } else {
        // UPWARD/DOWNWARD navigate between sections
        return super.moveOnce(direction);
      }
    } else {
      // row = violin index, col = section index
      if (direction === 'UPWARD') {
        this.row += 1;
        this.col = minSectionIndex;
      } else if (direction === 'DOWNWARD') {
        this.row -= 1;
        this.col = minSectionIndex;
      } else {
        // FORWARD/BACKWARD navigate between sections
        return super.moveOnce(direction);
      }
    }

    this.updateVisualPointPosition();
    this.notifyStateUpdate();
    return true;
  }

  // ── Audio ───────────────────────────────────────────────────────────

  protected get audio(): AudioState {
    const isHorizontal = this.orientation === Orientation.HORIZONTAL;
    const value = this.boxValues[this.row][this.col];
    const index = isHorizontal ? this.col : this.row;

    const panning = Array.isArray(value)
      ? value.length === 0 ? index : value[value.length - 1] - this.min
      : Number.isNaN(value) ? index : value - this.min;

    return {
      freq: {
        min: this.min,
        max: this.max,
        raw: this.boxValues[this.row][this.col],
      },
      // Stereo position follows the on-screen x: on a vertical layout that is
      // the box (the column), not the section (the row) being climbed.
      panning: {
        x: isHorizontal ? panning : this.col,
        y: isHorizontal ? this.row : panning,
        rows: isHorizontal ? this.boxValues.length : this.max - this.min,
        cols: isHorizontal ? this.max - this.min : (this.boxValues[this.row]?.length ?? 1),
      },
    };
  }

  // ── Text ────────────────────────────────────────────────────────────

  protected get text(): TextState {
    const isHorizontal = this.orientation === Orientation.HORIZONTAL;
    const point = isHorizontal ? this.points[this.row] : this.points[this.col];

    const mainLabel = isHorizontal ? this.yAxis : this.xAxis;
    const section = boxSectionLabel(
      isHorizontal ? this.sections[this.col] : this.sections[this.row],
    );

    const crossLabel = isHorizontal ? this.xAxis : this.yAxis;
    const crossValue = this.boxValues[this.row][this.col];

    return {
      main: { label: mainLabel, value: point.z ?? point.fill },
      cross: { label: crossLabel, value: crossValue },
      section,
      mainAxis: isHorizontal ? 'y' : 'x',
      crossAxis: isHorizontal ? 'x' : 'y',
    };
  }

  // ── Braille ─────────────────────────────────────────────────────────

  protected get braille(): BrailleState {
    const isHorizontal = this.orientation === Orientation.HORIZONTAL;
    const row = isHorizontal ? this.row : this.col;
    const col = isHorizontal ? this.col : this.row;

    return {
      empty: false,
      id: this.id,
      values: this.points,
      min: this.min,
      max: this.max,
      row,
      col,
    };
  }

  // ── Layer switching ─────────────────────────────────────────────────

  /**
   * Returns the violin index for layer switching.
   */
  public override getCurrentXValue(): XValue | null {
    if (this.orientation === Orientation.VERTICAL) {
      return this.col >= 0 ? this.col : null;
    }
    return this.row >= 0 ? this.row : null;
  }

  /**
   * Moves to a violin index, resetting to MIN section.
   */
  public override moveToXValue(xValue: XValue): boolean {
    if (this.isInitialEntry) {
      this.handleInitialEntry();
    }

    if (typeof xValue !== 'number') {
      return false;
    }

    const violinIndex = Math.floor(xValue);
    const values = this.values;
    const minSectionIndex = this.minSectionIndex;

    if (this.orientation === Orientation.VERTICAL) {
      const numViolins = values.length > 0 ? values[0].length : 0;
      if (violinIndex < 0 || violinIndex >= numViolins) {
        return false;
      }
      const currentViolin = this.col;
      this.col = violinIndex;
      if (violinIndex !== currentViolin) {
        this.row = minSectionIndex;
      }
    } else {
      if (violinIndex < 0 || violinIndex >= values.length) {
        return false;
      }
      const currentViolin = this.row;
      this.row = violinIndex;
      if (violinIndex !== currentViolin) {
        this.col = minSectionIndex;
      }
    }

    this.updateVisualPointPosition();
    this.notifyStateUpdate();
    return true;
  }

  /**
   * Returns the current Y value from the box plot section.
   */
  public getCurrentYValue(): number | null {
    const values = this.values;
    if (this.orientation === Orientation.VERTICAL) {
      if (this.row >= 0 && this.row < values.length && this.col >= 0) {
        const rowValues = values[this.row];
        if (Array.isArray(rowValues) && this.col < rowValues.length) {
          const value = rowValues[this.col];
          if (Array.isArray(value)) {
            return value.length > 0 ? value[0] : null;
          }
          return typeof value === 'number' ? value : null;
        }
      }
    } else {
      if (this.row >= 0 && this.row < values.length && this.col >= 0) {
        const rowValues = values[this.row];
        if (Array.isArray(rowValues) && this.col < rowValues.length) {
          const value = rowValues[this.col];
          if (Array.isArray(value)) {
            return value.length > 0 ? value[0] : null;
          }
          return typeof value === 'number' ? value : null;
        }
      }
    }
    return null;
  }

  /**
   * Moves to a specific violin (X) and finds the closest section matching Y value.
   */
  public moveToXAndYValue(xValue: XValue, yValue: number): boolean {
    if (this.isInitialEntry) {
      this.isInitialEntry = false;
    }

    if (typeof xValue !== 'number') {
      return false;
    }

    const violinIndex = Math.floor(xValue);
    const values = this.values;
    const minSectionIndex = this.minSectionIndex;

    if (this.orientation === Orientation.VERTICAL) {
      const numViolins = values.length > 0 ? values[0].length : 0;
      if (violinIndex < 0 || violinIndex >= numViolins) {
        return false;
      }
      this.col = violinIndex;

      // Find section (row) closest to yValue
      let closestRow = minSectionIndex;
      let minDistance = Infinity;
      for (let row = 0; row < values.length; row++) {
        const rowValues = values[row];
        if (Array.isArray(rowValues) && violinIndex < rowValues.length) {
          const value = rowValues[violinIndex];
          if (Array.isArray(value)) {
            for (const v of value) {
              if (typeof v === 'number') {
                const distance = Math.abs(v - yValue);
                if (distance < minDistance) {
                  minDistance = distance;
                  closestRow = row;
                }
              }
            }
          } else if (typeof value === 'number') {
            const distance = Math.abs(value - yValue);
            if (distance < minDistance) {
              minDistance = distance;
              closestRow = row;
            }
          }
        }
      }
      this.row = closestRow;
    } else {
      if (violinIndex < 0 || violinIndex >= values.length) {
        return false;
      }
      this.row = violinIndex;

      // Find section (col) closest to yValue
      let closestCol = minSectionIndex;
      let minDistance = Infinity;
      const rowValues = values[violinIndex];
      if (Array.isArray(rowValues)) {
        for (let col = 0; col < rowValues.length; col++) {
          const value = rowValues[col];
          if (Array.isArray(value)) {
            for (const v of value) {
              if (typeof v === 'number') {
                const distance = Math.abs(v - yValue);
                if (distance < minDistance) {
                  minDistance = distance;
                  closestCol = col;
                }
              }
            }
          } else if (typeof value === 'number') {
            const distance = Math.abs(value - yValue);
            if (distance < minDistance) {
              minDistance = distance;
              closestCol = col;
            }
          }
        }
      }
      this.col = closestCol;
    }

    this.updateVisualPointPosition();
    this.notifyStateUpdate();
    return true;
  }

  // ── SVG highlight ───────────────────────────────────────────────────

  /**
   * The elements whose geometry is the inner box as the chart drew it. Empty
   * when the selectors did not resolve, so a caller can fall back in one check.
   */
  public getGeometryElements(): SVGElement[] {
    return [...this.geometry];
  }

  /**
   * Records one inner box's drawn shape. See {@link geometry}.
   * @param original - The chart's own elements for the box
   * @param original.min - The lower cap
   * @param original.max - The upper cap
   * @param original.iq - The box body
   * @param original.q2 - The median
   * @param original.mean - The mean marker, where the chart drew one
   * @param original.q1Direct - The lower quartile, where the chart drew it
   * @param original.q3Direct - The upper quartile, where the chart drew it
   * @param whiskers - The box's whiskers, drawn in Phase 1.5, lower cap
   *   first; the ones that could not be drawn are already left out
   */
  private offerGeometry(
    original: {
      min: SVGElement | null;
      max: SVGElement | null;
      iq: SVGElement | null;
      q2: SVGElement | null;
      mean: SVGElement | null;
      q1Direct: SVGElement | null;
      q3Direct: SVGElement | null;
    },
    whiskers: readonly SVGElement[],
  ): void {
    const parts = new Set<SVGElement>();
    for (const part of [
      original.iq,
      original.q1Direct,
      original.q3Direct,
      original.q2,
      original.mean,
      original.min,
      original.max,
    ]) {
      if (part !== null) {
        parts.add(part);
      }
    }
    // The whiskers go in beside the box here rather than when they were
    // built, so that where the inner box is drawn as one element the hidden
    // clones stand between it and its whiskers, as they did when each whisker
    // was drawn at this point.
    for (const whisker of whiskers) {
      if (original.iq !== null) {
        Svg.insertDerived(original.iq, whisker);
      }
      parts.add(whisker);
    }
    this.geometry.push(...parts);
  }

  private mapToSvgElements(
    selectors: BoxSelector[] | undefined,
  ): (SVGElement[] | SVGElement)[][] | null {
    if (!selectors || selectors.length !== this.points.length) {
      return null;
    }

    const isVertical = this.orientation === Orientation.VERTICAL;
    const svgElements = new Array<Array<SVGElement[] | SVGElement>>();

    if (isVertical) {
      for (let i = 0; i < this.sections.length; i++) {
        svgElements.push(Array.from({ length: selectors.length }));
      }
    }

    // Phase 1: Collect all original elements without cloning
    const originals: Array<{
      min: SVGElement | null;
      max: SVGElement | null;
      iq: SVGElement | null;
      q2: SVGElement | null;
      mean: SVGElement | null;
      q1Direct: SVGElement | null;
      q3Direct: SVGElement | null;
    }> = [];

    selectors.forEach((selector) => {
      const minOriginal = Svg.selectElement(selector.min, false);
      const maxOriginal = Svg.selectElement(selector.max, false);
      const iqOriginal = Svg.selectElement(selector.iq, false);
      const q2Original = Svg.selectElement(selector.q2, false);
      const meanOriginal = selector.mean ? Svg.selectElement(selector.mean, false) : null;

      // Direct Q1/Q3 selectors bypass iq edge derivation, as on BoxTrace:
      // seaborn's `inner="quart"` draws the quartiles as lines of their own
      // and no element spanning them, so py-maidr leaves `iq` empty and
      // names the lines here.
      const q1DirectOriginal = selector.q1 ? Svg.selectElement(selector.q1, false) : null;
      const q3DirectOriginal = selector.q3 ? Svg.selectElement(selector.q3, false) : null;

      originals.push({
        min: minOriginal,
        max: maxOriginal,
        iq: iqOriginal,
        q2: q2Original,
        mean: meanOriginal,
        q1Direct: q1DirectOriginal,
        q3Direct: q3DirectOriginal,
      });
    });

    // Phase 1.5: measure and build everything that has to be measured, for
    // every box at once, for the reason given on `Svg.buildLineElements` --
    // drawing a box at a time put each box's measurements straight after the
    // previous box's inserts, so the chart was laid out again before each:
    // measured at 4 forced layouts per box, 120 over 30 boxes, and paid again
    // on every live-data rebuild.
    //
    // Nothing is inserted here. The lines come back detached and Phase 2 puts
    // them in where the one-at-a-time code did, because a violin whose inner
    // box is one element -- Plotly names one `<path>` as `min`, `iq`, `q2`
    // and `max` -- would otherwise have its hidden clones land directly after
    // that element instead of behind the derived lines, and
    // `getAllOriginalElements` pairs clone to original by
    // `previousElementSibling`.
    //
    // Check if IQR direction should be reversed (for gridSVG vertical plots
    // where scale(1,-1) Y-flip inverts getBBox top/bottom edges).
    const isIqrReversed = this.layer.domMapping?.iqrDirection === 'reverse';
    const edgeRequests: LineRequest[] = [];
    const edgeOwners: number[] = [];
    originals.forEach((original, boxIdx) => {
      // Direct Q1/Q3 selectors bypass iq edge derivation, so the box is not
      // measured for edges nothing would read.
      if ((original.q1Direct && original.q3Direct) || !original.iq) {
        return;
      }
      const [q1Edge, q3Edge]: [Edge, Edge] = isVertical
        ? (isIqrReversed ? ['top', 'bottom'] : ['bottom', 'top'])
        : ['left', 'right'];
      edgeRequests.push(
        { box: original.iq, edge: q1Edge },
        { box: original.iq, edge: q3Edge },
      );
      edgeOwners.push(boxIdx);
    });
    const edges = Svg.buildLineElements(edgeRequests);
    const derivedEdges = new Map<number, [SVGElement, SVGElement]>();
    edgeOwners.forEach((boxIdx, request) => {
      derivedEdges.set(boxIdx, [edges[request * 2], edges[request * 2 + 1]]);
    });

    // The lower cap's whisker then the upper cap's, box by box, which is the
    // order `getGeometryElements` reports them in and the order
    // `offerGeometry` inserts them in.
    const whiskerRequests: WhiskerRequest[] = [];
    const whiskerOwners: number[] = [];
    originals.forEach((original, boxIdx) => {
      if (original.iq === null) {
        return;
      }
      for (const cap of [original.min, original.max]) {
        if (cap === null) {
          continue;
        }
        whiskerRequests.push({ cap, body: original.iq, vertical: isVertical });
        whiskerOwners.push(boxIdx);
      }
    });
    const whiskers = Svg.buildWhiskerElements(whiskerRequests);
    const whiskersByBox: SVGElement[][] = originals.map(() => []);
    whiskerOwners.forEach((boxIdx, request) => {
      const whisker = whiskers[request];
      if (whisker !== null) {
        whiskersByBox[boxIdx].push(whisker);
      }
    });

    // Measured here with the rest, before anything is inserted, and the
    // markers' paint read with them; see `whiskerEnds`.
    const shared = originals.map(original => ViolinBoxTrace.sharedWhisker(original, isVertical, isIqrReversed));
    const showMax = this.violinOptions.showExtrema !== false;

    // Phase 2: Clone elements
    originals.forEach((original, boxIdx) => {
      // The maximum is made only where it is read: one made and not read is
      // in no highlight value, and stayed on the page after `dispose()`.
      const whisker = shared[boxIdx];
      let min: SVGElement;
      let max: SVGElement | null;
      if (whisker !== null) {
        const markers = Svg.createCircleElements(whisker.ends.slice(0, showMax ? 2 : 1), whisker.element, whisker.paint);
        // A box Plotly draws as one path, whiskers and all, is not paired,
        // as it was not before: none of its copies pairs with it either,
        // since the derived edges stand between it and them.
        if (whisker.element !== original.iq) {
          markers.forEach(marker => this.whiskerMarkedBy.set(marker, whisker.element));
        }
        min = markers[0];
        max = markers[1] ?? null;
      } else {
        min = this.cloneElementOrEmpty(original.min);
        max = showMax ? this.cloneElementOrEmpty(original.max) : null;
      }
      const q2 = this.cloneElementOrEmpty(original.q2);
      const mean = this.cloneElementOrEmpty(original.mean);

      // Q1/Q3 are the elements the selectors name for them when they name
      // both, as on BoxTrace. Otherwise they are the IQ box's edges, derived
      // in Phase 1.5 and inserted here, after this box's clones, where
      // deriving them one at a time used to insert them.
      const derived = derivedEdges.get(boxIdx);
      let q1: SVGElement;
      let q3: SVGElement;
      if (original.q1Direct && original.q3Direct) {
        q1 = this.cloneElementOrEmpty(original.q1Direct);
        q3 = this.cloneElementOrEmpty(original.q3Direct);
      } else if (derived && original.iq) {
        [q1, q3] = derived;
        Svg.insertDerived(original.iq, q1, q3);
      } else {
        q1 = Svg.createEmptyElement('line');
        q3 = Svg.createEmptyElement('line');
      }

      this.offerGeometry(original, whiskersByBox[boxIdx]);

      // Build sections array matching this.sections (no outlier sections)
      const sectionElements: (SVGElement[] | SVGElement)[] = [];

      // MIN
      sectionElements.push(min);

      // Q1 (25%) — always included
      sectionElements.push(q1);

      // Q2 (median) - only if showMedian !== false
      if (this.violinOptions.showMedian !== false) {
        sectionElements.push(q2);
      }

      // MEAN - only if showMean === true
      if (this.violinOptions.showMean === true) {
        sectionElements.push(mean);
      }

      // Q3 (75%) — always included
      sectionElements.push(q3);

      // MAX - only if showExtrema !== false
      if (max !== null) {
        sectionElements.push(max);
      }

      if (isVertical) {
        sectionElements.forEach((section, sectionIdx) => {
          svgElements[sectionIdx][boxIdx] = section;
        });
      } else {
        svgElements.push(sectionElements);
      }
    });

    return svgElements;
  }

  /**
   * The whisker a box's minimum and maximum both name, measured, with the
   * paint its markers take, read before anything is inserted.
   *
   * @param original - The box's own elements
   * @param original.min - Its minimum's element
   * @param original.max - Its maximum's element
   * @param isVertical - Whether the violin stands upright
   * @param isReversed - Whether its axis runs downwards in the element's
   *   own coordinates
   * @returns The whisker, its two ends and its paint, or null where the
   *   minimum and maximum name different elements, or the whisker cannot be
   *   measured
   */
  private static sharedWhisker(
    original: { min: SVGElement | null; max: SVGElement | null },
    isVertical: boolean,
    isReversed: boolean,
  ): { element: SVGElement; ends: { cx: number; cy: number }[]; paint: MarkerPaint } | null {
    const { min, max } = original;
    if (min === null || min !== max) {
      return null;
    }
    const ends = ViolinBoxTrace.whiskerEnds(min, isVertical, isReversed);
    return ends === null ? null : { element: min, ends, paint: Svg.markerPaintOf(min) };
  }

  /**
   * The whisker a marker of a box's minimum or maximum stands for.
   * @param marker - A marker in this trace's highlight values
   * @returns The whisker, or null for anything else
   */
  protected override originalMarkedBy(marker: SVGElement): SVGElement | null {
    return this.whiskerMarkedBy.get(marker) ?? null;
  }

  /**
   * Where the minimum and the maximum are drawn on a whisker that runs from
   * one to the other.
   *
   * seaborn draws a violin's whiskers as one line from the minimum to the
   * maximum, and Plotly draws the whole inner box as one path, so a chart
   * names the same element for both. Outlined, it showed the reader the
   * whole line whichever end they were reading. The end each is read at is
   * marked instead: the lower end of the line for the minimum and the upper
   * end for the maximum -- the same ends the quartiles' edges are taken
   * from, so a chart whose vertical axis is flipped (`iqrDirection:
   * 'reverse'`) has them swapped -- and the left and right ends on a violin
   * lying on its side.
   *
   * A whisker drawn with a `transform` of its own is left out: its box is
   * measured inside that transform, and the markers go beside it, outside
   * it, so they would stand away from its ends.
   *
   * @param whisker - The element both name
   * @param isVertical - Whether the violin stands upright
   * @param isReversed - Whether its axis runs downwards in the element's
   *   own coordinates
   * @returns The centres of the minimum's and the maximum's markers, in the
   *   coordinates of the element's parent, or null when it cannot be
   *   measured, is transformed, or does not run along the violin
   */
  private static whiskerEnds(
    whisker: SVGElement,
    isVertical: boolean,
    isReversed: boolean,
  ): [{ cx: number; cy: number }, { cx: number; cy: number }] | null {
    const graphic = whisker as Partial<SVGGraphicsElement>;
    if (whisker.hasAttribute('transform') || typeof graphic.getBBox !== 'function') {
      return null;
    }
    // `getBBox` throws on an element the document cannot measure, as Firefox
    // does on one not rendered; the element is then outlined, as before.
    let box: DOMRect;
    try {
      box = graphic.getBBox();
    } catch (error) {
      console.warn('[ViolinBoxTrace] A whisker its minimum and maximum share could not be measured, so both outline all of it:', error);
      return null;
    }
    if (isVertical) {
      if (!(box.height > 0)) {
        return null;
      }
      const cx = box.x + box.width / 2;
      const bottom = { cx, cy: box.y + box.height };
      const top = { cx, cy: box.y };
      return isReversed ? [top, bottom] : [bottom, top];
    }
    if (!(box.width > 0)) {
      return null;
    }
    const cy = box.y + box.height / 2;
    return [{ cx: box.x, cy }, { cx: box.x + box.width, cy }];
  }

  private cloneElementOrEmpty(original: SVGElement | null): SVGElement {
    if (!original) {
      return Svg.createEmptyElement();
    }
    return Svg.cloneHidden(original);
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
        const element = this.highlightValues[row][col];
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

  /**
   * Hover-driven movement is disabled for violin box plots, but pointer
   * guidance still surfaces directional cues toward the nearest element.
   *
   * Parameters retained on the signature (rather than the zero-arg form
   * TypeScript permits) so the override matches the base contract at a
   * glance.
   */
  protected override moveToNearest(
    _x: number,
    _y: number,
    _nearest: NearestPoint,
    _onCurve: boolean,
  ): void {
    // Disabled for violin box plots
  }

  protected override updateVisualPointPosition(): void {
    const { row: safeRow, col: safeCol } = this.getSafeIndices();
    this.row = safeRow;
    this.col = safeCol;
  }

  /**
   * Every violin, as the `o` list offers them: by its median, where the chart
   * draws one, or by how widely its middle half spreads. Choosing one keeps
   * the section the reader is on.
   *
   * @returns The list, or null for fewer than two groups
   */
  public override getObjectList(): ChartObjectList | null {
    const isHorizontal = this.orientation === Orientation.HORIZONTAL;
    const nameOf = this.axisNamer(isHorizontal ? 'y' : 'x');
    // The section the reader is on, or the middle one before they have entered.
    const section = this.isInitialEntry
      ? Math.max(0, this.sections.indexOf(BoxplotSection.Q2))
      : isHorizontal ? this.col : this.row;
    const median = { label: t('model.statMedian'), axis: isHorizontal ? 'x' as const : 'y' as const };
    const showsMedian = this.sections.includes(BoxplotSection.Q2);
    return buildObjectList({
      count: counter('model.objectGroupsOne', 'model.objectGroupsMany'),
      items: this.points.map((point, index) => ({
        label: nameOf(groupNameAt(this.points, index, 'model.nounViolin')),
        row: isHorizontal ? index : section,
        col: isHorizontal ? section : index,
        ...(showsMedian ? { value: { ...median, value: point.q2 } } : {}),
        point,
      })),
      measures: [
        valueMeasure(median.label),
        {
          id: 'interquartile-range',
          label: t('model.statInterquartileRange'),
          axis: median.axis,
          of: ({ point }) => point.q3 - point.q1,
        },
      ],
    });
  }
}
