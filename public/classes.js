// Car classes, no DOM. A class is just a name on a car; none = the "no class" group. Names match whatever the
// case or spacing, so a car's "Mini-Z" is the roster's "mini-z".

export const classKey = (name) => String(name ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/** [{ key, name, cars }] by class name, the cars without a class last. */
export function groupByClass(cars) {
  const groups = new Map();
  for (const car of cars) {
    const key = classKey(car.className);
    if (!groups.has(key)) groups.set(key, { key, name: String(car.className ?? '').trim(), cars: [] });
    groups.get(key).cars.push(car);
  }
  return [...groups.values()].sort((a, b) => Number(!a.key) - Number(!b.key) || a.name.localeCompare(b.name));
}

/** The one group that races a class: its own cars; else the cars without a class; else the biggest group. */
export function groupFor(groups, className) {
  const find = (key) => groups.find((g) => g.key === key);
  return find(classKey(className)) ?? find('') ?? [...groups].sort((a, b) => b.cars.length - a.cars.length)[0];
}
