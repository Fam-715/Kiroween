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

/** Lamp post, Lamp light and Lightning bolts (17.28 to 17.44). */
export const NIGHT_SKY_CYCLE_SEC = 40;
export const LAMP_DIM_START_SEC = 18;
export const LAMP_DIM_END_SEC = 20;
export const LAMP_DIM_COUNT = 6;
export const LAMP_MIN_BRIGHTNESS = 0.25;
export const LAMP_HALO_MAX_PX = 80;
export const LAMP_DIP_SEC = (LAMP_DIM_END_SEC - LAMP_DIM_START_SEC) / LAMP_DIM_COUNT;
/** Edge tolerance for flashCount (17.43). */
export const FLASH_EPS = 1e-12;
export const TREE_VIEWBOX_HEIGHT = 520;
export const LAMP_HALO_MAX_VB = 16;

/** Lightning bolts (17.37 to 17.40): one flash per strike, no second rise. */
export const LIGHTNING_LEFT_STRIKE_SEC = 12;
export const LIGHTNING_RIGHT_STRIKE_SEC = 28;
export const LIGHTNING_RISE_SEC = 0.1;
export const LIGHTNING_FADE_SEC = 0.5;
export const LIGHTNING_PEAK_OPACITY = 0.6;

export type LightningSide = "left" | "right";

export interface FlashInterval {
  start: number;
  end: number;
  kind: "lamp" | "lightning";
}

function strikeSec(side: LightningSide): number {
  return side === "left" ? LIGHTNING_LEFT_STRIKE_SEC : LIGHTNING_RIGHT_STRIKE_SEC;
}

/** Bolt opacity at time tSec of the 40 s cycle: 0 when not drawn, else 0 to 0.6. */
export function lightningOpacity(
  side: LightningSide,
  tSec: number,
  viewportWidth: number,
  viewportHeight: number,
  reducedMotion: boolean,
): number {
  if (!swingEnabled(viewportWidth, viewportHeight) || reducedMotion || !Number.isFinite(tSec)) return 0;
  const t = ((tSec % NIGHT_SKY_CYCLE_SEC) + NIGHT_SKY_CYCLE_SEC) % NIGHT_SKY_CYCLE_SEC;
  const d = t - strikeSec(side);
  if (d < 0 || d >= LIGHTNING_RISE_SEC + LIGHTNING_FADE_SEC) return 0;
  const o =
    d < LIGHTNING_RISE_SEC
      ? (d / LIGHTNING_RISE_SEC) * LIGHTNING_PEAK_OPACITY
      : (1 - (d - LIGHTNING_RISE_SEC) / LIGHTNING_FADE_SEC) * LIGHTNING_PEAK_OPACITY;
  return Math.min(LIGHTNING_PEAK_OPACITY, Math.max(0, o));
}

export interface OpacityKeyframe {
  /** Percentage of the 40 s cycle, 0 to 100. */
  offsetPct: number;
  opacity: number;
}

/** Lamp light brightness at time tSec of the 40 s cycle: 0 when not drawn, else 0.25 to 1. */
export function lampBrightness(
  tSec: number,
  viewportWidth: number,
  viewportHeight: number,
  reducedMotion: boolean,
): number {
  if (!swingEnabled(viewportWidth, viewportHeight)) return 0;
  if (reducedMotion || !Number.isFinite(tSec)) return 1;
  const t = ((tSec % NIGHT_SKY_CYCLE_SEC) + NIGHT_SKY_CYCLE_SEC) % NIGHT_SKY_CYCLE_SEC;
  if (t < LAMP_DIM_START_SEC || t >= LAMP_DIM_END_SEC) return 1;
  const pos = (t - LAMP_DIM_START_SEC) / LAMP_DIP_SEC;
  const u = pos - Math.floor(pos);
  const b = LAMP_MIN_BRIGHTNESS + (1 - LAMP_MIN_BRIGHTNESS) * Math.abs(2 * u - 1);
  return Math.min(1, Math.max(LAMP_MIN_BRIGHTNESS, b));
}

