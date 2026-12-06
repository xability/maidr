import type { Context } from '@model/context';
import type { AudioService } from '@service/audio';
import type { DisplayService } from '@service/display';
import type { TextService } from '@service/text';
import type { TextViewModel } from '@state/viewModel/textViewModel';
import type { MaidrLayer } from '@type/grammar';
import type { PlotState } from '@type/state';
import { AnnouncePositionCommand } from '@command/describe';
import { describe, expect, jest, test } from '@jest/globals';
import { TraceFactory } from '@model/factory';
import { Orientation, PieDirection, TraceType } from '@type/grammar';

/**
 * Where `p` says the reader is, on traces whose pan is not an index.
 *
 * The position was read from the stereo pan, and these traces pan by where a
 * point is drawn: a radar by the sine of a spoke's angle ("Position is
 * 1.9330127018922194 of 2"), a gantt by the fraction of the time axis
 * ("column 1.18 of 2"), a sequence diagram by the lane a message arrives at,
 * a ROC curve by its x. A tree panned across its whole depth, so a lone card
 * in a kanban's second column was "column 3 of 4" where left and right said
 * there was nothing beside it.
 *
 * Built from real traces: a hand-made state with an index for a pan is what
 * let this through.
 */

/**
 * What `p` announces on a state.
 *
 * @param state - The trace state
 * @param mode - The text mode
 * @returns The announcement
 */
function announce(state: PlotState, mode: 'verbose' | 'terse' = 'verbose'): string {
  const update = jest.fn();
  const command = new AnnouncePositionCommand(
    { state } as unknown as Context,
    { isTerse: () => mode === 'terse', isOff: () => false, markFirstNavigation: () => {} } as unknown as TextService,
    { update, warnIfTextOff: () => false } as unknown as TextViewModel,
    {} as unknown as AudioService,
    {} as unknown as DisplayService,
  );
  command.execute();
  return String(update.mock.calls[0][0]);
}

/**
 * A trace's state with the cursor at a cell.
 *
 * @param layer - The layer
 * @param row - The row
 * @param col - The column
 * @returns The state
 */
function at(layer: MaidrLayer, row: number, col: number): PlotState {
  const trace = TraceFactory.create(layer);
  trace.moveToIndex(row, col);
  return trace.state;
}

describe('a radar', () => {
  test('is at a spoke of its spokes', () => {
    const layer = {
      id: 'radar',
      type: TraceType.RADAR,
      axes: { x: { label: 'Skill' }, y: { label: 'Score' } },
      data: [
        [{ x: 'a', y: 1, fill: 'P' }, { x: 'b', y: 2, fill: 'P' }, { x: 'c', y: 3, fill: 'P' }, { x: 'd', y: 4, fill: 'P' }],
        [{ x: 'a', y: 2, fill: 'Q' }, { x: 'b', y: 3, fill: 'Q' }, { x: 'c', y: 4, fill: 'Q' }, { x: 'd', y: 1, fill: 'Q' }],
      ],
    } as unknown as MaidrLayer;

    expect(announce(at(layer, 1, 1))).toMatch(/^Series 2 of 2, .*Position is 2 of 4$/);
    expect(announce(at(layer, 1, 0), 'terse')).toMatch(/, 0%$/);
  });

  test('of one series is at a spoke of its spokes', () => {
    const layer = {
      id: 'radar',
      type: TraceType.RADAR,
      data: [[{ x: 'a', y: 1 }, { x: 'b', y: 2 }, { x: 'c', y: 3 }]],
    } as unknown as MaidrLayer;

    expect(announce(at(layer, 0, 1))).toBe('Position is 2 of 3');
  });
});

