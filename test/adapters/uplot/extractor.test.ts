/**
 * @jest-environment jsdom
 */

import type { UPlotSeries } from '@adapters/uplot/types';
import type { BarPoint, LinePoint, PercentileBandPoint, PrCurvePoint, ScatterPoint, SegmentedPoint } from '@type/grammar';
import { extractUPlotData, inferSeriesKind } from '@adapters/uplot/extractor';
import { planStream } from '@adapters/uplot/live';
import { Orientation, TraceType } from '@type/grammar';
import { FormatUtil } from '@util/format';
import { BAR_PATHS, fakeUPlot, LINE_PATHS, POINT_PATHS } from './helpers';

/**
 * The uPlot extractor: what a live instance is read as.
 *
 * uPlot writes down neither what a series draws nor what unit its time scale
 * counts in, so both are inferred -- the kind from the path cache uPlot's own
 * builders leave on a series after drawing, the unit from the size of the
 * timestamps. These tests pin those inferences, the overrides that exist for
 * when they are wrong, and the layer shape each kind produces.
 */

function layersOf(u: ReturnType<typeof fakeUPlot>, options = {}) {
  return extractUPlotData(u, 'chart', options).maidr.subplots[0][0].layers;
}

describe('aligned line series', () => {
  it('reads series sharing a y scale as one line layer with a row per series', () => {
    const u = fakeUPlot({
      data: [[1, 2, 3], [10, null, 30], [5, 6, 7]],
      series: [{}, { label: 'CPU', _paths: LINE_PATHS }, { label: 'Memory', _paths: LINE_PATHS }],
    });
    const { maidr, sources } = extractUPlotData(u, 'chart');
    const layers = maidr.subplots[0][0].layers;

    expect(layers).toHaveLength(1);
    expect(layers[0].id).toBe('line-y');
    expect(layers[0].type).toBe(TraceType.LINE);
    const rows = layers[0].data as LinePoint[][];
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual([
      { x: 1, y: 10, z: 'CPU' },
      { x: 2, y: null, z: 'CPU' },
      { x: 3, y: 30, z: 'CPU' },
    ]);
    expect(rows[1].map(p => p.z)).toEqual(['Memory', 'Memory', 'Memory']);
    expect(sources.get('line-y')).toEqual({
      kind: 'line',
      seriesIdxs: [1, 2],
      sourceIdxs: [[0, 1, 2], [0, 1, 2]],
      xScale: 'x',
      yScale: 'y',
    });
    expect(maidr.live).toBe(true);
  });

  it('names an unlabelled series by its index', () => {
    const u = fakeUPlot({ data: [[1], [2]], series: [{}, {}] });
    const rows = layersOf(u)[0].data as LinePoint[][];
    expect(rows[0][0].z).toBe('Series 1');
  });

  it('reads two y scales as two line layers, in series order', () => {
    const u = fakeUPlot({
      data: [[1, 2], [10, 20], [0.5, 0.6], [30, 40]],
      series: [
        {},
        { label: 'Load', scale: 'y', _paths: LINE_PATHS },
        { label: 'Ratio', scale: 'ratio', _paths: LINE_PATHS },
        { label: 'Load 2', scale: 'y', _paths: LINE_PATHS },
      ],
      axes: [{ scale: 'x' }, { scale: 'y', label: 'Load' }, { scale: 'ratio', label: 'Ratio' }],
    });
    const layers = layersOf(u);
    expect(layers.map(l => l.id)).toEqual(['line-y', 'line-ratio']);
    expect((layers[0].data as LinePoint[][]).length).toBe(2);
    expect((layers[1].data as LinePoint[][]).length).toBe(1);
    expect(layers[0].axes?.y).toEqual({ label: 'Load' });
    expect(layers[1].axes?.y).toEqual({ label: 'Ratio' });
  });

  it('labels a shared scale\'s y axis generically when the axis has no label', () => {
    const u = fakeUPlot({
      data: [[1], [1], [2]],
      series: [{}, { label: 'A' }, { label: 'B' }],
    });
    expect(layersOf(u)[0].axes?.y).toEqual({ label: 'Value' });
  });

  it('labels a single series\' y axis with the series label', () => {
    const u = fakeUPlot({ data: [[1], [1]], series: [{}, { label: 'A' }] });
    expect(layersOf(u)[0].axes?.y).toEqual({ label: 'A' });
  });
});

describe('series kind inference', () => {
  it('reads flags 0 as bars', () => {
    const u = fakeUPlot({
      data: [[1, 2, 3], [4, null, 6]],
      series: [{}, { label: 'Sales', _paths: BAR_PATHS }],
    });
    const { maidr, sources } = extractUPlotData(u, 'chart');
    const layer = maidr.subplots[0][0].layers[0];
    expect(layer.id).toBe('bar-1');
    expect(layer.type).toBe(TraceType.BAR);
    expect(layer.name).toBe('Sales');
    expect(layer.orientation).toBeUndefined();
    // A null bar is left out, and the source indices skip it.
    expect(layer.data as BarPoint[]).toEqual([{ x: 1, y: 4 }, { x: 3, y: 6 }]);
    expect(sources.get('bar-1')?.sourceIdxs).toEqual([[0, 2]]);
  });

  it.each([
    ['a null path cache (paths returning nothing)', null],
    ['flags 3 (the points builder)', POINT_PATHS],
  ])('reads %s as scatter', (_name, cache) => {
    const u = fakeUPlot({
      data: [[1, 2, 3], [4, 5, null]],
      series: [{}, { label: 'Dots', _paths: cache }],
    });
    const { maidr, sources } = extractUPlotData(u, 'chart');
    const layer = maidr.subplots[0][0].layers[0];
    expect(layer.id).toBe('scatter-1');
    expect(layer.type).toBe(TraceType.SCATTER);
    expect(layer.data as ScatterPoint[]).toEqual([{ x: 1, y: 4 }, { x: 2, y: 5 }]);
    expect(sources.get('scatter-1')?.sourceIdxs).toEqual([[0, 1]]);
  });

  it.each([
    ['a hidden series', { show: false, _paths: BAR_PATHS }, 1],
    ['a series never drawn', {}, 1],
    ['a chart that has not drawn yet', { _paths: BAR_PATHS }, 0],
    ['an unknown flag', { _paths: { flags: 7 } }, 1],
  ])('defaults %s to line', (_name, series: UPlotSeries, status) => {
    const u = fakeUPlot({ data: [[1], [2]], series: [{}, series], status });
    expect(inferSeriesKind(u, series)).toBe('line');
    expect(layersOf(u)[0].type).toBe(TraceType.LINE);
  });

  it('remembers what a series last drew once it is hidden or its cache is cleared', () => {
    const series: UPlotSeries = { label: 'Sales', _paths: BAR_PATHS };
    const u = fakeUPlot({ data: [[1], [2]], series: [{}, series] });
    expect(inferSeriesKind(u, series)).toBe('bar');

    // Hidden from the legend: uPlot keeps no cache for it.
    series.show = false;
    series._paths = undefined;
    expect(inferSeriesKind(u, series)).toBe('bar');
    expect(layersOf(u)[0].type).toBe(TraceType.BAR);

    // Shown again, before the draw that rebuilds the cache.
    series.show = true;
    expect(inferSeriesKind(u, series)).toBe('bar');

    // A later draw with other paths is what it is now.
    series._paths = POINT_PATHS;
    expect(inferSeriesKind(u, series)).toBe('scatter');
    series._paths = undefined;
    expect(inferSeriesKind(u, series)).toBe('scatter');
  });

  it('remembers each series object on its own', () => {
    const bars: UPlotSeries = { _paths: BAR_PATHS };
    const other: UPlotSeries = { show: false };
    const u = fakeUPlot({ data: [[1], [2], [3]], series: [{}, bars, other] });
    inferSeriesKind(u, bars);
    expect(inferSeriesKind(u, other)).toBe('line');
  });

  it('lets options.series override the inferred kind', () => {
    const u = fakeUPlot({
      data: [[1, 2], [3, 4]],
      series: [{}, { _paths: LINE_PATHS }],
    });
    expect(layersOf(u, { series: { 1: { kind: 'bar' } } })[0].type).toBe(TraceType.BAR);
  });

  it('lets series.maidr override the inferred kind', () => {
    const u = fakeUPlot({
      data: [[1, 2], [3, 4]],
      series: [{}, { _paths: BAR_PATHS, maidr: { kind: 'scatter' } }],
    });
    expect(layersOf(u)[0].type).toBe(TraceType.SCATTER);
  });

  it('prefers options.series over series.maidr', () => {
    const u = fakeUPlot({
      data: [[1, 2], [3, 4], [5, 6]],
      series: [{}, { maidr: false }, { label: 'kept' }],
    });
    const layers = layersOf(u, { series: { 1: { kind: 'bar' } } });
    expect(layers.map(l => l.type)).toEqual([TraceType.BAR, TraceType.LINE]);
  });

  it('leaves out series excluded by options, by exclude, or by maidr: false', () => {
    const u = fakeUPlot({
      data: [[1], [1], [2], [3], [4]],
      series: [{}, { label: 'a' }, { label: 'b', maidr: false }, { label: 'c', maidr: { exclude: true } }, { label: 'd' }],
    });
    const { maidr, sources } = extractUPlotData(u, 'chart', { series: { 1: { exclude: true } } });
    const rows = maidr.subplots[0][0].layers[0].data as LinePoint[][];
    expect(rows.map(r => r[0].z)).toEqual(['d']);
    expect(sources.get('line-y')?.seriesIdxs).toEqual([4]);
  });
});

