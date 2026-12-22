import type { NavigationSnapshot } from '@model/context';
import type { Trace } from '@model/plot';
import type { ScatterExclusion } from '@model/scatterGroups';
import type { AppendedPointInfo, LiveReaderModes } from '@service/liveData';
import type { AppStore } from '@state/store';
import type { Disposable } from '@type/disposable';
import type { Keys } from '@type/event';
import type { Maidr, NavigateCallback, NavigationTarget } from '@type/grammar';
import type { GridDivision } from '@type/navigation';
import { getPlotlyOverlayLayers } from '@adapters/plotly/normalizer';
import { Context } from '@model/context';
import { Figure } from '@model/plot';
import { startsInGrid } from '@model/scatterGrid';
import { AudioService } from '@service/audio';
import { AutoplayService } from '@service/autoplay';
import { BrailleService } from '@service/braille';
import { CandlestickDeltaService } from '@service/candlestickDelta';
import { ChatService } from '@service/chat';
import { CommandExecutor } from '@service/commandExecutor';
import { CommandPaletteService } from '@service/commandPalette';
import { DescriptionService } from '@service/description';
import { DisplayService } from '@service/display';
import { FormatterService } from '@service/formatter';
import { FrameFocusService } from '@service/frameFocus';
import { GoToExtremaService } from '@service/goToExtrema';
import { GridDivisionService } from '@service/gridDivision';
import { HelpService } from '@service/help';
import { HighContrastService } from '@service/highContrast';
import { HighlightService } from '@service/highlight';
import { HostGuardService } from '@service/hostGuard';
import { KeybindingService, Mousebindingservice, resolveOverrides } from '@service/keybinding';
import { appendedPointPosition, isAppendedPointFocused } from '@service/liveData';
import { MonitorService } from '@service/monitor';
import { NotificationService } from '@service/notification';
import { ObjectListService } from '@service/objectList';
import { ReviewService } from '@service/review';
import { RotorNavigationService } from '@service/rotor';
import { ScatterFilterService } from '@service/scatterFilter';
import { loadStoredGeneralSettings, SettingsService } from '@service/settings';
import { LocalStorageService } from '@service/storage';
import { TactileService } from '@service/tactile';
import { TactileConnectionService } from '@service/tactileConnection';
import { TextMode, TextService } from '@service/text';
import { setWebMcpEnabled } from '@service/webMcp';
import { BrailleViewModel } from '@state/viewModel/brailleViewModel';
import { CandlestickDeltaViewModel } from '@state/viewModel/candlestickDeltaViewModel';
import { ChatViewModel } from '@state/viewModel/chatViewModel';
import { CommandPaletteViewModel } from '@state/viewModel/commandPaletteViewModel';
import { DescriptionViewModel } from '@state/viewModel/descriptionViewModel';
import { DisplayViewModel } from '@state/viewModel/displayViewModel';
import { GoToExtremaViewModel } from '@state/viewModel/goToExtremaViewModel';
import { GridDivisionViewModel } from '@state/viewModel/gridDivisionViewModel';
import { HelpViewModel } from '@state/viewModel/helpViewModel';
import { ObjectListViewModel } from '@state/viewModel/objectListViewModel';
import { ViewModelRegistry } from '@state/viewModel/registry';
import { ReviewViewModel } from '@state/viewModel/reviewViewModel';
import { RotorNavigationViewModel } from '@state/viewModel/rotorNavigationViewModel';
import { ScatterFilterViewModel } from '@state/viewModel/scatterFilterViewModel';
import { SettingsViewModel } from '@state/viewModel/settingsViewModel';
import { TactileConnectionViewModel } from '@state/viewModel/tactileConnectionViewModel';
import { TextViewModel } from '@state/viewModel/textViewModel';
import { Scope } from '@type/event';
import { canInspectPoints } from '@type/navigation';
import { DEFAULT_SETTINGS } from '@type/settings';
import { t } from '@util/i18n';
import { createLobbyObserver, createNavigateObserver } from '@util/navigateObserver';
import { resolveSubplotLayout } from '@util/subplotLayout';
import { Svg } from '@util/svg';

/** The scopes from which a keyboard move to another data point is possible. */
const NAVIGABLE_SCOPES: ReadonlySet<Scope> = new Set<Scope>([
  Scope.SUBPLOT,
  Scope.TRACE,
  Scope.GRID_CELL,
  Scope.CANDLESTICK_DELTA,
]);

/**
 * The scopes from which a command asked for on the reader's behalf runs: the
 * navigable ones, and the braille field. A braille reader reads and moves
 * through the chart from that field, and its keymap binds the toggles,
 * autoplay and moves they would ask an agent for -- turning braille off among
 * them. Every other scope is a dialog, a text field or a label chord the
 * reader is operating, and a command run under it would switch the keyboard
 * scope out from beneath them.
 */
const COMMAND_SCOPES: ReadonlySet<Scope> = new Set<Scope>([...NAVIGABLE_SCOPES, Scope.BRAILLE]);

/**
 * The moves whose keys -- the arrows, bare or with the modifier -- also stop
 * autoplay: every keymap that binds them binds `STOP_AUTOPLAY` to the same
 * keys, ahead of the move. One run for the reader stops it the same way.
 */
const MOVES_THAT_STOP_AUTOPLAY: ReadonlySet<string> = new Set<string>([
  'MOVE_UP',
  'MOVE_DOWN',
  'MOVE_LEFT',
  'MOVE_RIGHT',
  'MOVE_TO_TOP_EXTREME',
  'MOVE_TO_BOTTOM_EXTREME',
  'MOVE_TO_LEFT_EXTREME',
  'MOVE_TO_RIGHT_EXTREME',
]);

/**
 * What a reader had in a chart when they left it: where they were and the
 * modes they had set. Captured before the controller is disposed on
 * focus-out and handed to the one built on the next focus-in, so a reader
 * who Tabs to another control and back picks up where they left off.
 */
