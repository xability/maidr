import type { Dimension, NearestPoint, RotorFilterUnit } from '@model/abstract';
import type { ExtremaTarget } from '@type/extrema';
import type {
  CandlestickPoint,
  CandlestickSelector,
  CandlestickTrend,
  MaidrLayer,
} from '@type/grammar';
import type { Movable, MovableDirection } from '@type/movable';
import type { XValue } from '@type/navigation';
import type { ChartObject, ChartObjectList } from '@type/objectList';
import type { AudioState, AxisType, BrailleState, DescriptionState, TextState, TraceState } from '@type/state';
import type { Ohlc } from '@util/candlePattern';
import type { MessageKey } from '@util/i18n';
import type { LineRequest } from '@util/svg';
import { AbstractTrace } from '@model/abstract';
import { Orientation } from '@type/grammar';
import {
  candlePairPatternLabel,
  candlePairPatterns,
  candleShape,
  candleShapeLabel,
  candleTrendPattern,
  candleTrendPatternLabel,
  candleTrioPatternLabel,
  candleTrioPatterns,
  DEFAULT_CANDLE_SHAPE_THRESHOLDS,
} from '@util/candlePattern';
import { defaultFormat } from '@util/format';
import { t } from '@util/i18n';
import { MathUtil } from '@util/math';
import { computeIndexAndSegment } from '@util/navigation';
import { buildObjectList, counter, valueMeasure } from '@util/objectList';
import { Svg } from '@util/svg';
import { watchViewport } from '@util/viewport';
import { extremumAt } from './extremaTarget';
import { MovableGrid } from './movable';

/**
 * Type alias for highlight elements - can be single elements or arrays of elements
 */
type HighlightValue = SVGElement | SVGElement[];

/**
 * What the candle's own direction is announced as.
 *
 * @returns The label in the active language
 */
function trendLabel(): string {
  return t('model.asideTrend');
}
/**
 * What the candle's own shape is announced as -- a doji, a marubozu, a
 * spinning top. It is the half of a candlestick chart a sighted reader takes
 * in at a glance and a listener would otherwise have to reconstruct from four
 * numbers (#731, #732, #733).
 *
 * @returns The label in the active language
 */
function shapeLabel(): string {
  return t('model.asideShape');
}
/**
 * What the candle makes of the one before it -- an engulfing, a piercing
 * line, a tweezer. Unlike {@link SHAPE} there may be more than one at a time,
 * because these say different things about the same pair rather than the same
 * thing at different strictnesses (#735, #736, #737, #738).
 *
 * @returns The label in the active language
 */
function patternLabel(): string {
  return t('model.asidePattern');
}
const VOLATILITY_PRECISION_MULTIPLIER = 100;

/**
 * Rotor unit that walks only bullish (close > open) candles.
 *
 * @returns The mode's name in the active language
 */
export function bullishPointMode(): string {
  return t('model.candlestickBullishMode');
}

/**
 * Rotor unit that walks only bearish (close < open) candles.
 *
 * @returns The mode's name in the active language
 */
export function bearishPointMode(): string {
  return t('model.candlestickBearishMode');
}

/**
 * Rotor unit that walks only neutral (close === open) candles.
 *
 * @returns The mode's name in the active language
 */
export function neutralPointMode(): string {
  return t('model.candlestickNeutralMode');
}

/**
 * How each of a candle's rows is announced.
 *
 * The union's members stay the wire words the grid is built from; these are
 * the words a reader hears.
 */
const SECTION_LABEL: Record<CandlestickNavSegmentType, MessageKey> = {
  volatility: 'model.candlestickSectionVolatility',
  open: 'model.candlestickSectionOpen',
  high: 'model.candlestickSectionHigh',
  low: 'model.candlestickSectionLow',
  close: 'model.candlestickSectionClose',
};

/** The same rows as a data table heads them, which English capitalises. */
const SECTION_HEADER: Record<CandlestickNavSegmentType, MessageKey> = {
  volatility: 'model.tableVolatility',
  open: 'model.tableOpen',
  high: 'model.tableHigh',
  low: 'model.tableLow',
  close: 'model.tableClose',
};

/** How each candle's direction is announced. */
const TREND_LABEL: Record<CandlestickTrend, MessageKey> = {
  Bull: 'model.candlestickTrendBull',
  Bear: 'model.candlestickTrendBear',
  Neutral: 'model.candlestickTrendNeutral',
};

/**
 * Trend-filter rotor units for the candlestick trace, in cycle order. The
 * `key` is the {@link CandlestickTrend} each unit navigates; the default
 * "all data point" unit is the built-in data mode and is not listed here.
 *
 * Built per call rather than held as a constant, because the names are
 * translated and the trace outlives a language change.
 *
 * @returns The three units, named in the active language
 */
function trendRotorUnits(): readonly (RotorFilterUnit & { key: CandlestickTrend })[] {
  return [
    { key: 'Bull', label: bullishPointMode(), noun: t('model.rotorNounBullishPoint') },
    { key: 'Bear', label: bearishPointMode(), noun: t('model.rotorNounBearishPoint') },
    { key: 'Neutral', label: neutralPointMode(), noun: t('model.rotorNounNeutralPoint') },
  ];
}

/**
 * Segment types for candlestick data (open, high, low, close)
 */
type CandlestickSegmentType = 'open' | 'high' | 'low' | 'close';
const SECTIONS = ['volatility', 'open', 'high', 'low', 'close'] as const;

/**
 * Every navigation section a candlestick trace can have, in row order
 * (vertical layout).
 *
 * The **superset**, not what a given chart carries: `open` is optional, and a
 * chart drawn without one has four rows rather than five. Ask
 * {@link candlestickSectionsOf} for a particular chart's rows -- an index
 * taken from this list against a chart that has no open is off by one from
 * `high` onward, and off the end at `close`.
 */
export const CANDLESTICK_SECTIONS = SECTIONS;

type CandlestickNavSegmentType = 'volatility' | CandlestickSegmentType;

/**
 * The rows one chart's candles actually have, in order.
 *
 * One rule with two callers: the trace builds its grid, its braille and its
 * section walk from this, and `LiveDataService` resolves the row to announce
 * a newly streamed candle on. They must agree -- a `close` looked up in
 * {@link CANDLESTICK_SECTIONS} is row 4, which on a chart with no open is
 * past the last row there is.
 *
 * Asked of **every** candle rather than of any: the rows are a property of
 * the chart, since the values form a rectangular grid, so an open is a row
 * here only if every candle can fill it. A series stating one for some
 * periods and not others is read as the high-low-close it can be read as
 * throughout, which is what they have in common.
 *
 * @param data - The chart's candles
 * @returns The sections, in row order
 */
export function candlestickSectionsOf(
  data: readonly CandlestickPoint[],
): readonly CandlestickNavSegmentType[] {
  const hasOpen = data.length > 0
    && data.every(candle => typeof candle.open === 'number'
      && Number.isFinite(candle.open));
  return hasOpen ? SECTIONS : SECTIONS.filter(section => section !== 'open');
}

export class Candlestick extends AbstractTrace {
  protected readonly supportsExtrema = true;
  protected readonly movable: Movable;

  private readonly candles: CandlestickPoint[];
  private readonly candleValues: number[][];

  private readonly orientation: Orientation;
  // Track navigation state separately from visual highlighting state
  private currentSegmentType: CandlestickNavSegmentType | null = 'open';
  private currentPointIndex: number = 0;

  // Performance optimization: Pre-computed lookup tables
  private readonly sortedSegmentsByPoint: CandlestickNavSegmentType[][];
  private readonly segmentPositionMaps: Map<
    CandlestickNavSegmentType,
    number
  >[];

  /** Whether every candle records an opening price; see the constructor. */
  private readonly hasOpen: boolean;

  private readonly sections: readonly CandlestickNavSegmentType[];

  /**
   * The register open, high, low and close are pitched on: the lowest price
   * on the chart to the highest, which is the lowest low to the highest high.
   */
  private readonly priceRange: { readonly min: number; readonly max: number };

