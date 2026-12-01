// miniRC — desktop app (Electron) for non-technical users.
//
// Opens a panel; the user picks "Simulator" or "EasyLAP USB"; the app starts the usual server
// (src/server.ts, port 1228) in a separate process and opens the Operator and the Big screen (2nd monitor if present).
// Data and logs live in app.getPath('userData') (Windows: %APPDATA%\miniRC), never inside the package.

const { app, BrowserWindow, ipcMain, screen, shell, dialog, utilityProcess } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');

const PREFERRED_PORT = 1228;
let PORT = PREFERRED_PORT;          // may move to 1229, 1230… if another program holds 1228
let BASE = `http://localhost:${PORT}`;
const APP_DIR = app.getAppPath();

app.setName('miniRC');
if (!app.requestSingleInstanceLock()) { app.quit(); return; }

let dirs;              // folders in userData (set on ready)
let server = null;     // server utilityProcess
let serverSource = null;
let serverStatus = { state: 'stopped', source: null, error: null };
let logStream = null;
const recent = [];     // last server lines, for the panel
let launcher = null, operator = null, screenWin = null;

/**
 * Up to 0.1.x the app was called "Mini RC Lite", with its data in a folder of that name. The first time
 * miniRC opens, it copies that data over (cars, tracks, settings, logo, results, captures, config).
 * The old folder is never changed or removed.
 */
function bringOverOldData(root) {
  const old = path.join(path.dirname(root), 'Mini RC Lite');
  if (old === root || !fs.existsSync(path.join(old, 'data')) || fs.existsSync(path.join(root, 'data'))) return null;
  fs.mkdirSync(root, { recursive: true });
  for (const name of ['data', 'captures', 'minirc.config.json']) {
    const from = path.join(old, name);
    if (fs.existsSync(from)) fs.cpSync(from, path.join(root, name), { recursive: true });
  }
  return old;
}

function setupDirs() {
  const root = app.getPath('userData');
  let broughtFrom = null;
  try { broughtFrom = bringOverOldData(root); } catch (e) { broughtFrom = `failed: ${e.message}`; }
  dirs = {
    root,
    data: path.join(root, 'data'),
    captures: path.join(root, 'captures'),
    logs: path.join(root, 'logs'),
  };
  for (const d of [dirs.data, dirs.captures, dirs.logs, path.join(dirs.data, 'results')]) fs.mkdirSync(d, { recursive: true });
  // first run: default fleet (4 cars with simulator transponders)
  const cars = path.join(dirs.data, 'cars.json');
  if (!fs.existsSync(cars)) fs.copyFileSync(path.join(__dirname, 'seed', 'cars.json'), cars);
  const day = new Date().toISOString().slice(0, 10);
  logStream = fs.createWriteStream(path.join(dirs.logs, `app-${day}.log`), { flags: 'a' });
  appLog(`--- miniRC ${app.getVersion()} · Electron ${process.versions.electron} · Node ${process.versions.node} · ${os.platform()} ${os.release()} ${os.arch()}`);
  appLog(`data in ${root}`);
  if (broughtFrom) appLog(`data from Mini RC Lite: ${broughtFrom.startsWith('failed') ? broughtFrom : `copied from ${broughtFrom}`}`);
}

function appLog(line) {
  const l = `${new Date().toISOString()} ${line}`;
  logStream?.write(l + '\n');
  recent.push(line);
  if (recent.length > 300) recent.splice(0, recent.length - 300);
  launcher?.webContents.send('log', line);
}

function setStatus(patch) {
  serverStatus = { ...serverStatus, ...patch };
  launcher?.webContents.send('status', serverStatus);
}

// ---------- server ----------
/** Resolves true if nothing is listening on `port` (checked the same way the server binds: all interfaces). */
function portFree(port) {
  return new Promise((resolve) => {
    const t = net.createServer();
    t.once('error', () => resolve(false));
    t.once('listening', () => t.close(() => resolve(true)));
    t.listen(port);
  });
}

async function pickPort() {
  for (let p = PREFERRED_PORT; p < PREFERRED_PORT + 20; p++) if (await portFree(p)) return p;
  return PREFERRED_PORT;
}

