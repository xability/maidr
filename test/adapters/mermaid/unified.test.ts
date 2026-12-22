/**
 * @jest-environment jsdom
 */

import type { DirectedGraphTrace } from '@model/directedGraph';
import type { DirectedGraphPoint } from '@type/grammar';
import { describe, expect, it } from '@jest/globals';
import { TraceFactory } from '@model/factory';
import { TraceType } from '@type/grammar';
import { convert, drawn, layersOf, matched, mermaidShapeNames } from './helpers';

/**
 * The diagrams Mermaid lays out as one graph (`diagrams/unified.ts`): flowcharts, agent flows, class, entity-relationship, state and requirement diagrams.
 *
 * Stand-in databases shaped as Mermaid 12's; see `./helpers`.
 */

describe('a flowchart', () => {
  /** A decision inside a subgraph, an edge out of the subgraph, a note-less chart. */
  const db = {
    getData: () => ({
      nodes: [
        { id: 'one', label: 'Group One', isGroup: true },
        { id: 'A', label: 'Start', domId: 'flowchart-A-0', shape: 'squareRect', isGroup: false },
        { id: 'B', label: 'Is it?', domId: 'flowchart-B-1', shape: 'diamond', isGroup: false, parentId: 'one' },
        { id: 'C', label: 'OK', domId: 'flowchart-C-2', isGroup: false, parentId: 'one' },
        { id: 'F', label: 'Done', domId: 'flowchart-F-3', isGroup: false },
      ],
      edges: [
        { start: 'A', end: 'B', label: '' },
        { start: 'B', end: 'C', label: 'Yes' },
        { start: 'B', end: 'A', label: 'No' },
        { start: 'one', end: 'F', label: '' },
      ],
    }),
  };
  // The drawing's counters ran on from a different parse, as they do.
  const markup = ['A-7', 'B-8', 'C-9', 'F-10']
    .map(id => `<g class="node" id="f-flowchart-${id}"></g>`)
    .join('');

  it('becomes a directed graph with the subgraph as a scope', () => {
    const layer = layersOf(convert('flowchart-v2', db, drawn('f', markup)))[0];
    const data = layer.data as DirectedGraphPoint[];
    expect(layer.type).toBe(TraceType.DIRECTED_GRAPH);
    expect(data.map(point => point.id)).toEqual(['A', 'B', 'C', 'F']);
    expect(data[1]).toMatchObject({ label: 'Is it?', path: ['Group One'], attributes: { Shape: 'decision' } });
  });

  it('labels each edge, and leaves a subgraph from the step it ends on', () => {
    const data = layersOf(convert('flowchart-v2', db, drawn('f', markup)))[0].data as DirectedGraphPoint[];
    expect(data[2]).toMatchObject({ inputs: ['B'], inputLabels: ['Yes'] });
    expect(data[0]).toMatchObject({ inputs: ['B'], inputLabels: ['No'] });
    expect(data[3].inputs).toEqual(['C']);
  });

  it('pairs each node with its drawing although the counters moved', () => {
    const layer = layersOf(convert('flowchart-v2', db, drawn('f', markup)))[0];
    expect(matched(layer)).toBe(4);
  });

  it('withdraws the highlight rather than pair a node with the wrong box', () => {
    const layer = layersOf(convert('flowchart-v2', db, drawn('f', markup.replace(/<g[^>]*C-9[^>]*><\/g>/, ''))))[0];
    expect(layer.selectors).toBeUndefined();
  });

  /**
   * A flowchart of one step per shape, in the order given.
   *
   * @param shapes - The shapes, by any name Mermaid takes
   * @returns Each step's announced shape, or undefined for none
   */
  function shapesOf(shapes: string[]): unknown[] {
    const figure = convert('flowchart-v2', {
      getData: () => ({ nodes: shapes.map((shape, at) => ({ id: `n${at}`, label: `Step ${at}`, shape })), edges: [] }),
    });
    return (layersOf(figure)[0].data as DirectedGraphPoint[]).map(point => point.attributes?.Shape);
  }

  it('names each shape for what it stands for, under whichever of its names the chart used', () => {
    const shapes = shapesOf(['trapezoid', 'priority', 'inv_trapezoid', 'manual', 'lean_right', 'lean-l', 'odd', 'notch-rect', 'docs', 'h-cyl', 'f-circ', 'sm-circ', 'bolt']);

    expect(shapes).toEqual([
      'priority action',
      'priority action',
      'manual operation',
      'manual operation',
      'input or output',
      'output or input',
      'asymmetric',
      'card',
      'multiple documents',
      'direct access storage',
      'junction',
      'start',
      'communication link',
    ]);
  });

  it('names a shape the same under each of the names Mermaid takes for it', () => {
    // A state's start and end are named in words of their own, so their
    // shape is not announced; a fork and a join keep the word the author
    // chose, though Mermaid draws the two as one bar.
    const ownWords = new Set(['stateStart', 'stateEnd', 'join', 'forkJoin']);
    const shapes = mermaidShapeNames();

    const disagreeing = shapes
      .map(names => names.filter(name => !ownWords.has(name)))
      .map(names => ({ names, words: shapesOf(names) }))
      .filter(({ words }) => new Set(words).size > 1);

    expect(shapes.length).toBeGreaterThan(40);
    expect(disagreeing).toEqual([]);
  });

  it('announces no shape for a plain step, under any of the plain shape\'s names', () => {
    expect(shapesOf(['rect', 'proc', 'process', 'rectangle', 'squareRect', 'rounded', 'event', 'roundedRect']))
      .toEqual(Array.from({ length: 8 }, () => undefined));
  });

  it('spells out a shape it has no word for', () => {
    expect(shapesOf(['tiltedHexagon', 'wavy_box', 'constructor'])).toEqual(['tilted hexagon', 'wavy box', 'constructor']);
  });

  it('leaves a subgraph that ends in a loop from the loop, not the step it starts on', () => {
    const figure = convert('flowchart-v2', {
      getData: () => ({
        nodes: [
          { id: 'sub', label: 'Retry', isGroup: true },
          { id: 's', label: 'Send', parentId: 'sub' },
          { id: 't', label: 'Wait', parentId: 'sub' },
          { id: 'w', label: 'Check', parentId: 'sub' },
          { id: 'done', label: 'Done' },
        ],
        edges: [
          { start: 's', end: 't' },
          { start: 't', end: 'w' },
          { start: 'w', end: 't' },
          { start: 'sub', end: 'done' },
        ],
      }),
    });

    const done = (layersOf(figure)[0].data as DirectedGraphPoint[])[3];

    expect(done.inputs).toEqual(['t', 'w']);
  });
});

