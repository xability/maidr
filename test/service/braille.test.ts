import type { Context } from '@model/context';
import type { DisplayService } from '@service/display';
import type { NotificationService } from '@service/notification';
import type { SettingsService } from '@service/settings';
import type {
  BarBrailleState,
  BoxBrailleState,
  HeatmapBrailleState,
  LineBrailleState,
  TraceState,
} from '@type/state';
import { describe, expect, jest, test } from '@jest/globals';
import { AreaTrace } from '@model/area';
import { NetworkTrace } from '@model/network';
import { RadarTrace } from '@model/radar';
import { ScatterTrace } from '@model/scatter';
import { BrailleService, normalizeDisplayLines } from '@service/braille';
import { TraceType } from '@type/grammar';
import { Platform } from '@util/platform';

interface SettingsChangeEventMock {
  affectsSetting: (settingPath: string) => boolean;
  get: <T>(settingPath: string) => T;
}

interface SettingsMockController {
  settings: SettingsService;
  triggerDisplaySizeChange: (nextDisplaySize: number) => void;
}

/**
 * Creates a line trace state with configurable braille cursor position.
 * @param values - Braille value rows
 * @param row - Active braille row
 * @param col - Active braille column
 * @returns Non-empty trace state for line braille updates
 */
function createLineTraceState(values: number[][], row: number, col: number): TraceState {
  const braille: LineBrailleState = {
    id: `line-braille-${values[0]?.length ?? 0}-${row}-${col}`,
    empty: false,
    row,
    col,
    values,
    min: values.map(items => Math.min(...items)),
    max: values.map(items => Math.max(...items)),
  };

  return {
    empty: false,
    type: 'trace',
    layerId: 'test-layer',
    traceType: TraceType.LINE,
    plotType: 'line',
    title: 'Line test trace',
    xAxis: 'x',
    yAxis: 'y',
    z: 'none',
    hasMultiPoints: false,
    audio: {
      freq: { min: 200, max: 1000, raw: 300 },
      panning: { y: 0, x: 0, rows: 1, cols: 1 },
    },
    braille,
    text: {
      main: { label: 'x', value: 0 },
      cross: { label: 'y', value: 0 },
    },
    autoplay: {
      UPWARD: 0,
      DOWNWARD: 0,
      FORWARD: 0,
      BACKWARD: 0,
    },
    highlight: {
      empty: false,
      elements: [] as unknown as SVGElement[],
    },
  };
}

/**
 * Creates a bar trace state with configurable braille cursor position.
 * @param values - Braille value rows
 * @param row - Active braille row
 * @param col - Active braille column
 * @returns Non-empty trace state for bar braille updates
 */
function createBarTraceState(values: number[][], row: number, col: number): TraceState {
  const braille: BarBrailleState = {
    id: `bar-braille-${values[0]?.length ?? 0}-${row}-${col}`,
    empty: false,
    row,
    col,
    values,
    // Gaps arrive as NaN and are excluded from the range, matching what
    // AbstractBarPlot builds.
    min: values.map(items => Math.min(...items.filter(Number.isFinite))),
    max: values.map(items => Math.max(...items.filter(Number.isFinite))),
  };

  return {
    empty: false,
    type: 'trace',
    layerId: 'test-layer',
    traceType: TraceType.BAR,
    plotType: 'bar',
    title: 'Bar test trace',
    xAxis: 'x',
    yAxis: 'y',
    z: 'none',
    hasMultiPoints: false,
    audio: {
      freq: { min: 200, max: 1000, raw: 300 },
      panning: { y: 0, x: 0, rows: 1, cols: 1 },
    },
    braille,
    text: {
      main: { label: 'x', value: 0 },
      cross: { label: 'y', value: 0 },
    },
    autoplay: {
      UPWARD: 0,
      DOWNWARD: 0,
      FORWARD: 0,
      BACKWARD: 0,
    },
    highlight: {
      empty: false,
      elements: [] as unknown as SVGElement[],
    },
  };
}

/**
 * Creates a heatmap trace state with configurable braille cursor position.
 * @param values - Braille value rows
 * @param row - Active braille row
 * @param col - Active braille column
 * @returns Non-empty trace state for heatmap braille updates
 */
function createHeatmapTraceState(values: number[][], row: number, col: number): TraceState {
  // Measured cells only, which is what `Heatmap` supplies: a hole travels as
  // `NaN`, and `Math.min` of anything with a `NaN` in it is `NaN`, which would
  // collapse every band threshold and put the whole row in one glyph.
  const flattened = values.flat().filter(Number.isFinite);
  const braille: HeatmapBrailleState = {
    id: `heatmap-braille-${values[0]?.length ?? 0}-${row}-${col}`,
    empty: false,
    row,
    col,
    values,
    min: Math.min(...flattened),
    max: Math.max(...flattened),
  };

  return {
    empty: false,
    type: 'trace',
    layerId: 'test-layer',
    traceType: TraceType.HEATMAP,
    plotType: 'heatmap',
    title: 'Heatmap test trace',
    xAxis: 'x',
    yAxis: 'y',
    z: 'none',
    hasMultiPoints: false,
    audio: {
      freq: { min: 200, max: 1000, raw: 300 },
      panning: { y: 0, x: 0, rows: 1, cols: 1 },
    },
    braille,
    text: {
      main: { label: 'x', value: 0 },
      cross: { label: 'y', value: 0 },
    },
    autoplay: {
      UPWARD: 0,
      DOWNWARD: 0,
      FORWARD: 0,
      BACKWARD: 0,
    },
    highlight: {
      empty: false,
      elements: [] as unknown as SVGElement[],
    },
  };
}

/**
 * Creates a box plot trace state with configurable braille cursor position.
 * @param boxes - Array of box point data (one per row)
 * @param globalMin - Global minimum across all boxes
 * @param globalMax - Global maximum across all boxes
 * @param row - Active braille row
 * @param col - Active braille column (section index: 0=lowerOutlier..6=upperOutlier)
 * @returns Non-empty trace state for box braille updates
 */
function createBoxTraceState(
  boxes: Array<{ lowerOutliers: number[]; min: number; q1: number; q2: number; q3: number; max: number; upperOutliers: number[] }>,
  globalMin: number,
  globalMax: number,
  row: number,
  col: number,
): TraceState {
  const braille: BoxBrailleState = {
    id: `box-braille-${boxes.length}-${row}-${col}`,
    empty: false,
    row,
    col,
    values: boxes.map(b => ({
      z: '#000',
      lowerOutliers: b.lowerOutliers,
      min: b.min,
      q1: b.q1,
      q2: b.q2,
      q3: b.q3,
      max: b.max,
      upperOutliers: b.upperOutliers,
    })),
    min: globalMin,
    max: globalMax,
  };

  return {
    empty: false,
    type: 'trace',
    layerId: 'test-layer',
    traceType: TraceType.BOX,
    plotType: 'box',
    title: 'Box test trace',
    xAxis: 'x',
    yAxis: 'y',
    z: 'none',
    hasMultiPoints: false,
    audio: {
      freq: { min: 200, max: 1000, raw: 300 },
      panning: { y: 0, x: 0, rows: 1, cols: 1 },
    },
    braille,
    text: {
      main: { label: 'x', value: 0 },
      cross: { label: 'y', value: 0 },
    },
    autoplay: {
      UPWARD: 0,
      DOWNWARD: 0,
      FORWARD: 0,
      BACKWARD: 0,
    },
    highlight: {
      empty: false,
      elements: [] as unknown as SVGElement[],
    },
  };
}

/** The five-number summary and outliers of one box, as the fixtures build it. */
interface BoxSummary {
  lowerOutliers: number[];
  min: number;
  q1: number;
  q2: number;
  q3: number;
  max: number;
  upperOutliers: number[];
}

// Section columns a box braille row is navigated by.
const BOX_LOWER_OUTLIER = 0;
const BOX_MIN = 1;
const BOX_Q1 = 2;
const BOX_Q2 = 3;
const BOX_Q3 = 4;
const BOX_MAX = 5;

/**
 * Encodes one box and reports the cell each of its seven sections maps to.
 *
 * The cursor index is only emitted for the section the state sits on, so the
 * box is encoded once per section — the way the reader reaches them, one
 * arrow key at a time.
 * @param box - The box to encode
 * @param displaySize - Braille display width in cells
 * @returns The row's characters and the emitted index per section column
 */
function encodeBoxSectionCells(
  box: BoxSummary,
  displaySize: number,
): { row: string; indices: number[] } {
  const indices = new Array<number>();
  let row = '';
  for (let col = 0; col < 7; col++) {
    const { service } = createBrailleService(displaySize);
    const state = createBoxTraceState([box], 0, 100, 0, col);
    const disposable = service.onChange((event) => {
      row = event.value.split('\n')[0];
      indices[col] = event.index;
    });

    service.toggle(state);

    disposable.dispose();
    service.dispose();
  }
  return { row, indices };
}

/**
 * Creates a settings mock and exposes a helper to emit display-size change events.
 * @param displaySize - Initial display width used by the encoder
 * @returns Settings service mock and change trigger
 */
function createSettingsMockController(displaySize: number): SettingsMockController {
  let currentDisplaySize = displaySize;
  let onChangeListener: ((event: SettingsChangeEventMock) => void) | null = null;

  const settings = {
    get: <T>(settingPath: string): T => {
      if (settingPath === 'general.brailleDisplayLines')
        return 1 as T;
      return currentDisplaySize as T;
    },
    onChange: (listener: (event: SettingsChangeEventMock) => void) => {
      onChangeListener = listener;
      return {
        dispose: () => {
          onChangeListener = null;
        },
      };
    },
  } as unknown as SettingsService;

  const triggerDisplaySizeChange = (nextDisplaySize: number): void => {
    currentDisplaySize = nextDisplaySize;
    if (onChangeListener === null) {
      return;
    }

    onChangeListener({
      affectsSetting: (settingPath: string): boolean =>
        settingPath === 'general.brailleDisplaySize',
      get: <T>(_settingPath: string): T => currentDisplaySize as T,
    });
  };

  return { settings, triggerDisplaySizeChange };
}

