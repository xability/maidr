import type { Context } from '@model/context';
import type { AudioService } from '@service/audio';
import type { BrailleService } from '@service/braille';
import type { CandlestickDeltaService } from '@service/candlestickDelta';
import type { DisplayService } from '@service/display';
import type { NotificationService } from '@service/notification';
import type { RotorNavigationService } from '@service/rotor';
import type { BrailleViewModel } from '@state/viewModel/brailleViewModel';
import type { Command } from './command';
import type { SubplotCue } from './subplotCue';
import { Scope } from '@type/event';

/**
 * Command to move the current position one step upward.
 */
export class MoveUpCommand implements Command {
  private readonly context: Context;

  /**
   * Creates an instance of MoveUpCommand.
   * @param {Context} context - The context in which the move operation is performed.
   */
  public constructor(context: Context) {
    this.context = context;
  }

  /**
   * Executes the move up operation by moving the position one step upward.
   */
  public execute(): void {
    this.context.moveOnce('UPWARD');
  }
}

/**
 * Command to move the current position one step downward.
 */
export class MoveDownCommand implements Command {
  private readonly context: Context;

  /**
   * Creates an instance of MoveDownCommand.
   * @param {Context} context - The context in which the move operation is performed.
   */
  public constructor(context: Context) {
    this.context = context;
  }

  /**
   * Executes the move down operation by moving the position one step downward.
   */
  public execute(): void {
    this.context.moveOnce('DOWNWARD');
  }
}

/**
 * Command to move the current position one step to the left.
 */
export class MoveLeftCommand implements Command {
  private readonly context: Context;

  /**
   * Creates an instance of MoveLeftCommand.
   * @param {Context} context - The context in which the move operation is performed.
   */
  public constructor(context: Context) {
    this.context = context;
  }

  /**
   * Executes the move left operation by moving the position one step backward.
   */
  public execute(): void {
    this.context.moveOnce('BACKWARD');
  }
}

/**
 * Command to move the current position one step to the right.
 */
export class MoveRightCommand implements Command {
  private readonly context: Context;

  /**
   * Creates an instance of MoveRightCommand.
   * @param {Context} context - The context in which the move operation is performed.
   */
  public constructor(context: Context) {
    this.context = context;
  }

  /**
   * Executes the move right operation by moving the position one step forward.
   */
  public execute(): void {
    this.context.moveOnce('FORWARD');
  }
}

/**
 * Command to move the current position to the topmost extreme.
 */
export class MoveToTopExtremeCommand implements Command {
  private readonly context: Context;

  /**
   * Creates an instance of MoveToTopExtremeCommand.
   * @param {Context} context - The context in which the move operation is performed.
   */
  public constructor(context: Context) {
    this.context = context;
  }

  /**
   * Executes the move operation to jump to the topmost extreme position.
   */
  public execute(): void {
    this.context.moveToExtreme('UPWARD');
  }
}

/**
 * Command to move the current position to the bottommost extreme.
 */
export class MoveToBottomExtremeCommand implements Command {
  private readonly context: Context;

  /**
   * Creates an instance of MoveToBottomExtremeCommand.
   * @param {Context} context - The context in which the move operation is performed.
   */
  public constructor(context: Context) {
    this.context = context;
  }

  /**
   * Executes the move operation to jump to the bottommost extreme position.
   */
  public execute(): void {
    this.context.moveToExtreme('DOWNWARD');
  }
}

/**
 * Jumps to the left or right extreme, or says why there is none to jump to.
 *
 * The edge signal is the answer when the cursor is already at the extreme.
 * Where the trace has another reason -- the largest flows of a chord diagram
 * go round in a cycle, so no end follows them -- the edge signal would tell
 * the reader they are at the end while the next arrow still moves, so the
 * trace's reason is announced instead, with the warning tone every refused
 * key plays.
 *
 * @param context - The context in which the jump is made
 * @param direction - Which way the jump goes
 * @param notification - For saying why there is nowhere to jump
 * @param audio - For the warning tone that goes with it
 */
