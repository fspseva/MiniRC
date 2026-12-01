// Reader for the Kyosho IC Tag Lap Counter II (no. 32013) over the macOS FTDI port.
// 38400 baud, 8N1, no flow control. Protocol in minirc-protocol.ts.
//
// On open, it turns on automatic read mode (31 04 01 34) and keeps it on the whole time:
// crossings outside a race are used to register cars and for diagnostics.
// The packet carries no timestamp: the crossing time is the Mac's clock when the bytes arrive.

import { EventEmitter } from 'node:events';
import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { PassingSource } from '../types.ts';
import { CMD, parse } from './minirc-protocol.ts';

export const MINIRC_SERIAL = { baudRate: 38400, dataBits: 8, stopBits: 1, parity: 'none' } as const;

type Port = {
  write(b: Buffer, cb?: (e?: Error | null) => void): boolean;
  close(cb?: (e?: Error | null) => void): void;
  isOpen: boolean;
  on(ev: string, fn: (...a: any[]) => void): void;
};

export class MiniRcSerialSource extends EventEmitter implements PassingSource {
  readonly name = 'kyosho-serial';
  private path: string;
  private rawLogDir: string | null;
  private buf = Buffer.alloc(0);
  private port: Port | null = null;
  private lastRx = 0;
  private watchdog: NodeJS.Timeout | null = null;
  private closing = false;

  constructor(path: string, opts: { rawLogDir?: string } = {}) {
    super();
    this.path = path;
    this.rawLogDir = opts.rawLogDir ?? null;
  }

  async open() {
    const { SerialPort } = await import('serialport');
    const port = new SerialPort({ path: this.path, ...MINIRC_SERIAL, rtscts: false, xon: false, xoff: false, autoOpen: false }) as unknown as Port & { open(cb: (e?: Error | null) => void): void };
    await new Promise<void>((res, rej) => port.open((e) => (e ? rej(e) : res())));
    port.on('data', (chunk: Buffer) => this.onData(chunk));
    port.on('error', (e: Error) => this.emit('log', `serial: ${e.message}`));
    port.on('close', () => this.emit('log', this.closing ? 'serial: port closed' : 'serial: port closed unexpectedly — USB cable loose? restart the server'));
    this.port = port;
    this.emit('log', `serial: opened ${this.path}`);
    await this.write(CMD.pollOff);
    await new Promise((r) => setTimeout(r, 150));
    await this.write(CMD.pollOn);
    this.emit('log', 'serial: automatic read mode on (31 04 01 34)');
    // If nothing arrives within 20 s, warn — the II may use a different command.
    this.watchdog = setInterval(() => {
      if (this.lastRx === 0) this.emit('log', 'serial: no bytes received yet — pass a car over the antenna');
    }, 20_000);
  }

  start() {}
  stop() {}

  /** Asks "is there a transponder on the antenna?" — the answer arrives as an 'inventory' or 'empty' event. */
  inventory() {
    return this.write(CMD.inventory);
  }

  async close() {
    if (this.watchdog) clearInterval(this.watchdog);
    this.closing = true;
    if (!this.port?.isOpen) return;
    await this.write(CMD.pollOff).catch(() => {});
    await new Promise<void>((r) => this.port!.close(() => r()));
  }

  private write(b: Buffer) {
    return new Promise<void>((res, rej) => {
      if (!this.port) return rej(new Error('port closed'));
      this.port.write(b, (e) => (e ? rej(e) : res()));
      this.rawLog('TX', b);
    });
  }

  private onData(chunk: Buffer) {
    const t = Date.now();
    this.lastRx = t;
    this.rawLog('RX', chunk);
    this.buf = Buffer.concat([this.buf, chunk]);
    const { frames, rest } = parse(this.buf);
    this.buf = rest.length > 256 ? Buffer.alloc(0) : Buffer.from(rest);
    for (const f of frames) {
      switch (f.kind) {
        case 'passing':
          this.emit('passing', { tag: f.tag, t, raw: f.raw });
          break;
        case 'inventory':
          this.emit('inventory', f.uid);
          break;
        case 'empty':
          this.emit('empty');
          break;
        case 'garbage':
          this.emit('log', `serial: unrecognized bytes ${f.raw}`);
          break;
        default:
          this.emit('log', `serial: frame ${f.kind} ${f.raw}`);
      }
    }
  }

  /** Every byte exchanged with the device goes to captures/live-<date>.log (diagnostics). */
  private rawLog(dir: 'RX' | 'TX', b: Buffer) {
    if (!this.rawLogDir) return;
    const day = new Date().toISOString().slice(0, 10);
    const line = `${new Date().toISOString()} ${dir} ${b.toString('hex')}\n`;
    mkdir(this.rawLogDir, { recursive: true })
      .then(() => appendFile(join(this.rawLogDir!, `live-${day}.log`), line))
      .catch(() => {});
  }
}
