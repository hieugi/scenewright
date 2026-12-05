// Tests for plugin/scenewright/skills/scenewright-models/templates/model-fit.js (pure maths, no Three.js needed)
// Run: node --test "tests/*.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../plugin/scenewright/skills/scenewright-models/templates/model-fit.js';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≉ ${b}`);

test('fitScale from one real dimension', () => {
  near(F.fitScale([33, 2, 33], { maxXZ: 0.33 }), 0.01); // pizza scanned in cm
  near(F.fitScale([0.1, 0.3, 0.1], { height: 0.27 }), 0.9); // oil bottle
  near(F.fitScale([2, 1, 4], 1), 0.25); // number = maxDim
  near(F.fitScale([2, 1, 4], { width: 1 }), 0.5);
  near(F.fitScale([2, 1, 4], {}), 1);
  assert.throws(() => F.fitScale([0, 0, 0], { height: 1 }), /is zero/);
});

test('placeOffset: bottom on the surface, XZ centre on the placement point', () => {
  assert.deepEqual(F.placeOffset([-1, 2, 3], [1, 4, 5], [0, 0.75, 0]), [0, -1.25, -4]);
  assert.deepEqual(F.placeOffset([0, 0, 0], [2, 2, 2], [10, 0, 0], 'center'), [9, -1, -1]);
});

test('unit constants and Z-up', () => {
  assert.equal(F.UNIT_SCALE.cm, 0.01);
  near(F.Z_UP_TO_Y_UP[0], -Math.PI / 2);
});

test('screenDiameterPx and textureSizeFor', () => {
  // pizza radius 0.165 m, 0.5 m away, fov 45°, 1080 px screen → about 900 px
  const px = F.screenDiameterPx(0.165, 0.5, 45, 1080);
  assert.ok(px > 850 && px < 1000, String(px));
  assert.equal(F.screenDiameterPx(1, 0.5, 45, 1080), 1080); // camera inside the object
  assert.equal(F.textureSizeFor(px), 1024);
  assert.equal(F.textureSizeFor(1500), 2048);
  assert.equal(F.textureSizeFor(5000), 2048); // default cap
  assert.equal(F.textureSizeFor(5000, 4096), 4096);
  assert.equal(F.textureSizeFor(10), 256);
});
