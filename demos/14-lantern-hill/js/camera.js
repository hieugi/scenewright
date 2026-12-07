// Lantern Hill: diorama follow camera (scenewright-procedural game-camera.md §10–11, camera.md §5).
// Long lens looking down, a calm still/soft/hard window around the cat, delayed look-ahead with lag compensation,
// critically damped springs on every framing value (no jerk on stop, no overshoot), a clamp that keeps the frame over
// the island, and occluders between the camera and the cat faded to paper (ctx.world.occluders).
// Views: hero (follow, default), close (~3 m from the cat), top (whole island), front (low front of the village);
// a slow establishing drift before the Start button. Honours ctx.cameraOverride (__setCamera).
//
// smoothDamp / windowPull / the follow window below are copied from the scenewright-procedural template
// templates/follow-camera.js, whose window and lag-compensation ideas follow papertrails' follow camera
// (MIT, (c) 2026 Shikhar); the code is a fresh implementation (see THIRD_PARTY_NOTICES.md).

// ---------------------------------------------------------------- SmoothDamp (template copy)
// guard = false drops the template's "never overshoot" clamp: on a moving goal that clamp zeroes the velocity the
// frame the goal crosses the value (a one-frame jerk when the cat stops); the critically damped closed form with lag
// compensation does not overshoot a stopping goal by itself (checked with the stopturn reel).
function smoothDamp(cur, target, vel, smoothTime, dt, maxSpeed = Infinity, guard = true) {
  const st = Math.max(1e-4, smoothTime), omega = 2 / st, x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  let change = cur - target;
  const maxChange = maxSpeed * st;
  change = Math.max(-maxChange, Math.min(maxChange, change));
  const tgt = cur - change;
  const temp = (vel + omega * change) * dt;
  let nv = (vel - omega * temp) * exp;
  let out = tgt + (change + temp) * exp;
  if (guard && (target - cur > 0) === (out > target)) { out = target; nv = 0; }
  return { value: out, vel: nv };
}
const smoothstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function windowPull(o, still, hard) {
  const a = Math.abs(o);
  if (a <= still) return 0;
  return Math.sign(o) * (a - still) * smoothstep(still, hard, a);
}

