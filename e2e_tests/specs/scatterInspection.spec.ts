import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { BasePage } from '../page-objects/base-page';
import { announcementsSince, installAnnouncementRecorder } from '../utils/announcements';
import { TestConstants } from '../utils/constants';

/** Four observations in one column and one grid cell, with a tie on both axes. */
class ScatterPage extends BasePage {
  public async open(): Promise<void> {
    // Supply the observations before the example's MAIDR bundle reads its SVG.
    await this.page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        const svg = document.querySelector('svg[maidr]')!;
        const data = [
          { x: 1, y: 3, label: 'Summit' },
          { x: 1, y: 2, label: 'Birch' },
          { x: 1, y: 1, label: 'Valley' },
          { x: 1, y: 2, label: 'Cedar' },
          { x: 8, y: 1, label: 'Meadow' },
        ];
        svg.id = 'inspection';
        svg.innerHTML = data.map(({ x, y }) =>
          `<circle cx="${x * 40}" cy="${300 - y * 30}" r="5"/>`).join('');
        svg.setAttribute('maidr', JSON.stringify({
          id: svg.id,
          subplots: [[{ layers: [{
            id: 'observations',
            type: 'point',
            axes: {
              x: { label: 'X', min: 0, max: 10, tickStep: 5 },
              y: { label: 'Y', min: 0, max: 10, tickStep: 5 },
            },
            selectors: '#inspection circle',
            data,
          }] }]],
        }));
      });
    });
    await this.navigateTo('examples/scatter_plot.html');
    await this.activateMaidr('#inspection', 'inspection');
  }
}

/** Each press must add a fresh live-region announcement, including replay. */
async function hear(page: Page, key: string, ...fragments: string[]): Promise<void> {
  const before = await installAnnouncementRecorder(page);
  await page.keyboard.press(key);
  await expect.poll(async () => (await announcementsSince(page, before))
    .some(text => fragments.every(fragment => text.includes(fragment))), {
    message: `${key} should announce ${fragments.join(' and ')}`,
  }).toBe(true);
}

test('inspect a column, distinguish coincident points and resume at the next column', async ({ page }) => {
  await new ScatterPage(page).open();
  await hear(page, 'ArrowRight', '4 points', 'Enter');
  await hear(page, 'Enter', 'Point 1 of 4', 'Valley');
  await hear(page, 'ArrowRight', 'Point 2 of 4', 'Birch');
  await hear(page, 'p', 'Point 2 of 4');
  await hear(page, 'Space', 'Point 2 of 4', 'Birch');
  await hear(page, 'ArrowRight', 'Point 3 of 4', 'Cedar');
  await hear(page, 'ArrowLeft', 'Point 2 of 4', 'Birch');
  await hear(page, 'Escape', '4 points');
  await hear(page, 'ArrowRight', 'Meadow');
});

test('inspect a dense grid cell from braille and return to the same cell', async ({ page }) => {
  await new ScatterPage(page).open();
  await page.keyboard.press('Alt+Shift+ArrowUp');
  await hear(page, 'Space', 'Cell [1,1]', '4 points');
  await page.keyboard.press('b');
  const braille = page.locator(`textarea[id^="${TestConstants.BRAILLE_TEXTAREA}"]`);
  await expect(braille).toBeFocused();

  await hear(page, 'Enter', 'Point 1 of 4', 'Valley');
  await hear(page, 'ArrowRight', 'Point 2 of 4', 'Birch');
  await hear(page, 'ArrowRight', 'Point 3 of 4', 'Cedar');
  await hear(page, 'ArrowRight', 'Point 4 of 4', 'Summit');
  await hear(page, 'Escape', 'Cell [1,1]', '4 points');
  await expect(braille).toBeFocused();
  await hear(page, 'ArrowRight', 'Cell [1,2]');
});

test('jump within the list, recover at its edge and keep terse readings distinct', async ({ page }) => {
  await new ScatterPage(page).open();
  await hear(page, 'ArrowRight', '4 points');
  await hear(page, 'Enter', 'Point 1 of 4', 'Escape');
  await hear(page, 'Control+ArrowRight', 'Point 4 of 4', 'Summit');
  await hear(page, 'ArrowRight', 'No more data');
  await hear(page, 'ArrowRight', 'No more data');
  await hear(page, 'Control+ArrowLeft', 'Point 1 of 4', 'Valley');
  await page.keyboard.press('t');
  await hear(page, 'ArrowRight', '2 of 4', 'Birch');
  await hear(page, 'ArrowRight', '3 of 4', 'Cedar');
  await hear(page, 'Escape', '4 points');
});

test('compare depth at a single position, then isolate each instrument at the same station', async ({ page }) => {
  await page.goto('examples/scatter-depth.html');
  await expect(page.locator('#reef')).toBeVisible();
  await page.keyboard.press('Tab');
  await hear(page, 'ArrowRight', 'Station is 1', 'Depth (m) is 1, 5, 9', 'Team is Bay');
  await hear(page, 'Enter', 'Point 1 of 3', 'Depth (m) is 1', 'Temperature (°C) is 16');
  await hear(page, 'ArrowRight', 'Point 2 of 3', 'Depth (m) is 5', 'Temperature (°C) is 16');
  await hear(page, 'ArrowRight', 'Point 3 of 3', 'Depth (m) is 9', 'Temperature (°C) is 16');
  await hear(page, 'Escape', 'Station is 1');
  await hear(page, 'ArrowRight', 'Station is 2', 'Bay, Cape, Inlet');
  await hear(page, 'PageUp', 'Layer 2 of 4', 'Bay', 'Station is 2', 'Temperature (°C) is 14');
  await hear(page, 'PageUp', 'Layer 3 of 4', 'Cape', 'Station is 2', 'Temperature (°C) is 16');
  await hear(page, 'PageUp', 'Layer 4 of 4', 'Inlet', 'Station is 2', 'Temperature (°C) is 18');
  await hear(page, 'PageDown', 'Layer 3 of 4', 'Cape');
  await hear(page, 'PageDown', 'Layer 2 of 4', 'Bay');
  await hear(page, 'PageDown', 'Layer 1 of 4', 'All', 'Station is 2', 'Bay, Cape, Inlet');
  await hear(page, 's', 'Sound is separate');
  await hear(page, 'Space', 'Station is 2', 'Bay, Cape, Inlet');
});
