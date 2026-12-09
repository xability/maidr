import { expect, test } from '@playwright/test';

const samples = [
  { name: 'Gantt', path: 'examples/gantt.html', chart: '#gantt-project-schedule' },
  { name: 'bar', path: 'examples/barplot.html', chart: 'svg[id="bar"]' },
  { name: 'scatter', path: 'examples/scatter_plot.html', chart: 'svg' },
] as const;

interface DotPadProbe {
  graphicWrites: number;
  noteStarts: number;
}

for (const sample of samples) {
  test(`${sample.name}: unassigned keys warn throughout a DotPad connection`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Uses the Chromium Web Serial connection path.');

    await page.addInitScript(() => {
      const device = {
        cellType: 'Virtual DotPad',
        numberCellColumns: 30,
        numberCellRows: 10,
        numberBrailleCellColumns: 20,
      };
      const probe: DotPadProbe = { graphicWrites: 0, noteStarts: 0 };
      const oscillatorStart = OscillatorNode.prototype.start;
      OscillatorNode.prototype.start = function (when?: number): void {
        // Ignore the activation cue and navigation tones.
        const warningFrequencies = [180, 180 / 2 ** (1 / 12)];
        if (this.type === 'sine' && warningFrequencies.some(frequency => Math.abs(this.frequency.value - frequency) < 0.01)) {
          probe.noteStarts++;
        }
        oscillatorStart.call(this, when);
      };
      Object.defineProperty(navigator, 'serial', { value: { getPorts: async () => [] } });
      Object.assign(window, {
        dotPadProbe: probe,
        DotPadSDK: {
          DotPadScanner: class {
            public async startUsbScan(): Promise<object> {
              return {};
            }
          },
          DotPadSDK: class {
            public setCallBack(): void {
              // The test sends computer keystrokes, not the display's own keys.
            }

            public async connectUsbDevice(): Promise<typeof device> {
              return device;
            }

            public displayGraphicData(): void {
              probe.graphicWrites++;
            }

            public displayLineData(): void {
              // Text cells are unrelated to the keyboard warning.
            }
          },
        },
      });
    });

    const state = () => page.evaluate(() =>
      (window as typeof window & { dotPadProbe: DotPadProbe }).dotPadProbe);
    await page.goto(sample.path);
    await page.locator(sample.chart).first().click();
    const live = page.locator('article [aria-live] > div').filter({ hasText: /^Invalid key\./ });
    const expectWarning = async (): Promise<void> => {
      const previousMessage = await live.elementHandles();
      const notesBefore = (await state()).noteStarts;
      await page.keyboard.press('a');
      await expect(live).toHaveCount(1);
      for (const previous of previousMessage) {
        await expect.poll(() => previous.evaluate(node => node.isConnected)).toBe(false);
      }
      await expect.poll(async () => (await state()).noteStarts - notesBefore).toBe(2);
    };

    await expectWarning(); // Disconnected.
    await page.keyboard.press('ControlOrMeta+d');
    await expect(page.getByText(/Connected to Virtual DotPad/).first()).toBeAttached();
    await expectWarning(); // Connected, graphic off.

    // Scatter needs a current point before it can draw its tactile geometry.
    await page.keyboard.press('ArrowRight');
    const beforeOn = (await state()).graphicWrites;
    await page.keyboard.press('b');
    await expect.poll(async () => (await state()).graphicWrites).toBeGreaterThan(beforeOn);
    await expectWarning(); // Connected, graphic on.

    const beforeOff = (await state()).graphicWrites;
    await page.keyboard.press('b');
    await expect.poll(async () => (await state()).graphicWrites).toBeGreaterThan(beforeOff);
    await expectWarning(); // Still connected, graphic off again.
  });
}
