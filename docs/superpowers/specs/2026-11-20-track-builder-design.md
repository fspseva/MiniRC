# Track builder (endoTRAX) — design

Date: 2026-11-20 · Size: project

## Why
Clubs build their tracks from modular foam tiles. Each track registered in Track settings should have a
drawing of its real layout: a faithful plan of which modules go where. Later this drawing will be shown in
several places in the app, possibly in 3D. This project only builds the editor and stores the layout. The
data has to be complete and brand-aware so those later views read the same data and nothing has to be
redrawn.

## Goals
- Open the builder from a **pencil ✎ button** on each track row in Track settings. The layout belongs to
  that track (a track = name + minimum lap + layout).
- **Minimap:** a coarse squared grid where the user draws the track by dragging from cell to cell.
- **Big map:** derives and shows the real endoTRAX modules from that drawing, live. Whatever is drawn is
  buildable with real modules.
- **Fine tuning on the big map** (user's choice: fine tuning only, no tile-by-tile building): place the
  **finish line** from a modules strip below the map. It snaps only to valid spots, and clicking it again
  cycles only through its valid options.
- Show the real size of the built track and whether the circuit is closed.

## Non-goals (this project)
- 3D, or showing the layout anywhere else (Operator, big screen, result card).
- Other brands (Kyosho comes later; the brand-specific part lives in one module).
- Placing tiles one by one on the big map.
- Parts list / shopping list, pan and zoom, pit lane, multiple finish lines.
- Reproducing the endoTRAX kits tile for tile (some use 1-tile offsets that the 2 × 2 cell can't express;
  user accepted the 2 × 2 cell).

## Anti-goals
- A layout that can't be built with real endoTRAX modules.
- Losing a drawn layout (unsaved changes left without warning, or a save that silently fails).
- Two sources of truth: the modules are always derived from the drawing, never stored and edited separately.

## The endoTRAX system (facts used by the design)
From the brand's sheet, four kit drawings and two photos supplied by the user:
- **Tile:** EVA foam, **~33 × 33 cm** footprint once assembled (user-supplied figures; 6 tiles ≈ 2 m), with
  puzzle teeth. Supersedes the earlier 28 cm estimate, which assumed barriers outside the tiles.
- **Barriers never sit on the teeth, and a barrier sits inside the module it belongs to** (user correction): it
  stands on its own tile, beside the edge. Finishing pieces close a barrier corner rounded towards the track.
- **Barrier:** **5 cm** thick, 2 cm high. Straight barriers are **white**; curved ones are **red**.
- **Lane width on straights:** 2 tiles = 66 cm outside, minus two 5 cm barriers = **56 cm** between barriers.
  Kits: 3 × 4 tiles → 99 × 132 cm ≈ 1.0 × 1.3 m; 2 × 6 → 66 × 198 cm ≈ 0.7 × 2.0 m.
- **Pieces:** straight barrier on one tile edge (rotated to the side needed); **large curve** (outer corner of
  a turn, one tile); **small curve** (finishing piece, at inner corners; two of them make the round end of an
  island).
- **Island** (separates two lanes running side by side): **two straight barriers back to back** with the 2 cm
  teeth gap between them = **12 cm** wide. Where it ends in open track it is closed by a **red half-circle**
  (two small curves). Where it reaches the outer barrier it **doesn't touch it**: it ends flat, 2 cm away
  (the teeth gap). Cars can't pass that gap.
- **Open areas** are allowed (the lawn photo): tiles in the middle of a wide area have no barrier.

## Approaches
- **A — lookup table per minimap cell:** each cell's connected sides map to a 2 × 2 block of tiles.
  Predictable, but every shape (hairpin, parallel lanes, wide areas) needs a table entry. Rejected.
- **B — outline (chosen by the user):** compute the boundary of the drawing on the tile grid; barriers are
  that boundary. Straight boundary → straight barrier; outer corner → large curve; inner corner → small curve;
  boundary between two lanes → island. This is the pattern in every endoTRAX picture, works for any shape,
  and a new brand only changes which piece goes on which kind of corner.

## Design

### Data (stored per track)
`tracks.json` gains an optional `layout` on each track:
```
layout: {
  brand: 'endotrax',
  cols, rows,                     // minimap size in cells
  cells: [[c, r], ...],           // drawn cells
  links: [[c1, r1, c2, r2], ...], // connections between orthogonally adjacent drawn cells
  finish: null | { x, y, axis, dir }
}
```
- **One minimap cell = 2 × 2 tiles = 66 × 66 cm** (one lane width). Tile (tx, ty) belongs to cell
  (floor(tx/2), floor(ty/2)).
- **finish:** the finish line is a **module**: two straight tiles printed with the chequered pattern, side by
  side across the lane (user correction: it is not on a seam). `axis` is the direction of travel, `'x'` or
  `'y'`. `axis: 'x'` = tiles (x, y) and (x, y+1); `axis: 'y'` = tiles (x, y) and (x+1, y). `dir` is `1`
  (travel towards increasing x/y) or `-1`.
- Only `cells`, `links` and `finish` are stored. **Modules are always derived** by one pure function, so the
  builder, a future big-screen view and a future 3D view all read the same thing.
- Default minimap size 12 × 8 cells (≈ 7.9 × 5.3 m), adjustable from 4 to 24 per side. Shrinking is refused
  if it would cut drawn cells.

### Deriving the modules (the outline rule)
A pure function `deriveModules(layout) → { tiles, barriers, curves, caps, islands, sizeCm, closed }`,
shared by the browser and the server (plain ES module under `public/`, imported by Node too).
1. Each drawn cell expands to its 2 × 2 tiles. All of them are track tiles.
2. A **boundary** sits on every tile edge where one side is empty (**outer barrier**), or where the two sides
   are in different cells that are **not linked** (**island**). Edges inside a cell, or between linked cells,
   have nothing.
3. Classify from the track's point of view, at every tile:
   - A track tile with barriers on **two adjacent edges** → that tile is a **large curve** tile, the curve
     replacing those two straight edges. This holds for outer corners, for a tile wedged in the inside corner
     of an L-shaped island, and (user correction) where an island meets the outer wall: the lane curves there
     on both sides of the island (`mixed` curve: one side island, one side wall).
   - A vertex where an outer barrier turns with track on **three** quadrants → **small curve** at that vertex.
     The same for the outside corner of an L-shaped island.
   - Two cells touching only at a corner → each gets its own large curve there.
   - Remaining boundary edges → **straight** barriers on the tile beside them (an island = one straight on
     each side).
4. **Island ends:** where an island stops with track all around its tip → **round end** (two small curves).
   Where an island meets the outer wall, the mixed curves on both sides take over (no island end). A flat end,
   2 cm short of the wall, is left only where a side of the island still runs straight into the wall.
   Small curves are skipped where a large curve already took the barrier they would join.
5. `sizeCm` = tiles across × 33 cm on each axis (barriers are inside the tiles).
6. `closed` = the drawn track surrounds at least one island or empty area (cars have something to go
   around), and all drawn cells are connected through links.

### Minimap (drawing)
- **Drag** from cell to cell (orthogonal moves only): each cell visited is added, and each step links the two
  cells. Neighbouring cells that were never stepped between stay unlinked, so drawing a "U" automatically
  puts an island between its arms. Scribbling over an area links it into an open area.
- **Click the line between two drawn neighbours** to toggle the link (add or remove an island there).
- **Eraser** mode (toggle button, or hold Alt/Option while dragging) removes cells and their links.
- **Undo / redo** (Cmd/Ctrl+Z, Shift+Cmd/Ctrl+Z), and **Clear** with two-click confirmation.
- No shape is refused while drawing: everything the minimap can express is buildable under the outline rule.

### Big map (preview + fine tuning)
- SVG, scaled to fit, drawn to scale with the measurements above: dark grey tiles with faint seams, white
  straight barriers, red curves and island ends.
- **Modules strip** below the map. In this project it holds the **finish line** only; the mechanism is
  generic so other fine-tuning pieces can be added later.
- **Finish line rules:** the module covers the whole lane on a column (or row) of 2 straight tiles: barrier ·
  open · barrier across, and no barrier along the direction of travel. This is where the EasyLAP loop goes. A
  drop anywhere else does nothing (it returns to the strip). Valid spots highlight while dragging.
- **Clicking the placed finish line** flips the direction of travel (an arrow shows it). Dragging moves it;
  dragging it off the map removes it.
- If the drawing changes so the finish line's seam stops being valid, the finish line is removed and a
  notice says so.
- Status line: size (`1.3 m × 1.0 m`), `circuit closed` / `circuit open`, finish line placed or not.

### Saving
- **Save** sends `saveLayout { trackId, layout }` over the WebSocket. The server validates with the same
  shared function (cells inside the grid, links only between drawn orthogonal neighbours, finish line valid,
  size limits), stores it through `TrackStore` (serialised writes, as today) and broadcasts `tracks`.
- Leaving the page with unsaved changes asks for confirmation; a failed save shows the error and keeps the
  drawing.
- An open circuit or a missing finish line can still be saved (work in progress); the status line says so.

### Where it lives
- New page `/builder?track=<id>` (`public/builder.html`, `public/builder.js`). The pencil button opens it with
  `window.open`; the desktop app already opens server pages in an app window (`electron/main.cjs` `wireLinks`).
- Shared derivation: `public/layout/endotrax.js` (pure, no DOM), imported by `builder.js` and by the server
  for validation.
- UI copy in English, like the rest of the app.

## Calls made by Claude (for the user to check)
- Drawing never refuses a shape; branches, crossings and open areas are all allowed.
- "Circuit closed" = the track surrounds something and is all one piece.
- The finish line module can sit on any pair of straight tiles across the lane, not only at cell boundaries.
- Default minimap 12 × 8 cells, resizable 4–24.
- Invalidated finish line is removed with a notice rather than moved.

## Left to the builder
- Exact SVG drawing details (puzzle-teeth hints, seam opacity, curve geometry within the tile), as long as
  colours and measurements follow the system above.
- Hit-testing and drag mechanics; how valid finish seams are highlighted.
- How undo history is stored (in memory per page visit is enough).
- Tests: the derivation function is the core and gets thorough unit tests: a plain loop around one island
  cell, a "U" (island between its arms, round end at the open tip, flat end at the wall), an L-shaped island,
  an open area, two cells touching at a corner, sizes (2 × 2 tiles → 70 cm), `closed`; plus `saveLayout`
  validation and finish-line validity tests.

## Changes after first use (2026-11-20, user requests)
- The drawing grid is always square; a **Scale − / +** control (4–24 squares per side) replaces Width/Height.
  Older 12 × 8 layouts open as 12 × 12.
- The **finish line is always present**: it appears on the straight nearest the first square drawn, and moves to
  the nearest straight if an edit invalidates its spot. Drag to move, click to flip; it can't be dragged off.
  The modules strip (which only held the finish line) was removed.
- The help text under the minimap was removed.
- The big map's title is "Track", with a **module system selector** (endoTRAX; Kyosho listed as coming soon).
  The system sets the measurements, the pieces drawn and, later, the 3D view.
- The big map always fits the drawing.
- **Joining lines:** the ends of a stroke (including a single click) link to neighbouring open line ends (squares
  with 0–1 links). Filling the square between two lines joins them; ending a stroke next to its start closes the
  circuit. Squares in the middle of a line (2 links) are untouched, so side-by-side lanes keep their island.
- **Kyosho** added as a second module system (same outline rule): 50 cm tiles, ~4 cm black barriers (estimate),
  black corners, red Small Corners, light grey tiles. Verified against the Kyosho 40-tile kit (4.0 × 3.0 m):
  40 tiles, 6 Corner, 6 Small Corner, 28 straights. Switching the system keeps the drawing and recalculates size.
- Curve tiles are drawn as quarter discs in both systems (the floor shows inside an island's curve, as in the
  Kyosho photo); each system has a floor colour so that gap stays visible.
- The layout module is now `public/layout/track-layout.js` (was `endotrax.js`), with a `BRANDS` table.
- Kyosho system renamed **Kyosho 30**; tile grey darkened to match the reference; the big map keeps the dark
  background for every system (the per-system floor colour was dropped).
- The finish module's print is per system: endoTRAX = narrow black/white band + white line; Kyosho 30 = "2 hole
  Checker" tiles, two columns of 10 cm grey/white squares, no line.
- **Track settings list:** no checkbox; clicking a row makes the track active (highlighted, "active" tag,
  keyboard: Enter/Space). Each row starts with the track's **isometric icon** (transparent background); a track
  without a drawing keeps an empty slot so the columns line up.
- **3D view:** isometric SVG drawn from the same derived modules (`public/layout/track-3d.js`): tiles as thin
  slabs, barriers extruded to their height (endoTRAX 2 cm; Kyosho 30 ~3 cm, estimated), finish print on the tiles.
  The editor's Track panel has **2D | 3D** and a **⟳** quarter-turn; the finish line is edited in 2D. A free-orbit
  3D view (WebGL) is left for later.
- 2D drawing code lives in `public/layout/track-svg.js`, shared by the builder and the 3D/icon renderer.
