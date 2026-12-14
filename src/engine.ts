// Race engine: a pure state machine. Knows nothing about serial, network or screens.
// The clock is injected for tests. How cars are ranked comes from the heat's format (src/formats/).

import { EventEmitter } from 'node:events';
import type { Car, Entry, LapEvent, NextHeat, Passing, Phase, RaceConfig, Snapshot, Standing } from './types.ts';
import { FORMATS, type HeatFormat, type RunView } from './formats/index.ts';

export const COUNTDOWN_MS = 3000;
/** Two reads closer than this are the same pass (ignored without a log line). */
const SAME_PASS_MS = 1000;

export const defaultConfig = (entries: Entry[] = []): RaceConfig => ({
  heatName: 'Heat 1',
  kind: 'race',
  mode: 'time',
  durationMs: 5 * 60_000,
  laps: 20,
  entries,
  minLapMs: 3000,
  firstCrossingStarts: true,
  finishTimeoutMs: 20_000,
  autoFillMissed: true,
  missedTolerance: 0.15,
});

/** How each crossing was recorded: read by the device, inferred (missed lap) or operator button. */
export type CrossingKind = 'real' | 'inferred' | 'manual';

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

interface CarRun {
  entry: Entry;
  car: Car;
  /** Absolute timestamps of the crossings that count. crossings[0] = opening of lap 1. */
  crossings: number[];
  kinds: CrossingKind[];
  finished: boolean;
  order: number; // grid order, tie-break before the start
}

export class RaceEngine extends EventEmitter {
  phase: Phase = 'idle';
  config: RaceConfig | null = null;
  cars: Car[];
  screenOverride: string | null = null;
  nextHeat: NextHeat | null = null;

  private runs = new Map<string, CarRun>(); // by carId
  private countdownEndsAt: number | null = null;
  private greenAt: number | null = null;
  private finishingAt: number | null = null;
  private finishedAt: number | null = null;
  private now: () => number;
  private formats: Record<string, HeatFormat>;

  /** formats: the race formats this engine accepts (default: all of src/formats). */
  constructor(cars: Car[], opts: { now?: () => number; formats?: Record<string, HeatFormat> } = {}) {
    super();
    this.cars = cars;
    this.now = opts.now ?? Date.now;
    this.formats = opts.formats ?? FORMATS;
  }

  private format(): HeatFormat {
    return this.formats[this.config?.kind ?? 'race'] ?? FORMATS.race;
  }

  // ---------- operator commands ----------

  configure(config: RaceConfig) {
    if (this.phase === 'countdown' || this.phase === 'running' || this.phase === 'finishing') {
      throw new Error('Race in progress: abort before reconfiguring.');
    }
    const format = this.formats[config.kind];
    if (!format) throw new Error(`Unknown race format: ${config.kind}`);
    if (!format.modes.includes(config.mode)) config = { ...config, mode: format.modes[0] };
    config = { ...config, rankBy: format.orders?.includes(config.rankBy!) ? config.rankBy : format.orders?.[0] };
    const carIds = new Set(this.cars.map((c) => c.id));
    for (const e of config.entries) {
      if (!carIds.has(e.carId)) throw new Error(`Unknown car: ${e.carId}`);
    }
    const used = new Set<string>();
    for (const e of config.entries) {
      if (used.has(e.carId)) throw new Error(`Car ${this.cars.find((c) => c.id === e.carId)?.number ?? e.carId} assigned to two drivers.`);
      used.add(e.carId);
    }
    this.config = config;
    this.resetRuns();
    this.phase = 'grid';
    this.changed('configure');
  }

  start() {
    if (this.phase !== 'grid' || !this.config) throw new Error('Set up the grid before starting.');
    if (this.config.entries.length === 0) throw new Error('No drivers on the grid.');
    this.phase = 'countdown';
    this.countdownEndsAt = this.now() + COUNTDOWN_MS;
    this.changed('countdown');
  }

