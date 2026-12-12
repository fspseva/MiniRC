// The 'state' every screen gets, the big screen and kiosks included: no driver ids from the origin system.

import type { RaceEngine } from '../engine.ts';

export function publicSnapshot(engine: RaceEngine) {
  const s = engine.snapshot();
  return s.config ? { ...s, config: { ...s.config, entries: s.config.entries.map(({ carId, driver }) => ({ carId, driver })) } } : s;
}