describe('a flowchart as it is drawn', () => {
  /**
   * The nodes a flowchart of these edges and labels is read as.
   *
   * @param edges - The edges
   * @param nodes - The nodes, two plain ones by default
   * @returns The points
   */
  const read = (edges: object[], nodes: object[] = [{ id: 'A', label: 'A' }, { id: 'B', label: 'B' }]): DirectedGraphPoint[] =>
    layersOf(convert('flowchart-v2', { getData: () => ({ nodes, edges }) }))[0].data as DirectedGraphPoint[];

  it('has no edge for a link that only places its boxes', () => {
    const [, b] = read([{ start: 'A', end: 'B', thickness: 'invisible', pattern: 'invisible', arrowTypeStart: 'none', arrowTypeEnd: 'none' }]);
    expect(b.inputs).toBeUndefined();
  });

  it('reads an arrow with a head at each end both ways, as the one line it is', () => {
    const [a, b] = read([{ start: 'A', end: 'B', label: 'sync', arrowTypeStart: 'arrow_point', arrowTypeEnd: 'arrow_point' }]);
    expect(a).toMatchObject({ inputs: ['B'], inputLabels: ['sync'] });
    expect(b).toMatchObject({ inputs: ['A'], inputLabels: ['sync'] });
    expect(a.inputEdges).toEqual(b.inputEdges);
    expect(read([{ start: 'A', end: 'B', arrowTypeStart: 'none', arrowTypeEnd: 'arrow_point' }])[0].inputs).toBeUndefined();
  });

  it('reads a label as Markdown only where Mermaid draws it so', () => {
    const labels = read([], [
      { id: 'a', label: '**x**\\ny', labelType: 'string' },
      { id: 'b', label: '**x**', labelType: 'markdown' },
      // Mermaid 11 says nothing, and draws every label as Markdown.
      { id: 'c', label: '**y**' },
    ]).map(point => point.label);
    expect(labels).toEqual(['**x** y', 'x', 'y']);
  });
});

