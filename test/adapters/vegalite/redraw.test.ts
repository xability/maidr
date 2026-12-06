/**
 * Following a Vega view's redraws (#1817): the callback runs once the view's
 * runs have stopped, and only when the rows it draws changed.
 */
import type { VegaView } from '@adapters/vegalite/types';
import {
  drawnFingerprint,
  followVegaRedraws,
  REDRAW_MAX_WAIT_MS,
  REDRAW_QUIET_MS,
} from '@adapters/vegalite/redraw';

type Handler = (name: string, value: unknown) => void;

interface FakeView {
  view: VegaView;
  /** The rows the bar mark draws; replace to change what is drawn. */
  rows: Record<string, unknown>[];
  /** The colour items are drawn in, as a hover would change it. */
  fill: string;
  /** Calls every listener of a dataset, as Vega does during a run. */
  fire: (name: string) => void;
  /** The listeners added, by dataset. */
  listeners: Map<string, Handler[]>;
}

/**
 * A view with two datasets, `table` and a selection store, drawing one bar
 * mark from its rows.
 * @returns The view and the means to change it
 */
function fakeView(): FakeView {
  const listeners = new Map<string, Handler[]>();
  const fake: FakeView = {
    rows: [{ a: 'Mon', b: 3 }, { a: 'Tue', b: 5 }],
    fill: 'steelblue',
    listeners,
    fire: name => (listeners.get(name) ?? []).forEach(handler => handler(name, [])),
    view: undefined as unknown as VegaView,
  };
  fake.view = {
    container: () => null,
    data: () => fake.rows,
    runAsync: async () => fake.view,
    scale: () => undefined,
    getState: () => ({ data: { table: {}, hl_store: {} } }),
    scenegraph: () => ({
      root: {
        marktype: 'group',
        items: [{
          datum: {},
          items: [{
            marktype: 'rect',
            role: 'mark',
            name: 'marks',
            items: fake.rows.map(datum => ({ datum, fill: fake.fill })),
          }],
        }],
      },
    }),
    addDataListener: (name: string, handler: Handler) => {
      listeners.set(name, [...(listeners.get(name) ?? []), handler]);
    },
    removeDataListener: (name: string, handler: Handler) => {
      listeners.set(name, (listeners.get(name) ?? []).filter(one => one !== handler));
    },
  } as unknown as VegaView;
  return fake;
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('followVegaRedraws', () => {
  it('calls back once the runs have stopped, when the drawn rows changed', () => {
    const fake = fakeView();
    const onRedraw = jest.fn();
    followVegaRedraws(fake.view, onRedraw);

    fake.rows = [...fake.rows, { a: 'Wed', b: 4 }];
    fake.fire('table');
    jest.advanceTimersByTime(REDRAW_QUIET_MS - 1);
    expect(onRedraw).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(onRedraw).toHaveBeenCalledTimes(1);
  });

  it('calls back when a row changes in place', () => {
    const fake = fakeView();
    const onRedraw = jest.fn();
    followVegaRedraws(fake.view, onRedraw);

    fake.rows[0].b = 30;
    fake.fire('table');
    jest.runOnlyPendingTimers();
    expect(onRedraw).toHaveBeenCalledTimes(1);
  });

  it('does not call back when a run drew the same rows, as a hover does', () => {
    const fake = fakeView();
    const onRedraw = jest.fn();
    followVegaRedraws(fake.view, onRedraw);

    fake.fill = 'orange';
    fake.fire('hl_store');
    jest.runOnlyPendingTimers();
    expect(onRedraw).not.toHaveBeenCalled();
  });

  it('calls back once for a burst of runs', () => {
    const fake = fakeView();
    const onRedraw = jest.fn();
    followVegaRedraws(fake.view, onRedraw);

    for (let k = 0; k < 3; k++) {
      fake.rows = [...fake.rows, { a: `D${k}`, b: k }];
      fake.fire('table');
      jest.advanceTimersByTime(REDRAW_QUIET_MS / 2);
    }
    expect(onRedraw).not.toHaveBeenCalled();
    jest.advanceTimersByTime(REDRAW_QUIET_MS);
    expect(onRedraw).toHaveBeenCalledTimes(1);
  });

  it('calls back at least every max wait while the runs go on', () => {
    const fake = fakeView();
    const onRedraw = jest.fn();
    followVegaRedraws(fake.view, onRedraw);

    const step = REDRAW_QUIET_MS / 2;
    for (let elapsed = 0; elapsed <= REDRAW_MAX_WAIT_MS; elapsed += step) {
      fake.rows = [...fake.rows, { a: `D${elapsed}`, b: elapsed }];
      fake.fire('table');
      jest.advanceTimersByTime(step);
    }
    expect(onRedraw).toHaveBeenCalledTimes(1);
  });

  it('calls back again only for rows other than the last ones it saw', () => {
    const fake = fakeView();
    const onRedraw = jest.fn();
    followVegaRedraws(fake.view, onRedraw);

    fake.rows = [fake.rows[0]];
    fake.fire('table');
    jest.runOnlyPendingTimers();
    fake.fire('table');
    jest.runOnlyPendingTimers();
    expect(onRedraw).toHaveBeenCalledTimes(1);
  });

  it('stops listening, and drops a pending check, when stopped', () => {
    const fake = fakeView();
    const onRedraw = jest.fn();
    const stop = followVegaRedraws(fake.view, onRedraw);
    expect(fake.listeners.get('table')).toHaveLength(1);
    expect(fake.listeners.get('hl_store')).toHaveLength(1);

    fake.rows = [];
    fake.fire('table');
    stop();
    jest.runOnlyPendingTimers();
    expect(onRedraw).not.toHaveBeenCalled();
    expect(fake.listeners.get('table')).toHaveLength(0);
    expect(fake.listeners.get('hl_store')).toHaveLength(0);
  });

  it('follows nothing on a view without data listeners', () => {
    const fake = fakeView();
    const { addDataListener: _add, ...bare } = fake.view;
    expect(() => followVegaRedraws(bare as VegaView, jest.fn())()).not.toThrow();
  });

  it('reports an error the callback throws instead of passing it to vega', () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    const fake = fakeView();
    followVegaRedraws(fake.view, () => {
      throw new Error('boom');
    });
    fake.rows = [];
    fake.fire('table');
    expect(() => jest.runOnlyPendingTimers()).not.toThrow();
    expect(error).toHaveBeenCalledWith(expect.stringContaining('read the chart again'), expect.any(Error));
    error.mockRestore();
  });
});

describe('drawnFingerprint', () => {
  it('leaves out nested objects and keeps dates', () => {
    const view = (datum: unknown): VegaView => ({
      scenegraph: () => ({ root: { marktype: 'symbol', items: [{ datum }] } }),
    }) as unknown as VegaView;
    const at = (time: number): Record<string, unknown> => ({ t: new Date(time), geometry: { coordinates: [time] } });
    expect(drawnFingerprint(view(at(1)))).not.toBe(drawnFingerprint(view(at(2))));
    expect(drawnFingerprint(view({ ...at(1), geometry: { coordinates: [9] } }))).toBe(drawnFingerprint(view(at(1))));
  });

  it('is null for a view with no scenegraph', () => {
    expect(drawnFingerprint({} as VegaView)).toBeNull();
  });
});
