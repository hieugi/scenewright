// Creekside Forge: inspect mode. Module 'inspect' (SCENE-BRIEF.md §3b), owner B6.
// Click / tap an inspectable object (heroes, anvil, door, bench) → the camera travels to layout.views.inspect.<id> and
// orbits it inside its min/max distance; a small three-light rig fades in; Esc / the Back button / a view button leave.
// ?inspect=<id> (or ?view=inspect.<id>) opens directly. Events out: inspect:enter {id}, inspect:leave {id},
// inspect:hover {id|null, x, y}. Events in: camera:click (from camera.js), view, inspect:request-leave, inspect:request {id}.
//
// Inspect rig (scenewright-lighting rigs.md §1 product rig, scaled down; round 2): the key is a softbox = a shadowed
// SpotLight (soft edge) plus a RectAreaLight of the softbox's size at the same place, so glossy things reflect a
// rectangle where the key is (rigs.md §1 "reflections match the visible lights"); the fill is a large dim RectAreaLight
// reflector on the other side of the camera, 1.5 stops under the key, so metals (kettle facets, knife blade, tank) have
// a panel to mirror instead of the dark shed; rim = SpotLight behind and above, as bright as the key (punctual on
// purpose: the opal fire and the tank flakes are summed over punctual lights by B4's light loop). Real units: the key's
// illuminance at the object is chosen from the scene's exposure (B5 owns it) so an 18 % grey under the key alone lands
// at 0.18 display-linear (mid grey): E = 0.18·π / (0.18 · exposure) lux; spot candela = lux · d²; panel luminance from
// the on-axis rectangle formula (panelLum). Colour temperatures 5000 K key, 4300 K fill, 6500 K rim.
// Framing overrides (round 2, B4's request; layout.js belongs to the lead): knife target 0.21 m under the rack top at
// 0.5 m (whole knife, y 1.12-1.38), ring at 0.08 m. Applied to layout.views.inspect in place at create (FRAMING below),
// so core, camera and heroes read the same pose; reported in check().info.framing. The rig follows the camera azimuth slowly
// (a photographer walking round with the viewer) and steps away from walls that would block it. Every light carries
// userData.source = 'inspect-rig' (never 'electric'); the whole rig is invisible outside inspect mode, so the world keeps
// only its forge light. The rig's light count is compiled during core's warm-up (hidden objects are shown for compile).
// ?inspectrig=0 turns the rig off (A/B against the scene light alone). Depth of field: not drawn here; ctx.focus = { active, distance } is published for the post module (B5) to use.

import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';

const DEG = Math.PI / 180;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
// on-axis illuminance of a rectangle w × h of luminance 1 at distance d (exact, Lambertian): E = 2[X/√(1+X²)·atan(Y/√(1+X²)) + …]
function panelLuxPerNit(w, h, d) {
  const X = w / (2 * d), Y = h / (2 * d), a = Math.sqrt(1 + X * X), b = Math.sqrt(1 + Y * Y);
  return 2 * ((X / a) * Math.atan(Y / a) + (Y / b) * Math.atan(X / b));
}
// round-2 framing: dy from the hero's contact height (knife: rack top), distance; null keeps the layout value
// tank dir (lead, round 4): B4 moved the tank to the right-back corner; along the layout dir the camera at the fitted
// distance lands inside the bench's solid proxy and is pulled in to 0.66 m (tank cut off). This dir looks from the room
// centre, left of the bench, so the path from the tank to the camera crosses no solid.
const FRAMING = { knife: { dy: -0.21, distance: 0.5 }, ring: { distance: 0.08 }, tank: { dir: [-0.8, 0.35, 0.48] } };
// per-object key scale: the kettle sits on the hearth top next to the coals, which already light it (B5: hearth top read
// near-clipped in round 1); 0.85 keeps the kettle mid-key without pushing the hearth stone over.
const KEY_SCALE = { kettle: 0.85 };
const NAMES = {
  kettle: 'Hammered copper kettle', knife: 'Damascus knife', bowl: 'Crackle-glaze tea bowl', ring: 'Opal ring',
  tank: 'Motorcycle fuel tank', anvil: 'Anvil', door: 'Plank door', bench: 'Workbench',
};

