/**
 * A bound Vega-Lite chart is read again after its view draws other rows
 * (#1817): data inserted or changed with `view.insert`/`view.change`, or a
 * layer a selection shows. The new reading reaches the mounted instance in
 * place, through the live-data registry, and a run that draws the same rows
 * (a hover) reads nothing.
 */
import type { VegaLiteSpec, VegaView } from '@adapters/vegalite/types';
import type { BarPoint, Maidr } from '@type/grammar';
import * as converters from '@adapters/vegalite/converters';
import { REDRAW_QUIET_MS } from '@adapters/vegalite/redraw';
import { liveDataManager } from '@service/liveData';
import { initMaidrOnElement } from '@util/initMaidr';
import { JSDOM } from 'jsdom';
import { bindVegaLite } from '../../../src/vegalite-entry';

jest.mock('@util/initMaidr', () => ({
  initMaidrOnElement: jest.fn(),
}));

const initMock = initMaidrOnElement as jest.Mock;
const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

type Row = Record<string, unknown>;
type Handler = (name: string, value: unknown) => void;

const SPEC: VegaLiteSpec = {
  data: { name: 'table' },
  mark: 'bar',
  encoding: {
    x: { field: 'a', type: 'ordinal' },
    y: { field: 'b', type: 'quantitative' },
  },
} as VegaLiteSpec;

interface Chart {
  view: VegaView;
  container: HTMLElement;
  /** Draws these rows, as Vega does after a run, and calls the listeners. */
  draw: (rows: Row[]) => void;
  /** Calls the listeners of the selection store with nothing redrawn. */
  hover: () => void;
  removed: string[];
}

/**
 * A chart whose view draws `rows` as one bar mark, in a JSDOM page.
 * @param rows - What the view draws when it is bound
 * @returns The chart
 */
function chart(rows: Row[]): Chart {
  const dom = new JSDOM('<!DOCTYPE html><body><div id="chart"><svg></svg></div></body>');
  const container = dom.window.document.querySelector('div') as HTMLElement;
  const svg = container.querySelector('svg') as SVGSVGElement;
  const listeners = new Map<string, Handler[]>();
  let drawn = rows;
  const paint = (): void => {
    svg.innerHTML = `<g class="mark-rect role-mark marks">${drawn.map(row => `<path aria-label="${String(row.a)}"></path>`).join('')}</g>`;
  };
  paint();
  const fire = (name: string): void => (listeners.get(name) ?? []).forEach(handler => handler(name, []));
  const removed: string[] = [];
  const view = {
    container: () => container,
    data: (name: string) => {
      if (name === 'table') {
        return drawn;
      }
      throw new Error(`no dataset ${name}`);
    },
    runAsync: async () => view,
    scale: () => undefined,
    getState: () => ({ data: { table: {}, hl_store: {} } }),
    scenegraph: () => ({
      root: { marktype: 'rect', role: 'mark', name: 'marks', items: drawn.map(datum => ({ datum })) },
    }),
    addDataListener: (name: string, handler: Handler) => {
      listeners.set(name, [...(listeners.get(name) ?? []), handler]);
    },
    removeDataListener: (name: string, handler: Handler) => {
      removed.push(name);
      listeners.set(name, (listeners.get(name) ?? []).filter(one => one !== handler));
    },
  } as unknown as VegaView;
  return {
    view,
    container,
    removed,
    draw: (next) => {
      drawn = next;
      fire('table');
      paint();
    },
    hover: () => fire('hl_store'),
  };
}

/**
 * The points of the bar layer of a reading.
 * @param maidr - The reading
 * @returns Its bars, as `x is y`
 */
function bars(maidr: Maidr): string[] {
  return (maidr.subplots[0][0].layers[0].data as BarPoint[]).map(point => `${point.x} is ${point.y}`);
}

/**
 * Registers a live-data listener for the chart, as the mounted instance does.
 * @param id - The chart's id
 * @returns What the listener received, and the registration to dispose
 */
function mountedInstance(id: string): { received: Maidr[]; dispose: () => void } {
  const received: Maidr[] = [];
  const registration = liveDataManager.register({ id, subplots: [] } as unknown as Maidr, (event) => {
    received.push(event.maidr);
  });
  return { received, dispose: () => registration.dispose() };
}

beforeEach(() => {
  jest.useFakeTimers();
  initMock.mockClear();
  warn.mockClear();
});

afterEach(() => {
  jest.useRealTimers();
});

afterAll(() => {
  warn.mockRestore();
});