describe('an agent flow', () => {
  /** A flow holding a step of each kind, and a connector outside it. */
  const data = {
    nodes: [
      { id: 'reviewer', label: 'Review Agent', isGroup: true },
      { id: 'gh', label: 'GitHub', shape: 'roundedRect' },
      { id: 'analyse', label: 'Analyse diff', shape: 'roundedRect', parentId: 'reviewer' },
      { id: 'lint', label: 'run_linter', shape: 'subroutine', parentId: 'reviewer' },
      { id: 'approve', label: 'Approve', shape: 'hexagon', parentId: 'reviewer' },
      { id: 'spec', label: 'Style guide', shape: 'lin-doc', parentId: 'reviewer' },
    ],
    edges: [
      { start: 'analyse', end: 'lint' },
      { start: 'lint', end: 'approve' },
    ],
  };
  const model = {
    vertices: [
      { id: 'analyse', shape: 'roundedRect', vertexKind: 'task' },
      { id: 'lint', shape: 'subroutine', vertexKind: 'tool' },
      { id: 'approve', shape: 'hexagon', vertexKind: 'action' },
      { id: 'spec', shape: 'lin-doc', vertexKind: 'refdoc' },
    ],
    connectors: [{ id: 'gh', title: 'GitHub' }],
  };

  it('reads each step by the kind its author gave it, not the shape drawn for it', () => {
    const figure = convert('agentflow', { getData: () => data, getSemanticModel: () => model });

    const points = layersOf(figure)[0].data as DirectedGraphPoint[];

    expect(points.map(point => point.attributes)).toEqual([
      { Kind: 'connector' },
      { Kind: 'task' },
      { Kind: 'tool' },
      { Kind: 'action' },
      { Kind: 'reference document' },
    ]);
  });

  it('reads the shapes as a flowchart\'s when Mermaid gives no kinds', () => {
    const points = layersOf(convert('agentflow', { getData: () => data }))[0].data as DirectedGraphPoint[];

    expect(points[2].attributes).toEqual({ Shape: 'subprocess' });
  });

  it('leaves a swimlane\'s shapes as they are', () => {
    const points = layersOf(convert('swimlane', { getData: () => data, getSemanticModel: () => model }))[0].data as DirectedGraphPoint[];

    expect(points[2].attributes).toEqual({ Shape: 'subprocess' });
  });
});

