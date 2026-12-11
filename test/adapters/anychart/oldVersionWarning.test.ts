/**
 * What the adapter says when the page loads AnyChart 7.
 *
 * Measured in Chromium on AnyChart 7.14.4 against 8.0.0, 8.13.0 and 9.0.0:
 * AnyChart 7 writes no `ac_layer_*` / `ac_rect_*` / `ac_path_*` ids, so the
 * heat map, pie, candlestick, funnel, radar, waterfall and marimekko stampers
 * find no marks and nothing is outlined, and it names types in camel case
 * (`heatMap`, `tagCloud`, `rangeColumn`), so a range series is not read and a
 * tag cloud is read as a heat map. 8.0.0 matched 8.13.0 and 9.0.0 on every
 * one of those charts. The adapter therefore supports 8.0 onwards, and says so
 * once per page when an older AnyChart is loaded, rather than leaving the
 * reader of the console to work it out from "resolved to no element".
 */

import type * as Converters from '@adapters/anychart/converters';
import type { AnyChartInstance } from '@adapters/anychart/types';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>');
Object.assign(globalThis, {
  document: dom.window.document,
  window: dom.window,
  HTMLElement: dom.window.HTMLElement,
  SVGElement: dom.window.SVGElement,
  Node: dom.window.Node,
  CustomEvent: dom.window.CustomEvent,
  MutationObserver: dom.window.MutationObserver,
});

interface Row { x: string; y: string; heat: number }

const ROWS: Row[] = [
  { x: 'c0', y: 'A', heat: 0 },
  { x: 'c1', y: 'A', heat: 1 },
  { x: 'c0', y: 'B', heat: 10 },
  { x: 'c1', y: 'B', heat: 11 },
];

/** A heat map as AnyChart 7.14.4 reports it: `getType()` is `'heatMap'`. */
function createHeatChart(id: string): AnyChartInstance {
  const container = document.createElement('div');
  container.id = id;
  document.body.appendChild(container);
  let cursor = -1;
  return {
    title: () => 'Heat',
    container: () => container,
    getType: () => 'heatMap',
    data: () => ({
      getIterator: () => ({
        reset: () => {
          cursor = -1;
        },
        advance: () => {
          cursor += 1;
          return cursor < ROWS.length;
        },
        get: (key: string) => (ROWS[cursor] as unknown as Record<string, unknown>)[key],
      }),
    }),
  } as unknown as AnyChartInstance;
}

/**
 * The adapter as a page loads it, so the once-per-page flag starts unset.
 *
 * @returns The converters module, freshly evaluated
 */
async function loadAdapter(): Promise<typeof Converters> {
  let loaded: typeof Converters | undefined;
  await jest.isolateModulesAsync(async () => {
    loaded = await import('@adapters/anychart/converters');
  });
  if (loaded === undefined)
    throw new Error('the adapter did not load');
  return loaded;
}

/** Puts an `anychart` global carrying `VERSION` on the page. */
function loadAnyChart(version: unknown): void {
  (globalThis as { anychart?: unknown }).anychart = { VERSION: version };
}

let warn: jest.SpiedFunction<typeof console.warn>;

/** The warnings that name the version floor. */
function versionWarnings(): string[] {
  return warn.mock.calls
    .map(call => String(call[0]))
    .filter(text => text.includes('the first version this adapter supports'));
}

beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
  delete (globalThis as { anychart?: unknown }).anychart;
  document.body.innerHTML = '';
});

describe('an anychart chart on a page that loads AnyChart 7', () => {
  it('warns once, naming the version and the one to load instead', async () => {
    const { anyChartsToMaidr, anyChartToMaidr } = await loadAdapter();
    loadAnyChart('7.14.4.1448');

    anyChartToMaidr(createHeatChart('heat-a'));
    anyChartToMaidr(createHeatChart('heat-b'));
    anyChartsToMaidr([[createHeatChart('heat-c'), createHeatChart('heat-d')]]);

    expect(versionWarnings()).toEqual([
      '[maidr/anychart] AnyChart 7.14.4.1448 is older than 8.0, the first version '
      + 'this adapter supports. On AnyChart 7 heat maps, pies, candlesticks, '
      + 'funnels, radars, waterfalls and marimekkos are read but not highlighted, '
      + 'range series are not read, and a tag cloud is read as a heat map. Load '
      + 'AnyChart 8.0 or later.',
    ]);
  });

  it('still reads the chart exactly as it does without the warning', async () => {
    const { anyChartToMaidr } = await loadAdapter();
    const unversioned = anyChartToMaidr(createHeatChart('heat-plain'), { id: 'heat' });
    loadAnyChart('7.14.4.1448');
    const versioned = anyChartToMaidr(createHeatChart('heat-plain'), { id: 'heat' });

    expect(versionWarnings()).toHaveLength(1);
    expect(versioned).not.toBeNull();
    expect(JSON.stringify(versioned)).toBe(JSON.stringify(unversioned));
  });
});

describe('an anychart chart on a page that loads AnyChart 8 or later', () => {
  it.each([
    ['8.0.0.1675'],
    ['8.13.0.1938'],
    ['8.14.1.1941'],
    ['9.0.0.2989'],
  ])('says nothing of the version on %s', async (version) => {
    const { anyChartToMaidr } = await loadAdapter();
    loadAnyChart(version);

    anyChartToMaidr(createHeatChart('heat-new'));

    expect(versionWarnings()).toEqual([]);
  });

  it.each([
    ['no anychart global', undefined],
    ['a VERSION that is not a string', 7],
    ['a VERSION with no number in front', 'dev'],
  ])('says nothing with %s', async (_name, version) => {
    const { anyChartToMaidr } = await loadAdapter();
    if (version !== undefined)
      loadAnyChart(version);

    anyChartToMaidr(createHeatChart('heat-unknown'));

    expect(versionWarnings()).toEqual([]);
  });
});
