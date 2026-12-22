import type { Figure, Trace } from '@model/plot';
import type { TextMode } from '@service/text';
import type { Disposable } from '@type/disposable';
import type { Keys } from '@type/event';
import type {
  BarPoint,
  BoxPoint,
  CandlestickPoint,
  HistogramPoint,
  LinePoint,
  Maidr,
  MaidrLayer,
  NavigationTarget,
  PiePoint,
  ScatterPoint,
  SegmentedPoint,
  SmoothPoint,
  StepPoint,
  ViolinKdePoint,
} from '@type/grammar';
import { BOX_SECTIONS } from '@model/box';
import { candlestickSectionsOf } from '@model/candlestick';
import { ScatterTrace } from '@model/scatter';
import { BoxplotSection } from '@type/boxplotSection';
import { Orientation, TraceType } from '@type/grammar';

/**
 * Trace types whose layer data is a nested array of groups
 * (`LiveDataPoint[][]`) rather than a flat point array. Used so appending
 * works even when the outer array starts empty (no shape to inspect).
 */
export const NESTED_DATA_TYPES: ReadonlySet<TraceType> = new Set([
  TraceType.LINE,
  TraceType.SMOOTH,
  TraceType.STACKED,
  TraceType.DODGED,
  TraceType.NORMALIZED,
  TraceType.STEP,
  // Violin KDE data is ViolinKdePoint[][] (one group per violin) — unlike
  // heatmap, which uses object-shaped data and cannot be appended to.
  TraceType.VIOLIN_KDE,
]);

/**
 * A single data point that can be appended to a live chart layer.
 */
export type LiveDataPoint
  = | BarPoint
    | BoxPoint
    | CandlestickPoint
    | HistogramPoint
    | LinePoint
    | PiePoint
    | ScatterPoint
    | SegmentedPoint
    | SmoothPoint
    | StepPoint
    | ViolinKdePoint;

/**
 * Options identifying the target layer (and group) for an appended data point.
 *
 * Each append rebuilds the chart model from the full data, so per-update
 * cost scales with total chart size. For high-frequency streams, set
 * `Maidr.maxWidth` to bound the data (and the cost) per series.
 */
export interface AppendDataOptions {
  /** Row of the target subplot in the subplot grid. Defaults to 0. */
  subplotRow?: number;
  /** Column of the target subplot in the subplot grid. Defaults to 0. */
  subplotCol?: number;
  /** Id of the target layer. Takes precedence over `layerIndex`. */
  layerId?: string;
  /** Index of the target layer within the subplot. Defaults to 0. */
  layerIndex?: number;
  /** Group (series) index for nested data such as multiline charts. Defaults to 0. */
  groupIndex?: number;
}

/**
 * Location of a newly appended data point, expressed in trace coordinates
 * (`row` = group/series index, `col` = point index within the group).
 */
export interface AppendedPointInfo {
  subplotRow: number;
  subplotCol: number;
  layerIndex: number;
  layerId: string;
  row: number;
  col: number;
  /** Number of points dropped from the front by the `maxWidth` sliding window. */
  trimmed: number;
  /**
   * How far a `maxWidth` trim moves the cursor along the trace's column axis,
   * so a reader keeps the point they were on.
   *
   * `trimmed` wherever columns index the data points in arrival order, which
   * is most traces. Zero where they do not: a horizontal box navigates its
   * sections along the column axis, and a scatter's columns are its sorted
   * unique x values, which a trim does not shift by any fixed amount.
   */
  colShift: number;
  /**
   * How many rows the append inserted before the cursor, so a reader keeps
   * the point they were on.
   *
   * One for a horizontal box or violin box, whose trace reverses its points
   * so the new box is row 0 and every other box moves down a row. Zero everywhere else, where
   * an append only ever adds at the end.
   */
  rowShift: number;
  /**
   * True when the point was merged into a nested group layer (e.g. multiline),
   * where `row` is the series index. For flat layers `row`/`col` are announce
   * coordinates whose meaning depends on the trace type (e.g. candlestick
   * rows are OHLC sections).
   */
  nested: boolean;
}

/**
 * Event delivered to a registered chart instance when its data changes.
 */
export interface LiveDataEvent {
  /** The complete updated Maidr config. */
  maidr: Maidr;
  /** Present for `appendData` updates; identifies the new point. */
  appended?: AppendedPointInfo;
}

type LiveDataListener = (event: LiveDataEvent) => void;

/**
 * Who asked a chart to move, and whether to take the reader there, as
 * {@link LiveNavigator} is told it.
 */
