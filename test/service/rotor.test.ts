import type { Context } from '@model/context';
import type { NotificationService } from '@service/notification';
import type { TextService } from '@service/text';
import type { HeatmapData, MaidrLayer, ScatterPoint } from '@type/grammar';
import { describe, expect, jest, test } from '@jest/globals';
import { TraceFactory } from '@model/factory';
import { Heatmap } from '@model/heatmap';
import { LineTrace } from '@model/line';
import { ScatterTrace } from '@model/scatter';
import { RotorNavigationService } from '@service/rotor';
import { TraceType } from '@type/grammar';
import { t } from '@util/i18n';

/**
 * Build a minimal multiline layer suitable for a LineTrace unit test.
 * @param data Multiline data points for the trace
 * @returns Line layer definition
 */
function createLineLayer(data: MaidrLayer['data']): MaidrLayer {
  return {
    id: 'rotor-test-line-layer',
    type: TraceType.LINE,
    title: 'Rotor test layer',
    axes: { x: { label: 'X' }, y: { label: 'Y' } },
    data,
  };
}

/**
 * Create a trace whose row 0 has point intersections with the other two lines
 * at col 1 and col 3. Used to exercise rotor intersection dispatch.
 * @returns LineTrace with a known intersection layout
 */
function createTraceWithIntersections(): LineTrace {
  return new LineTrace(createLineLayer([
    [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
      { x: 2, y: 2 },
      { x: 3, y: 3 },
    ],
    [
      { x: 0, y: 2 },
      { x: 1, y: 1 },
      { x: 2, y: 0 },
      { x: 3, y: 3 },
    ],
  ]));
}

/**
 * Build a scatter layer with arbitrary points for rotor tests.
 */
function createScatterLayer(data: ScatterPoint[]): MaidrLayer {
  return {
    id: 'rotor-test-scatter-layer',
    type: TraceType.SCATTER,
    title: 'Rotor test scatter',
    axes: { x: { label: 'X' }, y: { label: 'Y' } },
    data,
  };
}

/**
 * Scatter with at least one x-column that stacks multiple y values, which is
 * the capability gate for INTERSECTION_MODE.
 */
function createScatterTraceWithStack(): ScatterTrace {
  return new ScatterTrace(createScatterLayer([
    { x: 0, y: 1 },
    { x: 0, y: 2 },
    { x: 0, y: 3 },
    { x: 1, y: 5 },
  ]));
}

/**
 * Scatter where every x is unique. INTERSECTION_MODE should be hidden from
 * the rotor cycle here — there is nothing to navigate within.
 */
function createScatterTraceWithoutStack(): ScatterTrace {
  return new ScatterTrace(createScatterLayer([
    { x: 0, y: 1 },
    { x: 1, y: 2 },
    { x: 2, y: 3 },
  ]));
}

/**
 * Minimal Context stub exposing only what RotorNavigationService touches.
 * @param active The active plot/trace returned by context.active
 * @returns A Context-shaped object sufficient for these tests
 */
function createMockContext(active: unknown): Context {
  return {
    active,
    setRotorEnabled: jest.fn(),
    setStartsInGrid: jest.fn(),
    gridCell: null,
  } as unknown as Context;
}

/**
 * Minimal TextService stub exposing isOff/isTerse.
 * @param options Toggle flags to control message formatting
 * @param options.off When true, isOff() returns true (suppresses messages)
 * @param options.terse When true, isTerse() returns true (short phrasing)
 * @returns A TextService-shaped object sufficient for these tests
 */
function createMockTextService(options: { off?: boolean; terse?: boolean } = {}): TextService {
  return {
    isOff: () => options.off ?? false,
    isTerse: () => options.terse ?? false,
  } as unknown as TextService;
}

/**
 * Minimal NotificationService stub. Returns a jest mock for notify so tests
 * can verify it was called (the alert-region re-mount path depends on it).
 * @returns A NotificationService-shaped object whose notify is a jest mock
 */
function createMockNotificationService(): NotificationService {
  return {
    notify: jest.fn(),
  } as unknown as NotificationService;
}

/**
 * Advance the rotor until getMode() returns the target mode name.
 * @param service The rotor service to cycle
 * @param target Expected mode name
 * @param max Safety cap on iteration count
 */
