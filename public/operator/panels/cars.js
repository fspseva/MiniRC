// Cars & transponders: the fleet, colours and names, registering a transponder, last tag read.

import { esc, carLabel } from '/client.js';
import { groupByClass } from '../../classes.js';
import { isLive, confirmTwice, BANG } from '../ui.js';
import { pickColor } from '../color-pick.js';

const HTML = `
  <div class="w-head">
    <h2>Cars &amp; transponders <span class="sub" id="car-count">0</span></h2>
    <button class="btn sm" id="b-addcar">+ Add car</button>
  </div>
  <datalist id="car-classes"></datalist>
  <div id="cars"></div>
  <div class="lasttag" id="lasttag">No transponder read yet.</div>`;

export default {
  id: 'cars',
  mount(el, ctx) {
    el.innerHTML = HTML;
    const $ = (id) => el.querySelector(`#${id}`);
    let registering = null;
    let justRegistered = null;
    let maxCars = 20;
    let maxRacing = 10;
    let carsKey = '';
    let rosterClasses = [];

    /** Class names to pick from: the fleet's and the imported drivers'. */
    function renderClassList() {
      const names = [...(ctx.state?.cars ?? []).map((c) => c.className), ...rosterClasses].filter(Boolean);
      $('car-classes').innerHTML = [...new Set(names)].sort().map((n) => `<option value="${esc(n)}"></option>`).join('');
    }

    function renderCars() {
      const state = ctx.state;
      if (!state) return;
      const busy = isLive(state);
      const racing = state.cars.filter((c) => c.racing !== false).length;
      $('car-count').textContent = `${state.cars.length}, ${racing} of ${maxRacing} in the race`;
      $('b-addcar').disabled = busy || state.cars.length >= maxCars;
      $('b-addcar').title = state.cars.length >= maxCars ? `up to ${maxCars} cars` : '';
      renderClassList();
      // don't redraw while the operator is typing a car name
      if (document.activeElement?.closest?.('#cars input[type=text]')) return;
      const groups = groupByClass(state.cars);
      const titled = groups.some((g) => g.key);   // no headings until a car has a class
      // two cars may share a number: said on both rows, never refused
      const numberKey = (c) => String(c.number || c.id).toLowerCase();
      const uses = new Map();
      for (const c of state.cars) uses.set(numberKey(c), (uses.get(numberKey(c)) ?? 0) + 1);
      const row = (c) => {
        const n = esc(c.number || c.id);
        const dup = uses.get(numberKey(c)) > 1;
        const waiting = registering === c.id;
        const cls = waiting ? 'waiting' : justRegistered === c.id ? 'done' : '';
        return `
        <div class="carrow ${cls}" data-car="${esc(c.id)}">
          <input type="checkbox" class="race" ${c.racing !== false ? 'checked' : ''} ${busy || (c.racing === false && racing >= maxRacing) ? 'disabled' : ''} title="${c.racing === false && racing >= maxRacing ? `${maxRacing} cars are already in the race` : 'in the race'}" aria-label="car ${n} in the race">
          <div class="livery">
            <button type="button" class="lv-sw" data-pick="color" title="car colour" aria-label="car ${n} colour"><span style="background:${esc(c.color)}"></span></button>
            <button type="button" class="lv-sw" data-pick="color2" title="${c.color2 ? 'second colour' : 'second colour: none (click to add one for a two-colour livery)'}" aria-label="car ${n} second colour"><span ${c.color2 ? `style="background:${esc(c.color2)}"` : 'class="none"'}></span></button>
          </div>
          <label class="cid">CAR <input class="num ${dup ? 'dup' : ''}" type="text" data-f="number" value="${n}" maxlength="4" ${dup ? 'title="another car has this number"' : ''}></label>
          <input class="nm" type="text" data-f="name" value="${esc(c.name)}" maxlength="30" aria-label="car name">
          <input class="cl" type="text" data-f="className" value="${esc(c.className ?? '')}" maxlength="40" list="car-classes" placeholder="Class" aria-label="car ${n} class (optional)">
          <div class="acts">
            ${waiting
              ? '<button class="btn sm" data-cancel>Cancel</button>'
              : `<button class="btn sm" data-reg ${busy || registering ? 'disabled' : ''}>${c.tag ? 'Re-register' : 'Register transponder'}</button>`}
            <button class="btn sm danger" data-rm ${busy ? 'disabled' : ''} title="remove this car">✕</button>
          </div>
          <div class="tag ${c.tag ? '' : 'none'}">${c.tag ? `transponder ${esc(c.tag)}` : `${BANG}no transponder`}${dup ? `<span class="dupnum">${BANG}number ${n} is on more than one car</span>` : ''}</div>
        </div>`;
      };
      // a class is ticked as a whole, so only when all of it fits
      const heading = (g) => {
        const inRace = g.cars.filter((c) => c.racing !== false).length;
        const full = racing + g.cars.length - inRace > maxRacing;
        return `<h3 class="class-h"><label><input type="checkbox" data-class="${esc(g.key)}" ${inRace === g.cars.length ? 'checked' : ''} ${busy || full ? 'disabled' : ''} title="${full ? `doesn't fit: up to ${maxRacing} cars race` : 'whole class in the race'}">${esc(g.name || 'No class')}</label> <span class="sub">${inRace} of ${g.cars.length}</span></h3>`;
      };
      $('cars').innerHTML = state.cars.length ? groups.map((g) => `
        ${titled ? heading(g) : ''}
        ${g.cars.map(row).join('')}`).join('') : '<div class="empty">No cars yet. Add one, then register its transponder.</div>';
      for (const box of $('cars').querySelectorAll('input[data-class]')) {
        const g = groups.find((x) => x.key === box.dataset.class);
        box.indeterminate = !box.checked && g.cars.some((c) => c.racing !== false);
      }
      justRegistered = null;
    }

    $('cars').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const id = b.closest('.carrow').dataset.car;
      if (b.dataset.pick) {
        const car = ctx.state.cars.find((c) => c.id === id);
        const second = b.dataset.pick === 'color2';
        pickColor(b, {
          title: `${carLabel(car)}: ${second ? 'second colour' : 'colour'}`,
          value: second ? car.color2 : car.color,
          allowNone: second,
          done: (c) => ctx.send({ type: 'editCar', carId: id, [b.dataset.pick]: c }),
        });
      } else if ('reg' in b.dataset) ctx.send({ type: 'register', carId: id });
      else if ('cancel' in b.dataset) ctx.send({ type: 'cancelRegister' });
      else if ('rm' in b.dataset) {
        const car = ctx.state.cars.find((c) => c.id === id);
        if (confirmTwice(b, `Click again to remove car ${car?.number ?? id} (${car?.name})`)) ctx.send({ type: 'removeCar', carId: id });
      }
    });
    $('cars').addEventListener('change', (e) => {
      const t = e.target;
      if (t.type === 'checkbox') {
        const carIds = t.dataset.class === undefined ? [t.closest('.carrow').dataset.car]
          : groupByClass(ctx.state.cars).find((g) => g.key === t.dataset.class).cars.map((c) => c.id);
        ctx.send({ type: 'setRacing', carIds, racing: t.checked });
        return;
      }
      const row = e.target.closest('.carrow'); if (!row) return;
      // no blur here: Tab from the name must land in the class box (Enter blurs, below)
      if (e.target.type === 'text') ctx.send({ type: 'editCar', carId: row.dataset.car, [e.target.dataset.f]: e.target.value });
    });
    $('cars').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.type === 'text') e.target.blur(); });
    $('cars').addEventListener('focusout', () => setTimeout(renderCars, 0));
    $('b-addcar').onclick = () => ctx.send({ type: 'addCar' });

    let tagTimer;
    function showTag(m) {
      const label = () => {
        const car = ctx.state?.cars.find((c) => c.id === m.carId);
        const ago = Math.max(0, Math.round((Date.now() - m.t) / 1000));
        return `Last transponder read: ${m.tag} → ${car ? carLabel(car) : 'NOT REGISTERED'} (${ago} s ago)`;
      };
      $('lasttag').textContent = label();
      clearInterval(tagTimer);
      tagTimer = setInterval(() => { $('lasttag').textContent = label(); }, 1000);
    }

    ctx.on('hello', (h) => {
      maxCars = h.maxCars ?? maxCars;
      maxRacing = h.maxRacing ?? maxRacing;
      registering = h.registering;
      if (h.lastTag) showTag(h.lastTag);
      renderCars();
    });
    ctx.on('state', (s) => {
      const key = JSON.stringify(s.cars);
      if (key !== carsKey) { carsKey = key; renderCars(); }
    });
    ctx.on('registering', (m) => { registering = m.carId; renderCars(); });
    ctx.on('registered', (m) => { registering = null; justRegistered = m.carId; renderCars(); });
    ctx.on('tag', showTag);
    ctx.on('drivers', (m) => { rosterClasses = m.drivers.flatMap((d) => d.classes.map((c) => c.name)); renderClassList(); });
  },
};
