// The event roster: who is enrolled, in which classes, and how many turns each has had. No files, no sockets.

import { MAX_REG, cleanColor, cleanText, type DriverProfile } from './livetime.ts';

export interface ClassEntry {
  name: string;
  /** What the heat plan sorts by. A late arrival starts level with the rest of the class, not at 0. */
  turns: number;
  /** Heats actually raced. */
  races: number;
  lastRacedAt: number | null;
}

export interface Driver {
  reg: string;
  firstName: string;
  lastName: string;
  nickname: string;
  /** Name on screens: "First L. (Nickname)". Unique on the roster, and kept while the names don't change. */
  label: string;
  color: string | null;
  color2: string | null;
  country: string;
  /** false = sitting out: kept, but left out of the plan. */
  active: boolean;
  classes: ClassEntry[];
}

export const MAX_DRIVERS = 500;
const MAX_CLASSES = 10;

function labelFor(p: { firstName: string; lastName: string; nickname: string }, taken: Set<string>) {
  const first = [...p.firstName].slice(0, 16).join('').trim();
  const last = [...p.lastName].slice(0, 20).join('').trim();
  const nick = [...p.nickname].slice(0, 16).join('').replace(/[()]/g, '').trim();
  const build = (surname: string) => {
    const name = [first, surname].filter(Boolean).join(' ');
    return !name ? nick : nick ? `${name} (${nick})` : name;
  };
  const initial = last ? `${[...last][0].toUpperCase()}.` : '';
  let label = build(initial);
  if (taken.has(label.toLowerCase())) label = build(last);
  const base = label;
  for (let n = 2; taken.has(label.toLowerCase()); n++) label = `${base} ${n}`;
  return label;
}

/** The fewest turns among drivers racing in a class (0 if none yet). */
function floorOf(drivers: Driver[], className: string, except?: Driver) {
  const turns = drivers.filter((d) => d.active && d !== except)
    .flatMap((d) => d.classes.filter((c) => c.name === className).map((c) => c.turns));
  return turns.length ? Math.min(...turns) : 0;
}

/** Adds and updates drivers by registration number. Never removes anyone or any class, keeps race counts. */
export function mergeProfiles(current: Driver[], profiles: DriverProfile[]) {
  const drivers = structuredClone(current);
  const byReg = new Map(drivers.map((d) => [d.reg, d]));
  const taken = new Set(drivers.map((d) => d.label.toLowerCase()));
  const problems: string[] = [];
  const added = new Set<string>(), updated = new Set<string>(), seen = new Set<string>(), rows = new Set<string>();
  let repeated = 0, full = 0;

  for (const p of profiles) {
    const row = JSON.stringify([p.reg, p.className]);
    if (rows.has(row)) repeated++;
    rows.add(row);
    let d = byReg.get(p.reg);
    if (!d) {
      if (drivers.length >= MAX_DRIVERS) { full++; continue; }
      d = { reg: p.reg, firstName: p.firstName, lastName: p.lastName, nickname: p.nickname, label: labelFor(p, taken),
        color: p.color, color2: p.color2, country: p.country, active: true, classes: [] };
      drivers.push(d);
      byReg.set(d.reg, d);
      taken.add(d.label.toLowerCase());
      added.add(d.reg);
    } else {
      const before = JSON.stringify(d);
      if (d.firstName !== p.firstName || d.lastName !== p.lastName || d.nickname !== p.nickname) {
        taken.delete(d.label.toLowerCase());
        d.label = labelFor(p, taken);
        taken.add(d.label.toLowerCase());
      }
      Object.assign(d, { firstName: p.firstName, lastName: p.lastName, nickname: p.nickname, color: p.color, color2: p.color2, country: p.country });
      if (!added.has(d.reg) && JSON.stringify(d) !== before) updated.add(d.reg);
    }
    seen.add(d.reg);
    if (!d.classes.some((c) => c.name === p.className)) {
      if (d.classes.length >= MAX_CLASSES) { problems.push(`A driver is already in ${MAX_CLASSES} classes; a further one was skipped.`); continue; }
      // level with those already in the class before this import
      d.classes.push({ name: p.className, turns: floorOf(current, p.className), races: 0, lastRacedAt: null });
      if (!added.has(d.reg)) updated.add(d.reg);
    }
  }
  if (repeated) problems.push(`${repeated} row(s) repeat a registration number and class; the last one was used.`);
  if (full) problems.push(`The roster is full (${MAX_DRIVERS} drivers): ${full} row(s) skipped.`);
  return { drivers, added: added.size, updated: updated.size, unchanged: seen.size - added.size - updated.size, problems };
}

