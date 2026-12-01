# miniRC protocol

**Version 1.** This is the contract between the server (`src/server.ts`) and every screen. A new screen
or tool only needs this page. The browser helper `public/client.js` (`connect()`) implements the client
side: reconnects, clock offset, routing by `type`.

- WebSocket: `ws://<host>:1228/ws` (the port comes from `httpPort` in `minirc.config.json` or `HTTP_PORT`)
- HTTP: `http://<host>:1228/api/…`
- Every WebSocket message is one JSON object with a `type`.
- Times are milliseconds. Absolute times (`serverNow`, `greenAt`, `t`…) are the server's `Date.now()`;
  clients correct for clock drift with `serverNow - Date.now()` from each `state` message.
- The server sends `hello` with `protocol: 1`. Breaking changes to this page bump that number; adding a new
  message type or a new field is not a breaking change, so clients must ignore what they don't know.

## Who may connect

Only the app's own pages. Other websites open in the same browser are refused (`src/server/http.ts`, `refuse`):
- **WebSocket and HTTP:** if the browser sends an `Origin` header, it must match the `Host` the page was
  opened at. Tools that send no `Origin` (curl, scripts) are allowed.
- **Host** must be an IP address, `localhost`, this computer's name or a local-network name (`.local`, `.lan`,
  `.home`, `.home.arpa`, `.internal`). Tablets open the app by IP address, so they keep working.
- **POST/PUT/DELETE** to `/api/` must send `content-type: application/json` (otherwise 415).

## On connect
The server sends, in this order: `state`, `settings`, `tracks`, `hello`.

## Server → client

| type | when | fields |
|---|---|---|
| `hello` | on connect | `protocol` (1), `source` (name of the timing source, e.g. `"simulator"`), `registering` (carId or null), `lastTag` (see `tag`, or null), `maxCars`, `formats`: the race formats on offer, `[{ id, label, modes: ["time", "laps"] }]` |
| `state` | on every change; every 100 ms while a heat is live | `state`: Snapshot (below) |
| `lap` | a car completed a lap | `lap`: `{ carId, driver, lap, lapMs, personalBest, raceBest, finished }` |
| `inferred` | missed laps were inferred for a car | `carId`, `driver`, `count` |
| `tag` | any transponder crossed the line (also outside heats) | `tag`, `carId` (or null if unknown), `t` |
| `registering` | the Operator started/cancelled registering a transponder | `carId` (null = cancelled) |
| `registered` | a transponder was assigned to a car | `carId`, `tag` |
| `tracks` | on connect and after any track change | `tracks`: `{ activeId, tracks: [{ id, name, minLapMs, layout? }] }` (`layout`: see `public/layout/track-layout.js`) |
| `settings` | on connect and after club settings change | `settings`: `{ clubName, tagline, accent, logo, render }` (`logo`: URL or null; `render`: 3D look from the Track Lab or null) |
| `results` | a heat was stored | none; fetch `GET /api/results` |
| `log` | a server log line | `message` |
| `error` | a command was rejected | `message` (for the user) |

### Snapshot (`state.state`)
Defined in `src/types.ts` (`Snapshot`, `Standing`, `RaceConfig`).

```jsonc
{
  "phase": "idle | grid | countdown | running | finishing | finished",
  "serverNow": 1764500000000,
  "config": { "heatName": "Heat 3", "kind": "race",          // race format id (src/formats): race, qualify, …
              "mode": "time | laps",
              "durationMs": 300000, "laps": 20, "entries": [{ "carId": "1", "driver": "Ana" }],
              "minLapMs": 3000, "firstCrossingStarts": true, "finishTimeoutMs": 20000,
              "autoFillMissed": true, "missedTolerance": 0.15 },          // null when idle
  "cars": [{ "id": "1", "tag": "A1B2C", "name": "Red", "color": "#E5484D" }],
  "countdownEndsAt": null, "greenAt": null, "elapsedMs": 0,
  "remainingMs": null,                                                    // time mode only
  "leaderLaps": 0,
  "standings": [{ "pos": 1, "carId": "1", "driver": "Ana", "carName": "Red", "color": "#E5484D",
                  "laps": 12, "lastLapMs": 6840, "bestLapMs": 6612, "totalMs": 82100,
                  "gap": { "kind": "leader" },   // | { kind: "time", ms } | { kind: "laps", laps } | { kind: "none" }
                  "finished": false, "started": true, "hasRaceBest": true,
                  "inferredLaps": 0, "manualLaps": 0 }],
  "display": { "title": "Race · 5 min", "gridTitle": "On the grid", "goal": "5 MIN", "goalNote": "most laps wins",
               "clock": "countdown | laps", "showLaps": true, "highlightRaceBest": true },  // from the format; null when idle
  "raceBest": { "carId": "1", "driver": "Ana", "ms": 6612 },
  "screenOverride": null,                                                 // null (automatic) | "espera" (club logo) | "live"
  "nextHeat": { "heatName": "Heat 4", "entries": [{ "carId": "2", "driver": "Bia" }] }
}
```

