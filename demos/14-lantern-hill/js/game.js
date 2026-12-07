// Lantern Hill: gameplay (scenewright-gameplay). Owns ctx.state: the cat controller (walk, run, hop with coyote time and
// a jump buffer), collision against the layout colliders with sliding, the island bound, lighting lanterns and picking
// up fish, the save, walk probes and the gameplay invariants. Input comes from input.js; reels (reels.js) drive the same
// input path.
//
// Event catalogue (emitted here; systems.md §1):
//   lantern:lit  {id, x, y, z}   first touch of a lantern post (within LIGHT_R of the post)
//   fish:picked  {id, x, y, z}   first pickup of a fish
//   all:lit      {restored?}     every lantern lit (once; restored: true when it comes from the save)
//   cat:crouch   {windup}        hop pressed: the wind-up on the ground starts (take-off follows after windup s)
//   cat:hop      {x, y, z}       take-off
//   cat:land     {impact}        touch-down, impact = downward speed in m/s
//   game:reset                   just before "New game" reloads the page
//   cat:mood     {mood, prev}    idle clock: 'active' | 'waiting' (IDLE_WAIT s without input) | 'asleep' (IDLE_SLEEP s)
import { createInput } from './input.js';
import { createReels } from './reels.js';

// ---- tuning (bouncy cartoon, calm diorama pace; numbers in one table: SKILL.md principle 7) -------------------------
export const TUNE = {
  walk: 1.5, run: 2.6,            // m/s (round 2: the cat builder's waddle pace)
  accel: 11, decel: 14, airAccel: 5, // m/s², constant-rate approach (movement-collision.md §1)
  turnRate: 13,                   // 1/s, exponential ease of the heading toward the move direction
  turnMax: 11,                    // rad/s cap
  hop: 3.6, gravity: 14,          // m/s, m/s²
  windup: 0.07,                   // s on the ground before take-off (anticipation for the jelly hop)
  groundTol: 0.04,                // m: within this above the ground while falling counts as landed (no flicker)
  coyote: 0.12, buffer: 0.13,     // s (loop-input.md §4)
  radius: 0.27,                   // cat body radius on the ground
  bound: 0.4,                     // island margin
  snapDown: 0.3,                  // ground snap when walking downhill
  lightR: 0.55, fishR: 0.5,
  celebrate: 1.8, land: 0.16,     // s in the action
  subStep: 1 / 120,               // controller integrates in sub-steps of at most this length
};
// idle clock (round 6): seconds without player input before the cat waits impatiently, then falls asleep
export const IDLE_WAIT = 10, IDLE_SLEEP = 70;
export const moodOf = (idleFor) => (idleFor >= IDLE_SLEEP ? 'asleep' : idleFor >= IDLE_WAIT ? 'waiting' : 'active');
const SAVE_KEY = 'lantern-hill-v1';
const CELL = 0.2;                 // walk-probe grid cell (m)