  /** Manual chequered flag: ends the race immediately. */
  flag() {
    if (this.phase === 'running' || this.phase === 'finishing' || this.phase === 'countdown') this.finish('flag');
  }

  /** Aborts and returns to the grid with the same drivers. */
  abort() {
    if (!this.config) return;
    this.resetRuns();
    this.phase = 'grid';
    this.emit('stopSource');
    this.changed('abort');
  }

  reset() {
    this.config = null;
    this.runs.clear();
    this.phase = 'idle';
    this.emit('stopSource');
    this.changed('reset');
  }

  /** Manual correction: +1 adds a crossing now; -1 removes the last one. */
  adjust(carId: string, delta: 1 | -1) {
    const run = this.runs.get(carId);
    if (!run || this.greenAt === null) return;
    if (delta === 1) {
      this.countCrossing(run, this.now(), true);
    } else if (run.crossings.length > 0) {
      run.crossings.pop();
      run.kinds.pop();
      if (run.finished) run.finished = false;
      this.changed('adjust');
    }
  }

  /** Undoes the most recent inferred lap (the operator saw it was not a missed lap). */
  removeInferred(carId: string) {
    const run = this.runs.get(carId);
    if (!run) return;
    const i = run.kinds.lastIndexOf('inferred');
    if (i < 0) return;
    run.crossings.splice(i, 1);
    run.kinds.splice(i, 1);
    this.changed('remove-inferred');
  }

  // ---------- source input ----------

  passing(p: Passing) {
    if (this.phase !== 'running' && this.phase !== 'finishing') return;
    const car = this.cars.find((c) => c.tag === p.tag);
    if (!car) {
      this.emit('log', `Unknown tag: ${p.tag}`);
      return;
    }
    const run = this.runs.get(car.id);
    if (!run) {
      this.emit('log', `Car ${car.number ?? car.id} crossed but is not on the grid.`);
      return;
    }
    this.countCrossing(run, p.t, false);
  }

  private countCrossing(run: CarRun, t: number, manual: boolean) {
    const cfg = this.config!;
    if (run.finished) return;
    const last = run.crossings.at(-1);
    if (!manual && last !== undefined && t - last < cfg.minLapMs) {
      // faster than the track's minimum lap: reverse, crash or car stopped on the loop.
      // Under 1 s it's the same pass read twice, not worth a log line.
      if (t - last >= SAME_PASS_MS) {
        this.emit('log', `read ignored: car ${run.car.number ?? run.car.id}, ${((t - last) / 1000).toFixed(1)} s (track minimum ${(cfg.minLapMs / 1000).toFixed(1)} s)`);
      }
      return;
    }
    if (run.crossings.length === 0 && !cfg.firstCrossingStarts) {
      run.crossings.push(this.greenAt!);
      run.kinds.push('real');
    }

    const prevBest = this.bestLap(run);
    const prevRaceBest = this.raceBest();
    if (!manual) this.fillMissed(run, t);
    run.crossings.push(t);
    run.kinds.push(manual ? 'manual' : 'real');
    const laps = this.lapCount(run);

    if (laps === 0) {
      this.changed('open');
      return;
    }

    if (this.phase === 'finishing') run.finished = true;
    else if (cfg.mode === 'laps' && laps >= cfg.laps) {
      run.finished = true;
      this.enterFinishing();
    }

    const lapMs = t - run.crossings.at(-2)!;
    const reliable = run.kinds.at(-1) === 'real' && run.kinds.at(-2) === 'real';
    const ev: LapEvent = {
      carId: run.car.id,
      driver: run.entry.driver,
      lap: laps,
      lapMs,
      personalBest: reliable && (prevBest === null || lapMs < prevBest),
      raceBest: reliable && (prevRaceBest === null || lapMs < prevRaceBest.ms),
      finished: run.finished,
    };
    this.emit('lap', ev);
    if (this.allDone()) this.finish('all-finished');
    else this.changed('lap');
  }

