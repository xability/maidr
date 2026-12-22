import type { PlotlyGraphDiv, PlotlyTrace } from '@adapters/plotly/types';
import { extractPlotlyData } from '@adapters/plotly/extractor';
import { describe, expect, it } from '@jest/globals';
import { TraceType } from '@type/grammar';
import { JSDOM } from 'jsdom';

// Shapes produced by bibliometrix 5.6 plotThematicLayers(interactive = TRUE)
// and plotThematicEvolution(), including a theme repeated in two periods.
function chart(traces: PlotlyTrace[]): PlotlyGraphDiv {
  const doc = new JSDOM('<!doctype html><body></body>').window.document;
  const gd = doc.createElement('div') as PlotlyGraphDiv;
  gd._fullData = traces;
  gd._fullLayout = {};
  return gd;
}

const plane = {
  type: 'scatter',
  mode: 'lines',
  fill: 'toself',
  hoverinfo: 'skip',
  x: [-2, 1, 2, -1, -2],
  y: [-1, -1, 1, 1, -1],
};
const link = {
  type: 'scatter',
  mode: 'lines',
  name: 'tl_link',
  hoverinfo: 'skip',
  customdata: [0, 2],
  x: [0, 0],
  y: [0, 1],
};
const themes = {
  type: 'scatter',
  mode: 'markers+text',
  name: 'tl_themes',
  uid: 'nodes',
  x: [0, 1, 0],
  y: [0, 0, 1],
  text: ['education', 'policy', 'education'],
  marker: { size: [22, 13, 22] },
  hovertext: [
    '<b>education</b><br>2000-2010, Niche themes<br>Frequency: 9<br>From: none<br>To: education (0.35)',
    '<b>policy</b><br>2000-2010, Basic themes<br>Frequency: 4<br>From: none<br>To: none',
    '<b>education</b><br>2011-2020, Motor themes<br>Frequency: 7<br>From: education (0.35)<br>To: none',
  ],
};

describe('bibliometrix stacked thematic maps', () => {
  it('follows the declared links, preserving unlinked themes and actual frequencies', () => {
    const gd = chart([plane, link, themes]);
    const layers = extractPlotlyData(gd)!.subplots[0][0].layers;
    expect(layers).toHaveLength(1);
    expect(layers[0]).toMatchObject({
      id: '2',
      type: TraceType.DIRECTED_GRAPH,
      selectors: '.subplot.xy .scatterlayer g.trace.tracenodes .point',
      data: [
        { id: 0, label: 'education (2000-2010)', attributes: { Quadrant: 'Niche themes', Frequency: 9 } },
        { id: 1, label: 'policy (2000-2010)', attributes: { Quadrant: 'Basic themes', Frequency: 4 } },
        { id: 2, label: 'education (2011-2020)', inputs: [0], inputLabels: ['Lineage strength 0.35'] },
      ],
    });
  });

  it('leaves unrelated panels and malformed link indices to the ordinary Plotly reader', () => {
    for (const traces of [
      [link, { ...themes, hovertext: undefined }],
      [{ ...link, customdata: [null, 2] }, themes],
      [{ ...link, customdata: [0, 10] }, themes],
      [link, themes, { type: 'bar', x: ['a'], y: [1] }],
    ]) {
      const layers = extractPlotlyData(chart(traces))!.subplots[0][0].layers;
      expect(layers.some(layer => layer.type === TraceType.DIRECTED_GRAPH)).toBe(false);
    }
  });
});

const evolution = {
  type: 'sankey',
  node: { label: ['education', 'policy', 'education'], x: [0, 0, 1] },
  link: {
    source: [0, 1],
    target: [2, 2],
    value: [1e-6, 35],
    color: ['rgba(0, 0, 0, 0)', 'blue'],
    hovertemplate: '<b>%{customdata[0]}</b><br>Lineage Strength: %{customdata[1]:.4f}<br><extra></extra>',
    customdata: [['education → education', 0.2], ['policy → education', 0.35]],
  },
};

