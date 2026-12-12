// HTTP: pages, static files and /api routes. Modules add their own routes and folders.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import { isIP } from 'node:net';
import { extname, join, normalize } from 'node:path';
import { allows, type Level } from './access.ts';

export type Route = (req: IncomingMessage, res: ServerResponse, url: URL) => void | Promise<void>;

export const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.webp': 'image/webp',
};

export function json(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
}

export async function readJson(req: IncomingMessage, limit = 20_000) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    chunks.push(chunk as Buffer);
    size += (chunk as Buffer).length;
    if (size > limit) throw new Error('request too large');
  }
  // decoded once, so a multi-byte letter split across two chunks stays whole
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

// ---------- only this app's own pages may use it ----------
// The Operator's browser may have other websites open. Without these checks, any of them could send commands
// to the app (fake form posts, a WebSocket to localhost, DNS rebinding). Tablets on the network keep working:
// they open the app by its IP address, so Origin and Host match.

const LOCAL_SUFFIXES = ['.local', '.lan', '.home', '.home.arpa', '.internal', '.localdomain'];

/** Host header names this computer: an IP address, localhost, its own name, or a local-network name. */
export function allowedHost(host: string | undefined): boolean {
  if (!host) return false;
  const name = host.replace(/:\d+$/, '').replace(/^\[(.*)\]$/, '$1').toLowerCase();
  if (isIP(name) || name === 'localhost' || name.endsWith('.localhost')) return true;
  const me = hostname().toLowerCase();
  if (name === me || name === me.split('.')[0]) return true;
  return LOCAL_SUFFIXES.some((s) => name.endsWith(s));
}

/** Why a request from a browser must be refused, or null if it comes from this app's own pages. */
export function refuse(req: IncomingMessage): string | null {
  if (!allowedHost(req.headers.host)) return 'unknown host';
  const origin = req.headers.origin;
  if (origin === undefined) return null;            // not sent by a page in a browser (curl, tools, the Electron app's server)
  try { if (new URL(origin).host === req.headers.host) return null; } catch {}
  return 'request from another website';
}

export class Http {
  private routes = new Map<string, { fn: Route; level: Level }>();
  private pages = new Map<string, { file: string; level: Level }>();
  private dirs: { prefix: string; dir: string }[] = [];
  private publicDir: string;
  /** What a request may do (set by the server from access.ts). Default: everything. */
  levelOf: (req: IncomingMessage) => Level = () => 'operator';

  constructor(publicDir: string) { this.publicDir = publicDir; }

  /** An API route: route('GET /api/results', fn). Throwing answers 400 { ok: false, error }.
   *  level 'public': screens without operator access may call it too. */
  route(key: string, fn: Route, level: Level = 'operator') {
    if (!/^(GET|POST|PUT|DELETE) \/api\//.test(key)) throw new Error(`routes live under /api/: ${key}`);
    if (this.routes.has(key)) throw new Error(`route "${key}" is already registered`);
    this.routes.set(key, { fn, level });
  }

  /** A short URL for a page: page('/screen', '/screen.html'). An operator page sends others to /login. */
  page(path: string, file: string, level: Level = 'operator') { this.pages.set(path, { file, level }); }

  /** Serves a folder at a URL prefix: serve('/ext/my-ext/', dir). */
  serve(prefix: string, dir: string) { this.dirs.push({ prefix, dir }); }

  handle = async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const why = refuse(req);
    if (why) { json(res, 403, { ok: false, error: why }); return; }
    if (url.pathname.startsWith('/api/')) {
      // a JSON body can't be sent by a plain form on another site without the browser asking first
      if (req.method !== 'GET' && !String(req.headers['content-type'] ?? '').startsWith('application/json')) {
        json(res, 415, { ok: false, error: 'send JSON (content-type: application/json)' });
        return;
      }
      const route = this.routes.get(`${req.method} ${url.pathname}`);
      if (!route) { json(res, 404, { ok: false, error: 'unknown route' }); return; }
      if (!allows(this.levelOf(req), route.level)) { json(res, 401, { ok: false, error: 'operator access needed' }); return; }
      try { await route.fn(req, res, url); }
      catch (e) { if (!res.headersSent) json(res, 400, { ok: false, error: (e as Error).message }); }
      return;
    }
    const page = this.pages.get(url.pathname);
    if (page && !allows(this.levelOf(req), page.level)) {
      res.writeHead(302, { location: `/login?next=${encodeURIComponent(url.pathname + url.search)}` }).end();
      return;
    }
    let pathname = page?.file ?? url.pathname;
    let root = this.publicDir;
    const mount = this.dirs.find((d) => pathname.startsWith(d.prefix));
    if (mount) { root = mount.dir; pathname = '/' + pathname.slice(mount.prefix.length); }
    const path = normalize(pathname);
    if (path.includes('..')) { res.writeHead(400).end(); return; }
    try {
      const body = await readFile(join(root, path));
      res.writeHead(200, { 'content-type': MIME[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
      res.end(body);
    } catch {
      res.writeHead(404).end('not found');
    }
  };
}
