/**
 * A Plotly scatter split into a marker trace per legend entry is one `point`
 * layer whose points each carry their trace's name as `zGroup`, and a marker
 * measurement (a numeric `marker.color` or `marker.size` array) is each
 * point's numeric `z`.
 *
 * Each trace was a layer of its own before MAIDR 5.2 read the groups of one
 * layer, all of them sharing the panel-wide `.trace.scatter .point`, and a
 * bubble's size was never read.
 */
import type { PlotlyFullLayout, PlotlyGraphDiv, PlotlyTrace } from '@adapters/plotly/types';
import type { MaidrLayer, ScatterPoint } from '@type/grammar';
import { extractPlotlyData } from '@adapters/plotly/extractor';
import { describe, expect, it } from '@jest/globals';
import { TraceType } from '@type/grammar';
import { JSDOM } from 'jsdom';

const SVG_NS = 'http://www.w3.org/2000/svg';
const LAYOUT: PlotlyFullLayout = { showlegend: true, xaxis: { domain: [0, 1] }, yaxis: { domain: [0, 1] } };

/**
 * A graph div as Plotly leaves it, its scatter traces drawn as one group
 * each inside the panel's `.scatterlayer`, a `.point` per position.
 *
 * @param traces - The traces, as `_fullData`
 * @param layout - The full layout
 * @param drawn - The traces' indices in the order their groups are drawn, or
 * `null` for a chart not drawn yet
 * @returns The graph div
 */
function graphDiv(
  traces: PlotlyTrace[],
  layout: PlotlyFullLayout = LAYOUT,
  drawn: number[] | null = traces.map((_, i) => i),
): PlotlyGraphDiv {
  const doc = new JSDOM('<!doctype html><body></body>').window.document;
  const div = doc.createElement('div');
  div.id = 'chart';
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'main-svg');
  const panels = new Map<string, Element>();
  for (const i of drawn ?? []) {
    const trace = traces[i];
    const panel = `${trace.xaxis ?? 'x'}${trace.yaxis ?? 'y'}`;
    let layer = panels.get(panel);
    if (!layer) {
      const subplot = doc.createElementNS(SVG_NS, 'g');
      subplot.setAttribute('class', `subplot ${panel}`);
      layer = doc.createElementNS(SVG_NS, 'g');
      layer.setAttribute('class', 'scatterlayer');
      subplot.appendChild(layer);
      svg.appendChild(subplot);
      panels.set(panel, layer);
    }
    const group = doc.createElementNS(SVG_NS, 'g');
    group.setAttribute('class', `trace scatter trace${trace.uid}`);
    (trace.x ?? []).forEach((_, k) => {
      const point = doc.createElementNS(SVG_NS, 'path');
      point.setAttribute('class', 'point');
      point.setAttribute('id', `${trace.name}-${k}`);
      group.appendChild(point);
    });
    layer.appendChild(group);
  }
  div.appendChild(svg);
  doc.body.appendChild(div);
  const gd = div as unknown as PlotlyGraphDiv;
  gd._fullData = traces;
  gd._fullLayout = layout;
  return gd;
}

/**
 * A marker trace the page named.
 * @param name - Its name, also its uid
 * @param x - Its x positions
 * @param y - Its y positions
 * @param overrides - Anything else
 * @returns The trace
 */
function markers(name: string, x: number[], y: number[], overrides: Partial<PlotlyTrace> = {}): PlotlyTrace {
  return { type: 'scatter', mode: 'markers', name, uid: name, showlegend: true, x, y, ...overrides };
}

/** The layers of a chart's one panel. */
function layersOf(gd: PlotlyGraphDiv): MaidrLayer[] {
  return extractPlotlyData(gd)!.subplots[0][0].layers;
}

/** A layer's points. */
function pointsOf(layer: MaidrLayer): ScatterPoint[] {
  return layer.data as ScatterPoint[];
}

/** The ids of the marks a layer's selector names, in document order. */
function marksOf(gd: PlotlyGraphDiv, layer: MaidrLayer): string[] {
  return Array.from(gd.querySelectorAll(layer.selectors as string)).map(mark => mark.id);
}

const SETOSA = markers('setosa', [5.1, 4.9], [3.5, 3.0]);
const VERSICOLOR = markers('versicolor', [7.0, 6.4, 6.9], [3.2, 3.2, 3.1]);
const VIRGINICA = markers('virginica', [6.3], [3.3]);

