import { configureStore } from '@reduxjs/toolkit';
import brailleReducer from './viewModel/brailleViewModel';
import candlestickDeltaReducer from './viewModel/candlestickDeltaViewModel';
import chatReducer from './viewModel/chatViewModel';
import commandPaletteReducer from './viewModel/commandPaletteViewModel';
import descriptionReducer from './viewModel/descriptionViewModel';
import displayReducer from './viewModel/displayViewModel';
import goToExtremaReducer from './viewModel/goToExtremaViewModel';
import gridDivisionReducer from './viewModel/gridDivisionViewModel';
import helpMenuReducer from './viewModel/helpViewModel';
import objectListReducer from './viewModel/objectListViewModel';
import reviewReducer from './viewModel/reviewViewModel';
import rotorReducer from './viewModel/rotorNavigationViewModel';
import scatterFilterReducer from './viewModel/scatterFilterViewModel';
import settingsReducer from './viewModel/settingsViewModel';
import tactileConnectionReducer from './viewModel/tactileConnectionViewModel';
import textReducer from './viewModel/textViewModel';

const reducers = {
  braille: brailleReducer,
  candlestickDelta: candlestickDeltaReducer,
  chat: chatReducer,
  commandPalette: commandPaletteReducer,
  description: descriptionReducer,
  display: displayReducer,
  goToExtrema: goToExtremaReducer,
  help: helpMenuReducer,
  gridDivision: gridDivisionReducer,
  objectList: objectListReducer,
  review: reviewReducer,
  scatterFilter: scatterFilterReducer,
  settings: settingsReducer,
  tactileConnection: tactileConnectionReducer,
  text: textReducer,
  rotor: rotorReducer,
};

/**
 * Creates a new Redux store instance with all application view model reducers.
 * Each MAIDR plot instance should have its own store for state isolation.
 */
// eslint-disable-next-line ts/explicit-function-return-type -- Return type is inferred to derive AppStore and RootState types
export function createMaidrStore() {
  return configureStore({ reducer: reducers });
}

/**
 * Type representing the application store instance.
 */
export type AppStore = ReturnType<typeof createMaidrStore>;

/**
 * Root state type derived from the store's reducer map.
 */
export type RootState = ReturnType<AppStore['getState']>;
