// scroll-segments.js — a film that is also a scroll page: one segment per gesture (read with
// references/recipes/scroll-segment-player.md; tested in tests/scroll-segments.test.mjs).
//
// The film has rest points: calm, complete frames at the end of each story segment. One gesture (a wheel or trackpad
// burst, a swipe, an arrow / Page / Space key) plays the film at real speed (1 film second per second) to the next rest
// point in its direction, and the page's scroll position is driven from the film time, so the scroll bar moves by
// itself and never rests between two rest points. A same-direction gesture while it plays extends the run to the
// following rest point without stopping; an opposite one turns round to the rest point it came from. Dragging the
// scroll bar scrubs; on release the film plays to the nearest rest point. Home and End cross-fade; with reduced motion
// every gesture cross-fades to the next rest point instead of playing the story between.
//
// Why: scrubbing a film by scroll position stalls it half-way wherever the reader stops, loses its timing (every reader
// scrolls at another speed) and its sound (events fire at the wrong pace or not at all).
//
// Pure part (no DOM; Node and browsers): rest lookup, the player, wheel-burst grouping, swipe and key classification,
// scroll position <-> film time. DOM part: mountScrollSegments(), which takes a `win` object (window by default) so
// tests can drive it with a fake. Written for scenewright.

// ---------------------------------------------------------------------------------------------------------------
// Rest points
// ---------------------------------------------------------------------------------------------------------------

/** Rest points in film seconds, sorted; accepts numbers or { t } objects (a storyboard's rest list). */
export function makeRests(list) {
  const r = [...list].map((x) => (typeof x === 'number' ? x : x.t)).sort((a, b) => a - b);
  if (r.length < 2 || r.some((x) => !Number.isFinite(x))) throw new RangeError('makeRests: need at least two finite rest points');
  return r;
}
/** The first rest point strictly beyond t in direction dir (+1 forward, -1 back), or null at the end. */
export function nextRest(rests, t, dir, eps = 1e-6) {
  if (dir > 0) { for (const r of rests) if (r > t + eps) return r; return null; }
  for (let i = rests.length - 1; i >= 0; i--) if (rests[i] < t - eps) return rests[i];
  return null;
}
/** The rest point nearest to t (the earlier one on a tie). */
export const nearestRest = (rests, t) => rests.reduce((a, r) => (Math.abs(r - t) < Math.abs(a - t) ? r : a), rests[0]);
export const atRest = (rests, t, eps = 1e-6) => rests.some((r) => Math.abs(r - t) <= eps);

// ---------------------------------------------------------------------------------------------------------------
// The player
// ---------------------------------------------------------------------------------------------------------------

/**
 * state: t (film s), v (film s per wall s), target (null when idle), mode 'idle' | 'play' | 'hand' | 'fade',
 * fade { from, to, k, dur } (k 0..1; draw a cross-fade of the frames at `from` and `to`), gestures (count).
 * speed 1 = real time; ramp: seconds of ease at each end of a run (acceleration = speed / ramp).
 */
