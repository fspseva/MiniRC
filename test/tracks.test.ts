import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TrackStore, DEFAULT_MIN_LAP_MS } from '../src/tracks.ts';

const freshFile = async () => join(await mkdtemp(join(tmpdir(), 'tracks-')), 'tracks.json');

test('no file → no tracks, 3000 ms', async () => {
  const s = await TrackStore.open(await freshFile());
  assert.deepEqual(s.state(), { activeId: null, tracks: [] });
  assert.equal(s.minLapMs(), 3000);
  assert.equal(DEFAULT_MIN_LAP_MS, 3000);
});

test('corrupt file → no tracks', async () => {
  const f = await freshFile();
  await writeFile(f, '{nope');
  const s = await TrackStore.open(f);
  assert.deepEqual(s.state(), { activeId: null, tracks: [] });
  assert.equal(s.minLapMs(), 3000);
});

test('first track becomes active and sets the minimum', async () => {
  const s = await TrackStore.open(await freshFile());
  await s.add('Indoor A', 5000);
  assert.equal(s.active()?.name, 'Indoor A');
  assert.equal(s.minLapMs(), 5000);
});

test('setActive switches the minimum', async () => {
  const s = await TrackStore.open(await freshFile());
  await s.add('A', 5000);
  const b = await s.add('B', 3500);
  assert.equal(s.active()?.name, 'A');
  await s.setActive(b.id);
  assert.equal(s.minLapMs(), 3500);
});

test('persists to disk', async () => {
  const f = await freshFile();
  const s = await TrackStore.open(f);
  await s.add('A', 5000);
  const b = await s.add('B', 3500);
  await s.setActive(b.id);
  const again = await TrackStore.open(f);
  assert.deepEqual(again.state(), s.state());
});

test('a track is always active: removing the active one picks another; the last one stays', async () => {
  const s = await TrackStore.open(await freshFile());
  const a = await s.add('A', 5000);
  const b = await s.add('B', 4000);
  assert.equal(s.state().activeId, a.id);
  await s.remove(a.id);
  assert.equal(s.state().activeId, b.id);
  assert.equal(s.minLapMs(), 4000);
  await assert.rejects(s.remove(b.id), /at least one track/);
  assert.equal(s.state().activeId, b.id);
});

test('loading tracks with none active makes the first one active', async () => {
  const f = await freshFile();
  await writeFile(f, JSON.stringify({ activeId: null, tracks: [{ id: '4', name: 'Indoor', minLapMs: 5000 }, { id: '7', name: 'Lawn', minLapMs: 6000 }] }));
  const s = await TrackStore.open(f);
  assert.equal(s.state().activeId, '4');
  await writeFile(f, JSON.stringify({ activeId: '99', tracks: [{ id: '7', name: 'Lawn', minLapMs: 6000 }] }));
  const t = await TrackStore.open(f);
  assert.equal(t.state().activeId, '7');
  assert.ok(t.warnings.some((w) => /"Lawn" is now active/.test(w)));
});

test('edit changes name and minimum', async () => {
  const s = await TrackStore.open(await freshFile());
  const a = await s.add('A', 5000);
  await s.edit(a.id, { name: 'X', minLapMs: 4200 });
  assert.deepEqual(s.active(), { id: a.id, name: 'X', minLapMs: 4200 });
});

test('validation', async () => {
  const s = await TrackStore.open(await freshFile());
  await s.add('A', 5000);
  const before = JSON.stringify(s.state());
  await assert.rejects(s.add('  ', 5000));
  await assert.rejects(s.add('B', 999));
  await assert.rejects(s.add('B', 60001));
  await assert.rejects(s.add('B', NaN));
  await assert.rejects(s.edit('99', {}), /Unknown track/);
  await assert.rejects(s.setActive('99'), /Unknown track/);
  await assert.rejects(s.remove('99'), /Unknown track/);
  await assert.rejects(s.edit('1', { minLapMs: 0 }));
  assert.equal(JSON.stringify(s.state()), before);
});

test('concurrent mutations keep the file valid and equal to memory', async () => {
  for (let i = 0; i < 20; i++) {
    const f = await freshFile();
    const s = await TrackStore.open(f);
    const a = await s.add('A', 5000);
    await Promise.all([s.add('B', 3500), s.edit(a.id, { minLapMs: 4200 }), s.add('C', 6000), s.setActive(a.id)]);
    const again = await TrackStore.open(f);
    assert.deepEqual(again.state(), s.state());
  }
});

