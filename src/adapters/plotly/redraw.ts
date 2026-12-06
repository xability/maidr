/**
 * Hearing that plotly has drawn a chart again.
 *
 * A page changes a chart it has already drawn with `Plotly.react`,
 * `Plotly.restyle`, `Plotly.update`, `Plotly.addTraces`,
 * `Plotly.extendTraces` or a second `Plotly.newPlot` on the same element.
 * Plotly ends every one of them, and a zoom, a resize and a legend click as
 * well, by emitting `plotly_afterplot`. It emits through an emitter of its
 * own that it hangs on the graph div (`gd.on`, `gd.removeListener`), never as
 * a DOM event, so `addEventListener` hears nothing.
 *
 * Whether a redraw changed anything MAIDR reads is for the caller to find
 * out; this only says that plotly drew.
 */

import type { PlotlyGraphDiv } from './types';

/** The event plotly emits once it has finished drawing a chart. */
const DRAWN_EVENT = 'plotly_afterplot';

/**
 * Calls `redrawn` each time plotly finishes drawing the chart again.
 *
 * The listener sits on the graph div's own emitter, so it goes when the div
 * does, and plotly drops it with the rest when the page calls
 * `Plotly.purge`. The returned function takes it off before then.
 *
 * @param gd - The plotly graph div.
 * @param redrawn - Called after each redraw.
 * @returns Stops listening. Safe to call more than once, and after plotly
 * has purged the chart.
 */
export function followPlotlyRedraws(gd: PlotlyGraphDiv, redrawn: () => void): () => void {
  // A graph div plotly has not given an emitter -- a static export, a chart
  // already purged -- never says it was drawn again.
  if (typeof gd.on !== 'function')
    return () => {};

  gd.on(DRAWN_EVENT, redrawn);
  return () => {
    // Read at call time: `Plotly.purge` deletes the method along with every
    // listener, and there is then nothing left to take off.
    gd.removeListener?.(DRAWN_EVENT, redrawn);
  };
}
