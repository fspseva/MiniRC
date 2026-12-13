// Race: most laps wins (time mode) or first to N laps (laps mode). Ties go to whoever got there first.
// A heat can be ordered by fastest lap instead (RaceConfig.rankBy).

import type { HeatFormat } from './index.ts';
import { minutes } from './index.ts';
import { byBestLap, byLaps, bestLapGap, lapsGap } from './order.ts';

export const race: HeatFormat = {
  id: 'race',
  label: 'Race',
  tag: '',
  modes: ['time', 'laps'],
  orders: ['laps', 'bestLap'],

  rank(runs, rankBy) {
    return [...runs].sort(rankBy === 'bestLap' ? byBestLap : byLaps);
  },

  gap(run, leader, rankBy) {
    return rankBy === 'bestLap' ? bestLapGap(run, leader) : lapsGap(run, leader);
  },

  display(cfg) {
    const time = cfg.mode === 'time';
    const best = cfg.rankBy === 'bestLap';
    return {
      title: time ? `${minutes(cfg)} min race` : `${cfg.laps} lap race`,
      gridTitle: 'On the grid',
      goal: time ? `${minutes(cfg)} MIN` : `${cfg.laps} LAPS`,
      goalNote: best ? 'best lap wins' : time ? 'most laps wins' : 'first to finish',
      clock: time ? 'countdown' : 'laps',
      showLaps: true,
      highlightRaceBest: !best,
    };
  },
};
