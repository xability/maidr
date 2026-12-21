import type { Context } from '@model/context';
import type { AudioService } from '@service/audio';
import type { AutoplayService } from '@service/autoplay';
import type { NotificationService } from '@service/notification';
import type { Command } from './command';
import { Scope } from '@type/event';
import { canInspectPoints } from '@type/navigation';
import { t } from '@util/i18n';
import { InvalidKeyCommand } from './invalidKey';

/**
 * Open a scatter row, column or grid cell for point-by-point navigation.
 */
export class EnterGridCellCommand implements Command {
  private readonly context: Context;
  private readonly notification: NotificationService;
  private readonly invalidKey: InvalidKeyCommand;

  public constructor(
    context: Context,
    notification: NotificationService,
    audio: AudioService,
    private readonly autoplay?: AutoplayService,
  ) {
    this.context = context;
    this.notification = notification;
    this.invalidKey = new InvalidKeyCommand(notification, audio);
  }

  public execute(event?: Event): void {
    // A single point outside the grid has nothing to open. Do not
    // describe it as an empty cell when Enter is bound on every chart.
    // Braille mode binds Enter for the same groups. Anywhere else it
    // answers there as it did unbound, as any key braille mode does not use:
    // with the unassigned-key warning, so a guess is never met with silence.
    if (!canInspectPoints(this.context.active)) {
      if (this.context.scope === Scope.BRAILLE) {
        this.invalidKey.execute(event);
      }
      return;
    }

    // Only an empty grid cell can fail after the capability check.
    this.autoplay?.stop();
    const success = this.context.enterGridCell();
    if (!success) {
      this.notification.notify(t('text.noPointsInCell'));
    }
  }
}

/**
 * Return to the row, column or grid cell that opened this list.
 */
export class ExitGridCellCommand implements Command {
  private readonly context: Context;

  public constructor(context: Context, private readonly autoplay?: AutoplayService) {
    this.context = context;
  }

  public execute(): void {
    // An unfinished sweep must never continue into the parent group.
    this.autoplay?.stop();
    this.context.exitGridCell();
  }
}

/**
 * Command to move to the previous point within the current group.
 */
export class GridCellMoveLeftCommand implements Command {
  private readonly context: Context;

  public constructor(context: Context) {
    this.context = context;
  }

  public execute(): void {
    this.context.moveCellPointLeft();
  }
}

/**
 * Command to move to the next point within the current group.
 */
export class GridCellMoveRightCommand implements Command {
  private readonly context: Context;

  public constructor(context: Context) {
    this.context = context;
  }

  public execute(): void {
    this.context.moveCellPointRight();
  }
}
