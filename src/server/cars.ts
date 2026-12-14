// Cars and transponders: the fleet, registering a transponder, and the "last tag read" line.

import { readFile } from 'node:fs/promises';
import type { Car, Passing } from '../types.ts';
import type { ServerContext } from './context.ts';
import { publicSnapshot } from './public-state.ts';

export const PALETTE = ['#E5484D', '#2F6FDF', '#E8B923', '#3FB27F', '#A855F7', '#F97316', '#14B8A6', '#EC4899', '#F2EEE6', '#84CC16'];
export const HEX = /^#[0-9a-f]{6}$/i;
const cleanClass = (v: string) => v.replace(/\s+/g, ' ').trim().slice(0, 40);

/** Cars saved before they had a number get their id. */
const numbered = (cars: Car[]) => cars.map((c) => ({ ...c, number: c.number || c.id }));

/** Loads the fleet; the first time, from the seed (4 cars with simulator transponders). */
export async function loadCars(storage: ServerContext['storage'], seedFile: string): Promise<Car[]> {
  const text = await storage.readDoc('cars');
  if (text !== null) return numbered(JSON.parse(text));
  const seed = await readFile(seedFile, 'utf8');
  await storage.writeDoc('cars', seed);
  return numbered(JSON.parse(seed));
}

export function setupCars(ctx: ServerContext) {
  const { cars, engine, hub, storage, source, log } = ctx;
  let registering: { carId: string; since: number } | null = null;
  let lastTag: { tag: string; carId: string | null; t: number } | null = null;

  const pushState = () => hub.broadcast({ type: 'state', state: publicSnapshot(engine) }, 'public');
  const saveCars = () => storage.writeDoc('cars', JSON.stringify(cars, null, 2) + '\n');
  const carsChanged = () => saveCars().then(pushState).catch((e) => log(`could not save cars: ${(e as Error).message}`));
  const notLive = (what: string) => { if (ctx.isLive()) throw new Error(`Can't ${what} during a race.`); };
  const findCar = (id: unknown) => {
    const car = cars.find((c) => c.id === String(id));
    if (!car) throw new Error('Unknown car.');
    return car;
  };

  async function registerTag(tag: string) {
    const reg = registering!;
    registering = null;
    const car = cars.find((c) => c.id === reg.carId);
    if (!car) return;
    for (const other of cars) if (other !== car && other.tag === tag) {
      other.tag = '';
      log(`transponder ${tag} was on car ${other.number}; car ${other.number} now has no transponder`);
    }
    car.tag = tag;
    await saveCars();
    log(`car ${car.number} (${car.name}) registered with transponder ${tag}`);
    hub.broadcast({ type: 'registered', carId: car.id, tag });
    pushState();
  }

  hub.command('register', (msg) => {
    notLive('register a transponder');
    const car = findCar(msg.carId);
    registering = { carId: car.id, since: Date.now() };
    hub.broadcast({ type: 'registering', carId: car.id });
    source.simulateRegistration?.(); // no hardware: a made-up transponder crosses the line
  });
  hub.command('cancelRegister', () => {
    registering = null;
    hub.broadcast({ type: 'registering', carId: null });
  });
  hub.command('addCar', (msg) => {
    notLive('add a car');
    if (cars.length >= ctx.maxCars) throw new Error(`Up to ${ctx.maxCars} cars.`);
    const id = String(Math.max(0, ...cars.map((c) => Number(c.id) || 0)) + 1);
    const name = typeof msg.name === 'string' && msg.name.trim() ? msg.name.trim().slice(0, 30) : `Car ${id}`;
    const color = HEX.test(msg.color) ? msg.color : PALETTE[(Number(id) - 1) % PALETTE.length];
    const className = typeof msg.className === 'string' ? cleanClass(msg.className) : '';
    const full = cars.filter((c) => c.racing !== false).length >= ctx.maxRacing;
    cars.push({ id, number: id, tag: '', name, color, ...(className && { className }), ...(full && { racing: false }) });
    log(`car ${id} (${name}) added`);
    carsChanged();
  });
  hub.command('removeCar', (msg) => {
    notLive('remove a car');
    const i = cars.findIndex((c) => c.id === String(msg.carId));
    if (i < 0) throw new Error('Unknown car.');
    if (engine.phase === 'grid' && engine.config?.entries.some((e) => e.carId === cars[i].id)) {
      throw new Error(`Car ${cars[i].number} is on the grid. Abort the heat first.`);
    }
    if (registering?.carId === cars[i].id) {
      registering = null;
      hub.broadcast({ type: 'registering', carId: null }); // otherwise the Operator keeps showing "Cancel"
    }
    const [gone] = cars.splice(i, 1);
    log(`car ${gone.number} (${gone.name}) removed`);
    carsChanged();
  });
  hub.command('editCar', (msg) => {
    const car = findCar(msg.carId);
    if (typeof msg.name === 'string' && msg.name.trim()) car.name = msg.name.trim().slice(0, 30);
    // number: what's on the car; '' goes back to the id. A car still named "Car N" is renamed with it.
    if (typeof msg.number === 'string') {
      const number = msg.number.trim().slice(0, 4) || car.id;
      if (car.name.toLowerCase() === `car ${car.number ?? car.id}`.toLowerCase()) car.name = `Car ${number}`;
      car.number = number;
    }
    if (HEX.test(msg.color)) car.color = msg.color;
    // second livery colour: a colour, or null to go back to one colour
    if (msg.color2 === null) delete car.color2;
    else if (HEX.test(msg.color2)) car.color2 = msg.color2;
    // class: a name, or '' for none
    if (typeof msg.className === 'string') {
      const className = cleanClass(msg.className);
      if (className) car.className = className;
      else delete car.className;
    }
    carsChanged();
  });
  /** Puts cars in or takes them out of the race: one car, or a whole class at once (all or none). */
  hub.command('setRacing', (msg) => {
    notLive('change which cars race');
    const chosen = (Array.isArray(msg.carIds) ? msg.carIds : []).map(findCar);
    const racing = msg.racing === true;
    if (racing) {
      const total = cars.filter((c) => c.racing !== false || chosen.includes(c)).length;
      if (total > ctx.maxRacing) throw new Error(`Up to ${ctx.maxRacing} cars can race. Untick others first.`);
    } else if (engine.phase === 'grid') {
      const onGrid = chosen.find((c) => engine.config?.entries.some((e) => e.carId === c.id));
      if (onGrid) throw new Error(`Car ${onGrid.number} is on the grid. Abort the heat first.`);
    }
    for (const car of chosen) {
      if (racing) delete car.racing;
      else car.racing = false;
    }
    carsChanged();
  });
  hub.command('clearTag', (msg) => {
    notLive('change transponders');
    findCar(msg.carId).tag = '';
    carsChanged();
  });

  return {
    /** Every crossing goes through here first. Returns true if it was used to register a car. */
    passing(p: Passing): boolean {
      const car = cars.find((c) => c.tag === p.tag);
      lastTag = { tag: p.tag, carId: car?.id ?? null, t: p.t };
      hub.broadcast({ type: 'tag', ...lastTag });
      if (registering && engine.phase !== 'running' && engine.phase !== 'finishing') {
        registerTag(p.tag).catch((e) => log(`registration error: ${(e as Error).message}`));
        return true;
      }
      return false;
    },
    registering: () => registering?.carId ?? null,
    lastTag: () => lastTag,
  };
}
