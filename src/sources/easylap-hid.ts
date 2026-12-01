// EasyLAP USB reader (EZL01/EZL02) on macOS.
//
// The EasyLAP does not show up as a serial port: inside it there is a Silicon Labs CP2110, a
// USB-HID ↔ UART bridge. To read it we open the HID device (vendor 0x10C4, product 0x86B9),
// enable the chip's UART at 38400 8N1 via "feature reports" and receive bytes in "interrupt
// reports" whose 1st byte (report id) is the number of data bytes that follow (1..63).
// Reference: Silicon Labs AN434 and the pycp2110 library, used by the easylap-server project.
//
// The bytes are the Robitronic protocol (robitronic-protocol.ts). Unlike the Kyosho reader, the
// device itself timestamps each crossing (ms). We convert to the Mac's clock with an offset
// estimated from the clock packets it sends every ~1 s (the smallest delay seen).

import { EventEmitter } from 'node:events';
import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { PassingSource } from '../types.ts';
import { parse, ROBITRONIC } from './robitronic-protocol.ts';

export const EASYLAP_USB = { vendorId: 0x10c4, productIds: [0x86b9, 0xea80] } as const;
const CP2110 = { UART_ENABLE: 0x41, PURGE: 0x43, UART_CONFIG: 0x50, MAX_DATA: 63 } as const;

/** The minimum we use from a HID device (node-hid, or a fake one in tests). */
export interface HidDevice {
  sendFeatureReport(data: number[] | Buffer): number;
  write(data: number[] | Buffer): number;
  on(ev: 'data', fn: (b: Buffer) => void): void;
  on(ev: 'error', fn: (e: Error) => void): void;
  close(): void;
}
export type HidOpener = () => Promise<{ device: HidDevice; label: string }>;

async function loadHid(): Promise<any> {
  try { const m: any = await import('node-hid'); return m.default ?? m; }
  catch { throw new Error('node-hid library not installed — run: npm install --save-optional node-hid@3'); }
}
const isEasyLap = (d: any) => d.vendorId === EASYLAP_USB.vendorId && (EASYLAP_USB.productIds as readonly number[]).includes(d.productId);

export interface HidInfo { vid: string; pid: string; manufacturer: string; product: string; serial: string; usagePage: number | null; usage: number | null; interface: number | null; easylap: boolean }

/** All connected HID devices (keyboards, mice...), for the diagnostics panel. */
export async function listHidDevices(): Promise<HidInfo[]> {
  const HID = await loadHid();
  const h4 = (n: number) => (n ?? 0).toString(16).padStart(4, '0').toUpperCase();
  return HID.devices().map((d: any) => ({
    vid: h4(d.vendorId), pid: h4(d.productId), manufacturer: d.manufacturer ?? '', product: d.product ?? '',
    serial: d.serialNumber ?? '', usagePage: d.usagePage ?? null, usage: d.usage ?? null, interface: d.interface ?? null,
    easylap: isEasyLap(d),
  }));
}

/** Opens the first connected EasyLAP (CP2110), via node-hid. */
export const openEasyLapHid: HidOpener = async () => {
  const HID = await loadHid();
  const info = HID.devices().find(isEasyLap);
  if (!info) throw new Error('EasyLAP not found on USB (looked for Silicon Labs CP2110, 10C4:86B9) — check the cable');
  const device = new HID.HID(info.path) as HidDevice;
  return { device, label: `${info.manufacturer ?? 'Silicon Labs'} ${info.product ?? 'CP2110'} (${info.vendorId.toString(16)}:${info.productId.toString(16)})` };
};

export class EasyLapSource extends EventEmitter implements PassingSource {
  readonly name = 'easylap';
  private opener: HidOpener;
  private rawLogDir: string | null;
  private now: () => number;
  private dev: HidDevice | null = null;
  private buf = Buffer.alloc(0);
  private offsets: { at: number; d: number }[] = [];   // (Mac clock − device clock), last 30 s
  private gotFrame = false;
  private timers: NodeJS.Timeout[] = [];
  private closing = false;
  /** Counters for the diagnostics panel (GET /api/diag). */
  readonly stats = {
    opened: null as string | null, openedAt: null as string | null, lastError: null as string | null,
    reportsRx: 0, bytesRx: 0, bytesTx: 0, passings: 0, clocks: 0, garbageBytes: 0,
    lastRxAt: null as string | null, lastRxHex: '',
    lastPassing: null as null | { uid: number; hits: number; strength: number; at: string; raw: string },
  };

  constructor(opts: { opener?: HidOpener; rawLogDir?: string; now?: () => number } = {}) {
    super();
    this.opener = opts.opener ?? openEasyLapHid;
    this.rawLogDir = opts.rawLogDir ?? null;
    this.now = opts.now ?? Date.now;
  }