// ---- collision: colliders bucketed on a 2 m grid ----------------------------------------------------------------
export function buildCollision(layout) {
  const B = 2, buckets = new Map();
  const key = (i, j) => i * 1000 + j;
  for (const c of layout.colliders) {
    const br = c.kind === 'circle' ? c.r : Math.hypot(c.w, c.d) / 2;
    const i0 = Math.floor((c.x - br - 0.5) / B), i1 = Math.floor((c.x + br + 0.5) / B);
    const j0 = Math.floor((c.z - br - 0.5) / B), j1 = Math.floor((c.z + br + 0.5) / B);
    if (c.kind === 'box') { c._c = Math.cos(c.rot); c._s = Math.sin(c.rot); }
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = key(i, j); if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(c);
    }
  }
  const empty = [];
  const near = (x, z) => buckets.get(key(Math.floor(x / B), Math.floor(z / B))) || empty;
  // signed distance from (x, z) to a collider's outline (negative inside) and the outward normal
  const out = { d: 0, nx: 0, nz: 0 };
  function dist(c, x, z) {
    if (c.kind === 'circle') {
      const dx = x - c.x, dz = z - c.z, l = Math.hypot(dx, dz);
      out.d = l - c.r; out.nx = l > 1e-6 ? dx / l : 1; out.nz = l > 1e-6 ? dz / l : 0; return out;
    }
    // box: local = inverse of layout's local->world (x = lx c + lz s, z = -lx s + lz c)
    const dx = x - c.x, dz = z - c.z, cs = c._c, sn = c._s;
    const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs, hw = c.w / 2, hd = c.d / 2;
    const qx = Math.max(-hw, Math.min(hw, lx)), qz = Math.max(-hd, Math.min(hd, lz));
    let nlx, nlz, d;
    if (qx === lx && qz === lz) {             // inside: push out along the nearest face
      const ex = hw - Math.abs(lx), ez = hd - Math.abs(lz);
      if (ex < ez) { nlx = Math.sign(lx) || 1; nlz = 0; d = -ex; } else { nlx = 0; nlz = Math.sign(lz) || 1; d = -ez; }
    } else {
      const ox = lx - qx, oz = lz - qz, l = Math.hypot(ox, oz); nlx = ox / l; nlz = oz / l; d = l;
    }
    out.d = d; out.nx = nlx * cs + nlz * sn; out.nz = -nlx * sn + nlz * cs; return out;
  }
  // largest penetration of a circle of radius r at (x, z)
  function penetration(x, z, r) {
    let p = 0, who = null;
    for (const c of near(x, z)) { const d = dist(c, x, z).d; if (r - d > p) { p = r - d; who = c.ownerId; } }
    return { p, who };
  }
  // push a circle out of every collider (a few passes); returns the last contact normal (for sliding)
  function resolve(pos, r) {
    let hit = false, nx = 0, nz = 0;
    for (let pass = 0; pass < 4; pass++) {
      let moved = false;
      for (const c of near(pos.x, pos.z)) {
        const o = dist(c, pos.x, pos.z);
        if (o.d < r) { const k = r - o.d + 1e-4; pos.x += o.nx * k; pos.z += o.nz * k; nx = o.nx; nz = o.nz; moved = hit = true; }
      }
      if (!moved) break;
    }
    return { hit, nx, nz };
  }
  return { near, dist, penetration, resolve };
}

// ---- the controller: pure step, no events (also used by the dt self-test) ---------------------------------------
export function makeCat(layout, x, z, heading) {
  return { x, y: layout.groundY(x, z), z, vx: 0, vy: 0, vz: 0, heading, speed: 0, grounded: true, action: 'idle', landImpact: 0,
    gt: 0, lastGround: 0, lastPress: -1e9, jumpedAt: -1e9, actionT: 0, celebrateT: 0, landT: 0, windup: 0 };
}

