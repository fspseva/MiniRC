import { connect, esc, fmtLap, fmtClock, displayName, carLabel, livery } from '/client.js';
import { drawTransitionFlag, drawRowFlag, FLAG_MS, FLAG_SWAP_MS, ROW_FLAG_PAD } from '/screen-fx.js';
import { createConfetti } from '/confetti.js';

const $ = (id) => document.getElementById(id);
const stage = $('stage');
let state = null;
let lastCount = null;
const rowsEl = $('rows');
const rowEls = new Map();

// ---------- stage scale ----------
function fit() {
  const s = Math.min(innerWidth / 1920, innerHeight / 1080);
  stage.style.transform = `translate(-50%, -50%) scale(${s})`;
}
addEventListener('resize', fit);
fit();

// ---------- club identity (Club settings in the operator): logo or name, accent colour ----------
let club = { clubName: 'Mini RC', tagline: 'Racing', accent: null, logo: null };
function applySettings(s) {
  club = s ?? club;
  const hasLogo = !!club.logo;
  $('wordmark').hidden = hasLogo;
  $('wordmark-logo').hidden = !hasLogo;
  $('foot-logo').hidden = !hasLogo;
  $('foot-name').hidden = hasLogo;
  if (hasLogo) { $('wordmark-logo').src = club.logo; $('foot-logo').src = club.logo; }
  $('wordmark').innerHTML = `${esc(club.clubName)}${club.tagline ? `<br><span>${esc(club.tagline)}</span>` : ''}`;
  $('foot-name').innerHTML = `${esc(club.clubName)} <span>${esc(club.tagline)}</span>`;
  fitWordmark();
}
/** Shrinks the idle-screen wordmark until the longest line fits the stage. */
function fitWordmark() {
  const el = $('wordmark');
  let size = 300;
  el.style.fontSize = `${size}px`;
  while (size > 80 && (el.scrollWidth > 1728 || el.offsetHeight > 820)) { size -= 10; el.style.fontSize = `${size}px`; }
}
const flagPal = () => undefined;
/** The driver's class, as a tag in front of their car. */
const clsTag = (name) => (name ? `<span class="cls">${esc(name)}</span>` : '');

// ---------- connection ----------
const api = connect({
  as: 'public',   // a screen people can see never needs operator messages (the roster, contacts)
  onState: (s) => { state = s; render(); },
  onLap: (lap) => onLap(lap),
  onSettings: (s) => applySettings(s),
  onStatus: (ok) => $('offline').classList.toggle('on', !ok),
});
document.fonts?.ready.then(fitWordmark);

// Fullscreen on double-click (or the F key)
addEventListener('dblclick', () => document.documentElement.requestFullscreen?.());
addEventListener('keydown', (e) => { if (e.key === 'f') document.documentElement.requestFullscreen?.(); });

// ---------- which screen to show ----------
// ?view=espera|live (or auto): a preview that shows what the big screen would show with that choice, without
// changing the real one (the Operator's Big screen widget uses three of these as thumbnails).
const PREVIEW = new URLSearchParams(location.search).get('view');
function screenFor(s) {
  const override = PREVIEW === null ? s.screenOverride : PREVIEW === 'auto' ? null : PREVIEW;
  if (override === 'espera') return 'espera';
  if (override === 'live' && s.standings.length) return 'live';
  switch (s.phase) {
    case 'idle': return 'espera';
    case 'grid': return 'grid';
    case 'countdown': return 'contagem';
    case 'running':
    case 'finishing': return 'live';
    case 'finished': return 'podio';
  }
  return 'espera';
}

const LAST_FLAG_HOLD_MS = 1700;
let current = null;
let transition = null;                // { start } while the flag sweeps from live to podium
function setScreen(id) {
  document.querySelectorAll('.screen').forEach((el) => el.classList.toggle('on', el.id === id));
}
function show(id) {
  if (current === id) return;
  const from = current;
  current = id;
  if (id === 'podio' && from === 'live') {
    // wait for the last driver's finish flag to show on their row (~0.7 s) + 1 s,
    // then the transition flag sweeps the screen; the podium comes in when it covers everything
    transition = { start: performance.now() + LAST_FLAG_HOLD_MS, swapped: false };
    return;
  }
  transition = null;
  $('flag').getContext('2d').clearRect(0, 0, 1920, 1080);
  if (id !== 'podio') confetti.clear();
  if (id === 'live' && from !== null) settleRows();
  setScreen(id);
}
/** Coming back to the standings (e.g. chosen after the race): a hidden screen replays its CSS animations when it
 *  shows again, so the last overtakes would play once more. Clear them and put the rows straight in place. */
