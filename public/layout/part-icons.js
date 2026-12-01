// Drawings of the kit's pieces (tile + its barrier + puzzle joints), shared by the assembly sheet and the track
// builder's live parts summary. Browser only (DOM).
import { el, brandOf } from '/layout/track-svg.js';

const fmt = (pts) => pts.map((q) => q.map((v) => v.toFixed(2)).join(',')).join(' ');
const arc = (cx, cy, r, a0, a1, n = 16) => Array.from({ length: n + 1 }, (_, i) => {
  const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
});

// ---------- puzzle joint ----------
/**
 * Points of the joint along a tile side, from (x0, y0) to (x1, y1) (axis-aligned): male and female in turn on one
 * level, `count` tabs, `depth` cm deep; the tabs are dovetails (wider at the tip).
 */
export function jointPoints(x0, y0, x1, y1, count, depth) {
  const len = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / len, uy = (y1 - y0) / len, nx = -uy, ny = ux;
  const P = (u, v) => [x0 + ux * u + nx * v, y0 + uy * u + ny * v];
  const n = count * 2, seg = len / n, h = depth / 2, e = seg * 0.12;
  const pts = [P(0, -h)];
  for (let i = 1; i < n; i++) {
    const b = i * seg, up = i % 2 === 1;          // odd boundaries go up into a tab, even ones come back down
    pts.push(...(up ? [P(b + e, -h), P(b - e, h)] : [P(b + e, h), P(b - e, -h)]));
  }
  pts.push(P(len, -h));
  return pts;
}
/** The same joint as an SVG path. */
export function jointPath(x0, y0, x1, y1, count, depth) {
  return `M${fmt(jointPoints(x0, y0, x1, y1, count, depth)).replaceAll(' ', ' L')}`;
}
/**
 * Every joint between two tiles of a layout (cm, plan): polylines, each joint once. A side of a tile is joined when
 * the tile beside it is track too and neither side is the round edge of an outside turn.
 */
export function tileJoints(layout, d) {
  const brand = brandOf(layout), T = brand.tileCm, teeth = brand.teeth ?? { count: 5, depthCm: 2 };
  const cells = new Set(layout.cells.map(([c, r]) => `${c},${r}`));
  const track = (x, y) => cells.has(`${Math.floor(x / 2)},${Math.floor(y / 2)}`);
  const round = new Map(d.largeCurves.map((c) => [`${c.x},${c.y}`, c.corner]));
  const solid = (x, y, side) => track(x, y) && !(round.get(`${x},${y}`) ?? '').includes(side);
  const out = [];
  for (const t of d.tiles) {
    const X = t.x * T, Y = t.y * T;
    if (solid(t.x, t.y, 'E') && solid(t.x + 1, t.y, 'W')) out.push(jointPoints(X + T, Y, X + T, Y + T, teeth.count, teeth.depthCm));
    if (solid(t.x, t.y, 'S') && solid(t.x, t.y + 1, 'N')) out.push(jointPoints(X, Y + T, X + T, Y + T, teeth.count, teeth.depthCm));
  }
  return out;
}

// ---------- parts list icons ----------
const rgb = (c) => { const h = c.replace('#', ''); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };
const lum = ([r, g, b]) => (0.299 * r + 0.587 * g + 0.114 * b) / 255;
/**
 * A barrier colour that stands out from the tile under it: when the two are within 20% in brightness, the barrier
 * moves 20% away (darker on a light tile, lighter on a dark one). Hex colours only; others are returned as they are.
 */
export function barrierTint(barrier, tile) {
  if (!/^#[0-9a-f]{6}$/i.test(barrier) || !/^#[0-9a-f]{6}$/i.test(tile)) return barrier;
  const b = rgb(barrier), t = lum(rgb(tile));
  if (Math.abs(lum(b) - t) >= 0.2) return barrier;
  const out = t > 0.5 ? b.map((v) => v * 0.8) : b.map((v) => v + (255 - v) * 0.2);
  return '#' + out.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
}

/** One piece of the kit as it comes: the tile, its barrier and its joints. colors: { tile, line, ink }. */
export function partIcon(layout, type, colors = {}) {
  const TILE = colors.tile ?? '#E9E8E4', LINE = colors.line ?? '#8f8f8c', INK = colors.ink ?? '#161616';
  const brand = brandOf(layout), T = brand.tileCm, B = brand.barrierCm, C = brand.colors, teeth = brand.teeth ?? { count: 5, depthCm: 2 };
  const svg = el('svg', { xmlns: 'http://www.w3.org/2000/svg', 'aria-hidden': 'true' });
  const sw = T * 0.018, depth = Math.max(teeth.depthCm, T * 0.07);
  const joint = (x0, y0, x1, y1) => el('path', { d: jointPath(x0, y0, x1, y1, teeth.count, depth), fill: 'none', stroke: LINE, 'stroke-width': sw }, svg);
  const shape = (pts, fill, stroke = INK) => el('polygon', { points: fmt(pts), fill, stroke, 'stroke-width': sw * 0.6 }, svg);
  if (type === 'outside') {
    shape([[T, T], ...arc(T, T, T, 180, 270)], TILE, 'none');
    el('path', { d: `M${fmt(arc(T, T, T, 180, 270)).replaceAll(' ', ' L')}`, fill: 'none', stroke: LINE, 'stroke-width': sw }, svg);
    joint(0, T, T, T); joint(T, 0, T, T);
    shape([...arc(T, T, T - 1, 180, 270), ...arc(T, T, T - 1 - B, 270, 180)], barrierTint(C.curve, TILE));
  } else {
    shape([[0, 0], [T, 0], [T, T], [0, T]], TILE, 'none');
    if (type === 'finish') {
      // the print starts past the barrier (this tile is one half of the finish line, barrier side up)
      const fs = brand.finish, y0 = 1 + B, n = Math.round((T - y0) / fs.squareCm), sv = (T - y0) / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < fs.cols; j++) el('rect', { x: T / 2 - (fs.cols * fs.squareCm) / 2 + j * fs.squareCm, y: y0 + i * sv, width: fs.squareCm, height: sv, fill: fs.colors[(i + j) % 2] }, svg);
    }
    if (type === 'inside') {
      joint(0, 0, T, 0); joint(0, 0, 0, T);
      shape([[0, 0], ...arc(0, 0, 1 + B, 0, 90)], barrierTint(C.small, TILE));
    } else {
      el('path', { d: `M0,0 L${T},0`, stroke: LINE, 'stroke-width': sw }, svg);
      shape([[0, 1], [T, 1], [T, 1 + B], [0, 1 + B]], barrierTint(C.straight, TILE));
      for (const f of [0.25, 0.75]) el('circle', { cx: T * f, cy: 1 + B / 2, r: B * 0.22, fill: '#fff', stroke: INK, 'stroke-width': sw * 0.3 }, svg);
      joint(0, 0, 0, T);
    }
    joint(T, 0, T, T); joint(0, T, T, T);
  }
  const m = depth;
  svg.setAttribute('viewBox', `${-m} ${-m} ${T + 2 * m} ${T + 2 * m}`);
  return svg;
}

