import type { MaidrLayer, ScatterPoint } from '../../type/grammar';
import type { PlotlyAnnotation, PlotlyAxis, PlotlyTrace } from './types';
import { TraceType } from '../../type/grammar';
import { plainPlotlyText } from './text';

/**
 * Names of discrete slots carried on a linear axis by ggplotly. Its factors
 * are 1-based integer positions, even after coord_flip(). In contrast to a
 * scale formatter, the tick labels are names and the ticks number every slot.
 *
 * @param axis - One resolved axis
 * @returns The name of each position, or undefined for a numeric scale
 */
export function factorTicks(axis?: PlotlyAxis): Map<number, string> | undefined {
  const values = axis?.tickvals;
  const labels = axis?.ticktext;
  if (axis?.tickmode !== 'array' || (axis.type && axis.type !== 'linear')
    || !values?.length || values.length !== labels?.length) {
    return undefined;
  }

  const names = new Map<number, string>();
  for (let i = 0; i < values.length; i++) {
    const name = plainPlotlyText(labels[i]);
    // ggplotly's inverse scale transform can put the sixth tick at
    // 6.000000000000001 while the actual markers stay at exactly 6.
    const slot = i + 1;
    if (!Number.isFinite(values[i]) || Math.abs(values[i] - slot) > 8 * Number.EPSILON * slot || !name)
      return undefined;
    names.set(slot, name);
  }
  return labels.some(label => /\p{L}/u.test(String(label))) ? names : undefined;
}

/**
 * Biblioshiny's degreePlot numbers its nodes by row and names them in
 * the tooltip. Keep the row order and the unrounded y measurements.
 *
 * @param trace - The single degree curve, including its markers
 * @param xLabel - The horizontal axis title
 * @param yLabel - The vertical axis title
 * @returns Node names when every tooltip agrees with the drawn curve
 */
export function degreeNodeNames(trace: PlotlyTrace, xLabel?: string, yLabel?: string): string[] | undefined {
  const { x, y, text } = trace;
  if (xLabel !== 'Node' || yLabel !== 'Cumulative Degree' || trace.type !== 'scatter'
    || (trace.mode !== 'markers+lines' && trace.mode !== 'lines+markers')
    || trace.showlegend !== false || trace.hoverinfo !== 'text' || !Array.isArray(text)
    || x?.length !== text.length || y?.length !== text.length) {
    return undefined;
  }

  const names: string[] = [];
  for (let i = 0; i < text.length; i++) {
    const match = /^(.+) - Degree (\d+(?:\.\d+)?)$/.exec(plainPlotlyText(text[i]));
    const degree = y[i];
    // degreePlot rounds to three decimal places only for display.
    if (!match || x[i] !== i + 1 || typeof degree !== 'number' || !Number.isFinite(degree)
      || Math.abs(degree - Number(match[2])) > 0.0005 + Number.EPSILON) {
      return undefined;
    }
    names.push(match[1]);
  }
  return names;
}

interface Position {
  value: number;
  label?: string;
}

/**
 * Map each category to the slot Plotly drew it in, across all traces of
 * the panel. A real category axis uses zero-based slots in _categories,
 * while ggplotly can carry names as tick text over numeric positions.
 *
 * @param axis - The axis the trace uses
 * @returns A reader of the trace's raw coordinates
 */
export function scatterPosition(axis?: PlotlyAxis): (raw: number | string) => Position {
  const ticks = factorTicks(axis);
  const positions = new Map<string, number>();
  if (axis?.type === 'category')
    axis._categories?.forEach((name, i) => positions.set(String(name), i));

  return (raw) => {
    const slot = positions.get(String(raw));
    if (slot !== undefined)
      return { value: slot, label: plainPlotlyText(raw) };
    const value = Number(raw);
    return { value, label: ticks?.get(value) };
  };
}

/**
 * Biblioshiny's conceptual structure and thematic maps attach the term
 * to the marker's tooltip, including points with no visible text. A scalar
 * tooltip shared across a whole series identifies no individual point.
 *
 * @param trace - The trace as rendered
 * @param index - The original data index, before dropping gaps
 * @returns A point's label, or empty text
 */
export function scatterLabel(trace: PlotlyTrace, index: number): string {
  for (const source of [trace.hovertext, trace.text]) {
    const label = plainPlotlyText(Array.isArray(source) ? source[index] : trace.x?.length === 1 ? source : undefined);
    if (label)
      return label;
  }
  return '';
}

/** Map axes whose marker tooltips name each observation in bibliometrix 5.6. */
export function bibliometricMap(x?: string, y?: string): 'cluster' | 'contribution' | 'dominance' | undefined {
  if ((x === 'Centrality' && y === 'Impact')
    || (x === 'Relevance degree (Centrality)' && y === 'Development degree (Density)')) {
    return 'cluster';
  }
  if (/^Dim 1(?: \([\d.]+%\))?$/.test(x ?? '') && /^Dim 2(?: \([\d.]+%\))?$/.test(y ?? ''))
    return 'contribution';
  return x === 'N. of Articles' && y === 'Dominance Factor' ? 'dominance' : undefined;
}

/**
 * Biblioshiny encodes three different measurements with marker size.
 * Use the value printed in each tooltip only when every point matches the
 * same map. A generic size scale survives a partially matching trace.
 */
