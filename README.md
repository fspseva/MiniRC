# MiniRC

**Free lap timing and a big-screen race display for small RC clubs and indoor tracks.**

MiniRC runs on one computer, offline. Plug in a lap counter, open the **Operator** on that computer (or on a
tablet), and put the **Big screen** on a TV or projector: live standings, overtakes, the chequered flag, a
podium and a result image for every driver.

![The big screen during a race](docs/images/big-screen-live.png)

## Contents
- [What it does](#what-it-does)
- [Get started](#get-started)
- [Timing hardware](#timing-hardware)
- [Using it](#using-it)
- [Configuration](#configuration)
- [Your data and privacy](#your-data-and-privacy)
- [Race rules](#race-rules)
- [Building on it](#building-on-it)
- [Development](#development)
- [License](#license)

## What it does

- **Race** (most laps in N minutes, or first to N laps) and **Qualify** (best lap). Each heat can be ordered
  by number of laps or by fastest lap, with your club's default in the config file.
- **Up to 10 cars**, each with its own transponder, name and colours. Two-colour liveries are supported.
- **Reliable counting:** a minimum-lap filter against double reads, recovery of laps lost when two cars
  cross together, and manual ±1 lap fixes.
- **The big screen:** grid, 3-2-1 countdown, live standings with overtakes, last-lap flag, podium with
  confetti. Your club name, logo and colour are on every screen.
- **A result image per driver** (1080×1920, ready for Stories), to download or copy.
- **An Operator you arrange yourself:** a side menu of modules, and a dashboard canvas where you place and
  size the widgets you need.
- **Driver import:** load a CSV of enrolled drivers (LiveTime column names); MiniRC proposes the heats.
- **Kiosk:** people sign up for a race themselves on an iPad, and the Heat planner turns the queue into heats.
- **Track builder:** draw your track from modular tiles, see it in 2D, isometric or 3D, and print an
  assembly sheet with every piece lettered.
- **A simulator** to try everything without hardware.

| | |
|---|---|
| ![Operator dashboard](docs/images/operator.png) | ![Podium on the big screen](docs/images/big-screen-podium.png) |

## Get started

### Desktop app
Installers for Windows and macOS will be published on the **Releases** page. Until then, run it from
source (below).

The installers are not code-signed yet, so the first time you open the app:
- **Windows:** "Windows protected your PC" → **More info** → **Run anyway**.
- **macOS:** right-click the app → **Open** → **Open**.

When it opens, pick **Simulator** to try it, or **EasyLAP USB** with the timing system plugged in. With two
monitors, the big screen opens fullscreen on the second one.

### From source
You need [Node.js](https://nodejs.org) 24 or newer.

```bash
git clone https://github.com/fspseva/MiniRC.git
cd MiniRC
npm install
npm run app          # the desktop app
# or just the server, then open the pages in a browser:
npm start            # simulator
npm run easylap      # EasyLAP USB
npm run kyosho       # Kyosho reader (finds the FTDI port; or PORT=/dev/cu.usbserial-XXXX)
```

| Page | Address |
|---|---|
| Operator | http://localhost:1228/operator |
| Big screen | http://localhost:1228/screen (double-click or **F** for fullscreen) |
| Kiosk | http://localhost:1228/kiosk (when the kiosk is on) |
| Track builder | opened from the Operator: menu → Tracks → ✎ |

Tablets and phones on the same network use the computer's address instead of `localhost`. The Kiosk page
in the Operator shows it.

## Timing hardware

| Hardware | Connection | Status |
|---|---|---|
| EasyLAP USB (EZL01/EZL02, Robitronic protocol) | USB HID (Silicon Labs CP2110) | Supported |
| Kyosho IC Tag Lap Counter II (No. 32013) | USB serial (FTDI) | Command line only; protocol not yet confirmed on this model |
| Simulator | none | Built in |

Adding another lap counter is one file: see [CONTRIBUTING.md](CONTRIBUTING.md#add-timing-hardware).

## Using it

### The Operator
☰ (top left) opens the menu. Each item is a **module** with a page for its settings:

| Menu item | What's there |
|---|---|
| **Race** | the dashboard |
| **Cars & transponders** | add cars, names, one or two colours, register each transponder |
| **Drivers** | import enrolled drivers from a CSV, the roster for this event |
| **Tracks** | your tracks, which one is active, minimum lap, ✎ track builder, **Assembly ↗** sheet |
| **Results** | today's heats: the results of each as an image, PDF or JSON, and each driver's result image |
| **Race grid** | the Finals, worked out from today's qualifying heats |
| **Kiosk** | the sign-up queue and the kiosk's settings (when the kiosk is on) |
| **Brand** | club name, second line, accent colour, logo |
| **Timing** | the timing device, connection, diagnostics and the log |

The header shows the connection, the race phase, the timing source and the active track.

### The dashboard
The dashboard is a canvas of **widgets**:
- Next heat, Race control, Heat planner, Cars, Track, Big screen (live thumbnails of each choice), Results
  and Log.
- Press **✎ edit** in the header to change it. The header turns into the edit toolbar:
  - **Add** a widget;
  - drag a widget to move it;
  - drag its corner to resize it;
  - ✕ takes it off.
- **Layout** loads a saved arrangement, and **Save layout** keeps the current one under a name. Saved
  layouts are stored on the race computer, so every tablet can load them. **Desktop** is the built-in
  default.
- Each device remembers its own dashboard.

### Running a heat
1. **Cars & transponders:** add your cars, then press **Register transponder** and drive each car over the
   loop. A car with a red **!** has no transponder and won't count laps.
2. **Tracks:** add your track and set its minimum lap, just under the fastest possible lap. There is always
   one active track.
3. **Next heat:** name, Race or Qualify, time or laps, **Order by** (number of laps or fastest lap), and a driver for each car (or **Put in Next heat**
   from the Heat planner). The swap button beside a car exchanges drivers with any other car, say to bring in a spare
   when one breaks. **Send to grid →** shows the grid on the big screen.
4. **Start** runs the 3-2-1 countdown. **Chequered flag** ends a heat early; **Abort** cancels it.
   ± fixes a lap; inferred laps can be undone.
5. At the end the big screen shows the podium. Under **Today's results**, **Image** downloads each driver's
   result image (headlined by laps or fastest lap, following the heat's order) and the copy button puts it on the clipboard.

6. Each heat also has its results as a whole: **Image**, **PDF** and **JSON** next to the heat's name. The
   PDF and JSON files are also saved to the data folder, in `results/`, when the heat finishes (the PDF's
   built-in font keeps Western European accents only; the image and JSON keep every name as typed).

### Race grid: from qualifying to the Finals
Press **Calculate race grid and heats** on Results (or open **Race grid** in the menu).
1. Today's **Qualify** heats are listed. Untick a heat, a single run or a driver that shouldn't count.
2. Drivers are ranked by their best run: fastest lap, or number of laps. They're told apart by name, so type
   each name the same way every time.
3. The fastest go in the **A Final**, the next in the **B Final**, and so on. Choose how many per Final; only
   cars ticked into the race and with a transponder
   are used, and each driver keeps the car of their best run when it's free. Each class has its own Finals on its
   own cars, and a Final counts as a turn for drivers on the event roster.
4. **Send to grid →** puts a Final on the grid, fastest first. Start it from Race control.

The **Big screen** widget switches what the big screen shows: **Automatic** follows the race, or force the
**Club logo** or the **Standings**.

![Cars with one- and two-colour liveries](docs/images/cars.png)

### Car classes
Each car can have a **Class** (Mini-Z, Stock…), typed on the **Cars & transponders** page; it's optional. Cars
are then listed by class, and by default only one class races: **Next heat** ticks the cars of the class you pick
under **Class racing**. To mix, tick any other car (or type a driver into it): nothing stops you.

The big screen shows each driver's class. For an imported driver it's the `ClassName` of their heat, otherwise
the class of their car. **Event heats** gives a heat the cars whose class has the same name as the drivers'
class; if no car has it, the cars without a class, or else the biggest class of cars.

### Drivers: import who enrolled
For events where people enrol somewhere else and you get a driver list.

1. **Drivers → Import CSV…** The file uses LiveTime ScoringEngine column names. `RegistrationNumber` and
   `FirstName` (or `NickName`) are needed; `LastName`, `ClassName`, `PrimaryColor`, `SecondaryColor` and
   `Country` are used when present.
2. The **Event heats** widget on the dashboard proposes the upcoming heats: one class per heat, fewest races
   first, one driver per car of that class that has a transponder (see **Car classes** below). **Put in Next heat**, change anything you like, then
   **Send to grid**.
   To change who races when, **↑** / **↓** on a driver moves them to the previous or next heat of their class
   (a full heat swaps one driver back). Heats you changed stay as arranged; **Auto order** undoes the moves.
3. **During the event**, import again whenever more people enrol. New drivers join the current round,
   existing ones are updated, nobody is removed and race counts are kept.
4. **Sit out** or **✕** a driver who isn't coming. **New event** empties the roster.

- On screens a driver shows as `First L. (Nickname)`.
- The preferred colour only decides which car the plan hands out, when a free car is close to it. The car's
  colour is what the screens show.
- A race counts once it has gone green and finished. An aborted heat doesn't count.
- A dashboard you arranged before doesn't gain the widget by itself: **✎ edit → Event heats**.

### Kiosk: people sign up themselves
Turn it on with `"extensions": ["kiosk"]` (see [Configuration](#configuration)).
- **Signing up:** on an iPad at the desk, open `http://<computer's address>:1228/kiosk`. People type their
  name and WhatsApp number (email optional) and tick the consent box. They see their place in line.
- **The Heat planner** widget shows who's next, one person per car that can count laps. **Put in Next
  heat** fills in the drivers. When the heat finishes, those people are marked as raced.
- **The Kiosk page:** setup on the left (title, ask for email, consent text, how many days contacts are
  kept); every sign-up on the right, filtered by Waiting, Called, Raced or All, with search.

Without an operator PIN, anyone at the iPad could also open the Operator by typing its address. If that
matters for you, see [Operator PIN](#operator-pin-optional).

<img src="docs/images/kiosk.png" alt="The kiosk sign-up screen" width="300">

### Operator PIN (optional)
By default there is no PIN: every device on your network that opens the Operator can run races. That's
the simplest setup and fine when you trust the network. If you want to restrict it, add
`"operatorPin": "246813"` (your own 4–12 digits) to the [config](#configuration). Then:
- the race computer itself never asks for it;
- other devices type it once at `/login`;
- the big screen and the kiosk keep working, but can't run anything.
- after 5 wrong PINs a device has to wait a minute, then 2, 4… up to an hour; 30 wrong PINs from all
  devices within 10 minutes pause PIN logins for 5 minutes, except for devices that have logged in before.
  A login lasts 30 days. Use 6 digits or more.

### Track builder and assembly sheet
In **Tracks**, ✎ opens the builder: draw your track on a grid of modular tiles (endoTRAX, Kyosho 50 and
others), place the finish line, and view it in 2D, isometric (click **ISO** again to turn it) or 3D.
**Assembly ↗** opens a printable sheet (or PDF) with:
- the parts list, each kind of piece lettered A, B, C…;
- a map of the whole track with that letter on every piece, so it's easy to build.

![Assembly sheet](docs/images/assembly.png)

## Configuration

Everything works without a config file. To change things, create `minirc.config.json`:
- **Desktop app:**
  - macOS: `~/Library/Application Support/MiniRC/minirc.config.json`
  - Windows: `%APPDATA%\MiniRC\minirc.config.json`
- **From source:** the project folder (copy `minirc.config.example.json`).

Restart the app after changing it.

```json
{
  "source": "sim",
  "httpPort": 1228,
  "formats": ["race", "qualify"],
  "rankBy": { "qualify": "laps" },
  "layout": "desktop",
  "storage": "local",
  "sinks": [],
  "extensions": ["kiosk"],
  "operatorPin": "246813"
}
```

| Key | Default | What it does |
|---|---|---|
| `source` | `"sim"` | Timing hardware: `sim`, `easylap` or `serial` (Kyosho). The desktop app's launcher sets it for you |
| `httpPort` | `1228` | Port of the Operator, big screen and kiosk |
| `formats` | all | Race formats offered in Next heat |
| `rankBy` | race: `laps`, qualify: `bestLap` | Your club's default **Order by** for each format: `laps` (number of laps) or `bestLap` (fastest lap). Each heat can still change it |
| `layout` | `"desktop"` | Dashboard a device starts with when it has none of its own |
| `storage` | `"local"` | Where data is kept (see [Building on it](#building-on-it)) |
| `sinks` | `[]` | Send live race events elsewhere: `"log"` writes them to `captures/`; `remote` sends them to your server (below) |
| `extensions` | `[]` | Add-ons to turn on, e.g. `"kiosk"` |
| `operatorPin` | none | 4–12 digits; see [Operator PIN](#operator-pin-optional) |

Extensions take options as an object: `"extensions": [{ "id": "kiosk", "keepDays": 14 }]`. The kiosk's
options (`title`, `askEmail`, `consentText`, `keepDays`) are defaults; the Kiosk page in the Operator can
change them.

Environment variables override the file: `SOURCE`, `HTTP_PORT`, `PORT` (Kyosho serial port).

### Sending races to your own server
To get every race on your own server (a website with live timing, a league table, your club's database),
add the `remote` sink:

```json
"sinks": [{ "id": "remote", "url": "https://your-server.example/minirc/events", "key": "a-long-secret" }]
```

- **What arrives:** MiniRC posts the race events to that address as JSON, with the key as
  `authorization: Bearer …`: the green light (`heat.started`), every `lap`, and the final standings
  (`heat.finished`).
- **Offline:** the race never waits for the internet. Events wait in a queue (kept on disk) and go out when
  the server is back.
- **Limit what's sent:** `"only": ["heat.finished"]` sends just the results.

The message format is in [docs/protocol.md](docs/protocol.md#remote-sink-your-own-server).

## Your data and privacy

Everything stays on the race computer. Nothing is sent anywhere unless you add a sink (such as `remote`)
or a storage that does.
- **Your data** (cars, tracks, settings, logo, saved layouts, results) is in the `data/` folder: the app's
  folder above for the desktop app, the project folder from source. Results are in `minirc.db` and as
  `results/*.json`.
- **Imported drivers** (`data/drivers.json`): registration number, names, nickname, class, colour preference
  and country. Email, phone, address, birthday and every other column are thrown away when the file is read,
  and MiniRC never contacts anyone. Names appear on screens and in results; registration numbers are kept
  with results (and sent to your own sink, if you add one) but never reach public screens.
- **Kiosk sign-ups** are the only contact details kept:
  - only operator screens see them (never the kiosk, the big screen, results, logs or result images);
  - each one keeps the consent text the person agreed to;
  - they are deleted automatically after the number of days you set;
  - **✕** deletes a person at once, if someone asks.
- **Raw bytes from the timing hardware** go to `captures/`, to help when reporting a hardware problem.
  **Export diagnostics** (Timing page) saves the recent log, the cars and the system info.
- **Who can connect:** only the app's own pages. Other websites open in the same browser are refused, and
  the server only answers to local addresses (IP, `localhost`, `.local`…). See
  [docs/protocol.md](docs/protocol.md#who-may-connect).

## Race rules

- The first crossing only opens lap 1 (cars start behind the line).
- Reads faster than the track's minimum lap are ignored (double-read filter).
- **Time:** at zero, each car completes the lap it's on; 20 s grace period.
- **Laps:** the first car to complete N laps ends the race; the others finish their lap.
- **Order:** by number of laps (ties go to whoever got there first) or by fastest lap (cars without one
  go last, in grid order). It is set per heat. By default Race uses laps and Qualify uses the fastest lap.
- Laps missed because two cars crossed together are inferred from the car's pace (±20%), marked in the
  Operator with **undo**, and never count as a best lap. Neither do manual ±1 laps.

## Building on it

MiniRC is built from modules, each one a folder with a registry. You can add one without touching the
rest:

| Module type | Folder | Examples |
|---|---|---|
| Timing hardware | `src/sources/` | simulator, EasyLAP USB, Kyosho |
| Race format | `src/formats/` | race, qualify (time attack, best 3 laps…) |
| Extension | `src/extensions/` | the kiosk (championships, points…) |
| Storage | `src/storage/` | local (your own server or database) |
| Sink | `src/sinks/` | log, remote (your own server) |
| Operator module / widget | `public/operator/`, or an extension | Cars, Tracks, Heat planner… |

Where to read next:
- [CONTRIBUTING.md](CONTRIBUTING.md): how to add each kind of module, with working examples.
- [docs/protocol.md](docs/protocol.md): every message between the server and the screens.
- [docs/widgets.md](docs/widgets.md): the widget design system (how pages and widgets look and behave).

## Development

```bash
npm test             # all tests (engine, formats, access, kiosk, grid…)
npm run dist:win     # Windows x64 installer
npm run dist:mac     # macOS installer (Apple silicon + Intel)
npm run track-lab    # Track Lab: tune the 3D track look at http://localhost:1229, with the app open
npm run capture      # log raw bytes from a serial lap counter
```

```
src/engine.ts          race engine (state machine)
src/server.ts          wires the modules together; the pieces are in src/server/
src/sources/  src/formats/  src/extensions/  src/storage/  src/sinks/    modules (see above)
public/operator.*      Operator shell; panels, layouts and the widget canvas in public/operator/
public/screen.*        big screen (a 1920×1080 stage, scaled to fit)
public/builder.*       track builder; public/assembly.* the assembly sheet
public/card.js         result image
electron/              desktop app
tools/                 serial capture, Track Lab
docs/                  protocol, widget design system, design specs
src/drivers/           driver CSV import and the event roster
```

## License

MIT, see [LICENSE](LICENSE).

MiniRC is an independent project. It is not affiliated with Kyosho, Robitronic, endoTRAX or any other
manufacturer.
