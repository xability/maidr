import type { ScatterFilterState as ScatterFilter, ScatterLevel } from '@model/scatterGroups';
import type { PayloadAction } from '@reduxjs/toolkit';
import type { ScatterFilterService } from '@service/scatterFilter';
import type { AppStore } from '../store';
import { createSlice } from '@reduxjs/toolkit';
import { AbstractViewModel } from './viewModel';

/** What the dialog that chooses a scatter plot's categories shows. */
export interface ScatterFilterState {
  /** What the categories are of, or null when the chart does not say. */
  label: string | null;
  levels: ScatterLevel[];
  /**
   * How many times the reader has tried to apply an empty choice since they
   * last changed it. Counted so a second try is announced again.
   */
  refusals: number;
}

const initialState: ScatterFilterState = {
  label: null,
  levels: [],
  refusals: 0,
};

const scatterFilterSlice = createSlice({
  name: 'scatterFilter',
  initialState,
  reducers: {
    show(_state, action: PayloadAction<ScatterFilter>): ScatterFilterState {
      return { label: action.payload.label ?? null, levels: action.payload.levels, refusals: 0 };
    },
    setIncluded(state, action: PayloadAction<{ index: number; included: boolean }>): void {
      const level = state.levels[action.payload.index];
      if (level) {
        level.included = action.payload.included;
        state.refusals = 0;
      }
    },
    setAllIncluded(state, action: PayloadAction<boolean>): void {
      state.levels.forEach(level => (level.included = action.payload));
      state.refusals = 0;
    },
    refuse(state): void {
      state.refusals += 1;
    },
    reset(): ScatterFilterState {
      return initialState;
    },
  },
});
const { show, setIncluded, setAllIncluded, refuse, reset } = scatterFilterSlice.actions;

/** Bridges the scatter plot's category dialog to its service. */
export class ScatterFilterViewModel extends AbstractViewModel<ScatterFilterState> {
  private readonly service: ScatterFilterService;

  public constructor(store: AppStore, service: ScatterFilterService) {
    super(store);
    this.service = service;
  }

  public override dispose(): void {
    super.dispose();
    this.store.dispatch(reset());
  }

  public get state(): ScatterFilterState {
    return this.store.getState().scatterFilter;
  }

  /** Whether the layer the reader is on has categories to choose from. */
  public isAvailable(): boolean {
    return this.service.getFilter() !== null;
  }

  /** Opens the dialog on the current choice, which starts as every category. */
  public open(): void {
    const filter = this.service.getFilter();
    if (filter !== null) {
      this.store.dispatch(show(filter));
      this.service.open();
    }
  }

  /** Includes or leaves out one category, without applying it yet. */
  public setIncluded(index: number, included: boolean): void {
    this.store.dispatch(setIncluded({ index, included }));
  }

  /** Includes or leaves out every category, without applying it yet. */
  public setAllIncluded(included: boolean): void {
    this.store.dispatch(setAllIncluded(included));
  }

  /** Applies the choice and closes, or stays open when nothing is chosen. */
  public apply(): void {
    const { levels } = this.state;
    if (!levels.some(level => level.included)) {
      this.store.dispatch(refuse());
      return;
    }
    this.service.apply(levels.filter(level => !level.included).map(level => level.name));
    this.store.dispatch(reset());
  }

  /** Closes the dialog, leaving the chart as it was. */
  public cancel(): void {
    this.service.close();
    this.store.dispatch(reset());
  }
}

export default scatterFilterSlice.reducer;