  /**
   * The register volatility is pitched on: its own lowest to its highest.
   *
   * Volatility is a high-minus-low difference rather than a price, an order of
   * magnitude below the prices on any real chart. On one register with them it
   * took the bottom of the range and squeezed every price into the top few
   * percent of it, so the price movement the chart draws was close to
   * inaudible.
   */
  private readonly volatilityRange: { readonly min: number; readonly max: number };

  // Pre-computed braille data. Candles are immutable after construction, so
  // per-row min/max and trends are computed once here instead of on every
  // state emission (every keypress / autoplay tick).
  private readonly perRowMin: number[];
  private readonly perRowMax: number[];
  private readonly trends: (CandlestickTrend | undefined)[];

  // Rotor trend-filter units present in the data, computed once. Candles are
  // immutable after construction, so this avoids rebuilding the present-trend
  // Set on every getRotorFilterUnits() call (twice per keystroke via the
  // rotor service).
  private readonly rotorFilterUnits: readonly RotorFilterUnit[];

  protected readonly highlightValues: HighlightValue[][] | null;
  protected highlightCenters:
    | { x: number; y: number; row: number; col: number; element: SVGElement }[]
    | null;

  /**
   * Whether a scroll or resize has moved the candles since they were measured.
   *
   * `highlightCenters` holds viewport coordinates, and the pointer positions
   * they are compared against are always current -- so a page, or a container
   * the chart sits in, scrolling underneath leaves every centre off by
   * however far the chart moved, and a hover resolves to a candle that is no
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

  /**
   * Creates a new Candlestick instance from a MAIDR layer
   * @param layer - The MAIDR layer containing candlestick data
   */
  constructor(layer: MaidrLayer) {
    super(layer);

    const data = layer.data as CandlestickPoint[];
    // A chart with no open has one row fewer, rather than a row that
    // announces nothing. `candlestickSectionsOf` is the one place that
    // decides, so `LiveDataService` resolves the same rows this does.
    this.sections = candlestickSectionsOf(data);
    this.hasOpen = this.sections.includes('open');
    this.candles = data.map(candle => ({
      ...candle,
      volatility:
        Math.round(
          (candle.high - candle.low) * VOLATILITY_PRECISION_MULTIPLIER,
        ) / VOLATILITY_PRECISION_MULTIPLIER,
      // The trend is a statement about the **body**, and the body is what an
      // open makes. Without one there is no bull, no bear and no neutral --
      // not a neutral by default, which would announce that the price
      // finished where it started on a chart that never said where it
      // started.
      //
      // Gated on the chart's `hasOpen` rather than on this candle's open:
      // the sections, the braille shading, the data table and the pattern
      // asides all follow the chart, so on a chart with an open for only
      // some candles a per-candle trend would be announced and sonified for
      // candles whose braille row and table say there is no body.
      trend: !this.hasOpen || candle.open === undefined
        ? undefined
        : candle.close > candle.open
          ? 'Bull'
          : candle.close < candle.open
            ? 'Bear'
            : 'Neutral',
    }));

    this.orientation = layer.orientation ?? Orientation.VERTICAL;

    this.candleValues = this.sections.map(key =>
      this.candles.map(c => this.priceOf(c, key)),
    );
    // The grid is [section][candle] in BOTH orientations: the highlight
    // grid (mapToSvgElements), the braille cell (get braille) and the
    // MovableGrid bounds are all laid out that way, and the cursor has to
    // agree with them. Orientation only changes which screen axis the
    // candles run along, which is the concern of `text` and of panning.
    this.movable = new MovableGrid<number>(this.candleValues, {
      row: this.sections.length - 1,
    });

    const priceRows = this.candleValues.filter(
      (_row, index) => this.sections[index] !== 'volatility',
    );
    this.priceRange = {
      min: MathUtil.minFrom2D(priceRows),
      max: MathUtil.maxFrom2D(priceRows),
    };
    const volatilityRow = this.candleValues[this.sections.indexOf('volatility')] ?? [];
    this.volatilityRange = {
      min: MathUtil.safeMin(volatilityRow),
      max: MathUtil.safeMax(volatilityRow),
    };

    // Pre-compute per-row min/max and trends once; the braille getter returns
    // these cached references (see get braille) rather than rebuilding them
    // per keypress. safeMin/safeMax avoid the spread-argument RangeError that
    // Math.min(...row) hits on very large rows.
    this.perRowMin = this.candleValues.map(row => MathUtil.safeMin(row));
    this.perRowMax = this.candleValues.map(row => MathUtil.safeMax(row));
    this.trends = this.candles.map(candle => candle.trend);

    // A chart with no open contributes only `undefined` here, so no trend
    // unit matches and the rotor offers none -- which is what keeps it from
    // becoming a cycle that can never advance, the keyboard trap
    // `test/model/extremaContract.test.ts` exists for.
    const presentTrends = new Set(this.trends);
    this.rotorFilterUnits = trendRotorUnits().filter(unit =>
      presentTrends.has(unit.key),
    );

    // Pre-compute sorted segments and position maps for performance
    this.sortedSegmentsByPoint = this.precomputeSortedSegments();
    this.segmentPositionMaps = this.precomputePositionMaps();

    // Initialize navigation state
    this.currentPointIndex = 0;
    this.currentSegmentType = 'close';

    // Initialize visual positioning for highlighting (keep original structure)
    this.row = 0; // Points to 'open' segment index in sections array

    this.highlightValues = this.mapToSvgElements(
      layer.selectors as string | string[] | CandlestickSelector | undefined,
    );
    // Left for the first hover to measure. `highlightCentersDirty` starts
    // true, so findNearestPoint builds them the same way it does after a
    // scroll.
    this.highlightCenters = null;
  }

  /**
   * The price one segment names on one candle.
   *
   * `open` is the only segment that can be absent, and on a chart without it
   * the section is not in {@link sections} -- so no navigation state, sorted
   * order or extrema walk ever names it there, and this cannot be reached
   * with `undefined`. The close stands in so the types stay honest without
   * an assertion; a chart with no open never asks for one.
   *
   * @param candle - The candle to read
   * @param segment - Which of its prices, or its volatility
   * @returns The price
   */
  private priceOf(
    candle: CandlestickPoint,
    segment: CandlestickNavSegmentType,
  ): number {
    if (segment === 'volatility') {
      return candle.volatility ?? 0;
    }
    return candle[segment] ?? candle.close;
  }

  /**
   * One candle as the four-price shape the pattern detectors take.
   *
   * They are written against a body, so their parameter requires an open.
   * Only reached where {@link hasOpen} holds, which is what makes the
   * fallback here unreachable rather than a substitution: a chart without
   * an open asks for no pattern at all.
   *
   * @param candle - The candle to narrow
   * @returns The same four prices, with the open no longer optional
   */
  private static asOhlcOf(candle: CandlestickPoint): Ohlc {
    return {
      open: candle.open ?? candle.close,
      high: candle.high,
      low: candle.low,
      close: candle.close,
    };
  }

  /**
   * Pre-computes sorted segments for all candlestick points for O(1) lookup
   * @returns Array of sorted segment types for each candlestick point
   */
  private precomputeSortedSegments(): CandlestickNavSegmentType[][] {
    return this.candles.map((candle) => {
      // Always put 'volatility' first, then sort OHLC by value ascending
      const ohlcSegments: CandlestickSegmentType[] = this.hasOpen
        ? ['low', 'open', 'close', 'high']
        : ['low', 'close', 'high'];
      const sortedOhlc = ohlcSegments
        .map(seg => [seg, this.priceOf(candle, seg)] as [CandlestickSegmentType, number])
        .sort((a, b) => a[1] - b[1])
        .map(pair => pair[0]);
      return ['volatility', ...sortedOhlc];
    });
  }

