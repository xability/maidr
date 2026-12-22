/**
 * Shapes produced by Biblioshiny's plot.ly() with bibliometrix 5.6.0 and
 * plotly 4.12.1. In particular, ggplotly sends a linear axis with tick
 * text for a factor, diameters in pixels, and a null point for a logo.
 */
import type { PlotlyAnnotation, PlotlyAxis, PlotlyCalcData, PlotlyGraphDiv, PlotlyTrace } from '@adapters/plotly/types';
import type { MaidrLayer } from '@type/grammar';
import { extractPlotlyData } from '@adapters/plotly/extractor';
import { describe, expect, it } from '@jest/globals';
import { Orientation, TraceType } from '@type/grammar';
import { JSDOM } from 'jsdom';

const GAP = null as unknown as number;
const LOGO: PlotlyTrace = { type: 'scatter', mode: 'lines+markers', showlegend: false, x: [GAP], y: [GAP] };
const TERM: PlotlyAxis = { type: 'linear', title: '<b> Term </b>', tickmode: 'array', tickvals: [1, 2], ticktext: ['data', 'design'] };

function layers(
  traces: PlotlyTrace[],
  yaxis: PlotlyAxis = TERM,
  xaxis: PlotlyAxis = { title: 'Year' },
  annotations?: PlotlyAnnotation[],
  calcdata?: PlotlyCalcData[][],
): MaidrLayer[] {
  const doc = new JSDOM('<div id="chart"></div>').window.document;
  const div = doc.getElementById('chart') as PlotlyGraphDiv;
  div._fullData = traces;
  div.calcdata = calcdata;
  div._fullLayout = {
    xaxis: { domain: [0, 1], ...xaxis },
    yaxis: { domain: [0, 1], ...yaxis },
    barmode: 'stack',
    annotations,
  };
  return extractPlotlyData(div)?.subplots[0][0].layers ?? [];
}

const DOTS: PlotlyTrace = {
  type: 'scatter',
  uid: 'words',
  mode: 'markers',
  showlegend: false,
  x: [8, 3],
  y: [2, 1],
  marker: { size: [45, 19] },
};
const STEMS: PlotlyTrace = {
  type: 'scatter',
  uid: 'stems',
  mode: 'lines',
  showlegend: false,
  x: [0, 8, GAP, 0, 3],
  y: [2, 2, GAP, 1, 1],
};
const LABELS: PlotlyTrace = {
  type: 'scatter',
  mode: 'text',
  showlegend: false,
  x: [8.32, 3.32],
  y: [2, 1],
  text: [8, 3],
};

describe('Biblioshiny frequency rankings', () => {
  it('reads the values once, at their markers and with the terms from the flipped axis', () => {
    const result = layers([STEMS, DOTS, LABELS, LOGO], TERM, { title: 'Occurrences' });

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      type: TraceType.LOLLIPOP,
      orientation: Orientation.HORIZONTAL,
      axes: { x: { label: 'Occurrences' }, y: { label: 'Term' } },
      data: [{ x: 8, y: 'design' }, { x: 3, y: 'data' }],
      selectors: '.subplot.xy .scatterlayer g.trace.tracewords .point',
    });
  });

  it('keeps unrelated lines, markers and annotations separate', () => {
    const result = layers([{ ...STEMS, x: [0, 8, GAP, 0, 4] }, DOTS, LABELS]);

    expect(result.map(layer => layer.type)).toEqual([TraceType.LINE, TraceType.SCATTER, TraceType.SCATTER]);
  });

  it('falls back to separate layers when a value label disagrees with its dot', () => {
    const result = layers([STEMS, DOTS, { ...LABELS, text: [8, 7] }, LOGO]);

    expect(result.map(layer => layer.type)).toEqual([TraceType.LINE, TraceType.SCATTER, TraceType.SCATTER]);
  });

  it('keeps country names on bars of single and multiple country publications', () => {
    const bars: PlotlyTrace = { type: 'bar', orientation: 'h', name: 'SCP', x: [8, 3], y: [2, 1] };
    const countries = { ...TERM, title: 'Country', ticktext: ['Italy', 'Korea'] };

    const [stacked] = layers([bars, { ...bars, name: 'MCP', x: [2, 1] }], countries);
    const [single] = layers([bars], countries);

    expect(stacked.data).toEqual([
      [{ x: 8, y: 'Korea', z: 'SCP' }, { x: 3, y: 'Italy', z: 'SCP' }],
      [{ x: 2, y: 'Korea', z: 'MCP' }, { x: 1, y: 'Italy', z: 'MCP' }],
    ]);
    expect(single.data).toEqual([{ x: 8, y: 'Korea' }, { x: 3, y: 'Italy' }]);
  });
});

