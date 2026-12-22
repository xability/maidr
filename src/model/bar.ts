import type { ExtremaTarget } from '@type/extrema';
import type { BarPoint, FormatFunction, MaidrLayer } from '@type/grammar';
import type { Movable } from '@type/movable';
import type { XValue } from '@type/navigation';
import type { ChartObjectList } from '@type/objectList';
import type { AudioState, BrailleState, DescriptionState, TextState } from '@type/state';
import type { MessageKey } from '@util/i18n';
import type { ListedMeasure } from '@util/objectList';
import type { Dimension, NearestPoint } from './abstract';
import { Orientation, TraceType } from '@type/grammar';
import { isXValue } from '@type/navigation';
import { defaultFormat, defaultLabelFormat } from '@util/format';
import { t } from '@util/i18n';
import { MathUtil } from '@util/math';
import { moveToXValueInPoints } from '@util/navigation';
import { buildObjectList, counter, NO_DATA_FILTER, noDataFilter, valueMeasure } from '@util/objectList';
import { joinSelectorList, legacyListProblem, warnSelectors } from '@util/selectors';
import { Svg } from '@util/svg';
import { AbstractTrace } from './abstract';
import { extremumAt } from './extremaTarget';
import { MovableGrid } from './movable';

/**
 * Reads one bar's magnitude, keeping a gap distinguishable from a zero.
 *
 * A chart library reports a missing bar as `null` — plotly renders a
 * zero-height rect and keeps the point, so the gap arrives here rather than
 * being dropped. `Number(null)` is `0`, which makes an absent bar
 * indistinguishable from one genuinely measured at zero: it sounds like a real
 * low point, it can be reached as the row's minimum, and it pulls the range
 * that every other bar's pitch is scaled against. `NaN` keeps it absent, which
 * is what the text layer already announces it as.
 *
 * A blank cell counts as a gap for the same reason: `Number('')` and
 * `Number('  ')` are also `0`, so a hand-authored figure with an empty cell
 * would land in the same trap.
 *
 * @param raw - The value from the point, on whichever axis carries magnitude
 * @returns The magnitude, or `NaN` when the bar is a gap
 */
export function toBarValue(raw: string | number | null | undefined): number {
  if (raw === null || raw === undefined) {
    return Number.NaN;
  }
  if (typeof raw === 'string' && raw.trim() === '') {
    return Number.NaN;
  }
  return Number(raw);
}

/**
 * Says so when a producer has put the category name where the magnitude goes.
 *
 * `toBarValue` answers `NaN` for anything it cannot parse, and `NaN` is a real
 * value in this protocol: it is how a *gap* travels, which is why `null`,
 * `undefined` and `''` reach it and are meant to. `Number('apple')` is not a
 * gap. It is a layer whose points are the wrong way round for the orientation
 * it declared, and the trace has no way to tell the two apart — so the chart
 * loads, highlights, navigates, announces, and sounds nothing at all.
 *
 * That has now shipped in three bindings, each found by measuring the emitted
 * payload rather than by anything said here: r-maidr #184 declared `"horz"`
 * over a vertical payload, py-maidr #480 emitted a horizontal payload with no
 * `orientation` key, and py-maidr #482 declared `"horz"` over an unswapped
 * grouped histogram. Three different mistakes either side of one contract,
 * and in every case the first bar handed this function a category name (#950).
 *
 * Once per layer, not per point: a layer with the pair backwards has every
 * point wrong, and one line is the signal. Named fields rather than a generic
 * complaint, because the fix is always "swap them" and the message should say
 * which way round the layer claimed to be.
 *
 * @param layer - The layer as its producer wrote it
 * @param orientation - What the layer resolved to, defaults included
 * @param magnitudes - The raw field this trace will read as the magnitude
 */
function warnOnMislabelledMagnitude(
  layer: MaidrLayer,
  orientation: Orientation,
  magnitudes: (string | number | null | undefined)[][],
): void {
  const mislabelled = magnitudes
    .flat()
    .find(
      raw =>
        typeof raw === 'string'
        && raw.trim() !== ''
        && Number.isNaN(Number(raw)),
    );
  if (mislabelled === undefined) {
    return;
  }

  const horizontal = orientation === Orientation.HORIZONTAL;
  const magnitudeField = horizontal ? 'x' : 'y';
  const categoryField = horizontal ? 'y' : 'x';
  console.warn(
    `[BarTrace] Layer "${layer.id}" is ${orientation}, so its magnitude is `
    + `read from \`${magnitudeField}\` — but that field holds `
    + `"${mislabelled}". A ${horizontal ? 'horizontal' : 'vertical'} bar puts `
    + `the magnitude in \`${magnitudeField}\` and the category in `
    + `\`${categoryField}\`; see MaidrLayer.orientation. Every bar of this `
    + `layer will be silent.`,
  );
}

