// Today's results and the result image, shared by the panels that show them (results, race control).

import { renderCard } from '/card.js';
import { toast } from './ui.js';

/** Creates the results store. ctx.emit('results-loaded') after each load. */
export function createResults(ctx) {
  let data = null;

  async function load() {
    try { data = await (await fetch('/api/results')).json(); } catch { return; }
    ctx.emit('results-loaded', data);
  }

  function find(id) {
    for (const h of data?.heats ?? []) {
      const r = h.results.find((x) => x.id === id);
      if (r) return { r, h };
    }
    return null;
  }

  /** Copies the result image to the clipboard (paste it into any chat app). */
  async function copy(id, btn) {
    const found = find(id);
    if (!found) { toast('The result is still being saved. Try again in a second.'); return; }
    const { r, h } = found;
    const blobP = renderCard(r, h, data.settings); // no await before the clipboard call: the click must still count
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blobP })]);
      btn?.classList.add('copied');
      setTimeout(() => btn?.classList.remove('copied'), 1500);
      toast(`${r.driver.split(' ')[0]}'s result image copied. Paste it anywhere.`);
    } catch {
      toast("Couldn't copy the image. Use the Image button instead.");
    }
  }

  async function download(id) {
    const found = find(id); if (!found) return;
    const { r, h } = found;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await renderCard(r, h, data.settings));
    a.download = `result-${h.name}-${r.driver}.png`.replace(/\s+/g, '-').toLowerCase();
    a.click();
  }

  /** The image of the whole heat (the PDF and JSON come from the server). */
  async function downloadHeat(heatId) {
    const h = data?.heats.find((x) => x.id === heatId); if (!h) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await renderCard(null, h, data.settings));
    a.download = `results-${h.name}.png`.replace(/\s+/g, '-').toLowerCase();
    a.click();
  }

  ctx.on('hello', load);
  ctx.on('settings', load);
  ctx.on('results', load);
  return { load, find, copy, download, downloadHeat, get: () => data };
}
