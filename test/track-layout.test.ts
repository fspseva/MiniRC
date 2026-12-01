import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deriveModules, finishSpots, isValidFinish, validateLayout } from '../public/layout/track-layout.js';

type Cell = [number, number];
const L = (cells: Cell[], links: [number, number, number, number][], finish: any = null) =>
  ({ brand: 'endotrax', cols: 12, rows: 8, cells, links, finish });

/** Links along a path of cells. */
const path = (cells: Cell[]) => cells.slice(1).map((c, i) => [...cells[i], ...c] as [number, number, number, number]);

const LAWN_CELLS: Cell[] = [[0, 0], [1, 0], [2, 0], [2, 1], [1, 1], [0, 1]];
const lawnLoop = () => L(LAWN_CELLS, path([...LAWN_CELLS, [0, 0]]));
const openU = () => L(LAWN_CELLS, path(LAWN_CELLS));

test('single cell: four large curves, 66 cm square, not closed', () => {
  const d = deriveModules(L([[0, 0]], []));
  assert.equal(d.tiles.length, 4);
  assert.equal(d.largeCurves.length, 4);
  assert.ok(d.largeCurves.every((c: any) => c.kind === 'outer'));
  assert.equal(d.straights.length, 0);
  assert.deepEqual(d.sizeCm, { w: 66, h: 66 });
  assert.equal(d.closed, false);
});

test('lawn loop: island with two round ends, closed, 1.98 × 1.32 m', () => {
  const d = deriveModules(lawnLoop());
  assert.equal(d.tiles.length, 24);
  assert.equal(d.largeCurves.length, 4);
  assert.deepEqual(d.largeCurves.map((c: any) => c.corner).sort(), ['NE', 'NW', 'SE', 'SW']);
  assert.equal(d.straights.filter((s: any) => s.kind === 'island').length, 4);
  assert.equal(d.islandEnds.length, 2);
  assert.ok(d.islandEnds.every((e: any) => e.shape === 'round'));
  assert.deepEqual(d.sizeCm, { w: 198, h: 132 });
  assert.equal(d.closed, true);
});

test('open U hairpin: where the island meets the wall the lane curves (no island end there)', () => {
  const d = deriveModules(openU());
  assert.deepEqual(d.islandEnds.map((e: any) => `${e.vx},${e.vy},${e.shape}`), ['4,2,round']);
  const mixed = d.largeCurves.filter((c: any) => c.kind === 'mixed').map((c: any) => `${c.x},${c.y},${c.corner}`).sort();
  assert.deepEqual(mixed, ['0,1,SW', '0,2,NW']);
  assert.equal(d.closed, false);
});

test('island from a bump down to the wall: curves at its foot, round cap on top', () => {
  // lane along row 2, a 2×2 bump above columns 2–3, island between the bump's columns down to the lane's wall
  const p: Cell[] = [[0, 2], [1, 2], [2, 2], [2, 1], [2, 0], [3, 0], [3, 1], [3, 2], [4, 2], [5, 2]];
  const d = deriveModules(L(p, path(p)));
  assert.deepEqual(d.islandEnds.map((e: any) => `${e.vx},${e.vy},${e.shape}`), ['6,2,round']);
  const foot = d.largeCurves.filter((c: any) => c.y === 5 && (c.x === 5 || c.x === 6));
  assert.deepEqual(foot.map((c: any) => `${c.x},${c.corner},${c.kind},${c.vKind},${c.hKind}`).sort(), ['5,SE,mixed,outer,island', '6,SW,mixed,outer,island']);
  // the bump's base still has its two inner corners
  assert.deepEqual(d.smallCurves.map((s: any) => `${s.vx},${s.vy},${s.facing}`).sort(), ['4,4,NW', '8,4,NE']);
});

test('ring around an empty cell: inner small curves, closed', () => {
  const ring: Cell[] = [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [0, 1]];
  const d = deriveModules(L(ring, path([...ring, [0, 0]])));
  assert.equal(d.islandEnds.length, 0);
  assert.equal(d.smallCurves.length, 4);
  assert.deepEqual(
    d.smallCurves.map((s: any) => `${s.vx},${s.vy},${s.facing}`).sort(),
    ['2,2,SE', '2,4,NE', '4,2,SW', '4,4,NW'],
  );
  assert.equal(d.largeCurves.length, 4);
  assert.equal(d.closed, true);
});

