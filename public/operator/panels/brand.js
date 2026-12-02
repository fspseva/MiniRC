// Brand page: club name, second line, accent colour and logo (shown on every screen).

import { esc } from '/client.js';

const HTML = `
  <form id="set-form">
    <div class="w-head"><h2>Brand</h2></div>
    <div class="row2">
      <div><label for="s-name">Club name</label><input id="s-name" maxlength="40" placeholder="Mini RC"></div>
      <div><label for="s-tag">Second line</label><input id="s-tag" maxlength="40" placeholder="Racing"></div>
    </div>
    <div class="field"><label for="s-accent-t">Accent colour</label>
      <div class="color-row"><input type="color" id="s-accent" aria-label="accent colour"><input type="text" id="s-accent-t" maxlength="7"></div>
    </div>
    <div class="field"><label>Logo</label>
      <div class="logo-box">
        <div class="prev" id="s-logo-prev">no logo</div>
        <div style="display:flex; flex-direction:column; gap:8px">
          <label class="btn sm" style="margin:0; text-align:center">Choose image…<input type="file" id="s-logo" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden></label>
          <button type="button" class="btn sm" id="s-logo-rm">Remove</button>
        </div>
      </div>
      <div class="hint">A PNG with a transparent background, or an SVG, works best. Up to 2 MB. Without a logo, the club name is shown. Used on the big screen, the kiosk and the result images.</div>
    </div>
    <div class="btns"><button class="btn primary" type="submit">Save</button><span id="s-msg" class="hint" style="align-self:center"></span></div>
  </form>`;

export default {
  id: 'brand',
  mount(el, ctx) {
    el.innerHTML = HTML;
    const $ = (id) => el.querySelector(`#${id}`);
    let pendingLogo;          // undefined = keep, null = remove, string = new data URL

    const showLogo = (url) => { $('s-logo-prev').innerHTML = url ? `<img src="${esc(url)}" alt="">` : 'no logo'; };
    function fill() {
      const s = ctx.settings;
      $('s-name').value = s.clubName;
      $('s-tag').value = s.tagline;
      $('s-accent').value = s.accent; $('s-accent-t').value = s.accent;
      pendingLogo = undefined;
      showLogo(s.logo);
      $('s-msg').textContent = '';
    }
    ctx.on('page', (id) => { if (id === 'brand') fill(); });
    ctx.on('settings', () => { if (!el.contains(document.activeElement) && pendingLogo === undefined) fill(); });

    $('s-accent').oninput = () => { $('s-accent-t').value = $('s-accent').value.toUpperCase(); };
    $('s-accent-t').oninput = () => { if (/^#[0-9a-f]{6}$/i.test($('s-accent-t').value)) $('s-accent').value = $('s-accent-t').value; };
    $('s-logo').onchange = () => {
      const f = $('s-logo').files[0]; if (!f) return;
      if (f.size > 2_000_000) { $('s-msg').textContent = 'That image is over 2 MB.'; return; }
      const rd = new FileReader();
      rd.onload = () => { pendingLogo = rd.result; showLogo(pendingLogo); };
      rd.readAsDataURL(f);
    };
    $('s-logo-rm').onclick = () => { pendingLogo = null; showLogo(null); };
    $('set-form').onsubmit = async (e) => {
      e.preventDefault();
      $('s-msg').textContent = 'Saving…';
      const body = { clubName: $('s-name').value, tagline: $('s-tag').value, accent: $('s-accent').value };
      if (pendingLogo !== undefined) body.logo = pendingLogo;
      try {
        const r = await (await fetch('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
        if (!r.ok) throw new Error(r.error);
        pendingLogo = undefined;
        $('s-msg').textContent = 'Saved. The big screen is updated.';
      } catch (err) { $('s-msg').textContent = err.message; }
    };
    fill();
  },
};
