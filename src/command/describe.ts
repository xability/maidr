import type { Context } from '@model/context';
import type { AudioService } from '@service/audio';
import type { DisplayService } from '@service/display';
import type { HighlightService } from '@service/highlight';
import type { TextService } from '@service/text';
import type { BrailleViewModel } from '@state/viewModel/brailleViewModel';
import type { TextViewModel } from '@state/viewModel/textViewModel';
import type { BarBrailleState, BoxBrailleState, BrailleState, FigureState, LineBrailleState, NonEmptyTraceState, PlotState, TraceState } from '@type/state';
import type { Command } from './command';
import { focusedSubplotTitle } from '@model/plot';
import { Scope } from '@type/event';
import { TraceType } from '@type/grammar';
import { clusterPosition } from '@util/declaredClusters';
import { listSeparator, percentText } from '@util/format';
import { t } from '@util/i18n';

/**
 * Abstract base class for describe commands.
 */
abstract class AnnounceCommand implements Command {
  protected readonly context: Context;
  protected readonly textViewModel: TextViewModel;
  protected readonly audioService: AudioService;
  protected readonly textService: TextService;
  protected readonly displayService: DisplayService;

  /**
   * Creates an instance of AnnounceCommand.
   * @param {Context} context - The application context.
   * @param {TextViewModel} textViewModel - The text view model.
   * @param {AudioService} audioService - The audio service.
   * @param {TextService} textService - The text service for mode-aware formatting.
   * @param {DisplayService} displayService - The display service for scope management.
   */
  protected constructor(
    context: Context,
    textViewModel: TextViewModel,
    audioService: AudioService,
    textService: TextService,
    displayService: DisplayService,
  ) {
    this.context = context;
    this.textViewModel = textViewModel;
    this.audioService = audioService;
    this.textService = textService;
    this.displayService = displayService;
  }

  /**
   * Executes the describe command, and leaves label mode however it ends.
   *
   * The key after `L` always ends label mode. When an announcement threw
   * before it got there, the reader was left in label mode, where braille,
   * text and the arrow keys answered "Invalid key" and `S` read the subtitle,
   * until they found Escape.
   * @param {Event} [event] - Optional event that triggered the command.
   */
  public execute(event?: Event): void {
    try {
      this.run(event);
    } finally {
      this.restoreScope();
    }
  }

  /**
   * What the command announces.
   * @param {Event} [event] - Optional event that triggered the command.
   */
  protected abstract run(event?: Event): void;

  /**
   * Shows the answer to what the reader asked for, and has it spoken.
   *
   * What the chart says is held back until the reader's first navigation, so
   * the instruction shown when the chart takes focus is not read out twice. A
   * move opens that gate as it is answered, but these answers go to the text
   * view directly: asked for before the first move -- P, or L then X -- they
   * were shown and not spoken. The gate opens in the same turn as the text
   * changes, so what is spoken is the answer, never the instruction it
   * replaces.
   * @param text - The answer, or a state for the text view to format
   */
  protected answer(text: string | PlotState): void {
    this.textService.markFirstNavigation();
    this.textViewModel.update(text);
  }

  /**
   * Restores the scope to the previous scope before entering label mode.
   * Uses DisplayService to properly manage the focus stack and restore
   * the correct scope (TRACE, BRAILLE, etc.) regardless of which scope
   * was active before entering label mode.
   *
   * Only exits when a label scope (TRACE_LABEL or FIGURE_LABEL) is actually
   * active. {@link execute} calls it after every command of this class, and
   * two of them -- replaying the point and announcing the position -- are
   * bound outside label mode, where exiting unconditionally would flip
   * navigation into TRACE scope via the stale focus stack and break subplot
   * activation.
   */
  protected restoreScope(): void {
    const scope = this.context.scope;
    if (scope === Scope.TRACE_LABEL || scope === Scope.FIGURE_LABEL) {
      this.displayService.exitLabelScope();
    }
  }

  /**
   * Resolves the populated trace state whose labels (x / y / z) should be
   * announced, regardless of the current navigation level:
   *  - trace level: the active trace itself;
   *  - figure lobby (multi-panel) or subplot level: the *currently focused*
   *    subplot's active trace. In a facet figure every panel shares the same
   *    axes, so this is the figure-wide label; in a general multi-panel figure
   *    each panel may differ, so the announcement tracks whichever subplot the
   *    cursor is on (and updates as the user navigates between subplots).
   *
   * Returns null when no populated trace is reachable (e.g. an empty state),
   * so callers can fall back to an "unavailable" announcement.
   */
  protected resolveActiveTraceState(): NonEmptyTraceState | null {
    const state = this.context.state;
    if (state.empty) {
      return null;
    }
    if (state.type === 'trace') {
      return state;
    }
    // Defensive: at runtime the context stack never holds a bare Subplot (it is
    // always paired with a Trace on top, see Context.enterSubplot), so this
    // branch is unreachable in practice — kept for completeness like the
    // 'subplot' fallback in AnnounceTitleCommand.
    if (state.type === 'subplot') {
      return state.trace.empty ? null : state.trace;
    }
    // Figure lobby: read the focused subplot's active trace. Narrow the
    // subplot to its non-empty variant first so `trace` is well-typed.
    const subplot = state.subplot;
    if (subplot.empty || subplot.trace.empty) {
      return null;
    }
    return subplot.trace;
  }

  /**
   * The trace state a layer's own title and axis labels are read from: the
   * populated one {@link resolveActiveTraceState} finds, or, on a layer with
   * no data, the empty state it reports, which still carries them. The
   * layer has a title and axes though it has no points: py-maidr's legacy
   * candlestick sends its candlestick layer with no data, and `l x` there
   * said "X label is not available" while the dialog read "X axis: Date".
   * @returns The state to read labels from, or null when there is none
   */
  protected resolveLabelledState(): TraceState | null {
    const state = this.context.state;
    if (state.type === 'trace' && state.empty) {
      return state;
    }
    return this.resolveActiveTraceState();
  }

  /**
   * Prefix that names which subplot an announced label belongs to.
   *
   * At the multi-panel figure lobby the cursor sits on one subplot at a time
   * and each panel may carry different axes, so an axis/level announcement is
   * prefixed with the focused subplot's position (e.g. "Subplot 2, "). Returns
   * an empty string once the user is inside a subplot (trace/subplot level) or
   * in a single-panel figure, where the source is already unambiguous — and in
   * terse mode, which stays minimal by design.
   */
  protected labelSourcePrefix(): string {
    if (this.textService.isTerse()) {
      return '';
    }
    const state = this.context.state;
    if (state.type === 'figure' && !state.empty) {
      return t('text.subplotPrefix', { index: state.index });
    }
    return '';
  }