function cycleTo(service: RotorNavigationService, target: string, max = 10): void {
  for (let i = 0; i < max; i++) {
    if (service.getMode() === target) {
      return;
    }
    service.moveToNextRotorUnit();
  }
  throw new Error(`Rotor did not reach mode "${target}"`);
}

describe('RotorNavigationService intersection dispatch', () => {
  test('moveRight in intersection mode advances to next point intersection', () => {
    const trace = createTraceWithIntersections();
    trace.col = 0;
    const service = new RotorNavigationService(
      createMockContext(trace),
      createMockTextService(),
      createMockNotificationService(),
    );

    cycleTo(service, t('rotor.intersectionMode'));

    expect(service.moveRight()).toBeNull();
    expect(trace.col).toBe(1);
  });

  test('moveLeft in intersection mode retreats to previous point intersection', () => {
    const trace = createTraceWithIntersections();
    trace.col = 3;
    const service = new RotorNavigationService(
      createMockContext(trace),
      createMockTextService(),
      createMockNotificationService(),
    );

    cycleTo(service, t('rotor.intersectionMode'));

    expect(service.moveLeft()).toBeNull();
    expect(trace.col).toBe(1);
  });

  test('moveRight at the last intersection returns a bound message', () => {
    const trace = createTraceWithIntersections();
    trace.col = 3;
    const service = new RotorNavigationService(
      createMockContext(trace),
      createMockTextService(),
      createMockNotificationService(),
    );
    cycleTo(service, t('rotor.intersectionMode'));

    const result = service.moveRight();

    expect(result).not.toBeNull();
    expect(result).toMatch(/No intersection/i);
    expect(result).toMatch(/right/i);
    expect(trace.col).toBe(3);
  });

  test('moveUp in intersection mode returns the vertical-unavailable message', () => {
    const trace = createTraceWithIntersections();
    const service = new RotorNavigationService(
      createMockContext(trace),
      createMockTextService(),
      createMockNotificationService(),
    );
    cycleTo(service, t('rotor.intersectionMode'));

    const result = service.moveUp();

    expect(result).not.toBeNull();
    expect(result).toMatch(/intersection (?:point )?mode/i);
  });

  test('moveDown in intersection mode returns the vertical-unavailable message', () => {
    const trace = createTraceWithIntersections();
    const service = new RotorNavigationService(
      createMockContext(trace),
      createMockTextService(),
      createMockNotificationService(),
    );
    cycleTo(service, t('rotor.intersectionMode'));

    const result = service.moveDown();

    expect(result).not.toBeNull();
    expect(result).toMatch(/intersection (?:point )?mode/i);
  });

  test('terse text mode yields terse bound phrasing', () => {
    const trace = createTraceWithIntersections();
    trace.col = 3;
    const service = new RotorNavigationService(
      createMockContext(trace),
      createMockTextService({ terse: true }),
      createMockNotificationService(),
    );
    cycleTo(service, t('rotor.intersectionMode'));

    expect(service.moveRight()).toBe('No intersection to the right');
  });

  test('text-off mode suppresses messages', () => {
    const trace = createTraceWithIntersections();
    trace.col = 3;
    const service = new RotorNavigationService(
      createMockContext(trace),
      createMockTextService({ off: true }),
      createMockNotificationService(),
    );
    cycleTo(service, t('rotor.intersectionMode'));

    expect(service.moveRight()).toBe('');
  });

  test('intersection bound and vertical-unavailable paths route through notification.notify (SR re-announce)', () => {
    // Regression: aria-live regions only re-announce when their content
    // changes. The text alert region in Text.tsx is keyed by a revision
    // counter that increments every time TextViewModel receives a notify
    // event, so identical messages still re-mount and re-announce. The
    // rotor area is plain aria-live with no key, so messages dispatched
    // only there announce once and stay silent on repeat presses. The
    // intersection paths must therefore push the message through
    // notification.notify too — this test asserts that wiring exists.
    const trace = createTraceWithIntersections();
    trace.col = 3; // at the last point intersection
    const notification = createMockNotificationService();
    const service = new RotorNavigationService(
      createMockContext(trace),
      createMockTextService(),
      notification,
    );
    cycleTo(service, t('rotor.intersectionMode'));

    // Right at boundary -> bound message goes through notify.
    service.moveRight();
    expect(notification.notify).toHaveBeenCalledWith(
      expect.stringMatching(/No intersection.*right/i),
    );

    // Up in intersection mode -> vertical-unavailable goes through notify.
    service.moveUp();
    expect(notification.notify).toHaveBeenCalledWith(
      expect.stringMatching(/intersection.*mode/i),
    );

    // Repeated identical hits must each call notify, so the alert region
    // remounts each time and the SR re-announces.
    const callsBefore = (notification.notify as jest.Mock).mock.calls.length;
    service.moveUp();
    service.moveUp();
    expect((notification.notify as jest.Mock).mock.calls.length).toBe(callsBefore + 2);
  });

  test('moveRight in intersection mode advances within the current scatter stack', () => {
    // The scatter analogue of line intersection: arriving on an x-column
    // with multiple stacked y values, left/right step through them. The
    // rotor must route arrow keys to moveToNextIntersection just like it
    // does for lines.
    const trace = createScatterTraceWithStack();
    trace.col = 0; // First x-column, which has the stacked points.
    const service = new RotorNavigationService(
      createMockContext(trace),
      createMockTextService(),
      createMockNotificationService(),
    );
    cycleTo(service, t('rotor.intersectionMode'));

    expect(service.moveRight()).toBeNull();
    expect(service.moveRight()).toBeNull();
    // Stack at x=0 has 3 ys; we started at index 0 and stepped twice.
    // Next press should hit the bound.
    expect(service.moveRight()).not.toBeNull();
  });

  test('moveLeft at the bottom of the scatter stack returns a bound message', () => {
    const trace = createScatterTraceWithStack();
    trace.col = 0;
    const service = new RotorNavigationService(
      createMockContext(trace),
      createMockTextService(),
      createMockNotificationService(),
    );
    cycleTo(service, t('rotor.intersectionMode'));

    const result = service.moveLeft();
    expect(result).not.toBeNull();
    expect(result).toMatch(/No intersection.*left/i);
  });

  test('INTERSECTION_MODE is offered for scatter when an x-column has stacked points', () => {
    // The capability check is "any x has >= 2 y values" — the scatter
    // analogue of "more than one line" for lines. Without that, the rotor
    // would just bound out on every press, so the mode is excluded entirely.
    const trace = createScatterTraceWithStack();
    const service = new RotorNavigationService(
      createMockContext(trace),
      createMockTextService(),
      createMockNotificationService(),
    );

    const seen = new Set<string>();
    seen.add(service.getMode());
    for (let i = 0; i < 10; i++) {
      service.moveToNextRotorUnit();
      seen.add(service.getMode());
    }

    expect(seen.has(t('rotor.intersectionMode'))).toBe(true);
  });

  test('INTERSECTION_MODE is absent for scatter when every x-column has a single point', () => {
    const trace = createScatterTraceWithoutStack();
    const service = new RotorNavigationService(
      createMockContext(trace),
      createMockTextService(),
      createMockNotificationService(),
    );

    const seen = new Set<string>();
    seen.add(service.getMode());
    for (let i = 0; i < 10; i++) {
      service.moveToNextRotorUnit();
      seen.add(service.getMode());
    }

    expect(seen.has(t('rotor.intersectionMode'))).toBe(false);
  });

  test('INTERSECTION_MODE is absent from the rotor cycle for a single-line trace', () => {
    // supportsIntersectionMode() returns false when there is only one line,
    // so getAvailableModes() must exclude INTERSECTION_MODE. Cycle the rotor
    // enough times to hit every available mode at least once and assert it
    // never appears. This closes the loop on the
    // supportsIntersectionMode -> getAvailableModes wiring.
    const singleLine = new LineTrace(createLineLayer([
      [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
        { x: 2, y: 2 },
      ],
    ]));
    const service = new RotorNavigationService(
      createMockContext(singleLine),
      createMockTextService(),
      createMockNotificationService(),
    );

    const seen = new Set<string>();
    seen.add(service.getMode());
    // Cycle more than the plausible mode count to guarantee full coverage.
    for (let i = 0; i < 10; i++) {
      service.moveToNextRotorUnit();
      seen.add(service.getMode());
    }

    expect(seen.has(t('rotor.intersectionMode'))).toBe(false);
  });
});