describe('time scales', () => {
  const DAY_S = 86_400;
  const base = 1_700_000_000; // 2023-11-14, in seconds

  function timeChart(xs: number[]) {
    return fakeUPlot({
      data: [xs, xs.map((_, i) => i)],
      series: [{}, { label: 'v' }],
      scales: { x: { time: true, min: xs[0], max: xs[xs.length - 1] }, y: { min: 0, max: 10, ori: 1 } },
    });
  }

  it('reads seconds and converts them to milliseconds', () => {
    const layer = layersOf(timeChart([base, base + DAY_S]))[0];
    expect((layer.data as LinePoint[][])[0].map(p => p.x)).toEqual([base * 1000, (base + DAY_S) * 1000]);
    expect(layer.axes?.x?.format?.type).toBe('date');
  });

  it('reads milliseconds as they are', () => {
    const ms = base * 1000;
    const layer = layersOf(timeChart([ms, ms + 60_000]))[0];
    expect((layer.data as LinePoint[][])[0].map(p => p.x)).toEqual([ms, ms + 60_000]);
  });

  it('follows msPerUnit over the inference', () => {
    const layer = layersOf(timeChart([10, 20]), { msPerUnit: 1 })[0];
    expect((layer.data as LinePoint[][])[0].map(p => p.x)).toEqual([10, 20]);
    const inferred = layersOf(timeChart([10, 20]))[0];
    expect((inferred.data as LinePoint[][])[0].map(p => p.x)).toEqual([10_000, 20_000]);
  });

  it.each([
    ['day', DAY_S, { year: 'numeric', month: 'short', day: 'numeric' }],
    ['minute', 60, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }],
    ['second', 5, { hour: 'numeric', minute: '2-digit', second: '2-digit' }],
  ])('formats a %s-level series to that granularity', (_name, step, dateOptions) => {
    const layer = layersOf(timeChart([base, base + step, base + 2 * step]))[0];
    expect(layer.axes?.x?.format).toEqual({ type: 'date', dateOptions });
  });

  it('keeps a daily series reading dates across the start of daylight saving time', () => {
    // Midnights in a zone that springs forward are 23 hours apart once a
    // year. One such step made the whole chart read as an hourly one: every
    // day was announced as "Mar 8, 12:00 AM".
    const layer = layersOf(timeChart([base, base + DAY_S, base + 2 * DAY_S - 3600, base + 3 * DAY_S - 3600]))[0];

    expect(layer.axes?.x?.format).toEqual({
      type: 'date',
      dateOptions: { year: 'numeric', month: 'short', day: 'numeric' },
    });
  });

  it('announces the dates in the zone the page says the chart is drawn in', () => {
    // A chart drawn with `tzDate: ts => uPlot.tzDate(new Date(ts * 1e3), 'Etc/UTC')`
    // puts midnight UTC on the day it names. uPlot does not keep `tzDate`,
    // so the page names the zone; unnamed, a reader west of Greenwich heard
    // the day before.
    const midnights = [Date.UTC(2026, 0, 12) / 1000, Date.UTC(2026, 0, 13) / 1000];

    const format = layersOf(timeChart(midnights), { timeZone: 'UTC' })[0].axes?.x?.format;

    expect(format?.dateOptions).toMatchObject({ timeZone: 'UTC', day: 'numeric' });
    expect(midnights.map(s => FormatUtil.resolveFormat(format)(s * 1000)))
      .toEqual(['Jan 12, 2026', 'Jan 13, 2026']);
  });

  it('names no zone when the page names none', () => {
    const format = layersOf(timeChart([base, base + DAY_S]))[0].axes?.x?.format;

    expect(format?.dateOptions).not.toHaveProperty('timeZone');
  });

  describe('a chart whose legend writes its x values', () => {
    /**
     * uPlot's default legend template, `{YYYY}-{MM}-{DD} {h}:{mm}{aa}`, over
     * the fields of a date read in the reader's own zone, or in the one this
     * many minutes ahead of UTC. Like uPlot's own formatter, it writes `--`
     * when it is asked for no point.
     */
    function legend(zone: number | 'local') {
      return (_u: unknown, seconds: number, _series: number, index: number | null): string => {
        if (index === null) {
          return '--';
        }
        const local = zone === 'local';
        const at = new Date(seconds * 1000 + (local ? 0 : zone * 60_000));
        const hours = local ? at.getHours() : at.getUTCHours();
        const two = (n: number): string => String(n).padStart(2, '0');
        return `${local ? at.getFullYear() : at.getUTCFullYear()}-${two((local ? at.getMonth() : at.getUTCMonth()) + 1)}-`
          + `${two(local ? at.getDate() : at.getUTCDate())} ${hours % 12 || 12}:${two(local ? at.getMinutes() : at.getUTCMinutes())}`
          + `${hours < 12 ? 'am' : 'pm'}`;
      };
    }

    function chartWriting(value: unknown, xs: number[]) {
      return fakeUPlot({
        data: [xs, xs.map((_, i) => i)],
        series: [{ value }, { label: 'v' }],
        scales: { x: { time: true, min: xs[0], max: xs[xs.length - 1] }, y: { min: 0, max: 10, ori: 1 } },
      });
    }

    // Noon and midnight UTC, so the 12-hour clock's two twelves are both read.
    const noons = [Date.UTC(2026, 0, 12, 12) / 1000, Date.UTC(2026, 0, 13) / 1000, Date.UTC(2026, 0, 13, 13, 5) / 1000];
    const away = new Date(noons[0] * 1000).getTimezoneOffset() !== 0
      || new Date(noons[1] * 1000).getTimezoneOffset() !== 0;

    it('is read in UTC when the legend writes UTC', () => {
      // `tzDate: ts => uPlot.tzDate(new Date(ts * 1e3), 'Etc/UTC')` is not
      // kept on the instance, but the x series' `value` writes through it.
      const format = layersOf(chartWriting(legend(0), noons))[0].axes?.x?.format;

      // In a zone that is UTC itself there is nothing to tell apart.
      expect(format?.dateOptions?.timeZone).toBe(away ? 'UTC' : undefined);
    });

    it('is read in the reader\'s zone when the legend writes that', () => {
      const format = layersOf(chartWriting(legend('local'), noons))[0].axes?.x?.format;

      expect(format?.dateOptions).not.toHaveProperty('timeZone');
    });

    it('is read in the reader\'s zone when the legend is the page\'s own', () => {
      const own = layersOf(chartWriting(() => 'Monday', noons))[0].axes?.x?.format;
      const throwing = layersOf(chartWriting(() => {
        throw new Error('no');
      }, noons))[0].axes?.x?.format;

      expect(own?.dateOptions).not.toHaveProperty('timeZone');
      expect(throwing?.dateOptions).not.toHaveProperty('timeZone');
    });

    it('is read in the reader\'s zone when a function of the page\'s own writes UTC', () => {
      // A `value` function does not have to go through `tzDate`: the axis of
      // this chart is drawn in the reader's zone whatever its legend says.
      const uplots = legend(0);
      const own = (u: unknown, seconds: number, series: number): string => uplots(u, seconds, series, 0);

      const format = layersOf(chartWriting(own, noons))[0].axes?.x?.format;

      expect(format?.dateOptions).not.toHaveProperty('timeZone');
    });

    it('is read in UTC when only the last point tells UTC from the reader\'s zone', () => {
      // In London, fifteen winter points are on UTC's own clock and the one
      // after the clocks go forward is not. Every zone gets the same answer.
      const winter = Array.from({ length: 15 }, (_, i) => Date.UTC(2026, 1, 1 + i, 12) / 1000);
      const xs = [...winter, Date.UTC(2026, 3, 1, 23, 30) / 1000];
      const apart = xs.some(x => new Date(x * 1000).getTimezoneOffset() !== 0);

      const format = layersOf(chartWriting(legend(0), xs))[0].axes?.x?.format;

      expect(format?.dateOptions?.timeZone).toBe(apart ? 'UTC' : undefined);
    });

    it('asks for the zone when the legend writes neither UTC nor the reader\'s', () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      // Nepal's clock, which no test runner's zone shares.
      const format = layersOf(chartWriting(legend(345), noons))[0].axes?.x?.format;

      expect(format?.dateOptions).not.toHaveProperty('timeZone');
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('timeZone option'));
      warn.mockRestore();
    });

    it('follows the zone the page names over the one it would find', () => {
      const format = layersOf(chartWriting(legend(0), noons), { timeZone: 'Asia/Seoul' })[0].axes?.x?.format;

      expect(format?.dateOptions?.timeZone).toBe('Asia/Seoul');
    });
  });

  it('warns about a zone it does not know and reads in the reader\'s own', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const format = layersOf(timeChart([base, base + DAY_S]), { timeZone: 'Mars/Olympus' })[0].axes?.x?.format;

    expect(format?.dateOptions).not.toHaveProperty('timeZone');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Mars/Olympus'));
    warn.mockRestore();
  });

  it('leaves a numeric x scale unformatted', () => {
    const u = fakeUPlot({ data: [[1, 2], [3, 4]], series: [{}, {}] });
    expect(layersOf(u)[0].axes?.x?.format).toBeUndefined();
  });
});

