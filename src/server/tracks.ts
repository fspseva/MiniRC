// Track settings commands. Changes apply from the next heat: the minimum lap is copied into the heat
// config at 'configure' (see race.ts).

import { TrackStore } from '../tracks.ts';
import type { ServerContext } from './context.ts';

export async function setupTracks(ctx: ServerContext) {
  const { hub, storage, log } = ctx;
  const tracks = await TrackStore.open({
    read: () => storage.readDoc('tracks'),
    write: (text) => storage.writeDoc('tracks', text),
    quarantine: () => storage.quarantineDoc('tracks'),
  });
  for (const w of tracks.warnings) log(w); // problems found in tracks.json (also kept in the diagnostics log)

  const pushTracks = () => hub.broadcast({ type: 'tracks', tracks: tracks.state() }, 'public');
  const secs = (v: unknown) => (v === undefined ? undefined : Number(v));
  const cmd = (type: string, fn: (msg: any) => Promise<void>) => hub.command(type, async (msg) => { await fn(msg); pushTracks(); });

  cmd('addTrack', async (msg) => {
    const t = await tracks.add(msg.name, secs(msg.minLapMs) as number);
    log(`track "${t.name}" added, min lap ${(t.minLapMs / 1000).toFixed(1)} s`);
  });
  cmd('editTrack', async (msg) => {
    const t = await tracks.edit(String(msg.trackId), { name: msg.name, minLapMs: secs(msg.minLapMs) });
    log(`track "${t.name}", min lap ${(t.minLapMs / 1000).toFixed(1)} s`);
  });
  cmd('removeTrack', async (msg) => {
    const name = tracks.state().tracks.find((t) => t.id === String(msg.trackId))?.name;
    await tracks.remove(String(msg.trackId));
    log(`track "${name}" removed`);
  });
  cmd('saveLayout', async (msg) => {
    const t = await tracks.setLayout(String(msg.trackId), msg.layout);
    log(`track "${t.name}" layout saved`);
  });
  cmd('setActiveTrack', async (msg) => {
    await tracks.setActive(String(msg.trackId));
    log(`track "${tracks.active()!.name}" is now active (from the next heat)`);
  });

  hub.onConnect((send) => send({ type: 'tracks', tracks: tracks.state() }), 'public');
  return tracks;
}