/**
 * Reports whether a bar value is a real measurement rather than a gap.
 *
 * Exported for `SegmentedTrace`, which builds a summary row from these values
 * and has to keep gaps out of it for the same reason.
 *
 * @param value - A magnitude from `barValues`
 * @returns True when the value can take part in a range or a comparison
 */
/**
 * How an absent value reads in a description's data table.
 *
 * The word the announcements already use, rather than the raw `null` a chart
 * library reports, which the table used to print verbatim -- the one surface
 * where a reader could take it for a value.
 *
 * A function rather than a constant: the word is translated, and a trace
 * outlives a language change, so it has to be resolved when the table is
 * built rather than when this module is loaded.
 *
 * @returns The word for a value that is not there
 */
export function missingText(): string {
  return t('common.missing');
}

/**
 * What the marks of a bar-family layer are called, where they are not bars.
 *
 * `BarTrace` serves DOT and LOLLIPOP as well as BAR, and `FunnelTrace` extends
 * it, so one hardcoded noun was announced over four chart types. Partial on
 * purpose: everything absent from here really is a bar.
 */
const MARK_NOUN: Partial<Record<TraceType, MessageKey>> = {
  [TraceType.DOT]: 'model.markNounDots',
  [TraceType.LOLLIPOP]: 'model.markNounLollipops',
  [TraceType.FUNNEL]: 'model.markNounStages',
};

/**
 * The same nouns, capitalised, for a label that opens with one.
 */
const MARK_NOUN_LEADING: Partial<Record<TraceType, MessageKey>> = {
  [TraceType.DOT]: 'model.markNounLeadingDots',
  [TraceType.LOLLIPOP]: 'model.markNounLeadingLollipops',
  [TraceType.FUNNEL]: 'model.markNounLeadingStages',
};

/**
 * The labels of the minimum and maximum rows {@link AbstractBarPlot.rangeStats}
 * reports.
 *
 * Named, not written inline, so the API docs link to it: TypeDoc spells an
 * inline `MessageKey` out as its full union, twice, on the page of every trace
 * that inherits `rangeStats`, which took those pages past Googlebot's 2 MB
 * cutoff.
 */
export interface RangeStatLabels {
  /** The label of the minimum row. */
  min: MessageKey;
  /** The label of the maximum row. */
  max: MessageKey;
}

export function isMeasured(value: number): boolean {
  return Number.isFinite(value);
}

export abstract class AbstractBarPlot<T extends BarPoint> extends AbstractTrace {
  protected readonly movable: Movable;

  protected readonly points: T[][];
  protected readonly barValues: number[][];
  protected readonly highlightValues: SVGElement[][] | null;

  protected readonly orientation: Orientation;
  protected readonly min: number[];
  protected readonly max: number[];
  protected readonly supportsExtrema = true;

  protected constructor(layer: MaidrLayer, points: T[][]) {
    super(layer);

    // A copy of the outer array, not the caller's own. Two things here write
    // to it: `SegmentedTrace` appends a summary row, and `dispose()` truncates
    // it to zero. Held by reference, both reach back into the `MaidrLayer.data`
    // the caller passed in -- so building a figure twice from one spec (a React
    // re-render with the same `data` prop, a `setData()` push, two subplots
    // sharing a spec object) leaves the second figure reading a chart with a
    // phantom series, and the sums compound with every rebuild. Disposing the
    // first figure empties the spec outright.
    //
    // The rows themselves are never written to, so a shallow copy is the whole
    // fix; copying every point as well would cost the largest charts real work
    // for no benefit.
    this.points = [...points];
    this.orientation = layer.orientation ?? Orientation.VERTICAL;

    const magnitudes = points.map(row =>
      row.map(point =>
        this.orientation === Orientation.VERTICAL ? point.y : point.x,
      ),
    );
    warnOnMislabelledMagnitude(layer, this.orientation, magnitudes);
    this.barValues = magnitudes.map(row => row.map(toBarValue));
    // A gap is not a measurement, so it must not set the row's range. Left in,
    // it drags the minimum to 0 and every other bar's pitch along with it.
    this.min = this.barValues.map(row => MathUtil.safeMin(row.filter(isMeasured)));
    this.max = this.barValues.map(row => MathUtil.safeMax(row.filter(isMeasured)));
    this.highlightValues = this.mapToSvgElements(
      layer.selectors as string | string[] | (string | null)[][] | undefined,
    );
    this.movable = new MovableGrid<T>(this.points);
  }