describe('horizontal bars', () => {
  it('reads a bar series on a vertical x scale as horizontal, with value and category swapped', () => {
    const u = fakeUPlot({
      data: [[1, 2, 3], [10, 20, 30]],
      series: [{}, { label: 'Count', _paths: BAR_PATHS }],
      axes: [{ scale: 'x', label: 'Item' }, { scale: 'y', label: 'Count' }],
      scales: { x: { min: 0, max: 4, ori: 1 }, y: { min: 0, max: 40, ori: 0 } },
    });
    const layer = layersOf(u)[0];
    expect(layer.orientation).toBe(Orientation.HORIZONTAL);
    expect(layer.data as BarPoint[]).toEqual([{ x: 10, y: 1 }, { x: 20, y: 2 }, { x: 30, y: 3 }]);
    expect(layer.axes?.x).toEqual({ label: 'Count' });
    expect(layer.axes?.y).toEqual({ label: 'Item' });
  });

  it.each([
    // A vertical scale runs up the page, the smallest value lowest, unless
    // `dir: -1` turns it round. The overlay draws no mark MAIDR could
    // measure, so Up and Down walk the bars by what this says.
    ['bottom', undefined],
    ['bottom', 1],
    ['top', -1],
  ])('says the first bar is drawn at the %s of a vertical scale whose dir is %s', (end, dir) => {
    const u = fakeUPlot({
      data: [[1, 2, 3], [10, 20, 30]],
      series: [{}, { label: 'Count', _paths: BAR_PATHS }],
      scales: { x: { min: 0, max: 4, ori: 1, ...(dir === undefined ? {} : { dir }) }, y: { min: 0, max: 40, ori: 0 } },
    });

    expect(layersOf(u)[0].firstCategory).toBe(end);
  });
});

describe('faceted mode', () => {
  it('reads the series of mode 2 as one scatter layer, each point naming its series', () => {
    const u = fakeUPlot({
      mode: 2,
      data: [null, [[1, 2, 3], [4, null, 6]], [[7, 8], [9, 10]]],
      series: [
        {},
        { label: 'A', facets: [{ scale: 'x' }, { scale: 'y' }] },
        { label: 'B', facets: [{ scale: 'x' }, { scale: 'y' }] },
      ],
      axes: [{ scale: 'x', label: 'Width' }, { scale: 'y', label: 'Height' }],
    });
    const { maidr, sources } = extractUPlotData(u, 'chart');
    const layers = maidr.subplots[0][0].layers;
    expect(layers.map(l => [l.id, l.type, l.name])).toEqual([['scatter', TraceType.SCATTER, undefined]]);
    expect(layers[0].scatterGroups).toEqual({ levels: ['A', 'B'] });
    // By index in the data, then by series, so points added at the end of
    // every series are added at the end of the layer.
    expect(layers[0].data).toEqual([
      { x: 1, y: 4, zGroup: 'A' },
      { x: 7, y: 9, zGroup: 'B' },
      { x: 8, y: 10, zGroup: 'B' },
      { x: 3, y: 6, zGroup: 'A' },
    ]);
    expect(layers[0].axes).toEqual({ x: { label: 'Width' }, y: { label: 'Height' } });
    expect(sources.get('scatter')).toMatchObject({
      kind: 'scatter',
      seriesIdxs: [1, 2],
      sourceIdxs: [[0, 0, 1, 2]],
      pointSeries: [1, 2, 2, 1],
    });
  });

  it('keeps a layer per series of mode 2 that the legend does not tell apart', () => {
    const u = fakeUPlot({
      mode: 2,
      data: [null, [[1, 2, 3], [4, null, 6]], [[7, 8], [9, 10]]],
      series: [
        {},
        { label: 'A', facets: [{ scale: 'x' }, { scale: 'y' }] },
        { facets: [{ scale: 'x' }, { scale: 'y' }] },
      ],
    });
    const { maidr, sources } = extractUPlotData(u, 'chart');
    const layers = maidr.subplots[0][0].layers;
    expect(layers.map(l => [l.id, l.type, l.name])).toEqual([
      ['scatter-1', TraceType.SCATTER, 'A'],
      ['scatter-2', TraceType.SCATTER, undefined],
    ]);
    expect(layers[0].data).toEqual([{ x: 1, y: 4 }, { x: 3, y: 6 }]);
    expect(layers[0].scatterGroups).toBeUndefined();
    expect(sources.get('scatter-1')?.sourceIdxs).toEqual([[0, 2]]);
    expect(sources.get('scatter-1')?.pointSeries).toBeUndefined();
  });

  it('honours exclusion in mode 2', () => {
    const u = fakeUPlot({
      mode: 2,
      data: [null, [[1], [2]], [[3], [4]]],
      series: [{}, { maidr: false }, {}],
    });
    expect(layersOf(u).map(l => l.id)).toEqual(['scatter-2']);
  });
});