describe('plotly marker traces a legend tells apart', () => {
  it('are one point layer, each point in the group its trace names', () => {
    const gd = graphDiv([SETOSA, VERSICOLOR, VIRGINICA], { ...LAYOUT, legend: { title: { text: 'species' } } });

    const layers = layersOf(gd);

    // Before 5.2: three layers named setosa, versicolor and virginica.
    expect(layers.map(layer => [layer.id, layer.type, layer.name])).toEqual([['0', TraceType.SCATTER, undefined]]);
    expect(layers[0].scatterGroups).toEqual({ label: 'species', levels: ['setosa', 'versicolor', 'virginica'] });
    expect(pointsOf(layers[0])).toEqual([
      { x: 5.1, y: 3.5, zGroup: 'setosa' },
      { x: 4.9, y: 3.0, zGroup: 'setosa' },
      { x: 7.0, y: 3.2, zGroup: 'versicolor' },
      { x: 6.4, y: 3.2, zGroup: 'versicolor' },
      { x: 6.9, y: 3.1, zGroup: 'versicolor' },
      { x: 6.3, y: 3.3, zGroup: 'virginica' },
    ]);
    // No marker measures anything, so nothing is z.
    expect(layers[0].axes?.z).toBeUndefined();
  });

  it('name every mark with one selector, the n-th the n-th point\'s', () => {
    const gd = graphDiv([SETOSA, VERSICOLOR, VIRGINICA]);

    const [layer] = layersOf(gd);

    expect(layer.selectors).toBe(
      '.subplot.xy .scatterlayer g.trace.tracesetosa .point, '
      + '.subplot.xy .scatterlayer g.trace.traceversicolor .point, '
      + '.subplot.xy .scatterlayer g.trace.tracevirginica .point',
    );
    expect(marksOf(gd, layer)).toEqual(pointsOf(layer).map((point, k, all) =>
      `${point.zGroup}-${k - all.findIndex(one => one.zGroup === point.zGroup)}`));
  });

  it('list their points in the order the groups are drawn, and the legend in trace order', () => {
    // Plotly orders the groups itself (`zorder`): virginica under the rest.
    const gd = graphDiv([SETOSA, VERSICOLOR, VIRGINICA], LAYOUT, [2, 0, 1]);

    const [layer] = layersOf(gd);

    expect(pointsOf(layer).map(point => point.zGroup)).toEqual(['virginica', 'setosa', 'setosa', 'versicolor', 'versicolor', 'versicolor']);
    expect(marksOf(gd, layer)).toEqual(['virginica-0', 'setosa-0', 'setosa-1', 'versicolor-0', 'versicolor-1', 'versicolor-2']);
    expect(layer.scatterGroups?.levels).toEqual(['setosa', 'versicolor', 'virginica']);
  });

  it('do not name the markers of a line on the same panel', () => {
    const line: PlotlyTrace = { type: 'scatter', mode: 'lines+markers', name: 'trend', uid: 'trend', showlegend: true, x: [1, 2], y: [3, 4] };
    const gd = graphDiv([SETOSA, line, VIRGINICA]);

    const layers = layersOf(gd);

    expect(layers.map(layer => layer.type)).toEqual([TraceType.SCATTER, TraceType.LINE]);
    expect(marksOf(gd, layers[0])).toEqual(['setosa-0', 'setosa-1', 'virginica-0']);
  });

  it('list the legend by rank, and the other way round when it is reversed', () => {
    const ranked = [SETOSA, { ...VERSICOLOR, legendrank: 1 }, VIRGINICA];

    const [byRank] = layersOf(graphDiv(ranked));
    const [reversed] = layersOf(graphDiv(ranked, { ...LAYOUT, legend: { traceorder: 'reversed' } }));

    expect(byRank.scatterGroups?.levels).toEqual(['versicolor', 'setosa', 'virginica']);
    expect(reversed.scatterGroups?.levels).toEqual(['virginica', 'setosa', 'versicolor']);
  });

  it('read two traces of one name as one group', () => {
    const more = markers('setosa', [5.4], [3.9], { uid: 'setosa2' });

    const [layer] = layersOf(graphDiv([SETOSA, VIRGINICA, more]));

    expect(layer.scatterGroups?.levels).toEqual(['setosa', 'virginica']);
    expect(pointsOf(layer).map(point => point.zGroup)).toEqual(['setosa', 'setosa', 'virginica', 'setosa']);
  });

  it('are read in trace order on a chart that is not drawn yet', () => {
    const [layer] = layersOf(graphDiv([SETOSA, VIRGINICA], LAYOUT, null));

    expect(pointsOf(layer).map(point => point.zGroup)).toEqual(['setosa', 'setosa', 'virginica']);
  });

  it('are read per panel, each panel its own layer', () => {
    const layout: PlotlyFullLayout = {
      showlegend: true,
      xaxis: { domain: [0, 0.45] },
      yaxis: { domain: [0, 1] },
      xaxis2: { domain: [0.55, 1] },
      yaxis2: { domain: [0, 1], anchor: 'x2' },
    };
    const right = { xaxis: 'x2', yaxis: 'y2' };
    const gd = graphDiv([
      SETOSA,
      VIRGINICA,
      markers('setosa', [5.0], [3.4], { ...right, uid: 'setosaB' }),
      markers('virginica', [6.5], [3.0], { ...right, uid: 'virginicaB' }),
    ], layout);

    const panels = extractPlotlyData(gd)!.subplots.flat();

    expect(panels.map(panel => panel.layers.map(layer => pointsOf(layer).length))).toEqual([[3], [2]]);
    expect(panels[1].layers[0].selectors).toBe(
      '.subplot.x2y2 .scatterlayer g.trace.tracesetosaB .point, .subplot.x2y2 .scatterlayer g.trace.tracevirginicaB .point',
    );
  });
});