function startServer(source) {
  return new Promise((resolve) => {
    stopServer().then(pickPort).then((port) => {
      PORT = port;
      BASE = `http://localhost:${PORT}`;
      if (PORT !== PREFERRED_PORT) appLog(`port ${PREFERRED_PORT} is busy (another program); using ${PORT}`);
      serverSource = source;
      setStatus({ state: 'starting', source, error: null });
      appLog(`starting the server · source: ${source}`);
      const child = utilityProcess.fork(path.join(APP_DIR, 'src', 'server.ts'), [], {
        cwd: APP_DIR,
        stdio: 'pipe',
        serviceName: 'miniRC server',
        env: {
          ...process.env,
          SOURCE: source,
          HTTP_PORT: String(PORT),
          MINIRC_APP: '1',
          MINIRC_DATA: dirs.data,
          MINIRC_CONFIG: path.join(dirs.root, 'minirc.config.json'),
          MINIRC_CAPTURES: dirs.captures,
          MINIRC_PUBLIC: path.join(APP_DIR, 'public'),
        },
      });
      server = child;
      const onLines = (buf) => String(buf).split(/\r?\n/).filter(Boolean).forEach((l) => appLog(l));
      child.stdout?.on('data', onLines);
      child.stderr?.on('data', onLines);
      child.on('exit', (code) => {
        if (server !== child) return;
        server = null;
        const tail = recent.slice(-6).join(' | ');
        const busy = /EADDRINUSE/.test(tail);
        setStatus({ state: 'stopped', error: busy
          ? `Port ${PORT} is already in use. Close any other copy of miniRC (or "npm start") and try again.`
          : `The server stopped (code ${code}). See the log below.` });
        appLog(`server exited with code ${code}`);
        resolve(false);
      });
      waitReady(child).then((ok) => {
        if (ok) { setStatus({ state: 'running', error: null }); resolve(true); }
        else if (server === child) { setStatus({ error: 'The server did not respond within 15 s. See the log below.' }); resolve(false); }
      });
    });
  });
}

async function waitReady(child) {
  for (let i = 0; i < 100; i++) {
    if (server !== child) return false;
    try { const r = await fetch(`${BASE}/api/diag`); if (r.ok) return true; } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

function stopServer() {
  const child = server;
  if (!child) return Promise.resolve();
  server = null;
  return new Promise((resolve) => {
    const done = () => { clearTimeout(t); resolve(); };
    const t = setTimeout(() => { try { child.kill(); } catch {} resolve(); }, 3000);
    child.once('exit', done);
    child.kill();
  });
}

// ---------- windows ----------
function wireLinks(win) {
  // outside links open in the system browser; server pages open in an app window
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(BASE)) {
      if (url.includes('/screen')) { openScreen(); return { action: 'deny' }; }
      return { action: 'allow', overrideBrowserWindowOptions: { width: 1100, height: 800, autoHideMenuBar: true } };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(BASE) && !url.startsWith('file:')) { e.preventDefault(); shell.openExternal(url); }
  });
}

function createLauncher() {
  launcher = new BrowserWindow({
    width: 980, height: 760, minWidth: 760, minHeight: 600,
    title: 'miniRC', backgroundColor: '#0B0B0C', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs') },
  });
  launcher.loadFile(path.join(__dirname, 'launcher.html'));
  launcher.on('closed', () => { launcher = null; app.quit(); });
}

function openOperator() {
  if (operator && !operator.isDestroyed()) { operator.show(); operator.focus(); return; }
  const primary = screen.getPrimaryDisplay().workArea;
  operator = new BrowserWindow({
    x: primary.x + 40, y: primary.y + 30, width: Math.min(1400, primary.width - 80), height: Math.min(900, primary.height - 60),
    title: 'miniRC — Operator', backgroundColor: '#0B0B0C', autoHideMenuBar: true,
  });
  wireLinks(operator);
  operator.loadURL(`${BASE}/operator`);
  operator.on('closed', () => { operator = null; });
}

function openScreen() {
  if (screenWin && !screenWin.isDestroyed()) { screenWin.show(); screenWin.focus(); return; }
  const primary = screen.getPrimaryDisplay();
  const other = screen.getAllDisplays().find((d) => d.id !== primary.id);
  if (other) {
    const b = other.bounds;
    screenWin = new BrowserWindow({ x: b.x, y: b.y, width: b.width, height: b.height, fullscreen: true, frame: false,
      title: 'miniRC — Big screen', backgroundColor: '#000000', autoHideMenuBar: true });
    appLog(`big screen fullscreen on the 2nd monitor (${b.width}×${b.height})`);
  } else {
    screenWin = new BrowserWindow({ width: 1280, height: 760, title: 'miniRC — Big screen (double-click or F = fullscreen)',
      backgroundColor: '#000000', autoHideMenuBar: true });
    appLog('only one monitor: big screen in a window (double-click or F = fullscreen)');
  }
  wireLinks(screenWin);
  screenWin.loadURL(`${BASE}/screen`);
  screenWin.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape' && screenWin.isFullScreen()) screenWin.setFullScreen(false);
  });
  screenWin.on('closed', () => { screenWin = null; });
}

function reloadScreens() {
  // the port may have changed since the windows opened, so rebuild the URLs
  if (operator && !operator.isDestroyed()) operator.loadURL(`${BASE}/operator`);
  if (screenWin && !screenWin.isDestroyed()) screenWin.loadURL(`${BASE}/screen`);
}

// ---------- diagnostics .zip ----------
async function exportDiag() {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const target = await dialog.showSaveDialog(launcher, {
    title: 'Save diagnostics',
    defaultPath: path.join(app.getPath('desktop'), `minirc-diagnostics-${stamp}.zip`),
    filters: [{ name: 'ZIP', extensions: ['zip'] }],
  });
  if (target.canceled || !target.filePath) return null;
  await writeDiagZip(target.filePath);
  shell.showItemInFolder(target.filePath);
  return target.filePath;
}

