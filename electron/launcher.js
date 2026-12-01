// App panel (source choice, diagnostics). Talks to main.cjs through the preload bridge.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const NAMES = { sim: 'Simulator', easylap: 'EasyLAP USB' };
let status = { state: 'stopped' };
let poll = null;

function addLog(line) {
  const el = $('log');
  const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 20;
  el.textContent += line + '\n';
  if (el.textContent.length > 60000) el.textContent = el.textContent.slice(-40000);
  if (atBottom) el.scrollTop = el.scrollHeight;
}

function render() {
  const running = status.state === 'running';
  const starting = status.state === 'starting';
  $('escolha').style.display = running || starting ? 'none' : 'grid';
  $('painel').style.display = running || starting ? 'flex' : 'none';
  $('error').style.display = status.error ? 'block' : 'none';
  $('error').textContent = status.error ?? '';
  $('dotServ').className = 'dot ' + (running ? 'ok' : starting ? 'aviso' : 'erro');
  $('txtServ').textContent = `${NAMES[status.source] ?? '—'} · ${running ? 'server running' : status.state}`;
  $('ezOnly').style.display = status.source === 'easylap' ? '' : 'none';
  $('simOnly').style.display = status.source === 'sim' ? '' : 'none';
  $('diagTitle').textContent = status.source === 'easylap' ? 'EasyLAP diagnostics' : 'Simulator';
  document.querySelectorAll('[data-open=operator],[data-open=screen]').forEach((b) => (b.disabled = !running));
  if (running && !poll) { tick(); poll = setInterval(tick, 1000); }
  if (!running && poll) { clearInterval(poll); poll = null; }
}

const ago = (iso) => { if (!iso) return ''; const s = Math.round((Date.now() - Date.parse(iso)) / 1000); return s < 60 ? `${s} s ago` : `${Math.round(s / 60)} min ago`; };

function verdict(d) {
  if (d.source !== 'easylap') {
    return ['ok', 'Simulator running. Set up a heat in the Operator and press Start: the virtual cars lap on their own.'];
  }
  const ez = d.easylap ?? {};
  const listed = (d.hidDevices ?? []).some((h) => h.easylap);
  if (d.hidError) return ['erro', `Couldn't read the USB device list: ${d.hidError}`];
  if (!ez.opened && !listed) return ['erro', "The EasyLAP doesn't show up on USB (looking for Silicon Labs CP2110, 10C4:86B9). Check the cable and that the device has power."];
  if (!ez.opened) return ['erro', `The EasyLAP is on USB but didn't open: ${ez.lastError ?? 'retrying…'}`];
  if (ez.passings > 0) return ['ok', `Crossings read ✔ — the Robitronic protocol matches. Last: transponder ${ez.lastPassing.uid} ${ago(ez.lastPassing.at)}.`];
  if (ez.clocks > 0) return ['ok', 'The device speaks the expected protocol (its clock is coming in) ✔. Now pass a car with a transponder over the loop.'];
  if (ez.bytesRx > 0) return ['aviso', 'Bytes are arriving, but not in the expected format. Do one crossing, then press "Export diagnostics" and share the file.'];
  return ['aviso', 'Device open, but no bytes yet. Is it powered, with the loop/antenna connected? Wait a few seconds.'];
}

async function tick() {
  let d;
  try { d = await minirc.fetch('/api/diag'); } catch { return; }
  const [cls, txt] = verdict(d);
  $('dotDiag').className = 'dot ' + cls;
  $('veredito').textContent = txt;
  $('lastTag').textContent = d.lastTag ? `${d.lastTag.tag}${d.lastTag.carId ? ` (car ${d.lastTag.carId})` : ' (no car)'}` : '—';
  if (d.source !== 'easylap') return;
  const ez = d.easylap ?? {};
  $('nBytes').textContent = ez.bytesRx ?? 0;
  $('nClocks').textContent = ez.clocks ?? 0;
  $('nPass').textContent = ez.passings ?? 0;
  $('opened').textContent = ez.opened ? `${ez.opened} · ${ago(ez.openedAt)}` : 'no';
  $('lastErr').textContent = ez.lastError ?? '—';
  const lp = ez.lastPassing;
  const car = lp && d.cars.find((c) => c.tag === String(lp.uid));
  $('lastPass').textContent = lp ? `transponder ${lp.uid} · ${lp.hits} hits · signal ${lp.strength} · ${ago(lp.at)}${car ? ` · car ${car.id} (${car.name})` : ' · no car yet'}` : '—';
  $('garbage').textContent = ez.garbageBytes ?? 0;
  $('hex').textContent = ez.lastRxHex || '—';
  const hid = d.hidDevices ?? [];
  $('nHid').textContent = hid.length;
  $('hid').innerHTML = hid.map((h) => `<tr class="${h.easylap ? 'ez' : ''}"><td>${h.vid}:${h.pid}</td><td>${esc(h.manufacturer)}</td><td>${esc(h.product)}${h.easylap ? ' ← EasyLAP' : ''}</td><td>${h.usagePage ?? ''}${h.usage != null ? '/' + h.usage : ''}</td></tr>`).join('');
}

document.querySelectorAll('.fonte').forEach((b) => b.addEventListener('click', async () => {
  status = { ...status, state: 'starting', source: b.dataset.src, error: null };
  render();
  await minirc.start(b.dataset.src);
}));
document.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => minirc.open(b.dataset.open)));
$('switch').addEventListener('click', async () => { await minirc.stop(); });
$('export').addEventListener('click', async () => {
  const b = $('export');
  b.disabled = true; b.textContent = 'Exporting…';
  try { const f = await minirc.exportDiag(); b.textContent = f ? 'Exported ✔ (share the file)' : 'Export diagnostics (.zip)'; }
  catch (e) { b.textContent = 'Export failed'; addLog(String(e)); }
  setTimeout(() => { b.disabled = false; b.textContent = 'Export diagnostics (.zip)'; }, 4000);
});

minirc.onLog(addLog);
minirc.onStatus((s) => { status = s; render(); });
minirc.init().then((i) => {
  status = i.status;
  $('version').textContent = `version ${i.version}`;
  $('footer').textContent = `Data and logs: ${i.dataDir}`;
  i.log.forEach(addLog);
  render();
});