export interface ControllerSession {
  /** The reader's position, or null when they never moved from the start. */
  navigation: NavigationSnapshot | null;
  /** The categories they left out of each scatter plot. */
  scatterExclusions: readonly ScatterExclusion[];
  textMode: TextMode;
  soundOn: boolean;
  brailleOn: boolean;
  /** The grid size the reader chose on each layer, null where they chose none. */
  gridDivisions: (GridDivision | null)[];
  /** Whether scatter plots start in grid navigation, as they last chose. */
  startsInGrid: boolean;
  /** The grid cell they were in, or null outside grid navigation. */
  gridCell: { row: number; col: number } | null;
}

/**
 * The elements a chart is drawn in: its own element and, for Plotly, the
 * layers drawn over it outside that element.
 *
 * @param plot - The element MAIDR made focusable around the chart
 * @returns The chart's elements, its own first
 */
function chartRoots(plot: HTMLElement): Element[] {
  return [plot, ...getPlotlyOverlayLayers(plot)];
}

/**
 * Builds a chart's model and lays out its panels, with every selector and
 * panel lookup resolved inside the {@link chartRoots | chart}. Another chart
 * on the page that shares its ids or its selectors is out of reach.
 *
 * @param maidr - The chart's data
 * @param plot - The element MAIDR made focusable around the chart
 * @param exclusions - What the reader had left out of its scatter plots
 * @returns The laid-out figure
 */
function buildFigure(maidr: Maidr, plot: HTMLElement, exclusions: readonly ScatterExclusion[]): Figure {
  const roots = chartRoots(plot);
  const figure = Svg.withQueryRoots(roots, () => new Figure(maidr));
  figure.applyLayout(resolveSubplotLayout(figure.subplots, roots));
  figure.restoreScatterExclusions(exclusions);
  return figure;
}

/**
 * Main controller class that orchestrates all services, view models, and interactions for the MAIDR application.
 */
export class Controller implements Disposable {
  // Mutable: replaced in place on live data updates (see updateData).
  private figure: Figure;
  private readonly context: Context;

  private readonly displayService: DisplayService;
  private readonly notificationService: NotificationService;
  private readonly settingsService: SettingsService;
  private readonly formatterService: FormatterService;
  private readonly frameFocusService: FrameFocusService;
  private readonly hostGuardService: HostGuardService;

  private readonly audioService: AudioService;
  private readonly brailleService: BrailleService;
  private readonly candlestickDeltaService: CandlestickDeltaService;
  private readonly goToExtremaService: GoToExtremaService;
  private readonly gridDivisionService: GridDivisionService;
  private readonly objectListService: ObjectListService;
  private readonly scatterFilterService: ScatterFilterService;
  private readonly textService: TextService;
  private readonly reviewService: ReviewService;
  private readonly rotorNavigationService: RotorNavigationService;

  private readonly autoplayService: AutoplayService;
  private readonly highContrastService: HighContrastService;
  private readonly monitorService: MonitorService;
  private readonly highlightService: HighlightService;
  private readonly tactileService: TactileService;
  private readonly descriptionService: DescriptionService;
  private readonly helpService: HelpService;
  private readonly chatService: ChatService;

  private readonly textViewModel: TextViewModel;
  private readonly brailleViewModel: BrailleViewModel;
  private readonly candlestickDeltaViewModel: CandlestickDeltaViewModel;
  private readonly goToExtremaViewModel: GoToExtremaViewModel;
  private readonly gridDivisionViewModel: GridDivisionViewModel;
  private readonly objectListViewModel: ObjectListViewModel;
  private readonly reviewViewModel: ReviewViewModel;
  private readonly descriptionViewModel: DescriptionViewModel;
  private readonly displayViewModel: DisplayViewModel;
  private readonly helpViewModel: HelpViewModel;
  private readonly tactileConnectionService: TactileConnectionService;
  private readonly tactileConnectionViewModel: TactileConnectionViewModel;
  private readonly chatViewModel: ChatViewModel;
  private readonly scatterFilterViewModel: ScatterFilterViewModel;
  private readonly settingsViewModel: SettingsViewModel;
  /** Hands a trace's moves to the host, when the chart asks for them. */
  private navigateCallback: NavigateCallback | null = null;
  private readonly rotorNavigationViewModel: RotorNavigationViewModel;
  private readonly commandPaletteViewModel: CommandPaletteViewModel;

  private readonly keybinding: KeybindingService;
  private readonly mousebinding: Mousebindingservice;
  /**
   * Carries `Context`'s scope changes to this chart's keybinding service,
   * which applies them while the reader is in this chart.
   */
  private readonly scopeSubscription: Disposable;
  private readonly agentToolsSubscription: Disposable;
  /** Draws the highlight again each time high contrast repaints the chart. */
  private readonly highContrastRepaintSubscription: Disposable;
  private readonly commandExecutor: CommandExecutor;
  private readonly viewModelRegistry: ViewModelRegistry;

  /** The session this controller was built to resume, until {@link resume} runs. */
  private pendingSession: ControllerSession | null;
  /** Whether the reader's position was put back from {@link pendingSession}. */
  private readonly positionResumed: boolean;

