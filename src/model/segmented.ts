import type { ExtremaTarget } from '@type/extrema';
import type { MaidrLayer, SegmentedPoint } from '@type/grammar';
import type { ChartObjectList } from '@type/objectList';
import type { AxisType, DescriptionState, HighlightState, TextState } from '@type/state';
import type { BinRange } from '@util/binEdges';
import { Orientation, TraceType } from '@type/grammar';
import { segmentedBin } from '@util/binEdges';
import { defaultFormat } from '@util/format';
import { t } from '@util/i18n';
import { MathUtil } from '@util/math';
import { buildObjectList, counter, NO_DATA_FILTER, noDataFilter, sharedFilter, valueMeasure } from '@util/objectList';
import { joinSelectorList, legacyListProblem, warnSelectors } from '@util/selectors';
import { Svg } from '@util/svg';
import { named } from './abstract';
import { AbstractBarPlot, isMeasured, missingText } from './bar';
import { extremumAt } from './extremaTarget';

function sumLabel(): string {
  return t('model.asideSum');
}

/**
 * Whether a cell is one the chart library may have left out of the DOM.
 *
 * The `skipZeros` alignment below counts a gap as a zero, which is what it did
 * before gaps became `NaN` — `Number(null)` was `0`, so both matched the same
 * check. Keeping that reading is deliberate: this path decides which rendered
 * element belongs to which datum, not what a value means, and treating a gap
 * differently here would shift every later highlight in the row by one.
 *
 * @param value - A magnitude from `barValues`
 * @returns True when the cell may have no element of its own
 */
function isDomOmittable(value: number): boolean {
  return value === 0 || !isMeasured(value);
}

export class SegmentedTrace extends AbstractBarPlot<SegmentedPoint> {
  public constructor(layer: MaidrLayer) {
    super(layer, layer.data as SegmentedPoint[][]);
    this.createSummaryLevel();
  }

  private createSummaryLevel(): void {
    const summaryValues = new Array<number>();
    const summaryPoints = new Array<SegmentedPoint>();
    // A producer can emit `[]` rather than `[[]]` for a chart with nothing to
    // stack. There is then no row to read the categories off, and the summary
    // is an empty row like every other.
    const categories = this.barValues[0]?.length ?? 0;
    for (let i = 0; i < categories; i++) {
      // Sum the measured segments only. Adding a gap in would make the total
      // NaN, and NaN spreads: it would seed MathUtil.minMax below and, through
      // safeMin/safeMax over every row, hand the whole chart a NaN pitch range.
      // A category is only a gap in the total when every segment in it is one.
      const segments = this.barValues.map(row => row[i]).filter(isMeasured);
      const sum = segments.length > 0
        ? segments.reduce((total, value) => total + value, 0)
        : Number.NaN;
      summaryValues.push(sum);

      const point = this.orientation === Orientation.VERTICAL
        ? {
            x: this.points[0][i].x,
            y: sum,
            z: sumLabel(),
          }
        : {
            x: sum,
            y: this.points[0][i].y,
            z: sumLabel(),
          };
      summaryPoints.push(point);
    }
    this.points.push(summaryPoints);
    this.barValues.push(summaryValues);

    const { min: summaryMin, max: summaryMax } = MathUtil.minMax(
      summaryValues.filter(isMeasured),
    );
    this.min.push(summaryMin);
    this.max.push(summaryMax);
  }

  /**
   * One row as `[` and `]` rank it: its values as the chart draws them.
   *
   * @param row - Which row
   * @returns The row's values
   */
  protected rankedRow(row: number): number[] {
    return this.barValues[row] ?? [];
  }

