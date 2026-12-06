/**
 * @jest-environment jsdom
 */

/**
 * A boxen whose boxes the layer lists, one row per distribution.
 *
 * A stacked bar chart draws a letter-value ladder as one rectangle in each
 * segment `<Bar>`, so no element holds a distribution's boxes for a producer
 * to name, and a ladder could only be outlined as one of its boxes on every
 * stop. A grid lists them instead, lowest value first, and each stop
 * outlines the box it is read off.
 */

import type { BoxenTrace } from '@model/boxen';
import type { SettingsService } from '@service/settings';
import type { BoxenBoxesSelector, BoxenPoint, MaidrLayer } from '@type/grammar';
import { afterEach, describe, expect, jest, test } from '@jest/globals';
import { TraceFactory } from '@model/factory';
import { HighlightService } from '@service/highlight';
import { TraceType } from '@type/grammar';
import { DEFAULT_SETTINGS } from '@type/settings';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** A two-rung ladder: five stops, the 12.5th to the 87.5th percentile. */
const TWO_RUNGS: BoxenPoint = {
  z: 'a',
  median: 50,
  levels: [
    { p: 0.25, lo: 40, hi: 60 },
    { p: 0.125, lo: 30, hi: 75 },
  ],
};

/** A three-rung ladder: seven stops, six boxes. */
const THREE_RUNGS: BoxenPoint = {
  z: 'c',
  median: 50,
  levels: [
    { p: 0.25, lo: 40, hi: 60 },
    { p: 0.125, lo: 30, hi: 75 },
    { p: 0.0625, lo: 20, hi: 85 },
  ],
};

/** A one-rung ladder: three stops, the quartiles and the median. */
const ONE_RUNG: BoxenPoint = { z: 'b', median: 50, levels: [{ p: 0.25, lo: 45, hi: 55 }] };

/**
 * Draws the segments as Recharts stacks them: one group per segment, from
 * the base up, each holding one wrapped box per distribution. A distribution
 * with fewer boxes than there are segments has none in the top ones.
 *
 * @param boxes - How many boxes each distribution has
 */
function draw(boxes: number[]): void {
  document.body.innerHTML = `<svg xmlns="${SVG_NS}"></svg>`;
  const svg = document.querySelector('svg');
  for (let segment = 0; segment < Math.max(...boxes); segment++) {
    const group = document.createElementNS(SVG_NS, 'g');
    group.setAttribute('class', 'segment');
    boxes.forEach((count, row) => {
      const wrapper = document.createElementNS(SVG_NS, 'g');
      wrapper.setAttribute('class', 'cell');
      if (segment < count) {
        const box = document.createElementNS(SVG_NS, 'path');
        box.setAttribute('data-name', `${row}:${segment}`);
        wrapper.appendChild(box);
      }
      group.appendChild(wrapper);
    });
    svg?.appendChild(group);
  }
}

/**
 * A boxen layer listing each distribution's boxes by its place.
 *
 * @param data - The distributions
 * @param rows - Each distribution's row of the grid; by default, its boxes
 *   in every segment
 * @returns The trace
 */
function boxen(data: BoxenPoint[], rows?: (string | null)[][] | BoxenBoxesSelector[]): BoxenTrace {
  const layer: MaidrLayer = {
    id: 'boxen',
    type: TraceType.BOXEN,
    axes: { x: { label: 'Group' }, y: { label: 'Value' } },
    selectors: rows ?? data.map((_, row) => [`.segment .cell:nth-child(${row + 1}) path`]),
    data,
  };
  return TraceFactory.create(layer) as BoxenTrace;
}

/**
 * The name of what each stop of one distribution outlines, in walking order.
 *
 * @param trace - The trace
 * @param row - Which distribution
 * @returns One name per stop
 */