describe('RotorNavigationService compare-mode boundary re-announcement', () => {
  /**
   * Single ascending line so that, sitting on the maximum, HIGHER_VALUE_MODE
   * has no further higher value to the right — a reliable compare boundary.
   * @returns A single-line LineTrace with values [1, 2, 3]
   */
  function createAscendingLine(): LineTrace {
    return new LineTrace(createLineLayer([
      [
        { x: 0, y: 1 },
        { x: 1, y: 2 },
        { x: 2, y: 3 },
      ],
    ]));
  }

  test('compare-mode boundary routes through notification.notify and re-announces each press', () => {
    // Regression: the intersection path already re-announces on repeat presses
    // by routing through notification.notify (the alert region is keyed by a
    // revision counter). The compare-mode boundary path historically returned
    // the message to the rotor area only, so repeated identical hits went
    // silent for screen readers. This asserts compare mode now re-announces
    // the same way.
    const trace = createAscendingLine();
    trace.col = 2; // sit on the maximum (value 3)
    const notification = createMockNotificationService();
    const service = new RotorNavigationService(
      createMockContext(trace),
      createMockTextService(),
      notification,
    );
    cycleTo(service, t('rotor.higherValueMode'));

    const result = service.moveRight();
    expect(result).not.toBeNull();
    expect(notification.notify).toHaveBeenCalledWith(
      expect.stringMatching(/higher value/i),
    );
    expect(trace.col).toBe(2); // did not move

    // Each repeat hit must call notify so the alert region re-mounts.
    const callsBefore = (notification.notify as jest.Mock).mock.calls.length;
    service.moveRight();
    service.moveRight();
    expect((notification.notify as jest.Mock).mock.calls.length).toBe(callsBefore + 2);
  });

  test('the left/lower fallback path also re-announces the boundary', () => {
    // moveLeft in LOWER_VALUE_MODE exercises a different message branch than
    // the moveRight/higher case above: LineTrace does not override
    // moveLeftRotor, so moveLeft throws and falls back to
    // callMoveToNextCompareMethod('left'), which is the fifth wrapped site.
    const trace = createAscendingLine();
    trace.col = 0; // leftmost — no lower value further left
    const notification = createMockNotificationService();
    const service = new RotorNavigationService(
      createMockContext(trace),
      createMockTextService(),
      notification,
    );
    cycleTo(service, t('rotor.lowerValueMode'));

    const result = service.moveLeft();
    expect(result).not.toBeNull();
    expect(notification.notify).toHaveBeenCalledWith(
      expect.stringMatching(/lower value/i),
    );
    expect(trace.col).toBe(0);

    const callsBefore = (notification.notify as jest.Mock).mock.calls.length;
    service.moveLeft();
    service.moveLeft();
    expect((notification.notify as jest.Mock).mock.calls.length).toBe(callsBefore + 2);
  });

  test('the inline vertical compare branch (heatmap moveUp) re-announces too', () => {
    // Heatmap overrides moveUpRotor to delegate to a compare search that can
    // return false, so its boundary flows through the INLINE moveUp branch
    // rather than the callMoveToNextCompareMethod fallback the line cases hit.
    // No selectors → no DOM needed (highlightValues stays null).
    const data: HeatmapData = { x: ['a', 'b'], y: ['p', 'q'], points: [[1, 2], [3, 4]] };
    const layer: MaidrLayer = {
      id: 'hm',
      type: TraceType.HEATMAP,
      title: 'rotor heatmap',
      axes: { x: { label: 'X' }, y: { label: 'Y' } },
      data,
    };
    const trace = new Heatmap(layer);
    // The model reverses rows, so trace row 0 = points row 1 = [3, 4]; sitting
    // on col 0 (value 3) there is no higher value further up its column.
    trace.row = 0;
    trace.col = 0;
    const notification = createMockNotificationService();
    const service = new RotorNavigationService(
      createMockContext(trace),
      createMockTextService(),
      notification,
    );
    cycleTo(service, t('rotor.higherValueMode'));

    const result = service.moveUp();
    expect(result).not.toBeNull();
    expect(notification.notify).toHaveBeenCalledWith(
      expect.stringMatching(/higher value/i),
    );

    const callsBefore = (notification.notify as jest.Mock).mock.calls.length;
    service.moveUp();
    service.moveUp();
    expect((notification.notify as jest.Mock).mock.calls.length).toBe(callsBefore + 2);
  });

  test('text-off mode still suppresses the compare boundary message', () => {
    const trace = createAscendingLine();
    trace.col = 2;
    const service = new RotorNavigationService(
      createMockContext(trace),
      createMockTextService({ off: true }),
      createMockNotificationService(),
    );
    cycleTo(service, t('rotor.higherValueMode'));

    expect(service.moveRight()).toBe('');
  });
});