  /**
   * Get extrema targets for the current segmented bar plot trace
   * Returns min and max values within the current group the user is navigating
   * @returns Array of extrema targets for navigation
   */
  public override getExtremaTargets(): ExtremaTarget[] {
    const targets: ExtremaTarget[] = [];
    const currentGroup = this.row;

    if (currentGroup < 0 || currentGroup >= this.barValues.length) {
      return targets;
    }

    const groupValues = this.rankedRow(currentGroup);
    if (groupValues.length === 0) {
      return targets;
    }

    const measured = groupValues.filter(isMeasured);
    const groupMin = MathUtil.safeMin(measured);
    const groupMax = MathUtil.safeMax(measured);

    // A row of nothing but gaps leaves the range empty, so safeMin/safeMax
    // return ±Infinity, which indexOf cannot find. There is no extreme to
    // navigate to; offering one would move the cursor to column -1.
    if (!isMeasured(groupMin) || !isMeasured(groupMax)) {
      return targets;
    }

    // One target per bar holding the value, not just the first: two segments
    // of one size are two places a reader can be sent, and `indexOf`'s first
    // match hid the others from the bracket keys and the Go To dialog alike.
    // A plain bar lists its ties this way, and a heatmap each cell holding
    // its extreme, within the same billionth of the layer's range.
    const span = this.valueSpan;
    const indicesAt = (value: number): number[] => {
      const indices: number[] = [];
      for (let index = 0; index < groupValues.length; index++) {
        if (MathUtil.nearlyEqualInRange(groupValues[index], value, span)) {
          indices.push(index);
        }
      }
      return indices;
    };

    const groupLabel = this.getGroupLabel(currentGroup);
    // Inline raw x-value lookup using currentGroup (avoids hidden this.row dependency)
    const xValueAt = (index: number): number | string | undefined => {
      const point = this.points[currentGroup]?.[index];
      if (!point) {
        return undefined;
      }
      return this.orientation === Orientation.VERTICAL ? point.x : point.y;
    };
    const names = {
      max: t('model.extremaMaxGroup', { group: groupLabel }),
      min: t('model.extremaMinGroup', { group: groupLabel }),
    };
    const targetAt = (type: 'max' | 'min', value: number, index: number): ExtremaTarget => ({
      ...extremumAt(names[type], this.getCategoryLabel(index)),
      value,
      pointIndex: index,
      segment: groupLabel,
      type,
      groupIndex: currentGroup,
      categoryIndex: index,
      navigationType: 'group',
      xValue: xValueAt(index),
    });

    // Every maximum, then every minimum, each in category order.
    for (const maxIndex of indicesAt(groupMax)) {
      targets.push(targetAt('max', groupMax, maxIndex));
    }
    for (const minIndex of indicesAt(groupMin)) {
      targets.push(targetAt('min', groupMin, minIndex));
    }

    return targets;
  }

  /**
   * Navigate to a specific extrema target
   * @param target The extrema target to navigate to
   */
  public override navigateToExtrema(target: ExtremaTarget): void {
    // For group-based navigation, stay in same group but move to different category
    if (target.groupIndex !== undefined && target.categoryIndex !== undefined) {
      this.row = target.groupIndex;
      this.col = target.categoryIndex;
    } else {
      // Fallback to point-based navigation
      this.col = target.pointIndex;
    }

    // Use common finalization method
    this.finalizeNavigation();
  }

  /**
   * What the series dimension is called: the layer's z label, or the word
   * the data table has always headed its series column with.
   *
   * Read by every surface that names the dimension -- each move, the
   * position key through the move's state, the table, the extremes -- so
   * they cannot come to disagree. The moves used to read `this.z`, whose
   * fallback is the generic `Level`, so a chart with no z label was read
   * "Level is Below" while its dialog called the same thing `Series`.
   *
   * @returns The z label, or `Series`
   */
  protected get seriesLabel(): string {
    return named(this.layer.axes?.z?.label, t('model.nounSeries'));
  }

  /**
   * What a series is called, in one place, so the summary, the data table,
   * the extremes and the spoken announcement cannot come to disagree.
   *
   * The first point that carries a `z` names the series -- not `row[0]` alone,
   * which loses a series whose leading point is unnamed and, worse, made the
   * category list shorter than the count printed above it. A series that names
   * itself nowhere is numbered, rather than given the literal text
   * `'undefined'`: the dialog blanks that string by design, so the table's
   * whole series column came out empty, and the announcement said the word
   * aloud.
   *
   * Protected so that a chart which names its series its own way, as a
   * diverging bar names its sides, names them that way in what this class
   * builds as well.
   *
   * @param index - Zero-based series index
   * @returns The series name
   */
  protected seriesNameAt(index: number): string {
    return this.points[index]?.find(point => point.z?.trim())?.z?.trim()
      ?? t('model.nounSeriesNumbered', { index: index + 1 });
  }

