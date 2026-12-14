// MiniRC local server. This file only wires the modules together.
//   http://localhost:1228/screen    → big screen (display only)
//   http://localhost:1228/operator  → race control
//
// Settings come from minirc.config.json (see src/config.ts); env variables override it.
// SOURCE=sim (default) uses the simulator; SOURCE=serial PORT=/dev/cu.usbserial-XXXX uses the Kyosho reader;
// SOURCE=easylap uses the EasyLAP USB (npm run easylap).
// The WebSocket and HTTP messages are documented in docs/protocol.md.
//
// Folders (the Electron app points them at app.getPath('userData')):
//   MINIRC_DATA (default data/), MINIRC_CAPTURES (default captures/), MINIRC_PUBLIC (default public/).
// MINIRC_APP=1: don't exit if a device is missing; sources that support it retry every 3 s.
//
// Where things live:
//   src/sources/     timing hardware          src/storage/   where data is kept
//   src/formats/     race formats              src/sinks/     live events out
//   src/extensions/  everything else           src/server/    the modules wired below

import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { RaceEngine } from './engine.ts';
import { loadConfig } from './config.ts';
import { SOURCES } from './sources/index.ts';
import { STORAGES } from './storage/index.ts';
import { SINKS, type Sink } from './sinks/index.ts';
import { FORMATS, withClubOrder } from './formats/index.ts';
import { EXTENSIONS } from './extensions/index.ts';
import { Hub } from './server/hub.ts';
import { Http, json, readJson, refuse } from './server/http.ts';
import { Events, type ServerContext } from './server/context.ts';
import { loadCars, setupCars } from './server/cars.ts';
import { setupRace } from './server/race.ts';
import { setupTracks } from './server/tracks.ts';
import { setupSettings } from './server/settings.ts';
import { setupDrivers } from './server/drivers.ts';
import { setupDiag, openSource } from './server/diag.ts';
import { setupExtensions } from './server/extensions.ts';
import { setupOperator } from './server/operator.ts';
import { Access } from './server/access.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PUBLIC = process.env.MINIRC_PUBLIC ?? join(ROOT, 'public');
const DATA = process.env.MINIRC_DATA ?? join(ROOT, 'data');
const CAPTURES = process.env.MINIRC_CAPTURES ?? join(ROOT, 'captures');
const IN_APP = process.env.MINIRC_APP === '1';
/** Version of the protocol in docs/protocol.md, sent in 'hello'. Bump it on breaking changes. */
const PROTOCOL = 1;

// ---------- log (console, Operator, diagnostics) ----------
const hub = new Hub();
const recentLog: string[] = [];
function log(m: string) {
  const line = `[${new Date().toLocaleTimeString('en-GB')}] ${m}`;
  console.log(line);
  recentLog.push(line);
  if (recentLog.length > 200) recentLog.splice(0, recentLog.length - 200);
  hub.broadcast({ type: 'log', message: m });
}

// ---------- config, storage, source ----------
const { config, warnings: configWarnings } = await loadConfig(process.env.MINIRC_CONFIG ?? join(ROOT, 'minirc.config.json'), process.env);
configWarnings.forEach((w) => log(`config: ${w}`));

await mkdir(DATA, { recursive: true });
// "storage": "local"  or  { "id": "<storage>", ...options }
const storageEntry = (typeof config.storage === 'object' && config.storage ? config.storage : { id: config.storage ?? 'local' }) as Record<string, unknown>;
if (!STORAGES[String(storageEntry.id)]) log(`config: unknown storage "${String(storageEntry.id)}"; using local`);
const storagePlugin = STORAGES[String(storageEntry.id)] ?? STORAGES.local;
const storage = await storagePlugin.create({
  dataDir: DATA, dbFile: process.env.DB_FILE ?? join(DATA, 'minirc.db'), options: storageEntry,
});

const sourcePlugin = SOURCES[config.source];
const source = await sourcePlugin.create({ rawLogDir: CAPTURES, env: process.env });

// race formats the Operator offers: "formats": ["race", "qualify"] (default: all)
const formatIds = (Array.isArray(config.formats) ? config.formats : Object.keys(FORMATS)).filter((id) => {
  if (FORMATS[id]) return true;
  log(`config: unknown race format "${id}"; skipped`);
  return false;
});
// "rankBy": the club's default order per format, e.g. { "qualify": "laps" }
const { formats, warnings: orderWarnings } = withClubOrder(
  Object.fromEntries((formatIds.length ? formatIds : Object.keys(FORMATS)).map((id) => [id, FORMATS[id]])), config.rankBy);
orderWarnings.forEach((w) => log(`config: ${w}`));

