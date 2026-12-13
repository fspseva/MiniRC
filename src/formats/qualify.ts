// Qualify, within a time limit: best lap wins, or most laps (RaceConfig.rankBy).

import type { HeatFormat } from './index.ts';
import { minutes } from './index.ts';
import { byBestLap, byLaps, bestLapGap, lapsGap } from './order.ts';

export const qualify: HeatFormat = {
  id: 'qualify',
  label: 'Qualify',
  tag: 'qualify',
  modes: ['time'],
  orders: ['bestLap', 'laps'],

  rank(runs, rankBy) {
    return [...runs].sort(rankBy === 'laps' ? byLaps : byBestLap);
  },

  gap(run, leader, rankBy) {
    return rankBy === 'laps' ? lapsGap(run, leader) : bestLapGap(run, leader);
  },

  display(cfg) {
    const laps = cfg.rankBy === 'laps';
    return {
      title: laps ? 'Qualify on most laps' : 'Qualify on best lap',
      gridTitle: 'Qualify on the grid',
      goal: `${minutes(cfg)} MIN`,
      goalNote: laps ? 'most laps wins' : 'best lap wins',
      clock: 'countdown',
      showLaps: laps,
      highlightRaceBest: laps,
    };
  },
};
