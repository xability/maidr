import type { CommandContext } from '@command/command';
import type { DisplayService } from '@service/display';
import type { SettingsService } from '@service/settings';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Mousebindingservice } from '@service/keybinding';
import { Scope } from '@type/event';

/**
 * A browser sends a `pointermove` when the page moves under a pointer at
 * rest, too. Only a pointer the reader moved takes them to another point.
 */
describe('hover navigation with a pointer at rest', () => {
  let plot: EventTarget;
  let moveToPoint: jest.Mock;
  let service: Mousebindingservice;

  const pointerMove = (x: number, y: number, movementX = 0): void => {
    plot.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: x, clientY: y, movementX, movementY: 0 }));
  };

  beforeEach(() => {
    plot = new EventTarget();
    moveToPoint = jest.fn(() => null);
    service = new Mousebindingservice(
      {
        context: { scope: Scope.TRACE, moveToPointAndGetPointerGuidance: moveToPoint },
        audioService: { playPointerGuidance: jest.fn() },
      } as unknown as CommandContext,
      {
        loadSettings: () => ({ general: { hoverMode: 'pointermove' } }),
        addObserver: jest.fn(),
        removeObserver: jest.fn(),
      } as unknown as SettingsService,
      { plot } as unknown as DisplayService,
    );
    service.registerEvents();
  });

  afterEach(() => service.dispose());

  it('stays put when the page scrolls under a pointer not yet seen', () => {
    pointerMove(100, 100);
    expect(moveToPoint).not.toHaveBeenCalled();
  });

  it('stays put when the page scrolls under a pointer that moved before', () => {
    pointerMove(100, 100, 5);
    pointerMove(100, 100);
    expect(moveToPoint).toHaveBeenCalledTimes(1);
  });

  it('stays put when the chart scrolls under a pointer that left it and rests elsewhere', () => {
    pointerMove(100, 100, 5);
    plot.dispatchEvent(new Event('pointerleave'));
    pointerMove(300, 300);
    expect(moveToPoint).toHaveBeenCalledTimes(1);
  });

  it('follows the first move that reports its movement', () => {
    pointerMove(100, 100, 5);
    expect(moveToPoint).toHaveBeenCalledWith(100, 100);
  });

  it('follows a pointer whose browser reports no movement from its second position', () => {
    pointerMove(100, 100);
    pointerMove(101, 100);
    expect(moveToPoint).toHaveBeenCalledTimes(1);
    expect(moveToPoint).toHaveBeenCalledWith(101, 100);
  });
});
