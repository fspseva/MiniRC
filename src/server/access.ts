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
// overall cap, for someone using many addresses: this many wrong PINs from all devices within the window
// pause every PIN login (the race computer never needs the PIN, so a race is never affected)
const GLOBAL_MAX = 30, GLOBAL_WINDOW_MS = 10 * 60_000, GLOBAL_PAUSE_MS = 5 * 60_000;
const MAX_TRACKED = 1000;            // devices remembered at most (oldest dropped)

/** One key per device: an IPv4 address, or the /64 network of an IPv6 one (a device can pick any address in it). */
export function deviceKey(ip: string): string {
  const a = ip.replace(/^::ffff:/, '');
  if (!a.includes(':')) return a;
  const parts = a.split('::');
  const head = parts[0] ? parts[0].split(':') : [];
  const tail = parts.length > 1 && parts[1] ? parts[1].split(':') : [];
  const full = parts.length > 1 ? [...head, ...Array(8 - head.length - tail.length).fill('0'), ...tail] : head;
  return full.slice(0, 4).map((h) => h.toLowerCase().replace(/^0+(?=.)/, '')).join(':') + '::/64';
}

export class Access {
  private pin: string | null;
  private sessions = new Map<string, number>();                                   // token → expires at
  private fails = new Map<string, { n: number; locks: number; until: number; at: number }>(); // per device
  private recent: number[] = [];      // times of wrong PINs from every device (for the overall cap)
  private pausedUntil = 0;
  private trusted = new Set<string>();   // devices that have typed the right PIN before: a pause doesn't stop them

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
   *  then 2, 4… up to an hour; 30 wrong PINs from all devices in 10 minutes pause PIN logins for 5, except
   *  for devices that have logged in before. */
  login(pin: unknown, res: ServerResponse, ip = ''): { ok: boolean; error?: string } {
    if (!this.pin) return { ok: true };
    const now = Date.now();
    const key = deviceKey(ip);
    this.prune(now);
    const wait = (until: number) => ({ ok: false, error: `Too many tries. Wait ${Math.ceil((until - now) / 60_000)} min.` });
    // the overall pause only holds back devices that have never logged in (and never this computer)
    if (this.pausedUntil > now && !this.trusted.has(key)) return wait(this.pausedUntil);
    const f = this.fails.get(key) ?? { n: 0, locks: 0, until: 0, at: now };
    if (f.until > now) return wait(f.until);
    const a = Buffer.from(String(pin ?? '')), b = Buffer.from(this.pin);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      f.n++; f.at = now;
      if (f.n >= MAX_TRIES) { f.until = now + Math.min(3_600_000, LOCK_MS * 2 ** f.locks); f.locks++; f.n = 0; }
      this.fails.delete(key); this.fails.set(key, f);   // newest last, so the oldest is dropped first
      if (this.fails.size > MAX_TRACKED) this.fails.delete(this.fails.keys().next().value!);
      this.recent.push(now);
      if (this.recent.length >= GLOBAL_MAX) { this.pausedUntil = now + GLOBAL_PAUSE_MS; this.recent = []; }
      return { ok: false, error: 'Wrong PIN.' };
    }
    this.fails.delete(key);
    this.trusted.add(key);
    if (this.trusted.size > MAX_TRACKED) this.trusted.delete(this.trusted.values().next().value!);
    const token = randomBytes(24).toString('hex');
    for (const [t, exp] of this.sessions) if (exp <= now) this.sessions.delete(t);
    this.sessions.set(token, now + SESSION_DAYS * 86_400_000);
    res.setHeader('set-cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_DAYS * 86_400}`);
    return { ok: true };
  }

  /** Forgets what no longer matters: old wrong PINs, devices whose wait is over and that haven't failed for an hour. */
  private prune(now: number) {
    this.recent = this.recent.filter((t) => now - t < GLOBAL_WINDOW_MS);
    for (const [k, f] of this.fails) if (f.until <= now && now - f.at > 3_600_000) this.fails.delete(k);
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
