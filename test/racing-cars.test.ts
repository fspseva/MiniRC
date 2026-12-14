// The fleet can be bigger than the race: which cars are in, and the limit on them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCars, setupCars } from '../src/server/cars.ts';
import { seatsOf } from '../public/operator/heat-plan.js';
import type { Car } from '../src/types.ts';

function setup() {
  const cars: Car[] = [];
  const commands: Record<string, (msg: any) => void> = {};
  const engine: any = { phase: 'idle', config: null, snapshot: () => ({}) };
  setupCars({
    cars, engine, maxCars: 20, maxRacing: 10, isLive: () => false, log: () => {},
    hub: { command: (name: string, fn: any) => { commands[name] = fn; }, broadcast: () => {} },
    storage: { writeDoc: async () => {} }, source: {},
  } as any);
  for (let i = 0; i < 12; i++) commands.addCar({});
  const racing = () => cars.filter((c) => c.racing !== false).map((c) => c.id);
  return { cars, commands, engine, racing };
}

test('cars beyond the tenth join the fleet but not the race', () => {
  const { cars, racing } = setup();
  assert.equal(cars.length, 12);
  assert.equal(racing().length, 10);
  assert.equal(seatsOf(cars).length, 10);
});

test('no more than ten cars can race, and a group is all or nothing', () => {
  const { commands, racing } = setup();
  assert.throws(() => commands.setRacing({ carIds: ['11'], racing: true }), /Up to 10/);
  commands.setRacing({ carIds: ['1'], racing: false });
  assert.throws(() => commands.setRacing({ carIds: ['11', '12'], racing: true }), /Up to 10/);
  assert.equal(racing().includes('11'), false);
  commands.setRacing({ carIds: ['11'], racing: true });
  assert.equal(racing().length, 10);
});

test('a car on the grid cannot be taken out', () => {
  const { commands, engine } = setup();
  engine.phase = 'grid';
  engine.config = { entries: [{ carId: '2' }] };
  assert.throws(() => commands.setRacing({ carIds: ['2'], racing: false }), /on the grid/);
});

test('a car number starts as the id, can be edited, and may repeat', () => {
  const { cars, commands } = setup();
  assert.equal(cars[2].number, '3');
  commands.editCar({ carId: '3', number: ' 77 ' });
  commands.editCar({ carId: '4', number: '77' });
  assert.deepEqual([cars[2].number, cars[3].number], ['77', '77']);
  assert.equal(cars[2].name, 'Car 77');   // still the default name, so it follows the number
  commands.editCar({ carId: '3', name: 'Red' });
  commands.editCar({ carId: '3', number: '' });
  assert.deepEqual([cars[2].number, cars[2].name], ['3', 'Red']);
});

test('cars saved without a number get their id', async () => {
  const saved = JSON.stringify([{ id: '2', tag: '', name: 'Blue', color: '#2F6FDF' }]);
  const cars = await loadCars({ readDoc: async () => saved } as any, '');
  assert.equal(cars[0].number, '2');
});
