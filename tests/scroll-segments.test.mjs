// Tests for scenewright-procedural templates/scroll-segments.js: the pure part (rests, player, wheel bursts, swipes,
// keys, scroll map) and the DOM part driven by a fake window on a simulated clock (no browser, no wall time).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  makeRests, nextRest, nearestRest, atRest, createPlayer, createWheelGrouper, wheelPx, swipeDir, keyAction,
  trackTravel, scrollMap, mountScrollSegments,
} from '../plugin/scenewright/skills/scenewright-procedural/templates/scroll-segments.js';

const RESTS = [0, 6.9, 11.6, 14.3, 19.3];
const DT = 1 / 60;
const run = (p, max = 3000) => { const log = []; for (let i = 0; i < max && p.state.mode !== 'idle'; i++) { p.step(DT); log.push({ t: p.state.t, v: p.state.v, mode: p.state.mode }); } return log; };

test('rest lookup: next in each direction, nearest, at rest, input checks', () => {
  const R = makeRests([{ t: 11.6 }, 0, { t: 6.9 }]);
  assert.deepEqual(R, [0, 6.9, 11.6]);
  assert.equal(nextRest(R, 0, 1), 6.9);
  assert.equal(nextRest(R, 6.9, 1), 11.6);
  assert.equal(nextRest(R, 8, -1), 6.9);
  assert.equal(nextRest(R, 11.6, 1), null);
  assert.equal(nextRest(R, 0, -1), null);
  assert.equal(nearestRest(R, 9.1), 6.9);
  assert.equal(nearestRest(R, 9.4), 11.6);
  assert.ok(atRest(R, 6.9) && !atRest(R, 7));
  assert.throws(() => makeRests([1]), RangeError);
  assert.throws(() => makeRests([0, NaN]), RangeError);
});

test('one gesture plays at real speed and lands exactly on the next rest point', () => {
  const p = createPlayer(RESTS, { ramp: 0.2 });
  assert.equal(p.gesture(1), 'play');
  const log = run(p);
  assert.equal(p.state.t, 6.9);
  assert.equal(p.state.mode, 'idle');
  const cruise = log.filter((x) => Math.abs(x.v) > 0.999);
  assert.ok(cruise.length > 300, 'most of the run is at 1x');
  assert.ok(Math.max(...log.map((x) => Math.abs(x.v))) <= 1 + 1e-9, 'never faster than real time');
  const took = log.length * DT;
  assert.ok(Math.abs(took - (6.9 + 0.2)) < 0.1, `took ${took}s, expected about the span plus one ramp`);
  for (let i = 1; i < log.length; i++) assert.ok(log[i].t >= log[i - 1].t, 'monotonic');
});

test('a same-direction gesture mid-play extends without stopping; an opposite one reverses to where it came from', () => {
  const p = createPlayer(RESTS);
  p.gesture(1); for (let i = 0; i < 120; i++) p.step(DT);
  assert.equal(p.gesture(1), 'extend');
  assert.equal(p.state.target, 11.6);
  const log = run(p);
  assert.equal(p.state.t, 11.6);
  assert.ok(!log.slice(0, -1).some((x) => x.mode === 'idle' || Math.abs(x.v) < 1e-9 && Math.abs(x.t - 6.9) < 1e-6), 'no stop at 6.9');
  p.gesture(1); for (let i = 0; i < 60; i++) p.step(DT);
  assert.equal(p.gesture(-1), 'reverse');
  assert.equal(p.state.target, 11.6);
  run(p);
  assert.equal(p.state.t, 11.6);
});

test('gestures past the ends do nothing; the hand scrubs and settles on the nearest rest point', () => {
  const p = createPlayer(RESTS);
  assert.equal(p.gesture(-1), 'none');
  p.place(19.3); assert.equal(p.gesture(1), 'none');
  p.hand(9.0); assert.equal(p.state.mode, 'hand'); assert.equal(p.step(DT), 0, 'nothing plays while held');
  assert.equal(p.settle(), 'play'); assert.equal(p.state.target, 6.9);
  run(p); assert.equal(p.state.t, 6.9);
  p.hand(99); assert.equal(p.state.t, 19.3, 'clamped to the last rest');
  assert.equal(p.settle(), 'idle');
});

