import type { DirectedGraphPoint, FlowPoint, MaidrLayer } from '../../type/grammar';
import type { PlotlyGraphDiv, PlotlyTrace } from './types';
import { TraceType } from '../../type/grammar';
import { hasDeclarationSlot } from '../shared/traceDeclaration';
import { generatePlotlySelectors, lineSelectors } from './selectors';
import { plainPlotlyText } from './text';

/**
 * plotThematicLayers projects its planes onto arbitrary coordinates. Its
 * tooltip identifies the period, quadrant, frequency and incoming strengths.
 * A term can contain commas, so split at the end of each parenthesized score.
 */
function readTheme(label: string, tip: unknown, id: number): { node: DirectedGraphPoint; incoming: Map<string, string> } | null {
  const start = `<b>${label}</b><br>`;
  if (!label || typeof tip !== 'string' || !tip.startsWith(start))
    return null;
  const [position, count, from, to] = tip.slice(start.length).split('<br>');
  const split = position.indexOf(', ');
  if (split < 1 || !count?.startsWith('Frequency: ') || !from?.startsWith('From: ') || !to?.startsWith('To: '))
    return null;

  const period = plainPlotlyText(position.slice(0, split));
  const quadrant = plainPlotlyText(position.slice(split + 2));
  const frequency = Number(count.slice('Frequency: '.length).trim() || Number.NaN);
  if (!period || !quadrant || !Number.isFinite(frequency) || frequency < 0)
    return null;
  const node: DirectedGraphPoint = {
    id,
    label: `${plainPlotlyText(label)} (${period})`,
    attributes: { Quadrant: quadrant, Frequency: frequency },
  };
  const incoming = new Map<string, string>();
  for (const item of from.slice('From: '.length).split(/\)(?:, |$)/)) {
    const at = item.lastIndexOf(' (');
    const score = item.slice(at + 2);
    if (at > 0 && /^\d+\.\d+$/.test(score))
      incoming.set(item.slice(0, at), `Lineage strength ${score}`);
  }
  return { node, incoming };
}

/** Use the same endpoint indices the widget follows on a theme click. */
function stackedMaps(traces: PlotlyTrace[], indices: number[]): MaidrLayer[] | null {
  const at = traces.findIndex(trace => trace.name === 'tl_themes');
  const markers = traces[at];
  if (markers?.type !== 'scatter' || markers.mode !== 'markers+text'
    || !Array.isArray(markers.text) || !markers.text.length || !Array.isArray(markers.hovertext)) {
    return null;
  }

  const labels = markers.text.map(String);
  const data: DirectedGraphPoint[] = [];
  const scores: Map<string, string>[] = [];
  for (const [i, label] of labels.entries()) {
    const theme = readTheme(label, markers.hovertext[i], i);
    if (!theme)
      return null;
    data.push(theme.node);
    scores.push(theme.incoming);
  }
  for (const trace of traces) {
    if (trace === markers)
      continue;
    if (trace.type !== 'scatter' || trace.mode !== 'lines' || trace.hoverinfo !== 'skip')
      return null;
    // Each period has two five-position traces for the plane and its axes.
    if (trace.name !== 'tl_link') {
      if (trace.x?.length === 5 && trace.y?.length === 5 && (trace.fill === 'toself' || trace.x[2] == null))
        continue;
      return null;
    }
    if (!Array.isArray(trace.customdata) || trace.customdata.length !== 2)
      return null;
    const [from, to] = trace.customdata;
    if (typeof from !== 'number' || typeof to !== 'number' || !data[from] || !data[to] || from === to)
      return null;
    const target = data[to];
    (target.inputs ??= []).push(from);
    (target.inputLabels ??= []).push(scores[to].get(labels[from]) ?? null);
  }
  return [{
    id: String(indices[at]),
    type: TraceType.DIRECTED_GRAPH,
    name: 'Thematic evolution',
    axes: { x: { label: 'Theme' } },
    selectors: lineSelectors([markers])?.[0],
    data,
  }];
}

/** The same term can recur in several periods. Flow nodes are keyed by name. */
function columnLabels(trace: PlotlyTrace, columns: Map<number, string>): string[] {
  const labels = (trace.node?.label ?? []).map((label, i) => {
    const name = plainPlotlyText(label);
    const x = trace.node?.x?.[i];
    const column = x === undefined ? undefined : columns.get(x);
    return name && column ? `${name} (${column})` : name;
  });
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const label of labels) {
    if (seen.has(label))
      duplicates.add(label);
    seen.add(label);
  }
  return labels.map((label, i) => label && duplicates.has(label) ? `${label} (${i + 1})` : label);
}