export interface LiveNavigateOptions {
  /**
   * An in-browser agent asked, through the WebMCP tools, rather than the host
   * page. A target kept for the reader's next focus-in remembers which of the
   * two set it, so the reader switching agent access off can drop the
   * agent's and leave the host's. With `null`, only a target an agent kept
   * is withdrawn.
   */
  byAgent?: boolean;
  /**
   * The reader asked to be taken there: a reader who is not in the chart is
   * moved into it. The target is kept exactly as without this, then the chart
   * moves keyboard focus to its own focusable element and enters at once --
   * the focus-in a Tab to it makes, run without waiting a tick -- which
   * applies the target and announces it as it would for that Tab. So
   * {@link LiveDataManager.inspect}, asked right after, says whether the
   * reader arrived. Focus is never taken from a dialog in the chart's own
   * document -- a MAIDR dialog, in this chart or another, or one of the
   * page's own -- nor moved from elsewhere in the chart; a page that frames
   * the chart keeps its dialogs in another document, which the chart cannot
   * see, so that page must not ask while one is open. A page of its own
   * that does not have the browser's focus is left as it is: no page can
   * take that focus from the browser's own panels, and moving the page's
   * focus there would only drop the reader into the chart behind their
   * back. In a frame, focus is asked for regardless, since that is how a
   * frame receives it -- where the browser allows: WebKit does not without
   * the reader's own click or key -- and a frame that still does not have
   * it puts its own focus back. Either way, if the page does not have the
   * browser's focus, nothing is entered and the target stays kept for the
   * reader's next entry. Ignored with `null`, and for a reader already in
   * the chart.
   */
  focus?: boolean;
}

/**
 * Moves a mounted chart's cursor to a position the host, or an agent, chose.
 *
 * Registered by the chart alongside its data listener. `null` withdraws a
 * target the chart is still holding for its next focus-in (see
 * {@link LiveDataManager.navigateTo}); with `byAgent`, only one an agent set.
 * Returns whether the chart accepted the target -- moved to it now, or kept
 * it for when the reader arrives.
 */
export type LiveNavigator = (target: NavigationTarget | null, options?: LiveNavigateOptions) => boolean;

/**
 * Where the reader is in a mounted chart, as {@link LiveReaderProbe} reports it.
 */
export interface LiveReaderState {
  /** The chart has the reader's focus, and the page has the browser's. */
  inChart: boolean;
  /** What their screen reader last spoke for their position, or `null`. */
  position: string | null;
  /**
   * A MAIDR dialog or text field (chat, settings, help, braille, review, ...)
   * holds their focus, so a move now would not be one they could make from
   * the keyboard. Absent reads as `false`.
   */
  blocked?: boolean;
}

/**
 * Reports, without changing anything, whether the reader is inside a mounted
 * chart and what their screen reader last spoke for their position.
 *
 * Registered by the chart alongside its navigator, and read at call time, so
 * it answers for the moment it is asked rather than for when the chart
 * mounted. `position` is `null` when the reader is outside the chart, or
 * inside it but not yet on a data point.
 */
export interface LiveReaderProbe {
  (): LiveReaderState;
}

/**
 * The modes a reader has in a chart: what the command palette's toggles and
 * autoplay keys change.
 */
export interface LiveReaderModes {
  /** How much the text and screen-reader output says. */
  text: TextMode;
  /** Whether sonification is on. */
  sound: boolean;
  /** Whether the braille field is open. */
  braille: boolean;
  /** Whether high contrast colours are on (a saved setting). */
  highContrast: boolean;
  /** Whether newly appended points of a live chart are announced. */
  monitor: boolean;
  /** Whether autoplay is moving the cursor. */
  autoplay: boolean;
  /**
   * The rotor mode the arrow keys move in: `data` for ordinary navigation,
   * else `lower`, `higher`, `grid`, `point`, `intersection` or `filter:<unit>`.
   */
  navigationMode: string;
}

/**
 * What became of a command a caller asked a chart to run, as
 * {@link LiveCommandChannel.run} reports it.
 *
 * - `now`: run at once, through the chart's own command executor, as the
 *   reader's key for it runs there.
 * - `unavailable`: the reader is in the chart, but the scope they are in has
 *   no key for the command -- the multi-panel lobby has no autoplay, say -- or
 *   the key would silently do nothing there.
 * - `blocked`: a MAIDR dialog, text field or label chord is open in the
 *   chart, whether or not the page has the browser's focus. Nothing ran, and
 *   nothing was kept.
 * - `queued`: the reader is in the chart, but their entry is still running
 *   the commands kept for them -- or has just started to, for a reader
 *   {@link LiveCommandOptions.focus} brought in. The command runs in turn,
 *   after any target kept for them and any command before it, half a second
 *   after the announcement before it.
 * - `held`: as `queued`, but a target kept for the reader still waits --
 *   their braille field, reopened on their return, holds it -- and the
 *   command waits behind it, until they close braille. A toggle of braille
 *   never waits so: it runs first, since it is what closes braille.
 * - `kept`: the reader is not in the chart. The command runs the next time
 *   they enter it, after any target kept for them and any command kept
 *   before it.
 * - `full`: as many commands as the chart keeps are already waiting.
 */
export type LiveCommandOutcome = 'now' | 'unavailable' | 'blocked' | 'queued' | 'held' | 'kept' | 'full';

/**
 * How a caller asks a chart to run a command, as {@link LiveCommandChannel.run}
 * is told it.
 */
