import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanRender, DEFAULT_RENDER } from '../public/layout/render-settings.js';

test('cleanRender: one complete set per module system; endoTRAX default is the tuned look', () => {
  const s = cleanRender(null);
  assert.deepEqual(s, DEFAULT_RENDER);
  assert.deepEqual(Object.keys(s).sort(), ['endotrax', 'kyosho', 'kyosho30']);
  assert.equal(s.endotrax.fov, 75);
  assert.equal(s.endotrax.elevation, 30);
  assert.equal(s.endotrax.turnSeconds, 12);
  assert.equal(s.endotrax.exposure, 0.42);
  assert.equal(s.endotrax.tileRoughness, 0.48);
  assert.equal(s.kyosho.grain, 39);
});

test('cleanRender: the systems are independent', () => {
  const s = cleanRender({ kyosho: { exposure: 1.4, key: 3 } });
  assert.equal(s.kyosho.exposure, 1.4);
  assert.equal(s.kyosho.key, 3);
  assert.equal(s.endotrax.exposure, DEFAULT_RENDER.endotrax.exposure);
});

test('cleanRender: clamps ranges, drops unknown keys, systems and junk', () => {
  const s = cleanRender({ endotrax: { fov: 500, key: 'bright', hack: 1, grain: -5 }, lego: { fov: 40 } });
  assert.equal(s.endotrax.fov, 110);
  assert.equal(s.endotrax.key, DEFAULT_RENDER.endotrax.key);
  assert.equal('hack' in s.endotrax, false);
  assert.equal(s.endotrax.grain, 0);
  assert.equal('lego' in s, false);
});

test('cleanRender: the older single-set format applies its scene to both systems, materials per system', () => {
  const s = cleanRender({ fov: 60, exposure: 0.9, materials: { endotrax: { gloss: 0.5 }, kyosho: { gloss: 0.2 } } });
  assert.equal(s.endotrax.fov, 60);
  assert.equal(s.kyosho.fov, 60);
  assert.equal(s.kyosho.exposure, 0.9);
  assert.equal(s.endotrax.gloss, 0.5);
  assert.equal(s.kyosho.gloss, 0.2);
});
