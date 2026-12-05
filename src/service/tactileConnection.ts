import type { DotPadState } from '@type/dotPad';
import type { DisplayService } from './display';
import type { NotificationService } from './notification';
import { Scope } from '@type/event';
import { t } from '@util/i18n';
import { tactileDisplay } from './tactileDisplay';

/**
 * Connects and disconnects the tactile display from the chart, without going
 * through Settings.
 *
 * One key does both. With no display connected it opens the browser's device
 * picker for the display the reader chose in Settings. With one connected it
 * asks before disconnecting, since the same chord pressed by habit to connect
 * would otherwise take the pins out from under the reader's hands.
 */
export class TactileConnectionService {
  private readonly display: DisplayService;
  private readonly notification: NotificationService;

  /**
   * @param display - Opens and closes the disconnect confirmation
   * @param notification - Announces how the connection went
   */
  public constructor(display: DisplayService, notification: NotificationService) {
    this.display = display;
    this.notification = notification;
    // Connecting must open the picker within the key press's activation,
    // which an SDK still downloading can outlast.
    void tactileDisplay.preloadSaved();
  }

  /**
   * The name of the display in use, for the confirmation to name it.
   */
  public get deviceName(): string {
    return tactileDisplay.current.deviceName ?? t('settings.tactileGenericDevice');
  }

  /**
   * Connects the display, or asks before disconnecting the one connected.
   *
   * Must be reached synchronously from the reader's key press: the browser
   * shows its device picker only while that gesture is still in progress.
   */
  public toggle(): void {
    if (tactileDisplay.isConnected) {
      this.display.toggleFocus(Scope.TACTILE_DISCONNECT);
      return;
    }
    if (tactileDisplay.current.status === 'connecting') {
      this.notification.notify(t('settings.tactileConnecting'));
      return;
    }
    void tactileDisplay.connectSaved().then((state) => {
      this.notification.notify(TactileConnectionService.describe(state));
    });
  }

  /**
   * Disconnects the display, closing the confirmation that asked, or says
   * none is connected when it went while the confirmation was open.
   */
  public confirmDisconnect(): void {
    const transport = tactileDisplay.current.transport;
    this.display.toggleFocus(Scope.TACTILE_DISCONNECT);
    // The display can drop while the confirmation is open -- unplugged,
    // switched off, taken by another frame. Then there is nothing to
    // disconnect, and naming the device it was would be wrong.
    if (!tactileDisplay.isConnected) {
      this.notification.notify(t('tactile.notConnected'));
      return;
    }
    tactileDisplay.disconnect();
    this.notification.notify(transport === 'hid'
      ? t('tactile.monarchDisconnected')
      : t('tactile.deviceDisconnected'));
  }

  /**
   * Closes the confirmation, leaving the display connected.
   */
  public cancelDisconnect(): void {
    this.display.toggleFocus(Scope.TACTILE_DISCONNECT);
  }

  /**
   * What the reader hears once a connection attempt settles.
   * @param state - The state it settled in
   */
  private static describe(state: DotPadState): string {
    if (state.status === 'connected') {
      const device = state.deviceName ?? t('settings.tactileGenericDevice');
      switch (state.transport) {
        case 'serial':
          return t('settings.tactileConnectedUsb', { device });
        case 'hid':
          return t('settings.tactileConnectedHid', { device });
        default:
          return t('settings.tactileConnectedBluetooth', { device });
      }
    }
    return state.message === '' ? t('tactile.deviceConnectFailed') : state.message;
  }
}
