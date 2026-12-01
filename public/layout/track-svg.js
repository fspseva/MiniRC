// Draws a track layout as SVG, to scale, in the module system's look. Shared by the track builder (big map)
// and the track thumbnails in Track settings, so a track looks the same everywhere. Browser only (DOM).
import { deriveModules, BRANDS } from '/layout/track-layout.js';

const NS = 'http://www.w3.org/2000/svg';
export function el(tag, attrs = {}, parent) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
}
export const brandOf = (layout) => BRANDS[layout?.brand] ?? BRANDS.endotrax;

const SIGN = (corner) => ({ sv: corner.includes('N') ? -1 : 1, sh: corner.includes('W') ? -1 : 1 });
const OPP = { NW: 'SE', NE: 'SW', SW: 'NE', SE: 'NW' };
const sweepOf = (corner) => { const { sv, sh } = SIGN(corner); return sv * sh > 0 ? 0 : 1; };

/** Quarter ring around (cx, cy) towards `corner`, between radii r1 < r2. */
function ring(cx, cy, corner, r1, r2) {
  const { sv, sh } = SIGN(corner), sweep = sweepOf(corner);
  return `M${cx},${cy + sv * r2} A${r2},${r2} 0 0 ${sweep} ${cx + sh * r2},${cy} L${cx + sh * r1},${cy} A${r1},${r1} 0 0 ${1 - sweep} ${cx},${cy + sv * r1} Z`;
}
/** Quarter disc of radius r around (cx, cy), in quadrant `corner`. */
function cornerDisc(cx, cy, corner, r) {
  const { sv, sh } = SIGN(corner), sweep = sweepOf(corner);
  return `M${cx},${cy} L${cx},${cy + sv * r} A${r},${r} 0 0 ${sweep} ${cx + sh * r},${cy} Z`;
}

/** viewBox that fits the drawing (or the whole grid while nothing is drawn), with a margin of pad × tile. */
export function fitViewBox(layout, derived, pad = 0.7) {
  const T = brandOf(layout).tileCm, P = pad * T;
  const b = derived.bounds ?? { x0: 0, y0: 0, x1: layout.cols * 2, y1: layout.rows * 2 };
  return `${b.x0 * T - P} ${b.y0 * T - P} ${(b.x1 - b.x0) * T + 2 * P} ${(b.y1 - b.y0) * T + 2 * P}`;
}

/** Tiles and barriers. Returns the derived modules. */
export function drawModules(parent, layout, derived = deriveModules(layout)) {
  const brand = brandOf(layout), T = brand.tileCm, B = brand.barrierCm, C = brand.colors;
  // curve tiles are quarter discs (endoTRAX curve tile, Kyosho "3 hole" tile): nothing outside the curve
  const curveTile = new Map(derived.largeCurves.map((c) => [`${c.x},${c.y}`, c.corner]));
  const tiles = el('g', {}, parent);
  for (const t of derived.tiles) {
    const corner = curveTile.get(`${t.x},${t.y}`);
    const X = t.x * T, Y = t.y * T;
    if (corner) {
      const cx = corner.includes('W') ? X + T : X, cy = corner.includes('N') ? Y + T : Y;
      el('path', { d: cornerDisc(cx, cy, corner, T), fill: C.tile, stroke: C.seam, 'stroke-width': 0.6 }, tiles);
    } else el('rect', { x: X, y: Y, width: T, height: T, fill: C.tile, stroke: C.seam, 'stroke-width': 0.6 }, tiles);
  }
  const bars = el('g', {}, parent);
  // every barrier sits inside the module it belongs to, 1 cm in from the tile edge (off the teeth), B thick
  for (const s of derived.straights) {
    const X = s.x * T, Y = s.y * T;
    const r = { N: [X, Y + 1, T, B], S: [X, Y + T - 1 - B, T, B], W: [X + 1, Y, B, T], E: [X + T - 1 - B, Y, B, T] }[s.side];
    el('rect', { x: r[0], y: r[1], width: r[2], height: r[3], fill: C.straight }, bars);
  }
  for (const c of derived.largeCurves) {
    const X = c.x * T, Y = c.y * T;
    const cx = c.corner.includes('W') ? X + T : X, cy = c.corner.includes('N') ? Y + T : Y;
    el('path', { d: ring(cx, cy, c.corner, T - 1 - B, T - 1), fill: C.curve }, bars);
  }
  // finishing pieces close a barrier corner, rounded towards the track (opposite `facing`)
  for (const s of derived.smallCurves) el('path', { d: cornerDisc(s.vx * T, s.vy * T, OPP[s.facing], 1 + B), fill: C.small }, bars);
  for (const e of derived.islandEnds) {
    if (e.shape !== 'round') continue;
    const X = e.vx * T, Y = e.vy * T, r = 1 + B;
    const d = {
      E: `M${X},${Y - r} A${r},${r} 0 0 0 ${X},${Y + r} Z`, W: `M${X},${Y - r} A${r},${r} 0 0 1 ${X},${Y + r} Z`,
      S: `M${X - r},${Y} A${r},${r} 0 0 1 ${X + r},${Y} Z`, N: `M${X - r},${Y} A${r},${r} 0 0 0 ${X + r},${Y} Z`,
    }[e.toward];
    el('path', { d, fill: C.small }, bars);
  }
  return derived;
}

