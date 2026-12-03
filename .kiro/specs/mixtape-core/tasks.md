# Implementation Plan

Eleven days. Tasks are split into **MVP** (must ship) and **Optional** (only if time
allows), and the MVP is ordered so a playable demo exists as early as possible. Task numbers
are stable labels, not the execution order; follow the order they appear in.

The core loop: record a tape → play to focus → REC to recall → score → decay → restore.

Effects and the offline queue run only in the browser (frontend domain). The backend owns
scoring, stability and strength, and applies each event once (idempotent on
`client_event_id`).

## MVP

### Phase 1: Playable demo (target: days 1–4)

- [x] 1. Scaffold the project
  - Create `backend/` with FastAPI, SQLModel, pytest, Hypothesis (managed with uv) and a
    health check endpoint `GET /api/health`.
  - Create `frontend/` with Vite + React + TypeScript, Tailwind, Framer Motion, Vitest,
    React Testing Library, fast-check.
  - Add `.env.example` files (backend includes `ALLOW_TIME_WARP=false`) and CORS for the
    frontend dev origin.
  - _Requirements: none (setup)_

- [x] 2. Backend domain logic (pure functions)
- [x] 2.1 `domain/schedule.py` (side capacity, minimum track minutes by Demo mode, side and
  tape validation including 3–5 unique key terms)
  - Property tests: random valid tapes pass; adding any item over capacity fails; remaining
    minutes equals capacity minus total; cross-side track pairs are not adjacent; 2 or 6
    key terms or case-insensitive duplicates are rejected; the track minimum follows Demo
    mode; unchanged short tracks stay valid after Demo mode is turned off, new or changed
    ones do not.
  - _Requirements: 2.2, 2.3, 2.4, 2.5, 2.7, 12.2, 12.3_
- [x] 2.2 `domain/strength.py` (named constants, `decay_ratio`, `strength_at`, `condition`,
  `stability_factor`, `review`, `apply_penalty`, `is_due`, `next_review_at`,
  `tape_strength`, `tape_condition`, `is_ghost`)
  - Property tests: strength is an integer in 0–100 and non-increasing over time; stability
    stays in [0.25, 60] after any review or penalty; penalties never raise stability; a
    higher score never gives a lower stability; a score ≥ 0.6 gives base 100; due matches
    next review time; condition is monotonic; tape strength is between the min and max
    track strength and at least 1 unless every recorded track is 0; the tape condition is
    Dead exactly when the tape is a ghost.
  - _Requirements: 4.1–4.5, 4.9, 6.1–6.11, 6.13, 8.4, 8.5_
- [x] 2.3 `domain/recall.py` (`normalize`, `score` with whole-word/phrase matching)
  - Property tests: score in [0, 1] and equals matched/total; case-insensitive; appending
    text never lowers it; empty text scores 0; all terms present scores 1; "cell" does not
    match "excellent" or "cellular"; appending "s" to a single-word term in the text still
    matches (plural rule: "cell" matches "cells", "process" matches "processes").
  - _Requirements: 5.11_
- [x] 2.4 `domain/clock.py` (`virtual_now`, `set_scale`; scale 1 until task 14)
  - Property tests: virtual time never decreases; scale 1 equals real time; scale 1440 is 1440
    times real elapsed; `set_scale` keeps virtual time continuous.
  - _Requirements: 12.7, 12.8_

- [x] 3. Persistence and listener scoping
- [x] 3.1 SQLModel tables (Listener, Tape, TapeItem with memory fields, Recall, Session,
  SessionEvent) and DB session dependency
  - _Requirements: 2.6, 11.5, 13.3_
- [x] 3.2 `X-Listener-Id` dependency that validates UUID v4, returns 400 otherwise, and
  creates the Listener row with defaults on first use
  - Tests: missing header, malformed header (property test over non-UUID strings), other
    listener's tape returns 404.
  - _Requirements: 1.2, 1.3, 1.4_

- [x] 4. Tape and settings APIs
- [x] 4.1 Tape API
  - Implement `GET/POST /api/tapes`, `GET/PUT/DELETE /api/tapes/{id}` with 422 rule
    violations in `{rule, side, message}` format. Responses include each track's `memory`
    and the tape's strength, condition, due count, next review and ghost flag at virtual now.
    Deleting a tape deletes its sessions and recalls. A PUT that changes key terms resets
    that track. A PUT returns 409 while a session is in progress. A PUT treats tracks with
    an unchanged id and duration as exempt from the 10-minute minimum.
  - Tests: PUT during an active session returns 409; editing a tape saved in Demo mode after
    Demo mode is off keeps unchanged short tracks valid.
  - _Requirements: 2.1–2.8, 6.2–6.4, 6.10–6.12, 11.1, 11.6, 12.3_
- [x] 4.2 Settings API (Demo mode)
  - `GET/PUT /api/settings` with the per-listener `demo_mode` setting. The tape API reads it
    to set the track minimum. The time warp fields are added in task 14.1.
  - _Requirements: 12.1, 12.2_

- [x] 5. Session API
  - Start, events (`complete` and `skip` only; idempotent on `client_event_id`; returns the
    `penalty` list with stability before and after), and automatic session end after the last
    item on Side B.
  - `POST /api/sessions/{id}/stop` is the only way to stop a session. It applies the abandon
    rule once, saves `abandoned` and `stop_penalty` on the session, and returns the summary.
    A second call returns the saved summary with no new penalty.
  - `GET /api/tapes/{id}` also returns liner-note stats computed from sessions: number of sessions, total focus minutes (sum of completed track durations), tracks completed and tracks skipped.
  - Tests: duplicate event IDs applied once; property test over duplicate delivery patterns
    giving the same final state; penalties only affect tracks completed in the session; a
    second stop applies no second penalty.
  - _Requirements: 3.1, 3.8, 3.9, 4.1–4.6, 4.9, 4.10, 13.3, 11.4, 11.5_

- [x] 6. Recall API
  - `POST /api/tracks/{id}/recalls` `{client_event_id, text, source}`: scores, updates the
    track via `review`, stores a Recall row without the text, returns
    `{score, matched, missed, memory}`. Idempotent on `client_event_id`. Text limit 5000
    characters.
  - Tests: text is never stored; duplicate IDs applied once; re-recording after a long time
    raises stability, spam re-recording does not.
  - _Requirements: 5.10, 5.11, 6.5–6.8, 8.1, 8.4–8.7, 13.3_

