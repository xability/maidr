/**
 * What the converter reads off an MUI X chart's props.
 *
 * The rendered-markup suite checks that the selectors find the marks; this
 * one checks the payload itself -- the values, the names and the layer types
 * -- for the prop shapes a consumer can write: inline `data`, a `dataset`
 * with `dataKey`s, label callbacks, axis formatters, stacks and angles.
 */

import type { MuiChartProps } from '@adapters/mui-x-charts/types';
import type { BarPoint, HeatmapData, LinePoint, MaidrLayer, ScatterPoint, SegmentedPoint } from '@type/grammar';
import type { ReactElement } from 'react';
import {
  convertMuiChart,
  convertMuiChartsToMaidr,
  findMuiChartElement,
  muiSeriesId,
  withMuiKeyboardNavigationDisabled,
} from '@adapters/mui-x-charts/converters';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { TraceType } from '@type/grammar';
import { FormatUtil } from '@util/format';
import { createElement, forwardRef } from 'react';

// The adapter warns about charts it cannot read faithfully; keep those out of
// the test output, and let a test assert on them.
let warn: ReturnType<typeof jest.spyOn>;
beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  warn.mockRestore();
});

const SCOPE = '#c ';

describe('findMuiChartElement', () => {
  it('finds the chart through wrapper elements and reads its kind off the forwardRef render name', () => {
    // eslint-disable-next-line prefer-arrow-callback
    const LineChart = forwardRef(function LineChart() {
      return null;
    });
    const tree = createElement('div', null, createElement('section', null, createElement(LineChart, { series: [{ data: [1] }] } as object)));

    const found = findMuiChartElement(tree);
    expect(found?.kind).toBe('line');
    expect(found?.props.series).toEqual([{ data: [1] }]);
  });

  it('recognises the Pro variants by name', () => {
    function BarChartPro(): null {
      return null;
    }
    expect(findMuiChartElement(createElement(BarChartPro, { series: [] } as object))?.kind).toBe('bar');
  });

  it('leaves the kind open when a minifier renamed the component', () => {
    function e(): null {
      return null;
    }
    const found = findMuiChartElement(createElement(e, { series: [] } as object));
    expect(found).toBeDefined();
    expect(found?.kind).toBeUndefined();
  });

  it('returns nothing when no element was given a series array', () => {
    expect(findMuiChartElement(createElement('div', null, 'text'))).toBeUndefined();
  });
});

describe('muiSeriesId', () => {
  it('mirrors the id MUI stamps on the marks', () => {
    expect(muiSeriesId({ id: 'rev' }, 3)).toBe('rev');
    expect(muiSeriesId({ id: 7 }, 3)).toBe('7');
    expect(muiSeriesId({}, 3)).toBe('auto-generated-id-3');
  });
});