  /**
   * A horizontal bar chart draws its categories down the page, so Up and Down
   * move between the bars and Left and Right along one, between the series
   * stacked or dodged at it. See {@link AbstractTrace.categoriesRunDown}.
   *
   * @returns True for a horizontal layer
   */
  protected override get categoriesRunDown(): boolean {
    return this.orientation === Orientation.HORIZONTAL;
  }

  /**
   * The category the reader is on, which a layer switch may carry instead of
   * {@link getCurrentXValue}, the magnitude; `Subplot.carriedXValue` says
   * when.
   *
   * A horizontal bar's position reads two ways. Its `x` is its magnitude,
   * which is also the `x` of points or a line drawn at the bar ends: those
   * keep the value axis in `x`, as every layer outside the bar family does.
   * Its `y` is its category, which is where a line through a horizontal dot
   * plot's levels, read as its vertical transpose, keeps it, and where an
   * error bar or a dumbbell keeps it in either orientation. The extrema
   * targets read the category from `y` too.
   *
   * @returns The category of a horizontal bar, or null for a vertical one,
   *   whose `x` already is its category, and off the grid
   */
  public getAlternateXValue(): XValue | null {
    if (this.orientation === Orientation.VERTICAL) {
      return null;
    }
    const category = this.points[this.row]?.[this.col]?.y;
    return isXValue(category) ? category : null;
  }

  /**
   * Whether a bar sits at exactly this X: its magnitude, or for a horizontal
   * bar its category too, the two a layer switch can carry onto it.
   *
   * @param xValue - The X a layer switch would carry
   * @returns True when {@link moveToXValue} would find it exactly
   */
  public override hasXValue(xValue: XValue): boolean {
    return super.hasXValue(xValue) || this.hasCategory(xValue);
  }

  /**
   * Moves to the X a layer switch carried over. On a horizontal bar that is a
   * category when a bar has that category and none has that magnitude, which
   * is searched on the reader's own row first; anything else is matched
   * against the magnitude, as before, nearest value included.
   *
   * @param xValue - The carried X
   * @returns True when the trace moved
   */
  public override moveToXValue(xValue: XValue): boolean {
    if (!this.hasCategory(xValue) || super.hasXValue(xValue)) {
      return super.moveToXValue(xValue);
    }
    // Searched as the vertical bar it is the transpose of, category in `x`.
    const transposed: BarPoint[][] = this.points.map(row =>
      row.map(point => ({ x: point.y, y: point.x })),
    );
    return moveToXValueInPoints(transposed, xValue, this.moveToIndex.bind(this), this.row);
  }

  /**
   * A horizontal bar is found by a layer switch along both of its axes, by
   * magnitude along x and by category along y (see
   * {@link getAlternateXValue} and {@link moveToXValue}), so no one label
   * says which axis a number carried to or from it lies on. It gives none,
   * and a switch carries the number as it always has.
   *
   * @returns The x label of a vertical bar, and '' for a horizontal one
   */
  public override get placeAxisLabel(): string {
    return this.orientation === Orientation.HORIZONTAL ? '' : super.placeAxisLabel;
  }

  /**
   * Whether a horizontal bar has exactly this category.
   *
   * @param xValue - The X a layer switch would carry
   * @returns True for a horizontal bar with that category
   */
  private hasCategory(xValue: XValue): boolean {
    return this.orientation === Orientation.HORIZONTAL
      && this.points.some(row => row.some(point => point.y === xValue));
  }

  /**
   * Cleans up bar plot resources including points and min/max arrays.
   */
  public override dispose(): void {
    this.points.length = 0;

    this.min.length = 0;
    this.max.length = 0;

    super.dispose();
  }

  protected get audio(): AudioState {
    const isVertical = this.orientation === Orientation.VERTICAL;

    // barValues is already orientation-normalized to [row][col], so the value
    // is always read as [row][col]; only the visual pan coordinates swap.
    const value = this.barValues[this.row][this.col];

    return {
      freq: {
        min: MathUtil.safeMin(this.min),
        max: MathUtil.safeMax(this.max),
        raw: value,
      },
      panning: {
        x: isVertical ? this.col : this.row,
        y: isVertical ? this.row : this.col,
        rows: isVertical ? this.barValues.length : this.barValues[this.row].length,
        cols: isVertical ? this.barValues[this.row].length : this.barValues.length,
      },
      group: this.row,
    };
  }

  protected get braille(): BrailleState {
    return {
      empty: false,
      id: this.id,
      values: this.barValues,
      min: this.min,
      max: this.max,
      row: this.row,
      col: this.col,
    };
  }

