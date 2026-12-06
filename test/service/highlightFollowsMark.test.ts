/**
 * @jest-environment jsdom
 */

/**
 * The outline goes where its mark goes. A Highcharts chart animates its marks
 * in for about a second; a reader who entered it in that second had every
 * outline drawn where the mark had been when they entered, and kept it there
 * after the animation ended: the pie's first slice outlined 102 px off the
 * slice (#1809).
 */

import type { SettingsService } from '@service/settings';
import type { TraceState } from '@type/state';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { HighlightService } from '@service/highlight';
import { DEFAULT_SETTINGS } from '@type/settings';
import { Svg } from '@util/svg';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

function settingsStub(): SettingsService {
  const stub: Pick<SettingsService, 'loadSettings' | 'onChange'> = {
    loadSettings: () => JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as typeof DEFAULT_SETTINGS,
    onChange: () => ({ dispose: () => {} }),
  };
  return stub as SettingsService;
}

/** The state of a trace on the marks these hidden copies were made of. */
function on(...copies: SVGElement[]): TraceState {
  const elements = copies.length === 1 ? copies[0] : copies;
  return { empty: false, type: 'trace', highlight: { empty: false, elements } } as unknown as TraceState;
}

/** The outlines drawn on the page. */
function outlines(): SVGElement[] {
  return Array.from(document.querySelectorAll<SVGElement>('[id^="maidr-highlight"]'));
}

/**
 * Lets the mutation observers run, and the frame the outlines are drawn again
 * in: jsdom has no `requestAnimationFrame`, so the service waits 16 ms.
 */
async function settle(): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, 50));
}

/** Lets the mutation observers run, and nothing else. */
async function deliverMutations(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

/** A pie of two slices, each with the hidden copy MAIDR takes on entry. */
function pie(): { slices: SVGPathElement[]; copies: SVGPathElement[] } {
  document.body.innerHTML = `<div id="plot"><svg xmlns="${SVG_NAMESPACE}"><g>`
    + '<path class="slice" d="M 50 50 L 51 50 A 1 1 0 0 1 50 51 Z" style="fill: #7cb5ec"/>'
    + '<path class="slice" d="M 50 50 L 50 51 A 1 1 0 0 1 49 50 Z" style="fill: #434348"/>'
    + '</g></svg></div>';
  const slices = Array.from(document.querySelectorAll<SVGPathElement>('.slice'));
  return { slices, copies: Svg.selectAllElements<SVGPathElement>('.slice') };
}

const APPLES = 'M 50 50 L 150 50 A 100 100 0 0 1 50 150 Z';
const BANANAS = 'M 50 50 L 50 150 A 100 100 0 0 1 -50 50 Z';

afterEach(() => {
  document.body.innerHTML = '';
  jest.restoreAllMocks();
  delete (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame;
  delete (globalThis as { cancelAnimationFrame?: unknown }).cancelAnimationFrame;
});

/**
 * Puts a `requestAnimationFrame` in place whose frames run only when the test
 * says.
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

describe('HighlightService following a mark the chart moves', () => {
  it('outlines a mark where it is now, not where it was when the reader entered', () => {
    const { slices, copies } = pie();
    const service = new HighlightService(settingsStub(), () => [document.getElementById('plot') as Element]);
    slices[0].setAttribute('d', APPLES);

    service.update(on(copies[0]));

    expect(outlines().map(outline => outline.getAttribute('d'))).toEqual([APPLES]);
    service.dispose();
  });

  it('moves the outline when the mark moves on after it was drawn', async () => {
    const { slices, copies } = pie();
    const service = new HighlightService(settingsStub(), () => [document.getElementById('plot') as Element]);
    service.update(on(copies[0]));

    slices[0].setAttribute('d', APPLES);
    await settle();

    expect(outlines().map(outline => outline.getAttribute('d'))).toEqual([APPLES]);
    expect(copies[0].getAttribute('d')).toBe(APPLES);
    service.dispose();
  });

  it('stops following a mark the reader has left', async () => {
    const { slices, copies } = pie();
    const service = new HighlightService(settingsStub(), () => [document.getElementById('plot') as Element]);
    service.update(on(copies[0]));
    service.update(on(copies[1]));
    const drawn = outlines()[0];

    slices[0].setAttribute('d', APPLES);
    slices[1].setAttribute('d', BANANAS);
    await settle();

    // The outline on the second slice is drawn again where it is now; the
    // first slice, which the reader left, gets none.
    expect(outlines().map(outline => outline.getAttribute('d'))).toEqual([BANANAS]);
    expect(outlines()[0]).not.toBe(drawn);
    service.dispose();
  });

  it('draws the outline again once per frame, however often the mark moves in it', async () => {
    const runFrames = manualFrames();
    const { slices, copies } = pie();
    const service = new HighlightService(settingsStub(), () => [document.getElementById('plot') as Element]);
    service.update(on(copies[0]));
    const draw = jest.spyOn(Svg, 'createHighlightElement');

    slices[0].setAttribute('d', 'M 50 50 L 100 50 A 50 50 0 0 1 50 100 Z');
    await deliverMutations();
    slices[0].setAttribute('d', 'M 50 50 L 120 50 A 70 70 0 0 1 50 120 Z');
    await deliverMutations();
    slices[0].setAttribute('d', APPLES);
    await deliverMutations();
    expect(draw).not.toHaveBeenCalled();
    runFrames();

    expect(draw).toHaveBeenCalledTimes(1);
    expect(outlines().map(outline => outline.getAttribute('d'))).toEqual([APPLES]);
    service.dispose();
  });

  it('draws again only the outlines whose marks moved', async () => {
    const runFrames = manualFrames();
    const { slices, copies } = pie();
    const service = new HighlightService(settingsStub(), () => [document.getElementById('plot') as Element]);
    service.update(on(copies[0], copies[1]));
    const [, second] = outlines();
    const draw = jest.spyOn(Svg, 'createHighlightElement');

    slices[0].setAttribute('d', APPLES);
    await deliverMutations();
    runFrames();

    expect(draw).toHaveBeenCalledTimes(1);
    expect(draw.mock.calls[0][0]).toBe(copies[0]);
    expect(outlines()).toContain(second);
    service.dispose();
  });

  it('leaves an outline drawn from a copy its trace reshaped', async () => {
    const { slices, copies } = pie();
    copies[0].setAttribute('d', 'M 50 50 L 60 50 Z');
    const service = new HighlightService(settingsStub(), () => [document.getElementById('plot') as Element]);
    service.update(on(copies[0]));

    slices[0].setAttribute('d', APPLES);
    await settle();

    expect(outlines().map(outline => outline.getAttribute('d'))).toEqual(['M 50 50 L 60 50 Z']);
    service.dispose();
  });

  it('draws nothing more once disposed', async () => {
    const { slices, copies } = pie();
    const service = new HighlightService(settingsStub(), () => [document.getElementById('plot') as Element]);
    service.update(on(copies[0]));
    service.dispose();

    slices[0].setAttribute('d', APPLES);
    await settle();

    expect(outlines()).toEqual([]);
  });
});
