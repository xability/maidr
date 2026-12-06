import type { Page } from '@playwright/test';
import { BindingOutputError } from '../../utils/errors';
import { BasePage } from '../base-page';

/**
 * What the reader has in front of them after one keypress: what was announced,
 * and where the highlight is.
 */
export interface Reading {
  /** The text MAIDR shows for the point being read. */
  readonly text: string;
  /** The last number in that text, or null when it names none. */
  readonly value: number | null;
  /** How many of MAIDR's own highlight elements are visible. */
  readonly outlined: number;
  /** The first visible highlight's box, in page coordinates. */
  readonly box: { x: number; y: number; width: number; height: number } | null;
}

/**
 * What high contrast mode paints behind the chart.
 */
export interface Backdrop {
  /** The page's background, as the body computes it. */
  readonly page: string;
  /** The body's own inline style. */
  readonly pageStyle: string;
  /** The inline style of MAIDR's article around the chart. */
  readonly chartStyle: string;
}

/**
 * Page object for pages another producer wrote.
 *
 * Each fixture under `e2e_tests/fixtures/bindings/` is a binding's real output
 * with its bundled `maidr.js` swapped for this build, so a spec can ask what a
 * reader of that page gets from the code about to be released. Those under
 * `e2e_tests/fixtures/bi-tools/` are the same question asked of the charts
 * Apache Superset and Metabase draw with ECharts.
 */
export class BindingOutputPage extends BasePage {
  /**
   * Creates a new BindingOutputPage instance
   * @param page - The Playwright page object
   * @param directory - The folder under `e2e_tests/fixtures/` the fixtures
   * are in
   * @param svgSelector - The chart. Every binding renders one `<svg>` per
   * figure and MAIDR is attached to it; an ECharts chart is the element
   * ECharts drew into, which MAIDR is bound to.
   */
  constructor(
    page: Page,
    private readonly directory = 'bindings',
    private readonly svgSelector = 'svg',
  ) {
    super(page);
  }

  /**
   * Opens one fixture and waits for its chart.
   * @param fixture - The fixture's file name, without `.html`
   * @throws BindingOutputError if the page does not load
   */
  public async open(fixture: string): Promise<void> {
    try {
      await super.navigateTo(`e2e_tests/fixtures/${this.directory}/${fixture}.html`);
      await super.verifyPlotLoaded(this.svgSelector);
    } catch (error) {
      throw new BindingOutputError(`Failed to open ${fixture}`, { cause: error });
    }
  }

  /**
   * Moves focus onto the chart, as a keyboard user does.
   * @throws BindingOutputError if the chart does not take focus
   */
  public async enter(): Promise<void> {
    try {
      await super.activateMaidr(this.svgSelector, 'binding');
    } catch (error) {
      throw new BindingOutputError('Failed to focus the chart', { cause: error });
    }
  }

  /**
   * Reads what is painted behind the chart.
   * @returns The page's background and the inline styles high contrast writes
   */
  public async readBackdrop(): Promise<Backdrop> {
    return this.page.evaluate(() => ({
      page: getComputedStyle(document.body).backgroundColor,
      pageStyle: document.body.style.cssText,
      chartStyle: document.querySelector<HTMLElement>('article[id^="maidr-article-"]')?.style.cssText ?? '',
    }));
  }

  /**
   * Turns high contrast mode on or off with its key, as a reader does.
   * @returns What is painted behind the chart afterwards
   */
  public async toggleHighContrast(): Promise<Backdrop> {
    await this.pressKey('c', 'toggle high contrast');
    return this.readBackdrop();
  }

  /**
   * Where the chart draws the elements a layer's selectors name, so a spec
   * can tell which of them a highlight sits on.
   * @param layerType - The layer's `type`; the first such layer is read
   * @param keys - The keys of one `BoxSelector` to measure, e.g. `q1`
   * @returns For each box, the page box of the element each key names, or
   *   null where it names none
   */
  public async measureBoxSelectors(
    layerType: string,
    keys: readonly string[],
  ): Promise<Record<string, Reading['box']>[]> {
    return this.page.evaluate(({ layerType, keys }) => {
      const spec = JSON.parse(document.querySelector('[maidr]')?.getAttribute('maidr') ?? '{}');
      const layers: { type: string; selectors: Record<string, string>[] }[]
        = spec.subplots?.flat().flatMap((subplot: { layers: unknown[] }) => subplot.layers) ?? [];
      const layer = layers.find(candidate => candidate.type === layerType);
      return (layer?.selectors ?? []).map(selector => Object.fromEntries(keys.map((key) => {
        const element = selector[key] ? document.querySelector(selector[key]) : null;
        const box = element?.getBoundingClientRect();
        return [key, box ? { x: box.x, y: box.y, width: box.width, height: box.height } : null];
      })));
    }, { layerType, keys });
  }

  /**
   * Presses one key and reads back what it produced.
   * @param key - The key to press
   * @returns The announcement and the highlight after the keypress
   * @throws BindingOutputError if the keypress is not announced
   */
  public async step(key: string): Promise<Reading> {
    try {
      await this.pressKeyAwaitingAnnouncement(key, `step ${key}`);
    } catch (error) {
      throw new BindingOutputError(`Pressing ${key} announced nothing`, { cause: error });
    }
    return this.page.evaluate(() => {
      const text = document.querySelector('#maidr-text-container')?.textContent?.trim() ?? '';
      // A number the default format grouped in thousands (`297,270.99`) is
      // one number, not two.
      const numbers = text.match(/-?\d{1,3}(?:,\d{3})+(?:\.\d+)?|-?\d+(?:\.\d+)?/g);
      const visible = Array.from(document.querySelectorAll('svg [data-maidr-owned]'))
        .filter(element => getComputedStyle(element).visibility !== 'hidden'
          && element.getAttribute('visibility') !== 'hidden');
      const first = visible[0]?.getBoundingClientRect();
      return {
        text,
        value: numbers ? Number(numbers[numbers.length - 1].replace(/,/g, '')) : null,
        outlined: visible.length,
        box: first ? { x: first.x, y: first.y, width: first.width, height: first.height } : null,
      };
    });
  }
}
