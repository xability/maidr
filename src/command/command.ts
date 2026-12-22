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
import type { SettingsService } from '@service/settings';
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

/**
 * Interface for command pattern implementation.
 */
export interface Command {
  /**
   * Executes the command.
   * @param {Event} [event] - Optional event that triggered the command.
   */
  execute: (event?: Event) => void;
}

/**
 * Context containing all services and view models required for command execution.
 */
export interface CommandContext {
  /** The application context. */
  context: Context;

  /** Audio service for managing sound playback. */
  audioService: AudioService;
  /** Autoplay service for automated navigation. */
  autoplayService: AutoplayService;
  /** Braille service for managing braille display. */
  brailleService: BrailleService;
  /** Candlestick delta service for the virtual reference-comparison layer. */
  candlestickDeltaService: CandlestickDeltaService;
  /** Display service for managing display state. */
  displayService: DisplayService;
  /** Go-to-extrema service for jumping to a layer's extreme points. */
  goToExtremaService: GoToExtremaService;
  /** High contrast service for accessibility. */
  highContrastService: HighContrastService;
  /** Highlight service for visual highlighting. */
  highlightService: HighlightService;
  /** Monitor service for live data monitoring. */
  monitorService: MonitorService;
  /** Rotor navigation service for alternative navigation. */
  rotorNavigationService: RotorNavigationService;
  settingsService: SettingsService;
  /** Tactile service driving a connected refreshable tactile display. */
  tactileService: TactileService;
  /** Text service for mode-aware text formatting. */
  textService: TextService;
  /** Notification service for user feedback messages. */
  notificationService: NotificationService;

  /** Braille view model for braille display. */
  brailleViewModel: BrailleViewModel;
  /** Candlestick delta view model for the reference-comparison dialog. */
  candlestickDeltaViewModel: CandlestickDeltaViewModel;
  /** Chat view model for chat interface. */
  chatViewModel: ChatViewModel;
  /** Command palette view model for command selection. */
  commandPaletteViewModel: CommandPaletteViewModel;
  /** Go to extrema view model for navigating to extrema points. */
  goToExtremaViewModel: GoToExtremaViewModel;
  /** Help view model for help interface. */
  helpViewModel: HelpViewModel;
  /** Object list view model for the `o` list of a chart's objects. */
  gridDivisionViewModel: GridDivisionViewModel;
  objectListViewModel: ObjectListViewModel;
  /** Review view model for review functionality. */
  reviewViewModel: ReviewViewModel;
  /** Scatter filter view model for choosing a scatter plot's categories. */
  scatterFilterViewModel: ScatterFilterViewModel;
  /** Description view model for chart description modal. */
  descriptionViewModel: DescriptionViewModel;
  /** Settings view model for application settings. */
  settingsViewModel: SettingsViewModel;
  /** Tactile connection view model for connecting the display from the chart. */
  tactileConnectionViewModel: TactileConnectionViewModel;
  /** Text view model for text display. */
  textViewModel: TextViewModel;
  /** Rotor navigation view model for rotor interface. */
  rotorNavigationViewModel: RotorNavigationViewModel;
}
