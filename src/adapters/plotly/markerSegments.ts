import type { BarPoint, ErrorBarPoint, MaidrLayer } from '../../type/grammar';
import type { PlotlyAxis, PlotlyGraphDiv, PlotlyTrace } from './types';
import { Orientation, TraceType } from '../../type/grammar';
import { factorTicks } from './scatterLabels';
import { generatePlotlySelectors, lineSelectors } from './selectors';
import { plainPlotlyText } from './text';

/**
 * ggplotly can emit an empty scatter for the logo's annotation_custom().
 * Matching stems ignores traces with no coordinates, while the general
 * reader skips only a single hidden-legend (null, null) point.
 *
 * @param trace - The trace to check
 * @returns Whether the scatter contains no coordinate on either axis
 */
export function isEmptyScatter(trace: PlotlyTrace): boolean {
  return trace.type === 'scatter' && !trace.x?.some(x => x != null) && !trace.y?.some(y => y != null);
}

/**
 * The stems of a Biblioshiny frequency chart and the year ranges of Trend
 * Topics are both one ggplotly line of pairs separated by nulls. Match
 * every pair to a separate named marker before combining the traces. The
 * extra text in a frequency chart sits slightly to the right of each dot,
 * at a position that is not itself a measurement.
 *
 * @param traces - Visible traces on this panel
 * @param indices - Their positions in Plotly's full data
 * @param yAxis - The panel's categorical axis
 * @param axes - The axis titles
 * @param gd - The rendered Plotly chart
 * @returns A lollipop layer or the bounds for the markers, if identified
 */
export function markerSegments(
  traces: readonly PlotlyTrace[],
  indices: readonly number[],
  yAxis: PlotlyAxis | undefined,
  axes: MaidrLayer['axes'],
  gd: PlotlyGraphDiv,
): MaidrLayer | null {
  if (traces.length < 2 || traces.length > 4)
    return null;
  const ticks = factorTicks(yAxis);
  if (!ticks)
    return null;

  const drawn = traces.filter(trace => !isEmptyScatter(trace));
  if (drawn.some(t => t.type !== 'scatter' || t.showlegend !== false || t.error_x?.visible || t.error_y?.visible))
    return null;
  const line = drawn.find(t => t.mode === 'lines');
  const dots = drawn.find(t => t.mode === 'markers');
  const text = drawn.find(t => t.mode === 'text');
  if (!line?.x || !line.y || !dots?.x || !dots.y || (line.fill && line.fill !== 'none')
    || drawn.length !== (text ? 3 : 2) || (text && !Array.isArray(text.text))) {
    return null;
  }

  const n = dots.x.length;
  if (!n || dots.y.length !== n || line.x.length !== 3 * n - 1 || line.y.length !== line.x.length
    || new Set(dots.y).size !== n || (text && (text.text?.length !== n || text.y?.length !== n))) {
    return null;
  }

  const ranked: BarPoint[] = [];
  const ranges: ErrorBarPoint[] = [];
  for (let i = 0; i < n; i++) {
    const slot = dots.y[i];
    const name = ticks.get(Number(slot));
    const value = dots.x[i];
    const j = 3 * i;
    const low = line.x[j];
    const high = line.x[j + 1];
    if (!name || line.y[j] !== slot || line.y[j + 1] !== slot
      || line.x[j + 2] != null || line.y[j + 2] != null
      || typeof value !== 'number' || typeof low !== 'number' || typeof high !== 'number'
      || ![value, low, high].every(Number.isFinite)) {
      return null;
    }

    if (text) {
      if (low !== 0 || high !== value || text.y?.[i] !== slot || plainPlotlyText(text.text?.[i]) !== String(value))
        return null;
      ranked.push({ x: value, y: name });
    } else {
      // Require the term's own frequency tooltip. An ordinary line that
      // happens to cross dots is not a set of quartiles.
      if (value < low || value > high || !Array.isArray(dots.text)
        || !/Term frequency:\s*\d+$/.test(plainPlotlyText(dots.text[i]))) {
        return null;
      }
      ranges.push({ x: name, y: value, yMin: low, yMax: high });
    }
  }

  const markerIndex = indices[traces.indexOf(dots)];
  return {
    id: String(text ? markerIndex : indices[traces.indexOf(line)]),
    type: text ? TraceType.LOLLIPOP : TraceType.ERROR_BAR,
    axes,
    orientation: Orientation.HORIZONTAL,
    data: text ? ranked : ranges,
    selectors: text ? generatePlotlySelectors(TraceType.DOT, markerIndex, gd) : lineSelectors([line])?.[0],
  };
}
