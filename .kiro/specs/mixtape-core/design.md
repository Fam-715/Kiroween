# Design Document

## Overview

A React single-page app talks to a FastAPI backend over JSON. All business rules (side
capacity, adjacency, recall scoring, memory decay, stability updates, virtual time) live in
pure domain modules so they can be property-tested. The frontend runs the focus timer, the
recording and the audio locally. It reports session events and recalls to the backend, which
is the source of truth for scores, stability and strength.

The user's voice never leaves the browser: audio is stored in IndexedDB. Only the recall
text is sent to the backend, which scores it and does not store it.

```
Browser (React)                                  Backend (FastAPI)
┌───────────────────────────────┐                ┌────────────────────────────┐
│ Recorder ─┐                   │  REST + JSON   │ api/tapes.py               │
│ Player ───┤                   │───────────────▶│ api/sessions.py            │
│ RecallPanel ─ api client ─────┤  X-Listener-Id │ api/recalls.py             │
│ Shelf / JCard ┘               │                │ api/settings.py            │
│ useTapePlayer (timestamps)    │                │   │                        │
│ useRecall (MediaRecorder,     │                │ domain/ schedule, strength,│
│   Web Speech, typing)         │                │   recall, clock, sample    │
│ audio/ engine, recordingStore │                │ SQLite (SQLModel)          │
│   (IndexedDB), decayedPlayback│                └────────────────────────────┘
│ domain/ strength, clock,      │
│   effects (mirrors)           │
└───────────────────────────────┘
```

## Data model (SQLModel)

```text
Listener
  listener_id: UUID (pk)
  demo_mode: bool (default false)
  time_scale: int (1 or 1440, default 1)
  clock_anchor_real: datetime
  clock_anchor_virtual: datetime

Tape
  id: UUID (pk)
  listener_id: UUID (indexed)
  title: str (1–60)
  length: Literal["C60", "C90", "C120"]
  created_at: datetime
  is_sample: bool (default false)

TapeItem
  id: UUID (pk)
  tape_id: UUID (fk Tape, cascade delete)
  side: Literal["A", "B"]
  position: int (0-based order within side)
  kind: Literal["track", "interlude"]
  name: str | None (topic; required for track)
  minutes: int
  key_terms: list[str] | None (JSON; 3–5 terms for a track)
  base_strength: int | None (0–100; None = unrecorded)
  stability_days: float (default 1.0; tracks only)
  last_reviewed_at: datetime | None (virtual time)
  review_count: int (default 0)

Recall
  id: UUID (pk)
  track_id: UUID (fk TapeItem, cascade delete)
  client_event_id: UUID (unique per track; duplicates are ignored)
  at: datetime (virtual time)
  source: Literal["speech", "typed"]
  score: float (0–1)
  matched_terms: list[str]
  missed_terms: list[str]
  strength_before: int | None
  strength_after: int
  stability_before: float
  stability_after: float
  (the recall text is NOT stored)

Session
  id: UUID (pk)
  tape_id: UUID (fk Tape, cascade delete)
  started_at: datetime (real time)
  ended_at: datetime | None
  abandoned: bool (default false; set by the stop endpoint)
  stop_penalty: list[{track_id, stability_before, stability_after}] (saved by the stop endpoint)

SessionEvent
  id: UUID (pk)
  session_id: UUID (fk Session, cascade delete)
  item_id: UUID (fk TapeItem) | None
  client_event_id: UUID (unique per session; duplicates are ignored)
  type: Literal["complete", "skip"]
  at: datetime (real time)
  penalty: list[{track_id, stability_before, stability_after}]
```

Side capacity in minutes: `C60 → 30`, `C90 → 45`, `C120 → 60`. Memory timestamps use virtual
time. Session timestamps use real time.

## Domain modules (backend, pure, no I/O)

### `domain/schedule.py`
- `side_capacity(length) -> int` (C60=30, C90=45, C120=60)
- `min_track_minutes(demo_mode) -> int` (10, or 1 in Demo mode)
- `remaining_minutes(items, length) -> int`: side capacity minus the sum of item durations (negative when over capacity)
- `validate_side(items, demo_mode, unchanged_ids=frozenset(), *, length, side=None) -> list[RuleViolation]`: `length` is the tape length, needed for the capacity rule. `side` ("A" or "B") only labels the violations. Rules: total ≤ capacity, no adjacent tracks, track durations 10–50 (1–50 in Demo mode), interlude durations 3–15, track names 1–40 characters, 3–5 unique (ignoring case) key terms of 1–40 characters. A track in `unchanged_ids` (same id and same minutes as the saved tape) is exempt from the 10-minute minimum, so a tape saved in Demo mode can still be edited after Demo mode is turned off. It must still be at most 50 minutes.
- `validate_tape(tape, demo_mode, unchanged_ids=frozenset()) -> list[RuleViolation]`: checks title 1–60 characters and length C60/C90/C120, then calls `validate_side` for each side with `length=tape.length` and `side="A"`/`"B"`. Sides are validated independently, so the last track on Side A and the first on Side B are not adjacent. It also returns a `no_tracks` violation (`side` null, message "Add at least one track") when neither side contains a track (interludes do not count). The frontend `validateTape` mirrors this rule. The Recorder shows its errors only after the user has edited the related field or pressed Save once, so the layout does not jump on load.
- `RuleViolation(rule, side, message)`, `Item(kind, minutes, id, name, key_terms)` and `Tape(title, length, side_a, side_b)` are frozen dataclasses.

### `domain/strength.py`
```python
S_INITIAL = 1.0; S_MIN = 0.25; S_MAX = 60.0     # days
PASS_SCORE = 0.6
DUE_STRENGTH = 70.0                              # unrounded strength at or below = due
ELIGIBLE_RATIO = 0.9                             # stability may rise only if ratio <= 0.9
PENALTY = {"skip_interlude": 0.9, "skip_track": 0.95, "abandon": 0.8}

def decay_ratio(elapsed_days: float, s: float) -> float        # exp(-max(0, Δ)/S)
def strength_at(base: int, s: float, elapsed_days: float) -> int   # round half up, 0–100
def condition(strength: int) -> Condition      # Mint/Worn/Warped/Haunted/Dead
def stability_factor(score: float) -> float
def review(mem: TrackMemory, score: float, now: datetime) -> TrackMemory
def apply_penalty(s: float, kind: PenaltyKind) -> float        # clamp to [S_MIN, S_MAX]
def is_due(base: int, s: float, elapsed_days: float) -> bool
def next_review_at(last_reviewed_at, base: int, s: float) -> datetime
def is_ghost(strengths: list[int]) -> bool                     # non-empty and all 0
def tape_strength(strengths: list[int]) -> int | None
    # None when empty. Mean, rounded half up. If not a ghost, at least 1.
def tape_condition(strengths: list[int]) -> Condition
    # Mint when empty; Dead only when is_ghost; otherwise condition(tape_strength) (min Haunted)
```

**Stability factor** (monotonic non-decreasing in score, jump at 0.6):
- score < 0.6: `0.5 + 0.45 × (score / 0.6)`, which is 0.5 to just under 0.95.
- score ≥ 0.6: `1.2 + 1.3 × (score − 0.6) / 0.4`, which is 1.2 to 2.5.

**`review`**:
1. `ratio = decay_ratio(Δ, S)` since the last review. A first recall (`last_reviewed_at is
   None`) is treated as eligible.
2. `factor = stability_factor(score)`. If `factor > 1` and the track was recalled before and
   `ratio > ELIGIBLE_RATIO`, use `factor = 1`.
3. `S' = clamp(S × factor, S_MIN, S_MAX)`.
4. `base' = 100` if `score ≥ PASS_SCORE`, else `max(round_half_up(score × 100), POOR_BASE_FLOOR)` with `POOR_BASE_FLOOR = 20`. A single
   failed recall leaves the track Warped at worst; Dead is reached only through decay.
5. `last_reviewed_at' = now`, `review_count' = review_count + 1`.

The result is monotonic: for the same state, a higher score never gives a lower `S'`.

**Next review**: `base ≤ 70 → last_reviewed_at`. Otherwise
`last_reviewed_at + S × ln(base / 70)` days. A track is due at time t exactly when
`t ≥ next_review_at`.

**Penalties** apply to the stability of every track completed so far in the session
(`skip_interlude`, `skip_track`) or completed in the session (`abandon`). They never raise
stability and are clamped to `[S_MIN, S_MAX]`. A stop with ≤ 50% of planned time remaining
has no penalty.

### `domain/recall.py`
```python
def normalize(text: str) -> str          # lowercase, punctuation to spaces, collapse spaces
def score(key_terms: Sequence[str], text: str) -> RecallScore  # score, matched, missed
```
A term is found when its normalised form appears in the normalised text bounded by word
edges (so "cell" does not match "excellent", and a phrase must appear whole). The last word of
the term may also be followed by a simple plural suffix "s" or "es" ("cell" matches "cells",
"process" matches "processes", "cell wall" matches "cell walls"). The suffix is only accepted
at a word edge, so "cell" does not match "cellular". Each term counts once. Score = matched /
total.

### `domain/clock.py`
```python
TIME_SCALE_WARP = 1440                    # 1 day = 1 minute
@dataclass class Clock: scale: int; anchor_real: datetime; anchor_virtual: datetime
def virtual_now(clock: Clock, real_now: datetime) -> datetime
    # anchor_virtual + (real_now - anchor_real) * scale
def set_scale(clock: Clock, real_now: datetime, scale: int) -> Clock
    # new anchors = (real_now, virtual_now(clock, real_now)); keeps virtual time continuous
```

### `domain/sample.py`
`sample_tape(virtual_now) -> TapeSpec` is deterministic. It builds a C60 tape "Sample: Biology
Basics" with four tracks of 10 minutes (Side A: Photosynthesis, interlude 5, Cell respiration;
Side B: Enzymes, interlude 5, DNA replication). Each track has 4 key terms, except DNA
replication, which has 5 so that its seeded score of 0.4 is 2 of 5. The seeded memory is:

| Track | Stability (days) | Base | Age at creation (days) | Strength | Condition | Seeded score |
|---|---|---|---|---|---|---|
| Photosynthesis | 10 | 100 | 1.0 | 90 | Mint, not due (due in 2.57 days) | 0.75 |
| Cell respiration | 3 | 100 | 1.2 | 67 | Worn, due now | 0.75 |
| Enzymes | 2 | 100 | 2.5 | 29 | Warped, due | 0.75 |
| DNA replication | 1.5 | 40 | 2.5 | 8 | Haunted, due | 0.4 |

`last_reviewed_at = virtual_now − age`. Each track also gets one seeded `Recall` row with the
seeded score. There is no audio. The tape has `is_sample = true`. The mean strength is 49, so
the tape is Warped with 3 tracks due.

## API

