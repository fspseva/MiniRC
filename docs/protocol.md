# MiniRC protocol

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

## Access levels

Each screen is either an **operator** (may do everything) or **public** (sees the race, may only use public
commands such as joining the kiosk queue). See `src/server/access.ts`.
- Without `"operatorPin"` in `minirc.config.json`, every screen is an operator (as before).
- With a PIN (4–12 digits), a screen is an operator when it runs on the race computer itself (localhost) or
  after typing the PIN at `/login` (a cookie remembers it). Every other device is public.
- A page can ask for less with `/ws?as=public` (the kiosk does, so it never receives anyone's contacts).
- Right after connecting the server sends `{ type: "access", level }`.
- Public screens get only the messages marked *public* below. A command they may not send answers `error`;
  an operator-only route answers 401; an operator page (`/operator`, `/builder`, `/assembly`) redirects to
  `/login`.

## On connect
The server sends, in this order: `access`, `state`, `settings`, `tracks`, `hello`, then whatever extensions
send (e.g. `kiosk.queue`).

Public messages: `access`, `state`, `lap`, `inferred`, `tracks`, `settings`, `results`, `hello`,
`kiosk.public`. Everything else goes to operators only.

## Server → client

| type | when | fields |
|---|---|---|
| `hello` | on connect | `protocol` (1), `source` (name of the timing source, e.g. `"simulator"`), `registering` (carId or null), `lastTag` (see `tag`, or null), `maxCars` (fleet size limit), `maxRacing` (cars that can be in the race), `formats`: the race formats on offer, `[{ id, label, modes: ["time", "laps"], orders: ["laps", "bestLap"] }]` (`orders`: what a heat can be ordered by, the club's default first; left out if the format has only one order) |
| `state` | on every change; every 100 ms while a heat is live | `state`: Snapshot (below) |
| `lap` | a car completed a lap | `lap`: `{ carId, driver, lap, lapMs, personalBest, raceBest, finished }` |
| `inferred` | missed laps were inferred for a car | `carId`, `driver`, `count` |
| `tag` | any transponder crossed the line (also outside heats) | `tag`, `carId` (or null if unknown), `t` |
| `registering` | the Operator started/cancelled registering a transponder | `carId` (null = cancelled) |
| `registered` | a transponder was assigned to a car | `carId`, `tag` |
| `tracks` | on connect and after any track change | `tracks`: `{ activeId, tracks: [{ id, name, minLapMs, layout? }] }` (`layout`: see `public/layout/track-layout.js`) |
| `settings` | on connect and after club settings change | `settings`: `{ clubName, tagline, accent, logo, render }` (`logo`: URL or null; `render`: 3D look from the Track Lab or null) |
| `results` | a heat was stored | none; fetch `GET /api/results` |
| `drivers` | operators: on connect, after any roster change and when the heat on the grid changes | `drivers`: `[{ reg, label, firstName, lastName, nickname, color, color2, country, active, classes: [{ name, turns, races, lastRacedAt }] }]`, `current`: `[{ reg, className }]` of the heat on the grid or racing, `importedAt` |
| `log` | a server log line | `message` |
| `error` | a command was rejected | `message` (for the user) |

### Snapshot (`state.state`)
Defined in `src/types.ts` (`Snapshot`, `Standing`, `RaceConfig`). A car (`cars[]`) and a standing have `color` and, for two-colour liveries, `color2` (null or absent = one colour); screens paint them cut horizontally, top and bottom half (`livery()` in `public/client.js`).

```jsonc
{
  "phase": "idle | grid | countdown | running | finishing | finished",
  "serverNow": 1764500000000,
  "config": { "heatName": "Heat 3", "kind": "race",          // race format id (src/formats): race, qualify, …
              "mode": "time | laps",
              "durationMs": 300000, "laps": 20, "entries": [{ "carId": "1", "driver": "Ana" }],
              "minLapMs": 3000, "firstCrossingStarts": true, "finishTimeoutMs": 20000,
              "autoFillMissed": true, "missedTolerance": 0.15 },          // null when idle
  "cars": [{ "id": "1", "number": "1", "tag": "A1B2C", "name": "Red", "color": "#E5484D", "className": "Mini-Z" }],  // className optional; number: what's on the car, may repeat. A standing has carNumber when it differs from carId
  "countdownEndsAt": null, "greenAt": null, "elapsedMs": 0,
  "remainingMs": null,                                                    // time mode only
  "leaderLaps": 0,
  "standings": [{ "pos": 1, "carId": "1", "driver": "Ana", "carName": "Red", "color": "#E5484D",
                  "className": "Mini-Z",   // the driver's: the roster class of the heat, else the car's; left out if none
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
| `configure` | `config`: partial RaceConfig | puts the heat on the grid; `kind` must be one of `hello.formats` (a `mode` the format doesn't support becomes its first mode; `rankBy`, `laps` or `bestLap`, left out or unsupported, becomes its first order); `minLapMs` always comes from the active track |
| `start` | none | 3-2-1 countdown, then green |
| `flag` | none | chequered flag now |
| `abort` | none | stop the heat without results |
| `reset` | none | back to idle |
| `adjust` | `carId`, `delta` (1 or -1) | manual ±1 lap |
| `removeInferred` | `carId` | undo the last inferred lap |
| `nextHeat` | `next`: `{ heatName, entries: [{ carId, driver, className? }] }` (`className` left out = the car's) | heat being prepared (shown small on the Big screen); empty entries = none |
| `screen` | `screen`: null, `"espera"` or `"live"` | force what the Big screen shows |

**Drivers** (operator only)

An entry of `configure` may carry `driverId` (a roster `reg`) and `className`, so the race counts for that
driver. `state` never includes them. The same `driverId` twice in a heat is refused.

| type | fields |
|---|---|
| `drivers.setActive` | `reg`, `active` (false = sitting out) |
| `drivers.remove` | `reg` |
| `drivers.arrange` | `heats` (`[[{ reg, className }]]`, the heats moved by hand; `[]` = automatic order) |
| `drivers.clear` | none (new event) |

**Cars and transponders** (not allowed while a heat is live, except `editCar`)
| type | fields |
|---|---|
| `addCar` | `name?`, `color?` (`#RRGGBB`), `className?` |
| `setRacing` | `carIds`, `racing` (boolean): in or out of the race, all or none; cars carry `racing: false` when out |
| `editCar` | `carId`, `number?` (up to 4 characters; `''` = the id again), `name?`, `color?`, `color2?` (second livery colour; `null` = one colour), `className?` (racing class; `''` = none) |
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

**Dashboard layouts** (saved on the race computer, for every device)

| type | fields |
|---|---|
| `saveDashboard` | `name`, `widgets: [{ id, x, y, w, h }]`. Same name as a saved layout replaces it; a built-in's name is refused |
| `removeDashboard` | `id` (only saved layouts; built-ins such as Desktop, the default, can't be deleted) |

The server answers both, and greets operators on connect, with `dashboards` `{ layouts: [{ id, label, widgets }] }`.

## HTTP

| route | answer |
|---|---|
| `GET /api/settings` | the `settings` object above |
| `POST /api/settings` | body: any of `clubName`, `tagline`, `accent`, `render` (null = defaults), `logo` (data URL of a PNG/JPG/WebP/SVG, or null to remove). Answer `{ ok, settings }` or `400 { ok: false, error }` |
| `GET /api/logo` | the logo image, or 404 |
| `POST /api/drivers/import` | `{ csv }` (the file's text, up to 2 MB; LiveTime column names, `RegistrationNumber` required) → `{ ok, added, updated, unchanged, total, problems }`, or `400 { ok: false, error }` |
| `GET /api/results` | `{ settings, heats }`: today's heats, newest first: `{ id, name, kind, label, tag, mode, rankBy, finishedAt, bestMs, results: [{ id, driver, carId, carNumber, carName, carColor, carColor2, pos, laps, bestMs, totalMs, gap, className }] }` (`label`, `tag`: from the heat's format) |
| `GET /api/operator` | public. `{ layout, layouts: [{ id, label }], modules, pin, urls }`: the default layout (`"layout"` in `minirc.config.json`), the layouts to pick from, the Operator modules (`[{ id, label, hint?, page?, widgets?: [{ id, label }] }]`, see `src/server/operator.ts`), whether an operator PIN is on, and this computer's addresses on the network |
| `GET /api/results/file?heat=<id>&type=pdf\|json` | public. One of today's heats as a download: a one-page PDF, or the heat results file (below). `404` for a heat that isn't today's |
| `POST /api/login` | public. `{ pin }` → `{ ok }` and a session cookie, or `401 { ok: false, error }` (5 wrong PINs a minute → wait) |
| `POST /api/logout` | public. Forgets this browser's session |
| `GET /api/diag` | diagnostics (system, source, HID devices, cars, last 80 log lines); the format may change |

`GET /api/settings`, `GET /api/logo`, `GET /api/results` and `GET /api/results/file` are public; every other route needs an operator.

Pages: `/` (home), `/screen`, `/login`, `/kiosk` (when the kiosk is on) are public; `/operator`
(`?layout=<name>` picks a layout from `public/operator/layouts/`; `#<module>` opens a page), `/builder`,
`/assembly` need an operator. Everything else under `public/` is served as a static file.

## Heat results file

When a heat finishes, its results are written to `data/results/` as `<date>-<time>-<name>-<id>.pdf` and
`.json` (next to the full snapshot, `<ISO time>.json`). The same files can be downloaded from the Operator.

```jsonc
{
  "format": "minirc.heat-results", "version": 1,          // the version changes if a field changes or goes
  "club": { "name": "Mini RC", "tagline": "Racing" },
  "heat": { "id": 1, "name": "Heat 1", "type": "qualify", "label": "Qualify", "mode": "time",
            "orderedBy": "bestLap",                        // "laps" | "bestLap" | null
            "durationMs": 300000, "lapsToRun": null,       // the one that doesn't apply to the mode is null
            "finishedAt": "2026-12-13T11:26:27.812Z" },
  "bestLap": { "driver": "Ana", "ms": 6235 },              // null if nobody completed a lap
  "results": [                                             // in finishing order
    { "pos": 1, "driver": "Ana", "class": "Mini-Z", "car": { "id": "2", "number": "2", "name": "Blue", "color": "#2F6FDF", "color2": null },
      "laps": 12, "bestLapMs": 6235, "totalMs": 82100, "gap": { "kind": "leader" } }
  ]
}
```

## Extensions

Everything an extension adds is prefixed with its id (see `src/extensions/index.ts`):
- its commands and broadcasts are `"<id>.<name>"` (e.g. `{ "type": "points.reset" }`);
- its routes live under `/api/ext/<id>/`, its files under `/ext/<id>/`;
- an Operator panel it ships at `/ext/<id>/<panel>.js` is named `"<id>.<panel>"` in a layout;
- its commands, routes and broadcasts are for operators unless it marks them public.

### Kiosk (`"extensions": ["kiosk"]`)

| message | level | fields |
|---|---|---|
| → `kiosk.join` | public | `name`, `whatsapp`, `email?`, `consent: true` → answers that screen `kiosk.joined` `{ name, position }`, or `error` |
| ← `kiosk.public` | public | `settings: { title, askEmail, consentText }`, `waiting` (how many in line). No names, no contacts |
| ← `kiosk.queue` | operator | `settings: { title, askEmail, consentText, keepDays }`, `people: [{ id, name, whatsapp, email, joinedAt, consent: { at, text }, status: "waiting" \| "called" \| "raced" }]` |
| → `kiosk.call` | operator | `ids` (they go to Next heat) |
| → `kiosk.requeue` / `kiosk.raced` / `kiosk.forget` | operator | `id` (`forget` deletes the person and their contacts) |
| → `kiosk.settings` | operator | `settings` (any of the fields of `kiosk.queue.settings`) |

People called for a heat are marked `raced` when that heat finishes with them in it. Contacts are deleted
`keepDays` after signing up.

## Events

Live events for sinks (`src/sinks/`) and extensions. Each is one JSON object `{ type, at, ...fields }`, `at`
being an ISO time.

| type | fields |
|---|---|
| `heat.started` | `config` (RaceConfig; entries of imported drivers carry `driverId`, their RegistrationNumber), sent at the green light |
| `lap` | `lap` (as in the `lap` message) |
| `heat.finished` | `snapshot` (the final Snapshot) |
| `<extension>.<name>` | whatever the extension sends |

The `log` sink (`"sinks": ["log"]`) writes them to `captures/events-<date>.log`, one per line.

### Remote sink (your own server)
`"sinks": [{ "id": "remote", "url": "https://…", "key": "…" }]` sends the events to your server
(`src/sinks/remote.ts`):

```
POST <url>
authorization: Bearer <key>
content-type: application/json

{ "app": "MiniRC", "version": "0.2.0", "batch": "<uuid>", "events": [ { "type": "lap", "at": "…", … }, … ] }
```

- **Delivery:** any 2xx answer counts as delivered. Events arrive in order, up to `maxBatch` per request.
- **Retries:** after a failure the same events are sent again with the **same `batch` id**, so a server that
  already stored that batch should ignore it.
- **Offline:** events wait in a queue kept in `data/remote-queue-*.json` while the server can't be reached,
  retried with a growing wait (up to a minute).
- **Options:** `batchMs` (1000), `maxBatch` (200), `maxQueue` (20000), `timeoutMs` (10000), `only` (event
  types to send).
- **Address:** `url` must be `https://`; plain `http://` only on this computer or the local network.