  protected get text(): TextState {
    const isVertical = this.orientation === Orientation.VERTICAL;
    const point = this.points[this.row][this.col];

    const mainLabel = isVertical ? this.xAxis : this.yAxis;
    const mainValue = isVertical ? point.x : point.y;

    const crossLabel = isVertical ? this.yAxis : this.xAxis;
    const crossValue = isVertical ? point.y : point.x;

    return {
      main: { label: mainLabel, value: mainValue },
      cross: { label: crossLabel, value: crossValue },
      mainAxis: isVertical ? 'x' : 'y',
      crossAxis: isVertical ? 'y' : 'x',
    };
  }

  /**
   * The chart's min and max description stats.
   *
   * A chart of nothing but gaps has no range at all, and `safeMin`/`safeMax`
   * answer an empty set with positive and negative Infinity. Report that the
   * way every other modality reports an absent value rather than announcing an
   * infinity.
   *
   * Shared so `SegmentedTrace`, which replaces the whole stats block rather
   * than extending it, cannot drift back to announcing an infinity.
   *
   * @param labels - What to call the two rows, when the magnitudes are not
   *   plain values. A histogram's are bin *counts*, and sit next to a `Bin
   *   range` that is the binned variable -- two adjacent lines about two
   *   different axes, under labels naming neither.
   * @param labels.min - The label of the minimum row.
   * @param labels.max - The label of the maximum row.
   * @param values - The rows to take the extremes over, when they are not
   *   every row. A segmented trace appends a synthetic Total row to
   *   `barValues`, so its unqualified range spans a number no bar has.
   * @returns The min and max stats, in that order
   */
  protected rangeStats(
    labels: RangeStatLabels = {
      min: 'model.statMinValue',
      max: 'model.statMaxValue',
    },
    values: number[][] = this.barValues,
  ): DescriptionState['stats'] {
    const measured = values.flat().filter(isMeasured);
    const chartMin = MathUtil.safeMin(measured);
    const chartMax = MathUtil.safeMax(measured);
    // In the value axis's declared format, as the table and the
    // announcements read the bars; a bare number, which the description
    // service rounds, when there is none.
    const format = this.valueFormat;
    const reading = (value: number): string | number => (format === null ? value : format(value));
    return [
      { label: t(labels.min), value: isMeasured(chartMin) ? reading(chartMin) : missingText() },
      { label: t(labels.max), value: isMeasured(chartMax) ? reading(chartMax) : missingText() },
    ];
  }

  /**
   * The format the layer declares for the axis the bars' magnitudes are read
   * on -- y for upright bars, x for bars drawn sideways -- or null when it
   * declares none.
   *
   * @returns The value axis's format, or null
   */
  protected get valueFormat(): FormatFunction | null {
    return this.authoredFormat(this.orientation === Orientation.VERTICAL ? 'y' : 'x');
  }

