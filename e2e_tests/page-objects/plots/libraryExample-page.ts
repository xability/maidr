import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { announcementsSince, installAnnouncementRecorder, waitForAnnouncementAfter } from '../../utils/announcements';
import { BasePage } from '../base-page';

/** A box on the page, as `getBoundingClientRect` gives it. */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** What the reader has after one keypress. */
export interface LibraryReading {
  /** The text MAIDR shows for the point being read, whitespace collapsed. */
  readonly text: string;
  /** How many of MAIDR's highlight elements in this chart are visible. */
  readonly outlined: number;
  /** The first visible highlight's box, or null when nothing is outlined. */
  readonly box: Box | null;
}

/**
 * Page object for the example pages of a charting library whose adapter
 * MAIDR ships: the AnyChart and Highcharts pages under `examples/`, and the
 * Recharts example app.
 *
 * It drives one chart the way a reader does -- focus it, press keys -- and
 * reads back what MAIDR announced, what it outlined and where, the
 * description dialog, the braille display, and the messages the mode keys
 * give. A page may hold more than one chart, so every reading is scoped to
 * the one MAIDR figure the test names.
 */
export class LibraryExamplePage extends BasePage {
  /**
   * Uncaught page errors, console errors, and every console message MAIDR or
   * an adapter wrote (they all start `[maidr` or `[MAIDR`).
   */
  public readonly problems: string[] = [];

  /** Requests the page made that did not complete, such as a CDN script. */
  private readonly failedRequests: string[] = [];

  private figureId = '';

  /**
   * Records problems from the moment the page object exists.
   * @param page - The Playwright page
   */
  constructor(page: Page) {
    super(page);
    page.on('pageerror', error => this.problems.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error' || message.text().toLowerCase().includes('[maidr'))
        this.problems.push(`${message.type()}: ${message.text()}`);
    });
    page.on('requestfailed', request =>
      this.failedRequests.push(`${request.url()} (${request.failure()?.errorText ?? 'failed'})`));
  }

  /** MAIDR's figure for the chart under test. */
  private get figure(): string {
    return `[id="maidr-figure-${this.figureId}"]`;
  }

  /**
   * Opens an example page and waits until MAIDR has taken the chart.
   * @param path - The page, from the repository root
   * @param id - The MAIDR id of the chart to read
   */
  public async open(path: string, id: string): Promise<void> {
    this.figureId = id;
    await this.navigateTo(path);
    await this.waitForChart();
    await this.waitUntilStill();
  }

  /**
   * Opens an example page and returns as soon as MAIDR has taken the chart,
   * while the library may still be animating it in.
   * @param path - The page, from the repository root
   * @param id - The MAIDR id of the chart to read
   */
  public async openWhileDrawing(path: string, id: string): Promise<void> {
    this.figureId = id;
    await this.navigateTo(path);
    await this.waitForChart();
  }

  /**
   * Opens one example of an example app, by its nav button, and waits until
   * MAIDR has taken the chart.
   * @param path - The app's page, from the repository root
   * @param button - The nav button's name
   * @param id - The MAIDR id of the chart to read
   */
  public async openInApp(path: string, button: string, id: string): Promise<void> {
    this.figureId = id;
    await this.navigateTo(path);
    await this.page.getByRole('button', { name: button, exact: true }).click();
    await this.waitForChart();
    await this.waitUntilStill();
  }

  /** Waits until MAIDR has the chart, saying why when it never does. */
  private async waitForChart(): Promise<void> {
    try {
      await this.page.locator(`${this.figure} [tabindex="0"]`).first().waitFor({ state: 'attached', timeout: 15000 });
    } catch (error) {
      // Say why: a library or its data that did not load is not a MAIDR bug.
      throw new Error(
        `MAIDR never took ${this.figureId}. Failed requests: ${JSON.stringify(this.failedRequests)}. `
        + `Problems: ${JSON.stringify(this.problems)}`,
        { cause: error },
      );
    }
  }

  /**
   * Waits until nothing in the chart has changed for most of a second.
   *
   * Highcharts and AnyChart animate a chart in, and MAIDR's outline is a copy
   * of the mark as it stood when the reader got to it: a reader who arrives
   * mid-animation is outlined where the mark was (#1809). A reader Tabbing
   * in does not arrive that fast, so the rows wait, as they would.
   */
  public async waitUntilStill(): Promise<void> {
    await this.page.evaluate((figureSelector) => {
      const scope = window as unknown as { lastChartMutation?: number };
      scope.lastChartMutation = Date.now();
      new MutationObserver(() => {
        scope.lastChartMutation = Date.now();
      }).observe(document.querySelector(figureSelector) as Element, { subtree: true, childList: true, attributes: true });
    }, this.figure);
    await expect.poll(
      () => this.page.evaluate(() =>
        Date.now() - ((window as unknown as { lastChartMutation: number }).lastChartMutation)),
      { timeout: 10000, intervals: [100] },
    ).toBeGreaterThan(800);
  }

