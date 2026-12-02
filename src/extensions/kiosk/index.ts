// Kiosk: people sign up for a race on a public screen (an iPad at the desk) and wait in a queue; the Operator
// turns the queue into heats with the Heat planner widget.
//
//   /kiosk                 the sign-up screen (public: it can only add people to the queue)
//   menu "Kiosk"           queue (call, back to queue, forget) and settings (fields, consent text, how long to keep)
//   widget "kiosk.planner" next people up → fills Next heat
//
// Personal data (WhatsApp, email) stays on this computer (storage document 'ext.kiosk'), only reaches operator
// screens, and is deleted after keepDays. It never goes into results, logs or result images.
// Turn it on in minirc.config.json:  "extensions": ["kiosk"]  — and set "operatorPin" before putting the iPad out.

import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { Extension, ExtensionContext } from '../index.ts';

type Status = 'waiting' | 'called' | 'raced';
export interface Person {
  id: string;
  name: string;
  whatsapp: string;
  email: string | null;
  joinedAt: number;
  /** When they agreed, and to what (the text shown at the time). */
  consent: { at: number; text: string };
  status: Status;
  calledAt?: number;
  racedAt?: number;
}
export interface KioskSettings {
  title: string;
  askEmail: boolean;
  consentText: string;
  /** Contact data is deleted this many days after signing up. */
  keepDays: number;
}

export const DEFAULT_SETTINGS: KioskSettings = {
  title: 'Join the next race',
  askEmail: true,
  consentText: 'I agree that the club keeps my name and WhatsApp number to call me for my race and send me my results. They are deleted after {days} days.',
  keepDays: 30,
};
const MAX_PEOPLE = 500;
const DAY = 86_400_000;

/** "+55 (11) 98765-4321" → "+5511987654321"; null if it can't be a phone number. */
export function cleanPhone(v: unknown): string | null {
  const s = String(v ?? '').trim();
  const digits = s.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return null;
  return (s.startsWith('+') ? '+' : '') + digits;
}
const cleanEmail = (v: unknown) => {
  const s = String(v ?? '').trim().toLowerCase();
  return s === '' ? '' : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) && s.length <= 120 ? s : null;
};
const cleanName = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 30);

export function cleanSettings(input: any, base: KioskSettings): KioskSettings {
  const s = { ...base };
  if (typeof input?.title === 'string' && input.title.trim()) s.title = input.title.trim().slice(0, 60);
  if (typeof input?.askEmail === 'boolean') s.askEmail = input.askEmail;
  if (typeof input?.consentText === 'string' && input.consentText.trim()) s.consentText = input.consentText.trim().slice(0, 600);
  const d = Number(input?.keepDays);
  if (Number.isInteger(d) && d >= 1 && d <= 365) s.keepDays = d;
  return s;
}