  /**
   * Pre-computes position maps for O(1) lookup of segment positions
   * @returns Array of position maps for each candlestick point
   */
  private precomputePositionMaps(): Map<CandlestickNavSegmentType, number>[] {
    return this.sortedSegmentsByPoint.map((sortedSegments) => {
      const positionMap = new Map<CandlestickNavSegmentType, number>();
      sortedSegments.forEach((segmentType, index) => {
        positionMap.set(segmentType, index);
      });
      return positionMap;
    });
  }

  /**
   * Gets the position index of a segment type in the sorted segments for a point (O(1) lookup)
   * @param pointIndex - Index of the candlestick point
   * @param segmentType - Type of segment to find
   * @returns Position index of the segment in sorted order
   */
  private getSegmentPositionInSortedOrder(
    pointIndex: number,
    segmentType: CandlestickNavSegmentType,
  ): number {
    return this.segmentPositionMaps[pointIndex].get(segmentType) ?? 0;
  }

  /**
   * Gets the segment type at a specific position in the sorted order for a point (O(1) lookup)
   * @param pointIndex - Index of the candlestick point
   * @param position - Position in the sorted order
   * @returns Segment type at the specified position
   */
  private getSegmentTypeAtSortedPosition(
    pointIndex: number,
    position: number,
  ): CandlestickNavSegmentType {
    const sortedSegments = this.sortedSegmentsByPoint[pointIndex];
    return sortedSegments[position] ?? this.sections[0];
  }

  /**
   * Updates visual position for segment highlighting using dynamic value-sorted order
   */
  private updateVisualSegmentPosition(): void {
    // Use the sorted navigation order (with volatility first). A layer with
    // no candles has no order to read, so an empty one stands in and the
    // state getter reads the cursor as nothing at all.
    const navOrder = this.sortedSegmentsByPoint[this.currentPointIndex] ?? [];
    // The row is the segment's value-sorted position in both orientations;
    // see the constructor for why the frame does not follow the layout.
    this.row = navOrder.indexOf(this.currentSegmentType ?? this.sections[0]);
  }

  /**
   * Updates visual position for point highlighting and segment position
   */
  protected override updateVisualPointPosition(): void {
    // The col is the candle index in both orientations.
    this.col = this.currentPointIndex;

    // Also update segment position since candlestick needs both
    this.updateVisualSegmentPosition();
  }

  /**
   * The segment the cursor stands on, which `Context` carries across a live
   * data update so {@link restoreCursor} can put the reader back on it.
   * @returns The segment, or null when there is none
   */
  public cursorKey(): string | null {
    return this.currentSegmentType;
  }

  /**
   * Takes the cursor from `row`/`col` after a live data update restored them
   * onto this rebuilt trace, which starts at the first candle's close.
   *
   * `col` is the candle. The segment is the one the reader was on (`key`)
   * when that candle still has it, even if new values moved it to another
   * rank -- a candle that turns from bearish to bullish swaps its open and
   * close. Only without one does `row`, the segment's value-sorted position
   * (see {@link updateVisualSegmentPosition}), decide.
   *
   * @param key - The segment captured by {@link cursorKey} before the update
   */
  public restoreCursor(key?: string | null): void {
    if (this.candles.length === 0) {
      return;
    }
    this.currentPointIndex = Math.max(0, Math.min(this.col, this.candles.length - 1));
    const navOrder = this.sortedSegmentsByPoint[this.currentPointIndex];
    const kept = navOrder.find(segment => segment === key);
    this.currentSegmentType = kept ?? navOrder[this.row] ?? 'close';
    this.updateVisualPointPosition();
  }

  /**
   * Handles initial entry into the candlestick chart, setting default position
   */
  protected handleInitialEntry(): void {
    this.isInitialEntry = false;
    this.currentPointIndex = Math.max(
      0,
      Math.min(this.currentPointIndex, this.candles.length - 1),
    );
    // Always start at 'close' on initial entry. The kept candle sets `col`
    // too: re-entry zeroes it, and the highlight and pan read it.
    this.currentSegmentType = 'close';
    this.updateVisualPointPosition();
  }

  /**
   * Moves navigation position one step in the specified direction
   * @param direction - Direction to move (UPWARD, DOWNWARD, FORWARD, BACKWARD)
   */
  public override moveOnce(direction: MovableDirection): boolean {
    // The guard `MovableGrid.moveOnce` has and this override bypassed: with
    // no candles there is nothing to enter, so the move is out of bounds like
    // every other trace's rather than a throw out of the keybinding handler.
    if (this.candles.length === 0) {
      this.notifyOutOfBounds();
      return false;
    }

    if (this.isInitialEntry) {
      this.handleInitialEntry();
      this.notifyStateUpdate();
      return true;
    }

    if (!this.isMovable(direction)) {
      this.notifyOutOfBounds();
      return false;
    }

    switch (direction) {
      case 'UPWARD':
      case 'DOWNWARD': {
        // Vertical movement: navigate between segments within the same candlestick (value-sorted)
        const navOrder = this.sortedSegmentsByPoint[this.currentPointIndex];
        const currentSegmentPosition = navOrder.indexOf(
          this.currentSegmentType ?? this.sections[0],
        );
        if (currentSegmentPosition === -1) {
          this.notifyOutOfBounds();
          return false;
        }
        const newSegmentPosition
          = direction === 'UPWARD'
            ? currentSegmentPosition + 1
            : currentSegmentPosition - 1;
        if (newSegmentPosition >= 0 && newSegmentPosition < navOrder.length) {
          this.currentSegmentType = navOrder[newSegmentPosition];
          this.updateVisualSegmentPosition();
        } else {
          this.notifyOutOfBounds();
          return false;
        }
        break;
      }

      case 'FORWARD':
      case 'BACKWARD': {
        // Horizontal movement: navigate between candlesticks while preserving segment type
        const newPointIndex
          = direction === 'FORWARD'
            ? this.currentPointIndex + 1
            : this.currentPointIndex - 1;

        if (newPointIndex >= 0 && newPointIndex < this.candles.length) {
          this.currentPointIndex = newPointIndex;
          this.updateVisualPointPosition();
          this.updateVisualSegmentPosition();
        } else {
          this.notifyOutOfBounds();
          return false;
        }
        break;
      }
    }

    this.notifyStateUpdate();
    return true;
  }

  public override moveToExtreme(direction: MovableDirection): boolean {
    if (this.candles.length === 0) {
      this.notifyOutOfBounds();
      return false;
    }

    if (this.isInitialEntry) {
      this.handleInitialEntry();
    }

    switch (direction) {
      case 'UPWARD': {
        // Move to the highest value segment in current candlestick
        const currentSorted
          = this.sortedSegmentsByPoint[this.currentPointIndex];
        this.currentSegmentType = currentSorted[currentSorted.length - 1];
        this.updateVisualSegmentPosition();
        break;
      }
      case 'DOWNWARD': {
        // Move to the lowest value segment in current candlestick
        const currentSortedDown
          = this.sortedSegmentsByPoint[this.currentPointIndex];
        this.currentSegmentType = currentSortedDown[0];
        this.updateVisualSegmentPosition();
        break;
      }
      case 'FORWARD': {
        // Move to the last candlestick (rightmost)
        this.currentPointIndex = this.candles.length - 1;
        this.updateVisualPointPosition();
        this.updateVisualSegmentPosition();
        break;
      }
      case 'BACKWARD': {
        // Move to the first candlestick (leftmost)
        this.currentPointIndex = 0;
        this.updateVisualPointPosition();
        this.updateVisualSegmentPosition();
        break;
      }
    }

    this.notifyStateUpdate();
    return true;
  }

