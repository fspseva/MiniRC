// Modular track layout (endoTRAX, Kyosho): derives the real modules from a minimap drawing, and validates layouts.
// Both systems follow the same outline rule; a brand only changes measurements and looks (and later the 3D).
// Pure ES module (no DOM, no imports): used by the builder page in the browser and by the server.
//
// A layout is { brand: 'endotrax'|'kyosho'|'kyosho30', cols, rows, cells: [[c, r]], links: [[c1, r1, c2, r2]], finish }.
// One minimap cell = 2 × 2 tiles. Tile (x, y) lies in cell (⌊x/2⌋, ⌊y/2⌋); y grows downwards.
//
// The outline rule: barriers are the boundary of the drawing on the tile grid.
//   edge with track on one side            → outer barrier
//   edge between two cells that aren't linked → island (two barriers back to back)
//   tile with two adjacent barrier sides of the same kind → large curve on that corner
//   vertex with track in 3 quadrants (inner corner), or outside an L-shaped island → small curve
//   island tip → round end (track all around) or flat end (at the outer barrier)

/**
 * Module systems. tileCm = tile footprint once assembled; barrierCm = barrier thickness. Barriers sit inside the
 * tile they belong to, so a track's size is just tiles × tileCm.
 *   endoTRAX: 2-tile straight = 66 cm outside, 56 cm between barriers; 3 × 4 tiles ≈ 1.0 × 1.3 m.
 *   Kyosho 50 (key 'kyosho'): 50 cm tiles; the 40-tile kit is 8 × 6 tiles = 4.0 × 3.0 m. Barrier thickness estimated.
 *   Kyosho 30 (key 'kyosho30'): 30 cm tiles, same pieces; barrier sizes estimated.
 * finish = the chequered print on the two finish tiles (size of a square, columns, colours, white line or not).
 * teeth = the puzzle joint between two tiles: teeth per side and total depth (from the product photos).
 */
export const BRANDS = {
  endotrax: {
    name: 'endoTRAX', tileCm: 33, barrierCm: 5, barrierHeightCm: 2,
    colors: { tile: '#2c2c2e', seam: '#1b1b1d', straight: '#ECE8E1', curve: '#E5484D', small: '#E5484D' },
    finish: { squareCm: 4, cols: 2, colors: ['#F2F0EC', '#111111'], line: true },
    teeth: { count: 5, depthCm: 2 },   // puzzle teeth per tile side; depth = the 2 cm between island barriers
  },
  kyosho: {
    name: 'Kyosho 50', tileCm: 50, barrierCm: 4, barrierHeightCm: 3,   // thickness and height estimated from photos
    colors: { tile: '#A4A6A9', seam: '#8C8E92', straight: '#353537', curve: '#353537', small: '#D8343A' },
    finish: { squareCm: 10, cols: 2, colors: ['#F4F4F2', '#7E8084'], line: false },
    teeth: { count: 4, depthCm: 2 },
  },
  kyosho30: {
    name: 'Kyosho 30', tileCm: 30, barrierCm: 3, barrierHeightCm: 3,   // 30 cm tiles; barrier sizes estimated
    colors: { tile: '#A4A6A9', seam: '#8C8E92', straight: '#353537', curve: '#353537', small: '#D8343A' },
    finish: { squareCm: 6, cols: 2, colors: ['#F4F4F2', '#7E8084'], line: false },
    teeth: { count: 4, depthCm: 2 },
  },
};
/** endoTRAX values, kept for older imports. */
export const TILE_CM = BRANDS.endotrax.tileCm;
export const BARRIER_CM = BRANDS.endotrax.barrierCm;
/** Minimap size limits (cells per side). */
export const MIN_SIDE = 4;
export const MAX_SIDE = 24;

const QUADS = ['NW', 'NE', 'SW', 'SE'];