  /**
   * Gets the description state for the bar plot trace.
   * @returns The description state containing chart metadata and data table
   */
  public get description(): DescriptionState {
    const isVertical = this.orientation === Orientation.VERTICAL;
    const values = this.barValues[0] ?? [];
    const stats: DescriptionState['stats'] = [
      // `bars` is wrong for half the types that reach this line: BarTrace also
      // serves DOT and LOLLIPOP, and FunnelTrace reaches it through `super`,
      // so the dialog read "Chart Type: Dot Plot" and then "Number of bars".
      {
        label: t('model.statNumberOfMarks', {
          noun: t(MARK_NOUN[this.type] ?? 'model.markNounBars'),
        }),
        value: this.points[0].length,
      },
      ...this.rangeStats(),
    ];

    // Which bar holds the extreme, not just what the extreme is. The trace
    // already builds exactly this pairing for the Go To Extrema dialog
    // (`getExtremaTargets`), so the summary was the one surface left telling a
    // reader that something peaks at 120 without saying where.
    //
    // The bar is named as its axis reads it: through the format the layer
    // declares for that axis, as the table and the announcements are, or
    // rounded but not grouped in thousands, the way a line names a category.
    // Printed raw, a lag of 4/12 read "0.333333333333333" and a day held in
    // epoch milliseconds read "1772755200000" beside a table of dates.
    const formatName = this.authoredFormat(isVertical ? 'x' : 'y') ?? defaultLabelFormat;
    const nameAt = (col: number): string => {
      const point = this.points[0][col];
      return point === undefined ? '' : formatName(isVertical ? point.x : point.y);
    };
    const chartMax = MathUtil.safeMax(values.filter(isMeasured));
    const chartMin = MathUtil.safeMin(values.filter(isMeasured));
    // `7 at Q1`, not `Q1, 7`: two values separated by a comma read as two
    // numbers when the category is one, and `at` is the word the Go To Extrema
    // dialog already uses for the same pairing.
    //
    // Rounded here, because composing the name onto the value makes this a
    // string and `DescriptionService` treats a string as finished display text
    // -- so a computed magnitude reached a reader as
    // `3333.3333333333335 at a`.
    //
    // The value reads in the value axis's declared format where there is one,
    // as the two lines above it do.
    const formatValue = this.valueFormat ?? defaultFormat;
    if (isMeasured(chartMax)) {
      stats.push({
        label: t('model.statLargest'),
        value: t('model.valueAtName', {
          value: formatValue(chartMax),
          name: nameAt(values.indexOf(chartMax)),
        }),
      });
    }
    if (isMeasured(chartMin)) {
      stats.push({
        label: t('model.statSmallest'),
        value: t('model.valueAtName', {
          value: formatValue(chartMin),
          name: nameAt(values.indexOf(chartMin)),
        }),
      });
    }

    // A gap is not a zero, and until now nothing in the summary said a chart
    // had any: `[120, null, null, 40]` read as four bars between 40 and 120.
    const gaps = values.filter(value => !isMeasured(value)).length;
    if (gaps > 0) {
      // Named by the same noun as the count above it. Hardcoding `Bars` here
      // while that line already read `Number of stages` left one summary using
      // two words for the same objects, and a reader working out that a bar
      // and a stage are the same thing.
      stats.push({
        label: t('model.statMarksWithNoValue', {
          noun: t(MARK_NOUN_LEADING[this.type] ?? 'model.markNounLeadingBars'),
        }),
        value: gaps,
      });
    }

    const headers = isVertical
      ? [this.xAxis, this.yAxis]
      : [this.yAxis, this.xAxis];

    // The magnitude comes from the normalized array, not the raw point: a
    // library reports an absent bar as `null`, which rendered as the literal
    // text "null" in the one place a reader could read it as a value.
    const rows: (string | number)[][] = this.points[0].map((p, col) => {
      const main = isVertical ? p.x : p.y;
      const value = values[col];
      return [main, isMeasured(value) ? value : missingText()];
    });

    // The category column sits on whichever axis carries the names and the
    // magnitude column on the other one, swapping with the headers above, so a
    // layer that formats its magnitudes as currency -- or spells "Sat" out as
    // "Saturday" -- reads the same way here as when the reader walks the bars.
    const columnAxes: DescriptionState['dataTable']['columnAxes'] = isVertical
      ? ['x', 'y']
      : ['y', 'x'];

    return {
      chartType: this.getChartTypeLabel(),
      title: this.title,
      axes: this.getDescriptionAxes(),
      stats,
      dataTable: { headers, columnAxes, rows },
    };
  }

  protected get dimension(): Dimension {
    return {
      rows: this.barValues.length,
      cols: this.barValues[this.row]?.length ?? 0,
    };
  }

  protected get values(): number[][] {
    return this.barValues;
  }

