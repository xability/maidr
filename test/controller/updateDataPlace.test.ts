/**
 * @jest-environment jsdom
 */

/**
 * New data under a reader who is in the chart keeps them where they were,
 * and says so only when it could not (#1929).
 *
 * `Controller.updateData` puts the reader back on the same layer and point,
 * clamped into the new data. A reader whose point the new data no longer
 * has was moved to the last one silently, and heard nothing until their next
 * key, which then read from a place they had not chosen.
 *
 * Built on a real `Controller`; the Web Audio API and `hotkeys-js` are
 * stubbed at the boundary, as the other controller tests stub them.
 */

import type { Keys } from '@type/event';
import type { Maidr } from '@type/grammar';
import { afterAll, afterEach, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { createMaidrStore } from '@state/store';
import { TraceType } from '@type/grammar';
import { Controller } from '../../src/controller';

jest.mock('hotkeys-js', () => {
  const hotkeys = (): void => {};
  hotkeys.setScope = (): void => {};
  hotkeys.unbind = (): void => {};
  hotkeys.deleteScope = (): void => {};
  hotkeys.filter = (): boolean => true;
  hotkeys.getScope = (): string => '';
  return { __esModule: true, default: hotkeys };
});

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

const realStructuredClone = globalThis.structuredClone;
const realGetContext = HTMLCanvasElement.prototype.getContext;

beforeAll(() => {
  // jsdom has no canvas, and says so on the console each time high contrast
  // asks one to parse a chart's colours. A canvas that answers nothing is
  // what the service already handles.
  HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement['getContext'];
  globalThis.structuredClone = (<T>(value: T): T => JSON.parse(JSON.stringify(value)) as T) as typeof structuredClone;
  (globalThis as unknown as { AudioContext: unknown }).AudioContext
    = function AudioContextStub(): Record<string, unknown> {
      return audioContext();
    } as unknown as typeof AudioContext;
});

afterAll(() => {
  globalThis.structuredClone = realStructuredClone;
  HTMLCanvasElement.prototype.getContext = realGetContext;
});

/**
 * A line of `count` points, each `scale` times its place.
 * @param count - How many points
 * @param scale - What each point's place is multiplied by
 * @returns The chart's data
 */
function line(count: number, scale: number): Maidr {
  return {
    id: 'readings',
    subplots: [[{
      layers: [{
        id: 'line',
        type: TraceType.LINE,
        axes: { x: { label: 'Tick' }, y: { label: 'Reading' } },
        data: [Array.from({ length: count }, (_, index) => ({ x: index, y: (index + 1) * scale }))],
      }],
    }]],
  };
}

let controller: Controller | null = null;
let store = createMaidrStore();

/**
 * Builds a controller on the line and moves right `moves` times, as the keyboard does.
 * @param moves - How many points to move
 * @returns The controller
 */
function readTo(moves: number): Controller {
  document.body.innerHTML = '<article id="maidr-article-readings"><figure><div id="plot"><svg xmlns="http://www.w3.org/2000/svg"></svg></div></figure></article>';
  store = createMaidrStore();
  controller = new Controller(line(6, 10), document.getElementById('plot') as HTMLElement, store);
  for (let move = 0; move < moves; move++)
    controller.getContextValue().commandExecutor.executeCommand('MOVE_RIGHT' as Keys);
  return controller;
}

/**
 * What the text view shows from now on, one entry per change.
 * @returns The texts, filled in as they change
 */
function shown(): string[] {
  const texts: string[] = [];
  let last = store.getState().text.value;
  store.subscribe(() => {
    const now = store.getState().text.value;
    if (now !== last)
      texts.push(now);
    last = now;
  });
  return texts;
}

afterEach(() => {
  controller?.dispose();
  controller = null;
  document.body.innerHTML = '';
});

describe('Controller.updateData under a reader in the chart', () => {
  it('keeps the reader on the same point and says nothing when the point is still there', () => {
    const reading = readTo(5);
    const texts = shown();

    reading.updateData(line(6, 100));
    const said = [...texts];
    reading.getContextValue().commandExecutor.executeCommand('MOVE_RIGHT' as Keys);

    expect(said).toEqual([]);
    // On the 5th point still: the next is the 6th, read in the new data.
    expect(texts).toEqual(['Tick is 5, Reading is 600']);
  });

  it('says where the reader now is when the new data no longer has their point', () => {
    const reading = readTo(5);
    const texts = shown();

    reading.updateData(line(3, 100));

    expect(texts).toEqual(['Tick is 2, Reading is 300']);
  });

  // `traceEntry` is true until the reader's first move, when no point is
  // outlined yet: the update leaves it so.
  it('says nothing to a reader who has not moved to a point yet', () => {
    const reading = readTo(0);
    const texts = shown();

    reading.updateData(line(3, 100));

    expect(texts).toEqual([]);
  });

  it('keeps the outline on the reader\'s bar, and finds every bar again', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    document.body.innerHTML = '<article id="maidr-article-bars"><figure><div id="plot"><svg xmlns="http://www.w3.org/2000/svg"><g id="bars"><rect/><rect/><rect/></g></svg></div></figure></article>';
    const bars = (scale: number): Maidr => ({
      id: 'bars',
      subplots: [[{
        layers: [{
          id: 'bars',
          type: TraceType.BAR,
          axes: { x: { label: 'Slot' }, y: { label: 'Value' } },
          data: [{ x: 'a', y: scale }, { x: 'b', y: 2 * scale }, { x: 'c', y: 3 * scale }],
          selectors: '#bars rect',
        }],
      }]],
    });
    controller = new Controller(bars(1), document.getElementById('plot') as HTMLElement, createMaidrStore());
    controller.getContextValue().commandExecutor.executeCommand('MOVE_RIGHT' as Keys);
    const outlines = (): number => document.querySelectorAll('[data-maidr-owned]:not([visibility="hidden"])').length;
    const shownBefore = outlines();

    controller.updateData(bars(10));

    expect(shownBefore).toBeGreaterThan(0);
    expect(outlines()).toBe(shownBefore);
    expect(warn.mock.calls.flat().join('\n')).not.toContain('resolved to no element');
    warn.mockRestore();
  });

  it('outlines nothing for a reader who has not moved to a point yet', () => {
    document.body.innerHTML = '<article id="maidr-article-bars"><figure><div id="plot"><svg xmlns="http://www.w3.org/2000/svg"><g id="bars"><rect/><rect/><rect/></g></svg></div></figure></article>';
    const bars = (scale: number): Maidr => ({
      id: 'bars',
      subplots: [[{
        layers: [{
          id: 'bars',
          type: TraceType.BAR,
          axes: { x: { label: 'Slot' }, y: { label: 'Value' } },
          data: [{ x: 'a', y: scale }, { x: 'b', y: 2 * scale }, { x: 'c', y: 3 * scale }],
          selectors: '#bars rect',
        }],
      }]],
    });
    controller = new Controller(bars(1), document.getElementById('plot') as HTMLElement, createMaidrStore());

    controller.updateData(bars(10));

    expect(document.querySelectorAll('[data-maidr-owned]:not([visibility="hidden"])')).toHaveLength(0);
  });

  it('outlines the point it announces on the layer the reader is on, when that layer got shorter', () => {
    document.body.innerHTML = '<article id="maidr-article-two"><figure><div id="plot"><svg xmlns="http://www.w3.org/2000/svg">'
      + '<g id="first"><rect data-k="a1"/><rect data-k="a2"/><rect data-k="a3"/></g>'
      + '<g id="second"><rect data-k="b1"/><rect data-k="b2"/><rect data-k="b3"/></g>'
      + '</svg></div></figure></article>';
    const layer = (id: string, values: number[]): Maidr['subplots'][number][number]['layers'][number] => ({
      id,
      type: TraceType.BAR,
      axes: { x: { label: 'Slot' }, y: { label: 'Value' } },
      data: values.map((y, index) => ({ x: ['a', 'b', 'c'][index], y })),
      selectors: `#${id} rect`,
    });
    const two = (second: number[]): Maidr => ({ id: 'two', subplots: [[{ layers: [layer('first', [1, 2, 3]), layer('second', second)] }]] });
    store = createMaidrStore();
    controller = new Controller(two([10, 20, 30]), document.getElementById('plot') as HTMLElement, store);
    const run = (command: string): void => {
      controller?.getContextValue().commandExecutor.executeCommand(command as Keys);
    };
    run('MOVE_RIGHT');
    run('MOVE_TO_NEXT_TRACE');
    run('MOVE_RIGHT');
    run('MOVE_RIGHT');
    const texts = shown();

    // Drawn again with two bars on the second layer, as the chart would be.
    document.querySelector('[data-k="b3"]')?.remove();
    controller.updateData(two([40, 50]));
    // Its copies carry the mark's attributes; the hidden ones are not the outline.
    const outlined = Array.from(document.querySelectorAll('[data-maidr-owned]:not([visibility="hidden"])'))
      .map(element => element.getAttribute('data-k') ?? element.querySelector('[data-k]')?.getAttribute('data-k'));

    expect(texts).toHaveLength(1);
    expect(texts[0]).toContain('50');
    expect(outlined).toEqual(['b2']);
  });
});
