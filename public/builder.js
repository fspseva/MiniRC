// Track builder: draw the track on the minimap; the big map shows the real endoTRAX modules (derived,
// never stored) and takes the finish line. Saved on the track as { brand, cols, rows, cells, links, finish }.
import { connect, esc } from '/client.js';
import { deriveModules, finishSpots, isValidFinish, validateLayout, BRANDS, MIN_SIDE, MAX_SIDE } from '/layout/track-layout.js';
import { el, drawModules, drawFinish, fitViewBox } from '/layout/track-svg.js';
import { drawIso } from '/layout/track-3d.js';
import { createTrackView } from '/layout/track-webgl.js';
import { partsList, PART_TYPES } from '/layout/track-parts.js';
import { partIcon } from '/layout/part-icons.js';

const $ = (id) => document.getElementById(id);
const MINI = 10;              // minimap units per square
// Tile size (cm) of the current module system: the big map's unit for snapping the finish line.
let T = BRANDS.endotrax.tileCm;
const useBrand = () => { T = (BRANDS[layout.brand] ?? BRANDS.endotrax).tileCm; };
const COL = { tile: '#2c2c2e', seam: '#1b1b1d', white: '#ECE8E1', red: '#E5484D', guide: 'rgba(242,240,236,.06)', accent: 'var(--accent)' };

const trackId = new URLSearchParams(location.search).get('track');
const emptyLayout = () => ({ brand: 'endotrax', cols: 12, rows: 12, cells: [], links: [], finish: null });
/** The drawing grid is always square (older layouts saved as 12 × 8 open as 12 × 12). */
let layout = emptyLayout();
let track = null;
let loaded = false;
let savedJSON = canon(emptyLayout());
let saving = false;
let sentJSON = null;      // what the last Save sent (to recognise the server's echo)
let connected = false;
let eraseMode = false;
let view = '2d';          // big map: '2d' (plan, finish line editable), 'iso' (isometric) or '3d' (WebGL, orbiting)
let view3d = null;        // the WebGL view, created the first time 3D is opened
let shown3d = '';         // layout currently in the WebGL scene
let renderLook = null;    // 3D look saved from the Track Lab (null = defaults)
let rot = 0;              // 3D view: quarter turns
const undoStack = [];
const redoStack = [];

// ---------- helpers ----------
/** The drawing itself, for comparing: valid form, moved to the top-left corner, grid size left out (the grid follows the drawing). */
function canon(l) {
  let v;
  try { v = validateLayout(l); } catch { return JSON.stringify(l); }
  return JSON.stringify(shifted(v, -Math.min(...v.cells.map(([c]) => c), 0), -Math.min(...v.cells.map(([, r]) => r), 0), true));
}
/** A copy of the layout moved by (dc, dr) cells; `bare` drops the grid size. */
function shifted(l, dc, dr, bare = false) {
  const out = { ...l, cells: l.cells.map(([c, r]) => [c + dc, r + dr]), links: l.links.map(([a, b, c, d]) => [a + dc, b + dr, c + dc, d + dr]),
    finish: l.finish ? { ...l.finish, x: l.finish.x + 2 * dc, y: l.finish.y + 2 * dr } : null };
  if (bare) { delete out.cols; delete out.rows; }
  return out;
}
/**
 * The draw map follows the drawing: a square grid with room around it (FIT_MARGIN squares on every side) to keep
 * drawing, the drawing centred in it. Done after each change, never during a stroke.
 */
