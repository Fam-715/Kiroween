import { motion } from "framer-motion";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { listTapes, type TapeWire } from "../../api/tapes";
import { predictFromWire } from "../../domain/shelf";
import { layoutShelf, perPlankForWidth } from "../../domain/shelfLayout";
import { useReducedMotion } from "../../hooks/useReducedMotion";
import { useVirtualClock } from "../../hooks/useVirtualClock";
import ConditionText from "../ConditionText";
import TapeSpirit from "../TapeSpirit";

type HauntLevel = "none" | "faint" | "medium" | "strong";

// Surfaces stay dark so condition text keeps AA contrast (haunted purple on
// bg-void is about 5:1). The glow is a separate overlay, so text is never dimmed.
const HAUNT_STYLES: Record<HauntLevel, { surface: string; glow: string }> = {
  none: { surface: "bg-plum-900", glow: "" },
  faint: { surface: "bg-plum-900", glow: "shadow-glow-faint" },
  medium: { surface: "bg-plum-950", glow: "shadow-glow-medium" },
  strong: { surface: "bg-void", glow: "shadow-glow-strong" },
};

function hauntLevel(condition: string): HauntLevel {
  if (condition === "Haunted" || condition === "Dead") return "strong";
  if (condition === "Warped") return "medium";
  if (condition === "Worn") return "faint";
  return "none";
}