/**
 * Creates a settings mock that returns a fixed braille display size.
 * @param displaySize - Display width used by the encoder
 * @returns Structural SettingsService mock
 */
function createStaticSettingsMock(displaySize: number): SettingsService {
  return {
    get: <T>(settingPath: string): T => {
      if (settingPath === 'general.brailleDisplayLines')
        return 1 as T;
      return displaySize as T;
    },
    onChange: () => ({
      dispose: () => {},
    }),
  } as unknown as SettingsService;
}

/**
 * Builds a BrailleService with lightweight dependency mocks.
 * @param displaySize - Braille display size setting to use
 * @returns Service instance and context spy for index mapping assertions
 */
function createBrailleService(displaySize: number): {
  service: BrailleService;
  contextMoveToIndex: ReturnType<typeof jest.fn>;
} {
  const contextMoveToIndex = jest.fn<(row: number, col: number) => void>();
  const context = {
    moveToIndex: contextMoveToIndex,
  } as unknown as Context;

  const notification = {
    notify: jest.fn<(message: string) => void>(),
  } as unknown as NotificationService;

  const display = {
    toggleFocus: jest.fn(),
  } as unknown as DisplayService;

  const settings = createStaticSettingsMock(displaySize);

  const service = new BrailleService(context, notification, display, settings);
  return { service, contextMoveToIndex };
}

/**
 * Builds a BrailleService with configurable display size and display lines.
 *
 * Prefer this over {@link createBrailleService} whenever a test needs to
 * exercise multiline mode (`displayLines > 1`), horizontal windowing, or
 * any behavior that depends on the `brailleDisplayLines` setting.
 * {@link createBrailleService} hard-codes `displayLines = 1`, so it is only
 * suitable for single-line tests.
 *
 * Consolidates the context/notification/display/settings mock boilerplate
 * that multiline and windowing tests otherwise reconstruct inline.
 * @param displaySize - Braille display size (cells per line)
 * @param displayLines - Number of physical braille display lines
 * @returns Service instance and a context `moveToIndex` spy
 */
function createMultilineBrailleService(
  displaySize: number,
  displayLines: number,
): {
  service: BrailleService;
  contextMoveToIndex: ReturnType<typeof jest.fn>;
} {
  const contextMoveToIndex = jest.fn<(row: number, col: number) => void>();
  const context = {
    moveToIndex: contextMoveToIndex,
    get state(): undefined {
      return undefined;
    },
  } as unknown as Context;

  const notification = {
    notify: jest.fn<(message: string) => void>(),
  } as unknown as NotificationService;

  const display = {
    toggleFocus: jest.fn(),
  } as unknown as DisplayService;

  const settings = {
    get: <T>(path: string): T => {
      if (path === 'general.brailleDisplaySize')
        return displaySize as T;
      if (path === 'general.brailleDisplayLines')
        return displayLines as T;
      return undefined as T;
    },
    onChange: () => ({ dispose: () => {} }),
  } as unknown as SettingsService;

  const service = new BrailleService(context, notification, display, settings);
  return { service, contextMoveToIndex };
}

/**
 * Builds a BrailleService with a settings mock that can emit runtime changes.
 * @param displaySize - Initial braille display size setting to use
 * @returns Service instance and settings trigger for change-event assertions
 */
function createBrailleServiceWithSettingsTrigger(displaySize: number): {
  service: BrailleService;
  triggerDisplaySizeChange: (nextDisplaySize: number) => void;
  setContextState: (state: TraceState) => void;
} {
  let currentState: TraceState | undefined;
  const context = {
    moveToIndex: jest.fn<(row: number, col: number) => void>(),
    get state(): TraceState | undefined {
      return currentState;
    },
  } as unknown as Context;

  const notification = {
    notify: jest.fn<(message: string) => void>(),
  } as unknown as NotificationService;

  const display = {
    toggleFocus: jest.fn(),
  } as unknown as DisplayService;

  const { settings, triggerDisplaySizeChange } = createSettingsMockController(displaySize);
  const service = new BrailleService(context, notification, display, settings);

  const setContextState = (state: TraceState): void => {
    currentState = state;
  };

  return { service, triggerDisplaySizeChange, setContextState };
}

/**
 * A line sample with a position and no reading, on the braille display (#925).
 *
 * A gap reaches the encoder as `NaN`, and every threshold comparison in
 * `getBrailleChar` loses against it — so before this it fell all the way
 * through to `return ''`. Not a wrong glyph but *no* glyph: the encoded row
 * came out one character shorter than the row has cells, which slides every
 * cursor position past the gap onto the wrong point. The bar encoder has
 * always written a blank for one.
 */
describe('a line gap on the braille display', () => {
  /** A three-sample row whose middle value was never measured. */
  function rowWithGap(): TraceState {
    const state = createLineTraceState([[1, Number.NaN, 3]], 0, 0);
    // `createLineTraceState` derives the range with `Math.min(...items)`,
    // which is NaN once a gap is in the row. `LineTrace` filters gaps out of
    // its range for exactly that reason, so the state is corrected to match
    // what the model really emits.
    (state as { braille: { min: number[]; max: number[] } }).braille.min = [1];
    (state as { braille: { min: number[]; max: number[] } }).braille.max = [3];
    return state;
  }

  function encode(state: TraceState): string {
    const { service } = createBrailleService(10);
    let emitted = '';
    const disposable = service.onChange((event) => {
      emitted = event.value;
    });

    service.toggle(state);
    disposable.dispose();
    service.dispose();
    return emitted.split('\n')[0];
  }

  test('takes a cell of its own rather than none', () => {
    // The assertion that matters is the length: a missing character is what
    // desynchronises the cursor mapping, and it is invisible in the output.
    expect(encode(rowWithGap())).toHaveLength(3);
  });

  test('reads as blank', () => {
    expect(encode(rowWithGap())[1]).toBe(' ');
  });

  test('leaves the measured samples with their own glyphs', () => {
    const encoded = encode(rowWithGap());

    expect(encoded[0]).not.toBe(' ');
    expect(encoded[2]).not.toBe(' ');
  });

  test('a row with no gaps is unchanged', () => {
    const encoded = encode(createLineTraceState([[1, 2, 3]], 0, 0));

    expect(encoded).toHaveLength(3);
    expect(encoded).not.toContain(' ');
  });
});

