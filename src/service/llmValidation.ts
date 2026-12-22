import type { Llm } from '@type/llm';
import type { ChatGptPlanError } from '@util/chatGptPlan';
import { ANTHROPIC_API_VERSION } from '@type/llm';
import { describeChatGptError } from '@util/chatGptPlan';
import { t } from '@util/i18n';
import { isValidOllamaBaseUrl, normalizeOllamaBaseUrl, parseChatGptAddress } from '@util/llm';
import modelFilters from './modelFilters.json';

// Local servers have no infrastructure-level timeouts, so cap the probe to
// keep the settings UI from spinning indefinitely on a hung Ollama instance.
const OLLAMA_PROBE_TIMEOUT_MS = 5000;

// Cloud model-list endpoints are normally fast; the cap just keeps the
// settings UI responsive on degraded networks.
const CLOUD_PROBE_TIMEOUT_MS = 10000;

const OPENAI_MODELS_URL = 'https://api.openai.com/v1/models';
const ANTHROPIC_MODELS_URL = 'https://api.anthropic.com/v1/models';
const GEMINI_MODELS_URL = 'https://generativelanguage.googleapis.com/v1beta/models';

// The OpenAI models endpoint lists every model the key can access, including
// audio, image, and embedding models that cannot serve the chat flow. The
// filters live in modelFilters.json so the daily catalog update
// (scripts/update-model-catalog.mjs) applies the exact same rules.
const OPENAI_CHAT_MODEL_PATTERN = new RegExp(modelFilters.openai.chatModelPattern);
const OPENAI_NON_CHAT_SUBSTRINGS: readonly string[] = modelFilters.openai.nonChatSubstrings;
const GEMINI_EXCLUDED_SUBSTRINGS: readonly string[] = modelFilters.gemini.excludedSubstrings;

/**
 * Represents the result of an API key validation attempt.
 */
interface ValidationResponse {
  /** Indicates whether the API key is valid */
  isValid: boolean;
  /** Optional error message if validation failed */
  error?: string;
}

/**
 * Result of probing an LLM provider: credential validity plus the models the
 * credential can access, so a single request answers both questions.
 */
export interface ProviderProbeResult {
  /** Indicates whether the credential (or local server) is usable */
  isValid: boolean;
  /** Chat-capable models available to this credential (empty on failure) */
  models: string[];
  /** Optional error message if the probe failed */
  error?: string;
}

/**
 * Result of probing a local Ollama server: reachability plus the installed
 * models, so a single request can answer both questions.
 */
export interface OllamaProbeResult {
  /** Indicates whether the Ollama server responded successfully */
  reachable: boolean;
  /** Names of the models installed on the server (empty when unreachable) */
  models: string[];
}

/**
 * Response structure of the Ollama tags endpoint listing installed models.
 */
interface OllamaTagsResponse {
  models?: {
    name: string;
  }[];
}

/**
 * Response structure of the OpenAI and Anthropic models endpoints.
 */
interface ModelListResponse {
  data?: {
    id: string;
    /** Unix timestamp of model creation (OpenAI only) */
    created?: number;
  }[];
}

/**
 * Response structure of the Gemini models endpoint.
 */
interface GeminiModelListResponse {
  models?: {
    name: string;
    supportedGenerationMethods?: string[];
  }[];
}

/**
 * Service for validating credentials and discovering available models across
 * LLM providers.
 */
export class LlmValidationService {
  /**
   * Validates an API key for the specified LLM provider. For Ollama the
   * credential is the local server base URL, so reachability is checked
   * instead of key validity.
   * @param modelKey - The LLM provider identifier
   * @param apiKey - The API key (or Ollama server base URL) to validate
   * @returns Promise resolving to validation result with status and optional error message
   */
  public static async validateApiKey(modelKey: Llm, apiKey: string): Promise<ValidationResponse> {
    const { isValid, error } = await this.probeProvider(modelKey, apiKey);
    return { isValid, error };
  }

