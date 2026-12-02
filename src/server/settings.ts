// Club settings: name, tagline, accent colour, logo, and the 3D track look from the Track Lab.

import type { ServerContext } from './context.ts';
import { json, readJson, MIME } from './http.ts';
import { HEX } from './cars.ts';
// @ts-ignore — plain JS module shared with the browser
import { cleanRender } from '../../public/layout/render-settings.js';
import { extname } from 'node:path';

const DEFAULT_SETTINGS = { clubName: 'Mini RC', tagline: 'Racing', accent: '#F5B400', logo: null as string | null, logoV: 0, render: null as any };
const LOGO_TYPES: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/svg+xml': '.svg' };

export async function setupSettings(ctx: ServerContext) {
  const { hub, http, storage } = ctx;
  let settings = { ...DEFAULT_SETTINGS };
  try { settings = { ...DEFAULT_SETTINGS, ...JSON.parse((await storage.readDoc('settings')) ?? '{}') }; } catch {}

  /** What every screen needs: name, tagline, accent and the logo URL (or null). */
  const publicSettings = () => ({
    clubName: settings.clubName, tagline: settings.tagline, accent: settings.accent,
    logo: settings.logo ? `/api/logo?v=${settings.logoV}` : null,
    render: settings.render ?? null,   // 3D track look tuned in the Track Lab (null = defaults)
  });

  async function save(input: any) {
    if (typeof input.clubName === 'string') settings.clubName = input.clubName.trim().slice(0, 40);
    if (typeof input.tagline === 'string') settings.tagline = input.tagline.trim().slice(0, 40);
    if (HEX.test(input.accent)) settings.accent = String(input.accent).toUpperCase();
    if (input.render === null) settings.render = null;
    else if (input.render && typeof input.render === 'object') settings.render = cleanRender(input.render);
    if (input.logo === null && settings.logo) {
      await storage.deleteFile(settings.logo);
      settings.logo = null;
    } else if (typeof input.logo === 'string') {
      const m = /^data:([^;]+);base64,(.+)$/.exec(input.logo);
      if (!m || !LOGO_TYPES[m[1]]) throw new Error('Logo must be a PNG, JPG, WebP or SVG image.');
      if (settings.logo) await storage.deleteFile(settings.logo);
      settings.logo = `logo${LOGO_TYPES[m[1]]}`;
      await storage.writeFile(settings.logo, Buffer.from(m[2], 'base64'));
    }
    settings.logoV = Date.now();
    await storage.writeDoc('settings', JSON.stringify(settings, null, 2));
    hub.broadcast({ type: 'settings', settings: publicSettings() }, 'public');
  }

  http.route('GET /api/settings', (_req, res) => json(res, 200, publicSettings()), 'public');
  http.route('POST /api/settings', async (req, res) => {
    await save(await readJson(req, 3_000_000));
    json(res, 200, { ok: true, settings: publicSettings() });
  });
  http.route('GET /api/logo', async (_req, res) => {
    const body = settings.logo ? await storage.readFile(settings.logo) : null;
    if (!body) { res.writeHead(404).end(); return; }
    // an SVG logo is shown as an image only: no scripts, even if someone opens it directly
    res.writeHead(200, { 'content-type': MIME[extname(settings.logo!)] ?? 'application/octet-stream', 'cache-control': 'no-cache',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox", 'x-content-type-options': 'nosniff' });
    res.end(body);
  }, 'public');
  hub.onConnect((send) => send({ type: 'settings', settings: publicSettings() }), 'public');

  return { publicSettings };
}
