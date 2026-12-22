import { expect, test } from '@playwright/test';
import { BasePage } from '../page-objects/base-page';
import { TestConstants } from '../utils/constants';
import { normalizeText } from '../utils/text';

/** The example's own page, driven through the shared base helpers. */
class ScatterClustersPage extends BasePage {
  private readonly notification = `#${TestConstants.MAIDR_NOTIFICATION_CONTAINER} ${TestConstants.PARAGRAPH}`;

  /** Opens the example and enters the chart. */
  public async open(): Promise<void> {
    await super.navigateTo('examples/scatter-clusters.html');
    await super.verifyPlotLoaded('svg');
    await super.activateMaidr('svg', 'scatter-clusters');
  }

  /**
   * Presses a key and expects the reader to hear every phrase.
   * @param key - The key
   * @param phrases - What the announcement holds
   */
  public async hear(key: string, ...phrases: string[]): Promise<void> {
    await this.page.keyboard.press(key);
    for (const phrase of phrases) {
      await expect.poll(async () => normalizeText(await super.getInstructionText(this.notification)))
        .toContain(phrase);
    }
  }
}

test('walk the clusters of a scatter plot, look into one, and go on from it', async ({ page }) => {
  const chart = new ScatterClustersPage(page);
  await chart.open();
  await chart.hear('ArrowRight', 'Cell [1,1]');

  // The clusters are the last mode: past rows and columns, going down.
  await page.keyboard.press('Alt+Shift+ArrowDown');
  await page.keyboard.press('Alt+Shift+ArrowDown');
  await expect(page.getByText('2 clusters').first()).toBeAttached();

  await chart.hear('ArrowRight', 'Cluster 1 of 2, lower left, 50 points', 'Species is setosa', 'Enter');
  await chart.hear('ArrowRight', 'Cluster 2 of 2', '99 points', 'Species is versicolor (50), virginica (49)');
  await chart.hear('ArrowRight', 'No cluster found');
  await chart.hear('p', 'Cluster 2 of 2');
  await chart.hear('Enter', 'Point 1 of 99', 'Species is versicolor');
  await chart.hear('Escape', 'Cluster 2 of 2');
  await chart.hear('ArrowLeft', 'Cluster 1 of 2');

  await page.keyboard.press('b');
  const braille = page.locator(`textarea[id^="${TestConstants.BRAILLE_TEXTAREA}"]`);
  await expect(braille).toBeFocused();
  await expect(braille).not.toHaveValue('');
});
