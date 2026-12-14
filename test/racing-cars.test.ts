// The fleet can be bigger than the race: which cars are in, and the limit on them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupCars } from '../src/server/cars.ts';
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