function settleRows() {
  rowsEl.classList.add('settle');
  for (const el of rowEls.values()) {
    // every one-shot effect: overtakes, finish flash, best-lap shine and the lap-time highlight
    el.classList.remove('passer', 'passed', 'tagged', 'done', 'flash', 'c-brilho');
    el.querySelector('.pos')?.classList.remove('roll-up', 'roll-down');
    el.querySelector('.gap')?.classList.remove('flip');
    el.querySelectorAll('.hit, .pop').forEach((c) => c.classList.remove('hit', 'pop'));
  }
  requestAnimationFrame(() => requestAnimationFrame(() => rowsEl.classList.remove('settle')));
}

let heatKey = '';
function render() {
  if (!state) return;
  // new heat: forget what happened in the previous one (positions, finishes, deltas)
  const hk = `${state.config?.heatName}|${state.greenAt ?? ''}`;
  if (hk !== heatKey || ['idle', 'grid', 'countdown'].includes(state.phase)) {
    heatKey = hk;
    mem.clear();
    for (const el of rowEls.values()) { const c = el.querySelector('canvas.chk'); c.getContext('2d').clearRect(0, 0, c.width, c.height); delete c.dataset.drawn; }
  }
  const scr = screenFor(state);
  show(scr);
  renderNext(scr);
  if (scr === 'grid') renderGrid();
  // until the transition swaps screens, live keeps updating (the last car across gets its flag)
  if (scr === 'live' || (scr === 'podio' && transition && !transition.swapped)) renderLive();
  if (scr === 'podio') renderPodium(!(transition && !transition.swapped));   // only animate if the flag is still going to swap the screen
}

// ---------- NEXT HEAT (footer) ----------
let nextShown = '';
function renderNext(scr) {
  const n = state.nextHeat;
  const sameAsGrid = n && state.config && state.phase === 'grid' && n.heatName === state.config.heatName;
  const show = n && n.entries.length && scr !== 'contagem' && !sameAsGrid;
  const el = $('next');
  el.classList.toggle('on', !!show);
  if (!show) return;
  const key = JSON.stringify(n) + JSON.stringify(state.cars.map((c) => [c.color, c.color2]));
  if (key === nextShown) return;
  nextShown = key;
  const color = (id) => { const c = state.cars.find((x) => x.id === id); return c ? livery(c.color, c.color2) : 'var(--fg-35)'; };
  // one class for the whole heat is said once, under the heat name; a mixed heat says it per driver
  const one = n.entries.every((e) => e.className === n.entries[0].className) ? n.entries[0].className : null;
  el.innerHTML = `<div class="k">Next<b>${esc(n.heatName)}${one ? `, ${esc(one)}` : ''}</b></div>
    <div class="who">${n.entries.map((e) => `<span class="p"><i style="background:${esc(color(e.carId))}"></i>${esc(displayName(e.driver).split(' ')[0])}${one ? '' : clsTag(e.className)}</span>`).join('')}</div>`;
}

// ---------- GRID ----------
function renderGrid() {
  const cfg = state.config;
  $('grid-title').textContent = cfg.heatName;
  const d = state.display;   // labels come from the heat's format (src/formats)
  $('grid-eyebrow').textContent = d.gridTitle;
  $('grid-meta').innerHTML = `<b>${esc(d.goal)}</b>${esc(d.goalNote)}`;
  $('grid-list').classList.toggle('many', state.standings.length > 6);
  $('grid-list').innerHTML = state.standings.map((s) => `
    <div class="grid-item">
      <div class="bar" style="background:${esc(livery(s.color, s.color2))}"></div>
      <div><div class="who">${esc(displayName(s.driver))}</div><div class="car">${clsTag(s.className)}${esc(carLabel({ id: s.carId, number: s.carNumber, name: s.carName }))}</div></div>
    </div>`).join('');
}

// ---------- COUNTDOWN ----------
function renderCountdown() {
  if (!state || state.phase !== 'countdown') { lastCount = null; return; }
  const left = state.countdownEndsAt - api.now();
  const n = left > 0 ? String(Math.ceil(left / 1000)) : 'GO';
  if (n !== lastCount) {
    lastCount = n;
    const el = $('count-n');
    el.textContent = n;
    el.classList.toggle('go', n === 'GO');
    el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
  }
}

