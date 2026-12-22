/**
 * The Mermaid diagrams that are boxes and arrows but keep their own
 * database rather than the unified renderer's: C4, block, architecture, git
 * graph and event modeling diagrams. Each becomes a `directed_graph`.
 */

import type { GraphEdge, GraphGroup, GraphNode } from '../graph';
import type { Row } from '../read';
import type { DiagramContext, DiagramConversion } from '../types';
import type { Say, WordKey } from '../words';
import { DiagramType } from '@type/grammar';
import { astMatcher, partOf } from '../astPairing';
import { c4DiagramType } from '../diagramTypes';
import { directedGraphLayer } from '../graph';
import { all, boxed, call, drawnText, findById, formatted, plain, rows, str } from '../read';
import { sayKnown } from '../words';

/**
 * A conversion holding the one layer, or none.
 *
 * @param layer - The layer, or null
 * @returns The conversion
 */
function single(layer: ReturnType<typeof directedGraphLayer>): DiagramConversion {
  return { layers: layer ? [layer] : [] };
}

/**
 * Attributes with the empty ones left out, each named in the reader's
 * language.
 *
 * @param entries - Name and value pairs
 * @param say - Writes the adapter's words
 * @returns The attributes that have a value
 */
function present(entries: [WordKey, string][], say: Say): Record<string, string> {
  return Object.fromEntries(entries.filter(([, value]) => value !== '').map(([key, value]) => [say(key), value]));
}

/** The four things a C4 element can be, inside the system and outside it. */
const C4_ELEMENTS: Record<string, readonly [inside: WordKey, outside: WordKey]> = {
  person: ['c4.person', 'c4.externalPerson'],
  system: ['c4.system', 'c4.externalSystem'],
  container: ['c4.container', 'c4.externalContainer'],
  component: ['c4.component', 'c4.externalComponent'],
};

/**
 * What a C4 element is, from the macro that declared it: `System_Ext` is
 * held as `external_system`, `ContainerDb` as `container_db`. One Mermaid
 * adds later is read as its words, spaced out.
 *
 * @param type - The type Mermaid holds
 * @param say - Writes the adapter's words
 * @returns The words
 */
function c4ElementType(type: string, say: Say): string {
  const [, external, base = '', store] = /^(external_)?(.*?)(?:_(db|queue))?$/.exec(type) ?? [];
  if (!Object.hasOwn(C4_ELEMENTS, base)) {
    return type.replace(/_/g, ' ');
  }
  const words = say(C4_ELEMENTS[base][external === undefined ? 0 : 1]);
  if (store === 'db') {
    return say('c4.database', { type: words });
  }
  return store === 'queue' ? say('c4.queue', { type: words }) : words;
}

/**
 * Finds the boxes of a C4 diagram by what they say.
 *
 * Before Mermaid 12 a C4 box has no id: it is a group holding the element's
 * type, `<<person>>`, then its label, its technology and its description.
 *
 * @param svg - The diagram
 * @returns A function pairing an element with its box, none twice
 */
function c4Boxes(svg: Element): (shape: Row) => Element | null {
  const squash = (text: string): string => text.replace(/\s+/g, '');
  const boxes = all(svg, 'g.person-man').map(element => ({ element, text: squash(drawnText(element)) }));
  return (shape) => {
    const name = squash(`<<${plain(shape.typeC4Shape)}>>${plain(shape.label)}`);
    const technology = plain(shape.techn);
    const whole = squash(`${name}${technology ? `[${technology}]` : ''}${plain(shape.descr)}`);
    const exact = boxes.findIndex(box => box.text === whole);
    const at = exact >= 0 ? exact : boxes.findIndex(box => box.text.startsWith(name));
    return at < 0 ? null : boxes.splice(at, 1)[0].element;
  };
}

/**
 * C4 diagrams: people, systems, containers and components inside their
 * boundaries, joined by relationships labelled with what they do and the
 * technology they use. Each is named for the level it was written at, a C4
 * Context Diagram or a C4 Container Diagram.
 *
 * @param context - The diagram
 * @returns The conversion
 */
