import type { CatalogEntry, CloudProvider } from '../../scripts/update-model-catalog.mjs';
import { describe, expect, it } from '@jest/globals';
import { describeChanges, selectCloudModels, selectOllamaModels } from '../../scripts/update-model-catalog.mjs';

/**
 * Guards the rules behind `.github/workflows/update-model-catalog.yml`, which
 * merges what this script picks without a person reading it first. So what
 * matters most here is what it refuses: a model only one list knows, one the
 * chat cannot call, an id with characters no model id has.
 *
 * An `esm-test` because the script is plain ESM that the CommonJS project
 * cannot load.
 */

const TODAY = '2026-12-22';

interface Entry {
  family?: string;
  date?: string;
  name?: string;
  status?: string;
  input?: string[];
  output?: string[];
  /** LiteLLM's side; null when it does not list the model. */
  mode?: string | null;
  retires?: string;
}

const SOURCE = { OPENAI: 'openai', ANTHROPIC_CLAUDE: 'anthropic', GOOGLE_GEMINI: 'google' } as const;

function select(key: CloudProvider, entries: Record<string, Entry>, live?: string[]): CatalogEntry {
  const models: Record<string, object> = {};
  const litellm: Record<string, { mode?: string; deprecation_date?: string }> = {};
  for (const [id, entry] of Object.entries(entries)) {
    models[id] = {
      id,
      name: entry.name ?? id,
      family: entry.family,
      release_date: entry.date ?? '2026-12-01',
      status: entry.status,
      modalities: { input: entry.input ?? ['text', 'image'], output: entry.output ?? ['text'] },
    };
    if (entry.mode !== null) {
      litellm[key === 'GOOGLE_GEMINI' ? `gemini/${id}` : id] = {
        mode: entry.mode ?? 'chat',
        deprecation_date: entry.retires,
      };
    }
  }
  return selectCloudModels(key, {
    modelsDev: { [SOURCE[key]]: { models } },
    litellm,
    live: live && { [key]: live },
  }, TODAY);
}

const ids = (entry: CatalogEntry): string[] => entry.options.map(option => option.id);

const CLAUDE: Record<string, Entry> = {
  'claude-opus-5-5': { family: 'claude-opus', date: '2026-09-22', name: 'Claude Opus 5.5' },
  'claude-sonnet-5-5': { family: 'claude-sonnet', date: '2026-09-28', name: 'Claude Sonnet 5.5' },
};

