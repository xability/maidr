/**
 * A `dot` mark coloured by a category is one scatter whose points each carry
 * their group, and a dot sized by an `r` channel carries what it was sized
 * for as its z.
 *
 * Both are looked up in the scale Plot drew them through, as a position is:
 * the group is the name the ordinal colour scale pairs the dot's colour with,
 * and the measurement is the radius run back through the `r` scale. The
 * fixtures are Plot 0.6.17's own markup, in which a bubble chart's dots are
 * drawn largest first and so are not in the data's order.
 */

import type { ObservablePlotElement, PlotScale } from '@adapters/observable/types';
import type { MaidrLayer, ScatterPoint } from '@type/grammar';
import { observablePlotToMaidr } from '@adapters/observable/converters';
import { describe, expect, it } from '@jest/globals';
import { TraceType } from '@type/grammar';
import { mountFixture } from './helpers';

/** The birds the two fixtures draw, in the order the bubble chart draws them. */
const DRAWN = [
  { x: 33, y: 64, z: 330, zGroup: 'Crow' },
  { x: 31, y: 60, z: 310, zGroup: 'Crow' },
  { x: 23, y: 38, z: 95, zGroup: 'Jay' },
  { x: 14, y: 23, z: 21, zGroup: 'Wren' },
  { x: 12, y: 20, z: 18, zGroup: 'Wren' },
];

/**
 * Converts a mounted fixture, after changing its scales or its markup.
 *
 * @param key    - The fixture.
 * @param change - What to change before the chart is read.
 * @param change.scale - A scale's replacement, given the one Plot made.
 * @param change.dom   - A change to the drawn chart.
 * @param axes   - The caller's axis labels.
 * @param axes.z - What the z axis is called.
 * @returns The chart's one layer and its `<svg>`.
 */
function layerOf(
  key: Parameters<typeof mountFixture>[0],
  change: { scale?: (name: string, scale: PlotScale) => PlotScale | undefined; dom?: (svg: Element) => void } = {},
  axes?: { z?: string },
): { layer: MaidrLayer; svg: Element } {
  const { element, svg } = mountFixture(key);
  const plot = element as ObservablePlotElement;
  const original = plot.scale;
  if (change.scale && original) {
    // Redefined, as the harness defines it: the property is not writable.
    Object.defineProperty(plot, 'scale', {
      configurable: true,
      value: (name: string) => {
        const scale = original(name);
        return scale && change.scale ? change.scale(name, scale) : scale;
      },
    });
  }
  change.dom?.(svg);
  const maidr = observablePlotToMaidr(element, axes ? { axes } : {});
  const layers = maidr?.subplots.flat().flatMap(subplot => subplot.layers) ?? [];
  expect(layers).toHaveLength(1);
  return { layer: layers[0], svg };
}

/** A layer's points. */
function pointsOf(layer: MaidrLayer): ScatterPoint[] {
  return layer.data as ScatterPoint[];
}

describe('an Observable Plot dot mark coloured by a category', () => {
  it('is one scatter whose points each carry the group their colour stands for', () => {
    const { layer } = layerOf('filledDotGroups');

    // Before 5.2: x and y only, no species ever said.
    expect(layer.type).toBe(TraceType.SCATTER);
    expect(layer.data).toEqual([
      { x: 12, y: 20, zGroup: 'Wren' },
      { x: 31, y: 60, zGroup: 'Crow' },
      { x: 14, y: 23, zGroup: 'Wren' },
      { x: 23, y: 38, zGroup: 'Jay' },
      { x: 33, y: 64, zGroup: 'Crow' },
    ]);
    // In the order of the colour scale's domain, which is the legend's.
    expect(layer.scatterGroups).toEqual({ levels: ['Crow', 'Jay', 'Wren'] });
    // No dot is sized by a channel, so nothing is z.
    expect(layer.axes?.z).toBeUndefined();
  });

  it('reads a group off a stroke as off a fill', () => {
    const { layer } = layerOf('groupedBubble');

    expect(pointsOf(layer).map(point => point.zGroup)).toEqual(DRAWN.map(point => point.zGroup));
  });

  it('lists the points in the order its one selector names their dots', () => {
    const { layer, svg } = layerOf('groupedBubble');

    const dots = Array.from(svg.ownerDocument.querySelectorAll(layer.selectors as string));
    const colours: Record<string, string> = { '#4269d0': 'Crow', '#efb118': 'Jay', '#ff725c': 'Wren' };
    expect(dots).toHaveLength(5);
    expect(dots.map(dot => colours[dot.getAttribute('stroke') ?? ''])).toEqual(pointsOf(layer).map(point => point.zGroup));
  });

  it('titles the groups by the colour scale\'s label, where Plot gives one', () => {
    const { layer } = layerOf('filledDotGroups', {
      scale: (name, scale) => (name === 'color' ? { ...scale, label: 'Species' } : scale),
    });

    expect(layer.scatterGroups).toEqual({ label: 'Species', levels: ['Crow', 'Jay', 'Wren'] });
  });

  it('lists no group of the legend that none of its dots is in', () => {
    const { layer } = layerOf('filledDotGroups', {
      dom: svg => svg.querySelector('circle[fill="#efb118"]')?.remove(),
    });

    expect(layer.scatterGroups?.levels).toEqual(['Crow', 'Wren']);
    expect(pointsOf(layer)).toHaveLength(4);
  });

  it('leaves a dot whose colour the scale does not hold without a group', () => {
    const { layer } = layerOf('filledDotGroups', {
      dom: svg => svg.querySelector('circle[fill="#efb118"]')?.setAttribute('fill', '#000000'),
    });

    expect(pointsOf(layer).map(point => point.zGroup)).toEqual(['Wren', 'Crow', 'Wren', undefined, 'Crow']);
  });
});