  /**
   * The authored figure-wide axis label to announce at the multi-panel figure
   * lobby, or null when none was authored (so the caller falls back to the
   * focused subplot's own axis). Only applies at the lobby (figure state):
   * once the user is inside a subplot the trace's own axis is authoritative,
   * so this returns null there and existing single-panel behavior is untouched.
   * @param {'x' | 'y'} axis - Which figure-wide axis label to resolve.
   */
  protected figureWideAxisLabel(axis: 'x' | 'y'): string | null {
    const state = this.context.state;
    if (state.type !== 'figure' || state.empty) {
      return null;
    }
    const label = axis === 'x' ? this.context.figureXAxis : this.context.figureYAxis;
    return this.context.isAuthoredAxisLabel(label) ? label : null;
  }

  /**
   * Shared X/Y axis announcement: an authored figure-wide label wins at the
   * lobby ("Figure X label is ..."), otherwise the focused subplot's own axis
   * is used ("Subplot N, X label is ...") — falling through to "not available"
   * when no populated trace is reachable. Z is intentionally not routed here:
   * it reads a different field (`text.z`) with different wording and has no
   * figure-wide equivalent.
   * @param {'x' | 'y'} axis - Which axis to announce.
   */
  protected announceAxisLabel(axis: 'x' | 'y'): void {
    const axisName = axis === 'x' ? 'X' : 'Y';

    const figureLabel = this.figureWideAxisLabel(axis);
    if (figureLabel !== null) {
      const text = this.textService.isTerse()
        ? figureLabel
        : t('text.figureAxisLabelIs', { axis: axisName, label: figureLabel });
      this.answer(text);
      return;
    }

    const traceState = this.resolveLabelledState();
    const label = (axis === 'x' ? traceState?.xAxis : traceState?.yAxis) ?? '';
    // A label the layer did not author -- which the trace state carries as
    // empty, never as the generic 'X' or 'Y' -- or a blank one is announced
    // as "not available" (matching the title/subtitle/caption commands), so
    // a chart with no y axis never says "Y label is Y".
    if (label.trim() !== '') {
      const text = this.textService.isTerse()
        ? label
        : `${this.labelSourcePrefix()}${t('text.axisLabelIs', { axis: axisName, label })}`;
      this.answer(text);
    } else {
      const text = this.textService.isTerse()
        ? t('text.unavailable')
        : t('text.axisLabelUnavailable', { axis: axisName });
      this.answer(text);
      this.audioService.playWarningToneIfEnabled();
    }
  }
}

/**
 * Command to describe the X-axis label.
 */
export class AnnounceXCommand extends AnnounceCommand {
  /**
   * Creates an instance of AnnounceXCommand.
   * @param {Context} context - The application context.
   * @param {TextViewModel} textViewModel - The text view model.
   * @param {AudioService} audioService - The audio service.
   * @param {TextService} textService - The text service for mode-aware formatting.
   * @param {DisplayService} displayService - The display service for scope management.
   */
  public constructor(
    context: Context,
    textViewModel: TextViewModel,
    audioService: AudioService,
    textService: TextService,
    displayService: DisplayService,
  ) {
    super(context, textViewModel, audioService, textService, displayService);
  }

  /**
   * Executes the command to display the X-axis label.
   *
   * Precedence at the figure lobby: an authored figure-wide X label wins
   * ("Figure X label is ..."); otherwise {@link resolveActiveTraceState} reads
   * the focused subplot's trace ("Subplot N, X label is ..."). Inside a
   * subplot / single-panel the trace's own axis is used unchanged. An
   * unauthored, blank or whitespace-only label is announced as "not
   * available".
   */
  protected run(): void {
    this.announceAxisLabel('x');
  }
}

/**
 * Command to describe the Y-axis label.
 */
export class AnnounceYCommand extends AnnounceCommand {
  /**
   * Creates an instance of AnnounceYCommand.
   * @param {Context} context - The application context.
   * @param {TextViewModel} textViewModel - The text view model.
   * @param {AudioService} audioService - The audio service.
   * @param {TextService} textService - The text service for mode-aware formatting.
   * @param {DisplayService} displayService - The display service for scope management.
   */
  public constructor(
    context: Context,
    textViewModel: TextViewModel,
    audioService: AudioService,
    textService: TextService,
    displayService: DisplayService,
  ) {
    super(context, textViewModel, audioService, textService, displayService);
  }

  /**
   * Executes the command to display the Y-axis label.
   *
   * Precedence at the figure lobby: an authored figure-wide Y label wins
   * ("Figure Y label is ..."); otherwise {@link resolveActiveTraceState} reads
   * the focused subplot's trace ("Subplot N, Y label is ..."). Inside a
   * subplot / single-panel the trace's own axis is used unchanged. An
   * unauthored, blank or whitespace-only label is announced as "not
   * available".
   */
  protected run(): void {
    this.announceAxisLabel('y');
  }
}

/**
 * Command to describe the z (level) property.
 * Works with candlestick (trend), heatmap (z value), segmented bars (level),
 * multi-series line charts (group), and pie charts (percentage).
 */
export class AnnounceZCommand extends AnnounceCommand {
  /**
   * Creates an instance of AnnounceZCommand.
   * @param {Context} context - The application context.
   * @param {TextViewModel} textViewModel - The text view model.
   * @param {AudioService} audioService - The audio service.
   * @param {TextService} textService - The text service for mode-aware formatting.
   * @param {DisplayService} displayService - The display service for scope management.
   */
  public constructor(
    context: Context,
    textViewModel: TextViewModel,
    audioService: AudioService,
    textService: TextService,
    displayService: DisplayService,
  ) {
    super(context, textViewModel, audioService, textService, displayService);
  }

  /**
   * Executes the command to display the z (level) information.
   * Checks for valid z-axis data which is in state.text.z with label and value properties.
   * Supports: candlestick (trend), heatmap (z), segmented bars (level),
   * multi-line (group), pie (percentage).
   *
   * Works at the figure lobby too: {@link resolveActiveTraceState} reads the
   * active subplot's trace so `l z` announces its level/group label in
   * multi-panel/facet figures, degrading to "not available" for chart types
   * (e.g. box, single-line) that have no z.
   */
  protected run(): void {
    const traceState = this.resolveActiveTraceState();

    // text.z is optional and may be undefined for some chart types (e.g. box,
    // single-line). A blank label is also rejected below so an authored
    // `axes.z.label: ""` announces "not available" rather than a bare
    // "Z label is ", matching the X/Y label commands.
    const zData = traceState?.text.z;
    const hasValidZ = zData !== undefined
      && zData.value !== undefined
      && zData.value !== null
      && zData.value !== 'undefined'
      && zData.label.trim() !== '';

    if (hasValidZ) {
      const zLabel = zData!.label;
      const text = this.textService.isTerse()
        ? zLabel
        : `${this.labelSourcePrefix()}${t('text.axisLabelIs', { axis: 'Z', label: zLabel })}`;
      this.answer(text);
    } else {
      const text = this.textService.isTerse()
        ? t('text.unavailable')
        : t('text.axisLabelUnavailable', { axis: 'Z' });
      this.answer(text);
      this.audioService.playWarningToneIfEnabled();
    }
  }
}