All endpoints require `X-Listener-Id` (UUID v4) and return 400 if it is missing or invalid.
Every tape response includes `virtual_now`, and for each track a `memory` object
`{recorded, strength, condition, stability_days, review_count, last_reviewed_at,
next_review_at, due}`, plus tape-level `{strength, condition, due_count, next_review_at,
ghost}`, all computed at virtual now.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/tapes` | List the listener's tapes (shelf) |
| POST | `/api/tapes` | Create a tape with items; validated (Demo mode lowers the track minimum) |
| POST | `/api/tapes/sample` | Create the sample tape |
| GET | `/api/tapes/{id}` | Tape with items, memory state and liner-note stats |
| PUT | `/api/tapes/{id}` | Replace title/items (only if no session is in progress). Tracks matched by id keep memory unless their key terms change |
| DELETE | `/api/tapes/{id}` | Delete tape, sessions and recalls |
| POST | `/api/tapes/{id}/sessions` | Start a session |
| POST | `/api/sessions/{id}/events` | `{client_event_id, type, item_id}` → `{penalty: [...]}`; idempotent on `client_event_id` |
| POST | `/api/sessions/{id}/stop` | End session; applies the abandon rule once and saves `abandoned` and `stop_penalty`; returns summary and penalty. Calling it again on an ended session returns the saved summary with no new penalty. This is the only way a session is stopped, so there is no `stop` event type |
| POST | `/api/tracks/{id}/recalls` | `{client_event_id, text, source}` → `{score, matched, missed, memory}`; idempotent; text is not stored |
| GET | `/api/settings` | `{demo_mode, time_warp_allowed, time_warp_enabled, time_scale, real_now, virtual_now}` |
| PUT | `/api/settings` | `{demo_mode?, time_warp?}`; 403 if `time_warp` is true and `ALLOW_TIME_WARP` is not true |

Validation errors return 422 with a list of `{rule, side, message}` so the Recorder can show
them inline.

## Frontend

### Components
- `Recorder/`: two side columns with drag-to-reorder items, live "tape remaining" bars, a
  key terms field (3–5 chips) for each track.
- `CassettePlayer/`: SVG cassette with spinning reels (speed and wobble driven by tape
  condition), LCD countdown, PLAY/PAUSE/STOP/REW/FF/REC buttons, side indicator, flip
  animation, and a tape map of the tracks (used for the break-skip glitch).
- `RecallPanel/`: REC flow for one track (see `useRecall`), editable transcript or typing
  box, result with score and matched/missed terms.
- `TapeShelf/`: a wooden bookshelf, not a plain CSS grid. Inline SVG/CSS planks (16.13): each
  plank is a horizontal board with a lighter top face, a darker front edge and a drop shadow
  cast onto the plank below. `domain/shelfLayout.ts#layoutShelf` (pure, see Correctness
  Properties) takes the tape list and a plank capacity and returns tapes grouped into
  planks, preserving order, filling each plank before starting the next (16.15, 16.16).
  Each tape renders as a cassette spine standing upright on its plank, showing title,
  length and condition as text (16.14, 16.24) via `ConditionText`. Tapes with due tracks
  look haunted with an "N due" label; Ghost tapes render translucent and labelled
  "Forgotten" (Requirement 11.3, unchanged). `TapeSpirit` renders behind each spine: a Tape
  ghost for Haunted, a Reaper silhouette for a Dead/Ghost tape (16.7, 16.8, 16.9, 16.12).
  Hover or focus on a spine pulls it slightly forward (translateY/scale, Framer Motion,
  16.17); click, Enter or Space opens its J-card (16.18). Each spine is a keyboard-reachable
  link with a visible focus ring and an `aria-label` including title, length and condition
  (16.19). With `useReducedMotion` true, the pull-forward becomes a static highlight
  (border/background change, no transform), and plank shadows and spine art are drawn
  without animation (16.20); condition text stays visible either way (16.21).
- `JCard/`: liner notes with stats, per-track strength, condition, next review, REC and
  PLAY-recording buttons. The strength sparkline is Optional.
- `Settings/`: "Demo mode" toggle, "Demo time warp" toggle (hidden when not allowed, with
  a "TIME WARP ON" label), and a "Load sample tape" button.
- `MusicProvider/` and `MusicButton/` (Requirement 19): see "Background music" below.
- `Toast/`: short messages, including "The tape remembers…".
- `SpookyDecor/`: the decorative strip required by Requirement 16, rendered once by
  `Layout` (not per page), at the end of the page in normal flow (see below). Inline SVG,
  laid out as two groups with an empty middle (16.1, 16.25): a flex row with
  `justify-content: space-between`, a left group (`DecorGroupLeft`) and a right group
  (`DecorGroupRight`), each `flex: 0 0 auto` with a `max-width` of 50% minus the page
  gutter, so the groups never overlap or clip at 360 px and the middle stays empty. Each
  group holds a mix of candles, jack-o'-lanterns and webs, and the groups together hold 3–5
  candles with flickering flames (opacity/height jitter, ≤8 Hz), 2–3 jack-o'-lanterns
  (static carved face, no flicker), and the spider on one web that crawls along a strand
  every 8–20 s (random interval re-picked after each crawl). Below 640 px the strip shows
  exactly 3 candles (2 in `DecorGroupLeft`, 1 in `DecorGroupRight`) and 1 pumpkin in each
  group, drawn at a smaller SVG scale so that both groups fit side by side at 360 px with no
  overlap and no cut-off (16.5, 16.25). The whole strip is
  `aria-hidden="true"`, `pointer-events: none`, and contains no text, satisfying 16.1–16.3.
  The strip sits in normal page flow as the last child of `Layout`, after the footer (not
  fixed), with height from a CSS custom property `--decor-h` (64px, 40px below a 640px
  breakpoint), so it never covers content (16.4–16.5). With `useReducedMotion` true, flames, spider and any scale/opacity loops
  render at their rest frame — same markup, no animation — per 16.20.
- `NightSky/` (Requirement 17): `<NightSky />`, rendered once by `Layout` as its first child,
  so it paints behind everything else. It reads `useReducedMotion` itself and takes no props
  that carry text. The root is one inline SVG/CSS element with `position: fixed; inset: 0`, a
  z-index below all page content (for example `-z-10` on a root that creates no stacking
  trap), `aria-hidden="true"` and `pointer-events: none`. It contains no text and loads no
  image or external asset (17.14, 17.15, 17.19). Layers, back to front:
  - Sky: a plum gradient from the design-system plum tokens, dimmed so that text, button and
    condition-label contrast is unchanged from before the backdrop (17.1, 17.16).
  - Moon: a large full moon in `condition-worn` yellow with a soft halo (17.2). The halo
    pulses by animating `opacity` with a period of at least 4 s (17.6).
  - Graveyard silhouette: along the bottom, in plum shades: rolling hills, crooked R.I.P.
    headstones, a leaning cross, an iron gate and two twisted dead trees (17.3). The R.I.P.
    marks are drawn as SVG paths, not text, to keep the "no text" rule (17.15). The hills,
    headstones, cross and gate form the dimmed graveyard group. At 1280 px and wider the
    two trees are not in it; below 1280 px they are (see Trees below).
  - Trees (17.3, 17.18, 17.22): all trees are plum-950 and behind all content.
    `treeVariant(width, height)` from `domain/nightSky.ts` picks what to draw:
    - 1280 px and wider with a Tree box of positive height (`"outlined"`): `LeftTree` and
      `RightTree` are two inline SVGs outside the dimmed graveyard group, so they are not
      dimmed. They do not use the cropped 1200x800 scene. The `LeftTree` SVG also contains
      the Swing and the Swing ghost (below), in one SVG with no seam. Each SVG fills its
      Tree box: `position: absolute` inside the fixed `NightSky` root, `top: 73px`
      (`HEADER_HEIGHT_PX`), `bottom: 140px`
      (`SWING_BOTTOM_CLEARANCE_PX`), width `calc((100% - 64rem) / 2)` of the fixed
      backdrop (the Side gutter outside the `max-w-5xl` column, 128 px at exactly 1280 px),
      `left: 0` (Left) or `right: 0` (Right). Each has a tall, narrow `viewBox` (for
      example 128 wide by about 520 high) and `preserveAspectRatio="xMinYMax meet"` (Left)
      or `"xMaxYMax meet"` (Right), so it scales to fit and nothing is cropped. Each trunk
      ends exactly at the bottom edge of the viewBox with a root flare and a small mound in
      plum-950. The back hills' crest in the gutters reaches the box bottom (140 px above the
      viewport bottom), so the base looks rooted on the hills. The viewBox includes a margin
      of at least the stroke width, so the branches, outline and the Swing's whole arc stay
      inside the box. The outline is a thin `condition-haunted` stroke: `stroke-opacity` at
      most `TREE_OUTLINE_MAX_OPACITY = 0.5`, `vector-effect: non-scaling-stroke`, no filter,
      blur or drop shadow (the narrow exception in 17.18). It is static, decorative only and
      shows no tape condition. When `height - 213` is not above 0 (`treeVariant` returns
      `"none"`), neither tree nor the Swing is drawn.
    - 640 px to 1279 px (`"plain"`): both trees are plain plum-950 silhouettes, with no
      outline, Swing or ghost. Each tree is its own inline SVG, anchored to its edge and
      the bottom with the same `meet` rule, inside the dimmed graveyard layer wrapper, so
      they get the layer's existing opacity and text contrast (17.16) stays as it is today.
      "Clearly visible" (17.3) is not required here.
    - Below 640 px (`"small-left"`): only a smaller Left tree, its own inline SVG inside the
      dimmed graveyard layer wrapper, scaled to fit with `meet` so no branch is cropped by
      the viewport edge. The Right tree is not drawn.
    Because the trees are outside the dimmed group only at 1280 px and wider, where they sit
    in the side gutters and never behind text, 17.16 holds in every range.
  - Swing (`SwingScene`, 17.23, 17.25, 17.27): rendered only when `swingEnabled(width,
    height)` is true (1280 px and wider with a Tree box of positive height); otherwise
    nothing is drawn. It is not a separate SVG: it is a `<g>` inside the `LeftTree` SVG,
    hung from a branch of the same tree, so there is no seam. That `<g>` is not inside the
    dimmed graveyard group (the whole `LeftTree` SVG is outside it at this width), so the
    ghost keeps its opacity (17.25). Two ropes and an empty seat are drawn in the swing
    `<g>`. The viewBox holds the branch, the ropes and the whole swing arc at ±8°, with the
    lowest point of the arc, the seat and the ghost above the base of the trunk and inside
    the viewBox margin, so the Swing's full movement stays inside the Tree box (17.22). That
    box is at least 140 px above the viewport bottom and below the 73 px header, and it
    scales down when the window is short (17.27, which keeps the Swing clear of the footer
    and Decor strip, 117 px together at 1280x720, while the backdrop stays fixed, 17.14). The
    swing `<g>` sets `transform-origin` to the point where the two ropes meet the branch. It
    uses a CSS keyframe `swing` from −8° to +8° with `ease-in-out`,
    `animation-direction: alternate` and `animation-iteration-count: infinite`. With
    `alternate`, each keyframe pass is half of a full back-and-forth, so the CSS
    `animation-duration` is `SWING_PERIOD_SEC / 2 = 2 s`, which gives the 4 s period of 17.23.
    The component sets it from `swingCssDurationSec()`, never from a literal. No JavaScript
    timer, `requestAnimationFrame` or state drives it.
  - Swing ghost (17.24): a faint ghost `<g>` nested inside the swing `<g>`, so it moves with
    the swing. It is an approved exception to the product.md rule that the horror reflects
    app state, because it is decorative and shows no tape condition. It runs a separate
    10 s CSS keyframe `swing-ghost`, unchanged by the 2 s swing duration, that animates only
    `opacity`: 0 at
    0–10%, 0 → 0.45 at 10–20% (fade in, 1 s), hold 0.45 at 20–40% (2 s), 0.45 → 0 at 40–50%
    (fade out, 1 s), then 0 until 100% (the seat stays empty). The 0.45 peak comes from
    `SWING_GHOST_MAX_OPACITY`, so no frame can be brighter or flash. The ghost is only
    rendered when `swingGhostEnabled(width, height, reducedMotion)` is true (the Swing is
    drawn and motion is allowed), and it sits in the Side gutter, never over text or
    controls. It is a
    decorative figure, is not tied to any tape, and does not use `figureFor` or
    `TapeSpirit`, so it cannot signal tape condition. Swing and ghost are
    `aria-hidden="true"`, contain no text, use `pointer-events: none` and use only
    design-system tokens (no inline hex).
  - Grave lights: several small `label-orange` / `condition-worn` lights between the graves,
    each flickering by `opacity` at no more than 8 Hz (17.4, 17.7).
  - Fog layer: a translucent band over the graveyard that drifts slowly with a
    `transform: translateX` loop (17.5, 17.8).
  Only `transform` and `opacity` are animated (17.20). Colours come from Tailwind theme
  tokens, never inline hex (17.18). Viewport-dependent parts use `useMediaQuery`-style checks
  on the width (`(min-width: 640px)` and `(min-width: 1280px)`) and the height, and pass
  both to `treeVariant`, `swingEnabled` and `swingGhostEnabled`. With `useReducedMotion`
  true, the component renders the same sky, Moon, Graveyard silhouette and trees, and,
  where the Swing is drawn, a still Swing, but applies no animation classes or inline
  animation styles to the halo, lights, fog or Swing, and does not render the Swing ghost
  (17.17, 17.26). Below 1280 px there is no Swing or ghost in either setting. The Lamp light
  and Lightning bolts follow 17.42 instead (no bolts, lamp steady, no animation class or
  style), see "Lamp post and lightning".
  `NightSky` does not replace `SpookyDecor`. The Decor strip (Requirement 16) stays at the
  bottom, in normal flow after the footer, and the fixed backdrop sits behind it (17.21).
