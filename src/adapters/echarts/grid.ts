/**
 * The ECharts series that hand over a summary already computed.
 *
 * A heat grid and a price chart both sit on the cartesian axes the bar family
 * uses, and both differ from it in the same way: a datum is not one magnitude
 * but a set of them, and ECharts has already worked them out. Measured on
 * echarts 6.1.0, the model reports them under named dimensions:
 *
 *     heatmap      ['x', 'y', 'value']
 *     candlestick  ['base', 'open', 'close', 'lowest', 'highest']
 *
 * so neither needs anything recovered from the drawing. Both draw exactly one
 * filled mark per datum -- a cell, a candle body with its wick -- which is the
 * same shape `markPerDatum` already counts and stamps for a bar.
 *
 * Tier 2b of #1195. `boxplot` and `radar` are measured and deliberately left
 * for later: see the note at the foot of this file.
 */

import type {
  BoxPoint,
  CandlestickPoint,
  HeatmapData,
  MaidrLayer,
} from '@type/grammar';
import type {
  EChartsComponentModel,
  EChartsList,
  EChartsSeriesModel,
} from './types';
import { Orientation, TraceType } from '@type/grammar';
import { nextId } from '../shared/selectorUtil';

/** The series types this module reads. */
export const GRID_VALUE: ReadonlySet<string> = new Set([
  'heatmap',
  'candlestick',
  'boxplot',
]);

/** The category names an axis was drawn with, in axis order. */
export interface AxisCategories {
  x: string[];
  y: string[];
  /**
   * Whether the x axis is drawn `inverse`, its first category at the right.
   * Absent reads as false, as ECharts defaults it.
   */
  xInverse?: boolean;
  /**
   * Whether the y axis is drawn `inverse`, its first category at the top.
   * Absent reads as false, as ECharts defaults it.
   */
  yInverse?: boolean;
}

/** The titles the chart wrote beside each axis. */
export interface AxisNames {
  x: string;
  y: string;
}

/**
 * Whether an axis entry is the per-label object form.
 *
 * @param entry - One entry of a category axis' `data`
 * @returns True when the label is carried on a `value` field
 */
function carriesLabel(entry: unknown): entry is { value: unknown } {
  return typeof entry === 'object' && entry !== null && 'value' in entry;
}

/**
 * Reads a category axis' own labels.
 *
 * An entry is not always the label itself: a category axis' `data` takes a
 * per-label object -- `{ value: 'Mon', textStyle: { color: 'red' } }` -- so
 * an author who styles one label writes the whole entry that way. Stringified
 * whole, that entry reads as `[object Object]`, and these labels are the only
 * handle a heat grid's reader has: they become `HeatmapData.x` / `.y` and are
 * announced on every row and column move, while the numbers stay right and
 * say nothing is wrong.
 *
 * @param axis - The axis component, when the chart declared one
 * @returns The labels in axis order, empty when the axis carries numbers
 */
export function categoriesOf(axis: EChartsComponentModel | undefined): string[] {
  const data = axis?.get('data');
  if (!Array.isArray(data)) {
    return [];
  }
  return data.map((entry: unknown) => {
    const label = carriesLabel(entry) ? entry.value : entry;
    return typeof label === 'string' ? label : String(label);
  });
}

/**
 * Builds the layer for one heatmap series.
 *
 * ECharts numbers a cell by **axis index**, not by name, and a category y
 * axis runs bottom-up -- measured, a 2x2 grid reports its four cells as
 * `[0,0]`, `[0,1]`, `[1,0]`, `[1,1]` with `y = 0` at the bottom.
 * `HeatmapData.y` and `points` are top-first, so the rows are turned over on
 * the way out.
 *
 * Unless the axis is `inverse`. Measured on echarts 6.1.0, an inverse y axis
 * draws `y = 0` at the top, and an inverse x axis draws `x = 0` at the right.
 * Read as an upright grid, the first chart was walked upside down -- the
 * reader started on the top row and ArrowUp moved down the page -- and the
 * second mirrored, with ArrowRight moving left. So each axis is asked which
 * end its index 0 is drawn at.
 *
 * A cell the chart drew nothing at stays `null` rather than becoming a zero:
 * a grid is a rectangle and the data need not fill it (#1191).
 *
 * @param seriesModel - The series to read
 * @param axes        - The category names of both axes
 * @param names       - The axis titles
 * @param selectorFor - One selector per drawn cell, in data order
 * @returns The layer, or `undefined` when the grid has no named axes to sit on
 */
