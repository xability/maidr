/**
 * Where a d3 violin's KDE samples are outlined.
 *
 * `ViolinKdeTrace` outlines a sample only at the `svg_x`/`svg_y` it is sent,
 * and the d3 binder sent none: measured in Chromium on a two-violin chart
 * drawn with `d3.area()`, every sample was announced, none was outlined, and
 * the trace warned that the layer's selectors resolved to nothing it could
 * highlight. The binder now reads both edges of each sample off the path as
 * d3 drew it.
 *
 * The paths below are what d3 7 writes for three samples at 4.5, 5 and 5.5,
 * densities 0.1, 0.6 and 0.2, on `y = scaleLinear([4, 6], [200, 0])`, half
 * width `scaleLinear([0, 1], [0, 40])`, centred at x = 100.
 */

import type { ViolinKdePoint } from '@type/grammar';
import { bindD3Violin } from '@adapters/d3/binders/violin';
import { violinEdges } from '@adapters/d3/binders/violinOutline';
import { afterAll, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { Orientation } from '@type/grammar';
import { JSDOM } from 'jsdom';

const SVG_NS = 'http://www.w3.org/2000/svg';

const BINS = [
  { species: 'setosa', v: 4.5, estimate: 0.1 },
  { species: 'setosa', v: 5.0, estimate: 0.6 },
  { species: 'setosa', v: 5.5, estimate: 0.2 },
];

const LINEAR = 'M104,150L124,100L108,50L92,50L76,100L96,150Z';
const CATMULL_ROM = 'M104,150C104,150,123.406,116.774,124,100C124.587,83.438,108,50,108,50'
  + 'L92,50C92,50,75.413,83.438,76,100C76.594,116.774,96,150,96,150Z';
const BASIS = 'M104,150L107.333,141.667C110.667,133.333,117.333,116.667,118,100'
  + 'C118.667,83.333,113.333,66.667,110.667,58.333L108,50L92,50L89.333,58.333'
  + 'C86.667,66.667,81.333,83.333,82,100C82.667,116.667,89.333,133.333,92.667,141.667L96,150Z';
/** The same samples lying on their side: `x = scaleLinear([4, 6], [0, 200])`, centred at y = 100. */
const HORIZONTAL = 'M50,96L100,76L150,92L150,108L100,124L50,104Z';

/** Both edges of each sample, left then right, as drawn by {@link LINEAR}. */
const EDGES = [
  [{ x: 96, y: 150 }, { x: 104, y: 150 }],
  [{ x: 76, y: 100 }, { x: 124, y: 100 }],
  [{ x: 92, y: 50 }, { x: 108, y: 50 }],
];

const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

beforeEach(() => {
  warn.mockClear();
});

afterAll(() => {
  warn.mockRestore();
});

/**
 * One violin path with its bins bound, as `.data(curves).join('path')` leaves it.
 * @param d - The path's `d`
 * @param transform - A transform on the path itself, if any
 * @returns The SVG and the path
 */
function violin(d: string, transform?: string): { svg: SVGElement; path: Element } {
  const dom = new JSDOM(`<!doctype html><svg xmlns="${SVG_NS}" id="v"></svg>`);
  const doc = dom.window.document;
  const svg = doc.querySelector('svg') as unknown as SVGElement;
  const path = doc.createElementNS(SVG_NS, 'path');
  path.setAttribute('class', 'violin');
  path.setAttribute('d', d);
  if (transform) {
    path.setAttribute('transform', transform);
  }
  (path as unknown as { __data__: unknown }).__data__ = BINS;
  svg.appendChild(path);
  return { svg, path };
}

function bind(svg: SVGElement): ViolinKdePoint[] {
  const result = bindD3Violin(svg, { selector: 'path.violin', fill: 'species', value: 'v', density: 'estimate' });
  return (result.layer.data as ViolinKdePoint[][])[0];
}

describe('the outline of a d3 violin', () => {
  test('sends each sample at both edges of a linear area', () => {
    const { svg } = violin(LINEAR);

    const points = bind(svg);

    expect(points).toEqual(BINS.flatMap((bin, at) => EDGES[at].map(edge => ({
      x: 'setosa',
      y: bin.v,
      density: bin.estimate,
      svg_x: edge.x,
      svg_y: edge.y,
    }))));
    expect(warn).not.toHaveBeenCalled();
  });

  test('reads a Catmull-Rom curve, which passes through its samples', () => {
    const { path } = violin(CATMULL_ROM);

    expect(violinEdges(path, 3, Orientation.VERTICAL)).toEqual(EDGES);
  });

  test('reads a violin lying on its side along x', () => {
    const { path } = violin(HORIZONTAL);

    expect(violinEdges(path, 3, Orientation.HORIZONTAL)).toEqual([
      [{ x: 50, y: 96 }, { x: 50, y: 104 }],
      [{ x: 100, y: 76 }, { x: 100, y: 124 }],
      [{ x: 150, y: 92 }, { x: 150, y: 108 }],
    ]);
  });

  test('declines a basis curve, which does not pass through its samples', () => {
    const { svg, path } = violin(BASIS);

    expect(violinEdges(path, 3, Orientation.VERTICAL)).toBeNull();
    expect(bind(svg).every(point => point.svg_x === undefined)).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test('declines a path read along the wrong axis', () => {
    const { path } = violin(LINEAR);

    expect(violinEdges(path, 3, Orientation.HORIZONTAL)).toBeNull();
  });

  test('declines a path with a transform of its own', () => {
    // The markers go beside the path, where its transform does not apply.
    const { svg, path } = violin(LINEAR, 'translate(10,0)');

    expect(violinEdges(path, 3, Orientation.VERTICAL)).toBeNull();
    expect(bind(svg)).toEqual(BINS.map(bin => ({ x: 'setosa', y: bin.v, density: bin.estimate })));
  });

  test('declines a path with another number of vertices than samples', () => {
    const { path } = violin(LINEAR);

    expect(violinEdges(path, 2, Orientation.VERTICAL)).toBeNull();
    expect(violinEdges(path, 4, Orientation.VERTICAL)).toBeNull();
  });

  test('declines commands d3 does not write, and a second subpath', () => {
    expect(violinEdges(violin('M104,150l20,-50L108,50L92,50L76,100L96,150Z').path, 3, Orientation.VERTICAL))
      .toBeNull();
    expect(violinEdges(violin('M104,150L124,100L108,50ZM92,50L76,100L96,150Z').path, 3, Orientation.VERTICAL))
      .toBeNull();
  });
});
