import { useEffect, useMemo, useState } from "react";
import { useReducedMotion } from "../../hooks/useReducedMotion";
import {
  BAT_PATH_COUNT,
  DESKTOP_MIN_WIDTH,
  batsFor,
  nightSkyMotion,
  type Bat,
} from "../../domain/nightSky";

/**
 * Haunted night sky backdrop (Requirement 17). Fixed behind all content, original inline
 * SVG/CSS, Tailwind theme colours only, no text, no image files, ignores pointer events.
 * Only transform and opacity are animated. Animation classes (ns-anim-*) and inline
 * animation styles are applied only when motion is allowed, so under reduced motion the
 * Moon and Graveyard silhouette are drawn at rest and no bats are rendered.
 */

const WIDE_QUERY = `(min-width: ${DESKTOP_MIN_WIDTH}px)`;
/** Fixed seed per bat count class, so a resize never restarts every flight. */
const WIDE_SEED = 1031;
const NARROW_SEED = 2027;
/** Representative widths passed to batsFor for each class. */
const WIDE_WIDTH = DESKTOP_MIN_WIDTH;
const NARROW_WIDTH = DESKTOP_MIN_WIDTH - 1;
const BAT_BASE_PX = 72;

/** One flight lane per path index: start height (vh), direction and vertical swoop (vh). */
const BAT_PATHS: ReadonlyArray<{ top: number; dir: number; swoop: number }> = [
  { top: 8, dir: 1, swoop: 6 },
  { top: 18, dir: -1, swoop: 8 },
  { top: 28, dir: 1, swoop: -7 },
  { top: 12, dir: -1, swoop: -5 },
  { top: 38, dir: 1, swoop: 9 },
  { top: 24, dir: -1, swoop: 4 },
  { top: 4, dir: 1, swoop: 10 },
  { top: 33, dir: -1, swoop: -9 },
].slice(0, BAT_PATH_COUNT);

function batKeyframes(): string {
  return BAT_PATHS.map((p, i) => {
    const from = p.dir > 0 ? -15 : 115;
    const to = p.dir > 0 ? 115 : -15;
    const mid1 = from + (to - from) * 0.33;
    const mid2 = from + (to - from) * 0.66;
    return `@keyframes ns-bat-${i} {
  0%   { transform: translate(${from}vw, 0); }
  33%  { transform: translate(${mid1}vw, ${p.swoop}vh); }
  66%  { transform: translate(${mid2}vw, ${-p.swoop / 2}vh); }
  100% { transform: translate(${to}vw, 0); }
}
.ns-anim-bat-${i} { animation-name: ns-bat-${i}; animation-timing-function: linear; animation-iteration-count: infinite; animation-fill-mode: backwards; }`;
  }).join("\n");
}

const NIGHT_CSS = `
@keyframes ns-halo { 0%, 100% { opacity: 0.4; } 50% { opacity: 1; } }
/* Two steps per cycle: the lights change twice per cycle, kept at or below 8 changes per second. */
@keyframes ns-flicker { 0% { opacity: 1; } 50% { opacity: 0.35; } }
@keyframes ns-fog { from { transform: translateX(0); } to { transform: translateX(240px); } }
@keyframes ns-wing { 0%, 100% { transform: scaleY(1); } 50% { transform: scaleY(0.3); } }
.ns-anim-halo { animation-name: ns-halo; animation-timing-function: ease-in-out; animation-iteration-count: infinite; }
.ns-anim-light { animation-name: ns-flicker; animation-timing-function: step-end; animation-iteration-count: infinite; }
.ns-anim-fog { animation-name: ns-fog; animation-timing-function: ease-in-out; animation-iteration-count: infinite; animation-direction: alternate; }
.ns-anim-wing { animation-name: ns-wing; animation-timing-function: ease-in-out; animation-iteration-count: infinite; transform-box: fill-box; }
.ns-anim-wing-l { transform-origin: 100% 50%; }
.ns-anim-wing-r { transform-origin: 0% 50%; }
${batKeyframes()}
`;

/** Grave lights: x, y, radius, flicker offset (s), colour class. */
const LIGHTS: ReadonlyArray<{ x: number; y: number; r: number; delay: number; cls: string }> = [
  { x: 150, y: 700, r: 5, delay: 0, cls: "fill-label-orange" },
  { x: 330, y: 716, r: 4, delay: 0.11, cls: "fill-condition-worn" },
  { x: 480, y: 690, r: 5, delay: 0.23, cls: "fill-label-orange" },
  { x: 760, y: 704, r: 4, delay: 0.07, cls: "fill-condition-worn" },
  { x: 900, y: 724, r: 5, delay: 0.19, cls: "fill-label-orange" },
  { x: 1120, y: 700, r: 4, delay: 0.31, cls: "fill-condition-worn" },
];