function index(layout) {
  const cells = new Set(layout.cells.map(([c, r]) => `${c},${r}`));
  const links = new Set();
  for (const [a, b, c, d] of layout.links) { links.add(`${a},${b}|${c},${d}`); links.add(`${c},${d}|${a},${b}`); }
  const track = (x, y) => cells.has(`${Math.floor(x / 2)},${Math.floor(y / 2)}`);
  const cellOf = (x, y) => `${Math.floor(x / 2)},${Math.floor(y / 2)}`;
  /** Kind of the edge between tiles p and q: null | 'outer' | 'island'. */
  const between = (px, py, qx, qy) => {
    const tp = track(px, py), tq = track(qx, qy);
    if (tp && tq) {
      const a = cellOf(px, py), b = cellOf(qx, qy);
      return a === b || links.has(`${a}|${b}`) ? null : 'island';
    }
    return tp || tq ? 'outer' : null;
  };
  // hEdge(x, y): between tiles (x, y-1) and (x, y). vEdge(x, y): between (x-1, y) and (x, y).
  const hEdge = (x, y) => between(x, y - 1, x, y);
  const vEdge = (x, y) => between(x - 1, y, x, y);
  return { cells, links, track, hEdge, vEdge };
}

function tileBounds(layout) {
  if (!layout.cells.length) return null;
  const xs = layout.cells.map(([c]) => c), ys = layout.cells.map(([, r]) => r);
  return { x0: Math.min(...xs) * 2, y0: Math.min(...ys) * 2, x1: (Math.max(...xs) + 1) * 2, y1: (Math.max(...ys) + 1) * 2 };
}

/** The modules for a layout. See the header for the rule. */
export function deriveModules(layout) {
  const { track, hEdge, vEdge, links } = index(layout);
  const bounds = tileBounds(layout);
  const out = { tiles: [], straights: [], largeCurves: [], smallCurves: [], islandEnds: [], bounds, sizeCm: { w: 0, h: 0 }, closed: false };
  if (!bounds) return out;
  const { x0, y0, x1, y1 } = bounds;
  const tile = (BRANDS[layout.brand] ?? BRANDS.endotrax).tileCm;
  out.sizeCm = { w: (x1 - x0) * tile, h: (y1 - y0) * tile };   // barriers are inside the tiles

  // tiles: straights and large curves. Any tile with barriers on two adjacent sides is a corner of the lane,
  // so it takes a large curve, also when one side is an island and the other the outer wall ('mixed').
  const consumed = new Set();   // "x,y,side" replaced by a curve
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    if (!track(x, y)) continue;
    out.tiles.push({ x, y });
    const sides = { N: hEdge(x, y), S: hEdge(x, y + 1), W: vEdge(x, y), E: vEdge(x + 1, y) };
    const used = new Set();
    for (const corner of ['NW', 'NE', 'SW', 'SE']) {
      const [v, h] = corner.split('');
      if (sides[v] && sides[h] && !used.has(v) && !used.has(h)) {
        const vKind = sides[v], hKind = sides[h];
        out.largeCurves.push({ x, y, corner, kind: vKind === hKind ? vKind : 'mixed', vKind, hKind });
        used.add(v); used.add(h);
        consumed.add(`${x},${y},${v}`); consumed.add(`${x},${y},${h}`);
      }
    }
    for (const side of ['N', 'E', 'S', 'W']) {
      if (sides[side] && !used.has(side)) out.straights.push({ x, y, side, kind: sides[side] });
    }
  }

  // vertices: small curves and island ends
  const OPPV = { N: 'S', S: 'N' }, OPPH = { W: 'E', E: 'W' };
  for (let vy = y0; vy <= y1; vy++) for (let vx = x0; vx <= x1; vx++) {
    const tileAt = { NW: [vx - 1, vy - 1], NE: [vx, vy - 1], SW: [vx - 1, vy], SE: [vx, vy] };
    const q = Object.fromEntries(QUADS.map((k) => [k, track(...tileAt[k])]));
    const count = QUADS.filter((k) => q[k]).length;
    /** Is the barrier on `side` of the tile in quadrant `quad` taken by a large curve? */
    const taken = (quad, side) => consumed.has(`${tileAt[quad]},${side}`);
    /** The two barrier sides bounding quadrant Q at this vertex, seen from its neighbours. */
    const flanksTaken = (Q) => { const [v, h] = Q.split(''); return taken(OPPV[v] + h, v) || taken(v + OPPH[h], h); };
    // the four edges leaving this vertex
    const e = { N: vEdge(vx, vy - 1), S: vEdge(vx, vy), W: hEdge(vx - 1, vy), E: hEdge(vx, vy) };
    const isl = ['N', 'E', 'S', 'W'].filter((k) => e[k] === 'island');
    if (count === 3) {
      const facing = QUADS.find((k) => !q[k]);
      if (!flanksTaken(facing)) out.smallCurves.push({ vx, vy, facing });
    } else if (count === 4 && isl.length === 2) {
      const ns = isl.find((k) => k === 'N' || k === 'S'), we = isl.find((k) => k === 'W' || k === 'E');
      if (ns && we && !flanksTaken(ns + we)) out.smallCurves.push({ vx, vy, facing: ns + we });
    }
    if (count < 4) {
      // an island reaching the outer wall: the lane curves on both sides (mixed curves); a flat end is left only
      // where a side of the island still runs straight into the wall
      const FLANK = { N: [['NW', 'E'], ['NE', 'W']], S: [['SW', 'E'], ['SE', 'W']], E: [['NE', 'S'], ['SE', 'N']], W: [['NW', 'S'], ['SW', 'N']] };
      for (const k of isl) {
        if (FLANK[k].some(([quad, side]) => q[quad] && !taken(quad, side))) out.islandEnds.push({ vx, vy, toward: k, shape: 'flat' });
      }
    } else if (isl.length === 1) out.islandEnds.push({ vx, vy, toward: isl[0], shape: 'round' });
  }

  out.closed = cellsConnected(layout, links) && barrierComponents(bounds, hEdge, vEdge) >= 2;
  return out;
}

