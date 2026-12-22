import type { Context } from '@model/context';
import type { AudioService } from '@service/audio';
import type { AutoplayService } from '@service/autoplay';
import type { BrailleService } from '@service/braille';
import type { CandlestickDeltaService } from '@service/candlestickDelta';
import type { DisplayService } from '@service/display';
import type { GoToExtremaService } from '@service/goToExtrema';
import type { HighContrastService } from '@service/highContrast';
import type { HighlightService } from '@service/highlight';
import type { MonitorService } from '@service/monitor';
import type { NotificationService } from '@service/notification';
import type { RotorNavigationService } from '@service/rotor';
import type { TactileService } from '@service/tactile';
import type { TextService } from '@service/text';
import type { BrailleViewModel } from '@state/viewModel/brailleViewModel';
import type { CandlestickDeltaViewModel } from '@state/viewModel/candlestickDeltaViewModel';
import type { ChatViewModel } from '@state/viewModel/chatViewModel';
import type { CommandPaletteViewModel } from '@state/viewModel/commandPaletteViewModel';
import type { DescriptionViewModel } from '@state/viewModel/descriptionViewModel';
import type { GoToExtremaViewModel } from '@state/viewModel/goToExtremaViewModel';
import type { GridDivisionViewModel } from '@state/viewModel/gridDivisionViewModel';
import type { HelpViewModel } from '@state/viewModel/helpViewModel';
import type { ObjectListViewModel } from '@state/viewModel/objectListViewModel';
import type { ReviewViewModel } from '@state/viewModel/reviewViewModel';
import type { RotorNavigationViewModel } from '@state/viewModel/rotorNavigationViewModel';
import type { ScatterFilterViewModel } from '@state/viewModel/scatterFilterViewModel';
import type { SettingsViewModel } from '@state/viewModel/settingsViewModel';
import type { TactileConnectionViewModel } from '@state/viewModel/tactileConnectionViewModel';
import type { TextViewModel } from '@state/viewModel/textViewModel';
import type { Keys } from '@type/event';
import type { Command, CommandContext } from './command';
import { Scope } from '@type/event';
import {
  AutoplayBackwardCommand,
  AutoplayDownwardCommand,
  AutoplayForwardCommand,
  AutoplayUpwardCommand,
  ResetAutoplaySpeedCommand,
  SpeedDownAutoplayCommand,
  SpeedUpAutoplayCommand,
  StopAutoplayCommand,
} from './autoplay';
import {
  CandlestickDeltaRefCloseCommand,
  CandlestickDeltaRefMoveDownCommand,
  CandlestickDeltaRefMoveUpCommand,
  CandlestickDeltaRefSelectCommand,
  ExitCandlestickDeltaCommand,
  SelectCandlestickDeltaReferenceCommand,
  ToggleCandlestickDeltaLayerCommand,
} from './candlestickDelta';
import {
  AnnounceCaptionCommand,
  AnnouncePointCommand,
  AnnouncePositionCommand,
  AnnounceSubtitleCommand,
  AnnounceTitleCommand,
  AnnounceXCommand,
  AnnounceYCommand,
  AnnounceZCommand,
} from './describe';
import { GoToExtremaToggleCommand, GoToMaxValueCommand, GoToMinValueCommand } from './goTo';
import {
  GoToExtremaCloseCommand,
  GoToExtremaMoveDownCommand,
  GoToExtremaMoveUpCommand,
  GoToExtremaSelectCommand,
} from './goToExtremaNavigation';
import {
  EnterGridCellCommand,
  ExitGridCellCommand,
  GridCellMoveLeftCommand,
  GridCellMoveRightCommand,
} from './gridCell';
import { OpenGridDivisionCommand } from './gridDivision';
import {
  ExitBrailleAndSubplotCommand,
  MoveDownCommand,
  MoveLeftCommand,
  MoveRightCommand,
  MoveToBottomExtremeCommand,
  MoveToLeftExtremeCommand,
  MoveToNextTraceCommand,
  MoveToPrevTraceCommand,
  MoveToRightExtremeCommand,
  MoveToSubplotContextCommand,
  MoveToTopExtremeCommand,
  MoveToTraceContextCommand,
  MoveUpCommand,
} from './move';
import {
  ObjectListCloseCommand,
  ObjectListFilterCommand,
  ObjectListMoveCommand,
  ObjectListSelectCommand,
  ObjectListSortCommand,
  ObjectListToggleCommand,
} from './objectList';
import {
  RotorNavigationMoveDownCommand,
  RotorNavigationMoveLeftCommand,
  RotorNavigationMoveRightCommand,
  RotorNavigationMoveUpCommand,
  RotorNavigationNextNavUnitCommand,
  RotorNavigationPrevNavUnitCommand,
} from './rotorNavigation';
import { OpenScatterFilterCommand } from './scatterFilter';
import { SubplotCue } from './subplotCue';
import { TactileResetZoomCommand, TactileZoomInCommand, TactileZoomOutCommand, ToggleTactileConnectionCommand } from './tactile';
import {
  CommandPaletteCloseCommand,
  CommandPaletteMoveDownCommand,
  CommandPaletteMoveUpCommand,
  CommandPaletteSelectCommand,
  ExitLabelScopeCommand,
  ToggleAudioCommand,
  ToggleBrailleCommand,
  ToggleChatCommand,
  ToggleCommandPaletteCommand,
  ToggleDescriptionCommand,
  ToggleHelpCommand,
  ToggleHighContrast,
  ToggleMonitorCommand,
  ToggleReviewCommand,
  ToggleScopeCommand,
  ToggleSettingsCommand,
  ToggleTextCommand,
} from './toggle';