  /**
   * Probes an LLM provider with the given credential, answering both
   * credential validity and the list of available models with a single
   * request. This is what keeps model dropdowns current: the lists come from
   * the provider at use time instead of only from the curated catalog.
   * @param modelKey - The LLM provider identifier
   * @param apiKey - The API key (or Ollama server base URL)
   * @returns Promise resolving to the probe result
   */
  public static async probeProvider(modelKey: Llm, apiKey: string): Promise<ProviderProbeResult> {
    try {
      switch (modelKey) {
        case 'OPENAI':
          return await this.probeOpenAi(apiKey);
        case 'ANTHROPIC_CLAUDE':
          return await this.probeAnthropic(apiKey);
        case 'GOOGLE_GEMINI':
          return await this.probeGemini(apiKey);
        case 'OLLAMA': {
          const { reachable, models } = await this.probeOllamaServer(apiKey);
          return {
            isValid: reachable,
            models,
            error: reachable
              ? undefined
              : t('llm.errorOllamaUnreachable'),
          };
        }
        case 'CHATGPT':
          return await this.probeChatGpt(apiKey);
        default:
          return { isValid: false, models: [], error: t('llm.errorInvalidModelKey') };
      }
    } catch (error) {
      return {
        isValid: false,
        models: [],
        error: error instanceof Error ? error.message : t('llm.errorUnknown'),
      };
    }
  }