function jumpOrRefuse(
  context: Context,
  direction: 'FORWARD' | 'BACKWARD',
  notification: NotificationService,
  audio: AudioService,
): void {
  const refusal = context.extremeRefusal(direction);
  if (refusal === null) {
    context.moveToExtreme(direction);
    return;
  }
  notification.notify(refusal);
  audio.playWarningToneIfEnabled();
}

/**
 * Command to move the current position to the leftmost extreme.
 */
export class MoveToLeftExtremeCommand implements Command {
  private readonly context: Context;
  private readonly notification: NotificationService;
  private readonly audio: AudioService;

  /**
   * Creates an instance of MoveToLeftExtremeCommand.
   * @param {Context} context - The context in which the move operation is performed.
   * @param {NotificationService} notification - For saying why there is nowhere to jump.
   * @param {AudioService} audio - For the warning tone that goes with it.
   */
  public constructor(context: Context, notification: NotificationService, audio: AudioService) {
    this.context = context;
    this.notification = notification;
    this.audio = audio;
  }

  /**
   * Executes the move operation to jump to the leftmost extreme position.
   */
  public execute(): void {
    jumpOrRefuse(this.context, 'BACKWARD', this.notification, this.audio);
  }
}

/**
 * Command to move the current position to the rightmost extreme.
 */
export class MoveToRightExtremeCommand implements Command {
  private readonly context: Context;
  private readonly notification: NotificationService;
  private readonly audio: AudioService;

  /**
   * Creates an instance of MoveToRightExtremeCommand.
   * @param {Context} context - The context in which the move operation is performed.
   * @param {NotificationService} notification - For saying why there is nowhere to jump.
   * @param {AudioService} audio - For the warning tone that goes with it.
   */
  public constructor(context: Context, notification: NotificationService, audio: AudioService) {
    this.context = context;
    this.notification = notification;
    this.audio = audio;
  }

  /**
   * Executes the move operation to jump to the rightmost extreme position.
   */
  public execute(): void {
    jumpOrRefuse(this.context, 'FORWARD', this.notification, this.audio);
  }
}

/**
 * Command to move into the trace context (activate a subplot from the
 * multi-panel figure lobby).
 *
 * Besides Context it injects BrailleService, DisplayService, AudioService, and
 * NotificationService, because it drives braille refresh, focus, the enter cue,
 * and the entry announcement itself. It cannot lean on the model's
 * notifyStateUpdate() to fan these out, because that would also fire the data
 * audio tone (and other observers) on entry — so the command performs the
 * needed feedback explicitly.
 */
export class MoveToTraceContextCommand implements Command {
  private readonly context: Context;
  private readonly brailleService: BrailleService;
  private readonly displayService: DisplayService;
  private readonly cue: SubplotCue;

  /**
   * Creates an instance of MoveToTraceContextCommand.
   * @param {Context} context - The context in which the move operation is performed.
   * @param {BrailleService} brailleService - The braille service to check enabled state.
   * @param {DisplayService} displayService - The display service for managing focus.
   * @param {SubplotCue} cue - Plays the enter tone and announces the entered subplot.
   */
  public constructor(
    context: Context,
    brailleService: BrailleService,
    displayService: DisplayService,
    cue: SubplotCue,
  ) {
    this.context = context;
    this.brailleService = brailleService;
    this.displayService = displayService;
    this.cue = cue;
  }

