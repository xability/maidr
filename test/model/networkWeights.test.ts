import type { NetworkTrace } from '@model/network';
import type { MaidrLayer, NetworkPoint } from '@type/grammar';
import type { NonEmptyTraceState } from '@type/state';
import { describe, expect, test } from '@jest/globals';
import { TraceFactory } from '@model/factory';
import { TraceType } from '@type/grammar';

/**
 * An epistemic network of four codes, every one linked to every other, as
 * such a network usually is: the degree is 3 everywhere and says nothing,
 * and the weights are the chart.
 *
 * Totals: Data 0.9, Design 0.8, Client 0.6, Collab 0.3.
 */
const CODES: NetworkPoint[] = [
  { source: 'Data', target: 'Design', weight: 0.5 },
  { source: 'Data', target: 'Client', weight: 0.3 },
  { source: 'Data', target: 'Collab', weight: 0.1 },
  { source: 'Design', target: 'Client', weight: 0.2 },
  { source: 'Design', target: 'Collab', weight: 0.1 },
  { source: 'Client', target: 'Collab', weight: 0.1 },
];

/**
 * Create a network layer for model-only tests.
 * @param data The links the layer carries
 * @param axes The layer's axes
 * @returns Network layer definition
 */
function createLayer(data: NetworkPoint[], axes: MaidrLayer['axes'] = {}): MaidrLayer {
  return { id: 'weighted-network', type: TraceType.NETWORK, title: 'Codes', axes, data };
}

/**
 * Read the trace's current state, asserting it is a populated one.
 * @param trace The trace to read
 * @returns The non-empty trace state
 */
function nonEmptyState(trace: NetworkTrace): NonEmptyTraceState {
  const state = trace.state;
  if (state.empty) {
    throw new Error('Expected a non-empty trace state');
  }
  return state;
}

/**
 * Build a network trace sitting on its first node.
 * @param data The links the layer carries
 * @param axes The layer's axes
 * @returns The entered trace
 */
function network(data: NetworkPoint[] = CODES, axes: MaidrLayer['axes'] = {}): NetworkTrace {
  const trace = TraceFactory.create(createLayer(data, axes)) as NetworkTrace;
  trace.moveOnce('FORWARD');
  return trace;
}

/**
 * The names the arrows walk, left to right, in the current group.
 * @param trace The entered trace
 * @returns Each node's name in walk order
 */
function walk(trace: NetworkTrace): string[] {
  const names = [String(nonEmptyState(trace).text.main.value)];
  while (trace.moveOnce('FORWARD')) {
    names.push(String(nonEmptyState(trace).text.main.value));
  }
  return names;
}

