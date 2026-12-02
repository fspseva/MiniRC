# Operator modules, access levels and the kiosk — design

Date: 2026-12-02 · Status: implemented · Builds on: 2026-11-30-modular-architecture-design.md

## Why
The Operator was one screen with settings in pop-ups. Extensions need a place for their own screens, the
dashboard should hold only what's used during a race, and people should be able to sign up for races
themselves on a public device.

## Operator = modules
- Every item in the side menu (☰, slides the whole screen) is a **module** (`src/server/operator.ts`).
- A module has a **page** (its whole set-up) and/or **widgets** (small live pieces for the dashboard).
  Settings live on pages, never on the dashboard.
- The first item, **Race**, is the dashboard: a layout of widgets (`public/operator/layouts/*.json`).
  The layout is picked on the dashboard itself (canvas bar) and kept on that device (`?layout=` and `"layout"` in the config still work).
- Pages and widgets are the same thing as before: panels `{ id, mount(el, ctx) }`. How they look: docs/widgets.md.
- Extensions add a module with `ctx.operator({ label, hint, page, widgets })`. A widget of an extension
  that isn't on is left out of a layout.

| Module | Page | Widgets |
|---|---|---|
| Race | — (the dashboard) | Next heat, Race control |
| Cars & transponders | cars | Car status |
| Tracks | tracks | Active track |
| Results | results | Today's results |
| Big screen | — | Big screen control |
| Kiosk (extension) | queue + settings | Heat planner |
| Brand | brand | — |
| Timing | device, connection, diagnostics, log | Log |

## Access levels
Two levels (`src/server/access.ts`): **operator** (everything) and **public** (sees the race; only public
commands). Commands, routes, broadcasts and greetings are operator-only unless marked public.
- No `"operatorPin"` → every screen is an operator (no change for existing users).
- With a PIN → operator on the race computer itself, or after typing the PIN at `/login` (cookie).
  Everything else is public.
- A page can ask for less (`/ws?as=public`): the kiosk always does.

This is also the base for Admin/Operator roles later; nothing more is designed for roles now.

## Kiosk (first real extension, `src/extensions/kiosk`)
- `/kiosk` (public): name, WhatsApp, email (optional), consent → joins the queue; shows their place in line.
  It never receives names or contacts.
- Menu page: the queue (call, back to queue, raced, forget) and settings: title, ask email, consent text,
  days to keep contacts.
- Dashboard widget **Heat planner**: the next people up (one per car with a transponder) → fills Next heat
  and marks them called. When a heat finishes, called people who raced in it are marked raced.
- Personal data: stored locally (`ext.kiosk`), operator-only, deleted after `keepDays`, kept out of results,
  logs and result images. Each sign-up keeps the consent text it agreed to.
- Online use is the same screen pointed at another server; that's the storage/server seam, not designed here.

## Not in scope
A drag-and-drop dashboard editor, a multi-heat planner, roles beyond the PIN, HTTPS for running online.
