// The two ways to order a heat, shared by the formats that let each heat choose (HeatFormat.orders).

import type { Standing } from '../types.ts';
import type { RunView } from './index.ts';

/** Most laps first; ties go to whoever got there first. */
export function byLaps(a: RunView, b: RunView): number {
  if (a.laps !== b.laps) return b.laps - a.laps;
  if (a.laps === 0) {
    // nobody completed a lap: first to open, then grid order
    const oa = a.crossings[0], ob = b.crossings[0];
    if (oa !== undefined && ob !== undefined) return oa - ob;
    if (oa !== undefined) return -1;
    if (ob !== undefined) return 1;
    return a.order - b.order;
  }
  return a.crossings.at(-1)! - b.crossings.at(-1)!;
}

/** Fastest single lap first; cars without one last, in grid order. */
export function byBestLap(a: RunView, b: RunView): number {
  const ba = a.bestLapMs, bb = b.bestLapMs;
  if (ba === null && bb === null) return a.order - b.order;
  if (ba === null) return 1;
  if (bb === null) return -1;
  return ba - bb;
}

export function lapsGap(run: RunView, leader: RunView): Standing['gap'] {
  if (run.laps === 0) return { kind: 'none' };
  if (leader.laps > run.laps) return { kind: 'laps', laps: leader.laps - run.laps };
  return { kind: 'time', ms: run.crossings[run.laps] - leader.crossings[run.laps] };
}

export function bestLapGap(run: RunView, leader: RunView): Standing['gap'] {
  if (run.bestLapMs === null || leader.bestLapMs === null) return { kind: 'none' };
  return { kind: 'time', ms: run.bestLapMs - leader.bestLapMs };
}
