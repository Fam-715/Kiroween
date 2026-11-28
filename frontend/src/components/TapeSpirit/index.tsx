import { motion } from "framer-motion";
import { figureFor } from "../../domain/haunting";
import type { Condition } from "../../domain/strength";
import { useReducedMotion } from "../../hooks/useReducedMotion";

interface Props {
  condition: Condition;
  size?: "sm" | "lg";
}

/**
 * A figure that lurks behind a tape: a ghost for Haunted, a Reaper for Dead, nothing otherwise.
 * Decorative only: no text, hidden from assistive tech. The parent sets the stacking context.
 */
export default function TapeSpirit({ condition, size = "lg" }: Props) {
  const reduced = useReducedMotion();
  const figure = figureFor(condition);
  if (figure === "none") return null;

  const sm = size === "sm";
  // About 1.3x the previous size. The eyes sit near 45% of the figure height, so the top offset
  // is more than that: head and eyes clear the parent's top edge, and the right offset pushes
  // the hem out beside the right edge, so the figure peeks out of the top-right corner.
  // Below 640 px the offsets and the lg size are smaller (about 0.7x) so the figure never widens the page.
  const box = sm
    ? "h-[8.5rem] w-[6.8rem] drop-shadow-spirit-glow"
    : "h-[12rem] w-[9.5rem] sm:h-[17rem] sm:w-[13.6rem] drop-shadow-spirit-glow";
  const ghostPos = sm ? "-top-10 -right-2 sm:-top-16 sm:-right-10" : "-top-20 -right-4 sm:-top-32 sm:-right-24";
  const reaperPos = ghostPos;

  if (figure === "ghost") {
    return (
      <div
        aria-hidden="true"
        data-testid="tape-spirit"
        data-figure="ghost"
        className={`pointer-events-none absolute -z-10 ${ghostPos}`}
      >
        <motion.div
          data-testid="spirit-motion"
          data-drift={reduced ? 0 : 10}
          data-sway={reduced ? 0 : 6}
          className={box}
          animate={reduced ? { y: 0, rotate: 0 } : { y: [0, -10, 0], rotate: [-6, 6, -6] }}
          transition={reduced ? { duration: 0 } : { duration: 4, repeat: Infinity, ease: "easeInOut" }}
        >
          <svg viewBox="0 0 64 80" className="h-full w-full" focusable="false">
            <path
              d="M8 80 V30 C8 12 20 4 32 4 C44 4 56 12 56 30 V80 L48 72 L40 80 L32 72 L24 80 L16 72 Z"
              className="fill-plastic-100 stroke-condition-haunted"
              strokeWidth={2}
              opacity={0.85}
            />
            <ellipse cx={24} cy={28} rx={5} ry={7} className="fill-plum-950" />
            <ellipse cx={40} cy={28} rx={5} ry={7} className="fill-plum-950" />
          </svg>
        </motion.div>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      data-testid="tape-spirit"
      data-figure="reaper"
      className={`pointer-events-none absolute -z-10 ${reaperPos}`}
    >
      <motion.div
        data-testid="spirit-motion"
        data-drift={reduced ? 0 : 6}
        data-sway={0}
        className={box}
        animate={reduced ? { y: 0 } : { y: [6, -6, 6] }}
        transition={reduced ? { duration: 0 } : { duration: 5, repeat: Infinity, ease: "easeInOut" }}
      >
        <svg viewBox="0 0 80 100" className="h-full w-full" focusable="false">
          <path d="M60 4 V96" className="stroke-condition-haunted" strokeWidth={3} fill="none" />
          <path
            d="M60 6 C74 6 78 16 74 24 C70 16 66 14 60 14 Z"
            className="fill-plastic-300 stroke-condition-haunted"
            strokeWidth={1}
          />
          <path
            d="M10 100 L16 40 C16 20 26 10 36 10 C46 10 52 20 52 40 L58 100 Z"
            className="fill-void stroke-condition-haunted"
            strokeWidth={2}
          />
          <ellipse cx={34} cy={36} rx={9} ry={11} className="fill-plum-950" />
        </svg>
      </motion.div>
    </div>
  );
}
