import type { ExtremaTarget } from '@type/extrema';
import type { HeatmapData, MaidrLayer } from '@type/grammar';
import type { Movable } from '@type/movable';
import type { XValue } from '@type/navigation';
import type { ChartObjectList } from '@type/objectList';
import type { AudioState, AxisType, BrailleState, DescriptionState, TextAside, TextState } from '@type/state';
import type { BinRange } from '@util/binEdges';
import type { ClusterRun } from '@util/clusters';
import type { Dimension, NearestPoint, RotorFilterUnit } from './abstract';
import { heatmapBins } from '@util/binEdges';
import { clusterRuns, heatmapClusters } from '@util/clusters';
import { defaultFormat, listSeparator } from '@util/format';
import { t } from '@util/i18n';
import { MathUtil } from '@util/math';
import { buildObjectList, counter, NO_DATA_FILTER, noDataFilter, sharedFilter, valueMeasure } from '@util/objectList';
import { joinSelectorList, legacyListProblem, warnSelectors } from '@util/selectors';
import { Svg } from '@util/svg';
import { watchViewport } from '@util/viewport';
import { AbstractTrace } from './abstract';
import { isMeasured, toBarValue } from './bar';
import { extremumAt } from './extremaTarget';
import { MovableGrid } from './movable';

/**
 * How an unmeasured cell is named in the data table, matching the text service.
 *
 * @returns The word for a cell with no value
 */
function missingCell(): string {
  return t('common.missing');
}

/**
 * Reads one grid row, keeping a cell the chart drew nothing at out of the data.
 *
 * A heat grid is a rectangle and a chart's data need not fill it, so a hole
 * arrives here as `null` -- or as a non-finite number, which is what a
 * round trip through JSON leaves of a `NaN`. `Number(null)` is `0`, which
 * would make an absent cell indistinguishable from one measured at zero: it
 * would sound like a real low reading, could be reached as the grid's
 * minimum, and would pull the range every other cell's pitch is scaled
 * against (#1191).
 *
 * `toBarValue` is the bar trace's answer to the same question, reused rather
 * than restated: `NaN` keeps the cell absent, which is what the audio service
 * already sounds as an empty tone and the text service already announces as
 * "missing".
 *
 * @param row - One row of `HeatmapData.points`
 * @returns The row's magnitudes, with every hole as `NaN`
 */
function measuredRow(row: readonly (number | null)[]): number[] {
  return row.map(cell => toBarValue(cell));
}

/** The key of the rotor unit that jumps from cluster to cluster. */
const CLUSTER_UNIT = 'clusters';

export class Heatmap extends AbstractTrace {
  protected get values(): number[][] {
    return this.heatmapValues;
  }

  protected readonly supportsExtrema = true;
  protected readonly movable: Movable;
  private readonly heatmapValues: number[][];
  /**
   * `highlightValues[r][c]`, or `null` where the chart drew no element.
   *
   * A hole is not the same thing as a hole in {@link HeatmapData.points}: a
   * calendar draws a white cell for a day inside the year that carries no
   * value -- no value, but an element -- and draws nothing at all for the
   * ragged slots before its first weekday and after its last. Only the
   * second kind is `null` here.
   */
  protected readonly highlightValues: (SVGElement | null)[][] | null;
  protected highlightCenters:
    | { x: number; y: number; row: number; col: number; element: SVGElement }[]
    | null;

  /**
   * Whether a scroll or resize has moved the cells since they were measured.
   *
   * `highlightCenters` holds viewport coordinates, and the pointer positions
   * they are compared against are always current -- so a page, or a container
   * the chart sits in, scrolling underneath leaves every centre off by
   * however far the chart moved, and a hover resolves to a cell that is no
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

  private readonly x: string[];
  private readonly y: string[];

  /**
   * The bin each column covers, where the producer gave `xEdges`, and each
   * row, bottom row first like {@link y}, where it gave `yEdges`.
   */
  private readonly xBins: BinRange[] | undefined;
  private readonly yBins: BinRange[] | undefined;

  /**
   * The clusters of the columns, left to right, and of the rows, bottom row
   * first like {@link y}. Empty where the producer named none.
   */
  private readonly xClusters: ClusterRun[];
  private readonly yClusters: ClusterRun[];

  private readonly min: number;
  private readonly max: number;

  /**
   * Creates a new Heatmap instance from a MAIDR layer
   * @param layer - The MAIDR layer containing heatmap data
   */
  public constructor(layer: MaidrLayer) {
    super(layer);

    const data = layer.data as HeatmapData;
    // Both copied: `dispose()` truncates the arrays it holds, and `x` held by
    // reference emptied the caller's column labels, so a heatmap rebuilt from
    // the same spec announced no column at all.
    this.x = [...data.x];
    this.y = [...data.y].reverse();
    this.xBins = Heatmap.binsOf(data.xEdges, data.x.length, 'xEdges');
    this.yBins = Heatmap.binsOf(data.yEdges, data.y.length, 'yEdges')?.reverse();
    this.xClusters = clusterRuns(heatmapClusters(data.xClusters, data.x, 'xClusters') ?? []);
    // Matched to the labels top row first, as given, then turned over with them.
    this.yClusters = clusterRuns(heatmapClusters(data.yClusters, data.y, 'yClusters')?.reverse() ?? []);
    this.heatmapValues = [...data.points].reverse().map(measuredRow);

    // Measured cells only. `MathUtil.minMax` seeds from the first element and
    // every comparison against a `NaN` is false, so one hole in the corner
    // would leave both bounds `NaN` and silence the whole grid.
    const { min, max } = MathUtil.minMax(this.heatmapValues.flat().filter(isMeasured));
    this.min = min;
    this.max = max;

    this.highlightValues = this.mapToSvgElements(
      layer.selectors as string | (string | null)[][] | undefined,
    );
    // Left for the first hover to measure. `highlightCentersDirty` starts
    // true, so findNearestPoint builds them the same way it does after a
    // scroll.
    this.highlightCenters = null;
    this.movable = new MovableGrid<number>(this.heatmapValues);
  }

