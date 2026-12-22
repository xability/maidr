import type { NetworkTrace } from '@model/network';
import type { MaidrLayer, NetworkNodePoint, NetworkPoint } from '@type/grammar';
import type { NonEmptyTraceState } from '@type/state';
import { describe, expect, test } from '@jest/globals';
import { TraceFactory } from '@model/factory';
import { TraceType } from '@type/grammar';

const LINKS: NetworkPoint[] = [
  { source: 'Ada', target: 'Grace', label: 'colleague' },
  { source: 'Ada', target: 'Alan' },
];

const NODES: NetworkNodePoint[] = [
  { name: 'Emmy' },
  { name: 'Ada', attributes: { Role: 'Author', Born: 1815, Active: false } },
  { name: 'Grace', attributes: { Role: 'Author', Born: 1906 } },
  { name: 'Alan', attributes: { Role: 'Editor' } },
];

/**
 * Build a network trace.
 * @param data The links the layer carries
 * @param nodes The nodes it lists beside them
 * @returns The trace, not yet entered
 */
function build(data: NetworkPoint[] = LINKS, nodes?: NetworkNodePoint[]): NetworkTrace {
  const layer: MaidrLayer = { id: 'network-nodes', type: TraceType.NETWORK, axes: {}, data, nodes };
  return TraceFactory.create(layer) as NetworkTrace;
}

/**
 * What the trace says at the cursor.
 * @param trace The trace to read
 * @returns The node, its degree, and each aside by label
 */
function said(trace: NetworkTrace): { node: unknown; links: unknown; asides: Record<string, unknown> } {
  const state = trace.state as NonEmptyTraceState;
  expect(state.empty).toBe(false);
  return {
    node: state.text.main.value,
    links: state.text.cross?.value,
    asides: Object.fromEntries((state.text.asides ?? []).map(({ label, value }) => [label, value])),
  };
}

/**
 * A stat of the description.
 * @param trace The trace to describe
 * @param label The stat's label
 * @returns Its value, or undefined when it is not listed
 */
function stat(trace: NetworkTrace, label: string): unknown {
  return trace.description.stats.find(one => one.label === label)?.value;
}

describe('a node the links do not name', () => {
  test('is a node of its own with no links, and no self link', () => {
    const trace = build(LINKS, NODES);

    expect(stat(trace, 'Number of nodes')).toBe(4);
    expect(stat(trace, 'Number of links')).toBe(2);
    expect(stat(trace, 'Unconnected')).toBe('1: Emmy');
    expect(stat(trace, 'Self links')).toBeUndefined();
  });

  test('is reached by the arrows, after the linked groups', () => {
    const trace = build(LINKS, NODES);
    trace.moveOnce('FORWARD');
    expect(said(trace).node).toBe('Ada');

    trace.moveOnce('UPWARD');
    expect(said(trace)).toMatchObject({ node: 'Emmy', links: 0 });
  });

  test('may be all there is', () => {
    const trace = build([], [{ name: 'Emmy' }, { name: 7 }]);
    trace.moveOnce('FORWARD');

    expect(said(trace)).toMatchObject({ node: 'Emmy', links: 0 });
    expect(stat(trace, 'Number of nodes')).toBe(2);
  });

  test('listing a node a link names adds no second node', () => {
    const trace = build([{ source: 1, target: 2 }], [{ name: '1' }, { name: 2 }]);

    expect(stat(trace, 'Number of nodes')).toBe(2);
  });
});

describe('a node\'s attributes', () => {
  test('are announced in declared order, after its links', () => {
    const trace = build(LINKS, NODES);
    trace.moveOnce('FORWARD');

    const { asides } = said(trace);
    expect(Object.entries(asides).slice(-3)).toEqual([['Role', 'Author'], ['Born', '1815'], ['Active', 'false']]);
  });

  test('are a column each in the description, blank where not declared', () => {
    const { dataTable } = build(LINKS, NODES).description;

    expect(dataTable.headers.slice(-3)).toEqual(['Role', 'Born', 'Active']);
    expect(dataTable.columnAxes).toHaveLength(dataTable.headers.length);
    expect(dataTable.rows.map(row => [row[0], ...row.slice(-3)])).toEqual([
      ['Ada', 'Author', '1815', 'false'],
      ['Grace', 'Author', '1906', ''],
      ['Alan', 'Editor', '', ''],
      ['Emmy', '', '', ''],
    ]);
  });

  test('sort the object list by a number and narrow it by a shared value', () => {
    const list = build(LINKS, NODES).getObjectList();

    expect(list?.measures.map(one => one.label)).toContain('Born');
    const filter = list?.filters.find(one => one.label.includes('Author'));
    expect(filter).toBeDefined();
    expect(list?.objects.filter(one => one.groups.includes(filter?.id ?? '')).map(one => one.label))
      .toEqual(['Ada', 'Grace']);
    // One node alone has it, so there is nothing to narrow the list to.
    expect(list?.filters.some(one => one.label.includes('Editor'))).toBe(false);
  });
});

describe('a link\'s label', () => {
  test('follows the name of the node at its other end', () => {
    const trace = build();
    trace.moveOnce('FORWARD');

    expect(said(trace).asides['Linked to']).toBe('Grace (colleague), Alan');
    expect(trace.description.dataTable.rows.map(row => row[row.length - 1]))
      .toEqual(['Grace (colleague), Alan', 'Ada (colleague)', 'Ada']);
  });

  test('is said on the step along that link', () => {
    const trace = build();
    trace.moveOnce('FORWARD');

    trace.moveToRotorFilter('links', 'right');
    expect(said(trace)).toMatchObject({ node: 'Grace', asides: { Link: '1 of 2 from Ada (colleague)' } });
    trace.moveToRotorFilter('links', 'right');
    expect(said(trace)).toMatchObject({ node: 'Alan', asides: { Link: '2 of 2 from Ada' } });
  });

  test('comes after the link\'s weight', () => {
    const trace = build([{ source: 'Ada', target: 'Grace', weight: 0.5, label: 'colleague' }]);
    trace.moveOnce('FORWARD');

    expect(said(trace).asides['Linked to']).toBe('Grace 0.5 (colleague)');
  });

  test('is kept once each where a pair is declared more than once', () => {
    const trace = build([
      { source: 'Ada', target: 'Grace', label: 'colleague' },
      { source: 'Grace', target: 'Ada', label: 'colleague' },
      { source: 'Ada', target: 'Grace', label: 'friend' },
      { source: 'Ada', target: 'Grace', label: ' ' },
    ]);
    trace.moveOnce('FORWARD');

    expect(said(trace).asides['Linked to']).toBe('Grace (colleague, friend)');
  });
});