/**
 * Factory for creating command instances based on key input.
 *
 * Note: `PointerGuidanceCommand` is intentionally not produced here. It is
 * wired directly by `Mousebindingservice` because its contract carries raw
 * pointer coordinates (`clientX`/`clientY`) per event, which doesn't fit the
 * keyword-based `Keys` lookup this factory uses.
 */
export class CommandFactory {
  private readonly context: Context;

  private readonly audioService: AudioService;
  private readonly autoplayService: AutoplayService;
  private readonly brailleService: BrailleService;
  private readonly candlestickDeltaService: CandlestickDeltaService;
  private readonly displayService: DisplayService;
  private readonly goToExtremaService: GoToExtremaService;
  private readonly highContrastService: HighContrastService;
  private readonly highlightService: HighlightService;
  private readonly monitorService: MonitorService;
  private readonly notificationService: NotificationService;
  private readonly rotorService: RotorNavigationService;
  private readonly tactileService: TactileService;
  private readonly textService: TextService;

  private readonly brailleViewModel: BrailleViewModel;
  private readonly candlestickDeltaViewModel: CandlestickDeltaViewModel;
  private readonly chatViewModel: ChatViewModel;
  private readonly commandPaletteViewModel: CommandPaletteViewModel;
  private readonly descriptionViewModel: DescriptionViewModel;
  private readonly goToExtremaViewModel: GoToExtremaViewModel;
  private readonly helpViewModel: HelpViewModel;
  private readonly scatterFilterViewModel: ScatterFilterViewModel;
  private readonly tactileConnectionViewModel: TactileConnectionViewModel;
  private readonly gridDivisionViewModel: GridDivisionViewModel;
  private readonly objectListViewModel: ObjectListViewModel;
  private readonly reviewViewModel: ReviewViewModel;
  private readonly settingsViewModel: SettingsViewModel;
  private readonly textViewModel: TextViewModel;
  private readonly rotorNavigationViewModel: RotorNavigationViewModel;

  private readonly subplotCue: SubplotCue;