function useMediaQuery(query: string): boolean {
  const read = () =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia(query).matches
      : true;
  const [matches, setMatches] = useState<boolean>(read);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener?.("change", onChange);
    return () => mql.removeEventListener?.("change", onChange);
  }, [query]);
  return matches;
}

function MoonShape({
  cx,
  cy,
  scale = 1,
  haloStyle,
  animate,
}: {
  cx: number;
  cy: number;
  scale?: number;
  haloStyle?: { animationDuration: string };
  animate: boolean;
}) {
  return (
    <g data-testid="night-sky-moon" transform={`translate(${cx} ${cy}) scale(${scale}) translate(${-cx} ${-cy})`}>
      <g data-testid="night-sky-halo" className={animate ? "ns-anim-halo" : undefined} style={haloStyle}>
        <circle cx={cx} cy={cy} r="150" className="fill-label-orangeBright" opacity="0.12" />
        <circle cx={cx} cy={cy} r="110" className="fill-label-orangeBright" opacity="0.22" />
        <circle cx={cx} cy={cy} r="86" className="fill-label-orangeBright" opacity="0.3" />
      </g>
      <circle cx={cx} cy={cy} r="70" className="fill-condition-worn" opacity="0.85" />
      <circle cx={cx - 20} cy={cy - 20} r="12" className="fill-label-orange" opacity="0.35" />
      <circle cx={cx + 22} cy={cy + 20} r="8" className="fill-label-orange" opacity="0.3" />
    </g>
  );
}

function BatShape({ size, animate, flapSec }: { size: number; animate: boolean; flapSec: number }) {
  const flap = animate ? { animationDuration: `${flapSec}s` } : undefined;
  return (
    <svg
      viewBox="0 0 40 20"
      width={BAT_BASE_PX * size}
      height={(BAT_BASE_PX * size) / 2}
      focusable="false"
      className="fill-plum-950 stroke-condition-haunted drop-shadow-spirit-glow"
      strokeWidth="0.6"
    >
      <path
        d="M20 3 L22 7 Q21 10 22 14 L20 17 L18 14 Q19 10 18 7 Z M18.5 3 L19 5 M21.5 3 L21 5"
        className="stroke-condition-haunted"
        strokeWidth="0.6"
      />
      <path
        d="M18 8 Q10 0 0 4 Q5 6 6 10 Q9 8 12 11 Q14 9 18 13 Z"
        className={animate ? "ns-anim-wing ns-anim-wing-l" : undefined}
        style={flap}
      />
      <path
        d="M22 8 Q30 0 40 4 Q35 6 34 10 Q31 8 28 11 Q26 9 22 13 Z"
        className={animate ? "ns-anim-wing ns-anim-wing-r" : undefined}
        style={flap}
      />
    </svg>
  );
}

function BatFlight({ bat, flightFactor, flapSec }: { bat: Bat; flightFactor: number; flapSec: number }) {
  const path = BAT_PATHS[bat.pathIndex % BAT_PATHS.length];
  return (
    <div
      data-testid="night-sky-bat"
      className={`absolute left-0 opacity-80 ns-anim-bat-${bat.pathIndex % BAT_PATHS.length}`}
      style={{
        top: `${path.top}vh`,
        animationDuration: `${bat.speedSec / flightFactor}s`,
        animationDelay: `${bat.delaySec}s`,
      }}
    >
      <BatShape size={bat.size} animate flapSec={flapSec} />
    </div>
  );
}

