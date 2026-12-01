# miniRC

Free lap timing and a big-screen race display for small RC clubs and indoor tracks.
It runs offline on one computer: an **Operator** screen to run heats and a **Big screen** (TV or projector)
with live standings, overtakes, the chequered flag and a podium.

- Race (most laps in N minutes, or first to N laps) and Qualify (best lap)
- Up to 10 cars, each with its own transponder, colour and name, all managed in the Operator
- Lap filters, automatic recovery of laps lost to simultaneous crossings, manual ±1 lap fixes
- Your club name, logo and accent colour on every screen
- A result image per driver (1080×1920, ready for Stories), to copy or download
- Simulator mode to try everything without hardware

## Download

Installers for Windows and macOS are on the download page. They are not code-signed yet:
- **Windows:** "Windows protected your PC" → **More info** → **Run anyway**.
- **macOS:** right-click the app → **Open** → **Open** (first launch only).

Pick **Simulator** in the first panel to try it, or **EasyLAP USB** with the timing system plugged in.
With two monitors, the Big screen opens fullscreen on the second one.

## Supported timing hardware

| Hardware | How it connects | Status |
|---|---|---|
| EasyLAP USB (EZL01/EZL02, Robitronic protocol) | USB HID (Silicon Labs CP2110) | Supported in the app |
| Kyosho IC Tag Lap Counter II (No. 32013) | USB serial (FTDI) | Command line only, protocol not yet confirmed on this model |

## Run from source

Needs Node.js 24 or newer.

```bash
npm install
npm start                 # simulator (default)
npm run easylap           # EasyLAP USB
npm run kyosho            # Kyosho reader (finds the FTDI port; or PORT=/dev/cu.usbserial-XXXX)
npm run app               # the desktop app (Electron)
npm run track-lab         # Track Lab (separate tool): tune the 3D track look at http://localhost:1229, with the app open
npm test
```

- Big screen: http://localhost:1228/screen (double-click or **F** for fullscreen)
- Operator: http://localhost:1228/operator (also from a tablet on the same network, using the computer's IP)

Optional settings go in `minirc.config.json` (copy `minirc.config.example.json`). Environment variables
override it. The messages between the server and the screens are documented in [docs/protocol.md](docs/protocol.md).

Build installers: `npm run dist:win` (Windows x64) and `npm run dist:mac` (macOS Apple silicon + Intel).

## Using it

1. **Cars & transponders** (Operator, bottom left): add your cars, pick a colour and a name, then press
   **Register transponder** and drive the car over the loop.
2. **Club settings** (top right): club name, second line, accent colour and logo.
3. **Next heat**: name, type, time or laps, then type the drivers next to each car. **Send to grid →**
   shows the grid on the Big screen; **Start** runs the 3-2-1 countdown.
4. When the heat ends, the podium shows on the Big screen and each driver gets a result image
   (**Image** downloads it, the copy button puts it on the clipboard).

## Race rules

- The first crossing only opens lap 1 (cars start behind the line).
- Minimum lap of 3 s (double-read filter).
- Time mode: at zero, each car completes the lap it is on; 20 s grace period.
- Laps mode: the first car to complete N laps ends the race; the others finish their lap.
- Qualify: ranked by best lap.
- Manual ±1 lap per car.
- Missed laps (two cars crossing together) are inferred from the car's pace (±20%) and marked in the
  Operator with "undo". Inferred or manual laps never count as a best lap.

## Project layout

The app is built from modules, each with its own folder and registry. Turn them on in `minirc.config.json`.
To add timing hardware, a race format, an Operator layout or anything else, see [CONTRIBUTING.md](CONTRIBUTING.md).

```
src/engine.ts          race engine (state machine, tested)
src/server.ts          wires everything together; the pieces are in src/server/
src/config.ts          minirc.config.json loader
src/sources/           timing hardware: simulator, EasyLAP USB, Kyosho reader
src/formats/           race formats: race, qualify
src/extensions/        add-ons (championships, roles, …)
src/storage/           where data is kept (local: data/ folder + SQLite)
src/sinks/             live events sent elsewhere (off by default)
public/screen.*        big screen, 1920×1080 scaled
public/operator.*      Operator shell; panels and layouts in public/operator/
public/card.js         result image
electron/              desktop app: main.cjs, launch panel, default cars
tools/                 raw serial capture, Track Lab
docs/protocol.md       messages between the server and the screens
data/                  your cars, tracks, settings, logo, minirc.db, results/*.json (not in git)
```

Logs of raw bytes from the timing hardware go to `captures/`. In the desktop app, **Export diagnostics**
zips logs, cars and recent results to share when reporting a hardware problem.

## License

MIT — see [LICENSE](LICENSE). miniRC is an independent project and is not affiliated with Kyosho,
Robitronic or any other manufacturer.
