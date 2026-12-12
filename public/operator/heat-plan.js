// Upcoming heats from the event roster, no DOM (tested in test/heat-plan.test.ts).
//   - one class per heat, everyone in it once per round;
//   - fewest turns first, then whoever has waited longest, then the order they were imported;
//   - a class that doesn't fit in one heat is split evenly (10 drivers on 4 cars → 4, 3, 3);
//   - the preferred colour only helps choose which car a driver gets.

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const CLOSE = 110;   // RGB distance: closer than this is "that colour"
function distance(a, b) {
  if (!a || !b) return Infinity;
  const x = rgb(a), y = rgb(b);
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

/** Cars that can be raced: those with a transponder, or all of them if none has one yet. */
export function seatsOf(cars) {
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
 * Returns [{ className, racers: [{ reg, label, color, carId }] }], racers in car order.
 */
export function planHeats({ drivers, cars, current = [] }) {
  const seats = seatsOf(cars);
  if (!seats.length) return [];
  const busy = new Set(current.map((e) => JSON.stringify([e.reg, e.className ?? null])));
  const busyAny = new Set(current.filter((e) => e.className === undefined).map((e) => e.reg));
  let waiting = drivers.filter((d) => d.active).flatMap((d, order) => d.classes.map((c) => {
    const racing = busy.has(JSON.stringify([d.reg, c.name])) || busyAny.has(d.reg);
    return { d, order, className: c.name, turns: c.turns + (racing ? 1 : 0), last: racing ? Infinity : c.lastRacedAt ?? 0 };
  })).sort((a, b) => a.turns - b.turns || (a.last === b.last ? a.order - b.order : a.last - b.last));

  const heats = [];
  while (waiting.length) {
    const { className } = waiting[0];
    const inClass = waiting.filter((s) => s.className === className);
    const size = Math.ceil(inClass.length / Math.ceil(inClass.length / seats.length));
    const next = inClass.slice(0, size);
    const given = assignCars(next.map((s) => s.d), seats);
    heats.push({
      className,
      racers: next.map((s, i) => ({ reg: s.d.reg, label: s.d.label, color: s.d.color, carId: given[i].id }))
        .sort((a, b) => seats.findIndex((c) => c.id === a.carId) - seats.findIndex((c) => c.id === b.carId)),
    });
    waiting = waiting.filter((s) => !next.includes(s));
  }
  return heats;
}
