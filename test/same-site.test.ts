// Only this app's own pages may use it: other websites open in the same browser can't send commands.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { WebSocket } from 'ws';
import { Http, json, readJson, allowedHost } from '../src/server/http.ts';
import { Hub } from '../src/server/hub.ts';
import { refuse } from '../src/server/http.ts';

async function start() {
  const http = new Http('/tmp');
  let posted = 0;
  http.route('POST /api/settings', async (req, res) => { await readJson(req); posted++; json(res, 200, { ok: true }); });
  http.route('GET /api/settings', (_q, res) => json(res, 200, { ok: true }));
  const hub = new Hub();
  const server = createServer(http.handle);
  hub.attach(server, refuse);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as any).port;
  return { port, server, posted: () => posted };
}

/** Raw request, so Host and Origin can be anything (fetch won't let us set them). */
function call(port: number, opts: { method?: string; host?: string; origin?: string; type?: string; body?: string; path?: string }) {
  return new Promise<number>((ok, no) => {
    const headers: Record<string, string> = { host: opts.host ?? `localhost:${port}` };
    if (opts.origin) headers.origin = opts.origin;
    if (opts.type) headers['content-type'] = opts.type;
    const r = request({ host: '127.0.0.1', port, path: opts.path ?? '/api/settings', method: opts.method ?? 'GET', headers }, (res) => { res.resume(); ok(res.statusCode!); });
    r.on('error', no);
    r.end(opts.body);
  });
}

function ws(port: number, origin: string, host = `localhost:${port}`) {
  return new Promise<'open' | 'refused'>((ok) => {
    const s = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { origin, host } });
    s.on('open', () => { s.close(); ok('open'); });
    s.on('error', () => ok('refused'));
  });
}

test('allowed hosts: IPs, localhost, this computer, local-network names; not public domains', () => {
  for (const h of ['localhost:1228', '127.0.0.1:1228', '192.168.1.20:1228', '[::1]:1228', 'racepc.local', 'pc.lan:1228', 'x.home.arpa']) assert.ok(allowedHost(h), h);
  for (const h of ['evil.com', 'localhost.evil.com', 'rebind.attacker.net:1228', '', undefined]) assert.ok(!allowedHost(h), String(h));
});

test('HTTP: own pages, tablets and tools work; other websites and DNS rebinding are refused', async () => {
  const { port, server, posted } = await start();
  try {
    const body = '{"clubName":"x"}';
    // the app's own page, a tablet by IP, Track Lab (its own port: Origin and Host still match), a tool without Origin
    assert.equal(await call(port, { method: 'POST', origin: `http://localhost:${port}`, type: 'application/json', body }), 200);
    assert.equal(await call(port, { method: 'POST', host: '192.168.1.20:1228', origin: 'http://192.168.1.20:1228', type: 'application/json', body }), 200);
    assert.equal(await call(port, { method: 'POST', host: 'localhost:1229', origin: 'http://localhost:1229', type: 'application/json', body }), 200);
    assert.equal(await call(port, { method: 'POST', type: 'application/json', body }), 200);
    assert.equal(posted(), 4);
    // attacks
    assert.equal(await call(port, { method: 'POST', origin: 'https://evil.com', type: 'application/json', body }), 403, 'cross-site fetch');
    assert.equal(await call(port, { method: 'POST', origin: `http://localhost:${port}`, type: 'text/plain', body }), 415, 'form-style post');
    assert.equal(await call(port, { method: 'POST', origin: 'null', type: 'application/json', body }), 403, 'sandboxed page');
    assert.equal(await call(port, { host: 'rebind.attacker.net:1228', origin: 'http://rebind.attacker.net:1228' }), 403, 'DNS rebinding');
    assert.equal(posted(), 4);
  } finally { server.close(); }
});

test('WebSocket: own pages connect; other websites are refused', async () => {
  const { port, server } = await start();
  try {
    assert.equal(await ws(port, `http://localhost:${port}`), 'open');
    assert.equal(await ws(port, 'http://192.168.1.20:1228', '192.168.1.20:1228'), 'open');
    assert.equal(await ws(port, 'https://evil.com'), 'refused');
    assert.equal(await ws(port, 'http://rebind.attacker.net:1228', 'rebind.attacker.net:1228'), 'refused');
  } finally { server.close(); }
});
