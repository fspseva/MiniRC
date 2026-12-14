import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore — plain JS module shared with the browser
import { planHeats, assignCars, moveDriver, canMove } from '../public/operator/heat-plan.js';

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

test('moving a driver later or earlier; a full heat swaps one back', () => {
  const plan = planHeats({ drivers: ten, cars });
  const show = (pinned: any) => planHeats({ drivers: ten, cars, pinned }).map(regs);
  // there is room in heat 2, so d0 just joins it
  assert.deepEqual(show(moveDriver(plan, 0, 'd0', 1)), [['d1', 'd2', 'd3'], ['d0', 'd4', 'd5', 'd6'], ['d7', 'd8', 'd9']]);
  // heat 1 is full: its least due driver takes d4's place
  assert.deepEqual(show(moveDriver(plan, 1, 'd4', -1)), [['d0', 'd1', 'd2', 'd4'], ['d3', 'd5', 'd6'], ['d7', 'd8', 'd9']]);
  assert.equal(canMove(plan, 0, -1), false);
  assert.equal(moveDriver(plan, 0, 'd0', -1), null);
  // past the last heat: a heat of their own
  assert.deepEqual(show(moveDriver(plan, 2, 'd9', 1)).slice(2), [['d7', 'd8'], ['d9']]);
});

test('moves stay within the class, and a raced or absent driver drops out of a pinned heat', () => {
  const mixed = [driver('a'), driver('b', 'Mod'), driver('c'), driver('d'), driver('e'), driver('f')];
  const two = cars.slice(0, 2);
  const plan = planHeats({ drivers: mixed, cars: two });
  const moved = moveDriver(plan, 0, 'a', 1)!;
  assert.ok(moved.every((h: any) => new Set(h.map((s: any) => s.className)).size === 1));
  const pinned = [[{ reg: 'd0', className: 'Stock' }, { reg: 'd9', className: 'Stock' }, { reg: 'gone', className: 'Stock' }]];
  assert.deepEqual(regs(planHeats({ drivers: ten, cars, pinned })[0]), ['d0', 'd9']);
  const current = [{ reg: 'd0', className: 'Stock' }];
  assert.deepEqual(regs(planHeats({ drivers: ten, cars, pinned, current })[0]), ['d9']);
});

const classed = (id: string, className?: string) => ({ ...car(id, '#FFFFFF'), className });

test('a heat only gets the cars of its class, whatever the case of the name', () => {
  const fleet = [classed('1', 'Mini-Z'), classed('2', 'Mini-Z'), classed('3', 'Drift'), classed('4')];
  const heats = planHeats({ drivers: [driver('a', 'mini-z'), driver('b', 'mini-z'), driver('c', 'mini-z'), driver('d', 'Drift')], cars: fleet });
  assert.deepEqual(heats.map((h: any) => [h.carClass, h.racers.map((r: any) => r.carId)]),
    [['Mini-Z', ['1', '2']], ['Mini-Z', ['1']], ['Drift', ['3']]]);
});

test('a driver class no car has: the cars without a class, else the biggest class', () => {
  const ids = (fleet: any[]) => planHeats({ drivers: [driver('a'), driver('b'), driver('c')], cars: fleet })[0].racers.map((r: any) => r.carId);
  assert.deepEqual(ids([classed('1', 'Drift'), classed('2'), classed('3')]), ['2', '3']);
  assert.deepEqual(ids([classed('1', 'Drift'), classed('2', 'GT'), classed('3', 'GT')]), ['2', '3']);
});
