import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carDriverName, displayName, shortName } from '../public/client.js';

test('a generic driver name is built from the car, and is never cut to an initial', () => {
  const name = carDriverName({ id: '1', name: 'Pink Trackday' });
  assert.equal(name, 'Driver of Pink Trackday');
  assert.equal(displayName(name), 'Driver of Pink Trackday');
  assert.equal(shortName(name), 'Pink Trackday');
  assert.equal(carDriverName({ id: '3', name: ' ' }), 'Driver of Car 3');
});

test("people's names are shortened as before", () => {
  assert.equal(displayName('Mary Ann Smith'), 'Mary Ann S.');
  assert.equal(shortName('Alex Morgan'), 'Alex');
});
