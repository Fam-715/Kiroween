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
  (17.17, 17.26). Below 1280 px there is no Swing or ghost in either setting.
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

