import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RaceEngine, COUNTDOWN_MS, defaultConfig } from '../src/engine.ts';
import type { Car } from '../src/types.ts';

const cars: Car[] = [
  { id: '1', tag: 'T1', name: 'A', color: '#f00' },
  { id: '2', tag: 'T2', name: 'B', color: '#0f0' },
  { id: '3', tag: 'T3', name: 'C', color: '#00f' },
];

function setup(over: Partial<ReturnType<typeof defaultConfig>> = {}) {
  let now = 1_000_000;
  const clock = { get: () => now, set: (t: number) => { now = t; } };
  const eng = new RaceEngine(cars, { now: clock.get });
  eng.configure({
    ...defaultConfig([
      { carId: '1', driver: 'Ana' },
      { carId: '2', driver: 'Bruno' },
    ]),
    durationMs: 60_000,
    ...over,
  });
  eng.start();
  now += COUNTDOWN_MS;
  eng.tick();
  const green = now;
  const pass = (tag: string, at: number) => {
    now = green + at;
    eng.tick();
    eng.passing({ tag, t: green + at });
  };
  const advance = (at: number) => { now = green + at; eng.tick(); };
  return { eng, pass, advance, green };
}

test('start: countdown leads to green', () => {
  const { eng } = setup();
  assert.equal(eng.phase, 'running');
});

test('first crossing only opens the lap; laps count from there', () => {
  const { eng, pass } = setup();
  pass('T1', 1000);
  assert.equal(eng.standings()[0].laps, 0);
  pass('T1', 8000);
  pass('T1', 14500);
  const s = eng.standings().find((x) => x.carId === '1')!;
  assert.equal(s.laps, 2);
  assert.equal(s.lastLapMs, 6500);
  assert.equal(s.bestLapMs, 6500);
});

test('minimum lap filter drops double reads', () => {
  const { eng, pass } = setup();
  pass('T1', 1000);
  pass('T1', 1200);
  pass('T1', 8000);
  assert.equal(eng.standings()[0].laps, 1);
});

test('logs a read ignored by the track minimum', () => {
  const { eng, pass } = setup();
  const logs: string[] = [];
  eng.on('log', (m: string) => logs.push(m));
  pass('T1', 1000);
  pass('T1', 3500);
  assert.deepEqual(logs.filter((l) => l.startsWith('read ignored')), ['read ignored: car 1, 2.5 s (track minimum 3.0 s)']);
  assert.equal(eng.standings().find((s) => s.carId === '1')!.laps, 0);
});

test('same-pass double read is ignored silently', () => {
  const { eng, pass } = setup();
  const logs: string[] = [];
  eng.on('log', (m: string) => logs.push(m));
  pass('T1', 1000);
  pass('T1', 1600);
  assert.equal(logs.filter((l) => l.startsWith('read ignored')).length, 0);
});

test('ranking by laps and gap on the same lap count', () => {
  const { eng, pass } = setup();
  pass('T1', 500); pass('T2', 900);
  pass('T1', 7500); pass('T2', 8100);
  const [a, b] = eng.standings();
  assert.equal(a.driver, 'Ana');
  assert.deepEqual(b.gap, { kind: 'time', ms: 600 });
  pass('T1', 14000);
  assert.deepEqual(eng.standings()[1].gap, { kind: 'laps', laps: 1 });
});

test('time mode: at zero, each car completes its current lap', () => {
  const { eng, pass, advance } = setup();
  pass('T1', 500); pass('T2', 900);
  pass('T1', 55000); pass('T2', 58000);
  advance(60000);
  assert.equal(eng.phase, 'finishing');
  pass('T1', 62000);
  assert.equal(eng.phase, 'finishing');
  pass('T1', 69000); // already finished: ignored
  assert.equal(eng.standings().find((s) => s.carId === '1')!.laps, 2);
  pass('T2', 64000);
  assert.equal(eng.phase, 'finished');
});

test('time mode: timeout ends the race if someone stopped on track', () => {
  const { eng, pass, advance } = setup();
  pass('T1', 500); pass('T2', 900);
  advance(60000);
  pass('T1', 61000);
  advance(60000 + 20000);
  assert.equal(eng.phase, 'finished');
});

test('laps mode: winner completes N laps, others finish their lap', () => {
  const { eng, pass } = setup({ mode: 'laps', laps: 2 });
  pass('T1', 500); pass('T2', 900);
  pass('T1', 7500); pass('T2', 8000);
  pass('T1', 14500);
  assert.equal(eng.phase, 'finishing');
  pass('T2', 15500);
  assert.equal(eng.phase, 'finished');
  const [a, b] = eng.standings();
  assert.equal(a.driver, 'Ana');
  assert.equal(b.laps, 2);
});

test('manual correction +1 / -1', () => {
  const { eng, pass, advance } = setup();
  pass('T1', 500);
  pass('T1', 7500);
  advance(14600);
  eng.adjust('1', 1); // lap missed due to simultaneous crossing
  assert.equal(eng.standings()[0].laps, 2);
  eng.adjust('1', -1);
  assert.equal(eng.standings()[0].laps, 1);
});

