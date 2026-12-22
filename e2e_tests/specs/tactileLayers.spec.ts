import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { DotPack } from '../../src/util/tactile/pack';
import { DotRaster } from '../../src/util/tactile/raster';

const CELL_COLUMNS = 30;
const CELL_ROWS = 10;

interface VirtualDotPad {
  frame: string;
  connected: boolean;
}

function verticalSpan(frame: string): number {
  const raster = new DotRaster(CELL_COLUMNS * 2, CELL_ROWS * 4);
  DotPack.readGraphic(raster, frame, CELL_COLUMNS);
  const raisedRows: number[] = [];
  for (let y = 0; y < raster.height; y++) {
    for (let x = 0; x < raster.width; x++) {
      if (raster.get(x, y)) {
        raisedRows.push(y);
        break;
      }
    }
  }
  return raisedRows.length === 0 ? 0 : raisedRows.at(-1)! - raisedRows[0] + 1;
}

/**
 * Stands in for the device picker and the vendor SDK with a display whose
 * pins the test can read.
 *
 * @param page - The page, before it is opened
 */
async function installVirtualDotPad(page: Page): Promise<void> {
  await page.addInitScript(({ columns, rows }) => {
    const screen: VirtualDotPad = { frame: '00'.repeat(columns * rows), connected: false };
    const device = {
      cellType: 'Virtual DotPad',
      numberCellColumns: columns,
      numberCellRows: rows,
      numberBrailleCellColumns: 20,
    };

    // Stand in for the picker and the vendor SDK only. The actual MAIDR
    // bundle handles connection, keybindings, SVG rendering, and all writes.
    Object.defineProperty(navigator, 'serial', { value: { getPorts: async () => [] } });
    Object.assign(window, {
      virtualDotPad: screen,
      DotPadSDK: {
        DotPadScanner: class {
          public async startUsbScan(): Promise<object> {
            return {};
          }

          public async startBleScan(): Promise<object> {
            return {};
          }
        },
        DotPadSDK: class {
          public setCallBack(): void {
            // No unsolicited messages or hardware keys in this test.
          }

          public async connectUsbDevice(): Promise<typeof device> {
            screen.connected = true;
            return device;
          }

          public async connectBleDevice(): Promise<typeof device> {
            return this.connectUsbDevice();
          }

          public displayGraphicData(hex: string): void {
            screen.frame = hex;
          }

          public displayLineData(line: number, col: number, hex: string, mode: string): void {
            if (mode === 'GraphicMode') {
              const offset = ((line - 1) * columns + col) * 2;
              screen.frame = screen.frame.slice(0, offset) + hex + screen.frame.slice(offset + hex.length);
            }
          }
        },
      },
    });
  }, { columns: CELL_COLUMNS, rows: CELL_ROWS });
}

/**
 * What the virtual display shows.
 *
 * @param page - The page
 * @returns Its frame and whether MAIDR has connected to it
 */
function virtualDotPad(page: Page): Promise<VirtualDotPad> {
  return page.evaluate(() => (window as typeof window & { virtualDotPad: VirtualDotPad }).virtualDotPad);
}

/**
 * How many separate shapes a finger meets on the display: groups of raised
 * pins touching one another, corners included.
 *
 * @param frame - The display's cells, two hex digits each
 * @returns The number of groups
 */
function separateShapes(frame: string): number {
  const raster = new DotRaster(CELL_COLUMNS * 2, CELL_ROWS * 4);
  DotPack.readGraphic(raster, frame, CELL_COLUMNS);
  const raised = new Set<string>();
  for (let y = 0; y < raster.height; y++) {
    for (let x = 0; x < raster.width; x++) {
      if (raster.get(x, y)) {
        raised.add(`${x},${y}`);
      }
    }
  }
  let groups = 0;
  while (raised.size > 0) {
    groups++;
    const open = [[...raised][0]];
    raised.delete(open[0]);
    while (open.length > 0) {
      const [x, y] = (open.pop() as string).split(',').map(Number);
      for (const dx of [-1, 0, 1]) {
        for (const dy of [-1, 0, 1]) {
          const next = `${x + dx},${y + dy}`;
          if (raised.delete(next)) {
            open.push(next);
          }
        }
      }
    }
  }
  return groups;
}

test('sends distinct candle, full-height volume and moving-average graphics to a virtual DotPad', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Uses the Chromium Web Serial connection path.');

  await installVirtualDotPad(page);

  const deviceState = () => virtualDotPad(page);
  const frame = async () => (await deviceState()).frame;

  await page.goto('examples/candlestick_multilayer.html');
  await page.getByRole('img', { name: /Stock Price with Volume/ }).click();
  await page.keyboard.press('ControlOrMeta+d');
  await expect.poll(async () => (await deviceState()).connected).toBe(true);
  await expect(page.getByText(/Connected to Virtual DotPad/).first()).toBeAttached();

  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('b');
  await expect.poll(async () => verticalSpan(await frame())).toBeGreaterThan(0);
  const candles = await frame();

  await page.keyboard.press('PageUp');
  await expect.poll(frame).not.toBe(candles);
  const volume = await frame();
  // On the affected build the bars only occupied the bottom of the pin field.
  expect(verticalSpan(volume)).toBeGreaterThan(CELL_ROWS * 2);

  await page.keyboard.press('PageUp');
  await expect.poll(frame).not.toBe(volume);
  const movingAverages = await frame();
  expect(movingAverages).not.toBe(candles);
  expect(verticalSpan(movingAverages)).toBeGreaterThan(0);

  await page.keyboard.press('PageDown');
  await expect.poll(frame).not.toBe(movingAverages);
  const returnedVolume = await frame();
  // Moving through a line can carry a different date back to Volume. The
  // filled bar may move, but it must still be a full-height volume graphic.
  expect(verticalSpan(returnedVolume)).toBeGreaterThan(CELL_ROWS * 2);
  await expect(page.getByText(/Layer 2 of 3: Volume/).first()).toBeAttached();

  await page.keyboard.press('PageDown');
  await expect.poll(frame).not.toBe(returnedVolume);
  expect(verticalSpan(await frame())).toBeGreaterThan(0);
  await expect(page.getByText(/Layer 1 of 3: candlestick plot/i).first()).toBeAttached();
});

test('joins a diagram\'s boxes with its arrows on a virtual DotPad', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Uses the Chromium Web Serial connection path.');

  await installVirtualDotPad(page);
  await page.route('https://cdn.jsdelivr.net/npm/mermaid@*/dist/mermaid.min.js', route => route.fulfill({
    path: 'node_modules/mermaid/dist/mermaid.min.js',
    contentType: 'text/javascript',
    headers: { 'access-control-allow-origin': '*' },
  }));
  await page.goto('examples/mermaid/usecase.html');
  await page.locator('[id^="maidr-figure-"] [tabindex="0"]').first().focus();
  await page.keyboard.press('ControlOrMeta+d');
  await expect.poll(async () => (await virtualDotPad(page)).connected).toBe(true);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('b');

  // Two actors and three use cases: one actor leads to two of them and the
  // other to one, so five boxes arrive as two shapes. Without the arrows each
  // box is on its own.
  await expect.poll(async () => separateShapes((await virtualDotPad(page)).frame)).toBe(2);
});