  /**
   * Creates an instance of CommandFactory.
   * @param {CommandContext} commandContext - The command context containing services and view models.
   */
  public constructor(commandContext: CommandContext) {
    this.context = commandContext.context;

    this.audioService = commandContext.audioService;
    this.autoplayService = commandContext.autoplayService;
    this.brailleService = commandContext.brailleService;
    this.candlestickDeltaService = commandContext.candlestickDeltaService;
    this.displayService = commandContext.displayService;
    this.goToExtremaService = commandContext.goToExtremaService;
    this.highContrastService = commandContext.highContrastService;
    this.highlightService = commandContext.highlightService;
    this.monitorService = commandContext.monitorService;
    this.notificationService = commandContext.notificationService;
    this.rotorService = commandContext.rotorNavigationService;
    this.tactileService = commandContext.tactileService;
    this.textService = commandContext.textService;

    this.subplotCue = new SubplotCue(this.audioService, this.notificationService, this.textService);

    this.brailleViewModel = commandContext.brailleViewModel;
    this.candlestickDeltaViewModel = commandContext.candlestickDeltaViewModel;
    this.chatViewModel = commandContext.chatViewModel;
    this.commandPaletteViewModel = commandContext.commandPaletteViewModel;
    this.descriptionViewModel = commandContext.descriptionViewModel;
    this.goToExtremaViewModel = commandContext.goToExtremaViewModel;
    this.helpViewModel = commandContext.helpViewModel;
    this.scatterFilterViewModel = commandContext.scatterFilterViewModel;
    this.tactileConnectionViewModel = commandContext.tactileConnectionViewModel;
    this.gridDivisionViewModel = commandContext.gridDivisionViewModel;
    this.objectListViewModel = commandContext.objectListViewModel;
    this.reviewViewModel = commandContext.reviewViewModel;
    this.settingsViewModel = commandContext.settingsViewModel;
    this.textViewModel = commandContext.textViewModel;
    this.rotorNavigationViewModel = commandContext.rotorNavigationViewModel;
  }

