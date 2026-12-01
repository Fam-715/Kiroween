# Requirements Document

## Introduction

Cursed Cassette: Study Tapes That Decay As You Forget. It is a cassette recorder for
studying, back from the dead. A student records a tape of study topics (tracks), plays it as
a focus session, then presses REC to explain each topic from memory. The recall is scored
against the topic's key terms. Each track has a memory strength that decays over time like a
forgotten memory. Review the track and it is restored. Forget it and the tape warps, hisses
and haunts the shelf until it is reviewed.

This spec covers the MVP: recording a tape, the focus player, break discipline, REC recall
with scoring, memory decay and restoring, decayed playback, the haunted shelf with liner
notes, procedural focus audio, opt-in background music (off by default, required to build), and demo helpers (demo mode, time warp and a sample tape). No
accounts are used; data is scoped by an anonymous listener ID. The Mixtape DJ planner, AI
feedback on recalls, the full offline queue, ghost whispers, the strength sparkline and tape
trading are Optional.

## Glossary

- **Tape**: a saved study plan with a length (C60, C90 or C120) and two sides.
- **Side**: half of a tape. Capacity is half the tape length (C60 = 30 min per side).
- **Track**: a focus block on one study topic, with a name, a duration and 3–5 key terms.
  The duration is 10–50 minutes, or 1–50 minutes while Demo mode is on.
- **Key term**: a word or phrase (1–40 characters) the student should be able to mention
  when explaining the topic.
- **Interlude**: a break with a duration of 3–15 minutes.
- **Item**: a track or an interlude.
- **Session**: one play-through of a tape.
- **Recall**: one REC attempt in which the student explains a track's topic from memory.
- **Score**: the fraction of a track's key terms found in the recall transcript (0 to 1).
- **Stability (S)**: how many days a memory lasts, as used in R(t) = e^(−t/S). Bounded to
  0.25–60 days. A new track starts at 1.0 day.
- **Strength**: integer 0–100 per recorded track, from its base strength decayed over time.
- **Condition**: Mint (80–100), Worn (50–79), Warped (20–49), Haunted (1–19), Dead (0).
- **Unrecorded track**: a track that has never been recalled. It has no strength.
- **Due**: a recorded track is due for review when its unrounded strength is 70 or lower.
- **Ghost**: a tape with at least one recorded track where every recorded track is Dead.
- **Abandoned session**: a session stopped while more than half of its planned time remains.
- **Virtual time**: the clock used for memory decay. It equals real time, unless Demo time
  warp is on.
- **Demo mode**: a per-listener setting, off by default, that allows tracks as short as 1
  minute.
- **Demo time warp**: a per-listener setting, off by default, that makes virtual time run
  1440 times faster than real time (1 day = 1 minute).
- **Pending event**: a session event or recall that the frontend has not yet had confirmed
  by the API.
- **Decor strip**: the decorative band along the bottom of every page, drawn with candles,
  jack-o'-lanterns and a corner spider web with a spider, grouped into a bottom-left group
  and a bottom-right group with an empty middle.
- **Tape ghost**: a small translucent ghost figure drawn behind a Haunted tape. It is
  separate from a Ghost tape (see Ghost) and from the Swing ghost.
- **Reaper silhouette**: a Grim Reaper silhouette drawn behind a Dead tape.
- **Shelf plank**: one wooden shelf board of the bookshelf, holding up to a fixed number of
  tape spines.
- **Tape spine**: the J-card spine of a cassette standing on a shelf plank, showing the
  title, length and condition.
- **Design-system colours**: the colour tokens defined in `tailwind.config.ts`.
- **Night sky backdrop**: the full-page decorative scene drawn behind all content on every
  page, made of the Moon, the Graveyard silhouette, Grave lights, the Fog layer, the Swing
  and the Swing ghost.
- **Moon**: the large full moon of the Night sky backdrop, with a soft halo.
- **Graveyard silhouette**: the dark shapes along the bottom of the Night sky backdrop:
  rolling hills, crooked R.I.P. headstones, a leaning cross, an iron gate and two twisted
  dead trees (the Left tree and the Right tree).
- **Side gutter**: the empty space on the left or right of the main content column, which
  is at most `max-w-5xl` (1024 px) wide. At 1280 px and wider each Side gutter is
  (viewport width − 1024 px) ÷ 2 wide, which is 128 px at exactly 1280 px.
- **Tree box**: at 1280 px and wider, the area of a Side gutter from 73 px below the top of
  the viewport (below the header) to 140 px above the bottom of the viewport. Its height is
  the viewport height minus 213 px.
- **Left tree**: the large twisted dead tree on the left of the Graveyard silhouette. At
  1280 px and wider it is drawn, together with the Swing and the Swing ghost, in one inline
  SVG in the left Tree box, anchored to the left edge of the viewport. Below 1280 px it is
  part of the dimmed graveyard layer. The Swing hangs from one of its branches.
- **Right tree**: the existing twisted dead tree on the right of the Graveyard silhouette.
  At 1280 px and wider it is drawn in its own inline SVG in the right Tree box, anchored to
  the right edge of the viewport. Below 1280 px it is part of the dimmed graveyard layer,
  and below 640 px it is not drawn.
- **Grave light**: a small flickering candle or lantern light placed between the graves.
- **Fog layer**: a thin band of fog drifting across the Graveyard silhouette.
- **Swing**: an empty swing hanging by two ropes from a branch of the Left tree, drawn in
  the Night sky backdrop only at a viewport width of 1280 px or more.
- **Swing ghost**: a faint ghost figure that appears on the Swing seat for a few seconds in
  each cycle, only at a viewport width of 1280 px or more and only when motion is allowed.
  It is decorative only, says nothing about any tape's condition, and is separate from the
  Tape ghost (Requirement 16.7–16.9).
- **Ghost pointer**: the 👻 emoji used as the mouse cursor (Requirement 18).
- **Music**: the opt-in background music of Requirement 19 (off by default, required to build). It is separate from focus
  audio (Requirement 10).
- **Music engine**: the single app-wide object, above the routes, that owns the Music
  AudioContext, generates the Music loop and sets its gain.
- **Music hold**: a request, made by CassettePlayer, RecallPanel or JCard, that keeps the
  Music silent until it is released. Holds are independent of each other. Each REC attempt
  and each JCard play attempt has its own hold.
- **Music target gain**: 0 while Music is off or any Music hold is active, and 0.2
  otherwise.
- **Night sky cycle**: the shared 40 s animation cycle of the Lamp light and the Lightning
  bolts (17.32).
- **Lamp post**: the street lamp post drawn in the Right tree's SVG (17.29).
- **Lamp light**: the light of the Lamp post, with its fixed-size halo (17.30, 17.31). The halo's opacity may dim with the light, but its size never changes.
- **Lightning bolt**: a jagged decorative bolt in a Side gutter, drawn behind the trees
  (17.37 onwards).
- **swingEnabled**: the pure function `swingEnabled(width, height)` that is true when the
  viewport width is 1280 px or more and the Tree box has a positive height (17.22, 17.23).

## Requirements

### Requirement 1: Anonymous listener identity

**User Story:** As a student, I want to start using the app immediately without signing up,
so that there is no barrier to starting a study session.

#### Acceptance Criteria

1. WHEN a user visits the app for the first time THEN the system SHALL generate a UUID v4
   listener ID and store it in browser local storage.
2. WHEN the frontend calls the API THEN it SHALL send the listener ID in the
   `X-Listener-Id` header.
3. IF a request has a missing or malformed `X-Listener-Id` THEN the system SHALL respond
   with HTTP 400.
4. WHEN a listener requests tapes, sessions, recalls or settings THEN the system SHALL
   return only records that belong to that listener ID.

_Property (PBT): for any two distinct listener IDs and any set of created tapes, every list
response contains only tapes created under the requesting ID. For any string that is not a
UUID v4, the response is 400._

### Requirement 2: Record a tape

**User Story:** As a student, I want to build a tape of study topics and breaks, so that my
study session has a clear plan and a fixed length.