export function c4(context: DiagramContext): DiagramConversion {
  const groups: GraphGroup[] = [];
  const visit = (parent: string): void => {
    for (const boundary of rows(call(context.db, 'getBoundaries', parent))) {
      const alias = str(boundary.alias) ?? '';
      if (alias === '' || alias === 'global' || groups.some(one => one.id === alias)) {
        continue;
      }
      const kind = plain(boundary.type).toLowerCase();
      groups.push({
        id: alias,
        label: kind && kind !== 'boundary' ? `${plain(boundary.label)} (${kind})` : plain(boundary.label),
        parent: parent === 'global' ? undefined : parent,
      });
      visit(alias);
    }
  };
  visit('global');

  const candidates = all(context.svg, 'g[id]');
  const drawn = astMatcher(context.svg);
  const used = new Set<Element>();
  const boxOf = c4Boxes(context.svg);
  const nodes: GraphNode[] = rows(call(context.db, 'getC4ShapeArray')).map((shape) => {
    const id = str(shape.alias) ?? '';
    const parent = str(shape.parentBoundary);
    return {
      id,
      label: plain(shape.label) || id,
      parent: parent && parent !== 'global' ? parent : undefined,
      attributes: present([
        ['attribute.type', c4ElementType(plain(shape.typeC4Shape), context.say)],
        ['attribute.technology', plain(shape.techn)],
        ['attribute.description', plain(shape.descr)],
      ], context.say),
      element: drawn(shape) ?? findById(candidates, context.svgId, [id], used) ?? boxOf(shape),
    };
  });

  const edges: GraphEdge[] = [];
  rows(call(context.db, 'getRels')).forEach((rel, at) => {
    const from = str(rel.from) ?? '';
    const to = str(rel.to) ?? '';
    const technology = plain(rel.techn);
    const label = technology ? `${plain(rel.label)} [${technology}]` : plain(rel.label);
    if (/^birel/i.test(str(rel.type) ?? '')) {
      // One line, an arrow at each end: one edge each way, drawn as one.
      edges.push({ from, to, label, drawn: `rel-${at}` }, { from: to, to: from, label, drawn: `rel-${at}` });
    } else {
      edges.push({ from, to, label });
    }
  });
  const level = str(call(context.db, 'getC4Type'))?.trim();
  return single(directedGraphLayer(context, {
    nodes,
    groups,
    edges,
    nodeLabel: context.say('node.element'),
    diagram: c4DiagramType(level),
  }));
}

/** The ways a block arrow points, as written. */
const BLOCK_DIRECTIONS: Record<string, WordKey> = {
  up: 'block.up',
  down: 'block.down',
  left: 'block.left',
  right: 'block.right',
};

/**
 * Block diagrams: blocks laid out in columns, composite blocks holding
 * others, joined by edges.
 *
 * @param context - The diagram
 * @returns The conversion
 */
export function block(context: DiagramContext): DiagramConversion {
  const candidates = all(context.svg, 'g.node[id], g[id].node');
  const drawn = astMatcher(context.svg);
  const used = new Set<Element>();
  const nodes: GraphNode[] = [];
  const groups: GraphGroup[] = [];
  const visit = (blocks: Row[], parent?: string): void => {
    for (const one of blocks) {
      const id = str(one.id) ?? '';
      const type = str(one.type);
      // Spacing is drawing, not a block.
      if (id === '' || type === 'space') {
        continue;
      }
      const children = rows(one.children);
      if (type === 'composite' || children.length > 0) {
        if (id !== 'root') {
          groups.push({ id, label: boxed(one.label) || id, parent });
        }
        visit(children, id === 'root' ? undefined : id);
        continue;
      }
      const ways = (Array.isArray(one.directions) ? one.directions : [])
        .map(direction => sayKnown(String(direction), BLOCK_DIRECTIONS, context.say));
      const directions = ways.length === 0
        ? ''
        : ways.reduce((first, second) => context.say('block.and', { first, second }));
      const label = boxed(one.label);
      nodes.push({
        id,
        // A block arrow is labelled with spaces as often as with words.
        label: label || (type === 'block_arrow' ? context.say('block.arrow') : id),
        parent,
        attributes: type === 'block_arrow'
          ? { [context.say('attribute.kind')]: context.say('block.arrowPointing', { directions }) }
          : {},
        element: drawn(one) ?? findById(candidates, context.svgId, [id], used),
      });
    }
  };
  const tree = rows(call(context.db, 'getBlocks'));
  visit(tree.length > 0 ? tree : rows(call(context.db, 'getBlocksFlat')).filter(one => str(one.id) === 'root'));
  const edges: GraphEdge[] = rows(call(context.db, 'getEdges')).map(edge => ({
    from: str(edge.start) ?? '',
    to: str(edge.end) ?? '',
    label: boxed(edge.label),
  }));
  return single(directedGraphLayer(context, { nodes, groups, edges, nodeLabel: context.say('node.block'), diagram: DiagramType.BLOCK }));
}

