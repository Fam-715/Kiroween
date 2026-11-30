import { useEffect, useState } from "react";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useReducedMotion } from "../../hooks/useReducedMotion";

/** At this width and above the right group gets its second candle (4 candles, 2 pumpkins in total). */
const WIDE_QUERY = "(min-width: 640px)";

/**
 * Decorative spooky strip at the very bottom of the page, in normal flow after the footer (Requirement 16).
 * Original inline SVG, Tailwind theme colours only, no text, ignores pointer events.
 * Animation class names are applied only when motion is allowed, so under reduced
 * motion the markup is identical but every element sits at its rest frame.
 */

/** Strip height lives here. The strip sits in normal flow at the bottom of the page. */
const DECOR_CSS = `
:root { --decor-h: 64px; }
@media (max-width: 639px) { :root { --decor-h: 40px; } }
/* Flame flicker: two steps per 0.4 s cycle, i.e. 5 changes per second, below the 8 Hz cap. */
@keyframes decor-flicker {
  0%   { opacity: 1;    transform: scaleY(1); }
  50%  { opacity: 0.7;  transform: scaleY(0.85); }
}
@keyframes decor-pulse {
  0%, 100% { opacity: 0.9; }
  50%      { opacity: 0.45; }
}
@keyframes decor-crawl {
  from { transform: translate(42px, 22px); }
  to   { transform: translate(14px, 50px); }
}
.decor-flicker { animation: decor-flicker 0.4s step-end infinite; transform-box: fill-box; transform-origin: 50% 100%; }
.decor-pulse   { animation: decor-pulse 4s ease-in-out infinite; }
.decor-crawl   { animation: decor-crawl 3s linear forwards; }
`;

const CRAWL_MS = 3000;
const MIN_WAIT_MS = 8000;
const MAX_WAIT_MS = 20000;

function randomWait(): number {
  return MIN_WAIT_MS + Math.random() * (MAX_WAIT_MS - MIN_WAIT_MS);
}

function Web({ flip, spider, crawling }: { flip?: boolean; spider?: boolean; crawling?: boolean }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={`h-full w-auto shrink-0 ${flip ? "-scale-x-100" : ""}`}
      focusable="false"
    >
      <g className="stroke-condition-haunted" fill="none" strokeWidth="1.2" opacity="0.85">
        <path d="M0 64 L64 64" />
        <path d="M0 64 L52 12" />
        <path d="M0 64 L24 2" />
        <path d="M0 64 L0 0" />
        <path d="M0 44 Q8 44 17 47 Q19 56 21 64" />
        <path d="M0 26 Q10 28 30 34 Q36 50 42 64" />
        <path d="M0 8 Q12 14 40 20 Q52 40 60 64" />
      </g>
      {spider && (
        <g className={crawling ? "decor-crawl" : undefined} transform={crawling ? undefined : "translate(28 36)"}>
          {/* Silk thread: runs up from the spider past the top edge (clipped by the svg), so it follows the crawl. */}
          <path d="M0 -80 L0 0" className="stroke-plastic-300" strokeWidth="1" fill="none" opacity="0.9" />
          <g className="stroke-plastic-300" strokeWidth="1.4" fill="none" strokeLinecap="round">
            <path d="M-3 -2 L-8 -8 M-4 0 L-11 -1 M-4 2 L-9 8 M-2 4 L-5 10 M3 -2 L8 -8 M4 0 L11 -1 M4 2 L9 8 M2 4 L5 10" />
          </g>
          <circle r="4" className="fill-plastic-300" />
          <circle cy="-4.5" r="2.6" className="fill-plastic-500" />
        </g>
      )}
    </svg>
  );
}