/**
 * Command to describe the title of the figure or subplot.
 */
export class AnnounceTitleCommand extends AnnounceCommand {
  /**
   * Creates an instance of AnnounceTitleCommand.
   * @param {Context} context - The application context.
   * @param {TextViewModel} textViewModel - The text view model.
   * @param {AudioService} audioService - The audio service.
   * @param {TextService} textService - The text service for mode-aware formatting.
   * @param {DisplayService} displayService - The display service for scope management.
   */
  public constructor(
    context: Context,
    textViewModel: TextViewModel,
    audioService: AudioService,
    textService: TextService,
    displayService: DisplayService,
  ) {
    super(context, textViewModel, audioService, textService, displayService);
  }

  /**
   * Executes the command to display the title sourced from the MAIDR JSON.
   *
   * Only announces titles authored in the JSON; the model's placeholder
   * defaults are treated as "no title". Announces "No title available"
   * when nothing was authored at either level.
   *
   * - Figure-level scope (multi-panel): prefers the figure title as
   *   "Figure title is ...", then falls back to the focused subplot's title as
   *   "Subplot N title is ..." so the lobby still names the panel the cursor is
   *   on when no figure title was authored.
   * - Trace-level scope, single-panel: prefers the layer title, then the
   *   figure title, announced as "Title is ...".
   * - Trace-level scope, multi-panel: prefers the layer title as
   *   "Subplot title is ...", then falls back to the figure title as
   *   "Figure title is ..." so the announcement disambiguates the source.
   */
  protected run(): void {
    const state = this.context.state;

    // A layer with no data still has its title; see resolveLabelledState.
    const emptyLayerTitle = state.type === 'trace' && state.empty ? state.title : undefined;
    if (emptyLayerTitle !== undefined) {
      this.announceTraceTitle(emptyLayerTitle);
      return;
    }

    if (state.empty) {
      this.announceUnavailable();
      return;
    }

    if (state.type === 'figure') {
      if (this.context.isAuthoredTitle(state.title)) {
        this.announce(state.title, t('text.figureTitle'));
        return;
      }
      // No figure title: fall back to the focused subplot's own title, reusing
      // the shared focusedSubplotTitle() traversal (already placeholder-filtered
      // via isAuthoredTitle), the single source of truth also used by move.ts
      // and text.ts.
      const subplotTitle = focusedSubplotTitle(state);
      if (subplotTitle) {
        this.announce(subplotTitle, t('text.subplotTitleIndexed', { index: state.index }));
      } else {
        this.announceUnavailable();
      }
      return;
    }

    if (state.type === 'trace') {
      this.announceTraceTitle(state.title);
      return;
    }

    // Fallback for unexpected state types (e.g. 'subplot').
    this.announceUnavailable();
  }

  /**
   * Announces a title value with the given label prefix.
   */
  private announce(title: string, label: string): void {
    const text = this.textService.isTerse()
      ? title
      : t('text.labelIsValue', { label, value: title });
    this.answer(text);
  }

  /**
   * Announces the appropriate title when in trace context.
   *
   * Mirrors {@link DescriptionService.getDescription} precedence: prefer the
   * authored layer/trace title (labeled "Subplot title" in multi-panel figures
   * and "Title" in single-panel figures), then fall back to the figure title
   * (labeled "Figure title" in multi-panel and "Title" in single-panel so the
   * announcement makes the source self-describing), then to "No title
   * available". Keeps `l t` consistent with `d` for plots that only set a
   * layer title (e.g. multiline_plot.html).
   * @param {string} traceTitle - The trace-level title from the current state.
   */
  private announceTraceTitle(traceTitle: string): void {
    if (this.context.isAuthoredTitle(traceTitle)) {
      const label = this.context.isMultiPanel ? t('text.subplotTitle') : t('text.title');
      this.announce(traceTitle, label);
      return;
    }

    // Trace title was a placeholder; fall back to the figure-level title.
    const figureTitle = this.context.figureTitle;
    if (this.context.isAuthoredTitle(figureTitle)) {
      const fallbackLabel = this.context.isMultiPanel ? t('text.figureTitle') : t('text.title');
      this.announce(figureTitle, fallbackLabel);
      return;
    }

    this.announceUnavailable();
  }

  /**
   * Announces that the title is not available and plays a warning tone.
   */
  private announceUnavailable(): void {
    const text = this.textService.isTerse()
      ? t('text.unavailable')
      : t('text.noTitleAvailable');
    this.answer(text);
    this.audioService.playWarningToneIfEnabled();
  }
}

/**
 * Command to describe the subtitle of the figure.
 */
export class AnnounceSubtitleCommand extends AnnounceCommand {
  /**
   * Creates an instance of AnnounceSubtitleCommand.
   * @param {Context} context - The application context.
   * @param {TextViewModel} textViewModel - The text view model.
   * @param {AudioService} audioService - The audio service.
   * @param {TextService} textService - The text service for mode-aware formatting.
   * @param {DisplayService} displayService - The display service for scope management.
   */
  public constructor(
    context: Context,
    textViewModel: TextViewModel,
    audioService: AudioService,
    textService: TextService,
    displayService: DisplayService,
  ) {
    super(context, textViewModel, audioService, textService, displayService);
  }

  /**
   * Executes the command to display the subtitle.
   * Accesses subtitle from the figure level via Context, since subtitle
   * is a figure-level property not available on trace state. Only announces
   * when the JSON authored a subtitle; otherwise announces "No subtitle
   * available", matching the unavailable phrasing used by sibling title
   * and caption commands.
   */
  protected run(): void {
    const subtitle = this.context.figureSubtitle;
    if (this.context.isAuthoredSubtitle(subtitle)) {
      const text = this.textService.isTerse()
        ? subtitle
        : t('text.labelIsValue', { label: t('text.subtitle'), value: subtitle });
      this.answer(text);
    } else {
      const text = this.textService.isTerse()
        ? t('text.unavailable')
        : t('text.noSubtitleAvailable');
      this.answer(text);
      this.audioService.playWarningToneIfEnabled();
    }
  }
}

/**
 * Command to describe the caption of the figure.
 */
