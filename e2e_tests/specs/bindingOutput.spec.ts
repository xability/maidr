import type { Page } from '@playwright/test';
import type { Reading } from '../page-objects/plots/bindingOutput-page';
import { expect, test } from '@playwright/test';
import { BindingOutputPage } from '../page-objects/plots/bindingOutput-page';

/**
 * What r-maidr and py-maidr readers get from this build.
 *
 * Most pages MAIDR reads are not written in this repository. r-maidr and
 * py-maidr each emit their own payloads against their own renderers (svglite,
 * formerly gridSVG, and matplotlib), and py-maidr loads the latest maidr.js by default -- so a
 * release reaches every installed copy of it the day it is published. The
 * 4.x changes to what a layer reads from `selectors` (#750, #991, #1135) were
 * each checked against every producer in this tree, and between them took the
 * highlight off r-maidr's and py-maidr's bars, points, pies and heat maps for
 * weeks: speech and navigation kept working, so nothing failed.
 *
 * Each fixture under `e2e_tests/fixtures/bindings/` is a real page one of them
 * produced, with its bundled maidr.js replaced by this build. The `legacy`
 * ones are what they emitted before they changed to match 4.x -- selectors in
 * a list -- which is still what every installed py-maidr up to 1.24 emits;
 * the rest are what they emit today. See the README beside them for how each
 * was made.
 *
 * What is checked is what a reader sees: that pressing an arrow key outlines a
 * mark, and, where the marks are bars, that the outlined bar is the announced
 * one -- a taller bar is a larger number on every chart here, so the heights
 * have to rank the way the announced values do. A highlight on the wrong bar
 * is worse than none, and #1135 produced exactly that.
 *
 * Each of these pages holds its chart and nothing else, so high contrast
 * paints the whole page behind it. A page that shows something of its own
 * keeps its colours and only the chart is painted; taking one of these for
 * such a page would leave a light margin around every chart a binding saves.
 */

/** How strictly a fixture's highlight is checked. */
type Check = 'ranks' | 'moves' | 'outlined';

const FIXTURES: ReadonlyArray<{ name: string; check: Check }> = [
  // Written before 4.0, selectors in a list.
  { name: 'r-legacy-ggplot2-bar', check: 'ranks' },
  { name: 'r-legacy-ggplot2-point', check: 'moves' },
  { name: 'r-legacy-ggplot2-pie', check: 'outlined' },
  { name: 'r-legacy-base-stacked', check: 'ranks' },
  { name: 'py-legacy-seaborn-scatter', check: 'moves' },
  { name: 'py-legacy-matplotlib-eventplot', check: 'outlined' },
  // What the bindings emit today.
  { name: 'r-ggplot2-dodged', check: 'ranks' },
  { name: 'r-ggplot2-stacked', check: 'ranks' },
  { name: 'r-base-dodged', check: 'ranks' },
  { name: 'r-ggplot2-area', check: 'outlined' },
  { name: 'r-ggplot2-heat', check: 'outlined' },
  { name: 'py-seaborn-dodged', check: 'ranks' },
  { name: 'py-matplotlib-line', check: 'moves' },
  { name: 'py-seaborn-heat', check: 'outlined' },
  // Each rung outlines its own box of the ladder, not the whole ladder (#1682).
  { name: 'py-seaborn-boxen', check: 'moves' },
];

/**
 * The first pair of readings whose outlined heights do not rank the way their
 * announced values do, or null when every pair does.
 * @param readings - One reading per step, each with a value and an outline
 * @returns A description of the first mismatch, or null
 */
function misranked(readings: Reading[]): string | null {
  const byValue = readings
    .filter(r => r.value !== null && r.box !== null)
    .map(r => ({ value: r.value as number, height: (r.box as { height: number }).height }))
    .sort((a, b) => a.value - b.value);
  for (let i = 1; i < byValue.length; i++) {
    const lower = byValue[i - 1];
    const upper = byValue[i];
    const wrong = upper.value > lower.value
      ? upper.height <= lower.height + 0.5
      : Math.abs(upper.height - lower.height) > 0.5;
    if (wrong) {
      return `${lower.value} outlined ${lower.height.toFixed(1)}px tall, `
        + `${upper.value} outlined ${upper.height.toFixed(1)}px tall`;
    }
  }
  return null;
}

/**
 * Whether two page boxes are the same to within a pixel and a half, as a
 * highlight drawn over an element is.
 * @param a - One box
 * @param b - The other
 * @returns True when both exist and every side agrees
 */