- Ghost pointer (Requirement 18): CSS only, in
  `src/styles/index.css`, not in any component, with no JavaScript, image file or package.
  The cursor is the 👻 emoji drawn by an inline SVG data-URI (a `<text>` element in the
  system emoji font). Each URI starts with `data:image/svg+xml;charset=utf-8,` and the SVG
  is percent-encoded, with the emoji as `%F0%9F%91%BB` (18.1). The default ghost is 28x28
  px and the clickable ghost is 32x32 px, which is the 32 px limit (18.1, 18.3). The hotspot
  is the visible top centre of the ghost: it starts at `14 2` for the 28 px image and
  `16 2` for the 32 px one, and is fine-tuned by eye. The rules sit inside
  `@media (hover: hover) and (pointer: fine)`, so touch devices are unchanged (18.7). This
  is the sketch:

  ```css
  :root {
    --cursor-ghost: url("data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20width=%2728%27%20height=%2728%27%3E%3Ctext%20x=%2714%27%20y=%2723%27%20font-size=%2724%27%20text-anchor=%27middle%27%3E%F0%9F%91%BB%3C/text%3E%3C/svg%3E") 14 2, auto;
    --cursor-ghost-hover: url("data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20width=%2732%27%20height=%2732%27%3E%3Ctext%20x=%2716%27%20y=%2727%27%20font-size=%2728%27%20text-anchor=%27middle%27%3E%F0%9F%91%BB%3C/text%3E%3C/svg%3E") 16 2, pointer;
  }
  @media (hover: hover) and (pointer: fine) {
    html { cursor: var(--cursor-ghost); }
    /* Clickable: excludes disabled controls and every editable text area, even with tabindex */
    :is(a[href], button, summary, select, [role="button"], [role="link"], [tabindex]:not([tabindex="-1"]), input:is([type="button"], [type="submit"], [type="reset"], [type="checkbox"], [type="radio"], [type="range"]), label[for], .cursor-pointer):not(:disabled, [aria-disabled="true"], textarea, [contenteditable]:not([contenteditable="false"]), input:not([type="button"], [type="submit"], [type="reset"], [type="checkbox"], [type="radio"], [type="range"], [type="file"], [type="color"])) { cursor: var(--cursor-ghost-hover); }
    /* Editable text keeps the text cursor */
    :is(input:not([type]), input:is([type="text"], [type="search"], [type="email"], [type="url"], [type="tel"], [type="password"], [type="number"]), textarea, [contenteditable]:not([contenteditable="false"])) { cursor: text; }
    /* Disabled: keep the current cursor unless the element has its own cursor-* class */
    :is(:disabled, [aria-disabled="true"]):not(textarea, input:is(:not([type]), [type="text"], [type="search"], [type="email"], [type="url"], [type="tel"], [type="password"], [type="number"]), [class*="cursor-"]) { cursor: auto; }
  }
  ```

  The clickable selector is wrapped in `:is(...)`, so its specificity is higher than the
  single-class `.cursor-pointer` utility and the ghost wins over Tailwind's `pointer`
  without `!important` (18.3). A `textarea` or `[contenteditable]` with a `tabindex` also
  matches `[tabindex]:not([tabindex="-1"])`, whose specificity would beat the text rule.
  The fix is that the clickable rule excludes all editable text areas in its `:not(...)`
  list, so no specificity contest remains (18.4). Disabled text fields keep the browser's
  `text` cursor through the text rule. A disabled control of any other kind gets `auto`
  unless it carries its own `cursor-*` utility (for example `cursor-not-allowed`), so its
  current cursor is kept (18.5). Every value ends in a fallback, `auto` for the default
  ghost and `pointer` for the clickable ghost (18.6). No hover, focus or `aria-label` styles
  are touched, so the cursor is never the only sign of a clickable control (18.8). Tests: a
  Vitest stylesheet test reads `index.css` as text and checks that both URIs start with
  `data:image/svg+xml;charset=utf-8,`, contain `%F0%9F%91%BB` and no raw `<` or emoji, have
  `width`/`height` of 28 and 32 (at most 32), have the hotspots `14 2` and `16 2` (updated
  when fine-tuned), end in the `auto` and `pointer` fallbacks, sit inside the
  `(hover: hover) and (pointer: fine)` media query, that the clickable rule excludes
  `textarea` and `[contenteditable]`, and that no `url(` points at a file (no property
  tests, as there is no domain function). Rendering of emoji inside cursor images varies by
  browser, so the look, the hotspot and a `<textarea tabindex="0">` keeping the text cursor
  are checked by eye in Chrome, Firefox and Edge, and the fallback cursor covers any
  browser that rejects the image.
- `TapeSpirit/`: `<TapeSpirit condition={Condition} reducedMotion={boolean} />`. Pure
  presentational wrapper around `domain/haunting.ts#figureFor`: renders an inline SVG
  drifting ghost for `"ghost"`, a static-ish reaper silhouette for `"reaper"`, or nothing
  for `"none"`. Positioned `absolute inset-0 -z-10` (or an explicit `zIndexClassName` prop)
  behind its parent, so the parent (`ShelfSpine`, `JCard` header, `CassettePlayer` window)
  controls stacking context and sizing. With `reducedMotion` true the ghost drift and reaper
  sway are 0 (both render as a fixed static silhouette); the condition text next to it is
  unaffected, since `TapeSpirit` never renders text itself (16.24). Used on the shelf
  (16.7, 16.8, 16.12), the J-card (16.10) and the player (16.10, 16.11). On the player, the
  Tape ghost behind the cassette body is the only Haunted figure (Requirements 9.4, 16.11);
  `TapeSpirit` replaces the former in-window shadow figures, which are removed. On the shelf, a Ghost tape (Requirement 11.3, `tape.ghost`)
  renders its existing translucent "Forgotten" treatment; `TapeSpirit` additionally draws
  the Reaper silhouette behind it, because a Ghost tape's tracks are all Dead.

### `useTapePlayer` hook
State machine: `idle → playing ⇄ paused → flipping → playing → finished | stopped`.
Countdown = `itemEndsAt - Date.now()`, recalculated with `requestAnimationFrame`, and
persisted to `localStorage` so a reload resumes correctly. It always uses real time. When a
track completes it exposes `recPromptTrackId` until the next track starts.

### `useVirtualClock` hook
Loads `GET /api/settings` on mount and after each settings change, stores the server's
`real_now`, `virtual_now` and `time_scale`, and computes the offset from the local clock. It
returns `virtualNow()` using `domain/clock.ts`, and re-renders on a slow tick (about once a
second, faster while time warp is on) so strengths and "due" labels stay current. It is used
by `TapeShelf`, `JCard` and `RecallPanel`, and never by the focus timer.

### `useRecall` hook
State machine: `idle → requesting_mic → recording → review → submitting → result | error`.
- `requesting_mic`: start only after the user presses REC. Fall back to typing if denied.
- `recording`: `MediaRecorder` captures audio. Where `SpeechRecognition` (or
  `webkitSpeechRecognition`) exists, it runs at the same time (`continuous = true`,
  `interimResults = true`). Auto-stop at 90 s. The focus sound bed is muted while recording.
- `review`: shows an editable text box with the transcript (or empty for typing). Saves the
  audio blob to IndexedDB.
- `submitting`: sends `{client_event_id, text, source}`. Failed sends are retried (see Error
  handling).
- A one-time notice explains that speech recognition may use the browser vendor's cloud
  service, and that recordings stay on this device.

### Frontend domain (pure, mirrors the backend where noted)
- `domain/strength.ts` (mirrors `strength.py`): `strengthAt`, `condition`, `isDue`,
  `nextReviewAt`, `tapeStrength`. Used to update the display between API calls. The API
  value always replaces the prediction.
- `domain/clock.ts` (mirrors `clock.py`): `virtualNow(clock, realNow)`. The client computes
  an offset from the API's `real_now` so it does not depend on the local clock.
- `domain/effects.ts` (frontend only): `effectsFor(strength, reducedMotion)` and
  `fadeGain(t, start, end, duration)`. See the effects table.
- `domain/eventQueue.ts` (frontend only, Optional): `enqueue`, `nextRetryDelay(attempt) =
  min(1 × 2^attempt, 30)` seconds, `ack`, `predictStrength`.
- `domain/haunting.ts` (frontend only, Requirement 16): `figureFor(condition: Condition):
  "ghost" | "reaper" | "none"`. `"ghost"` for Haunted, `"reaper"` for Dead, `"none"` for
  Mint, Worn and Warped. Pure and total over `Condition`, so it gives the same answer for
  any strength inside a condition's band (16, correctness property). `TapeSpirit` is the
  only consumer; it does not decide the figure itself.
