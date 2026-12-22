import type { Context } from '@model/context';
import type { Trace } from '@model/plot';
import type { ScatterFilterState } from '@model/scatterGroups';
import type { Disposable } from '@type/disposable';
import type { DisplayService } from './display';
import type { NotificationService } from './notification';
import type { RotorNavigationService } from './rotor';
import { Scope } from '@type/event';
import { t } from '@util/i18n';

/**
 * Lets the reader choose which categories of a scatter plot to include.
 *
 * The choice is the model's to keep (see `Subplot.filterScatter`); this opens
 * and closes the dialog around it and says where the reader is afterwards.
 */
export class ScatterFilterService implements Disposable {
  private pendingAnnouncement: ReturnType<typeof setTimeout> | null = null;

  /**
   * @param context - Where the reader is
   * @param display - Moves focus into the dialog and back
   * @param rotor - Returned to data mode before the layer under it changes
   * @param notification - For saying the chart changed under the dialog
   * @param observeTrace - Registers the observers of a trace built for a choice
   */
  public constructor(
    private readonly context: Context,
    private readonly display: DisplayService,
    private readonly rotor: RotorNavigationService,
    private readonly notification: NotificationService,
    private readonly observeTrace: (trace: Trace) => void,
  ) {}

  public dispose(): void {
    this.cancelAnnouncement();
  }

  /** The categories of the layer the reader is on, or null without any. */
  public getFilter(): ScatterFilterState | null {
    return this.context.getScatterFilter();
  }

  /** Moves focus into the dialog. */
  public open(): void {
    if (this.context.scope !== Scope.SCATTER_FILTER) {
      this.display.toggleFocus(Scope.SCATTER_FILTER);
    }
  }

  /** Closes the dialog and returns to the scope it was opened from. */
  public close(): void {
    if (this.context.scope === Scope.SCATTER_FILTER) {
      this.display.toggleFocus(Scope.SCATTER_FILTER);
    }
  }

  /**
   * Closes the dialog and reads the chart without some of its categories.
   *
   * Takes what is left out rather than what is kept, so a category that a
   * live update added while the dialog was open is not lost.
   *
   * @param excluded - The categories to leave out
   */
  public apply(excluded: readonly string[]): void {
    this.close();
    // While the outgoing trace is still active, so its mode's flag is cleared
    // with it: see `MoveToNextTraceCommand`.
    const inGrid = this.rotor.getModeKey() === 'grid';
    this.rotor.resetToDataMode();
    const applied = this.context.filterScatter(excluded, this.observeTrace);
    // Back to the grid, now of the kept points. It is the only mode a scatter
    // has braille in, so the display would otherwise go on showing the grid
    // with the points that were left out.
    if (inGrid) {
      this.rotor.enterGridMode();
    }

    // After focus is back on the chart, which would talk over it.
    this.cancelAnnouncement();
    this.pendingAnnouncement = setTimeout(() => {
      this.pendingAnnouncement = null;
      if (applied) {
        this.context.notifyActiveTrace();
      } else {
        this.notification.notify(t('notification.scatterFilterUnavailable'));
      }
    }, 0);
  }

  private cancelAnnouncement(): void {
    if (this.pendingAnnouncement !== null) {
      clearTimeout(this.pendingAnnouncement);
      this.pendingAnnouncement = null;
    }
  }
}