describe('bar charts', () => {
  it('reads values and categories from a dataset', () => {
    const props: MuiChartProps = {
      dataset: [{ month: 'Jan', rain: 5 }, { month: 'Feb', rain: 8 }],
      xAxis: [{ dataKey: 'month', label: 'Month' }],
      yAxis: [{ label: 'Rain (mm)' }],
      series: [{ dataKey: 'rain', label: 'Rain' }],
    };

    const [layer] = convertMuiChart('bar', props, SCOPE).layers;
    expect(layer.type).toBe(TraceType.BAR);
    expect(layer.data).toEqual([{ x: 'Jan', y: 5 }, { x: 'Feb', y: 8 }]);
    expect(layer.axes).toEqual({ x: { label: 'Month' }, y: { label: 'Rain (mm)' } });
    expect(layer.selectors).toBe('#c g[data-series="auto-generated-id-0"] rect');
  });

  it('leaves an undrawn null bar out of a single series rather than announcing a zero', () => {
    const [layer] = convertMuiChart('bar', {
      xAxis: [{ data: ['A', 'B', 'C'] }],
      series: [{ data: [1, null, 3] }],
    }, SCOPE).layers;

    expect(layer.data).toEqual([{ x: 'A', y: 1 }, { x: 'C', y: 3 }]);
  });

  it('names each series of a grid with its label and lists them in the legend', () => {
    const converted = convertMuiChart('bar', {
      xAxis: [{ data: ['A', 'B'] }],
      series: [{ data: [1, 2], label: 'North' }, { data: [3, 4], label: () => 'South' }],
    }, SCOPE);

    expect(converted.layers[0].type).toBe(TraceType.DODGED);
    const data = converted.layers[0].data as SegmentedPoint[][];
    expect(data.map(row => row[0].z)).toEqual(['North', 'South']);
    expect(converted.legend).toEqual(['North', 'South']);
  });

  it('types a stack by its offset', () => {
    const stacked = convertMuiChart('bar', {
      xAxis: [{ data: ['A'] }],
      series: [{ data: [1], stack: 's' }, { data: [2], stack: 's' }],
    }, SCOPE);
    const expanded = convertMuiChart('bar', {
      xAxis: [{ data: ['A'] }],
      series: [{ data: [1], stack: 's', stackOffset: 'expand' }, { data: [2], stack: 's' }],
    }, SCOPE);

    expect(stacked.layers[0].type).toBe(TraceType.STACKED);
    expect(expanded.layers[0].type).toBe(TraceType.NORMALIZED);
  });

  it('gives each stack group of a grouped-stacked chart its own named layer', () => {
    const { layers } = convertMuiChart('bar', {
      xAxis: [{ data: ['A'] }],
      series: [
        { data: [1], stack: 'x', label: 'a' },
        { data: [2], label: 'b' },
        { data: [3], stack: 'x', label: 'c' },
      ],
    }, SCOPE);

    expect(layers.map(layer => [layer.type, layer.name])).toEqual([
      [TraceType.STACKED, 'a, c'],
      [TraceType.BAR, 'b'],
    ]);
  });

  it('names the layers in name and leaves the title to the chart', () => {
    // MAIDR reads a layer's title as the chart's: a chart titled "Sales by
    // region" was announced as "Title is a, c".
    const maidr = convertMuiChartsToMaidr({ id: 'sales', title: 'Sales by region' }, 'bar', {
      xAxis: [{ data: ['A'] }],
      series: [
        { data: [1], stack: 'x', label: 'a' },
        { data: [2], label: 'b' },
        { data: [3], stack: 'x', label: 'c' },
      ],
    }, SCOPE);
    const layers = maidr.subplots[0][0].layers;

    expect(maidr.title).toBe('Sales by region');
    expect(layers.map(layer => layer.title)).toEqual([undefined, undefined]);
    expect(layers.map(layer => layer.name)).toEqual(['a, c', 'b']);
  });

  it('leaves a layer unnamed for a series MUI draws no label for', () => {
    // MUI X leaves a series without a label out of its legend and its tooltip,
    // so the "Series 2" MAIDR calls it is a name the chart never shows; left
    // unnamed, the layer is announced by its plot type.
    const { layers } = convertMuiChart('bar', {
      xAxis: [{ data: ['A'] }],
      series: [
        { data: [1], stack: 'x', label: 'a' },
        { data: [2] },
        { data: [3], stack: 'x' },
      ],
    }, SCOPE);

    expect(layers.map(layer => [layer.type, layer.name])).toEqual([
      [TraceType.STACKED, 'a'],
      [TraceType.BAR, undefined],
    ]);
  });

  it('numbers categories from 0 when the band axis has no data, as MUI does', () => {
    const [layer] = convertMuiChart('bar', { series: [{ data: [3, 5] }] }, SCOPE).layers;

    expect(layer.data).toEqual([{ x: 0, y: 3 }, { x: 1, y: 5 }]);
  });

  it('reads a dataKey cell as MUI does: a number, or nothing', () => {
    const [layer] = convertMuiChart('bar', {
      dataset: [{ q: 'Q1', v: '4' }, { q: 'Q2', v: 6 }],
      xAxis: [{ dataKey: 'q' }],
      series: [{ dataKey: 'v' }],
    }, SCOPE).layers;

    // MUI draws no bar for the string '4'.
    expect(layer.data).toEqual([{ x: 'Q2', y: 6 }]);
  });

  it('reads values through a valueGetter before a dataKey', () => {
    const [layer] = convertMuiChart('bar', {
      dataset: [{ q: 'Q1', v: 4 }, { q: 'Q2', v: 6 }],
      xAxis: [{ dataKey: 'q' }],
      series: [{ dataKey: 'nope', valueGetter: ((row: { v: number }) => row.v * 10) as never }],
    }, SCOPE).layers;

    expect(layer.data).toEqual([{ x: 'Q1', y: 40 }, { x: 'Q2', y: 60 }]);
  });

  it('keeps an explicit vertical layout over a series that says horizontal', () => {
    const [layer] = convertMuiChart('bar', {
      layout: 'vertical',
      xAxis: [{ data: ['A'] }],
      series: [{ data: [3], layout: 'horizontal' }],
    }, SCOPE).layers;

    expect(layer.orientation).toBeUndefined();
    expect(layer.data).toEqual([{ x: 'A', y: 3 }]);
  });

  it('announces an undrawn bar of a grid as a gap, not a zero', () => {
    const [layer] = convertMuiChart('bar', {
      xAxis: [{ data: ['A', 'B'] }],
      series: [{ data: [1, null] }, { data: [2, 3] }],
    }, SCOPE).layers;

    expect((layer.data as SegmentedPoint[][])[0][1].y).toBeNaN();
    expect((layer.selectors as (string | null)[][])[0][1]).toBeNull();
  });

  it('skips the bars MUI culls outside an explicit value-axis range', () => {
    const { layers } = convertMuiChart('bar', {
      xAxis: [{ data: ['A', 'B', 'C'] }],
      yAxis: [{ min: 10 }],
      series: [{ data: [5, 20, 30] }, { data: [15, 2, 40] }],
    }, SCOPE);

    const grid = layers[0].selectors as (string | null)[][];
    // Series 0: the 5 bar lies wholly below 10, so the 20 bar is its first rect.
    expect(grid[0][0]).toBeNull();
    expect(grid[0][1]).toContain(':nth-child(1)');
    expect(grid[1][1]).toBeNull();
    expect(grid[1][2]).toContain(':nth-child(2)');
  });

  it('keeps a stacked bar that the running total lifts into range', () => {
    const [layer] = convertMuiChart('bar', {
      xAxis: [{ data: ['A'] }],
      yAxis: [{ min: 10 }],
      series: [{ data: [8], stack: 's' }, { data: [5], stack: 's' }],
    }, SCOPE).layers;

    // 0-8 is culled; 8-13 reaches past 10 and is drawn.
    expect(layer.selectors).toEqual([[null], [expect.stringContaining(':nth-child(1)')]]);
  });

  it('warns that a batch renderer leaves nothing to outline', () => {
    convertMuiChart('bar', { renderer: 'svg-batch', xAxis: [{ data: ['A'] }], series: [{ data: [1] }] }, SCOPE);

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('renderer="svg-batch"'));
  });

  it('announces a category through the axis valueFormatter', () => {
    const [layer] = convertMuiChart('bar', {
      xAxis: [{ data: [2020, 2021], valueFormatter: (v: never) => `FY${v}` }],
      series: [{ data: [1, 2] }],
    }, SCOPE).layers;

    expect(layer.data).toEqual([{ x: 'FY2020', y: 1 }, { x: 'FY2021', y: 2 }]);
  });
});

