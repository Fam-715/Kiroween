import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  SWING_GHOST_MAX_OPACITY,
  SWING_PERIOD_SEC,
  nightSkyMotion,
  swingCssDurationSec,
  swingEnabled,
  swingGhostEnabled,
  swingGhostOpacity,
  treeVariant,
} from "../src/domain/nightSky";

const widthArb = fc.integer({ min: 0, max: 8000 });
const heightArb = fc.integer({ min: 0, max: 4000 });
const timeArb = fc.double({ min: -1000, max: 1000, noNaN: true });

describe("nightSky domain (task 21.2)", () => {
  // **Validates: Requirements 17.6, 17.7, 17.8, 17.17, 17.22, 17.23, 17.24, 17.26, 17.27**
  it("Property: the swing, ghost and trees follow the viewport and motion setting", () => {
    fc.assert(
      fc.property(widthArb, heightArb, fc.boolean(), timeArb, (w, h, reduced, t) => {
        const box = h - 213 > 0;
        expect(swingEnabled(w, h)).toBe(w >= 1280 && box);
        expect(swingGhostEnabled(w, h, reduced)).toBe(w >= 1280 && box && !reduced);

        const o = swingGhostOpacity(t, w, h, reduced);
        expect(o).toBeGreaterThanOrEqual(0);
        expect(o).toBeLessThanOrEqual(SWING_GHOST_MAX_OPACITY);
        if (!swingGhostEnabled(w, h, reduced)) expect(o).toBe(0);

        const v = treeVariant(w, h);
        if (w >= 1280) expect(v).toBe(box ? "outlined" : "none");
        else if (w >= 640) expect(v).toBe("plain");
        else expect(v).toBe("small-left");
      }),
    );
    expect(swingCssDurationSec() * 2).toBe(SWING_PERIOD_SEC);
  });

  it("ghost follows the 10 s cycle", () => {
    const at = (t: number) => swingGhostOpacity(t, 1440, 900, false);
    expect(at(0)).toBe(0);
    expect(at(1)).toBe(0);
    expect(at(1.5)).toBeCloseTo(0.225);
    expect(at(2)).toBeCloseTo(0.45);
    expect(at(3.9)).toBeCloseTo(0.45);
    expect(at(4.5)).toBeCloseTo(0.225);
    expect(at(5)).toBeCloseTo(0);
    expect(at(8)).toBe(0);
  });

  it("Property: motion is all 0 under reduced motion, and bounded otherwise", () => {
    expect(Object.values(nightSkyMotion(true)).every((v) => v === 0)).toBe(true);
    const m = nightSkyMotion(false);
    expect(m.haloPeriodSec).toBeGreaterThanOrEqual(4);
    expect(m.lightFlickerHz).toBeGreaterThan(0);
    expect(m.lightFlickerHz).toBeLessThanOrEqual(8);
    expect(m.swingPeriodSec).toBe(4);
    expect(m.swingAngleDeg).toBe(8);
  });
});
