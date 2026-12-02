import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useReducedMotion } from "../../hooks/useReducedMotion";
import { useViewportHeight } from "../../hooks/useViewportHeight";
import {
  DESKTOP_MIN_WIDTH,
  HEADER_HEIGHT_PX,
  SWING_ANGLE_DEG,
  SWING_BOTTOM_CLEARANCE_PX,
  SWING_GHOST_CYCLE_SEC,
  SWING_GHOST_MAX_OPACITY,
  SWING_MIN_WIDTH,
  NIGHT_SKY_CYCLE_SEC,
  TREE_OUTLINE_MAX_OPACITY,
  keyframesToCss,
  lampHaloDiameter,
  nightSkyKeyframes,
  nightSkyMotion,
  swingCssDurationSec,
  swingEnabled,
  swingGhostEnabled,
  treeVariant,
} from "../../domain/nightSky";

/**
 * Haunted night sky backdrop (Requirement 17). Fixed behind all content, original inline
 * SVG/CSS, Tailwind theme colours only, no text, no image files, ignores pointer events.
 * Only transform and opacity are animated. Animation classes (ns-anim-*) and inline
 * animation styles are applied only when motion is allowed, so under reduced motion the
 * Moon and Graveyard silhouette are drawn at rest.
 */

const WIDE_QUERY = `(min-width: ${DESKTOP_MIN_WIDTH}px)`;
const SWING_QUERY = `(min-width: ${SWING_MIN_WIDTH}px)`;

// Ghost keyframes: 0 for 0-10%, fade in to 20%, hold to 40%, fade out to 50%, then 0 (opacity only).
const NIGHT_CSS = `
@keyframes ns-swing { from { transform: rotate(-${SWING_ANGLE_DEG}deg); } to { transform: rotate(${SWING_ANGLE_DEG}deg); } }
@keyframes ns-swing-ghost { 0%, 10% { opacity: 0; } 20%, 40% { opacity: ${SWING_GHOST_MAX_OPACITY}; } 50%, 100% { opacity: 0; } }
.ns-anim-swing { animation-name: ns-swing; animation-timing-function: ease-in-out; animation-iteration-count: infinite; animation-direction: alternate; }
.ns-anim-swing-ghost { animation-name: ns-swing-ghost; animation-timing-function: linear; animation-iteration-count: infinite; }
@keyframes ns-halo { 0%, 100% { opacity: 0.4; } 50% { opacity: 1; } }
/* Two steps per cycle: the lights change twice per cycle, kept at or below 8 changes per second. */
@keyframes ns-flicker { 0% { opacity: 1; } 50% { opacity: 0.35; } }
@keyframes ns-fog { from { transform: translateX(0); } to { transform: translateX(240px); } }
.ns-anim-halo { animation-name: ns-halo; animation-timing-function: ease-in-out; animation-iteration-count: infinite; }
.ns-anim-light { animation-name: ns-flicker; animation-timing-function: step-end; animation-iteration-count: infinite; }
.ns-anim-fog { animation-name: ns-fog; animation-timing-function: ease-in-out; animation-iteration-count: infinite; animation-direction: alternate; }
${keyframesToCss("ns-lamp", nightSkyKeyframes().lamp)}
.ns-anim-lamp { animation-name: ns-lamp; animation-timing-function: linear; animation-iteration-count: infinite; }
${keyframesToCss("ns-bolt-left", nightSkyKeyframes().leftBolt)}
${keyframesToCss("ns-bolt-right", nightSkyKeyframes().rightBolt)}
.ns-anim-bolt-left { animation-name: ns-bolt-left; animation-timing-function: linear; animation-iteration-count: infinite; }
.ns-anim-bolt-right { animation-name: ns-bolt-right; animation-timing-function: linear; animation-iteration-count: infinite; }
`;

/** Lamp post position in the Right tree viewBox (unmirrored), under the large branch. */
const LAMP = { x: 40, headY: 294, topY: 300 };

