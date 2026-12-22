import type { Llm } from '@type/llm';
import { DEFAULT_OLLAMA_BASE_URL } from '@type/llm';
import { t } from '@util/i18n';

/**
 * Normalizes an Ollama server base URL by trimming whitespace and trailing
 * slashes, falling back to the default local server when blank.
 * @param baseUrl - The user-provided server base URL
 * @returns The normalized base URL
 */
export function normalizeOllamaBaseUrl(baseUrl?: string): string {
  const trimmed = (baseUrl ?? '').trim().replace(/\/+$/, '');
  return trimmed || DEFAULT_OLLAMA_BASE_URL;
}

/**
 * Checks that an Ollama base URL uses a plain web scheme. Only http(s) makes
 * sense for an Ollama server, and rejecting anything else avoids handing
 * arbitrary protocols (file:, etc.) to fetch in both the probe and chat paths.
 * @param baseUrl - The user-provided server base URL
 * @returns True when the normalized URL starts with http:// or https://
 */
export function isValidOllamaBaseUrl(baseUrl?: string): boolean {
  return /^https?:\/\//i.test(normalizeOllamaBaseUrl(baseUrl));
}

/**
 * Reads the address `npx maidr chatgpt` prints. Only this computer's own
 * addresses pass: the chart's data and the key in the address are sent there,
 * so a mistyped or planted one must not reach another machine.
 * @param address - What the reader pasted
 * @returns The address without a trailing slash, or null when it is not one
 */
export function parseChatGptAddress(address?: string): string | null {
  const trimmed = (address ?? '').trim().replace(/\/+$/, '');
  return /^http:\/\/(?:127\.0\.0\.1|localhost):\d{1,5}\/[\w-]{20,}$/.test(trimmed) ? trimmed : null;
}

/**
 * Builds the selectable model options for a version dropdown: the live list
 * probed from the provider (or local Ollama server) when known, otherwise the
 * curated catalog suggestions, always keeping the saved model selectable even
 * when it is missing from the list (e.g. retired by the provider or removed
 * locally) so the dropdown never loses its current value.
 * @param curatedOptions - The static suggestion list from the model catalog
 * @param availableModels - Models probed from the provider (may be empty)
 * @param savedVersion - The currently saved model name, if any
 * @returns The options to render in the dropdown
 */
export function resolveVersionOptions(
  curatedOptions: readonly string[],
  availableModels: readonly string[],
  savedVersion?: string,
): string[] {
  const options = availableModels.length > 0 ? [...availableModels] : [...curatedOptions];
  if (savedVersion?.trim() && !options.includes(savedVersion)) {
    options.push(savedVersion);
  }
  return options;
}

/**
 * Converts an LLM provider key to a human-readable display name.
 * @param modelKey - The LLM provider identifier
 * @returns The display name for the provider
 */
export function getModelDisplayName(modelKey?: Llm | string): string {
  switch (modelKey) {
    case 'OPENAI':
      return 'OpenAI';
    case 'ANTHROPIC_CLAUDE':
      return 'Anthropic Claude';
    case 'GOOGLE_GEMINI':
      return 'Google Gemini';
    case 'OLLAMA':
      return 'Ollama';
    case 'CHATGPT':
      return 'ChatGPT plan';
    default:
      return t('llm.fallbackModelName');
  }
}