export function createPlayer(rests, { speed = 1, ramp = 0.2, fadeDur = 0.6 } = {}) {
  const R = makeRests(rests), A = speed / ramp, first = R[0], last = R[R.length - 1];
  const s = { t: first, v: 0, target: null, mode: 'idle', fade: null, pending: 0, gestures: 0 };
  const clampT = (t) => Math.min(last, Math.max(first, t));
  const idle = () => { s.mode = 'idle'; s.target = null; s.v = 0; s.fade = null; };

  /** A gesture in direction dir: 'play' | 'extend' | 'reverse' | 'queued' | 'none' (nothing that way: let the page
   * scroll natively). */
  function gesture(dir) {
    s.gestures++;
    if (s.mode === 'fade') { s.pending = dir; return 'queued'; }
    if (s.mode === 'play' && s.target !== null) {
      const heading = Math.sign(s.target - s.t) || Math.sign(s.v);
      if (heading === dir) { const n = nextRest(R, s.target, dir); if (n === null) return 'none'; s.target = n; return 'extend'; }
      const back = nextRest(R, s.t, dir); if (back === null) return 'none';
      s.target = back; return 'reverse';
    }
    const n = nextRest(R, s.t, dir); if (n === null) return 'none';
    s.target = n; s.mode = 'play'; return 'play';
  }
  /** Cross-fade to rest point r (Home, End, reduced motion). */
  function fadeTo(r, dur = fadeDur) {
    if (Math.abs(r - s.t) < 1e-6 && s.mode !== 'fade') { idle(); return 'none'; }
    s.fade = { from: s.mode === 'fade' && s.fade ? s.fade.to : s.t, to: r, k: 0, dur };
    s.mode = 'fade'; s.target = r; s.v = 0; return 'fade';
  }
  /** Reduced motion: a gesture cross-fades to the next rest point. */
  function gestureFade(dir) {
    s.gestures++;
    if (s.mode === 'fade') { s.pending = dir; return 'queued'; }
    const n = nextRest(R, s.t, dir); if (n === null) return 'none';
    return fadeTo(n);
  }
  /** The reader drags the scroll bar: t follows the hand, nothing plays. */
  function hand(t) { s.mode = 'hand'; s.t = clampT(t); s.v = 0; s.target = null; s.fade = null; }
  /** The hand lets go: play to the nearest rest point (or cross-fade there with `fade`). */
  function settle(fade = false) {
    const r = nearestRest(R, s.t);
    if (Math.abs(r - s.t) < 1e-6) { s.t = r; idle(); return 'idle'; }
    if (fade) return fadeTo(r);
    s.target = r; s.mode = 'play'; return 'play';
  }
  /** Place t without playing (load, or the end of a full-film playback). */
  function place(t) { s.t = clampT(t); idle(); }

  /** Advance by dt seconds of wall time; returns the film-time step taken. */
  function step(dt) {
    const t0 = s.t;
    if (s.mode === 'fade') {
      const f = s.fade; f.k = Math.min(1, f.k + dt / f.dur);
      s.t = f.from + (f.to - f.from) * f.k; // for the scroll bar only; the picture is a cross-fade of the two rests
      if (f.k >= 1) {
        s.t = f.to; idle();
        if (s.pending) { const d = s.pending; s.pending = 0; s.gestures--; gestureFade(d); }
      }
      return s.t - t0;
    }
    if (s.mode !== 'play' || s.target === null) { s.v = 0; return 0; }
    const rem = s.target - s.t, dir = Math.sign(rem);
    // full speed, or the braking curve that stops exactly on the target (constant deceleration A)
    const want = dir * Math.min(speed, Math.sqrt(2 * A * Math.abs(rem)));
    if (Math.sign(want) === Math.sign(s.v) && Math.abs(want) < Math.abs(s.v)) s.v = want; // braking: follow the curve
    else s.v += Math.max(-A * dt, Math.min(A * dt, want - s.v));                       // speeding up or turning
    const d = s.v * dt;
    if ((dir > 0 && s.t + d >= s.target) || (dir < 0 && s.t + d <= s.target) || Math.abs(rem) < 1e-5) { s.t = s.target; idle(); }
    else s.t += d;
    return s.t - t0;
  }
  return { state: s, rests: R, first, last, gesture, gestureFade, fadeTo, hand, settle, place, step, clampT };
}

// ---------------------------------------------------------------------------------------------------------------
// Input classification
// ---------------------------------------------------------------------------------------------------------------

/**
 * Wheel events to gestures. A trackpad flick sends a burst (rising, then a decaying inertia tail): one gesture. A new
 * gesture starts after a gap of `gap` ms, on a change of direction, or inside a long tail when the deltas jump back up
 * after decaying (a fresh flick on top of the tail). A burst fires once its deltas add up to `min` px. Feed it the
 * event's own timeStamp, not the time the handler ran: a busy frame delays the handler, not the input, and would split
 * one flick into two gestures.
 */
export function createWheelGrouper({ gap = 180, min = 10, refire = 2.5 } = {}) {
  const g = { last: -Infinity, dir: 0, acc: 0, fired: false, lastMag: 0, peak: 0, start: 0, bursts: 0 };
  /** One wheel event (deltaY in px, time in ms): +1 / -1 when it starts a gesture, else 0. */
  function feed(dy, now) {
    const mag = Math.abs(dy), dir = Math.sign(dy);
    if (!dir) return 0;
    const fresh = now - g.last > gap || dir !== g.dir
      || (g.fired && now - g.start > 120 && g.lastMag < 0.6 * g.peak && mag > refire * Math.max(1, g.lastMag) && mag >= 20);
    if (fresh) { g.dir = dir; g.acc = 0; g.fired = false; g.peak = 0; g.start = now; g.bursts++; }
    g.acc += mag; g.lastMag = mag; g.peak = Math.max(g.peak, mag); g.last = now;
    if (!g.fired && g.acc >= min) { g.fired = true; return dir; }
    return 0;
  }
  /** True when an event at `now` going `dir` continues the current burst. */
  const continues = (dir, now) => now - g.last <= gap && dir === g.dir;
  const reset = () => Object.assign(g, { last: -Infinity, dir: 0, acc: 0, fired: false, lastMag: 0, peak: 0 });
  return { feed, continues, reset, state: g };
}
/** A wheel event's vertical delta in px (deltaMode 1 = lines, 2 = pages). */
export const wheelPx = (deltaY, deltaMode, viewportH) => deltaY * (deltaMode === 1 ? 16 : deltaMode === 2 ? viewportH : 1);

