import { vi } from "vitest";

/** A mocked AudioContext whose gain nodes record their ramp targets. */
export interface MockMusicCtx {
  ctx: AudioContext;
  state: { value: string };
  gains: { ramps: number[]; node: unknown }[];
  sources: { start: ReturnType<typeof vi.fn> }[];
  setState: (s: string) => void;
}

export function makeMusicFactory(options: { manualResume?: boolean } = {}) {
  const made: MockMusicCtx[] = [];
  const factory = vi.fn(() => {
    const listeners = new Set<() => void>();
    const m = {
      state: { value: "suspended" },
      gains: [] as MockMusicCtx["gains"],
      sources: [] as MockMusicCtx["sources"],
    };
    let now = 0;
    const setState = (s: string) => {
      m.state.value = s;
      for (const fn of [...listeners]) fn();
    };
    const ctx = {
      get state() {
        return m.state.value;
      },
      sampleRate: 48000,
      destination: {},
      get currentTime() {
        return now;
      },
      resume: vi.fn(() => {
        if (options.manualResume) return new Promise<void>(() => {});
        setState("running");
        return Promise.resolve();
      }),
      close: vi.fn(() => {
        setState("closed");
        return Promise.resolve();
      }),
      addEventListener: vi.fn((_: string, fn: () => void) => listeners.add(fn)),
      removeEventListener: vi.fn((_: string, fn: () => void) => listeners.delete(fn)),
      createGain: vi.fn(() => {
        const ramps: number[] = [];
        let value = 1;
        const node = {
          gain: {
            get value() {
              return value;
            },
            set value(v: number) {
              value = v;
            },
            cancelScheduledValues: vi.fn(),
            setValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn((v: number) => {
              ramps.push(v);
              now += 0; // time is not simulated, only the target matters here
            }),
          },
          connect: vi.fn(),
          disconnect: vi.fn(),
        };
        m.gains.push({ ramps, node });
        return node;
      }),
      createBuffer: vi.fn((_c: number, length: number) => {
        const data = new Float32Array(length);
        return { getChannelData: () => data };
      }),
      createBufferSource: vi.fn(() => {
        const s = {
          buffer: null,
          loop: false,
          start: vi.fn(),
          stop: vi.fn(),
          connect: vi.fn(),
          disconnect: vi.fn(),
        };
        m.sources.push(s);
        return s;
      }),
    };
    const entry: MockMusicCtx = {
      ctx: ctx as unknown as AudioContext,
      state: m.state,
      gains: m.gains,
      sources: m.sources,
      setState,
    };
    made.push(entry);
    return ctx as unknown as AudioContext;
  });
  return { factory, made };
}

/** The target the Music gain is heading for right now (last ramp), or 0 before any. */
export function target(m: MockMusicCtx | undefined): number {
  if (!m || m.gains.length === 0) return 0;
  const g = m.gains[m.gains.length - 1];
  return g.ramps.length === 0 ? 0 : g.ramps[g.ramps.length - 1];
}

export const flush = () => new Promise<void>((r) => setTimeout(r, 0));