- [x] 7. Frontend foundation
- [x] 7.1 `useListenerId` hook and typed API client that sends `X-Listener-Id`
  - _Requirements: 1.1, 1.2_
- [x] 7.2 `domain/strength.ts`, `domain/clock.ts` (mirror the backend) and the
  `useVirtualClock` hook (loads `/api/settings`, tracks the server offset, returns
  `virtualNow()` on a slow tick)
  - fast-check property tests: parity with backend results (shared test vectors), decay is
    monotonic, strength in 0–100, virtual time never decreases.
  - Hook test: `virtualNow()` follows the server clock offset and scale.
  - _Requirements: 6.2–6.4, 6.12, 12.7_
- [x] 7.3 `domain/effects.ts` (`effectsFor`, `fadeGain`; numeric table in design.md)
  - fast-check property tests: effect intensity never increases with strength; reduced
    motion zeroes visual wobble and flicker; fade gain is monotonic and bounded; gain is 0
    when muted and never above volume; Dead has no voice gain.
  - _Requirements: 7.2–7.4, 7.8, 9.1–9.5, 10.4, 10.5_
- [x] 7.4 Theme tokens, fonts and base layout (shelf / recorder / player routes)
  - _Requirements: 9.6_

- [x] 8. Recorder UI and Demo mode toggle
- [x] 8.1 Recorder UI
  - Side columns, add/reorder/remove items, key terms chips (3–5), live tape-remaining bars,
    inline rule errors, and the Demo mode minimum (1 minute) when enabled.
  - _Requirements: 2.1–2.8_
- [x] 8.2 Demo mode toggle: `Settings` panel with the "Demo mode" toggle (labelled as text while on)
  - The time warp toggle and "Load sample tape" button are added in task 14.3.
  - _Requirements: 12.1, 12.2, 12.3_
- [x] 8.3 Require at least one track, and show Recorder errors only after interaction
  - `no_tracks` rule in backend `validate_tape` (422) and frontend `validateTape`; Recorder shows
    "Add at least one track" and blocks Save. Errors stay hidden until the field is edited or
    Save has been pressed once. Backend and Recorder tests added.
  - _Requirements: 2.9_

- [x] 9. Player
- [x] 9.1 `useTapePlayer` state machine with timestamp-based countdown and reload resume
  - Property tests: countdown never negative or above the item duration; every item ends in
    exactly one state for any button sequence.
  - _Requirements: 3.1–3.9, 3.11, 3.12, 12.11_
- [x] 9.2 `CassettePlayer` component: SVG cassette, reels, LCD, buttons (including REC),
  flip animation, tape map of tracks, keyboard controls, aria labels
  - _Requirements: 3.7, 3.10_
- [x] 9.3 Send events with `client_event_id`, show the REC prompt when a track ends, and
  retry failed events in order at a fixed interval (about 5 s, a few attempts)
  - Play a simple completion chime when a track or interlude ends (a two-tone Web Audio
    oscillator beep of about 0.4 s, created on the first PLAY press). Task 16 can improve it.
  - The timer and audio never stop on network failure.
  - _Requirements: 3.5, 5.1, 13.1, 13.2_

- [x] 10. Typed recall and strength display
  - `RecallPanel` with the typing path only (the same panel will gain voice in task 11):
    submit text, show the score, matched and missed terms. Show each track's strength,
    condition, stability and next review on the tape page, updated with `strength.ts` between
    API calls and replaced by API values. REC is reachable from the player prompt and from any
    track in the track list, and by keyboard (R).
  - Recall submits use the same simple retry as events (in order, about every 5 s, a few
    attempts). Show "scoring pending" until the response arrives.
  - Test: an unreachable API shows "scoring pending", then the score once delivered.
  - _Requirements: 5.1, 5.2, 5.9, 5.10, 5.12, 5.14, 6.12, 8.3, 8.6, 13.2_

**Demo checkpoint (end of phase 1):** record a tape with key terms, press PLAY, finish a
track (turn on Demo mode to use 1-minute tracks), press REC and type a recall, see the score
and the track's strength, then skip a break and watch stability drop in the response.

### Phase 2: Voice, decay, demo helpers and shelf (target: days 5–8)

- [x] 11. Voice recall
  - `audio/recordingStore.ts` (IndexedDB), `useRecall` with MediaRecorder, Web Speech
    transcription into an editable box, 90 s auto-stop, under-30 s hint, typing fallback when
    unsupported or denied, the one-time speech service notice, and muting the sound bed while
    recording.
  - Component tests: typing fallback when `SpeechRecognition` is missing; mic denied.
  - A re-recording replaces the previous audio for the track.
  - _Requirements: 5.2–5.9, 5.13, 8.2, 10.6_
- [x] 12. Decayed playback
  - `audio/decayedPlayback.ts`: play a stored recording through hiss, speed and pitch wobble
    and distortion by the track's current condition; static only when Dead; "No recording on
    this device" with REC; delete recordings when tracks or tapes are deleted.
  - _Requirements: 7.1–7.8, 11.6_
- [x] 13. Break-skip feedback
  - Toast "The tape remembers…" with the affected count, a 1.2 s glitch on the affected
    tracks in the tape map, and a static outline with reduced motion.
  - Component test: the toast and affected tracks show after a skipped interlude.
  - _Requirements: 4.7, 4.8_
- [x] 14. Demo settings
- [x] 14.1 Backend: extend `GET/PUT /api/settings` (from task 4.2) with time warp (scale 1 or
  1440 with continuous virtual time, `time_warp_allowed` from `ALLOW_TIME_WARP`, 403 when it
  is not true)
  - Tests: 403 when not allowed; virtual time continuous across toggles.
  - _Requirements: 12.4–12.8_
- [x] 14.2 Backend: `domain/sample.py` and `POST /api/tapes/sample`
  - Property tests: the sample is valid, deterministic, and has exactly one Mint, one Worn
    (due), one Warped and one Haunted track at creation.
  - _Requirements: 12.9, 12.10_
- [x] 14.3 Frontend `Settings`: add the "Demo time warp" toggle (hidden when not allowed, with
  a "TIME WARP ON" label) and the "Load sample tape" button to the panel from task 8.2
  - _Requirements: 12.5, 12.8, 12.9_
