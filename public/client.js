// Server connection + formatting helpers shared by the screens.

export function connect({ onState, onLap, onLog, onError, onStatus, onHello, onSettings, onMessage }) {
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
    ws = new WebSocket(`ws://${location.host}/ws`);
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

/** 6.840  ·  1:02.340 */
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

/** First names + last initial: "Mary Ann Smith" → "MARY ANN S." fits the big screen better. */
export function displayName(name) {
  const parts = String(name ?? '').trim().split(/\s+/);
  if (parts.length <= 2) return parts.join(' ');
  return `${parts.slice(0, -1).join(' ')} ${parts.at(-1)[0]}.`;
}

/** Applies the club accent colour to the page (CSS variable --accent). */
export function applyAccent(accent, root = document.documentElement) {
  if (/^#[0-9a-f]{6}$/i.test(accent ?? '')) root.style.setProperty('--accent', accent);
  else root.style.removeProperty('--accent');
}

/** "#F5B400" → [245, 180, 0] */
export const hexRgb = (h) => { const n = parseInt(String(h).replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
