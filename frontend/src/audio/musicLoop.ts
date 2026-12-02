/**
 * Original 24 s haunted Music loop (Requirement 19.2 to 19.6): a low drone, wind,
 * sparse music-box notes and a faint bell. Everything is generated from maths, with no
 * audio file. Every layer is rendered on a ring buffer, so the loop wraps without a click.
 *
 * The small helpers (lcg, normalise and limit) are copies of the ones in focusAudio.ts,
 * which stays unchanged (19.7).
 */
import { MUSIC_LOOP_SEC, MUSIC_SEED } from "../domain/music";

/** Same RMS as the focus beds (19.5). */
export const MUSIC_TARGET_RMS = 0.18;
/** Same soft limiter ceiling as the focus beds: no sample reaches this magnitude. */
export const MUSIC_PEAK_CEILING = 0.88;

/**
 * The one rate the engine generates the loop at, whatever the AudioContext rate is. The
 * browser resamples the buffer. A low rate keeps the first-click generation short.
 */
export const MUSIC_LOOP_RATE = 24000;

/** Extra filtered wind noise used for the crossfade, in seconds. */
const WIND_EXTRA_SEC = 1;
/** Wind low-pass cutoff. 1 - exp(-2 pi 154.3 / 48000) is 0.02 at 48 kHz. */
const WIND_CUTOFF_HZ = 154.3;
const WIND_REFERENCE_RATE = 48000;

function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function normalizeLoop(data: Float32Array): Float32Array {
  let sum = 0;
  for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
  const rms = Math.sqrt(sum / Math.max(1, data.length));
  const scale = rms > 0 ? MUSIC_TARGET_RMS / rms : 0;
  for (let i = 0; i < data.length; i++) {
    data[i] = MUSIC_PEAK_CEILING * Math.tanh((data[i] * scale) / MUSIC_PEAK_CEILING);
  }
  return data;
}

export interface MusicNote {
  /** Start time in seconds from the loop start. */
  readonly startSec: number;
  readonly freq: number;
  readonly amp: number;
  readonly attackSec: number;
  /** Decay time constant in seconds. */
  readonly decaySec: number;
  /** Relative frequency and level of each partial. */
  readonly partials: readonly (readonly [number, number])[];
}

/** A minor pentatonic set (A, C, D, E, G in two octaves). */
const BOX_FREQS = [440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5];
const BOX_PARTIALS: readonly (readonly [number, number])[] = [
  [1, 1],
  [2, 0.3],
  [3, 0.1],
];
const BELL_PARTIALS: readonly (readonly [number, number])[] = [
  [1, 1],
  [2.76, 0.6],
  [5.4, 0.35],
  [8.93, 0.2],
];
const BOX_ATTACK_SEC = 0.03;
const BELL_ATTACK_SEC = 0.04;
const BELL_TAIL_SEC = 8;
const NOTE_FLOOR = 0.001;

/** The fixed, seeded note schedule: sparse music-box notes plus two faint bells. */
export function musicSchedule(): { box: MusicNote[]; bells: MusicNote[] } {
  const rand = lcg(MUSIC_SEED);
  const box: MusicNote[] = [];
  let t = 0.5;
  while (t < MUSIC_LOOP_SEC - 1) {
    const freq = BOX_FREQS[Math.floor(rand() * BOX_FREQS.length)];
    box.push({
      startSec: t,
      freq,
      amp: 0.22,
      attackSec: BOX_ATTACK_SEC,
      decaySec: 0.7,
      partials: BOX_PARTIALS,
    });
    // Sparse: 1.5 to 3.5 s between notes, with the odd longer rest.
    t += 1.5 + rand() * 2 + (rand() > 0.8 ? 2 : 0);
  }
  const bells: MusicNote[] = [9, 20].map((startSec) => ({
    startSec: startSec + rand() * 0.5,
    freq: 196,
    amp: 0.07,
    attackSec: BELL_ATTACK_SEC,
    decaySec: 1.6,
    partials: BELL_PARTIALS,
  }));
  return { box, bells };
}

