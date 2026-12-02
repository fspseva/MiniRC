// Remote sink: sends every event to your own server, as JSON over HTTPS.
//
//   "sinks": [{ "id": "remote", "url": "https://your-server.example/minirc/events", "key": "…" }]
//
// Each request is   POST <url>
//                   authorization: Bearer <key>          (when a key is set)
//                   content-type: application/json
//                   { "app": "MiniRC", "version": "0.2.0", "batch": "<id>", "events": [ { type, at, … }, … ] }
// and counts as delivered on any 2xx answer. The server should accept the same batch id twice (a retry after a
// lost answer) without storing it twice.
//
// The race never waits for the network: events go into a queue at once and are sent in the background, in
// order, a batch at a time. While the server is down or the internet is off, the queue is kept (also on disk,
// so it survives closing the app) and retried with a growing wait, up to a minute. Options:
//   url        required; https://, or http:// for this computer or the local network
//   key        sent as "authorization: Bearer <key>" (never written to the log)
//   batchMs    how long to gather events before sending (default 1000)
//   maxBatch   events per request (default 200)
//   maxQueue   events kept while offline; past this the oldest are dropped, with a log line (default 20000)
//   timeoutMs  per request (default 10000)
//   only       event types to send, e.g. ["heat.finished"] (default: all)

import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { join } from 'node:path';
import type { AppEvent, SinkPlugin } from './index.ts';

const num = (v: unknown, def: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : def;
};

/** https anywhere; plain http only to this computer or the local network (where there's no certificate). */
export function checkUrl(raw: unknown): URL {
  let u: URL;
  try { u = new URL(String(raw ?? '')); } catch { throw new Error('remote sink: "url" is missing or not a web address'); }
  if (u.protocol === 'https:') return u;
  const h = u.hostname.replace(/^\[(.*)\]$/, '$1');
  const local = h === 'localhost' || h.endsWith('.local') || h.endsWith('.lan') || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) || (isIP(h) === 6 && (h === '::1' || /^f[cd]/i.test(h)));
  if (u.protocol === 'http:' && local) return u;
  throw new Error('remote sink: "url" must start with https:// (plain http only on the local network)');
}

export const remote: SinkPlugin = {
  id: 'remote',
  async create({ options, dataDir, log, version }) {
    const url = checkUrl(options.url);
    const key = typeof options.key === 'string' && options.key ? options.key : null;
    const batchMs = num(options.batchMs, 1000, 0, 60_000);
    const maxBatch = num(options.maxBatch, 200, 1, 5000);
    const maxQueue = num(options.maxQueue, 20_000, 100, 1_000_000);
    const timeoutMs = num(options.timeoutMs, 10_000, 1000, 120_000);
    const only = Array.isArray(options.only) ? new Set(options.only.map(String)) : null;

    // the queue on disk: one file per destination, so two remote sinks never share one
    const file = join(dataDir, `remote-queue-${createHash('sha256').update(url.href).digest('hex').slice(0, 12)}.json`);
    let queue: AppEvent[] = [];
    try { queue = JSON.parse(await readFile(file, 'utf8')); if (!Array.isArray(queue)) queue = []; } catch { /* nothing waiting */ }
    if (queue.length) log(`remote sink: ${queue.length} event(s) waiting from last time; sending to ${url.host}`);

    let saving: Promise<void> = Promise.resolve();
    let saveT: NodeJS.Timeout | null = null;
    const save = () => {
      if (saveT) return;
      saveT = setTimeout(() => {
        saveT = null;
        const copy = JSON.stringify(queue);
        saving = saving.then(async () => { await mkdir(dataDir, { recursive: true }); await writeFile(`${file}.tmp`, copy); await rename(`${file}.tmp`, file); })
          .catch((e) => log(`remote sink: could not keep the queue on disk (${(e as Error).message})`));
      }, 200);
    };

    let timer: NodeJS.Timeout | null = null;
    let sending = false;
    let failures = 0;
    let down = false;      // said "can't reach" already (log once per outage)
    let closed = false;

    const schedule = (ms: number) => { if (!timer && !closed) timer = setTimeout(() => { timer = null; void flush(); }, ms); };

    async function flush() {
      if (sending || !queue.length) return;
      sending = true;
      const events = queue.slice(0, maxBatch);
      const batch = (events[0] as { _batch?: string })._batch ?? randomUUID();
      // the same events keep the same batch id across retries, so the server can drop repeats
      (events[0] as { _batch?: string })._batch = batch;
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'user-agent': `MiniRC/${version}`, ...(key ? { authorization: `Bearer ${key}` } : {}) },
          body: JSON.stringify({ app: 'MiniRC', version, batch, events: events.map(({ _batch, ...ev }: any) => ev) }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!res.ok) throw new Error(`the server answered ${res.status}`);
        queue.splice(0, events.length);
        save();
        failures = 0;
        if (down) { log(`remote sink: ${url.host} reachable again`); down = false; }
        if (queue.length) schedule(0);
      } catch (e) {
        failures++;
        if (!down) { log(`remote sink: can't reach ${url.host} (${(e as Error).message}); keeping events and retrying`); down = true; }
        schedule(Math.min(60_000, 1000 * 2 ** Math.min(failures - 1, 6)));
      } finally {
        sending = false;
      }
    }

    if (queue.length) schedule(0);

    return {
      handle(ev) {
        if (closed || (only && !only.has(ev.type))) return;
        queue.push({ ...ev });
        if (queue.length > maxQueue) {
          const drop = queue.length - maxQueue;
          queue.splice(0, drop);
          log(`remote sink: offline queue full; ${drop} oldest event(s) dropped`);
        }
        save();
        schedule(batchMs);
      },
      async close() {
        closed = true;
        if (timer) clearTimeout(timer);
        if (saveT) { clearTimeout(saveT); saveT = null; const copy = JSON.stringify(queue); saving = saving.then(async () => { await mkdir(dataDir, { recursive: true }); await writeFile(file, copy); }).catch(() => {}); }
        await saving;
      },
      /** For tests: events waiting to be sent. */
      pending: () => queue.length,
    } as any;
  },
};
