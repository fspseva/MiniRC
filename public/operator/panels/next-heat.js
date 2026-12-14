// Next heat: name, race format, time or laps, drivers per car → Send to grid. Shown small on the Big screen.

import { esc, carLabel, livery } from '/client.js';
import { BANG } from '../ui.js';
import { isLive } from '../ui.js';
import { classKey, groupByClass } from '../../classes.js';
import { pickCar, closeSwap, SWAP_ICON } from '../car-swap.js';

const HTML = `
  <div class="w-head">
    <h2>Next heat</h2>
    <button class="btn sm" id="b-reset" title="clears the drivers and bumps the heat number; the current heat is not touched">New heat</button>
  </div>
  <div class="row2">
    <div><label>Name</label><input id="heatName" value="Heat 1"></div>
    <div><label>Type</label><div class="seg" id="kind"></div></div>
  </div>
  <div class="row2">
    <div id="f-mode"><label>Mode</label>
      <div class="seg" id="mode"><button data-v="time" class="on">Time</button><button data-v="laps">Laps</button></div>
    </div>
    <div id="f-min"><label>Minutes</label><input id="minutes" type="number" min="1" max="60" value="5"></div>
    <div id="f-laps" hidden><label>Laps</label><input id="laps" type="number" min="1" max="500" value="20"></div>
  </div>

  <div id="f-order" style="margin-bottom:14px"><label>Order by</label><div class="seg" id="order"></div></div>

  <h2 style="margin-top:20px">Drivers and cars</h2>
  <div id="f-class" style="margin-bottom:10px" hidden><label>Class racing</label><div class="seg" id="classes"></div></div>
  <datalist id="roster"></datalist>
  <div id="entries"></div>

  <div class="btns">
    <button class="btn" id="b-fill">Fill test names</button>
    <button class="btn primary" id="b-grid">Send to grid →</button>
  </div>
  <div id="err"></div>`;

const KEY = 'minirc.operator';
const ORDER_LABELS = { laps: 'Number of laps', bestLap: 'Fastest lap' };
const TEST_NAMES = ['Alex Morgan', 'Sam Carter', 'Jamie Lee', 'Chris Novak', 'Taylor Reed', 'Jordan Blake', 'Casey Ford', 'Riley Shaw', 'Drew Park', 'Robin Hale'];