/** Lamp post, Lamp light and fixed-size halo (17.28 to 17.35). Only `opacity` animates. */
function LampScene({ animate, haloDiameter }: { animate: boolean; haloDiameter: number }) {
  return (
    <g data-testid="night-sky-lamp" aria-hidden="true" pointerEvents="none">
      <path
        data-testid="night-sky-lamp-post"
        d={`M${LAMP.x - 3} 520 L${LAMP.x - 1.5} ${LAMP.topY + 4} L${LAMP.x - 4} ${LAMP.topY} L${LAMP.x + 4} ${LAMP.topY} L${LAMP.x + 1.5} ${LAMP.topY + 4} L${LAMP.x + 3} 520 Z`}
        className="fill-plum-950 stroke-condition-haunted"
        strokeWidth={1}
        strokeOpacity={TREE_OUTLINE_MAX_OPACITY}
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
      />
      <g
        data-testid="night-sky-lamp-glow"
        className={animate ? "ns-anim-lamp" : undefined}
        style={animate ? { animationDuration: `${NIGHT_SKY_CYCLE_SEC}s` } : undefined}
      >
        <circle
          data-testid="night-sky-lamp-halo"
          cx={LAMP.x}
          cy={LAMP.headY}
          r={haloDiameter / 2}
          className="fill-condition-worn"
          opacity="0.25"
        />
        <circle data-testid="night-sky-lamp-light" cx={LAMP.x} cy={LAMP.headY} r="3" className="fill-condition-worn" />
      </g>
    </g>
  );
}

/**
 * One thin jagged Lightning bolt (17.37 to 17.40), drawn first so it sits behind the tree.
 * Opacity only, on the shared 40 s cycle. Small relative to the gutter, no glow or filter.
 */
function Bolt({ side }: { side: "left" | "right" }) {
  return (
    <g
      data-testid={`night-sky-bolt-${side}`}
      aria-hidden="true"
      pointerEvents="none"
      className={`ns-anim-bolt-${side}`}
      style={{ animationDuration: `${NIGHT_SKY_CYCLE_SEC}s`, opacity: 0 }}
    >
      <path
        d="M70 20 L56 70 L72 78 L52 140 L68 146 L46 210"
        className="stroke-plastic-100"
        fill="none"
        strokeWidth={2}
        strokeLinejoin="miter"
        strokeLinecap="butt"
        vectorEffect="non-scaling-stroke"
      />
    </g>
  );
}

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

/** Swing rope pivot on the Left tree's branch, in tree viewBox units. */
const PIVOT = { x: 84, y: 204 };

const TREE_PATH =
  "M4 520 C14 512 17 492 17 462 C17 424 13 388 16 348 C18 300 15 250 16 214 " +
  "C14 206 8 198 5 190 L4 170 L9 186 Q14 194 20 200 " +
  "C20 186 16 170 18 154 C14 146 9 134 7 118 L6 100 L12 114 Q17 126 22 134 " +
  "C24 120 26 104 28 90 C29 74 31 56 34 40 C36 28 34 16 38 6 L41 24 L50 10 Q45 26 41 40 " +
  "C42 56 44 72 44 88 C58 84 76 80 88 66 L86 50 L94 60 L110 46 Q100 68 92 78 Q76 98 46 104 " +
  "C46 120 44 140 44 160 C60 168 78 176 92 172 L100 168 L104 152 L110 168 Q116 168 122 176 " +
  "Q104 194 84 204 Q62 214 42 218 " +
  "C41 236 38 262 39 290 C40 318 41 340 40 372 C40 420 42 450 44 480 C46 504 54 514 64 520 Z";

/** Tall narrow dead tree in a 128x520 viewBox; the trunk ends on the bottom edge. */
function TreeShape({ outline }: { outline: boolean }) {
  const common = outline
    ? {
        className: "fill-plum-950 stroke-condition-haunted",
        strokeWidth: 1,
        strokeOpacity: TREE_OUTLINE_MAX_OPACITY,
        vectorEffect: "non-scaling-stroke" as const,
        strokeLinejoin: "round" as const,
      }
    : { className: "fill-plum-950" };
  return (
    // One continuous closed path: root flare, curved trunk, crown prongs, crooked branches
    // and twigs, so the outline has no joins. Between y 204 and 340 the trunk stays within
    // x 14..42. The big branch's underside passes through the Swing pivot at (84, 204).
    <path {...common} d={TREE_PATH} />
  );
}

function SwingScene({ animate, ghost }: { animate: boolean; ghost: boolean }) {
  const swingStyle = {
    transformOrigin: `${PIVOT.x}px ${PIVOT.y}px`,
    ...(animate
      ? { animationDuration: `${swingCssDurationSec()}s`, animationDirection: "alternate" as const }
      : {}),
  };
  return (
    <g data-testid="night-sky-swing" className={animate ? "ns-anim-swing" : undefined} style={swingStyle}>
      {/* Ropes (about 126 long) and seat: plastic-500 at 0.7, set per element so the ghost is not dimmed. */}
      <path
        data-testid="night-sky-swing-ropes"
        d={`M${PIVOT.x} ${PIVOT.y} L74 330 M${PIVOT.x} ${PIVOT.y} L94 330`}
        className="stroke-plastic-500"
        strokeWidth="2.2"
        fill="none"
        strokeLinecap="round"
        opacity="0.7"
      />
      <rect x="70" y="330" width="28" height="6" rx="2" className="fill-plastic-500" opacity="0.7" />
      {ghost && (
        <g
          data-testid="night-sky-swing-ghost"
          className="ns-anim-swing-ghost"
          style={{ animationDuration: `${SWING_GHOST_CYCLE_SEC}s`, opacity: 0 }}
        >
          <path d="M72 330 V306 Q72 286 84 286 Q96 286 96 306 V330 L91 325 L84 331 L77 325 Z" className="fill-plastic-100" />
          <circle cx="79" cy="304" r="2" className="fill-plum-950" />
          <circle cx="89" cy="304" r="2" className="fill-plum-950" />
        </g>
      )}
    </g>
  );
}

