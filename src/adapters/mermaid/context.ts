/**
 * What each Mermaid diagram draws around the marks its reading is paired
 * with: the arrows between its boxes, the lifelines its messages run between.
 *
 * A reader hears these -- `To is Ship (yes)` -- but on a tactile display they
 * have to be drawn, or a flowchart arrives as loose boxes with nothing to say
 * which leads where.
 */

import type { MaidrLayer } from '@type/grammar';
import { TraceType } from '@type/grammar';
import { cssEscape } from '../shared/selectorUtil';

/**
 * The edges of a diagram Mermaid lays out with its unified renderer. Not the
 * ones it lays out and does not draw, nor those tying a note to its box,
 * which lead to a note that is read with the box rather than shown. Mermaid 13
 * groups an edge with its arrowheads, drawn as shapes of their own, and with
 * an entity's crow's feet, which say how many and point nowhere.
 */
const EDGES = '.edgePaths path:not(.edge-thickness-invisible, .edge-thickness-invisible > *, .note-edge, .note-edge > *, [id*="edgeNote"], g.marker > *)';

/** What is drawn around the marks, by diagram type and the layer read from it. */
const CONTEXT: Record<string, Partial<Record<TraceType, string[]>>> = {
  'flowchart': { [TraceType.DIRECTED_GRAPH]: [EDGES] },
  'flowchart-v2': { [TraceType.DIRECTED_GRAPH]: [EDGES] },
  'flowchart-elk': { [TraceType.DIRECTED_GRAPH]: [EDGES] },
  'graph': { [TraceType.DIRECTED_GRAPH]: [EDGES] },
  'swimlane': { [TraceType.DIRECTED_GRAPH]: [EDGES] },
  'agentflow': { [TraceType.DIRECTED_GRAPH]: [EDGES] },
  'stateDiagram': { [TraceType.DIRECTED_GRAPH]: [EDGES] },
  'state': { [TraceType.DIRECTED_GRAPH]: [EDGES] },
  'classDiagram': { [TraceType.DIRECTED_GRAPH]: [EDGES] },
  'class': { [TraceType.DIRECTED_GRAPH]: [EDGES] },
  'er': { [TraceType.DIRECTED_GRAPH]: [EDGES] },
  'requirement': { [TraceType.DIRECTED_GRAPH]: [EDGES] },
  'usecase': { [TraceType.DIRECTED_GRAPH]: [EDGES] },
  'c4': { [TraceType.DIRECTED_GRAPH]: ['line[marker-end]', 'path[marker-end]', '.c4-relation > path'] },
  'block': { [TraceType.DIRECTED_GRAPH]: ['path.flowchart-link', 'path.marker'] },
  'architecture': { [TraceType.DIRECTED_GRAPH]: ['path.edge', 'polygon.arrow'] },
  'gitGraph': { [TraceType.DIRECTED_GRAPH]: ['.commit-arrows path'] },
  'eventmodeling': { [TraceType.DIRECTED_GRAPH]: ['path.em-relation', 'path.em-relation + polygon'] },
  'mindmap': { [TraceType.TREE]: [EDGES, '.mindmap-edges path'] },
  'ishikawa': { [TraceType.TREE]: ['line.ishikawa-spine', 'line.ishikawa-branch'] },
  'treeView': { [TraceType.TREE]: ['line.treeView-node-line'] },
  'timeline': { [TraceType.TREE]: ['.lineWrapper line', '.lineWrapper path.arrowhead'] },
  'cynefin': {
    [TraceType.TREE]: ['path.cynefinBoundary', 'path.cynefinCliff', 'path.cynefinConfusion'],
    [TraceType.DIRECTED_GRAPH]: ['path.cynefinArrowLine', 'path.cynefinArrowHead'],
  },
  'wardley': { [TraceType.DIRECTED_GRAPH]: ['line.wardley-link'] },
  'quadrantChart': { [TraceType.SCATTER]: ['.border line'] },
  'sequence': { [TraceType.SEQUENCE]: ['line.actor-line', 'rect.actor', '.actor-man line', '.actor-man circle', '.message > .arrowhead'] },
  'zenuml': {
    [TraceType.SEQUENCE]: ['line.lifeline', 'rect.participant-box', 'line.zenuml-lifeline', 'rect.zenuml-actor-box', '.zenuml-arrowhead path'],
  },
};

/**
 * A layer with what its diagram draws around its marks, where the drawing
 * holds any of it.
 *
 * @param layer - The layer
 * @param type - The diagram's type, as Mermaid detects it
 * @param svg - The diagram
 * @returns The layer, naming what is drawn around it
 */
export function withContext(layer: MaidrLayer, type: string, svg: SVGSVGElement): MaidrLayer {
  const drawn = (CONTEXT[type]?.[layer.type] ?? []).filter(selector => svg.querySelector(selector) !== null);
  return drawn.length === 0
    ? layer
    : { ...layer, contextSelectors: drawn.map(selector => `#${cssEscape(svg.id)} ${selector}`) };
}