- `domain/nightSky.ts` (frontend only, Requirement 17): named constants
  `SWING_PERIOD_SEC = 4`, `SWING_ANGLE_DEG = 8`, `SWING_GHOST_CYCLE_SEC = 10`,
  `SWING_GHOST_FADE_IN_SEC = 1`, `SWING_GHOST_HOLD_SEC = 2`, `SWING_GHOST_FADE_OUT_SEC = 1`,
  `SWING_GHOST_MAX_OPACITY = 0.45`, `SWING_MIN_WIDTH = 1280`, `SWING_GHOST_MIN_WIDTH =
  1280`, `SWING_BOTTOM_CLEARANCE_PX = 140`, `HEADER_HEIGHT_PX = 73`, `TREE_OUTLINE_MIN_WIDTH
  = 1280`, `TREE_OUTLINE_MAX_OPACITY = 0.5` and `SMALL_TREE_MAX_WIDTH = 640` (the CSS
  keyframes and layout take their numbers from these). Functions:
  - `treeBoxHeight(viewportHeight): number` returns `viewportHeight - HEADER_HEIGHT_PX -
    SWING_BOTTOM_CLEARANCE_PX` (the Tree box height; 0 or less means no box).
  - `swingCssDurationSec(): number` returns `SWING_PERIOD_SEC / 2` (2 s): with
    `animation-direction: alternate` one CSS pass is half of a full back-and-forth, so two
    passes make the 4 s period.
  - `swingEnabled(viewportWidth, viewportHeight): boolean` (true only at 1280 px or more
    with `treeBoxHeight(viewportHeight) > 0`).
  - `swingGhostEnabled(viewportWidth, viewportHeight, reducedMotion): boolean` (true only
    when `swingEnabled` is true and reduced motion is off).
  - `swingGhostOpacity(tSec, viewportWidth, viewportHeight, reducedMotion): number` (0 when
    not enabled, otherwise the cycle's opacity at time `tSec`, always within 0 to
    `SWING_GHOST_MAX_OPACITY`).
  - `treeVariant(viewportWidth, viewportHeight): "none" | "small-left" | "plain" |
    "outlined"`: `"small-left"` below 640 px, `"plain"` from 640 to 1279 px, `"outlined"` at
    1280 px or more with a Tree box, and `"none"` at 1280 px or more without one.
  - `nightSkyMotion(reducedMotion): MotionSettings` returns the animation settings
    `{haloPeriodSec, lightFlickerHz, fogDrift, swingPeriodSec, swingAngleDeg}`: with reduced
    motion all are 0 (the Swing is drawn still), and otherwise `haloPeriodSec >= 4`,
    `lightFlickerHz <= 8`, `swingPeriodSec = 4` and `swingAngleDeg = 8`.
  `NightSky` only renders what these functions return.
  Additions for the Lamp post and Lightning bolts (17.28 to 17.44, details in "Lamp post and
  lightning" below): `NIGHT_SKY_CYCLE_SEC`, `LAMP_*`, `LIGHTNING_*`, `TREE_VIEWBOX_HEIGHT`,
  `FLASH_EPS` constants and the functions `lampBrightness`, `lampHaloDiameter`,
  `lightningOpacity`, `flashIntervals`, `flashStarts`, `flashCount` and `nightSkyKeyframes`
  (17.36).
- `domain/music.ts` (frontend only, Requirement 19.28): constants, pure hold tracking and
  the pure microphone wait rule `micWaitMs` (19.29, 19.30), see "Background music" below.
- `domain/shelfLayout.ts` (frontend only, Requirement 16): `layoutShelf<T>(tapes: readonly
  T[], perPlank: number): T[][]`. Chunks `tapes` into planks of at most `perPlank` items
  each, in input order, filling each plank before starting the next (`Math.ceil(perPlank)`-
  width chunks; `perPlank < 1` is clamped to 1 so every tape still gets a plank). `TapeShelf`
  computes `perPlank` from the measured/container width (a `ResizeObserver` or a
  breakpoint-based constant) and passes it in; the function itself does no measuring or
  rendering, so it is pure and testable without a DOM.

### Audio (`src/audio/`)
- `engine.ts`: one `AudioContext` created on first PLAY or REC press. It also plays the
  completion chime: a simple two-tone oscillator beep (about 0.4 s) in phase 1, which the
  full audio engine can improve later. Sound beds: brown noise
  (filtered white noise buffer), rain (noise + random droplet envelopes), lo-fi loop (simple
  oscillators + low-pass + vinyl crackle). Master volume 0–1 (default 0.5); mute forces gain
  0; interlude fade uses a linear ramp of 2 s out and 2 s in; sound-bed gain never exceeds
  volume.
- `recordingStore.ts`: IndexedDB database `cursed-cassette`, object store `recordings`, key
  `trackId`, value `{blob, mimeType, durationMs, recordedAt}`. Functions `save`, `get`,
  `remove`, `removeMany`. The recording is deleted when its track, tape or the listener data
  is deleted.
- `decayedPlayback.ts`: `playRecording(trackId, effects)`. Decodes the blob with
  `decodeAudioData`, then `AudioBufferSourceNode → wobble → distortion → hiss mix → master`.
  Speed wobble is an LFO on `playbackRate`, pitch wobble is an LFO on `detune`, distortion
  is a `WaveShaperNode`, hiss is a looping noise buffer. Dead tracks play static only.
  Playback starts only on a button press.
- `musicLoop.ts` and `musicEngine.ts` (Requirement 19): the Music loop generator and the
  single Music engine. They are separate from `focusAudio.ts` and do not change Requirement
  10. See "Background music" below.

### Effects table (Requirements 7 and 9)
`effectsFor(strength: number, reducedMotion: boolean): EffectSettings` is a pure function of
strength (through `condition`). The same table drives the player's tape condition effects
and decayed playback of a track.

| Condition | Hiss gain | Reel / speed wobble (± %) | Pitch wobble (± cents) | Playback distortion (0–1) | Colour bleed (px) | Flicker (Hz) | Ghost whispers (Optional) |
|---|---|---|---|---|---|---|---|
| Mint (80–100) | 0 | 0 | 0 | 0 | 0 | 0 | off |
| Worn (50–79) | 0.02 | 2 | 0 | 0.05 | 0 | 0 | off |
| Warped (20–49) | 0.05 | 6 | 25 | 0.20 | 2 | 4 | off |
| Haunted (1–19) | 0.10 | 12 | 60 | 0.45 | 4 | 8 | one burst every 20–45 s, 1.5–3 s long, gain 0.08 |
| Dead (0) | static only: noise gain 0.15, voice gain 0 | 0 | 0 | 0 | 0 | 0 | off |

The "Playback distortion" column is new, added for decayed playback. With `reducedMotion`
true: reel and speed wobble, reel spin and flicker are 0 for visuals; colour bleed and the
Tape ghost stay as static cues. Audio effects (hiss, speed wobble in the audio, pitch wobble,
distortion) are unchanged. Values never decrease as strength decreases. Condition text is
always rendered.

### Break-skip feedback
WHEN the API returns a `penalty` list for a skipped interlude, the UI shows a toast "The
tape remembers…" with a second line such as "Memory span −10% on 2 tracks" for 4 seconds. Each
affected track on the tape map glitches for 1.2 s (Framer Motion: jitter, colour split). With
reduced motion, the affected tracks get a static outline for 1.2 s and the toast still shows.

### Demo settings
- Demo mode only changes the minimum track duration (1 minute). The player and rules are
  otherwise unchanged.
- Demo time warp is controlled by the `Settings` toggle. The UI polls `GET /api/settings`
  on load and after each toggle, and shows "TIME WARP ON". The backend uses
  `ALLOW_TIME_WARP` from the environment (`.env.example` sets it to `false`; the deployed
  Render service sets it to `true`).
- "Load sample tape" calls `POST /api/tapes/sample`. It needs no audio, so playback of its
  tracks shows "No recording on this device" with a REC button.

### Visual theme
Dark plum/black background, cassette in off-white plastic with orange and teal labels, LCD
green digits. Effects by condition: Worn = subtle grain; Warped = chromatic aberration +
flicker; Haunted = vignette, Tape ghost behind the cassette (`TapeSpirit`). All effects gated by
`useReducedMotion`.

## Background music (Requirement 19)

Music is opt-in background audio (off by default, 19.8), separate from focus audio (19.1).
`focusAudio.ts` (`useFocusAudio`, `createFocusAudio`, default focus volume 60%) is unchanged,
and focus audio keeps its own rules (Requirement 10). Music holds silence the Music only. All
new files are frontend only.

### `domain/music.ts` (pure, no I/O, 19.28)
```ts
export const MUSIC_GAIN = 0.2;            // 19.16
export const MUSIC_FADE_IN_SEC = 2;       // 19.16
export const MUSIC_SILENCE_MAX_SEC = 0.05; // 19.17
export const MUSIC_LOOP_SEC = 24;         // 19.2, 19.6
export const MUSIC_SEED = 0x4d555349;     // 19.5, the Music loop's own seed
export const MUSIC_ATTACK_MIN_SEC = 0.02; // 19.4
export const MUSIC_MIC_WAIT_MS = 60;      // 19.29, wall-clock wait before getUserMedia

export interface MusicState { readonly on: boolean; readonly holds: ReadonlySet<string> }
export type MusicAction =
  | { type: "setOn"; on: boolean }
  | { type: "addHold"; id: string }
  | { type: "releaseHold"; id: string };
export const initialMusicState: MusicState;           // {on: false, holds: empty} (19.8)
export function musicReduce(s: MusicState, a: MusicAction): MusicState;
export function isHeld(s: MusicState): boolean;       // holds.size > 0
export function targetGain(s: MusicState): number;    // 0 if !on or held, else MUSIC_GAIN
/** 19.29, 19.30: ms REC must wait (wall clock) before it calls getUserMedia. */
export function micWaitMs(audibleNow: boolean, silentDeadlineMs: number | null, nowMs: number): number;
```
`musicReduce` never mutates its input. `releaseHold` of an unknown or already released id
returns the same state (19.26), and it never changes `on` (19.19). `addHold` of an id that is
already held is also a no-op. `setOn(true)` while held leaves `targetGain` at 0 (19.18).

`micWaitMs` is pure and never uses an audio clock. `audibleNow` is true when the Music was
audible (target above 0, including a fade-in) just before this hold was taken, so the target
is falling to 0 in this very call: the result is `MUSIC_MIC_WAIT_MS` (60, the 50 ms ramp plus
a 10 ms margin). Otherwise, with `silentDeadlineMs === null` (Music off, failed, never
audible, no provider, or turned on while already held) the result is 0. Otherwise it is
`clamp(silentDeadlineMs − nowMs, 0, 60)`, so a second hold taken during the ramp waits only
for the time left, and once the deadline has passed the result is 0 (19.29, 19.30). The
result is always in [0, 60] and does not increase as `nowMs` increases.

### `audio/musicLoop.ts` (19.2 to 19.6)
`generateMusicLoop(sampleRate): Float32Array` returns exactly `24 × sampleRate` mono
samples. `MUSIC_LOOP_RATE = 24000` is exported: the engine always generates the loop and
creates its `AudioBuffer` at that rate, whatever `ctx.sampleRate` is, and the browser
resamples it. A low rate keeps the first-click freeze short (the loop at 48 kHz blocked the
page for about 640 ms and at 96 kHz for about 2400 ms). The generator is also fast: each note
partial comes from the sine recurrence `next = 2 cos(w) × current − previous`, each note
envelope decays by one multiplication per sample, and fixed values are computed before the
loops. It is deterministic: it uses its own `lcg(MUSIC_SEED)` instance and never touches
the focus loops' seeds (19.5). Every layer is rendered on a ring buffer of that length, so
the loop wraps with no click or gap (19.6):
- **Drone**: a few sine partials (for example 55, 82.5 and 110 Hz) whose frequencies are
  whole numbers of cycles per 24 s (55 Hz × 24 s = 1320 cycles), with a slow detune LFO
  that also has a whole number of cycles per loop.
- **Wind**: white noise through a one-pole low-pass, with a slow amplitude LFO with a whole
  number of cycles. The smoothing value is `1 − exp(−2π × 154.3 / sampleRate)` (0.02 at
  48 kHz), so the cutoff is the same at every rate, and the wind level is multiplied by
  `sqrt(sampleRate / 48000)` so its loudness stays close to the 48 kHz sound. Generate 24 s plus 1 extra second (`x`, length `N + M`, `N = 24 × rate`,
  `M = 1 × rate`) of continuously filtered noise. The output `y` has exactly `N` samples:
  for `i` in `[0, M)`, `y[i] = x[i] × sin(π/2 × i/M) + x[N + i] × cos(π/2 × i/M)` (an
  equal-power crossfade from the extra second into the first second), and `y[i] = x[i]` for
  `i` in `[M, N)`. Then `y[N − 1] = x[N − 1]` and `y[0] = x[N]` is the very next filtered
  sample, so the last sample leads smoothly into the first.
- **Music-box notes**: an original sparse melody, a fixed seeded schedule over a small
  minor-pentatonic set. Each note has a raised-cosine attack of at least
  `MUSIC_ATTACK_MIN_SEC` (use 30 ms) and an exponential decay tail (cut where it is below
  0.001). Tails that pass 24 s are written back from index 0 (`index mod N`).
- **Bell**: a faint, low-gain bell (inharmonic partials) with a 40 ms attack and a tail of
  about 8 s that wraps in the same way.
No audio file, sample or package is used, and nothing has a sudden onset (19.3).

Loudness (19.5): the sum is scaled to `TARGET_RMS = 0.18` (the focus beds' RMS) and then
passed through the same soft limiter `PEAK_CEILING × tanh(x / PEAK_CEILING)` with
`PEAK_CEILING = 0.88`, so the peak stays below 0.88. The limiter lowers the RMS slightly;
the test uses a tolerance. The engine plays the loop at a fixed gain of 0.2, while the
focus beds play at the default focus volume of 60% (gain 0.6). The result is that Music is
about a third as loud as the focus sounds at their default volume.

Shared helpers (19.7): `lcg` and the normalise-and-limit step may be exported from
`focusAudio.ts`, but only if the focus audio output stays byte-identical, and the existing
`focusAudio` tests must keep passing unchanged. If that cannot be shown, `musicLoop.ts`
keeps its own small copies.

### `audio/musicEngine.ts` (19.2, 19.11 to 19.17, 19.36 to 19.39)
`createMusicEngine(factory: () => AudioContext)` returns the one Music engine:
`{ turnOn(): boolean, turnOff(): void, applyTarget(target: number): void, close(): void,
getStatus(): "off" | "on" | "failed", subscribe(fn), isAudible(): boolean,
silentDeadlineMs(): number | null }`. An optional second argument `nowMs: () => number`
(default `() => performance.now()`) is the wall clock used for the microphone wait, so tests
can inject it.
- **Context creation and reuse (19.11, 19.12)**: the engine creates or resumes a context
  only inside `turnOn()`, which the button's click handler calls synchronously, together with
  `ctx.resume()`. It never does so at construction, on page load, in an effect or on any
  other click. `turnOn()` reuses the engine's open context (one that is not closed and has
  not failed). It calls the factory only if there is no open context. If the existing context
  cannot be reused (it is closed, or it failed), the engine closes it (guarded by `closing`,
  and safe if it is already closed) BEFORE it calls the factory, so there are never two open
  Music contexts. Turning Music off and on again therefore reuses one context.
- **Graph**: looping `AudioBufferSourceNode` (`loop = true`) → `GainNode` → destination. The
  buffer is created at `MUSIC_LOOP_RATE` (24000 Hz, 24 s long) whatever `ctx.sampleRate` is. The
  loop (`generateMusicLoop(MUSIC_LOOP_RATE)`) is generated only on the first `turnOn()`, never
  on import or page load, and cached at module level, so every later `turnOn()` and every
  engine reuses the same data. Each `AudioBuffer` gets a copy and the cached data is never
  changed.
  A `GainNode` starts at gain 1, so `turnOn()` sets `gain.gain.value = 0` BEFORE it connects
  or starts the source. Each `turnOn()` that starts Music makes a new source (a source can
  start only once) and a new `GainNode` with its gain set to 0. An old `GainNode` is never
  reused, because an unfinished fade could still be scheduled on it. `turnOff()`, `close()`
  and every failure stop and disconnect the old source and disconnect the old `GainNode`.
  The engine only changes the gain of the current `GainNode`.
- **`turnOn()` and the turn-on token (19.11, 19.36 to 19.38)**: `turnOn()` runs in the
  click. If Music is already on, it returns at once and does not start a second source.
  Otherwise it increments `turnOnToken`, sets `hasRun` to `false` and the last applied gain
  target to 0, gets the context (reuse or factory, above), builds the graph (looping source
  created but not started, gain at 0, destination), adds a `statechange` listener for this
  turn-on, and calls `ctx.resume()` in the same call. If the context is already `running`,
  `hasRun` becomes `true` at once. Status is `on` at once. The source is started only in the
  `resume()` callback, and only if `token === turnOnToken`, the context is still the engine's
  current context and the status is still `on`. Late `resume()` results from an older
  turn-on attempt or an old context, including rejections, are ignored. `turnOff()` and
  `close()` also increment the token, so a `resume()` that resolves late, after the user
  turned Music off, never starts the source (19.38).
- **Target before the source starts**: `applyTarget(target)` always stores `target` as the
  latest target. While the source has not started it does nothing else and schedules
  nothing. When the source starts, the engine uses the latest stored target: if it is 0.2,
  it starts the 2 s fade-in from 0; if it is 0 (a hold is active), the gain stays at exactly 0
  with nothing scheduled and no fade-in (19.18). A hold taken while `resume()` is pending
  therefore keeps the Music silent. The context exists already, because a later release is
  not a click. After the source starts, `applyTarget` uses the gain plan below.
  `turnOff()` stops and disconnects the source (19.13). It does NOT suspend or close the
  context. `turnOn()` and `turnOff()` each reset the last applied gain target to 0 (the
  stored latest target is kept, and the provider calls `applyTarget(targetGain(next))` right
  after each of them).
- **Gain plan** (pure helper, testable): `gainPlan(prevTarget, nextTarget, now,
  currentValue)` returns one of:
  - `{kind: "none"}` when `prevTarget === nextTarget`;
  - `{kind: "fadeIn", from: currentValue, to: MUSIC_GAIN, endAt: now + MUSIC_FADE_IN_SEC}`
    when the target rises from 0 (19.16);
  - `{kind: "silence", from: currentValue, to: 0, endAt: now + MUSIC_SILENCE_MAX_SEC}` when
    the target falls to 0 (19.17).
  The engine applies a plan like this: for `fadeIn`, `cancelScheduledValues(now)`,
  `setValueAtTime(currentValue, now)`, `linearRampToValueAtTime(0.2, now + 2)`. For
  `silence`, in every browser: read `gain.value` and `ctx.currentTime` first, then
  `cancelScheduledValues(now)`, `setValueAtTime(currentValue, now)` and
  `linearRampToValueAtTime(0, now + 0.05)`, in that order. `cancelAndHoldAtTime` is not used:
  when the fade-in has already finished it adds no event, so the ramp would start from the
  end of the old fade-in and Chromium would drop the gain from 0.2 at once. A fade-in
  in progress is therefore cancelled at once by a hold, and the gain reaches exactly 0 within
  50 ms. After a release the fade-in starts again from the current value (0) over 2 s. When the
  target falls from above 0 to 0 (including during a fade-in) the engine also records
  `silentDeadlineMs = nowMs() + MUSIC_MIC_WAIT_MS`, using the wall clock and never
  `AudioContext.currentTime`. It resets `silentDeadlineMs` to `null` when the target rises
  again or Music is turned off. `isAudible()` is true when the status is `on`, the source has
  started and the last applied target is above 0.
- **Failure (19.15, 19.37)**: if the factory, `createBuffer` or `start` throws, or a current
  `resume()` rejects, the engine stops the source, sets status `failed` and reports Music off
  (`aria-pressed=false`). It notifies subscribers, and the provider then dispatches
  `setOn(false)`, so Music stays off until the next click on the Music button. No exception
  escapes, and the rest of the app keeps working.
- **Context state (19.36, 19.37, 19.39)**: a fresh `AudioContext` may report "suspended"
  before it has ever run, and that state alone never turns Music off. The engine keeps a
  `hasRun` flag. `turnOn()` resets it to `false` on every call, then sets it to `true` if the
  context is already `running`; it is also set to `true` once `resume()` resolves or a
  `statechange` reports `running`. A `statechange` to anything but `running` after `hasRun`
  is true (`suspended`, `interrupted`, `closed`) stops the source, sets status `failed` and
  reports Music off until the next click. The provider also dispatches `setOn(false)` for
  this, so releasing a hold can never restart Music. Before `hasRun`, state changes are
  ignored (only a `resume()` rejection fails). Late `resume()` results (resolve or reject)
  and late `statechange` events from an older turn-on attempt or an old context are ignored:
  each handler captures its token and its context and returns unless both are still current.
  The handler also returns at once while the engine's own cleanup runs: a `closing` flag is
  set before `source.stop()` and `ctx.close()` and cleared afterwards, and events are ignored
  whenever the status is not `on`. `turnOff()` does not suspend or close the context, so it
  causes no state change. Resuming still happens only inside a click (19.11).
- **`close()` and StrictMode (19.12, 19.14)**: `close()` increments the token, sets
  `closing`, removes the `statechange` listener, stops and disconnects the source, closes
  the context only if it is open, drops its reference to it, sets status `off`, and clears
  `closing`. It is safe to call more than once. It does not disable the engine: it keeps its
  subscribers, and a later `turnOn()` (a click after `close()`) creates a new context, because
  none is open. The app uses React StrictMode, which in development mounts, unmounts and
  mounts again, so `close()` runs once before the click that first turns Music on, and that
  click must still work. There is never a second open Music context, because `close()`
  closes the old one before a new one can be made.

### React: `components/MusicProvider/index.tsx` (19.9, 19.12, 19.27)
- `MusicProvider` is rendered once above the routes (wrapping `Layout` and its `<Routes>` in
  `App`/`main.tsx`), so a route change never remounts it and there is never a second Music
  engine (19.12). It creates the engine lazily in a `useRef` (not in an effect). The context
  is created only by a click (19.11). One effect subscribes to the engine and returns a
  cleanup that unsubscribes and calls `engine.close()` (19.14). Under StrictMode the effect
  runs, cleans up and runs again, so the subscription is made again in the setup of the
  second run and keeps working after `close()`. The cleanup also resets the provider's
  `MusicState` to `on: false` with no stale hold keys from the closed run, so the state
  matches the closed engine. A real unmount and remount creates a new provider with a new
  engine and `initialMusicState`, so Music starts off (19.8).
- The provider keeps the `MusicState` in a ref and applies each action synchronously: it runs
  `musicReduce`, then calls `engine.applyTarget(targetGain(next))`, then updates React state
  for rendering. Holds therefore take effect in the same call stack as the click or the
  effect that acquires them, never in a later render.
- `useMusic()` returns `{ on, toggle, failed }`. `useMusicHolds()` returns
  `acquire(id): { release: () => void; waitMs: number }`. Internally each acquire adds a
  unique hold key `${id}@${n}` (n is a counter), so two holders that pass the same `id` stay
  independent (19.26). `release` is idempotent (a closure flag plus the no-op reducer) and
  does not depend on the component that called `acquire`, so it still works after that
  component has unmounted (19.32). `acquire` does this in one synchronous call:
  `audibleNow = engine.isAudible()`, `musicReduce(addHold)`, `engine.applyTarget(0)`, then
  `waitMs = micWaitMs(audibleNow, engine.silentDeadlineMs(), nowMs())` (19.29, 19.30).
  `useMusicHold(active: boolean)` acquires in a layout effect while `active` is true and
  releases in its cleanup (19.25). The holders release their own holds, not the engine. When
  the engine reports `off` or `failed` on its own (19.37), including when its context stops
  running after it has been running, the provider dispatches `setOn(false)`, so releasing a
  hold can never restart Music. The click handler's toggle calls `engine.turnOn()` or
  `engine.turnOff()`, applies `setOn`, and then calls `engine.applyTarget(targetGain(next))`.
- Without a provider, `useMusic()` returns off with a no-op `toggle`, `useMusicHold` does
  nothing and `acquire` returns `{ release: noop, waitMs: 0 }` (19.27, 19.30), so existing
  tests are unchanged.
- Music is never saved: no `localStorage`, no setting, no API call. A reload or remount
  starts off (19.8).

### `components/MusicButton/index.tsx` and `Layout` (19.9, 19.10)
A real `<button type="button">` in the right-hand group of the `Layout` header. The group's
order is `NavLinks`, `MusicButton`, `SettingsPanel`: Settings stays last, at the right edge of
the header content, so its open menu (`absolute right-0 top-12 min-w-64`) stays fully on
screen at 360 px (19.9). The Music button has the same size and border style as the Settings
button: `h-10 w-10 shrink-0`. It is icon only: an inline SVG (speaker with waves when on,
speaker with a slash when off, so the state shows by shape and not by colour alone), the same
`aria-label="Background music"` in both states, `aria-pressed` true when Music is on and false
when off, a `title` of "Music on" or "Music off", a visible focus ring and keyboard reach.
There is no visible text. `onClick` calls `turnOn()` or `turnOff()` synchronously. A `failed` engine shows
Music off.

Layout rules (19.10), starting from the current markup (header row `flex max-w-5xl
items-center justify-between gap-4`, a left group with the title and both badges, and a
right group `flex items-center gap-2`): the row gets `max-sm:flex-wrap`, the left group gets
`max-sm:flex-wrap` so the badges can drop under the title, and the right group gets
`max-sm:ml-auto`, so Settings stays at the right edge when the row wraps. From 640 px up the
row does not wrap. The Music button is 40 px high like the Settings button, so the header
keeps its current height at 1280 px and wider (about 72.7 px measured, `HEADER_HEIGHT_PX =
73`), with or without both badges. At 640 px with both badges the header is already about
97 px tall, which is allowed. If the right group does not fit at 360 px, the `NavLinks`
padding is reduced below 640 px (for example `max-sm:px-3`), and nothing else changes.

jsdom cannot check layout (19.41). jsdom tests only check the DOM order (the Music button
immediately before Settings), the classes `h-10 w-10 shrink-0`, `aria-label` and
`aria-pressed`. Layout is checked in a real browser at 360, 640, 768 and 1280 px, with and
without both the Demo mode and Time warp badges, and with the Settings menu open, measuring:
`document.documentElement.scrollWidth <= window.innerWidth`, the header height (about 72.7 px
at 1280 px), non-overlapping `getBoundingClientRect()` boxes for the header controls, and
the Settings menu fully inside the viewport. `frontend/package.json` has no browser test
runner (no Playwright or Cypress), so this is a manual check in a real browser with DevTools,
and the results are recorded in the task notes. No package is added.

### Holds (19.17 to 19.27)
Every hold uses a distinct id, is idempotent on release, and is a no-op without a provider.
1. **CassettePlayer (19.20)**: `useMusicHold(playerActive)`, where `playerActive` is ONE
   boolean: `status === "playing" || status === "paused" || status === "flipping"` from the
   existing `useTapePlayer` status (interludes are inside `playing`). `useMusicHold` acquires
   in a layout effect whose only dependency is that boolean. A change among playing, paused
   and flipping leaves the boolean true, so no cleanup runs and no new hold is taken. The
   cleanup releases when the boolean turns false (`stopped`, `finished`, `idle`) and on
   unmount. The hold starts in the same commit as the PLAY status change, before paint, and an
   overlap of up to 50 ms with the focus sound (the silence ramp) is allowed. Focus audio
   follows Requirement 10 at all times, including while the player holds the Music. Taking or
   releasing a Music hold never starts, stops or changes focus audio.
2. **RecallPanel and `useRecall` (19.21, 19.22, 19.29 to 19.35)**: one hold per REC
   attempt, taken in `begin()` of `frontend/src/hooks/useRecall.ts`. The existing statuses
   (`idle`, `notice`, `starting`, `recording`, `stopped`) do not change, and no new status is
   added: the wait and the pending microphone request both show as `starting`. The
   `RecallPanel` takes no hold of its own, because the hook's hold (taken before `starting`
   is set and kept until the microphone has stopped) already covers the whole `starting` and
   `recording` period wherever the panel is used (19.21). `onRecordingChange` and effects are
   not used for the hold, because they run after `getUserMedia` and would silence the Music
   too late (19.22).

   `begin()` after the change, in order:
   1. `const attempt = ++attemptRef.current;`
   2. Synchronously, before `setStatus("starting")`: `const { release, waitMs } =
      acquire(\`recall#${attempt}\`)`. The release closure is local to this call of `begin()`
      and also saved in the provider's hold set, never in React state, so it survives the
      panel unmounting. `acquire` has already called `engine.applyTarget(0)`.
   3. `setStatus("starting")`, `setShortHint(false)`.
   4. If `waitMs > 0` (Music was audible, 19.29): `await new Promise(r => setTimeout(r,
      waitMs))` (a normal timer, not the AudioContext clock). Then check `attempt ===
      attemptRef.current && aliveRef.current`. If the check fails, call `release()` and
      return without calling `getUserMedia` (19.31). If `waitMs === 0` (Music off, failed,
      already silent, or no provider, 19.30) there is no timer and no extra `await`:
      `getUserMedia` is called synchronously in the same call as `begin()`.
   5. `getUserMedia`. If it is cancelled (`finish(true)` bumps `attemptRef`) or the component
      unmounts while it is pending, the attempt KEEPS its hold until the request settles
      (19.32). On success with a stale attempt, stop every track of the returned stream, THEN
      call `release()`. On denial or error, call `release()`, and show the typing fallback
      (the existing reason text, status `idle`) only when the attempt is current and the
      component is mounted.
   6. `new MediaRecorder(stream)` throws: stop the tracks, `release()`, typing fallback for a
      current mounted attempt, status `idle` (the existing catch, plus the release).
   7. When the recorder is ready, store `recordingHoldRef.current = release` (the hold of the
      attempt that is recording). Wrap `recorder.start()` (and the speech start that precedes
      it) in a new try/catch: on failure set `take.discard = true`, clear `recorderRef`,
      `takeRef` and `streamRef` (after `teardown()`, which clears the timer, aborts speech
      recognition and stops the stream tracks), clear `recordingHoldRef`, `release()`, and for
      a current mounted attempt set the existing fallback reason and status `idle` (19.34). The
      status never stays `starting` after an error.

   `finish(cancelled)` keeps its steps (bump `attemptRef`, mark `take.discard`,
   `recorder.stop()`, `teardown()`, `announce(false)`) and then releases
   `recordingHoldRef.current` (and clears it) AFTER `recorder.stop()` and `teardown()` have
   stopped the stream tracks, without waiting for `onstop` or for the recording to be saved
   (19.33). It releases only the hold of the attempt that is recording. It never releases the
   hold of a newer attempt that is still waiting or pending, and an older attempt never
   releases a newer attempt's hold, because each attempt owns its own closure. This covers the
   normal stop, the 90 s auto-stop (`finish(false)` from the timer), cancel and the unmount
   cleanup (`finish(true)`). `release` is idempotent, so a second call is harmless.

   The order of events for one attempt is therefore: Music silent (`applyTarget(0)`, plus the
   `waitMs` wait when needed), `getUserMedia` called, tracks stopped, hold released (19.35).