describe('Topic and author bubbles', () => {
  const topics: PlotlyTrace = {
    ...DOTS,
    x: [2024, 2022],
    text: ['Term:  design <br />Year:  2024 <br />Term frequency:  7', 'Term: data<br>Year: 2022<br>Term frequency: 2'],
  };
  const spans: PlotlyTrace = { ...STEMS, x: [2021, 2025, GAP, 2022, 2022] };

  it('tolerates roundoff in discrete ticks while keeping numeric scales distinct', () => {
    const term = { ...TERM, tickvals: [1, 2.0000000000000004] };
    const [bubbles, ranges] = layers([topics, LOGO, spans], term);
    expect(bubbles.data).toMatchObject([{ yLabel: 'design', z: 7 }, { yLabel: 'data', z: 2 }]);
    expect(ranges.type).toBe(TraceType.ERROR_BAR);

    const [ordinary] = layers([topics], { ...term, tickvals: [1, 2.001] });
    expect(ordinary.data).not.toHaveProperty('0.yLabel');
  });

  it('keeps median year, quartiles and term frequencies, including a range of one year', () => {
    const [bubbles, intervals] = layers([topics, LOGO, spans]);

    expect(bubbles.axes?.z?.label).toBe('Term frequency');
    expect(bubbles.data).not.toHaveProperty('0.label');
    expect(bubbles.data).toMatchObject([
      { x: 2024, yLabel: 'design', z: 7 },
      { x: 2022, yLabel: 'data', z: 2 },
    ]);
    expect(intervals).toMatchObject({
      type: TraceType.ERROR_BAR,
      selectors: '.subplot.xy .scatterlayer g.trace.tracestems path.js-line',
      orientation: Orientation.HORIZONTAL,
      data: [
        { x: 'design', y: 2024, yMin: 2021, yMax: 2025 },
        { x: 'data', y: 2022, yMin: 2022, yMax: 2022 },
      ],
    });
  });

  it('never mixes tooltip counts with pixel sizes or claims bounds that miss the marker', () => {
    const bad = { ...topics, x: [2020, 2022] };

    const [bubbles, line] = layers([bad, spans]);

    expect(bubbles.axes?.z).toBeUndefined();
    expect(bubbles.data).toMatchObject([{ z: 45 }, { z: 19 }]);
    expect(line.type).toBe(TraceType.LINE);
  });

  it('reads the article count and citation rate at each author and year', () => {
    const authors = { ...TERM, title: 'Author', ticktext: ['Jo', 'Lin'] };
    const points = {
      ...DOTS,
      x: [2020, 2022],
      y: [1, 1],
      text: [
        'Author: Jo<br />Year: 2020<br />N. of Articles: 3<br />Total Citations per Year: 1.43',
        'Author: Jo<br />Year: 2022<br />N. of Articles: 2<br />Total Citations per Year: 0',
      ],
    };

    const [bubbles, lines] = layers([points, { ...STEMS, x: [2020, 2022], y: [1, 1] }, LOGO], authors);

    expect(bubbles.axes?.z?.label).toBe('N. of Articles');
    expect(bubbles.data).toMatchObject([
      { yLabel: 'Jo', z: 3, label: 'Total Citations per Year: 1.43' },
      { yLabel: 'Jo', z: 2, label: 'Total Citations per Year: 0' },
    ]);
    expect(lines.data).toEqual([[{ x: 2020, y: 1, label: 'Jo' }, { x: 2022, y: 1, label: 'Jo' }]]);
  });

  it('uses Plotly category order across repeated positions and skips gaps without shifting labels', () => {
    const points = { ...DOTS, x: [2018, GAP, 2020], y: ['Jo', 'Lin', 'Jo'], text: ['A', 'B', 'C'], marker: {} };

    const [bubbles] = layers([points], { type: 'category', _categories: ['Lin', 'Jo'] });

    expect(bubbles.data).toEqual([
      { x: 2018, y: 1, yLabel: 'Jo', label: 'A' },
      { x: 2020, y: 1, yLabel: 'Jo', label: 'C' },
    ]);
  });

  it('reads the names of terms, including ones hidden to avoid a collision', () => {
    const points = {
      ...DOTS,
      x: [0.1, 0.2],
      y: [1, 2],
      text: [' <b>AI &amp; ML</b>\n Contribute: 0.3', '<i>p < 0.05</i>'],
    };

    const [bubbles] = layers([points], { ...TERM, title: 'Dim 2', ticktext: ['1.00', '2.00'] }, { title: 'Dim 1' });

    expect(bubbles.data).toEqual([
      { x: 0.1, y: 1, z: 45, label: 'AI & ML Contribute: 0.3' },
      { x: 0.2, y: 2, z: 19, label: 'p < 0.05' },
    ]);
  });
});