function Headstone({ x, y, lean, rip }: { x: number; y: number; lean: number; rip?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${lean})`}>
      <path d="M0 0 L3 -62 Q18 -84 38 -62 L40 0 Z" className="fill-plum-950" />
      {rip && (
        // R.I.P. as strokes, not text: R, I, P.
        <path
          d="M9 -48 v14 M9 -48 h6 q4 0 4 4 t-4 4 h-6 M14 -40 l5 6 M22 -48 v14 M27 -48 v14 M27 -48 h5 q3 0 3 3.5 t-3 3.5 h-5"
          className="stroke-plum-800"
          strokeWidth="1.6"
          fill="none"
          strokeLinecap="round"
        />
      )}
    </g>
  );
}

export default function NightSky() {
  const reduced = useReducedMotion();
  const animate = !reduced;
  const motion = nightSkyMotion(reduced);
  const wide = useMediaQuery(WIDE_QUERY);

  const bats = useMemo(
    () => (wide ? batsFor(WIDE_WIDTH, WIDE_SEED) : batsFor(NARROW_WIDTH, NARROW_SEED)),
    [wide],
  );

  const haloStyle = animate ? { animationDuration: `${motion.haloPeriodSec}s` } : undefined;
  const fogStyle = animate ? { animationDuration: `${motion.fogDrift}s` } : undefined;

  return (
    <>
      <div
        data-testid="night-sky"
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 isolate overflow-hidden"
        style={{ pointerEvents: "none" }}
      >

        {/* Sky: plum gradient, dimmed so text contrast is preserved. The moon and bats are not dimmed. */}
        <div className="absolute inset-0 bg-gradient-to-b from-plum-950 via-plum-900 to-plum-800 opacity-60" />

        {wide ? (
          <svg
            className="absolute inset-0 h-full w-full"
            viewBox="0 0 1200 800"
            preserveAspectRatio="xMidYMax slice"
            focusable="false"
          >
            <MoonShape cx={900} cy={170} haloStyle={haloStyle} animate={animate} />
          </svg>
        ) : (
          // Phones: a smaller moon (about 60%) at the top right, below the header, never cropped.
          <svg
            className="absolute right-2 top-16 h-40 w-40"
            viewBox="0 0 320 320"
            focusable="false"
          >
            <MoonShape cx={160} cy={160} scale={0.6} haloStyle={haloStyle} animate={animate} />
          </svg>
        )}

        {/* Bats sit between the Moon and the Graveyard. Omitted under reduced motion. */}
        {animate &&
          bats.map((bat) => (
            <BatFlight key={bat.id} bat={bat} flightFactor={motion.batFlight} flapSec={motion.wingFlap} />
          ))}

        <svg
          className="absolute inset-0 h-full w-full opacity-60"
          viewBox="0 0 1200 800"
          preserveAspectRatio="xMidYMax slice"
          focusable="false"
        >
          <g data-testid="night-sky-graveyard">
            {/* Rolling hills */}
            <path d="M0 640 Q200 570 420 625 T800 615 T1200 600 V800 H0 Z" className="fill-plum-800" />
            <path d="M0 690 Q300 640 600 695 T1200 680 V800 H0 Z" className="fill-plum-900" />

            {/* Twisted dead tree */}
            <g className="stroke-plum-950" fill="none" strokeLinecap="round">
              <path d="M1060 700 Q1050 640 1068 590 Q1078 550 1060 510" strokeWidth="14" />
              <path d="M1066 580 Q1030 560 1000 520 M1062 530 Q1090 500 1110 470 M1058 520 Q1040 490 1046 450 M1000 520 Q990 500 970 498" strokeWidth="6" />
            </g>

            {/* Crooked R.I.P. headstones */}
            <Headstone x={80} y={690} lean={-6} rip />
            <Headstone x={200} y={700} lean={5} />
            <Headstone x={360} y={696} lean={-4} rip />
            <Headstone x={780} y={700} lean={7} rip />
            <Headstone x={920} y={712} lean={-8} />

            {/* Leaning cross */}
            <g transform="translate(270 706) rotate(14)" className="fill-plum-950">
              <rect x="-5" y="-90" width="10" height="90" />
              <rect x="-24" y="-70" width="48" height="9" />
            </g>

            {/* Iron gate */}
            <g className="stroke-plum-950" fill="none" strokeWidth="5" strokeLinecap="round">
              <path d="M520 716 V610 M700 716 V610 M520 640 H700 M520 690 H700" />
              <path d="M544 690 V622 M568 690 V616 M592 690 V612 M616 690 V612 M640 690 V616 M664 690 V622 M676 690 V626" strokeWidth="3" />
              <path d="M520 610 l4 -16 l4 16 M700 610 l4 -16 l4 16" strokeWidth="3" />
            </g>

            {/* Foreground ground */}
            <path d="M0 740 Q300 710 600 740 T1200 735 V800 H0 Z" className="fill-plum-950" />
          </g>

          {/* Grave lights */}
          <g data-testid="night-sky-lights">
            {LIGHTS.map((l, i) => (
              <circle
                key={i}
                data-testid="night-sky-light"
                cx={l.x}
                cy={l.y}
                r={l.r}
                className={`${l.cls}${animate ? " ns-anim-light" : ""}`}
                style={
                  animate
                    ? { animationDuration: `${1 / motion.lightFlickerHz}s`, animationDelay: `${l.delay}s` }
                    : undefined
                }
              />
            ))}
          </g>

          {/* Fog drifting over the graveyard */}
          <g
            data-testid="night-sky-fog"
            className={animate ? "ns-anim-fog" : undefined}
            style={fogStyle}
          >
            <ellipse cx="200" cy="715" rx="420" ry="26" className="fill-plastic-300" opacity="0.18" />
            <ellipse cx="760" cy="735" rx="480" ry="30" className="fill-plastic-300" opacity="0.15" />
            <ellipse cx="1100" cy="705" rx="360" ry="22" className="fill-plastic-300" opacity="0.14" />
          </g>
        </svg>
      </div>
      {/* Keyframes live in a sibling after the root, so the root itself holds no text. */}
      <style>{NIGHT_CSS}</style>
    </>
  );
}