describe('line charts', () => {
  it('keeps a gap in a plain line as null', () => {
    const [layer] = convertMuiChart('line', {
      xAxis: [{ data: [1, 2, 3] }],
      series: [{ data: [4, null, 6], label: 'A' }],
    }, SCOPE).layers;

    expect(layer.type).toBe(TraceType.LINE);
    expect(layer.data).toEqual([[
      { x: 1, y: 4, z: 'A' },
      { x: 2, y: null, z: 'A' },
      { x: 3, y: 6, z: 'A' },
    ]]);
    expect(layer.selectors).toEqual(['#c path.MuiLineChart-line[data-series="auto-generated-id-0"]']);
  });

  it('names no group on the points of a lone series the chart gives no label', () => {
    // A sparkline's one line: MUI draws it with no label and no legend, so
    // "Series 1" would be a name nothing on the chart carries.
    const [layer] = convertMuiChart('sparkline', { data: [3, 7, 4] }, SCOPE).layers;

    expect(layer.data).toEqual([[{ x: 0, y: 3 }, { x: 1, y: 7 }, { x: 2, y: 4 }]]);
  });

  it('keeps the names that tell several unlabelled series apart', () => {
    const [layer] = convertMuiChart('line', {
      series: [{ data: [1, 2] }, { data: [3, 4] }],
    }, SCOPE).layers;

    expect((layer.data as LinePoint[][]).map(line => line.map(point => point.z)))
      .toEqual([['Series 1', 'Series 1'], ['Series 2', 'Series 2']]);
  });

  it('reads a line of precision against recall as a precision-recall curve', () => {
    const props = {
      xAxis: [{ data: [0, 0.5, 1], label: 'Recall' }],
      yAxis: [{ label: 'Precision' }],
      series: [{ data: [1, 0.8, 0.4], label: 'model' }],
    };

    const [curve] = convertMuiChart('line', props, SCOPE).layers;
    const [line] = convertMuiChart('line', { ...props, yAxis: [{ label: 'Accuracy' }] }, SCOPE).layers;

    expect(curve.type).toBe(TraceType.PR_CURVE);
    expect(curve.data).toEqual([[
      { x: 0, y: 1, z: 'model' },
      { x: 0.5, y: 0.8, z: 'model' },
      { x: 1, y: 0.4, z: 'model' },
    ]]);
    expect(line.type).toBe(TraceType.LINE);
  });

  describe('an axis of dates', () => {
    /** Midnight on 15, 16 and 17 January where the reader is, as MUI draws them. */
    const days = [15, 16, 17].map(day => new Date(2024, 0, day));
    const hours = [9, 10, 11].map(hour => new Date(2024, 0, 15, hour));

    function read(layer: MaidrLayer, axis: 'x' | 'y', values: (string | number)[]): string[] {
      return values.map(FormatUtil.resolveFormat(layer.axes?.[axis]?.format));
    }

    it('announces a line\'s dates as the days its axis draws them on', () => {
      // In ISO form these read "2024-01-15T06:00:00.000Z" in Chicago and
      // "2024-01-14T15:00:00.000Z" in Seoul, for the tick labelled Jan 15.
      const [layer] = convertMuiChart('line', {
        xAxis: [{ scaleType: 'time', data: days }],
        series: [{ data: [1, 3, 2] }],
      }, SCOPE).layers;
      const xs = (layer.data as LinePoint[][])[0].map(p => p.x);

      expect(xs).toEqual(days.map(day => day.getTime()));
      expect(layer.axes?.x?.format).toEqual({ type: 'date' });
      expect(read(layer, 'x', xs)).toEqual(['1/15/2024', '1/16/2024', '1/17/2024']);
    });

    it('reads a utc scale in UTC', () => {
      const utc = [15, 16].map(day => new Date(Date.UTC(2024, 0, day)));
      const [layer] = convertMuiChart('line', {
        xAxis: [{ scaleType: 'utc', data: utc }],
        series: [{ data: [1, 3] }],
      }, SCOPE).layers;

      expect(layer.axes?.x?.format).toEqual({ type: 'date', dateOptions: { timeZone: 'UTC' } });
      expect(read(layer, 'x', utc.map(day => day.getTime()))).toEqual(['1/15/2024', '1/16/2024']);
    });

    it('reads the time of day when the dates are hours apart', () => {
      const maidr = convertMuiChartsToMaidr({ id: 'c' }, 'line', {
        xAxis: [{ scaleType: 'time', data: hours, label: 'Time' }],
        series: [{ data: [1, 3, 2] }],
      }, SCOPE);
      const layer = maidr.subplots[0][0].layers[0];

      expect(layer.axes?.x?.label).toBe('Time');
      expect(read(layer, 'x', hours.map(hour => hour.getTime())))
        .toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM', '1/15/2024, 11:00 AM']);
    });

    it('announces through the axis\'s own formatter where it has one', () => {
      const [layer] = convertMuiChart('line', {
        xAxis: [{ scaleType: 'time', data: days, valueFormatter: (day: Date) => `day ${day.getDate()}` }],
        series: [{ data: [1, 3, 2] }],
      }, SCOPE).layers;

      expect((layer.data as LinePoint[][])[0].map(p => p.x)).toEqual(['day 15', 'day 16', 'day 17']);
      expect(layer.axes?.x?.format).toBeUndefined();
    });

    it('reads a bar chart\'s dated categories the same way, on either axis', () => {
      const [upright] = convertMuiChart('bar', {
        xAxis: [{ scaleType: 'band', data: days }],
        series: [{ data: [1, 3, 2] }],
      }, SCOPE).layers;
      const [sideways] = convertMuiChart('bar', {
        layout: 'horizontal',
        yAxis: [{ scaleType: 'band', data: days }],
        series: [{ data: [1, 3, 2] }],
      }, SCOPE).layers;

      expect(read(upright, 'x', (upright.data as BarPoint[]).map(p => p.x))).toEqual(['1/15/2024', '1/16/2024', '1/17/2024']);
      expect(read(sideways, 'y', (sideways.data as BarPoint[]).map(p => p.y))).toEqual(['1/15/2024', '1/16/2024', '1/17/2024']);
      expect(sideways.axes?.x?.format).toBeUndefined();
    });

    it('announces a scatter\'s dates as dates, not as the numbers they are drawn at', () => {
      // "When is 1,705,298,400,000".
      const [layer] = convertMuiChart('scatter', {
        xAxis: [{ scaleType: 'time' }],
        series: [{ data: days.map((x, i) => ({ id: i, x, y: i })) }],
      }, SCOPE).layers;
      const xs = (layer.data as ScatterPoint[]).map(p => p.x);

      expect(xs).toEqual(days.map(day => day.getTime()));
      expect(read(layer, 'x', xs)).toEqual(['1/15/2024', '1/16/2024', '1/17/2024']);
      expect(layer.axes?.y?.format).toBeUndefined();
    });

    it('reads a heatmap\'s dated labels as the days its axes draw them on', () => {
      // In ISO form the columns read "2024-01-15T06:00:00.000Z" in Chicago and
      // "2024-01-14T15:00:00.000Z" in Seoul, under the tick labelled Jan 15.
      const [byColumn] = convertMuiChart('heatmap', {
        xAxis: [{ data: days, label: 'Day' }],
        yAxis: [{ data: ['am', 'pm'], label: 'Half' }],
        series: [{ data: [[0, 0, 1], [1, 0, 2], [2, 1, 3]] }],
      }, SCOPE).layers;
      const [byRow] = convertMuiChart('heatmap', {
        xAxis: [{ data: ['am', 'pm'] }],
        yAxis: [{ data: days, reverse: true }],
        series: [{ data: [[0, 0, 1], [1, 2, 2]] }],
      }, SCOPE).layers;
      const columns = (byColumn.data as HeatmapData).x;
      const rows = (byRow.data as HeatmapData).y;

      expect(columns).toEqual(days.map(day => day.getTime()));
      expect(byColumn.axes).toEqual({ x: { label: 'Day', format: { type: 'date' } }, y: { label: 'Half' } });
      expect(read(byColumn, 'x', columns)).toEqual(['1/15/2024', '1/16/2024', '1/17/2024']);
      expect((byColumn.data as HeatmapData).y).toEqual(['am', 'pm']);

      // The rows follow the drawn order, here turned round, and the other
      // axis keeps its names.
      expect(rows).toEqual([...days].reverse().map(day => day.getTime()));
      expect(byRow.axes).toEqual({ y: { format: { type: 'date' } } });
      expect(read(byRow, 'y', rows)).toEqual(['1/17/2024', '1/16/2024', '1/15/2024']);
      expect((byRow.data as HeatmapData).x).toEqual(['am', 'pm']);
    });

    it('reads the time of day on a heatmap whose dated labels are hours apart', () => {
      const maidr = convertMuiChartsToMaidr({ id: 'c' }, 'heatmap', {
        xAxis: [{ data: hours }],
        yAxis: [{ data: ['a'] }],
        series: [{ data: [[0, 0, 1], [1, 0, 2], [2, 0, 3]] }],
      }, SCOPE);
      const layer = maidr.subplots[0][0].layers[0];

      expect(read(layer, 'x', (layer.data as HeatmapData).x))
        .toEqual(['1/15/2024, 9:00 AM', '1/15/2024, 10:00 AM', '1/15/2024, 11:00 AM']);
    });

    it('keeps a heatmap\'s labels as text through a formatter, among names and without dates', () => {
      const cells = { series: [{ data: [[0, 0, 1], [1, 0, 2]] }] };
      const [formatted] = convertMuiChart('heatmap', {
        ...cells,
        xAxis: [{ data: days.slice(0, 2), valueFormatter: (day: Date) => `day ${day.getDate()}` }],
        yAxis: [{ data: ['a'] }],
      }, SCOPE).layers;
      const [mixed] = convertMuiChart('heatmap', {
        ...cells,
        xAxis: [{ data: [new Date(Date.UTC(2024, 0, 15)), 'later'] }],
        yAxis: [{ data: ['a'] }],
      }, SCOPE).layers;
      const [numbered] = convertMuiChart('heatmap', cells, SCOPE).layers;

      expect((formatted.data as HeatmapData).x).toEqual(['day 15', 'day 16']);
      expect(formatted.axes).toEqual({});
      // A date among names is still spelled out.
      expect((mixed.data as HeatmapData).x).toEqual(['2024-01-15', 'later']);
      expect(mixed.axes).toEqual({});
      // An axis without `data` is numbered, and its numbers are names.
      expect((numbered.data as HeatmapData).x).toEqual(['0', '1']);
      expect(numbered.axes).toEqual({});
    });

    it('leaves an axis of numbers or names with no format', () => {
      const [numbers] = convertMuiChart('line', { xAxis: [{ data: [1, 2] }], series: [{ data: [1, 2] }] }, SCOPE).layers;
      const [mixed] = convertMuiChart('line', { xAxis: [{ data: [days[0], 'later'] }], series: [{ data: [1, 2] }] }, SCOPE).layers;

      expect(numbers.axes?.x?.format).toBeUndefined();
      expect(mixed.axes?.x?.format).toBeUndefined();
      // A date among names is still spelled out.
      expect(typeof (mixed.data as LinePoint[][])[0][0].x).toBe('string');
    });
  });

  it('splits plain lines, areas and each stack into their own layers', () => {
    const { layers } = convertMuiChart('line', {
      xAxis: [{ data: [1] }],
      series: [
        { data: [1], label: 'plain' },
        { data: [2], area: true, label: 'filled' },
        { data: [3], stack: 's', area: true, label: 'low' },
        { data: [null], stack: 's', area: true, label: 'high' },
      ],
    }, SCOPE);

    expect(layers.map(layer => layer.type)).toEqual([TraceType.LINE, TraceType.AREA, TraceType.STACKED_AREA]);
    // A missing value adds nothing to a stack.
    expect((layers[2].data as LinePoint[][])[1][0].y).toBe(0);
  });

  it('reads a step curve as a step layer in its direction', () => {
    const { layers } = convertMuiChart('line', {
      xAxis: [{ data: [1, 2] }],
      series: [
        { data: [1, 2], curve: 'stepAfter' },
        { data: [3, 4], curve: 'stepBefore' },
        { data: [5, 6] },
      ],
    }, SCOPE);

    expect(layers.map(layer => [layer.type, layer.stepDirection])).toEqual([
      [TraceType.STEP, 'hv'],
      [TraceType.STEP, 'vh'],
      [TraceType.LINE, undefined],
    ]);
  });

  it('reads a line through its own data before a valueGetter', () => {
    const [layer] = convertMuiChart('line', {
      dataset: [{ v: 1 }],
      xAxis: [{ data: [0] }],
      series: [{ data: [7], valueGetter: ((row: { v: number }) => row.v) as never }],
    }, SCOPE).layers;

    expect((layer.data as LinePoint[][])[0][0].y).toBe(7);
  });

  it('types an expanded stack as normalized', () => {
    const [layer] = convertMuiChart('line', {
      xAxis: [{ data: [1] }],
      series: [{ data: [1], stack: 's', stackOffset: 'expand' }, { data: [2], stack: 's' }],
    }, SCOPE).layers;

    expect(layer.type).toBe(TraceType.NORMALIZED_AREA);
  });
});

