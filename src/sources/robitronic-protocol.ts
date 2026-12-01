// Robitronic protocol, used by the EasyLAP USB (and Robitronic-compatible readers).
// Sources: Flip Side Racing (RobitronicSerial wiki) and the easylap-server project, which reads a real EasyLAP.
//
// There is no delimiter: each packet starts with its own length (including that byte).
//   Car crossing (13 bytes): 0D ck 84 uidL uidH ?? ?? t0 t1 t2 t3 hits strength
//   Clock tick   (11 bytes): 0B ck 83 t0 t1 t2 t3 ?? ?? ?? ??     (~1 per second)
// t = device clock in milliseconds, little-endian (least significant byte first).
// The "ck" byte is a checksum with an unknown algorithm: it is not verified; the packet is validated by
// length + type and, if they don't match, the reader drops one byte and tries again (like easylap-server).

export const ROBITRONIC = {
  baud: 38400,
  /** Robitronic serial start command; the EasyLAP doesn't seem to need it (easylap-server doesn't send it) */
  init: Buffer.from([0x03, 0xb9, 0x01]),
  PASSING: { len: 0x0d, type: 0x84 },
  CLOCK: { len: 0x0b, type: 0x83 },
} as const;

export type RobitronicFrame =
  | { kind: 'passing'; uid: number; deviceMs: number; hits: number; strength: number; raw: Buffer }
  | { kind: 'clock'; deviceMs: number; raw: Buffer }
  | { kind: 'garbage'; raw: Buffer };

const u32 = (b: Buffer, i: number) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;

/** Reads all complete packets from `buf`; `rest` is the bytes still waiting for the rest of a packet. */
export function parse(buf: Buffer): { frames: RobitronicFrame[]; rest: Buffer } {
  const frames: RobitronicFrame[] = [];
  let i = 0;
  let junkStart = -1;
  const flushJunk = (end: number) => {
    if (junkStart >= 0) { frames.push({ kind: 'garbage', raw: buf.subarray(junkStart, end) }); junkStart = -1; }
  };
  while (i < buf.length) {
    const len = buf[i];
    const want = len === ROBITRONIC.PASSING.len ? ROBITRONIC.PASSING.type : len === ROBITRONIC.CLOCK.len ? ROBITRONIC.CLOCK.type : -1;
    if (want < 0) { if (junkStart < 0) junkStart = i; i++; continue; }
    if (i + 2 >= buf.length) break;                      // type byte hasn't arrived yet
    if (buf[i + 2] !== want) { if (junkStart < 0) junkStart = i; i++; continue; }
    if (i + len > buf.length) break;                     // incomplete packet: wait for the rest
    flushJunk(i);
    const raw = buf.subarray(i, i + len);
    if (len === ROBITRONIC.PASSING.len) {
      frames.push({ kind: 'passing', uid: raw[3] | (raw[4] << 8), deviceMs: u32(raw, 7), hits: raw[11], strength: raw[12], raw });
    } else {
      frames.push({ kind: 'clock', deviceMs: u32(raw, 3), raw });
    }
    i += len;
  }
  flushJunk(i);
  return { frames, rest: Buffer.from(buf.subarray(i)) };
}

/** Builds a packet (for tests and for the device simulator). */
export function encodePassing(uid: number, deviceMs: number, hits = 6, strength = 0x80) {
  const b = Buffer.alloc(13);
  b[0] = 0x0d; b[2] = 0x84;
  b.writeUInt16LE(uid, 3); b.writeUInt32LE(deviceMs >>> 0, 7);
  b[11] = hits; b[12] = strength;
  return b;
}
export function encodeClock(deviceMs: number) {
  const b = Buffer.alloc(11);
  b[0] = 0x0b; b[2] = 0x83;
  b.writeUInt32LE(deviceMs >>> 0, 3);
  b[7] = 0x14; b[8] = 0xd0; b[9] = 0x01; b[10] = 0x02;
  return b;
}
