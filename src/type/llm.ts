import type { Status } from './event';

/**
 * Supported LLM providers for AI chat functionality.
 */
export type Llm
  = | 'OPENAI'
    | 'ANTHROPIC_CLAUDE'
    | 'GOOGLE_GEMINI'
    | 'OLLAMA'
    | 'CHATGPT';

/**
 * Default base URL of a locally running Ollama server.
 */
export const DEFAULT_OLLAMA_BASE_URL = 'http://localhost:11434';

/**
 * Anthropic API protocol version header value (not a model version).
 */
export const ANTHROPIC_API_VERSION = '2023-06-01';

/**
 * A model id, as the provider's API takes it. Any string is accepted: the
 * catalog (modelCatalog.json) is rewritten daily, the model dropdowns also
 * offer each provider's live list, and Ollama models are whatever the user has
 * pulled. Correctness is enforced at runtime (getValidVersion, provider
 * responses), not at compile time.
 */
export type LlmVersion = string;

/**
 * Request payload for LLM API calls including message, instructions, and authentication.
 */
export interface LlmRequest {
  message: string;
  customInstruction: string;
  expertise: 'basic' | 'intermediate' | 'advanced' | 'custom';
  /**
   * Provider credential. For cloud providers this is the API key; for Ollama
   * it is the base URL of the local server (no key is required), and for the
   * ChatGPT plan the address `npx maidr chatgpt` prints.
   */
  apiKey?: string;
  email?: string;
  clientToken?: string;
  /** Model version selected by the user, overriding the provider default. */
  version?: LlmVersion;
  /**
   * The plot as it stood when the question was triggered. Captured once per
   * message and shared by every provider answering it; captured on demand
   * when absent.
   */
  snapshot?: ChatSnapshot;
  /**
   * Earlier questions to this provider and its answers, oldest first. Text
   * only: the plot image and the chart data are sent once, with the current
   * question.
   */
  history?: ChatTurn[];
}

/**
 * One earlier exchange with a provider, kept as text so that a long
 * conversation grows by a few lines per turn and not by an image each time.
 */
export interface ChatTurn {
  /** When the question was asked (ISO), to tell whether the data has changed since. */
  timestamp: string;
  /** Verbose description of the point that was focused when it was asked. */
  positionText: string;
  question: string;
  answer: string;
}

/**
 * What the AI is grounded on for one question, frozen at the moment the user
 * triggers it so a later navigation step cannot change the answer's context.
 */
export interface ChatSnapshot {
  /** The plot, highlight included, as a base64 JPEG data URL ('' on failure). */
  image: Promise<string>;
  /** Verbose description of the focused point, whatever the text mode is. */
  positionText: string;
  /** The MAIDR JSON schema/data the plot was built from. */
  json: string;
}

/**
 * Response from LLM API containing success status and optional data or error.
 */
export interface LlmResponse {
  success: boolean;
  data?: string;
  error?: string;
}

/**
 * A model that was enabled when a message was created, as that message records
 * it: the provider it came from, and the display name and version to show.
 *
 * Held on the message rather than read from settings at render time, so a
 * message keeps saying which model answered it after the setting changes.
 *
 * `version` is `LlmVersion` to agree with `getValidVersion`, which produces it.
 * That is naming, not narrowing: it accepts any string, as the comment on that
 * type explains.
 */
export interface SelectedModel {
  modelKey: Llm;
  name: string;
  version: LlmVersion;
}

/**
 * Chat message in the conversation history with metadata and status.
 */
export interface Message {
  id: string;
  text: string;
  isUser: boolean;
  model?: Llm;
  timestamp: string;
  status: Status;
  modelSelections?: SelectedModel[];
  isWelcomeMessage?: boolean;
  /** Plot image sent to the AI with this question (data URL); user messages only. */
  image?: string;
  /** Verbose description of the focused point sent with this question; user messages only. */
  positionText?: string;
  /**
   * The id of the user message this response answers; responses only. The
   * timestamp cannot pair them: two questions sent in the same millisecond
   * share one.
   */
  questionId?: string;
}

/**
 * Configuration settings for a specific LLM model including API key and version.
 */
export interface LlmModelSettings {
  name: string;
  /** API key for cloud providers; server address for Ollama and the ChatGPT plan. */
  apiKey: string;
  enabled: boolean;
  /** The model the user picked; blank for the provider's default. */
  version: LlmVersion;
}