describe('a class diagram', () => {
  it('announces members and points inheritance at the parent', () => {
    const figure = convert('classDiagram', {
      getData: () => ({
        nodes: [
          { id: 'Animal', label: 'Animal', domId: 'classId-Animal-0' },
          { id: 'Duck', label: 'Duck', domId: 'classId-Duck-1' },
          { id: 'note1', label: 'can fly', shape: 'note' },
        ],
        edges: [
          { start: 'note1', end: 'Duck' },
          { start: 'Animal', end: 'Duck', arrowTypeStart: 'extension', arrowTypeEnd: 'none', pattern: 'solid' },
        ],
      }),
      getClasses: () => new Map([
        ['Animal', { id: 'Animal', members: [{ text: '\\+int age', visibility: '+' }], methods: [{ text: '-mate()', visibility: '-', classifier: '$' }], annotations: ['interface'] }],
        ['Duck', { id: 'Duck', members: [], methods: [] }],
      ]),
      getRelations: () => [{ id1: 'Animal', id2: 'Duck', relationTitle1: 'none', relationTitle2: '1..*' }],
    });
    const data = layersOf(figure)[0].data as DirectedGraphPoint[];
    expect(data.map(point => point.id)).toEqual(['Animal', 'Duck']);
    expect(data[0].attributes).toEqual({
      Annotation: 'interface',
      Attributes: 'public int age',
      Methods: 'private mate(), static',
    });
    expect(data[0]).toMatchObject({ inputs: ['Duck'], inputLabels: ['inherits from, cardinality 1..* Duck'] });
    expect(data[1].attributes).toEqual({ Note: 'can fly' });
  });

  it('runs a composition or aggregation from the whole its diamond marks, cardinalities in the order read', () => {
    // `Car "1" *-- "4" Wheel : has`, `Duck "*" --o "1" Pond`, `Animal "1" <|-- "many" Duck` and `Car *--> Engine`.
    const figure = convert('classDiagram', {
      getData: () => ({
        nodes: [{ id: 'Car' }, { id: 'Wheel' }, { id: 'Duck' }, { id: 'Pond' }, { id: 'Animal' }, { id: 'Engine' }],
        edges: [
          { start: 'Car', end: 'Wheel', label: 'has', arrowTypeStart: 'composition', arrowTypeEnd: 'none', pattern: 'solid' },
          { start: 'Duck', end: 'Pond', arrowTypeStart: 'none', arrowTypeEnd: 'aggregation', pattern: 'solid' },
          { start: 'Animal', end: 'Duck', arrowTypeStart: 'extension', arrowTypeEnd: 'none', pattern: 'solid' },
          { start: 'Car', end: 'Engine', arrowTypeStart: 'composition', arrowTypeEnd: 'dependency', pattern: 'solid' },
        ],
      }),
      getClasses: () => new Map(),
      getRelations: () => [
        { id1: 'Car', id2: 'Wheel', relationTitle1: '1', relationTitle2: '4' },
        { id1: 'Duck', id2: 'Pond', relationTitle1: '*', relationTitle2: '1' },
        { id1: 'Animal', id2: 'Duck', relationTitle1: '1', relationTitle2: 'many' },
        { id1: 'Car', id2: 'Engine', relationTitle1: 'none', relationTitle2: 'none' },
      ],
    });

    const [car, wheel, duck, pond, animal, engine] = layersOf(figure)[0].data as DirectedGraphPoint[];

    expect(wheel).toMatchObject({ inputs: ['Car'], inputLabels: ['has, composed of, cardinality 1 Car to 4 Wheel'] });
    expect(duck).toMatchObject({ inputs: ['Pond'], inputLabels: ['aggregates, cardinality 1 Pond to * Duck'] });
    expect(car.inputs).toBeUndefined();
    expect(pond.inputs).toBeUndefined();
    expect(animal).toMatchObject({ inputs: ['Duck'], inputLabels: ['inherits from, cardinality many Duck to 1 Animal'] });
    expect(engine).toMatchObject({ inputs: ['Car'], inputLabels: ['composed of, associated with'] });
  });

  it('names each cardinality with its class, however the relation was written', () => {
    // `Shape "1" <|-- "many" Circle`, `Circle2 "many" --|> "1" Shape2` and `Box~T~ "0..1" <|-- Item`.
    const figure = convert('classDiagram', {
      getData: () => ({
        nodes: [{ id: 'Shape' }, { id: 'Circle' }, { id: 'Circle2' }, { id: 'Shape2' }, { id: 'Box', label: 'Box' }, { id: 'Item' }],
        edges: [
          { start: 'Shape', end: 'Circle', arrowTypeStart: 'extension', arrowTypeEnd: 'none', pattern: 'solid' },
          { start: 'Circle2', end: 'Shape2', arrowTypeStart: 'none', arrowTypeEnd: 'extension', pattern: 'solid' },
          { start: 'Box', end: 'Item', arrowTypeStart: 'extension', arrowTypeEnd: 'none', pattern: 'solid' },
        ],
      }),
      getClasses: () => new Map([['Box', { id: 'Box', type: 'T', members: [], methods: [] }]]),
      getRelations: () => [
        { id1: 'Shape', id2: 'Circle', relationTitle1: '1', relationTitle2: 'many' },
        { id1: 'Circle2', id2: 'Shape2', relationTitle1: 'many', relationTitle2: '1' },
        { id1: 'Box', id2: 'Item', relationTitle1: '0..1', relationTitle2: 'none' },
      ],
    });

    const [shape, , , shape2, box] = layersOf(figure)[0].data as DirectedGraphPoint[];

    expect(shape.inputLabels).toEqual(['inherits from, cardinality many Circle to 1 Shape']);
    expect(shape2.inputLabels).toEqual(['inherits from, cardinality many Circle2 to 1 Shape2']);
    expect(box.inputLabels).toEqual(['inherits from, cardinality 0..1 Box<T>']);
  });

  it('tells an association from a dependency by its line', () => {
    const figure = convert('classDiagram', {
      getData: () => ({
        nodes: [{ id: 'Teacher' }, { id: 'Student' }, { id: 'Book' }],
        edges: [
          { start: 'Teacher', end: 'Student', label: 'teaches', arrowTypeStart: 'none', arrowTypeEnd: 'dependency', pattern: 'solid' },
          { start: 'Student', end: 'Book', arrowTypeStart: 'none', arrowTypeEnd: 'dependency', pattern: 'dashed' },
        ],
      }),
      getClasses: () => new Map(),
      getRelations: () => [
        { id1: 'Teacher', id2: 'Student', relationTitle1: 'none', relationTitle2: 'none' },
        { id1: 'Student', id2: 'Book', relationTitle1: 'none', relationTitle2: 'none' },
      ],
    });

    const [, student, book] = layersOf(figure)[0].data as DirectedGraphPoint[];

    expect(student).toMatchObject({ inputs: ['Teacher'], inputLabels: ['teaches, associated with'] });
    expect(book).toMatchObject({ inputs: ['Student'], inputLabels: ['depends on'] });
  });

  it('reads a relation with a head at each end both ways, each in its own head\'s words', () => {
    const figure = convert('classDiagram', {
      getData: () => ({
        nodes: [{ id: 'A' }, { id: 'B' }, { id: 'C' }, { id: 'D' }],
        edges: [
          { start: 'A', end: 'B', label: 'talks', arrowTypeStart: 'dependency', arrowTypeEnd: 'dependency', pattern: 'solid' },
          { start: 'C', end: 'D', arrowTypeStart: 'extension', arrowTypeEnd: 'dependency', pattern: 'dashed' },
        ],
      }),
      getClasses: () => new Map(),
      getRelations: () => [
        { id1: 'A', id2: 'B', relationTitle1: 'none', relationTitle2: 'none' },
        { id1: 'C', id2: 'D', relationTitle1: 'none', relationTitle2: 'none' },
      ],
    });

    const [a, b, c, d] = layersOf(figure)[0].data as DirectedGraphPoint[];

    expect(a).toMatchObject({ inputs: ['B'], inputLabels: ['talks, associated with'] });
    expect(b).toMatchObject({ inputs: ['A'], inputLabels: ['talks, associated with'] });
    expect(c).toMatchObject({ inputs: ['D'], inputLabels: ['realizes'] });
    expect(d).toMatchObject({ inputs: ['C'], inputLabels: ['depends on'] });
  });
});