  /**
   * Initializes the controller with all necessary services, view models, and bindings.
   * @param maidr - The MAIDR configuration object containing plot data and settings
   * @param plot - The HTML element containing the plot to be made accessible
   * @param store - The Redux store instance for this plot's state management
   * @param session - What the reader had when they last left this chart, to
   *   put back before anything is built on the model
   */
  public constructor(
    maidr: Maidr,
    plot: HTMLElement,
    store: AppStore,
    session: ControllerSession | null = null,
  ) {
    this.viewModelRegistry = new ViewModelRegistry();
    this.figure = buildFigure(maidr, plot, session?.scatterExclusions ?? []);
    this.context = new Context(this.figure);
    // Before any service reads the position: the audio mode and the display's
    // focus stack are both taken from the level the reader is on. A figure
    // whose shape changed while they were away starts over.
    this.positionResumed = session?.navigation != null
      && this.context.resumeNavigation(session.navigation);
    this.pendingSession = session;

    this.notificationService = new NotificationService();
    this.formatterService = new FormatterService(maidr);
    this.frameFocusService = new FrameFocusService(plot);
    this.textService = new TextService(
      this.notificationService,
      this.formatterService,
      () => this.keybinding?.inspectShortcut,
    );
    this.displayService = new DisplayService(this.context, plot, this.textService);
    this.settingsService = new SettingsService(
      new LocalStorageService(),
      this.displayService,
      { hoverMode: maidr.hoverMode },
    );
    // The WebMCP tools are shared by every chart on the page and outlive this
    // controller, so the setting is handed to them rather than observed: one
    // call registers or removes them at once, whichever chart it came from.
    this.agentToolsSubscription = this.settingsService.onChange((event) => {
      const enabled = event.newSettings.general.agentTools;
      if (enabled !== event.oldSettings.general.agentTools) {
        setWebMcpEnabled(enabled);
      }
    });
    this.audioService = new AudioService(this.notificationService, this.settingsService, this.context.state);
    this.monitorService = new MonitorService(
      maidr.live === true,
      this.audioService,
      this.textService,
      this.notificationService,
    );

    this.brailleService = new BrailleService(
      this.context,
      this.notificationService,
      this.displayService,
      this.settingsService,
    );
    this.goToExtremaService = new GoToExtremaService(
      this.context,
      this.displayService,
    );
    this.objectListService = new ObjectListService(
      this.context,
      this.displayService,
      this.formatterService,
      this.notificationService,
    );
    this.reviewService = new ReviewService(
      this.notificationService,
      this.displayService,
      this.textService,
    );

    this.autoplayService = new AutoplayService(
      this.context,
      this.notificationService,
      this.settingsService,
      this.audioService,
    );
    this.highContrastService = new HighContrastService(
      this.settingsService,
      this.notificationService,
      this.displayService,
      this.figure,
      this.context,
      () => getPlotlyOverlayLayers(this.displayService.plot),
    );
    this.highlightService = new HighlightService(
      this.settingsService,
      () => chartRoots(this.displayService.plot),
    );
    this.highContrastRepaintSubscription = this.highContrastService.onDidRepaint(
      () => this.highlightService.redraw(),
    );
    this.tactileService = new TactileService(
      this.displayService,
      this.brailleService,
      this.notificationService,
      this.textService,
      this.figure,
    );
    // Before the description service, which needs it: picking a layer from the
    // description dialog has to hand the rotor back to data mode the way a
    // PageUp step does.
    this.rotorNavigationService = new RotorNavigationService(
      this.context,
      this.textService,
      this.notificationService,
    );
    this.gridDivisionService = new GridDivisionService(
      this.context,
      this.displayService,
      this.rotorNavigationService,
      this.textService,
      this.notificationService,
      this.audioService,
      this.settingsService,
    );
    this.descriptionService = new DescriptionService(
      this.context,
      this.displayService,
      this.rotorNavigationService,
      this.formatterService,
    );
    this.helpService = new HelpService(this.context, this.displayService, this.settingsService);
    this.tactileConnectionService = new TactileConnectionService(this.displayService, this.notificationService);
    this.chatService = new ChatService(
      this.displayService,
      this.textService,
      maidr,
      () => chartRoots(this.displayService.plot),
    );

    this.textViewModel = new TextViewModel(
      store,
      this.textService,
      this.notificationService,
      this.autoplayService,
      this.audioService,
    );
    this.brailleViewModel = new BrailleViewModel(store, this.brailleService);
    this.goToExtremaViewModel = new GoToExtremaViewModel(
      store,
      this.goToExtremaService,
      this.context,
      this.formatterService,
    );
    this.gridDivisionViewModel = new GridDivisionViewModel(store, this.gridDivisionService);
    this.objectListViewModel = new ObjectListViewModel(store, this.objectListService);
    this.reviewViewModel = new ReviewViewModel(store, this.reviewService);
    this.descriptionViewModel = new DescriptionViewModel(store, this.descriptionService);
    this.displayViewModel = new DisplayViewModel(store, this.displayService, this.audioService);
    this.helpViewModel = new HelpViewModel(store, this.helpService);
    this.tactileConnectionViewModel = new TactileConnectionViewModel(store, this.tactileConnectionService);
    this.settingsViewModel = new SettingsViewModel(store, this.settingsService, this.helpService);

    this.rotorNavigationViewModel = new RotorNavigationViewModel(
      store,
      this.rotorNavigationService,
    );
    this.candlestickDeltaService = new CandlestickDeltaService(
      this.context,
      this.notificationService,
      this.displayService,
      this.rotorNavigationService,
    );
    // Runtime-created virtual traces are not covered by registerObservers(),
    // so the delta service wires the same observer set itself on creation.
    this.candlestickDeltaService.setObserverWirer((trace) => {
      trace.addObserver(this.audioService);
      trace.addObserver(this.brailleService);
      trace.addObserver(this.textService);
      trace.addObserver(this.reviewService);
      trace.addObserver(this.highlightService);
      trace.addObserver(this.tactileService);
    });
    this.candlestickDeltaViewModel = new CandlestickDeltaViewModel(
      store,
      this.candlestickDeltaService,
      this.notificationService,
    );
    this.scatterFilterService = new ScatterFilterService(
      this.context,
      this.displayService,
      this.rotorNavigationService,
      this.notificationService,
      trace => this.observeTrace(trace),
    );
    this.scatterFilterViewModel = new ScatterFilterViewModel(store, this.scatterFilterService);
    this.chatViewModel = new ChatViewModel(
      store,
      this.chatService,
      this.audioService,
    );

    const commandPaletteService = new CommandPaletteService(
      this.context,
      this.displayService,
    );
    this.commandPaletteViewModel = new CommandPaletteViewModel(
      store,
      commandPaletteService,
    );

    this.keybinding = new KeybindingService({
      context: this.context,

      audioService: this.audioService,
      autoplayService: this.autoplayService,
      brailleService: this.brailleService,
      candlestickDeltaService: this.candlestickDeltaService,
      displayService: this.displayService,
      goToExtremaService: this.goToExtremaService,
      highContrastService: this.highContrastService,
      highlightService: this.highlightService,
      monitorService: this.monitorService,
      notificationService: this.notificationService,
      rotorNavigationService: this.rotorNavigationService,
      settingsService: this.settingsService,
      tactileService: this.tactileService,
      textService: this.textService,

      brailleViewModel: this.brailleViewModel,
      candlestickDeltaViewModel: this.candlestickDeltaViewModel,
      chatViewModel: this.chatViewModel,
      commandPaletteViewModel: this.commandPaletteViewModel,
      descriptionViewModel: this.descriptionViewModel,
      goToExtremaViewModel: this.goToExtremaViewModel,
      gridDivisionViewModel: this.gridDivisionViewModel,
      objectListViewModel: this.objectListViewModel,
      helpViewModel: this.helpViewModel,
      reviewViewModel: this.reviewViewModel,
      scatterFilterViewModel: this.scatterFilterViewModel,
      settingsViewModel: this.settingsViewModel,
      tactileConnectionViewModel: this.tactileConnectionViewModel,
      textViewModel: this.textViewModel,
      rotorNavigationViewModel: this.rotorNavigationViewModel,
    });
    this.mousebinding = new Mousebindingservice(
      {
        context: this.context,

        audioService: this.audioService,
        autoplayService: this.autoplayService,
        brailleService: this.brailleService,
        candlestickDeltaService: this.candlestickDeltaService,
        displayService: this.displayService,
        goToExtremaService: this.goToExtremaService,
        highContrastService: this.highContrastService,
        highlightService: this.highlightService,
        monitorService: this.monitorService,
        notificationService: this.notificationService,
        rotorNavigationService: this.rotorNavigationService,
        settingsService: this.settingsService,
        tactileService: this.tactileService,
        textService: this.textService,

        brailleViewModel: this.brailleViewModel,
        candlestickDeltaViewModel: this.candlestickDeltaViewModel,
        chatViewModel: this.chatViewModel,
        commandPaletteViewModel: this.commandPaletteViewModel,
        descriptionViewModel: this.descriptionViewModel,
        goToExtremaViewModel: this.goToExtremaViewModel,
        gridDivisionViewModel: this.gridDivisionViewModel,
        objectListViewModel: this.objectListViewModel,
        helpViewModel: this.helpViewModel,
        reviewViewModel: this.reviewViewModel,
        scatterFilterViewModel: this.scatterFilterViewModel,
        settingsViewModel: this.settingsViewModel,
        tactileConnectionViewModel: this.tactileConnectionViewModel,
        textViewModel: this.textViewModel,
        rotorNavigationViewModel: this.rotorNavigationViewModel,
      },
      this.settingsService,
      this.displayService,
    );

    this.commandExecutor = new CommandExecutor(
      {
        context: this.context,

        audioService: this.audioService,
        autoplayService: this.autoplayService,
        brailleService: this.brailleService,
        candlestickDeltaService: this.candlestickDeltaService,
        displayService: this.displayService,
        goToExtremaService: this.goToExtremaService,
        highContrastService: this.highContrastService,
        highlightService: this.highlightService,
        monitorService: this.monitorService,
        notificationService: this.notificationService,
        rotorNavigationService: this.rotorNavigationService,
        settingsService: this.settingsService,
        tactileService: this.tactileService,
        textService: this.textService,

        brailleViewModel: this.brailleViewModel,
        candlestickDeltaViewModel: this.candlestickDeltaViewModel,
        chatViewModel: this.chatViewModel,
        commandPaletteViewModel: this.commandPaletteViewModel,
        descriptionViewModel: this.descriptionViewModel,
        goToExtremaViewModel: this.goToExtremaViewModel,
        gridDivisionViewModel: this.gridDivisionViewModel,
        objectListViewModel: this.objectListViewModel,
        helpViewModel: this.helpViewModel,
        reviewViewModel: this.reviewViewModel,
        scatterFilterViewModel: this.scatterFilterViewModel,
        settingsViewModel: this.settingsViewModel,
        tactileConnectionViewModel: this.tactileConnectionViewModel,
        textViewModel: this.textViewModel,
        rotorNavigationViewModel: this.rotorNavigationViewModel,
      },
    );

    // Inject command execution callback into CommandPaletteViewModel (deferred due to circular dependency)
    this.commandPaletteViewModel.setExecuteCommandCallback(
      commandKey => this.commandExecutor.executeCommand(commandKey),
    );

    this.registerViewModels();
    this.navigateCallback = maidr.onNavigate ?? null;
    this.registerObservers();
    // The model decides which scope the reader is in; the keybinding service
    // applies it to hotkeys-js. Each chart's service owns its own bindings,
    // and the page's one hotkeys-js scope belongs to the chart the reader
    // entered last. `Context` announces the change and this hands it over,
    // so the model never reaches for the keyboard library itself.
    this.scopeSubscription = this.context.onScopeChange(
      scope => this.keybinding.setScope(scope),
    );
    this.settingsService.addObserver(this.keybinding);
    this.mousebinding.registerEvents();
    // The one key it would keep from the page is let through when the reader
    // has bound it to something here; the keymap is asked at key time.
    this.hostGuardService = new HostGuardService(plot, event => this.keybinding.isBound(event));

    // The modes are the reader's choices, not the position's, so they come
    // back even when the position could not.
    if (session !== null) {
      this.textViewModel.restoreMode(session.textMode);
      this.audioService.setOn(session.soundOn);
      this.context.restoreGridDivisions(session.gridDivisions);
      this.context.setStartsInGrid(session.startsInGrid);
      if (this.positionResumed) {
        this.context.restoreGridCell(session.gridCell);
      }
    }

    // Last, because registering hands this chart the page's keyboard: a
    // constructor that threw after it would leave a controller nobody holds,
    // and so nobody can dispose, with its keys still acting.
    this.keybinding.register(
      this.context.scope,
      resolveOverrides(this.settingsService.loadSettings().general.keybindings),
    );
  }