- [x] 15. Haunted shelf, J-card and restore
  - Shelf spines with condition, "N due" labels and haunted look, ghost rendering for
    Forgotten tapes, J-card with stats and per-track strength and next review, REC and PLAY
    recording buttons, delete with confirmation (also deletes recordings).
  - Status: shelf, J-card, route `/tape/:tapeId` and delete confirmation are done. The REC and
    play-recording buttons on the J-card are NOT built yet: tasks 10-12 add them (marked by a
    comment in `components/JCard`). Task 11 must also delete the tape's recordings from
    IndexedDB at the delete call in the J-card.
  - Property test: total focus minutes equals the sum of completed track durations; the due
    count equals tracks with unrounded strength ≤ 70.
  - _Requirements: 6.10, 6.11, 8.1–8.7, 11.1–11.6_
- [x] 16. Procedural focus audio
  - Brown noise, rain, lo-fi loop; 2 s linear fade on interludes; volume 0–100% and mute;
    start only on PLAY. Improve the simple completion chime from task 9.3 if time allows.
  - _Requirements: 10.1–10.5_
- [x] 17. Haunted effects by condition (without ghost whispers)
  - Apply `effectsFor` values to visuals and the audio chain (hiss, reel and pitch wobble,
    colour bleed, flicker, shadow figures), reduced motion fallbacks, condition text always
    visible.
  - _Requirements: 9.1–9.3, 9.4 (shadow figures only), 9.5, 9.6_

If phase 2 slips, cut in this order: task 17 visuals (keep the condition text), then the
lo-fi loop and rain in task 16 (keep brown noise), then the shelf polish in task 15. If
phase 3 slips, cut task 19.1 first, then the shelf planks in 19.3 (keep `TapeSpirit`).

### Phase 3: Ship (target: days 9–11)

Task 19 (spooky atmosphere) is numbered after task 18 only because task 18 already existed.
Do task 19 first, then task 18, so the deployed build and the demo video include it. Within
task 19, do 19.1 and 19.2 before 19.3 (19.3 uses `TapeSpirit` from 19.2). Task 19 is
frontend only, uses original inline SVG/CSS with Design-system colours (`tailwind.config.ts`
tokens), and loads no image files (16.22, 16.23).

- [x] 19. Spooky atmosphere (Requirement 16)
- [x] 19.1 `SpookyDecor` footer in `Layout`
  - Create `frontend/src/components/SpookyDecor/index.tsx`: an inline SVG strip with 3–5
    candles with flickering flames (at most 8 Hz), 2–3 jack-o'-lanterns, and a corner spider
    web with a spider that crawls along a strand after a random 8–20 s interval, re-picked
    after each crawl. `aria-hidden="true"`, `pointer-events: none`, no text.
  - Render it once in `Layout` (not per page), in normal flow at the end of the page, after
    the footer, so it covers no content (not fixed, no bottom padding, no `--decor-h` page
    padding). Height 64px, 40px below a 640px breakpoint.
  - Use `useReducedMotion`: flames and spider render at their rest frame (same markup, no
    animation).
  - Tests (Vitest + RTL): the strip has `aria-hidden="true"`, `pointer-events: none` and no
    text; it renders once in `Layout`; with reduced motion on, no flicker or crawl animation
    is set.
  - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 16.20, 16.22, 16.23_
- [x] 19.2 `TapeSpirit`, `domain/haunting.ts`, and placement on the J-card and the player
  - Create `frontend/src/domain/haunting.ts` with the pure function
    `figureFor(condition): "ghost" | "reaper" | "none"` (Haunted → "ghost", Dead →
    "reaper", Mint/Worn/Warped → "none").
  - Create `frontend/src/components/TapeSpirit/index.tsx` (`condition`, `reducedMotion`
    props): an inline SVG drifting Tape ghost or a Reaper silhouette, or nothing. It renders
    no text. Place it behind the tape on the J-card header and in the `CassettePlayer`
    window (`absolute inset-0 -z-10`, the parent controls the stacking context). With
    reduced motion on, the ghost drift and reaper sway are 0 and both render as a static
    silhouette; the condition text stays visible.
  - Remove the task 17 shadow figures from the player window and use `TapeSpirit` instead.
  - Tests (Vitest + RTL): a ghost renders only for Haunted and a reaper only for Dead;
    nothing renders for Mint, Worn and Warped on the J-card and the player; the condition
    text is still shown; with reduced motion on, no drift or sway is set.
  - _Requirements: 16.7, 16.8, 16.9, 16.10, 16.11, 16.20, 16.21, 16.22, 16.23, 16.24, 9.4_
- [x] 19.2a* Property test for `figureFor`
  - fast-check test: **Property: the figure is a pure function of condition.**
    `figureFor` is total over `Condition`, returns "ghost" for Haunted, "reaper" for Dead and
    "none" for Mint, Worn and Warped, and gives the same figure for any strength 0–100 inside
    a condition's band (mapping strength through `condition`).
  - **Validates: Requirements 16.7, 16.8, 16.9**
- [x] 19.3 Wooden shelf UI in `TapeShelf` (depends on 19.2)
  - Create `frontend/src/domain/shelfLayout.ts` with
    `layoutShelf<T>(tapes, perPlank): T[][]` (pure; chunks in input order, fills each plank
    before the next, `perPlank < 1` clamped to 1).
  - Rebuild `TapeShelf` as a wooden bookshelf: inline SVG/CSS planks with a lighter top
    face, a darker front edge and a cast shadow. Each tape stands on a plank as a spine
    showing title, length and condition as text, using `ConditionText`. Compute `perPlank`
    from the container width (`ResizeObserver` or breakpoint constant) and pass it to
    `layoutShelf`.
  - Render `TapeSpirit` (from 19.2) behind each spine. Keep the haunted look and "N due"
    label (11.2), and render a Ghost tape translucent and labelled "Forgotten" with the
    Reaper behind it (11.3, 16.12).
  - Hover or focus pulls a spine slightly forward (Framer Motion). Click, Enter or Space
    opens its J-card. Each spine is a keyboard-reachable link with a visible focus ring and
    an `aria-label` with title, length and condition. With reduced motion on, use a static
    highlight and no transform.
  - Tests (Vitest + RTL): tapes render as spines on planks; more tapes than fit start a new
    plank; Enter and click open the J-card; condition text is present for every tape; spines
    have `aria-label`s; with reduced motion on, no movement is applied.
  - _Requirements: 16.12, 16.13, 16.14, 16.15, 16.16, 16.17, 16.18, 16.19, 16.20, 16.21, 16.22, 16.23, 16.24, 11.1, 11.2, 11.3_
