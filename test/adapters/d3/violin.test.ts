/**
 * A d3 violin is two layers over one set of marks (#1068).
 *
 * `VIOLIN_KDE` and `VIOLIN_BOX` are both in the grammar — Chart.js emits them
 * (#1049), plotly has since #343b — and this adapter had 43 binders and none
 * for a violin. It is also the first bind here to produce more than one layer,
 * which is why `finalizeChart` and `D3BinderResult.layers` exist.
 *
 * The reading holds to the same rule as the rest of the adapter: announce what
 * the chart states. In particular the summary is never derived from the KDE —
 * a density curve's quartiles belong to the smoothing bandwidth rather than to
 * the observations, and a reader told "Q1 is 4.2" cannot tell it was inferred.
 */

import type { BoxPoint, BoxSelector, ViolinKdePoint } from '@type/grammar';
import { bindD3Violin } from '@adapters/d3/binders/violin';
import { describe, expect, test } from '@jest/globals';
import { Orientation, TraceType } from '@type/grammar';
import { JSDOM } from 'jsdom';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Two categories' KDE bins, as `d3.area()` over a density estimate binds them. */
const CURVES: unknown[][] = [
  [
    { species: 'setosa', v: 4.5, estimate: 0.1 },
    { species: 'setosa', v: 5.0, estimate: 0.6 },
    { species: 'setosa', v: 5.5, estimate: 0.2 },
  ],
  [
    { species: 'virginica', v: 6.0, estimate: 0.2 },
    { species: 'virginica', v: 6.5, estimate: 0.5 },
    { species: 'virginica', v: 7.0, estimate: 0.3 },
  ],
];

/** The same two categories' five-number summaries, on the overlay's groups. */
const SUMMARIES: unknown[] = [
  { species: 'setosa', min: 4.3, q1: 4.8, q2: 5.0, q3: 5.2, max: 5.8 },
  { species: 'virginica', min: 5.6, q1: 6.2, q2: 6.5, q3: 6.9, max: 7.9 },
];

/**
 * Builds an SVG holding one `path.violin` per category — its bins bound the way
 * `.data(curves).join('path')` leaves them — plus an optional box overlay of
 * `g.box` groups, each containing the IQR `<rect>`.
 */
function buildViolinSvg(curves: unknown[][], summaries: unknown[] = []): SVGElement {
  const dom = new JSDOM(`<!doctype html><svg xmlns="${SVG_NS}" id="violin-svg"></svg>`);
  const doc = dom.window.document;
  const svg = doc.querySelector('svg') as unknown as SVGElement;

  for (const bins of curves) {
    const path = doc.createElementNS(SVG_NS, 'path');
    path.setAttribute('class', 'violin');
    (path as unknown as { __data__: unknown }).__data__ = bins;
    svg.appendChild(path);
  }
  for (const summary of summaries) {
    const group = doc.createElementNS(SVG_NS, 'g');
    group.setAttribute('class', 'box');
    (group as unknown as { __data__: unknown }).__data__ = summary;
    group.appendChild(doc.createElementNS(SVG_NS, 'rect'));
    svg.appendChild(group);
  }
  return svg;
}

const BASE = {
  selector: 'path.violin',
  fill: 'species',
  value: 'v',
  density: 'estimate',
} as const;

