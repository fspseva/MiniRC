# Track settings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tracks with a name and a minimum lap, one active track whose minimum lap every heat uses, managed from a new gear menu (Brand settings + Track settings) in the Operator.

**Architecture:** A small `TrackStore` module owns `data/tracks.json`. The server fills `minLapMs` from the active track when a heat is configured, and exposes track commands over the existing WebSocket. The engine logs reads it ignores (except same-pass double reads under 1 s).

**Tech Stack:** Node 24 (TypeScript run natively), `node:test`, `ws`, vanilla JS Operator page.

**Spec:** `docs/superpowers/specs/2026-11-20-track-settings-design.md`

## Global Constraints

- No track registered → minimum lap 3000 ms (today's behaviour).
- Minimum lap accepted range: 1–60 s, one decimal (stored as ms, 1000–60000).
- Track or minimum-lap changes apply from the next heat (filled at `configure`).
- Ignored read log copy: `read ignored: car <id>, <s.s> s (track minimum <s.s> s)`. Reads under 1000 ms after the last crossing are ignored silently.
- "Club settings" is renamed "Brand settings" in the UI only; `settings.json` and `/api/settings` stay unchanged.
- Tracks live in `data/tracks.json`, separate from brand settings, written atomically (tmp + rename).
- The project is not a git repository: no commit steps.

## Review Focus

- Deleting the active track → no active track → 3 s. (Test in Task 1.)
- `tracks.json` missing or corrupt → start with no tracks, no crash. (Test in Task 1.)
- Invalid input: empty/whitespace name, minimum lap outside 1–60 s or not a number → rejected with a clear error, nothing saved. (Test in Task 1.)
- Heat already on the grid when the active track changes → that heat keeps its minimum; the next configure picks up the new one. (Covered by design: `configure` copies the value; verified manually in Task 3.)
- Operator config sending its own `minLapMs` must not override the track. (Server sets it after spreading `msg.config`; Task 2.)

---

### Task 1: TrackStore

**Files:**
- Create: `src/tracks.ts`
- Test: `test/tracks.test.ts`

**Interfaces:**
- Produces:
  - `interface Track { id: string; name: string; minLapMs: number }`
  - `interface TracksState { activeId: string | null; tracks: Track[] }`
  - `const DEFAULT_MIN_LAP_MS = 3000`
  - `class TrackStore { static async open(file: string): Promise<TrackStore>; state(): TracksState; active(): Track | null; minLapMs(): number; add(name: string, minLapMs: number): Promise<Track>; edit(id: string, patch: { name?: string; minLapMs?: number }): Promise<Track>; remove(id: string): Promise<void>; setActive(id: string): Promise<void> }`
- Rules: names trimmed, 1–40 chars; `minLapMs` integer 1000–60000, rounded to 100 ms; ids `String(max+1)`; the first track added becomes active; removing the active track sets `activeId = null`; unknown id throws `Unknown track.`; every mutation saves.

- [ ] **Step 1: Write the failing tests** in `test/tracks.test.ts`, each using a fresh temp dir (`mkdtemp(join(tmpdir(), 'tracks-'))`):
  - `no file → no tracks, 3000 ms`: `state()` deep-equals `{ activeId: null, tracks: [] }`, `minLapMs() === 3000`.
  - `corrupt file → no tracks`: write `{nope` to the file, open, same as above.
  - `first track becomes active and sets the minimum`: `add('Indoor A', 5000)` → `active().name === 'Indoor A'`, `minLapMs() === 5000`.
  - `setActive switches the minimum`: add A 5000, B 3500, `setActive(b.id)` → `minLapMs() === 3500`.
  - `persists to disk`: after add+setActive, `TrackStore.open(sameFile)` returns equal `state()`.
  - `removing the active track falls back to 3000`: add A, `remove(a.id)` → `activeId === null`, `minLapMs() === 3000`.
  - `edit changes name and minimum`: `edit(id, { name: 'X', minLapMs: 4200 })` → both updated.
  - `validation`: `add('  ', 5000)`, `add('A', 999)`, `add('A', 60001)`, `add('A', NaN)` all reject; `edit('99', {})` rejects with `/Unknown track/`; state unchanged afterwards.
- [ ] **Step 2: Run** `node --test test/tracks.test.ts` → FAIL (module not found).
- [ ] **Step 3: Implement `src/tracks.ts`** per the Interfaces block; save like `saveCars` in `server.ts` (write `file + '.tmp'`, `rename`).
- [ ] **Step 4: Run** `node --test test/tracks.test.ts` → all pass; `npm test` → all pass.

### Task 2: Engine log for ignored reads + server wiring

**Files:**
- Modify: `src/engine.ts:160` (the double-read line in `countCrossing`)
- Modify: `src/server.ts` (open store, `configure`, new commands, `connection`)
- Test: `test/engine.test.ts`

**Interfaces:**
- Consumes: `TrackStore` from Task 1.
- Produces: WebSocket commands `addTrack {name, minLapMs}`, `editTrack {trackId, name?, minLapMs?}`, `removeTrack {trackId}`, `setActiveTrack {trackId}`; broadcast `{ type: 'tracks', tracks: TracksState }` after each change and on connection.

- [ ] **Step 1: Write the failing engine tests** in `test/engine.test.ts` (use the existing `setup()`; collect `eng.on('log', ...)` lines; config minLapMs is the default 3000):
  - `logs a read ignored by the track minimum`: pass T1 at 1000, 3500 → one log line equal to `read ignored: car 1, 2.5 s (track minimum 3.0 s)`; laps unchanged (0 after opening crossing).
  - `same-pass double read is ignored silently`: pass T1 at 1000, 1600 → no `read ignored` log line.
- [ ] **Step 2: Run** `node --test test/engine.test.ts` → the first new test fails.
- [ ] **Step 3: Implement** in `countCrossing`: when not manual and `t - last < cfg.minLapMs`, emit the log line only if `t - last >= 1000` (seconds with one decimal, `toFixed(1)`), then return. Car id is `run.car.id`.
- [ ] **Step 4: Wire the server:** `const tracks = await TrackStore.open(join(DATA, 'tracks.json'))`; in `configure` set `minLapMs: tracks.minLapMs()` **after** spreading `msg.config`; add the four commands (each awaits the store, then broadcasts `tracks` and logs e.g. `track "Indoor A" is now active`; errors go through the existing error path — the commands are async, so catch and send `{type:'error'}` the same way `handle` errors do); send `tracks` in the `connection` handler.
- [ ] **Step 5: Run** `npm test` → all pass. Start a sim server on port 1299 with a temp `MINIRC_DATA`, send `addTrack` over WS, then `configure`, and check `state.config.minLapMs` equals the track value.

### Task 3: Operator UI — gear menu, Brand settings, Track settings

**Files:**
- Modify: `public/operator.html` (header button, menu, track overlay, rename overlay title)
- Modify: `public/operator.js` (menu, track overlay, `tracks` message, active-track pill)

**Interfaces:**
- Consumes: Task 2 commands and the `tracks` message (arrives via `onMessage`).

- [ ] **Step 1:** Replace `#set-open` with a `⚙` button (`aria-label="Settings"`) that toggles a small menu with **Brand settings** (opens the existing `#set-ov`) and **Track settings** (opens new `#trk-ov`). Rename the overlay heading to "Brand settings". Menu closes on outside click and Esc.
- [ ] **Step 2:** Add a header pill `track <name>` (or `track — (3.0 s)` when none) next to `source`.
- [ ] **Step 3:** `#trk-ov` panel, styled with the existing `.ov`/`.panel`: list of tracks (click row = `setActiveTrack`, ● on the active one), each with name, `min lap X.X s`, **Edit** (inline name + seconds inputs, Save/Cancel) and **✕** (uses the existing `confirmTwice`). Below: **Add track** form with name + min lap (seconds, `step="0.1" min="1" max="60"`). Hint text: "Reads faster than the minimum lap are ignored. Set it just under the fastest possible lap on this track. Changes apply from the next heat."
- [ ] **Step 4: Verify in the app:** run a sim server on port 1299 with a temp data dir, open `/operator`, add two tracks, switch active, edit, delete the active one (pill shows the 3.0 s fallback), confirm Brand settings still saves. Then `npm test` → all pass.
