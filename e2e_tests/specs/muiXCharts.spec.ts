import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

/**
 * The MUI X Charts example app, driven the way a reader drives it.
 *
 * The page is the Vite build of `examples/mui-x-charts` -- a production,
 * minified bundle, so the chart components' names are gone and the adapter
 * has to recognise each chart from the classes MUI stamps on its SVG. Build it
 * first with `npm run build:mui-x-charts-example`.
 *
 * Every example is checked for the two things a reader loses silently when
 * the adapter and MUI's markup drift apart: the announcement, and the outline
 * on the mark being read. The console is watched as well, since MAIDR says
 * there -- and nowhere else -- when a layer's selectors resolve to nothing.
 */

const PAGE = 'examples/mui-x-charts/dist/index.html';
const TEXT = '#maidr-text-container p';
const HIGHLIGHT = '[id^="maidr-highlight"]';

interface Case {
  /** The example's nav button. */
  button: string;
  /** The MAIDR id the example gives its chart. */
  id: string;
  /** What the first Right arrow, and then the next key, announce. */
  first: RegExp;
  second: RegExp;
  /**
   * The key that moves on to the second point: Right, except on a chart
   * drawn on its side, whose categories Up and Down walk.
   */
  next?: 'ArrowDown' | 'ArrowUp';
  /**
   * Whether MUI's own keyboard focus target stays on. `SparkLineChart`
   * accepts `disableKeyboardNavigation` but does not pass it on (v9.14).
   */
  keepsMuiTabStop?: boolean;
  /** A scatter: the rotor is turned to its columns, which outline one mark each. */
  startsInGrid?: boolean;
}

const CASES: Case[] = [
  { button: 'Bar Chart', id: 'mui-bar', first: /Quarter is Q1, Revenue \(\$\) is 4200/, second: /Q2, Revenue \(\$\) is 5800/ },
  { button: 'Grouped Bar', id: 'mui-grouped', first: /Quarter is Q1, Units is 42.*North/, second: /Q2, Units is 58.*North/ },
  { button: 'Stacked Bar', id: 'mui-stacked', first: /Year is 2021, TWh is 120.*Solar/, second: /2022, TWh is 135.*Solar/ },
  { button: 'Horizontal Bar', id: 'mui-horizontal', first: /Fruit is Apple, Votes is 34/, second: /Banana, Votes is 21/, next: 'ArrowDown' },
  { button: 'Line Chart', id: 'mui-line', first: /Month is Jan, Temperature \(°C\) is 5.*Seattle/, second: /Feb, Temperature \(°C\) is 7/ },
  { button: 'Step Line', id: 'mui-step', first: /Year is 2020, Price \(\$\) is 8/, second: /Year is 2021, Price \(\$\) is 8/ },
  { button: 'Area Chart', id: 'mui-area', first: /Day is 1, Visitors is 320/, second: /Day is 2, Visitors is 410/ },
  { button: 'Stacked Area', id: 'mui-stacked-area', first: /Week is 1, Sessions is 100.*Search/, second: /Week is 2, Sessions is 120/ },
  { button: 'Scatter Chart', id: 'mui-scatter', first: /Height \(cm\) is 152, Weight \(kg\) is 48/, second: /Height \(cm\) is 160, Weight \(kg\) is 55/, startsInGrid: true },
  { button: 'Pie Chart', id: 'mui-pie', first: /Category is Chrome, Value is 64/, second: /Category is Safari, Value is 19/ },
  { button: 'Sparkline', id: 'mui-sparkline', first: /X is 0, Y is 3/, second: /X is 1, Y is 7/, keepsMuiTabStop: true },
  { button: 'Gauge', id: 'mui-gauge', first: /Value is 72, Range is 0 to 100/, second: /No more data/ },
  { button: 'Radar Chart', id: 'mui-radar', first: /Metric is Speed, Value is 80.*Alex/, second: /Metric is Power, Value is 65.*Alex/ },
  { button: 'Heatmap (Pro)', id: 'mui-heatmap', first: /Day is Mon, Time of day is Evening, Level is 15/, second: /Day is Tue, Time of day is Evening, Level is 16/ },
  { button: 'Funnel (Pro)', id: 'mui-funnel', first: /Stage is Visit, Value is 2000/, second: /Stage is Cart, Value is 800/, next: 'ArrowDown' },
  { button: 'Sankey (Pro)', id: 'mui-sankey', first: /Node is Coal, Value is 50/, second: /Coal to Power, 50/ },
  { button: 'Doughnut Chart', id: 'mui-doughnut', first: /Category is Sleep, Value is 8/, second: /Category is Work, Value is 9/ },
];

