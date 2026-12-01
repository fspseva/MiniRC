// Track Lab, kept outside the app: tunes light, shadow and texture of the 3D track render.
//
//   1. open miniRC (or `npm start`) — the lab reads its tracks and saves the look into it
//   2. npm run track-lab          → http://localhost:1229
//
// Serves the lab pages, reuses the app's track modules (public/layout, three) and forwards /api and /ws to the
// app on APP_PORT (default 1228). Not shipped: the installer only packs electron/, src/ and public/.

import { createServer, request } from 'node:http';
import { connect as netConnect } from 'node:net';
import { readFile } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';

const HERE = import.meta.dirname;
const PUBLIC = join(HERE, '../../public');
const PORT = Number(process.env.LAB_PORT ?? 1229);
const APP_PORT = Number(process.env.APP_PORT ?? 1228);
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.webp': 'image/webp',
};

const server = createServer(async (req, res) => {
  const path = new URL(req.url ?? '/', 'http://x').pathname;
  if (path.startsWith('/api/')) {
    const up = request({ host: '127.0.0.1', port: APP_PORT, path: req.url, method: req.method, headers: req.headers }, (r) => {
      res.writeHead(r.statusCode ?? 502, r.headers); r.pipe(res);
    });
    up.on('error', () => { res.writeHead(502, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: 'app not running' })); });
    req.pipe(up);
    return;
  }
  // lab pages live here; the rest (track modules, three, fonts, base.css, client.js) comes from the app
  const own = path === '/' ? 'index.html' : path === '/track-lab.js' ? 'track-lab.js' : null;
  const file = own ? join(HERE, own) : join(PUBLIC, normalize(path).replace(/^(\.\.[/\\])+/, ''));
  if (!own && !file.startsWith(PUBLIC)) { res.writeHead(403); res.end(); return; }
  try {
    const buf = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(buf);
  } catch { res.writeHead(404); res.end(); }
});

// WebSocket (/ws): pipe the raw connection through to the app
server.on('upgrade', (req, socket, head) => {
  const up = netConnect(APP_PORT, '127.0.0.1', () => {
    up.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`);
    if (head?.length) up.write(head);
    up.pipe(socket); socket.pipe(up);
  });
  up.on('error', () => socket.destroy());
  socket.on('error', () => up.destroy());
});

server.listen(PORT, () => {
  console.log(`Track Lab: http://localhost:${PORT}  (tracks and saved look come from the app on :${APP_PORT})`);
});
