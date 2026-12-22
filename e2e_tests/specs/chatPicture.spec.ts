import type { Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

/**
 * The picture of the chart that goes to the AI with a question.
 *
 * Checked on what actually leaves the browser: the request to the provider,
 * answered here so that no key and no network are needed.
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FOCUS_TARGET = '[id^="maidr-figure-"] [tabindex="0"], [role="image"][tabindex="0"], [role="img"][tabindex="0"]';

interface Picture {
  width: number;
  height: number;
  /** The top left pixel, which no chart here draws on. */
  corner: number[];
  /** How many clearly different colors it holds. One is a blank picture. */
  colors: number;
}

/** Serves the library files the examples load from a CDN from node_modules. */
async function serveLibrary(page: Page, url: string, dir: string, name?: string): Promise<void> {
  await page.route(url, async (route) => {
    const file = path.join(repoRoot, 'node_modules', dir, name ?? path.basename(new URL(route.request().url()).pathname));
    await route.fulfill({
      body: fs.readFileSync(file),
      contentType: file.endsWith('.css') ? 'text/css' : 'text/javascript',
    });
  });
}

/** Moves into the page's chart, onto its first point. */
async function enterChart(page: Page): Promise<void> {
  const chart = page.locator(FOCUS_TARGET).first();
  await chart.waitFor({ state: 'attached' });
  await chart.focus();
  await page.keyboard.press('ArrowRight');
}

/** Asks the AI about the chart the reader is in; returns the picture it was sent. */
async function pictureSentWithQuestion(page: Page): Promise<string> {
  let sent: string | null = null;
  await page.route('https://api.openai.com/**', async (route) => {
    sent = route.request().postData()?.match(/data:image\/jpeg;base64,[\w+/=]+/)?.[0] ?? '';
    await route.fulfill({ json: { choices: [{ message: { content: 'An answer.' } }] } });
  });

  await page.keyboard.press('Control+,');
  await page.getByRole('tab', { name: 'AI', exact: true }).click();
  const row = page.locator('.settings-model-row').filter({ hasText: 'OpenAI' }).first();
  await row.getByRole('switch').or(row.getByRole('checkbox')).first().click();
  await row.locator('input[type="password"]').fill('sk-test');
  await page.getByRole('button', { name: /save/i }).click();
  await page.keyboard.press('Shift+?');
  await page.getByRole('textbox').last().fill('What is the trend?');
  await page.keyboard.press('Enter');
  await expect.poll(() => sent).not.toBeNull();
  expect(sent, 'the question carries a picture').not.toBe('');
  return sent!;
}

/** Decodes a picture and describes it. */
async function describePicture(page: Page, picture: string): Promise<Picture> {
  return page.evaluate(async (url) => {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const colors = new Set<number>();
    for (let i = 0; i < data.length; i += 4) {
      colors.add((data[i] >> 6) * 16 + (data[i + 1] >> 6) * 4 + (data[i + 2] >> 6));
    }
    return {
      width: canvas.width,
      height: canvas.height,
      corner: Array.from(data.slice(0, 3)),
      colors: colors.size,
    };
  }, picture);
}

/**
 * How many spots plainly differ between two pictures of one chart. Each is
 * shrunk to a quarter first, so that a half pixel's shift is not a difference,
 * and the edge is left out, where the page shows its focus ring.
 */
async function countDiffering(page: Page, a: string, b: string): Promise<number> {
  return page.evaluate(async (urls) => {
    const images = await Promise.all(urls.map(async (url) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      return image;
    }));
    const width = Math.round(images[0].naturalWidth / 4);
    const height = Math.round(images[0].naturalHeight / 4);
    const [first, second] = images.map((image) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, 0, 0, width, height);
      return ctx.getImageData(0, 0, width, height).data;
    });
    const edge = 3;
    let differing = 0;
    for (let y = edge; y < height - edge; y++) {
      for (let x = edge; x < width - edge; x++) {
        const i = (y * width + x) * 4;
        differing += [0, 1, 2].some(c => Math.abs(first[i + c] - second[i + c]) > 60) ? 1 : 0;
      }
    }
    return differing;
  }, [a, b]);
}

test.describe('the picture sent to the AI', () => {
  test('is the chart, for an SVG chart', async ({ page }) => {
    await page.goto('examples/barplot.html');
    const box = await page.locator('svg').first().boundingBox();
    await enterChart(page);
    const picture = await describePicture(page, await pictureSentWithQuestion(page));

    expect(Math.abs(picture.width - box!.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(picture.height - box!.height)).toBeLessThanOrEqual(1);
    expect(Math.min(...picture.corner)).toBeGreaterThan(240);
    expect(picture.colors).toBeGreaterThan(1);
  });

  test('is the chart, for a canvas chart', async ({ page }) => {
    await serveLibrary(page, 'https://cdn.jsdelivr.net/npm/uplot@*/dist/*', 'uplot/dist');
    await page.goto('examples/uplot/line.html');
    await enterChart(page);
    const picture = await describePicture(page, await pictureSentWithQuestion(page));

    expect(Math.min(...picture.corner)).toBeGreaterThan(240);
    expect(picture.colors).toBeGreaterThan(1);
  });

  // Matplotlib draws every digit of one shape from one definition, in whatever
  // color it is used; Plotly fills a color bar from a gradient in another SVG.
  for (const [chart, example] of [['a Matplotlib heatmap', 'heatmap'], ['a Plotly heatmap', 'plotly-heatmap']]) {
    test(`looks like the page, for ${chart}`, async ({ page }) => {
      await page.setViewportSize({ width: 1200, height: 1000 });
      await serveLibrary(page, 'https://cdn.plot.ly/plotly-*.min.js', 'plotly.js-dist-min', 'plotly.min.js');
      await page.goto(`examples/${example}.html`);
      await enterChart(page);
      const svg = page.locator('svg').first();
      const onPage = `data:image/png;base64,${(await svg.screenshot()).toString('base64')}`;
      const sent = await pictureSentWithQuestion(page);

      expect(await countDiffering(page, onPage, sent)).toBeLessThan(10);
    });
  }
});
