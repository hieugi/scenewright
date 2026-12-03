// scenewright-gameplay — game-core.js: pure, DOM-free building blocks for browser games (tested in tests/gameplay-core.test.mjs).
//
//   clampDt, fixedStepper          frame time -> fixed simulation steps with interpolation alpha
//   createBus                      synchronous event bus, one try/catch per handler (adapted from papertrails, MIT)
//   createSaveStore                versioned save, known sections only, debounced, injectable storage (idea from papertrails, MIT)
//   createActionBuffer             press buffer measured in game time, hold threshold
//   createJumpTimers               coyote time + jump buffer
//   createAttackTokens             at most N attackers per kind at once, global cooldown
//   surroundSlots                  spread attackers round the player by angular relaxation
//   targetScore, pickTarget        sticky target choice (distance + angle, bonus for the current target)
//   ARCHETYPES, creatureReact, fleeTarget   data-driven creature reactions (adapted from papertrails, MIT)
//   gridAStar, stringPull          grid route only when the straight line is blocked (adapted from papertrails, MIT)
//   hashCell, mulberry32           deterministic per-cell randomness
//
// papertrails: https://github.com/xikhar/papertrails (MIT, Copyright (c) 2026 Shikhar). See THIRD_PARTY_NOTICES.md.

// ---------------------------------------------------------------- time --------------------------------------------

/** Clamp a frame delta (seconds). Negative or NaN -> 0 (a negative first dt ran springs backwards); long gaps -> max. */
export function clampDt(dt, max = 0.05) {
  return Number.isFinite(dt) && dt > 0 ? Math.min(dt, max) : 0;
}

/**
 * Fixed-step accumulator. step(frameDt, fn) calls fn(h) zero or more times and returns alpha in [0, 1) for
 * interpolating render state between the last two simulation states. maxSteps stops the spiral of death.
 */
export function fixedStepper(h = 1 / 120, maxSteps = 8) {
  let acc = 0;
  return {
    step(frameDt, fn) {
      acc += clampDt(frameDt, h * maxSteps);
      let n = 0;
      while (acc >= h && n < maxSteps) { fn(h); acc -= h; n++; }
      if (n === maxSteps) acc = Math.min(acc, h); // drop the backlog instead of catching up forever
      return acc / h;
    },
    reset() { acc = 0; },
  };
}

// ---------------------------------------------------------------- events ------------------------------------------

/**
 * Synchronous event bus. A throwing handler never stops the others; errors go to onError (e.g. __check().errors).
 * Adapted from papertrails src/core/events.js (MIT).
 */
export function createBus({ onError = (name, err) => console.error('[bus]', name, err) } = {}) {
  const map = new Map();
  const api = {
    on(name, fn) {
      let set = map.get(name);
      if (!set) map.set(name, (set = new Set()));
      set.add(fn);
      return () => api.off(name, fn);
    },
    once(name, fn) {
      const off = api.on(name, (p) => { off(); fn(p); });
      return off;
    },
    off(name, fn) { const set = map.get(name); if (set) set.delete(fn); },
    emit(name, payload) {
      const set = map.get(name);
      if (!set || set.size === 0) return;
      for (const fn of [...set]) {
        try { fn(payload); } catch (err) { onError(name, err); }
      }
    },
    count(name) { return map.get(name)?.size || 0; },
    clear() { map.clear(); },
  };
  return api;
}

// ---------------------------------------------------------------- save --------------------------------------------

/**
 * Versioned save game in one JSON value.
 * - blank(): the default data; only its top-level sections are read back from storage (= migration: unknown or
 *   removed sections drop out, missing ones keep defaults).
 * - persist=false (screenshots, ?manual, ?shot): everything stays in memory.
 * - touch() marks dirty and schedules one write after `delay` ms; flush() writes now (call on pagehide /
 *   visibilitychange hidden). heavy: section names dropped first when the storage is full.
 * - storage: { getItem, setItem, removeItem } (localStorage in the page; a Map wrapper in tests).
 * Idea from papertrails src/game/progress.js (MIT).
 */
