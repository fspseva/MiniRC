// Kiosk extension: sign-up rules, what a public screen may see, the queue through a heat, privacy.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RaceEngine } from '../src/engine.ts';
import { LocalStorage } from '../src/storage/local.ts';
import { Hub } from '../src/server/hub.ts';
import { Http } from '../src/server/http.ts';
import { Events, type ServerContext } from '../src/server/context.ts';
import { setupExtensions } from '../src/server/extensions.ts';
import { kiosk, cleanPhone } from '../src/extensions/kiosk/index.ts';

async function start(options: Record<string, unknown> = {}, saved?: unknown) {
  const dir = await mkdtemp(join(tmpdir(), 'minirc-kiosk-'));
  const storage = new LocalStorage(dir, join(dir, 't.db'));
  if (saved) await storage.writeDoc('ext.kiosk', JSON.stringify(saved));
  const hub = new Hub();
  const commands = new Map<string, { fn: any; level: string }>();
  const sent: { msg: any; level: string }[] = [];
  hub.command = (type, fn, level = 'operator') => { commands.set(type, { fn, level }); };
  hub.broadcast = (msg: any, level = 'operator') => { sent.push({ msg, level }); };
  const logs: string[] = [];
  const ctx = {
    config: { source: 'sim', httpPort: 0 }, engine: new RaceEngine([]), storage, source: null as any, cars: [], hub,
    http: new Http(dir), events: new Events((m) => logs.push(m)), log: (m: string) => logs.push(m), isLive: () => false, maxCars: 20, maxRacing: 10, modules: [],
  } satisfies ServerContext;
  assert.deepEqual(await setupExtensions(ctx, [{ id: 'kiosk', ...options }], { kiosk }), ['kiosk']);
  /** Runs a command like a screen would; returns what was replied to that screen. */
  async function run(type: string, msg: any = {}) {
    const replies: any[] = [];
    const ws = { readyState: 1, OPEN: 1, send: (t: string) => replies.push(JSON.parse(t)) };
    await commands.get(type)!.fn(msg, ws);
    return replies;
  }
  const people = async () => JSON.parse((await storage.readDoc('ext.kiosk'))!).people;
  return { ctx, commands, sent, run, people, logs, storage };
}
const JOIN = { name: '  Ana   Souza ', whatsapp: '+55 (11) 98765-4321', email: '', consent: true };

test('only kiosk.join is public; managing the queue needs the operator', async () => {
  const { commands, ctx } = await start();
  assert.equal(commands.get('kiosk.join')!.level, 'public');
  for (const c of ['kiosk.call', 'kiosk.requeue', 'kiosk.raced', 'kiosk.forget', 'kiosk.settings']) assert.equal(commands.get(c)!.level, 'operator', c);
  assert.deepEqual(ctx.modules, [{ id: 'kiosk', label: 'Kiosk', hint: 'Sign-up queue, consent, privacy', page: 'kiosk.queue', widgets: [{ id: 'kiosk.planner', label: 'Heat planner', size: { w: 4, h: 8 } }] }]);
});

test('join: checks name, WhatsApp, email and consent; same phone keeps its place', async () => {
  const { run, people } = await start();
  await assert.rejects(run('kiosk.join', { ...JOIN, name: ' ' }), /name/);
  await assert.rejects(run('kiosk.join', { ...JOIN, whatsapp: '123' }), /WhatsApp/);
  await assert.rejects(run('kiosk.join', { ...JOIN, email: 'nope' }), /email/);
  await assert.rejects(run('kiosk.join', { ...JOIN, consent: 'yes' }), /agree/);
  assert.deepEqual(await run('kiosk.join', JOIN), [{ type: 'kiosk.joined', name: 'Ana Souza', position: 1 }]);
  assert.deepEqual(await run('kiosk.join', { ...JOIN, name: 'Bruno', whatsapp: '11 91234 5678', email: 'B@x.com' }), [{ type: 'kiosk.joined', name: 'Bruno', position: 2 }]);
  // the same number again keeps the place and changes nothing (a public screen can't edit someone's details)
  assert.deepEqual(await run('kiosk.join', { ...JOIN, name: 'Someone else', email: 'x@y.com' }), [{ type: 'kiosk.joined', name: 'Someone else', position: 1 }]);
  const ps = await people();
  assert.equal(ps.length, 2);
  assert.equal(ps[0].name, 'Ana Souza');
  assert.equal(ps[0].email, null);
  assert.equal(ps[0].whatsapp, '+5511987654321');
  assert.equal(ps[1].email, 'b@x.com');
  assert.match(ps[0].consent.text, /deleted after 30 days/);
  assert.equal(cleanPhone('(11) 9'), null);
});

test('public screens never receive names or contacts', async () => {
  const { run, sent } = await start();
  await run('kiosk.join', JOIN);
  const pub = sent.filter((s) => s.level === 'public');
  assert.ok(pub.length);
  for (const s of pub) assert.doesNotMatch(JSON.stringify(s.msg), /Ana|98765/);
  assert.equal(pub.at(-1)!.msg.waiting, 1);
  assert.ok(sent.some((s) => s.level === 'operator' && /98765/.test(JSON.stringify(s.msg))));
});

test('called people who race in a heat are marked raced; others stay called', async () => {
  const { run, people, ctx } = await start();
  await run('kiosk.join', JOIN);
  await run('kiosk.join', { ...JOIN, name: 'Bruno', whatsapp: '11912345678' });
  const [ana, bruno] = await people();
  await run('kiosk.call', { ids: [ana.id, bruno.id] });
  ctx.events.emit('heat.finished', { snapshot: { config: { entries: [{ carId: '1', driver: 'ana souza' }] } } });
  await new Promise((r) => setTimeout(r, 30));
  const after = await people();
  assert.equal(after[0].status, 'raced');
  assert.equal(after[1].status, 'called');
  await run('kiosk.requeue', { id: bruno.id });
  assert.equal((await people())[1].status, 'waiting');
});

test('forget deletes now; contacts older than keepDays are deleted', async () => {
  const old = { id: 'o', name: 'Old', whatsapp: '+5511900000000', email: null, joinedAt: Date.now() - 40 * 86_400_000, consent: { at: 0, text: '' }, status: 'raced' };
  const fresh = { ...old, id: 'f', name: 'Fresh', joinedAt: Date.now() };
  const { run, people, logs } = await start({}, { people: [old, fresh] });
  assert.deepEqual((await people()).map((p: any) => p.id), ['f']);
  assert.ok(logs.some((l) => /deleted after 30 days/.test(l)));
  await run('kiosk.forget', { id: 'f' });
  assert.deepEqual(await people(), []);
});

test('settings: config options are defaults, the Operator page wins, bad values are ignored', async () => {
  const { run, storage } = await start({ keepDays: 7, title: 'Corrida!' });
  await run('kiosk.settings', { settings: { keepDays: 9999, askEmail: false, consentText: '  ' } });
  const s = JSON.parse((await storage.readDoc('ext.kiosk'))!).settings;
  assert.equal(s.keepDays, 7);
  assert.equal(s.title, 'Corrida!');
  assert.equal(s.askEmail, false);
  assert.match(s.consentText, /\{days\}/);
});
