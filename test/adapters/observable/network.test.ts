/**
 * Marks that join points: links and arrows between them, and the marks Plot
 * computes from which points are neighbours.
 */

import type { DirectedGraphPoint, LinePoint, MaidrLayer, NetworkPoint, ScatterPoint } from '@type/grammar';
import { observablePlotToMaidr } from '@adapters/observable/converters';
import { describe, expect, it } from '@jest/globals';
import { TraceType } from '@type/grammar';
import { mountFixture } from './helpers';

function read(key: Parameters<typeof mountFixture>[0]): { document: Document; layers: MaidrLayer[] } {
  const { document, element } = mountFixture(key);
  return { document, layers: observablePlotToMaidr(element)?.subplots[0][0].layers ?? [] };
}

describe('links that meet', () => {
  it('are read as a network of what is drawn where they meet', () => {
    const { layers } = read('networkLinks');

    expect(layers.map(layer => layer.type)).toEqual([TraceType.NETWORK, TraceType.SCATTER]);
    expect(layers[0].axes?.z).toEqual({ label: 'Line width' });
    expect(layers[0].data as NetworkPoint[]).toEqual([
      { source: 'Ann', target: 'Bob', weight: 3 },
      { source: 'Bob', target: 'Cat', weight: 1 },
      { source: 'Bob', target: 'Dan', weight: 5 },
      { source: 'Ann', target: 'Cat', weight: 2 },
    ]);
  });

  it('keep a node nothing is linked to, and point at each node and link', () => {
    const { document, layers: [network, dots] } = read('networkLinks');

    expect(network.nodes?.map(({ name }) => name)).toEqual(['Ann', 'Bob', 'Cat', 'Dan', 'Eve']);
    for (const { selector } of network.nodes ?? [])
      expect(document.querySelector(selector ?? '')?.tagName).toBe('circle');
    expect(document.querySelectorAll(network.selectors as string)).toHaveLength(4);
    // The dots are a layer of their own as well.
    expect(document.querySelectorAll(dots.selectors as string)).toHaveLength(5);
  });
});

describe('arrows that meet', () => {
  it('are read as a directed graph, from the dot each stops short of', () => {
    const [graph] = read('networkArrows').layers;

    expect(graph.type).toBe(TraceType.DIRECTED_GRAPH);
    expect(graph.data as DirectedGraphPoint[]).toEqual([
      { id: 'Ann' },
      { id: 'Bob', inputs: ['Ann'] },
      { id: 'Cat', inputs: ['Bob', 'Ann'] },
      { id: 'Dan', inputs: ['Bob'] },
      { id: 'Eve' },
    ]);
  });

  it('name a node by its position, and mark it, where nothing is drawn', () => {
    const { document, layers: [graph] } = read('bareArrows');

    expect((graph.data as DirectedGraphPoint[]).map(({ id }) => id)).toEqual(['(1, 1)', '(4, 2)', '(3, 5)', '(6, 4)']);
    const nodes = (graph.selectors as string[]).map(selector => document.querySelector(selector));
    expect(nodes.map(node => node?.getAttribute('cy'))).toEqual(['170', '132.5', '20', '57.5']);
  });

  it('do not gather marks when the chart is read again', () => {
    const { element, svg } = mountFixture('bareArrows');
    observablePlotToMaidr(element);
    observablePlotToMaidr(element);

    expect(svg.querySelectorAll('circle')).toHaveLength(4);
  });
});

describe('a voronoi mark', () => {
  it('is read as the points its cells were drawn around', () => {
    const [cells] = read('voronoiCells').layers;

    expect(cells.type).toBe(TraceType.SCATTER);
    const points = cells.data as ScatterPoint[];
    expect(points).toHaveLength(9);
    for (const [index, point] of points.entries()) {
      expect(point.x).toBeCloseTo((index * 37) % 50 + index * 0.3, 3);
      expect(point.y).toBeCloseTo((index * 23) % 30 + index * 0.2, 3);
      expect(point).toMatchObject({ z: index * 2, label: `S${index}` });
    }
  });

  it('is left alone when its borders leave the points open', () => {
    expect(read('voronoiPair').layers).toEqual([]);
  });
});

describe('a delaunay mesh', () => {
  it('is read as a network of its corners', () => {
    const { document, layers: [mesh] } = read('delaunayMesh');

    expect(mesh.type).toBe(TraceType.NETWORK);
    // Planar: at most three links a node, less six.
    const links = mesh.data as NetworkPoint[];
    expect(links.length).toBeLessThanOrEqual(9);
    expect(mesh.nodes?.map(({ name }) => name).sort())
      .toEqual(['(0, 0)', '(11.9, 9.6)', '(24.6, 16.4)', '(37.3, 23.2)', '(49.2, 2.8)']);
    expect(mesh.selectors).toBeUndefined();
    expect(document.querySelectorAll(mesh.contextSelectors as string)).toHaveLength(1);
  });
});

describe('a hull', () => {
  it('is read as a line from one outermost point to the next', () => {
    const [hull] = read('hullOutline').layers;

    expect(hull).toMatchObject({ type: TraceType.LINE, name: 'Outline of the points' });
    const [outline] = hull.data as LinePoint[][];
    expect(outline).toContainEqual({ x: 0, y: 0 });
    expect(outline).toContainEqual({ x: 49.2, y: 2.8 });
  });
});