/**
 * The chequered print of the finish line module (two straight tiles across the lane) as plan rectangles (cm):
 * endoTRAX = narrow black/white band + white line; Kyosho "2 hole Checker" = two columns of large grey/white
 * squares. Also returns where the direction arrow goes. Shared by the 2D and the isometric drawings.
 */
export function finishRects(layout, f) {
  const brand = brandOf(layout), T = brand.tileCm, fs = brand.finish;
  const d = f.dir || 1, across = 2 * T, X = f.x * T, Y = f.y * T;
  const along = f.axis === 'x';
  const cu = (along ? X : Y) + T / 2, v0 = along ? Y : X;   // u along the travel direction, v across the lane
  const out = [];
  const rect = (u, v, du, dv, fill) => out.push(along
    ? { x: cu + u, y: v0 + v, w: du, h: dv, fill }
    : { x: v0 + v, y: cu + u, w: dv, h: du, fill });
  // the print runs only between the two barriers (they sit 1 cm in from the tile edge)
  const inset = 1 + brand.barrierCm, lane = across - 2 * inset;
  const n = Math.round(lane / fs.squareCm), sv = lane / n, su = fs.squareCm, half = (fs.cols * su) / 2;
  for (let i = 0; i < n; i++) for (let j = 0; j < fs.cols; j++) rect(-half + j * su, inset + i * sv, su, sv, fs.colors[(i + j) % 2]);
  if (fs.line) rect(d > 0 ? half + 2 : -half - 3.5, inset, 1.5, lane, fs.colors[0]);
  out.arrow = { along, d, u: cu + d * (half + (fs.line ? 8 : 5)), v: v0 + T, hit: along ? [cu - T / 2, v0, T, across] : [v0, cu - T / 2, across, T] };
  return out;
}

/** The finish line module in 2D. opts: { ghost, arrow: colour of the direction arrow or null, grab }. */
export function drawFinish(parent, layout, f, opts = {}) {
  const grp = el('g', { class: 'finish', style: opts.grab ? 'cursor:grab' : '', opacity: opts.ghost ? 0.6 : 1 }, parent);
  const rects = finishRects(layout, f);
  for (const r of rects) el('rect', { x: r.x, y: r.y, width: r.w, height: r.h, fill: r.fill }, grp);
  const { along, d, u, v, hit } = rects.arrow;
  if (opts.arrow) {
    el('path', { d: along
      ? `M${u - d * 3},${v - 5} L${u + d * 4},${v} L${u - d * 3},${v + 5} Z`
      : `M${v - 5},${u - d * 3} L${v},${u + d * 4} L${v + 5},${u - d * 3} Z`, fill: opts.arrow }, grp);
  }
  el('rect', { x: hit[0], y: hit[1], width: hit[2], height: hit[3], fill: 'transparent' }, grp);   // hit area
  return grp;
}
