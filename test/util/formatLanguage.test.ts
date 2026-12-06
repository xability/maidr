import type { Context } from '@model/context';
import type { MosaicTrace } from '@model/mosaic';
import type { ScatterTrace } from '@model/scatter';
import type { DisplayService } from '@service/display';
import type { NotificationService } from '@service/notification';
import type { SettingsService } from '@service/settings';
import type { MaidrLayer, RocPoint, ScatterPoint } from '@type/grammar';
import type { NonEmptyTraceState } from '@type/state';
import { afterEach, describe, expect, jest, test } from '@jest/globals';
import { TraceFactory } from '@model/factory';
import { PieTrace } from '@model/pie';
import { BrailleService } from '@service/braille';
import { FormatterService } from '@service/formatter';
import { TextService } from '@service/text';
import { TraceType } from '@type/grammar';
import { defaultFormat, defaultLabelFormat, fixedText, listSeparator, numberText } from '@util/format';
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

  test('a declared format keeps the locale it names', () => {
    setLocale('de');
    const declared = service({ y: { label: 'Value', format: { type: 'number', decimals: 1 } } });
    const english = service({ y: { label: 'Value', format: { type: 'number', decimals: 1, locale: 'en-US' } } });

    // Without a locale it reads in the reader's language too (#1875).
    expect(declared.formatSingleValue(12345.678, 'bars', 'y')).toBe('12.345,7');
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

describe('shares and lists', () => {
  test('a number with fixed decimals keeps toFixed\'s rounding and takes the language\'s separator', () => {
    expect([fixedText(12.5, 1), fixedText(1.005, 2), fixedText(0.7281, 3)]).toEqual(['12.5', '1.00', '0.728']);
    setLocale('de');
    expect([fixedText(12.5, 1), fixedText(1.005, 2), fixedText(0.7281, 3)]).toEqual(['12,5', '1,00', '0,728']);
  });

  test('a list whose items end in numbers is split with a semicolon where the decimal mark is a comma', () => {
    expect(listSeparator()).toBe(', ');
    setLocale('de');
    expect(listSeparator()).toBe('; ');
    setLocale('es');
    expect(listSeparator()).toBe('; ');
    setLocale('hi');
    expect(listSeparator()).toBe(', ');
    setLocale('ko');
    expect(listSeparator()).toBe(', ');
  });

  test('a pie slice\'s share reads with the decimal comma', () => {
    const trace = new PieTrace({
      id: 'slices',
      type: TraceType.PIE,
      axes: { x: { label: 'Fruit' }, y: { label: 'Units' } },
      data: [{ x: 'Apples', y: 1 }, { x: 'Bananas', y: 7 }],
    });
    const share = (): unknown => (trace.state as NonEmptyTraceState).text.z?.value;
    trace.moveToIndex(0, 0);

    expect(share()).toBe('12.5%');
    setLocale('de');
    expect(share()).toBe('12,5\u00A0%');
  });

  test('several values at one place are read as a list the reader can split', () => {
    const layer: MaidrLayer = {
      id: 'points',
      type: TraceType.SCATTER,
      axes: { x: { label: 'x' }, y: { label: 'y' } },
      data: [{ x: 1, y: 0.5 }, { x: 1, y: 1.5 }, { x: 2, y: 2.5 }],
    };
    const read = (): string => {
      const trace = TraceFactory.create(layer);
      const text = new TextService({ notify: jest.fn() } as unknown as NotificationService, new FormatterService({ id: 'chart', subplots: [[{ layers: [layer] }]] }));
      trace.moveToIndex(0, 0);
      return text.format(trace.state);
    };

    expect(read()).toBe('x is 1, y are 0.5, 1.5');
    setLocale('de');
    expect(read()).toBe('x ist 1, y sind 0,5; 1,5');
  });
});

describe('a correlation coefficient near one', () => {
  /**
   * The correlation stat of a scatter over x = 1 to 6.
   * @param ys - The y values
   * @returns The stat's text
   */
  function correlationOf(ys: number[]): string {
    const trace = TraceFactory.create({
      id: 'points',
      type: TraceType.SCATTER,
      axes: { x: { label: 'x' }, y: { label: 'y' } },
      data: ys.map((y, i) => ({ x: i + 1, y })),
    }) as ScatterTrace;
    return String(trace.description.stats.find(stat => /r = /.test(String(stat.value)))?.value);
  }

  // r = 0.99552 and r = -0.99961: two decimals, and three for the second,
  // would read them as a perfect line.
  const RISING = [1, 2.2, 2.8, 4.2, 4.8, 6];
  const FALLING = [-1, -2.06, -2.94, -4.06, -4.94, -6];

  test('keeps the decimals that stop it reading as one, in English', () => {
    expect(correlationOf(RISING)).toContain('r = 0.996,');
    expect(correlationOf(FALLING)).toContain('r = -0.9996,');
  });

  test('keeps the same decimals in German, with the decimal comma', () => {
    setLocale('de');

    expect(correlationOf(RISING)).toContain('r = 0,996');
    expect(correlationOf(FALLING)).toContain('r = -0,9996');
  });
});

describe('pairs of numbers', () => {
  test('a grid cell\'s points are separated alike inside and between the pairs', () => {
    const layer: MaidrLayer = {
      id: 'points',
      type: TraceType.SCATTER,
      axes: { x: { label: 'x', min: 0, max: 2, tickStep: 1 }, y: { label: 'y', min: 0, max: 2, tickStep: 1 } },
      data: [{ x: 0.5, y: 0.25 }, { x: 0.75, y: 0.5 }],
    };
    const read = (terse: boolean): string => {
      const trace = TraceFactory.create(layer) as ScatterTrace;
      trace.setGridMode(true);
      const text = new TextService({ notify: jest.fn() } as unknown as NotificationService, new FormatterService({ id: 'chart', subplots: [[{ layers: [layer] }]] }));
      if (terse) {
        text.toggle();
      }
      return text.format(trace.state);
    };

    expect(read(false)).toContain('(0.5, 0.25), (0.75, 0.5)');
    expect(read(true)).toContain('(0.5, 0.25), (0.75, 0.5)');
    setLocale('de');
    expect(read(false)).toContain('(0,5; 0,25); (0,75; 0,5)');
    expect(read(true)).toContain('(0,5; 0,25); (0,75; 0,5)');
  });
});

describe('what is read from the numbers rather than from their text', () => {
  test('braille encodes the same cells in German as in English', () => {
    const layer: MaidrLayer = {
      id: 'bars',
      type: TraceType.BAR,
      axes: { x: { label: 'Item' }, y: { label: 'Value' } },
      data: [{ x: 'a', y: 0.5 }, { x: 'b', y: 12345.678 }, { x: 'c', y: 0.0366 }],
    };
    const encode = (): string => {
      const trace = TraceFactory.create(layer);
      trace.moveToIndex(0, 1);
      const service = new BrailleService(
        { moveToIndex: jest.fn() } as unknown as Context,
        { notify: jest.fn() } as unknown as NotificationService,
        { toggleFocus: jest.fn() } as unknown as DisplayService,
        {
          get: <T>(path: string): T => (path === 'general.brailleDisplayLines' ? 1 : 32) as T,
          onChange: () => ({ dispose: () => {} }),
        } as unknown as SettingsService,
      );
      let emitted = '';
      const listener = service.onChange((event) => {
        emitted = event.value;
      });
      service.toggle(trace.state);
      listener.dispose();
      service.dispose();
      return emitted;
    };

    const english = encode();
    setLocale('de');

    expect(english).not.toBe('');
    expect(encode()).toBe(english);
  });
});

describe('a list of shares', () => {
  test('a mosaic\'s column shares are split like any list of numbers', () => {
    const layer: MaidrLayer = {
      id: 'mosaic',
      type: TraceType.MOSAIC,
      axes: { x: { label: 'Class' }, y: { label: 'Proportion' }, z: { label: 'Outcome' } },
      data: [
        [{ x: 'First', y: 0.5, z: 'A', width: 0.125 }, { x: 'Second', y: 0.5, z: 'A', width: 0.875 }],
        [{ x: 'First', y: 0.5, z: 'B', width: 0.125 }, { x: 'Second', y: 0.5, z: 'B', width: 0.875 }],
      ],
    };
    const shares = (): unknown => (TraceFactory.create(layer) as MosaicTrace).description.stats.find(stat => /First/.test(String(stat.value)) && /Second/.test(String(stat.value)))?.value;

    expect(shares()).toBe('First 12.5%, Second 87.5%');
    setLocale('de');
    expect(shares()).toBe('First 12,5\u00A0%; Second 87,5\u00A0%');
  });
});
