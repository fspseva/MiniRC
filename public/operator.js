// Operator shell: header, settings menu (Brand settings, Track settings) and the layout of panels.
//
// The page body is built from a layout (public/operator/layouts/<name>.json): rows of columns, each
// column a stack of panels. A panel is a module in public/operator/panels/<id>.js (or, for an
// extension, /ext/<extension>/<panel>.js, written "<extension>.<panel>" in the layout) that exports
//   { id, mount(el, ctx) }
// and only talks to the server through ctx (see below). Pick a layout with ?layout=<name>, or set
// "layout" in minirc.config.json.

import { connect, esc } from '/client.js';
import { drawIso } from '/layout/track-3d.js';
import { toast, confirmTwice } from '/operator/ui.js';
import { createResults } from '/operator/results.js';

const $ = (id) => document.getElementById(id);

// ---------- ctx: what every panel gets ----------
const listeners = new Map();
const ctx = {
  state: null,      // last Snapshot (docs/protocol.md)
  hello: null,      // the server's 'hello'
  settings: { clubName: 'Mini RC', tagline: 'Racing', accent: '#F5B400', logo: null },
  tracks: { activeId: null, tracks: [] },
  /** Server time now (corrected for clock drift). */
  now: () => api.now(),
  /** Sends a command. quiet: don't clear the error line (background updates). */
  send(msg, { quiet = false } = {}) { if (!quiet) ctx.emit('send', msg); api.send(msg); },
  /** Listen to a server message type ('state', 'lap', 'tracks'…) or a local event ('results-loaded', 'send', 'status'). */
  on(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
  emit(type, data) {
    for (const fn of listeners.get(type) ?? []) {
      try { fn(data); } catch (e) { console.error(`operator: ${type} listener failed`, e); }
    }
  },
  results: null,
};
ctx.results = createResults(ctx);

// ---------- layout ----------
async function loadLayout() {
  let name = new URLSearchParams(location.search).get('layout');
  if (!name) { try { name = (await (await fetch('/api/operator')).json()).layout; } catch {} }
  for (const n of [name, 'desktop']) {
    if (!n || !/^[\w-]+$/.test(n)) continue;
    try { const r = await fetch(`/operator/layouts/${n}.json`); if (r.ok) return await r.json(); } catch {}
  }
  throw new Error('no Operator layout found');
}
const panelUrl = (id) => (id.includes('.') ? `/ext/${id.split('.')[0]}/${id.split('.').slice(1).join('.')}.js` : `/operator/panels/${id}.js`);

async function mountLayout() {
  const layout = await loadLayout();
  const root = $('layout');
  for (const row of layout.rows ?? []) {
    const rowEl = document.createElement('div');
    rowEl.className = 'row';
    if (row.columns) rowEl.style.gridTemplateColumns = row.columns;
    root.append(rowEl);
    for (const column of row.panels ?? []) {
      const section = document.createElement('section');
      rowEl.append(section);
      for (const id of column) {
        const el = document.createElement('div');
        el.dataset.panel = id;
        section.append(el);
        try {
          const mod = (await import(panelUrl(id))).default;
          mod.mount(el, ctx);
        } catch (e) {
          el.innerHTML = `<div class="empty">Panel "${esc(id)}" could not load.</div>`;
          console.error(`panel ${id}`, e);
        }
      }
    }
  }
}

// ---------- header ----------
const PHASES = { idle: 'idle', grid: 'grid', countdown: 'countdown', running: 'racing', finishing: 'flag out', finished: 'finished' };
function renderTitle() {
  $('club-title').innerHTML = `${esc(ctx.settings.clubName)} <span>${esc(ctx.settings.tagline)}</span><small>operator</small>`;
  document.title = `Operator · ${ctx.settings.clubName}`;
}
ctx.on('state', (s) => { $('phase').textContent = PHASES[s.phase] ?? s.phase; });
ctx.on('hello', (h) => { $('src').textContent = h.source; });
ctx.on('settings', renderTitle);
ctx.on('error', toast);
ctx.on('status', (ok) => {
  $('conn').classList.toggle('ok', ok);
  $('conn-l').textContent = ok ? 'connected' : 'offline';
});

// ---------- gear menu ----------
function setMenu(open) {
  $('gear-menu').hidden = !open;
  $('gear').setAttribute('aria-expanded', String(open));
}
$('gear').onclick = (e) => { e.stopPropagation(); setMenu($('gear-menu').hidden); };
document.addEventListener('click', (e) => { if (!e.target.closest('.gear-wrap')) setMenu(false); });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  setMenu(false);
  $('set-ov').hidden = true;
  $('trk-ov').hidden = true;
});