// wish = world-space move vector (|wish| <= 1); returns { crouched, hopped, landed, impact, contact }
// A hop press starts a short wind-up on the ground (cat.windup > 0, action 'hop', grounded true), then takes off.
export function stepCat(cat, wish, run, hopPressed, h, layout, col, T = TUNE) {
  const res = { crouched: false, hopped: false, landed: false, impact: 0, contact: false };
  cat.gt += h;
  if (hopPressed) cat.lastPress = cat.gt;
  const celebrating = cat.celebrateT > 0;
  // horizontal velocity: constant-rate approach to the target velocity (exact for any h)
  const m = celebrating ? 0 : Math.min(1, Math.hypot(wish.x, wish.z));
  const top = (run ? T.run : T.walk) * m;
  const wx = m > 1e-4 ? wish.x / Math.hypot(wish.x, wish.z) : 0, wz = m > 1e-4 ? wish.z / Math.hypot(wish.x, wish.z) : 0;
  const tvx = wx * top, tvz = wz * top;
  const dvx = tvx - cat.vx, dvz = tvz - cat.vz, dl = Math.hypot(dvx, dvz);
  const rate = (cat.grounded ? (top > Math.hypot(cat.vx, cat.vz) ? T.accel : T.decel) : T.airAccel) * h;
  if (dl <= rate) { cat.vx = tvx; cat.vz = tvz; } else { cat.vx += dvx / dl * rate; cat.vz += dvz / dl * rate; }
  // heading eases toward the move direction
  if (m > 0.05) {
    const target = Math.atan2(wx, wz);
    let d = target - cat.heading; d = Math.atan2(Math.sin(d), Math.cos(d));
    let step = d * (1 - Math.exp(-T.turnRate * h));
    const cap = T.turnMax * h; step = Math.max(-cap, Math.min(cap, step));
    cat.heading = Math.atan2(Math.sin(cat.heading + step), Math.cos(cat.heading + step));
  }
  // hop: coyote time + buffer, one hop per ground contact; the press starts the wind-up, take-off follows it
  if (cat.grounded) cat.lastGround = cat.gt;
  if (!celebrating && cat.windup <= 0 && cat.gt - cat.lastPress <= T.buffer && cat.gt - cat.lastGround <= T.coyote && cat.jumpedAt < cat.lastGround) {
    cat.jumpedAt = cat.gt; cat.lastPress = -1e9; cat.windup = T.windup; res.crouched = true;
  }
  if (cat.windup > 0) {
    cat.windup -= h;
    if (cat.windup <= 1e-9) { cat.windup = 0; cat.vy = T.hop; cat.grounded = false; res.hopped = true; }
  }
  // move + collide (sliding falls out of the push-out: only the normal part of the move is removed)
  const pos = { x: cat.x + cat.vx * h, z: cat.z + cat.vz * h };
  const c = col.resolve(pos, T.radius);
  if (c.hit) {
    res.contact = true;
    const vn = cat.vx * c.nx + cat.vz * c.nz;
    if (vn < 0) { cat.vx -= vn * c.nx; cat.vz -= vn * c.nz; }
  }
  // island bound: clamp radially, drop the outward velocity
  if (!layout.island.inside(pos.x, pos.z, T.bound)) {
    const ang = Math.atan2(pos.z, pos.x), rr = layout.island.radius(ang) - T.bound - 1e-3;
    const ux = Math.cos(ang), uz = Math.sin(ang);
    pos.x = ux * rr; pos.z = uz * rr;
    const vo = cat.vx * ux + cat.vz * uz; if (vo > 0) { cat.vx -= vo * ux; cat.vz -= vo * uz; }
    col.resolve(pos, T.radius);
  }
  cat.x = pos.x; cat.z = pos.z;
  // vertical
  const gy = layout.groundY(cat.x, cat.z);
  if (cat.grounded) {
    if (gy < cat.y - T.snapDown) { cat.grounded = false; cat.vy = 0; } else { cat.y = gy; cat.vy = 0; }
  }
  if (!cat.grounded) {
    cat.vy -= T.gravity * h; cat.y += cat.vy * h;
    if (cat.vy <= 0 && cat.y <= gy + T.groundTol) { res.landed = true; res.impact = Math.max(0, -cat.vy); cat.y = gy; cat.vy = 0; cat.grounded = true; cat.lastGround = cat.gt; }
  }
  cat.speed = Math.hypot(cat.vx, cat.vz);
  // action (semantic state for the animator)
  if (cat.celebrateT > 0) cat.celebrateT -= h;
  if (res.landed) { cat.landImpact = res.impact; cat.landT = res.impact > 1.2 ? T.land : 0; }
  if (cat.landT > 0) cat.landT -= h;
  const prev = cat.action;
  cat.action = cat.celebrateT > 0 ? 'celebrate'
    : cat.windup > 0 ? 'hop'
    : !cat.grounded ? (cat.vy > 0 ? 'hop' : 'fall')
    : cat.landT > 0 ? 'land'
    : cat.speed < 0.15 ? 'idle'
    : (run && cat.speed > (T.walk + T.run) / 2 - 0.2) ? 'run' : 'walk';
  if (cat.action !== prev) cat.actionT = 0; else cat.actionT += h;
  return res;
}

// stick (x = screen right, y = screen forward) <-> world, using the camera's ground basis
export function stickToWorld(basis, s) { return { x: s.x * basis.rx + s.y * basis.fx, z: s.x * basis.rz + s.y * basis.fz }; }
export function worldToStick(basis, w) { return { x: w.x * basis.rx + w.z * basis.rz, y: w.x * basis.fx + w.z * basis.fz }; }