/** Opens one example and focuses its MAIDR plot. */
async function open(page: Page, example: Case): Promise<void> {
  await page.goto(PAGE);
  await page.getByRole('button', { name: example.button, exact: true }).click();
  const plot = page.locator(`#maidr-figure-${example.id} > [tabindex="0"]`);
  await plot.waitFor();
  await plot.focus();
}

async function announcement(page: Page): Promise<string> {
  return (await page.locator(TEXT).first().textContent()) ?? '';
}

test.describe('MUI X Charts adapter', () => {
  for (const example of CASES) {
    test(`${example.button}: announces each point and outlines one mark`, async ({ page }) => {
      const warnings: string[] = [];
      page.on('console', (message) => {
        if (message.type() === 'warning' || message.type() === 'error')
          warnings.push(message.text());
      });

      await open(page, example);
      if (example.startsInGrid) {
        await page.keyboard.press('Alt+Shift+ArrowDown');
      }

      await page.keyboard.press('ArrowRight');
      await expect.poll(() => announcement(page)).toMatch(example.first);
      await expect(page.locator(HIGHLIGHT)).toHaveCount(1);

      await page.keyboard.press(example.next ?? 'ArrowRight');
      await expect.poll(() => announcement(page)).toMatch(example.second);
      await expect(page.locator(HIGHLIGHT)).toHaveCount(1);

      expect(warnings.filter(text => text.includes('[MAIDR]'))).toEqual([]);
      // MUI X's own keyboard navigation is off, so MAIDR's plot is the
      // chart's only tab stop.
      await expect(page.locator(`#maidr-figure-${example.id} [tabindex="0"]`))
        .toHaveCount(example.keepsMuiTabStop ? 2 : 1);
    });
  }

  test('Step Line: outlines each sample, not a corner of the staircase', async ({ page }) => {
    await open(page, CASES.find(example => example.id === 'mui-step')!);
    const xs: number[] = [];
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('ArrowRight');
      await expect(page.locator(HIGHLIGHT)).toHaveCount(1);
      xs.push(Number(await page.locator(HIGHLIGHT).getAttribute('cx')));
    }
    // Evenly spaced samples on a point axis: equal steps between outlines.
    expect(xs[1] - xs[0]).toBeGreaterThan(0);
    expect(Math.abs((xs[2] - xs[1]) - (xs[1] - xs[0]))).toBeLessThan(1);
  });

  test('Heatmap: the outline sits on the cell being read', async ({ page }) => {
    await open(page, CASES.find(example => example.id === 'mui-heatmap')!);
    const cells = page.locator('#maidr-figure-mui-heatmap rect.MuiHeatmap-cell:not([data-maidr-owned])');
    const xs = await cells.evaluateAll(els => els.map(el => Number(el.getAttribute('x'))));
    const ys = await cells.evaluateAll(els => els.map(el => Number(el.getAttribute('y'))));

    // "Mon, Evening" is the left column's bottom cell.
    await page.keyboard.press('ArrowRight');
    await expect(page.locator(HIGHLIGHT)).toHaveCount(1);
    expect(Number(await page.locator(HIGHLIGHT).getAttribute('x'))).toBe(Math.min(...xs));
    expect(Number(await page.locator(HIGHLIGHT).getAttribute('y'))).toBe(Math.max(...ys));

    // Up to "Tue, Afternoon" after one step right.
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => announcement(page)).toMatch(/Day is Tue, Time of day is Afternoon, Level is 21/);
    const middleY = [...new Set(ys)].sort((a, b) => a - b)[1];
    expect(Number(await page.locator(HIGHLIGHT).getAttribute('y'))).toBe(middleY);
  });

  test('Scatter Chart: the outline follows the marker being read', async ({ page }) => {
    // MUI draws each marker at the origin and translates it into place. Read
    // without the translate, every marker sat at (0, 0) and the first point
    // outlined all seven while every other point outlined none. MAIDR's own
    // hidden clones of the markers carry `data-maidr-owned` and are skipped.
    await open(page, CASES.find(example => example.id === 'mui-scatter')!);
    // From the grid it starts in to its columns, one marker each.
    await page.keyboard.press('Alt+Shift+ArrowDown');
    const markers = page.locator('#maidr-figure-mui-scatter .MuiScatterChart-marker:not([data-maidr-owned])');

    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('ArrowRight');
      await expect(page.locator(HIGHLIGHT)).toHaveCount(1);
      await expect(page.locator(HIGHLIGHT)).toHaveAttribute(
        'transform',
        (await markers.nth(i).getAttribute('transform')) ?? '',
      );
    }
  });
});
