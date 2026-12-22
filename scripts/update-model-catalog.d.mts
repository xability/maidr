/**
 * Hand-written declarations for the parts of `update-model-catalog.mjs` the
 * tests import. The script is plain JS so node runs it directly; keep this
 * in sync with the `export`s there.
 */

export interface CatalogEntry {
  default: string;
  options: { id: string; label: string }[];
}

export type CloudProvider = 'OPENAI' | 'ANTHROPIC_CLAUDE' | 'GOOGLE_GEMINI';

export type Catalog = Record<CloudProvider | 'OLLAMA', CatalogEntry>;

export interface CloudSources {
  /** https://models.dev/api.json */
  modelsDev: Record<string, { models: Record<string, object> }>;
  /** LiteLLM's model_prices_and_context_window.json */
  litellm: Record<string, { mode?: string; deprecation_date?: string }>;
  /** The provider's own model ids, where an API key was available. */
  live?: Partial<Record<CloudProvider, string[]>>;
}

export const DEFAULT_LINES: Record<CloudProvider, string>;

/** @throws When the default line has no current model, or too few models are left */
export function selectCloudModels(key: CloudProvider, sources: CloudSources, today: string): CatalogEntry;

/** @throws When the library page cannot be read */
export function selectOllamaModels(html: string, today: string): CatalogEntry;

/** Lists what changed between two catalogs, as Markdown bullets. */
export function describeChanges(before: Catalog, after: Catalog): string[];