## Client → server

A rejected command answers that client with `error`. Accepted commands answer with the broadcasts they cause
(usually `state`).

**Heat**
| type | fields | notes |
|---|---|---|
| `configure` | `config`: partial RaceConfig | puts the heat on the grid; `kind` must be one of `hello.formats` (a `mode` the format doesn't support becomes its first mode); `minLapMs` always comes from the active track |
| `start` | none | 3-2-1 countdown, then green |
| `flag` | none | chequered flag now |
| `abort` | none | stop the heat without results |
| `reset` | none | back to idle |
| `adjust` | `carId`, `delta` (1 or -1) | manual ±1 lap |
| `removeInferred` | `carId` | undo the last inferred lap |
| `nextHeat` | `next`: `{ heatName, entries: [{ carId, driver }] }` | heat being prepared (shown small on the Big screen); empty entries = none |
| `screen` | `screen`: null, `"espera"` or `"live"` | force what the Big screen shows |

**Cars and transponders** (not allowed while a heat is live, except `editCar`)
| type | fields |
|---|---|
| `addCar` | `name?`, `color?` (`#RRGGBB`) |
| `editCar` | `carId`, `name?`, `color?` |
| `removeCar` | `carId` |
| `register` | `carId` (the next transponder read goes to this car) |
| `cancelRegister` | none |
| `clearTag` | `carId` |

**Tracks** (changes apply from the next heat)
| type | fields |
|---|---|
| `addTrack` | `name`, `minLapMs` |
| `editTrack` | `trackId`, `name?`, `minLapMs?` |
| `removeTrack` | `trackId` |
| `setActiveTrack` | `trackId` |
| `saveLayout` | `trackId`, `layout` (validated by `validateLayout` in `public/layout/track-layout.js`) |

## HTTP

| route | answer |
|---|---|
| `GET /api/settings` | the `settings` object above |
| `POST /api/settings` | body: any of `clubName`, `tagline`, `accent`, `render` (null = defaults), `logo` (data URL of a PNG/JPG/WebP/SVG, or null to remove). Answer `{ ok, settings }` or `400 { ok: false, error }` |
| `GET /api/logo` | the logo image, or 404 |
| `GET /api/results` | `{ settings, heats }`: today's heats, newest first: `{ id, name, kind, label, tag, mode, finishedAt, bestMs, results: [{ id, driver, carId, carName, carColor, pos, laps, bestMs, totalMs, gap }] }` (`label`, `tag`: from the heat's format) |
| `GET /api/operator` | `{ layout }`: the Operator layout set in `minirc.config.json` (default `"desktop"`) |
| `GET /api/diag` | diagnostics (system, source, HID devices, cars, last 80 log lines); the format may change |

Pages: `/` (home), `/screen`, `/operator` (`?layout=<name>` picks a layout from
`public/operator/layouts/`), `/builder`, `/assembly`. Everything else under `public/` is served as a static
file.

## Extensions

Everything an extension adds is prefixed with its id (see `src/extensions/index.ts`):
- its commands and broadcasts are `"<id>.<name>"` (e.g. `{ "type": "points.reset" }`);
- its routes live under `/api/ext/<id>/`, its files under `/ext/<id>/`;
- an Operator panel it ships at `/ext/<id>/<panel>.js` is named `"<id>.<panel>"` in a layout.

## Events

Live events for sinks (`src/sinks/`) and extensions. Each is one JSON object `{ type, at, ...fields }`, `at`
being an ISO time.

| type | fields |
|---|---|
| `heat.started` | `config` (RaceConfig), sent at the green light |
| `lap` | `lap` (as in the `lap` message) |
| `heat.finished` | `snapshot` (the final Snapshot) |
| `<extension>.<name>` | whatever the extension sends |

The `log` sink (`"sinks": ["log"]`) writes them to `captures/events-<date>.log`, one per line.