export function create(ctx) {
  const { THREE, layout: L, scene, camera, events } = ctx;
  const cam = ctx.modules.camera;
  const ids = Object.keys(L.views.inspect);
  const offs = [];
  const on = (n, f) => offs.push(events.on(n, f));
  const lu = ctx.lib.lightUnits;
  RectAreaLightUniformsLib.init();   // LTC tables for the RectAreaLights (once per page, idempotent)

  // ---- framing overrides (see header) -------------------------------------------------------------------------------
  const framing = {};
  for (const [id, f] of Object.entries(FRAMING)) {
    const v = L.views.inspect[id]; if (!v) continue;
    const h = L.heroes.find((x) => x.id === id);
    const was = { target: v.target.slice(), distance: v.distance };
    if (f.dy != null && h) v.target = [v.target[0], h.y + f.dy, v.target[2]];
    if (f.distance != null) v.distance = clamp(f.distance, v.minDist, v.maxDist);
    if (f.dir) { const n = Math.hypot(...f.dir); v.dir = f.dir.map((c) => c / n); }
    v.pos = v.target.map((c, i) => c + v.dir[i] * v.distance);
    framing[id] = { was, now: { target: v.target.map((c) => +c.toFixed(3)), distance: v.distance } };
  }

  // ---- rig -----------------------------------------------------------------------------------------------------------
  const rig = new THREE.Group(); rig.name = 'inspectRig'; rig.visible = false;
  const col = (k) => { const c = lu.kelvinToRGB(k); return new THREE.Color(c[0], c[1], c[2]); };
  const key = new THREE.SpotLight(col(5000), 0, 0, 0.5, 0.8, 2);
  key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0003; key.shadow.normalBias = 0.01; key.shadow.radius = 3;
  const keyBox = new THREE.RectAreaLight(col(5000), 0, 1, 1);    // the softbox face (reflection + its share of the key)
  const fill = new THREE.RectAreaLight(col(4300), 0, 1, 1);      // large dim reflector
  const rim = new THREE.SpotLight(col(6500), 0, 0, 0.5, 0.8, 2);
  key.name = 'inspectKey'; keyBox.name = 'inspectKeyBox'; fill.name = 'inspectFill'; rim.name = 'inspectRim';
  for (const l of [key, keyBox, fill, rim]) { l.userData.source = 'inspect-rig'; l.userData.inspectRig = true; rig.add(l); }
  rig.add(key.target, rim.target);
  scene.add(rig);

  // ---- per-object data: size from the claimed meshes, else from the layout ------------------------------------------------
  const box = new THREE.Box3(), sph = new THREE.Sphere();
  function claimed(id) { return (ctx.claims && ctx.claims.get(id)) || []; }
  const sphCache = new Map();   // id -> { s, at }: claimed meshes are static; precise boxes walk every vertex
  function objectSphere(id) {
    const c = sphCache.get(id), now = performance.now();
    if (c && now - c.at < 5000) return c.s;
    const s = objectSphereNow(id);
    sphCache.set(id, { s, at: now });
    return s;
  }
  function objectSphereNow(id) {
    const objs = claimed(id);
    box.makeEmpty();
    for (const o of objs) { o.updateWorldMatrix(true, true); box.expandByObject(o, true); }
    if (!box.isEmpty()) return box.getBoundingSphere(sph.clone());
    const v = L.views.inspect[id];
    const h = L.heroes.find((x) => x.id === id);
    const r = h ? (h.size.r ? Math.max(h.size.r, (h.size.h || 0) / 2) : (h.size.len || 0.1) / 2) : id === 'door' ? 1.0 : id === 'bench' ? 0.9 : 0.4;
    return new THREE.Sphere(new THREE.Vector3(...v.target), r);
  }

  const rigOff = ctx.params.get('inspectrig') === '0';   // A/B: inspect without the rig (scene light only)
  // ---- state ----------------------------------------------------------------------------------------------------------------
  let active = null, saved = null, fade = 0, rigAz = 0, lastRig = {}, enteredAt = 0;
  ctx.focus = { active: false, distance: 0 };

  function poseOf(id) {
    const v = L.views.inspect[id];
    const d = v.dir; // unit, from target towards the camera
    return { yaw: Math.atan2(d[0], d[2]), pitch: Math.asin(clamp(d[1], -1, 1)), dist: v.distance, fov: 40 };
  }
  // tank (B4 stood it on its rear end in round 2, 0.55 m tall): the layout target (contact + 0.18) cut its top off, so
  // its target is the centre of the claimed meshes' box and the distance fits their bounding sphere (fov 40°), once the
  // meshes exist. Other ids keep the layout pose (their targets were framed by hand).
  const AUTO_CENTRE = new Set(['tank']), autoDone = new Set();
  function autoFrame(id) {
    if (!AUTO_CENTRE.has(id) || autoDone.has(id)) return false;
    const objs = claimed(id); if (!objs.length) return false;
    const b = new THREE.Box3(); for (const o of objs) { o.updateWorldMatrix(true, true); b.expandByObject(o, true); }
    if (b.isEmpty()) return false;
    const v = L.views.inspect[id], c = b.getCenter(new THREE.Vector3()), r = b.getBoundingSphere(new THREE.Sphere()).radius;
    const was = { target: v.target.slice(), distance: v.distance };
    v.target = [c.x, c.y, c.z];
    v.distance = clamp(Math.max(v.distance, (r / Math.sin(20 * DEG)) * 1.2), v.minDist, v.maxDist); // 1.2: margin for the pitch and the macro orbit (round 4: 0.95 cut the top and bottom)
    v.pos = v.target.map((q, i) => q + v.dir[i] * v.distance);
    autoDone.add(id); sphCache.delete(id);
    framing[id] = { was, now: { target: v.target.map((q) => +q.toFixed(3)), distance: +v.distance.toFixed(3) }, from: 'claimed box centre' };
    return true;
  }
  let enteredSnap = false;
  function enter(id, { snap = false } = {}) {
    if (!L.views.inspect[id] || !cam) return false;
    if (active === id) return true;
    if (!active) saved = cam.getState();
    autoFrame(id); enteredSnap = snap;
    const v = L.views.inspect[id];
    const pose = fixed[id] || poseOf(id);
    cam.setInspect({ target: v.target, minDist: v.minDist, maxDist: v.maxDist, pose }, { snap });
    const prev = active; active = id; enteredAt = performance.now();
    ctx.view = `inspect.${id}`;
    if (snap) fade = 1;
    rigAz = pose.yaw;
    rig.visible = true;
    if (prev) events.emit('inspect:leave', { id: prev, to: id });
    events.emit('inspect:enter', { id, name: NAMES[id] || id });
    ctx.requestRender?.();
    return true;
  }
  function leave({ snap = false, restore = true } = {}) {
    if (!active) return;
    const id = active; active = null;
    cam.clearInspect(restore ? saved : null, { snap });
    saved = null;
    if (snap) { fade = 0; rig.visible = false; }
    if (ctx.view && ctx.view.startsWith('inspect.')) ctx.view = 'free';
    events.emit('inspect:leave', { id });
    ctx.requestRender?.();
  }

  function refit(id) {
    const v = L.views.inspect[id];
    cam.setInspect({ target: v.target, minDist: v.minDist, maxDist: v.maxDist, pose: fixed[id] || poseOf(id) }, { snap: enteredSnap && performance.now() - enteredAt < 3000 });
  }

  // ---- picking ---------------------------------------------------------------------------------------------------------------
  const rc = new THREE.Raycaster();
  rc.params.Points = { threshold: 0 }; rc.params.Line = { threshold: 0 };
  const pickable = (o) => {
    if (!o.isMesh || o.userData.followsCamera || o.userData.noPick) return false;
    for (let p = o; p; p = p.parent) if (!p.visible || p.userData.inspectRig) return false;
    const m = Array.isArray(o.material) ? o.material[0] : o.material;
    if (!m || m.visible === false) return false;
    if ((m.transparent && m.opacity < 0.5) || (m.transparent && m.depthWrite === false) || m.blending === THREE.AdditiveBlending) return false;
    return true;
  };
  function idOf(o) { for (let p = o; p; p = p.parent) if (p.userData.layoutId) return p.userData.layoutId; return null; }
  // tools lying on the bench count as the bench (the bench inspect shows them); the tray as the bench too
  const ALIAS = { hammer1: 'bench', tongs1: 'bench', tray: 'bench', rack: 'knife', hammer2: 'anvil' };
  function pick(ndc, { full = true } = {}) {
    rc.setFromCamera({ x: ndc[0], y: ndc[1] }, camera);
    rc.near = camera.near; rc.far = 60;
    let objs;
    if (full) objs = [scene];
    else { objs = []; for (const id of ids) objs.push(...claimed(id)); }
    const hits = rc.intersectObjects(objs, true);
    for (const h of hits) {
      if (!pickable(h.object)) continue;
      let id = idOf(h.object);
      if (id && ALIAS[id]) id = ALIAS[id];
      return { id: id && ids.includes(id) ? id : null, dist: h.distance, object: h.object };
    }
    return null;
  }
  on('camera:click', (ev) => {
    const h = pick(ev.ndc, { full: true });
    if (h && h.id) {
      // inside bench inspect, a click on the bench itself keeps the bench; on a hero switches to it
      if (h.id !== active) { ev.handled = true; enter(h.id); }
    }
  });
  on('inspect:request-leave', (o = {}) => leave(o));
  on('inspect:request', ({ id } = {}) => { if (id) enter(id); else leave(); });
  on('view', ({ name } = {}) => {
    if (String(name).startsWith('inspect.')) enter(String(name).slice(8), { snap: true });
    else if (active) { active = null; saved = null; fade = 0; rig.visible = false; events.emit('inspect:leave', { id: null }); }
  });
  const onKey = (e) => { if (e.key === 'Escape' && active) { leave(); e.preventDefault(); } };
  window.addEventListener('keydown', onKey);

  // hover: cursor and a name tag, tested against the inspectables only (cheap), 8 times a second at most
  const canvas = ctx.renderer.domElement;
  let hoverAt = 0, hoverId = null;
  const onHover = (e) => {
    if (e.pointerType === 'touch' || e.buttons) return;
    const now = performance.now(); if (now - hoverAt < 120) return; hoverAt = now;
    const r = canvas.getBoundingClientRect();
    const h = pick([((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1], { full: false });
    const id = h && h.id && h.id !== active ? h.id : null;
    if (id !== hoverId) { hoverId = id; canvas.style.cursor = id ? 'pointer' : ''; }
    events.emit('inspect:hover', { id, name: id ? NAMES[id] : null, x: e.clientX, y: e.clientY });
  };
  canvas.addEventListener('pointermove', onHover);

  // ---- rig placement and level -----------------------------------------------------------------------------------------------
  const tv = new THREE.Vector3(), lp = new THREE.Vector3();
  // B5 (lights.js): scene units = physical x lights.unit (pre-exposed for EV100 of the dusk preset); the post pass then
  // multiplies by lights.exposure. The rig is set in scene units for the post multiplier; lux reported = scene / unit.
  function exposureNow() {
    const Lm = ctx.modules.lights;
    let e = Lm && Number.isFinite(Lm.exposure) ? Lm.exposure : ctx.post && Number.isFinite(ctx.post.exposure) ? ctx.post.exposure : 1;
    e *= Number.isFinite(ctx.renderer.toneMappingExposure) ? ctx.renderer.toneMappingExposure : 1;
    return Number.isFinite(e) && e > 0 ? e : 1;
  }
  const unitNow = () => { const u = ctx.modules.lights?.unit; return Number.isFinite(u) && u > 0 ? u : 1; };
  function placeLight(light, center, az, el, d, solidsHolding) {
    // step the azimuth towards the camera until nothing solid sits between the light and the object
    const boxes = cam.collectSolids();
    let a = az;
    for (let k = 0; k < 12; k++) {
      lp.set(center.x + Math.cos(el) * Math.sin(a) * d, center.y + Math.sin(el) * d, center.z + Math.cos(el) * Math.cos(a) * d);
      let blocked = false;
      for (const s of boxes) {
        if (solidsHolding.has(s)) continue;
        if (s.box.containsPoint(lp)) { blocked = true; break; }
        const rr = new THREE.Ray(lp.clone(), tv.subVectors(center, lp).normalize().clone());
        const h = rr.intersectBox(s.box, new THREE.Vector3());
        if (h && h.distanceTo(lp) < lp.distanceTo(center) - 0.02) { blocked = true; break; }
      }
      if (!blocked) break;
      a += wrap(rigAz - a) * 0.25 + (k % 2 ? 0.2 : -0.2);
    }
    light.position.copy(lp);
    return a;
  }
  const wrap = (x) => { x = (x + Math.PI) % (2 * Math.PI); if (x < 0) x += 2 * Math.PI; return x - Math.PI; };
  function updateRig(dt) {
    const target = rigOff ? null : fade > 0 && (active || lastRig.id) ? (active || lastRig.id) : null;
    if (!target) { rig.visible = false; return; }
    const s = objectSphere(target);
    const c = s.center, rad = Math.max(0.012, s.radius);
    const d = clamp(rad * 4, 0.3, 1.6);
    // follow the camera azimuth slowly
    const camAz = Math.atan2(camera.position.x - c.x, camera.position.z - c.z);
    rigAz += wrap(camAz - rigAz) * (1 - Math.exp(-dt / 0.6));
    const holding = new Set(cam.collectSolids().filter((b) => b.box.containsPoint(c)));
    placeLight(key, c, rigAz + 50 * DEG, 40 * DEG, d, holding);
    placeLight(fill, c, rigAz - 60 * DEG, 18 * DEG, d * 0.9, holding);
    placeLight(rim, c, rigAz + 160 * DEG, 45 * DEG, d, holding);
    key.target.position.copy(c); rim.target.position.copy(c);
    key.target.updateMatrixWorld(); rim.target.updateMatrixWorld();
    keyBox.position.copy(key.position); keyBox.lookAt(c); fill.lookAt(c);
    // softbox about 0.6 d × 0.4 d (rigs.md §1: distance 1–2× the softbox diagonal); reflector 1.2 d × 0.9 d
    const dk = key.position.distanceTo(c), df = fill.position.distanceTo(c);
    keyBox.width = 0.6 * dk; keyBox.height = 0.4 * dk; fill.width = 1.2 * df; fill.height = 0.9 * df;
    // soft spot: the full-strength core covers the object, the edge fades over the penumbra (less spill on the support)
    const cone = Math.min(0.8, Math.atan((rad * 1.6) / d) + 0.06);
    key.angle = cone; rim.angle = Math.min(0.8, Math.atan((rad * 1.4) / d) + 0.05);
    key.distance = d * 4; rim.distance = d * 4;
    // real units from the scene exposure
    const exp = exposureNow();
    const lux = clamp((0.18 * Math.PI) / (0.18 * exp), 1e-4, 1e6) * (KEY_SCALE[target] ?? 1);   // scene units (pre-exposed illuminance)
    const k = fade * fade * (3 - 2 * fade);
    const SPOT = 0.7;   // share of the key from the spot (shadow, punctual highlights); the softbox face gives the rest
    key.intensity = k * SPOT * lux * dk * dk;                                                   // candela = lux · d²
    keyBox.intensity = k * ((1 - SPOT) * lux) / panelLuxPerNit(keyBox.width, keyBox.height, dk); // nits
    fill.intensity = k * (lux / 2.83) / panelLuxPerNit(fill.width, fill.height, df);            // 1.5 stops under the key
    rim.intensity = k * lux * rim.position.distanceToSquared(c);
    try { ctx.lib.lightingRig.fitShadow(THREE, key, new THREE.Box3().setFromCenterAndSize(c, new THREE.Vector3(rad * 2.4, rad * 2.4, rad * 2.4)), { margin: rad * 0.3 }); } catch { /* fit is optional */ }
    rig.visible = k > 0.001;
    lastRig = { id: target, keyBoxNits: +keyBox.intensity.toPrecision(4), fillNits: +fill.intensity.toPrecision(4), keyLuxPhysical: +(lux / unitNow()).toPrecision(4), keySceneUnits: +lux.toPrecision(4), postExposure: +exp.toPrecision(4), distance: +d.toFixed(2), keyCd: +key.intensity.toFixed(2), fade: +fade.toFixed(2) };
  }

  // ---- reachability: every inspect id has a pose that sees the object unoccluded --------------------------------------------
  const fixed = {};
  function poseCamera(id, pose) {
    const v = L.views.inspect[id];
    const u = [Math.cos(pose.pitch) * Math.sin(pose.yaw), Math.sin(pose.pitch), Math.cos(pose.pitch) * Math.cos(pose.yaw)];
    return new THREE.Vector3(v.target[0] + u[0] * pose.dist, v.target[1] + u[1] * pose.dist, v.target[2] + u[2] * pose.dist);
  }
  const boxCache = new Map();
  function claimBox(id) {
    const c = boxCache.get(id), now = performance.now();
    if (c && now - c.at < 5000) return c.b;
    const b = new THREE.Box3(); for (const o of claimed(id)) { o.updateWorldMatrix(true, true); b.expandByObject(o, true); }
    boxCache.set(id, { b, at: now });
    return b;
  }
  const surfCache = new Map();
  function surfacePoints(id, n) {
    const c = surfCache.get(id); if (c && performance.now() - c.at < 5000) return c.pts;
    const meshes = []; for (const o of claimed(id)) o.traverseVisible((m) => { if (m.isMesh && !m.isInstancedMesh && m.geometry?.attributes.position && pickable(m)) meshes.push(m); });
    const pts = [], r = ctx.rng(`inspect-surf-${id}`), w = new THREE.Vector3();
    if (meshes.length) for (let i = 0; i < n * 4 && pts.length < n; i++) {
      const m = meshes[Math.floor(r() * meshes.length)], pa = m.geometry.attributes.position;
      m.updateWorldMatrix(true, false);
      w.fromBufferAttribute(pa, Math.floor(r() * pa.count)).applyMatrix4(m.matrixWorld);
      // pull 1 mm towards the object's centre so the ray does not graze past the surface it aims at
      const s = objectSphere(id); pts.push(w.clone().lerp(s.center, Math.min(0.5, 0.001 / Math.max(1e-3, w.distanceTo(s.center)))));
    }
    surfCache.set(id, { pts, at: performance.now() });
    return pts;
  }
  function testPose(id, pose) {
    const p = poseCamera(id, pose), v = L.views.inspect[id];
    const objs = claimed(id);
    if (!objs.length) return { ok: false, why: 'no mesh claimed', pos: p };
    // inside a solid or another claimed object?
    const boxes = cam.collectSolids();
    const tgt = new THREE.Vector3(...v.target);
    for (const s of boxes) { if (s.box.containsPoint(tgt)) continue; const b = s.box.clone().expandByScalar(cam.nearRadius() * 0.5); if (b.containsPoint(p)) return { ok: false, why: `camera inside ${s.id}`, pos: p }; }
    for (const oid of L.ids) {
      if (oid === id || ['terrain', 'creek', 'mudbank', 'reeds', 'trees', 'shed'].includes(oid)) continue;
      const cb = claimBox(oid);
      if (!cb.isEmpty() && !cb.containsPoint(tgt) && cb.containsPoint(p)) return { ok: false, why: `camera inside ${oid}`, pos: p };
    }
    // unoccluded: rays from the pose to the object's centre and four points around it hit the object first
    const s = objectSphere(id);
    // points ON the object (a ring has a hole: its centre is the tray): 16 seeded vertices of the claimed meshes; a point
    // counts as seen when the first thing the ray meets is the object itself (its own far side hides its back points)
    const pts = surfacePoints(id, 16);
    if (!pts.length) pts.push(s.center.clone());
    let seen = 0, blocker = null;
    const cands = candidates(p, s.center, s.radius);
    for (const q of pts) {
      rc.set(p, q.clone().sub(p).normalize()); rc.near = 0; rc.far = p.distanceTo(q) + 1e-3;
      const hits = rc.intersectObjects(cands, false);
      const h = hits.find((x) => pickable(x.object));
      const hid = h ? idOf(h.object) : null;
      if (!h || hid === id || ALIAS[hid] === id) seen++;
      else if (!blocker) blocker = hid || h.object.name || h.object.type;
    }
    const need = Math.ceil(pts.length * 0.6);
    return { ok: seen >= need, why: seen >= need ? '' : `occluded by ${blocker} (${seen}/${pts.length})`, pos: p, seen: `${seen}/${pts.length}` };
  }
  // meshes whose bounding sphere touches the segment camera→object (a full-scene raycast walks every grass instance)
  const segS = new THREE.Sphere(), oS = new THREE.Sphere();
  function candidates(a, b, r) {
    segS.center.copy(a).add(b).multiplyScalar(0.5); segS.radius = a.distanceTo(b) / 2 + r * 2;
    const out = [];
    scene.traverseVisible((o) => {
      if (!o.isMesh || !o.geometry || !pickable(o)) return;
      if (o.isInstancedMesh) { if (o.boundingSphere === null) o.computeBoundingSphere(); oS.copy(o.boundingSphere).applyMatrix4(o.matrixWorld); }
      else { if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); oS.copy(o.geometry.boundingSphere).applyMatrix4(o.matrixWorld); }
      if (oS.intersectsSphere(segS)) out.push(o);
    });
    return out;
  }
  const reach = {};
  function computeReach() {
    for (const id of ids) {
      if (autoFrame(id) && id === active) refit(id);
      let pose = fixed[id] || poseOf(id);
      let r = testPose(id, pose);
      if (!r.ok && claimed(id).length) {
        // try raising the camera, then backing off, before reporting (layout request if none works)
        const v = L.views.inspect[id];
        outer: for (const dp of [0, 8, 16, 24, 32]) for (const dy of [0, -15, 15, -30, 30]) for (const dd of [1, 1.3, 1.6]) {
          const cand = { ...poseOf(id), pitch: Math.min(80 * DEG, poseOf(id).pitch + dp * DEG), yaw: poseOf(id).yaw + dy * DEG, dist: clamp(v.distance * dd, v.minDist, v.maxDist) };
          const rr = testPose(id, cand);
          if (rr.ok) { fixed[id] = cand; pose = cand; r = { ...rr, fixedFrom: 'layout pose', why: '' }; break outer; }
        }
      }
      reach[id] = { ok: r.ok, why: r.why || undefined, seen: r.seen, pos: r.pos.toArray().map((c) => +c.toFixed(3)), fixed: !!fixed[id] || undefined };
    }
    return reach;
  }
  let reachAt = -1e9;

  // ?inspect=<id>: open directly (core's setView('inspect.<id>') does the same through the 'view' event)
  const want = ctx.params.get('inspect');
  if (want && L.views.inspect[want]) { ctx.view = `inspect.${want}`; enter(want, { snap: true }); }

  return {
    enter, leave, active: () => active, names: NAMES, ids,
    update(dt) {
      dt = Math.min(0.05, Math.max(0, dt || 0));
      const goalF = active ? 1 : 0;
      fade = ctx.reducedMotion ? goalF : fade + (goalF - fade) * (1 - Math.exp(-dt / 0.22));
      if (!active && fade < 0.002) { fade = 0; lastRig.id = null; }
      if (active && autoFrame(active)) refit(active);   // meshes claimed after a direct ?inspect= entry
      updateRig(dt);
      if (active) {
        ctx.focus.active = true; ctx.focus.distance = camera.position.distanceTo(objectSphere(active).center);
      } else ctx.focus.active = false;
    },
    check() {
      const now = performance.now();
      if (now - reachAt > 3000) { reachAt = now; try { computeReach(); } catch (e) { ctx.logError('inspect reach', e); } }
      const bad = ids.filter((id) => !reach[id]?.ok);
      return {
        invariants: [{ name: 'inspectReachable', ok: bad.length === 0, value: bad.length }],
        info: { framing, active, fade: +fade.toFixed(2), rig: lastRig, reach, unreachable: bad, focus: { ...ctx.focus }, fixedPoses: Object.keys(fixed) },
      };
    },
    dispose() {
      for (const off of offs) off();
      window.removeEventListener('keydown', onKey); canvas.removeEventListener('pointermove', onHover);
      scene.remove(rig); key.dispose?.(); keyBox.dispose?.(); fill.dispose?.(); rim.dispose?.();
    },
  };
}
