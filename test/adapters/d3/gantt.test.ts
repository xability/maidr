import type { GanttData } from '@type/grammar';
import { bindD3Gantt } from '@adapters/d3/binders/gantt';
import { afterEach, describe, expect, jest, test } from '@jest/globals';
import { GanttTrace } from '@model/gantt';
import { Figure } from '@model/plot';
import { Orientation, TraceType } from '@type/grammar';
import { FormatUtil } from '@util/format';
import { resolveSubplotLayout } from '@util/subplotLayout';
import { JSDOM } from 'jsdom';
import { withPageDocument } from './pageDocument';

/**
 * Builds an SVG holding one `rect.task` per datum, the way
 * `selectAll('rect.task').data(intervals).join('rect')` would leave it.
 */
function buildGanttSvg(intervals: unknown[]): SVGElement {
  const dom = new JSDOM(`<!doctype html><svg xmlns="http://www.w3.org/2000/svg" id="gt-svg"></svg>`);
  const doc = dom.window.document;
  const svg = doc.querySelector('svg') as unknown as SVGElement;
  for (const datum of intervals) {
    const rect = doc.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('class', 'task');
    (rect as unknown as { __data__: unknown }).__data__ = datum;
    svg.appendChild(rect);
  }
  return svg;
}

/**
 * A schedule whose rects are NOT drawn lane by lane — the ordinary result of
 * one flat `.data(rows)` join over rows sorted by start date.
 */
const INTERLEAVED = [
  { x: 'Design', start: 0, end: 30, label: 'Wireframes' },
  { x: 'Build', start: 30, end: 100, label: 'Implementation' },
  { x: 'Design', start: 60, end: 75, label: 'Revisions' },
  { x: 'Review', start: 75, end: 90 },
];

afterEach(() => {
  jest.restoreAllMocks();
});

/** Nine to one on 15 January, the reader's own, as four tasks of an hour. */
const HOURLY = [9, 10, 11, 12].map(hour => ({
  x: hour % 2 === 0 ? 'Build' : 'Design',
  start: new Date(2024, 0, 15, hour),
  end: new Date(2024, 0, 15, hour + 1),
}));

/** 15 to 18 January, the reader's own, as three tasks of a day. */
const DAILY = [15, 16, 17].map(day => ({
  x: day % 2 === 0 ? 'Build' : 'Design',
  start: new Date(2024, 0, day),
  end: new Date(2024, 0, day + 1),
}));

/** What the reader hears for an interval's two ends on one axis. */
function readEnds(data: GanttData, format: Parameters<typeof FormatUtil.resolveFormat>[0]): string[] {
  const point = data.points[0][0];
  const formatter = FormatUtil.resolveFormat(format);
  return [formatter(point.start), formatter(point.end)];
}