describe('a polar area', () => {
  const HOURS = [42, 28, 15, 22, 61, 78, 54, 33];
  const WIND = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

  /**
   * A polar area layer of one series.
   *
   * @param extra - Keys the layer declares beyond its data
   * @param names - The wedges, in the order they are drawn
   * @returns The layer
   */
  function wedges(extra: Partial<MaidrLayer> = {}, names: string[] = WIND): MaidrLayer {
    return {
      id: 'polar',
      type: TraceType.POLAR_AREA,
      axes: { x: { label: 'Direction' }, y: { label: 'Hours' } },
      data: [names.map((x, index) => ({ x, y: HOURS[index % HOURS.length] }))],
      ...extra,
    } as unknown as MaidrLayer;
  }

  test('is at a wedge of its wedges and at the clock position the wedge is centred on', () => {
    // "Position is 1 of 8", "Position is 3 of 8" and so on before: which
    // wedge, and not where it is. Eight wedges are centred an hour and a
    // half apart, so every other one is rounded to the hour.
    const layer = wedges();

    expect(WIND.map((_, col) => announce(at(layer, 0, col)))).toEqual([
      'Position is 1 of 8, at 12 o\'clock',
      'Position is 2 of 8, at 2 o\'clock',
      'Position is 3 of 8, at 3 o\'clock',
      'Position is 4 of 8, at 5 o\'clock',
      'Position is 5 of 8, at 6 o\'clock',
      'Position is 6 of 8, at 8 o\'clock',
      'Position is 7 of 8, at 9 o\'clock',
      'Position is 8 of 8, at 11 o\'clock',
    ]);
  });

  test('of twelve wedges is at each hour', () => {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const layer = wedges({}, months);

    expect(months.map((_, col) => announce(at(layer, 0, col), 'terse'))).toEqual([
      'at 12 o\'clock',
      ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(hour => `at ${hour} o'clock`),
    ]);
  });

  test('is placed from where the layer says its first wedge points, the way it says they run', () => {
    // The Recharts coxcomb: six wedges counterclockwise from 3 o'clock, the
    // first centred at 2. Right starts at June, at 4 o'clock, and goes round
    // clockwise to January.
    const layer = wedges(
      { startAngle: 60, direction: PieDirection.COUNTERCLOCKWISE },
      ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'],
    );

    expect([0, 1, 2, 3, 4, 5].map(col => announce(at(layer, 0, col)))).toEqual([
      'Position is 1 of 6, at 4 o\'clock',
      'Position is 2 of 6, at 6 o\'clock',
      'Position is 3 of 6, at 8 o\'clock',
      'Position is 4 of 6, at 10 o\'clock',
      'Position is 5 of 6, at 12 o\'clock',
      'Position is 6 of 6, at 2 o\'clock',
    ]);
  });

  test('of several series names the series, then the wedge and where it is', () => {
    const layer = {
      id: 'polar',
      type: TraceType.POLAR_AREA,
      axes: { x: { label: 'Direction' }, y: { label: 'Hours' }, z: { label: 'Season' } },
      data: [
        [{ x: 'N', y: 4, z: 'Winter' }, { x: 'E', y: 2, z: 'Winter' }, { x: 'S', y: 6, z: 'Winter' }, { x: 'W', y: 5, z: 'Winter' }],
        [{ x: 'N', y: 3, z: 'Summer' }, { x: 'E', y: 1, z: 'Summer' }, { x: 'S', y: 7, z: 'Summer' }, { x: 'W', y: 2, z: 'Summer' }],
      ],
    } as unknown as MaidrLayer;

    expect(announce(at(layer, 1, 3))).toBe('Series 2 of 2, Season is Summer, Position is 4 of 4, at 9 o\'clock');
    expect(announce(at(layer, 1, 3), 'terse')).toBe('Summer, at 9 o\'clock');
  });

  test('of one wedge is the whole circle', () => {
    expect(announce(at(wedges({}, ['All']), 0, 0))).toBe('Position is 1 of 1, the whole circle');
  });

  test('leaves a radar at a spoke of its spokes, with no clock position', () => {
    // A radar's spoke is a place on an outline, not a mark that fills an arc.
    const layer = { ...wedges(), type: TraceType.RADAR } as MaidrLayer;

    expect(announce(at(layer, 0, 2))).toBe('Position is 3 of 8');
    expect(announce(at(layer, 0, 2), 'terse')).toBe('29%');
  });
});