  /**
   * What the extremes call a series: the name each move announces it under
   * ({@link seriesNameAt}). The Sum row is named the same way, by the word
   * its points carry, which is the word each move reads it by.
   *
   * It read the series' first point alone, so a series whose first point
   * carries no name -- one named on a later point only, or a Victory series
   * given `name=""` -- was "Group 1" in the Go To dialog, counted from zero,
   * while every move announced it as "B" or "Series 2". A first point named
   * with spaces was quoted as them, and the Sum row was "Total" where each
   * move said "Sum".
   *
   * @param groupIndex - Zero-based series index; the last row is the Sum row
   * @returns The label the extremes name the series by
   */
  protected getGroupLabel(groupIndex: number): string {
    return t('model.segmentedGroupNamed', {
      axis: this.getZAxisLabel(),
      value: this.seriesNameAt(groupIndex),
    });
  }

  /**
   * Get a human-readable label for a specific category
   * @param categoryIndex The index of the category
   * @returns A label for the category
   */
  private getCategoryLabel(categoryIndex: number): string {
    if (this.points[0] && this.points[0][categoryIndex]) {
      const point = this.points[0][categoryIndex];
      if (this.orientation === Orientation.VERTICAL) {
        return `${point.x}`;
      } else {
        return `${point.y}`;
      }
    }
    return t('model.fallbackCategory', { index: categoryIndex });
  }

  /**
   * Get the label for the z axis (e.g., "Drive", "Survival Status")
   * @returns The z axis label
   */
  private getZAxisLabel(): string {
    return this.seriesLabel;
  }

  /**
   * Update the visual position of the current point
   * This method should be called when navigation changes
   */
  protected override updateVisualPointPosition(): void {
    // Ensure we're within bounds
    const { row: safeRow, col: safeCol } = this.getSafeIndices();
    this.row = safeRow;
    this.col = safeCol;
  }