  /**
   * Missed lap: the device reads at most one transponder at a time, so when two cars cross together
   * one of them (sometimes both) is not read. Infers the missing crossing when:
   *   1. the gap since the last crossing equals 2 or 3 of the car's typical laps (± tolerance), and
   *   2. another car was read crossing the line near the estimated moment (the "collision").
   * Without signal 2, it only infers if the gap is nearly exact (±6%) and the car has its own history.
   * A slow lap (spin, crash) rarely meets both conditions.
   */
  private fillMissed(run: CarRun, t: number) {
    const cfg = this.config!;
    if (!cfg.autoFillMissed) return;
    const last = run.crossings.at(-1);
    const ref = this.referenceLap(run);
    if (last === undefined || ref === null) return;
    const gap = t - last;
    const k = Math.round(gap / ref);
    if (k < 2 || k > 3) return;
    if (Math.abs(gap / k - ref) > ref * cfg.missedTolerance) return;
    const missing = Array.from({ length: k - 1 }, (_, j) => Math.round(last + (gap * (j + 1)) / k));
    const window = Math.max(800, ref * 0.12);
    const corroborated = missing.every((tm) => this.otherCrossingNear(run, tm, window));
    const ownHistory = this.lapTimes(run, true).length >= 3;
    const exact = Math.abs(gap / k - ref) <= ref * 0.06;
    if (!corroborated && !(ownHistory && exact)) return;

    let add = k - 1;
    if (cfg.mode === 'laps') add = Math.min(add, Math.max(0, cfg.laps - this.lapCount(run) - 1));
    for (let j = 0; j < add; j++) {
      run.crossings.push(missing[j]);
      run.kinds.push('inferred');
    }
    if (add > 0) {
      this.emit('inferred', { carId: run.car.id, driver: run.entry.driver, count: add });
      this.emit('log', `Missed lap inferred: car ${run.car.number ?? run.car.id} (${run.entry.driver}) +${add}`);
    }
  }

  /** Was any other car read crossing the line near t? */
  private otherCrossingNear(run: CarRun, t: number, window: number) {
    for (const r of this.runs.values()) {
      if (r === run) continue;
      for (let i = r.crossings.length - 1; i >= 0; i--) {
        const d = r.crossings[i] - t;
        if (Math.abs(d) <= window && r.kinds[i] === 'real') return true;
        if (d < -window) break;
      }
    }
    return false;
  }

  /** Typical lap: median of the car's reliable laps; without history, the overall median. */
  private referenceLap(run: CarRun): number | null {
    const own = this.lapTimes(run, true);
    if (own.length >= 2) return median(own);
    const all = [...this.runs.values()].flatMap((r) => this.lapTimes(r, true));
    return all.length >= 3 ? median(all) : null;
  }

  /** Called periodically (e.g. every 100 ms). */
  tick() {
    const now = this.now();
    if (this.phase === 'countdown' && this.countdownEndsAt !== null && now >= this.countdownEndsAt) {
      this.phase = 'running';
      this.greenAt = this.countdownEndsAt;
      this.emit('startSource');
      this.changed('green');
      return;
    }
    if (this.phase === 'running' && this.config!.mode === 'time' && now - this.greenAt! >= this.config!.durationMs) {
      this.enterFinishing();
      if (this.allDone()) this.finish('all-finished');
      else this.changed('time-up');
      return;
    }
    if (this.phase === 'finishing' && now - this.finishingAt! >= this.config!.finishTimeoutMs) {
      this.finish('timeout');
    }
  }

  private finish(reason: string) {
    this.phase = 'finished';
    this.finishedAt = this.now();
    this.emit('stopSource');
    this.changed(reason);
    this.emit('finished', this.snapshot());
  }

  // ---------- queries ----------

  private resetRuns() {
    this.runs.clear();
    this.countdownEndsAt = null;
    this.greenAt = null;
    this.finishingAt = null;
    this.finishedAt = null;
    this.config?.entries.forEach((entry, i) => {
      const car = this.cars.find((c) => c.id === entry.carId)!;
      this.runs.set(car.id, { entry, car, crossings: [], kinds: [], finished: false, order: i });
    });
  }

