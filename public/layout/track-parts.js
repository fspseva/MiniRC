// Parts list of a layout. Each piece of the kit is a tile that comes with its barrier already on it, in four kinds:
// straight (a straight barrier on one side), straight with checker (the finish line), outside turn (the round tile
// with the large curve) and inside turn (a small curve on one corner). Pure ES module (no DOM): used by the
// assembly page and by the tests.
import { deriveModules } from './track-layout.js';

/** The kit's pieces, in the order of the parts list. */
export const PART_TYPES = [
  { type: 'straight', name: 'Straight' },
  { type: 'finish', name: 'Straight with checker' },
  { type: 'outside', name: 'Outside turn' },
  { type: 'inside', name: 'Inside turn' },
];

/**
 * → { tiles: [{ x, y, type, odd }], counts: { type: n }, odd: n }. A tile is `odd` when it doesn't match one of the
 * four pieces exactly (for example barriers on two sides): it still gets the closest kind.
 */
export function partsList(layout, d = deriveModules(layout)) {
  const key = (x, y) => `${x},${y}`;
  const outside = new Set(d.largeCurves.map((c) => key(c.x, c.y)));
  const straights = new Map(), smalls = new Map();
  for (const s of d.straights) straights.set(key(s.x, s.y), (straights.get(key(s.x, s.y)) ?? 0) + 1);
  // a small curve sits in the tile diagonally opposite the empty corner it faces
  const OPP = { NW: [0, 0], NE: [-1, 0], SW: [0, -1], SE: [-1, -1] };
  for (const s of d.smallCurves) { const [dx, dy] = OPP[s.facing]; const k = key(s.vx + dx, s.vy + dy); smalls.set(k, (smalls.get(k) ?? 0) + 1); }
  // a rounded island tip is two small curves, one in each tile past the tip
  const TIP = { E: [[-1, -1], [-1, 0]], W: [[0, -1], [0, 0]], S: [[-1, -1], [0, -1]], N: [[-1, 0], [0, 0]] };
  for (const e of d.islandEnds) {
    if (e.shape !== 'round') continue;
    for (const [dx, dy] of TIP[e.toward]) { const k = key(e.vx + dx, e.vy + dy); smalls.set(k, (smalls.get(k) ?? 0) + 1); }
  }
  const f = layout.finish;
  const finish = new Set(f ? (f.axis === 'x' ? [key(f.x, f.y), key(f.x, f.y + 1)] : [key(f.x, f.y), key(f.x + 1, f.y)]) : []);

  const tiles = d.tiles.map(({ x, y }) => {
    const k = key(x, y), st = straights.get(k) ?? 0, sm = smalls.get(k) ?? 0;
    if (outside.has(k)) return { x, y, type: 'outside', odd: st + sm > 0 };
    if (finish.has(k)) return { x, y, type: 'finish', odd: st !== 1 || sm > 0 };
    if (sm) return { x, y, type: 'inside', odd: sm > 1 || st > 0 };
    return { x, y, type: 'straight', odd: st !== 1 };
  });
  const counts = Object.fromEntries(PART_TYPES.map((t) => [t.type, tiles.filter((p) => p.type === t.type).length]));
  return { tiles, counts, odd: tiles.filter((t) => t.odd).length };
}