  /**
   * Captures what the reader has in this chart, for the controller built when
   * they come back to it.
   *
   * @returns The reader's position and modes
   */
  public captureSession(): ControllerSession {
    const navigation = this.context.captureNavigation();
    // A reader who never left the start has no position to resume, and so
    // meets the initial instruction again.
    const moved = navigation !== null
      && !(navigation.figureEntry && navigation.subplotEntry && navigation.traceEntry);
    return {
      navigation: moved ? navigation : null,
      gridDivisions: this.context.captureGridDivisions(),
      startsInGrid: this.context.startsInGrid,
      gridCell: this.context.gridCell,
      scatterExclusions: this.figure.scatterExclusions,
      textMode: this.textService.currentMode,
      soundOn: this.audioService.isOn,
      brailleOn: this.brailleService.isEnabled,
    };
  }

  /**
   * Picks up where the reader left off: reopens braille if it was open and
   * announces the point they are back on, the way a move to it would.
   *
   * Runs once, on the focus-in that built this controller, in place of the
   * initial instruction -- a reader coming back needs to know where they are,
   * not how to start.
   *
   * @returns False when there is no position to resume, and the caller shows
   *   the initial instruction instead
   */
  public resume(): boolean {
    const session = this.pendingSession;
    this.pendingSession = null;
    if (session === null) {
      return false;
    }
    // Braille comes back even without a position: it can be opened on the
    // first point, before any move.
    const state = this.context.state;
    if (session.brailleOn && state.type === 'trace' && !this.brailleService.isEnabled) {
      this.brailleViewModel.toggle(state);
    }
    if (!this.positionResumed) {
      return false;
    }
    this.context.notifyStateUpdate();
    return true;
  }