#### Acceptance Criteria

1. WHEN the user creates a tape THEN the system SHALL require a title (1–60 characters) and
   a length of C60, C90 or C120.
2. WHEN the user adds a track THEN the system SHALL require a topic name (1–40 characters),
   a duration between 10 and 50 minutes (between 1 and 50 minutes while Demo mode is on),
   and 3 to 5 key terms of 1–40 characters each, unique when compared ignoring case.
3. WHEN the user adds an interlude THEN the system SHALL require a duration between 3 and
   15 minutes.
4. IF adding an item would make a side's total duration exceed the side capacity THEN the
   system SHALL reject the item and show the remaining minutes on that side.
5. IF two tracks would be adjacent on the same side without an interlude between them THEN
   the system SHALL reject the save with a message explaining the rule. Tracks that are
   last on Side A and first on Side B are not adjacent.
6. WHEN a tape is saved THEN the system SHALL mark every track as unrecorded with stability
   1.0 day, and the tape condition SHALL be Mint.
7. WHILE recording THEN the UI SHALL show a live "tape remaining" counter for each side,
   equal to side capacity minus the sum of that side's item durations.
8. WHEN a saved tape is edited and a track's key terms change THEN the system SHALL reset
   that track to unrecorded. A track whose key terms did not change SHALL keep its memory.
9. A tape must contain at least one track. IF both sides contain no tracks THEN the system
   SHALL reject the save (422 from the API, "Add at least one track" in the Recorder).
   Interludes alone do not count.

_Property (PBT): for any sequence of add attempts, every accepted side has total duration
<= capacity, the remaining counter equals capacity minus total, and every saved tape has
no adjacent tracks on the same side. A track with 2 or 6 key terms, or with duplicate terms
ignoring case, is always rejected. Track duration limits follow Demo mode. Adding an item
that fits and then removing it restores the previous remaining value._

### Requirement 3: Play to focus

**User Story:** As a student, I want to control my study session with cassette buttons, so
that studying feels tactile and fun.

#### Acceptance Criteria

1. WHEN the user presses PLAY on a saved tape THEN the system SHALL start a session and
   begin a countdown for the first item on Side A.
2. WHEN the user presses PAUSE THEN the countdown SHALL stop, and PLAY SHALL resume it from
   the remaining time.
3. WHEN the user presses REW during an item THEN the countdown for that item SHALL restart
   from its full duration.
4. WHEN the user presses FF THEN the current item SHALL be marked skipped and the next item
   SHALL start.
5. WHEN a track's countdown reaches zero THEN the track SHALL be marked completed, a chime
   SHALL play, a REC prompt for that track SHALL be shown, and the next item SHALL start
   automatically.
6. WHEN an interlude's countdown reaches zero THEN the interlude SHALL be marked completed
   and the next item SHALL start automatically.
7. WHEN the last item on Side A ends THEN the UI SHALL show a "flip the tape" animation and
   wait for the user to press PLAY to start Side B.
8. WHEN the last item on Side B ends THEN the session SHALL end and be saved.
9. WHEN the user presses STOP THEN the session SHALL end and be saved.
10. The player SHALL support keyboard controls: Space = play/pause, Left = REW, Right = FF,
    Escape = STOP, R = REC.
11. WHEN the browser tab is hidden or reloaded THEN the countdown SHALL stay accurate,
    because it is calculated from timestamps rather than counted in intervals.
12. The session countdown SHALL always use real time and SHALL NOT be affected by Demo time
    warp.

_Property (PBT): for any sequence of PLAY, PAUSE, REW, FF and STOP events, every item ends
in exactly one of completed, skipped or not played; the remaining time is never negative
or greater than the item duration; remaining time computed from timestamps equals the
elapsed-time model regardless of how many tick or visibility events occur._

### Requirement 4: Break discipline

**User Story:** As a student, I want skipping breaks or giving up to have a visible,
memorable consequence, so that I look after my memory as well as my time.

#### Acceptance Criteria

1. WHEN an interlude is skipped (FF) THEN the system SHALL multiply the stability of every
   track completed so far in the session by 0.9.
2. WHEN a track is skipped (FF) THEN the system SHALL multiply the stability of every track
   completed so far in the session by 0.95.
3. WHEN a session is abandoned THEN the system SHALL multiply the stability of every track
   completed in that session by 0.8.
4. WHEN a session is stopped with half or less of its planned time remaining THEN the
   system SHALL NOT apply a penalty because of the stop.
5. The system SHALL keep stability within 0.25–60 days after every penalty, and a penalty
   SHALL NOT increase stability.
6. WHEN a penalty is applied THEN the API response SHALL list each affected track with its
   stability before and after.
7. WHEN an interlude is skipped THEN the UI SHALL show the message "The tape remembers…"
   with the number of affected tracks, and SHALL briefly glitch each affected track on the
   tape display.
8. WHERE the user has `prefers-reduced-motion` enabled THEN the UI SHALL replace the glitch
   with a static highlight on the affected tracks, and SHALL still show the message as text.
9. The penalty factors SHALL be defined as named constants in one place in the domain code,
   so they can be tuned without changing other logic.
10. WHEN a stop is requested for a session that has already ended THEN the system SHALL
    return the saved summary and SHALL NOT apply a penalty again.

_Property (PBT): for any stability in 0.25–60 and any penalty, the result is in 0.25–60 and
is not greater than the input; penalties apply only to tracks completed in the session;
applying the same event ID twice has the same result as applying it once._

### Requirement 5: REC to recall

**User Story:** As a student, I want to explain a topic from memory in my own voice, so that
I practise recalling it and the tape can tell how well I remember.

#### Acceptance Criteria

1. WHEN a track ends THEN the UI SHALL show a REC prompt for that track until the next
   track starts.
2. WHEN the user presses REC on a track, from the REC prompt or from the track list of any
   saved tape at any time, THEN the system SHALL start a recall for that track.
3. WHEN a recall starts THEN the system SHALL ask for microphone permission if needed, and
   SHALL record with MediaRecorder only after that REC press.
4. WHILE recording THEN the UI SHALL show "REC" and the elapsed time as text, with a guide
   of 30–90 seconds.
5. WHEN a recording reaches 90 seconds THEN the system SHALL stop it automatically.
6. WHEN a recording stops after less than 30 seconds THEN the UI SHALL show a hint to say
   more, and SHALL still accept the recall.
7. WHEN a recording stops THEN the system SHALL store the audio only in the browser
   (IndexedDB) under the track ID, replacing any earlier recording, and SHALL NOT upload it.
8. WHERE the Web Speech API is supported THEN the system SHALL transcribe while recording
   and show the transcript in an editable text box before submitting.
9. IF the Web Speech API is unsupported, speech recognition fails, or the microphone is
   denied THEN the system SHALL show a text box so the user can type the recall instead, and
   SHALL still score it.
10. WHEN the user submits a recall THEN the frontend SHALL send the text (at most 5000
    characters) and its source (speech or typed) to the API, and the backend SHALL score it
    and SHALL NOT store the text.
11. The score SHALL equal the number of key terms found in the text divided by the number of
    key terms. A term is found when it appears in the text, ignoring case and punctuation,
    as a whole word or phrase, or when its last word is followed by a simple plural suffix
    "s" or "es" (e.g. "cell" matches "cells").
12. WHEN a recall is scored THEN the UI SHALL show the score as a percentage, with the
    matched and missed key terms.
13. WHEN a user first uses speech recognition THEN the UI SHALL state that the browser may
    send audio to its vendor's speech service, and that recordings stay on this device.
14. The REC controls SHALL be keyboard reachable with visible focus and `aria-label`s.

_Property (PBT): for any key terms and any text, the score is in [0, 1] and equals
matched/total; changing the case of the text does not change the score; appending text
never lowers the score; an empty text scores 0; a text that contains every key term scores
1; each term counts at most once._

### Requirement 6: Memory strength and decay

