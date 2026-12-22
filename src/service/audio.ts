import type { Disposable } from '@type/disposable';
import type { Observer } from '@type/observable';
import type { ScatterDepthMode } from '@type/settings';
import type { AudioState, PlotState, PointerGuidanceState } from '@type/state';
import type { MessageKey } from '@util/i18n';
import type { AudioPaletteEntry } from './audioPalette';
import type { NotificationService } from './notification';
import type { SettingsService } from './settings';
import { TraceType } from '@type/grammar';
import { clampEchoCount, clampEchoDuration, normalizeScatterDepthMode } from '@type/settings';
import { t } from '@util/i18n';
import { MathUtil } from '@util/math';
import { AudioPaletteIndex, AudioPaletteService } from './audioPalette';
import { resolvePointerGuidanceBeep } from './pointerGuidance';
import { createScatterRoom, SCATTER_DIRECT_LOSS, scatterInstrument } from './scatterAudio';

interface SpatialPosition {
  x: number;
  y: number;
}

interface Frequency {
  raw: number | number[];
  min: number;
  max: number;
}

interface Panning {
  x: number;
  y: number;
  rows: number;
  cols: number;
}

type AudioId = ReturnType<typeof setTimeout>;

const NULL_FREQUENCY = 100;
const WAITING_FREQUENCY = 440;
const COMPLETE_FREQUENCY = 880;

// Warning
const WARNING_FREQUENCY = 180;
const WARNING_DURATION = 0.2;
const WARNING_SPACE = 0.1;

// Menu open/close cue (Go-To modal). A short two-note "tick" arpeggio that
// reads as UI chrome — rising when the pull-down menu opens, falling when it
// closes — kept brighter and quieter than the low descending warning pair so
// the two are never confused.
const MENU_TONE_DURATION = 0.06; // snappy tick, matches the guidance beep length
const MENU_TONE_SPACE = 0.05; // gap so the two notes read as an arpeggio, not a chord
const MENU_TONE_VOLUME_SCALE = 0.5; // quieter than data tones: "this is navigation"
const MENU_OPEN_FREQUENCIES = [660, 990]; // rising: menu drops down
const MENU_CLOSE_FREQUENCIES = [990, 660]; // falling: menu retracts
// Subplot enter/exit cues: three-note arpeggios (C5-E5-G5) so they read as a
// richer "stepping into / out of a panel" gesture, distinct from the two-note
// modal open/close ticks above. Rising = descend into a subplot, falling =
// come back out to the figure lobby.
const SUBPLOT_ENTER_FREQUENCIES = [523.25, 659.25, 783.99]; // C5-E5-G5 rising
const SUBPLOT_EXIT_FREQUENCIES = [783.99, 659.25, 523.25]; // G5-E5-C5 falling
// Chart activation cue: a rising octave (C5-C6), played when Tab, a click or a
// tap brings the reader into the chart. Two notes like the menu ticks, but an
// octave apart rather than a fifth, so "the chart is on" is not mistaken for
// a dialog opening.
const CHART_ACTIVATE_FREQUENCIES = [523.25, 1046.5]; // C5-C6 rising
// Grid size cue: three even taps and a higher one, the lines of a grid being
// drawn. Repeated notes are in no other cue, so it is not mistaken for one.
const GRID_DIVISION_FREQUENCIES = [783.99, 783.99, 783.99, 1174.66]; // G5 G5 G5-D6
const GRID_DIVISION_DELAY = 0.2; // clears the dialog's close cue

// Rotor cue: a clock being wound -- a few soft ratchet ticks, one per pawl
// click, played when the reader cycles the rotor mode. Kept short and well
// below the menu cues so it sits under the mode name the screen reader is
// speaking rather than competing with it. The ticks drift up for the next
// mode and down for the previous one, so the two directions are told apart
// without a separate sound. The clicks sit around 1.2-1.6 kHz rather than
// higher: still a crisp tick, but inside the range high-frequency hearing
// loss leaves intact, which many readers of this library live with.
const ROTOR_TICK_DURATION = 0.012; // a click, not a tone
const ROTOR_TICK_SPACE = 0.035; // ratchet cadence between clicks
const ROTOR_TICK_VOLUME_SCALE = 0.2; // quieter than the menu cues
const ROTOR_NEXT_FREQUENCIES = [1200, 1400, 1600];
const ROTOR_PREV_FREQUENCIES = [1600, 1400, 1200];

// 60 ms is short enough that rapid beeps don't blur together at the fastest
// throttle interval, while still being long enough to be clearly audible as
// a discrete tone rather than a click.
const POINTER_GUIDANCE_BEEP_DURATION = 0.06;
// 35 % of the master volume keeps guidance audibly quieter than data tones,
// so the user perceives it as a navigational cue rather than as data.
const POINTER_GUIDANCE_VOLUME = 0.35;

const DEFAULT_DURATION = 0.3;
const DEFAULT_PALETTE_INDEX = AudioPaletteIndex.SINE_BASIC;
// Keep ordinary chords together without building an arbitrarily large audio
// graph on one keypress. After the initial burst, replenish a batch at a time
// at the rate that the 300 ms envelopes finish.
const SCATTER_BATCH_SIZE = 16;
const SCATTER_VOICES = 128;
const SCATTER_BATCH_MS = Math.ceil(DEFAULT_DURATION * 1000 * SCATTER_BATCH_SIZE / SCATTER_VOICES);

enum AudioMode {
  OFF = 'off',
  SEPARATE = 'on',
  COMBINED = 'combined',
}

/**
 * The word each audio mode is announced by, as a message key. The enum values
 * are the English words themselves, so this is what keeps the announcement
 * translatable without renaming the modes.
 */
const AUDIO_MODE_MESSAGE_KEY: Record<AudioMode, MessageKey> = {
  [AudioMode.OFF]: 'notification.audioModeOff',
  [AudioMode.SEPARATE]: 'notification.audioModeOn',
  [AudioMode.COMBINED]: 'notification.audioModeCombined',
};

enum AudioSettings {
  VOLUME = 'general.volume',
  SCATTER_DEPTH_MODE = 'general.scatterDepthMode',
  ECHO_COUNT = 'general.echoCount',
  ECHO_VOLUME = 'general.echoVolume',
  ECHO_DURATION = 'general.echoDuration',
  MIN_FREQUENCY = 'general.minFrequency',
  MAX_FREQUENCY = 'general.maxFrequency',
}

// Synthetic impulse response parameters (reference: ellvix/reverb-testing).
const REVERB_IR_DECAY = 2;
const REVERB_IR_DURATION = 1.5;
// Per-echo reverb ramp. The original tone gets none; each subsequent echo's
// wet-gain and tail length scale with its position out of `maxEchoCount`,
// reaching these caps at the conceptual final echo position. Kept subtle on
// purpose — the echoes themselves carry the 3D cue, the reverb is colour.
//
// The wet gain deliberately exceeds unity. A ConvolverNode normalizes its
// impulse response by default, so a wet path at 1.0 sits well below the dry
// tone it is colouring and the tail is inaudible against it; the boost buys
// back that headroom. It cannot clip: the wet path meets the dry one at a
// DynamicsCompressorNode, which limits rather than wraps, and the echo it
// applies to is already attenuated by its own `volumeScale`.
const MAX_ECHO_REVERB_WET = 1.6;
const MAX_ECHO_REVERB_TAIL = 0.3;

/**
 * Wall-clock length in milliseconds of the echo tail a point produces: the
 * onset of its final echo, plus that echo's own tone and its reverb decay.
 * Mirrors the scheduling in `scheduleEchoes` and `playOscillator`.
 *
 * Exported so the arithmetic autoplay paces itself by can be tested without
 * standing up an `AudioContext`.
 *
 * @param numEchoes - Echoes actually scheduled for the point
 * @param maxEchoCount - Configured maximum, which sets the reverb ramp
 * @param echoDurationSeconds - Delay between consecutive echoes
 * @returns Tail length in milliseconds; 0 when no echoes are scheduled
 */
export function echoTailMs(
  numEchoes: number,
  maxEchoCount: number,
  echoDurationSeconds: number,
): number {
  if (numEchoes <= 0 || maxEchoCount <= 0) {
    return 0;
  }
  return (
    numEchoes * echoDurationSeconds
    + DEFAULT_DURATION
    + MAX_ECHO_REVERB_TAIL * (numEchoes / maxEchoCount)
  ) * 1e3;
}

/**
 * Service responsible for audio sonification of plot data.
 * Implements the Observer pattern to receive state updates from plot models
 * and converts data values to audio frequencies with spatial panning.
 *
 * Features:
 * - Frequency mapping based on data value ranges
 * - Stereo panning based on x-position in plot
 * - Distinct timbres for multiclass/multiline plots via AudioPaletteService
 * - ADSR envelope shaping for natural tone attack/decay
 * - Simultaneous tone playback for intersection points
 * - Warning and notification tones for boundaries and completion
 */
export class AudioService implements Observer<PlotState>, Disposable {
  private readonly notification: NotificationService;
  private readonly audioPalette: AudioPaletteService;

  private isCombinedAudio: boolean;
  /** Whether state updates are silent for now; see {@link runMuted}. */
  private muted = false;
  private mode: AudioMode;
  private readonly activeAudioIds: Map<AudioId, AudioNode | AudioNode[]>;
  // Pending setTimeouts for queued echoes. Tracked separately from
  // activeAudioIds so navigation can cancel queued echoes without disturbing
  // already-sounding tones.
  private readonly pendingEchoTimeouts: Set<AudioId>;

  private volume: number;
  private scatterDepthMode: ScatterDepthMode;
  private scatterRoom: ConvolverNode | null = null;
  private scatterDepthActive = false;
  private maxEchoCount: number;
  // Multiplier (0-1) applied to the main tone's volume for the Nth echo.
  // Each echo position lerps from 1.0 (original tone) to this value at i = maxEchoCount.
  private echoVolume: number;
  // Delay between successive echoes, in seconds.
  private echoDuration: number;
  private minFrequency: number;
  private maxFrequency: number;
  private readonly audioContext: AudioContext;
  private readonly compressor: DynamicsCompressorNode;
  private nextPointerGuidanceBeepAt: number;
  private pendingCue: (() => void) | null;
  private reverbIR: AudioBuffer | null = null;
  // Wall-clock time (Date.now scale) at which the 3D echo tail of the most
  // recently sonified point falls silent. 0 when that point scheduled no
  // echoes, which is every point of every trace without z data.
  private echoTailEndsAt: number;
  // Timer for the pending step of the chord currently playing out, so a new
  // point can cancel the old one's chain instead of letting it keep scheduling
  // tones and echoes for a point the user has already left.
  private chordChainId: AudioId | null;

