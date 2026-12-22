/**
 * Converts a rendered Mermaid diagram into MAIDR's schema.
 *
 * Mermaid draws a diagram from text; the adapter parses the same text with
 * Mermaid's own parser, reads the diagram's database, and pairs what it read
 * with the elements Mermaid drew. Which MAIDR layer a diagram becomes depends
 * on what it is read for:
 *
 * - boxes and arrows (flowchart, state, class, ER, requirement, use case,
 *   C4, block, architecture, git graph, event model, swimlane, agent flow)
 *   become a `directed_graph`;
 * - hierarchies (mindmap, kanban, tree view, Ishikawa, timeline, Cynefin,
 *   railroad) become a `tree`;
 * - charts become the chart they are: `pie`, `gantt` (and packet), `point`
 *   (quadrant), `bar` and `line` (XY chart), `radar`, `sankey`, `treemap`,
 *   and a user journey's scores a `line`;
 * - a sequence diagram -- Mermaid's own or ZenUML's -- becomes a `sequence`,
 *   a Venn diagram a `venn`, and a Wardley map a `point` layer of its
 *   components with a `directed_graph` of their dependencies.
 */

import type { Maidr } from '@type/grammar';
import type { Locale } from '@util/i18n/locale';
import type {
  DiagramContext,
  DiagramConversion,
  DiagramConverter,
  MermaidAdapterOptions,
  MermaidApi,
  MermaidDiagram,
} from './types';
import { isLocale } from '@util/i18n/locale';
import { leaveRoomForFocusRing } from '../shared/focusRing';
import { adapterLocale, followReaderLanguage, stopFollowingReaderLanguage } from '../shared/language';
import { withContext } from './context';
import { canPrepare, prepareDiagram } from './prepared';
import { call, plain } from './read';
import { DIAGRAM_CONVERTERS } from './registry';
import { sayIn } from './words';

let figureCounter = 0;

/**
 * The title a diagram declares in its front matter, which Mermaid keeps out
 * of the diagram's database.
 *
 * @param text - The diagram's source
 * @returns The title, or undefined
 */
