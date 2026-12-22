/**
 * Mermaid 13's parsed diagrams, as the databases the converters read.
 *
 * Mermaid 13 is a rewrite. `mermaidAPI.getDiagramFromText` is gone, and with
 * it the per-diagram databases; `mermaid.prepare` answers with a plain model
 * instead. What a diagram says is the same either way, so each model is
 * handed on here through the getters the earlier databases had, and one
 * converter per diagram type serves every Mermaid.
 *
 * Every row keeps its syntax tree id, which `astPairing.ts` pairs with the
 * element drawn for it.
 */

import type { Row } from './read';
import type { MermaidApi, MermaidDiagram } from './types';
import { num, rows, str } from './read';

/** A Mermaid that parses with `prepare`: 13 and later. */
export type PreparingMermaid = MermaidApi & Required<Pick<MermaidApi, 'prepare'>>;

/** A database's getters, by name. */
type Getters = Record<string, unknown>;

/** Builds a diagram type's getters from its model and the config it was parsed with. */
type StandIn = (model: Row, config: Row) => Getters;

/**
 * A field that holds an object, or an empty one.
 *
 * @param value - The field
 * @returns Its object
 */
function record(value: unknown): Row {
  return value !== null && typeof value === 'object' ? value as Row : {};
}

/**
 * A field that holds a list of text, or an empty one.
 *
 * @param value - The field
 * @returns Its strings
 */
function texts(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : [];
}

/** The icon forms a flowchart draws a frame of its own for, and the shape of each. */
const ICON_FORMS: Record<string, string> = {
  circle: 'iconCircle',
  square: 'iconSquare',
  rounded: 'iconRounded',
};

/** The names a flowchart's shape goes by, where they differ from the name it is drawn under. */
const BRACKET_SHAPES: Record<string, string> = {
  // A box with another diagram drawn in it.
  embed: 'squareRect',
  square: 'squareRect',
  round: 'roundedRect',
};

/**
 * The shape a flowchart vertex is drawn as.
 *
 * @param vertex - The vertex
 * @returns The shape's name, as Mermaid 12's `getData()` gave it
 */
function flowShape(vertex: Row): string {
  if (vertex.img) {
    return 'imageSquare';
  }
  if (vertex.icon) {
    return ICON_FORMS[str(vertex.form) ?? ''] ?? 'icon';
  }
  const type = str(vertex.type) ?? 'square';
  return BRACKET_SHAPES[type] ?? type;
}

/**
 * The heads of a flowchart's edge. Mermaid 13 names the edge once,
 * `double_arrow_point` for one with a head at both ends.
 *
 * @param link - The edge
 * @returns The head at its start and at its end
 */
function flowHeads(link: Row): Row {
  const type = str(link.type) ?? '';
  const both = type.startsWith('double_');
  const head = both ? type.slice('double_'.length) : type;
  return { arrowTypeStart: both ? head : 'arrow_open', arrowTypeEnd: head };
}

/**
 * A flowchart, swimlane or agent flow as nodes, groups and edges.
 *
 * A subgraph written `@{ view: collapsed }` is drawn as one box, so it is
 * read as one: what is inside it is left out, and an edge to something
 * inside it ends at the box.
 *
 * @param containers - The subgraphs or flows, in the order they are declared
 * @param vertices - The vertices
 * @param links - The edges
 * @returns What `getData()` returns
 */
