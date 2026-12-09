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

test('draws Gantt before the first arrow and keeps the blank Launch lane', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Uses the Chromium Web Serial connection path.');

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

  const deviceState = () => page.evaluate(() =>
    (window as typeof window & { virtualDotPad: VirtualDotPad }).virtualDotPad);
  const frame = async () => (await deviceState()).frame;

  await page.goto('examples/gantt.html');
  await page.locator('#gantt-project-schedule').click();
  await page.keyboard.press('ControlOrMeta+d');
  await expect.poll(async () => (await deviceState()).connected).toBe(true);
  await expect(page.getByText(/Connected to Virtual DotPad/).first()).toBeAttached();

  await page.keyboard.press('b');
  await expect.poll(async () => verticalSpan(await frame())).toBeGreaterThan(0);
  const outline = await frame();
  const raster = new DotRaster(CELL_COLUMNS * 2, CELL_ROWS * 4);
  DotPack.readGraphic(raster, outline, CELL_COLUMNS);
  expect(verticalSpan(outline)).toBeLessThan(32);
  const bottomPins = Array.from({ length: 8 }, (_, row) =>
    Array.from({ length: raster.width }, (_, x) => raster.get(x, row + 32)));
  expect(bottomPins.flat()).not.toContain(true);

  await page.keyboard.press('ArrowRight');
  await expect.poll(frame).not.toBe(outline);
  const first = await frame();
  await page.keyboard.press('ArrowRight');
  await expect.poll(frame).not.toBe(first);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(frame).toBe(first);
  await page.keyboard.press('ArrowDown');
  await expect(page.getByText(/Phase is Build/).first()).toBeAttached();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByText(/Phase is Review/).first()).toBeAttached();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByText(/Phase is Launch/).first()).toBeAttached();
  await expect.poll(frame).toBe(outline);
  await page.keyboard.press('ArrowUp');
  await expect(page.getByText(/Phase is Review/).first()).toBeAttached();
  await expect.poll(frame).not.toBe(outline);
});