  /**
   * Describes a thrown probe failure. Network problems and timeouts are not
   * credential problems, so they get a distinct message instead of the
   * misleading "Invalid API key".
   * @param error - The error thrown by fetch
   * @returns A human-readable failure description
   */
  private static describeProbeFailure(error: unknown): string {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      return t('llm.errorProviderTimeout');
    }
    return t('llm.errorProviderUnreachable');
  }

  /**
   * Describes a non-2xx model-list response. Only 401 and 403 say anything
   * about the credential: a rate limit or an outage is the provider's
   * problem, and reporting it as an invalid key sends the user to replace a
   * key that works while the model dropdown stays disabled.
   * @param status - The HTTP status the provider responded with
   * @returns The probe result for that status
   */
  private static describeProbeStatus(status: number): ProviderProbeResult {
    if (status === 401 || status === 403) {
      return { isValid: false, models: [], error: t('llm.errorInvalidApiKey') };
    }
    return {
      isValid: false,
      models: [],
      error: t('llm.errorProviderStatus', { status }),
    };
  }

  /**
   * Probes the OpenAI models endpoint, validating the key and collecting the
   * chat-capable models it can access.
   * @param apiKey - The OpenAI API key
   * @returns Promise resolving to the probe result
   */
  private static async probeOpenAi(apiKey: string): Promise<ProviderProbeResult> {
    try {
      const response = await fetch(OPENAI_MODELS_URL, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(CLOUD_PROBE_TIMEOUT_MS),
      });
      if (!response.ok) {
        return this.describeProbeStatus(response.status);
      }

      const data = await response.json() as ModelListResponse;
      const models = (data.data ?? [])
        .filter(model =>
          OPENAI_CHAT_MODEL_PATTERN.test(model.id)
          && !OPENAI_NON_CHAT_SUBSTRINGS.some(substring => model.id.includes(substring)),
        )
        // Newest first via the created timestamp — unlike name ordering,
        // this keeps non-gpt families (o-series) properly ranked too.
        .sort((a, b) => (b.created ?? 0) - (a.created ?? 0))
        .map(model => model.id);
      return { isValid: true, models };
    } catch (error) {
      return { isValid: false, models: [], error: this.describeProbeFailure(error) };
    }
  }

  /**
   * Probes the Anthropic models endpoint, validating the key and collecting
   * the available Claude models. The endpoint already returns chat models
   * only, newest first.
   * @param apiKey - The Anthropic API key
   * @returns Promise resolving to the probe result
   */
  private static async probeAnthropic(apiKey: string): Promise<ProviderProbeResult> {
    try {
      // limit=100 covers the full Claude lineup today; the endpoint paginates,
      // so revisit if Anthropic ever serves more than 100 models.
      const response = await fetch(`${ANTHROPIC_MODELS_URL}?limit=100`, {
        method: 'GET',
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': ANTHROPIC_API_VERSION,
          // Required for direct browser calls; the key is the user's own,
          // entered client-side, so direct access is the intended model.
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        signal: AbortSignal.timeout(CLOUD_PROBE_TIMEOUT_MS),
      });
      if (!response.ok) {
        return this.describeProbeStatus(response.status);
      }

      const data = await response.json() as ModelListResponse;
      return { isValid: true, models: (data.data ?? []).map(model => model.id) };
    } catch (error) {
      return { isValid: false, models: [], error: this.describeProbeFailure(error) };
    }
  }

  /**
   * Probes the Gemini models endpoint, validating the key and collecting the
   * models that support text generation.
   * @param apiKey - The Google Gemini API key
   * @returns Promise resolving to the probe result
   */
  private static async probeGemini(apiKey: string): Promise<ProviderProbeResult> {
    try {
      const response = await fetch(`${GEMINI_MODELS_URL}?key=${apiKey}&pageSize=200`, {
        method: 'GET',
        signal: AbortSignal.timeout(CLOUD_PROBE_TIMEOUT_MS),
      });
      if (!response.ok) {
        return this.describeProbeStatus(response.status);
      }

      const data = await response.json() as GeminiModelListResponse;
      const models = (data.models ?? [])
        .filter(model =>
          model.supportedGenerationMethods?.includes('generateContent')
          && !GEMINI_EXCLUDED_SUBSTRINGS.some(substring => model.name.includes(substring)),
        )
        .map(model => model.name.replace(/^models\//, ''))
        .sort()
        .reverse();
      return { isValid: true, models };
    } catch (error) {
      return { isValid: false, models: [], error: this.describeProbeFailure(error) };
    }
  }

  /**
   * Probes the ChatGPT plan through `npx maidr chatgpt` on the reader's
   * computer, collecting the models their plan offers.
   * @param address - The connection address the command printed
   * @returns Promise resolving to the probe result
   */
  private static async probeChatGpt(address: string): Promise<ProviderProbeResult> {
    const fail = (error: string): ProviderProbeResult => ({ isValid: false, models: [], error });
    const url = parseChatGptAddress(address);
    if (!url) {
      return fail(t('llm.errorChatGptAddress'));
    }
    try {
      const response = await fetch(`${url}/models`, {
        method: 'GET',
        signal: AbortSignal.timeout(CLOUD_PROBE_TIMEOUT_MS),
      });
      if (!response.ok) {
        return fail(t('llm.errorChatGptAddress'));
      }
      const data = await response.json() as { models?: string[]; error?: ChatGptPlanError };
      if (data.error) {
        return fail(describeChatGptError(data.error));
      }
      return { isValid: true, models: data.models ?? [] };
    } catch {
      return fail(t('llm.errorChatGptUnreachable'));
    }
  }

  /**
   * Probes a local Ollama server, answering both reachability and the list of
   * installed models with a single request so callers that need both (e.g.
   * the settings dialog) avoid duplicate round-trips.
   * @param baseUrl - The Ollama server base URL
   * @returns Promise resolving to the probe result
   */
  public static async probeOllamaServer(baseUrl: string): Promise<OllamaProbeResult> {
    // Note: blank input normalizes to the localhost default and therefore
    // passes this check; truly empty fields are guarded upstream before the
    // probe is ever invoked.
    if (!isValidOllamaBaseUrl(baseUrl)) {
      return { reachable: false, models: [] };
    }
    const url = normalizeOllamaBaseUrl(baseUrl);
    try {
      const response = await fetch(`${url}/api/tags`, {
        method: 'GET',
        signal: AbortSignal.timeout(OLLAMA_PROBE_TIMEOUT_MS),
      });
      if (!response.ok) {
        return { reachable: false, models: [] };
      }

      const data = await response.json() as OllamaTagsResponse;
      return { reachable: true, models: (data.models ?? []).map(model => model.name) };
    } catch {
      return { reachable: false, models: [] };
    }
  }
}
