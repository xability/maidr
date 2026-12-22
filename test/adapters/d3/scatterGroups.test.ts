import type { ScatterPoint } from '@type/grammar';
import { bindD3Manhattan, bindD3Scatter } from '@adapters/d3/binders/scatter';
import { bindD3Subplots } from '@adapters/d3/binders/subplots';
import { describe, expect, test } from '@jest/globals';
import { TraceType } from '@type/grammar';
import { JSDOM } from 'jsdom';

/**
 * Builds an SVG holding one `circle.dot` per datum, in the order given, the
 * way `selectAll('circle.dot').data(birds).join('circle')` would leave it.
 * Each is drawn as a bubble coloured by its species: a radius and a fill the
 * binder must never read.
 */
function buildScatterSvg(data: unknown[]): SVGElement {
  const dom = new JSDOM(`<!doctype html><svg xmlns="http://www.w3.org/2000/svg" id="birds"></svg>`);
  const doc = dom.window.document;
  const svg = doc.querySelector('svg') as unknown as SVGElement;
  data.forEach((datum, k) => {
    const circle = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
    circle.setAttribute('class', 'dot');
    circle.setAttribute('id', `dot-${k}`);
    circle.setAttribute('r', String(4 + k));
    circle.setAttribute('fill', '#4e79a7');
    (circle as unknown as { __data__: unknown }).__data__ = datum;
    svg.appendChild(circle);
  });
  return svg;
}

const BIRDS = [
  { height: 12, wingspan: 20, weight: 18, species: 'Wren' },
  { height: 31, wingspan: 60, weight: 310, species: 'Crow' },
  { height: 14, wingspan: 23, weight: 21, species: 'Wren' },
  { height: 23, wingspan: 38, weight: 95, species: 'Jay' },
  { height: 33, wingspan: 64, weight: 330, species: 'Crow' },
];
const POSITIONS = { selector: 'circle.dot', x: 'height', y: 'wingspan' } as const;

describe('bindD3Scatter with a category accessor', () => {
  test('gives each point its category and the layer the legend it was told', () => {
    const svg = buildScatterSvg(BIRDS);

    const { layer } = bindD3Scatter(svg, {
      ...POSITIONS,
      zGroup: 'species',
      scatterGroups: { label: 'Species', levels: ['Crow', 'Jay', 'Wren'] },
    });

    // One layer, not one per species: MAIDR reads each species on its marks.
    expect(layer.type).toBe(TraceType.SCATTER);
    expect(layer.scatterGroups).toEqual({ label: 'Species', levels: ['Crow', 'Jay', 'Wren'] });
    expect(layer.data).toEqual(BIRDS.map(bird => ({ x: bird.height, y: bird.wingspan, zGroup: bird.species })));
    expect(layer.axes?.z).toBeUndefined();
  });

  test('lists the points in the order its one selector names their marks', () => {
    const svg = buildScatterSvg(BIRDS);

    const { layer } = bindD3Scatter(svg, { ...POSITIONS, zGroup: 'species' });

    const marks = Array.from(svg.querySelectorAll(layer.selectors as string));
    const species = marks.map(mark => (mark as unknown as { __data__: { species: string } }).__data__.species);
    expect(marks.map(mark => mark.id)).toEqual(['dot-0', 'dot-1', 'dot-2', 'dot-3', 'dot-4']);
    expect((layer.data as ScatterPoint[]).map(point => point.zGroup)).toEqual(species);
  });

  test('leaves the legend to MAIDR where the caller describes none', () => {
    const { layer } = bindD3Scatter(buildScatterSvg(BIRDS), { ...POSITIONS, zGroup: 'species' });

    // The categories are then listed as the points first name them.
    expect(layer.scatterGroups).toBeUndefined();
    expect((layer.data as ScatterPoint[]).map(point => point.zGroup)).toEqual(['Wren', 'Crow', 'Wren', 'Jay', 'Crow']);
  });

  test('takes a function, and writes a category that is not text as the legend would', () => {
    const years = BIRDS.map((bird, k) => ({ ...bird, year: 2023 + (k % 2) }));

    const { layer } = bindD3Scatter(buildScatterSvg(years), {
      ...POSITIONS,
      zGroup: datum => String((datum as { year: number }).year),
      scatterGroups: { levels: ['2023', '2024'] },
    });

    expect((layer.data as ScatterPoint[]).map(point => point.zGroup)).toEqual(['2023', '2024', '2023', '2024', '2023']);
    expect(layer.scatterGroups).toEqual({ levels: ['2023', '2024'] });
  });

  test('gives a point with no category none, for MAIDR to name', () => {
    const birds = [BIRDS[0], { height: 20, wingspan: 30 }, { ...BIRDS[1], species: null }, { ...BIRDS[3], species: ' ' }, BIRDS[4]];

    const { layer } = bindD3Scatter(buildScatterSvg(birds), { ...POSITIONS, zGroup: 'species' });

    expect((layer.data as ScatterPoint[]).map(point => point.zGroup)).toEqual(['Wren', undefined, undefined, undefined, 'Crow']);
  });

  test('reads a scatter of one category as a scatter with none', () => {
    const wrens = BIRDS.filter(bird => bird.species === 'Wren');

    const { layer } = bindD3Scatter(buildScatterSvg(wrens), {
      ...POSITIONS,
      zGroup: 'species',
      scatterGroups: { label: 'Species', levels: ['Wren'] },
    });

    expect(layer.data).toEqual([{ x: 12, y: 20 }, { x: 14, y: 23 }]);
    expect(layer.scatterGroups).toBeUndefined();
  });
});

