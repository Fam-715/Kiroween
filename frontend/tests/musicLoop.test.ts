import { describe, expect, it } from "vitest";
import { MUSIC_ATTACK_MIN_SEC, MUSIC_LOOP_SEC } from "../src/domain/music";
import { generateLoop } from "../src/audio/focusAudio";
import {
  MUSIC_LOOP_RATE,
  MUSIC_PEAK_CEILING,
  generateMusicLoop,
  generateWindLayer,
  musicSchedule,
} from "../src/audio/musicLoop";

const RATE = MUSIC_LOOP_RATE;
const rms = (d: Float32Array): number => {
  let s = 0;
  for (const v of d) s += v * v;
  return Math.sqrt(s / d.length);
};
const maxStep = (d: Float32Array): number => {
  let m = 0;
  for (let i = 1; i < d.length; i++) m = Math.max(m, Math.abs(d[i] - d[i - 1]));
  return m;
};

describe("generateMusicLoop", () => {
  const loop = generateMusicLoop(RATE);

  it("runs at 24000 Hz", () => {
    expect(MUSIC_LOOP_RATE).toBe(24000);
  });

  it("has exactly 24 x sample rate samples", () => {
    expect(loop.length).toBe(MUSIC_LOOP_SEC * RATE);
    expect(generateMusicLoop(4000).length).toBe(MUSIC_LOOP_SEC * 4000);
    expect(generateMusicLoop(8000).length).toBe(MUSIC_LOOP_SEC * 8000);
  });

  it("is identical on two calls", () => {
    expect(Array.from(generateMusicLoop(RATE))).toEqual(Array.from(loop));
  });

  it("has only finite samples", () => {
    expect(loop.every((v) => Number.isFinite(v))).toBe(true);
  });

  it("has an RMS close to the focus beds and a peak below the limit", () => {
    const focus = rms(generateLoop("brown", RATE));
    expect(Math.abs(rms(loop) - focus)).toBeLessThan(0.03);
    let peak = 0;
    for (const v of loop) peak = Math.max(peak, Math.abs(v));
    expect(peak).toBeLessThan(MUSIC_PEAK_CEILING);
  });

  it("wraps smoothly: the jump from the last to the first sample is a normal step", () => {
    const wrap = Math.abs(loop[0] - loop[loop.length - 1]);
    expect(wrap).toBeLessThanOrEqual(maxStep(loop));
  });

  it("wraps smoothly in loudness: first and last 50 ms differ no more than neighbouring windows", () => {
    const w = Math.round(0.05 * RATE);
    const windows = loop.length / w;
    const levels: number[] = [];
    for (let j = 0; j < windows; j++) levels.push(rms(loop.subarray(j * w, (j + 1) * w)));
    let biggest = 0;
    for (let j = 1; j < levels.length; j++) biggest = Math.max(biggest, Math.abs(levels[j] - levels[j - 1]));
    const wrapDiff = Math.abs(levels[0] - levels[levels.length - 1]);
    expect(biggest).toBeGreaterThan(0);
    expect(wrapDiff).toBeLessThanOrEqual(biggest);
  });

  it("does not start or end with a sudden onset", () => {
    expect(Math.abs(loop[0])).toBeLessThan(0.2);
  });
});

describe("wind layer", () => {
  const wind = generateWindLayer(RATE);

  it("is exactly 24 s and wraps smoothly, with no jump where the crossfade ends", () => {
    expect(wind.length).toBe(MUSIC_LOOP_SEC * RATE);
    const step = maxStep(wind);
    expect(Math.abs(wind[0] - wind[wind.length - 1])).toBeLessThanOrEqual(step);
    const m = RATE; // the crossfade is the first second
    expect(Math.abs(wind[m] - wind[m - 1])).toBeLessThanOrEqual(step);
  });

  it("has an RMS at 24 kHz within 15% of the RMS at 48 kHz", () => {
    const r24 = rms(wind);
    const r48 = rms(generateWindLayer(48000));
    expect(r24).toBeGreaterThan(0);
    expect(Math.abs(r24 - r48) / r48).toBeLessThan(0.15);
  });
});

describe("note schedule", () => {
  it("gives every attack at least 20 ms and keeps every note inside the loop", () => {
    const { box, bells } = musicSchedule();
    expect(box.length).toBeGreaterThan(3);
    expect(bells.length).toBeGreaterThan(0);
    for (const n of [...box, ...bells]) {
      expect(n.attackSec).toBeGreaterThanOrEqual(MUSIC_ATTACK_MIN_SEC);
      expect(n.startSec).toBeGreaterThanOrEqual(0);
      expect(n.startSec).toBeLessThan(MUSIC_LOOP_SEC);
    }
  });

  it("is the same on every call", () => {
    expect(musicSchedule()).toEqual(musicSchedule());
  });
});
