// Operator shell: header, side menu and pages. Everything else is a panel.
//
// The Operator is built from modules (src/server/operator.ts, GET /api/operator). A module is an item in the
// side menu with a full page (its whole set-up) and/or widgets for the dashboard. The first item, Race, is the
// dashboard: a blank canvas where the Operator places and sizes widgets (public/operator/canvas.js), kept on
// this device. Presets in public/operator/layouts/ are starting points (?layout=<name>, or "layout" in
// minirc.config.json for devices that have nothing saved yet).
//
// A panel is a module in public/operator/panels/<id>.js (or, for an extension, /ext/<extension>/<panel>.js,
// written "<extension>.<panel>") that exports { id, mount(el, ctx) } and only talks to the server through ctx.
// How panels look: docs/widgets.md.

import { connect, esc } from '/client.js';
import { toast } from '/operator/ui.js';
import { createResults } from '/operator/results.js';
import { createCanvas } from '/operator/canvas.js';

const $ = (id) => document.getElementById(id);

// ---------- ctx: what every panel gets ----------
const listeners = new Map();
let collecting = null;   // listeners a panel registers while it mounts (see mountPanel)
const ctx = {
  state: null,      // last Snapshot (docs/protocol.md)
  hello: null,      // the server's 'hello'
  settings: { clubName: 'Mini RC', tagline: 'Racing', accent: '#F5B400', logo: null },
  tracks: { activeId: null, tracks: [] },
  /** GET /api/operator: { layout, layouts, modules, pin, urls }. */
  app: null,
  /** 'operator', or 'public' on a device without the operator PIN. */
  access: null,
  /** Server time now (corrected for clock drift). */
  now: () => api.now(),
  /** Sends a command. quiet: don't clear the error line (background updates). */
  send(msg, { quiet = false } = {}) { if (!quiet) ctx.emit('send', msg); api.send(msg); },
  /** Listen to a server message type ('state', 'lap', 'tracks'…) or a local event ('results-loaded', 'send', 'status', 'page', 'app'). */
  on(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); collecting?.push([type, fn]); },
  emit(type, data) {
    for (const fn of listeners.get(type) ?? []) {
      try { fn(data); } catch (e) { console.error(`operator: ${type} listener failed`, e); }
    }
  },
  /** Shows a module's page ('race' = the dashboard). */
  openPage: (id) => openPage(id),
  results: null,
};
ctx.results = createResults(ctx);

// ---------- panels ----------
const panelUrl = (id) => (id.includes('.') ? `/ext/${id.split('.')[0]}/${id.split('.').slice(1).join('.')}.js` : `/operator/panels/${id}.js`);

// The latest of each lasting server message (state, hello, tracks, kiosk.queue…). A widget placed on the
// dashboard after they arrived gets them right away, so it doesn't start empty.
const latest = new Map();
const NOT_KEPT = new Set(['log', 'lap', 'error', 'inferred', 'results']);
function fromServer(type, data) {
  if (!NOT_KEPT.has(type)) { latest.delete(type); latest.set(type, data); }
  ctx.emit(type, data);
}

async function mountPanel(el, id) {
  el.dataset.panel = id;
  try {
    const mod = (await import(panelUrl(id))).default;
    collecting = [];
    try { mod.mount(el, ctx); } finally {
      const added = collecting; collecting = null;
      for (const [type, fn] of added) {
        if (!latest.has(type)) continue;
        try { fn(latest.get(type)); } catch (e) { console.error(`panel ${id}: ${type}`, e); }
      }
    }
  } catch (e) {
    el.innerHTML = `<div class="empty">Panel "${esc(id)}" could not load.</div>`;
    console.error(`panel ${id}`, e);
  }
}

// ---------- dashboard: a canvas of widgets the Operator places and sizes (operator/canvas.js) ----------
let canvas = null;
async function mountDashboard() {
  canvas = createCanvas({
    root: $('layout'),
    bar: $('edit-bar'),
    ctx,
    onEditing: (on) => document.body.classList.toggle('editing', on),
    widgets: ctx.app.modules.flatMap((m) => m.widgets ?? []),
    presets: ctx.app.layouts,
    start: ctx.app.layout,          // Desktop, or "layout" in minirc.config.json
    mountPanel,
  });
  await canvas.ready;
}
$('hdr-edit').onclick = () => canvas?.edit(true);

// ---------- pages (one per module with a page) ----------
async function mountPages() {
  const jobs = [];
  for (const m of ctx.app.modules.filter((m) => m.page)) {
    const page = document.createElement('section');
    page.className = 'page';
    page.dataset.page = m.id;
    page.hidden = true;
    $('pages').append(page);
    const el = document.createElement('div');
    page.append(el);
    jobs.push(mountPanel(el, m.page));
  }
  await Promise.all(jobs);
}

