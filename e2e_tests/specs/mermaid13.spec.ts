import type { Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

/**
 * E2E coverage for the Mermaid adapter against Mermaid 13, whose parser and
 * drawings are not those of 11 and 12.
 *
 * `mermaid.spec.ts` drives the same examples against the Mermaid they name and
 * asserts what is read; this spec asserts that Mermaid 13 is read at all:
 * one test per example, for its layer types, an announcement and a highlight.
 * The examples' CDN requests are served from the `mermaid-13` alias. Requires
 * a built core and adapter (`node scripts/build.js core locales mermaid`).
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const mermaidDist = path.join(repoRoot, 'node_modules/mermaid-13/dist');

/** What the alias holds: 13, or a later one the weekly check installed. */
const installed = (JSON.parse(fs.readFileSync(path.join(repoRoot, 'node_modules/mermaid-13/package.json'), 'utf8')) as { version: string }).version;

/**
 * Where the examples are served from: an origin every request to which is
 * answered from the repository.
 *
 * Not the `file://` URLs the other specs use. Firefox opens a `file://` page
 * without asking Playwright's route, so the page kept the integrity hash of
 * the Mermaid it names and Firefox refused the Mermaid 13 served in its place.
 */
const ORIGIN = 'http://mermaid13.maidr.test';

const TEXT = '#maidr-text-container';
const FOCUS_TARGET = '[id^="maidr-figure-"] [tabindex="0"]';
const HIGHLIGHT = '[id^="maidr-highlight"]';

/** Every example page: its layer types, and how its first mark is announced. */
const PAGES: Record<string, { types: string[]; first: string }> = {
  flowchart: { types: ['directed_graph'], first: 'Step is Order received' },
  sequence: { types: ['sequence'], first: 'Message is Log in' },
  zenuml: { types: ['sequence'], first: 'Message is book(seat)' },
  class: { types: ['directed_graph'], first: 'Class is Fish' },
  state: { types: ['directed_graph'], first: 'State is start' },
  er: { types: ['directed_graph'], first: 'Entity is CUSTOMER' },
  requirement: { types: ['directed_graph'], first: 'Node is checkout_req' },
  usecase: { types: ['directed_graph'], first: 'Element is Customer' },
  c4: { types: ['directed_graph'], first: 'Element is Customer' },
  block: { types: ['directed_graph'], first: 'Block is Client' },
  architecture: { types: ['directed_graph'], first: 'Element is Gateway' },
  gitgraph: { types: ['directed_graph'], first: 'Scope is main' },
  eventmodeling: { types: ['directed_graph'], first: 'Scope is Stream: External' },
  swimlane: { types: ['directed_graph'], first: 'Scope is Customer' },
  agentflow: { types: ['directed_graph'], first: 'Scope is Review Agent' },
  mindmap: { types: ['tree'], first: 'Topic is Accessible charts' },
  kanban: { types: ['tree'], first: 'Column is To do' },
  treeview: { types: ['tree'], first: 'Entry is /' },
  ishikawa: { types: ['tree'], first: 'Effect is Blurry photo' },
  timeline: { types: ['tree'], first: 'Section is Guidelines' },
  railroad: { types: ['tree'], first: 'Rule is number' },
  cynefin: { types: ['tree', 'directed_graph'], first: 'Domain is Complex' },
  pie: { types: ['pie'], first: 'Section is Dogs' },
  gantt: { types: ['gantt'], first: 'Research (done)' },
  packet: { types: ['gantt'], first: 'Source port' },
  quadrant: { types: ['point'], first: 'Name is Campaign A' },
  xychart: { types: ['bar', 'line'], first: 'Category is jan' },
  radar: { types: ['radar'], first: 'Axis is Math' },
  sankey: { types: ['sankey'], first: 'Node is Gas' },
  treemap: { types: ['treemap'], first: 'Item is Products' },
  journey: { types: ['line'], first: 'Task is Make tea (Me)' },
  venn: { types: ['venn'], first: 'Region is Frontend' },
  wardley: { types: ['point', 'directed_graph'], first: 'Name is Kettle' },
};

test.use({ timezoneId: 'UTC', locale: 'en-US' });

/**
 * Opens an example with Mermaid 13 in place of the Mermaid it names.
 *
 * The page's integrity hash is of the version it names, so it is taken off.
 * ZenUML is built into Mermaid 13, which refuses the plugin the page would
 * register, so the plugin is left out of it.
 *
 * @param page - The page
 * @param name - The example's file name, without `.html`
 */
async function openExample(page: Page, name: string): Promise<void> {
  await page.route('https://cdn.jsdelivr.net/npm/mermaid@*/dist/*', route => route.fulfill({
    body: fs.readFileSync(path.join(mermaidDist, path.basename(new URL(route.request().url()).pathname))),
    contentType: 'text/javascript',
    headers: { 'access-control-allow-origin': '*' },
  }));
  await page.route('https://cdn.jsdelivr.net/npm/@mermaid-js/mermaid-zenuml@*/dist/*', route => route.fulfill({
    body: 'window.__esbuild_esm_mermaid_nm = { "mermaid-zenuml": {} };',
    contentType: 'text/javascript',
    headers: { 'access-control-allow-origin': '*' },
  }));
  await page.route(`${ORIGIN}/dist/*.js`, route => route.fulfill({
    body: fs.readFileSync(path.join(repoRoot, 'dist', path.basename(new URL(route.request().url()).pathname))),
    contentType: 'text/javascript',
  }));
  await page.route(`${ORIGIN}/examples/mermaid/${name}.html`, route => route.fulfill({
    body: fs.readFileSync(path.join(repoRoot, `examples/mermaid/${name}.html`), 'utf8')
      .replace(/\s(?:integrity|crossorigin)="[^"]*"/g, '')
      .replace('mermaid.registerExternalDiagrams([zenuml.default ?? zenuml])', 'Promise.resolve()'),
    contentType: 'text/html',
  }));
  await page.goto(`${ORIGIN}/examples/mermaid/${name}.html`);
  const target = page.locator(FOCUS_TARGET).first();
  await target.waitFor({ state: 'attached', timeout: 15000 });
  await target.focus();
}

test.describe('Mermaid adapter with Mermaid 13', () => {
  for (const [name, { types, first }] of Object.entries(PAGES)) {
    test(`reads the ${name} example as ${types.join(' and ')}`, async ({ page }) => {
      await openExample(page, name);
      const svg = page.locator('svg[maidr]').first();
      await expect(svg).toHaveAttribute('data-mermaid-version', installed);
      const maidr = JSON.parse(await svg.getAttribute('maidr') ?? '{}') as { subplots: { layers: { type: string }[] }[][] };
      expect(maidr.subplots[0][0].layers.map(layer => layer.type)).toEqual(types);

      await page.keyboard.press('ArrowRight');
      await expect(page.locator(TEXT)).toContainText(first);
      // A railroad diagram is read without a highlight in any Mermaid.
      if (name !== 'railroad') {
        await expect(page.locator(HIGHLIGHT).first()).toBeAttached();
      }
    });
  }
});