const FIT_MARGIN = 2, EMPTY_SIDE = 10;
function autoFit(l) {
  if (!l.cells.length) return { ...l, cols: EMPTY_SIDE, rows: EMPTY_SIDE };
  const cs = l.cells.map(([c]) => c), rs = l.cells.map(([, r]) => r);
  const c0 = Math.min(...cs), r0 = Math.min(...rs), w = Math.max(...cs) - c0 + 1, h = Math.max(...rs) - r0 + 1;
  const n = Math.min(MAX_SIDE, Math.max(MIN_SIDE, Math.max(w, h) + 2 * FIT_MARGIN));
  const out = shifted(l, Math.floor((n - w) / 2) - c0, Math.floor((n - h) / 2) - r0);
  return { ...out, cols: n, rows: n };
}
const dirty = () => loaded && canon(layout) !== savedJSON;
const key = (c, r) => `${c},${r}`;
const hasCell = (c, r) => layout.cells.some(([x, y]) => x === c && y === r);
const normLink = (a, b, c, d) => (c < a || (c === a && d < b) ? [c, d, a, b] : [a, b, c, d]);
const linkIdx = (a, b, c, d) => { const [p, q, r, s] = normLink(a, b, c, d); return layout.links.findIndex(([w, x, y, z]) => w === p && x === q && y === r && z === s); };
function addCell(c, r) { if (!hasCell(c, r)) layout.cells.push([c, r]); }
function addLink(a, b, c, d) { if (linkIdx(a, b, c, d) < 0) layout.links.push(normLink(a, b, c, d)); }
function removeCell(c, r) {
  layout.cells = layout.cells.filter(([x, y]) => !(x === c && y === r));
  layout.links = layout.links.filter(([a, b, x, y]) => !((a === c && b === r) || (x === c && y === r)));
}
function toggleLink(a, b, c, d) {
  const i = linkIdx(a, b, c, d);
  if (i >= 0) layout.links.splice(i, 1); else layout.links.push(normLink(a, b, c, d));
}
function svgPoint(svg, e) {
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
  return { x: p.x, y: p.y };
}
let noticeTimer;
function notice(msg) {
  $('notice').textContent = msg;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { $('notice').textContent = ''; }, 6000);
}

// ---------- history ----------
function commit(before) {
  layout = autoFit(layout);
  if (JSON.stringify(layout) === before) return;
  undoStack.push(before);
  if (undoStack.length > 200) undoStack.shift();
  redoStack.length = 0;
  changed();
}
function undo() { if (!undoStack.length) return; redoStack.push(JSON.stringify(layout)); layout = JSON.parse(undoStack.pop()); changed(); }
function redo() { if (!redoStack.length) return; undoStack.push(JSON.stringify(layout)); layout = JSON.parse(redoStack.pop()); changed(); }

/**
 * After any change: the finish line is always there. It appears on the straight nearest the first square drawn,
 * and if an edit leaves it off a straight it moves to the nearest one. The user just drags it where they want.
 */
function changed() {
  if (!layout.finish || !isValidFinish(layout, layout.finish)) {
    const spots = finishSpots(layout);
    const had = layout.finish;
    if (!spots.length) layout.finish = null;
    else {
      const [c0, r0] = layout.cells[0];
      const ref = had ? { x: had.x, y: had.y } : { x: c0 * 2, y: r0 * 2 };
      const best = spots.reduce((a, s) => (Math.hypot(s.x - ref.x, s.y - ref.y) < Math.hypot(a.x - ref.x, a.y - ref.y) ? s : a));
      layout.finish = { ...best, dir: had?.dir ?? 1 };
      if (had) notice('Finish line moved to the nearest straight.');
    }
  }
  render();
}

// ---------- big map ----------
const map = $('map');
let finishDrag = null;     // { from: 'placed', x0, y0, moved, snap, spots }

