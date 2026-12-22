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
    return undefined;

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
  if (!trace.zsmooth || trace.showscale !== false || trace.hoverinfo !== 'none'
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
  // Plotly draws the labels in an overlay SVG outside the grid's plot.
  // A selector in the grid would highlight another mark.
  return data.length ? { id: `${id}-labels`, type: TraceType.SCATTER, data } : null;
}
