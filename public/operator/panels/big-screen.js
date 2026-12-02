// Big screen: one live thumbnail per choice of what the big screen shows. Each is the real /screen page with
// ?view=…, scaled down. The one in use is highlighted; clicking another switches the big screen to it.
//
// Two rules keep them inside the widget, however it's sized:
//   1. grid: for N views, try every number of columns (1…N) and keep the one that gives the biggest thumbnail;
//   2. scale: a thumbnail is the biggest 16:9 that fits its cell, limited by width or by height.
// To offer another view, add it to VIEWS (and teach public/screen.js its ?view=).

const VIEWS = [
  { s: '', view: 'auto', label: 'Automatic' },
  { s: 'espera', view: 'espera', label: 'Club logo' },
  { s: 'live', view: 'live', label: 'Standings' },
];
const GAP = 10;        // px between thumbnails
const MAX = 320;       // px: thumbnails stop growing here

/** Columns and thumbnail width (px) that fit n 16:9 thumbnails in w × h with the biggest size. */
export function bestGrid(n, w, h) {
  let best = { cols: 1, tw: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const tw = Math.min((w - (cols - 1) * GAP) / cols, ((h - (rows - 1) * GAP) / rows) * (16 / 9));
    if (tw > best.tw) best = { cols, tw };
  }
  return { cols: best.cols, tw: Math.max(0, Math.min(MAX, Math.floor(best.tw))) };
}

const HTML = `
  <header class="w-head"><h2>Big screen</h2><div class="w-actions"><a class="btn sm" href="/screen" target="_blank" rel="noopener" title="Open the big screen" aria-label="Open the big screen">↗</a></div></header>
  <div class="bs-views" id="screens">
    ${VIEWS.map((v) => `
      <button type="button" class="bs-view" data-s="${v.s}" aria-pressed="false" title="Show ${v.label.toLowerCase()} on the big screen">
        <iframe src="/screen?view=${v.view}" title="${v.label}, live preview" tabindex="-1" loading="lazy"></iframe>
        <span class="bs-label">${v.label}</span>
      </button>`).join('')}
  </div>`;

export default {
  id: 'big-screen',
  mount(el, ctx) {
    el.innerHTML = HTML;
    const screens = el.querySelector('#screens');

    function fit() {
      // the space left under the head: the widget's height when it has a fixed one (on the canvas), else unlimited
      const w = screens.clientWidth;
      const fixed = getComputedStyle(el).overflowY !== 'visible';
      const h = fixed ? el.getBoundingClientRect().bottom - screens.getBoundingClientRect().top - (parseFloat(getComputedStyle(el).paddingBottom) || 0) : Infinity;
      const { cols, tw } = bestGrid(VIEWS.length, w, h);
      screens.style.setProperty('--cols', cols);
      screens.style.setProperty('--tw', `${tw}px`);
    }
    new ResizeObserver(fit).observe(el);
    fit();

    screens.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      ctx.send({ type: 'screen', screen: b.dataset.s || null });
    });
    ctx.on('state', (s) => {
      for (const b of screens.querySelectorAll('button')) {
        const on = (b.dataset.s || null) === s.screenOverride;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
      }
    });
  },
};
