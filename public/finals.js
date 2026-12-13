// Race grid and heats for the Finals, from the day's qualifying heats. No DOM (tested in test/finals.test.ts).
//   - each driver counts once, with their best qualifying run; drivers are told apart by name;
//   - the fastest go in the A Final, the next in the B Final, and so on, each in grid order;
//   - a driver keeps the car of their best run when it is free in their Final.

export const driverKey = (name) => String(name ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase();

export const qualifyingHeats = (heats) => (heats ?? []).filter((h) => h.kind === 'qualify');

const or = (v) => v ?? Infinity;
/** Two runs, the better first. by 'laps': most laps, then the shortest time; otherwise the fastest lap. */
const compare = {
  bestLap: (a, b) => (or(a.bestMs) - or(b.bestMs) || b.laps - a.laps || or(a.totalMs) - or(b.totalMs)) || 0,
  laps: (a, b) => (b.laps - a.laps || or(a.totalMs) - or(b.totalMs) || or(a.bestMs) - or(b.bestMs)) || 0,
};   // "|| 0": two missing values give Infinity - Infinity, which is NaN

/** Has this run got anything to rank by? */
const timed = (r, by) => (by === 'laps' ? r.laps > 0 : r.bestMs != null);

/**
 * heats: from GET /api/results (only the qualifying ones count).
 * excluded: { heats: ids, results: ids of one driver's run in one heat, drivers: driverKey()s left out of the Finals }
 * Returns { ranked, out }. ranked: the drivers in grid order, [{ key, driver, carId, laps, bestMs, totalMs,
 * heatName, runs, timed }] (the numbers are those of the best run). out: the excluded drivers.
 */
export function rankDrivers(heats, { by = 'bestLap', excluded = {} } = {}) {
  const noHeat = new Set(excluded.heats), noResult = new Set(excluded.results), noDriver = new Set(excluded.drivers);
  const cmp = compare[by] ?? compare.bestLap;
  const drivers = new Map();
  for (const h of qualifyingHeats(heats)) {
    if (noHeat.has(h.id)) continue;
    for (const r of h.results) {
      if (noResult.has(r.id)) continue;
      const key = driverKey(r.driver);
      const run = { driver: r.driver, carId: r.carId, laps: r.laps, bestMs: r.bestMs, totalMs: r.totalMs, heatName: h.name };
      const d = drivers.get(key);
      if (!d) drivers.set(key, { key, ...run, runs: 1 });
      else {
        d.runs++;
        if (cmp(run, d) < 0) Object.assign(d, run);
      }
    }
  }
  const all = [...drivers.values()].map((d) => ({ ...d, timed: timed(d, by) }))
    .sort((a, b) => Number(b.timed) - Number(a.timed) || cmp(a, b) || a.driver.localeCompare(b.driver));
  return { ranked: all.filter((d) => !noDriver.has(d.key)), out: all.filter((d) => noDriver.has(d.key)) };
}

/** Ranked drivers into Finals of at most `size`. A driver is never left alone in the last one (size 3 and up). */
export function splitFinals(ranked, size) {
  const groups = [];
  for (let i = 0; i < ranked.length; i += size) groups.push(ranked.slice(i, i + size));
  if (size >= 3 && groups.length > 1 && groups.at(-1).length === 1) groups.at(-1).unshift(groups.at(-2).pop());
  return groups;
}

/** A car for each driver of one Final (no more drivers than cars): their own if free, else the next free one. */
export function assignCars(group, carIds) {
  const free = new Set(carIds);
  const kept = group.map((d) => (free.delete(d.carId) ? d.carId : null));
  const rest = free.values();
  return group.map((d, i) => ({ ...d, carId: kept[i] ?? rest.next().value }));
}

/**
 * The whole plan. cars: the fleet (only cars with a transponder can race); size: most drivers per Final.
 * Returns { ranked, out, size, finals: [{ name: 'A Final', drivers: [{ …, carId }] }] } (drivers in grid order).
 */
export function planFinals(heats, cars, { by, excluded, size } = {}) {
  const carIds = (cars ?? []).filter((c) => c.tag).map((c) => c.id);
  const { ranked, out } = rankDrivers(heats, { by, excluded });
  const most = Math.min(Math.max(2, Number(size) || carIds.length), carIds.length);
  const finals = most ? splitFinals(ranked, most).map((g, i) => ({ name: `${String.fromCharCode(65 + i)} Final`, drivers: assignCars(g, carIds) })) : [];
  return { ranked, out, size: most, finals };
}