describe('bibliometrix thematic evolution Sankey', () => {
  it('speaks lineage strengths and period labels and skips the invisible topology links', () => {
    const gd = chart([evolution]);
    gd._fullLayout!.annotations = [
      { x: 0, y: 1.08, text: '2000-2010' },
      { x: 1, y: 1.08, text: '2011-2020' },
    ];
    gd.calcdata = [[{ _links: [{ pointNumber: 0 }, { pointNumber: 1 }] }]];
    const [layer] = extractPlotlyData(gd)!.subplots[0][0].layers;
    expect(layer.type).toBe(TraceType.SANKEY);
    expect(layer.axes?.y?.label).toBe('Lineage strength');
    expect(layer.data).toEqual([{ source: 'policy (2000-2010)', target: 'education (2011-2020)', value: 0.35 }]);
    expect(layer.selectors).toEqual(['.sankey .sankey-links > path.sankey-link:nth-of-type(2)']);
  });

  it('distinguishes the same term in successive periods without visible annotations', () => {
    const gd = chart([{ ...evolution, link: { ...evolution.link, value: [20, 35], color: ['red', 'blue'] } }]);
    const [layer] = extractPlotlyData(gd)!.subplots[0][0].layers;
    expect(layer.data).toEqual([
      { source: 'education (1)', target: 'education (3)', value: 0.2 },
      { source: 'policy', target: 'education (3)', value: 0.35 },
    ]);
    expect(layer.selectors).toBeUndefined();
  });

  it('keeps original weights for an ordinary Sankey with custom data and tiny values', () => {
    const gd = chart([{ ...evolution, link: { ...evolution.link, hovertemplate: 'Cost: %{customdata[1]}' } }]);
    const [layer] = extractPlotlyData(gd)!.subplots[0][0].layers;
    expect(layer.data).toEqual([
      { source: 'education', target: 'education', value: 1e-6 },
      { source: 'policy', target: 'education', value: 35 },
    ]);
  });
});

describe('bibliometrix three-field Sankey', () => {
  it('recognizes the default reference, author and merged keyword fields', () => {
    const x = [0, 1 / 2.2, 2 / 2.2];
    const gd = chart([{
      type: 'sankey',
      node: { label: ['paper', 'author', 'innovation'], x },
      link: { source: [0, 1], target: [1, 2], value: [3, 2] },
    }]);
    gd._fullLayout!.annotations = ['CR', 'AU', 'KW_Merged'].map((text, i) => ({ text, x: x[i], y: 1.08 }));
    const [layer] = extractPlotlyData(gd)!.subplots[0][0].layers;
    expect(layer.data).toEqual([
      { source: 'paper (CR)', target: 'author (AU)', value: 3 },
      { source: 'author (AU)', target: 'innovation (KW_Merged)', value: 2 },
    ]);
  });

  it('keeps a term in both keyword fields as two separately navigable nodes', () => {
    const x = [0, 1 / 2.2, 2 / 2.2];
    const gd = chart([{
      type: 'sankey',
      node: { label: ['innovation', 'innovation', 'Research Policy'], x },
      link: { source: [0, 1], target: [1, 2], value: [8, 4] },
    }]);
    const annotations = ['DE', 'ID', 'SO'].map((text, i) => ({ text, x: x[i], y: 1.08 }));
    gd._fullLayout!.annotations = annotations;
    const [layer] = extractPlotlyData(gd)!.subplots[0][0].layers;
    expect(layer.data).toEqual([
      { source: 'innovation (DE)', target: 'innovation (ID)', value: 8 },
      { source: 'innovation (ID)', target: 'Research Policy (SO)', value: 4 },
    ]);

    gd._fullLayout!.annotations = annotations.slice(0, 2);
    const [ordinary] = extractPlotlyData(gd)!.subplots[0][0].layers;
    expect(ordinary.axes?.y?.label).toBe('Value');
  });
});