export function heatmapLayer(
  seriesModel: EChartsSeriesModel,
  axes: AxisCategories,
  names: AxisNames,
  selectorFor: string[] | undefined,
): MaidrLayer | undefined {
  if (axes.x.length === 0 || axes.y.length === 0) {
    return undefined;
  }

  const rows = axes.y.length;
  const columns = axes.x.length;
  const points: (number | null)[][] = Array.from(
    { length: rows },
    () => Array.from({ length: columns }, () => null),
  );
  const grid: (string | null)[][] = Array.from(
    { length: rows },
    () => Array.from({ length: columns }, () => null),
  );

  // Where each axis index is drawn: the row counted from the top, the column
  // from the left.
  const topRow = (row: number): number => (axes.yInverse ? row : rows - 1 - row);
  const leftColumn = (column: number): number => (axes.xInverse ? columns - 1 - column : column);

  placedCells(seriesModel, axes).forEach((cell, drawn) => {
    const top = topRow(cell.row);
    const left = leftColumn(cell.column);
    points[top][left] = cell.value;
    // The selector grid runs bottom row first, the reverse of `points`.
    grid[rows - 1 - top][left] = selectorFor?.[drawn] ?? null;
  });

  const named = seriesModel.get('name');
  const name = typeof named === 'string' ? named : '';
  const payload: HeatmapData = {
    x: axes.xInverse ? [...axes.x].reverse() : axes.x,
    y: axes.yInverse ? axes.y : [...axes.y].reverse(),
    points,
  };

  return {
    id: nextId('layer'),
    type: TraceType.HEATMAP,
    ...(name ? { name } : {}),
    ...(selectorFor ? { selectors: grid } : {}),
    axes: {
      x: { label: names.x || undefined },
      y: { label: names.y || undefined },
    },
    data: payload,
  };
}

/**
 * How many cells a heatmap series actually drew.
 *
 * @param seriesModel - The series to read
 * @param axes        - The category names of both axes
 * @returns The number of cells that carry a value inside the grid
 */
export function drawnGridCount(
  seriesModel: EChartsSeriesModel,
  axes: AxisCategories,
): number {
  return placedCells(seriesModel, axes).length;
}

/** One cell that was drawn, at the axis indices ECharts placed it by. */
export interface PlacedCell {
  row: number;
  column: number;
  value: number;
}

/**
 * The cells a heatmap series drew, in data order.
 *
 * The count check and the layer ask the same question -- which cells reached
 * the page -- so they ask it in one place. Two copies of this predicate would
 * agree until one of them was edited, and the disagreement would show up as a
 * selector list one longer than the marks it addresses: every cell after the
 * first divergence outlined one place off, silently.
 *
 * A cell is drawn when it has whole, non-negative coordinates, a finite
 * value, and a place inside the axes. Each of those was measured against a
 * real chart: `[0.5, 0.5]` and `[5, 5]` on a 2x2 grid are both kept in the
 * model, and a `null` or `'-'` value is kept as `null`.
 *
 * @param seriesModel - The series to read
 * @param axes        - The category names of both axes
 * @returns One entry per drawn cell, in the order the data declared them
 */
export function placedCells(
  seriesModel: EChartsSeriesModel,
  axes: AxisCategories,
): PlacedCell[] {
  const data = seriesModel.getData();
  const cells: PlacedCell[] = [];
  for (let index = 0; index < data.count(); index++) {
    const column = whole(data.get('x', index));
    const row = whole(data.get('y', index));
    const value = data.get('value', index);
    if (column === null || row === null || !measured(value)) {
      continue;
    }
    if (row >= axes.y.length || column >= axes.x.length) {
      continue;
    }
    cells.push({ row, column, value });
  }
  return cells;
}

/**
 * Builds the layer for one candlestick series.
 *
 * ECharts hands over the four prices already named -- `open`, `close`,
 * `lowest`, `highest` -- so nothing is recovered from the drawing. The
 * period's label comes from the category axis through `getName`, the way
 * every other categorical reading here takes it.
 *
 * `volatility` is the day's range, which is the convention every other
 * candlestick producer in this tree uses.
 *
 * The selectors go in `CandlestickSelector.body` and not in a bare list.
 * `Candlestick.mapToSvgElements` reads an array as the *legacy* shape -- one
 * selector for the whole chart -- and takes `selectors[0]` for every candle,
 * so a per-candle list would outline the first candle wherever the reader
 * stood. Only `body` is filled: ECharts draws a candle as one path holding
 * the body and its wick together, so there is no separate element to name a
 * wick with, and the trace derives what it can from the body.
 *
 * @param seriesModel - The series to read
 * @param names       - The axis titles
 * @param selectors   - One selector per drawn candle, in data order
 * @returns The layer
 */