describe('plotly marker traces left a layer each', () => {
  /** Two layers, named as the traces, with no groups. */
  function expectApart(layers: MaidrLayer[], names: Array<string | undefined>): void {
    expect(layers.map(layer => layer.name)).toEqual(names);
    expect(layers.every(layer => layer.scatterGroups === undefined)).toBe(true);
    expect(layers.flatMap(pointsOf).every(point => point.zGroup === undefined)).toBe(true);
  }

  it('a single trace has no groups', () => {
    const layers = layersOf(graphDiv([SETOSA]));

    expectApart(layers, ['setosa']);
    expect(layers[0].selectors).toBe('.subplot.xy .trace.scatter .point');
  });

  it('traces the legend does not name', () => {
    const unnamed = (uid: string): PlotlyTrace => ({ type: 'scatter', mode: 'markers', uid, name: `trace ${uid}`, _input: {}, showlegend: false, x: [1], y: [2] });

    expectApart(layersOf(graphDiv([unnamed('a'), unnamed('b')], { ...LAYOUT, showlegend: false })), [undefined, undefined]);
  });

  it('traces that all carry one name', () => {
    expectApart(layersOf(graphDiv([SETOSA, markers('setosa', [5.4], [3.9], { uid: 'again' })])), ['setosa', 'setosa']);
  });

  it('a trace whose uid cannot be written in a selector', () => {
    expectApart(layersOf(graphDiv([SETOSA, { ...VIRGINICA, uid: 'a b' }])), ['setosa', 'virginica']);
  });

  it('scattergl traces, which are drawn on a canvas', () => {
    const gl = (trace: PlotlyTrace): PlotlyTrace => ({ ...trace, type: 'scattergl' });

    expectApart(layersOf(graphDiv([gl(SETOSA), gl(VIRGINICA)])), ['setosa', 'virginica']);
  });

  it('a chart on which only some of the traces are drawn', () => {
    expectApart(layersOf(graphDiv([SETOSA, VIRGINICA], LAYOUT, [0])), ['setosa', 'virginica']);
  });

  it('a trace with no point to draw', () => {
    const layers = layersOf(graphDiv([SETOSA, markers('empty', [Number.NaN], [1]), VIRGINICA]));

    expectApart(layers, ['setosa', 'virginica']);
  });
});

