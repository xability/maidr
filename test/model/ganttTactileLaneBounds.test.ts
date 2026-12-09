/** @jest-environment jsdom */

import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { GanttTrace } from '@model/gantt';
import { Orientation, TraceType } from '@type/grammar';

/** A null slot is an authored empty lane, not a missing tick or mark. */
function schedule(lanes: (number | null)[], orientation = Orientation.HORIZONTAL): GanttTrace {
  const intervals = lanes.map((coordinate, index) => coordinate === null
    ? []
    : [{ x: `Lane ${index}`, start: 0, end: 10 }]);
  const bars = lanes.flatMap(coordinate => coordinate === null
    ? []
    : [`<rect class="task" data-coordinate="${coordinate}" />`]);
  document.body.innerHTML = `<svg>${bars.join('')}</svg>`;
  return new GanttTrace({
    id: 'schedule',
    type: TraceType.GANTT,
    orientation,
    data: { points: intervals },
    selectors: '.task',
  });
}

beforeEach(() => {
  jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const n = Number(this.getAttribute('data-coordinate'));
    return { left: n, right: n + 4, width: 4, top: n, bottom: n + 4, height: 4 } as DOMRect;
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('gantt tactile viewport edge lanes', () => {
  test('reserves leading and consecutive trailing lanes using lane indices', () => {
    const trace = schedule([null, 20, null, 60, null, null]);
    expect(trace.getTactileLaneBounds()).toEqual({ axis: 'y', min: 0, max: 104 });
    trace.dispose();
  });

  test('reserves a trailing lane above a bottom-first schedule', () => {
    const trace = schedule([50, 30, 10, null]);
    expect(trace.getTactileLaneBounds()).toEqual({ axis: 'y', min: -10, max: -6 });
    trace.dispose();
  });

  test('reserves the cross-axis width for vertical intervals', () => {
    const trace = schedule([10, 30, null], Orientation.VERTICAL);
    expect(trace.getTactileLaneBounds()).toEqual({ axis: 'x', min: 50, max: 54 });
    trace.dispose();
  });

  test('does not infer an offset with only one measurable lane', () => {
    const trace = schedule([null, 20, null]);
    expect(trace.getTactileLaneBounds()).toBeNull();
    trace.dispose();
  });

  test('leaves gaps already inside the drawn extent alone', () => {
    const trace = schedule([10, null, 50]);
    expect(trace.getTactileLaneBounds()).toBeNull();
    trace.dispose();
  });
});
