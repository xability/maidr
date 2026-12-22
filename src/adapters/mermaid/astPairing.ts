/**
 * Pairing for Mermaid 13, which gives its elements no ids of their own.
 *
 * It names what it draws by the diagram's syntax tree instead: a node is
 * `<g data-ast="n:A">`, and the parsed model's entry for that node carries
 * the same `n:A`. The two come from one source text, so they agree without
 * the counters an earlier Mermaid's element ids end in.
 */

import type { Row } from './read';
import { all, str } from './read';

/** Finds the element drawn for one row of a diagram's database. */
export type AstMatcher = (row: Row | undefined) => Element | null;

/**
 * Indexes a drawing by the syntax tree ids Mermaid 13 gives its elements.
 *
 * A drawing by an earlier Mermaid carries none, so every row is unpaired
 * and a converter falls through to the id, text or order it paired by.
 *
 * @param svg - The rendered diagram
 * @returns A function giving a row's element, or null when it has none
 */
export function astMatcher(svg: Element): AstMatcher {
  const byAst = new Map<string, Element>();
  for (const element of all(svg, '[data-ast]')) {
    const ast = element.getAttribute('data-ast') ?? '';
    // Several elements can carry one id, a ZenUML call and its activation
    // among them; the first is the one drawn for the entry itself.
    // A diagram drawn inside a node has ids of its own, which can be the same.
    if (ast !== '' && !byAst.has(ast) && element.closest('svg') === svg) {
      byAst.set(ast, element);
    }
  }
  return row => byAst.get(str(row?.ast) ?? str(row?.astId) ?? '') ?? null;
}

/**
 * The part of a paired element a layer outlines, when the diagram draws one
 * thing as a group holding more than its mark.
 *
 * @param element - The paired element, if any
 * @param selector - What to look for in it
 * @returns The first match inside it, the element itself when it has none, or null
 */
export function partOf(element: Element | null, selector: string): Element | null {
  return element === null ? null : element.querySelector(selector) ?? element;
}