describe('scatter charts', () => {
  it('keeps the cluster a point names, written in `data` or given by a `valueGetter`', () => {
    const data = [{ x: 1, y: 2, cluster: 1 }, { x: 3, y: 4, cluster: 'B' }, { x: 5, y: 6, cluster: null }];
    const expected = [{ x: 1, y: 2, cluster: 1 }, { x: 3, y: 4, cluster: 'B' }, { x: 5, y: 6 }];

    const [written] = convertMuiChart('scatter', { series: [{ data }] }, SCOPE).layers;
    const [given] = convertMuiChart('scatter', { dataset: data, series: [{ valueGetter: (row: unknown) => row }] }, SCOPE).layers;

    expect(written.data).toStrictEqual(expected);
    expect(given.data).toStrictEqual(expected);
  });

  it('reads nothing from a dataset without datasetKeys, as MUI draws nothing', () => {
    const [layer] = convertMuiChart('scatter', {
      dataset: [{ x: 1, y: 2 }],
      series: [{ label: 'A' }],
    }, SCOPE).layers;

    expect(layer.data).toEqual([]);
  });

  it('leaves out points MUI does not draw outside an explicit axis range', () => {
    const [layer] = convertMuiChart('scatter', {
      xAxis: [{ min: 0, max: 10 }],
      series: [{ data: [{ x: 5, y: 1 }, { x: 20, y: 2 }, { x: -1, y: 3 }] }],
    }, SCOPE).layers;

    expect(layer.data).toEqual([{ x: 5, y: 1 }]);
  });

  it('reads points from a dataset through datasetKeys, dropping incomplete ones', () => {
    const [layer] = convertMuiChart('scatter', {
      dataset: [{ h: 170, w: 65 }, { h: 180, w: null }, { h: 160, w: 55 }],
      xAxis: [{ label: 'Height' }],
      yAxis: [{ label: 'Weight' }],
      series: [{ datasetKeys: { x: 'h', y: 'w' } }],
    }, SCOPE).layers;

    expect(layer.data).toEqual([{ x: 170, y: 65 }, { x: 160, y: 55 }]);
    expect(layer.axes).toEqual({ x: { label: 'Height' }, y: { label: 'Weight' } });
  });

  const NORTH = { data: [{ x: 1, y: 2 }, { x: 3, y: 4 }], label: 'North' };
  const SOUTH = { data: [{ x: 2, y: 1 }], label: 'South' };

  it('reads several series as one layer whose points name their series, in legend order', () => {
    const { layers, legend } = convertMuiChart('scatter', { series: [NORTH, SOUTH] }, SCOPE);

    expect(layers).toHaveLength(1);
    expect(layers[0].type).toBe(TraceType.SCATTER);
    // Unnamed, so the core names the whole cloud and each series' view itself.
    expect(layers[0].name).toBeUndefined();
    expect(layers[0].scatterGroups).toEqual({ levels: ['North', 'South'] });
    expect(layers[0].data).toEqual([
      { x: 1, y: 2, zGroup: 'North' },
      { x: 3, y: 4, zGroup: 'North' },
      { x: 2, y: 1, zGroup: 'South' },
    ]);
    expect(legend).toEqual(['North', 'South']);
  });

  it('names every series\' markers with one selector, series by series', () => {
    const [layer] = convertMuiChart('scatter', { series: [NORTH, { ...SOUTH, id: 's' }] }, SCOPE).layers;

    expect(layer.selectors).toBe(
      '#c g[data-series="auto-generated-id-0"] .MuiScatterChart-marker, '
      + '#c g[data-series="s"] .MuiScatterChart-marker',
    );
  });

  it('leaves a point MUI does not draw out of the one layer too', () => {
    const [layer] = convertMuiChart('scatter', {
      xAxis: [{ max: 2 }],
      series: [NORTH, SOUTH],
    }, SCOPE).layers;

    expect((layer.data as ScatterPoint[]).map(point => `${point.zGroup}:${point.x}`)).toEqual(['North:1', 'South:2']);
  });

  it('leaves a single series a plain layer, with no group on its points', () => {
    const { layers, legend } = convertMuiChart('scatter', { series: [NORTH] }, SCOPE);

    expect(layers).toHaveLength(1);
    expect(layers[0].scatterGroups).toBeUndefined();
    expect(layers[0].data).toEqual([{ x: 1, y: 2 }, { x: 3, y: 4 }]);
    expect(layers[0].selectors).toBe('#c g[data-series="auto-generated-id-0"] .MuiScatterChart-marker');
    expect(legend).toBeUndefined();
  });

  it('keeps a layer per series where two series share a legend name', () => {
    const layers = convertMuiChart('scatter', { series: [NORTH, { ...SOUTH, label: 'North' }] }, SCOPE).layers;

    expect(layers.map(layer => layer.name)).toEqual(['North', 'North']);
    expect(layers.map(layer => layer.scatterGroups)).toEqual([undefined, undefined]);
    expect(layers[1].data).toEqual([{ x: 2, y: 1 }]);
  });

  it('keeps a layer per series where one is drawn on a second axis', () => {
    const layers = convertMuiChart('scatter', {
      yAxis: [{ id: 'left' }, { id: 'right' }],
      series: [NORTH, { ...SOUTH, yAxisId: 'right' }],
    }, SCOPE).layers;

    expect(layers.map(layer => layer.name)).toEqual(['North', 'South']);
    expect(layers.every(layer => layer.scatterGroups === undefined)).toBe(true);
    expect(layers[0].data).toEqual([{ x: 1, y: 2 }, { x: 3, y: 4 }]);
  });

  it('reads the value a size axis sizes the markers by as a numeric z, named by its column', () => {
    const [layer] = convertMuiChart('scatter', {
      dataset: [{ h: 170, w: 65, age: 30 }, { h: 180, w: 80, age: null }, { h: 160, w: 55, age: 41 }],
      zAxis: [{ sizeMap: { type: 'continuous' } }],
      series: [{ datasetKeys: { x: 'h', y: 'w', sizeValue: 'age' } }],
    }, SCOPE).layers;

    // A missing measurement leaves the key out; the point is still read.
    expect(layer.data).toEqual([{ x: 170, y: 65, z: 30 }, { x: 180, y: 80 }, { x: 160, y: 55, z: 41 }]);
    expect(layer.axes?.z).toEqual({ label: 'age' });
    expect(layer.scatterGroups).toBeUndefined();
  });

  it('carries both the series and the size of a bubble chart of several series', () => {
    const [layer, ...rest] = convertMuiChart('scatter', {
      zAxis: [{ sizeMap: { type: 'continuous' } }],
      series: [
        { label: 'North', data: [{ x: 1, y: 2, sizeValue: 10 }] },
        { label: 'South', data: [{ x: 2, y: 1, sizeValue: 20 }] },
      ],
    }, SCOPE).layers;

    expect(rest).toHaveLength(0);
    expect(layer.data).toEqual([
      { x: 1, y: 2, z: 10, zGroup: 'North' },
      { x: 2, y: 1, z: 20, zGroup: 'South' },
    ]);
    // Inline points name no column, and MUI's z axis has no label.
    expect(layer.axes?.z).toBeUndefined();
  });

  it('reads a continuous colour axis\'s value as z, from the points or from the axis', () => {
    const fromPoints = convertMuiChart('scatter', {
      zAxis: [{ id: 'heat', colorMap: { type: 'continuous' } }],
      series: [{ colorAxisId: 'heat', data: [{ x: 1, y: 2, colorValue: 5 }, { x: 2, y: 3, z: 7 }] }],
    }, SCOPE).layers[0];
    const fromAxis = convertMuiChart('scatter', {
      dataset: [{ h: 1, w: 2, temp: 5 }, { h: 2, w: 3, temp: 7 }],
      zAxis: [{ dataKey: 'temp', colorMap: { type: 'piecewise' } }],
      series: [{ datasetKeys: { x: 'h', y: 'w' } }],
    }, SCOPE).layers[0];

    expect(fromPoints.data).toEqual([{ x: 1, y: 2, z: 5 }, { x: 2, y: 3, z: 7 }]);
    expect(fromAxis.data).toEqual([{ x: 1, y: 2, z: 5 }, { x: 2, y: 3, z: 7 }]);
    expect(fromAxis.axes?.z).toEqual({ label: 'temp' });
  });

  it('reads no z from a value the chart maps through no scale, or sorts into classes', () => {
    const data = [{ x: 1, y: 2, sizeValue: 10, colorValue: 3 }];
    for (const zAxis of [undefined, [{}], [{ sizeMap: { type: 'ordinal' as const }, colorMap: { type: 'ordinal' as const } }]]) {
      const [layer] = convertMuiChart('scatter', { zAxis, series: [{ data }] }, SCOPE).layers;

      expect(layer.data).toEqual([{ x: 1, y: 2 }]);
      expect(layer.axes?.z).toBeUndefined();
    }
  });

  it('keeps a layer per series where only one of them measures a third value', () => {
    const layers = convertMuiChart('scatter', {
      zAxis: [{ id: 'size', sizeMap: { type: 'continuous' } }, { id: 'none' }],
      series: [
        { label: 'North', sizeAxisId: 'size', data: [{ x: 1, y: 2, sizeValue: 10 }] },
        { label: 'South', sizeAxisId: 'none', data: [{ x: 2, y: 1 }] },
      ],
    }, SCOPE).layers;

    expect(layers.map(layer => layer.name)).toEqual(['North', 'South']);
    expect(layers.map(layer => layer.data)).toEqual([[{ x: 1, y: 2, z: 10 }], [{ x: 2, y: 1 }]]);
  });
});