  /**
   * Executes the move operation to enter the subplot trace context.
   * If braille was previously enabled, directly updates the braille service
   * with the new trace's data, then restores braille display focus.
   *
   * Note: we update the braille service directly rather than calling
   * notifyStateUpdate() on the trace, because notifying all observers
   * would also trigger AudioService (playing a data tone on entry) and other
   * services. Only the braille display needs to be refreshed here. The
   * entry cue below is a distinct navigational tone, not a data tone.
   *
   * On a successful entry (from the multi-panel lobby) it also plays the
   * "enter subplot" cue and announces which subplot was activated, so the
   * transition is not silent.
   */
  public execute(): void {
    // Capture the lobby position before entering; enterSubplot() only acts when
    // the active element is the figure, so a non-figure state means no entry.
    const before = this.context.state;
    const lobby = before.type === 'figure' && !before.empty ? before : null;

    const entered = this.context.enterSubplot();
    if (lobby && !entered) {
      // The focused panel has no layers to descend into. Stay in the lobby so
      // every other panel remains reachable, and say why nothing happened
      // instead of leaving the keypress silent. An empty panel has no trace to
      // carry a title, so it is announced by position alone.
      this.cue.announceEmpty(lobby.index, lobby.size, '');
      return;
    }

    const brailleEnabled = this.brailleService.isEnabled;
    if (brailleEnabled) {
      const state = this.context.state;
      // After enterSubplot(), context.state should always be a trace.
      // The guard is defensive; if it fails, braille simply shows stale data.
      if (state.type === 'trace') {
        this.brailleService.refreshDisplay(state);
      }
      this.displayService.toggleFocus(Scope.BRAILLE);
    } else {
      // Sync focusStack to TRACE so label commands (l x, l y, etc.)
      // restore to the correct scope after exiting label mode.
      this.displayService.syncFocusStack(Scope.TRACE);
    }

    if (lobby) {
      this.cue.playEnterTone();
      // Skip the spoken entry alert when we just moved focus into the braille
      // textarea: the braille display and the focus change are the feedback in
      // that path, and a simultaneous live-region update can be clipped or
      // reordered by the focus move. The enter cue tone still plays either way.
      if (!brailleEnabled) {
        const active = this.context.state;
        let plotType = '';
        let title = '';
        if (active.type === 'trace' && !active.empty) {
          plotType = active.plotType;
          // The entered subplot's title is stored on its active trace; keep
          // only authored titles so terse entry can name the panel (e.g. a
          // facet label) and skip the model's placeholder defaults.
          if (this.context.isAuthoredTitle(active.title)) {
            title = active.title;
          }
        }
        this.cue.announceEntry(lobby.index, lobby.size, plotType, title);
      }
    }
  }
}

/**
 * Command to move back to the subplot context from the trace context.
 */
export class MoveToSubplotContextCommand implements Command {
  private readonly context: Context;
  private readonly displayService: DisplayService;
  private readonly cue: SubplotCue;
  private readonly rotor: RotorNavigationService;

  /**
   * Creates an instance of MoveToSubplotContextCommand.
   * @param {Context} context - The context in which the move operation is performed.
   * @param {DisplayService} displayService - The display service for focus management.
   * @param {SubplotCue} cue - Plays the exit tone and announces the figure position.
   * @param {RotorNavigationService} rotor - Returns the rotor to data mode before leaving the trace, so the lobby's arrow keys are moves again.
   */
  public constructor(
    context: Context,
    displayService: DisplayService,
    cue: SubplotCue,
    rotor: RotorNavigationService,
  ) {
    this.context = context;
    this.displayService = displayService;
    this.cue = cue;
    this.rotor = rotor;
  }

  /**
   * Executes the move operation to exit the trace context and return to the
   * figure lobby.
   *
   * exitSubplot() already re-announces the figure position via the observer
   * chain (TextViewModel.update clears any pending message). Announcing the
   * exit cue *after* it therefore wins: notify() sets the message that overrides
   * the nav value in the announcement region, and React batches both synchronous
   * dispatches into a single re-render, so the user hears one clear exit
   * message plus the falling exit tone. In OFF text mode the message is null,
   * so only the tone plays.
   *
   * A rotor mode is an index on the service but a boolean on the trace, and
   * `Context.isRotorEnabled()` routes every arrow key to the rotor while it is
   * on. The lobby has no trace for the rotor to act on and binds no key that
   * could switch it off, so leaving with it on left every arrow key silently
   * swallowed. Hand the rotor back to data mode first, while the outgoing
   * trace is still active and its own flag is the one cleared -- as a
   * PageUp/PageDown trace switch does. Only when the exit is real: on a
   * single-subplot chart exitSubplot() is a no-op and the reader stays on the
   * trace in the mode they chose.
   */
  public execute(): void {
    if (this.context.isMultiPanel) {
      this.rotor.resetToStartingMode();
    }
    this.context.exitSubplot();
    // Mirror the enter path: keep the focus stack in sync with the scope, but
    // only when the exit actually happened. On a single-subplot chart
    // exitSubplot() is a no-op and the scope stays TRACE, so syncing to
    // SUBPLOT here would introduce the opposite desync.
    if (this.context.scope === Scope.SUBPLOT) {
      this.displayService.syncFocusStack(Scope.SUBPLOT);
      this.cue.announceExit(this.context.state);
    }
  }
}