describe('BrailleService display-size encoding', () => {
  test('encodes one newline when row length is less than display size', () => {
    const { service } = createBrailleService(10);
    const state = createLineTraceState([[1, 2, 3]], 0, 0);

    let emitted = '';
    const disposable = service.onChange((event) => {
      emitted = event.value;
    });

    service.toggle(state);

    const newlineCount = (emitted.match(/\n/g) ?? []).length;
    expect(newlineCount).toBe(1);
    expect(emitted.endsWith('\n\n')).toBe(false);

    disposable.dispose();
    service.dispose();
  });

  test('navigates to correct cell for non-multiple row lengths', () => {
    const { service, contextMoveToIndex } = createBrailleService(2);
    const state = createLineTraceState([[1, 2, 3]], 0, 2);

    let lastIndex = -1;
    const disposable = service.onChange((event) => {
      lastIndex = event.index;
    });

    service.toggle(state);

    service.moveToIndex(lastIndex);
    expect(contextMoveToIndex).toHaveBeenCalledWith(0, 2);

    disposable.dispose();
    service.dispose();
  });

  test('no double newline when row length is exactly divisible by display size', () => {
    const { service, contextMoveToIndex } = createBrailleService(2);
    const state = createLineTraceState([[1, 2, 3, 4]], 0, 3);

    let emitted = '';
    let cursorIndex = -1;
    const disposable = service.onChange((event) => {
      emitted = event.value;
      cursorIndex = event.index;
    });

    service.toggle(state);

    expect(emitted.includes('\n\n')).toBe(false);

    service.moveToIndex(cursorIndex);
    expect(contextMoveToIndex).toHaveBeenCalledWith(0, 3);

    disposable.dispose();
    service.dispose();
  });

  test('single-line: exact-multiple row width keeps later rows in sync', () => {
    // Regression: when a row's width is an exact multiple of displaySize, the
    // in-loop wrap used to emit the trailing newline AND the sentinel block
    // pushed an extra indexToCell entry with no character, shifting every
    // subsequent row's cursor/click mapping by +1.
    const { service, contextMoveToIndex } = createBrailleService(4);
    // 2 rows x 4 cols, displaySize 4 → each row is an exact multiple.
    const state = createLineTraceState([[1, 2, 3, 4], [5, 6, 7, 8]], 1, 1);

    let emitted = '';
    let cursorIndex = -1;
    const disposable = service.onChange((event) => {
      emitted = event.value;
      cursorIndex = event.index;
    });

    service.toggle(state);

    // "1234\n5678\n" — 8 data chars + 2 newlines, no double newline.
    expect(emitted.length).toBe(10);
    expect(emitted.includes('\n\n')).toBe(false);

    // Cursor at row 1, col 1 must resolve to (1, 1), not a shifted position.
    service.moveToIndex(cursorIndex);
    expect(contextMoveToIndex).toHaveBeenLastCalledWith(1, 1);

    // The first character of row 1 (string index 5) maps to (1, 0).
    service.moveToIndex(5);
    expect(contextMoveToIndex).toHaveBeenLastCalledWith(1, 0);

    disposable.dispose();
    service.dispose();
  });

  test('preserves index-to-cell mapping after mid-row wrap newlines', () => {
    const { service, contextMoveToIndex } = createBrailleService(2);
    const state = createLineTraceState([[1, 2, 3, 4, 5]], 0, 3);

    let mappedIndex = -1;
    const disposable = service.onChange((event) => {
      mappedIndex = event.index;
    });

    service.toggle(state);

    service.moveToIndex(mappedIndex);
    expect(contextMoveToIndex).toHaveBeenCalledWith(0, 3);

    disposable.dispose();
    service.dispose();
  });

  test('ignores a caret landing on the row-ending newline', () => {
    // The trailing `\n` of a single-line row maps to `{row, col: cols}` — one
    // past the last column — so the emitted cursor index can round-trip
    // through cellToIndex. It is a separator, not a cell the reader can stand
    // on: End, a click past the last cell, or a display's cursor-routing key
    // lands there, and forwarding it hands the model a column that does not
    // exist.
    const { service, contextMoveToIndex } = createBrailleService(2);
    const state = createLineTraceState([[1, 2, 3]], 0, 1);

    let emitted = '';
    const disposable = service.onChange((event) => {
      emitted = event.value;
    });

    service.toggle(state);
    contextMoveToIndex.mockClear();
    service.moveToIndex(emitted.length - 1);

    expect(emitted.endsWith('\n')).toBe(true);
    expect(contextMoveToIndex).not.toHaveBeenCalled();

    disposable.dispose();
    service.dispose();
  });

  test('follows a caret on a mid-row wrap newline to the cell before it', () => {
    // A wrap newline is not a sentinel: its entry points back at the last cell
    // of the visual line, which is where End should land.
    const { service, contextMoveToIndex } = createBrailleService(2);
    const state = createLineTraceState([[1, 2, 3]], 0, 1);

    let emitted = '';
    const disposable = service.onChange((event) => {
      emitted = event.value;
    });

    service.toggle(state);
    contextMoveToIndex.mockClear();
    service.moveToIndex(emitted.indexOf('\n'));

    expect(contextMoveToIndex).toHaveBeenCalledWith(0, 1);

    disposable.dispose();
    service.dispose();
  });

  test('re-emits braille output immediately when display size setting changes', () => {
    const { service, triggerDisplaySizeChange, setContextState }
      = createBrailleServiceWithSettingsTrigger(4);
    const state = createLineTraceState([[1, 2, 3, 4]], 0, 0);
    setContextState(state);

    const values: string[] = [];
    const disposable = service.onChange((event) => {
      values.push(event.value);
    });

    service.toggle(state);
    const beforeChange = values[values.length - 1];
    triggerDisplaySizeChange(2);
    const afterChange = values[values.length - 1];

    expect(values.length).toBeGreaterThan(1);
    expect(beforeChange).not.toEqual(afterChange);

    disposable.dispose();
    service.dispose();
  });

  test('emits untrimmed braille value to preserve index mapping offsets', () => {
    const { service } = createBrailleService(10);
    const state = createLineTraceState([[1, 2, 3]], 0, 3);

    let emitted = '';
    const disposable = service.onChange((event) => {
      emitted = event.value;
    });

    service.toggle(state);

    expect(emitted.endsWith('\n')).toBe(true);

    disposable.dispose();
    service.dispose();
  });

  test('renders a gap as a blank cell rather than the tallest bar', () => {
    const { service } = createBrailleService(8);
    // NaN loses every band comparison, so before the guard it fell through to
    // the 75-100% glyph — a missing bar drawn as the highest one on the chart.
    const state = createBarTraceState([[120, Number.NaN, 40]], 0, 0);

    let emitted = '';
    const disposable = service.onChange((event) => {
      emitted = event.value;
    });

    service.toggle(state);

    const cells = emitted.replace(/\n/g, '');
    expect(cells[1]).toBe(' ');
    expect(cells[0]).toBe('⠉');
    expect(cells[2]).toBe('⣀');

    disposable.dispose();
    service.dispose();
  });

  test('wraps bar braille output based on configured display size', () => {
    const { service, contextMoveToIndex } = createBrailleService(2);
    const state = createBarTraceState([[1, 2, 3, 4, 5]], 0, 4);

    let emitted = '';
    let lastIndex = -1;
    const disposable = service.onChange((event) => {
      emitted = event.value;
      lastIndex = event.index;
    });

    service.toggle(state);

    // 5 items, displaySize 2: wraps at 2, 4 → 2 mid-row newlines + 1 end-of-row = 3
    const newlineCount = (emitted.match(/\n/g) ?? []).length;
    expect(newlineCount).toBe(3);

    service.moveToIndex(lastIndex);
    expect(contextMoveToIndex).toHaveBeenCalledWith(0, 4);

    disposable.dispose();
    service.dispose();
  });

  test('leaves a heatmap cell the chart drew no value at blank', () => {
    const { service } = createBrailleService(32);
    // The middle cell is a hole, spelled `NaN` — the same way a gap in a bar
    // chart travels. Every band test below is `value <= threshold`, and all
    // of them are false against a `NaN`, so an unguarded encoder falls through
    // to `⠉` and spells the absence as the strongest reading (#1191).
    const state = createHeatmapTraceState([[1, Number.NaN, 9]], 0, 0);

    let emitted = '';
    const disposable = service.onChange((event) => {
      emitted = event.value;
    });

    service.toggle(state);

    expect(emitted.split('\n')[0]).toBe('⠤ ⠉');

    disposable.dispose();
    service.dispose();
  });

  test('wraps heatmap braille output based on configured display size', () => {
    const { service, contextMoveToIndex } = createBrailleService(2);
    const state = createHeatmapTraceState([[1, 2, 3, 4, 5]], 0, 4);

    let emitted = '';
    let lastIndex = -1;
    const disposable = service.onChange((event) => {
      emitted = event.value;
      lastIndex = event.index;
    });

    service.toggle(state);

    const newlineCount = (emitted.match(/\n/g) ?? []).length;
    expect(newlineCount).toBe(3);

    service.moveToIndex(lastIndex);
    expect(contextMoveToIndex).toHaveBeenCalledWith(0, 4);

    disposable.dispose();
    service.dispose();
  });

  test('handles multi-row data with correct per-row wrapping and navigation', () => {
    const { service, contextMoveToIndex } = createBrailleService(3);
    const state = createLineTraceState(
      [[1, 2, 3, 4, 5], [10, 20, 30]],
      1,
      2,
    );

    let emitted = '';
    let lastIndex = -1;
    const disposable = service.onChange((event) => {
      emitted = event.value;
      lastIndex = event.index;
    });

    service.toggle(state);

    // Two rows of data should produce two row-groups in the output
    const rows = emitted.split('\n').filter(r => r.length > 0);
    expect(rows.length).toBeGreaterThanOrEqual(2);

    // Navigate to row 1, col 2
    service.moveToIndex(lastIndex);
    expect(contextMoveToIndex).toHaveBeenCalledWith(1, 2);

    disposable.dispose();
    service.dispose();
  });

  test('handles displaySize of 1 (every cell gets its own line)', () => {
    const { service } = createBrailleService(1);
    const state = createLineTraceState([[1, 2, 3]], 0, 0);

    let emitted = '';
    const disposable = service.onChange((event) => {
      emitted = event.value;
    });

    service.toggle(state);

    // Each cell followed by a newline, row end aligns exactly → 3 newlines total
    const newlineCount = (emitted.match(/\n/g) ?? []).length;
    expect(newlineCount).toBe(3);
    expect(emitted.includes('\n\n')).toBe(false);

    disposable.dispose();
    service.dispose();
  });

  test('handles empty row without errors', () => {
    const { service } = createBrailleService(10);
    const state = createLineTraceState([[]], 0, 0);

    let emitted = '';
    const disposable = service.onChange((event) => {
      emitted = event.value;
    });

    // Should not throw when toggling with an empty row
    service.toggle(state);

    // Empty row should produce just a newline
    expect(emitted).toBe('\n');

    disposable.dispose();
    service.dispose();
  });

  test('emits displaySize in onChange event', () => {
    const { service } = createBrailleService(40);
    const state = createLineTraceState([[1, 2, 3]], 0, 0);

    let emittedDisplaySize = -1;
    const disposable = service.onChange((event) => {
      emittedDisplaySize = event.displaySize;
    });

    service.toggle(state);

    expect(emittedDisplaySize).toBe(40);

    disposable.dispose();
    service.dispose();
  });

  test('settings change updates displaySize in subsequent emissions', () => {
    const { service, triggerDisplaySizeChange, setContextState }
      = createBrailleServiceWithSettingsTrigger(32);
    const state = createLineTraceState([[1, 2, 3]], 0, 0);
    setContextState(state);

    const displaySizes: number[] = [];
    const disposable = service.onChange((event) => {
      displaySizes.push(event.displaySize);
    });

    service.toggle(state);
    triggerDisplaySizeChange(20);

    expect(displaySizes).toContain(32);
    expect(displaySizes).toContain(20);

    disposable.dispose();
    service.dispose();
  });

  test('does not re-emit when service is not enabled and display size changes', () => {
    const { service, triggerDisplaySizeChange }
      = createBrailleServiceWithSettingsTrigger(32);

    let emitCount = 0;
    const disposable = service.onChange(() => {
      emitCount++;
    });

    // Service is never toggled on — enabled remains false
    triggerDisplaySizeChange(20);

    expect(emitCount).toBe(0);

    disposable.dispose();
    service.dispose();
  });

  test('multiline mode: space-pads each row to displaySize boundary', () => {
    const { service } = createMultilineBrailleService(10, 2);

    // 2 rows: [5 items, 3 items], displaySize=10, displayLines=2
    const state = createLineTraceState([[1, 2, 3, 4, 5], [10, 20, 30]], 0, 0);

    let emitted = '';
    let emittedDisplayLines = -1;
    const disposable = service.onChange((event) => {
      emitted = event.value;
      emittedDisplayLines = event.displayLines;
    });

    service.toggle(state);

    // With multiline (displayLines=2): no \n, each row padded to 10 chars
    expect(emitted.includes('\n')).toBe(false);
    // Total length: row0=10 chars (5 data + 5 spaces) + row1=10 chars (3 data + 7 spaces) = 20
    expect(emitted.length).toBe(20);
    // displayLines emitted correctly
    expect(emittedDisplayLines).toBe(2);

    disposable.dispose();
    service.dispose();
  });

  test('multiline mode: navigation maps correctly in space-padded rows', () => {
    const { service, contextMoveToIndex } = createMultilineBrailleService(10, 2);

    // Navigate to row=1, col=2 in a 2-row dataset
    const state = createLineTraceState([[1, 2, 3, 4, 5], [10, 20, 30]], 1, 2);

    let cursorIndex = -1;
    const disposable = service.onChange((event) => {
      cursorIndex = event.index;
    });

    service.toggle(state);

    // row1, col2: row 1 is encoded first (rows reversed so UP moves cursor upward),
    // so cursor is at index 2
    expect(cursorIndex).toBe(2);

    // clicking at index 2 should navigate to (1, 2)
    service.moveToIndex(2);
    expect(contextMoveToIndex).toHaveBeenCalledWith(1, 2);

    // clicking in padding of row1 (e.g. index 7) should navigate to (1, 2) - last data col of row1
    service.moveToIndex(7);
    expect(contextMoveToIndex).toHaveBeenCalledWith(1, 2);

    disposable.dispose();
    service.dispose();
  });

  test('multiline mode: emits displayLines in onChange event', () => {
    const { service } = createMultilineBrailleService(32, 3);

    const state = createLineTraceState([[1, 2, 3]], 0, 0);

    let emittedDisplayLines = -1;
    const disposable = service.onChange((event) => {
      emittedDisplayLines = event.displayLines;
    });

    service.toggle(state);
    expect(emittedDisplayLines).toBe(3);

    disposable.dispose();
    service.dispose();
  });

  test('multiline mode: box encoder space-pads rows to displaySize boundary', () => {
    const { service } = createMultilineBrailleService(32, 2);

    const box = {
      lowerOutliers: [] as number[],
      min: 10,
      q1: 25,
      q2: 50,
      q3: 75,
      max: 90,
      upperOutliers: [] as number[],
    };
    const state = createBoxTraceState([box, box], 0, 100, 0, 3);

    let emitted = '';
    const disposable = service.onChange((event) => {
      emitted = event.value;
    });

    service.toggle(state);

    // Multiline: no newlines
    expect(emitted.includes('\n')).toBe(false);
    // Each row should be a multiple of displaySize (32)
    expect(emitted.length % 32).toBe(0);
    // Two rows → total length should be 64
    expect(emitted.length).toBe(64);

    disposable.dispose();
    service.dispose();
  });

  test('degenerate box (all summary values equal) terminates without hanging', () => {
    // Regression: a box whose five-number summary is constant and equals the
    // global min/max makes every section length 0, so the char-count
    // adjustment loop had no adjustable section and spun forever, freezing the
    // tab when braille was toggled. The encode must now complete and emit.
    const { service } = createBrailleService(32);
    const degenerateBox = {
      lowerOutliers: [] as number[],
      min: 5,
      q1: 5,
      q2: 5,
      q3: 5,
      max: 5,
      upperOutliers: [] as number[],
    };
    // Single box sitting at the trace global min/max (globalMin == globalMax).
    const state = createBoxTraceState([degenerateBox], 5, 5, 0, 0);

    let emitted = '';
    let emitCount = 0;
    const disposable = service.onChange((event) => {
      emitted = event.value;
      emitCount++;
    });

    service.toggle(state);

    // If the loop hung, this line would never be reached (jest would time out).
    expect(emitCount).toBe(1);
    // Single-line box output ends with a newline separator.
    expect(emitted.endsWith('\n')).toBe(true);

    disposable.dispose();
    service.dispose();
  }, 5000);

  test('degenerate box terminates in multiline mode and pads to displaySize', () => {
    // Same degenerate box in multiline mode: the loop must terminate and the
    // row is space-padded to a displaySize boundary.
    const { service } = createMultilineBrailleService(32, 2);
    const degenerateBox = {
      lowerOutliers: [] as number[],
      min: 7,
      q1: 7,
      q2: 7,
      q3: 7,
      max: 7,
      upperOutliers: [] as number[],
    };
    const state = createBoxTraceState([degenerateBox, degenerateBox], 7, 7, 0, 0);

    let emitted = '';
    const disposable = service.onChange((event) => {
      emitted = event.value;
    });

    service.toggle(state);

    // No newlines in multiline mode, and each row padded to a 32-cell boundary.
    expect(emitted.includes('\n')).toBe(false);
    expect(emitted.length % 32).toBe(0);
    expect(emitted.length).toBe(64);

    disposable.dispose();
    service.dispose();
  }, 5000);

  test('keeps every box section on a display narrower than its outliers', () => {
    // A 14-cell display (the Focus 14 preset) against a box with more
    // outliers than it has cells. The row used to be squeezed by driving
    // min/q1/q3/max to zero characters each: the sections vanished from the
    // display while still claiming a cursor cell, so the minimum's cell was
    // the quartile's glyph, and once the row still overran the display those
    // cells pointed past its end — in multiline mode, into the next box's
    // line. The outlier run is the part that collapses instead.
    const box = {
      lowerOutliers: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
      min: 30,
      q1: 40,
      q2: 50,
      q3: 60,
      max: 70,
      upperOutliers: [] as number[],
    };

    const { row, indices } = encodeBoxSectionCells(box, 14);

    expect(row.length).toBe(14);
    expect(indices.every(index => index >= 0 && index < row.length)).toBe(true);
    expect(row[indices[BOX_LOWER_OUTLIER]]).toBe('⠂');
    expect(row[indices[BOX_MIN]]).toBe('⠒');
    expect(row[indices[BOX_Q1]]).toBe('⠿');
    expect(row[indices[BOX_Q2]]).toBe('⠸');
    expect(row[indices[BOX_Q3]]).toBe('⠿');
    expect(row[indices[BOX_MAX]]).toBe('⠒');
  });

  test('gives the minimum a cell of its own when outliers just fill the row', () => {
    // Nine outliers on a 14-cell display is one cell over: the single
    // decrement used to come out of the minimum, which then shared the first
    // quartile's cell.
    const box = {
      lowerOutliers: [1, 2, 3, 4, 5, 6, 7, 8, 9],
      min: 30,
      q1: 40,
      q2: 50,
      q3: 60,
      max: 70,
      upperOutliers: [] as number[],
    };

    const { row, indices } = encodeBoxSectionCells(box, 14);

    expect(row.length).toBe(14);
    expect(row[indices[BOX_MIN]]).toBe('⠒');
    expect(indices[BOX_MIN]).not.toBe(indices[BOX_Q1]);
  });

  test('leaves a box that fits the display unchanged', () => {
    const box = {
      lowerOutliers: [] as number[],
      min: 30,
      q1: 40,
      q2: 50,
      q3: 60,
      max: 70,
      upperOutliers: [95],
    };

    const { row } = encodeBoxSectionCells(box, 14);

    expect(row).toBe('⠀⠀⠒⠿⠿⠸⠇⠿⠿⠒⠒⠂⠀⠀');
  });

  test('multiline mode: an overflowing box keeps its cells on its own line', () => {
    // Two boxes on a two-line display. Rows are encoded last-to-first, so row
    // 0 occupies the second physical line; a cell index that escaped the row
    // would move the hardware cursor onto the other box.
    const box = {
      lowerOutliers: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
      min: 30,
      q1: 40,
      q2: 50,
      q3: 60,
      max: 70,
      upperOutliers: [] as number[],
    };

    const indices = new Array<number>();
    let emitted = '';
    for (let col = 0; col < 7; col++) {
      const { service } = createMultilineBrailleService(14, 2);
      const state = createBoxTraceState([box, box], 0, 100, 0, col);
      const disposable = service.onChange((event) => {
        emitted = event.value;
        indices[col] = event.index;
      });

      service.toggle(state);

      disposable.dispose();
      service.dispose();
    }

    expect(emitted.length).toBe(28);
    expect(indices.every(index => index >= 14 && index < 28)).toBe(true);
  });

  test('horizontal windowing: multi-row plot with cols > displaySize produces displaySize chars per row', () => {
    const { service } = createMultilineBrailleService(3, 2);

    // 3 rows of 5 cols, displaySize=3. maxCols (5) > displaySize (3) → windowing activates.
    const state = createLineTraceState(
      [[1, 2, 3, 4, 5], [10, 20, 30, 40, 50], [100, 200, 300, 400, 500]],
      0,
      0,
    );

    let emitted = '';
    const disposable = service.onChange((event) => {
      emitted = event.value;
    });

    service.toggle(state);

    // Each of the 3 rows is sliced to exactly displaySize=3 → total = 9 chars.
    expect(emitted.length).toBe(9);
    // No newlines in multiline mode.
    expect(emitted.includes('\n')).toBe(false);

    disposable.dispose();
    service.dispose();
  });

  test('horizontal windowing: cursor past displaySize triggers page-aligned re-encode', () => {
    const { service } = createMultilineBrailleService(3, 2);

    // Enable at cursor (row=0, col=0) → window [0, 3).
    const firstState = createLineTraceState(
      [[1, 2, 3, 4, 5], [10, 20, 30, 40, 50]],
      0,
      0,
    );

    const emissions: Array<{ value: string; index: number }> = [];
    const disposable = service.onChange((event) => {
      emissions.push({ value: event.value, index: event.index });
    });

    service.toggle(firstState);
    // Window [0, 3): rows reversed (row 1 first, row 0 last), each 3 chars → total 6.
    expect(emissions[0].value.length).toBe(6);

    // Cursor jumps to col 3 → must page to window [3, 6). Same braille.id because
    // the service re-reads the state via update(), so we emit a state whose id and
    // values match but cursor moves.  Use a different id to force a fresh encode.
    const secondState = createLineTraceState(
      [[1, 2, 3, 4, 5], [10, 20, 30, 40, 50]],
      0,
      3,
    );
    service.update(secondState);

    // Window should shift to [3, 6).  Row 0 has 5 cols → in-window cols 3, 4 are
    // data, col 5 is padding (space).
    const after = emissions[emissions.length - 1];
    expect(after.value.length).toBe(6);
    // Cursor index in the output: row 0 is encoded last (reversed), so its window
    // occupies positions [3..5]. col=3 is the first in-window col → index 3.
    expect(after.index).toBe(3);

    disposable.dispose();
    service.dispose();
  });

  test('horizontal windowing: single-row plot keeps existing overflow behavior (no windowing)', () => {
    const { service } = createMultilineBrailleService(4, 2);

    // Single row of 10 cols, displaySize=4 → current behavior: pad to ceil(10/4)*4 = 12.
    const state = createLineTraceState(
      [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]],
      0,
      0,
    );

    let emitted = '';
    const disposable = service.onChange((event) => {
      emitted = event.value;
    });

    service.toggle(state);

    // Windowing does NOT apply for single-row: length = 12 (10 data + 2 pad).
    expect(emitted.length).toBe(12);
    expect(emitted.includes('\n')).toBe(false);

    disposable.dispose();
    service.dispose();
  });

  test('horizontal windowing: multi-row where all rows fit keeps per-row padding (no windowing)', () => {
    const { service } = createMultilineBrailleService(10, 3);

    // 3 rows of 5 cols, displaySize=10. All rows fit → no windowing; each row
    // padded to 10 chars = 30 total.
    const state = createHeatmapTraceState(
      [[1, 2, 3, 4, 5], [10, 20, 30, 40, 50], [100, 200, 300, 400, 500]],
      0,
      0,
    );

    let emitted = '';
    const disposable = service.onChange((event) => {
      emitted = event.value;
    });

    service.toggle(state);

    expect(emitted.length).toBe(30);
    expect(emitted.includes('\n')).toBe(false);

    disposable.dispose();
    service.dispose();
  });

  test('multiline mode: row that exactly fills displaySize has valid out-of-bounds sentinel', () => {
    // When a row's length is exactly divisible by displaySize, no padding is
    // appended and the sentinel stored in cellToIndex[row][cols] points past
    // the end of indexToCell. moveToIndex's bounds check makes that harmless.
    // This test locks that invariant: emission is correct (no padding, no
    // newlines), real cells navigate correctly, and the sentinel index is
    // silently ignored rather than crashing or dispatching a bogus move.
    const { service, contextMoveToIndex } = createMultilineBrailleService(4, 2);

    // 2 rows × 4 cols, displaySize=4 → each row exactly fills; paddedLength=cols.
    const state = createLineTraceState([[1, 2, 3, 4], [5, 6, 7, 8]], 0, 3);

    let emitted = '';
    const disposable = service.onChange((event) => {
      emitted = event.value;
    });

    service.toggle(state);

    // No padding, no newlines: 2 × 4 = 8 chars total.
    expect(emitted.length).toBe(8);
    expect(emitted.includes('\n')).toBe(false);

    // Rows encoded in reverse (UP = upward): row1 at indices 0..3, row0 at 4..7.
    service.moveToIndex(0);
    expect(contextMoveToIndex).toHaveBeenLastCalledWith(1, 0);
    service.moveToIndex(7);
    expect(contextMoveToIndex).toHaveBeenLastCalledWith(0, 3);

    const callsBeforeSentinel = contextMoveToIndex.mock.calls.length;
    // Sentinel index == indexToCell.length (== emitted.length here). The bounds
    // check should make this a no-op — no additional dispatch.
    service.moveToIndex(emitted.length);
    expect(contextMoveToIndex.mock.calls.length).toBe(callsBeforeSentinel);

    disposable.dispose();
    service.dispose();
  });

  test('horizontal windowing: click on padding inside window maps to last data col', () => {
    const { service, contextMoveToIndex } = createMultilineBrailleService(4, 2);

    // Row 0: 5 cols. Row 1: 2 cols. displaySize=4 → windowing activates.
    // Window [0, 4): row 1 has cols 0,1 then 2 padding chars. Row 0 fills all 4.
    // Rows reversed in multiline → output: row1 chunk (4 chars) + row0 chunk (4 chars) = 8.
    const state = createLineTraceState(
      [[1, 2, 3, 4, 5], [10, 20]],
      0,
      0,
    );

    const disposable = service.onChange(() => {});
    service.toggle(state);

    // Row 1 is encoded first (reversed). Its cols 0,1 are indices 0,1.
    // Indices 2,3 are padding → should map to row=1, col=1 (last data col).
    service.moveToIndex(3);
    expect(contextMoveToIndex).toHaveBeenCalledWith(1, 1);

    disposable.dispose();
    service.dispose();
  });

  test('horizontal windowing: cursor on page-boundary columns selects the correct window', () => {
    const { service } = createMultilineBrailleService(3, 2);

    // Two rows of 9 cols, displaySize=3 → windows are [0,3), [3,6), [6,9).
    const values = [[1, 2, 3, 4, 5, 6, 7, 8, 9], [10, 20, 30, 40, 50, 60, 70, 80, 90]];

    const emissions: Array<{ value: string; index: number }> = [];
    const disposable = service.onChange((event) => {
      emissions.push({ value: event.value, index: event.index });
    });

    // Cursor at col=2 (last col of window [0,3)) → stays in first window.
    service.toggle(createLineTraceState(values, 0, 2));
    const atEndOfFirst = emissions[emissions.length - 1];
    // Row 0 is encoded last (reversed) → occupies indices [3..5]; col 2 → index 5.
    expect(atEndOfFirst.index).toBe(5);

    // Cursor at col=3 (first col of window [3,6)) → pages to second window.
    service.update(createLineTraceState(values, 0, 3));
    const atStartOfSecond = emissions[emissions.length - 1];
    // New window means fresh encode; row 0's slice occupies indices [3..5];
    // col 3 is the first in-window col → index 3.
    expect(atStartOfSecond.index).toBe(3);

    // Cursor at col=5 (last col of window [3,6)) → stays in second window.
    service.update(createLineTraceState(values, 0, 5));
    const atEndOfSecond = emissions[emissions.length - 1];
    expect(atEndOfSecond.index).toBe(5);

    // Cursor at col=6 (first col of window [6,9)) → pages to third window.
    service.update(createLineTraceState(values, 0, 6));
    const atStartOfThird = emissions[emissions.length - 1];
    expect(atStartOfThird.index).toBe(3);

    disposable.dispose();
    service.dispose();
  });

  test('horizontal windowing: single-line mode never windows', () => {
    const { service } = createMultilineBrailleService(3, 1);

    // 2 rows of 5 cols, displaySize=3. In single-line mode, newline wrapping applies.
    const state = createLineTraceState(
      [[1, 2, 3, 4, 5], [10, 20, 30, 40, 50]],
      0,
      0,
    );

    let emitted = '';
    const disposable = service.onChange((event) => {
      emitted = event.value;
    });

    service.toggle(state);

    // Single-line mode preserves newline wrapping behavior.
    expect(emitted.includes('\n')).toBe(true);

    disposable.dispose();
    service.dispose();
  });

  test('multiline mode: settings change for brailleDisplayLines re-encodes and flips mode', () => {
    // Start in single-line mode (displayLines=1), switch to multiline (displayLines=2),
    // and verify the cache is invalidated and the output re-encodes without newlines.
    let currentDisplayLines = 1;
    let onChangeListener:
      | ((event: SettingsChangeEventMock) => void)
      | null = null;

    const state = createLineTraceState([[1, 2, 3, 4, 5], [10, 20, 30]], 0, 0);

    const context = {
      moveToIndex: jest.fn<(row: number, col: number) => void>(),
      get state(): TraceState {
        return state;
      },
    } as unknown as Context;
    const notification = {
      notify: jest.fn<(message: string) => void>(),
    } as unknown as NotificationService;
    const display = { toggleFocus: jest.fn() } as unknown as DisplayService;

    const settings = {
      get: <T>(path: string): T => {
        if (path === 'general.brailleDisplaySize')
          return 10 as T;
        if (path === 'general.brailleDisplayLines')
          return currentDisplayLines as T;
        return undefined as T;
      },
      onChange: (listener: (event: SettingsChangeEventMock) => void) => {
        onChangeListener = listener;
        return {
          dispose: () => {
            onChangeListener = null;
          },
        };
      },
    } as unknown as SettingsService;

    const service = new BrailleService(context, notification, display, settings);

    const emissions: Array<{ value: string; displayLines: number }> = [];
    const disposable = service.onChange((event) => {
      emissions.push({ value: event.value, displayLines: event.displayLines });
    });

    service.toggle(state);

    // Before the setting change: single-line mode → newlines present, displayLines=1.
    expect(emissions.length).toBeGreaterThan(0);
    const before = emissions[emissions.length - 1];
    expect(before.value.includes('\n')).toBe(true);
    expect(before.displayLines).toBe(1);

    // Flip the setting and fire the change event.
    currentDisplayLines = 2;
    expect(onChangeListener).not.toBeNull();
    onChangeListener!({
      affectsSetting: (path: string): boolean =>
        path === 'general.brailleDisplayLines',
      get: <T>(path: string): T => {
        if (path === 'general.brailleDisplayLines')
          return currentDisplayLines as T;
        return 10 as T;
      },
    });

    // After the setting change: the service must re-encode and re-emit in
    // multiline mode (no newlines) with the new displayLines value.
    const after = emissions[emissions.length - 1];
    expect(after).not.toBe(before);
    expect(after.value.includes('\n')).toBe(false);
    expect(after.displayLines).toBe(2);
    // Each row padded to displaySize=10 → 2 rows → total length 20.
    expect(after.value.length).toBe(20);

    disposable.dispose();
    service.dispose();
  });

  test('horizontal windowing: cache hit within the same window never emits a stale -1 index', () => {
    // Out-of-window columns are marked with -1 in cellToIndex; the service
    // guarantees the cursor is in-window by recomputing targetOffset before
    // any emit and including it in the cache key. This test pins that
    // invariant by moving the cursor across every in-window column while the
    // cache is warm — if the service ever leaked an out-of-window -1, the
    // assertion below would catch it.
    const { service } = createMultilineBrailleService(3, 2);

    // 2 rows × 6 cols, displaySize=3 → windows [0,3) and [3,6).
    const values = [[1, 2, 3, 4, 5, 6], [10, 20, 30, 40, 50, 60]];

    const indices: number[] = [];
    const disposable = service.onChange(event => indices.push(event.index));

    // Enable at (0, 0): fresh encode with window [0,3).
    service.toggle(createLineTraceState(values, 0, 0));
    // Same-window moves (0,1) and (0,2): must be cache hits, never -1.
    service.update(createLineTraceState(values, 0, 1));
    service.update(createLineTraceState(values, 0, 2));

    expect(indices.length).toBeGreaterThanOrEqual(3);
    for (const index of indices) {
      expect(index).toBeGreaterThanOrEqual(0);
    }

    disposable.dispose();
    service.dispose();
  });

  test('re-encodes when data changes even though the layer id is unchanged', () => {
    // Regression: the encode cache was keyed only by layer id, which live
    // setData/appendData preserves across model rebuilds. A same-id state that
    // carries a fresh values array (new data) must invalidate the cache so the
    // braille output reflects the new data rather than a stale encoding.
    const { service } = createBrailleService(10);

    // Both states share the same generated id ("line-braille-3-0-0") but expose
    // different values arrays with clearly different braille encodings.
    const ascending = createLineTraceState([[1, 2, 3]], 0, 0);
    const descending = createLineTraceState([[3, 2, 1]], 0, 0);
    expect(ascending.empty).toBe(false);
    expect(descending.empty).toBe(false);
    if (ascending.empty || descending.empty) {
      throw new Error('expected non-empty trace states');
    }
    // Sanity-check the shared cache key (layer id) so the test truly exercises
    // the values-based invalidation rather than an id mismatch.
    expect(descending.braille.empty).toBe(false);
    expect(ascending.braille.empty).toBe(false);
    if (ascending.braille.empty || descending.braille.empty) {
      throw new Error('expected non-empty braille states');
    }
    expect(descending.braille.id).toBe(ascending.braille.id);

    const emissions: string[] = [];
    const disposable = service.onChange((event) => {
      emissions.push(event.value);
    });

    service.toggle(ascending);
    const beforeChange = emissions[emissions.length - 1];

    // Simulate a live data swap: same id, new values array reference/content.
    service.update(descending);
    const afterChange = emissions[emissions.length - 1];

    expect(emissions.length).toBeGreaterThanOrEqual(2);
    expect(afterChange).not.toEqual(beforeChange);

    disposable.dispose();
    service.dispose();
  });

  test('multiline mode: bar chart renders with space-padded rows (no newlines)', () => {
    // The bar encoder shares encodeWithWrapping with line/heatmap, but no
    // existing test exercises the BarBrailleEncoder path end-to-end in
    // multiline mode. This pins that the shared wrapping behavior holds.
    const { service } = createMultilineBrailleService(10, 2);

    // 2 rows of 5 items each, displaySize=10, displayLines=2.
    const state = createBarTraceState([[1, 2, 3, 4, 5], [10, 20, 30, 40, 50]], 0, 0);

    let emitted = '';
    let emittedDisplayLines = -1;
    const disposable = service.onChange((event) => {
      emitted = event.value;
      emittedDisplayLines = event.displayLines;
    });

    service.toggle(state);

    // Multiline: no newlines, each row padded to displaySize boundary.
    expect(emitted.includes('\n')).toBe(false);
    // 2 rows × 10 chars = 20 total (each row: 5 data + 5 padding).
    expect(emitted.length).toBe(20);
    expect(emittedDisplayLines).toBe(2);

    disposable.dispose();
    service.dispose();
  });

  test('multiline mode: single-row trace reverses to a no-op', () => {
    // Single-row data should be unaffected by row reversal. Output width and
    // the cursor index should match what single-line mode would produce for
    // the same data (within the shared displaySize/padding rules).
    const { service, contextMoveToIndex } = createMultilineBrailleService(10, 3);

    // Single row of 4 values; displaySize=10 pads to 10 characters.
    const state = createLineTraceState([[1, 2, 3, 4]], 0, 2);

    let emitted = '';
    let emittedIndex = -1;
    const disposable = service.onChange((event) => {
      emitted = event.value;
      emittedIndex = event.index;
    });

    service.toggle(state);

    expect(emitted.includes('\n')).toBe(false);
    expect(emitted.length).toBe(10); // 4 data + 6 padding, single row.
    expect(emittedIndex).toBe(2); // Cursor at col 2 → index 2 in row 0.

    // Navigation within the single row: clicking padding maps to last data col.
    service.moveToIndex(5);
    expect(contextMoveToIndex).toHaveBeenCalledWith(0, 3);

    disposable.dispose();
    service.dispose();
  });

  describe('multiline mode: a trace that draws row 0 at the top', () => {
    const box = {
      lowerOutliers: [] as number[],
      min: 10,
      q1: 25,
      q2: 50,
      q3: 75,
      max: 90,
      upperOutliers: [] as number[],
    };
    const states: Array<[string, () => TraceState]> = [
      ['bar', () => createBarTraceState([[1, 2, 3], [10, 20, 30]], 0, 0)],
      ['line', () => createLineTraceState([[1, 2, 3], [10, 20, 30]], 0, 0)],
      ['heatmap', () => createHeatmapTraceState([[1, 2, 3], [10, 20, 30]], 0, 0)],
      ['box', () => createBoxTraceState([box, box], 0, 100, 0, 3)],
    ];

    /**
     * The display line the caret is on, from the top.
     * @param state - The state to show
     * @returns The line, counted from 0
     */
    function caretLine(state: TraceState): number {
      const { service } = createMultilineBrailleService(32, 2);
      let index = -1;
      const disposable = service.onChange((event) => {
        index = event.index;
      });
      service.toggle(state);
      disposable.dispose();
      service.dispose();
      return Math.floor(index / 32);
    }

    test.each(states)('%s: keeps row 0 on the top line', (_name, create) => {
      const state = create();
      if (state.empty || state.braille.empty) {
        throw new Error('expected a populated braille state');
      }

      const line = caretLine({ ...state, braille: { ...state.braille, rowsTopFirst: true } });

      expect(line).toBe(0);
    });

    test.each(states)('%s: without it, keeps row 0 on the bottom line', (_name, create) => {
      expect(caretLine(create())).toBe(1);
    });
  });

  test('horizontal windowing: colOffset resets to 0 when brailleDisplayLines changes', () => {
    // Before the settings change, place the cursor in a non-zero window.
    // After changing the setting (with the cursor moved back to col=0 in
    // context state), the next encode should use window [0, displaySize),
    // proving the service did not reuse the prior non-zero offset.
    let currentDisplayLines = 2;
    let onChangeListener: ((event: SettingsChangeEventMock) => void) | null = null;

    const wideValues = [
      [1, 2, 3, 4, 5, 6, 7, 8, 9],
      [10, 20, 30, 40, 50, 60, 70, 80, 90],
    ];
    // Start with cursor at col=5: window [3,6) with displaySize=3.
    let currentState = createLineTraceState(wideValues, 0, 5);

    const context = {
      moveToIndex: jest.fn<(row: number, col: number) => void>(),
      get state(): TraceState {
        return currentState;
      },
    } as unknown as Context;
    const notification = {
      notify: jest.fn<(message: string) => void>(),
    } as unknown as NotificationService;
    const display = { toggleFocus: jest.fn() } as unknown as DisplayService;

    const settings = {
      get: <T>(path: string): T => {
        if (path === 'general.brailleDisplaySize')
          return 3 as T;
        if (path === 'general.brailleDisplayLines')
          return currentDisplayLines as T;
        return undefined as T;
      },
      onChange: (listener: (event: SettingsChangeEventMock) => void) => {
        onChangeListener = listener;
        return {
          dispose: () => {
            onChangeListener = null;
          },
        };
      },
    } as unknown as SettingsService;

    const service = new BrailleService(context, notification, display, settings);

    const indices: number[] = [];
    const disposable = service.onChange(event => indices.push(event.index));

    service.toggle(currentState);
    // Window [3,6); rows reversed so row 0 occupies indices [3..5]; col 5 → index 5.
    expect(indices[indices.length - 1]).toBe(5);

    // Move cursor back to col=0 in context state so the post-change re-encode
    // reads the reset-relevant cursor.
    currentState = createLineTraceState(wideValues, 0, 0);

    // Flip displayLines; service should invalidate cache, reset colOffset to 0,
    // then re-encode from the current context state.
    currentDisplayLines = 3;
    expect(onChangeListener).not.toBeNull();
    onChangeListener!({
      affectsSetting: (path: string): boolean =>
        path === 'general.brailleDisplayLines',
      get: <T>(path: string): T => {
        if (path === 'general.brailleDisplayLines')
          return currentDisplayLines as T;
        return 3 as T;
      },
    });

    // If colOffset reset correctly, window is [0,3); row 0 occupies [3..5];
    // col 0 → index 3. If offset leaked, index would not be 3.
    expect(indices[indices.length - 1]).toBe(3);

    disposable.dispose();
    service.dispose();
  });
});

