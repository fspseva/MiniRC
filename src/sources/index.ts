// Timing sources: every piece of hardware (or the simulator) the server can read crossings from.
//
// To add one: write a class that implements PassingSource (src/types.ts), then add a SourcePlugin below.
// Its id is what goes in minirc.config.json ("source": "<id>") or SOURCE=<id>.
// Load native libraries (serialport, node-hid…) inside create(), so people who don't use that
// hardware never need them.

import type { PassingSource } from '../types.ts';
import { SimulatorSource } from './simulator.ts';
import { MiniRcSerialSource } from './minirc-serial.ts';
import { EasyLapSource, listHidDevices } from './easylap-hid.ts';

export interface SourceContext {
  /** Folder for raw byte logs (diagnostics). */
  rawLogDir: string;
  /** Environment variables, for source-specific options (e.g. PORT). */
  env: Record<string, string | undefined>;
}

export interface SourcePlugin {
  id: string;
  /** Shown to people (logs, launcher). */
  label: string;
  /** Builds the source. May throw with a message for the user (e.g. "device not found"). */
  create(ctx: SourceContext): Promise<PassingSource>;
  /**
   * In the desktop app, when open() fails or the device goes away, retry every 3 s instead of stopping.
   * Needs open() and isOpen on the source.
   */
  keepTrying?: boolean;
  /** Extra fields for GET /api/diag. Called for every registered source; active = the running source if it's this one. */
  diagnostics?(active: PassingSource | null): Promise<Record<string, unknown>>;
}

const sim: SourcePlugin = {
  id: 'sim',
  label: 'Simulator',
  create: async () => new SimulatorSource({ tags: [] }),
};

const serial: SourcePlugin = {
  id: 'serial',
  label: 'Kyosho lap counter',
  async create({ rawLogDir, env }) {
    return new MiniRcSerialSource(env.PORT ?? (await findFtdiPort()), { rawLogDir });
  },
};

const easylap: SourcePlugin = {
  id: 'easylap',
  label: 'EasyLAP',
  keepTrying: true,
  create: async ({ rawLogDir }) => new EasyLapSource({ rawLogDir }),
  async diagnostics(active) {
    let hidDevices: unknown = null, hidError: string | null = null;
    try { hidDevices = await listHidDevices(); } catch (e) { hidError = (e as Error).message; }
    return { hidDevices, hidError, easylap: active instanceof EasyLapSource ? active.stats : null };
  },
};

/** Every source, by id. */
export const SOURCES: Record<string, SourcePlugin> = Object.fromEntries([sim, serial, easylap].map((p) => [p.id, p]));

async function findFtdiPort(): Promise<string> {
  const { SerialPort } = await import('serialport');
  const ports = await SerialPort.list();
  const ftdi = ports.filter((p) => p.vendorId?.toLowerCase() === '0403' || /usbserial/i.test(p.path));
  const cu = ftdi.find((p) => p.path.includes('/cu.')) ?? ftdi[0];
  if (!cu) {
    throw new Error('Lap counter not found. Is it plugged into USB? Run: npm run capture -- --list');
  }
  console.log(`  port found: ${cu.path} (vid=${cu.vendorId} pid=${cu.productId})`);
  return cu.path.replace('/tty.', '/cu.');
}