  /**
   * Gets the description state for the segmented bar trace.
   * Overrides bar description to include fill category information.
   * @returns The description state containing chart metadata and data table
   */
  public override get description(): DescriptionState {
    const isVertical = this.orientation === Orientation.VERTICAL;
    // Exclude the summary row (last row) for stats and data
    const dataPoints = this.points.slice(0, -1);
    const segmentValues = this.barValues.slice(0, -1);
    const totals = this.barValues.at(-1) ?? [];

    // One name per series, in series order, so the list can be read against
    // the count on the line above it. `row[0]?.z` alone dropped a series whose
    // first point carried no z -- leaving "Number of series: 2" followed by a
    // list of one -- and consulted only the first point, so a producer that
    // names later points lost the series entirely.
    const seriesNames = dataPoints.map((_, index) => this.seriesNameAt(index));

    // `Number of bars` was the *category* count, which happens to equal the
    // bar count only when the bars are stacked. A 3-series by 4-category
    // dodged chart draws twelve and reported four.
    const zLabel = this.layer.axes?.z?.label?.trim();
    const stats: DescriptionState['stats'] = [
      { label: t('model.statNumberOfCategories'), value: this.points[0].length },
      { label: t('model.statNumberOfSeries'), value: dataPoints.length },
      { label: t('model.statNumberOfSegments'), value: segmentValues.flat().length },
      // Over the segments alone: `barValues` carries a synthetic Total row, so
      // the inherited range spanned a number no drawn bar has.
      ...this.rangeStats(
        { min: 'model.statMinSegmentValue', max: 'model.statMaxSegmentValue' },
        segmentValues,
      ),
      // A fixed word when the layer authored no z label, rather than the
      // 'Level' placeholder `getDescriptionAxes` is careful to suppress.
      {
        label: zLabel
          ? t('model.statAxisCategoriesNamed', { axis: zLabel })
          : t('model.statSeriesNamesFallback'),
        value: seriesNames.join(', '),
      },
    ];

    // The extremes of the Sum level. On a stacked chart a sum is a bar's
    // height; a dodged chart draws its series side by side, so no bar is
    // that tall, and "Largest bar total" named a bar the chart does not have.
    // There they are the sums of a category's bars, which is what the Sum
    // level holds (docs/CONTROLS.md, "Segmented Bar Controls").
    const measuredTotals = totals.filter(isMeasured);
    if (measuredTotals.length > 0) {
      const dodged = this.type === TraceType.DODGED;
      stats.push({
        label: t(dodged ? 'model.statLargestCategorySum' : 'model.statLargestBarTotal'),
        value: MathUtil.safeMax(measuredTotals),
      });
      stats.push({
        label: t(dodged ? 'model.statSmallestCategorySum' : 'model.statSmallestBarTotal'),
        value: MathUtil.safeMin(measuredTotals),
      });
    }

    const gaps = segmentValues.flat().filter(value => !isMeasured(value)).length;
    if (gaps > 0) {
      stats.push({ label: t('model.statSegmentsWithNoValue'), value: gaps });
    }

    // Where the bars cover bins, a bar is named by its bin, as the cursor
    // names it: "{min} through {max}" in the reader's language, each edge in
    // the binned axis's format, rather than by the producer's label. The sum
    // row takes the first series' bin, as its announcement does.
    const sideways = !isVertical;
    const mainAxis: AxisType = isVertical ? 'x' : 'y';
    const binOf = (index: number, col: number): BinRange | undefined => {
      const point = index === this.points.length - 1 ? this.points[0]?.[col] : this.points[index]?.[col];
      return point === undefined ? undefined : segmentedBin(point, sideways);
    };
    const binned = this.points.some((group, index) => group.some((_p, col) => binOf(index, col) !== undefined));
    const mainFormat = this.authoredFormat(mainAxis) ?? defaultFormat;

    const headers = isVertical
      ? [this.xAxis, this.yAxis, this.seriesLabel]
      : [this.yAxis, this.xAxis, this.seriesLabel];

    // Swapped on the same condition as the headers above, so the two cannot
    // fall out of step: the category column sits on whichever axis carries the
    // categories and the magnitude on the other. The series column is the
    // fill, which is the z axis the legend is read off.
    // A column of bins is worded already, each edge formatted above.
    const columnAxes: DescriptionState['dataTable']['columnAxes'] = [
      binned ? undefined : mainAxis,
      isVertical ? 'y' : 'x',
      'z',
    ];

    // Every row of the navigable grid, the summary row included: a reader can
    // reach it with PageUp and the chart announces it there, so a table that
    // stops short of it does not describe the chart they are walking. The
    // summary row names itself through the same helper, so the table and the
    // announcement call it the same thing. A series with no name is numbered
    // rather than given the literal text 'undefined', which the dialog is
    // required to blank -- leaving a column of nothing.
    const rows: (string | number)[][] = this.points.flatMap((group, index) =>
      group.map((p, col) => {
        const main = isVertical ? p.x : p.y;
        const value = this.barValues[index]?.[col];
        const bin = binned ? binOf(index, col) : undefined;
        const name = bin === undefined
          ? (binned ? mainFormat(main) : main)
          : t('text.rangeThrough', { min: mainFormat(bin.min), max: mainFormat(bin.max) });
        return [
          name,
          isMeasured(value) ? value : missingText(),
          this.seriesNameAt(index),
        ];
      }),
    );

    return {
      chartType: this.getChartTypeLabel(),
      title: this.title,
      axes: this.getDescriptionAxes(),
      stats,
      dataTable: { headers, columnAxes, rows },
    };
  }

