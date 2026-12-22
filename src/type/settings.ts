import type { LanguageSetting } from '@util/i18n';
import type { Llm, LlmVersion } from './llm';
import { DEFAULT_OLLAMA_BASE_URL } from './llm';

/**
 * Default number of characters rendered per braille row when no user setting
 * is configured. 32 matches the most common physical braille display width.
 */
export const DEFAULT_BRAILLE_SIZE = 32;

/**
 * Default number of physical braille rows. 1 means single-line mode, where
 * the braille output is a flat string without row reversal or space-padding.
 */
export const DEFAULT_BRAILLE_LINES = 1;

/**
 * Upper bound on the configured number of braille rows. Acts as a sanity cap
 * so that pathological settings cannot produce extremely large braille
 * strings at render time.
 */
export const MAX_BRAILLE_LINES = 20;

// 160 = 2x the largest known single-line display (80 cells) — generous
// headroom for unrecognized hardware while still rejecting obviously bogus
// manual input.
export const MAX_BRAILLE_SIZE = 160;

/** How the third coordinate of a scatter point sounds. */
export type ScatterDepthMode = 'spatial' | 'echo' | 'off';
const DEFAULT_SCATTER_DEPTH_MODE: ScatterDepthMode = 'spatial';

/**
 * Keep the selected radio button and the sound in sync on older saved settings.
 * @param value - A stored preference or a radio button value
 * @returns The selected cue, falling back to the default for an unknown value
 */
export function normalizeScatterDepthMode(value: unknown): ScatterDepthMode {
  return value === 'spatial' || value === 'echo' || value === 'off'
    ? value
    : DEFAULT_SCATTER_DEPTH_MODE;
}

/**
 * Upper bound on `general.echoCount`.
 *
 * The Settings field is free-typed and its value persists, so both the dialog
 * and the audio service clamp against this — a stray digit would otherwise
 * queue that many oscillator and convolver graphs on every navigation step.
 */
export const MAX_ECHO_COUNT = 20;

/** Echoes a point at z = zMax produces, before the user changes it. */
export const DEFAULT_ECHO_COUNT = 5;

/** Bounds on `general.echoDuration`, the gap between successive echoes (seconds). */
export const MIN_ECHO_DURATION = 0.05;
export const MAX_ECHO_DURATION = 2;

/** Gap between successive echoes, in seconds, before the user changes it. */
export const DEFAULT_ECHO_DURATION = 0.3;

/**
 * Brings an echo count into the range the audio service can schedule.
 *
 * @param value - The raw setting value, which may come from a free-typed field
 * @returns A whole count within [0, {@link MAX_ECHO_COUNT}]
 */
export function clampEchoCount(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_ECHO_COUNT;
  }
  return Math.min(MAX_ECHO_COUNT, Math.max(0, Math.floor(value)));
}

/**
 * Brings an echo duration into the range the audio service can schedule.
 *
 * @param value - The raw setting value in seconds
 * @returns A duration within [{@link MIN_ECHO_DURATION}, {@link MAX_ECHO_DURATION}]
 */
export function clampEchoDuration(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_ECHO_DURATION;
  }
  return Math.min(MAX_ECHO_DURATION, Math.max(MIN_ECHO_DURATION, value));
}

/**
 * Bounds on the sonification pitch range, in Hz.
 *
 * The floor is roughly where hearing begins and the ceiling roughly where it
 * ends; anything outside is silence to the listener rather than a quieter
 * tone.
 */
export const MIN_FREQUENCY_HZ = 20;
export const MAX_FREQUENCY_HZ = 20000;

/** The pitch range before the user changes it. */
export const DEFAULT_MIN_FREQUENCY = 200;
export const DEFAULT_MAX_FREQUENCY = 1000;

/**
 * Brings the sonification pitch range into something a listener can hear.
 *
 * Both Settings fields are free-typed, and `AudioService` interpolates every
 * data point into this range with no clamp of its own, so whatever is
 * persisted here is what the chart sounds like — and it survives a reload,
 * since it lives in localStorage. A cleared field reads back as 0, which maps
 * the whole chart below hearing; a min above the max inverts the mapping, so
 * higher values sound lower. Neither is a range, so both fall back to the
 * defaults rather than being persisted.
 *
 * @param min - The raw lower bound, in Hz
 * @param max - The raw upper bound, in Hz
 * @returns An audible, rising pitch range
 */
