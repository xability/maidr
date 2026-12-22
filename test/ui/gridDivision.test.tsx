/**
 * @jest-environment jsdom
 */

/**
 * The grid size dialog (Shift + G), from the field to the service, with the
 * real view model and service over a real scatter trace.
 */

import type { AudioService } from '@service/audio';
import type { AutoplayService } from '@service/autoplay';
import type { CommandExecutor } from '@service/commandExecutor';
import type { DisplayService } from '@service/display';
import type { SettingsService } from '@service/settings';
import type { TextService } from '@service/text';
import type { MaidrLayer } from '@type/grammar';
import { OpenGridDivisionCommand } from '@command/gridDivision';
import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { Context } from '@model/context';
import { Figure } from '@model/plot';
import { GridDivisionService } from '@service/gridDivision';
import { getKeymapForScope } from '@service/keybinding';
import { NotificationService } from '@service/notification';
import { RotorNavigationService } from '@service/rotor';
import { MaidrContext } from '@state/context';
import { createMaidrStore } from '@state/store';
import { GridDivisionViewModel } from '@state/viewModel/gridDivisionViewModel';
import { ViewModelRegistry } from '@state/viewModel/registry';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Scope } from '@type/event';
import { TraceType } from '@type/grammar';
import GridDivision from '@ui/component/GridDivision';
import { Provider } from 'react-redux';
import '@testing-library/jest-dom/jest-globals';

const POINTS = [{ x: 1, y: 1 }, { x: 9, y: 9 }];

function scatter(axis = { min: 0, max: 10, tickStep: 2 } as object, data = POINTS): MaidrLayer {
  return {
    id: 'cloud',
    type: TraceType.SCATTER,
    axes: { x: { label: 'X', ...axis }, y: { label: 'Y', ...axis } },
    data,
  } as MaidrLayer;
}

interface Fixture {
  context: Context;
  rotor: RotorNavigationService;
  viewModel: GridDivisionViewModel;
  audio: { runMuted: jest.Mock<(change: () => void) => void>; playGridDivisionTone: jest.Mock; playWarningToneIfEnabled: jest.Mock };
  said: string[];
  toggleFocus: jest.Mock<(scope: Scope) => void>;
}

/** Presses Shift + G on a layer and renders the dialog when it opens. */
function open(layer = scatter(), { lines = 1, textOff = false } = {}): Fixture {
  const context = new Context(new Figure({ id: 'f', subplots: [[{ layers: [layer] }]] }));
  const notification = new NotificationService();
  const said: string[] = [];
  notification.onChange(({ value }) => said.push(value));
  const text = { isOff: () => textOff, isTerse: () => false, format: () => 'the cell' } as unknown as TextService;
  const audio = {
    runMuted: jest.fn((change: () => void) => change()),
    playGridDivisionTone: jest.fn(),
    playWarningToneIfEnabled: jest.fn(),
  };
  const rotor = new RotorNavigationService(context, text, notification);
  const toggleFocus = jest.fn((scope: Scope) => {
    context.toggleScope(context.scope === scope ? Scope.TRACE : scope);
  });
  const store = createMaidrStore();
  const viewModel = new GridDivisionViewModel(store, new GridDivisionService(
    context,
    { toggleFocus } as unknown as DisplayService,
    rotor,
    text,
    notification,
    audio as unknown as AudioService,
    { loadSettings: () => ({ general: { brailleDisplayLines: lines, brailleDisplaySize: 20 } }) } as unknown as SettingsService,
  ));
  new OpenGridDivisionCommand(
    viewModel,
    notification,
    audio as unknown as AudioService,
    { stop: jest.fn() } as unknown as AutoplayService,
  ).execute();

  const registry = new ViewModelRegistry();
  registry.register('gridDivision', viewModel);
  if (viewModel.state.visible) {
    render(
      <Provider store={store}>
        <MaidrContext.Provider value={{ viewModelRegistry: registry, commandExecutor: {} as CommandExecutor }}>
          <GridDivision />
        </MaidrContext.Provider>
      </Provider>,
    );
  }
  return { context, rotor, viewModel, audio, said, toggleFocus };
}

const field = (): HTMLElement => screen.getByRole('combobox', { name: 'Rows and columns' });

/** The option a screen reader reads as active in the field. */
function active(): string | null {
  const id = field().getAttribute('aria-activedescendant');
  return id === null ? null : document.getElementById(id)!.textContent;
}

function press(key: string): void {
  fireEvent.keyDown(field(), { key });
}

function type(value: string): void {
  fireEvent.change(field(), { target: { value } });
}

function settle(): void {
  act(() => {
    jest.advanceTimersByTime(100);
  });
}

