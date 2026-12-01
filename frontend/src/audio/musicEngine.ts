/**
 * The one Music engine (Requirement 19). A context is created or resumed only inside
 * turnOn(), which the Music button's click handler calls synchronously. Each turnOn() that
 * starts Music builds a new source and a new GainNode; an old GainNode is never reused.
 */
import { MUSIC_MIC_WAIT_MS, gainPlan } from "../domain/music";
import { MUSIC_LOOP_RATE, generateMusicLoop } from "./musicLoop";

/**
 * The loop, made on the first turnOn() and shared by every later turnOn() and every engine.
 * Never made on import. Never changed: each AudioBuffer gets a copy.
 */
let cachedLoop: Float32Array | null = null;

function getLoop(): Float32Array {
  if (!cachedLoop) cachedLoop = generateMusicLoop(MUSIC_LOOP_RATE);
  return cachedLoop;
}

export type MusicStatus = "off" | "on" | "failed";

export interface MusicEngine {
  /** Call from a click. Returns false if Music could not start. */
  turnOn(): boolean;
  turnOff(): void;
  /** Stores the target. Once the source has started it also changes the gain. */
  applyTarget(target: number): void;
  close(): void;
  getStatus(): MusicStatus;
  subscribe(fn: () => void): () => void;
  isAudible(): boolean;
  silentDeadlineMs(): number | null;
}

export function defaultMusicContextFactory(): AudioContext {
  const w = window as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  if (!Ctor) throw new Error("Web Audio is not supported in this browser");
  return new Ctor();
}

export function createMusicEngine(
  factory: () => AudioContext = defaultMusicContextFactory,
  nowMs: () => number = () => performance.now(),
): MusicEngine {
  let ctx: AudioContext | null = null;
  let ctxUnusable = false;
  let status: MusicStatus = "off";
  let turnOnToken = 0;
  let hasRun = false;
  let closing = false;
  let source: AudioBufferSourceNode | null = null;
  let gainNode: GainNode | null = null;
  let sourceStarted = false;
  let latestTarget = 0;
  let lastApplied = 0;
  let deadline: number | null = null;
  let detach: (() => void) | null = null;
  const subscribers = new Set<() => void>();

  function notify(): void {
    for (const fn of [...subscribers]) {
      try {
        fn();
      } catch {
        /* a bad subscriber must not break the engine */
      }
    }
  }

  function teardownGraph(): void {
    const wasClosing = closing;
    closing = true;
    if (detach) {
      detach();
      detach = null;
    }
    if (source) {
      try {
        source.stop();
      } catch {
        /* never started, or already stopped */
      }
      try {
        source.disconnect();
      } catch {
        /* already disconnected */
      }
      source = null;
    }
    if (gainNode) {
      try {
        gainNode.disconnect();
      } catch {
        /* already disconnected */
      }
      gainNode = null;
    }
    sourceStarted = false;
    closing = wasClosing;
  }

  function closeContext(c: AudioContext): void {
    if (c.state === "closed") return;
    const wasClosing = closing;
    closing = true;
    try {
      void Promise.resolve(c.close()).catch(() => {});
    } catch {
      /* ignore */
    }
    closing = wasClosing;
  }

  function fail(): void {
    turnOnToken++;
    teardownGraph();
    ctxUnusable = true;
    lastApplied = 0;
    deadline = null;
    status = "failed";
    notify();
  }

  function isCurrent(token: number, c: AudioContext): boolean {
    return token === turnOnToken && c === ctx && status === "on" && !closing;
  }

  function startSource(): void {
    if (!source || !gainNode || !ctx) return;
    try {
      source.start();
    } catch {
      fail();
      return;
    }
    sourceStarted = true;
    // The latest target decides: a fade-in for 0.2, or nothing scheduled during a hold.
    lastApplied = 0;
    applyTarget(latestTarget);
  }

  function applyTarget(target: number): void {
    latestTarget = target;
    if (!sourceStarted || status !== "on" || !ctx || !gainNode) return;
    const param = gainNode.gain;
    // Read the value and the time first, then cancel. cancelAndHoldAtTime() is not used:
    // it adds no event after a finished fade-in, so the next ramp would start from the end
    // of that old fade-in and drop the gain at once in Chromium.
    const currentValue = param.value;
    const now = ctx.currentTime;
    const plan = gainPlan(lastApplied, target, now, currentValue);
    if (plan.kind === "fadeIn") {
      param.cancelScheduledValues(now);
      param.setValueAtTime(plan.from, now);
      param.linearRampToValueAtTime(plan.to, plan.endAt);
      deadline = null;
    } else if (plan.kind === "silence") {
      param.cancelScheduledValues(now);
      param.setValueAtTime(currentValue, now);
      param.linearRampToValueAtTime(0, plan.endAt);
      deadline = nowMs() + MUSIC_MIC_WAIT_MS;
    }
    lastApplied = target;
  }

  function prepareContext(): AudioContext {
    if (ctx && (ctx.state === "closed" || ctxUnusable)) {
      const old = ctx;
      ctx = null;
      closeContext(old); // before the factory, so there are never two open contexts
    }
    if (!ctx) {
      ctx = factory();
      ctxUnusable = false;
    }
    return ctx;
  }

  return {
    turnOn() {
      if (status === "on") return true;
      const token = ++turnOnToken;
      hasRun = false;
      lastApplied = 0;
      deadline = null;
      teardownGraph();
      try {
        const c = prepareContext();
        // Always MUSIC_LOOP_RATE: the browser resamples the buffer to c.sampleRate.
        const data = getLoop();
        const buffer = c.createBuffer(1, data.length, MUSIC_LOOP_RATE);
        buffer.getChannelData(0).set(data);

        const g = c.createGain();
        g.gain.value = 0; // before the source is connected or started
        const src = c.createBufferSource();
        src.buffer = buffer;
        src.loop = true;
        src.connect(g);
        g.connect(c.destination);
        gainNode = g;
        source = src;

        const onState = (): void => {
          if (!isCurrent(token, c)) return;
          if (c.state === "running") {
            hasRun = true;
          } else if (hasRun) {
            fail(); // stopped after it ran: Music is off until the next click
          }
        };
        c.addEventListener("statechange", onState);
        detach = () => c.removeEventListener("statechange", onState);

        status = "on";
        if (c.state === "running") hasRun = true;
        Promise.resolve(c.resume()).then(
          () => {
            if (!isCurrent(token, c)) return;
            hasRun = true;
            startSource();
          },
          () => {
            if (!isCurrent(token, c)) return;
            fail();
          },
        );
      } catch {
        fail();
        return false;
      }
      notify();
      return true;
    },
    turnOff() {
      turnOnToken++;
      teardownGraph();
      lastApplied = 0;
      deadline = null;
      const changed = status !== "off";
      status = "off";
      if (changed) notify();
    },
    applyTarget,
    close() {
      turnOnToken++;
      closing = true;
      teardownGraph();
      const old = ctx;
      ctx = null;
      ctxUnusable = false;
      if (old) closeContext(old);
      lastApplied = 0;
      deadline = null;
      const changed = status !== "off";
      status = "off";
      closing = false;
      if (changed) notify();
    },
    getStatus: () => status,
    subscribe(fn) {
      subscribers.add(fn);
      return () => {
        subscribers.delete(fn);
      };
    },
    isAudible: () => status === "on" && sourceStarted && lastApplied > 0,
    silentDeadlineMs: () => deadline,
  };
}