export class AnnounceCaptionCommand extends AnnounceCommand {
  /**
   * Creates an instance of AnnounceCaptionCommand.
   * @param {Context} context - The application context.
   * @param {TextViewModel} textViewModel - The text view model.
   * @param {AudioService} audioService - The audio service.
   * @param {TextService} textService - The text service for mode-aware formatting.
   * @param {DisplayService} displayService - The display service for scope management.
   */
  public constructor(
    context: Context,
    textViewModel: TextViewModel,
    audioService: AudioService,
    textService: TextService,
    displayService: DisplayService,
  ) {
    super(context, textViewModel, audioService, textService, displayService);
  }

  /**
   * Executes the command to display the caption.
   * Accesses caption from the figure level via Context, since caption
   * is a figure-level property not available on trace state. Only announces
   * when the JSON authored a caption; otherwise announces "No caption
   * available", matching the unavailable phrasing used by sibling title
   * and subtitle commands.
   */
  protected run(): void {
    const caption = this.context.figureCaption;
    if (this.context.isAuthoredCaption(caption)) {
      const text = this.textService.isTerse()
        ? caption
        : t('text.labelIsValue', { label: t('text.caption'), value: caption });
      this.answer(text);
    } else {
      const text = this.textService.isTerse()
        ? t('text.unavailable')
        : t('text.noCaptionAvailable');
      this.answer(text);
      this.audioService.playWarningToneIfEnabled();
    }
  }
}

/**
 * Command to describe the current point with audio, braille, and highlight.
 */
export class AnnouncePointCommand extends AnnounceCommand {
  private readonly audio: AudioService;
  private readonly brailleViewModel: BrailleViewModel;
  private readonly highlight: HighlightService;

  /**
   * Creates an instance of AnnouncePointCommand.
   * @param {Context} context - The application context.
   * @param {AudioService} audioService - The audio service.
   * @param {HighlightService} highlightService - The highlight service.
   * @param {BrailleViewModel} brailleViewModel - The braille view model.
   * @param {TextViewModel} textViewModel - The text view model.
   * @param {TextService} textService - The text service for mode-aware formatting.
   * @param {DisplayService} displayService - The display service for scope management.
   */
  public constructor(
    context: Context,
    audioService: AudioService,
    highlightService: HighlightService,
    brailleViewModel: BrailleViewModel,
    textViewModel: TextViewModel,
    textService: TextService,
    displayService: DisplayService,
  ) {
    super(context, textViewModel, audioService, textService, displayService);
    this.audio = audioService;
    this.highlight = highlightService;
    this.brailleViewModel = brailleViewModel;
  }

  /**
   * Executes the command to describe the current point with multiple modalities.
   */
  protected run(): void {
    // Before the first move there is no current point to replay: the cursor
    // is parked where entry will land, unhighlighted, and the next arrow
    // would enter there and announce it again. So Space enters as that arrow
    // does, through the model, and the observers announce it.
    if (this.context.enterIfInitialEntry()) {
      return;
    }
    const state = this.context.state;
    switch (state.type) {
      case 'figure':
      case 'subplot':
        this.answer(state);
        break;

      case 'trace':
        this.answer(state);
        this.audio.update(state);
        this.brailleViewModel.update(state);
        this.highlight.update(state);
        break;
    }
  }
}

/**
 * Whether a braille state carries a row-of-rows grid, the shape
 * {@link AnnouncePositionCommand.navigationPosition} reads a position out of.
 *
 * Checked rather than asserted: every trace in {@link GRID_FRAME_TRACES}
 * builds such a grid today, but nothing in the type system ties the two
 * together, and a trace added to one and not the other would otherwise read a
 * position out of a state that has no grid in it.
 * @param braille - The trace's braille state
 * @returns True when the state has a `values` grid to index
 */
function isGridBrailleState(braille: BrailleState): braille is BarBrailleState {
  return !braille.empty
    && Array.isArray((braille as BarBrailleState).values)
    && Array.isArray((braille as BarBrailleState).values[0]);
}

/**
 * The traces whose position announcement reads the braille grid rather than
 * the audio panning.
 *
 * `audio.panning` answers a question about the loudspeakers: where the point
 * sits on screen, so a trace is free to re-orient it and let the pan follow
 * the x axis. Which mark of how many the reader is on is a different
 * question, and for these traces the two answers differ. The bar family
 * swaps its pan for a horizontal chart; a vertical violin pans by violin,
 * holding the pan still while the reader climbs one curve. Their braille
 * state carries the navigation frame verbatim as `values[row][col]`, so the
 * announcement reads that; see
 * {@link AnnouncePositionCommand.navigationPosition}.
 */
const GRID_FRAME_TRACES: ReadonlySet<TraceType> = new Set([
  // Built on `AbstractBarPlot`, whose braille grid is normalised to the bar
  // axis while the pan swaps with the orientation.
  TraceType.BAR,
  TraceType.DOT,
  TraceType.LOLLIPOP,
  TraceType.FUNNEL,
  TraceType.HISTOGRAM,
  TraceType.STACKED,
  TraceType.NORMALIZED,
  TraceType.DODGED,
  TraceType.DIVERGING,
  TraceType.MOSAIC,
  // Braille grid is `densityValues[violin][sample]`, which is the frame the
  // reader navigates; the vertical pan is by violin instead.
  TraceType.VIOLIN_KDE,
  // Pan by angle round the dial, so a spoke read its sine as its place:
  // "Position is 1.9330127018922194 of 2". The braille grid is
  // `values[series][spoke]`, the line's.
  TraceType.RADAR,
  TraceType.POLAR_AREA,
  // Pans by where the interval is drawn along the time axis; the braille
  // grid is one row of lengths per lane, the intervals the arrows walk.
  TraceType.GANTT,
  // Pans by the lane the message arrives at, which contradicted its own
  // "Order is 4 of 6"; the braille grid is the cursor's rows of messages.
  TraceType.SEQUENCE,
  // Pan by the fraction of the way along the x axis; the braille grid is
  // `values[curve][point]`, the line's.
  TraceType.ROC,
  TraceType.PR_CURVE,
  // Left and Right walk the samples and Up and Down the sections, or a
  // dumbbell's two ends, however the chart is drawn, and the braille grid is
  // `values[section][sample]` in both orientations. The pan turns on its
  // side for a horizontal chart, so the first study's estimate on a forest
  // of five read "column 2 of 5, row 1 of 3".
  TraceType.ERROR_BAR,
  TraceType.FOREST,
  TraceType.DUMBBELL,
]);

/**
 * The flow traces, whose braille grid is the navigation frame transposed.
 *
 * A sankey, alluvial or chord diagram addresses its cursor as
 * `[index within the stage][stage]`, so Left and Right cross the columns of
 * the drawing and Up and Down walk one of them. Its braille line is a stage,
 * `values[stage][node]`, which is that frame turned on its side. Its pan is
 * neither: it spreads the stages over at least two columns, so a cycle's one
 * stage is not dead centre, and counts its rows against the tallest stage, so
 * a node of a two-node column was "row 2 of 3".
 */
