/**
 * The order an axis is read in, checked against Tableau Public.
 *
 * `recordedViews.json` holds the summary rows and the shelves of real
 * worksheets, exactly as the Embedding API returned them on 2 January 2027,
 * with the data source's id cut off each `fieldId`. The orders these tests
 * expect were read off the drawing of each view, not off its data.
 */

import type { TableauExtraction } from '@adapters/tableau/extractor';
import type {
  TableauDataType,
  TableauEncodingType,
  TableauFieldInstance,
  TableauWorksheetOverride,
  WorksheetSnapshot,
} from '@adapters/tableau/types';
import type { BarPoint, HeatmapData, LinePoint, SegmentedPoint } from '@type/grammar';
import type { FakeCell } from './helpers';
import { extractTableau } from '@adapters/tableau/extractor';
import { Orientation, TraceType } from '@type/grammar';
import {
  fakeColumn,
  fakeEncoding,
  fakeField,
  fakeMarksCard,
  fakeSnapshot,
  fakeValue,
  fakeVisualSpec,
} from './helpers';
import recordedViews from './recordedViews.json';

type RecordedField = Partial<TableauFieldInstance> & { name: string };

interface RecordedView {
  view: string;
  name: string;
  columns: { fieldName: string; fieldId: string; dataType: string }[];
  spec: {
    columnFields: RecordedField[];
    rowFields: RecordedField[];
    activeMarksSpecificationIndex: number;
    marks: { primitiveType: string; encodings: { type: string; field: RecordedField }[] }[];
  };
  /** A number is kept with its formatted text, as `[native, formatted]`. */
  rows: (string | null | [number, string])[][];
}

const field = (recorded: RecordedField): TableauFieldInstance => fakeField(recorded.name, recorded);

/** One recorded worksheet, as the reader would have handed it over. */
function recorded(name: string): WorksheetSnapshot {
  const view = (recordedViews as unknown as RecordedView[]).find(one => one.name === name);
  if (view === undefined) {
    throw new Error(`no recorded worksheet "${name}"`);
  }
  return fakeSnapshot({
    name,
    columns: view.columns.map((column, index) => ({
      ...fakeColumn(column.fieldName, column.dataType as TableauDataType, index),
      fieldId: column.fieldId,
    })),
    rows: view.rows.map(row => row.map((cell): FakeCell =>
      Array.isArray(cell) ? fakeValue(cell[0], cell[1]) : cell)),
    spec: fakeVisualSpec(
      view.spec.marks.map(card => fakeMarksCard(
        card.primitiveType,
        card.encodings.map(one => fakeEncoding(one.type as TableauEncodingType, field(one.field))),
      )),
      view.spec.activeMarksSpecificationIndex,
      { columnFields: view.spec.columnFields.map(field), rowFields: view.spec.rowFields.map(field) },
    ),
  });
}

/** Extract one worksheet, with the override it needs, if any. */
function extract(snapshot: WorksheetSnapshot, override: TableauWorksheetOverride = {}): TableauExtraction {
  return extractTableau([snapshot], { overrides: { [snapshot.name]: override } });
}

function dataOf(extraction: TableauExtraction): unknown {
  return extraction.maidr.subplots[0][0].layers[0].data;
}

function segments(extraction: TableauExtraction): SegmentedPoint[][] {
  return dataOf(extraction) as SegmentedPoint[][];
}

function series(extraction: TableauExtraction): (string | undefined)[] {
  return segments(extraction).map(one => one[0].z);
}