describe('selectCloudModels', () => {
  it('replaces a line\'s model with its newest version, and moves the default along', () => {
    const catalog = select('ANTHROPIC_CLAUDE', {
      ...CLAUDE,
      'claude-opus-5-6': { family: 'claude-opus', date: '2026-12-21', name: 'Claude Opus 5.6' },
    });
    expect(catalog).toEqual({
      default: 'claude-opus-5-6',
      options: [
        { id: 'claude-opus-5-6', label: 'Claude Opus 5.6' },
        { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
      ],
    });
  });

  it('keeps the higher version when an older one is released again later', () => {
    const catalog = select('ANTHROPIC_CLAUDE', {
      ...CLAUDE,
      'claude-opus-5-1': { family: 'claude-opus', date: '2026-12-20' },
      'claude-opus-5-5-20261220': { family: 'claude-opus', date: '2026-12-20' },
    });
    expect(ids(catalog)).not.toContain('claude-opus-5-1');
  });

  it('prefers the plain id over its dated snapshot', () => {
    const catalog = select('ANTHROPIC_CLAUDE', {
      ...CLAUDE,
      'claude-opus-5-5-20260922': { family: 'claude-opus', date: '2026-09-22' },
    });
    expect(catalog.default).toBe('claude-opus-5-5');
  });

  it('offers a new line without being told about it', () => {
    const catalog = select('GOOGLE_GEMINI', {
      'gemini-3.8-flash': { family: 'gemini-flash', date: '2026-09-02' },
      // Both of the bare "gemini" family, and still two lines.
      'gemini-4-neon': { family: 'gemini', date: '2026-11-18' },
      'gemini-4-carbon': { family: 'gemini', date: '2026-11-10' },
    });
    expect(ids(catalog)).toEqual(['gemini-3.8-flash', 'gemini-4-neon', 'gemini-4-carbon']);
  });

  it('drops a line half a year behind the provider\'s latest release, but never the default\'s', () => {
    const catalog = select('OPENAI', {
      'gpt-6-sol': { family: 'gpt-sol', date: '2026-01-01' },
      'gpt-6-luna': { family: 'gpt-luna', date: '2026-01-01' },
      'gpt-6.3-astra': { family: 'gpt-astra', date: '2026-12-11' },
    });
    expect(catalog.default).toBe('gpt-6-sol');
    expect(ids(catalog)).toEqual(['gpt-6-sol', 'gpt-6.3-astra']);
  });

  it.each<[string, string, Entry]>([
    ['only one list knows', 'claude-new-6', { mode: null }],
    ['the chat endpoint does not serve', 'claude-new-6', { mode: 'responses' }],
    ['is deprecated', 'claude-new-6', { status: 'deprecated' }],
    ['is a preview', 'claude-new-6', { status: 'beta' }],
    ['has been retired', 'claude-new-6', { retires: '2026-12-22' }],
    ['is not released yet', 'claude-new-6', { date: '2027-01-05' }],
    ['cannot see the plot', 'claude-new-6', { input: ['text'] }],
    ['also draws pictures', 'claude-new-6', { output: ['text', 'image'] }],
    ['is an alias that moves', 'claude-new-latest', {}],
    ['belongs to another provider', 'gpt-6-new', {}],
    ['carries characters an id never has', 'claude-new?key=x', {}],
  ])('leaves out a model that %s', (_, id, entry) => {
    expect(ids(select('ANTHROPIC_CLAUDE', { ...CLAUDE, [id]: entry }))).not.toContain(id);
  });

  it('leaves out a model the provider itself does not list, where a key can ask', () => {
    const entries = { ...CLAUDE, 'claude-new-6': {} };
    expect(ids(select('ANTHROPIC_CLAUDE', entries))).toContain('claude-new-6');
    expect(ids(select('ANTHROPIC_CLAUDE', entries, Object.keys(CLAUDE)))).not.toContain('claude-new-6');
  });

  it('falls back to the id for a name with markup in it', () => {
    const catalog = select('ANTHROPIC_CLAUDE', { ...CLAUDE, 'claude-new-6': { name: '<b>New</b>' } });
    expect(catalog.options).toContainEqual({ id: 'claude-new-6', label: 'claude-new-6' });
  });

  it('stops rather than choose another default when the default line is gone', () => {
    expect(() => select('ANTHROPIC_CLAUDE', {
      'claude-sonnet-5-5': CLAUDE['claude-sonnet-5-5'],
      'claude-haiku-5-5': { family: 'claude-haiku' },
    })).toThrow('claude-opus');
  });

  it('stops when a source has emptied', () => {
    expect(() => select('ANTHROPIC_CLAUDE', {})).toThrow();
    expect(() => select('ANTHROPIC_CLAUDE', { 'claude-opus-5-5': CLAUDE['claude-opus-5-5'] })).toThrow('only 1 model');
  });
});

/** One entry of https://ollama.com/library, in the markup the page uses. */
function libraryEntry(id: string, tags: string[], pulls: string, updated: string): string {
  return `<li><a href="/library/${id}" class="group">
    ${tags.map(tag => `<span  class="inline-flex rounded-md px-2">${tag}</span>`).join('\n')}
    <span >${pulls}</span>
    <span class="hidden sm:flex">&nbsp;Pulls</span>
    <span class="flex items-center" title="${updated} 10:34 PM UTC"></span></a></li>`;
}

describe('selectOllamaModels', () => {
  const page = [
    libraryEntry('llama3.2', ['tools', '1b', '3b'], '90M', 'Sep 25, 2024'),
    libraryEntry('gemma4', ['vision', '12b'], '900K', 'Nov 2, 2026'),
    libraryEntry('qwen3.5', ['vision', '4b'], '12.5M', 'Oct 20, 2026'),
  ];

  it('suggests the most pulled recent vision models after the default', () => {
    const catalog = selectOllamaModels(page.join(''), TODAY);
    expect(catalog.default).toBe('llama3.2');
    expect(ids(catalog)).toEqual(['llama3.2', 'qwen3.5', 'gemma4']);
  });

  it.each([
    ['too big for an ordinary machine', libraryEntry('big', ['vision', '70b'], '50M', 'Nov 2, 2026')],
    ['cloud only', libraryEntry('big', ['vision', 'cloud'], '50M', 'Nov 2, 2026')],
    ['long untouched', libraryEntry('big', ['vision', '7b'], '50M', 'Feb 1, 2024')],
    ['text only', libraryEntry('big', ['tools', '7b'], '50M', 'Nov 2, 2026')],
  ])('leaves out a model that is %s', (_, entry) => {
    expect(ids(selectOllamaModels([...page, entry].join(''), TODAY))).not.toContain('big');
  });

  it('stops when the page has changed shape', () => {
    expect(() => selectOllamaModels('<html></html>', TODAY)).toThrow('changed shape');
  });
});

describe('describeChanges', () => {
  const entry = (...options: string[]): CatalogEntry =>
    ({ default: options[0], options: options.map(id => ({ id, label: id })) });
  const same = { OPENAI: entry('a'), GOOGLE_GEMINI: entry('g'), OLLAMA: entry('o') };

  it('names the default, the additions and the removals', () => {
    expect(describeChanges(
      { ...same, ANTHROPIC_CLAUDE: entry('old', 'kept') },
      { ...same, ANTHROPIC_CLAUDE: entry('new', 'kept') },
    )).toEqual([
      '- ANTHROPIC_CLAUDE: default `old` → `new`',
      '- ANTHROPIC_CLAUDE: added `new`',
      '- ANTHROPIC_CLAUDE: removed `old`',
    ]);
  });

  it('ignores a different order', () => {
    const before = { ...same, ANTHROPIC_CLAUDE: entry('x', 'y', 'z') };
    const after = { ...same, ANTHROPIC_CLAUDE: entry('x', 'z', 'y') };
    expect(describeChanges(before, after)).toEqual([]);
  });
});