describe('a gantt chart', () => {
  test('is at an interval of its lane, and a lane of one task keeps its row', () => {
    const layer = {
      id: 'gantt',
      type: TraceType.GANTT,
      orientation: Orientation.HORIZONTAL,
      data: {
        points: [
          [{ x: 'Design', start: 0, end: 30 }, { x: 'Design', start: 60, end: 75 }],
          [{ x: 'Build', start: 30, end: 100 }],
        ],
      },
    } as unknown as MaidrLayer;

    expect(announce(at(layer, 0, 1))).toBe('Position is column 2 of 2, row 1 of 2');
    // "Position is 1 of 1" before: the row the reader was on was dropped.
    expect(announce(at(layer, 1, 0))).toBe('Position is column 1 of 1, row 2 of 2');
  });

  test('on a lane with no interval is at a lane of the lanes, never "of 0"', () => {
    // An empty lane is a row the data shape exists to express; its braille
    // row is empty, so it has no column to name.
    const lane = {
      ...at({
        id: 'gantt',
        type: TraceType.GANTT,
        data: { points: [[{ x: 'Design', start: 0, end: 30 }]] },
      } as unknown as MaidrLayer, 0, 0),
    } as PlotState & { braille: object };
    lane.braille = { empty: false, id: 'gantt', values: [[30], [], [70]], min: [30, 0, 70], max: [30, 0, 70], row: 1, col: 0 };

    expect(announce(lane)).toBe('Position is 2 of 3');
  });
});

describe('an interval chart drawn sideways', () => {
  test('is at a section of its interval and a study of the studies, as they are drawn', () => {
    // The studies run down the page and Up and Down walk them (#1688), and
    // the lower bound, the estimate and the upper bound lie across each. The
    // grid still lists the studies as its columns, and read as the grid has
    // them the second study's estimate was "column 2 of 5, row 2 of 3": Down
    // to the next study counted a column on, and Right to the upper bound a
    // row.
    const studies = [
      { x: 'Silva 2018', y: 0.62, yMin: 0.41, yMax: 0.94 },
      { x: 'Nguyen 2020', y: 1.34, yMin: 0.98, yMax: 1.83 },
      { x: 'Okafor 2022', y: 1.71, yMin: 1.22, yMax: 2.4 },
      { x: 'Haddad 2023', y: 1.05, yMin: 0.6, yMax: 1.84 },
      { x: 'Pooled', y: 1.28, yMin: 1.02, yMax: 1.61, pooled: true },
    ];
    const forest = {
      id: 'forest',
      type: TraceType.FOREST,
      orientation: Orientation.HORIZONTAL,
      axes: { x: { label: 'Odds ratio' }, y: { label: 'Study' } },
      data: studies,
    } as unknown as MaidrLayer;
    const upright = { ...forest, orientation: Orientation.VERTICAL } as MaidrLayer;

    expect(announce(at(forest, 1, 0))).toBe('Position is column 2 of 3, row 1 of 5');
    expect(announce(at(forest, 2, 3))).toBe('Position is column 3 of 3, row 4 of 5');
    expect(announce(at(forest, 0, 4), 'terse')).toBe('0%, 100%');
    // Drawn upright the studies stand side by side, and are columns.
    expect(announce(at(upright, 2, 3))).toBe('Position is column 4 of 5, row 3 of 3');
    expect(announce(at(upright, 0, 4), 'terse')).toBe('100%, 0%');
  });

  test('of error bars is at a sample of the samples', () => {
    const layer = {
      id: 'errors',
      type: TraceType.ERROR_BAR,
      orientation: Orientation.HORIZONTAL,
      data: [
        { x: 'A', y: 1.24, yMin: 0.9, yMax: 1.6 },
        { x: 'B', y: 0.8, yMin: 0.5, yMax: 1.1 },
        { x: 'C', y: 1.5, yMin: 1.1, yMax: 2 },
        { x: 'D', y: 1.1, yMin: 0.7, yMax: 1.5 },
      ],
    } as unknown as MaidrLayer;

    expect(announce(at(layer, 1, 0))).toBe('Position is column 2 of 3, row 1 of 4');
    expect(announce(at({ ...layer, orientation: Orientation.VERTICAL } as MaidrLayer, 1, 0)))
      .toBe('Position is column 1 of 4, row 2 of 3');
  });

  test('of dumbbells is at an end of the pair and a category of the categories', () => {
    // "column 3 of 3, row 1 of 2" before, on Malta's 1990 end, the third
    // dumbbell down the page.
    const layer = {
      id: 'dumbbell',
      type: TraceType.DUMBBELL,
      orientation: Orientation.HORIZONTAL,
      data: {
        startLabel: '1990',
        endLabel: '2020',
        points: [
          { x: 'Denmark', start: 71.2, end: 78.4 },
          { x: 'Latvia', start: 74.6, end: 69.5 },
          { x: 'Malta', start: 76.0, end: 76.0 },
        ],
      },
    } as unknown as MaidrLayer;

    expect(announce(at(layer, 0, 2))).toBe('Position is column 1 of 2, row 3 of 3');
    expect(announce(at(layer, 1, 0))).toBe('Position is column 2 of 2, row 1 of 3');
    expect(announce(at({ ...layer, orientation: Orientation.VERTICAL } as MaidrLayer, 0, 2)))
      .toBe('Position is column 3 of 3, row 1 of 2');
  });
});

