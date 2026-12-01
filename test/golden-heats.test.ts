// Golden heats: fixed crossing sequences and the exact standings the engine gave for them.
// Guards behaviour while the engine changes shape. To record again (only when a change is intended):
//   GOLDEN_WRITE=1 node --test test/golden-heats.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { RaceEngine, COUNTDOWN_MS, defaultConfig } from '../src/engine.ts';
import type { Car, RaceConfig } from '../src/types.ts';

const FIXTURE = new URL('./fixtures/golden-heats.json', import.meta.url);
const cars: Car[] = [1, 2, 3, 4].map((i) => ({ id: String(i), tag: `T${i}`, name: `C${i}`, color: '#000000' }));

type Step = [at: number, what: string | number];   // [ms after green, tag | 'tick' | +1/-1 on car 1 | 'flag']

/** Deterministic pseudo-random lap times. */
function laps(seed: number, n: number, base: number, spread: number) {
  let x = seed;
  const out: number[] = [];
  for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) % 2 ** 31; out.push(base + (x % spread)); }
  return out;
}
function crossings(tag: string, start: number, times: number[]): Step[] {
  let t = start;
  const out: Step[] = [[t, tag]];
  for (const l of times) { t += l; out.push([t, tag]); }
  return out;
}

const SCENARIOS: { name: string; config: Partial<RaceConfig>; steps: Step[] }[] = [
  {
    name: 'race, time mode, 4 cars, runs past time-up',
    config: { kind: 'race', mode: 'time', durationMs: 40_000 },
    steps: [...crossings('T1', 500, laps(1, 8, 5800, 1200)), ...crossings('T2', 700, laps(2, 8, 6000, 1500)),
      ...crossings('T3', 900, laps(3, 7, 6300, 900)), ...crossings('T4', 1200, laps(4, 5, 7000, 2000))],
  },
  {
    name: 'race, laps mode, first to 5',
    config: { kind: 'race', mode: 'laps', laps: 5 },
    steps: [...crossings('T1', 400, laps(5, 6, 6000, 800)), ...crossings('T2', 600, laps(6, 6, 6100, 900)),
      ...crossings('T3', 800, laps(7, 6, 6500, 700))],
  },
  {
    name: 'qualify, best lap, one car never crosses',
    config: { kind: 'qualify', mode: 'time', durationMs: 30_000 },
    steps: [...crossings('T1', 500, laps(8, 5, 6000, 1500)), ...crossings('T2', 600, laps(9, 5, 5900, 1800)),
      ...crossings('T3', 800, laps(10, 4, 6200, 600))],
  },
  {
    name: 'race with a missed lap (simultaneous crossing) and manual fixes',
    config: { kind: 'race', mode: 'time', durationMs: 50_000 },
    steps: [
      ...crossings('T1', 500, [6000, 6000, 6000, 6000, 6000, 6000, 6000]),
      // T2 laps ~6.1 s; its crossing at ~18.8 s is lost while T1 crosses at 18.5 s
      ...crossings('T2', 500, [6100, 6100]).concat([[500 + 6100 * 4, 'T2'], [500 + 6100 * 5, 'T2'], [500 + 6100 * 6, 'T2']] as Step[]),
      ...crossings('T3', 900, [6400, 6400, 6400, 6400]),
      [20_000, 1], [21_000, -1], [22_000, 1],
    ],
  },
  {
    name: 'race, time mode, finishing times out (a car never completes its last lap)',
    config: { kind: 'race', mode: 'time', durationMs: 20_000, finishTimeoutMs: 5000 },
    steps: [...crossings('T1', 500, laps(11, 4, 6000, 500)), ...crossings('T2', 600, [6200, 6300]), [40_000, 'tick']],
  },
  {
    name: 'manual chequered flag mid-race',
    config: { kind: 'race', mode: 'laps', laps: 20 },
    steps: [...crossings('T1', 500, laps(12, 3, 6000, 500)), ...crossings('T2', 600, laps(13, 3, 6100, 500)), [19_000, 'flag']],
  },
];

function run(sc: (typeof SCENARIOS)[number]) {
  let now = 1_000_000;
  const eng = new RaceEngine(cars, { now: () => now });
  const entries = cars.map((c) => ({ carId: c.id, driver: `D${c.id}` }));
  eng.configure({ ...defaultConfig(entries), ...sc.config } as RaceConfig);
  eng.start();
  now += COUNTDOWN_MS;
  eng.tick();
  const green = now;
  const events: string[] = [];
  eng.on('lap', (e) => events.push(`lap ${e.carId}#${e.lap} ${e.lapMs}${e.personalBest ? ' pb' : ''}${e.raceBest ? ' rb' : ''}${e.finished ? ' fin' : ''}`));
  eng.on('inferred', (e) => events.push(`inferred ${e.carId} +${e.count}`));
  eng.on('change', (why) => { if (!['lap', 'open'].includes(why)) events.push(`change ${why}`); });
  const steps = [...sc.steps].sort((a, b) => a[0] - b[0]);
  for (const [at, what] of steps) {
    now = green + at;
    eng.tick();
    if (what === 'tick') continue;
    if (what === 'flag') eng.flag();
    else if (typeof what === 'number') eng.adjust('1', what as 1 | -1);
    else eng.passing({ tag: what, t: green + at });
  }
  const snap = eng.snapshot();
  return {
    phase: snap.phase,
    leaderLaps: snap.leaderLaps,
    remainingMs: snap.remainingMs,
    raceBest: snap.raceBest,
    standings: snap.standings,
    events,
  };
}

const results = Object.fromEntries(SCENARIOS.map((sc) => [sc.name, run(sc)]));

if (process.env.GOLDEN_WRITE) {
  writeFileSync(FIXTURE, JSON.stringify(results, null, 2) + '\n');
  console.log('golden heats written');
} else {
  const golden = JSON.parse(readFileSync(FIXTURE, 'utf8'));
  for (const sc of SCENARIOS) {
    test(`golden: ${sc.name}`, () => assert.deepEqual(results[sc.name], golden[sc.name]));
  }
}
