/**
 * @jest-environment jsdom
 */

/**
 * A hidden copy is taken when the reader enters the chart. A chart still
 * animating its marks in then moves them on, and the copy has to be brought
 * to where the mark is now -- unless its trace reshaped it on purpose (#1809).
 */

import { afterEach, describe, expect, it } from '@jest/globals';
import { markOfCopy, refreshCopy } from '@util/copyGeometry';
import { Svg } from '@util/svg';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

function chart(markup: string): SVGSVGElement {
  document.body.innerHTML = `<svg xmlns="${SVG_NAMESPACE}">${markup}</svg>`;
  return document.querySelector('svg') as SVGSVGElement;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('refreshCopy', () => {
  it('brings a copy to where its mark has moved', () => {
    const svg = chart('<path class="slice" d="M 0 0 L 1 1" transform="translate(5,5)"/>');
    const mark = svg.querySelector('.slice') as SVGPathElement;
    const copy = Svg.cloneHidden(mark);

    mark.setAttribute('d', 'M 0 0 L 90 40');
    mark.removeAttribute('transform');

    expect(refreshCopy(copy)).toBe(true);
    expect(copy.getAttribute('d')).toBe('M 0 0 L 90 40');
    expect(copy.hasAttribute('transform')).toBe(false);
    expect(copy.getAttribute('visibility')).toBe('hidden');
    // Once brought there, a mark that stays put changes nothing more.
    expect(refreshCopy(copy)).toBe(false);
  });

  it('follows the parts of a mark made of several shapes', () => {
    const svg = chart('<g class="box"><rect x="1" y="1" width="2" height="2"/><path d="M 0 0"/></g>');
    const mark = svg.querySelector('.box') as SVGGElement;
    const [copy] = Svg.selectAllElements<SVGGElement>('.box');

    mark.querySelector('rect')?.setAttribute('height', '30');

    expect(refreshCopy(copy)).toBe(true);
    expect(copy.querySelector('rect')?.getAttribute('height')).toBe('30');
  });

  it('leaves a copy its trace has reshaped as the trace made it', () => {
    const svg = chart('<rect class="bar" x="0" y="0" width="10" height="40"/>');
    const mark = svg.querySelector('.bar') as SVGRectElement;
    const copy = Svg.cloneHidden(mark);
    copy.setAttribute('height', '2');

    mark.setAttribute('height', '80');

    expect(refreshCopy(copy)).toBe(false);
    expect(copy.getAttribute('height')).toBe('2');
  });

  it('leaves a copy whose mark the chart has removed or rebuilt', () => {
    const svg = chart('<g class="a"><rect width="1"/></g><g class="b"><rect width="1"/></g>');
    const removed = Svg.cloneHidden(svg.querySelector('.a') as SVGGElement);
    const rebuilt = Svg.cloneHidden(svg.querySelector('.b') as SVGGElement);

    svg.querySelector('.a')?.remove();
    const b = svg.querySelector('.b') as SVGGElement;
    b.innerHTML = '<circle r="4"/>';

    expect(markOfCopy(removed)).toBeNull();
    expect(refreshCopy(removed)).toBe(false);
    expect(refreshCopy(rebuilt)).toBe(false);
    expect(rebuilt.querySelector('rect')?.getAttribute('width')).toBe('1');
  });

  it('knows nothing of an element that is no hidden copy', () => {
    const svg = chart('<rect class="bar" width="1"/>');
    const mark = svg.querySelector('.bar') as SVGRectElement;

    expect(markOfCopy(mark)).toBeNull();
    expect(refreshCopy(mark)).toBe(false);
    expect(Svg.selectAllElements('.bar', false)[0]).toBe(mark);
    expect(markOfCopy(Svg.selectElement('.bar') as SVGElement)).toBe(mark);
  });
});
