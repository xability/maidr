/**
 * Following a Vega view after it was bound, so a chart whose drawn data
 * changes is read again.
 *
 * A Vega view redraws itself whenever its dataflow runs: after
 * `view.insert`/`view.change` and `runAsync`, after a selection or a bound
 * parameter filters a layer, and after every pointer move a hover selection
 * listens to. Only some of those change what is drawn from the data. A hover
 * that recolours a bar draws the same rows; a click that shows a lollipop
 * draws rows the chart did not have before.
 *
 * So the view's datasets are watched with `addDataListener`, which Vega calls
 * during a run in which a dataset's rows changed, and once the runs have
 * stopped for a moment the rows the scenegraph draws are compared with the
 * ones last read. Only when they differ is the chart read again. A hover
 * selection still changes its store dataset on every move; the comparison is
 * what keeps that from reading the chart.
 */

import type { VegaView } from './types';

/** How long the view's runs must have stopped before it is checked, in ms. */
export const REDRAW_QUIET_MS = 100;

/**
 * How long a stream of runs may put the check off, in ms. A view updated
 * more often than {@link REDRAW_QUIET_MS} is still checked this often.
 */
export const REDRAW_MAX_WAIT_MS = 1000;

/** A node of Vega's scenegraph: a mark, or an item of one. */
interface SceneNode {
  marktype?: unknown;
  name?: unknown;
  role?: unknown;
  datum?: unknown;
  items?: unknown;
}

/**
 * Folds text into a pair of 32-bit hashes (FNV-1a and djb2), so the rows of a
 * large chart are compared without keeping a copy of them.
 */
class DrawnHash {
  private fnv = 0x811C9DC5;
  private djb = 5381;

  /**
   * Adds a piece of text.
   *
   * @param text - The text
   */
  public add(text: string): void {
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      this.fnv = Math.imul(this.fnv ^ code, 0x01000193);
      this.djb = (Math.imul(this.djb, 33) + code) | 0;
    }
    // A separator, so "ab"+"c" and "a"+"bc" differ.
    this.fnv = Math.imul(this.fnv ^ 0x1F, 0x01000193);
    this.djb = (Math.imul(this.djb, 33) + 0x1F) | 0;
  }

  /**
   * The hash so far.
   *
   * @returns Both hashes, as one string
   */
  public value(): string {
    return `${(this.fnv >>> 0).toString(16)}.${(this.djb >>> 0).toString(16)}`;
  }
}

/**
 * The plain values of a row, as text: its numbers, strings, booleans and
 * dates. Nested objects (a feature's geometry, a parent row) are left out.
 *
 * @param datum - The row an item is drawn from
 * @returns The row's values, as text
 */
function datumText(datum: unknown): string {
  if (datum === null || typeof datum !== 'object') {
    return String(datum);
  }
  const parts: string[] = [];
  for (const key of Object.keys(datum)) {
    const value = (datum as Record<string, unknown>)[key];
    if (value instanceof Date) {
      parts.push(`${key}=${value.getTime()}`);
    } else if (value === null || ['string', 'number', 'boolean', 'undefined'].includes(typeof value)) {
      parts.push(`${key}=${String(value)}`);
    }
  }
  return parts.join(',');
}

/**
 * Adds a scenegraph node and everything under it to the hash: for each mark,
 * its type, name, role and number of items, and for each item, the values of
 * the row it is drawn from.
 *
 * @param node - A mark or an item
 * @param hash - The hash to add to
 */
function hashNode(node: SceneNode, hash: DrawnHash): void {
  const items = Array.isArray(node.items) ? (node.items as SceneNode[]) : [];
  if (node.marktype !== undefined) {
    hash.add(`mark:${String(node.marktype)}:${String(node.name ?? '')}:${String(node.role ?? '')}:${items.length}`);
  } else if (node.datum !== undefined) {
    hash.add(datumText(node.datum));
  }
  for (const item of items) {
    if (item && typeof item === 'object') {
      hashNode(item, hash);
    }
  }
}

/**
 * A fingerprint of the rows the view draws: every mark, how many items it
 * has, and the values of the row each item is drawn from. Colours, sizes and
 * positions are not in it, so a hover or a resize leaves it as it was.
 *
 * @param view - The view
 * @returns The fingerprint, or null when the view has no scenegraph to read
 */
export function drawnFingerprint(view: VegaView): string | null {
  let root: unknown;
  try {
    root = view.scenegraph?.()?.root;
  } catch (error) {
    console.warn('[maidr/vegalite] Could not read the drawn chart\'s scenegraph:', error);
    return null;
  }
  if (!root || typeof root !== 'object') {
    return null;
  }
  const hash = new DrawnHash();
  hashNode(root as SceneNode, hash);
  return hash.value();
}

/**
 * The names of the view's top-level datasets.
 *
 * @param view - The view
 * @returns The names, or `[]` when the view cannot list them
 */
function datasetNames(view: VegaView): string[] {
  try {
    const data = view.getState?.({ data: () => true, signals: () => false })?.data;
    return data && typeof data === 'object' ? Object.keys(data) : [];
  } catch (error) {
    console.warn('[maidr/vegalite] Could not list the view\'s datasets, so the chart will not be read again '
      + 'when its data changes:', error);
    return [];
  }
}

/**
 * Calls `onRedraw` each time the view has drawn rows other than the ones it
 * drew when this was called, or at the last call.
 *
 * The check runs once the view's runs have stopped for
 * {@link REDRAW_QUIET_MS}, and at least every {@link REDRAW_MAX_WAIT_MS}
 * while they go on. A view without `addDataListener`, `getState` or
 * `scenegraph` is not followed.
 *
 * @param view - The view, already run once
 * @param onRedraw - Called after a run that changed the drawn rows
 * @returns A function that stops following the view
 */
export function followVegaRedraws(view: VegaView, onRedraw: () => void): () => void {
  if (typeof view.addDataListener !== 'function' || typeof view.removeDataListener !== 'function') {
    return () => {};
  }
  let last = drawnFingerprint(view);
  if (last === null) {
    return () => {};
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  let pendingSince: number | null = null;
  let stopped = false;

  const check = (): void => {
    timer = undefined;
    pendingSince = null;
    if (stopped) {
      return;
    }
    const now = drawnFingerprint(view);
    if (now === null || now === last) {
      return;
    }
    last = now;
    try {
      onRedraw();
    } catch (error) {
      console.error('[maidr/vegalite] Could not read the chart again after it was redrawn:', error);
    }
  };

  // Called by Vega during a run, before the run draws: the check waits until
  // the runs have stopped, so it reads what was drawn.
  const onData = (): void => {
    if (stopped) {
      return;
    }
    const now = Date.now();
    pendingSince ??= now;
    clearTimeout(timer);
    timer = setTimeout(check, Math.max(0, Math.min(REDRAW_QUIET_MS, pendingSince + REDRAW_MAX_WAIT_MS - now)));
  };

  const names = datasetNames(view);
  const listened: string[] = [];
  for (const name of names) {
    try {
      view.addDataListener(name, onData);
      listened.push(name);
    } catch (error) {
      console.warn(`[maidr/vegalite] Could not listen to the dataset "${name}":`, error);
    }
  }

  return () => {
    if (stopped) {
      return;
    }
    stopped = true;
    clearTimeout(timer);
    for (const name of listened) {
      try {
        view.removeDataListener?.(name, onData);
      } catch (error) {
        console.warn(`[maidr/vegalite] Could not stop listening to the dataset "${name}":`, error);
      }
    }
  };
}