/**
 * threeFieldsPlot writes a bibliographic field annotation above every node.
 * Require all three distinct fields in the positions authored by this plot.
 */
function threeFields(x: number[], columns: Map<number, string>): boolean {
  if (columns.size !== 3 || new Set(columns.values()).size !== 3 || new Set(x).size !== 3)
    return false;
  // Bibliometrix spaces the three columns by 1 / (3 - 0.8).
  // Biblioshiny's default third field is the merged keyword field KW_Merged.
  return x.every(position => /^(?:[A-Z][A-Z0-9_]+|KW_Merged)$/.test(columns.get(position) ?? '')
    && [0, 1, 2].some(i => Math.abs(position - i / 2.2) < 1e-8));
}

/**
 * plotThematicEvolution scales ribbon widths by 100 and leaves transparent
 * links behind to maintain the layout. Its hover template explicitly binds
 * the unscaled lineage strength to the second custom field of each link.
 */
function bibliometricSankey(trace: PlotlyTrace, index: number, gd: PlotlyGraphDiv): MaidrLayer[] | null {
  const link = trace.link;
  if (!link?.value || !link.source || !link.target || !trace.node?.x?.length || !Array.isArray(trace.node.label))
    return null;

  const columns = new Map<number, string>();
  for (const annotation of (gd._fullLayout ?? gd.layout)?.annotations ?? []) {
    if (annotation.y === 1.08 && typeof annotation.x === 'number' && annotation.text)
      columns.set(annotation.x, plainPlotlyText(annotation.text));
  }
  const evolution = typeof link.hovertemplate === 'string'
    && link.hovertemplate.includes('Lineage Strength: %{customdata[1]') && Array.isArray(link.customdata);
  if (!evolution && !threeFields(trace.node.x, columns))
    return null;

  const labels = columnLabels(trace, columns);
  const drawn = gd.calcdata?.[index]?.[0]?._links;
  const selector = generatePlotlySelectors(TraceType.SANKEY, index, gd);
  const data: FlowPoint[] = [];
  const selectors: string[] = [];
  for (let k = 0; k < (drawn?.length ?? link.value.length); k++) {
    const i = drawn ? drawn[k].pointNumber : k;
    if (i === undefined)
      return null;
    const color = Array.isArray(link.color) ? link.color[i] : link.color;
    const hidden = evolution && link.value[i] === 1e-6
      && typeof color === 'string' && color.replaceAll(' ', '') === 'rgba(0,0,0,0)';
    if (link.value[i] <= 0 || hidden)
      continue;
    const source = labels[link.source[i]];
    const target = labels[link.target[i]];
    const custom = link.customdata?.[i];
    const value = evolution ? (Array.isArray(custom) ? custom[1] : undefined) : link.value[i];
    if (!source || !target || !Number.isFinite(value))
      return null;
    data.push({ source, target, value });
    if (drawn && selector)
      selectors.push(`${selector}:nth-of-type(${k + 1})`);
  }
  if (!data.length)
    return [];
  return [{
    id: String(index),
    type: TraceType.SANKEY,
    name: evolution ? 'Thematic evolution' : 'Three fields',
    axes: {
      x: { label: evolution ? 'Theme' : 'Item' },
      y: { label: evolution ? 'Lineage strength' : 'Co-occurrences' },
    },
    selectors: selectors.length ? selectors : undefined,
    data,
  }];
}

/**
 * Read a bibliometrix flow or thematic map panel only when its traces carry
 * the widget's conventions. Other plots keep the ordinary Plotly reading.
 *
 * @param traces - Visible traces on this panel
 * @param indices - Their indices across the figure
 * @param gd - The rendered figure
 * @returns The thematic layers, or null for an ordinary panel
 */
export function extractThematicPanel(traces: PlotlyTrace[], indices: number[], gd: PlotlyGraphDiv): MaidrLayer[] | null {
  if (traces.some(trace => hasDeclarationSlot(trace.meta)))
    return null;
  if (traces.length === 1 && traces[0].type === 'sankey')
    return bibliometricSankey(traces[0], indices[0], gd);
  return stackedMaps(traces, indices);
}