/** Adds one note to the ring buffer `out`. Tails past the end wrap to index 0. */
function addNote(
  out: Float32Array,
  rate: number,
  note: MusicNote,
  tailCapSec: number,
  env: Float64Array,
): void {
  const n = out.length;
  const start = Math.floor(note.startSec * rate) % n;
  const attack = Math.max(1, Math.round(note.attackSec * rate));
  const decayEnd = note.decaySec * Math.log(note.amp / NOTE_FLOOR);
  const total = Math.min(Math.ceil((note.attackSec + Math.min(decayEnd, tailCapSec)) * rate), n);

  // Envelope once per note: a raised-cosine attack, then an exponential decay from full
  // level, updated with one multiplication per sample.
  const attackEnd = Math.min(attack, total);
  for (let k = 0; k < attackEnd; k++) {
    env[k] = 0.5 * (1 - Math.cos((Math.PI * k) / attack));
  }
  if (total > attack) {
    const step = Math.exp(-1 / (rate * note.decaySec));
    let e = Math.exp(-(attack / rate - note.attackSec) / note.decaySec);
    for (let k = attack; k < total; k++) {
      env[k] = e;
      e *= step;
    }
  }

  // One pass per partial. sin(w k) comes from next = 2 cos(w) current - previous.
  for (let p = 0; p < note.partials.length; p++) {
    const ratio = note.partials[p][0];
    const gain = note.amp * note.partials[p][1];
    const w = (2 * Math.PI * note.freq * ratio) / rate;
    const c = 2 * Math.cos(w);
    let prev = -Math.sin(w);
    let cur = 0;
    let idx = start;
    for (let k = 0; k < total; k++) {
      out[idx] += gain * env[k] * cur;
      const next = c * cur - prev;
      prev = cur;
      cur = next;
      if (++idx === n) idx = 0;
    }
  }
}

/** Wind layer: exactly 24 s, built from 25 s of filtered noise with an end-to-start crossfade. */
export function generateWindLayer(sampleRate: number): Float32Array {
  const n = Math.floor(sampleRate * MUSIC_LOOP_SEC);
  const m = Math.floor(sampleRate * WIND_EXTRA_SEC);
  // The same cutoff at every rate (0.02 at 48 kHz). The level follows the rate so the
  // loudness stays close to the 48 kHz sound.
  const smoothing = 1 - Math.exp((-2 * Math.PI * WIND_CUTOFF_HZ) / sampleRate);
  const level = 4 * Math.sqrt(sampleRate / WIND_REFERENCE_RATE);
  const x = new Float32Array(n + m);
  // The lcg(MUSIC_SEED ^ "wind") sequence, inlined for speed.
  let s = (MUSIC_SEED ^ 0x77696e64) >>> 0;
  let last = 0;
  for (let i = 0; i < x.length; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    last += smoothing * ((s / 0x100000000) * 2 - 1 - last);
    x[i] = last;
  }
  const y = new Float32Array(n);
  const fadeStep = m > 0 ? Math.PI / 2 / m : 0;
  for (let i = 0; i < m; i++) {
    const a = fadeStep * i;
    y[i] = x[i] * Math.sin(a) + x[n + i] * Math.cos(a);
  }
  for (let i = m; i < n; i++) y[i] = x[i];
  // Slow swell with a whole number of cycles per loop.
  const swellStep = (2 * Math.PI * 2) / n;
  for (let i = 0; i < n; i++) {
    y[i] *= level * (0.6 + 0.4 * Math.sin(swellStep * i));
  }
  return y;
}

/** Drone layer: partials with a whole number of cycles per loop and a slow detune LFO. */
function generateDroneLayer(sampleRate: number): Float32Array {
  const n = Math.floor(sampleRate * MUSIC_LOOP_SEC);
  const out = new Float32Array(n);
  const lfoStep = (2 * Math.PI * 3) / n; // 3 cycles per loop
  const step1 = (2 * Math.PI * 55 * MUSIC_LOOP_SEC) / n;
  const step2 = (2 * Math.PI * 82.5 * MUSIC_LOOP_SEC) / n;
  const step3 = (2 * Math.PI * 110 * MUSIC_LOOP_SEC) / n;
  for (let i = 0; i < n; i++) {
    const lfo = 0.4 * Math.sin(lfoStep * i);
    out[i] =
      0.3 * Math.sin(step1 * i + lfo) +
      0.2 * Math.sin(step2 * i + lfo) +
      0.12 * Math.sin(step3 * i + lfo);
  }
  return out;
}

/** Exactly `24 * sampleRate` mono samples. The same output on every call. */
export function generateMusicLoop(sampleRate: number): Float32Array {
  const n = Math.floor(sampleRate * MUSIC_LOOP_SEC);
  const out = generateDroneLayer(sampleRate);
  const wind = generateWindLayer(sampleRate);
  for (let i = 0; i < n; i++) out[i] += wind[i];
  const { box, bells } = musicSchedule();
  const env = new Float64Array(n);
  for (let i = 0; i < box.length; i++) addNote(out, sampleRate, box[i], Infinity, env);
  for (let i = 0; i < bells.length; i++) addNote(out, sampleRate, bells[i], BELL_TAIL_SEC, env);
  return normalizeLoop(out);
}
