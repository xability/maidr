/**
 * @jest-environment jsdom
 */

import type { MermaidApi, MermaidExtension } from '@adapters/mermaid/types';
import type { Maidr } from '@type/grammar';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createMaidrFromMermaid } from '@adapters/mermaid/converter';
import { describe, expect, it } from '@jest/globals';
import { drawn, layersOf } from './helpers';

/**
 * Mermaid 13 (`prepared.ts`, `astPairing.ts`), which parses with `prepare`
 * into a model rather than a database, and draws elements marked with the
 * statement they came from rather than with ids.
 *
 * `mermaid13.fixtures.json` holds one diagram of each type as Mermaid 13.0.0
 * parsed and drew it, its drawing cut down to what the adapter reads, and what
 * the adapter reads the same text as with Mermaid 12.2.0: the two are to be
 * the same. An entity relationship diagram, a quadrant chart whose axis names
 * one end, and a diagram drawn inside another are written by hand, since
 * Mermaid 12 gives entities ids of its own, mislabels the axis and has no
 * embedded diagrams.
 */

/** A diagram as Mermaid 13 has it, and what it is to be read as. */
interface Fixture {
  text: string;
  type: string;
  model: unknown;
  svg: string;
  /** A gantt's bars, as its layout has them. */
  bars?: unknown[];
  read: Pick<Maidr, 'title' | 'subtitle' | 'caption'> & { layers: object[] };
}

const FIXTURES = JSON.parse(
  readFileSync(path.join(__dirname, 'mermaid13.fixtures.json'), 'utf8'),
) as Record<string, Fixture>;

/**
 * What each layer's marks are paired with, in the order they are announced:
 * the element's text, or the statement it was drawn from when it has none. A
 * railroad diagram is read without a highlight.
 */
const PAIRED: Record<string, string[][]> = {
  flowchart: [['Shut', 'Start', 'OK?', 'Store']],
  embedded: [['Outside', 'InsideAlso insideDrawn in a box', 'After']],
  agentflow: [['Read', 'Act']],
  state: [['n:[*]start', 'On', 'Off', 'Up', 'Down', 'n:pick', 'n:[*]end', 'Long name']],
  class: [['«abstract»Shape<T>-Map<String, int> sizes+area(List<List<int>> x) : double~reset() : void', 'Circle', 'Point']],
  er: [['stringnamePKthe nameCUSTOMER', 'ORDER', 'TAG']],
  requirement: [['<<Requirement>>loginID: 1Text: Users log inRisk: HighVerification: Test', '<<Element>>appType: service']],
  usecase: [['Customer', 'Payment clerk', 'Browse catalogue', 'Place order', 'Issue refund']],
  c4: [['User[Person]Buys', 'Web[Software System]Sells', 'Data[Software System]']],
  block: [['First', 'Second']],
  architecture: [['Database', 'Server', 'junction:j']],
  gitGraph: [['c:first', 'c:second', 'm:dev#1']],
  eventmodeling: [['CartUI', 'AddItemsku: string', 'ItemAdded', 'ItemPriced', 'CartView']],
  mindmap: [['Topic', 'A', 'Same', 'Same', 'B']],
  kanban: [['To do', 'WriteT-1', 'Done', 'Ship']],
  treeView: [['/', 'src', 'a.ts', 'lib', 'a.ts']],
  ishikawa: [['Late delivery', 'People', 'Training', 'New staff', 'Method']],
  timeline: [['Early', '2002', 'LinkedIn', '2004', 'Facebook', 'Google', 'Later', '2005', 'Google']],
  railroad: [[]],
  cynefin: [['Complex', 'Item', 'Clear', 'Item', 'Complicated', 'Chaotic', 'Confusion'], ['Complex', 'Clear']],
  pie: [['slice:Dogs', 'slice:Cats']],
  gantt: [['t:a', 't:b', 't:task1']],
  packet: [['field:0-15', 'field:16-31', 'field:32-39']],
  quadrantChart: [['pt:Two', 'pt:One']],
  xychart: [['plot:1', 'plot:1'], ['plot:2']],
  radar: [['curve:x']],
  sankey: [['link:A->B', 'link:A->C', 'link:B->D']],
  treemap: [['node:Top', 'node:Top/Small', 'node:Top/Big', 'node:Other', 'node:Other/Small']],
  journey: [['t:1', 't:2']],
  sequence: [['m:A>B', 'm:B>A', 'm:B>D', 'note:1', 'm:B>D#2']],
  venn: [['Alpha', 'B', 'Both']],
  wardley: [['User', 'node:Tea', 'node:Kettle'], ['User', 'Tea', 'Kettle']],
  zenuml: [['book(seat)1', 'check(seat)1.1', 'done1.2']],
};

