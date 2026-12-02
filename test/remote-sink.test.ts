// Remote sink: events go to your server in batches, wait in a queue while it's down, and survive a restart.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { remote, checkUrl } from '../src/sinks/remote.ts';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ev = (i: number) => ({ type: 'lap', at: new Date().toISOString(), lap: { carId: '1', lap: i } });

/** A server that records what it gets; status() decides the answer. */
async function server(status = () => 200) {
  const got: { auth?: string; body: any }[] = [];
  const s: Server = createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    got.push({ auth: req.headers.authorization, body: JSON.parse(body) });
    res.writeHead(status()).end();
  });
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  return { got, url: `http://127.0.0.1:${(s.address() as any).port}/events`, close: () => new Promise((r) => s.close(r)) };
}
const make = async (url: string, dataDir: string, extra = {}) =>
  (await remote.create({ options: { id: 'remote', url, key: 'k123', batchMs: 20, ...extra }, capturesDir: dataDir, dataDir, version: '0.2.0', log: () => {} })) as any;

test('only https, or http on this computer / the local network', () => {
  assert.equal(checkUrl('https://club.example/e').host, 'club.example');
  assert.equal(checkUrl('http://192.168.1.10:8080/e').port, '8080');
  assert.ok(checkUrl('http://localhost/e'));
  assert.throws(() => checkUrl('http://club.example/e'), /https/);
  assert.throws(() => checkUrl('nope'), /url/);
});

test('events are sent in order, in batches, with the key and a batch id', async () => {
  const srv = await server();
  const dir = await mkdtemp(join(tmpdir(), 'minirc-remote-'));
  const sink = await make(srv.url, dir);
  for (let i = 1; i <= 5; i++) sink.handle(ev(i));
  await wait(300);
  const events = srv.got.flatMap((g) => g.body.events);
  assert.deepEqual(events.map((e: any) => e.lap.lap), [1, 2, 3, 4, 5]);
  assert.equal(srv.got[0].auth, 'Bearer k123');
  assert.equal(srv.got[0].body.app, 'MiniRC');
  assert.equal(srv.got[0].body.version, '0.2.0');
  assert.match(srv.got[0].body.batch, /^[0-9a-f-]{36}$/);
  assert.ok(!('_batch' in events[0]));
  assert.equal(sink.pending(), 0);
  await sink.close(); await srv.close();
});

test('while the server fails, events wait; the same batch is retried, then delivered', async () => {
  let up = false;
  const srv = await server(() => (up ? 200 : 503));
  const dir = await mkdtemp(join(tmpdir(), 'minirc-remote-'));
  const sink = await make(srv.url, dir);
  sink.handle(ev(1)); sink.handle(ev(2));
  await wait(200);
  assert.equal(sink.pending(), 2);
  up = true;
  await wait(1500);                     // first retry after 1 s
  assert.equal(sink.pending(), 0);
  const batches = srv.got.map((g) => g.body.batch);
  assert.equal(new Set(batches).size, 1, 'a retry sends the same batch id');
  await sink.close(); await srv.close();
});

test('the queue survives closing the app', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'minirc-remote-'));
  const off = await make('http://127.0.0.1:9/events', dir, { timeoutMs: 1000 });   // nothing listens on port 9
  off.handle(ev(1)); off.handle(ev(2)); off.handle(ev(3));
  await off.close();
  const srv = await server();
  // same destination → same queue file; the test server has another port, so point a sink at port 9's file
  const again = await make('http://127.0.0.1:9/events', dir, { timeoutMs: 1000 });
  assert.equal(again.pending(), 3);
  await again.close(); await srv.close();
});

test('"only" sends just the chosen event types', async () => {
  const srv = await server();
  const dir = await mkdtemp(join(tmpdir(), 'minirc-remote-'));
  const sink = await make(srv.url, dir, { only: ['heat.finished'] });
  sink.handle(ev(1));
  sink.handle({ type: 'heat.finished', at: new Date().toISOString(), snapshot: {} });
  await wait(300);
  assert.deepEqual(srv.got.flatMap((g) => g.body.events.map((e: any) => e.type)), ['heat.finished']);
  await sink.close(); await srv.close();
});
