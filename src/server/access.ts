// Who may do what. Two levels:
//   public    — see the race (big screen) and use public screens like a kiosk. Can't run anything.
//   operator  — everything.
// Commands, routes and broadcasts are 'operator' unless they say 'public'.
//
// Without "operatorPin" in minirc.config.json every screen is an operator (the app as it always was).
// With a PIN, a screen is an operator only on this computer itself or after typing the PIN once (/login);
// any other device is public. Put a PIN on before leaving a kiosk iPad where the public can reach it.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';

export type Level = 'public' | 'operator';
export const allows = (have: Level, need: Level) => have === 'operator' || need === 'public';

const COOKIE = 'minirc_session';
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

const SESSION_DAYS = 30;
const MAX_TRIES = 5;                 // wrong PINs before a device has to wait
const LOCK_MS = 60_000;              // first wait; doubles each time the device is locked again (up to an hour)

export class Access {
  private pin: string | null;
  private sessions = new Map<string, number>();                                   // token → expires at
  private fails = new Map<string, { n: number; locks: number; until: number }>(); // per device (IP address)

  constructor(pin: unknown) {
    this.pin = typeof pin === 'string' && /^\d{4,12}$/.test(pin) ? pin : null;
  }

  get protected() { return this.pin !== null; }

  /** The most this request may do. A page can ask for less with ?as=public (a kiosk does). */
  levelOf(req: IncomingMessage): Level {
    if (new URL(req.url ?? '/', 'http://x').searchParams.get('as') === 'public') return 'public';
    if (!this.pin) return 'operator';
    if (LOOPBACK.has(req.socket.remoteAddress ?? '')) return 'operator';
    const token = cookie(req, COOKIE);
    const expires = token ? this.sessions.get(token) : undefined;
    if (expires && expires > Date.now()) return 'operator';
    if (token) this.sessions.delete(token);
    return 'public';
  }

  /** POST /api/login { pin } → a session cookie for this browser. After 5 wrong PINs a device waits a minute,
   *  then 2, 4… up to an hour; other devices aren't affected. */
  login(pin: unknown, res: ServerResponse, ip = ''): { ok: boolean; error?: string } {
    if (!this.pin) return { ok: true };
    const now = Date.now();
    const f = this.fails.get(ip) ?? { n: 0, locks: 0, until: 0 };
    if (f.until > now) return { ok: false, error: `Too many tries. Wait ${Math.ceil((f.until - now) / 60_000)} min.` };
    const a = Buffer.from(String(pin ?? '')), b = Buffer.from(this.pin);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      f.n++;
      if (f.n >= MAX_TRIES) { f.until = now + Math.min(3_600_000, LOCK_MS * 2 ** f.locks); f.locks++; f.n = 0; }
      this.fails.set(ip, f);
      return { ok: false, error: 'Wrong PIN.' };
    }
    this.fails.delete(ip);
    const token = randomBytes(24).toString('hex');
    for (const [t, exp] of this.sessions) if (exp <= now) this.sessions.delete(t);
    this.sessions.set(token, now + SESSION_DAYS * 86_400_000);
    res.setHeader('set-cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_DAYS * 86_400}`);
    return { ok: true };
  }

  logout(req: IncomingMessage, res: ServerResponse) {
    const token = cookie(req, COOKIE);
    if (token) this.sessions.delete(token);
    res.setHeader('set-cookie', `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
  }
}

function cookie(req: IncomingMessage, name: string): string | null {
  for (const part of String(req.headers.cookie ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}
