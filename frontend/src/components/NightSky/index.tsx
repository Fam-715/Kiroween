import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useReducedMotion } from "../../hooks/useReducedMotion";
import { DESKTOP_MIN_WIDTH, nightSkyMotion } from "../../domain/nightSky";

/**
 * Haunted night sky backdrop (Requirement 17). Fixed behind all content, original inline
 * SVG/CSS, Tailwind theme colours only, no text, no image files, ignores pointer events.
 * Only transform and opacity are animated. Animation classes (ns-anim-*) and inline
 * animation styles are applied only when motion is allowed, so under reduced motion the
 * Moon and Graveyard silhouette are drawn at rest.
 */

const WIDE_QUERY = `(min-width: ${DESKTOP_MIN_WIDTH}px)`;

const NIGHT_CSS = `
@keyframes ns-halo { 0%, 100% { opacity: 0.4; } 50% { opacity: 1; } }
/* Two steps per cycle: the lights change twice per cycle, kept at or below 8 changes per second. */
@keyframes ns-flicker { 0% { opacity: 1; } 50% { opacity: 0.35; } }
@keyframes ns-fog { from { transform: translateX(0); } to { transform: translateX(240px); } }
.ns-anim-halo { animation-name: ns-halo; animation-timing-function: ease-in-out; animation-iteration-count: infinite; }
.ns-anim-light { animation-name: ns-flicker; animation-timing-function: step-end; animation-iteration-count: infinite; }
.ns-anim-fog { animation-name: ns-fog; animation-timing-function: ease-in-out; animation-iteration-count: infinite; animation-direction: alternate; }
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

        {/* Sky: plum gradient, dimmed so text contrast is preserved. The moon is not dimmed. */}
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