function mapMeasure(data: ScatterPoint[], x?: string, y?: string): string | undefined {
  const map = bibliometricMap(x, y);
  if (!map)
    return undefined;
  const cluster = map === 'cluster';
  const contribution = map === 'contribution';

  const values: { label: string; z: number }[] = [];
  for (const point of data) {
    const text = point.label ?? '';
    let label: string;
    let z: number;
    if (cluster) {
      const match = /^Cluster frequency: (\d+(?:\.\d+)?) (.+)$/.exec(text);
      if (!match)
        return undefined;
      z = Number(match[1]);
      label = match[2];
    } else if (contribution) {
      const match = /^(.+) Contribute: (\d+(?:\.\d+)?)$/.exec(text);
      if (!match)
        return undefined;
      z = Number(match[2]);
      label = match[1];
    } else {
      const match = /^(.+) Articles: (\d+) Multi-authored: (\d+) First-authored: (\d+) Dominance Factor: ([\d.]+)$/.exec(text);
      if (!match || Number(match[2]) !== point.x || !(Math.abs(Number(match[5]) - point.y) <= 0.0005 + Number.EPSILON))
        return undefined;
      z = Number(match[3]);
      label = `${match[1]}, First-authored: ${match[4]}`;
    }
    if (!Number.isFinite(z))
      return undefined;
    values.push({ label, z });
  }
  data.forEach((point, i) => Object.assign(point, values[i]));
  if (cluster)
    return 'Cluster frequency';
  return contribution ? 'Contribution' : 'Multi-authored articles';
}

/**
 * ggplotly scales the bubbles of a Trend Topics or author production
 * chart to pixel diameters. The count itself is still in the tooltip.
 * Use it only if every tooltip agrees with its position and its category,
 * so no point on the count scale is measured in pixels.
 *
 * @param data - The newly read markers, in trace order
 * @param axes - The panel's axes
 * @returns The name of the measurement substituted for the diameters
 */
export function applyBubbleCounts(data: ScatterPoint[], axes: MaidrLayer['axes']): string | undefined {
  const category = axes?.y?.label;
  if (axes?.x?.label !== 'Year' || (category !== 'Term' && category !== 'Author'))
    return mapMeasure(data, axes?.x?.label, category);

  const field = category === 'Term' ? 'Term frequency' : 'N. of Articles';
  const readings: { count: number; detail?: string }[] = [];
  for (const point of data) {
    const prefix = `${category}: ${point.yLabel} Year: ${point.x} ${field}: `;
    if (!point.yLabel || !point.label?.startsWith(prefix))
      return undefined;
    const count = /^(\d+)(?: (Total Citations per Year: .+))?$/.exec(point.label.slice(prefix.length));
    if (!count || !Number.isSafeInteger(Number(count[1])))
      return undefined;
    readings.push({ count: Number(count[1]), detail: count[2] });
  }
  data.forEach((point, i) => {
    // The axes already announce the year, category and count. Keep only
    // the extra information from the tooltip in the spoken point label.
    point.z = readings[i].count;
    if (readings[i].detail)
      point.label = readings[i].detail;
    else
      delete point.label;
  });
  return field;
}

/**
 * A Biblioshiny network density overlay draws its terms as annotations
 * above the smoothed grid. The coordinates name the terms' locations,
 * not the grid cells. The R binding can repeat an annotation verbatim.
 *
 * @param trace - The only heatmap or histogram2d on this panel
 * @param id - The grid layer's id
 * @param annotations - The figure's annotations, including any other panels
 * @param xAxis - Resolved x axis
 * @param yAxis - Resolved y axis
 * @returns A separate layer of labelled positions if the marks are present
 */
export function densityLabels(
  trace: PlotlyTrace,
  id: string,
  annotations: readonly PlotlyAnnotation[] | undefined,
  xAxis?: PlotlyAxis,
  yAxis?: PlotlyAxis,
): MaidrLayer | null {
  // With zero spread along one axis, overlayPlotly falls back to a
  // histogram. Plotly can then disable smoothing on the one-bin axis.
  const binned = trace.type === 'histogram2d' && trace.histnorm === 'density';
  if ((!trace.zsmooth && !binned) || trace.showscale !== false || trace.hoverinfo !== 'none'
    || xAxis?.showticklabels !== false || yAxis?.showticklabels !== false) {
    return null;
  }

  const data: ScatterPoint[] = [];
  const seen = new Set<string>();
  for (const { x, y, xref, yref, text, showarrow, visible } of annotations ?? []) {
    if (visible === false || showarrow !== false || xref !== (trace.xaxis ?? 'x') || yref !== (trace.yaxis ?? 'y')
      || typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) {
      continue;
    }
    const label = plainPlotlyText(text);
    const key = JSON.stringify([x, y, label]);
    if (label && !seen.has(key)) {
      seen.add(key);
      data.push({ x, y, label });
    }
  }
  if (!data.length)
    return null;
  // The hidden tick spacing can yield hundreds of thousands of empty
  // cells. Use ten bands on each plotted axis for grid and braille navigation.
  const bands = (axis: PlotlyAxis): { min: number; max: number; tickStep: number } | undefined => {
    if (axis.type !== 'linear' || !axis.range)
      return undefined;
    const [a, b] = axis.range;
    const tickStep = Math.abs(b - a) / 10;
    if (!Number.isFinite(tickStep) || tickStep <= 0)
      return undefined;
    return { min: Math.min(a, b), max: Math.max(a, b), tickStep };
  };
  const x = bands(xAxis);
  const y = bands(yAxis);
  // Plotly draws the labels in an overlay SVG outside the grid's plot.
  // A selector in the grid would highlight another mark.
  return { id: `${id}-labels`, type: TraceType.SCATTER, data, axes: x && y ? { x, y } : undefined };
}