describe('bindD3Scatter with a measurement accessor', () => {
  test('gives each point the measurement as z, named by the z axis', () => {
    const { layer } = bindD3Scatter(buildScatterSvg(BIRDS), {
      ...POSITIONS,
      axes: { x: 'Height (cm)', y: 'Wingspan (cm)', z: 'Weight (g)' },
      z: 'weight',
    });

    // The weights, not the radii 4 to 8 the circles are drawn with.
    expect((layer.data as ScatterPoint[]).map(point => point.z)).toEqual([18, 310, 21, 95, 330]);
    expect(layer.axes?.z).toEqual({ label: 'Weight (g)' });
    expect(layer.scatterGroups).toBeUndefined();
  });

  test('names the z axis by `fill` too, as the other binders do', () => {
    const { layer } = bindD3Scatter(buildScatterSvg(BIRDS), { ...POSITIONS, axes: { fill: 'Weight (g)' }, z: 'weight' });

    expect(layer.axes?.z).toEqual({ label: 'Weight (g)' });
  });

  test('gives a point no z where its measurement is missing or not a number', () => {
    const birds = [BIRDS[0], { ...BIRDS[1], weight: null }, { ...BIRDS[2], weight: Number.NaN }, { height: 1, wingspan: 2 }, { ...BIRDS[4], weight: '330' }];

    const { layer } = bindD3Scatter(buildScatterSvg(birds), { ...POSITIONS, z: 'weight' });

    // `Number(null)` is 0: read as that, a missing weight is the lightest bird.
    expect((layer.data as ScatterPoint[]).map(point => 'z' in point)).toEqual([true, false, false, false, false]);
  });

  test('reads the category and the measurement together', () => {
    const { layer } = bindD3Scatter(buildScatterSvg(BIRDS), {
      ...POSITIONS,
      axes: { z: 'Weight (g)' },
      z: datum => (datum as { weight: number }).weight,
      zGroup: 'species',
      scatterGroups: { label: 'Species', levels: ['Wren', 'Jay', 'Crow'] },
    });

    expect(layer.data).toEqual(BIRDS.map(bird => ({ x: bird.height, y: bird.wingspan, z: bird.weight, zGroup: bird.species })));
    expect(layer.axes?.z).toEqual({ label: 'Weight (g)' });
    expect(layer.scatterGroups).toEqual({ label: 'Species', levels: ['Wren', 'Jay', 'Crow'] });
  });
});

