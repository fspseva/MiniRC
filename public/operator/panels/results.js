// Today's results, with the result image of each driver (download or copy).

import { esc, fmtLap, livery } from '/client.js';
import { COPY_ICON } from '../ui.js';

export default {
  id: 'results',
  mount(el, ctx) {
    el.innerHTML = `<header class="w-head"><h2>Today's results</h2><div class="w-actions"><button class="btn sm" id="b-grid-calc">Calculate race grid and heats</button></div></header><div id="res"></div>`;
    el.querySelector('#b-grid-calc').onclick = () => ctx.openPage('race-grid');
    const res = el.querySelector('#res');

    function render(data) {
      const heats = data?.heats ?? [];
      res.innerHTML = heats.length ? heats.map((h) => `
        <div class="heat">
          <div class="heat-h"><b>${esc(h.name)}</b> <small>${esc(String(h.label ?? h.kind).toLowerCase())} at ${new Date(h.finishedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
            <span class="ra">
              <button class="btn sm" data-heat-img="${h.id}" title="download the image of the whole heat">Image</button>
              <a class="btn sm" href="/api/results/file?heat=${h.id}&type=pdf" download title="download the results as a PDF">PDF</a>
              <a class="btn sm" href="/api/results/file?heat=${h.id}&type=json" download title="download the results as a JSON file">JSON</a>
            </span></div>
          ${h.results.map((r) => `
            <div class="res-row">
              <span class="rp">${r.pos}</span>
              <span class="rn"><span class="sw" style="background:${esc(livery(r.carColor, r.carColor2))}"></span> ${esc(r.driver)}<small>${r.laps} laps, best ${fmtLap(r.bestMs)}</small></span>
              <span class="ra">
                <button class="btn sm" data-img="${r.id}" title="download the result image">Image</button>
                <button class="btn sm icon" data-copy="${r.id}" title="copy the result image">${COPY_ICON}</button>
              </span>
            </div>`).join('')}
        </div>`).join('') : '<div class="empty">Results show up here when each heat finishes.</div>';
    }
    res.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.heatImg) ctx.results.downloadHeat(Number(b.dataset.heatImg));
      else if (b.dataset.img) ctx.results.download(Number(b.dataset.img));
      else if (b.dataset.copy) ctx.results.copy(Number(b.dataset.copy), b);
    });
    ctx.on('results-loaded', render);
    render(ctx.results.get());
  },
};