  private lapCount(r: CarRun) {
    return Math.max(0, r.crossings.length - 1);
  }

  /** reliableOnly: only laps between two crossings actually read (no inferred or manual ones). */
  private lapTimes(r: CarRun, reliableOnly = false) {
    const out: number[] = [];
    for (let i = 1; i < r.crossings.length; i++) {
      if (reliableOnly && (r.kinds[i] !== 'real' || r.kinds[i - 1] !== 'real')) continue;
      out.push(r.crossings[i] - r.crossings[i - 1]);
    }
    return out;
  }

  private bestLap(r: CarRun): number | null {
    const l = this.lapTimes(r, true);
    return l.length ? Math.min(...l) : null;
  }

  private raceBest() {
    let best: { carId: string; driver: string; ms: number } | null = null;
    for (const r of this.runs.values()) {
      const b = this.bestLap(r);
      if (b !== null && (best === null || b < best.ms)) best = { carId: r.car.id, driver: r.entry.driver, ms: b };
    }
    return best;
  }

  private enterFinishing() {
    this.phase = 'finishing';
    this.finishingAt = this.now();
    // Cars that never crossed the line have no lap to complete.
    for (const r of this.runs.values()) if (r.crossings.length === 0) r.finished = true;
  }

  private allDone() {
    return [...this.runs.values()].every((r) => r.finished);
  }

  standings(): Standing[] {
    const format = this.format();
    const views = new Map<RunView, CarRun>();
    for (const r of this.runs.values()) {
      views.set({ carId: r.car.id, order: r.order, laps: this.lapCount(r), crossings: r.crossings, bestLapMs: this.bestLap(r) }, r);
    }
    const sorted = format.rank([...views.keys()], this.config?.rankBy);

    const rb = this.raceBest();
    const leader = sorted[0];
    return sorted.map((v, i): Standing => {
      const r = views.get(v)!;
      const laps = v.laps;
      const times = this.lapTimes(r);
      const className = r.entry.className || r.car.className;
      const gap: Standing['gap'] = i === 0 ? { kind: 'leader' } : format.gap(v, leader, this.config?.rankBy);
      return {
        pos: i + 1,
        carId: r.car.id,
        driver: r.entry.driver,
        carName: r.car.name,
        ...(r.car.number && r.car.number !== r.car.id && { carNumber: r.car.number }),
        color: r.car.color,
        color2: r.car.color2 ?? null,
        ...(className && { className }),
        laps,
        lastLapMs: times.at(-1) ?? null,
        bestLapMs: this.bestLap(r),
        totalMs: laps > 0 && this.greenAt !== null ? r.crossings.at(-1)! - this.greenAt : null,
        gap,
        finished: r.finished,
        started: r.crossings.length > 0,
        hasRaceBest: rb?.carId === r.car.id,
        inferredLaps: r.kinds.filter((k) => k === 'inferred').length,
        manualLaps: r.kinds.filter((k) => k === 'manual').length,
      };
    });
  }

  snapshot(): Snapshot {
    const now = this.now();
    const cfg = this.config;
    const end = this.finishedAt ?? now;
    const elapsedMs = this.greenAt !== null ? Math.max(0, end - this.greenAt) : 0;
    const standings = this.standings();
    return {
      phase: this.phase,
      serverNow: now,
      config: cfg,
      cars: this.cars,
      countdownEndsAt: this.countdownEndsAt,
      greenAt: this.greenAt,
      elapsedMs,
      remainingMs: cfg?.mode === 'time' ? Math.max(0, cfg.durationMs - elapsedMs) : null,
      // the most laps of any car: with a best-lap order, first place may not be the one furthest ahead
      leaderLaps: Math.max(0, ...standings.map((s) => s.laps)),
      standings,
      display: cfg ? this.format().display(cfg) : null,
      raceBest: this.raceBest(),
      screenOverride: this.screenOverride,
      nextHeat: this.nextHeat,
    };
  }

  private changed(reason: string) {
    this.emit('change', reason);
  }
}