function cellsConnected(layout, links) {
  if (!layout.cells.length) return false;
  const key = ([c, r]) => `${c},${r}`;
  const seen = new Set([key(layout.cells[0])]);
  const todo = [layout.cells[0]];
  while (todo.length) {
    const [c, r] = todo.pop();
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = [c + dc, r + dr];
      if (!seen.has(key(n)) && links.has(`${c},${r}|${key(n)}`)) { seen.add(key(n)); todo.push(n); }
    }
  }
  return seen.size === layout.cells.length;
}

/** Number of separate barrier pieces (outer walls and islands joined where they share a vertex). */
function barrierComponents({ x0, y0, x1, y1 }, hEdge, vEdge) {
  const parent = new Map();
  const find = (k) => { while (parent.get(k) !== k) { parent.set(k, parent.get(parent.get(k))); k = parent.get(k); } return k; };
  const add = (k) => { if (!parent.has(k)) parent.set(k, k); };
  const join = (a, b) => { add(a); add(b); parent.set(find(a), find(b)); };
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (x < x1 && hEdge(x, y)) join(`${x},${y}`, `${x + 1},${y}`);
    if (y < y1 && vEdge(x, y)) join(`${x},${y}`, `${x},${y + 1}`);
  }
  return new Set([...parent.keys()].map(find)).size;
}

/**
 * Every place the finish line module can go. The finish line is a pair of straight tiles printed with the
 * chequered pattern, side by side across the lane. axis 'x' (travel along x) = tiles (x, y) and (x, y+1);
 * axis 'y' = tiles (x, y) and (x+1, y). Valid only across a straight exactly 2 tiles wide.
 */