describe('NetworkTrace link weights', () => {
  test('orders a group by total link weight where every degree is alike', () => {
    expect(walk(network())).toEqual(['Data', 'Design', 'Client', 'Collab']);
  });

  test('reads a node by its total link weight, and says the count after it', () => {
    const { text } = nonEmptyState(network());
    expect(text.cross).toEqual({ label: 'Total link weight', value: 0.9 });
    expect(text.asides).toEqual([
      { label: 'Links', value: '3', terse: 'Links 3' },
      {
        label: 'Linked to',
        value: 'Design 0.5, Client 0.3, Collab 0.1',
        terse: 'linked to Design 0.5, Client 0.3, Collab 0.1',
      },
    ]);
  });

  test('sums without binary noise', () => {
    const trace = network([
      { source: 'a', target: 'b', weight: 0.1 },
      { source: 'a', target: 'c', weight: 0.2 },
    ]);
    expect(nonEmptyState(trace).text.cross?.value).toBe(0.3);
  });

  test('plays the total, scaled against the whole chart', () => {
    const { audio } = nonEmptyState(network());
    expect(audio.freq).toEqual({ min: 0.3, max: 0.9, raw: 0.9 });
  });

  test('names the weight and the total after the z axis', () => {
    const trace = network(CODES, { z: { label: 'Connection strength' } });
    const { text } = nonEmptyState(trace);
    expect(text.cross?.label).toBe('Total Connection strength');
    trace.moveToRotorFilter('links', 'right');
    expect(nonEmptyState(trace).text.asides?.[0]).toEqual({
      label: 'Connection strength',
      value: '0.5 with Data',
      terse: '0.5 with Data',
    });
  });

  test('walks a node\'s links strongest first and says each link\'s weight', () => {
    const trace = network();
    const heard: string[] = [];
    while (trace.moveToRotorFilter('links', 'right')) {
      const { text } = nonEmptyState(trace);
      heard.push(`${String(text.main.value)}: ${text.asides?.[0]?.value}`);
    }
    expect(heard).toEqual([
      'Design: 0.5 with Data',
      'Client: 0.3 with Data',
      'Collab: 0.1 with Data',
    ]);
  });

  test('drops the walked link once an arrow moves the cursor', () => {
    const trace = network();
    trace.moveToRotorFilter('links', 'right');
    trace.moveOnce('FORWARD');
    expect(nonEmptyState(trace).text.asides?.[0]?.label).toBe('Links');
  });

  test('orders and sums a difference network by size, and keeps each sign', () => {
    const trace = network([
      { source: 'Data', target: 'Design', weight: -0.4 },
      { source: 'Data', target: 'Client', weight: 0.1 },
      { source: 'Design', target: 'Client', weight: 0.2 },
    ]);
    // Design 0.6, Data 0.5, Client 0.3.
    expect(walk(trace)).toEqual(['Design', 'Data', 'Client']);
    trace.moveToExtreme('BACKWARD');
    const { text } = nonEmptyState(trace);
    expect(text.cross?.value).toBe(0.6);
    expect(text.asides?.[1]?.value).toBe('Data -0.4, Client 0.2');
  });

  test('announces a link that declares no weight without one', () => {
    const trace = network([
      { source: 'a', target: 'b', weight: 2 },
      { source: 'a', target: 'c' },
      { source: 'a', target: 'd', weight: Number.NaN },
    ]);
    const { text } = nonEmptyState(trace);
    expect(text.cross?.value).toBe(2);
    expect(text.asides?.[1]?.value).toBe('b 2, c, d');
  });

  test('takes a pair declared twice from its first declaration', () => {
    const trace = network([
      { source: 'a', target: 'b', weight: 2 },
      { source: 'b', target: 'a', weight: 5 },
    ]);
    expect(nonEmptyState(trace).text.cross?.value).toBe(2);
  });

  test('keeps the weight of a pair whose first declaration has none', () => {
    const trace = network([
      { source: 'a', target: 'b' },
      { source: 'b', target: 'a', weight: 5 },
    ]);
    const { text } = nonEmptyState(trace);
    expect(text.cross?.value).toBe(5);
    expect(text.asides?.[1]?.value).toBe('b 5');
  });

  test('leaves a chart with no weights reading by degree', () => {
    const trace = network([
      { source: 'a', target: 'b' },
      { source: 'a', target: 'c' },
      { source: 'd', target: 'd', weight: 3 },
    ]);
    const { text, audio } = nonEmptyState(trace);
    expect(text.cross).toEqual({ label: 'Links', value: 2 });
    expect(audio.freq.raw).toBe(2);
    expect(text.asides?.[0]?.value).toBe('b, c');
  });

  test('describes the weights, the strongest links and the totals', () => {
    const { stats, dataTable } = network().description;
    const byLabel = new Map(stats.map(stat => [stat.label, stat.value]));
    expect(byLabel.get('Link weight')).toBe('0.1 to 0.5');
    expect(byLabel.get('Strongest links')).toBe(
      'Data and Design 0.5, Data and Client 0.3, Design and Client 0.2, '
      + 'Data and Collab 0.1, Design and Collab 0.1',
    );
    expect(byLabel.get('Total link weight')).toBe('0.3 to 0.9');
    expect(dataTable?.headers).toEqual(['Node', 'Total link weight', 'Links', 'Linked to']);
    expect(dataTable?.rows[0]).toEqual(['Data', 0.9, 3, 'Design 0.5, Client 0.3, Collab 0.1']);
    expect(dataTable?.columnAxes).toEqual(['x', 'y', undefined, undefined]);
  });

  test('lists nodes with their totals and offers a sort by them', () => {
    const list = network().getObjectList();
    expect(list?.objects[0].value).toEqual({ label: 'Total link weight', value: 0.9, axis: 'y' });
    expect(list?.measures.map(measure => measure.id)).toEqual(['strength']);
    expect(list?.objects[0].measures).toEqual({ degree: 3, strength: 0.9 });
  });

  test('takes ] and [ to the strongest and the weakest node', () => {
    const targets = network().getExtremaTargets();
    expect(targets.map(target => [target.type, target.segment, target.value])).toEqual([
      ['max', 'Data', 0.9],
      ['min', 'Collab', 0.3],
    ]);
  });
});