export default {
  id: 'next-heat',
  mount(el, ctx) {
    el.innerHTML = HTML;
    const $ = (id) => el.querySelector(`#${id}`);
    // picked: per format, an order chosen here instead of the club's default ({ value, over: that default })
    // carClass: the class racing (its cars are ticked); classOf: each car's class when last seen
    const form = { kind: 'race', mode: 'time', picked: {}, carClass: null, classOf: {} };
    let formats = [{ id: 'race', label: 'Race', modes: ['time', 'laps'] }];
    let carsKey = '';
    let pendingAdvance = null;

    const fmt = () => formats.find((f) => f.id === form.kind) ?? formats[0];
    /** The mode actually used: the chosen one if the format supports it, otherwise its first. */
    const mode = () => (fmt().modes.includes(form.mode) ? form.mode : fmt().modes[0]);

    /** The order for this heat. A choice made here lapses when the club changes its default. */
    const rankBy = () => {
      const orders = fmt().orders ?? [];
      const p = form.picked[fmt().id];
      return p && p.over === orders[0] && orders.includes(p.value) ? p.value : orders[0];
    };

    // ---------- type (race format), mode and order ----------
    function renderKinds() {
      $('kind').innerHTML = formats.map((f) => `<button data-v="${esc(f.id)}" class="${f.id === form.kind ? 'on' : ''}">${esc(f.label)}</button>`).join('');
    }
    function seg(id, key) {
      $(id).addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b) return;
        form[key] = b.dataset.v;
        $(id).querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
        syncMode(); save();
      });
    }
    function renderOrder() {
      const orders = fmt().orders ?? [];
      $('f-order').hidden = orders.length < 2;
      $('order').innerHTML = orders.map((o) => `<button data-v="${esc(o)}" class="${o === rankBy() ? 'on' : ''}">${esc(ORDER_LABELS[o] ?? o)}</button>`).join('');
    }
    $('order').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const over = fmt().orders[0];
      if (b.dataset.v === over) delete form.picked[fmt().id];
      else form.picked[fmt().id] = { value: b.dataset.v, over };
      renderOrder(); save();
    });
    seg('kind', 'kind');
    seg('mode', 'mode');
    function syncMode() {
      $('f-mode').hidden = fmt().modes.length < 2;
      const laps = mode() === 'laps';
      $('f-min').hidden = laps;
      $('f-laps').hidden = !laps;
      renderOrder();
    }
    const setSeg = (id, v) => $(id).querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.dataset.v === v));

    // ---------- class: cars of one class race together; the operator can tick any other car too ----------
    let groups = [];
    const racingClass = () => (groups.find((g) => g.key === form.carClass) ?? groups[0])?.key ?? '';
    const inClass = (carId) => !!groups.find((g) => g.key === racingClass())?.cars.some((c) => c.id === carId);
    function renderClasses() {
      $('f-class').hidden = groups.length < 2;
      $('classes').innerHTML = groups.map((g) => `<button data-v="${esc(g.key)}" class="${g.key === racingClass() ? 'on' : ''}">${esc(g.name || 'No class')}</button>`).join('');
      ctx.carClass = racingClass();   // the kiosk's Heat planner counts these seats
      ctx.emit('next-heat.class', ctx.carClass);
    }
    const tick = (r, on) => { r.querySelector('input[type=checkbox]').checked = on; };
    $('classes').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      form.carClass = b.dataset.v;
      rows().forEach((r) => tick(r, inClass(r.dataset.car)));
      renderClasses(); save();
    });

    // ---------- drivers ----------
    /** One row per car, by class. Rebuilt when cars change; typed names are kept. */
    function buildEntries(cars) {
      const typed = readRows();
      closeSwap();
      groups = groupByClass(cars);
      const titled = groups.some((g) => g.key);
      const row = (c) => `
        <div class="entry" data-car="${esc(c.id)}">
          <input type="checkbox" checked>
          <input class="driver" placeholder="Driver name" autocomplete="off" list="roster">
          <div class="car ${c.tag ? '' : 'notag'}" title="${c.tag ? esc(c.name) : 'this car has no transponder yet'}"><span class="sw" style="background:${esc(livery(c.color, c.color2))}"></span>${c.tag ? '' : BANG}<span class="lbl">${esc(carLabel(c))}</span><button type="button" class="swap" title="swap car" aria-label="swap ${esc(carLabel(c))} with another car">${SWAP_ICON}</button></div>
        </div>`;
      $('entries').innerHTML = cars.length ? groups.map((g) => `
        ${titled ? `<h3 class="class-h">${esc(g.name || 'No class')}</h3>` : ''}
        ${g.cars.map(row).join('')}`).join('') : '<div class="empty">No cars in the race. Add or tick cars on the Cars page.</div>';
      load(typed.length ? typed : null);
      // a car's class was set or changed: back to one class ticked (cars added or removed don't count)
      const classOf = Object.fromEntries(cars.map((c) => [c.id, classKey(c.className)]));
      const moved = cars.some((c) => (form.classOf[c.id] ?? '') !== classOf[c.id] && c.id in form.classOf);
      const first = !Object.keys(form.classOf).length && groups.length > 1;
      if (moved || first) rows().forEach((r) => tick(r, inClass(r.dataset.car)));
      form.classOf = classOf;
      renderClasses();
      if (cars.length) save();
    }
    // A row carries a roster driver's id only if the plan put them there, or their roster name was typed.
    let roster = [];
    function setRow(r, name, reg, cls) {
      r.querySelector('.driver').value = name ?? '';
      r.dataset.reg = reg ?? '';
      r.dataset.cls = cls ?? '';
    }
    $('entries').addEventListener('input', (e) => {
      if (!e.target.matches('.driver')) return;
      const typed = e.target.value.trim().toLowerCase();
      const d = roster.find((x) => x.label.toLowerCase() === typed);
      const r = e.target.closest('.entry');
      r.dataset.reg = d?.reg ?? '';
      r.dataset.cls = '';
      if (typed && !inClass(r.dataset.car)) tick(r, true);   // a name in another class's car pulls it in
    });
    $('entries').addEventListener('input', save);
    $('entries').addEventListener('change', save);

    const rows = () => [...el.querySelectorAll('.entry')];
    const readRows = () => rows().map((r) => ({ car: r.dataset.car, on: r.querySelector('input[type=checkbox]').checked, driver: r.querySelector('.driver').value, reg: r.dataset.reg, cls: r.dataset.cls }));
    const chosen = () => rows()
      .filter((r) => r.querySelector('input[type=checkbox]').checked)
      .map((r) => ({ carId: r.dataset.car, driver: r.querySelector('.driver').value.trim(), driverId: r.dataset.reg || undefined, className: r.dataset.cls || undefined }))
      .filter((e) => e.driver);                 // a car without a driver sits this heat out

    function readForm() {
      const entries = chosen();
      if (!entries.length) throw new Error('Add at least one driver.');
      return {
        heatName: $('heatName').value.trim() || 'Heat',
        kind: fmt().id,
        mode: mode(),
        rankBy: rankBy(),
        durationMs: Math.max(1, Number($('minutes').value) || 5) * 60_000,
        laps: Math.max(1, Number($('laps').value) || 20),
        entries,
      };
    }

    // ---------- swap: two cars exchange drivers (roster link, class and tick box go with them) ----------
    function swapCars(a, b) {
      const all = readRows();
      for (const [car, other] of [[a, b], [b, a]]) {
        const r = rows().find((x) => x.dataset.car === car);
        const e = all.find((x) => x.car === other);
        if (!r || !e) return;
        r.querySelector('input[type=checkbox]').checked = e.on;
        setRow(r, e.driver, e.reg, e.cls);
      }
      $('err').textContent = '';
      save();
    }
    $('entries').addEventListener('click', (e) => {
      const b = e.target.closest('button.swap'); if (!b) return;
      const from = b.closest('.entry').dataset.car;
      const inRow = new Map(readRows().map((r) => [r.car, r]));
      const cars = (ctx.state?.cars ?? []).filter((c) => c.racing !== false).map((c) => {
        const r = inRow.get(c.id);
        return { id: c.id, label: carLabel(c), paint: livery(c.color, c.color2), tag: c.tag, driver: r?.driver.trim(), out: !r?.on };
      });
      const car = cars.find((c) => c.id === from);
      pickCar(b, { title: `${car.driver || car.label}: swap with`, cars, from, done: (to) => swapCars(from, to) });
    });

    // ---------- kept in the browser between visits ----------
    function save() {
      try {
        localStorage.setItem(KEY, JSON.stringify({ ...form, heatName: $('heatName').value, minutes: $('minutes').value, laps: $('laps').value, entries: readRows() }));
      } catch {}
      queueNext();
    }
    function load(rowsIn) {
      let d = null;
      try { d = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch {}
      if (d) {
        form.carClass = d.carClass ?? form.carClass; form.classOf = d.classOf ?? form.classOf;
        form.kind = d.kind ?? 'race'; form.mode = d.mode ?? 'time'; form.picked = d.picked ?? {};
        setSeg('kind', form.kind); setSeg('mode', form.mode); syncMode();
        $('heatName').value = d.heatName ?? 'Heat 1';
        $('minutes').value = d.minutes ?? 5; $('laps').value = d.laps ?? 20;
      }
      for (const e of rowsIn ?? d?.entries ?? []) {
        const r = el.querySelector(`.entry[data-car="${CSS.escape(e.car)}"]`); if (!r) continue;
        tick(r, e.on);
        setRow(r, e.driver, e.reg, e.cls);
      }
    }
    ['heatName', 'minutes', 'laps'].forEach((id) => $(id).addEventListener('input', save));

    // ---------- next heat → big screen (footer) ----------
    let nextT;
    function queueNext() { clearTimeout(nextT); nextT = setTimeout(sendNext, 300); }
    const sendNext = () => ctx.send({ type: 'nextHeat', next: { heatName: $('heatName').value.trim(), entries: chosen() } }, { quiet: true });

    $('b-fill').onclick = () => {
      // only the ticked rows, whatever their class; the ticks stay as they are
      rows().filter((r) => r.querySelector('input[type=checkbox]').checked)
        .forEach((r, i) => setRow(r, TEST_NAMES[i] ?? `Driver ${i + 1}`));
      save();
    };
    $('b-grid').onclick = () => {
      try {
        const cfg = readForm();
        pendingAdvance = cfg.heatName;
        ctx.send({ type: 'configure', config: cfg });
      } catch (e) { $('err').textContent = e.message; }
    };
    $('b-reset').onclick = () => {
      // Only the setup: clears drivers and bumps the number. The current heat keeps going.
      closeSwap();
      rows().forEach((r) => { setRow(r, ''); if (!inClass(r.dataset.car)) tick(r, false); });
      const cur = ctx.state?.config?.heatName ?? $('heatName').value;
      const m = cur.match(/^(.*?)(\d+)$/);
      if (m) $('heatName').value = `${m[1]}${Number(m[2]) + 1}`;
      $('err').textContent = '';
      save();
    };

    // ---------- server ----------
    ctx.on('hello', (h) => {
      if (h.formats?.length) formats = h.formats;
      if (!formats.some((f) => f.id === form.kind)) form.kind = formats[0].id;
      renderKinds(); syncMode();
      queueNext(); // the server may have restarted: resend the next heat
    });
    ctx.on('state', (s) => {
      if (pendingAdvance && s.phase === 'grid' && s.config?.heatName === pendingAdvance) {
        pendingAdvance = null;
        setTimeout(() => $('b-reset').click(), 0); // the form becomes the next heat
      }
      const key = JSON.stringify(s.cars);
      if (key !== carsKey) { carsKey = key; buildEntries(s.cars.filter((c) => c.racing !== false)); }
      // the form stays free during a race; it just can't be sent to the grid
      $('b-grid').disabled = isLive(s);
      $('b-grid').title = isLive(s) ? 'wait for the current heat to finish' : '';
    });
    // another panel fills the drivers: Event heats says which car each one gets ({ entries });
    // the kiosk's Heat planner only gives names ({ drivers }): cars with a transponder first
    ctx.on('next-heat.fill', ({ drivers, entries }) => {
      const tagged = new Set((ctx.state?.cars ?? []).filter((c) => c.tag).map((c) => c.id));
      // a planned heat brings its own cars: the class racing follows them
      if (entries?.length) form.carClass = groups.find((g) => g.cars.some((c) => c.id === entries[0].carId))?.key ?? form.carClass;
      const order = rows().filter((r) => entries || inClass(r.dataset.car))
        .sort((a, b) => Number(tagged.has(b.dataset.car)) - Number(tagged.has(a.dataset.car)));
      rows().forEach((r) => {
        const i = order.indexOf(r);
        const e = entries ? entries.find((x) => x.carId === r.dataset.car) : drivers[i] ? { driver: drivers[i] } : null;
        tick(r, !!e);
        setRow(r, e?.driver, e?.driverId, e?.className);
      });
      renderClasses();
      $('err').textContent = drivers && drivers.length > order.length ? `Only ${order.length} cars: ${drivers.length - order.length} driver(s) left out.` : '';
      save();
    });
    ctx.on('drivers', (m) => {
      roster = m.drivers;
      $('roster').innerHTML = roster.filter((d) => d.active).map((d) => `<option value="${esc(d.label)}"></option>`).join('');
    });
    ctx.on('send', () => { $('err').textContent = ''; });
    ctx.on('error', (m) => { pendingAdvance = null; $('err').textContent = m; });

    renderKinds();
  },
};