// ---------- LIVE ----------
const mem = new Map();                // per-car memory between states (to detect events)
const restart = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };
const dd = (ms) => ms == null ? '' : `<span class="dd ${ms < 0 ? 'down' : ''}">${ms < 0 ? '−' : '+'}${(Math.abs(ms) / 1000).toFixed(3)}</span>`;
const gapText = (g) => !g ? '' : g.kind === 'leader' ? '—' : g.kind === 'laps' ? `+${g.laps} lap${g.laps > 1 ? 's' : ''}` : g.kind === 'time' ? `+${(g.ms / 1000).toFixed(3)}` : '';
const ROW_W = 1728 + 96;              // row width + stage left margin (where the finish flag starts)

function renderLive() {
  const cfg = state.config;
  $('live-title').textContent = cfg.heatName;
  $('live-eyebrow').textContent = state.display.title;

  const n = state.standings.length;
  const rowH = Math.min(150, Math.floor(620 / Math.max(n, 1)));
  const scale = rowH / 150;
  const racing = state.phase === 'running';
  const raceBestMs = state.raceBest?.ms ?? null;

  const seen = new Set();
  for (const s of state.standings) {
    seen.add(s.carId);
    let el = rowEls.get(s.carId);
    let m = mem.get(s.carId);
    if (!el) {
      el = document.createElement('div');
      el.className = 'row';
      el.innerHTML = `<div class="streaks"></div><div class="sweep"></div><div class="flashx"></div><canvas class="chk"></canvas>
        <div class="in"><div class="pos"><span></span></div><div class="bar"></div><div class="who"><div class="name"></div><div class="car"></div></div>
        <div class="laps"></div><div class="gap"></div><div class="last"></div><div class="best"></div></div>
        <div class="tag"></div><div class="shine"></div>`;
      rowsEl.appendChild(el);
      rowEls.set(s.carId, el);
    }
    if (!m) {
      // first time we see this car (or the screen just opened): don't animate the past
      m = { pos: s.pos, laps: s.laps, best: s.bestLapMs, gapAtLap: s.gap?.kind === 'time' ? s.gap.ms : null,
            lastDelta: null, gapDelta: null, lapsDown: s.gap?.kind === 'laps' ? s.gap.laps : 0,
            finished: s.finished, doneAt: s.finished ? -1e9 : null, starWait: 0 };
      mem.set(s.carId, m);
    }

    // --- events since the last state ---
    if (s.laps > m.laps) {
      if (s.lastLapMs != null && m.best != null) m.lastDelta = s.lastLapMs - m.best;   // against their own best
      const g = s.gap?.kind === 'time' ? s.gap.ms : null;
      m.gapDelta = g != null && m.gapAtLap != null ? g - m.gapAtLap : null;             // closed in or dropped back
      m.gapAtLap = g;
    }
    if (racing && s.pos < m.pos) {                       // gained a position
      el.classList.remove('passed');
      restart(el, 'passer');
      el.querySelector('.tag').textContent = `▲ ${m.pos - s.pos}`;
      restart(el, 'tagged');
      restart(el.querySelector('.pos'), 'roll-up');
    } else if (racing && s.pos > m.pos) {                // lost a position
      el.classList.remove('passer');
      restart(el, 'passed');
      restart(el.querySelector('.pos'), 'roll-down');
    }
    const down = s.gap?.kind === 'laps' ? s.gap.laps : 0;
    if (racing && down > m.lapsDown) {                   // got lapped: only the gap rolls to "+1 lap"
      restart(el.querySelector('.gap'), 'flip');
    }
    if (s.finished && !m.finished) {                     // crossed after the chequered flag
      restart(el, 'done');
      m.doneAt = performance.now();
    }
    m.pos = s.pos; m.laps = s.laps; m.best = s.bestLapMs; m.lapsDown = down; m.finished = s.finished;

    // --- draw the row ---
    el.style.setProperty('--c', s.color);
    el.style.height = `${rowH}px`;
    el.style.transform = `translateY(${(s.pos - 1) * rowH}px)`;
    el.classList.toggle('is-lapped', down > 0);
    el.querySelector('.pos span').textContent = s.pos;
    el.querySelector('.pos').style.fontSize = `${108 * scale}px`;
    el.querySelector('.bar').style.background = livery(s.color, s.color2);
    el.querySelector('.name').textContent = displayName(s.driver);
    el.querySelector('.name').style.fontSize = `${76 * scale}px`;
    el.querySelector('.car').innerHTML = `${clsTag(s.className)}${esc(s.carName)}`;
    el.querySelector('.laps').textContent = s.laps;
    el.querySelector('.laps').style.fontSize = `${96 * scale}px`;
    el.querySelector('.gap').innerHTML = s.started
      ? `${esc(gapText(s.gap))}${s.gap?.kind === 'time' && m.gapDelta ? dd(m.gapDelta) : ''}` : '';
    el.querySelector('.last').innerHTML = `${fmtLap(s.lastLapMs)}${s.lastLapMs != null ? dd(m.lastDelta) : ''}`;
    const best = el.querySelector('.best');
    best.innerHTML = `<span class="star">★</span>${fmtLap(s.bestLapMs)}${
      !s.hasRaceBest && s.bestLapMs != null && raceBestMs != null ? dd(s.bestLapMs - raceBestMs) : ''}`;
    best.classList.toggle('rb', s.hasRaceBest);
    best.classList.toggle('wait', performance.now() < m.starWait);

    const c = el.querySelector('canvas.chk');
    const ch = rowH + ROW_FLAG_PAD * 2;
    if (c.width !== ROW_W || c.height !== ch) {
      c.width = ROW_W; c.height = ch;
      c.style.width = `${ROW_W}px`; c.style.height = `${ch}px`; c.style.top = `${-ROW_FLAG_PAD}px`;
    }
  }
  for (const [id, el] of rowEls) if (!seen.has(id)) { el.remove(); rowEls.delete(id); mem.delete(id); }
}