test('open area: 2×2 cells all linked → only outer corners', () => {
  const d = deriveModules(L([[0, 0], [1, 0], [0, 1], [1, 1]], [[0, 0, 1, 0], [0, 0, 0, 1], [1, 0, 1, 1], [0, 1, 1, 1]]));
  assert.equal(d.largeCurves.length, 4);
  assert.equal(d.islandEnds.length, 0);
  assert.equal(d.smallCurves.length, 0);
  assert.equal(d.closed, false);
});

test('cells touching only at a corner: each gets its own curves', () => {
  const d = deriveModules(L([[0, 0], [1, 1]], []));
  assert.equal(d.largeCurves.length, 8);
  assert.equal(d.smallCurves.length, 0);
  assert.equal(d.closed, false);
});

test('L-shaped island: large curve inside, small curve outside', () => {
  // 3×3 cells all drawn; links everywhere except across an L of edges around the centre-top-left
  const cells: Cell[] = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) cells.push([c, r]);
  const all: [number, number, number, number][] = [];
  for (const [c, r] of cells) {
    if (c < 2) all.push([c, r, c + 1, r]);
    if (r < 2) all.push([c, r, c, r + 1]);
  }
  // island edges: between (1,0)-(1,1) and (0,1)-(1,1) → an L meeting at vertex (2,2)
  const links = all.filter(([a, b, c, d]) => !((a === 1 && b === 0 && c === 1 && d === 1) || (a === 0 && b === 1 && c === 1 && d === 1)));
  const d = deriveModules(L(cells, links));
  assert.ok(d.largeCurves.some((c: any) => c.kind === 'island' && c.x === 2 && c.y === 2 && c.corner === 'NW'));
  assert.ok(d.smallCurves.some((s: any) => s.vx === 2 && s.vy === 2 && s.facing === 'SE'));
  assert.deepEqual(d.islandEnds.map((e: any) => e.shape).sort(), ['round', 'round']);
});

test('finish line: a pair of straight tiles across the lane', () => {
  // axis 'x' = travel along x; the module is tiles (x, y) and (x, y+1)
  const spots = finishSpots(lawnLoop()).map((s: any) => `${s.x},${s.y},${s.axis}`).sort();
  assert.deepEqual(spots, ['2,0,x', '2,2,x', '3,0,x', '3,2,x']);
  assert.equal(isValidFinish(lawnLoop(), { x: 2, y: 0, axis: 'x', dir: 1 }), true);
  assert.equal(isValidFinish(lawnLoop(), { x: 1, y: 0, axis: 'x', dir: 1 }), false);   // the turn
  assert.equal(isValidFinish(lawnLoop(), { x: 2, y: 1, axis: 'x', dir: 1 }), false);   // not across the whole lane
  assert.equal(isValidFinish(lawnLoop(), { x: 2, y: 0, axis: 'x', dir: 0 }), false);
});

test('validateLayout: rejects bad input, dedupes, normalises links', () => {
  assert.throws(() => validateLayout(L([[12, 0]], [])));
  assert.throws(() => validateLayout(L([[0, 0], [2, 0]], [[0, 0, 2, 0]])));
  assert.throws(() => validateLayout(L([[0, 0]], [[0, 0, 1, 0]])));
  assert.throws(() => validateLayout({ ...L([], []), cols: 3 }));
  assert.throws(() => validateLayout({ ...L([], []), rows: 25 }));
    assert.throws(() => validateLayout(L(lawnLoop().cells, lawnLoop().links, { x: 1, y: 0, axis: 'x', dir: 1 })), /finish/i);
  const v = validateLayout(L([[1, 0], [0, 0], [0, 0]], [[1, 0, 0, 0], [0, 0, 1, 0]]));
  assert.deepEqual(v.cells, [[0, 0], [1, 0]]);
  assert.deepEqual(v.links, [[0, 0, 1, 0]]);
  assert.deepEqual(validateLayout(lawnLoop()).cells.length, 6);
});

