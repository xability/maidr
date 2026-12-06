/**
 * Tests for the entry point's watch for dynamically-created Plotly charts
 * (`observeForPlotlyDivs` in `src/index.tsx`), and for what it does when
 * plotly draws a chart it has bound again (`rereadPlotlyChart`).
 *
 * Plotly emits its events through its own emitter, never as DOM events, so a
 * DOM `plotly_afterplot` listener never fires and never removes itself. The
 * observer re-offers a chart once Plotly inserts its SVG instead, and a bound
 * chart is followed through the emitter plotly hangs on its graph div.
 */

import type { Maidr } from '../../src/type/grammar';
import { JSDOM } from 'jsdom';

const mockClaimPlotlyExamination = jest.fn(() => false);
const mockExtractPlotlyData = jest.fn<Maidr | null, [HTMLElement]>(() => null);
const mockForgetPlotlyExamination = jest.fn();
const mockInitMaidrOnElement = jest.fn();
const mockDisposeMaidrOnElement = jest.fn();
const mockGetData = jest.fn<Maidr | undefined, [string]>(() => undefined);
const mockSetData = jest.fn<boolean, [Maidr]>(() => true);

jest.mock('../../src/adapters/plotly', () => ({
  claimPlotlyExamination: mockClaimPlotlyExamination,
  // A chart with nothing left to draw, which is read at once.
  deferWhilePlotlyDraws: jest.fn(() => false),
  extractPlotlyData: mockExtractPlotlyData,
  followPlotlyRedraws: jest.requireActual('../../src/adapters/plotly/redraw').followPlotlyRedraws,
  forgetPlotlyExamination: mockForgetPlotlyExamination,
  isPlotlyPlot: jest.fn(() => false),
  normalizePlotlySvg: jest.fn(),
}));

jest.mock('@util/initMaidr', () => ({
  initMaidrOnElement: mockInitMaidrOnElement,
  disposeMaidrOnElement: mockDisposeMaidrOnElement,
}));

jest.mock('../../src/service/liveData', () => ({
  liveDataManager: { getData: mockGetData, setData: mockSetData },
}));

/**
 * Load the entry point into a fresh window holding `body`, and let it scan.
 *
 * @param body - The page's body markup.
 * @returns The window.
 */
async function loadPage(body: string): Promise<JSDOM['window']> {
  const { window } = new JSDOM(`<!DOCTYPE html><body>${body}</body>`);
  Object.assign(globalThis, {
    window,
    document: window.document,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    HTMLCollection: window.HTMLCollection,
    SVGElement: window.SVGElement,
    Node: window.Node,
    Event: window.Event,
    CustomEvent: window.CustomEvent,
    MutationObserver: window.MutationObserver,
  });
  await jest.isolateModulesAsync(async () => {
    await import('../../src/index');
  });
  return window;
}

/** Lets the MutationObserver callbacks queued so far run. */
async function flushObservers(): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, 0));
}

beforeEach(() => {
  mockClaimPlotlyExamination.mockReset().mockReturnValue(false);
  mockExtractPlotlyData.mockReset().mockReturnValue(null);
  mockForgetPlotlyExamination.mockReset();
  mockInitMaidrOnElement.mockReset();
  mockDisposeMaidrOnElement.mockReset();
  mockGetData.mockReset().mockReturnValue(undefined);
  mockSetData.mockReset().mockReturnValue(true);
});

describe('the Plotly chart observer', () => {
  it('should not pile up listeners on a chart div that has no SVG yet', async () => {
    const window = await loadPage('<div id="gd" class="js-plotly-plot"></div>');
    const gd = window.document.getElementById('gd')!;
    const addEventListener = jest.spyOn(gd, 'addEventListener');

    // Unrelated page mutations, such as live-region updates elsewhere.
    for (let i = 0; i < 3; i++) {
      window.document.body.appendChild(window.document.createElement('span'));
      await flushObservers();
    }

    expect(addEventListener).not.toHaveBeenCalledWith('plotly_afterplot', expect.anything());
    window.disconnectMaidrObservers?.();
  });

  it('should offer the chart again once Plotly inserts its SVG', async () => {
    const window = await loadPage('<div id="gd" class="js-plotly-plot"></div>');
    const gd = window.document.getElementById('gd')!;
    expect(mockClaimPlotlyExamination).not.toHaveBeenCalled();

    const svg = window.document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'main-svg');
    gd.appendChild(svg);
    await flushObservers();

    expect(mockClaimPlotlyExamination).toHaveBeenCalledWith(gd);
    window.disconnectMaidrObservers?.();
  });
});