export function candlestickLayer(
  seriesModel: EChartsSeriesModel,
  names: AxisNames,
  selectors: string[] | undefined,
): MaidrLayer {
  const data = seriesModel.getData();
  const points: CandlestickPoint[] = [];

  for (let index = 0; index < data.count(); index++) {
    const candle = pricesOf(seriesModel, index);
    if (!candle) {
      continue;
    }
    points.push({
      value: data.getName(index) || `${index + 1}`,
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close,
      volatility: candle.high - candle.low,
    });
  }

  const named = seriesModel.get('name');
  const name = typeof named === 'string' ? named : '';

  return {
    id: nextId('layer'),
    type: TraceType.CANDLESTICK,
    ...(name ? { name } : {}),
    ...(selectors ? { selectors: { body: selectors } } : {}),
    axes: {
      x: { label: names.x || undefined },
      y: { label: names.y || undefined },
    },
    data: points,
  };
}

/**
 * How many candles a series actually drew.
 *
 * @param seriesModel - The series to read
 * @returns The number of periods that carry all four prices
 */
export function drawnCandleCount(seriesModel: EChartsSeriesModel): number {
  const data = seriesModel.getData();
  let drawn = 0;
  for (let index = 0; index < data.count(); index++) {
    if (pricesOf(seriesModel, index)) {
      drawn += 1;
    }
  }
  return drawn;
}

/**
 * One period's four prices, when it carries all of them.
 *
 * A candle needs every one to be drawn at all, so a period missing any is a
 * period the chart put nothing on the page for.
 *
 * @param seriesModel - The series to read
 * @param index       - Which period to read
 * @returns The four prices, or `undefined` when one is missing
 */
function pricesOf(
  seriesModel: EChartsSeriesModel,
  index: number,
): { open: number; close: number; low: number; high: number } | undefined {
  const data = seriesModel.getData();
  const open = data.get('open', index);
  const close = data.get('close', index);
  const low = data.get('lowest', index);
  const high = data.get('highest', index);

  if (!measured(open) || !measured(close) || !measured(low) || !measured(high)) {
    return undefined;
  }
  return { open, close, low, high };
}

function measured(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * An axis index, which is what a heatmap datum carries in place of a name.
 *
 * @param value - The coordinate as the model reports it
 * @returns The index, or `null` when it is not a whole number
 */
function whole(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    return null;
  }
  return value;
}

/**
 * Reads a `boxplot` as the five-number summary it hands over.
 *
 * Measured, the series carries `['base', 'min', 'Q1', 'median', 'Q3', 'max']`
 * with one row per box and `getName(i)` answering the category, so the
 * reading is a transcription -- nothing is derived from the drawing.
 *
 * **It is read without an outline, and that is a property of the drawing
 * rather than a gap in the measurement.** `BoxSelector` wants one selector
 * for each part -- the whiskers, the box, the median, each outlier -- and ECharts
 * draws all of them as **one path**. Colour-tagged, a two-box chart yields
 * exactly two filled paths, and each one's `d` is the box rectangle, a `Z`,
 * and then the whiskers:
 *
 *     M177.5 234.59 L227.5 234.59 L227.5 150.41 L177.5 150.41 Z M202.5 27...
 *
 * There is nothing to name the parts with. On top of that the default paint
 * is `#fff`, which this adapter's filter counts as furniture, so the mark
 * would be dropped even if the shape fitted. Reading without an outline is
 * what `gauge`, `sankey`, `graph`, `parallel` and `themeRiver` already do
 * here: the values, the text and the braille all still work; only the
 * highlight is absent.
 *
 * **Outliers are empty rather than guessed.** ECharts draws them as a
 * separate `scatter` series by its own convention, so a boxplot series
 * carries none of them -- there is no seventh dimension holding them. An
 * accompanying scatter is read as the scatter it is.
 *
 * @param seriesModel - The series to read
 * @param names       - The axis titles
 * @returns The layer
 */