describe('bindVegaLite after the view redraws', () => {
  it('hands the new rows to the mounted chart in place, marked live', () => {
    const { view, draw } = chart([{ a: 'Mon', b: 3 }, { a: 'Tue', b: 5 }]);
    bindVegaLite(view, SPEC, { id: 'c' });
    const instance = mountedInstance('c');

    draw([{ a: 'Mon', b: 3 }, { a: 'Tue', b: 5 }, { a: 'Wed', b: 4 }]);
    jest.advanceTimersByTime(REDRAW_QUIET_MS);

    expect(initMock).toHaveBeenCalledTimes(1);
    expect(instance.received).toHaveLength(1);
    expect(instance.received[0].live).toBe(true);
    expect(bars(instance.received[0])).toEqual(['Mon is 3', 'Tue is 5', 'Wed is 4']);
    instance.dispose();
  });

  it('hands over values changed in place', () => {
    const rows = [{ a: 'Mon', b: 3 }, { a: 'Tue', b: 5 }];
    const { view, draw } = chart(rows);
    bindVegaLite(view, SPEC, { id: 'c' });
    const instance = mountedInstance('c');

    rows[1].b = 50;
    draw(rows);
    jest.advanceTimersByTime(REDRAW_QUIET_MS);

    expect(bars(instance.received[0])).toEqual(['Mon is 3', 'Tue is 50']);
    instance.dispose();
  });

  it('reads nothing again after a run that drew the same rows', () => {
    const { view, hover } = chart([{ a: 'Mon', b: 3 }]);
    bindVegaLite(view, SPEC, { id: 'c' });
    const instance = mountedInstance('c');

    hover();
    jest.advanceTimersByTime(REDRAW_QUIET_MS);

    expect(instance.received).toHaveLength(0);
    instance.dispose();
  });

  it('hands over rows inserted into a chart bound before it drew any', () => {
    const { view, draw } = chart([]);
    bindVegaLite(view, SPEC, { id: 'c' });
    const instance = mountedInstance('c');

    draw([{ a: 'Mon', b: 3 }, { a: 'Tue', b: 5 }]);
    jest.advanceTimersByTime(REDRAW_QUIET_MS);

    expect(bars(instance.received[0])).toEqual(['Mon is 3', 'Tue is 5']);
    instance.dispose();
  });

  it('mounts a chart that had no layer to read when it was bound, once it has one', () => {
    const { view, draw, container } = chart([{ a: 'Mon', b: 3 }]);
    const convert = jest.spyOn(converters, 'vegaLiteToMaidr')
      .mockReturnValueOnce({ id: 'c', subplots: [[{ layers: [] }]] } as unknown as Maidr);
    bindVegaLite(view, SPEC, { id: 'c' });
    expect(initMock).not.toHaveBeenCalled();

    draw([{ a: 'Mon', b: 300 }]);
    jest.advanceTimersByTime(REDRAW_QUIET_MS);

    expect(initMock).toHaveBeenCalledTimes(1);
    const [maidr, svg] = initMock.mock.calls[0] as [Maidr, Element];
    expect(bars(maidr)).toEqual(['Mon is 300']);
    expect(svg).toBe(container.querySelector('svg'));
    convert.mockRestore();
  });

  it('leaves a chart with no layer to read unbound after it redraws', () => {
    const { view, draw } = chart([{ a: 'Mon', b: 3 }]);
    const arc = { ...SPEC, mark: 'arc' } as VegaLiteSpec;
    bindVegaLite(view, arc, { id: 'c' });

    draw([{ a: 'Mon', b: 300 }]);
    jest.advanceTimersByTime(REDRAW_QUIET_MS);

    expect(initMock).not.toHaveBeenCalled();
  });

  it('mounts the chart afresh when no instance is registered for it yet', () => {
    const { view, draw } = chart([{ a: 'Mon', b: 3 }]);
    bindVegaLite(view, SPEC, { id: 'unregistered' });

    draw([{ a: 'Tue', b: 5 }]);
    jest.advanceTimersByTime(REDRAW_QUIET_MS);

    expect(initMock).toHaveBeenCalledTimes(2);
    const [maidr] = initMock.mock.calls[1] as [Maidr];
    expect(maidr.live).toBe(true);
    expect(bars(maidr)).toEqual(['Tue is 5']);
  });

  it('reads the chart without MAIDR\'s highlight copies, and leaves them out', () => {
    const { view, draw, container } = chart([{ a: 'Mon', b: 3 }, { a: 'Tue', b: 5 }]);
    bindVegaLite(view, SPEC, { id: 'c' });
    const instance = mountedInstance('c');
    let copiesWhileRead = -1;
    const getData = jest.spyOn(liveDataManager, 'getData').mockImplementation((id) => {
      copiesWhileRead = container.querySelectorAll('[data-maidr-owned]').length;
      return id === 'c' ? ({ id } as Maidr) : undefined;
    });

    draw([{ a: 'Mon', b: 3 }, { a: 'Tue', b: 6 }]);
    const group = container.querySelector('g') as Element;
    for (const mark of Array.from(group.children)) {
      const copy = mark.cloneNode(true) as Element;
      copy.setAttribute('data-maidr-owned', 'true');
      mark.after(copy);
    }
    jest.advanceTimersByTime(REDRAW_QUIET_MS);

    expect(instance.received).toHaveLength(1);
    expect(copiesWhileRead).toBe(0);
    expect(container.querySelectorAll('[data-maidr-owned]')).toHaveLength(0);
    getData.mockRestore();
    instance.dispose();
  });

  it('stops following a view bound again, and follows it once', () => {
    const { view, draw, removed } = chart([{ a: 'Mon', b: 3 }]);
    bindVegaLite(view, SPEC, { id: 'c' });
    bindVegaLite(view, SPEC, { id: 'c' });
    expect(removed).toEqual(['table', 'hl_store']);
    const instance = mountedInstance('c');

    draw([{ a: 'Tue', b: 5 }]);
    jest.advanceTimersByTime(REDRAW_QUIET_MS);

    expect(instance.received).toHaveLength(1);
    instance.dispose();
  });
});