let current = 'race';
function openPage(id) {
  if (id !== 'race' && !document.querySelector(`.page[data-page="${CSS.escape(id)}"]`)) id = 'race';
  current = id;
  $('layout').hidden = id !== 'race';
  // the pencil edits the dashboard, so it shows only there (and not on phones, where the canvas can't be edited)
  $('hdr-edit').hidden = id !== 'race' || matchMedia('(max-width: 900px)').matches;
  if (id !== 'race' && canvas?.editing) canvas.edit(false);
  for (const p of document.querySelectorAll('.page')) p.hidden = p.dataset.page !== id;
  for (const b of document.querySelectorAll('#nav button')) {
    const on = b.dataset.module === id;
    b.classList.toggle('current', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  history.replaceState(null, '', id === 'race' ? location.pathname + location.search : `#${id}`);
  setMenu(false);
  window.scrollTo(0, 0);
  ctx.emit('page', id);
}

// ---------- side menu (hamburger; the whole screen slides right) ----------
function buildMenu() {
  const items = ctx.app.modules.filter((m) => m.id === 'race' || m.page);
  $('nav').innerHTML = items.map((m) => `<button type="button" data-module="${esc(m.id)}">${esc(m.label)}${m.hint ? `<small>${esc(m.hint)}</small>` : ''}</button>`).join('');
}
// a link to /operator#cars (or Back in the browser) opens that page
window.addEventListener('hashchange', () => { if (ctx.app) openPage(location.hash.slice(1) || 'race'); });
$('nav').addEventListener('click', (e) => { const b = e.target.closest('button[data-module]'); if (b) openPage(b.dataset.module); });
function setMenu(open) {
  document.body.classList.toggle('menu-open', open);
  $('burger').setAttribute('aria-expanded', String(open));
  $('drawer').inert = !open;
  if (open) $('nav').querySelector('button.current, button')?.focus();
}
$('burger').onclick = () => setMenu(!document.body.classList.contains('menu-open'));
$('drawer-close').onclick = () => setMenu(false);
$('drawer-bg').onclick = () => setMenu(false);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });

// ---------- header ----------
const PHASES = { idle: 'idle', grid: 'grid', countdown: 'countdown', running: 'racing', finishing: 'flag out', finished: 'finished' };
const secs = (ms) => (ms / 1000).toFixed(1);
function renderTitle() {
  $('club-title').innerHTML = `${esc(ctx.settings.clubName)} <span>${esc(ctx.settings.tagline)}</span><small>operator</small>`;
  document.title = `${ctx.settings.clubName} operator`;
}
ctx.on('state', (s) => { $('phase').textContent = PHASES[s.phase] ?? s.phase; });
ctx.on('hello', (h) => { $('src').textContent = h.source; });
ctx.on('settings', renderTitle);
ctx.on('tracks', (m) => {
  ctx.tracks = m.tracks;
  const a = m.tracks.tracks.find((t) => t.id === m.tracks.activeId);
  $('trk-pill').textContent = a ? `${a.name} (${secs(a.minLapMs)} s)` : 'none: add one';
});
ctx.on('error', toast);
ctx.on('status', (ok) => {
  $('conn').classList.toggle('ok', ok);
  $('conn-l').textContent = ok ? 'connected' : 'offline';
});
ctx.on('access', (m) => {
  ctx.access = m.level;
  $('view-only').hidden = m.level === 'operator';
});
// registering a transponder started elsewhere (another tablet): say so, wherever this screen is
ctx.on('registering', (m) => { if (m.carId && current !== 'cars') toast(`Registering car ${ctx.state?.cars.find((c) => c.id === m.carId)?.number ?? m.carId}: pass it over the loop (Cars page)`); });

// ---------- start: panels first, then the connection (so every panel gets the first messages) ----------
let api;
try {
  ctx.app = await (await fetch('/api/operator')).json();
  await Promise.all([mountDashboard(), mountPages()]);
  buildMenu();
  ctx.emit('app', ctx.app);
  openPage(location.hash.slice(1) || 'race');
} catch (e) { toast(e.message); }
setMenu(false);
api = connect({
  onState: (s) => { ctx.state = s; fromServer('state', s); },
  onHello: (h) => { ctx.hello = h; fromServer('hello', h); },
  onSettings: (s) => { ctx.settings = s; fromServer('settings', s); },
  onLog: (m) => fromServer('log', m),
  onError: (m) => fromServer('error', m),
  onStatus: (ok) => fromServer('status', ok),
  onLap: (lap) => fromServer('lap', lap),
  onMessage: (m) => fromServer(m.type, m),
});
