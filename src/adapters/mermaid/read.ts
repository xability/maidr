/**
 * Guarded reads of Mermaid's diagram databases and rendered SVG.
 *
 * The databases are Mermaid internals: a getter can be missing, renamed, or
 * return a Map where an array was expected. Every read here answers with an
 * empty value instead of throwing, so a diagram whose database has moved on
 * loses detail rather than its whole reading.
 */

import { cssEscape } from '../shared/selectorUtil';

/** A plain object read from a database. */
export type Row = Record<string, unknown>;

/**
 * Calls a database method when it exists.
 *
 * @param db - The database
 * @param name - The method's name
 * @param args - Its arguments
 * @returns What it returned, or undefined when it is not a method or throws
 */
export function call(db: unknown, name: string, ...args: unknown[]): unknown {
  if (db === null || typeof db !== 'object') {
    return undefined;
  }
  const method = (db as Record<string, unknown>)[name];
  if (typeof method !== 'function') {
    return undefined;
  }
  try {
    return (method as (...rest: unknown[]) => unknown).apply(db, args);
  } catch (error) {
    console.warn(`[maidr/mermaid] ${name}() failed; reading the diagram without it.`, error);
    return undefined;
  }
}

/**
 * A collection as a list of rows, whether it came as an array, a Map or a
 * plain keyed object.
 *
 * @param value - What a getter returned
 * @returns Its object entries, in order
 */
export function rows(value: unknown): Row[] {
  let list: unknown[] = [];
  if (Array.isArray(value)) {
    list = value;
  } else if (value instanceof Map) {
    list = [...value.values()];
  } else if (value !== null && typeof value === 'object') {
    list = Object.values(value);
  }
  return list.filter((one): one is Row => one !== null && typeof one === 'object');
}

/**
 * A field as a string, or undefined when it is absent or not text-like.
 *
 * Mermaid wraps some labels in `{ text }` objects (C4), so those are opened.
 *
 * @param value - The field
 * @returns Its text
 */
export function str(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  if (value !== null && typeof value === 'object' && 'text' in value) {
    return str((value as Row).text);
  }
  return undefined;
}

/**
 * A field as a finite number, or undefined.
 *
 * @param value - The field
 * @returns The number
 */
export function num(value: unknown): number | undefined {
  const parsed = typeof value === 'string' ? Number(value) : value;
  return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : undefined;
}

/** The entities a label most often carries, decoded without a DOM. */
const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: '\'',
  nbsp: ' ',
  laquo: '«',
  raquo: '»',
};

/**
 * The text of a label with its markup taken out.
 *
 * Read with the browser's own HTML parser where there is one, which never
 * runs what it parses and gives back only the text a reader would see. A
 * single pass of a tag pattern is not enough without it: `<scr<b>ipt>`
 * leaves `<script>` behind once the inner tag is gone, so the fallback
 * strips until nothing changes and then drops any angle bracket left over.
 *
 * @param text - A label that may carry markup
 * @returns Its text
 */
function withoutMarkup(text: string): string {
  if (typeof DOMParser !== 'undefined') {
    return new DOMParser().parseFromString(text, 'text/html').body.textContent ?? '';
  }
  let current = text;
  let previous: string;
  do {
    previous = current;
    current = current.replace(/<[^<>]*>/g, '');
  } while (current !== previous);
  return current.replace(/[<>]/g, '');
}

/**
 * A label with Mermaid's own entity codes put back.
 *
 * Before it parses a diagram Mermaid rewrites `#quot;` and `#35;` as runs of
 * characters its grammars let through, and turns them back only in the SVG
 * it has drawn. A database read here still holds the runs.
 *
 * @param text - A label from a database
 * @returns The label, its codes written as HTML entities
 */
function withoutPlaceholders(text: string): string {
  return text.replace(/ﬂ°°/g, '&#').replace(/ﬂ°/g, '&').replace(/¶ß/g, ';');
}

/**
 * A label as a reader should hear it: line breaks as spaces, markup
 * stripped, entities decoded, whitespace collapsed.
 *
 * Asterisks, underscores and backslashes are left as they are, because most
 * Mermaid labels are drawn with them: `load__all` is that name, not a name
 * in bold. A label Mermaid does draw as Markdown is read with
 * {@link formatted}.
 *
 * @param value - A label as Mermaid stores it
 * @returns The plain text, or an empty string
 */
