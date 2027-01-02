/**
 * A Google `ScatterChart` draws every data column after the first as a series
 * of its own, named by its column label in the legend. Only the first was
 * read: the others were on the chart and nowhere in what a reader was told.
 *
 * Several series are one `point` layer whose points name their series in
 * `zGroup`, with the legend's order in `scatterGroups.levels`. The layer has
 * one selector, resolved in document order, so its points are listed in the
 * order Google draws the circles -- series by series, each in row order --
 * and the pairing is checked against the drawn chart before it ships.
 */
import type {
  GoogleBoundingBox,
  GoogleChart,
  GoogleDataTable,
} from '@adapters/google-charts/types';
import type { MaidrLayer } from '@type/grammar';
import { createMaidrFromGoogleChart } from '@adapters/google-charts/converters';
import { afterAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { TraceType } from '@type/grammar';
import { JSDOM } from 'jsdom';

const SVG_NS = 'http://www.w3.org/2000/svg';

type Cell = number | string | null;

/** Depth against temperature at three stations, a column per survey team. */
const SURVEYS: Cell[][] = [
  [1, 16, 15],
  [2, 14, null],
  [3, null, 11],
];

function table(rows: Cell[][], labels: string[], roles: string[] = []): GoogleDataTable {
  return {
    getNumberOfRows: () => rows.length,
    getNumberOfColumns: () => labels.length,
    getValue: (r: number, c: number) => rows[r][c],
    getFormattedValue: (r: number, c: number) => String(rows[r][c] ?? ''),
    getColumnLabel: (c: number) => labels[c],
    getColumnType: () => 'number',
    getColumnRole: (c: number) => roles[c] ?? '',
  } as unknown as GoogleDataTable;
}

/** Where the fake layout puts the marker of one series' row. */
function pointBox(series: number, row: number): GoogleBoundingBox {
  return { left: 20 + row * 30, top: 40 + series * 50, width: 6, height: 6 };
}

/** A chart whose layout names each marker `point#<series>#<row>`. */
function chartDrawing(): GoogleChart {
  return {
    getSelection: () => [],
    setSelection: () => {},
    getChartLayoutInterface: () => ({
      getBoundingBox: (id) => {
        const match = /^point#(\d+)#(\d+)$/.exec(id);
        return match ? pointBox(Number(match[1]), Number(match[2])) : null;
      },
      getXLocation: value => Number(value),
      getYLocation: value => Number(value),
    }),
  };
}

/**
 * A rendered scatter with one circle per `[series, row]`, in document order.
 *
 * @param drawn - The marker each circle is, in the order they are drawn
 * @returns The container
 */
function containerDrawing(drawn: [number, number][]): HTMLElement {
  const dom = new JSDOM('<!doctype html><body><div id="surveys"></div></body>');
  const doc = dom.window.document;
  const container = doc.getElementById('surveys') as HTMLElement;
  const svg = doc.createElementNS(SVG_NS, 'svg');
  container.appendChild(svg);
  for (const [series, row] of drawn) {
    const box = pointBox(series, row);
    const circle = doc.createElementNS(SVG_NS, 'circle');
    circle.setAttribute('cx', `${box.left + box.width / 2}`);
    circle.setAttribute('cy', `${box.top + box.height / 2}`);
    circle.setAttribute('data-mark', `${series}:${row}`);
    svg.appendChild(circle);
  }
  return container;
}

/** The circles Google draws for {@link SURVEYS}: series by series, in row order. */
const DRAWN: [number, number][] = [[0, 0], [0, 1], [1, 0], [1, 2]];

function build(
  dt: GoogleDataTable,
  drawn: [number, number][] = DRAWN,
): { layers: MaidrLayer[]; container: HTMLElement } {
  const container = containerDrawing(drawn);
  const maidr = createMaidrFromGoogleChart(chartDrawing(), dt, container, { chartType: 'ScatterChart' });
  return { layers: maidr.subplots[0][0].layers, container };
}

const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

beforeEach(() => {
  warnSpy.mockClear();
});

afterAll(() => {
  warnSpy.mockRestore();
});

describe('a google scatter with a series per category', () => {
  it('is one layer naming each point\'s series, in legend order', () => {
    const { layers } = build(table(SURVEYS, ['Station', 'Bay', 'Cape']));

    expect(layers).toHaveLength(1);
    expect(layers[0].type).toBe(TraceType.SCATTER);
    expect(layers[0].scatterGroups).toEqual({ levels: ['Bay', 'Cape'] });
    // A row with no value for a series draws no circle for it.
    expect(layers[0].data).toEqual([
      { x: 1, y: 16, zGroup: 'Bay' },
      { x: 2, y: 14, zGroup: 'Bay' },
      { x: 1, y: 15, zGroup: 'Cape' },
      { x: 3, y: 11, zGroup: 'Cape' },
    ]);
  });

  it('names x after its column and y after no one series', () => {
    const { layers } = build(table(SURVEYS, ['Station', 'Bay', 'Cape']));

    expect(layers[0].axes?.x).toEqual({ label: 'Station' });
    expect((layers[0].axes?.y as { label?: string }).label).toBeUndefined();
    // Nothing measured a third quantity.
    expect(layers[0].axes?.z).toBeUndefined();
  });

  it.each(['date', 'datetime'] as const)('reads a %s domain in dates, across every series', (type) => {
    const dates = SURVEYS.map((_, i) => new Date(2024, 0, type === 'date' ? 15 + i : 15, type === 'datetime' ? i : 0));
    const dt = table(SURVEYS, ['When', 'Bay', 'Cape']);
    dt.getColumnType = c => c === 0 ? type : 'number';
    dt.getValue = (r, c) => c === 0 ? dates[r] : SURVEYS[r][c];
    const { layers } = build(dt);

    expect(layers[0].axes?.x?.label).toBe('When');
    expect(layers[0].axes?.x?.format?.type).toBe('date');
    expect(layers[0].axes?.x?.format?.dateOptions?.hour).toBe(type === 'datetime' ? 'numeric' : undefined);
    expect(layers[0].axes?.y?.format).toBeUndefined();
    expect(layers[0].data).toEqual([
      { x: dates[0].getTime(), y: 16, zGroup: 'Bay' },
      { x: dates[1].getTime(), y: 14, zGroup: 'Bay' },
      { x: dates[0].getTime(), y: 15, zGroup: 'Cape' },
      { x: dates[2].getTime(), y: 11, zGroup: 'Cape' },
    ]);
  });

  it('reads the values in dates when the series hold them, naming y after none', () => {
    const rows = [[1, new Date(2024, 0, 15), new Date(2024, 0, 16)]];
    const dt = table([[1, null, null]], ['Station', 'Bay', 'Cape']);
    dt.getColumnType = c => c === 0 ? 'number' : 'date';
    dt.getValue = (r, c) => rows[r][c];
    const { layers } = build(dt, [[0, 0], [1, 0]]);

    expect(layers[0].axes?.x).toEqual({ label: 'Station' });
    expect(layers[0].axes?.y?.format).toEqual({ type: 'date' });
    expect(layers[0].axes?.y?.label).toBeUndefined();
  });

  it('leaves y without a date format when only some of the series hold dates', () => {
    const dt = table([[1, null, 5]], ['Station', 'Bay', 'Cape']);
    dt.getColumnType = c => c === 1 ? 'date' : 'number';
    dt.getValue = (r, c) => [1, new Date(2024, 0, 15), 5][c];
    const { layers } = build(dt, [[0, 0], [1, 0]]);

    expect(layers[0].axes?.y?.format).toBeUndefined();
  });

  it('pairs the n-th point with the n-th circle its selector matches', () => {
    const { layers, container } = build(table(SURVEYS, ['Station', 'Bay', 'Cape']));

    const marks = Array.from(container.ownerDocument.querySelectorAll(String(layers[0].selectors)));

    expect(marks.map(mark => mark.getAttribute('data-mark'))).toEqual(['0:0', '0:1', '1:0', '1:2']);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('counts the series over the data columns, past a tooltip column', () => {
    const rows: Cell[][] = [[1, 16, 'calm', 15], [2, 14, 'windy', 12]];
    const { layers, container } = build(
      table(rows, ['Station', 'Bay', '', 'Cape'], ['', '', 'tooltip', '']),
      [[0, 0], [0, 1], [1, 0], [1, 1]],
    );

    const marks = Array.from(container.ownerDocument.querySelectorAll(String(layers[0].selectors)));

    expect(layers[0].scatterGroups?.levels).toEqual(['Bay', 'Cape']);
    expect(marks.map(mark => mark.getAttribute('data-mark'))).toEqual(['0:0', '0:1', '1:0', '1:1']);
  });

  it('withdraws the highlight when the circles are drawn in another order', () => {
    // Drawn row by row instead: every point finds a circle, and the selector
    // would still pair the second point with the third circle.
    const { layers, container } = build(
      table(SURVEYS, ['Station', 'Bay', 'Cape']),
      [[0, 0], [1, 0], [0, 1], [1, 2]],
    );

    expect(layers[0].selectors).toBeUndefined();
    expect(container.querySelectorAll('[data-maidr-point]')).toHaveLength(0);
    // The reading is kept; only the outline is lost.
    expect(layers[0].data).toHaveLength(4);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('order mismatch'));
  });
});

describe('a google scatter that is not read as categories', () => {
  it('reads one series as it always was, with no category', () => {
    const { layers } = build(table([[1, 16], [2, 14]], ['Station', 'Temperature']), [[0, 0], [0, 1]]);

    expect(layers[0].scatterGroups).toBeUndefined();
    expect(layers[0].data).toEqual([{ x: 1, y: 16 }, { x: 2, y: 14 }]);
    expect(layers[0].axes?.y).toEqual({ label: 'Temperature' });
  });

  it('keeps the first series alone, and says so, when the series share a label', () => {
    const rows: Cell[][] = [[1, 16, 15], [2, 14, 12]];
    const { layers } = build(table(rows, ['Station', 'Team', 'Team']), [[0, 0], [0, 1], [1, 0], [1, 1]]);

    expect(layers[0].scatterGroups).toBeUndefined();
    expect(layers[0].data).toEqual([{ x: 1, y: 16 }, { x: 2, y: 14 }]);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Only the first series is read'));
  });

  it('keeps the first series alone when a series column has no label', () => {
    const rows: Cell[][] = [[1, 16, 15], [2, 14, 12]];
    const { layers } = build(table(rows, ['Station', 'Bay', '']), [[0, 0], [0, 1], [1, 0], [1, 1]]);

    expect(layers[0].scatterGroups).toBeUndefined();
    expect(layers[0].data).toHaveLength(2);
  });
});