  /**
   * Creates an instance of AudioService.
   * Initializes the Web Audio API context, compressor, and audio palette.
   * Subscribes to settings changes for volume and frequency range updates.
   *
   * @param notification - Service for displaying audio mode notifications to users
   * @param settings - Service providing user preferences for volume and frequency range
   * @param state - Initial plot state used to configure audio mode
   */
  public constructor(notification: NotificationService, settings: SettingsService, state: PlotState) {
    this.notification = notification;
    this.audioPalette = new AudioPaletteService();

    this.isCombinedAudio = false;
    this.mode = AudioMode.SEPARATE;
    this.updateMode(state);
    this.activeAudioIds = new Map();
    this.pendingEchoTimeouts = new Set();
    this.echoTailEndsAt = 0;
    this.chordChainId = null;

    this.volume = this.normalizeVolume(settings.get<number>(AudioSettings.VOLUME));
    this.scatterDepthMode = normalizeScatterDepthMode(settings.get(AudioSettings.SCATTER_DEPTH_MODE));
    this.maxEchoCount = this.normalizeEchoCount(settings.get<number>(AudioSettings.ECHO_COUNT));
    this.echoVolume = this.normalizeEchoVolume(settings.get<number>(AudioSettings.ECHO_VOLUME));
    this.echoDuration = this.normalizeEchoDuration(settings.get<number>(AudioSettings.ECHO_DURATION));
    this.minFrequency = settings.get<number>(AudioSettings.MIN_FREQUENCY);
    this.maxFrequency = settings.get<number>(AudioSettings.MAX_FREQUENCY);
    settings.onChange((event) => {
      if (event.affectsSetting(AudioSettings.VOLUME)) {
        this.volume = this.normalizeVolume(event.get<number>(AudioSettings.VOLUME));
      }
      if (event.affectsSetting(AudioSettings.SCATTER_DEPTH_MODE)) {
        this.scatterDepthMode = normalizeScatterDepthMode(event.get(AudioSettings.SCATTER_DEPTH_MODE));
        if (this.scatterDepthActive) {
          this.cancelPendingEchoes();
        }
        this.disconnectScatterRoom();
      }
      if (event.affectsSetting(AudioSettings.ECHO_COUNT)) {
        this.maxEchoCount = this.normalizeEchoCount(event.get<number>(AudioSettings.ECHO_COUNT));
        if (this.maxEchoCount === 0) {
          this.cancelPendingEchoes();
          this.disconnectScatterRoom();
        }
      }
      if (event.affectsSetting(AudioSettings.ECHO_VOLUME)) {
        this.echoVolume = this.normalizeEchoVolume(event.get<number>(AudioSettings.ECHO_VOLUME));
      }
      if (event.affectsSetting(AudioSettings.ECHO_DURATION)) {
        this.echoDuration = this.normalizeEchoDuration(event.get<number>(AudioSettings.ECHO_DURATION));
      }
      if (event.affectsSetting(AudioSettings.MIN_FREQUENCY)) {
        this.minFrequency = event.get<number>(AudioSettings.MIN_FREQUENCY);
      }
      if (event.affectsSetting(AudioSettings.MAX_FREQUENCY)) {
        this.maxFrequency = event.get<number>(AudioSettings.MAX_FREQUENCY);
      }
    });

    this.audioContext = new AudioContext();
    this.compressor = this.initCompressor();
    this.nextPointerGuidanceBeepAt = 0;
    this.pendingCue = null;
  }

  /**
   * Disposes of all audio resources and cleans up the service.
   * Stops all active audio, disposes the audio palette, disconnects
   * the compressor, and closes the AudioContext.
   */
  public dispose(): void {
    // Drop any cue still waiting on AudioContext.resume(); its then-callback
    // must not schedule audio against the closing context.
    this.pendingCue = null;
    this.stopAll();
    this.reverbIR = null;
    this.audioPalette.dispose();

    if (this.audioContext.state !== 'closed') {
      this.compressor.disconnect();
      void this.audioContext.close();
    }
  }

  private initCompressor(): DynamicsCompressorNode {
    const compressor = this.audioContext.createDynamicsCompressor();
    compressor.threshold.value = -50;
    compressor.knee.value = 40;
    compressor.ratio.value = 12;
    compressor.attack.value = 0;
    compressor.release.value = 0.25;

    const smoothGain = this.audioContext.createGain();
    smoothGain.gain.value = 0.5;

    compressor.connect(smoothGain);
    smoothGain.connect(this.audioContext.destination);

    return compressor;
  }

  private updateMode(state: PlotState): void {
    if (state.empty || state.type === 'figure') {
      return;
    }

    const traceState = state.type === 'subplot' ? state.trace : state;
    if (
      traceState.empty
      || traceState.hasMultiPoints === this.isCombinedAudio
    ) {
      return;
    }

    this.isCombinedAudio = traceState.hasMultiPoints;
    if (this.mode === AudioMode.OFF) {
      return;
    }

    if (this.isCombinedAudio) {
      this.mode = AudioMode.COMBINED;
    } else {
      this.mode = AudioMode.SEPARATE;
    }
  }

  /**
   * Runs a change whose state update should make no sound, because a cue of
   * its own stands in for the point's tones.
   * @param change - What notifies the observers
   */
  public runMuted(change: () => void): void {
    this.muted = true;
    try {
      change();
    } finally {
      this.muted = false;
    }
  }

  /**
   * Observer callback invoked when plot state changes.
   * Plays appropriate audio based on the current data point, including:
   * - Empty/warning tones for out-of-bounds navigation
   * - Simultaneous tones for multiline intersection points
   * - Single tones with frequency mapped to data value
   * - Continuous smooth tones for violin/density plots
   *
   * @param state - The updated plot state containing audio parameters
   */
  public update(state: PlotState): void {
    this.updateMode(state);

    // A subplot's empty state is a layer edge's words, "No additional layer".
    // `Subplot.switchLayer` and `Context.stepTrace` always send it right after
    // the active trace's empty state, which carries the cursor's pan and
    // sounds the boundary: a tone here too was a second, centred chord on top
    // of it. Nothing to sound, so it must not claim the shared deferred-cue
    // slot either -- on a suspended context it would take the trace's chord's
    // place there, and the edge would be silent.
    if (state.empty && state.type === 'subplot' && !state.warning) {
      return;
    }

    // Cancel any echoes queued from the previous navigation so they don't
    // bleed into the new point's playback, and the chord chain with them: it
    // outlives update() and would otherwise keep queueing tones and echoes for
    // a point the user has already left. Already-sounding tones are left alone
    // to avoid an audible click from cutting them off mid-envelope; autoplay
    // paces itself past those by reading echoTailDeadline.
    this.cancelPendingEchoes();
    this.cancelChordChain();
    this.scatterDepthActive = !state.empty && state.type === 'trace' && !!state.audio?.scatterDepth;

    // Play audio only if turned on.
    if (this.mode === AudioMode.OFF || this.muted) {
      return;
    }

    // A suspended context reports currentTime === 0, so a data tone scheduled
    // against it starts and stops at the same frozen instant and is simply
    // never heard — the context is created from a timeout after focus-in, and
    // when that focus is programmatic (a screen reader's virtual cursor,
    // `autofocus`, a host page calling `.focus()`) it is born suspended and
    // stays that way. The cue paths defer behind resume() one level down; the
    // data tones defer here, so the first point of a chart is heard rather
    // than dropped. Keyboard navigation is the user gesture resume() needs.
    if (this.audioContext.state !== 'running') {
      // At volume 0 the update is silent whichever branch it takes, so it must
      // neither trigger resume() nor claim the shared deferred-cue slot —
      // mirroring the outer guards in playEmptyTone and playMenuTone.
      if (this.volume > 0) {
        this.scheduleWhenRunning(() => this.playState(state));
      }
      return;
    }

    this.playState(state);
  }