  /**
   * Cleans up resources and disposes of the heatmap instance
   */
  public override dispose(): void {
    this.stopViewportWatch();

    this.heatmapValues.length = 0;

    this.x.length = 0;
    this.y.length = 0;

    super.dispose();
  }

  protected get audio(): AudioState {
    return {
      freq: {
        min: this.min,
        max: this.max,
        raw: this.heatmapValues[this.row][this.col],
      },
      panning: {
        x: this.col,
        y: this.row,
        rows: this.heatmapValues.length,
        cols: this.heatmapValues[this.row].length,
      },
    };
  }

  protected get braille(): BrailleState {
    return {
      empty: false,
      id: this.id,
      values: this.heatmapValues,
      min: this.min,
      max: this.max,
      row: this.row,
      col: this.col,
    };
  }

  /**
   * The bins a heatmap's columns or rows cover.
   *
   * @param edges - The edges the producer gave, if any
   * @param labels - How many columns or rows they bound
   * @param field - The field's name, for the warning
   * @returns One bin per column or row, or `undefined` where the producer
   *   gave no edges, or gave edges that do not fit
   */
  private static binsOf(edges: unknown, labels: number, field: string): BinRange[] | undefined {
    if (edges === undefined) {
      return undefined;
    }
    const bins = heatmapBins(edges, labels);
    if (bins === undefined) {
      console.warn(`[Heatmap] ${field} ignored: expected ${labels + 1} finite numbers, one more than the labels.`);
    }
    return bins;
  }

  protected get text(): TextState {
    // A binned heatmap's column and row are named by their bins where the
    // producer gives the edges, as a histogram's bar is.
    const xBin = this.xBins?.[this.col];
    const yBin = this.yBins?.[this.row];
    const asides = this.clusterAsides();
    return {
      main: { label: this.xAxis, value: this.x[this.col] },
      cross: { label: this.yAxis, value: this.y[this.row] },
      ...(xBin === undefined ? {} : { range: xBin }),
      ...(yBin === undefined ? {} : { crossRange: { ...yBin, bin: true } }),
      z: {
        label: this.z,
        value: this.heatmapValues[this.row][this.col],
      },
      ...(asides.length === 0 ? {} : { asides }),
    };
  }

  /**
   * The clusters the current cell is in: its column's, then its row's, the
   * order the cell itself is named in.
   *
   * Terse mode keeps the word "column" or "row", since the two sides are
   * often numbered alike and "Cluster 1, Cluster 2" does not say which is
   * which.
   *
   * @returns One aside per side the cell has a cluster on
   */
  private clusterAsides(): TextAside[] {
    const asides: TextAside[] = [];
    const column = Heatmap.clusterAt(this.xClusters, this.col);
    if (column !== undefined) {
      asides.push({
        label: t('model.asideColumnCluster'),
        value: column.name,
        terse: t('model.columnClusterTerse', { name: column.name }),
      });
    }
    const row = Heatmap.clusterAt(this.yClusters, this.row);
    if (row !== undefined) {
      asides.push({
        label: t('model.asideRowCluster'),
        value: row.name,
        terse: t('model.rowClusterTerse', { name: row.name }),
      });
    }
    return asides;
  }

  /**
   * The cluster a row or column is in.
   *
   * @param runs - The clusters of that side
   * @param index - The row or column
   * @returns Its cluster, or undefined when it is in none
   */
  private static clusterAt(runs: readonly ClusterRun[], index: number): ClusterRun | undefined {
    return runs.find(run => run.start <= index && index <= run.end);
  }

  /**
   * The clusters of one side as the description lists them, each with how
   * many rows or columns it holds.
   *
   * @param runs - The clusters, in reading order
   * @returns The list
   */
  private static clusterList(runs: readonly ClusterRun[]): string {
    return runs
      .map(run => t('model.clusterWithSize', { name: run.name, count: run.end - run.start + 1 }))
      .join(listSeparator());
  }

  /**
   * Offers cluster navigation when there is a cluster to go to.
   *
   * Withheld from a heatmap with no clusters, and from one whose only
   * cluster covers its whole side, where the mode could never move.
   *
   * @returns The cluster unit alongside whatever else is offered
   */
  public override getRotorFilterUnits(): readonly RotorFilterUnit[] {
    const inherited = super.getRotorFilterUnits();
    const { rows, cols } = this.dimension;
    const divides = (runs: readonly ClusterRun[], length: number): boolean =>
      runs.length > 1 || (runs.length === 1 && runs[0].end - runs[0].start + 1 < length);
    if (!divides(this.xClusters, cols) && !divides(this.yClusters, rows)) {
      return inherited;
    }
    const noun = t('model.rotorNounCluster');
    return [...inherited, {
      key: CLUSTER_UNIT,
      label: t('model.rotorUnitHeatmapClusters'),
      noun,
      vertical: {
        up: t('rotor.noneFoundVerticalTerse', { noun, direction: t('rotor.directionAbove') }),
        down: t('rotor.noneFoundVerticalTerse', { noun, direction: t('rotor.directionBelow') }),
      },
    }];
  }