**User Story:** As a student, I want each topic to fade as I forget it, so that I can see
what I need to review.

#### Acceptance Criteria

1. The system SHALL store for each recorded track a base strength (0–100), a stability in
   days, and the virtual time of its last review.
2. The strength at virtual time t SHALL be the base strength multiplied by e^(−Δ/S), rounded
   half up to an integer, where Δ is the number of days since the last review (never
   negative) and S is the stability.
3. Strength SHALL always be an integer between 0 and 100 inclusive.
4. The system SHALL map strength to a condition: Mint (80–100), Worn (50–79), Warped
   (20–49), Haunted (1–19), Dead (0).
5. WHEN a recall is scored THEN the system SHALL set the last review time to the current
   virtual time, and the base strength to 100 if the score is at least 0.6, or to the
   greater of 20 and the score times 100 rounded half up otherwise. A single failed recall
   therefore leaves the track at Warped or better. A track SHALL reach Dead only through
   decay over time.
6. WHEN a recall is scored THEN the system SHALL multiply stability by a factor that depends
   on the score and clamp the result to 0.25–60 days. The factor SHALL be 0.5 to 0.95 below
   a score of 0.6, rising with the score, and 1.2 to 2.5 from 0.6 up, rising with the score.
7. WHEN a track is recalled for the first time THEN the system SHALL apply the stability
   factor to the current stability, which starts at 1.0 day.
8. IF a track has been recalled before and its decay factor e^(−Δ/S) is above 0.9 THEN the
   system SHALL NOT let a recall with a score of 0.6 or more raise stability.
9. The system SHALL treat a recorded track as due when its unrounded strength is 70 or
   lower.
10. The tape condition SHALL come from the mean of its recorded tracks' strengths, rounded
    half up, and SHALL be Mint when no track is recorded.
11. The tape condition SHALL be Dead only when the tape is a ghost. IF the rounded mean of
    the recorded tracks' strengths is 0 and at least one recorded track is not Dead THEN the
    tape condition SHALL be Haunted.
12. The backend SHALL be the source of truth for strength, stability and scores. The
    frontend MAY predict strength between API calls from the values the API returned, and
    SHALL replace the prediction with the API value after each response.
13. The memory constants (initial and bounds of stability, pass score, due strength, decay
    threshold and score factors) SHALL be defined as named constants in one place in the
    domain code.

_Property (PBT): for any base, stability and elapsed time, strength is an integer in 0–100;
strength never increases as time increases (decay is monotonic); stability after any recall
or penalty is within 0.25–60; for the same state and elapsed time, a higher score never
produces a lower stability; the condition function is total and monotonic in strength; the
tape strength lies between the lowest and highest track strength, and is at least 1 unless
every recorded track is 0; the tape condition is Dead exactly when the tape is a ghost; a
track is due exactly when its unrounded strength is 70 or lower._

### Requirement 7: Decayed playback

**User Story:** As a student, I want to hear my own recall played back worse as I forget,
so that forgetting feels real and I want to fix it.

#### Acceptance Criteria

1. WHEN the user presses PLAY on a track's recording THEN the system SHALL play the audio
   stored in IndexedDB through the Web Audio API, and SHALL NOT start it automatically.
2. WHEN a recording plays THEN the system SHALL apply hiss, speed wobble, pitch wobble and
   distortion according to the track's current condition, using the effects table in the
   design.
3. WHILE a track is Mint THEN playback SHALL be clean.
4. WHILE a track is Dead THEN playback SHALL be static only, with no voice audible.
5. WHEN a recording plays THEN the UI SHALL show the track's condition and strength as
   text.
6. IF no recording is stored on this device for a track (a sample tape, another device, or
   cleared browser data) THEN the UI SHALL show "No recording on this device" and offer REC.
7. WHEN a track, tape or listener data is deleted THEN the system SHALL delete the matching
   recordings from IndexedDB.
8. WHERE the user has `prefers-reduced-motion` enabled THEN the system SHALL disable visual
   wobble during playback, and SHALL keep the audio effects and the condition text.

_Property (PBT): for any strength 0–100, the effect settings are a pure function of
condition; no effect value decreases as strength decreases; with reduced motion on, visual
wobble and reel spin are 0; Dead has no voice gain._

### Requirement 8: Restore and spaced review

**User Story:** As a student, I want to restore a decayed track by reviewing it, and to know
when to review next, so that I remember it for longer each time.

#### Acceptance Criteria

1. WHEN the user re-records a track THEN the system SHALL run the same recall flow as in
   Requirement 5 and update the track as in Requirement 6.
2. WHEN a re-recording is saved THEN the new audio SHALL replace the previous recording.
3. WHEN the user opens a track THEN the UI SHALL show its strength, condition, stability,
   number of reviews and the time of its next review.
4. The next review time SHALL be the last review time plus S × ln(base ÷ 70) days when the
   base strength is above 70, and SHALL be the last review time otherwise.
5. WHEN the next review time has passed THEN the track SHALL show as "due now".
6. The system SHALL allow a recall at any time, whether or not the track is due.
7. WHEN a recall is scored THEN the system SHALL record its time, score, matched and missed
   terms, and strength and stability before and after.

_Property (PBT): a track is due at virtual time t exactly when t is at or after its next
review time; a recall with a score of 0.6 or more always produces base strength 100 and
never produces a lower strength than before the review; a recall with a score below 0.6
always produces a base strength of at least 20; the next review time is never before
the last review time._

### Requirement 9: Haunted presentation driven by condition

**User Story:** As a student, I want the player to look and sound worse when the tape is in
bad shape, so that the feedback is felt, not just read.

#### Acceptance Criteria

1. WHILE a tape is Mint THEN the player SHALL render clean visuals and audio.
2. WHILE a tape is Worn THEN the system SHALL add light tape hiss and slight reel wobble.
3. WHILE a tape is Warped THEN the system SHALL add pitch wobble to audio, colour bleed and
   flicker to the player.
4. WHILE a tape is Haunted THEN the system SHALL show the Tape ghost (Requirement 16.7)
   behind the cassette in the player and
   (Optional — ship only if time allows) occasional ghost whispers (generated audio).
5. WHERE the user has `prefers-reduced-motion` enabled THEN the system SHALL replace motion
   effects with static visual cues and SHALL keep the condition visible as text.
6. The current condition SHALL always be shown as text, not only by colour or animation.

_Property (PBT): for any strength 0–100, the effect settings are a pure function of
condition; effect intensity never decreases as strength decreases; with reduced motion on,
no setting enables wobble or reel spin._

### Requirement 10: Procedural focus audio

**User Story:** As a student, I want background focus sound, so that I can concentrate
without finding music elsewhere.

#### Acceptance Criteria

1. The system SHALL offer at least three generated sound beds: brown noise, rain, lo-fi loop.
2. The system SHALL generate all focus audio with the Web Audio API and SHALL NOT use
   copyrighted music.
3. Focus audio SHALL start only after the user presses PLAY.
4. WHEN an interlude starts THEN the sound bed SHALL fade out over 2 seconds, and WHEN the
   next track starts THEN it SHALL fade back in.
5. The user SHALL be able to set volume (0–100%) and mute.
6. WHILE a recall is recording THEN the system SHALL mute the sound bed so it is not picked
   up by the microphone.

_Property (PBT): for any time t during a fade, gain lies between the start and end gain and
is monotonic; gain is 0 whenever muted and never exceeds the chosen volume._

### Requirement 11: Haunted shelf and liner notes

**User Story:** As a student, I want to see which tapes are fading and how each session
went, so that I know what to review and can see my progress.

#### Acceptance Criteria

1. The system SHALL show all of the listener's tapes on a shelf, each with title, length,
   condition and the number of tracks due.
2. WHEN a tape has at least one due track THEN its shelf spine SHALL look haunted, and SHALL
   show "N due" as text.
3. WHEN a tape is a ghost THEN the shelf SHALL show it as a translucent ghost labelled
   "Forgotten".
