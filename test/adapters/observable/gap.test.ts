/**
 * A line broken by a gap is drawn in pieces, and the pieces are not the data
 * (#1079).
 *
 * Plot ends a line at a missing value and starts a new subpath after it, so
 * one `d` holds several. Counted together, the vertices can land back on the
 * number of samples and be read as consecutive data: a riser's corner
 * announced as a sample, and the missing value never mentioned.
 *
 * What a path skips is on the element. Plot binds a `-1` where a sample is
 * missing, so each piece is read against its own samples, and the place of the
 * missing one is announced as missing wherever the chart says where it is.
 */

import type { LinePoint, ScatterPoint } from '@type/grammar';
import { observablePlotToMaidr } from '@adapters/observable/converters';
import { describe, expect, it } from '@jest/globals';
import { TraceType } from '@type/grammar';
import { mountFixture } from './helpers';

function layersOf(key: Parameters<typeof mountFixture>[0]): { type: TraceType; data: unknown }[] {
  const { element } = mountFixture(key);
  return observablePlotToMaidr(element)?.subplots[0][0].layers ?? [];
}

/** Each line of the chart's first layer as `[x, y]` pairs. */
function linesOf(key: Parameters<typeof mountFixture>[0]): unknown[][] {
  return (layersOf(key)[0].data as LinePoint[][]).map(line => line.map(point => [point.x, point.y]));
}

describe('a series Plot broke at a gap', () => {
  it('reads the samples a step line has, and the one it lacks', () => {
    // 1, null, 3, 2 on `curve: 'step-after'`: two subpaths, four vertices, four
    // samples. The riser's corner at 3 is not a fourth sample.
    const layers = layersOf('gappyStepLine');

    expect(layers.map(layer => layer.type)).toEqual([TraceType.STEP]);
    expect(linesOf('gappyStepLine')).toEqual([[[0, 1], [1, null], [2, 3], [3, 2]]]);
  });

  it('does not take the closing edge of a broken area for a sample', () => {
    // An area fills a null `y` down to the baseline and stays in one piece, so
    // the break comes from the other axis: a row with no `t`.
    expect(linesOf('gappyStepArea')).toEqual([[[0, 1], [1, null], [2, 3], [3, 2]]]);
  });

  it('leaves the marks beside it alone', () => {
    const layers = layersOf('gappyLineWithDots');

    expect(layers.map(layer => layer.type)).toEqual([TraceType.STEP, TraceType.SCATTER]);
    expect((layers[1].data as ScatterPoint[]).map(point => [point.x, point.y]))
      .toEqual([[0, 1], [2, 3], [3, 2]]);
  });

  it('still reads a series drawn in one piece', () => {
    const layers = layersOf('stepAfterLine');

    expect(layers.map(layer => layer.type)).toEqual([TraceType.STEP]);
    expect((layers[0].data as LinePoint[][])[0].map(point => [point.x, point.y]))
      .toEqual([[0, 1], [1, 1], [2, 3], [3, 2]]);
  });

  it('names the month with no reading', () => {
    expect(linesOf('monthlyLineGap')).toEqual([[
      [Date.UTC(2024, 0, 1), 10],
      [Date.UTC(2024, 1, 1), 15],
      [Date.UTC(2024, 2, 1), null],
      [Date.UTC(2024, 3, 1), 11],
      [Date.UTC(2024, 4, 1), 16],
      [Date.UTC(2024, 5, 1), 14],
    ]]);
  });

  it('names the category with no reading', () => {
    expect(linesOf('categoryLineGap')).toEqual([[['Mon', 1], ['Tue', 4], ['Wed', null], ['Thu', 2]]]);
  });

  it('takes the place of a missing sample from another line that has it', () => {
    expect(linesOf('sharedLineGap')).toEqual([
      [[0, 1], [1, 2], [7, null], [30, 3]],
      [[0, 5], [1, 6], [7, 8], [30, 7]],
    ]);
  });

  it('makes up no place for a sample nothing locates', () => {
    // Samples at 0, 1, 7 and 30 with one missing at 12. Nothing drawn says 12.
    expect(linesOf('unevenLineGap')).toEqual([[[0, 1], [1, 2], [7, 4], [30, 3]]]);
  });
});