describe('an entity-relationship diagram', () => {
  it('labels a relationship with its verb and both cardinalities', () => {
    const figure = convert('er', {
      getData: () => ({
        nodes: [{ id: 'entity-CUSTOMER-0', label: 'CUSTOMER' }, { id: 'entity-ORDER-1', label: 'ORDER' }],
        edges: [{ start: 'entity-CUSTOMER-0', end: 'entity-ORDER-1', label: 'places', arrowTypeStart: 'only_one', arrowTypeEnd: 'zero_or_more', pattern: 'solid' }],
      }),
      getEntities: () => new Map([
        ['CUSTOMER', { id: 'entity-CUSTOMER-0', attributes: [{ type: 'string', name: 'name', keys: ['PK'], comment: '' }] }],
      ]),
    });
    const data = layersOf(figure)[0].data as DirectedGraphPoint[];
    expect(data[0]).toMatchObject({ label: 'CUSTOMER', attributes: { Attributes: 'string name PK' } });
    expect(data[1].inputLabels).toEqual(['places, exactly one to zero or more']);
  });
});

describe('a state diagram', () => {
  it('names the pseudo-states, enters a composite state on its initial state, and numbers regions', () => {
    const figure = convert('stateDiagram', {
      getData: () => ({
        nodes: [
          { id: 'root_start', shape: 'stateStart' },
          { id: 'Active', label: 'Active', isGroup: true },
          { id: 'divider-1', label: '', shape: 'divider', isGroup: true, parentId: 'Active' },
          { id: 'inner_start', shape: 'stateStart', parentId: 'divider-1' },
          { id: 'On', label: 'On', parentId: 'divider-1' },
        ],
        edges: [
          { start: 'root_start', end: 'Active' },
          { start: 'inner_start', end: 'On' },
        ],
      }),
    });
    const data = layersOf(figure)[0].data as DirectedGraphPoint[];
    expect(data.map(point => point.label ?? point.id)).toEqual(['start', 'start', 'On']);
    expect(data[1]).toMatchObject({ path: ['Active', 'region 1'], inputs: ['root_start'] });
    expect(data[2].inputs).toEqual(['inner_start']);
  });

  /**
   * A composite state that ends in a loop, left by stop and quit: the
   * example's state diagram.
   */
  const RUNNING = {
    getData: () => ({
      nodes: [
        { id: 'root_start', shape: 'stateStart' },
        { id: 'Idle', label: 'Idle' },
        { id: 'Running', label: 'Running', isGroup: true },
        { id: 'Running_start', shape: 'stateStart', parentId: 'Running' },
        { id: 'Loading', label: 'Loading', parentId: 'Running' },
        { id: 'Playing', label: 'Playing', parentId: 'Running' },
        { id: 'Paused', label: 'Paused', parentId: 'Running' },
        { id: 'root_end', shape: 'stateEnd' },
      ],
      edges: [
        { start: 'root_start', end: 'Idle' },
        { start: 'Idle', end: 'Running', label: 'start' },
        { start: 'Running_start', end: 'Loading' },
        { start: 'Loading', end: 'Playing', label: 'loaded' },
        { start: 'Playing', end: 'Paused', label: 'pause' },
        { start: 'Paused', end: 'Playing', label: 'resume' },
        { start: 'Running', end: 'Idle', label: 'stop' },
        { start: 'Running', end: 'root_end', label: 'quit' },
      ],
    }),
  };

  it('keeps the highlight of the boxes no id finds when a state has a note', () => {
    // The regions are named at random, so their start states are paired by
    // what is left over; the note must not be left over with them.
    const node = (id: string): string => `<g class="node" id="s-state-${id}"></g>`;
    const layer = layersOf(convert('stateDiagram', {
      getData: () => ({
        nodes: [
          { id: 'Idle', domId: 'state-Idle-1', shape: 'rect' },
          { id: 'Idle----note-1', domId: 'state-Idle----note-1', label: 'waiting', shape: 'note' },
          { id: 'id-abc-1_start', domId: 'state-id-abc-1_start-2', shape: 'stateStart' },
        ],
        edges: [{ start: 'Idle', end: 'Idle----note-1' }],
      }),
    }, drawn('s', node('Idle-0') + node('Idle----note-0') + node('id-xyz-1_start-1'))))[0];
    expect(matched(layer)).toBe(2);
    expect((layer.data as DirectedGraphPoint[])[0].attributes).toEqual({ Note: 'waiting' });
  });

  it('reads every line a state is described in, and no shape for it', () => {
    const [point] = layersOf(convert('stateDiagram', {
      getData: () => ({
        nodes: [{ id: 's1', label: 'first', description: ['second', 'third'], shape: 'rectWithTitle' }],
        edges: [],
      }),
    }))[0].data as DirectedGraphPoint[];
    expect(point).toMatchObject({ label: 'first', attributes: { Description: 'second, third' } });
    expect(point.attributes).not.toHaveProperty('Shape');
  });

  it('leaves a composite state that ends in a loop from its states, not its initial state', () => {
    const figure = convert('stateDiagram', RUNNING);

    const data = layersOf(figure)[0].data as DirectedGraphPoint[];
    const byId = new Map(data.map(point => [point.id, point]));

    expect(byId.get('Idle')).toMatchObject({ inputs: ['root_start', 'Loading', 'Playing', 'Paused'], inputLabels: [null, 'stop', 'stop', 'stop'] });
    expect(byId.get('root_end')?.inputs).toEqual(['Loading', 'Playing', 'Paused']);
    expect(byId.get('Running_start')?.inputs).toEqual(['Idle']);
    expect(data.filter(point => point.inputs?.includes('Running_start')).map(point => point.id)).toEqual(['Loading']);
  });

  // A transition out of a composite state is declared once from each state it
  // leaves from, since a directed graph declares edges between nodes only, and
  // the copies say they are the one transition drawn. The description counted
  // 12 edges for the 8 transitions drawn, and listed Idle's inputs once per
  // state Running holds.
  it('counts a transition out of a composite state once, as it is drawn, and lists it from the state', () => {
    const layer = layersOf(convert('stateDiagram', RUNNING))[0];
    const description = (TraceFactory.create(layer) as DirectedGraphTrace).description;
    const edges = description.stats.find(entry => entry.label === 'Number of edges')?.value;
    const row = (state: string): (string | number | number[])[] | undefined =>
      description.dataTable.rows.find(cells => cells[1] === state);

    expect(edges).toBe(8);
    expect(row('Idle')?.[2]).toBe('start, Running (stop)');
    expect(row('end')?.[2]).toBe('Running (quit)');
    // A state the transition leaves from is still told where it leads.
    expect(row('Playing')?.[3]).toBe('Idle (stop), Running > Paused (pause), end (quit)');
  });

  it('enters a composite state that starts in a loop on its states, not its final state', () => {
    const figure = convert('stateDiagram', {
      getData: () => ({
        nodes: [
          { id: 'Idle', label: 'Idle' },
          { id: 'Running', label: 'Running', isGroup: true },
          { id: 'Playing', label: 'Playing', parentId: 'Running' },
          { id: 'Paused', label: 'Paused', parentId: 'Running' },
          { id: 'Running_end', shape: 'stateEnd', parentId: 'Running' },
        ],
        edges: [
          { start: 'Idle', end: 'Running' },
          { start: 'Playing', end: 'Paused' },
          { start: 'Paused', end: 'Playing' },
          { start: 'Paused', end: 'Running_end' },
        ],
      }),
    });

    const [, playing, paused, end] = layersOf(figure)[0].data as DirectedGraphPoint[];

    expect(playing.inputs).toEqual(['Idle', 'Paused']);
    expect(paused.inputs).toEqual(['Idle', 'Playing']);
    expect(end.inputs).toEqual(['Paused']);
  });
});

