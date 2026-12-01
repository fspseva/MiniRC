# Track settings (minimum lap per track) — design

Date: 2026-11-20 · Size: small change

## Why
False reads (a car reversing over the loop, a crash or a car stopped on the loop) can add laps. The only
filter today is a fixed 3 s minimum lap (`src/engine.ts:160`), and the right value depends on the track.
The operator is busy and can't review laps one by one, so the filter has to work with no input from the
operator during a heat.

## Goals
- Register tracks, each with a **name** and a **minimum lap** (seconds). One track is **active**.
- Every heat uses the active track's minimum lap. A read faster than that is ignored.
- Replace the "Club settings" button in the Operator with a **gear ⚙** that opens a menu with
  **Brand settings** (today's Club settings, renamed: club name, second line, accent colour, logo) and
  **Track settings**.

## Non-goals
- Choosing the track per heat (user picked a single active track).
- Saving the track in the stored heat results, reference times per track.
- A pace-based filter (see Approaches).

## Anti-goals
- Never erase a real lap without anyone noticing. Missing laps are worse than a rare extra lap.
- Nothing new for the operator to check during a heat.

## Approaches
- **A — Track minimum lap only (chosen).** Simple. Never erases a real lap as long as the minimum is set
  just under the fastest possible lap on that track. Weak spot: a reverse or crash read that lands above
  the minimum still counts one extra lap.
- B — Track minimum plus a rule based on the car's pace, with a short read held until the next lap
  confirms it. Catches more cases, but the good lap shows on the big screen one lap late and the end of
  the heat gets complicated. Rejected for now. A pace rule without confirmation was rejected because two
  bad opening laps make the filter throw away every good lap that follows, so the car silently loses about
  half its laps.

## Decisions
- **Tracks are separate from brand/club data:** stored in their own file, `data/tracks.json`
  (`{ activeId, tracks: [{ id, name, minLapMs }] }`), with the same atomic write as `cars.json`.
- **Active track** is chosen in Track settings by clicking a track. The active track's name is shown at
  the top of the Operator.
- **No track registered:** minimum lap = 3 s (today's behaviour).
- **Minimum lap range:** 1 to 60 s, entered in seconds with one decimal.
- **Changing the track or its minimum during a heat** applies from the next heat. The server copies
  `minLapMs` into the heat config when the heat is sent to the grid **and again at Start**, so a heat
  still waiting on the grid (or aborted back to it) uses the track that is active when it starts.
- A tracks file that can't be read is kept as `tracks.json.bad-<time>`; invalid tracks are dropped. Both are
  reported in the Operator log at startup.
- **Ignored reads** count nothing, change nothing and show as one line in the Operator log, for example
  `read ignored: car 1, 3.8 s (track minimum 5.0 s)`. The double read caused by the same pass, under 1 s,
  is ignored without a log line so the log isn't flooded.
- "Club settings" is renamed **Brand settings** everywhere in the UI. The existing settings file and API
  (`settings.json`, `/api/settings`) stay as they are, so saved brands keep working.

## Left to the builder
- Track CRUD over the existing WebSocket commands or a small `/api/tracks`, whichever fits `server.ts`.
- Gear menu and Track settings overlay styled like the current Club settings overlay.
- Tests: engine test for the ignored-read log, and server-side tests for the tracks file
  (create, edit, delete, active track, validation, deleting the active track leaves no active track → 3 s).
