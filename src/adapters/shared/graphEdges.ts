/**
 * Points every edge of a diagram at the nodes it arrives at.
 *
 * Diagrams draw edges to and from groups as well as nodes -- a subgraph, a
 * composite state, a cluster -- and draw one line for an edge that runs both
 * ways. A directed graph declares its edges node by node, so each adapter
 * that reads such a diagram shares the rules for spreading them here.
 */

/** A node, by what edges name it by. */
export interface EdgeNode {
  id: string;
  /** The group it sits in, by the group's id. */
  parent?: string;
}

/** An edge between two nodes or groups. */
export interface DrawnEdge {
  from: string;
  to: string;
  label?: string;
  /**
   * The drawn edge this is, when the diagram draws one edge that is read as
   * several: the two directions of a line drawn with no arrow, or with one at
   * each end, share one. Unique within the diagram's edges.
   */
  drawn?: string;
}

/** What feeds one node, index for index, as a directed graph declares it. */
export interface NodeInputs {
  ids: string[];
  labels: (string | null)[];
  edges: (string | null)[];
}

/**
 * Declares each edge on the nodes it arrives at.
 *
 * An edge that starts or ends on a group is drawn from the group as a whole,
 * so it is read as an edge from the nodes the group ends on, or to the nodes
 * it starts on, each declared as part of the one edge drawn.
 *
 * @param nodes - Every node
 * @param groups - Every group, by id
 * @param edges - Every edge
 * @returns What feeds each node, by the node's id
 */
export function inputsByNode(
  nodes: readonly EdgeNode[],
  groups: ReadonlyMap<string, { parent?: string }>,
  edges: readonly DrawnEdge[],
): Map<string, NodeInputs> {
  const nodeIds = new Set(nodes.map(node => node.id));

  // Every node inside each group, however deep.
  const members = new Map<string, string[]>();
  for (const node of nodes) {
    const seen = new Set<string>();
    for (let at = node.parent; at !== undefined && !seen.has(at); at = groups.get(at)?.parent) {
      seen.add(at);
      const list = members.get(at) ?? [];
      list.push(node.id);
      members.set(at, list);
    }
  }
  // Within each group, which members an edge from outside enters on (those
  // nothing inside the group feeds) and which it leaves from (those that
  // feed nothing inside it): entering a composite state is entering its
  // initial states, and an edge out of a subgraph leaves from its last step.
  // A group that ends in a loop has no member feeding nothing: an edge out
  // of it leaves from every member something inside leads to, never from
  // the initial state only an edge from outside enters. Likewise an edge
  // into a group that starts in a loop enters every member leading on
  // inside, never its final state.
  const inner = edges.filter(edge => nodeIds.has(edge.from) && nodeIds.has(edge.to));
  const boundary = (group: string, side: 'entry' | 'exit'): string[] => {
    const inside = new Set(members.get(group) ?? []);
    // Whether an edge between two members arrives at this one, or leaves it.
    const linked = (id: string, arriving: boolean): boolean => inner.some(edge => inside.has(edge.from)
      && inside.has(edge.to) && edge.from !== edge.to && (arriving ? edge.to === id : edge.from === id));
    const open = [...inside].filter(id => !linked(id, side === 'entry'));
    return open.length > 0 ? open : [...inside].filter(id => linked(id, side === 'exit'));
  };
  const ends = (id: string, side: 'entry' | 'exit'): string[] =>
    nodeIds.has(id) ? [id] : boundary(id, side);

  // Each edge declared once per pair of nodes it joins. An edge declared
  // more than once -- to or from a group, which it enters or leaves at
  // several nodes -- and one the converter says is part of another, is
  // tagged with the edge it is drawn as, so the description counts it once.
  const inputs = new Map<string, { ids: string[]; labels: (string | null)[]; edges: (string | null)[] }>();
  edges.forEach((edge, at) => {
    const pairs = ends(edge.from, 'exit').flatMap(from => ends(edge.to, 'entry').map(to => [from, to] as const));
    const drawn = edge.drawn !== undefined ? `drawn-${edge.drawn}` : pairs.length > 1 ? `edge-${at}` : null;
    for (const [from, to] of pairs) {
      const entry = inputs.get(to) ?? { ids: [], labels: [], edges: [] };
      entry.ids.push(from);
      entry.labels.push(edge.label?.trim() || null);
      entry.edges.push(drawn);
      inputs.set(to, entry);
    }
  });
  return inputs;
}
