import type { DisplayService } from '@service/display';
import type { NotificationService } from '@service/notification';
import type { DotPadState } from '@type/dotPad';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { TactileConnectionService } from '@service/tactileConnection';
import { tactileDisplay } from '@service/tactileDisplay';
import { Scope } from '@type/event';

/**
 * Tests for `src/service/tactileConnection.ts`, behind the chart's tactile
 * connect key.
 *
 * What a reader loses when it goes wrong is quiet: a picker that never opens
 * because something was awaited first, a display disconnected by a key
 * pressed out of habit, or an attempt that settles with nothing said. So the
 * cases pin when the picker opens, that a connected display is only ever
 * asked about, and what is announced.
 */

jest.mock('@service/tactileDisplay', () => ({
  tactileDisplay: {
    isConnected: false,
    current: { status: 'disconnected', deviceName: null, transport: null, geometry: null, message: '' },
    connectSaved: jest.fn(),
    preloadSaved: jest.fn(async () => {}),
    disconnect: jest.fn(),
  },
}));

interface MockDisplay {
  isConnected: boolean;
  current: DotPadState;
  connectSaved: jest.Mock<() => Promise<DotPadState>>;
  preloadSaved: jest.Mock<() => Promise<void>>;
  disconnect: jest.Mock<() => void>;
}

const mockDisplay = tactileDisplay as unknown as MockDisplay;

const DISCONNECTED: DotPadState = { status: 'disconnected', deviceName: null, transport: null, geometry: null, message: '' };

/**
 * Settles every promise already queued.
 */
function flush(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 0));
}

describe('TactileConnectionService', () => {
  let toggleFocus: jest.Mock<(focus: Scope) => void>;
  let notify: jest.Mock<(message: string) => void>;
  let service: TactileConnectionService;

  beforeEach(() => {
    jest.clearAllMocks();
    mockDisplay.isConnected = false;
    mockDisplay.current = DISCONNECTED;
    toggleFocus = jest.fn();
    notify = jest.fn();
    service = new TactileConnectionService(
      { toggleFocus } as unknown as DisplayService,
      { notify } as unknown as NotificationService,
    );
  });

  it('should fetch the saved display\'s SDK ahead of the key press', () => {
    expect(mockDisplay.preloadSaved).toHaveBeenCalledTimes(1);
  });

  describe('with no display connected', () => {
    it('should open the device picker within the key press', () => {
      mockDisplay.connectSaved.mockReturnValue(new Promise(() => {}));

      service.toggle();

      expect(mockDisplay.connectSaved).toHaveBeenCalledTimes(1);
      expect(toggleFocus).not.toHaveBeenCalled();
    });

    it('should announce the display once it connects', async () => {
      mockDisplay.connectSaved.mockResolvedValue({
        ...DISCONNECTED,
        status: 'connected',
        deviceName: 'DotPad320A',
        transport: 'bluetooth',
      });

      service.toggle();
      await flush();

      expect(notify).toHaveBeenCalledWith('Connected to DotPad320A over Bluetooth. Press b on the chart to show it.');
    });

    it('should name the connection over USB and WebHID as Settings does', async () => {
      mockDisplay.connectSaved.mockResolvedValueOnce({
        ...DISCONNECTED,
        status: 'connected',
        deviceName: 'DotPad320A',
        transport: 'serial',
      });
      mockDisplay.connectSaved.mockResolvedValueOnce({
        ...DISCONNECTED,
        status: 'connected',
        deviceName: 'Monarch',
        transport: 'hid',
      });

      service.toggle();
      await flush();
      service.toggle();
      await flush();

      expect(notify.mock.calls).toEqual([
        ['Connected to DotPad320A over USB. Press b on the chart to show it.'],
        ['Connected to Monarch. Press b on the chart to show it.'],
      ]);
    });

    it('should say why when the attempt fails', async () => {
      mockDisplay.connectSaved.mockResolvedValue({
        ...DISCONNECTED,
        status: 'failed',
        message: 'No DotPad was selected.',
      });

      service.toggle();
      await flush();

      expect(notify).toHaveBeenCalledWith('No DotPad was selected.');
    });

    it('should still say something when a failure carries no message', async () => {
      mockDisplay.connectSaved.mockResolvedValue({ ...DISCONNECTED, status: 'failed' });

      service.toggle();
      await flush();

      expect(notify).toHaveBeenCalledWith('Could not connect to the DotPad.');
    });

    it('should not open a second picker while one is open', () => {
      mockDisplay.current = { ...DISCONNECTED, status: 'connecting' };

      service.toggle();

      expect(mockDisplay.connectSaved).not.toHaveBeenCalled();
      expect(notify).toHaveBeenCalledWith('Connecting…');
    });
  });

  describe('with a display connected', () => {
    beforeEach(() => {
      mockDisplay.isConnected = true;
      mockDisplay.current = { ...DISCONNECTED, status: 'connected', deviceName: 'DotPad320A', transport: 'bluetooth' };
    });

    it('should ask before disconnecting rather than disconnect', () => {
      service.toggle();

      expect(toggleFocus).toHaveBeenCalledWith(Scope.TACTILE_DISCONNECT);
      expect(mockDisplay.disconnect).not.toHaveBeenCalled();
      expect(mockDisplay.connectSaved).not.toHaveBeenCalled();
    });

    it('should name the display the confirmation asks about', () => {
      expect(service.deviceName).toBe('DotPad320A');
    });

    it('should disconnect, close the confirmation and say so once confirmed', () => {
      service.confirmDisconnect();

      expect(toggleFocus).toHaveBeenCalledWith(Scope.TACTILE_DISCONNECT);
      expect(mockDisplay.disconnect).toHaveBeenCalledTimes(1);
      expect(notify).toHaveBeenCalledWith('DotPad disconnected');
    });

    it('should name a Monarch when it is the one disconnected', () => {
      mockDisplay.current = { ...mockDisplay.current, deviceName: 'Monarch', transport: 'hid' };

      service.confirmDisconnect();

      expect(notify).toHaveBeenCalledWith('Monarch disconnected');
    });

    it('should say none is connected when the display went while the confirmation was open', () => {
      mockDisplay.isConnected = false;
      mockDisplay.current = { ...DISCONNECTED, message: 'Monarch disconnected' };

      service.confirmDisconnect();

      expect(toggleFocus).toHaveBeenCalledWith(Scope.TACTILE_DISCONNECT);
      expect(mockDisplay.disconnect).not.toHaveBeenCalled();
      expect(notify).toHaveBeenCalledWith('No tactile display is connected');
    });

    it('should leave the display connected when the reader cancels', () => {
      service.cancelDisconnect();

      expect(toggleFocus).toHaveBeenCalledWith(Scope.TACTILE_DISCONNECT);
      expect(mockDisplay.disconnect).not.toHaveBeenCalled();
      expect(notify).not.toHaveBeenCalled();
    });
  });
});