describe('a requirement diagram', () => {
  /** Rows as Mermaid 12's requirementDb holds them. */
  const checkout = { name: 'checkout_req', type: 'Requirement', requirementId: '1', text: 'Orders must be payable online.', risk: 'High', verifyMethod: 'Test' };
  const payment = { name: 'payment_req', type: 'Functional Requirement', requirementId: '1.1', text: 'Card payments must be authorised.', risk: 'Medium', verifyMethod: 'Inspection' };
  const service = { name: 'payment_service', type: 'service', docRef: 'docs/payments.md' };

  /**
   * A stand-in requirementDb.
   *
   * @param requirements - Its requirements
   * @param elements - Its elements
   * @returns The database
   */
  function requirementDb(requirements: object[], elements: object[]): object {
    const boxes = [...requirements, ...elements].map(row => ({ ...row, id: (row as { name: string }).name, shape: 'requirementBox' }));
    return {
      getRequirements: () => new Map(requirements.map(row => [(row as { name: string }).name, row])),
      getElements: () => new Map(elements.map(row => [(row as { name: string }).name, row])),
      getData: () => ({
        nodes: boxes,
        edges: [
          { start: 'checkout_req', end: 'payment_req', label: '&lt;&lt;contains&gt;&gt;' },
          ...(elements.length > 0 ? [{ start: 'payment_service', end: 'payment_req', label: '&lt;&lt;satisfies&gt;&gt;' }] : []),
        ],
      }),
    };
  }

  it('names each box for what it is, an element as an element', () => {
    const layer = layersOf(convert('requirement', requirementDb([checkout, payment], [service])))[0];

    const [checkoutReq, paymentReq, paymentService] = layer.data as DirectedGraphPoint[];

    expect(layer.axes?.x?.label).toBeUndefined();
    expect(checkoutReq.attributes).toMatchObject({ Kind: 'Requirement', ID: '1' });
    expect(paymentReq).toMatchObject({ inputs: ['checkout_req', 'payment_service'], inputLabels: ['contains', 'satisfies'] });
    expect(paymentReq.attributes).toEqual({ Kind: 'Functional Requirement', ID: '1.1', Text: 'Card payments must be authorised.', Risk: 'Medium', Verification: 'Inspection' });
    expect(paymentService.attributes).toEqual({ Kind: 'Element', Type: 'service', Document: 'docs/payments.md' });
  });

  it('calls the boxes requirements when every box is one', () => {
    const layer = layersOf(convert('requirement', requirementDb([checkout, payment], [])))[0];

    expect(layer.axes?.x?.label).toBe('Requirement');
  });
});