async function writeDiagZip(filePath) {
  const { zipSync, strToU8 } = await import('fflate');

  const files = {};
  const add = (name, file) => { try { files[name] = new Uint8Array(fs.readFileSync(file)); } catch {} };
  const addDir = (prefix, dir, filter = () => true, max = 200) => {
    let names = [];
    try { names = fs.readdirSync(dir).filter(filter).sort().slice(-max); } catch {}
    for (const n of names) add(`${prefix}/${n}`, path.join(dir, n));
  };
  addDir('captures', dirs.captures, (n) => n.endsWith('.log'));
  addDir('logs', dirs.logs, (n) => n.endsWith('.log'));
  addDir('results', path.join(dirs.data, 'results'), (n) => n.endsWith('.json'), 30);
  add('cars.json', path.join(dirs.data, 'cars.json'));
  let serverDiag = null;
  try { serverDiag = await (await fetch(`${BASE}/api/diag`)).json(); } catch (e) { serverDiag = { error: `server did not respond: ${e.message}` }; }
  const summary = {
    exportedAt: new Date().toISOString(),
    app: { version: app.getVersion(), electron: process.versions.electron, node: process.versions.node, chrome: process.versions.chrome },
    os: { platform: os.platform(), release: os.release(), arch: os.arch(), cpus: os.cpus().length, memGB: Math.round(os.totalmem() / 2 ** 30) },
    displays: screen.getAllDisplays().map((d) => ({ id: d.id, bounds: d.bounds, scale: d.scaleFactor, primary: d.id === screen.getPrimaryDisplay().id })),
    serverStatus,
    server: serverDiag,
  };
  files['diagnostics.json'] = strToU8(JSON.stringify(summary, null, 2));
  fs.writeFileSync(filePath, zipSync(files, { level: 6 }));
  appLog(`diagnostics exported: ${filePath}`);
}

// ---------- panel IPC ----------
ipcMain.handle('init', () => ({ status: serverStatus, log: recent.slice(-150), dataDir: dirs.root, version: app.getVersion(), platform: process.platform }));
ipcMain.handle('start', (_e, source) => startFromPanel(source));
async function startFromPanel(source) {
  if (!['sim', 'easylap'].includes(source)) throw new Error('invalid source');
  const ok = await startServer(source);
  if (ok) {
    if (operator || screenWin) reloadScreens();
    else { openScreen(); openOperator(); launcher?.focus(); }
  }
  return ok;
}
ipcMain.handle('stop', () => stopServer().then(() => setStatus({ state: 'stopped', source: null, error: null })));
ipcMain.handle('open', (_e, which) => {
  if (which === 'operator') openOperator();
  else if (which === 'screen') openScreen();
  else if (which === 'logs') shell.openPath(dirs.captures);
  else if (which === 'data') shell.openPath(dirs.root);
});
ipcMain.handle('fetch', async (_e, p) => {
  if (!['/api/diag'].includes(p)) throw new Error('route not allowed');
  const r = await fetch(BASE + p);
  return r.json();
});
ipcMain.handle('exportDiag', () => exportDiag());

app.on('second-instance', () => { if (launcher) { launcher.show(); launcher.focus(); } });
app.whenReady().then(() => {
  setupDirs();
  createLauncher();
  // for tests: MINIRC_AUTOSTART=sim|easylap picks the source right away
  const auto = process.env.MINIRC_AUTOSTART;
  if (auto) launcher.webContents.once('did-finish-load', () => ipcMain.emit('start-auto', auto));
});
ipcMain.on('start-auto', (src) => startFromPanel(src).then(() => {
  // for tests: MINIRC_SHOT=<folder> saves PNGs of the windows and quits
  const dir = process.env.MINIRC_SHOT;
  if (!dir) return;
  setTimeout(async () => {
    for (const [n, w] of [['panel', launcher], ['operator', operator], ['screen', screenWin]]) {
      if (w && !w.isDestroyed()) fs.writeFileSync(path.join(dir, `${n}.png`), (await w.webContents.capturePage()).toPNG());
    }
    await writeDiagZip(path.join(dir, 'diagnostics.zip'));
    app.quit();
  }, Number(process.env.MINIRC_SHOT_DELAY ?? 4000));
}));
// A page with unsaved work (the track builder) blocks unload; Electron shows no dialog on its own, so ask here.
app.on('web-contents-created', (_e, wc) => {
  wc.on('will-prevent-unload', (ev) => {
    const win = BrowserWindow.fromWebContents(wc);
    const choice = dialog.showMessageBoxSync(win, {
      type: 'question', buttons: ['Leave without saving', 'Stay'], defaultId: 1, cancelId: 1,
      message: 'Leave without saving?', detail: 'This track drawing has unsaved changes.',
    });
    if (choice === 0) ev.preventDefault(); // preventDefault here = ignore the page's block and close
  });
});
app.on('window-all-closed', () => app.quit());
// will-quit, not before-quit: it fires only after every window has closed, so a window that refuses to close
// (unsaved track drawing → "Stay") still has its server.
app.on('will-quit', () => { const c = server; server = null; try { c?.kill(); } catch {} });