  /**
   * Sounds one plot state on a running {@link AudioContext}.
   *
   * Split out of {@link update} so the whole path — cue tones and data tones
   * alike — can be deferred behind {@link AudioContext.resume} as a unit.
   * Re-checks mode and context state because it can run after that async gap,
   * by which point the user may have turned sound off or the context may have
   * been closed on disposal.
   *
   * @param state - The plot state to sonify
   */
  private playState(state: PlotState): void {
    if (this.mode === AudioMode.OFF || this.audioContext.state !== 'running') {
      return;
    }

    if (state.empty) {
      if (state.warning) {
        this.playWarningTone();
      } else if (state.type === 'trace' && state.audio) {
        // Use the panning from state.audio which contains the boundary position
        this.playEmptyTone({
          x: state.audio.x,
          y: state.audio.y,
          rows: state.audio.rows,
          cols: state.audio.cols,
        });
      } else if (state.type === 'subplot') {
        // Words only; update() already returns before reaching here.
      } else {
        // Figure empty state - no spatial audio info available
        this.playEmptyTone({ x: 0, y: 0, rows: 1, cols: 1 });
      }
      return;
    }
    if (state.type !== 'trace') {
      return;
    }

    // Handle intersection logic for multiline plots. Step and ROC traces
    // inherit LineTrace's intersection detection — two series sharing an
    // exact (x, y) sample is a data property, not a path-geometry one — so
    // they belong here too; every ROC curve shares (0, 0) and (1, 1) with
    // every other, and the rotor's intersection mode lands on exactly those.
    // A precision-recall curve is the same case: curves scored on one test
    // set share the loosest threshold's point (recall 1, the prevalence).
    // Compared against the enum rather than a bare string so a renamed
    // member breaks the build instead of silently disabling the chord.
    //
    // RADAR and POLAR_AREA also inherit that detection and their state does
    // carry `intersections`, and the coincidence is real on a circle too — a
    // shared spoke and value is one point either way. They are left out
    // because a chord is several tones at once and a radar reads position by
    // ear, out and back around the circle: sounding them together spends the
    // one cue the layout has. Adding them here would sound correct, so this is
    // a choice about what a radar is for, not a gap to close by accident.
    if (
      (state.traceType === TraceType.LINE
        || state.traceType === TraceType.STEP
        || state.traceType === TraceType.ROC
        || state.traceType === TraceType.PR_CURVE)
      && !state.empty
      && Array.isArray(state.intersections)
      && state.intersections.length > 1
    ) {
      this.stopAll();
      this.playSimultaneousTones(state.intersections);
      return;
    }

    const audio = state.audio;
    // A filtered scatter group keeps its place on the chart's full X scale.
    const panning = audio.scatterPan ? { ...audio.panning, ...audio.scatterPan } : audio.panning;

    // A gap carries no magnitude to pitch. Interpolating it would hand the
    // oscillator a non-finite frequency, so sound it the way an out-of-bounds
    // move already sounds — the point exists to navigate to, it just has no
    // value, which is what the text layer announces as "missing".
    //
    // Deliberately not scoped to bar traces: a bar gap was the first to reach
    // this, and a sized Venn diagram's unsized region now does too (#1416),
    // but a non-finite magnitude from any trace is just as unplayable, and
    // this service has no business knowing which type sent it.
    if (typeof audio.freq.raw === 'number' && !Number.isFinite(audio.freq.raw)) {
      this.playEmptyTone(panning);
      return;
    }

    // Resolve palette entry from group index or candlestick trend
    let groupIndex = audio.group;
    if (audio.trend && groupIndex === undefined) {
      groupIndex = this.audioPalette.getCandlestickGroupIndex(audio.trend);
    }
    const paletteEntry = groupIndex !== undefined
      ? this.audioPalette.getPaletteEntry(groupIndex)
      : undefined;

    const echoZ = !audio.scatterDepth || this.scatterDepthMode === 'echo' ? audio.zIntensity : undefined;
    if (audio.isContinuous) {
      this.playSmooth(
        audio.freq,
        panning,
        paletteEntry,
        audio.volumeMultiplier,
        audio.volumeScale,
      );
    } else if (Array.isArray(audio.freq.raw)) {
      const values = audio.freq.raw as number[];
      if (values.length === 0) {
        this.playZeroTone(panning);
        return;
      }

      // Per-tone stereo slots, parallel to freq.raw, when the chord spans
      // different x positions (a scatter ROW plays one note per point).
      // Falls back to the shared position for the common case.
      const panAt = (i: number): number => audio.panX?.[i] ?? panning.x;

      let currentIndex = 0;
      const playRate = this.mode === AudioMode.SEPARATE ? 50 : 0;
      const spatial = audio.scatterDepth && this.scatterDepthMode === 'spatial' && this.maxEchoCount > 0;
      const colored = audio.scatterTimbre !== undefined || spatial;
      // Nested zero-delay timers are clamped by browsers. One per point
      // spreads a 128-note chord over half a second. Leave arpeggios and
      // counted echo trains on their original one-note schedules.
      const batchSize = colored && !playRate && echoZ === undefined ? SCATTER_BATCH_SIZE : 1;
      const voices = playRate ? Math.ceil(DEFAULT_DURATION * 1000 / playRate) : SCATTER_VOICES;
      const scale = colored ? 1 / Math.sqrt(Math.min(values.length, voices)) : 1;
      const playNext = (): void => {
        const end = Math.min(currentIndex + batchSize, values.length);
        while (currentIndex < end) {
          const i = currentIndex++;
          const toneFreq = {
            min: audio.freq.min,
            max: audio.freq.max,
            raw: values[i],
          };
          this.playDataTone(audio, toneFreq, { ...panning, x: panAt(i) }, paletteEntry, i, scale);
        }
        if (currentIndex >= values.length) {
          return;
        }
        // A single pending step can be cancelled on navigation, mute or
        // disposal, even when there are thousands of observations left.
        const delay = batchSize > 1 && currentIndex >= SCATTER_VOICES ? SCATTER_BATCH_MS : playRate;
        this.chordChainId = setTimeout(() => {
          this.chordChainId = null;
          if (this.mode !== AudioMode.OFF) {
            playNext();
          }
        }, delay);
      };

      // Marked before the chord starts, not from inside the chain: the last
      // tone of a staggered chord schedules its echoes playRate * (n - 1) ms
      // from now, and autoplay reads this deadline on the current step.
      this.markEchoTail(echoZ, Math.max(0, values.length - 1) * playRate);
      playNext();
    } else {
      const value = audio.freq.raw as number;
      const zScalar = typeof echoZ === 'number' ? echoZ : undefined;
      if (value === 0 && (audio.zeroClick || AudioService.isZeroMagnitude(audio))) {
        // A trace can opt into a percussive click for exact zeros (e.g. the
        // candlestick delta layer, where zero means "on the reference line").
        if (audio.zeroClick) {
          this.playClickTone(panning);
        } else {
          this.playZeroTone(panning);
        }
        // A zero-magnitude point still carries a z value; the echo train is the
        // only channel that conveys it, so it plays over the zero/click marker.
        this.scheduleEchoes(audio.freq, panning, paletteEntry, zScalar);
        this.markEchoTail(zScalar);
      } else if (audio.glide) {
        // The glide already uses the full note duration to carry direction;
        // layering echoes on it would blur the sweep it exists to convey.
        this.playGlideTone(audio.freq, panning, audio.glide);
      } else {
        this.playDataTone(audio, audio.freq, panning, paletteEntry);
        this.markEchoTail(zScalar);
      }
    }
  }