/** Candle with a given wax height (short/medium/tall) in a 24x64 box. */
function Candle({ animate, delay, height }: { animate: boolean; delay: number; height: number }) {
  const top = 64 - height;
  return (
    <svg viewBox="0 0 24 64" className="h-full w-auto shrink-0 overflow-visible" focusable="false">
      <circle cx="12" cy={top - 12} r="18" className={`fill-label-orangeBright ${animate ? "decor-pulse" : ""}`} opacity="0.22" />
      <rect x="6" y={top} width="12" height={height} rx="1.5" className="fill-plastic-100" />
      <rect x="6" y={top} width="12" height="4" className="fill-plastic-300" />
      <rect x="11.4" y={top - 4} width="1.2" height="5" className="fill-plum-800" />
      <g transform={`translate(12 ${top - 3})`}>
        <path
          d="M0 -26 C8 -16 8 -7 0 0 C-8 -7 -8 -16 0 -26 Z"
          className={`fill-label-orange ${animate ? "decor-flicker" : ""}`}
          style={animate ? { animationDelay: `${delay}s` } : undefined}
        />
        <path d="M0 -14 C4 -9 4 -4 0 0 C-4 -4 -4 -9 0 -14 Z" className="fill-condition-worn" />
      </g>
    </svg>
  );
}

function Pumpkin({ animate }: { animate: boolean }) {
  return (
    <svg viewBox="0 0 62 48" className="h-full w-auto shrink-0" focusable="false">
      <ellipse cx="31" cy="30" rx="26" ry="17" className={`fill-condition-worn ${animate ? "decor-pulse" : ""}`} opacity="0.3" />
      <ellipse cx="31" cy="30" rx="24" ry="15" className="fill-label-orange" />
      <path d="M31 16 C22 20 20 40 31 44 C42 40 40 20 31 16 Z" className="fill-label-orange stroke-plum-800" strokeWidth="1" />
      <path d="M17 18 C11 24 11 38 17 43 M45 18 C51 24 51 38 45 43" className="stroke-plum-800" strokeWidth="1" fill="none" />
      <rect x="29" y="9" width="4" height="8" rx="1" className="fill-plum-800" />
      <g className="fill-condition-worn">
        <path d="M16 25 L26 26 L20 33 Z" />
        <path d="M46 25 L36 26 L42 33 Z" />
        <path d="M17 36 L21 34 L25 37 L29 34 L33 37 L37 34 L41 37 L45 36 L41 41 L31 39 L21 41 Z" />
      </g>
    </svg>
  );
}

export default function SpookyDecor() {
  const reduced = useReducedMotion();
  const animate = !reduced;
  const wide = useMediaQuery(WIDE_QUERY);
  const [crawling, setCrawling] = useState(false);

  // Spider: wait a random 8-20 s, crawl for 3 s, then pick a new random wait.
  useEffect(() => {
    if (!animate) {
      setCrawling(false);
      return;
    }
    const id = window.setTimeout(
      () => setCrawling((c) => !c),
      crawling ? CRAWL_MS : randomWait(),
    );
    return () => window.clearTimeout(id);
  }, [animate, crawling]);

  return (
    <>
      <style>{DECOR_CSS}</style>
      <div
        data-testid="spooky-decor"
        aria-hidden="true"
        className="relative flex w-full shrink-0 items-end justify-between overflow-hidden"
        style={{ height: "var(--decor-h)", pointerEvents: "none" }}
      >
        {/* Bottom-left group: web (with spider) on the outer edge. The middle of the strip stays empty. */}
        <div data-testid="decor-left" className="flex h-full shrink-0 items-end gap-1">
          <Web spider crawling={animate && crawling} />
          <Candle animate={animate} delay={0} height={16} />
          <Pumpkin animate={animate} />
          <Candle animate={animate} delay={0.13} height={32} />
        </div>
        {/* Bottom-right group: web on the outer (right) edge. */}
        <div data-testid="decor-right" className="flex h-full shrink-0 items-end gap-1">
          {wide && <Candle animate={animate} delay={0.27} height={24} />}
          <Pumpkin animate={animate} />
          <Candle animate={animate} delay={0.07} height={20} />
          <Web flip />
        </div>
      </div>
    </>
  );
}
