/**
 * @jest-environment jsdom
 */

/**
 * An entry by Tab, click, or tap plays a short audio cue: the chart now
 * takes keys. Moving within it or focusing it programmatically stays silent.
 *
 * An `esm-test` for the same reason the resume test is: rendering `Maidr`
 * mounts the whole app, and the chat bubbles in it are ESM-only.
 */

import type { Maidr as MaidrData } from '@type/grammar';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { liveDataManager } from '@service/liveData';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { TraceType } from '@type/grammar';
import { Controller } from '../../../src/controller';
import { Maidr } from '../../../src/maidr-component';

const DATA: MaidrData = {
  id: 'activation-cue-bar',
  subplots: [[{
    layers: [{
      id: 'bar-layer',
      type: TraceType.BAR,
      axes: { x: { label: 'Category' }, y: { label: 'Value' } },
      data: [
        { x: 'A', y: 1 },
        { x: 'B', y: 2 },
      ],
    }],
  }]],
};

/** Renders the chart beside another control on the page, not yet active. */
function renderChart(): void {
  render(
    <>
      <Maidr data={DATA}>
        <svg><rect data-testid="mark" /></svg>
      </Maidr>
      <button type="button">Elsewhere</button>
    </>,
  );
}

/** Clicks or taps a mark inside the plot and lets the controller come up. */
function pointerDownOnMark(pointerType: string): void {
  act(() => {
    fireEvent.pointerDown(screen.getByTestId('mark'), { pointerType });
    jest.runOnlyPendingTimers();
  });
}

/** Focuses the plot, as a Tab does, and lets the controller come up. */
function tabIn(shiftKey = false): void {
  act(() => {
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab', shiftKey });
    screen.getByRole('img').focus();
    jest.runOnlyPendingTimers();
  });
}

/** Moves focus to the button beside the chart, and lets the controller go. */
function leave(): void {
  act(() => {
    screen.getByRole('button', { name: 'Elsewhere' }).focus();
    jest.runOnlyPendingTimers();
  });
}

// jsdom implements neither structuredClone nor the Web Audio API, both of
// which the controller reaches for as it starts. Stubbed at that boundary, the
// way test/service/audio.*.test.ts stubs the same API.
const realStructuredClone = globalThis.structuredClone;

/** A Web Audio node that accepts every call the audio service makes of it. */
function audioNode(): Record<string, unknown> {
  const param = {
    value: 0,
    setValueAtTime: jest.fn(),
    linearRampToValueAtTime: jest.fn(),
    exponentialRampToValueAtTime: jest.fn(),
    setValueCurveAtTime: jest.fn(),
  };
  return {
    type: '',
    frequency: param,
    gain: param,
    pan: param,
    threshold: param,
    knee: param,
    ratio: param,
    attack: param,
    release: param,
    buffer: null,
    connect: jest.fn(),
    disconnect: jest.fn(),
    start: jest.fn(),
    stop: jest.fn(),
  };
}

/** A stand-in AudioContext, running from the start. */
function audioContext(): Record<string, unknown> {
  return {
    currentTime: 0,
    state: 'running',
    sampleRate: 44100,
    destination: {},
    createOscillator: audioNode,
    createGain: audioNode,
    createStereoPanner: audioNode,
    createDynamicsCompressor: audioNode,
    createConvolver: audioNode,
    createBuffer: () => ({ getChannelData: () => new Float32Array(1) }),
    createBufferSource: audioNode,
    resume: () => Promise.resolve(),
    close: jest.fn(),
  };
}

/**
 * A structured clone good enough for plain chart data.
 * @param value - The value to copy.
 * @returns A deep copy of it.
 */
function jsonClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

beforeAll(() => {
  globalThis.structuredClone = jsonClone as typeof structuredClone;
  (globalThis as unknown as { AudioContext: unknown }).AudioContext
    = function AudioContextStub(): Record<string, unknown> {
      return audioContext();
    } as unknown as typeof AudioContext;
});