const STAGE_FRAME_TRACES: ReadonlySet<TraceType> = new Set([
  TraceType.SANKEY,
  TraceType.ALLUVIAL,
  TraceType.CHORD,
]);

/**
 * Turns a fraction of the way round the dial into a clock hour.
 *
 * Twelve o'clock is both the origin and the full turn, so a fraction of 0 and
 * a fraction of 1 both read as 12 rather than one of them reading as 0.
 *
 * @param fraction - How far round the circle, from 0 at 12 o'clock
 * @returns The hour, 1 through 12
 */
function toClockHour(fraction: number): number {
  const hour = Math.round(fraction * 12) % 12;
  return hour === 0 ? 12 : hour;
}

/**
 * Command to announce the current position in the chart.
 * Formats output based on text mode (terse/verbose) and chart type.
 */
export class AnnouncePositionCommand extends AnnounceCommand {
  /**
   * Creates an instance of AnnouncePositionCommand.
   * @param {Context} context - The application context.
   * @param {TextService} textService - The text service for mode checking.
   * @param {TextViewModel} textViewModel - The text view model.
   * @param {AudioService} audioService - The audio service.
   * @param {DisplayService} displayService - The display service for scope management.
   */
  public constructor(
    context: Context,
    textService: TextService,
    textViewModel: TextViewModel,
    audioService: AudioService,
    displayService: DisplayService,
  ) {
    super(context, textViewModel, audioService, textService, displayService);
  }

  /**
   * Executes the command to announce the current position.
   */
  protected run(): void {
    // Get current state
    const state = this.context.state;

    // On a layer, with no point where the reader is: a layer with no data, or
    // a ragged layer's empty series before the first move. Said as "Not in a
    // chart", this told a reader on the chart that they were not on it.
    if (state.type === 'trace' && state.empty) {
      this.answer(t('text.noDataHere'));
      return;
    }

    // Handle no data case
    if (state.empty || (state.type !== 'trace' && state.type !== 'figure')) {
      this.answer(t('text.notInChart'));
      return;
    }

    // Warn if text mode is off instead of announcing position
    if (this.textViewModel.warnIfTextOff()) {
      return;
    }

    // Multi-panel lobby: the position is which subplot is focused
    if (state.type === 'figure') {
      this.announceFigurePosition(state);
      return;
    }

    // The list is a sequence of observations. Neither a point's pan
    // nor the grid cell under the braille cursor identifies its position.
    if (state.text.pointInGroup) {
      this.answer(t('text.scatterPointPosition', state.text.pointInGroup));
      return;
    }

    if (state.text.cluster) {
      this.answer(`${clusterPosition(state.text.cluster)}, ${state.text.cluster.where}`);
      return;
    }

    // Grid mode: announce axis ranges without points
    if (state.text.gridPoints !== undefined && state.text.range && state.text.crossRange) {
      this.announceGridPosition(state);
      return;
    }

    // A tree: the place among the siblings the arrows walk, and the level.
    if (state.treePosition !== undefined) {
      this.announceTreePosition(state.treePosition);
      return;
    }

    const { x, y, rows, cols } = this.navigationPosition(state);

    // Check for special chart types
    const traceType = state.traceType;

    if (traceType === TraceType.BOX || traceType === TraceType.VIOLIN_BOX) {
      this.announceBoxplotPosition(state);
    } else if (traceType === TraceType.PIE) {
      this.announcePiePosition(state);
    } else if (traceType === TraceType.CANDLESTICK) {
      this.announceCandlestickPosition(state);
    } else if (
      traceType === TraceType.STACKED
      || traceType === TraceType.NORMALIZED
      || traceType === TraceType.DODGED
    ) {
      this.announceSegmentedBarPosition(state, x, cols);
    } else if (traceType === TraceType.SMOOTH || traceType === TraceType.VIOLIN_KDE) {
      if (rows > 1) {
        // Multi-violin plots: y=violin index, x=position within violin
        this.announceMultiViolinPosition(y, rows, x, cols);
      } else {
        // Single smooth/violin plot: 1D position within the curve
        this.announceSmoothPosition(x, cols);
      }
    } else if (traceType === TraceType.POLAR_AREA && state.dialAngle !== undefined) {
      this.announcePolarAreaPosition(state, state.dialAngle, x, y, rows, cols);
    } else if (
      (traceType === TraceType.LINE
        || traceType === TraceType.STEP
        || traceType === TraceType.RADAR
        || traceType === TraceType.POLAR_AREA
        || traceType === TraceType.PARALLEL
        || traceType === TraceType.BUMP
        || traceType === TraceType.ROC
        || traceType === TraceType.PR_CURVE
        || traceType === TraceType.PERCENTILE_BAND)
      && state.groupCount
      && state.groupCount > 1
    ) {
      // Check for multi plots (multiline, panel, layer, facet)
      // Multi-line plots: x=position in the line, y=line index
      // A step trace navigates identically — series on one axis, samples on
      // the other — so it wants the same announcement, not the generic 2-D one.
      this.announceMultiLinePosition(
        x,
        cols,
        y,
        rows,
        state.group,
        // A radar's rows are series around a circle, not lines along an axis.
        // Without this the announcement falls through to the generic 2-D one
        // -- "column 3 of 4, row 2 of 2" -- which drops the series name a
        // reader needs to know which outline they are tracing.
        traceType === TraceType.LINE
          ? t('text.seriesNounLine')
          : traceType === TraceType.PARALLEL
            ? t('text.seriesNounObservation')
            : traceType === TraceType.BUMP
              ? t('text.seriesNounCompetitor')
              : traceType === TraceType.ROC || traceType === TraceType.PR_CURVE
                ? t('text.seriesNounCurve')
                : traceType === TraceType.PERCENTILE_BAND
                  ? t('text.seriesNounQuantile')
                  : t('text.seriesNounSeries'),
      );
    } else if (traceType === TraceType.SCATTER) {
      // Scatter plot: use x/y for column/row position, but don't include 'Position' as it sounds weird
      this.announceScatter(x, y, rows, cols);
    } else if (this.is2DPlot(rows, cols) && state.categoriesRunDown) {
      // A chart drawn on its side: its grid's columns are the categories,
      // drawn one above another and walked with Up and Down, and its rows
      // lie across them. Read as the grid has them, Down from Denmark to
      // Latvia on a horizontal dumbbell chart went from "column 1 of 4" to
      // "column 2 of 4", and Right to the other end from "row 1 of 2" to
      // "row 2 of 2". The category is the row and the place along it the
      // column, as on any chart whose keys follow the drawing.
      this.announce2DPosition(y, x, cols, rows);
    } else if (this.is2DPlot(rows, cols) || this.hasStageOfMany(state)) {
      // Default position announcement
      this.announce2DPosition(x, y, rows, cols);
    } else if (rows > 1 && cols === 0) {
      // A row with nothing in it -- a gantt lane declared without an
      // interval -- has no column to name, but it is still a row of rows.
      this.announce1DPosition(y, rows);
    } else {
      this.announce1DPosition(x, cols);
    }
  }

