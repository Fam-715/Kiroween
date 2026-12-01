import { describe, expect, it, vi } from "vitest";
import { createMusicEngine } from "../src/audio/musicEngine";
import { MUSIC_LOOP_RATE, generateMusicLoop } from "../src/audio/musicLoop";
import { MUSIC_LOOP_SEC } from "../src/domain/music";

// The real generator, wrapped so the tests can count calls and see the rate it got.
vi.mock("../src/audio/musicLoop", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/audio/musicLoop")>();
  return { ...actual, generateMusicLoop: vi.fn(actual.generateMusicLoop) };
});

type Ev =
  | { kind: "set"; v: number; t: number }
  | { kind: "ramp"; v: number; t: number };

/** AudioParam mock that evaluates its own automation at the context's current time. */
function makeParam(now: () => number) {
  let base = 1; // a GainNode starts at 1
  let events: Ev[] = [];
  const evalAt = (T: number): number => {
    let pv = base;
    let pt = -Infinity;
    for (const e of events) {
      if (e.kind === "set") {
        if (T >= e.t) {
          pv = e.v;
          pt = e.t;
        } else break;
      } else {
        if (T >= e.t) {
          pv = e.v;
          pt = e.t;
        } else {
          const from = Number.isFinite(pt) ? pt : 0;
          return pv + ((e.v - pv) * (T - from)) / (e.t - from);
        }
      }
    }
    return pv;
  };
  const param = {
    get value() {
      return evalAt(now());
    },
    set value(v: number) {
      base = v;
      events = [];
    },
    cancelScheduledValues: vi.fn((t: number) => {
      events = events.filter((e) => e.t < t);
    }),
    /**
     * Web Audio spec: events after T are removed. If a ramp is in progress at T, it is
     * shortened to end at T with its value at T. If the last ramp has already finished,
     * no event is added.
     */
    cancelAndHoldAtTime: vi.fn((T: number) => {
      const idx = events.findIndex((e) => e.t > T);
      if (idx < 0) return;
      if (events[idx].kind === "ramp") {
        const v = evalAt(T);
        events = [...events.slice(0, idx), { kind: "ramp", v, t: T }];
      } else {
        events = events.slice(0, idx);
      }
    }),
    setValueAtTime: vi.fn((v: number, t: number) => {
      events.push({ kind: "set", v, t });
      events.sort((a, b) => a.t - b.t);
    }),
    linearRampToValueAtTime: vi.fn((v: number, t: number) => {
      events.push({ kind: "ramp", v, t });
      events.sort((a, b) => a.t - b.t);
    }),
    at: evalAt,
    scheduledCount: () => events.length,
  };
  return param;
}