  protected override get text(): TextState {
    // A bar of a stacked, dodged or normalized histogram is named by its bin
    // where the producer gives the edges, as a histogram's bar is. The sum
    // row has no point of its own, so it takes the first series' bin.
    const sideways = this.orientation === Orientation.HORIZONTAL;
    const point = this.row === this.points.length - 1
      ? this.points[0]?.[this.col]
      : this.points[this.row]?.[this.col];
    const bin = point === undefined ? undefined : segmentedBin(point, sideways);
    return {
      ...super.text,
      ...(bin === undefined ? {} : { range: bin }),
      z: {
        label: this.seriesLabel,
        value: this.seriesNameAt(this.row),
      },
    };
  }

  protected override get highlight(): HighlightState {
    if (this.highlightValues === null || this.row === this.barValues.length - 1) {
      return this.outOfBoundsState;
    }

    // Defensive check: ensure row and col exist in highlightValues
    const rowElements = this.highlightValues[this.row];
    if (!rowElements || !rowElements[this.col]) {
      return this.outOfBoundsState;
    }

    return {
      empty: false,
      elements: rowElements[this.col],
    };
  }

  /**
   * Whether a category's DOM elements run in the order the series are declared.
   *
   * A stack's series are listed bottom segment first -- Up is the next series
   * and the Sum row sits on top -- and ggplot2, through r-maidr, draws each
   * column from its top segment down, so there the first element of a
   * category is the *last* series. That is why the default is reverse, and
   * has been since this was called `domOrder`. A column drawn from its bottom
   * segment up, as base R draws one, starts from the first series and says
   * `groupDirection: 'forward'`.
   *
   * Only consulted on a column-major layout, which is now declared rather
   * than inferred: a producer that draws category by category says
   * `order: 'column'`, and this then decides which end of the category its
   * elements start from. It used to be reached by any `<rect>`-marked layer
   * that declared nothing, which is what #1003 was about.
   *
   * A subclass whose chart is not stacked has no such convention to inherit,
   * and overriding this is how it says so. `domMapping.groupDirection`
   * overrides either answer, so a producer that draws the other way round can
   * still declare it.
   *
   * @returns True when a category's first element is its first series
   */
  protected get groupsRunForward(): boolean {
    return this.layer.domMapping?.groupDirection === 'forward';
  }

  /**
   * One element per cell, named outright rather than inferred.
   *
   * `selector[r][c]` is the element for series `r`, category `c` -- the same
   * shape `Heatmap` reads, and the shape the plotly adapter emits once
   * `categoryorder` has moved a chart's bars away from the order its traces
   * were written in (#989). Every cell has to resolve: a grid that half
   * resolves would outline some cells and leave others announced with nothing
   * highlighted, which reads as "this bar has no mark" rather than as a
   * failure.
   *
   * The summary row is not among the rows counted here. It is appended after
   * `super()` returns, so `barValues` still holds the series alone while this
   * runs -- and {@link highlight} declines that row anyway.
   *
   * @param grid - One row of selectors per series
   * @returns One element per cell, or null when the grid does not fit
   */
  private mapGridToSvgElements(
    grid: (string | (string | null)[])[],
  ): SVGElement[][] | null {
    // Nothing has to be undone on a bad grid any more: the lookups all finish
    // before the first clone is inserted, so declining leaves the document
    // exactly as it was found.
    if (grid.length !== this.barValues.length) {
      return null;
    }

    // Resolved in two passes, and it has to be. `Svg.selectElement` inserts
    // its clone straight after the element it matched, so a query that runs
    // after it counts one more sibling than the chart drew -- and a positional
    // selector then answers with the clone of an earlier bar instead. Measured
    // on three points addressed by `:nth-child`, resolving them 1, 2, 3 as the
    // rows are read returns the *first* element three times; only 3, 2, 1
    // survives, which is a property of the order a caller happens to emit in
    // rather than of the selectors being right. So every cell is looked up
    // before anything is inserted (#1004).
    const originals = new Array<Array<SVGElement | null>>();
    for (let row = 0; row < grid.length; row++) {
      const cells = grid[row];
      if (!Array.isArray(cells) || cells.length !== this.barValues[row]?.length) {
        return null;
      }

      const found = new Array<SVGElement | null>();
      for (const cell of cells) {
        // A `null` cell says the chart drew nothing there -- a category this
        // series has no bar at. It stands in with a placeholder, the same way
        // the inferred path does for a cell it decides was omitted. A cell
        // that names an element and fails to resolve is a different thing: a
        // mistake, and still fatal to the whole grid.
        if (cell === null) {
          found.push(null);
          continue;
        }
        const element = typeof cell === 'string'
          ? Svg.selectElement<SVGElement>(cell, false)
          : null;
        if (element === null) {
          return null;
        }
        found.push(element);
      }
      originals.push(found);
    }

    const svgElements = originals.map(row => row.map((element) => {
      if (element === null) {
        return Svg.createEmptyElement();
      }
      return Svg.cloneHidden(element);
    }));

    return svgElements;
  }