3. **JCard (19.23, 19.24, 19.40)**: changes to `components/JCard/index.tsx`, which today has
   a module-level `active` (`{ handle, onStopped }`), `stopActive()`, and per-row `mounted`,
   `ownStop` and a local `ended` flag in `onPlay`.
   - Add a module-level `playSeq` counter and a module-level `Map<number, () => void>` named
     `holds` (attempt number to release closure), plus `releaseHold(attempt)`: it reads the
     closure, deletes the entry, then calls it, so it is idempotent. Extend `active` with the
     attempt number: `{ handle, onStopped, attempt }`. Because the closures live in the module
     map, a hold can be released after the row that took it has unmounted.
   - In `onPlay`, the `playing` branch (Stop) still only calls `stopActive()` and takes no
     new hold. Otherwise, right after the `busy` check and BEFORE `stopActive()` and before
     any await: `const attempt = ++playSeq; holds.set(attempt, acquire(\`jcard-play#${attempt}\`)
     .release);`. Only then call `stopActive()` for the old row. At no moment between the
     Play press and the end of playback is the hold count zero.
   - `stopActive()` also calls `releaseHold(a.attempt)` for the playback it stops, after
     `a.handle.stop()` and `a.onStopped()`.
   - A local `keep = false` is set to true only after `active = { handle, onStopped, attempt }`
     is assigned. A `finally` block calls `releaseHold(attempt)` when `keep` is false. That
     covers load failure (the `catch`), no recording ("No recording on this device"), the
     `!mounted.current` early return (after `handle.stop()`) and the `ended` early return.
     The `onEnded` callback also calls `releaseHold(attempt)` (idempotent). Only the closure
     of its own attempt is ever released.
   - Unmount while loading (19.23): the row is gone, but the `getRecording` /
     `playRecording` promise settles later. The hold is kept until loading has settled and any
     playback handle has been stopped: the `!mounted.current` branch stops the handle first,
     and only then the `finally` releases that attempt's hold from the module map, so the hold
     is neither leaked nor released early.
   - Unmount during playback (19.23): the unmount effect calls `stopActive()` when the row owns
     the active playback. It stops the playback first (`a.handle.stop()`) and then releases
     that attempt's hold.
   - Two rows loading at once: each has its own attempt hold from its own press. They finish
     in either order. The existing rule that the last row to finish starts playing and calls
     `stopActive()` on the other is unchanged, and each attempt releases only its own hold, so
     the Music holds never drop to zero while either row is loading or playing.

