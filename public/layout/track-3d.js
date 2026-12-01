// Isometric (pseudo-3D) drawing of a track layout, in SVG: tiles as thin slabs, barriers extruded to their real
// height, the finish print on the tiles. Same derived modules as the 2D drawing. Used by the track builder's
// 3D view and by the track icons in Track settings. Browser only (DOM).
import { deriveModules } from '/layout/track-layout.js';
import { el, brandOf, finishRects } from '/layout/track-svg.js';

const OPP = { NW: 'SE', NE: 'SW', SW: 'NE', SE: 'NW' };
/** Angle range (degrees, y down: E = 0, S = 90) covering a quadrant around a point. */
const QUAD = { NE: [270, 360], SE: [0, 90], SW: [90, 180], NW: [180, 270] };
const STEPS = 10;
const arc = (cx, cy, r, a0, a1, n = STEPS) => Array.from({ length: n + 1 }, (_, i) => {
  const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
});
const ringPoly = (cx, cy, q, r1, r2) => [...arc(cx, cy, r2, ...QUAD[q]), ...arc(cx, cy, r1, QUAD[q][1], QUAD[q][0])];
const discPoly = (cx, cy, q, r) => [[cx, cy], ...arc(cx, cy, r, ...QUAD[q])];
const rectPoly = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
/** Half disc closing an island tip; the island runs `toward`, the cap is on the other side. */
const CAP = { E: [90, 270], W: [-90, 90], S: [180, 360], N: [0, 180] };

/** Every piece as a plan polygon (cm) with its colour, height and src ({ list, i }: its entry in the derived lists). */
export function pieces(layout, derived = deriveModules(layout)) {
  const brand = brandOf(layout), T = brand.tileCm, B = brand.barrierCm, C = brand.colors;
  const H = brand.barrierHeightCm ?? 2;
  const curveTile = new Map(derived.largeCurves.map((c) => [`${c.x},${c.y}`, c.corner]));
  const tiles = derived.tiles.map((t, i) => {
    const corner = curveTile.get(`${t.x},${t.y}`), X = t.x * T, Y = t.y * T, src = { list: 'tiles', i };
    if (!corner) return { poly: rectPoly(X, Y, T, T), color: C.tile, src };
    const cx = corner.includes('W') ? X + T : X, cy = corner.includes('N') ? Y + T : Y;
    return { poly: discPoly(cx, cy, corner, T), color: C.tile, src };
  });
  const bars = [];
  derived.straights.forEach((s, i) => {
    const X = s.x * T, Y = s.y * T;
    const r = { N: [X, Y + 1, T, B], S: [X, Y + T - 1 - B, T, B], W: [X + 1, Y, B, T], E: [X + T - 1 - B, Y, B, T] }[s.side];
    bars.push({ poly: rectPoly(...r), color: C.straight, h: H, src: { list: 'straights', i } });
  });
  derived.largeCurves.forEach((c, i) => {
    const X = c.x * T, Y = c.y * T;
    const cx = c.corner.includes('W') ? X + T : X, cy = c.corner.includes('N') ? Y + T : Y;
    bars.push({ poly: ringPoly(cx, cy, c.corner, T - 1 - B, T - 1), color: C.curve, h: H, src: { list: 'largeCurves', i } });
  });
  derived.smallCurves.forEach((s, i) => bars.push({ poly: discPoly(s.vx * T, s.vy * T, OPP[s.facing], 1 + B), color: C.small, h: H, src: { list: 'smallCurves', i } }));
  derived.islandEnds.forEach((e, i) => {
    if (e.shape !== 'round') return;
    bars.push({ poly: [[e.vx * T, e.vy * T], ...arc(e.vx * T, e.vy * T, 1 + B, ...CAP[e.toward])], color: C.small, h: H, src: { list: 'islandEnds', i } });
  });
  const finish = layout.finish ? finishRects(layout, layout.finish).map((r) => ({ poly: rectPoly(r.x, r.y, r.w, r.h), color: r.fill })) : [];
  return { tiles, bars, finish, tileThick: 1 };
}

/** Darken a #rrggbb colour by a factor (0–1). */
function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v * (1 - k)));
  return `rgb(${c.join(',')})`;
}

/**
 * Draws the layout isometrically into `svg` and fits its viewBox.
 * opts: { rot: 0–3 (quarter turns), zScale: height exaggeration (thin barriers read better small), pad: margin }.
 */
export function drawIso(svg, layout, opts = {}) {
  const { rot = 0, zScale = 1, pad = 6 } = opts;
  svg.replaceChildren();
  const derived = deriveModules(layout);
  if (!derived.bounds) return derived;
  const T = brandOf(layout).tileCm;
  const P = pieces(layout, derived);
  const b = derived.bounds;
  const mx = ((b.x0 + b.x1) / 2) * T, my = ((b.y0 + b.y1) / 2) * T;
  const turn = ([x, y]) => {
    const dx = x - mx, dy = y - my;
    return [[dx, dy], [-dy, dx], [-dx, -dy], [dy, -dx]][((rot % 4) + 4) % 4];
  };
  const COS = Math.cos(Math.PI / 6), SIN = 0.5;
  const proj = ([x, y], z) => { const [rx, ry] = turn([x, y]); return [(rx - ry) * COS, (rx + ry) * SIN - z * zScale]; };
  const depth = (poly) => poly.reduce((s, p) => { const [rx, ry] = turn(p); return s + rx + ry; }, 0) / poly.length;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const pts = (poly, z) => poly.map((p) => {
    const [X, Y] = proj(p, z);
    minX = Math.min(minX, X); maxX = Math.max(maxX, X); minY = Math.min(minY, Y); maxY = Math.max(maxY, Y);
    return `${X.toFixed(2)},${Y.toFixed(2)}`;
  }).join(' ');
  /** Prism: visible side walls (outward normal towards the viewer) then the top face. */
  const prism = (poly, z0, z1, color, parent) => {
    const area = poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0);
    const sgn = area > 0 ? 1 : -1;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], c = poly[(i + 1) % poly.length];
      const [ax, ay] = turn(a), [cx, cy] = turn(c);
      const nx = (cy - ay) * sgn, ny = -(cx - ax) * sgn;   // outward normal (rotated plan, y down)
      if (nx + ny <= 0) continue;                          // faces away from the viewer
      const k = nx > ny ? 0.28 : 0.42;                     // two shades for the two visible directions
      el('polygon', { points: `${pts([a], z0)} ${pts([c], z0)} ${pts([c], z1)} ${pts([a], z1)}`, fill: shade(color, k) }, parent);
    }
    el('polygon', { points: pts(poly, z1), fill: color }, parent);
  };
  const g = el('g', {}, svg);
  for (const t of [...P.tiles].sort((p, q) => depth(p.poly) - depth(q.poly))) prism(t.poly, -P.tileThick, 0, t.color, g);
  for (const f of P.finish) el('polygon', { points: pts(f.poly, 0.05), fill: f.color }, g);
  for (const bar of [...P.bars].sort((p, q) => depth(p.poly) - depth(q.poly))) prism(bar.poly, 0, bar.h, bar.color, g);
  svg.setAttribute('viewBox', `${minX - pad} ${minY - pad} ${maxX - minX + 2 * pad} ${maxY - minY + 2 * pad}`);
  return derived;
}