describe('normalizeDisplayLines boundaries', () => {
  test('undefined falls back to default 1', () => {
    expect(normalizeDisplayLines(undefined)).toBe(1);
  });

  test('NaN falls back to default 1', () => {
    expect(normalizeDisplayLines(Number.NaN)).toBe(1);
  });

  test('Infinity falls back to default 1', () => {
    expect(normalizeDisplayLines(Number.POSITIVE_INFINITY)).toBe(1);
  });

  test('0 clamps up to min 1', () => {
    expect(normalizeDisplayLines(0)).toBe(1);
  });

  test('-1 clamps up to min 1', () => {
    expect(normalizeDisplayLines(-1)).toBe(1);
  });

  test('0.9 floors to 0 then clamps up to 1', () => {
    expect(normalizeDisplayLines(0.9)).toBe(1);
  });

  test('1 passes through', () => {
    expect(normalizeDisplayLines(1)).toBe(1);
  });

  test('20 (max) passes through', () => {
    expect(normalizeDisplayLines(20)).toBe(20);
  });

  test('21 clamps down to max 20', () => {
    expect(normalizeDisplayLines(21)).toBe(20);
  });
});

describe('a radar\'s series read last first, so Up moves the caret up a line', () => {
  // Up is the next series on a radar and a polar area, as it is the next row
  // on a grid. Written series 0 first, the on-screen field put Alice on the
  // top line and Bob below her, so Up to Bob moved the caret down a line and
  // Down from Alice was refused with the caret on the top line; a multiline
  // display already wrote the series last first.

  /**
   * A radar over Mermaid's example's first four subjects.
   * @param type - Radar or polar area
   * @returns The trace, on Alice's first spoke
   */
  function grades(type: TraceType = TraceType.RADAR): RadarTrace {
    const subjects = ['Math', 'Science', 'English', 'History'];
    const trace = new RadarTrace({
      id: 'grades',
      type,
      axes: { x: { label: 'Axis' }, y: { label: 'Value' } },
      data: [
        subjects.map((x, at) => ({ x, y: [85, 90, 80, 70][at], z: 'Alice' })),
        subjects.map((x, at) => ({ x, y: [70, 75, 85, 80][at], z: 'Bob' })),
      ],
    });
    trace.moveToIndex(0, 2);
    return trace;
  }

  /**
   * The braille a display of some lines shows for a state, as its lines.
   * @param state - The trace state to show
   * @param lines - How many lines the display has
   * @returns The value's lines, trailing blanks dropped
   */
  function linesOf(state: TraceState, lines: number): string[] {
    const { service } = createMultilineBrailleService(8, lines);
    let value = '';
    service.onChange((event) => {
      value = event.value;
    });
    service.toggle(state);
    service.dispose();
    return lines === 1
      ? value.split('\n').filter(line => line !== '').map(line => line.trimEnd())
      : (value.match(/.{8}/gu) ?? []).map(line => line.trimEnd()).filter(line => line !== '');
  }

  test('the last series is on the top line, and Up moves the caret up to it', () => {
    const trace = grades();
    const { service, contextMoveToIndex } = createBrailleService(32);
    let last = { value: '', index: -1 };
    service.onChange((event) => {
      last = { value: event.value, index: event.index };
    });
    service.toggle(trace.state);
    const lines = last.value.split('\n');
    const onAlice = last.index;

    trace.moveOnce('UPWARD');
    service.update(trace.state);
    const onBob = last.index;
    service.moveToIndex(0);

    expect(trace.row).toBe(1);
    expect(lines[0]).toHaveLength(4);
    expect(onBob).toBeLessThan(lines[0].length);
    expect(onAlice).toBeGreaterThan(lines[0].length);
    expect(contextMoveToIndex).toHaveBeenLastCalledWith(1, 0);
    service.dispose();
    trace.dispose();
  });

  test('single-line and multiline displays list the series in the same order', () => {
    for (const type of [TraceType.RADAR, TraceType.POLAR_AREA]) {
      const trace = grades(type);

      expect(linesOf(trace.state, 1)).toEqual(linesOf(trace.state, 3));
      trace.dispose();
    }
  });
});