describe('bindD3Gantt', () => {
  test('nests the intervals by lane rather than by DOM order', () => {
    const svg = buildGanttSvg(INTERLEAVED);

    const result = bindD3Gantt(svg, {
      selector: 'rect.task',
      title: 'Project Schedule',
      axes: { x: 'Day', y: 'Phase' },
      unit: 'days',
    });

    expect(result.layer.type).toBe(TraceType.GANTT);
    const data = result.layer.data as GanttData;
    expect(data.points).toEqual([
      [
        { x: 'Design', start: 0, end: 30, label: 'Wireframes' },
        { x: 'Design', start: 60, end: 75, label: 'Revisions' },
      ],
      [{ x: 'Build', start: 30, end: 100, label: 'Implementation' }],
      [{ x: 'Review', start: 75, end: 90 }],
    ]);
    expect(data.unit).toBe('days');
  });

  test('keeps a declared empty lane, which the DOM cannot carry', () => {
    // A lane with nothing booked has no element at all, and an empty row is a
    // real statement about a schedule — so it can only come from config.
    const svg = buildGanttSvg(INTERLEAVED);

    const result = bindD3Gantt(svg, {
      selector: 'rect.task',
      lanes: ['Design', 'Build', 'Review', 'Launch'],
    });

    const data = result.layer.data as GanttData;
    expect(data.points).toHaveLength(4);
    expect(data.points[3]).toEqual([]);
    expect(data.lanes).toEqual(['Design', 'Build', 'Review', 'Launch']);
  });

  test('appends a lane the chart drew and the config did not declare', () => {
    const svg = buildGanttSvg(INTERLEAVED);

    const result = bindD3Gantt(svg, {
      selector: 'rect.task',
      lanes: ['Design', 'Launch'],
    });

    const data = result.layer.data as GanttData;
    // Declared order first, then whatever was drawn — and the names stay
    // positional with `points`, which is what the trace reads them by.
    expect(data.lanes).toEqual(['Design', 'Launch', 'Build', 'Review']);
    expect(data.points[1]).toEqual([]);
    expect(data.points[2]).toEqual([{ x: 'Build', start: 30, end: 100, label: 'Implementation' }]);
  });

  test('coerces dates to epoch milliseconds so lengths can be measured', () => {
    const svg = buildGanttSvg([
      { x: 'Design', start: new Date('2024-01-01T00:00:00Z'), end: new Date('2024-01-08T00:00:00Z') },
      { x: 'Build', start: '2024-01-08T00:00:00Z', end: '2024-02-01T00:00:00Z' },
    ]);

    const result = bindD3Gantt(svg, { selector: 'rect.task' });

    const data = result.layer.data as GanttData;
    expect(data.points[0][0]).toEqual({
      x: 'Design',
      start: Date.parse('2024-01-01T00:00:00Z'),
      end: Date.parse('2024-01-08T00:00:00Z'),
    });
    expect(data.points[1][0].start).toBe(Date.parse('2024-01-08T00:00:00Z'));
  });

  test('counts a length between dates in milliseconds', () => {
    // A one-hour task was read "Length is 3,600,000": the ends are epoch
    // milliseconds, and nothing told the trace that a length is a span of time.
    const svg = buildGanttSvg([
      { x: 'Design', start: new Date(2024, 0, 15, 9), end: new Date(2024, 0, 15, 10) },
      { x: 'Build', start: '2024-01-15T10:00', end: '2024-01-15T11:00' },
    ]);

    const result = bindD3Gantt(svg, { selector: 'rect.task', format: { type: 'date' } });

    expect((result.layer.data as GanttData).unit).toBe('ms');
  });

  test('counts in milliseconds when the ends are date strings alone', () => {
    const svg = buildGanttSvg([{ x: 'Build', start: '2024-01-15T10:00', end: '2024-01-15T11:00' }]);

    const result = bindD3Gantt(svg, { selector: 'rect.task' });

    expect((result.layer.data as GanttData).unit).toBe('ms');
  });

  test('counts in milliseconds when epoch numbers are declared dates', () => {
    const svg = buildGanttSvg([{ x: 'Design', start: 1705330800000, end: 1705334400000 }]);

    const result = bindD3Gantt(svg, {
      selector: 'rect.task',
      axes: { x: { label: 'When', format: { type: 'date' } }, y: 'Phase' },
    });

    expect((result.layer.data as GanttData).unit).toBe('ms');
  });

  test('names no unit for a schedule of plain numbers', () => {
    const svg = buildGanttSvg(INTERLEAVED);

    const result = bindD3Gantt(svg, { selector: 'rect.task' });

    expect((result.layer.data as GanttData).unit).toBeUndefined();
  });

  test('keeps the unit the chart names over plain numbers', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const svg = buildGanttSvg(INTERLEAVED);

    const result = bindD3Gantt(svg, { selector: 'rect.task', unit: 'days' });

    expect((result.layer.data as GanttData).unit).toBe('days');
    expect(warn).not.toHaveBeenCalled();
  });

  test('reads a length between dates as time, and warns once, when the chart names a unit', () => {
    // `unit: 'days'` over Date ends counted milliseconds as days: "Length is
    // 86,400,000 days" for a task of one day.
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const svg = buildGanttSvg(DAILY);

    const result = bindD3Gantt(svg, { selector: 'rect.task', unit: 'days' });

    expect((result.layer.data as GanttData).unit).toBe('ms');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatch(/unit "days" is ignored because the ends are dates/);
  });

  test('ignores a unit, with a warning, over epoch numbers declared dates', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const svg = buildGanttSvg([{ x: 'Design', start: 1705330800000, end: 1705417200000 }]);

    const result = bindD3Gantt(svg, {
      selector: 'rect.task',
      axes: { x: { label: 'When', format: { type: 'date' } }, y: 'Phase' },
      unit: 'days',
    });

    expect((result.layer.data as GanttData).unit).toBe('ms');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test('takes `unit: \'ms\'` over dates without a warning', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const svg = buildGanttSvg(DAILY);

    const result = bindD3Gantt(svg, { selector: 'rect.task', unit: 'ms' });

    expect((result.layer.data as GanttData).unit).toBe('ms');
    expect(warn).not.toHaveBeenCalled();
  });

  test('reads Date ends as dates without a format', () => {
    // With no `format` the ends were announced as epoch milliseconds: "When
    // is 1,705,330,800,000 through 1,705,334,400,000".
    const svg = buildGanttSvg(HOURLY);

    const result = bindD3Gantt(svg, { selector: 'rect.task', axes: { x: 'When', y: 'Phase' } });

    const format = result.layer.axes?.x?.format;
    expect(format?.type).toBe('date');
    expect(result.layer.axes?.y).toEqual({ label: 'Phase' });
    expect(readEnds(result.layer.data as GanttData, format)).toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM']);
  });

  test('reads Date ends a day apart as days', () => {
    const svg = buildGanttSvg(DAILY);

    const result = bindD3Gantt(svg, { selector: 'rect.task', axes: { x: 'When', y: 'Phase' } });

    expect(result.layer.axes?.x).toEqual({ label: 'When', format: { type: 'date' } });
    expect(readEnds(result.layer.data as GanttData, result.layer.axes?.x?.format)).toEqual(['1/15/2024', '1/16/2024']);
  });

  test('reads date-string ends as dates without axes', () => {
    const svg = buildGanttSvg([{ x: 'Build', start: '2024-01-15T10:00', end: '2024-01-15T11:00' }]);

    const result = bindD3Gantt(svg, { selector: 'rect.task' });

    expect(result.layer.axes?.x?.format?.type).toBe('date');
  });

  test('puts the date format on y for a schedule drawn as columns', () => {
    const svg = buildGanttSvg(DAILY);

    const result = bindD3Gantt(svg, {
      selector: 'rect.task',
      axes: { x: 'Phase', y: 'When' },
      orientation: Orientation.VERTICAL,
    });

    expect(result.layer.axes?.x).toEqual({ label: 'Phase' });
    expect(result.layer.axes?.y).toEqual({ label: 'When', format: { type: 'date' } });
  });

  test('keeps a date format the chart declared', () => {
    const svg = buildGanttSvg(DAILY);
    const utc = { type: 'date', dateOptions: { timeZone: 'UTC' } } as const;

    const result = bindD3Gantt(svg, { selector: 'rect.task', axes: { x: 'When', y: 'Phase' }, format: utc });

    expect(result.layer.axes?.x?.format).toEqual(utc);
  });

  test('adds no date format to a schedule of plain numbers', () => {
    const svg = buildGanttSvg(INTERLEAVED);

    const result = bindD3Gantt(svg, { selector: 'rect.task', axes: { x: 'Day', y: 'Phase' } });

    expect(result.layer.axes?.x).toEqual({ label: 'Day' });
  });

  test('says what to do when an end is neither a number nor a date', () => {
    const svg = buildGanttSvg([{ x: 'Design', start: 'soon', end: 30 }]);

    expect(() => bindD3Gantt(svg, { selector: 'rect.task' }))
      .toThrow(/neither a number nor a parsable date/);
  });

  test('leaves an interval unlabelled when the lane already names it', () => {
    const svg = buildGanttSvg([{ label: 'Design', start: 0, end: 30 }]);

    const result = bindD3Gantt(svg, { selector: 'rect.task' });

    const data = result.layer.data as GanttData;
    expect(data.points[0][0]).toEqual({ x: 'Design', start: 0, end: 30 });
  });

  test('emits one selector per interval, in the payload\'s lane order', () => {
    const svg = buildGanttSvg(INTERLEAVED);

    const result = bindD3Gantt(svg, { selector: 'rect.task' });

    // The trace slices a FLAT element list lane by lane, so a bare selector
    // resolving in DOM order would hand Design the Build rect — and the count
    // would still match, so nothing would look wrong.
    const selectors = result.layer.selectors as string[];
    expect(selectors).toHaveLength(4);
    const labels = selectors.map((one) => {
      const element = svg.ownerDocument.querySelector(one);
      const datum = (element as unknown as { __data__: { label?: string; x: string } }).__data__;
      return datum.label ?? datum.x;
    });
    expect(labels).toEqual(['Wireframes', 'Revisions', 'Implementation', 'Review']);
  });

  test('defaults to the orientation a schedule is drawn in', () => {
    const svg = buildGanttSvg(INTERLEAVED);

    const result = bindD3Gantt(svg, { selector: 'rect.task' });

    // Bars run left to right, which puts the axis on x and the lanes on y.
    expect(result.layer.orientation).toBe(Orientation.HORIZONTAL);
  });

  test('throws an actionable error when the selector matches no intervals', () => {
    const svg = buildGanttSvg(INTERLEAVED);

    expect(() => bindD3Gantt(svg, { selector: 'rect.bar' })).toThrow(/gantt interval/);
  });
});

