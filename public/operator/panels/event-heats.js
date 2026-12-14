// Event heats (widget): the upcoming heats from the event roster → Next heat. Import is on the Drivers page.

import { esc, carLabel, livery } from '/client.js';
import { toast } from '../ui.js';
import { planHeats, moveDriver, canMove } from '../heat-plan.js';
import { classKey } from '../../classes.js';

const SHOWN = 4;
const CSS = `
  .eh .heat-h { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-top: 14px; }
  .eh .heat-h small { color: var(--fg-60); }
  .eh .r { display: grid; grid-template-columns: 10px minmax(0, 1fr) auto auto; gap: 8px; align-items: center; padding: 6px 0; border-top: 1px solid var(--line); }
  .eh .r span:nth-child(2) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .eh .r small { color: var(--fg-60); font-size: 12px; }
  .eh .mv { display: flex; gap: 4px; }
  .eh [hidden] { display: none; }
`;

export default {
  id: 'event-heats',
  mount(el, ctx) {
    el.innerHTML = `<style>${CSS}</style>
      <div class="eh">
        <header class="w-head"><h2>Event heats <span class="sub" id="n">0</span></h2><div class="w-actions"><button class="btn sm" id="auto" title="Undo all moves" hidden>Auto order</button><button class="btn sm" id="import">Import CSV</button></div></header>
        <div id="list"></div>
      </div>`;
    const $ = (id) => el.querySelector(`#${id}`);
    let data = null;
    let plan = [];
    let shown = '';
    $('import').onclick = () => ctx.openPage('drivers');
    $('auto').onclick = () => ctx.send({ type: 'drivers.arrange', heats: [] });

    function render() {
      const cars = ctx.state?.cars ?? [];
      const queued = (ctx.state?.nextHeat?.entries ?? []).map((e) => e.driver);
      // 'state' arrives 10 times a second during a race: only redraw when something shown here changes
      const key = JSON.stringify([data, cars, queued]);
      if (key === shown) return;
      shown = key;
      const drivers = data?.drivers ?? [];
      const racing = drivers.filter((d) => d.active);
      $('n').textContent = `${racing.length} ${racing.length === 1 ? 'driver' : 'drivers'}`;
      plan = planHeats({ drivers, cars, current: data?.current ?? [], pinned: data?.arranged ?? [] });
      $('auto').hidden = !data?.arranged?.length;
      const shownHeats = Math.max(SHOWN, plan.findLastIndex((h) => h.pinned) + 1);
      const classes = new Set(racing.flatMap((d) => d.classes.map((c) => c.name)));
      const out = drivers.filter((d) => !d.active && queued.includes(d.label)).map((d) => d.label);
      const warn = out.length ? `<div class="err">Sitting out but in Next heat: ${esc(out.join(', '))}</div>` : '';
      if (!plan.length) {
        $('list').innerHTML = warn + `<div class="empty">${!racing.length ? 'No drivers yet. Import a CSV on the Drivers page.' : 'Add a car first.'}</div>`;
        return;
      }
      $('list').innerHTML = warn + plan.slice(0, shownHeats).map((h, i) => {
        const isQueued = queued.length === h.racers.length && h.racers.every((r) => queued.includes(r.label));
        return `<div class="heat-h"><small>${i === 0 ? 'Up next' : `Then, ${i + 1}`}${classes.size > 1 ? `, ${esc(h.className || 'no class')}` : ''}${classKey(h.carClass) && classKey(h.carClass) !== classKey(h.className) ? ` (${esc(h.carClass)} cars)` : ''}</small>
            <button class="btn sm ${i === 0 && !isQueued ? 'primary' : ''}" data-i="${i}" ${isQueued ? 'disabled' : ''}>${isQueued ? 'In Next heat' : 'Put in Next heat'}</button></div>
          ${h.racers.map((r) => {
            const car = cars.find((c) => c.id === r.carId);
            return `<div class="r"><span class="sw" style="background:${esc(livery(car?.color, car?.color2))}"></span><span>${esc(r.label)}</span><small>${esc(carLabel(car))}</small>
              <span class="mv">${[[-1, '↑', 'previous'], [1, '↓', 'next']].map(([dir, icon, word]) =>
                `<button class="btn sm" data-heat="${i}" data-reg="${esc(r.reg)}" data-dir="${dir}" title="Move to ${word} heat" aria-label="Move ${esc(r.label)} to ${word} heat" ${canMove(plan, i, dir) ? '' : 'disabled'}>${icon}</button>`).join('')}</span></div>`;
          }).join('')}`;
      }).join('') + (plan.length > shownHeats ? `<div class="hint">${plan.length - shownHeats} more heat(s) after these.</div>` : '');
    }

    $('list').addEventListener('click', (e) => {
      const m = e.target.closest('button[data-dir]');
      if (m) {
        const heats = moveDriver(plan, Number(m.dataset.heat), m.dataset.reg, Number(m.dataset.dir));
        if (heats) ctx.send({ type: 'drivers.arrange', heats });
        return;
      }
      const b = e.target.closest('button[data-i]'); if (!b) return;
      const heat = plan[Number(b.dataset.i)]; if (!heat) return;
      if (!document.querySelector('[data-panel="next-heat"]')) { toast('Add the Next heat widget to this dashboard first.'); return; }
      ctx.emit('next-heat.fill', { entries: heat.racers.map((r) => ({ carId: r.carId, driver: r.label, driverId: r.reg, className: heat.className })) });
    });

    ctx.on('drivers', (m) => { data = m; render(); });
    ctx.on('state', render);
    render();
  },
};
