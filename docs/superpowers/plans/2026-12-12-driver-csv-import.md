# Driver CSV import and rolling heat plan

**Goal:** The operator imports a CSV of enrolled drivers (LiveTime ScoringEngine column names) at the start of
an event and again during it. MiniRC keeps an event roster and proposes the upcoming heats; the operator sends
one to Next heat and can change it. Later, a "Retrieve drivers from server" button feeds the same CSV to the
same import function (not built now).

## Decisions (from the product owner)

| Topic | Decision |
|---|---|
| Heats | Rolling plan: roster → proposed upcoming heats, fewest races first, one class per heat, late imports slot in |
| Unique id | `RegistrationNumber` (the id in the origin system) |
| Payment | `IsPaid` is ignored |
| Privacy | Keep racing fields only: registration number, names, nickname, class, colour preference, country. Every other column is dropped while parsing and never stored, logged or sent |
| Screen name | `First L. (Nickname)`; without a nickname, `First L.` |
| Colour | The preference is only a hint for which car to hand out. The car's colour is what the screens show |
| Contact | MiniRC never contacts drivers. No email/phone is kept |

## Design

### Server
- `src/drivers/csv.ts`: RFC 4180 parser (BOM, quotes, `""`, CRLF, newlines inside quotes). No dependency.
  Limits: 5,000 rows, 200 columns, 500 characters kept per cell.
- `src/drivers/roster.ts` (pure): maps rows to `Driver`, looking columns up by header name (case-insensitive)
  and reading only the kept ones. Cleans text (control and bidirectional-override characters removed, lengths
  capped), converts `#AARRGGBB` to `#RRGGBB`, builds unique screen labels, merges by registration number.
  - Required: a `RegistrationNumber` column; per row a registration number and a first name or nickname.
    A bad row is skipped and reported by line number (never its contents). A file without the column is
    refused whole.
  - Re-import updates profile fields, keeps race counts and sit-out flags, never removes anyone.
    A number repeated in the file: the last row wins, reported.
  - `turns`: what the plan sorts by. A driver imported mid-event starts at the lowest `turns` among active
    drivers, so they join the current round instead of catching up with back-to-back races.
  - Up to 500 drivers on the roster.
- `src/server/drivers.ts` (core module, not an extension: import is how drivers get into an event)
  - Storage document `drivers` → `data/drivers.json`. Unreadable file → quarantined, start empty.
  - `POST /api/drivers/import` `{ csv }` (operator only, JSON only, 2 MB) → `{ ok, added, updated, unchanged,
    total, problems }`. It calls one `importCsv(text)` function, which the future server fetch will call too.
  - Commands (operator): `drivers.setActive { reg, active }`, `drivers.remove { reg }`, `drivers.clear`
    (new event).
  - Broadcast and greeting `drivers` `{ drivers }` (operator only; never `public`).
  - On `heat.finished`: `races + 1`, `turns + 1`, `lastRacedAt` for each entry, matched by `driverId`, else
    by exact screen label.
  - The log gets counts only, no names.
- `Entry.driverId?` (the registration number) travels with a heat, so results can be matched back to the
  origin system. It is stored in `heat_results.driver_id` (new nullable column). It is therefore visible in
  `state`/results and sent to sinks the operator configured, like the driver's name already is.
- `src/server/http.ts` `readJson`: decode the body once, from bytes (today a multi-byte letter split across
  two network chunks is corrupted, which a large CSV would hit).

### Screens
- `public/operator/heat-plan.js` (pure, tested in node): `planHeats({ drivers, cars, current })`.
  - Seats = cars with a transponder (all cars if none has one).
  - Drivers sitting out are left out. Drivers in the heat now on the grid or racing count as already having
    that turn.
  - One class per heat. A class's waiting drivers are split into evenly sized heats (10 on 4 cars → 4, 3, 3).
    The plan covers one round: everyone once. Order: `turns`, then longest since last race, then import order.
  - Cars: first hand each driver the free car closest to their preferred colour, when one is really close
    (highest-priority driver wins a tie); the rest get the remaining cars in order.
- Menu **Drivers** (page, `panels/drivers.js`): choose a CSV, see what was imported and what was skipped,
  search the roster, sit out / return, remove, New event (two clicks).
- Widget **Event heats** (`panels/event-heats.js`): the upcoming heats with driver, car and colour swatch;
  **Put in Next heat** on each; a link to the Drivers page to import.
- `next-heat` panel: `next-heat.fill` also accepts `{ entries: [{ carId, driver, driverId }] }`; a row keeps
  its `driverId` until the name is edited.
- `displayName` (`public/client.js`) and the result image keep the `(Nickname)` part intact.

## Changes after the security and architecture review (these override the text above)

1. `driverId` never reaches a public message: `state` is built by one `publicSnapshot()` that strips it, and
   `/api/results` does not select `driver_id`. Operators get the current heat's ids in the operator-only
   `drivers` message.
2. `configure` rebuilds entries as `{ carId, driver, driverId?, className? }` with capped strings and refuses
   the same driver twice in one heat.
3. `driver_id` is taken from `config.entries` by `carId`, not from standings.
4. Next heat rows are written through one function, so a name can't keep another driver's id. The id is set
   only by the plan, or when the operator types a roster label exactly.
5. A driver can be enrolled in several classes (one CSV row per class). Turns, races and last-raced time are
   per driver and class. Imports add classes, never drop them.
6. A late arrival's starting turns are the lowest of *that class*, worked out before the import adds rows.
   The same floor applies when a sitting-out driver returns.
7. A heat counts only if it went green, and once per green light (±1 lap after the finish can finish it twice).
   An aborted and re-run heat counts again: they raced again.
8. Counting matches by `driverId` only, never by name. Labels stay stable once given; a namesake gets the full
   last name, then a number. Never the registration number.
9. Tests and the browser check use made-up data. `*.csv` is git-ignored except test fixtures.

Also: the big screen connects as `public`; roster writes are serialised; `drivers.json` records are validated
on load and parse errors are not logged verbatim; the widget redraws only when something it shows changed and
marks the heat already in Next heat; column mapping (`livetime.ts`) is separate from the roster merge;
registration numbers over 64 characters are refused, and rows beyond 500 drivers are skipped and reported;
Windows-1252 files are decoded and a semicolon-separated file is named as such.

Order within the plan: a class is chosen by its most overdue driver (lowest turns, never raced first, then
longest wait, then import order), giving one evenly sized heat of that class at a time. A class of one gets a
solo heat.

Accepted as is: sinks, result files and diagnostics carry `driverId` next to the driver's name. Sinks are how
results get back to the origin system, and the name is the more personal of the two.

## Security notes
- CSV is untrusted input: parsed as data only; every value escaped with `esc()` when drawn; colours accepted
  only as hex; lookups by `Map` so header or id values such as `__proto__` are inert.
- No new public routes, commands or broadcasts. No outbound network calls. No new dependencies.
- The sample CSV holds real people and is never committed; tests use made-up rows.
- Formula injection does not apply: MiniRC does not export CSV. Revisit if export is added.

## Not in scope
Fetching from the remote server, writing results back to it, a fixed event schedule, qualifying seeding,
editing driver profiles in MiniRC, transponder numbers from the CSV (here a transponder belongs to a car).

## Tasks
1. CSV parser and roster mapping + tests.
2. Server module, `readJson` fix, `driverId` through entries/results + tests.
3. Heat plan + tests.
4. Drivers page, Event heats widget, Next heat changes, names on screens.
5. Docs (`README.md`, `docs/protocol.md`), end-to-end check in the browser with the sample file.