type Deferred = { promise: Promise<void>; resolve: () => void; reject: () => void };
function deferred(): Deferred {
  let resolve!: () => void;
  let reject!: () => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

function makeCtx(log: string[] = [], name = "ctx", sampleRate = 100) {
  const clock = { t: 0 };
  const listeners = new Set<() => void>();
  const gains: { gain: ReturnType<typeof makeParam>; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }[] = [];
  const sources: {
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    loop: boolean;
    buffer: unknown;
  }[] = [];
  const pending: Deferred[] = [];
  const ctx = {
    state: "suspended" as string,
    sampleRate,
    destination: {},
    get currentTime() {
      return clock.t;
    },
    /** When true, resume() stays pending until pending[n] is settled. */
    manualResume: false,
    resume: vi.fn(() => {
      if (ctx.manualResume) {
        const d = deferred();
        pending.push(d);
        return d.promise.then(() => setState("running"));
      }
      setState("running");
      return Promise.resolve();
    }),
    suspend: vi.fn(async () => {}),
    close: vi.fn(() => {
      log.push(`${name}.close`);
      setState("closed");
      return Promise.resolve();
    }),
    addEventListener: vi.fn((_: string, fn: () => void) => listeners.add(fn)),
    removeEventListener: vi.fn((_: string, fn: () => void) => listeners.delete(fn)),
    createGain: vi.fn(() => {
      const g = { gain: makeParam(() => clock.t), connect: vi.fn(), disconnect: vi.fn() };
      gains.push(g);
      return g;
    }),
    createBuffer: vi.fn((_c: number, length: number) => {
      const data = new Float32Array(length);
      return { getChannelData: () => data };
    }),
    createBufferSource: vi.fn(() => {
      const s = { buffer: null, loop: false, start: vi.fn(), stop: vi.fn(), connect: vi.fn(), disconnect: vi.fn() };
      sources.push(s);
      return s;
    }),
  };
  function setState(s: string) {
    ctx.state = s;
    for (const fn of [...listeners]) fn();
  }
  return { ctx, clock, gains, sources, pending, setState, listeners };
}

function setup(opts: { manual?: boolean; state?: string; rate?: number } = {}) {
  const log: string[] = [];
  const made: ReturnType<typeof makeCtx>[] = [];
  const factory = vi.fn(() => {
    log.push(`factory${made.length}`);
    const m = makeCtx(log, `ctx${made.length}`, opts.rate);
    m.ctx.manualResume = !!opts.manual;
    if (opts.state) m.ctx.state = opts.state;
    made.push(m);
    return m.ctx as unknown as AudioContext;
  });
  const wall = { t: 1000 };
  const engine = createMusicEngine(factory, () => wall.t);
  return { engine, factory, made, log, wall };
}

describe("musicEngine: start and gain", () => {
  it("creates no context and makes no loop before turnOn()", () => {
    // This is the first test in the file: nothing may have made the loop on import.
    expect(generateMusicLoop).not.toHaveBeenCalled();
    const { engine, factory } = setup();
    engine.applyTarget(0.2);
    engine.turnOff();
    engine.close();
    expect(factory).not.toHaveBeenCalled();
    expect(generateMusicLoop).not.toHaveBeenCalled();
    expect(engine.getStatus()).toBe("off");
  });

  it("starts at gain 0 and fades in over 2 s to 0.2", async () => {
    const { engine, made } = setup();
    engine.applyTarget(0.2);
    expect(engine.turnOn()).toBe(true);
    const m = made[0];
    expect(m.gains[0].gain.at(0)).toBe(0);
    expect(m.sources[0].start).not.toHaveBeenCalled(); // waits for resume()
    await flush();
    expect(m.sources[0].start).toHaveBeenCalledTimes(1);
    expect(m.sources[0].loop).toBe(true);
    m.clock.t = 0;
    expect(m.gains[0].gain.value).toBe(0);
    m.clock.t = 1;
    expect(m.gains[0].gain.value).toBeCloseTo(0.1, 6);
    m.clock.t = 2;
    expect(m.gains[0].gain.value).toBeCloseTo(0.2, 6);
    expect(engine.isAudible()).toBe(true);
  });

  it("stays at exactly 0 with nothing scheduled when turned on during a hold", async () => {
    const { engine, made } = setup();
    engine.applyTarget(0);
    engine.turnOn();
    await flush();
    const g = made[0].gains[0].gain;
    expect(made[0].sources[0].start).toHaveBeenCalledTimes(1);
    expect(g.value).toBe(0);
    expect(g.linearRampToValueAtTime).not.toHaveBeenCalled();
    expect(g.setValueAtTime).not.toHaveBeenCalled();
    made[0].clock.t = 10;
    expect(g.value).toBe(0);
    expect(engine.isAudible()).toBe(false);
  });

  it("applyTarget() before the source starts only stores the target", async () => {
    const { engine, made } = setup({ manual: true });
    engine.turnOn();
    engine.applyTarget(0.2);
    engine.applyTarget(0);
    engine.applyTarget(0.2);
    const g = made[0].gains[0].gain;
    expect(g.cancelScheduledValues).not.toHaveBeenCalled();
    expect(g.setValueAtTime).not.toHaveBeenCalled();
    expect(g.linearRampToValueAtTime).not.toHaveBeenCalled();
    made[0].pending[0].resolve();
    await flush();
    expect(g.linearRampToValueAtTime).toHaveBeenCalledWith(0.2, 2);
  });

  it("a hold interrupts a fade-in and the gain is exactly 0 within 50 ms", async () => {
    const { engine, made, wall } = setup();
    engine.applyTarget(0.2);
    engine.turnOn();
    await flush();
    const m = made[0];
    m.clock.t = 1; // gain is 0.1
    engine.applyTarget(0);
    expect(engine.silentDeadlineMs()).toBe(wall.t + 60);
    expect(engine.isAudible()).toBe(false);
    m.clock.t = 1.025;
    expect(m.gains[0].gain.value).toBeCloseTo(0.05, 6);
    m.clock.t = 1.05;
    expect(m.gains[0].gain.value).toBe(0);
    m.clock.t = 3;
    expect(m.gains[0].gain.value).toBe(0);
    expect(m.gains[0].gain.cancelAndHoldAtTime).not.toHaveBeenCalled();
  });

  it("a hold long after the fade-in has finished fades from 0.2 over 50 ms", async () => {
    const { engine, made, wall } = setup();
    engine.applyTarget(0.2);
    engine.turnOn();
    await flush();
    const m = made[0];
    const g = m.gains[0].gain;
    m.clock.t = 10; // the 2 s fade-in finished long ago
    expect(g.value).toBeCloseTo(0.2, 9);
    engine.applyTarget(0);
    expect(engine.silentDeadlineMs()).toBe(wall.t + 60);
    expect(g.value).toBeCloseTo(0.2, 9); // still 0.2 when the hold starts
    m.clock.t = 10.025;
    expect(g.value).toBeCloseTo(0.1, 6);
    m.clock.t = 10.05;
    expect(g.value).toBe(0);
    m.clock.t = 11;
    expect(g.value).toBe(0);
    m.clock.t = 100;
    expect(g.value).toBe(0);
    expect(g.cancelAndHoldAtTime).not.toHaveBeenCalled();
  });

  it("the mock follows the spec: a finished ramp gets no new event from cancelAndHoldAtTime", () => {
    const clock = { t: 0 };
    const p = makeParam(() => clock.t);
    p.setValueAtTime(0, 0);
    p.linearRampToValueAtTime(0.2, 2);
    p.cancelAndHoldAtTime(10);
    expect(p.scheduledCount()).toBe(2);
    p.linearRampToValueAtTime(0, 10.05); // starts from the end of the old fade-in
    expect(p.at(10.025)).toBeLessThan(0.01); // the drop is not a 50 ms fade
    const q = makeParam(() => clock.t);
    q.setValueAtTime(0, 0);
    q.linearRampToValueAtTime(0.2, 2);
    q.cancelAndHoldAtTime(1); // a ramp in progress is shortened to end at 1 with 0.1
    expect(q.at(1)).toBeCloseTo(0.1, 9);
    expect(q.at(5)).toBeCloseTo(0.1, 9);
  });

  it("fades in again from the current value after a release", async () => {
    const { engine, made } = setup();
    engine.applyTarget(0.2);
    engine.turnOn();
    await flush();
    const m = made[0];
    m.clock.t = 1;
    engine.applyTarget(0);
    m.clock.t = 2;
    engine.applyTarget(0.2);
    expect(engine.silentDeadlineMs()).toBeNull();
    expect(m.gains[0].gain.value).toBe(0);
    m.clock.t = 3;
    expect(m.gains[0].gain.value).toBeCloseTo(0.1, 6);
  });

  it("a hold taken while resume() is pending keeps the Music silent", async () => {
    const { engine, made } = setup({ manual: true });
    engine.applyTarget(0.2);
    engine.turnOn();
    engine.applyTarget(0); // hold taken now
    made[0].pending[0].resolve();
    await flush();
    const g = made[0].gains[0].gain;
    expect(made[0].sources[0].start).toHaveBeenCalled();
    expect(g.linearRampToValueAtTime).not.toHaveBeenCalled();
    made[0].clock.t = 5;
    expect(g.value).toBe(0);
    engine.applyTarget(0.2); // release
    expect(g.linearRampToValueAtTime).toHaveBeenCalledWith(0.2, 7);
  });

  it("overlapping holds schedule one silence only", async () => {
    const { engine, made } = setup();
    engine.applyTarget(0.2);
    engine.turnOn();
    await flush();
    engine.applyTarget(0);
    engine.applyTarget(0);
    const g = made[0].gains[0].gain;
    expect(g.linearRampToValueAtTime).toHaveBeenCalledTimes(2); // fade-in + one silence
  });

  it("reports the deadline from the injected wall clock, and 60 ms is the wait when audible", async () => {
    const { engine, wall } = setup();
    engine.applyTarget(0.2);
    engine.turnOn();
    expect(engine.isAudible()).toBe(false); // source not started yet
    await flush();
    expect(engine.isAudible()).toBe(true);
    wall.t = 5000;
    engine.applyTarget(0);
    expect(engine.silentDeadlineMs()).toBe(5060);
    engine.turnOff();
    expect(engine.silentDeadlineMs()).toBeNull();
    expect(engine.isAudible()).toBe(false);
  });
});

describe("musicEngine: loop rate and cache", () => {
  type BufferLike = { getChannelData: (c: number) => Float32Array };
  const bufferOf = (m: ReturnType<typeof makeCtx>, i: number): Float32Array =>
    (m.sources[i].buffer as BufferLike).getChannelData(0);

  it.each([48000, 96000])(
    "makes a 24 s buffer at 24000 Hz when ctx.sampleRate is %i",
    async (rate) => {
      const { engine, made } = setup({ rate });
      expect(engine.turnOn()).toBe(true);
      await flush();
      expect(made[0].ctx.createBuffer).toHaveBeenCalledTimes(1);
      const [channels, length, bufferRate] = made[0].ctx.createBuffer.mock.calls[0] as unknown as [
        number,
        number,
        number,
      ];
      expect(channels).toBe(1);
      expect(bufferRate).toBe(MUSIC_LOOP_RATE);
      expect(MUSIC_LOOP_RATE).toBe(24000);
      expect(length).toBe(MUSIC_LOOP_SEC * 24000);
      expect(length / bufferRate).toBe(24);
      expect(generateMusicLoop).toHaveBeenCalledWith(MUSIC_LOOP_RATE);
    },
  );

  it("makes the loop once and a second engine reuses the same data", async () => {
    const a = setup({ rate: 48000 });
    a.engine.turnOn();
    await flush();
    const callsAfterFirst = vi.mocked(generateMusicLoop).mock.calls.length;
    expect(callsAfterFirst).toBeLessThanOrEqual(1); // earlier tests may have made it already
    a.engine.turnOff();
    a.engine.turnOn(); // a later turnOn() of the same engine
    await flush();
    const b = setup({ rate: 96000 });
    b.engine.turnOn(); // another engine, another rate
    await flush();
    expect(vi.mocked(generateMusicLoop).mock.calls.length).toBe(callsAfterFirst);
    const first = bufferOf(a.made[0], 0);
    const second = bufferOf(b.made[0], 0);
    expect(Object.is(second, first)).toBe(false); // each AudioBuffer has its own copy
    expect(second.length).toBe(first.length);
    expect(Array.from(second.subarray(0, 2000))).toEqual(Array.from(first.subarray(0, 2000)));
    expect(second.some((v) => v !== 0)).toBe(true);
  });

  it("copies the loop into each buffer and never changes the cached data", async () => {
    const a = setup();
    a.engine.turnOn();
    await flush();
    const first = bufferOf(a.made[0], 0);
    const snapshot = Array.from(first.subarray(0, 5000));
    expect(snapshot.some((v) => v !== 0)).toBe(true);
    first.fill(0); // a browser or a test changing its own buffer
    a.engine.turnOff();
    a.engine.turnOn();
    await flush();
    const again = bufferOf(a.made[0], 1);
    expect(Array.from(again.subarray(0, 5000))).toEqual(snapshot);
  });
});

describe("musicEngine: reuse, off and on", () => {
  it("off and on again reuses one context and never suspends or closes it", async () => {
    const { engine, made, factory } = setup();
    engine.turnOn();
    await flush();
    engine.turnOff();
    engine.turnOn();
    await flush();
    expect(factory).toHaveBeenCalledTimes(1);
    expect(made[0].ctx.close).not.toHaveBeenCalled();
    expect(made[0].ctx.suspend).not.toHaveBeenCalled();
    expect(made[0].sources.length).toBe(2);
    expect(made[0].sources[0].stop).toHaveBeenCalled();
    expect(made[0].sources[0].disconnect).toHaveBeenCalled();
  });

  it("starts no second source when Music is already on", async () => {
    const { engine, made } = setup();
    expect(engine.turnOn()).toBe(true);
    expect(engine.turnOn()).toBe(true);
    await flush();
    expect(made[0].sources.length).toBe(1);
    expect(made[0].gains.length).toBe(1);
    expect(made[0].ctx.resume).toHaveBeenCalledTimes(1);
  });

  it("turn off partway through a fade-in, hold, turn on: new GainNode stays at 0, old one is disconnected", async () => {
    const { engine, made } = setup();
    engine.applyTarget(0.2);
    engine.turnOn();
    await flush();
    const m = made[0];
    m.clock.t = 1; // old gain 0.1, ramp still scheduled
    engine.turnOff();
    engine.applyTarget(0); // hold taken while off
    engine.turnOn();
    await flush();
    expect(m.gains.length).toBe(2);
    expect(m.gains[0].disconnect).toHaveBeenCalled();
    expect(m.gains[1].disconnect).not.toHaveBeenCalled();
    for (const t of [1, 1.5, 2, 3, 10]) {
      m.clock.t = t;
      expect(m.gains[1].gain.value).toBe(0);
    }
    expect(m.gains[1].gain.linearRampToValueAtTime).not.toHaveBeenCalled();
    // Only the current GainNode is changed afterwards.
    const oldCalls = m.gains[0].gain.linearRampToValueAtTime.mock.calls.length;
    engine.applyTarget(0.2);
    expect(m.gains[0].gain.linearRampToValueAtTime.mock.calls.length).toBe(oldCalls);
    expect(m.gains[1].gain.linearRampToValueAtTime).toHaveBeenCalled();
  });

  it("closes a context that cannot be reused before it makes a new one", async () => {
    const { engine, made, log } = setup({ manual: true });
    engine.turnOn();
    made[0].pending[0].reject();
    await flush();
    expect(engine.getStatus()).toBe("failed");
    engine.turnOn();
    expect(log.indexOf("ctx0.close")).toBeGreaterThanOrEqual(0);
    expect(log.indexOf("ctx0.close")).toBeLessThan(log.indexOf("factory1"));
  });
});

describe("musicEngine: context state rules", () => {
  it("'suspended' before the first run does not turn Music off", async () => {
    const { engine, made } = setup({ manual: true });
    engine.turnOn();
    made[0].setState("suspended");
    expect(engine.getStatus()).toBe("on");
    made[0].pending[0].resolve();
    await flush();
    expect(engine.getStatus()).toBe("on");
    expect(made[0].sources[0].start).toHaveBeenCalled();
  });

  it("a stop after running turns Music off until the next click", async () => {
    const { engine, made } = setup();
    engine.applyTarget(0.2);
    engine.turnOn();
    await flush();
    made[0].setState("suspended");
    expect(engine.getStatus()).toBe("failed");
    expect(made[0].sources[0].stop).toHaveBeenCalled();
    expect(made[0].gains[0].disconnect).toHaveBeenCalled();
    engine.applyTarget(0);
    engine.applyTarget(0.2); // a release never restarts it
    await flush();
    expect(made[0].sources.length).toBe(1);
    expect(engine.getStatus()).toBe("failed");
  });

  it("an already running context counts as having run", async () => {
    const { engine, made } = setup({ manual: true, state: "running" });
    engine.turnOn();
    made[0].setState("interrupted");
    expect(engine.getStatus()).toBe("failed");
  });

  it("hasRun is reset on every turnOn()", async () => {
    const { engine, made } = setup({ manual: true });
    engine.turnOn();
    made[0].pending[0].resolve();
    await flush();
    engine.turnOff();
    made[0].ctx.state = "suspended"; // as if it was stopped while Music was off
    engine.turnOn(); // new attempt: not run yet
    made[0].setState("suspended");
    expect(engine.getStatus()).toBe("on");
  });

  it("a resume() rejection turns Music off", async () => {
    const { engine, made } = setup({ manual: true });
    engine.turnOn();
    made[0].pending[0].reject();
    await flush();
    expect(engine.getStatus()).toBe("failed");
    expect(made[0].sources[0].start).not.toHaveBeenCalled();
    expect(made[0].gains[0].disconnect).toHaveBeenCalled();
  });

  it("turning Music off while resume() is pending never starts it", async () => {
    const { engine, made } = setup({ manual: true });
    engine.turnOn();
    engine.turnOff();
    made[0].pending[0].resolve();
    await flush();
    expect(made[0].sources[0].start).not.toHaveBeenCalled();
    expect(engine.getStatus()).toBe("off");
  });

  it("ignores late resume() results from an older turn-on attempt", async () => {
    const { engine, made } = setup({ manual: true });
    engine.turnOn(); // attempt 1
    engine.turnOff();
    engine.turnOn(); // attempt 2
    made[0].pending[0].resolve();
    await flush();
    expect(made[0].sources[0].start).not.toHaveBeenCalled();
    expect(made[0].sources[1].start).not.toHaveBeenCalled();
    made[0].pending[1].resolve();
    await flush();
    expect(made[0].sources[1].start).toHaveBeenCalledTimes(1);
  });

  it("ignores a late rejection from an older attempt", async () => {
    const { engine, made } = setup({ manual: true });
    engine.turnOn();
    engine.turnOff();
    engine.turnOn();
    made[0].pending[0].reject();
    await flush();
    expect(engine.getStatus()).toBe("on");
    made[0].pending[1].resolve();
    await flush();
    expect(made[0].sources[1].start).toHaveBeenCalled();
  });

  it("ignores late results and state changes from an old context", async () => {
    const { engine, made } = setup({ manual: true });
    engine.turnOn();
    engine.close();
    engine.turnOn();
    expect(made.length).toBe(2);
    made[0].pending[0].resolve();
    await flush();
    expect(made[0].sources[0].start).not.toHaveBeenCalled();
    made[0].setState("running");
    made[0].setState("suspended");
    expect(engine.getStatus()).toBe("on");
    made[1].pending[0].resolve();
    await flush();
    expect(made[1].sources[0].start).toHaveBeenCalled();
    made[0].setState("suspended");
    expect(engine.getStatus()).toBe("on");
  });

  it("ignores the engine's own cleanup", async () => {
    const { engine, made } = setup();
    engine.turnOn();
    await flush();
    engine.close(); // the mock fires a 'closed' state change synchronously
    expect(made[0].ctx.state).toBe("closed");
    expect(engine.getStatus()).toBe("off");
  });
});

describe("musicEngine: failures and close", () => {
  it("leaves Music off when the factory throws, and a later click can work", async () => {
    let fail = true;
    const m = makeCtx();
    const engine = createMusicEngine(() => {
      if (fail) throw new Error("no audio");
      return m.ctx as unknown as AudioContext;
    });
    expect(engine.turnOn()).toBe(false);
    expect(engine.getStatus()).toBe("failed");
    fail = false;
    expect(engine.turnOn()).toBe(true);
    await flush();
    expect(engine.getStatus()).toBe("on");
  });

  it("leaves Music off when createBuffer throws", () => {
    const { engine, made } = setup();
    engine.turnOn();
    made[0].ctx.createBuffer.mockImplementationOnce(() => {
      throw new Error("x");
    });
    engine.turnOff();
    made[0].ctx.createBuffer.mockImplementationOnce(() => {
      throw new Error("x");
    });
    expect(engine.turnOn()).toBe(false);
    expect(engine.getStatus()).toBe("failed");
  });

  it("leaves Music off and disconnects when start() throws", async () => {
    const { engine, made } = setup();
    engine.turnOn();
    made[0].sources[0].start.mockImplementation(() => {
      throw new Error("x");
    });
    await flush();
    expect(engine.getStatus()).toBe("failed");
    expect(made[0].gains[0].disconnect).toHaveBeenCalled();
    expect(made[0].sources[0].disconnect).toHaveBeenCalled();
  });

  it("notifies subscribers and stops after unsubscribe", async () => {
    const { engine } = setup();
    const fn = vi.fn();
    const off = engine.subscribe(fn);
    engine.turnOn();
    expect(fn).toHaveBeenCalledTimes(1);
    off();
    engine.turnOff();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("close() twice is safe and a later turnOn() makes one new context", async () => {
    const { engine, made, factory } = setup();
    engine.turnOn();
    await flush();
    engine.close();
    engine.close();
    expect(made[0].ctx.close).toHaveBeenCalledTimes(1);
    expect(made[0].sources[0].stop).toHaveBeenCalled();
    expect(made[0].gains[0].disconnect).toHaveBeenCalled();
    expect(engine.turnOn()).toBe(true);
    await flush();
    expect(factory).toHaveBeenCalledTimes(2);
    expect(made[1].sources[0].start).toHaveBeenCalled();
    expect(engine.getStatus()).toBe("on");
  });

  it("close() before the first turnOn() does not break it (StrictMode)", async () => {
    const { engine, made, factory } = setup();
    engine.close();
    expect(engine.turnOn()).toBe(true);
    await flush();
    expect(factory).toHaveBeenCalledTimes(1);
    expect(made[0].sources[0].start).toHaveBeenCalled();
  });

  it("keeps subscribers across close()", () => {
    const { engine } = setup();
    const fn = vi.fn();
    engine.subscribe(fn);
    engine.close();
    engine.turnOn();
    expect(fn).toHaveBeenCalled();
  });
});
