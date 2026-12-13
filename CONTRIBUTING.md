# Contributing

MiniRC is built from modules. Most changes touch one folder and one line in a registry, so several
people can work at once without stepping on each other.

```
src/engine.ts      race engine (crossings, lap filter, missed laps, ±1) — shared by everything, change with care
src/sources/       timing hardware            registry: src/sources/index.ts
src/formats/       race formats               registry: src/formats/index.ts
src/extensions/    everything else            registry: src/extensions/index.ts
src/storage/       where data is kept         registry: src/storage/index.ts
src/sinks/         live events out            registry: src/sinks/index.ts
src/server/        wiring (hub, http, cars, race, tracks, settings)
public/operator/   Operator panels and layouts
docs/protocol.md   every message between the server and the screens
```

Turn modules on in `minirc.config.json` (copy `minirc.config.example.json`). Without that file the app runs
as it always has.

## Setup

```bash
npm install
npm start          # simulator, http://localhost:1228/operator and /screen
npm test
```

Node 24 or newer; TypeScript runs directly (no build step). Node only strips types, so avoid TypeScript
features that generate code: no `enum`, no `namespace`, no `constructor(private x)`.

## Rules

- **A race never waits on anything.** No network call, slow disk or extension sits between a crossing and
  the screens. Sinks and remote storage queue their work in the background.
