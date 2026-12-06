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
 * py-maidr's Altair pages. py-maidr draws nothing for these itself: it writes
 * the chart's Vega-Lite spec into the page and hands it to
 * `maidrVegaLite.embed` from `vegalite.js`, which draws it with Vega and reads
 * the drawing, so what a reader gets is this repository's Vega-Lite adapter.
 *
 * The pages load Vega, Vega-Lite and Vega-Embed from jsDelivr, as py-maidr
 * writes them; none of the three is a dependency of this repository. These
 * tests therefore need the network, which CI has.
 *
 * Each reading is the text MAIDR shows after one key, and `moves` says where
 * the outline goes on that key: `right` and `up` are a step across the
 * chart, `same` a key that changes layer and stays on the same x.
 */
interface AltairStep {
  readonly key: string;
  readonly heard: string;
  readonly moves?: 'right' | 'up' | 'same';
}

/**
 * A fixture, the keys pressed on it and what each is heard as. `bars` checks
 * the outlined bars rank as the announced values do; `points` checks the
 * outlined points do, a larger value drawn higher.
 */
const ALTAIR: ReadonlyArray<{ name: string; steps: AltairStep[]; bars?: boolean; points?: boolean }> = [
  {
    name: 'py-altair-bar',
    bars: true,
    steps: [
      { key: 'ArrowRight', heard: 'Day is Thur, Count is 62' },
      { key: 'ArrowRight', heard: 'Day is Fri, Count is 19', moves: 'right' },
      { key: 'ArrowRight', heard: 'Day is Sat, Count is 87', moves: 'right' },
    ],
  },
  {
    // Dates with no zone: Vega-Lite draws them at local midnight, so the
    // reader hears the day the tick is drawn at, in every zone (#1746).
    name: 'py-altair-line-temporal',
    points: true,
    steps: [
      { key: 'ArrowRight', heard: 'Date is 1/15/2024, Price is 101' },
      { key: 'ArrowRight', heard: 'Date is 1/16/2024, Price is 104', moves: 'right' },
      { key: 'ArrowRight', heard: 'Date is 1/17/2024, Price is 98', moves: 'right' },
    ],
  },
  {
    // `yearmonth(date)`, the bar's height a sum: one bar a month, read from
    // the time unit's column rather than the raw dates (#1748).
    name: 'py-altair-bar-timeunit',
    bars: true,
    steps: [
      { key: 'ArrowRight', heard: 'Month is Jan 2024, Sales is 30' },
      { key: 'ArrowRight', heard: 'Month is Feb 2024, Sales is 55', moves: 'right' },
      { key: 'ArrowRight', heard: 'Month is Mar 2024, Sales is 20', moves: 'right' },
    ],
  },
  {
    // Coloured by `mean(visits)`, an aggregate (#1747). PM is the lower row,
    // and the reader starts there.
    name: 'py-altair-heat',
    steps: [
      { key: 'ArrowRight', heard: 'Day is Mon, Shift is PM, Mean visits is 16' },
      { key: 'ArrowRight', heard: 'Day is Tue, Shift is PM, Mean visits is 26', moves: 'right' },
      { key: 'ArrowUp', heard: 'Day is Tue, Shift is AM, Mean visits is 22', moves: 'up' },
    ],
  },
  {
    // Bars with a line over them: Page Up moves to the line at the same month.
    name: 'py-altair-layered',
    steps: [
      { key: 'ArrowRight', heard: 'Month is Jan, Rainfall (mm) is 40' },
      { key: 'ArrowRight', heard: 'Month is Feb, Rainfall (mm) is 55', moves: 'right' },
      { key: 'PageUp', heard: 'Layer 2 of 2: single line plot at Month is Feb, Rainfall (mm) is 50', moves: 'same' },
      { key: 'ArrowRight', heard: 'Month is Mar, Rainfall (mm) is 48', moves: 'right' },
    ],
  },
];

/**
 * Where an outline is, as its centre.
 * @param reading - A reading with an outline
 * @returns The outline's centre, in page coordinates
 */
function centre(reading: Reading): { x: number; y: number } {
  const box = reading.box as NonNullable<Reading['box']>;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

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

// Read on either side of Greenwich: a date read in the wrong zone names the
// day before west of it and can name the day after east of it.
for (const zone of ['America/Chicago', 'Asia/Seoul']) {
  test.describe(`py-maidr Altair output, read in ${zone}`, () => {
    test.use({ timezoneId: zone, locale: 'en-US' });

    for (const { name, steps, bars, points } of ALTAIR) {
      test(`${name}: each key is heard and the outline follows it`, async ({ page }) => {
        const errors: string[] = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('console', (message) => {
          if (message.text().toLowerCase().includes('[maidr'))
            errors.push(`${message.type()}: ${message.text()}`);
        });
        // The chart is MAIDR's once its figure holds the svg Vega drew.
        const binding = new BindingOutputPage(page, 'bindings', '[id^="maidr-figure-"] svg');
        await binding.open(name);
        await binding.enter();

        const readings: Reading[] = [];
        for (const { key } of steps) {
          readings.push(await binding.step(key));
        }

        expect(readings.map(r => r.text)).toEqual(steps.map(s => s.heard));
        expect(errors).toEqual([]);
        for (const [i, reading] of readings.entries()) {
          expect(reading.outlined, `${name}: nothing outlined after "${reading.text}"`).toBeGreaterThan(0);
          const moves = steps[i].moves;
          if (!moves) {
            continue;
          }
          const from = centre(readings[i - 1]);
          const to = centre(reading);
          if (moves === 'right') {
            expect(to.x, `${name}: the outline did not move right to "${reading.text}"`).toBeGreaterThan(from.x + 1);
          } else if (moves === 'up') {
            expect(to.y, `${name}: the outline did not move up to "${reading.text}"`).toBeLessThan(from.y - 1);
            expect(Math.abs(to.x - from.x)).toBeLessThan(1);
          } else {
            expect(Math.abs(to.x - from.x), `${name}: the outline left the month on "${reading.text}"`).toBeLessThan(1);
          }
        }
        if (bars) {
          expect(misranked(readings), `${name}: the outlined bar is not the announced one`).toBeNull();
        }
        if (points) {
          const byValue = [...readings].sort((a, b) => (a.value ?? 0) - (b.value ?? 0));
          const heights = byValue.map(r => -centre(r).y);
          expect(heights, `${name}: a larger value is not outlined higher`)
            .toEqual([...heights].sort((a, b) => a - b));
        }
      });
    }
  });
}
