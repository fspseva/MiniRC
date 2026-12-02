// Kiosk page in the Operator menu: the kiosk's setup (left) and every sign-up, filtered and searchable (right).

import { esc } from '/client.js';
import { confirmTwice } from '/operator/ui.js';

const CSS = `
  /* two columns: setup on the left, the full list on the right */
  .page[data-page="kiosk"] { max-width: none; }
  .kq { display: grid; grid-template-columns: minmax(300px, 380px) minmax(0, 1fr); gap: 32px; align-items: start; }
  @media (max-width: 900px) { .kq { grid-template-columns: 1fr; } }
  .kq .set-col { border-right: 1px solid var(--fg-12); padding-right: 32px; }
  @media (max-width: 900px) { .kq .set-col { border-right: 0; padding-right: 0; } }
  .kq .warn { border: 1px solid var(--warn); color: var(--warn); padding: 12px 14px; margin-bottom: 16px; font-size: 14px; line-height: 1.4; }
  .kq .link { font-size: 14px; color: var(--fg-60); margin-bottom: 20px; line-height: 1.5; }
  .kq .link code { display: block; color: var(--fg); font-size: 14px; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .kq textarea { min-height: 120px; font-size: 14px; line-height: 1.4; resize: vertical; }
  .kq .chk { display: flex; gap: 10px; align-items: center; text-transform: none; letter-spacing: 0; font-size: 14px; color: var(--fg); margin: 4px 0 16px; }
  .kq .chk input { width: 18px; height: 18px; accent-color: var(--accent); }
  /* list: filter tabs, search, rows */
  .kq .tools { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; margin-bottom: 8px; }
  .kq .tools .seg { flex: 1 1 360px; }
  .kq .tools .seg button b { margin-left: 6px; font-weight: 700; }
  .kq .tools input { flex: 0 1 240px; padding: 9px 12px; font-size: 14px; }
  .kq .p { display: grid; grid-template-columns: 30px minmax(0, 1fr) 70px 260px; gap: 12px; align-items: center; padding: 10px 0; border-top: 1px solid var(--fg-12); }
  .kq .p .n { color: var(--fg-35); font-variant-numeric: tabular-nums; }
  .kq .p .who { min-width: 0; }
  .kq .p b { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .kq .p .c { display: block; font-size: 13px; color: var(--fg-60); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 2px; }
  .kq .p .c a { color: var(--fg); }
  .kq .p .st { margin-left: 8px; font-size: 10px; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; color: var(--fg-60); }
  .kq .p .st.called { color: var(--accent); }
  .kq .p .st.raced { color: var(--ok); }
  .kq .p .t { font-size: 12px; color: var(--fg-35); text-align: right; }
  .kq .p .acts { display: flex; gap: 6px; justify-content: flex-end; }
`;

const HTML = `
  <div class="kq">
    <div class="set-col">
      <div class="w-head"><h2>Kiosk setup</h2></div>
      <div id="warn"></div>
      <div class="link" id="link"></div>
      <form id="set">
        <div class="field"><label for="k-title">Title on the kiosk</label><input id="k-title" maxlength="60"></div>
        <div class="field"><label for="k-days">Keep contacts for (days)</label><input id="k-days" type="number" min="1" max="365"></div>
        <label class="chk"><input type="checkbox" id="k-email"> Ask for email (optional for the person)</label>
        <label for="k-consent">Consent text</label>
        <textarea id="k-consent" maxlength="600"></textarea>
        <div class="hint">Shown next to the box people must tick. {days} becomes the number of days above. Everyone's contacts are deleted that many days after they sign up.</div>
        <div class="btns"><button class="btn primary sm" type="submit">Save settings</button><span id="k-msg" class="hint" style="align-self:center"></span></div>
      </form>
    </div>
    <div class="list-col">
      <div class="w-head"><h2>Sign-ups <span class="sub" id="total">0</span></h2></div>
      <div class="tools">
        <div class="seg" id="filter" role="tablist" aria-label="Show">
          <button data-f="waiting" class="on">Waiting<b data-n="waiting">0</b></button>
          <button data-f="called">Called<b data-n="called">0</b></button>
          <button data-f="raced">Raced<b data-n="raced">0</b></button>
          <button data-f="all">All<b data-n="all">0</b></button>
        </div>
        <input id="q" type="search" placeholder="Search name, phone, email" aria-label="search sign-ups">
      </div>
      <div id="list"></div>
    </div>
  </div>`;

const EMPTY = {
  waiting: 'No one in line. People join at /kiosk.',
  called: 'No one called. Use the Heat planner on the dashboard, or Call here.',
  raced: 'No one has raced yet.',
  all: 'No sign-ups yet.',
};
const STATUS = { waiting: 'waiting', called: 'called', raced: 'raced' };

