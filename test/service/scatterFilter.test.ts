import type { Context } from '@model/context';
import type { DisplayService } from '@service/display';
import type { NotificationService } from '@service/notification';
import type { RotorNavigationService } from '@service/rotor';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ScatterFilterService } from '@service/scatterFilter';
import { Scope } from '@type/event';

describe('ScatterFilterService', () => {
  const calls: string[] = [];
  const filterScatter = jest.fn(() => true);
  const context = {
    scope: Scope.SCATTER_FILTER as Scope,
    filterScatter: () => {
      calls.push('filter');
      return filterScatter();
    },
    notifyActiveTrace: () => calls.push('announce'),
  };
  const notify = jest.fn();
  let mode = 'data';
  let service: ScatterFilterService;

  beforeEach(() => {
    jest.useFakeTimers();
    calls.length = 0;
    mode = 'data';
    notify.mockClear();
    service = new ScatterFilterService(
      context as unknown as Context,
      { toggleFocus: () => calls.push('focus') } as unknown as DisplayService,
      {
        getModeKey: () => mode,
        resetToDataMode: () => calls.push('rotor'),
        enterGridMode: () => calls.push('grid'),
      } as unknown as RotorNavigationService,
      { notify } as unknown as NotificationService,
      () => {},
    );
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('leaves the rotor mode before the layer changes, and speaks after focus is back', () => {
    service.apply(['A']);
    expect(calls).toEqual(['focus', 'rotor', 'filter']);
    jest.runAllTimers();
    expect(calls).toEqual(['focus', 'rotor', 'filter', 'announce']);
    expect(notify).not.toHaveBeenCalled();
  });

  it('returns a reader who was in the grid to the grid, before speaking', () => {
    mode = 'grid';
    service.apply(['A']);
    jest.runAllTimers();
    expect(calls).toEqual(['focus', 'rotor', 'filter', 'grid', 'announce']);
  });

  it('speaks once for two choices applied in the same turn', () => {
    service.apply(['A']);
    service.apply(['B']);
    jest.runAllTimers();
    expect(calls.filter(call => call === 'announce')).toHaveLength(1);
  });

  it('says so when the chart changed under the dialog', () => {
    filterScatter.mockReturnValueOnce(false);
    service.apply(['A']);
    jest.runAllTimers();
    expect(calls).not.toContain('announce');
    expect(notify).toHaveBeenCalledWith('This layer has no groups to choose from');
  });

  it('says nothing once disposed', () => {
    service.apply(['A']);
    service.dispose();
    jest.runAllTimers();
    expect(calls).not.toContain('announce');
  });
});