export function createSaveStore({
  key, version = 1, blank, storage = null, persist = true, delay = 1500,
  schedule = (fn, ms) => setTimeout(fn, ms), cancel = (h) => clearTimeout(h), heavy = [], onEvent = () => {},
} = {}) {
  if (!key || typeof blank !== 'function') throw new Error('createSaveStore: key and blank() are required');
  const fullKey = `${key}:v${version}`;
  const canStore = persist && storage;
  let data = blank();
  let dirty = false, timer = null, loaded = 'fresh';
  if (canStore) {
    try {
      const raw = storage.getItem(fullKey);
      if (raw) {
        const old = JSON.parse(raw);
        if (old && typeof old === 'object') {
          for (const k of Object.keys(data)) if (old[k] !== undefined && typeof old[k] === typeof data[k]) data[k] = old[k];
          loaded = 'loaded';
        }
      }
    } catch { data = blank(); loaded = 'corrupt'; } // corrupt or blocked storage: start fresh
  }
  function write() {
    timer = null;
    if (!canStore || !dirty) return false;
    dirty = false;
    const copy = { ...data };
    for (let i = 0; i <= heavy.length; i++) {
      try { storage.setItem(fullKey, JSON.stringify(copy)); return true; } catch {
        if (i < heavy.length) { copy[heavy[i]] = blank()[heavy[i]]; onEvent('save:trimmed', { section: heavy[i] }); }
      }
    }
    onEvent('save:failed', {});
    return false;
  }
  const api = {
    get data() { return data; },
    get status() { return loaded; },
    persist: !!canStore,
    touch() { dirty = true; if (canStore && timer === null) timer = schedule(write, delay); },
    flush() { if (timer !== null) { cancel(timer); timer = null; } return write(); },
    reset() {
      data = blank(); dirty = true;
      if (canStore) { try { storage.removeItem(fullKey); } catch { /* blocked */ } }
      onEvent('save:reset', {});
    },
    key: fullKey,
  };
  return api;
}

// ---------------------------------------------------------------- input timing ------------------------------------

/**
 * Press buffer in GAME time (slow-mo stretches the window). press(action, t) records a press;
 * consume(action, t) returns true once if the action was pressed within `window` seconds. release(action, t)
 * returns 'tap' or 'hold' (held >= holdAfter seconds, measured in REAL time by the caller if wanted).
 */
export function createActionBuffer({ window = 0.45, holdAfter = 0.22 } = {}) {
  const pressed = new Map(); // action -> game time of press
  const downAt = new Map();
  return {
    press(action, t) { pressed.set(action, t); downAt.set(action, t); },
    release(action, t) {
      const t0 = downAt.get(action); downAt.delete(action);
      return t0 === undefined ? null : (t - t0 >= holdAfter ? 'hold' : 'tap');
    },
    held(action, t) { const t0 = downAt.get(action); return t0 !== undefined && t - t0 >= holdAfter; },
    peek(action, t) { const p = pressed.get(action); return p !== undefined && t - p <= window && t >= p; },
    consume(action, t) {
      const ok = this.peek(action, t);
      if (ok) pressed.delete(action);
      return ok;
    },
    clear() { pressed.clear(); downAt.clear(); },
  };
}

/**
 * Coyote time + jump buffer. Call update(grounded, t) every step, pressJump(t) on the key, and tryJump(t) where the
 * controller decides; it returns true when a jump should start now (grounded, inside coyote time after leaving a
 * ledge, or a buffered press landing).
 */
export function createJumpTimers({ coyote = 0.12, buffer = 0.12 } = {}) {
  let lastGround = -Infinity, lastPress = -Infinity, jumpedAt = -Infinity;
  return {
    update(grounded, t) { if (grounded) lastGround = t; },
    pressJump(t) { lastPress = t; },
    tryJump(t) {
      const canGround = t - lastGround <= coyote && jumpedAt < lastGround; // one jump per ground contact
      const wants = t - lastPress <= buffer;
      if (canGround && wants) { jumpedAt = t; lastPress = -Infinity; return true; }
      return false;
    },
  };
}

// ---------------------------------------------------------------- combat AI ---------------------------------------

/**
 * Attack tokens: at most `limits[kind]` attackers of a kind act at once; after a token is returned the kind waits a
 * cooldown in [min, max] seconds (rng in [0, 1)). request(kind, id, t) -> true if `id` may attack now.
 */
export function createAttackTokens({ limits = { melee: 1, ranged: 1 }, cooldown = { melee: [0.35, 0.9], ranged: [1.2, 2.4] }, rng = Math.random } = {}) {
  const holders = new Map(); // kind -> Set(id)
  const readyAt = new Map(); // kind -> t
  for (const k of Object.keys(limits)) { holders.set(k, new Set()); readyAt.set(k, -Infinity); }
  return {
    request(kind, id, t) {
      const h = holders.get(kind);
      if (!h) return false;
      if (h.has(id)) return true;
      if (h.size >= limits[kind] || t < readyAt.get(kind)) return false;
      h.add(id); return true;
    },
    release(kind, id, t) {
      const h = holders.get(kind);
      if (!h || !h.delete(id)) return;
      const [a, b] = cooldown[kind] || [0, 0];
      readyAt.set(kind, t + a + (b - a) * rng());
    },
    active(kind) { return holders.get(kind)?.size || 0; },
    drop(id, t) { for (const k of holders.keys()) this.release(k, id, t); },
  };
}

