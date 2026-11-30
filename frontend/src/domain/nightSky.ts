/**
 * Pure rules for the haunted night sky backdrop (Requirement 17). No I/O, no React.
 * The NightSky component only renders what these functions return.
 */

/** Viewport width (px) from which the desktop layout starts. */
export const DESKTOP_MIN_WIDTH = 640;

/** Animation settings (17.6, 17.7). Halo period never below 4 s, flicker never above 8 Hz. */
export const HALO_PERIOD_SEC = 6;
export const MIN_HALO_PERIOD_SEC = 4;
export const LIGHT_FLICKER_HZ = 3;
export const MAX_LIGHT_FLICKER_HZ = 8;
/** Seconds for one fog drift cycle (slow, 17.8). */
export const FOG_DRIFT_SEC = 90;

/** Swing (17.23). One full back-and-forth takes SWING_PERIOD_SEC. */
export const SWING_PERIOD_SEC = 4;
export const SWING_ANGLE_DEG = 8;

/** Swing ghost (17.24): a 10 s cycle, opacity only. */
export const SWING_GHOST_CYCLE_SEC = 10;
export const SWING_GHOST_FADE_IN_SEC = 1;
export const SWING_GHOST_HOLD_SEC = 2;
export const SWING_GHOST_FADE_OUT_SEC = 1;
export const SWING_GHOST_MAX_OPACITY = 0.45;
/** Cycle fractions: fade in starts at 10%, hold from 20%, fade out from 40%, gone at 50%. */
const GHOST_START_SEC = SWING_GHOST_CYCLE_SEC * 0.1;

/** Viewport rules (17.22, 17.27). */
export const SWING_MIN_WIDTH = 1280;
export const SWING_GHOST_MIN_WIDTH = 1280;
export const TREE_OUTLINE_MIN_WIDTH = 1280;
export const SMALL_TREE_MAX_WIDTH = 640;
export const HEADER_HEIGHT_PX = 73;
export const SWING_BOTTOM_CLEARANCE_PX = 140;
export const TREE_OUTLINE_MAX_OPACITY = 0.5;

export type TreeVariant = "none" | "small-left" | "plain" | "outlined";

export interface MotionSettings {
  haloPeriodSec: number;
  lightFlickerHz: number;
  fogDrift: number;
  swingPeriodSec: number;
  swingAngleDeg: number;
}

/** Height of the Tree box; 0 or less means there is no box. */
export function treeBoxHeight(viewportHeight: number): number {
  return viewportHeight - HEADER_HEIGHT_PX - SWING_BOTTOM_CLEARANCE_PX;
}

/** CSS animation-duration for the swing. With `alternate`, one pass is half a period. */
export function swingCssDurationSec(): number {
  return SWING_PERIOD_SEC / 2;
}

export function swingEnabled(viewportWidth: number, viewportHeight: number): boolean {
  return viewportWidth >= SWING_MIN_WIDTH && treeBoxHeight(viewportHeight) > 0;
}

export function swingGhostEnabled(
  viewportWidth: number,
  viewportHeight: number,
  reducedMotion: boolean,
): boolean {
  return (
    viewportWidth >= SWING_GHOST_MIN_WIDTH && swingEnabled(viewportWidth, viewportHeight) && !reducedMotion
  );
}

/** Ghost opacity at time tSec of the 10 s cycle. Always within 0 to SWING_GHOST_MAX_OPACITY. */
export function swingGhostOpacity(
  tSec: number,
  viewportWidth: number,
  viewportHeight: number,
  reducedMotion: boolean,
): number {
  if (!swingGhostEnabled(viewportWidth, viewportHeight, reducedMotion) || !Number.isFinite(tSec)) return 0;
  const t = ((tSec % SWING_GHOST_CYCLE_SEC) + SWING_GHOST_CYCLE_SEC) % SWING_GHOST_CYCLE_SEC;
  const fadeInEnd = GHOST_START_SEC + SWING_GHOST_FADE_IN_SEC;
  const holdEnd = fadeInEnd + SWING_GHOST_HOLD_SEC;
  const fadeOutEnd = holdEnd + SWING_GHOST_FADE_OUT_SEC;
  let o = 0;
  if (t < GHOST_START_SEC) o = 0;
  else if (t < fadeInEnd) o = ((t - GHOST_START_SEC) / SWING_GHOST_FADE_IN_SEC) * SWING_GHOST_MAX_OPACITY;
  else if (t < holdEnd) o = SWING_GHOST_MAX_OPACITY;
  else if (t < fadeOutEnd) o = (1 - (t - holdEnd) / SWING_GHOST_FADE_OUT_SEC) * SWING_GHOST_MAX_OPACITY;
  return Math.min(SWING_GHOST_MAX_OPACITY, Math.max(0, o));
}

export function treeVariant(viewportWidth: number, viewportHeight: number): TreeVariant {
  if (viewportWidth >= TREE_OUTLINE_MIN_WIDTH) {
    return treeBoxHeight(viewportHeight) > 0 ? "outlined" : "none";
  }
  if (viewportWidth >= SMALL_TREE_MAX_WIDTH) return "plain";
  return "small-left";
}

/** Animation settings. Every value is 0 under reduced motion (17.17). */
export function nightSkyMotion(reducedMotion: boolean): MotionSettings {
  if (reducedMotion) {
    return { haloPeriodSec: 0, lightFlickerHz: 0, fogDrift: 0, swingPeriodSec: 0, swingAngleDeg: 0 };
  }
  return {
    haloPeriodSec: Math.max(HALO_PERIOD_SEC, MIN_HALO_PERIOD_SEC),
    lightFlickerHz: Math.min(LIGHT_FLICKER_HZ, MAX_LIGHT_FLICKER_HZ),
    fogDrift: FOG_DRIFT_SEC,
    swingPeriodSec: SWING_PERIOD_SEC,
    swingAngleDeg: SWING_ANGLE_DEG,
  };
}
