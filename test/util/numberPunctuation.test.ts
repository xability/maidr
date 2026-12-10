import type { Context } from '@model/context';
import type { DisplayService } from '@service/display';
import type { NotificationService } from '@service/notification';
import type { SettingsService } from '@service/settings';
import type { NonEmptyTraceState } from '@type/state';
import { afterEach, describe, expect, jest, test } from '@jest/globals';
import { PieTrace } from '@model/pie';
import { BrailleService } from '@service/braille';
import { TraceType } from '@type/grammar';
import { percentText, withPercentSign } from '@util/format';
import { setLocale, SUPPORTED_LOCALES, t, tIn } from '@util/i18n';
import '../../src/locale/all';

/**
 * Two numbers side by side, and a percentage, punctuated as the reader's
 * language writes them (#1877). English reads as it did.
 */

afterEach(() => {
  setLocale('en');
});

describe('a percentage maidr writes', () => {
  test('reads as English writes it', () => {
    expect([percentText(12.5, 1), percentText(0, 0), percentText(-3.25, 1), withPercentSign('12.3')])
      .toEqual(['12.5%', '0%', '-3.3%', '12.3%']);
  });

  test('takes the space German, French and Spanish write before the sign', () => {
    setLocale('de');
    expect(percentText(12.5, 1)).toBe('12,5 %');
    setLocale('fr');
    expect(percentText(12.5, 1)).toBe('12,5 %');
    setLocale('es');
    expect(percentText(12.5, 1)).toBe('12,5 %');
  });

  test('takes none where the language writes none', () => {
    setLocale('it');
    expect(percentText(12.5, 1)).toBe('12,5%');
    setLocale('ko');
    expect(percentText(12.5, 1)).toBe('12.5%');
  });

  test('a pie slice reads its share as a German dictionary writes one', () => {
    const trace = new PieTrace({
      id: 'slices',
      type: TraceType.PIE,
      axes: { x: { label: 'Fruit' }, y: { label: 'Units' } },
      data: [{ x: 'Apples', y: 1 }, { x: 'Bananas', y: 7 }],
    });
    trace.moveToIndex(0, 0);
    const share = (): unknown => (trace.state as NonEmptyTraceState).text.z?.value;

    expect(share()).toBe('12.5%');
    setLocale('de');
    expect(share()).toBe('12,5 %');
    // The same form the German dictionary's own templates use.
    expect(t('model.percentValue', { value: '12,5' })).toBe('12,5 %');
  });
});

describe('a template that puts two numbers side by side', () => {
  const PAIRS = [
    ['model.extremaCell', { x: '0,5', y: '1,5' }],
    ['dialogs.extremaCell', { x: '0,5', y: '1,5' }],
    ['model.heatmapCellName', { column: '0,5', row: '1,5' }],
    ['model.errorBarWhere', { x: '0,5', group: '1,5' }],
    ['model.statModalBinValue', { range: '0,5', count: '1,5' }],
  ] as const;

  test('separates them with a semicolon in a language that writes a decimal comma', () => {
    for (const locale of ['de', 'es', 'fr', 'it'] as const) {
      for (const [key, params] of PAIRS) {
        expect(tIn(locale, key, params)).toBe('0,5; 1,5');
      }
      expect(tIn(locale, 'text.pointPosition', { point: '0,5', position: 2, total: 3 })).toMatch(/^0,5; 2 /);
    }
  });

  test('keeps its own separator in every other language', () => {
    for (const locale of SUPPORTED_LOCALES.filter(one => !['de', 'es', 'fr', 'it'].includes(one))) {
      expect(tIn(locale, 'model.extremaCell', { x: '0.5', y: '1.5' })).not.toContain(';');
    }
    expect(tIn('en', 'model.extremaCell', { x: '0.5', y: '1.5' })).toBe('0.5, 1.5');
  });

  test('terse outliers keep the value apart from the count', () => {
    expect(tIn('en', 'text.terseOutliers', { value: '0.5', count: 2, section: 'upper', values: '[3, 4]' }))
      .toBe('0.5, 2 upper [3, 4]');
    expect(tIn('de', 'text.terseOutliers', { value: '0,5', count: 2, section: 'obere', values: '[3; 4]' }))
      .toBe('0,5; 2 obere [3; 4]');
  });
});

describe('braille beside a share written with a no-break space', () => {
  test('a pie\'s braille row is made from the values, not the share text, in either language', () => {
    const encode = (): string => {
      const trace = new PieTrace({
        id: 'slices',
        type: TraceType.PIE,
        axes: { x: { label: 'Fruit' }, y: { label: 'Units' } },
        data: [{ x: 'Apples', y: 1 }, { x: 'Bananas', y: 7 }, { x: 'Cherries', y: 2 }],
      });
      trace.moveToIndex(0, 0);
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
    const german = encode();

    expect(english).not.toBe('');
    expect(german).toBe(english);
    expect(german).not.toContain(' ');
    // Braille cells (U+2800 to U+28FF) and line breaks only.
    expect([...german].every(char => char === '\n' || (char.codePointAt(0) ?? 0) >> 8 === 0x28)).toBe(true);
  });
});
