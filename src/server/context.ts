// What every server module (and extension) gets: config, engine, storage, hub, http, events, log.

import { EventEmitter } from 'node:events';
import type { AppConfig } from '../config.ts';
import type { RaceEngine } from '../engine.ts';
import type { Storage } from '../storage/index.ts';
import type { AppEvent } from '../sinks/index.ts';
import type { Car, PassingSource } from '../types.ts';
import type { Hub } from './hub.ts';
import type { Http } from './http.ts';
import type { OperatorModule } from './operator.ts';

/**
 * App events (heat.started, lap, heat.finished, and extension events). Sinks receive all of them.
 * emit('lap', { lap }) → listeners of 'lap' and of '*' get { type: 'lap', at, lap }.
 */
export class Events {
  private em = new EventEmitter();
  private onError: (m: string) => void;
  constructor(onError: (m: string) => void) { this.onError = onError; }

  emit(type: string, fields: Record<string, unknown> = {}) {
    const ev: AppEvent = { type, at: new Date().toISOString() };
    for (const [k, v] of Object.entries(fields)) if (k !== 'type' && k !== 'at') ev[k] = v;
    for (const name of [type, '*']) {
      for (const fn of this.em.listeners(name)) {
        try { (fn as (e: AppEvent) => void)(ev); }
        catch (e) { this.onError(`event ${type}: ${(e as Error).message}`); } // a listener never breaks the race
      }
    }
  }

  /** type '*' = every event. */
  on(type: string, fn: (ev: AppEvent) => void) { this.em.on(type, fn); }
}

export interface ServerContext {
  config: AppConfig;
  engine: RaceEngine;
  storage: Storage;
  source: PassingSource;
  /** The fleet (edited in place; the engine holds the same array). */
  cars: Car[];
  hub: Hub;
  http: Http;
  events: Events;
  log(m: string): void;
  /** A heat is counting down or running: cars and transponders can't change. */
  isLive(): boolean;
  maxCars: number;      // cars the fleet can hold
  maxRacing: number;    // of those, how many can be in the race
  /** Operator menu items and dashboard widgets added by extensions (see operator.ts). */
  modules: OperatorModule[];
}