describe('pie charts', () => {
  it('declares where a rotated pie starts and which way it runs', () => {
    const [layer] = convertMuiChart('pie', {
      series: [{ startAngle: -90, endAngle: 90, data: [{ id: 'a', value: 1 }] }],
    }, SCOPE).layers;

    expect(layer.startAngle).toBe(270);
    expect(layer.direction).toBeUndefined();
    // No label: the slice is named by its id.
    expect(layer.data).toEqual([{ x: 'a', y: 1 }]);
  });

  it('takes MUI\'s end angle default of 360, not a full turn from the start', () => {
    // Drawn from 400 back to 360: counterclockwise.
    const [layer] = convertMuiChart('pie', {
      series: [{ startAngle: 400, data: [{ value: 1, label: 'x' }] }],
    }, SCOPE).layers;

    expect(layer.direction).toBe('counterclockwise');
  });

  it('reads a sorted pie in the order its slices are drawn, without selectors', () => {
    const [layer] = convertMuiChart('pie', {
      series: [{
        sortingValues: 'desc',
        data: [{ value: 1, label: 'A' }, { value: 5, label: 'B' }, { value: 3, label: 'C' }],
      }],
    }, SCOPE).layers;

    expect(layer.data).toEqual([{ x: 'B', y: 5 }, { x: 'C', y: 3 }, { x: 'A', y: 1 }]);
    expect(layer.selectors).toBeUndefined();
  });

  it('declares a pie drawn counterclockwise', () => {
    const [layer] = convertMuiChart('pie', {
      series: [{ startAngle: 360, endAngle: 0, data: [{ value: 1, label: 'x' }] }],
    }, SCOPE).layers;

    expect(layer.direction).toBe('counterclockwise');
  });

  it('reads a nested pie ring by ring', () => {
    const { layers } = convertMuiChart('pie', {
      series: [
        { label: 'Inner', data: [{ value: 1, label: 'a' }] },
        { label: 'Outer', data: [{ value: 2, label: 'b' }] },
      ],
    }, SCOPE);

    expect(layers.map(layer => layer.name)).toEqual(['Inner', 'Outer']);
    expect(layers.map(layer => layer.title)).toEqual([undefined, undefined]);
  });
});