/**
 * Command to dismiss braille focus when Escape is pressed while braille mode
 * is active. The exit path depends on whether the figure has multiple panels.
 *
 * Multi-panel figures reach braille from TRACE scope (plotContext depth 3), so
 * exitSubplot() succeeds and we return to the subplot level via a
 * screen-reader-safe sequence:
 * 1. dismissModalScope moves focus to the plot and clears the focus stack,
 * 2. exitSubplot transitions the navigation context to the subplot level,
 * 3. notifyFocusChange defers the UI update (textarea removal) so NVDA/JAWS
 *    process the focus change before the braille textarea unmounts.
 *
 * Single-panel figures have no subplot level to return to (exitSubplot() would
 * be a no-op that leaves the scope stuck in BRAILLE), so we instead replay the
 * 'b' key path: toggling braille off pops BRAILLE off the focus stack and
 * restores TRACE scope, focus stack, and UI consistently.
 */
export class ExitBrailleAndSubplotCommand implements Command {
  private readonly context: Context;
  private readonly displayService: DisplayService;
  private readonly brailleViewModel: BrailleViewModel;
  private readonly candlestickDeltaService: CandlestickDeltaService;
  private readonly cue: SubplotCue;
  private readonly rotor: RotorNavigationService;

  /**
   * Creates an instance of ExitBrailleAndSubplotCommand.
   * @param {Context} context - The navigation context.
   * @param {DisplayService} displayService - The display service for focus management.
   * @param {BrailleViewModel} brailleViewModel - The braille view model for the single-panel fallback.
   * @param {CandlestickDeltaService} candlestickDeltaService - Releases the virtual delta layer on the multi-panel exit path.
   * @param {SubplotCue} cue - Plays the exit tone and announces the lobby position on the multi-panel exit.
   * @param {RotorNavigationService} rotor - Returns the rotor to data mode before the multi-panel exit, so the lobby's arrow keys are moves again.
   */
  public constructor(
    context: Context,
    displayService: DisplayService,
    brailleViewModel: BrailleViewModel,
    candlestickDeltaService: CandlestickDeltaService,
    cue: SubplotCue,
    rotor: RotorNavigationService,
  ) {
    this.context = context;
    this.displayService = displayService;
    this.brailleViewModel = brailleViewModel;
    this.candlestickDeltaService = candlestickDeltaService;
    this.cue = cue;
    this.rotor = rotor;
  }

