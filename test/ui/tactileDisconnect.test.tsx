/**
 * @jest-environment jsdom
 */

/**
 * Component tests for the confirmation the chart's tactile connect key opens
 * when a display is already connected.
 *
 * The contract is the reader's: the question is announced the moment the
 * dialog opens, it names the display it is about, and Enter disconnects while
 * Escape or Cancel keeps the display.
 */

import type { CommandExecutor } from '@service/commandExecutor';
import type { TactileConnectionViewModel } from '@state/viewModel/tactileConnectionViewModel';
import { describe, expect, it, jest } from '@jest/globals';
import { MaidrContext } from '@state/context';
import { createMaidrStore } from '@state/store';
import { ViewModelRegistry } from '@state/viewModel/registry';
import { act, fireEvent, render, screen } from '@testing-library/react';
import TactileDisconnect from '@ui/component/TactileDisconnect';
import { Provider } from 'react-redux';
import '@testing-library/jest-dom/jest-globals';

/** The `TactileConnectionViewModel` surface the dialog calls. */
type TactileConnectionStub = Pick<TactileConnectionViewModel, 'confirmDisconnect' | 'cancelDisconnect'>;

/**
 * Renders the dialog as `App` does, with a stub view model and the production
 * store seeded with the device the dialog names.
 * @param deviceName - The display the dialog asks about
 */
async function renderDialog(deviceName: string): Promise<TactileConnectionStub> {
  const viewModel: TactileConnectionStub = {
    confirmDisconnect: jest.fn(),
    cancelDisconnect: jest.fn(),
  };
  const registry = new ViewModelRegistry();
  registry.register('tactileConnection', viewModel as TactileConnectionViewModel);

  const store = createMaidrStore();
  store.dispatch({ type: 'tactileConnection/setDeviceName', payload: deviceName });

  // Inside `act` and awaited: the focused button's ripple settles a tick after
  // mounting, and would otherwise update outside it.
  await act(async () => {
    render(
      <Provider store={store}>
        <MaidrContext.Provider
          value={{
            viewModelRegistry: registry,
            commandExecutor: {} as unknown as CommandExecutor,
          }}
        >
          <TactileDisconnect />
        </MaidrContext.Provider>
      </Provider>,
    );
  });
  return viewModel;
}

describe('TactileDisconnect', () => {
  it('should open as an alert dialog named by its question and described by the device', async () => {
    await renderDialog('DotPad320A');

    const dialog = screen.getByRole('alertdialog');

    expect(dialog).toHaveAccessibleName('Disconnect the tactile display?');
    expect(dialog).toHaveAccessibleDescription('Connected to DotPad320A.');
  });

  it('should put focus on Disconnect, so Enter confirms', async () => {
    await renderDialog('DotPad320A');

    expect(screen.getByRole('button', { name: 'Disconnect' })).toHaveFocus();
  });

  it('should disconnect when the reader confirms', async () => {
    const viewModel = await renderDialog('DotPad320A');

    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));

    expect(viewModel.confirmDisconnect).toHaveBeenCalledTimes(1);
    expect(viewModel.cancelDisconnect).not.toHaveBeenCalled();
  });

  it('should keep the display when the reader cancels', async () => {
    const viewModel = await renderDialog('DotPad320A');

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(viewModel.cancelDisconnect).toHaveBeenCalledTimes(1);
    expect(viewModel.confirmDisconnect).not.toHaveBeenCalled();
  });

  it('should keep the display when the reader presses Escape', async () => {
    const viewModel = await renderDialog('DotPad320A');

    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });

    expect(viewModel.cancelDisconnect).toHaveBeenCalledTimes(1);
    expect(viewModel.confirmDisconnect).not.toHaveBeenCalled();
  });
});
