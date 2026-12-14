// Shared types for MiniRC.

import type { FormatDisplay } from './formats/index.ts';

/** One crossing of the line, from any source (simulator, serial, replay). */
export interface Passing {
  /** Transponder id — the transponder belongs to the car, not the driver. */
  tag: string;
  /** Crossing time in ms (host clock, Date.now()). */
  t: number;
  /** Raw bytes behind the crossing, in hex (real sources only). */
  raw?: string;
}

/** Swappable crossing source. Registered in src/sources/index.ts. */
export interface PassingSource {
  readonly name: string;
  /** Called when the race goes green. Real sources may ignore it. */
  start(): void;
  /** Called when the race ends or is aborted. */
  stop(): void;
  on(event: 'passing', listener: (p: Passing) => void): this;
  on(event: 'log', listener: (msg: string) => void): this;

  // Optional capabilities. The server uses whichever the source has.
  /** Connect to the device (called once at startup; again on retries if the plugin has keepTrying). */
  open?(): Promise<void>;
  /** Release the device (called on exit). */
  close?(): Promise<void>;
  /** Whether the device is connected right now (needed for keepTrying). */
  readonly isOpen?: boolean;
  /** Transponders of the cars in the heat that is starting (sources that generate crossings). */
  setTags?(tags: string[]): void;
  /** No hardware: pretend a new transponder crossed the line, to register a car. */
  simulateRegistration?(): void;
}

/** A car in the fleet (edited in the operator screen). */
export interface Car {
  id: string;     // "1", "2", …
  /** The number painted on the car. Starts as the id; editable, and two cars may share one. */
  number?: string;
  tag: string;    // transponder id ('' = none)
  name: string;   // "Red"
  color: string;  // identification colour on screen
  /** Second livery colour, for two-colour cars (shown cut horizontally: top half, bottom half). */
  color2?: string | null;
  /** false = left out of racing (not offered for heats). Missing = in. */
  racing?: boolean;
  /** Racing class ("Mini-Z", "Stock"…); cars of one class race together by default. */
  className?: string;
}

/** A driver in a heat, assigned to a car. */
export interface Entry {
  carId: string;
  driver: string;
  /** For a driver from the roster: their id in the origin system (RegistrationNumber). Not sent to screens. */
  driverId?: string;
  /** The roster class this heat counts for. */
  className?: string;
}

export type RaceMode = 'time' | 'laps';

/** What decides the order of a heat: number of laps, or the fastest single lap. */
export type RankBy = 'laps' | 'bestLap';

export interface RaceConfig {
  heatName: string;          // "Heat 3"
  /** Race format id (src/formats): 'race', 'qualify', … */
  kind: string;
  mode: RaceMode;
  /** Order of the cars, for formats that offer a choice; left out = the format's (or club's) default. */
  rankBy?: RankBy;
  durationMs: number;        // time mode
  laps: number;              // laps mode
  entries: Entry[];
  /** Shortest accepted lap (double-read filter). */
  minLapMs: number;
  /** First crossing only opens lap 1 (cars start behind the line). */
  firstCrossingStarts: boolean;
  /** After the chequered flag, how long to wait for the others to finish their lap. */
  finishTimeoutMs: number;
  /** Infer missed laps (simultaneous crossings) from the car's pace. */
  autoFillMissed: boolean;
  /** Inference tolerance: 0.2 = each inferred lap within ±20% of the typical lap. */
  missedTolerance: number;
}

export type Phase = 'idle' | 'grid' | 'countdown' | 'running' | 'finishing' | 'finished';

export interface Standing {
  pos: number;
  carId: string;
  driver: string;
  /** The car's number; left out when it is the same as carId. */
  carNumber?: string;
  carName: string;
  color: string;
  color2: string | null;
  /** The driver's class: the roster class the heat counts for, else their car's. */
  className?: string;
  laps: number;
  lastLapMs: number | null;
  bestLapMs: number | null;
  totalMs: number | null;
  gap: { kind: 'leader' } | { kind: 'time'; ms: number } | { kind: 'laps'; laps: number } | { kind: 'none' };
  finished: boolean;
  started: boolean;
  hasRaceBest: boolean;
  inferredLaps: number;
  manualLaps: number;
}

export interface Snapshot {
  phase: Phase;
  serverNow: number;
  config: RaceConfig | null;
  cars: Car[];
  countdownEndsAt: number | null;
  greenAt: number | null;
  elapsedMs: number;
  remainingMs: number | null;   // time mode
  leaderLaps: number;
  standings: Standing[];
  /** How screens show this heat (from its format); null when idle. */
  display: FormatDisplay | null;
  raceBest: { carId: string; driver: string; ms: number } | null;
  screenOverride: string | null;
  /** Heat being set up in the operator (shown small on the big screen). */
  nextHeat: NextHeat | null;
}

export interface NextHeat {
  heatName: string;
  entries: { carId: string; driver: string; className?: string }[];
}

export interface LapEvent {
  carId: string;
  driver: string;
  lap: number;
  lapMs: number;
  personalBest: boolean;
  raceBest: boolean;
  finished: boolean;
}
