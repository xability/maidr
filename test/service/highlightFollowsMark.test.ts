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
import { afterEach, describe, expect, it } from '@jest/globals';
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

/** The state of a trace on the mark this hidden copy was made of. */
function on(copy: SVGElement): TraceState {
  return { empty: false, type: 'trace', highlight: { empty: false, elements: copy } } as unknown as TraceState;
}

/** The outlines drawn on the page. */
function outlines(): SVGElement[] {
  return Array.from(document.querySelectorAll<SVGElement>('[id^="maidr-highlight"]'));
}

/** Lets the mutation observers run. */
async function settle(): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, 0));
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
});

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
