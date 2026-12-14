// Today's results over HTTP, and the two files written for every finished heat (JSON and PDF).
// The result image of a heat is drawn by the browser (public/card.js): the server has no canvas.

import { FORMATS } from '../formats/index.ts';
import { heatReport, fileBase, type HeatReport } from '../results/report.ts';
import { heatPdf } from '../results/pdf.ts';
import type { StoredHeat } from '../storage/index.ts';
import type { ServerContext } from './context.ts';
import { json } from './http.ts';

export function setupResults(ctx: ServerContext, settings: () => { clubName?: string; tagline?: string }) {
  const { storage, http, log } = ctx;
  // label and tag come from the heat's format (an unknown one, e.g. from a removed plugin, shows its id)
  const label = (h: StoredHeat) => FORMATS[h.kind]?.label ?? h.kind;
  const report = (h: StoredHeat) => heatReport(h, label(h), settings());
  const asJson = (r: HeatReport) => Buffer.from(JSON.stringify(r, null, 2) + '\n');
  const TYPES = { json: { mime: 'application/json; charset=utf-8', make: asJson }, pdf: { mime: 'application/pdf', make: heatPdf } };

  http.route('GET /api/results', async (_req, res) => {
    const heats = (await storage.heatsOfDay()).map((h) => ({ ...h, label: label(h), tag: FORMATS[h.kind]?.tag ?? h.kind }));
    json(res, 200, { settings: settings(), heats });
  }, 'public');

  // one of today's heats as a download: /api/results/file?heat=<id>&type=pdf|json
  http.route('GET /api/results/file', async (_req, res, url) => {
    const type = url.searchParams.get('type') ?? '';
    if (!Object.hasOwn(TYPES, type)) { json(res, 400, { ok: false, error: 'type must be pdf or json' }); return; }
    const heat = (await storage.heatsOfDay()).find((h) => h.id === Number(url.searchParams.get('heat')));
    if (!heat) { json(res, 404, { ok: false, error: 'no such heat today' }); return; }
    const r = report(heat);
    const { mime, make } = TYPES[type as keyof typeof TYPES];
    res.writeHead(200, { 'content-type': mime, 'content-disposition': `attachment; filename="${fileBase(r)}.${type}"`, 'cache-control': 'no-store' });
    res.end(make(r));
  }, 'public');

  return {
    /** Writes the files of the heat that was just stored (the newest one). One failing doesn't stop the other. */
    async writeFiles() {
      const [heat] = await storage.heatsOfDay();
      if (!heat) return;
      const r = report(heat);
      for (const [ext, { make }] of Object.entries(TYPES)) {
        try { log(`result saved to ${await storage.writeResult(`${fileBase(r)}-${heat.id}.${ext}`, make(r))}`); }
        catch (e) { log(`could not write the ${ext} result: ${(e as Error).message}`); }
      }
    },
  };
}