export default function NightSky() {
  const reduced = useReducedMotion();
  const animate = !reduced;
  const motion = nightSkyMotion(reduced);
  const wide = useMediaQuery(WIDE_QUERY);
  const swingWide = useMediaQuery(SWING_QUERY);
  const height = useViewportHeight();
  // Width is read from the same media queries as the rest of the layout.
  const width = swingWide ? SWING_MIN_WIDTH : wide ? DESKTOP_MIN_WIDTH : 0;
  const variant = treeVariant(width, height);
  const showSwing = swingEnabled(width, height);
  const showBolt = showSwing && animate;
  const showGhost = swingGhostEnabled(width, height, reduced);
  const boxStyle = {
    top: `${HEADER_HEIGHT_PX}px`,
    // An SVG with auto height ignores "bottom", so the height is explicit.
    height: `calc(100% - ${HEADER_HEIGHT_PX + SWING_BOTTOM_CLEARANCE_PX}px)`,
    width: "calc((100% - 64rem) / 2)",
  };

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

        <div data-testid="night-sky-dimmed" className="absolute inset-0 opacity-60">
        <svg
          className="absolute inset-0 h-full w-full"
          viewBox="0 0 1200 800"
          preserveAspectRatio="xMidYMax slice"
          focusable="false"
        >
          <g data-testid="night-sky-graveyard">
            {/* Rolling hills */}
            <path d="M0 640 Q200 570 420 625 T800 615 T1200 600 V800 H0 Z" className="fill-plum-800" />
            <path d="M0 690 Q300 640 600 695 T1200 680 V800 H0 Z" className="fill-plum-900" />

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

        {/* Below 1280 px the trees sit in the dimmed layer, plain, with no outline, Swing or ghost. */}
        {(variant === "plain" || variant === "small-left") && (
          <svg
            data-testid="night-sky-tree-left"
            className={`absolute bottom-0 left-0 ${variant === "small-left" ? "h-2/5 w-24" : "h-3/5 w-32"}`}
            viewBox="0 0 128 520"
            preserveAspectRatio="xMinYMax meet"
            focusable="false"
          >
            <TreeShape outline={false} />
          </svg>
        )}
        {variant === "plain" && (
          <svg
            data-testid="night-sky-tree-right"
            className="absolute bottom-0 right-0 h-3/5 w-32"
            viewBox="0 0 128 520"
            preserveAspectRatio="xMaxYMax meet"
            focusable="false"
          >
            <g transform="translate(128 0) scale(-1 1)">
              <TreeShape outline={false} />
            </g>
          </svg>
        )}
        </div>

        {/* 1280 px and wider: trees in the side gutters, outside the dimmed layer. */}
        {variant === "outlined" && (
          <>
            <svg
              data-testid="night-sky-tree-left"
              className="absolute left-0"
              style={boxStyle}
              viewBox="0 0 128 520"
              preserveAspectRatio="xMinYMax meet"
              focusable="false"
            >
              {showBolt && <Bolt side="left" />}
              <TreeShape outline />
              {showSwing && <SwingScene animate={animate} ghost={showGhost} />}
            </svg>
            <svg
              data-testid="night-sky-tree-right"
              className="absolute right-0"
              style={boxStyle}
              viewBox="0 0 128 520"
              preserveAspectRatio="xMaxYMax meet"
              focusable="false"
            >
              {showBolt && <Bolt side="right" />}
              <g transform="translate(128 0) scale(-1 1)">
                <TreeShape outline />
              </g>
              {showSwing && <LampScene animate={animate} haloDiameter={lampHaloDiameter(height)} />}
            </svg>
          </>
        )}
      </div>
      {/* Keyframes live in a sibling after the root, so the root itself holds no text. */}
      <style>{NIGHT_CSS}</style>
    </>
  );
}
