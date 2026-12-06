import type { PlotlyGraphDiv } from '@adapters/plotly/types';
import { followPlotlyRedraws } from '@adapters/plotly/redraw';
import { describe, expect, it, jest } from '@jest/globals';
import { JSDOM } from 'jsdom';

/** A graph div carrying an emitter shaped like the one plotly hangs on it. */
function createGraphDiv(): { gd: PlotlyGraphDiv; emit: (event: string) => void; count: (event: string) => number } {
  const dom = new JSDOM('<!doctype html><body><div class="js-plotly-plot"></div></body>');
  const gd = dom.window.document.querySelector('div') as unknown as PlotlyGraphDiv;
  const listeners = new Map<string, (() => void)[]>();
  gd.on = (event, listener) => {
    listeners.set(event, [...(listeners.get(event) ?? []), listener]);
  };
  gd.removeListener = (event, listener) => {
    listeners.set(event, (listeners.get(event) ?? []).filter(kept => kept !== listener));
  };
  return {
    gd,
    emit: event => (listeners.get(event) ?? []).forEach(listener => listener()),
    count: event => (listeners.get(event) ?? []).length,
  };
}

describe('following a plotly chart\'s redraws', () => {
  it('should call back each time plotly says it has drawn the chart', () => {
    const { gd, emit } = createGraphDiv();
    const redrawn = jest.fn();

    followPlotlyRedraws(gd, redrawn);
    emit('plotly_afterplot');
    emit('plotly_afterplot');

    expect(redrawn).toHaveBeenCalledTimes(2);
  });

  it('should not answer plotly\'s other events', () => {
    const { gd, emit } = createGraphDiv();
    const redrawn = jest.fn();

    followPlotlyRedraws(gd, redrawn);
    emit('plotly_hover');
    emit('plotly_relayouting');

    expect(redrawn).not.toHaveBeenCalled();
  });

  it('should take its listener off when stopped, and only its own', () => {
    const { gd, emit, count } = createGraphDiv();
    const redrawn = jest.fn();
    const pages = jest.fn();
    gd.on?.('plotly_afterplot', pages);

    const stop = followPlotlyRedraws(gd, redrawn);
    stop();
    stop();
    emit('plotly_afterplot');

    expect(redrawn).not.toHaveBeenCalled();
    expect(pages).toHaveBeenCalledTimes(1);
    expect(count('plotly_afterplot')).toBe(1);
  });

  it('should listen for nothing on a graph div plotly gave no emitter', () => {
    const { gd } = createGraphDiv();
    delete gd.on;
    delete gd.removeListener;

    const stop = followPlotlyRedraws(gd, jest.fn());

    expect(stop).not.toThrow();
  });

  it('should stop without complaint once plotly has purged the chart', () => {
    const { gd } = createGraphDiv();
    const stop = followPlotlyRedraws(gd, jest.fn());

    // `Plotly.purge` deletes the emitter's methods along with its listeners.
    delete gd.on;
    delete gd.removeListener;

    expect(stop).not.toThrow();
  });
});
