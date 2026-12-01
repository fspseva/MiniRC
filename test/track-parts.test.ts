import { test } from 'node:test';
import assert from 'node:assert/strict';
import { partsList } from '../public/layout/track-parts.js';
import { finishSpots, deriveModules } from '../public/layout/track-layout.js';

type Cell = [number, number];
const path = (cells: Cell[]) => cells.slice(1).map((c, i) => [...cells[i], ...c] as [number, number, number, number]);

test('partsList: the Kyosho 40-tile kit is 26 straight + 2 checker + 6 outside + 6 inside turns', () => {
  const cells: Cell[] = [[0, 0], [1, 0], [2, 0], [3, 0], [0, 1], [1, 1], [2, 1], [3, 1], [2, 2], [3, 2]];
  const loop: Cell[] = [[0, 0], [1, 0], [2, 0], [3, 0], [3, 1], [3, 2], [2, 2], [2, 1], [1, 1], [0, 1], [0, 0]];
  const layout: any = { brand: 'kyosho', cols: 8, rows: 8, cells, links: path(loop), finish: null };
  layout.finish = { ...finishSpots(layout)[0], dir: 1 };
  const { counts, odd, tiles } = partsList(layout);
  assert.deepEqual(counts, { straight: 26, finish: 2, outside: 6, inside: 6 });
  assert.equal(odd, 0);
  assert.equal(tiles.length, deriveModules(layout).tiles.length);
});

test('partsList: without a finish line there is no checker piece', () => {
  const cells: Cell[] = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const layout: any = { brand: 'endotrax', cols: 8, rows: 8, cells, links: path([...cells, [0, 0]]), finish: null };
  const { counts } = partsList(layout);
  assert.equal(counts.finish, 0);
  assert.equal(counts.straight + counts.outside + counts.inside, 16);
});
