// The dashboard: a blank canvas where the Operator places and sizes widgets.
//   Edit (the pencil in the header) → add widgets, drag them to move, drag the corner to resize, ✕ to take one off.
//   A 12-column grid; widgets snap to it and push each other out of the way (grid maths in grid.js).
//   Kept on this device (localStorage). Presets (public/operator/layouts/*.json) are a starting point.
// Below 900 px wide the widgets stack in reading order and the canvas can't be edited.

import { esc } from '/client.js';
import { COLS, place, add, remove, clean, compact } from '/operator/grid.js';

const KEY = 'minirc.dashboard';
const CURRENT_KEY = 'minirc.dashboard.layout';
const ROW = 20;   // px per grid row (must match .canvas in widgets.css)
const GAP = 16;   // px between cells (must match .canvas in widgets.css)

/**
 * root: element to draw into. widgets: [{ id, label, size?: { w, h } }] that may be placed.
 * presets: built-in layouts [{ id, label }] (the first is the default). start: the layout a device with nothing of
 * its own starts with. ctx: the Operator's ctx (saved layouts arrive as 'dashboards'; saving sends commands).
 * mountPanel(el, id): mounts a panel into an element.
 */
export function createCanvas({ root, bar, ctx, widgets, presets, start, mountPanel, onEditing = () => {} }) {
  const known = new Map(widgets.map((w) => [w.id, w]));
  let boxes = [];
  let editing = false;
  let saved = [];          // layouts saved on the race computer: [{ id, label, widgets }]
  let current = null;      // id of the layout last loaded or saved here (shown in the Layout picker)
  let naming = false;      // the "Save layout" name field is open
  let pendingSave = null;  // name just saved: becomes `current` when the server confirms
  const els = new Map();   // widget id → its <article>, mounted once

  root.innerHTML = `
    <div class="canvas-empty" id="cv-empty" hidden></div>
    <div class="canvas" id="cv"></div>`;
  const $ = (id) => root.querySelector(`#${id}`);
  const grid = $('cv');

  // ---------- storage ----------
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(boxes.map(({ id, x, y, w, h }) => ({ id, x, y, w, h })))); } catch {} };
  const usable = (list) => compact(clean(list).filter((b) => known.has(b.id)));   // drops widgets of extensions that are off, and closes their gaps
  async function preset(id) {
    const mine = saved.find((l) => l.id === id);
    if (mine) return usable(mine.widgets);
    if (!/^[\w-]+$/.test(id ?? '')) return null;
    try { const r = await fetch(`/operator/layouts/${id}.json`); if (r.ok) return usable((await r.json()).widgets); } catch {}
    return null;
  }

  // ---------- drawing ----------
  function ensure(id) {
    if (els.has(id)) return els.get(id);
    const el = document.createElement('article');
    el.className = 'widget';
    el.dataset.widget = id;
    const body = document.createElement('div');
    body.className = 'w-body';
    el.append(body);
    els.set(id, el);
    mountPanel(body, id);
    return el;
  }
  function draw() {
    for (const [id, el] of els) if (!boxes.some((b) => b.id === id)) { el.remove(); els.delete(id); }
    const order = [...boxes].sort((a, b) => a.y - b.y || a.x - b.x);
    order.forEach((b, i) => {
      const el = ensure(b.id);
      el.style.gridColumn = `${b.x + 1} / span ${b.w}`;
      el.style.gridRow = `${b.y + 1} / span ${b.h}`;
      el.style.order = String(i);   // reading order when stacked on a narrow screen
      if (el.parentElement !== grid) grid.append(el);
      if (!editing) el.querySelector('.w-edit')?.remove();
      else if (!el.querySelector('.w-edit')) {
        const label = known.get(b.id)?.label ?? b.id;
        el.insertAdjacentHTML('beforeend', `<div class="w-edit" data-move title="Drag to move">
          <button type="button" class="w-x" data-x title="Take ${esc(label)} off the dashboard" aria-label="Remove ${esc(label)}">✕</button>
          <span class="w-resize" data-resize title="Drag to resize"></span></div>`);
      }
    });
    grid.classList.toggle('editing', editing);
    // rows the canvas needs, plus room to drop below the last widget while editing
    const bottom = boxes.reduce((m, b) => Math.max(m, b.y + b.h), 0);
    grid.style.minHeight = editing ? `${(bottom + 8) * (ROW + GAP)}px` : '';
    drawBar();
    $('cv-empty').hidden = boxes.length > 0 || editing;
    $('cv-empty').innerHTML = `<p>Your dashboard is empty.</p>
      <div class="btns"><button class="btn primary" data-edit>Add widgets</button>${[...presets, ...saved].map((p) => `<button class="btn" data-preset="${esc(p.id)}">Start from ${esc(p.label)}</button>`).join('')}</div>`;
  }
  function drawBar() {
    const free = widgets.filter((w) => !boxes.some((b) => b.id === w.id));
    bar.hidden = !editing;
    bar.innerHTML = editing ? `
      <div class="cv-add">
        <span class="cv-t">Add</span>
        ${free.length ? free.map((w) => `<button class="btn sm" data-add="${esc(w.id)}">+ ${esc(w.label)}</button>`).join('') : '<span class="hint">Every widget is on the dashboard.</span>'}
      </div>
      ${naming ? `
      <form class="cv-tools" data-save-form>
        <span class="cv-t">Save as</span>
        <input data-name maxlength="40" placeholder="Layout name" aria-label="layout name" value="${esc(saved.find((l) => l.id === current)?.label ?? '')}">
        <button type="submit" class="btn sm primary">OK</button>
        <button type="button" class="btn sm" data-save-cancel>Cancel</button>
      </form>` : `
      <div class="cv-tools">
        <span class="cv-t">Layout</span>
        <select data-layout aria-label="Load a layout">
          ${current ? '' : '<option value="" selected>Unsaved</option>'}
          <optgroup label="Built-in">${presets.map((p, i) => `<option value="${esc(p.id)}" ${p.id === current ? 'selected' : ''}>${esc(p.label)}${i === 0 ? ' (default)' : ''}</option>`).join('')}</optgroup>
          ${saved.length ? `<optgroup label="Saved">${saved.map((l) => `<option value="${esc(l.id)}" ${l.id === current ? 'selected' : ''}>${esc(l.label)}</option>`).join('')}</optgroup>` : ''}
        </select>
        <button class="btn sm" data-save ${boxes.length ? '' : 'disabled'} title="Save this arrangement under a name, for every device">Save layout</button>
        ${saved.some((l) => l.id === current) ? '<button class="btn sm danger" data-del title="Delete this saved layout">Delete</button>' : ''}
        <button class="btn sm" data-clear ${boxes.length ? '' : 'disabled'}>Clear</button>
        <button class="btn sm primary" data-done>Done</button>
      </div>`}`
      : '';
  }

  // ---------- editing ----------
  function setEditing(on) {
    editing = on && !narrow();
    draw();
    onEditing(editing);
  }
  const narrow = () => matchMedia('(max-width: 900px)').matches;
  async function usePreset(id) {
    const list = await preset(id);
    if (list) { boxes = list; setCurrent(id); save(); draw(); }
  }
  function setCurrent(id) {
    current = id;
    try { if (id) localStorage.setItem(CURRENT_KEY, id); else localStorage.removeItem(CURRENT_KEY); } catch {}
  }
  const onClick = (e) => {
    const t = e.target.closest('[data-edit],[data-done],[data-add],[data-x],[data-clear],[data-preset],[data-save],[data-save-cancel],[data-del]');
    if (!t) return;
    if ('edit' in t.dataset) setEditing(true);
    else if ('done' in t.dataset) setEditing(false);
    else if ('add' in t.dataset) { const w = known.get(t.dataset.add); boxes = add(boxes, w.id, w.size); save(); draw(); ensure(w.id).scrollIntoView({ block: 'nearest' }); }
    else if ('x' in t.dataset) { boxes = remove(boxes, t.closest('.widget').dataset.widget); save(); draw(); }
    else if ('clear' in t.dataset) { boxes = []; setCurrent(null); save(); draw(); }
    else if ('save' in t.dataset) { naming = true; draw(); bar.querySelector('[data-name]')?.select(); }
    else if ('saveCancel' in t.dataset) { naming = false; draw(); }
    else if ('del' in t.dataset) {
      const l = saved.find((x) => x.id === current);
      if (!l) return;
      if (t.dataset.armed) ctx.send({ type: 'removeDashboard', id: l.id });
      else { t.dataset.armed = '1'; t.textContent = `Delete "${l.label}"?`; setTimeout(() => { if (t.isConnected) { delete t.dataset.armed; t.textContent = 'Delete'; } }, 3000); }
    }
    else if ('preset' in t.dataset) usePreset(t.dataset.preset);
  };
  root.addEventListener('click', onClick);
  bar.addEventListener('click', onClick);
  bar.addEventListener('change', (e) => {
    if (e.target.matches('[data-layout]') && e.target.value) usePreset(e.target.value);
  });
  bar.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = bar.querySelector('[data-name]').value.trim();
    if (!name) return;
    pendingSave = name.toLowerCase();
    ctx.send({ type: 'saveDashboard', name, widgets: boxes.map(({ id, x, y, w, h }) => ({ id, x, y, w, h })) });
    naming = false;
    draw();
  });
  // saved layouts (on the race computer); after a save, the saved one becomes this device's current layout
  ctx.on('dashboards', (m) => {
    saved = m.layouts ?? [];
    if (pendingSave) { const l = saved.find((x) => x.label.toLowerCase() === pendingSave); if (l) setCurrent(l.id); pendingSave = null; }
    if (current && !presets.some((p) => p.id === current) && !saved.some((l) => l.id === current)) setCurrent(null);   // deleted
    draw();
  });

  // drag to move (anywhere on the widget) or resize (the corner), snapping to the grid
  grid.addEventListener('pointerdown', (e) => {
    if (!editing || e.button !== 0 || e.target.closest('[data-x]')) return;
    const handle = e.target.closest('[data-move],[data-resize]');
    if (!handle) return;
    e.preventDefault();
    const id = handle.closest('.widget').dataset.widget;
    const mode = 'resize' in e.target.dataset ? 'resize' : 'move';
    const startBoxes = boxes.map((b) => ({ ...b }));
    const b0 = startBoxes.find((b) => b.id === id);
    const colStep = (grid.clientWidth + GAP) / COLS, rowStep = ROW + GAP;
    const x0 = e.clientX, y0 = e.clientY;
    const el = els.get(id);
    el.classList.add('dragging');
    const onMove = (ev) => {
      const dc = Math.round((ev.clientX - x0) / colStep), dr = Math.round((ev.clientY - y0) / rowStep);
      const patch = mode === 'move' ? { x: b0.x + dc, y: b0.y + dr } : { w: b0.w + dc, h: b0.h + dr };
      boxes = place(startBoxes, id, patch);
      draw();
    };
    const onUp = () => {
      removeEventListener('pointermove', onMove);
      removeEventListener('pointerup', onUp);
      removeEventListener('pointercancel', onUp);
      el.classList.remove('dragging');
      boxes = compact(boxes);   // the dropped widget floats up too
      save();
      draw();
    };
    addEventListener('pointermove', onMove);
    addEventListener('pointerup', onUp);
    addEventListener('pointercancel', onUp);
  });
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !editing) return;
    if (naming) { naming = false; draw(); } else setEditing(false);
  });
  matchMedia('(max-width: 900px)').addEventListener('change', () => { if (editing) setEditing(false); });

  // ---------- start: this device's dashboard, else a preset if one is asked for, else blank ----------
  const ready = (async () => {
    let mine = null;
    try { mine = JSON.parse(localStorage.getItem(KEY) ?? 'null'); current = localStorage.getItem(CURRENT_KEY); } catch {}
    const asked = new URLSearchParams(location.search).get('layout');
    if (asked) boxes = (await preset(asked)) ?? [];
    else if (mine) boxes = usable(mine);
    else if (start) { boxes = (await preset(start)) ?? []; setCurrent(start); }
    draw();
  })();
  /** edit(on): turn editing on or off (the header's pencil). */
  return { ready, edit: setEditing, get editing() { return editing; } };
}