/** Halo diameter in viewBox units, so it never exceeds LAMP_HALO_MAX_PX on screen (17.30). */
export function lampHaloDiameter(viewportHeight: number): number {
  const box = treeBoxHeight(viewportHeight);
  if (!(box > 0)) return 0;
  return Math.min(LAMP_HALO_MAX_VB, LAMP_HALO_MAX_PX / (box / TREE_VIEWBOX_HEIGHT));
}

/** Lamp flashes (one per dip). Empty when the lamp is not drawn or motion is reduced. */
export function flashIntervals(
  viewportWidth: number,
  viewportHeight: number,
  reducedMotion: boolean,
): readonly FlashInterval[] {
  if (!swingEnabled(viewportWidth, viewportHeight) || reducedMotion) return [];
  const out: FlashInterval[] = [];
  for (let k = 0; k < LAMP_DIM_COUNT; k++) {
    const start = LAMP_DIM_START_SEC + k * LAMP_DIP_SEC;
    out.push({ start, end: start + LAMP_DIP_SEC, kind: "lamp" });
  }
  for (const side of ["left", "right"] as const) {
    const start = strikeSec(side);
    out.push({ start, end: start + LIGHTNING_RISE_SEC + LIGHTNING_FADE_SEC, kind: "lightning" });
  }
  return out;
}

export function flashStarts(
  viewportWidth: number,
  viewportHeight: number,
  reducedMotion: boolean,
): readonly number[] {
  return flashIntervals(viewportWidth, viewportHeight, reducedMotion).map((f) => f.start);
}

/** Flashes whose start lies in the half-open window [t, t + 1) modulo the 40 s cycle (17.41). */
export function flashCount(
  viewportWidth: number,
  viewportHeight: number,
  reducedMotion: boolean,
  windowStartSec: number,
): number {
  let n = 0;
  for (const s of flashStarts(viewportWidth, viewportHeight, reducedMotion)) {
    let d = (((s - windowStartSec) % NIGHT_SKY_CYCLE_SEC) + NIGHT_SKY_CYCLE_SEC) % NIGHT_SKY_CYCLE_SEC;
    if (d >= NIGHT_SKY_CYCLE_SEC - FLASH_EPS) d = 0;
    if (d < 1 - FLASH_EPS) n++;
  }
  return n;
}

const pct = (sec: number): number => Number(((sec / NIGHT_SKY_CYCLE_SEC) * 100).toFixed(4));

/** Keyframes for the shared 40 s cycle, built from the constants above (17.36). Lamp and both bolts. */
export function nightSkyKeyframes(): {
  lamp: OpacityKeyframe[];
  leftBolt: OpacityKeyframe[];
  rightBolt: OpacityKeyframe[];
} {
  const lamp: OpacityKeyframe[] = [{ offsetPct: 0, opacity: 1 }];
  for (let k = 0; k < LAMP_DIM_COUNT; k++) {
    const s = LAMP_DIM_START_SEC + k * LAMP_DIP_SEC;
    lamp.push({ offsetPct: pct(s), opacity: 1 });
    lamp.push({ offsetPct: pct(s + LAMP_DIP_SEC / 2), opacity: LAMP_MIN_BRIGHTNESS });
  }
  lamp.push({ offsetPct: pct(LAMP_DIM_END_SEC), opacity: 1 });
  lamp.push({ offsetPct: 100, opacity: 1 });
  const bolt = (strike: number): OpacityKeyframe[] => [
    { offsetPct: 0, opacity: 0 },
    { offsetPct: pct(strike), opacity: 0 },
    { offsetPct: pct(strike + LIGHTNING_RISE_SEC), opacity: LIGHTNING_PEAK_OPACITY },
    { offsetPct: pct(strike + LIGHTNING_RISE_SEC + LIGHTNING_FADE_SEC), opacity: 0 },
    { offsetPct: 100, opacity: 0 },
  ];
  return {
    lamp,
    leftBolt: bolt(LIGHTNING_LEFT_STRIKE_SEC),
    rightBolt: bolt(LIGHTNING_RIGHT_STRIKE_SEC),
  };
}

/** The keyframes as a CSS @keyframes rule. */
export function keyframesToCss(name: string, frames: readonly OpacityKeyframe[]): string {
  return `@keyframes ${name} { ${frames.map((f) => `${f.offsetPct}% { opacity: ${f.opacity}; }`).join(" ")} }`;
}