/**
 * Architecture diagrams: services and junctions inside groups, joined by
 * connections. A connection drawn with one arrow runs the way it points;
 * one drawn as a plain line, or with an arrow at each end, joins its ends
 * both ways, as a C4 two-way relationship does. Services, junctions and
 * groups are all called elements, and each node's kind says which it is.
 *
 * @param context - The diagram
 * @returns The conversion
 */
export function architecture(context: DiagramContext): DiagramConversion {
  const groups: GraphGroup[] = rows(call(context.db, 'getGroups')).map(group => ({
    id: str(group.id) ?? '',
    label: formatted(group.title) || str(group.id),
    parent: str(group.in),
  }));
  const candidates = all(context.svg, 'g[id], rect[id]');
  const drawn = astMatcher(context.svg);
  const used = new Set<Element>();
  const service = (one: Row, kind: 'kind.service' | 'kind.junction'): GraphNode => {
    const id = str(one.id) ?? '';
    return {
      id,
      label: formatted(one.title) || (kind === 'kind.junction' ? context.say('architecture.junction', { id }) : id),
      parent: str(one.in),
      attributes: present([['attribute.kind', context.say(kind)], ['attribute.icon', plain(one.icon)]], context.say),
      element: drawn(one) ?? findById(candidates, context.svgId, [`service-${id}`, `node-${id}`, `junction-${id}`, id], used),
    };
  };
  const nodes = [
    ...rows(call(context.db, 'getServices')).map(one => service(one, 'kind.service')),
    ...rows(call(context.db, 'getJunctions')).map(one => service(one, 'kind.junction')),
  ];
  const edges: GraphEdge[] = rows(call(context.db, 'getEdges')).flatMap((edge, at) => {
    const lhs = str(edge.lhsId) ?? '';
    const rhs = str(edge.rhsId) ?? '';
    const label = formatted(edge.title);
    const intoLhs = edge.lhsInto === true;
    if (intoLhs === (edge.rhsInto === true)) {
      // No arrow, or one at each end: neither side leads to the other, so
      // the one line drawn is an edge each way.
      const drawn = `connection-${at}`;
      return [{ from: lhs, to: rhs, label, drawn }, { from: rhs, to: lhs, label, drawn }];
    }
    return [intoLhs ? { from: rhs, to: lhs, label } : { from: lhs, to: rhs, label }];
  });
  return single(directedGraphLayer(context, {
    nodes,
    groups,
    edges,
    nodeLabel: context.say('node.element'),
    diagram: DiagramType.ARCHITECTURE,
  }));
}

/**
 * Mermaid's commit types, in its own numbering, and the words for each: none
 * for a normal commit, which is what a commit is.
 */
const COMMIT_TYPES: (WordKey | null)[] = [null, 'commit.reverse', 'commit.highlight', 'commit.merge', 'commit.cherryPick'];

/**
 * Git graphs: commits on their branches, each commit fed by its parents --
 * so a merge has two inputs and a branch point two outputs.
 *
 * A commit Mermaid named itself is announced by its message or its place in
 * the history rather than by the generated hash, which changes every time the
 * diagram is drawn.
 *
 * @param context - The diagram
 * @returns The conversion
 */
