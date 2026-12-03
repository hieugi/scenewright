// Tests for scenewright-procedural templates/follow-camera.js (SmoothDamp, camera window, look-ahead, springs, sight assist).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  smoothDamp, windowPull, FollowCamera, fovForSpeed, makeSpring, springKick, springStep, rollFromYawRate, SightAssist,
} from '../plugin/scenewright/skills/scenewright-procedural/templates/follow-camera.js';

test('smoothDamp converges without overshoot and trails a moving target by ~v·smoothTime', () => {
  let x = 0, v = 0, max = 0;
  for (let i = 0; i < 240; i++) { ({ value: x, vel: v } = smoothDamp(x, 1, v, 0.3, 1 / 60)); max = Math.max(max, x); }
  assert.ok(max <= 1 + 1e-9 && Math.abs(x - 1) < 1e-3);
  let p = 0, pv = 0, t = 0;
  for (let i = 0; i < 600; i++) { t += 2 / 60; ({ value: p, vel: pv } = smoothDamp(p, t, pv, 0.3, 1 / 60)); }
  assert.ok(Math.abs((t - p) - 2 * 0.3) < 0.05, `lag ${t - p}`);
});

test('window: nothing inside the still zone, smooth pickup in the soft zone', () => {
  assert.equal(windowPull(0.5, 1, 2.2), 0);
  assert.ok(windowPull(1.5, 1, 2.2) > 0 && windowPull(1.5, 1, 2.2) < 0.5);
  assert.ok(windowPull(-2.0, 1, 2.2) < 0);
});

test('camera rests while the subject idles inside the still zone', () => {
  const cam = new FollowCamera({ x: 0, y: 0, z: 0 });
  for (let i = 0; i < 120; i++) cam.update(1 / 60, { x: 0.8 * Math.sin(i / 10), y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
  assert.ok(Math.abs(cam.focus.x) < 1e-9);
});

test('the subject never crosses the hard edge, and the camera leads after steady movement', () => {
  const cam = new FollowCamera({ x: 0, y: 0, z: 0 }); let x = 0, maxOff = 0, leadSeen = 0;
  for (let i = 0; i < 600; i++) {
    x += 6 / 60; cam.update(1 / 60, { x, y: 0, z: 0 }, { x: 6, y: 0, z: 0 });
    maxOff = Math.max(maxOff, x - cam.focus.x);
    if (i > 400) leadSeen = Math.min(leadSeen, x - cam.focus.x);
  }
  assert.ok(maxOff <= 2.2 + 1e-9);
  assert.ok(x - cam.focus.x < 0.5, `subject should sit behind the focus (lead), offset ${x - cam.focus.x}`);
});

test('FOV widens with speed; punch spring returns to rest; roll clamps', () => {
  assert.equal(fovForSpeed(0), 58); assert.equal(fovForSpeed(100), 71);
  const s = springKick(makeSpring(), 3); let peak = 0;
  for (let i = 0; i < 120; i++) peak = Math.max(peak, springStep(s, 1 / 60));
  assert.ok(peak > 0.05 && Math.abs(s.x) < 1e-3);
  assert.equal(rollFromYawRate(100), -0.09);
});

test('sight assist picks the gentlest clear offset after the block time and releases later', () => {
  const sa = new SightAssist(); let wall = true;
  const blocked = o => (wall && o.pitch === 0 && o.yaw === 0) ? 3 : (wall && o.pitch < 0.1 && o.yaw === 0 ? 2 : 0);
  let tgt; for (let i = 0; i < 20; i++) tgt = sa.update(1 / 60, blocked);
  assert.deepEqual(tgt, { pitch: 0, yaw: 0 });                    // not yet: 0.33 s < 0.4 s
  for (let i = 0; i < 30; i++) tgt = sa.update(1 / 60, blocked);
  assert.equal(tgt.yaw, 0.122);                                    // pitch +5° is still blocked; yaw +7° is clear
  wall = false; for (let i = 0; i < 60; i++) tgt = sa.update(1 / 60, blocked);
  assert.deepEqual(tgt, { pitch: 0, yaw: 0 });
});