  /**
   * Dismisses braille focus in a way that keeps scope, focus stack, and UI
   * consistent for both multi-panel and single-panel figures.
   */
  public execute(): void {
    if (this.context.isMultiPanel) {
      // The multi-panel exit pops the active trace off the stack via
      // exitSubplot(). If that trace is the virtual delta layer, tear down
      // the delta service's own state (and reset the rotor sign-filter)
      // first, so it does not survive on the real chart layer. This command
      // manages the stack and focus itself, so discardActiveLayer() must not.
      this.candlestickDeltaService.discardActiveLayer();
      // discardActiveLayer() resets the rotor only when a delta layer existed.
      // The rotor has to go back to data mode on every multi-panel exit, for
      // the reason given on MoveToSubplotContextCommand: the lobby cannot act
      // on a rotor mode and has no key to leave one.
      this.rotor.resetToStartingMode();
      this.displayService.dismissModalScope(Scope.SUBPLOT);
      this.context.exitSubplot();
      this.displayService.notifyFocusChange(Scope.SUBPLOT);
      // Match the trace-scope Esc exit (MoveToSubplotContextCommand): the same
      // logical transition (subplot -> figure lobby) should play the falling
      // exit cue and announce the lobby position, so returning from braille
      // mode is not silent. Mode-aware: OFF plays only the tone.
      //
      // Unlike MoveToSubplotContextCommand there is no `scope === SUBPLOT`
      // guard, and none is needed: braille mode is only reachable from inside a
      // trace, so within this `isMultiPanel` branch the stack is always
      // [Figure, Subplot, Trace] and exitSubplot() always pops a real subplot.
      // The announced exit therefore always corresponds to a real transition
      // (the single-panel case never reaches here — it takes the else branch).
      this.cue.announceExit(this.context.state);
      return;
    }

    const state = this.context.state;
    if (state.type === 'trace') {
      this.brailleViewModel.toggle(state);
    }
  }
}

/**
 * Command to move to the next trace in the sequence.
 */
export class MoveToNextTraceCommand implements Command {
  private readonly context: Context;
  private readonly candlestickDeltaService: CandlestickDeltaService;
  private readonly rotor: RotorNavigationService;

  /**
   * Creates an instance of MoveToNextTraceCommand.
   * @param {Context} context - The context in which the move operation is performed.
   * @param {CandlestickDeltaService} candlestickDeltaService - Deactivates the virtual delta layer before switching.
   * @param {RotorNavigationService} rotor - Returns the rotor to data mode before stepping, so the incoming trace never inherits a mode it did not enter.
   */
  public constructor(
    context: Context,
    candlestickDeltaService: CandlestickDeltaService,
    rotor: RotorNavigationService,
  ) {
    this.context = context;
    this.candlestickDeltaService = candlestickDeltaService;
    this.rotor = rotor;
  }

  /**
   * Executes the move operation to step to the next trace upward.
   * The virtual delta layer is not a subplot layer, so it must be released
   * first (reachable from braille mode, where PageUp stays bound).
   *
   * A rotor mode is an index on the service but a boolean on the trace, so the
   * rotor is handed back to data mode while the outgoing trace is still active
   * — its flag is cleared with it, and the incoming trace is never left with
   * arrow keys routed into a mode it did not enter.
   */
  public execute(): void {
    this.candlestickDeltaService.deactivateIfActive();
    this.rotor.resetToStartingMode();
    this.context.stepTrace('UPWARD');
  }
}

/**
 * Command to move to the previous trace in the sequence.
 */
export class MoveToPrevTraceCommand implements Command {
  private readonly context: Context;
  private readonly candlestickDeltaService: CandlestickDeltaService;
  private readonly rotor: RotorNavigationService;

  /**
   * Creates an instance of MoveToPrevTraceCommand.
   * @param {Context} context - The context in which the move operation is performed.
   * @param {CandlestickDeltaService} candlestickDeltaService - Deactivates the virtual delta layer before switching.
   * @param {RotorNavigationService} rotor - Returns the rotor to data mode before stepping, so the incoming trace never inherits a mode it did not enter.
   */
  public constructor(
    context: Context,
    candlestickDeltaService: CandlestickDeltaService,
    rotor: RotorNavigationService,
  ) {
    this.context = context;
    this.candlestickDeltaService = candlestickDeltaService;
    this.rotor = rotor;
  }

  /**
   * Executes the move operation to step to the previous trace downward.
   * The virtual delta layer is not a subplot layer, so it must be released
   * first (reachable from braille mode, where PageDown stays bound).
   *
   * A rotor mode is an index on the service but a boolean on the trace, so the
   * rotor is handed back to data mode while the outgoing trace is still active
   * — its flag is cleared with it, and the incoming trace is never left with
   * arrow keys routed into a mode it did not enter.
   */
  public execute(): void {
    this.candlestickDeltaService.deactivateIfActive();
    this.rotor.resetToStartingMode();
    this.context.stepTrace('DOWNWARD');
  }
}