  /**
   * Plays the cue that tells a reader who tabbed, clicked or tapped into a
   * chart that it is now active.
   */
  public playActivationCue(): void {
    this.audioService.playChartActivateTone();
  }

  /**
   * Displays the initial instruction in the text view without announcing it to screen readers.
   */
  public showInitialInstructionInText(): void {
    const text = this.displayService.getInstruction(false);
    // Keep initial instruction visual-only; enable announce later on first nav update
    this.textViewModel.setAnnounce(false);
    this.textViewModel.update(text);
  }

  /**
   * Moves the reader to a position the host chose -- the mark a sighted user
   * clicked in the host's own chart.
   *
   * The target is checked before anything is touched: a position the figure
   * does not have is refused with the delta layer, the grid cell and the rotor
   * mode all exactly as they were. Only then are the modes that re-route the
   * arrow keys left, the way a data update leaves them -- the candlestick delta
   * layer closed silently, a rotor mode (grid, point, intersection) reset to
   * data mode, since the target is spelled in the trace's data coordinates and
   * would land somewhere else read through a mode's own cursor -- and the
   * model does the move and announces the landing point once.
   *
   * @param target - The layer and the cell or data point to land on
   * @returns True when the cursor moved there; false leaves everything as it was
   */
  public navigateTo(target: NavigationTarget): boolean {
    if (!this.context.canNavigateTo(target)) {
      return false;
    }
    if (this.candlestickDeltaService.isActive) {
      this.candlestickDeltaService.deactivate({ silent: true });
    }
    if (this.context.scope === Scope.GRID_CELL) {
      this.autoplayService.stop();
      this.context.active.runSilently(() => this.context.exitGridCell());
    }
    this.rotorNavigationService.resetToDataMode();
    return this.context.navigateTo(target);
  }

  /**
   * Whether the reader is somewhere a keyboard move to another point is not
   * available -- a MAIDR dialog (chat, settings, help, the command palette,
   * go-to-extreme, the object list), the braille or review field, or a label
   * chord.
   *
   * {@link navigateTo} leaves only the modes that re-route the arrow keys
   * (grid cell, candlestick delta, rotor); it does not close a dialog, and a
   * move made under one switches the keyboard scope out from beneath it. A
   * caller acting on its own schedule, such as an in-browser agent, asks this
   * first.
   *
   * @returns True while such a scope is active
   */
  public isNavigationBlocked(): boolean {
    return !NAVIGABLE_SCOPES.has(this.context.scope);
  }

  /**
   * Runs one of the reader's commands for a caller acting on its own
   * schedule, such as an in-browser agent.
   *
   * Goes through the executor the command palette uses, in the scope the
   * reader is in, so it does what their key would do there -- an arrow move
   * stops autoplay first, as the arrow keys do -- and nothing where that key
   * does nothing.
   *
   * @param command - The keymap's name for the command
   * @returns `now` when it ran, `unavailable` when the reader's scope has no
   *   key for it or the key would silently do nothing there, and `blocked`
   *   while {@link isCommandBlocked}
   */
  public runCommand(command: Keys): 'now' | 'unavailable' | 'blocked' {
    if (this.isCommandBlocked()) {
      return 'blocked';
    }
    if (!this.commandExecutor.canExecute(command) || this.doesNothingHere(command)) {
      return 'unavailable';
    }
    // Before the move, as the key does: autoplay still running would carry on
    // from where the move lands, and keep its point from being announced.
    if (this.autoplayService.isPlaying && MOVES_THAT_STOP_AUTOPLAY.has(command)) {
      this.commandExecutor.executeCommand('STOP_AUTOPLAY' as Keys);
    }
    this.commandExecutor.executeCommand(command);
    return 'now';
  }