/** A finished swipe (dy = start y - end y, px; ms its duration): +1 / -1 when it counts as a gesture, else 0. */
export function swipeDir(dy, ms, viewportH, { minPx = 30, minFrac = 0.04, flickPx = 15, flickSpeed = 0.35 } = {}) {
  const far = Math.abs(dy) >= Math.max(minPx, minFrac * viewportH);
  const flick = Math.abs(dy) >= flickPx && Math.abs(dy) / Math.max(1, ms) > flickSpeed;
  return far || flick ? Math.sign(dy) : 0;
}
/** A key: { dir: ±1 } (arrows, Page, Space / Shift+Space), { to: 'first' | 'last' } (Home / End), or null. */
export function keyAction(key, shift = false) {
  if (key === 'Home') return { to: 'first' };
  if (key === 'End') return { to: 'last' };
  if (key === 'ArrowDown' || key === 'PageDown' || (key === ' ' && !shift)) return { dir: 1 };
  if (key === 'ArrowUp' || key === 'PageUp' || (key === ' ' && shift)) return { dir: -1 };
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// Scroll position <-> film time
// ---------------------------------------------------------------------------------------------------------------

/** Track length in px: `pace` viewport heights per film second (only the thumb size and the drag gearing follow it). */
export const trackTravel = (viewportH, tEnd, pace = 0.3) => Math.max(1, Math.round(pace * tEnd * viewportH));
/**
 * Linear map between the film's scroll range [top, top + travel] and film time [tStart, tEnd]. Outside the range
 * tOfY clamps; `inRange(y)` says whether the film owns that position (above and below it the page scrolls natively).
 */
export function scrollMap({ top = 0, travel, tStart = 0, tEnd }) {
  const span = tEnd - tStart;
  if (!(travel > 0) || !(span > 0)) throw new RangeError('scrollMap: travel and tEnd - tStart must be > 0');
  const tOfY = (y) => tStart + span * Math.min(1, Math.max(0, (y - top) / travel));
  const yOfT = (t) => top + ((Math.min(Math.max(t, tStart), tEnd) - tStart) / span) * travel;
  return { top, travel, tStart, tEnd, endY: top + travel, tOfY, yOfT, inRange: (y, slack = 2) => y >= top - slack && y <= top + travel + slack };
}

// ---------------------------------------------------------------------------------------------------------------
// DOM part
// ---------------------------------------------------------------------------------------------------------------

/**
 * Wires the player to the page. `layout()` returns { top, viewportH }: where the film's scroll range starts on the page
 * (the sticky stage's track) and the viewport height. `onTravel(px)` lets the page size its track (height = viewport +
 * px). `onFrame({ t, mode, fade, v })` draws (mode 'fade': cross-fade fade.from -> fade.to by fade.k). `reduced()` reads
 * prefers-reduced-motion. With `loop: false` the page calls tick(dt) from its own frame loop (an ambient layer).
 * Returns { player, tick, measure, gesture, dispose, map() }.
 */
export function mountScrollSegments({
  rests, layout, onFrame, onTravel = () => {}, reduced = () => false, win = globalThis.window, loop = true,
  pace = 0.3, gap = 180, settleMs = 150, ramp = 0.2, fade = 0.6, homeEndFade = 0.7, now = () => win.performance.now(),
} = {}) {
  const player = createPlayer(rests, { speed: 1, ramp, fadeDur: fade }), wheel = createWheelGrouper({ gap });
  const sc = { expectY: null, lastExternal: -Infinity, pointerDown: false, touch: null, nativeAt: -Infinity, nativeDir: 0, raf: 0, last: 0 };
  let map = null, vh = 1;
  function measure() {
    const L = layout(); vh = Math.max(1, L.viewportH);
    const travel = trackTravel(vh, player.last - player.first, pace);
    map = scrollMap({ top: L.top, travel, tStart: player.first, tEnd: player.last }); onTravel(travel);
    if (player.state.mode !== 'hand' && map.inRange(win.scrollY)) setScroll(map.yOfT(player.state.t));
  }
  function setScroll(y) { sc.expectY = y; if (Math.abs(win.scrollY - y) > 0.25) win.scrollTo({ top: y, behavior: 'instant' }); }
  const draw = () => { const s = player.state; onFrame({ t: s.t, mode: s.mode, fade: s.fade, v: s.v }); };
  function tick(dt) {
    const s = player.state;
    if (s.mode === 'hand' && now() - sc.lastExternal > settleMs && !sc.pointerDown) player.settle(reduced());
    const busy = s.mode === 'play' || s.mode === 'fade';
    player.step(dt);
    if (busy) setScroll(map.yOfT(s.t)); // the scroll bar follows the film, also on the frame it lands
    draw();
    return s.mode !== 'idle';
  }
  function frame(ts) {
    sc.raf = 0;
    const dt = sc.last ? Math.min(0.1, Math.max(0, (ts - sc.last) / 1000)) : 1 / 60; sc.last = ts;
    if (tick(dt)) sc.raf = win.requestAnimationFrame(frame); else sc.last = 0;
  }
  const wake = () => { if (loop && !sc.raf) sc.raf = win.requestAnimationFrame(frame); };
  /** The film takes a gesture only inside its range and when the story has somewhere to go that way. */
  function canTake(dir) {
    if (!map || !map.inRange(win.scrollY)) return false;
    const s = player.state;
    if (s.mode === 'idle' && ((dir > 0 && s.t >= player.last - 1e-6) || (dir < 0 && s.t <= player.first + 1e-6))) return false;
    return true;
  }
  function gesture(dir) { const r = reduced() ? player.gestureFade(dir) : player.gesture(dir); wake(); return r; }

  function onWheel(e) {
    const dy = wheelPx(e.deltaY, e.deltaMode, vh);
    if (Math.abs(e.deltaX) > Math.abs(dy)) return;
    const dir = Math.sign(dy), t = e.timeStamp > 0 ? e.timeStamp : now(); if (!dir) return;
    if (t - sc.nativeAt <= gap && dir === sc.nativeDir) { sc.nativeAt = t; return; } // a burst let through stays native
    if (!wheel.continues(dir, t) && !canTake(dir)) { sc.nativeAt = t; sc.nativeDir = dir; return; }
    e.preventDefault(); // the tail of a burst the film took is swallowed
    const g = wheel.feed(dy, t);
    if (g && canTake(g)) gesture(g);
  }
  function onKey(e) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const el = e.target, a = keyAction(e.key, e.shiftKey);
    if (!a || (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName || '')))) return;
    if (e.key === ' ' && el && el.tagName === 'BUTTON') return; // Space presses a focused button
    if (a.to) {
      if (!map || !map.inRange(win.scrollY)) return;
      const r = a.to === 'first' ? player.first : player.last, s = player.state;
      if (s.mode === 'idle' && Math.abs(s.t - r) < 1e-6) return; // already there: native
      e.preventDefault(); if (!e.repeat) { player.fadeTo(r, homeEndFade); wake(); } return;
    }
    if (!canTake(a.dir)) return;
    e.preventDefault(); if (!e.repeat) gesture(a.dir);
  }
  function onTouchStart(e) {
    if (e.touches.length !== 1) { sc.touch = null; return; }
    const p = e.touches[0]; sc.touch = { x0: p.clientX, y0: p.clientY, t0: now(), film: null };
  }
  function onTouchMove(e) {
    const tc = sc.touch; if (!tc) return;
    const p = e.touches[0], dy = tc.y0 - p.clientY, dx = tc.x0 - p.clientX;
    if (tc.film === null) tc.film = Math.abs(dy) >= Math.abs(dx) && canTake(Math.sign(dy) || 1); // the first move decides
    if (tc.film && e.cancelable) e.preventDefault();
  }
  function onTouchEnd(e) {
    const tc = sc.touch; sc.touch = null; if (!tc || !tc.film) return;
    const d = swipeDir(tc.y0 - e.changedTouches[0].clientY, now() - tc.t0, vh);
    if (d) gesture(d);
  }
  /** A scroll the page did not cause (scroll bar, autoscroll, find in page) scrubs by hand inside the range. */
  function onScroll() {
    const y = win.scrollY;
    if (sc.expectY !== null && Math.abs(y - sc.expectY) <= 2) return; // ours
    sc.expectY = null;
    if (!map) return;
    if (!map.inRange(y)) { player.place(y < map.top ? player.first : player.last); return; }
    player.hand(map.tOfY(y)); sc.lastExternal = now(); wake();
  }
  const onDown = () => { sc.pointerDown = true; };
  const onUp = () => { if (sc.pointerDown) { sc.pointerDown = false; sc.lastExternal = Math.min(sc.lastExternal, now()); wake(); } };
  const on = [['wheel', onWheel, { passive: false }], ['keydown', onKey], ['touchstart', onTouchStart, { passive: true }],
    ['touchmove', onTouchMove, { passive: false }], ['touchend', onTouchEnd, { passive: true }], ['scroll', onScroll, { passive: true }],
    ['pointerdown', onDown, { passive: true }], ['pointerup', onUp, { passive: true }], ['pointercancel', onUp, { passive: true }], ['blur', onUp]];
  for (const [k, f, o] of on) win.addEventListener(k, f, o);
  measure(); draw();
  return {
    player, tick, measure, gesture, map: () => map,
    dispose() { for (const [k, f, o] of on) win.removeEventListener(k, f, o); if (sc.raf) win.cancelAnimationFrame(sc.raf); sc.raf = 0; },
  };
}
