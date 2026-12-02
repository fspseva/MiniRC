import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalStorage } from '../src/storage/local.ts';
import { STORAGES } from '../src/storage/index.ts';
import { SINKS } from '../src/sinks/index.ts';
import { Events } from '../src/server/context.ts';
import { Hub } from '../src/server/hub.ts';
import { Http } from '../src/server/http.ts';
import { TrackStore } from '../src/tracks.ts';

const tmp = () => mkdtemp(join(tmpdir(), 'minirc-'));

test('local storage: documents round-trip, missing = null, writes are atomic (no .tmp left)', async () => {
  const dir = await tmp();
  const s = new LocalStorage(dir, join(dir, 't.db'));
  assert.equal(await s.readDoc('cars'), null);
  await s.writeDoc('cars', '[1]');
  assert.equal(await s.readDoc('cars'), '[1]');
  assert.deepEqual((await readdir(dir)).filter((f) => f.endsWith('.tmp')), []);
});

test('local storage: names cannot escape the data folder', async () => {
  const dir = await tmp();
  const s = new LocalStorage(dir, join(dir, 't.db'));
  for (const bad of ['../x', 'a/b', '.hidden', '']) {
    await assert.rejects(() => s.readDoc(bad));
    await assert.rejects(() => s.writeFile(bad, Buffer.from('x')));
  }
});

test('local storage: files and quarantine', async () => {
  const dir = await tmp();
  const s = new LocalStorage(dir, join(dir, 't.db'));
  assert.equal(await s.readFile('logo.png'), null);
  await s.writeFile('logo.png', Buffer.from([1, 2]));
  assert.deepEqual([...(await s.readFile('logo.png'))!], [1, 2]);
  await s.deleteFile('logo.png');
  assert.equal(await s.readFile('logo.png'), null);
  await s.writeDoc('tracks', '{broken');
  const bad = await s.quarantineDoc('tracks');
  assert.match(bad, /tracks\.json\.bad-/);
  assert.equal(await s.readDoc('tracks'), null);
});

test('tracks load through a storage document; a broken one is kept aside', async () => {
  const dir = await tmp();
  const s = await STORAGES.local.create({ dataDir: dir, dbFile: join(dir, 't.db'), options: {} });
  await writeFile(join(dir, 'tracks.json'), '{nope');
  const t = await TrackStore.open({ read: () => s.readDoc('tracks'), write: (x) => s.writeDoc('tracks', x), quarantine: () => s.quarantineDoc('tracks') });
  assert.equal(t.state().tracks.length, 0);
  assert.match(t.warnings[0], /could not be read/);
  await t.add('A', 4000);
  assert.match((await s.readDoc('tracks'))!, /"A"/);
});

test('events: listeners get { type, at, ...fields }; "*" gets everything; a failing listener is isolated', () => {
  const errors: string[] = [];
  const ev = new Events((m) => errors.push(m));
  const all: string[] = [], laps: unknown[] = [];
  ev.on('*', (e) => all.push(e.type));
  ev.on('lap', () => { throw new Error('boom'); });
  ev.on('lap', (e) => laps.push(e.lap));
  ev.emit('lap', { lap: 3, type: 'ignored' });
  ev.emit('heat.finished');
  assert.deepEqual(all, ['lap', 'heat.finished']);
  assert.deepEqual(laps, [3]);
  assert.equal(errors.length, 1);
});

test('hub and http: a command or route can only be registered once; routes live under /api/', () => {
  const hub = new Hub();
  hub.command('start', () => {});
  assert.throws(() => hub.command('start', () => {}), /already registered/);
  const http = new Http('/tmp');
  http.route('GET /api/x', () => {});
  assert.throws(() => http.route('GET /api/x', () => {}), /already registered/);
  assert.throws(() => http.route('GET /x', () => {}), /under \/api\//);
});

test('log sink writes one JSON line per event', async () => {
  const dir = await tmp();
  const sink = await SINKS.log.create({ options: { id: 'log' }, capturesDir: dir, dataDir: dir, version: 'test', log: () => {} });
  sink.handle({ type: 'lap', at: '2026-11-30T10:00:00.000Z', lap: 1 });
  await new Promise((r) => setTimeout(r, 100));
  const files = await readdir(dir);
  assert.deepEqual(files, ['events-2026-11-30.log']);
});
