// Track Lab: tune the 3D (WebGL) track render with sliders, on a saved track or a sample. Each module system has its
// own complete set (camera, lights, effects, material): the sliders show and change the selected system's set,
// then "Use in app" (saved with the club settings; the track builder's 3D view uses it) or copy the settings.
import { connect } from '/client.js';
import { createTrackView } from '/layout/track-webgl.js';
import { BRANDS, validateLayout, finishSpots } from '/layout/track-layout.js';
import { RENDER_SPEC, MATERIAL_SPEC, DEFAULT_RENDER, cleanRender } from '/layout/render-settings.js';

const $ = (id) => document.getElementById(id);

// sample tracks (closed loops drawn as a path of squares), so the lab works before any track is drawn
function sample(name, brand, path) {
  const links = path.map((p, i) => [...p, ...path[(i + 1) % path.length]]).filter(([a, b, c, d]) => Math.abs(a - c) + Math.abs(b - d) === 1);
  const layout = validateLayout({ brand, cols: 12, rows: 12, cells: path, links, finish: null });
  const s = finishSpots(layout)[0];
  if (s) layout.finish = { ...s, dir: 1 };
  return { id: `sample-${brand}`, name, layout };
}
const SAMPLES = [
  sample('Club ring (sample)', 'endotrax', [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [5, 1], [5, 2], [4, 2], [3, 2], [3, 1], [2, 1], [2, 2], [1, 2], [0, 2], [0, 1]]),
  sample('Kyosho kit (sample)', 'kyosho', [[0, 0], [1, 0], [2, 0], [3, 0], [3, 1], [3, 2], [2, 2], [2, 1], [1, 1], [0, 1]]),
];

let saved = [];                              // tracks with a drawing, from the server
let current = SAMPLES[0];
let brand = current.layout.brand;
let S = cleanRender(null);                   // { endotrax: {...}, kyosho: {...} }
let appLook = null;                          // what the app uses now (from the server)
let loadedApp = false;

const view = createTrackView($('stage'), S);
view.start();
const layoutNow = () => ({ ...current.layout, brand });
const show = () => { view.setLayout(layoutNow()); if ($('modes')) syncMode(); };

// ---------- track and modules ----------
function fillTracks() {
  const all = [...saved, ...SAMPLES];
  $('track').replaceChildren(...all.map((t) => Object.assign(document.createElement('option'), { value: t.id, textContent: t.name, selected: t.id === current.id })));
}
$('track').onchange = () => {
  current = [...saved, ...SAMPLES].find((t) => t.id === $('track').value) ?? SAMPLES[0];
  brand = current.layout.brand;
  syncBrand(); show();
};
$('brands').replaceChildren(...Object.entries(BRANDS).map(([id, b]) => {
  const btn = Object.assign(document.createElement('button'), { textContent: b.name });
  btn.dataset.brand = id;
  btn.onclick = () => { brand = id; syncBrand(); show(); };
  return btn;
}));
function syncBrand() {
  for (const b of $('brands').children) b.classList.toggle('on', b.dataset.brand === brand);
  $('mat-brand').textContent = BRANDS[brand].name;
  $('for-brand').textContent = BRANDS[brand].name;
  refreshers.forEach((f) => f());          // every slider now shows this system's set
  buildMaterials();
}

// ---------- sliders (scene settings by group, then the module's material) ----------
function slider(parent, spec, get, set) {
  const row = document.createElement('label');
  row.className = 'sl';
  const name = Object.assign(document.createElement('span'), { textContent: spec.label + (spec.unit ? ` (${spec.unit})` : ''), title: spec.label });
  const range = Object.assign(document.createElement('input'), { type: 'range', min: spec.min, max: spec.max, step: spec.step, value: get() });
  const num = Object.assign(document.createElement('input'), { type: 'number', min: spec.min, max: spec.max, step: spec.step, value: get() });
  range.setAttribute('aria-label', spec.label);
  num.setAttribute('aria-label', `${spec.label} value`);
  const put = (v) => { set(Number(v)); range.value = num.value = get(); };
  range.oninput = () => put(range.value);
  num.onchange = () => put(num.value);
  row.append(name, range, num);
  parent.append(row);
  return () => { range.value = num.value = get(); };
}
const refreshers = [];
function apply() { view.setSettings(S); }
/** Change one setting of the selected module system only. */
function setKey(key, v) { S = cleanRender({ ...S, [brand]: { ...S[brand], [key]: v } }); apply(); }
function buildGroups() {
  const root = $('groups');
  root.replaceChildren();
  refreshers.length = 0;
  let group = null, box = null;
  for (const spec of RENDER_SPEC) {
    if (spec.group !== group) {
      group = spec.group;
      root.append(Object.assign(document.createElement('h2'), { textContent: group }));
      box = document.createElement('div');
      box.dataset.group = group;
      root.append(box);
    }
    if (spec.toggle) {
      const row = Object.assign(document.createElement('label'), { className: 'ck' });
      const box1 = Object.assign(document.createElement('input'), { type: 'checkbox' });
      const sync = () => { box1.checked = !!S[brand][spec.key]; };
      box1.onchange = () => setKey(spec.key, box1.checked ? 1 : 0);
      sync(); refreshers.push(sync);
      row.append(box1, spec.label); box.append(row);
      continue;
    }
    refreshers.push(slider(box, spec, () => S[brand][spec.key], (v) => setKey(spec.key, v)));
  }
}
function buildMaterials() {
  const root = $('materials');
  root.replaceChildren();
  for (const spec of MATERIAL_SPEC) {
    slider(root, spec, () => S[brand][spec.key], (v) => setKey(spec.key, v));
  }
}
function setAll(next) {
  S = cleanRender(next);
  refreshers.forEach((f) => f());
  buildMaterials();
  apply();
}