export interface LiveCommandOptions {
  /**
   * The reader asked for it to happen now: a reader who is not in the chart
   * is moved into it. The command is kept exactly as without this, then the
   * chart takes keyboard focus and enters at once, as
   * {@link LiveNavigateOptions.focus} describes, and the entry runs it as it
   * runs kept commands for a reader who Tabs in. As there, a page that does
   * not have the browser's focus enters nothing, and the command stays kept.
   */
  focus?: boolean;
}

/**
 * The command side of a mounted chart, as {@link LiveCommandChannel.state}
 * reports it.
 */
export interface LiveCommandState {
  /** The reader's modes, or `null` when the chart cannot say. */
  modes: LiveReaderModes | null;
  /** A command run now would be refused as `blocked`. */
  blocked: boolean;
  /** Commands kept for the reader's next focus-in. */
  pending: number;
}

/**
 * Runs the reader's own commands on a mounted chart for a caller acting on
 * its own schedule, such as an in-browser agent.
 *
 * Registered by the chart alongside its navigator and probe, and read at call
 * time.
 */
export interface LiveCommandChannel {
  /**
   * Runs a command now, or keeps it for the reader's next focus-in -- or, for
   * a reader whose entry is still running kept commands, for its turn.
   */
  run: (command: Keys, options?: LiveCommandOptions) => LiveCommandOutcome;
  /** Reports the reader's modes and the commands waiting, changing nothing. */
  state: () => LiveCommandState;
  /** Drops every command kept for the reader, running none of them. */
  clear: () => void;
}

/**
 * What a chart registers besides its data listener, each optional: a chart
 * that leaves one out cannot be reached that way from outside.
 */
export interface LiveChartChannels {
  /** Moves the chart's cursor for {@link LiveDataManager.navigateTo}. */
  navigator?: LiveNavigator | null;
  /** Reports where the reader is for {@link LiveDataManager.inspect}. */
  probe?: LiveReaderProbe | null;
  /** Runs the reader's commands for {@link LiveDataManager.runCommand}. */
  commands?: LiveCommandChannel | null;
}

/**
 * Result of merging an appended point into a Maidr config.
 */
export interface AppendResult {
  maidr: Maidr;
  appended: AppendedPointInfo;
}

/**
 * Creates a deep copy of a Maidr config that is safe to hand to the model
 * layer (which takes ownership of, and may mutate, the data arrays).
 *
 * `structuredClone` cannot clone functions, so the optional `onNavigate`
 * callback is peeled off, the serializable payload is cloned, and the
 * callback is re-attached.
 *
 * @param maidr - The Maidr config to clone
 * @returns A deep copy sharing only the `onNavigate` function reference
 */
export function cloneMaidrData(maidr: Maidr): Maidr {
  const { onNavigate, ...serializable } = maidr;
  const clone: Maidr = structuredClone(serializable);
  if (onNavigate) {
    clone.onNavigate = onNavigate;
  }
  return clone;
}

/**
 * Trims an array to the sliding window size, dropping the oldest entries.
 *
 * @param points - The points array (newest entry last)
 * @param maxWidth - Maximum number of points to keep; ignored when unset or non-positive
 * @returns The (possibly trimmed) array and the number of dropped points
 */
function applySlidingWindow<T>(
  points: T[],
  maxWidth?: number,
): { points: T[]; trimmed: number } {
  if (!maxWidth || maxWidth <= 0 || points.length <= maxWidth) {
    return { points, trimmed: 0 };
  }
  const trimmed = points.length - maxWidth;
  return { points: points.slice(trimmed), trimmed };
}

/**
 * Immutably appends a data point to a layer of a Maidr config.
 *
 * Supports flat point arrays (bar, histogram, scatter, candlestick, box) and
 * nested group arrays (line, smooth, segmented, violin) via `groupIndex`.
 * For nested layers, a `groupIndex` equal to the current group count creates
 * a new group, which also makes appending into an initially empty layer
 * (`data: []`) work. Heatmap layers (object data) are not supported.
 *
 * The returned config shares all untouched structures with the input; the
 * input is never mutated.
 *
 * @param maidr - The current Maidr config
 * @param point - The data point to append
 * @param options - Target subplot/layer/group; all default to the first
 * @returns The updated config and appended-point info, or `null` when the
 *          target cannot be resolved or the layer shape is unsupported
 */