function renderMap() {
  map.replaceChildren();
  useBrand();
  if (view === 'iso') return drawIso(map, layout, { rot, zScale: 2, pad: 20 });
  if (view === '3d') {
    const json = JSON.stringify(layout);
    if (json !== shown3d) { view3d.setLayout(layout); shown3d = json; }   // rebuild the scene only when the track changed
    return deriveModules(layout);
  }
  const CELL = 2 * T;
  const d = deriveModules(layout);
  map.setAttribute('viewBox', fitViewBox(layout, d));   // always fit what is drawn
  const guides = el('g', {}, map);
  for (let c = 0; c < layout.cols; c++) for (let r = 0; r < layout.rows; r++) {
    el('rect', { x: c * CELL, y: r * CELL, width: CELL, height: CELL, fill: 'none', stroke: COL.guide, 'stroke-width': 0.6 }, guides);
  }
  drawModules(map, layout, d);

  // finish line (and valid spots while dragging it)
  const fin = el('g', {}, map);
  if (finishDrag?.spots) {
    for (const s of finishDrag.spots) {
      const [w, h] = s.axis === 'x' ? [T, 2 * T] : [2 * T, T];
      el('rect', { x: s.x * T + 2, y: s.y * T + 2, width: w - 4, height: h - 4, fill: 'none', stroke: COL.accent, 'stroke-width': 1.2, 'stroke-dasharray': '3 3', opacity: 0.8 }, fin);
    }
  }
  const shown = finishDrag ? (finishDrag.snap ? { ...finishDrag.snap, dir: layout.finish?.dir ?? 1 } : finishDrag.from === 'placed' && !finishDrag.moved ? layout.finish : null) : layout.finish;
  if (shown) {
    const g = drawFinish(fin, layout, shown, { ghost: !!finishDrag?.snap, arrow: COL.accent, grab: !finishDrag });
    if (!finishDrag) {
      el('title', {}, g).textContent = 'Drag to move, click to flip the direction';
      g.addEventListener('pointerdown', (e) => startFinishDrag(e, 'placed'));
    }
  }
  return d;
}

function nearestSpot(p, spots) {
  let best = null, bestD = T * 0.75;
  for (const s of spots) {
    const cx = s.axis === 'x' ? s.x * T + T / 2 : s.x * T + T, cy = s.axis === 'x' ? s.y * T + T : s.y * T + T / 2;
    const dd = Math.hypot(p.x - cx, p.y - cy);
    if (dd < bestD) { bestD = dd; best = s; }
  }
  return best;
}
function startFinishDrag(e, from) {
  if (!loaded || view !== '2d') return;
  e.preventDefault(); e.stopPropagation();
  finishDrag = { from, x0: e.clientX, y0: e.clientY, moved: false, snap: null, spots: finishSpots(layout) };
  render();
}
window.addEventListener('pointermove', (e) => {
  if (!finishDrag) return;
  if (Math.hypot(e.clientX - finishDrag.x0, e.clientY - finishDrag.y0) > 4) finishDrag.moved = true;
  if (!finishDrag.moved) return;
  const snap = nearestSpot(svgPoint(map, e), finishDrag.spots);
  if (JSON.stringify(snap) !== JSON.stringify(finishDrag.snap)) { finishDrag.snap = snap; renderMap(); }
});
window.addEventListener('pointerup', (e) => {
  if (!finishDrag) return;
  const fd = finishDrag;
  finishDrag = null;
  const before = JSON.stringify(layout);
  if (fd.from === 'placed' && !fd.moved) {
    layout.finish = { ...layout.finish, dir: -layout.finish.dir };          // click: flip direction
  } else if (fd.snap) {
    layout.finish = { ...fd.snap, dir: layout.finish?.dir ?? 1 };
  }
  commit(before);
  render();
});

// ---------- minimap ----------
const mini = $('mini');
let gesture = null;   // { type: 'draw'|'erase'|'toggle', last, before, start, edge }

function renderMini() {
  const { cols, rows } = layout;
  mini.setAttribute('viewBox', `0 0 ${cols * MINI} ${rows * MINI}`);
  mini.replaceChildren();
  for (let c = 0; c <= cols; c++) el('line', { x1: c * MINI, y1: 0, x2: c * MINI, y2: rows * MINI, stroke: 'rgba(242,240,236,.12)', 'stroke-width': 0.15 }, mini);
  for (let r = 0; r <= rows; r++) el('line', { x1: 0, y1: r * MINI, x2: cols * MINI, y2: r * MINI, stroke: 'rgba(242,240,236,.12)', 'stroke-width': 0.15 }, mini);
  for (const [c, r] of layout.cells) el('rect', { x: c * MINI + 0.6, y: r * MINI + 0.6, width: MINI - 1.2, height: MINI - 1.2, fill: 'rgba(242,240,236,.18)', rx: 1 }, mini);
  for (const [a, b, c, d] of layout.links) {
    el('line', { x1: (a + 0.5) * MINI, y1: (b + 0.5) * MINI, x2: (c + 0.5) * MINI, y2: (d + 0.5) * MINI, stroke: COL.accent, 'stroke-width': 1.6, 'stroke-linecap': 'round' }, mini);
  }
  for (const [c, r] of layout.cells) el('circle', { cx: (c + 0.5) * MINI, cy: (r + 0.5) * MINI, r: 1.1, fill: COL.accent }, mini);
  if (layout.finish) {
    const f = layout.finish;
    const [x1, y1, x2, y2] = f.axis === 'x' ? [(f.x + 0.5) / 2, f.y / 2, (f.x + 0.5) / 2, f.y / 2 + 1] : [f.x / 2, (f.y + 0.5) / 2, f.x / 2 + 1, (f.y + 0.5) / 2];
    el('line', { x1: x1 * MINI, y1: y1 * MINI, x2: x2 * MINI, y2: y2 * MINI, stroke: '#F2F0EC', 'stroke-width': 1.4, 'stroke-dasharray': '1 1' }, mini);
  }
}