function sameBox(a: Reading['box'], b: Reading['box']): boolean {
  return a !== null && b !== null
    && (['x', 'y', 'width', 'height'] as const).every(side => Math.abs(a[side] - b[side]) <= 1.5);
}

/**
 * How far the chart starts from the left edge of MAIDR's article.
 * @param page - A page with one MAIDR chart
 * @returns The indent in pixels, or null when there is no chart
 */
async function chartIndent(page: Page): Promise<number | null> {
  return page.evaluate(() => {
    const article = document.querySelector('article[id^="maidr-article-"]');
    const plot = article?.querySelector('figure[id^="maidr-figure-"] > [tabindex]');
    if (!article || !plot) {
      return null;
    }
    return plot.getBoundingClientRect().left - article.getBoundingClientRect().left;
  });
}

test.describe('language binding layout', () => {
  // None of these pages styles `figure`, so the browser's default margins
  // reach MAIDR's: 40px on either side, which indent the chart and widen any
  // frame sized to fit it (#1375).
  for (const name of ['py-matplotlib-line', 'r-ggplot2-dodged']) {
    test(`${name}: the chart starts at the edge of its article`, async ({ page }) => {
      const binding = new BindingOutputPage(page);
      await binding.open(name);

      expect(await chartIndent(page)).toBe(0);
    });
  }

  test('a margin the page sets on its figures still applies', async ({ page }) => {
    const binding = new BindingOutputPage(page);
    await binding.open('py-matplotlib-line');

    await page.addStyleTag({ content: 'figure { margin-left: 24px; }' });

    expect(await chartIndent(page)).toBe(24);
  });
});

test.describe('language binding violin quartiles', () => {
  // seaborn's `violinplot(inner="quart")` draws the quartiles as three lines
  // and no box. py-maidr (xability/py-maidr#978) leaves `iq` empty and names
  // the lines under `q1`, `q2` and `q3`; the violin box read only `iq` for
  // its 25% and 75%, so both were announced with nothing outlined.
  test('py-seaborn-violin-quart: each quartile outlines its own line', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    const binding = new BindingOutputPage(page);
    await binding.open('py-seaborn-violin-quart');
    const [lines] = await binding.measureBoxSelectors('violin_box', ['q1', 'q2', 'q3']);
    await binding.enter();

    // The first key lands on the first violin's minimum, then Up climbs.
    await binding.step('ArrowUp');
    const stops: Reading[] = [];
    for (let i = 0; i < 3; i++) {
      stops.push(await binding.step('ArrowUp'));
    }

    expect(errors).toEqual([]);
    (['q1', 'q2', 'q3'] as const).forEach((key, i) => {
      const label = ['25%', '50%', '75%'][i];
      expect(stops[i].text).toContain(label);
      expect(stops[i].outlined, `nothing outlined at ${label}`).toBeGreaterThan(0);
      expect(sameBox(stops[i].box, lines[key]), `${label} outlined ${JSON.stringify(stops[i].box)}, not the ${key} line ${JSON.stringify(lines[key])}`)
        .toBe(true);
    });
  });
});

test.describe('language binding output', () => {
  for (const { name, check } of FIXTURES) {
    test(`${name}: an arrow key outlines the announced mark, and C paints the page`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      const binding = new BindingOutputPage(page);
      await binding.open(name);
      await binding.enter();

      const readings: Reading[] = [];
      for (let i = 0; i < 3; i++) {
        readings.push(await binding.step('ArrowRight'));
      }

      expect(errors).toEqual([]);
      expect(readings[0].outlined, `${name}: nothing outlined after ArrowRight`).toBeGreaterThan(0);
      if (check === 'ranks') {
        expect(misranked(readings), `${name}: the outlined bar is not the announced one`).toBeNull();
      }
      if (check === 'moves') {
        const boxes = readings.map(r => r.box && `${Math.round(r.box.x)},${Math.round(r.box.y)}`);
        expect(new Set(boxes).size, `${name}: the outline stayed put while the reader moved`)
          .toBeGreaterThan(1);
      }

      const before = await binding.readBackdrop();
      const on = await binding.toggleHighContrast();
      const off = await binding.toggleHighContrast();

      expect(on.page, `${name}: high contrast did not paint the page`).toBe('rgb(0, 0, 0)');
      expect(on.chartStyle, `${name}: high contrast painted the chart, not the page`).toBe('');
      expect(off.pageStyle, `${name}: high contrast left the page painted`).toBe(before.pageStyle);
      expect(off.page).toBe(before.page);
    });
  }
});
