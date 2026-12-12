// Driver CSV with LiveTime ScoringEngine column names → driver profiles.
//
// Only the columns named below are read. Everything else (email, phone, address, birthday, membership
// numbers…) is dropped here and never stored, logged or sent. Replace this file to accept another format:
// the roster (roster.ts) only knows DriverProfile.

import { parseCsv } from './csv.ts';

export interface DriverProfile {
  /** RegistrationNumber: the driver's id in the origin system. */
  reg: string;
  firstName: string;
  lastName: string;
  nickname: string;
  className: string;
  /** Preferred colour (#RRGGBB): only a hint for which car to hand out. */
  color: string | null;
  color2: string | null;
  country: string;
}

export const MAX_REG = 64;

/** One line of plain text: no control, invisible or direction-changing characters, capped. */
export const cleanText = (v: unknown, max: number) =>
  String(v ?? '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();

/** LiveTime writes #AARRGGBB; #RRGGBB is accepted too. Anything else = no preference. */
export function cleanColor(v: unknown): string | null {
  const m = /^#(?:[0-9a-f]{2})?([0-9a-f]{6})$/i.exec(String(v ?? '').trim());
  return m ? `#${m[1].toUpperCase()}` : null;
}

/** A bad row is skipped and reported by its line number (never its contents). A file that isn't a driver list throws. */
export function readDriverCsv(text: string): { profiles: DriverProfile[]; problems: string[] } {
  const rows = parseCsv(text);
  if (!rows.length) throw new Error('That file is empty.');
  const header = rows[0].cells.map((h) => h.trim().toLowerCase());
  const column = new Map(header.map((h, i) => [h, i]));
  if (!column.has('registrationnumber')) {
    throw new Error(header.length === 1 && header[0].includes(';')
      ? 'That file is separated by semicolons. Export it with commas.'
      : 'That file has no RegistrationNumber column.');
  }
  const profiles: DriverProfile[] = [];
  const problems: string[] = [];
  for (const { line, cells } of rows.slice(1)) {
    const get = (name: string) => { const i = column.get(name); return i === undefined ? '' : cells[i] ?? ''; };
    const reg = cleanText(get('registrationnumber'), MAX_REG + 1);
    const firstName = cleanText(get('firstname'), 40);
    const nickname = cleanText(get('nickname'), 40);
    if (!reg) { problems.push(`Line ${line}: no registration number.`); continue; }
    if (reg.length > MAX_REG) { problems.push(`Line ${line}: registration number is too long.`); continue; }
    if (!firstName && !nickname) { problems.push(`Line ${line}: no first name or nickname.`); continue; }
    profiles.push({
      reg, firstName, nickname,
      lastName: cleanText(get('lastname'), 40),
      className: cleanText(get('classname'), 40),
      color: cleanColor(get('primarycolor')),
      color2: cleanColor(get('secondarycolor')),
      country: cleanText(get('country'), 40),
    });
  }
  return { profiles, problems };
}