describe('Ordinary scatter labels', () => {
  it('leaves hover text out of the readings of plain numeric markers', () => {
    const points: PlotlyTrace = {
      type: 'scatter',
      mode: 'markers',
      uid: 'sales',
      x: [1, 2],
      y: [4, 9],
      marker: { size: [8, 12] },
    };
    const read = (trace: PlotlyTrace): MaidrLayer[] => layers([trace], { title: 'Sales' }, { title: 'Quarter' });
    const original = read(points);
    expect(original[0].data).toEqual([{ x: 1, y: 4, z: 8 }, { x: 2, y: 9, z: 12 }]);
    expect(read({ ...points, text: ['Q1', 'Q2'] })).toEqual(original);
    expect(read({ ...points, hoverinfo: 'text', showlegend: false, text: ['Q1', 'Q2'] })).toEqual(original);
    expect(read({ ...points, hovertext: ['Sales 4', 'Sales 9'], hoverinfo: 'skip' })).toEqual(original);
  });

  it('keeps an ordinary numeric series intact and reads the formatted chart title as text', () => {
    const div = new JSDOM('<div></div>').window.document.querySelector('div') as PlotlyGraphDiv;
    div._fullData = [{ type: 'scatter', mode: 'markers', x: [1, 2], y: [4, 9] }];
    div._fullLayout = { title: { text: 'Sales &amp; costs<br>Quarter 1' } };
    const chart = extractPlotlyData(div);
    expect(chart?.title).toBe('Sales & costs Quarter 1');
    expect(chart?.subplots[0][0].layers).toMatchObject([{
      type: TraceType.SCATTER,
      data: [{ x: 1, y: 4 }, { x: 2, y: 9 }],
    }]);
  });

  it('retains a one-point line without a legend when its coordinates are real', () => {
    const [line] = layers([{ ...LOGO, mode: 'lines', x: [2023], y: [2] }]);
    expect(line.type).toBe(TraceType.LINE);
    expect(line.data).toEqual([[{ x: 2023, y: 2, label: 'design' }]]);
  });

  it('keeps point names distinct from category slots in a markers+text scatter', () => {
    const points = {
      type: 'scatter',
      mode: 'markers+text',
      x: ['B', 'A', 'B'],
      y: [3, 5, 8],
      text: ['First', 'Second', 'Third'],
    };

    const [scatter] = layers([points], { type: 'linear' }, { type: 'category', _categories: ['A', 'B'] });

    expect(scatter.type).toBe(TraceType.SCATTER);
    expect(scatter.data).toEqual([
      { x: 1, xLabel: 'B', y: 3, label: 'First' },
      { x: 0, xLabel: 'A', y: 5, label: 'Second' },
      { x: 1, xLabel: 'B', y: 8, label: 'Third' },
    ]);
  });

  it('preserves numeric-looking labels on a mixed factor axis', () => {
    const points = { type: 'scatter', mode: 'markers', x: [4, 6], y: [2, 1] };

    const [scatter] = layers([points], { ...TERM, ticktext: ['1', 'A'] });

    expect(scatter.data).toEqual([{ x: 4, y: 2, yLabel: 'A' }, { x: 6, y: 1, yLabel: '1' }]);
  });
});