export function clampFrequencyRange(
  min: number,
  max: number,
): { minFrequency: number; maxFrequency: number } {
  const low = clampFrequency(min);
  const high = clampFrequency(max);
  if (low !== null && high !== null && low < high) {
    return { minFrequency: low, maxFrequency: high };
  }
  return {
    minFrequency: DEFAULT_MIN_FREQUENCY,
    maxFrequency: DEFAULT_MAX_FREQUENCY,
  };
}

/**
 * One end of the pitch range, or null when it is not an audible frequency.
 * @param value - The raw setting value in Hz
 * @returns The frequency, or null
 */
function clampFrequency(value: number): number | null {
  if (!Number.isFinite(value) || value < MIN_FREQUENCY_HZ || value > MAX_FREQUENCY_HZ) {
    return null;
  }
  return value;
}

export const BRAILLE_DISPLAY_KINDS = ['single', 'multi', 'manual'] as const;
export type BrailleDisplayKind = (typeof BRAILLE_DISPLAY_KINDS)[number];

// 'manual' preserves whatever cells/lines numbers an older saved settings
// object already has, so users upgrading from before the preset selector
// see the same effective configuration.
export const DEFAULT_BRAILLE_DISPLAY_KIND: BrailleDisplayKind = 'manual';

export interface BrailleDisplayPreset {
  id: string;
  label: string;
  manufacturer: string;
  cells: number;
  lines: number;
}

// Discriminated union: the manual variant has no preset id and intentionally
// omits cells/lines so callers spreading the slice over previous state
// (`{ ...prev, ...slice }`) preserve the user's existing values; the preset
// variant always supplies cells/lines together with a non-null id.
export type BraillePresetSelection
  = | {
    brailleDisplayKind: 'single' | 'multi';
    brailleDisplayPresetId: string;
    brailleDisplaySize: number;
    brailleDisplayLines: number;
  }
  | {
    brailleDisplayKind: 'manual';
    brailleDisplayPresetId: null;
  };

/**
 * One page of the settings dialog.
 *
 * Shared rather than private to the dialog because opening it is no longer
 * enough on its own: a caller that sends the reader there for one setting —
 * the chat's "Open Settings", which exists to reach an API key — has to be
 * able to say which page, and the view model it goes through cannot import
 * the view.
 */