// ---------- camera mode (spin, or fly along the racing line) ----------
const GROUP_MODE = { 'Camera': 'spin', 'Animation': 'spin', 'Fly low (heat opening)': 'low', 'Fly high (results)': 'high' };
function syncMode() {
  const m = view.mode();
  for (const b of $('modes').children) b.classList.toggle('on', b.dataset.mode === m);
  // the camera settings of the other modes are shown dimmed
  for (const h of $('groups').querySelectorAll('h2')) {
    const owner = GROUP_MODE[h.textContent];
    const dim = !!owner && owner !== m;
    h.classList.toggle('dim', dim);
    h.nextElementSibling.classList.toggle('dim', dim);
  }
  $('fly-note').textContent = m !== 'spin' && !view.canFly() ? 'This drawing isn\'t a loop that can be followed: spinning instead.' : '';
}
for (const b of $('modes').children) b.onclick = () => { view.setMode(b.dataset.mode); syncMode(); };

// ---------- background and export ----------
for (const b of $('grounds').children) b.onclick = () => {
  $('stage').style.background = b.dataset.bg;
  view.refreshBackground();
  for (const x of $('grounds').children) x.classList.toggle('on', x === b);
};
let msgTimer;
const say = (m) => { $('msg').textContent = m; clearTimeout(msgTimer); msgTimer = setTimeout(() => { $('msg').textContent = ''; }, 5000); };
$('b-copy').onclick = async () => {
  const text = JSON.stringify(S, null, 2);
  try { await navigator.clipboard.writeText(text); say('Settings copied.'); }
  catch { say('Copy failed: select and copy from the console.'); console.log(text); }
};
$('b-png').onclick = () => {
  const a = Object.assign(document.createElement('a'), { href: view.snapshot(), download: `track-${brand}.png` });
  a.click();
};
$('b-apply').onclick = async () => {
  try {
    const r = await (await fetch('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ render: S }) })).json();
    if (!r.ok) throw new Error(r.error);
    appLook = r.settings.render;
    say('Saved, both systems. The track builder\'s 3D view now uses these looks.');
  } catch (e) { say(`Not saved: ${e.message}`); }
};
$('b-app').onclick = () => {
  setAll({ ...S, [brand]: cleanRender(appLook)[brand] });
  say(`${BRANDS[brand].name}: back to the look the app uses.`);
};
$('b-defaults').onclick = () => {
  setAll({ ...S, [brand]: DEFAULT_RENDER[brand] });
  say(`${BRANDS[brand].name}: defaults restored (not saved yet).`);
};

// ---------- server: saved tracks and the app's current look ----------
connect({
  onSettings: (st) => {
    appLook = st?.render ?? null;
    if (!loadedApp) { loadedApp = true; setAll(appLook); }      // start from what the app uses
  },
  onMessage: (m) => {
    if (m.type !== 'tracks') return;
    saved = m.tracks.tracks.filter((t) => t.layout?.cells?.length).map((t) => ({ id: t.id, name: t.name, layout: t.layout }));
    const want = new URLSearchParams(location.search).get('track');
    if (want && saved.some((t) => t.id === want) && current.id !== want) { current = saved.find((t) => t.id === want); brand = current.layout.brand; syncBrand(); show(); }
    fillTracks();
  },
});

buildGroups();
syncBrand();
syncMode();
fillTracks();
show();
