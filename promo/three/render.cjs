const { app, BrowserWindow } = require('electron'); const fs = require('fs'); const path = require('path');
const DIR = process.argv.at(-1);
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 1200, height: 900, show: false, useContentSize: true });
  await w.loadFile(path.join(DIR, 'promo.html')); await new Promise((r) => setTimeout(r, 1200));
  const img = await w.webContents.capturePage({ x: 0, y: 0, width: 1200, height: 900 });
  fs.writeFileSync(path.join(DIR, 'mini-rc-lite-promo.png'), img.toPNG()); console.log(img.getSize()); app.quit();
});
