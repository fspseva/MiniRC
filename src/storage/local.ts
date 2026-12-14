// Local storage: the data folder on this computer. Same files as before the storage interface existed.
//   <name>.json      documents (cars, settings, tracks, extension data)
//   logo.*           club logo
//   minirc.db        finished heats and results (SQLite, see db.ts)
//   results/*        per finished heat: the full snapshot (.json), and its results as JSON and PDF

import { readFile, writeFile, rename, unlink, mkdir } from 'node:fs/promises';
import { join, basename } from 'node:path';
import { Store } from '../db.ts';
import type { Snapshot } from '../types.ts';
import type { Storage, StoredHeat } from './index.ts';

/** Only plain names: no folders, nothing hidden. */
function safeName(name: string) {
  if (!/^[\w.-]+$/.test(name) || name.startsWith('.') || basename(name) !== name) throw new Error(`invalid storage name: ${name}`);
  return name;
}

async function readOrNull<T>(read: () => Promise<T>): Promise<T | null> {
  try { return await read(); }
  catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null; throw e; }
}

export class LocalStorage implements Storage {
  private dir: string;
  private db: Store;

  constructor(dir: string, dbFile: string) {
    this.dir = dir;
    this.db = new Store(dbFile);
  }

  private docPath(name: string) { return join(this.dir, `${safeName(name)}.json`); }

  async readDoc(name: string) { return readOrNull(() => readFile(this.docPath(name), 'utf8')); }

  async writeDoc(name: string, text: string) {
    const file = this.docPath(name);
    await writeFile(file + '.tmp', text);
    await rename(file + '.tmp', file);
  }

  async quarantineDoc(name: string) {
    const file = this.docPath(name);
    const bad = `${file}.bad-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    await rename(file, bad).catch(() => {});
    return bad;
  }

  async readFile(name: string) { return readOrNull(() => readFile(join(this.dir, safeName(name)))); }
  async writeFile(name: string, data: Buffer) { await writeFile(join(this.dir, safeName(name)), data); }
  async deleteFile(name: string) { await unlink(join(this.dir, safeName(name))).catch(() => {}); }

  /** Database and results file are independent: one failing doesn't stop the other. */
  async saveHeat(snap: Snapshot) {
    const errors: string[] = [];
    let file = '';
    try { this.db.saveHeat(snap); } catch (e) { errors.push(`database: ${(e as Error).message}`); }
    try {
      await mkdir(join(this.dir, 'results'), { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      file = join(this.dir, 'results', `${stamp}.json`);
      await writeFile(file, JSON.stringify(snap, null, 2));
    } catch (e) { errors.push(`results file: ${(e as Error).message}`); }
    if (errors.length) throw new Error(errors.join('; '));
    return file;
  }

  async writeResult(name: string, data: Buffer) {
    await mkdir(join(this.dir, 'results'), { recursive: true });
    const file = join(this.dir, 'results', safeName(name));
    await writeFile(file, data);
    return file;
  }

  async heatsOfDay(day?: string) {
    return this.db.heatsOfDay(day) as StoredHeat[];
  }
}