// Follow window in the camera's ground frame (x = screen right, z = toward the camera, y = up).
// Adapted from the template's FollowCamera: limits are passed per update (they follow the frame size), and the goal
// can be clamped (island) before the spring while the hard edge still wins afterwards.
class Follow {
  constructor(start, o) { this.o = o; this.focus = { ...start }; this.vel = { x: 0, y: 0, z: 0 }; this.lead = { x: 0, z: 0 }; this.leadVel = { x: 0, z: 0 }; this.steadyT = 0; this.lastDir = null; this.sv = { x: 0, z: 0 }; this.svVel = { x: 0, z: 0 }; }
  reset(p) { this.focus = { ...p }; this.vel = { x: 0, y: 0, z: 0 }; this.lead = { x: 0, z: 0 }; this.leadVel = { x: 0, z: 0 }; this.steadyT = 0; this.lastDir = null; this.sv = { x: 0, z: 0 }; this.svVel = { x: 0, z: 0 }; }
  update(dt, s, vRaw, lim, clampGoal) {
    const o = this.o;
    // judge direction on a smoothed velocity: a steering stick (or a reel on a grid route) wobbles frame to frame,
    // and the raw direction test kept resetting the lead, so the cat ran ahead of the spring by speed x smoothTime
    for (const k of ['x', 'z']) { const r = smoothDamp(this.sv[k], vRaw[k], this.svVel[k], o.velSmooth, dt, Infinity, false); this.sv[k] = r.value; this.svVel[k] = r.vel; }
    const v = this.sv, sp = Math.hypot(v.x, v.z);
    if (sp > o.minSpeed) {
      const d = { x: v.x / sp, z: v.z / sp };
      if (this.lastDir && d.x * this.lastDir.x + d.z * this.lastDir.z >= o.steadyDot) this.steadyT += dt; else { this.steadyT = 0; this.lastDir = d; }
      if (this.steadyT > 0) this.lastDir = { x: this.lastDir.x * 0.9 + d.x * 0.1, z: this.lastDir.z * 0.9 + d.z * 0.1 };
    } else { this.steadyT = 0; this.lastDir = null; }
    // lag compensation (speed x smoothTime) always, the look-ahead itself only after steady movement
    let lt = { x: v.x * o.smoothTime, z: v.z * o.smoothTime };
    if (this.steadyT >= o.leadDelay && this.lastDir) {
      const towards = Math.max(0, this.lastDir.z);           // lead more when walking toward the camera (+z here)
      const amt = o.lookAhead * (1 + 0.6 * towards);
      lt = { x: lt.x + this.lastDir.x * amt, z: lt.z + this.lastDir.z * amt };
    }
    // the lead never asks for more than LEAD_MAX of the hard window: on a narrow portrait frame a fixed 1.9 m lead put
    // the goal outside the window and the hard edge snapped every turn (round 5, phone)
    for (const k of ['x', 'z']) { const m = (o.leadMax || Infinity) * lim.hard[k]; lt[k] = Math.max(-m, Math.min(m, lt[k])); }
    for (const k of ['x', 'z']) { const r = smoothDamp(this.lead[k], lt[k], this.leadVel[k], o.leadSmooth, dt, Infinity, false); this.lead[k] = r.value; this.leadVel[k] = r.vel; }
    const goal = {};
    for (const k of ['x', 'y', 'z']) {
      const aim = s[k] + (k === 'y' ? 0 : this.lead[k]);
      goal[k] = this.focus[k] + windowPull(aim - this.focus[k], lim.still[k], lim.hard[k]);
    }
    if (o.yDirect) goal.y = s.y;   // height follows the ground under the cat directly (a hill climb never lags)
    if (clampGoal) {
      clampGoal(goal);
      // the clamp may pull the goal away from the subject, but never past 85 % of the hard edge: the spring then
      // keeps the subject inside on its own and the hard snap below stays a rare safety net (no velocity steps)
      // (minus the spring's lag at the current speed: on a narrow portrait frame 0.85 alone left the walking cat
      // pressing the hard edge along the rim, round 5)
      for (const k of ['x', 'z']) { const m = Math.max(0.4 * lim.hard[k], 0.85 * lim.hard[k] - Math.abs(v[k]) * o.smoothTime); goal[k] = Math.max(s[k] - m, Math.min(s[k] + m, goal[k])); }
    }
    for (const k of ['x', 'y', 'z']) {
      const r = smoothDamp(this.focus[k], goal[k], this.vel[k], o.smoothTime, dt, Infinity, false); this.focus[k] = r.value; this.vel[k] = r.vel;
      const off = s[k] - this.focus[k];
      if (Math.abs(off) > lim.hard[k]) { this.focus[k] = s[k] - Math.sign(off) * lim.hard[k]; this.hardHits = (this.hardHits || 0) + 1; this.hardAxis = this.hardAxis || { x: 0, y: 0, z: 0 }; this.hardAxis[k]++; }
    }
    return this.focus;
  }
}

const DEG = Math.PI / 180;