export function appendPointToMaidr(
  maidr: Maidr,
  point: LiveDataPoint,
  options: AppendDataOptions = {},
): AppendResult | null {
  const subplotRow = options.subplotRow ?? 0;
  const subplotCol = options.subplotCol ?? 0;
  const subplot = maidr.subplots[subplotRow]?.[subplotCol];
  if (!subplot) {
    console.warn(`[maidr] appendData: no subplot at (${subplotRow}, ${subplotCol})`);
    return null;
  }

  const layerIndex = options.layerId !== undefined
    ? subplot.layers.findIndex(layer => layer.id === options.layerId)
    : options.layerIndex ?? 0;
  const layer = subplot.layers[layerIndex];
  if (!layer) {
    console.warn(`[maidr] appendData: no layer for ${options.layerId ?? `index ${layerIndex}`}`);
    return null;
  }

  if (!Array.isArray(layer.data)) {
    console.warn(`[maidr] appendData: layer type "${layer.type}" does not support appending`);
    return null;
  }

  let newData: MaidrLayer['data'];
  let row: number;
  let col: number;
  let trimmed: number;
  let colShift: number;
  let rowShift = 0;
  let nested: boolean;

  // Nested layers are detected by trace type so that an initially empty
  // outer array (`data: []`) still gets the correct `LiveDataPoint[][]`
  // shape; the data-shape check covers any remaining cases.
  const isNested = NESTED_DATA_TYPES.has(layer.type) || Array.isArray(layer.data[0]);

  if (isNested) {
    // Nested group data (e.g. multiline): append within the target group.
    // A groupIndex equal to the group count starts a new group.
    const groups = layer.data as LiveDataPoint[][];
    const groupIndex = options.groupIndex ?? 0;
    if (groupIndex < 0 || groupIndex > groups.length) {
      console.warn(
        `[maidr] appendData: no group at index ${groupIndex} (layer has ${groups.length})`,
      );
      return null;
    }
    const isNewGroup = groupIndex === groups.length;
    const targetGroup = isNewGroup ? [] : groups[groupIndex];
    const result = applySlidingWindow([...targetGroup, point], maidr.maxWidth);
    newData = (
      isNewGroup
        ? [...groups, result.points]
        : groups.map((group, i) => (i === groupIndex ? result.points : group))
    ) as MaidrLayer['data'];
    row = groupIndex;
    col = result.points.length - 1;
    trimmed = result.trimmed;
    colShift = result.trimmed;
    nested = true;
  } else {
    // Flat point data (e.g. bar, scatter): traces store these as a single row.
    const points = layer.data as LiveDataPoint[];
    const result = applySlidingWindow([...points, point], maidr.maxWidth);
    newData = result.points as MaidrLayer['data'];
    row = 0;
    col = result.points.length - 1;
    trimmed = result.trimmed;
    colShift = result.trimmed;
    nested = false;

    // Candlestick navigation maps one axis to OHLC sections: target the
    // 'close' section of the new candle for monitor announcements.
    if (layer.type === TraceType.CANDLESTICK) {
      // Resolved against **this chart's** rows rather than against the
      // superset. A chart drawn without an opening price has four rows, not
      // five, so the static index of `close` is past the last row it has and
      // the announcement would target one that does not exist (#1188).
      //
      // Rows index sections and columns index candles in both orientations
      // (see the Candlestick constructor), so the same cell is targeted
      // whichever way the chart is drawn.
      row = candlestickSectionsOf(newData as CandlestickPoint[]).indexOf('close');
    } else if (layer.type === TraceType.BOX) {
      // A box navigates sections along one axis and boxes along the other,
      // and which is which follows the orientation (see `computeBoxValues`).
      // Announce the new box at its median: every section of it is new, and
      // the median is the one reading that stands for the distribution.
      //
      // The flat default — row 0, last column — announces the lower outliers
      // on a vertical chart, which is an empty list and no reading at all,
      // and on a horizontal one whichever section sits at the new box's data
      // index, or nothing once a chart has more boxes than a box has
      // sections.
      const median = BOX_SECTIONS.indexOf(BoxplotSection.Q2);
      if (layer.orientation === Orientation.HORIZONTAL) {
        // Horizontal: [boxes][sections], and the trace reverses the points so
        // the newest box is the first row. The column axis is the sections
        // here, and a trim never moves those, so it takes no shift. The row
        // axis does: every existing box moves down one to make room.
        row = 0;
        col = median;
        colShift = 0;
        rowShift = 1;
      } else {
        // Vertical: [sections][boxes], so the column is still the new box.
        row = median;
      }
    } else if (
      layer.type === TraceType.VIOLIN_BOX
      && layer.orientation === Orientation.HORIZONTAL
    ) {
      // A horizontal violin box reverses its points like a horizontal box
      // (see `ViolinBoxTrace`), so the new violin is row 0 and every other
      // one moves down a row; its columns are its sections, which a trim
      // never moves. Its sections depend on `violinOptions`, so the new
      // violin is announced at its minimum, the one section it always has.
      row = 0;
      col = 0;
      colShift = 0;
      rowShift = 1;
    } else if (layer.type === TraceType.SCATTER) {
      // A scatter's columns are its sorted unique x values, so a trim does
      // not shift them by the number of points it dropped — the dropped
      // point may sort anywhere, and may have shared its column with points
      // that remain. Holding the cursor still is the closest thing to
      // leaving the reader where they were.
      //
      // `col` stays the appended point's index in `data`, which is what
      // `appendedPointPosition` translates into the trace's own coordinates.
      colShift = 0;
    }
  }

  const newMaidr: Maidr = {
    ...maidr,
    subplots: maidr.subplots.map((rowOfSubplots, r) =>
      r !== subplotRow
        ? rowOfSubplots
        : rowOfSubplots.map((sp, c) =>
            c !== subplotCol
              ? sp
              : {
                  ...sp,
                  layers: sp.layers.map((ly, i) =>
                    i !== layerIndex ? ly : { ...ly, data: newData },
                  ),
                },
          )),
  };

  return {
    maidr: newMaidr,
    appended: {
      subplotRow,
      subplotCol,
      layerIndex,
      layerId: layer.id,
      row,
      col,
      trimmed,
      colShift,
      rowShift,
      nested,
    },
  };
}