export const SETTINGS_SECTIONS = [
  'general',
  'audio',
  'visual',
  'braille',
  'shortcuts',
  'ai',
  'about',
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

/**
 * The page the dialog opens on when the opener asks for no particular one.
 */
export const DEFAULT_SETTINGS_SECTION: SettingsSection = 'general';

/**
 * ARIA live region politeness level for screen reader announcements.
 */
export type AriaMode = 'assertive' | 'polite';

/**
 * User expertise level for tailoring AI chat responses.
 */
export type ExpertiseLevel = 'basic' | 'intermediate' | 'advanced' | 'custom';

/**
 * Mouse hover interaction mode for plot navigation.
 */
export type HoverMode = 'off' | 'pointermove' | 'click';

/**
 * Configuration settings for a specific LLM model.
 */
export interface LlmModelSettings {
  name: string;
  /** API key for cloud providers; server base URL for Ollama. */
  apiKey: string;
  enabled: boolean;
  version: LlmVersion;
}

/**
 * LLM-specific settings including expertise level and model configurations.
 */
export interface LlmSettings {
  expertiseLevel: ExpertiseLevel;
  customExpertise?: string;
  customInstruction: string;
  models: Record<Llm, LlmModelSettings>;
}

/**
 * General application settings for audio, visual, and accessibility features.
 */
export interface GeneralSettings {
  /**
   * The language MAIDR speaks and shows: every announcement, dialog, and
   * setting label. `auto` follows the browser's language, falling back to
   * English when the browser asks for a language MAIDR does not have.
   */
  language: LanguageSetting;
  volume: number;
  scatterDepthMode: ScatterDepthMode;
  /**
   * Maximum number of echoes in counted echo mode. A saved count of zero
   * keeps both depth cues silent, including for readers upgrading to room sound.
   */
  echoCount: number;
  /**
   * Volume of the final echo as a percentage (0–100) of the main tone's volume.
   * Echo volumes lerp from 100% (the original tone) down to this value at the
   * Nth echo, so each echo position has a fixed volume regardless of how many
   * actually play.
   */
  echoVolume: number;
  /**
   * Delay between successive echoes, in seconds.
   */
  echoDuration: number;
  highlightColor: string;
  highContrastMode: boolean;
  highContrastLevels: number;
  highContrastLightColor: string;
  highContrastDarkColor: string;
  brailleDisplaySize: number;
  brailleDisplayLines: number;
  brailleDisplayKind: BrailleDisplayKind;
  brailleDisplayPresetId: string | null;
  /**
   * Which tactile graphics display MAIDR drives over Bluetooth, or null when
   * the reader has not chosen one. Separate from the braille-display preset:
   * that one sizes the braille panel, this one names a device with a pin area
   * to draw the chart onto.
   */
  tactileDisplayDeviceId: string | null;
  minFrequency: number;
  maxFrequency: number;
  autoplayDuration: number;
  ariaMode: AriaMode;
  hoverMode: HoverMode;
  /**
   * Shortcuts the reader has changed, keyed by the command they run
   * (`TOGGLE_BRAILLE`, `MOVE_UP`, ...) with the new shortcut in the form
   * hotkeys-js binds (`shift+b`, `ctrl+shift+p`). A command bound in
   * several scopes -- the arrows in trace and braille mode -- moves in all
   * of them at once, which is what a reader who changed it expects. Empty
   * means every shortcut is the default.
   */
  keybindings: Record<string, string>;
  /**
   * Whether an AI agent built into the reader's browser may use MAIDR's
   * WebMCP tools: read the page's charts, and move the reader's position in
   * them or run their command-palette commands when asked. Has no effect in a
   * browser without WebMCP, or on a page whose author switched the tools off
   * (see `docs/WEBMCP.md`).
   */
  agentTools: boolean;
}

/**
 * Root settings object containing all user preferences and configurations.
 */
export interface Settings {
  general: GeneralSettings;
  llm: LlmSettings;
}

export const DEFAULT_SETTINGS: Settings = {
  general: {
    language: 'auto',
    volume: 50,
    scatterDepthMode: DEFAULT_SCATTER_DEPTH_MODE,
    echoCount: DEFAULT_ECHO_COUNT,
    echoVolume: 50,
    echoDuration: DEFAULT_ECHO_DURATION,
    highlightColor: '#03c809',
    highContrastMode: false,
    highContrastLevels: 2,
    highContrastLightColor: '#ffffff',
    highContrastDarkColor: '#000000',
    brailleDisplaySize: DEFAULT_BRAILLE_SIZE,
    brailleDisplayLines: DEFAULT_BRAILLE_LINES,
    brailleDisplayKind: DEFAULT_BRAILLE_DISPLAY_KIND,
    brailleDisplayPresetId: null,
    tactileDisplayDeviceId: null,
    minFrequency: DEFAULT_MIN_FREQUENCY,
    maxFrequency: DEFAULT_MAX_FREQUENCY,
    autoplayDuration: 4000,
    ariaMode: 'assertive',
    hoverMode: 'pointermove',
    keybindings: {},
    agentTools: true,
  },
  llm: {
    expertiseLevel: 'basic',
    customInstruction: '',
    // A blank version is the provider's default in the model catalog, resolved
    // when it is used (`getValidVersion`). So a reader who never picks a model
    // moves on with the catalog instead of staying on the one saved first.
    models: {
      OPENAI: {
        enabled: false,
        apiKey: '',
        name: 'OpenAI',
        version: '',
      },
      ANTHROPIC_CLAUDE: {
        enabled: false,
        apiKey: '',
        name: 'Anthropic Claude',
        version: '',
      },
      GOOGLE_GEMINI: {
        enabled: false,
        apiKey: '',
        name: 'Google Gemini',
        version: '',
      },
      // Ollama runs locally and needs no API key; the apiKey field holds the
      // server base URL instead, so the shared "enabled + non-empty key"
      // readiness checks apply uniformly across providers.
      OLLAMA: {
        enabled: false,
        apiKey: DEFAULT_OLLAMA_BASE_URL,
        name: 'Ollama',
        version: '',
      },
      // The reader's ChatGPT plan, through `npx maidr chatgpt` on their own
      // computer (bin/chatgpt.mjs); the apiKey field holds the address it prints.
      CHATGPT: {
        enabled: false,
        apiKey: '',
        name: 'ChatGPT plan',
        version: '',
      },
    },
  },
};