  /**
   * Whether a command the reader's scope binds would do nothing at all where
   * they are, and say nothing: Enter without a scatter group, or Escape on a
   * figure of one panel, which has no overview to return to. Answered as
   * unavailable rather than run, so a caller is not told it happened.
   *
   * @param command - The keymap's name for the command
   * @returns True when its key would be a silent no-op here
   */
  private doesNothingHere(command: string): boolean {
    switch (command) {
      case 'ENTER_GRID_CELL':
        return !canInspectPoints(this.context.active);
      case 'MOVE_TO_SUBPLOT_CONTEXT':
        return !this.context.isMultiPanel;
      default:
        return false;
    }
  }

  /**
   * Whether the reader is in a MAIDR dialog, a text field or a label chord,
   * where {@link runCommand} refuses.
   *
   * Unlike {@link isNavigationBlocked}, the braille field does not count: it
   * is where a braille reader reads the chart from, and its own keymap
   * decides which commands run there.
   *
   * @returns True while such a scope is active
   */
  public isCommandBlocked(): boolean {
    return !COMMAND_SCOPES.has(this.context.scope);
  }

  /**
   * The reader's modes, read without changing or announcing anything.
   *
   * @returns What the palette's toggles and autoplay keys would change
   */
  public getModes(): LiveReaderModes {
    return {
      text: this.textService.currentMode,
      sound: this.audioService.isOn,
      braille: this.brailleService.isEnabled,
      highContrast: this.settingsService.loadSettings().general.highContrastMode,
      monitor: this.monitorService.isEnabled,
      autoplay: this.autoplayService.isPlaying,
      navigationMode: this.rotorNavigationService.getModeKey(),
    };
  }

  /**
   * The modes a controller built from a session would have once it resumed,
   * for a caller asking while no controller is alive.
   *
   * Monitoring and autoplay are not carried over, so a new controller always
   * starts them off. Of the rotor's modes only the grid is, which a scatter
   * plot also starts in; high contrast is a saved setting. Braille comes back
   * where {@link resume} reopens it: on
   * the reader's point, or, with no point to return to, on the first layer a
   * one-panel figure starts on -- not on the overview of several panels.
   *
   * @param session - What the reader had when they left, or `null`
   * @param maidr - The data the next controller is built from
   * @returns The modes the next controller starts with
   */
  public static startingModes(session: ControllerSession | null, maidr: Maidr): LiveReaderModes {
    const highContrast = loadStoredGeneralSettings(new LocalStorageService()).highContrastMode;
    // Counted as `Figure.size` counts them: more than one opens on the overview.
    const panels = maidr.subplots.reduce((sum, row) => sum + row.length, 0);
    const first = maidr.subplots[0]?.[0]?.layers[0];
    const inGrid = session?.navigation
      ? session.gridCell !== null
      : panels === 1 && first !== undefined && (session?.startsInGrid ?? true) && startsInGrid(first);
    return {
      text: session?.textMode ?? TextMode.VERBOSE,
      sound: session?.soundOn ?? true,
      braille: session?.brailleOn === true && (session.navigation !== null || panels <= 1),
      highContrast: typeof highContrast === 'boolean' ? highContrast : DEFAULT_SETTINGS.general.highContrastMode,
      monitor: false,
      autoplay: false,
      navigationMode: inGrid ? 'grid' : 'data',
    };
  }

  /**
   * The text the reader's screen reader last spoke for their position -- the
   * point, its axis labels and values -- as the text mode renders it.
   *
   * Read-only: asking changes nothing and announces nothing.
   *
   * @returns The position text, or `null` before the reader has landed on a
   *   data point
   */
  public getPositionText(): string | null {
    return this.textService.getCoordinateText();
  }

  /**
   * Initialize high contrast mode if enabled in settings.
   * Call this after the Controller is fully set up and will persist (not the throwaway init).
   */
  public initializeHighContrast(): void {
    this.highContrastService.initializeHighContrast();
  }

  /**
   * Suspend high contrast mode visually (restore original colors).
   * Call this on blur to return the chart to its original appearance.
   */
  public suspendHighContrast(): void {
    this.highContrastService.suspendHighContrast();
  }

