import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseConfig, loadConfig, DEFAULT_CONFIG } from '../src/config.ts';

test('no file and no env: defaults (simulator on 1228)', () => {
  const { config, warnings } = parseConfig(null, {});
  assert.deepEqual(config, DEFAULT_CONFIG);
  assert.equal(config.source, 'sim');
  assert.equal(config.httpPort, 1228);
  assert.deepEqual(warnings, []);
});

test('file values override defaults', () => {
  const { config } = parseConfig(JSON.stringify({ source: 'easylap', httpPort: 1300 }), {});
  assert.equal(config.source, 'easylap');
  assert.equal(config.httpPort, 1300);
});

test('env overrides the file (the desktop app passes SOURCE and HTTP_PORT)', () => {
  const { config } = parseConfig(JSON.stringify({ source: 'easylap', httpPort: 1300 }), { SOURCE: 'serial', HTTP_PORT: '1229' });
  assert.equal(config.source, 'serial');
  assert.equal(config.httpPort, 1229);
});

test('module sections are kept as they are, for the modules that own them', () => {
  const { config } = parseConfig(JSON.stringify({ myExtension: { points: [10, 5] } }), {});
  assert.deepEqual(config.myExtension, { points: [10, 5] });
});

test('broken JSON: defaults and a warning, never a crash', () => {
  const { config, warnings } = parseConfig('{ nope', {});
  assert.deepEqual(config, DEFAULT_CONFIG);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /not valid JSON/);
});

test('a file that is not an object: defaults and a warning', () => {
  const { config, warnings } = parseConfig('[1, 2]', {});
  assert.deepEqual(config, DEFAULT_CONFIG);
  assert.match(warnings[0], /must be a JSON object/);
});

test('unknown source falls back to the simulator with a warning', () => {
  const { config, warnings } = parseConfig(JSON.stringify({ source: 'mylaps' }), {});
  assert.equal(config.source, 'sim');
  assert.match(warnings[0], /unknown source "mylaps"/);
});

test('unknown SOURCE env falls back to the simulator (as before) with a warning', () => {
  const { config, warnings } = parseConfig(null, { SOURCE: 'what' });
  assert.equal(config.source, 'sim');
  assert.equal(warnings.length, 1);
});

test('bad port: default port and a warning', () => {
  for (const httpPort of [0, 70000, 'x', 12.5]) {
    const { config, warnings } = parseConfig(JSON.stringify({ httpPort }), {});
    assert.equal(config.httpPort, 1228);
    assert.match(warnings[0], /httpPort/);
  }
  const { config } = parseConfig(null, { HTTP_PORT: 'abc' });
  assert.equal(config.httpPort, 1228);
});

test('loadConfig: missing file is fine, existing file is read', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'minirc-config-'));
  const missing = await loadConfig(join(dir, 'minirc.config.json'), {});
  assert.deepEqual(missing.config, DEFAULT_CONFIG);
  assert.deepEqual(missing.warnings, []);

  await writeFile(join(dir, 'minirc.config.json'), JSON.stringify({ source: 'easylap' }));
  const found = await loadConfig(join(dir, 'minirc.config.json'), {});
  assert.equal(found.config.source, 'easylap');
});
