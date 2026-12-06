import type { LwcChart } from '@adapters/lightweight-charts/types';
import type { CandlestickPoint, LinePoint, Maidr } from '@type/grammar';
import {
  defaultTimeFormatter,
  fromLightweightChart,
  kindOf,
  readLightweightChart,
} from '@adapters/lightweight-charts/converters';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { TraceType } from '@type/grammar';
import { day, fakeChart, fakeSeries } from './helpers';

const ohlc = [
  { time: day(2), open: 10, high: 12, low: 9, close: 11 },
  { time: day(3), open: 11, high: 11.5, low: 8, close: 9 },
  { time: day(6), open: 9, high: 10, low: 9, close: 9 },
];

afterEach(() => {
  jest.restoreAllMocks();
});

describe('kindOf', () => {
  it.each([
    ['Candlestick', 'candlestick'],
    ['Bar', 'candlestick'],
    ['Line', 'line'],
    ['Area', 'line'],
    ['Baseline', 'line'],
    ['Histogram', 'bar'],
    ['Custom', null],
  ])('reads a %s series as %s', (type, kind) => {
    expect(kindOf(type)).toBe(kind);
  });
});

describe('defaultTimeFormatter', () => {
  it('writes a daily chart\'s timestamps as dates', () => {
    const label = defaultTimeFormatter([day(2), day(3)]);

    expect(label(day(2))).toBe('2025-01-02');
  });

  it('adds the time of day to every bar once any bar is intraday', () => {
    const noon = day(2) + 12 * 3600;
    const label = defaultTimeFormatter([day(2), noon]);

    expect(label(day(2))).toBe('2025-01-02 00:00');
    expect(label(noon)).toBe('2025-01-02 12:00');
  });

  it('adds seconds once any bar falls between minutes', () => {
    const label = defaultTimeFormatter([day(2) + 5]);

    expect(label(day(2) + 5)).toBe('2025-01-02 00:00:05');
  });

  it('writes a business day and passes a string through', () => {
    const label = defaultTimeFormatter([]);

    expect(label({ year: 2025, month: 3, day: 7 })).toBe('2025-03-07');
    expect(label('2025-03-07')).toBe('2025-03-07');
  });
});