describe('RotorNavigationService offers compare modes only where the trace can compare', () => {
  /**
   * A layer of each type, built through the factory with no selectors, the
   * smallest data that type reads.
   */
  const LAYERS: Record<string, MaidrLayer> = {
    directedGraph: {
      id: 'graph',
      type: TraceType.DIRECTED_GRAPH,
      data: [{ id: 'a' }, { id: 'b', inputs: ['a'] }],
    },
    network: {
      id: 'network',
      type: TraceType.NETWORK,
      data: [{ source: 'Ana', target: 'Ben' }, { source: 'Ben', target: 'Chloe' }],
    },
    sequence: {
      id: 'sequence',
      type: TraceType.SEQUENCE,
      data: {
        participants: [{ id: 'A', label: 'A' }, { id: 'B', label: 'B' }],
        messages: [{ from: 'A', to: 'B', text: 'hello' }],
      },
    },
    treemap: {
      id: 'treemap',
      type: TraceType.TREEMAP,
      data: [{ x: 'Products', y: 90, path: [] }, { x: 'Services', y: 30, path: [] }],
    },
    wordCloud: {
      id: 'words',
      type: TraceType.WORD_CLOUD,
      data: [{ x: 'neural', y: 128 }, { x: 'machine', y: 412 }],
    },
  };

  const COMPARING: Record<string, MaidrLayer> = {
    bar: {
      id: 'bar',
      type: TraceType.BAR,
      data: [{ x: 'a', y: 3 }, { x: 'b', y: 1 }],
    },
    dodged: {
      id: 'dodged',
      type: TraceType.DODGED,
      data: [[{ x: 'a', y: 70, z: 's' }, { x: 'b', y: 31, z: 's' }]],
    },
    gantt: {
      id: 'gantt',
      type: TraceType.GANTT,
      data: { points: [[{ x: 'Design', start: 0, end: 10 }, { x: 'Design', start: 10, end: 25 }]] },
    },
  };

  test.each(Object.keys(LAYERS))('%s skips straight to its own units', (name) => {
    const trace = TraceFactory.create(LAYERS[name]);
    const service = new RotorNavigationService(
      createMockContext(trace),
      createMockTextService(),
      createMockNotificationService(),
    );

    const { labels } = service.getModeLabels();
    expect(labels).not.toContain(t('rotor.lowerValueMode'));
    expect(labels).not.toContain(t('rotor.higherValueMode'));
    service.moveToNextRotorUnit();
    expect(['lower', 'higher']).not.toContain(service.getModeKey());
  });

  test.each(Object.keys(COMPARING))('%s keeps both modes', (name) => {
    const trace = TraceFactory.create(COMPARING[name]);
    const service = new RotorNavigationService(
      createMockContext(trace),
      createMockTextService(),
      createMockNotificationService(),
    );

    const { labels } = service.getModeLabels();
    expect(labels).toContain(t('rotor.lowerValueMode'));
    expect(labels).toContain(t('rotor.higherValueMode'));
  });

  test('the line and the heatmap keep both modes', () => {
    expect(new LineTrace(createLineLayer([[{ x: 0, y: 1 }]])).supportsCompareMode()).toBe(true);
    const heatmap: MaidrLayer = {
      id: 'hm',
      type: TraceType.HEATMAP,
      data: { x: ['a'], y: ['p'], points: [[1]] } as HeatmapData,
    };
    expect(new Heatmap(heatmap).supportsCompareMode()).toBe(true);
  });

  test('a trace with no x under the cursor still announces the boundary', () => {
    // The press used to be gated on an x value it never used: a trace that
    // reported none logged a console error and said nothing at all.
    const trace = TraceFactory.create(COMPARING.bar);
    trace.moveToIndex(0, 1);
    jest.spyOn(trace, 'getCurrentXValue').mockReturnValue(null);
    const notification = createMockNotificationService();
    const service = new RotorNavigationService(
      createMockContext(trace),
      createMockTextService(),
      notification,
    );
    cycleTo(service, t('rotor.lowerValueMode'));

    expect(service.moveRight()).not.toBeNull();
    expect(notification.notify).toHaveBeenCalledWith(expect.stringMatching(/lower value/i));
  });

  test('a trace with no x under the cursor still moves', () => {
    const trace = TraceFactory.create(COMPARING.bar);
    trace.moveToIndex(0, 0);
    jest.spyOn(trace, 'getCurrentXValue').mockReturnValue(null);
    const service = new RotorNavigationService(
      createMockContext(trace),
      createMockTextService(),
      createMockNotificationService(),
    );
    cycleTo(service, t('rotor.lowerValueMode'));

    expect(service.moveRight()).toBeNull();
    expect(trace.col).toBe(1);
  });
});