/** Sit a driver out, or bring them back level with the others (no back-to-back catching up). */
export function setActive(drivers: Driver[], reg: string, active: boolean) {
  const d = drivers.find((x) => x.reg === reg);
  if (!d) throw new Error('That driver is not on the roster.');
  if (active && !d.active) for (const c of d.classes) c.turns = Math.max(c.turns, floorOf(drivers, c.name, d));
  d.active = active;
}

/** A heat was raced: everyone in it who is on the roster has had a turn. Matched by id only, never by name. */
export function recordHeat(drivers: Driver[], entries: { driverId?: string; className?: string }[], at: number) {
  let n = 0;
  for (const e of entries) {
    const d = e.driverId ? drivers.find((x) => x.reg === e.driverId) : undefined;
    if (!d) continue;
    const c = d.classes.find((x) => x.name === e.className) ?? [...d.classes].sort((a, b) => a.turns - b.turns)[0];
    if (!c) continue;
    c.turns++; c.races++; c.lastRacedAt = at;
    n++;
  }
  return n;
}

export interface Slot { reg: string; className: string }

/** Hand-arranged heats, from an operator or the file: only drivers and classes on the roster, each once. */
export function cleanHeats(drivers: Driver[], input: unknown): Slot[][] {
  if (!Array.isArray(input)) return [];
  const byReg = new Map(drivers.map((d) => [d.reg, d]));
  const seen = new Set<string>();
  return input.slice(0, MAX_DRIVERS).map((heat) => (Array.isArray(heat) ? heat.slice(0, 100) : []).flatMap((s: any): Slot[] => {
    const d = byReg.get(s?.reg);
    const key = JSON.stringify([s?.reg, s?.className]);
    if (!d?.classes.some((c) => c.name === s?.className) || seen.has(key)) return [];
    seen.add(key);
    return [{ reg: d.reg, className: s.className }];
  })).filter((h) => h.length);
}

/** A heat was raced: each of its drivers leaves the first hand-arranged heat they were waiting in. */
export function dropRaced(heats: Slot[][], entries: { driverId?: string; className?: string }[]): Slot[][] {
  const left = heats.map((h) => [...h]);
  for (const e of entries) {
    for (const h of left) {
      const i = h.findIndex((s) => s.reg === e.driverId && (e.className === undefined || s.className === e.className));
      if (i >= 0) { h.splice(i, 1); break; }
    }
  }
  return left.filter((h) => h.length);
}

/** data/drivers.json → drivers. Throws if it isn't a roster; a broken record is dropped. */
export function parseRoster(text: string): { drivers: Driver[]; arranged: Slot[][]; importedAt: number | null } {
  const doc = JSON.parse(text);
  if (!Array.isArray(doc?.drivers)) throw new Error('not a roster');
  const num = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 ? (v as number) : 0);
  const time = (v: unknown) => (Number.isFinite(v) ? (v as number) : null);
  const seen = new Set<string>();
  const drivers: Driver[] = [];
  for (const d of doc.drivers.slice(0, MAX_DRIVERS)) {
    const reg = cleanText(d?.reg, MAX_REG), label = cleanText(d?.label, 60);
    if (!reg || !label || seen.has(reg) || !Array.isArray(d.classes)) continue;
    seen.add(reg);
    drivers.push({
      reg, label,
      firstName: cleanText(d.firstName, 40), lastName: cleanText(d.lastName, 40), nickname: cleanText(d.nickname, 40),
      color: cleanColor(d.color), color2: cleanColor(d.color2), country: cleanText(d.country, 40),
      active: d.active !== false,
      classes: d.classes.slice(0, MAX_CLASSES).map((c: any) => ({ name: cleanText(c?.name, 40), turns: num(c?.turns), races: num(c?.races), lastRacedAt: time(c?.lastRacedAt) })),
    });
  }
  return { drivers, arranged: cleanHeats(drivers, doc.arranged), importedAt: time(doc.importedAt) };
}
