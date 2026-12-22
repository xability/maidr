/**
 * Tests for the grid size cue, AudioService.playGridDivisionTone, and for
 * AudioService.runMuted, which keeps the cell's own tones out of its way.
 *
 * The AudioContext mock mirrors test/service/audio.activateCue.test.ts.
 */
import type { NotificationService } from '@service/notification';
import type { SettingsService } from '@service/settings';
import type { PlotState } from '@type/state';
import { describe, expect, it, jest } from '@jest/globals';

interface MockOscillator {
  type: string;
  frequency: { value: number };
  connect: jest.Mock;
  start: jest.Mock;
  stop: jest.Mock;
  disconnect: jest.Mock;
}

interface MockAudioContext {
  currentTime: number;
  state: string;
  destination: object;
  oscillators: MockOscillator[];
  createOscillator: () => MockOscillator;
  createGain: () => unknown;
  createStereoPanner: () => unknown;
  createDynamicsCompressor: () => unknown;
  resume: () => Promise<void>;
  close: () => void;
}

function makeOscillator(): MockOscillator {
  return {
    type: '',
    frequency: { value: 0 },
    connect: jest.fn(),
    start: jest.fn(),
    stop: jest.fn(),
    disconnect: jest.fn(),
  };
}

function makeGain(): unknown {
  return {
    gain: {
      value: 0,
      setValueAtTime: jest.fn(),
      exponentialRampToValueAtTime: jest.fn(),
      linearRampToValueAtTime: jest.fn(),
      setValueCurveAtTime: jest.fn(),
    },
    connect: jest.fn(),
    disconnect: jest.fn(),
  };
}

function installAudioContextMock(state: string = 'running'): MockAudioContext {
  const ctx: MockAudioContext = {
    currentTime: 0,
    state,
    destination: {},
    oscillators: [],
    createOscillator() {
      const osc = makeOscillator();
      this.oscillators.push(osc);
      return osc;
    },
    createGain: makeGain,
    createStereoPanner: () => ({ pan: { value: 0 }, connect: jest.fn(), disconnect: jest.fn() }),
    createDynamicsCompressor: () => ({
      threshold: { value: 0 },
      knee: { value: 0 },
      ratio: { value: 0 },
      attack: { value: 0 },
      release: { value: 0 },
      connect: jest.fn(),
      disconnect: jest.fn(),
    }),
    // Simplification: state flips synchronously, though a real AudioContext
    // only transitions once the promise settles. Tests where that ordering
    // matters must override resume() with a deferred flip.
    resume() {
      this.state = 'running';
      return Promise.resolve();
    },
    close: jest.fn(),
  };
  const audioGlobal = globalThis as unknown as { AudioContext: new () => MockAudioContext };
  audioGlobal.AudioContext = function () {
    return ctx;
  } as unknown as new () => MockAudioContext;
  return ctx;
}

function createSettings(volume: number = 100): SettingsService {
  return {
    get: <T>(key: string) => (key === 'general.volume' ? volume : 100) as unknown as T,
    onChange: () => {},
  } as unknown as SettingsService;
}

function createNotification(): NotificationService {
  return { notify: jest.fn() } as unknown as NotificationService;
}

const INITIAL_STATE: PlotState = { empty: true, type: 'figure' };

describe('AudioService grid size cue', () => {
  it('plays three even taps and a higher one, after the dialog\'s close cue', async () => {
    const ctx = installAudioContextMock();
    const { AudioService } = await import('@service/audio');
    const service = new AudioService(createNotification(), createSettings(), INITIAL_STATE);

    service.playMenuCloseTone();
    const closeEnds = Math.max(...ctx.oscillators.map(osc => osc.stop.mock.calls[0][0] as number));
    const before = ctx.oscillators.length;
    service.playGridDivisionTone();

    const notes = ctx.oscillators.slice(before);
    const pitches = notes.map(osc => osc.frequency.value);
    expect(new Set(pitches.slice(0, 3)).size).toBe(1);
    expect(pitches).toHaveLength(4);
    expect(pitches[3]).toBeGreaterThan(pitches[0]);
    expect(notes[0].start.mock.calls[0][0]).toBeGreaterThanOrEqual(closeEnds);
    service.dispose();
  });

  it('plays nothing when audio mode is OFF', async () => {
    const ctx = installAudioContextMock();
    const { AudioService } = await import('@service/audio');
    const service = new AudioService(createNotification(), createSettings(), INITIAL_STATE);
    service.toggle(); // SEPARATE -> OFF

    const before = ctx.oscillators.length;
    service.playGridDivisionTone();

    expect(ctx.oscillators.length).toBe(before);
    service.dispose();
  });

  it('silences a state update made while muted, and only that one', async () => {
    const ctx = installAudioContextMock();
    const { AudioService } = await import('@service/audio');
    const service = new AudioService(createNotification(), createSettings(), INITIAL_STATE);
    const edge = { empty: true, type: 'figure', warning: true } as unknown as PlotState;

    const before = ctx.oscillators.length;
    service.runMuted(() => service.update(edge));
    expect(ctx.oscillators.length).toBe(before);

    service.update(edge);
    expect(ctx.oscillators.length).toBeGreaterThan(before);
    service.dispose();
  });
});
