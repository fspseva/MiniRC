// Serial protocol of the Kyosho IC Tag Lap Counter.
//
// Source: Flip Side Racing's reverse engineering (FSLapCounter), done on the 1st-generation model:
//   FSLapCounter project wiki (Flip Side Racing), IC serial protocol page.
// NOT YET CONFIRMED on the Lap Counter II (32013) — validate with the device.
//
// Response frames: [type 0xAx] [total length, includes checksum] ... [checksum]
//   The checksum is the XOR of the preceding bytes, so the XOR of the whole frame is 0.
//   0x5F appears before some responses (A1, A7); on its own it means "no transponder".
//
//   A3 0B [tag block 1, 4 bytes reversed] [hit count] [3 unknown] [chk]   crossing (automatic mode)
//   A1 0B [UID 8 bytes reversed] [chk]                                     inventory (after 5F)
//   A6 2B [data] [chk]                                                     block read
//   A7 04 00 [chk]                                                          write acknowledgement (after 5F)

export const CMD = {
  pollOn: Buffer.from([0x31, 0x04, 0x01, 0x34]),
  pollOff: Buffer.from([0x32, 0x03, 0x31]),
  inventory: Buffer.from([0x35, 0x03, 0x36]),
};

export const xor = (b: Uint8Array) => b.reduce((a, x) => a ^ x, 0);

export type Frame =
  | { kind: 'passing'; tag: string; hits: number; unknown: string; raw: string }
  | { kind: 'inventory'; uid: string; raw: string }
  | { kind: 'empty'; raw: string }
  | { kind: 'read'; data: Buffer; raw: string }
  | { kind: 'write-ack'; raw: string }
  | { kind: 'other'; type: number; raw: string }
  | { kind: 'garbage'; raw: string };

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex').toUpperCase();
const rev = (b: Uint8Array) => Buffer.from(b).reverse();

/**
 * Consumes as many complete frames from the buffer as possible.
 * Bytes that don't form a valid frame come out as 'garbage' (for the log), without stalling the stream.
 */
export function parse(buf: Buffer): { frames: Frame[]; rest: Buffer } {
  const frames: Frame[] = [];
  let i = 0;
  let junkStart = -1;
  const flushJunk = (end: number) => {
    if (junkStart >= 0) frames.push({ kind: 'garbage', raw: hex(buf.subarray(junkStart, end)) });
    junkStart = -1;
  };

  while (i < buf.length) {
    const b = buf[i];

    if (b === 0x5f) {
      if (i + 1 >= buf.length) break; // wait for the next byte to know whether it's a prefix
      const n = buf[i + 1];
      if (n >= 0xa0 && n <= 0xaf) { flushJunk(i); i += 1; continue; } // response prefix
      flushJunk(i);
      frames.push({ kind: 'empty', raw: '5F' });
      i += 1;
      continue;
    }

    if (b >= 0xa0 && b <= 0xaf) {
      if (i + 1 >= buf.length) break;
      const len = buf[i + 1];
      if (len >= 3 && len <= 64) {
        if (i + len > buf.length) break; // incomplete frame: wait
        const f = buf.subarray(i, i + len);
        if (xor(f) === 0) {
          flushJunk(i);
          frames.push(decode(f));
          i += len;
          continue;
        }
      }
    }

    if (junkStart < 0) junkStart = i;
    i += 1;
  }
  flushJunk(i);
  return { frames, rest: buf.subarray(i) };
}

function decode(f: Buffer): Frame {
  const raw = hex(f);
  switch (f[0]) {
    case 0xa3:
      if (f.length >= 11) {
        return { kind: 'passing', tag: hex(rev(f.subarray(2, 6))), hits: f[6], unknown: hex(f.subarray(7, f.length - 1)), raw };
      }
      break;
    case 0xa1:
      if (f.length >= 11) return { kind: 'inventory', uid: hex(rev(f.subarray(2, 10))), raw };
      break;
    case 0xa6:
      return { kind: 'read', data: Buffer.from(f.subarray(2, f.length - 1)), raw };
    case 0xa7:
      return { kind: 'write-ack', raw };
  }
  return { kind: 'other', type: f[0], raw };
}

/** Builds a frame with checksum (useful for tests and for writing tags in the future). */
export function withChecksum(bytes: number[]): Buffer {
  return Buffer.from([...bytes, xor(Uint8Array.from(bytes))]);
}
