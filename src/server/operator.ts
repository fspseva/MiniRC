// The Operator is built from modules. A module is one item in the side menu and/or widgets for the dashboard:
//   page     a panel shown full-screen when its menu item is picked (the module's whole set-up)
//   widgets  small live panels that a dashboard layout can place (public/operator/layouts/*.json)
// A panel is a file in public/operator/panels/<id>.js, or /ext/<extension>/<panel>.js written "<extension>.<panel>".
// The dashboard itself is the first menu item: a canvas where the Operator places and sizes widgets.

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { networkInterfaces } from 'node:os';
import type { ServerContext } from './context.ts';
import { json } from './http.ts';

export interface OperatorModule {
  id: string;
  label: string;
  /** One line under the label in the menu. */
  hint?: string;
  /** Panel id of the full page; no page = not in the menu (widgets only). */
  page?: string;
  /** size: how big it starts when added to the dashboard (columns of 12, rows of 36 px). */
  widgets?: { id: string; label: string; size?: { w: number; h: number } }[];
}

/** Core modules, in menu order. Extension modules go between Results and Brand. */
const CORE_HEAD: OperatorModule[] = [
  { id: 'race', label: 'Race', hint: 'Your dashboard', widgets: [{ id: 'next-heat', label: 'Next heat', size: { w: 4, h: 19 } }, { id: 'race-control', label: 'Race control', size: { w: 8, h: 12 } }] },
  { id: 'cars', label: 'Cars & transponders', hint: 'Add cars, register transponders', page: 'cars', widgets: [{ id: 'car-status', label: 'Car status', size: { w: 4, h: 6 } }] },
  { id: 'drivers', label: 'Drivers', hint: 'Import a CSV, roster for this event', page: 'drivers', widgets: [{ id: 'event-heats', label: 'Event heats', size: { w: 4, h: 12 } }] },
  { id: 'tracks', label: 'Tracks', hint: 'Active track, minimum lap, layout', page: 'tracks', widgets: [{ id: 'active-track', label: 'Active track', size: { w: 4, h: 10 } }] },
  { id: 'results', label: 'Results', hint: "Today's heats and result images", page: 'results', widgets: [{ id: 'results', label: "Today's results", size: { w: 8, h: 10 } }] },
  { id: 'race-grid', label: 'Race grid', hint: 'Finals from today\'s qualifying', page: 'race-grid' },
  { id: 'big-screen', label: 'Big screen', widgets: [{ id: 'big-screen', label: 'Big screen', size: { w: 8, h: 7 } }] },
];
const CORE_TAIL: OperatorModule[] = [
  { id: 'brand', label: 'Brand', hint: 'Club name, colour, logo', page: 'brand' },
  { id: 'timing', label: 'Timing', hint: 'Timing device, connection, log', page: 'timing', widgets: [{ id: 'log', label: 'Log', size: { w: 4, h: 7 } }] },
];

/** The built-in layout every device starts with; it can't be deleted or overwritten. */
export const DEFAULT_LAYOUT = 'desktop';

export interface SavedLayout { id: string; label: string; widgets: { id: string; x: number; y: number; w: number; h: number }[] }

/** A layout the Operator saved: a name and up to 50 widget boxes. Throws on anything else. */
export function cleanLayout(name: unknown, widgets: unknown): Omit<SavedLayout, 'id'> {
  const label = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!label) throw new Error('Give the layout a name.');
  if (!Array.isArray(widgets) || widgets.length > 50) throw new Error('That layout has no widgets.');
  const n = (v: unknown, max: number) => { const x = Math.round(Number(v)); if (!Number.isFinite(x) || x < 0 || x > max) throw new Error('A widget is outside the grid.'); return x; };
  return {
    label,
    widgets: widgets.map((b: any) => {
      if (typeof b?.id !== 'string' || !/^[\w.-]{1,60}$/.test(b.id)) throw new Error('Unknown widget in the layout.');
      return { id: b.id, x: n(b.x, 11), y: n(b.y, 2000), w: n(b.w, 12), h: n(b.h, 500) };
    }),
  };
}

export async function setupOperator(ctx: ServerContext, publicDir: string, access: { protected: boolean }) {
  const layoutsDir = join(publicDir, 'operator', 'layouts');
  const builtIns = async () => {
    const list: { id: string; label: string; builtin: true }[] = [];
    for (const f of (await readdir(layoutsDir).catch(() => [])).filter((f) => f.endsWith('.json')).sort()) {
      const id = f.slice(0, -5);
      try { list.push({ id, label: JSON.parse(await readFile(join(layoutsDir, f), 'utf8')).label ?? id, builtin: true }); } catch {}
    }
    // the default first
    return list.sort((a, b) => Number(b.id === DEFAULT_LAYOUT) - Number(a.id === DEFAULT_LAYOUT));
  };

  // layouts the Operator saved, kept on this computer so every device can load them
  let saved: SavedLayout[] = [];
  try { saved = JSON.parse((await ctx.storage.readDoc('dashboards')) ?? '{}').layouts ?? []; } catch { ctx.log('dashboards: saved layouts could not be read; starting with none'); }
  const store = () => ctx.storage.writeDoc('dashboards', JSON.stringify({ layouts: saved }, null, 2));
  const push = () => ctx.hub.broadcast({ type: 'dashboards', layouts: saved });
  ctx.hub.onConnect((send) => send({ type: 'dashboards', layouts: saved }));

  /** Save under a name: the same name as one of the saved layouts replaces it; a built-in's name is refused. */
  ctx.hub.command('saveDashboard', async (msg) => {
    const l = cleanLayout(msg.name, msg.widgets);
    if ((await builtIns()).some((b) => b.label.toLowerCase() === l.label.toLowerCase())) throw new Error(`"${l.label}" is a built-in layout: pick another name.`);
    const same = saved.find((x) => x.label.toLowerCase() === l.label.toLowerCase());
    if (same) Object.assign(same, l);
    else {
      if (saved.length >= 30) throw new Error('Up to 30 saved layouts: delete one first.');
      saved.push({ id: `u${Date.now().toString(36)}`, ...l });
    }
    await store(); push();
    ctx.log(`layout "${l.label}" saved`);
  });
  ctx.hub.command('removeDashboard', async (msg) => {
    const l = saved.find((x) => x.id === msg.id);
    if (!l) throw new Error('Built-in layouts can\'t be deleted.');
    saved = saved.filter((x) => x !== l);
    await store(); push();
    ctx.log(`layout "${l.label}" deleted`);
  });

  // GET /api/operator → the default layout, the layouts to pick from, and the modules (menu + widgets)
  ctx.http.route('GET /api/operator', async (_req, res) => {
    json(res, 200, {
      // the layout a device starts with when it has nothing of its own yet
      layout: typeof ctx.config.layout === 'string' ? ctx.config.layout : DEFAULT_LAYOUT,
      layouts: await builtIns(),
      modules: [...CORE_HEAD, ...ctx.modules, ...CORE_TAIL],
      pin: access.protected,
      // how other devices on the network reach this computer (e.g. the kiosk iPad)
      urls: Object.values(networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => `http://${i!.address}:${ctx.config.httpPort}`),
    });
  }, 'public');
}