test('island L meeting an outer inner corner: all curves, no loose ends', () => {
  const cells: Cell[] = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) if (!(c === 0 && r === 2)) cells.push([c, r]);
  const has = (c: number, r: number) => cells.some(([x, y]) => x === c && y === r);
  const links: [number, number, number, number][] = [];
  for (const [c, r] of cells) {
    if (has(c + 1, r)) links.push([c, r, c + 1, r]);
    if (has(c, r + 1)) links.push([c, r, c, r + 1]);
  }
  const keep = links.filter(([a, b, c, d]) => !((a === 0 && b === 1 && c === 1 && d === 1) || (a === 1 && b === 1 && c === 1 && d === 2)));
  const d = deriveModules(L(cells, keep));
  assert.equal(d.islandEnds.filter((e: any) => e.vx === 2 && e.vy === 4).length, 0);
  assert.equal(d.smallCurves.filter((s: any) => s.vx === 2 && s.vy === 4).length, 0);
  const at = d.largeCurves.filter((c: any) => ['1,3', '2,3', '2,4'].includes(`${c.x},${c.y}`)).map((c: any) => `${c.x},${c.y},${c.corner},${c.kind}`).sort();
  assert.deepEqual(at, ['1,3,SE,mixed', '2,3,SW,island', '2,4,NW,mixed']);
});

test('endoTRAX kit sizes: 33 cm per tile, barriers inside the tiles', () => {
  // 3 × 4 tiles ≈ 1.0 × 1.3 m; 2 × 6 tiles ≈ 0.7 × 2.0 m (brand sheet, rounded)
  const one = deriveModules(L([[0, 0], [0, 1], [1, 0], [1, 1]], [[0, 0, 0, 1], [0, 0, 1, 0], [0, 1, 1, 1], [1, 0, 1, 1]]));
  assert.deepEqual(one.sizeCm, { w: 132, h: 132 });
  const strip = deriveModules(L([[0, 0], [0, 1], [0, 2]], [[0, 0, 0, 1], [0, 1, 0, 2]]));
  assert.deepEqual(strip.sizeCm, { w: 66, h: 198 });
});

test('Kyosho 40-tile kit (4.0 × 3.0 m): same rule, kit piece counts', () => {
  const cells: Cell[] = [[0, 0], [1, 0], [2, 0], [3, 0], [0, 1], [1, 1], [2, 1], [3, 1], [2, 2], [3, 2]];
  const loop: Cell[] = [[0, 0], [1, 0], [2, 0], [3, 0], [3, 1], [3, 2], [2, 2], [2, 1], [1, 1], [0, 1], [0, 0]];
  const layout = { ...L(cells, path(loop)), brand: 'kyosho' };
  const d = deriveModules(layout);
  assert.deepEqual(d.sizeCm, { w: 400, h: 300 });
  assert.equal(d.tiles.length, 40);                        // 6 × 1 hole + 26 × 2 hole + 2 × checker + 6 × 3 hole
  assert.equal(d.largeCurves.length, 6);                   // 6 × Corner (on 6 × 3-hole tiles)
  assert.equal(d.straights.length, 28);                    // 7 × Straight w/Logo + 21 × Straight
  const round = d.islandEnds.filter((e: any) => e.shape === 'round').length;
  assert.equal(d.smallCurves.length + 2 * round, 6);      // 6 × Small Corner
  assert.equal(d.closed, true);
  assert.equal(finishSpots(layout).length > 0, true);
  assert.deepEqual(validateLayout(layout).brand, 'kyosho');
});

test('brands: unknown brand rejected; size follows the brand tile', () => {
  assert.throws(() => validateLayout({ ...L([], []), brand: 'lego' }));
  assert.deepEqual(deriveModules({ ...L([[0, 0]], []), brand: 'kyosho' }).sizeCm, { w: 100, h: 100 });
  assert.deepEqual(deriveModules({ ...L([[0, 0]], []), brand: 'kyosho30' }).sizeCm, { w: 60, h: 60 });
  assert.deepEqual(deriveModules(L([[0, 0]], [])).sizeCm, { w: 66, h: 66 });
});
