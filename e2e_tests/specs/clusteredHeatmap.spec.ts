import { expect, test } from '@playwright/test';
import { BasePage } from '../page-objects/base-page';
import { TestConstants } from '../utils/constants';
import { normalizeText } from '../utils/text';

/** The example's own page, driven through the shared base helpers. */
class ClusteredHeatmapPage extends BasePage {
  private readonly notification = `#${TestConstants.MAIDR_NOTIFICATION_CONTAINER} ${TestConstants.PARAGRAPH}`;

  /** Opens the example and enters the chart. */
  public async open(): Promise<void> {
    await super.navigateTo('examples/clustered-heatmap.html');
    await super.verifyPlotLoaded('svg');
    await super.activateMaidr('svg', 'clustered-heatmap');
  }

  /**
   * Expects the reader to hear a phrase at the position they are now in.
   * @param phrases - What the announcement holds
   */
  public async expectAnnounced(...phrases: string[]): Promise<void> {
    for (const phrase of phrases) {
      await expect.poll(async () => normalizeText(await super.getInstructionText(this.notification)))
        .toContain(phrase);
    }
  }
}

test.describe('Clustered heatmap', () => {
  test('names the clusters of a cell and jumps between clusters', async ({ page }) => {
    const chart = new ClusteredHeatmapPage(page);
    await chart.open();

    // The first arrow enters at the bottom left cell.
    await page.keyboard.press('ArrowRight');
    await chart.expectAnnounced('Control 1', 'KRAS', 'Column cluster is Control', 'Row cluster is Growth signalling');

    // Data, lower value, higher value, clusters.
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('Alt+Shift+ArrowUp');
    }
    await page.keyboard.press('ArrowRight');
    await chart.expectAnnounced('Treated 1', 'KRAS', 'Column cluster is Treated');
    await page.keyboard.press('ArrowUp');
    await chart.expectAnnounced('Treated 1', 'BRCA1', 'Row cluster is DNA repair');
    await page.keyboard.press('ArrowUp');
    await chart.expectAnnounced('No cluster found above');
    await page.keyboard.press('ArrowDown');
    await chart.expectAnnounced('Treated 1', 'MYC', 'Row cluster is Growth signalling');
  });
});
