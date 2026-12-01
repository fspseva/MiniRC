// Big screen: force what it shows (automatic, club logo, standings).

const HTML = `
  <h2 style="margin-top:24px">Big screen</h2>
  <div class="screens" id="screens">
    <button class="btn on" data-s="">Automatic</button>
    <button class="btn" data-s="espera">Club logo</button>
    <button class="btn" data-s="live">Standings</button>
  </div>`;

export default {
  id: 'big-screen',
  mount(el, ctx) {
    el.innerHTML = HTML;
    const screens = el.querySelector('#screens');
    screens.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      ctx.send({ type: 'screen', screen: b.dataset.s || null });
    });
    ctx.on('state', (s) => {
      screens.querySelectorAll('button').forEach((b) => b.classList.toggle('on', (b.dataset.s || null) === s.screenOverride));
    });
  },
};