const inGrid = (c, r) => c >= 0 && r >= 0 && c < layout.cols && r < layout.rows;
const cellAt = (p) => [Math.floor(p.x / MINI), Math.floor(p.y / MINI)];
/** The boundary between two drawn squares under the pointer, if the pointer is right on it. */
function edgeAt(p) {
  const fx = p.x / MINI, fy = p.y / MINI, tol = 0.2;
  const rx = Math.round(fx), ry = Math.round(fy);
  if (Math.abs(fx - rx) < tol && Math.abs(fy - ry) >= tol) {
    const r = Math.floor(fy);
    if (hasCell(rx - 1, r) && hasCell(rx, r)) return [rx - 1, r, rx, r];
  }
  if (Math.abs(fy - ry) < tol && Math.abs(fx - rx) >= tol) {
    const c = Math.floor(fx);
    if (hasCell(c, ry - 1) && hasCell(c, ry)) return [c, ry - 1, c, ry];
  }
  return null;
}
function drawTo([c, r]) {
  if (!inGrid(c, r)) return;
  if (!gesture.last) { addCell(c, r); gesture.last = [c, r]; return; }
  let [lc, lr] = gesture.last;
  while (lc !== c || lr !== r) {
    const [pc, pr] = [lc, lr];
    if (lc !== c) lc += Math.sign(c - lc); else lr += Math.sign(r - lr);
    addCell(lc, lr);
    addLink(pc, pr, lc, lr);
  }
  gesture.last = [c, r];
}
mini.addEventListener('pointerdown', (e) => {
  if (!loaded) return;
  mini.setPointerCapture(e.pointerId);
  const p = svgPoint(mini, e);
  const before = JSON.stringify(layout);
  if (eraseMode || e.altKey) {
    gesture = { type: 'erase', before };
    const [c, r] = cellAt(p); removeCell(c, r);
  } else {
    const edge = edgeAt(p);
    if (edge) gesture = { type: 'toggle', before, start: p, edge };
    else { gesture = { type: 'draw', before, last: null, first: inGrid(...cellAt(p)) ? cellAt(p) : null }; drawTo(cellAt(p)); }
  }
  render();
});
mini.addEventListener('pointermove', (e) => {
  if (!gesture) return;
  const p = svgPoint(mini, e);
  if (gesture.type === 'toggle') {
    if (Math.hypot(p.x - gesture.start.x, p.y - gesture.start.y) < MINI * 0.3) return;
    gesture = { type: 'draw', before: gesture.before, last: cellAt(gesture.start), first: cellAt(gesture.start) };  // it was a drag after all
  }
  if (gesture.type === 'erase') { const [c, r] = cellAt(p); if (hasCell(c, r)) { removeCell(c, r); render(); } return; }
  const [c, r] = cellAt(p);
  if (!gesture.last || gesture.last[0] !== c || gesture.last[1] !== r) { drawTo([c, r]); render(); }
});
/** Links of a drawn square. */
const linkCount = (c, r) => layout.links.filter(([a, b, x, y]) => (a === c && b === r) || (x === c && y === r)).length;
/**
 * The ends of a stroke join the open ends of lines next to them (squares with 0–1 links), so filling the square
 * between two lines connects them, and finishing a stroke next to its start closes the circuit. Squares in the
 * middle of a line (2 links) are left alone, so side-by-side lanes keep their island.
 */