interface LiveDataInstance {
  data: Maidr;
  listener: LiveDataListener;
  navigator: LiveNavigator | null;
  probe: LiveReaderProbe | null;
  commands: LiveCommandChannel | null;
}

/**
 * Say what is wrong with a payload that is not a figure, or `null` when it is.
 *
 * `setData` replaces a whole chart, so it takes the same shape the chart was
 * declared with. Every other shape used to reach the registry lookup and come
 * back as `no live chart registered with id "undefined"` -- a message that
 * names a chart that was never the problem, and one a caller passing a layer
 * or a bare data array has no way to read as "wrong shape" (#956). Worse, a
 * layer whose `id` happened to match a chart's would have replaced the figure
 * with a layer rather than being refused.
 *
 * Deliberately shallow: this separates the shapes that cannot possibly work
 * from the one that can, and leaves the contents to the model. Validating the
 * whole schema here would put a second, drifting copy of it in the service
 * layer.
 *
 * @param maidr - Whatever the caller passed
 * @returns A phrase naming what arrived, or `null` when it is a figure
 */
function describeIfNotFigure(maidr: Maidr): string | null {
  const value: unknown = maidr;
  if (value === null || value === undefined) {
    return String(value);
  }
  if (Array.isArray(value)) {
    return `an array of ${value.length}`;
  }
  if (typeof value !== 'object') {
    return `a ${typeof value}`;
  }

  const figure = value as Partial<Maidr>;
  if (typeof figure.id !== 'string') {
    return 'an object with no `id`';
  }
  if (!Array.isArray(figure.subplots)) {
    return `an object with an \`id\` of "${figure.id}" but no \`subplots\``;
  }
  return null;
}

/**
 * Global registry that routes realtime data updates to mounted chart instances.
 *
 * Each `<Maidr>` instance registers itself by chart id. External producers
 * (script-tag consumers via `window.maidrLive`, or React consumers via the
 * `data` prop) push updates through {@link setData} / {@link appendData};
 * the manager merges them and notifies the owning instance, which refreshes
 * its model in place.
 */
export class LiveDataManager {
  private readonly instances = new Map<string, LiveDataInstance>();

  /**
   * Registers a chart instance for live updates.
   *
   * @param initial - The chart's current Maidr config (keyed by `initial.id`)
   * @param listener - Invoked whenever the chart's data changes
   * @param channels - How the chart can be reached from outside. One with no
   *   `navigator` cannot be navigated; one with no `probe` reads as a chart
   *   the reader is not inside; one with no `commands` runs no commands
   * @returns A disposable that unregisters the instance
   */
  public register(
    initial: Maidr,
    listener: LiveDataListener,
    channels: LiveChartChannels = {},
  ): Disposable {
    const id = initial.id;
    const { navigator = null, probe = null, commands = null } = channels;
    this.instances.set(id, { data: initial, listener, navigator, probe, commands });
    return {
      dispose: () => {
        // Guard against a newer registration for the same id.
        if (this.instances.get(id)?.listener === listener) {
          this.instances.delete(id);
        }
      },
    };
  }

  /**
   * Replaces all data for a registered chart and notifies it.
   *
   * The manager stores the passed reference without cloning; callers must
   * not mutate the object after handing it over. (Consumers clone before
   * giving it to the model layer, which does take ownership.)
   *
   * @param maidr - The full replacement config; the target chart is `maidr.id`
   * @returns True when a registered chart was updated
   */
  public setData(maidr: Maidr): boolean {
    const wrong = describeIfNotFigure(maidr);
    if (wrong !== null) {
      console.warn(
        `[maidr] setData: expected a full figure schema -- an object with an `
        + `\`id\` and a \`subplots\` array -- but received ${wrong}. `
        + `The chart was not changed.`,
      );
      return false;
    }

    const instance = this.instances.get(maidr.id);
    if (!instance) {
      console.warn(`[maidr] setData: no live chart registered with id "${maidr.id}"`);
      return false;
    }
    instance.data = maidr;
    instance.listener({ maidr });
    return true;
  }

  /**
   * Replaces the stored data for a chart without notifying it.
   * Used to keep the registry in sync with externally-driven updates
   * (e.g. React prop changes on non-live charts).
   *
   * Like {@link setData}, the reference is stored without cloning;
   * callers must not mutate the object after handing it over.
   *
   * @param maidr - The replacement config
   */
  public updateStoredData(maidr: Maidr): void {
    const instance = this.instances.get(maidr.id);
    if (instance) {
      instance.data = maidr;
    }
  }