describe('a chart whose categories run down the page', () => {
  /**
   * What `p` says after each key, on a trace the keys have entered.
   *
   * @param layer - The layer
   * @param keys - The directions to move in, after the key that enters
   * @returns The announcement after each
   */
  function walk(layer: MaidrLayer, keys: ('UPWARD' | 'DOWNWARD' | 'FORWARD' | 'BACKWARD')[]): string[] {
    const trace = TraceFactory.create(layer);
    trace.moveOnce('FORWARD');
    return keys.map((key) => {
      trace.moveOnce(key);
      return announce(trace.state);
    });
  }

  const pyramid = {
    id: 'pyramid',
    type: TraceType.DIVERGING,
    orientation: Orientation.HORIZONTAL,
    // Nothing is drawn to measure, so the layer says where its first band is.
    firstCategory: 'top',
    axes: { x: { label: 'People' }, y: { label: 'Age band' }, z: { label: 'Sex' } },
    data: [
      [{ x: -12, y: '0-14', z: 'Men' }, { x: -11, y: '15-29', z: 'Men' }, { x: -9, y: '30-44', z: 'Men' }],
      [{ x: 11, y: '0-14', z: 'Women' }, { x: 10, y: '15-29', z: 'Women' }, { x: 9, y: '30-44', z: 'Women' }],
    ],
  } as unknown as MaidrLayer;

  test('counts a row on with Down and a column on with Right, on a population pyramid', () => {
    // "column 2 of 3, row 1 of 3" after Down and "column 2 of 3, row 2 of 3"
    // after Right, before: the age band read as the column. The third place
    // across is the balance the trace appends past the two sides.
    expect(walk(pyramid, ['DOWNWARD', 'FORWARD', 'DOWNWARD'])).toEqual([
      'Position is column 1 of 3, row 2 of 3',
      'Position is column 2 of 3, row 2 of 3',
      'Position is column 2 of 3, row 3 of 3',
    ]);
  });

  test('keeps the band as the column on a Likert chart drawn upright', () => {
    const upright = {
      ...pyramid,
      orientation: Orientation.VERTICAL,
      axes: { x: { label: 'Age band' }, y: { label: 'People' }, z: { label: 'Sex' } },
      data: (pyramid.data as { x: number; y: string; z: string }[][])
        .map(side => side.map(({ x, y, z }) => ({ x: y, y: x, z }))),
    } as unknown as MaidrLayer;

    expect(walk(upright, ['FORWARD', 'UPWARD'])).toEqual([
      'Position is column 2 of 3, row 1 of 3',
      'Position is column 2 of 3, row 2 of 3',
    ]);
  });

  test('reads a mosaic drawn on its side the same way', () => {
    const mosaic = {
      id: 'mosaic',
      type: TraceType.MOSAIC,
      orientation: Orientation.HORIZONTAL,
      firstCategory: 'top',
      axes: { x: { label: 'Proportion' }, y: { label: 'Class' }, z: { label: 'Outcome' } },
      data: [
        [{ x: 120, y: 'First', z: 'Died' }, { x: 160, y: 'Second', z: 'Died' }, { x: 520, y: 'Third', z: 'Died' }],
        [{ x: 200, y: 'First', z: 'Survived' }, { x: 110, y: 'Second', z: 'Survived' }, { x: 180, y: 'Third', z: 'Survived' }],
      ],
    } as unknown as MaidrLayer;

    const [down, right] = walk(mosaic, ['DOWNWARD', 'FORWARD']);

    expect(down).toMatch(/^Position is column 1 of \d, row 2 of 3$/);
    expect(right).toMatch(/^Position is column 2 of \d, row 2 of 3$/);
    expect(announce(at(mosaic, 0, 2), 'terse')).toMatch(/^0%, 100%$/);
  });

  test('reads a stacked area drawn on its side by the position up the band and the band across', () => {
    const bands = {
      id: 'bands',
      type: TraceType.STACKED_AREA,
      orientation: Orientation.HORIZONTAL,
      firstCategory: 'top',
      axes: { x: { label: 'Depth (m)' }, y: { label: 'Temperature' } },
      data: [
        [{ x: 0, y: 10 }, { x: 10, y: 12 }, { x: 20, y: 9 }, { x: 30, y: 7 }],
        [{ x: 0, y: 3 }, { x: 10, y: 4 }, { x: 20, y: 5 }, { x: 30, y: 2 }],
      ],
    } as unknown as MaidrLayer;

    // "column 2 of 4, row 1 of 2" after Down, before.
    expect(walk(bands, ['DOWNWARD', 'FORWARD'])).toEqual([
      'Position is column 1 of 2, row 2 of 4',
      'Position is column 2 of 2, row 2 of 4',
    ]);
    expect(walk({ ...bands, orientation: undefined } as MaidrLayer, ['FORWARD', 'UPWARD'])).toEqual([
      'Position is column 2 of 4, row 1 of 2',
      'Position is column 2 of 4, row 2 of 2',
    ]);
  });

  test('leaves a horizontal stacked bar naming its bar and its series', () => {
    const stacked = {
      id: 'stacked',
      type: TraceType.STACKED,
      orientation: Orientation.HORIZONTAL,
      firstCategory: 'top',
      axes: { x: { label: 'Passengers' }, y: { label: 'Class' }, z: { label: 'Survived' } },
      data: [
        [{ x: 80, y: 'First', z: 'No' }, { x: 97, y: 'Second', z: 'No' }],
        [{ x: 136, y: 'First', z: 'Yes' }, { x: 87, y: 'Second', z: 'Yes' }],
      ],
    } as unknown as MaidrLayer;

    expect(walk(stacked, ['DOWNWARD'])).toEqual(['Position is 2 of 2, Survived is No']);
  });
});

