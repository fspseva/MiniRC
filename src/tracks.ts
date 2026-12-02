// Tracks: a name and a minimum lap each, one of them active. Every heat uses the active track's
// minimum lap (reads faster than that are ignored). Stored as the 'tracks' document (data/tracks.json
// with local storage), apart from the brand settings.

import { readFile, writeFile, rename } from 'node:fs/promises';
// @ts-ignore — plain JS module shared with the builder page
import { validateLayout } from '../public/layout/track-layout.js';

/** layout: the track drawn in the builder (see public/layout/track-layout.js); absent until drawn. */
export interface Track {
  id: string; name: string; minLapMs: number; layout?: any;
  /** A stored drawing that no longer validates: kept aside (never shown, never lost) until a new one is saved. */
  invalidLayout?: unknown;
}
export interface TracksState { activeId: string | null; tracks: Track[] }

/** Minimum lap when no track is registered (the old fixed filter). */
export const DEFAULT_MIN_LAP_MS = 3000;
const MIN_MS = 1000;
const MAX_MS = 60_000;
const MAX_NAME = 40;

function cleanName(name: unknown): string {
  const n = typeof name === 'string' ? name.trim() : '';
  if (!n) throw new Error('Give the track a name.');
  return n.slice(0, MAX_NAME);
}
function cleanMinLap(ms: unknown): number {
  const v = Number(ms);
  if (!Number.isFinite(v) || v < MIN_MS || v > MAX_MS) throw new Error('Minimum lap must be between 1 and 60 seconds.');
  return Math.round(v / 100) * 100;
}

/** Where the tracks live: a storage document, or a plain file (tests). */
export interface TrackDoc {
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
  /** Keeps an unreadable document aside; returns where. */
  quarantine(): Promise<string>;
}

function fileDoc(file: string): TrackDoc {
  return {
    read: () => readFile(file, 'utf8').catch(() => null),
    async write(text) { await writeFile(file + '.tmp', text); await rename(file + '.tmp', file); },
    async quarantine() {
      const bad = `${file}.bad-${new Date().toISOString().replace(/[:.]/g, '-')}`;
      await rename(file, bad).catch(() => {});
      return bad;
    },
  };
}

export class TrackStore {
  private doc: TrackDoc;
  private s: TracksState;
  private queue: Promise<unknown> = Promise.resolve();
  /** Problems found while loading the file (shown in the Operator log by the server). */
  readonly warnings: string[];
  private constructor(doc: TrackDoc, s: TracksState, warnings: string[]) { this.doc = doc; this.s = s; this.warnings = warnings; }

  /** Opens the tracks. Missing → no tracks. Unreadable → kept aside (tracks.json.bad-<time>), no tracks. Invalid tracks are dropped. */
  static async open(where: string | TrackDoc): Promise<TrackStore> {
    const doc = typeof where === 'string' ? fileDoc(where) : where;
    const warnings: string[] = [];
    const text = await doc.read();
    if (text === null) return new TrackStore(doc, { activeId: null, tracks: [] }, warnings);
    let raw: any;
    try { raw = JSON.parse(text); }
    catch {
      const bad = await doc.quarantine();
      warnings.push(`tracks file could not be read; kept it as ${bad} and started with no tracks (minimum lap 3.0 s)`);
      return new TrackStore(doc, { activeId: null, tracks: [] }, warnings);
    }
    const tracks: Track[] = [];
    for (const t of Array.isArray(raw?.tracks) ? raw.tracks : []) {
      try {
        const id = typeof t?.id === 'string' ? t.id : '';
        if (!id || tracks.some((x) => x.id === id)) throw new Error('bad id');
        const track: Track = { id, name: cleanName(t.name), minLapMs: cleanMinLap(t.minLapMs) };
        if (t.invalidLayout != null) track.invalidLayout = t.invalidLayout;
        if (t.layout != null) {
          try { track.layout = validateLayout(t.layout); }
          catch (e) {
            try {
              // only the finish line is wrong: keep the drawing, drop the finish line
              track.layout = validateLayout({ ...t.layout, finish: null });
              warnings.push(`track "${track.name}": its finish line was no longer valid and was removed`);
            } catch {
              track.invalidLayout = t.layout;
              warnings.push(`track "${track.name}": its layout could not be loaded (${(e as Error).message}); it was kept in tracks.json as invalidLayout`);
            }
          }
        }
        tracks.push(track);
      } catch {
        warnings.push(`track "${String(t?.name ?? '?')}" ignored: invalid in the tracks file`);
      }
    }
    // a race needs an active track: whenever there are tracks, one of them is active
    let activeId: string | null = tracks.some((t) => t.id === raw?.activeId) ? raw.activeId : null;
    if (activeId === null && tracks.length) {
      activeId = tracks[0].id;
      warnings.push(raw?.activeId != null ? `the active track was invalid; "${tracks[0].name}" is now active` : `"${tracks[0].name}" is now the active track`);
    }
    return new TrackStore(doc, { activeId, tracks }, warnings);
  }