  protected mapToSvgElements(
    requested?: string | string[] | (string | null)[][],
  ): SVGElement[][] | null {
    let selector = requested;
    if (!selector) {
      return null;
    }

    // An adapter that names one element per point has already resolved which
    // element belongs to which bar, so none of the alignment below applies:
    // there is nothing to infer, and a zero-height bar it chose to name is
    // named deliberately. Reaching `selectAllElements` with an array instead
    // returned nothing at all, since it guards on `typeof query === 'string'`,
    // and the layer lost its highlight entirely (#990).
    if (Array.isArray(selector)) {
      if (selector.length === 0) {
        return null;
      }

      // A grid names a cell per row and column, which is a segmented layer's
      // shape (#989) and not a plain bar's -- one row of bars gains nothing
      // from the nesting. Declined rather than flattened, so the subclass that
      // does read one is the only thing that can, and narrowed by filtering
      // rather than asserted: an assertion over the union would let a nested
      // list through to `selectElement`, which answers null for anything but
      // a string and would lose the highlight the same silent way #990 did.
      const flat = selector.filter(
        (entry): entry is string => typeof entry === 'string',
      );
      if (flat.length !== selector.length) {
        return null;
      }
    }

    // A list names one bar per entry only when there is one entry per bar of
    // a single row; that is the shape #991 gave meaning. Any other flat list
    // of strings is the pre-4.0 shape: one selector (or several) that together
    // name every bar, which maidr.js read by handing the list to the DOM,
    // where it became the comma-joined selector list. r-maidr's bar, histogram,
    // dot and lollipop layers emitted that for years, and declining it cost
    // them their highlight on every chart from 4.4 on. Read as the joined list
    // instead, with a warning, and the per-bar meaning is untouched.
    if (Array.isArray(selector)) {
      const perBar = this.points.length === 1 && selector.length === this.points[0]?.length;
      if (!perBar) {
        const joined = joinSelectorList(selector);
        if (joined === null) {
          return null;
        }
        warnSelectors(this.layer, legacyListProblem(selector.length));
        selector = joined;
      }
    }

    if (Array.isArray(selector)) {
      const flat = selector as string[];

      // Looked up before anything is inserted. `Svg.selectElement` puts its
      // clone straight after the element it matched, so resolving one at a
      // time counts a sibling the chart never drew -- and a positional
      // selector then answers with the clone of an earlier bar. Measured on
      // three points addressed by `:nth-child`, one-at-a-time returns the
      // *first* element three times when the list runs forwards; only a list
      // that happens to run backwards survives it (#1004). Declining is also
      // cheaper now: nothing has been inserted, so there is nothing to undo.
      const found = flat.map(one => Svg.selectElement(one, false));
      if (found.includes(null)) {
        return null;
      }

      const named = [(found as SVGElement[]).map(element => Svg.cloneHidden(element))];
      if (named[0].length !== this.points[0]?.length || this.points.length !== 1) {
        named[0].forEach(element => element.remove());
        return null;
      }
      return named;
    }

    const queried = Svg.selectAllElements(selector);
    // Nothing resolved — report no highlight for this layer rather than fall
    // through to the zero-bar alignment below, which would stand a full row of
    // detached placeholders in for elements that do not exist. `SegmentedTrace`
    // bails on the same condition.
    if (queried.length === 0) {
      return null;
    }

    const svgElements = [queried];

    if (svgElements.length !== this.points.length) {
      // Discard the just-inserted hidden clones so they don't leak into the
      // DOM (dispose only removes elements reachable via highlightValues).
      queried.forEach(el => el.remove());
      return null;
    }

    for (let row = 0; row < this.points.length; row++) {
      if (svgElements[row].length === this.points[row].length) {
        continue; // exact match — nothing to do
      }

      // SVG renderers (e.g. Plotly) may omit zero-height bars from the DOM.
      // When fewer SVG elements than data points exist, align them by
      // assigning each non-zero data point the next queried element and
      // inserting an invisible placeholder for zero-value points.
      if (svgElements[row].length < this.points[row].length) {
        const aligned: SVGElement[] = [];
        let svgIdx = 0;
        for (let col = 0; col < this.points[row].length; col++) {
          const value = this.orientation === Orientation.VERTICAL
            ? Number(this.points[row][col].y)
            : Number(this.points[row][col].x);
          if (value !== 0 && svgIdx < svgElements[row].length) {
            aligned.push(svgElements[row][svgIdx++]);
          } else {
            aligned.push(Svg.createEmptyElement());
          }
        }
        svgElements[row] = aligned;
      } else {
        // Discard the just-inserted hidden clones so they don't leak into the
        // DOM (dispose only removes elements reachable via highlightValues).
        queried.forEach(el => el.remove());
        return null; // more SVG elements than data points — unexpected
      }
    }

    return svgElements;
  }

  /**
   * Finds the bar element under the specified coordinates.
   *
   * Unlike line/scatter/box traces (which return the nearest center regardless
   * of cursor position), bar charts hit-test against each bar's bounding box
   * and return null when the cursor is between bars. As a consequence, pointer
   * guidance beeps fire only when the pointer is inside a bar — there is no
   * directional guidance toward the closest bar from outside. This is
   * intentional: bars are area marks (not points), and "nearest bar" from
   * an arbitrary position is rarely the user's intent.
   *
   * @param x - The x-coordinate
   * @param y - The y-coordinate
   * @returns Object containing the element and its position, or null if not found
   */
  public findNearestPoint(
    x: number,
    y: number,
  ): NearestPoint | null {
    // we differ from the base implementation (which is to loop through centers and return one),
    // as sometimes the closest center is not the bar we clicked on
    // so instead, we just do the hard thing and loop through all highlightValues
    if (!this.highlightValues || this.highlightValues.length === 0) {
      return null;
    }

    // loop through all highlightValues, and check bounding boxes against x, y
    for (let row = 0; row < this.highlightValues.length; row++) {
      const rowElements = this.highlightValues[row];
      // Skip undefined or empty rows
      if (!rowElements || rowElements.length === 0) {
        continue;
      }
      for (let col = 0; col < rowElements.length; col++) {
        const element = rowElements[col];
        // Skip undefined elements
        if (!element) {
          continue;
        }
        const targetElement = Array.isArray(element) ? element[0] : element;
        // Skip if targetElement is invalid or an empty placeholder
        if (!targetElement || !targetElement.getBoundingClientRect) {
          continue;
        }
        const bbox = targetElement.getBoundingClientRect();
        // Skip elements with no size (empty placeholders)
        if (bbox.width === 0 && bbox.height === 0) {
          continue;
        }
        if (
          x >= bbox.x
          && x <= bbox.x + bbox.width
          && y >= bbox.y
          && y <= bbox.y + bbox.height
        ) {
          return {
            element: targetElement,
            row,
            col,
            centerX: bbox.x + bbox.width / 2,
            centerY: bbox.y + bbox.height / 2,
          };
        }
      }
    }

    return null;
  }