test('a failed save leaves the state unchanged', async () => {
  const s = await TrackStore.open(join(tmpdir(), 'no-such-dir-' + Date.now(), 'tracks.json'));
  await assert.rejects(s.add('A', 5000));
  assert.deepEqual(s.state(), { activeId: null, tracks: [] });
  assert.equal(s.minLapMs(), 3000);
});

test('loading drops tracks with an invalid minimum and says so', async () => {
  const f = await freshFile();
  await writeFile(f, JSON.stringify({ activeId: '1', tracks: [{ id: '1', name: 'Bad', minLapMs: 5 }, { id: '2', name: 'Ok', minLapMs: 4000 }] }));
  const s = await TrackStore.open(f);
  assert.deepEqual(s.state().tracks.map((t) => t.name), ['Ok']);
  assert.equal(s.state().activeId, '2');   // the active one was dropped: the first remaining is active
  assert.ok(s.warnings.some((w) => w.includes('Bad')));
});

test('a corrupt file is kept as a backup and reported', async () => {
  const f = await freshFile();
  await writeFile(f, '{nope');
  const s = await TrackStore.open(f);
  assert.ok(s.warnings.length > 0);
  const { readdir } = await import('node:fs/promises');
  const { dirname } = await import('node:path');
  assert.ok((await readdir(dirname(f))).some((n) => n.startsWith('tracks.json.bad-')));
});

const LAWN = {
  brand: 'endotrax', cols: 12, rows: 8,
  cells: [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [2, 1]],
  links: [[0, 0, 0, 1], [0, 0, 1, 0], [0, 1, 1, 1], [1, 0, 2, 0], [1, 1, 2, 1], [2, 0, 2, 1]],
  finish: { x: 2, y: 0, axis: 'x', dir: 1 },
};

test('setLayout stores a layout and it survives reopening', async () => {
  const f = await freshFile();
  const s = await TrackStore.open(f);
  const a = await s.add('A', 5000);
  await s.setLayout(a.id, LAWN);
  assert.deepEqual(s.active()?.layout, LAWN);
  const again = await TrackStore.open(f);
  assert.deepEqual(again.state(), s.state());
});

test('edit keeps the layout', async () => {
  const s = await TrackStore.open(await freshFile());
  const a = await s.add('A', 5000);
  await s.setLayout(a.id, LAWN);
  await s.edit(a.id, { name: 'B', minLapMs: 4000 });
  assert.deepEqual(s.active()?.layout, LAWN);
});

test('setLayout rejects an invalid layout and changes nothing', async () => {
  const s = await TrackStore.open(await freshFile());
  const a = await s.add('A', 5000);
  const before = JSON.stringify(s.state());
  await assert.rejects(s.setLayout(a.id, { ...LAWN, cells: [[40, 0]] }));
  await assert.rejects(s.setLayout(a.id, { ...LAWN, finish: { x: 1, y: 0, axis: 'x', dir: 1 } }), /finish/i);
  await assert.rejects(s.setLayout('99', LAWN), /Unknown track/);
  assert.equal(JSON.stringify(s.state()), before);
});

test('an invalid stored layout is dropped with a warning', async () => {
  const f = await freshFile();
  await writeFile(f, JSON.stringify({ activeId: '1', tracks: [{ id: '1', name: 'Club', minLapMs: 5000, layout: { ...LAWN, cells: [[40, 0]] } }] }));
  const s = await TrackStore.open(f);
  assert.equal(s.active()?.name, 'Club');
  assert.equal(s.active()?.layout, undefined);
  assert.ok(s.warnings.some((w) => w.includes('Club')));
});

test('a stored layout whose only problem is the finish line keeps the drawing', async () => {
  const f = await freshFile();
  await writeFile(f, JSON.stringify({ activeId: '1', tracks: [{ id: '1', name: 'Club', minLapMs: 5000, layout: { ...LAWN, finish: { x: 1, y: 0, axis: 'x', dir: 1 } } }] }));
  const s = await TrackStore.open(f);
  assert.deepEqual(s.active()?.layout, { ...LAWN, finish: null });
  assert.ok(s.warnings.some((w) => w.includes('finish')));
});

test('an unusable stored layout is kept aside, not lost on the next save', async () => {
  const f = await freshFile();
  const bad = { ...LAWN, cells: [[40, 0]] };
  await writeFile(f, JSON.stringify({ activeId: '1', tracks: [{ id: '1', name: 'Club', minLapMs: 5000, layout: bad }] }));
  const s = await TrackStore.open(f);
  await s.edit('1', { minLapMs: 4000 });
  const raw = JSON.parse(await (await import('node:fs/promises')).readFile(f, 'utf8'));
  assert.deepEqual(raw.tracks[0].invalidLayout, bad);
  assert.equal(raw.tracks[0].layout, undefined);
});
