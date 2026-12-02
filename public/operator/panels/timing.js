// Timing page: which timing device is in use, the connection, the last transponder read, diagnostics and the log.
// The device itself is chosen by the admin ("source" in minirc.config.json, or the desktop app's launcher).

import { carLabel } from '/client.js';

const SOURCES = { simulator: 'Simulator (no hardware)', kyosho: 'Kyosho reader', easylap: 'EasyLAP USB' };

export default {
  id: 'timing',
  mount(el, ctx) {
    el.innerHTML = `
      <div class="w-head"><h2>Timing</h2><button class="btn sm" id="diag">Export diagnostics</button></div>
      <dl class="kv">
        <dt>Device</dt><dd id="src">—</dd>
        <dt>Server</dt><dd id="conn">—</dd>
        <dt>Last read</dt><dd id="tag">No transponder read yet.</dd>
        <dt>Access</dt><dd id="acc">—</dd>
      </dl>
      <div class="hint">The timing device is set by whoever installs the app: "source" in minirc.config.json, or the buttons when the desktop app opens.</div>
      <h2 style="margin-top:24px">Log</h2>
      <div class="log-box" id="tlog"></div>`;
    const $ = (id) => el.querySelector(`#${id}`);
    ctx.on('hello', (h) => { $('src').textContent = SOURCES[h.source] ?? h.source; });
    ctx.on('status', (ok) => { $('conn').textContent = ok ? 'connected' : 'offline'; });
    ctx.on('tag', (m) => {
      const car = ctx.state?.cars.find((c) => c.id === m.carId);
      $('tag').textContent = `${m.tag} → ${car ? carLabel(car) : 'not registered'} at ${new Date(m.t).toLocaleTimeString()}`;
    });
    const access = () => {
      const app = ctx.app ?? {};
      $('acc').innerHTML = app.pin ? 'Operator PIN on: other devices need the PIN to run races.' : 'No operator PIN: every device on the network can run races. Set <code>"operatorPin"</code> in minirc.config.json to change that.';
    };
    ctx.on('app', access);
    ctx.on('log', (m) => { $("tlog").textContent = `${new Date().toLocaleTimeString('en-GB')}  ${m}\n${$("tlog").textContent}`.slice(0, 20000); });
    $('diag').onclick = async () => {
      const d = await (await fetch('/api/diag')).json();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' }));
      a.download = `minirc-diagnostics-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    access();
  },
};