export function gitGraph(context: DiagramContext): DiagramConversion {
  const commits = rows(call(context.db, 'getCommitsArray'));
  // A commit is drawn as one shape or several -- a highlight is two
  // rectangles, a cherry-pick three circles and two lines -- each carrying
  // the commit's id among its classes. Runs of shapes sharing those classes
  // are one commit each, in the order the commits were made.
  const style = /^commit(?:\d+|-.+)?$/;
  const runs: Element[] = [];
  let previous = '';
  for (const mark of all(context.svg, '.commit-bullets > .commit')) {
    const key = [...mark.classList].filter(name => !style.test(name)).join(' ');
    if (runs.length === 0 || key !== previous) {
      runs.push(mark);
    }
    previous = key;
  }
  const generated = /^\d+-[0-9a-f]{7}$/;
  const drawn = astMatcher(context.svg);
  const nodes: GraphNode[] = commits.map((commit, at) => {
    const id = str(commit.id) ?? String(at);
    const seq = str(commit.seq) ?? String(at);
    const message = plain(commit.message);
    const label = generated.test(id) || commit.customId === false
      ? (message || context.say('commit.numbered', { number: Number(seq) + 1 }))
      : plain(id);
    const type = COMMIT_TYPES[Number(commit.type)];
    const tags = Array.isArray(commit.tags) ? commit.tags.map(plain).filter(Boolean) : [];
    const element = partOf(drawn(commit), '.commit') ?? (runs.length === commits.length ? runs[at] : null);
    return {
      id,
      label,
      parent: plain(commit.branch) || undefined,
      attributes: present([
        ['attribute.type', type ? context.say(type) : ''],
        ['attribute.tags', tags.join(', ')],
        ['attribute.message', label === message ? '' : message],
      ], context.say),
      element,
    };
  });
  const groups: GraphGroup[] = [...new Set(nodes.map(node => node.parent).filter((one): one is string => !!one))]
    .map(name => ({ id: name, label: name }));
  const edges: GraphEdge[] = commits.flatMap((commit, at) =>
    (Array.isArray(commit.parents) ? commit.parents : []).map(parent => ({
      from: String(parent),
      to: nodes[at].id,
    })));
  return single(directedGraphLayer(context, { nodes, groups, edges, nodeLabel: context.say('node.commit'), diagram: DiagramType.GIT_GRAPH }));
}

/** What an event model's entity types are called. */
const EVENT_MODEL_TYPES: Record<string, WordKey> = {
  ui: 'eventModel.ui',
  cmd: 'eventModel.command',
  command: 'eventModel.command',
  evt: 'eventModel.event',
  event: 'eventModel.event',
  rmo: 'eventModel.readModel',
  readmodel: 'eventModel.readModel',
  pcr: 'eventModel.processor',
  processor: 'eventModel.processor',
};

/**
 * Event modeling diagrams: time frames in their swimlanes -- UI, commands and
 * read models, events -- joined by the flow from one frame to the next.
 *
 * A box is announced as the frame's entity, `Entity is CartUI`, and the
 * frame it is in as `Frame is 01`.
 *
 * @param context - The diagram
 * @returns The conversion
 */
export function eventModeling(context: DiagramContext): DiagramConversion {
  const state = call(context.db, 'getState') as Row | undefined;
  const boxes = rows(state?.boxes);
  const drawn = all(context.svg, 'g.em-box');
  const nodes: GraphNode[] = boxes.map((box, at) => {
    const frame = (box.frame as Row | undefined) ?? {};
    const lane = plain((box.swimlane as Row | undefined)?.label);
    const type = str(frame.modelEntityType) ?? '';
    return {
      id: String(box.index ?? at),
      label: plain(box.text) || plain(frame.entityIdentifier),
      parent: lane || undefined,
      attributes: present([
        ['attribute.frame', plain(frame.name)],
        ['attribute.type', sayKnown(type, EVENT_MODEL_TYPES, context.say)],
      ], context.say),
      element: drawn.length === boxes.length ? drawn[at] : null,
    };
  });
  const groups: GraphGroup[] = [...new Set(nodes.map(node => node.parent).filter((one): one is string => !!one))]
    .map(name => ({ id: name, label: name }));
  const edges: GraphEdge[] = rows(state?.relations).map(relation => ({
    from: String((relation.sourceBox as Row | undefined)?.index ?? ''),
    to: String((relation.targetBox as Row | undefined)?.index ?? ''),
  }));
  return single(directedGraphLayer(context, { nodes, groups, edges, nodeLabel: context.say('node.entity'), diagram: DiagramType.EVENT_MODEL }));
}