function grid(context: Context): unknown {
  return (context.active as unknown as { getGridDimensions: () => unknown }).getGridDimensions();
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  cleanup();
  jest.useRealTimers();
});

describe('the grid size dialog', () => {
  test('is on Shift + G on the chart and in braille', () => {
    expect(getKeymapForScope(Scope.TRACE).OPEN_GRID_DIVISION.hotkey).toBe('shift+g');
    expect(getKeymapForScope(Scope.BRAILLE).OPEN_GRID_DIVISION.hotkey).toBe('shift+g');
  });

  test('opens in the field, on the size in use, and reads each size as "by"', () => {
    open();

    expect(screen.getByRole('dialog', { name: 'Grid size' })).toBeInTheDocument();
    expect(field()).toHaveFocus();
    expect(active()).toBe('5 by 5, chart default, current');
    expect(screen.getAllByRole('option').map(option => option.textContent)).toEqual([
      '5 by 5, chart default, current',
      '2 by 2',
      '3 by 3',
      '4 by 4',
      '10 by 10',
    ]);
  });

  test('offers the size that fills a braille display of several lines', () => {
    open(scatter(), { lines: 8 });

    expect(screen.getByRole('option', { name: '8 by 20, fits your braille display' })).toBeInTheDocument();
  });

  test('takes a typed size, rows first, and says it once with the cue', () => {
    const { context, rotor, audio, said } = open();
    rotor.moveToPrevRotorUnit();

    type('4 6');
    expect(active()).toBeNull();
    press('Enter');
    settle();

    expect(grid(context)).toEqual({ rows: 4, cols: 6 });
    expect(rotor.getModeKey()).toBe('grid');
    expect(context.isRotorEnabled()).toBe(true);
    expect(context.scope).toBe(Scope.TRACE);
    expect(audio.runMuted).toHaveBeenCalledTimes(1);
    expect(audio.playGridDivisionTone).toHaveBeenCalledTimes(1);
    expect(said).toEqual(['GRID NAVIGATION: 4 by 6 GRID. the cell']);
  });

  test('already in grid navigation, says the size without the mode', () => {
    const { said } = open();

    type('3');
    press('Enter');
    settle();

    expect(said).toEqual(['Grid 3 by 3. the cell']);
  });

  test('applies the size chosen with the arrows, over anything typed before', () => {
    const { context } = open();

    type('9 9');
    press('ArrowDown');
    expect(field()).toHaveValue('');
    press('ArrowDown');
    expect(active()).toBe('2 by 2');
    press('Enter');
    settle();

    expect(grid(context)).toEqual({ rows: 2, cols: 2 });
  });

  test('goes round from either end of the sizes', () => {
    open();

    press('ArrowUp');
    expect(active()).toBe('10 by 10');
    press('ArrowDown');
    expect(active()).toBe('5 by 5, chart default, current');
  });

  test('says how to write a size it cannot read, each time, and stays open', () => {
    const { context, audio, said } = open();

    type('4 0');
    press('Enter');
    const first = screen.getByText(/Type one or two numbers from 1 to 100/);
    press('Enter');
    settle();

    expect(screen.getByText(/Type one or two numbers from 1 to 100/)).not.toBe(first);
    expect(field()).toHaveAttribute('aria-invalid', 'true');
    expect(audio.playWarningToneIfEnabled).toHaveBeenCalledTimes(2);
    expect(context.scope).toBe(Scope.GRID_DIVISION);
    expect(grid(context)).toEqual({ rows: 5, cols: 5 });
    expect(said).toEqual([]);
  });

  test('leaves the grid alone on Escape', () => {
    const { context, audio } = open();

    type('4 6');
    press('Escape');
    settle();

    expect(context.scope).toBe(Scope.TRACE);
    expect(grid(context)).toEqual({ rows: 5, cols: 5 });
    expect(audio.playGridDivisionTone).not.toHaveBeenCalled();
  });

  test('with text off, plays the cue and says nothing', () => {
    const { audio, said } = open(scatter(), { textOff: true });

    type('4');
    press('Enter');
    settle();

    expect(audio.playGridDivisionTone).toHaveBeenCalledTimes(1);
    expect(said).toEqual([]);
  });

  test('refuses a layer without a grid, with the warning tone', () => {
    const { viewModel, audio, said, toggleFocus } = open(scatter({}, [{ x: 1, y: 1 }, { x: 1, y: 9 }]));

    expect(viewModel.state.visible).toBe(false);
    expect(toggleFocus).not.toHaveBeenCalled();
    expect(said).toEqual(['This layer has no grid to divide.']);
    expect(audio.playWarningToneIfEnabled).toHaveBeenCalledTimes(1);
  });
});
