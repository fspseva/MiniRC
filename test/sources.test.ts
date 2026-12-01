import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SOURCES } from '../src/sources/index.ts';

test('registry: the three built-in sources, keyed by their id', () => {
  assert.deepEqual(Object.keys(SOURCES).sort(), ['easylap', 'serial', 'sim']);
  for (const [id, p] of Object.entries(SOURCES)) {
    assert.equal(p.id, id);
    assert.ok(p.label);
    assert.equal(typeof p.create, 'function');
  }
});

test('simulator: generates crossings and registers a made-up transponder', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const src = await SOURCES.sim.create({ rawLogDir: '/tmp', env: {} });
  assert.equal(typeof src.setTags, 'function');
  assert.equal(src.open, undefined); // nothing to connect to
  const seen: string[] = [];
  src.on('passing', (p) => seen.push(p.tag));
  src.simulateRegistration!();
  assert.equal(seen.length, 0);
  t.mock.timers.tick(1500);
  assert.equal(seen.length, 1);
  assert.match(seen[0], /^SIM[0-9A-F]{5}$/);
});

test('serial: uses PORT when given, without looking for the device', async () => {
  const src = await SOURCES.serial.create({ rawLogDir: '/tmp', env: { PORT: '/dev/does-not-exist' } });
  assert.equal(src.name, 'kyosho-serial');
  assert.equal(typeof src.open, 'function');
  assert.equal(typeof src.close, 'function');
});

test('easylap: keeps trying in the app, and opens/closes', async () => {
  assert.equal(SOURCES.easylap.keepTrying, true);
  const src = await SOURCES.easylap.create({ rawLogDir: '/tmp', env: {} });
  assert.equal(src.isOpen, false);
  assert.equal(typeof src.open, 'function');
});

test('easylap diagnostics keep the fields the desktop launcher reads', async () => {
  const d = await SOURCES.easylap.diagnostics!(null);
  assert.ok('hidDevices' in d && 'hidError' in d && 'easylap' in d);
  assert.equal(d.easylap, null); // not the running source
});