// ---------- track settings ----------
let editingTrack = null;   // id of the track row being edited
const secs = (ms) => (ms / 1000).toFixed(1);
function renderTracks() {
  const tracks = ctx.tracks;
  const a = tracks.tracks.find((t) => t.id === tracks.activeId);
  $('trk-pill').textContent = a ? `${a.name} · ${secs(a.minLapMs)} s` : 'none · 3.0 s';
  $('trk-list').innerHTML = tracks.tracks.length ? tracks.tracks.map((t) => {
    const active = t.id === tracks.activeId;
    if (editingTrack === t.id) return `
      <div class="trk-row ${active ? 'active' : ''}" data-trk="${esc(t.id)}">
        ${thumbSlot(t)}
        <div class="trk-edit">
          <input class="e-name" maxlength="40" value="${esc(t.name)}" aria-label="track name">
          <input class="e-min" type="number" step="0.1" min="1" max="60" value="${secs(t.minLapMs)}" aria-label="minimum lap in seconds">
          <div class="acts"><button class="btn sm primary" data-save>Save</button><button class="btn sm" data-cancel>Cancel</button></div>
        </div>
      </div>`;
    return `
      <div class="trk-row pickable ${active ? 'active' : ''}" data-trk="${esc(t.id)}" data-pick tabindex="0" role="radio" aria-checked="${active}" title="${active ? 'active track' : 'click to make this the active track'}">
        ${thumbSlot(t)}
        <span class="tn">${esc(t.name)}${active ? ' <small>active</small>' : ''}</span>
        <span class="tm">min lap ${secs(t.minLapMs)} s</span>
        <div class="acts"><button class="btn sm" data-build title="Build this track's layout">✎</button><button class="btn sm" data-edit>Edit</button><button class="btn sm danger" data-rm title="remove this track">✕</button></div>
      </div>`;
  }).join('') : '<div class="trk-empty">No tracks yet. Until you add one, the minimum lap is 3.0 s.</div>';
  // draw each saved layout as an isometric icon (no background); tracks without a drawing keep an empty slot
  for (const t of tracks.tracks) {
    const svg = $('trk-list').querySelector(`[data-trk="${CSS.escape(t.id)}"] svg.trk-thumb`);
    if (svg && t.layout?.cells?.length) drawIso(svg, t.layout, { zScale: 3, pad: 4 });
  }
}
/** Slot for the track's isometric icon: always there (so the columns line up), empty without a drawing. */
function thumbSlot(t) {
  return t.layout?.cells?.length
    ? `<svg class="trk-thumb" role="img" aria-label="layout of ${esc(t.name)}" preserveAspectRatio="xMidYMid meet"></svg>`
    : '<span class="trk-thumb"></span>';
}
ctx.on('tracks', (m) => {
  // a track was added: clear the form (on an error the typed values stay so they can be fixed)
  if (m.tracks.tracks.length > ctx.tracks.tracks.length) { $('trk-name').value = ''; $('trk-min').value = ''; }
  ctx.tracks = m.tracks;
  renderTracks();
});
$('trk-open').onclick = () => { setMenu(false); editingTrack = null; renderTracks(); $('trk-ov').hidden = false; $('trk-name').focus(); };
$('trk-close').onclick = () => { $('trk-ov').hidden = true; };
$('trk-ov').addEventListener('click', (e) => { if (e.target === $('trk-ov')) $('trk-ov').hidden = true; });
$('trk-list').addEventListener('click', (e) => {
  const row = e.target.closest('.trk-row'); if (!row) return;
  const id = row.dataset.trk;
  if (e.target.closest('input')) return;   // typing in an edit row
  const t = e.target.closest('[data-build],[data-edit],[data-rm],[data-save],[data-cancel],[data-pick]'); if (!t) return;
  if ('build' in t.dataset) window.open(`/builder?track=${encodeURIComponent(id)}`);
  else if ('pick' in t.dataset) { if (id !== ctx.tracks.activeId) ctx.send({ type: 'setActiveTrack', trackId: id }); }
  else if ('edit' in t.dataset) { editingTrack = id; renderTracks(); row.parentElement.querySelector(`[data-trk="${CSS.escape(id)}"] .e-name`)?.focus(); }
  else if ('cancel' in t.dataset) { editingTrack = null; renderTracks(); }
  else if ('save' in t.dataset) {
    ctx.send({ type: 'editTrack', trackId: id, name: row.querySelector('.e-name').value, minLapMs: Math.round(Number(row.querySelector('.e-min').value) * 1000) });
    editingTrack = null;
  } else if ('rm' in t.dataset) {
    const name = ctx.tracks.tracks.find((x) => x.id === id)?.name;
    if (confirmTwice(t, `Click again to remove track "${name}"`)) ctx.send({ type: 'removeTrack', trackId: id });
  }
});
$('trk-list').addEventListener('keydown', (e) => {
  // a track row is a radio: Enter or Space makes it active
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.trk-row.pickable')) { e.preventDefault(); e.target.click(); return; }
  if (e.key === 'Enter' && e.target.closest('.trk-edit')) { e.preventDefault(); e.target.closest('.trk-row').querySelector('[data-save]').click(); }
});
$('trk-add').onsubmit = (e) => {
  e.preventDefault();
  const v = $('trk-min').value.trim();
  ctx.send({ type: 'addTrack', name: $('trk-name').value, minLapMs: v === '' ? NaN : Math.round(Number(v) * 1000) });
};