  /**
   * Appends a single data point to a registered chart and notifies it.
   *
   * @param point - The data point to append
   * @param options - Target chart (`id`) and layer/group; `id` may be omitted
   *                  when exactly one chart is registered
   * @returns True when the point was merged and the chart notified
   */
  public appendData(
    point: LiveDataPoint,
    options: AppendDataOptions & { id?: string } = {},
  ): boolean {
    const id = this.resolveId(options.id);
    if (id === null) {
      return false;
    }
    const instance = this.instances.get(id);
    if (!instance) {
      console.warn(`[maidr] appendData: no live chart registered with id "${id}"`);
      return false;
    }

    const result = appendPointToMaidr(instance.data, point, options);
    if (!result) {
      return false;
    }

    instance.data = result.maidr;
    instance.listener({ maidr: result.maidr, appended: result.appended });
    return true;
  }

  /**
   * Moves a registered chart's cursor to a position the host chose.
   *
   * The inbound half of the navigation contract: `onNavigate` tells the host
   * where the reader is, and this tells MAIDR where the host's own chart was
   * clicked, in the same `{layerId, row, col}` or `{layerId, pointIndex}`
   * currency. A chart the reader is inside moves and announces the mark at
   * once; a chart the reader is not focused on keeps the target and lands on
   * it when they next focus in, so a colleague can point at a mark before the
   * reader arrives. Passing `null` withdraws a kept target -- the host's
   * selection was cleared, and the reader should not be pulled to a mark that
   * is no longer selected.
   *
   * @param target - The position, or `null` to withdraw a kept one
   * @param options - Where to deliver it, and who asked
   * @param options.id - Target chart; may be omitted when exactly one chart is
   *   registered
   * @param options.byAgent - An in-browser agent asked, rather than the host
   *   page (see {@link LiveNavigateOptions}). `window.maidrLive.navigateTo`
   *   and {@link navigateMaidr} never set it
   * @param options.focus - Take a reader who is not in the chart into it (see
   *   {@link LiveNavigateOptions}); only the WebMCP tools set it, and only
   *   when the reader asked
   * @returns True when a registered chart accepted the target
   */
  public navigateTo(
    target: NavigationTarget | null,
    options: { id?: string } & LiveNavigateOptions = {},
  ): boolean {
    const id = this.resolveId(options.id, 'navigateTo');
    if (id === null) {
      return false;
    }
    const instance = this.instances.get(id);
    if (!instance) {
      console.warn(`[maidr] navigateTo: no chart registered with id "${id}"`);
      return false;
    }
    if (instance.navigator === null) {
      console.warn(`[maidr] navigateTo: the chart with id "${id}" cannot be navigated from outside`);
      return false;
    }
    return instance.navigator(target, { byAgent: options.byAgent === true, focus: options.focus === true });
  }

  /**
   * Returns the current data for a registered chart.
   *
   * @param id - The chart id
   * @returns The stored Maidr config, or undefined when not registered
   */
  public getData(id: string): Maidr | undefined {
    return this.instances.get(id)?.data;
  }

  /**
   * Lists the ids of every registered chart, in registration order.
   *
   * @returns A fresh array; changing it does not affect the registry
   */
  public getIds(): string[] {
    return [...this.instances.keys()];
  }

  /**
   * Reports where the reader is in a registered chart, without moving or
   * announcing anything.
   *
   * A probe that throws is treated as a chart the reader is not inside: the
   * question is advisory, and a caller asking it should never be the reason
   * a page errors.
   *
   * @param id - The chart id
   * @returns Whether the reader is inside the chart, the text last spoken
   *   for their position, and whether a MAIDR dialog holds their focus;
   *   `{ inChart: false, position: null, blocked: false }` for a chart
   *   that registered no probe, and `null` for an id that is not registered
   */
  public inspect(id: string): Required<LiveReaderState> | null {
    const instance = this.instances.get(id);
    if (!instance) {
      return null;
    }
    if (instance.probe === null) {
      return { inChart: false, position: null, blocked: false };
    }
    try {
      const { inChart, position, blocked } = instance.probe();
      return {
        inChart: inChart === true,
        position: typeof position === 'string' ? position : null,
        blocked: blocked === true,
      };
    } catch {
      return { inChart: false, position: null, blocked: false };
    }
  }

  /**
   * Runs one of the reader's commands on a registered chart, through the
   * executor the command palette uses: now while the reader is in the chart,
   * or on their next focus-in while they are not.
   *
   * @param id - The chart id
   * @param command - The keymap's name for the command
   * @param options - How to run it
   * @param options.focus - Take a reader who is not in the chart into it (see
   *   {@link LiveCommandOptions}); only the WebMCP tools set it, and only
   *   when the reader asked
   * @returns What became of it, or `null` for an id that is not registered or
   *   a chart that registered no command channel
   */
  public runCommand(id: string, command: Keys, options: LiveCommandOptions = {}): LiveCommandOutcome | null {
    return this.instances.get(id)?.commands?.run(command, { focus: options.focus === true }) ?? null;
  }

