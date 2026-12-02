import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  MUSIC_GAIN,
  MUSIC_MIC_WAIT_MS,
  gainPlan,
  initialMusicState,
  isHeld,
  micWaitMs,
  musicReduce,
  targetGain,
  type MusicAction,
  type MusicState,
} from "../src/domain/music";

const idArb = fc.constantFrom("a", "b", "c", "d");
const actionArb: fc.Arbitrary<MusicAction> = fc.oneof(
  fc.boolean().map((on) => ({ type: "setOn", on }) as const),
  idArb.map((id) => ({ type: "addHold", id }) as const),
  idArb.map((id) => ({ type: "releaseHold", id }) as const),
);

const run = (actions: MusicAction[], start: MusicState = initialMusicState): MusicState =>
  actions.reduce(musicReduce, start);

describe("Property: the Music target gain follows the on state and the holds", () => {
  /** **Validates: Requirements 19.16, 19.17, 19.18, 19.19, 19.26, 19.28** */
  it("is 0 when off or held, else 0.2, and never above 0.2", () => {
    fc.assert(
      fc.property(fc.array(actionArb, { maxLength: 40 }), (actions) => {
        let s = initialMusicState;
        for (const a of actions) {
          s = musicReduce(s, a);
          const expected = s.on && s.holds.size === 0 ? MUSIC_GAIN : 0;
          expect(targetGain(s)).toBe(expected);
          expect(targetGain(s)).toBeLessThanOrEqual(MUSIC_GAIN);
          expect(isHeld(s)).toBe(s.holds.size > 0);
        }
      }),
    );
  });

  it("releasing twice equals releasing once, and a release never turns Music on", () => {
    fc.assert(
      fc.property(fc.array(actionArb, { maxLength: 40 }), idArb, (actions, id) => {
        const s = run(actions);
        const once = musicReduce(s, { type: "releaseHold", id });
        const twice = musicReduce(once, { type: "releaseHold", id });
        expect(twice).toBe(once);
        expect(once.on).toBe(s.on);
        expect(targetGain(once) > 0 && !s.on).toBe(false);
      }),
    );
  });

  it("does not mutate its input", () => {
    fc.assert(
      fc.property(fc.array(actionArb, { maxLength: 20 }), actionArb, (actions, a) => {
        const s = run(actions);
        const before = [...s.holds].sort();
        const on = s.on;
        musicReduce(s, a);
        expect([...s.holds].sort()).toEqual(before);
        expect(s.on).toBe(on);
      }),
    );
  });

  it("holds are independent: Music is on only when every hold is released", () => {
    const s = run([
      { type: "setOn", on: true },
      { type: "addHold", id: "a" },
      { type: "addHold", id: "b" },
    ]);
    expect(targetGain(s)).toBe(0);
    const one = musicReduce(s, { type: "releaseHold", id: "a" });
    expect(targetGain(one)).toBe(0);
    expect(targetGain(musicReduce(one, { type: "releaseHold", id: "b" }))).toBe(MUSIC_GAIN);
  });
});

describe("Property: micWaitMs is bounded and does not increase", () => {
  /** **Validates: Requirements 19.29, 19.30** */
  const timeArb = fc.double({ min: 0, max: 1e6, noNaN: true });
  const deadlineArb = fc.option(timeArb, { nil: null });

  it("is always 0 to 60 and never increases as time passes", () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        deadlineArb,
        timeArb,
        fc.double({ min: 0, max: 1e5, noNaN: true }),
        (audible, deadline, now, dt) => {
          const a = micWaitMs(audible, deadline, now);
          const b = micWaitMs(audible, deadline, now + dt);
          expect(a).toBeGreaterThanOrEqual(0);
          expect(a).toBeLessThanOrEqual(MUSIC_MIC_WAIT_MS);
          expect(b).toBeLessThanOrEqual(a);
        },
      ),
    );
  });

  it("is 0 when silent with no deadline, 60 when audible, else the time left", () => {
    fc.assert(
      fc.property(timeArb, timeArb, (deadline, now) => {
        expect(micWaitMs(false, null, now)).toBe(0);
        expect(micWaitMs(true, deadline, now)).toBe(60);
        expect(micWaitMs(true, null, now)).toBe(60);
        expect(micWaitMs(false, deadline, now)).toBe(Math.min(60, Math.max(0, deadline - now)));
      }),
    );
  });
});

describe("gainPlan", () => {
  it("fades in from 0, goes silent within 50 ms, and does nothing for an equal target", () => {
    expect(gainPlan(0, 0.2, 1, 0)).toEqual({ kind: "fadeIn", from: 0, to: 0.2, endAt: 3 });
    const silence = gainPlan(0.2, 0, 1, 0.1);
    expect(silence.kind).toBe("silence");
    expect(silence).toMatchObject({ from: 0.1, to: 0 });
    if (silence.kind !== "none") expect(silence.endAt - 1).toBeCloseTo(0.05, 9);
    expect(gainPlan(0.2, 0.2, 1, 0.2)).toEqual({ kind: "none" });
    expect(gainPlan(0, 0, 1, 0)).toEqual({ kind: "none" });
  });
});