describe('a sequence diagram', () => {
  test('is at a message of the messages, not at the lane it arrives at', () => {
    const layer = {
      id: 'sequence',
      type: TraceType.SEQUENCE,
      data: {
        participants: [{ id: 'A' }, { id: 'B' }, { id: 'C' }],
        messages: [
          { from: 'A', to: 'B', text: 'one' },
          { from: 'B', to: 'C', text: 'two' },
          { from: 'B', to: 'A', text: 'three' },
        ],
      },
    } as unknown as MaidrLayer;

    expect(announce(at(layer, 0, 2))).toBe('Position is column 3 of 3, row 1 of 4');
  });
});

describe('a ROC curve', () => {
  test('is at a point of its points, not at the fraction of the x axis', () => {
    const layer = {
      id: 'roc',
      type: TraceType.ROC,
      axes: { x: { label: 'False positive rate' }, y: { label: 'True positive rate' } },
      data: [
        [{ x: 0, y: 0, fill: 'A' }, { x: 0.3, y: 0.6, fill: 'A' }, { x: 1, y: 1, fill: 'A' }],
        [{ x: 0, y: 0, fill: 'B' }, { x: 0.2, y: 0.8, fill: 'B' }, { x: 1, y: 1, fill: 'B' }],
      ],
    } as unknown as MaidrLayer;

    expect(announce(at(layer, 1, 1))).toMatch(/^Curve 2 of 2, .*Position is 2 of 3$/);
  });
});

