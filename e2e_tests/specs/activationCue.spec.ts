import { expect, test } from '@playwright/test';

test('Tab and Shift+Tab play the activation cue once per entry', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Exercises native Chromium keyboard focus and Web Audio.');
  await page.addInitScript(() => {
    const notes: number[] = [];
    Object.assign(window, { chartActivationNotes: notes });
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (when?: number): void {
      const frequency = this.frequency.value;
      if (Math.abs(frequency - 523.25) < 0.1 || Math.abs(frequency - 1046.5) < 0.1) {
        notes.push(frequency);
      }
      start.call(this, when);
    };
  });
  await page.goto('examples/barplot.html');
  const chart = page.locator('figure [tabindex="0"]').first();
  await expect(chart).toBeAttached();
  await page.evaluate(() => {
    const next = document.createElement('button');
    next.textContent = 'After chart';
    document.body.append(next);
  });
  const count = async (): Promise<number> => page.evaluate(() =>
    (window as typeof window & { chartActivationNotes: number[] }).chartActivationNotes.length);

  await page.keyboard.press('Tab');
  await expect(chart).toBeFocused();
  await expect.poll(count).toBe(2);

  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'After chart' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(chart).toBeFocused();
  await expect.poll(count).toBe(4);
});