describe('mixed series types', () => {
  it('leaves a composition chart unread rather than reading a line as bars', () => {
    const { layers } = convertMuiChart('bar', {
      xAxis: [{ data: ['A'] }],
      series: [{ type: 'bar', data: [1] }, { type: 'line', data: [2] }],
    }, SCOPE);

    expect(layers).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('mix types'));
  });

  it('reads a chart whose series all declare the chart\'s own type', () => {
    const { layers } = convertMuiChart('bar', {
      xAxis: [{ data: ['A'] }],
      series: [{ type: 'bar', data: [1] }],
    }, SCOPE);

    expect(layers).toHaveLength(1);
  });
});

describe('blank and padded series labels', () => {
  // MUI X draws a label that is empty or only whitespace as a legend swatch
  // with no name beside it, and a padded one without its padding.
  const radar = { metrics: ['Speed'] };
  const links = [{ source: 'Coal', target: 'Power', value: 50 }];

  it('names no series and no layer by a label that is only whitespace', () => {
    const [line] = convertMuiChart('line', { series: [{ data: [1, 2], label: '   ' }] }, SCOPE).layers;
    const [spokes] = convertMuiChart('radar', { series: [{ data: [80], label: () => ' ' }], radar }, SCOPE).layers;
    const scatter = convertMuiChart('scatter', {
      series: [{ data: [{ x: 1, y: 2 }], label: 'North' }, { data: [{ x: 3, y: 4 }], label: '\t' }],
    }, SCOPE);
    const [flows] = convertMuiChart('sankey', { series: { label: '   ', data: { links } } }, SCOPE).layers;

    expect(line.data).toEqual([[{ x: 0, y: 1 }, { x: 1, y: 2 }]]);
    expect(spokes.data).toEqual([[{ x: 'Speed', y: 80 }]]);
    // Among several series, it takes the name that tells it apart: in the
    // legend, and as the group its points are read under.
    expect(scatter.layers[0].scatterGroups).toEqual({ levels: ['North', 'Series 2'] });
    expect((scatter.layers[0].data as ScatterPoint[]).map(point => point.zGroup)).toEqual(['North', 'Series 2']);
    expect(scatter.legend).toEqual(['North', 'Series 2']);
    expect(flows.name).toBeUndefined();
  });

  it('reads a padded label without its padding', () => {
    const [line] = convertMuiChart('line', { series: [{ data: [1], label: ' North ' }] }, SCOPE).layers;
    const [spokes] = convertMuiChart('radar', { series: [{ data: [80], label: () => ' North ' }], radar }, SCOPE).layers;
    const scatter = convertMuiChart('scatter', {
      series: [{ data: [{ x: 1, y: 2 }], label: ' North ' }, { data: [{ x: 3, y: 4 }], label: 'South ' }],
    }, SCOPE);
    const [flows] = convertMuiChart('sankey', { series: { label: ' Energy ', data: { links } } }, SCOPE).layers;

    expect(line.data).toEqual([[{ x: 0, y: 1, z: 'North' }]]);
    expect(spokes.data).toEqual([[{ x: 'Speed', y: 80, z: 'North' }]]);
    expect(scatter.layers[0].scatterGroups).toEqual({ levels: ['North', 'South'] });
    expect((scatter.layers[0].data as ScatterPoint[]).map(point => point.zGroup)).toEqual(['North', 'South']);
    expect(scatter.legend).toEqual(['North', 'South']);
    expect(flows.name).toBe('Energy');
  });
});

