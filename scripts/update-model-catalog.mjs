#!/usr/bin/env node
/**
 * Keeps the AI chat's model catalog (src/type/modelCatalog.json) on the models
 * each provider currently offers.
 *
 *   node scripts/update-model-catalog.mjs            write the newest catalog
 *   node scripts/update-model-catalog.mjs --check    only report; exit 1 when behind
 *
 * Options, for .github/workflows/update-model-catalog.yml:
 *   --expect-digest <sha256>  refuse to write a catalog other than the one checked
 *   --summary-file <path>     also write the list of changes there, as Markdown
 *
 * No API key is needed. A cloud model is offered only when two independently
 * maintained public lists agree on it: models.dev says what it is (its line,
 * release date, inputs, whether it is deprecated), and LiteLLM's price table
 * confirms the id and that the chat endpoint serves it. One bad edit to
 * either list therefore cannot put a model in front of readers. Where
 * OPENAI_API_KEY, ANTHROPIC_API_KEY or GEMINI_API_KEY is set, the provider's
 * own list has to serve the model as well. Ollama's suggestions come from its
 * public library.
 *
 * Which models are kept: the newest of each line ("Claude Opus", "GPT Sol",
 * "Gemini Flash"), for lines with a release in the half year before the
 * provider's latest one. A new version replaces the old one, and a new line
 * appears by itself. The default stays on the line DEFAULT_LINES names, so an
 * update never moves readers to a tier with another price.
 */

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const SRC_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const CATALOG_PATH = join(SRC_DIR, 'type', 'modelCatalog.json');
const modelFilters = JSON.parse(readFileSync(join(SRC_DIR, 'service', 'modelFilters.json'), 'utf8'));

const MODELS_DEV_URL = 'https://models.dev/api.json';
const LITELLM_URL = 'https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json';
const OLLAMA_LIBRARY_URL = 'https://ollama.com/library';
const FETCH_TIMEOUT_MS = 60_000;

const DAY_MS = 24 * 60 * 60 * 1000;
/** A line with nothing newer than this, next to the provider's latest release, is dropped. */
const LINE_MAX_AGE_DAYS = 180;
const MAX_OPTIONS = 8;
const MAX_OLLAMA_OPTIONS = 6;
/** Fewer than this means a source changed shape, not that a provider shrank. */
const MIN_OPTIONS = 2;

/** The line each provider's default model is taken from. */
export const DEFAULT_LINES = {
  OPENAI: 'gpt-sol',
  ANTHROPIC_CLAUDE: 'claude-opus',
  GOOGLE_GEMINI: 'gemini-flash',
};
const OLLAMA_DEFAULT = 'llama3.2';

// These strings are committed, shipped and put into request URLs without a
// person reading them first, so only the plainest characters pass.
const MODEL_ID_PATTERN = /^[a-z0-9][a-z0-9.-]{1,60}$/;
const LABEL_PATTERN = /^[a-z0-9][a-z0-9 .-]{1,60}$/i;

const PROVIDERS = {
  OPENAI: {
    source: 'openai',
    litellmPrefix: '',
    envVar: 'OPENAI_API_KEY',
    accepts: id => new RegExp(modelFilters.openai.chatModelPattern).test(id)
      && !modelFilters.openai.nonChatSubstrings.some(part => id.includes(part)),
    fetchLive: async key => (await fetchJson('https://api.openai.com/v1/models', {
      Authorization: `Bearer ${key}`,
    })).data.map(model => model.id),
  },
  ANTHROPIC_CLAUDE: {
    source: 'anthropic',
    litellmPrefix: '',
    envVar: 'ANTHROPIC_API_KEY',
    accepts: id => id.startsWith('claude-'),
    fetchLive: async key => (await fetchJson('https://api.anthropic.com/v1/models?limit=100', {
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
    })).data.map(model => model.id),
  },
  GOOGLE_GEMINI: {
    source: 'google',
    litellmPrefix: 'gemini/',
    envVar: 'GEMINI_API_KEY',
    accepts: id => id.startsWith('gemini-')
      && !modelFilters.gemini.excludedSubstrings.some(part => id.includes(part)),
    fetchLive: async key => (await fetchJson('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {
      'x-goog-api-key': key,
    })).models.map(model => model.name.replace(/^models\//, '')),
  },
};

/** Splits an id into its version numbers and the words around them. */
function parseId(id) {
  const words = [];
  const version = [];
  for (const token of id.split('-')) {
    if (/^\d+(?:\.\d+)*$/.test(token)) {
      // Six digits or more is a snapshot date, not a version.
      if (token.length < 6) {
        version.push(...token.split('.').map(Number));
      }
    } else {
      words.push(token);
    }
  }
  return { line: words.join('-'), version };
}

/**
 * The line a model belongs to: the newest of a line replaces the others.
 * models.dev's `family` names it, except where the family is the whole brand
 * ("gemini", which Gemini 4 Neon and Gemini 4 Carbon share); then it is the id
 * without its version.
 */
function lineOf(model) {
  return model.family?.includes('-') ? model.family : parseId(model.id).line;
}

/** Orders models newest version first, then by release date, then shortest id. */
function compareNewest(a, b) {
  const [left, right] = [parseId(a.id).version, parseId(b.id).version];
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const difference = (right[i] ?? 0) - (left[i] ?? 0);
    if (difference !== 0) {
      return difference;
    }
  }
  return b.release_date.localeCompare(a.release_date) || a.id.length - b.id.length;
}

