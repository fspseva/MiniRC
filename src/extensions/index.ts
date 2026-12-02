// Extensions: anything that isn't a timing source, a race format, storage or a sink — e.g. a
// championship table, a points system, the kiosk (src/extensions/kiosk).
//
// An extension is { id, setup(ctx) }. Everything it adds is namespaced with its id, so extensions never
// collide with the core or with each other:
//   commands    ctx.command('addRound', fn)    → WebSocket { type: '<id>.addRound', … }
//   events      ctx.emit('updated', {…})       → app event '<id>.updated' (sinks get it too)
//   broadcasts  ctx.broadcast('state', {…})    → operator screens get { type: '<id>.state', … }
//   routes      ctx.route('GET', 'table', fn)  → /api/ext/<id>/table
//   files       ctx.serve(dir)                 → /ext/<id>/… (a panel there is "<id>.<file>")
//   page        ctx.page('kiosk.html')         → a short URL /<id> for a file it serves
//   operator    ctx.operator({ label, page, widgets }) → an item in the Operator's menu and dashboard widgets
//   data        ctx.data.read() / write(value) → kept by the storage as document 'ext.<id>'
//
// Access (src/server/access.ts): commands, routes, broadcasts and greetings are for operators. Pass
// 'public' as the last argument for what the big screen or a kiosk may use or see. Never send personal
// data (phone numbers, emails) to 'public'.
//
// To add one: write it (e.g. src/extensions/<id>/index.ts), add it to EXTENSIONS, and turn it on in
// minirc.config.json:  "extensions": ["<id>"]  or  [{ "id": "<id>", ...options }]

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { WebSocket } from 'ws';
import type { AppEvent } from '../sinks/index.ts';
import type { Snapshot } from '../types.ts';
import type { Level } from '../server/access.ts';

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
  /** fn gets the message and a reply(name, fields) that answers only the screen that sent it. */
  command(name: string, fn: (msg: any, reply: (name: string, fields?: Record<string, unknown>) => void, ws: WebSocket) => void | Promise<void>, level?: Level): void;
  broadcast(name: string, fields?: Record<string, unknown>, level?: Level): void;
  /** Sends something to each screen when it connects (e.g. the extension's current state). */
  onConnect(fn: (send: (name: string, fields?: Record<string, unknown>) => void) => void, level?: Level): void;
  route(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, fn: (req: IncomingMessage, res: ServerResponse, url: URL) => void | Promise<void>, level?: Level): void;
  serve(dir: string): void;
  /** A short URL /<id> for one of the files given to serve(). */
  page(file: string, level?: Level): void;
  /** Adds this extension to the Operator: a menu item (page) and/or dashboard widgets. Panel names are files in serve(). */
  operator(module: { label: string; hint?: string; page?: string; widgets?: Record<string, string | { label: string; size?: { w: number; h: number } }> }): void;
  data: { read(): Promise<unknown>; write(value: unknown): Promise<void> };
}

export interface Extension {
  id: string;
  setup(ctx: ExtensionContext): void | Promise<void>;
}

/** Every extension in the repo, by id. None is on unless listed in "extensions". */
import { kiosk } from './kiosk/index.ts';

export const EXTENSIONS: Record<string, Extension> = { kiosk };
