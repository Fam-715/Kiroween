import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  LAMP_DIM_COUNT,
  LAMP_HALO_MAX_PX,
  LAMP_HALO_MAX_VB,
  NIGHT_SKY_CYCLE_SEC,
  TREE_VIEWBOX_HEIGHT,
  flashCount,
  flashStarts,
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
    expect(starts).toHaveLength(6);
    starts.forEach((s, i) => expect(s).toBeCloseTo(expected[i], 9));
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

  it("builds lamp keyframes only, from the constants", () => {
    const kf = nightSkyKeyframes();
    expect(Object.keys(kf)).toEqual(["lamp"]);
    expect(kf.lamp.filter((f) => f.opacity === 0.25)).toHaveLength(6);
    expect(kf.lamp[0].offsetPct).toBe(0);
    expect(kf.lamp[kf.lamp.length - 1].offsetPct).toBe(100);
  });
});
