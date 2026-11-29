import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  BAT_DELAY_MAX_SEC,
  BAT_DELAY_MIN_SEC,
  BAT_PATH_COUNT,
  BAT_SIZE_MAX,
  BAT_SIZE_MIN,
  BAT_SPEED_MAX_SEC,
  BAT_SPEED_MIN_SEC,
  batCountRange,
  batsFor,
  nightSkyMotion,
} from "../src/domain/nightSky";

const widthArb = fc.integer({ min: 0, max: 8000 });
const seedArb = fc.integer({ min: -1_000_000, max: 2_000_000_000 });

describe("nightSky domain (task 20.1a)", () => {
  // **Validates: Requirements 17.6, 17.7, 17.9, 17.10, 17.12, 17.13, 17.17**
  it("Property: bat count and bounds follow viewport width and seed", () => {
    fc.assert(
      fc.property(widthArb, seedArb, (width, seed) => {
        const bats = batsFor(width, seed);
        const range = batCountRange(width);
        if (width >= 640) expect(range).toEqual({ min: 4, max: 6 });
        else expect(range).toEqual({ min: 2, max: 3 });
        expect(bats.length).toBeGreaterThanOrEqual(range.min);
        expect(bats.length).toBeLessThanOrEqual(range.max);

        const keys = new Set<string>();
        for (const b of bats) {
          expect(Number.isInteger(b.pathIndex)).toBe(true);
          expect(b.pathIndex).toBeGreaterThanOrEqual(0);
          expect(b.pathIndex).toBeLessThan(BAT_PATH_COUNT);
          expect(b.speedSec).toBeGreaterThanOrEqual(BAT_SPEED_MIN_SEC);
          expect(b.speedSec).toBeLessThanOrEqual(BAT_SPEED_MAX_SEC);
          expect(b.size).toBeGreaterThanOrEqual(BAT_SIZE_MIN);
          expect(b.size).toBeLessThanOrEqual(BAT_SIZE_MAX);
          expect(b.delaySec).toBeGreaterThanOrEqual(BAT_DELAY_MIN_SEC);
          expect(b.delaySec).toBeLessThanOrEqual(BAT_DELAY_MAX_SEC);
          keys.add(`${b.pathIndex}|${b.speedSec}|${b.size}`);
        }
        expect(keys.size).toBe(bats.length);

        expect(batsFor(width, seed)).toEqual(bats);
      }),
    );
  });

  it("has at least 6 distinct paths available", () => {
    expect(BAT_PATH_COUNT).toBeGreaterThanOrEqual(6);
  });

  it("Property: motion is all 0 under reduced motion, and bounded otherwise", () => {
    expect(Object.values(nightSkyMotion(true))).toEqual([0, 0, 0, 0, 0]);
    const m = nightSkyMotion(false);
    expect(m.haloPeriodSec).toBeGreaterThanOrEqual(4);
    expect(m.lightFlickerHz).toBeGreaterThan(0);
    expect(m.lightFlickerHz).toBeLessThanOrEqual(8);
  });
});
