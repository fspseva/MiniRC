import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, encodePassing, encodeClock } from '../src/sources/robitronic-protocol.ts';
import { EasyLapSource, type HidDevice } from '../src/sources/easylap-hid.ts';
import { RaceEngine, COUNTDOWN_MS, defaultConfig } from '../src/engine.ts';

const hexBuf = (s: string) => Buffer.from(s.replace(/\s+/g, ''), 'hex');

test('robitronic: reads the example packets from the docs (Flip Side Racing)', () => {
  const { frames, rest } = parse(hexBuf('0D BD 84 1E 08 00 00 E7 36 00 00 55 F9  0B 5C 83 9B 3A 00 00 14 D0 01 02'));
  assert.equal(rest.length, 0);
  assert.equal(frames.length, 2);
  const [car, clock] = frames as any[];
  assert.equal(car.kind, 'passing');
  assert.equal(car.uid, 0x081e);           // 1E 08 reversed
  assert.equal(car.deviceMs, 0x36e7);      // E7 36 00 00 reversed = 14055 ms
  assert.equal(car.hits, 0x55);
  assert.equal(car.strength, 0xf9);
  assert.equal(clock.kind, 'clock');
  assert.equal(clock.deviceMs, 0x3a9b);
});

test('robitronic: split packet waits for the rest; garbage in between is dropped', () => {
  const whole = Buffer.concat([hexBuf('FF 00 12'), encodePassing(1234, 90_500), encodeClock(91_000)]);
  const a = parse(whole.subarray(0, 9));                       // garbage + half of the crossing
  assert.deepEqual(a.frames.map((f) => f.kind), ['garbage']);
  const b = parse(Buffer.concat([a.rest, whole.subarray(9)]));
  assert.deepEqual(b.frames.map((f) => f.kind), ['passing', 'clock']);
  assert.equal((b.frames[0] as any).uid, 1234);
  assert.equal((b.frames[0] as any).deviceMs, 90_500);
  assert.equal(b.rest.length, 0);
});

test('robitronic: device clock beyond 24 bits (long session) does not overflow', () => {
  const ms = 0x7f00_0000 + 123;                                  // ~24 days powered on
  assert.equal((parse(encodeClock(ms)).frames[0] as any).deviceMs, ms);
});

/** Fake EasyLAP: records what the system configures and delivers bytes in reports of up to 63 bytes. */
function fakeEasyLap() {
  const features: number[][] = [];
  const writes: number[][] = [];
  let onData: (b: Buffer) => void = () => {};
  const device: HidDevice = {
    sendFeatureReport: (d) => { features.push([...d]); return d.length; },
    write: (d) => { writes.push([...d]); return d.length; },
    on: ((ev: string, fn: any) => { if (ev === 'data') onData = fn; }) as any,
    close: () => {},
  };
  /** sends bytes the way the CP2110 does: [n, data..., padding up to 64] */
  const send = (bytes: Buffer, chunk = 63) => {
    for (let i = 0; i < bytes.length; i += chunk) {
      const part = bytes.subarray(i, i + chunk);
      const rep = Buffer.alloc(64); rep[0] = part.length; part.copy(rep, 1);
      onData(rep);
    }
  };
  return { device, features, writes, send };
}

test('easylap: configures the CP2110 at 38400 8N1 and turns crossings into laps on the Mac clock', async () => {
  const fake = fakeEasyLap();
  let host = 1_000_000;
  const src = new EasyLapSource({ opener: async () => ({ device: fake.device, label: 'fake' }), now: () => host });
  const passings: any[] = [];
  src.on('passing', (p) => passings.push(p));
  await src.open();
  // enable the UART (41 01) and configure 38400 = 00 00 96 00, no parity, no flow control, 8 bits, 1 stop
  assert.deepEqual(fake.features[0], [0x41, 0x01]);
  assert.deepEqual(fake.features[1], [0x50, 0x00, 0x00, 0x96, 0x00, 0x00, 0x00, 0x03, 0x00]);

  // device clock starts at 50 000 ms; the first clock packet arrives with 20 ms of USB delay
  host = 1_000_020; fake.send(encodeClock(50_000));
  // crossing at 52 500 (device), delivered 400 ms later on the 1 s poll — the time must come from the device
  host = 1_002_900; fake.send(encodePassing(77, 52_500), 5);    // split into 5-byte reports
  assert.equal(passings.length, 1);
  assert.equal(passings[0].tag, '77');
  assert.equal(passings[0].t, 1_002_520);                        // 52 500 + (1 000 020 − 50 000)
  await src.close();
});