test('Home / End and reduced motion cross-fade; a gesture during a fade is queued', () => {
  const p = createPlayer(RESTS, { fadeDur: 0.6 });
  assert.equal(p.fadeTo(19.3), 'fade');
  p.step(0.3); assert.equal(p.state.mode, 'fade'); assert.ok(Math.abs(p.state.fade.k - 0.5) < 1e-9);
  run(p); assert.equal(p.state.t, 19.3);
  p.place(0);
  assert.equal(p.gestureFade(1), 'fade'); assert.equal(p.state.fade.to, 6.9);
  p.step(0.1); assert.equal(p.gestureFade(1), 'queued');
  p.step(0.5); assert.equal(p.state.mode, 'fade', 'the queued gesture starts the next fade'); assert.equal(p.state.fade.to, 11.6);
  run(p); assert.equal(p.state.t, 11.6);
  assert.equal(p.settle(true), 'idle');
  p.hand(13); assert.equal(p.settle(true), 'fade', 'reduced motion: the release fades too');
});

test('wheel bursts: one flick with an inertia tail is one gesture; a gap, a turn or a fresh flick starts another', () => {
  const w = createWheelGrouper({ gap: 180, min: 10 });
  const flick = [2, 5, 11, 22, 34, 40, 37, 31, 25, 20, 16, 12, 9, 7, 5, 4, 3, 2, 2, 1, 1, 1];
  let fired = flick.map((d, i) => w.feed(d, i * 16)).filter(Boolean);
  assert.deepEqual(fired, [1]);
  // a long decaying tail with no gap: still one
  fired = Array.from({ length: 80 }, (_, i) => w.feed(Math.max(1, Math.round(40 * Math.exp(-i / 15))), 2000 + i * 16)).filter(Boolean);
  assert.deepEqual(fired, [1]);
  // after a gap: a new gesture
  assert.equal(w.feed(30, 5000), 1);
  // a turn inside the gap: a new gesture the other way
  assert.equal(w.feed(-30, 5016), -1);
  // a fresh flick on top of a decayed tail
  const w2 = createWheelGrouper();
  const seq = [30, 40, 30, 15, 8, 4, 3, 2, 60];
  fired = seq.map((d, i) => w2.feed(d, i * 20)).filter(Boolean);
  assert.deepEqual(fired, [1, 1]);
  // a stray 1-px nudge does nothing
  const w3 = createWheelGrouper();
  assert.equal(w3.feed(1, 0), 0);
  assert.equal(w3.feed(0, 10), 0);
  assert.ok(w3.continues(1, 100) && !w3.continues(-1, 100) && !w3.continues(1, 400));
});

test('wheel units, swipes and keys', () => {
  assert.equal(wheelPx(3, 1, 800), 48);
  assert.equal(wheelPx(1, 2, 800), 800);
  assert.equal(wheelPx(100, 0, 800), 100);
  assert.equal(swipeDir(40, 300, 800), 1);
  assert.equal(swipeDir(-40, 300, 800), -1);
  assert.equal(swipeDir(20, 200, 800), 0, 'short and slow');
  assert.equal(swipeDir(20, 40, 800), 1, 'short but a flick');
  assert.equal(swipeDir(40, 300, 1920), 0, 'tall screens need 4 % of the height');
  assert.deepEqual(keyAction('PageDown'), { dir: 1 });
  assert.deepEqual(keyAction(' ', true), { dir: -1 });
  assert.deepEqual(keyAction('End'), { to: 'last' });
  assert.equal(keyAction('a'), null);
});

test('scroll map: round trip, clamping, range', () => {
  assert.equal(trackTravel(1000, 20, 0.3), 6000);
  const m = scrollMap({ top: 400, travel: 6000, tEnd: 20 });
  for (const t of [0, 3.3, 12, 20]) assert.ok(Math.abs(m.tOfY(m.yOfT(t)) - t) < 1e-9);
  assert.equal(m.yOfT(25), 6400);
  assert.equal(m.tOfY(0), 0);
  assert.ok(m.inRange(400) && m.inRange(6401) && !m.inRange(390) && !m.inRange(6410));
  assert.throws(() => scrollMap({ travel: 0, tEnd: 1 }), RangeError);
});

