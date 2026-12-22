import type { AudioService } from '@service/audio';
import type { AutoplayService } from '@service/autoplay';
import type { NotificationService } from '@service/notification';
import type { GridDivisionViewModel } from '@state/viewModel/gridDivisionViewModel';
import type { Command } from './command';
import { t } from '@util/i18n';

/**
 * Opens the dialog that sets how many rows and columns a scatter plot's grid
 * is cut into. A layer without a grid says so, with the warning tone.
 */
export class OpenGridDivisionCommand implements Command {
  public constructor(
    private readonly gridDivisionViewModel: GridDivisionViewModel,
    private readonly notificationService: NotificationService,
    private readonly audioService: AudioService,
    private readonly autoplayService: AutoplayService,
  ) {}

  public execute(): void {
    // Autoplay would keep moving the cursor under the dialog.
    this.autoplayService.stop();
    if (!this.gridDivisionViewModel.open()) {
      this.notificationService.notify(t('text.noGrid'));
      this.audioService.playWarningToneIfEnabled();
    }
  }
}