test('easylap: full race through the engine with times from the device', async () => {
  const fake = fakeEasyLap();
  let host = 0;
  const src = new EasyLapSource({ opener: async () => ({ device: fake.device, label: 'fake' }), now: () => host });
  await src.open();
  // the engine uses the same "Mac" clock as the source
  const cars = [{ id: '1', tag: '501', name: 'A', color: '#f00' }, { id: '2', tag: '502', name: 'B', color: '#00f' }];
  const engine = new RaceEngine(cars, { now: () => host });
  engine.configure({ ...defaultConfig([{ carId: '1', driver: 'Ana' }, { carId: '2', driver: 'Bia' }]), mode: 'laps', laps: 3 });
  host = -COUNTDOWN_MS; engine.start();
  host = 0; engine.tick();                                       // green at instant 0
  assert.equal(engine.phase, 'running');
  src.on('passing', (p) => engine.passing(p));

  host = 10; fake.send(encodeClock(0));                          // device and Mac aligned (+10 ms)
  const laps: Record<string, number[]> = { '501': [0, 6100, 12150, 18300], '502': [200, 6600, 13000, 19500] };
  const evs = Object.entries(laps).flatMap(([uid, ts]) => ts.map((t) => ({ uid: Number(uid), t }))).sort((a, b) => a.t - b.t);
  for (const e of evs) { host = e.t + 600; engine.tick(); fake.send(encodePassing(e.uid, e.t)); }
  const st = engine.standings();
  const a = st.find((s: any) => s.carId === '1')!;
  assert.equal(a.laps, 3);
  assert.equal(a.bestLapMs, 6050);                               // 12150 − 6100, without the USB delay
  await src.close();
});

test('easylap: diagnostics counters and reopening after the cable comes loose', async () => {
  const fake = fakeEasyLap();
  let errorFn: (e: Error) => void = () => {};
  const on = fake.device.on;
  fake.device.on = ((ev: string, fn: any) => { if (ev === 'error') errorFn = fn; else (on as any)(ev, fn); }) as any;
  let fail = true;
  const src = new EasyLapSource({ opener: async () => { if (fail) throw new Error('not found'); return { device: fake.device, label: 'fake' }; } });
  await assert.rejects(src.open());
  assert.equal(src.stats.lastError, 'not found');
  assert.equal(src.isOpen, false);
  fail = false;
  await src.open();
  assert.equal(src.stats.opened, 'fake');
  fake.send(Buffer.concat([Buffer.from([0xff, 0xee]), encodeClock(1000), encodePassing(4321, 1500)]));
  assert.equal(src.stats.reportsRx, 1);
  assert.equal(src.stats.bytesRx, 2 + 11 + 13);
  assert.equal(src.stats.garbageBytes, 2);
  assert.equal(src.stats.clocks, 1);
  assert.equal(src.stats.passings, 1);
  assert.equal(src.stats.lastPassing?.uid, 4321);
  assert.match(src.stats.lastRxHex, /^ff ee 0b/);
  errorFn(new Error('could not read from HID device'));
  assert.equal(src.isOpen, false);
  assert.equal(src.stats.opened, null);
  await src.open();                       // the app server calls open() again every 3 s
  assert.equal(src.isOpen, true);
  await src.close();
});
