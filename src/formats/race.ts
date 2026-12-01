// Race: most laps wins (time mode) or first to N laps (laps mode). Ties go to whoever got there first.

import type { HeatFormat } from './index.ts';
import { minutes } from './index.ts';

export const race: HeatFormat = {
  id: 'race',
  label: 'Race',
  tag: '',
  modes: ['time', 'laps'],

  rank(runs) {
    return [...runs].sort((a, b) => {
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
    });
  },

  gap(run, leader) {
    if (run.laps === 0) return { kind: 'none' };
    if (leader.laps > run.laps) return { kind: 'laps', laps: leader.laps - run.laps };
    return { kind: 'time', ms: run.crossings[run.laps] - leader.crossings[run.laps] };
  },

  display(cfg) {
    const time = cfg.mode === 'time';
    return {
      title: `Race · ${time ? `${minutes(cfg)} min` : `${cfg.laps} laps`}`,
      gridTitle: 'On the grid',
      goal: time ? `${minutes(cfg)} MIN` : `${cfg.laps} LAPS`,
      goalNote: time ? 'most laps wins' : 'first to finish',
      clock: time ? 'countdown' : 'laps',
      showLaps: true,
      highlightRaceBest: true,
    };
  },
};
