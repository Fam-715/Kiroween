/**
 * Pure rules for the background Music (Requirement 19.28). No I/O: no audio, no clock, no
 * storage. The Music engine and the provider call these functions.
 */

/** Fixed Music gain (19.16). */
export const MUSIC_GAIN = 0.2;
/** Fade-in length when the target rises from 0 (19.16), in seconds. */
export const MUSIC_FADE_IN_SEC = 2;
/** The gain must be exactly 0 within this time after a hold starts (19.17), in seconds. */
export const MUSIC_SILENCE_MAX_SEC = 0.05;
/** Loop length (19.2, 19.6), in seconds. */
export const MUSIC_LOOP_SEC = 24;
/** The Music loop's own seed (19.5). It is not used by the focus loops. */
export const MUSIC_SEED = 0x4d555349;
/** Shortest allowed attack of any Music note (19.4), in seconds. */
export const MUSIC_ATTACK_MIN_SEC = 0.02;
/** Wall-clock wait before getUserMedia when the Music was audible (19.29), in ms. */
export const MUSIC_MIC_WAIT_MS = 60;

export interface MusicState {
  readonly on: boolean;
  readonly holds: ReadonlySet<string>;
}

export type MusicAction =
  | { type: "setOn"; on: boolean }
  | { type: "addHold"; id: string }
  | { type: "releaseHold"; id: string };

export const initialMusicState: MusicState = { on: false, holds: new Set<string>() };

/** Never mutates `s`. An unknown release, a repeated release or a repeated hold is a no-op. */
export function musicReduce(s: MusicState, a: MusicAction): MusicState {
  switch (a.type) {
    case "setOn":
      return s.on === a.on ? s : { on: a.on, holds: s.holds };
    case "addHold": {
      if (s.holds.has(a.id)) return s;
      const holds = new Set(s.holds);
      holds.add(a.id);
      return { on: s.on, holds };
    }
    case "releaseHold": {
      if (!s.holds.has(a.id)) return s;
      const holds = new Set(s.holds);
      holds.delete(a.id);
      return { on: s.on, holds };
    }
  }
}

export function isHeld(s: MusicState): boolean {
  return s.holds.size > 0;
}

/** 0 when Music is off or any hold is active, else MUSIC_GAIN (19.16 to 19.19). */
export function targetGain(s: MusicState): number {
  return s.on && !isHeld(s) ? MUSIC_GAIN : 0;
}

/**
 * Milliseconds REC must wait (wall clock) before it calls getUserMedia (19.29, 19.30).
 * `audibleNow`: the Music was audible just before this hold was taken, so the full
 * ramp is still to come. Otherwise only the time left until `silentDeadlineMs` counts.
 * The result is in [0, 60] and never increases as `nowMs` increases.
 */
export function micWaitMs(
  audibleNow: boolean,
  silentDeadlineMs: number | null,
  nowMs: number,
): number {
  if (audibleNow) return MUSIC_MIC_WAIT_MS;
  if (silentDeadlineMs === null || !Number.isFinite(silentDeadlineMs) || !Number.isFinite(nowMs)) {
    return 0;
  }
  return Math.min(MUSIC_MIC_WAIT_MS, Math.max(0, silentDeadlineMs - nowMs));
}

export type GainPlan =
  | { kind: "none" }
  | { kind: "fadeIn"; from: number; to: number; endAt: number }
  | { kind: "silence"; from: number; to: number; endAt: number };

/** What to do with the gain when the target changes from `prevTarget` to `nextTarget`. */
export function gainPlan(
  prevTarget: number,
  nextTarget: number,
  now: number,
  currentValue: number,
): GainPlan {
  if (prevTarget === nextTarget) return { kind: "none" };
  if (nextTarget === 0) {
    return { kind: "silence", from: currentValue, to: 0, endAt: now + MUSIC_SILENCE_MAX_SEC };
  }
  if (prevTarget === 0) {
    return { kind: "fadeIn", from: currentValue, to: MUSIC_GAIN, endAt: now + MUSIC_FADE_IN_SEC };
  }
  return { kind: "none" };
}
