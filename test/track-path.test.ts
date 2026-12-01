import { test } from 'node:test';
import assert from 'node:assert/strict';
import { racingLine } from '../public/layout/track-path.js';

const loop = (path: number[][]) => path.map((p, i) => [...p, ...path[(i + 1) % path.length]]).filter(([a, b, c, d]) => Math.abs(a - c) + Math.abs(b - d) === 1);
const ring = [[0, 0], [1, 0], [2, 0], [3, 0], [3, 1], [3, 2], [2, 2], [1, 2], [0, 2], [0, 1]];

test('racingLine: follows the loop from the finish line in its direction', () => {
  const layout = { brand: 'endotrax', cols: 8, rows: 8, cells: ring, links: loop(ring), finish: { x: 2, y: 0, axis: 'x', dir: 1 } };
  const pts = racingLine(layout)!;
  assert.equal(pts.length, ring.length);
  assert.deepEqual(pts[0], [2.5, 1]);          // on the finish print
  assert.deepEqual(pts[1], [5, 1]);            // finish tile 2 is in cell (1,0); next is cell (2,0), heading +x
  assert.deepEqual(pts[2], [7, 1]);            // the corner cell (3,0)
  assert.deepEqual(pts[3], [7, 3]);            // then down
});

test('racingLine: the other direction goes the other way round', () => {
  const layout = { brand: 'endotrax', cols: 8, rows: 8, cells: ring, links: loop(ring), finish: { x: 2, y: 0, axis: 'x', dir: -1 } };
  const pts = racingLine(layout)!;
  assert.deepEqual(pts[1], [1, 1]);            // cell (0,0)
  assert.deepEqual(pts[2], [1, 3]);            // down the left side
});

test('racingLine: without a finish line it still finds the loop', () => {
  const pts = racingLine({ brand: 'kyosho', cols: 8, rows: 8, cells: ring, links: loop(ring), finish: null })!;
  assert.equal(pts.length, ring.length);
});

test('racingLine: a drawing that is not a loop gives null', () => {
  const line = [[0, 0], [1, 0], [2, 0], [3, 0]];
  const links = [[0, 0, 1, 0], [1, 0, 2, 0], [2, 0, 3, 0]];
  assert.equal(racingLine({ brand: 'endotrax', cols: 8, rows: 8, cells: line, links, finish: null }), null);
  assert.equal(racingLine({ brand: 'endotrax', cols: 8, rows: 8, cells: [], links: [], finish: null }), null);
});
