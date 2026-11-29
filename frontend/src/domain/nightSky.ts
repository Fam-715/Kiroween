/**
 * Pure rules for the haunted night sky backdrop (Requirement 17). No I/O, no React.
 * The NightSky component only renders what these functions return.
 */

/** Viewport width (px) at which the desktop bat count starts (17.9, 17.10). */
export const DESKTOP_MIN_WIDTH = 640;
export const DESKTOP_BAT_RANGE = { min: 4, max: 6 } as const;
export const MOBILE_BAT_RANGE = { min: 2, max: 3 } as const;

/** Bat bounds (17.12, 17.13). */
export const BAT_SPEED_MIN_SEC = 14;
export const BAT_SPEED_MAX_SEC = 40;
export const BAT_SIZE_MIN = 0.6;
export const BAT_SIZE_MAX = 1.4;
export const BAT_DELAY_MIN_SEC = 0;
export const BAT_DELAY_MAX_SEC = 20;
/** Number of distinct flight paths the component defines. Must stay at 6 or more. */
export const BAT_PATH_COUNT = 8;

/** Animation settings (17.6, 17.7). Halo period never below 4 s, flicker never above 8 Hz. */
export const HALO_PERIOD_SEC = 6;
export const MIN_HALO_PERIOD_SEC = 4;
export const LIGHT_FLICKER_HZ = 3;
export const MAX_LIGHT_FLICKER_HZ = 8;
/** Seconds for one fog drift cycle (slow, 17.8). */
export const FOG_DRIFT_SEC = 90;
/** Multiplier applied to bat speed; 1 means bats fly at their own speed. */
export const BAT_FLIGHT_ON = 1;
/** Seconds for one wing flap cycle. */
export const WING_FLAP_SEC = 0.4;

export interface Bat {
  id: number;
  pathIndex: number;
  speedSec: number;
  size: number;
  delaySec: number;
}

export interface MotionSettings {
  haloPeriodSec: number;
  lightFlickerHz: number;
  fogDrift: number;
  batFlight: number;
  wingFlap: number;
}

export function batCountRange(viewportWidth: number): { min: number; max: number } {
  return viewportWidth >= DESKTOP_MIN_WIDTH ? DESKTOP_BAT_RANGE : MOBILE_BAT_RANGE;
}

/** mulberry32: small deterministic PRNG returning floats in [0, 1). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function between(rand: () => number, min: number, max: number): number {
  return min + rand() * (max - min);
}

/** Bats for a viewport width. Deterministic for a given width class and seed. */
export function batsFor(viewportWidth: number, seed: number): Bat[] {
  const rand = mulberry32(Number.isFinite(seed) ? Math.trunc(seed) : 0);
  const { min, max } = batCountRange(viewportWidth);
  const count = min + Math.min(max - min, Math.floor(rand() * (max - min + 1)));

  // Distinct paths per bat (partial Fisher-Yates), so no two bats share path, speed and size.
  const paths = Array.from({ length: BAT_PATH_COUNT }, (_, i) => i);
  const bats: Bat[] = [];
  for (let id = 0; id < count; id++) {
    const j = id + Math.min(BAT_PATH_COUNT - id - 1, Math.floor(rand() * (BAT_PATH_COUNT - id)));
    [paths[id], paths[j]] = [paths[j], paths[id]];
    bats.push({
      id,
      pathIndex: paths[id],
      speedSec: between(rand, BAT_SPEED_MIN_SEC, BAT_SPEED_MAX_SEC),
      size: between(rand, BAT_SIZE_MIN, BAT_SIZE_MAX),
      delaySec: between(rand, BAT_DELAY_MIN_SEC, BAT_DELAY_MAX_SEC),
    });
  }
  return bats;
}

/** Animation settings. Every value is 0 under reduced motion (17.17). */
export function nightSkyMotion(reducedMotion: boolean): MotionSettings {
  if (reducedMotion) {
    return { haloPeriodSec: 0, lightFlickerHz: 0, fogDrift: 0, batFlight: 0, wingFlap: 0 };
  }
  return {
    haloPeriodSec: Math.max(HALO_PERIOD_SEC, MIN_HALO_PERIOD_SEC),
    lightFlickerHz: Math.min(LIGHT_FLICKER_HZ, MAX_LIGHT_FLICKER_HZ),
    fogDrift: FOG_DRIFT_SEC,
    batFlight: BAT_FLIGHT_ON,
    wingFlap: WING_FLAP_SEC,
  };
}
