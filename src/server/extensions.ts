// Starts the extensions listed in minirc.config.json, each with its own namespaced context.

import type { Extension, ExtensionContext } from '../extensions/index.ts';
import type { ServerContext } from './context.ts';

const NAME = /^[a-z][\w-]*$/i;

export async function setupExtensions(ctx: ServerContext, entries: unknown, registry: Record<string, Extension>) {
  const started: string[] = [];
  for (const entry of Array.isArray(entries) ? entries : []) {
    const options = (typeof entry === 'string' ? { id: entry } : entry) as Record<string, unknown>;
    const id = String(options?.id);
    const ext = registry[id];
    if (!ext) { ctx.log(`config: unknown extension "${id}"; skipped`); continue; }
    if (started.includes(id)) continue;
    const name = (n: string) => {
      if (!NAME.test(n)) throw new Error(`extension ${id}: invalid name "${n}"`);
      return `${id}.${n}`;
    };
    const ectx: ExtensionContext = {
      id,
      options,
      log: (m) => ctx.log(`${id}: ${m}`),
      snapshot: () => ctx.engine.snapshot(),
      on: (event, fn) => ctx.events.on(event, fn),
      emit: (n, fields = {}) => ctx.events.emit(name(n), fields),
      command: (n, fn) => ctx.hub.command(name(n), fn),
      broadcast: (n, fields = {}) => ctx.hub.broadcast({ ...fields, type: name(n) }),
      onConnect: (fn) => ctx.hub.onConnect((send) => fn((n, fields = {}) => send({ ...fields, type: name(n) }))),
      route: (method, path, fn) => {
        if (!/^[\w./-]+$/.test(path) || path.includes('..')) throw new Error(`extension ${id}: invalid route "${path}"`);
        ctx.http.route(`${method} /api/ext/${id}/${path.replace(/^\//, '')}`, fn);
      },
      serve: (dir) => ctx.http.serve(`/ext/${id}/`, dir),
      data: {
        read: async () => { const t = await ctx.storage.readDoc(`ext.${id}`); return t === null ? null : JSON.parse(t); },
        write: (value) => ctx.storage.writeDoc(`ext.${id}`, JSON.stringify(value, null, 2)),
      },
    };
    try {
      await ext.setup(ectx);
      started.push(id);
      ctx.log(`extension "${id}" on`);
    } catch (e) {
      // an extension that fails to start never stops the app
      ctx.log(`extension "${id}" could not start: ${(e as Error).message}`);
    }
  }
  return started;
}