/**
 * Spread attackers round the player. angles: current bearing of each attacker (radians); returns new bearings with
 * at least `minSep` between neighbours, moved as little as possible (a few relaxation sweeps).
 */
export function surroundSlots(angles, minSep = 0.8, sweeps = 8) {
  const n = angles.length;
  if (n < 2) return angles.slice();
  const sep = Math.min(minSep, (2 * Math.PI) / n);
  const a = angles.map((x, i) => ({ x: ((x % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), i }));
  for (let s = 0; s < sweeps; s++) {
    a.sort((p, q) => p.x - q.x);
    for (let k = 0; k < n; k++) {
      const p = a[k], q = a[(k + 1) % n];
      let gap = q.x - p.x; if (k === n - 1) gap += 2 * Math.PI;
      if (gap < sep) { const push = (sep - gap) / 2; p.x -= push; q.x += push; }
    }
    for (const p of a) p.x = ((p.x % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  }
  const out = new Array(n);
  for (const p of a) out[p.i] = p.x;
  return out;
}

/** Lower is better: distance and angle off the aim, a bonus for the current target (sticky) and for attackers. */
export function targetScore({ dist, angle, current = false, attacking = false }, w = { dist: 0.6, angle: 3.2, sticky: 1.2, threat: 0.4 }) {
  return dist * w.dist + Math.abs(angle) * w.angle - (current ? w.sticky : 0) - (attacking ? w.threat : 0);
}
export function pickTarget(cands, w) {
  let best = null, bs = Infinity;
  for (const c of cands) { const s = targetScore(c, w); if (s < bs) { bs = s; best = c; } }
  return best;
}

// ---------------------------------------------------------------- creatures ---------------------------------------

/**
 * Behaviour archetypes (distances in units of the player's height H; adapted from papertrails, MIT).
 *  pet: wanders, sits, sleeps; looks up when the player is near.
 *  graze: slow drift, head down; lifts its head at `notice`, steps aside at `shuffle`.
 *  peck: quick pecks; scatters a short hop at `scatter`.
 *  shy: freezes at `alert` for `freeze` s, then flees `flee` away and peeks back from cover (new home).
 *  float: slow arcs on water; drifts away at `scatter`.
 *  perch: still; flies off only when the player is very close.
 * walkP: chance to wander when idle (day / night).
 * Distances (notice, alert, flee, scatter...) are in HERO HEIGHTS: multiply by the player's height in world units.
 */
export const ARCHETYPES = {
  pet:   { notice: 1.9, walkP: [0.45, 0.22] },
  graze: { notice: 2.5, shuffle: 1.1, walkP: [0.55, 0.04] },
  peck:  { scatter: 1.3, flee: 2.0, walkP: [0.25, 0.1] },
  shy:   { alert: 2.5, freeze: [0.35, 0.75], flee: 4.0, zig: 0.25, walkP: [0.3, 0.15] },
  float: { scatter: 1.5, flee: 2.5, walkP: [0.6, 0.3] },
  perch: { scatter: 1.0, flee: 5.0, walkP: [0, 0] },
};

/**
 * One reaction decision for a creature that is idle or walking. Returns { state, dur?, flee? }:
 *  'idle' | 'walk' | 'look' | 'shuffle' | 'freeze' | 'flee'. d = distance to the player, rnd in [0, 1).
 */
export function creatureReact(kind, s, d, { night = false, rnd = Math.random, arch = ARCHETYPES } = {}) {
  const a = arch[kind];
  if (!a) throw new Error('unknown archetype ' + kind);
  if (s.state === 'freeze') {
    if (s.t < s.dur) return { state: 'freeze', dur: s.dur };
    return d < a.alert * 1.25 ? { state: 'flee', flee: a.flee } : { state: 'idle', dur: 1.5 + rnd() * 2 };
  }
  if (a.scatter !== undefined && d < a.scatter) return { state: 'flee', flee: a.flee };
  if (a.alert !== undefined && d < a.alert && !(s.cool > 0)) {
    const [f0, f1] = a.freeze; return { state: 'freeze', dur: f0 + rnd() * (f1 - f0) };
  }
  if (a.shuffle !== undefined && d < a.shuffle && !(s.cool > 0)) return { state: 'shuffle', flee: a.shuffle };
  if (a.notice !== undefined && d < a.notice) return { state: 'look' };
  if (s.state === 'idle' && s.t >= s.dur) {
    const p = a.walkP[night ? 1 : 0];
    return rnd() < p ? { state: 'walk' } : { state: 'idle', dur: 2.5 + rnd() * 5 };
  }
  return { state: s.state, dur: s.dur };
}

/** Widening angle offsets tried when fleeing (radians), straight away first. */
export const FLEE_OFFSETS = [0, 0.5, -0.5, 1.0, -1.0, 1.6, -1.6, 2.3, -2.3];

/**
 * A free spot `dist` away from the threat, tried at widening angles, then at 60 % distance. okAt(x, z) tests the
 * spot (and should test the midpoint for ground animals). side = +1 / -1 mirrors the search per individual.
 */
export function fleeTarget(x, z, threatX, threatZ, dist, okAt, side = 1) {
  const base = Math.atan2(z - threatZ, x - threatX);
  for (const k of [1, 0.6]) {
    for (const off of FLEE_OFFSETS) {
      const a = base + off * side, tx = x + Math.cos(a) * dist * k, tz = z + Math.sin(a) * dist * k;
      if (okAt(tx, tz) && okAt((x + tx) / 2, (z + tz) / 2)) return { x: tx, z: tz };
    }
  }
  return null; // cornered: stay frozen
}

// ---------------------------------------------------------------- routes ------------------------------------------

/**
 * 8-neighbour A* on a w x h grid, no corner cutting. isOpen(cx, cz) -> boolean. Returns the cell list from start to
 * goal, or, when the goal can't be reached, to the reachable cell closest to it if that is at least `minGain`
 * cells nearer than the start (else null). Adapted from papertrails src/player/controls.js (MIT).
 */
export function gridAStar(w, h, isOpen, [sx, sz], [gx, gz], { minGain = 3, cost = null } = {}) {
  // cost(x, z) >= 1 multiplies the step into that cell (water x8, mud x2...); the heuristic stays admissible.
  const N = w * h, idx = (x, z) => z * w + x;
  const inside = (x, z) => x >= 0 && z >= 0 && x < w && z < h;
  if (!inside(sx, sz) || !inside(gx, gz)) return null;
  const open = new Int8Array(N).fill(-1), g = new Float32Array(N), from = new Int32Array(N).fill(-1), st = new Uint8Array(N);
  const isO = (x, z) => { const i = idx(x, z); if (open[i] < 0) open[i] = isOpen(x, z) ? 1 : 0; return open[i] === 1; };
  const heap = []; // [f, i] binary heap
  const push = (f, i) => { heap.push([f, i]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= f) break; [heap[k], heap[p]] = [heap[p], heap[k]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { let c = 2 * k + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= heap[k][0]) break; [heap[k], heap[c]] = [heap[c], heap[k]]; k = c; } } return top; };
  const hd = (x, z) => Math.hypot(x - gx, z - gz);
  const start = idx(sx, sz), goal = idx(gx, gz);
  open[start] = 1; st[start] = 1; push(hd(sx, sz), start);
  let near = start, nearH = hd(sx, sz); const startH = nearH;
  const NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  let found = false;
  while (heap.length) {
    const [, i] = pop();
    if (st[i] === 2) continue;
    st[i] = 2;
    if (i === goal) { found = true; break; }
    const x = i % w, z = (i / w) | 0, hh = hd(x, z);
    if (hh < nearH) { nearH = hh; near = i; }
    for (let k = 0; k < 8; k++) {
      const nx = x + NB[k][0], nz = z + NB[k][1];
      if (!inside(nx, nz)) continue;
      const j = idx(nx, nz);
      if (st[j] === 2 || !isO(nx, nz)) continue;
      if (k >= 4 && (!isO(nx, z) || !isO(x, nz))) continue; // no corner cutting
      const ng = g[i] + (k >= 4 ? Math.SQRT2 : 1) * (cost ? Math.max(1, cost(nx, nz)) : 1);
      if (st[j] === 1 && ng >= g[j]) continue;
      g[j] = ng; from[j] = i; st[j] = 1; push(ng + hd(nx, nz), j);
    }
  }
  let end = goal;
  if (!found) { if (startH - nearH < minGain) return null; end = near; }
  const cells = [];
  for (let i = end; i >= 0; i = from[i]) { cells.push([i % w, (i / w) | 0]); if (i === start) break; }
  return cells.reverse();
}

/** Keep only the corners: from each kept point jump to the farthest cell still in clear line (segClear(a, b)). */
export function stringPull(cells, segClear) {
  if (!cells || cells.length < 3) return cells ? cells.slice() : null;
  const out = [cells[0]];
  let a = 0;
  while (a < cells.length - 1) {
    let b = cells.length - 1;
    while (b > a + 1 && !segClear(cells[a], cells[b])) b--;
    out.push(cells[b]); a = b;
  }
  return out;
}

// ---------------------------------------------------------------- determinism -------------------------------------

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Stateless 32-bit hash of (seed, cx, cz): spawn tables, collectible placement, per-cell seeds. */
export function hashCell(seed, cx, cz) {
  let h = (seed ^ Math.imul(cx | 0, 0x27d4eb2d) ^ Math.imul(cz | 0, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
}
