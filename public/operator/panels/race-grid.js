// Race grid: the Finals worked out from today's qualifying heats (public/finals.js). Untick any heat, run or
// driver that doesn't count, then send each Final to the grid.

import { esc, fmtLap, carLabel, livery } from '/client.js';
import { isLive, toast } from '../ui.js';
import { planFinals, qualifyingHeats } from '../../finals.js';
import { classKey } from '../../classes.js';

const KEY = 'minirc.race-grid';
const CSS = `
  .rg label.run, .rg .heat-h label { text-transform: none; letter-spacing: 0; font-size: 15px; font-weight: 400; color: var(--fg); cursor: pointer; }
  .rg .heat-h label { display: flex; align-items: center; gap: 10px; margin: 0; }
  .rg .run { display: grid; grid-template-columns: auto 10px minmax(0, 1fr) auto; gap: 10px; align-items: center; padding: 7px 0; border-top: 1px solid var(--line); margin: 0; }
  .rg .run small { color: var(--fg-60); font-size: 12px; }
  .rg .off { opacity: 0.4; }
  .rg input[type=checkbox] { width: 18px; height: 18px; margin: 0; }
  .rg > h2 { margin-top: 28px; }
  .rg .opts { margin-bottom: 14px; }
`;
// the day the choices belong to: tomorrow starts clean
const today = () => new Date().toLocaleDateString('sv-SE');
const fresh = () => ({ day: today(), by: null, size: null, mode: 'time', minutes: 5, laps: 20, excluded: { heats: [], results: [], drivers: [] } });