  /** Moves the keyboard focus onto the chart, as Tab does. */
  public async enter(): Promise<void> {
    await this.page.locator(`${this.figure} [tabindex="0"]`).first().focus();
    await expect.poll(() => this.isMaidrPlotFocused()).toBe(true);
  }

  /**
   * Presses one key and reads back what it produced.
   * @param key - The key to press
   * @returns The announcement and the highlight after the keypress
   */
  public async step(key: string): Promise<LibraryReading> {
    await this.pressKeyAwaitingAnnouncement(key, `step ${key}`);
    return this.read();
  }

  /**
   * Reads the announcement and the outline as they are now.
   * @returns The reading
   */
  public async read(): Promise<LibraryReading> {
    return this.page.evaluate((figureSelector) => {
      const figure = document.querySelector(figureSelector) as Element;
      const article = figure.closest('article') ?? figure.parentElement ?? document.body;
      const text = article.querySelector('#maidr-text-container')?.textContent ?? '';
      const visible = Array.from(figure.querySelectorAll('svg [data-maidr-owned]'))
        .filter(element => getComputedStyle(element).visibility !== 'hidden'
          && getComputedStyle(element).display !== 'none'
          && element.getAttribute('visibility') !== 'hidden');
      const first = visible[0]?.getBoundingClientRect();
      return {
        text: text.replace(/\s+/g, ' ').trim(),
        outlined: visible.length,
        box: first ? { x: first.x, y: first.y, width: first.width, height: first.height } : null,
      };
    }, this.figure);
  }

  /**
   * The box of one mark the library drew, not one of MAIDR's copies of it.
   * @param selector - A selector for the marks, inside the chart's figure
   * @param index - Which of the marks it matches, counting from 0
   * @returns The mark's box
   */
  public async markBox(selector: string, index: number): Promise<Box> {
    const box = await this.page.evaluate(({ figureSelector, selector, index }) => {
      const figure = document.querySelector(figureSelector) as Element;
      const marks = Array.from(figure.querySelectorAll(selector))
        .filter(element => !element.closest('[data-maidr-owned]'));
      const rect = marks[index]?.getBoundingClientRect();
      return rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null;
    }, { figureSelector: this.figure, selector, index });
    if (!box)
      throw new Error(`No mark ${index} for ${selector}`);
    return box;
  }

  /**
   * Which of the marks the library drew has its centre nearest a point.
   * @param selector - A selector for the marks, inside the chart's figure
   * @param point - The point, in page coordinates
   * @param point.x - Its distance from the left of the page
   * @param point.y - Its distance from the top of the page
   * @returns The nearest mark's index, or -1 when there are none
   */
  public async nearestMark(selector: string, point: { x: number; y: number }): Promise<number> {
    return this.page.evaluate(({ figureSelector, selector, point }) => {
      const figure = document.querySelector(figureSelector) as Element;
      const marks = Array.from(figure.querySelectorAll(selector))
        .filter(element => !element.closest('[data-maidr-owned]'));
      let nearest = -1;
      let distance = Number.POSITIVE_INFINITY;
      marks.forEach((mark, index) => {
        const rect = mark.getBoundingClientRect();
        const away = Math.max(Math.abs(rect.x + rect.width / 2 - point.x), Math.abs(rect.y + rect.height / 2 - point.y));
        if (away < distance) {
          distance = away;
          nearest = index;
        }
      });
      return nearest;
    }, { figureSelector: this.figure, selector, point });
  }

  /**
   * Opens the description dialog with D and reads it.
   * @returns The dialog's text
   */
  public async readDescription(): Promise<string> {
    await this.pressKey('d', 'open the description');
    const dialog = this.page.getByRole('dialog', { name: 'Chart Description', exact: true });
    await expect(dialog).toBeVisible();
    const text = (await dialog.textContent()) ?? '';
    await this.pressKey('Escape', 'close the description');
    await expect(dialog).toBeHidden();
    return text;
  }

  /**
   * Presses a mode key and reads what MAIDR announced for it.
   * @param key - The mode key: B, T, S or R
   * @returns The messages the key announced, in order
   */
  public async switchMode(key: string): Promise<string[]> {
    const mark = await installAnnouncementRecorder(this.page);
    await this.pressKey(key, `switch mode ${key}`);
    await waitForAnnouncementAfter(this.page, mark);
    return (await announcementsSince(this.page, mark)).map(text => text.replace(/\s+/g, ' ').trim());
  }

  /**
   * The braille display's contents.
   * @returns The text in MAIDR's braille field, trimmed
   */
  public async readBraille(): Promise<string> {
    const field = this.page.locator('textarea[id^="maidr-braille-textarea-"]').first();
    return (await field.inputValue()).trim();
  }

  /**
   * Whether the keyboard focus is on MAIDR's chart.
   * @returns True when the reader is in the chart
   */
  public async isInChart(): Promise<boolean> {
    return this.isMaidrPlotFocused();
  }
}