/**
 * A stand-in for Mermaid 13, which has parsed the one diagram.
 *
 * @param fixture - The diagram
 * @param registered - Takes the id of every extension it is given
 * @returns The API
 */
function mermaid13(fixture: Fixture, registered: string[] = []): MermaidApi {
  const { type, model, bars } = fixture;
  const extensions: MermaidExtension[] = [];
  return {
    prepare: async () => ({ diagramType: type, config: {}, parse: { model } }),
    registerPlugins: async (more) => {
      registered.push(...more.map(extension => extension.id));
      extensions.push(...more);
    },
    renderSync: () => extensions.forEach(extension => extension.postLayout({ diagram: type, layout: { bars } })),
    render: async () => ({ svg: '' }),
  };
}

/**
 * What an element shows, or was drawn from.
 *
 * @param element - The element
 * @returns Its text, or else its statement's id
 */
function shows(element: Element): string {
  return element.textContent?.trim()
    || element.closest('[data-ast]')?.getAttribute('data-ast')
    || element.getAttribute('data-id')
    || element.tagName;
}

describe('mermaid 13', () => {
  it.each(Object.keys(FIXTURES))('reads a diagram as Mermaid 12 has it, and pairs it with its drawing: %s', async (name) => {
    const fixture = FIXTURES[name];
    const figure = await createMaidrFromMermaid(
      mermaid13(fixture),
      fixture.text,
      drawn(name, fixture.svg),
      { language: 'en' },
    );

    const { title, subtitle, caption } = figure;
    const layers = layersOf(figure).map(({ type, axes, data }) => ({ type, axes, data }));
    expect(JSON.parse(JSON.stringify({ title, subtitle, caption, layers }))).toEqual(fixture.read);
    expect(layersOf(figure).map(({ selectors }) => [selectors ?? []].flat(3).flatMap(selector => [...document.querySelectorAll(String(selector))].map(shows)))).toEqual(PAIRED[name]);
  });

  it('outlines a treemap section by its rectangle, not the header it is drawn with', async () => {
    const { text, svg } = FIXTURES.treemap;
    const figure = await createMaidrFromMermaid(mermaid13(FIXTURES.treemap), text, drawn('treemap', svg));

    const outlined = [layersOf(figure)[0].selectors ?? []].flat(3).flatMap(selector => [...document.querySelectorAll(String(selector))]);
    expect(outlined.map(element => element.classList[0])).toEqual(
      ['treemapSection', 'treemapLeaf', 'treemapLeaf', 'treemapSection', 'treemapLeaf'],
    );
  });

  it.each([
    ['flowchart', ['path']],
    ['mindmap', ['path']],
    ['sequence', ['line', 'rect', 'polygon']],
  ])('names what is drawn around the marks for a tactile display: %s', async (name, tags) => {
    const { text, svg } = FIXTURES[name];
    const [layer] = layersOf(await createMaidrFromMermaid(mermaid13(FIXTURES[name]), text, drawn(name, svg)));

    const around = [layer.contextSelectors ?? []].flat().flatMap(selector => [...document.querySelectorAll(selector)]);
    expect(tags.filter(tag => around.some(element => element.localName === tag))).toEqual(tags);
  });

  it('leaves an entity\'s crow\'s feet out of what is drawn around the marks', async () => {
    const svg = `<g class="edgePaths"><g class="edge relationshipLine">
      <path id="line"></path><g class="marker zeroOrMore"><path id="foot"></path></g>
    </g></g>`;
    const [layer] = layersOf(await createMaidrFromMermaid(mermaid13(FIXTURES.er), FIXTURES.er.text, drawn('er', svg)));

    expect([layer.contextSelectors ?? []].flat().flatMap(selector => [...document.querySelectorAll(selector)]).map(one => one.id)).toEqual(['line']);
  });

  /**
   * Reads a model with nothing drawn for it.
   *
   * @param type - The diagram's type
   * @param model - Its model
   * @returns The first layer's points
   */
  const read = async (type: string, model: unknown): Promise<unknown> => {
    const fixture = { ...FIXTURES.flowchart, type, model } as Fixture;
    return layersOf(await createMaidrFromMermaid(mermaid13(fixture), type, drawn('read', ''), { language: 'en' }))[0].data;
  };

  it('reads an edge with a head at both ends both ways', async () => {
    const data = await read('flowchart-v2', {
      vertices: [{ id: 'A', text: 'A' }, { id: 'B', text: 'B' }, { id: 'C', text: 'C' }],
      edges: [
        { start: 'A', end: 'B', type: 'double_arrow_point', stroke: 'normal' },
        { start: 'B', end: 'C', type: 'arrow_point', stroke: 'normal' },
      ],
      subgraphs: [],
    }) as { inputs?: string[] }[];

    expect(data.map(node => node.inputs)).toEqual([['B'], ['A'], ['B']]);
  });

  it('reads each label as Mermaid 13 draws it, Markdown or not', async () => {
    const flow = await read('flowchart-v2', {
      vertices: [{ id: 'A', text: '**a** _b_', labelType: 'string' }, { id: 'B', text: '**a** _b_', labelType: 'markdown' }],
      edges: [],
      subgraphs: [],
    });
    expect(flow).toEqual([expect.objectContaining({ label: '**a** _b_' }), expect.objectContaining({ label: 'a b' })]);

    const classes = await read('classDiagram', {
      classes: [{ id: 'F', label: '**L** _m_', attributes: [], methods: [{ kind: 'method', visibility: '+', name: '__init__', parameters: 'self' }] }],
      relations: [],
    });
    expect(classes).toEqual([expect.objectContaining({ label: '**L** _m_', attributes: { Methods: 'public __init__(self)' } })]);
  });

  it('registers its extension once for gantts read at once', async () => {
    const registered: string[] = [];
    const mermaid = mermaid13(FIXTURES.gantt, registered);
    const read = (): Promise<Maidr> => createMaidrFromMermaid(
      mermaid,
      FIXTURES.gantt.text,
      drawn('gantt', FIXTURES.gantt.svg),
      { language: 'en' },
    );

    const figures = await Promise.all([read(), read()]);

    expect(registered).toHaveLength(1);
    expect(figures.map(figure => layersOf(figure).map(layer => layer.data)))
      .toEqual([1, 2].map(() => [(FIXTURES.gantt.read.layers[0] as { data: unknown }).data]));
  });

  it('reads the parser of versions 11 and 12 where a Mermaid has both', async () => {
    const mermaid: MermaidApi = {
      ...mermaid13(FIXTURES.pie),
      mermaidAPI: {
        getDiagramFromText: async () => ({ type: 'pie', db: { getSections: () => new Map([['Birds', 2]]) } }),
      },
    };

    const figure = await createMaidrFromMermaid(mermaid, 'pie', drawn('both'));

    expect(layersOf(figure)[0].data).toEqual([{ x: 'Birds', y: 2 }]);
  });

  it('says so of a Mermaid it cannot parse with', async () => {
    const mermaid: MermaidApi = { render: async () => ({ svg: '' }) };

    await expect(createMaidrFromMermaid(mermaid, 'pie', drawn('neither')))
      .rejects
      .toThrow('neither mermaidAPI.getDiagramFromText (Mermaid 11 and 12) nor prepare (Mermaid 13)');
  });
});