Overlapping holds are independent: Music is silent until every hold is released (19.18).
Releasing while Music is off keeps it off (19.19).

### Audio contexts
The app has several `AudioContext`s (focus audio, decayed playback, recording and Music).
"One Music engine" (19.12) means one Music engine and one Music context; it does not limit
the others.

## Lamp post and lightning (Requirement 17.28 to 17.44)

Both effects are frontend only and decorative. They are approved exceptions to the product
rule that the horror reflects app state, with the same status as the Swing ghost (17.24,
17.35). They show and imply nothing about any tape.

**Separability**: task 22.3 builds the Lamp post, the Lamp light, `lampHaloDiameter` and the
lamp-only timing and flash-safety code: `nightSkyKeyframes()` (lamp only), `flashIntervals`,
`flashStarts`, `flashCount` and `FLASH_EPS`. All of these must work without any lightning
code or constants. Criteria 17.41 and 17.43 always apply, and without lightning they cover
the Lamp light only. Task 22.4 (the Lightning bolts, 17.37 to 17.40 and the lightning parts
of other criteria) extends the same keyframes and flash-safety code to cover both effects,
and can be removed without touching the Lamp or the Music (Requirement 19). In 22.3
`nightSkyKeyframes()` returns `{ lamp }`; task 22.4 extends it to also return `leftBolt` and
`rightBolt`. Only the Lamp light and Lightning bolts share the 40 s Night sky
cycle and start together (17.32). The Moon halo, Fog layer, Grave lights, Swing and Swing
ghost keep their own timing.

### Constants and pure functions (`domain/nightSky.ts`, 17.36)
```ts
export const NIGHT_SKY_CYCLE_SEC = 40;          // 17.32
export const LAMP_DIM_START_SEC = 18;           // 17.31
export const LAMP_DIM_END_SEC = 20;             // 17.31
export const LAMP_DIM_COUNT = 6;                // 17.31, 3 per second
export const LAMP_MIN_BRIGHTNESS = 0.25;        // 17.31
export const LAMP_HALO_MAX_PX = 80;             // 17.30
export const LIGHTNING_LEFT_STRIKE_SEC = 12;    // 17.38
export const LIGHTNING_RIGHT_STRIKE_SEC = 28;   // 17.38
export const LIGHTNING_RISE_SEC = 0.1;          // 17.39
export const LIGHTNING_FADE_SEC = 0.5;          // 17.39
export const LIGHTNING_PEAK_OPACITY = 0.6;      // 17.39
export const LAMP_DIP_SEC = (LAMP_DIM_END_SEC - LAMP_DIM_START_SEC) / LAMP_DIM_COUNT; // 1/3 s
export const FLASH_EPS = 1e-12;                 // 17.43, edge tolerance for flashCount
export const TREE_VIEWBOX_HEIGHT = 520;         // 17.30, tall narrow viewBox (128 x 520)
export const LAMP_HALO_MAX_VB = 16;             // 17.30, halo diameter cap in viewBox units
```
(`LAMP_HALO_MAX_PX = 80` is the 17.30 cap on screen. The `LIGHTNING_*` constants and
`lightningOpacity` belong to task 22.4. Everything else, including `FLASH_EPS`,
`flashIntervals`, `flashStarts` and `flashCount`, is built in task 22.3 for the lamp only,
and task 22.4 extends it with both bolts.)
- `lampBrightness(tSec, width, height, reducedMotion): number`. It returns 0 when the lamp is
  not drawn (`!swingEnabled(width, height)`, 17.28). Otherwise it returns 1 with reduced
  motion (17.42) and outside 18 s to 20 s of the cycle (`tSec` is taken modulo 40). Inside
  that window the dip period is `(20 − 18) / 6 = 1/3` s, and with `u` the position inside the
  current dip (0 to 1) the brightness is `0.25 + 0.75 × |2u − 1|`: one smooth fall to 0.25 and
  one rise back to 1 per dip, so exactly 6 minima and never below 0.25 (17.31). Summary
  (17.44): 0 when not drawn; when drawn, 1 under reduced motion and outside 18 s to 20 s,
  and otherwise a value within 0.25 to 1.
- `lampHaloDiameter(viewportHeight): number` = `Math.min(LAMP_HALO_MAX_VB, LAMP_HALO_MAX_PX
  / (treeBoxHeight(viewportHeight) / TREE_VIEWBOX_HEIGHT))` in viewBox units (17.30). It is
  used only when the lamp is drawn, so `treeBoxHeight > 0`. The `meet` SVG's on-screen scale
  is `min(gutterWidth / 128, boxHeight / 520)`, which is at most `boxHeight / 520`, so
  `diameter × scale ≤ 80` CSS px at every supported window size. The tree SVG is not resized
  or clamped, and 17.22 is unchanged.
- `lightningOpacity(side, tSec, width, height, reducedMotion): number`. It is 0 when
  `!swingEnabled`, or with reduced motion (17.42), or outside the side's strike window.
  From the strike time it rises linearly to 0.6 over 0.1 s and then falls linearly to 0 over
  0.5 s, one flash with no second flicker (17.39). The left strike starts at 12 s and the
  right at 28 s (17.38), so the peak of 0.6 is at 12.1 s (left) and 28.1 s (right), and the
  opacity is 0 again at 12.6 s and 28.6 s.
- `flashIntervals(width, height, reducedMotion): readonly { start: number; end: number;
  kind: "lamp" | "lightning" }[]`. Lamp flash k (k = 0 to 5) starts at `LAMP_DIM_START_SEC +
  k × LAMP_DIP_SEC` and ends at `start + LAMP_DIP_SEC`, when the lamp is fully bright again.
  In task 22.3 the list holds the lamp flashes only. Task 22.4 adds the lightning flashes:
  one starts at its strike time (12 or 28) and ends at `start + LIGHTNING_RISE_SEC +
  LIGHTNING_FADE_SEC` (0.6 s later). The list is empty when nothing is drawn
  (`!swingEnabled`) or with reduced motion (17.42). Lamp flashes only exist when the lamp is
  drawn, and lightning flashes only exist when the bolts are drawn and motion is allowed
  (while lightning is not built, only the lamp flashes remain).