- [x] 19.3a* Property test for `shelfLayout`
  - fast-check test: **Property: the shelf layout places every tape once, in order.** For any
    list of tapes and any `perPlank ≥ 1`: concatenating the planks reproduces the input, no
    plank holds more than `perPlank`, and no earlier plank has room while a later plank holds
    tapes (every plank except the last is full).
  - **Validates: Requirements 16.15, 16.16**

- [x] 20. NightSky backdrop (Requirement 17)
  - Task 20 is numbered after task 19 only because tasks 18 and 19 already existed. Do it
    after task 19 and before task 18. It is frontend only, uses original inline SVG/CSS with
    Design-system colours (`tailwind.config.ts` tokens, no inline hex), loads no image files
    (17.18, 17.19), and animates only `transform` and `opacity` (17.20).
- [x] 20.1 `domain/nightSky.ts` (pure, frontend only)
  - Create `frontend/src/domain/nightSky.ts` with `batCountRange(viewportWidth)` (4–6 at 640 px
    or more, 2–3 below), `batsFor(viewportWidth, seed): Bat[]` and
    `nightSkyMotion(reducedMotion): MotionSettings`, as specified in design.md. A `Bat` is
    `{id, pathIndex, speedSec, size, delaySec}`, with bounds as named constants (speed 14–40 s,
    size 0.6–1.4, delay 0–20 s, at least 6 distinct paths). `batsFor` is deterministic for a
    given width and seed and gives no two bats the same path, speed and size together.
    `nightSkyMotion` returns `{haloPeriodSec, lightFlickerHz, fogDrift, batFlight, wingFlap}`:
    all 0 with reduced motion, otherwise `haloPeriodSec >= 4` and `lightFlickerHz <= 8`.
  - _Requirements: 17.6, 17.7, 17.9, 17.10, 17.12, 17.13, 17.17_
  - Note: task 21.2 removes the bats and replaces 17.9–17.13 (now "Removed").
- [x] 20.1a Property test for `nightSky.ts`
  - fast-check test: **Property: bat count and bounds follow viewport width and seed.** For any
    viewport width, `batsFor` returns 4–6 bats at 640 px or more and 2–3 below, and the count
    lies inside `batCountRange`. For any seed, every bat's path, speed, size and delay are
    within the defined bounds, no two bats in a set share path, speed and size, and the result
    is the same for the same width and seed. `nightSkyMotion(true)` is 0 for every setting;
    `nightSkyMotion(false)` has `haloPeriodSec >= 4` and `lightFlickerHz <= 8`.
  - **Validates: Requirements 17.6, 17.7, 17.9, 17.10, 17.12, 17.13, 17.17**
- [x] 20.2 `NightSky` component rendered once in `Layout` (depends on 20.1)
  - Create `frontend/src/components/NightSky/index.tsx`: one inline SVG/CSS root with
    `position: fixed; inset: 0`, a z-index below all page content, `aria-hidden="true"`,
    `pointer-events: none` and no text. Layers back to front: plum sky gradient dimmed so text
    contrast is unchanged, Moon with a pulsing halo, Bats, Graveyard silhouette (hills,
    crooked R.I.P. headstones drawn as paths, leaning cross, iron gate, twisted dead tree),
    Grave lights, Fog layer.
  - Render it once in `Layout` as its first child, with `SpookyDecor` still after the footer in
    normal flow.
  - Use `batsFor` with a `(min-width: 640px)` media query check (bats generated once per mount
    with a fixed seed per count, so a resize does not restart every flight). Each bat gets
    its own path, speed, size and random start delay, and flaps its wings.
  - Use `useReducedMotion` with `nightSkyMotion`: with reduced motion on, apply no animation
    classes or inline animation styles to the halo, bats, wings, lights or fog; always draw
    the Moon and the Graveyard silhouette.
  - Tests (Vitest + RTL, mocked `matchMedia` and `useReducedMotion`): the root has
    `aria-hidden="true"` and `pointer-events: none` and no text content; rendering `Layout`
    mounts exactly one `NightSky` as the first child, with `SpookyDecor` after the footer;
    a 1024 px viewport shows 4–6 bats and a 480 px viewport shows 2–3; with reduced motion on,
    no element has an animation class or style, and the Moon and Graveyard silhouette are
    still in the DOM.
  - _Requirements: 17.1–17.21_
  - Note: task 21.2 removes the bats and replaces 17.9–17.13 (now "Removed").

- [x] 21. UI decoration polish (Requirements 16, 17 and 18)
  - Task 21 is numbered after task 20 only because tasks 18 to 20 already existed. Do it
    after task 20 and before task 18. It is frontend only and loads no image files. Every
    subtask must leave `npm test`, `tsc -b` and `npm run build` passing.
- [x] 21.1 `SpookyDecor` corner groups
  - Rework `frontend/src/components/SpookyDecor/index.tsx` into a bottom-left group and a
    bottom-right group with an empty middle (a flex row with `justify-content:
    space-between`). From 640 px up: 3–5 candles in total and 2–3 jack-o'-lanterns, split
    between the groups, with webs and the spider. Below 640 px: exactly 3 candles (2 on the
    left, 1 on the right) and 1 pumpkin on each side, scaled to fit with no overlap and no
    cut-off at 360 px. Keep the spider crawl, the flame flicker (at most 8 Hz), the normal
    flow after the footer, the shorter strip below 640 px, `aria-hidden="true"`,
    `pointer-events: none`, no text and the reduced-motion rest frame.
  - Tests (Vitest + RTL, mocked `matchMedia`): 3–5 candles in total at 1024 px; exactly 3
    candles (2 left, 1 right) and one pumpkin per side at 360 px; the middle of the strip
    holds no decoration; the groups do not overlap and have no clipping style at 360 px;
    the strip still sits after the footer; with reduced motion on, no flicker or crawl
    animation is set.
  - _Requirements: 16.1, 16.5, 16.25_