  /**
   * Announces where a tree's node sits: its level, then its place among its
   * siblings, in its parent when it has one -- "Level 2 of 3, Position is 1
   * of 4 in Text". A tree of one level has no level to name. Terse gives the
   * two places as percentages, the way the 2-D announcement does.
   * @param position - The node's place, from the trace state
   */
  private announceTreePosition(position: NonNullable<NonEmptyTraceState['treePosition']>): void {
    const { index, count, level, levels, parent } = position;
    const percent = (at: number, of: number): string => percentText(of > 1 ? Math.round((at / (of - 1)) * 100) : 0, 0);

    if (this.textService.isTerse() || this.textService.isOff()) {
      this.answer(levels > 1
        ? `${percent(index, count)}, ${percent(level, levels)}`
        : percent(index, count));
      return;
    }
    const place = parent === undefined
      ? t('text.positionIs', { position: index + 1, total: count })
      : t('text.positionInSection', { position: index + 1, total: count, section: parent });
    this.answer(levels > 1
      ? [t('text.seriesOfTotal', { noun: t('text.level'), index: level + 1, total: levels }), place].join(', ')
      : place);
  }

  /**
   * Announces which subplot is focused at the multi-panel lobby.
   *
   * The lobby binds the position key and lists it in help, so it has to
   * answer with the position the figure state already carries rather than
   * refuse. Terse keeps the two numbers and drops the label word, the way the
   * trace-level readings keep the percentage and drop "Position is".
   * @param state - The populated figure state
   */
  private announceFigurePosition(state: Extract<FigureState, { empty: false }>): void {
    if (this.textService.isTerse() || this.textService.isOff()) {
      this.answer(t('text.indexOfSize', { index: state.index, size: state.size }));
    } else {
      this.answer(t('text.subplotOfSize', { index: state.index, size: state.size }));
    }
  }

  /**
   * The cursor's grid position: `x` of `cols` along the bars or samples, `y`
   * of `rows` across the groups.
   *
   * For most traces this is `audio.panning`, whose `x`/`cols` are the column
   * index and count. But panning is a stereo position, not an index contract
   * ({@link AudioState.panning}), and a horizontal bar chart swaps it so the
   * pan follows the bars down the page. Read as an index, that announced every
   * horizontal bar as "1 of 1" and a horizontal stacked bar's level as its
   * category. The braille state keeps `values[row][col]` normalised to the bar
   * axis whichever way the chart is drawn, so the bar family reads its position
   * from there -- the same route {@link announceBoxplotPosition} takes -- and
   * so do the traces that pan by where a point is drawn rather than by its
   * index: a radar by angle, a gantt by time, a sequence diagram by the lane
   * a message arrives at, a ROC curve by its x. A flow trace reads its
   * transposed braille grid, whose rows are its stages. A rug pans by where
   * its tick is drawn and brailles the ticks per bin, so it says which
   * observation the cursor is on in its state, and that is read instead.
   *
   * @param state - The active trace state
   * @returns The zero-based column and row, with their counts
   */
  private navigationPosition(
    state: NonEmptyTraceState,
  ): { x: number; y: number; rows: number; cols: number } {
    if (state.rugPosition !== undefined) {
      return { x: state.rugPosition.index, y: 0, rows: 1, cols: state.rugPosition.count };
    }
    if (GRID_FRAME_TRACES.has(state.traceType) && isGridBrailleState(state.braille)) {
      return {
        x: state.braille.col,
        y: state.braille.row,
        rows: state.braille.values.length,
        cols: state.braille.values[state.braille.row]?.length ?? 0,
      };
    }
    if (STAGE_FRAME_TRACES.has(state.traceType) && isGridBrailleState(state.braille)) {
      // Read the other way round: the braille row is the stage, the column
      // the reader is in, and the braille column the node within it.
      return {
        x: state.braille.row,
        y: state.braille.col,
        rows: state.braille.values[state.braille.row]?.length ?? 0,
        cols: state.braille.values.length,
      };
    }
    return state.audio.panning;
  }

  /**
   * Determines if the chart is a 2D plot based on rows and columns.
   *
   * A row of one column in a grid of several rows is still a place in two
   * dimensions -- a gantt lane with one task, a one-message lifeline -- and
   * announcing it as "1 of 1" dropped the row the reader was on.
   */
  private is2DPlot(rows: number, cols: number): boolean {
    return rows > 1 && cols > 0;
  }

  /**
   * Whether a flow trace has a column holding more than one node.
   *
   * Its rows are counted within the reader's own column, so a node alone in
   * one has a single row. On a chart whose other columns hold several, that
   * is still a column and a row: announced as "Position is 2 of 3", a single
   * source, or Electricity alone in the middle of Mermaid's sankey, read as a
   * place along a line beside nodes read by column and row. A chain, one
   * node to every column, has no rows anywhere and keeps the place along it.
   *
   * @param state - The active trace state
   * @returns True when some column of a flow trace holds two nodes or more
   */
  private hasStageOfMany(state: NonEmptyTraceState): boolean {
    return STAGE_FRAME_TRACES.has(state.traceType)
      && isGridBrailleState(state.braille)
      && state.braille.values.some(stage => stage.length > 1);
  }

  /**
   * Announces position for 1D plots.
   */
  private announce1DPosition(x: number, cols: number): void {
    const position = x + 1;
    const total = cols;

    if (this.textService.isTerse() || this.textService.isOff()) {
      const percent = cols > 1 ? Math.round((x / (cols - 1)) * 100) : 0;
      this.answer(percentText(percent, 0));
    } else {
      this.answer(t('text.positionIs', { position, total }));
    }
  }

  /**
   * Announces position for 2D plots (e.g., heatmaps).
   */
  private announce2DPosition(x: number, y: number, rows: number, cols: number): void {
    const colPos = x + 1;
    const rowPos = y + 1;

    if (this.textService.isTerse() || this.textService.isOff()) {
      const colPercent = cols > 1 ? Math.round((x / (cols - 1)) * 100) : 0;
      const rowPercent = rows > 1 ? Math.round((y / (rows - 1)) * 100) : 0;
      this.answer(`${percentText(colPercent, 0)}${listSeparator()}${percentText(rowPercent, 0)}`);
    } else {
      this.answer(
        t('text.positionIsColumnRow', { col: colPos, cols, row: rowPos, rows }),
      );
    }
  }

