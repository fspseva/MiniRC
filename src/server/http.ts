// HTTP: pages, static files and /api routes. Modules add their own routes and folders.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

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
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > limit) throw new Error('request too large');
  }
  return JSON.parse(body || '{}');
}

export class Http {
  private routes = new Map<string, Route>();
  private pages = new Map<string, string>();
  private dirs: { prefix: string; dir: string }[] = [];
  private publicDir: string;

  constructor(publicDir: string) { this.publicDir = publicDir; }

  /** An API route: route('GET /api/results', fn). Throwing answers 400 { ok: false, error }. */
  route(key: string, fn: Route) {
    if (!/^(GET|POST|PUT|DELETE) \/api\//.test(key)) throw new Error(`routes live under /api/: ${key}`);
    if (this.routes.has(key)) throw new Error(`route "${key}" is already registered`);
    this.routes.set(key, fn);
  }

  /** A short URL for a page: page('/screen', '/screen.html'). */
  page(path: string, file: string) { this.pages.set(path, file); }

  /** Serves a folder at a URL prefix: serve('/ext/my-ext/', dir). */
  serve(prefix: string, dir: string) { this.dirs.push({ prefix, dir }); }

  handle = async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname.startsWith('/api/')) {
      const fn = this.routes.get(`${req.method} ${url.pathname}`);
      if (!fn) { json(res, 404, { ok: false, error: 'unknown route' }); return; }
      try { await fn(req, res, url); }
      catch (e) { if (!res.headersSent) json(res, 400, { ok: false, error: (e as Error).message }); }
      return;
    }
    let pathname = this.pages.get(url.pathname) ?? url.pathname;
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
