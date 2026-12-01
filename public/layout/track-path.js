// The racing line of a layout: the loop a car drives, in race order, starting on the finish line. Used by the 3D
// fly-over camera. Pure ES module (no DOM, no imports).
//
// The drawing's linked cells are the lane (one cell = a 2-tile-wide piece of lane), so the line goes through the
// centre of each cell along the links: from the finish line's cell, in the finish line's direction, then from cell to
// cell, going straight ahead where the lane branches, until it is back at the start. Points are in tiles on the plan
// (x right, y down), like the layout itself.

const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

/**
 * → [[x, y], ...] in tiles, closed (the last point connects back to the first), first point on the finish line;
 * or null when the drawing doesn't make a loop that can be followed (then the camera keeps spinning).
 */
export function racingLine(layout) {
  if (!layout?.cells?.length || !layout.links?.length) return null;
  const key = (c, r) => `${c},${r}`;
  const cells = new Set(layout.cells.map(([c, r]) => key(c, r)));
  const linked = new Set();
  for (const [a, b, c, d] of layout.links) { linked.add(`${key(a, b)}|${key(c, d)}`); linked.add(`${key(c, d)}|${key(a, b)}`); }
  const open = (c, r, [dx, dy]) => cells.has(key(c + dx, r + dy)) && linked.has(`${key(c, r)}|${key(c + dx, r + dy)}`);

  // start: the finish line's cell and direction; without a finish line, any cell with a way out
  const f = layout.finish;
  let start, heading;
  if (f) {
    start = [Math.floor(f.x / 2), Math.floor(f.y / 2)];
    heading = f.axis === 'x' ? [f.dir || 1, 0] : [0, f.dir || 1];
  } else {
    start = layout.cells.map(([c, r]) => [c, r]).sort((p, q) => p[1] - q[1] || p[0] - q[0])[0];
    heading = DIRS.find((d) => open(...start, d));
  }
  if (!heading) return null;

  // walk: straight ahead if possible, else turn (right, then left); never straight back
  const path = [start];
  let [c, r] = start, d = heading;
  if (!open(c, r, d)) {
    // the finish cell may be a corner (finish on its straight half): leave by its other opening, still forward-ish
    d = [[d[1] * -1, d[0]], [d[1], d[0] * -1]].find((x) => open(c, r, x));
    if (!d) return null;
  }
  const limit = layout.cells.length * 4;
  for (let steps = 0; steps < limit; steps++) {
    c += d[0]; r += d[1];
    if (c === start[0] && r === start[1]) break;
    path.push([c, r]);
    const right = [-d[1], d[0]], left = [d[1], -d[0]];
    const next = [d, right, left].find((x) => open(c, r, x));
    if (!next) return null;                       // dead end: not a loop
    d = next;
  }
  if (c !== start[0] || r !== start[1] || path.length < 4) return null;

  const pts = path.map(([cc, rr]) => [cc * 2 + 1, rr * 2 + 1]);
  if (f) pts[0] = f.axis === 'x' ? [f.x + 0.5, f.y + 1] : [f.x + 1, f.y + 0.5];   // exactly on the chequered print
  return pts;
}