  /**
   * Announces position for grid navigation mode.
   * Shows axis ranges without the points list.
   */
  private announceGridPosition(state: NonEmptyTraceState): void {
    const { text } = state;
    const xRange = text.range!;
    const yRange = text.crossRange!;

    if (this.textService.isTerse()) {
      this.answer([
        t('text.rangeThrough', { min: xRange.min, max: xRange.max }),
        t('text.rangeThrough', { min: yRange.min, max: yRange.max }),
      ].join(', '));
    } else {
      const xLabel = text.main.label || 'x';
      const yLabel = text.cross?.label || 'y';
      this.answer([
        t('text.labelIsRange', { label: xLabel, min: xRange.min, max: xRange.max }),
        t('text.labelIsRange', { label: yLabel, min: yRange.min, max: yRange.max }),
      ].join(', '));
    }
  }

  /**
   * Announces position for boxplots with section information.
   * Uses braille state which normalizes box position regardless of orientation.
   *
   * The section is rendered as it was authored, the same as
   * {@link TextService} renders it for the per-point announcement (#830).
   * Lower-casing it here meant a reader who pressed the position key heard
   * "in minimum" for the section that had just announced itself as "Minimum".
   */
  private announceBoxplotPosition(state: NonEmptyTraceState): void {
    const section = state.text.section || '';
    const braille = state.braille as BoxBrailleState;

    // braille.row is always the box index (normalized for orientation)
    // braille.values is BoxPoint[] with length = number of boxes
    const boxIndex = braille.row;
    const totalBoxes = braille.values.length;
    const position = boxIndex + 1;

    if (this.textService.isTerse() || this.textService.isOff()) {
      const percent = totalBoxes > 1 ? Math.round((boxIndex / (totalBoxes - 1)) * 100) : 0;
      this.answer(`${percent}%, ${section}`);
    } else {
      this.answer(t('text.positionInSection', { position, total: totalBoxes, section }));
    }
  }

  /**
   * Announces position for candlestick charts with component information.
   * Uses braille state to get correct candle position.
   *
   * Verbatim for the same reason as {@link announceBoxplotPosition}. A
   * candlestick's sections are authored in lower case already, so this reads
   * the same either way today -- but the section belongs to the trace, and
   * the one place that decides its case should not be here.
   */
  private announceCandlestickPosition(state: NonEmptyTraceState): void {
    const section = state.text.section || '';
    const braille = state.braille as LineBrailleState;

    // braille.col is the candle index
    // braille.values is candleValues[segment][candle], so values[0].length = total candles
    const candleIndex = braille.col;
    const totalCandles = braille.values[0].length;
    const position = candleIndex + 1;

    if (this.textService.isTerse() || this.textService.isOff()) {
      const percent = totalCandles > 1 ? Math.round((candleIndex / (totalCandles - 1)) * 100) : 0;
      this.answer(`${percent}%, ${section}`);
    } else {
      this.answer(t('text.positionOfTotalWith', { position, total: totalCandles, detail: section }));
    }
  }

  /**
   * Announces where a pie slice sits on the dial, as clock positions.
   *
   * "Position is 2 of 3" says which slice; it does not say where it is, and a
   * pie's whole shape is where its slices are. A sighted colleague describing
   * one says "the big slice on the right", and until now there was no reading
   * that could meet that.
   *
   * The angles come from the braille state's magnitudes, the same route
   * {@link announceBoxplotPosition} takes for its own trace-specific data. A
   * slice's arc is its share of the sum of the absolute values — the circle
   * as drawn, matching what the percentages are of — accumulated in walking
   * order, clockwise, from the trace's `startAngle`: where the layer said its
   * first slice begins, and 12 o'clock when it said nothing (see
   * `MaidrLayer.startAngle`). The trace has already turned a counterclockwise
   * pie round, so the walk is clockwise here whichever way it was drawn.
   *
   * Clock positions rather than degrees because they are what people say out
   * loud. Rounded to the hour for the same reason: this is for orientation and
   * for matching someone else's description, not for measurement — the
   * percentage already carries the precise width.
   * @param state - The active trace state.
   */
  private announcePiePosition(state: NonEmptyTraceState): void {
    const braille = state.braille as BarBrailleState;
    const values = braille.values[0] ?? [];
    const col = braille.col;

    const magnitude = (value: number): number =>
      Number.isFinite(value) ? Math.abs(value) : 0;
    const basis = values.reduce((sum, value) => sum + magnitude(value), 0);
    const position = col + 1;
    const total = values.length;

    if (basis === 0) {
      // Nothing is drawn, so there is no dial to place anything on.
      this.answer(t('text.positionIs', { position, total }));
      return;
    }

    // Fractions of a turn from 12 o'clock. The start is kept in [0, 1) and
    // the end runs on past it: `toClockHour` reads hours modulo 12, so a slice
    // that straddles the top reads "from 11 o'clock to 1 o'clock" rather than
    // ending before it starts.
    const offset = (state.startAngle ?? 0) / 360;
    const before = values
      .slice(0, col)
      .reduce((sum, value) => sum + magnitude(value), 0);
    const start = ((offset + before / basis) % 1 + 1) % 1;
    const end = start + magnitude(values[col]) / basis;

    const startHour = toClockHour(start);
    const endHour = toClockHour(end);
    let where: string;
    if (Math.round((end - start) * 12) >= 12) {
      // A slice can be the whole dial -- a pie of one category, or one
      // category at 100%. Both ends then round to 12, and calling that a
      // point would be the exact opposite of what it is.
      //
      // A slice within half an hour of the full turn rounds the same way
      // without being the same thing: the slices beside it still occupy arc,
      // and "1 of 3, the whole circle" would contradict itself in one
      // sentence. Only a slice that is the entire basis gets the plain
      // reading.
      where = end - start >= 1 ? t('text.wholeCircle') : t('text.nearlyWholeCircle');
    } else if (startHour === endHour) {
      // A slice too thin to span an hour reads as a point rather than as a
      // range from a position to itself.
      where = t('text.atClockHour', { hour: startHour });
    } else {
      where = t('text.fromClockHourTo', { start: startHour, end: endHour });
    }

    if (this.textService.isTerse() || this.textService.isOff()) {
      this.answer(where);
    } else {
      this.answer(t('text.positionOfTotalWith', { position, total, detail: where }));
    }
  }