describe('RotorNavigationService point mode', () => {
  /**
   * Context stub whose active trace can be swapped mid-test, which is what
   * PageUp/PageDown and a live data update do underneath the rotor.
   */
  function createSwappableContext(active: unknown): Context & { setActive: (next: unknown) => void } {
    const ctx = {
      active,
      setRotorEnabled: jest.fn(),
      setStartsInGrid: jest.fn(),
      gridCell: null,
      setActive(next: unknown) {
        ctx.active = next;
      },
    };
    return ctx as unknown as Context & { setActive: (next: unknown) => void };
  }

  /**
   * True when the trace is emitting its default column chord (an array of the
   * y values at the current x) rather than a single point's tone. Point and
   * intersection mode both focus one point, so this discriminates the modes
   * through observable output instead of reaching into private flags.
   */
  function emitsColumnChord(trace: ScatterTrace): boolean {
    const state = trace.state;
    if (state.empty || state.type !== 'trace') {
      throw new Error('expected a populated trace state');
    }
    return Array.isArray(state.audio.freq.raw);
  }

  function createService(context: Context): RotorNavigationService {
    return new RotorNavigationService(
      context,
      createMockTextService(),
      createMockNotificationService(),
    );
  }

  test('POINT_MODE is offered for any scatter with data and dispatches arrow keys', () => {
    const trace = createScatterTraceWithStack();
    const service = createService(createMockContext(trace));

    cycleTo(service, t('rotor.pointMode'));

    expect(emitsColumnChord(trace)).toBe(false);
    expect(service.moveRight()).toBeNull();
    expect(service.moveLeft()).toBeNull();
    expect(service.moveUp()).toBeNull();
    expect(service.moveDown()).toBeNull();
  });

  test('cycling from intersection to point mode hands the cursor over cleanly', () => {
    // The trace must end up in exactly one mode. The getters resolve
    // intersection before point, so a trace left in both would read the point
    // cursor through the intersection branch; setMode clears every mode before
    // enabling the new one so that state is unreachable.
    const trace = createScatterTraceWithStack();
    const service = createService(createMockContext(trace));

    cycleTo(service, t('rotor.intersectionMode'));
    expect(service.moveRight()).toBeNull(); // walked the stack, so it moved

    cycleTo(service, t('rotor.pointMode'));

    // Point mode owns the cursor now: up/down walk the column order, which
    // intersection mode never allows.
    expect(trace.isMovable('DOWNWARD')).toBe(true);
  });

  test('resetToDataMode hands the trace back to default navigation', () => {
    // The PageUp/PageDown commands and the live-data update call this while
    // the outgoing trace is still active, so its mode flag is cleared with it.
    const trace = createScatterTraceWithStack();
    const service = createService(createMockContext(trace));

    cycleTo(service, t('rotor.pointMode'));
    expect(emitsColumnChord(trace)).toBe(false);

    service.resetToDataMode();

    expect(service.getMode()).toBe(t('rotor.rowColMode'));
    expect(emitsColumnChord(trace)).toBe(true);
  });

  test('a trace swapped in under an active point mode is not left with dead arrow keys', () => {
    // Regression: the mode is rotorIndex on the service but a boolean on the
    // trace. Swapping the active trace without a reset left the rotor
    // announcing POINT NAVIGATION while the new trace had never entered it —
    // every arrow key returned null with no move, no tone and no message.
    const first = createScatterTraceWithStack();
    const context = createSwappableContext(first);
    const service = createService(context);

    cycleTo(service, t('rotor.pointMode'));

    // What MoveToNextTraceCommand / Controller.updateData now do, in order.
    service.resetToDataMode();
    const second = createScatterTraceWithStack();
    context.setActive(second);

    expect(service.getMode()).toBe(t('rotor.rowColMode'));
    expect(emitsColumnChord(second)).toBe(true);
    expect(second.moveOnce('FORWARD')).toBe(true);
  });
});

