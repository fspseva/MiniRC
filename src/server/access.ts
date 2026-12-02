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

export class Access {
  private pin: string | null;
  private sessions = new Set<string>();
  private misses: number[] = [];   // times of wrong PINs (last minute)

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
    return token && this.sessions.has(token) ? 'operator' : 'public';
  }

  /** POST /api/login { pin } → a session cookie for this browser. Wrong PINs slow down after 5 in a minute. */
  login(pin: unknown, res: ServerResponse): { ok: boolean; error?: string } {
    if (!this.pin) return { ok: true };
    const now = Date.now();
    this.misses = this.misses.filter((t) => now - t < 60_000);
    if (this.misses.length >= 5) return { ok: false, error: 'Too many tries. Wait a minute.' };
    const a = Buffer.from(String(pin ?? '')), b = Buffer.from(this.pin);
    if (a.length !== b.length || !timingSafeEqual(a, b)) { this.misses.push(now); return { ok: false, error: 'Wrong PIN.' }; }
    const token = randomBytes(24).toString('hex');
    this.sessions.add(token);
    res.setHeader('set-cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`);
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
