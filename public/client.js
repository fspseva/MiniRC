// Server connection + formatting helpers shared by the screens.

/** as: 'public' asks for less than this device may do (a kiosk never gets operator messages). */
export function connect({ onState, onLap, onLog, onError, onStatus, onHello, onSettings, onMessage, as }) {
  let ws;
  let retry = 0;
  const api = {
    offset: 0, // serverNow - Date.now()
    send(msg) {
      if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
    },
    now() { return Date.now() + api.offset; },
  };
  const open = () => {
    ws = new WebSocket(`ws://${location.host}/ws${as ? `?as=${as}` : ''}`);
    ws.onopen = () => { retry = 0; onStatus?.(true); };
    ws.onclose = () => {
      onStatus?.(false);
      setTimeout(open, Math.min(5000, 300 * 2 ** retry++));
    };
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.type === 'state') {
        api.offset = msg.state.serverNow - Date.now();
        onState?.(msg.state);
      } else if (msg.type === 'lap') onLap?.(msg.lap);
      else if (msg.type === 'log') onLog?.(msg.message);
      else if (msg.type === 'error') onError?.(msg.message);
      else if (msg.type === 'hello') onHello?.(msg);
      else if (msg.type === 'settings') { applyAccent(msg.settings?.accent); onSettings?.(msg.settings); }
      else onMessage?.(msg);
    };
  };
  open();
  return api;
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** 6.840  or  1:02.340 */
export function fmtLap(ms) {
  if (ms == null) return '—';
  const s = ms / 1000;
  if (s < 60) return s.toFixed(3);
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(3).padStart(6, '0')}`;
}

/** 04:59 */
export function fmtClock(ms) {
  const t = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

export function fmtGap(g) {
  if (!g) return '';
  if (g.kind === 'leader') return 'LEADER';
  if (g.kind === 'laps') return `+${g.laps} ${g.laps === 1 ? 'LAP' : 'LAPS'}`;
  if (g.kind === 'time') return `+${(g.ms / 1000).toFixed(3)}`;
  return '';
}

/** "Car 3" for a car still called that; "Red Bull (car 3)" once it has its own name. */
export function carLabel(c) {
  const name = String(c?.name ?? '').trim();
  return !name || name.toLowerCase() === `car ${c.id}`.toLowerCase() ? `Car ${c.id}` : `${name} (car ${c.id})`;
}

/** A car's colours as a CSS background: one colour, or two cut horizontally (top half, bottom half) for two-colour liveries. */
export function livery(color, color2) {
  const ok = (c) => /^#[0-9a-f]{6}$/i.test(c ?? '');
  if (!ok(color)) return 'var(--fg-35)';
  return ok(color2) ? `linear-gradient(180deg, ${color} 0 50%, ${color2} 50% 100%)` : color;
}

const CAR_DRIVER = 'Driver of ';

/** A stand-in driver name for whoever has this car: "Driver of Pink Trackday". */
export function carDriverName(c) {
  const name = String(c?.name ?? '').trim();
  return `${CAR_DRIVER}${name || `Car ${c.id}`}`;
}

/** First names + last initial: "Mary Ann Smith" → "MARY ANN S." fits the big screen better. */
export function displayName(name) {
  const parts = String(name ?? '').trim().split(/\s+/);
  if (String(name ?? '').startsWith(CAR_DRIVER)) return parts.join(' '); // the end is the car's name, not a surname
  if (parts.length <= 2) return parts.join(' ');
  return `${parts.slice(0, -1).join(' ')} ${parts.at(-1)[0]}.`;
}

/** One word for a driver where space is tight: the first name, or the car's name for a stand-in. */
export function shortName(name) {
  const full = displayName(name);
  return full.startsWith(CAR_DRIVER) ? full.slice(CAR_DRIVER.length) : full.split(' ')[0];
}

/** Applies the club accent colour to the page (CSS variable --accent). */
export function applyAccent(accent, root = document.documentElement) {
  if (/^#[0-9a-f]{6}$/i.test(accent ?? '')) root.style.setProperty('--accent', accent);
  else root.style.removeProperty('--accent');
}

/** "#F5B400" → [245, 180, 0] */
export const hexRgb = (h) => { const n = parseInt(String(h).replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
