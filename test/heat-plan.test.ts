import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore — plain JS module shared with the browser
import { planHeats, assignCars } from '../public/operator/heat-plan.js';

const car = (id: string, color: string, tag = `T${id}`) => ({ id, color, tag });
const cars = [car('1', '#E5484D'), car('2', '#2F6FDF'), car('3', '#E8B923'), car('4', '#3FB27F')];
const driver = (reg: string, cls = 'Stock', turns = 0, extra: any = {}) =>
  ({ reg, label: reg, color: null, active: true, classes: [{ name: cls, turns, races: turns, lastRacedAt: null }], ...extra });
const regs = (h: any) => h.racers.map((r: any) => r.reg).sort();
const ten = Array.from({ length: 10 }, (_, i) => driver(`d${i}`));

test('everyone once, in evenly sized heats', () => {
  const heats = planHeats({ drivers: ten, cars });
  assert.deepEqual(heats.map((h: any) => h.racers.length), [4, 3, 3]);
  assert.equal(new Set(heats.flatMap(regs)).size, 10);
  for (const h of heats) assert.equal(new Set(h.racers.map((r: any) => r.carId)).size, h.racers.length);
});

test('the heat on the grid counts as a turn; sitting-out drivers are left out', () => {
  const current = [0, 1, 2, 3].map((i) => ({ reg: `d${i}`, className: 'Stock' }));
  assert.deepEqual(regs(planHeats({ drivers: ten, cars, current })[0]), ['d4', 'd5', 'd6', 'd7']);
  const out = ten.map((d, i) => (i ? d : { ...d, active: false }));
  assert.ok(!planHeats({ drivers: out, cars }).flatMap(regs).includes('d0'));
});

test('fewest turns first, and one class per heat', () => {
  const heats = planHeats({ drivers: [driver('a', 'Stock', 2), driver('b', 'Mod', 1), driver('c', 'Stock', 0)], cars });
  assert.deepEqual(heats.map((h: any) => [h.className, regs(h)]), [['Stock', ['a', 'c']], ['Mod', ['b']]]);
});

test('only cars with a transponder are handed out (all, if none has one)', () => {
  const two = [cars[0], cars[1], car('3', '#E8B923', '')];
  assert.equal(planHeats({ drivers: ten, cars: two })[0].racers.length, 2);
  assert.equal(planHeats({ drivers: ten, cars: cars.map((c) => ({ ...c, tag: '' })) })[0].racers.length, 4);
  assert.deepEqual(planHeats({ drivers: ten, cars: [] }), []);
});

test('the preferred colour is a hint: two drivers, one such car', () => {
  const given = assignCars([{ color: null }, { color: '#EE372A' }, { color: '#EE372A' }, { color: '#2976C7' }], cars);
  assert.equal(given[1].id, '1');               // first red preference gets the red car
  assert.equal(given[3].id, '2');
  assert.deepEqual([given[0].id, given[2].id], ['3', '4']);
});