export function create(ctx) {
  const { THREE, camera, params, layout, events, state } = ctx;
  const num = (k, d) => (params.has(k) && params.get(k) !== '' && !Number.isNaN(+params.get(k)) ? +params.get(k) : d);
  const YAW = num('camyaw', 0.18);                // diorama turned a little off the straight front view
  const CAT_MID = 0.28, CAT_TOP = 0.52;          // cat centre / top above its feet
  const VIEWS = {
    // round 5: pitch 40 -> 46 deg at the same 17.5 m (the user asked for no closer): foreground roofs cover less of the
    // path and the cat; portrait screens come in a little (portraitK) so the cat and the fish read on a phone
    hero: { kind: 'follow', fov: 30, pitch: num('campitch', 46) * DEG, dist: num('camdist', 17.5) },
    close: { kind: 'close', fov: 30, pitch: 20 * DEG, dist: 3.1 },
    top: { kind: 'fixed', fov: 30, pitch: 72 * DEG, dist: 56, target: { x: 0, y: 1, z: -0.5 } },
    front: { kind: 'fixed', fov: 30, pitch: 9 * DEG, dist: 30, target: { x: 0, y: 2.6, z: -3 } },
    drift: { kind: 'drift', fov: 30, pitch: 36 * DEG, dist: 46, target: { x: 0, y: 1.6, z: -0.5 } },
  };
  let view = VIEWS[params.get('view')] ? params.get('view') : 'hero';
  // follow distance factor on portrait frames: 1 at square and wider, 0.8 at a 390x844 phone (aspect 0.46), eased between
  const PORTRAIT_K = num('camportrait', 0.8);
  const portraitK = () => { const a = camera.aspect; if (a >= 1) return 1; const w = Math.max(0, Math.min(1, (1 - a) / (1 - 0.462))); return 1 + (PORTRAIT_K - 1) * w; };
  const heroView = () => { const h = VIEWS.hero; HERO_EFF.dist = h.dist * portraitK(); return HERO_EFF; };
  const HERO_EFF = { ...VIEWS.hero };

  // ground basis from the yaw: b = from target toward the camera, r = screen right, f = forward
  const basisOf = (yaw) => { const bx = Math.sin(yaw), bz = Math.cos(yaw); return { bx, bz, fx: -bx, fz: -bz, rx: bz, rz: -bx }; };
  const B = basisOf(YAW);
  ctx.camBasis = { fx: B.fx, fz: B.fz, rx: B.rx, rz: B.rz };
  const toCam = (p) => ({ x: p.x * B.rx + p.z * B.rz, y: p.y, z: p.x * B.bx + p.z * B.bz });
  const toWorld = (q) => ({ x: q.x * B.rx + q.z * B.bx, y: q.y, z: q.x * B.rz + q.z * B.bz });

  const follow = new Follow(toCam(state.cat), { smoothTime: 0.42, lookAhead: 1.9, leadMax: 0.75, leadDelay: 0.5, leadSmooth: 0.8, minSpeed: 0.3, steadyDot: 0.85, velSmooth: 0.3, yDirect: true });
  const followClose = new Follow(toCam(state.cat), { smoothTime: 0.3, lookAhead: 0.3, leadDelay: 0.4, leadSmooth: 0.6, minSpeed: 0.3, steadyDot: 0.85, velSmooth: 0.3, yDirect: true });
  const SIDE = 0.2;                               // side probe offset (m)
  const COMPOSE_REST = { x: -0.02, y: -0.06 };    // cat a little below the centre: the path ahead shows (round 5)
  const compose = { ...COMPOSE_REST }, composeVel = { x: 0, y: 0 };   // where the cat sits on screen (NDC), eased
  const ISLAND_CLAMP = 6.0;                       // focus stays within this radius: the frame keeps the island under it

  // ---- pose helpers -----------------------------------------------------------------------------------------
  const pose = { pos: new THREE.Vector3(), target: new THREE.Vector3(), fov: 30 };
  function orbitPose(out, target, yaw, pitch, dist, fov) {
    const bx = Math.sin(yaw), bz = Math.cos(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    out.target.set(target.x, target.y, target.z);
    out.pos.set(target.x + bx * cp * dist, target.y + sp * dist, target.z + bz * cp * dist);
    out.fov = fov; return out;
  }
  // short-side lens rule: the base fov holds on the short side of the frame (9:16 comes closer)
  const vfovFor = (fov) => (camera.aspect >= 1 ? fov : 2 * Math.atan(Math.tan((fov * DEG) / 2) / camera.aspect) / DEG);

  // follow limits from the frame size: hard edge well inside the middle 60 %
  function limits(v) {
    const vf = vfovFor(v.fov) * DEG, halfH = v.dist * Math.tan(vf / 2), halfW = halfH * camera.aspect;
    const sinP = Math.max(0.3, Math.sin(v.pitch));
    const hardX = 0.42 * halfW, hardZ = (0.4 * halfH) / sinP;    // 0.36 -> 0.4 with the steeper round-5 pitch (rim snaps)
    return {
      still: { x: Math.min(1.0, hardX * 0.45), y: 0.3, z: Math.min(0.7, hardZ * 0.4) },
      hard: { x: hardX, y: 0.36 * halfH, z: hardZ },
    };
  }
  // the island clamp acts on the un-composed focus; the composition offset (shift) is added after the follow window
  // (round 5: added before it, the still zone swallowed it and the cat stayed mid-frame)
  const shift = { x: 0, z: 0 };
  const clampIsland = (goalCam) => {
    const w = toWorld(goalCam), r = Math.hypot(w.x, w.z);
    if (r > ISLAND_CLAMP) { w.x *= ISLAND_CLAMP / r; w.z *= ISLAND_CLAMP / r; const c = toCam(w); goalCam.x = c.x; goalCam.z = c.z; }
  };

  // settle the follow window at the cat's resting framing before the first frame (the spawn is near the rim, so the
  // island clamp would otherwise pull the focus during the first second of a reel)
  function settle() {
    const c = state.cat, sc = toCam({ x: c.x, y: layout.groundY(c.x, c.z) + CAT_MID, z: c.z }), z0 = { x: 0, y: 0, z: 0 };
    follow.reset(sc);
    for (let i = 0; i < 240; i++) follow.update(1 / 60, sc, z0, limits(heroView()), clampIsland);
    follow.vel = { x: 0, y: 0, z: 0 }; follow.leadVel = { x: 0, z: 0 }; follow.svVel = { x: 0, z: 0 };
    followClose.reset(sc);
  }
  settle();

  // ---- view switches blend from the current pose (smoothstep, no jump) --------------------------------------------
  const from = { pos: new THREE.Vector3().copy(camera.position), target: new THREE.Vector3(0, 1.5, 0), fov: camera.fov };
  let blendT = 1, blendDur = 1.6, wasStarted = state.started;
  const curTarget = new THREE.Vector3(0, 1.5, 0);
  function beginBlend(dur = 1.6) { from.pos.copy(camera.position); from.target.copy(curTarget); from.fov = camera.fov; blendT = 0; blendDur = ctx.reducedMotion ? Math.min(dur, 0.8) : dur; }
  function setView(name) {
    if (!VIEWS[name] || name === 'drift') return;
    if (name === view) return;
    view = name; beginBlend();
    const c = toCam({ x: state.cat.x, y: state.cat.y + CAT_MID, z: state.cat.z });
    if (name === 'hero') follow.reset(c);
    if (name === 'close') followClose.reset(c);
  }
  const offView = events.on('view', (e) => setView(e && e.name));
  const testRun = params.has('reel') || (params.has('manual') && params.get('manual') !== '0');
  const offStart = events.on('game:start', () => { if (!wasStarted) { wasStarted = true; settle(); if (!testRun) beginBlend(2.2); } });

  // ---- occluders: fade the ones between the camera and the cat ----------------------------------------------------
  const ray = new THREE.Ray(), rc = new THREE.Raycaster(), hitP = new THREE.Vector3(), dir = new THREE.Vector3();
  // f.a is visibility (1 = opaque); occluder.setFade takes the fade amount (0 = opaque, 1 = faded), as houses.js does
  const fades = new Map();                        // id -> { a, hold, box, obj }
  const occluders = () => (ctx.world && ctx.world.occluders) || (ctx.modules.world && ctx.modules.world.occluders) || null;
  function segBlocked(o, from3, to3) {
    dir.subVectors(to3, from3); const len = dir.length(); if (len < 1e-4) return false; dir.divideScalar(len);
    ray.set(from3, dir);
    if (!o.box) { o.box = new THREE.Box3().setFromObject(o.obj); }
    if (o.box.isEmpty()) return false;
    if (!ray.intersectBox(o.box, hitP) || hitP.distanceTo(from3) > len) return false;
    rc.set(from3, dir); rc.near = 0; rc.far = len - 0.05;
    return rc.intersectObject(o.obj, true).length > 0;
  }
  const pMid = new THREE.Vector3(), pTop = new THREE.Vector3(), pAhead = new THREE.Vector3(), pL = new THREE.Vector3(), pR = new THREE.Vector3();
  // round 5: the ground the cat is about to walk on and its feet count too, so a big foreground house that hides the
  // path ahead dissolves before the cat gets there (critic: "large houses in the foreground hide the path and the cat")
  const pFeet = new THREE.Vector3(), PATH_AHEAD = [1.2, 2.6], pPath = PATH_AHEAD.map(() => new THREE.Vector3());
  let pathFades = 0;
  let occludedFrames = 0, occluderCount = 0, fadedNow = [];
  function occlusion(dt, counting) {
    const list = occluders();
    if (!list || !list.length) { occluderCount = 0; return; }
    occluderCount = list.length;
    const c = state.cat;
    pMid.set(c.x, c.y + CAT_MID, c.z); pTop.set(c.x, c.y + CAT_TOP, c.z);
    pAhead.set(c.x + c.vx * 0.7, c.y + CAT_MID, c.z + c.vz * 0.7);     // fade a little before the cat walks behind
    pFeet.set(c.x, c.y + 0.06, c.z);
    const sp = Math.hypot(c.vx, c.vz), hx = sp > 0.3 ? c.vx / sp : Math.sin(c.heading || 0), hz = sp > 0.3 ? c.vz / sp : Math.cos(c.heading || 0);
    PATH_AHEAD.forEach((k, i) => { const x = c.x + hx * k, z = c.z + hz * k; pPath[i].set(x, layout.groundY(x, z) + 0.15, z); });
    // a slightly fat probe: two rays SIDE m either side (screen right, about the cat's own half width) so an edge sliding
    // in is caught one frame early; wider probes faded houses that never covered the cat (round 2 "ghost houses")
    const b = ctx.camBasis;
    pL.set(c.x - b.rx * SIDE, c.y + CAT_MID, c.z - b.rz * SIDE); pR.set(c.x + b.rx * SIDE, c.y + CAT_MID, c.z + b.rz * SIDE);
    const cp = camera.position;
    fadedNow = [];
    let blockedUnfaded = false;
    for (const occ of list) {
      if (!occ || !occ.object3d) continue;
      let f = fades.get(occ.id);
      if (!f || f.obj !== occ.object3d) { f = { a: 1, hold: 0, box: null, obj: occ.object3d }; fades.set(occ.id, f); }
      const mid = segBlocked(f, cp, pMid);
      const any = mid || segBlocked(f, cp, pTop) || segBlocked(f, cp, pAhead) || segBlocked(f, cp, pL) || segBlocked(f, cp, pR) || segBlocked(f, cp, pFeet);
      // path probes skip a piece the probe stands in (the cat walking up to a house must not dissolve it)
      let path = false;
      if (!any) for (const q of pPath) { if (f.box && !f.box.isEmpty() && f.box.containsPoint(q)) continue; if (segBlocked(f, cp, q)) { path = true; break; } }
      if (path && f.hold <= 0 && f.a > 0.99) pathFades++;
      if (any || path) f.hold = 0.5; else f.hold = Math.max(0, f.hold - dt);
      if (counting && mid && f.a > 0.6) blockedUnfaded = true;
      const target = f.hold > 0 ? 0.22 : 1;
      let a = f.a + (target - f.a) * (1 - Math.exp(-dt * (target < f.a ? 18 : 6)));
      if (a > 0.995 && target === 1) a = 1;
      if (Math.abs(a - f.a) > 1e-3 || (a === 1 && f.a !== 1)) { f.a = a; try { occ.setFade && occ.setFade(1 - a); } catch (e) { ctx.logError('camera setFade', e); } }
      if (f.a < 0.99) fadedNow.push(occ.id);
    }
    if (counting && !blockedUnfaded && thinCovers(camera.position, pMid)) { blockedUnfaded = true; thinFrames++; }
    if (blockedUnfaded) occludedFrames++;
  }

  // ---- thin pieces (lantern posts, tree trunks): opaque, other owners' meshes, not faded -------------------------
  // A thin piece only hides the cat when it is near the camera: it covers the cat when its angular width is at least
  // the cat's (r_piece / d_piece >= r_cat / d_cat) and it crosses the camera->cat segment below its top. Those come
  // from the layout (same data that places them), so no raycast is needed. The cure is the sight assist of
  // game-camera.md §10.5: ease the yaw around the piece (gentlest offset first, hysteresis), never a fade.
  const THIN = [];
  for (const l of layout.lanterns) THIN.push({ x: l.x, z: l.z, r: 0.16, y0: l.y, y1: l.y + (l.postHeight || 1.55) + 0.45 });
  // trunks of trees that are world occluders fade with their crown (plants.js), so only the others count here
  const occIds = () => new Set(((occluders() || [])).map((o) => o && o.id));
  const OCC_AT_CREATE = occIds();
  for (const t of layout.trees) if (t.kind !== 'bush' && t.kind !== 'shrub' && !OCC_AT_CREATE.has(t.id)) THIN.push({ x: t.x, z: t.z, r: 0.3, y0: layout.terrain.height(t.x, t.z), y1: layout.terrain.height(t.x, t.z) + t.h * 0.55 });
  const CAT_R = 0.27;
  function thinCovers(cam, cat) {
    const dx = cat.x - cam.x, dy = cat.y - cam.y, dz = cat.z - cam.z, L = Math.hypot(dx, dy, dz), L2 = dx * dx + dz * dz || 1e-9;
    for (const p of THIN) {
      const t = Math.max(0, Math.min(1, ((p.x - cam.x) * dx + (p.z - cam.z) * dz) / L2));
      if (t >= 0.999) continue;
      const qx = cam.x + dx * t, qz = cam.z + dz * t, y = cam.y + dy * t;
      if (Math.hypot(p.x - qx, p.z - qz) > p.r + 0.05 || y < p.y0 || y > p.y1) continue;
      const dPiece = Math.max(0.05, L * t);
      if (p.r / dPiece >= CAT_R / L) return true;           // as wide as the cat or wider on screen
    }
    return false;
  }
  const SIGHT = [0, 0.14, -0.14, 0.28, -0.28, 0.42, -0.42, 0.6, -0.6, 0.85, -0.85];   // wide tiers matter only up close
  const sight = { target: 0, value: 0, vel: 0, clearT: 0 };
  const camAt = new THREE.Vector3(), catAt = new THREE.Vector3(), catAhead = new THREE.Vector3(), tmpPose = { pos: new THREE.Vector3(), target: new THREE.Vector3(), fov: 30 };
  let thinFrames = 0, assistSwitches = 0;
  function sightAssist(dt, focusW, v) {
    const c = state.cat; catAt.set(c.x, c.y + CAT_MID, c.z);
    const la = v.kind === 'close' ? 0.8 : 0.4; catAhead.set(c.x + c.vx * la, c.y + CAT_MID, c.z + c.vz * la);   // turn before the cat walks behind the piece
    const blockedAt = (off) => { orbitPose(tmpPose, focusW, YAW + off, v.pitch, v.dist, 30); camAt.copy(tmpPose.pos); return thinCovers(camAt, catAt) || thinCovers(camAt, catAhead); };
    if (blockedAt(sight.target)) {
      const pick = SIGHT.find((o) => !blockedAt(o));
      if (pick !== undefined && pick !== sight.target) { sight.target = pick; assistSwitches++; }
      sight.clearT = 0;
    } else if (sight.target !== 0) {
      sight.clearT = blockedAt(0) ? 0 : sight.clearT + dt;
      if (sight.clearT > 0.6) { sight.target = 0; sight.clearT = 0; }
    }
    if (dt > 0) { const r = smoothDamp(sight.value, sight.target, sight.vel, v.kind === 'close' ? 0.3 : 0.55, dt, Infinity, false); sight.value = r.value; sight.vel = r.vel; }
    return sight.value;
  }

  // ---- frame checks ------------------------------------------------------------------------------------------------
  const ndc = new THREE.Vector3();
  let outOfFrame = 0, countedFrames = 0, worstNdc = 0;
  const prevPos = new THREE.Vector3().copy(camera.position), prevVel = new THREE.Vector3(), velNow = new THREE.Vector3();
  let maxAccel = 0, driftT = 0;

  function update(dt) {
    if (ctx.cameraOverride) return;               // a test tool owns the camera
    if (!(dt > 0)) dt = 0;
    const c = state.cat;
    const started = state.started;
    const v = started ? (view === 'hero' ? heroView() : VIEWS[view]) : VIEWS.drift;
    if (v.kind === 'follow' || v.kind === 'close') {
      const f = v.kind === 'follow' ? follow : followClose;
      const lim = v.kind === 'follow' ? limits(v) : { still: { x: 0.2, y: 0.1, z: 0.2 }, hard: { x: 0.6, y: 0.3, z: 0.6 } };
      // the ground height (not the hop height) drives the frame: hops do not nod the camera (game-camera.md §10.3)
      const sc = toCam({ x: c.x, y: layout.groundY(c.x, c.z) + CAT_MID, z: c.z }), vc = toCam({ x: c.vx, y: 0, z: c.vz });
      if (v.kind === 'follow') {
        // compose: the cat sits a little below the centre so more of the path and village ahead is in frame (round 5);
        // with the card open (bottom-right, or top-right on touch) it also moves a little left, clear of the card
        const ui = ctx.ui && ctx.ui.panel, open = !!(ui && ui.open && ui.visible), top = ui && ui.corner === 'tr';
        const want = open ? (top ? { x: -0.1, y: -0.12 } : { x: -0.12, y: -0.02 }) : COMPOSE_REST;
        for (const k of ['x', 'y']) { const r = smoothDamp(compose[k], want[k], composeVel[k], 0.9, dt, Infinity, false); compose[k] = r.value; composeVel[k] = r.vel; }
        const vf = vfovFor(v.fov) * DEG, halfH = v.dist * Math.tan(vf / 2), halfW = halfH * camera.aspect, sinP = Math.max(0.3, Math.sin(v.pitch));
        shift.x = -compose.x * halfW; shift.z = (compose.y * halfH) / sinP;
      } else { shift.x = 0; shift.z = 0; }
      if (dt > 0) f.update(dt, sc, vc, lim, v.kind === 'follow' ? clampIsland : null);
      const fw = toWorld({ x: f.focus.x + shift.x, y: f.focus.y, z: f.focus.z + shift.z });
      const yawOff = sightAssist(dt, fw, v);
      orbitPose(pose, fw, YAW + yawOff, v.pitch, v.dist, vfovFor(v.fov));
    } else if (v.kind === 'drift') {
      driftT += dt;
      const yaw = YAW + 0.22 * Math.sin((2 * Math.PI * driftT) / 48);
      orbitPose(pose, v.target, yaw, v.pitch + 0.04 * Math.sin((2 * Math.PI * driftT) / 61), v.dist, vfovFor(v.fov));
    } else {
      orbitPose(pose, v.target, YAW, v.pitch, v.dist, vfovFor(v.fov));
    }
    // blend from the previous pose after a view change or the start
    if (blendT < 1) {
      blendT = Math.min(1, blendT + dt / blendDur);
      const w = smoothstep(0, 1, blendT);
      pose.pos.lerpVectors(from.pos, pose.pos, w);
      pose.target.lerpVectors(from.target, pose.target, w);
      pose.fov = from.fov + (pose.fov - from.fov) * w;
    }
    camera.position.copy(pose.pos);
    curTarget.copy(pose.target);
    camera.lookAt(curTarget);
    if (Math.abs(camera.fov - pose.fov) > 1e-3) { camera.fov = pose.fov; camera.updateProjectionMatrix(); }
    camera.updateMatrixWorld();

    // input basis = the camera's ground heading (keeps WASD screen-relative in every view)
    const fx = curTarget.x - camera.position.x, fz = curTarget.z - camera.position.z, fl = Math.hypot(fx, fz);
    if (fl > 1e-3) { const b = ctx.camBasis; b.fx = fx / fl; b.fz = fz / fl; b.rx = -b.fz; b.rz = b.fx; }

    const counting = started && blendT >= 1 && (v.kind === 'follow' || v.kind === 'close');
    occlusion(dt, counting);
    if (counting && dt > 0) {
      countedFrames++;
      ndc.set(c.x, c.y + CAT_MID, c.z).project(camera);
      const m = Math.max(Math.abs(ndc.x), Math.abs(ndc.y));
      worstNdc = Math.max(worstNdc, m);
      if (m > 0.6 || ndc.z > 1) outOfFrame++;
      velNow.subVectors(camera.position, prevPos).divideScalar(dt);
      if (countedFrames > 2) maxAccel = Math.max(maxAccel, velNow.distanceTo(prevVel) / dt);
      prevVel.copy(velNow);
    }
    prevPos.copy(camera.position);
  }

  function check() {
    return {
      invariants: [
        { name: 'catOccludedFrames', ok: occludedFrames === 0, value: occludedFrames },
        { name: 'catInFrame', ok: outOfFrame === 0, value: outOfFrame },
      ],
      info: {
        view: state.started ? view : 'drift', override: !!ctx.cameraOverride, yaw: YAW,
        fov: +camera.fov.toFixed(2), countedFrames, framesOutOfMiddle60: outOfFrame, worstCatNdc: +worstNdc.toFixed(3),
        occluders: occluderCount, faded: fadedNow, occludedFrames, maxCamAccel: +maxAccel.toFixed(2),
        thinBlockedFrames: thinFrames, pathFades, sightAssist: { yaw: +sight.value.toFixed(3), switches: assistSwitches },
        hardEdgeHits: (follow.hardHits || 0) + (followClose.hardHits || 0), hardEdgeAxis: follow.hardAxis || null,
        pos: camera.position.toArray().map((x) => +x.toFixed(2)), target: curTarget.toArray().map((x) => +x.toFixed(2)),
      },
    };
  }

  function dispose() { offView(); offStart(); }
  return { update, check, dispose, setView, get view() { return view; } };
}