export function finishSpots(layout) {
  const { track, hEdge, vEdge } = index(layout);
  const b = tileBounds(layout);
  const spots = [];
  if (!b) return spots;
  for (let y = b.y0; y < b.y1; y++) for (let x = b.x0; x < b.x1; x++) {
    if (spotOk(track, hEdge, vEdge, x, y, 'x')) spots.push({ x, y, axis: 'x' });
    if (spotOk(track, hEdge, vEdge, x, y, 'y')) spots.push({ x, y, axis: 'y' });
  }
  return spots;
}

function spotOk(track, hEdge, vEdge, x, y, axis) {
  if (axis === 'x') {
    if (!track(x, y) || !track(x, y + 1)) return false;
    if (!hEdge(x, y) || hEdge(x, y + 1) || !hEdge(x, y + 2)) return false;            // barrier · open · barrier
    return [vEdge(x, y), vEdge(x + 1, y), vEdge(x, y + 1), vEdge(x + 1, y + 1)].every((k) => !k); // straight, no curve
  }
  if (!track(x, y) || !track(x + 1, y)) return false;
  if (!vEdge(x, y) || vEdge(x + 1, y) || !vEdge(x + 2, y)) return false;
  return [hEdge(x, y), hEdge(x, y + 1), hEdge(x + 1, y), hEdge(x + 1, y + 1)].every((k) => !k);
}

export function isValidFinish(layout, finish) {
  if (!finish || typeof finish !== 'object') return false;
  const { x, y, axis, dir } = finish;
  if (!Number.isInteger(x) || !Number.isInteger(y) || (axis !== 'x' && axis !== 'y') || (dir !== 1 && dir !== -1)) return false;
  const { track, hEdge, vEdge } = index(layout);
  return spotOk(track, hEdge, vEdge, x, y, axis);
}

/** Cleans and checks a layout coming from a client or a file. Throws a readable Error if it's not valid. */
export function validateLayout(input) {
  if (!input || typeof input !== 'object') throw new Error('Layout missing.');
  if (!Object.hasOwn(BRANDS, input.brand)) throw new Error('Unknown module system.');
  const side = (v, name) => {
    if (!Number.isInteger(v) || v < MIN_SIDE || v > MAX_SIDE) throw new Error(`Track ${name} must be ${MIN_SIDE}–${MAX_SIDE} cells.`);
    return v;
  };
  const cols = side(input.cols, 'width'), rows = side(input.rows, 'height');
  if (!Array.isArray(input.cells) || !Array.isArray(input.links)) throw new Error('Layout cells and links missing.');
  const int = (v) => Number.isInteger(v);
  const cellSet = new Map();
  for (const c of input.cells) {
    if (!Array.isArray(c) || c.length !== 2 || !c.every(int)) throw new Error('Bad cell in layout.');
    const [x, y] = c;
    if (x < 0 || y < 0 || x >= cols || y >= rows) throw new Error('A drawn cell is outside the grid.');
    cellSet.set(`${x},${y}`, [x, y]);
  }
  const cells = [...cellSet.values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const linkSet = new Map();
  for (const l of input.links) {
    if (!Array.isArray(l) || l.length !== 4 || !l.every(int)) throw new Error('Bad link in layout.');
    let [a, b, c, d] = l;
    if (Math.abs(a - c) + Math.abs(b - d) !== 1) throw new Error('A link joins cells that are not neighbours.');
    if (!cellSet.has(`${a},${b}`) || !cellSet.has(`${c},${d}`)) throw new Error('A link touches a cell that is not drawn.');
    if (c < a || (c === a && d < b)) [a, b, c, d] = [c, d, a, b];
    linkSet.set(`${a},${b},${c},${d}`, [a, b, c, d]);
  }
  const links = [...linkSet.values()].sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2] || p[3] - q[3]);
  const layout = { brand: input.brand, cols, rows, cells, links, finish: null };
  if (input.finish != null) {
    if (!isValidFinish(layout, input.finish)) throw new Error('Invalid finish line: it must sit across a straight.');
    const { x, y, axis, dir } = input.finish;
    layout.finish = { x, y, axis, dir };
  }
  return layout;
}