// ---- the DOM part on a fake window ------------------------------------------------------------------------------
function fakeWindow() {
  const h = {}, rafs = [];
  const win = {
    scrollY: 0, innerHeight: 800, clock: 0,
    addEventListener(k, f) { (h[k] = h[k] || []).push(f); },
    removeEventListener(k, f) { h[k] = (h[k] || []).filter((x) => x !== f); },
    scrollTo({ top }) { win.scrollY = top; win.pendingScroll = true; },
    requestAnimationFrame(f) { rafs.push(f); return rafs.length; },
    cancelAnimationFrame() { rafs.length = 0; },
    emit(k, e = {}) { const ev = { prevented: false, preventDefault() { this.prevented = true; }, cancelable: true, timeStamp: win.clock, ...e }; for (const f of h[k] || []) f(ev); return ev; },
    /** One display frame: the browser's scroll event for a scroll made last frame, then the frame callbacks. */
    frame() {
      win.clock += 1000 / 60;
      if (win.pendingScroll) { win.pendingScroll = false; win.emit('scroll'); }
      const fs = rafs.splice(0); for (const f of fs) f(win.clock);
    },
    userScroll(y) { win.scrollY = y; win.emit('scroll'); },
    handlers: h,
  };
  return win;
}
function mount(extra = {}) {
  const win = fakeWindow(), frames = [];
  const api = mountScrollSegments({
    rests: RESTS, win, now: () => win.clock, layout: () => ({ top: 0, viewportH: win.innerHeight }),
    onFrame: (f) => frames.push({ ...f, y: win.scrollY }), ...extra,
  });
  const until = (pred, max = 3000) => { let n = 0; while (!pred() && n < max) { win.frame(); n++; } return n; };
  return { win, api, frames, until };
}

test('DOM: a wheel flick plays to the next rest point and the scroll bar follows t every frame', () => {
  const { win, api, frames, until } = mount();
  const m = api.map();
  assert.equal(m.travel, trackTravel(800, 19.3));
  for (const d of [3, 12, 30, 40, 30, 18, 9, 5, 2, 1]) { const e = win.emit('wheel', { deltaY: d, deltaMode: 0, deltaX: 0 }); assert.ok(e.prevented); win.clock += 16; }
  until(() => api.player.state.mode === 'idle');
  assert.equal(api.player.state.t, 6.9);
  assert.equal(api.player.state.gestures, 1);
  assert.ok(Math.abs(win.scrollY - m.yOfT(6.9)) < 0.5);
  for (const f of frames.filter((x) => x.mode === 'play')) assert.ok(Math.abs(f.y - m.yOfT(f.t)) < 0.5, 'scroll position = map(t)');
  // the scroll events the page caused are not taken for the reader's hand
  assert.ok(!frames.some((f) => f.mode === 'hand'));
});

test('DOM: a dragged scroll bar scrubs, and on release plays to the nearest rest point', () => {
  const { win, api, until } = mount();
  const m = api.map();
  win.emit('pointerdown');
  win.userScroll(m.yOfT(13.5));
  assert.equal(api.player.state.mode, 'hand');
  for (let i = 0; i < 30; i++) win.frame();
  assert.equal(api.player.state.mode, 'hand', 'held: no settle');
  win.emit('pointerup');
  until(() => api.player.state.mode === 'idle');
  assert.equal(api.player.state.t, 14.3);
  assert.ok(Math.abs(win.scrollY - m.yOfT(14.3)) < 0.5);
});

test('DOM: keys and swipes; Home / End cross-fade; reduced motion cross-fades; native outside the film', () => {
  const { win, api, frames, until } = mount();
  assert.ok(win.emit('keydown', { key: 'PageDown' }).prevented);
  until(() => api.player.state.mode === 'idle');
  assert.equal(api.player.state.t, 6.9);
  win.emit('keydown', { key: 'End' });
  assert.equal(api.player.state.mode, 'fade');
  until(() => api.player.state.mode === 'idle');
  assert.equal(api.player.state.t, 19.3);
  assert.ok(frames.some((f) => f.mode === 'fade' && f.fade && f.fade.to === 19.3));
  // at the end card a forward gesture is the page's (the end area scrolls natively)
  assert.ok(!win.emit('keydown', { key: 'ArrowDown' }).prevented);
  assert.ok(!win.emit('wheel', { deltaY: 40, deltaMode: 0, deltaX: 0 }).prevented);
  // a swipe up from the end card
  win.emit('touchstart', { touches: [{ clientX: 100, clientY: 300 }] });
  const mv = win.emit('touchmove', { touches: [{ clientX: 100, clientY: 400 }] });
  assert.ok(mv.prevented);
  win.clock += 120;
  win.emit('touchend', { changedTouches: [{ clientX: 100, clientY: 420 }] });
  until(() => api.player.state.mode === 'idle');
  assert.equal(api.player.state.t, 14.3);
  // focused text fields keep their keys
  assert.ok(!win.emit('keydown', { key: ' ', target: { tagName: 'INPUT' } }).prevented);
  api.dispose();
  assert.equal(win.handlers.wheel.length, 0);

  const r = mount({ reduced: () => true });
  r.win.emit('keydown', { key: 'ArrowDown' });
  assert.equal(r.api.player.state.mode, 'fade');
  r.until(() => r.api.player.state.mode === 'idle');
  assert.equal(r.api.player.state.t, 6.9);
  assert.ok(!r.frames.some((f) => f.mode === 'play'), 'reduced motion never plays the story between rests');
});