describe('a rug', () => {
  /**
   * Four observations listed out of order on an axis from 0 to 10. They are
   * walked ascending -- 1.2, 1.5, 2.2, 9.4 -- and two of them share the first
   * 2.5-second bin of the braille strip with a third.
   */
  const LATENCY = {
    id: 'rug',
    type: TraceType.RUG,
    axes: { x: { label: 'Seconds', min: 0, max: 10, tickStep: 2.5 } },
    data: [{ x: 2.2 }, { x: 1.5 }, { x: 9.4 }, { x: 1.2 }],
  } as unknown as MaidrLayer;

  test('is at an observation of its observations, not at the fraction of the axis', () => {
    // "Position is 1.12 of 2" before: the pan's 1.2 / 10 of the way along.
    expect(announce(at(LATENCY, 0, 0))).toBe('Position is 1 of 4');
    // The second and third share a braille cell; the position does not.
    expect(announce(at(LATENCY, 0, 2))).toBe('Position is 3 of 4');
    expect(announce(at(LATENCY, 0, 3))).toBe('Position is 4 of 4');
    expect(announce(at(LATENCY, 0, 1), 'terse')).toBe('33%');
  });
});

describe('a sankey', () => {
  /**
   * Mermaid's example: three sources, a node they feed, and three sinks.
   * MAIDR stages it as Solar, Wind and Gas; Electricity and Heating; Homes
   * and Industry -- columns of three, two and two.
   */
  const ENERGY = {
    id: 'sankey',
    type: TraceType.SANKEY,
    data: [
      { source: 'Solar', target: 'Electricity', value: 40 },
      { source: 'Wind', target: 'Electricity', value: 35 },
      { source: 'Gas', target: 'Electricity', value: 60 },
      { source: 'Gas', target: 'Heating', value: 45 },
      { source: 'Electricity', target: 'Homes', value: 70 },
      { source: 'Electricity', target: 'Industry', value: 65 },
    ],
  } as unknown as MaidrLayer;

  test('is at a node of the column the arrows walk, not of the tallest column', () => {
    // The cursor is addressed `[index within the stage][stage]`. Read from the
    // pan, every column was as tall as the tallest: Industry, the last of two,
    // was "row 2 of 3" and Down from it said there was nothing more.
    expect(announce(at(ENERGY, 0, 1))).toBe('Position is column 2 of 3, row 1 of 2');
    expect(announce(at(ENERGY, 1, 2))).toBe('Position is column 3 of 3, row 2 of 2');
    expect(announce(at(ENERGY, 2, 0))).toBe('Position is column 1 of 3, row 3 of 3');
    expect(announce(at(ENERGY, 1, 2), 'terse')).toBe('100%, 100%');
  });

  test('alone in its column is still at a column and a row', () => {
    // A single source, alone in the first column, and the node it feeds,
    // alone in the second. Counted against their own columns they had no
    // row to name, and said "Position is 1 of 3" and "Position is 2 of 3"
    // while the two nodes of the last column said column and row.
    const layer = {
      id: 'sankey',
      type: TraceType.SANKEY,
      data: [
        { source: 'A', target: 'B', value: 5 },
        { source: 'B', target: 'C', value: 3 },
        { source: 'B', target: 'D', value: 2 },
      ],
    } as unknown as MaidrLayer;

    expect(announce(at(layer, 0, 0))).toBe('Position is column 1 of 3, row 1 of 1');
    expect(announce(at(layer, 0, 1))).toBe('Position is column 2 of 3, row 1 of 1');
    expect(announce(at(layer, 0, 1), 'terse')).toBe('50%, 0%');
    expect(announce(at(layer, 1, 2))).toBe('Position is column 3 of 3, row 2 of 2');
  });

  test('of a chain, one node to a column, is a place along it', () => {
    const layer = {
      id: 'sankey',
      type: TraceType.SANKEY,
      data: [
        { source: 'A', target: 'B', value: 5 },
        { source: 'B', target: 'C', value: 5 },
      ],
    } as unknown as MaidrLayer;

    expect(announce(at(layer, 0, 1))).toBe('Position is 2 of 3');
  });

  test('of one stage, a cycle, is in its one column', () => {
    // A chord diagram, or any flow that cycles, is one stage holding every
    // node; the pan spreads it over two columns so it is not dead centre.
    const layer = {
      id: 'chord',
      type: TraceType.CHORD,
      data: [
        { source: 'A', target: 'B', value: 3 },
        { source: 'B', target: 'C', value: 2 },
        { source: 'C', target: 'A', value: 1 },
      ],
    } as unknown as MaidrLayer;

    expect(announce(at(layer, 1, 0))).toBe('Position is column 1 of 1, row 2 of 3');
  });
});

