import type { AxisConfig, MaidrLayer } from '@type/grammar';
import { describe, expect, test } from '@jest/globals';
import { ScatterTrace } from '@model/scatter';
import { TraceType } from '@type/grammar';

/**
 * The grid's reading only checked that the six grid values were present,
 * never that they described a grid. A `tickStep` of `0` over a positive range
 * made `computeGridSteps` compute `Infinity` bins and push bin objects until
 * the tab ran out of memory -- inside the constructor, so `new Figure(...)`
 * never returned and there was nothing to catch. A negative step or an
 * inverted range produced the opposite: zero bins, and a grid mode that was
 * advertised but had no cell to enter.
 *
 * The Plotly extractor rejects a non-positive step before it reaches here,
 * but hand-authored JSON and other producers construct the trace directly.
 *
 * A scatter whose axes describe no grid is cut from its points instead.
 */
function scatterLayer(x: AxisConfig, y: AxisConfig): MaidrLayer {
  return {
    id: 'grid-tick-step-layer',
    type: TraceType.SCATTER,
    title: 'Grid tick step',
    axes: { x, y },
    data: [{ x: 1, y: 1 }, { x: 3, y: 3 }],
  };
}

describe('a scatter grid config that does not describe a grid', () => {
  test.each([
    ['a zero x tick step', { min: 0, max: 4, tickStep: 0 }, { min: 0, max: 4, tickStep: 2 }],
    ['a zero y tick step', { min: 0, max: 4, tickStep: 2 }, { min: 0, max: 4, tickStep: 0 }],
    ['a negative tick step', { min: 0, max: 4, tickStep: -2 }, { min: 0, max: 4, tickStep: 2 }],
    ['a non-finite tick step', { min: 0, max: 4, tickStep: Number.POSITIVE_INFINITY }, { min: 0, max: 4, tickStep: 2 }],
    ['a NaN tick step', { min: 0, max: 4, tickStep: Number.NaN }, { min: 0, max: 4, tickStep: 2 }],
    ['a tick step asking for billions of bins', { min: 0, max: 4, tickStep: 1e-9 }, { min: 0, max: 4, tickStep: 2 }],
    // Each axis is inside the per-axis bound; their product is not, and the
    // product is what the grid allocates.
    ['two axes that multiply into a grid too large to build', { min: 0, max: 10_000, tickStep: 1 }, { min: 0, max: 10_000, tickStep: 1 }],
    // One cell over the cap, so the comparison itself is pinned rather than
    // bracketed: 1000 x 101 against the 1000 x 100 accepted below.
    ['a grid one row past the cap', { min: 0, max: 1000, tickStep: 1 }, { min: 0, max: 101, tickStep: 1 }],
    ['an inverted range', { min: 4, max: 0, tickStep: 2 }, { min: 0, max: 4, tickStep: 2 }],
    ['a collapsed range', { min: 2, max: 2, tickStep: 2 }, { min: 0, max: 4, tickStep: 2 }],
    // The bin count rounds (1 / 5) down to zero, leaving a grid with no cell
    // to enter.
    ['a y tick step wider than twice the range', { min: 0, max: 10, tickStep: 2 }, { min: 0, max: 1, tickStep: 5 }],
    ['an x tick step wider than twice the range', { min: 0, max: 1, tickStep: 5 }, { min: 0, max: 10, tickStep: 2 }],
  ])('%s is cut from the points instead', (_name, x, y) => {
    const trace = new ScatterTrace(scatterLayer({ label: 'X', ...x }, { label: 'Y', ...y }));

    expect(trace.getGridDimensions()).toEqual({ rows: 5, cols: 5 });
    expect(trace.state.empty).toBe(false);
  });

  test('a grid at exactly the cap is built', () => {
    // 1000 x 100 = 100,000 cells, the largest grid the cap admits: far more
    // than a reader would walk, and still built, so the cap turns away only
    // what would freeze the tab. Paired with the one-row-larger rejection
    // above, this pins the comparison rather than bracketing it.
    const trace = new ScatterTrace(scatterLayer(
      { label: 'X', min: 0, max: 1000, tickStep: 1 },
      { label: 'Y', min: 0, max: 100, tickStep: 1 },
    ));

    expect(trace.supportsGridMode()).toBe(true);
    expect(trace.getGridDimensions()).toEqual({ rows: 100, cols: 1000 });
  });

  test('a well-formed config still builds the grid', () => {
    const trace = new ScatterTrace(scatterLayer(
      { label: 'X', min: 0, max: 4, tickStep: 2 },
      { label: 'Y', min: 0, max: 4, tickStep: 2 },
    ));

    expect(trace.supportsGridMode()).toBe(true);
    expect(trace.getGridDimensions()).toEqual({ rows: 2, cols: 2 });
  });
});