4. WHEN the user opens a tape THEN the system SHALL show its liner notes as a J-card:
   number of sessions, total focus minutes, tracks completed and skipped, each track's
   strength, condition and next review time, and
   (Optional — ship only if time allows) a strength history chart.
5. WHEN a session ends THEN the system SHALL record its start time, end time, completed
   items, skipped items, and the penalties applied.
6. WHEN the user confirms deletion of a tape THEN the system SHALL delete the tape, its
   sessions and its recalls, and SHALL delete its recordings from IndexedDB.

_Property (PBT): for any set of recorded sessions, total focus minutes equals the sum of
completed track durations, and completed plus skipped counts never exceed the number of
items in the tape. The due count equals the number of recorded tracks with unrounded
strength 70 or lower._

### Requirement 12: Demo mode, time warp and sample tape

**User Story:** As a judge or presenter, I want to reach REC quickly and see decay in a short
demo, so that I can try the whole loop in a few minutes.

#### Acceptance Criteria

1. The system SHALL provide a "Demo mode" setting, off by default, stored per listener.
2. WHILE Demo mode is on THEN the system SHALL accept track durations from 1 to 50
   minutes, and the UI SHALL show a "Demo mode" label as text.
3. WHEN Demo mode is turned off THEN tapes already saved with shorter tracks SHALL remain
   playable and editable, tracks whose duration is unchanged SHALL stay valid when the tape
   is saved, and new or changed tracks SHALL need at least 10 minutes.
4. The backend SHALL read `ALLOW_TIME_WARP` from the environment, and the deployed backend
   SHALL set it to true.
5. WHERE `ALLOW_TIME_WARP` is true THEN the UI SHALL show a clearly labelled "Demo time
   warp" toggle, off by default, stored per listener.
6. IF `ALLOW_TIME_WARP` is not true THEN the system SHALL hide the toggle and SHALL respond
   with HTTP 403 to a request that turns time warp on.
7. WHILE Demo time warp is on THEN virtual time SHALL run 1440 times faster than real time,
   and strength, due times and condition SHALL use virtual time.
8. WHEN Demo time warp is turned on or off THEN virtual time SHALL stay continuous, with no
   jump, and the UI SHALL show a "TIME WARP ON" label as text while it is on.
9. The system SHALL provide a "Load sample tape" button. WHEN it is pressed THEN the system
   SHALL create a new tape of four tracks with seeded recalls, timestamps and no audio: one
   Mint, one Worn that is due for review, one Warped and one Haunted.
10. The sample tape SHALL be the same each time (apart from IDs) and SHALL pass the tape
    rules in Requirement 2 without Demo mode.
11. The session countdown (Requirement 3) SHALL NOT be affected by Demo time warp.

_Property (PBT): virtual time never decreases as real time increases; with time warp off,
virtual elapsed time equals real elapsed time; with time warp on, it is 1440 times real
elapsed time; turning warp on or off does not change virtual time at that moment; the sample
tape is valid, deterministic, and has exactly one track in each of Mint, Worn (due), Warped
and Haunted at the moment it is created._

### Requirement 13: Playing through network failures

**User Story:** As a student, I want my session to keep running when my connection drops,
so that a bad network never interrupts my focus or loses my progress.

#### Acceptance Criteria

1. WHEN the API is unreachable during a session THEN the timer, controls, focus audio and
   local recording SHALL keep working without interruption.
2. WHEN a session event or recall cannot be delivered THEN the frontend SHALL retry it in
   order at a fixed interval of about 5 seconds for a few attempts, and the UI SHALL show a
   recall as "scoring pending" until it is delivered.
3. WHEN the same client event ID is received more than once THEN the backend SHALL apply it
   only once.
4. (Optional — ship only if time allows) WHEN an event or recall cannot be delivered THEN
   the frontend SHALL add it to a pending queue, persisted in local storage, with a
   client-generated ID.
5. (Optional — ship only if time allows) WHILE pending items exist THEN the frontend SHALL
   retry delivery with exponential backoff (1 s, doubling to a maximum of 30 s) and SHALL
   deliver them in the order they occurred.
6. (Optional — ship only if time allows) WHILE the API is unreachable THEN the frontend
   SHALL show a predicted strength labelled "unsynced" in text.
7. (Optional — ship only if time allows) WHEN the connection returns and all pending items
   are delivered THEN the frontend SHALL replace the predicted strength with the value
   returned by the API.
8. (Optional — ship only if time allows) IF the user closes or reloads the page with pending
   items THEN the system SHALL resume delivery of the persisted queue on the next visit.
9. (Optional — ship only if time allows) IF a pending item is rejected with an HTTP 4xx
   response THEN the frontend SHALL drop it and SHALL NOT retry it.

_Property (PBT): for any event sequence and any pattern of delivery failures and duplicates,
the final backend state equals applying each event exactly once in order. Optional: delivery
order equals occurrence order, the queue is empty once every item is acknowledged, and the
predicted strength equals the backend result for the same events._

### Requirement 14: Mixtape DJ (automatic planning)

**User Story:** As a student with a list of topics, I want the app to build a tape for me, so
that I don't have to plan the session myself.

#### Acceptance Criteria

1. (Optional — ship only if time allows) WHEN the user submits 1–10 tasks (name, estimated
   minutes and 3–5 key terms), a tape length and a focus style THEN the system SHALL return a
   valid tape plan that satisfies all rules in Requirement 2.
2. (Optional — ship only if time allows) WHEN the user does not choose a focus style THEN
   the system SHALL use Pomodoro (25/5). The focus styles are Pomodoro (track 25, interlude
   5) and Deep work (track 50, interlude 10).
3. (Optional — ship only if time allows) WHEN a focus style is chosen THEN the planner SHALL
   use the smaller of the style's track length and the side capacity as the maximum track
   duration, and the style's interlude length between tracks on the same side.
4. (Optional — ship only if time allows) The planner SHALL keep tasks in the order the user
   gave them.
5. (Optional — ship only if time allows) WHEN a task estimate is under the minimum track
   duration THEN the planner SHALL round it up to that minimum.
6. (Optional — ship only if time allows) WHEN a task is longer than the maximum track
   duration THEN the planner SHALL split it into multiple tracks named "<task> (part N)",
   each at least the minimum track duration and at most the maximum, whose durations sum to
   the (rounded) task estimate. Each part SHALL keep the task's key terms.
7. (Optional — ship only if time allows) WHEN a task does not fit in the space remaining on
   the tape THEN the planner SHALL skip that whole task, add it to the left-out list, and
   keep trying each later task in order, so that the included tasks keep their original
   relative order.
8. (Optional — ship only if time allows) The planner SHALL return the names of all left-out
   tasks, and SHALL NOT include part of a task unless all of its parts fit.
9. (Optional — ship only if time allows) WHEN no LLM provider is configured THEN the system
   SHALL use the rule-based planner and the feature SHALL still work.
10. (Optional — ship only if time allows) WHEN an LLM provider is configured and returns an
    invalid plan or fails THEN the system SHALL fall back to the rule-based planner.
11. (Optional — ship only if time allows) WHEN a plan is generated THEN the user SHALL be
    able to edit it before saving it, and the edited plan SHALL be validated by the
    Requirement 2 rules.

_Property (PBT): for any task list (1–10 tasks, 1–240 minutes each), any tape length and any
focus style, the plan is valid under Requirement 2 and every track is at most the maximum
track duration; included plus left-out task names equal the input names with no duplicates;
included tasks keep input order; the parts of each included task sum to the rounded estimate;
a left-out task never has parts in the plan; a task that is left out would not have fitted in
the space remaining at the time it was tried; the planner is deterministic for the same
input._

### Requirement 15: Optional extras

**User Story:** As a student, I want feedback on what I missed and a way to share a tape, so
that I can study with friends.

#### Acceptance Criteria

1. (Optional — ship only if time allows) WHERE an LLM provider is configured AND the user
   asks for feedback on a scored recall THEN the system SHALL return short feedback on the
   missed key terms, and SHALL NOT store the recall text.
