// Drivers: the event roster, imported from a CSV, and the turns each driver has had.
// The plan of upcoming heats is worked out by the Operator (public/operator/heat-plan.js).
// Everything here is for operators only.

import { readDriverCsv } from '../drivers/livetime.ts';
import { cleanHeats, dropRaced, mergeProfiles, parseRoster, recordHeat, setActive, type Driver, type Slot } from '../drivers/roster.ts';
import type { ServerContext } from './context.ts';
import { json, readJson } from './http.ts';

export const MAX_CSV = 2_000_000;

export async function setupDrivers(ctx: ServerContext) {
  const { hub, http, storage, engine, events, log } = ctx;
  let drivers: Driver[] = [];
  let arranged: Slot[][] = [];   // heats the operator moved drivers between
  let importedAt: number | null = null;
  const text = await storage.readDoc('drivers');
  if (text !== null) {
    try { ({ drivers, arranged, importedAt } = parseRoster(text)); }
    // the parse message can quote the file, which holds names: don't log it
    catch { log(`drivers: the roster could not be read; kept as ${await storage.quarantineDoc('drivers')}`); }
  }

  // one write at a time: they share a temporary file
  let writing = Promise.resolve();
  function save() {
    const doc = JSON.stringify({ importedAt, drivers, arranged }, null, 2);
    const done = writing.then(() => storage.writeDoc('drivers', doc));
    writing = done.catch((e) => log(`drivers: could not save: ${(e as Error).message}`));
    return done;
  }

  /** Who is on the grid or racing now: they already have this turn. */
  const current = () => (engine.phase === 'idle' || engine.phase === 'finished' ? []
    : (engine.config?.entries ?? []).filter((e) => e.driverId).map((e) => ({ reg: e.driverId!, className: e.className })));
  const message = () => ({ type: 'drivers', drivers, current: current(), arranged, importedAt });
  let sentCurrent = '[]';
  const push = () => { sentCurrent = JSON.stringify(current()); hub.broadcast(message()); };
  hub.onConnect((send) => send(message()));
  engine.on('change', () => { if (JSON.stringify(current()) !== sentCurrent) push(); });

  /** The one way drivers get in: a file the operator picks today, a fetch from a server later. */
  async function importCsv(csv: string) {
    if (csv.length > MAX_CSV) throw new Error('That file is too big to be a driver list.');
    const { profiles, problems } = readDriverCsv(csv);
    if (!profiles.length) throw new Error(problems[0] ?? 'That file has no drivers.');
    const merged = mergeProfiles(drivers, profiles);
    drivers = merged.drivers;
    importedAt = Date.now();
    push();
    await save();
    const all = [...problems, ...merged.problems];
    log(`drivers imported: ${merged.added} new, ${merged.updated} updated, ${merged.unchanged} unchanged, ${all.length} problem(s)`);
    return { added: merged.added, updated: merged.updated, unchanged: merged.unchanged, total: drivers.length, problems: all.slice(0, 50) };
  }

  http.route('POST /api/drivers/import', async (req, res) => {
    const body = await readJson(req, MAX_CSV + 200_000);
    if (typeof body.csv !== 'string') throw new Error('Send the file as { "csv": "…" }.');
    json(res, 200, { ok: true, ...(await importCsv(body.csv)) });
  });

  hub.command('drivers.setActive', async (msg) => { setActive(drivers, String(msg.reg), msg.active === true); push(); await save(); });
  hub.command('drivers.remove', async (msg) => {
    if (!drivers.some((d) => d.reg === msg.reg)) throw new Error('That driver is not on the roster.');
    drivers = drivers.filter((d) => d.reg !== msg.reg);
    push();
    await save();
  });
  /** The heats as the operator arranged them; [] goes back to the automatic order. */
  hub.command('drivers.arrange', async (msg) => { arranged = cleanHeats(drivers, msg.heats); push(); await save(); });
  /** A new event: empty the roster. */
  hub.command('drivers.clear', async () => { drivers = []; arranged = []; importedAt = null; log('drivers: roster cleared'); push(); await save(); });

  // a heat that went green counts once (±1 lap after the finish can end it a second time)
  let counted: number | null = null;
  events.on('heat.finished', (ev: any) => {
    const snap = ev.snapshot;
    if (!snap?.greenAt || snap.greenAt === counted) return;
    counted = snap.greenAt;
    const entries = snap.config?.entries ?? [];
    if (!recordHeat(drivers, entries, Date.now())) return;
    arranged = dropRaced(arranged, entries);
    push();
    save().catch(() => {});   // already logged
  });
}
