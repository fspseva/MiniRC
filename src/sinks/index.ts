// Sinks: send live events somewhere else (a live timing website, your own server, a file…).
//
// Events (see docs/protocol.md → "Events"): heat.started, lap, heat.finished, plus anything an extension
// emits. Every event is { type, at (ISO time), ...fields }.
//
// To add a sink: write a SinkPlugin and add it to SINKS. Turn it on in minirc.config.json:
//   "sinks": ["log"]   or   "sinks": [{ "id": "my-server", "url": "https://…" }]
// handle() must return quickly and never throw into the race: queue slow work (network) and retry it
// in the background, keeping a local copy so nothing is lost while offline.

import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

export interface AppEvent {
  type: string;
  /** ISO time the event happened. */
  at: string;
  [field: string]: unknown;
}

export interface Sink {
  handle(ev: AppEvent): void;
  close?(): Promise<void>;
}

export interface SinkContext {
  /** This sink's entry in minirc.config.json ({ id, ...options }). */
  options: Record<string, unknown>;
  /** Folder for logs (MINIRC_CAPTURES). */
  capturesDir: string;
  /** Folder for the app's data (MINIRC_DATA): e.g. a queue kept while offline. */
  dataDir: string;
  /** MiniRC's version (package.json). */
  version: string;
  log(m: string): void;
}

export interface SinkPlugin {
  id: string;
  create(ctx: SinkContext): Promise<Sink>;
}

/** Writes every event as one JSON line to captures/events-<date>.log. Useful to see what a sink would get. */
const log: SinkPlugin = {
  id: 'log',
  async create({ capturesDir, log }) {
    let failed = false;
    return {
      handle(ev) {
        const file = join(capturesDir, `events-${ev.at.slice(0, 10)}.log`);
        mkdir(capturesDir, { recursive: true })
          .then(() => appendFile(file, JSON.stringify(ev) + '\n'))
          .catch((e) => { if (!failed) log(`log sink: ${(e as Error).message}`); failed = true; });
      },
    };
  },
};

import { remote } from './remote.ts';

/** Every sink in the repo, by id. None is on unless listed in "sinks". */
export const SINKS: Record<string, SinkPlugin> = { log, remote };