describe('RotorNavigationService mode identity', () => {
  // A mode is identified by its key, never by the name it is announced under.
  // Names are translated, and nothing stops two of them rendering the same in
  // some language; two modes with one name must still be two modes.

  test('tells the two compare modes apart when their labels render the same', () => {
    const trace = createTraceWithIntersections();
    jest.spyOn(trace, 'compareModeInfo').mockReturnValue({
      lower: { label: 'SAME NAME', noun: 'lower' },
      higher: { label: 'SAME NAME', noun: 'higher' },
    });
    const service = new RotorNavigationService(
      createMockContext(trace),
      createMockTextService(),
      createMockNotificationService(),
    );

    service.moveToNextRotorUnit();
    const first = service.getCompareType();
    service.moveToNextRotorUnit();
    const second = service.getCompareType();

    expect([first, second]).toEqual(['lower', 'higher']);
  });

  test('keeps a filter unit apart from the data mode when their labels collide', () => {
    const trace = createTraceWithIntersections();
    jest.spyOn(trace, 'getRotorFilterUnits').mockReturnValue([
      { key: 'twin', label: trace.dataModeName(), noun: 'twin' },
    ]);
    const moveToRotorFilter = jest.spyOn(trace, 'moveToRotorFilter').mockReturnValue(true);
    const context = createMockContext(trace);
    const service = new RotorNavigationService(
      context,
      createMockTextService(),
      createMockNotificationService(),
    );

    // data → lower → higher → intersection → the filter unit
    for (let i = 0; i < 4; i++) {
      service.moveToNextRotorUnit();
    }
    service.moveRight();

    expect(context.setRotorEnabled).toHaveBeenLastCalledWith(true);
    expect(moveToRotorFilter).toHaveBeenCalledWith('twin', 'right');
  });
});