describe('bindD3Violin', () => {
  test('reads one KDE curve per category', () => {
    const result = bindD3Violin(buildViolinSvg(CURVES), {
      ...BASE,
      title: 'Sepal length by species',
      axes: { x: 'Species', y: 'Sepal length' },
    });

    expect(result.layer.type).toBe(TraceType.VIOLIN_KDE);
    const data = result.layer.data as ViolinKdePoint[][];
    expect(data).toHaveLength(2);
    expect(data[0]).toEqual([
      { x: 'setosa', y: 4.5, density: 0.1 },
      { x: 'setosa', y: 5, density: 0.6 },
      { x: 'setosa', y: 5.5, density: 0.2 },
    ]);
    expect(data[1][1]).toEqual({ x: 'virginica', y: 6.5, density: 0.5 });
  });

  test('names each curve so a reader knows which violin they are in', () => {
    const result = bindD3Violin(buildViolinSvg(CURVES), BASE);

    expect(result.maidr.subplots[0][0].legend).toEqual(['setosa', 'virginica']);
  });

  test('gives every curve a selector of its own', () => {
    // `ViolinKdeTrace` walks one curve at a time, so a single shared selector
    // would resolve both violins for either row.
    const result = bindD3Violin(buildViolinSvg(CURVES), BASE);

    expect(result.layer.selectors).toEqual([
      '#violin-svg path.violin[data-maidr-line-index="0"]',
      '#violin-svg path.violin[data-maidr-line-index="1"]',
    ]);
  });

  test('adds the box summary as a second layer when the chart draws one', () => {
    const result = bindD3Violin(buildViolinSvg(CURVES, SUMMARIES), {
      ...BASE,
      boxSelector: 'g.box',
    });

    expect(result.layers.map(layer => layer.type))
      .toEqual([TraceType.VIOLIN_KDE, TraceType.VIOLIN_BOX]);
    // Both in one subplot: a violin is one chart, navigated by switching
    // layers rather than by moving between panels.
    expect(result.maidr.subplots[0][0].layers).toHaveLength(2);
    expect((result.layers[1].data as BoxPoint[])[0]).toEqual({
      z: 'setosa',
      lowerOutliers: [],
      min: 4.3,
      q1: 4.8,
      q2: 5,
      q3: 5.2,
      max: 5.8,
      upperOutliers: [],
    });
  });

  test('keeps the KDE as the layer the binder is named for', () => {
    // `layer` was singular before this binder existed, so it stays the primary
    // one and a caller written against it reads what it always did.
    const result = bindD3Violin(buildViolinSvg(CURVES, SUMMARIES), {
      ...BASE,
      boxSelector: 'g.box',
    });

    expect(result.layer).toBe(result.layers[0]);
    expect(result.layer.type).toBe(TraceType.VIOLIN_KDE);
  });

  test('points each box selector at the body rather than the whole group', () => {
    const result = bindD3Violin(buildViolinSvg(CURVES, SUMMARIES), {
      ...BASE,
      boxSelector: 'g.box',
    });

    // A highlight over the group would cover the whiskers and outliers too.
    // The overlay draws only a rect, so the other stops name nothing.
    expect(result.layers[1].selectors).toEqual([0, 1].map(index => ({
      lowerOutliers: [],
      min: '',
      iq: `#violin-svg [data-maidr-violin-box="${index}"] [data-maidr-box-part="iq"]`,
      q2: '',
      max: '',
      upperOutliers: [],
    })));
  });

  test('reads the curves alone when no overlay is named', () => {
    const result = bindD3Violin(buildViolinSvg(CURVES, SUMMARIES), BASE);

    expect(result.layers.map(layer => layer.type)).toEqual([TraceType.VIOLIN_KDE]);
  });

  test('does not invent a summary from the density curve', () => {
    // Quartiles can be computed off a KDE, and they would be the bandwidth's
    // rather than the data's. A violin whose overlay states none is read as
    // its curves alone.
    const noStats = SUMMARIES.map(summary => ({
      species: (summary as { species: string }).species,
    }));
    const result = bindD3Violin(buildViolinSvg(CURVES, noStats), {
      ...BASE,
      boxSelector: 'g.box',
    });

    expect(result.layers.map(layer => layer.type)).toEqual([TraceType.VIOLIN_KDE]);
  });

  test('declines the whole summary when only some categories state one', () => {
    // `ViolinBoxTrace` pairs its selectors with its points by index, so a
    // summary read for one category and not the other would put the second
    // box's highlight on the first category.
    const partial = [SUMMARIES[0], { species: 'virginica' }];
    const result = bindD3Violin(buildViolinSvg(CURVES, partial), {
      ...BASE,
      boxSelector: 'g.box',
    });

    expect(result.layers.map(layer => layer.type)).toEqual([TraceType.VIOLIN_KDE]);
  });

  test('reads bins bound to the path directly, with the category on them', () => {
    // `.data(groups.map(g => g.bins))` leaves the array itself on the path, so
    // the category name can only come from a bin.
    const result = bindD3Violin(buildViolinSvg(CURVES), {
      selector: 'path.violin',
      value: 'v',
      density: 'estimate',
      fill: 'species',
    });

    expect((result.layer.data as ViolinKdePoint[][])[0][0].x).toBe('setosa');
  });

  test('reads bins the datum wraps alongside its category', () => {
    const wrapped = CURVES.map(bins => ({
      species: (bins[0] as { species: string }).species,
      kde: bins,
    }));
    const result = bindD3Violin(buildViolinSvg(wrapped as unknown as unknown[][]), {
      selector: 'path.violin',
      kde: 'kde',
      fill: 'species',
      value: 'v',
      density: 'estimate',
    });

    const data = result.layer.data as ViolinKdePoint[][];
    expect(data).toHaveLength(2);
    expect(data[1][0]).toEqual({ x: 'virginica', y: 6, density: 0.2 });
  });

  test('throws when the selector matches no violin', () => {
    expect(() => bindD3Violin(buildViolinSvg(CURVES), { ...BASE, selector: 'path.missing' }))
      .toThrow(/No elements found/);
  });
});