describe('Network degree curves', () => {
  const degree: PlotlyTrace = {
    type: 'scatter',
    mode: 'markers+lines',
    showlegend: false,
    hoverinfo: 'text',
    x: [1, 2, 3],
    y: [1, 20 / 23, 20 / 23],
    text: ['huang mh - Degree 1', 'small h - Degree 0.87', 'zitt m - Degree 0.87'],
  };
  const node = { title: 'Node' };
  const cumulative = { title: 'Cumulative Degree' };

  it('names each node while preserving full precision for the plotted degree', () => {
    const [curve] = layers([degree], cumulative, node);

    expect(curve.type).toBe(TraceType.LINE);
    expect(curve.data).toEqual([[
      { x: 'huang mh', y: 1 },
      { x: 'small h', y: 20 / 23 },
      { x: 'zitt m', y: 20 / 23 },
    ]]);
  });

  it('keeps the numeric positions when the curve or any tooltip disagrees', () => {
    const changed = { ...degree, y: [1, 0.8, 20 / 23] };
    const [mismatch] = layers([changed], cumulative, node);
    const [unrelated] = layers([degree], cumulative, { title: 'Time' });

    expect(mismatch.data).toEqual([[{ x: 1, y: 1 }, { x: 2, y: 0.8 }, { x: 3, y: 20 / 23 }]]);
    expect(unrelated.data).toEqual([[{ x: 1, y: 1 }, { x: 2, y: 20 / 23 }, { x: 3, y: 20 / 23 }]]);
  });
});

