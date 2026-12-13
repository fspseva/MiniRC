import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/db.ts';

test('stores a finished heat and lists it for today', () => {
  const store = new Store(':memory:');
  const snap = {
    config: { heatName: 'Heat 1', kind: 'race', mode: 'time' },
    raceBest: { ms: 6840 },
    standings: [
      { pos: 1, carId: '1', driver: 'Alex Morgan', carName: 'Red', color: '#E5484D', laps: 12, bestLapMs: 6840, totalMs: 90000, gap: { kind: 'leader' } },
      { pos: 2, carId: '2', driver: 'Sam Carter', carName: 'Blue', color: '#2F6FDF', laps: 11, bestLapMs: 7010, totalMs: 91000, gap: { kind: 'laps', laps: 1 } },
    ],
  };
  store.saveHeat(snap);
  const heats = store.heatsOfDay();
  assert.equal(heats.length, 1);
  assert.equal(heats[0].name, 'Heat 1');
  assert.equal(heats[0].results.length, 2);
  assert.deepEqual(heats[0].results[1].gap, { kind: 'laps', laps: 1 });
});

test('a stored heat keeps what ordered it', () => {
  const store = new Store(':memory:');
  const snap = (config: object) => ({ config: { heatName: 'Q1', kind: 'qualify', mode: 'time', ...config }, raceBest: null, standings: [] });
  store.saveHeat(snap({}));
  store.saveHeat(snap({ rankBy: 'laps' }));
  assert.deepEqual(store.heatsOfDay().map((h) => h.rankBy), ['laps', null]);
});