- [x] 21.2 Remove the bats, and add the swing and tree logic to `domain/nightSky.ts`
  - Remove `batCountRange`, `batsFor` and the `Bat` type from
    `frontend/src/domain/nightSky.ts`, the Bats layer and `batsFor` use from `NightSky`, and
    the bat tests (the property test in task 20.1a and the bat checks in task 20.2's tests).
  - Add the swing and tree constants and functions listed in design.md: `swingCssDurationSec`,
    `swingEnabled(width, height)`, `swingGhostEnabled(width, height, reducedMotion)`,
    `swingGhostOpacity(tSec, width, height, reducedMotion)` and `treeVariant(width, height)`.
    Extend `nightSkyMotion` with `swingPeriodSec` and `swingAngleDeg` and drop `batFlight`
    and `wingFlap`. Keep its existing halo, light and fog behaviour (`haloPeriodSec >= 4`,
    `lightFlickerHz <= 8`, all 0 with reduced motion).
  - fast-check property tests: **Property: the swing, ghost and trees follow the viewport
    and motion setting.** For any width, height and reduced-motion setting: `swingEnabled` is
    true exactly when the width is at least 1280 and the box height is above 0;
    `swingGhostEnabled` is true exactly when that holds and motion is allowed;
    `swingGhostOpacity` is within 0 to 0.45 for any time and is 0 whenever the ghost is not
    enabled; `swingCssDurationSec() * 2` equals the swing period; `treeVariant` is `"none"`
    for a width of 1280 or more with no box height, `"outlined"` for 1280 or more with a box,
    `"plain"` from 640 to 1279 and `"small-left"` below 640; `nightSkyMotion(true)` is 0 for
    every setting and `nightSkyMotion(false)` has `haloPeriodSec >= 4`, `lightFlickerHz <=
    8`, a swing period of 4 and a swing angle of 8.
  - _Requirements: 17.6, 17.7, 17.8, 17.17, 17.22, 17.23, 17.24, 17.26, 17.27_
- [x] 21.3 `NightSky` trees, Swing and Swing ghost (depends on 21.2)
  - In `frontend/src/components/NightSky/index.tsx`, draw the trees as described in
    design.md. From 1280 px up, with a positive box height: the Left tree, the Swing and the
    Swing ghost in ONE inline SVG (no seam) in the left Side gutter box (top 73 px to bottom
    140 px, `xMinYMax meet`), the Right tree in its own SVG (`xMaxYMax meet`), both plum-950
    with a thin `condition-haunted` outline (opacity at most 0.5, no glow), outside the
    dimmed graveyard group. The Swing and ghost sit in their own animated `<g>` with CSS
    `transform` and `opacity` animations only (swing `animation-duration` from
    `swingCssDurationSec()` with `alternate`; ghost on its own 10 s cycle). Below 1280 px,
    draw no Swing or ghost and no outline, with the trees inside the dimmed graveyard layer
    at its existing opacity; below 640 px draw only the smaller, uncropped Left tree and no
    Right tree. With reduced motion on, draw the Swing still and no ghost.
  - Keep `aria-hidden="true"`, no text, no pointer events, the fixed backdrop (17.14) and
    unchanged text contrast.
  - Tests (Vitest + RTL, mocked `matchMedia`, viewport size and `useReducedMotion`): at
    1440x900 the Left tree SVG contains the Swing group and the ghost, the Right tree is a
    separate SVG, and neither is inside the dimmed group; the Swing's `animation-duration`
    is `2s` with `alternate` and the ghost keeps a `10s` cycle; at 1440x200 neither tree nor
    Swing is drawn; at 1024x768 both trees are in the dimmed layer, with no outline, Swing
    or ghost; at 480 px only the small Left tree is drawn; with reduced motion on there is
    no ghost and no animation class or style, and the still Swing is in the DOM at 1440 px.
  - _Requirements: 17.3, 17.14, 17.15, 17.16, 17.17, 17.18, 17.19, 17.20, 17.22, 17.23, 17.24, 17.25, 17.26, 17.27_
- [x] 21.4 Ghost pointer in `src/styles/index.css`
  - Add the cursor rules from design.md to `frontend/src/styles/index.css`, not to any
    component: the default 28x28 ghost on `html` and the 32x32 ghost on enabled clickable
    controls (including `.cursor-pointer`), inside `@media (hover: hover) and (pointer:
    fine)`, with data-URIs that start with `data:image/svg+xml;charset=utf-8,` and use
    `%F0%9F%91%BB`. Keep the text cursor on text fields and editable areas (even with a
    `tabindex`), keep the cursor of disabled controls, and end every value with `auto` or
    `pointer`. No image file, package or JavaScript mouse tracking, and no change to hover or
    focus styles.
  - Tests (Vitest stylesheet test reading `index.css` as text): both URIs start with the
    required prefix and contain `%F0%9F%91%BB`; the sizes are 28 and 32; the hotspots are
    `14 2` and `16 2`; the fallbacks are `auto` and `pointer`; the rules sit inside the
    media query; the clickable rule excludes `textarea` and `[contenteditable]`; the
    disabled rule exists; no `url(` points at a file.
  - _Requirements: 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7, 18.8_

- [x] 22. Haunted atmosphere (Requirements 19 and 17)
  - Task 22 is numbered after task 21 only because tasks 18 to 21 already existed. Do it
    after task 21 and before task 18. It is frontend only and loads no image files, no audio
    files and no packages. Every subtask must leave `npm test`, `tsc -b` and `npm run build`
    passing.
- [x] 22.1 Music loop, engine and hold rules (no UI yet)
  - No UI in this subtask. Create `frontend/src/domain/music.ts` (pure target gain rule, hold
    tracking and `micWaitMs`, no I/O), `frontend/src/audio/musicLoop.ts` (original 24 s
    haunted loop: drone, wind, music-box notes, faint bell; exports `MUSIC_LOOP_RATE = 24000`;
    fast generation with a sine recurrence per note partial; the wind smoothing is
    `1 - exp(-2 * PI * 154.3 / sampleRate)` with the level times `sqrt(sampleRate / 48000)`;
    deterministic with its own seed;
    RMS like the focus beds; peak limit; wraps smoothly; every attack at least 20 ms; the wind
    is 24 s plus 1 extra second of filtered noise, crossfaded from the extra second into the
    first second, returned as exactly 24 s) and `frontend/src/audio/musicEngine.ts` as
    specified in design.md:
    - one engine; a context is created or resumed only inside `turnOn()`; fixed gain 0.2;
      2 s fade-in; gain exactly 0 within 50 ms when a hold starts (read `gain.value` and
      `currentTime`, then `cancelScheduledValues`, `setValueAtTime`, `linearRampToValueAtTime`;
      never `cancelAndHoldAtTime`);
    - the loop is generated at `MUSIC_LOOP_RATE` (24000 Hz, whatever `ctx.sampleRate` is), only
      on the first `turnOn()`, cached at module level and shared by every engine; each
      `AudioBuffer` gets a copy;
    - every `turnOn()` that starts Music creates a new source and a new `GainNode`, never
      reusing an old one (an unfinished fade could still be scheduled on it); `turnOff()`,
      `close()` and failures stop and disconnect the old source and disconnect the old
      `GainNode`; only the current `GainNode`'s gain is changed;
    - `gain.gain` is set to 0 before the source is connected or started; the last applied
      target is reset to 0 on every `turnOn()` and `turnOff()`; before the source starts,
      `applyTarget()` only stores the target and schedules nothing; when the source starts,
      the latest target decides: a 2 s fade-in for 0.2, or exactly 0 with nothing scheduled
      during a hold;
    - `turnOn()` reuses the open context and calls the factory only if there is none; a
      context that cannot be reused is closed first, so there are never two open contexts;
      `turnOn()` while Music is on starts no second source; `turnOff()` stops and disconnects
      the source and does not suspend or close the context;
    - context-state rules (19.36 to 19.39): `hasRun` is reset on every `turnOn()` and set if
      the context is already running or once it runs; "suspended" before the first run does
      not turn Music off; a `resume()` rejection or a stop after running turns Music off until
      the next click; turning Music off while `resume()` is pending never starts it; late
      `resume()` results (including rejections) and late state changes from an older turn-on
      attempt or an old context are ignored; the engine's own cleanup is ignored;
    - `close()` is safe to call more than once, does not break a later `turnOn()` (a click after
      `close()` creates a new context), and never leaves two open contexts;
    - `isAudible()` and `silentDeadlineMs()` with an injectable wall clock, for `micWaitMs`
      (19.29, 19.30: 0 to 60 ms, never increasing as time passes; no wait when silent, off or
      without a provider; 60 ms when audible; only the remaining time during the 50 ms ramp).
    Share helpers from `focusAudio.ts` only if its output stays unchanged; otherwise keep
    copies in `musicLoop.ts`.
  - fast-check property tests (`domain/music.ts`): **Property: the Music target gain follows
    the on state and the holds.** For any sequence of on/off, add-hold and release-hold
    actions, including repeated and unknown releases, the target gain is 0 when Music is off
    or any hold is active and 0.2 otherwise; it is never above 0.2; releasing a hold twice
    gives the same state as once; a release never turns Music on. **Property: `micWaitMs` is
    bounded and does not increase.** The result is always 0 to 60 and never increases as time
    passes; it is 0 when silent, off or without a provider, 60 ms when audible, and only the
    remaining time during a ramp.
  - Unit tests (`musicLoop.ts`, main tests at `MUSIC_LOOP_RATE`): exact length (24 × sample
    rate, also at other rates), identical output on two calls, all samples finite, RMS within
    tolerance of the focus beds, peak below the limit, smooth wrap (including the wind
    crossfade and the RMS difference between the first and last 50 ms), wind RMS at 24 kHz
    within 15% of 48 kHz, every attack at least 20 ms.
  - Engine tests with a mocked `AudioContext` (its `AudioParam` mock follows the spec for
    `cancelAndHoldAtTime`): no context and no loop before `turnOn()`; the buffer is 24 s at
    24000 Hz when `ctx.sampleRate` is 48000 or 96000; a second engine reuses the cached loop;
    a hold long after the fade-in has finished fades over 50 ms and `cancelAndHoldAtTime` is
    never called; gain starts at 0,
    including when Music is turned on during a hold; the 50 ms silence and the 2 s fade-in
    read from the gain automation; a hold interrupts a fade-in; a new hold taken while
    `resume()` is pending keeps the Music silent; overlapping holds; off and on again reuses
    one context; no second source when Music is already on; every context-state rule in
    19.36 to 19.39; late results from old attempts and old contexts; failure leaves Music off;
    using the engine after `close()`; `close()` twice; turn Music off partway through a
    fade-in, add a hold, then turn Music on again: a new `GainNode` is used and stays at
    exactly 0, and the old `GainNode` is disconnected. Keep all existing audio tests passing.
  - _Requirements: 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7, 19.11, 19.13, 19.14, 19.15, 19.16, 19.17, 19.18, 19.19, 19.26, 19.28, 19.29, 19.30, 19.36, 19.37, 19.38, 19.39_
- [x] 22.2 `MusicProvider`, Music button and every hold, with integration tests (depends on 22.1)
  - The Music button, the provider's Music on state and all three holds (player, microphone,
    J-card) land together in this subtask. Do not merge or release the button, or any way to
    turn Music on, without all three holds in place, because Music could otherwise play over
    focus audio, a recording or a playing recording.
  - `frontend/src/components/MusicProvider/index.tsx`: rendered once above the routes, one
    engine and no second engine, engine created lazily and not in an effect, nothing stored.
    It works under React StrictMode (mount, unmount, mount again): the engine subscription is
    made again after the remount, `close()` can be followed by a click that works, and there
    are never two open Music contexts. A real unmount and remount starts with Music off. When
    the context stops running after it has been running, the provider also sets Music to off,
    so releasing a hold cannot restart it. It applies each action to the engine synchronously.
    Without a provider, `useMusic` is off and the hold hooks do nothing.
  - `frontend/src/components/MusicButton/index.tsx` directly before Settings in the header: a
    real button, `h-10 w-10 shrink-0`, no visible text, the same `aria-label="Background
    music"` in both states, `aria-pressed` for on or off, a `title` of "Music on" or "Music
    off", a different icon for on and off, and a visible focus ring. Its click handler calls
    `turnOn()` or `turnOff()` directly. Header layout rules as in design.md (19.9, 19.10).
  - CassettePlayer hold: held while the status is playing, paused or flipping (interludes
    included) with ONE boolean, so a change between them keeps the same hold; released on
    stopped, finished and unmount. Focus audio is not changed by Music holds.
  - RecallPanel / `useRecall` hold: acquired synchronously in `begin()` before the wait and
    before `getUserMedia` (not through `onRecordingChange` or an effect), one hold per attempt;
    the 60 ms `setTimeout` wait only when Music may be audible (only the remaining time for a
    second hold during the ramp); a cancelled or unmounted attempt keeps its hold until its
    pending request settles and stops any returned tracks first; `finish()` releases after
    the tracks are stopped; every error stops the tracks, releases the hold and shows the
    typing fallback; the order is music silent, `getUserMedia` called, tracks stopped, hold
    released. Works wherever RecallPanel is used.
  - JCard hold: one per play attempt (not per row), taken from the Play press before loading
    and before `stopActive()`; Stop takes no new hold; released on load failure, no recording,
    playback end or stop; unmounting while loading keeps the hold until loading settles and
    the handle is stopped; unmounting during playback stops playback, then releases. Two rows
    loading and finishing in either order never leave a moment without a hold.
  - Integration tests (Vitest + RTL, mocked `AudioContext`): see the provider, player,
    microphone, J-card and button test plan in design.md, including the provider inside
    StrictMode, the list of microphone cases in 19.29 to 19.35, the J-card cases of 19.23,
    19.24 and 19.40, and the button checks (directly before Settings, the classes, the fixed
    label, `aria-pressed` and both icons, no visible-text tests). jsdom does not check layout.
  - Browser checks (19.41, manual, results recorded in the task notes): at 360, 640, 768 and
    1280 px, with and without both the Demo mode and Demo time warp badges, and with the
    Settings menu open, check no horizontal overflow, no overlapping controls, the Settings
    menu fully on screen and the header height at 1280 px (about 72.7 px). Measure the delay
    between the first Music click and the first sound. Listen for a click or a gap where the
    loop restarts after 24 s.
  - Task notes: code and jsdom tests are done (`tests/musicProvider.test.tsx`,
    `tests/musicHolds.test.tsx`, helper `tests/musicHelpers.ts`). **Browser checks (19.41)
    done manually** by Tan Jia Ying on 2026-12-02, in Chrome, with the backend and frontend
    running locally. Results:
    - Header at 1280 px: one row, no overlapping controls, no horizontal scrollbar, height
      about 72 px. The Music button is directly before Settings.
    - Header at 400 px: wraps onto two rows with no overlap.
    - Widths 360, 640 and 768 px, with the Demo mode badge and the Settings menu open:
      reported fine by Tan, no screenshots kept.
    - Settings menu is fully on screen at desktop width.
    - Music button: the first click starts the music with a gradual fade-in, about 3 seconds
      until it is clearly audible. Clicking again stops it immediately. The icon changes
      between the speaker with an x (off) and the speaker with waves (on).
    - Loop restart at about 24 s: listened for about 60 seconds, seamless, no click and no gap.
    - Not checked: the Demo time warp badge was not tested.
  - _Requirements: 19.8, 19.9, 19.10, 19.11, 19.12, 19.13, 19.14, 19.15, 19.16, 19.17, 19.18, 19.19, 19.20, 19.21, 19.22, 19.23, 19.24, 19.25, 19.26, 19.27, 19.29, 19.30, 19.31, 19.32, 19.33, 19.34, 19.35, 19.40, 19.41_