describe('Network density overlays', () => {
  const hidden = { showticklabels: false };
  const heat: PlotlyTrace = {
    type: 'heatmap',
    x: [1, 2],
    y: [3, 4],
    z: [[1, 2], [4, 3]],
    zsmooth: 'best',
    showscale: false,
    hoverinfo: 'none',
  };
  const term = { xref: 'x', yref: 'y', x: 1.5, y: 3, text: '<b>Design</b>', showarrow: false };

  it('exposes each visible term once, beside the smoothed grid and on its own panel', () => {
    const annotations = [
      term,
      term,
      { ...term, text: 'Research' },
      { ...term, visible: false, text: 'Hidden' },
      { ...term, xref: 'paper', text: 'Title' },
      { ...term, yref: 'y2', text: 'Other panel' },
    ];

    const [density, terms] = layers([heat], hidden, hidden, annotations);

    expect(density.type).toBe(TraceType.HEATMAP);
    expect(terms.type).toBe(TraceType.SCATTER);
    expect(terms.data).toEqual([{ x: 1.5, y: 3, label: 'Design' }, { x: 1.5, y: 3, label: 'Research' }]);
    expect(terms.selectors).toBeUndefined();
  });

  it('provides a bounded braille grid even with very fine hidden ticks', () => {
    const x: PlotlyAxis = { ...hidden, type: 'linear', range: [1, 2], dtick: 0.0005 };
    const y: PlotlyAxis = { ...hidden, type: 'linear', range: [4, 2], dtick: 0.001 };
    const [, labels] = layers([heat], y, x, [term]);
    expect(labels.axes).toEqual({
      x: { min: 1, max: 2, tickStep: 0.1 },
      y: { min: 2, max: 4, tickStep: 0.2 },
    });
    for (const other of [{ ...x, type: 'log' }, { ...x, range: [1, 1] as [number, number] }])
      expect(layers([heat], y, other, [term])[1].axes).toBeUndefined();
  });

  it('leaves annotations on ordinary heatmaps alone', () => {
    const result = layers([{ ...heat, zsmooth: false }], hidden, hidden, [term]);

    expect(result.map(layer => layer.type)).toEqual([TraceType.HEATMAP]);
  });

  it('keeps node labels when a zero bandwidth forces the binned density fallback', () => {
    // Plotly disables smoothing when only one column of bins is drawn.
    const binned: PlotlyTrace = {
      type: 'histogram2d',
      histnorm: 'density',
      zsmooth: false,
      showscale: false,
      hoverinfo: 'none',
      x: [1.5, 1.5],
      y: [3, 4],
    };
    const grid = [[{ x: [1, 2], y: [2.5, 3.5, 4.5], z: [[1], [1]] }]];
    const [density, labels] = layers([binned], hidden, hidden, [term], grid);

    expect(density.axes?.z?.label).toBe('Density');
    expect(labels.data).toEqual([{ x: 1.5, y: 3, label: 'Design' }]);

    const ordinary = layers([{ ...binned, histnorm: '' }], hidden, hidden, [term], grid);
    expect(ordinary).toHaveLength(1);
    expect(ordinary[0].axes?.z?.label).toBe('Count');
    for (const histnorm of ['percent', 'probability'] as const) {
      const [normalized] = layers([{ ...binned, histnorm }], hidden, hidden, [term], grid);
      expect(normalized.axes?.z?.label).toBe('Value');
    }
  });
});

it('reads the model fit in a life cycle chart title without its inline markup', () => {
  const div = new JSDOM('<div></div>').window.document.querySelector('div') as PlotlyGraphDiv;
  div._fullData = [{ type: 'scatter', mode: 'lines', x: [2022, 2023], y: [8, 9] }];
  div._fullLayout = { title: { text: 'Life Cycle<br><sup>R² = 0.98</sup>' } };

  expect(extractPlotlyData(div)?.title).toBe('Life Cycle R² = 0.98');
});

describe('Biblioshiny map measurements', () => {
  it.each([
    ['Centrality', 'Impact'],
    ['Relevance degree<br>(Centrality)', 'Development degree<br>(Density)'],
  ])('uses all cluster frequencies for %s against %s, or none', (x, y) => {
    const trace = { ...DOTS, text: ['Cluster frequency: 32<br>alpha', 'Cluster frequency: 18<br>beta'] };
    const [map] = layers([trace], { title: y }, { title: x });
    expect(map.axes?.z?.label).toBe('Cluster frequency');
    expect(map.data).toMatchObject([{ label: 'alpha', z: 32 }, { label: 'beta', z: 18 }]);
    const [other] = layers([{ ...trace, text: [trace.text[0], 'beta'] }], { title: y }, { title: x });
    expect(other.data).toMatchObject([{ z: 45 }, { z: 19 }]);
  });

  it('uses contribution without the constant added for drawing', () => {
    const trace = { ...DOTS, text: ['<b>alpha</b>\n Contribute: 0.3', '<b>beta</b> Contribute: 0'] };
    const [map] = layers([trace], { title: 'Dim 2 (20%)' }, { title: 'Dim 1 (30.4%)' });
    expect(map.axes?.z?.label).toBe('Contribution');
    expect(map.data).toMatchObject([{ label: 'alpha', z: 0.3 }, { label: 'beta', z: 0 }]);
  });

  it('checks the author and the measured dominance factor before using multi-authored counts', () => {
    const text = ['SMALL H Articles: 8 Multi-authored: 3 First-authored: 2 Dominance Factor: 0.667'];
    const trace = { ...DOTS, x: [8], y: [2 / 3], text, marker: { size: [35.13] } };
    const [map] = layers([trace], { title: 'Dominance Factor' }, { title: 'N. of Articles' });
    expect(map.axes?.z?.label).toBe('Multi-authored articles');
    expect(map.data).toMatchObject([{ label: 'SMALL H, First-authored: 2', z: 3 }]);
    const [other] = layers([{ ...trace, y: [0.5] }], { title: 'Dominance Factor' }, { title: 'N. of Articles' });
    expect(other.data).toMatchObject([{ z: 35.13 }]);
  });
});