export function plain(value: unknown): string {
  const text = str(value);
  if (text === undefined) {
    return '';
  }
  return withoutMarkup(withoutPlaceholders(text).replace(/<br\s*\/?>/gi, ' '))
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&([a-z]+);/gi, (whole, name: string) => ENTITIES[name.toLowerCase()] ?? whole)
    // Mermaid's own entity syntax, `#9829;`, outside an HTML entity.
    .replace(/#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/\s+/g, ' ')
    .trim();
}

/** An icon written into a label, `fa:fa-car`, as Mermaid recognises one. */
const ICON = /\bfa[bklrs]?:fa-([\w-]+)/g;

/**
 * A box's label, where Mermaid draws `fa:fa-car` as an icon and `\n` as a
 * line break.
 *
 * The icon is a picture beside the words, so it is left out; a label that is
 * nothing but icons is read by their names, since that is all the box says.
 *
 * @param value - A label as Mermaid stores it
 * @returns The plain text, or an empty string
 */
export function boxed(value: unknown): string {
  return withoutIcons((str(value) ?? '').replace(/\\n/g, ' '));
}

/**
 * The plain text of a label with its icons left out, or named when there is
 * nothing else to it.
 *
 * @param text - The label
 * @returns Its text
 */
function withoutIcons(text: string): string {
  return plain(text.replace(ICON, ' '))
    || plain(text.replace(ICON, (_, name: string) => name.replace(/-/g, ' ')));
}

/** The punctuation Markdown lets a backslash escape: every ASCII mark. */
const ESCAPES = /\\([\p{P}\p{S}])/gu;

/** Where escaped punctuation is parked while emphasis is looked for. */
const ESCAPED = 0xE000;

/**
 * A label Mermaid draws as Markdown: its emphasis stripped as Markdown reads
 * it, so `**bold**` is `bold` while `load__all` and `2 * 3 * 4` keep their
 * marks, its escapes undone, and its icons left out as {@link boxed} does.
 *
 * Backticks stay, because Mermaid draws them.
 *
 * Mermaid draws as Markdown the labels of state, class, entity-relationship
 * and requirement diagrams, mindmaps, kanban boards and architecture diagrams,
 * and those of a flowchart that says so. A flowchart's others and a block
 * diagram's are read with {@link boxed}, and everything else with
 * {@link plain}.
 *
 * @param value - A label as Mermaid stores it
 * @returns The plain text, or an empty string
 */
export function formatted(value: unknown): string {
  let text = (str(value) ?? '').replace(ESCAPES, (whole, mark: string) =>
    mark < '\x7F' ? String.fromCharCode(ESCAPED + mark.charCodeAt(0)) : whole);
  let previous: string;
  do {
    previous = text;
    text = text
      .replace(/(\*{1,2})([^\s*](?:[^*]*[^\s*])?)\1/g, '$2')
      .replace(/(^|[^\p{L}\p{N}_])(_{1,2})([^\s_](?:.*?[^\s_])??)\2(?![\p{L}\p{N}_])/gu, '$1$3');
  } while (text !== previous);
  return withoutIcons(text.replace(/[\uE021-\uE07E]/g, mark => String.fromCharCode(mark.charCodeAt(0) - ESCAPED)));
}

/**
 * The text an element of the drawing shows, as a reader should hear it.
 *
 * Text already drawn is the label as the reader sees it, so it is only
 * collapsed, never put through {@link plain}: a label drawn as `<b>` is that
 * text, not markup to strip, and an `&amp;` in it was already decoded once.
 *
 * @param element - An element of the drawing, when there is one
 * @returns Its text with whitespace collapsed, or an empty string
 */