- `flashStarts(width, height, reducedMotion): readonly number[]` returns the `start` of every
  item of `flashIntervals` (17.43).
- `flashCount(width, height, reducedMotion, windowStartSec): number` counts the flashes whose
  START lies in the half-open window `[t, t + 1)` (t included, t + 1 excluded), wrapping
  across the 40 s cycle (17.41). For each start `s`, compute `d = ((s − t) mod 40 + 40) mod
  40`; treat `d >= 40 − FLASH_EPS` as 0; count the flash iff `d < 1 − FLASH_EPS`. The total is
  over the Lamp light and Lightning bolts together, and is at most 3. It does NOT cover the
  Grave lights or any other animation, and the design makes no claim about the whole page.
  Reference for tests: in thirds of a second the lamp starts are the integers `54 + k` (k = 0
  to 5), the lightning starts (task 22.4 only) are 36 and 84, and the cycle is 120 thirds, so the reference
  count for a window starting at an integer `w3` (thirds) is the number of starts `s3` with
  `((s3 − w3) mod 120 + 120) mod 120 < 3`.
  Arithmetic: the starts 18, 18.333…, 18.667…, 19, 19.333…, 19.667… are 1/3 s apart, so a
  half-open window of length 1 contains at most 3 of them. A lightning start is at least
  5.33 s from the nearest lamp start (12 to 18, 20 to 28 are the gaps; the lamp starts end at
  19.667) and 16 s or more from the other bolt, so a window that holds a lightning start
  holds no other flash. The total is therefore at most 3, and with the lamp only (task 22.3)
  it is at most 3 for the same reason.
- The no-overlap check compares the intervals `[start, end)` of every lamp flash with those of
  every lightning flash (17.41): lamp flashes cover `[18, 20)` and lightning flashes
  `[12, 12.6)` and `[28, 28.6)`, which are disjoint, also across the restart at 40 s.
- `nightSkyKeyframes()` builds the percentages from the constants above (17.36). In task 22.3
  it returns `{ lamp: Keyframe[] }` only and needs no lightning code. Task 22.4 extends it to
  `{ lamp: Keyframe[]; leftBolt: Keyframe[]; rightBolt: Keyframe[] }`. For example the lamp
  dip k starts at `(18 + k/3) / 40 × 100 %`, its low point is half a dip later, and the left
  bolt (task 22.4) rises at `12/40 = 30 %`, peaks at `12.1/40 = 30.25 %` and is 0 again at
  `12.6/40 = 31.5 %`. The CSS gets
  these from `nightSkyKeyframes()` (a generated `<style>` string or a style object), so no
  number is written twice.
- `nightSkyMotion(reducedMotion)` is not changed by this extension.

### CSS (17.32, 17.33)
Keyframes `lamp-flicker` (on the lamp light's `opacity`), `lightning-left` and
`lightning-right` (on the bolt's `opacity`; no transform is needed) all use
`animation-duration: 40s`, `animation-iteration-count: infinite` and a `linear` timing
function, with no delay. The lamp light and both bolts mount in the same commit and so start
together (17.32). Only these animations share the 40 s cycle. The Moon halo, Fog layer, Grave
lights, Swing and Swing ghost keep their own durations and are not restarted or retimed
(17.32). The `lamp-flicker` animation is set on the group that holds the lamp light and its
halo, so both dim together by `opacity` only. No JavaScript timer, `requestAnimationFrame` or
state drives them (17.33). Only `opacity` and `transform` are animated (17.20). Reduced
motion follows 17.42 (also referenced by 17.17): with `useReducedMotion` true no bolt is
rendered, and the lamp light is drawn steadily at full brightness with no animation class and
no animation style, the same rule as the Swing.

### Drawing
- **Lamp post (17.28, 17.29)**: inside the `RightTree` SVG, drawn only when
  `swingEnabled(width, height)` is true. It is a plum-950 post, under the large branch and
  clear of the trunk and every branch, with its base at the bottom of the viewBox. It has a
  thin `condition-haunted` outline at `stroke-opacity` at most `TREE_OUTLINE_MAX_OPACITY`
  (0.5) with `vector-effect: non-scaling-stroke` and no filter, blur or shadow. This
  extends the narrow exception of 17.18 to the Lamp post, as that criterion states.
- **Lamp light and halo (17.30)**: the light is a small shape in `condition-worn`. The halo
  is a circle with a flat, semi-transparent `condition-worn` fill: no filter, no blur, no
  shadow and no gradient. It may dim together with the lamp light, by `opacity` only (the same
  `lamp-flicker` keyframes on the group that holds both), but its size never animates. The
  "no glow" rule of 17.18 applies to the tree and Lamp post outlines. The halo diameter is
  `lampHaloDiameter(viewportHeight)` viewBox units. The `RightTree` SVG scales by `meet`, so
  the on-screen scale is `s = min(gutterWidth / 128, boxHeight / 520) ≤ boxHeight / 520`, and
  the halo is `diameter × s ≤ 80` CSS px at every supported window size. Examples: at
  1280 × 720 the box is 507 px, `s = min(128/128, 507/520) = 0.975`, the diameter is 16 and
  the halo is about 15.6 px. At 3840 × 2160 the box is 1947 px, `s = min(1408/128, 1947/520)
  = 3.74`, so 16 × 3.74 = 60 px. The 16-unit cap alone would exceed 80 px only when the box
  is taller than 2600 px (a viewport height above 2813 px), and from there the diameter
  shrinks below 16 so the halo never passes 80 px. The tree SVG is neither resized nor
  clamped, and 17.22 is unchanged.
- **Lightning bolts (17.37 to 17.40)**: one jagged bolt per gutter, a thin `plastic-100`
  polyline path in a `<g>` placed first in paint order, before the tree paths, so it is behind
  the tree. The left bolt is in the `LeftTree` SVG and the right bolt is in the `RightTree`
  SVG. There is no filter, blur, glow, thunder sound or gutter-wide or full-screen flash
  element, and the bolt is small relative to the gutter (17.40). Drawn only when
  `swingEnabled` is true and motion is allowed (17.37). `plastic-100` is the narrow
  exception stated in 17.18.
- **Common (17.34, 17.35)**: the lamp, light, halo and bolts are `aria-hidden="true"`, hold
  no text, use `pointer-events: none`, and use Tailwind tokens (classes or CSS variables, no
  inline hex). They lie inside the Tree box, below the 73 px header and at least 140 px
  above the bottom, so they are never behind text or a control.
- **Contrast (17.16, 17.34)**: the effects sit only in the empty Side gutters, outside the
  text column, and the dimmed graveyard layer is not touched, so text, button and condition
  label contrast is unchanged.

## Error handling
- Network failure during a session or recall, MVP: the timer, audio and local recording never
  stop. Each event and recall carries a `client_event_id` and is retried a few times at a fixed
  interval (about 5 s, in order). The backend ignores duplicate IDs, so retries are safe. A
  recall shows "scoring pending" until the response arrives. When a response arrives, the
  frontend shows the API values.
- Network failure, Optional (full Requirement 13): the queue is persisted in `localStorage`,
  delivered in order with exponential backoff (1 s doubling to 30 s), predicted strength is
  labelled "unsynced", a 4xx drops the item, and the queue resumes on the next page load.
- Microphone denied, speech unsupported or speech error: switch to the typing box and still
  score the recall.
- Browser storage full or IndexedDB unavailable: skip saving the audio, show a notice, and
  still submit the recall text.

## Testing strategy
- **Property-based (Hypothesis, backend)**
  - `strength_at` is an integer in 0–100 and non-increasing in elapsed time.
  - Stability is always in [0.25, 60] after any `review` or `apply_penalty`; penalties never
    raise it; for the same state, a higher score never gives a lower stability.
  - `is_due` matches `next_review_at` (due exactly at and after it); a score ≥ 0.6 gives base
    100 and never lowers strength.
  - `condition` is monotonic; `tape_strength` lies between the min and max track strength and
    is at least 1 unless every recorded track is 0; `tape_condition` is Dead exactly when
    `is_ghost`.
  - Stopping an ended session returns the same summary and applies no second penalty.
  - `recall.score`: in [0, 1], equals matched/total, case-insensitive, never lowers when text
    is appended, 0 for empty text, 1 when all terms are present. Appending "s" to a
    single-word term in the text still matches, "cells" matches "cell", and "cellular" and
    "excellent" do not.
  - `validate_side` and `validate_tape`: capacity, adjacency, key term rules, Demo mode
    minimum, and unchanged short tracks staying valid after Demo mode is turned off.
  - `virtual_now`: never decreases; equals real time at scale 1; `set_scale` keeps virtual
    time continuous.
  - `sample_tape`: valid, deterministic, one track in each of Mint, Worn (due), Warped,
    Haunted.
  - Event and recall application is idempotent per `client_event_id`.
- **Property-based (fast-check, frontend)**
  - `strength.ts` and `clock.ts` match the backend results for random inputs.
  - `effects.ts`: `effectsFor` intensity never increases with strength; reduced motion zeroes
    visual wobble and flicker; `fadeGain` is monotonic and bounded; gain is 0 when muted.
  - Countdown never goes negative and reaches zero exactly at `itemEndsAt`.
  - Optional: `eventQueue.ts` delivery order equals occurrence order, retry delay is in
    [1, 30] s and non-decreasing, queue empties after all acks.
  - `haunting.ts`: `figureFor` is total over `Condition` and returns the same figure for any
    strength inside a condition's band (Mint/Worn/Warped → "none", Haunted → "ghost",
    Dead → "reaper").
  - `shelfLayout.ts`: `layoutShelf` places every input tape exactly once, preserves input
    order (concatenating the planks reproduces the input), puts at most `perPlank` tapes on
    any plank, and never leaves an earlier plank with room while a later plank holds tapes
    (filled before moving to the next).
  - `nightSky.ts` (Requirement 17): for any viewport width, any viewport height and any
    reduced-motion setting, `swingEnabled` is true exactly when the width is at least 1280
    and `treeBoxHeight(height) > 0`; `treeVariant` is `"small-left"` below 640 px, `"plain"`
    from 640 to 1279 px, `"outlined"` from 1280 px with a Tree box and `"none"` from 1280 px
    without one; `swingCssDurationSec() * 2` equals the swing period of 4; and
    `swingGhostEnabled` is true exactly when `swingEnabled` is true and motion is allowed;
    for any width, height, setting and time `tSec`, `swingGhostOpacity` is within 0 to 0.45,
    and is 0 whenever the ghost is not enabled; `nightSkyMotion(true)` returns 0 for every animation setting including the
    swing period and angle, while `nightSkyMotion(false)` has `haloPeriodSec >= 4`,
    `lightFlickerHz <= 8`, a swing period of 4 and a swing angle of 8.
- **Property-based (fast-check), `domain/music.ts`** (Requirement 19.17 to 19.19, 19.26,
  19.28): for any sequence of `setOn`, `addHold` and `releaseHold` actions, including repeated
  releases and releases of unknown ids, `targetGain` is 0 when Music is off or any hold is
  active and exactly 0.2 otherwise, and is never above 0.2. A release never changes `on`
  (never turns Music on). Releasing an id twice gives the same state as releasing it once.
  Adding and then releasing the same id restores the previous target.
  `micWaitMs` (19.29, 19.30): for any inputs the result is always in [0, 60] and never
  increases as `nowMs` increases. It is 0 when Music is silent, off or there is no provider
  (`audibleNow` false and `silentDeadlineMs` null), exactly 60 when `audibleNow` is true, and
  only the remaining time `clamp(silentDeadlineMs − nowMs, 0, 60)` during a ramp (a second
  hold waits until 60 ms after the ramp started, and 0 once that moment has passed).
- **Property-based (fast-check), `nightSky.ts` lamp, task 22.3** (17.28 to 17.36, 17.41 to
  17.44, lamp only, no lightning code needed): for any time, width, height and
  reduced-motion setting: `lampBrightness` is 0 when not `swingEnabled` (width at least 1280
  and height − 213 above 0); when drawn it is within [0.25, 1], exactly 1 outside 18 s to 20 s
  and with reduced motion, and has exactly `LAMP_DIM_COUNT` minima between 18 s and 20 s
  (sampled finely). `lampHaloDiameter` is at most 16 for every valid height, including
  heights above 2813 px, and `diameter × (treeBoxHeight ÷ 520)` is at most 80. The exact lamp
  flash starts are 18, 18⅓, 18⅔, 19, 19⅓ and 19⅔ s (`flashStarts` equals them, 17.43), and
  the lamp-only `flashCount` never exceeds 3 in any 1 s window `[w, w+1)` modulo 40 s,
  including windows that start exactly at a flash start, windows that cross the restart at
  40 s and windows checked against the integer-thirds reference. `flashStarts` and
  `flashCount` are empty or 0 when the lamp is not drawn and with reduced motion.
- **Property-based (fast-check), `nightSky.ts` lightning and combined flashes, task 22.4**
  (17.37 to 17.41, 17.43): `lightningOpacity` is within [0, 0.6], 0 outside the strike
  windows, 0 when not drawn and with reduced motion, starts at 12 s (left) and 28 s (right),
  peaks at 12.1 s (left) and 28.1 s (right), and has one flash per strike with no second
  rise. `flashStarts` also holds the exact starts 12 and 28. The combined `flashCount` (lamp
  and both bolts) never exceeds 3 in any 1 s window `[w, w+1)` modulo 40 s, including windows
  that start exactly at a flash start and windows that cross the restart; the lamp dim
  window and either lightning flash never overlap. The counting rule is the approved
  definition in "Lamp post and lightning".
- **Unit (Vitest), `musicLoop.ts`** (19.2 to 19.6): the main tests run at `MUSIC_LOOP_RATE`
  and the length is also checked at other rates; the wind RMS at 24 kHz is within 15% of
  the wind RMS at 48 kHz; the length is exactly 24 × sampleRate;
  two calls return identical samples; every sample is finite; RMS is within a tolerance of
  0.18; the peak is below 0.88; the wrap is smooth (the jump between the last and first
  samples, and the RMS difference between the first and last 50 ms, are not larger than the
  same measures inside the loop); the wind layer is built from 24 s plus 1 s of filtered
  noise, crossfaded so that the last output sample leads into the first, and the result is
  exactly 24 s; every note and bell attack lasts at least 20 ms. The
  existing `focusAudio` tests stay as they are and must keep passing (19.7).
- **Engine (Vitest, mocked `AudioContext` factory, task 22.1)** (19.2, 19.11 to 19.19,
  19.36 to 19.39): no `AudioContext` exists and no loop is generated before `turnOn()`; the
  `AudioBuffer` is 24 s long at 24000 Hz even when `ctx.sampleRate` is 48000 or 96000; a
  second engine reuses the cached loop data and each buffer is a copy; the `AudioParam` mock
  follows the spec for `cancelAndHoldAtTime`, a hold long after the fade-in has finished
  fades from 0.2 over 50 ms (about 0.1 after 25 ms, exactly 0 after 50 ms) and the engine
  never calls `cancelAndHoldAtTime`; the gain value is 0 before the
  source starts, including when Music is turned on during a hold, and a hold keeps it at
  exactly 0 with no fade-in scheduled; a new hold taken while `resume()` is pending keeps the
  Music silent when the source starts; the 50 ms silence and the 2 s fade-in are read from the
  recorded gain automation; a hold interrupts a fade-in; `applyTarget()` before the source
  starts only stores the target and schedules nothing; off and on again reuses one context
  and the factory is called once; `turnOn()` while Music is on starts no second source;
  `turnOff()` stops and disconnects the source and does not suspend or close the context; a
  context that cannot be reused is closed before another is created, so there are never two
  open contexts; every context-state rule: "suspended" before the first run does not turn
  Music off (19.36), a `resume()` rejection or a stop after running turns Music off until the
  next click (19.37), turning Music off while `resume()` is pending never starts it later
  (19.38), the engine's own cleanup state changes are ignored (19.39), `hasRun` is reset on
  every `turnOn()` and is true at once for a running context; late `resume()` results
  (resolve and reject) and late `statechange` events from an older turn-on attempt or an old
  context are ignored; `close()` can be called twice, and after `close()` a click creates a
  new context and Music plays; turning Music off partway through a fade-in, adding a hold,
  then turning Music on again uses a new `GainNode` that stays at exactly 0, and the old
  `GainNode` is disconnected; the `micWaitMs` inputs (`isAudible`, `silentDeadlineMs`) with
  an injected wall clock.
- **Provider, player, microphone, J-card and button (Vitest + RTL, mocked `AudioContext`
  factory, task 22.2)** (19.8 to 19.35, 19.40, 19.41): the provider is tested inside
  `React.StrictMode` (mount, unmount, mount again): the engine subscription still works, a
  click then turns Music on, and there is never a second open context; a real unmount and
  remount starts with Music off and nothing stored; no `AudioContext` before the button
  click; one engine and one context across route changes (`MemoryRouter` navigation); a
  context that stops after running sets Music to off, and a later hold release does not
  restart it; releasing a hold while Music is off never turns it on; overlapping holds.
  Player: the hold is taken for playing, paused and flipping and released for stopped,
  finished and unmount; changing between playing, paused and flipping keeps the same hold
  (no release and no new acquire); focus audio calls (start, stop, volume) do not change
  because of Music holds. Microphone (19.29 to 19.35): no wait when Music is off, silent or
  there is no provider, and `getUserMedia` is called synchronously in `begin()`; a 60 ms
  `setTimeout` wait when Music is audible, and only the remaining time for a second hold
  during the ramp; cancel and unmount during the wait release the hold and never call
  `getUserMedia`; cancel and unmount while `getUserMedia` is pending keep the hold until the
  request settles, followed by both success (tracks stopped, then release) and denial
  (release); overlapping attempts never release each other's hold; every error (denied,
  `MediaRecorder` constructor, `recorder.start()`) stops the tracks, releases the hold and
  shows the typing fallback for a current mounted attempt; the order is "music silent,
  `getUserMedia` called, tracks stopped, hold released" (call order checked with spies); a
  cancelled or unmounted attempt keeps its hold until its pending request settles; `finish()`
  releases after `recorder.stop()` and stopping the tracks, without waiting for the save.
  J-card (19.23, 19.24, 19.40): the new hold is taken before `stopActive()`; Stop takes no
  new hold; load failure, no recording, playback end and stop each release only their own
  attempt's hold; unmounting while loading keeps the hold until loading settles and the
  handle has been stopped; unmounting during playback stops playback, then releases; two rows
  loading and finishing in either order never leave a moment without a hold. Without a
  provider the hooks do nothing and existing component tests stay green; Web Audio failure
  shows Music off without breaking the app. Button: it is directly before Settings in the DOM,
  has the classes `h-10 w-10 shrink-0`, the fixed `aria-label="Background music"` in both
  states, `aria-pressed` true or false, and a different icon for on and off; there are no
  "Music on" or "Music off" visible text tests (the `title` may say it). jsdom does not check
  layout. Layout (19.9, 19.10, 19.41) is checked only in a real browser (see the browser
  checks above). Every existing audio test is kept.
