// Access levels: without a PIN every screen is an operator; with one, only this computer and screens that typed it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage } from 'node:http';
import { WebSocket } from 'ws';
import { Access, deviceKey } from '../src/server/access.ts';
import { Hub } from '../src/server/hub.ts';
import { Http, json } from '../src/server/http.ts';

const req = (o: { ip?: string; url?: string; cookie?: string }) =>
  ({ url: o.url ?? '/ws', socket: { remoteAddress: o.ip ?? '192.168.1.30' }, headers: { cookie: o.cookie } }) as unknown as IncomingMessage;
const fakeRes = () => { const h: Record<string, string> = {}; return { h, setHeader: (k: string, v: string) => { h[k] = v; } } as any; };

test('no PIN: every screen is an operator (the app as it always was); ?as=public asks for less', () => {
  const a = new Access(undefined);
  assert.equal(a.protected, false);
  assert.equal(a.levelOf(req({})), 'operator');
  assert.equal(a.levelOf(req({ url: '/ws?as=public' })), 'public');
});

test('PIN: this computer is an operator; other devices are public until they type the PIN', () => {
  const a = new Access('2468');
  assert.equal(a.levelOf(req({ ip: '127.0.0.1' })), 'operator');
  assert.equal(a.levelOf(req({ ip: '::1' })), 'operator');
  assert.equal(a.levelOf(req({})), 'public');
  assert.deepEqual(a.login('1111', fakeRes()), { ok: false, error: 'Wrong PIN.' });
  const res = fakeRes();
  assert.deepEqual(a.login('2468', res), { ok: true });
  const cookie = res.h['set-cookie'].split(';')[0];
  assert.match(res.h['set-cookie'], /HttpOnly; SameSite=Strict/);
  assert.equal(a.levelOf(req({ cookie })), 'operator');
  assert.equal(a.levelOf(req({ cookie: 'minirc_session=forged' })), 'public');
  a.logout(req({ cookie }), fakeRes());
  assert.equal(a.levelOf(req({ cookie })), 'public');
});

test('PIN: a device with too many wrong tries waits (other devices don\'t); a bad PIN in the config is ignored', () => {
  const a = new Access('2468');
  for (let i = 0; i < 5; i++) a.login('0000', fakeRes(), '10.0.0.9');
  assert.match(a.login('2468', fakeRes(), '10.0.0.9').error!, /Too many tries\. Wait 1 min/);
  assert.deepEqual(a.login('2468', fakeRes(), '10.0.0.7'), { ok: true });   // another device logs in fine
  assert.equal(new Access('12').protected, false);
  assert.equal(new Access(1234).protected, false);
});

test('hub: public screens get public messages only and can send only public commands', async () => {
  const hub = new Hub();
  let ran = 0;
  hub.command('start', () => { ran++; });
  hub.command('kiosk.join', () => { ran += 10; }, 'public');
  hub.onConnect((send) => send({ type: 'secret' }));
  hub.onConnect((send) => send({ type: 'hi' }), 'public');
  const server = createServer();
  hub.attach(server, () => null, (r) => (r.url?.includes('as=public') ? 'public' : 'operator'));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as any).port;
  const open = (q: string) => new Promise<{ ws: WebSocket; got: any[] }>((ok) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws${q}`);
    const got: any[] = [];
    ws.on('message', (d) => got.push(JSON.parse(String(d))));
    ws.on('open', () => ok({ ws, got }));
  });
  try {
    const pub = await open('?as=public'), op = await open('');
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(pub.got.map((m) => m.type), ['access', 'hi']);
    assert.deepEqual(op.got.map((m) => m.type), ['access', 'secret', 'hi']);
    hub.broadcast({ type: 'queue' });
    hub.broadcast({ type: 'state' }, 'public');
    pub.ws.send(JSON.stringify({ type: 'start' }));
    pub.ws.send(JSON.stringify({ type: 'kiosk.join' }));
    op.ws.send(JSON.stringify({ type: 'start' }));
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(ran, 11);
    assert.deepEqual(pub.got.slice(2).map((m) => m.type).sort(), ['error', 'state']);
    assert.match(pub.got.find((m) => m.type === 'error').message, /no operator access/);
    assert.deepEqual(op.got.slice(3).map((m) => m.type), ['queue', 'state']);
    pub.ws.close(); op.ws.close();
  } finally { server.close(); }
});

test('http: operator routes and pages need access; public ones don\'t', async () => {
  const http = new Http('/tmp');
  http.levelOf = () => 'public';
  http.route('GET /api/secret', (_q, res) => json(res, 200, {}));
  http.route('GET /api/open', (_q, res) => json(res, 200, {}), 'public');
  http.page('/operator', '/operator.html');
  const server = createServer(http.handle).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  try {
    assert.equal((await fetch(`${base}/api/secret`)).status, 401);
    assert.equal((await fetch(`${base}/api/open`)).status, 200);
    const r = await fetch(`${base}/operator?layout=x`, { redirect: 'manual' });
    assert.equal(r.status, 302);
    assert.equal(r.headers.get('location'), '/login?next=%2Foperator%3Flayout%3Dx');
  } finally { server.close(); }
});

test('PIN: many addresses can\'t get around the limit (overall cap, IPv6 grouped by /64)', () => {
  assert.equal(deviceKey('2001:db8:1:2:aaaa::1'), deviceKey('2001:db8:1:2:bbbb:cc::9'));
  assert.equal(deviceKey('::ffff:192.168.1.5'), '192.168.1.5');
  const a = new Access('246813');
  for (let i = 0; i < 30; i++) a.login('000000', fakeRes(), `10.0.${i}.1`);   // one wrong try from each of 30 addresses
  assert.match(a.login('246813', fakeRes(), '10.9.9.9').error!, /Too many tries/);
});

test('PIN: a pause doesn\'t stop a device that has logged in before', () => {
  const a = new Access('246813');
  assert.deepEqual(a.login('246813', fakeRes(), '192.168.1.40'), { ok: true });   // the operator's tablet, earlier
  for (let i = 0; i < 30; i++) a.login('000000', fakeRes(), `10.0.${i}.1`);
  assert.match(a.login('246813', fakeRes(), '10.9.9.9').error!, /Too many tries/);
  assert.deepEqual(a.login('246813', fakeRes(), '192.168.1.40'), { ok: true });
});