// ---- walk probes: BFS over walkable grid cells from the spawn ------------------------------------------------------
function buildWalkGrid(layout, col) {
  const ext = 15.4, n = Math.ceil((2 * ext) / CELL);
  const walk = new Uint8Array(n * n);
  const cx = (i) => -ext + (i + 0.5) * CELL;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = cx(i), z = cx(j);
    if (!layout.island.inside(x, z, TUNE.bound + 0.02)) continue;
    if (col.penetration(x, z, TUNE.radius).p > 0) continue;
    walk[j * n + i] = 1;
  }
  const cellOf = (x, z) => ({ i: Math.floor((x + ext) / CELL), j: Math.floor((z + ext) / CELL) });
  // BFS distance (in steps) from a set of seed cells; 8 neighbours, no corner cutting
  function bfs(seeds) {
    const dist = new Int32Array(n * n).fill(-1);
    const q = new Int32Array(n * n); let qh = 0, qt = 0;
    for (const k of seeds) if (walk[k] && dist[k] < 0) { dist[k] = 0; q[qt++] = k; }
    while (qh < qt) {
      const k = q[qh++], i = k % n, j = (k - i) / n;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
        const kk = jj * n + ii; if (!walk[kk] || dist[kk] >= 0) continue;
        if (di && dj && (!walk[j * n + ii] || !walk[jj * n + i])) continue;
        dist[kk] = dist[k] + 1; q[qt++] = kk;
      }
    }
    return dist;
  }
  // cells whose centre lies within r of (x, z)
  function cellsNear(x, z, r) {
    const out = [], c = cellOf(x, z), m = Math.ceil(r / CELL) + 1;
    for (let dj = -m; dj <= m; dj++) for (let di = -m; di <= m; di++) {
      const i = c.i + di, j = c.j + dj; if (i < 0 || j < 0 || i >= n || j >= n) continue;
      if (Math.hypot(cx(i) - x, cx(j) - z) <= r) out.push(j * n + i);
    }
    return out;
  }
  return { n, ext, walk, cx, cellOf, bfs, cellsNear };
}