  protected override mapToSvgElements(
    selector?: string | string[] | (string | null)[][],
  ): SVGElement[][] | null {
    if (!selector) {
      return null;
    }

    // A grid names the element for every cell outright, so none of the
    // inference below applies to it: `skipZeros`, row versus column major and
    // which end a category's series start from are all ways of guessing what
    // a grid has already said.
    //
    // A flat list of strings is not a grid. It is the pre-4.0 shape: the
    // selector (or several) that name every bar, which maidr.js read by
    // handing the list to the DOM, where it became the comma-joined selector
    // list. r-maidr's dodged, stacked, normalized and mosaic layers emitted
    // exactly that, and declining it -- which `mapGridToSvgElements` does for
    // a row that is not a list -- cost them their highlight. It is joined and
    // walked like any other flat selector, with a warning; which cell each
    // mark lands in is then `domMapping`'s to say, as it is for a string.
    let flatSelector = selector;
    let legacyList = false;
    if (Array.isArray(selector)) {
      const joined = joinSelectorList(selector);
      if (joined === null) {
        return this.mapGridToSvgElements(selector);
      }
      warnSelectors(this.layer, legacyListProblem(selector.length));
      flatSelector = joined;
      legacyList = true;
    }
    if (typeof flatSelector !== 'string') {
      return null;
    }

    // Resolved live; `claim` clones each mark as a cell takes it. Cloning
    // every match up front inserted a hidden copy beside each mark, and a
    // selector matching more marks than there are cells left the surplus
    // copies unreferenced -- so `dispose()` never removed them, and the next
    // resolution matched them too.
    const domElements = Svg.selectAllElements(flatSelector, false);
    if (domElements.length === 0) {
      return null;
    }
    if (this.barValues.length === 0) {
      return null;
    }

    // Count total expected data points (excluding summary row added later).
    const totalExpected = this.barValues.reduce((sum, row) => sum + row.length, 0);
    // Only skip zeros when DOM has fewer elements than data points
    // (e.g. Plotly histograms omit zero-height bins). When counts match
    // (e.g. Plotly stacked bars render zero-height segments), map 1:1.
    const skipZeros = domElements.length < totalExpected;

    // Column-major is opted into, not inferred. This used to be read the
    // other way round -- as `order === 'row'` -- in a branch reached only by
    // `<rect>` marks, while a `<path>` branch beside it read `isRowMajor ||
    // !domMapping`. Same layer, same DOM, same absent `domMapping`, opposite
    // pairings, decided by the tag the charting library happened to draw
    // (#1003). Highcharts drew `<rect>` through v10 and `<path>` from v11
    // with no change to its DOM order, so an upgrade flipped it.
    //
    // The tag now decides nothing: one strategy, one default. A mark that is
    // neither tag is paired like any other rather than falling through both
    // branches and leaving the layer with no highlight at all -- silently,
    // which reads as a chart with no marks rather than as a mistake.
    //
    // Row-major is the default because every producer in the tree either
    // declares its order or draws series-major, so nothing here relies on the
    // other answer. A producer that draws category by category, each column
    // from its top segment down -- the convention `groupsRunForward`
    // describes -- says so with `order: 'column'` and gets exactly what the
    // rect branch used to give it by default.
    //
    // One exception, and only for the pre-4.0 shape. A layer that arrived as
    // a flat list was written against maidr.js before #1135, where a `<rect>`
    // layer that declared no order was walked category by category -- r-maidr
    // relied on exactly that for its dodged and stacked bars. Reading that
    // layer series-major outlines a bar other than the one announced, which
    // is worse than no outline, so the old pairing is kept for it: the shape
    // says which contract the producer wrote against. A string, or a list with
    // a declared `order`, is read as today.
    const isColumnMajor = this.layer.domMapping?.order === 'column'
      || (legacyList
        && this.layer.domMapping?.order === undefined
        && domElements[0]?.tagName.toLowerCase() === 'rect');
    const isForward = this.groupsRunForward;

    const svgElements = this.barValues.map(() => new Array<SVGElement>());

    // One cursor over the DOM, wherever the walk below goes next. A cell whose
    // mark the producer omitted, and a cell the DOM simply ran out for, both
    // take a placeholder and leave the cursor where it was, so the cells after
    // them still land on their own marks.
    let domIndex = 0;
    const claim = (r: number, c: number): SVGElement => {
      if (skipZeros && isDomOmittable(this.barValues[r][c])) {
        return Svg.createEmptyElement();
      }
      if (domIndex >= domElements.length) {
        return Svg.createEmptyElement();
      }
      return Svg.cloneHidden(domElements[domIndex++]);
    };

    if (!isColumnMajor) {
      // [series0-all-cats, series1-all-cats, ...]
      for (let r = 0; r < this.barValues.length; r++) {
        for (let c = 0; c < this.barValues[r].length; c++) {
          svgElements[r].push(claim(r, c));
        }
      }
    } else {
      // [cat0-all-series, cat1-all-series, ...], each category walked from
      // whichever end `groupsRunForward` says its producer starts at.
      for (let c = 0; c < this.barValues[0].length; c++) {
        for (let i = 0; i < this.barValues.length; i++) {
          const r = isForward ? i : this.barValues.length - 1 - i;
          svgElements[r].push(claim(r, c));
        }
      }
    }

    return svgElements;
  }

