// Storage: everything the app keeps between runs goes through this interface.
//
// The default, "local", keeps today's files in the data folder (cars.json, settings.json, tracks.json,
// the logo, minirc.db and results/*.json). Another storage (e.g. one that also syncs to your own
// server) implements the same interface and is registered in STORAGES below; pick it with
// "storage": "<id>" in minirc.config.json.
//
// Rule: a race must never wait on the network. A remote storage should keep a local copy and sync in
// the background.

import type { Snapshot } from '../types.ts';
import { LocalStorage } from './local.ts';

export interface StoredResult {
  id: number; driver: string; carId: string; carNumber?: string; carName: string; carColor: string; carColor2: string | null;
  pos: number; laps: number; bestMs: number | null; totalMs: number | null; gap: unknown;
  /** The class the driver raced in; null = none. */
  className?: string | null;
}
export interface StoredHeat {
  id: number; name: string; kind: string; mode: string; finishedAt: string; bestMs: number | null;
  /** What ordered the heat ('laps' or 'bestLap'); null on heats stored before the setting existed. */
  rankBy?: string | null;
  /** The heat's length: milliseconds (time mode) and laps (laps mode). */
  durationMs?: number | null;
  lapsToRun?: number | null;
  results: StoredResult[];
}

export interface Storage {
  /**
   * Named JSON documents, as text: 'cars', 'settings', 'tracks', and extension data ('ext.<id>').
   * null = never saved. Each module parses and checks its own document.
   */
  readDoc(name: string): Promise<string | null>;
  /** Saves a document. Must be atomic: a crash never leaves half a file. */
  writeDoc(name: string, text: string): Promise<void>;
  /** Moves a document that can't be read out of the way, so it isn't lost. Returns where it went. */
  quarantineDoc(name: string): Promise<string>;

  /** Binary files by name (the club logo). null = not there. */
  readFile(name: string): Promise<Buffer | null>;
  writeFile(name: string, data: Buffer): Promise<void>;
  deleteFile(name: string): Promise<void>;

  /** Stores a finished heat. Returns where it went, for the log. */
  saveHeat(snap: Snapshot): Promise<string>;
  /** Keeps a results file of a finished heat (JSON, PDF). Returns where it went, for the log. */
  writeResult(name: string, data: Buffer): Promise<string>;
  /** Heats finished on a day (YYYY-MM-DD, local time; default today), newest first. */
  heatsOfDay(day?: string): Promise<StoredHeat[]>;
}

export interface StorageContext {
  /** Data folder (MINIRC_DATA). */
  dataDir: string;
  /** SQLite file (DB_FILE), default <dataDir>/minirc.db. */
  dbFile: string;
  /** This storage's section of minirc.config.json (e.g. a server URL), or undefined. */
  options: unknown;
}

export interface StoragePlugin {
  id: string;
  create(ctx: StorageContext): Promise<Storage>;
}

const local: StoragePlugin = {
  id: 'local',
  create: async ({ dataDir, dbFile }) => new LocalStorage(dataDir, dbFile),
};

export const STORAGES: Record<string, StoragePlugin> = { local };