export function frontMatterTitle(text: string): string | undefined {
  const lines = text.trimStart().split('\n');
  if (lines[0]?.trim() !== '---') {
    return undefined;
  }
  for (const line of lines.slice(1)) {
    const trimmed = line.trim();
    if (trimmed === '---') {
      break;
    }
    if (line.startsWith('title:')) {
      const title = trimmed.slice('title:'.length).trim().replace(/^(['"])(.*)\1$/, '$2');
      return title ? plain(title) : undefined;
    }
  }
  return undefined;
}

/**
 * The Mermaid diagram types this adapter reads, as Mermaid names them.
 *
 * @returns The type names
 */
export function supportedMermaidDiagrams(): string[] {
  return Object.keys(DIAGRAM_CONVERTERS);
}

/**
 * Gives a drawing Mermaid sized to its container a width of its own.
 *
 * With `useMaxWidth`, Mermaid's default, a drawing is `width="100%"` with an
 * inline `max-width` of the width it was laid out at: as wide as its
 * container, up to that. MAIDR's plot is only as wide as what it holds
 * (`width: fit-content`), so the percentage had nothing to resolve against
 * and the browser fell back to 300px, drawing a wide diagram's labels a few
 * pixels tall. `width: <max-width>; max-width: 100%` is the same size in any
 * container that has a width, and gives the plot one to fit.
 *
 * A width set any other way -- absolute, a percentage other than 100%, or
 * inline -- is left as it is.
 *
 * @param svg - The drawing
 */
function fitToFigure(svg: SVGSVGElement): void {
  const maxWidth = svg.style.maxWidth.trim();
  if (svg.getAttribute('width')?.trim() !== '100%' || svg.style.width !== ''
    || maxWidth === '' || maxWidth === 'none' || maxWidth.endsWith('%')) {
    return;
  }
  svg.style.width = maxWidth;
  svg.style.maxWidth = '100%';
}

/**
 * Converts a parsed diagram against its rendered SVG.
 *
 * Separate from {@link createMaidrFromMermaid} so a caller that already holds
 * the parsed diagram -- or a test with a stand-in database -- need not parse
 * again.
 *
 * A drawing Mermaid sized to its container is given the width it was drawn
 * at, so MAIDR's figure draws it at Mermaid's size, and every drawing is
 * padded inside that size so MAIDR's focus ring covers none of it.
 *
 * The adapter's own words are written in `options.language`, or else in the
 * language MAIDR speaks to the reader. A figure made here does not follow a
 * change of language; one made by {@link createMaidrFromMermaid}, which can
 * parse the diagram again, does.
 *
 * @param diagram - The parsed diagram: its type and database
 * @param diagram.type - The diagram type Mermaid detected
 * @param diagram.db - The diagram's database
 * @param diagram.text - The text it was parsed from
 * @param svg - The SVG Mermaid rendered from the same text
 * @param options - Figure options
 * @returns The MAIDR figure
 * @throws Error when the diagram type is not one the adapter reads. A
 *   diagram of a type it reads but with nothing in it becomes a figure with
 *   no layers, which MAIDR announces as empty
 */
export function convertMermaidDiagram(
  diagram: { type: string; db: unknown; text?: string },
  svg: SVGSVGElement,
  options: MermaidAdapterOptions = {},
): Maidr {
  const convert: DiagramConverter | undefined = DIAGRAM_CONVERTERS[diagram.type];
  if (convert === undefined) {
    throw new Error(
      `[maidr/mermaid] Mermaid diagram type "${diagram.type}" is not supported. `
      + `Supported: ${supportedMermaidDiagrams().join(', ')}.`,
    );
  }

  figureCounter += 1;
  if (!svg.id) {
    svg.id = `maidr-mermaid-${figureCounter}`;
  }
  const id = options.id ?? svg.id;
  const context: DiagramContext = {
    db: diagram.db,
    ...(diagram.text === undefined ? {} : { text: diagram.text }),
    svg,
    svgId: options.idPrefix ?? svg.id,
    layerId: suffix => `${id}-${suffix}`,
    say: sayIn(adapterLocale(options.language, 'mermaid')),
  };
  // A diagram with nothing in it yet -- a gantt with no tasks, a quadrant
  // chart with no points -- is still a diagram on the page. It becomes a
  // figure whose subplot has no layers, which MAIDR announces as empty, so a
  // reader who reaches it hears that rather than nothing at all.
  const conversion: DiagramConversion = convert(context);

  // Most databases carry the title and accessible description themselves; a
  // timeline's keeps them only in Mermaid's common database, which every
  // diagram shares and a timeline clears before each parse.
  const common = call(diagram.db, 'getCommonDb');
  const declared = (getter: string): string | undefined =>
    plain(call(diagram.db, getter)) || plain(call(common, getter)) || undefined;
  const title = options.title
    ?? conversion.title
    ?? declared('getDiagramTitle')
    ?? (plain(call(diagram.db, 'getTitle')) || undefined);
  const subtitle = options.subtitle ?? conversion.subtitle;
  const caption = options.caption ?? declared('getAccDescription');
  fitToFigure(svg);
  leaveRoomForFocusRing(svg);
  return {
    id,
    ...(title ? { title } : {}),
    ...(subtitle ? { subtitle } : {}),
    ...(caption ? { caption } : {}),
    subplots: [[{ layers: conversion.layers.map(layer => withContext(layer, diagram.type, svg)) }]],
  };
}

/**
 * Creates a MAIDR figure from a Mermaid diagram that has been rendered.
 *
 * Call it after the SVG is in the page: the layers' selectors name the
 * elements Mermaid drew. The text is parsed again with Mermaid's own parser,
 * so pass exactly the text that was rendered.
 *
 * Unless `options.language` names one, the adapter's own words are written
 * in the language MAIDR speaks to the reader, and written again when the
 * reader changes it: the figure is converted again and handed to MAIDR, which
 * reads it from the next time the reader enters the diagram.
 *
 * @param mermaid - The Mermaid API: the global `mermaid`, or the package's default export
 * @param text - The diagram's source text
 * @param svg - The rendered diagram
 * @param options - Figure options
 * @returns The MAIDR figure, ready for the `maidr` attribute
 * @throws Error when the text does not parse or the type is not supported
 *
 * @example
 * ```js
 * const text = 'flowchart LR\n  A[Start] --> B{OK?}\n  B -->|yes| C[Ship]';
 * const { svg } = await mermaid.render('flow', text);
 * container.innerHTML = svg;
 * const svgElement = container.querySelector('svg');
 * const maidr = await maidrMermaid.createMaidrFromMermaid(mermaid, text, svgElement);
 * svgElement.setAttribute('maidr', JSON.stringify(maidr));
 * ```
 */
export async function createMaidrFromMermaid(
  mermaid: MermaidApi,
  text: string,
  svg: SVGSVGElement,
  options: MermaidAdapterOptions = {},
): Promise<Maidr> {
  const language = adapterLocale(options.language, 'mermaid');
  const maidr = await convertIn(mermaid, text, svg, options, language);
  if (isLocale(options.language)) {
    stopFollowingReaderLanguage(svg);
  } else {
    followReaderLanguage(svg, language, maidr, next => convertIn(mermaid, text, svg, options, next));
  }
  return maidr;
}

/**
 * Parses a diagram's text with whichever parser this Mermaid has.
 *
 * @param mermaid - The Mermaid API
 * @param text - The diagram's source text
 * @returns The parsed diagram
 * @throws Error when it has neither, or the text does not parse
 */
function parseDiagram(mermaid: MermaidApi, text: string): Promise<MermaidDiagram> {
  if (typeof mermaid.mermaidAPI?.getDiagramFromText === 'function') {
    return mermaid.mermaidAPI.getDiagramFromText(text);
  }
  if (canPrepare(mermaid)) {
    return prepareDiagram(mermaid, text);
  }
  throw new Error(
    '[maidr/mermaid] This Mermaid has neither mermaidAPI.getDiagramFromText (Mermaid 11 and 12) '
    + 'nor prepare (Mermaid 13), so its diagrams cannot be read.',
  );
}

/**
 * Parses a rendered diagram's text and converts it, writing the adapter's
 * words in a language.
 *
 * @param mermaid - The Mermaid API
 * @param text - The diagram's source text
 * @param svg - The rendered diagram
 * @param options - Figure options
 * @param language - The language of the adapter's words
 * @returns The MAIDR figure
 */
async function convertIn(
  mermaid: MermaidApi,
  text: string,
  svg: SVGSVGElement,
  options: MermaidAdapterOptions,
  language: Locale,
): Promise<Maidr> {
  const diagram = await parseDiagram(mermaid, text);
  // Read before anything else awaits: some diagram databases are shared
  // between parses, and another diagram on the page parsing in between
  // would replace what this one read.
  const title = options.title ?? frontMatterTitle(text);
  return convertMermaidDiagram(
    { type: diagram.type, db: diagram.db, text: diagram.text ?? text },
    svg,
    { ...options, ...(title === undefined ? {} : { title }), language },
  );
}
