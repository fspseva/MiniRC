// Minimal bridge between the panel (launcher.html) and the main process.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('minirc', {
  init: () => ipcRenderer.invoke('init'),
  start: (source) => ipcRenderer.invoke('start', source),
  stop: () => ipcRenderer.invoke('stop'),
  open: (which) => ipcRenderer.invoke('open', which),
  fetch: (path) => ipcRenderer.invoke('fetch', path),
  exportDiag: () => ipcRenderer.invoke('exportDiag'),
  onLog: (fn) => ipcRenderer.on('log', (_e, line) => fn(line)),
  onStatus: (fn) => ipcRenderer.on('status', (_e, s) => fn(s)),
});