  /**
   * Whether a value of exactly 0 is the absence of a magnitude, which the low
   * "null" tone marks, rather than a place in the register.
   *
   * A magnitude of 0 -- a bar of no height, an empty bin, a cell of nothing --
   * is an absence whatever else the chart holds: a bar of 0 between negative
   * and positive bars is still no bar, and the null tone is how a listener
   * hears that. A position is not. Where a line, a contour or a quantile is
   * drawn on an axis that runs below zero, 0 lies between the values either
   * side of it, and the null tone, which sounds below the whole register,
   * said it was lower than the minimum. An ordinal level's code is a place
   * too: a level coded 0 is the lowest level, not a missing one. A register
   * that is not finite has no place to put a 0, so it keeps the null tone.
   *
   * @param audio - The point's audio state
   * @returns True when a 0 is to be played as the null tone
   */
  private static isZeroMagnitude(audio: AudioState): boolean {
    const { min, max } = audio.freq;
    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      return true;
    }
    // A scatter point on the axis has the same pitch and instrument in the
    // group and when inspected, even if zero is the minimum of the scale.
    if (audio.ordinal === true || audio.scatterDepth || audio.scatterTimbre !== undefined || audio.scatterPan) {
      return false;
    }
    return audio.positional !== true || Math.min(min, max) >= 0;
  }

  /**
   * Where a point sits in the stereo field, from -1 (hard left) through 0
   * (centre) to 1 (hard right).
   *
   * A trace with one column has no horizontal position to carry: a
   * single-series horizontal bar chart stacks its bars down the page, and a
   * gauge is one needle. The centre is the honest answer, and the
   * interpolation cannot give it — with `cols: 1` the source range is empty,
   * and {@link MathUtil.interpolate} answers an empty range with its `toMin`,
   * which here is hard left. So every tone of such a chart played out of one
   * ear, for the whole chart, in every mode: not "no horizontal position" but
   * a positive claim of "far left", contradicting a highlight that moves
   * vertically (#945). `cols: 0`, which several traces fall back to, landed
   * in the same place.
   *
   * Centred here rather than inside `interpolate`, because an empty source
   * range means something different to this file's other caller: a series
   * whose values are all equal should sound at the bottom of the frequency
   * range, not in the middle of it. Only a range symmetric about a neutral
   * point wants its midpoint.
   *
   * @param panning - The point's column index and the trace's column count
   * @returns The stereo position, within [-1, 1]
   */
  private stereoSlotOf(panning: Panning): number {
    if (panning.cols <= 1) {
      return 0;
    }
    return MathUtil.clamp(
      MathUtil.interpolate(panning.x, 0, panning.cols - 1, -1, 1),
      -1,
      1,
    );
  }

  /**
   * Plays a pitched tone that glides its frequency over the note duration to
   * convey a direction: `'up'` rises (a "whoosh"), `'down'` falls (a drop).
   *
   * The base pitch — mapped from the data value in `freq` exactly like
   * {@link playTone} — is where the glide starts, so pitch still encodes the
   * value (e.g. |delta|) while the sweep direction carries an independent
   * meaning (e.g. above vs below the reference line). The sweep spans a
   * perfect fifth (frequency ratio 1.5), large enough to be unmistakably
   * directional yet musical, and is stereo-panned by x like every data tone.
   *
   * @param freq - Frequency mapping for the base pitch
   * @param panning - Position information for stereo placement
   * @param direction - Sweep direction: 'up' rises, 'down' falls
   * @returns AudioId for the played tone
   */
  private playGlideTone(
    freq: Frequency,
    panning: Panning,
    direction: 'up' | 'down',
  ): AudioId {
    // Silent at volume 0 (an exponential ramp target of 0 would throw a
    // RangeError anyway); return a harmless self-clearing id so the caller
    // still gets an AudioId to track.
    if (this.volume <= 0) {
      const audioId = setTimeout(() => this.activeAudioIds.delete(audioId), 0);
      this.activeAudioIds.set(audioId, []);
      return audioId;
    }

    const ctx = this.audioContext;
    const startTime = ctx.currentTime;
    const duration = DEFAULT_DURATION;

    const baseFrequency = MathUtil.interpolate(
      freq.raw as number,
      freq.min,
      freq.max,
      this.minFrequency,
      this.maxFrequency,
    );
    // Perfect fifth sweep: unmistakably directional but still musical.
    const SWEEP_RATIO = 1.5;
    const targetFrequency = direction === 'up'
      ? baseFrequency * SWEEP_RATIO
      : baseFrequency / SWEEP_RATIO;
    // exponentialRampToValueAtTime rejects non-positive targets. A misconfigured
    // (negative) Min Frequency setting can push baseFrequency <= 0, so floor
    // both endpoints just above zero — otherwise the throw would propagate out
    // of update() and abort the remaining observer updates for this keypress.
    const safeBase = Math.max(baseFrequency, 1e-3);
    const safeTarget = Math.max(targetFrequency, 1e-3);

    const oscillator = ctx.createOscillator();
    // Triangle rising, sine falling: the softer sine reinforces the "drop".
    oscillator.type = direction === 'up' ? 'triangle' : 'sine';
    oscillator.frequency.setValueAtTime(safeBase, startTime);
    // Exponential glide reads as a smooth, natural pitch slide (linear-in-Hz
    // sounds like it decelerates).
    oscillator.frequency.exponentialRampToValueAtTime(
      safeTarget,
      startTime + duration,
    );

    const gainNode = ctx.createGain();
    gainNode.gain.setValueAtTime(1e-4 * this.volume, startTime);
    gainNode.gain.linearRampToValueAtTime(this.volume, startTime + duration * 0.15);
    gainNode.gain.linearRampToValueAtTime(1e-4 * this.volume, startTime + duration);

    const xPos = this.stereoSlotOf(panning);
    // createStereoPanner is unavailable on Safari < 14.5; degrade to mono.
    const stereoPanner = typeof ctx.createStereoPanner === 'function'
      ? ctx.createStereoPanner()
      : null;
    if (stereoPanner) {
      stereoPanner.pan.value = xPos;
    }

    oscillator.connect(gainNode);
    if (stereoPanner) {
      gainNode.connect(stereoPanner);
      stereoPanner.connect(this.compressor);
    } else {
      gainNode.connect(this.compressor);
    }

    oscillator.start(startTime);
    oscillator.stop(startTime + duration);

    const nodes: AudioNode[] = stereoPanner
      ? [oscillator, gainNode, stereoPanner]
      : [oscillator, gainNode];
    const audioId = setTimeout(() => {
      nodes.forEach(node => node.disconnect());
      this.activeAudioIds.delete(audioId);
    }, duration * 1e3 * 2);
    this.activeAudioIds.set(audioId, [oscillator]);
    return audioId;
  }

  /** A single point or the corresponding note of a scatter chord. */
  private playDataTone(
    audio: AudioState,
    freq: Frequency,
    panning: Panning,
    palette: AudioPaletteEntry | undefined,
    i = 0,
    scale = 1,
  ): void {
    const index = Array.isArray(audio.scatterTimbre) ? audio.scatterTimbre[i] : audio.scatterTimbre;
    const instrument = index !== undefined && Number.isInteger(index) && index >= 0
      ? scatterInstrument(index)
      : palette;
    const z = Array.isArray(audio.zIntensity) ? audio.zIntensity[i] : audio.zIntensity;
    const mode = audio.scatterDepth ? this.scatterDepthMode : 'echo';
    const depth = mode === 'spatial' && this.maxEchoCount > 0 && z !== undefined && Number.isFinite(z)
      ? MathUtil.clamp(z, 0, 1)
      : 0;
    this.playTone(freq, panning, instrument, scale * (1 - SCATTER_DIRECT_LOSS * depth), 0, depth);
    if (mode === 'echo') {
      this.scheduleEchoes(freq, panning, instrument, z, scale);
    }
  }

  private playTone(
    freq: Frequency,
    panning: Panning,
    paletteEntry?: AudioPaletteEntry,
    volumeScale: number = 1,
    reverbAmount: number = 0,
    depth = 0,
  ): AudioId {
    const frequency = MathUtil.interpolate(freq.raw as number, freq.min, freq.max, this.minFrequency, this.maxFrequency);
    const x = this.stereoSlotOf(panning);
    // Y-axis not used for stereo panning
    return this.playOscillator(frequency, { x, y: 0 }, paletteEntry, volumeScale, reverbAmount, depth);
  }

  /**
   * Creates an ADSR gain envelope for a palette entry, or returns a default curve.
   * When timbreModulation is present, uses precise Web Audio scheduling and returns null.
   * Otherwise, returns a value curve array for setValueCurveAtTime.
   */
  private createAdsrEnvelope(
    gainNode: GainNode,
    paletteEntry: AudioPaletteEntry | undefined,
    volume: number,
    startTime: number,
    duration: number,
    depth = 0,
  ): number[] | null {
    if (paletteEntry?.timbreModulation) {
      const { attack, decay, sustain, release } = paletteEntry.timbreModulation;
      // Round the onset by up to 22 ms. The note ends at the same time,
      // keeping the cue independent of pitch, pan and autoplay cadence.
      const attackTime = duration * attack + 0.022 * depth;
      const decayTime = duration * decay;
      const releaseTime = duration * release;
      const sustainTime = duration - attackTime - decayTime - releaseTime;

      gainNode.gain.setValueAtTime(1e-4 * volume, startTime);
      gainNode.gain.linearRampToValueAtTime(volume, startTime + attackTime);
      gainNode.gain.linearRampToValueAtTime(
        sustain * volume,
        startTime + attackTime + decayTime,
      );
      if (sustainTime > 0) {
        gainNode.gain.setValueAtTime(
          sustain * volume,
          startTime + attackTime + decayTime + sustainTime,
        );
      }
      gainNode.gain.linearRampToValueAtTime(1e-4 * volume, startTime + duration);

      return null;
    } else {
      return [
        0.5 * volume,
        volume,
        0.5 * volume,
        0.5 * volume,
        0.5 * volume,
        0.1 * volume,
        1e-4 * volume,
      ];
    }
  }

  private playOscillator(
    frequency: number,
    position: SpatialPosition = { x: 0, y: 0 },
    paletteEntry?: AudioPaletteEntry,
    volumeScale: number = 1,
    reverbAmount: number = 0,
    depth = 0,
  ): AudioId {
    const duration = DEFAULT_DURATION;
    const startTime = this.audioContext.currentTime;

    // Fall back to default palette entry (sine) if none provided
    if (!paletteEntry) {
      paletteEntry = this.audioPalette.getPaletteEntry(DEFAULT_PALETTE_INDEX);
    }

    // Create oscillators from palette entry
    const oscillators: OscillatorNode[] = [];
    const gainNodes: GainNode[] = [];

    // Primary oscillator
    const primaryOsc = this.audioContext.createOscillator();
    primaryOsc.type = paletteEntry.waveType;
    primaryOsc.frequency.value = frequency;
    oscillators.push(primaryOsc);

    // Harmonic oscillators
    if (paletteEntry.harmonicMix) {
      for (const harmonic of paletteEntry.harmonicMix.harmonics) {
        const harmonicOsc = this.audioContext.createOscillator();
        harmonicOsc.type = paletteEntry.waveType;
        harmonicOsc.frequency.value = harmonic.frequency * frequency;
        oscillators.push(harmonicOsc);
      }
    }

    const scaledVolume = this.volume * Math.max(0, volumeScale);

    // Create gain nodes with ADSR envelope for each oscillator
    for (let i = 0; i < oscillators.length; i++) {
      const gainNode = this.audioContext.createGain();
      let oscillatorVolume = scaledVolume;

      if (i === 0) {
        // Primary oscillator uses fundamental amplitude
        if (paletteEntry.harmonicMix) {
          oscillatorVolume *= paletteEntry.harmonicMix.fundamental;
        }
      } else {
        // Harmonic oscillator uses its amplitude
        const harmonic = paletteEntry.harmonicMix!.harmonics[i - 1];
        oscillatorVolume *= harmonic.amplitude;
      }

      const envelope = this.createAdsrEnvelope(
        gainNode,
        paletteEntry,
        oscillatorVolume,
        startTime,
        duration,
        depth,
      );

      if (envelope !== null) {
        gainNode.gain.setValueCurveAtTime(envelope, startTime, duration);
      }

      gainNodes.push(gainNode);
    }

    // Use StereoPannerNode for smooth left-right stereo panning
    // This is simpler and more direct than PannerNode for stereo-only panning
    const stereoPanner = this.audioContext.createStereoPanner();
    stereoPanner.pan.value = position.x; // position.x is already -1 (left) to 1 (right)

    // Connect oscillators → gain nodes → stereo panner.
    for (let i = 0; i < oscillators.length; i++) {
      oscillators[i].connect(gainNodes[i]);
      gainNodes[i].connect(stereoPanner);
    }

    // Echoes layer a small reverb tail on top, scaled by their position out of
    // maxEchoCount so the effect ramps from none on the original tone to
    // MAX_ECHO_REVERB_* at the conceptual final echo. The dry path is left
    // unattenuated so echo volume stays controlled by `volumeScale` alone.
    const reverb = MathUtil.clamp(reverbAmount, 0, 1);
    const reverbActive = reverb > 0;
    const tailLen = reverbActive ? MAX_ECHO_REVERB_TAIL * reverb : 0;
    let convolver: ConvolverNode | null = null;
    let wetGain: GainNode | null = null;
    if (depth > 0) {
      // One shared short room for the entire chord. Send each note after
      // panning, with its own reflected/direct ratio.
      if (!this.scatterRoom) {
        this.scatterRoom = createScatterRoom(this.audioContext);
        this.scatterRoom.connect(this.compressor);
      }
      wetGain = this.audioContext.createGain();
      wetGain.gain.value = depth;
      stereoPanner.connect(this.compressor);
      stereoPanner.connect(wetGain);
      wetGain.connect(this.scatterRoom);
    } else if (reverbActive) {
      convolver = this.audioContext.createConvolver();
      convolver.buffer = this.getReverbIR();

      const wetAmount = MAX_ECHO_REVERB_WET * reverb;
      wetGain = this.audioContext.createGain();
      wetGain.gain.setValueAtTime(wetAmount, startTime);
      wetGain.gain.setValueAtTime(wetAmount, startTime + duration);
      // Ramps to near-silence rather than exactly 0 only for symmetry with the
      // envelope ramps above; either is legal for a linear ramp. Nothing is
      // left sounding afterwards regardless — `cleanUp` disconnects the wet
      // gain and the convolver `lifetimeMs` (tail + 50 ms) later.
      wetGain.gain.linearRampToValueAtTime(1e-4, startTime + duration + tailLen);

      stereoPanner.connect(this.compressor);
      stereoPanner.connect(convolver);
      convolver.connect(wetGain);
      wetGain.connect(this.compressor);
    } else {
      stereoPanner.connect(this.compressor);
    }

    // Start all oscillators
    oscillators.forEach(osc => osc.start(startTime));

    const cleanUp = (audioId: AudioId): void => {
      stereoPanner.disconnect();
      wetGain?.disconnect();
      convolver?.disconnect();
      for (let i = 0; i < oscillators.length; i++) {
        oscillators[i].stop();
        oscillators[i].disconnect();
        gainNodes[i].disconnect();
      }
      this.activeAudioIds.delete(audioId);
    };

    // When reverb is active, wait for the tail to finish before tearing down
    // so it doesn't get clipped mid-fade.
    const lifetimeMs = reverbActive
      ? (duration + tailLen) * 1e3 + 50
      : duration * 1e3 * 2;
    const audioId = setTimeout(() => cleanUp(audioId), lifetimeMs);
    this.activeAudioIds.set(audioId, depth > 0 && wetGain ? [...oscillators, stereoPanner, wetGain] : oscillators);
    return audioId;
  }

  /**
   * Schedules echo tones for a 3D point.
   *
   * Number of echoes scales with z: round(zIntensity * maxEchoCount). Each
   * echo at index i is identical to the original tone except the volume is
   * lerped between 1.0 (i=0, the original) and {@link echoVolume} (i=maxEchoCount).
   * Volumes are pinned to position, not count — the 2nd echo always sounds at
   * the same level whether 2 or 5 total echoes play. Echoes fire at i *
   * echoDuration after the original.
   *
   * Skipped entirely when zIntensity is undefined (non-3D traces) or 0, and
   * when maxEchoCount is 0.
   */
  private scheduleEchoes(
    freq: Frequency,
    panning: Panning,
    paletteEntry: AudioPaletteEntry | undefined,
    zIntensity: number | undefined,
    scale = 1,
  ): void {
    if (zIntensity === undefined || !Number.isFinite(zIntensity) || this.maxEchoCount <= 0) {
      return;
    }
    // A suspended context reports currentTime === 0, so every echo would be
    // scheduled at the same instant and fire as one stacked chord when the
    // context later resumes. The tone the echoes colour was dropped for the
    // same reason, so skip rather than defer.
    if (this.audioContext.state !== 'running') {
      return;
    }
    const z = MathUtil.clamp(zIntensity, 0, 1);
    const numEchoes = Math.round(z * this.maxEchoCount);
    if (numEchoes <= 0) {
      return;
    }

    for (let i = 1; i <= numEchoes; i++) {
      const delayMs = i * this.echoDuration * 1000;
      const positionFraction = i / this.maxEchoCount;
      const volumeScale = 1 - positionFraction * (1 - this.echoVolume);
      // Reverb ramps with echo position out of the configured max — so the
      // last echo when z = zMax gets the full small tail, while a mid-z
      // point's last echo gets a proportionally smaller one.
      const reverbAmount = positionFraction;
      const timeoutId: AudioId = setTimeout(() => {
        this.pendingEchoTimeouts.delete(timeoutId);
        // Re-check after the gap: the user can mute, or the context can close,
        // between the original tone and its last echo — up to maxEchoCount *
        // echoDuration later, which is seconds rather than milliseconds.
        if (this.mode === AudioMode.OFF || this.audioContext.state !== 'running') {
          return;
        }
        this.playTone(freq, panning, paletteEntry, scale * volumeScale, reverbAmount);
      }, delayMs);
      this.pendingEchoTimeouts.add(timeoutId);
    }
  }

  /**
   * Wall-clock timestamp ({@link Date.now} scale, milliseconds) at which the 3D
   * echo tail of the most recently sonified point stops sounding.
   *
   * Returns 0 when that point scheduled no echoes — every point of every trace
   * without z data — so a caller pacing itself by this value cannot slow down a
   * 2D plot.
   */
  public get echoTailDeadline(): number {
    return this.echoTailEndsAt;
  }

  /**
   * Records when the echo tail of the point just sonified will fall silent, so
   * autoplay can wait it out instead of stepping over it.
   *
   * Computed from the state synchronously rather than accumulated inside
   * {@link scheduleEchoes}, because a chord schedules most of its echoes from a
   * deferred chain — by the time those run, autoplay has already read this.
   *
   * @param zIntensity - Normalized z for the point: scalar, or per-tone array
   * @param leadMs - Delay before the last tone of a staggered chord starts
   */
  private markEchoTail(zIntensity: number | number[] | undefined, leadMs = 0): void {
    if (zIntensity === undefined || this.maxEchoCount <= 0) {
      return;
    }
    // Mirrors the guard in scheduleEchoes: a suspended context queues no echoes
    // at all, so publishing a deadline would have autoplay wait out a tail that
    // is never going to sound.
    if (this.audioContext.state !== 'running') {
      return;
    }

    const zValues = Array.isArray(zIntensity) ? zIntensity : [zIntensity];
    const numEchoes = zValues.reduce((longest, z) => {
      const clamped = Number.isFinite(z) ? MathUtil.clamp(z, 0, 1) : 0;
      return Math.max(longest, Math.round(clamped * this.maxEchoCount));
    }, 0);

    const tailMs = echoTailMs(numEchoes, this.maxEchoCount, this.echoDuration);
    if (tailMs <= 0) {
      return;
    }

    this.echoTailEndsAt = Math.max(this.echoTailEndsAt, Date.now() + leadMs + tailMs);
  }

  private cancelPendingEchoes(): void {
    this.pendingEchoTimeouts.forEach(id => clearTimeout(id));
    this.pendingEchoTimeouts.clear();
    // Nothing is queued any more, so nothing is left for autoplay to wait on.
    this.echoTailEndsAt = 0;
  }

  private disconnectScatterRoom(): void {
    this.scatterRoom?.disconnect();
    this.scatterRoom = null;
  }

  /**
   * Cancels the pending step of a chord that is still playing out.
   *
   * A chord plays a note or a batch per timer tick. Without this the chain keeps
   * sounding — and keeps queueing echoes — for a point the user has already
   * navigated away from.
   */
  private cancelChordChain(): void {
    if (this.chordChainId !== null) {
      clearTimeout(this.chordChainId);
      this.chordChainId = null;
    }
  }

  private playSmooth(
    freq: Frequency,
    panning: Panning,
    paletteEntry?: AudioPaletteEntry,
    volumeMultiplier?: number,
    volumeScale?: number,
  ): void {
    const ctx = this.audioContext;
    const startTime = ctx.currentTime;
    const duration = DEFAULT_DURATION;
    const freqs = (freq.raw as number[]).map(v =>
      MathUtil.interpolate(v, freq.min, freq.max, this.minFrequency, this.maxFrequency),
    );

    // Base volume from user settings (0–1, quadratic scaling)
    const baseVolume = this.volume;

    // Use volumeScale if provided (normalized 0-1 range), otherwise use volumeMultiplier.
    // volumeScale takes precedence as the preferred approach; volumeMultiplier is kept for backward compatibility.
    let currentVolume: number;
    if (volumeScale !== undefined) {
      currentVolume = baseVolume * Math.max(0, volumeScale);
    } else {
      // Fall back to volumeMultiplier for backward compatibility
      currentVolume = baseVolume * (volumeMultiplier ?? 1.0);
    }

    if (freqs.length < 2) {
      freqs.push(freqs[0]);
    }

    const xPos = this.stereoSlotOf(panning);

    // Use palette wave type if available, otherwise default sine
    const waveType = paletteEntry?.waveType || 'sine';

    const oscillator = ctx.createOscillator();
    oscillator.type = waveType;
    oscillator.frequency.setValueCurveAtTime(freqs, startTime, duration);

    // Apply ADSR envelope from palette entry or use default curve
    const gainNode = ctx.createGain();
    const envelope = this.createAdsrEnvelope(
      gainNode,
      paletteEntry,
      currentVolume,
      startTime,
      duration,
    );

    if (envelope !== null) {
      gainNode.gain.setValueCurveAtTime(envelope, startTime, duration);
    }

    // Use StereoPannerNode for smooth left-right stereo panning
    const stereoPanner = ctx.createStereoPanner();
    stereoPanner.pan.value = xPos; // xPos is already -1 to 1

    oscillator.connect(gainNode);
    gainNode.connect(stereoPanner);
    stereoPanner.connect(this.compressor);

    oscillator.start(startTime);
    oscillator.stop(startTime + duration);

    const audioId = setTimeout(() => {
      oscillator.disconnect();
      gainNode.disconnect();
      stereoPanner.disconnect();
      this.activeAudioIds.delete(audioId);
    }, duration * 1000 * 2);

    this.activeAudioIds.set(audioId, oscillator);
  }

  /**
   * Plays a spatialized tone indicating an "empty" or out-of-bounds state.
   * Uses multiple harmonic frequencies to create a distinct "null" sound.
   *
   * The panning position from the Panning object provides directional spatial cues,
   * helping users infer where the empty state occurs within the overall layout.
   *
   * Like the menu and warning cues, an empty tone on a suspended context is
   * deferred behind {@link AudioContext.resume} instead of being scheduled at
   * currentTime === 0, where it would fire at an arbitrary later instant once
   * the context resumes, detached from the interaction that caused it.
   *
   * @param panning - Position information for spatial audio placement
   */
  private playEmptyTone(panning: Panning): void {
    // At volume 0 every exponential ramp target below collapses to 0, which
    // the Web Audio spec rejects with a RangeError. The tone would be silent
    // anyway, so it must neither trigger resume() nor claim the deferred cue
    // slot (mirroring playMenuTone's outer guard). Unlike playMenuTone, no
    // mode check here: update(), the only caller, already gates on
    // AudioMode.OFF, and scheduleEmptyTone re-checks it after the async gap.
    if (this.volume <= 0) {
      return;
    }
    this.scheduleWhenRunning(() => this.scheduleEmptyTone(panning));
  }

  /**
   * Schedules the empty-state harmonics from the current time.
   * Re-checks mode/volume/context because it can run after an async
   * {@link AudioContext.resume}, by which point the user may have turned sound
   * off or to zero, or the context may have been closed on disposal.
   * @param panning - Position information for spatial audio placement
   */
  private scheduleEmptyTone(panning: Panning): void {
    if (this.mode === AudioMode.OFF || this.volume <= 0) {
      return;
    }
    if (this.audioContext.state !== 'running') {
      return;
    }

    const xPos = this.stereoSlotOf(panning);

    const ctx = this.audioContext;
    const now = ctx.currentTime;
    const duration = 0.2;

    // Use StereoPannerNode for smooth left-right stereo panning
    const stereoPanner = ctx.createStereoPanner();
    stereoPanner.pan.value = xPos; // xPos is already -1 to 1

    const frequencies = [500, 1000, 1500, 2100, 2700];
    const gains = [1, 0.6, 0.4, 0.2, 0.1];

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.3 * this.volume, now);
    masterGain.gain.exponentialRampToValueAtTime(0.01 * this.volume, now + duration);

    masterGain.connect(stereoPanner);
    stereoPanner.connect(this.compressor);

    const oscillators: OscillatorNode[] = [];
    for (let i = 0; i < frequencies.length; i++) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.frequency.value = frequencies[i];
      osc.type = 'sine';

      gain.gain.setValueAtTime(gains[i] * this.volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001 * this.volume, now + duration);

      osc.connect(gain);
      gain.connect(masterGain);

      osc.start(now);
      osc.stop(now + duration);

      oscillators.push(osc);
    }

    const cleanUp = (audioId: AudioId): void => {
      stereoPanner.disconnect();
      masterGain.disconnect();
      oscillators.forEach((osc) => {
        osc.disconnect();
      });
      this.activeAudioIds.delete(audioId);
    };

    const audioId = setTimeout(() => cleanUp(audioId), duration * 1e3 * 2);
    this.activeAudioIds.set(audioId, oscillators);
  }

  private playOneWarningBeep(freq: number, startTime: number): void {
    // Scale by the user volume and route through the shared compressor chain
    // so boundary beeps match the loudness of data tones. A volume of 0 would
    // also make the exponential ramp target collapse to 0 (a RangeError).
    if (this.volume <= 0) {
      return;
    }

    const osc = this.audioContext.createOscillator();
    const gain = this.audioContext.createGain();

    osc.type = 'sine';
    osc.frequency.value = freq;

    gain.gain.setValueAtTime(this.volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001 * this.volume, startTime + WARNING_DURATION);

    osc.connect(gain);
    gain.connect(this.compressor);

    osc.start(startTime);
    osc.stop(startTime + WARNING_DURATION);
  }

  /**
   * Plays a warning tone to indicate navigation boundary or invalid state.
   * Consists of two descending beeps (half-step down) to clearly signal a warning.
   * Like the menu cues, a warning on a suspended context is deferred behind
   * {@link AudioContext.resume} so the first warning after focus is heard
   * instead of collapsing to a stray beep when the context later resumes.
   */
  public playWarningTone(): void {
    // At volume 0 the beeps are skipped anyway (see playOneWarningBeep); bail
    // early so a silent cue neither triggers resume() nor claims the deferred
    // cue slot (mirroring playMenuTone's outer guard).
    if (this.volume <= 0) {
      return;
    }
    this.scheduleWhenRunning(() => this.scheduleWarningTone());
  }

  /**
   * Schedules the two descending warning beeps from the current time.
   * Re-checks the context state because it can run after an async
   * {@link AudioContext.resume}, by which point disposal may have closed the
   * context. The volume is re-checked by playOneWarningBeep itself. The mode
   * is deliberately NOT re-checked here: playWarningTone is the unconditional
   * variant (its callers want the alert even when sound is OFF), and
   * playWarningToneIfEnabled layers its own mode re-check on top.
   */
  private scheduleWarningTone(): void {
    if (this.audioContext.state !== 'running') {
      return;
    }
    const now = this.audioContext.currentTime;
    this.playOneWarningBeep(WARNING_FREQUENCY, now);
    this.playOneWarningBeep(WARNING_FREQUENCY / 2 ** (1 / 12), now + WARNING_SPACE); // half step down
  }

  /**
   * Plays a warning tone only if audio mode is enabled.
   * Use this for conditional warnings that should respect user's audio
   * preferences. The mode is re-checked when a cue deferred behind
   * {@link AudioContext.resume} finally schedules, so a warning queued while
   * suspended stays suppressed if the user turns sound OFF in the meantime.
   */
  public playWarningToneIfEnabled(): void {
    if (this.mode === AudioMode.OFF) {
      return;
    }
    // See playWarningTone: a silent cue must not resume() or claim the slot.
    if (this.volume <= 0) {
      return;
    }
    this.scheduleWhenRunning(() => {
      if (this.mode === AudioMode.OFF) {
        return;
      }
      this.scheduleWarningTone();
    });
  }

  /**
   * Runs a cue's scheduling callback once the AudioContext is running.
   *
   * A suspended context (before the first user gesture reaches the audio
   * graph) reports currentTime === 0, so scheduling against it would collapse
   * the cue to the instant the context later resumes. When not running, resume
   * the context first and schedule once it settles, so the first cue after
   * focus is heard rather than dropped.
   *
   * Only the most recent deferred cue is kept (last one wins), and the slot is
   * deliberately shared across cue types (menu, subplot, warning, and
   * empty-state cues alike): replaying every cue queued while suspended would
   * stack them into one garbled chord on resume, and the latest cue — whatever
   * its type — is the one that reflects the current UI state.
   *
   * @param scheduleCue - Schedules the cue; it must re-check any mode/volume/
   * context preconditions itself, because it can run after an async gap.
   */
  private scheduleWhenRunning(scheduleCue: () => void): void {
    if (this.audioContext.state === 'running') {
      // A cue still waiting on resume() is superseded by this newer one.
      this.pendingCue = null;
      scheduleCue();
      return;
    }

    const resumePending = this.pendingCue !== null;
    this.pendingCue = scheduleCue;
    if (resumePending) {
      // The already in-flight resume() below will pick up this newer cue.
      return;
    }
    // Two-argument then(): the rejection handler must cover only resume()
    // itself. A bug thrown by the cue callback should surface as an unhandled
    // rejection, not be silently absorbed as if resume() had failed.
    void this.audioContext.resume().then(
      () => {
        const pending = this.pendingCue;
        this.pendingCue = null;
        pending?.();
      },
      () => {
        // resume() rejects on a closed context (dispose raced the resume) or
        // when the browser still blocks playback; nothing to schedule then.
        this.pendingCue = null;
      },
    );
  }

  /**
   * Plays the "menu open" cue — a short rising two-note tick — when a dialog
   * opens: Go To Extrema, help, settings, chat, the chart description, the
   * command palette, or the candlestick reference picker all share it. A
   * navigational affordance, so it plays in any audio mode except OFF
   * (mirroring playWarningToneIfEnabled).
   */
  public playMenuOpenTone(): void {
    this.playMenuTone(MENU_OPEN_FREQUENCIES);
  }

  /**
   * Plays the "menu close" cue — a short falling two-note tick — when a dialog
   * is dismissed. Plays in any audio mode except OFF.
   */
  public playMenuCloseTone(): void {
    this.playMenuTone(MENU_CLOSE_FREQUENCIES);
  }

  /**
   * Plays the "enter subplot" cue — a short rising three-note arpeggio — when
   * the user activates a subplot from the multi-panel figure lobby. A
   * navigational affordance, so it plays in any audio mode except OFF.
   */
  public playSubplotEnterTone(): void {
    this.playMenuTone(SUBPLOT_ENTER_FREQUENCIES);
  }

  /**
   * Plays the "exit subplot" cue — a short falling three-note arpeggio — when
   * the user returns from a subplot to the figure lobby. Plays in any audio
   * mode except OFF.
   */
  public playSubplotExitTone(): void {
    this.playMenuTone(SUBPLOT_EXIT_FREQUENCIES);
  }

  /**
   * Plays the "chart activated" cue — a short rising octave — when a
   * Tab, click or tap brings the reader into a chart that now takes keys.
   * This navigation cue respects the sound mode and volume.
   */
  public playChartActivateTone(): void {
    this.playMenuTone(CHART_ACTIVATE_FREQUENCIES);
  }

  /**
   * Plays the "grid cut" cue -- three quick even taps and a higher one -- when
   * the reader changes how many cells a scatter plot's grid has. It starts
   * once the dialog's close cue, played in the same turn, has finished. Plays
   * in any audio mode except OFF.
   */
  public playGridDivisionTone(): void {
    this.playMenuTone(GRID_DIVISION_FREQUENCIES, GRID_DIVISION_DELAY);
  }

  /**
   * Plays the rotor cue -- a few soft ratchet ticks, like a clock being
   * wound -- when the reader cycles the rotor mode. A navigational
   * affordance, so it plays in any audio mode except OFF, and it is kept
   * short and quiet so it never covers the mode name being announced.
   * @param direction - `next` for a forward cycle, `prev` for a backward one
   */
  public playRotorTick(direction: 'next' | 'prev'): void {
    if (this.mode === AudioMode.OFF || this.volume <= 0) {
      return;
    }
    const frequencies = direction === 'next' ? ROTOR_NEXT_FREQUENCIES : ROTOR_PREV_FREQUENCIES;
    this.scheduleWhenRunning(() => this.scheduleRotorTick(frequencies));
  }

  /**
   * Schedules the rotor cue's ticks from the current time. Re-checks
   * mode/volume/context because it can run after an async
   * {@link AudioContext.resume}.
   * @param frequencies - Tick frequencies in play order.
   */
  private scheduleRotorTick(frequencies: number[]): void {
    if (this.mode === AudioMode.OFF || this.volume <= 0) {
      return;
    }
    if (this.audioContext.state !== 'running') {
      return;
    }

    const now = this.audioContext.currentTime;
    frequencies.forEach((freq, i) => {
      this.playRotorClick(freq, now + i * ROTOR_TICK_SPACE);
    });
  }

  /**
   * Plays one ratchet click: a triangle burst that dies away almost at once,
   * so it reads as a click rather than a pitch.
   * @param freq - Oscillator frequency in Hz.
   * @param startTime - AudioContext time at which to start the click.
   */
  private playRotorClick(freq: number, startTime: number): void {
    const osc = this.audioContext.createOscillator();
    const gain = this.audioContext.createGain();

    osc.type = 'triangle';
    osc.frequency.value = freq;

    const tickVolume = this.volume * ROTOR_TICK_VOLUME_SCALE;
    gain.gain.setValueAtTime(tickVolume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001 * tickVolume, startTime + ROTOR_TICK_DURATION);

    osc.connect(gain);
    gain.connect(this.compressor);

    osc.start(startTime);
    osc.stop(startTime + ROTOR_TICK_DURATION);

    // Registered like a menu beep so stopAll()/dispose() can cancel a click
    // still waiting to start and disconnect the graph once it has played.
    const startOffset = Math.max(0, startTime - this.audioContext.currentTime);
    const nodes: AudioNode[] = [osc, gain];
    const audioId = setTimeout(() => {
      nodes.forEach(node => node.disconnect());
      this.activeAudioIds.delete(audioId);
    }, (startOffset + ROTOR_TICK_DURATION * 2) * 1000);
    this.activeAudioIds.set(audioId, nodes);
  }

  /**
   * Schedules a sequence of short menu-cue beeps. Shared by the open/close
   * cues; the frequency order encodes direction (rising = open, falling = close).
   * @param frequencies - Beep frequencies in play order.
   * @param delay - Seconds to wait before the first beep.
   */
  private playMenuTone(frequencies: number[], delay = 0): void {
    // Menu cues are navigational: silence only when the user turned sound OFF.
    if (this.mode === AudioMode.OFF) {
      return;
    }
    // At volume 0 the exponential ramp target collapses to 0 (a RangeError) and
    // nothing would be audible anyway.
    if (this.volume <= 0) {
      return;
    }

    this.scheduleWhenRunning(() => this.scheduleMenuTone(frequencies, delay));
  }

  /**
   * Schedules a menu arpeggio's beeps back-to-back from the current time.
   * Re-checks mode/volume/context because it can run after an async
   * {@link AudioContext.resume}, by which point the user may have turned sound
   * off or to zero, or the context may have been closed on disposal.
   * @param frequencies - Beep frequencies in play order.
   * @param delay - Seconds to wait before the first beep.
   */
  private scheduleMenuTone(frequencies: number[], delay: number): void {
    if (this.mode === AudioMode.OFF || this.volume <= 0) {
      return;
    }
    if (this.audioContext.state !== 'running') {
      return;
    }

    const now = this.audioContext.currentTime + delay;
    frequencies.forEach((freq, i) => {
      this.playMenuBeep(freq, now + i * (MENU_TONE_DURATION + MENU_TONE_SPACE));
    });
  }

  /**
   * Plays a single menu-cue beep and tracks its nodes for disposal.
   * @param freq - Oscillator frequency in Hz.
   * @param startTime - AudioContext time at which to start the beep.
   */
  private playMenuBeep(freq: number, startTime: number): void {
    const osc = this.audioContext.createOscillator();
    const gain = this.audioContext.createGain();

    osc.type = 'sine';
    osc.frequency.value = freq;

    const menuVolume = this.volume * MENU_TONE_VOLUME_SCALE;
    gain.gain.setValueAtTime(menuVolume, startTime);
    // Scale the ramp target with menuVolume (like playPointerGuidanceBeep) so
    // the fade-out never inverts (tone swells) at low user volume.
    gain.gain.exponentialRampToValueAtTime(0.001 * menuVolume, startTime + MENU_TONE_DURATION);

    osc.connect(gain);
    gain.connect(this.compressor);

    osc.start(startTime);
    osc.stop(startTime + MENU_TONE_DURATION);

    // Register the nodes and a self-clearing cleanup timer so stopAll()/dispose()
    // can cancel a pending beep and disconnect the graph (mirrors the guidance
    // beep). The delay must include this beep's own start offset (a later note
    // in the arpeggio starts in the future); otherwise disconnect() fires while
    // the note is still scheduled and truncates it. The extra 2x-duration margin
    // then lets the fade-out tail finish before disconnecting.
    const startOffset = Math.max(0, startTime - this.audioContext.currentTime);
    const nodes: AudioNode[] = [osc, gain];
    const audioId = setTimeout(() => {
      nodes.forEach(node => node.disconnect());
      this.activeAudioIds.delete(audioId);
    }, (startOffset + MENU_TONE_DURATION * 2) * 1000);
    this.activeAudioIds.set(audioId, nodes);
  }

  /**
   * @param guidance - Pointer guidance state from the active trace, or null to reset guidance
   */
  public playPointerGuidance(guidance: PointerGuidanceState | null): void {
    // Reset throttle only when the pointer leaves the trace entirely. On an
    // `onCurve: true` event we deliberately keep the throttle intact: a
    // cursor sitting at the `isPointInBounds` boundary alternates on/off at
    // frame rate, and resetting on each on-curve frame would let every
    // following off-curve frame bypass the rate limit, producing a 60 Hz
    // buzz instead of discrete beeps. The cost of letting the throttle
    // carry over is at most one `minInterval` delay before the first
    // off-curve beep — an intentional, imperceptible debounce.
    if (!guidance) {
      this.nextPointerGuidanceBeepAt = 0;
      return;
    }
    if (guidance.onCurve) {
      return;
    }
    // Guidance is intentionally mode-agnostic across SEPARATE / COMBINED /
    // future audio variants: it serves a navigational role that is
    // orthogonal to how data tones are rendered. Only the explicit "audio
    // off" choice suppresses it.
    if (this.mode === AudioMode.OFF) {
      return;
    }

    // `audioContext.currentTime` returns 0 while the context is suspended
    // (before the first user gesture resumes it). The rate-limit gate
    // below would otherwise pass freely in that state; `playPointerGuidanceBeep`
    // guards against actually arming oscillators on a suspended context.
    const now = this.audioContext.currentTime;
    if (now < this.nextPointerGuidanceBeepAt) {
      return;
    }

    const beep = resolvePointerGuidanceBeep(guidance);
    if (!beep) {
      // Off-curve but out of range: leave the throttle untouched. If the
      // cursor oscillates across the maxDistancePx boundary the user would
      // otherwise hear a beep on every re-entry, since each out-of-range
      // event would reset and unblock the next in-range one.
      return;
    }

    if (!this.playPointerGuidanceBeep(beep.frequency, beep.pan, now)) {
      // Beep was skipped (volume = 0 or AudioContext not yet resumed). Don't
      // advance the throttle: doing so would silently delay the next valid
      // beep after the user turns volume back up or completes a user gesture.
      return;
    }
    this.nextPointerGuidanceBeepAt = now + beep.interval;
  }

  private playPointerGuidanceBeep(
    frequency: number,
    pan: number,
    startTime: number,
  ): boolean {
    // Skip while the AudioContext is suspended — its `currentTime` is 0, so
    // scheduling `start(0)` / `stop(0.06)` would fire an unexpected beep the
    // moment the context resumes (e.g. when the user clicks to focus after
    // hovering).
    if (this.audioContext.state !== 'running') {
      return false;
    }
    const guidanceVolume = this.volume * POINTER_GUIDANCE_VOLUME;
    if (guidanceVolume <= 0) {
      return false;
    }

    const oscillator = this.audioContext.createOscillator();
    oscillator.type = 'sine';
    oscillator.frequency.value = frequency;

    const gainNode = this.audioContext.createGain();
    gainNode.gain.setValueAtTime(guidanceVolume, startTime);
    // Scale the ramp target with guidanceVolume so the fade-out stays below
    // the starting value at any user volume. A fixed 0.001 inverts the ramp
    // (tone swells) when guidanceVolume drops below 0.001 at low user volumes.
    gainNode.gain.exponentialRampToValueAtTime(0.001 * guidanceVolume, startTime + POINTER_GUIDANCE_BEEP_DURATION);

    // `createStereoPanner` is unavailable on Safari < 14.5. Degrade
    // gracefully: still emit the directional beep (high/low pitch already
    // conveys vertical direction); horizontal direction is lost on
    // unsupported platforms, which is preferable to a runtime throw.
    const stereoPanner = typeof this.audioContext.createStereoPanner === 'function'
      ? this.audioContext.createStereoPanner()
      : null;
    if (stereoPanner) {
      stereoPanner.pan.value = MathUtil.clamp(pan, -1, 1);
    }

    oscillator.connect(gainNode);
    if (stereoPanner) {
      gainNode.connect(stereoPanner);
      stereoPanner.connect(this.compressor);
    } else {
      gainNode.connect(this.compressor);
    }

    oscillator.start(startTime);
    oscillator.stop(startTime + POINTER_GUIDANCE_BEEP_DURATION);

    // Schedule cleanup after 2× the beep duration to let the
    // exponentialRampToValueAtTime tail finish before disconnecting the
    // nodes — disconnecting mid-ramp would clip the fade-out.
    const nodes: AudioNode[] = stereoPanner
      ? [oscillator, gainNode, stereoPanner]
      : [oscillator, gainNode];
    const audioId = setTimeout(() => {
      nodes.forEach(node => node.disconnect());
      this.activeAudioIds.delete(audioId);
    }, POINTER_GUIDANCE_BEEP_DURATION * 1000 * 2);
    this.activeAudioIds.set(audioId, nodes);
    return true;
  }

  /**
   * Plays a short percussive click, spatialized by x-position. Used for
   * zero-delta points in the candlestick delta layer, where "exactly on the
   * reference line" needs a sound clearly distinct from both the pitched
   * data tones and the low "null value" tone.
   *
   * The click is a ~40 ms band-passed noise burst with a quadratic decay —
   * a tick rather than a tone, so it cannot be confused with a pitch.
   *
   * @param panning - Position information for stereo placement
   * @returns AudioId for the played click
   */
  private playClickTone(panning: Panning): AudioId {
    // Silent at volume 0 (an exponential ramp target of 0 would throw a
    // RangeError anyway); return a harmless self-clearing id so the caller
    // still gets an AudioId to track.
    if (this.volume <= 0) {
      const audioId = setTimeout(() => this.activeAudioIds.delete(audioId), 0);
      this.activeAudioIds.set(audioId, []);
      return audioId;
    }

    const ctx = this.audioContext;
    const now = ctx.currentTime;
    const duration = 0.04;

    const frameCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, frameCount, ctx.sampleRate);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < frameCount; i++) {
      channel[i] = (Math.random() * 2 - 1) * (1 - i / frameCount) ** 2;
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const bandpass = ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.value = 2500;
    bandpass.Q.value = 1;

    const gain = ctx.createGain();
    gain.gain.value = this.volume;

    const xPos = this.stereoSlotOf(panning);
    // createStereoPanner is unavailable on Safari < 14.5; degrade to mono.
    const stereoPanner = typeof ctx.createStereoPanner === 'function'
      ? ctx.createStereoPanner()
      : null;
    if (stereoPanner) {
      stereoPanner.pan.value = xPos;
    }

    source.connect(bandpass);
    bandpass.connect(gain);
    if (stereoPanner) {
      gain.connect(stereoPanner);
      stereoPanner.connect(this.compressor);
    } else {
      gain.connect(this.compressor);
    }

    source.start(now);

    const nodes: AudioNode[] = stereoPanner
      ? [source, bandpass, gain, stereoPanner]
      : [source, bandpass, gain];
    const audioId = setTimeout(() => {
      nodes.forEach(node => node.disconnect());
      this.activeAudioIds.delete(audioId);
    }, duration * 1e3 * 2);
    this.activeAudioIds.set(audioId, [source]);
    return audioId;
  }

  private playZeroTone(panning: Panning): AudioId {
    const xPos = this.stereoSlotOf(panning);
    // Y-axis not used for stereo panning
    return this.playOscillator(NULL_FREQUENCY, { x: xPos, y: 0 }, { index: DEFAULT_PALETTE_INDEX, waveType: 'triangle' });
  }

  /**
   * Plays a repeating waiting tone to indicate an ongoing async operation.
   * The tone repeats every second until stopped.
   *
   * @returns AudioId that can be passed to stop() to cancel the waiting tone
   */
  public playWaitingTone(): AudioId {
    const paletteEntry = this.audioPalette.getPaletteEntry(DEFAULT_PALETTE_INDEX);
    const audioId = setInterval(
      () => this.playOscillator(WAITING_FREQUENCY, { x: 0, y: 0 }, paletteEntry),
      1000,
    );
    // Track the interval so stopAll()/dispose() can clear it; otherwise it
    // keeps firing against a closed AudioContext after disposal.
    this.activeAudioIds.set(audioId, []);
    return audioId;
  }

  /**
   * Plays a completion tone to indicate an async operation has finished.
   * Uses a higher frequency than the waiting tone for clear distinction.
   *
   * @returns AudioId for the played tone
   */
  public playCompleteTone(): AudioId {
    const paletteEntry = this.audioPalette.getPaletteEntry(DEFAULT_PALETTE_INDEX);
    return this.playOscillator(COMPLETE_FREQUENCY, { x: 0, y: 0 }, paletteEntry);
  }

  /**
   * Plays multiple tones simultaneously for intersection points in multiline plots.
   * Each intersecting line gets a distinct timbre from the audio palette.
   */
  private playSimultaneousTones(tones: AudioState[]): void {
    // At volume 0 the exponential ramp target below collapses to 0, which the
    // Web Audio spec rejects with a RangeError. Nothing would be audible, so
    // skip playback entirely.
    if (this.volume <= 0) {
      return;
    }

    const duration = DEFAULT_DURATION;
    const ctx = this.audioContext;
    const now = ctx.currentTime;

    // Use the value from the first tone as the shared value (all intersecting lines share the same point)
    const sharedValue = Array.isArray(tones[0].freq.raw)
      ? (tones[0].freq.raw[1] ?? tones[0].freq.raw[0])
      : (tones[0].freq.raw as number);
    const sharedFrequency = MathUtil.interpolate(
      sharedValue,
      tones[0].freq.min,
      tones[0].freq.max,
      this.minFrequency,
      this.maxFrequency,
    );

    tones.forEach((tone, idx) => {
      const paletteEntry = this.audioPalette.getPaletteEntry(tone.group ?? idx);
      const waveType = paletteEntry.waveType;

      const oscillator = ctx.createOscillator();
      oscillator.type = waveType;
      oscillator.frequency.value = sharedFrequency;

      const gainNode = ctx.createGain();
      gainNode.gain.setValueAtTime(this.volume, now);
      gainNode.gain.exponentialRampToValueAtTime(0.01 * this.volume, now + duration);

      // Heard where the shared point is, as every other data tone is. Wired
      // straight to the compressor, the chord sounded in the centre wherever
      // the point was: series indexed to the same first value met at the
      // chart's left edge and were heard in the middle (#1464).
      // createStereoPanner is unavailable on Safari < 14.5; degrade to mono.
      const stereoPanner = typeof ctx.createStereoPanner === 'function'
        ? ctx.createStereoPanner()
        : null;
      oscillator.connect(gainNode);
      if (stereoPanner) {
        stereoPanner.pan.value = this.stereoSlotOf(tone.panning);
        gainNode.connect(stereoPanner);
        stereoPanner.connect(this.compressor);
      } else {
        gainNode.connect(this.compressor);
      }

      oscillator.start(now);
      oscillator.stop(now + duration);

      const nodes: AudioNode[] = stereoPanner
        ? [oscillator, gainNode, stereoPanner]
        : [oscillator, gainNode];
      const audioId = setTimeout(() => {
        nodes.forEach(node => node.disconnect());
        this.activeAudioIds.delete(audioId);
      }, duration * 1000 * 2);

      this.activeAudioIds.set(audioId, [oscillator]);
    });
  }

  /**
   * Toggles the audio mode between off, separate, and combined states.
   * Cycles through modes and notifies the user of the current state.
   * - OFF: No audio playback
   * - SEPARATE: Sequential playback for multi-point data
   * - COMBINED: Simultaneous playback for multi-point data
   */
  public toggle(): void {
    switch (this.mode) {
      case AudioMode.OFF:
        this.mode = this.isCombinedAudio
          ? AudioMode.COMBINED
          : AudioMode.SEPARATE;
        break;

      case AudioMode.SEPARATE:
        this.mode = AudioMode.OFF;
        break;

      case AudioMode.COMBINED:
        this.mode = AudioMode.SEPARATE;
        break;
    }

    if (this.mode === AudioMode.OFF) {
      // Silence what is already queued for the current point: the chord chain
      // would otherwise keep sounding tones — and queueing their echoes —
      // over the "Sound is off" announcement.
      this.cancelChordChain();
      this.cancelPendingEchoes();
      this.disconnectScatterRoom();
    }

    const mode
      = this.isCombinedAudio && this.mode === AudioMode.SEPARATE
        ? t('notification.audioModeSeparate')
        : t(AUDIO_MODE_MESSAGE_KEY[this.mode]);
    const message = t('notification.soundIs', { mode });
    this.notification.notify(message);
  }

  /**
   * Whether sound is on, in either mode.
   * @returns False only while the reader has turned sound off
   */
  public get isOn(): boolean {
    return this.mode !== AudioMode.OFF;
  }

  /**
   * Turns sound on or off without announcing it -- carrying the reader's
   * choice over to the controller built when they come back to the chart.
   * Turning it on picks the mode the current layer calls for, the way
   * {@link toggle} does, so a reader who had separate playback on a layer
   * with several points hears it combined again, as on any other move.
   * @param on - Whether sound should be on
   */
  public setOn(on: boolean): void {
    if (!on) {
      this.mode = AudioMode.OFF;
    } else if (this.mode === AudioMode.OFF) {
      this.mode = this.isCombinedAudio ? AudioMode.COMBINED : AudioMode.SEPARATE;
    }
  }

  /**
   * Stops one or more active audio tones by their IDs.
   * Disconnects oscillators and clears associated timeouts/intervals.
   *
   * @param audioId - Single AudioId or array of AudioIds to stop
   */
  public stop(audioId: AudioId | AudioId[]): void {
    const audioIds = Array.isArray(audioId) ? audioId : [audioId];
    audioIds.forEach((audioId) => {
      const activeNode = this.activeAudioIds.get(audioId);
      if (!activeNode) {
        clearInterval(audioId);
        return;
      }
      const activeNodes = Array.isArray(activeNode) ? activeNode : [activeNode];
      activeNodes.forEach((node) => {
        this.stopAudioNode(node);
      });

      clearTimeout(audioId);
      this.activeAudioIds.delete(audioId);
    });
  }

  private stopAudioNode(node: AudioNode): void {
    node.disconnect();
    if ('stop' in node) {
      try {
        // `stop` is defined on AudioScheduledSourceNode — the common parent
        // of OscillatorNode, AudioBufferSourceNode, and ConstantSourceNode —
        // so this is the right granularity if a future palette entry adds a
        // sample-based source.
        (node as AudioScheduledSourceNode).stop();
      } catch {
        // Node may have already been stopped; safe to ignore.
      }
    }
  }

  private stopAll(): void {
    this.cancelPendingEchoes();
    this.cancelChordChain();
    this.disconnectScatterRoom();
    this.activeAudioIds.forEach((node, audioId) => {
      clearTimeout(audioId);
      const nodes = Array.isArray(node) ? node : [node];
      nodes.forEach((node) => {
        this.stopAudioNode(node);
      });
    });
    this.activeAudioIds.clear();
  }

  private normalizeVolume(volume: number): number {
    return (volume / 100) * (volume / 100);
  }

  /**
   * Clamps the configured maximum echo count to a non-negative integer.
   * 0 disables echoes entirely.
   */
  private normalizeEchoCount(value: number): number {
    return clampEchoCount(value);
  }

  /**
   * Normalizes the echo-volume setting (0-100 percent) to a 0-1 multiplier
   * that's applied to the main tone volume for the Nth echo.
   */
  private normalizeEchoVolume(value: number): number {
    if (!Number.isFinite(value)) {
      return 0.5;
    }
    return MathUtil.clamp(value / 100, 0, 1);
  }

  /**
   * Clamps the echo-duration setting to a sensible delay (in seconds) between
   * consecutive echoes. Floors well above zero so echoes are distinguishable.
   */
  private normalizeEchoDuration(value: number): number {
    return clampEchoDuration(value);
  }

  /**
   * Lazily builds a stereo impulse response (random noise × exponential decay).
   * Reference: https://github.com/ellvix/reverb-testing/blob/master/main.js
   */
  private getReverbIR(): AudioBuffer {
    if (this.reverbIR) {
      return this.reverbIR;
    }
    const rate = this.audioContext.sampleRate;
    const length = Math.max(1, Math.floor(rate * REVERB_IR_DURATION));
    const impulse = this.audioContext.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const channel = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        channel[i] = (Math.random() * 2 - 1) * (1 - i / length) ** REVERB_IR_DECAY;
      }
    }
    this.reverbIR = impulse;
    return impulse;
  }
}