describe('withMuiKeyboardNavigationDisabled', () => {
  function BarChart(): null {
    return null;
  }

  it('turns MUI\'s own keyboard navigation off on the chart, through wrappers', () => {
    const tree = createElement('div', null, createElement(BarChart, { series: [] } as object));
    const out = withMuiKeyboardNavigationDisabled(tree) as ReactElement<{ children: ReactElement<{ disableKeyboardNavigation?: boolean }>[] }>;

    const chart = ([] as ReactElement<{ disableKeyboardNavigation?: boolean }>[]).concat(out.props.children)[0];
    expect(chart.props.disableKeyboardNavigation).toBe(true);
  });

  it('leaves a consumer\'s own choice alone', () => {
    const chart = createElement(BarChart, { series: [], disableKeyboardNavigation: false } as object);
    const out = withMuiKeyboardNavigationDisabled(chart) as ReactElement<{ disableKeyboardNavigation?: boolean }>;

    expect(out.props.disableKeyboardNavigation).toBe(false);
  });
});

describe('second-pass kinds', () => {
  it('reads a minified sparkline, recognised by its drawing, from its data array', () => {
    // The kind came off the rendered bar plot; the props are a sparkline's.
    const [layer] = convertMuiChart('bar', { data: [3, 1] }, SCOPE).layers;

    expect(layer.type).toBe(TraceType.BAR);
    expect(layer.data).toEqual([{ x: 0, y: 3 }, { x: 1, y: 1 }]);
    expect(layer.selectors).toBe('#c g[data-series="auto-generated-id-0"] rect');
  });

  it('reads a sparkline area and step curve as a line chart would', () => {
    const [area] = convertMuiChart('sparkline', { data: [1, 2], area: true }, SCOPE).layers;
    const [step] = convertMuiChart('sparkline', { data: [1, 2], curve: 'stepAfter' }, SCOPE).layers;

    expect(area.type).toBe(TraceType.AREA);
    expect(step.type).toBe(TraceType.STEP);
  });

  it('names a radar\'s spokes and values rather than X and Y', () => {
    // A radar draws no axis titles. MUI calls its spokes metrics.
    const [layer] = convertMuiChart('radar', {
      series: [{ data: [80, 65], label: 'Alex' }],
      radar: { max: 100, metrics: ['Speed', 'Power'] },
    }, SCOPE).layers;

    expect(layer.axes).toEqual({ x: { label: 'Metric' }, y: { label: 'Value' } });
  });

  it('names no series on the spokes of a lone radar series the chart gives no label', () => {
    // MUI draws an unlabelled series in no legend and names it in no tooltip,
    // so "Series 1" would be a name nothing on the chart carries.
    const [layer] = convertMuiChart('radar', {
      series: [{ data: [80, 65] }],
      radar: { max: 100, metrics: ['Speed', 'Power'] },
    }, SCOPE).layers;

    expect(layer.data).toEqual([[{ x: 'Speed', y: 80 }, { x: 'Power', y: 65 }]]);
  });

  it('keeps the name of a labelled radar series, and the names that tell several apart', () => {
    const radar = { metrics: ['Speed'] };

    const [labelled] = convertMuiChart('radar', { series: [{ data: [80], label: 'Alex' }], radar }, SCOPE).layers;
    const [several] = convertMuiChart('radar', { series: [{ data: [80] }, { data: [60] }], radar }, SCOPE).layers;

    expect(labelled.data).toEqual([[{ x: 'Speed', y: 80, z: 'Alex' }]]);
    expect(several.data).toEqual([[{ x: 'Speed', y: 80, z: 'Series 1' }], [{ x: 'Speed', y: 60, z: 'Series 2' }]]);
  });

  it('reads nothing from a gauge with no value', () => {
    expect(convertMuiChart('gauge', { value: null }, SCOPE).layers).toEqual([]);
  });

  it('turns a heatmap round for a reversed axis, keeping the grid top-first', () => {
    const [layer] = convertMuiChart('heatmap', {
      xAxis: [{ data: ['a', 'b'], reverse: true }],
      yAxis: [{ data: ['r', 's'] }],
      series: [{ data: [[0, 0, 1], [1, 0, 2], [0, 1, 3]] }],
    }, SCOPE).layers;

    expect(layer.data).toEqual({ x: ['b', 'a'], y: ['r', 's'], points: [[2, 1], [null, 3]] });
  });

  it('reads a horizontal funnel with the stage on x', () => {
    const [layer] = convertMuiChart('funnel', {
      series: [{ layout: 'horizontal', data: [{ value: 5, label: 'A' }] }],
    }, SCOPE).layers;

    expect(layer.orientation).toBeUndefined();
    expect(layer.data).toEqual([{ x: 'A', y: 5 }]);
  });

  it('reads sankey node ids as names when the chart names no nodes', () => {
    const [layer] = convertMuiChart('sankey', {
      series: { data: { links: [{ source: 'x', target: 'y', value: 2 }, { source: 'y', target: 'z', value: Number.NaN }] } },
    }, SCOPE).layers;

    expect(layer.data).toEqual([{ source: 'x', target: 'y', value: 2 }]);
    expect(layer.selectors).toEqual(['#c path.MuiSankeyChart-link[data-link-source="x"][data-link-target="y"]']);
  });

  it('names funnel stages by a function label, else the category axis', () => {
    const [layer] = convertMuiChart('funnel', {
      categoryAxis: { categories: ['Visit', 'Cart'] },
      series: [{ data: [{ value: 5, label: () => 'Landing' }, { value: 2 }] }],
    }, SCOPE).layers;

    expect(layer.data).toEqual([{ x: 5, y: 'Landing' }, { x: 2, y: 'Cart' }]);
  });

  it('tells apart two sankey nodes that share a label', () => {
    const [layer] = convertMuiChart('sankey', {
      series: {
        data: {
          nodes: [{ id: 'o1', label: 'Other' }, { id: 'o2', label: 'Other' }, { id: 'x', label: 'X' }],
          links: [{ source: 'o1', target: 'x', value: 1 }, { source: 'x', target: 'o2', value: 1 }],
        },
      },
    }, SCOPE).layers;

    expect(layer.data).toEqual([
      { source: 'Other (o1)', target: 'X', value: 1 },
      { source: 'X', target: 'Other (o2)', value: 1 },
    ]);
  });

  it('reads repeated sankey links without selectors that would each match both ribbons', () => {
    const [layer] = convertMuiChart('sankey', {
      series: { data: { links: [{ source: 'a', target: 'b', value: 1 }, { source: 'a', target: 'b', value: 2 }] } },
    }, SCOPE, 'energy').layers;

    expect(layer.data).toHaveLength(2);
    expect(layer.selectors).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('chart "energy"'));
  });

  it('names the chart in its warnings', () => {
    convertMuiChart('bar', { renderer: 'svg-batch', xAxis: [{ data: ['A'] }], series: [{ data: [1] }] }, SCOPE, 'revenue');

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('chart "revenue"'));
  });
});

