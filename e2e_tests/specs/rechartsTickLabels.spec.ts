import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { LibraryExamplePage } from '../page-objects/plots/libraryExample-page';

/**
 * A Recharts `tickFormatter` that reads its index (#1921).
 *
 * Recharts hands the formatter each tick's index among the ticks it draws,
 * and on a 400 px axis of 40 weeks it draws only those that fit. The Tick
 * Labels example of the Recharts app prints `W${index + 1}`, so a week is
 * read by its label only where its tick is known to be drawn: on five weeks
 * every one, under `interval={2}` every third, and under the default
 * `interval`, which thins by the width of the text, none.
 *
 * Build the app first with `npm run build:recharts-example`.
 */

const PAGE = 'examples/recharts/dist/index.html';

/** What MAIDR shows after each ArrowRight from entering the chart. */
async function readings(page: Page, id: string, presses: number): Promise<{ heard: string[]; problems: string[] }> {
  const chart = new LibraryExamplePage(page);
  await chart.openInApp(PAGE, 'Tick Labels', id);
  await chart.enter();
  const heard: string[] = [];
  for (let press = 0; press < presses; press++)
    heard.push((await chart.step('ArrowRight')).text);
  return { heard, problems: chart.problems };
}

test.describe('Recharts tick labels', () => {
  test('reads each of five weeks by its label, and says nothing', async ({ page }) => {
    const { heard, problems } = await readings(page, 'tick-labels-all', 2);

    expect(heard).toEqual(['Week is W1, Sign-ups is 100', 'Week is W2, Sign-ups is 105']);
    // The page's other two charts warn on purpose.
    expect(problems.filter(problem => !/"tick-labels-(?:thinned|every-third)"/.test(problem))).toEqual([]);
  });

  test('reads forty weeks under the default interval by their values, and says why once', async ({ page }) => {
    const { heard, problems } = await readings(page, 'tick-labels-thinned', 4);

    expect(heard).toEqual([
      'Week is w1, Sign-ups is 100',
      'Week is w2, Sign-ups is 105',
      'Week is w3, Sign-ups is 110',
      'Week is w4, Sign-ups is 115',
    ]);
    expect(problems.filter(problem => problem.includes('"tick-labels-thinned"'))).toHaveLength(1);
    expect(problems.join('\n')).toContain('40 of 40 categories are read by their values');
  });

  test('reads every third week under interval 2 by its label, and the rest by their values', async ({ page }) => {
    const { heard, problems } = await readings(page, 'tick-labels-every-third', 4);

    expect(heard).toEqual([
      'Week is W1, Sign-ups is 100',
      'Week is w2, Sign-ups is 105',
      'Week is w3, Sign-ups is 110',
      'Week is W2, Sign-ups is 115',
    ]);
    expect(problems.filter(problem => problem.includes('"tick-labels-every-third"'))).toHaveLength(1);
    expect(problems.join('\n')).toContain('26 of 40 categories are read by their values');
  });

  test('keeps a reader in the chart in place, outlined, when it is drawn narrower (#1929)', async ({ page }) => {
    const chart = new LibraryExamplePage(page);
    await chart.openInApp(PAGE, 'Tick Labels', 'tick-labels-resize');
    await chart.enter();
    let reading = await chart.step('ArrowRight');
    for (let press = 1; press < 4; press++)
      reading = await chart.step('ArrowRight');
    const ticks = (): Promise<number> => page.evaluate(() =>
      document.querySelectorAll('[id="maidr-figure-tick-labels-resize"] .recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value').length);
    const before = await ticks();

    // Clicked from the page's script, so focus stays in the chart.
    await page.evaluate(() => (Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Draw it narrower') as HTMLButtonElement).click());
    await expect.poll(ticks).toBeLessThan(before);
    const next = await chart.step('ArrowRight');
    const outline = next.box;
    const fifth = await chart.markBox('.recharts-rectangle', 4);

    expect(reading.text).toBe('Week is W4, Sign-ups is 115');
    expect(before).toBe(12);
    expect(next.text).toBe('Week is w5, Sign-ups is 120');
    expect(outline).not.toBeNull();
    expect(Math.abs((outline?.x ?? 0) + (outline?.width ?? 0) / 2 - (fifth.x + fifth.width / 2))).toBeLessThanOrEqual(4);
  });
});