describe('RotorNavigationService mode labels', () => {
  // The visual rotor dial draws the ring from these, so they must follow the
  // cycle order and track the current mode as it wraps.

  test('lists the modes in cycle order with the current one', () => {
    const trace = createTraceWithIntersections();
    const service = new RotorNavigationService(
      createMockContext(trace),
      createMockTextService(),
      createMockNotificationService(),
    );

    const start = service.getModeLabels();
    expect(start.index).toBe(0);
    expect(start.labels[0]).toBe(trace.dataModeName());

    service.moveToNextRotorUnit();
    expect(service.getModeLabels().index).toBe(1);
    expect(service.getModeLabels().labels[1]).toBe(service.getMode());

    service.moveToPrevRotorUnit();
    service.moveToPrevRotorUnit();
    const wrapped = service.getModeLabels();
    expect(wrapped.index).toBe(wrapped.labels.length - 1);
    expect(wrapped.labels[wrapped.index]).toBe(service.getMode());
  });
});

describe('RotorNavigationService tells the trace which of its units it is on', () => {
  /**
   * The name a trace state announces.
   * @param state The trace's state
   * @returns The announced name, or null on an empty state
   */
  function standingOn(state: unknown): unknown {
    const read = state as { empty: boolean; text?: { main: { value: unknown } } };
    return read.empty ? null : read.text?.main.value;
  }

  test('a tree on Level sends ctrl left and right to the ends of the level, and back off it', () => {
    // Ctrl with an arrow does not pass through the rotor, so the tree has to
    // know Left and Right are walking the whole level to jump to its ends.
    const trace = TraceFactory.create({
      id: 'tree',
      type: TraceType.TREE,
      data: [
        { x: 'France', path: ['Europe'] },
        { x: 'Germany', path: ['Europe'] },
        { x: 'Japan', path: ['Asia'] },
        { x: 'Korea', path: ['Asia'] },
      ],
    });
    const service = new RotorNavigationService(
      createMockContext(trace),
      createMockTextService(),
      createMockNotificationService(),
    );
    trace.moveOnce('FORWARD');
    trace.moveOnce('DOWNWARD');

    cycleTo(service, t('model.rotorUnitLevel'));
    const onLevel = [trace.moveToExtreme('FORWARD'), standingOn(trace.state)];
    service.resetToDataMode();
    const offLevel = [trace.moveToExtreme('BACKWARD'), standingOn(trace.state)];

    expect(onLevel).toEqual([true, 'Korea']);
    expect(offLevel).toEqual([true, 'Japan']);
  });
});