describe('bindD3Scatter with a cluster accessor', () => {
  test('gives each point its cluster beside its category', () => {
    const birds = BIRDS.map((bird, k) => ({ ...bird, km: k % 2 }));

    const { layer } = bindD3Scatter(buildScatterSvg(birds), { ...POSITIONS, zGroup: 'species', cluster: 'km' });

    expect(layer.data).toEqual(birds.map(bird => ({ x: bird.height, y: bird.wingspan, zGroup: bird.species, cluster: bird.km })));
  });

  test('gives a point no cluster where its value is missing, blank or not a name or number', () => {
    const values = ['A', null, undefined, ' ', Number.NaN, { id: 1 }, 0];
    const birds = values.map((km, k) => ({ height: k, wingspan: k, km }));

    const { layer } = bindD3Scatter(buildScatterSvg(birds), { ...POSITIONS, cluster: datum => (datum as { km: string }).km });

    expect((layer.data as ScatterPoint[]).map(point => 'cluster' in point)).toEqual([true, false, false, false, false, false, true]);
  });
});

describe('a d3 scatter bound without depth accessors', () => {
  test('reads x and y only, whatever the datum and the drawing hold', () => {
    const birds = BIRDS.map(bird => ({ ...bird, z: 5, r: 9, zGroup: 'a', group: 'b', cluster: 'c' }));

    const { layer } = bindD3Scatter(buildScatterSvg(birds), POSITIONS);

    // Nothing is inferred: a datum's own `z` or `r` is as likely a pixel size.
    expect(layer.data).toEqual(BIRDS.map(bird => ({ x: bird.height, y: bird.wingspan })));
    expect(layer.scatterGroups).toBeUndefined();
    expect(layer.axes).toBeUndefined();
  });

  test('reads a Manhattan plot\'s regions as before, not as scatter categories', () => {
    const snps = [{ pos: 1, logP: 8, snp: 'rs1', chromosome: 'chr1' }, { pos: 2, logP: 3, snp: 'rs2', chromosome: 'chr2' }];

    const { layer } = bindD3Manhattan(buildScatterSvg(snps), { selector: 'circle.dot', x: 'pos', y: 'logP' });

    expect(layer.data).toEqual([
      { x: 1, y: 8, label: 'rs1', group: 'chr1' },
      { x: 2, y: 3, label: 'rs2', group: 'chr2' },
    ]);
    expect(layer.scatterGroups).toBeUndefined();
  });
});

describe('a d3 scatter panel of bindD3Subplots', () => {
  test('reads the same accessors, its selector scoped to the panel', () => {
    const svg = buildScatterSvg(BIRDS);
    const doc = svg.ownerDocument;
    const panel = doc.createElementNS('http://www.w3.org/2000/svg', 'g');
    panel.setAttribute('class', 'panel');
    for (const circle of Array.from(svg.querySelectorAll('circle')))
      panel.appendChild(circle);
    svg.appendChild(panel);

    const { maidr } = bindD3Subplots(svg, {
      subplots: [[{
        root: 'g.panel',
        chartType: 'scatter',
        config: { ...POSITIONS, z: 'weight', zGroup: 'species', scatterGroups: { label: 'Species' } },
      }]],
    });

    const [layer] = maidr.subplots[0][0].layers;
    expect(layer.data).toEqual(BIRDS.map(bird => ({ x: bird.height, y: bird.wingspan, z: bird.weight, zGroup: bird.species })));
    expect(layer.scatterGroups).toEqual({ label: 'Species' });
    expect(svg.querySelectorAll(layer.selectors as string)).toHaveLength(BIRDS.length);
  });
});
