// Creekside Forge: user camera. Module 'camera' (SCENE-BRIEF.md §3b), owner B6.
// Skills: scenewright-procedural camera.md (§2 near-plane sphere, §3 soft bounds, §4 collision from build data, §5 orbit
// spring arm, §9 random fuzz), game-camera.md §10.1 (critically damped springs on every framing value);
// scenewright-gameplay loop-input.md (§2 keys tracked globally and cleared on blur, §3 e.code, §5 one active pointer,
// §6 touch-action none, the page never zooms).
//
// One rig for both ways of moving: the camera sits at  pos = target + dist · u(yaw, pitch)  and looks along -u.
//   orbit: dist 0.6–26 m around a target that walks the bank (WASD / arrows / right-drag / two fingers / double-click);
//   walk:  dist → 0, the target is the eye (1.6 m above the ground) inside layout.walkArea; WASD walks, drag looks.
//   inspect (driven by inspect.js): target fixed on the object, macro orbit inside its min/max distance.
// Every value (target xyz, yaw, pitch, dist, fov) goes through smoothDamp WITHOUT the never-overshoot clamp: that clamp
// zeroes the velocity whenever the goal itself moves and jerks the camera when a drag or key stops (demo 14 lesson).
// Constraints, in order: pitch and distance limits; orbit sphere (layout.orbit.maxDist); spring arm from the target
// (boxes of every userData.solid object, pull in at once, release slowly); push the near-plane sphere out of solid boxes;
// ground (layout.terrain.height) and water. Poses placed by __setCamera (test tools) are kept exactly until the user moves.
//
// Events in: view {name, def} (snap), camera:set (exact pose), camera:click is emitted for inspect.js (handled flag).
// API (ctx.modules.camera): goToView(name), setMode('orbit'|'walk'), getState(), setState(s, {snap, travel}),
//   setInspect({target, minDist, maxDist, pose}, {snap}), clearInspect(), solidBoxes(), resolvePoint(p, ignoreBox), fuzz(n).
// URL: ?reel=walk (scripted walk along the bank through the key path, for frames.mjs), ?fuzz=1 (random poses at check).

const DEG = Math.PI / 180;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const fin = (x, d = 0) => (Number.isFinite(x) ? x : d);
const wrapPi = (a) => { a = (a + Math.PI) % (2 * Math.PI); if (a < 0) a += 2 * Math.PI; return a - Math.PI; };

/** critically damped spring (game-camera.md §10.1), no overshoot clamp (see header) */
function smoothDamp(cur, target, vel, smoothTime, dt) {
  const st = Math.max(1e-4, smoothTime), omega = 2 / st, x = omega * dt;
  const e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = cur - target, temp = (vel + omega * change) * dt;
  return [target + (change + temp) * e, (vel - omega * temp) * e];
}