function flowData(containers: Row[], vertices: Row[], links: Row[]): Row {
  const parents = new Map<string, string>();
  const collapsed = new Set<string>();
  // The innermost container is declared first, and is the one that holds.
  const outerFirst = [...containers].reverse();
  for (const container of outerFirst) {
    const id = str(container.id) ?? '';
    texts(container.nodes).forEach(member => parents.set(member, id));
    if (container.collapsed === true || record(container.metadata).view === 'collapsed') {
      collapsed.add(id);
    }
  }
  const drawnAs = (id: string): string => {
    let drawn = id;
    const seen = new Set<string>();
    for (let at: string | undefined = id; at !== undefined && !seen.has(at); at = parents.get(at)) {
      seen.add(at);
      drawn = collapsed.has(at) ? at : drawn;
    }
    return drawn;
  };
  const shown = (row: Row): boolean => drawnAs(str(row.id) ?? '') === str(row.id);
  const groups = new Set(containers.map(container => str(container.id)));
  return {
    nodes: [
      ...outerFirst.filter(shown).map(container => ({
        ast: container.ast,
        id: container.id,
        label: container.title,
        labelType: container.labelType,
        parentId: parents.get(str(container.id) ?? ''),
        isGroup: !collapsed.has(str(container.id) ?? ''),
        shape: collapsed.has(str(container.id) ?? '') ? 'collapsedGroup' : 'rect',
      })),
      // A subgraph an edge names is among the vertices too.
      ...vertices.filter(vertex => shown(vertex) && !groups.has(str(vertex.id))).map(vertex => ({
        ast: vertex.ast,
        id: vertex.id,
        label: vertex.text,
        labelType: vertex.labelType,
        parentId: parents.get(str(vertex.id) ?? ''),
        isGroup: false,
        shape: flowShape(vertex),
      })),
    ],
    edges: links.flatMap((link) => {
      const start = drawnAs(str(link.start) ?? '');
      const end = drawnAs(str(link.end) ?? '');
      // An edge wholly inside a collapsed box is not drawn.
      const inside = start === end && (start !== str(link.start) || end !== str(link.end));
      return inside ? [] : [{ start, end, label: link.text, labelType: link.labelType, thickness: link.stroke, ...flowHeads(link) }];
    }),
  };
}

/** The shapes of a state diagram's states that are not plain boxes. */
const STATE_SHAPES: Record<string, string> = {
  start: 'stateStart',
  end: 'stateEnd',
  choice: 'choice',
  fork: 'fork',
  join: 'join',
};

/**
 * A state diagram as nodes, groups and edges.
 *
 * @param model - The model
 * @returns What `getData()` returns
 */
function stateData(model: Row): Row {
  const regions = rows(model.regions);
  const nodes = rows(model.states).flatMap((state): Row[] => {
    const id = str(state.id) ?? '';
    const composite = str(state.kind) === 'composite';
    // A state described more than once is drawn as a box with a title.
    const [title, ...description] = texts(state.descriptions);
    const box = description.length > 0 ? 'rectWithTitle' : 'rect';
    const node: Row = {
      ast: state.ast,
      id,
      label: title ?? state.title ?? id,
      description,
      parentId: state.parent,
      isGroup: composite,
      // Its title is drawn as Markdown, which Mermaid 12's was not.
      shape: composite ? 'rect' : STATE_SHAPES[str(state.kind) ?? ''] ?? box,
    };
    const own = regions
      .filter(region => composite && str(region.parent) === id)
      .map(region => ({ ast: region.ast, id: region.id, label: '', parentId: id, isGroup: true, shape: 'divider' }));
    return [node, ...own];
  });
  const notes = rows(model.notes).map((note, at) => ({
    ast: note.ast,
    id: `${str(note.target) ?? ''}----note-${at}`,
    label: note.text,
    shape: 'note',
    target: note.target,
  }));
  return {
    nodes: [...nodes, ...notes],
    edges: [
      ...notes.map(note => ({ start: note.target, end: note.id })),
      ...rows(model.transitions).map(one => ({ start: one.from, end: one.to, label: one.label })),
    ],
  };
}

/**
 * Text drawn as it is written, escaped for a converter that reads it as
 * Markdown: Mermaid 13 draws a class diagram's `__init__` with its
 * underscores, where Mermaid 12 took them for emphasis.
 *
 * @param text - The text
 * @returns The text, its Markdown marks escaped
 */
function literal(text: unknown): string {
  return (str(text) ?? '').replace(/[\\*_]/g, '\\$&');
}

/**
 * How many tildes a text holds.
 *
 * @param text - The text
 * @returns The count
 */
function tildes(text: string): number {
  return text.split('~').length - 1;
}

/**
 * A class member's text with its generics in angle brackets: `List~int~` is
 * drawn `List<int>`, and `List~List~int~~` `List<List<int>>`.
 *
 * Tildes pair from the outside in, within what a comma separates, except
 * that a comma between two lone tildes is inside their pair:
 * `Map~String,int~`. A leading tilde left without a partner is the mark of
 * package visibility.
 *
 * @param text - The text as written
 * @returns The text as drawn, its brackets escaped as label text is
 */
function withGenerics(text: string): string {
  const parts = text.split(',');
  const sets: string[] = [];
  for (let at = 0; at < parts.length; at++) {
    if (at + 1 < parts.length && tildes(parts[at]) === 1 && tildes(parts[at + 1]) === 1) {
      sets.push(`${parts[at]},${parts[at + 1]}`);
      at++;
    } else {
      sets.push(parts[at]);
    }
  }
  return sets.map((set) => {
    const lone = tildes(set) > 1 && tildes(set) % 2 !== 0 && set.startsWith('~') ? '~' : '';
    const chars = [...set.slice(lone.length)];
    for (let open = chars.indexOf('~'), close = chars.lastIndexOf('~'); open < close; open = chars.indexOf('~'), close = chars.lastIndexOf('~')) {
      chars[open] = '&lt;';
      chars[close] = '&gt;';
    }
    return lone + chars.join('');
  }).join(',');
}

