// A heat's results files: the JSON document and the PDF.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heatReport, fileBase } from '../src/results/report.ts';
import { heatPdf, pdfText } from '../src/results/pdf.ts';
import { Store } from '../src/db.ts';

function stored() {
  const store = new Store(':memory:');
  store.saveHeat({
    config: { heatName: 'Qualificação 1', kind: 'qualify', mode: 'time', rankBy: 'bestLap', durationMs: 300_000, laps: 20 },
    raceBest: { ms: 6840 },
    standings: [
      { pos: 1, carId: '1', driver: 'João (Jo) Łukasz', carName: 'Red', color: '#E5484D', className: 'Stock', laps: 12, bestLapMs: 6840, totalMs: 90000, gap: { kind: 'leader' } },
      { pos: 2, carId: '2', driver: 'Sam Carter', carName: 'Blue', color: '#2F6FDF', laps: 0, bestLapMs: null, totalMs: null, gap: { kind: 'none' } },
    ],
  });
  return store.heatsOfDay()[0];
}

test('the report holds the whole heat, and its own fastest lap', () => {
  const r = heatReport(stored(), 'Qualify', { clubName: 'Club', tagline: 'Racing' });
  assert.equal(r.format, 'minirc.heat-results');
  assert.equal(r.heat.durationMs, 300_000);
  assert.equal(r.heat.lapsToRun, null);
  assert.equal(r.heat.orderedBy, 'bestLap');
  assert.deepEqual(r.bestLap, { driver: 'João (Jo) Łukasz', ms: 6840 });
  assert.equal(r.results.length, 2);
  assert.deepEqual(r.results.map((x) => x.class), ['Stock', null]);
  assert.deepEqual(r.results[0].car, { id: '1', number: '1', name: 'Red', color: '#E5484D', color2: null });
  assert.match(fileBase(r), /^\d{4}-\d{2}-\d{2}-\d{4}-qualificacao-1$/);
});

test('PDF text is escaped and limited to what the built-in font has', () => {
  assert.equal(pdfText('a (b) \\'), 'a \\(b\\) \\\\');
  assert.equal(pdfText('João Łukasz 王'), 'João Lukasz ?');
});

test('the PDF is well formed: every xref offset points at its object', () => {
  const pdf = heatPdf(heatReport(stored(), 'Qualify', { clubName: 'Club' })).toString('latin1');
  assert.ok(pdf.startsWith('%PDF-1.4'));
  const xref = Number(pdf.match(/startxref\n(\d+)/)![1]);
  assert.equal(pdf.slice(xref, xref + 4), 'xref');
  const offsets = [...pdf.slice(xref).matchAll(/^(\d{10}) 00000 n /gm)].map((m) => Number(m[1]));
  offsets.forEach((at, i) => assert.equal(pdf.slice(at, at + 7), `${i + 1} 0 obj`));
  assert.match(pdf, /Sam Carter/);
});