- [x] 22.3 Lamp post, Lamp light and timing (Requirement 17.28 to 17.36 and 17.41 to 17.44; 17.41 and 17.43 for the lamp only)
  - In `frontend/src/domain/nightSky.ts` add `NIGHT_SKY_CYCLE_SEC` (40), the lamp constants,
    `FLASH_EPS`, `lampBrightness(tSec, width, height, reducedMotion)`,
    `lampHaloDiameter(viewportHeight)`, and the lamp-only `flashIntervals`, `flashStarts` and
    `flashCount` as specified in design.md. Build the CSS keyframes (`nightSkyKeyframes`,
    returning `{ lamp }` only) from the same constants, so no number is written twice.
    Animate only `opacity`, with no JavaScript timer, on the shared 40 s cycle. All of this
    must work without any lightning code or constants.
  - fast-check property tests: **Property: the lamp follows the cycle, the window size and
    the motion setting.** For any time, width, height and reduced-motion setting:
    `lampBrightness` is 0 when `swingEnabled` is false; when drawn it is within 0.25 to 1
    (never fully off), exactly 1 outside 18 s to 20 s of the cycle and with reduced motion,
    and has exactly 6 dips between 18 s and 20 s (sampled finely). **Property: the halo
    stays small and the lamp flashes are safe.** The halo diameter is at most 16 viewBox
    units and at most 80 CSS px at the largest tree scale for every valid height, including
    heights above 2813 px; the exact lamp flash starts are 18, 18⅓, 18⅔, 19, 19⅓ and 19⅔ s; the
    lamp-only `flashCount` is never more than 3 in any 1 s window `[t, t+1)`, including
    windows that start exactly at a flash start and windows that cross the restart at 40 s.
  - Draw the Lamp post, Lamp light and fixed-size halo in the `RightTree` SVG, only when
    `swingEnabled(width, height)` is true: plum-950 post under the large branch and clear of
    the trunk and branches, base at the bottom of the viewBox, thin `condition-haunted`
    outline at opacity 0.5 or less (extends the 17.18 outline exception, no glow, blur or
    shadow); light and halo in `condition-worn`, halo a flat shape of at most 80 CSS px with no
    filter or blur, whose opacity may dim with the light and whose size never animates.
    `aria-hidden="true"`, no text, no pointer events, Design-system colours only, inside the
    Tree box. Under reduced motion the lamp is steady with no animation class or style.
  - Component tests (Vitest + RTL, mocked `matchMedia`, viewport size and `useReducedMotion`):
    at 1440x900 the post, light and halo are in the `RightTree` SVG and the lamp animation
    lasts `40s`; at 1440x200, 1024x768 and 480 px no lamp is drawn; with reduced motion the
    lamp is drawn steady with no animation class or style.
  - Browser checks (manual, results recorded in the task notes): at 1280x720, 1440x900 and
    1920x1080, and with reduced motion. The lamp must be easy to see and must not touch the
    tree.
  - Task notes: checked by Tan Jia Ying on 2026-12-02, in Chrome, with the frontend running
    locally.
    - Code and tests are done: `tests/nightSkyLamp.test.ts` and the new lamp cases in
      `tests/nightSkyComponent.test.tsx`. The six-dips check is a fine-sampled unit test, not
      a fast-check property.
    - Browser checks (manual) at 1280x720, 1440x900 and 1920x1080: the lamp is easy to see
      and does not touch the tree. At 1440x900 the light flickered in the 18 to 20 s window
      of the 40 s cycle and stayed steady the rest of the time.
    - Reduced motion (DevTools emulation): the lamp is drawn steady, with no flicker.
    - Not checked: the exact post position by eye at x=40, y=300 to 520 in the viewBox,
      beyond the visual check above.
  - _Requirements: 17.16, 17.17, 17.18, 17.20, 17.28, 17.29, 17.30, 17.31, 17.32, 17.33, 17.34, 17.35, 17.36, 17.41, 17.42, 17.43, 17.44_