describe('a tree', () => {
  const BOARD = {
    id: 'board',
    type: TraceType.TREE,
    axes: { x: { label: 'Card' } },
    data: [
      { x: 'To do' },
      { x: 'a', path: ['To do'] },
      { x: 'b', path: ['To do'] },
      { x: 'Doing' },
      { x: 'c', path: ['Doing'] },
    ],
  } as unknown as MaidrLayer;

  test('is at a place among the siblings the arrows walk, at its level', () => {
    // "column 3 of 3, row 2 of 2" before: c is the third card of the depth,
    // and the only one in Doing.
    expect(announce(at(BOARD, 1, 2))).toBe('Level 2 of 2, Position is 1 of 1 in Doing');
    expect(announce(at(BOARD, 0, 1))).toBe('Level 1 of 2, Position is 2 of 2');
    expect(announce(at(BOARD, 1, 2), 'terse')).toBe('0%, 100%');
  });

  test('of one level has no level to name', () => {
    const flat = { ...BOARD, data: [{ x: 'a' }, { x: 'b' }, { x: 'c' }] } as unknown as MaidrLayer;

    expect(announce(at(flat, 0, 1))).toBe('Position is 2 of 3');
    expect(announce(at(flat, 0, 1), 'terse')).toBe('50%');
  });

  test('drawn as a sunburst is at its place among its siblings, not round the dial', () => {
    const sunburst = { ...BOARD, type: TraceType.SUNBURST, data: [
      { x: 'To do', y: 2 },
      { x: 'a', y: 1, path: ['To do'] },
      { x: 'b', y: 1, path: ['To do'] },
      { x: 'Doing', y: 1 },
      { x: 'c', y: 1, path: ['Doing'] },
    ] } as unknown as MaidrLayer;

    expect(announce(at(sunburst, 1, 1))).toBe('Level 2 of 2, Position is 2 of 2 in To do');
  });
});

describe('a directed graph', () => {
  /**
   * A small network in two blocks. The top level is input, block1, block2
   * and dense; the second depth holds block1's three layers, then block2's
   * two.
   */
  const NETWORK = {
    id: 'graph',
    type: TraceType.DIRECTED_GRAPH,
    axes: { x: { label: 'Layer' } },
    data: [
      { id: 'input' },
      { id: 'block1/conv1', label: 'conv1', path: ['block1'], inputs: ['input'] },
      { id: 'block1/conv2', label: 'conv2', path: ['block1'], inputs: ['block1/conv1'] },
      { id: 'block1/add', label: 'add', path: ['block1'], inputs: ['block1/conv2', 'input'] },
      { id: 'block2/conv', label: 'conv', path: ['block2'], inputs: ['block1/add'] },
      { id: 'block2/pool', label: 'pool', path: ['block2'], inputs: ['block2/conv'] },
      { id: 'dense', inputs: ['block2/pool'] },
    ],
  } as unknown as MaidrLayer;

  test('is at a place among the items of its scope, at its depth, as a tree\'s node is', () => {
    // "column 1 of 4, row 1 of 2" and "column 2 of 2, row 2 of 2" before:
    // the pan's place in the scope and depth of nesting, read as a column
    // and a row of a drawing that has neither.
    expect(announce(at(NETWORK, 0, 0))).toBe('Level 1 of 2, Position is 1 of 4');
    expect(announce(at(NETWORK, 1, 4))).toBe('Level 2 of 2, Position is 2 of 2 in block2');
    expect(announce(at(NETWORK, 0, 1), 'terse')).toBe('33%, 0%');
  });

  test('without scopes is at a place along its one level', () => {
    const chain = {
      ...NETWORK,
      data: [{ id: 'load' }, { id: 'clean', inputs: ['load'] }, { id: 'fit', inputs: ['clean'] }],
    } as unknown as MaidrLayer;

    expect(announce(at(chain, 0, 1))).toBe('Position is 2 of 3');
  });
});