describe('findMuiChartElement with sparkline- and gauge-shaped props', () => {
  function e(): null {
    return null;
  }

  it('prefers a chart with series over a data-shaped element found first', () => {
    const tree = createElement('div', null, createElement(e, { data: [1] } as object), createElement(e, { series: [{ data: [2] }] } as object));

    expect(findMuiChartElement(tree)?.props.series).toEqual([{ data: [2] }]);
  });

  it('falls back to a minified sparkline or gauge when nothing surer is there', () => {
    expect(findMuiChartElement(createElement(e, { data: [1, 2] } as object))?.props.data).toEqual([1, 2]);
    expect(findMuiChartElement(createElement(e, { value: 40 } as object))?.props.value).toBe(40);
  });

  it('leaves a sparkline without MUI\'s keyboard prop, which it does not pass on', () => {
    function SparkLineChart(): null {
      return null;
    }
    const out = withMuiKeyboardNavigationDisabled(createElement(SparkLineChart, { data: [1] } as object)) as ReactElement<{ disableKeyboardNavigation?: boolean }>;

    expect(out.props.disableKeyboardNavigation).toBeUndefined();
  });

  it('leaves a gauge without MUI\'s keyboard prop, which it does not take', () => {
    function Gauge(): null {
      return null;
    }
    const out = withMuiKeyboardNavigationDisabled(createElement(Gauge, { value: 40 } as object)) as ReactElement<{ disableKeyboardNavigation?: boolean }>;

    expect(out.props.disableKeyboardNavigation).toBeUndefined();
  });
});

describe('convertMuiChartsToMaidr', () => {
  it('keeps the metadata and emits an empty subplot when the kind is unknown', () => {
    expect(convertMuiChartsToMaidr({ id: 'x', title: 'T' }, undefined, { series: [] }, SCOPE)).toEqual({
      id: 'x',
      title: 'T',
      subtitle: undefined,
      caption: undefined,
      subplots: [[{ layers: [] }]],
    });
  });
});

describe('a scatter chart on a log scale', () => {
  it('declares the axis logarithmic', () => {
    const [layer] = convertMuiChart('scatter', {
      xAxis: [{ scaleType: 'log' }],
      series: [{ data: [{ x: 1, y: 2 }, { x: 1000, y: 3 }] }],
    }, SCOPE).layers;

    expect(layer.axes?.x?.scale).toBe('log');
    expect(layer.axes?.y?.scale).toBeUndefined();
  });
});
