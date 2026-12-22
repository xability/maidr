import type { NotificationService } from '@service/notification';
import type { MaidrLayer, ScatterPoint } from '@type/grammar';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { ScatterTrace } from '@model/scatter';
import { FormatterService } from '@service/formatter';
import { TextService } from '@service/text';
import { TraceType } from '@type/grammar';
import { setLocale } from '@util/i18n';
import '../../src/locale/all';

const traces: ScatterTrace[] = [];
function setup(data: ScatterPoint[], shortcut?: () => string | undefined): { trace: ScatterTrace; text: TextService } {
  const layer: MaidrLayer = {
    id: 'points',
    type: TraceType.SCATTER,
    axes: {
      x: { label: 'X', min: 0, max: 10, tickStep: 5, format: { type: 'fixed', decimals: 1 } },
      y: { label: 'Y', min: 0, max: 10, tickStep: 5, format: { type: 'fixed', decimals: 2 } },
      z: { label: 'Depth' },
    },
    data,
  };
  const formatter = new FormatterService({ id: 'chart', subplots: [[{ layers: [layer] }]] });
  const text = new TextService({ notify: jest.fn() } as unknown as NotificationService, formatter, shortcut);
  const trace = new ScatterTrace(layer);
  traces.push(trace);
  trace.moveOnce('FORWARD');
  return { trace, text };
}

afterEach(() => {
  traces.splice(0).forEach(trace => trace.dispose());
  setLocale('en');
});

describe('scatter group readings', () => {
  it('bounds a long column and a dense cell in both modes without reading every depth', () => {
    const { trace, text } = setup(Array.from({ length: 1000 }, (_, i) => ({
      x: 1,
      y: (i % 4) + 1,
      z: i,
    })));

    expect(text.format(trace.state)).toBe('X is 1.0, 1000 points, Y is 1.00 through 4.00. Press Enter to explore individual points.');
    text.toggle();
    expect(text.format(trace.state)).toBe('1.0, 1000 points, 1.00 through 4.00');
    trace.setGridMode(true);
    expect(text.format(trace.state)).toBe('Cell [1,1], 1000 points, 0.0 through 5.0, 0.00 through 5.00');
    const verbose = setup(Array.from({ length: 4 }, (_, i) => ({ x: 1, y: i })));
    verbose.trace.setGridMode(true);
    expect(verbose.text.format(verbose.trace.state)).toBe('Cell [1,1], 4 points, X is 0.0 through 5.0, Y is 0.00 through 5.00. Press Enter to explore individual points.');
  });

  it('names the point chosen from the object list when it lands on its grid cell, in both modes', () => {
    const { trace, text } = setup([{ x: 1, y: 2, label: 'Ada' }, { x: 7, y: 8, label: 'Bo' }]);
    trace.setGridMode(true);
    const key = trace.getObjectList()!.objects.find(object => object.label === 'Bo')!.key;
    const readings: string[] = [];
    trace.addObserver({ update: (state) => {
      readings.push(text.format(state));
      text.toggle();
      readings.push(text.format(state));
    } });

    trace.moveToObject(key);

    expect(readings).toHaveLength(2);
    expect(readings[0]).toMatch(/^Cell \[\d,\d\], .*Bo, X is/);
    expect(readings[1]).toMatch(/^Cell \[\d,\d\], Bo, /);
  });

  it('preserves short readings and gives the row anchor and extent their own axis formats', () => {
    const { trace, text } = setup([4, 2, 1, 3].map(x => ({ x, y: 2.25 })));
    expect(text.format(trace.state)).toBe('X is 1.0, Y is 2.25');

    trace.moveOnce('UPWARD');
    expect(text.format(trace.state)).toContain('Y is 2.25, 4 points, X is 1.0 through 4.0');
    trace.enterGridCell();
    expect(text.format(trace.state)).toContain('Point 1 of 4, Y is 2.25, X is 1.0');
    trace.moveCellPointRight();
    expect(text.format(trace.state)).toBe('Point 2 of 4, Y is 2.25, X is 2.0');
  });

  it('keeps names and z paired at identical coordinates, including in terse mode', () => {
    const { trace, text } = setup(['Birch', 'Cedar', 'Pine', 'Elm'].map((label, i) => ({
      x: 1,
      y: 2,
      label,
      z: i + 1,
    })));
    expect(text.format(trace.state)).toContain('4 points, Y is 2.00. Press Enter');

    trace.enterGridCell();
    expect(text.format(trace.state)).toContain('Escape');
    text.toggle();
    expect(text.format(trace.state)).toBe('1 of 4, 1.0, 2.00, 1, Birch');
    trace.moveCellPointRight();
    expect(text.format(trace.state)).toBe('2 of 4, 1.0, 2.00, 2, Cedar');
  });

  it('reads Korean instructions, updated shortcuts and categories without inventing an axis range', () => {
    setLocale('ko');
    let shortcut: string | undefined;
    const { trace, text } = setup(['봄', '여름', '가을', '겨울'].map((yLabel, i) => ({
      x: 1,
      y: i + 1,
      yLabel,
    })), () => shortcut);
    const overview = text.format(trace.state);
    expect(overview).toContain('점 4개');
    expect(overview).toContain('엔터 키');
    expect(overview).not.toContain('부터');
    shortcut = 'shift + i';
    expect(text.format(trace.state)).toContain('shift + i 키');

    trace.enterGridCell();
    expect(text.format(trace.state)).toContain('점 4개 중 1번째');
    expect(text.format(trace.state)).toContain('봄');
    trace.moveCellPointRight();
    expect(text.format(trace.state)).toContain('여름');
  });

  it('does not change the complete coordinate list for a cell of three points or fewer', () => {
    const { trace, text } = setup([{ x: 1, y: 2 }, { x: 1, y: 3 }, { x: 1, y: 4 }]);
    expect(text.format(trace.state)).toBe('X is 1.0, Y are 2.00, 3.00, 4.00');
    trace.setGridMode(true);
    expect(text.format(trace.state)).toContain('points are: (1.0, 2.00), (1.0, 3.00), (1.0, 4.00)');
  });
});
