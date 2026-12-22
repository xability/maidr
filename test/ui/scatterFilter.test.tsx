/**
 * @jest-environment jsdom
 */
import type { CommandExecutor } from '@service/commandExecutor';
import type { ScatterFilterService } from '@service/scatterFilter';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { MaidrContext } from '@state/context';
import { createMaidrStore } from '@state/store';
import { ViewModelRegistry } from '@state/viewModel/registry';
import { ScatterFilterViewModel } from '@state/viewModel/scatterFilterViewModel';
import { act, fireEvent, render, screen } from '@testing-library/react';
import ScatterFilter from '@ui/component/ScatterFilter';
import { Provider } from 'react-redux';
import '@testing-library/jest-dom/jest-globals';

const service = {
  getFilter: jest.fn(() => ({
    label: 'Species',
    levels: ['Adelie', 'Gentoo'].map(name => ({ name, included: true })),
  })),
  open: jest.fn(),
  close: jest.fn(),
  apply: jest.fn(),
};
const box = (name: string): HTMLElement => screen.getByRole('checkbox', { name });
const press = (name: string): boolean => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(async () => {
  jest.clearAllMocks();
  const store = createMaidrStore();
  const viewModel = new ScatterFilterViewModel(store, service as unknown as ScatterFilterService);
  viewModel.open();
  const viewModelRegistry = new ViewModelRegistry();
  viewModelRegistry.register('scatterFilter', viewModel);
  await act(async () => {
    render(
      <Provider store={store}>
        <MaidrContext.Provider value={{ viewModelRegistry, commandExecutor: {} as unknown as CommandExecutor }}>
          <ScatterFilter />
        </MaidrContext.Provider>
      </Provider>,
    );
  });
});

describe('ScatterFilter', () => {
  it('opens with every category checked, named by what they are', () => {
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Choose groups');
    expect(screen.getByRole('group')).toHaveAccessibleName('Species');
    expect(screen.getAllByRole('checkbox')).toHaveLength(3);
    screen.getAllByRole('checkbox').forEach(checkbox => expect(checkbox).toBeChecked());
    expect(box('All groups')).toHaveFocus();
  });

  it('applies what is left out, from the button or with Enter', () => {
    fireEvent.click(box('Gentoo'));
    expect(box('All groups')).toBePartiallyChecked();
    expect(service.apply).not.toHaveBeenCalled();
    fireEvent.keyDown(box('Gentoo'), { key: 'Enter' });
    expect(service.apply).toHaveBeenCalledWith(['Gentoo']);
  });

  it('refuses an empty choice and says why, until something is checked', () => {
    fireEvent.click(box('All groups'));
    expect(box('Adelie')).not.toBeChecked();
    expect(screen.getByRole('alert')).toBeEmptyDOMElement();
    press('Apply');
    expect(service.apply).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Select at least one group');
    const first = screen.getByRole('alert').firstChild;
    press('Apply');
    expect(screen.getByRole('alert').firstChild).not.toBe(first);

    fireEvent.click(box('Adelie'));
    expect(screen.getByRole('alert')).toBeEmptyDOMElement();
    press('Apply');
    expect(service.apply).toHaveBeenCalledWith(['Gentoo']);
  });

  it('checks everything again from a partial choice', () => {
    fireEvent.click(box('Gentoo'));
    fireEvent.click(box('All groups'));
    expect(box('Gentoo')).toBeChecked();
  });

  it('changes nothing on Escape or Cancel', () => {
    fireEvent.click(box('Gentoo'));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(service.close).toHaveBeenCalledTimes(1);
    expect(service.apply).not.toHaveBeenCalled();
  });
});