function outlinedAlong(trace: BoxenTrace, row: number): (string | null)[] {
  const names: (string | null)[] = [];
  for (let col = 0; trace.moveToIndex(row, col); col++) {
    const state = trace.state;
    if (state.empty || state.type !== 'trace' || state.highlight.empty) {
      names.push(null);
      continue;
    }
    const [element] = [state.highlight.elements].flat();
    names.push(element?.getAttribute('data-name') ?? null);
  }
  return names;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('a boxen whose boxes the layer lists, lowest value first', () => {
  test('outlines the box each rung is the outer edge of, split at the median', () => {
    // Four boxes for two rungs, one per gap between consecutive positions:
    // 30-40, 40-50, 50-60, 60-75. The median outlines the box above it.
    draw([4]);

    expect(outlinedAlong(boxen([TWO_RUNGS]), 0)).toEqual(['0:0', '0:1', '0:2', '0:2', '0:3']);
  });

  test('outlines the middle box listed on every stop for a row one box short', () => {
    // As a segment left out of the row leaves it, or one of no height where
    // two positions share a value: paired by place, every box from the gap
    // on would be another stop's.
    draw([3]);

    expect(outlinedAlong(boxen([TWO_RUNGS]), 0)).toEqual(Array.from({ length: 5 }, () => '0:1'));
  });

  test('reads each distribution off its own row, however deep its ladder', () => {
    draw([4, 2]);

    const trace = boxen([TWO_RUNGS, ONE_RUNG]);

    expect(outlinedAlong(trace, 0)).toEqual(['0:0', '0:1', '0:2', '0:2', '0:3']);
    expect(outlinedAlong(trace, 1)).toEqual(['1:0', '1:1', '1:1']);
  });

  test('takes the boxes in the order the row lists them', () => {
    // The segments named one cell each, top one first: listed so, the top
    // box is the lowest value's.
    draw([4]);
    const row = [3, 2, 1, 0].map(segment => `.segment:nth-child(${segment + 1}) .cell:nth-child(1) path`);

    expect(outlinedAlong(boxen([TWO_RUNGS], [row]), 0)).toEqual(['0:3', '0:2', '0:1', '0:1', '0:0']);
  });

  test('outlines the middle box listed on every stop for a row of more boxes than gaps', () => {
    draw([5]);

    expect(outlinedAlong(boxen([TWO_RUNGS]), 0)).toEqual(Array.from({ length: 5 }, () => '0:2'));
  });

  test('skips a null cell, which names no box', () => {
    draw([4]);

    const trace = boxen([TWO_RUNGS], [[null, '.segment .cell:nth-child(1) path', null]]);

    expect(outlinedAlong(trace, 0)).toEqual(['0:0', '0:1', '0:2', '0:2', '0:3']);
  });

  test('drops the highlight for a cell that matches nothing', () => {
    draw([4]);

    const trace = boxen([TWO_RUNGS], [['.segment .cell:nth-child(1) path', '.nothing']]);

    expect(outlinedAlong(trace, 0)).toEqual(Array.from({ length: 5 }, () => null));
  });

  test('reads the chart\'s own boxes while copies of an earlier reading are still in it', () => {
    draw([4]);
    boxen([TWO_RUNGS]);

    expect(outlinedAlong(boxen([TWO_RUNGS]), 0)).toEqual(['0:0', '0:1', '0:2', '0:2', '0:3']);
  });

  test('leaves high contrast recolouring every box, as the chart drew it', () => {
    draw([4, 2]);

    const boxes = boxen([TWO_RUNGS, ONE_RUNG]).getAllOriginalElements();

    expect(boxes.map(box => box.getAttribute('data-name'))).toEqual(['0:0', '0:1', '0:2', '0:3', '1:0', '1:1']);
    expect(boxes.every(box => !box.hasAttribute('data-maidr-owned'))).toBe(true);
  });
});

describe('the pointer over a boxen whose boxes the layer lists', () => {
  /**
   * Lays the boxes out as a stacked bar chart draws them: each distribution
   * in a column 50 wide, 10 from the next, its boxes 40 high and stacked up
   * the page from y = 300, or from the base given for its row.
   */
  function layOut(bases: number[] = []): void {
    jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const [row, segment] = (this.getAttribute('data-name') ?? '').split(':').map(Number);
      if (!Number.isFinite(row) || !Number.isFinite(segment)) {
        return { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) };
      }
      const left = 100 + 60 * row;
      const top = (bases[row] ?? 300) - 40 * (segment + 1);
      return { left, right: left + 50, top, bottom: top + 40, width: 50, height: 40, x: left, y: top, toJSON: () => ({}) };
    });
  }

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('is on a distribution over any of its boxes, not only the middle one', () => {
    // The middle box listed is the third, 180 to 220 down the page. The top
    // box is 140 to 180, so its middle is 20 from the middle box, past the
    // pointer's reach of 12.
    draw([4]);
    layOut();
    const trace = boxen([TWO_RUNGS]);

    const guidance = trace.moveToPointAndGetPointerGuidance(125, 145);

    expect(guidance).toEqual({ onCurve: true });
    expect(trace.state).toMatchObject({ text: { section: 'median' } });
  });

  test('tells two distributions within reach apart by the middle of all their boxes', () => {
    // Four boxes for the first distribution, 140 to 300 down the page; two
    // for the second, 220 to 300. Their middles are at 220 and 260, and
    // their middle boxes' at 200 and 240. Halfway between the columns at
    // 230, the pointer is nearer the middle of the first's boxes, and was
    // nearer the second's middle box.
    draw([4, 2]);
    layOut();
    const trace = boxen([TWO_RUNGS, ONE_RUNG]);

    trace.moveToPointAndGetPointerGuidance(155, 230);

    expect(trace.state).toMatchObject({ text: { main: { value: 'a' } } });
  });

  test('is on the tall ladder it is over, beside a short one drawn higher', () => {
    // Six boxes from 360 up to 120 down the page; beside them two, from 120
    // up to 40. Over the tall ladder's top box, at 140, the middle of the
    // short ladder (at 80, 60 across) is nearer than the tall one's own (at
    // 240), and the pointer was on nothing.
    draw([6, 2]);
    layOut([360, 120]);
    const trace = boxen([THREE_RUNGS, ONE_RUNG]);

    const guidance = trace.moveToPointAndGetPointerGuidance(125, 140);

    expect(guidance).toEqual({ onCurve: true });
    expect(trace.state).toMatchObject({ text: { main: { value: 'c' } } });
  });

  test('is on nothing away from every box', () => {
    draw([4]);
    layOut();
    const trace = boxen([TWO_RUNGS]);

    expect(trace.moveToPointAndGetPointerGuidance(125, 80)).toMatchObject({ onCurve: false });
  });
});

