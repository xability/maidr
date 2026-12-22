import type { PayloadAction } from '@reduxjs/toolkit';
import type { GridDivisionOption, GridDivisionService } from '@service/gridDivision';
import type { AppStore } from '@state/store';
import type { GridDivision } from '@type/navigation';
import { createSlice } from '@reduxjs/toolkit';
import { setValue as setRotorValue } from '@state/viewModel/rotorNavigationViewModel';
import { AbstractViewModel } from '@state/viewModel/viewModel';
import { MAX_GRID_DIVISION, parseGridDivision } from '@util/gridDivision';
import { t } from '@util/i18n';

export interface GridDivisionState {
  visible: boolean;
  options: GridDivisionOption[];
  /** The option Enter would apply, or -1 while the reader is typing a size. */
  selectedIndex: number;
  /** What the reader has typed. */
  draft: string;
  /** Why the typed size was refused; the id makes a repeat a new announcement. */
  error: { id: number; text: string } | null;
}

const initialState: GridDivisionState = {
  visible: false,
  options: [],
  selectedIndex: -1,
  draft: '',
  error: null,
};

/**
 * The option for the size in force.
 * @param options - The options on offer
 * @returns Its index
 */
function currentIndex(options: readonly GridDivisionOption[]): number {
  return Math.max(0, options.findIndex(option => option.current));
}

const gridDivisionSlice = createSlice({
  name: 'gridDivision',
  initialState,
  reducers: {
    show(_state, action: PayloadAction<GridDivisionOption[]>): GridDivisionState {
      const options = action.payload;
      return { ...initialState, visible: true, options, selectedIndex: currentIndex(options) };
    },
    hide(state): void {
      state.visible = false;
    },
    select(state, action: PayloadAction<number>): void {
      state.selectedIndex = action.payload;
      state.draft = '';
      state.error = null;
    },
    edit(state, action: PayloadAction<string>): void {
      state.draft = action.payload;
      state.selectedIndex = action.payload === '' ? currentIndex(state.options) : -1;
      state.error = null;
    },
    fail(state, action: PayloadAction<string>): void {
      state.error = { id: (state.error?.id ?? 0) + 1, text: action.payload };
    },
    reset(): GridDivisionState {
      return initialState;
    },
  },
});

const { show, hide, select, edit, fail, reset } = gridDivisionSlice.actions;

/**
 * The grid size dialog's state: the sizes on offer, which one is selected,
 * and the size being typed. Typing and choosing replace each other, so Enter
 * always applies the one the reader touched last.
 */
export class GridDivisionViewModel extends AbstractViewModel<GridDivisionState> {
  private readonly service: GridDivisionService;

  public constructor(store: AppStore, service: GridDivisionService) {
    super(store);
    this.service = service;
  }

  public override dispose(): void {
    super.dispose();
    this.store.dispatch(reset());
  }

  public get state(): GridDivisionState {
    return this.store.getState().gridDivision;
  }

  /**
   * Opens the dialog on the size in force.
   * @returns False when the layer has no grid
   */
  public open(): boolean {
    const options = this.service.getOptions();
    if (options === null) {
      return false;
    }
    this.store.dispatch(show(options));
    this.service.enterScope();
    return true;
  }

  /** Closes the dialog and leaves the grid as it is. */
  public hide(): void {
    this.store.dispatch(hide());
    this.service.close();
  }

  /**
   * Moves the selection, round from either end to the other.
   * @param step - 1 for the next option, -1 for the previous
   */
  public moveBy(step: 1 | -1): void {
    const { options, selectedIndex } = this.state;
    const from = selectedIndex === -1 && step === -1 ? 0 : selectedIndex;
    this.store.dispatch(select((from + step + options.length) % options.length));
  }

  /**
   * Takes what the reader has typed.
   * @param draft - The input's text
   */
  public type(draft: string): void {
    this.store.dispatch(edit(draft));
  }

  /** Applies the typed size, or the selected one when nothing is typed. */
  public confirm(): void {
    const { options, selectedIndex, draft } = this.state;
    const division = options[selectedIndex] ?? parseGridDivision(draft);
    if (division === null) {
      this.store.dispatch(fail(t('dialogs.gridDivisionInvalid', { max: MAX_GRID_DIVISION })));
      this.service.refuse();
      return;
    }
    this.apply(division);
  }

  /**
   * Applies an option, as clicking it does.
   * @param index - The option
   */
  public choose(index: number): void {
    const option = this.state.options[index];
    if (option !== undefined) {
      this.apply(option);
    }
  }

  private apply({ rows, cols }: GridDivision): void {
    this.hide();
    // The rotor's mode name may be of a mode the reader is about to leave.
    this.store.dispatch(setRotorValue(null));
    this.service.apply({ rows, cols });
  }
}

export default gridDivisionSlice.reducer;
