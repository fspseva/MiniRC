// Dashboard grid: widgets snap to 12 columns, push each other out of the way and float up to close gaps.

import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore — plain JS module shared with the browser
import { place, add, remove, clean, clampBox } from '../public/operator/grid.js';

const at = (boxes: any[], id: string) => { const b = boxes.find((x) => x.id === id); return [b.x, b.y, b.w, b.h]; };

test('boxes stay inside the 12 columns and above a minimum size', () => {
  assert.deepEqual(clampBox({ id: 'a', x: 11, y: -3, w: 6, h: 1 }), { id: 'a', x: 6, y: 0, w: 6, h: 3 });
  assert.deepEqual(clampBox({ id: 'a', x: 0, y: 0, w: 40, h: 5 }), { id: 'a', x: 0, y: 0, w: 12, h: 5 });
});

test('adding puts the widget at the bottom, once', () => {
  let b = add([], 'a', { w: 6, h: 4 });
  b = add(b, 'b', { w: 6, h: 4 });
  b = add(b, 'a');
  assert.equal(b.length, 2);
  assert.deepEqual(at(b, 'a'), [0, 0, 6, 4]);
  assert.deepEqual(at(b, 'b'), [0, 4, 6, 4]);
});

test('moving onto another widget pushes it down; gaps close', () => {
  let b = clean([{ id: 'a', x: 0, y: 0, w: 6, h: 4 }, { id: 'b', x: 6, y: 0, w: 6, h: 4 }]);
  b = place(b, 'b', { x: 0, y: 0 });               // b lands on a
  assert.deepEqual(at(b, 'b'), [0, 0, 6, 4]);
  assert.deepEqual(at(b, 'a'), [0, 4, 6, 4]);
  b = place(b, 'b', { x: 6, y: 0 });               // b moves away: a floats back up
  assert.deepEqual(at(b, 'a'), [0, 0, 6, 4]);
});

test('resizing pushes what it now covers, and the original list is untouched', () => {
  const start = clean([{ id: 'a', x: 0, y: 0, w: 4, h: 4 }, { id: 'b', x: 4, y: 0, w: 4, h: 4 }]);
  const b = place(start, 'a', { w: 8 });
  assert.deepEqual(at(b, 'a'), [0, 0, 8, 4]);
  assert.deepEqual(at(b, 'b'), [4, 4, 4, 4]);
  assert.deepEqual(at(start, 'b'), [4, 0, 4, 4]);
});

test('removing closes the gap; a saved dashboard is cleaned (no duplicates, no overlaps, no junk)', () => {
  assert.deepEqual(at(remove(clean([{ id: 'a', x: 0, y: 0, w: 12, h: 4 }, { id: 'b', x: 0, y: 4, w: 12, h: 4 }]), 'a'), 'b'), [0, 0, 12, 4]);
  const b = clean([{ id: 'a', x: 0, y: 0, w: 6, h: 4 }, { id: 'a', x: 6, y: 0, w: 6, h: 4 }, { id: 'c', x: 2, y: 1, w: 6, h: 4 }, null, { x: 1 }]);
  assert.deepEqual(b.map((x: any) => x.id), ['a', 'c']);
  assert.deepEqual(at(b, 'c'), [2, 4, 6, 4]);
});

// @ts-ignore
import { cleanLayout } from '../src/server/operator.ts';

test('a saved layout needs a name and boxes inside the grid', () => {
  assert.deepEqual(cleanLayout('  Race   day ', [{ id: 'next-heat', x: 0, y: 0, w: 4, h: 19 }]), { label: 'Race day', widgets: [{ id: 'next-heat', x: 0, y: 0, w: 4, h: 19 }] });
  assert.throws(() => cleanLayout(' ', []), /name/);
  assert.throws(() => cleanLayout('x', [{ id: 'a', x: 14, y: 0, w: 4, h: 4 }]), /outside/);
  assert.throws(() => cleanLayout('x', [{ id: '<b>', x: 0, y: 0, w: 4, h: 4 }]), /Unknown widget/);
});

// @ts-ignore
import { bestGrid } from '../public/operator/panels/big-screen.js';

test('big screen thumbnails: the grid that gives the biggest 16:9 thumbnails, never bigger than the space', () => {
  assert.deepEqual(bestGrid(3, 900, 160), { cols: 3, tw: 284 });   // wide and short: one row, limited by height
  assert.equal(bestGrid(3, 170, 400).cols, 1);                      // narrow and tall: one column
  assert.equal(bestGrid(4, 600, 340).cols, 2);                      // a fourth view: 2 × 2
  for (const [n, w, h] of [[3, 170, 182], [3, 900, 160], [5, 300, 300]]) {
    const { cols, tw } = bestGrid(n, w, h);
    const rows = Math.ceil(n / cols);
    assert.ok(cols * tw + (cols - 1) * 10 <= w + 0.5 && rows * tw * 9 / 16 + (rows - 1) * 10 <= h + 0.5, `${n} in ${w}×${h}`);
  }
});