  /**
   * Creates a command instance based on the provided key input.
   * @param {Keys} command - The key command to create a Command instance for.
   * @returns {Command} The corresponding command instance for the given key.
   */
  public create(command: Keys): Command {
    switch (command) {
      case 'MOVE_UP':
        if (this.context.isRotorEnabled()) {
          return new RotorNavigationMoveUpCommand(
            this.rotorNavigationViewModel,
          );
        }
        return new MoveUpCommand(this.context);
      case 'MOVE_DOWN':
        if (this.context.isRotorEnabled()) {
          return new RotorNavigationMoveDownCommand(
            this.rotorNavigationViewModel,
          );
        }
        return new MoveDownCommand(this.context);
      case 'MOVE_LEFT':
        if (this.context.isRotorEnabled()) {
          return new RotorNavigationMoveLeftCommand(
            this.rotorNavigationViewModel,
          );
        }
        return new MoveLeftCommand(this.context);
      case 'MOVE_RIGHT':
        if (this.context.isRotorEnabled()) {
          return new RotorNavigationMoveRightCommand(
            this.rotorNavigationViewModel,
          );
        }
        return new MoveRightCommand(this.context);
      case 'MOVE_TO_TOP_EXTREME':
        return new MoveToTopExtremeCommand(this.context);
      case 'MOVE_TO_BOTTOM_EXTREME':
        return new MoveToBottomExtremeCommand(this.context);
      case 'MOVE_TO_LEFT_EXTREME':
        return new MoveToLeftExtremeCommand(this.context, this.notificationService, this.audioService);
      case 'MOVE_TO_RIGHT_EXTREME':
        return new MoveToRightExtremeCommand(this.context, this.notificationService, this.audioService);

      case 'MOVE_TO_TRACE_CONTEXT':
        return new MoveToTraceContextCommand(this.context, this.brailleService, this.displayService, this.subplotCue);
      case 'MOVE_TO_SUBPLOT_CONTEXT':
        return new MoveToSubplotContextCommand(this.context, this.displayService, this.subplotCue, this.rotorService);
      case 'EXIT_BRAILLE_AND_SUBPLOT':
        return new ExitBrailleAndSubplotCommand(this.context, this.displayService, this.brailleViewModel, this.candlestickDeltaService, this.subplotCue, this.rotorService);
      case 'MOVE_TO_NEXT_TRACE':
        return new MoveToNextTraceCommand(this.context, this.candlestickDeltaService, this.rotorService);
      case 'MOVE_TO_PREV_TRACE':
        return new MoveToPrevTraceCommand(this.context, this.candlestickDeltaService, this.rotorService);

      case 'TOGGLE_AUDIO':
        return new ToggleAudioCommand(this.audioService);
      case 'TOGGLE_BRAILLE':
        return new ToggleBrailleCommand(this.context, this.brailleViewModel, this.notificationService, this.audioService, this.tactileService, this.brailleService);
      case 'TOGGLE_TEXT':
        return new ToggleTextCommand(this.textViewModel);
      case 'TOGGLE_REVIEW':
        return new ToggleReviewCommand(this.context, this.reviewViewModel);
      case 'TOGGLE_HIGH_CONTRAST':
        return new ToggleHighContrast(this.highContrastService);
      case 'TACTILE_ZOOM_IN':
        return new TactileZoomInCommand(this.tactileService);
      case 'TACTILE_ZOOM_OUT':
        return new TactileZoomOutCommand(this.tactileService);
      case 'TACTILE_RESET_ZOOM':
        return new TactileResetZoomCommand(this.tactileService);
      case 'TOGGLE_TACTILE_CONNECTION':
        return new ToggleTactileConnectionCommand(this.tactileConnectionViewModel);

      case 'TOGGLE_MONITOR':
        return new ToggleMonitorCommand(this.monitorService);

      case 'TOGGLE_HELP':
        return new ToggleHelpCommand(this.helpViewModel);
      case 'TOGGLE_CHAT':
        return new ToggleChatCommand(this.chatViewModel);
      case 'TOGGLE_COMMAND_PALETTE':
        return new ToggleCommandPaletteCommand(this.commandPaletteViewModel);
      case 'TOGGLE_DESCRIPTION':
        return new ToggleDescriptionCommand(this.descriptionViewModel);
      case 'TOGGLE_SETTINGS':
        return new ToggleSettingsCommand(this.settingsViewModel);
      case 'TOGGLE_CANDLESTICK_DELTA_LAYER':
        return new ToggleCandlestickDeltaLayerCommand(this.candlestickDeltaViewModel);
      case 'SELECT_CANDLESTICK_DELTA_REFERENCE':
        return new SelectCandlestickDeltaReferenceCommand(this.candlestickDeltaViewModel);
      case 'CANDLESTICK_DELTA_REF_MOVE_UP':
        return new CandlestickDeltaRefMoveUpCommand(this.candlestickDeltaViewModel);
      case 'CANDLESTICK_DELTA_REF_MOVE_DOWN':
        return new CandlestickDeltaRefMoveDownCommand(this.candlestickDeltaViewModel);
      case 'CANDLESTICK_DELTA_REF_SELECT':
        return new CandlestickDeltaRefSelectCommand(this.candlestickDeltaViewModel);
      case 'CANDLESTICK_DELTA_REF_CLOSE':
        return new CandlestickDeltaRefCloseCommand(this.candlestickDeltaViewModel);
      case 'EXIT_CANDLESTICK_DELTA':
        return new ExitCandlestickDeltaCommand(this.candlestickDeltaService);

      case 'GO_TO_EXTREMA_MOVE_UP':
        return new GoToExtremaMoveUpCommand(this.goToExtremaViewModel);
      case 'GO_TO_EXTREMA_MOVE_DOWN':
        return new GoToExtremaMoveDownCommand(this.goToExtremaViewModel);
      case 'GO_TO_EXTREMA_SELECT':
        return new GoToExtremaSelectCommand(this.goToExtremaViewModel);
      case 'GO_TO_EXTREMA_CLOSE':
        return new GoToExtremaCloseCommand(this.goToExtremaViewModel);
      case 'GO_TO_EXTREMA_TOGGLE':
        return new GoToExtremaToggleCommand(
          this.context,
          this.goToExtremaViewModel,
          this.notificationService,
          this.audioService,
        );
      case 'GO_TO_MIN_VALUE':
        return new GoToMinValueCommand(
          this.context,
          this.goToExtremaService,
          this.notificationService,
          this.textService,
          this.audioService,
        );
      case 'GO_TO_MAX_VALUE':
        return new GoToMaxValueCommand(
          this.context,
          this.goToExtremaService,
          this.notificationService,
          this.textService,
          this.audioService,
        );
      case 'OPEN_GRID_DIVISION':
        return new OpenGridDivisionCommand(
          this.gridDivisionViewModel,
          this.notificationService,
          this.audioService,
          this.autoplayService,
        );
      case 'OBJECT_LIST_TOGGLE':
        return new ObjectListToggleCommand(
          this.objectListViewModel,
          this.notificationService,
          this.audioService,
          this.autoplayService,
        );
      case 'SCATTER_FILTER_OPEN':
        return new OpenScatterFilterCommand(
          this.scatterFilterViewModel,
          this.notificationService,
          this.audioService,
          this.autoplayService,
        );
      case 'OBJECT_LIST_MOVE_UP':
        return new ObjectListMoveCommand(this.objectListViewModel, 'up');
      case 'OBJECT_LIST_MOVE_DOWN':
        return new ObjectListMoveCommand(this.objectListViewModel, 'down');
      case 'OBJECT_LIST_MOVE_FIRST':
        return new ObjectListMoveCommand(this.objectListViewModel, 'first');
      case 'OBJECT_LIST_MOVE_LAST':
        return new ObjectListMoveCommand(this.objectListViewModel, 'last');
      case 'OBJECT_LIST_PAGE_UP':
        return new ObjectListMoveCommand(this.objectListViewModel, 'pageUp');
      case 'OBJECT_LIST_PAGE_DOWN':
        return new ObjectListMoveCommand(this.objectListViewModel, 'pageDown');
      case 'OBJECT_LIST_SELECT':
        return new ObjectListSelectCommand(this.objectListViewModel);
      case 'OBJECT_LIST_CLOSE':
        return new ObjectListCloseCommand(this.objectListViewModel);
      case 'OBJECT_LIST_NEXT_SORT':
        return new ObjectListSortCommand(this.objectListViewModel, 1);
      case 'OBJECT_LIST_PREVIOUS_SORT':
        return new ObjectListSortCommand(this.objectListViewModel, -1);
      case 'OBJECT_LIST_NEXT_FILTER':
        return new ObjectListFilterCommand(this.objectListViewModel, 1);
      case 'OBJECT_LIST_PREVIOUS_FILTER':
        return new ObjectListFilterCommand(this.objectListViewModel, -1);
      case 'COMMAND_PALETTE_MOVE_UP':
        return new CommandPaletteMoveUpCommand(this.commandPaletteViewModel);
      case 'COMMAND_PALETTE_MOVE_DOWN':
        return new CommandPaletteMoveDownCommand(this.commandPaletteViewModel);
      case 'COMMAND_PALETTE_SELECT':
        return new CommandPaletteSelectCommand(this.commandPaletteViewModel);
      case 'COMMAND_PALETTE_CLOSE':
        return new CommandPaletteCloseCommand(this.commandPaletteViewModel);
      case 'ANNOUNCE_X':
        return new AnnounceXCommand(this.context, this.textViewModel, this.audioService, this.textService, this.displayService);
      case 'ANNOUNCE_Y':
        return new AnnounceYCommand(this.context, this.textViewModel, this.audioService, this.textService, this.displayService);
      case 'ANNOUNCE_Z':
        return new AnnounceZCommand(this.context, this.textViewModel, this.audioService, this.textService, this.displayService);
      case 'ANNOUNCE_POINT':
        return new AnnouncePointCommand(
          this.context,
          this.audioService,
          this.highlightService,
          this.brailleViewModel,
          this.textViewModel,
          this.textService,
          this.displayService,
        );
      case 'ANNOUNCE_TITLE':
        return new AnnounceTitleCommand(this.context, this.textViewModel, this.audioService, this.textService, this.displayService);
      case 'ANNOUNCE_SUBTITLE':
        return new AnnounceSubtitleCommand(this.context, this.textViewModel, this.audioService, this.textService, this.displayService);
      case 'ANNOUNCE_CAPTION':
        return new AnnounceCaptionCommand(this.context, this.textViewModel, this.audioService, this.textService, this.displayService);
      case 'ANNOUNCE_POSITION':
        return new AnnouncePositionCommand(
          this.context,
          this.textService,
          this.textViewModel,
          this.audioService,
          this.displayService,
        );

      case 'ACTIVATE_FIGURE_LABEL_SCOPE':
        return new ToggleScopeCommand(this.context, Scope.FIGURE_LABEL, this.textViewModel, this.displayService);
      case 'ACTIVATE_TRACE_LABEL_SCOPE':
        return new ToggleScopeCommand(this.context, Scope.TRACE_LABEL, this.textViewModel, this.displayService);
      case 'DEACTIVATE_FIGURE_LABEL_SCOPE':
      case 'DEACTIVATE_TRACE_LABEL_SCOPE':
        return new ExitLabelScopeCommand(this.context, this.displayService);
      case 'AUTOPLAY_UPWARD':
        return new AutoplayUpwardCommand(this.context, this.autoplayService);
      case 'AUTOPLAY_DOWNWARD':
        return new AutoplayDownwardCommand(this.context, this.autoplayService);
      case 'AUTOPLAY_FORWARD':
        return new AutoplayForwardCommand(this.context, this.autoplayService);
      case 'AUTOPLAY_BACKWARD':
        return new AutoplayBackwardCommand(this.context, this.autoplayService);
      case 'STOP_AUTOPLAY':
        return new StopAutoplayCommand(this.autoplayService);
      case 'SPEED_UP_AUTOPLAY':
        return new SpeedUpAutoplayCommand(this.autoplayService);
      case 'SPEED_DOWN_AUTOPLAY':
        return new SpeedDownAutoplayCommand(this.autoplayService);
      case 'RESET_AUTOPLAY_SPEED':
        return new ResetAutoplaySpeedCommand(this.autoplayService);
      case 'ROTOR_NEXT_NAV':
        return new RotorNavigationNextNavUnitCommand(
          this.context,
          this.rotorNavigationViewModel,
          this.audioService,
        );
      case 'ROTOR_PREV_NAV':
        return new RotorNavigationPrevNavUnitCommand(
          this.context,
          this.rotorNavigationViewModel,
          this.audioService,
        );

      // Grid cell navigation
      case 'ENTER_GRID_CELL':
        return new EnterGridCellCommand(this.context, this.notificationService, this.audioService, this.autoplayService);
      case 'EXIT_GRID_CELL':
        return new ExitGridCellCommand(this.context, this.autoplayService);
      case 'GRID_CELL_MOVE_LEFT':
        return new GridCellMoveLeftCommand(this.context);
      case 'GRID_CELL_MOVE_RIGHT':
        return new GridCellMoveRightCommand(this.context);

      default:
        throw new Error(`Invalid command name: ${command}`);
    }
  }
}