function joinOpenEnds(c, r) {
  if (!hasCell(c, r)) return;
  for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (linkCount(c, r) >= 2) return;
    const [n, m] = [c + dc, r + dr];
    if (hasCell(n, m) && linkIdx(c, r, n, m) < 0 && linkCount(n, m) <= 1) addLink(c, r, n, m);
  }
}
mini.addEventListener('pointerup', () => {
  if (!gesture) return;
  if (gesture.type === 'toggle') toggleLink(...gesture.edge);
  if (gesture.type === 'draw' && gesture.first) {
    joinOpenEnds(...gesture.first);
    if (gesture.last) joinOpenEnds(...gesture.last);
  }
  const before = gesture.before;
  gesture = null;
  commit(before);
});

// ---------- tools ----------
function setView(v) {
  view = v;
  for (const k of ['2d', 'iso', '3d']) $(`v-${k}`).classList.toggle('on', v === k);
  $('v-iso').title = v === 'iso' ? 'Turn the isometric view 90°' : 'Isometric view (click again to turn it)';
  map.style.display = v === '3d' ? 'none' : '';   // `hidden` isn't reliable on <svg>
  $('map3d').hidden = v !== '3d';
  if (v === '3d') {
    try { view3d ??= createTrackView($('map3d'), renderLook); }
    catch (e) { notice(`3D view unavailable on this computer (${e.message}).`); setView('iso'); return; }
    shown3d = '';
    view3d.start();
  } else view3d?.stop();
  render();
}
$('v-2d').onclick = () => setView('2d');
// ISO when it's already on turns the view a quarter turn
$('v-iso').onclick = () => { if (view === 'iso') { rot = (rot + 1) % 4; render(); } else setView('iso'); };
$('v-3d').onclick = () => setView('3d');
$('b-undo').onclick = undo;
$('b-redo').onclick = redo;
$('b-erase').onclick = () => { eraseMode = !eraseMode; render(); };
$('b-clear').onclick = (e) => {
  const b = e.currentTarget;
  if (!b.dataset.armed) {
    b.dataset.armed = '1'; b.textContent = 'Sure?';
    setTimeout(() => { delete b.dataset.armed; b.textContent = 'Clear'; }, 3000);
    return;
  }
  delete b.dataset.armed; b.textContent = 'Clear';
  const before = JSON.stringify(layout);
  layout.cells = []; layout.links = []; layout.finish = null;
  commit(before);
};
$('brand').replaceChildren(...Object.entries(BRANDS).map(([id, b]) => Object.assign(document.createElement('option'), { value: id, textContent: b.name })));
$('brand').addEventListener('change', () => {
  // the drawing stays; measurements and pieces follow the module system
  if (!loaded || !BRANDS[$('brand').value]) return;
  const before = JSON.stringify(layout);
  layout.brand = $('brand').value;
  commit(before);
});
document.addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return;
  e.preventDefault();
  if (e.shiftKey) redo(); else undo();
});
window.addEventListener('beforeunload', (e) => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });

