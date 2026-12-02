// Car status (widget): which cars can count laps, and the last transponder read. Settings are on the Cars page.

import { esc, carLabel, livery } from '/client.js';
import { BANG } from '../ui.js';

export default {
  id: 'car-status',
  mount(el, ctx) {
    el.innerHTML = `<header class="w-head"><h2>Cars</h2><div class="w-actions"><button class="btn sm" id="manage">Manage</button></div></header><div id="list"></div><div class="w-foot" id="last">No transponder read yet.</div>`;
    const $ = (id) => el.querySelector(`#${id}`);
    let key = '';
    function render(s) {
      const k = JSON.stringify(s.cars); if (k === key) return; key = k;
      $('list').innerHTML = s.cars.length ? `<div class="chips">${s.cars.map((c) => `
        <span class="chip ${c.tag ? '' : 'notag'}" title="${c.tag ? `transponder ${esc(c.tag)}` : 'no transponder: this car won’t count laps'}">
          <span class="sw" style="background:${esc(livery(c.color, c.color2))}"></span>${c.tag ? '' : BANG}${esc(carLabel(c))}
        </span>`).join('')}</div>` : '<div class="empty">No cars yet.</div>';
    }
    ctx.on('state', render);
    ctx.on('tag', (m) => {
      const car = ctx.state?.cars.find((c) => c.id === m.carId);
      $('last').textContent = `Last read: ${m.tag} → ${car ? carLabel(car) : 'NOT REGISTERED'} at ${new Date(m.t).toLocaleTimeString()}`;
    });
    $('manage').onclick = () => ctx.openPage('cars');
  },
};