  /**
   * Reports a registered chart's command side -- the reader's modes, whether
   * a command would be refused as blocked, and how many are waiting --
   * without changing or announcing anything.
   *
   * A channel that throws reads as one that cannot say, for the reason
   * {@link inspect} gives.
   *
   * @param id - The chart id
   * @returns The state; `{ modes: null, blocked: false, pending: 0 }` for a
   *   chart that registered no command channel, and `null` for an id that is
   *   not registered
   */
  public inspectCommands(id: string): LiveCommandState | null {
    const instance = this.instances.get(id);
    if (!instance) {
      return null;
    }
    const unknown: LiveCommandState = { modes: null, blocked: false, pending: 0 };
    if (instance.commands === null) {
      return unknown;
    }
    try {
      const { modes, blocked, pending } = instance.commands.state();
      return {
        modes: typeof modes === 'object' && modes !== null ? modes : null,
        blocked: blocked === true,
        pending: Number.isSafeInteger(pending) && pending > 0 ? pending : 0,
      };
    } catch {
      return unknown;
    }
  }

  /**
   * Drops everything an agent left waiting for the reader's next focus-in on
   * every registered chart -- the target it kept and the commands it kept --
   * applying none of it, for when the agent is no longer allowed to ask, such
   * as when the reader switched its tools off. A target the host page kept is
   * the page's, and stays.
   *
   * A channel that throws is reported and skipped, so one chart cannot keep
   * the others' requests alive, nor its target its own commands.
   */
  public dropAgentRequests(): void {
    for (const [id, instance] of this.instances) {
      try {
        instance.navigator?.(null, { byAgent: true });
      } catch (error) {
        console.error(`[maidr] Could not drop the target an agent kept for the chart "${id}":`, error);
      }
      try {
        instance.commands?.clear();
      } catch (error) {
        console.error(`[maidr] Could not drop the commands kept for the chart "${id}":`, error);
      }
    }
  }

  /**
   * Resolves the target chart id, defaulting to the sole registered chart.
   *
   * @param id - The explicitly requested id, if any
   * @param caller - The public method asking, for the warning
   * @returns The resolved id, or null when ambiguous or empty
   */
  private resolveId(id: string | undefined, caller = 'appendData'): string | null {
    if (id !== undefined) {
      return id;
    }
    if (this.instances.size === 1) {
      return this.instances.keys().next().value!;
    }
    console.warn(
      `[maidr] ${caller}: chart id is required when ${this.instances.size} charts are registered`,
    );
    return null;
  }
}

/**
 * Whether an appended point targets what the user is currently focused on:
 * the active subplot, the active layer, and — for nested multi-series
 * layers, where each series streams its own point per tick — the active
 * series. Used to scope monitor announcements and sliding-window cursor
 * shifts to the focused data, so multi-layer/multi-series ticks never
 * produce overlapping output.
 *
 * Flat layers ignore the appended `row`: there it is an announce
 * coordinate (e.g. a candlestick OHLC section), not a series index.
 * For a filtered scatter, `col` identifies the new point in the original
 * data, so it can be checked for membership in the active category.
 * Monitoring follows that category wherever the cursor sits in it.
 *
 * @param figure - The figure whose focus state to check
 * @param appended - Location of the appended point
 * @returns True when the append targets the focused subplot/layer/series
 */
export function isAppendedPointFocused(
  figure: Figure,
  appended: AppendedPointInfo,
): boolean {
  if (figure.row !== appended.subplotRow || figure.col !== appended.subplotCol) {
    return false;
  }
  const activeSubplot = figure.activeSubplot;
  if (activeSubplot.activeSourceLayerIndex !== appended.layerIndex) {
    return false;
  }
  // An update to the whole scatter may be outside the selected category.
  // In that case the source index must not be read as a local column.
  if (activeSubplot.isScatterSelection && activeSubplot.activeTrace instanceof ScatterTrace
    && activeSubplot.activeTrace.positionOfDataIndex(appended.col) === null) {
    return false;
  }
  // A subplot with no layers has no active trace, and therefore no series the
  // append could be landing on — optional chaining makes that read as unfocused.
  if (appended.nested && activeSubplot.activeTrace?.row !== appended.row) {
    return false;
  }
  return true;
}

/**
 * Where the rebuilt trace holds a newly appended point, as the (row, col)
 * `Trace.getStateAt` must be asked for to announce it.
 *
 * {@link appendPointToMaidr} answers this from the data alone, which is enough
 * for a trace that navigates its points in the order they arrived. A scatter
 * does not: it sorts by x and groups the duplicates, so the raw index it
 * carries in `col` addresses a different point, or a column that does not
 * exist — the announcement was then silent (the lookup threw and the
 * controller swallowed it) or named whichever point sorted last.
 *
 * Asked of the trace rather than recomputed here, so the grouping rule stays
 * the model's and cannot drift from it.
 *
 * @param trace - The trace rebuilt from the updated data
 * @param appended - Location of the appended point
 * @returns The position to read the appended point's state at
 */
export function appendedPointPosition(
  trace: Trace,
  appended: AppendedPointInfo,
): { row: number; col: number } {
  if (trace instanceof ScatterTrace && !appended.nested) {
    // Flat layers report `col` as the point's index in the layer's data.
    return trace.positionOfDataIndex(appended.col) ?? { row: appended.row, col: appended.col };
  }
  return { row: appended.row, col: appended.col };
}

/**
 * Shared singleton routing live data updates across all chart instances.
 *
 * Tests should construct their own `new LiveDataManager()` instead of using
 * this instance, since state registered here is shared module-wide.
 */