export function create(ctx) {
  const { THREE, camera, layout: L, renderer, events } = ctx;
  const canvas = renderer.domElement;
  const P = ctx.params;
  const eye = L.walkArea.eyeHeight || 1.6;
  const ORBIT = { minDist: 0.6, maxDist: L.orbit.maxDist || 26, minPitch: -12 * DEG, maxPitch: (L.orbit.maxPolarDeg || 88) * DEG };
  const WALK = { minPitch: -70 * DEG, maxPitch: 70 * DEG, speed: 1.4, run: 3.2, body: 0.28 };
  const offs = [];
  const on = (n, f) => offs.push(events.on(n, f));

  // near-plane sphere (camera.md §2): r >= near * sqrt(1 + tan^2(fovH/2) + tan^2(fovV/2)), +20 %
  const nearR = () => {
    const tv = Math.tan((camera.fov * DEG) / 2), th = tv * camera.aspect;
    return camera.near * Math.sqrt(1 + tv * tv + th * th) * 1.2 + 0.01;
  };

  // ---- state: current (cur), goal, velocities ---------------------------------------------------------------------
  const KEYS = ['tx', 'ty', 'tz', 'yaw', 'pitch', 'dist', 'fov'];
  const cur = { tx: 0, ty: 1, tz: 2.5, yaw: 0, pitch: 0.3, dist: 8, fov: 40 };
  const goal = { ...cur };
  const vel = Object.fromEntries(KEYS.map((k) => [k, 0]));
  let mode = 'orbit';           // 'orbit' | 'walk' | 'inspect'
  let inspect = null;           // { target, minDist, maxDist }
  let travel = 0;               // > 0 while a programmatic move is under way (longer smoothing)
  let exact = false;            // pose placed by __setCamera: leave the camera alone until the user moves
  let armLen = Infinity;        // spring arm length (orbit)
  const stats = { viewsAdjusted: {}, pushes: 0, armHits: 0, lastResolve: null, fuzz: null, hugeSolids: [] };

  function poseToState(pos, target, fov) {
    const dx = pos[0] - target[0], dy = pos[1] - target[1], dz = pos[2] - target[2];
    const d = Math.hypot(dx, dy, dz) || 1e-3;
    return { tx: target[0], ty: target[1], tz: target[2], yaw: Math.atan2(dx, dz), pitch: Math.asin(clamp(dy / d, -1, 1)), dist: d, fov: fov || 40 };
  }
  const uOf = (yaw, pitch) => [Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw)];

  function snapTo(s) {
    for (const k of KEYS) if (k in s) { cur[k] = fin(s[k], cur[k]); goal[k] = cur[k]; vel[k] = 0; }
    armLen = Infinity; travel = 0;
  }
  function setGoal(s, { travelTime = 0.75 } = {}) {
    for (const k of KEYS) if (k in s) goal[k] = fin(s[k], goal[k]);
    // shortest way round for yaw
    goal.yaw = cur.yaw + wrapPi(goal.yaw - cur.yaw);
    travel = travelTime;
  }

  // ---- solid boxes (built by other modules; static, refreshed every 2 s) -------------------------------------------
  let solids = [], solidsAt = -1e9, solidCount = -1;
  const tmpBox = new THREE.Box3(), tmpM = new THREE.Matrix4();
  const visibleChain = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
  function collectSolids(force = false) {
    const now = performance.now();
    if (!force && now - solidsAt < 2000) return solids;
    solidsAt = now;
    const out = [], huge = [];
    let n = 0;
    ctx.scene.traverse((o) => {
      if (!o.userData.solid || !visibleChain(o)) return;
      n++;
      o.updateWorldMatrix(true, true);
      if (o.isInstancedMesh && o.geometry) {
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        for (let i = 0; i < Math.min(o.count, 4000); i++) {
          o.getMatrixAt(i, tmpM); tmpM.premultiply(o.matrixWorld);
          out.push({ box: o.geometry.boundingBox.clone().applyMatrix4(tmpM), id: o.userData.layoutId || o.name || 'instanced' });
        }
        return;
      }
      const b = new THREE.Box3().expandByObject(o, true);
      if (b.isEmpty()) return;
      const s = b.getSize(new THREE.Vector3());
      // a box this large is a whole set piece flagged solid (terrain, a hollow group): it would trap the camera
      if (s.x > 30 && s.z > 30) { huge.push(o.userData.layoutId || o.name || o.type); return; }
      out.push({ box: b, id: o.userData.layoutId || o.name || o.type });
    });
    solids = out; solidCount = n; stats.hugeSolids = huge;
    return solids;
  }

  // ---- point constraints ---------------------------------------------------------------------------------------------
  const v = new THREE.Vector3(), q = new THREE.Vector3();
  function groundAt(x, z) {
    let h = L.terrain.height(x, z);
    const n = L.creek.nearest(x, z);
    if (n.edge < 0.05) h = Math.max(h, L.creek.waterY);
    return h;
  }
  /** push point p (Vector3) out of solid boxes by radius r; ignore = box to skip (the one holding the target) */
  function pushOut(p, r, ignore = null) {
    let moved = 0;
    for (let it = 0; it < 3; it++) {
      let any = false;
      for (const s of solids) {
        if (s === ignore || (ignore && ignore.has && ignore.has(s))) continue;
        const b = s.box;
        q.copy(p).clamp(b.min, b.max);
        const d = q.distanceTo(p);
        if (d >= r) continue;
        any = true; stats.pushes++;
        if (d > 1e-6) { v.subVectors(p, q).multiplyScalar((r - d) / d); p.add(v); moved += r - d; }
        else {
          // centre inside the box: leave through the nearest face (never down through the ground)
          const c = [p.x - b.min.x, b.max.x - p.x, p.y - b.min.y + 1e3, b.max.y - p.y, p.z - b.min.z, b.max.z - p.z];
          let k = 0; for (let i = 1; i < 6; i++) if (c[i] < c[k]) k = i;
          const ax = ['x', 'x', 'y', 'y', 'z', 'z'][k], sg = k % 2 ? 1 : -1;
          p[ax] = (sg > 0 ? b.max[ax] : b.min[ax]) + sg * r; moved += r;
        }
      }
      if (!any) break;
    }
    return moved;
  }
  function aboveGround(p, r) {
    const h = groundAt(p.x, p.z) + Math.max(r, 0.12);
    if (p.y < h) { p.y = h; return true; }
    return false;
  }
  /** segment a→b against solid boxes expanded by r: smallest hit fraction (1 = clear) */
  const ray = new THREE.Ray(), hit = new THREE.Vector3(), eb = new THREE.Box3();
  function sweep(a, b, r, ignore) {
    const len = a.distanceTo(b); if (len < 1e-6) return 1;
    ray.origin.copy(a); ray.direction.subVectors(b, a).divideScalar(len);
    let best = 1;
    for (const s of solids) {
      if (ignore && ignore.has(s)) continue;
      eb.copy(s.box).expandByScalar(r);
      if (eb.containsPoint(a)) continue;
      if (ray.intersectBox(eb, hit)) { const f = a.distanceTo(hit) / len; if (f < best) best = f; }
    }
    return best;
  }
  function boxesHolding(p) { const set = new Set(); for (const s of solids) if (s.box.containsPoint(p)) set.add(s); return set; }

  // ---- walk area: clamp a point (x, z) into the polygon ---------------------------------------------------------------
  const poly = L.walkArea.polygon;
  function clampToWalk(x, z, margin = 0.05) {
    if (L.walkArea.contains(x, z)) return [x, z];
    let bx = x, bz = z, bd = Infinity;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [ax, az] = poly[j], [cx, cz] = poly[i];
      const ex = cx - ax, ez = cz - az, l2 = ex * ex + ez * ez || 1;
      const f = clamp(((x - ax) * ex + (z - az) * ez) / l2, 0, 1);
      const px = ax + ex * f, pz = az + ez * f, d = Math.hypot(x - px, z - pz);
      if (d < bd) { bd = d; bx = px; bz = pz; }
    }
    // step a little inside
    const cxm = poly.reduce((s, p) => s + p[0], 0) / poly.length, czm = poly.reduce((s, p) => s + p[1], 0) / poly.length;
    const dx = cxm - bx, dz = czm - bz, dl = Math.hypot(dx, dz) || 1;
    return [bx + (dx / dl) * margin, bz + (dz / dl) * margin];
  }

  // ---- input ------------------------------------------------------------------------------------------------------------
  const keys = new Set();
  const typing = (e) => e.target && /input|textarea|select/i.test(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'checkbox';
  const MOVE_CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'KeyQ', 'KeyE']);
  const onKeyDown = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
    if (MOVE_CODES.has(e.code)) { keys.add(e.code); userMoved(); if (e.code.startsWith('Arrow')) e.preventDefault(); }
    if (e.code === 'KeyV' && !e.repeat) setMode(mode === 'walk' ? 'orbit' : 'walk');
  };
  const onKeyUp = (e) => keys.delete(e.code);          // never gated: a key released inside a menu must not stick
  const clearInput = () => { keys.clear(); pointers.clear(); drag = null; };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', clearInput);
  on('visibility', ({ hidden } = {}) => { if (hidden) clearInput(); });

  function userMoved() {
    if (exact) {
      // adopt the tool's pose as the starting state
      const t = ctx.cameraOverride?.target || [camera.position.x, camera.position.y, camera.position.z - 1];
      snapTo(poseToState([camera.position.x, camera.position.y, camera.position.z], t, camera.fov));
      exact = false;
    }
    ctx.cameraOverride = null;
    travel = 0;
  }

  // pointers: one finger / left button = orbit (look in walk), right / shift / two fingers = pan (walk: move)
  const pointers = new Map();
  let drag = null, lastTap = { t: 0, x: 0, y: 0 }, pinch = null;
  canvas.style.touchAction = 'none';
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  const onDown = (e) => {
    if (pointers.size >= 2) return;                       // one active pointer per control, ignore a third finger
    canvas.setPointerCapture?.(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now(), button: e.button, shift: e.shiftKey });
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }; drag = null; }
    else drag = { pan: e.button === 2 || e.button === 1 || e.shiftKey, moved: 0 };
  };
  const onMove = (e) => {
    const p = pointers.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      userMoved();
      if (pinch.d > 10 && d > 10) zoomBy(pinch.d / d);
      panBy(mx - pinch.mx, my - pinch.my);
      pinch = { d, mx, my };
      return;
    }
    if (!drag) return;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    if (drag.moved < 4) return;                            // a click, not a drag yet
    userMoved();
    if (drag.pan) panBy(dx, dy);
    else rotateBy(dx, dy);
  };
  const onUp = (e) => {
    const p = pointers.get(e.pointerId); pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (!p) return;
    const moved = Math.hypot(e.clientX - p.x0, e.clientY - p.y0), dt = performance.now() - p.t0;
    if (moved < 6 && dt < 450 && pointers.size === 0 && p.button === 0) {
      const now = performance.now();
      const dbl = now - lastTap.t < 380 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 24;
      lastTap = dbl ? { t: 0, x: 0, y: 0 } : { t: now, x: e.clientX, y: e.clientY };
      click(e.clientX, e.clientY, dbl);
    }
    drag = null;
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  const onWheel = (e) => { e.preventDefault(); userMoved(); zoomBy(Math.exp(clamp(e.deltaY, -200, 200) * 0.0012)); };
  canvas.addEventListener('wheel', onWheel, { passive: false });

  const ndc = (x, y) => { const r = canvas.getBoundingClientRect(); return [((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1]; };
  // clicks before the page is ready (and 1.5 s after) are ignored: capture tools click the canvas centre at load to
  // count as a user gesture, which must not open inspect mode or move the camera
  let readyAt = Infinity;
  on('ready', () => { readyAt = performance.now(); });
  function click(x, y, dbl) {
    if (performance.now() - readyAt < 1500 || !Number.isFinite(readyAt)) return;
    const ev = { x, y, ndc: ndc(x, y), double: dbl, handled: false };
    events.emit('camera:click', ev);                      // inspect.js gets the first say
    if (ev.handled || !dbl || mode === 'inspect') return;
    const g = pickGround(ev.ndc);
    if (!g) return;
    userMoved();
    const [gx, gz] = clampToWalk(g.x, g.z, 0.2);
    if (mode === 'walk') setGoal({ tx: gx, tz: gz, ty: groundAt(gx, gz) + eye }, { travelTime: 0.9 });
    else setGoal({ tx: gx, tz: gz, ty: groundAt(gx, gz) + 0.9 }, { travelTime: 0.9 });
  }
  const rc = new THREE.Raycaster();
  /** ray against the analytic ground (same height function the terrain is built from): march + bisect */
  function pickGround([nx, ny]) {
    rc.setFromCamera({ x: nx, y: ny }, camera);
    const o = rc.ray.origin, d = rc.ray.direction;
    let prev = 0, f = (t) => o.y + d.y * t - groundAt(o.x + d.x * t, o.z + d.z * t);
    if (f(0) < 0) return null;
    for (let t = 0.2; t < 80; t += 0.25) {
      if (f(t) < 0) {
        let a = prev, b = t;
        for (let i = 0; i < 20; i++) { const m = (a + b) / 2; if (f(m) < 0) b = m; else a = m; }
        return { x: o.x + d.x * b, y: o.y + d.y * b, z: o.z + d.z * b };
      }
      prev = t;
    }
    return null;
  }

  function rotateBy(dx, dy) {
    const k = mode === 'walk' ? 0.0032 : 0.0055;
    goal.yaw -= dx * k * (camera.fov / 40);
    goal.pitch += dy * k * (camera.fov / 40);
    limitGoal();
  }
  function zoomBy(f) {
    if (mode === 'walk') { stepWalk(0, (1 - f) * 6); return; }
    goal.dist = goal.dist * f; limitGoal();
  }
  function panBy(dx, dy) {
    if (mode === 'inspect') return;
    if (mode === 'walk') { stepWalk(-dx * 0.01, dy * 0.01); return; }
    const s = Math.max(0.5, cur.dist) * 0.0016 * (camera.fov / 40);
    const fx = -Math.sin(cur.yaw), fz = -Math.cos(cur.yaw), rx = Math.cos(cur.yaw), rz = -Math.sin(cur.yaw);
    moveTarget((-dx * rx + dy * fx) * s, (-dx * rz + dy * fz) * s);
  }
  /** move the orbit target on the ground, kept inside the walk area (layout: views lie in walkArea or the orbit range) */
  function moveTarget(mx, mz) {
    let x = goal.tx + mx, z = goal.tz + mz;
    if (!L.walkArea.contains(x, z)) {
      // outside already (a view target over the water): allow moves that bring it closer, else clamp
      const [cx, cz] = clampToWalk(x, z);
      const [ox, oz] = clampToWalk(goal.tx, goal.tz);
      if (Math.hypot(x - cx, z - cz) > Math.hypot(goal.tx - ox, goal.tz - oz) - 1e-6) { x = cx; z = cz; }
    }
    goal.tx = x; goal.tz = z;
    goal.ty = Math.max(groundAt(x, z) + 0.3, goal.ty + (groundAt(x, z) + 0.9 - goal.ty) * 0.08);
  }
  function stepWalk(right, fwd) {
    const fx = -Math.sin(goal.yaw), fz = -Math.cos(goal.yaw), rx = Math.cos(goal.yaw), rz = -Math.sin(goal.yaw);
    let x = goal.tx + fx * fwd + rx * right, z = goal.tz + fz * fwd + rz * right;
    [x, z] = clampToWalk(x, z, 0.1);
    goal.tx = x; goal.tz = z; goal.ty = groundAt(x, z) + eye;
  }
  function limitGoal() {
    if (mode === 'walk') { goal.pitch = clamp(goal.pitch, WALK.minPitch, WALK.maxPitch); goal.dist = 0; return; }
    if (mode === 'inspect' && inspect) {
      goal.pitch = clamp(goal.pitch, -60 * DEG, 82 * DEG);
      goal.dist = clamp(goal.dist, inspect.minDist, inspect.maxDist);
      return;
    }
    goal.pitch = clamp(goal.pitch, ORBIT.minPitch, ORBIT.maxPitch);
    goal.dist = clamp(goal.dist, ORBIT.minDist, ORBIT.maxDist);
  }

  // ---- modes -------------------------------------------------------------------------------------------------------------
  function setMode(m) {
    if (m === mode || mode === 'inspect') return;
    userMoved();
    if (m === 'walk') {
      // stand where the camera is (inside the walk area), keep the heading
      let [x, z] = clampToWalk(camera.position.x, camera.position.z, 0.3);
      const pos = new THREE.Vector3(x, groundAt(x, z) + eye, z);
      collectSolids(); pushOutWalk(pos);
      mode = 'walk';
      setGoal({ tx: pos.x, ty: pos.y, tz: pos.z, dist: 0, pitch: clamp(cur.pitch, -20 * DEG, 25 * DEG) }, { travelTime: 0.8 });
    } else {
      mode = 'orbit';
      // orbit around a point 4 m ahead of the eye
      const u = uOf(cur.yaw, Math.max(cur.pitch, 12 * DEG));
      const d = 4;
      setGoal({ tx: cur.tx - u[0] * d * 0.5, ty: Math.max(groundAt(cur.tx, cur.tz) + 0.9, cur.ty - 0.6), tz: cur.tz - u[2] * d * 0.5, dist: d, pitch: Math.max(cur.pitch, 12 * DEG) }, { travelTime: 0.8 });
    }
    events.emit('camera:mode', { mode });
  }
  function pushOutWalk(p) {
    // body circle (radius WALK.body) against solid boxes spanning the body height
    for (let it = 0; it < 3; it++) {
      for (const s of solids) {
        const b = s.box;
        if (b.max.y < p.y - eye + 0.25 || b.min.y > p.y + 0.1) continue;
        const cx = clamp(p.x, b.min.x, b.max.x), cz = clamp(p.z, b.min.z, b.max.z);
        const dx = p.x - cx, dz = p.z - cz, d = Math.hypot(dx, dz);
        if (d >= WALK.body) continue;
        if (d > 1e-6) { p.x = cx + (dx / d) * WALK.body; p.z = cz + (dz / d) * WALK.body; }
        else {
          const c = [p.x - b.min.x, b.max.x - p.x, p.z - b.min.z, b.max.z - p.z];
          let k = 0; for (let i = 1; i < 4; i++) if (c[i] < c[k]) k = i;
          if (k === 0) p.x = b.min.x - WALK.body; else if (k === 1) p.x = b.max.x + WALK.body; else if (k === 2) p.z = b.min.z - WALK.body; else p.z = b.max.z + WALK.body;
        }
      }
    }
  }

  // ---- views ------------------------------------------------------------------------------------------------------------
  function viewDef(name) {
    if (!name) return null;
    if (name.startsWith('inspect.')) return L.views.inspect[name.slice(8)] || null;
    const d = L.views[name]; return d && d.pos ? d : null;
  }
  /** smooth move to a declared view (UI buttons); ctx.setView snaps instead (tools, ?view=) */
  function goToView(name) {
    const d = viewDef(name); if (!d) return false;
    if (mode === 'inspect') events.emit('inspect:request-leave', { snap: false, restore: false });
    userMoved();
    mode = 'orbit';
    ctx.view = name;
    setGoal(poseToState(d.pos, d.target, d.fov || 40), { travelTime: ctx.reducedMotion ? 0.3 : 0.9 });
    limitGoal();
    return true;
  }
  on('view', ({ name, def } = {}) => {
    if (!def) return;
    exact = false;
    if (!String(name).startsWith('inspect.')) { if (mode !== 'orbit') events.emit('camera:mode', { mode: 'orbit' }); mode = 'orbit'; inspect = null; }
    snapTo(poseToState(def.pos, def.target, def.fov || 40));
    pendingViewCheck = name;
  });
  on('camera:set', (ov) => {
    if (!ov) { exact = false; return; }
    exact = true; ctx.cameraOverride = ov;
    snapTo(poseToState(ov.pos, ov.target, ov.fov || camera.fov));
  });
  let pendingViewCheck = null;

  // ---- inspect hooks (inspect.js) ------------------------------------------------------------------------------------------
  function setInspect({ target, minDist, maxDist, pose }, { snap = false } = {}) {
    exact = false; ctx.cameraOverride = null;
    mode = 'inspect';
    inspect = { target: target.slice(), minDist, maxDist };
    const s = { tx: target[0], ty: target[1], tz: target[2], ...pose };
    if (snap) snapTo(s); else setGoal(s, { travelTime: ctx.reducedMotion ? 0.35 : 1.0 });
    limitGoal();
  }
  function clearInspect(restore, { snap = false } = {}) {
    inspect = null;
    mode = restore && restore.mode === 'walk' ? 'walk' : 'orbit';
    if (restore) { if (snap) snapTo(restore.state); else setGoal(restore.state, { travelTime: ctx.reducedMotion ? 0.35 : 0.9 }); }
    limitGoal();
  }

  // ---- scripted walk (?reel=walk): drives the key path, deterministic under ?manual=1 ---------------------------------------
  const reel = P.get('reel') === 'walk';
  let reelInit = false;
  function reelStep(t) {
    if (!reelInit) {
      reelInit = true;
      const x0 = -6.5, z0 = L.creek.zAtX(x0) - L.creek.width(L.creek.uAtX(x0)) / 2 - 1.6;
      const [x, z] = clampToWalk(x0, z0, 0.3);
      mode = 'walk';
      snapTo({ tx: x, ty: groundAt(x, z) + eye, tz: z, yaw: -Math.PI / 2 - 0.35, pitch: 8 * DEG, dist: 0, fov: 50 });
    }
    // walk upstream along the bank (+x), head turning slowly towards the creek and back
    keys.clear(); keys.add('KeyW');
    goal.yaw = -Math.PI / 2 - 0.35 + 0.25 * Math.sin(t * 0.45);
    goal.pitch = (6 + 3 * Math.sin(t * 0.3)) * DEG;
  }

  // ---- per-frame --------------------------------------------------------------------------------------------------------
  const pos = new THREE.Vector3(), tgt = new THREE.Vector3(), look = new THREE.Vector3();
  let lastMoveDt = 0;
  function update(dt) {
    dt = clamp(fin(dt), 0, 0.05);
    if (reel) reelStep(ctx.time.t);
    if (exact) return;                                    // tool pose: untouched
    collectSolids();
    // keys
    if (keys.size && dt > 0) {
      const f = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
      const r = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
      const turn = (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0);
      const run = keys.has('ShiftLeft') || keys.has('ShiftRight');
      if (mode === 'walk') {
        const sp = (run ? WALK.run : WALK.speed) * dt;
        if (f || r) stepWalk(r * sp, f * sp);
        if (turn) goal.yaw -= turn * 1.4 * dt;
      } else if (mode === 'inspect') {
        goal.yaw -= r * 1.2 * dt; goal.dist *= Math.exp(-f * 1.0 * dt); goal.pitch += turn * 0.8 * dt;
      } else {
        const sp = (run ? 2.2 : 1) * (0.8 + 0.22 * cur.dist) * dt;
        const fx = -Math.sin(cur.yaw), fz = -Math.cos(cur.yaw), rx = Math.cos(cur.yaw), rz = -Math.sin(cur.yaw);
        if (f || r) moveTarget((fx * f + rx * r) * sp, (fz * f + rz * r) * sp);
        if (turn) goal.yaw -= turn * 1.2 * dt;
      }
      limitGoal();
    }
    // springs: quick for direct input, longer while travelling to a view or an object
    if (travel > 0) travel = Math.max(0, travel - dt);
    const st = travel > 0 ? (ctx.reducedMotion ? 0.12 : 0.32) : mode === 'walk' ? 0.11 : 0.09;
    for (const k of KEYS) {
      const g = k === 'yaw' ? cur.yaw + wrapPi(goal.yaw - cur.yaw) : goal[k];
      const [x, vv] = smoothDamp(cur[k], g, vel[k], k === 'fov' ? 0.3 : st, dt);
      cur[k] = fin(x, g); vel[k] = fin(vv, 0);
    }
    if (Math.abs(cur.yaw) > 50) { const w = wrapPi(cur.yaw); goal.yaw += w - cur.yaw; cur.yaw = w; }
    place(dt);
  }

  function place(dt) {
    const u = uOf(cur.yaw, cur.pitch);
    tgt.set(cur.tx, cur.ty, cur.tz);
    const r = nearR();
    let d = Math.max(0, cur.dist);
    // orbit sphere: never beyond layout.orbit.maxDist from the orbit centre
    const O = L.orbit.target;
    pos.set(tgt.x + u[0] * d, tgt.y + u[1] * d, tgt.z + u[2] * d);
    const dO = Math.hypot(pos.x - O[0], pos.y - O[1], pos.z - O[2]);
    if (mode === 'orbit' && dO > ORBIT.maxDist + 0.5) d *= Math.max(0.2, 1 - (dO - ORBIT.maxDist) / Math.max(d, 1e-3));
    let adjusted = 0;
    if (d > 0.05) {
      // spring arm from the target, ignoring boxes that hold the target itself
      const ignore = boxesHolding(tgt);
      pos.set(tgt.x + u[0] * d, tgt.y + u[1] * d, tgt.z + u[2] * d);
      const f = sweep(tgt, pos, r, ignore);
      const want = f < 1 ? Math.max(0.05, f * d - r * 0.5) : d;
      if (f < 1) stats.armHits++;
      if (want < armLen || !Number.isFinite(armLen)) armLen = want;            // pull in at once
      else armLen += (want - armLen) * (1 - Math.exp(-dt / 0.35));              // release slowly
      armLen = Math.min(armLen, d);
      d = armLen;
      pos.set(tgt.x + u[0] * d, tgt.y + u[1] * d, tgt.z + u[2] * d);
      const before = pos.clone();
      pushOut(pos, r, ignore);
      aboveGround(pos, r);
      adjusted = before.distanceTo(pos);
    } else {
      armLen = Infinity;
      pos.copy(tgt);
      const before = pos.clone();
      pushOutWalk(pos);
      pushOut(pos, r);
      if (pos.y < groundAt(pos.x, pos.z) + 0.5) pos.y = groundAt(pos.x, pos.z) + eye;
      adjusted = before.distanceTo(pos);
      if (adjusted > 1e-4) { goal.tx += pos.x - before.x; goal.tz += pos.z - before.z; cur.tx = pos.x; cur.tz = pos.z; }
    }
    if (pendingViewCheck) {
      if (adjusted > 0.01) stats.viewsAdjusted[pendingViewCheck] = +adjusted.toFixed(3);
      pendingViewCheck = null;
    }
    look.set(pos.x - u[0], pos.y - u[1], pos.z - u[2]);
    camera.position.copy(pos);
    camera.lookAt(look);
    if (Math.abs(camera.fov - cur.fov) > 1e-3) { camera.fov = clamp(cur.fov, 10, 90); camera.updateProjectionMatrix(); }
    camera.updateMatrixWorld();
    stats.lastResolve = +adjusted.toFixed(3);
  }

  // ---- random camera test (camera.md §9): constraint solver on seeded poses, no render ---------------------------------------
  function fuzz(n = 400) {
    collectSolids(true);
    const rnd = ctx.rng('camera-fuzz');
    const bad = [];
    const r = nearR();
    const p = new THREE.Vector3(), t = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const [tx, tz] = clampToWalk(-12 + 20 * rnd(), -3 + 10 * rnd(), 0.2);
      t.set(tx, groundAt(tx, tz) + 0.3 + 1.5 * rnd(), tz);
      const u = uOf(rnd() * 2 * Math.PI, (-10 + 95 * rnd()) * DEG), d = 0.3 + 12 * rnd() * rnd();
      const ignore = boxesHolding(t);
      p.set(t.x + u[0] * d, t.y + u[1] * d, t.z + u[2] * d);
      const f = sweep(t, p, r, ignore);
      const dd = f < 1 ? Math.max(0.05, f * d - r * 0.5) : d;
      p.set(t.x + u[0] * dd, t.y + u[1] * dd, t.z + u[2] * dd);
      pushOut(p, r, ignore); aboveGround(p, r);
      let inside = p.y < L.terrain.height(p.x, p.z) + 0.05 ? 'terrain' : '';
      if (!inside) for (const s of solids) { if (ignore.has(s)) continue; tmpBox.copy(s.box).expandByScalar(-0.02); if (tmpBox.containsPoint(p)) { inside = s.id; break; } }
      if (inside) bad.push({ pos: p.toArray().map((c) => +c.toFixed(2)), inside });
    }
    stats.fuzz = { poses: n, violations: bad.length, first: bad.slice(0, 5) };
    return stats.fuzz;
  }
  if (P.get('fuzz') === '1') on('ready', () => fuzz(400));
  window.__camFuzz = fuzz;

  // initial pose: the view core placed (ctx.cameraOverride carries it)
  if (ctx.cameraOverride) snapTo(poseToState(ctx.cameraOverride.pos, ctx.cameraOverride.target, ctx.cameraOverride.fov));

  const api = {
    update,
    goToView, setMode, getMode: () => mode,
    getState: () => ({ mode, state: { ...goal } }),
    setState(s, o = {}) { if (o.snap) snapTo(s); else setGoal(s, o); },
    setInspect, clearInspect,
    solidBoxes: () => collectSolids(true),
    collectSolids,
    nearRadius: nearR,
    fuzz,
    check() {
      const inv = [];
      if (stats.fuzz) inv.push({ name: 'cameraFuzzViolations', ok: stats.fuzz.violations === 0, value: stats.fuzz.violations });
      return {
        invariants: inv,
        info: {
          mode, exact, travel: +travel.toFixed(2), nearRadius: +nearR().toFixed(3),
          pos: camera.position.toArray().map((c) => +c.toFixed(2)),
          target: [cur.tx, cur.ty, cur.tz].map((c) => +c.toFixed(2)), yawDeg: +(cur.yaw / DEG).toFixed(1), pitchDeg: +(cur.pitch / DEG).toFixed(1), dist: +cur.dist.toFixed(2),
          solids: solids.length, solidObjects: solidCount, hugeSolidsIgnored: stats.hugeSolids, viewsAdjusted: stats.viewsAdjusted,
          lastResolveM: stats.lastResolve, fuzz: stats.fuzz, reel: reel ? 'walk' : null,
        },
      };
    },
    dispose() {
      for (const off of offs) off();
      window.removeEventListener('keydown', onKeyDown); window.removeEventListener('keyup', onKeyUp); window.removeEventListener('blur', clearInput);
      canvas.removeEventListener('pointerdown', onDown); canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp); canvas.removeEventListener('pointercancel', onUp); canvas.removeEventListener('wheel', onWheel);
      delete window.__camFuzz;
    },
  };
  return api;
}
