// The real server with made-up drivers: import, who can see what, a raced heat counting, a restart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const example = await readFile(new URL('./fixtures/drivers-example.csv', import.meta.url), 'utf8');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function start(dir: string, port: number) {
  const child = spawn(process.execPath, ['src/server.ts'], {
    cwd: ROOT, stdio: 'ignore',
    env: { ...process.env, SOURCE: 'sim', HTTP_PORT: String(port), MINIRC_DATA: dir, MINIRC_CAPTURES: join(dir, 'captures'), DB_FILE: join(dir, 'minirc.db'), MINIRC_CONFIG: join(dir, 'none.json') },
  });
  for (let i = 0; i < 100; i++) {
    try { await fetch(`http://127.0.0.1:${port}/api/settings`); return child; } catch { await sleep(100); }
  }
  child.kill();
  throw new Error('server did not start');
}

async function screen(port: number, as = '') {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws${as}`);
  const got: any[] = [];
  ws.on('message', (d) => got.push(JSON.parse(String(d))));
  await new Promise((r, j) => { ws.once('open', r); ws.once('error', j); });
  await sleep(200);
  return {
    got,
    last: (type: string) => got.findLast((m) => m.type === type),
    async send(msg: object) { ws.send(JSON.stringify(msg)); await sleep(200); },
    close: () => ws.close(),
  };
}

test('import → heat → turns counted; ids never reach public screens', { timeout: 30_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'minirc-drivers-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  let server = await start(dir, port);
  try {
    const operator = await screen(port), viewer = await screen(port, '?as=public');
    const post = (body: unknown, q = '') => fetch(`http://127.0.0.1:${port}/api/drivers/import${q}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal((await post({ csv: example }, '?as=public')).status, 401);
    const r = await (await post({ csv: example })).json() as any;
    assert.deepEqual([r.ok, r.added, r.problems], [true, 6, []]);
    await viewer.send({ type: 'drivers.clear' });
    assert.match(viewer.last('error').message, /operator/);
    assert.equal(operator.last('drivers').drivers.length, 6);

    const slot = (d: any) => ({ reg: d.reg, className: 'Prototype' });
    const [first, , third] = operator.last('drivers').drivers;
    await operator.send({ type: 'drivers.arrange', heats: [[slot(first), slot(third), { reg: 'nobody', className: 'Prototype' }]] });
    assert.deepEqual(operator.last('drivers').arranged, [[slot(first), slot(third)]]);

    await operator.send({ type: 'addTrack', name: 'T', minLapMs: 1000 });
    const [a, b] = operator.last('drivers').drivers;
    const entries = [a, b].map((d, i) => ({ carId: String(i + 1), driver: d.label, driverId: d.reg, className: 'Prototype' }));
    await operator.send({ type: 'configure', config: { heatName: 'Heat 1', entries } });
    assert.deepEqual(operator.last('drivers').current.map((c: any) => c.reg), [a.reg, b.reg]);
    await operator.send({ type: 'start' });
    await sleep(3500);
    await operator.send({ type: 'flag' });
    await sleep(500);
    assert.deepEqual(operator.last('drivers').drivers.map((d: any) => d.classes[0].races), [1, 1, 0, 0, 0, 0]);
    assert.deepEqual(operator.last('drivers').current, []);
    assert.deepEqual(operator.last('drivers').arranged, [[slot(third)]]);   // the first one has raced

    const results = await (await fetch(`http://127.0.0.1:${port}/api/results?as=public`)).text();
    assert.ok(results.includes(a.label));
    assert.doesNotMatch(results + JSON.stringify(viewer.got) + JSON.stringify(operator.got.filter((m) => m.type === 'state')), /EX-0000/);

    operator.close(); viewer.close();
    server.kill(); await sleep(300);
    server = await start(dir, port);
    const after = await screen(port);
    assert.deepEqual(after.last('drivers').drivers.map((d: any) => d.classes[0].races), [1, 1, 0, 0, 0, 0]);
    assert.deepEqual(after.last('drivers').arranged, [[slot(third)]]);
    after.close();
    assert.doesNotMatch(await readFile(join(dir, 'drivers.json'), 'utf8'), /@example\.com|555|Nowhere/);
  } finally {
    server.kill();
    await rm(dir, { recursive: true, force: true });
  }
});