const cars = await loadCars(storage, join(ROOT, 'electron', 'seed', 'cars.json'));
const engine = new RaceEngine(cars, { formats });
const http = new Http(PUBLIC);
// operator PIN: "operatorPin" in minirc.config.json (see server/access.ts)
const access = new Access(config.operatorPin);
http.levelOf = (req) => access.levelOf(req);
if (config.operatorPin !== undefined && !access.protected) log('config: operatorPin must be 4 to 12 digits; no PIN is set');
const ctx: ServerContext = {
  config, engine, storage, source, cars, hub, http, log, maxCars: 20, maxRacing: 10, modules: [],
  events: new Events(log),
  isLive: () => engine.phase === 'countdown' || engine.phase === 'running' || engine.phase === 'finishing',
};

// ---------- sinks (live events out) ----------
const sinks: Sink[] = [];
const { version: APP_VERSION } = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'));
for (const entry of Array.isArray(config.sinks) ? config.sinks : []) {
  const options = (typeof entry === 'string' ? { id: entry } : entry) as Record<string, unknown>;
  const plugin = SINKS[String(options?.id)];
  if (!plugin) { log(`config: unknown sink "${String(options?.id)}"; skipped`); continue; }
  try {
    const sink = await plugin.create({ options, capturesDir: CAPTURES, dataDir: DATA, version: APP_VERSION, log });
    ctx.events.on('*', (ev) => sink.handle(ev));
    sinks.push(sink);
    log(`sink "${plugin.id}" on`);
  } catch (e) {
    // a sink that can't start (e.g. a bad url) never stops the app
    log(`sink "${plugin.id}" could not start: ${(e as Error).message}`);
  }
}

// ---------- modules (the order sets what a new screen receives first: state, settings, tracks, hello) ----------
setupRace(ctx, { minLapMs: () => tracks.minLapMs(), hasTrack: () => tracks.active() !== null });
const { publicSettings } = await setupSettings(ctx);
const tracks = await setupTracks(ctx);
const fleet = setupCars(ctx);
setupDiag(ctx, { sourceId: sourcePlugin.id, recentLog, lastTag: fleet.lastTag });

hub.onConnect((send) => send({
  type: 'hello', protocol: PROTOCOL, source: source.name, registering: fleet.registering(), lastTag: fleet.lastTag(), maxCars: ctx.maxCars, maxRacing: ctx.maxRacing,
  formats: Object.values(formats).map((f) => ({ id: f.id, label: f.label, modes: f.modes, orders: f.orders })),
}), 'public');
await setupDrivers(ctx);
http.route('GET /api/results', async (_req, res) => {
  // label and tag come from the heat's format (an unknown one, e.g. from a removed plugin, shows its id)
  const heats = (await storage.heatsOfDay()).map((h) => ({ ...h, label: FORMATS[h.kind]?.label ?? h.kind, tag: FORMATS[h.kind]?.tag ?? h.kind }));
  json(res, 200, { settings: publicSettings(), heats });
}, 'public');
// Operator menu, widgets and layouts (server/operator.ts)
await setupOperator(ctx, PUBLIC, access);
// operator PIN: log in / out (public: it's how a screen becomes an operator)
http.route('POST /api/login', async (req, res) => { const r = access.login((await readJson(req)).pin, res, req.socket.remoteAddress ?? ''); json(res, r.ok ? 200 : 401, r); }, 'public');
http.route('POST /api/logout', (req, res) => { access.logout(req, res); json(res, 200, { ok: true }); }, 'public');
http.page('/', '/index.html', 'public');
http.page('/screen', '/screen.html', 'public');
http.page('/login', '/login.html', 'public');
for (const [path, file] of Object.entries({ '/operator': '/operator.html', '/builder': '/builder.html', '/assembly': '/assembly.html' })) {
  http.page(path, file);
}

// extensions last: their messages come after 'hello', and they see every core command already registered
await setupExtensions(ctx, config.extensions, EXTENSIONS);

source.on('passing', (p) => { if (!fleet.passing(p)) engine.passing(p); });
source.on('log', (m) => log(m));

// Ctrl+C: release the device (e.g. switch off the reader's auto mode) before exiting.
// Closing: release the device, and let sinks keep what they haven't sent yet.
async function shutdown() {
  await source.close?.().catch(() => {});
  await Promise.all(sinks.map((s) => s.close?.().catch(() => {})));
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

// ---------- start ----------
const server = createServer(http.handle);
hub.attach(server, refuse, (req) => access.levelOf(req));   // only this app's own pages; access level per screen (server/access.ts)
await openSource(ctx, sourcePlugin, IN_APP);

server.listen(config.httpPort, () => {
  const ips = Object.values(networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i!.address);
  console.log(`\n  MiniRC — source: ${source.name}`);
  console.log(`  Big screen: http://localhost:${config.httpPort}/screen`);
  console.log(`  Operator:   http://localhost:${config.httpPort}/operator`);
  for (const ip of ips) console.log(`  On the network: http://${ip}:${config.httpPort}/operator`);
  console.log('');
});
