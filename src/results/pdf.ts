// A heat's results as a one-page A4 PDF with real (selectable, searchable) text.
// Written by hand to stay offline and dependency-free: built-in Helvetica, no images, no embedded fonts.
// The built-in fonts only cover Western European letters: others lose their accent, or become "?".

import type { HeatReport } from './report.ts';

const W = 595, H = 842, M = 40;

/** Characters outside Latin-1 that the PDF's WinAnsi encoding has, and letters that don't decompose. */
const WIN_ANSI: Record<string, number> = {
  '€': 0x80, 'Š': 0x8a, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '–': 0x96, '—': 0x97, 'š': 0x9a, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f,
};
const PLAIN: Record<string, string> = { 'Ł': 'L', 'ł': 'l', 'Đ': 'D', 'đ': 'd', 'ı': 'i' };

/** Text → the bytes of a PDF string literal (as a latin1 string), escaped. */
export function pdfText(text: string): string {
  let out = '';
  for (const ch of text.normalize('NFC')) {
    const code = ch.codePointAt(0)!;
    let byte: number | undefined = (code >= 0x20 && code < 0x7f) || (code >= 0xa0 && code <= 0xff) ? code : WIN_ANSI[ch];
    if (byte === undefined) {
      const base = PLAIN[ch] ?? ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
      byte = /^[\x20-\x7e]$/.test(base) ? base.charCodeAt(0) : 0x3f;
    }
    const c = String.fromCharCode(byte);
    out += c === '(' || c === ')' || c === '\\' ? `\\${c}` : c;
  }
  return out;
}

const fmtTime = (ms: number | null) => {
  if (ms == null) return '-';
  const s = ms / 1000;
  return s < 60 ? s.toFixed(3) : `${Math.floor(s / 60)}:${(s % 60).toFixed(3).padStart(6, '0')}`;
};
const fmtGap = (g: any) => (g?.kind === 'time' ? `+${(g.ms / 1000).toFixed(3)}` : g?.kind === 'laps' ? `+${g.laps} lap${g.laps > 1 ? 's' : ''}` : '-');
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 3)}...` : s);

export function heatPdf(report: HeatReport): Buffer {
  const { heat, club, results, bestLap } = report;
  const ops: string[] = [];
  const text = (x: number, y: number, s: string, size = 11, bold = false, grey = 0) =>
    ops.push(`${grey} g BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x} ${y} Td (${pdfText(s)}) Tj ET`);
  const rule = (y: number) => ops.push(`0.75 G 0.5 w ${M} ${y} m ${W - M} ${y} l S`);

  let y = H - M - 20;
  text(M, y, clip(club.name || 'MiniRC', 34), 22, true);
  if (club.tagline) text(M, (y -= 16), clip(club.tagline, 80), 11, false, 0.4);
  text(M, (y -= 34), clip(heat.name, 44), 16, true);
  const d = new Date(heat.finishedAt);
  const goal = heat.mode === 'laps' ? (heat.lapsToRun ? `${heat.lapsToRun} laps` : 'laps')
    : heat.durationMs ? `${Math.round(heat.durationMs / 60000)} min` : 'timed';
  const order = heat.orderedBy === 'bestLap' ? 'fastest lap' : heat.orderedBy === 'laps' ? 'number of laps' : null;
  text(M, (y -= 17), `${heat.label}, ${goal}${order ? `, ordered by ${order}` : ''}. ${d.toLocaleDateString('en-GB')} ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`, 10, false, 0.4);
  if (bestLap) text(M, (y -= 15), `Fastest lap: ${clip(bestLap.driver, 40)}, ${fmtTime(bestLap.ms)}`, 10, false, 0.4);

  const cols = { pos: M, driver: M + 32, car: M + 220, laps: M + 310, best: M + 355, total: M + 415, gap: M + 472 };
  y -= 34;
  for (const [key, title] of Object.entries({ pos: 'POS', driver: 'DRIVER', car: 'CAR', laps: 'LAPS', best: 'BEST LAP', total: 'TOTAL', gap: 'GAP' })) {
    text(cols[key as keyof typeof cols], y, title, 8, true, 0.45);
  }
  rule(y - 8);
  for (const r of results) {
    y -= 26;
    text(cols.pos, y, String(r.pos), 12, true);
    text(cols.driver, y, clip(r.driver, 28), 12);
    text(cols.car, y, clip(r.car.name, 15), 10, false, 0.4);
    text(cols.laps, y, String(r.laps), 11);
    text(cols.best, y, fmtTime(r.bestLapMs), 11);
    text(cols.total, y, fmtTime(r.totalMs), 11);
    text(cols.gap, y, r.pos === 1 ? '' : fmtGap(r.gap), 11);
    rule(y - 9);
  }

  const content = ops.join('\n');
  const font = (name: string) => `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>`,
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    font('Helvetica'),
    font('Helvetica-Bold'),
  ];
  // every character below is one byte in latin1, so string lengths are file offsets
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}