describe('the parts a violin\'s box overlay draws', () => {
  /**
   * An overlay group per summary, holding what `draw` adds to it.
   * @param draw - Adds the group's children, given the document and the group
   * @returns The SVG
   */
  function overlaySvg(draw: (doc: Document, group: Element) => void): SVGElement {
    const svg = buildViolinSvg(CURVES, SUMMARIES);
    const doc = svg.ownerDocument;
    for (const group of Array.from(svg.querySelectorAll('g.box'))) {
      group.replaceChildren();
      draw(doc, group);
    }
    return svg;
  }

  /** A `<line>` from (x1, y1) to (x2, y2). */
  function line(doc: Document, x1: number, y1: number, x2: number, y2: number): Element {
    const element = doc.createElementNS(SVG_NS, 'line');
    element.setAttribute('x1', String(x1));
    element.setAttribute('y1', String(y1));
    element.setAttribute('x2', String(x2));
    element.setAttribute('y2', String(y2));
    return element;
  }

  it('names the median and the whiskers of a box beside its body', () => {
    // A violin box layer reads one `BoxSelector` per box. Measured in
    // Chromium before this change, a bare selector string per box outlined
    // nothing at any stop: the trace found no `min`, `iq`, `q2` or `max` on it.
    const svg = overlaySvg((doc, group) => {
      const body = doc.createElementNS(SVG_NS, 'rect');
      body.setAttribute('x', '10');
      body.setAttribute('y', '40');
      body.setAttribute('width', '20');
      body.setAttribute('height', '30');
      group.append(
        body,
        line(doc, 10, 55, 30, 55),
        line(doc, 20, 70, 20, 90),
        line(doc, 20, 40, 20, 20),
      );
    });
    const result = bindD3Violin(svg, { ...BASE, boxSelector: 'g.box' });
    const [first] = result.layers[1].selectors as BoxSelector[];
    const part = (selector: string): string | null =>
      svg.querySelector(selector.replace('#violin-svg ', ''))?.getAttribute('y1') ?? null;

    expect(first.iq).toBe('#violin-svg [data-maidr-violin-box="0"] [data-maidr-box-part="iq"]');
    expect(part(first.q2)).toBe('55');
    expect(part(first.min)).toBe('70');
    expect(part(first.max)).toBe('40');
  });

  it('names three quartile lines and no body as the 25%, the median and the 75%', () => {
    // seaborn's `inner="quart"` draws the quartiles as lines and no box. The
    // lowest value is the lowest line on the page, the largest y.
    const svg = overlaySvg((doc, group) => {
      group.append(line(doc, 10, 50, 30, 50), line(doc, 12, 70, 28, 70), line(doc, 12, 35, 28, 35));
    });
    const result = bindD3Violin(svg, { ...BASE, boxSelector: 'g.box' });
    const [first] = result.layers[1].selectors as BoxSelector[];
    const y = (selector: string | undefined): string | null =>
      selector ? svg.querySelector(selector.replace('#violin-svg ', ''))?.getAttribute('y1') ?? null : null;

    expect(first.iq).toBe('');
    expect([y(first.q1), y(first.q2), y(first.q3)]).toEqual(['70', '50', '35']);
  });

  it('reads quartile lines left to right on violins lying on their side', () => {
    const svg = overlaySvg((doc, group) => {
      group.append(line(doc, 50, 10, 50, 30), line(doc, 80, 12, 80, 28), line(doc, 30, 12, 30, 28));
    });
    const result = bindD3Violin(svg, { ...BASE, boxSelector: 'g.box', orientation: Orientation.HORIZONTAL });
    const [first] = result.layers[1].selectors as BoxSelector[];
    const x = (selector: string | undefined): string | null =>
      selector ? svg.querySelector(selector.replace('#violin-svg ', ''))?.getAttribute('x1') ?? null : null;

    expect([x(first.q1), x(first.q2), x(first.q3)]).toEqual(['30', '50', '80']);
  });

  it('names nothing in a group that is neither a box nor three quartile lines', () => {
    const svg = overlaySvg((doc, group) => {
      group.append(line(doc, 10, 50, 30, 50));
    });
    const result = bindD3Violin(svg, { ...BASE, boxSelector: 'g.box' });
    const [first] = result.layers[1].selectors as BoxSelector[];

    expect(first).toEqual({ lowerOutliers: [], min: '', iq: '', q2: '', max: '', upperOutliers: [] });
  });
});
