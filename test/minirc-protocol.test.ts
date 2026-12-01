// Examples taken verbatim from the Flip Side Racing documentation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, CMD, xor, withChecksum } from '../src/sources/minirc-protocol.ts';

const H = (s: string) => Buffer.from(s.replace(/\s+/g, ''), 'hex');

test('documented commands have consistent checksums', () => {
  assert.equal(xor(CMD.pollOn.subarray(0, 3)), CMD.pollOn[3]);
  assert.equal(xor(CMD.pollOff.subarray(0, 2)), CMD.pollOff[2]);
  assert.equal(xor(CMD.inventory.subarray(0, 2)), CMD.inventory[2]);
});

test('example crossing: A3 0B DD CC BB AA E1 01 00 00 48 → tag AABBCCDD', () => {
  const { frames, rest } = parse(H('A3 0B DD CC BB AA E1 01 00 00 48'));
  assert.equal(rest.length, 0);
  assert.equal(frames.length, 1);
  const f = frames[0];
  assert.equal(f.kind, 'passing');
  if (f.kind === 'passing') {
    assert.equal(f.tag, 'AABBCCDD');
    assert.equal(f.hits, 0xe1);
  }
});

test('example inventory: 5F A1 0B 2E F8 53 11 00 01 04 E0 DB → UID E00401001153F82E', () => {
  const { frames } = parse(H('5F A1 0B 2E F8 53 11 00 01 04 E0 DB'));
  assert.equal(frames.length, 1);
  assert.deepEqual(frames[0], { kind: 'inventory', uid: 'E00401001153F82E', raw: 'A10B2EF85311000104E0DB' });
});

test('5F alone = no transponder (when followed by another byte)', () => {
  const { frames, rest } = parse(H('5F 5F'));
  assert.deepEqual(frames.map((f) => f.kind), ['empty']);
  assert.equal(rest.toString('hex'), '5f'); // the last one waits for the next byte
});

test('write acknowledgement 5F A7 04 00 A3', () => {
  const { frames } = parse(H('5F A7 04 00 A3'));
  assert.equal(frames[0].kind, 'write-ack');
});

test('frame arriving in pieces', () => {
  const a = parse(H('A3 0B DD CC'));
  assert.equal(a.frames.length, 0);
  const b = parse(Buffer.concat([a.rest, H('BB AA E1 01 00 00 48 A3 0B')]));
  assert.equal(b.frames.length, 1);
  assert.equal(b.rest.toString('hex'), 'a30b');
});

test('garbage and bad checksum do not stall the stream', () => {
  const pass = withChecksum([0xa3, 0x0b, 0x04, 0x03, 0x02, 0x01, 0x02, 0, 0, 0]);
  const { frames, rest } = parse(Buffer.concat([H('00 FF A3 0B 11 22 33 44 01 00 00 00 99'), pass]));
  assert.equal(rest.length, 0);
  const passings = frames.filter((f) => f.kind === 'passing');
  assert.equal(passings.length, 1);
  assert.equal(passings[0].kind === 'passing' && passings[0].tag, '01020304');
  assert.ok(frames.some((f) => f.kind === 'garbage'));
});

test('several crossings in a row', () => {
  const p = (id: number) => withChecksum([0xa3, 0x0b, id, 0, 0, 0, 1, 0, 0, 0]);
  const { frames } = parse(Buffer.concat([p(1), p(2), p(3)]));
  assert.deepEqual(frames.map((f) => f.kind === 'passing' && f.tag), ['00000001', '00000002', '00000003']);
});