  /**
   * Shared rotor compare-search across the bars in the current row.
   * Steps through {@link barValues} from the current column in the given
   * direction, moving to the first bar whose value satisfies the comparison.
   * @param direction - The direction to search (left or right)
   * @param type - The comparison type (lower or higher)
   * @returns True if a matching bar was found, false otherwise
   */
  protected compareSearchInRow(direction: 'left' | 'right', type: 'lower' | 'higher'): boolean {
    // Establish the entry position on the first move so the compare jump
    // highlights and a subsequent ordinary keypress isn't swallowed by the
    // initial-entry branch of moveOnce (mirrors Candlestick).
    if (this.isInitialEntry) {
      this.isInitialEntry = false;
    }

    const currentGroup = this.row;
    if (currentGroup < 0 || currentGroup >= this.barValues.length) {
      return false;
    }

    const groupValues = this.barValues[currentGroup];
    if (!groupValues || groupValues.length === 0) {
      return false;
    }

    const currentIndex = this.col;
    const step = direction === 'right' ? 1 : -1;
    let i = currentIndex + step;

    while (i >= 0 && i < groupValues.length) {
      if (this.compare(groupValues[i], groupValues[currentIndex], type)) {
        this.col = i;
        this.updateVisualPointPosition();
        this.notifyStateUpdate();
        return true;
      }
      i += step;
    }
    this.notifyRotorBounds();
    return false;
  }

  /**
   * The rotor's lower and higher value search, along the current row.
   *
   * On the base class rather than on each bar type, so stacked, dodged,
   * normalized, diverging and mosaic bars search their own rows the way a
   * plain bar and a histogram do. Left to the base trace's no-op, they were
   * offered the two modes and answered "No lower value found" with a lower
   * bar beside the reader.
   * @param direction - The direction to search (left or right)
   * @param type - The comparison type (lower or higher)
   * @returns True if a matching bar was found, false otherwise
   */
  public override moveToNextCompareValue(direction: 'left' | 'right', type: 'lower' | 'higher'): boolean {
    return this.compareSearchInRow(direction, type);
  }

  /**
   * Get extrema targets for the current bar or histogram trace
   * Returns min and max values within the current group
   * @returns Array of extrema targets for navigation
   */
  public override getExtremaTargets(): ExtremaTarget[] {
    const targets: ExtremaTarget[] = [];
    const currentGroup = this.row;

    if (currentGroup < 0 || currentGroup >= this.barValues.length) {
      return targets;
    }

    const groupValues = this.barValues[currentGroup];
    if (!groupValues || groupValues.length === 0) {
      return targets;
    }

    // Use pre-computed min/max values instead of recalculating
    const groupMin = this.min[currentGroup];
    const groupMax = this.max[currentGroup];

    // A row of nothing but gaps leaves the range empty, so safeMin/safeMax
    // return ±Infinity, which indexOf cannot find. There is no extreme to
    // navigate to; offering one would move the cursor to column -1.
    if (!isMeasured(groupMin) || !isMeasured(groupMax)) {
      return targets;
    }

    // One target per bar holding the value, not just the first: two bars of
    // equal height are two places a reader can be sent, and reporting only
    // `indexOf`'s first match hides the others from both the dialog and the
    // bracket keys. Line traces already list their ties this way, and both
    // hold two bars a billionth of the layer's range apart to be one height.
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

    // Inline raw x-value lookup using currentGroup (avoids hidden this.row dependency)
    const xValueAt = (index: number): number | string | undefined => {
      const point = this.points[currentGroup]?.[index];
      if (!point) {
        return undefined;
      }
      return this.orientation === Orientation.VERTICAL ? point.x : point.y;
    };

    // Add max targets
    for (const maxIndex of indicesAt(groupMax)) {
      targets.push({
        ...extremumAt(t('model.extremaMaxBar'), this.getPointLabel(maxIndex)),
        value: groupMax,
        pointIndex: maxIndex,
        segment: 'bar',
        type: 'max',
        navigationType: 'point',
        xValue: xValueAt(maxIndex),
      });
    }

    // Add min targets
    for (const minIndex of indicesAt(groupMin)) {
      targets.push({
        ...extremumAt(t('model.extremaMinBar'), this.getPointLabel(minIndex)),
        value: groupMin,
        pointIndex: minIndex,
        segment: 'bar',
        type: 'min',
        navigationType: 'point',
        xValue: xValueAt(minIndex),
      });
    }

    return targets;
  }

