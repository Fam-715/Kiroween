/**
 * The one Music provider (Requirement 19.9, 19.12, 19.14, 19.25 to 19.27).
 *
 * Rendered once above the routes, so a route change never remounts it and there is
 * never a second Music engine. The engine is created lazily in a ref (never in an
 * effect), and an AudioContext is created or resumed only inside `turnOn()`, which the
 * Music button's click handler calls synchronously. Nothing is stored: a reload or a
 * real remount starts with Music off (19.8).
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  createMusicEngine,
  defaultMusicContextFactory,
  type MusicEngine,
} from "../../audio/musicEngine";
import {
  initialMusicState,
  micWaitMs,
  musicReduce,
  targetGain,
  type MusicAction,
  type MusicState,
} from "../../domain/music";

export interface MusicControls {
  /** Music is on and audible (no hold active). */
  on: boolean;
  /** The Music button's click handler. Calls turnOn()/turnOff() synchronously. */
  toggle: () => void;
  /** The engine failed (no Web Audio, or the context stopped after running). */
  failed: boolean;
}

export interface MusicHoldHandle {
  /** Idempotent. Works after the holder's component has unmounted. */
  release: () => void;
  /** Wall-clock ms REC must wait before getUserMedia (19.29, 19.30). */
  waitMs: number;
}

export interface MusicHolds {
  /** One hold per call; the same `id` from two holders stays independent (19.26). */
  acquire: (id: string) => MusicHoldHandle;
}

/** Without a provider Music is off and every hold is a no-op (19.27, 19.30). */
const noMusic: MusicControls = { on: false, toggle: () => {}, failed: false };
const noHolds: MusicHolds = { acquire: () => ({ release: () => {}, waitMs: 0 }) };

const MusicContext = createContext<MusicControls>(noMusic);
const MusicHoldsContext = createContext<MusicHolds>(noHolds);

export function useMusic(): MusicControls {
  return useContext(MusicContext);
}

export function useMusicHolds(): MusicHolds {
  return useContext(MusicHoldsContext);
}

/**
 * Holds Music silent while `active` is true and releases it in the cleanup (19.25).
 * The hold is taken in a layout effect, in the same commit as the status change and
 * before paint. When `active` stays true (playing → paused → flipping) the dependency
 * does not change, so no hold is released and none is re-acquired (19.20).
 */
export function useMusicHold(active: boolean): void {
  const { acquire } = useContext(MusicHoldsContext);
  const acquireRef = useRef(acquire);
  acquireRef.current = acquire;
  useLayoutEffect(() => {
    if (!active) return;
    const { release } = acquireRef.current("player");
    return release;
  }, [active]);
}

export interface MusicProviderProps {
  children: ReactNode;
  /** Test seam: the AudioContext factory the engine uses. */
  factory?: () => AudioContext;
  /** Test seam: the wall clock (engine deadlines and the mic wait). */
  nowMs?: () => number;
  /** Test seam: a ready-made engine (spied). The provider still closes it on unmount. */
  engine?: MusicEngine;
}

export default function MusicProvider({ children, factory, nowMs, engine }: MusicProviderProps) {
  const engineRef = useRef<MusicEngine | null>(null);
  const nowMsRef = useRef(nowMs ?? (() => performance.now()));
  const clock = nowMsRef.current;
  if (engineRef.current === null) {
    engineRef.current =
      engine ?? createMusicEngine(factory ?? defaultMusicContextFactory, clock);
  }
  const theEngine = engineRef.current;

  const stateRef = useRef<MusicState>(initialMusicState);
  const [on, setOnState] = useState(false);
  const [failed, setFailed] = useState(false);
  const holdSeq = useRef(0);

  /** Applies one action synchronously: reduce, engine target, then React state. */
  const apply = useCallback(
    (action: MusicAction) => {
      const next = musicReduce(stateRef.current, action);
      if (next !== stateRef.current) {
        stateRef.current = next;
        theEngine.applyTarget(targetGain(next));
      }
      setOnState(next.on);
    },
    [theEngine],
  );

  const toggle = useCallback(() => {
    if (stateRef.current.on) {
      theEngine.turnOff();
      apply({ type: "setOn", on: false });
    } else {
      const ok = theEngine.turnOn();
      apply({ type: "setOn", on: ok });
      setFailed(!ok);
    }
  }, [theEngine, apply]);

  const acquire = useCallback(
    (id: string): MusicHoldHandle => {
      const key = `${id}@${++holdSeq.current}`;
      // Read these before the target falls: the wait is for the ramp this hold starts.
      const audibleNow = theEngine.isAudible();
      const next = musicReduce(stateRef.current, { type: "addHold", id: key });
      stateRef.current = next;
      theEngine.applyTarget(targetGain(next));
      const waitMs = micWaitMs(audibleNow, theEngine.silentDeadlineMs(), clock());
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        const after = musicReduce(stateRef.current, { type: "releaseHold", id: key });
        if (after !== stateRef.current) {
          stateRef.current = after;
          theEngine.applyTarget(targetGain(after));
        }
      };
      return { release, waitMs };
    },
    [theEngine, clock],
  );

  const holdsValue = useMemo<MusicHolds>(() => ({ acquire }), [acquire]);
  const controls = useMemo<MusicControls>(() => ({ on, toggle, failed }), [on, toggle, failed]);

  // One subscription for the provider's life. Its cleanup closes the engine (19.14),
  // so a StrictMode remount re-subscribes and a later click still works, and there are
  // never two open Music contexts.
  useEffect(() => {
    const sync = () => {
      const st = theEngine.getStatus();
      setFailed(st === "failed");
      if ((st === "off" || st === "failed") && stateRef.current.on) {
        apply({ type: "setOn", on: false });
      }
    };
    const unsubscribe = theEngine.subscribe(sync);
    sync();
    return () => {
      unsubscribe();
      theEngine.close();
      stateRef.current = { on: false, holds: new Set() };
      setOnState(false);
      setFailed(false);
    };
  }, [theEngine, apply]);

  return (
    <MusicContext.Provider value={controls}>
      <MusicHoldsContext.Provider value={holdsValue}>{children}</MusicHoldsContext.Provider>
    </MusicContext.Provider>
  );
}
