import type { AxisFormat, MaidrLayer } from '@type/grammar';
import { afterEach, describe, expect, jest, test } from '@jest/globals';
import { FormatterService } from '@service/formatter';
import { TraceType } from '@type/grammar';
import { formatters, FormatUtil } from '@util/format';
import { setLocale } from '@util/i18n';
// Every pack but French, so that French stands for a language whose pack has
// not arrived.
import '../../src/locale/de';
import '../../src/locale/ko';

/**
 * A `date`, `number` or `currency` format that names no `locale` reads in the
 * language MAIDR speaks (#1875). English reads as it did, and a named locale
 * is kept.
 */

afterEach(() => {
  setLocale('en');
});

const TIME = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' } as const;

/** 2024-01-01 08:00 UTC: 1:00 AM in Denver, 1:30 PM in Kolkata. */
const EIGHT_UTC = Date.UTC(2024, 0, 1, 8);

/**
 * A value read through the format an axis declares, as an announcement reads it.
 * @param format - The axis's format
 * @param value - The value
 * @returns The value as it is read
 */
function read(format: AxisFormat, value: number | string): string {
  return FormatUtil.resolveFormat(format)(value);
}

describe('a date format without a locale', () => {
  test('reads in English as it always has', () => {
    // From local fields: 2:00 AM in whichever zone the test runs in.
    expect(read({ type: 'date', dateOptions: TIME }, new Date(2024, 0, 1, 2).getTime())).toBe('Jan 1, 2:00 AM');
    expect(read({ type: 'date', dateOptions: { year: 'numeric', month: 'long', day: 'numeric' } }, '2023-01-15'))
      .toBe('January 15, 2023');
  });

  test('reads in German when MAIDR speaks German', () => {
    setLocale('de');

    expect(read({ type: 'date', dateOptions: TIME }, new Date(2024, 0, 1, 2).getTime())).toBe('1. Jan., 2:00');
    expect(read({ type: 'date', dateOptions: { year: 'numeric', month: 'long', day: 'numeric' } }, '2023-01-15'))
      .toBe('15. Januar 2023');
  });

  test('names the time in the zone the options name, in either language', () => {
    const denver = { type: 'date', dateOptions: { ...TIME, timeZone: 'America/Denver' } } as const;
    const kolkata = { type: 'date', dateOptions: { ...TIME, timeZone: 'Asia/Kolkata' } } as const;

    expect([read(denver, EIGHT_UTC), read(kolkata, EIGHT_UTC)]).toEqual(['Jan 1, 1:00 AM', 'Jan 1, 1:30 PM']);
    setLocale('de');
    expect([read(denver, EIGHT_UTC), read(kolkata, EIGHT_UTC)]).toEqual(['1. Jan., 1:00', '1. Jan., 13:30']);
  });

  test('follows a change of language on a formatter already built', () => {
    const format = formatters.date({ ...TIME, timeZone: 'America/Denver' });

    expect(format(EIGHT_UTC)).toBe('Jan 1, 1:00 AM');
    setLocale('de');
    expect(format(EIGHT_UTC)).toBe('1. Jan., 1:00');
    setLocale('ko');
    expect(format(EIGHT_UTC)).toBe('1월 1일 오전 1:00');
    setLocale('en');
    expect(format(EIGHT_UTC)).toBe('Jan 1, 1:00 AM');
  });

  test('reads in English while the language\'s pack has not arrived', () => {
    setLocale('fr');

    expect(read({ type: 'date', dateOptions: { ...TIME, timeZone: 'UTC' } }, EIGHT_UTC)).toBe('Jan 1, 8:00 AM');
  });

  test('still reads a value that is not a date as itself', () => {
    setLocale('de');

    expect(read({ type: 'date', dateOptions: TIME }, 'Cherries')).toBe('Cherries');
  });
});

describe('a date format that names a locale', () => {
  test('keeps it whatever language MAIDR speaks', () => {
    const english = { type: 'date', locale: 'en-US', dateOptions: { ...TIME, timeZone: 'UTC' } } as const;
    const french = { type: 'date', locale: 'fr-FR', dateOptions: { ...TIME, timeZone: 'UTC' } } as const;

    setLocale('de');
    expect(read(english, EIGHT_UTC)).toBe('Jan 1, 8:00 AM');
    setLocale('en');
    expect(read(french, EIGHT_UTC)).toBe('1 janv., 8:00');
  });
});

