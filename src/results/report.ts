// The results of one whole heat, as data: what the JSON and PDF files are made from.
// The JSON is documented in docs/protocol.md ("Heat results file"). Changing or removing a field bumps VERSION.

import type { StoredHeat } from '../storage/index.ts';

export const VERSION = 1;

export interface HeatReport {
  format: 'minirc.heat-results';
  version: number;
  club: { name: string; tagline: string };
  heat: {
    id: number; name: string; type: string; label: string; mode: string;
    /** What ordered the heat; null on heats stored before the setting existed. */
    orderedBy: string | null;
    durationMs: number | null; lapsToRun: number | null; finishedAt: string;
  };
  bestLap: { driver: string; ms: number } | null;
  results: {
    pos: number; driver: string; class: string | null;
    car: { id: string; number: string; name: string; color: string; color2: string | null };
    laps: number; bestLapMs: number | null; totalMs: number | null;
    gap: unknown;
  }[];
}

export function heatReport(h: StoredHeat, label: string, club: { clubName?: string; tagline?: string }): HeatReport {
  const best = h.results.filter((r) => r.bestMs != null).sort((a, b) => a.bestMs! - b.bestMs!)[0];
  return {
    format: 'minirc.heat-results',
    version: VERSION,
    club: { name: club.clubName ?? '', tagline: club.tagline ?? '' },
    heat: {
      id: h.id, name: h.name, type: h.kind, label, mode: h.mode, orderedBy: h.rankBy ?? null,
      durationMs: h.mode === 'time' ? h.durationMs ?? null : null,
      lapsToRun: h.mode === 'laps' ? h.lapsToRun ?? null : null,
      finishedAt: h.finishedAt,
    },
    bestLap: best ? { driver: best.driver, ms: best.bestMs! } : null,
    results: h.results.map((r) => ({
      pos: r.pos, driver: r.driver, class: r.className ?? null,
      car: { id: r.carId, number: r.carNumber ?? r.carId, name: r.carName, color: r.carColor, color2: r.carColor2 },
      laps: r.laps, bestLapMs: r.bestMs, totalMs: r.totalMs, gap: r.gap,
    })),
  };
}

/** A file name for the heat, without extension: "2026-12-13-1530-heat-3". Local time, plain ASCII. */
export function fileBase(report: HeatReport): string {
  const d = new Date(report.heat.finishedAt);
  const two = (n: number) => String(n).padStart(2, '0');
  const slug = report.heat.name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'heat';
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}-${slug}`;
}
