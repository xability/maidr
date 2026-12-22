import type { AudioService } from '@service/audio';
import type { AutoplayService } from '@service/autoplay';
import type { NotificationService } from '@service/notification';
import type { ScatterFilterViewModel } from '@state/viewModel/scatterFilterViewModel';
import type { Command } from './command';
import { t } from '@util/i18n';

/**
 * Command bound to Shift+Z: opens the dialog that chooses which categories of
 * a scatter plot to include.
 */
export class OpenScatterFilterCommand implements Command {
  /**
   * @param viewModel - The dialog's view model
   * @param notification - For saying the layer has no categories
   * @param audio - For the warning tone that goes with it
   * @param autoplay - Stopped before the dialog opens
   */
  public constructor(
    private readonly viewModel: ScatterFilterViewModel,
    private readonly notification: NotificationService,
    private readonly audio: AudioService,
    private readonly autoplay: AutoplayService,
  ) {}

  /** The key is bound on every chart, so one without categories says so. */
  public execute(): void {
    if (!this.viewModel.isAvailable()) {
      this.notification.notify(t('notification.scatterFilterUnavailable'));
      this.audio.playWarningToneIfEnabled();
      return;
    }
    this.autoplay.stop();
    this.viewModel.open();
  }
}
