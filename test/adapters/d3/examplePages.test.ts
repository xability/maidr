/**
 * @jest-environment jsdom
 */

import type { ChoroplethPoint, HistogramPoint, Maidr, MaidrLayer, ScatterPoint } from '@type/grammar';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import * as maidrD3 from '@adapters/d3';
import { afterEach, beforeAll, describe, expect, it } from '@jest/globals';
import { Orientation } from '@type/grammar';

/**
 * The D3 example pages, run: each page's own script draws its chart with the
 * real d3 and binds it with this adapter, and what it bound is held to what it
 * drew.
 *
 * Nothing else reads these pages. The binders are tested on charts the tests
 * draw, so a page that drew one chart and bound another -- a title the chart
 * does not show, a funnel announced the wrong way round, a bin the chart does
 * not have, a map whose states d3-geo read inside out -- shipped with every
 * test green and a reader told about a chart a sighted colleague could not
 * see.
 */

const ROOT = resolve(__dirname, '../../..');
const EXAMPLES = join(ROOT, 'examples');

/** d3 as the pages load it, a classic script that sets `window.d3`. */
const D3_SOURCE = readFileSync(join(ROOT, 'node_modules/d3/dist/d3.min.js'), 'utf8');

/**
 * Evaluates a script in the page's global scope, as a `<script>` element
 * does: its top-level declarations do not reach this module's scope.
 *
 * @param source - The script
 */
function runScript(source: string): void {
  // eslint-disable-next-line no-eval -- the point is to run the page's own script
  (0, eval)(source);
}

/**
 * Runs an example page: its markup, then each inline script in order.
 *
 * @param page - The file name under `examples/`
 * @returns The spec the page bound to its chart
 */
function runPage(page: string): Maidr {
  const html = readFileSync(join(EXAMPLES, page), 'utf8');
  const body = /<body[^>]*>([\s\S]*)<\/body>/.exec(html)?.[1] ?? '';
  document.body.innerHTML = body;
  for (const [, script] of body.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
    runScript(script);
  }
  const bound = document.querySelector('[maidr-data]');
  if (bound === null) {
    throw new Error(`${page} bound no chart`);
  }
  return JSON.parse(bound.getAttribute('maidr-data') ?? '') as Maidr;
}

/**
 * The texts the page drew into its chart.
 *
 * @returns Each `<text>` element's text, in document order
 */
function drawnTexts(): string[] {
  return [...document.querySelectorAll('svg text')].map(text => text.textContent ?? '');
}

/**
 * The one layer a single chart binds.
 *
 * @param spec - What the page bound
 * @returns Its layer
 */
function onlyLayer(spec: Maidr): MaidrLayer {
  const layers = spec.subplots.flat().flatMap(subplot => subplot.layers);
  expect(layers).toHaveLength(1);
  return layers[0];
}

beforeAll(() => {
  runScript(D3_SOURCE);
  (globalThis as { maidrD3?: unknown }).maidrD3 = maidrD3;
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('the d3 example pages', () => {
  it('bind the grouped bubble chart to the species its legend names and the weights it sizes by', () => {
    const spec = runPage('d3-bindscatter-groups.html');

    const layer = onlyLayer(spec);
    const points = layer.data as ScatterPoint[];
    const dots = [...document.querySelectorAll('circle.dot')];
    const legend = drawnTexts().filter(text => ['Wren', 'Jay', 'Crow'].includes(text));
    // The legend as drawn, and each point in the group its dot is coloured for.
    expect(layer.scatterGroups).toEqual({ label: 'Species', levels: legend });
    expect(drawnTexts()).toContain('Species');
    expect(points).toHaveLength(dots.length);
    const colours: Record<string, string> = { '#0966b0': 'Wren', '#b24600': 'Jay', '#05775f': 'Crow' };
    expect(points.map(point => point.zGroup)).toEqual(dots.map(dot => colours[dot.getAttribute('fill') ?? '']));
    // The weights, of which the largest is drawn at the largest radius.
    expect(layer.axes?.z).toEqual({ label: 'Weight (g)' });
    const heaviest = points.reduce((a, b) => (Number(b.z) > Number(a.z) ? b : a));
    const widest = dots.reduce((a, b) => (Number(b.getAttribute('r')) > Number(a.getAttribute('r')) ? b : a));
    expect(points.indexOf(heaviest)).toBe(dots.indexOf(widest));
    expect(heaviest.z).toBe(345);
  });

  it('bind the stacked bar chart under the title they draw', () => {
    const spec = runPage('d3-bindstacked.html');

    expect(drawnTexts()).toContain('Revenue by Region');
    expect(spec.title).toBe('Revenue by Region');
  });

  it('name the choropleth for the example rate it shades, under the title they draw', () => {
    // The values are made up for the example; the page drew and bound a
    // placeholder, "Something per Thousand, by State".
    const spec = runPage('d3-bindchoropleth.html');

    expect(drawnTexts()).toContain('Example rate per 1,000 residents, by western state');
    expect(spec.title).toBe('Example rate per 1,000 residents, by western state');
    expect(onlyLayer(spec).axes?.y?.label).toBe('Rate per 1,000 residents');
  });

  it('bind the choropleth\'s states where they are on the map', () => {
    // A ring wound the wrong way is the globe outside the state to d3-geo,
    // and its centroid the state's antipode: Washington was bound at 59°E,
    // 47°S, so the bands ran upside down and Up moved south.
    const spec = runPage('d3-bindchoropleth.html');
    const regions = onlyLayer(spec).data as ChoroplethPoint[];

    expect(regions.map(region => region.x)).toHaveLength(7);
    for (const region of regions) {
      expect(region.lat).toBeGreaterThan(31);
      expect(region.lat).toBeLessThan(49);
      expect(region.lon).toBeGreaterThan(-125);
      expect(region.lon).toBeLessThan(-109);
    }
  });

  it('bind the funnel horizontal, its counts drawn as the bars\' widths', () => {
    // `orientation` names the way the magnitude runs, and the funnel's stages
    // run down the page, each count a bar's width.
    const spec = runPage('d3-bindfunnel.html');
    const layer = onlyLayer(spec);
    const bars = [...document.querySelectorAll('rect.stage')];
    const points = layer.data as { x: number; y: string }[];

    const scale = Number(bars[0].getAttribute('width')) / points[0].x;

    expect(layer.orientation).toBe(Orientation.HORIZONTAL);
    expect(points.map(point => point.y)).toEqual(['Visited', 'Signed up', 'Viewed cart', 'Purchased']);
    expect(layer.axes?.x?.label).toBe('People');
    for (const [index, bar] of bars.entries()) {
      expect(Number(bar.getAttribute('width'))).toBeCloseTo(points[index].x * scale, 6);
    }
  });

  it('bind the histogram\'s twenty drawn bins and no empty one past the end', () => {
    // A threshold at the end of the domain made d3.bin add a 21st bin from
    // 100 to 100, drawn 0 px wide and read as "100 through 100".
    const spec = runPage('d3-bindhistogram.html');
    const bins = onlyLayer(spec).data as HistogramPoint[];

    expect(bins).toHaveLength(20);
    expect(bins.filter(bin => !(bin.xMin < bin.xMax))).toEqual([]);
    expect(bins.at(-1)?.xMax).toBe(100);
  });
});