describe('a stacked area\'s bands read top band first, so Up moves the caret up a line', () => {
  // Up is the band stacked on top, the next series, as on a radar. Written
  // series 0 first, the on-screen field put the bottom band on its top line,
  // so Up moved the caret down a line; a multiline display already wrote the
  // bands top first.

  /**
   * Two revenue bands, Subscriptions at the bottom of the stack.
   * @param type - Stacked or 100% stacked area
   * @returns The trace, on the bottom band's first point
   */
  function revenue(type: TraceType = TraceType.STACKED_AREA): AreaTrace {
    const years = ['2019', '2020', '2021', '2022'];
    const trace = new AreaTrace({
      id: 'revenue',
      type,
      axes: { x: { label: 'Year' }, y: { label: 'Revenue' } },
      data: [
        years.map((x, at) => ({ x, y: [10, 20, 30, 45][at], z: 'Subscriptions' })),
        years.map((x, at) => ({ x, y: [5, 20, 70, 25][at], z: 'Services' })),
      ],
    });
    trace.moveToIndex(0, 0);
    return trace;
  }

  /**
   * The braille a display of some lines shows for a state, as its lines.
   * @param state - The trace state to show
   * @param lines - How many lines the display has
   * @returns The value's lines, trailing blanks dropped
   */
  function linesOf(state: TraceState, lines: number): string[] {
    const { service } = createMultilineBrailleService(8, lines);
    let value = '';
    service.onChange((event) => {
      value = event.value;
    });
    service.toggle(state);
    service.dispose();
    return lines === 1
      ? value.split('\n').filter(line => line !== '').map(line => line.trimEnd())
      : (value.match(/.{8}/gu) ?? []).map(line => line.trimEnd()).filter(line => line !== '');
  }

  test('the top band is on the top line, and Up moves the caret up to it', () => {
    const trace = revenue();
    const { service } = createBrailleService(32);
    let last = { value: '', index: -1 };
    service.onChange((event) => {
      last = { value: event.value, index: event.index };
    });
    service.toggle(trace.state);
    const firstLine = last.value.split('\n')[0];
    const onBottomBand = last.index;

    trace.moveOnce('UPWARD');
    service.update(trace.state);
    const onTopBand = last.index;

    expect(trace.row).toBe(1);
    expect(firstLine).toHaveLength(4);
    expect(onTopBand).toBeLessThan(firstLine.length);
    expect(onBottomBand).toBeGreaterThan(firstLine.length);
    service.dispose();
    trace.dispose();
  });

  test('the caret lands on the point under the cursor past a gap and a late start', () => {
    // Services has no reading in 2020 and Licences starts in 2021, so the
    // three lines differ in length and one cell stands for a gap.
    const years = ['2019', '2020', '2021', '2022'];
    const trace = new AreaTrace({
      id: 'revenue',
      type: TraceType.STACKED_AREA,
      axes: { x: { label: 'Year' }, y: { label: 'Revenue' } },
      data: [
        years.map((x, at) => ({ x, y: [10, 20, 30, 45][at], z: 'Subscriptions' })),
        years.map((x, at) => ({ x, y: [5, null, 70, 25][at], z: 'Services' })),
        [{ x: '2021', y: 3, z: 'Licences' }, { x: '2022', y: 4, z: 'Licences' }],
      ],
    });
    trace.moveToIndex(0, 1);
    const { service } = createBrailleService(32);
    let last = { value: '', index: -1 };
    service.onChange((event) => {
      last = { value: event.value, index: event.index };
    });
    const caretAfter = (move: () => void): number => {
      move();
      service.update(trace.state);
      return last.index;
    };

    service.toggle(trace.state);
    const [licences, services] = last.value.split('\n');
    const onSubscriptions2020 = last.index;
    const onGap = caretAfter(() => trace.moveOnce('UPWARD'));
    const pastTop = trace.moveOnce('UPWARD');
    const onServices2021 = caretAfter(() => trace.moveOnce('FORWARD'));
    const onLicences2021 = caretAfter(() => trace.moveOnce('UPWARD'));

    // Licences, then Services, then Subscriptions, a newline after each.
    expect([licences.length, services.length]).toEqual([2, 4]);
    expect(onSubscriptions2020).toBe(2 + 1 + 4 + 1 + 1);
    expect(onGap).toBe(2 + 1 + 1);
    expect(pastTop).toBe(false);
    expect(onServices2021).toBe(2 + 1 + 2);
    expect(onLicences2021).toBe(0);
    service.dispose();
    trace.dispose();
  });

  test('single-line and multiline displays list the bands in the same order', () => {
    for (const type of [TraceType.STACKED_AREA, TraceType.NORMALIZED_AREA]) {
      const trace = revenue(type);

      expect(linesOf(trace.state, 1)).toEqual(linesOf(trace.state, 3));
      trace.dispose();
    }
  });
});

