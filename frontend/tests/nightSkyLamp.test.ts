import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  LAMP_DIM_COUNT,
  LAMP_HALO_MAX_PX,
  LAMP_HALO_MAX_VB,
  NIGHT_SKY_CYCLE_SEC,
  TREE_VIEWBOX_HEIGHT,
  flashCount,
  flashIntervals,
  flashStarts,
  lightningOpacity,
  lampBrightness,
  lampHaloDiameter,
  nightSkyKeyframes,
  swingEnabled,
  treeBoxHeight,
} from "../src/domain/nightSky";

const widthArb = fc.integer({ min: 0, max: 8000 });
const heightArb = fc.integer({ min: 0, max: 6000 });
const timeArb = fc.double({ min: -1000, max: 1000, noNaN: true });

describe("nightSky lamp (task 22.3)", () => {
  // **Validates: Requirements 17.28, 17.31, 17.32, 17.42, 17.44**
  it("Property: the lamp follows the cycle, the window size and the motion setting", () => {
    fc.assert(
      fc.property(timeArb, widthArb, heightArb, fc.boolean(), (t, w, h, reduced) => {
        const b = lampBrightness(t, w, h, reduced);
        if (!swingEnabled(w, h)) return b === 0;
        const m = ((t % NIGHT_SKY_CYCLE_SEC) + NIGHT_SKY_CYCLE_SEC) % NIGHT_SKY_CYCLE_SEC;
        if (reduced || m < 18 || m >= 20) return b === 1;
        return b >= 0.25 && b <= 1;
      }),
    );
  });

  it("has exactly 6 dips between 18 s and 20 s", () => {
    let dips = 0;
    const step = 0.001;
    const vals: number[] = [];
    for (let t = 17.9; t <= 20.1; t += step) vals.push(lampBrightness(t, 1440, 900, false));
    for (let i = 1; i < vals.length - 1; i++) {
      if (vals[i] < vals[i - 1] && vals[i] <= vals[i + 1]) dips++;
    }
    expect(dips).toBe(LAMP_DIM_COUNT);
    expect(Math.min(...vals)).toBeGreaterThanOrEqual(0.25);
  });

  // **Validates: Requirements 17.30, 17.41, 17.43**
  it("Property: the halo stays small and the lamp flashes are safe", () => {
    fc.assert(
      fc.property(fc.integer({ min: 214, max: 20000 }), (h) => {
        const d = lampHaloDiameter(h);
        const maxScale = treeBoxHeight(h) / TREE_VIEWBOX_HEIGHT;
        return d > 0 && d <= LAMP_HALO_MAX_VB && d * maxScale <= LAMP_HALO_MAX_PX + 1e-9;
      }),
    );
    const starts = flashStarts(1440, 900, false);
    const expected = [18, 18 + 1 / 3, 18 + 2 / 3, 19, 19 + 1 / 3, 19 + 2 / 3];
    expect(starts).toHaveLength(8);
    expected.forEach((e, i) => expect(starts[i]).toBeCloseTo(e, 9));
    const windows = fc.oneof(
      fc.double({ min: -100, max: 100, noNaN: true }),
      fc.constantFrom(...starts, 39.5, 39.999, 0),
    );
    fc.assert(
      fc.property(windows, widthArb, heightArb, fc.boolean(), (t, w, h, r) => flashCount(w, h, r, t) <= 3),
    );
    expect(flashCount(1440, 900, false, 18)).toBe(3);
    expect(flashCount(1000, 900, false, 18)).toBe(0);
  });

  // **Validates: Requirements 17.37, 17.38, 17.39, 17.41, 17.42, 17.43**
  it("Property: lightning and lamp flashes are safe together", () => {
    const sides = fc.constantFrom("left" as const, "right" as const);
    fc.assert(
      fc.property(sides, timeArb, widthArb, heightArb, fc.boolean(), (side, t, w, h, r) => {
        const o = lightningOpacity(side, t, w, h, r);
        if (o < 0 || o > 0.6) return false;
        if (!swingEnabled(w, h) || r) return o === 0;
        const m = ((t % 40) + 40) % 40;
        const s = side === "left" ? 12 : 28;
        return m >= s && m < s + 0.6 ? true : o === 0;
      }),
    );
    expect(lightningOpacity("left", 12, 1440, 900, false)).toBe(0);
    expect(lightningOpacity("right", 28, 1440, 900, false)).toBe(0);
    expect(lightningOpacity("left", 12.1, 1440, 900, false)).toBeCloseTo(0.6, 9);
    expect(lightningOpacity("right", 28.1, 1440, 900, false)).toBeCloseTo(0.6, 9);
    expect(lightningOpacity("left", 28.1, 1440, 900, false)).toBe(0);
    // One flash: rises to the peak, then never increases again.
    for (const [side, s] of [["left", 12], ["right", 28]] as const) {
      let prev = 0.6;
      for (let t = s + 0.1; t < s + 0.7; t += 0.005) {
        const o = lightningOpacity(side, t, 1440, 900, false);
        expect(o).toBeLessThanOrEqual(prev + 1e-9);
        prev = o;
      }
    }
    const starts = flashStarts(1440, 900, false);
    expect(starts).toContain(12);
    expect(starts).toContain(28);
    const windows = fc.oneof(
      fc.double({ min: -100, max: 100, noNaN: true }),
      fc.constantFrom(...starts, 11.5, 27.999, 39.5, 39.999, 0),
    );
    fc.assert(
      fc.property(windows, widthArb, heightArb, fc.boolean(), (t, w, h, r) => flashCount(w, h, r, t) <= 3),
    );
    const iv = flashIntervals(1440, 900, false);
    const lamp = iv.filter((f) => f.kind === "lamp");
    const bolt = iv.filter((f) => f.kind === "lightning");
    expect(bolt).toHaveLength(2);
    for (const l of lamp) for (const b of bolt) expect(l.end <= b.start || b.end <= l.start).toBe(true);
    expect(flashIntervals(1440, 900, true)).toHaveLength(0);
  });

  it("builds lamp and bolt keyframes from the constants", () => {
    const kf = nightSkyKeyframes();
    expect(Object.keys(kf)).toEqual(["lamp", "leftBolt", "rightBolt"]);
    expect(kf.lamp.filter((f) => f.opacity === 0.25)).toHaveLength(6);
    expect(kf.lamp[0].offsetPct).toBe(0);
    expect(kf.lamp[kf.lamp.length - 1].offsetPct).toBe(100);
  });
});
