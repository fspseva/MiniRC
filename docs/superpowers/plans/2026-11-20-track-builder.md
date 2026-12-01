# Track builder (endoTRAX) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A builder page where the user draws a track on a minimap of 2 × 2-tile cells and sees the real endoTRAX modules derived live on a big map, places a finish line, and saves the layout on the track.

**Architecture:** One pure, DOM-free ES module (`public/layout/endotrax.js`) derives modules from `{cells, links, finish}` using the outline rule and validates layouts; the browser page and the server both import it. `TrackStore` stores `layout` per track; the server adds `saveLayout`. The builder page is plain JS + SVG.

**Tech Stack:** Node 24 (TS stripped natively), `node:test`, `ws`, vanilla JS ES modules, SVG.

**Spec:** `docs/superpowers/specs/2026-11-20-track-builder-design.md`

## Global Constraints

- Measurements: tile pitch **28 cm**, teeth **2 cm**, barrier **5 cm** thick, island **12 cm** (5+2+5). `sizeCm` per axis = tiles × 28 + 14.
- One minimap cell = **2 × 2 tiles**; tile (tx, ty) is in cell (⌊tx/2⌋, ⌊ty/2⌋).
- Colours: tiles dark grey, straight barriers white, curves and island ends red.
- Minimap default 12 × 8 cells, resizable 4–24 per side; shrinking that would cut cells is refused.
- Modules are never stored; only `{ brand: 'endotrax', cols, rows, cells, links, finish }`.
- `finish: null | { x, y, axis: 'x'|'y', dir: 1|-1 }` exactly as the spec defines it.
- UI copy in English. No new dependencies.
- The project is not a git repository: no commit steps.

## Review Focus