describe('a bottom-up grid reads top row first, as the chart draws it', () => {
  // A heatmap's, hexbin's or scatter grid's row 0 is the lowest band, and UP
  // is row + 1. Written row 0 first in single-line mode, the on-screen field
  // read the chart upside down and UP moved the caret down a line; multiline
  // mode already wrote the top row first.

  /**
   * What braille shows for a state, and where its caret is.
   * @param state - The trace state to show
   * @returns The service, its last value and index, and the cursor moves it asked for
   */
  function shown(state: TraceState): {
    service: BrailleService;
    contextMoveToIndex: ReturnType<typeof jest.fn>;
    last: () => { value: string; index: number };
  } {
    const { service, contextMoveToIndex } = createBrailleService(32);
    let last = { value: '', index: -1 };
    service.onChange((event) => {
      last = { value: event.value, index: event.index };
    });
    service.toggle(state);
    return { service, contextMoveToIndex, last: () => last };
  }

  test('the first line is the top row, and UP moves the caret up a line', () => {
    // Row 0 low, row 2 high.
    const values = [[1, 1], [5, 5], [9, 9]];
    const { service, contextMoveToIndex, last } = shown(createHeatmapTraceState(values, 0, 0));

    const lines = last().value.split('\n');
    const bottom = last().index;
    service.update(createHeatmapTraceState(values, 1, 0));
    const above = last().index;
    service.moveToIndex(0);

    expect(lines[0]).toBe('⠉⠉');
    expect(lines[2]).toBe('⠤⠤');
    expect(above).toBeLessThan(bottom);
    expect(contextMoveToIndex).toHaveBeenLastCalledWith(2, 0);
    service.dispose();
  });

  test('single-line and multiline modes put a grid\'s rows in the same order', () => {
    const values = [[1, 0], [0, 9], [5, 5]];
    const read = (lines: number): string[] => {
      const { service } = createMultilineBrailleService(4, lines);
      let value = '';
      service.onChange((event) => {
        value = event.value;
      });
      service.toggle(createHeatmapTraceState(values, 0, 0));
      service.dispose();
      return lines === 1
        ? value.split('\n').filter(line => line !== '').map(line => line.trimEnd())
        : (value.match(/.{4}/gu) ?? []).map(line => line.trimEnd());
    };

    expect(read(1)).toEqual(read(3));
  });

  test('a scatter plot\'s grid shows its highest band first', () => {
    // Points at (1, 1) and (1.5, 1.5) in the low left cell, (3, 3) in the
    // high right one, on a 0..4 grid in steps of 2.
    const trace = new ScatterTrace({
      id: 'grid',
      type: TraceType.SCATTER,
      axes: {
        x: { label: 'X', min: 0, max: 4, tickStep: 2 },
        y: { label: 'Y', min: 0, max: 4, tickStep: 2 },
      },
      data: [{ x: 1, y: 1 }, { x: 1.5, y: 1.5 }, { x: 3, y: 3 }],
    });
    trace.setGridMode(true);
    trace.moveOnce('FORWARD');

    const { service, last } = shown(trace.state);

    expect(last().value).toBe(' ⠒\n⠉ \n');
    service.dispose();
    trace.dispose();
  });

  test('a line chart, whose rows are series rather than bands, keeps row 0 first', () => {
    // Not a grid: a line chart's rows are its series, not bands drawn top to
    // bottom, so its single-line order is unchanged.
    const { service, last } = shown(createLineTraceState([[1, 2, 3], [3]], 0, 0));

    const lines = last().value.split('\n');

    expect([...lines[0]]).toHaveLength(3);
    expect([...lines[1]]).toHaveLength(1);
    expect(last().index).toBe(0);
    service.dispose();
  });
});

