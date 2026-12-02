// Assembly sheet of a saved track: the parts list (the kit's four pieces) and a detailed map of every piece,
// assembled with its puzzle joints. Opened from the track builder (/assembly?track=<id>); prints to A4 landscape
// (or PDF from the print dialog).
import { connect } from '/client.js';
import { deriveModules, BRANDS } from '/layout/track-layout.js';
import { el, brandOf, finishRects } from '/layout/track-svg.js';
import { pieces } from '/layout/track-3d.js';
import { partsList, PART_TYPES } from '/layout/track-parts.js';
import { jointPath, partIcon, barrierTint } from '/layout/part-icons.js';

const $ = (id) => document.getElementById(id);
const trackId = new URLSearchParams(location.search).get('track');
$('b-back').href = trackId ? `/builder?track=${encodeURIComponent(trackId)}` : '/builder';
$('b-print').onclick = () => window.print();

const INK = '#161616', LINE = '#8f8f8c', TILE = '#E9E8E4';
const fmt = (pts) => pts.map((q) => q.map((v) => v.toFixed(2)).join(',')).join(' ');

// ---------- the map ----------
/** The whole track: every tile with its joints, the finish print, every barrier with its clips. */
function drawPlan(layout, parts, letters) {
  const brand = brandOf(layout), T = brand.tileCm, B = brand.barrierCm, teeth = brand.teeth ?? { count: 5, depthCm: 2 };
  const d = deriveModules(layout), P = pieces(layout, d);
  const b = d.bounds, pad = T * 0.25;
  const svg = el('svg', { xmlns: 'http://www.w3.org/2000/svg', viewBox: `${b.x0 * T - pad} ${b.y0 * T - pad} ${(b.x1 - b.x0) * T + 2 * pad} ${(b.y1 - b.y0) * T + 2 * pad}`, role: 'img', 'aria-label': 'Track map, every piece assembled' });

  const cells = new Set(layout.cells.map(([c, r]) => `${c},${r}`));
  const track = (x, y) => cells.has(`${Math.floor(x / 2)},${Math.floor(y / 2)}`);
  const round = new Map(d.largeCurves.map((c) => [`${c.x},${c.y}`, c.corner]));   // an outside turn's two round sides
  const solid = (x, y, side) => track(x, y) && !(round.get(`${x},${y}`) ?? '').includes(side);

  const gT = el('g', {}, svg);
  for (const t of P.tiles) el('polygon', { points: fmt(t.poly), fill: TILE }, gT);
  if (layout.finish) for (const r of finishRects(layout, layout.finish)) el('rect', { x: r.x, y: r.y, width: r.w, height: r.h, fill: r.fill }, gT);

  const gJ = el('g', { fill: 'none', stroke: LINE, 'stroke-width': T * 0.01, 'stroke-linejoin': 'round' }, svg);
  d.tiles.forEach((t, i) => {
    const X = t.x * T, Y = t.y * T, corner = round.get(`${t.x},${t.y}`) ?? '';
    const sides = { N: [X, Y, X + T, Y, t.x, t.y - 1, 'S'], W: [X, Y, X, Y + T, t.x - 1, t.y, 'E'], S: [X, Y + T, X + T, Y + T, t.x, t.y + 1, 'N'], E: [X + T, Y, X + T, Y + T, t.x + 1, t.y, 'W'] };
    for (const [side, [x0, y0, x1, y1, nx, ny, back]] of Object.entries(sides)) {
      if (corner.includes(side)) continue;
      const joined = solid(nx, ny, back);
      if (joined && (side === 'E' || side === 'S')) el('path', { d: jointPath(x0, y0, x1, y1, teeth.count, teeth.depthCm) }, gJ);   // each joint once
      else if (!joined) el('path', { d: `M${x0},${y0} L${x1},${y1}` }, gJ);
    }
    if (corner) el('path', { d: `M${fmt(P.tiles[i].poly.slice(1)).replaceAll(' ', ' L')}` }, gJ);
  });

  const gB = el('g', { stroke: INK, 'stroke-width': T * 0.007, 'stroke-linejoin': 'round' }, svg);
  for (const bar of P.bars) {
    el('polygon', { points: fmt(bar.poly), fill: barrierTint(bar.color, TILE) }, gB);
    if (bar.src.list === 'straights') {
      const xs = bar.poly.map((q) => q[0]), ys = bar.poly.map((q) => q[1]);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const along = x1 - x0 > y1 - y0;
      for (const f of [0.25, 0.75]) {
        el('circle', { cx: along ? x0 + (x1 - x0) * f : (x0 + x1) / 2, cy: along ? (y0 + y1) / 2 : y0 + (y1 - y0) * f, r: B * 0.22, fill: '#fff', stroke: INK, 'stroke-width': T * 0.004 }, gB);
      }
    }
    if (bar.src.list === 'islandEnds') {
      // a rounded tip is two small curves, one on each tile: show where they meet
      const e = d.islandEnds[bar.src.i], [vx, vy] = [e.vx * T, e.vy * T], r = 1 + B;
      const [dx, dy] = { E: [-1, 0], W: [1, 0], S: [0, -1], N: [0, 1] }[e.toward];
      el('path', { d: `M${vx},${vy} L${vx + dx * r},${vy + dy * r}` }, gB);
    }
  }

  // a letter on every piece (A, B, C… as in the parts list), so each one is easy to find while building
  const gL = el('g', { 'font-family': 'Archivo, system-ui, sans-serif', 'font-weight': 800, 'text-anchor': 'middle', 'dominant-baseline': 'central' }, svg);
  const R = T * 0.11;
  for (const p of parts.tiles) {
    const cx = (p.x + 0.5) * T, cy = (p.y + 0.5) * T;
    el('circle', { cx, cy, r: R, fill: '#fff', stroke: INK, 'stroke-width': T * 0.008 }, gL);
    el('text', { x: cx, y: cy + R * 0.04, 'font-size': R * 1.25, fill: INK }, gL).textContent = letters[p.type] ?? '?';
  }
  return svg;
}