describe('labels', () => {
  it('reads the title from .u-title and axis labels from the axes', () => {
    const u = fakeUPlot({
      title: '  Server load  ',
      data: [[1], [2]],
      series: [{ label: 'Time' }, { label: 'Load' }],
      axes: [{ scale: 'x', label: 'Hour' }, { scale: 'y', label: 'Percent' }],
    });
    const { maidr } = extractUPlotData(u, 'chart');
    expect(maidr.title).toBe('Server load');
    expect(maidr.subplots[0][0].layers[0].axes).toEqual({ x: { label: 'Hour' }, y: { label: 'Percent' } });
  });

  it('names a series in its layer\'s name and leaves the title to the chart', () => {
    // MAIDR reads a layer's title as the chart's: a bar chart titled
    // "Requests per day" was announced as "Title is Requests".
    const u = fakeUPlot({
      title: 'Requests per day',
      data: [[1, 2, 3], [4, 5, 6], [7, 8, 9]],
      series: [{}, { label: 'Requests', _paths: BAR_PATHS }, { label: 'Latency (ms)', _paths: POINT_PATHS }],
    });

    const { maidr } = extractUPlotData(u, 'chart');
    const layers = maidr.subplots[0][0].layers;

    expect(maidr.title).toBe('Requests per day');
    expect(layers.map(layer => [layer.type, layer.name, layer.title])).toEqual([
      [TraceType.BAR, 'Requests', undefined],
      [TraceType.SCATTER, 'Latency (ms)', undefined],
    ]);
  });

  it('falls back to the x series label, then X', () => {
    const labelled = fakeUPlot({ data: [[1], [2]], series: [{ label: 'Time' }, {}] });
    expect(layersOf(labelled)[0].axes?.x).toEqual({ label: 'Time' });
    const bare = fakeUPlot({ data: [[1], [2]], series: [{}, {}] });
    expect(layersOf(bare)[0].axes?.x).toEqual({ label: 'X' });
    expect(extractUPlotData(bare, 'chart').maidr.title).toBeUndefined();
  });

  it('treats uPlot\'s default series labels as no label', () => {
    // uPlot fills an unlabelled series in with 'Value', and the x series of a
    // time scale with 'Time'.
    const u = fakeUPlot({
      data: [[1, 2], [3, 4], [5, 6], [7, 8]],
      series: [{ label: 'Value' }, { label: 'Value' }, { label: 'Value', _paths: BAR_PATHS }, { label: 'Value' }],
    });
    const layers = layersOf(u);
    expect((layers[0].data as LinePoint[][]).map(row => row[0].z)).toEqual(['Series 1', 'Series 3']);
    // The bar series' own layer is left unnamed, so a layer switch says its
    // plot type: "Series 2" is MAIDR's, and uPlot draws "Value" there.
    expect(layers[1]).not.toHaveProperty('name');
    expect(layers[1].axes).toEqual({ x: { label: 'X' }, y: { label: 'Value' } });
  });

  it('names the x axis of a time scale Time when nothing labels it', () => {
    const scales = { x: { time: true, min: 0, max: 10 }, y: { min: 0, max: 10, ori: 1 } };
    const bare = fakeUPlot({ data: [[1, 2], [3, 4]], series: [{}, {}], scales });
    expect(layersOf(bare)[0].axes?.x?.label).toBe('Time');
    const defaulted = fakeUPlot({ data: [[1, 2], [3, 4]], series: [{ label: 'Time' }, {}], scales });
    expect(layersOf(defaulted)[0].axes?.x?.label).toBe('Time');
    const authored = fakeUPlot({ data: [[1, 2], [3, 4]], series: [{ label: 'When' }, {}], scales });
    expect(layersOf(authored)[0].axes?.x?.label).toBe('When');
  });

  it('keeps an x series labelled Time on a numeric scale', () => {
    const u = fakeUPlot({ data: [[1], [2]], series: [{ label: 'Time' }, {}] });
    expect(layersOf(u)[0].axes?.x).toEqual({ label: 'Time' });
  });

  it('prefers the options over everything read from the chart', () => {
    const u = fakeUPlot({
      title: 'From chart',
      data: [[1], [2]],
      series: [{}, { label: 'Load' }],
      axes: [{ scale: 'x', label: 'Hour' }, { scale: 'y', label: 'Percent' }],
    });
    const { maidr } = extractUPlotData(u, 'chart', {
      title: 'T',
      subtitle: 'S',
      caption: 'C',
      xLabel: 'XL',
      yLabel: 'YL',
      live: false,
    });
    expect(maidr).toMatchObject({ id: 'chart', title: 'T', subtitle: 'S', caption: 'C' });
    expect(maidr.live).toBeUndefined();
    expect(maidr.subplots[0][0].layers[0].axes).toEqual({ x: { label: 'XL' }, y: { label: 'YL' } });
  });
});

describe('charts with nothing to read', () => {
  // A dashboard that fills on its first poll is bound before it has data; it
  // reads as a subplot with no layers, and MAIDR announces it as empty.
  it.each([
    ['no x values', [[], []], [{}, {}]],
    ['no y series', [[1, 2]], [{}]],
    ['no data at all', [], [{}, {}]],
  ])('reads %s as a subplot with no layers', (_name, data, series) => {
    const u = fakeUPlot({ data: data as number[][], series });
    const { maidr, sources } = extractUPlotData(u, 'chart');
    expect(maidr.subplots).toEqual([[{ layers: [] }]]);
    expect(sources.size).toBe(0);
    expect(maidr.id).toBe('chart');
  });

  it('reads a chart whose every series is excluded as empty', () => {
    const u = fakeUPlot({ data: [[1], [2]], series: [{}, { maidr: false }] });
    expect(extractUPlotData(u, 'chart').maidr.subplots).toEqual([[{ layers: [] }]]);
  });

  it.each([
    ['bar', BAR_PATHS, 'bar'],
    ['scatter', POINT_PATHS, 'scatter'],
  ])('leaves out a %s series with no readable points', (_name, cache, kind) => {
    const u = fakeUPlot({
      data: [[1, 2], [null, null], [3, 4]],
      series: [{}, { label: 'Gone', _paths: cache }, { label: 'Kept', _paths: cache }],
    });
    const { maidr, sources } = extractUPlotData(u, 'chart');
    expect(maidr.subplots[0][0].layers.map(l => l.id)).toEqual([`${kind}-2`]);
    expect([...sources.keys()]).toEqual([`${kind}-2`]);
  });

  it('keeps a line row whose every value is null', () => {
    const u = fakeUPlot({
      data: [[1, 2], [null, null]],
      series: [{}, { label: 'Quiet', _paths: LINE_PATHS }],
    });
    const layers = layersOf(u);
    expect(layers.map(l => l.id)).toEqual(['line-y']);
    expect(layers[0].data).toEqual([[{ x: 1, y: null, z: 'Quiet' }, { x: 2, y: null, z: 'Quiet' }]]);
  });

  it('leaves out a faceted series with no readable points', () => {
    const u = fakeUPlot({
      mode: 2,
      data: [null, [[1, 2], [null, null]], [[3], [4]]],
      series: [{}, {}, {}],
    });
    expect(layersOf(u).map(l => l.id)).toEqual(['scatter-2']);
  });
});