describe('a network\'s groups read last first, so Up moves the caret up a line', () => {
  // Up is the next connected group on a network, as it is the next row on
  // every grid MAIDR reads. Written group 1 first, the on-screen field put it
  // on the top line, and Up to group 2 moved the caret down a line; a
  // multiline display already wrote the groups last first.

  /**
   * Ana, Ben, Chloe and Dev in one group, with Chloe the most connected, and
   * Eli and Fay in another: the Graphviz network example.
   * @returns The trace, entered on Chloe
   */
  function team(): NetworkTrace {
    const trace = new NetworkTrace({
      id: 'team',
      type: TraceType.NETWORK,
      axes: { x: { label: 'Person' }, y: { label: 'Links' } },
      data: [
        { source: 'Ana', target: 'Chloe' },
        { source: 'Ben', target: 'Chloe' },
        { source: 'Chloe', target: 'Dev' },
        { source: 'Ana', target: 'Ben' },
        { source: 'Eli', target: 'Fay' },
      ],
    });
    trace.moveOnce('FORWARD');
    return trace;
  }

  /**
   * What braille shows for a state on a display of some lines.
   * @param state - The trace state to show
   * @param lines - How many lines the display has
   * @returns The service, its last value and index, and the cursor moves it asked for
   */
  function shown(state: TraceState, lines: number = 1): {
    service: BrailleService;
    contextMoveToIndex: ReturnType<typeof jest.fn>;
    last: () => { value: string; index: number };
  } {
    const { service, contextMoveToIndex } = createMultilineBrailleService(8, lines);
    let last = { value: '', index: -1 };
    service.onChange((event) => {
      last = { value: event.value, index: event.index };
    });
    service.toggle(state);
    return { service, contextMoveToIndex, last: () => last };
  }

  test('the second group is the first line, and Up moves the caret up to it', () => {
    const trace = team();
    const { service, contextMoveToIndex, last } = shown(trace.state);

    const value = last().value;
    const first = last().index;
    trace.moveOnce('UPWARD');
    service.update(trace.state);
    const up = last().index;
    service.moveToIndex(0);

    // Chloe 3, Ana 2, Ben 2, Dev 1; Eli 1, Fay 1.
    expect(value).toBe('⣀⣀\n⠉⠤⠤⣀\n');
    expect(value[first]).toBe('⠉');
    expect(up).toBeLessThan(first);
    expect(value[up]).toBe('⣀');
    expect(contextMoveToIndex).toHaveBeenLastCalledWith(1, 0);
    service.dispose();
    trace.dispose();
  });

  test('single-line and multiline modes put the groups in the same order', () => {
    const read = (lines: number): string[] => {
      const trace = team();
      const { service, last } = shown(trace.state, lines);
      const value = last().value;
      service.dispose();
      trace.dispose();
      return lines === 1
        ? value.split('\n').filter(line => line !== '')
        : (value.match(/.{8}/gu) ?? []).map(line => line.trimEnd());
    };

    expect(read(1)).toEqual(read(2));
  });

  test('a bar chart, whose rows are series, keeps row 0 first on one line', () => {
    // The network shares the bar encoder, and only the network's rows are
    // turned over.
    const { service, last } = shown(createBarTraceState([[1, 2, 3], [3]], 0, 0));

    const lines = last().value.split('\n');

    expect([...lines[0]]).toHaveLength(3);
    expect([...lines[1]]).toHaveLength(1);
    expect(last().index).toBe(0);
    service.dispose();
  });
});