describe('a Plotly chart drawn again', () => {
  const SVG_NS = 'http://www.w3.org/2000/svg';

  /** What MAIDR reads off a bar chart of the given values. */
  function reading(values: number[]): Maidr {
    return {
      id: 'gd',
      subplots: [[{ layers: [{ id: '0', type: 'bar', data: values.map((y, i) => ({ x: `c${i}`, y })) }] }]],
    } as Maidr;
  }

  interface BoundChart {
    window: JSDOM['window'];
    gd: HTMLElement;
    svg: SVGSVGElement;
    /** Says, as plotly does, that it has finished drawing the chart. */
    redraw: () => void;
    /** How many listeners the chart's emitter holds for plotly's redraws. */
    following: () => number;
  }

  /**
   * A page holding one plotly chart, drawn after MAIDR started and bound by
   * its observer, reading `[20, 14, 23]`.
   *
   * @returns The chart and its emitter.
   */
  async function bindChart(): Promise<BoundChart> {
    const window = await loadPage(
      '<div id="gd" class="js-plotly-plot"><div class="plot-container"><div class="svg-container"></div></div></div>',
    );
    const gd = window.document.getElementById('gd')!;

    // The emitter plotly hangs on a graph div.
    const listeners: (() => void)[] = [];
    Object.assign(gd, {
      on: (event: string, listener: () => void) => {
        if (event === 'plotly_afterplot')
          listeners.push(listener);
      },
      removeListener: (event: string, listener: () => void) => {
        const at = listeners.indexOf(listener);
        if (event === 'plotly_afterplot' && at >= 0)
          listeners.splice(at, 1);
      },
    });

    mockClaimPlotlyExamination.mockReturnValue(true);
    mockExtractPlotlyData.mockReturnValue(reading([20, 14, 23]));
    const svg = window.document.createElementNS(SVG_NS, 'svg') as SVGSVGElement;
    svg.setAttribute('class', 'main-svg');
    gd.querySelector('.svg-container')!.appendChild(svg);
    await flushObservers();

    // Mounted: MAIDR registers a chart for live data once it has rendered.
    mockGetData.mockReturnValue(reading([20, 14, 23]));
    return { window, gd, svg, redraw: () => [...listeners].forEach(listener => listener()), following: () => listeners.length };
  }

  it('should bind the chart as one whose data can be swapped in place, and follow its redraws', async () => {
    const { window, gd, svg, following } = await bindChart();

    expect(mockInitMaidrOnElement).toHaveBeenCalledTimes(1);
    expect(mockInitMaidrOnElement).toHaveBeenCalledWith({ ...reading([20, 14, 23]), live: true }, svg);
    expect(gd.hasAttribute('data-maidr-auto')).toBe(true);
    expect(following()).toBe(1);
    window.disconnectMaidrObservers?.();
  });

  it('should hand MAIDR the new reading when plotly draws the chart with new values', async () => {
    const { window, redraw } = await bindChart();

    // `Plotly.react(gd, [{ y: [1, 2, 3] }])`.
    mockExtractPlotlyData.mockReturnValue(reading([1, 2, 3]));
    redraw();

    expect(mockSetData).toHaveBeenCalledTimes(1);
    expect(mockSetData).toHaveBeenCalledWith({ ...reading([1, 2, 3]), live: true });
    // In place: the chart is not mounted a second time.
    expect(mockInitMaidrOnElement).toHaveBeenCalledTimes(1);
    window.disconnectMaidrObservers?.();
  });

  it('should hand each change over once, however often plotly draws it', async () => {
    const { window, redraw } = await bindChart();

    mockExtractPlotlyData.mockReturnValue(reading([1, 2, 3]));
    redraw();
    mockExtractPlotlyData.mockReturnValue(reading([1, 2, 3]));
    redraw();
    mockExtractPlotlyData.mockReturnValue(reading([1, 2]));
    redraw();

    expect(mockSetData.mock.calls.map(([maidr]) => maidr)).toEqual([
      { ...reading([1, 2, 3]), live: true },
      { ...reading([1, 2]), live: true },
    ]);
    window.disconnectMaidrObservers?.();
  });

  it('should hand nothing over when the chart reads as it did', async () => {
    const { window, redraw } = await bindChart();

    // A resize or a new colour: plotly recomputed the chart to the same reading.
    mockExtractPlotlyData.mockReturnValue(reading([20, 14, 23]));
    redraw();

    expect(mockSetData).not.toHaveBeenCalled();
    expect(mockInitMaidrOnElement).toHaveBeenCalledTimes(1);
    window.disconnectMaidrObservers?.();
  });

  it('should not read the chart again when plotly kept its traces and points', async () => {
    const { window, redraw } = await bindChart();
    mockExtractPlotlyData.mockClear();

    // A zoom or a pan.
    mockClaimPlotlyExamination.mockReturnValue(false);
    redraw();

    expect(mockExtractPlotlyData).not.toHaveBeenCalled();
    expect(mockSetData).not.toHaveBeenCalled();
    window.disconnectMaidrObservers?.();
  });

  it('should mount the chart afresh when it is drawn again before MAIDR has mounted', async () => {
    const { window, svg, redraw } = await bindChart();
    mockGetData.mockReturnValue(undefined);

    mockExtractPlotlyData.mockReturnValue(reading([1, 2, 3]));
    redraw();

    expect(mockSetData).not.toHaveBeenCalled();
    expect(mockInitMaidrOnElement).toHaveBeenCalledTimes(2);
    expect(mockInitMaidrOnElement).toHaveBeenLastCalledWith({ ...reading([1, 2, 3]), live: true }, svg);
    window.disconnectMaidrObservers?.();
  });

  it('should let go of a chart that no longer draws anything MAIDR reads', async () => {
    const { window, gd, svg, redraw, following } = await bindChart();

    mockExtractPlotlyData.mockReturnValue(null);
    redraw();

    expect(mockDisposeMaidrOnElement).toHaveBeenCalledWith(svg);
    expect(gd.hasAttribute('data-maidr-auto')).toBe(false);
    expect(following()).toBe(0);
    expect(svg.isConnected).toBe(true);
    window.disconnectMaidrObservers?.();
  });

  it('should let go of a chart the page takes out, and read it afresh if it is put back', async () => {
    const { window, gd, svg, following } = await bindChart();

    gd.remove();
    await flushObservers();

    expect(mockDisposeMaidrOnElement).toHaveBeenCalledWith(svg);
    expect(mockForgetPlotlyExamination).toHaveBeenCalledWith(gd);
    expect(following()).toBe(0);

    window.document.body.appendChild(gd);
    await flushObservers();

    expect(mockInitMaidrOnElement).toHaveBeenCalledTimes(2);
    expect(following()).toBe(1);
    window.disconnectMaidrObservers?.();
  });

  it('should let go of a chart plotly has purged', async () => {
    const { window, gd, svg, following } = await bindChart();

    // `Plotly.purge(gd)` removes the plot container and the class.
    gd.querySelector('.plot-container')!.remove();
    gd.classList.remove('js-plotly-plot');
    await flushObservers();

    expect(mockDisposeMaidrOnElement).toHaveBeenCalledWith(svg);
    expect(gd.hasAttribute('data-maidr-auto')).toBe(false);
    expect(following()).toBe(0);
    expect(mockInitMaidrOnElement).toHaveBeenCalledTimes(1);
    window.disconnectMaidrObservers?.();
  });

  it('should bind the layer plotly draws in place of the one it took away', async () => {
    const { window, gd, svg, following } = await bindChart();

    // A second `Plotly.newPlot` on the same element removes every layer and
    // draws new ones, and takes every listener off the emitter.
    svg.remove();
    const drawn = window.document.createElementNS(SVG_NS, 'svg') as SVGSVGElement;
    drawn.setAttribute('class', 'main-svg');
    gd.querySelector('.svg-container')!.appendChild(drawn);
    mockExtractPlotlyData.mockReturnValue(reading([3, 3, 3]));
    await flushObservers();

    expect(mockDisposeMaidrOnElement).toHaveBeenCalledWith(svg);
    expect(svg.isConnected).toBe(false);
    expect(mockInitMaidrOnElement).toHaveBeenCalledTimes(2);
    expect(mockInitMaidrOnElement).toHaveBeenLastCalledWith({ ...reading([3, 3, 3]), live: true }, drawn);
    expect(following()).toBe(1);
    window.disconnectMaidrObservers?.();
  });

  it('should leave a chart bound while MAIDR lifts its layer out to mount on it', async () => {
    const { window, gd, svg, following } = await bindChart();
    mockGetData.mockReturnValue(undefined);

    // `initMaidrOnElement` replaces the layer with its wrapper and puts the
    // layer back inside it once it has rendered.
    svg.remove();
    await flushObservers();

    expect(mockDisposeMaidrOnElement).not.toHaveBeenCalled();
    expect(gd.hasAttribute('data-maidr-auto')).toBe(true);
    expect(following()).toBe(1);
    window.disconnectMaidrObservers?.();
  });

  it('should stop following every chart when the page disconnects MAIDR\'s observers', async () => {
    const { window, redraw, following } = await bindChart();

    window.disconnectMaidrObservers?.();
    mockExtractPlotlyData.mockReturnValue(reading([1, 2, 3]));
    redraw();

    expect(following()).toBe(0);
    expect(mockSetData).not.toHaveBeenCalled();
  });
});