  state(): TracksState { return structuredClone(this.s); }
  active(): Track | null { return this.s.tracks.find((t) => t.id === this.s.activeId) ?? null; }
  minLapMs(): number { return this.active()?.minLapMs ?? DEFAULT_MIN_LAP_MS; }

  add(name: string, minLapMs: number): Promise<Track> {
    return this.mutate((s) => {
      const t: Track = {
        id: String(Math.max(0, ...s.tracks.map((x) => Number(x.id) || 0)) + 1),
        name: cleanName(name),
        minLapMs: cleanMinLap(minLapMs),
      };
      s.tracks.push(t);
      if (s.activeId === null) s.activeId = t.id;
      return { ...t };
    });
  }

  edit(id: string, patch: { name?: string; minLapMs?: number }): Promise<Track> {
    return this.mutate((s) => {
      const t = find(s, id);
      const name = patch.name !== undefined ? cleanName(patch.name) : t.name;
      const minLapMs = patch.minLapMs !== undefined ? cleanMinLap(patch.minLapMs) : t.minLapMs;
      t.name = name;
      t.minLapMs = minLapMs;
      return { ...t };
    });
  }

  /** The last track can't be removed (a race needs one); removing the active one makes the first other track active. */
  remove(id: string): Promise<void> {
    return this.mutate((s) => {
      find(s, id);
      if (s.tracks.length === 1) throw new Error('Keep at least one track: a race needs an active track. Add another one first.');
      s.tracks = s.tracks.filter((t) => t.id !== id);
      if (s.activeId === id) s.activeId = s.tracks[0].id;
    });
  }

  /** Stores the layout drawn in the builder (validated; the cleaned copy is stored). */
  setLayout(id: string, layout: unknown): Promise<Track> {
    return this.mutate((s) => {
      const t = find(s, id);
      t.layout = validateLayout(layout);
      delete t.invalidLayout;
      return structuredClone(t);
    });
  }

  setActive(id: string): Promise<void> {
    return this.mutate((s) => { s.activeId = find(s, id).id; });
  }

  /**
   * One change at a time: apply it to a copy, save the copy, and only then make it the live state.
   * Two clicks at once can't interleave their writes, and a failed save changes nothing.
   */
  private mutate<T>(fn: (s: TracksState) => T): Promise<T> {
    const run = this.queue.then(async () => {
      const next = structuredClone(this.s);
      const result = fn(next);
      await this.doc.write(JSON.stringify(next, null, 2) + '\n');
      this.s = next;
      return result;
    });
    this.queue = run.catch(() => {});
    return run;
  }
}

function find(s: TracksState, id: string): Track {
  const t = s.tracks.find((x) => x.id === String(id));
  if (!t) throw new Error('Unknown track.');
  return t;
}