/** Finish flag behind the number and name of those who have crossed. */
function drawRowFlags(now) {
  if (current !== 'live' && !transition) return;
  for (const [id, el] of rowEls) {
    const m = mem.get(id);
    const c = el.querySelector('canvas.chk');
    const ctx = c.getContext('2d');
    if (!m || m.doneAt == null) { if (c.dataset.drawn) { ctx.clearRect(0, 0, c.width, c.height); delete c.dataset.drawn; } continue; }
    const age = now - m.doneAt;
    if (age > 8000 && c.dataset.drawn === 'still') continue;     // has visibly stopped waving
    drawRowFlag(ctx, c.width, c.height, Math.min(age, 8000), flagPal());
    c.dataset.drawn = age > 8000 ? 'still' : '1';
  }
}

let lastSec = null;
function renderClock() {
  if (!state || current !== 'live') return;
  const cfg = state.config;
  const clock = $('clock'), v = $('clock-v');
  let text, final = false, lastLap = false;
  if (state.phase === 'finishing') {
    text = state.display.clock === 'countdown' ? '00:00' : `${state.leaderLaps}/${cfg.laps}`;
  } else if (state.display.clock === 'countdown') {
    const elapsed = state.phase === 'running' && state.greenAt ? api.now() - state.greenAt : state.elapsedMs;
    const left = cfg.durationMs - elapsed;
    text = fmtClock(left);
    final = state.phase === 'running' && left <= 10_000;          // last 10 s: grows and pulses
  } else {
    const lap = Math.min(state.leaderLaps + 1, cfg.laps);
    text = `${lap}/${cfg.laps}`;
    lastLap = state.phase === 'running' && lap === cfg.laps;      // the leader started the last lap
  }
  if (v.textContent !== text) {
    v.textContent = text;
    if (final || (lastLap && lastSec !== text)) restart(v, 'tick');
    lastSec = text;
  }
  clock.classList.toggle('final', final);
  clock.classList.toggle('flagged', state.phase === 'finishing');
  $('lastlap').classList.toggle('on', lastLap);
}

function onLap(lap) {
  const el = rowEls.get(lap.carId);
  if (!el) return;
  if (lap.raceBest && lap.lap > 1) {
    // new best lap of the heat: the shine crosses the row and the star pops in at the end
    const m = mem.get(lap.carId);
    if (m) m.starWait = performance.now() + 700;
    const cell = el.querySelector('.best');
    cell.classList.add('wait');
    restart(el, 'c-brilho');
    setTimeout(() => {
      if (m) m.starWait = 0;
      cell.classList.remove('wait');
      restart(cell, 'hit'); restart(cell, 'pop');
      setTimeout(() => cell.classList.remove('pop'), 600);
    }, 700);
  } else {
    restart(el, 'flash');
  }
}

