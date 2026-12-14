// Upcoming heats from the event roster, no DOM (tested in test/heat-plan.test.ts).
//   - one class per heat, everyone in it once per round;
//   - fewest turns first, then whoever has waited longest, then the order they were imported;
//   - a class that doesn't fit in one heat is split evenly (10 drivers on 4 cars → 4, 3, 3);
//   - a heat gets the cars of its class (classes.js: none with that name → the ones without a class);
//   - the preferred colour only helps choose which car a driver gets;
//   - heats the operator has moved drivers between ("pinned") come first, as arranged.

import { groupByClass, groupFor } from '../classes.js';

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const CLOSE = 110;   // RGB distance: closer than this is "that colour"
function distance(a, b) {
  if (!a || !b) return Infinity;
  const x = rgb(a), y = rgb(b);
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

/** Cars that can be raced: of those in the race, the ones with a transponder, or all if none has one yet. */
export function seatsOf(fleet) {
  const cars = fleet.filter((c) => c.racing !== false);
  const tagged = cars.filter((c) => c.tag);
  return tagged.length ? tagged : cars;
}

/** Hands out cars: the preferred colour if a free car is close to it (first come first served), else any. */
export function assignCars(drivers, cars) {
  const free = [...cars];
  const take = (car) => free.splice(free.indexOf(car), 1)[0];
  const given = drivers.map((d) => {
    const best = [...free].sort((a, b) => distance(d.color, a.color) - distance(d.color, b.color))[0];
    return best && distance(d.color, best.color) < CLOSE ? take(best) : null;
  });
  return given.map((car) => car ?? free.shift());
}

/**
 * drivers: the roster; cars: the fleet; current: [{ reg, className }] in the heat on the grid or racing.
 * pinned: [[{ reg, className }]], the hand-arranged heats; whoever is no longer waiting drops out of them.
 * Returns [{ className, carClass, seats, pinned, racers: [{ reg, label, color, carId, rank }] }], racers in car order.
 * carClass is the class of the cars it gets ('' = no class), seats how many there are.
 * rank is the driver's place in the queue (0 = most due).
 */
export function planHeats({ drivers, cars, current = [], pinned = [] }) {
  const groups = groupByClass(seatsOf(cars));
  if (!groups.length) return [];
  const busy = new Set(current.map((e) => JSON.stringify([e.reg, e.className ?? null])));
  const busyAny = new Set(current.filter((e) => e.className === undefined).map((e) => e.reg));
  let waiting = drivers.filter((d) => d.active).flatMap((d, order) => d.classes.map((c) => {
    const racing = busy.has(JSON.stringify([d.reg, c.name])) || busyAny.has(d.reg);
    return { d, order, className: c.name, turns: c.turns + (racing ? 1 : 0), last: racing ? Infinity : c.lastRacedAt ?? 0 };
  })).sort((a, b) => a.turns - b.turns || (a.last === b.last ? a.order - b.order : a.last - b.last));

  waiting.forEach((s, i) => { s.rank = i; });
  const heats = [];
  const add = (next, isPinned) => {
    const group = groupFor(groups, next[0].className);
    const given = assignCars(next.map((s) => s.d), group.cars);
    heats.push({
      className: next[0].className,
      carClass: group.name,
      seats: group.cars.length,
      pinned: isPinned,
      racers: next.map((s, i) => ({ reg: s.d.reg, label: s.d.label, color: s.d.color, carId: given[i].id, rank: s.rank }))
        .sort((a, b) => group.cars.findIndex((c) => c.id === a.carId) - group.cars.findIndex((c) => c.id === b.carId)),
    });
    waiting = waiting.filter((s) => !next.includes(s));
  };

  for (const group of pinned) {
    const slots = group.map((p) => waiting.find((s) => s.d.reg === p.reg && s.className === p.className && s.last !== Infinity))
      .filter((s, i, all) => s && all.indexOf(s) === i && s.className === all.find(Boolean).className);
    if (!slots.length) continue;
    const size = groupFor(groups, slots[0].className).cars.length;
    for (let i = 0; i < slots.length; i += size) add(slots.slice(i, i + size), true);   // cars removed since
  }

  while (waiting.length) {
    const inClass = waiting.filter((s) => s.className === waiting[0].className);
    const seats = groupFor(groups, inClass[0].className).cars.length;
    const size = Math.ceil(inClass.length / Math.ceil(inClass.length / seats));
    add(inClass.slice(0, size), false);
  }
  return heats;
}

/** The next heat of the same class in that direction (-1 earlier, 1 later), or -1. */
function neighbour(plan, from, dir) {
  for (let i = from + dir; i >= 0 && i < plan.length; i += dir) if (plan[i].className === plan[from].className) return i;
  return -1;
}

/** Moving later with no later heat of the class gives the driver a new heat, unless they are already alone. */
export const canMove = (plan, from, dir) => neighbour(plan, from, dir) >= 0 || (dir > 0 && plan[from].racers.length > 1);

/**
 * One driver to the previous (-1) or next (1) heat of their class. A full heat swaps one back:
 * going later, its most due driver comes forward; going earlier, its least due one goes back.
 * Returns the heats to pin, or null if there is nowhere to go.
 */
export function moveDriver(plan, from, reg, dir) {
  if (!plan[from]?.racers.some((r) => r.reg === reg) || !canMove(plan, from, dir)) return null;
  let last = Math.max(from, plan.findLastIndex((h) => h.pinned));
  const heats = plan.map((h) => ({ className: h.className, seats: h.seats, racers: [...h.racers] }));
  let to = neighbour(plan, from, dir);
  if (to < 0) {
    to = from + 1;
    heats.splice(to, 0, { className: heats[from].className, seats: heats[from].seats, racers: [] });
    if (last >= to) last++;
  }
  const source = heats[from].racers, target = heats[to].racers;
  const [driver] = source.splice(source.findIndex((r) => r.reg === reg), 1);
  if (target.length >= heats[to].seats) {
    const byRank = [...target].sort((a, b) => a.rank - b.rank);
    source.push(...target.splice(target.indexOf(dir > 0 ? byRank[0] : byRank.at(-1)), 1));
  }
  target.push(driver);
  return heats.slice(0, Math.max(last, to) + 1).filter((h) => h.racers.length)
    .map((h) => h.racers.map((r) => ({ reg: r.reg, className: h.className })));
}
