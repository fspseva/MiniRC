// Simulator: cars lapping with realistic mini RC times on a 2.7 × 2.1 m track.
// Also reproduces the device's limitation: two cars crossing together miss the lap.

import { EventEmitter } from 'node:events';
import type { PassingSource } from '../types.ts';

interface SimCar {
  tag: string;
  pace: number;     // driver's "clean" lap time in ms
  nextAt: number;   // next crossing (Date.now())
}

export interface SimulatorOptions {
  tags: string[];
  minLapMs?: number;      // 6000
  maxLapMs?: number;      // 9000
  mistakeChance?: number; // crash/spin: +2–5 s
  collisionMs?: number;   // simultaneous-crossing window (lap is missed)
}

export class SimulatorSource extends EventEmitter implements PassingSource {
  readonly name = 'simulator';
  private cars: SimCar[] = [];
  private timer: NodeJS.Timeout | null = null;
  private opts: Required<SimulatorOptions>;

  constructor(opts: SimulatorOptions) {
    super();
    this.opts = { minLapMs: 6000, maxLapMs: 9000, mistakeChance: 0.06, collisionMs: 40, ...opts };
  }

  /** A single one-off crossing (car registration without a device). */
  emitOnce(tag: string) {
    this.emit('passing', { tag, t: Date.now() });
  }

  /** Registering a car without hardware: a new made-up transponder crosses the line after 1.5 s. */
  simulateRegistration() {
    const fake = 'SIM' + Math.random().toString(16).slice(2, 7).toUpperCase();
    setTimeout(() => this.emitOnce(fake), 1500);
  }

  setTags(tags: string[]) {
    this.opts.tags = tags;
  }

  start() {
    this.stop();
    const now = Date.now();
    const { minLapMs, maxLapMs } = this.opts;
    this.cars = this.opts.tags.map((tag) => ({
      tag,
      pace: minLapMs + 300 + Math.random() * (maxLapMs - minLapMs - 1500),
      nextAt: now + 400 + Math.random() * 1400, // crosses the line right after the green
    }));
    this.timer = setInterval(() => this.step(), 10);
    this.emit('log', `simulator: ${this.cars.length} cars on track`);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private lapTime(c: SimCar) {
    const { minLapMs, maxLapMs, mistakeChance } = this.opts;
    let t = c.pace + (Math.random() - 0.5) * 900;
    if (Math.random() < mistakeChance) t += 2000 + Math.random() * 3000;
    return Math.max(minLapMs, Math.min(maxLapMs + 5000, t));
  }

  private step() {
    const now = Date.now();
    const due = this.cars.filter((c) => c.nextAt <= now);
    if (due.length === 0) return;

    // Like the device: on a simultaneous crossing it reads at most one car (sometimes none).
    const handled = new Set<SimCar>();
    for (const c of due) {
      if (handled.has(c)) continue;
      const group = this.cars.filter((o) => o === c || Math.abs(o.nextAt - c.nextAt) < this.opts.collisionMs);
      group.forEach((g) => handled.add(g));
      if (group.length === 1) {
        this.emit('passing', { tag: c.tag, t: Math.round(c.nextAt) });
        continue;
      }
      const winner = Math.random() < 0.75 ? group[Math.floor(Math.random() * group.length)] : null;
      for (const g of group) {
        if (g === winner) this.emit('passing', { tag: g.tag, t: Math.round(g.nextAt) });
        else this.emit('log', `simulator: simultaneous crossing, ${g.tag} was not read`);
      }
    }
    for (const c of handled) c.nextAt += this.lapTime(c);
  }
}