// ---------- PODIUM ----------
const confetti = createConfetti($('confetti'));
const flagCtx = $('flag').getContext('2d');
let podiumKey = '';
let podiumTimers = [];

/** Builds the podium. `instant` = no animation (screen opened straight on the result). */
function renderPodium(instant) {
  const cfg = state.config;
  const key = cfg.heatName + JSON.stringify(state.standings.map((s) => [s.carId, s.pos, s.laps, s.bestLapMs]));
  if (key === podiumKey) return;
  podiumKey = key;
  $('podio-title').textContent = cfg.heatName;
  const N = Math.min(3, state.standings.length);
  const top = state.standings.slice(0, N);
  const bestMs = state.raceBest?.ms ?? null;
  const step = (s) => {
    if (!s) return '';
    const isBest = bestMs != null && s.bestLapMs === bestMs && state.display.highlightRaceBest;
    const laps = state.display.showLaps ? `<div class="stat"><span>Laps</span><b>${s.laps}</b></div>` : '';
    return `
      <div class="step p${s.pos}" data-place="${s.pos}">
        <div class="who">${esc(displayName(s.driver)).replace(' ', '<br>')}</div>
        <div class="car">${clsTag(s.className)}${esc(s.carName)}</div>
        <div class="block" style="--c1:${esc(s.color)};--c2:${esc(s.color2 || s.color)}">
          ${isBest ? '<div class="shine"></div>' : ''}
          <div class="place">${s.pos}</div>
          ${laps}
          <div class="stat ${isBest ? 'rb' : ''}"><span>Best</span><b>${fmtLap(s.bestLapMs)}</b></div>
        </div>
      </div>`;
  };
  const podium = $('podium');
  podium.classList.toggle('two', N === 2);
  podium.classList.toggle('one', N === 1);
  podium.innerHTML = N === 3 ? step(top[1]) + step(top[0]) + step(top[2]) : N === 2 ? step(top[1]) + step(top[0]) : step(top[0]);

  podiumTimers.forEach(clearTimeout);
  podiumTimers = [];
  confetti.clear();
  const sec = $('podio');
  const parts = () => [$('podio-head'), ...sec.querySelectorAll('.step, .stat.rb')];
  if (instant) {
    sec.classList.add('static');
    parts().forEach((el) => el.classList.add('in'));
    return;
  }
  sec.classList.remove('static');
  parts().forEach((el) => el.classList.remove('in'));
}

/** Podium timeline, counted from the start of the flag. */
function schedulePodiumReveal() {
  const at = (ms, fn) => podiumTimers.push(setTimeout(fn, ms));
  const N = $('podium').querySelectorAll('.step').length;
  at(FLAG_SWAP_MS + 150, () => $('podio-head').classList.add('in'));
  // after the flag leaves: a pause, then each driver comes in, from last to 1st
  let t = FLAG_MS + 400;
  for (let place = N; place >= 1; place--) {
    if (place < N) t += place === 1 ? 800 : 700;
    const p = place;
    at(t, () => $('podium').querySelector(`.step[data-place="${p}"]`)?.classList.add('in'));
  }
  at(t + 250, () => {                                   // confetti rain when 1st finishes rising
    const w = state?.standings[0];
    confetti.fire('chuva', { colors: [w?.color, w?.color2].filter(Boolean), origin: { x: 960, y: 400 }, theme: club.accent ? { accent: club.accent } : undefined });
  });
  at(t + 900, () => $('podium').querySelector('.step .shine')?.classList.add('on'));
  at(t + 1600, () => $('podium').querySelector('.stat.rb')?.classList.add('in'));
}

/** Transition flag + the screen swap halfway through it. */
function runTransition(now) {
  if (!transition) return;
  const age = now - transition.start;
  if (!transition.swapped && age >= FLAG_SWAP_MS) {
    transition.swapped = true;
    setScreen('podio');
    renderPodium(false);
    schedulePodiumReveal();
  }
  if (!drawTransitionFlag(flagCtx, age, flagPal())) { flagCtx.clearRect(0, 0, 1920, 1080); transition = null; }
}

// ---------- animation loop (clock and countdown) ----------
function loop(now) {
  renderCountdown();
  renderClock();
  runTransition(now);
  drawRowFlags(now);
  confetti.frame(now);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
