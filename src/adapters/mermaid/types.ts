/**
 * The parts of Mermaid the adapter reads, typed structurally so the adapter
 * imports nothing from Mermaid itself.
 *
 * Mermaid is a peer the page already loads. Its diagram databases are
 * internal and vary by diagram type and version, so every read goes through
 * the guards in `read.ts` rather than through these types: a database that
 * has changed shape degrades to fewer details, never to a thrown error.
 */

import type { MaidrLayer } from '@type/grammar';
import type { Locale } from '@util/i18n/locale';
import type { Say } from './words';

/** A parsed Mermaid diagram, as `mermaidAPI.getDiagramFromText` returns it. */
export interface MermaidDiagram {
  /** The diagram type Mermaid detected, such as `flowchart-v2` or `sequence`. */
  type: string;
  /** The diagram's database: what the parser read, by diagram type. */
  db: unknown;
  /** The text the diagram was parsed from. */
  text?: string;
}

/** What `mermaid.render` resolves to. */
export interface MermaidRenderResult {
  svg: string;
  bindFunctions?: (element: Element) => void;
}

/** What Mermaid 13's `prepare` resolves to: a parsed diagram, not yet drawn. */
export interface MermaidPrepared {
  /** The diagram type Mermaid detected, by the name earlier versions gave it. */
  diagramType: string;
  /** The config the diagram is drawn with, its own front matter included. */
  config?: unknown;
  parse: {
    /** What the parser read, by diagram type. */
    model: unknown;
  };
}

/** The one hook the adapter gives Mermaid 13: it sees a diagram laid out and hands it on. */
export interface MermaidExtension {
  id: string;
  postLayout: <Layout extends { diagram: string; layout: unknown }>(laidOut: Layout) => Layout;
}

/**
 * The Mermaid API the adapter calls: the global `mermaid` of the script-tag
 * build, or the default export of the `mermaid` package.
 *
 * Mermaid parses with `mermaidAPI` through version 12 and with `prepare` from
 * version 13, so each is optional here and one of them is needed.
 */
export interface MermaidApi {
  mermaidAPI?: {
    getDiagramFromText: (text: string) => Promise<MermaidDiagram>;
  };
  prepare?: (text: string) => Promise<MermaidPrepared>;
  /** Mermaid 13's own; how a gantt's dates are read (see `prepared.ts`). */
  renderSync?: (text: string) => unknown;
  /** Mermaid 13's own; how a gantt's dates are read (see `prepared.ts`). */
  registerPlugins?: (plugins: readonly MermaidExtension[]) => Promise<void>;
  render: (id: string, text: string, container?: Element) => Promise<MermaidRenderResult>;
}

/** Options for {@link createMaidrFromMermaid} and the binding helpers. */
export interface MermaidAdapterOptions {
  /** Unique ID for the MAIDR figure. Defaults to the SVG element's id. */
  id?: string;
  /** Figure title. Defaults to the diagram's own title, when it has one. */
  title?: string;
  /** Figure subtitle. Defaults to a quadrant chart's quadrant names. */
  subtitle?: string;
  /** Figure caption. Defaults to the diagram's accessible description. */
  caption?: string;
  /**
   * The id the diagram was rendered under, which Mermaid prefixes its
   * element ids with. Defaults to the SVG element's id; set it when the SVG
   * was renamed after rendering, as Quarto does to a labelled diagram.
   */
  idPrefix?: string;
  /**
   * The language of the words the adapter writes itself -- what a node is
   * called, its kind, the names of its attributes, the words for a shape or
   * a relation. What the diagram's author wrote is read as written.
   *
   * Defaults to the language MAIDR speaks to the reader: the one they chose
   * in its settings, or else their browser's. A diagram converted in that
   * language follows it when the reader changes it; one given a language
   * here keeps it.
   */
  language?: Locale;
}

/**
 * What a diagram converter is handed: the parsed database and the rendered
 * SVG, whose elements the layers' selectors name.
 */
export interface DiagramContext {
  /** The diagram's database. Read only through the guards in `read.ts`. */
  db: unknown;
  /**
   * The diagram's text, for the one diagram whose plugin keeps no database
   * (ZenUML).
   */
  text?: string;
  /** The rendered diagram. */
  svg: SVGSVGElement;
  /** The id Mermaid prefixed the diagram's element ids with. */
  svgId: string;
  /** Makes layer ids unique within the figure. */
  layerId: (suffix: string) => string;
  /** Writes the adapter's own words, in the reader's language. */
  say: Say;
}

/**
 * What a diagram converter returns: the figure's layers, and its title and
 * subtitle.
 */
export interface DiagramConversion {
  layers: MaidrLayer[];
  /** The title the diagram declares, when the database carries one. */
  title?: string;
  /** A subtitle the diagram implies, such as a quadrant chart's quadrant names. */
  subtitle?: string;
}

/** Converts one Mermaid diagram type. */
export type DiagramConverter = (context: DiagramContext) => DiagramConversion;
