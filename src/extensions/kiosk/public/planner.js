// Heat planner (dashboard widget): the next people in the kiosk queue → Next heat.

import { esc } from '/client.js';
import { toast } from '/operator/ui.js';
import { groupByClass } from '/classes.js';

const CSS = `
  .kp ol { list-style: none; margin: 0 0 4px; }
  .kp li small { color: var(--fg-35); font-size: 12px; }
  .kp .more { color: var(--fg-60); font-size: 13px; margin-top: 8px; }
`;

export default {
  id: 'kiosk.planner',
  mount(el, ctx) {
    el.innerHTML = `<style>${CSS}</style>
      <div class="kp">
        <div class="w-head"><h2>Heat planner <span class="sub"><span id="count">0</span> waiting</span></h2></div>
        <div id="next"></div>
        <div class="btns"><button class="btn primary" id="go">Put in Next heat →</button></div>
        <div class="w-foot" id="called"></div>
      </div>`;
    const $ = (id) => el.querySelector(`#${id}`);
    let people = [];

    /** One driver per car of the class racing (Next heat) that can count laps; all of them if none has a transponder yet. */
    const seats = () => {
      const groups = groupByClass((ctx.state?.cars ?? []).filter((c) => c.racing !== false));
      const cars = (groups.find((g) => g.key === ctx.carClass) ?? groups[0])?.cars ?? [];
      return cars.filter((c) => c.tag).length || cars.length;
    };
    const waiting = () => people.filter((p) => p.status === 'waiting').sort((a, b) => a.joinedAt - b.joinedAt);
    const nextUp = () => waiting().slice(0, seats());

    function render() {
      const w = waiting(), up = nextUp();
      $('count').textContent = w.length;
      $('next').innerHTML = up.length
        ? `<ol>${up.map((p, i) => `<li class="list-row"><span>${esc(p.name)}</span><small>${i + 1}</small></li>`).join('')}</ol>${w.length > up.length ? `<div class="more">+${w.length - up.length} more after them</div>` : ''}`
        : '<div class="empty">No one in line. People join at /kiosk.</div>';
      $('go').disabled = !up.length;
      const called = people.filter((p) => p.status === 'called');
      $('called').textContent = called.length ? `Called: ${called.map((p) => p.name).join(', ')}` : '';
    }

    $('go').onclick = () => {
      const up = nextUp(); if (!up.length) return;
      if (!document.querySelector('[data-panel="next-heat"]')) { toast('Add the Next heat widget to this dashboard first.'); return; }
      ctx.emit('next-heat.fill', { drivers: up.map((p) => p.name) });
      ctx.send({ type: 'kiosk.call', ids: up.map((p) => p.id) });
    };

    ctx.on('kiosk.queue', (m) => { people = m.people; render(); });
    ctx.on('state', render);
    ctx.on('next-heat.class', render);
    render();
  },
};