  /**
   * Computes the state at an arbitrary position without moving the cursor.
   *
   * Candlestick state getters read `currentPointIndex`/`currentSegmentType`
   * rather than `row`/`col`, so those are mapped from the requested position
   * and restored alongside the cursor.
   *
   * `row` names the section in `sections` order, as it does for
   * {@link moveToIndex}. The getters read `this.row` as something else: the
   * section's value-sorted place in its candle, which is how the highlight
   * grid and the pan are laid out (see {@link updateVisualSegmentPosition}).
   * So the base class is handed that place, which is the row `moveToIndex`
   * leaves the cursor on. Handing `row` on as it came paired the section
   * asked for with the one ranked at that index instead: the close, row 4,
   * with the highest-valued segment of the candle, its high.
   *
   * @param row - The row of the position to compute state for
   * @param col - The column of the position to compute state for
   * @returns The trace state at the requested position
   */
  public override getStateAt(row: number, col: number): TraceState {
    const previous = {
      pointIndex: this.currentPointIndex,
      segmentType: this.currentSegmentType,
    };
    // Raise the no-notify guard before any pre-super mutation so the whole
    // override is covered, not just the base-class window.
    this.isComputingStateAt = true;
    try {
      const { pointIndex, segmentType }
        = computeIndexAndSegment(row, col, this.sections);
      this.currentPointIndex = pointIndex;
      this.currentSegmentType = segmentType;
      // A position the chart does not have has no place to look up, and is
      // handed on as it came, so the base class answers it as before.
      const sortedRow = this.sortedSegmentsByPoint[pointIndex]?.indexOf(segmentType) ?? -1;
      return super.getStateAt(sortedRow === -1 ? row : sortedRow, col);
    } finally {
      // The base-class finally (inside super.getStateAt) restores
      // row/col/isInitialEntry and lowers the guard; this finally restores
      // the candlestick fields and clears the guard on pre-super throws.
      this.isComputingStateAt = false;
      this.currentPointIndex = previous.pointIndex;
      this.currentSegmentType = previous.segmentType;
    }
  }

  public override moveToIndex(row: number, col: number): boolean {
    // The cell is [section][candle], the shape of the grid; a cell the chart
    // does not have is refused here rather than indexing past the candles
    // below, which threw out of the braille cursor handler.
    if (!this.isMovable([row, col])) {
      this.notifyOutOfBounds();
      return false;
    }

    if (this.isInitialEntry) {
      this.handleInitialEntry();
    }

    const { pointIndex, segmentType }
      = computeIndexAndSegment(row, col, this.sections);

    // Update Core Model state
    this.currentPointIndex = pointIndex;
    this.currentSegmentType = segmentType;
    this.row = row;
    this.col = col;

    this.updateVisualSegmentPosition();
    this.updateVisualPointPosition();
    this.notifyStateUpdate();
    return true;
  }

  /**
   * Checks if movement to the target position or direction is possible
   * @param target - Target position array or movement direction
   * @returns True if movement is possible, false otherwise
   */
  public override isMovable(target: [number, number] | MovableDirection): boolean {
    if (Array.isArray(target)) {
      // For direct position targeting, use parent logic
      return super.isMovable(target);
    }

    if (this.isInitialEntry) {
      return true;
    }

    switch (target) {
      case 'UPWARD':
      case 'DOWNWARD': {
        // Vertical movement: check if we can move between segments within the same candlestick
        const navOrder = this.sortedSegmentsByPoint[this.currentPointIndex];
        const currentSegmentPosition = navOrder.indexOf(
          this.currentSegmentType ?? this.sections[0],
        );
        const newSegmentPosition
          = target === 'UPWARD'
            ? currentSegmentPosition + 1
            : currentSegmentPosition - 1;
        return newSegmentPosition >= 0 && newSegmentPosition < navOrder.length;
      }

      case 'FORWARD':
      case 'BACKWARD': {
        // Horizontal movement: check if we can move between candlesticks
        const newPointIndex
          = target === 'FORWARD'
            ? this.currentPointIndex + 1
            : this.currentPointIndex - 1;
        return newPointIndex >= 0 && newPointIndex < this.candles.length;
      }
    }
  }

