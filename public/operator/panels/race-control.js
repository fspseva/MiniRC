// Race control: the current heat's clock, Start / Chequered flag / Abort, live standings with ±1 lap
// fixes, and the result images once the heat is finished.

import { esc, fmtLap, fmtClock, fmtGap, carLabel, livery } from '/client.js';
import { isLive, toast, COPY_ICON } from '../ui.js';

const HTML = `
  <div class="status-line">
    <div>
      <h2>Current heat <span class="sub" id="r-title">none</span></h2>
      <div class="clock" id="r-clock">--:--</div>
    </div>
    <div class="btns" style="margin:0">
      <button class="btn go" id="b-start">Start</button>
      <button class="btn" id="b-flag">Chequered flag</button>
      <button class="btn" id="b-abort">Abort</button>
    </div>
  </div>
  <table>
    <thead><tr><th>Pos</th><th>Driver</th><th class="n">Laps</th><th class="n">Gap</th><th class="n">Last</th><th class="n">Best</th><th class="n" id="th-last">Fix</th></tr></thead>
    <tbody id="tbody"></tbody>
  </table>`;

export default {
  id: 'race-control',
  mount(el, ctx) {
    el.innerHTML = HTML;
    const $ = (id) => el.querySelector(`#${id}`);

    $('b-start').onclick = () => ctx.send({ type: 'start' });
    $('b-flag').onclick = () => ctx.send({ type: 'flag' });
    $('b-abort').onclick = () => ctx.send({ type: 'abort' });

    $('tbody').addEventListener('click', (e) => {
      const sh = e.target.closest('button[data-img-car], button[data-copy-car]');
      if (sh) {
        // most recent saved result of this heat, this car's row
        const carId = sh.dataset.imgCar ?? sh.dataset.copyCar;
        const h = (ctx.results.get()?.heats ?? []).find((x) => x.name === ctx.state.config?.heatName);
        const r = h?.results.find((x) => x.carId === carId);
        if (!r) { toast('The result is still being saved. Try again in a second.'); return; }
        if (sh.dataset.copyCar) ctx.results.copy(r.id, sh); else ctx.results.download(r.id);
        return;
      }
      const u = e.target.closest('button[data-uninf]');
      if (u) { ctx.send({ type: 'removeInferred', carId: u.dataset.uninf }); return; }
      const b = e.target.closest('button[data-adj]'); if (!b) return;
      ctx.send({ type: 'adjust', carId: b.dataset.car, delta: Number(b.dataset.adj) });
    });

    function render(state) {
      const p = state.phase;
      const live = isLive(state);
      $('b-start').disabled = p !== 'grid';
      $('b-flag').disabled = !live;
      $('b-abort').disabled = !(live || p === 'finished');
      $('r-title').textContent = state.config ? state.config.heatName : 'none';
      $('th-last').textContent = p === 'finished' ? 'Image' : 'Fix';

      $('tbody').innerHTML = state.standings.map((s) => `
        <tr data-car="${esc(s.carId)}">
          <td class="pos">${s.pos}</td>
          <td class="who"><b>${esc(s.driver)}</b><small><span class="sw" style="background:${esc(livery(s.color, s.color2))}"></span> ${esc(carLabel({ id: s.carId, number: s.carNumber, name: s.carName }))}${s.finished && p !== 'running' ? ', finished' : ''}${s.manualLaps ? `, ${s.manualLaps} manual` : ''}</small>
            ${s.inferredLaps ? `<div class="inf">${s.inferredLaps} inferred lap${s.inferredLaps > 1 ? 's' : ''} <button data-uninf="${esc(s.carId)}">undo</button></div>` : ''}</td>
          <td class="n">${s.laps}</td>
          <td class="n">${esc(fmtGap(s.gap))}</td>
          <td class="n">${fmtLap(s.lastLapMs)}</td>
          <td class="n ${s.hasRaceBest ? 'best' : ''}">${fmtLap(s.bestLapMs)}</td>
          <td>${p === 'finished' ? `<div class="share"><button class="btn sm icon" data-copy-car="${esc(s.carId)}" title="copy the result image">${COPY_ICON}</button><button class="btn sm" data-img-car="${esc(s.carId)}">Image</button></div>` : `<div class="adj">
            <button data-adj="-1" data-car="${esc(s.carId)}" ${state.greenAt ? '' : 'disabled'} title="remove the last lap">−</button>
            <button data-adj="1" data-car="${esc(s.carId)}" ${state.greenAt ? '' : 'disabled'} title="add a lap now">+</button>
          </div>`}</td>
        </tr>`).join('');
    }
    ctx.on('state', render);

    ctx.on('inferred', (m) => {
      const tr = el.querySelector(`tr[data-car="${CSS.escape(m.carId)}"]`);
      if (tr) { tr.classList.remove('flash-inf'); void tr.offsetWidth; tr.classList.add('flash-inf'); }
    });

    function tickClock() {
      const state = ctx.state;
      if (state?.config) {
        const cfg = state.config;
        let v = '--:--';
        if (state.phase === 'countdown') v = `${Math.max(0, Math.ceil((state.countdownEndsAt - ctx.now()) / 1000))}…`;
        else if (state.display?.clock === 'countdown') {
          const elapsed = state.phase === 'running' && state.greenAt ? ctx.now() - state.greenAt : state.elapsedMs;
          v = fmtClock(cfg.durationMs - elapsed);
        } else v = `${state.leaderLaps}/${cfg.laps}`;
        $('r-clock').textContent = v;
      }
      requestAnimationFrame(tickClock);
    }
    tickClock();
  },
};