describe('stacked charts', () => {
  // uPlot draws a stack from running totals: Errors 10/20, Warnings 5/15 on
  // top of them, Info 1/2 on top of those.
  const totals = [[1, 2], [10, 20], [15, 35], [16, 37]];
  const bands = [{ series: [3, 2] }, { series: [2, 1] }];

  function stackedLines() {
    return fakeUPlot({
      data: totals,
      bands,
      series: [
        {},
        { label: 'Errors', _paths: LINE_PATHS },
        { label: 'Warnings', _paths: LINE_PATHS },
        { label: 'Info', _paths: LINE_PATHS },
      ],
    });
  }

  function stackedBars(scales?: Parameters<typeof fakeUPlot>[0]['scales']) {
    return fakeUPlot({
      data: totals,
      bands,
      scales,
      series: [
        {},
        { label: 'Errors', _paths: BAR_PATHS },
        { label: 'Warnings', _paths: BAR_PATHS },
        { label: 'Info', _paths: BAR_PATHS },
      ],
      axes: [{ scale: 'x', label: 'Day' }, { scale: 'y', label: 'Lines' }],
    });
  }

  it('reads each stack on one scale as a layer of its own, with its own total', () => {
    const u = fakeUPlot({
      // Two stacks: A on B, and C on D.
      data: [[1, 2], [1, 2], [4, 6], [10, 20], [15, 30]],
      bands: [{ series: [2, 1] }, { series: [4, 3] }],
      series: [
        {},
        { label: 'A', _paths: BAR_PATHS },
        { label: 'B', _paths: BAR_PATHS },
        { label: 'C', _paths: BAR_PATHS },
        { label: 'D', _paths: BAR_PATHS },
      ],
    });
    const { maidr, sources } = extractUPlotData(u, 'chart', { stacked: true });
    const layers = maidr.subplots[0][0].layers;
    expect(layers.map(l => l.id)).toEqual(['stacked-y', 'stacked-y-3']);
    expect(layers.map(l => (l.data as SegmentedPoint[][]).map(r => r.map(p => p.y)))).toEqual([
      [[1, 2], [3, 4]],
      [[10, 20], [5, 10]],
    ]);
    expect(sources.get('stacked-y-3')?.seriesIdxs).toEqual([3, 4]);
  });

  it('measures a share from the nearest series beneath it that has a reading', () => {
    const u = fakeUPlot({
      data: [[1, 2], [10, 20], [30, null], [40, 60]],
      bands: [{ series: [3, 2] }, { series: [2, 1] }],
      series: [{}, { label: 'Errors', _paths: LINE_PATHS }, { label: 'Warnings', _paths: LINE_PATHS }, { label: 'Info', _paths: LINE_PATHS }],
    });
    const rows = layersOf(u, { stacked: true })[0].data as LinePoint[][];
    // Info at x 2 stands on Errors' 20, not on nothing.
    expect(rows[2].map(p => p.y)).toEqual([10, 40]);
  });

  it('reads banded series at face value -- the running totals -- without stacked', () => {
    const rows = layersOf(stackedLines())[0].data as LinePoint[][];
    expect(rows.map(r => r.map(p => p.y))).toEqual([[10, 20], [15, 35], [16, 37]]);
    const layers = layersOf(stackedBars());
    expect(layers.map(l => l.type)).toEqual([TraceType.BAR, TraceType.BAR, TraceType.BAR]);
    expect(layers.map(l => (l.data as BarPoint[]).map(p => p.y))).toEqual([[10, 20], [15, 35], [16, 37]]);
  });

  it('un-stacks line series into each one\'s own share', () => {
    const layers = layersOf(stackedLines(), { stacked: true });
    expect(layers.map(l => [l.id, l.type])).toEqual([['line-y', TraceType.LINE]]);
    expect((layers[0].data as LinePoint[][]).map(r => r.map(p => p.y))).toEqual([[10, 20], [5, 15], [1, 2]]);
  });

  it('keeps a gap in a stacked line a gap, and reads a gap beneath as nothing', () => {
    const u = fakeUPlot({
      data: [[1, 2], [null, 20], [15, null]],
      bands: [{ series: [2, 1] }],
      series: [{}, { label: 'Low', _paths: LINE_PATHS }, { label: 'High', _paths: LINE_PATHS }],
    });
    const rows = layersOf(u, { stacked: true })[0].data as LinePoint[][];
    expect(rows.map(r => r.map(p => p.y))).toEqual([[null, 20], [15, null]]);
  });

  it('reads stacked bars as one stacked_bar layer with a row per series, bottom first', () => {
    const { maidr, sources } = extractUPlotData(stackedBars(), 'chart', { stacked: true });
    const layers = maidr.subplots[0][0].layers;
    expect(layers).toHaveLength(1);
    expect(layers[0].id).toBe('stacked-y');
    expect(layers[0].type).toBe(TraceType.STACKED);
    expect(layers[0].orientation).toBeUndefined();
    expect(layers[0].axes).toEqual({ x: { label: 'Day' }, y: { label: 'Lines' } });
    expect(layers[0].data as SegmentedPoint[][]).toEqual([
      [{ x: 1, y: 10, z: 'Errors' }, { x: 2, y: 20, z: 'Errors' }],
      [{ x: 1, y: 5, z: 'Warnings' }, { x: 2, y: 15, z: 'Warnings' }],
      [{ x: 1, y: 1, z: 'Info' }, { x: 2, y: 2, z: 'Info' }],
    ]);
    expect(sources.get('stacked-y')).toEqual({
      kind: 'stacked',
      seriesIdxs: [1, 2, 3],
      sourceIdxs: [[0, 1], [0, 1], [0, 1]],
      bases: [null, 1, 2],
      xScale: 'x',
      yScale: 'y',
    });
  });

  it('puts the rows bottom first when the series are listed top first', () => {
    // Series 1 is stacked on series 2: series 2 is the bottom.
    const u = fakeUPlot({
      data: [[1, 2], [15, 35], [10, 20]],
      bands: [{ series: [1, 2] }],
      series: [{}, { label: 'Warnings', _paths: BAR_PATHS }, { label: 'Errors', _paths: BAR_PATHS }],
    });
    const { maidr, sources } = extractUPlotData(u, 'chart', { stacked: true });
    expect(maidr.subplots[0][0].layers[0].data as SegmentedPoint[][]).toEqual([
      [{ x: 1, y: 10, z: 'Errors' }, { x: 2, y: 20, z: 'Errors' }],
      [{ x: 1, y: 5, z: 'Warnings' }, { x: 2, y: 15, z: 'Warnings' }],
    ]);
    expect(sources.get('stacked-y')).toMatchObject({ seriesIdxs: [2, 1], bases: [null, 2] });
  });

  it('orders a three-series stack listed top first by its band chain', () => {
    // Info (1) on Warnings (2) on Errors (3).
    const u = fakeUPlot({
      data: [[1, 2], [16, 37], [15, 35], [10, 20]],
      bands: [{ series: [1, 2] }, { series: [2, 3] }],
      series: [
        {},
        { label: 'Info', _paths: BAR_PATHS },
        { label: 'Warnings', _paths: BAR_PATHS },
        { label: 'Errors', _paths: BAR_PATHS },
      ],
    });
    const { maidr, sources } = extractUPlotData(u, 'chart', { stacked: true });
    const rows = maidr.subplots[0][0].layers[0].data as SegmentedPoint[][];
    expect(rows.map(r => [r[0].z, r[0].y, r[1].y])).toEqual([
      ['Errors', 10, 20],
      ['Warnings', 5, 15],
      ['Info', 1, 2],
    ]);
    expect(sources.get('stacked-y')).toMatchObject({ seriesIdxs: [3, 2, 1], bases: [null, 3, 2] });
  });

  it('orders a stack banded out of series order, moving each row\'s indices with it', () => {
    // Middle (1) on Bottom (3), Top (2) on Middle (1).
    const u = fakeUPlot({
      data: [[1, 2, 3], [12, 14, 16], [20, 25, 30], [10, 12, 14]],
      bands: [{ series: [1, 3] }, { series: [2, 1] }],
      series: [
        {},
        { label: 'Middle', _paths: BAR_PATHS },
        { label: 'Top', _paths: BAR_PATHS },
        { label: 'Bottom', _paths: BAR_PATHS },
      ],
    });
    const { maidr, sources } = extractUPlotData(u, 'chart', { stacked: true });
    const rows = maidr.subplots[0][0].layers[0].data as SegmentedPoint[][];
    expect(rows.map(r => [r[0].z, ...r.map(p => p.y)])).toEqual([
      ['Bottom', 10, 12, 14],
      ['Middle', 2, 2, 2],
      ['Top', 8, 11, 14],
    ]);
    expect(sources.get('stacked-y')).toEqual({
      kind: 'stacked',
      seriesIdxs: [3, 1, 2],
      sourceIdxs: [[0, 1, 2], [0, 1, 2], [0, 1, 2]],
      bases: [null, 3, 1],
      xScale: 'x',
      yScale: 'y',
    });
  });

  it('breaks a tie in depth by series order', () => {
    // Two series stacked on the same bottom: both one deep.
    const u = fakeUPlot({
      data: [[1], [15], [18], [10]],
      bands: [{ series: [2, 3] }, { series: [1, 3] }],
      series: [
        {},
        { label: 'A', _paths: BAR_PATHS },
        { label: 'B', _paths: BAR_PATHS },
        { label: 'Base', _paths: BAR_PATHS },
      ],
    });
    const { sources } = extractUPlotData(u, 'chart', { stacked: true });
    expect(sources.get('stacked-y')).toMatchObject({ seriesIdxs: [3, 1, 2], bases: [null, 3, 3] });
  });

  it('orders a stack whose bands form a cycle without hanging', () => {
    const u = fakeUPlot({
      data: [[1], [10], [15]],
      bands: [{ series: [1, 2] }, { series: [2, 1] }],
      series: [{}, { label: 'A', _paths: BAR_PATHS }, { label: 'B', _paths: BAR_PATHS }],
    });
    const { sources } = extractUPlotData(u, 'chart', { stacked: true });
    expect(sources.get('stacked-y')?.seriesIdxs).toEqual([1, 2]);
  });

  it('keeps every stacked row rectangular, reading a missing value as 0', () => {
    const u = fakeUPlot({
      data: [[1, 2, 3], [10, null, 30], [15, 25, null]],
      bands: [{ series: [2, 1] }],
      series: [{}, { label: 'A', _paths: BAR_PATHS }, { label: 'B', _paths: BAR_PATHS }],
    });
    const rows = layersOf(u, { stacked: true })[0].data as SegmentedPoint[][];
    expect(rows.map(r => r.length)).toEqual([3, 3]);
    // B at x 2 sits on a missing A: its whole height is its own.
    expect(rows.map(r => r.map(p => p.y))).toEqual([[10, 0, 30], [5, 25, 0]]);
  });

  it('reads horizontal stacked bars with value and category swapped', () => {
    const u = stackedBars({ x: { min: 0, max: 3, ori: 1 }, y: { min: 0, max: 40, ori: 0 } });
    const layer = layersOf(u, { stacked: true })[0];
    expect(layer.type).toBe(TraceType.STACKED);
    expect(layer.orientation).toBe(Orientation.HORIZONTAL);
    expect(layer.firstCategory).toBe('bottom');
    expect(layer.axes).toEqual({ x: { label: 'Lines' }, y: { label: 'Day' } });
    expect((layer.data as SegmentedPoint[][])[1]).toEqual([
      { x: 5, y: 1, z: 'Warnings' },
      { x: 15, y: 2, z: 'Warnings' },
    ]);
  });

  it.each([
    ['the x series', [{ series: [2, 0] }]],
    ['an index past the last series', [{ series: [2, 9] }]],
    ['a series banded to itself', [{ series: [2, 2] }]],
    ['a fractional index', [{ series: [2, 1.5] }]],
    ['a band without series', [{}]],
    ['a band with one series', [{ series: [2] }]],
  ])('ignores a band naming %s', (_name, badBands) => {
    const u = fakeUPlot({
      data: [[1], [10], [15]],
      bands: badBands,
      series: [{}, { label: 'A', _paths: BAR_PATHS }, { label: 'B', _paths: BAR_PATHS }],
    });
    const layers = layersOf(u, { stacked: true });
    expect(layers.map(l => l.id)).toEqual(['bar-1', 'bar-2']);
    expect((layers[1].data as BarPoint[])[0].y).toBe(15);
  });

  it('keeps the first band for a series banded twice', () => {
    const u = fakeUPlot({
      data: [[1], [10], [15], [18]],
      bands: [{ series: [3, 2] }, { series: [3, 1] }],
      series: [{}, { label: 'A', _paths: BAR_PATHS }, { label: 'B', _paths: BAR_PATHS }, { label: 'C', _paths: BAR_PATHS }],
    });
    const { maidr, sources } = extractUPlotData(u, 'chart', { stacked: true });
    const layers = maidr.subplots[0][0].layers;
    // The second band is ignored, so A is in no stack at all.
    expect(layers.map(l => l.id)).toEqual(['bar-1', 'stacked-y']);
    // C less B, not C less A.
    expect((layers[1].data as SegmentedPoint[][]).map(r => r[0].y)).toEqual([15, 3]);
    expect(sources.get('stacked-y')?.bases).toEqual([null, 2]);
  });

  it('leaves bars outside every band as bars of their own', () => {
    const u = fakeUPlot({
      data: [[1], [10], [15], [7]],
      bands: [{ series: [2, 1] }],
      series: [{}, { label: 'A', _paths: BAR_PATHS }, { label: 'B', _paths: BAR_PATHS }, { label: 'Solo', _paths: BAR_PATHS }],
    });
    expect(layersOf(u, { stacked: true }).map(l => [l.id, l.type])).toEqual([
      ['stacked-y', TraceType.STACKED],
      ['bar-3', TraceType.BAR],
    ]);
  });

  it('reads band members drawn as lines as lines, un-stacked', () => {
    const u = fakeUPlot({
      data: [[1, 2], [1, 2], [3, 5], [10, 20]],
      bands: [{ series: [2, 1] }],
      series: [
        {},
        { label: 'Low', _paths: LINE_PATHS },
        { label: 'High', _paths: LINE_PATHS },
        { label: 'Bars', _paths: BAR_PATHS },
      ],
    });
    const layers = layersOf(u, { stacked: true });
    expect(layers.map(l => [l.id, l.type])).toEqual([
      ['line-y', TraceType.LINE],
      ['bar-3', TraceType.BAR],
    ]);
    expect((layers[0].data as LinePoint[][]).map(r => r.map(p => p.y))).toEqual([[1, 2], [2, 3]]);
  });
});

