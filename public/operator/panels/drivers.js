// Drivers page: import a CSV of enrolled drivers, see the event roster, sit drivers out, start a new event.

import { esc } from '/client.js';
import { confirmTwice } from '../ui.js';

const CSS = `
  .dr .tools { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; margin-bottom: 8px; }
  .dr .tools input[type=search] { flex: 0 1 280px; padding: 9px 12px; font-size: 14px; }
  .dr .result { font-size: 14px; margin: 0 0 16px; }
  .dr .result ul { margin: 6px 0 0 18px; color: var(--warn); }
  .dr .d { display: grid; grid-template-columns: 14px minmax(0, 1fr) 90px 170px; gap: 12px; align-items: center; padding: 10px 0; border-top: 1px solid var(--line); }
  .dr .d b { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dr .d small { display: block; font-size: 13px; color: var(--fg-60); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dr .d.out .who { opacity: .45; }
  .dr .d .acts { display: flex; gap: 6px; justify-content: flex-end; }
`;

const HTML = `
  <div class="dr">
    <div class="w-head">
      <h2>Drivers <span class="sub" id="total">0</span></h2>
      <div class="w-actions"><button class="btn sm danger" id="clear" title="empty the roster for a new event">New event</button></div>
    </div>
    <div id="warn"></div>
    <div class="btns" style="margin-top:0"><label class="btn primary" style="margin:0">Import CSV…<input type="file" id="file" accept=".csv,text/csv" hidden></label></div>
    <div class="hint" style="margin-bottom:16px">LiveTime column names. Importing again adds new drivers and updates the others; nobody is removed. Contact details in the file are not kept.</div>
    <div class="result" id="result" role="status"></div>
    <div class="tools"><input id="q" type="search" placeholder="Search name or registration number" aria-label="search drivers"><span class="hint" id="when"></span></div>
    <div id="list"></div>
  </div>`;

/** The file as text: UTF-8, or what Windows programs write otherwise. */
async function readText(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return new TextDecoder('windows-1252').decode(bytes); }
}

export default {
  id: 'drivers',
  mount(el, ctx) {
    el.innerHTML = `<style>${CSS}</style>${HTML}`;
    const $ = (id) => el.querySelector(`#${id}`);
    let drivers = [];
    let shown = '';

    function renderList() {
      const q = $('q').value.trim().toLowerCase();
      const found = drivers.filter((d) => !q || [d.label, `${d.firstName} ${d.lastName}`, d.reg].some((v) => v.toLowerCase().includes(q)));
      $('total').textContent = drivers.length;
      $('clear').disabled = !drivers.length;
      $('list').innerHTML = found.length ? found.map((d) => {
        const races = d.classes.reduce((n, c) => n + c.races, 0);
        const info = [d.classes.map((c) => c.name).filter(Boolean).join(', '), d.country, d.reg].filter(Boolean).join(', ');
        return `<div class="d ${d.active ? '' : 'out'}" data-reg="${esc(d.reg)}">
          <span class="sw" style="background:${esc(d.color ?? 'transparent')}" title="preferred colour"></span>
          <span class="who"><b>${esc(d.label)}</b><small>${esc(info)}</small></span>
          <small>${races} ${races === 1 ? 'race' : 'races'}</small>
          <span class="acts"><button class="btn sm" data-a="active">${d.active ? 'Sit out' : 'Return'}</button><button class="btn sm danger" data-a="remove" title="remove from this event">✕</button></span>
        </div>`;
      }).join('') : `<div class="empty">${q ? 'No one matches that search.' : 'No drivers yet. Import a CSV.'}</div>`;
    }

    $('file').onchange = async () => {
      const file = $('file').files[0];
      $('file').value = '';
      if (!file) return;
      $('result').textContent = 'Importing…';
      try {
        if (file.size > 2_000_000) throw new Error('That file is too big to be a driver list.');
        const res = await fetch('/api/drivers/import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ csv: await readText(file) }) });
        const r = await res.json();
        if (!r.ok) throw new Error(r.error);
        $('result').innerHTML = `${r.added} new, ${r.updated} updated, ${r.unchanged} unchanged.${r.problems.length ? `<ul>${r.problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}`;
      } catch (e) {
        $('result').innerHTML = `<span class="err">Nothing imported: ${esc(e.message)}</span>`;
      }
    };
    $('q').addEventListener('input', renderList);
    $('list').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-a]'); if (!b) return;
      const reg = b.closest('.d').dataset.reg;
      const d = drivers.find((x) => x.reg === reg); if (!d) return;
      if (b.dataset.a === 'active') ctx.send({ type: 'drivers.setActive', reg, active: !d.active });
      else if (confirmTwice(b, `Click again to remove ${d.label}`)) ctx.send({ type: 'drivers.remove', reg });
    });
    $('clear').onclick = () => {
      if (confirmTwice($('clear'), 'Click again to empty the roster for a new event')) { ctx.send({ type: 'drivers.clear' }); $('result').textContent = ''; }
    };

    ctx.on('drivers', (m) => {
      drivers = m.drivers;
      $('when').textContent = m.importedAt ? `Last import ${new Date(m.importedAt).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : '';
      // a heat starting doesn't change the roster: don't redraw under the operator's pointer
      const key = JSON.stringify(drivers);
      if (key !== shown) { shown = key; renderList(); }
    });
    ctx.on('app', (app) => { $('warn').innerHTML = app.pin ? '' : '<div class="hint" style="margin:0 0 16px">No operator PIN: anyone on this network who opens the Operator can see the roster.</div>'; });
    if (ctx.app) $('warn').innerHTML = ctx.app.pin ? '' : '<div class="hint" style="margin:0 0 16px">No operator PIN: anyone on this network who opens the Operator can see the roster.</div>';
    renderList();
  },
};