  /**
   * Announces where a polar area's wedge is: which wedge of how many, and the
   * clock position it is centred at.
   *
   * A polar area's wedges all take the same share of the dial, so what
   * places one is where it points, and the trace says that
   * (`dialAngle`). The centre rather than the two edges a pie's slice is
   * read by: a wedge of twelve is one hour wide and centred on its hour, and
   * read by its edges, rounded to the hour, the wedge drawn at 12 o'clock
   * was "from 12 o'clock to 1 o'clock". Rounded to the hour for the reason
   * {@link announcePiePosition} gives: this is for finding the wedge, not
   * for measuring it.
   *
   * A chart of several series names the series first, as a radar's
   * announcement does. Terse keeps the series' name, or its ordinal when it
   * has none, and the clock position, as a pie's terse reading keeps its
   * own.
   *
   * @param state - The active trace state
   * @param dialAngle - The wedge's centre, in degrees clockwise from 12 o'clock
   * @param x - The wedge's index along its series
   * @param y - The series' index
   * @param rows - How many series
   * @param cols - How many wedges the series has
   */
  private announcePolarAreaPosition(
    state: NonEmptyTraceState,
    dialAngle: number,
    x: number,
    y: number,
    rows: number,
    cols: number,
  ): void {
    // One wedge is the whole dial, and "at 12 o'clock" would call it a
    // direction.
    const where = cols === 1
      ? t('text.wholeCircle')
      : t('text.atClockHour', { hour: toClockHour(dialAngle / 360) });
    const multiSeries = state.groupCount !== undefined && state.groupCount > 1;
    const seriesPrefix = t('text.seriesOfTotal', {
      noun: t('text.seriesNounSeries'),
      index: y + 1,
      total: rows,
    });

    if (this.textService.isTerse() || this.textService.isOff()) {
      this.answer(multiSeries ? `${state.group ? state.group.value : seriesPrefix}, ${where}` : where);
      return;
    }

    const place = t('text.positionOfTotalWith', { position: x + 1, total: cols, detail: where });
    if (!multiSeries) {
      this.answer(place);
      return;
    }
    const clauses = [seriesPrefix];
    if (state.group) {
      clauses.push(t('text.labelIsValue', { label: state.group.label, value: state.group.value }));
    }
    clauses.push(place);
    this.answer(clauses.join(', '));
  }

  /**
   * Announces position for segmented bar charts (stacked, normalized, dodged).
   * Shows column position and the series the cursor is in.
   *
   * The series is named by the label every move names it by, which the trace
   * resolves: the layer's z label, or its own word for a series. A fixed
   * "Level" here called it something else on every chart -- "Grade is A" on
   * each move, then "Level is A" on P.
   */
  private announceSegmentedBarPosition(state: NonEmptyTraceState, x: number, cols: number): void {
    const series = state.text.z;
    const level = String(series?.value ?? '');
    const position = x + 1;
    const total = cols;

    if (this.textService.isTerse() || this.textService.isOff()) {
      const percent = cols > 1 ? Math.round((x / (cols - 1)) * 100) : 0;
      this.answer(`${percent}%, ${level}`);
    } else if (series === undefined) {
      this.answer(t('text.positionIs', { position, total }));
    } else {
      this.answer(t('text.positionOfTotalWith', {
        position,
        total,
        detail: t('text.labelIsValue', { label: series.label, value: level }),
      }));
    }
  }

  /**
   * Announces position for smooth/violin plots.
   * Treats as 1D plot - only announces position within the curve.
   */
  private announceSmoothPosition(
    posIndex: number,
    totalPos: number,
  ): void {
    // Smooth plots are 1D - just use position within the curve
    this.announce1DPosition(posIndex, totalPos);
  }

  /**
   * Announces position for multi-violin plots.
   * Shows which violin and position within that violin.
   */
  private announceMultiViolinPosition(
    violinIndex: number,
    totalViolins: number,
    posIndex: number,
    totalPos: number,
  ): void {
    const violinPos = violinIndex + 1;
    const pos = posIndex + 1;
    const violinPrefix = t('text.violinOfTotal', { index: violinPos, total: totalViolins });

    if (this.textService.isTerse() || this.textService.isOff()) {
      const posPercent = totalPos > 1 ? Math.round((posIndex / (totalPos - 1)) * 100) : 0;
      this.answer(`${violinPrefix}, ${percentText(posPercent, 0)}`);
    } else {
      this.answer([
        violinPrefix,
        t('text.positionIs', { position: pos, total: totalPos }),
      ].join(', '));
    }
  }

  /**
   * Announces position for multi-line plots.
   *
   * Lines are identified as "Line X of Y", not "Plot X of Y" — the whole
   * multiline chart is the plot; its members are lines. A step chart passes
   * "Series" instead, so the position announcement does not call something a
   * line when every other surface of the same chart calls it a step.
   *
   * Verbose spells out both the line's ordinal and its group name:
   * "Line 1 of 3, Group is Series 1, Position is 3 of 10". Terse keeps only
   * the shortest identity that still locates the cursor — the group name when
   * the data provides one, since it identifies the line better than an index
   * does, otherwise the ordinal — plus the position as a percentage:
   * "Series 1, 22%" or "Line 1 of 3, 22%".
   */
  private announceMultiLinePosition(
    posIndex: number,
    totalPos: number,
    lineIndex: number,
    totalLines: number,
    group?: { label: string; value: string },
    seriesNoun: string = t('text.seriesNounLine'),
  ): void {
    const linePos = lineIndex + 1;
    const pos = posIndex + 1;
    const linePrefix = t('text.seriesOfTotal', { noun: seriesNoun, index: linePos, total: totalLines });

    if (this.textService.isTerse() || this.textService.isOff()) {
      const posPercent = totalPos > 1 ? Math.round((posIndex / (totalPos - 1)) * 100) : 0;
      this.answer(`${group ? group.value : linePrefix}, ${percentText(posPercent, 0)}`);
    } else {
      const clauses = [linePrefix];
      if (group) {
        clauses.push(t('text.labelIsValue', { label: group.label, value: group.value }));
      }
      clauses.push(t('text.positionIs', { position: pos, total: totalPos }));
      this.answer(clauses.join(', '));
    }
  }

  /**
   * Announces position for 2D plots (e.g., heatmaps).
   */
  private announceScatter(x: number, y: number, rows: number, cols: number): void {
    const colPos = x + 1;
    const rowPos = y + 1;

    if (this.textService.isTerse() || this.textService.isOff()) {
      const colPercent = cols > 1 ? Math.round((x / (cols - 1)) * 100) : 0;
      const rowPercent = rows > 1 ? Math.round((y / (rows - 1)) * 100) : 0;
      this.answer(`${percentText(colPercent, 0)}${listSeparator()}${percentText(rowPercent, 0)}`);
    } else {
      this.answer(
        t('text.columnRowPosition', { col: colPos, cols, row: rowPos, rows }),
      );
    }
  }
}
