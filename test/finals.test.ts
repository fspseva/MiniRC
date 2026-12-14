// Finals from qualifying: who is ranked where, how they are split, which car each gets.

import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore — plain JS module shared with the browser
import { rankDrivers, splitFinals, assignCars, planFinals } from '../public/finals.js';

let nextId = 1;
const run = (driver: string, carId: string, bestMs: number | null, laps = 10, totalMs = 60_000) =>
  ({ id: nextId++, driver, carId, bestMs, laps, totalMs: laps ? totalMs : null });
const heat = (id: number, results: any[], kind = 'qualify') => ({ id, name: `Heat ${id}`, kind, results });
const cars = ['1', '2', '3', '4'].map((id) => ({ id, tag: `T${id}` }));
const names = (list: any[]) => list.map((d) => d.driver);

const ana = run('Ana', '1', 6100, 10), bea = run('Bea', '2', 6300, 12);
const heats = [
  heat(1, [ana, bea, run('Caio', '3', null, 0)]),
  heat(2, [run(' ana ', '4', 6000, 9), run('Duda', '1', 6200, 11)]),
  heat(3, [run('Edu', '2', 5000)], 'race'),
];

test('ranked by the best run of each driver; races do not count; no lap goes last', () => {
  const { ranked } = rankDrivers(heats);
  assert.deepEqual(names(ranked), [' ana ', 'Duda', 'Bea', 'Caio']);
  assert.equal(ranked[0].runs, 2);
  assert.equal(ranked[0].carId, '4');
  assert.equal(ranked.at(-1).timed, false);
});

test('ranked by number of laps, then the shortest time', () => {
  assert.deepEqual(names(rankDrivers(heats, { by: 'laps' }).ranked), ['Bea', 'Duda', 'Ana', 'Caio']);
  const tie = [heat(1, [run('Slow', '1', 6000, 10, 70_000), run('Quick', '2', 6500, 10, 65_000)])];
  assert.deepEqual(names(rankDrivers(tie, { by: 'laps' }).ranked), ['Quick', 'Slow']);
});

test('a heat, one run or a driver can be left out', () => {
  assert.deepEqual(names(rankDrivers(heats, { excluded: { heats: [2] } }).ranked), ['Ana', 'Bea', 'Caio']);
  const without = rankDrivers(heats, { excluded: { results: [ana.id], drivers: ['bea'] } });
  assert.deepEqual(names(without.ranked), [' ana ', 'Duda', 'Caio']);
  assert.deepEqual(names(without.out), ['Bea']);
});

test('finals are filled from A, and nobody races alone', () => {
  const n = (count: number, size: number) => splitFinals(Array.from({ length: count }, (_, i) => i), size).map((g: any[]) => g.length);
  assert.deepEqual(n(10, 4), [4, 4, 2]);
  assert.deepEqual(n(9, 4), [4, 3, 2]);
  assert.deepEqual(n(3, 4), [3]);
  assert.deepEqual(n(3, 2), [2, 1]);
  assert.deepEqual(splitFinals([1, 2, 3, 4, 5], 4), [[1, 2, 3], [4, 5]]);
  assert.deepEqual(n(0, 4), []);
});

test('drivers keep the car of their best run when it is free', () => {
  const given = assignCars([{ carId: '2' }, { carId: '2' }, { carId: '9' }, { carId: '1' }], ['1', '2', '3', '4']);
  assert.deepEqual(given.map((d: any) => d.carId), ['2', '3', '4', '1']);
});

test('the plan uses only cars with a transponder, and never more drivers than cars', () => {
  const two = [...cars.slice(0, 2), { id: '3', tag: '' }];
  const plan = planFinals(heats, two, { size: 8 });
  assert.equal(plan.size, 2);
  assert.deepEqual(plan.finals.map((f: any) => [f.name, names(f.drivers)]), [['A Final', [' ana ', 'Duda']], ['B Final', ['Bea', 'Caio']]]);
  for (const f of plan.finals) assert.deepEqual(f.drivers.map((d: any) => d.carId).sort(), ['1', '2']);
  assert.deepEqual(planFinals(heats, [], {}).finals, []);
});

test('cars left out of the race are not handed out', () => {
  const fleet = [cars[0], { ...cars[1], racing: false }, cars[2]];
  const plan = planFinals(heats, fleet, { size: 4 });
  assert.equal(plan.most, 2);
  for (const f of plan.finals) for (const d of f.drivers) assert.notEqual(d.carId, '2');
});

test('each class has its own finals on its own cars; a driver in two classes counts in each', () => {
  const fleet = cars.map((c, i) => ({ ...c, className: i < 2 ? 'Stock' : 'Mini-Z' }));
  const inClass = (driver: string, carId: string, ms: number, className: string) => ({ ...run(driver, carId, ms), className });
  const day = [heat(1, [inClass('Ana', '1', 6000, 'Stock'), inClass('Bea', '2', 6100, 'Stock'),
    inClass('Ana', '3', 7000, 'mini-z'), inClass('Caio', '4', 6900, 'Mini-Z')])];
  const plan = planFinals(day, fleet, {});
  assert.deepEqual(plan.finals.map((f: any) => [f.name, names(f.drivers), f.drivers.map((d: any) => d.carId)]),
    [['Stock A Final', ['Ana', 'Bea'], ['1', '2']], ['Mini-Z A Final', ['Caio', 'Ana'], ['4', '3']]]);
  const without = planFinals(day, fleet, { excluded: { drivers: [plan.ranked.find((d: any) => d.className === 'mini-z').key] } });
  assert.deepEqual(without.finals.map((f: any) => names(f.drivers)), [['Ana', 'Bea'], ['Caio']]);
});