describe('filled areas', () => {
  function filled(fill: unknown, extra: Partial<UPlotSeries> = {}) {
    return fakeUPlot({
      data: [[1, 2], [3, 4]],
      series: [{}, { label: 'Load', _paths: LINE_PATHS, fill, ...extra }],
    });
  }

  it('reads a filled line as a line without areas', () => {
    expect(layersOf(filled(() => 'red'))[0].type).toBe(TraceType.LINE);
  });

  it.each([
    ['a fill function returning a color', () => 'rgba(0,0,255,0.3)'],
    ['a fill function that throws without a drawing context', () => {
      throw new Error('no ctx');
    }],
    ['a fill left as a plain value', '#f00'],
  ])('reads %s as an area with areas: true', (_name, fill) => {
    const { maidr, sources } = extractUPlotData(filled(fill), 'chart', { areas: true });
    const layer = maidr.subplots[0][0].layers[0];
    expect(layer.id).toBe('area-y');
    expect(layer.type).toBe(TraceType.AREA);
    expect(layer.data).toEqual([[{ x: 1, y: 3, z: 'Load' }, { x: 2, y: 4, z: 'Load' }]]);
    expect(sources.get('area-y')?.kind).toBe('area');
  });

  it.each([
    ['a fill function returning null', () => null],
    ['a fill function returning undefined', () => undefined],
    ['no fill', undefined],
  ])('reads %s as a line even with areas: true', (_name, fill) => {
    expect(layersOf(filled(fill), { areas: true })[0].type).toBe(TraceType.LINE);
  });

  it('passes the instance and series index to the fill function', () => {
    const fill = jest.fn(() => 'red');
    const u = filled(fill);
    layersOf(u, { areas: true });
    expect(fill).toHaveBeenCalledWith(u, 1);
  });

  it('does not read filled bars or points as areas', () => {
    const u = fakeUPlot({
      data: [[1, 2], [3, 4], [5, 6]],
      series: [{}, { _paths: BAR_PATHS, fill: () => 'red' }, { _paths: POINT_PATHS, fill: () => 'red' }],
    });
    expect(layersOf(u, { areas: true }).map(l => l.type)).toEqual([TraceType.BAR, TraceType.SCATTER]);
  });

  it('reads kind: \'area\' as an area without areas or a fill', () => {
    const u = fakeUPlot({ data: [[1, 2], [3, 4]], series: [{}, { _paths: LINE_PATHS }] });
    expect(layersOf(u, { series: { 1: { kind: 'area' } } })[0].type).toBe(TraceType.AREA);
    const own = fakeUPlot({ data: [[1, 2], [3, 4]], series: [{}, { maidr: { kind: 'area' } }] });
    expect(layersOf(own)[0].type).toBe(TraceType.AREA);
  });

  it('lets kind: \'line\' keep a filled series a line under areas: true', () => {
    const u = filled(() => 'red', { maidr: { kind: 'line' } });
    expect(layersOf(u, { areas: true })[0].type).toBe(TraceType.LINE);
  });

  it('reads an area and a line on one scale as two layers, in series order', () => {
    const u = fakeUPlot({
      data: [[1, 2], [3, 4], [5, 6], [7, 8]],
      series: [
        {},
        { label: 'Plain', _paths: LINE_PATHS },
        { label: 'Filled', _paths: LINE_PATHS, fill: () => 'red' },
        { label: 'Plain 2', _paths: LINE_PATHS },
      ],
    });
    const { maidr, sources } = extractUPlotData(u, 'chart', { areas: true });
    const layers = maidr.subplots[0][0].layers;
    expect(layers.map(l => [l.id, l.type])).toEqual([
      ['line-y', TraceType.LINE],
      ['area-y', TraceType.AREA],
    ]);
    expect(sources.get('line-y')?.seriesIdxs).toEqual([1, 3]);
    expect(sources.get('area-y')?.seriesIdxs).toEqual([2]);
  });

  it('un-stacks stacked areas', () => {
    const u = fakeUPlot({
      data: [[1, 2], [1, 2], [3, 5]],
      bands: [{ series: [2, 1] }],
      series: [
        {},
        { label: 'Low', _paths: LINE_PATHS, fill: () => 'red' },
        { label: 'High', _paths: LINE_PATHS, fill: () => 'blue' },
      ],
    });
    const layer = layersOf(u, { areas: true, stacked: true })[0];
    expect(layer.type).toBe(TraceType.AREA);
    expect((layer.data as LinePoint[][]).map(r => r.map(p => p.y))).toEqual([[1, 2], [2, 3]]);
  });
});

