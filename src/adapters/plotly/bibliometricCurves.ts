import type { MaidrLayer, ScatterPoint } from '../../type/grammar';
import type { PlotlyTrace } from './types';
import { TraceType } from '../../type/grammar';
import { plainPlotlyText } from './text';

/**
 * ggplotly draws quadrant boundaries and headings as separate traces. Give
 * each bubble its quadrant, keeping the actual marker trace and selectors.
 * Require the two perpendicular guides, the expected labels and a verified
 * tooltip measurement before treating anything as decoration.
 */
export function quadrantBubbles(traces: PlotlyTrace[], layers: MaidrLayer[]): MaidrLayer | undefined {
  if (layers.length < 2)
    return undefined;
  const marker = traces.find(t => t.mode === 'markers');
  if (!marker || traces.some(t => t.meta != null || t.type !== 'scatter' || t.showlegend !== false
    || t.hoverinfo !== 'text' || (t !== marker && t.mode !== 'lines' && t.mode !== 'text'))) {
    return undefined;
  }
  const dots = layers.find(l => l.type === TraceType.SCATTER && l.axes?.z);
  const measure = dots?.axes?.z?.label;
  const dominance = measure === 'Multi-authored articles';
  if (!dots || (!dominance && measure !== 'Cluster frequency'))
    return undefined;

  const guides = traces.filter(t => t.mode === 'lines');
  if (guides.length !== 2 || guides.some(t => t.line?.dash !== 'dash' || t.x?.length !== 2
    || t.y?.length !== 2 || t.text || (t.fill && t.fill !== 'none'))) {
    return undefined;
  }
  const x = guides.find(t => t.x?.[0] === t.x?.[1] && t.y?.[0] !== t.y?.[1])?.x?.[0];
  const y = guides.find(t => t.y?.[0] === t.y?.[1] && t.x?.[0] !== t.x?.[1])?.y?.[0];
  if (typeof x !== 'number' || typeof y !== 'number' || (dominance && y !== 0.5))
    return undefined;

  const headings = traces.filter(t => t.mode === 'text').flatMap(t =>
    (Array.isArray(t.text) ? t.text : [t.text]).map(plainPlotlyText));
  const points = dots.data as ScatterPoint[];
  if (!dominance && !headings.length && dots.axes?.y?.label === 'Impact')
    return dots;

  const names = dominance
    ? ['Co-authors', 'Prolific co-authors', 'Leaders', 'Prolific leaders']
    : ['Emerging or Declining Themes', 'Basic Themes', 'Niche Themes', 'Motor Themes'];
  if (!names.every(name => headings.includes(name)) || headings.some(name =>
    !names.includes(name) && !(dominance && points.some(p => p.label === name || p.label?.startsWith(`${name}, First-authored:`))))) {
    return undefined;
  }

  // Bibliometrix counts ties at the median as non-prolific authors,
  // but puts themes on the centrality boundary in the right half.
  const data = points.map(p => ({
    ...p,
    zGroup: names[Number(dominance ? p.x > x : p.x >= x) + 2 * Number(p.y >= y)],
  }));
  const levels = names.filter(name => data.some(p => p.zGroup === name));
  return { ...dots, data, scatterGroups: { label: 'Quadrant', levels } };
}

/**
 * Name the observed and fitted curves using the bibliometrix plotting
 * conventions. Reuse each source trace's uid so a comparison still outlines
 * its own line. A partial match leaves the original panel alone.
 */
export function bibliometricCurves(traces: PlotlyTrace[], x?: string, y?: string): (PlotlyTrace | undefined)[] | undefined {
  // Biblioshiny disables hover on RPYS peaks so the line tooltips remain
  // reachable. The two series still carry the full reference descriptions.
  const spectroscopy = x === 'Year' && y === 'Cited References';
  if (!['Documents Written', 'Year', 'Source log(Rank)'].includes(x ?? '')
    || traces.some((t, i) => t.type !== 'scatter' || t.meta != null
      || (t.hoverinfo !== 'text' && !(spectroscopy && i >= 2 && t.hoverinfo === 'skip')))) {
    return undefined;
  }
  const [a, b, c] = traces;
  const sameAxis = (t: PlotlyTrace, other: PlotlyTrace): boolean =>
    !!t.x?.length && t.x.length === other.x?.length && t.x.every((v, i) => other.x?.[i] === v);
  if (x === 'Documents Written' && y === '% of Authors' && traces.length === 3
    && a.mode === 'lines+markers' && b.mode === 'lines' && c.mode === 'lines'
    && b.line?.dash === 'dash' && c.line?.dash === 'dashdot' && sameAxis(a, b) && sameAxis(a, c)
    && Array.isArray(a.text) && a.text.length === a.x?.length
    && a.text.every(t => /^Documents written: \d+ N\. of Authors: \d+ % of Authors: [\d.]+$/.test(plainPlotlyText(t)))) {
    return [{ ...a, name: 'Observed' }, { ...b, name: 'Theoretical' }, { ...c, name: 'Fitted' }];
  }
  if (spectroscopy && a?.mode === 'lines' && b?.mode === 'lines'
    && b.name === 'firebrick' && sameAxis(a, b) && Array.isArray(a.text)
    && a.text.length === a.x?.length && a.text.every((t, i) =>
    plainPlotlyText(t).startsWith(`Year: ${a.x?.[i]} - Total Citations: ${a.y?.[i]} Top 3 References:`))) {
    return [{ ...a, name: 'Citations' }, { ...b, name: 'Deviation from median' }, ...traces.slice(2)];
  }
  if (x !== 'Source log(Rank)' || y !== 'Cumulative N. of Articles')
    return undefined;

  // Bradford's coloured zones have their own polygons and vertical lines.
  // Compare the two curves at the ranks named by the observed series.
  const observed = traces.find(t => t.mode === 'lines+markers');
  if (!observed?.x?.length || !observed.text)
    return undefined;
  const fitted = traces.filter(t => t.mode === 'lines' && t.line?.dash === 'dash' && sameAxis(observed, t));
  if (fitted.length !== 1 || traces.some(t => t !== observed && t !== fitted[0] && t.mode !== 'text'
    && !(t.mode === 'lines' && !t.text && (t.fill === 'toself' || (t.line?.dash === 'dash' && t.x?.every(v => v === t.x?.[0])))))) {
    return undefined;
  }
  const labels = Array.isArray(observed.text) ? observed.text : [observed.text];
  if (labels.length !== observed.x.length)
    return undefined;
  const sources: string[] = [];
  for (const [i, text] of labels.entries()) {
    const match = /^Source: (.+) Rank: (\d+) Articles: (\d+) Cumulative: (\d+) Zone: (Zone [123])$/.exec(plainPlotlyText(text));
    const at = observed.x[i];
    if (!match || Number(match[2]) !== i + 1 || typeof at !== 'number'
      || !(Math.abs(at - Math.log(i + 1)) < 1e-7) || Number(match[4]) !== observed.y?.[i]) {
      return undefined;
    }
    sources.push(`${match[2]}, ${match[1]}, ${match[5]}, ${match[3]} articles`);
  }
  return traces.map((t) => {
    if (t !== observed && t !== fitted[0])
      return undefined;
    return { ...t, x: sources, name: t === observed ? 'Observed' : 'Theoretical' };
  });
}
