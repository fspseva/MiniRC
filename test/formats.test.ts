// Contract every race format must meet. A new format added to FORMATS is tested here automatically.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FORMATS, withClubOrder, type RunView } from '../src/formats/index.ts';
import { RaceEngine, defaultConfig } from '../src/engine.ts';
import type { Car } from '../src/types.ts';

const runs: RunView[] = [
  { carId: '1', order: 0, laps: 0, crossings: [], bestLapMs: null },
  { carId: '2', order: 1, laps: 3, crossings: [1000, 7000, 13000, 19500], bestLapMs: 6000 },
  { carId: '3', order: 2, laps: 3, crossings: [1200, 7100, 13300, 19000], bestLapMs: 5900 },
  { carId: '4', order: 3, laps: 1, crossings: [900, 8000], bestLapMs: 7100 },
  { carId: '5', order: 4, laps: 0, crossings: [1500], bestLapMs: null },
];

for (const f of Object.values(FORMATS)) {
  test(`format ${f.id}: contract`, () => {
    assert.ok(f.id && f.label && f.modes.length > 0);
    const copy = structuredClone(runs);
    const ranked = f.rank(copy);
    assert.deepEqual(copy, runs, 'rank must not change its input');
    assert.deepEqual([...ranked].map((r) => r.carId).sort(), runs.map((r) => r.carId).sort(), 'every car ranked once');
    assert.deepEqual(f.rank([]), []);
    for (const r of ranked.slice(1)) {
      const g = f.gap(r, ranked[0]);
      assert.ok(['time', 'laps', 'none'].includes(g.kind));
    }
    for (const mode of f.modes) {
      const d = f.display({ ...defaultConfig(), kind: f.id, mode });
      for (const k of ['title', 'gridTitle', 'goal', 'goalNote'] as const) assert.equal(typeof d[k], 'string');
      assert.ok(['countdown', 'laps'].includes(d.clock));
    }
  });
}

test('race: most laps, then who got there first; cars without a lap by first crossing', () => {
  assert.deepEqual(FORMATS.race.rank(runs).map((r) => r.carId), ['3', '2', '4', '5', '1']);
});

test('qualify: best lap; cars without one last, in grid order', () => {
  assert.deepEqual(FORMATS.qualify.rank(runs).map((r) => r.carId), ['3', '2', '4', '1', '5']);
});

const cars: Car[] = [{ id: '1', tag: 'T1', name: 'A', color: '#000000' }];
test('engine: unknown format is refused; a mode the format lacks falls back to its first', () => {
  const eng = new RaceEngine(cars);
  assert.throws(() => eng.configure({ ...defaultConfig([{ carId: '1', driver: 'A' }]), kind: 'nope' }), /Unknown race format/);
  eng.configure({ ...defaultConfig([{ carId: '1', driver: 'A' }]), kind: 'qualify', mode: 'laps' });
  assert.equal(eng.config!.mode, 'time');
  assert.equal(eng.snapshot().display!.gridTitle, 'Qualify on the grid');
});

test('engine: only the formats it was given', () => {
  const eng = new RaceEngine(cars, { formats: { race: FORMATS.race } });
  assert.throws(() => eng.configure({ ...defaultConfig([{ carId: '1', driver: 'A' }]), kind: 'qualify' }), /Unknown race format/);
});

test('order: a race can go by fastest lap, a qualify by number of laps', () => {
  assert.deepEqual(FORMATS.race.rank(runs, 'bestLap').map((r) => r.carId), ['3', '2', '4', '1', '5']);
  assert.deepEqual(FORMATS.qualify.rank(runs, 'laps').map((r) => r.carId), ['3', '2', '4', '5', '1']);
});

test('order: the club default comes first; bad entries are reported and ignored', () => {
  const club = withClubOrder(FORMATS, { qualify: 'laps' });
  assert.deepEqual(club.warnings, []);
  assert.deepEqual(club.formats.qualify.orders, ['laps', 'bestLap']);
  assert.deepEqual(FORMATS.qualify.orders, ['bestLap', 'laps'], 'the registry is not changed');
  for (const bad of ['laps', { nope: 'laps' }, { race: 'points' }]) {
    const r = withClubOrder(FORMATS, bad);
    assert.equal(r.warnings.length, 1);
    assert.deepEqual(r.formats.race.orders, ['laps', 'bestLap']);
  }
});

test('engine: a heat takes the club default unless it says otherwise', () => {
  const eng = new RaceEngine(cars, { formats: withClubOrder(FORMATS, { qualify: 'laps' }).formats });
  const cfg = { ...defaultConfig([{ carId: '1', driver: 'A' }]), kind: 'qualify' };
  eng.configure(cfg);
  assert.equal(eng.config!.rankBy, 'laps');
  assert.equal(eng.snapshot().display!.goalNote, 'most laps wins');
  eng.configure({ ...cfg, rankBy: 'bestLap' });
  assert.equal(eng.snapshot().display!.goalNote, 'best lap wins');
});

test('engine: ordered by fastest lap, the lap counter still follows the car furthest ahead', () => {
  let now = 0;
  const two: Car[] = [...cars, { id: '2', tag: 'T2', name: 'B', color: '#000000' }];
  const eng = new RaceEngine(two, { now: () => now });
  eng.configure({ ...defaultConfig([{ carId: '1', driver: 'A' }, { carId: '2', driver: 'B' }]), mode: 'laps', rankBy: 'bestLap' });
  eng.start();
  now = 3000;
  eng.tick();
  for (const [tag, t] of [['T1', 4000], ['T2', 4100], ['T1', 9000], ['T2', 11_000], ['T2', 18_000]] as const) eng.passing({ tag, t });
  const snap = eng.snapshot();
  assert.deepEqual(snap.standings.map((s) => [s.carId, s.laps]), [['1', 1], ['2', 2]]);
  assert.equal(snap.leaderLaps, 2);
});