  async open() {
    let device: HidDevice, label: string;
    try { ({ device, label } = await this.opener()); }
    catch (e) { this.stats.lastError = (e as Error).message; throw e; }
    this.closing = false;
    this.gotFrame = false;
    this.dev = device;
    this.stats.opened = label;
    this.stats.openedAt = new Date().toISOString();
    this.stats.lastError = null;
    device.on('data', (b) => this.onReport(b));
    device.on('error', (e) => {
      if (this.closing) { this.emit('log', 'easylap: closed'); return; }
      this.stats.lastError = e.message;
      this.emit('log', `easylap: ${e.message} — USB cable loose?`);
      this.drop();
    });
    // enable the CP2110 UART at 38400 8N1, no flow control
    const baud = ROBITRONIC.baud;
    device.sendFeatureReport([CP2110.UART_ENABLE, 0x01]);
    device.sendFeatureReport([CP2110.UART_CONFIG, (baud >>> 24) & 255, (baud >>> 16) & 255, (baud >>> 8) & 255, baud & 255, 0x00, 0x00, 0x03, 0x00]);
    try { device.sendFeatureReport([CP2110.PURGE, 0x03]); } catch {}
    this.emit('log', `easylap: opened ${label} · 38400 8N1`);
    // If nothing arrives within 3 s, send the Robitronic serial start command (just in case).
    this.timers.push(setTimeout(() => {
      if (!this.gotFrame) { this.write(ROBITRONIC.init); this.emit('log', 'easylap: nothing received yet — sent the start command (03 B9 01)'); }
    }, 3000));
    this.timers.push(setInterval(() => {
      if (!this.gotFrame) this.emit('log', 'easylap: no data from the device yet — is it powered on? pass a car under the gate');
    }, 20_000));
  }

  start() {}
  stop() {}

  get isOpen() { return this.dev !== null; }

  /** Releases the device (e.g. loose cable) so it can be reopened later. */
  private drop() {
    this.timers.forEach((t) => clearTimeout(t));
    this.timers = [];
    const d = this.dev;
    this.dev = null;
    this.stats.opened = null;
    this.closing = true;
    try { d?.close(); } catch {}
  }

  async close() {
    this.drop();
  }

  /** Writes bytes to the UART: report id = byte count (up to 63 per report). */
  private write(bytes: Buffer) {
    if (!this.dev) return;
    for (let i = 0; i < bytes.length; i += CP2110.MAX_DATA) {
      const chunk = bytes.subarray(i, i + CP2110.MAX_DATA);
      this.dev.write([chunk.length, ...chunk]);
    }
    this.stats.bytesTx += bytes.length;
    this.raw('TX', bytes);
  }

  /** A CP2110 interrupt report: [n, d1..dn, (padding)]. */
  onReport(report: Buffer) {
    const n = report[0];
    if (!n || n > CP2110.MAX_DATA) return;
    const data = report.subarray(1, 1 + Math.min(n, report.length - 1));
    this.raw('RX', data);
    this.stats.reportsRx++;
    this.stats.bytesRx += data.length;
    this.stats.lastRxAt = new Date().toISOString();
    this.stats.lastRxHex = (this.stats.lastRxHex + ' ' + hex(data)).trim().split(' ').slice(-48).join(' ');
    this.buf = Buffer.concat([this.buf, data]);
    const { frames, rest } = parse(this.buf);
    this.buf = rest.length > 256 ? Buffer.alloc(0) : rest;
    const host = this.now();
    for (const f of frames) {
      if (f.kind === 'garbage') { this.stats.garbageBytes += f.raw.length; this.emit('log', `easylap: ignored bytes ${hex(f.raw)}`); continue; }
      this.gotFrame = true;
      this.learnOffset(host, f.deviceMs);
      if (f.kind === 'clock') this.stats.clocks++;
      if (f.kind === 'passing') {
        this.stats.passings++;
        this.stats.lastPassing = { uid: f.uid, hits: f.hits, strength: f.strength, at: new Date().toISOString(), raw: hex(f.raw) };
        const t = Math.round(f.deviceMs + this.offset());
        this.emit('passing', { tag: String(f.uid), t, raw: hex(f.raw) });
        this.emit('log', `easylap: transponder ${f.uid} · ${f.hits} hits · signal ${f.strength}`);
      }
    }
  }

  private learnOffset(host: number, deviceMs: number) {
    this.offsets.push({ at: host, d: host - deviceMs });
    this.offsets = this.offsets.filter((o) => host - o.at <= 30_000);
  }
  /** smallest recent (Mac − device) = packet that arrived with the least USB delay */
  private offset() { return Math.min(...this.offsets.map((o) => o.d)); }

  private raw(dir: 'TX' | 'RX', b: Buffer) {
    if (!this.rawLogDir) return;
    const day = new Date().toISOString().slice(0, 10);
    const line = `${new Date().toISOString()} ${dir} ${hex(b)}\n`;
    mkdir(this.rawLogDir, { recursive: true }).then(() => appendFile(join(this.rawLogDir!, `easylap-${day}.log`), line)).catch(() => {});
  }
}

const hex = (b: Buffer) => [...b].map((x) => x.toString(16).padStart(2, '0')).join(' ');
