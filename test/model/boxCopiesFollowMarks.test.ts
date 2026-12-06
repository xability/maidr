/**
 * @jest-environment jsdom
 */

/**
 * A box's outline follows its marks when the chart draws them again. The box
 * and violin box traces made their hidden copies by hand, without recording
 * them with their marks, so a chart that moved its marks after it was read --
 * a responsive Plotly box redrawn at another width -- kept every outlier, cap
 * and quartile outlined where it had been (xability/py-maidr#1038).
 */

import type { SettingsService } from '@service/settings';
import type { BoxSelector, MaidrLayer } from '@type/grammar';
import type { TraceState } from '@type/state';
import { afterEach, beforeEach, describe, expect, test } from '@jest/globals';
import { BoxTrace } from '@model/box';
import { ViolinBoxTrace } from '@model/violinBox';
import { HighlightService } from '@service/highlight';
import { Orientation, TraceType } from '@type/grammar';
import { DEFAULT_SETTINGS } from '@type/settings';
import { markOfCopy } from '@util/copyGeometry';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Every part of one box, named as py-maidr's Plotly output names them. */
const SELECTOR: BoxSelector = {
  lowerOutliers: ['#low-flier'],
  min: '#min',
  iq: '#iq',
  q1: '#q1',
  q2: '#q2',
  q3: '#q3',
  max: '#max',
  upperOutliers: ['#high-flier'],
};

/** The parts by section, lowest first. */
const SECTIONS = ['low-flier', 'min', 'q1', 'q2', 'q3', 'max', 'high-flier'];

function layer(type: TraceType): MaidrLayer {
  return {
    id: 'box',
    type,
    title: 'A box',
    orientation: Orientation.VERTICAL,
    axes: { x: { label: 'Group' }, y: { label: 'Value' } },
    selectors: [SELECTOR],
    data: [{ z: 'a', lowerOutliers: [1], min: 2, q1: 4, q2: 5, q3: 6, max: 8, upperOutliers: [9] }],
  } as MaidrLayer;
}

/** Draws one upright box, each part a path placed by `transform`. */
function drawBox(): void {
  document.body.innerHTML = `<div id="plot"><svg xmlns="${SVG_NS}"><g>${
    SECTIONS.map(id => `<path id="${id}" d="M0,0H10" transform="translate(500,100)" style="stroke: #000; fill: none"/>`).join('')
  }</g></svg></div>`;
}

function settingsStub(): SettingsService {
  const stub: Pick<SettingsService, 'loadSettings' | 'onChange'> = {
    loadSettings: () => JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as typeof DEFAULT_SETTINGS,
    onChange: () => ({ dispose: () => {} }),
  };
  return stub as SettingsService;
}

/**
 * The copy the trace outlines at a section of its one box.
 * @param trace - The trace
 * @param section - The section's index, lowest first
 * @returns The hidden copy
 */
function copyAt(trace: BoxTrace | ViolinBoxTrace, section: number): SVGElement {
  trace.moveToIndex(section, 0);
  const state: TraceState = trace.state;
  if (state.empty || state.highlight.empty) {
    throw new Error(`nothing is marked at section ${section}`);
  }
  return [state.highlight.elements].flat()[0];
}

/**
 * Puts a `requestAnimationFrame` in place whose frames run only when the test
 * says, so the redraw the highlight service asks for is not waited for in
 * real time.
 * @returns Runs the frames asked for so far
 */
function manualFrames(): () => void {
  let queue: FrameRequestCallback[] = [];
  Object.assign(globalThis, {
    requestAnimationFrame: (callback: FrameRequestCallback): number => queue.push(callback),
    cancelAnimationFrame: (): void => {},
  });
  return () => {
    const due = queue;
    queue = [];
    due.forEach(callback => callback(0));
  };
}

/** Lets the mutation observers run: jsdom delivers their records in a microtask. */
async function deliverMutations(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

afterEach(() => {
  document.body.innerHTML = '';
  delete (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame;
  delete (globalThis as { cancelAnimationFrame?: unknown }).cancelAnimationFrame;
});

describe.each([
  ['box', (): BoxTrace | ViolinBoxTrace => new BoxTrace(layer(TraceType.BOX))],
  ['violin box', (): BoxTrace | ViolinBoxTrace => new ViolinBoxTrace(layer(TraceType.VIOLIN_BOX))],
])('the copies of a %s', (_name, make) => {
  beforeEach(drawBox);

  test('are recorded with the marks they were made of', () => {
    const trace = make();

    const copies = SECTIONS.map((_id, section) => copyAt(trace, section))
      .filter(copy => copy.hasAttribute('id'));

    expect(copies.length).toBeGreaterThanOrEqual(5);
    for (const copy of copies) {
      expect(markOfCopy(copy)).toBe(document.getElementById(copy.getAttribute('id') ?? ''));
    }
    trace.dispose();
  });

  test('are outlined where the chart draws the mark again', async () => {
    const runFrames = manualFrames();
    const trace = make();
    const copy = copyAt(trace, 1);
    const service = new HighlightService(settingsStub(), () => [document.getElementById('plot') as Element]);
    service.update(trace.state as TraceState);

    // The chart, narrowed, draws the part 250 px further left.
    document.getElementById(copy.getAttribute('id') ?? '')?.setAttribute('transform', 'translate(250,100)');
    await deliverMutations();
    runFrames();

    const outlines = Array.from(document.querySelectorAll('[id^="maidr-highlight"]'));
    expect(outlines.map(outline => outline.getAttribute('transform'))).toEqual(['translate(250,100)']);
    expect(copy.getAttribute('transform')).toBe('translate(250,100)');
    service.dispose();
    trace.dispose();
  });
});
