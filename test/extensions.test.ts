import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RaceEngine } from '../src/engine.ts';
import { LocalStorage } from '../src/storage/local.ts';
import { Hub } from '../src/server/hub.ts';
import { Http } from '../src/server/http.ts';
import { Events, type ServerContext } from '../src/server/context.ts';
import { setupExtensions } from '../src/server/extensions.ts';
import type { Extension } from '../src/extensions/index.ts';

async function makeCtx() {
  const dir = await mkdtemp(join(tmpdir(), 'minirc-ext-'));
  const logs: string[] = [];
  const log = (m: string) => logs.push(m);
  const engine = new RaceEngine([]);
  const ctx = {
    config: { source: 'sim', httpPort: 0 }, engine, storage: new LocalStorage(dir, join(dir, 't.db')),
    source: null as any, cars: [], hub: new Hub(), http: new Http(dir), events: new Events(log), log,
    isLive: () => false, maxCars: 20, maxRacing: 10, modules: [],
  } satisfies ServerContext;
  return { ctx, logs, dir };
}

test('extensions get namespaced commands, events, routes, files and data', async () => {
  const { ctx, logs, dir } = await makeCtx();
  const seen: string[] = [];
  let commandFn: any;
  const points: Extension = {
    id: 'points',
    async setup(x) {
      x.on('heat.finished', () => x.emit('updated', { n: 1 }));
      x.on('points.updated', (ev) => seen.push(`${ev.type} ${ev.n}`));
      x.command('reset', async () => { await x.data.write({ rounds: 0 }); });
      x.route('GET', 'table', (_q, res) => { res.end(JSON.stringify({ ok: true })); });
      x.serve(dir);
      assert.equal(x.options.bonus, 2);
    },
  };
  const origCommand = ctx.hub.command.bind(ctx.hub);
  ctx.hub.command = (type, fn) => { if (type === 'points.reset') commandFn = fn; origCommand(type, fn); };

  const started = await setupExtensions(ctx, [{ id: 'points', bonus: 2 }, 'nope'], { points });
  assert.deepEqual(started, ['points']);
  assert.ok(logs.some((l) => /unknown extension "nope"/.test(l)));

  ctx.events.emit('heat.finished');
  assert.deepEqual(seen, ['points.updated 1']);

  assert.ok(commandFn, 'command registered as points.reset');
  await commandFn({}, null);
  assert.match((await ctx.storage.readDoc('ext.points'))!, /"rounds": 0/);

  await writeFile(join(dir, 'panel.js'), 'export default {}');
  const server = createServer(ctx.http.handle).listen(0);
  const port = (server.address() as any).port;
  try {
    assert.deepEqual(await (await fetch(`http://localhost:${port}/api/ext/points/table`)).json(), { ok: true });
    assert.equal(await (await fetch(`http://localhost:${port}/ext/points/panel.js`)).text(), 'export default {}');
  } finally { server.close(); }
});

test('an extension that fails to start is logged and skipped; the others still start', async () => {
  const { ctx, logs } = await makeCtx();
  const broken: Extension = { id: 'broken', setup() { throw new Error('boom'); } };
  const fine: Extension = { id: 'fine', setup() {} };
  assert.deepEqual(await setupExtensions(ctx, ['broken', 'fine'], { broken, fine }), ['fine']);
  assert.ok(logs.some((l) => /"broken" could not start: boom/.test(l)));
});

test('extension names are checked (no reaching outside the namespace)', async () => {
  const { ctx, logs } = await makeCtx();
  const sneaky: Extension = { id: 'sneaky', setup(x) { x.route('GET', '../settings', () => {}); } };
  assert.deepEqual(await setupExtensions(ctx, ['sneaky'], { sneaky }), []);
  assert.ok(logs.some((l) => /invalid route/.test(l)));
});
