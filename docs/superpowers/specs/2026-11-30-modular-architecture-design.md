# Modular architecture — design

Date: 2026-11-30 · Size: project · Status: implemented (phases 1–8)

## Why
Mini RC Lite is going open source. The code should be split into modules so that anyone can add what they
need (new Operator layouts, race modes, competitions, timing hardware, their own server) without editing
the rest, and collaborators can work on separate modules at the same time.

This spec defines **only the extension points**. It doesn't design any of the features that will be built
on them.

## Goals
- Clear seams for: timing sources, race formats, extensions (anything above a heat), storage, outbound
  events, and Operator panels/layouts.
- Each module is a folder that exports one object matching an interface, listed in a registry.
- Config chooses which modules are active.
- One documented protocol between the server and every screen.
- No behaviour change for current users.

## Non-goals
- Designing specific features (championship, time attack, admin roles, privacy rules, remote server).
  They are examples of what the seams must allow, nothing more.
- Separate npm packages, or loading plugins from outside the repo.

## Anti-goal
- A race that depends on the network. Remote storage or outbound events are never on a heat's critical path.

## Layout
```
src/
  core/          engine + types. Pure, no I/O.
  sources/       timing hardware        (simulator, easylap, kyosho, …)
  formats/       how a heat is ranked/ends (race, qualify, …)
  extensions/    anything above or beside heats (e.g. a championship, admin roles)
  storage/       where data is kept     (local = today's SQLite + JSON files)
  sinks/         where live events go   (none by default)
  server/        wiring: config, WebSocket hub, HTTP
  config.ts
public/
  shared/        protocol client, helpers, base.css
  operator/      panels/ + layouts/
  screen/  card/  builder/  layout/
docs/protocol.md
```
Each plugin folder has an `index.ts` registry. Adding a plugin = one folder + one line in the registry.

## Extension points

**Source**: today's `PassingSource`, plus optional `open/close/stats`, so the server stops checking
`instanceof`.
```ts
{ id, label, create(opts): Promise<PassingSource> }
```

**Format**: what makes a heat type different. The engine keeps crossings, filters, missed-lap inference
and ±1; the format decides the rest.
```ts
{ id, label, fields, rank(runs, cfg), progress(heat, cfg), display(cfg, heat) }
```
`display()` returns plain data (title, clock type, columns), so screens render any format without
checking `kind === 'qualify'`.

**Extension**: anything that isn't a heat format. It can add commands, react to events, keep its own data
and ship its own panels/screen views.
```ts
{ id, commands?, on?: { heatFinished?, lap?, … }, state?(), panels?, screenViews? }
```

**Storage**: everything persisted goes through one interface (cars, settings, tracks, heats, plus a
key/value area for extensions). Default: `local`, today's behaviour.

**Sink**: receives live events (`heat.started`, `lap`, `heat.finished`, …) to forward them anywhere.
None by default.

**Operator panel**: a self-contained piece of the Operator UI. It only talks to the server through the
shared client.
```js
{ id, title, mount(el, ctx) }
```
**Layout**: a JSON file listing panels in columns. Picked with `?layout=` or config.

## Config
`minirc.config.json` lists the active modules and their options. No file = today's behaviour.
Environment variables keep working.
```json
{ "source": "easylap", "formats": ["race", "qualify"], "extensions": [], "storage": "local", "sinks": [], "layout": "desktop" }
```

## Protocol
`docs/protocol.md` documents the WebSocket messages, the HTTP routes and sink events, with a version
number in `hello`.

## Phases
Each phase keeps the app working and the tests green.
1. Protocol doc + config loader
2. Source registry
3. Split `server.ts` (hub, cars, settings, tracks, http)
4. Storage + sink interfaces (local storage = current code)
5. Format interface; race and qualify become formats (golden tests first: same inputs → same standings)
6. Operator panels + layouts (`desktop` = today's screen)
7. Extension interface
8. Open-source readiness: CONTRIBUTING (how to add each module type), CI, repo clean-up (`site/.env.local`,
   `promo/kyosho/`, `.DS_Store`)