  /**
   * Moves to the next cluster in a direction, keeping the other coordinate.
   *
   * It lands on the cluster's first column, or its first row from the top,
   * whichever way the reader came, so a cluster is always met at the same
   * place and read on from there with the arrows.
   *
   * @param key - The active rotor unit
   * @param direction - The arrow pressed
   * @returns True when the cursor moved
   */
  public override moveToRotorFilter(
    key: string,
    direction: 'up' | 'down' | 'left' | 'right',
  ): boolean {
    if (key !== CLUSTER_UNIT) {
      return super.moveToRotorFilter(key, direction);
    }

    const { row, col } = this.getSafeIndices();
    const vertical = direction === 'up' || direction === 'down';
    const runs = vertical ? this.yClusters : this.xClusters;
    const from = vertical ? row : col;
    // Rows are counted from the bottom, so up is forward through them.
    const target = direction === 'up' || direction === 'right'
      ? runs.find(run => run.start > from)
      : runs.filter(run => run.end < from).at(-1);
    if (target === undefined) {
      this.notifyRotorBounds();
      return false;
    }
    // The first row from the top is the run's last, counted from the bottom.
    return vertical ? this.moveToIndex(target.end, col) : this.moveToIndex(row, target.start);
  }

  /**
   * Gets the description state for the heatmap trace.
   * @returns The description state containing chart metadata and data table
   */
  public get description(): DescriptionState {
    const cells = this.heatmapValues.flat();
    const measured = cells.filter(isMeasured);
    // The range is read through the z axis's own format where the layer
    // declares one, as the table's cells and every announcement are, and as a
    // line's range is; a bare number otherwise, which the description service
    // rounds. A heatmap of categories holds each cell as its category's place
    // in the legend and names the place through that format, so the range
    // printed raw was "Min value: 1, Max value: 3", numbers the chart does
    // not have.
    const formatZ = this.authoredFormat('z');
    const reading = (value: number): string | number => (formatZ === null ? value : formatZ(value));

    const stats: DescriptionState['stats'] = [
      // Counted off the grid rather than off the label arrays, which is what
      // everything else in the class counts: `dimension`, navigation, braille
      // and audio all read `heatmapValues`. The two can disagree -- heatmap
      // payloads are where adapters have been wrong before (#1191) -- and a
      // count taken from the labels then describes a chart the cursor cannot
      // walk.
      { label: t('model.statRows'), value: this.heatmapValues.length },
      { label: t('model.statColumns'), value: this.heatmapValues[0]?.length ?? 0 },
      // Rows top first, as the table below reads them.
      ...(this.yClusters.length === 0
        ? []
        : [{ label: t('model.statRowClusters'), value: Heatmap.clusterList([...this.yClusters].reverse()) }]),
      ...(this.xClusters.length === 0
        ? []
        : [{ label: t('model.statColumnClusters'), value: Heatmap.clusterList(this.xClusters) }]),
      // A grid of nothing but holes has no range, and `-Infinity` is not one.
      { label: t('model.statMinValue'), value: isMeasured(this.min) ? reading(this.min) : missingCell() },
      { label: t('model.statMaxValue'), value: isMeasured(this.max) ? reading(this.max) : missingCell() },
    ];

    if (measured.length < cells.length) {
      // The class goes to some lengths to keep an undrawn cell distinct from
      // a zero, and then said nothing about how many there are. A calendar is
      // the case that makes it matter: two years of ten records is 731 cells
      // with 721 holes, and `Rows`, `Columns` and the range above read as 742
      // readings. Only where there is a hole, so an ordinary full grid gains
      // no line.
      stats.push({
        label: t('model.statCellsWithAValue'),
        value: t('model.countOfTotal', { count: measured.length, total: cells.length }),
      });
    }

    // Where the extremes are, not only what they are. "Where is the hot
    // spot?" is what a heatmap is read for, and a reader given two bare
    // numbers is left to walk up to rows x columns cells for the answer the
    // extrema menu already computes. Named without their values, which stay
    // in the two stats above, read as the z axis reads them; withheld
    // when both name one cell, as a constant or single-valued grid does,
    // since "highest" and "lowest" would then point at the same place.
    // Where several cells hold an extreme, the first is named: the cell
    // `]` and `[` land on first.
    const [hottest] = this.findGlobalExtrema('max');
    const [coldest] = this.findGlobalExtrema('min');
    if (
      hottest !== undefined && coldest !== undefined
      && (hottest.row !== coldest.row || hottest.col !== coldest.col)
    ) {
      const hottestAt = this.cellName(hottest.row, hottest.col);
      const coldestAt = this.cellName(coldest.row, coldest.col);
      if (hottestAt !== null && coldestAt !== null) {
        stats.push(
          { label: t('model.statHighestCell'), value: hottestAt },
          { label: t('model.statLowestCell'), value: coldestAt },
        );
      }
    }

    // Sized off the grid, for the reason the row labels below are read off it
    // rather than counted from: `Columns` states the grid, and a header row
    // taken from `x` instead put a fourth column name over three columns of
    // cells -- a table naming something the reader cannot reach, under a count
    // saying it is not there. A column the labels do not reach is numbered
    // rather than left blank, the way an unnamed series is `Curve 2`: the
    // cursor can stand in it, so it needs a name to be announced under. A
    // column the labels do reach is headed as the cursor names it, through
    // the x axis's format ({@link columnLabel}), as the row labels in the
    // first column are read through the y axis's.
    const columns = this.heatmapValues[0] ?? [];
    const headers = [
      this.yAxis,
      ...columns.map((_cell, c) => (this.x[c] === undefined
        ? t('model.fallbackColumn', { index: c + 1 })
        : this.columnLabel(c))),
    ];
    // Walked over the grid, so a label array longer than the payload cannot
    // index past the end of it -- `this.heatmapValues[r]` was `undefined` and
    // `.map` threw, inside a getter the `d` keypress calls with nothing
    // between it and the command.
    //
    // Reversed, so the table reads top row first as the chart draws it and as
    // `HeatmapData.y` authored it. The constructor turns the payload over so
    // that model row 0 is the *bottom* of the grid, which is what makes
    // ArrowUp move visually up; the braille service writes it top row first,
    // and the table is the other surface a reader compares with the drawing
    // rather than walks.
    const rows: (string | number)[][] = this.heatmapValues
      .map((row, r) => [
        this.yBins?.[r] === undefined ? this.y[r] ?? '' : this.binText(this.yBins[r], 'y'),
        // `NaN` in a table cell reads as the string "NaN", which is a value.
        ...row.map(cell => (isMeasured(cell) ? cell : missingCell())),
      ])
      .reverse();

    // The leading column names a row of the grid, so it sits on y; every other
    // column holds cell magnitudes, which are z -- the axis the colorbar is
    // labelled and formatted from -- even though its header names an x level.
    // Sized off the same grid row as the headers, so the two cannot part.
    // A row named by its bin is worded already, each edge formatted.
    const columnAxes: DescriptionState['dataTable']['columnAxes'] = [
      this.yBins === undefined ? 'y' : undefined,
      ...columns.map<AxisType>(() => 'z'),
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
   * How a cell is named where the description points at one.
   *
   * Column first, then row, which is the order the extrema menu names them in
   * -- so the dialog and the go-to list send a reader to the same place in the
   * same words. Both take the words from {@link cellLabels}.
   *
   * @param row - The cell's grid row
   * @param col - The cell's grid column
   * @returns The pair of labels, or null when the grid outruns them
   */
  private cellName(row: number, col: number): string | null {
    const [column, band] = this.cellLabels(row, col);
    return column === undefined || band === undefined
      ? null
      : t('model.heatmapCellName', { column, row: band });
  }

  /**
   * A cell's column and row as the cursor announces them: each label read
   * through its axis's declared format, as the text service reads `main` and
   * `cross`, and left as written where the axis declares none.
   *
   * The one place a cell is named for the description's highest and lowest
   * cell and for every target of the extrema menu. The two named the cell by
   * its raw labels, and the menu then formatted the column alone on its way
   * to the dialog, so a heatmap declaring an x format read one column two
   * ways, and one declaring a y format read its row unformatted in both.
   *
   * @param row - The cell's grid row
   * @param col - The cell's grid column
   * @returns The column's name, then the row's, in the order
   *   {@link extremumAt} takes them; each undefined where the grid outruns
   *   its labels
   */
  private cellLabels(row: number, col: number): [column: string, row: string] {
    const bin = this.yBins?.[row];
    if (bin !== undefined) {
      return [this.columnLabel(col), this.binText(bin, 'y')];
    }
    const band = this.y[row];
    const formatY = this.authoredFormat('y');
    return [
      this.columnLabel(col),
      formatY === null || band === undefined ? band : formatY(band),
    ];
  }

  /**
   * A column's or row's bin as the cursor announces it: "{min} through
   * {max}" in the reader's language, each edge in the axis's format.
   *
   * @param bin - The bin
   * @param axis - The axis it lies on
   * @returns The bin in words
   */
  private binText(bin: BinRange, axis: AxisType): string {
    const format = this.authoredFormat(axis) ?? defaultFormat;
    return t('text.rangeThrough', { min: format(bin.min), max: format(bin.max) });
  }

  /**
   * A column's label as the cursor announces it: read through the x axis's
   * declared format, and left as written where the axis declares none.
   *
   * The column half of {@link cellLabels}, and what heads the column in the
   * description's data table, so the table names a column in the words the
   * cursor, the description's cells and the extrema menu use.
   *
   * @param col - The grid column
   * @returns The label, undefined where the grid outruns its labels
   */
  private columnLabel(col: number): string {
    const bin = this.xBins?.[col];
    if (bin !== undefined) {
      return this.binText(bin, 'x');
    }
    const column = this.x[col];
    const formatX = this.authoredFormat('x');
    return formatX === null || column === undefined ? column : formatX(column);
  }

  protected get dimension(): Dimension {
    return {
      rows: this.heatmapValues.length,
      cols: this.heatmapValues[this.row]?.length ?? 0,
    };
  }

  /**
   * The label of the column the cursor is in.
   *
   * A heatmap has no `points`, so the base implementation fell back to
   * scanning `values` -- a grid of magnitudes with no X in it -- and handed the
   * focused cell's magnitude to the next layer as the reader's X.
   * @returns The current column's label, or null when the cursor is off the grid
   */
  public override getCurrentXValue(): XValue | null {
    return this.x[this.col] ?? null;
  }

  /**
   * Moves to the column labelled `xValue`, staying on the current row.
   *
   * Column labels are strings, so a numeric X arriving from a neighbouring
   * layer is matched by its spelling: a grid whose columns are `'1'`, `'2'`,
   * `'3'` answers `moveToXValue(3)` with its third column. There is no
   * nearest-column fallback: a label that is not there is not there, and the
   * base implementation's search of the magnitudes instead was the bug.
   * @param xValue - The column label to move to
   * @returns True when a column carries that label and the cursor moved
   */
  public override moveToXValue(xValue: XValue): boolean {
    const label = String(xValue);
    const col = this.x.findIndex(candidate => String(candidate) === label);
    if (col === -1) {
      return false;
    }
    return this.moveToIndex(this.row, col);
  }

  private mapToSvgElements(
    selector?: string | (string | null)[][],
  ): (SVGElement | null)[][] | null {
    if (!selector) {
      return null;
    }

    const numRows = this.heatmapValues.length;
    const numCols = this.heatmapValues[0]?.length ?? 0;
    // Nothing to pair a selector with. A producer with no cells to draw still
    // emits the selector its template always emits, and a throw here left
    // the constructor and the figure with it.
    if (numRows === 0 || numCols === 0) {
      return null;
    }

    // A flat list of strings is not a grid: it is the pre-4.0 shape, the one
    // selector that names every cell, which maidr.js read by handing the list
    // to the DOM. r-maidr's heat maps emitted exactly that. Read it as the
    // joined selector list, with a warning, rather than as a grid whose rows
    // are not lists -- which fails as a whole and cost those charts their
    // highlight.
    let flatSelector: unknown = selector;
    const joined = joinSelectorList(selector);
    if (joined !== null) {
      warnSelectors(this.layer, legacyListProblem((selector as unknown[]).length));
      flatSelector = joined;
    }

    // Per-cell selector grid: `selector[r][c]` resolves to the SVG element for
    // logical row `r`, column `c`. Used by adapters (e.g. Highcharts) that
    // stamp coordinate attributes onto cells so the model→DOM mapping is
    // independent of DOM insertion order.
    if (Array.isArray(flatSelector)) {
      if (selector.length !== numRows) {
        return null;
      }
      const svgElements: (SVGElement | null)[][] = [];
      for (let r = 0; r < numRows; r++) {
        const rowSelectors = selector[r];
        if (!Array.isArray(rowSelectors) || rowSelectors.length !== numCols) {
          return null;
        }
        const row: (SVGElement | null)[] = [];
        for (let c = 0; c < numCols; c++) {
          // A cell the chart drew nothing at. Kept as a hole rather than
          // failing the grid: a calendar's first and last columns are ragged
          // -- the slots before January's first weekday and after December's
          // last are not drawn -- and dropping the whole grid over them would
          // cost the other 360 days their highlight (#1174).
          const cellSelector = rowSelectors[c];
          if (cellSelector === null || cellSelector === undefined) {
            row.push(null);
            continue;
          }
          // Routed through `Svg` rather than `document` so a grid cell holding
          // an unusable selector degrades to "no highlight" instead of throwing.
          const el = Svg.selectElement<SVGElement>(cellSelector, false);
          if (!el) {
            // A named selector that resolves to nothing is a mapping the
            // adapter got wrong, not a cell that was never drawn, so the grid
            // still fails as a whole.
            return null;
          }
          row.push(el);
        }
        svgElements.push(row);
      }
      return svgElements;
    }

    if (typeof flatSelector !== 'string') {
      return null;
    }
    const domElements = Svg.selectAllElements(flatSelector, false);

    // Plotly renders heatmaps as a single <image> element (canvas PNG).
    // Create transparent overlay rects so the highlight service can work.
    if (
      domElements.length === 1
      && domElements[0] instanceof SVGImageElement
    ) {
      return this.createOverlayRects(domElements[0], numRows, numCols);
    }

    if (domElements.length === 0 || domElements.length !== numRows * numCols) {
      return null;
    }

    const svgElements = new Array<Array<SVGElement>>();
    if (domElements[0] instanceof SVGPathElement) {
      for (let r = 0; r < numRows; r++) {
        const rowIndex = numRows - 1 - r;
        const row = new Array<SVGElement>();
        for (let c = 0; c < numCols; c++) {
          const flatIndex = rowIndex * numCols + c;
          row.push(domElements[flatIndex]);
        }
        svgElements.push(row);
      }
    } else if (domElements[0] instanceof SVGRectElement) {
      // If layer.domMapping?.order === 'row', use row-major mapping for rects.
      // Otherwise, preserve current default: column-major mapping.
      if (this.layer.domMapping?.order === 'row') {
        // Rects are laid out top-to-bottom row-major in the DOM (as produced
        // by a standard D3 heatmap join). The model has already reversed
        // `heatmapValues` so row 0 = bottom of the visual grid (Cartesian
        // convention, matches navigation where UP increments row). Flip the
        // DOM row index so the highlight tracks that same reversal, mirroring
        // what the SVGPath branch above does.
        for (let r = 0; r < numRows; r++) {
          const rowIndex = numRows - 1 - r;
          const row = new Array<SVGElement>();
          for (let c = 0; c < numCols; c++) {
            const flatIndex = rowIndex * numCols + c;
            row.push(domElements[flatIndex]);
          }
          svgElements.push(row);
        }
      } else {
        for (let r = 0; r < numRows; r++) {
          const row = new Array<SVGElement>();
          for (let c = 0; c < numCols; c++) {
            const flatIndex = c * numRows + r;
            row.push(domElements[flatIndex]);
          }
          svgElements.push(row);
        }
      }
    }

    return svgElements;
  }

  /**
   * Create transparent overlay <rect> elements on top of a heatmap drawn as one
   * <image> element, as Plotly's and Observable Plot's raster are, so the
   * highlight service can target individual cells.
   */
  private createOverlayRects(
    imageEl: SVGImageElement,
    numRows: number,
    numCols: number,
  ): SVGElement[][] | null {
    const imgX = Number.parseFloat(imageEl.getAttribute('x') ?? '0');
    const imgY = Number.parseFloat(imageEl.getAttribute('y') ?? '0');
    const imgW = Number.parseFloat(imageEl.getAttribute('width') ?? '0');
    const imgH = Number.parseFloat(imageEl.getAttribute('height') ?? '0');

    if (imgW === 0 || imgH === 0) {
      return null;
    }

    const cellW = imgW / numCols;
    const cellH = imgH / numRows;
    const parent = imageEl.parentElement;
    if (!parent) {
      return null;
    }

    const svgNS = 'http://www.w3.org/2000/svg';
    const svgElements = new Array<Array<SVGElement>>();
    // An image may be placed by its transform, which can also turn it over, as
    // Observable Plot does with a raster whose y runs up. A cell drawn under
    // the same transform is then counted from the other end.
    const transform = imageEl.getAttribute('transform');
    const scales = /\bscale\(\s*(-?[\d.]+)(?:[\s,]+(-?[\d.]+))?/.exec(transform ?? '');
    const isMirrored = Number(scales?.[1] ?? 1) < 0;
    const isUpsideDown = Number(scales?.[2] ?? scales?.[1] ?? 1) < 0;

    for (let r = 0; r < numRows; r++) {
      // Row 0 is the bottom of the visual grid, the same convention the rect
      // and path branches above flip the DOM index for. SVG `y` grows
      // downward, so the bottom row is the last band of the image and the
      // index has to be turned over to land on it (#971).
      const band = isUpsideDown ? r : numRows - 1 - r;
      const row = new Array<SVGElement>();
      for (let c = 0; c < numCols; c++) {
        const rect = document.createElementNS(svgNS, 'rect') as SVGRectElement;
        if (transform) {
          rect.setAttribute('transform', transform);
        }
        rect.setAttribute('x', String(imgX + (isMirrored ? numCols - 1 - c : c) * cellW));
        rect.setAttribute('y', String(imgY + band * cellH));
        rect.setAttribute('width', String(cellW));
        rect.setAttribute('height', String(cellH));
        rect.setAttribute('fill', 'transparent');
        rect.setAttribute('stroke', 'none');
        rect.setAttribute('pointer-events', 'none');
        Svg.markOwned(rect);
        parent.appendChild(rect);
        row.push(rect);
      }
      svgElements.push(row);
    }

    return svgElements;
  }

  /**
   * Updates the visual position of the current point to safe bounds
   */
  protected override updateVisualPointPosition(): void {
    // Ensure we're within bounds
    const { row: safeRow, col: safeCol } = this.getSafeIndices();
    this.row = safeRow;
    this.col = safeCol;
  }

  /**
   * Moves to the next cell matching the comparison criteria in the specified direction
   * @param direction - Direction to search (left, right, up, or down)
   * @param type - Comparison type (lower or higher than current value)
   * @returns True if a matching cell was found and moved to
   */
  public override moveToNextCompareValue(direction: 'left' | 'right' | 'up' | 'down', type: 'lower' | 'higher'): boolean {
    switch (direction) {
      case 'left':
      case 'right':
        return this.search_in_row(direction, type);
      case 'up':
      case 'down':
        return this.search_in_col(direction, type);
      default:
        this.notifyRotorBounds();
        return false;
    }
  }

  /**
   * Searches for a matching value in the current row
   * @param direction - Search direction (left or right)
   * @param type - Comparison type (lower or higher)
   * @returns True if a matching value was found
   */
  public search_in_row(direction: 'left' | 'right', type: 'lower' | 'higher'): boolean {
    const cols = this.heatmapValues[this.row].length;
    const current_col = this.col;

    const step = direction === 'left' ? -1 : 1;
    let i = current_col + step;
    while (i >= 0 && i < cols) {
      if (this.compare(this.heatmapValues[this.row][i], this.heatmapValues[this.row][current_col], type)) {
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
   * Searches for a matching value in the current column
   * @param direction - Search direction (up or down)
   * @param type - Comparison type (lower or higher)
   * @returns True if a matching value was found
   */
  public search_in_col(direction: 'up' | 'down', type: 'lower' | 'higher'): boolean {
    const rows = this.heatmapValues.length;
    const current_row = this.row;

    const step = direction === 'up' ? 1 : -1;
    let i = current_row + step;
    while (i >= 0 && i < rows) {
      if (this.compare(this.heatmapValues[i][this.col], this.heatmapValues[current_row][this.col], type)) {
        this.row = i;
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
   * Moves upward in rotor mode to find lower or higher values
   * @param mode - Comparison mode (lower or higher)
   * @returns True if movement was successful
   */
  public override moveUpRotor(mode: 'lower' | 'higher'): boolean {
    return this.moveToNextCompareValue('up', mode);
  }

  /**
   * Moves downward in rotor mode to find lower or higher values
   * @param mode - Comparison mode (lower or higher)
   * @returns True if movement was successful
   */
  public override moveDownRotor(mode: 'lower' | 'higher'): boolean {
    return this.moveToNextCompareValue('down', mode);
  }

  /**
   * Maps SVG elements to their center coordinates for click navigation
   * @returns Array of center coordinates with row/col indices or null
   */
  protected mapSvgElementsToCenters():
    | { x: number; y: number; row: number; col: number; element: SVGElement }[]
    | null {
    const svgElements: (SVGElement | SVGElement[] | null)[][] | null = this.highlightValues;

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
   * Finds the nearest heatmap cell to the given coordinates
   * @param x - X coordinate
   * @param y - Y coordinate
   * @returns Nearest cell information or null
   */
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

    // loop through highlightCenters to find nearest point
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
   * Gets extrema targets for the heatmap trace
   * @returns Array of extrema targets for navigation
   */
  public override getExtremaTargets(): ExtremaTarget[] {
    const targets: ExtremaTarget[] = [];
    const currentRow = this.row;
    const currentCol = this.col;

    // 1. Global Maximum, at every cell holding it. Two cells at the maximum
    // are two places a reader can be sent, and `]` walks the ones listed
    // here; a target for the first cell alone hid the others from it.
    for (const globalMax of this.findGlobalExtrema('max')) {
      targets.push({
        ...extremumAt(t('model.extremaGlobalMaximum'), ...this.cellLabels(globalMax.row, globalMax.col)),
        value: globalMax.value,
        pointIndex: globalMax.row * this.heatmapValues[0].length + globalMax.col,
        segment: 'global',
        type: 'max',
        navigationType: 'group',
        groupIndex: globalMax.row,
        categoryIndex: globalMax.col,
        xValue: this.x[globalMax.col],
      });
    }

    // 2. Global Minimum, at every cell holding it, for `[`.
    for (const globalMin of this.findGlobalExtrema('min')) {
      targets.push({
        ...extremumAt(t('model.extremaGlobalMinimum'), ...this.cellLabels(globalMin.row, globalMin.col)),
        value: globalMin.value,
        pointIndex: globalMin.row * this.heatmapValues[0].length + globalMin.col,
        segment: 'global',
        type: 'min',
        navigationType: 'group',
        groupIndex: globalMin.row,
        categoryIndex: globalMin.col,
        xValue: this.x[globalMin.col],
      });
    }

    // 3. Maximum on current row
    const rowMax = this.findRowExtrema(currentRow, 'max');
    if (rowMax) {
      targets.push({
        ...extremumAt(t('model.extremaRowMaximum'), ...this.cellLabels(currentRow, rowMax.col)),
        value: rowMax.value,
        pointIndex: currentRow * this.heatmapValues[0].length + rowMax.col,
        segment: `row-${currentRow}`,
        type: 'max',
        navigationType: 'group',
        groupIndex: currentRow,
        categoryIndex: rowMax.col,
        xValue: this.x[rowMax.col],
      });
    }

    // 4. Minimum on current row
    const rowMin = this.findRowExtrema(currentRow, 'min');
    if (rowMin) {
      targets.push({
        ...extremumAt(t('model.extremaRowMinimum'), ...this.cellLabels(currentRow, rowMin.col)),
        value: rowMin.value,
        pointIndex: currentRow * this.heatmapValues[0].length + rowMin.col,
        segment: `row-${currentRow}`,
        type: 'min',
        navigationType: 'group',
        groupIndex: currentRow,
        categoryIndex: rowMin.col,
        xValue: this.x[rowMin.col],
      });
    }

    // 5. Maximum on current column
    const colMax = this.findColExtrema(currentCol, 'max');
    if (colMax) {
      targets.push({
        ...extremumAt(t('model.extremaColumnMaximum'), ...this.cellLabels(colMax.row, currentCol)),
        value: colMax.value,
        pointIndex: colMax.row * this.heatmapValues[0].length + currentCol,
        segment: `col-${currentCol}`,
        type: 'max',
        navigationType: 'group',
        groupIndex: colMax.row,
        categoryIndex: currentCol,
        xValue: this.x[currentCol],
      });
    }

    // 6. Minimum on current column
    const colMin = this.findColExtrema(currentCol, 'min');
    if (colMin) {
      targets.push({
        ...extremumAt(t('model.extremaColumnMinimum'), ...this.cellLabels(colMin.row, currentCol)),
        value: colMin.value,
        pointIndex: colMin.row * this.heatmapValues[0].length + currentCol,
        segment: `col-${currentCol}`,
        type: 'min',
        navigationType: 'group',
        groupIndex: colMin.row,
        categoryIndex: currentCol,
        xValue: this.x[currentCol],
      });
    }

    return targets;
  }

  /**
   * Finds every cell holding the heatmap's maximum or minimum.
   *
   * All of them, not only the first: the bracket keys walk the cells this
   * returns, and a grid often holds its extreme in several -- a correlation
   * matrix has 1 all along its diagonal. They come bottom row first and left
   * to right along a row, the order the cursor counts rows and columns in.
   *
   * Matched against the range the constructor measured, which leaves the
   * holes out (#1191). A hole is `NaN` and equals nothing, so it is never
   * returned; a grid with nothing measured has no range and returns no cell.
   * @param type - Whether to find 'max' or 'min'
   * @returns The row, col and value of each cell holding the extreme
   */
  private findGlobalExtrema(type: 'max' | 'min'): { row: number; col: number; value: number }[] {
    const value = type === 'max' ? this.max : this.min;
    if (!isMeasured(value)) {
      return [];
    }

    const span = this.valueSpan;
    const cells: { row: number; col: number; value: number }[] = [];
    for (let r = 0; r < this.heatmapValues.length; r++) {
      for (let c = 0; c < this.heatmapValues[r].length; c++) {
        if (MathUtil.nearlyEqualInRange(this.heatmapValues[r][c], value, span)) {
          cells.push({ row: r, col: c, value });
        }
      }
    }
    return cells;
  }

  /**
   * Finds the maximum or minimum in a specific row
   * @param rowIndex - The row index to search
   * @param type - Whether to find 'max' or 'min'
   * @returns Object with col and value of the extrema
   */
  private findRowExtrema(rowIndex: number, type: 'max' | 'min'): { col: number; value: number } | null {
    if (rowIndex < 0 || rowIndex >= this.heatmapValues.length) {
      return null;
    }

    const row = this.heatmapValues[rowIndex];
    if (row.length === 0) {
      return null;
    }

    let extremaCol = -1;
    let extremaValue = Number.NaN;

    for (let c = 0; c < row.length; c++) {
      const value = row[c];
      if (!isMeasured(value)) {
        continue;
      }
      const better = extremaCol === -1
        || (type === 'max' ? value > extremaValue : value < extremaValue);
      if (better) {
        extremaValue = value;
        extremaCol = c;
      }
    }

    if (extremaCol === -1) {
      // A row of holes has no extreme, so it offers no target rather than one
      // that lands on a cell with nothing to announce.
      return null;
    }

    return { col: extremaCol, value: extremaValue };
  }

  /**
   * Finds the maximum or minimum in a specific column
   * @param colIndex - The column index to search
   * @param type - Whether to find 'max' or 'min'
   * @returns Object with row and value of the extrema
   */
  private findColExtrema(colIndex: number, type: 'max' | 'min'): { row: number; value: number } | null {
    if (this.heatmapValues.length === 0 || colIndex < 0 || colIndex >= this.heatmapValues[0].length) {
      return null;
    }

    let extremaRow = -1;
    let extremaValue = Number.NaN;

    for (let r = 0; r < this.heatmapValues.length; r++) {
      const value = this.heatmapValues[r][colIndex];
      if (!isMeasured(value)) {
        continue;
      }
      const better = extremaRow === -1
        || (type === 'max' ? value > extremaValue : value < extremaValue);
      if (better) {
        extremaValue = value;
        extremaRow = r;
      }
    }

    if (extremaRow === -1) {
      return null;
    }

    return { row: extremaRow, value: extremaValue };
  }

  /**
   * Navigates to a specific extrema target in the heatmap
   * @param target - The extrema target to navigate to
   */
  public override navigateToExtrema(target: ExtremaTarget): void {
    if (target.groupIndex !== undefined && target.categoryIndex !== undefined) {
      // Navigate to the specified row and column
      this.row = target.groupIndex;
      this.col = target.categoryIndex;

      // Use common finalization method
      this.finalizeNavigation();
    }
  }

  /**
   * Every cell, as the `o` list offers them: by its value, narrowed to the
   * column or the row the reader is on.
   *
   * @returns The list, or null for fewer than two cells
   */
  public override getObjectList(): ChartObjectList | null {
    const columns = this.x.map((_, col) => this.columnLabel(col));
    const rows = this.y.map((_, row) => this.cellLabels(row, 0)[1]);
    const entered = !this.isInitialEntry;
    return buildObjectList({
      count: counter('model.objectCellsOne', 'model.objectCellsMany'),
      items: this.heatmapValues.flatMap((values, row) => values.map((value, col) => ({
        label: t('model.ganttLabelled', { name: columns[col] ?? '', label: rows[row] ?? '' }),
        row,
        col,
        value: { label: this.z, value, axis: 'z' as const },
        groups: [
          ...(col === this.col ? ['column'] : []),
          ...(row === this.row ? ['row'] : []),
          ...(isMeasured(value) ? [] : [NO_DATA_FILTER]),
        ],
      }))),
      measures: [valueMeasure(this.z)],
      filters: [
        ...(entered
          ? [
              sharedFilter('column', this.xAxis, columns[this.col] ?? ''),
              sharedFilter('row', this.yAxis, rows[this.row] ?? ''),
            ]
          : []),
        noDataFilter(),
      ],
    });
  }
}