describe('a plotly scatter whose markers measure', () => {
  const POP = [10, 250, 40];

  it('reads a bubble chart\'s size array as each point\'s z, named from the hover template', () => {
    const trace = markers('countries', [1, 2, 3], [70, 60, 80], {
      marker: { size: POP },
      hovertemplate: 'gdpPercap=%{x}<br>lifeExp=%{y}<br>pop=%{marker.size}<extra></extra>',
    });

    const [layer] = layersOf(graphDiv([trace]));

    // Before 5.2: x and y only.
    expect(pointsOf(layer)).toEqual([{ x: 1, y: 70, z: 10 }, { x: 2, y: 60, z: 250 }, { x: 3, y: 80, z: 40 }]);
    expect(layer.axes?.z).toEqual({ label: 'pop' });
    expect(layer.scatterGroups).toBeUndefined();
  });

  it('reads a size array nothing names as z, with no z label', () => {
    const [layer] = layersOf(graphDiv([markers('countries', [1, 2, 3], [70, 60, 80], { marker: { size: POP } })]));

    expect(pointsOf(layer).map(point => point.z)).toEqual(POP);
    expect(layer.axes?.z).toBeUndefined();
  });

  it('reads a numeric colour array as z, named by its colour bar', () => {
    const trace = markers('cars', [1, 2, 3], [70, 60, 80], {
      marker: { color: [3.2, 1.1, 2.5], size: 12, colorbar: { title: { text: 'Displacement (l)' } } },
    });

    const [layer] = layersOf(graphDiv([trace]));

    expect(pointsOf(layer).map(point => point.z)).toEqual([3.2, 1.1, 2.5]);
    expect(layer.axes?.z).toEqual({ label: 'Displacement (l)' });
  });

  it('names a colour on a shared colour axis by that axis\' colour bar', () => {
    const trace = markers('cars', [1, 2, 3], [70, 60, 80], { marker: { color: [3.2, 1.1, 2.5], coloraxis: 'coloraxis' } });
    const layout = { ...LAYOUT, coloraxis: { colorbar: { title: { text: 'displ' } } } };

    const [layer] = layersOf(graphDiv([trace], layout));

    expect(layer.axes?.z).toEqual({ label: 'displ' });
  });

  it('reads the colour where colour and size both measure', () => {
    const trace = markers('cars', [1, 2, 3], [70, 60, 80], {
      marker: { color: [3.2, 1.1, 2.5], size: POP, colorbar: { title: 'displ' } },
    });

    const [layer] = layersOf(graphDiv([trace]));

    expect(pointsOf(layer).map(point => point.z)).toEqual([3.2, 1.1, 2.5]);
    expect(layer.axes?.z).toEqual({ label: 'displ' });
  });

  it('leaves a point no z where its marker holds no number', () => {
    const trace = markers('countries', [1, 2, 3], [70, 60, 80], { marker: { size: [10, null, Number.NaN] } });

    const [layer] = layersOf(graphDiv([trace]));

    expect(pointsOf(layer)).toEqual([{ x: 1, y: 70, z: 10 }, { x: 2, y: 60 }, { x: 3, y: 80 }]);
  });

  it('keeps each measurement on its own point past a position that is not drawn', () => {
    const trace = markers('countries', [1, Number.NaN, 3], [70, 60, 80], { marker: { size: POP } });

    const [layer] = layersOf(graphDiv([trace]));

    expect(pointsOf(layer)).toEqual([{ x: 1, y: 70, z: 10 }, { x: 3, y: 80, z: 40 }]);
  });

  it.each([
    ['a single size', { size: 12 }],
    ['a single colour', { color: '#1f77b4' }],
    ['an array of colour names', { color: ['red', 'green', 'blue'] }],
  ])('reads no z from %s, which styles the markers', (_what, marker) => {
    const [layer] = layersOf(graphDiv([markers('cars', [1, 2, 3], [70, 60, 80], { marker })]));

    expect(pointsOf(layer)).toEqual([{ x: 1, y: 70 }, { x: 2, y: 60 }, { x: 3, y: 80 }]);
    expect(layer.axes?.z).toBeUndefined();
  });

  it('reads the legend as the group and the size as the measurement, together', () => {
    const template = 'continent=%{fullData.name}<br>gdp=%{x}<br>life=%{y}<br>pop=%{marker.size}<extra></extra>';
    const asia = markers('Asia', [1, 2], [70, 60], { marker: { size: [10, 250] }, hovertemplate: template });
    const europe = markers('Europe', [3], [80], { marker: { size: [40] }, hovertemplate: template });

    const [layer, ...rest] = layersOf(graphDiv([asia, europe], { ...LAYOUT, legend: { title: { text: 'continent' } } }));

    expect(rest).toEqual([]);
    expect(layer.data).toEqual([
      { x: 1, y: 70, z: 10, zGroup: 'Asia' },
      { x: 2, y: 60, z: 250, zGroup: 'Asia' },
      { x: 3, y: 80, z: 40, zGroup: 'Europe' },
    ]);
    expect(layer.axes?.z).toEqual({ label: 'pop' });
    expect(layer.scatterGroups).toEqual({ label: 'continent', levels: ['Asia', 'Europe'] });
  });
});
