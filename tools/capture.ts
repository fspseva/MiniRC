// Serial capture for the Kyosho IC Tag Lap Counter II.
//
//   npm run capture -- --list                      list ports (look for FTDI / usbserial)
//   npm run capture -- --port /dev/cu.usbserial-X  record to captures/<date>/
//   npm run capture -- --port ... --send "5f 41"   send bytes (hex) after opening
//   npm run capture -- --port ... --baud 19200     another baud rate, if 38400 shows nothing
//
// During capture, type a note and press Enter (e.g. "car 1 alone") — it goes into the
// log at that exact moment, so you can later match the bytes to what happened on track.
// Ctrl+C quits.
//
// Produces:
//   raw.bin    raw bytes, exactly as received
//   hex.log    each received chunk with time (ms since start), hex, ASCII, and '_' highlighted
//   notes.log  notes

import { mkdirSync, createWriteStream, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({
  options: {
    list: { type: 'boolean' },
    port: { type: 'string' },
    baud: { type: 'string', default: '38400' },
    send: { type: 'string' },
    out: { type: 'string', default: 'captures' },
  },
});

const { SerialPort } = await import('serialport');

if (args.list || !args.port) {
  const ports = await SerialPort.list();
  if (ports.length === 0) console.log('No serial ports found. Is the device plugged into USB?');
  for (const p of ports) {
    const ftdi = p.vendorId?.toLowerCase() === '0403' ? '  ← FTDI' : '';
    console.log(`${p.path}  vid=${p.vendorId ?? '-'} pid=${p.productId ?? '-'}  ${p.manufacturer ?? ''} ${p.serialNumber ?? ''}${ftdi}`);
  }
  if (!args.port) {
    console.log('\nUsage: npm run capture -- --port /dev/cu.usbserial-XXXX');
    console.log('If the device is not listed here but shows up in "System Information > USB",');
    console.log('the macOS FTDI driver did not recognize the VID/PID — write down both numbers.');
  }
  process.exit(0);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const dir = join(args.out!, stamp);
mkdirSync(dir, { recursive: true });
const raw = createWriteStream(join(dir, 'raw.bin'));
const hexLog = createWriteStream(join(dir, 'hex.log'));
const notes = join(dir, 'notes.log');
const t0 = performance.now();
const ms = () => (performance.now() - t0).toFixed(1).padStart(10);

const header = `# Kyosho IC Tag Lap Counter II — capture ${new Date().toISOString()}\n# port ${args.port} ${args.baud} 8N1\n`;
hexLog.write(header);
appendFileSync(notes, header);

const port = new SerialPort({
  path: args.port, baudRate: Number(args.baud), dataBits: 8, stopBits: 1, parity: 'none',
  rtscts: false, xon: false, xoff: false,
});

let total = 0;
port.on('open', () => {
  console.log(`Opened ${args.port} @ ${args.baud} 8N1 → ${dir}`);
  console.log('Type a note + Enter at any time. Ctrl+C to quit.\n');
  if (args.send) {
    const bytes = Buffer.from(args.send.replace(/[^0-9a-f]/gi, ''), 'hex');
    port.write(bytes);
    const line = `${ms()}  TX  ${hex(bytes)}   |${ascii(bytes)}|`;
    hexLog.write(line + '\n');
    console.log(line);
  }
});

port.on('data', (chunk: Buffer) => {
  total += chunk.length;
  raw.write(chunk);
  const line = `${ms()}  RX  ${hex(chunk)}   |${ascii(chunk)}|`;
  hexLog.write(line + '\n');
  console.log(line);
});

port.on('error', (e: Error) => console.error('serial error:', e.message));
port.on('close', () => console.log('port closed'));

const rl = createInterface({ input: process.stdin });
rl.on('line', (text) => {
  const line = `${ms()}  NOTE  ${text}`;
  appendFileSync(notes, line + '\n');
  hexLog.write(line + '\n');
  console.log(line);
});

process.on('SIGINT', () => {
  console.log(`\n${total} bytes captured in ${dir}`);
  rl.close();
  port.close(() => { raw.end(); hexLog.end(() => process.exit(0)); });
  setTimeout(() => process.exit(0), 1000);
});

// '_' (0x5F) is shown in brackets so it stands out.
function hex(b: Buffer) {
  return [...b].map((x) => (x === 0x5f ? '[5f]' : x.toString(16).padStart(2, '0'))).join(' ');
}
function ascii(b: Buffer) {
  return [...b].map((x) => (x >= 0x20 && x < 0x7f ? String.fromCharCode(x) : '.')).join('');
}