/** The values a cell's criteria select, in field order. */
function selected(extraction: TableauExtraction, row: number, col: number): unknown[] | undefined {
  return extraction.selection.cells.get('0')?.[row][col]?.map(criterion => criterion.value);
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

describe('the order Tableau draws an axis in', () => {
  let warn: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
  });

  const warnings = (): string[] => warn.mock.calls.map(([message]) => String(message));

  describe('a vertical bar chart', () => {
    it('reads the bars left to right, and selects the bar it reads', () => {
      const extraction = extract(recorded('Days Occupied Last 12 Months'));

      const points = dataOf(extraction) as BarPoint[];
      expect(points.map(point => point.x)).toEqual([
        '0',
        '1-30',
        '31-60',
        '61-90',
        '91-120',
        '121-150',
        '151-180',
        '181-210',
        '211-240',
        '241+',
      ]);
      expect(points[2].y).toBe(739);
      expect(points.map((_, index) => selected(extraction, 0, index))).toEqual(
        points.map(point => [point.x]),
      );
      expect(warn).not.toHaveBeenCalled();
    });

    it('reads a stack\'s bars left to right and keeps its segments from the bottom up', () => {
      const extraction = extract(
        recorded('Sheet 1'),
        { traceType: TraceType.STACKED, z: 'Region', y: 'SUM(Sales)' },
      );

      const data = segments(extraction);
      const categories = data[0].map(point => point.x);
      expect(categories.slice(0, 3)).toEqual(['Accessories', 'Appliances', 'Art']);
      expect(categories.at(-1)).toBe('Tables');
      expect(series(extraction)).toEqual(['South', 'West', 'East', 'Central']);
      expect(data[0][0].y).toBeCloseTo(0.162963, 5);
      data.forEach((row, r) => row.forEach((point, c) =>
        expect(selected(extraction, r, c)).toEqual([point.x, point.z])));
    });

    it('keeps the panes and turns round the bars inside them', () => {
      // Region, then Segment, on Columns, drawn West to South and, in each,
      // Consumer to Home Office. A second marks card lists the view again in
      // an order of its own.
      const extraction = extract(recorded('Kevin'), { y: 'SUM(Sales)' });

      expect(segments(extraction)[0].map(point => point.x)).toEqual(['West', 'East', 'Central', 'South']);
      expect(series(extraction)).toEqual(['Consumer', 'Corporate', 'Home Office']);
      expect(segments(extraction)[0][0].y).toBeCloseTo(363975, -1);
      expect(selected(extraction, 2, 3)).toEqual(['South', 'Home Office']);
    });

    it('places a category that the first series does not have', () => {
      const names = ['Category', 'Region'].map(name => fakeField(name));
      const sales = fakeField('SUM(Sales)', { role: 'measure', aggregation: 'sum', columnType: 'continuous' });
      const extraction = extract(fakeSnapshot({
        name: 'Sparse',
        columns: [fakeColumn('Category', 'string', 0), fakeColumn('Region', 'string', 1), fakeColumn('SUM(Sales)', 'float', 2)],
        // Drawn A, B, C, D; the South has no B and the West no D.
        rows: [['D', 'South', 1], ['C', 'South', 2], ['A', 'South', 3], ['C', 'West', 4], ['B', 'West', 5], ['A', 'West', 6]],
        spec: fakeVisualSpec(
          [fakeMarksCard('bar', [fakeEncoding('color', names[1])])],
          0,
          { columnFields: [names[0]], rowFields: [sales] },
        ),
      }));

      expect(segments(extraction)[0].map(point => point.x)).toEqual(['A', 'B', 'C', 'D']);
      expect(segments(extraction).map(row => row.map(point => point.y))).toEqual([
        [3, Number.NaN, 2, 1],
        [6, 5, 4, Number.NaN],
      ]);
      expect(selected(extraction, 0, 1)).toBeUndefined();
      expect(selected(extraction, 1, 1)).toEqual(['B', 'West']);
      expect(warn).not.toHaveBeenCalled();
    });
  });

  describe('a horizontal bar chart', () => {
    const horizontal = { orientation: Orientation.HORIZONTAL };
    const bottomUp = ['South', 'Central', 'East', 'West'];

    it('keeps the bars of one pane from the bottom up', () => {
      const extraction = extract(recorded('STACKED BAR CHART'), { ...horizontal, traceType: TraceType.STACKED });

      expect(segments(extraction)[0].map(point => point.y)).toEqual(bottomUp);
      expect(series(extraction)).toEqual(['2022', '2021', '2020', '2019']);
    });

    it('reads the panes from the bottom up', () => {
      // Region, then Measure Names, on Rows: West is the top pane, and 2022
      // the top bar of each.
      const extraction = extract(recorded('SIDE BY SIDE BARS'), horizontal);

      expect(segments(extraction)[0].map(point => point.y)).toEqual(bottomUp);
      expect(series(extraction)).toEqual(['2021', '2022']);
      expect(selected(extraction, 1, 3)).toEqual(['West', '2022']);
    });

    it('reads panes side by side left to right', () => {
      const extraction = extract(recorded('BUTTERFLY'), horizontal);

      expect(segments(extraction)[0].map(point => point.y)).toEqual(bottomUp);
      expect(series(extraction)).toEqual(['2021 ', '2022']);
    });

    it('merges the runs of an incomplete grid', () => {
      // 2016 has three months, and the year is a whole number, which the
      // adapter classifies as a measure.
      const extraction = extract(recorded('Heat Map'), horizontal);

      const months = [...new Set(segments(extraction).flat().map(point => point.y))];
      expect(months).toEqual([...MONTHS].reverse());
    });

    it('leaves the order of a layer nobody declared horizontal alone', () => {
      const extraction = extract(recorded('SIDE BY SIDE BARS'));

      expect(segments(extraction)[0].map(point => point.x)).toEqual(['West', 'East', 'Central', 'South']);
    });
  });

  it('reads a highlight table from its top left corner', () => {
    const extraction = extract(recorded('Heatmap'));

    const { x, y, points } = dataOf(extraction) as HeatmapData;
    expect(x).toEqual(['Furniture', 'Office Supplies', 'Technology']);
    expect(y).toEqual([
      'Alabama',
      'Arkansas',
      'Florida',
      'Georgia',
      'Mississippi',
      'North Carolina',
      'South Carolina',
      'Tennessee',
      'Texas',
    ]);
    expect(points[8][1]).toBeCloseTo(-18584.64, 1);
    // The heatmap model turns its rows over, and the index with them.
    expect(selected(extraction, 0, 1)).toEqual(['Office Supplies', 'Texas']);
  });

  it('leaves a line with a discrete axis alone', () => {
    const extraction = extract(recorded('Slope Graph'));

    for (const line of dataOf(extraction) as LinePoint[][]) {
      expect(line.map(point => point.x)).toEqual(['PYTD', 'YTD']);
    }
  });

  it('leaves a view that mixes lines with bars alone', () => {
    // The lines are listed left to right and the bars right to left.
    const extraction = extract(recorded('Slopegraph (Rank)'), { traceType: TraceType.DODGED });

    expect(segments(extraction)[0].map(point => point.x)).toEqual(['2015', '2018']);
  });

  it('keeps the row order without a visual specification', () => {
    const { spec: _spec, ...snapshot } = recorded('Days Occupied Last 12 Months');

    const extraction = extract(snapshot);

    expect((dataOf(extraction) as BarPoint[])[0].x).toBe('241+');
  });

  describe('a view whose rows do not settle the order', () => {
    // Color splits the bars into two groups before the axis orders them, and
    // the top bar is alone in the second.
    const name = 'Entire Home Listings';
    const topDown = ['Entire home/apt', 'Private room', 'Hotel room', 'Shared room'];

    it('says so, and how to give the order', () => {
      extract(recorded(name), { orientation: Orientation.HORIZONTAL });

      expect(warnings()).toEqual([expect.stringMatching(/"Entire Home Listings".*"Room Type".*xOrder/)]);
    });

    it('says so when two runs order the same bars differently', () => {
      const names = ['Category', 'Region'].map(name => fakeField(name));
      const sales = fakeField('SUM(Sales)', { role: 'measure', aggregation: 'sum', columnType: 'continuous' });
      extract(fakeSnapshot({
        name: 'Opposed',
        columns: [fakeColumn('Category', 'string', 0), fakeColumn('Region', 'string', 1), fakeColumn('SUM(Sales)', 'float', 2)],
        rows: [['B', 'South', 1], ['A', 'South', 2], ['A', 'West', 3], ['B', 'West', 4]],
        spec: fakeVisualSpec(
          [fakeMarksCard('bar', [fakeEncoding('color', names[1])])],
          0,
          { columnFields: [names[0]], rowFields: [sales] },
        ),
      }));

      expect(warnings()).toEqual([expect.stringMatching(/"Opposed".*xOrder/)]);
    });

    it('takes the order from xOrder, top to bottom on a horizontal layer', () => {
      const extraction = extract(
        recorded(name),
        { orientation: Orientation.HORIZONTAL, xOrder: topDown },
      );

      const [other] = segments(extraction);
      expect(other.map(point => point.y)).toEqual([...topDown].reverse());
      expect(selected(extraction, 0, 0)).toEqual(['Shared room', 'Other']);
      expect(warn).not.toHaveBeenCalled();
    });
  });

  describe('xOrder', () => {
    it('puts the values it names first, and ignores one the view lacks', () => {
      const extraction = extract(
        recorded('Days Occupied Last 12 Months'),
        { xOrder: ['241+', 'never', '0'] },
      );

      expect((dataOf(extraction) as BarPoint[]).slice(0, 3).map(point => point.x)).toEqual(['241+', '0', '1-30']);
      expect(selected(extraction, 0, 0)).toEqual(['241+']);
    });

    it('orders every series of a line', () => {
      const extraction = extract(recorded('Slope Graph'), { xOrder: ['YTD', 'PYTD'] });

      const lines = dataOf(extraction) as LinePoint[][];
      expect(lines.map(line => line[0].z)).toEqual(['Sales', 'R&D', 'Marketing', 'IT', 'HR', 'Finance']);
      expect(lines.every(line => line[0].x === 'YTD' && line[1].x === 'PYTD')).toBe(true);
      expect(selected(extraction, 0, 0)).toEqual(['YTD', 'Sales']);
    });

    it('warns when none of its values is in the view', () => {
      const extraction = extract(recorded('Days Occupied Last 12 Months'), { xOrder: ['never'] });

      expect((dataOf(extraction) as BarPoint[])[0].x).toBe('0');
      expect(warnings()).toEqual([expect.stringContaining('no value of xOrder')]);
    });
  });
});
