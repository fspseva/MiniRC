// Active track (widget): the drawing of the track in use (as built in the Track builder), its minimum lap, and a
// quick switch. The drawing scales to the space the widget has. Settings are on the Tracks page.

import { esc } from '/client.js';
import { drawIso } from '/layout/track-3d.js';

const CSS = `
  .at { display: flex; flex-direction: column; height: 100%; }
  .at-pic { flex: 1 1 auto; min-height: 90px; display: grid; place-items: center; margin-bottom: 12px; }
  .at-pic svg { width: 100%; height: 100%; max-height: 420px; display: block; }
  .at-pic .empty { text-align: center; }
  .at-pic .empty a { color: var(--fg); }
`;

export default {
  id: 'active-track',
  mount(el, ctx) {
    el.innerHTML = `<style>${CSS}</style>
      <div class="at">
        <header class="w-head"><h2>Track</h2><div class="w-actions"><button class="btn sm" id="manage">Manage</button></div></header>
        <div class="at-pic" id="pic"></div>
        <select id="pick" aria-label="active track"></select>
        <div class="hint" id="min"></div>
      </div>`;
    const $ = (id) => el.querySelector(`#${id}`);
    let drawn = '';

    function render() {
      const { tracks, activeId } = ctx.tracks;
      $('pick').innerHTML = tracks.length ? tracks.map((t) => `<option value="${esc(t.id)}" ${t.id === activeId ? 'selected' : ''}>${esc(t.name)}</option>`).join('') : '<option>No tracks yet</option>';
      $('pick').disabled = !tracks.length;
      const a = tracks.find((t) => t.id === activeId);
      $('min').textContent = `Minimum lap ${((a?.minLapMs ?? 3000) / 1000).toFixed(1)} s, applies from the next heat`;
      // the drawing: redrawn only when the track or its layout changes
      const key = JSON.stringify([a?.id, a?.layout]);
      if (key === drawn) return;
      drawn = key;
      if (a?.layout?.cells?.length) {
        $('pic').innerHTML = `<svg role="img" aria-label="layout of ${esc(a.name)}" preserveAspectRatio="xMidYMid meet"></svg>`;
        drawIso($('pic').firstChild, a.layout, { zScale: 3, pad: 6 });
      } else {
        $('pic').innerHTML = a
          ? `<div class="empty">No drawing of ${esc(a.name)} yet.<br><a href="/builder?track=${encodeURIComponent(a.id)}" target="_blank" rel="noopener">Build its layout ↗</a></div>`
          : '<div class="empty">No tracks yet.</div>';
      }
    }
    $('pick').onchange = () => ctx.send({ type: 'setActiveTrack', trackId: $('pick').value });
    $('manage').onclick = () => ctx.openPage('tracks');
    ctx.on('tracks', render);
    render();
  },
};
