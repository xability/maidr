import type { Locale } from '@util/i18n';
import { TraceType } from '@type/grammar';
import { dictionary, setLocale, t } from '@util/i18n';
import { plotTypeLabel } from '@util/plotTypeLabel';
// Every dictionary is a locale pack, not part of the core, so load them all.
import '../../../src/locale/all';

/**
 * Readings in Korean, Japanese, Chinese and Hindi that a fluent reader would
 * hear as wrong (#1773): a type name doubled, a term said two ways, English
 * left in, a phrase with nothing to refer to.
 */

afterEach(() => {
  setLocale('en');
});

/**
 * Every message of a locale, by key.
 * @param locale - The locale to read
 * @returns Its dictionary
 */
function messages(locale: Locale): Record<string, string> {
  return (dictionary(locale) ?? {}) as Record<string, string>;
}

/**
 * The keys of a locale whose message contains a word.
 * @param locale - The locale to read
 * @param word - The word to look for
 * @returns The keys, sorted
 */
function keysWith(locale: Locale, word: string): string[] {
  return Object.entries(messages(locale))
    .filter(([, value]) => value.includes(word))
    .map(([key]) => key)
    .sort();
}

describe('chinese names a chart type once', () => {
  const names = (): string[] => [
    ...Object.values(TraceType).map(type => plotTypeLabel(type)),
    ...Object.keys(messages('zh'))
      .filter(key => key.startsWith('diagram.') && key.endsWith('.name'))
      .map(key => t(key as Parameters<typeof t>[0])),
    t('model.plotTypeUnknownChart'),
  ];

  it('does not say 图 twice when a layer is named by its type', () => {
    setLocale('zh');
    const doubled = names()
      .map(type => t('text.plotOfType', { type }))
      .filter(text => text.includes('图图') || text.includes('图表图'));

    expect(doubled).toEqual([]);
  });

  it('reads a directed graph and a flowchart as they are called', () => {
    setLocale('zh');
    expect(t('text.plotOfType', { type: plotTypeLabel(TraceType.DIRECTED_GRAPH) })).toBe('有向图');
    expect(t('text.plotOfType', { type: t('diagram.flowchart.name') })).toBe('流程图');
    expect(t('text.plotOfType', { type: plotTypeLabel(TraceType.BAR) })).toBe('条形图');
  });

  it('enters a subplot of a scatter plot by its full name', () => {
    setLocale('zh');
    expect(t('text.enteredSubplotTyped', { index: 1, size: 2, type: plotTypeLabel(TraceType.SCATTER) }))
      .toBe('已进入第 1 个子图，共 2 个，散点图。');
  });
});

describe('korean names an outlier as the box plot reads it', () => {
  it('takes the particles 이상치 takes', () => {
    setLocale('ko');
    expect(t('guide.box.purpose')).toContain('이상치라고 부르는');
    expect(t('guide.box.appearance')).toContain('이상치는 수염');
  });
});

describe('korean names a directed graph once', () => {
  it('does not say 그래프 twice', () => {
    setLocale('ko');
    expect(t('text.plotOfType', { type: plotTypeLabel(TraceType.DIRECTED_GRAPH) })).toBe('방향 그래프');
  });
});

describe('one term for one concept', () => {
  it.each([
    // An outlier is 이상치 wherever a box plot reads one.
    ['ko', '이상값'],
    // An observation is 관측치 in every statistic.
    ['ko', '관측값'],
    // A scope is 범위 in the details and the counts.
    ['ko', '스코프'],
    // A leaf is 말단 노드 in the statistics.
    ['ko', '잎 노드'],
    // A maidr plot is a 그래프 in every other instruction.
    ['ko', 'maidr 플롯'],
    ['ja', 'maidr のプロット'],
    // A word cloud's terms are 語 in every statistic.
    ['ja', '単語'],
    // A braille display is 盲文显示器.
    ['zh', '点显器'],
    // A diagram is आरेख, as every diagram type names itself.
    ['hi', 'डायग्राम'],
    // A tactile display is स्पर्श डिस्प्ले.
    ['hi', 'स्पर्शनीय'],
    // Series is श्रृंखला, as the announcements number them.
    ['hi', 'सीरीज़'],
    // A link is लिंक in the network statistics.
    ['hi', 'कड़ियाँ'],
    // A merge point is मिलन बिंदु.
    ['hi', 'विलय बिंदु'],
  ] as Array<[Locale, string]>)('%s does not say %s', (locale, word) => {
    expect(keysWith(locale, word)).toEqual([]);
  });

  it('hindi names a layer लेयर, and an observation प्रेक्षण', () => {
    setLocale('hi');
    expect(t('text.noObjectList')).toContain('इस लेयर के लिए');
    expect(t('model.rugObservation')).toBe('प्रेक्षण');
    expect(t('model.objectFilterScopes')).toBe(t('model.statScopes'));
    expect(t('model.bandFullRange')).toBe('पूरी रेंज');
    expect(t('keybinding.helpSectionAutoplay')).toBe('ऑटोप्ले');
    expect(t('model.objectSlicesMany', { count: 3 })).toBe('3 स्लाइस');
    expect(t('model.objectFilterUnlinked')).toBe('बिना लिंक वाले नोड');
  });
});

describe('words a reader can follow', () => {
  it('hindi translates the two ARIA modes', () => {
    setLocale('hi');
    expect([t('settings.ariaAssertive'), t('settings.ariaPolite')]).toEqual(['तुरंत घोषणा', 'रुककर घोषणा']);
  });

  it('hindi reads a significance cutoff after its value', () => {
    setLocale('hi');
    expect(t('model.volcanoSignificanceValue', { axis: 'p', value: '0.05', direction: t('model.volcanoAtOrBelow') }))
      .toBe('p 0.05 या उससे कम');
  });

  it('chinese does not call a model identifier a secret key', () => {
    setLocale('zh');
    expect(t('llm.errorInvalidModelKey')).not.toContain('密钥');
  });
});
