/**
 * @jest-environment jsdom
 */
import type { DirectedGraphPoint, MaidrLayer, TreemapPoint } from '@type/grammar';
import { createMaidrFromGraphviz } from '@adapters/graphviz/converter';
import { isGraphvizSvg, readGraphviz } from '@adapters/graphviz/read';
import { afterEach, describe, expect, test } from '@jest/globals';
import { TraceFactory } from '@model/factory';
import { TraceType } from '@type/grammar';
import * as drawn from './drawnFixtures';

/** Puts a drawing in the page. */
function mount(drawing: string): SVGSVGElement {
  document.body.innerHTML = drawing;
  return document.querySelector('svg')!;
}

/** The only layer a drawing becomes. */
function layerOf(drawing: string, options = {}): MaidrLayer {
  const layers = createMaidrFromGraphviz(mount(drawing), options).subplots[0][0].layers;
  expect(layers).toHaveLength(1);
  return layers[0];
}

/** What feeds each node of a directed graph, by the node's id. */
function inputsOf(drawing: string): Record<string, DirectedGraphPoint['inputs']> {
  const layer = layerOf(drawing);
  expect(layer.type).toBe(TraceType.DIRECTED_GRAPH);
  return Object.fromEntries((layer.data as DirectedGraphPoint[]).map(point => [point.id, point.inputs]));
}

/** Which way each edge's arrows point, by the node it is written from. */
function arrowsOf(drawing: string): Record<string, string | undefined> {
  return Object.fromEntries(readGraphviz(mount(drawing)).edges.map(edge => [edge.tail, edge.arrows]));
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('which way an edge is drawn', () => {
  test('is read from its arrows, whatever its title says', () => {
    const layer = layerOf(drawn.directions);

    expect(layer.data as DirectedGraphPoint[]).toEqual([
      // Written `above -> below`, drawn with its arrow at `above`.
      { id: 'above', inputs: ['below'], inputLabels: ['feeds'] },
      { id: 'below', inputs: ['peer'], inputEdges: ['drawn-1'] },
      // An arrow at each end, and then a line with none.
      { id: 'peer', inputs: ['below', 'last'], inputEdges: ['drawn-1', 'drawn-2'] },
      { id: 'last', inputs: ['peer'], inputEdges: ['drawn-2'] },
      { id: 'end', inputs: ['last'] },
    ]);
    expect(TraceFactory.create(layer)).toBeDefined();
  });

  test('is said by the arrowheads that point, and by no other shape', () => {
    const arrows = arrowsOf(drawn.shapes);
    const those = (value: string | undefined): string[] =>
      Object.keys(arrows).filter(shape => arrows[shape] === value).map(shape => shape.slice(0, -1)).sort();

    expect(those('forward')).toEqual(['empty', 'halfopen', 'lnormal', 'lvee', 'normal', 'open', 'rnormal', 'rvee', 'vee']);
    expect(those('none')).toEqual(['none']);
    expect(those(undefined)).toEqual(expect.arrayContaining(['crow', 'diamond', 'dot', 'box', 'tee', 'inv', 'curve']));
    expect(those('back')).toEqual([]);
  });

  test('is read off a thick line, and off one of several colours', () => {
    expect(arrowsOf(drawn.heavy)).toEqual({ a: 'forward', b: 'back' });
  });

  test('is read off two arrowheads longer than the line between them', () => {
    expect(arrowsOf(drawn.crowded)).toEqual({ a: 'both' });
  });

  test('is as written where nothing drawn says otherwise', () => {
    // No arrow anywhere: the layout runs the way the edges were written.
    expect(inputsOf(drawn.bare)).toEqual({ boss: undefined, ann: ['boss'], bo: ['boss'] });
    // Crow's feet say how many, not which way.
    expect(inputsOf(drawn.entities)).toEqual({ user: undefined, order: ['user'], item: ['order'] });
    // A tapered edge is a wedge, with no line to have ends.
    expect(inputsOf(drawn.tapered)).toEqual({ a: undefined, b: ['a'], c: ['b'] });
  });

  test('makes a directed graph of a `graph` drawn with arrows', () => {
    expect(inputsOf(drawn.drawnGraph)).toEqual({ a: undefined, b: ['a', 'c'], c: ['b'] });
  });
});

describe('an edge cut at a cluster', () => {
  test('is an edge of the whole cluster, declared once for each node it enters or leaves', () => {
    const edges = readGraphviz(mount(drawn.compound)).edges;
    expect(edges.filter(edge => edge.tailCluster ?? edge.headCluster).map(edge => [edge.tail, edge.tailCluster, edge.head, edge.headCluster])).toEqual([
      ['compile', 'cluster_build', 'pack', 'cluster_ship'],
      ['start', undefined, 'link', 'cluster_build'],
    ]);

    // Written `start -> link`, it enters where the cluster starts; written
    // `compile -> pack`, it leaves where the cluster ends.
    expect(inputsOf(drawn.compound)).toMatchObject({ compile: ['start'], link: ['compile'], pack: ['link'], done: ['send'] });
  });
});

describe('the text of a node with cells', () => {
  test('has a comma between the cells, and none between the lines of one', () => {
    const graph = readGraphviz(mount(drawn.tables));

    expect(graph.nodes.map(node => [node.name, node.label])).toEqual([
      ['users', 'users, id, int'],
      ['animal', 'Animal, name age, speak()'],
      ['note', 'two lines'],
    ]);
  });
});

describe('a network drawn in clusters', () => {
  test('says which cluster each node is in, in the reader\'s language', () => {
    expect(layerOf(drawn.clusteredNetwork)).toMatchObject({
      type: TraceType.NETWORK,
      nodes: [
        { name: 'ana', attributes: { Cluster: 'Red team' } },
        { name: 'ben', attributes: { Cluster: 'Red team' } },
        { name: 'dee' },
        { name: 'cy', attributes: { Cluster: 'Blue team' } },
      ],
    });
    expect(layerOf(drawn.clusteredNetwork, { language: 'ko' }).nodes?.[0].attributes).toEqual({ 클러스터: 'Red team' });
  });
});

describe('telling a Graphviz drawing', () => {
  test('does not need the graph group to keep its number', () => {
    expect(mount(drawn.identified).querySelector('#release')?.getAttribute('class')).toBe('graph');
    expect(inputsOf(drawn.identified)).toEqual({ build: undefined, ship: ['build'] });
  });

  test('reads what each layer of a layered graph shows, once', () => {
    expect(inputsOf(drawn.layered)).toEqual({ a: undefined, b: ['a'], c: ['b'] });
    expect(document.querySelectorAll('g.layer > g.graph')).toHaveLength(2);
  });

  test('leaves alone an SVG that only names its groups the same', () => {
    expect(isGraphvizSvg(mount('<svg><g class="graph" transform="translate(4,4)"><g class="node"><title>a</title></g></g></svg>'))).toBe(false);
  });
});

describe('a patchwork drawing', () => {
  test('is a treemap without being told', () => {
    const layer = layerOf(drawn.tiles);

    expect(layer.type).toBe(TraceType.TREEMAP);
    expect(layer.data as TreemapPoint[]).toEqual([{ x: 'a', y: 3 }, { x: 'b', y: 2 }, { x: 'c', y: 5.5 }]);
  });

  test('is not taken from boxes packed with a gap between them', () => {
    expect(layerOf(drawn.packed).type).toBe(TraceType.DIRECTED_GRAPH);
  });
});