  /**
   * Gets the description state for the candlestick trace.
   * @returns The description state containing chart metadata and data table
   */
  public get description(): DescriptionState {
    const bullCount = this.candles.filter(c => c.trend === 'Bull').length;
    const bearCount = this.candles.filter(c => c.trend === 'Bear').length;
    const neutralCount = this.candles.filter(c => c.trend === 'Neutral').length;

    // A chart with no open has no bodies to count, so the trend tallies are
    // left out rather than reported as zero -- "Bull count 0" says the chart
    // rose on no day, which is a finding, where the truth is that it never
    // said.
    const stats: DescriptionState['stats'] = [
      { label: t('model.statNumberOfPeriods'), value: this.candles.length },
      {
        // The prices alone: volatility is a high-minus-low difference, not a
        // price, so a range taken over it as well started at a number that
        // was never a price.
        label: t('model.statPriceRange'),
        value: MathUtil.spannedOrMissing(this.priceRange.min, this.priceRange.max),
      },
      ...(this.hasOpen
        ? [
            { label: t('model.statBullCount'), value: bullCount },
            { label: t('model.statBearCount'), value: bearCount },
            // Counted with the other two, or the tallies do not add up to the
            // number of periods and a reader cannot tell whether the
            // remainder is neutral candles or a miscount -- while the rotor
            // offers to walk neutral points wherever there are any.
            { label: t('model.statNeutralCount'), value: neutralCount },
          ]
        : []),
    ];

    if (this.candles.length > 1) {
      const first = this.candles[0];
      const last = this.candles[this.candles.length - 1];
      // What window the chart covers and where the price finished against
      // where it started: what a sighted reader takes before reading a single
      // candle, and what a listener otherwise has to walk to the first candle
      // for, remember, jump to the last and subtract. The trend tallies do
      // not answer it -- a series can close lower over more up days than down.
      // Each end through the period axis's own format, as the announcement
      // and the table read a period: a chart of dates read "Period covered:
      // 2024-01-15T06:00:00.000Z to 2024-01-19T06:00:00.000Z" over candles
      // announced as "1/15/2024".
      const periodAxis: AxisType = this.orientation === Orientation.HORIZONTAL ? 'y' : 'x';
      const formatPeriod = this.authoredFormat(periodAxis) ?? defaultFormat;
      stats.push({
        label: t('model.statPeriodCovered'),
        value: t('model.spanRange', { min: formatPeriod(first.value), max: formatPeriod(last.value) }),
      });
      if (Number.isFinite(first.close) && Number.isFinite(last.close)) {
        const change = Number((last.close - first.close).toPrecision(12));
        const percent = first.close === 0
          ? ''
          : t('model.candlestickPercent', {
              value: defaultFormat(Number(((change / first.close) * 100).toPrecision(4))),
            });
        stats.push({
          label: t('model.statNetChange'),
          value: t('model.candlestickNetChange', {
            change: defaultFormat(change),
            percent,
          }),
        });
      }
    }

    // Volume is gated the way Open and Trend already are. Several producers
    // draw an OHLC chart with no volume at all -- and say so deliberately,
    // rather than filling it with a zero -- so an unconditional column leaves
    // a header announced over an empty cell on every row, which reads as data
    // the export lost rather than a measurement the chart never took.
    const hasVolume = this.candles.some(
      candle => typeof candle.volume === 'number' && Number.isFinite(candle.volume),
    );
    // Named for the axis the announcement names, and following the same
    // orientation it does. A chart whose period axis is labelled `Session`
    // announced "Session is 2026-01-01" on every move and then tabulated the
    // same column under `Date`: two names for one thing in one dialog, and on
    // a horizontal chart a name for an axis the periods do not run along.
    const periodLabel = this.orientation === Orientation.HORIZONTAL
      ? this.yAxis
      : this.xAxis;
    const headers = [
      periodLabel,
      // First, where it is the first braille row and the cursor's first stop
      // at every candle. Left out, the braille showed five lanes and the
      // table four price columns, and the two surfaces of one chart disagreed
      // about how many quantities it has.
      t('model.tableVolatility'),
      ...(this.hasOpen ? [t('model.tableOpen')] : []),
      t('model.tableHigh'),
      t('model.tableLow'),
      t('model.tableClose'),
      ...(hasVolume ? [t('model.tableVolume')] : []),
      ...(this.hasOpen ? [t('model.tableTrend')] : []),
    ];
    const rows: (string | number)[][] = this.candles.map(c => [
      c.value,
      c.volatility,
      ...(this.hasOpen ? [c.open ?? ''] : []),
      c.high,
      c.low,
      c.close,
      ...(hasVolume ? [c.volume ?? ''] : []),
      ...(this.hasOpen ? [c.trend === undefined ? '' : t(TREND_LABEL[c.trend])] : []),
    ]);

    // The periods run along one axis and every price column sits on the other
    // -- volatility included, because the cursor announces that against the
    // same axis. Volume is not a price and a trend is a word, so neither is
    // read off an axis at all.
    const priceAxis: AxisType = this.orientation === Orientation.HORIZONTAL
      ? 'x'
      : 'y';
    const columnAxes: DescriptionState['dataTable']['columnAxes'] = [
      this.orientation === Orientation.HORIZONTAL ? 'y' : 'x',
      priceAxis,
      ...(this.hasOpen ? [priceAxis] : []),
      priceAxis,
      priceAxis,
      priceAxis,
      ...(hasVolume ? [undefined] : []),
      ...(this.hasOpen ? [undefined] : []),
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
   * Cleans up resources and disposes of the candlestick instance
   */
  public override dispose(): void {
    this.stopViewportWatch();

    this.candles.length = 0;
    super.dispose();
  }

  /**
   * Gets the 2D array of candlestick values
   * @returns Array of candlestick values for all segments
   */
  protected get values(): number[][] {
    return this.candleValues;
  }

  /**
   * The range `[`, `]` and the Go To dialog compare the cursor's section
   * within: the prices' for an open, a high, a low or a close, and
   * volatility's own for volatility -- the registers each is sounded on.
   *
   * The grid holds both, and volatility, an order of magnitude below the
   * prices, stretched its span from the lowest price down to the narrowest
   * candle: on a chart priced in the billions, highs a unit apart tied, and
   * so did ranges a unit apart, where a billionth of the prices' range is a
   * tenth of a unit.
   *
   * @returns The span, never negative
   */
  public override get valueSpan(): number {
    const segment = this.currentSegmentType ?? this.sections[0];
    const { min, max } = segment === 'volatility' ? this.volatilityRange : this.priceRange;
    return Number.isFinite(min) && Number.isFinite(max) && max > min ? max - min : 0;
  }

  protected get audio(): AudioState {
    const candleCount = this.candles.length;
    const sectionCount = this.candleValues.length;
    // `?? this.sections[0]` rather than `?? 'open'`: the fallback has to be
    // a section this chart *has*, and volatility is the one every chart
    // leads with. The old default named the row a high-low-close chart does
    // not draw.
    const segment = this.currentSegmentType ?? this.sections[0];
    const value = this.priceOf(this.candles[this.currentPointIndex], segment);
    // The prices share one register, so an open, a high, a low and a close
    // are comparable by ear across every candle; volatility has its own.
    const { min, max } = segment === 'volatility' ? this.volatilityRange : this.priceRange;

    return {
      freq: {
        min,
        max,
        raw: value,
      },
      panning: {
        // x is the candle index (this.col) in both orientations, so a
        // horizontal chart still pans by candle; rows/cols describe the grid
        // shape (sections x candles), which is also orientation-independent.
        x: this.col,
        y: this.row,
        rows: sectionCount,
        cols: candleCount,
      },
      trend: this.candles[this.currentPointIndex].trend,
    };
  }

  protected get braille(): BrailleState {
    // Braille cells index into candleValues, which is in static SECTIONS
    // order ['volatility','open','high','low','close']. The braille row must
    // therefore be the static section index of the current segment (not its
    // value-sorted navigation position), and the col is the candle index.
    //
    // This getter must stay side-effect free: it runs on every state emission
    // (AbstractTrace.state) and during getStateAt, so mutating this.row/col
    // here would corrupt the highlight computed alongside it. All heavy
    // data (per-row min/max, trends) is precomputed in the constructor.
    return {
      empty: false,
      id: this.id,
      values: this.candleValues, // includes volatility and OHLC
      min: this.perRowMin,
      max: this.perRowMax,
      row: this.sections.indexOf(this.currentSegmentType ?? this.sections[0]),
      col: this.currentPointIndex,
      // Empty on a chart with no open: there are no bodies, so there is no
      // per-candle trend for the braille row to shade.
      custom: this.hasOpen ? (this.trends as CandlestickTrend[]) : [],
    };
  }

  /**
   * The live elements a selector, or a list of them, names, in list order.
   *
   * Nothing is copied here. A producer that names each candle's paths by
   * position -- py-maidr's gapped candles name them
   * `g[id=...] > path:nth-child(k)` -- counts siblings, and a hidden copy
   * inserted beside an element found earlier is a sibling the chart never
   * drew (#1004). So every selector of every kind is looked up first, and
   * {@link copyAll} copies them afterwards.
   *
   * @param selector - CSS selector(s) to match elements
   * @returns The matched live elements
   */
  private static collectLive(selector?: string | string[]): SVGElement[] {
    if (!selector)
      return [];
    const selectorArray = Array.isArray(selector) ? selector : [selector];
    return selectorArray.flatMap(sel => Svg.selectAllElements(sel, false));
  }

  /**
   * A hidden copy beside each live element, one per entry, as resolving
   * each selector with copying on used to make them.
   *
   * @param live - Elements {@link collectLive} found
   * @returns Their copies, in the same order
   */
  private static copyAll(live: SVGElement[]): SVGElement[] {
    return live.map(element => Svg.cloneHidden(element));
  }

  /**
   * Gets an element at the specified index from an array, or null if out of bounds
   * @param array - Array of SVG elements
   * @param index - Index to retrieve
   * @returns SVG element at index or null
   */
  private getElementAt(array: SVGElement[], index: number): SVGElement | null {
    return index < array.length ? array[index] : null;
  }

  /**
   * Maps candlestick selectors to 2D array of SVG elements for highlighting
   * @param selectors - CSS selectors or structured candlestick selectors
   * @returns 2D array of SVG elements or null if no selectors provided
   */
  protected mapToSvgElements(
    selectors: string | string[] | CandlestickSelector | undefined,
  ): HighlightValue[][] | null {
    if (!selectors) {
      return null;
    }

    // Legacy: a single selector for all elements
    if (typeof selectors === 'string' || Array.isArray(selectors)) {
      const selectorString = Array.isArray(selectors)
        ? selectors[0] || ''
        : selectors;
      const allElements = Svg.selectAllElements(selectorString);

      const segmentElements: HighlightValue[][] = [];
      for (let pos = 0; pos < this.sections.length; pos++) {
        segmentElements[pos] = [];
        for (
          let pointIndex = 0;
          pointIndex < this.candles.length;
          pointIndex++
        ) {
          const elementIndex = pointIndex < allElements.length ? pointIndex : 0;
          segmentElements[pos][pointIndex] = allElements[elementIndex];
        }
      }
      return segmentElements;
    }

    // Structured selectors
    const cs = selectors as CandlestickSelector;
    const N = this.candles.length;

    // Every selector is resolved before any copy is inserted; see
    // `collectLive`. The copies are then made in the order the kinds used to
    // be resolved in, so each lands where it did.
    const liveBodies = Candlestick.collectLive(cs.body);
    const liveHighs = Candlestick.collectLive(cs.wickHigh);
    const liveLows = Candlestick.collectLive(cs.wickLow);
    // Fallback to a single combined wick if provided
    const liveCombined = liveHighs.length === 0 || liveLows.length === 0
      ? Candlestick.collectLive(cs.wick)
      : [];
    const liveOpens = Candlestick.collectLive(cs.open);
    const liveCloses = Candlestick.collectLive(cs.close);

    const bodies = Candlestick.copyAll(liveBodies);
    let highs = Candlestick.copyAll(liveHighs);
    let lows = Candlestick.copyAll(liveLows);
    if (liveCombined.length > 0) {
      const combined = Candlestick.copyAll(liveCombined);
      if (highs.length === 0)
        highs = combined;
      if (lows.length === 0)
        lows = combined;
    }
    const opens = Candlestick.copyAll(liveOpens);
    const closes = Candlestick.copyAll(liveCloses);
    // Volatility will be composed from [wickHigh, body, wickLow]; no direct selectors used

    // Every index of both is written unconditionally by the loop below, so
    // there is nothing to pre-fill: an element made here would be discarded
    // a few lines later, and at 200 candles that was 400 hidden `<rect>`s
    // built and thrown away per construction -- paid again on every
    // live-data rebuild.
    const derivedOpen = Array.from({ length: N }) as SVGElement[];
    const derivedClose = Array.from({ length: N }) as SVGElement[];

    // The edges are drawn along the body, and every line costs a `getBBox`
    // and a `getComputedStyle` on it. Drawing them one at a time put those
    // reads immediately after the insert of the previous line, so the chart
    // had to be laid out again before each -- measured at exactly 2N forced
    // layouts, 400 at 200 candles, paid again on every live-data rebuild.
    // Decide what to draw for every candle first, then draw the batch.
    const lineRequests: LineRequest[] = [];
    // Where each request's line belongs: the candle, and which edge of it.
    const lineSlots: { readonly index: number; readonly isOpen: boolean }[] = [];

    for (let i = 0; i < N; i++) {
      const body = this.getElementAt(bodies, i);
      const { open, close } = this.candles[i];

      // Open (explicit otherwise derive from body using data)
      const openEl = this.getElementAt(opens, i);
      if (openEl) {
        derivedOpen[i] = openEl;
      } else if (body && this.hasOpen && open !== undefined) {
        // Which edge of the body is the open depends on which way the body
        // ran, so a candle with none has no edge to derive -- and no `open`
        // section for the element to be reached through either. The section
        // is a property of the chart, not of the candle: on a chart without
        // one, a candle that does state an open still has nowhere to place
        // the line, and the line is inserted into the chart, so deriving it
        // left a `<line>` behind that `dispose()` never saw.
        lineRequests.push({
          box: body,
          edge: close > open ? 'bottom' : close < open ? 'top' : 'bottom',
        });
        lineSlots.push({ index: i, isOpen: true });
      } else {
        derivedOpen[i] = Svg.createEmptyElement();
      }

      // Close (explicit otherwise derive from body using data)
      const closeEl = this.getElementAt(closes, i);
      if (closeEl) {
        derivedClose[i] = closeEl;
      } else if (body && open !== undefined) {
        // The close is the body's other edge, so it is derivable on exactly
        // the charts the open is. A high-low-close chart draws no body at
        // all; its close comes from the explicit selector or from nothing.
        lineRequests.push({
          box: body,
          edge: close > open ? 'top' : close < open ? 'bottom' : 'top',
        });
        lineSlots.push({ index: i, isOpen: false });
      } else {
        derivedClose[i] = Svg.createEmptyElement();
      }
    }

    // Requested open-then-close per candle, as the one-at-a-time code drew
    // them, and inserted in that same order, one call per line, so each body
    // keeps the child order it had. The anchors are the hidden body clones
    // `collectElements` inserted before any of this ran, and nothing is
    // inserted beside them afterwards, so where these lines land is the same
    // as it was.
    const lines = Svg.buildLineElements(lineRequests);
    lineRequests.forEach(({ box }, request) => {
      Svg.insertDerived(box, lines[request]);
    });
    lineSlots.forEach((slot, request) => {
      if (slot.isOpen) {
        derivedOpen[slot.index] = lines[request];
      } else {
        derivedClose[slot.index] = lines[request];
      }
    });

    // Build 2D array in value-sorted navigation order per point.
    //
    // The rows start empty rather than pre-filled: the loop below writes
    // `segmentElements[pos][pointIndex]` for every `pos` in
    // `0..navOrder.length - 1`, and `navOrder` is
    // `sortedSegmentsByPoint[pointIndex]`, which `precomputeSortedSegments`
    // builds as `['volatility', ...ohlc]` with `ohlc` four long when
    // {@link hasOpen} and three otherwise -- exactly `sections.length`, which
    // `candlestickSectionsOf` derives from the same flag. Every cell is
    // therefore written, and pre-filling one only built an element to
    // overwrite it.
    const segmentElements: HighlightValue[][] = Array.from(
      { length: this.sections.length },
      () => Array.from({ length: N }) as HighlightValue[],
    );

    for (let pointIndex = 0; pointIndex < N; pointIndex++) {
      const navOrder = this.sortedSegmentsByPoint[pointIndex]; // ['volatility', ...sorted OHLC]
      for (let pos = 0; pos < navOrder.length; pos++) {
        const seg = navOrder[pos];
        let el: HighlightValue;
        switch (seg) {
          case 'volatility':
            {
              const parts: SVGElement[] = [];
              const body = this.getElementAt(bodies, pointIndex);
              const hi = this.getElementAt(highs, pointIndex) ?? body;
              const lo = this.getElementAt(lows, pointIndex) ?? body;
              if (hi)
                parts.push(hi);
              if (body)
                parts.push(body);
              if (lo)
                parts.push(lo);
              const unique = Array.from(new Set(parts));
              el = unique.length > 0 ? unique : [Svg.createEmptyElement()];
            }
            break;
          case 'open':
            el = derivedOpen[pointIndex];
            break;
          case 'close':
            el = derivedClose[pointIndex];
            break;
          case 'high':
            el
              = this.getElementAt(highs, pointIndex)
                ?? this.getElementAt(bodies, pointIndex)
                ?? Svg.createEmptyElement();
            break;
          case 'low':
            el
              = this.getElementAt(lows, pointIndex)
                ?? this.getElementAt(bodies, pointIndex)
                ?? Svg.createEmptyElement();
            break;
          default:
            el = Svg.createEmptyElement();
        }
        segmentElements[pos][pointIndex] = el;
      }
    }

    return segmentElements;
  }

  protected get text(): TextState {
    const point = this.candles[this.currentPointIndex];
    const isHorizontal = this.orientation === Orientation.HORIZONTAL;
    const crossValue = this.priceOf(
      point,
      this.currentSegmentType ?? this.sections[0],
    );

    // The shape is a fact about the candle rather than about the price the
    // cursor is on, so it travels as an aside -- `section` fuses onto the
    // cross-axis label and `z` is taken by the trend. It repeats across the
    // five segments of one candle for the same reason the trend does: both
    // describe the candle, and which segment you happen to be reading does
    // not change either.
    // Every one of these is a statement about the **body** -- a doji is a
    // body of no height, a hammer is a small body over a long lower wick, an
    // engulfing is one body covering another. A chart with no open draws no
    // body, so it has none of them, and `bodied` is what says so once
    // instead of at each of the four call sites.
    const bodied = this.hasOpen ? Candlestick.asOhlcOf(point) : undefined;
    const shape = bodied === undefined ? null : candleShape(bodied);
    // The first candle has nothing before it, so it carries no pair pattern.
    const previous = this.candles[this.currentPointIndex - 1];
    const before = previous === undefined || !this.hasOpen
      ? undefined
      : Candlestick.asOhlcOf(previous);
    const pairs = before === undefined || bodied === undefined
      ? []
      : candlePairPatterns(before, bodied);
    // A hammer and a hanging man are one shape read two ways, and only the
    // run of closes before the candle separates them (#734).
    //
    // Only the last `trendLookback` closes decide it, so only those are
    // gathered: this getter runs on every keypress and every autoplay tick,
    // and handing over the whole history before the cursor made each one cost
    // two passes over the chart to consult three numbers.
    const lookback = DEFAULT_CANDLE_SHAPE_THRESHOLDS.trendLookback;
    const named = bodied === undefined
      ? null
      : candleTrendPattern(
          this.candles
            .slice(
              Math.max(0, this.currentPointIndex - lookback),
              this.currentPointIndex,
            )
            .map(earlier => earlier.close),
          bodied,
        );
    // The three-candle formations need two candles behind the cursor, so the
    // first two of any chart carry none (#739, #740, #741, #742).
    const earlier = this.candles[this.currentPointIndex - 2];
    const first = earlier === undefined || !this.hasOpen
      ? undefined
      : Candlestick.asOhlcOf(earlier);
    const trios = first === undefined || before === undefined
      || bodied === undefined
      ? []
      : candleTrioPatterns(first, before, bodied);
    const asides = [
      ...(shape === null ? [] : [{ label: shapeLabel(), value: candleShapeLabel(shape) }]),
      ...pairs.map(pattern => ({
        label: patternLabel(),
        value: candlePairPatternLabel(pattern),
      })),
      ...(named === null
        ? []
        : [{ label: patternLabel(), value: candleTrendPatternLabel(named) }]),
      ...trios.map(pattern => ({
        label: patternLabel(),
        value: candleTrioPatternLabel(pattern),
      })),
    ];

    return {
      main: {
        label: isHorizontal ? this.yAxis : this.xAxis,
        value: point.value,
      },
      cross: {
        label: isHorizontal ? this.xAxis : this.yAxis,
        value: crossValue,
      },
      section: t(SECTION_LABEL[this.currentSegmentType ?? this.sections[0]]),
      // No `z` on a chart with no body: the field carries the trend, and a
      // trend is what a body is. Announcing an empty one would put "trend"
      // in every reading with nothing after it.
      ...(point.trend === undefined
        ? {}
        : { z: { label: trendLabel(), value: t(TREND_LABEL[point.trend]) } }),
      ...(asides.length === 0 ? {} : { asides }),
      mainAxis: isHorizontal ? 'y' : 'x',
      crossAxis: isHorizontal ? 'x' : 'y',
    };
  }

  /**
   * Gets the current candlestick trend for audio palette selection
   * @returns The trend of the current candlestick point
   */
  public getCurrentTrend(): CandlestickTrend | undefined {
    return this.candles[this.currentPointIndex].trend;
  }

  /**
   * Gets the candle data points. Used by the candlestick delta feature to
   * derive a virtual comparison layer against a reference line.
   * @returns The candle points in x order
   */
  public getCandles(): readonly CandlestickPoint[] {
    return this.candles;
  }

  /**
   * Gets the current X value from the candlestick trace
   * @returns The current X value or null if not available
   */
  public override getCurrentXValue(): XValue | null {
    if (
      this.currentPointIndex >= 0
      && this.currentPointIndex < this.candles.length
    ) {
      return this.candles[this.currentPointIndex].value;
    }
    return null;
  }

  /**
   * Moves the candlestick to the position that matches the given X value
   * @param xValue - The X value to move to
   * @returns True if the position was found and set, false otherwise
   */
  public override moveToXValue(xValue: XValue): boolean {
    const targetIndex = this.candles.findIndex(
      candle => candle.value === xValue,
    );
    if (targetIndex !== -1) {
      this.currentPointIndex = targetIndex;
      this.currentSegmentType = 'close'; // Default to close segment
      this.updateVisualPointPosition();
      this.updateVisualSegmentPosition();
      this.notifyStateUpdate();
      return true;
    }
    return false;
  }

  /**
   * Gets available X values for navigation
   * @returns Array of X values
   */
  public getAvailableXValues(): XValue[] {
    return this.candles.map(candle => candle.value);
  }

  /**
   * Gets extrema targets for the current candlestick trace with labels and descriptions
   * @returns Array of extrema targets for navigation
   */
  public override getExtremaTargets(): ExtremaTarget[] {
    const targets: ExtremaTarget[] = [];
    const currentSegment = this.currentSegmentType ?? this.sections[0];

    // Only add extrema for the current segment
    if (currentSegment === 'volatility') {
      // For volatility, find all max and min values (there could be multiple)
      const volatilityValues = this.candles.map((c, index) => ({
        value: c.volatility,
        index,
      }));
      // Find all maximum values (there could be multiple candles with the same max volatility)
      const maxVolatility = Math.max(...volatilityValues.map(v => v.value));
      const minVolatility = Math.min(...volatilityValues.map(v => v.value));
      // Within a billionth of the layer's range, as every layer ties its
      // extremes (`MathUtil.nearlyEqualInRange`).
      const volatilitySpan = this.valueSpan;
      const maxVolatilityIndices = volatilityValues
        .filter(v => MathUtil.nearlyEqualInRange(v.value, maxVolatility, volatilitySpan))
        .map(v => v.index);

      // Find all minimum values
      const minVolatilityIndices = volatilityValues
        .filter(v => MathUtil.nearlyEqualInRange(v.value, minVolatility, volatilitySpan))
        .map(v => v.index);

      // Add all max volatility targets
      maxVolatilityIndices.forEach((index, _count) => {
        const candle = this.candles[index];
        targets.push({
          ...extremumAt(t('model.extremaMaxVolatility'), candle.value),
          value: candle.volatility,
          pointIndex: index,
          segment: 'volatility',
          type: 'max',
          navigationType: 'point',
          xValue: candle.value,
        });
      });

      // Add all min volatility targets
      minVolatilityIndices.forEach((index, _count) => {
        const candle = this.candles[index];
        targets.push({
          ...extremumAt(t('model.extremaMinVolatility'), candle.value),
          value: candle.volatility,
          pointIndex: index,
          segment: 'volatility',
          type: 'min',
          navigationType: 'point',
          xValue: candle.value,
        });
      });
    } else {
      // For OHLC segments, find all min and max values
      const segmentValues = this.candles.map((c, index) => ({
        value: this.priceOf(c, currentSegment),
        index,
        xValue: c.value,
      }));
      // Find all maximum values
      const maxValue = Math.max(...segmentValues.map(v => v.value));
      const minValue = Math.min(...segmentValues.map(v => v.value));
      const segmentSpan = this.valueSpan;
      const maxIndices = segmentValues
        .filter(v => MathUtil.nearlyEqualInRange(v.value, maxValue, segmentSpan))
        .map(v => v.index);

      // Find all minimum values
      const minIndices = segmentValues
        .filter(v => MathUtil.nearlyEqualInRange(v.value, minValue, segmentSpan))
        .map(v => v.index);

      // Add all max targets
      maxIndices.forEach((index, _count) => {
        const candle = this.candles[index];
        const segmentLabel = t(SECTION_HEADER[currentSegment]);
        targets.push({
          ...extremumAt(t('model.extremaMaxSegment', { segment: segmentLabel }), candle.value),
          value: this.priceOf(candle, currentSegment),
          pointIndex: index,
          segment: currentSegment,
          type: 'max',
          navigationType: 'point',
          xValue: candle.value,
        });
      });

      // Add all min targets
      minIndices.forEach((index, _count) => {
        const candle = this.candles[index];
        const segmentLabel = t(SECTION_HEADER[currentSegment]);
        targets.push({
          ...extremumAt(t('model.extremaMinSegment', { segment: segmentLabel }), candle.value),
          value: this.priceOf(candle, currentSegment),
          pointIndex: index,
          segment: currentSegment,
          type: 'min',
          navigationType: 'point',
          xValue: candle.value,
        });
      });
    }

    return targets;
  }

  /**
   * Navigates to a specific extrema target
   * @param target - The extrema target to navigate to
   */
  public override navigateToExtrema(target: ExtremaTarget): void {
    // Update the current point index
    this.currentPointIndex = target.pointIndex;

    // Update the current segment type
    this.currentSegmentType = target.segment as CandlestickNavSegmentType;

    // Use common finalization method
    this.finalizeNavigation();
  }

  /**
   * Moves to the next value in the specified direction that matches the comparison type
   * @param direction - Direction to search (left or right)
   * @param type - Comparison type (lower or higher)
   * @returns True if a matching value was found and moved to
   */
  public override moveToNextCompareValue(direction: 'left' | 'right', type: 'lower' | 'higher'): boolean {
    // Establish the entry position on the first move so the compare jump
    // highlights and a subsequent ordinary keypress isn't swallowed by the
    // initial-entry branch of moveOnce (mirrors moveOnce/moveToExtreme).
    if (this.isInitialEntry) {
      this.handleInitialEntry();
    }

    // Drive off currentPointIndex, the candle index the navigation state
    // keeps; updateVisualPointPosition() maps it back to this.col.
    const currentIndex = this.currentPointIndex;
    if (currentIndex < 0 || currentIndex >= this.candles.length) {
      return false;
    }
    const currentSegment = this.currentSegmentType ?? this.sections[0];

    const step = direction === 'right' ? 1 : -1;
    for (let i = currentIndex + step; i >= 0 && i < this.candles.length; i += step) {
      if (this.compare(
        this.priceOf(this.candles[i], currentSegment),
        this.priceOf(this.candles[currentIndex], currentSegment),
        type,
      )) {
        this.currentPointIndex = i;
        this.updateVisualPointPosition();
        this.notifyStateUpdate();
        return true;
      }
    }
    this.notifyRotorBounds();
    return false;
  }

  /**
   * Moves upward between segments within a candle in rotor mode
   * @returns True if the move was successful
   */
  public override moveUpRotor(): boolean {
    this.moveOnce('UPWARD');
    return true;
  }

  /**
   * Moves downward between segments within a candle in rotor mode
   * @returns True if the move was successful
   */
  public override moveDownRotor(): boolean {
    this.moveOnce('DOWNWARD');
    return true;
  }

  /**
   * Exposes the bullish/bearish/neutral rotor filter units. These are
   * appended after the built-in lower/higher value compare units, so cycling
   * the rotor offers: all data point (default), lower value, higher value,
   * and one unit per trend that actually occurs in the data. The default
   * "all data point" unit is provided by the built-in data mode.
   *
   * A trend with no candles is omitted so the rotor cycle carries no
   * dead-end modes (where every move would just report "no point found"),
   * mirroring how GRID_MODE / INTERSECTION_MODE are gated on capability. The
   * list is precomputed in the constructor (candles are immutable), so this
   * returns the cached reference — callers must treat it as read-only.
   * @returns The present trend-filter rotor units in cycle order
   */
  public override getRotorFilterUnits(): readonly RotorFilterUnit[] {
    return this.rotorFilterUnits;
  }

  /**
   * Jumps to the previous/next candle whose trend matches the active filter
   * unit, preserving the current segment. Trend filtering runs along the
   * candle axis; the rotor service handles up/down (announcing them as
   * unavailable) and only dispatches left/right here.
   * @param key - The trend to navigate ('Bull', 'Bear', or 'Neutral')
   * @param direction - The direction to search
   * @returns True if a matching candle was found and moved to
   */
  public override moveToRotorFilter(
    key: string,
    direction: 'left' | 'right',
  ): boolean {
    // Establish the entry position on the first move so this jump highlights
    // and the initial-entry branch of moveOnce doesn't later swallow a
    // keypress (mirrors moveOnce/moveToExtreme/moveToIndex).
    if (this.isInitialEntry) {
      this.handleInitialEntry();
    }

    const step = direction === 'right' ? 1 : -1;
    for (
      let i = this.currentPointIndex + step;
      i >= 0 && i < this.candles.length;
      i += step
    ) {
      if (this.candles[i].trend === key) {
        this.currentPointIndex = i;
        this.updateVisualPointPosition();
        this.notifyStateUpdate();
        return true;
      }
    }

    this.notifyRotorBounds();
    return false;
  }

  /**
   * Maps SVG elements to their center coordinates for click navigation
   * @returns Array of center coordinates with row/col indices or null
   */
  protected mapSvgElementsToCenters():
    | { x: number; y: number; row: number; col: number; element: SVGElement }[]
    | null {
    const svgElements: (SVGElement | SVGElement[])[][] | null = this.highlightValues;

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
   * Finds the nearest candlestick point to the given coordinates
   * @param x - X coordinate
   * @param y - Y coordinate
   * @returns Nearest point information or null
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
   * Moves the trace to the nearest highlight point for a pointer/hover event.
   *
   * The highlight grid is [sortedSegmentPosition][pointIndex] in BOTH
   * orientations (see mapToSvgElements), so `nearest.col` is always the candle
   * index and `nearest.row` is the value-sorted segment position. Those sorted
   * coordinates are translated straight into the candle/segment model state
   * here, rather than delegating to moveToIndex, which interprets rows in
   * static CANDLESTICK_SECTIONS order — an interpretation the braille path
   * relies on and must keep.
   *
   * @param _x - Screen-space x position of the pointer
   * @param _y - Screen-space y position of the pointer
   * @param nearest - The nearest highlight point in sorted grid coordinates
   * @param onCurve - Whether the pointer is within the point's bounds
   */
  protected override moveToNearest(
    _x: number,
    _y: number,
    nearest: NearestPoint,
    onCurve: boolean,
  ): void {
    if (!onCurve) {
      return;
    }
    if (this.row === nearest.row && this.col === nearest.col) {
      return;
    }
    const pointIndex = nearest.col;
    this.currentPointIndex = pointIndex;
    this.currentSegmentType = this.getSegmentTypeAtSortedPosition(
      pointIndex,
      nearest.row,
    );
    this.isInitialEntry = false;
    // Syncs both the candle position and the segment position for highlight.
    this.updateVisualPointPosition();
    this.notifyStateUpdate();
  }

  protected get dimension(): Dimension {
    // Orientation-independent: candlestick maps UPWARD/DOWNWARD to the 5
    // sections and FORWARD/BACKWARD to the N candles in BOTH orientations
    // (see moveOnce), and AutoplayState is keyed by direction, so rows must
    // always be the section count and cols the candle count. Conditioning on
    // orientation here mis-paces autoplay and mis-clamps isMovable bounds.
    return {
      rows: this.candleValues.length,
      cols: this.candles.length,
    };
  }

  /**
   * Every period, as the `o` list offers them: by its close, how far it moved
   * from open to close, how far it ranged, or how much was traded, narrowed to
   * one direction. Choosing one keeps the price the reader is on.
   *
   * @returns The list, or null for fewer than two periods
   */
  public override getObjectList(): ChartObjectList | null {
    const isHorizontal = this.orientation === Orientation.HORIZONTAL;
    const nameOf = this.axisNamer(isHorizontal ? 'y' : 'x');
    const label = t('model.tableClose');
    const axis = isHorizontal ? 'x' as const : 'y' as const;
    const row = Math.max(0, this.sections.indexOf(this.currentSegmentType ?? 'close'));
    return buildObjectList({
      count: counter('model.objectPeriodsOne', 'model.objectPeriodsMany'),
      items: this.candles.map((candle, col) => ({
        label: nameOf(candle.value),
        row,
        col,
        value: { label, value: candle.close, axis },
        ...(candle.trend === undefined ? {} : { detail: t(TREND_LABEL[candle.trend]) }),
        groups: candle.trend === undefined ? [] : [candle.trend],
        candle,
      })),
      measures: [
        valueMeasure(label),
        {
          id: 'change',
          label: t('model.tableChange'),
          axis,
          of: ({ candle }) => (!this.hasOpen || candle.open === undefined
            ? Number.NaN
            : candle.close - candle.open),
        },
        {
          id: 'volatility',
          label: t('model.tableVolatility'),
          axis,
          of: ({ candle }) => candle.volatility,
        },
        {
          id: 'volume',
          label: t('model.tableVolume'),
          of: ({ candle }) => candle.volume ?? Number.NaN,
        },
      ],
      filters: (['Bull', 'Bear', 'Neutral'] as const)
        .map(trend => ({ id: trend, label: t(TREND_LABEL[trend]) })),
    });
  }

  /**
   * Whether the reader is on a period, whichever of its prices they are on:
   * the cursor's row is that price's rank within the period, not a section.
   *
   * @param object - A period of the list
   * @returns True when the cursor is on it
   */
  public override isAtObject(object: ChartObject): boolean {
    return object.col === this.currentPointIndex;
  }
}