- **A module only uses the interfaces.** Don't import another module's internals; use the context you're given.
- **Tests stay green**, and `test/golden-heats.test.ts` stays unchanged unless a change of race results is the point.
- **Screens follow `docs/protocol.md`.** Adding a message or a field is fine (clients ignore what they
  don't know); changing or removing one bumps the protocol version.

## Add timing hardware

1. Write a class implementing `PassingSource` (`src/types.ts`): emit `'passing'` with `{ tag, t }` for each
   crossing. Optional: `open()`, `close()`, `isOpen`.
2. Add a `SourcePlugin` to `src/sources/index.ts`. Load native libraries inside `create()`.
3. Use it: `"source": "<id>"` in the config, or `SOURCE=<id> npm start`.

Record the device's raw bytes (`npm run capture`) and test the parser against them, like
`test/easylap.test.ts` does.

## Add a race format

A format decides the order, the gap and the labels; the engine does the rest (see `src/formats/race.ts`).

```ts
// src/formats/best-three.ts — ranked by the best total of 3 consecutive laps (example)
import type { HeatFormat, RunView } from './index.ts';
/** Lowest total of 3 consecutive laps (Infinity if fewer than 3 laps). */
const best3 = (r: RunView) => {
  let best = Infinity;
  for (let i = 3; i < r.crossings.length; i++) best = Math.min(best, r.crossings[i] - r.crossings[i - 3]);
  return best;
};
export const bestThree: HeatFormat = {
  id: 'best-three', label: 'Best 3', tag: 'best 3', modes: ['time'],
  rank: (runs) => [...runs].sort((a, b) => best3(a) - best3(b)),
  gap: (run, leader) => (best3(run) === Infinity ? { kind: 'none' } : { kind: 'time', ms: best3(run) - best3(leader) }),
  display: (cfg) => ({ title: 'Best 3 laps', gridTitle: 'On the grid', goal: `${cfg.durationMs / 60000} MIN`,
    goalNote: 'best 3 in a row wins', clock: 'countdown', showLaps: true, highlightRaceBest: true }),
};
```

A format that lets each heat choose its order also lists `orders` (the default first), and gets the chosen one
as `rankBy` in `rank`, `gap` and `display(cfg)` (see `src/formats/order.ts`).

Add it to `FORMATS`. `test/formats.test.ts` checks every format automatically. The Operator offers it, and
the Big screen and result image show it without any change.

## Add an extension

For anything else: a championship, admin roles, a points table… Everything it registers is prefixed with
its id.

```ts
// src/extensions/points/index.ts (example)
import type { Extension } from '../index.ts';
export const points: Extension = {
  id: 'points',
  async setup(ctx) {
    const table = ((await ctx.data.read()) as Record<string, number>) ?? {};
    ctx.on('heat.finished', async (ev: any) => {
      for (const s of ev.snapshot.standings) table[s.driver] = (table[s.driver] ?? 0) + Math.max(0, 10 - s.pos);
      await ctx.data.write(table);
      ctx.broadcast('table', { table });                 // operators get { type: 'points.table', table }
    });
    ctx.command('reset', async () => { for (const k in table) delete table[k]; await ctx.data.write(table); });
    ctx.route('GET', 'table', (_req, res) => res.end(JSON.stringify(table)));   // /api/ext/points/table
    ctx.serve(new URL('./public', import.meta.url).pathname);                  // /ext/points/…
  },
};
```

Add it to `EXTENSIONS` and turn it on with `"extensions": ["points"]` (or `[{ "id": "points", ...options }]`,
read as `ctx.options`). If it fails to start, it's logged and skipped; the app keeps running.

- **Access:** commands, routes, broadcasts and greetings are for operators. Pass `'public'` as the last
  argument for what the big screen or a kiosk may use or see, e.g. `ctx.command('join', fn, 'public')`.
  Never send personal data (phones, emails) to `'public'`.
- **In the Operator:** `ctx.operator({ label, hint, page: 'standings', widgets: { podium: 'Podium' } })` adds a
  menu item whose page is the panel `/ext/points/standings.js`, and a widget layouts can place as
  `"points.podium"`.
- **A public page:** `ctx.page('join.html', 'public')` serves `/ext/points/join.html` at `/points`.

`src/extensions/kiosk/` is a complete example: a public sign-up screen, a menu page and a dashboard widget.

## Add an Operator panel, module or layout

The Operator is a side menu of **modules** (`src/server/operator.ts`). Each module has a **page** (its whole
set-up, opened from the menu) and/or **widgets** (small live pieces for the dashboard). The first menu item,
Race, is the dashboard. Settings live on pages, never on the dashboard.

Pages and widgets are both **panels**: a module exporting `{ id, mount(el, ctx) }` (see
`public/operator/panels/`). It builds its own HTML inside `el` and talks to the server only through `ctx`:
`ctx.on('state' | 'hello' | 'tracks' | 'page' | …, fn)`, `ctx.send({ type: … })`, `ctx.state`, `ctx.results`,
`ctx.now()`, `ctx.app` (`GET /api/operator`), `ctx.openPage(id)`. Panels talk to each other with
`ctx.emit(type, data)` (e.g. the Heat planner sends `next-heat.fill` with `{ drivers }`).

A core module is one line in `CORE_HEAD`/`CORE_TAIL` in `src/server/operator.ts`; an extension uses
`ctx.operator(…)` (above).

A layout is a JSON file in `public/operator/layouts/`: rows of columns, each column a stack of widgets. A
widget of an extension that isn't on is left out, so layouts can list them.

```json
{ "label": "Two screens", "rows": [{ "columns": "1fr 1fr", "panels": [["race-control"], ["next-heat", "log"]] }] }
```

The Operator picks it with the Layout picker on the dashboard (kept on that device), or open it with `/operator?layout=<file name>`, or make
it the default with `"layout"` in the config. An extension's panel at `/ext/<id>/<panel>.js` is listed as
`"<id>.<panel>"`.

How widgets and pages must look (head, states, colours, one primary button) is in
[docs/widgets.md](docs/widgets.md), with the styles in `public/operator/widgets.css`.

## Add storage or a sink

- **Storage** (`src/storage/index.ts`): implement `Storage`, add it to `STORAGES`, pick it with
  `"storage": "<id>"` or `{ "id": "<id>", ...options }`. Keep a local copy and sync in the background.
- **Sink** (`src/sinks/index.ts`): implement `SinkPlugin`. `handle()` gets every event and must return at once.
  Turn it on with `"sinks": ["<id>"]` or `[{ "id": "<id>", ...options }]`. `src/sinks/remote.ts` is a complete
  example: a queue kept on disk, batches, retries with a growing wait.