export const liveDataManager = new LiveDataManager();

/**
 * Public realtime/streaming API for script-tag consumers, exposed as
 * `window.maidrLive` by the script bundle. Exported here so TypeScript
 * consumers can type the global without importing the script-tag entry.
 *
 * @example
 * ```js
 * // Replace all data for the chart with id 'stock-chart'.
 * window.maidrLive.setData(updatedMaidrJson);
 *
 * // Stream a new point into the first (or only) chart.
 * window.maidrLive.appendData({ x: 42, y: 3.14 });
 *
 * // Stream into a specific chart, layer, and series.
 * window.maidrLive.appendData(
 *   { x: 42, y: 3.14 },
 *   { id: 'stock-chart', layerId: 'prices', groupIndex: 1 },
 * );
 * ```
 */
export interface MaidrLiveApi {
  /**
   * Replaces all data for the chart identified by `maidr.id`.
   * MAIDR keeps a reference to the passed object — do not mutate it after
   * calling; pass a fresh object (or a structuredClone) for each update.
   */
  setData: (maidr: Maidr) => boolean;
  /**
   * Appends a single data point to a chart layer (streaming).
   * Each append rebuilds the chart model from the full data; set
   * `Maidr.maxWidth` to bound per-update cost on high-frequency streams.
   */
  appendData: (
    point: LiveDataPoint,
    options?: AppendDataOptions & { id?: string },
  ) => boolean;
  /**
   * Moves a chart's cursor to a position the host chose -- the mark a user
   * clicked in the host's own chart -- and announces it. A chart the reader is
   * not focused on keeps the target for their next focus-in; `null` withdraws
   * a kept target.
   */
  navigateTo: (target: NavigationTarget | null, options?: { id?: string }) => boolean;
}

/**
 * What the script bundle on the page is, and what it does for a chart that
 * shares a page with other content, so a binding can tell whether it still
 * needs its own copy of the same work. Set on `window.maidrLive` by the core
 * script bundle only: the adapter bundles do not set `window.maidrLive`, and a
 * page that loads only those keeps a binding's own copies.
 *
 * @example
 * ```js
 * const live = window.maidrLive;
 * if (live && live.features && live.features.hostGuards >= 1) {
 *   // maidr.js guards reveal.js, Quarto's search and the rest itself.
 * }
 * ```
 */
export interface MaidrRuntimeInfo {
  /** The release of the bundle, such as `4.15.0`. */
  readonly version: string;
  /**
   * One revision number per feature, frozen. A revision only goes up, when
   * what the feature covers grows; a feature absent from an older build reads
   * as `undefined`.
   */
  readonly features: Readonly<{
    /**
     * Keeps the shortcuts of a host page -- reveal.js, Quarto's search, a
     * full-screen card, gitbook's Mousetrap, ioslides, slidy, a storyboard's
     * Sly, pkgdown's search -- off the keys a reader presses in a chart, and
     * hands Shift + Tab at the start of a deck's slide to the slide.
     */
    hostGuards: number;
    /**
     * Draws a focus ring on the chart. For a chart bound from the page it is
     * `!important`, so a stylesheet that removes outlines does not take it,
     * and it rings MAIDR's fields and buttons too; in a React app it has no
     * specificity, and any focus style of the app's replaces it.
     */
    focusRing: number;
  }>;
}

/**
 * Replaces all data for the chart identified by `maidr.id`.
 * Convenience wrapper around {@link liveDataManager}.
 *
 * @param maidr - The full replacement config
 * @returns True when a registered chart was updated
 */
export function setMaidrData(maidr: Maidr): boolean {
  return liveDataManager.setData(maidr);
}

/**
 * Appends a single data point to a chart layer (streaming).
 * Convenience wrapper around {@link liveDataManager}.
 *
 * Each append rebuilds the chart model from the full data; set
 * `Maidr.maxWidth` to bound per-update cost on high-frequency streams.
 *
 * @param point - The data point to append
 * @param options - Target chart (`id`), layer, and group
 * @returns True when the point was merged and the chart notified
 */
export function appendMaidrData(
  point: LiveDataPoint,
  options?: AppendDataOptions & { id?: string },
): boolean {
  return liveDataManager.appendData(point, options);
}

/**
 * Moves a chart's cursor to a position the host chose and announces it.
 * Convenience wrapper around {@link liveDataManager}.
 *
 * The inbound half of `onNavigate`: hand back a `{layerId, row, col}` the
 * callback reported, or one of its `pointIndices` as `{layerId, pointIndex}`,
 * and the reader lands on that mark. A chart the reader is not focused on
 * keeps the target for their next focus-in; `null` withdraws a kept target.
 *
 * @param target - The position, or `null` to withdraw a kept one
 * @param options - Where to deliver it
 * @param options.id - Target chart; may be omitted when exactly one chart is
 *   registered
 * @returns True when a registered chart accepted the target
 */
export function navigateMaidr(
  target: NavigationTarget | null,
  options?: { id?: string },
): boolean {
  // Only the id: a target the page sets is the host's, whatever else it passes.
  return liveDataManager.navigateTo(target, { id: options?.id });
}