  /**
   * Navigate to a specific extrema target
   * @param target The extrema target to navigate to
   */
  public override navigateToExtrema(target: ExtremaTarget): void {
    // Update the current point index (column)
    this.col = target.pointIndex;

    // Use common finalization method
    this.finalizeNavigation();
  }

  /**
   * Gets a clean label for a specific bar point.
   * @param pointIndex - The index of the point
   * @returns A clean label for the point
   */
  protected getPointLabel(pointIndex: number): string {
    if (this.points[this.row] && this.points[this.row][pointIndex]) {
      const point = this.points[this.row][pointIndex];

      if (this.orientation === Orientation.VERTICAL) {
        return `${point.x}`;
      } else {
        return `${point.y}`;
      }
    }

    return t('model.fallbackPoint', { index: pointIndex });
  }

  /**
   * Updates the visual position of the current point ensuring it's within bounds.
   */
  protected override updateVisualPointPosition(): void {
    // Ensure we're within bounds
    const { row: safeRow, col: safeCol } = this.getSafeIndices();
    this.row = safeRow;
    this.col = safeCol;
  }
}

/**
 * Concrete implementation of a bar trace for standard bar charts.
 * Supports extrema navigation and hover interactions.
 */
export class BarTrace extends AbstractBarPlot<BarPoint> {
  /**
   * Checks if coordinates are within the bounding box of the bar element.
   * @param x - The x-coordinate
   * @param y - The y-coordinate
   * @param element - Object containing the SVG element and its position
   * @param element.element - The SVG element to check bounds against
   * @param element.row - The row position of the element
   * @param element.col - The column position of the element
   * @returns True if coordinates are within bounds, false otherwise
   */
  public override isPointInBounds(
    x: number,
    y: number,
    { element, row: _row, col: _col }: { element: SVGElement; row: number; col: number },
  ): boolean {
    // check if x y is within the bounding box of the element
    const bbox = element.getBoundingClientRect();
    return (
      x >= bbox.x
      && x <= bbox.x + bbox.width
      && y >= bbox.y
      && y <= bbox.y + bbox.height
    );
  }

  /**
   * Constructs a new BarTrace instance.
   * @param layer - The MAIDR layer configuration
   */
  public constructor(layer: MaidrLayer) {
    super(layer, [layer.data as BarPoint[]]);
  }

  /**
   * Every bar, as the `o` list offers them: by value, which ranks the
   * categories, or by name, which finds one of them.
   *
   * @returns The list, or null for fewer than two bars
   */
  public override getObjectList(): ChartObjectList | null {
    const isVertical = this.orientation === Orientation.VERTICAL;
    const nameOf = this.axisNamer(isVertical ? 'x' : 'y');
    const label = isVertical ? this.yAxis : this.xAxis;
    return buildObjectList({
      count: this.listedCount(),
      items: (this.points[0] ?? []).map((point, col) => {
        const value = this.barValues[0][col];
        const detail = this.listedDetail(col);
        return {
          label: nameOf(isVertical ? point.x : point.y),
          row: 0,
          col,
          value: { label, value, axis: isVertical ? 'y' as const : 'x' as const },
          ...(detail === undefined ? {} : { detail }),
          groups: isMeasured(value) ? [] : [NO_DATA_FILTER],
        };
      }),
      measures: [valueMeasure(label), ...this.listedMeasures()],
      filters: [noDataFilter()],
    });
  }

  /**
   * How many bars the list holds, in the chart's own word for them.
   *
   * @returns The words for a count
   */
  protected listedCount(): (count: number) => string {
    return counter('model.objectCategoriesOne', 'model.objectCategoriesMany');
  }

  /**
   * What the list says about a bar beside its value.
   *
   * @param _col - Which bar
   * @returns The detail, or undefined for none
   */
  protected listedDetail(_col: number): string | undefined {
    return undefined;
  }

  /**
   * The numbers beside the value a subclass can rank its bars by.
   *
   * @returns The measures
   */
  protected listedMeasures(): ListedMeasure[] {
    return [];
  }
}
