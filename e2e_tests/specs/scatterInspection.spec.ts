import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { BasePage } from '../page-objects/base-page';
import { announcementsSince, installAnnouncementRecorder } from '../utils/announcements';
import { TestConstants } from '../utils/constants';

/** Four observations in one column and one grid cell, with a tie on both axes. */
class ScatterPage extends BasePage {
  /**
   * Opens the chart.
   * @param ticks - What each axis declares of its range
   */
  public async open(ticks: object = { min: 0, max: 10, tickStep: 5 }): Promise<void> {
    // Supply the observations before the example's MAIDR bundle reads its SVG.
    await this.page.addInitScript((axis) => {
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
              x: { label: 'X', ...axis },
              y: { label: 'Y', ...axis },
            },
            selectors: '#inspection circle',
            data,
          }] }]],
        }));
      });
    }, ticks);
    await this.navigateTo('examples/scatter_plot.html');
    await this.activateMaidr('#inspection', 'inspection');
  }
}

/** Three teams, one instrument each, over a numeric depth. */
class ReefPage extends BasePage {
  public async open(): Promise<void> {
    await this.navigateTo('examples/scatter-depth.html');
    const id = await this.page.locator('svg[id]').first().getAttribute('id');
    await this.activateMaidr(`#${id}`, id!);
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
  // From the grid a scatter starts in to its columns.
  await page.keyboard.press('Alt+Shift+ArrowDown');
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
  await hear(page, 'ArrowRight', 'Cell [1,1]', '4 points');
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
  await page.keyboard.press('Alt+Shift+ArrowDown');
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

test('type a grid size, move between its cells, and find it again after leaving the chart', async ({ page }) => {
  await new ScatterPage(page).open();
  await page.keyboard.press('Alt+Shift+ArrowDown');
  await hear(page, 'ArrowRight', '4 points');
  await page.keyboard.press('Shift+G');
  const dialog = page.getByRole('dialog', { name: 'Grid size' });
  await expect(dialog.getByRole('combobox')).toBeFocused();

  // X 0 to 10 in 10 columns, Y 0 to 10 in 5 rows: the column at x = 1 is the
  // second, and its top point, y = 3, is in the second row.
  await page.keyboard.type('5 10');
  await hear(page, 'Enter', 'GRID NAVIGATION: 5 by 10 GRID', 'Cell [2,2]');
  await expect(dialog).toBeHidden();
  await hear(page, 'ArrowDown', 'Cell [1,2]');

  await page.keyboard.press('Shift+G');
  await expect(dialog.getByRole('option', { selected: true })).toHaveText('5 by 10, current');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await hear(page, 'ArrowRight', 'Cell [1,3]');

  // Out to a control before the chart, and back with Tab.
  await page.evaluate(() => {
    const button = document.createElement('button');
    button.id = 'before-chart';
    document.body.prepend(button);
    button.focus();
  });
  await expect(page.locator('#before-chart')).toBeFocused();
  await hear(page, 'Tab', 'Cell [1,3]');
  await page.keyboard.press('Shift+G');
  await expect(dialog.getByRole('option', { selected: true })).toHaveText('5 by 10, current');
});

test('choose a grid size from braille with the arrows and return to the braille field', async ({ page }) => {
  await new ScatterPage(page).open();
  await page.keyboard.press('b');
  const braille = page.locator(`textarea[id^="${TestConstants.BRAILLE_TEXTAREA}"]`);
  await expect(braille).toBeFocused();
  const before = await braille.inputValue();

  await page.keyboard.press('Shift+G');
  const dialog = page.getByRole('dialog', { name: 'Grid size' });
  await expect(dialog.getByRole('option', { selected: true })).toHaveText('2 by 2, chart default, current');
  await page.keyboard.press('ArrowDown');
  await hear(page, 'Enter', 'Grid 3 by 3', 'Cell [1,1]');

  await expect(braille).toBeFocused();
  expect(await braille.inputValue()).not.toBe(before);
  await hear(page, 'ArrowRight', 'Cell [1,2]');
});

test('choose which groups to include, and never none of them', async ({ page }) => {
  await new ReefPage(page).open();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+Z');

  const dialog = page.getByRole('dialog');
  const boxes = dialog.getByRole('checkbox');
  await expect(boxes.first()).toBeFocused();
  for (const box of await boxes.all()) {
    await expect(box).toBeChecked();
  }

  // None at all is refused, in the dialog.
  await page.keyboard.press('Space');
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('alert')).toHaveText('Select at least one group');

  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await hear(page, 'Enter', '2 of 3');
  await expect(dialog).toBeHidden();
  await hear(page, 'PageUp', 'Layer 2 of 3');

  // The choice is there to change again, and Escape leaves it alone.
  await page.keyboard.press('Shift+Z');
  await expect(boxes.last()).not.toBeChecked();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await hear(page, 'PageDown', 'Layer 1 of 3');
});

test('leave a group out from braille, and read the grid of the rest there', async ({ page }) => {
  await new ReefPage(page).open();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('b');
  const braille = page.locator(`textarea[id^="${TestConstants.BRAILLE_TEXTAREA}"]`);
  await expect(braille).toBeFocused();
  const before = await braille.inputValue();

  await page.keyboard.press('Shift+Z');
  await expect(page.getByRole('dialog').getByRole('checkbox').first()).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await hear(page, 'Enter', '2 of 3', 'Cell');

  await expect(braille).toBeFocused();
  expect(await braille.inputValue()).not.toBe(before);
  await hear(page, 'ArrowRight', 'Cell');
});

test('start a scatter whose axes describe no grid in one cut from its points', async ({ page }) => {
  await new ScatterPage(page).open({});

  const rotor = page.locator('#maidr-rotor-area');
  await hear(page, 'ArrowRight', 'Cell [5,1]', 'X is 1 through 2.4', '(1, 3)');
  await hear(page, 'ArrowRight', 'Cell [5,2]', 'no points');
  await page.keyboard.press('Alt+Shift+ArrowDown');
  await expect(rotor).toContainText('ROW AND COLUMN NAVIGATION');
  await page.keyboard.press('Alt+Shift+ArrowUp');
  await expect(rotor).toContainText('GRID NAVIGATION: 5 by 5 GRID');
});

test('cut a scatter on logarithmic axes evenly along them as they are drawn', async ({ page }) => {
  await new ScatterPage(page).open({ scale: 'log' });

  await hear(page, 'ArrowRight', 'Cell [5,1]', 'X is 1 through 1.52', '(1, 3)');
  await hear(page, 'ArrowRight', 'Cell [5,2]', 'X is 1.52 through 2.3', 'no points');
});
