import type { Page } from '@playwright/test';
import type { Box } from '../page-objects/plots/libraryExample-page';
import { expect, test } from '@playwright/test';
import { LibraryExamplePage } from '../page-objects/plots/libraryExample-page';

/**
 * The table the AnyChart, Highcharts and Recharts specs share, and the one
 * test each row runs.
 *
 * A row is one chart on one example page, read the way a reader reads it:
 * focus it, check that D describes this chart, press keys and check each
 * announcement and that the outline sits on the mark announced, then press
 * B, T, S and R and check that each switches its mode. What one key of a row
 * announces is written out in full, so a change to any part of it -- the
 * order, a label, a format -- is a change somebody has to look at.
 *
 * To add a row, open the page, press the row's keys and copy what MAIDR
 * shows. For `mark`, give the index the row's `marks` selector gives the
 * mark of the point announced; when it is wrong the failure names the
 * nearest one, which is worth checking against the page's data rather than
 * copying.
 */

/** One step: the keys pressed and what the last of them is heard as. */
export interface ExampleStep {
  readonly keys: readonly [string, ...string[]];
  /** The text MAIDR shows after the last key, whitespace collapsed. */
  readonly heard: string | RegExp;
  /**
   * Which of the row's `marks` the outline is on, counting from 0 in
   * document order; left out where the library draws nothing the outline
   * can be matched to one by one.
   */
  readonly mark?: number;
  /** True for a step that outlines nothing, such as an empty part of a box. */
  readonly bare?: boolean;
}

/** One chart on one example page. */
export interface ExampleCase {
  /** The page, from the repository root, or the example app's nav button. */
  readonly page: string;
  /** The MAIDR id of the chart. */
  readonly id: string;
  /** What the description dialog names the chart type and title. */
  readonly type: string;
  /** Left out for a chart with no title. */
  readonly title?: string;
  /** A selector for the marks the library draws, inside MAIDR's figure. */
  readonly marks?: string;
  /** What B announces, where it is not "Braille is on". */
  readonly braille?: string;
  readonly steps: readonly ExampleStep[];
}

/**
 * Every braille cell MAIDR emits is in the Unicode braille block; a chart of
 * several rows puts each on a line of its own. A scatter's empty cell is blank.
 */
const BRAILLE_CELLS = /^[\u2800-\u28FF ]+(?:\n[\u2800-\u28FF ]+)*$/;

/** How far apart, in pixels, two centres may be and still be one mark. */
const SAME_PLACE = 4;

function centre(box: Box): { x: number; y: number } {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/**
 * Runs one row: description, steps with their outlines, then the modes.
 * @param page - The Playwright page
 * @param example - The row
 * @param open - Opens the row's page and waits for the chart
 */
export async function readExample(
  page: Page,
  example: ExampleCase,
  open: (chart: LibraryExamplePage) => Promise<void>,
): Promise<void> {
  const chart = new LibraryExamplePage(page);
  await open(chart);
  await chart.enter();

  const description = await chart.readDescription();
  expect(description, `${example.id}: D`).toContain(`Chart Type: ${example.type}`);
  if (example.title) {
    expect(description, `${example.id}: D`).toContain(`Title: ${example.title}`);
  } else {
    expect(description, `${example.id}: D`).not.toContain('Title:');
  }

  for (const step of example.steps) {
    const [first, ...rest] = step.keys;
    let reading = await chart.step(first);
    for (const key of rest) {
      reading = await chart.step(key);
    }
    const heard = reading.text;
    if (typeof step.heard === 'string') {
      expect(heard, `${example.id}: after ${step.keys.join(', ')}`).toBe(step.heard);
    } else {
      expect(heard, `${example.id}: after ${step.keys.join(', ')}`).toMatch(step.heard);
    }
    const box = reading.box;
    if (step.bare) {
      expect(box, `${example.id}: "${heard}" outlined something`).toBeNull();
      continue;
    }
    expect(box, `${example.id}: nothing outlined for "${heard}"`).not.toBeNull();
    if (step.mark !== undefined && example.marks && box) {
      const outline = centre(box);
      const mark = centre(await chart.markBox(example.marks, step.mark));
      const nearest = await chart.nearestMark(example.marks, outline);
      expect(
        Math.max(Math.abs(outline.x - mark.x), Math.abs(outline.y - mark.y)),
        `${example.id}: the outline for "${heard}" is not on mark ${step.mark}; the nearest is mark ${nearest}`,
      ).toBeLessThanOrEqual(SAME_PLACE);
    }
  }

  // B: braille on, with braille on the display, and off again.
  const braille = await chart.switchMode('b');
  expect(braille, `${example.id}: B`).toContain(example.braille ?? 'Braille is on');
  if (!example.braille) {
    expect(await chart.readBraille(), `${example.id}: braille display`).toMatch(BRAILLE_CELLS);
    expect(await chart.switchMode('b'), `${example.id}: B again`).toContain('Braille is off');
  }
  expect(await chart.switchMode('t'), `${example.id}: T`).toContain('Text mode is terse');
  expect(await chart.switchMode('t'), `${example.id}: T again`).toContain('Text mode is off');
  const sound = await chart.switchMode('s');
  expect(sound.some(text => text.startsWith('Sound is ')), `${example.id}: S said ${sound.join(' / ')}`).toBe(true);
  expect(await chart.switchMode('s'), `${example.id}: S again`).not.toEqual(sound);
  expect(await chart.switchMode('r'), `${example.id}: R`).toContain('Review is on');
  expect(await chart.switchMode('r'), `${example.id}: R again`).toContain('Review is off');

  expect(chart.problems, example.id).toEqual([]);
}

/**
 * Runs every row of a table as its own test.
 * @param cases - The rows
 * @param open - Opens a row's page
 */
export function describeExamples(
  cases: readonly ExampleCase[],
  open: (chart: LibraryExamplePage, example: ExampleCase) => Promise<void>,
): void {
  for (const example of cases) {
    test(`${example.page} (${example.id}): D, the arrow keys, the outline and B, T, S, R`, async ({ page }) => {
      await readExample(page, example, chart => open(chart, example));
    });
  }
}