- **Component (Vitest + RTL), `NightSky` lamp (task 22.3) and lightning (task 22.4)**
  (17.28 to 17.44), at 1440x900, 1440x200, 1024x768, 480 px and with reduced motion: at
  1440x900 the lamp post and halo are in the `RightTree` SVG and the lamp animation has a
  `40s` duration (22.3); with lightning built, a bolt is in each tree SVG before the tree
  paths and the bolt animations have a `40s` duration (22.4); at 1440x200, 1024x768 and 480 px
  there is no lamp, no halo and no bolt; with reduced motion there is no bolt and the lamp is
  present with no animation class and no animation style. The look of the lamp, the halo
  size on large windows and the bolt shape are checked by eye, and in a real browser at
  1280x720, 1440x900 and 1920x1080 and with reduced motion (the lamp must be easy to see and
  must not touch the tree).
- **Unit/API (pytest)**: each endpoint, listener scoping, 400/403/409/422 paths, recall text
  not stored.
- **Component (Vitest + RTL)**: keyboard controls, reduced-motion fallbacks, Recorder
  capacity and key term errors, typing fallback when `SpeechRecognition` is missing, the
  "The tape remembers…" toast.
- **Component (Vitest + RTL), `NightSky`** (Requirement 17): the root has `aria-hidden="true"`
  and `pointer-events: none` and is fixed with a z-index below content; it has no text
  content; rendering `Layout` mounts exactly one `NightSky`, as the first child, with
  `SpookyDecor` still after the footer; with a 1440x900 viewport (mocked `matchMedia` and
  window size) the `LeftTree` SVG contains the Swing group and the Swing ghost in one SVG,
  the Right tree is a separate SVG, and neither tree nor the Swing is inside the dimmed
  graveyard group; at 1440x200 (no Tree box) neither tree nor Swing is drawn; at 1024x768
  both trees are in the dimmed layer with no outline, Swing or ghost; at 480 px only the
  small Left tree is drawn and the Right tree is not; the Swing's CSS `animation-duration`
  is `2s` (`SWING_PERIOD_SEC / 2`) with `animation-direction: alternate`, while the ghost
  keeps its own `10s` cycle; the trees, Swing and ghost are `aria-hidden` and have no text;
  with `useReducedMotion` mocked to true no element has an animation class or animation
  style, there is no Swing ghost, the still Swing is in the DOM at 1440x900, and the Moon,
  the trees (as above for each size) and the Graveyard silhouette are still in the DOM. The
  73 px header and 140 px bottom clearance, the trunk base looking rooted on the hills and
  the nothing-cropped fit at 1280x720 are checked by eye. Visual look (colours, shapes,
  contrast) is checked by eye, not by automated tests, because it is UI rendering.
- **Component (Vitest + RTL), `SpookyDecor`** (Requirement 16): at 1024 px there are 3–5
  candles in total; at 360 px there are exactly 3 candles (2 in the left group, 1 in the
  right group) and one pumpkin per group; the middle of the strip is empty; the two groups
  do not overlap and have no clipping style; the strip is still after the footer.
- **Stylesheet (Vitest), `src/styles/index.css`** (Requirement 18): see the Ghost pointer
  section above.

## Optional (not in the MVP)

### Mixtape DJ planner (Requirement 14)
The `PlannerProvider` interface stays in the plan so the planner can be added later.
```python
class PlannerProvider(Protocol):
    def plan(self, tasks: list[TaskIn], length: TapeLength, style: FocusStyle) -> PlanOut: ...
```
`FocusStyle` presets: `pomodoro = (track 25, interlude 5)` (default), `deep_work = (track 50,
interlude 10)`. A task carries 3–5 key terms. Endpoint `POST /api/planner`
`{tasks, length, style?}` → `{plan, left_out}` (not saved).

`rule_based.py` (default):
1. `effective_track = min(style.track, side_capacity(length))` (Deep work on C60 → 30).
2. Round each task estimate up to at least the minimum track minutes.
3. Split a task longer than `effective_track` into `n = ceil(minutes / effective_track)`
   parts of near-equal length (sizes differ by at most 1), named `"<task> (part N)"`, each
   keeping the task's key terms.
4. Process tasks in input order. Try to place all of a task's parts (each followed by an
   interlude of `style.interlude`, never splitting a track across sides) on Side A then Side
   B. If the whole task does not fit, discard the attempt, add it to `left_out`, and continue
   with the next task.
5. Drop a trailing interlude on a side when it does not fit.

`llm.py` is enabled when `PLANNER_PROVIDER=llm` and an API key is set. It asks the model for a
JSON plan, validates it with `validate_tape`, and falls back to the rule-based planner on any
error.

### AI feedback on recalls and tape trading (Requirement 15)
- Feedback: `POST /api/tracks/{id}/feedback` takes the recall text, asks the LLM provider
  for two sentences about the missed terms, returns them, and stores nothing.
- Trading: `POST /api/tapes/{id}/share` returns a short link token that maps to a read-only
  plan (title, length, topics, key terms). `POST /api/shared/{token}/copy` creates a new tape
  on the caller's shelf with all tracks unrecorded.

### Other Optional items
Ghost whispers, the strength history sparkline on the J-card, and the full offline queue are
described above and in the tasks.

