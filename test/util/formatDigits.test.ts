import { describe, expect, jest, test } from '@jest/globals';
import { defaultFormat, fixedText, FormatUtil, listSeparator, numberText, percentText } from '@util/format';

/**
 * The language the number writers are asked for. MAIDR ships no pack for a
 * language that writes its own digits, so the test names one directly.
 */
let mockLocale = 'bn';

jest.mock('@util/i18n', () => ({
  ...jest.requireActual<typeof import('@util/i18n')>('@util/i18n'),
  speakingLocale: () => mockLocale,
}));

describe('a language that writes its own digits by default', () => {
  test('still reads 0 to 9', () => {
    for (const locale of ['bn', 'fa', 'ar']) {
      mockLocale = locale;

      const read = [defaultFormat(12345.5), defaultFormat(0.5), numberText(0.997), fixedText(12.5, 1)];

      expect(read.join(' ')).toMatch(/12.345.5/);
      // `\d` without the `u` flag is 0 to 9 only; the rest are the
      // separators and marks these languages write around them.
      expect(read.join(' ')).toMatch(/^[\d\s.,\u066B\u066C\u200E\u2212-]+$/);
    }
  });

  test('keeps its own separators', () => {
    mockLocale = 'de';

    expect(defaultFormat(12345.5)).toBe('12.345,5');
    expect(listSeparator()).toBe('; ');
  });
});

describe('a language tag Intl does not take', () => {
  test('a malformed tag writes English and warns once, rather than throwing', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockLocale = 'de_DE!!';

    const read = [
      defaultFormat(12345.5),
      fixedText(12.5, 1),
      percentText(12.5, 1),
      listSeparator(),
      FormatUtil.resolveFormat({ type: 'number', decimals: 1 })(12345.5),
      FormatUtil.resolveFormat({ type: 'date', dateOptions: { month: 'short', day: 'numeric', timeZone: 'UTC' } })(Date.UTC(2024, 0, 1)),
    ];

    expect(read).toEqual(['12,345.5', '12.5', '12.5%', ', ', '12,345.5', 'Jan 1']);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  test('a well-formed tag Intl has no data for writes as Intl falls back', () => {
    mockLocale = 'xx';

    expect(() => defaultFormat(12345.5)).not.toThrow();
    expect(defaultFormat(0.5)).toMatch(/^0[.,]5$/);
  });
});
