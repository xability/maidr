import type { Context } from '@model/context';
import type { AudioService } from '@service/audio';
import type { DisplayService } from '@service/display';
import type { NotificationService } from '@service/notification';
import type { RotorNavigationService } from '@service/rotor';
import type { SettingsService } from '@service/settings';
import type { TextService } from '@service/text';
import type { Disposable } from '@type/disposable';
import type { GridDivision, GridNavigable } from '@type/navigation';
import { AbstractTrace } from '@model/abstract';
import { Scope } from '@type/event';
import { isGridNavigable } from '@type/navigation';
import { MAX_GRID_DIVISION, sameDivision } from '@util/gridDivision';
import { t } from '@util/i18n';

/** Square divisions every chart offers, from an overview to a close look. */
const PRESETS: readonly GridDivision[] = [2, 3, 4, 5, 10].map(n => ({ rows: n, cols: n }));

/** One size the dialog offers. */
export interface GridDivisionOption extends GridDivision {
  /** What it is called: "5 by 5, current". */
  readonly label: string;
  readonly current: boolean;
}

/**
 * The grid size behind Shift + G: which sizes a scatter plot's grid can be cut
 * into, and cutting it into the one the reader picks.
 */
export class GridDivisionService implements Disposable {
  /** The change waiting for focus to return to the chart. */
  private pending: ReturnType<typeof setTimeout> | null = null;

  public constructor(
    private readonly context: Context,
    private readonly display: DisplayService,
    private readonly rotor: RotorNavigationService,
    private readonly text: TextService,
    private readonly notification: NotificationService,
    private readonly audio: AudioService,
    private readonly settings: SettingsService,
  ) {}

  public dispose(): void {
    this.cancelPending();
  }

  /**
   * The sizes on offer for the layer the reader is on: the chart's own first,
   * the presets, one line and cell per braille cell on a multi-line braille
   * display, and the size in force when it is none of those.
   * @returns The options, or null when the layer has no grid
   */
  public getOptions(): GridDivisionOption[] | null {
    const authored = this.activeGrid()?.getAuthoredGrid();
    const current = this.activeGrid()?.getGridDimensions();
    if (!authored || !current) {
      return null;
    }

    const named: { division: GridDivision; note: string | null }[] = [
      { division: authored, note: t('dialogs.gridDivisionChartDefault') },
      ...PRESETS.map(division => ({ division, note: null })),
    ];
    const { brailleDisplayLines, brailleDisplaySize } = this.settings.loadSettings().general;
    if (brailleDisplayLines > 1) {
      named.push({
        division: { rows: brailleDisplayLines, cols: Math.min(brailleDisplaySize, MAX_GRID_DIVISION) },
        note: t('dialogs.gridDivisionBraille'),
      });
    }
    named.push({ division: current, note: null });

    return named
      .filter(({ division }, i) => named.findIndex(other => sameDivision(other.division, division)) === i)
      .map(({ division, note }) => {
        const isCurrent = sameDivision(division, current);
        const parts = [
          t('dialogs.gridDivisionSize', { rows: division.rows, cols: division.cols }),
          ...(note === null ? [] : [note]),
          ...(isCurrent ? [t('dialogs.objectListCurrent')] : []),
        ];
        return { ...division, label: parts.join(t('dialogs.objectListSeparator')), current: isCurrent };
      });
  }

  /** Puts the reader in the dialog's scope. */
  public enterScope(): void {
    if (this.context.scope !== Scope.GRID_DIVISION) {
      this.display.toggleFocus(Scope.GRID_DIVISION);
    }
  }

  /** Leaves the dialog's scope for the one that opened it, the chart or braille. */
  public close(): void {
    if (this.context.scope === Scope.GRID_DIVISION) {
      this.display.toggleFocus(Scope.GRID_DIVISION);
    }
  }

  /** The tone for a size that cannot be read, beside the dialog's message. */
  public refuse(): void {
    this.audio.playWarningToneIfEnabled();
  }

  /**
   * Cuts the grid once the dialog has closed, moving the reader into grid
   * navigation if they are not in it, then says the new size and the cell they
   * are in, with the cue of a grid being cut.
   *
   * Waits a turn for the chart to have focus again, as a jump from the object
   * list does, so the announcement is not talked over by the refocus.
   * @param division - The size to cut the grid into
   */
  public apply(division: GridDivision): void {
    this.cancelPending();
    this.pending = setTimeout(() => {
      this.pending = null;
      this.divide(division);
    }, 0);
  }

  private divide({ rows, cols }: GridDivision): void {
    const trace = this.activeGrid();
    const authored = trace?.getAuthoredGrid();
    if (!trace || !authored) {
      // Live data can replace the chart under an open dialog.
      this.notification.notify(t('text.noGrid'));
      this.audio.playWarningToneIfEnabled();
      return;
    }

    trace.setGridDivision(sameDivision({ rows, cols }, authored) ? null : { rows, cols });
    const entered = this.rotor.enterGridMode();

    // One cue and one sentence. The cell's own tones would sound over the cue,
    // and its own text would be a second announcement; Space replays the cell.
    this.audio.runMuted(() => {
      if (!this.context.enterIfInitialEntry()) {
        trace.notifyStateUpdate();
      }
    });
    this.audio.playGridDivisionTone();
    if (this.text.isOff()) {
      return;
    }
    this.notification.notify(t('notification.gridDivided', {
      grid: entered ?? t('notification.gridSize', { rows, cols }),
      cell: this.text.format(trace.state),
    }));
  }

  /**
   * The layer the reader is on, when it has a grid.
   * @returns The trace, or null
   */
  private activeGrid(): (AbstractTrace & GridNavigable) | null {
    const trace = this.context.active;
    return trace instanceof AbstractTrace && isGridNavigable(trace) && trace.supportsGridMode()
      ? trace
      : null;
  }

  private cancelPending(): void {
    if (this.pending !== null) {
      clearTimeout(this.pending);
      this.pending = null;
    }
  }
}