describe('precision-recall curves', () => {
  it('reads a series declared a curve as one, with only its own baseline', () => {
    const u = fakeUPlot({
      data: [[0, 0.5, 1], [1, 0.8, 0.4], [1, 0.9, 0.4]],
      series: [
        {},
        { label: 'Logistic', _paths: LINE_PATHS, maidr: { kind: 'pr_curve', prevalence: 0.4, ap: 0.8 } },
        { label: 'Forest', _paths: LINE_PATHS, maidr: { kind: 'pr_curve' } },
      ],
    });
    const { maidr, sources } = extractUPlotData(u, 'chart');
    const [layer] = maidr.subplots[0][0].layers;

    expect(layer.type).toBe(TraceType.PR_CURVE);
    const curves = layer.data as PrCurvePoint[][];
    expect(curves[0][0]).toEqual({ x: 0, y: 1, z: 'Logistic', prevalence: 0.4, ap: 0.8 });
    expect(curves[1][0]).toEqual({ x: 0, y: 1, z: 'Forest' });
    expect(sources.get(layer.id)?.seriesIdxs).toEqual([1, 2]);
  });

  it('refuses a prevalence written as a percentage', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const u = fakeUPlot({
      data: [[0, 1], [1, 0.4]],
      series: [{}, { label: 'Logistic', _paths: LINE_PATHS, maidr: { kind: 'pr_curve', prevalence: 40 } }],
    });

    const [layer] = layersOf(u);

    expect((layer.data as PrCurvePoint[][])[0][0]).not.toHaveProperty('prevalence');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('prevalence 40 on series "Logistic"'));
    warn.mockRestore();
  });
});