// ---------- summary under the track: size, kit pieces, total ----------
const shownCounts = {};
/** Set a number; if it changed, give it a little bump so the change is noticed. */
function setCount(node, key, value) {
  node.textContent = value;
  if (shownCounts[key] !== undefined && shownCounts[key] !== value) {
    node.classList.remove('bump'); void node.offsetWidth; node.classList.add('bump');
  }
  shownCounts[key] = value;
}
function renderSummary(d) {
  const m = (cm) => (cm / 100).toFixed(2);
  const empty = !layout.cells.length;
  $('summary').toggleAttribute('data-empty', empty);
  if (empty) { $('dims').textContent = 'Draw the track on the right →'; return; }
  // feet and inches, rounded to the inch: 198 cm → 6′6″
  const ftin = (cm) => { const inch = Math.round(cm / 2.54); return `${Math.floor(inch / 12)}′${inch % 12}″`; };
  $('dims').replaceChildren(`${m(d.sizeCm.w)} × ${m(d.sizeCm.h)}`, Object.assign(document.createElement('small'), { textContent: 'm' }),
    Object.assign(document.createElement('em'), { textContent: `(${ftin(d.sizeCm.w)} × ${ftin(d.sizeCm.h)})` }));
  const L = partsList(layout, d), brand = BRANDS[layout.brand] ?? BRANDS.endotrax;
  const colors = { tile: brand.colors.tile, line: 'rgba(242,240,236,.45)', ink: 'rgba(0,0,0,.6)' };
  const key = PART_TYPES.filter((t) => L.counts[t.type]).map((t) => t.type).join() + layout.brand;
  if ($('parts').dataset.key !== key) {          // rebuild the chips only when the kinds (or the system) change
    $('parts').dataset.key = key;
    $('parts').replaceChildren(...PART_TYPES.filter((t) => L.counts[t.type]).map((t) => {
      const chip = Object.assign(document.createElement('div'), { className: 'chip', title: t.name });
      chip.dataset.type = t.type;
      chip.append(partIcon(layout, t.type, colors), Object.assign(document.createElement('i'), { textContent: '×' }), document.createElement('b'));
      return chip;
    }));
  }
  for (const chip of $('parts').children) setCount(chip.querySelector('b'), chip.dataset.type, L.counts[chip.dataset.type]);
  setCount($('total'), 'total', L.tiles.length);
}

// ---------- status and render ----------
function render() {
  shareDraft();
  const d = renderMap();
  renderMini();
  if (track) $('title').innerHTML = `${esc(track.name)} <small>track builder</small>`;
  renderSummary(d);
  // only a closed circuit can be saved
  $('b-save').disabled = !dirty() || saving || !connected || !d.closed;
  $('b-save').title = layout.cells.length && !d.closed ? 'Close the circuit to save' : '';
  $('b-undo').disabled = !undoStack.length;
  $('b-redo').disabled = !redoStack.length;
  $('b-erase').classList.toggle('on', eraseMode);
  $('brand').value = layout.brand;
}


// ---------- server ----------
const api = connect({
  onSettings: (st) => { renderLook = st?.render ?? null; view3d?.setSettings(renderLook); },
  onStatus: (ok) => {
    connected = ok;
    $('conn').textContent = ok ? 'connected' : 'offline';
    if (!ok && saving) { saving = false; $('err').textContent = 'Not saved: the connection dropped. Save again when it is back.'; }
    render();
  },
  onError: (m) => { saving = false; $('err').textContent = m; render(); },
  onMessage: (m) => {
    if (m.type !== 'tracks') return;
    const t = m.tracks.tracks.find((x) => x.id === trackId);
    if (!t) { $('err').textContent = trackId ? 'This track no longer exists.' : 'No track chosen. Open the builder from Track settings (✎).'; loaded = false; render(); return; }
    track = t;
    const serverJSON = canon(t.layout ?? emptyLayout());
    if (!loaded) {
      layout = autoFit(t.layout ? structuredClone(t.layout) : emptyLayout());
      loaded = true;
      savedJSON = canon(layout);   // fitting the grid to the drawing isn't a change worth "unsaved"
    } else if (saving && serverJSON === sentJSON) {
      // our save landed (even if the drawing changed again since)
      saving = false;
      savedJSON = serverJSON;
      notice('Saved.');
    }
    render();
  },
});
// the assembly sheet shows the drawing as it is here, saved or not (handed over through localStorage, kept in step)
$('b-assembly').href = `/assembly.html?track=${encodeURIComponent(trackId ?? '')}&draft=1`;
function shareDraft() { try { localStorage.setItem(`minirc:assembly-draft:${trackId}`, JSON.stringify({ layout, saved: !dirty() })); } catch { /* storage off: the sheet shows the saved track */ } }
$('b-save').onclick = () => {
  $('err').textContent = '';
  let clean;
  try { clean = validateLayout(layout); } catch (e) { $('err').textContent = e.message; return; }
  if (!connected) { $('err').textContent = 'Offline: the drawing can\'t be saved right now.'; return; }
  saving = true;
  sentJSON = canon(clean);
  api.send({ type: 'saveLayout', trackId, layout: clean });
  render();
};
render();