describe('an Observable Plot dot mark left without groups', () => {
  /** A plain scatter: x and y on every point and nothing else. */
  function expectPlain(layer: MaidrLayer): void {
    expect(layer.scatterGroups).toBeUndefined();
    expect(pointsOf(layer).every(point => point.zGroup === undefined)).toBe(true);
    expect(pointsOf(layer).map(point => [point.x, point.y])).toEqual([[12, 20], [31, 60], [14, 23], [23, 38], [33, 64]]);
  }

  it('dots of a single category are the whole cloud', () => {
    const { layer } = layerOf('filledDotGroups', {
      dom: svg => svg.querySelectorAll('circle').forEach(dot => dot.setAttribute('fill', '#4269d0')),
    });

    expectPlain(layer);
  });

  it('a colour set on the whole mark styles the dots', () => {
    const { layer } = layerOf('filledDotGroups', {
      dom: (svg) => {
        // As `fill: '#4269d0'` is written: on the group, not on each dot.
        svg.querySelectorAll('circle').forEach(dot => dot.removeAttribute('fill'));
        svg.querySelector('g[aria-label="dot"]')?.setAttribute('fill', '#4269d0');
      },
    });

    expectPlain(layer);
  });

  it('a scale that draws two categories in one colour has no one answer', () => {
    const { layer } = layerOf('filledDotGroups', {
      scale: (name, scale) => (name === 'color'
        ? { ...scale, apply: (value: unknown) => (value === 'Jay' ? '#4269d0' : scale.apply?.(value)) }
        : scale),
    });

    expectPlain(layer);
  });

  it('a continuous colour scale shades the dots, and is not read', () => {
    const { layer } = layerOf('filledDotGroups', {
      scale: (name, scale) => (name === 'color'
        ? { type: 'linear', domain: [18, 330], range: [0, 1], apply: scale.apply, invert: () => 100 }
        : scale),
    });

    expectPlain(layer);
    expect(pointsOf(layer).every(point => point.z === undefined)).toBe(true);
  });
});

describe('an Observable Plot dot mark sized by an r channel', () => {
  it('gives each point what its radius was drawn for, exactly, with its group', () => {
    const { layer } = layerOf('groupedBubble');

    // The weights, not the radii 11.89 to 2.78 they are drawn with.
    expect(layer.data).toEqual(DRAWN);
    expect(layer.scatterGroups).toEqual({ levels: ['Crow', 'Jay', 'Wren'] });
  });

  it('names the z axis by the caller\'s label, or else by the r scale\'s', () => {
    const labelled = { scale: (name: string, scale: PlotScale): PlotScale => (name === 'r' ? { ...scale, label: 'Weight (g)' } : scale) };

    expect(layerOf('groupedBubble').layer.axes?.z).toBeUndefined();
    expect(layerOf('groupedBubble', labelled).layer.axes?.z).toEqual({ label: 'Weight (g)' });
    expect(layerOf('groupedBubble', labelled, { z: 'Body mass' }).layer.axes?.z).toEqual({ label: 'Body mass' });
  });

  it('reads no z where the radius is set on the whole mark, which has no r scale', () => {
    const { layer } = layerOf('filledDotGroups');

    expect(pointsOf(layer).every(point => point.z === undefined)).toBe(true);
  });

  it('reads no z from a symbol that is not a circle', () => {
    const maidr = observablePlotToMaidr(mountFixture('diamondBubble').element);

    const points = maidr?.subplots[0][0].layers[0].data as ScatterPoint[];
    expect(points.length).toBeGreaterThan(0);
    expect(points.every(point => point.z === undefined && point.zGroup === undefined)).toBe(true);
  });
});

describe('an Observable Plot dot mark on a logarithmic scale', () => {
  it('declares the axis logarithmic', () => {
    const { layer } = layerOf('filledDotGroups', {
      scale: (name, scale) => (name === 'x' ? { ...scale, type: 'log' } : scale),
    });

    expect(layer.axes?.x?.scale).toBe('log');
    expect(layer.axes?.y?.scale).toBeUndefined();
  });
});
