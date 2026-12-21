import type { AudioPaletteEntry } from './audioPalette';

// Match the maximum direct loss to the sum of the absolute tap weights
// below. Even with every reflection in phase, a farther note stays quieter.
export const SCATTER_DIRECT_LOSS = 0.4;

// A restrained instrument palette for chords. Reserve the ordinary sine for
// points without a category. Each instrument needs at most one extra oscillator,
// always an integer harmonic so that the fundamental still reports the value.
const INSTRUMENTS = [
  // Wave, harmonic number, strength, attack, sustain (fractions of one note).
  ['triangle', 0, 0, 0.015, 0.80],
  ['sine', 2, 0.46, 0.008, 0.45],
  ['sine', 3, 0.35, 0.055, 0.85],
  ['triangle', 2, 0.30, 0.095, 0.65],
  ['sine', 5, 0.23, 0.010, 0.30],
  ['triangle', 4, 0.24, 0.020, 0.50],
  ['sine', 4, 0.33, 0.075, 0.80],
  ['triangle', 3, 0.35, 0.010, 0.40],
] as const;

/** Select the same instrument for a point in isolation and in any chord. */
export function scatterInstrument(index: number): AudioPaletteEntry {
  const [waveType, frequency, amplitude, attack, sustain] = INSTRUMENTS[index % INSTRUMENTS.length];
  // Vary the decay of larger palettes across 4–40% of the note, without
  // repeating exactly the same sound each time the eight families wrap.
  const variant = Math.floor(index / INSTRUMENTS.length);
  const decay = 0.22 + 0.18 * Math.sin(variant);
  return {
    index,
    waveType,
    harmonicMix: amplitude > 0
      ? { fundamental: 1, harmonics: [{ frequency, amplitude }] }
      : undefined,
    timbreModulation: { attack, decay, sustain, release: 0.25 },
  };
}

/**
 * A small room shared by all spatial scatter notes. A mono impulse on a stereo
 * input applies the same reflections independently to each ear, preserving X.
 * Fixed times and levels make a revisited point sound the same every time.
 */
export function createScatterRoom(context: AudioContext): ConvolverNode {
  const rate = context.sampleRate;
  const impulse = context.createBuffer(1, Math.ceil(rate * 0.175), rate);
  const channel = impulse.getChannelData(0);
  // Spread each tap slightly to soften the highs on the reflected path.
  const width = Math.max(1, Math.round(rate * 0.0002));
  // Overlapping reflections start within 10 ms. Spread the later energy
  // through the release so that distance is audible without a second note.
  for (const [seconds, level] of [
    [0.0091, 0.043],
    [0.0202, -0.037],
    [0.0427, 0.036],
    [0.0635, 0.044],
    [0.0828, -0.044],
    [0.0993, 0.051],
    [0.1161, 0.046],
    [0.1386, -0.040],
    [0.1553, 0.033],
    [0.1701, -0.026],
  ]) {
    const start = Math.round(seconds * rate);
    channel.fill(level / width, start, start + width);
  }
  const room = context.createConvolver();
  room.normalize = false;
  room.buffer = impulse;
  return room;
}