describe('Biblioshiny guide lines and fitted values', () => {
  const base: PlotlyTrace = { type: 'scatter', mode: 'lines', showlegend: false, hoverinfo: 'text', x: [1, 2], y: [80, 20] };
  const dashed = { ...base, line: { dash: 'dash' } };
  const across = { ...dashed, x: [0, 10], y: [0.5, 0.5] };
  const down = { ...dashed, x: [3, 3], y: [-0.2, 1.3] };

  it('opens on the author measurements and keeps the four quadrants out of the data', () => {
    const titles = ['Prolific leaders', 'Leaders', 'Prolific co-authors', 'Co-authors'];
    const headings = titles.map(text => ({ ...base, mode: 'text', text, x: [1], y: [1.21] }));
    const markers = {
      ...base,
      mode: 'markers',
      x: [8, 3],
      y: [2 / 3, 0.5],
      marker: { size: [35, 25] },
      text: [
        'Jo Articles: 8 Multi-authored: 3 First-authored: 2 Dominance Factor: 0.667',
        'Lin Articles: 3 Multi-authored: 2 First-authored: 1 Dominance Factor: 0.5',
      ],
    };
    const traces = [across, down, ...headings, markers];
    const y = { title: 'Dominance Factor' };
    const x = { title: 'N. of Articles' };
    const result = layers(traces, y, x);
    expect(result).toHaveLength(1);
    expect(result[0].data).toMatchObject([{ z: 3, zGroup: 'Prolific leaders' }, { z: 2, zGroup: 'Leaders' }]);
    expect(layers([...traces, base], y, x).length).toBeGreaterThan(1);
  });

  it('uses the plotted thematic cross and preserves a point on the boundary', () => {
    const markers = { ...base, mode: 'markers', x: [3, 2], y: [0.5, 0.4], marker: { size: [20, 8] }, text: ['Cluster frequency: 12 data', 'Cluster frequency: 7 access'] };
    const text = ['Emerging or Declining Themes', 'Niche Themes', 'Basic Themes', 'Motor Themes'];
    const result = layers([markers, across, down, { ...base, mode: 'text', text }], { title: 'Development degree (Density)' }, { title: 'Relevance degree (Centrality)' });
    expect(result).toHaveLength(1);
    expect(result[0].data).toMatchObject([{ zGroup: 'Motor Themes' }, { zGroup: 'Emerging or Declining Themes' }]);
  });

  it('names Lotka curves only with the matching styles and tooltips', () => {
    const empirical = { ...base, mode: 'lines+markers', text: ['Documents written: 1 N. of Authors: 8 % of Authors: 80', 'Documents written: 2 N. of Authors: 2 % of Authors: 20'] };
    const run = (style: string): MaidrLayer => layers([empirical, dashed, { ...base, line: { dash: style } }], { title: '% of Authors' }, { title: 'Documents Written' })[0];
    const observed = run('dashdot').data;
    for (const [i, name] of ['Observed', 'Theoretical', 'Fitted'].entries()) {
      expect(observed).toHaveProperty(`${i}.0.z`, name);
      expect(observed).toHaveProperty(`${i}.1.z`, name);
    }
    expect(run('solid').data).not.toHaveProperty('0.0.z', 'Observed');
  });

  it.each(['text', 'skip'])('reads citation and deviation series with peak hover set to %s', (hoverinfo) => {
    const citations = { ...base, x: [2000, 2001], text: ['Year: 2000 - Total Citations: 80 Top 3 References: A', 'Year: 2001 - Total Citations: 20 Top 3 References: B'] };
    const [series, peaks] = layers([citations, { ...citations, y: [5, -5], name: 'firebrick' }, { ...base, mode: 'markers', hoverinfo }], { title: 'Cited References' }, { title: 'Year' });
    expect(series.data).toHaveProperty('0.0.z', 'Citations');
    expect(series.data).toHaveProperty('1.1.z', 'Deviation from median');
    expect(peaks.type).toBe(TraceType.SCATTER);
  });

  it('matches Bradford sources to the log ranks and ignores the zone shading', () => {
    const x = [0, Math.log(2)];
    const observed = { ...base, x, mode: 'lines+markers', y: [10, 16], text: [
      'Source: J Rank: 1 Articles: 10 Cumulative: 10 Zone: Zone 1',
      'Source: K Rank: 2 Articles: 6 Cumulative: 16 Zone: Zone 2',
    ] };
    const run = (trace: PlotlyTrace): MaidrLayer[] => layers([{ ...base, fill: 'toself' }, down, { ...dashed, x }, trace], { title: 'Cumulative N. of Articles' }, { title: 'Source log(Rank)' });
    const result = run(observed);
    expect(result).toHaveLength(1);
    expect(result[0].data).toHaveProperty('0.1.x', '2, K, Zone 2, 6 articles');
    expect(result[0].data).toHaveProperty('1.0.z', 'Observed');
    expect(run({ ...observed, y: [11, 16] }).length).toBeGreaterThan(1);
  });
});

