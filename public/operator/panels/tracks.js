// Tracks page: the list of tracks, which one is active, minimum lap, and a link to each track's layout builder.

import { esc } from '/client.js';
import { drawIso } from '/layout/track-3d.js';
import { confirmTwice } from '../ui.js';

const HTML = `
  <div class="w-head"><h2>Tracks</h2></div>
  <div class="hint" style="margin:0 0 12px">Click a track to make it active. Reads faster than its minimum lap are ignored: set it just under the fastest possible lap on that track. Changes apply from the next heat.</div>
  <div id="trk-list"></div>
  <form class="trk-add" id="trk-add">
    <div><label for="trk-name">Track name</label><input id="trk-name" maxlength="40" placeholder="Indoor A"></div>
    <div><label for="trk-min">Min lap (s)</label><input id="trk-min" type="number" step="0.1" min="1" max="60" placeholder="5.0"></div>
    <button class="btn primary sm" type="submit" style="padding:12px 14px">+ Add track</button>
  </form>`;

export const secs = (ms) => (ms / 1000).toFixed(1);

/** Slot for the track's isometric icon: always there (so the columns line up), empty without a drawing. */
function thumbSlot(t) {
  return t.layout?.cells?.length
    ? `<svg class="trk-thumb" role="img" aria-label="layout of ${esc(t.name)}" preserveAspectRatio="xMidYMid meet"></svg>`
    : '<span class="trk-thumb"></span>';
}

export default {
  id: 'tracks',
  mount(el, ctx) {
    el.innerHTML = HTML;
    const $ = (id) => el.querySelector(`#${id}`);
    let editing = null;   // id of the track row being edited

    function render() {
      const tracks = ctx.tracks;
      $('trk-list').innerHTML = tracks.tracks.length ? tracks.tracks.map((t) => {
        const active = t.id === tracks.activeId;
        if (editing === t.id) return `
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
            <div class="acts"><button class="btn sm" data-build title="Build this track's layout">✎</button><button class="btn sm" data-assembly ${t.layout?.cells?.length ? 'title="Parts list and assembly map (print or PDF)"' : 'disabled title="Draw the track first (✎)"'}>Assembly ↗</button><button class="btn sm" data-edit>Edit</button><button class="btn sm danger" data-rm ${tracks.tracks.length === 1 ? 'disabled title="keep at least one track: a race needs an active track"' : 'title="remove this track"'}>✕</button></div>
          </div>`;
      }).join('') : '<div class="trk-empty">No tracks yet. Add one: a race needs an active track. The first one you add becomes active.</div>';
      // draw each saved layout as an isometric icon (no background)
      for (const t of tracks.tracks) {
        const svg = $('trk-list').querySelector(`[data-trk="${CSS.escape(t.id)}"] svg.trk-thumb`);
        if (svg && t.layout?.cells?.length) drawIso(svg, t.layout, { zScale: 3, pad: 4 });
      }
    }

    let count = ctx.tracks.tracks.length;
    ctx.on('tracks', (m) => {
      // a track was added: clear the form (on an error the typed values stay so they can be fixed)
      if (m.tracks.tracks.length > count) { $('trk-name').value = ''; $('trk-min').value = ''; }
      count = m.tracks.tracks.length;
      render();
    });
    ctx.on('page', (id) => { if (id === 'tracks') { editing = null; render(); } });

    $('trk-list').addEventListener('click', (e) => {
      const row = e.target.closest('.trk-row'); if (!row) return;
      const id = row.dataset.trk;
      if (e.target.closest('input')) return;   // typing in an edit row
      const t = e.target.closest('[data-build],[data-assembly],[data-edit],[data-rm],[data-save],[data-cancel],[data-pick]'); if (!t) return;
      if ('build' in t.dataset) window.open(`/builder?track=${encodeURIComponent(id)}`);
      else if ('assembly' in t.dataset) window.open(`/assembly?track=${encodeURIComponent(id)}`);
      else if ('pick' in t.dataset) { if (id !== ctx.tracks.activeId) ctx.send({ type: 'setActiveTrack', trackId: id }); }
      else if ('edit' in t.dataset) { editing = id; render(); $('trk-list').querySelector(`[data-trk="${CSS.escape(id)}"] .e-name`)?.focus(); }
      else if ('cancel' in t.dataset) { editing = null; render(); }
      else if ('save' in t.dataset) {
        ctx.send({ type: 'editTrack', trackId: id, name: row.querySelector('.e-name').value, minLapMs: Math.round(Number(row.querySelector('.e-min').value) * 1000) });
        editing = null;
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
    render();
  },
};