// ---------- the sheet ----------
const meters = (cm) => (cm / 100).toFixed(2);
function render(track) {
  const layout = track?.layout;
  if (!layout?.cells?.length) {
    $('sheet').hidden = true;
    $('empty').hidden = false;
    $('empty').textContent = track ? 'This track has no drawing yet: draw it in the track builder first.' : 'Track not found.';
    return;
  }
  const d = deriveModules(layout), L = partsList(layout, d), brand = BRANDS[layout.brand] ?? BRANDS.endotrax;
  document.title = `${track.name} assembly`;
  $('title').textContent = track.name;
  $('meta').replaceChildren(`${brand.name} modules, `, Object.assign(document.createElement('b'), { textContent: `${meters(d.sizeCm.w)} m × ${meters(d.sizeCm.h)} m` }),
    d.closed ? '' : ', circuit open');

  $('parts-sub').replaceChildren(Object.assign(document.createElement('b'), { textContent: L.tiles.length }), ' pieces');
  // a letter per kind of piece used here (A, B, C…), shown on the card and on every piece of the map
  const used = PART_TYPES.filter((t) => L.counts[t.type]);
  const letters = Object.fromEntries(used.map((t, i) => [t.type, String.fromCharCode(65 + i)]));
  $('parts').replaceChildren(...used.map((t) => {
    const card = Object.assign(document.createElement('div'), { className: 'part' });
    const name = Object.assign(document.createElement('div'), { className: 'name' });
    name.append(Object.assign(document.createElement('span'), { className: 'letter', textContent: letters[t.type] }), t.name);
    card.append(partIcon(layout, t.type, { tile: TILE, line: LINE, ink: INK }), name,
      Object.assign(document.createElement('div'), { className: 'qty', textContent: L.counts[t.type] }));
    return card;
  }));
  $('total').textContent = L.odd ? `${L.odd} piece(s) don't match one of the four kit pieces exactly (look for barriers on two sides).` : '';

  $('map').replaceChildren(drawPlan(layout, L, letters));
  // print on a page shaped like the track: portrait for a tall track, landscape otherwise
  const tall = d.sizeCm.h > d.sizeCm.w * 1.15;
  document.documentElement.dataset.shape = tall ? 'tall' : 'wide';
  let page = document.getElementById('page-size');
  if (!page) { page = Object.assign(document.createElement('style'), { id: 'page-size' }); document.head.append(page); }
  page.textContent = `@page { size: A4 ${tall ? 'portrait' : 'landscape'}; margin: 10mm; }`;
  $('empty').hidden = true;
  $('sheet').hidden = false;
}

// Opened from the builder (draft=1): show the drawing as it is there, saved or not, and follow its changes.
const DRAFT_KEY = `minirc:assembly-draft:${trackId}`;
const fromBuilder = new URLSearchParams(location.search).get('draft') === '1';
function draft() {
  if (!fromBuilder) return null;
  try { return JSON.parse(localStorage.getItem(DRAFT_KEY)); } catch { return null; }
}
let current = null;   // the saved track, from the server
function show() {
  if (!current) return;
  const d = draft();
  render(d?.layout ? { ...current, layout: d.layout } : current);
}
window.addEventListener('storage', (e) => { if (e.key === DRAFT_KEY) show(); });

connect({
  onMessage: (msg) => {
    if (msg.type !== 'tracks') return;
    const list = msg.tracks.tracks;
    current = list.find((t) => t.id === trackId) ?? (trackId ? null : list.find((t) => t.id === msg.tracks.activeId) ?? list[0]);
    if (current) show(); else render(null);
  },
});
