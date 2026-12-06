import type { ScatterTrace } from '@model/scatter';
import type { MaidrLayer, RocPoint, ScatterPoint } from '@type/grammar';
import type { NonEmptyTraceState } from '@type/state';
import { afterEach, describe, expect, test } from '@jest/globals';
import { TraceFactory } from '@model/factory';
import { FormatterService } from '@service/formatter';
import { TraceType } from '@type/grammar';
import { defaultFormat, defaultLabelFormat, numberText } from '@util/format';
import { setLocale } from '@util/i18n';
// Every pack but French, so that French stands for a language whose pack has
// not arrived.
import '../../src/locale/de';
import '../../src/locale/es';
import '../../src/locale/hi';
import '../../src/locale/ko';

/**
 * An axis with no `format` reads its numbers the way the language MAIDR
 * speaks writes them (#1874). English reads exactly as it did.
 */

afterEach(() => {
  setLocale('en');
});

const VALUES = [0.5, 12345.678, -12345.678, 0.0366, -0.0123, 2024, 9999, 10000, 1234567, 0, -0, 1.5e21, 1e-7];

describe('the default format in English', () => {
  test('reads as it always has', () => {
    expect(VALUES.map(defaultFormat)).toEqual([
      '0.5',
      '12,345.68',
      '-12,345.68',
      '0.0366',
      '-0.0123',
      '2024',
      '9999',
      '10,000',
      '1,234,567',
      '0',
      '0',
      '1.5e+21',
      '1e-7',
    ]);
    expect(VALUES.map(defaultLabelFormat)).toEqual([
      '0.5',
      '12345.68',
      '-12345.68',
      '0.0366',
      '-0.0123',
      '2024',
      '9999',
      '10000',
      '1234567',
      '0',
      '0',
      '1.5e+21',
      '1e-7',
    ]);
  });
});

describe('the default format in another language', () => {
  test('German writes a decimal comma and groups with points', () => {
    setLocale('de');

    expect(VALUES.map(defaultFormat)).toEqual([
      '0,5',
      '12.345,68',
      '-12.345,68',
      '0,0366',
      '-0,0123',
      '2024',
      '9999',
      '10.000',
      '1.234.567',
      '0',
      '0',
      '1,5e+21',
      '1e-7',
    ]);
  });

  test('a number that names something is not grouped, but keeps the decimal comma', () => {
    setLocale('de');

    expect(defaultLabelFormat(20240115)).toBe('20240115');
    expect(defaultLabelFormat(12345.678)).toBe('12345,68');
    expect(numberText(0.997)).toBe('0,997');
  });

  test('each language groups as it writes', () => {
    setLocale('es');
    expect(defaultFormat(12345.678)).toBe('12.345,68');
    setLocale('hi');
    expect(defaultFormat(1234567.891)).toBe('12,34,567.89');
    setLocale('ko');
    expect(defaultFormat(1234567.891)).toBe('1,234,567.89');
  });

  test('strings and values that are not finite numbers pass through', () => {
    setLocale('de');

    expect(defaultFormat('Cherries')).toBe('Cherries');
    expect(defaultFormat('0.5')).toBe('0.5');
    expect(defaultFormat(Number.NaN)).toBe('NaN');
    expect(defaultFormat(Number.POSITIVE_INFINITY)).toBe('Infinity');
  });

  test('a language whose pack has not arrived reads English numbers with its English words', () => {
    setLocale('fr');

    expect(defaultFormat(12345.678)).toBe('12,345.68');
  });

  test('switching language changes the next reading', () => {
    expect(defaultFormat(0.5)).toBe('0.5');
    setLocale('de');
    expect(defaultFormat(0.5)).toBe('0,5');
    setLocale('en');
    expect(defaultFormat(0.5)).toBe('0.5');
  });
});

describe('an axis read through the formatter service', () => {
  /**
   * A bar layer with the given y format.
   * @param format - The y axis's format, if any
   * @returns The formatter service over that one layer
   */
  function service(format?: MaidrLayer['axes']): FormatterService {
    const layer: MaidrLayer = {
      id: 'bars',
      type: TraceType.BAR,
      axes: format ?? { x: { label: 'Item' }, y: { label: 'Value' } },
      data: [{ x: 'a', y: 0.5 }],
    };
    return new FormatterService({ id: 'chart', subplots: [[{ layers: [layer] }]] });
  }

  test('an axis without a format reads in the reader\'s language', () => {
    setLocale('de');

    expect(service().formatValue([0.5, 12345.678], 'bars', 'y')).toEqual(['0,5', '12.345,68']);
  });

  test('a declared format keeps its own separators', () => {
    setLocale('de');
    const declared = service({ y: { label: 'Value', format: { type: 'number', decimals: 1 } } });
    const english = service({ y: { label: 'Value', format: { type: 'number', decimals: 1, locale: 'en-US' } } });

    expect(declared.formatSingleValue(12345.678, 'bars', 'y')).toBe('12,345.7');
    expect(english.formatSingleValue(12345.678, 'bars', 'y')).toBe('12,345.7');
  });
});

describe('numbers a trace keeps more digits of', () => {
  test('a correlation kept short of one reads with the decimal comma', () => {
    const xs = [1, 2, 3, 4, 5, 6];
    const ys = [1, 2.1, 2.9, 4.2, 4.8, 6.1];
    const data: ScatterPoint[] = xs.map((x, i) => ({ x, y: ys[i] }));
    const trace = TraceFactory.create({
      id: 'points',
      type: TraceType.SCATTER,
      axes: { x: { label: 'x' }, y: { label: 'y' } },
      data,
    }) as ScatterTrace;
    const correlation = (): string => String(trace.description.stats.find(stat => /r = /.test(String(stat.value)))?.value);

    expect(correlation()).toContain('r = 0.997,');
    setLocale('de');
    expect(correlation()).toContain('r = 0,997');
  });

  test('a threshold given the digits that part it reads with the decimal comma', () => {
    const dense: RocPoint[] = [115, 114, 113, 112].map((step, index) => ({
      x: 0.1 + index * 0.01,
      y: 0.8 + index * 0.01,
      threshold: step / 126,
      z: 'good',
    }));
    const trace = TraceFactory.create({
      id: 'roc',
      type: TraceType.ROC,
      axes: { x: { label: 'FPR' }, y: { label: 'TPR' } },
      data: [dense],
    });
    const threshold = (col: number): string | undefined => {
      trace.moveToIndex(0, col);
      const state = trace.state as NonEmptyTraceState;
      return state.text.asides?.[0]?.value;
    };

    expect([threshold(1), threshold(0)]).toEqual(['0.905', '0.91']);
    setLocale('de');
    expect([threshold(1), threshold(0)]).toEqual(['0,905', '0,91']);
  });
});