describe('percentile bands', () => {
  // Series 1-2 are the 90% band's edges, 3-4 the 50% band's, 5 the median.
  function fanChart(bands: { band: number; lower: number; upper: number }[]) {
    return fakeUPlot({
      data: [[1, 2], [-1, 0], [3, 4], [0, 1], [2, 3], [1, 2]],
      bands: [{ series: [2, 1] }, { series: [4, 3] }],
      series: [
        {},
        { label: 'p5', _paths: LINE_PATHS },
        { label: 'p95', _paths: LINE_PATHS },
        { label: 'p25', _paths: LINE_PATHS },
        { label: 'p75', _paths: LINE_PATHS },
        { label: 'Median', _paths: LINE_PATHS, maidr: { bands } },
      ],
    });
  }

  it('reads the median and the bands it names as one fan chart', () => {
    const { maidr, sources } = extractUPlotData(fanChart([
      { band: 1, lower: 0.25, upper: 0.75 },
      { band: 0, lower: 0.05, upper: 0.95 },
    ]), 'chart');
    const layers = maidr.subplots[0][0].layers;

    expect(layers).toHaveLength(1);
    expect(layers[0].type).toBe(TraceType.PERCENTILE_BAND);
    expect(layers[0].name).toBe('Median');
    expect(layers[0].title).toBeUndefined();
    expect((layers[0].data as PercentileBandPoint[])[0]).toEqual({
      x: 1,
      quantiles: [
        { level: 0.05, value: -1 },
        { level: 0.25, value: 0 },
        { level: 0.5, value: 1 },
        { level: 0.75, value: 2 },
        { level: 0.95, value: 3 },
      ],
    });
    // A row per quantile, lowest first, each the series that draws it.
    expect(sources.get(layers[0].id)?.seriesIdxs).toEqual([1, 3, 5, 4, 2]);
  });

  it('leaves out a band that names nothing, and reads the edges it did not take as lines', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const layers = layersOf(fanChart([
      { band: 0, lower: 0.05, upper: 0.95 },
      { band: 7, lower: 0.25, upper: 0.75 },
    ]));

    expect(layers.map(layer => layer.type)).toEqual([TraceType.LINE, TraceType.PERCENTILE_BAND]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('names band 7'));
    warn.mockRestore();
  });

  it('reads nothing as a fan when the bands do not nest', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const layers = layersOf(fanChart([
      { band: 0, lower: 0.05, upper: 0.75 },
      { band: 1, lower: 0.25, upper: 0.95 },
    ]));

    expect(layers.map(layer => layer.type)).toEqual([TraceType.LINE]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('do not nest'));
    warn.mockRestore();
  });
});

describe('scatter series as one cloud', () => {
  const points = (over: Record<string, unknown>[] = [{}, {}]): ReturnType<typeof fakeUPlot> => fakeUPlot({
    data: [[1, 2, 3], [10, null, 30], [5, 6, 7]],
    series: [
      {},
      { label: 'A', _paths: POINT_PATHS, ...over[0] },
      { label: 'B', _paths: POINT_PATHS, ...over[1] },
    ],
  });

  it('folds points-only series into one layer and says which series drew each point', () => {
    const { maidr, sources } = extractUPlotData(points(), 'chart');
    const layers = maidr.subplots[0][0].layers;

    expect(layers.map(l => l.id)).toEqual(['scatter']);
    expect(layers[0].name).toBeUndefined();
    expect(layers[0].scatterGroups).toEqual({ levels: ['A', 'B'] });
    expect(layers[0].data).toEqual([
      { x: 1, y: 10, zGroup: 'A' },
      { x: 1, y: 5, zGroup: 'B' },
      { x: 2, y: 6, zGroup: 'B' },
      { x: 3, y: 30, zGroup: 'A' },
      { x: 3, y: 7, zGroup: 'B' },
    ]);
    // The axis is both series', so neither names it.
    expect(layers[0].axes?.y).toEqual({ label: 'Value' });
    expect(sources.get('scatter')).toMatchObject({
      seriesIdxs: [1, 2],
      sourceIdxs: [[0, 0, 1, 2, 2]],
      pointSeries: [1, 2, 2, 1, 2],
    });
  });

  it('leaves the lines of the chart their own layer, the cloud where its first series was', () => {
    const u = fakeUPlot({
      data: [[1, 2], [1, 2], [3, 4], [5, 6], [7, 8]],
      series: [
        {},
        { label: 'A', _paths: POINT_PATHS },
        { label: 'Fit', _paths: LINE_PATHS },
        { label: 'B', _paths: POINT_PATHS },
        { label: 'Bars', _paths: BAR_PATHS },
      ],
    });

    expect(layersOf(u).map(l => [l.id, l.type])).toEqual([
      ['scatter', TraceType.SCATTER],
      ['line-y', TraceType.LINE],
      ['bar-4', TraceType.BAR],
    ]);
  });

  it('leaves one points-only series as it was', () => {
    const u = fakeUPlot({
      data: [[1, 2], [3, 4]],
      series: [{}, { label: 'A', _paths: POINT_PATHS }],
    });
    const [layer] = layersOf(u);

    expect(layer.id).toBe('scatter-1');
    expect(layer.name).toBe('A');
    expect(layer.scatterGroups).toBeUndefined();
    expect(layer.data).toEqual([{ x: 1, y: 3 }, { x: 2, y: 4 }]);
  });

  it.each<[string, Record<string, unknown>[]]>([
    ['a series on another scale', [{}, { scale: 'y2' }]],
    ['a series hidden from the legend', [{}, { show: false, maidr: { kind: 'scatter' } }]],
    ['a series with no label', [{}, { label: undefined }]],
    ['two series with one label', [{}, { label: 'A' }]],
  ])('keeps a layer per series with %s', (_name, over) => {
    const layers = layersOf(points(over));

    expect(layers.map(l => l.id)).toEqual(['scatter-1', 'scatter-2']);
    expect(layers.every(l => l.scatterGroups === undefined)).toBe(true);
    expect((layers[1].data as { zGroup?: string }[]).every(point => point.zGroup === undefined)).toBe(true);
  });

  it('keeps points added at the end of every series a streamed append', () => {
    const before = extractUPlotData(points(), 'chart').maidr;
    const u = points();
    u.data = [[2, 3, 4], [null, 30, 40], [6, 7, 8]];
    const after = extractUPlotData(u, 'chart').maidr;

    const plan = planStream(before, after);

    // The window slid by one: both points at x 1 left from the front, and
    // both at x 4 arrived at the end.
    expect(plan?.trims).toEqual(new Map([['scatter', [2]]]));
    expect(plan?.appends.map(append => [append.layerId, append.point])).toEqual([
      ['scatter', { x: 4, y: 40, zGroup: 'A' }],
      ['scatter', { x: 4, y: 8, zGroup: 'B' }],
    ]);
  });
});

describe('a uPlot scatter on a logarithmic scale', () => {
  it('declares the axis logarithmic', () => {
    const u = fakeUPlot({
      data: [[1, 2, 3], [4, 500, 60_000]],
      series: [{}, { label: 'Dots', _paths: POINT_PATHS }],
      scales: { x: { min: 0, max: 10, ori: 0 }, y: { min: 1, max: 100_000, ori: 1, distr: 3 } },
    });
    const layer = extractUPlotData(u, 'chart').maidr.subplots[0][0].layers[0];

    expect(layer.axes?.y?.scale).toBe('log');
    expect(layer.axes?.x?.scale).toBeUndefined();
  });
});