export default {
  id: 'race-grid',
  mount(el, ctx) {
    el.innerHTML = `<style>${CSS}</style>
      <div class="rg">
        <header class="w-head"><h2>Race grid <span class="sub" id="n"></span></h2><div class="w-actions"><button class="btn sm" id="all">Select everything</button></div></header>
        <h2>Today's qualifying heats</h2>
        <div id="heats"></div>
        <h2>Ranking</h2>
        <div class="row2 opts">
          <div><label>Rank by</label><div class="seg" id="by"><button data-v="bestLap">Fastest lap</button><button data-v="laps">Number of laps</button></div></div>
          <div><label for="size">Drivers per Final</label><select id="size"></select></div>
        </div>
        <div class="hint" id="warn"></div>
        <div id="ranking"></div>
        <h2>Finals</h2>
        <div class="row2 opts">
          <div><label>Finals are raced on</label><div class="seg" id="mode"><button data-v="time">Time</button><button data-v="laps">Laps</button></div></div>
          <div id="f-min"><label for="minutes">Minutes</label><input id="minutes" type="number" min="1" max="60"></div>
          <div id="f-laps"><label for="laps">Laps</label><input id="laps" type="number" min="1" max="500"></div>
        </div>
        <div id="finals"></div>
      </div>`;
    const $ = (id) => el.querySelector(`#${id}`);

    let form = fresh();
    try { const d = JSON.parse(localStorage.getItem(KEY)); if (d?.day === today()) form = { ...form, ...d }; } catch {}
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(form)); } catch {} };

    let plan = null;
    let shown = '';
    let roster = [];   // from the Drivers page, to count a Final as a turn

    const cars = () => ctx.state?.cars ?? [];
    const carOf = (id) => cars().find((c) => c.id === id);
    const swatch = (id) => { const c = carOf(id); return `<span class="sw" style="background:${esc(livery(c?.color, c?.color2))}"></span>`; };
    const runText = (r, by) => (by === 'laps' ? `${r.laps} laps, best ${fmtLap(r.bestMs)}` : `best ${fmtLap(r.bestMs)}, ${r.laps} laps`);

    /** Ranks the way today's qualifying heats were ordered, unless chosen here. */
    const rankBy = (heats) => form.by ?? (heats.length && heats.every((h) => h.rankBy === 'laps') ? 'laps' : 'bestLap');

    function render() {
      if (today() !== form.day) form = fresh();
      const heats = qualifyingHeats(ctx.results.get()?.heats).slice().reverse();   // oldest first
      const live = isLive(ctx.state);
      const canRace = !ctx.hello?.formats || ctx.hello.formats.some((f) => f.id === 'race');
      // 'state' arrives 10 times a second during a race: only redraw when something shown here changes
      const key = JSON.stringify([heats, cars(), live, canRace, form]);
      if (key === shown) return;
      shown = key;

      const by = rankBy(heats);
      const ex = form.excluded;
      plan = planFinals(heats, cars(), { by, excluded: ex, size: form.size });
      const box = (kind, value, on, extra = '') => `<input type="checkbox" data-kind="${kind}" value="${esc(value)}" ${on ? 'checked' : ''} ${extra}>`;

      $('n').textContent = heats.length ? `${plan.ranked.length} drivers` : '';
      $('heats').innerHTML = heats.length ? heats.map((h) => {
        const on = !ex.heats.includes(h.id);
        return `<div class="heat ${on ? '' : 'off'}">
          <div class="heat-h"><label>${box('heats', h.id, on)}<b>${esc(h.name)}</b><small>at ${new Date(h.finishedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small></label></div>
          ${h.results.map((r) => `<label class="run ${ex.results.includes(r.id) ? 'off' : ''}">${box('results', r.id, on && !ex.results.includes(r.id), on ? '' : 'disabled')}${swatch(r.carId)}<span>${esc(r.driver)}</span><small>${esc(runText(r, by))}</small></label>`).join('')}
        </div>`;
      }).join('') : '<div class="empty">No qualifying heats finished today. Run a heat of type Qualify first.</div>';

      $('by').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === by));
      $('size').innerHTML = Array.from({ length: Math.max(0, plan.most - 1) }, (_, i) => i + 2)
        .map((n) => `<option ${n === plan.size ? 'selected' : ''}>${n}</option>`).join('');

      const counted = heats.filter((h) => !ex.heats.includes(h.id));
      const lengths = new Set(counted.map((h) => h.durationMs));
      $('warn').textContent = by === 'laps' && lengths.size > 1 ? 'These heats had different lengths, so their lap counts don’t compare well.' : '';
      // positions count within a class: each class has its own Finals
      const several = new Set(plan.ranked.map((d) => classKey(d.className))).size > 1;
      const places = new Map();
      const place = (d) => { const k = classKey(d.className); places.set(k, (places.get(k) ?? 0) + 1); return places.get(k); };
      const driverRow = (d, pos, on) => `<label class="run ${on ? '' : 'off'}">${box('drivers', d.key, on)}<b>${pos}</b><span>${esc(d.driver)}</span><small>${esc(`${several && d.className ? `${d.className}, ` : ''}${d.timed ? `${runText(d, by)} in ${d.heatName}` : 'no timed lap'}`)}</small></label>`;
      const inClass = [...plan.ranked].sort((a, b) => classKey(a.className).localeCompare(classKey(b.className)));   // stable: keeps the ranking
      $('ranking').innerHTML = inClass.map((d) => driverRow(d, place(d), true)).join('') + plan.out.map((d) => driverRow(d, '–', false)).join('');

      $('mode').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === form.mode));
      $('f-min').hidden = form.mode === 'laps';
      $('f-laps').hidden = form.mode !== 'laps';
      for (const id of ['minutes', 'laps']) if (document.activeElement !== $(id)) $(id).value = form[id];

      const why = live ? 'wait for the current heat to finish' : !canRace ? 'the Race format is turned off in the config' : '';
      $('finals').innerHTML = !plan.most ? '<div class="empty">No car in the race has a transponder. Check the Cars page.</div>'
        : !plan.finals.length ? '<div class="empty">The Finals show up here once there are qualifying results.</div>'
        : plan.finals.map((f, i) => `<div class="heat">
            <div class="heat-h"><b>${esc(f.name)}</b><button class="btn sm ${i === 0 ? 'primary' : ''}" data-final="${i}" ${why ? `disabled title="${why}"` : ''}>Send to grid →</button></div>
            ${f.drivers.map((d, pos) => `<div class="res-row"><span class="rp">${pos + 1}</span><span class="rn">${swatch(d.carId)} ${esc(d.driver)}</span><small>${esc(carLabel(carOf(d.carId)))}</small></div>`).join('')}
          </div>`).join('');
    }
    const update = () => { save(); render(); };

    el.addEventListener('change', (e) => {
      const { kind } = e.target.dataset;
      if (kind) {
        const value = kind === 'drivers' ? e.target.value : Number(e.target.value);
        const set = new Set(form.excluded[kind]);
        if (e.target.checked) set.delete(value); else set.add(value);
        form.excluded[kind] = [...set];
      } else if (e.target.id === 'size') form.size = Number(e.target.value);
      else if (e.target.id === 'minutes' || e.target.id === 'laps') form[e.target.id] = Math.max(1, Number(e.target.value) || fresh()[e.target.id]);
      update();
    });

    // the Final on its way to the grid: the dashboard opens once the server confirms it
    let sent = null;
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.id === 'all') form.excluded = fresh().excluded;
      else if (b.closest('#by')) form.by = b.dataset.v;
      else if (b.closest('#mode')) form.mode = b.dataset.v;
      else if (b.dataset.final) {
        const final = plan.finals[Number(b.dataset.final)];
        sent = final.name;
        ctx.send({ type: 'configure', config: {
          heatName: final.name, kind: 'race', mode: form.mode, rankBy: 'laps',
          durationMs: form.minutes * 60_000, laps: form.laps,
          // in grid order; a roster driver keeps their id, so the Final counts as their turn
          entries: final.drivers.map((d) => {
            const known = roster.find((x) => x.label.toLowerCase() === d.driver.trim().toLowerCase());
            return { carId: d.carId, driver: d.driver, ...(known && { driverId: known.reg, className: final.className }) };
          }),
        } });
        return;
      }
      update();
    });

    ctx.on('results-loaded', render);
    ctx.on('hello', render);
    ctx.on('drivers', (m) => { roster = m.drivers; });
    ctx.on('error', () => { sent = null; });
    ctx.on('state', (s) => {
      if (sent && s.phase === 'grid' && s.config?.heatName === sent) {
        toast(`${sent} is on the grid. Start it from Race control.`);
        sent = null;
        ctx.openPage('race');
      }
      render();
    });
    ctx.on('page', (id) => { if (id === 'race-grid') render(); });
    render();
  },
};
