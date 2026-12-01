// Timing source startup (open, retry) and diagnostics (desktop app panel and "Export diagnostics").

import { hostname, platform, release, arch } from 'node:os';
import { SOURCES, type SourcePlugin } from '../sources/index.ts';
import type { ServerContext } from './context.ts';
import { json } from './http.ts';

/** Opens the device. Fails → exits, unless in the desktop app and the source keeps trying. */
export async function openSource(ctx: ServerContext, plugin: SourcePlugin, inApp: boolean) {
  const { source, log } = ctx;
  if (!source.open) return;
  const retry = inApp && plugin.keepTrying === true;
  const { label } = plugin;
  try { await source.open(); }
  catch (e: any) {
    if (!retry) { console.error(`\n  ${label}: ${e.message}\n`); process.exit(1); }
    log(`${label}: ${e.message} — retrying every 3 s`);
  }
  if (retry) {
    // cable plugged in after the app opened, or a cable that came loose: reopen on its own
    let wasOpen = source.isOpen === true;
    setInterval(async () => {
      if (source.isOpen) { wasOpen = true; return; }
      if (wasOpen) { log(`${label}: connection lost — looking for the device again`); wasOpen = false; }
      try { await source.open!(); } catch {}
    }, 3000);
  }
}

export function setupDiag(ctx: ServerContext, opts: { sourceId: string; recentLog: string[]; lastTag: () => unknown }) {
  const { source, engine, cars, http } = ctx;
  http.route('GET /api/diag', async (_req, res) => {
    // each source adds its own fields (e.g. EasyLAP: hidDevices, hidError, easylap), active or not
    const extra: Record<string, unknown> = {};
    for (const p of Object.values(SOURCES)) {
      if (p.diagnostics) Object.assign(extra, await p.diagnostics(p.id === opts.sourceId ? source : null).catch((e) => ({ [`${p.id}Error`]: (e as Error).message })));
    }
    json(res, 200, {
      at: new Date().toISOString(),
      source: source.name,
      system: { platform: platform(), release: release(), arch: arch(), host: hostname(), node: process.versions.node, electron: process.versions.electron ?? null },
      ...extra,
      lastTag: opts.lastTag(),
      cars: cars.map((c) => ({ id: c.id, name: c.name, tag: c.tag })),
      phase: engine.phase,
      log: opts.recentLog.slice(-80),
    });
  });
}
