// Extensions: anything that isn't a timing source, a race format, storage or a sink — e.g. a
// championship table, admin roles, a points system, a kiosk mode.
//
// An extension is { id, setup(ctx) }. Everything it adds is namespaced with its id, so extensions never
// collide with the core or with each other:
//   commands    ctx.command('addRound', fn)    → WebSocket { type: '<id>.addRound', … }
//   events      ctx.emit('updated', {…})       → app event '<id>.updated' (sinks get it too)
//   broadcasts  ctx.broadcast('state', {…})    → every screen gets { type: '<id>.state', … }
//   routes      ctx.route('GET', 'table', fn)  → /api/ext/<id>/table
//   files       ctx.serve(dir)                 → /ext/<id>/… (an Operator panel there is "<id>.<file>" in a layout)
//   data        ctx.data.read() / write(value) → kept by the storage as document 'ext.<id>'
//
// To add one: write it (e.g. src/extensions/<id>/index.ts), add it to EXTENSIONS, and turn it on in
// minirc.config.json:  "extensions": ["<id>"]  or  [{ "id": "<id>", ...options }]

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { WebSocket } from 'ws';
import type { AppEvent } from '../sinks/index.ts';
import type { Snapshot } from '../types.ts';

export interface ExtensionContext {
  id: string;
  /** This extension's entry in minirc.config.json ({ id, ...options }). */
  options: Record<string, unknown>;
  log(m: string): void;
  /** Current heat, read-only. */
  snapshot(): Snapshot;
  /** App events: 'heat.started', 'lap', 'heat.finished', other extensions' '<id>.<name>', or '*' for all. */
  on(event: string, fn: (ev: AppEvent) => void): void;
  emit(name: string, fields?: Record<string, unknown>): void;
  command(name: string, fn: (msg: any, ws: WebSocket) => void | Promise<void>): void;
  broadcast(name: string, fields?: Record<string, unknown>): void;
  /** Sends something to each screen when it connects (e.g. the extension's current state). */
  onConnect(fn: (send: (name: string, fields?: Record<string, unknown>) => void) => void): void;
  route(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, fn: (req: IncomingMessage, res: ServerResponse, url: URL) => void | Promise<void>): void;
  serve(dir: string): void;
  data: { read(): Promise<unknown>; write(value: unknown): Promise<void> };
}

export interface Extension {
  id: string;
  setup(ctx: ExtensionContext): void | Promise<void>;
}

/** Every extension in the repo, by id. None is on unless listed in "extensions". */
export const EXTENSIONS: Record<string, Extension> = {};