  /**
   * Replaces the chart data in place (live/realtime update).
   *
   * Rebuilds the model layer (Figure/Subplot/Trace) from the new data while
   * preserving the user's navigation position, then rewires all observers.
   * Services, view models, and keybindings are untouched, so the update is
   * cheap enough for streaming scenarios.
   *
   * The swap itself is silent while the reader stays where they were; when
   * monitor mode is enabled and the update appended a point, that point is
   * sonified and announced without moving the user's position. A
   * replacement that cannot keep them there -- the new data no longer has
   * their point, so they were clamped to the nearest, or its layers changed,
   * so they start over -- announces where they now are, as a move would.
   *
   * @param maidr - The complete replacement MAIDR config (caller-owned copy)
   * @param appended - Location of the newly appended point, for appendData updates
   */
  public updateData(maidr: Maidr, appended?: AppendedPointInfo): void {
    // The virtual delta layer is derived from the current model; a data
    // update rebuilds the figure underneath it, so close it first to keep
    // the navigation stack and keyboard scope consistent.
    if (this.candlestickDeltaService.isActive) {
      this.candlestickDeltaService.deactivate({ silent: true });
      this.notificationService.notify(t('notification.deltaClosedByUpdate'));
    }

    // A sweep belongs to the old list. It must not advance the rebuilt chart.
    if (this.context.scope === Scope.GRID_CELL) {
      this.autoplayService.stop();
    }

    // A rotor mode is an index on the service but a flag on the trace, and the
    // swap below replaces every trace. Reset while the current trace is still
    // active so its flag is cleared with it; otherwise the rotor would keep
    // routing arrow keys into a mode the rebuilt trace never entered.
    // The grid cell is kept apart: it is not a position of the row and column
    // cursor, which the swap restores.
    const { gridCell } = this.context;
    this.rotorNavigationService.resetToDataMode();

    // Ordering is load-bearing: the sliding-window shift must be resolved
    // against the OLD figure (the user's current position) before the swap,
    // while announceAppendedPoint below runs against the NEW figure.
    const activeColShift = this.resolveActiveColShift(appended);
    const activeRowShift = this.resolveActiveRowShift(appended);
    // Where the reader was, to tell them if a replacement moved them.
    const before = this.context.captureNavigation();
    // The outline is a copy of the mark it is on, and the selectors name the
    // marks by what they are: built with it in place, a bar layer of twelve
    // bars found thirteen and outlined none. Drawn again below.
    this.highlightService.clear();

    const { scatterExclusions } = this.figure;
    this.figure = this.context.replaceFigure(
      () => buildFigure(maidr, this.displayService.plot, scatterExclusions),
      { activeColShift, activeRowShift },
    );
    if (before !== null && !before.traceEntry) {
      this.context.restoreGridCell(gridCell);
    }

    this.highContrastService.setFigure(this.figure);
    this.tactileService.setFigure(this.figure);
    this.formatterService.refresh(maidr);
    this.chatService.updateData(maidr);
    this.monitorService.setLive(maidr.live === true);
    this.navigateCallback = maidr.onNavigate ?? null;
    this.registerObservers();

    // `traceEntry` stays true until the reader's first move: before it no
    // point is outlined, and none is drawn here.
    const wasOnPoint = before !== null && !before.traceEntry;
    if (!appended && before !== null && !isSamePlace(before, this.context.captureNavigation())) {
      // Announced as a move is, which outlines the new place at any depth.
      this.context.notifyStateUpdate();
    } else if (wasOnPoint) {
      // Where the reader still is, outlined again without a word.
      this.highlightService.update(this.context.state);
    }

    if (appended) {
      this.announceAppendedPoint(appended);
    }
  }

  /**
   * Computes how far the active trace's cursor must shift left so it stays
   * on the same data point after a sliding-window trim. Zero when nothing
   * was trimmed or the user is positioned on a different trace/group.
   *
   * @param appended - Append info for the incoming update, if any
   * @returns The column shift to apply during position restoration
   */
  private resolveActiveColShift(appended?: AppendedPointInfo): number {
    // `colShift` rather than `trimmed`: a trim drops points, but how far that
    // moves the cursor along the column axis is the trace's business — zero
    // where the columns are not the data points in arrival order.
    if (!appended || appended.colShift === 0) {
      return 0;
    }
    try {
      // The cursor follows trimmed data only on the focused layer/series —
      // the same focus rule that scopes monitor announcements. Evaluating the
      // predicate against the OLD figure is safe even for appends that start
      // a new series: the window trims per group, so a brand-new group (one
      // point) always has trimmed === 0 and returns above.
      return isAppendedPointFocused(this.figure, appended) ? appended.colShift : 0;
    } catch (error) {
      console.warn('[maidr] Failed to resolve sliding-window shift:', error);
      return 0;
    }
  }

  /**
   * Computes how far the active trace's cursor must move down so it stays on
   * the same data point after an append inserted rows before it. Zero when
   * the append inserted none or the user is positioned on a different
   * trace/group.
   *
   * @param appended - Append info for the incoming update, if any
   * @returns The row shift to apply during position restoration
   */
  private resolveActiveRowShift(appended?: AppendedPointInfo): number {
    if (!appended || appended.rowShift === 0) {
      return 0;
    }
    try {
      return isAppendedPointFocused(this.figure, appended) ? appended.rowShift : 0;
    } catch (error) {
      console.warn('[maidr] Failed to resolve appended row shift:', error);
      return 0;
    }
  }

  /**
   * Sonifies and announces a newly appended data point through the monitor
   * service, computing its state without moving the user's cursor.
   *
   * Only appends to the layer the user is currently focused on are
   * announced: multi-layer charts stream one point per layer per tick, and
   * sonifying every layer would bury the focused signal in overlapping
   * tones. Switching layers (PageUp/PageDown) switches what is monitored.
   *
   * @param appended - Location of the appended point in the new figure
   */
  private announceAppendedPoint(appended: AppendedPointInfo): void {
    if (!this.monitorService.isEnabled) {
      return;
    }
    try {
      if (!isAppendedPointFocused(this.figure, appended)) {
        return;
      }
      // The focused layer's trace IS the active trace (one single-trace row
      // per layer; see Subplot.activeLayerIndex); the focus predicate above
      // guarantees the indices are in range. It is null only for a subplot
      // with no layers, which has no appended point to announce. Compute the
      // new point's state without moving the user's cursor; observers are
      // only notified via MonitorService.
      const trace = this.figure.activeSubplot.activeTrace;
      if (!trace) {
        return;
      }
      // Announce coordinates come from the trace itself where the data order
      // is not the navigation order (a scatter groups its points by sorted x).
      const position = appendedPointPosition(trace, appended);
      const state = trace.getStateAt(position.row, position.col);
      this.monitorService.handleNewPoint(state);
    } catch (error) {
      console.warn('[maidr] Failed to announce appended data point:', error);
    }
  }

