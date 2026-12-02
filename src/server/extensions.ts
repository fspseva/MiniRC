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
      command: (n, fn, level) => ctx.hub.command(name(n), (msg, ws) => {
        const reply = (r: string, fields: Record<string, unknown> = {}) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ ...fields, type: name(r) })); };
        return fn(msg, reply, ws);
      }, level),
      broadcast: (n, fields = {}, level) => ctx.hub.broadcast({ ...fields, type: name(n) }, level),
      onConnect: (fn, level) => ctx.hub.onConnect((send) => fn((n, fields = {}) => send({ ...fields, type: name(n) })), level),
      route: (method, path, fn, level) => {
        if (!/^[\w./-]+$/.test(path) || path.includes('..')) throw new Error(`extension ${id}: invalid route "${path}"`);
        ctx.http.route(`${method} /api/ext/${id}/${path.replace(/^\//, '')}`, fn, level);
      },
      serve: (dir) => ctx.http.serve(`/ext/${id}/`, dir),
      page: (file, level) => {
        if (!/^[\w.-]+$/.test(file)) throw new Error(`extension ${id}: invalid page "${file}"`);
        ctx.http.page(`/${id}`, `/ext/${id}/${file}`, level);
      },
      operator: (m) => {
        const panel = (p: string) => { if (!NAME.test(p)) throw new Error(`extension ${id}: invalid panel "${p}"`); return `${id}.${p}`; };
        ctx.modules.push({
          id, label: String(m.label), hint: m.hint,
          page: m.page ? panel(m.page) : undefined,
          widgets: Object.entries(m.widgets ?? {}).map(([w, v]) => (typeof v === 'string' ? { id: panel(w), label: v } : { id: panel(w), label: String(v.label), size: v.size })),
        });
      },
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