- [x] 22.4 Lightning bolts and flash safety (Requirement 17.37 to 17.43; depends on 22.3)
  - In `frontend/src/domain/nightSky.ts` add the lightning constants and `lightningOpacity(side,
    tSec, width, height, reducedMotion)`. Extend the task 22.3 `nightSkyKeyframes` (to
    `{ lamp, leftBolt, rightBolt }`), `flashIntervals`, `flashStarts` and `flashCount` so they
    cover the lamp and both bolts (the counting rule in design.md: flashes whose start lies in
    the half-open window `[t, t + 1)` modulo 40 s). The lamp-only behaviour from 22.3 must
    stay correct.
  - fast-check property tests: **Property: lightning and lamp flashes are safe together.** For
    any time, width, height and reduced-motion setting: `lightningOpacity` is within 0 to 0.6,
    0 outside the two strike windows, 0 when `swingEnabled` is false and with reduced motion,
    starts at 12 s (left) and 28 s (right), peaks at 12.1 s and 28.1 s and has one flash per
    strike with no second rise; the exact flash starts include 12 and 28; the combined
    `flashCount` (lamp and both bolts) is never more than 3 in any 1 s window `[t, t+1)`,
    including windows that start exactly at a flash start and windows that cross the restart
    at 40 s; the lamp dim window and the lightning flashes never overlap.
  - Draw one jagged bolt per Side gutter, in `plastic-100`, as a thin path placed before the
    tree paths (behind the trees): left in the `LeftTree` SVG, right in the `RightTree` SVG.
    Only when `swingEnabled` is true and motion is allowed. No glow, blur, filter, thunder
    sound or full-screen or gutter-wide flash. `aria-hidden="true"`, no text, no pointer
    events, inside the Tree box, CSS `opacity` only on the shared 40 s cycle.
  - Component tests (Vitest + RTL, mocked `matchMedia`, viewport size and `useReducedMotion`):
    at 1440x900 a bolt is in each tree SVG before the tree paths and the bolt animations last
    `40s`; at 1440x200, 1024x768 and 480 px no bolt is drawn; with reduced motion no bolt is
    drawn.
  - Browser checks (manual, results recorded in the task notes): repeat the 22.3 checks at
    1280x720, 1440x900 and 1920x1080 and with reduced motion, now with the lightning.
  - _Requirements: 17.17, 17.18, 17.20, 17.28, 17.32, 17.33, 17.34, 17.35, 17.36, 17.37, 17.38, 17.39, 17.40, 17.41, 17.42, 17.43_
  - Note: 22.4, or both 22.3 and 22.4, can be dropped without affecting the music (22.1 and
    22.2). 22.4 depends on 22.3, so 22.3 cannot be dropped alone while 22.4 is kept. If only
    22.4 is dropped, the lamp must still meet 17.41 and 17.43.