/**
 * A class member with the text it is drawn as.
 *
 * @param member - The member's parts
 * @returns The member, as `getClasses()` stored it
 */
function classMember(member: Row): Row {
  const written = (key: string): string => withGenerics(str(member[key]) ?? '');
  const returns = written('returnType');
  const call = str(member.kind) === 'method' ? `(${written('parameters')})${returns ? ` : ${returns}` : ''}` : '';
  const text = `${str(member.visibility) ?? ''}${written('name')}${call}`;
  // Escaped as the databases kept it: a leading `~` or `#` is a mark, not
  // the start of an entity or of Markdown.
  return { visibility: member.visibility, classifier: member.classifier, text: literal(text).replace(/^([+\-#~])/, '\\$1') };
}

/**
 * A class diagram as nodes, groups and edges.
 *
 * @param model - The model
 * @param config - The config, which says whether namespaces nest
 * @returns What `getData()` returns
 */
function classData(model: Row, config: Row): Row {
  const namespaces = rows(model.namespaces);
  const nested = record(config.class).hierarchicalNamespaces !== false;
  const byId = new Map(namespaces.map(space => [str(space.id), space]));
  // Flattened, a namespace the dots of another's name imply is not drawn.
  const holder = (parent: unknown): string | undefined => {
    if (nested) {
      return str(parent);
    }
    let space = byId.get(str(parent));
    while (space !== undefined && space.explicit !== true) {
      space = byId.get(str(space.parent));
    }
    return str(space?.id);
  };
  const notes = rows(model.notes);
  return {
    nodes: [
      ...namespaces.filter(space => nested || space.explicit === true).map(space => ({
        ast: space.ast,
        id: space.id,
        label: literal(nested ? space.label : space.id),
        parentId: nested ? space.parent : undefined,
        isGroup: true,
        shape: 'rect',
      })),
      ...rows(model.classes).map(one => ({
        ast: one.ast,
        id: one.id,
        label: literal(one.label),
        parentId: holder(one.parent),
        shape: 'classBox',
      })),
      ...notes.map(note => ({ ast: note.ast, id: note.id, label: literal(note.text), shape: 'note' })),
      ...rows(model.interfaces).map(one => ({ ast: one.ast, id: one.id, label: literal(one.label), shape: 'rect' })),
    ],
    edges: [
      ...notes.filter(note => note.class !== undefined).map(note => ({ start: note.id, end: note.class })),
      ...rows(model.relations).map((relation) => {
        const start = record(relation.start);
        const end = record(relation.end);
        return {
          start: start.id,
          end: end.id,
          label: literal(relation.label),
          arrowTypeStart: start.type,
          arrowTypeEnd: end.type,
          pattern: str(relation.line) === 'dotted' ? 'dashed' : 'solid',
        };
      }),
    ],
  };
}

/** The ends of an entity's relationship, by the names Mermaid 12 drew them under. */
const CARDINALITIES: Record<string, string> = {
  onlyOne: 'only_one',
  zeroOrOne: 'zero_or_one',
  zeroOrMore: 'zero_or_more',
  oneOrMore: 'one_or_more',
  mdParent: 'md_parent',
};

/**
 * An entity-relationship diagram as nodes, groups and edges.
 *
 * @param model - The model, whose rows are named by `name` and carry their syntax tree id as `id`
 * @returns What `getData()` returns
 */
function entityData(model: Row): Row {
  const groups = rows(model.subgraphs).reverse();
  const parents = new Map(groups.flatMap(group => texts(group.members).map(member => [member, str(group.name)] as const)));
  const end = (row: Row): string => {
    const cardinality = str(row.cardinality) ?? '';
    return CARDINALITIES[cardinality] ?? cardinality;
  };
  return {
    nodes: [
      ...groups.map(group => ({
        ast: group.id,
        id: group.name,
        label: group.title,
        parentId: parents.get(str(group.name) ?? ''),
        isGroup: true,
        shape: 'rect',
      })),
      ...rows(model.entities).map(entity => ({
        ast: entity.id,
        id: entity.name,
        label: entity.name,
        parentId: parents.get(str(entity.name) ?? ''),
        shape: 'erBox',
      })),
    ],
    edges: rows(model.relationships).map((one) => {
      const from = record(one.from);
      const to = record(one.to);
      return {
        start: from.name,
        end: to.name,
        label: one.label,
        arrowTypeStart: end(from),
        arrowTypeEnd: end(to),
        pattern: one.identifying === false ? 'dashed' : 'solid',
      };
    }),
  };
}

/** The shapes of a use case diagram's actors. */
const ACTOR_SHAPES: Record<string, string> = {
  hollow: 'usecaseActorHollow',
  awesome: 'usecaseActorAwesome',
  icon: 'usecaseActorIcon',
};

/** The relations a use case diagram labels itself. */
const USE_CASE_RELATIONS: Record<string, Row> = {
  include: { label: 'include' },
  extend: { label: 'extend' },
};

/**
 * A use case diagram as nodes, groups and edges.
 *
 * @param model - The model
 * @returns What `getData()` returns
 */
function useCaseData(model: Row): Row {
  const node = (row: Row, shape: string | undefined): Row => ({
    ast: row.astId,
    id: row.id,
    label: row.label ?? row.id,
    parentId: row.parentId,
    shape,
  });
  const useCaseShape = (row: Row): string | undefined => {
    if (str(row.shape) !== 'ellipse') {
      return str(row.shape);
    }
    return row.business === true ? 'usecaseBusiness' : 'usecaseEllipse';
  };
  const notes = rows(model.notes);
  return {
    nodes: [
      ...rows(model.actors).map(row => node(row, ACTOR_SHAPES[str(row.type) ?? ''] ?? 'usecaseActor')),
      ...rows(model.useCases).map(row => node(row, useCaseShape(row))),
      ...notes.map(row => node(row, 'note')),
      ...rows(model.jsonTables).map(row => node(row, 'usecaseJsonTable')),
      ...rows(model.boundaries).map(row => ({ ...node(row, 'usecaseSystemBoundary'), isGroup: true })),
    ],
    edges: [
      ...rows(model.relationships).map(one => ({
        start: one.source,
        end: one.target,
        label: one.label,
        ...USE_CASE_RELATIONS[str(one.type) ?? ''],
      })),
      ...notes.map(note => ({ start: note.id, end: note.target })),
    ],
  };
}

/**
 * A C4 diagram's getters. A model's rows name the boundary they are in by its
 * place in the list, and by -1 outside them all.
 *
 * @param model - The model
 * @returns The getters
 */
function c4(model: Row): Getters {
  const boundaries = rows(model.boundaries);
  const inside = (row: Row): string => str(boundaries[num(row.parent) ?? -1]?.alias) ?? 'global';
  return {
    getC4Type: () => model.c4Type,
    getBoundaries: (parent: string) => boundaries.filter(row => inside(row) === parent),
    getC4ShapeArray: () => rows(model.elements).map(row => ({ ...row, typeC4Shape: row.kind, parentBoundary: inside(row) })),
    getRels: () => rows(model.relations).map(row => ({ ...row, type: row.kind })),
  };
}

/** A git graph's commit types, in the order Mermaid numbered them. */
const COMMIT_TYPES = ['NORMAL', 'REVERSE', 'HIGHLIGHT', 'MERGE', 'CHERRY_PICK'];

/** An event model's three bands: the lane a name without a namespace goes to, and how one with a namespace is titled. */
const EVENT_BANDS = {
  trigger: { lane: 'UI/Automation', prefix: 'UI/A: ' },
  state: { lane: 'Command/Read Model', prefix: 'C/RM: ' },
  stream: { lane: 'Events', prefix: 'Stream: ' },
} as const;

/** The band each kind of an event model's entities is drawn in. */
const EVENT_BAND_OF: Record<string, keyof typeof EVENT_BANDS> = {
  ui: 'trigger',
  pcr: 'trigger',
  cmd: 'state',
  rmo: 'state',
  evt: 'stream',
};

/**
 * An event model's boxes and the arrows between them, which Mermaid works
 * out from the frames as it draws.
 *
 * A frame goes to the lane of its kind, or of its namespace when it is
 * written `Shop.CartUI`. It is reached from the frames it names, or else from
 * the nearest one before it in another lane, unless it is a reset frame.
 *
 * @param model - The model
 * @returns What `getState()` returned
 */
function eventState(model: Row): Row {
  const frames = rows(model.frames);
  const blocks = new Map(rows(model.dataBlocks).reverse().map(block => [str(block.name), str(record(block.data).text)]));
  const boxes = frames.map((frame, index) => {
    const parts = (str(frame.name) ?? '').split('.');
    const named = parts.length === 2;
    const band = EVENT_BANDS[EVENT_BAND_OF[str(frame.kind) ?? ''] ?? 'state'];
    const data = blocks.get(str(frame.dataRef)) ?? str(record(frame.data).text);
    const name = named ? parts[1] : parts.join('.');
    return {
      ast: frame.astId,
      index,
      text: data === undefined ? name : `${name}<br/>${data}`,
      frame: { name: frame.id, modelEntityType: frame.kind, entityIdentifier: name },
      swimlane: { label: named ? `${band.prefix}${parts[0]}` : band.lane },
    };
  });
  const relations = frames.flatMap((frame, target) => {
    const named = texts(frame.sources);
    let sources: number[] = [];
    if (named.length > 0) {
      sources = boxes.filter(box => box.index <= target && named.includes(str(box.frame.name) ?? '')).map(box => box.index);
    } else if (frame.reset !== true) {
      const before = boxes.slice(0, target).reverse().find(box => box.swimlane.label !== boxes[target].swimlane.label);
      sources = before === undefined ? [] : [before.index];
    }
    return sources.map(source => ({ sourceBox: { index: source }, targetBox: { index: target } }));
  });
  return { boxes, relations };
}

/**
 * A mindmap as nested nodes; the model lists them flat, each naming its
 * branches by their place in the list.
 *
 * @param model - The model
 * @returns The central topic, or undefined when there is none
 */
function mindmapRoot(model: Row): Row | undefined {
  const nodes = rows(model.nodes);
  const visit = (node: Row): Row => ({
    ast: node.ast,
    nodeId: node.id,
    descr: node.label,
    children: (Array.isArray(node.children) ? node.children : [])
      .map(at => nodes[num(at) ?? -1])
      .filter(child => child !== undefined)
      .map(visit),
  });
  return nodes.length > 0 ? visit(nodes[0]) : undefined;
}

/**
 * A kanban board's columns, each followed by its cards.
 *
 * @param model - The model
 * @returns What `getData()` returned
 */
function kanbanData(model: Row): Row {
  const items = rows(model.items);
  return {
    nodes: rows(model.columns).flatMap((column) => {
      const head = items[num(column.item) ?? -1];
      const cards = (Array.isArray(column.cards) ? column.cards : [])
        .map(at => items[num(at) ?? -1])
        .filter(card => card !== undefined);
      return [{ ...head, isGroup: true }, ...cards.map(card => ({ ...card, isGroup: false, parentId: head?.id }))];
    }),
  };
}

/**
 * A quadrant chart laid out on a square of one by one, whose axes run from 0
 * to 1 as the chart's do. The points are given last first, the order both
 * Mermaid's database and its drawing keep them in.
 *
 * @param model - The model
 * @returns What `getQuadrantData()` returned
 */
function quadrantData(model: Row): Row {
  const corners = [[0.5, 0], [0, 0], [0, 0.5], [0.5, 0.5]];
  const names = Array.isArray(model.quadrants) ? model.quadrants : [];
  const xAxis = record(model.xAxis);
  const yAxis = record(model.yAxis);
  return {
    quadrants: corners.map(([x, y], at) => ({ x, y, width: 0.5, height: 0.5, text: str(names[at]) ?? '' })),
    points: rows(model.points).reverse().map(point => ({
      ast: point.ast,
      x: num(point.x),
      y: 1 - (num(point.y) ?? 0),
      text: point.label,
    })),
    // The y axis's labels run up the side, which is how the two are told apart.
    axisLabels: [[xAxis, 0], [yAxis, -90]].flatMap(([axis, rotation]) =>
      [record(axis).start, record(axis).end].map(text => ({ text, rotation }))),
  };
}

/** The line type that opens each fragment of a sequence diagram, opens its next section, and closes it. */
const FRAGMENT_LINES: Record<string, readonly [start: string, section: string, end: string]> = {
  loop: ['LOOP_START', 'LOOP_START', 'LOOP_END'],
  alt: ['ALT_START', 'ALT_ELSE', 'ALT_END'],
  opt: ['OPT_START', 'OPT_START', 'OPT_END'],
  par: ['PAR_START', 'PAR_AND', 'PAR_END'],
  par_over: ['PAR_OVER_START', 'PAR_AND', 'PAR_END'],
  critical: ['CRITICAL_START', 'CRITICAL_OPTION', 'CRITICAL_END'],
  break: ['BREAK_START', 'BREAK_START', 'BREAK_END'],
};

/**
 * A sequence diagram's getters.
 *
 * The model nests what is inside a fragment in it; the converter reads one
 * list, with a line where each fragment opens, changes section and closes.
 *
 * @param model - The model
 * @param config - The config, which can turn the message numbers on
 * @returns The getters
 */
function sequence(model: Row, config: Row): Getters {
  const types: Record<string, number> = {};
  const messages: Row[] = [];
  const add = (type: string, row: Row): void => {
    // Numbered clear of Mermaid's own line types, which the converter knows
    // by number when a database lists none.
    types[type] ??= 1000 + Object.keys(types).length;
    messages.push({ ...row, type: types[type] });
  };
  const visit = (statements: Row[]): void => {
    for (const one of statements) {
      const kind = str(one.kind);
      if (kind === 'message') {
        add((str(one.arrow) ?? 'solid').toUpperCase(), { ast: one.ast, from: one.from, to: one.to, message: one.text });
      } else if (kind === 'note') {
        const [from, to = from] = texts(one.participants);
        add('NOTE', { ast: one.ast, from, to, message: one.text });
      } else if (kind === 'autonumber') {
        add('AUTONUMBER', { message: { start: one.start, step: one.step, visible: one.visible } });
      } else if (kind === 'rect') {
        visit(rows(one.statements));
      } else if (kind === 'fragment') {
        const [start, section, end] = FRAGMENT_LINES[str(one.fragment) ?? ''] ?? FRAGMENT_LINES.opt;
        rows(one.sections).forEach((part, at) => {
          add(at === 0 ? start : section, { message: part.label });
          visit(rows(part.statements));
        });
        add(end, {});
      }
    }
  };
  visit(rows(model.statements));

  const participants = rows(model.participants);
  // Which message a participant arrives or leaves by, by its place in the list.
  const met = (key: string): Map<unknown, number> => new Map(participants
    .map(one => [one.id, messages.findIndex(message => message.ast !== undefined && message.ast === one[key])] as const)
    .filter(([, at]) => at >= 0));
  return {
    LINETYPE: types,
    getActors: () => new Map(participants.map(one => [str(one.id), { description: one.label, type: one.kind }])),
    getActorKeys: () => participants.map(one => str(one.id)),
    getBoxes: () => rows(model.boxes).map(box => ({ actorKeys: box.participants, name: box.label })),
    getCreatedActors: () => met('createdBy'),
    getDestroyedActors: () => met('destroyedBy'),
    getMessages: () => messages,
    showSequenceNumbers: () => record(config.sequence).showSequenceNumbers === true,
  };
}

/**
 * The getters of the timeline database.
 *
 * @param model - The model
 * @returns The getters
 */
function timeline(model: Row): Getters {
  const sections = rows(model.sections);
  return {
    getSections: () => sections,
    getTasks: () => rows(model.periods).map(period => ({
      ast: period.ast,
      task: period.text,
      section: sections[num(period.section) ?? -1],
      events: period.events,
    })),
  };
}

/**
 * The getters of the gantt database, whose tasks {@link scheduled} has given
 * their dates.
 *
 * @param model - The model
 * @returns The getters
 */
function gantt(model: Row): Getters {
  const sections = rows(model.sections);
  return {
    getTasks: () => rows(model.tasks).map((task) => {
      const tags = texts(task.tags);
      return {
        ast: task.ast,
        id: task.id,
        task: task.text,
        section: sections[num(task.section) ?? -1],
        startTime: task.startTime,
        endTime: task.endTime,
        ...Object.fromEntries(tags.map(tag => [tag, true])),
      };
    }),
  };
}

/** The getters of a flowchart and of a swimlane diagram, which is one laid out in lanes. */
const flowchart: StandIn = model => ({
  getData: () => flowData(rows(model.subgraphs), rows(model.vertices), rows(model.edges)),
});

/** The getters of a railroad diagram, in each of the notations it is written in. */
const railroad: StandIn = model => ({ getRules: () => model.rules });

/** Each diagram type's getters, by the name `prepare` gives the type. ZenUML is read from its text. */
const STAND_INS: Record<string, StandIn> = {
  'flowchart': flowchart,
  'flowchart-v2': flowchart,
  'flowchart-elk': flowchart,
  'swimlane': flowchart,
  'agentflow': model => ({
    getData: () => flowData(rows(model.flows), rows(model.vertices), rows(model.edges)),
    getSemanticModel: () => ({
      vertices: rows(model.vertices).map(vertex => ({
        id: vertex.id,
        vertexKind: vertex.connector === true ? 'connector' : vertex.kind,
      })),
    }),
  }),
  'state': model => ({ getData: () => stateData(model) }),
  'stateDiagram': model => ({ getData: () => stateData(model) }),
  'classDiagram': (model, config) => ({
    getData: () => classData(model, config),
    getClasses: () => rows(model.classes).map(one => ({
      ...one,
      members: rows(one.attributes).map(classMember),
      methods: rows(one.methods).map(classMember),
    })),
    getRelations: () => rows(model.relations).map(one => ({
      id1: record(one.start).id,
      id2: record(one.end).id,
      relationTitle1: record(one.start).multiplicity,
      relationTitle2: record(one.end).multiplicity,
    })),
  }),
  'er': model => ({
    getData: () => entityData(model),
    getEntities: () => rows(model.entities).map(entity => ({ ...entity, id: entity.name })),
  }),
  'requirement': model => ({
    getElements: () => model.elements,
    getData: () => ({
      nodes: [
        ...rows(model.requirements).map(row => ({ ...row, type: row.kind })),
        ...rows(model.elements),
      ].map(row => ({ ...row, id: str((row as Row).name), shape: 'requirementBox' })),
      edges: rows(model.relations).map(one => ({ start: one.src, end: one.dst, label: one.kind })),
    }),
  }),
  'usecase': model => ({ getData: () => useCaseData(model) }),
  'c4': c4,
  'block': model => ({ getBlocks: () => model.blocks, getEdges: () => model.edges }),
  'architecture': model => ({
    getGroups: () => model.groups,
    getServices: () => model.services,
    getJunctions: () => model.junctions,
    getEdges: () => model.edges,
  }),
  'gitGraph': model => ({
    getCommitsArray: () => rows(model.commits).map(row => ({ ...row, type: COMMIT_TYPES.indexOf(str(row.type) ?? '') })),
  }),
  'eventmodeling': model => ({ getState: () => eventState(model) }),
  'mindmap': model => ({ getMindmap: () => mindmapRoot(model) }),
  'kanban': model => ({ getData: () => kanbanData(model) }),
  'treeView': (model) => {
    const visit = (node: Row): Row => ({
      ast: node.astId,
      name: node.name,
      nodeType: node.directory === true ? 'directory' : 'file',
      children: rows(node.children).map(visit),
    });
    return { getRoot: () => ({ name: '/', nodeType: 'directory', children: rows(model.roots).map(visit) }) };
  },
  'ishikawa': (model) => {
    const visit = (cause: Row): Row => ({ ast: cause.ast, text: cause.text, children: rows(cause.causes).map(visit) });
    const effect = model.effect === undefined ? undefined : record(model.effect);
    return {
      getRoot: () => effect && { ...effect, children: rows(model.causes).map(visit) },
      // The effect is what the diagram is about, and what it is titled by
      // when it states no title.
      getDiagramTitle: () => str(model.title) || str(effect?.text),
    };
  },
  'timeline': timeline,
  'railroad': railroad,
  'railroadEbnf': railroad,
  'railroadAbnf': railroad,
  'railroadPeg': railroad,
  'cynefin': model => ({ getDomains: () => model.domains, getTransitions: () => model.transitions }),
  'pie': model => ({ getSections: () => new Map(rows(model.sections).map(one => [one.label, one.value])) }),
  'gantt': gantt,
  'packet': (model, config) => ({
    getPacket: () => (Array.isArray(model.rows) ? model.rows : []).map(line =>
      rows(line).map(piece => ({ ...rows(model.fields)[num(piece.field) ?? -1], start: piece.start, end: piece.end }))),
    getConfig: () => ({ ...record(config.packet), bitsPerRow: model.bitsPerRow }),
  }),
  'quadrantChart': model => ({ getQuadrantData: () => quadrantData(model) }),
  'xychart': (model, config) => ({
    getChartConfig: () => ({ chartOrientation: model.orientation ?? record(config.xyChart).chartOrientation }),
    getXYChartData: () => ({
      title: model.title,
      xAxis: { title: record(model.xAxis).title, type: record(model.xAxis).kind },
      yAxis: { title: record(model.yAxis).title },
      plots: rows(model.plots).map(plot => ({
        type: plot.kind,
        title: plot.name,
        data: rows(plot.data).map(point => [point.x, point.y]),
      })),
    }),
  }),
  'radar': model => ({
    getAxes: () => model.axes,
    getCurves: () => rows(model.curves).map(curve => ({ ...curve, entries: rows(curve.entries).map(entry => entry.value) })),
    getOptions: () => model.options,
  }),
  'sankey': model => ({ getNodes: () => model.nodes, getLinks: () => model.links }),
  'treemap': model => ({ getRoot: () => ({ name: '', children: model.roots }) }),
  'journey': model => ({ getTasks: () => rows(model.tasks).map(task => ({ ...task, task: task.name })) }),
  'sequence': sequence,
  'venn': model => ({ getSubsetData: () => model.subsets, getTextData: () => model.textNodes }),
  'wardley': model => ({ getWardleyData: () => model }),
};

/** Where the extension each Mermaid was given leaves a gantt's bars. */
const schedules = new WeakMap<PreparingMermaid, Promise<{ bars: Row[] }>>();

/**
 * Gives Mermaid the extension that reads a gantt's schedule off its layout.
 *
 * @param mermaid - The Mermaid API
 * @returns Where the extension leaves the bars of the last gantt laid out
 */
async function readSchedules(mermaid: PreparingMermaid): Promise<{ bars: Row[] }> {
  const kept: { bars: Row[] } = { bars: [] };
  await mermaid.registerPlugins?.([{
    // Of its own for every copy of the adapter on the page: Mermaid takes an
    // id once.
    id: `maidr-gantt-schedule-${Math.random().toString(36).slice(2)}`,
    postLayout: (laidOut) => {
      if (laidOut.diagram === 'gantt') {
        kept.bars = rows(record(laidOut.layout).bars);
      }
      return laidOut;
    },
  }]);
  return kept;
}

/**
 * A gantt's model with each task's dates.
 *
 * The model keeps a task as it was written -- `after a1, 10d` -- and only the
 * layout works out when that is, weekends and excluded days included. Rather
 * than repeat Mermaid's calendar, the chart is laid out once more and its
 * dates read off the layout, through the hook Mermaid gives extensions for
 * that. The hook changes nothing, and the bars are taken as soon as
 * `renderSync` returns, before any other render can run.
 *
 * @param mermaid - The Mermaid API
 * @param text - The diagram's text, already prepared
 * @param model - Its model
 * @returns The model, its tasks dated
 */
async function scheduled(mermaid: PreparingMermaid, text: string, model: Row): Promise<Row> {
  // Kept as the promise, so two gantts read at once share one registration.
  const reading = schedules.get(mermaid) ?? readSchedules(mermaid);
  schedules.set(mermaid, reading);
  const schedule = await reading;
  // Registering an extension can put the prepared diagram out of date.
  await mermaid.prepare(text);
  mermaid.renderSync?.(text);
  const byTask = new Map(schedule.bars.map(bar => [num(bar.task), bar]));
  const date = (time: unknown): Date | undefined => {
    const at = num(time);
    return at === undefined ? undefined : new Date(at);
  };
  return {
    ...model,
    tasks: rows(model.tasks).map((task, at) => ({
      ...task,
      startTime: date(byTask.get(at)?.start),
      endTime: date(byTask.get(at)?.end),
    })),
  };
}

/**
 * Whether a Mermaid parses with `prepare`, as version 13 does.
 *
 * @param mermaid - The Mermaid API
 * @returns Whether {@link prepareDiagram} can read its diagrams
 */
export function canPrepare(mermaid: MermaidApi): mermaid is PreparingMermaid {
  return typeof mermaid.prepare === 'function';
}

/**
 * Parses a diagram with Mermaid 13.
 *
 * @param mermaid - The Mermaid API
 * @param text - The diagram's text
 * @returns The diagram: its type, and a database standing in for the one an
 *   earlier Mermaid would have parsed it into
 */
export async function prepareDiagram(
  mermaid: PreparingMermaid,
  text: string,
): Promise<MermaidDiagram> {
  const { diagramType: type, config, parse } = await mermaid.prepare(text);
  const parsed = record(parse.model);
  const model = type === 'gantt' ? await scheduled(mermaid, text, parsed) : parsed;
  const standIn = Object.hasOwn(STAND_INS, type) ? STAND_INS[type](model, record(config)) : {};
  return {
    type,
    db: {
      getDiagramTitle: () => model.title,
      getAccDescription: () => model.accDescr,
      ...standIn,
    },
    text,
  };
}