describe('readLightweightChart', () => {
  it('reads each series type as its layer', () => {
    const chart = fakeChart([{
      series: [
        fakeSeries('Candlestick', ohlc),
        fakeSeries('Bar', ohlc),
        fakeSeries('Line', [{ time: day(2), value: 1 }]),
        fakeSeries('Area', [{ time: day(2), value: 1 }]),
        fakeSeries('Baseline', [{ time: day(2), value: 1 }]),
        fakeSeries('Histogram', [{ time: day(2), value: 1 }]),
      ],
    }]);

    const { maidr } = readLightweightChart(chart);

    expect(maidr.subplots[0][0].layers.map(layer => layer.type)).toEqual([
      TraceType.CANDLESTICK,
      TraceType.CANDLESTICK,
      TraceType.LINE,
      TraceType.LINE,
      TraceType.LINE,
      TraceType.BAR,
    ]);
  });

  it('reads a candle with its trend and range', () => {
    const chart = fakeChart([{ series: [fakeSeries('Candlestick', ohlc)] }]);

    const data = readLightweightChart(chart).maidr.subplots[0][0].layers[0].data as CandlestickPoint[];

    expect(data[0]).toEqual({ value: '2025-01-02', open: 10, high: 12, low: 9, close: 11, volatility: 3, trend: 'Bull' });
    expect(data[1].trend).toBe('Bear');
    expect(data[2].trend).toBe('Neutral');
  });

  it('stacks the panes bottom-first, so Up moves to the pane above', () => {
    const chart = fakeChart([
      { series: [fakeSeries('Candlestick', ohlc), fakeSeries('Line', [{ time: day(2), value: 10 }])] },
      { series: [fakeSeries('Histogram', [{ time: day(2), value: 500 }])] },
    ]);

    const { maidr, series } = readLightweightChart(chart);

    expect(maidr.subplots.map(row => row[0].layers.map(layer => layer.id))).toEqual([
      ['pane1-series0'],
      ['pane0-series0', 'pane0-series1'],
    ]);
    expect(series.map(reading => [reading.layerId, reading.paneIndex, reading.subplotRow])).toEqual([
      ['pane1-series0', 1, 0],
      ['pane0-series0', 0, 1],
      ['pane0-series1', 0, 1],
    ]);
  });

  it('reads across whitespace, which the chart leaves out of its data', () => {
    const rows = [{ time: day(2), value: 1 }, { time: day(3) }, { time: day(6), value: 3 }];
    const chart = fakeChart([{ series: [fakeSeries('Line', rows), fakeSeries('Histogram', rows)] }]);

    const { maidr, series } = readLightweightChart(chart);
    const [line, bars] = maidr.subplots[0][0].layers;

    expect((line.data as LinePoint[][])[0]).toEqual([{ x: '2025-01-02', y: 1 }, { x: '2025-01-06', y: 3 }]);
    expect(bars.data).toEqual([{ x: '2025-01-02', y: 1 }, { x: '2025-01-06', y: 3 }]);
    expect(series[1].items.map(item => item.time)).toEqual([day(2), day(6)]);
  });

  it('labels the y axis by series title, then the chart option, then the type', () => {
    const chart = fakeChart([{
      series: [
        fakeSeries('Candlestick', ohlc, { title: 'ACME' }),
        fakeSeries('Candlestick', ohlc),
        fakeSeries('Line', [{ time: day(2), value: 1 }]),
      ],
    }]);

    const plain = readLightweightChart(chart).maidr.subplots[0][0].layers;
    const labelled = readLightweightChart(chart, { axes: { x: 'Date', y: 'USD' } }).maidr.subplots[0][0].layers;

    expect(plain.map(layer => [layer.name, layer.axes?.x, layer.axes?.y])).toEqual([
      ['ACME', { label: 'Time' }, { label: 'ACME' }],
      [undefined, { label: 'Time' }, { label: 'Price' }],
      [undefined, { label: 'Time' }, { label: 'Value' }],
    ]);
    expect(labelled.map(layer => layer.axes?.y)).toEqual([{ label: 'ACME' }, { label: 'USD' }, { label: 'USD' }]);
    expect(labelled[0].axes?.x).toEqual({ label: 'Date' });
  });

  it('names a layer after its series and leaves the title to the chart', () => {
    // MAIDR reads a layer's title as the chart's: a chart bound with the
    // title "ACME daily prices" was announced as "Title is ACME".
    const chart = fakeChart([{
      series: [
        fakeSeries('Candlestick', ohlc, { title: 'ACME' }),
        fakeSeries('Line', [{ time: day(2), value: 1 }], { title: '10-day average' }),
        fakeSeries('Line', [{ time: day(2), value: 1 }]),
      ],
    }]);

    const { maidr } = readLightweightChart(chart, { title: 'ACME daily prices' });
    const layers = maidr.subplots[0][0].layers;

    expect(maidr.title).toBe('ACME daily prices');
    expect(layers.map(layer => [layer.name, layer.title])).toEqual([
      ['ACME', undefined],
      ['10-day average', undefined],
      [undefined, undefined],
    ]);
  });

  it('names each pane once, after its first series', () => {
    const chart = fakeChart([
      {
        series: [
          fakeSeries('Candlestick', ohlc, { title: 'ACME' }),
          fakeSeries('Line', [{ time: day(2), value: 10 }], { title: '10-day average' }),
        ],
      },
      { series: [fakeSeries('Histogram', [{ time: day(2), value: 500 }], { title: 'Volume' })] },
      { series: [fakeSeries('Line', [{ time: day(2), value: 1 }])] },
    ]);

    const { maidr } = readLightweightChart(chart, { title: 'ACME daily prices' });

    // Bottom pane first: the untitled line, the volume, then the prices.
    expect(maidr.subplots.map(row => row[0].layers.map(layer => [layer.title, layer.name]))).toEqual([
      [[undefined, undefined]],
      [['Volume', 'Volume']],
      [['ACME', 'ACME'], [undefined, '10-day average']],
    ]);
  });

  it('carries the series price format where MAIDR has the same one', () => {
    const chart = fakeChart([{
      series: [
        fakeSeries('Line', [{ time: day(2), value: 1 }], { priceFormat: { type: 'price', precision: 3 } }),
        fakeSeries('Histogram', [{ time: day(2), value: 1 }], { priceFormat: { type: 'volume' } }),
        fakeSeries('Line', [{ time: day(2), value: 1 }], { priceFormat: { type: 'percent', precision: 2 } }),
      ],
    }]);

    const layers = readLightweightChart(chart).maidr.subplots[0][0].layers;

    // A volume is shown to its precision without trailing zeros, which no
    // fixed decimal count matches; rounding it to whole numbers read 0.4 as 0.
    expect(layers.map(layer => layer.axes?.y?.format)).toEqual([
      { type: 'number', decimals: 3 },
      undefined,
      undefined,
    ]);
  });

  it('leaves out hidden, empty and custom series, and panes left with none', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const chart = fakeChart([
      { series: [fakeSeries('Candlestick', ohlc), fakeSeries('Line', [{ time: day(2), value: 1 }], { visible: false })] },
      { series: [fakeSeries('Histogram', []), fakeSeries('Custom', [{ time: day(2), value: 1 }])] },
    ]);

    const { maidr } = readLightweightChart(chart);

    expect(maidr.subplots).toHaveLength(1);
    expect(maidr.subplots[0][0].layers.map(layer => layer.id)).toEqual(['pane0-series0']);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('"Custom"'));
  });

  it('warns about a series it cannot read once, however often the chart is read', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const chart = fakeChart([{ series: [fakeSeries('Candlestick', ohlc), fakeSeries('Custom', [{ time: day(2), value: 1 }])] }]);

    readLightweightChart(chart);
    readLightweightChart(chart);
    readLightweightChart(chart);

    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('throws when there is nothing to read', () => {
    const chart = fakeChart([{ series: [fakeSeries('Candlestick', [])] }]);

    expect(() => readLightweightChart(chart)).toThrow(/Bind after calling series\.setData/);
  });

  it('keeps the newest maxWidth points of each series', () => {
    const chart = fakeChart([{ series: [fakeSeries('Candlestick', ohlc)] }]);

    const { maidr, series } = readLightweightChart(chart, { maxWidth: 2 });

    expect((maidr.subplots[0][0].layers[0].data as CandlestickPoint[]).map(point => point.value))
      .toEqual(['2025-01-03', '2025-01-06']);
    expect(series[0].total).toBe(3);
    expect(series[0].items.map(item => item.time)).toEqual([day(3), day(6)]);
    expect(maidr.maxWidth).toBe(2);
  });

  it('uses a formatTime option for every label', () => {
    const chart = fakeChart([{ series: [fakeSeries('Candlestick', ohlc)] }]);

    const { maidr } = readLightweightChart(chart, { formatTime: time => `t${String(time)}` });

    expect((maidr.subplots[0][0].layers[0].data as CandlestickPoint[])[0].value).toBe(`t${day(2)}`);
  });

  describe('a chart with a timeFormatter of its own', () => {
    // A page that draws its bars in New York rather than in UTC, as the
    // Lightweight Charts time-zone guide does it.
    const newYork = (time: unknown): string =>
      new Date((time as number) * 1000).toLocaleString('en-US', { timeZone: 'America/New_York' });
    const hours = [9, 10].map(hour => Date.UTC(2025, 0, 2, hour) / 1000);
    const withFormatter = (timeFormatter: ((time: unknown) => string) | null): LwcChart => ({
      ...fakeChart([{ series: [fakeSeries('Line', hours.map((time, i) => ({ time, value: i + 1 })))] }]),
      options: () => ({ localization: { timeFormatter } }),
    });
    const xs = (maidr: Maidr): unknown[] =>
      (maidr.subplots[0][0].layers[0].data as LinePoint[][])[0].map(point => point.x);

    it('announces each bar as the chart labels it, not in UTC', () => {
      const { maidr } = readLightweightChart(withFormatter(newYork));

      expect(xs(maidr)).toEqual(['1/2/2025, 4:00:00 AM', '1/2/2025, 5:00:00 AM']);
    });

    it('hands the formatter each time as the page gave it', () => {
      const seen: unknown[] = [];
      const chart: LwcChart = {
        ...fakeChart([{ series: [fakeSeries('Line', [
          { time: { year: 2025, month: 1, day: 2 }, value: 1 },
          { time: '2025-01-03', value: 2 },
        ])] }]),
        options: () => ({
          localization: {
            timeFormatter: (time) => {
              seen.push(time);
              return 'bar';
            },
          },
        }),
      };

      readLightweightChart(chart);

      expect(seen).toEqual([{ year: 2025, month: 1, day: 2 }, '2025-01-03']);
    });

    it('reads a time the formatter throws on in UTC, with a warning', () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const { maidr } = readLightweightChart(withFormatter((time) => {
        if (time === hours[0]) {
          throw new Error('no');
        }
        return newYork(time);
      }));

      expect(xs(maidr)).toEqual(['2025-01-02 09:00', '1/2/2025, 5:00:00 AM']);
      expect(warn).toHaveBeenCalledTimes(1);
    });

    it('gives way to a formatTime option', () => {
      const { maidr } = readLightweightChart(withFormatter(newYork), { formatTime: time => `t${String(time)}` });

      expect(xs(maidr)).toEqual(hours.map(time => `t${time}`));
    });

    it('reads in UTC when the formatter was taken off', () => {
      const { maidr } = readLightweightChart(withFormatter(null));

      expect(xs(maidr)).toEqual(['2025-01-02 09:00', '2025-01-02 10:00']);
    });
  });

  describe('precision-recall curves', () => {
    const rows = [
      { time: 0, value: 1 },
      { time: 0.5, value: 0.9 },
      { time: 0.5, value: 0.7 },
      { time: 1, value: 0.4 },
    ];

    it('reads a line titled precision against an x axis named recall as a curve', () => {
      const chart = fakeChart([{ series: [fakeSeries('Line', rows, { title: 'Precision' })] }]);

      const reading = readLightweightChart(chart, { axes: { x: 'Recall' } });

      const layer = reading.maidr.subplots[0][0].layers[0];
      expect(layer.type).toBe(TraceType.PR_CURVE);
      expect(layer.axes).toEqual({ x: { label: 'Recall' }, y: { label: 'Precision' } });
      // The recall is the row's time itself, repeated recalls included.
      expect(layer.data).toEqual([[
        { x: 0, y: 1 },
        { x: 0.5, y: 0.9 },
        { x: 0.5, y: 0.7 },
        { x: 1, y: 0.4 },
      ]]);
      expect(reading.series[0].kind).toBe('pr_curve');
      expect(reading.series[0].items).toEqual(rows);
    });

    it('takes the precision from the chart\'s y axis option too, case aside', () => {
      const chart = fakeChart([{ series: [fakeSeries('Area', rows)] }]);

      const layer = readLightweightChart(chart, { axes: { x: ' RECALL ', y: 'precision' } }).maidr.subplots[0][0].layers[0];

      expect(layer.type).toBe(TraceType.PR_CURVE);
    });

    it.each([
      ['the default time axis', { title: 'Precision' }, undefined, rows],
      ['a series titled otherwise', { title: 'Close' }, { x: 'Recall' }, rows],
      ['rates in percent', { title: 'Precision' }, { x: 'Recall' }, rows.map(row => ({ ...row, value: row.value * 100 }))],
      ['times that are dates', { title: 'Precision' }, { x: 'Recall' }, [{ time: day(2), value: 1 }, { time: day(3), value: 0.5 }]],
    ])('keeps %s a line', (_, seriesOptions, axes, data) => {
      const chart = fakeChart([{ series: [fakeSeries('Line', data, seriesOptions)] }]);

      const layer = readLightweightChart(chart, { axes }).maidr.subplots[0][0].layers[0];

      expect(layer.type).toBe(TraceType.LINE);
    });

    it('keeps the whole curve under a maxWidth window', () => {
      const chart = fakeChart([{ series: [fakeSeries('Line', rows, { title: 'Precision' })] }]);

      const reading = readLightweightChart(chart, { axes: { x: 'Recall' }, maxWidth: 2 });

      expect((reading.maidr.subplots[0][0].layers[0].data as unknown[][])[0]).toHaveLength(4);
      expect(reading.series[0].items).toEqual(rows);
    });

    it('never reads a histogram or candles as a curve', () => {
      const chart = fakeChart([{ series: [fakeSeries('Histogram', rows, { title: 'Precision' })] }]);

      const layer = readLightweightChart(chart, { axes: { x: 'Recall' } }).maidr.subplots[0][0].layers[0];

      expect(layer.type).toBe(TraceType.BAR);
    });
  });

  it('takes the figure id from the option, then the container', () => {
    const chart = fakeChart([{ series: [fakeSeries('Candlestick', ohlc)] }], { containerId: 'prices' });
    const anonymous = fakeChart([{ series: [fakeSeries('Candlestick', ohlc)] }]);

    expect(readLightweightChart(chart, { id: 'mine' }).maidr.id).toBe('mine');
    expect(readLightweightChart(chart).maidr.id).toBe('prices');
    expect(readLightweightChart(anonymous).maidr.id).toMatch(/^maidr-lightweight-chart-\d+$/);
  });

  it('marks the figure live unless told not to', () => {
    const chart = fakeChart([{ series: [fakeSeries('Candlestick', ohlc)] }]);

    expect(readLightweightChart(chart).maidr.live).toBe(true);
    expect(readLightweightChart(chart, { live: false }).maidr.live).toBeUndefined();
  });
});

describe('fromLightweightChart', () => {
  it('is not live unless asked, since nothing keeps the JSON in step', () => {
    const chart = fakeChart([{ series: [fakeSeries('Candlestick', ohlc)] }]);

    expect(fromLightweightChart(chart, { title: 'ACME' })).toMatchObject({ title: 'ACME' });
    expect(fromLightweightChart(chart).live).toBeUndefined();
    expect(fromLightweightChart(chart, { live: true }).live).toBe(true);
  });
});