describe('core-model integration', () => {
  test('the emitted layer constructs a navigable Figure', () => {
    const svg = buildGanttSvg(INTERLEAVED);
    const result = bindD3Gantt(svg, {
      selector: 'rect.task',
      title: 'Project Schedule',
      axes: { x: 'Day', y: 'Phase' },
      lanes: ['Design', 'Build', 'Review', 'Launch'],
      unit: 'days',
    });

    withPageDocument(svg, () => {
      const figure = new Figure(result.maidr);
      figure.applyLayout(resolveSubplotLayout(figure.subplots));

      expect(figure.state.empty).toBe(false);
      expect(figure.subplots[0][0].traceTypes).toEqual([TraceType.GANTT]);
    });
  });

  test('a task of one hour on a date axis reads as one hour', () => {
    const svg = buildGanttSvg([
      { x: 'Design', start: new Date(2024, 0, 15, 9), end: new Date(2024, 0, 15, 10) },
    ]);
    const result = bindD3Gantt(svg, {
      selector: 'rect.task',
      axes: { x: 'When', y: 'Phase' },
      format: { type: 'date' },
    });

    withPageDocument(svg, () => {
      const trace = new GanttTrace(result.layer);
      trace.moveToIndex(0, 0);
      const state = trace.state;

      expect(state.empty ? undefined : state.text.z?.value).toBe('1 hour');
    });
  });

  test('a task of one day with `unit: \'days\'` reads as one day', () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const svg = buildGanttSvg(DAILY);
    const result = bindD3Gantt(svg, {
      selector: 'rect.task',
      axes: { x: 'When', y: 'Phase' },
      unit: 'days',
    });

    withPageDocument(svg, () => {
      const trace = new GanttTrace(result.layer);
      trace.moveToIndex(0, 0);
      const state = trace.state;

      expect(state.empty ? undefined : state.text.z?.value).toBe('1 day');
    });
  });
});