export function create(ctx) {
  const { layout, events, params, state } = ctx;
  const flag = (k) => params.has(k) && params.get(k) !== '0';
  const col = buildCollision(layout);
  const input = createInput(ctx);
  // keep the object main.js created (cat.js may already hold it); add the controller's private timers to it
  const cat = Object.assign(state.cat, makeCat(layout, state.cat.x, state.cat.z, state.cat.heading));
  ctx.camBasis = ctx.camBasis || { fx: 0, fz: -1, rx: 1, rz: 0 };   // camera.js keeps it current
  // idle clock: cat.idleFor = s since the last player input (also reset while the cat moves or is in the air);
  // cat.mood follows it. ?idlescale=N runs the clock N times faster (tests: 10 -> waiting at 1 s, asleep at 7 s)
  const idleScale = Math.max(0.01, +(params.get('idlescale') || 1) || 1);
  cat.idleFor = 0; cat.mood = 'active';
  let idlePrev = 0, idleBackwards = 0, moodMismatch = 0, wakes = 0, wakeFails = 0;

  // ---- save (systems.md §2): review runs never touch the player's save unless ?save=1 --------------------------
  const testRun = flag('manual') || params.has('reel') || flag('shot') || flag('capture');
  const saveOn = !testRun || flag('save');
  let saveDirty = false, saveTimer = 0, saveFailed = 0, loadedFrom = 'none';
  if (params.has('newgame')) { try { localStorage.removeItem(SAVE_KEY); } catch { /* storage blocked */ } }
  if (saveOn) {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        const s = JSON.parse(raw);
        const lids = new Set(layout.lanterns.map((l) => l.id)), fids = new Set(layout.fish.map((f) => f.id));
        if (Array.isArray(s.lit)) for (const id of s.lit) if (lids.has(id)) state.lit.add(id);
        if (Array.isArray(s.fish)) for (const id of s.fish) if (fids.has(id)) state.fish.add(id);
        loadedFrom = 'localStorage';
      }
    } catch { loadedFrom = 'corrupt (fresh start)'; }
  }
  const restoredAllLit = layout.lanterns.length > 0 && state.lit.size === layout.lanterns.length;
  if (restoredAllLit) state.allLit = true;
  function flushSave() {
    if (!saveOn || !saveDirty) return;
    saveDirty = false;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ v: 1, lit: [...state.lit], fish: [...state.fish] })); } catch { saveFailed++; events.emit('save:failed'); }
  }
  const onHide = () => { if (document.hidden) flushSave(); };
  window.addEventListener('pagehide', flushSave);
  document.addEventListener('visibilitychange', onHide);
  const offReady = events.on('ready', () => { if (restoredAllLit) events.emit('all:lit', { restored: true }); });

  // ---- walk probes ----------------------------------------------------------------------------------------------
  const grid = buildWalkGrid(layout, col);
  const sc = grid.cellOf(layout.spawn.x, layout.spawn.z);
  let spawnSeeds = [sc.j * grid.n + sc.i];
  if (!grid.walk[spawnSeeds[0]]) spawnSeeds = grid.cellsNear(layout.spawn.x, layout.spawn.z, 0.5);
  const fromSpawn = grid.bfs(spawnSeeds);
  let reachableCells = 0; for (let k = 0; k < fromSpawn.length; k++) if (fromSpawn[k] >= 0) reachableCells++;
  const unreachable = [];
  for (const l of layout.lanterns) if (!grid.cellsNear(l.x, l.z, TUNE.lightR - 0.03).some((k) => fromSpawn[k] >= 0)) unreachable.push(l.id);
  for (const f of layout.fish) if (!grid.cellsNear(f.x, f.z, TUNE.fishR - 0.03).some((k) => fromSpawn[k] >= 0)) unreachable.push(f.id);

  // route helper for reels: flow field toward the touch zone of (x, z), cached per target
  const flowCache = new Map();
  function flowTo(x, z, r) {
    const k = `${x.toFixed(2)},${z.toFixed(2)},${r}`;
    if (!flowCache.has(k)) flowCache.set(k, grid.bfs(grid.cellsNear(x, z, r)));
    return flowCache.get(k);
  }
  // a point about `ahead` cells down the flow field from (x, z): the reel steers toward it
  function routePoint(x, z, flow, ahead = 6) {
    let c = grid.cellOf(x, z), k = c.j * grid.n + c.i;
    if (!(flow[k] >= 0)) {   // standing in a cell the grid calls blocked (touching a wall): nearest flowing neighbour
      let best = -1, bd = 1e9;
      for (const kk of grid.cellsNear(x, z, 0.7)) if (flow[kk] >= 0) { const i = kk % grid.n, j = (kk - i) / grid.n; const d = Math.hypot(grid.cx(i) - x, grid.cx(j) - z); if (d < bd) { bd = d; best = kk; } }
      if (best < 0) return null; k = best;
    }
    for (let s = 0; s < ahead && flow[k] > 0; s++) {
      const i = k % grid.n, j = (k - i) / grid.n; let nk = k;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= grid.n || jj >= grid.n) continue;
        const kk = jj * grid.n + ii;
        if (flow[kk] >= 0 && flow[kk] < flow[nk] && (!(di && dj) || (grid.walk[j * grid.n + ii] && grid.walk[jj * grid.n + i]))) nk = kk;
      }
      if (nk === k) break; k = nk;
    }
    const i = k % grid.n, j = (k - i) / grid.n;
    return { x: grid.cx(i), z: grid.cx(j), steps: flow[k] };
  }

  // ---- time-from-dt self test (brief §5): same 2 s scripted input at three step rates --------------------------
  function dtSelfTest() {
    const run = (hz) => {
      const c = makeCat(layout, layout.spawn.x, layout.spawn.z, layout.spawn.heading);
      const s = layout.path.sample(0.03), wish = { x: s.tx, z: s.tz };
      const n = Math.round(2 * hz);
      for (let i = 0; i < n; i++) {
        const h = 1 / hz, sub = Math.max(1, Math.ceil(h / TUNE.subStep - 1e-9));
        for (let k = 0; k < sub; k++) stepCat(c, wish, false, i === Math.round(0.5 * hz) && k === 0, h / sub, layout, col);
      }
      return c;
    };
    const a = run(60), b = run(120), c = run(144), d = run(30);
    const travel = Math.hypot(a.x - layout.spawn.x, a.z - layout.spawn.z) || 1;
    const err = Math.max(Math.hypot(a.x - b.x, a.z - b.z), Math.hypot(a.x - c.x, a.z - c.z), Math.hypot(a.x - d.x, a.z - d.z)) / travel;
    return { relErr: +err.toFixed(5), travel: +travel.toFixed(3) };
  }
  const dtTest = dtSelfTest();

  // ---- reels ------------------------------------------------------------------------------------------------------
  const api = { input, grid, col, flowTo, routePoint, TUNE, fromSpawn, worldToStick, stickToWorld, IDLE: { wait: IDLE_WAIT, sleep: IDLE_SLEEP, scale: idleScale } };
  const reels = params.has('reel') ? createReels(ctx, api, params.get('reel')) : null;

  // ---- per-frame bookkeeping ----------------------------------------------------------------------------------
  let airT = 0, groundFlickers = 0;   // airborne spells shorter than 50 ms = grounded flicker (should never happen)
  let outFrames = 0, insideFrames = 0, maxPen = 0, maxPenWho = null, frames = 0, simT = 0, pos2s = null;
  let celebrated = state.allLit;

  function touchPickups() {
    for (const l of layout.lanterns) {
      if (state.lit.has(l.id)) continue;
      if (Math.hypot(cat.x - l.x, cat.z - l.z) <= TUNE.lightR) {
        state.lit.add(l.id); saveDirty = true;
        events.emit('lantern:lit', { id: l.id, x: l.x, y: l.y + l.postHeight, z: l.z });
      }
    }
    for (const f of layout.fish) {
      if (state.fish.has(f.id)) continue;
      if (Math.hypot(cat.x - f.x, cat.z - f.z) <= TUNE.fishR && cat.y - f.y < 0.6) {
        state.fish.add(f.id); saveDirty = true;
        events.emit('fish:picked', { id: f.id, x: f.x, y: f.y, z: f.z });
      }
    }
    if (!celebrated && layout.lanterns.length && state.lit.size === layout.lanterns.length) {
      celebrated = true; state.allLit = true; cat.celebrateT = TUNE.celebrate;
      events.emit('all:lit', {});
    }
  }

  function update(dt) {
    if (!(dt > 0)) return;
    simT += dt;
    if (reels) reels.update(dt);
    const inp = input.poll();
    const live = state.started && !state.paused;
    // idle clock, part 1: input this frame resets it before the step, so a key that wakes the cat also moves it
    const acted = input.takeActivity() > 0;
    const wasAsleep = cat.mood === 'asleep';
    if (acted && live) setIdle(0);
    let hops = input.consumeHops();
    if (!live) hops = 0;
    const s = live ? inp.move : { x: 0, y: 0 };
    const wish = stickToWorld(ctx.camBasis, s);
    const sub = Math.max(1, Math.ceil(dt / TUNE.subStep - 1e-9)), h = dt / sub;
    for (let k = 0; k < sub; k++) {
      const r = stepCat(cat, wish, live && inp.run, k === 0 && hops > 0, h, layout, col);
      if (r.crouched) events.emit('cat:crouch', { windup: TUNE.windup });
      if (r.hopped) events.emit('cat:hop', { x: cat.x, y: cat.y, z: cat.z });
      if (r.landed) { events.emit('cat:land', { impact: r.impact }); if (airT < 0.05) groundFlickers++; }
      airT = cat.grounded ? 0 : airT + h;
      touchPickups();
    }
    // idle clock, part 2: moving or airborne for any reason keeps it at 0; otherwise it runs on dt while live
    if (live) {
      const busy = Math.hypot(cat.vx, cat.vz) > 0.05 || !cat.grounded || cat.windup > 0;
      setIdle(busy || acted ? 0 : cat.idleFor + dt * idleScale);
      if (wasAsleep && acted) { wakes++; if (cat.mood !== 'active') wakeFails++; }
    }
    if (cat.mood !== moodOf(cat.idleFor)) moodMismatch++;
    // invariants over the live state
    frames++;
    if (!layout.island.inside(cat.x, cat.z, TUNE.bound - 0.05)) outFrames++;
    const pen = col.penetration(cat.x, cat.z, TUNE.radius);
    if (pen.p > maxPen) { maxPen = pen.p; maxPenWho = pen.who; }
    if (pen.p > 0.02) insideFrames++;
    if (!pos2s && simT >= 2 - 1e-6) pos2s = { t: +simT.toFixed(3), x: +cat.x.toFixed(4), z: +cat.z.toFixed(4) };
    if (saveDirty) { saveTimer += dt; if (saveTimer > 1) { saveTimer = 0; flushSave(); } }
  }

  function setIdle(v) {
    if (v !== 0 && v < idlePrev - 1e-9) idleBackwards++;   // only a reset to 0 may go down
    cat.idleFor = v; idlePrev = v;
    const m = moodOf(v);
    if (m !== cat.mood) { const prev = cat.mood; cat.mood = m; events.emit('cat:mood', { mood: m, prev }); }
  }

  function newGame() {
    events.emit('game:reset');
    try { localStorage.removeItem(SAVE_KEY); } catch { /* blocked */ }
    const p = new URLSearchParams(location.search); p.set('newgame', '1');
    location.search = p.toString();
  }

  function check() {
    const invariants = [
      { name: 'catOutOfBounds', ok: outFrames === 0, value: outFrames },
      { name: 'catInsideCollider', ok: insideFrames === 0, value: insideFrames },
      { name: 'unreachablePickups', ok: unreachable.length === 0, value: unreachable.length },
      { name: 'timeFromDt', ok: dtTest.relErr <= 0.02, value: dtTest.relErr },
      { name: 'groundedFlicker', ok: groundFlickers === 0, value: groundFlickers },
      { name: 'idleClockMonotonic', ok: idleBackwards === 0, value: idleBackwards },
      { name: 'moodMatchesClock', ok: moodMismatch === 0, value: moodMismatch },
      // every wake from sleep leaves the cat 'active' in the same frame; the idlewake reel must have woken it by its end
      { name: 'wakeOnInput', ok: wakeFails === 0 && !(reels && reels.name === 'idlewake' && reels.info().done && wakes < 1), value: { wakes, fails: wakeFails } },
    ];
    return {
      invariants,
      gameplay: { lit: state.lit.size, fish: state.fish.size, allLit: state.allLit, action: cat.action },
      info: {
        cat: { x: +cat.x.toFixed(3), y: +cat.y.toFixed(3), z: +cat.z.toFixed(3), speed: +cat.speed.toFixed(3), heading: +cat.heading.toFixed(3), action: cat.action, grounded: cat.grounded },
        lit: [...state.lit], fish: [...state.fish], allLit: state.allLit,
        probes: { cell: CELL, reachableCells, unreachable, spawnWalkable: !!grid.walk[sc.j * grid.n + sc.i] },
        maxPenetration: +maxPen.toFixed(4), maxPenetrationWho: maxPenWho, frames,
        dtTest, pos2s, input: input.info(),
        idle: { idleFor: +cat.idleFor.toFixed(2), mood: cat.mood, scale: idleScale, wait: IDLE_WAIT, sleep: IDLE_SLEEP },
        save: { on: saveOn, loadedFrom, failed: saveFailed },
        reel: reels ? reels.info() : null,
      },
    };
  }

  function dispose() {
    flushSave(); input.dispose(); offReady();
    window.removeEventListener('pagehide', flushSave); document.removeEventListener('visibilitychange', onHide);
  }

  return Object.assign(api, { update, check, dispose, newGame, cat });
}
