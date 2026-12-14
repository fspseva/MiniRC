// Race control: heat commands, engine events → screens and app events, storing finished heats.

import { defaultConfig } from '../engine.ts';
import type { Entry, LapEvent, RaceConfig } from '../types.ts';
import type { ServerContext } from './context.ts';
import { publicSnapshot } from './public-state.ts';

/** The heat's entries from a client: only the known fields, as short strings. */
export function cleanEntries(input: unknown): Entry[] {
  const ids = new Set<string>();
  return (Array.isArray(input) ? input : []).map((e: any) => {
    const entry: Entry = { carId: String(e?.carId), driver: String(e?.driver ?? '').trim().slice(0, 60) };
    if (typeof e?.driverId === 'string' && e.driverId) {
      entry.driverId = e.driverId.slice(0, 64);
      if (ids.has(entry.driverId)) throw new Error(`${entry.driver} is on two cars.`);
      ids.add(entry.driverId);
      if (typeof e.className === 'string') entry.className = e.className.slice(0, 40);
    }
    return entry;
  });
}

export function setupRace(ctx: ServerContext, opts: { minLapMs: () => number; hasTrack: () => boolean; stored?: () => Promise<void> }) {
  const { engine, hub, storage, source, events, cars, log } = ctx;
  const pushState = () => hub.broadcast({ type: 'state', state: publicSnapshot(engine) }, 'public');

  // ---------- engine → screens, events, source ----------
  engine.on('change', pushState);
  engine.on('log', (m: string) => log(m));
  engine.on('lap', (ev: LapEvent) => {
    hub.broadcast({ type: 'lap', lap: ev }, 'public');
    events.emit('lap', { lap: ev });
  });
  engine.on('inferred', (ev) => hub.broadcast({ type: 'inferred', ...ev }, 'public'));
  engine.on('startSource', () => {
    if (source.setTags) {
      const tags = (engine.config?.entries ?? []).map((e) => cars.find((c) => c.id === e.carId)?.tag ?? '').filter(Boolean);
      source.setTags(tags);
    }
    source.start();
    events.emit('heat.started', { config: engine.config });
  });
  engine.on('stopSource', () => source.stop());
  engine.on('finished', async (snap) => {
    events.emit('heat.finished', { snapshot: snap });
    try {
      const where = await storage.saveHeat(snap);
      log(`result saved to ${where}`);
      await opts.stored?.();
    } catch (e) {
      log(`could not store the heat: ${(e as Error).message}`);
    }
    hub.broadcast({ type: 'results' }, 'public');
  });

  setInterval(() => {
    engine.tick();
    if (ctx.isLive()) pushState();
  }, 100);

  // ---------- commands ----------
  hub.command('configure', (msg) => {
    if (!opts.hasTrack()) throw new Error('Add a track first (menu → Tracks): a race needs an active track.');
    // the minimum lap always comes from the active track (Track settings), never from the client
    const cfg: RaceConfig = { ...defaultConfig(), ...msg.config, minLapMs: opts.minLapMs() };
    cfg.entries = cleanEntries(cfg.entries);
    const out = cfg.entries.find((e) => cars.find((c) => c.id === e.carId)?.racing === false);
    if (out) throw new Error(`Car ${cars.find((c) => c.id === out.carId)!.number} is not in the race. Tick it on the Cars page.`);
    engine.configure(cfg);
  });
  hub.command('start', () => {
    if (!opts.hasTrack()) throw new Error('Add a track first (menu → Tracks): a race needs an active track.');
    // the heat may have waited on the grid while the operator changed the track: use the current one
    if (engine.config && engine.phase === 'grid') engine.config.minLapMs = opts.minLapMs();
    engine.start();
  });
  hub.command('flag', () => engine.flag());
  hub.command('abort', () => engine.abort());
  hub.command('reset', () => engine.reset());
  hub.command('adjust', (msg) => engine.adjust(String(msg.carId), msg.delta === -1 ? -1 : 1));
  hub.command('removeInferred', (msg) => engine.removeInferred(String(msg.carId)));
  hub.command('nextHeat', (msg) => {
    const n = msg.next;
    const entries = Array.isArray(n?.entries) ? n.entries
      .filter((e: any) => e && typeof e.driver === 'string' && e.driver.trim() && cars.some((c) => c.id === String(e.carId) && c.racing !== false))
      .slice(0, ctx.maxRacing)
      .map((e: any) => {
        const carId = String(e.carId);
        const className = (typeof e.className === 'string' && e.className.slice(0, 40)) || cars.find((c) => c.id === carId)!.className;
        return { carId, driver: e.driver.trim().slice(0, 60), ...(className && { className }) };
      }) : [];
    engine.nextHeat = entries.length ? { heatName: String(n.heatName ?? '').slice(0, 40), entries } : null;
    pushState();
  });
  hub.command('screen', (msg) => {
    engine.screenOverride = msg.screen ?? null;
    pushState();
  });

  hub.onConnect((send) => send({ type: 'state', state: publicSnapshot(engine) }), 'public');
}