- [x] 18. Deploy and polish
  - Deploy backend (Render) with `ALLOW_TIME_WARP=true`, and frontend (Vercel). Set env vars.
  - Smoke test on desktop and phone (HTTPS microphone permission, Chrome speech, Firefox
    typing fallback). Also check the Decor strip does not cover buttons on a phone-width
    viewport, and that the shelf, J-card and player show the Tape ghost for a Haunted tape
    and the Reaper for a Dead one (sample tape plus time warp).
        At 1280 px and wider, check the two trees, the swing and the swing ghost sit in the side
        margins without covering text or buttons. Check the 👻 pointer on desktop (larger over
        buttons, the text cursor in text fields), the normal cursor on touch, and that reduced
        motion stops the swing and hides the swing ghost.
        Check the Music button is off on load, turns on and off, and goes silent while the
        player runs and while recording. At 1280 px and wider, check the lamp post and
        lightning stay in the side margins, and with reduced motion on there is no lightning
        and the lamp is steady.
  - Write README setup steps and a judge guide (Demo mode, Load sample tape, Demo time warp).
  - Record the demo video using the sample tape and time warp, and capture screenshots for
    Devpost.
  - Deploy early (day 9 at the latest) and keep days 10–11 for polish and the write-up.
  - _Requirements: all MVP, 16, 17, 18, 19_

## Optional (only if time allows, in priority order)

- [ ] O1. Ghost whispers in Haunted
  - Generated band-passed noise bursts per the effects table (one burst every 20–45 s,
    1.5–3 s long, gain 0.08), off when muted.
  - _Requirements: 9.4_
- [ ] O2. Strength history sparkline on the J-card
  - _Requirements: 11.4_
- [ ] O3. Full offline queue (replaces the simple retry in 9.3 and task 10)
  - `frontend/src/domain/eventQueue.ts` (frontend only): persisted queue in `localStorage`,
    exponential backoff 1 s to 30 s, "unsynced" predicted strength, drop on 4xx, resume on
    reload.
  - fast-check property tests: order preserved; delay in [1, 30] s and non-decreasing; queue
    empty after all acks; prediction equals applying events in order.
  - _Requirements: 13.4–13.9_
- [ ] O4. Mixtape DJ planner with focus styles
  - `PlannerProvider` protocol, `FocusStyle` presets (Pomodoro 25/5 default, Deep work
    50/10), rule-based planner, `POST /api/planner`, and the DJ panel in the Recorder.
  - Property tests: output always passes `validate_tape`; every track at most the maximum
    track duration; parts sum to the rounded estimate; task order preserved; included +
    left-out names equal the input; a left-out task has no parts in the plan; deterministic.
  - _Requirements: 14.1–14.8, 14.11_
- [ ] O5. Optional LLM planner with validation and fallback
  - Test: a provider that raises or returns invalid JSON falls back to rule-based.
  - _Requirements: 14.9, 14.10_
- [ ] O6. AI feedback on recalls
  - `POST /api/tracks/{id}/feedback` with an LLM provider; control hidden without one.
  - _Requirements: 15.1, 15.2_
- [ ] O7. Mixtape trading
  - Read-only share link and "copy to my shelf"; no recordings, strengths or history shared.
  - _Requirements: 15.3, 15.4_