const time = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const wa = (n) => `https://wa.me/${n.replace(/\D/g, '')}`;

export default {
  id: 'kiosk.queue',
  mount(el, ctx) {
    el.innerHTML = `<style>${CSS}</style>${HTML}`;
    const $ = (id) => el.querySelector(`#${id}`);
    let data = null;
    let filter = 'waiting';

    function row(p, i) {
      const acts = {
        waiting: `<button class="btn sm" data-a="call">Call</button>`,
        called: `<button class="btn sm" data-a="requeue">Back to queue</button><button class="btn sm" data-a="raced">Raced</button>`,
        raced: `<button class="btn sm" data-a="requeue" title="put them back in line to race again">Race again</button>`,
      }[p.status];
      return `<div class="p" data-id="${esc(p.id)}">
        <span class="n">${i + 1}</span>
        <span class="who"><b>${esc(p.name)}${filter === 'all' ? `<span class="st ${esc(p.status)}">${STATUS[p.status] ?? ''}</span>` : ''}</b>
          <span class="c"><a href="${esc(wa(p.whatsapp))}" target="_blank" rel="noopener">${esc(p.whatsapp)}</a>${p.email ? `, ${esc(p.email)}` : ''}</span></span>
        <span class="t">${time(p.joinedAt)}</span>
        <span class="acts">${acts}<button class="btn sm danger" data-a="forget" title="delete this person and their contacts now">✕</button></span>
      </div>`;
    }
    function renderList() {
      if (!data) return;
      const count = (f) => (f === 'all' ? data.people.length : data.people.filter((p) => p.status === f).length);
      for (const b of el.querySelectorAll('[data-n]')) b.textContent = count(b.dataset.n);
      $('total').textContent = data.people.length;
      const q = $('q').value.trim().toLowerCase();
      const qDigits = q.replace(/\D/g, '');
      const ps = data.people
        .filter((p) => filter === 'all' || p.status === filter)
        .filter((p) => !q || p.name.toLowerCase().includes(q) || (p.email ?? '').includes(q) || (qDigits.length >= 3 && p.whatsapp.includes(qDigits)))
        .sort((a, b) => a.joinedAt - b.joinedAt);
      $('list').innerHTML = ps.length ? ps.map(row).join('') : `<div class="empty">${q ? 'No one matches that search.' : EMPTY[filter]}</div>`;
    }
    function render() {
      if (!data) return;
      renderList();
      if (document.activeElement?.closest?.('#set')) return;   // don't overwrite what the operator is typing
      $('k-title').value = data.settings.title;
      $('k-days').value = data.settings.keepDays;
      $('k-email').checked = data.settings.askEmail;
      $('k-consent').value = data.settings.consentText;
    }
    $('filter').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-f]'); if (!b) return;
      filter = b.dataset.f;
      for (const x of $('filter').querySelectorAll('button')) x.classList.toggle('on', x === b);
      renderList();
    });
    $('q').addEventListener('input', renderList);
    function renderInfo() {
      const app = ctx.app ?? {};
      const urls = (app.urls?.length ? app.urls : [location.origin]).map((u) => `<code>${esc(u)}/kiosk</code>`).join('');
      $('link').innerHTML = `On the iPad, open ${urls}`;
      $('warn').innerHTML = app.pin ? '' : '<div class="warn">No operator PIN is set: anyone using the kiosk iPad could open the Operator. Add <code>"operatorPin": "1234"</code> (your own digits) to minirc.config.json before putting the iPad out.</div>';
    }

    $('list').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-a]'); if (!b) return;
      const id = b.closest('.p').dataset.id;
      const a = b.dataset.a;
      if (a === 'forget') {
        const p = data.people.find((q) => q.id === id);
        if (confirmTwice(b, `Click again to delete ${p?.name} and their contacts`)) ctx.send({ type: 'kiosk.forget', id });
      } else if (a === 'call') ctx.send({ type: 'kiosk.call', ids: [id] });
      else ctx.send({ type: `kiosk.${a}`, id });
    });
    $('set').onsubmit = (e) => {
      e.preventDefault();
      ctx.send({ type: 'kiosk.settings', settings: { title: $('k-title').value, keepDays: Number($('k-days').value), askEmail: $('k-email').checked, consentText: $('k-consent').value } });
      $('k-msg').textContent = 'Saved.';
      setTimeout(() => { $('k-msg').textContent = ''; }, 2500);
      document.activeElement?.blur();
    };

    ctx.on('kiosk.queue', (m) => { data = m; render(); });
    ctx.on('app', renderInfo);
    renderInfo();
  },
};