// ---------- brand settings ----------
let pendingLogo;          // undefined = keep, null = remove, string = new data URL
function openSettings() {
  const s = ctx.settings;
  $('s-name').value = s.clubName;
  $('s-tag').value = s.tagline;
  $('s-accent').value = s.accent; $('s-accent-t').value = s.accent;
  pendingLogo = undefined;
  showLogo(s.logo);
  $('s-msg').textContent = '';
  $('set-ov').hidden = false;
}
function showLogo(url) {
  $('s-logo-prev').innerHTML = url ? `<img src="${esc(url)}" alt="">` : 'no logo';
}
$('set-open').onclick = () => { setMenu(false); openSettings(); };
$('set-close').onclick = () => { $('set-ov').hidden = true; };
$('set-ov').addEventListener('click', (e) => { if (e.target === $('set-ov')) $('set-ov').hidden = true; });
$('s-accent').oninput = () => { $('s-accent-t').value = $('s-accent').value.toUpperCase(); };
$('s-accent-t').oninput = () => { if (/^#[0-9a-f]{6}$/i.test($('s-accent-t').value)) $('s-accent').value = $('s-accent-t').value; };
$('s-logo').onchange = () => {
  const f = $('s-logo').files[0]; if (!f) return;
  if (f.size > 2_000_000) { $('s-msg').textContent = 'That image is over 2 MB.'; return; }
  const rd = new FileReader();
  rd.onload = () => { pendingLogo = rd.result; showLogo(pendingLogo); };
  rd.readAsDataURL(f);
};
$('s-logo-rm').onclick = () => { pendingLogo = null; showLogo(null); };
$('set-form').onsubmit = async (e) => {
  e.preventDefault();
  $('s-msg').textContent = 'Saving…';
  const body = { clubName: $('s-name').value, tagline: $('s-tag').value, accent: $('s-accent').value };
  if (pendingLogo !== undefined) body.logo = pendingLogo;
  try {
    const r = await (await fetch('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
    if (!r.ok) throw new Error(r.error);
    $('s-msg').textContent = 'Saved. The big screen is updated.';
    pendingLogo = undefined;
  } catch (err) { $('s-msg').textContent = err.message; }
};

// ---------- start: panels first, then the connection (so every panel gets the first messages) ----------
let api;
try { await mountLayout(); } catch (e) { toast(e.message); }
api = connect({
  onState: (s) => { ctx.state = s; ctx.emit('state', s); },
  onHello: (h) => { ctx.hello = h; ctx.emit('hello', h); },
  onSettings: (s) => { ctx.settings = s; ctx.emit('settings', s); },
  onLog: (m) => ctx.emit('log', m),
  onError: (m) => ctx.emit('error', m),
  onStatus: (ok) => ctx.emit('status', ok),
  onLap: (lap) => ctx.emit('lap', lap),
  onMessage: (m) => ctx.emit(m.type, m),
});