afterAll(() => {
  globalThis.structuredClone = realStructuredClone;
});

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
  document.body.innerHTML = '';
});

let cue: jest.SpiedFunction<Controller['playActivationCue']>;

beforeEach(() => {
  cue = jest.spyOn(Controller.prototype, 'playActivationCue');
});

afterEach(() => {
  cue.mockRestore();
});

describe('the chart activation cue', () => {
  it('plays when a click activates the chart', () => {
    renderChart();
    pointerDownOnMark('mouse');
    expect(document.querySelector('#maidr-figure-activation-cue-bar')?.contains(document.activeElement)).toBe(true);
    expect(cue).toHaveBeenCalledTimes(1);
  });

  it('plays when a tap activates the chart', () => {
    renderChart();
    pointerDownOnMark('touch');
    expect(cue).toHaveBeenCalledTimes(1);
  });

  it('plays when a Tab activates the chart', () => {
    renderChart();
    tabIn();
    expect(cue).toHaveBeenCalledTimes(1);
  });

  it('does not play again for a click on a chart that is already active', () => {
    renderChart();
    pointerDownOnMark('mouse');
    pointerDownOnMark('mouse');
    expect(cue).toHaveBeenCalledTimes(1);
  });

  it('plays again when a click brings the reader back after leaving', () => {
    renderChart();
    pointerDownOnMark('mouse');
    leave();
    pointerDownOnMark('mouse');
    expect(cue).toHaveBeenCalledTimes(2);
  });

  it('plays once for a later Shift+Tab entry after leaving', () => {
    renderChart();
    pointerDownOnMark('mouse');
    leave();
    tabIn(true);
    expect(cue).toHaveBeenCalledTimes(2);
  });

  it('does not play for programmatic focus after a Tab that did not enter', () => {
    renderChart();
    act(() => {
      fireEvent.keyDown(document.body, { key: 'Tab' });
      jest.runOnlyPendingTimers();
      screen.getByRole('img').focus();
      jest.runOnlyPendingTimers();
    });
    expect(cue).not.toHaveBeenCalled();
  });

  it('tracks Tab between charts and releases the document listener after the last unmount', () => {
    const added = jest.spyOn(document, 'addEventListener');
    const removed = jest.spyOn(document, 'removeEventListener');
    try {
      const first = render(<Maidr data={DATA}><svg /></Maidr>);
      const secondData = { ...DATA, id: 'activation-cue-second' };
      const second = render(<Maidr data={secondData}><svg /></Maidr>);

      const capture = added.mock.calls.filter(([type, , options]) => type === 'keydown' && options === true);
      expect(capture).toHaveLength(1);
      const listener = capture[0][1];
      const [firstPlot, secondPlot] = screen.getAllByRole('img');

      act(() => {
        fireEvent.keyDown(document.body, { key: 'Tab' });
        firstPlot.focus();
        jest.runOnlyPendingTimers();
      });
      act(() => {
        fireEvent.keyDown(firstPlot, { key: 'Tab' });
        secondPlot.focus();
        jest.runOnlyPendingTimers();
      });
      expect(cue).toHaveBeenCalledTimes(2);

      first.unmount();
      expect(removed).not.toHaveBeenCalledWith('keydown', listener, true);
      second.unmount();
      expect(removed).toHaveBeenCalledWith('keydown', listener, true);
    } finally {
      added.mockRestore();
      removed.mockRestore();
    }
  });

  it('does not play when an agent takes the reader in', () => {
    renderChart();
    // The page has the browser's focus, as it must for an agent to move it.
    leave();
    act(() => {
      liveDataManager.navigateTo(
        { layerId: 'bar-layer', row: 0, col: 1 },
        { id: 'activation-cue-bar', byAgent: true, focus: true },
      );
      jest.runOnlyPendingTimers();
    });
    expect(document.querySelector('#maidr-figure-activation-cue-bar')?.contains(document.activeElement)).toBe(true);
    expect(cue).not.toHaveBeenCalled();
  });
});
