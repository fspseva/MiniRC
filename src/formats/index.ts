// Race formats: what makes a heat type different (how cars are ranked, the gap, how it's shown).
//
// The engine does everything formats share: crossings, the minimum-lap filter, missed-lap inference,
// manual ±1, countdown, time-up (time mode), first-to-N (laps mode) and the finishing lap.
// A format only decides the order, the gap and the labels.
//
// To add one: write a HeatFormat (see race.ts) and add it to FORMATS. Its id is RaceConfig.kind.
// minirc.config.json "formats": ["race", "qualify", …] picks which ones the Operator offers (default: all).

import type { RaceConfig, RaceMode, Standing } from '../types.ts';
import { race } from './race.ts';
import { qualify } from './qualify.ts';

/** A car's heat, read-only, as formats see it. */
export interface RunView {
  carId: string;
  /** Grid position (0 = first), for tie-breaks before anyone has crossed. */
  order: number;
  /** Completed laps. */
  laps: number;
  /** Absolute times of the crossings that count; crossings[0] opens lap 1. */
  crossings: readonly number[];
  /** Best lap between two crossings actually read (inferred and manual laps never count). */
  bestLapMs: number | null;
}

export type Gap = Standing['gap'];

/** How screens show a heat of this format. Plain data: screens never check the format id. */
export interface FormatDisplay {
  /** Live screen heading, e.g. "Race · 5 min". */
  title: string;
  /** Grid screen heading, e.g. "On the grid". */
  gridTitle: string;
  /** Grid screen goal, big and small: "5 MIN" + "most laps wins". */
  goal: string;
  goalNote: string;
  /** Clock: time left, or leader's lap / total. */
  clock: 'countdown' | 'laps';
  /** Show the lap count on the podium. */
  showLaps: boolean;
  /** Mark the race's best lap on the podium. */
  highlightRaceBest: boolean;
}

export interface HeatFormat {
  id: string;
  /** Shown in the Operator ("Race", "Qualify"). */
  label: string;
  /** Short word on results and result images ('' = none). */
  tag: string;
  /** End modes it supports; the first is used when the Operator sends another one. */
  modes: RaceMode[];
  /** Order of the cars, first place first. Must not change the array it gets. */
  rank(runs: RunView[]): RunView[];
  /** Gap of a car to the leader (the leader itself is never asked). */
  gap(run: RunView, leader: RunView): Gap;
  display(cfg: RaceConfig): FormatDisplay;
}

export const FORMATS: Record<string, HeatFormat> = Object.fromEntries([race, qualify].map((f) => [f.id, f]));

/** Minutes of a time-mode heat, as screens show them. */
export const minutes = (cfg: RaceConfig) => Math.round(cfg.durationMs / 60000);