test('unknown tag and car not on the grid do not break anything', () => {
  const { eng, pass } = setup();
  pass('XX', 1000);
  pass('T3', 1000);
  assert.equal(eng.standings().length, 2);
});

test('qualify sorts by best lap', () => {
  const { eng, pass } = setup({ kind: 'qualify' });
  pass('T1', 500); pass('T1', 8500);      // 8.0
  pass('T2', 900); pass('T2', 7700);      // 6.8
  const [a, b] = eng.standings();
  assert.equal(a.driver, 'Bruno');
  assert.deepEqual(b.gap, { kind: 'time', ms: 1200 });
});

test('rejects the same car for two drivers', () => {
  const eng = new RaceEngine(cars);
  assert.throws(() => eng.configure(defaultConfig([{ carId: '1', driver: 'A' }, { carId: '1', driver: 'B' }])));
});

test('missed lap: a ~2-lap gap + another car read at that moment becomes 2 laps (1 inferred)', () => {
  const { eng, pass } = setup();
  pass('T1', 500);
  pass('T1', 7500);   // 7.0
  pass('T1', 14600);  // 7.1
  pass('T2', 21700);  // car 2 read; car 1 crossed alongside and was not read
  pass('T1', 28700);  // 14.1 → missed one read
  const s = eng.standings().find((x) => x.carId === '1')!;
  assert.equal(s.laps, 4);
  assert.equal(s.inferredLaps, 1);
  assert.equal(s.bestLapMs, 7000); // inferred laps don't count toward best lap
});

test('slow lap (spin) is not mistaken for a missed lap', () => {
  const { eng, pass } = setup();
  pass('T1', 500); pass('T1', 7500); pass('T1', 14600);
  pass('T1', 25100); // 10.5 s: 1.5× → not 2 laps
  const s = eng.standings().find((x) => x.carId === '1')!;
  assert.equal(s.laps, 3);
  assert.equal(s.inferredLaps, 0);
});

test('operator undoes an inferred lap', () => {
  const { eng, pass } = setup();
  pass('T1', 500); pass('T1', 7500); pass('T1', 14600); pass('T2', 21600); pass('T1', 28700);
  eng.removeInferred('1');
  const s = eng.standings().find((x) => x.carId === '1')!;
  assert.equal(s.laps, 3);
  assert.equal(s.inferredLaps, 0);
});

test('without car history, uses the overall pace (with confirmed collision)', () => {
  const { eng, pass } = setup();
  pass('T2', 300); pass('T2', 7300);
  pass('T1', 500);
  pass('T2', 14300); pass('T2', 21300);
  pass('T1', 14400); // missed the read at ~7.4 s, when car 2 crossed (7.3)
  assert.equal(eng.standings().find((x) => x.carId === '1')!.laps, 2);
});

test('manual lap (+1) does not become best lap', () => {
  const { eng, pass, advance } = setup();
  pass('T1', 500); pass('T1', 7500);
  advance(9000);
  eng.adjust('1', 1); // 1.5 s later: artificial "short" lap
  assert.equal(eng.standings()[0].bestLapMs, 7000);
});

test('long spin without collision does not become an inferred lap', () => {
  const { eng, pass } = setup();
  pass('T1', 500); pass('T1', 7000); pass('T1', 13500); // 6.5 s
  pass('T2', 900); pass('T2', 7600);
  pass('T1', 24500); // 11 s: looks like 2 laps (1.7×), but nobody crossed near 19 s
  const s = eng.standings().find((x) => x.carId === '1')!;
  assert.equal(s.inferredLaps, 0);
  assert.equal(s.laps, 3);
});

test('without collision, only infers if the gap is nearly exact and the car has history', () => {
  const { eng, pass } = setup();
  pass('T1', 500); pass('T1', 7500); pass('T1', 14500); pass('T1', 21500); // 7.0 7.0 7.0
  pass('T1', 35600); // 14.1 = 2 × 7.05 → both reads were missed
  assert.equal(eng.standings()[0].inferredLaps, 1);
});

test("a driver's class: the roster class of the heat, else the car's, else none", () => {
  const cars = [{ id: '1', tag: 'A', name: 'Red', color: '#ff0000', className: 'Mini-Z' }, { id: '2', tag: 'B', name: 'Blue', color: '#0000ff', className: 'Drift' }, { id: '3', tag: 'C', name: 'Green', color: '#00ff00' }];
  const engine = new RaceEngine(cars);
  engine.configure(defaultConfig([{ carId: '1', driver: 'Ana' }, { carId: '2', driver: 'Bia', className: 'Mini-Z' }, { carId: '3', driver: 'Caio' }]));
  assert.deepEqual(Object.fromEntries(engine.standings().map((s) => [s.driver, s.className])), { Ana: 'Mini-Z', Bia: 'Mini-Z', Caio: undefined });
});