- A layout saved, then the server restarted: `TrackStore.open` must keep `layout` (today's loader rebuilds tracks as `{id,name,minLapMs}` and would drop it). Test in Task 2.
- Editing a track's name/min lap must not drop its layout. Test in Task 2.
- A hand-edited or stale `layout` in `tracks.json` (cell out of grid, link between non-neighbours, bad finish) must not crash startup: the track loads without the layout and a warning is logged. Test in Task 2.
- A drawing change that invalidates the finish seam removes the finish (and shows a notice) instead of saving an invalid finish. Server rejects an invalid finish. Tests in Tasks 1 and 2; UI in Task 4.
- Leaving the builder with unsaved changes asks for confirmation; a failed save keeps the drawing. Manual check in Task 3.

---

### Task 1: Derivation and validation module

**Files:**
- Create: `public/layout/endotrax.js`
- Test: `test/endotrax.test.ts`

**Interfaces:**
- Produces (all named exports):
  - `TILE_CM = 28`, `TEETH_CM = 2`, `BARRIER_CM = 5`, `MIN_SIDE = 4`, `MAX_SIDE = 24`
  - `deriveModules(layout) → Derived` where
    ```
    Derived = {
      tiles: [{ x, y }],                                        // track tiles
      straights: [{ x, y, side: 'N'|'E'|'S'|'W', kind: 'outer'|'island' }], // barrier on that side of that tile
      largeCurves: [{ x, y, corner: 'NE'|'SE'|'SW'|'NW', kind: 'outer'|'island' }],
      smallCurves: [{ vx, vy, facing: 'NE'|'SE'|'SW'|'NW' }],  // at a tile-grid vertex, facing the non-track/island quadrant
      islandEnds: [{ vx, vy, toward: 'N'|'E'|'S'|'W', shape: 'round'|'flat' }], // toward = direction the island runs from this tip
      bounds: { x0, y0, x1, y1 } | null,                         // tiles, x1/y1 exclusive
      sizeCm: { w, h },                                          // 0×0 when empty
      closed: boolean,
    }
    ```
  - `finishSeams(layout) → [{ x, y, axis }]` — every valid finish seam.
  - `isValidFinish(layout, finish) → boolean`
  - `validateLayout(input) → layout` — returns a cleaned copy (deduped cells/links, links normalised so `[c1,r1]` < `[c2,r2]` lexicographically) or throws `Error` with a user-readable message.

**Algorithm (the outline rule — spec "Deriving the modules"):**
- Edge between two tiles: both track → nothing if same cell or linked cells, else `island`; one track → `outer`; none → nothing.
- Track tile with two adjacent sides of the **same** kind → one large curve on that corner (those two sides produce no straights). Other barrier sides → straights (an island edge yields a straight on each of its two tiles).
- Vertex with track in exactly 3 quadrants (outer concave corner) → small curve, `facing` = the empty quadrant. Vertex with track in 4 quadrants and exactly two perpendicular island edges (an L) → small curve on the outside of the L, `facing` = the quadrant between the two island edges (that quadrant's tile gets the large curve on the inside of the L).
- Vertex with exactly one island edge → island end; `shape: 'flat'` if any outer edge meets the vertex or any of its 4 quadrants is non-track, else `'round'`.
- `closed` = drawn cells form one component through links **and** the barrier edges (outer+island, joined at shared vertices) form ≥ 2 components.

- [ ] **Step 1: Write the failing tests** in `test/endotrax.test.ts` (build layouts with a helper `L(cells, links, finish = null)`, cols 12 rows 8):
  - `single cell`: 4 tiles, 4 large curves (one per tile, kind outer), 0 straights, `sizeCm` `{w:70,h:70}`, `closed false`.
  - `lawn loop (3×2 U closed)`: cells (0,0)…(2,1), links (0,0)-(1,0), (1,0)-(2,0), (2,0)-(2,1), (2,1)-(1,1), (1,1)-(0,1), (0,1)-(0,0). Expect: 24 tiles; 4 outer large curves at the four outer corners; island straights: 4 (2 tiles × 2 sides along the 2-tile seam between cells (1,0)/(1,1)); 2 island ends both `round`; `sizeCm {w:182,h:126}`; `closed true`.
  - `open U hairpin`: same without link (0,1)-(0,0) → island runs from the left wall: island ends = 1 `flat` at the wall + 1 `round`; `closed false`.
  - `ring around an empty cell`: 3×3 cells minus centre, linked in a ring → no island; 4 small curves (inner concave corners) facing the hole; `closed true`.
  - `open area`: 2×2 cells all linked → 4 outer large curves, no islands, no small curves, `closed false`.
  - `diagonal touch`: cells (0,0),(1,1) unlinked → 8 large curves, `closed false`.
  - `finish seams`: in the lawn loop, `finishSeams` deep-equals (any order) `[{x:3,y:0,axis:'x'}, {x:3,y:2,axis:'x'}]` — the middle seam of the top and bottom straights. Seams touching the turn cells (columns 0–1 and 4–5) are not straights because the lane there is open towards the turn.
  - `validateLayout`: rejects cell outside grid, link between non-adjacent cells, link to an undrawn cell, cols 3 / 25, unknown brand, invalid finish (`/finish/i` in message); accepts and dedupes duplicates.
- [ ] **Step 2: Run** `node --test test/endotrax.test.ts` → FAIL (module not found).
- [ ] **Step 3: Implement `public/layout/endotrax.js`** per the Interfaces block and algorithm; plain JS with JSDoc, no DOM, no imports.
- [ ] **Step 4: Run** `node --test test/endotrax.test.ts` → all pass; `npm test` → all pass.

### Task 2: Store and server

**Files:**
- Modify: `src/tracks.ts` (loader keeps/validates `layout`; `setLayout`)
- Modify: `src/server.ts` (`saveLayout` command; `/builder` route)
- Test: `test/tracks.test.ts`

**Interfaces:**
- Consumes: `validateLayout` from Task 1 (import `'../public/layout/endotrax.js'`).
- Produces: `Track.layout?: object`; `TrackStore.setLayout(id: string, layout: unknown): Promise<Track>` (validates, then saves through `mutate`); WS command `saveLayout { trackId, layout }` → logs `track "<name>" layout saved`, broadcasts `tracks`; route `GET /builder` → `/builder.html`.

- [ ] **Step 1: Write the failing tests** in `test/tracks.test.ts`:
  - `setLayout stores a layout and it survives reopening` (deepEqual after `open`).
  - `edit keeps the layout`.
  - `setLayout rejects an invalid layout and changes nothing` (rejects, `state()` unchanged).
  - `an invalid stored layout is dropped with a warning` (write file with a layout whose cell is outside the grid → track kept, no `layout`, `warnings` mentions the track name).
- [ ] **Step 2: Run** `node --test test/tracks.test.ts` → the four new tests fail.
- [ ] **Step 3: Implement** in `src/tracks.ts`; then the server command and route.
- [ ] **Step 4: Run** `npm test` → all pass. On a test server (port 1299, temp `MINIRC_DATA`): `addTrack`, `saveLayout` with the lawn loop → `tracks` broadcast includes the layout; an invalid layout returns an `error` message; `curl /builder` → 200.

### Task 3: Builder page — minimap, big map, status, save

**Files:**
- Create: `public/builder.html`, `public/builder.js`

**Interfaces:**
- Consumes: `deriveModules`, `validateLayout`, constants from Task 1; `connect` from `/client.js`; `tracks` message and `saveLayout` from Task 2.

- [ ] **Step 1:** Page shell using `/base.css` and the Operator's visual language: header (track name, size, closed/open, Save, Undo, Redo, Eraser, Clear, cols/rows − / +), big map SVG (top, fills width), modules strip (Task 4), minimap SVG (below or beside, as the user's sketch: grid on top, strip below — minimap sits next to the strip).
- [ ] **Step 2:** Minimap drawing per spec: pointer drag adds cells and links orthogonal steps (diagonal pointer moves are split into an orthogonal step); click on a cell boundary between two drawn cells toggles the link; Eraser mode / Alt-drag erases; undo/redo stacks (snapshot per completed gesture); Clear with two clicks; resize refuses cutting cells.
- [ ] **Step 3:** Big map: render `deriveModules` to scale (1 cm = k px, fit to width): tiles as dark grey squares with faint seams; straights as white 5 cm bars inside the tile beside the seam (not over the 2 cm teeth); large curves as red quarter-ring arcs; small curves as small red quarter arcs; island round ends as red half-discs, flat ends plain.
- [ ] **Step 4:** Save via `saveLayout`; Save disabled when clean; `beforeunload` guard when dirty; error from server shown and drawing kept.
- [ ] **Step 5: Verify in the browser** on the test server (port 1299): draw the lawn loop and the open U; the big map shows the modules described in Task 1's tests; status shows `1.82 m × 1.26 m · circuit closed`; save, reload the page, layout is back; unsaved-change guard fires.

### Task 4: Finish line and the pencil entry point

**Files:**
- Modify: `public/builder.js`, `public/builder.html`
- Modify: `public/operator.js` (pencil button in each track row)

**Interfaces:**
- Consumes: `finishSeams`, `isValidFinish` from Task 1.

- [ ] **Step 1:** Modules strip holds a finish-line piece. Dragging it highlights every seam from `finishSeams`; dropping near one snaps to the nearest (within half a tile), otherwise it returns to the strip. Placed line drawn as a checkered band across the lane with an arrow for `dir`.
- [ ] **Step 2:** Click the placed line → flip `dir`. Drag it → move; drop off the map → remove.
- [ ] **Step 3:** After any drawing change, if `!isValidFinish(layout, finish)` → `finish = null` and show the notice "Finish line removed: its spot is no longer a straight."
- [ ] **Step 4:** In `public/operator.js` Track settings rows, add a `✎` button (`data-build`, title "Build this track's layout") before Edit that calls `window.open('/builder?track=' + id)`.
- [ ] **Step 5: Verify in the browser** on port 1299: pencil opens the builder for that track; finish snaps only to straights, flips on click, is removed when its straight is erased (notice shown); saved finish survives reload. `npm test` → all pass.
