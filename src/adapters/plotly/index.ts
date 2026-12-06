/**
 * Plotly.js adapter — public API.
 *
 * Re-exports everything external consumers need from the Plotly adapter
 * modules. Internal helpers remain private to each module.
 */

export { claimPlotlyExamination, deferWhilePlotlyDraws, forgetPlotlyExamination } from './examination';
export { extractPlotlyData } from './extractor';
export { disconnectPlotlyObservers, getPlotlyOverlayLayers, isPlotlyPlot, normalizePlotlySvg } from './normalizer';
export { followPlotlyRedraws } from './redraw';