  /**
   * Every segment, as the `o` list offers them, narrowed to the category the
   * reader is on or to one series.
   *
   * The appended row is left out: a sum of the segments, or the balance of
   * two sides, is not one of them, and would head every order by value. A
   * chart whose categories are the bins of a number line has no list, as a
   * histogram has none.
   *
   * @returns The list, or null for a binned chart or fewer than two segments
   */
  public override getObjectList(): ChartObjectList | null {
    const isVertical = this.orientation === Orientation.VERTICAL;
    const rows = this.points.slice(0, -1);
    if (rows.some(row => row.some(point => segmentedBin(point, !isVertical) !== undefined))) {
      return null;
    }

    const nameOf = this.axisNamer(isVertical ? 'x' : 'y');
    const label = isVertical ? this.yAxis : this.xAxis;
    const seriesNames = rows.map((_, row) => this.seriesNameAt(row));
    const here = this.isInitialEntry ? undefined : rows[0]?.[this.col];
    return buildObjectList({
      count: counter('model.objectSegmentsOne', 'model.objectSegmentsMany'),
      items: rows.flatMap((row, series) => {
        const values = this.rankedRow(series);
        return row.map((point, col) => ({
          label: t('model.ganttLabelled', {
            name: nameOf(isVertical ? point.x : point.y),
            label: seriesNames[series],
          }),
          row: series,
          col,
          value: { label, value: values[col], axis: isVertical ? 'y' as const : 'x' as const },
          groups: [
            `series:${series}`,
            ...(col === this.col ? ['category'] : []),
            ...(isMeasured(values[col]) ? [] : [NO_DATA_FILTER]),
          ],
        }));
      }),
      measures: [valueMeasure(label)],
      filters: [
        ...(here === undefined
          ? []
          : [sharedFilter(
              'category',
              isVertical ? this.xAxis : this.yAxis,
              nameOf(isVertical ? here.x : here.y),
            )]),
        ...seriesNames.map((name, series) => sharedFilter(`series:${series}`, this.seriesLabel, name)),
        noDataFilter(),
      ],
    });
  }
}
