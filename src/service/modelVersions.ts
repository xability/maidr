import type { Llm, LlmVersion } from '@type/llm';
import modelCatalog from '@type/modelCatalog.json';

/**
 * One provider's models: the default, the options, and their display labels.
 */
export interface ModelConfig {
  /** The default model version to use */
  default: LlmVersion;
  /** Model versions offered when the live provider list is unavailable */
  options: readonly LlmVersion[];
  /** Human-readable labels, by model version */
  labels: Readonly<Record<LlmVersion, string>>;
}

function toModelConfig(
  entry: { default: string; options: { id: string; label: string }[] },
): ModelConfig {
  return {
    default: entry.default,
    options: entry.options.map(option => option.id),
    labels: Object.fromEntries(entry.options.map(option => [option.id, option.label])),
  };
}

/**
 * Model catalog: defaults, suggestions, and display labels per provider.
 *
 * It stays current in two ways:
 * 1. `.github/workflows/update-model-catalog.yml` rewrites modelCatalog.json
 *    every day from what the providers offer, and merges the change once the
 *    checks pass. `npm run update-models` does the same by hand.
 * 2. At runtime, the settings dialog probes each provider's models API with
 *    the user's credentials and offers the live list, so users can always
 *    select models released after the maidr version they are running.
 */
export const MODEL_VERSIONS: Readonly<Record<Llm, ModelConfig>> = {
  OPENAI: toModelConfig(modelCatalog.OPENAI),
  ANTHROPIC_CLAUDE: toModelConfig(modelCatalog.ANTHROPIC_CLAUDE),
  GOOGLE_GEMINI: toModelConfig(modelCatalog.GOOGLE_GEMINI),
  // Suggestions only; the models installed on the local Ollama server
  // (/api/tags) replace these in the UI whenever the server is reachable.
  OLLAMA: toModelConfig(modelCatalog.OLLAMA),
  // The same models, until the plan's own list is known.
  CHATGPT: toModelConfig(modelCatalog.OPENAI),
};

/**
 * Resolves a saved model version for the given provider. Any non-empty saved
 * version is accepted — model dropdowns are populated from each provider's
 * live models API (and the local Ollama server), so valid selections are not
 * limited to the curated catalog above. Only a blank version falls back to
 * the provider default.
 * @param modelKey - The LLM provider identifier
 * @param currentVersion - The saved model version, if any
 * @returns The resolved model version
 */
export function getValidVersion(
  modelKey: Llm,
  currentVersion: string | undefined,
): LlmVersion {
  if (currentVersion?.trim()) {
    return currentVersion;
  }
  return MODEL_VERSIONS[modelKey].default;
}