export function boxplotLayer(
  seriesModel: EChartsSeriesModel,
  names: AxisNames,
  horizontal = false,
): MaidrLayer {
  const data = seriesModel.getData();
  const points: BoxPoint[] = [];
  const columns = summaryColumns(data, horizontal);

  for (let index = 0; index < data.count(); index++) {
    const summary = summaryOf(data, index, columns);
    if (!summary) {
      continue;
    }
    points.push({
      z: data.getName(index) || `${index + 1}`,
      // ECharts draws outliers as a separate series; see the note above.
      lowerOutliers: [],
      min: summary.min,
      q1: summary.q1,
      q2: summary.q2,
      q3: summary.q3,
      max: summary.max,
      upperOutliers: [],
    });
  }

  const named = seriesModel.get('name');
  const name = typeof named === 'string' ? named : '';

  return {
    id: nextId('layer'),
    type: TraceType.BOX,
    ...(name ? { name } : {}),
    ...(horizontal ? { orientation: Orientation.HORIZONTAL } : {}),
    axes: {
      x: { label: names.x || undefined },
      y: { label: names.y || undefined },
    },
    data: points,
  };
}

/**
 * One box's five numbers, or `undefined` when it is short of them.
 *
 * @param data  - The series' data list
 * @param index - The box to read
 * @returns The summary, or `undefined` when any of the five is missing
 */
function summaryOf(
  data: EChartsList,
  index: number,
  columns: readonly string[],
): { min: number; q1: number; q2: number; q3: number; max: number } | undefined {
  const [min, q1, q2, q3, max] = columns.map(column => data.get(column, index));
  if (
    !measured(min) || !measured(q1) || !measured(q2)
    || !measured(q3) || !measured(max)
  ) {
    return undefined;
  }
  return { min, q1, q2, q3, max };
}

/**
 * How many boxes a box plot drew: one for each datum with all five numbers.
 *
 * @param seriesModel - The box plot
 * @param horizontal  - Whether the value axis is x
 * @returns The number of boxes
 */
export function drawnBoxCount(seriesModel: EChartsSeriesModel, horizontal: boolean): number {
  const data = seriesModel.getData();
  const columns = summaryColumns(data, horizontal);
  let drawn = 0;
  for (let index = 0; index < data.count(); index++) {
    if (summaryOf(data, index, columns)) {
      drawn += 1;
    }
  }
  return drawn;
}

/**
 * The five columns a box plot's summary is read from, lowest first.
 *
 * Written inline, a box plot's data list names them -- `min`, `Q1`,
 * `median`, `Q3`, `max`. Fed from a dataset it carries the dataset's own
 * column names instead, and `encode` maps all five onto the value axis:
 * measured on Metabase 0.63, `'50:TOTAL\0min'` through `'50:TOTAL\0max'`, and
 * reading the inline names there found nothing, so the box plot read no
 * boxes at all (#1304). ECharts' `mapDimensionsAll` answers both, in the
 * order they were encoded.
 *
 * @param data       - The series' data list
 * @param horizontal - Whether the value axis is x
 * @returns The five column names
 */
function summaryColumns(data: EChartsList, horizontal: boolean): readonly string[] {
  const encoded = data.mapDimensionsAll?.(horizontal ? 'x' : 'y') ?? [];
  return encoded.length === 5 ? encoded : ['min', 'Q1', 'median', 'Q3', 'max'];
}

/*
 * Every one of ECharts' seventeen series types now has a reading.
 *
 * Two of them are read **without an outline**, and both for reasons measured
 * rather than assumed. A `boxplot` draws its box and both whiskers as one
 * path, so there is nothing to give `BoxSelector` its per-part selectors --
 * see `boxplotLayer` above. A `parallel` strokes its polylines rather than
 * filling them, so the mark finder pairs nothing.
 *
 * A **radar** used to stand here as refused, and the reason recorded for it
 * was wrong. It said a two-series radar draws six vertex symbols plus a ring
 * background that is neither furniture nor white, so seven marks are found
 * where six are expected. That counts the wrong mark class: `RadarTrace`
 * wants one selector per *series*, and the filled marks are one per *vertex*
 * -- three per series -- so they never fitted, ring background or not. The
 * series outline is a **stroked** polyline, one per series, weighted and in
 * the series colour, which is the shape `markPerSeries()` already finds for
 * a line. See `radar.ts`; it is read, and highlighted.
 *
 * The lesson generalises, and is why the boxplot note above records the `d`
 * attribute it was measured from: a refusal is a claim about the drawing,
 * and it has to be checked against the drawing rather than carried forward.
 */
