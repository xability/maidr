/**
 * The Go To dialog's description names the chart type as the chart names it,
 * in the reader's language, not by the trace type's wire value (#1898).
 */
import type { Context } from '@model/context';
import type { GoToExtremaService } from '@service/goToExtrema';
import type { MaidrLayer } from '@type/grammar';
import type { TraceState } from '@type/state';
import type { Locale } from '@util/i18n';
import { afterEach, describe, expect, jest, test } from '@jest/globals';
import { TraceFactory } from '@model/factory';
import { createMaidrStore } from '@state/store';
import { GoToExtremaViewModel } from '@state/viewModel/goToExtremaViewModel';
import { TraceType } from '@type/grammar';
import { setLocale } from '@util/i18n';
// Every dictionary is a locale pack, not part of the core, so load them all.
import '../../../src/locale/all';

afterEach(() => {
  setLocale('en');
});

const BAR: MaidrLayer = {
  id: 'bars',
  type: TraceType.BAR,
  axes: { x: { label: 'Day' }, y: { label: 'Count' } },
  data: [{ x: 'Fri', y: 19 }, { x: 'Sat', y: 87 }],
};

const STACKED: MaidrLayer = {
  id: 'stacked',
  type: TraceType.STACKED,
  axes: { x: { label: 'Class' }, y: { label: 'Count' }, fill: 'Survived' },
  data: [
    [{ x: 'First', y: 80, fill: '0' }, { x: 'Third', y: 372, fill: '0' }],
    [{ x: 'First', y: 136, fill: '1' }, { x: 'Third', y: 119, fill: '1' }],
  ],
} as unknown as MaidrLayer;

/**
 * Opens the dialog on a real trace and reads the description it stores.
 * @param layer - The layer to build the trace from
 * @returns The description the dialog reads
 */
function descriptionFor(layer: MaidrLayer): string {
  const trace = TraceFactory.create(layer);
  const state = trace.state as TraceState;
  const service = {
    isExtremaNavigable: jest.fn(() => true),
    toggle: jest.fn(),
    returnToTraceScope: jest.fn(),
  } as unknown as GoToExtremaService;
  const context = { active: trace, state } as unknown as Context;
  const store = createMaidrStore();
  const vm = new GoToExtremaViewModel(store, service, context);

  vm.toggle(state);

  return vm.state.description;
}

describe('the Go To dialog description', () => {
  test('names a bar chart and a stacked bar chart in English', () => {
    expect(descriptionFor(BAR)).toBe('Navigate to points of interest within the current Bar Chart');
    expect(descriptionFor(STACKED)).toBe('Navigate to points of interest within the current Stacked Bar Chart');
  });

  test('names them in the reader\'s language', () => {
    setLocale('ko');

    expect(descriptionFor(BAR)).toBe('현재 막대 그래프에서 관심 지점으로 이동합니다');
    expect(descriptionFor(STACKED)).toBe('현재 누적 막대 그래프에서 관심 지점으로 이동합니다');
  });

  test.each([
    ['de', 'Zu interessanten Punkten im aktuellen Diagramm (Gestapeltes Balkendiagramm) navigieren'],
    ['es', 'Navegue a los puntos de interés del gráfico actual (Gráfico de barras apiladas)'],
    ['fr', 'Naviguer vers les points d\'intérêt du graphique actuel (Diagramme à barres empilées)'],
    ['it', 'Consente di raggiungere i punti di interesse nel grafico corrente (Grafico a barre impilate)'],
    ['ja', '現在の積み上げ棒グラフ内の注目ポイントに移動します'],
    ['zh', '跳转到当前堆叠条形图中的关注点'],
    ['hi', 'वर्तमान स्टैक्ड बार चार्ट में महत्वपूर्ण बिंदुओं पर जाएँ'],
  ] as Array<[Locale, string]>)('reads the chart\'s own name in a %s sentence', (locale, expected) => {
    setLocale(locale);

    expect(descriptionFor(STACKED)).toBe(expected);
  });

  test('uses the name a layer gives its own chart type', () => {
    expect(descriptionFor({ ...BAR, typeLabel: 'Population Pyramid' } as MaidrLayer))
      .toBe('Navigate to points of interest within the current Population Pyramid');
  });
});