export function drawnText(element: Element | null | undefined): string {
  return (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

let refCounter = 0;

/**
 * Leaves out the hidden copies MAIDR inserts beside an element it highlights,
 * and whatever is inside one: a layer that pairs a whole node keeps a copy of
 * the node, marks and all, and only the copy itself is marked as MAIDR's.
 * Mirrors the private `Svg.OWNED_ATTRIBUTE` in `src/util/svg.ts`.
 */
const NOT_OWNED = ':not([data-maidr-owned], [data-maidr-owned] *)';

/**
 * Names an element with a selector that reaches it alone.
 *
 * Mermaid's element ids are not stable across parses -- a node's id carries
 * a counter the next parse moves on -- so the adapter marks each element it
 * pairs with a reading and names it by that mark instead.
 *
 * One element can be paired by more than one layer: a Cynefin domain's label
 * is both a domain and a stop on its transitions. The copy the first layer
 * hides beside it keeps the mark, so the selector leaves MAIDR's copies out,
 * or the second layer would find two elements for the one it declared.
 *
 * @param element - The element to name
 * @returns A selector matching that element and no other
 */
export function refer(element: Element): string {
  let ref = element.getAttribute('data-maidr-ref');
  if (ref === null) {
    refCounter += 1;
    ref = `mm${refCounter}`;
    element.setAttribute('data-maidr-ref', ref);
  }
  return `[data-maidr-ref="${cssEscape(ref)}"]${NOT_OWNED}`;
}

/**
 * The selectors for a layer whose points are paired with these elements,
 * or undefined when any point has no element -- a list that has slipped by
 * one outlines the wrong mark for the rest of the layer, so the highlight is
 * withdrawn instead.
 *
 * @param elements - One element per point, in point order
 * @returns The selectors, or undefined
 */
export function selectorsFor(elements: (Element | null | undefined)[]): string[] | undefined {
  if (elements.length === 0 || elements.some(element => !element)) {
    return undefined;
  }
  return (elements as Element[]).map(refer);
}

/**
 * The candidates sharing one key, in document order, with a cursor past the
 * leading ones already paired.
 */
interface Bucket {
  entries: { element: Element; at: number }[];
  head: number;
}

/**
 * The candidates of one diagram, indexed by the ids they can be found by.
 */
interface IdIndex {
  /** By the element's id as it is. */
  exact: Map<string, Bucket>;
  /** By every stem the element's id matches loosely. */
  loose: Map<string, Bucket>;
}

/** A counter at the end of a dom id. */
const COUNTER = /-\d+$/;

/** A type prefix (`flowchart-`, `classId-`) at the start of a dom id. */
const TYPE_PREFIX = /^[a-z]+-/i;

/** The index of each candidate list, by diagram id prefix, built on first use. */
const indexes = new WeakMap<Element[], Map<string, IdIndex>>();

/**
 * Adds an element to the bucket for a key.
 *
 * @param map - The buckets
 * @param key - The key
 * @param element - The element
 * @param at - Its position in document order
 */
function file(map: Map<string, Bucket>, key: string, element: Element, at: number): void {
  const bucket = map.get(key);
  if (bucket) {
    bucket.entries.push({ element, at });
  } else {
    map.set(key, { entries: [{ element, at }], head: 0 });
  }
}

/**
 * Every stem a loose match of a key would find an id by.
 *
 * A loose match is `[<svg id>-][<letters>-]<stem>[-<digits>]`, so the part
 * after the prefix is read with and without its type prefix, each with and
 * without its counter. The prefix is left out only for a diagram drawn with
 * none, as Mermaid 11, which Quarto bundles, draws every one.
 *
 * @param id - The element's id
 * @param svgId - The diagram's id prefix, or null when its ids carry none
 * @returns The stems, none twice
 */
function stemsOf(id: string, svgId: string | null): Set<string> {
  const stems = new Set<string>();
  if (svgId !== null && !id.startsWith(`${svgId}-`)) {
    return stems;
  }
  const rest = svgId === null ? id : id.slice(svgId.length + 1);
  const prefix = TYPE_PREFIX.exec(rest);
  for (const body of prefix ? [rest, rest.slice(prefix[0].length)] : [rest]) {
    stems.add(body);
    if (COUNTER.test(body)) {
      stems.add(body.replace(COUNTER, ''));
    }
  }
  return stems;
}

/**
 * The index of a diagram's candidates, built once per candidate list.
 *
 * @param candidates - The elements that could be nodes, in document order
 * @param svgId - The diagram's id prefix
 * @returns The index
 */
function indexOf(candidates: Element[], svgId: string): IdIndex {
  let bySvg = indexes.get(candidates);
  if (!bySvg) {
    bySvg = new Map();
    indexes.set(candidates, bySvg);
  }
  const built = bySvg.get(svgId);
  if (built) {
    return built;
  }
  const index: IdIndex = { exact: new Map(), loose: new Map() };
  const prefix = candidates.some(element => element.id.startsWith(`${svgId}-`)) ? svgId : null;
  candidates.forEach((element, at) => {
    file(index.exact, element.id, element, at);
    for (const stem of stemsOf(element.id, prefix)) {
      file(index.loose, stem, element, at);
    }
  });
  bySvg.set(svgId, index);
  return index;
}

/**
 * The first element of a bucket not yet paired.
 *
 * Paired elements are never released, so those at the front are skipped for
 * good.
 *
 * @param bucket - The bucket, if any
 * @param used - Elements already paired
 * @returns The element and its position, or undefined
 */
function firstFree(bucket: Bucket | undefined, used: Set<Element>): { element: Element; at: number } | undefined {
  if (!bucket) {
    return undefined;
  }
  while (bucket.head < bucket.entries.length && used.has(bucket.entries[bucket.head].element)) {
    bucket.head++;
  }
  for (let at = bucket.head; at < bucket.entries.length; at++) {
    if (!used.has(bucket.entries[at].element)) {
      return bucket.entries[at];
    }
  }
  return undefined;
}

/**
 * Finds the element Mermaid drew for a node, by the id it was given.
 *
 * An id is `<svg id>-<dom id>`, or before Mermaid 12 the dom id alone, where
 * the dom id usually ends in a counter
 * (`flowchart-A-0`, `classId-Animal-4`, `state-Still-3`). The counter moves
 * between the parse that drew the diagram and the parse the adapter reads, so
 * an exact match is tried first and then a match on everything but the
 * counter, with an optional type prefix. Each key is tried in turn, and for a
 * key the first free element in document order wins.
 *
 * The candidates are indexed on the first call for a list and the index is
 * reused by later calls with the same list, so the list must not change
 * between them.
 *
 * @param candidates - The elements that could be nodes, in document order
 * @param svgId - The diagram's id prefix
 * @param keys - The node's dom id and id, most specific first
 * @param used - Elements already paired, which are not paired twice
 * @returns The element, or null
 */
export function findById(
  candidates: Element[],
  svgId: string,
  keys: (string | undefined)[],
  used: Set<Element>,
): Element | null {
  const index = indexOf(candidates, svgId);
  const present = keys.filter((key): key is string => typeof key === 'string' && key !== '');
  for (const key of present) {
    const prefixed = firstFree(index.exact.get(`${svgId}-${key}`), used);
    const bare = firstFree(index.exact.get(key), used);
    const exact = prefixed && bare ? (prefixed.at < bare.at ? prefixed : bare) : prefixed ?? bare;
    if (exact) {
      used.add(exact.element);
      return exact.element;
    }
  }
  for (const key of present) {
    const loose = firstFree(index.loose.get(key.replace(COUNTER, '')), used);
    if (loose) {
      used.add(loose.element);
      return loose.element;
    }
  }
  return null;
}

/**
 * The elements matching a selector inside the diagram, in document order,
 * leaving out MAIDR's own copies.
 *
 * A diagram is converted again when the reader changes language, while
 * MAIDR may be showing it: the mark the reader is on then has its highlight
 * beside it, a copy carrying the mark's classes, and counted with the marks
 * it would put every one after it out of step.
 *
 * @param svg - The diagram
 * @param selector - What to match
 * @returns The matches
 */
export function all(svg: Element, selector: string): Element[] {
  return [...svg.querySelectorAll(selector)].filter(element => element.closest('[data-maidr-owned]') === null);
}

/**
 * The first element matching a selector inside the diagram, leaving out
 * MAIDR's own copies (see {@link all}).
 *
 * @param svg - The diagram
 * @param selector - What to match
 * @returns The match, or null
 */
export function first(svg: Element, selector: string): Element | null {
  return all(svg, selector)[0] ?? null;
}
