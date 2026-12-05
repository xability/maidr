import type { PayloadAction } from '@reduxjs/toolkit';
import type { TactileConnectionService } from '@service/tactileConnection';
import type { AppStore } from '../store';
import { createSlice } from '@reduxjs/toolkit';
import { AbstractViewModel } from './viewModel';

/**
 * What the disconnect confirmation shows.
 */
export interface TactileConnectionState {
  /**
   * The display the confirmation asks about, named when it was opened.
   */
  deviceName: string;
}

const initialState: TactileConnectionState = {
  deviceName: '',
};

const tactileConnectionSlice = createSlice({
  name: 'tactileConnection',
  initialState,
  reducers: {
    setDeviceName(state, action: PayloadAction<string>): void {
      state.deviceName = action.payload;
    },
    reset(): TactileConnectionState {
      return initialState;
    },
  },
});
const { setDeviceName, reset } = tactileConnectionSlice.actions;

/**
 * Bridges the chart's connect and disconnect key, and the confirmation it
 * opens, to the tactile connection service.
 */
export class TactileConnectionViewModel extends AbstractViewModel<TactileConnectionState> {
  private readonly tactileConnectionService: TactileConnectionService;

  /**
   * @param store - The Redux store
   * @param tactileConnectionService - Connects and disconnects the display
   */
  public constructor(store: AppStore, tactileConnectionService: TactileConnectionService) {
    super(store);
    this.tactileConnectionService = tactileConnectionService;
  }

  /**
   * Connects the display, or asks before disconnecting the one connected.
   */
  public toggle(): void {
    this.store.dispatch(setDeviceName(this.tactileConnectionService.deviceName));
    this.tactileConnectionService.toggle();
  }

  /**
   * Disconnects the display and closes the confirmation.
   */
  public confirmDisconnect(): void {
    this.tactileConnectionService.confirmDisconnect();
  }

  /**
   * Closes the confirmation, leaving the display connected.
   */
  public cancelDisconnect(): void {
    this.tactileConnectionService.cancelDisconnect();
  }

  public override dispose(): void {
    super.dispose();
    this.store.dispatch(reset());
  }

  public get state(): TactileConnectionState {
    return this.store.getState().tactileConnection;
  }
}

export default tactileConnectionSlice.reducer;