describe('Section term weights', () => {
  it('uses each section name in an incomplete two-column grid', () => {
    const gd = new JSDOM('<div></div>').window.document.querySelector('div') as PlotlyGraphDiv;
    const sections = ['Introduction', 'Methods', 'Discussion'];
    gd._fullData = sections.map((name, i) => ({
      type: 'bar',
      orientation: 'h',
      showlegend: false,
      name,
      xaxis: i ? `x${i + 1}` : 'x',
      yaxis: i ? `y${i + 1}` : 'y',
      x: [0.37003],
      y: ['research'],
      text: ['<b>Term:</b> research<br><b>TF-IDF:</b> 0.37<br><b>Count:</b> 4<br><b>Type:</b> unigram'],
    }));
    gd._fullLayout = {
      xaxis: { domain: [0, 0.44] },
      xaxis2: { domain: [0.56, 1] },
      xaxis3: { domain: [0, 0.44] },
      yaxis: { domain: [0.56, 1] },
      yaxis2: { domain: [0.56, 1] },
      yaxis3: { domain: [0, 0.44] },
      annotations: sections.map((name, i) => ({
        text: `<b>${name}</b>`,
        xref: 'paper',
        yref: 'paper',
        showarrow: false,
        x: i === 1 ? 0.75 : 0.25,
        y: i === 2 ? 0.505 : 1.005,
      })),
    };
    const bars = extractPlotlyData(gd)!.subplots.flat().map(s => s.layers[0]);
    expect(bars.map(bar => bar.title)).toEqual(sections);
    expect(bars[2].axes).toMatchObject({ x: { label: 'TF-IDF' }, y: { label: 'Term' } });
    expect(bars[2].data).toMatchObject([{ x: 0.37003, y: 'research' }]);
    const [other] = layers([{ ...gd._fullData[0], x: [2] }], {}, {});
    expect(other.axes?.x?.label).toBeUndefined();
    expect(other.title).toBeUndefined();
  });
});
