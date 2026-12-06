/**
 * @jest-environment jsdom
 */

/**
 * A key the reader presses right after focus lands on the chart is acted on.
 *
 * The controller, which binds the chart's keys, is built on a timer after
 * focus-in. The browser hands keys to the page ahead of timers, so a reader
 * who pressed Tab and then an arrow while the page was busy got both before
 * that timer ran, and the arrow reached no binding at all. These tests press
 * a key after the focus and before the timer has run.
 *
 * An `esm-test` for the same reason the resume test is: rendering `Maidr`
 * mounts the whole app, and the chat bubbles in it are ESM-only.
 */

import type { Maidr as MaidrData } from '@type/grammar';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { TraceType } from '@type/grammar';
import { Maidr } from '../../../src/maidr-component';

const DATA: MaidrData = {
  id: 'first-key-bar',
  subplots: [[{
    layers: [{
      id: 'bar-layer',
      type: TraceType.BAR,
      axes: { x: { label: 'Category' }, y: { label: 'Value' } },
      data: [
        { x: 'A', y: 1 },
        { x: 'B', y: 2 },
        { x: 'C', y: 3 },
      ],
    }],
  }]],
};

/** Renders the chart beside another control on the page, without activating it. */
function renderChart(): void {
  render(
    <>
      <Maidr data={DATA}>
        <svg />
      </Maidr>
      <button type="button">Elsewhere</button>
    </>,
  );
}

/** Focuses the plot, as a Tab does, and runs no timer. */
function focusOnly(): void {
  act(() => {
    screen.getByRole('img').focus();
  });
}

/**
 * Presses and releases a key where the reader's focus is, and runs no timer.
 * The microtasks each key queues run, as they do after every event in a
 * browser; the fake timers would otherwise hold them with the timers.
 * @param key - The key's name.
 * @param code - The physical key, which is what hotkeys-js reads.
 * @param keyCode - The key's legacy code.
 */
function pressNow(key: string, code: string, keyCode: number): void {
  act(() => {
    const target = document.activeElement ?? document.body;
    fireEvent.keyDown(target, { key, code, keyCode });
    // Released, or hotkeys-js reads the next key as a chord with this one.
    fireEvent.keyUp(target, { key, code, keyCode });
    jest.runAllTicks();
  });
}

/** Runs the timers that are due, the focus-in's among them. */
function settle(): void {
  act(() => {
    jest.runOnlyPendingTimers();
  });
}

/**
 * The text the chart is currently announcing, as the Text component shows it.
 * @returns The announced text, or '' when nothing is announced.
 */
function announcedText(): string {
  const figure = document.querySelector('#maidr-figure-first-key-bar')?.cloneNode(true);
  if (!(figure instanceof Element)) {
    return '';
  }
  figure.querySelectorAll('[id^="maidr-instruction-"]').forEach(element => element.remove());
  return figure.textContent ?? '';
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

describe('a key pressed right after focus lands on the chart', () => {
  it('should move the reader, not be dropped', () => {
    renderChart();
    focusOnly();
    pressNow('ArrowRight', 'ArrowRight', 39);
    settle();

    expect(announcedText()).toContain('Category is A');
    expect(announcedText()).not.toContain('Use Arrows to navigate');
  });

  it('should be followed by the next key in order', () => {
    renderChart();
    focusOnly();
    pressNow('ArrowRight', 'ArrowRight', 39);
    pressNow('ArrowRight', 'ArrowRight', 39);
    settle();

    expect(announcedText()).toContain('Category is B');

    pressNow('ArrowRight', 'ArrowRight', 39);
    settle();
    expect(announcedText()).toContain('Category is C');
  });

  it('should leave a chart the reader Tabbed out of before it woke', () => {
    renderChart();
    focusOnly();
    pressNow('Tab', 'Tab', 9);
    act(() => {
      screen.getByRole('button', { name: 'Elsewhere' }).focus();
    });
    settle();

    pressNow('ArrowRight', 'ArrowRight', 39);
    settle();
    expect(announcedText()).not.toContain('Category is');
  });
});