describe('a date axis read through the formatter service', () => {
  test('announces the time in the reader\'s language', () => {
    const layer: MaidrLayer = {
      id: 'line',
      type: TraceType.LINE,
      axes: {
        x: { label: 'Time', format: { type: 'date', dateOptions: { ...TIME, timeZone: 'Asia/Kolkata' } } },
        y: { label: 'Value' },
      },
      data: [[{ x: EIGHT_UTC, y: 1.25 }]],
    };
    const service = new FormatterService({ id: 'chart', subplots: [[{ layers: [layer] }]] });

    expect(service.formatSingleValue(EIGHT_UTC, 'line', 'x')).toBe('Jan 1, 1:30 PM');
    setLocale('de');
    expect(service.formatSingleValue(EIGHT_UTC, 'line', 'x')).toBe('1. Jan., 13:30');
  });
});

describe('a number or currency format without a locale', () => {
  test('reads in English as it always has', () => {
    expect(read({ type: 'number', decimals: 1 }, 12345.678)).toBe('12,345.7');
    expect(read({ type: 'currency', currency: 'EUR' }, 1234.5)).toBe('€1,234.50');
  });

  test('reads in German when MAIDR speaks German', () => {
    setLocale('de');

    expect(read({ type: 'number', decimals: 1 }, 12345.678)).toBe('12.345,7');
    expect(read({ type: 'currency', currency: 'EUR' }, 1234.5)).toBe('1.234,50 €');
  });

  test('follows a change of language on a formatter already built', () => {
    const format = formatters.number(2);

    expect(format(0.5)).toBe('0.50');
    setLocale('de');
    expect(format(0.5)).toBe('0,50');
  });

  test('keeps a locale it names, whatever language MAIDR speaks', () => {
    setLocale('de');

    expect(read({ type: 'number', decimals: 1, locale: 'en-US' }, 12345.678)).toBe('12,345.7');
    expect(read({ type: 'currency', currency: 'USD', locale: 'en-US' }, 1234.5)).toBe('$1,234.50');
  });
});

describe('a percent, fixed or scientific format without a locale (#1891)', () => {
  const VALUES = [0.5, 12345.678, -0.0123];

  test('reads in English as it always has', () => {
    expect(VALUES.map(value => read({ type: 'percent', decimals: 1 }, value))).toEqual(['50.0%', '1234567.8%', '-1.2%']);
    expect(VALUES.map(value => read({ type: 'fixed', decimals: 2 }, value))).toEqual(['0.50', '12345.68', '-0.01']);
    expect(VALUES.map(value => read({ type: 'scientific', decimals: 2 }, value))).toEqual(['5.00e-1', '1.23e+4', '-1.23e-2']);
  });

  test('reads with the German decimal comma and percent sign when MAIDR speaks German', () => {
    setLocale('de');

    expect(VALUES.map(value => read({ type: 'percent', decimals: 1 }, value))).toEqual(['50,0 %', '1234567,8 %', '-1,2 %']);
    expect(VALUES.map(value => read({ type: 'fixed', decimals: 2 }, value))).toEqual(['0,50', '12345,68', '-0,01']);
    expect(VALUES.map(value => read({ type: 'scientific', decimals: 2 }, value))).toEqual(['5,00e-1', '1,23e+4', '-1,23e-2']);
  });

  test('follows a change of language on a formatter already built', () => {
    const percent = formatters.percent(1);

    expect(percent(0.125)).toBe('12.5%');
    setLocale('de');
    expect(percent(0.125)).toBe('12,5 %');
    setLocale('en');
    expect(percent(0.125)).toBe('12.5%');
  });

  test('keeps a locale it names, whatever language MAIDR speaks', () => {
    setLocale('de');
    expect(read({ type: 'percent', decimals: 1, locale: 'en-US' }, 0.125)).toBe('12.5%');
    expect(read({ type: 'fixed', decimals: 2, locale: 'en-US' }, 0.5)).toBe('0.50');
    expect(read({ type: 'scientific', decimals: 2, locale: 'en-US' }, 12345.678)).toBe('1.23e+4');
    setLocale('en');
    expect(read({ type: 'percent', decimals: 1, locale: 'fr-FR' }, 0.125)).toBe('12,5 %');
    expect(read({ type: 'fixed', decimals: 2, locale: 'de-DE' }, 0.5)).toBe('0,50');
  });

  test('a named locale Intl refuses reads in English, as the format did before', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

    expect(read({ type: 'percent', decimals: 1, locale: 'en_US!!' }, 0.125)).toBe('12.5%');
    expect(read({ type: 'fixed', decimals: 2, locale: 'en_US!!' }, 0.5)).toBe('0.50');
    warn.mockRestore();
  });

  test('a value that is not a number reads as itself', () => {
    setLocale('de');

    expect(read({ type: 'percent', decimals: 1 }, 'Cherries')).toBe('Cherries');
  });
});
