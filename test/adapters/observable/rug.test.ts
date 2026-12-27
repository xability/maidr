/**
 * Marks that place observations along one axis and say nothing else.
 */

import { observablePlotToMaidr } from '@adapters/observable/converters';
import { describe, expect, it } from '@jest/globals';
import { TraceType } from '@type/grammar';
import { mountFixture } from './helpers';

describe('observations along one axis', () => {
  it.each([
    { key: 'dodgedDots', values: [1, 1, 2, 5] },
    { key: 'loneTicks', values: [1, 2, 2, 5] },
    { key: 'rulePositions', values: [1, 2, 2, 5] },
  ])('reads $key as a rug', ({ key, values }) => {
    const { element, document } = mountFixture(key);
    const layers = observablePlotToMaidr(element)?.subplots[0][0].layers ?? [];

    expect(layers.map(layer => layer.type)).toEqual([TraceType.RUG]);
    expect(layers[0].data).toEqual(values.map(x => ({ x })));
    const drawn = (layers[0].selectors as string[]).map(selector => document.querySelector(selector));
    expect(new Set(drawn).size).toBe(values.length);
    expect(drawn).not.toContain(null);
  });

  it('does not take a scatter for one when its other axis cannot be read', () => {
    // The y axis is there, on a scale too bent to fit from its ticks. Read as
    // a rug the chart lost half of every point without a word about it.
    expect(observablePlotToMaidr(mountFixture('logAxis', false).element)).toBeNull();
  });
});