function ShelfSpine({ tape, nowMs }: { tape: TapeWire; nowMs: number }) {
  const reduced = useReducedMotion();
  // Live prediction between API calls; the API value wins on the next fetch.
  const live = predictFromWire(tape, nowMs);
  const ghost = tape.ghost || live.ghost;
  const due = live.dueCount;
  const haunted = due > 0 && !ghost;

  const level = haunted ? hauntLevel(live.condition) : "none";
  const style = HAUNT_STYLES[level];

  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const active = hovered || focused;

  const sideColour = tape.side_a.length === 0 && tape.side_b.length > 0 ? "bg-label-teal" : "bg-label-orange";
  const spiritCondition = ghost ? "Dead" : live.condition;

  const classes = [
    "relative block min-h-[9rem] overflow-hidden rounded-sm border pb-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-label-orangeBright",
    style.surface,
    haunted ? "border-condition-haunted/60" : "border-plastic-500/30",
    ghost ? "opacity-50 border-dashed" : "",
    // Reduced motion: a static highlight instead of the slide and lift.
    reduced && active ? "ring-2 ring-label-orangeBright" : "",
  ].join(" ");

  const link = (
    <Link
      to={`/tape/${tape.id}`}
      aria-label={`Open the J-card for ${tape.title}, ${tape.length}, ${spiritCondition}`}
      className={classes}
      data-testid="tape-spine"
      data-haunted={haunted ? "true" : "false"}
      data-ghost={ghost ? "true" : "false"}
      data-haunt-level={level}
    >
      {style.glow && (
        <span
          aria-hidden="true"
          data-testid="haunt-glow"
          className={`pointer-events-none absolute inset-0 rounded-sm ${style.glow} ${
            reduced ? "" : "animate-glow-flicker motion-reduce:animate-none"
          }`}
        />
      )}
      <span className={`block px-2 py-1 font-lcd text-lg text-plum-950 ${sideColour}`}>{tape.length}</span>
      <svg
        aria-hidden="true"
        focusable="false"
        viewBox="0 0 60 24"
        className="mx-auto mt-2 block h-6 w-14"
        data-testid="spine-window"
      >
        <rect x="1" y="1" width="58" height="22" rx="5" className="fill-plum-950 stroke-plastic-300" strokeWidth="1.5" />
        {[18, 42].map((cx) => (
          <g key={cx} className="stroke-plastic-300" strokeWidth="1">
            <circle cx={cx} cy="12" r="7" className="fill-plum-900" />
            <circle cx={cx} cy="12" r="2" className="fill-plastic-300" />
            <line x1={cx - 6} y1="12" x2={cx + 6} y2="12" />
            <line x1={cx} y1="6" x2={cx} y2="18" />
            <line x1={cx - 4.2} y1="7.8" x2={cx + 4.2} y2="16.2" />
            <line x1={cx - 4.2} y1="16.2" x2={cx + 4.2} y2="7.8" />
          </g>
        ))}
      </svg>
      <span className="block px-2">
        <span className="mt-2 block break-words font-type text-sm text-ink">{tape.title}</span>
        <span className="mt-2 block text-xs text-plastic-300">
          <ConditionText condition={live.condition} />
        </span>
        {ghost && <span className="mt-2 block font-type text-sm text-plastic-100">Forgotten</span>}
        {due > 0 && <span className="mt-2 block font-lcd text-lcd-green">{due} due</span>}
      </span>
    </Link>
  );

  const drifting = ghost && !reduced;
  const body = drifting ? (
    <motion.div
      animate={{ y: [0, -3, 0] }}
      transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
    >
      {link}
    </motion.div>
  ) : (
    link
  );

  const handlers = {
    onFocus: () => setFocused(true),
    onBlur: () => setFocused(false),
    onMouseEnter: () => setHovered(true),
    onMouseLeave: () => setHovered(false),
  };

  return (
    <div className="relative isolate min-w-0 flex-1" data-testid="shelf-slot" {...handlers}>
      <TapeSpirit condition={spiritCondition} size="sm" />
      {reduced ? (
        <div data-testid="spine-motion" data-lift="0">
          {body}
        </div>
      ) : (
        <motion.div
          data-testid="spine-motion"
          data-lift={active ? 1 : 0}
          animate={active ? { y: -8, scale: 1.04 } : { y: 0, scale: 1 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
          className={active ? "drop-shadow-lg" : ""}
        >
          {body}
        </motion.div>
      )}
    </div>
  );
}

function Plank({ children }: { children?: ReactNode }) {
  return (
    <div data-testid="shelf-plank" className="relative pt-16">
      <div className="flex items-end gap-3 px-3">{children}</div>
      {/* Lighter top face, darker front edge, shadow underneath. Warm brown from palette tokens. */}
      <div
        aria-hidden="true"
        data-testid="plank-top"
        className="relative h-4 border-t-2 border-label-orangeBright/70 bg-label-orangeBright/50"
      >
        <span className="absolute inset-x-0 top-1 h-px bg-plum-950/25" />
        <span className="absolute inset-x-4 top-2 h-px bg-plum-950/20" />
        <span className="absolute inset-x-0 top-3 h-px bg-plum-950/30" />
      </div>
      <div
        aria-hidden="true"
        className="relative h-6 bg-label-orange/40 bg-gradient-to-b from-label-orange/30 to-plum-950 shadow-lg shadow-black/70"
      >
        <span className="absolute inset-x-2 top-2 h-px bg-plum-950/30" />
        <span className="absolute inset-x-6 top-4 h-px bg-plum-950/30" />
      </div>
    </div>
  );
}

export default function TapeShelf() {
  const [tapes, setTapes] = useState<TapeWire[] | null>(null);
  const [failed, setFailed] = useState(false);
  const { virtualNow } = useVirtualClock();
  const frameRef = useRef<HTMLDivElement>(null);
  const [perPlank, setPerPlank] = useState(() =>
    perPlankForWidth(typeof window === "undefined" ? 1280 : window.innerWidth),
  );

  const showFrame = tapes !== null && !failed;
  useEffect(() => {
    if (!showFrame) return;
    const el = frameRef.current;
    const measure = () => setPerPlank(perPlankForWidth(el?.clientWidth || window.innerWidth));
    measure();
    if (!el || typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [showFrame]);

  const load = useCallback(() => {
    setFailed(false);
    setTapes(null);
    listTapes()
      .then(setTapes)
      .catch(() => setFailed(true));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const nowMs = virtualNow();

  return (
    <section aria-labelledby="shelf-heading">
      <h2 id="shelf-heading" className="text-3xl text-label-orangeBright">
        The Shelf
      </h2>
      <p className="mt-2 max-w-prose text-plastic-300">
        Your study tapes live here. Tapes you neglect turn haunted; fully
        forgotten tapes become ghosts.
      </p>

      {failed ? (
        <div role="alert" className="mt-6 text-plastic-100">
          <p>The tape deck did not answer.</p>
          <button
            type="button"
            onClick={load}
            aria-label="Retry loading the shelf"
            className="mt-2 rounded-sm bg-label-orange px-4 py-2 font-type text-plum-950 hover:bg-label-orangeBright"
          >
            Retry
          </button>
        </div>
      ) : tapes === null ? (
        <p role="status" className="mt-6 text-plastic-300">
          Waking up the tape deck…
        </p>
      ) : (
        <div
          ref={frameRef}
          data-testid="shelf-frame"
          className="mt-6 overflow-x-clip rounded-sm border-8 border-label-orange/40 bg-plum-950 p-2 shadow-haunted"
        >
          {tapes.length === 0 ? (
            <Plank>
              <p className="pb-4 text-plastic-300">No tapes yet. Record your first one.</p>
            </Plank>
          ) : (
            layoutShelf(tapes, perPlank).map((row, i) => (
              <Plank key={i}>
                {row.map((t) => (
                  <ShelfSpine key={t.id} tape={t} nowMs={nowMs} />
                ))}
                {/* Keep spines the same width on a partly filled plank. */}
                {Array.from({ length: Math.max(0, perPlank - row.length) }, (_, k) => (
                  <div key={`gap-${k}`} aria-hidden="true" className="min-w-0 flex-1" />
                ))}
              </Plank>
            ))
          )}
        </div>
      )}

      <div className="mt-8">
        <Link
          to="/record"
          aria-label="Record a new tape"
          className="inline-block rounded-sm bg-label-orange px-6 py-3 font-type text-lg text-plum-950 hover:bg-label-orangeBright"
        >
          Record a new tape
        </Link>
      </div>
    </section>
  );
}