export const kiosk: Extension = {
  id: 'kiosk',
  async setup(x: ExtensionContext) {
    const saved = (await x.data.read()) as { settings?: unknown; people?: Person[] } | null;
    // options in minirc.config.json are the defaults; what the Operator saves on the Kiosk page wins
    let settings = cleanSettings(saved?.settings, cleanSettings(x.options, DEFAULT_SETTINGS));
    let people: Person[] = Array.isArray(saved?.people) ? saved!.people : [];

    let writing = Promise.resolve();
    const save = () => { writing = writing.then(() => x.data.write({ settings, people })).catch((e) => x.log(`could not save: ${e.message}`)); return writing; };
    const consentText = () => settings.consentText.replaceAll('{days}', String(settings.keepDays));
    const waiting = () => people.filter((p) => p.status === 'waiting').sort((a, b) => a.joinedAt - b.joinedAt);

    /** What a kiosk may see: no names, no contacts. */
    const publicState = () => ({ settings: { title: settings.title, askEmail: settings.askEmail, consentText: consentText() }, waiting: waiting().length });
    const queueState = () => ({ settings, people });
    function changed() {
      x.broadcast('queue', queueState());
      x.broadcast('public', publicState(), 'public');
    }

    // contacts are kept keepDays after signing up, then deleted
    async function expire() {
      const cutoff = Date.now() - settings.keepDays * DAY;
      const before = people.length;
      people = people.filter((p) => p.joinedAt >= cutoff);
      if (people.length !== before) { x.log(`${before - people.length} sign-up(s) deleted after ${settings.keepDays} days`); await save(); changed(); }
    }
    await expire();
    setInterval(expire, 3_600_000).unref();

    // ---------- the kiosk (public) ----------
    x.command('join', async (msg, reply) => {
      const name = cleanName(msg.name);
      const whatsapp = cleanPhone(msg.whatsapp);
      const email = settings.askEmail ? cleanEmail(msg.email) : '';
      if (!name) throw new Error('Type your name.');
      if (!whatsapp) throw new Error('Type a WhatsApp number with area code.');
      if (email === null) throw new Error('That email doesn’t look right (or leave it empty).');
      if (msg.consent !== true) throw new Error('Tick the box to agree, so we can call you.');
      // the same phone already waiting: keep their place and change nothing (a public screen never edits
      // someone's details, and never shows them: the answer only repeats the name just typed)
      let p = people.find((q) => q.whatsapp === whatsapp && q.status === 'waiting');
      if (!p) {
        if (people.length >= MAX_PEOPLE) throw new Error('The queue is full. Please ask at the desk.');
        p = { id: randomUUID(), name, whatsapp, email: email || null, joinedAt: Date.now(), consent: { at: Date.now(), text: consentText() }, status: 'waiting' };
        people.push(p);
      }
      await save();
      changed();
      reply('joined', { name, position: waiting().indexOf(p) + 1 });
    }, 'public');
    x.onConnect((send) => send('public', publicState()), 'public');

    // ---------- the Operator ----------
    x.onConnect((send) => send('queue', queueState()));
    const find = (id: unknown) => { const p = people.find((q) => q.id === id); if (!p) throw new Error('That person is no longer in the queue.'); return p; };
    /** Heat planner: these people go to Next heat. */
    x.command('call', async (msg) => {
      for (const id of Array.isArray(msg.ids) ? msg.ids : []) { const p = find(id); p.status = 'called'; p.calledAt = Date.now(); }
      await save(); changed();
    });
    x.command('requeue', async (msg) => { const p = find(msg.id); p.status = 'waiting'; delete p.calledAt; await save(); changed(); });
    x.command('raced', async (msg) => { const p = find(msg.id); p.status = 'raced'; p.racedAt = Date.now(); await save(); changed(); });
    /** Deletes the person and their contacts now (someone asks to be forgotten, or a test entry). */
    x.command('forget', async (msg) => { find(msg.id); people = people.filter((p) => p.id !== msg.id); await save(); changed(); });
    x.command('settings', async (msg) => { settings = cleanSettings(msg.settings, settings); await save(); changed(); await expire(); });

    // a heat finished: the people called for it who raced are done
    x.on('heat.finished', async (ev: any) => {
      const drivers = new Set((ev.snapshot?.config?.entries ?? []).map((e: { driver: string }) => e.driver.trim().toLowerCase()));
      let any = false;
      for (const p of people) {
        if (p.status === 'called' && drivers.has(p.name.toLowerCase())) { p.status = 'raced'; p.racedAt = Date.now(); any = true; }
      }
      if (any) { await save(); changed(); }
    });

    x.serve(fileURLToPath(new URL('./public/', import.meta.url)));
    x.page('kiosk.html', 'public');
    x.operator({ label: 'Kiosk', hint: 'Sign-up queue, consent, privacy', page: 'queue', widgets: { planner: { label: 'Heat planner', size: { w: 4, h: 8 } } } });
  },
};