2. (Optional — ship only if time allows) WHERE no LLM provider is configured THEN the system
   SHALL hide the feedback control.
3. (Optional — ship only if time allows) WHEN the user shares a tape THEN the system SHALL
   create a read-only link to the tape plan (title, length, topics and key terms), without
   recordings, strengths or recall history.
4. (Optional — ship only if time allows) WHEN a friend opens a shared link THEN the system
   SHALL let them copy the plan into their own shelf as a new tape.

_Property (PBT): a shared plan contains no recall, strength or listener data; copying a shared
plan creates a valid tape under Requirement 2 with all tracks unrecorded._

### Requirement 16: Spooky atmosphere

**User Story:** As a student, I want the app to feel like a haunted dorm room, with a
decorated page edge, ghosts behind decaying tapes and a real wooden shelf, so that the
spooky design shows how well I remember and makes studying more fun.

#### Acceptance Criteria

1. THE Decor strip SHALL appear along the bottom of every page and SHALL contain 3 to 5
   candles in total with flickering flames, carved pumpkins (jack-o'-lanterns), webs and a
   small spider. THE Decor strip SHALL group the candles, pumpkins and webs into a
   bottom-left group and a bottom-right group, and SHALL leave the middle of the strip empty.
2. WHEN a random interval of 8 to 20 seconds has passed, THE Decor strip SHALL animate the
   spider crawling along the web.
3. THE Decor strip SHALL be decorative only: it SHALL have `aria-hidden="true"` and
   `pointer-events: none`, and SHALL contain no text.
4. THE Decor strip SHALL sit in normal page flow at the end of the page, after the footer,
   and SHALL cover no button or text (it is not fixed and needs no bottom padding).
5. WHILE the viewport width is below 640 px, THE Decor strip SHALL be shorter than on wider
   viewports, SHALL show exactly 3 candles (2 in the bottom-left group and 1 in the
   bottom-right group) and 1 pumpkin in each group, scaled to fit at 360 px, and it SHALL
   still sit in normal flow after the footer without covering content.
6. THE candle flame flicker SHALL have a frequency of at most 8 Hz.
7. WHILE a tape is Haunted, THE system SHALL show a Tape ghost drifting slowly behind that
   tape.
8. WHILE a tape is Dead, THE system SHALL show a Reaper silhouette behind that tape.
9. WHILE a tape is Mint, Worn or Warped, THE system SHALL show neither a Tape ghost nor a
   Reaper silhouette for that tape.
10. THE system SHALL draw the Tape ghost and the Reaper silhouette behind the tape on the
    shelf, on the J-card and in the player.
11. WHILE a tape is Haunted, THE player SHALL show the Tape ghost behind the cassette, and
    there SHALL be no separate shadow figures.
12. WHILE a tape is a Ghost, THE shelf SHALL show the Reaper silhouette behind the translucent
    "Forgotten" tape required by Requirement 11.3.
13. THE shelf SHALL be drawn as a wooden bookshelf made of Shelf planks, each with a visible
    front edge and a cast shadow.
14. THE shelf SHALL show each tape standing on a Shelf plank as a Tape spine that displays
    the tape's title, length and condition as text.
15. THE shelf SHALL place several Tape spines on each Shelf plank.
16. WHEN a Shelf plank holds as many Tape spines as fit across its width, THE shelf SHALL
    place the next Tape spine on a new Shelf plank below it.
17. WHEN the user hovers over or focuses a Tape spine, THE shelf SHALL pull that tape slightly
    forward.
18. WHEN the user clicks a Tape spine, or presses Enter or Space while it has focus, THE
    system SHALL open that tape's J-card.
19. THE Tape spine SHALL be reachable by keyboard, SHALL show a visible focus indicator and
    SHALL have an `aria-label` that includes the tape's title, length and condition.
20. WHERE the user has `prefers-reduced-motion` enabled, THE system SHALL draw the Decor
    strip, Tape ghosts, Reaper silhouettes and Tape spines without flame flicker, spider
    crawl, ghost drift or hover movement, and SHALL show the hover and focus states with a
    static highlight instead.
21. WHERE the user has `prefers-reduced-motion` enabled, THE system SHALL keep the condition
    text of every tape visible and readable.
22. THE Decor strip, Tape ghost, Reaper silhouette and Shelf planks SHALL be original inline
    SVG or CSS drawings that use only Design-system colours.
23. THE system SHALL NOT load any image file or external asset to draw the Decor strip, Tape
    ghost, Reaper silhouette or Shelf planks.
24. THE system SHALL show the condition of every tape as text, so that no tape condition is
    shown only by a Tape ghost, a Reaper silhouette or colour.
25. THE two Decor strip groups SHALL NOT overlap each other and SHALL NOT be cut off at any
    viewport width of 360 px or more.

_Property (PBT): the figure shown behind a tape is a pure function of its condition: Tape
ghost for Haunted, Reaper silhouette for Dead, none for Mint, Worn and Warped, and the same
result for any strength inside a condition band. For any list of tapes and any plank
capacity of at least 1, the shelf layout places every tape exactly once, keeps the input
order, puts at most the capacity on each plank, and fills each plank before starting the
next. With reduced motion on, every animation setting for the flame, spider, ghost and hover
is 0. Flame flicker frequency is never above 8 Hz._

### Requirement 17: Haunted night sky backdrop

**User Story:** As a student, I want every page to sit under a haunted night sky with a
full moon, a graveyard with two dead trees and a swing, so that the whole app feels like a
spooky dorm night without making anything harder to read.

#### Acceptance Criteria

1. THE Night sky backdrop SHALL appear behind all content on every page and SHALL show a
   dark night sky.
2. THE Night sky backdrop SHALL show the Moon as a large full moon in yellow-orange with a
   soft halo.
3. THE Night sky backdrop SHALL show the Graveyard silhouette along the bottom of the page,
   containing rolling hills, crooked R.I.P. headstones, a leaning cross, an iron gate and
   two twisted dead trees: a large Left tree on the left and the existing Right tree on the
   right. Each tree SHALL be drawn in the plum-950 Design-system colour and SHALL stay
   behind all content.
   - WHILE the viewport width is 1280 px or more, each tree SHALL be drawn in an inline SVG
     in its Tree box (the Left tree together with the Swing and the Swing ghost in ONE SVG,
     the Right tree in its own SVG), anchored to its edge of the viewport and outside the
     dimmed graveyard group, so that BOTH trees are clearly visible against the hills. Each
     trunk SHALL end at the bottom of its Tree box and its base SHALL look rooted on the
     hills. IF the window is too short for a Tree box with a positive height, THEN neither
     tree SHALL be drawn.
   - WHILE the viewport width is 640 px to 1279 px, both trees SHALL be plain plum
     silhouettes with no outline, drawn inside the dimmed graveyard layer at its existing
     opacity, so that text contrast stays as it is today ("clearly visible" does not apply).
   - WHILE the viewport width is below 640 px, THE Night sky backdrop SHALL draw only a
     smaller Left tree, not cropped by the edge of the viewport, inside the dimmed
     graveyard layer at its existing opacity, and SHALL NOT draw the Right tree.
4. THE Night sky backdrop SHALL show several Grave lights between the graves.
5. THE Night sky backdrop SHALL show a Fog layer across the Graveyard silhouette.
6. THE Moon halo SHALL pulse with a period of at least 4 seconds.
7. THE Grave lights SHALL flicker at a frequency of at most 8 Hz.
8. THE Fog layer SHALL drift slowly across the Graveyard silhouette.
9. Removed.
10. Removed.
11. Removed.
12. Removed.
13. Removed.
14. THE Night sky backdrop SHALL be fixed in position, SHALL use a z-index below all page
    content, and SHALL have `aria-hidden="true"` and `pointer-events: none`.
15. THE Night sky backdrop SHALL contain no text.
16. THE Night sky backdrop SHALL be dim enough that the contrast ratio of every text,
    button and condition label on every page is the same as it was before the backdrop was
    added.
17. WHERE the user has `prefers-reduced-motion` enabled, THE Night sky backdrop SHALL draw
    the Moon and the Graveyard silhouette without any Grave light flicker, Fog layer drift
    or Moon halo pulse, and, while the viewport width is 1280 px or more, with the Swing
    still and no Swing ghost (Requirements 17.23–17.26). Below 1280 px there is no Swing
    and no Swing ghost whatever the setting. Lamp light and Lightning bolt behaviour under
    reduced motion is set by 17.42. Exception: while the viewport width is 1280 px
    or more and the Tree box has no positive height, the trees and the Swing are not drawn,
    and the Moon and the rest of the Graveyard silhouette are still drawn.
18. THE Night sky backdrop SHALL be drawn with original inline SVG or CSS that uses only
    Design-system colours: condition-worn yellow and label-orange for the Moon and the
    Grave lights, and plum shades for the sky and the silhouettes. Narrow exception: WHILE
    the viewport width is 1280 px or more, each tree SHALL have a thin condition-haunted
    outline at an opacity of at most 0.5, with no glow, blur or shadow. The outline is
    decorative only and does not show any tape's condition. Below 1280 px there is no
    outline. The same outline rule (condition-haunted, opacity at most 0.5, no glow, blur
    or shadow, only while the viewport width is 1280 px or more) also applies to the Lamp
    post (17.28 onwards). "No glow" applies to the tree and Lamp post outlines. A second
    narrow exception: WHILE the viewport width is 1280 px or more, each Lightning bolt
    (17.37 onwards) SHALL be drawn in plastic-100. The Lamp light uses condition-worn
    (17.28 onwards). The Lamp halo is allowed as a flat, semi-transparent condition-worn
    shape with no filter, blur, shadow or gradient. The halo MAY dim together with the Lamp
    light using opacity only, and its size SHALL NOT animate.
19. THE system SHALL NOT load any image file or external asset to draw the Night sky
    backdrop.
20. THE Night sky backdrop SHALL animate only the CSS `transform` and `opacity`
    properties.
21. THE Night sky backdrop SHALL keep the Decor strip (Requirement 16) at the bottom of
    the page, in normal page flow after the footer.
22. WHILE the viewport width is 1280 px or more AND the Tree box has a positive height,
    each tree, all of its branches, its outline, and (for the Left tree) the Swing's full
    movement including the Swing ghost SHALL lie inside its Tree box, in the empty Side
    gutter outside the main content column (`max-w-5xl`). Each tree SHALL be drawn with a
    tall, narrow viewBox and scaled to fit its Tree box, anchored to the left edge (Left
    tree) or the right edge (Right tree) and to the bottom of the box, so that nothing is
    cropped (each gutter is 128 px wide at exactly 1280 px). The Swing seat and the Swing
    ghost SHALL stay above the base of the Left tree's trunk. No tree part, Swing or Swing
    ghost SHALL overlap any text or control. IF the window is too short for a Tree box with
    a positive height, THEN THE Night sky backdrop SHALL draw neither tree and no Swing.
23. WHILE the viewport width is 1280 px or more AND the Tree box has a positive height, THE
    Night sky backdrop SHALL show the Swing hanging from a branch of the Left tree, in the
    same inline SVG as the Left tree with no seam, with its seat empty. THE Swing SHALL
    rotate smoothly around the point where its ropes meet the branch, about 8 degrees to
    each side, and one full back-and-forth SHALL take 4 seconds. WHILE the viewport width is
    below 1280 px, THE Night sky backdrop SHALL NOT show the Swing.
24. IN each 10 second cycle, THE Swing seat SHALL start empty, THEN the Swing ghost SHALL
    fade in over 1 second, stay for about 2 seconds, and fade out over 1 second. THE Swing
    ghost SHALL move with the Swing, SHALL have an opacity of at most 0.45, and SHALL NOT
    flash. THE Swing ghost SHALL be shown only while the viewport width is 1280 px or more
    and the Swing is shown, and SHALL NOT be drawn behind any text or control. THE Swing
    ghost is an approved exception to the product rule that the horror always reflects app
    state: it is decorative only and does not show any tape's condition.
25. THE Swing and the Swing ghost SHALL be original inline SVG that uses only Design-system
    colours, SHALL have `aria-hidden="true"`, SHALL contain no text, SHALL have no pointer
    events, SHALL sit in their own animated group, and SHALL NOT be inside the dimmed
    Graveyard silhouette group, so that the Swing ghost can be seen. THE Swing ghost SHALL
    NOT show or imply the condition of any tape.
26. WHERE the user has `prefers-reduced-motion` enabled AND the viewport width is 1280 px or
    more AND the Swing is shown, THE system SHALL draw the Swing still and SHALL NOT draw
    the Swing ghost.
27. THE Swing's full movement, including the Swing ghost, SHALL stay inside the Tree box:
    at least 140 px above the bottom of the viewport and below the 73 px header, scaling
    down on short windows to keep this. This keeps it clear of the footer and the Decor
    strip (117 px tall together at 1280x720), even at the end of a long page. The Night sky
    backdrop stays fixed (17.14).
28. WHILE `swingEnabled(width, height)` is true (viewport width 1280 px or more and a Tree
    box of positive height), THE Night sky backdrop SHALL show the Lamp post in the right
    Tree box. WHILE `swingEnabled(width, height)` is false, THE Night sky backdrop SHALL NOT
    draw the Lamp post, the Lamp light or any Lightning bolt.
29. THE Lamp post SHALL be a plum-950 post drawn inside the Right tree's inline SVG, under
    the large branch, clear of the trunk and of every branch, with its base at the bottom
    of that SVG's viewBox. THE Lamp post SHALL have a thin condition-haunted outline at an
    opacity of at most 0.5 (17.18).
30. THE Lamp light SHALL be drawn in condition-worn, with a halo that is a flat,
    semi-transparent SVG shape whose size never animates (its opacity MAY dim with the Lamp
    light, 17.31) and that uses no filter, blur, shadow or gradient. THE halo SHALL be at
    most 80 CSS px across at every supported window size. Its diameter in viewBox units
    SHALL come from a pure function, `min(16, 80 / (treeBoxHeight(height) / 520))`, used
    only when the Lamp is drawn. The tree SVG's height-based scale (Tree box height ÷ 520) is
    the largest scale the SVG can have, so the halo cannot exceed 80 CSS px. THE tree SVG
    SHALL NOT be resized or clamped for this purpose (17.22 is unchanged).
31. THE Lamp light SHALL be steadily on at full brightness, except from 18 s to 20 s of each
    Night sky cycle. During those 2 s THE Lamp light SHALL dim smoothly to 25% brightness
    and back exactly 6 times (3 times per second), then SHALL stay steadily on. THE Lamp
    light SHALL NOT turn fully off at any time. A lamp flash starts when the Lamp light
    begins to dim and ends when it is fully bright again.
32. THE Night sky backdrop SHALL run the Lamp light and Lightning bolts on one shared
    Night sky cycle of 40 s, and the Lamp light and Lightning bolt animations SHALL start
    together when the backdrop mounts. THE timing of the Moon halo, Fog layer, Grave
    lights, Swing and Swing ghost SHALL NOT change.
33. THE Lamp light and Lightning bolt animations SHALL use only CSS `opacity` and
    `transform` animations and SHALL NOT use JavaScript timers.
34. THE Lamp post, Lamp light and Lightning bolts SHALL lie fully inside the Tree boxes (in
    the Side gutters, below the header and at least 140 px above the bottom of the
    viewport) and SHALL NOT be drawn behind any text or control. THE contrast required by
    17.16 SHALL stay unchanged.
35. THE Lamp post, Lamp light and Lightning bolts SHALL be original inline SVG that uses
    only Design-system colours, SHALL have `aria-hidden="true"`, SHALL contain no text and
    SHALL have no pointer events. They are decorative only and do not show or imply the
    condition of any tape. They are approved exceptions to the product rule that the horror
    always reflects app state (same status as the Swing ghost in 17.24).
36. THE constants of the Night sky cycle (cycle length, Lamp flicker window, dip count,
    minimum brightness, strike times, rise and fade times, peak opacity) and the pure
    functions for lamp brightness, lightning opacity, flash start times and the halo
    diameter (17.30) SHALL live in `domain/nightSky.ts`, and THE CSS keyframes SHALL be
    built from the same constants.
37. (Lightning criteria 17.37 to 17.40, and the lightning parts of other criteria, may be
    dropped as a group, together with task 22.4, without affecting Requirement 19 or the Lamp
    criteria. Criteria 17.41 and 17.43 always apply: without lightning they cover the Lamp
    light only.) WHILE `swingEnabled(width, height)` is true AND motion is allowed, THE Night sky backdrop SHALL show one jagged Lightning
    bolt in each Side gutter, drawn behind the trees, in plastic-100.
38. THE left Lightning bolt SHALL strike at 12 s and THE right Lightning bolt SHALL strike at
    28 s of each Night sky cycle.
39. WHEN a Lightning bolt strikes, THE bolt SHALL rise to a peak opacity of 0.6 over 0.1 s
    and fade to 0 over 0.5 s, as one flash with no second flicker.
40. THE Night sky backdrop SHALL NOT show any full-screen or gutter-wide flash, glow, blur
    or thunder sound with a Lightning bolt.
41. THE Lamp light flicker and any Lightning bolt flash SHALL NOT overlap in time. A
    lightning flash starts when the bolt begins to rise and ends when it has faded out. FOR
    ANY 1 s window [t, t+1), including t and excluding t+1, and wrapping across the restart
    of the 40 s Night sky cycle, the number of Lamp light and Lightning bolt flashes that
    start inside the window SHALL be at most 3 in total. This limit covers the Lamp light
    and Lightning bolts only (the Lamp light only, while the Lightning bolts are not
    built), and does not cover the Grave lights or any other animation.
42. WHERE the user has `prefers-reduced-motion` enabled, THE Night sky backdrop SHALL NOT
    render the Lightning bolts, and SHALL draw the Lamp light steadily on at full
    brightness, with no animation class and no animation style.
43. THE flash start times of the Lamp light (from the dip number) and of each Lightning bolt
    SHALL be calculated from the shared Night sky cycle constants of 17.36, so that window
    counts (17.41) can be checked exactly at window edges, including windows that start at
    the exact start time of a flash. The Lamp light part (flash starts, flash count and
    flash tolerance) SHALL work without any lightning code; the Lightning bolts only add to it.
44. THE lamp brightness function SHALL return 0 when the Lamp is not drawn (17.28). WHILE the
    Lamp is drawn, it SHALL return 1 under reduced motion and a value from 0.25 to 1
    otherwise.

_Property (PBT): with reduced motion on, every animation setting for the lights, fog, halo
and Swing is 0, while the Moon, the Graveyard silhouette and the trees are still drawn and,
where the Swing is shown, the still Swing is drawn (exception: at 1280 px or more with a
Tree box of no positive height, the trees and the Swing are not drawn, while the Moon and
the rest of the Graveyard silhouette still are). Light flicker frequency is never above
8 Hz, and the halo pulse period is never below 4 seconds. For any viewport width, any
viewport height and any reduced-motion setting, the Swing is drawn only at 1280 px or more
with a Tree box of positive height, the Swing ghost is enabled only when the Swing is drawn
and motion is allowed, its opacity is always within 0 to 0.45, and all Swing motion is 0
under reduced motion. The tree variant is a pure function of width and height: none at
1280 px or more with no Tree box, outlined trees at 1280 px or more with a Tree box, plain
silhouettes from 640 px to 1279 px, and only the smaller Left tree below 640 px. For any time, window size and motion setting: the
Lamp, Lamp light and Lightning bolts are drawn only when `swingEnabled(width, height)` is
true; lamp brightness is 0 when the Lamp is not drawn; when the Lamp is drawn and motion is
allowed it is never below 0.25 and never above 1, and is exactly 1 outside 18 s to 20 s of
the cycle; when the Lamp is drawn under reduced motion it is exactly 1 at every time; the
lamp brightness has exactly 6 dips between 18 s and 20 s; lightning opacity is 0 outside the
two strike windows, never above 0.6, starts at 12 s (left) and 28 s (right) and peaks at
12.1 s (left) and 28.1 s (right); for any
window [t, t+1) (t included, t+1 excluded, wrapping across the restart at 40 s, including
windows that start exactly at a flash start time), the Lamp light and Lightning bolt flashes
that start inside it number at most 3 in total (this does not cover the Grave lights);
lightning and lamp flicker never overlap in time; with reduced motion on there is no
lightning. For any valid window size, including heights above 2813 px, the halo diameter in
viewBox units is at most 16 and the halo is at most 80 CSS px across at the largest tree
scale (Tree box height ÷ 520)._

### Requirement 18: Ghost pointer

**User Story:** As a student, I want the mouse pointer to be a little ghost, so that the app
feels haunted down to the cursor while every control still looks and works as before.

#### Acceptance Criteria

1. THE Ghost pointer SHALL be the 👻 emoji from the system font, drawn inside an inline SVG
   data-URI used as a CSS `cursor` value. The data-URI SHALL start with
   `data:image/svg+xml;charset=utf-8,` and SHALL be percent-encoded, with the emoji written
   as `%F0%9F%91%BB`. THE default Ghost pointer SHALL be 28 by 28 px, with the hotspot at
   the visible top centre of the ghost.
2. THE system SHALL NOT use any image file, package or JavaScript mouse tracking to draw the
   Ghost pointer.
3. WHILE the pointer is over an enabled button, link or other clickable control, including
   any element that uses Tailwind's `cursor-pointer` class, THE system SHALL show a larger
   Ghost pointer of 32 by 32 px, with the hotspot at the visible top centre of the ghost.
4. WHILE the pointer is over a text field or any editable text area, including one that
   also has a `tabindex`, THE system SHALL keep the text cursor.
5. WHILE the pointer is over a disabled control, THE system SHALL keep that control's
   current cursor.
6. THE Ghost pointer SHALL always include a standard fallback cursor: `auto` for the default
   pointer, and `pointer` for clickable controls.
7. THE Ghost pointer SHALL NOT change touch devices.
8. THE system SHALL keep all existing hover and focus styles, so that the cursor is never
   the only sign that something is clickable.

_Property (PBT): not applicable. This requirement is CSS only, with no domain function. It
is checked by a stylesheet test (see the design) and by eye._

### Requirement 19: Background music

**User Story:** As a student, I want to turn on quiet, spooky background music that stays
silent whenever I am studying or recording, so that the app feels haunted without getting
in the way of focus audio or my voice.

#### Acceptance Criteria

1. THE Music SHALL be separate from focus audio: it SHALL add no focus sound and SHALL NOT
   change Requirement 10.
2. THE Music engine SHALL generate an original 24 s haunted loop with the Web Audio API,
   made of a low drone, soft wind, sparse music-box notes and a faint bell, and SHALL NOT
   copy a known tune.
3. THE Music engine SHALL NOT use any audio file or audio package, and SHALL NOT produce
   screams, sudden noises or jump scares.
4. THE Music engine SHALL give every note and bell a soft attack of at least 20 ms.
5. THE Music loop SHALL be deterministic, using its own seed, SHALL have a loudness similar
   to the focus sounds before volume is applied, and SHALL have a peak limit.
6. THE Music loop SHALL wrap smoothly at 24 s, including the drone, the wind and the note
   tails, with no click or gap.
7. WHERE helpers are shared with `focusAudio.ts`, THE helpers SHALL be exported from that
   file without changing the behaviour of the focus audio.
8. WHEN a page loads, THE Music SHALL be off, and THE system SHALL NOT save the Music
   setting.
9. THE header SHALL contain a Music on/off button just before Settings, at the same 40 px
   size (`h-10 w-10`) as the Settings button, and THE Music button SHALL NOT shrink. THE
   button SHALL be a real button with a visible icon, an `aria-label` and `aria-pressed`,
   and SHALL show whether Music is on or off without relying on colour alone. THE Settings
   button SHALL stay at the right edge of the header content, so that its open menu stays
   fully on screen at 360 px.
10. WHILE the viewport width is 360 px or more, THE header SHALL have no horizontal overflow
    and no overlapping controls, including while both the Demo mode badge and the Demo time
    warp badge are shown and while the Settings menu is open. WHILE the viewport width is
    below 640 px, THE header MAY wrap onto a second row. WHILE the viewport width is 1280 px
    or more, THE header SHALL keep its current height (HEADER_HEIGHT_PX is 73, the browser
    measures about 72.7 px), with or without the badges. At 640 px with both badges, a
    taller header (about 97 px) is allowed.
11. WHEN the user clicks the Music button, THE Music engine SHALL create or resume its
    AudioContext directly in that click handler. THE Music engine SHALL NOT create or
    resume the AudioContext on page load, in an effect, or on any other click.
12. THE system SHALL have one Music engine for the whole app, above the routes, so that
    Music keeps playing between pages, and SHALL NOT create a second Music engine.
13. WHEN the user turns Music off, THE Music engine SHALL stop its source.
14. WHEN the app unmounts, THE Music engine SHALL close its AudioContext.
15. IF Web Audio fails (including the cases in 19.36 and 19.37), THEN THE system SHALL show
    that Music is off and SHALL continue to work.
16. WHILE Music is on and no Music hold is active, THE Music engine SHALL play at a fixed
    gain of 0.2 and SHALL fade in over 2 s.
17. WHEN a Music hold becomes active, THE Music engine SHALL cancel any fade in progress
    and SHALL reach a gain of exactly 0 within 50 ms.
18. WHILE any Music hold is active, THE Music SHALL stay silent, and WHEN the user turns
    Music on, THE Music SHALL stay silent until every Music hold is released.
19. WHEN a Music hold is released while Music is off, THE Music engine SHALL keep Music
    off.
20. WHILE the CassettePlayer status is playing, paused or flipping (including interludes),
    THE CassettePlayer SHALL hold the Music, using ONE boolean that is true for playing,
    paused and flipping, so that a change between those statuses SHALL NOT release the hold
    and take it again. WHEN the status becomes stopped or finished, or the CassettePlayer
    unmounts, THE CassettePlayer SHALL release its hold. Focus audio SHALL follow
    Requirement 10 at all times, including while the player holds the Music, and taking or
    releasing a Music hold SHALL NOT start, stop or change focus audio. THE CassettePlayer MAY take the hold in a layout effect, and an
    overlap of up to 50 ms with the focus sound is allowed.
21. WHILE the RecallPanel voice status is starting or recording (the existing
    `RecallVoiceStatus` values), THE RecallPanel SHALL hold the Music, wherever the
    RecallPanel is used. The status while waiting for the microphone remains "starting".
22. WHEN the user presses REC, THE recall flow (`begin()` in `useRecall`) SHALL take a
    separate Music hold for that attempt, synchronously at the start of `begin()`, before
    the wait of 19.29 and before it calls getUserMedia. THE hold SHALL be kept until the
    microphone has stopped (19.33). THE RecallPanel SHALL NOT rely on `onRecordingChange` or
    on a React effect that runs after getUserMedia to take the hold. Each attempt SHALL have
    its own hold, and an older attempt SHALL NOT release a newer attempt's hold.
23. WHEN the user presses play on a JCard recording, THE JCard SHALL take a Music hold
    for that play attempt before loading starts, and SHALL release it when loading fails,
    when no recording is found, or when playback ends or stops. Each hold SHALL belong to
    one play attempt and SHALL be released even if its row has unmounted. IF a row unmounts
    while its recording is loading, THEN THE JCard SHALL keep the hold until loading has
    settled and any playback handle has been stopped, and only then release it. IF a row
    unmounts during playback, THEN THE JCard SHALL stop the playback first and then release
    the hold.
24. WHEN the user starts playback on another JCard row, THE JCard SHALL take the new row's
    hold BEFORE it calls `stopActive()` for the old row, SHALL keep the hold of the new row,
    and SHALL NOT release it when the previous row's hold ends. WHEN the user presses Stop,
    THE JCard SHALL NOT take a new hold.
25. THE code that takes each hold (CassettePlayer, the recall flow and JCard) SHALL release
    it on every way the hold can end, including errors, cancellation and unmounting (see
    19.32 for a pending microphone request). THE Music engine SHALL NOT release holds.
26. THE Music holds SHALL be independent of each other, and releasing the same hold twice
    SHALL have the same result as releasing it once.
27. WHILE no Music provider is present, THE Music hold functions SHALL do nothing, so that
    CassettePlayer, RecallPanel and JCard can be tested alone.
28. THE Music target gain rule and the hold tracking SHALL be pure domain functions with no
    I/O.
29. WHEN `begin()` takes its hold AND the Music may still be audible (Music is on, including
    during a fade-in or during a silence ramp that has not finished), THE recall flow SHALL
    wait 60 ms with a normal timer (`setTimeout`) before it calls getUserMedia, and SHALL NOT
    use the AudioContext clock for the wait. A second hold taken during the 50 ms ramp SHALL
    wait until 60 ms after the ramp started (only the time that remains, not a new 60 ms),
    so getUserMedia is never called while Music is audible.
30. IF Music is off, or is already silent, or no Music provider is present, THEN THE recall
    flow SHALL NOT wait, and SHALL call getUserMedia synchronously in the same call as
    `begin()`.
31. WHEN the wait of 19.29 ends, THE recall flow SHALL check the attempt number and that the
    component is still mounted. IF the attempt was cancelled or the component has unmounted,
    THEN THE recall flow SHALL release that attempt's hold and SHALL NOT call getUserMedia.
32. IF the attempt is cancelled or the component unmounts WHILE getUserMedia is pending,
    THEN THE recall flow SHALL keep that attempt's hold until the request settles, SHALL stop
    the tracks of any stream it returns before releasing the hold, and SHALL keep the hold
    alive even though the RecallPanel has unmounted.
33. WHEN a recording is finished normally, `finish()` SHALL release the hold after it has
    called `recorder.stop()` and stopped all stream tracks, and SHALL NOT wait for the
    recording to be saved.
34. IF getUserMedia, `new MediaRecorder` or `recorder.start()` fails, THEN THE recall flow
    SHALL stop any tracks, clean up the timer, speech recognition and refs, release the
    hold, and, for the current attempt on a mounted component, show the typing fallback
    (5.9). THE status SHALL NOT stay "starting" after an error.
35. THE order of events for a REC attempt SHALL be: Music silent, getUserMedia called,
    tracks stopped, hold released.
36. WHEN a new Music AudioContext is first created and its state is "suspended" before it
    has run, THE Music engine SHALL NOT turn Music off because of that state alone.
37. IF `resume()` rejects, or the AudioContext stops running AFTER it has been running,
    THEN THE Music engine SHALL turn Music off and stop its source, and SHALL keep Music off
    until the next click on the Music button.
38. WHEN the user turns Music off while `resume()` is pending, THE Music engine SHALL NOT
    start the Music later.
39. THE Music engine SHALL ignore AudioContext state changes caused by its own cleanup.
40. WHEN two JCard rows are loading at the same time and finish in either order, THE Music
    SHALL have at least one hold at every moment from the first Play press to the end of
    playback.
41. THE layout rules of 19.9 and 19.10 SHALL be checked in a real browser, because jsdom
    cannot check layout.

_Property (PBT, fast-check): for any sequence of turning Music on or off, adding holds and
releasing holds, including repeated releases, the target gain is 0 when Music is off or any
hold is active, and is 0.2 otherwise. The target gain is never above 0.2. Releasing a hold
twice gives the same state as releasing it once, and a release never turns Music on._