  /**
   * Cleans up all services, view models, and event listeners.
   */
  public dispose(): void {
    this.scopeSubscription.dispose();
    this.highContrastRepaintSubscription.dispose();
    this.agentToolsSubscription.dispose();
    this.settingsService.removeObserver(this.keybinding);
    this.keybinding.unregister();
    this.mousebinding.dispose();
    this.commandExecutor.dispose();

    this.viewModelRegistry.dispose();
    this.settingsViewModel.dispose();
    this.scatterFilterViewModel.dispose();
    this.chatViewModel.dispose();
    this.helpViewModel.dispose();
    this.tactileConnectionViewModel.dispose();
    this.descriptionViewModel.dispose();
    this.displayViewModel.dispose();
    this.goToExtremaViewModel.dispose();
    this.gridDivisionViewModel.dispose();
    this.objectListViewModel.dispose();
    this.reviewViewModel.dispose();
    this.candlestickDeltaViewModel.dispose();
    this.brailleViewModel.dispose();
    this.textViewModel.dispose();
    this.commandPaletteViewModel.dispose();
    this.rotorNavigationViewModel.dispose();

    this.highContrastService.dispose();
    this.highlightService.dispose();
    this.tactileService.dispose();
    this.autoplayService.dispose();
    this.monitorService.dispose();

    this.chatService.dispose();
    this.candlestickDeltaService.dispose();
    this.gridDivisionService.dispose();
    this.objectListService.dispose();
    this.scatterFilterService.dispose();
    this.textService.dispose();
    this.reviewService.dispose();
    this.brailleService.dispose();
    this.audioService.dispose();
    this.formatterService.dispose();
    this.frameFocusService.dispose();
    this.hostGuardService.dispose();

    this.settingsService.dispose();
    this.notificationService.dispose();
    this.displayService.dispose();
    this.context.dispose();
    this.figure.dispose();
  }

  /**
   * Returns the context value for React dependency injection.
   * Used by the React component tree to access view models and command executor.
   */
  public getContextValue(): { viewModelRegistry: ViewModelRegistry; commandExecutor: CommandExecutor } {
    return {
      viewModelRegistry: this.viewModelRegistry,
      commandExecutor: this.commandExecutor,
    };
  }

  /**
   * Registers all view models with this controller's registry.
   */
  private registerViewModels(): void {
    this.viewModelRegistry.register('text', this.textViewModel);
    this.viewModelRegistry.register('braille', this.brailleViewModel);
    this.viewModelRegistry.register('candlestickDelta', this.candlestickDeltaViewModel);
    this.viewModelRegistry.register('goToExtrema', this.goToExtremaViewModel);
    this.viewModelRegistry.register('gridDivision', this.gridDivisionViewModel);
    this.viewModelRegistry.register('objectList', this.objectListViewModel);
    this.viewModelRegistry.register('review', this.reviewViewModel);
    this.viewModelRegistry.register('description', this.descriptionViewModel);
    this.viewModelRegistry.register('display', this.displayViewModel);
    this.viewModelRegistry.register('help', this.helpViewModel);
    this.viewModelRegistry.register('tactileConnection', this.tactileConnectionViewModel);
    this.viewModelRegistry.register('chat', this.chatViewModel);
    this.viewModelRegistry.register('scatterFilter', this.scatterFilterViewModel);
    this.viewModelRegistry.register('settings', this.settingsViewModel);
    this.viewModelRegistry.register('commandPalette', this.commandPaletteViewModel);
    this.viewModelRegistry.register('commandExecutor', this.commandExecutor);
    this.viewModelRegistry.register('rotor', this.rotorNavigationViewModel);
  }

  /**
   * Registers observers to the figure, subplots, and traces for state updates.
   */
  private registerObservers(): void {
    this.figure.addObserver(this.textService);
    this.figure.addObserver(this.audioService);
    this.figure.addObserver(this.highlightService);
    this.figure.addObserver(this.reviewService);
    this.figure.addObserver(this.tactileService);
    this.figure.subplots.forEach(subplotRow => subplotRow.forEach((subplot) => {
      subplot.addObserver(this.textService);
      subplot.addObserver(this.audioService);
      subplot.addObserver(this.brailleService);
      subplot.addObserver(this.highlightService);
      subplot.addObserver(this.tactileService);
      subplot.addObserver(this.reviewService);
      subplot.allTraces.forEach(trace => this.observeTrace(trace));
    }));
    if (this.navigateCallback) {
      // Leaving a subplot makes the figure active rather than a trace, so the
      // figure is what reports the selection ending, and which subplot the
      // lobby is on (see createLobbyObserver).
      this.figure.addObserver(createLobbyObserver(this.figure, this.navigateCallback));
    }
  }

  /**
   * Registers the observers of one trace. The navigate callback is how
   * canvas-based charting libraries (e.g., Chart.js) highlight a point.
   */
  private observeTrace(trace: Trace): void {
    trace.addObserver(this.audioService);
    trace.addObserver(this.brailleService);
    trace.addObserver(this.textService);
    trace.addObserver(this.reviewService);
    trace.addObserver(this.highlightService);
    trace.addObserver(this.tactileService);
    if (this.navigateCallback) {
      trace.addObserver(createNavigateObserver(trace, this.navigateCallback));
    }
  }
}

/**
 * Whether two navigation snapshots put the reader in the same place: the
 * same depth, subplot, layer and point, entered or not alike.
 *
 * @param a - One snapshot
 * @param b - The other, or `null` when the model cannot be read
 * @returns True when the reader is where they were
 */
function isSamePlace(a: NavigationSnapshot, b: NavigationSnapshot | null): boolean {
  return b !== null
    && a.depth === b.depth
    && a.figureRow === b.figureRow && a.figureCol === b.figureCol && a.figureEntry === b.figureEntry
    && a.subplotRow === b.subplotRow && a.subplotCol === b.subplotCol && a.subplotEntry === b.subplotEntry
    && a.traceRow === b.traceRow && a.traceCol === b.traceCol && a.traceEntry === b.traceEntry;
}