describe('B on a scatter brailled only in grid navigation', () => {
  /**
   * A scatter over a 2 x 2 grid, its axes declaring one or none.
   * @param withGrid - Whether the axes declare a range and a step
   * @returns The trace, on its first point
   */
  function scatter(withGrid: boolean): ScatterTrace {
    const trace = new ScatterTrace({
      id: 'scatter-braille-where',
      type: TraceType.SCATTER,
      axes: withGrid
        ? { x: { label: 'X', min: 0, max: 4, tickStep: 2 }, y: { label: 'Y', min: 0, max: 4, tickStep: 2 } }
        : { x: { label: 'X' }, y: { label: 'Y' } },
      // Points at one x have no range to cut a grid from.
      data: [{ x: 1, y: 1 }, { x: withGrid ? 3 : 1, y: 3 }],
    });
    trace.moveOnce('FORWARD');
    return trace;
  }

  /**
   * Presses B on a trace's state.
   * @param trace - The trace the reader is on
   * @returns What the reader was told
   */
  function pressB(trace: ScatterTrace): string[] {
    const notify = jest.fn<(message: string) => void>();
    const service = new BrailleService(
      { moveToIndex: jest.fn() } as unknown as Context,
      { notify } as unknown as NotificationService,
      { toggleFocus: jest.fn() } as unknown as DisplayService,
      createStaticSettingsMock(32),
    );
    service.toggle(trace.state);
    service.dispose();
    return notify.mock.calls.map(([message]) => message);
  }

  test('says braille is shown in grid navigation, and how to reach it', () => {
    const trace = scatter(true);

    const told = pressB(trace);

    expect(told).toEqual([
      `Braille for this chart is shown in grid navigation. Press ${Platform.altSpoken} Shift Up until grid navigation is announced, then press B.`,
    ]);
    trace.dispose();
  });

  test('still says braille is not supported where there is no grid', () => {
    const trace = scatter(false);

    const told = pressB(trace);

    expect(told).toEqual(['Braille is not supported for plot type: point']);
    trace.dispose();
  });
});