/**
 * Chooses one cloud provider's catalog entry.
 * @param key - The provider, as in the catalog
 * @param sources - `{ modelsDev, litellm, live }`; `live[key]` is optional
 * @param today - The date retirements are judged against, YYYY-MM-DD
 */
export function selectCloudModels(key, sources, today) {
  const provider = PROVIDERS[key];
  const live = sources.live?.[key];
  const candidates = Object.values(sources.modelsDev[provider.source]?.models ?? {}).filter((model) => {
    const confirmed = sources.litellm[provider.litellmPrefix + model.id] ?? sources.litellm[model.id];
    return MODEL_ID_PATTERN.test(model.id)
      && provider.accepts(model.id)
      // An alias moves to another model on its own.
      && !model.id.endsWith('-latest')
      && /^\d{4}-\d{2}-\d{2}$/.test(model.release_date ?? '')
      && model.release_date <= today
      // Set for alpha, beta (previews) and deprecated models only.
      && !model.status
      // The chat sends a picture of the plot and reads text back.
      && model.modalities?.input?.includes('image')
      && model.modalities.output?.join() === 'text'
      // The chat calls chat completions; "responses" models refuse those.
      && confirmed?.mode === 'chat'
      && !(confirmed.deprecation_date && confirmed.deprecation_date <= today)
      && (!live || live.includes(model.id));
  });

  const newest = new Map();
  for (const model of candidates.sort(compareNewest)) {
    const line = lineOf(model);
    if (!newest.has(line)) {
      newest.set(line, model);
    }
  }

  const defaultModel = newest.get(DEFAULT_LINES[key]);
  if (!defaultModel) {
    throw new Error(`${key}: no current model in the default line "${DEFAULT_LINES[key]}". `
      + 'If the provider ended that line, name its successor in DEFAULT_LINES.');
  }

  const kept = [...newest.values()]
    .sort((a, b) => b.release_date.localeCompare(a.release_date) || a.id.localeCompare(b.id));
  const cutoff = Date.parse(kept[0].release_date) - LINE_MAX_AGE_DAYS * DAY_MS;
  const options = kept
    .filter(model => model !== defaultModel && Date.parse(model.release_date) >= cutoff)
    .slice(0, MAX_OPTIONS - 1);
  // The default leads the list, whatever its age.
  options.unshift(defaultModel);
  if (options.length < MIN_OPTIONS) {
    throw new Error(`${key}: only ${options.length} model left; a source has probably changed shape.`);
  }

  return {
    default: defaultModel.id,
    options: options.map(({ id, name }) => ({ id, label: LABEL_PATTERN.test(name ?? '') ? name : id })),
  };
}

/** Reads a pull count as ollama.com writes it: "850", "12.3K", "122M". */
function parsePulls(text) {
  const [, number, unit] = text.match(/^([\d.]+)([KMB]?)$/) ?? [];
  return number ? Number(number) * ({ K: 1e3, M: 1e6, B: 1e9 }[unit] ?? 1) : 0;
}

/**
 * Chooses the Ollama suggestions: the most pulled vision models updated
 * within a year that run on an ordinary machine. They are only shown until the local
 * server answers with what is installed.
 * @param html - The page at https://ollama.com/library
 * @param today - YYYY-MM-DD
 */
