// Qualify: best lap wins, within a time limit. Cars without a lap rank last, in grid order.

import type { HeatFormat } from './index.ts';
import { minutes } from './index.ts';

export const qualify: HeatFormat = {
  id: 'qualify',
  label: 'Qualify',
  tag: 'qualify',
  modes: ['time'],

  rank(runs) {
    return [...runs].sort((a, b) => {
      const ba = a.bestLapMs, bb = b.bestLapMs;
      if (ba === null && bb === null) return a.order - b.order;
      if (ba === null) return 1;
      if (bb === null) return -1;
      return ba - bb;
    });
  },

  gap(run, leader) {
    if (run.bestLapMs === null || leader.bestLapMs === null) return { kind: 'none' };
    return { kind: 'time', ms: run.bestLapMs - leader.bestLapMs };
  },

  display(cfg) {
    return {
      title: 'Qualify · best lap',
      gridTitle: 'Qualify · on the grid',
      goal: `${minutes(cfg)} MIN`,
      goalNote: 'best lap wins',
      clock: 'countdown',
      showLaps: false,
      highlightRaceBest: false,
    };
  },
};