describe('the outliers of a boxen whose boxes the layer lists', () => {
  /** The two-rung ladder with an outlier below it and two above. */
  const WITH_OUTLIERS: BoxenPoint = { ...TWO_RUNGS, lowerOutliers: [10], upperOutliers: [95, 90] };

  /** Where each dot is drawn down the page, by its name. */
  const dots = new Map<string, number>();

  /**
   * Lays the boxes out as the pointer tests do, 40 high from y = 300 up, and
   * each dot 6 across, centred on the column at its place down the page.
   */
  function layOut(): void {
    jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const name = this.getAttribute('data-name') ?? '';
      const dot = dots.get(name);
      if (dot !== undefined) {
        return { left: 122, right: 128, top: dot - 3, bottom: dot + 3, width: 6, height: 6, x: 122, y: dot - 3, toJSON: () => ({}) };
      }
      const [row, segment] = name.split(':').map(Number);
      const top = 300 - 40 * (segment + 1);
      const left = 100 + 60 * row;
      return { left, right: left + 50, top, bottom: top + 40, width: 50, height: 40, x: left, y: top, toJSON: () => ({}) };
    });
  }

  /**
   * Draws a dot per outlier, after the boxes, in the order given.
   * @param placed - Each dot's name and where it is drawn down the page
   */
  function drawDots(placed: [string, number][]): void {
    const svg = document.querySelector('svg');
    for (const [name, y] of placed) {
      const dot = document.createElementNS(SVG_NS, 'circle');
      dot.setAttribute('class', 'flier');
      dot.setAttribute('data-name', name);
      dots.set(name, y);
      svg?.appendChild(dot);
    }
  }

  /**
   * The names of everything one stop outlines.
   * @param trace - The trace
   * @param col - Which stop of the first distribution
   * @returns One name per outlined element
   */
  function outlinedAt(trace: BoxenTrace, col: number): (string | null)[] {
    trace.moveToIndex(0, col);
    const state = trace.state;
    if (state.empty || state.type !== 'trace' || state.highlight.empty) {
      return [];
    }
    return [state.highlight.elements].flat().map(element => element.getAttribute('data-name'));
  }

  afterEach(() => {
    jest.restoreAllMocks();
    dots.clear();
  });

  test('outline their own marks where the layer names them beside the boxes', () => {
    // Drawn in no order: the marks are paired with the outliers by where they
    // are drawn, highest on the page the highest value.
    draw([4]);
    drawDots([['ninety-five', 90], ['ten', 320], ['ninety', 110]]);
    layOut();
    const selectors: BoxenBoxesSelector[] = [{ boxes: ['.segment .cell:nth-child(1) path'], outliers: ['circle.flier'] }];

    const along = outlinedAlong(boxen([WITH_OUTLIERS], selectors), 0);

    expect(along).toEqual(['ten', '0:0', '0:1', '0:2', '0:2', '0:3', 'ninety', 'ninety-five']);
  });

  test('outline every box of the ladder where the layer names no marks', () => {
    // A grid row has no place for them. The middle box alone was outlined.
    draw([4]);
    layOut();
    const trace = boxen([WITH_OUTLIERS]);

    expect(outlinedAt(trace, 0)).toEqual(['0:0', '0:1', '0:2', '0:3']);
    expect(outlinedAt(trace, 7)).toEqual(['0:0', '0:1', '0:2', '0:3']);
    // The rungs still outline their own boxes.
    expect(outlinedAlong(trace, 0).slice(1, 6)).toEqual(['0:0', '0:1', '0:2', '0:2', '0:3']);
  });

  test('outline every box of the ladder where the marks named are not one per outlier', () => {
    draw([4]);
    drawDots([['ten', 320], ['ninety', 110]]);
    layOut();
    const selectors: BoxenBoxesSelector[] = [{ boxes: ['.segment .cell:nth-child(1) path'], outliers: ['circle.flier'] }];

    const trace = boxen([WITH_OUTLIERS], selectors);

    expect(outlinedAt(trace, 0)).toEqual(['0:0', '0:1', '0:2', '0:3']);
  });

  test('are drawn by the highlight service over every box of the ladder', () => {
    // The stop's highlight is a list of the boxes' copies, which the service
    // draws one overlay for each, with nothing on the console.
    draw([4]);
    drawDots([['ten', 320], ['ninety', 110]]);
    layOut();
    const selectors: BoxenBoxesSelector[] = [{ boxes: ['.segment .cell:nth-child(1) path'], outliers: ['circle.flier'] }];
    const trace = boxen([WITH_OUTLIERS], selectors);
    const settings: Pick<SettingsService, 'loadSettings' | 'onChange'> = {
      loadSettings: () => DEFAULT_SETTINGS,
      onChange: () => ({ dispose: () => {} }),
    };
    const service = new HighlightService(settings as SettingsService, () => [document.body]);
    const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
    trace.moveToIndex(0, 7);

    service.update(trace.state);

    const overlays = [...document.querySelectorAll('[id^="maidr-highlight"]')];
    expect(overlays.map(overlay => overlay.getAttribute('data-name'))).toEqual(['0:0', '0:1', '0:2', '0:3']);
    expect(errors).not.toHaveBeenCalled();
    service.dispose();
  });

  test('pair each distribution\'s marks with its own outliers', () => {
    draw([4, 4]);
    drawDots([['a ten', 320], ['a ninety', 110], ['a ninety-five', 90], ['b ninety', 110], ['b ninety-five', 90], ['b ten', 320]]);
    layOut();
    const selectors: BoxenBoxesSelector[] = ['a', 'b'].map((name, row) => ({
      boxes: [`.segment .cell:nth-child(${row + 1}) path`],
      outliers: [`circle.flier[data-name^="${name} "]`],
    }));

    const trace = boxen([WITH_OUTLIERS, { ...WITH_OUTLIERS, z: 'b' }], selectors);

    expect(outlinedAlong(trace, 1)).toEqual(['b ten', '1:0', '1:1', '1:2', '1:2', '1:3', 'b ninety', 'b ninety-five']);
  });
});