export function selectOllamaModels(html, today) {
  const models = html.split('<a href="/library/').slice(1).map((block) => {
    const id = block.slice(0, block.indexOf('"'));
    const tags = [...block.matchAll(/<span\s[^>]*rounded-md[^>]*>([^<]+)<\/span>/g)].map(match => match[1].trim());
    const pulls = block.match(/<span\s*>([\d.]+[KMB]?)<\/span>\s*<span[^>]*>&nbsp;Pulls/)?.[1] ?? '';
    const updated = Date.parse(block.match(/title="([A-Z][a-z]{2} \d{1,2}, \d{4}) /)?.[1] ?? '');
    return { id, tags, pulls: parsePulls(pulls), updated };
  });

  const recent = Date.parse(today) - 365 * DAY_MS;
  const sizeOf = tags => Math.min(...tags.map(tag => Number(tag.match(/^e?(\d+(?:\.\d+)?)b$/)?.[1] ?? Infinity)));
  const picked = models
    .filter(({ id, tags, pulls, updated }) => MODEL_ID_PATTERN.test(id)
      // The chat sends a picture of the plot; a reader with a text model
      // installed still gets it listed, from their own server.
      && tags.includes('vision')
      && !/code|ocr|guard|embed|translate/.test(id)
      && sizeOf(tags) <= 14
      && pulls > 0
      && updated >= recent)
    .sort((a, b) => b.pulls - a.pulls || a.id.localeCompare(b.id))
    .map(model => model.id)
    .filter(id => id !== OLLAMA_DEFAULT)
    .slice(0, MAX_OLLAMA_OPTIONS - 1);
  if (picked.length < MIN_OPTIONS || !models.some(model => model.id === OLLAMA_DEFAULT)) {
    throw new Error('OLLAMA: could not read the library page; it has probably changed shape.');
  }
  // Ollama's own names, since they are what `ollama pull` takes.
  return { default: OLLAMA_DEFAULT, options: [OLLAMA_DEFAULT, ...picked].map(id => ({ id, label: id })) };
}

/** Builds the whole catalog, keeping the current one's comment. */
export function buildCatalog(sources, current, today) {
  return {
    $comment: current.$comment,
    OPENAI: selectCloudModels('OPENAI', sources, today),
    ANTHROPIC_CLAUDE: selectCloudModels('ANTHROPIC_CLAUDE', sources, today),
    GOOGLE_GEMINI: selectCloudModels('GOOGLE_GEMINI', sources, today),
    OLLAMA: selectOllamaModels(sources.ollama, today),
  };
}

/** Lists what changed between two catalogs, as Markdown bullets. */
export function describeChanges(before, after) {
  const lines = [];
  for (const key of ['OPENAI', 'ANTHROPIC_CLAUDE', 'GOOGLE_GEMINI', 'OLLAMA']) {
    const ids = catalog => catalog[key].options.map(option => option.id);
    const added = ids(after).filter(id => !ids(before).includes(id));
    const removed = ids(before).filter(id => !ids(after).includes(id));
    if (before[key].default !== after[key].default) {
      lines.push(`- ${key}: default \`${before[key].default}\` → \`${after[key].default}\``);
    }
    if (added.length > 0) {
      lines.push(`- ${key}: added ${added.map(id => `\`${id}\``).join(', ')}`);
    }
    if (removed.length > 0) {
      lines.push(`- ${key}: removed ${removed.map(id => `\`${id}\``).join(', ')}`);
    }
  }
  return lines;
}

async function fetchOk(url, headers = {}) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) {
    throw new Error(`${new URL(url).host} answered ${response.status}`);
  }
  return response;
}

async function fetchJson(url, headers) {
  return (await fetchOk(url, headers)).json();
}

async function fetchSources() {
  const live = {};
  const [modelsDev, litellm, ollama] = await Promise.all([
    fetchJson(MODELS_DEV_URL),
    fetchJson(LITELLM_URL),
    fetchOk(OLLAMA_LIBRARY_URL).then(response => response.text()),
    ...Object.entries(PROVIDERS).map(async ([key, provider]) => {
      const apiKey = process.env[provider.envVar];
      if (apiKey) {
        live[key] = await provider.fetchLive(apiKey);
      }
    }),
  ]);
  return { modelsDev, litellm, ollama, live };
}

async function main(args) {
  const valueOf = flag => args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined;
  const beforeText = readFileSync(CATALOG_PATH, 'utf8');
  const before = JSON.parse(beforeText);
  const after = buildCatalog(await fetchSources(), before, new Date().toISOString().slice(0, 10));
  const afterText = `${JSON.stringify(after, null, 2)}\n`;
  const digest = createHash('sha256').update(afterText).digest('hex');
  // A new order or label alone is not worth a release, so it is not written.
  const changes = describeChanges(before, after);
  const summary = changes.length > 0 ? changes.join('\n') : 'The catalog offers the current models.';
  console.log(summary);

  const summaryFile = valueOf('--summary-file');
  if (summaryFile) {
    writeFileSync(summaryFile, `${summary}\n`);
  }
  if (process.env.GITHUB_OUTPUT) {
    writeFileSync(process.env.GITHUB_OUTPUT, `changed=${changes.length > 0}\ndigest=${digest}\n`, { flag: 'a' });
  }

  if (args.includes('--check')) {
    process.exitCode = changes.length > 0 ? 1 : 0;
    return;
  }
  const expected = valueOf('--expect-digest');
  if (expected !== undefined && expected !== digest) {
    throw new Error('The sources changed since the catalog was checked; the next run tries again.');
  }
  if (changes.length > 0) {
    writeFileSync(CATALOG_PATH, afterText);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main(process.argv.slice(2));
}
